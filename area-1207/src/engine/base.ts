/* The base: what it is built of, who lives in it, what it costs to run, and what it has room for.
 * It is a grid of six by six. Everything is reached through the access lift, so a new part has to
 * touch one that is there already, and nothing can be taken away that would cut another part off. */

import type { AirWeaponId, Arrival, Base, Craft, CraftKind, Facility, FacilityKind, ItemKind, LonLat, Soldier, World } from '../state/types.ts';
import { AIR_WEAPONS } from './fleet.ts';
import { CRAFT, packOf } from './fleet.ts';
import { ALL_KINDS, GEAR } from './items.ts';
import { note } from './world.ts';
import { MAX_BASES, atBase, craftAt, here, soldiersAt } from './here.ts';
import { isLand, regionAt } from './earth.ts';
import { distanceKm } from './geo.ts';
import { cleanName } from './roster.ts';
import { sendOff } from './staff.ts';
import { loadsAt, unload } from './transports.ts';

export const GRID = 6;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export interface FacilityDef {
  name: string;
  /** Cells along each side: a hangar is two by two. */
  size: 1 | 2;
  /** Thousands to build, days it takes, thousands a month to keep running. */
  cost: number;
  days: number;
  upkeep: number;
  text: string;
  /** The research that has to be done before one can be built. */
  after?: string;
}

export const FACILITIES: Record<FacilityKind, FacilityDef> = {
  lift: { name: 'Access lift', size: 1, cost: 300, days: 4, upkeep: 4, text: 'The way in and out. Everything else is built off it.' },
  hangar: { name: 'Hangar', size: 2, cost: 220, days: 10, upkeep: 25, text: 'Room for one aircraft.' },
  quarters: { name: 'Living quarters', size: 1, cost: 180, days: 8, upkeep: 10, text: 'Beds for 20.' },
  stores: { name: 'Stores', size: 1, cost: 120, days: 5, upkeep: 5, text: 'Shelves for 50 pieces of gear.' },
  lab: { name: 'Laboratory', size: 1, cost: 400, days: 12, upkeep: 30, text: 'Benches for 10 scientists.' },
  workshop: { name: 'Workshop', size: 1, cost: 350, days: 12, upkeep: 25, text: 'Benches for 10 engineers.' },
  radar: { name: 'Radar', size: 1, cost: 250, days: 6, upkeep: 10, text: 'Sees 3,200 km. Every radar adds to the chance of a contact being picked up.' },
  longRadar: { name: 'Long-range radar', size: 1, cost: 450, days: 10, upkeep: 18, text: 'Sees 4,800 km, half as far again as the radar.' },
  deepRadar: { name: 'Deep radar', size: 1, cost: 600, days: 14, upkeep: 25, text: 'Sees 5,500 km, and misses less.', after: 'deepRadar' },
  defence: { name: 'Missile defence', size: 1, cost: 480, days: 12, upkeep: 15, text: 'Fires at a craft that comes to raid the base. Each adds to its defence.' },
  containment: { name: 'Containment', size: 1, cost: 400, days: 12, upkeep: 15, text: 'Holds 10 hostiles brought back alive. Without it, they die on the way.' },
  psiLab: { name: 'Psi lab', size: 1, cost: 750, days: 16, upkeep: 40, text: 'Trains 10 operatives\' psi skill a month.', after: 'psionics' },
};

/** What it costs to take someone on, how long they take to arrive, and what they are paid a month. Thousands. */
export const STAFF = {
  soldier: { name: 'Operative', cost: 40, hours: 24, salary: 15 },
  // quicker, steadier and better shots than operatives, and frailer (engine/mission.ts); vetted, so slower to come
  investigator: { name: 'Investigator', cost: 60, hours: 48, salary: 20 },
  scientist: { name: 'Scientist', cost: 60, hours: 48, salary: 25 },
  engineer: { name: 'Engineer', cost: 50, hours: 48, salary: 20 },
} as const;

