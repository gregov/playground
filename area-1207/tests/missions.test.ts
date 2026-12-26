/* The new kinds of mission: ground by place and hour, landed and crashed craft, terror and the people of
 * a town, their outposts underground, and raids on the unit's own base. */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Dir, Intruder, MapState, Mission, Unit, UnitKind, World } from '../src/state/types.ts';
import { type Rng, bindRng, makeRng } from '../src/state/rng.ts';
import { type Battle, checkOutcome, look, openBattle } from '../src/engine/actions.ts';
import { civilianTurn, foesInSight } from '../src/engine/ai.ts';
import { fall, startOfTurn } from '../src/engine/body.ts';
import { beginAssault, beginDefence, endAssault, newCampaign } from '../src/engine/campaign.ts';
import { terrainAt } from '../src/engine/earth.ts';
import { distanceKm } from '../src/engine/geo.ts';
import { INTRUDERS } from '../src/engine/fleet.ts';
import { emptyMap, idx } from '../src/engine/grid.ts';
import { ARMS, makeItem } from '../src/engine/items.ts';
import { canSeeUnit, updateSight, makeSight } from '../src/engine/los.ts';
import { TERRAINS, baseSite, generateSite, light, outpostSite } from '../src/engine/mapgen.ts';
import { missionFor, onLandingZone, recovery, recruit, summarize } from '../src/engine/mission.ts';
import { starterKits } from '../src/engine/roster.ts';
import { F, KINDS, O, areFoes } from '../src/engine/tiles.ts';
import { EXPOSED, type WorldEvent, advance, dispatch, raid } from '../src/engine/world.ts';
import { here } from '../src/engine/here.ts';

const HOUR = 3_600_000;

function field(w = 24, h = 24): MapState {
  const map = emptyMap(w, h, 2);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) map.floor[idx(map, x, y, 0)] = F.Grass;
  return map;
}

function unitOf(kind: UnitKind, id: number, x: number, y: number, facing: Dir = 2): Unit {
  const stats = { timeUnits: 60, stamina: 60, health: 30, bravery: 50, reactions: 50, accuracy: 60, strength: 30, throwing: 70 };
  const armed = kind === 'operative' || kind === 'skitter' || kind === 'warder';
  const arms = kind === 'operative' ? { gun: 'carbine' as const, clip: 'carbineClip' as const } : armed ? ARMS[kind as 'skitter' | 'warder'] : null;
  const gun = arms ? makeItem({ nextItem: 1000 + id * 10 }, arms.gun, arms.clip) : null;
  return {
    id, name: kind, rank: '', faction: kind === 'operative' ? 'squad' : kind === 'civilian' ? 'civilian' : 'hostile', kind,
    x, y, z: 0, facing, kneeling: false, stats, tu: 60, energy: 60, health: 30, morale: 100,
    reserve: 'none', kills: 0, post: null, goal: null, soldierId: null,
    armor: { ...KINDS[kind].armor }, hands: [gun, null], belt: [], pack: [], hand: 0, wounds: {}, stun: 0,
    exp: { shots: 0, hits: 0, throws: 0, reactions: 0, melee: 0, hurt: 0, nerve: 0 }, done: false,
  };
}

function battleOn(map: MapState, ...units: Unit[]): Battle {
  const mission: Mission = {
    seed: 0, codename: 'Test', turn: 1, side: 'squad', map, units, selectedId: units[0]?.id ?? null, objectives: [], walkable: 1,
    outcome: null, stats: { shots: 0, hits: 0 }, lastKnown: {}, waypoints: [], edge: {}, items: [], nextItem: 1, moved: [], alloys: 10, level: 1, kind: 'terror',
  };
  return openBattle({ version: 5, rng: 4242, mission });
}

function squadOf(n: number) {
  const rng = makeRng(31);
  const taken = new Set<string>();
  const kits = starterKits(n);
  return Array.from({ length: n }, (_, id) => {
    const soldier = { ...recruit(rng, id, taken), kit: kits[id]! };
    return { soldier, kit: soldier.kit, vest: 'field' as const };
  });
}

const count = (map: MapState, test: (i: number) => boolean): number => {
  let n = 0;
  for (let i = 0; i < map.floor.length; i++) if (test(i)) n++;
  return n;
};

