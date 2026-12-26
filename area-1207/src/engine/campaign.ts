/* Where the two layers meet: starting a campaign, putting a squad down at a site (which starts a
 * mission on the ground), and bringing home whoever comes back from it. */

import type { Base, Campaign, Craft, GameState, Intruder, IntruderKind, LonLat, Mission, MissionKind, Site, Soldier, World } from '../state/types.ts';
import { makeRng } from '../state/rng.ts';
import { type Battle, openBattle } from './actions.ts';
import { REGIONS, isLand, nearestCity, regionAt, regionById, terrainAt } from './earth.ts';
import { distanceKm, inDaylight } from './geo.ts';
import { FAIR, LEVELS, levelOf } from './levels.ts';
import { GUIDE_START } from './guide.ts';
import { capacityOf, held, refreshBase, starterBase } from './base.ts';
import { CRAFT, INTRUDERS } from './fleet.ts';
import { GEAR } from './items.ts';
import { INFILTRATORS, type Loadout, type ScoreLine, missionFor, ratingOf, recovery, recruit, summarize } from './mission.ts';
import { promote } from './ranks.ts';
import { cleanName, drawHold, drawKit, drawPlatforms, learn, putBack, starterKits } from './roster.ts';
import { edgeFrom } from './tech.ts';
import { craftById, makeCraft, monthOf, note, siteById, squadFor, sway, tallyActivity } from './world.ts';
import { STEWARDS, replaceFallen } from './stewards.ts';
import { unload } from './transports.ts';
import { atBase, baseById, here, soldiersAt } from './here.ts';

const HOUR = 3_600_000;

export interface CampaignOptions {
  /** How hard: an index into LEVELS. Fair if not given. */
  level?: number;
  /** Has the base still to be placed? A campaign started from the title screen waits for the player to choose
   *  where; one made for the tests, or behind the title, is in the Alps already. */
  unsited?: boolean;
  /** With the guide for a first campaign. */
  guide?: boolean;
  /** Quick mode: chores seen to, shorter missions. */
  quick?: boolean;
}

/** A new campaign: one base, in the Alps until the player chooses somewhere else, two fighters and a transport
 *  in its hangars, eight operatives on the roster and four scientists and four engineers at their benches. */
export function newCampaign(seed: number, options: CampaignOptions = {}): Campaign {
  const rng = makeRng(seed >>> 0);
  const taken = new Set<string>();
  const kits = starterKits(8);
  const soldiers = Array.from({ length: 8 }, (_, id) => ({ ...recruit(rng, id, taken), squad: id < CRAFT.heron.seats, kit: kits[id]! }));
  const base: Base = {
    id: 1, name: 'Area 1207', lon: 7.6, lat: 46.4, radar: 0, detect: 1,
    facilities: starterBase(),
    staff: { scientists: 4, engineers: 4 },
    // enough to send the first squad out as it should go, and a little over
    stores: {
      sidearm: 1, sidearmClip: 3, heavyGun: 1, heavyAP: 4, heavyHE: 2, grenade: 8, smoke: 2, medkit: 2, baton: 1,
      // and for the fighters: shells for the cannon, missiles, and a launcher for the short-range ones
      cannonShells: 240, amraamMissile: 6, sidewinderMissile: 2, sidewinder: 1,
    },
    hold: {},
    arrivals: [],
    research: [],
    jobs: [],
    exposure: 0,
    platforms: [],
    ...(options.quick ? { auto: [...STEWARDS] } : {}),
  };
  const start = Date.UTC(2031, 0, 1, 6, 0, 0);
  const world: World = {
    ...(options.quick ? { quick: true as const } : {}),
    time: start,
    started: start,
    funds: 1200,
    score: 0,
    bases: [base],
    here: base.id,
    research: { done: [] },
    outcome: null,
    baseline: REGIONS.reduce((sum, r) => sum + r.funding, 0),
    soldiers,
    presets: [],
    craft: [makeCraft(1, 'kestrel', 'Kestrel 1', base), makeCraft(2, 'kestrel', 'Kestrel 2', base), makeCraft(3, 'heron', 'Heron', base)],
    intruders: [],
    sites: [],
    regions: REGIONS.map((r) => ({ id: r.id, funding: r.funding, mood: 0, infiltration: 0, withdrawn: false })),
    nextId: 100,
    nextRaid: start + (3 + rng.next() * 5) * HOUR,
    month: monthOf(start),
    dogfights: [],
    away: null,
    log: [],
    tally: { downed: 0, escaped: 0, won: 0, lost: 0 },
    ledger: { purchases: 0, sales: 0, construction: 0, manufacture: 0, transfers: 0, fuel: 0, repairs: 0 },
    monthly: { activity: {}, unit: {}, downed: 0, escaped: 0, missions: 0, research: 0 },
    history: [],
    level: Math.max(0, Math.min(LEVELS.length - 1, options.level ?? FAIR)),
    sited: !options.unsited,
    outposts: [],
    raidId: null,
    raidBase: null,
  };
  // with the guide, the first of them comes soon: the first thing to learn is what to do about one
  if (options.guide) world.nextRaid = start + (1 + rng.next()) * HOUR;
  refreshBase(world);
  if (world.sited) note(world, `${base.name} is operational. The radar is turning.`);
  return { version: 5, rng: rng.state, world, mission: null, guide: options.guide ? GUIDE_START : null };
}