/** The base a campaign starts with: three hangars along the top, and one of everything else round the lift. */
export function starterBase(): Facility[] {
  const built: [FacilityKind, number, number][] = [
    ['hangar', 0, 0], ['hangar', 2, 0], ['hangar', 4, 0],
    ['quarters', 1, 2], ['lift', 2, 2], ['stores', 3, 2],
    ['lab', 1, 3], ['workshop', 2, 3], ['radar', 3, 3],
  ];
  return built.map(([kind, x, y], id) => ({ id: id + 1, kind, x, y, doneAt: 0 }));
}

/** The cells a facility covers, as numbers from 0 to 35. */
export function cellsOf(facility: Pick<Facility, 'kind' | 'x' | 'y'>): number[] {
  const size = FACILITIES[facility.kind].size;
  const cells: number[] = [];
  for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) cells.push((facility.y + dy) * GRID + facility.x + dx);
  return cells;
}

export function facilityAt(world: World, x: number, y: number): Facility | undefined {
  return here(world).facilities.find((f) => cellsOf(f).includes(y * GRID + x));
}

const touching = (a: number, b: number): boolean => {
  const ax = a % GRID;
  const bx = b % GRID;
  return (Math.abs(ax - bx) === 1 && Math.floor(a / GRID) === Math.floor(b / GRID)) || (ax === bx && Math.abs(a - b) === GRID);
};

/** Why a facility cannot go at (x, y), or null if it can. */
export function canPlace(world: World, kind: FacilityKind, x: number, y: number): string | null {
  const def = FACILITIES[kind];
  if (def.after && !world.research.done.includes(def.after)) return 'Not known how to build that yet';
  if (x < 0 || y < 0 || x + def.size > GRID || y + def.size > GRID) return 'It does not fit there';
  const wanted = cellsOf({ kind, x, y });
  const taken = here(world).facilities.flatMap(cellsOf);
  // a new base is an empty grid: its lift goes in first, anywhere; everything else joins on to what is there
  const empty = here(world).facilities.length === 0;
  if (empty && kind !== 'lift') return 'A new base starts with its access lift';
  if (!empty && kind === 'lift') return 'A base has one lift';
  if (wanted.some((c) => taken.includes(c))) return 'Something is there already';
  if (!empty && !wanted.some((c) => taken.some((t) => touching(c, t)))) return 'It has to join on to the rest of the base';
  if (world.funds < def.cost) return 'Not enough money';
  return null;
}

/** Starts building. The money is spent at once; the facility is of use when it is finished. */
export function build(world: World, kind: FacilityKind, x: number, y: number): string | null {
  const refused = canPlace(world, kind, x, y);
  if (refused) return refused;
  const def = FACILITIES[kind];
  world.funds -= def.cost;
  world.ledger.construction += def.cost;
  here(world).facilities.push({ id: world.nextId++, kind, x, y, doneAt: world.time + def.days * DAY });
  return null;
}

/** What the base has room for and can do, counting only what is finished. */
export interface Capacity {
  beds: number;
  labSeats: number;
  workSeats: number;
  hangars: number;
  shelves: number;
  /** The furthest any radar sees, and the best at picking things up. */
  radar: number;
  detect: number;
  /** Every radar on its own: how far it sees, and how good it is. Each one that reaches adds to the chance. */
  radars: { range: number; detect: number }[];
  /** Hostiles that can be kept alive, operatives that can train in a psi lab, and the base's defence. */
  cells: number;
  psiSeats: number;
  defence: number;
}

/** How far each kind of radar sees, in kilometres. */
export const RADAR_KM = { radar: 3200, longRadar: 4800, deepRadar: 5500 } as const;

/** How many each room holds: beds, shelves, benches, cells, chairs in the psi lab. */
export const HOLDS = { quarters: 20, stores: 50, lab: 10, workshop: 10, containment: 10, psiLab: 10 } as const;

