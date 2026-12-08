/* The late game: new craft and new errands as the months go by, the drifter and flight, psionics, and heavy
 * weapon platforms. */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { AirWeaponId, Craft, Dir, Dogfight, Intruder, IntruderKind, MapState, Mission, Unit, UnitKind, World } from '../src/state/types.ts';
import { type Rng, bindRng, makeRng } from '../src/state/rng.ts';
import { type Battle, type GameEvent, openBattle, stepUnit, toggleKneel } from '../src/engine/actions.ts';
import { fall } from '../src/engine/body.ts';
import { beginAssault, crewAt, endAssault, newCampaign } from '../src/engine/campaign.ts';
import { stepDogfight, wantedGap } from '../src/engine/dogfight.ts';
import { AIR_WEAPONS, COMES_FROM, CRAFT, INTRUDERS } from '../src/engine/fleet.ts';
import { emptyMap, idx } from '../src/engine/grid.ts';
import { here } from '../src/engine/here.ts';
import { ARMS, canFly, makeItem } from '../src/engine/items.ts';
import { generateSite } from '../src/engine/mapgen.ts';
import { missionFor, recruit } from '../src/engine/mission.ts';
import { findPath, tryLift } from '../src/engine/movement.ts';
import { PSI_TU, cannotPsi, psiAttack, psiChance, releaseControl, trainPsi } from '../src/engine/psi.ts';
import { PLATFORM_SEATS, roomIn, setPlatforms, setVest, starterKits } from '../src/engine/roster.ts';
import { F, KINDS, O } from '../src/engine/tiles.ts';
import { GOODS, buy, canMake, startJob } from '../src/engine/tech.ts';
import { advance, monthOf, raid, squadFor } from '../src/engine/world.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

function fresh(seed = 5): { campaign: ReturnType<typeof newCampaign>; world: World; rng: Rng } {
  const campaign = newCampaign(seed);
  const world = campaign.world!;
  world.nextRaid = Infinity;
  return { campaign, world, rng: bindRng(campaign) };
}

function unitOf(kind: UnitKind, id: number, x: number, y: number, z = 0, facing: Dir = 2): Unit {
  const stats = { timeUnits: 70, stamina: 80, health: 30, bravery: 50, reactions: 50, accuracy: 60, strength: 30, throwing: 70, psiStrength: 60, psiSkill: 0 };
  const arms = kind === 'operative' ? { gun: 'carbine' as const, clip: 'carbineClip' as const } : kind === 'civilian' ? null : ARMS[kind as 'skitter' | 'warder' | 'drifter'];
  return {
    id, name: kind, rank: '', faction: kind === 'operative' ? 'squad' : 'hostile', kind, x, y, z, facing, kneeling: false, stats,
    tu: 70, energy: 80, health: 30, morale: 100, reserve: 'none', kills: 0, post: null, goal: null, soldierId: null,
    armor: { ...KINDS[kind].armor }, hands: [arms ? makeItem({ nextItem: 1000 + id * 10 }, arms.gun, arms.clip) : null, null], belt: [], pack: [],
    hand: 0, wounds: {}, stun: 0, exp: { shots: 0, hits: 0, throws: 0, reactions: 0, melee: 0, hurt: 0, nerve: 0 }, done: false,
  };
}

function battleOn(map: MapState, ...units: Unit[]): Battle {
  const mission: Mission = {
    seed: 0, codename: 'Test', turn: 1, side: 'squad', map, units, selectedId: units[0]?.id ?? null, objectives: [], walkable: 1,
    outcome: null, stats: { shots: 0, hits: 0 }, lastKnown: {}, waypoints: [], edge: {}, items: [], nextItem: 1, moved: [], alloys: 10, level: 1, kind: 'wreck',
  };
  return openBattle({ version: 5, rng: 99, mission });
}

/** Two flat floors with a gap between them, and an upper level of open air. */
function gap(): MapState {
  const map = emptyMap(12, 6, 3);
  for (let y = 0; y < 6; y++) for (let x = 0; x < 12; x++) if (x < 4 || x > 7) map.floor[idx(map, x, y, 0)] = F.Concrete;
  return map;
}

