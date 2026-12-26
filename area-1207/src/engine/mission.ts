/* Starting a mission: the site, the squad that walks onto it with what it carries, the crew at their
 * posts, and what it has been sent to do. Ending one: who comes home, what comes home with them, and
 * the scorecard. */

import type {
  AmmoId, Cell, Dir, Facility, GameState, GroundItem, Item, ItemKind, Kit, KitSlot, MapState, Mission, MissionKind, Objective, ObjectiveId,
  PlatformKind, Soldier, SoldierStats, Unit, UnitKind, VestId,
} from '../state/types.ts';
import { type Rng, makeRng } from '../state/rng.ts';
import { F, FLOORS, KINDS, O, OBJECTS, W, WAY_OUT } from './tiles.ts';
import { ARMS, GEAR, VESTS, carried, isUp, makeItem } from './items.ts';
import { idx } from './grid.ts';
import { type SiteOptions, baseSite, generateSite, infiltrationSite, outpostSite } from './mapgen.ts';
import { RANKS, rankIndex } from './ranks.ts';
import { FAIR, type Level, levelOf } from './levels.ts';
import { COLOURS, PLATFORM_ARMS } from './roster.ts';

export const FIRST_NAMES = [
  'Ana', 'Idris', 'Mei', 'Tomas', 'Noor', 'Kofi', 'Elin', 'Rafa', 'Yuki', 'Dara', 'Lena', 'Omar',
  'Sana', 'Milo', 'Ines', 'Jonas', 'Thabo', 'Vera', 'Arun', 'Signe',
];
export const LAST_NAMES = [
  'Okafor', 'Lindqvist', 'Moreau', 'Tanaka', 'Haddad', 'Novak', 'Castillo', 'Byrne', 'Mwangi', 'Keller',
  'Sousa', 'Petrov', 'Fofana', 'Brandt', 'Iyer', 'Halloran', 'Zubiri', 'Aalto', 'Ferreira', 'Nakamura',
  'Ozturk', 'Varga', 'Quispe', 'Dlamini', 'Eriksen', 'Mbeki', 'Romano', 'Sato', 'Kowalski', 'Achebe',
];
const CODE_FIRST = ['Quiet', 'Amber', 'Hollow', 'Paper', 'Winter', 'Glass', 'Low', 'Copper', 'Second', 'Pale', 'Long', 'Blind'];
const CODE_SECOND = ['Harrow', 'Lantern', 'Orchard', 'Kestrel', 'Furrow', 'Signal', 'Tide', 'Sparrow', 'Meadow', 'Anvil', 'Ledger', 'Thistle'];

function rollStats(rng: Rng, investigator = false): SoldierStats {
  // an investigator is quicker, steadier and a better shot, and frailer: trained to watch and to talk, not to carry
  if (investigator) {
    return {
      timeUnits: rng.int(56, 70),
      stamina: rng.int(40, 62),
      health: rng.int(26, 36),
      bravery: rng.int(4, 8) * 10,
      reactions: rng.int(50, 75),
      accuracy: rng.int(50, 78),
      strength: rng.int(16, 32),
      throwing: rng.int(45, 75),
    };
  }
  return {
    timeUnits: rng.int(52, 66),
    stamina: rng.int(44, 70),
    health: rng.int(30, 42),
    bravery: rng.int(2, 6) * 10,
    reactions: rng.int(30, 60),
    accuracy: rng.int(40, 70),
    strength: rng.int(20, 40),
    throwing: rng.int(50, 80),
  };
}

/** Standard issue: a carbine, loaded, a spare clip on the belt. */
export function issueKit(): Kit {
  return { hands: [{ kind: 'carbine', clip: 'carbineClip' }, null], belt: [{ kind: 'carbineClip' }], pack: [] };
}

/** Someone new for the roster, posted to a base: an operative, or an investigator. `taken` holds the surnames already in
 *  use: no two alike, since lists show surnames only. */
export function recruit(rng: Rng, id: number, taken: Set<string>, base = 1, investigator = false): Soldier {
  let surname = '';
  for (let tries = 0; tries < 60; tries++) {
    surname = rng.pick(LAST_NAMES);
    if (!taken.has(surname)) break;
  }
  taken.add(surname);
  // psi strength comes from who they are, not from the dice: it is there from birth, unknown until tested
  const stats = { ...rollStats(rng, investigator), psiStrength: 10 + (Math.imul(id + 1, 2654435761) >>> 0) % 81, psiSkill: 0 };
  return {
    id, name: `${rng.pick(FIRST_NAMES)} ${surname}`, rank: RANKS[0],
    stats, health: stats.health, kills: 0, missions: 0, alive: true,
    squad: false, kit: issueKit(), vest: 'field', base, color: id % COLOURS,
    ...(investigator ? { investigator: true } : {}),
  };
}

/** What an operative actually carries onto the ground: a kit, with only what could be found for it. */
export interface Loadout {
  soldier: Soldier;
  kit: Kit;
  vest: VestId;
}