function fresh(seed = 5): { world: World; rng: Rng; campaign: ReturnType<typeof newCampaign> } {
  const campaign = newCampaign(seed);
  const world = campaign.world!;
  world.nextRaid = Infinity;
  return { campaign, world, rng: bindRng(campaign) };
}

function runUntil(world: World, rng: Rng, type: WorldEvent['type'], hours: number): WorldEvent | undefined {
  for (let n = 0; n < hours * 12; n++) {
    const found = advance(world, rng, 300).find((e) => e.type === type);
    if (found) return found;
  }
  return undefined;
}

test('the ground is what the globe shows: towns by cities, mountains, desert, jungle, snow, forest and farmland', () => {
  assert.equal(terrainAt({ lon: -0.1, lat: 51.5 }), 'town', 'London');
  assert.equal(terrainAt({ lon: 10, lat: 46.5 }), 'mountains', 'the Alps');
  assert.equal(terrainAt({ lon: 12, lat: 24 }), 'desert', 'the Sahara');
  assert.equal(terrainAt({ lon: -62, lat: -4 }), 'jungle', 'the Amazon');
  assert.equal(terrainAt({ lon: 100, lat: 66 }), 'snow', 'Siberia');
  assert.equal(terrainAt({ lon: -93, lat: 42 }), 'farmland', 'the plains');
  assert.equal(terrainAt({ lon: 30, lat: 55 }), 'forest', 'north of the steppe');
});

test('every terrain builds a site the squad can walk round, on its own ground', () => {
  const main: Record<string, number> = { farmland: F.Grass, forest: F.Grass, jungle: F.Leaves, desert: F.Sand, snow: F.Snow, mountains: F.Scree, town: F.Road };
  for (const terrain of TERRAINS) {
    for (const seed of [3, 77, 1207]) {
      const site = generateSite(seed, { terrain, craft: { kind: 'barge', landed: terrain === 'town' } });
      assert.ok(site.spawns.length >= 12, `${terrain}: room for the squad`);
      assert.ok(count(site.map, (i) => site.map.floor[i] === main[terrain]) > 40, `${terrain}: its ground`);
      assert.ok(count(site.map, (i) => site.map.floor[i] === F.Hull) > 50, `${terrain}: a barge is bigger than a dart`);
      assert.ok(site.posts.length >= 5, `${terrain}: posts for a barge's crew`);
    }
  }
  const town = generateSite(9, { terrain: 'town' });
  assert.ok(town.civilians.length >= 8, 'people about');
  assert.ok(count(town.map, (i) => town.map.obj[i] === O.Lamp) >= 6, 'street lamps');
});

test('a craft that landed is whole; one that crashed has burnt the ground, and may have lost its power source', () => {
  for (const seed of [5, 6, 7, 8]) {
    const landed = generateSite(seed, { craft: { kind: 'dart', landed: true } });
    assert.equal(count(landed.map, (i) => landed.map.floor[i] === F.Scorch), 0);
    assert.equal(landed.core, true);
    const crashed = generateSite(seed, { craft: { kind: 'dart', landed: false } });
    assert.ok(count(crashed.map, (i) => crashed.map.floor[i] === F.Scorch) > 5);
  }
  const cores = Array.from({ length: 40 }, (_, n) => generateSite(100 + n, { craft: { kind: 'dart', landed: false } }).core);
  assert.ok(cores.some((c) => !c) && cores.some((c) => c), 'sometimes lost, usually not');
  // a crew that came down with its craft is hurt; one that landed is not
  const crew = { warders: 2, skitters: 2 };
  const hurt = missionFor(11, squadOf(4), crew, { site: { craft: { kind: 'dart', landed: false } } }).mission;
  const whole = missionFor(11, squadOf(4), crew, { site: { craft: { kind: 'dart', landed: true } } }).mission;
  const total = (m: Mission): number => m.units.filter((u) => u.faction === 'hostile').reduce((sum, u) => sum + u.health, 0);
  assert.ok(total(hurt) < total(whole));
  const lostCore = missionFor(101, squadOf(4), crew, { site: { craft: { kind: 'dart', landed: false } } }).mission;
  assert.equal(lostCore.objectives.some((o) => o.id === 'core'), generateSite(101, { craft: { kind: 'dart', landed: false } }).core);
});