function squadOf(n: number) {
  const rng = makeRng(77);
  const taken = new Set<string>();
  const kits = starterKits(n);
  return Array.from({ length: n }, (_, id) => {
    const soldier = { ...recruit(rng, id, taken), kit: kits[id]! };
    return { soldier, kit: soldier.kit, vest: 'field' as const };
  });
}

test('escalation: bigger and quicker craft as the months go by, bigger crews, and the ones that fly', () => {
  const { world, rng } = fresh(21);
  const kindsIn = (months: number): Set<string> => {
    world.started = world.time - months * 31 * DAY;
    const seen = new Set<string>();
    for (let n = 0; n < 300; n++) {
      const i = raid(world, rng);
      seen.add(i.kind);
      world.intruders = [];
    }
    return seen;
  };
  const early = kindsIn(0);
  assert.equal(early.has('needle') || early.has('spire'), false, 'not in the first month');
  const late = kindsIn(6);
  assert.ok(late.has('needle') && late.has('spire'), `by the seventh month: ${[...late]}`);
  assert.ok(INTRUDERS.spire.weapon.range > 42, 'the spire outreaches the AMRAAM');
  assert.equal(COMES_FROM.spire, 4);

  const site = { kind: 'barge' as const, cause: 'crash' as const };
  assert.deepEqual(crewAt(site, 1, 0), { warders: 2, skitters: 3, drifters: 0 });
  assert.deepEqual(crewAt(site, 1, 6), { warders: 2, skitters: 5, drifters: 2 });
});

test('errands with a purpose: one that lands to dig leaves an outpost; one that hunts tells them where a base is', () => {
  const { world, rng } = fresh(22);
  world.started = world.time - 3 * 31 * DAY;
  let builder = null;
  for (let n = 0; n < 400 && !builder; n++) {
    const i = raid(world, rng);
    if (i.errand === 'build') builder = i;
    else world.intruders = world.intruders.filter((x) => x !== i);
  }
  assert.ok(builder, 'a builder comes');
  for (let h = 0; h < 80 && world.outposts.length === 0; h++) advance(world, rng, 3600);
  assert.equal(world.outposts.length, 1, 'left alone, it dug an outpost where it landed');

  world.intruders = [];
  const base = here(world);
  const before = base.exposure;
  let hunter = null;
  for (let n = 0; n < 400 && !hunter; n++) {
    const i = raid(world, rng);
    if (i.errand === 'hunt') hunter = i;
    else world.intruders = world.intruders.filter((x) => x !== i);
  }
  assert.ok(hunter && hunter.kind === 'needle');
  for (let h = 0; h < 48 && world.intruders.includes(hunter!); h++) advance(world, rng, 3600);
  assert.ok(base.exposure >= before + 4, 'it went home knowing more');
});

test('flight: a flyer crosses a gap through the air and goes up and down; a walker cannot; what falls comes down', () => {
  const map = gap();
  const walker = unitOf('operative', 1, 1, 2);
  const drifter = unitOf('drifter', 10, 2, 3);
  battleOn(map, walker, drifter);
  assert.equal(canFly(drifter), true);
  assert.equal(canFly(walker), false);
  assert.equal(findPath(map, walker, { x: 10, y: 2, z: 0 }), null, 'no way across on foot');
  const route = findPath(map, drifter, { x: 10, y: 2, z: 0 }, { flying: true });
  assert.ok(route && route.some((s) => s.vertical === 1) && route.some((s) => s.z === 1), 'up, across, down');
  assert.equal(tryLift(map, 2, 3, 0, true), null, 'not without flying');
  assert.ok(tryLift(map, 2, 3, 0, true, { flying: true }));
  assert.equal(tryLift(map, 2, 3, 0, false, { flying: true }), null, 'not down through the ground');
  // a flight suit makes an operative a flyer, once the laboratories know how
  walker.vest = 'flight';
  assert.equal(canFly(walker), true);
  // shot down over the gap, it falls to the floor below
  const battle = battleOn(map, drifter);
  Object.assign(drifter, { x: 5, y: 2, z: 2, health: 0 });
  fall(battle, drifter, null, true);
  assert.equal(drifter.z, 0);
});