const freshExp = (): Unit['exp'] => ({ shots: 0, hits: 0, throws: 0, reactions: 0, melee: 0, hurt: 0, nerve: 0 });

function itemFrom(mission: Pick<Mission, 'nextItem'>, slot: KitSlot): Item {
  return makeItem(mission, slot.kind, slot.clip);
}

/** An operative on the ground, made from someone on the roster and what they carry. */
function operative(mission: Pick<Mission, 'nextItem'>, load: Loadout, id: number, at: Cell, facing: Dir): Unit {
  const { soldier, kit } = load;
  return {
    id, name: soldier.name, rank: soldier.rank, faction: 'squad', kind: 'operative', ...at, facing, kneeling: false,
    stats: { ...soldier.stats }, tu: soldier.stats.timeUnits, energy: soldier.stats.stamina, health: soldier.health, morale: 100,
    reserve: 'none', kills: 0, post: null, goal: null, soldierId: soldier.id, ...(soldier.color === undefined ? {} : { color: soldier.color }),
    ...(soldier.investigator ? { investigator: true } : {}),
    armor: { ...VESTS[load.vest] }, vest: load.vest,
    hands: [kit.hands[0] ? itemFrom(mission, kit.hands[0]) : null, kit.hands[1] ? itemFrom(mission, kit.hands[1]) : null],
    belt: kit.belt.map((slot) => itemFrom(mission, slot)),
    pack: kit.pack.map((slot) => itemFrom(mission, slot)),
    hand: 0, wounds: {}, stun: 0, exp: freshExp(), done: false,
  };
}

const CIVILIAN_NAMES = ['Townsman', 'Townswoman', 'Shopkeeper', 'Driver', 'Child', 'Old man', 'Old woman', 'Postman', 'Nurse', 'Student'];

/** Someone who lives in the town: no weapon, no armour, and a wish to be elsewhere. */
function civilian(rng: Rng, id: number, at: Cell): Unit {
  const stats: SoldierStats = { timeUnits: rng.int(44, 56), stamina: 60, health: rng.int(14, 22), bravery: 20, reactions: 20, accuracy: 20, strength: 20, throwing: 40 };
  return {
    id, name: rng.pick(CIVILIAN_NAMES), rank: '', faction: 'civilian', kind: 'civilian', ...at, facing: rng.int(0, 7) as Dir, kneeling: false,
    stats, tu: stats.timeUnits, energy: stats.stamina, health: stats.health, morale: 100,
    reserve: 'none', kills: 0, post: null, goal: null, soldierId: null,
    armor: { front: 0, side: 0, rear: 0, under: 0 }, hands: [null, null], belt: [], pack: [],
    hand: 0, wounds: {}, stun: 0, exp: freshExp(), done: false,
  };
}

type HostileKind = 'skitter' | 'warder' | 'drifter';
type Range = readonly [number, number];

/** What each kind of hostile is like: the range each of its stats is rolled in (one number, where it does not vary),
 *  before the level makes them better or worse shots, quicker or slower to react, steadier or not. A skitter is
 *  quick and frail; a warder slow, tough and a better shot; a drifter in between, and it flies. */
export const HOSTILE_STATS: Record<HostileKind, Record<'timeUnits' | 'stamina' | 'health' | 'bravery' | 'reactions' | 'accuracy' | 'strength' | 'throwing', Range>> = {
  warder: { timeUnits: [48, 54], stamina: [70, 70], health: [36, 44], bravery: [80, 80], reactions: [40, 52], accuracy: [54, 66], strength: [40, 40], throwing: [50, 50] },
  drifter: { timeUnits: [62, 70], stamina: [80, 80], health: [26, 32], bravery: [60, 60], reactions: [50, 60], accuracy: [50, 60], strength: [25, 25], throwing: [50, 50] },
  skitter: { timeUnits: [66, 74], stamina: [90, 90], health: [17, 23], bravery: [40, 40], reactions: [48, 62], accuracy: [42, 54], strength: [20, 20], throwing: [50, 50] },
};

/** Their minds: psi strength and skill. The warders reach into minds; the others hardly at all. */
export const HOSTILE_PSI: Record<HostileKind, { strength: number; skill: number }> = {
  warder: { strength: 85, skill: 60 }, drifter: { strength: 45, skill: 0 }, skitter: { strength: 25, skill: 0 },
};