test('at night the squad sees far only what is lit; the hostiles see in the dark', () => {
  const map = field();
  light(map, true);
  const op = unitOf('operative', 1, 2, 10, 2);
  const near = unitOf('skitter', 2, 7, 10, 6);
  const far = unitOf('skitter', 3, 13, 10, 6);
  battleOn(map, op, near, far);
  assert.equal(canSeeUnit(map, op, near), true, 'close enough to make out');
  assert.equal(canSeeUnit(map, op, far), false, 'too far, in the dark');
  assert.equal(canSeeUnit(map, far, op), true, 'they see in the dark');
  // a lamp by the far one lights it
  map.obj[idx(map, 13, 12, 0)] = O.Lamp;
  light(map, true);
  assert.equal(canSeeUnit(map, op, far), true);
  // and so does a fire
  map.obj[idx(map, 13, 12, 0)] = O.None;
  light(map, true);
  map.fire[idx(map, 14, 10, 0)] = 3;
  assert.equal(canSeeUnit(map, op, far), true);
  delete map.fire[idx(map, 14, 10, 0)];
  // by day there is no such limit
  light(map, false);
  assert.equal(canSeeUnit(map, op, far), true);
  // the squad's view of the ground at night: dark cells past the short range are not seen
  light(map, true);
  const mission = battleOn(map, op).game.mission;
  const sight = makeSight(map);
  updateSight(mission, sight);
  assert.equal(sight.visible[idx(map, 6, 10, 0)]! & 1, 1);
  assert.equal(sight.visible[idx(map, 15, 10, 0)]! & 1, 0);
});

test('civilians: the hostiles go for them, the squad does not, and they run from what they see', () => {
  assert.equal(areFoes('squad', 'hostile'), true);
  assert.equal(areFoes('hostile', 'civilian'), true);
  assert.equal(areFoes('squad', 'civilian'), false);
  assert.equal(areFoes('civilian', 'hostile'), false, 'they do not fight back');
  const map = field();
  const op = unitOf('operative', 1, 2, 2, 2);
  const person = unitOf('civilian', 100, 10, 10, 2);
  const skitter = unitOf('skitter', 10, 14, 10, 6);
  const battle = battleOn(map, op, person, skitter);
  assert.deepEqual(foesInSight(battle, 'hostile').map((u) => u.id), [100]);
  assert.equal(foesInSight(battle, 'squad').some((u) => u.faction === 'civilian'), false);
  const before = Math.abs(person.x - skitter.x) + Math.abs(person.y - skitter.y);
  for (const _beat of civilianTurn(battle)) void _beat;
  assert.ok(Math.abs(person.x - skitter.x) + Math.abs(person.y - skitter.y) > before, 'they ran');

  // a terror mission: the people of the town, and what is asked of the squad
  const terror = missionFor(21, squadOf(6), { warders: 2, skitters: 6 }, { kind: 'terror', site: { terrain: 'town', craft: { kind: 'barge', landed: true } } }).mission;
  assert.ok(terror.units.filter((u) => u.faction === 'civilian').length >= 8);
  assert.deepEqual(terror.objectives.map((o) => o.id), ['clear', 'civilians']);
  const cells = new Set(terror.units.map((u) => `${u.x},${u.y},${u.z}`));
  assert.equal(cells.size, terror.units.length, 'nobody standing on anybody');
});

test('their outpost: rooms underground, a lift down, a control room at the far end', () => {
  for (const seed of [1, 2, 3]) {
    const site = outpostSite(seed);
    assert.ok(site.spawns.length >= 12);
    assert.ok(site.spawns.every((c) => site.map.floor[idx(site.map, c.x, c.y, 0)] === F.Lift));
    assert.equal(count(site.map, (i) => site.map.obj[i] === O.Core), 1);
    assert.ok(site.posts.length >= 6);
  }
  const { mission } = missionFor(4, squadOf(8), { warders: 4, skitters: 6 }, { kind: 'outpost' });
  assert.deepEqual(mission.objectives.map((o) => o.id), ['clear', 'core']);
  const op = mission.units.find((u) => u.faction === 'squad')!;
  assert.equal(onLandingZone(mission, op), true, 'the lift is the way out');
});

