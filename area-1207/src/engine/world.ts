/* The strategic layer: the clock, the others' craft coming and going over the Earth, the unit's
 * radars and its own aircraft, and the monthly reckoning with the regions that pay for it all.
 *
 * Time moves in steps of at most half a minute, however fast the clock is running, so nothing is
 * flown past. Whatever happens is returned as a list of events; some of them stop the clock,
 * because they need a decision. */

import type {
  Base, Craft, Dispatch, Dogfight, Intruder, IntruderKind, LonLat, MonthReport, Outpost, Site, Soldier, Target, World,
} from '../state/types.ts';
import type { Rng } from '../state/rng.ts';
import { capacityOf, dueArrivals, finishBuilding, monthlyCosts } from './base.ts';
import { REGIONS, type RegionDef, areaOf, isLand, regionAt, regionById } from './earth.ts';
import { AIR, AIR_WEAPONS, COMES_FROM, CRAFT, INTRUDERS } from './fleet.ts';
import { distanceKm, offset, towards } from './geo.ts';
import { recruit } from './mission.ts';
import { freeColour, roomIn } from './roster.ts';
import { isAboard, mainTransport } from './transports.ts';
import { GOODS, LAST_PROJECT, itemById, projectById, researchHour, workshopHour } from './tech.ts';
import { levelOf } from './levels.ts';
import { trainPsi } from './psi.ts';
import { isAuto, restock, rotate, staffLabs } from './stewards.ts';
import { atBase, baseById, craftAt, here } from './here.ts';

/** The clock's settings: seconds of the game's time to one second of the player's. */
export const SPEEDS: readonly number[] = [0, 5, 60, 300, 1800, 3600, 86400];
export const SPEED_NAMES: readonly string[] = ['Pause', '5 sec', '1 min', '5 min', '30 min', '1 hour', '1 day'];

const STEP = 30;
const HOUR = 3_600_000;
/** Below this share of what they paid at the start, the regions close the unit down. */
export const CUTOFF = 0.65;
/** How long each stage of a refit takes: refuelling from empty, rearming, and minutes a point of hull to mend. */
const REFUEL = HOUR;
const REARM = HOUR / 2;
const MEND = 4 * 60_000;
/** Thousands a point of hull costs to mend. */
const REPAIR_COST = 0.5;

export type WorldEvent =
  | { type: 'detected'; intruderId: number }
  | { type: 'contactLost'; intruderId: number }
  | { type: 'landed'; intruderId: number; siteId: number }
  | { type: 'tookOff'; intruderId: number }
  /** An intruder has finished what it came for and gone. If it was never seen, this is the first anyone hears of it. */
  | { type: 'left'; kind: IntruderKind; errand: Intruder['errand']; region: string | null; seen: boolean }
  | { type: 'engage'; craftId: number; intruderId: number }
  | { type: 'arrived'; craftId: number; siteId: number }
  | { type: 'lowFuel'; craftId: number }
  /** A fighter's contact has gone off the screens: it heads for where it was last seen. */
  | { type: 'targetLost'; craftId: number }
  /** What a craft was sent to is gone for good. */
  | { type: 'targetGone'; craftId: number }
  /** A craft sent to a point is there, and patrolling. */
  | { type: 'patrolling'; craftId: number }
  | { type: 'home'; craftId: number }
  | { type: 'ready'; craftId: number }
  | { type: 'siteGone'; siteId: number; cause: Site['cause']; region: string | null }
  | { type: 'delivered'; craftId: number }
  /** People taken on have arrived; so have goods bought in. */
  | { type: 'joined'; what: 'soldier' | 'scientist' | 'engineer'; soldierId?: number }
  | { type: 'goods'; item: string; count: number }
  | { type: 'built'; facilityId: number }
  | { type: 'researched'; project: string }
  | { type: 'made'; item: string }
  /** An interception that had been put away has ended by itself: the contact landed or got away, or the fuel ran low. */
  | { type: 'fightEnded'; intruderId: number; why: 'landed' | 'escaped' | 'fuel' }
  /** A region has made its deal with the others. */
  | { type: 'pact'; region: string }
  /** They have landed in a town to frighten it. Always reported: a town under attack is news. */
  | { type: 'terror'; siteId: number }
  /** One of their outposts has been found: by a patrol overhead, or by a supply craft seen landing there. */
  | { type: 'outpostFound'; siteId: number; how: 'patrol' | 'supply' }
  /** The base's missile defence has fired at a raider: how many hits, and whether it came down. */
  | { type: 'defenceFired'; hits: number; shots: number; destroyed: boolean; siteId: number | null }
  /** A raider has reached the base: it has to be fought for. */
  | { type: 'baseAttack'; intruderId: number }
  /** The campaign is over. */
  | { type: 'campaign'; outcome: 'won' | 'lost'; why: string }
  | { type: 'month'; report: MonthReport };

/** The events that stop the clock. */
const HALTS = new Set<WorldEvent['type']>([
  'detected', 'landed', 'engage', 'arrived', 'month', 'targetLost', 'researched', 'campaign', 'pact', 'terror', 'outpostFound',
  'baseAttack',
]);

/** How much they have to know of where the base is before they come for it. */
export const EXPOSED = 12;
/** How far from the base a raider is when the missile defence fires at it, and what each room's missiles do. */
const DEFENCE_KM = 250;
const DEFENCE_SHOTS = 2;
const DEFENCE_HIT = 0.65;
const DEFENCE_DAMAGE = 70;
/** How close a patrol has to be to find one of their outposts, and the chance an hour that it does. */
const SEARCH_KM = 500;
const SEARCH_CHANCE = 0.25;

export const craftById = (world: World, id: number): Craft | undefined => world.craft.find((c) => c.id === id);
export const intruderById = (world: World, id: number): Intruder | undefined => world.intruders.find((i) => i.id === id);
export const siteById = (world: World, id: number): Site | undefined => world.sites.find((s) => s.id === id);

/** The interception a craft is in, if it is in one. */
export const fightOf = (world: World, craftId: number): Dogfight | undefined =>
  world.dogfights.find((f) => f.craft.some((c) => c.id === craftId));

export function note(world: World, text: string, tone: Dispatch['tone'] = 'info'): void {
  world.log.push({ time: world.time, text, tone });
  if (world.log.length > 40) world.log.splice(0, world.log.length - 40);
}