/** One of the wreck's crew, armed. */
function hostile(mission: Pick<Mission, 'nextItem'>, rng: Rng, id: number, kind: HostileKind, at: Cell, facing: Dir, post: Cell | null, level: Level): Unit {
  // rolled in the order the stats are listed, so that a seed gives the same crew it always has
  const roll = Object.fromEntries(Object.entries(HOSTILE_STATS[kind]).map(([key, [lo, hi]]) => [key, lo === hi ? lo : rng.int(lo, hi)]));
  const base = roll as unknown as SoldierStats;
  // the level makes them better or worse shots, quicker or slower to react, steadier or not
  const stats: SoldierStats = {
    ...base,
    psiStrength: HOSTILE_PSI[kind].strength,
    psiSkill: HOSTILE_PSI[kind].skill,
    accuracy: Math.max(10, base.accuracy + level.aim),
    reactions: Math.max(10, base.reactions + level.reactions),
    bravery: Math.max(10, Math.min(110, base.bravery + level.bravery)),
  };
  const arms = ARMS[kind];
  return {
    id, name: kind === 'warder' ? 'Warder' : kind === 'drifter' ? 'Drifter' : 'Skitter', rank: '', faction: 'hostile', kind, ...at, facing, kneeling: false,
    stats, tu: stats.timeUnits, energy: stats.stamina, health: stats.health, morale: 100,
    reserve: 'none', kills: 0, post, goal: null, soldierId: null,
    armor: { ...KINDS[kind].armor },
    hands: [{ ...makeItem(mission, arms.gun, arms.clip), theirs: true }, null], belt: [makeItem(mission, arms.clip)], pack: [],
    hand: 0, wounds: {}, stun: 0, exp: freshExp(), done: false,
  };
}

/** Counts the cells a unit could stand on: the base of the "surveyed" percentage. */
function countStandable(map: MapState, exploredOnly: boolean): number {
  let count = 0;
  for (let i = 0; i < map.floor.length; i++) {
    const floor = map.floor[i]!;
    if (floor === F.None || FLOORS[floor]!.seeThrough || OBJECTS[map.obj[i]!]!.blocksMove) continue;
    if (!exploredOnly || (map.explored[i]! & 1) !== 0) count++;
  }
  return count;
}

/** How much of the site the squad has seen, from 0 to 100. */
export function surveyed(mission: Mission): number {
  return Math.round((100 * countStandable(mission.map, true)) / Math.max(1, mission.walkable));
}

/** Is a cell part of the way out: the landing zone, where the transport stands, or the lift the squad came down on? */
export function onLandingZone(mission: Mission, at: Cell): boolean {
  return WAY_OUT.has(mission.map.floor[idx(mission.map, at.x, at.y, at.z)]!);
}

/** The squad came down on the way out and has seen all of it, and what the hold put on it, even behind them. */
export function knowTheWayOut(map: MapState): void {
  const { w, h } = map;
  for (let i = 0; i < map.floor.length; i++) {
    if (!WAY_OUT.has(map.floor[i]!)) continue;
    // the cell, and its walls on every side (as sight marks them)
    map.explored[i] = map.explored[i]! | 7;
    if (Math.floor(i / w) % h + 1 < h) map.explored[i + w] = map.explored[i + w]! | 2;
    if (i % w + 1 < w) map.explored[i + 1] = map.explored[i + 1]! | 4;
  }
}

/** Who is aboard the craft the squad is sent to. */
export interface Crew {
  warders: number;
  skitters: number;
  /** The ones that fly, from the third month on. */
  drifters?: number;
}

export interface MissionOptions {
  edge?: Mission['edge'];
  /** Spare gear from the transport's hold: it is put down on the landing zone. */
  hold?: readonly ItemKind[];
  /** What the wreck's alloy is worth, if the site is secured. */
  alloys?: number;
  /** How hard the hostiles are: an index into LEVELS. Fair if not given. */
  level?: number;
  /** What kind of mission it is: a craft on the ground if not given. */
  kind?: MissionKind;
  /** The ground, the craft on it and the hour, for a mission out in the open. */
  site?: SiteOptions;
  /** For a raid on the base: its plan. */
  facilities?: readonly Facility[];
  /** For a terror site: how many people are about. */
  civilians?: number;
  /** Heavy weapon platforms in the transport, and how many loads each has for its weapon. */
  platforms?: readonly { kind: PlatformKind; clips: number }[];
  quick?: boolean | undefined;
}

/** A heavy weapon platform: no nerve, no hands but for its own weapon, loaded if there was a load for it. */
function platformUnit(mission: Pick<Mission, 'nextItem'>, kind: PlatformKind, clips: number, id: number, at: Cell, facing: Dir): Unit {
  const arms = PLATFORM_ARMS[kind];
  const stats: SoldierStats = { timeUnits: 56, stamina: 200, health: 90, bravery: 110, reactions: 45, accuracy: 70, strength: 99, throwing: 0, psiStrength: 0, psiSkill: 0 };
  const gun = makeItem(mission, arms.gun, clips > 0 ? arms.clip : null);
  return {
    id, name: kind === 'cannon' ? 'Cannon platform' : 'Rocket platform', rank: '', faction: 'squad', kind: 'platform', ...at, facing, kneeling: false,
    stats, tu: stats.timeUnits, energy: stats.stamina, health: stats.health, morale: 100,
    reserve: 'none', kills: 0, post: null, goal: null, soldierId: null,
    armor: { ...KINDS.platform.armor }, hands: [gun, null], belt: clips > 1 ? [makeItem(mission, arms.clip)] : [], pack: [],
    hand: 0, wounds: {}, stun: 0, exp: freshExp(), done: false,
  };
}