test('the hold goes down on the landing zone a kind to a cell, where nobody stands and nobody hides it', () => {
  const hold = ['carbineClip', 'carbineClip', 'grenade', 'grenade', 'smoke', 'medkit', 'heavyAP', 'sidearmClip'] as const;
  for (const kind of ['wreck', 'terror', 'outpost'] as const) {
    for (const size of [4, 8, 12]) {
      for (const seed of [3, 17, 401]) {
        const { mission } = missionFor(seed, squadOf(size), { warders: 1, skitters: 2 }, { kind, hold, platforms: [{ kind: 'cannon', clips: 1 }] });
        const { map } = mission;
        const squad = mission.units.filter((u) => u.faction === 'squad');
        const at = (x: number, y: number): boolean => squad.some((u) => u.x === x && u.y === y && u.z === 0);
        assert.equal(mission.items.length, hold.length);
        openBattle({ version: 5, rng: 4242, mission });
        for (const g of mission.items) {
          const where = `${kind}, ${size} operatives, seed ${seed}: ${g.item.kind} at ${g.x},${g.y}`;
          assert.ok(onLandingZone(mission, g), `${where} is on the way out`);
          assert.ok((map.explored[idx(map, g.x, g.y, g.z)]! & 1) !== 0, `${where} is known: the squad came down there`);
          assert.equal(map.obj[idx(map, g.x, g.y, g.z)], O.None, where);
          assert.ok(!at(g.x, g.y), `${where} is under someone's feet`);
          // the camera looks from the south-east: whoever stands just south or east of it would be drawn over it
          if (kind !== 'outpost' || size < 12) assert.ok(!at(g.x + 1, g.y + 1) && !at(g.x + 1, g.y) && !at(g.x, g.y + 1), `${where} is hidden`);
        }
        // each kind lies together, and on a landing mat no two kinds share a cell
        const cellOf = new Map(mission.items.map((g) => [g.item.kind, `${g.x},${g.y}`]));
        for (const g of mission.items) assert.equal(`${g.x},${g.y}`, cellOf.get(g.item.kind));
        if (kind !== 'outpost') assert.equal(new Set(cellOf.values()).size, cellOf.size);
      }
    }
  }
});

test('the base under attack is its own plan: the squad by the lift, the raiders in the hangars, hunting', () => {
  const { world } = fresh();
  const site = baseSite(here(world).facilities, 3);
  const lift = here(world).facilities.find((f) => f.kind === 'lift')!;
  assert.ok(site.spawns.length >= 8);
  assert.ok(site.spawns.slice(0, 9).every((c) => Math.floor(c.x / 5) === lift.x && Math.floor(c.y / 5) === lift.y));
  const hangars = here(world).facilities.filter((f) => f.kind === 'hangar');
  assert.ok(site.posts.every((p) => hangars.some((h) => p.x >= h.x * 5 && p.x < h.x * 5 + 10 && p.y >= h.y * 5 && p.y < h.y * 5 + 10)));
  // empty cells of the plan are rock
  assert.ok(count(site.map, (i) => i < 900 && site.map.floor[i] === F.None) > 100);
  const { mission } = missionFor(3, squadOf(8), { warders: 2, skitters: 4 }, { kind: 'defence', facilities: here(world).facilities });
  assert.equal(Object.keys(mission.lastKnown).length, 8, 'they know where everyone is');
  assert.ok(mission.units.filter((u) => u.faction === 'hostile').every((u) => u.post === null));
});

test('terror: a barge lands by a city, always reported; left alone, it costs the region dear', () => {
  const { world, rng } = fresh(8);
  world.time += 20 * 24 * HOUR;
  let intruder: Intruder | undefined;
  for (let n = 0; n < 200 && !intruder; n++) {
    const i = raid(world, rng);
    if (i.errand === 'terror') intruder = i;
    else world.intruders = world.intruders.filter((x) => x !== i);
  }
  assert.ok(intruder, 'a terror raid comes, sooner or later');
  assert.equal(intruder!.kind, 'barge');
  const event = runUntil(world, rng, 'terror', 12);
  assert.ok(event && event.type === 'terror');
  const site = world.sites.find((s) => s.cause === 'terror')!;
  assert.equal(site.known, true, 'unseen or not, a town under attack is news');
  assert.equal(terrainAt(site), 'town');
  const region = world.regions.find((r) => r.id === intruder!.region)!;
  const hold = region.infiltration;
  runUntil(world, rng, 'left', 24);
  assert.equal(region.infiltration, hold + 3);
  assert.equal(world.sites.includes(site), false);
});