export function capacityOf(world: World, without?: Facility): Capacity {
  const count = (kind: FacilityKind): number =>
    here(world).facilities.filter((f) => f.kind === kind && f.doneAt === 0 && f !== without).length;
  // what a skitter said under questioning helps every radar pick their craft out
  const told = world.research.done.includes('skitterLive') ? 1.25 : 1;
  const radars = [
    ...Array.from({ length: count('radar') }, () => ({ range: RADAR_KM.radar, detect: told })),
    ...Array.from({ length: count('longRadar') }, () => ({ range: RADAR_KM.longRadar, detect: 0.9 * told })),
    ...Array.from({ length: count('deepRadar') }, () => ({ range: RADAR_KM.deepRadar, detect: 1.6 * told })),
  ];
  return {
    beds: count('quarters') * HOLDS.quarters,
    labSeats: count('lab') * HOLDS.lab,
    workSeats: count('workshop') * HOLDS.workshop,
    hangars: count('hangar'),
    shelves: count('stores') * HOLDS.stores,
    radar: Math.max(0, ...radars.map((r) => r.range)),
    detect: Math.max(0, ...radars.map((r) => r.detect)),
    radars,
    cells: count('containment') * HOLDS.containment,
    psiSeats: count('psiLab') * HOLDS.psiLab,
    defence: count('defence') * 25,
  };
}

/** Everyone who needs a bed: those here and those on their way. */
export function headcount(world: World): number {
  const coming = here(world).arrivals.filter((a) => a.what === 'soldier' || a.what === 'scientist' || a.what === 'engineer').length;
  return soldiersAt(world).length + here(world).staff.scientists + here(world).staff.engineers + coming;
}

/** Which aircraft stands in which hangar: finished hangars in the order they were built, aircraft
 *  in the order they came, and after them those on order. */
export function hangarsOf(world: World): { facility: Facility; craft: Craft | null; coming: Arrival | null }[] {
  const coming = here(world).arrivals.filter((a) => a.what in CRAFT || a.craft);
  const craft = craftAt(world);
  return here(world).facilities
    .filter((f) => f.kind === 'hangar' && f.doneAt === 0)
    .map((facility, n) => ({ facility, craft: craft[n] ?? null, coming: coming[n - craft.length] ?? null }));
}

/** Gear that takes up shelf space: everything that can be carried, the alloy vests, and the aircraft's
 *  weapons and their rounds (a pack to a shelf). Salvage and the dead for the laboratories are kept
 *  elsewhere; the living are in containment. */
export const SHELVED: readonly string[] = [
  ...ALL_KINDS.filter((k: ItemKind) => k !== 'body'), 'alloyVest', 'flightSuit', 'cannonPlatform', 'rocketPlatform',
  ...Object.keys(AIR_WEAPONS), ...Object.values(AIR_WEAPONS).flatMap((w) => (w.roundsItem ? [w.roundsItem] : [])),
];

/** Shelf space one of a thing takes: a pack of rounds takes one, whatever is in it. */
function shelfShare(item: string): number {
  if (item === 'cannonPlatform' || item === 'rocketPlatform') return 4;
  return 1 / packOf(item);
}

/** Shelf space taken, before rounding up: part of a pack of rounds takes part of a shelf. */
const onShelves = (world: World): number =>
  SHELVED.reduce((sum, item) => sum + (here(world).stores[item] ?? 0) * shelfShare(item), 0);

export function shelved(world: World): number {
  return Math.ceil(onShelves(world));
}

/** Shelf space at the base already spoken for, besides what is on the shelves: gear on its way there, bought or sent
 *  from another base, and what its workshop has still to make (an aircraft, made, goes to a hangar instead). */
export function promised(world: World): number {
  const base = here(world);
  const coming = base.arrivals.reduce((sum, a) => sum + (a.what === 'goods' && a.item && SHELVED.includes(a.item) ? shelfShare(a.item) * (a.count ?? 1) : 0)
    + Object.entries(a.gear ?? {}).reduce((more, [item, n]) => more + (SHELVED.includes(item) ? shelfShare(item) * n : 0), 0), 0);
  const making = base.jobs.reduce((sum, j) => sum + (j.id in CRAFT ? 0 : shelfShare(j.id) * (j.quantity - j.made)), 0);
  return coming + making;
}

/** Is there room on the base's shelves for so many more of a thing, besides what is there and what is spoken for? */
export function roomFor(world: World, item: string, count: number): boolean {
  return roomForAll(world, { [item]: count });
}