/** What each kind of mission is sent to do. */
function objectivesFor(kind: MissionKind, core: boolean, quick: boolean): Objective[] {
  const find = (what: string): Objective => ({ id: 'core', text: quick ? `Bonus: find its ${what} before the last of them falls` : `Find its ${what}`, done: false });
  const clear = (text: string): Objective => ({ id: 'clear', text, done: false });
  if (kind === 'terror') return [clear('Neutralise them'), { id: 'civilians', text: 'Keep the townspeople alive', done: false }];
  if (kind === 'outpost') return [clear('Neutralise its garrison'), find('control room')];
  if (kind === 'infiltration') {
    return [
      { id: 'ingress', text: 'Find the way into their outpost', done: false },
      { id: 'quiet', text: 'Get inside before they raise the alarm', done: false },
      clear('Neutralise its garrison'),
      find('control room'),
      { id: 'unharmed', text: 'Let no townsperson come to harm', done: false },
    ];
  }
  if (kind === 'defence') return [clear('Drive them out of the base')];
  return [
    clear('Neutralise its crew'),
    { id: 'locate', text: 'Locate the wreck', done: false },
    { id: 'enter', text: 'Get an operative inside', done: false },
    ...(core ? [find('power source')] : []),
  ];
}

/** Where the transport's spare gear goes down: on the landing zone, a kind to a cell, on cells nobody stands on.
 *  Cells the squad would hide from view are used only when there is no other (the camera looks from the
 *  south-east, so whoever stands just south or east of a cell is drawn over it); kinds share a cell before
 *  one of those is used. The cells the squad could have stood on come after the rest (the edges of a landing
 *  mat are kept for the hold), then the nearest to the squad's first cell. With no cell to spare, it all lies
 *  at the feet of the first of them. */
function holdOnTheGround(site: { map: MapState; spawns: readonly Cell[] }, units: readonly Unit[], lz: Cell, hold: readonly Item[]): GroundItem[] {
  const { map } = site;
  const standing = new Set(units.map((u) => idx(map, u.x, u.y, u.z)));
  const squad = new Set(units.filter((u) => u.faction === 'squad').map((u) => idx(map, u.x, u.y, u.z)));
  const spawns = new Set(site.spawns.map((c) => idx(map, c.x, c.y, c.z)));
  const inside = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < map.w && y < map.h;
  const hidden = (c: Cell): boolean => [[1, 1], [1, 0], [0, 1]].some(([dx, dy]) => inside(c.x + dx!, c.y + dy!) && squad.has(idx(map, c.x + dx!, c.y + dy!, c.z)));
  const free: { cell: Cell; hidden: boolean; rank: number }[] = [];
  for (let y = lz.y - 6; y <= lz.y + 6; y++) {
    for (let x = lz.x - 6; x <= lz.x + 6; x++) {
      if (!inside(x, y)) continue;
      const i = idx(map, x, y, lz.z);
      if (!WAY_OUT.has(map.floor[i]!) || map.obj[i] !== O.None || standing.has(i)) continue;
      const cell = { x, y, z: lz.z };
      free.push({ cell, hidden: hidden(cell), rank: (spawns.has(i) ? 100 : 0) + Math.hypot(x - lz.x, y - lz.y) });
    }
  }
  const shown = free.filter((c) => !c.hidden);
  const cells = (shown.length > 0 ? shown : free).sort((a, b) => a.rank - b.rank);
  const kinds = [...new Set(hold.map((item) => item.kind))];
  return hold.map((item) => {
    const at = cells.length > 0 ? cells[kinds.indexOf(item.kind) % cells.length]!.cell : lz;
    return { x: at.x, y: at.y, z: at.z, item };
  });
}

/** Builds a mission: the site grown from a seed, the squad put down on its landing zone with what it
 *  carries, the crew at their posts. Also returns where the dice stand afterwards. */