test('their outposts dig in where their hold is strong; a patrol overhead finds one, and the squad can clear it', () => {
  const { world, rng, campaign } = fresh(12);
  const region = world.regions.find((r) => r.id === 'weu')!;
  region.infiltration = 6;
  // the month ends: they dig in (the chance is high, so try a few months)
  for (let n = 0; n < 6 && world.outposts.length === 0; n++) runUntil(world, rng, 'month', 24 * 32);
  const outpost = world.outposts.find((o) => o.region === 'weu');
  assert.ok(outpost, 'an outpost');
  assert.equal(outpost!.found, false);
  // a fighter sent to patrol over it
  const kestrel = world.craft[0]!;
  assert.equal(dispatch(world, kestrel.id, { kind: 'point', lon: outpost!.lon, lat: outpost!.lat }), null);
  const found = runUntil(world, rng, 'outpostFound', 12);
  assert.ok(found && found.type === 'outpostFound');
  const site = world.sites.find((s) => s.cause === 'outpost')!;
  assert.equal(site.expires, Infinity);
  // the transport goes, the squad goes down, and wins
  for (const c of world.craft) if (c.kind === 'heron') {
    c.status = 'onStation';
    c.target = { kind: 'site', id: site.id };
  }
  const mission = beginAssault(campaign, world.craft.find((c) => c.kind === 'heron')!.id);
  assert.ok(typeof mission !== 'string');
  assert.equal(mission.kind, 'outpost');
  for (const u of mission.units) if (u.faction === 'hostile') u.health = 0;
  mission.outcome = 'won';
  mission.objectives.find((o) => o.id === 'core')!.done = true;
  const hold = region.infiltration;
  const report = endAssault(campaign)!;
  assert.equal(report.mission, 'outpost');
  assert.deepEqual([world.outposts.length, world.sites.includes(site)], [0, false]);
  assert.equal(region.infiltration, Math.max(0, hold - 4));
  assert.ok(report.lines.some((l) => l.label === 'Outpost destroyed'));
});

test('they come for the base: the missiles fire first, and if it gets through, everyone at home fights for it', () => {
  const { world, rng, campaign } = fresh(14);
  world.time += 40 * 24 * HOUR;
  here(world).exposure = EXPOSED;
  const raider = raid(world, rng);
  assert.equal(raider.errand, 'raid');
  assert.equal(here(world).exposure, 0);
  // one missile defence room: it fires, but one room will not stop a barge as a rule
  here(world).facilities.push({ id: 950, kind: 'defence', x: 5, y: 5, doneAt: 0 });
  raider.hull = INTRUDERS.barge.hull * 3; // and this one will not come down
  const fired = runUntil(world, rng, 'defenceFired', 12);
  assert.ok(fired && fired.type === 'defenceFired' && fired.shots === 2 && !fired.destroyed);
  const attack = runUntil(world, rng, 'baseAttack', 12);
  assert.ok(attack);
  assert.equal(world.raidId, raider.id);
  const time = world.time;
  assert.deepEqual(advance(world, rng, 3600), [], 'nothing moves until it is dealt with');
  assert.equal(world.time, time);

  const mission = beginDefence(campaign);
  assert.ok(typeof mission !== 'string');
  assert.equal(mission.kind, 'defence');
  assert.equal(mission.units.filter((u) => u.faction === 'squad').length, world.soldiers.filter((s) => s.alive).length);
  for (const u of mission.units) if (u.faction === 'hostile') u.health = 0;
  mission.outcome = 'won';
  const report = endAssault(campaign)!;
  assert.equal(report.mission, 'defence');
  assert.equal(report.transportLost, false);
  assert.deepEqual([world.raidId, world.outcome, world.intruders.includes(raider)], [null, null, false]);
});

test('a base that falls is the end of the campaign', () => {
  const { world, rng, campaign } = fresh(15);
  world.time += 40 * 24 * HOUR;
  here(world).exposure = EXPOSED;
  raid(world, rng);
  runUntil(world, rng, 'baseAttack', 12);
  const mission = beginDefence(campaign) as Mission;
  for (const u of mission.units) if (u.faction === 'squad') u.health = 0;
  mission.outcome = 'lost';
  endAssault(campaign);
  assert.equal(world.outcome, 'lost');
  assert.match(world.log.at(-1)!.text, /has fallen/);
});