/** Is there room on the base's shelves for all of these together, besides what is there and what is spoken for? */
export function roomForAll(world: World, items: Readonly<Record<string, number>>): boolean {
  const more = Object.entries(items).reduce((sum, [item, n]) => sum + (SHELVED.includes(item) ? shelfShare(item) * n : 0), 0);
  return Math.ceil(onShelves(world) + promised(world) + more) <= capacityOf(world).shelves;
}

/** What the shelves hold for one operative: what their kit asks for, loaded clips included, and the vest if it is
 *  not the field vest. Standard issue is never short, and is not counted. */
export function kitClaims(soldier: Soldier): Record<string, number> {
  const claims: Record<string, number> = {};
  const add = (item: string): void => {
    if (GEAR[item as ItemKind]?.issue) return;
    claims[item] = (claims[item] ?? 0) + 1;
  };
  for (const slot of [...soldier.kit.hands, ...soldier.kit.belt, ...soldier.kit.pack]) {
    if (!slot) continue;
    add(slot.kind);
    if (slot.clip) add(slot.clip);
  }
  if (soldier.vest === 'alloy') add('alloyVest');
  if (soldier.vest === 'flight') add('flightSuit');
  return claims;
}

/** Gear at the base that is spoken for, by item: in the kits and on the backs of the operatives here (not of those
 *  out on a mission, whose gear left the shelves with them), loaded in the transports' holds, and the platforms
 *  loaded. Standard issue is never counted. What is spoken for stays on the shelves until take-off. */
export function claimed(world: World): Record<string, number> {
  const out: Record<string, number> = {};
  const add = (item: string, n: number): void => {
    if (n > 0 && !GEAR[item as ItemKind]?.issue) out[item] = (out[item] ?? 0) + n;
  };
  for (const soldier of soldiersAt(world)) {
    if (world.away?.soldierIds.includes(soldier.id)) continue;
    for (const [item, n] of Object.entries(kitClaims(soldier))) add(item, n);
  }
  for (const load of loadsAt(world)) {
    for (const [item, n] of Object.entries(load.hold)) add(item, n ?? 0);
    for (const platform of load.platforms) add(platform === 'cannon' ? 'cannonPlatform' : 'rocketPlatform', 1);
  }
  return out;
}

/** How many of a thing on the shelves are not spoken for: what can still be handed out, sold, sent or used up.
 *  Below nought when a kit asks for more than came home. */
export function free(world: World, item: string): number {
  return (here(world).stores[item] ?? 0) - (claimed(world)[item] ?? 0);
}

/** What the hostiles held alive are kept under in the stores. */
const LIVE: readonly string[] = ['liveSkitter', 'liveWarder', 'liveDrifter'];

/** The hostiles held alive. */
export function held(world: World): number {
  return LIVE.reduce((sum, item) => sum + (here(world).stores[item] ?? 0), 0);
}

/** Brings the radar's reach into line with what is built. Called whenever the base changes. */
export function refreshBase(world: World): void {
  const capacity = capacityOf(world);
  here(world).radar = capacity.radar;
  here(world).detect = capacity.detect;
}

/** Why a facility cannot be taken down, or null if it can. */
export function canDismantle(world: World, id: number): string | null {
  const facility = here(world).facilities.find((f) => f.id === id);
  if (!facility) return 'Nothing there';
  if (facility.kind === 'lift') return 'The lift is the only way in';
  // everything left has to be reachable from the lift through parts that touch
  const rest = here(world).facilities.filter((f) => f !== facility);
  const lift = rest.find((f) => f.kind === 'lift');
  const reached = new Set<Facility>(lift ? [lift] : []);
  for (let grew = true; grew; ) {
    grew = false;
    for (const f of rest) {
      if (reached.has(f)) continue;
      if ([...reached].some((r) => cellsOf(r).some((a) => cellsOf(f).some((b) => touching(a, b))))) {
        reached.add(f);
        grew = true;
      }
    }
  }
  if (reached.size < rest.length) return 'That would cut part of the base off';
  if (facility.doneAt !== 0) return null; // not finished: nothing depends on it yet
  const left = capacityOf(world, facility);
  if (craftAt(world).length + craftComing(world) > left.hangars) return 'An aircraft would have nowhere to stand';
  if (headcount(world) > left.beds) return 'People would have nowhere to sleep';
  // what is on its way counts, as it does when gear or hostiles are sent for
  if (Math.ceil(onShelves(world) + promised(world)) > left.shelves) return 'The gear on its shelves would have nowhere to go';
  const liveComing = here(world).arrivals.reduce((sum, a) => sum + (a.what === 'goods' && LIVE.includes(a.item ?? '') ? a.count ?? 1 : 0), 0);
  if (held(world) + liveComing > left.cells) return 'The hostiles held in it would have nowhere to go';
  return null;
}

