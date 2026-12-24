/* An outpost hidden in a town: the shop front and the hatch behind it, the patrols that give it away, the alarm, the
 * townspeople and the smoke that moves them, what the mission asks and what it is worth. */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Dir, MapState, Mission, Unit, UnitKind } from '../src/state/types.ts';
import { bindRng, makeRng } from '../src/state/rng.ts';
import { type Battle, look, openBattle, raiseAlarm } from '../src/engine/actions.ts';
import { civilianTurn, endTurn, foesInSight, hostileTurn } from '../src/engine/ai.ts';
import { beginAssault, newCampaign } from '../src/engine/campaign.ts';
import { here } from '../src/engine/here.ts';
import { aimAt, shoot } from '../src/engine/combat.ts';
import { devMission } from '../src/engine/dev.ts';
import { REGIONS, terrainAt } from '../src/engine/earth.ts';
import { emptyMap, idx } from '../src/engine/grid.ts';
import { ARMS, makeItem } from '../src/engine/items.ts';
import { infiltrationSite } from '../src/engine/mapgen.ts';
import { INFILTRATORS, missionFor, objectiveMet, recruit, summarize } from '../src/engine/mission.ts';
import { starterKits } from '../src/engine/roster.ts';
import { F, KINDS, O, W } from '../src/engine/tiles.ts';

const drain = (script: Iterable<unknown>): void => {
  for (const _beat of script) void _beat;
};

function squad(n: number, investigators = 0) {
  const rng = makeRng(31);
  const taken = new Set<string>();
  const kits = starterKits(n);
  return Array.from({ length: n }, (_, id) => {
    const soldier = { ...recruit(rng, id, taken, 1, id >= n - investigators), kit: kits[id]! };
    return { soldier, kit: soldier.kit, vest: 'field' as const };
  });
}

function hidden(seed = 3): Battle {
  return openBattle(devMission(seed, { kind: 'infiltration', craft: 'barge', landed: true, night: true, months: 0 }));
}

test('an outpost hidden in a town: a row of shops, one of them a front with a hatch in its back wall', () => {
  for (const seed of [1, 2, 3, 1207]) {
    const site = infiltrationSite(seed);
    const { map } = site;
    assert.equal(map.night, true, 'always at night');
    // one hatch, in the north wall of a shop, between its stone floor and their deck
    const hatches: number[] = [];
    for (let i = 0; i < map.floor.length; i++) if (map.wallN[i] === W.HullDoor) hatches.push(i);
    const outside = hatches.filter((i) => map.floor[i] === F.Stone);
    assert.equal(outside.length, 1, 'one way in from the street side');
    assert.equal(map.floor[outside[0]! - map.w], F.Hull);
    // the outpost's outside walls are a building's, not theirs
    for (let x = 1; x <= 28; x++) assert.notEqual(map.wallN[idx(map, x, 1, 0)], W.Hull);
    let cores = 0;
    for (let i = 0; i < map.floor.length; i++) if (map.obj[i] === O.Core) cores++;
    assert.equal(cores, 1);
    // their patrols set out from inside the shop; the squad waits on a mat with no lights on it
    assert.equal(site.patrols.length, 2);
    for (const c of site.patrols) assert.equal(map.floor[idx(map, c.x, c.y, 0)], F.Stone);
    for (const c of site.spawns) assert.equal(map.floor[idx(map, c.x, c.y, 0)], F.Pad);
    for (let i = 0; i < map.floor.length; i++) assert.notEqual(map.obj[i], O.Beacon);
    assert.ok(site.posts.length >= 4 && site.civilians.length >= 8);
  }
});

test('two go in, investigators first, low and holding their fire; the rest stay in the transport', () => {
  const { mission } = missionFor(5, squad(6, 2), { warders: 3, skitters: 2 }, { kind: 'infiltration' });
  const ours = mission.units.filter((u) => u.faction === 'squad');
  assert.equal(ours.length, INFILTRATORS);
  assert.ok(ours.every((u) => u.investigator && u.kneeling && u.holdFire));
  assert.deepEqual(mission.objectives.map((o) => o.id), ['ingress', 'quiet', 'clear', 'core', 'unharmed']);
  const patrols = mission.units.filter((u) => u.kind === 'skitter');
  assert.equal(patrols.length, 2);
  assert.ok(patrols.every((u) => u.post && u.post.x === u.x && u.post.y === u.y), 'each patrol has a home to come back to');
  assert.ok(mission.units.filter((u) => u.faction === 'civilian').length >= 8);
});