/** Changes how a region feels about the month; and, if it is given, the unit's score. */
export function sway(world: World, regionId: string | null, by: number, score = 0): void {
  world.score += score;
  const region = world.regions.find((r) => r.id === regionId);
  if (region) region.mood += by;
}

/** One of their craft brought down, by fighters or by a base's missiles: the tally and the month count it, and the
 *  region it came down in counts it as the unit's doing, takes heart (more if it left a wreck) and loses some of their
 *  hold. Taking the craft out of the world is the caller's. */
export function bookDowned(world: World, intruder: Intruder, wreck: boolean): void {
  const regionId = regionAt(intruder)?.id ?? intruder.region;
  world.tally.downed++;
  world.monthly.downed++;
  tallyActivity(world, regionId, 'ours');
  sway(world, regionId, wreck ? 8 : 6);
  const region = world.regions.find((r) => r.id === regionId);
  if (region) region.infiltration = Math.max(0, region.infiltration - 1);
}

/** Counts something the others did in a region, or something the unit did there, for the month's graphs. */
export function tallyActivity(world: World, regionId: string | null, side: 'theirs' | 'ours', by = 1): void {
  if (!regionId) return;
  const book = side === 'theirs' ? world.monthly.activity : world.monthly.unit;
  book[regionId] = (book[regionId] ?? 0) + by;
}

export const monthOf = (time: number): number => {
  const date = new Date(time);
  return date.getUTCFullYear() * 12 + date.getUTCMonth();
};

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** A new aircraft at the base, fuelled, and armed as it comes. */
export function makeCraft(id: number, kind: Craft['kind'], name: string, at: LonLat & { id: number }): Craft {
  const def = CRAFT[kind];
  return {
    id, base: at.id, kind, name, lon: at.lon, lat: at.lat, status: 'ready', target: null, fuel: def.fuel, hull: def.hull,
    weapons: [...def.armed], ammo: def.armed.map((w) => (w ? AIR_WEAPONS[w].rounds : 0)), readyAt: 0, lastSeen: null,
  };
}

/** Is a craft in the air: on its way somewhere, holding over a site, patrolling or coming home? */
export const airborne = (craft: Craft): boolean =>
  craft.status === 'out' || craft.status === 'onStation' || craft.status === 'patrol' || craft.status === 'returning';

/** The chance that one look round picks this intruder up: each radar that reaches it adds to it, and an aircraft
 *  in the air close enough to see it with its own instruments always does. Nought if none reaches. */
export function detectChance(world: World, intruder: Intruder): number {
  if (world.craft.some((c) => airborne(c) && distanceKm(c, intruder) <= AIR.visual)) return 1;
  const odds = INTRUDERS[intruder.kind].detect;
  let missed = 1;
  // every radar at every base, each from where its base is
  for (const base of world.bases) {
    const far = distanceKm(base, intruder);
    for (const radar of atBase(world, base, () => capacityOf(world)).radars) {
      if (far <= radar.range) missed *= 1 - Math.min(0.95, odds * radar.detect);
    }
  }
  return 1 - missed;
}

/** Where a craft's target is, or null if there is nothing to fly at any more. */
export function targetPosition(world: World, craft: Craft): LonLat | null {
  const target = craft.target;
  if (!target) return null;
  if (target.kind === 'site') return siteById(world, target.id) ?? null;
  if (target.kind === 'point') return target;
  const intruder = intruderById(world, target.id);
  if (!intruder) return null;
  return intruder.detected || distanceKm(craft, intruder) <= AIR.visual ? intruder : null;
}

/** Sends a craft after something, or to a point to patrol. Returns why not, if it cannot go. */
export function dispatch(world: World, craftId: number, target: Target): string | null {
  const craft = craftById(world, craftId);
  if (!craft) return 'No such craft';
  if (fightOf(world, craftId)) return `${craft.name} is in a fight`;
  if (!airborne(craft) && craft.status !== 'ready') return `${craft.name} is not ready`;
  if (craft.status === 'returning' && craft.fuel < CRAFT[craft.kind].fuel * 0.25) return `${craft.name} is low on fuel`;
  if (target.kind === 'intruder') {
    if (CRAFT[craft.kind].bays === 0) return 'Only a fighter can intercept';
    if (!intruderById(world, target.id)?.detected) return 'No contact to fly at';
  } else if (target.kind === 'site') {
    if (CRAFT[craft.kind].seats === 0) return 'Only a transport can carry a squad';
    if (!siteById(world, target.id)?.known) return 'No such site';
    if (!world.soldiers.some((s) => s.alive)) return 'Nobody left to send';
  }
  craft.target = target;
  craft.status = 'out';
  craft.lastSeen = null;
  return null;
}

/** Tells a craft in the air to stay where it is, circling: what it sees with its own instruments, the unit sees. */
export function patrolHere(world: World, craftId: number): string | null {
  const craft = craftById(world, craftId);
  if (!craft || !airborne(craft)) return 'It is not in the air';
  if (fightOf(world, craftId)) return `${craft.name} is in a fight`;
  craft.target = { kind: 'point', lon: craft.lon, lat: craft.lat };
  craft.status = 'patrol';
  return null;
}

export function recall(world: World, craftId: number): void {
  const craft = craftById(world, craftId);
  if (!craft || !airborne(craft)) return;
  craft.target = null;
  craft.lastSeen = null;
  craft.status = 'returning';
}

/** A random point on land in a region. */
function landIn(region: RegionDef, rng: Rng): LonLat {
  for (let tries = 0; tries < 60; tries++) {
    const box = rng.pick(region.boxes);
    const p = { lon: box[0]! + rng.next() * (box[2]! - box[0]!), lat: box[1]! + rng.next() * (box[3]! - box[1]!) };
    if (isLand(p) && regionAt(p) === region) return p;
  }
  const city = rng.pick(region.cities);
  return { lon: city.lon, lat: city.lat };
}

/** A point on land the base's radar reaches well: in the region if it can be, near the base if not. */
function landNear(world: World, region: RegionDef, rng: Rng): LonLat {
  const first = world.bases[0]!;
  const reach = first.radar * 0.8;
  for (let tries = 0; tries < 30; tries++) {
    const p = landIn(region, rng);
    if (distanceKm(p, first) <= reach) return p;
  }
  for (let tries = 0; tries < 60; tries++) {
    const p = offset(first, rng.next() * 360, 200 + rng.next() * (reach * 0.6));
    if (isLand(p)) return p;
  }
  return { lon: first.lon, lat: first.lat };
}