test('a flyer makes no footfall in the air: a step there is on no surface, one on a floor on the floor', () => {
  const map = gap();
  const flyer = { ...unitOf('operative', 1, 2, 2, 0), vest: 'flight' as const };
  const battle = battleOn(map, flyer);
  const steps = (events: GameEvent[]) => events.flatMap((e) => (e.type === 'step' ? [e.surface] : []));
  assert.deepEqual(steps(stepUnit(battle, flyer, 2)), ['hard'], 'east onto the concrete');
  assert.deepEqual(steps(stepUnit(battle, flyer, 2, 1)), [null], 'up into the air');
  assert.deepEqual(steps(stepUnit(battle, flyer, 2)), [null], 'out over the gap');
  assert.deepEqual(steps(stepUnit(battle, flyer, 6)), [null], 'back');
  assert.deepEqual(steps(stepUnit(battle, flyer, 6, -1)), ['hard'], 'and down onto the concrete');
  assert.deepEqual([flyer.x, flyer.y, flyer.z], [3, 2, 0]);
});

test('lift pads carry anyone between decks: the spire has a command deck over its bridge', () => {
  const site = generateSite(17, { craft: { kind: 'spire', landed: true } });
  const { map } = site;
  let pad = -1;
  for (let i = 0; i < map.floor.length; i++) if (map.obj[i] === O.LiftPad && i < map.w * map.h) pad = i;
  assert.ok(pad >= 0, 'a pad on the main deck');
  const x = pad % map.w;
  const y = Math.floor(pad / map.w);
  assert.equal(map.obj[idx(map, x, y, 1)], O.LiftPad, 'and one above it');
  assert.ok(tryLift(map, x, y, 0, true));
  assert.ok(site.posts.some((p) => p.z === 1), 'a guard on the command deck');
  const { mission } = missionFor(17, squadOf(4), { warders: 5, skitters: 2 }, { site: { craft: { kind: 'spire', landed: true } } });
  const upstairs = mission.units.find((u) => u.faction === 'hostile' && u.z === 1)!;
  const op = mission.units.find((u) => u.faction === 'squad')!;
  const down = findPath(mission.map, upstairs, { x: op.x + 1, y: op.y - 3, z: 0 });
  assert.ok(down && down.some((s) => s.vertical === -1), 'it comes down to the squad by the lift pad');
  const { world } = fresh();
  assert.equal(setVest(world, world.soldiers[0]!.id, 'flight'), 'The laboratories have to understand how they fly first');
  world.research.done.push('flight');
  assert.match(setVest(world, world.soldiers[0]!.id, 'flight') ?? '', /No flight suit free/);
  here(world).stores.flightSuit = 1;
  assert.equal(setVest(world, world.soldiers[0]!.id, 'flight'), null);
});

test('psionics: a trained mind with a lens breaks a hostile\'s nerve, or takes it over until the turn ends', () => {
  const map = gap();
  const op = unitOf('operative', 1, 1, 2);
  const skitter = unitOf('skitter', 10, 3, 2, 0, 6);
  const battle = battleOn(map, op, skitter);
  assert.equal(cannotPsi(battle, op, skitter, 'panic'), 'No psi lens in hand');
  op.hands[1] = makeItem(battle.game.mission, 'psiLens');
  op.hand = 1;
  assert.equal(cannotPsi(battle, op, skitter, 'panic'), 'Their mind has not been trained');
  op.stats.psiSkill = 80;
  op.stats.psiStrength = 90;
  assert.equal(cannotPsi(battle, op, skitter, 'panic'), null);
  assert.ok(psiChance(op, skitter, 'panic') > psiChance(op, skitter, 'control'));
  const weak = { ...op, stats: { ...op.stats, psiStrength: 20, psiSkill: 10 } };
  assert.ok(psiChance(weak, skitter, 'panic') < psiChance(op, skitter, 'panic'));
  // keep trying until it takes
  const takeOver = (): GameEvent[] => {
    for (let n = 0; n < 40; n++) {
      op.tu = 70;
      const events = psiAttack(battle, op, skitter, 'control');
      if (events.some((e) => e.type === 'psi' && e.success)) return events;
    }
    return [];
  };
  // with another of them still about, the one taken over fights for the squad until the turn ends
  const spare = unitOf('warder', 12, 0, 0);
  battle.game.mission.units.push(spare);
  assert.ok(takeOver().length > 0);
  assert.deepEqual([skitter.charmed, skitter.faction, skitter.tu], [true, 'squad', skitter.stats.timeUnits]);
  assert.equal(op.tu, 70 - PSI_TU.control);
  assert.equal(battle.game.mission.outcome, null);
  battle.game.mission.selectedId = skitter.id;
  assert.equal(releaseControl(battle).length, 1);
  assert.deepEqual([skitter.charmed, skitter.faction], [false, 'hostile']);
  assert.equal(battle.game.mission.selectedId, op.id, 'one handed back is no longer the one selected');
  // the last of them taken over is the last of them: the mission is won there and then, and it is theirs again
  spare.health = 0;
  assert.ok(takeOver().some((e) => e.type === 'ended'));
  assert.equal(battle.game.mission.outcome, 'won');
  assert.deepEqual([skitter.charmed, skitter.faction], [false, 'hostile']);
  const other = unitOf('warder', 11, 4, 2, 0, 6);
  other.charmed = true;
  other.faction = 'squad';
  battle.game.mission.units.push(other);
  assert.equal(releaseControl(battle).length, 1);
  assert.equal(other.faction, 'hostile');
});