test('their patrols walk out of the shop onto the street, and come back the same way', () => {
  const battle = hidden(3);
  const { mission } = battle.game;
  const patrol = mission.units.find((u) => u.kind === 'skitter')!;
  const home = { ...patrol.post! };
  let out = false;
  let back = false;
  for (let turn = 0; turn < 14 && !back; turn++) {
    for (const _beat of endTurn(battle)) {
      if (patrol.y >= 17) out = true;
      else if (out && Math.max(Math.abs(patrol.x - home.x), Math.abs(patrol.y - home.y)) <= 1) back = true;
    }
  }
  assert.equal(mission.alarm, undefined, 'nobody saw the squad');
  assert.ok(out, 'out on the street');
  assert.ok(back, 'and home again');
});

test('until the alarm they leave the townspeople be; then they all come hunting', () => {
  const battle = hidden(3);
  const { mission } = battle.game;
  const patrol = mission.units.find((u) => u.kind === 'skitter')!;
  // a townsperson right in front of a patrol
  const person = mission.units.find((u) => u.faction === 'civilian')!;
  Object.assign(person, { x: patrol.x, y: patrol.y + 2, z: 0 });
  patrol.facing = 4;
  assert.equal(foesInSight(battle, 'hostile').some((u) => u.faction === 'civilian'), false);
  const events = raiseAlarm(battle);
  assert.deepEqual(events, [{ type: 'alarm' }]);
  assert.equal(mission.alarm, true);
  assert.ok(mission.units.filter((u) => u.faction === 'hostile').every((u) => u.post === null), 'nobody keeps to a post');
  for (const u of mission.units.filter((u) => u.faction === 'squad')) assert.ok(mission.lastKnown[u.id], 'they know where the squad is');
  assert.ok(foesInSight(battle, 'hostile').some((u) => u.id === person.id));
  assert.deepEqual(raiseAlarm(battle), [], 'once only');
});

test('a shot fired raises the alarm; on any other mission there is none', () => {
  const battle = hidden(3);
  const { mission } = battle.game;
  const shooter = mission.units.find((u) => u.faction === 'squad')!;
  drain(shoot(battle, shooter, { x: shooter.x + 0.5, y: shooter.y - 5, z: 0.5 }, 'snap'));
  assert.equal(mission.alarm, true);

  const terror = openBattle(devMission(3, { kind: 'terror', craft: 'barge', landed: true, night: false, months: 0 }));
  assert.deepEqual(raiseAlarm(terror), []);
  assert.equal(terror.game.mission.alarm, undefined);
});

test('being seen by one of them raises the alarm', () => {
  const battle = hidden(3);
  const { mission } = battle.game;
  const patrol = mission.units.find((u) => u.kind === 'skitter')!;
  const op = mission.units.find((u) => u.faction === 'squad')!;
  // stood up, in the street in front of the patrol's shop
  Object.assign(op, { x: patrol.x, y: 18, z: 0, kneeling: false });
  Object.assign(patrol, { x: patrol.x, y: 17, facing: 4 as Dir });
  for (const u of mission.units) u.tu = u.stats.timeUnits;
  drain(hostileTurn(battle));
  assert.equal(mission.alarm, true);
});

function field(w = 20, h = 20): MapState {
  const map = emptyMap(w, h, 2);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) map.floor[idx(map, x, y, 0)] = F.Paving;
  return map;
}

function unitOf(kind: UnitKind, id: number, x: number, y: number): Unit {
  const stats = { timeUnits: 60, stamina: 60, health: 30, bravery: 50, reactions: 50, accuracy: 60, strength: 30, throwing: 70 };
  const gun = kind === 'skitter' ? makeItem({ nextItem: 1000 + id * 10 }, ARMS.skitter.gun, ARMS.skitter.clip) : null;
  return {
    id, name: kind, rank: '', faction: kind === 'operative' ? 'squad' : kind === 'civilian' ? 'civilian' : 'hostile', kind,
    x, y, z: 0, facing: 2, kneeling: false, stats, tu: 60, energy: 60, health: 30, morale: 100,
    reserve: 'none', kills: 0, post: null, goal: null, soldierId: null,
    armor: { ...KINDS[kind].armor }, hands: [gun, null], belt: [], pack: [], hand: 0, wounds: {}, stun: 0,
    exp: { shots: 0, hits: 0, throws: 0, reactions: 0, melee: 0, hurt: 0, nerve: 0 }, done: false,
  };
}