/** A new intruder arrives: a region is picked, a route over it, and somewhere far off to come in from. */
export function raid(world: World, rng: Rng): Intruder {
  const days = (world.time - world.started) / (24 * HOUR);
  // In the first days they come where the unit can see them: a campaign should not open with a week of nothing.
  const first = world.bases[0]!;
  const open = days < 3 ? REGIONS.filter((r) => r.cities.some((c) => distanceKm(c, first) < first.radar * 0.7)) : REGIONS;
  const choices = open.length > 0 ? open : REGIONS;
  const total = choices.reduce((sum, r) => sum + r.traffic, 0);
  let roll = rng.next() * total;
  const region = choices.find((r) => (roll -= r.traffic) < 0) ?? choices[0]!;
  // and in those days its route keeps inside the radar's reach, even where no region's cities are
  const near = days < 3;
  // the big ones only come once the small ones have had a look round: how soon, and how many, by the level
  const level = levelOf(world.level);
  const months = Math.max(0, monthOf(world.time) - monthOf(world.started));
  let kind: IntruderKind = days > level.bargesFrom && rng.chance(level.barges) ? 'barge' : 'dart';
  let errand: Intruder['errand'] = kind === 'barge' ? 'harvest' : 'survey';
  const route: LonLat[] = [];
  let hunted: number | undefined;
  // the base they know most about, if they know enough about it
  const found = [...world.bases].sort((a, b) => b.exposure - a.exposure)[0];
  const raiding = found !== undefined && found.exposure >= EXPOSED && months >= 1 && world.raidId === null && !world.intruders.some((i) => i.errand === 'raid');
  const outpost = world.outposts.length > 0 && rng.chance(0.2) ? rng.pick(world.outposts) : null;
  if (raiding) {
    // they have found the base: they come for it
    kind = 'barge';
    errand = 'raid';
    route.push({ lon: found!.lon, lat: found!.lat });
    found!.exposure = 0;
  } else if (days > level.bargesFrom + 6 && rng.chance(Math.min(0.3, 0.08 + months * 0.04))) {
    // a town, to frighten it
    kind = 'barge';
    errand = 'terror';
    route.push(landNearCity(rng.pick(region.cities), rng));
  } else if (outpost && !near) {
    // supplies for one of their outposts
    kind = 'barge';
    errand = 'supply';
    route.push({ lon: outpost.lon, lat: outpost.lat });
  } else if (!near && months >= 1 && rng.chance(0.15)) {
    // to land by a city and work on the people who run the region
    kind = rng.chance(0.5) ? 'barge' : 'dart';
    errand = 'infiltrate';
    route.push(landNearCity(rng.pick(region.cities), rng));
  } else if (!near && months >= 2 && world.outposts.length < 4 && rng.chance(0.12)) {
    // to land and dig an outpost
    kind = 'barge';
    errand = 'build';
    route.push(landIn(region, rng));
  } else if (!near && months >= COMES_FROM.needle && rng.chance(0.15)) {
    // a needle, looking for one of the unit's bases
    const base = rng.pick(world.bases);
    kind = 'needle';
    errand = 'hunt';
    hunted = base.id;
    for (let n = 3; n > 0; n--) route.push(offset(base, rng.next() * 360, 300 + rng.next() * 900));
  } else {
    for (let n = rng.int(2, 4); n > 0; n--) route.push(near ? landNear(world, region, rng) : landIn(region, rng));
  }
  // as the months go by, bigger and quicker craft take over the errands that suit them
  if (kind === 'barge' && months >= COMES_FROM.spire && errand !== 'supply' && rng.chance(0.3 + 0.05 * (months - COMES_FROM.spire))) kind = 'spire';
  if (kind === 'dart' && errand === 'survey' && months >= COMES_FROM.needle && rng.chance(0.3)) kind = 'needle';
  const start = offset(route[0]!, rng.next() * 360, 2400 + rng.next() * 1600);
  const intruder: Intruder = {
    id: world.nextId++, kind, errand, state: 'flying',
    lon: start.lon, lat: start.lat, route, until: 0, hull: INTRUDERS[kind].hull, region: regionAt(route[0]!)?.id ?? region.id,
    detected: false, everSeen: false, hasLanded: false,
    ...(hunted !== undefined ? { hunted } : {}),
  };
  world.intruders.push(intruder);
  return intruder;
}

/** Land close to a city: the city itself, if it is on land, or the nearest land round it. */
function landNearCity(city: LonLat, rng: Rng): LonLat {
  if (isLand(city)) return offset(city, rng.next() * 360, rng.next() * 8);
  for (let km = 5; km <= 60; km += 5) {
    for (let bearing = 0; bearing < 360; bearing += 30) {
      const p = offset(city, bearing, km);
      if (isLand(p)) return p;
    }
  }
  return { lon: city.lon, lat: city.lat };
}

function removeIntruder(world: World, intruder: Intruder): void {
  world.intruders = world.intruders.filter((i) => i !== intruder);
  world.sites = world.sites.filter((s) => s.intruderId !== intruder.id || world.away?.siteId === s.id);
}