export function missionFor(seed: number, squad: readonly Loadout[], crew: Crew, options: MissionOptions = {}): { mission: Mission; rng: number } {
  const kind = options.kind ?? 'wreck';
  const night = options.site?.night ?? false;
  const site = kind === 'outpost' ? outpostSite(seed, night)
    : kind === 'infiltration' ? infiltrationSite(seed)
    : kind === 'defence' ? baseSite(options.facilities ?? [], seed)
    : generateSite(seed, options.site);
  const rng = makeRng((seed ^ 0x9e3779b9) >>> 0);
  const counter = { nextItem: 1 };
  // a town at night is no place for a squad in armour: two go in, investigators first
  const goers = kind === 'infiltration'
    ? [...squad.filter((l) => l.soldier.investigator), ...squad.filter((l) => !l.soldier.investigator)].slice(0, INFILTRATORS)
    : squad;
  const units: Unit[] = goers.slice(0, site.spawns.length).map((load, n) => operative(counter, load, n, site.spawns[n]!, site.facing));
  // they came in the dark, and wait low, out of sight, told not to fire at what walks past
  if (kind === 'infiltration') {
    for (const unit of units) {
      unit.kneeling = true;
      unit.holdFire = true;
    }
  }
  // the platforms come down last, at the back of the landing zone; none into a town where an outpost is hidden
  (kind === 'infiltration' ? [] : options.platforms ?? []).forEach((p, n) => {
    const at = site.spawns[site.spawns.length - 1 - n];
    if (at && !units.some((u) => u.x === at.x && u.y === at.y)) units.push(platformUnit(counter, p.kind, p.clips, 50 + n, at, site.facing));
  });

  // Warders stand guard inside the wreck; skitters are out on the site, well away from the landing zone.
  const lz = site.spawns[0]!;
  const far = (c: Cell): number => Math.max(Math.abs(c.x - lz.x), Math.abs(c.y - lz.y));
  const out = rng.shuffle(site.waypoints.filter((c) => far(c) >= 13));
  const starts = out.length >= crew.skitters ? out : rng.shuffle([...site.waypoints]).sort((a, b) => far(b) - far(a));
  let nextId = 10;
  const level = levelOf(options.level);
  if (kind === 'defence') {
    // the raiders come in through the hangars, all of them hunting: they know where everyone is
    const ways = site.posts.length > 0 ? site.posts : site.waypoints;
    const kinds = [...Array<'warder'>(crew.warders).fill('warder'), ...Array<'skitter'>(crew.skitters).fill('skitter'), ...Array<'drifter'>(crew.drifters ?? 0).fill('drifter')];
    kinds.forEach((k, n) => units.push(hostile(counter, rng, nextId++, k, ways[n % ways.length]!, rng.int(0, 7) as Dir, null, level)));
  } else if (kind === 'infiltration') {
    // the garrison stands guard inside; their patrols set out through the shop and come back the same way
    for (const post of site.posts.slice(0, crew.warders)) units.push(hostile(counter, rng, nextId++, 'warder', post, rng.int(0, 7) as Dir, post, level));
    for (const home of site.patrols.slice(0, crew.skitters)) units.push(hostile(counter, rng, nextId++, 'skitter', home, rng.int(0, 7) as Dir, home, level));
  } else {
    for (const post of site.posts.slice(0, crew.warders)) units.push(hostile(counter, rng, nextId++, 'warder', post, rng.int(0, 7) as Dir, post, level));
    for (const start of starts.slice(0, crew.skitters)) units.push(hostile(counter, rng, nextId++, 'skitter', start, rng.int(0, 7) as Dir, null, level));
    const others = [...starts.slice(crew.skitters), ...starts.slice(0, crew.skitters)];
    for (const start of others.slice(0, crew.drifters ?? 0)) units.push(hostile(counter, rng, nextId++, 'drifter', start, rng.int(0, 7) as Dir, null, level));
  }
  // a crew that came down with its craft is hurt
  if (kind === 'wreck' && options.site?.craft?.landed === false) {
    for (const u of units) if (u.faction === 'hostile') u.health = Math.max(1, Math.round(u.health * (0.55 + rng.next() * 0.45)));
  }
  // two hostiles cannot stand on one cell: one put down on another's moves to the nearest free one
  const occupied = new Set<string>();
  for (const u of units) {
    if (!occupied.has(`${u.x},${u.y},${u.z}`)) {
      occupied.add(`${u.x},${u.y},${u.z}`);
      continue;
    }
    const free = site.waypoints.find((c) => !occupied.has(`${c.x},${c.y},${c.z}`));
    if (free) Object.assign(u, { x: free.x, y: free.y, z: free.z });
    occupied.add(`${u.x},${u.y},${u.z}`);
  }
  // the people of the town
  let civilianId = 100;
  for (const at of site.civilians.slice(0, options.civilians ?? (kind === 'terror' ? 12 : kind === 'infiltration' ? 10 : 0))) {
    if (occupied.has(`${at.x},${at.y},${at.z}`)) continue;
    occupied.add(`${at.x},${at.y},${at.z}`);
    units.push(civilian(rng, civilianId++, at));
  }

  const map = site.map;
  const items = holdOnTheGround(site, units, lz, (options.hold ?? []).map((kind) => makeItem(counter, kind, GEAR[kind].gun?.clips[0] as AmmoId | undefined)));

  const mission: Mission = {
    ...(options.quick ? { quick: true as const } : {}),
    seed,
    codename: `${rng.pick(CODE_FIRST)} ${rng.pick(CODE_SECOND)}`,
    turn: 1,
    side: 'squad',
    map,
    units,
    selectedId: units[0]?.id ?? null,
    objectives: objectivesFor(kind, site.core, options.quick ?? false),
    walkable: countStandable(map, false),
    outcome: null,
    stats: { shots: 0, hits: 0 },
    lastKnown: {},
    waypoints: site.waypoints,
    edge: options.edge ?? {},
    items,
    nextItem: counter.nextItem,
    moved: [],
    alloys: options.alloys ?? 10,
    level: options.level ?? FAIR,
    kind,
  };
  // the raiders know the base: they start out knowing where everyone in it is
  if (kind === 'defence') for (const u of units) if (u.faction === 'squad') mission.lastKnown[u.id] = { x: u.x, y: u.y, z: u.z, turn: 0 };
  return { mission, rng: rng.state };
}