/** The regions whose cities a base at this point would have within its radar's reach. */
export function regionsInReach(at: LonLat, km: number): string[] {
  return REGIONS.filter((r) => r.cities.some((c) => distanceKm(c, at) <= km)).map((r) => r.name);
}

/** Puts the base where the player has chosen, and names it. The aircraft are in its hangars, so they go with it.
 *  Refuses the sea, and a name with nothing in it. */
export function siteBase(world: World, at: LonLat, name: string): string | null {
  if (world.sited) return 'The base is built already';
  if (!isLand(at)) return 'The base has to go on land';
  const called = cleanName(name);
  if (!called) return 'The base needs a name';
  here(world).lon = at.lon;
  here(world).lat = at.lat;
  here(world).name = called;
  for (const craft of world.craft) {
    craft.lon = at.lon;
    craft.lat = at.lat;
  }
  world.sited = true;
  note(world, `${called} is operational, in ${regionAt(at)?.name ?? 'the middle of nowhere'}. The radar is turning.`);
  return null;
}

/** Gives the base a new name. */
export function renameBase(world: World, name: string): string | null {
  const called = cleanName(name);
  if (!called) return 'The base needs a name';
  here(world).name = called;
  return null;
}

/** The game as the tactical rules see it, when there is a mission to play. */
export function battleOf(campaign: Campaign): Battle | null {
  return campaign.mission ? openBattle(campaign as GameState) : null;
}

/** Who would be aboard the craft at a site: the usual crew, more or fewer by how hard the campaign is, and one
 *  skitter more for every three months it has gone on. */
export function crewAt(site: Pick<Site, 'kind' | 'cause'>, level = FAIR, months = 0): { warders: number; skitters: number; drifters: number } {
  const [warders, skitters] = INTRUDERS[site.kind].crew[site.cause];
  const { extraWarders, extraSkitters } = levelOf(level);
  return {
    warders: Math.max(1, warders + extraWarders),
    skitters: Math.max(1, skitters + extraSkitters + Math.floor(months / 3)),
    // from the third month, the ones that fly come too
    drifters: months >= 2 ? 1 + Math.floor((months - 2) / 3) : 0,
  };
}

/** Whole months since the campaign began. */
const monthsIn = (world: World): number => Math.max(0, monthOf(world.time) - monthOf(world.started));

/** Puts the squad down at the site its transport is holding over. Returns the mission, or why it cannot start. */
export function beginAssault(campaign: Campaign, craftId: number): Mission | string {
  const world = campaign.world;
  if (!world) return 'No campaign';
  const craft = craftById(world, craftId);
  // the squad, its kit and the hold all come from the transport's own base
  return craft ? atBase(world, craft.base, () => assaultFrom(campaign, world, craftId)) : 'No transport over a site';
}