function moveIntruder(world: World, rng: Rng, intruder: Intruder, dt: number, events: WorldEvent[]): void {
  if (intruder.state === 'landed') {
    const site = world.sites.find((s) => s.intruderId === intruder.id);
    if (world.time < intruder.until || (site && world.away?.siteId === site.id)) return;
    // done on the ground: up and away. One that came to dig leaves an outpost behind it.
    world.sites = world.sites.filter((s) => s !== site);
    if (intruder.errand === 'build' && world.outposts.length < 4) {
      world.outposts.push({ id: world.nextId++, lon: intruder.lon, lat: intruder.lat, region: regionAt(intruder)?.id ?? intruder.region, built: world.time, found: false, siteId: null });
    }
    intruder.state = 'leaving';
    intruder.route = [offset(intruder, rng.next() * 360, 3500)];
    if (intruder.detected) events.push({ type: 'tookOff', intruderId: intruder.id });
    return;
  }
  const goal = intruder.route[0];
  if (goal) {
    const next = towards(intruder, goal, (INTRUDERS[intruder.kind].speed / 3600) * dt);
    intruder.lon = next.lon;
    intruder.lat = next.lat;
    const target = intruder.errand === 'raid' ? baseAt(world, goal) : undefined;
    if (target && !intruder.defended && distanceKm(intruder, target) <= DEFENCE_KM) {
      defend(world, rng, intruder, target, events);
      if (!world.intruders.includes(intruder)) return;
    }
    if (distanceKm(intruder, goal) > 1) return;
    intruder.route.shift();
    if (intruder.route.length > 0) return;
  }
  if (intruder.state === 'leaving') {
    // It has done what it came for. The region it did it to is not pleased, and the others have a better hold on it.
    // What was seen and left alone counts for more than what was only heard of afterwards; a town left to them, most.
    const terror = intruder.errand === 'terror';
    sway(world, intruder.region, terror ? -25 : (intruder.hasLanded ? -10 : -3) * (intruder.everSeen ? 1 : 0.6));
    const region = world.regions.find((r) => r.id === intruder.region);
    if (region) region.infiltration += terror || intruder.errand === 'infiltrate' ? 3 : intruder.hasLanded ? 2 : 1;
    // one that came looking for a base has found out more about where it is: the base it searched round, wherever it
    // leaves from (none, if that base has fallen since). One from a save made before hunts kept which base they were
    // after can only go by where it is: the nearest.
    if (intruder.errand === 'hunt') {
      const base = intruder.hunted !== undefined
        ? world.bases.find((b) => b.id === intruder.hunted)
        : [...world.bases].sort((a, b) => distanceKm(a, intruder) - distanceKm(b, intruder))[0];
      if (base) base.exposure += 4 * levelOf(world.level).pace;
    }
    tallyActivity(world, intruder.region, 'theirs', terror ? 5 : intruder.hasLanded ? 3 : 1);
    world.tally.escaped++;
    world.monthly.escaped++;
    events.push({ type: 'left', kind: intruder.kind, errand: intruder.errand, region: intruder.region, seen: intruder.everSeen });
    removeIntruder(world, intruder);
  } else if (intruder.errand === 'raid') {
    // at the base: it has to be fought for. If the base it came for is gone, it goes home.
    const target = baseAt(world, intruder);
    if (!target) {
      intruder.state = 'leaving';
      intruder.route = [offset(intruder, rng.next() * 360, 3500)];
      return;
    }
    intruder.state = 'landed';
    intruder.hasLanded = true;
    intruder.until = Infinity;
    world.raidId = intruder.id;
    world.raidBase = target.id;
    events.push({ type: 'baseAttack', intruderId: intruder.id });
  } else if (['harvest', 'terror', 'supply', 'infiltrate', 'build'].includes(intruder.errand) && !intruder.hasLanded && isLand(intruder)) {
    const terror = intruder.errand === 'terror';
    const hours = terror ? 10 + rng.next() * 6 : intruder.errand === 'build' ? 20 + rng.next() * 10 : intruder.errand === 'infiltrate' ? 8 + rng.next() * 4 : 4 + rng.next() * 5;
    intruder.state = 'landed';
    intruder.hasLanded = true;
    intruder.until = world.time + hours * HOUR;
    const site: Site = {
      id: world.nextId++, kind: intruder.kind, cause: terror ? 'terror' : 'landing', lon: intruder.lon, lat: intruder.lat,
      region: regionAt(intruder)?.id ?? intruder.region, expires: intruder.until, seed: rng.int(1, 0x7fffffff), intruderId: intruder.id,
      known: terror || intruder.detected,
    };
    world.sites.push(site);
    if (terror) events.push({ type: 'terror', siteId: site.id });
    else if (intruder.detected) events.push({ type: 'landed', intruderId: intruder.id, siteId: site.id });
    // a supply craft seen landing gives away the outpost it came to
    if (intruder.errand === 'supply' && intruder.detected) {
      const found = world.outposts.find((o) => !o.found && distanceKm(o, intruder) < 30);
      if (found) revealOutpost(world, rng, found, 'supply', events);
    }
  } else {
    intruder.state = 'leaving';
    intruder.route = [offset(intruder, rng.next() * 360, 3500)];
  }
}

/** The base at a point, if one is there. */
function baseAt(world: World, p: LonLat): Base | undefined {
  return world.bases.find((b) => distanceKm(b, p) < 5);
}

/** Does a craft brought down here leave something to walk up to? Over land, and not blown too far apart. */
export function leavesWreck(intruder: Intruder): boolean {
  return isLand(intruder) && intruder.hull > -INTRUDERS[intruder.kind].hull * 0.5;
}

/** The wreck of a craft brought down: a site that lies a day or two before someone else clears it. */
export function crashSite(world: World, rng: Rng, intruder: Intruder): Site {
  const site: Site = {
    id: world.nextId++, kind: intruder.kind, cause: 'crash', lon: intruder.lon, lat: intruder.lat,
    region: regionAt(intruder)?.id ?? intruder.region, expires: world.time + (30 + rng.next() * 30) * HOUR,
    seed: rng.int(1, 0x7fffffff), intruderId: null, known: true,
  };
  world.sites.push(site);
  return site;
}

/** A base's missile defence fires at a raider on its way in: so many missiles a room, one after another,
 *  each with its chance. Once the raider is coming down the rest are held; over land it leaves a wreck. */
function defend(world: World, rng: Rng, intruder: Intruder, base: Base, events: WorldEvent[]): void {
  intruder.defended = true;
  const rooms = Math.round(atBase(world, base, () => capacityOf(world)).defence / 25);
  if (rooms === 0) return;
  let hits = 0;
  let shots = 0;
  while (shots < rooms * DEFENCE_SHOTS && intruder.hull > 0) {
    shots++;
    if (!rng.chance(DEFENCE_HIT)) continue;
    hits++;
    intruder.hull -= Math.round(DEFENCE_DAMAGE * (0.7 + rng.next() * 0.6));
  }
  const destroyed = intruder.hull <= 0;
  const site = destroyed && leavesWreck(intruder) ? crashSite(world, rng, intruder) : null;
  events.push({ type: 'defenceFired', hits, shots, destroyed, siteId: site?.id ?? null });
  if (destroyed) {
    bookDowned(world, intruder, site !== null);
    removeIntruder(world, intruder);
  }
}