/** The four kits a skirmish squad goes out with: nobody had to pay for them. */
export const SKIRMISH_KITS: Kit[] = [
  { hands: [{ kind: 'carbine', clip: 'carbineClip' }, null], belt: [{ kind: 'carbineClip' }, { kind: 'grenade' }, { kind: 'smoke' }], pack: [] },
  { hands: [{ kind: 'carbine', clip: 'carbineClip' }, null], belt: [{ kind: 'carbineClip' }, { kind: 'grenade' }, { kind: 'medkit' }], pack: [] },
  { hands: [{ kind: 'heavyGun', clip: 'heavyHE' }, null], belt: [{ kind: 'sidearm' }, { kind: 'sidearmClip' }], pack: [{ kind: 'heavyAP' }] },
  { hands: [{ kind: 'carbine', clip: 'carbineClip' }, null], belt: [{ kind: 'carbineClip' }, { kind: 'grenade' }, { kind: 'mine' }], pack: [{ kind: 'baton' }] },
];

/** How many go into a town where one of their outposts is hidden. */
export const INFILTRATORS = 2;

/** What an investigator takes into a town at night: a pistol, the stun baton, smoke, and the motion sensor. */
export const INVESTIGATOR_KIT: Kit = {
  hands: [{ kind: 'sidearm', clip: 'sidearmClip' }, null],
  belt: [{ kind: 'sidearmClip' }, { kind: 'baton' }, { kind: 'smoke' }, { kind: 'smoke' }],
  pack: [{ kind: 'sensor' }],
};

/** A mission on its own, with a squad made up for the occasion: a skirmish. */
export function newGame(seed: number, quick = false): GameState {
  const names = makeRng((seed ^ 0x51f15e5) >>> 0);
  const taken = new Set<string>();
  const squad: Loadout[] = [0, 1, 2, 3].map((id) => {
    const soldier = recruit(names, id, taken);
    soldier.rank = RANKS[id === 0 ? 2 : 1];
    return { soldier, kit: SKIRMISH_KITS[id]!, vest: 'field' as VestId };
  });
  const { mission, rng } = missionFor(seed, squad, { warders: 2, skitters: 3 }, { hold: ['carbineClip', 'carbineClip', 'grenade'], quick });
  return { version: 5, rng, mission };
}

/* ---------- the end of a mission ---------- */

/** Who comes home and what comes home with them. A secured site gives up everything on it. A squad
 *  that pulls out takes only those on the landing zone, what they carry and what lies there; everyone
 *  else is left behind. A squad that is lost brings nothing back. */
export interface Recovery {
  /** Operatives coming home, on their feet or carried, and those who are not. */
  home: number[];
  lost: number[];
  /** Gear, by kind: a gun counts once, and so does any clip still at least half full. */
  gear: Partial<Record<ItemKind, number>>;
  /** Of that gear, the weapons they came with. */
  theirs: number;
  /** Hostiles brought back dead, and alive. */
  dead: { skitter: number; warder: number; drifter: number };
  live: { skitter: number; warder: number; drifter: number };
  alloys: number;
  cores: number;
}

function tally(gear: Partial<Record<ItemKind, number>>, item: Item): void {
  const add = (kind: ItemKind): void => {
    gear[kind] = (gear[kind] ?? 0) + 1;
  };
  const def = GEAR[item.kind];
  if (item.kind === 'body') return;
  // a platform's own weapon goes home as part of it: only what is left in it counts
  if (item.kind === 'platformCannon' || item.kind === 'platformLauncher') {
    if (item.clip && item.clip.rounds * 2 >= GEAR[item.clip.kind].ammo!.rounds) add(item.clip.kind);
    return;
  }
  if (def.ammo) {
    if ((item.rounds ?? 0) * 2 >= def.ammo.rounds) add(item.kind);
    return;
  }
  if (item.kind === 'medkit' && (item.uses ?? 0) <= 0) return;
  add(item.kind);
  if (item.clip && item.clip.rounds * 2 >= GEAR[item.clip.kind].ammo!.rounds) add(item.clip.kind);
}