function assaultFrom(campaign: Campaign, world: World, craftId: number): Mission | string {
  const craft = craftById(world, craftId);
  const site = craft?.target?.kind === 'site' ? siteById(world, craft.target.id) : undefined;
  if (!craft || craft.status !== 'onStation' || !site) return 'No transport over a site';
  // an outpost by a city is not dug under the ground but hidden behind a shop front in the town
  const kind: MissionKind = site.cause === 'terror' ? 'terror'
    : site.cause === 'outpost' ? (terrainAt(site) === 'town' ? 'infiltration' : 'outpost') : 'wreck';
  const aboard = squadFor(world, craft);
  // into such a town only two go, investigators first, and no platform: the others stay with the transport, kit and all
  const squad = kind === 'infiltration'
    ? [...aboard.filter((s) => s.investigator), ...aboard.filter((s) => !s.investigator)].slice(0, INFILTRATORS)
    : aboard;
  if (squad.length === 0) return 'Nobody left to send';
  // what each of them is to carry comes off the shelves now; what is short stays behind
  const loads: (Loadout & { short: string[] })[] = squad.map((soldier) => ({ soldier, ...drawKit(world, soldier.kit, soldier.vest) }));
  const short = [...new Set(loads.flatMap((l) => l.short))];
  if (short.length > 0) note(world, `Short at take-off: ${short.join(', ').toLowerCase()}.`, 'warn');
  const hold = drawHold(world, craft);
  const platforms = kind === 'infiltration' ? [] : drawPlatforms(world, craft);
  const alloys = site.cause === 'outpost' ? 60 : INTRUDERS[site.kind].alloys * (site.cause === 'crash' ? 1 : 2);
  const { mission } = missionFor(site.seed, loads, crewAt(site, world.level, monthsIn(world)), {
    edge: edgeFrom(world), hold, alloys, level: world.level, kind, platforms, quick: world.quick,
    site: {
      terrain: site.cause === 'terror' ? 'town' : terrainAt(site),
      craft: { kind: site.kind, landed: site.cause !== 'crash' },
      night: !inDaylight(site, world.time),
    },
  });
  campaign.mission = mission;
  world.away = { siteId: site.id, craftId: craft.id, soldierIds: squad.map((s) => s.id) };
  return mission;
}

/** The most operatives who can turn out to defend the base. */
export const DEFENDERS = 12;

/** A raider has landed at the base: everyone there who can hold a gun turns out, those picked for the squad first.
 *  Returns the mission, or why there is none: with nobody at home, the base is lost there and then. */
export function beginDefence(campaign: Campaign): Mission | string {
  const world = campaign.world;
  if (!world) return 'No campaign';
  const raider = world.intruders.find((i) => i.id === world.raidId);
  const base = baseById(world, world.raidBase);
  if (!raider || !base) return 'Nothing is attacking a base';
  return atBase(world, base, () => defendFrom(campaign, world, raider));
}

function defendFrom(campaign: Campaign, world: World, raider: Intruder): Mission | string {
  const home = soldiersAt(world).filter((s) => s.health > 0 && !world.away?.soldierIds.includes(s.id))
    .sort((a, b) => Number(b.squad) - Number(a.squad) || b.health - a.health)
    .slice(0, DEFENDERS);
  if (home.length === 0) {
    loseBase(world, 'There was nobody at the base to defend it.');
    return 'Nobody at the base to defend it';
  }
  const loads: (Loadout & { short: string[] })[] = home.map((soldier) => ({ soldier, ...drawKit(world, soldier.kit, soldier.vest) }));
  const crew = crewAt({ kind: raider.kind, cause: 'landing' }, world.level, monthsIn(world));
  const { mission } = missionFor((raider.id * 7919 + world.time) >>> 0, loads, { ...crew, warders: crew.warders + 1, skitters: crew.skitters + 2 }, {
    edge: edgeFrom(world), alloys: 0, level: world.level, kind: 'defence', facilities: here(world).facilities, quick: world.quick,
  });
  campaign.mission = mission;
  world.away = { siteId: 0, craftId: 0, soldierIds: home.map((s) => s.id) };
  return mission;
}