test('townspeople keep away from smoke', () => {
  const map = field();
  const person = unitOf('civilian', 100, 10, 10);
  const mission: Mission = {
    seed: 0, codename: 'Test', turn: 1, side: 'squad', map, units: [unitOf('operative', 1, 1, 1), person], selectedId: 1, objectives: [],
    walkable: 1, outcome: null, stats: { shots: 0, hits: 0 }, lastKnown: {}, waypoints: [], edge: {}, items: [], nextItem: 1, moved: [],
    alloys: 10, level: 1, kind: 'infiltration',
  };
  const battle = openBattle({ version: 5, rng: 4242, mission });
  map.smoke[idx(map, 11, 10, 0)] = 4;
  map.smoke[idx(map, 12, 11, 0)] = 3;
  drain(civilianTurn(battle));
  assert.ok(Math.max(Math.abs(person.x - 11), Math.abs(person.y - 10)) > 4, `ran from the smoke: at ${person.x},${person.y}`);
});

test('the way in is found when their hatch or deck is seen; inside before the alarm, and nobody harmed, is worth points', () => {
  const battle = hidden(3);
  const { mission } = battle.game;
  const { map } = mission;
  assert.equal(objectiveMet(mission, 'ingress'), false);
  let hatch = -1;
  for (let i = 0; i < map.floor.length; i++) if (map.wallN[i] === W.HullDoor && map.floor[i] === F.Stone) hatch = i;
  map.explored[hatch] = map.explored[hatch]! | 2;
  assert.equal(objectiveMet(mission, 'ingress'), true);

  // in through the hatch, unseen
  const op = mission.units.find((u) => u.faction === 'squad')!;
  Object.assign(op, { x: hatch % map.w, y: Math.floor(hatch / map.w) - 1, z: 0 });
  assert.equal(objectiveMet(mission, 'quiet'), true);
  look(battle);
  assert.ok(mission.objectives.find((o) => o.id === 'quiet')!.done);

  // the garrison down, the control room found, every townsperson whole
  for (const u of mission.units) if (u.faction === 'hostile') u.health = 0;
  mission.objectives.find((o) => o.id === 'core')!.done = true;
  look(battle);
  assert.ok(mission.objectives.find((o) => o.id === 'unharmed')!.done);
  mission.outcome = 'won';
  const labels = summarize(mission).lines.map((l) => l.label);
  for (const label of ['Outpost destroyed', 'Inside before the alarm', 'No townsperson harmed']) assert.ok(labels.includes(label), label);

  // a townsperson killed costs dear here
  const person = mission.units.find((u) => u.faction === 'civilian')!;
  person.health = 0;
  assert.equal(summarize(mission).lines.find((l) => l.label === 'Townspeople killed')!.points, -50);
});

test('in the campaign, an outpost found by a city is one hidden in the town', () => {
  const campaign = newCampaign(12);
  const world = campaign.world!;
  void bindRng(campaign);
  const city = REGIONS.find((r) => r.id === 'weu')!.cities[0]!;
  assert.equal(terrainAt(city), 'town');
  world.sites.push({
    id: world.nextId++, kind: 'barge', cause: 'outpost', lon: city.lon, lat: city.lat, region: 'weu', seed: 77,
    expires: Infinity, known: true, intruderId: null,
  } as never);
  const site = world.sites.at(-1)!;
  const heron = world.craft.find((c) => c.kind === 'heron')!;
  heron.status = 'onStation';
  heron.target = { kind: 'site', id: site.id };
  const stores = { ...here(world).stores };
  const mission = beginAssault(campaign, heron.id);
  assert.ok(typeof mission !== 'string');
  assert.equal(mission.kind, 'infiltration');
  assert.equal(mission.units.filter((u) => u.faction === 'squad').length, INFILTRATORS);
  assert.equal(world.away!.soldierIds.length, INFILTRATORS, 'the others stay with the transport');
  assert.ok(mission.map.night);
  // only what the two carry came off the shelves
  const taken = Object.entries(stores).reduce((sum, [k, n]) => sum + n - (here(world).stores[k] ?? 0), 0);
  const carried = mission.units.filter((u) => u.faction === 'squad').reduce((sum, u) => sum + u.hands.filter(Boolean).length + u.belt.length + u.pack.length, 0);
  assert.ok(taken <= carried + 8, `${taken} taken for ${carried} carried and the hold`);
});

void aimAt;