/** Takes a facility down. Nothing is paid back. */
export function dismantle(world: World, id: number): string | null {
  const refused = canDismantle(world, id);
  if (refused) return refused;
  here(world).facilities = here(world).facilities.filter((f) => f.id !== id);
  refreshBase(world);
  return null;
}

/** Takes someone on. They are paid for now and arrive in a day or two. */
export function hire(world: World, what: keyof typeof STAFF): string | null {
  const terms = STAFF[what];
  if (headcount(world) >= capacityOf(world).beds) return 'No bed for them: build more living quarters';
  if (world.funds < terms.cost) return 'Not enough money';
  world.funds -= terms.cost;
  world.ledger.purchases += terms.cost;
  // an investigator arrives as any recruit does, and is made one on arriving
  here(world).arrivals.push({ from: world.time, time: world.time + terms.hours * HOUR, ...(what === 'investigator' ? { what: 'soldier', investigator: true } : { what }) });
  return null;
}

/** Lets a scientist or an engineer go. */
export function release(world: World, what: 'scientist' | 'engineer'): string | null {
  const refused = cannotSpare(here(world), what);
  if (refused) return refused === 'nobody' ? 'There is nobody to let go' : refused;
  freeOne(here(world), what);
  here(world).staff[what === 'scientist' ? 'scientists' : 'engineers']--;
  // one of the free ones goes, by name, as when one is sent to another base
  sendOff(here(world), what);
  return null;
}

/** Before a scientist leaves: takes one off the last project with anyone on it, if none is free. */
function freeOne(base: Base, what: 'scientist' | 'engineer'): void {
  if (what !== 'scientist' || base.research.reduce((sum, p) => sum + p.scientists, 0) < base.staff.scientists) return;
  const project = [...base.research].reverse().find((p) => p.scientists > 0);
  if (!project) return;
  project.scientists--;
  const person = [...(base.people?.scientists ?? [])].reverse().find((p) => p.on === project.id);
  if (person) person.on = null;
}

/** Why no scientist or engineer at a base can be spared, to be let go or sent away: 'nobody' if there is none at all,
 *  or a reason if every one is at work; null if one can. */
export function cannotSpare(base: Base, what: 'scientist' | 'engineer'): string | null {
  const key = what === 'scientist' ? 'scientists' : 'engineers';
  if (base.staff[key] <= 0) return 'nobody';
  const busy = what === 'scientist' ? base.research.reduce((sum, p) => sum + p.scientists, 0) : base.jobs.reduce((sum, j) => sum + j.engineers, 0);
  // scientists nobody assigned by hand can be taken off what they are on
  if (what === 'scientist' && base.auto?.includes('labs')) return null;
  if (busy >= base.staff[key]) return `Every ${what} here is at work: take one off a ${what === 'scientist' ? 'project' : 'job'} first`;
  return null;
}

/** Aircraft on order or being built, that will need a hangar. */
export function craftComing(world: World): number {
  return here(world).arrivals.filter((a) => a.what in CRAFT || a.craft).length +
    here(world).jobs.filter((j) => j.id in CRAFT).reduce((sum, j) => sum + j.quantity - j.made, 0);
}

/** What it costs to have a leased aircraft brought to the base: the lease runs from then on. */
export const DELIVERY = 50;

/** Orders a leased aircraft. It needs a hangar of its own, and takes five days to come. */
export function orderCraft(world: World, kind: CraftKind): string | null {
  if (!CRAFT[kind].leased) return 'That one is built in the workshop, not leased';
  if (craftAt(world).length + craftComing(world) >= capacityOf(world).hangars) return 'No hangar for it';
  if (world.funds < DELIVERY) return 'Not enough money';
  world.funds -= DELIVERY;
  world.ledger.purchases += DELIVERY;
  here(world).arrivals.push({ from: world.time, time: world.time + 5 * DAY, what: kind });
  return null;
}