test('the psi lab: at the end of a month it tests and trains as many as it has room for', () => {
  const { world, rng } = fresh();
  const [a, b] = world.soldiers;
  a!.psiTraining = true;
  b!.psiTraining = true;
  assert.deepEqual(trainPsi(world, rng), [], 'no psi lab, no training');
  here(world).facilities.push({ id: 980, kind: 'psiLab', x: 4, y: 0, doneAt: 0 });
  const trained = trainPsi(world, rng);
  assert.deepEqual(trained.map((s) => s.id), [a!.id, b!.id]);
  assert.ok(a!.psiKnown && (a!.stats.psiSkill ?? 0) > 0);
  assert.ok((world.soldiers[2]!.stats.psiStrength ?? 0) >= 10, 'everyone has a strength, known or not');
  assert.equal(monthOf(world.time), monthOf(world.started));
});

test('heavy weapon platforms: bought, loaded in four seats, unshaken, and brought home', () => {
  const { world, campaign } = fresh();
  assert.equal(setPlatforms(world, 'cannon', 1), 'No more of them on the shelves: buy one');
  here(world).stores.cannonPlatform = 1;
  here(world).stores.platformShell = 3;
  const seats = roomIn(world).seats;
  const picked = (): number => world.soldiers.filter((s) => s.alive && s.squad).length;
  assert.equal(picked(), seats, 'every seat taken');
  assert.equal(setPlatforms(world, 'cannon', 1), null);
  assert.equal(roomIn(world).seats, seats - PLATFORM_SEATS);
  assert.equal(picked(), seats - PLATFORM_SEATS, 'four of those picked stand down, and only four');
  const heron = world.craft.find((c) => c.kind === 'heron')!;
  assert.equal(squadFor(world, heron).length, seats - PLATFORM_SEATS, 'four fewer operatives go');

  const site = { id: world.nextId++, kind: 'dart' as const, cause: 'crash' as const, lon: 8, lat: 46, region: 'weu', expires: world.time + DAY, seed: 13, intruderId: null, known: true };
  world.sites.push(site);
  heron.status = 'onStation';
  heron.target = { kind: 'site', id: site.id };
  const mission = beginAssault(campaign, heron.id) as Mission;
  const platform = mission.units.find((u) => u.kind === 'platform')!;
  assert.ok(platform && platform.faction === 'squad');
  assert.equal(platform.hands[0]?.clip?.rounds, 30);
  assert.equal(platform.belt.length, 1, 'a spare box of shells');
  assert.deepEqual([here(world).stores.cannonPlatform, here(world).stores.platformShell], [0, 1]);
  const battle = openBattle({ version: 5, rng: 4, mission });
  assert.ok(toggleKneel(battle, platform).some((e) => e.type === 'denied'));
  platform.morale = 0;
  for (const u of mission.units) if (u.faction === 'hostile') u.health = 0;
  mission.outcome = 'won';
  endAssault(campaign);
  assert.equal(here(world).stores.cannonPlatform, 1, 'it came home');
});