/** One of their outposts is found: it becomes a site the squad can be sent to. */
function revealOutpost(world: World, rng: Rng, outpost: Outpost, how: 'patrol' | 'supply', events: WorldEvent[]): void {
  outpost.found = true;
  const site: Site = {
    id: world.nextId++, kind: 'barge', cause: 'outpost', lon: outpost.lon, lat: outpost.lat, region: outpost.region,
    expires: Infinity, seed: rng.int(1, 0x7fffffff), intruderId: null, known: true,
  };
  world.sites.push(site);
  outpost.siteId = site.id;
  events.push({ type: 'outpostFound', siteId: site.id, how });
}

/** Every hour: aircraft on patrol may find an outpost close by; and the others learn a little more of where the base
 *  is, a little from searching and more from their craft that fly near it. */
function searchHour(world: World, rng: Rng, events: WorldEvent[]): void {
  for (const outpost of world.outposts) {
    if (outpost.found) continue;
    const overhead = world.craft.some((c) => c.status === 'patrol' && distanceKm(c, outpost) <= SEARCH_KM);
    const told = world.research.done.includes('drifterLive') ? 2 : 1;
    if (overhead && rng.chance(Math.min(0.9, SEARCH_CHANCE * told))) revealOutpost(world, rng, outpost, 'patrol', events);
  }
  for (const base of world.bases) {
    const near = world.intruders.filter((i) => i.state === 'flying' && distanceKm(i, base) <= 1200).length;
    base.exposure += (0.01 + near * 0.15) * levelOf(world.level).pace;
  }
}

/** Whether one of a fighter's bays is short and can be filled at its base: it fires on power, or there are rounds
 *  for it on the shelves there. */
export function canTopUp(world: World, craft: Craft): boolean {
  const stores = homeOf(world, craft).stores;
  return craft.weapons.some((weapon, n) => {
    if (!weapon) return false;
    const w = AIR_WEAPONS[weapon];
    return (craft.ammo[n] ?? 0) < w.rounds && (w.roundsItem === null || (stores[w.roundsItem] ?? 0) > 0);
  });
}

/** The refit at home: refuelling, then rearming from the shelves (or charging, for a weapon that fires on power),
 *  then mending; each stage only if it is needed. */
function nextStage(world: World, craft: Craft, events: WorldEvent[]): void {
  const def = CRAFT[craft.kind];
  const stores = homeOf(world, craft).stores;
  if (craft.status === 'refuelling') craft.fuel = def.fuel;
  if (craft.status === 'rearming') {
    craft.weapons.forEach((weapon, n) => {
      if (!weapon) return;
      const w = AIR_WEAPONS[weapon];
      const want = w.rounds - (craft.ammo[n] ?? 0);
      if (w.roundsItem === null) {
        craft.ammo[n] = w.rounds;
        return;
      }
      const got = Math.max(0, Math.min(want, stores[w.roundsItem] ?? 0));
      stores[w.roundsItem] = (stores[w.roundsItem] ?? 0) - got;
      craft.ammo[n] = (craft.ammo[n] ?? 0) + got;
    });
  }
  if (craft.status === 'repairs') craft.hull = def.hull;
  // The first stage still needed, in order, is next. A stage just finished is not needed any more, or cannot be done
  // (rearming with nothing left on the shelves), so this always moves on; and a weapon fitted while the craft was
  // being mended is loaded once the mending is done, without the mending being started, and paid for, again.
  for (const stage of ['refuelling', 'rearming', 'repairs'] as const) {
    if (stage === 'refuelling' && craft.fuel < def.fuel) {
      craft.status = stage;
      craft.readyAt = world.time + REFUEL * (1 - craft.fuel / def.fuel);
      return;
    }
    if (stage === 'rearming' && canTopUp(world, craft)) {
      craft.status = stage;
      craft.readyAt = world.time + REARM;
      return;
    }
    if (stage === 'repairs' && craft.hull < def.hull) {
      craft.status = stage;
      const missing = def.hull - craft.hull;
      craft.readyAt = world.time + missing * MEND;
      const cost = Math.round(missing * REPAIR_COST);
      world.funds -= cost;
      world.ledger.repairs += cost;
      return;
    }
  }
  craft.status = 'ready';
  events.push({ type: 'ready', craftId: craft.id });
}

/** A craft in an interception that has been put away flies alongside its contact, out of reach, burning fuel. */
function shadow(world: World, craft: Craft, fight: Dogfight, dt: number): void {
  const intruder = intruderById(world, fight.intruderId);
  craft.fuel -= dt;
  world.ledger.fuel += (CRAFT[craft.kind].fuelCost * dt) / 3600;
  if (!intruder) return;
  const next = offset(intruder, 180, AIR.standoff);
  craft.lon = next.lon;
  craft.lat = next.lat;
}