/** The base under attack has fallen, with everyone and everything in it. With no other base left, the campaign is
 *  over. */
function loseBase(world: World, why: string): void {
  const base = baseById(world, world.raidBase) ?? here(world);
  world.intruders = world.intruders.filter((i) => i.id !== world.raidId);
  world.raidId = null;
  world.raidBase = null;
  note(world, `${base.name} has fallen. ${why}`, 'bad');
  if (world.bases.length <= 1) {
    world.outcome = 'lost';
    return;
  }
  // whoever was on the way there is lost with it, as everything else on its way there is: an operative sent from
  // another base belongs to none until arriving, and would be left belonging to none for good
  const coming = new Set(base.arrivals.flatMap((a) => (a.what === 'soldier' && a.soldierId !== undefined ? [a.soldierId] : [])));
  for (const soldier of world.soldiers) if (soldier.base === base.id || coming.has(soldier.id)) soldier.alive = false;
  // its aircraft go with it, out of any interception they were in: one with none of the unit's fighters left is over
  const lost = new Set(world.craft.filter((c) => c.base === base.id).map((c) => c.id));
  world.craft = world.craft.filter((c) => !lost.has(c.id));
  for (const fight of world.dogfights) fight.craft = fight.craft.filter((w) => !lost.has(w.id));
  world.dogfights = world.dogfights.filter((f) => f.craft.length > 0);
  world.bases = world.bases.filter((b) => b !== base);
  if (world.here === base.id) world.here = world.bases[0]!.id;
}

export interface AssaultReport {
  outcome: NonNullable<Mission['outcome']>;
  /** What the mission was: a craft, a town, an outpost, or the base. */
  mission: MissionKind;
  kind: IntruderKind;
  cause: Site['cause'];
  where: string;
  /** Names of those who did not come back (dead, or left behind), and of those who came back hurt. */
  lost: string[];
  hurt: string[];
  left: string[];
  kills: number;
  alloys: number;
  cores: number;
  /** Hostiles brought back for the laboratories, dead: skitters, warders, drifters. Alive, and kept: the same. */
  bodies: [number, number, number];
  live: [number, number, number];
  /** Brought back alive with nowhere to keep them: they did not last. */
  perished: number;
  /** Their weapons and charges, and the squad's own gear that was not standard issue, by name. */
  gear: string[];
  promoted: { name: string; rank: string }[];
  /** What some of them learnt: names and the stats that grew. */
  learnt: { name: string; grew: string[] }[];
  transportLost: boolean;
  lines: ScoreLine[];
  score: number;
  rating: string;
}

/** The mission is over: the roster is brought up to date, what came home goes on the shelves, the
 *  site is dealt with, and the transport is sent home, if it is still there to send. */
export function endAssault(campaign: Campaign): AssaultReport | null {
  const { world, mission } = campaign;
  if (!world || !mission || !mission.outcome || !world.away) return null;
  // what comes home goes to the base the squad came from: the transport's, or the one that was raided
  const from = mission.kind === 'defence' ? world.raidBase : craftById(world, world.away.craftId)?.base;
  return atBase(world, from ?? world.here, () => settle(campaign, world, mission));
}