/** A fighter of the given kind, armed as asked, already in a fight with an intruder of the given kind. */
function inFight(kind: IntruderKind, craftKind: 'kestrel' | 'merlin', arms: AirWeaponId[]): { world: World; rng: Rng; craft: Craft; intruder: Intruder; fight: Dogfight } {
  const { world, rng } = fresh(9);
  const craft = world.craft.find((c) => c.kind === 'kestrel')!;
  Object.assign(craft, { kind: craftKind, hull: CRAFT[craftKind].hull, fuel: CRAFT[craftKind].fuel, weapons: [...arms], ammo: arms.map((w) => AIR_WEAPONS[w].rounds), status: 'out' });
  const intruder: Intruder = {
    id: world.nextId++, kind, errand: 'survey', state: 'flying', lon: 20, lat: 50, route: [{ lon: 40, lat: 50 }], until: 0,
    hull: INTRUDERS[kind].hull, region: 'eeu', detected: true, everSeen: true, hasLanded: false,
  };
  world.intruders.push(intruder);
  const fight: Dogfight = {
    intruderId: intruder.id, craft: [{ id: craft.id, cooldown: arms.map(() => 1), holdFire: arms.map(() => false) }],
    distance: 60, stance: 'standard', clock: 0, ranAt: null, intruderCooldown: 2, log: [], result: null, minimised: false,
  };
  world.dogfights.push(fight);
  return { world, rng, craft, intruder, fight };
}

test('in the air, later on: the Merlin outruns a needle, and the beam cannon outreaches a spire', () => {
  // a Kestrel cannot catch a needle; a Merlin can, and closes faster than a running one pulls away
  assert.ok(CRAFT.kestrel.speed < INTRUDERS.needle.speed && CRAFT.merlin.speed > INTRUDERS.needle.speed);
  assert.ok(CRAFT.merlin.closing > INTRUDERS.needle.flee);
  let s = inFight('needle', 'merlin', ['cannon', 'cannon']);
  s.intruder.hull = 10_000;
  s.fight.ranAt = 0;
  s.fight.clock = 20;
  s.fight.distance = 11;
  const shots = stepDogfight(s.world, s.rng, 60).filter((e) => e.type === 'shot' && e.by === 'craft');
  assert.ok(s.fight.distance <= AIR_WEAPONS.cannon.range, `the gap held inside the cannon's reach: ${s.fight.distance}`);
  assert.ok(shots.length > 40, 'and the cannon kept firing');

  // the beam cannon: researched, made, never bought
  assert.ok(AIR_WEAPONS.beamCannon.range > INTRUDERS.spire.weapon.range);
  assert.equal(GOODS.beamCannon, undefined);
  assert.equal(buy(s.world, 'beamCannon'), 'Nobody sells that');
  assert.equal(canMake(s.world, 'beamCannon'), 'Not known how to make that yet');
  s.world.research.done.push('beam', 'alloy', 'core', 'beamCannon');
  here(s.world).stores.alloys = 10;
  s.world.funds = 1000;
  assert.equal(startJob(s.world, 'beamCannon', 1, 1), null);

  // cautious, with beam cannons: it stands off out of the spire's reach and wears it down
  s = inFight('spire', 'kestrel', ['beamCannon', 'beamCannon']);
  s.fight.stance = 'cautious';
  assert.ok(wantedGap(s.world, s.fight) > INTRUDERS.spire.weapon.range);
  const events = stepDogfight(s.world, s.rng, 60);
  assert.equal(events.filter((e) => e.type === 'shot' && e.by === 'intruder').length, 0, 'the spire never got a shot in');
  assert.ok(events.some((e) => e.type === 'shot' && e.by === 'craft' && e.weapon === 'Beam'));
  assert.ok(s.intruder.hull < INTRUDERS.spire.hull);
  assert.equal(s.craft.hull, CRAFT.kestrel.hull);

  // home again, it is charged from the base: no rounds come off the shelves
  s.world.dogfights = [];
  Object.assign(s.craft, { status: 'returning', target: null, ammo: [0, 3], lon: here(s.world).lon, lat: here(s.world).lat });
  const stores = { ...here(s.world).stores };
  advance(s.world, s.rng, 60);
  assert.equal(s.craft.status, 'rearming');
  for (let n = 0; n < 4; n++) advance(s.world, s.rng, 600);
  assert.deepEqual(s.craft.ammo, [10, 10]);
  assert.deepEqual(here(s.world).stores, stores);
});