export function recovery(mission: Mission): Recovery {
  const result: Recovery = { home: [], lost: [], gear: {}, theirs: 0, dead: { skitter: 0, warder: 0, drifter: 0 }, live: { skitter: 0, warder: 0, drifter: 0 }, alloys: 0, cores: 0 };
  const squad = mission.units.filter((u) => u.faction === 'squad');
  if (mission.outcome === 'lost' || mission.outcome === null) {
    result.lost = squad.map((u) => u.id);
    return result;
  }
  const won = mission.outcome === 'won';
  const pad = (c: Cell): boolean => onLandingZone(mission, c);
  // those on their feet on the landing zone go home, and so does anyone they carry
  const leaving = won ? squad.filter((u) => u.health > 0) : squad.filter((u) => isUp(u) && pad(u));
  const leavingIds = new Set(leaving.map((u) => u.id));
  const lifted = new Set<Item>();
  const bodies: Item[] = [];
  for (const unit of leaving) {
    for (const item of carried(unit)) {
      lifted.add(item);
      if (item.kind === 'body') bodies.push(item);
      else tally(result.gear, item);
      if (item.theirs) result.theirs++;
    }
  }
  for (const g of mission.items) {
    if (!won && !pad(g)) continue;
    if (g.item.kind === 'body') bodies.push(g.item);
    else tally(result.gear, g.item);
    if (g.item.theirs) result.theirs++;
  }
  for (const body of bodies) {
    const who = mission.units.find((u) => u.id === body.unitId);
    if (!who || who.faction === 'civilian') continue;
    if (who.faction === 'squad') {
      if (who.health > 0) leavingIds.add(who.id);
      continue;
    }
    const kind = who.kind as 'skitter' | 'warder' | 'drifter';
    if (who.health > 0) result.live[kind]++;
    else result.dead[kind]++;
  }
  for (const unit of squad) (leavingIds.has(unit.id) && unit.health > 0 ? result.home : result.lost).push(unit.id);
  if (won) {
    result.alloys = mission.alloys;
    result.cores = mission.objectives.some((o) => o.id === 'core' && (o.done || mission.quick)) ? 1 : 0;
  }
  return result;
}

export interface ScoreLine {
  label: string;
  count: number;
  points: number;
}

export interface Summary {
  outcome: 'won' | 'lost' | 'withdrawn';
  kind: MissionKind;
  turns: number;
  hostilesDown: number;
  hostiles: number;
  shots: number;
  hits: number;
  surveyed: number;
  objectives: { text: string; done: boolean }[];
  squad: { name: string; rank: string; state: 'fit' | 'hurt' | 'lost' | 'left behind'; health: number; maxHealth: number; kills: number }[];
  /** The scorecard: what was done and recovered, and lost, with its points; and the total, in a word. */
  lines: ScoreLine[];
  score: number;
  rating: string;
}

/** The word for a mission's score. */
export function ratingOf(score: number): string {
  return score < 0 ? 'A disaster' : score < 40 ? 'Poor' : score < 100 ? 'Fair' : score < 200 ? 'Good' : 'Excellent';
}