/** What the unit costs in a month, every base together: pay by kind of staff, upkeep by kind of room, and the leases
 *  and upkeep of the aircraft, one by one. Thousands. */
export function costBreakdown(world: World): {
  staff: { label: string; count: number; each: number }[];
  rooms: { label: string; count: number; each: number }[];
  craft: { label: string; amount: number }[];
} {
  // those on their way from one base to another are paid, and their aircraft leased, as if they were there
  const moving = world.bases.flatMap((b) => b.arrivals);
  const onTheWay = (what: 'scientist' | 'engineer'): number => moving.filter((a) => a.what === what && a.moving).length;
  const staff = [
    { label: 'Operatives', count: world.soldiers.filter((s) => s.alive && !s.investigator).length, each: STAFF.soldier.salary },
    { label: 'Investigators', count: world.soldiers.filter((s) => s.alive && s.investigator).length, each: STAFF.investigator.salary },
    { label: 'Scientists', count: world.bases.reduce((sum, b) => sum + b.staff.scientists, 0) + onTheWay('scientist'), each: STAFF.scientist.salary },
    { label: 'Engineers', count: world.bases.reduce((sum, b) => sum + b.staff.engineers, 0) + onTheWay('engineer'), each: STAFF.engineer.salary },
  ];
  const built = world.bases.flatMap((b) => b.facilities).filter((f) => f.doneAt === 0);
  const kinds = [...new Set(built.map((f) => f.kind))];
  const rooms = kinds.map((kind) => ({
    label: FACILITIES[kind].name, count: built.filter((f) => f.kind === kind).length, each: FACILITIES[kind].upkeep,
  }));
  const craft = [...world.craft, ...moving.flatMap((a) => (a.craft ? [a.craft] : []))]
    .map((c) => ({ label: `${c.name} (${CRAFT[c.kind].leased ? 'lease' : 'upkeep'})`, amount: CRAFT[c.kind].monthly }));
  return { staff, rooms, craft };
}

export function monthlyCosts(world: World): { salaries: number; upkeep: number; leases: number } {
  const { staff, rooms, craft } = costBreakdown(world);
  return {
    salaries: staff.reduce((sum, s) => sum + s.count * s.each, 0),
    upkeep: rooms.reduce((sum, r) => sum + r.count * r.each, 0),
    leases: craft.reduce((sum, c) => sum + c.amount, 0),
  };
}

/** Facilities whose building time is up are finished. Returns the ones that were. */
export function finishBuilding(world: World): Facility[] {
  const finished = here(world).facilities.filter((f) => f.doneAt !== 0 && world.time >= f.doneAt);
  for (const facility of finished) {
    facility.doneAt = 0;
    note(world, `The ${FACILITIES[facility.kind].name.toLowerCase()} is finished.`, 'good');
  }
  if (finished.length > 0) refreshBase(world);
  return finished;
}

/** Arrivals whose time has come, taken off the list. */
export function dueArrivals(world: World): Arrival[] {
  const due = here(world).arrivals.filter((a) => world.time >= a.time);
  if (due.length > 0) here(world).arrivals = here(world).arrivals.filter((a) => !due.includes(a));
  return due;
}

/** Changes what is in one of a fighter's weapon bays, at the base. The old weapon and what was left of its
 *  rounds go back on the shelves; the new one comes off them, empty, and the craft is rearmed before it is ready:
 *  at once if it was ready, otherwise once what is being done to it is done. */