function settle(campaign: Campaign, world: World, mission: Mission): AssaultReport | null {
  if (!world.away || !mission.outcome) return null;
  const site = siteById(world, world.away.siteId);
  const craft = craftById(world, world.away.craftId);
  const back = recovery(mission);
  const summary = summarize(mission);
  const report: AssaultReport = {
    outcome: mission.outcome, mission: mission.kind ?? 'wreck', kind: site?.kind ?? 'dart', cause: site?.cause ?? 'crash',
    where: regionById(site?.region ?? null)?.name ?? 'open country', lost: [], hurt: [], left: [], kills: 0,
    alloys: back.alloys, cores: back.cores, bodies: [back.dead.skitter, back.dead.warder, back.dead.drifter], live: [0, 0, 0], perished: 0,
    gear: [], promoted: [], learnt: [], transportLost: mission.outcome === 'lost' && mission.kind !== 'defence',
    lines: summary.lines, score: summary.score, rating: summary.rating,
  };
  const shelf = (item: string, by: number): void => {
    if (by) here(world).stores[item] = (here(world).stores[item] ?? 0) + by;
  };
  const rng = makeRng((mission.seed ^ 0x2545f491) >>> 0);

  const fought = new Set<number>();
  const fallenFrom: { soldier: Soldier; seat: Craft }[] = [];
  let alloyVests = 0;
  let flightSuits = 0;
  // a base lost or given up is gone with everyone in it, those who got to the lift too
  const fallen = mission.kind === 'defence' && mission.outcome !== 'won';
  for (const unit of mission.units) {
    const soldier = world.soldiers.find((s) => s.id === unit.soldierId);
    if (unit.faction !== 'squad' || !soldier) continue;
    soldier.missions++;
    soldier.kills += unit.kills;
    report.kills += unit.kills;
    const home = !fallen && back.home.includes(unit.id);
    soldier.alive = home && unit.health > 0;
    if (!soldier.alive) {
      // whatever they carried stays where they fell
      (unit.health > 0 ? report.left : report.lost).push(soldier.name);
      const seat = soldier.squad && craft && !(mission.outcome === 'lost' && mission.kind !== 'defence') ? craft : null;
      soldier.squad = false;
      delete soldier.craft;
      if (seat) fallenFrom.push({ soldier, seat });
      continue;
    }
    // wounds that were never treated are treated now: they heal with the rest
    soldier.health = Math.max(1, unit.health);
    if (soldier.health < soldier.stats.health) report.hurt.push(soldier.name);
    if (unit.vest === 'alloy') alloyVests++;
    if (unit.vest === 'flight') flightSuits++;
    const exp = unit.exp;
    if (exp.shots + exp.throws + exp.melee + exp.reactions + exp.hurt > 0) fought.add(soldier.id);
    const grew = learn(soldier, exp, rng);
    if (grew.length > 0) report.learnt.push({ name: soldier.name, grew });
  }
  report.lost.push(...report.left);
  // the platforms that came home go back on the shelves; the ones that did not are gone
  for (const unit of mission.units.filter((u) => u.kind === 'platform')) {
    const item = unit.name.startsWith('Cannon') ? 'cannonPlatform' : 'rocketPlatform';
    if (!fallen && back.home.includes(unit.id)) shelf(item, 1);
    else report.lost.push(unit.name);
  }

  putBack(world, back.gear, { alloy: alloyVests, flight: flightSuits });
  for (const [kind, n] of Object.entries(back.gear)) {
    if (!n || GEAR[kind as keyof typeof GEAR].issue) continue;
    report.gear.push(`${n} × ${GEAR[kind as keyof typeof GEAR].name.toLowerCase()}`);
  }
  // once everyone's wounds are known: the reserve has to be fit
  for (const { soldier, seat } of fallenFrom) {
    const next = replaceFallen(world, soldier, seat);
    if (next) note(world, `${next.name} takes the seat of ${soldier.name}.`);
  }
  report.promoted = promote(world.soldiers, fought);

  const name = INTRUDERS[report.kind].name.toLowerCase();
  if (mission.outcome === 'won' || mission.outcome === 'withdrawn') {
    shelf('alloys', back.alloys);
    shelf('cores', back.cores);
    shelf('skitter', back.dead.skitter);
    shelf('warder', back.dead.warder);
    shelf('drifter', back.dead.drifter);
    // the living need somewhere to be kept, or they do not last the flight
    let room = capacityOf(world).cells - held(world);
    const LIVE = { skitter: 'liveSkitter', warder: 'liveWarder', drifter: 'liveDrifter' } as const;
    const ORDER = ['skitter', 'warder', 'drifter'] as const;
    for (const kind of ['warder', 'drifter', 'skitter'] as const) {
      const n = back.live[kind];
      const kept = Math.max(0, Math.min(n, room));
      room -= kept;
      shelf(LIVE[kind], kept);
      shelf(kind, n - kept);
      report.perished += n - kept;
      report.live[ORDER.indexOf(kind)] = kept;
    }
  }
  world.monthly.missions += report.score;
  tallyActivity(world, site?.region ?? regionAt(here(world))?.id ?? null, 'ours');
  const region = world.regions.find((r) => r.id === site?.region);
  if (mission.kind === 'defence') {
    if (mission.outcome === 'won') {
      world.tally.won++;
      world.intruders = world.intruders.filter((i) => i.id !== world.raidId);
      world.raidId = null;
      world.raidBase = null;
      here(world).exposure = 0;
      note(world, `${here(world).name} has held. The raiders are dead or taken.`, 'good');
    } else {
      world.tally.lost++;
      loseBase(world, mission.outcome === 'withdrawn' ? 'It was given up by the lift, and nobody in it is left.' : 'Nobody who stood in its corridors is left.');
    }
  } else if (mission.kind === 'terror') {
    const city = nearestCity(site ?? here(world))?.name ?? report.where;
    if (site) {
      world.intruders = world.intruders.filter((i) => i.id !== site.intruderId);
      world.sites = world.sites.filter((s) => s !== site);
    }
    if (mission.outcome === 'won') {
      world.tally.won++;
      sway(world, site?.region ?? null, 25);
      if (region) region.infiltration = Math.max(0, region.infiltration - 2);
      note(world, `${city} is safe again.`, 'good');
    } else {
      if (mission.outcome === 'lost') world.tally.lost++;
      sway(world, site?.region ?? null, -20);
      if (region) region.infiltration += 3;
      note(world, `${city} has been left to them. ${mission.outcome === 'lost' ? 'The squad and the transport are lost.' : 'The squad pulled out.'}`, 'bad');
    }
  } else if (mission.kind === 'outpost' || mission.kind === 'infiltration') {
    if (mission.outcome === 'won') {
      world.tally.won++;
      sway(world, site?.region ?? null, 20);
      if (region) region.infiltration = Math.max(0, region.infiltration - 4);
      world.outposts = world.outposts.filter((o) => o.siteId !== site?.id);
      world.sites = world.sites.filter((s) => s !== site);
      note(world, `Their outpost in ${report.where} is destroyed.`, 'good');
    } else if (mission.outcome === 'lost') {
      world.tally.lost++;
      note(world, `The squad sent into their outpost in ${report.where} has not come back, and neither has the transport.`, 'bad');
    } else note(world, `The squad has pulled out of their outpost in ${report.where}. It is still there.`, 'warn');
  } else if (mission.outcome === 'won') {
    world.tally.won++;
    sway(world, site?.region ?? null, report.kind === 'barge' ? 18 : 12);
    const region = world.regions.find((r) => r.id === site?.region);
    if (region) region.infiltration = Math.max(0, region.infiltration - 2);
    if (site) {
      // a craft taken on the ground does not fly away again
      world.intruders = world.intruders.filter((i) => i.id !== site.intruderId);
      world.sites = world.sites.filter((s) => s !== site);
    }
    note(world, `The ${name} in ${report.where} is secured.`, 'good');
  } else if (mission.outcome === 'lost') {
    world.tally.lost++;
    sway(world, site?.region ?? null, -8);
    note(world, `The squad sent to the ${name} in ${report.where} has not come back, and neither has the transport.`, 'bad');
  } else {
    sway(world, site?.region ?? null, -3);
    note(world, `The squad has pulled out of ${report.where}.`, 'warn');
  }

  if (craft && mission.kind !== 'defence') {
    if (report.transportLost) {
      unload(world, craft);
      world.craft = world.craft.filter((c) => c !== craft);
    }
    else {
      craft.target = null;
      craft.status = 'returning';
    }
  }
  world.away = null;
  campaign.mission = null;
  return report;
}

export { ratingOf };