/** The figures for the screen that closes a mission. */
export function summarize(mission: Mission): Summary {
  const crew = mission.units.filter((u) => u.faction === 'hostile');
  const squad = mission.units.filter((u) => u.faction === 'squad');
  const back = recovery(mission);
  const down = crew.filter((u) => !isUp(u)).length;
  const killed = (kind: UnitKind): number => crew.filter((u) => u.kind === kind && u.health <= 0).length;
  const { theirs } = back;
  const lostOps = squad.filter((u) => back.lost.includes(u.id) && u.kind === 'operative');
  const lostPlatforms = squad.filter((u) => back.lost.includes(u.id) && u.kind === 'platform').length;
  const officers = lostOps.filter((u) => rankIndex(u.rank) >= 2).length;
  const people = mission.units.filter((u) => u.faction === 'civilian');
  const saved = mission.outcome === 'won' ? people.filter((u) => u.health > 0).length : 0;
  const civiliansLost = people.filter((u) => u.health <= 0).length;
  const kind = mission.kind ?? 'wreck';
  const hidden = kind === 'infiltration';
  const met = (id: ObjectiveId): number => (mission.objectives.some((o) => o.id === id && o.done) ? 1 : 0);
  const lines: ScoreLine[] = [
    { label: 'Skitters neutralised', count: killed('skitter'), points: killed('skitter') * 15 },
    { label: 'Warders neutralised', count: killed('warder'), points: killed('warder') * 25 },
    { label: 'Skitters taken alive', count: back.live.skitter, points: back.live.skitter * 30 },
    { label: 'Warders taken alive', count: back.live.warder, points: back.live.warder * 50 },
    { label: 'Drifters neutralised', count: killed('drifter'), points: killed('drifter') * 20 },
    { label: 'Drifters taken alive', count: back.live.drifter, points: back.live.drifter * 40 },
    { label: 'Their weapons recovered', count: theirs, points: theirs * 5 },
    { label: 'Their alloy recovered', count: back.alloys, points: back.alloys },
    { label: 'Power source recovered', count: back.cores, points: back.cores * 50 },
    { label: 'Power source found in the fight', count: mission.quick && mission.outcome === 'won' ? met('core') : 0, points: 25 },
    { label: 'Townspeople saved', count: saved, points: saved * 8 },
    { label: 'Townspeople killed', count: civiliansLost, points: -civiliansLost * (hidden ? 50 : 10) },
    { label: 'Outpost destroyed', count: (kind === 'outpost' || hidden) && mission.outcome === 'won' ? 1 : 0, points: 250 },
    { label: 'Inside before the alarm', count: met('quiet'), points: 100 },
    { label: 'No townsperson harmed', count: mission.outcome === 'won' ? met('unharmed') : 0, points: 50 },
    { label: 'The base held', count: kind === 'defence' && mission.outcome === 'won' ? 1 : 0, points: 100 },
    { label: 'Operatives lost', count: lostOps.length, points: -(lostOps.length * 20 + officers * 10) },
    { label: 'Platforms lost', count: lostPlatforms, points: -lostPlatforms * 40 },
    {
      label: kind === 'defence' ? 'The base lost' : 'Transport lost',
      count: mission.outcome === 'lost' || (kind === 'defence' && mission.outcome === 'withdrawn') ? 1 : 0,
      points: kind === 'defence' ? -500 : kind === 'outpost' ? 0 : -100,
    },
  ].filter((line) => line.count > 0 && line.points !== 0);
  const score = lines.reduce((sum, line) => sum + line.points, 0);
  return {
    outcome: mission.outcome ?? 'lost',
    kind,
    turns: mission.turn,
    hostilesDown: down,
    hostiles: crew.length,
    shots: mission.stats.shots,
    hits: mission.stats.hits,
    surveyed: surveyed(mission),
    objectives: mission.objectives.map((o) => ({ text: o.text, done: o.done })),
    squad: squad.map((u) => ({
      name: u.name, rank: u.rank,
      state: back.home.includes(u.id) ? (u.health < u.stats.health ? 'hurt' : 'fit') : u.health > 0 ? 'left behind' : 'lost',
      health: u.health, maxHealth: u.stats.health, kills: u.kills,
    })),
    lines,
    score,
    rating: ratingOf(score),
  };
}

/** Has this objective just been met? Looked at after every change to what the squad sees. */
export function objectiveMet(mission: Mission, id: ObjectiveId): boolean {
  const { map } = mission;
  if (id === 'clear') return !mission.units.some((u) => u.faction === 'hostile' && isUp(u));
  if (id === 'civilians') return !mission.units.some((u) => u.faction === 'hostile' && isUp(u)) && mission.units.some((u) => u.faction === 'civilian' && u.health > 0);
  if (id === 'unharmed') {
    return !mission.units.some((u) => u.faction === 'hostile' && isUp(u))
      && mission.units.every((u) => u.faction !== 'civilian' || u.health >= u.stats.health);
  }
  if (id === 'quiet') {
    return !mission.alarm && mission.units.some((u) => u.faction === 'squad' && isUp(u) && map.floor[idx(map, u.x, u.y, u.z)] === F.Hull);
  }
  if (id === 'enter') {
    return mission.units.some(
      (u) => u.faction === 'squad' && u.kind === 'operative' && isUp(u) && map.floor[idx(map, u.x, u.y, u.z)] === F.Hull,
    );
  }
  return objectiveCell(mission, id) !== null;
}

/** Where an order to find something was met: the first cell of the craft that has been seen (its deck before its
 *  roof), or the power source's; for an outpost behind a shop front, the first of its hatches, walls or deck seen.
 *  null for the orders that are not about a place, or if it has not been seen. */
export function objectiveCell(mission: Mission, id: ObjectiveId): Cell | null {
  const { map } = mission;
  if (id === 'ingress') {
    const theirs = (wall: number): boolean => wall === W.Hull || wall === W.HullDoor || wall === W.HullDoorOpen;
    for (let i = 0; i < map.floor.length; i++) {
      const seen = map.explored[i]!;
      if (((seen & 1) && map.floor[i] === F.Hull) || ((seen & 2) && theirs(map.wallN[i]!)) || ((seen & 4) && theirs(map.wallW[i]!))) return cellOf(map, i);
    }
    return null;
  }
  if (id !== 'locate' && id !== 'core') return null;
  let roof = -1;
  for (let i = 0; i < map.floor.length; i++) {
    if ((map.explored[i]! & 1) === 0) continue;
    if (id === 'core' ? map.obj[i] === O.Core : map.floor[i] === F.Hull) return cellOf(map, i);
    if (id === 'locate' && roof < 0 && map.floor[i] === F.HullRoof) roof = i;
  }
  return roof < 0 ? null : cellOf(map, roof);
}

const cellOf = (map: Mission['map'], i: number): Cell => ({ x: i % map.w, y: Math.floor(i / map.w) % map.h, z: Math.floor(i / (map.w * map.h)) });