function moveCraft(world: World, craft: Craft, dt: number, events: WorldEvent[]): void {
  const def = CRAFT[craft.kind];
  if (craft.status === 'ready') {
    // one that came back ready with a bay short, the shelves being bare, is rearmed once there are rounds for it,
    // however they came: bought, brought over from another base, or put back from another craft's bay
    if (canTopUp(world, craft)) {
      craft.status = 'rearming';
      craft.readyAt = world.time + REARM;
    }
    return;
  }
  if (craft.status === 'refuelling' || craft.status === 'rearming' || craft.status === 'repairs') {
    if (world.time >= craft.readyAt) nextStage(world, craft, events);
    return;
  }
  const fight = fightOf(world, craft.id);
  if (fight) {
    if (fight.minimised) shadow(world, craft, fight, dt);
    return;
  }
  craft.fuel -= dt;
  world.ledger.fuel += (def.fuelCost * dt) / 3600;
  const reach = (def.speed / 3600) * dt;
  const fly = (to: LonLat): void => {
    const next = towards(craft, to, reach);
    craft.lon = next.lon;
    craft.lat = next.lat;
  };
  const home = homeOf(world, craft);
  if (craft.status === 'returning') {
    fly(home);
    if (distanceKm(craft, home) > 1) return;
    craft.target = null;
    craft.lastSeen = null;
    events.push({ type: 'home', craftId: craft.id });
    nextStage(world, craft, events);
    return;
  }
  // Out, holding over a site or on patrol: is there still enough in the tanks to get home?
  const back = (distanceKm(craft, home) / def.speed) * 3600;
  if (craft.fuel < back * 1.08 + 300 && world.away?.craftId !== craft.id) {
    craft.status = 'returning';
    craft.target = null;
    events.push({ type: 'lowFuel', craftId: craft.id });
    return;
  }
  const target = craft.target;
  // the contact it was looking for is back on the screens: after it again
  if (target?.kind === 'point' && target.quarry !== undefined) {
    const quarry = intruderById(world, target.quarry);
    if (!quarry) {
      craft.target = { kind: 'point', lon: target.lon, lat: target.lat };
    } else if (quarry.detected || distanceKm(craft, quarry) <= AIR.visual) {
      craft.target = { kind: 'intruder', id: quarry.id };
      craft.status = 'out';
      craft.lastSeen = null;
      return;
    }
  }
  if (craft.status === 'onStation' || craft.status === 'patrol') {
    if (!targetPosition(world, craft)) {
      craft.status = 'returning';
      craft.target = null;
      events.push({ type: 'targetGone', craftId: craft.id });
    }
    return;
  }
  const goal = targetPosition(world, craft);
  if (!goal || !craft.target) {
    // a contact gone off the screens: make for where it was last seen, and look for it there
    const lost = craft.target?.kind === 'intruder' ? intruderById(world, craft.target.id) : undefined;
    if (lost && craft.lastSeen) {
      craft.target = { kind: 'point', lon: craft.lastSeen.lon, lat: craft.lastSeen.lat, quarry: lost.id };
      events.push({ type: 'targetLost', craftId: craft.id });
      return;
    }
    craft.status = 'returning';
    craft.target = null;
    events.push({ type: 'targetGone', craftId: craft.id });
    return;
  }
  if (craft.target.kind === 'intruder') craft.lastSeen = { lon: goal.lon, lat: goal.lat };
  fly(goal);
  const gap = distanceKm(craft, goal);
  if (craft.target.kind === 'site') {
    if (gap > 5) return;
    craft.status = 'onStation';
    events.push({ type: 'arrived', craftId: craft.id, siteId: craft.target.id });
  } else if (craft.target.kind === 'point') {
    if (gap > 5) return;
    craft.status = 'patrol';
    events.push({ type: 'patrolling', craftId: craft.id });
  } else if (gap <= AIR.engage) {
    const intruder = intruderById(world, craft.target.id)!;
    if (intruder.state === 'landed') return; // nothing to shoot at in the air: circle
    const wingman = { id: craft.id, cooldown: craft.weapons.map(() => 1), holdFire: craft.weapons.map(() => false) };
    const joined = world.dogfights.find((f) => f.intruderId === intruder.id && !f.result);
    if (joined && joined.craft.length < 4) {
      joined.craft.push(wingman);
      joined.log.push(`${craft.name} joins the fight.`);
      joined.minimised = false;
    } else if (!joined) {
      world.dogfights.push({
        intruderId: intruder.id, craft: [wingman], distance: AIR.standoff, stance: 'standoff', clock: 0,
        ranAt: null, intruderCooldown: 2, log: [], result: null, minimised: false,
      });
    } else return;
    events.push({ type: 'engage', craftId: craft.id, intruderId: intruder.id });
  }
}

/** Interceptions that have been put away end by themselves when there is nothing left to wait for:
 *  the contact lands, or leaves, or the fighters have to go home. */
function watchFights(world: World, events: WorldEvent[]): void {
  for (const fight of [...world.dogfights]) {
    if (!fight.minimised || fight.result) continue;
    const intruder = intruderById(world, fight.intruderId);
    const fighters = fight.craft.map((w) => craftById(world, w.id)).filter((c): c is Craft => c !== undefined);
    const low = fighters.some((c) => c.fuel < (distanceKm(c, homeOf(world, c)) / CRAFT[c.kind].speed) * 3600 * 1.08 + 300);
    const why = !intruder ? 'escaped' : intruder.state === 'landed' ? 'landed' : low ? 'fuel' : null;
    if (!why) continue;
    world.dogfights = world.dogfights.filter((f) => f !== fight);
    for (const c of fighters) {
      c.target = why === 'landed' && intruder ? { kind: 'intruder', id: intruder.id } : null;
      c.status = why === 'landed' ? 'out' : 'returning';
    }
    events.push({ type: 'fightEnded', intruderId: fight.intruderId, why });
  }
}

/** The radars look round: new contacts are picked up, and ones that have gone out of reach are lost. */
function scan(world: World, rng: Rng, events: WorldEvent[]): void {
  for (const intruder of world.intruders) {
    const chance = detectChance(world, intruder);
    if (intruder.detected && chance === 0) {
      intruder.detected = false;
      events.push({ type: 'contactLost', intruderId: intruder.id });
    } else if (!intruder.detected && chance > 0 && rng.chance(chance)) {
      intruder.detected = true;
      if (!intruder.everSeen) tallyActivity(world, regionAt(intruder)?.id ?? intruder.region, 'theirs');
      intruder.everSeen = true;
      // one found sitting on the ground: now the unit knows where
      const site = world.sites.find((s) => s.intruderId === intruder.id);
      if (site) site.known = true;
      events.push({ type: 'detected', intruderId: intruder.id });
    }
  }
}

/* ---------- the month ---------- */

/** What the regions say about a month, by its rating. */
function verdictFor(rating: number): string {
  if (rating >= 300) return 'The regions are delighted. Whatever the unit is doing, it should go on doing it.';
  if (rating >= 120) return 'The regions are satisfied with the unit\'s work this month.';
  if (rating >= 0) return 'The regions have noted the month without comment.';
  if (rating >= -150) return 'The regions are concerned: too much is coming down and too little is being done about it.';
  return 'The regions are losing faith in the unit. Without better months, the money will go elsewhere.';
}

/** The month's rating as it stands: craft brought down, the missions' scores, research finished, less what
 *  the others did that nobody stopped. */
export function ratingParts(world: World): { label: string; points: number }[] {
  const m = world.monthly;
  const theirs = Object.values(m.activity).reduce((sum, n) => sum + n, 0);
  return [
    { label: 'Craft brought down', points: m.downed * 25 },
    { label: 'Missions', points: m.missions },
    { label: 'Research finished', points: m.research * 15 },
    { label: 'Their activity', points: -theirs * 6 },
  ];
}

/** The end of a month: each region pays more or less according to how the month went there, chance events
 *  move some of them, and one the others have too strong a hold on may make its deal with them; the base's pay,
 *  upkeep and leases come out of what is paid; and the month goes into the history. */