export function armBay(world: World, craftId: number, bay: number, weapon: AirWeaponId | null): string | null {
  const craft = world.craft.find((c) => c.id === craftId);
  if (!craft) return 'No such craft';
  if (craft.base !== here(world).id) return `${craft.name} is at another base`;
  if (bay < 0 || bay >= CRAFT[craft.kind].bays) return 'No such bay';
  if (craft.status !== 'ready' && craft.status !== 'refuelling' && craft.status !== 'rearming' && craft.status !== 'repairs') {
    return `${craft.name} is not at the base`;
  }
  const old = craft.weapons[bay] ?? null;
  if (old === weapon) return null;
  if (weapon && (here(world).stores[weapon] ?? 0) <= 0) return `No ${AIR_WEAPONS[weapon].name} on the shelves: buy one`;
  if (old) {
    here(world).stores[old] = (here(world).stores[old] ?? 0) + 1;
    const rounds = AIR_WEAPONS[old].roundsItem;
    if (rounds) here(world).stores[rounds] = (here(world).stores[rounds] ?? 0) + (craft.ammo[bay] ?? 0);
  }
  if (weapon) here(world).stores[weapon] = (here(world).stores[weapon] ?? 0) - 1;
  craft.weapons[bay] = weapon;
  craft.ammo[bay] = 0;
  // a craft being refuelled or mended goes on with that, and is rearmed after it: see nextStage in world.ts
  if (craft.status === 'ready') {
    craft.status = 'rearming';
    craft.readyAt = world.time + HOUR / 2;
  }
  return null;
}

/* ---------- more bases ---------- */

/** How far apart two bases have to be. */
export const BASE_SPACING_KM = 600;

/** What a new base costs to dig, by where it goes: land costs more where the region is rich. Thousands. */
export function newBaseCost(at: LonLat): number {
  const region = regionAt(at);
  return 400 + (region ? region.funding * 2 : 0);
}

/** Why a new base cannot go here, or null if it can. */
export function cannotFound(world: World, at: LonLat): string | null {
  if (world.bases.length >= MAX_BASES) return `The unit can run ${MAX_BASES} bases, no more`;
  if (!isLand(at)) return 'A base has to go on land';
  if (world.bases.some((b) => distanceKm(b, at) < BASE_SPACING_KM)) return `Too close to another base: they have to be ${BASE_SPACING_KM} km apart`;
  if (world.funds < newBaseCost(at)) return 'Not enough money';
  return null;
}

/** Digs a new base: an empty grid, to be built up from its access lift. The rules then look at it. */
export function foundBase(world: World, at: LonLat, name: string): string | null {
  const refused = cannotFound(world, at);
  if (refused) return refused;
  const called = cleanName(name);
  if (!called) return 'The base needs a name';
  const cost = newBaseCost(at);
  world.funds -= cost;
  world.ledger.construction += cost;
  const base: Base = {
    id: world.nextId++, name: called, lon: at.lon, lat: at.lat, radar: 0, detect: 0, facilities: [], staff: { scientists: 0, engineers: 0 },
    stores: {}, hold: {}, arrivals: [], research: [], jobs: [], exposure: 0, platforms: [], ...(world.quick ? { auto: ['shelves', 'labs', 'rota'] } : {}),
  };
  world.bases.push(base);
  world.here = base.id;
  note(world, `Work has started on ${called}, in ${regionAt(at)?.name ?? 'land no region pays for'}. It needs an access lift first.`, 'good');
  return null;
}

/** Something to move from the base the rules are looking at to another. */
export type Transfer =
  | { kind: 'soldier'; id: number }
  | { kind: 'scientist' }
  | { kind: 'engineer' }
  | { kind: 'item'; item: string; count: number }
  | { kind: 'craft'; id: number };

/** What moving between two bases costs and how long it takes, by how far apart they are: hours on the way, and
 *  thousands for each person, each piece of gear and each aircraft, each with something more for every whole
 *  stretch of the way. An aircraft flies itself, and pays its fuel. */
export function transferTerms(from: LonLat, to: LonLat): { hours: number; person: number; item: number; craft: number } {
  const km = distanceKm(from, to);
  const every = (stretch: number): number => Math.floor(km / stretch);
  return { hours: 6 + every(600), person: 4 + every(1500), item: 1 + every(5000), craft: 10 + every(1000) };
}