test('missile defence enough to bring a raider down', () => {
  const { world, rng } = fresh(16);
  world.time += 40 * 24 * HOUR;
  here(world).exposure = EXPOSED;
  for (let n = 0; n < 4; n++) here(world).facilities.push({ id: 960 + n, kind: 'defence', x: n, y: 5, doneAt: 0 });
  raid(world, rng);
  const fired = runUntil(world, rng, 'defenceFired', 12);
  assert.ok(fired && fired.type === 'defenceFired' && fired.destroyed);
  assert.equal(world.raidId, null);
  assert.ok(fired.shots <= 8 && fired.hits <= fired.shots, 'what was not needed was held');
  // brought down over land, close to the base: it leaves a wreck like any other
  const wreck = world.sites.find((s) => s.id === fired.siteId);
  assert.ok(wreck, 'a wreck');
  assert.deepEqual([wreck.cause, wreck.kind, wreck.known], ['crash', 'barge', true]);
  assert.ok(distanceKm(wreck, here(world)) < 260);
});

test('an order to find something keeps where it was found; with the last of them down and the power source not found, the mission goes on until it is', () => {
  // a crashed dart that kept its power source
  const seed = Array.from({ length: 40 }, (_, n) => 100 + n).find((n) => generateSite(n, { craft: { kind: 'dart', landed: false } }).core)!;
  const { mission } = missionFor(seed, squadOf(4), { warders: 1, skitters: 1 }, { site: { craft: { kind: 'dart', landed: false } } });
  const battle = openBattle({ version: 5, rng: 7, mission });
  const { map } = mission;
  // the whole site seen: the craft and its power source are found, and where
  map.explored.fill(7);
  look(battle);
  const locate = mission.objectives.find((o) => o.id === 'locate')!;
  const core = mission.objectives.find((o) => o.id === 'core')!;
  assert.ok(locate.done && locate.at, 'the craft found, and where');
  assert.ok(([F.Hull, F.HullRoof] as number[]).includes(map.floor[idx(map, locate.at.x, locate.at.y, locate.at.z)]!), 'on its deck or roof');
  assert.ok(core.done && core.at);
  assert.equal(map.obj[idx(map, core.at.x, core.at.y, core.at.z)], O.Core, 'the power source where it was found');

  // another time, the last of them falls before anyone has seen it: the fight is over, the mission is not
  const again = missionFor(seed, squadOf(4), { warders: 1, skitters: 1 }, { site: { craft: { kind: 'dart', landed: false } } }).mission;
  const battle2 = openBattle({ version: 5, rng: 7, mission: again });
  assert.equal(again.objectives.find((o) => o.id === 'core')!.done, false, 'not seen from the landing zone');
  const [first, ...rest] = again.units.filter((u) => u.faction === 'hostile');
  for (const u of rest) u.health = 0;
  // the last one knocked out, as a blow would: it falls, and the fight is over
  first!.stun = first!.health;
  const events = fall(battle2, first!, null, false).filter((e) => e.type === 'cleared' || e.type === 'ended');
  assert.equal(again.outcome, null, 'not over yet');
  assert.equal(again.cleared, true);
  assert.deepEqual(events.map((e) => e.type), ['cleared']);
  assert.deepEqual(checkOutcome(battle2), [], 'said once');
  // their turns go by with nobody to fight, and the one knocked out stays down
  for (let turn = 0; turn < 6; turn++) startOfTurn(battle2, 'hostile');
  assert.ok(first!.stun >= first!.health, 'held while the site is searched');
  // the power source seen: the mission is won, and it comes home, counted once
  again.map.explored.fill(7);
  const found = look(battle2);
  assert.ok(found.some((e) => e.type === 'objective' && e.id === 'core'));
  assert.ok(found.some((e) => e.type === 'ended' && e.outcome === 'won'), 'and that ends it');
  assert.equal(again.outcome, 'won');
  assert.equal(recovery(again).cores, 1);
  assert.equal(recovery(again).live.skitter + recovery(again).live.warder, first!.health > 0 ? 1 : 0, 'the one knocked out taken alive');
  const lines = summarize(again).lines.filter((l) => l.label === 'Power source recovered');
  assert.deepEqual(lines.map((l) => [l.count, l.points]), [[1, 50]]);
});