function reckon(world: World, rng: Rng, ended: number, events: WorldEvent[]): MonthReport {
  const lines: MonthReport['lines'] = [];
  const paidBefore: Record<string, number> = {};
  const parts = ratingParts(world);
  const rating = parts.reduce((sum, p) => sum + p.points, 0);
  for (const region of world.regions) {
    const name = regionById(region.id)?.name ?? region.id;
    const before = region.funding;
    paidBefore[region.id] = before;
    let note = '';
    if (region.withdrawn) {
      lines.push({ region: name, before, after: 0, mood: region.mood, note: 'has made its deal with them' });
      region.mood = 0;
      continue;
    }
    let change = Math.max(-0.15, Math.min(0.2, region.mood * 0.012 + rating * 0.0001));
    // now and then something that has nothing to do with the unit
    const luck = rng.next();
    if (luck < 0.03) {
      change -= 0.15;
      note = 'a recession';
    } else if (luck < 0.06) {
      const swing = rng.chance(0.5) ? 0.2 : -0.2;
      change += swing;
      note = `a new government, ${swing > 0 ? 'friendlier' : 'less friendly'}`;
    } else if (luck < 0.08) {
      change += 0.1;
      note = 'a good year';
    }
    let after = Math.max(20, Math.round((before * (1 + change)) / 5) * 5);
    // the others' hold on a region grows with what they do there unhindered, and with each outpost they have in it;
    // past a point, it gives in
    region.infiltration = Math.max(0, region.infiltration - (region.mood > 0 ? 1 : 0));
    region.infiltration += world.outposts.filter((o) => o.region === region.id).length;
    if (region.infiltration >= 6 && rng.chance(Math.min(0.9, (region.infiltration - 5) * 0.2))) {
      region.withdrawn = true;
      after = 0;
      note = 'has made its deal with them';
      events.push({ type: 'pact', region: region.id });
    }
    lines.push({ region: name, before, after, mood: region.mood, note });
    region.funding = after;
    region.mood = 0;
    // where their hold is strong, they dig in
    const def = regionById(region.id);
    if (def && region.infiltration >= 4 && world.outposts.length < 4 && !world.outposts.some((o) => o.region === region.id)
      && rng.chance(Math.min(0.8, 0.35 * levelOf(world.level).pace))) {
      const at = landIn(def, rng);
      world.outposts.push({ id: world.nextId++, lon: at.lon, lat: at.lat, region: region.id, built: world.time, found: false, siteId: null });
    }
  }
  const income = world.regions.reduce((sum, r) => sum + r.funding, 0);
  const { salaries, upkeep, leases } = monthlyCosts(world);
  world.funds += income - salaries - upkeep - leases;
  world.score += rating;
  const ledger = { ...world.ledger, fuel: Math.round(world.ledger.fuel) };
  world.funds -= ledger.fuel;
  const title = `${MONTHS[ended % 12]} ${Math.floor(ended / 12)}`;
  world.history.push({
    month: ended, title,
    income: Object.fromEntries(world.regions.map((r) => [r.id, r.funding])),
    before: paidBefore,
    maintenance: salaries + upkeep + leases,
    spending: ledger.purchases + ledger.construction + ledger.manufacture + ledger.transfers + ledger.fuel + ledger.repairs,
    sales: ledger.sales,
    balance: world.funds,
    rating,
    activity: { ...world.monthly.activity },
    unit: { ...world.monthly.unit },
  });
  const trained = trainPsi(world, rng);
  if (trained.length > 0) note(world, `The psi lab has worked with ${trained.length === 1 ? trained[0]!.name : `${trained.length} operatives`} this month.`, 'good');
  world.ledger = { purchases: 0, sales: 0, construction: 0, manufacture: 0, transfers: 0, fuel: 0, repairs: 0 };
  world.monthly = { activity: {}, unit: {}, downed: 0, escaped: 0, missions: 0, research: 0 };
  return { title, lines, income, salaries, upkeep, leases, ledger, rating, parts, verdict: verdictFor(rating) };
}

/** An hour at each base: building, people, aircraft and goods arriving, the laboratories, the workshop. */
function baseHour(world: World, rng: Rng, events: WorldEvent[]): void {
  for (const base of [...world.bases]) atBase(world, base, () => hourAt(world, rng, events));
}

/** An hour at the base the rules are looking at. */
function hourAt(world: World, rng: Rng, events: WorldEvent[]): void {
  for (const facility of finishBuilding(world)) events.push({ type: 'built', facilityId: facility.id });
  const deliver = (kind: Craft['kind']): Craft => {
    const def = CRAFT[kind];
    const taken = world.craft.filter((c) => c.kind === kind).map((c) => c.name);
    // fighters are numbered from the first; a second transport is "Heron 2"
    let name = def.bays === 0 && !taken.includes(def.name) ? def.name : '';
    for (let n = def.bays === 0 ? 2 : 1; !name || taken.includes(name); n++) name = `${def.name} ${n}`;
    const craft = makeCraft(world.nextId++, kind, name, here(world));
    world.craft.push(craft);
    events.push({ type: 'delivered', craftId: craft.id });
    return craft;
  };
  for (const arrival of dueArrivals(world)) {
    if (arrival.craft) {
      // an aircraft come over from another base
      const craft = arrival.craft;
      Object.assign(craft, { base: here(world).id, lon: here(world).lon, lat: here(world).lat, status: 'ready', target: null });
      world.craft.push(craft);
      events.push({ type: 'delivered', craftId: craft.id });
    } else if (arrival.what === 'soldier' && arrival.soldierId !== undefined) {
      const soldier = world.soldiers.find((x) => x.id === arrival.soldierId);
      if (soldier) soldier.base = here(world).id;
      // the gear of their kit, which came with them
      for (const [item, n] of Object.entries(arrival.gear ?? {})) here(world).stores[item] = (here(world).stores[item] ?? 0) + n;
      events.push({ type: 'joined', what: 'soldier', soldierId: arrival.soldierId });
    } else if (arrival.what === 'soldier') {
      const taken = new Set(world.soldiers.filter((s) => s.alive).map((s) => s.name.split(' ').pop()!));
      const soldier = recruit(rng, world.nextId++, taken, here(world).id, arrival.investigator === true);
      soldier.color = freeColour(world);
      world.soldiers.push(soldier);
      events.push({ type: 'joined', what: 'soldier', soldierId: soldier.id });
    } else if (arrival.what === 'scientist' || arrival.what === 'engineer') {
      const key = arrival.what === 'scientist' ? 'scientists' : 'engineers';
      here(world).staff[key]++;
      // someone sent from another base keeps their name; someone new is named when the list is next looked at
      if (arrival.name) (here(world).people ??= { scientists: [], engineers: [] })[key].push({ name: arrival.name, on: null });
      events.push({ type: 'joined', what: arrival.what });
    } else if (arrival.what === 'goods') {
      here(world).stores[arrival.item!] = (here(world).stores[arrival.item!] ?? 0) + (arrival.count ?? 1);
      events.push({ type: 'goods', item: arrival.item!, count: arrival.count ?? 1 });
    } else deliver(arrival.what);
  }
  for (const project of researchHour(world)) {
    world.monthly.research++;
    events.push({ type: 'researched', project: project.id });
    if (project.id === LAST_PROJECT) {
      world.outcome = 'won';
      events.push({ type: 'campaign', outcome: 'won', why: 'The unit has found out where they come from.' });
    }
  }
  for (const item of workshopHour(world)) {
    if (itemById(item.id)?.craft) deliver(itemById(item.id)!.craft!);
    events.push({ type: 'made', item: item.id });
  }
  if (!world.outcome) seeToChores(world);
}