/** Sends something to another base. It leaves now, is paid for now, and arrives when the terms say. */
export function transfer(world: World, what: Transfer, toId: number): string | null {
  const from = here(world);
  const to = world.bases.find((b) => b.id === toId);
  if (!to || to === from) return 'Nowhere to send it';
  const terms = transferTerms(from, to);
  const time = world.time + terms.hours * HOUR;
  const there = <T>(run: () => T): T => atBase(world, to, run);
  const room = (): Capacity => there(() => capacityOf(world));
  const pay = (cost: number): string | null => {
    if (world.funds < cost) return 'Not enough money';
    world.funds -= cost;
    world.ledger.transfers += cost;
    return null;
  };
  if (what.kind === 'soldier' || what.kind === 'scientist' || what.kind === 'engineer') {
    if (there(() => headcount(world)) >= room().beds) return `No bed for them at ${to.name}`;
    if (what.kind === 'soldier') {
      const soldier = world.soldiers.find((s) => s.id === what.id && s.alive && s.base === from.id);
      if (!soldier) return 'Nobody of that name here';
      if (world.away?.soldierIds.includes(soldier.id)) return 'They are on a mission';
      // their kit goes with them, as far as the shelves here hold it, and needs room on the shelves there
      const gear: Record<string, number> = {};
      for (const [item, n] of Object.entries(kitClaims(soldier))) {
        const got = Math.min(n, Math.max(0, from.stores[item] ?? 0));
        if (got > 0) gear[item] = got;
      }
      if (!there(() => roomForAll(world, gear))) return `No room on the shelves at ${to.name} for their kit`;
      const refused = pay(terms.person);
      if (refused) return refused;
      for (const [item, n] of Object.entries(gear)) from.stores[item] = (from.stores[item] ?? 0) - n;
      soldier.base = 0; // on the way
      soldier.squad = false;
      delete soldier.craft;
      // the psi lab they were down for is not the one where they are going
      soldier.psiTraining = false;
      to.arrivals.push({ from: world.time, time, what: 'soldier', soldierId: soldier.id, ...(Object.keys(gear).length ? { gear } : {}) });
      return null;
    }
    const key = what.kind === 'scientist' ? 'scientists' : 'engineers';
    const spare = cannotSpare(from, what.kind);
    if (spare) return spare === 'nobody' ? `No ${what.kind} here to send` : spare;
    const refused = pay(terms.person);
    if (refused) return refused;
    freeOne(from, what.kind);
    from.staff[key]--;
    // one of the free ones goes, by name, if the base knows them by name
    const name = sendOff(from, what.kind);
    to.arrivals.push({ from: world.time, time, what: what.kind, moving: true, ...(name ? { name } : {}) });
    return null;
  }
  if (what.kind === 'item') {
    const have = from.stores[what.item] ?? 0;
    // what is spoken for (in a kit, in the hold, a platform loaded) stays
    const count = Math.min(what.count, free(world, what.item));
    if (count <= 0) return have > 0 ? 'Everything of it here is spoken for' : 'None on the shelves here';
    if (SHELVED.includes(what.item) && !there(() => roomFor(world, what.item, count))) return `No room on the shelves at ${to.name}`;
    // the living have to be kept in containment, with room for those already on their way there
    if (LIVE.includes(what.item)) {
      const coming = to.arrivals.reduce((sum, a) => sum + (a.what === 'goods' && LIVE.includes(a.item ?? '') ? a.count ?? 1 : 0), 0);
      if (there(() => held(world)) + coming + count > room().cells) return `No room in containment at ${to.name}`;
    }
    // paid for by the piece of gear: a pack of rounds is one, and so is what is left of one
    const refused = pay(terms.item * Math.ceil(count / packOf(what.item)));
    if (refused) return refused;
    from.stores[what.item] = have - count;
    to.arrivals.push({ from: world.time, time, what: 'goods', item: what.item, count });
    return null;
  }
  const craft = world.craft.find((c) => c.id === what.id && c.base === from.id);
  if (!craft) return 'No such aircraft here';
  if (craft.status !== 'ready') return `${craft.name} is not ready to fly`;
  if (there(() => craftAt(world).length + craftComing(world)) >= room().hangars) return `No hangar for it at ${to.name}`;
  const refused = pay(terms.craft);
  if (refused) return refused;
  // its squad stays, and what was loaded for it stays on the shelves
  unload(world, craft);
  world.craft = world.craft.filter((c) => c !== craft);
  to.arrivals.push({ from: world.time, time, what: craft.kind, craft });
  return null;
}