function seeToChores(world: World): void {
  const base = here(world);
  if (isAuto(base, 'labs')) {
    const started = staffLabs(world);
    if (started) note(world, `The laboratories have started on ${projectById(started)!.name.toLowerCase()}.`);
  }
  if (isAuto(base, 'rota')) {
    for (const { resting, standIn, back } of rotate(world)) {
      note(world, back ? `${resting.name} is fit again and has their seat back from ${standIn.name}.` : `${resting.name} is stood down to mend. ${standIn.name} stands in.`);
    }
  }
  if (isAuto(base, 'shelves')) {
    const ordered = Object.entries(restock(world));
    if (ordered.length > 0) note(world, `Ordered for the shelves: ${ordered.map(([item, n]) => `${n > 1 ? `${n} x ` : ''}${GOODS[item]!.name.toLowerCase()}`).join(', ')}.`);
  }
}

function step(world: World, rng: Rng, dt: number, events: WorldEvent[]): void {
  const before = world.time;
  world.time += dt * 1000;
  const crossed = (ms: number): boolean => Math.floor(before / ms) !== Math.floor(world.time / ms);

  for (const intruder of [...world.intruders]) moveIntruder(world, rng, intruder, dt, events);
  for (const craft of [...world.craft]) moveCraft(world, craft, dt, events);
  watchFights(world, events);
  if (crossed(600_000)) scan(world, rng, events);

  if (world.time >= world.nextRaid) {
    raid(world, rng);
    // they come more often as the months go by
    const months = Math.max(0, monthOf(world.time) - monthOf(world.started));
    world.nextRaid = world.time + ((26 + rng.next() * 40) * HOUR) / ((1 + months * 0.15) * levelOf(world.level).pace);
  }
  for (const site of [...world.sites]) {
    if (world.time < site.expires || world.away?.siteId === site.id || site.cause !== 'crash') continue;
    world.sites = world.sites.filter((s) => s !== site);
    sway(world, site.region, -4);
    events.push({ type: 'siteGone', siteId: site.id, cause: site.cause, region: site.region });
  }
  if (crossed(6 * HOUR)) {
    for (const soldier of world.soldiers) {
      if (soldier.alive) soldier.health = Math.min(soldier.stats.health, soldier.health + 1);
    }
  }
  if (crossed(HOUR)) {
    baseHour(world, rng, events);
    searchHour(world, rng, events);
  }
  const month = monthOf(world.time);
  if (month !== world.month) {
    events.push({ type: 'month', report: reckon(world, rng, world.month, events) });
    world.month = month;
    // A unit that the regions have stopped paying for, or that cannot pay its own way, is wound up.
    const paid = world.regions.reduce((sum, r) => sum + r.funding, 0);
    const why = paid < world.baseline * CUTOFF ? 'The regions have lost patience, and taken their money elsewhere.'
      : world.funds < -1000 ? 'The unit owes more than it will ever be given.'
      : null;
    if (why && !world.outcome) {
      world.outcome = 'lost';
      events.push({ type: 'campaign', outcome: 'lost', why });
    }
  }
}

/** Is an interception waiting on the player: one on screen, not put away? While there is, nothing moves. */
export const fightOpen = (world: World): Dogfight | undefined => world.dogfights.find((f) => !f.minimised);

/** Runs the clock forward by a number of seconds, or until something happens that needs a decision.
 *  Nothing moves while an interception is on screen or a squad is on the ground. */
export function advance(world: World, rng: Rng, seconds: number): WorldEvent[] {
  const events: WorldEvent[] = [];
  let left = seconds;
  while (left > 0 && world.sited && world.raidId === null && !fightOpen(world) && !world.away && !world.outcome) {
    const dt = Math.min(STEP, left);
    left -= dt;
    step(world, rng, dt, events);
    if (events.some((e) => HALTS.has(e.type))) break;
  }
  return events;
}

/** The most operatives any transport at the base the rules are looking at can carry. */
export function seats(world: World): number {
  return Math.max(0, ...craftAt(world).map((c) => CRAFT[c.kind].seats));
}

/** The base an aircraft lives at. */
export function homeOf(world: World, craft: Craft): Base {
  return baseById(world, craft.base) ?? world.bases[0]!;
}

/** Who goes on a mission in a transport (the largest at the base, if none is named): those picked to fly in it, up to
 *  the seats it has. If nobody has been picked for it, the fittest of those not picked for another transport go. */
export function squadFor(world: World, craft?: Craft): Soldier[] {
  const base = craft ? homeOf(world, craft) : here(world);
  return atBase(world, base, () => {
    const transport = craft ?? mainTransport(world);
    const room = roomIn(world, transport).seats;
    const alive = world.soldiers.filter((s) => s.alive && s.base === base.id);
    const picked = alive.filter((s) => isAboard(world, s, transport));
    const going = picked.length > 0 ? picked
      : alive.filter((s) => !s.squad).sort((a, b) => b.health / b.stats.health - a.health / a.stats.health || a.id - b.id);
    return going.slice(0, room).sort((a, b) => a.id - b.id);
  });
}

export { areaOf };
