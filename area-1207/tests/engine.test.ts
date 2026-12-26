/* Tests for the rules on the ground: movement and its costs, pathfinding, line of sight, the fog
 * of war, gunfire, reaction fire, the hostiles' turn, the site generator and saving.
 * The world map has its own file. Run with `npm test`: Node runs the TypeScript directly. */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Dir, GameState, MapState, Mission, Unit, UnitKind } from '../src/state/types.ts';
import { deserialize, serialize } from '../src/state/save.ts';
import {
  type Battle, type GameEvent, doorNear, hostilesOf, openBattle, planMove, reachOf, reserveOf, squadOf, stepUnit, toggleKneel,
  turnUnit, useDoor, whyNoWay,
} from '../src/engine/actions.ts';
import { endTurn, foesInSight, hostileTurn } from '../src/engine/ai.ts';
import {
  accuracyOf, bodiesOf, bodyOf, centreOf, hitChance, lineOfFire, muzzleOf, shotCost, shotOdds,
} from '../src/engine/ballistics.ts';
import { type Script, aimAt, alertness, moveSquad, shoot, walk } from '../src/engine/combat.ts';
import { harm } from '../src/engine/body.ts';
import { ARMS, makeItem } from '../src/engine/items.ts';
import { dirTowards, emptyMap, idx, turnSteps } from '../src/engine/grid.ts';
import { arcOf, blastAt, burnFuses, cannotThrow, prime, throwAim, throwCost, throwItem } from '../src/engine/explosives.ts';
import { GEAR, PRIME_TU, throwRange } from '../src/engine/items.ts';
import { canSeeCell, canSeeUnit, eyeOf } from '../src/engine/los.ts';
import { generateSite } from '../src/engine/mapgen.ts';
import { MAP_LEGEND, knownGround, mapText, shotsFrom } from '../src/engine/known.ts';
import { newGame, summarize, surveyed } from '../src/engine/mission.ts';
import { findPath, findReach, tryStep } from '../src/engine/movement.ts';
import { COST, F, KINDS, O, OBJECTS, W } from '../src/engine/tiles.ts';

/** A flat field of grass, w by h, with empty air above it. */
function field(w = 10, h = 10, levels = 2): MapState {
  const map = emptyMap(w, h, levels);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) map.floor[idx(map, x, y, 0)] = F.Grass;
  return map;
}

/** A unit with the gun its kind carries, loaded with more rounds than any test fires. */
function unitOf(kind: UnitKind, id: number, x: number, y: number, z = 0, facing: Dir = 0): Unit {
  const stats = { timeUnits: 60, stamina: 60, health: 30, bravery: 50, reactions: 50, accuracy: 60, strength: 30, throwing: 70 };
  const arms = kind === 'operative' ? { gun: 'carbine' as const, clip: 'carbineClip' as const } : ARMS[kind as 'skitter' | 'warder'];
  const counter = { nextItem: 1000 + id * 10 };
  const gun = makeItem(counter, arms.gun, arms.clip);
  gun.clip!.rounds = 999;
  return {
    id, name: kind === 'operative' ? `Unit ${id}` : kind, rank: 'Operative', faction: kind === 'operative' ? 'squad' : 'hostile', kind,
    x, y, z, facing, kneeling: false, stats, tu: 60, energy: 60, health: 30, morale: 100,
    reserve: 'none', kills: 0, post: null, goal: null, soldierId: null,
    armor: { ...KINDS[kind].armor }, hands: [gun, null], belt: [], pack: [], hand: 0, wounds: {}, stun: 0,
    exp: { shots: 0, hits: 0, throws: 0, reactions: 0, melee: 0, hurt: 0, nerve: 0 }, done: false,
  };
}

const soldier = (id: number, x: number, y: number, z = 0, facing: Dir = 0): Unit => unitOf('operative', id, x, y, z, facing);
const skitter = (id: number, x: number, y: number, z = 0, facing: Dir = 0): Unit => unitOf('skitter', id, x, y, z, facing);

function battleOn(map: MapState, ...units: Unit[]): Battle {
  const mission: Mission = {
    seed: 0, codename: 'Test', turn: 1, side: 'squad', map, units, selectedId: units[0]?.id ?? null, objectives: [], walkable: 1,
    outcome: null, stats: { shots: 0, hits: 0 }, lastKnown: {}, waypoints: [], edge: {}, items: [], nextItem: 1, moved: [], alloys: 10, level: 1, kind: 'wreck',
  };
  return openBattle({ version: 5, rng: 12345, mission });
}

/** Plays an order to its end and returns everything that happened. */
function run(script: Script): GameEvent[] {
  const events: GameEvent[] = [];
  for (const beat of script) events.push(...beat.events);
  return events;
}

const cost = (steps: readonly { cost: number }[] | null): number => (steps ?? []).reduce((sum, s) => sum + s.cost, 0);
const sees = (map: MapState, unit: Unit, x: number, y: number, z = 0): boolean => canSeeCell(map, ...eyeOf(map, unit), x, y, z);

test('directions: the best match for a step, and the shorter way round', () => {
  assert.equal(dirTowards(0, -3), 0);
  assert.equal(dirTowards(2, 2), 3);
  assert.equal(dirTowards(-5, 0), 6);
  assert.equal(dirTowards(0, 0), null);
  assert.equal(turnSteps(0, 7), 1);
  assert.equal(turnSteps(1, 5), 4);
  assert.equal(turnSteps(6, 2), 4);
});

test('a straight step costs 4 time units and a diagonal one 6', () => {
  const map = field();
  assert.equal(cost(findPath(map, { x: 1, y: 1, z: 0 }, { x: 4, y: 1, z: 0 })), 3 * COST.step);
  assert.equal(cost(findPath(map, { x: 1, y: 1, z: 0 }, { x: 4, y: 4, z: 0 })), 3 * COST.diagonal);
  assert.equal(cost(findPath(map, { x: 1, y: 1, z: 0 }, { x: 4, y: 2, z: 0 })), 2 * COST.step + COST.diagonal);
});

test('rough ground costs more, and the route goes round it when that is cheaper', () => {
  const map = field();
  for (let y = 0; y < 3; y++) map.floor[idx(map, 3, y, 0)] = F.Crop;
  assert.equal(tryStep(map, 2, 1, 0, 2)?.cost, COST.step + 2);
  assert.equal(tryStep(map, 2, 4, 0, 2)?.cost, COST.step);
});

test('walls stop movement, and the route finds the gap', () => {
  const map = field();
  // a wall along the north edge of row 5, with one gap at x = 8
  for (let x = 0; x < 10; x++) if (x !== 8) map.wallN[idx(map, x, 5, 0)] = W.Plaster;
  assert.equal(tryStep(map, 2, 5, 0, 0), null);
  assert.equal(tryStep(map, 2, 4, 0, 4), null);
  const path = findPath(map, { x: 2, y: 6, z: 0 }, { x: 2, y: 3, z: 0 });
  assert.ok(path);
  assert.ok(path.some((s) => s.x === 8), 'the route passes through the gap');
  map.wallN[idx(map, 8, 5, 0)] = W.Plaster;
  assert.equal(findPath(map, { x: 2, y: 6, z: 0 }, { x: 2, y: 3, z: 0 }), null);
});

test('no cutting corners round an object or the end of a wall', () => {
  const map = field();
  map.obj[idx(map, 2, 1, 0)] = O.Crate;
  assert.equal(tryStep(map, 1, 1, 0, 2), null, 'the crate itself is in the way');
  assert.equal(tryStep(map, 1, 2, 0, 1), null, 'no diagonal past its corner');
  assert.equal(cost(findPath(map, { x: 1, y: 2, z: 0 }, { x: 2, y: 2, z: 0 })), COST.step);
  const walled = field();
  walled.wallW[idx(walled, 5, 5, 0)] = W.Plaster; // between (4,5) and (5,5)
  assert.equal(tryStep(walled, 4, 5, 0, 1), null, 'no diagonal across the end of a wall');
  assert.ok(tryStep(walled, 4, 4, 0, 2));
});

test('a closed door opens when walked through, for 4 more time units', () => {
  const map = field();
  for (let x = 0; x < 10; x++) map.wallN[idx(map, x, 5, 0)] = x === 4 ? W.Door : W.Plaster;
  const step = tryStep(map, 4, 5, 0, 0);
  assert.equal(step?.cost, COST.step + COST.door);
  const unit = soldier(0, 4, 5);
  const battle = battleOn(map, unit);
  const events = stepUnit(battle, unit, 0);
  assert.ok(events.some((e) => e.type === 'door' && e.open));
  assert.equal(map.wallN[idx(map, 4, 5, 0)], W.DoorOpen);
  assert.deepEqual([unit.x, unit.y, unit.tu], [4, 4, 60 - COST.step - COST.door]);
  assert.equal(tryStep(map, 4, 4, 0, 4)?.cost, COST.step, 'an open door costs nothing more');
});

test('stairs lead up a level and back down, and only from their foot', () => {
  const map = field();
  map.obj[idx(map, 3, 5, 0)] = O.StairsN;
  for (let y = 2; y <= 4; y++) for (let x = 2; x <= 4; x++) map.floor[idx(map, x, y, 1)] = F.Wood;
  const up = findPath(map, { x: 3, y: 6, z: 0 }, { x: 3, y: 4, z: 1 });
  assert.deepEqual(up?.map((s) => [s.x, s.y, s.z]), [[3, 5, 0], [3, 4, 1]]);
  assert.equal(cost(up), COST.step + COST.step + COST.climb);
  const down = findPath(map, { x: 3, y: 4, z: 1 }, { x: 3, y: 6, z: 0 });
  assert.equal(cost(down), 2 * COST.step);
  assert.equal(tryStep(map, 2, 5, 0, 2), null, 'not onto the stairs from the side');
  assert.equal(tryStep(map, 3, 4, 0, 4), null, 'nor from underneath their top');
  assert.equal(tryStep(map, 4, 4, 1, 4), null, 'and there is no stepping off the upper floor into the air');
});

test('reach covers what the time units and the energy allow', () => {
  const map = field();
  const reach = findReach(map, { x: 5, y: 5, z: 0 }, 12, 100);
  assert.equal(reach[idx(map, 5, 5, 0)], 0);
  assert.equal(reach[idx(map, 8, 5, 0)], 12);
  assert.equal(reach[idx(map, 9, 5, 0)], -1);
  assert.equal(reach[idx(map, 7, 7, 0)], 12);
  const tired = findReach(map, { x: 5, y: 5, z: 0 }, 60, 4);
  assert.equal(tired[idx(map, 7, 5, 0)], 8);
  assert.equal(tired[idx(map, 8, 5, 0)], -1, 'out of energy before out of time');
});

test('sight: walls block, windows and low walls let a standing unit see over', () => {
  const map = field();
  const unit = soldier(0, 2, 5, 0, 2);
  assert.ok(sees(map, unit, 8, 5));
  map.wallW[idx(map, 5, 5, 0)] = W.Plaster;
  assert.ok(!sees(map, unit, 8, 5), 'a wall hides what is behind it');
  assert.ok(sees(map, unit, 4, 5), 'but not what is in front');
  map.wallW[idx(map, 5, 5, 0)] = W.Window;
  assert.ok(sees(map, unit, 8, 5), 'through the window');
  map.wallW[idx(map, 5, 5, 0)] = W.Hedge;
  assert.ok(sees(map, unit, 8, 5), 'over the hedge, standing');
  unit.kneeling = true;
  assert.ok(!sees(map, unit, 8, 5), 'not over it when kneeling');
  map.wallW[idx(map, 5, 5, 0)] = W.Door;
  unit.kneeling = false;
  assert.ok(!sees(map, unit, 8, 5));
  map.wallW[idx(map, 5, 5, 0)] = W.DoorOpen;
  assert.ok(sees(map, unit, 8, 5));
});

test('sight: a tree blocks the view, a crate only blocks it for someone kneeling right behind it', () => {
  const map = field();
  const unit = soldier(0, 2, 5, 0, 2);
  map.obj[idx(map, 4, 5, 0)] = O.Tree;
  assert.ok(sees(map, unit, 4, 5), 'the tree itself is seen');
  assert.ok(!sees(map, unit, 7, 5));
  map.obj[idx(map, 4, 5, 0)] = O.None;
  map.obj[idx(map, 3, 5, 0)] = O.Crate;
  assert.ok(sees(map, unit, 7, 5), 'standing, over the crate');
  unit.kneeling = true;
  assert.ok(!sees(map, unit, 7, 5), 'kneeling behind it, nothing');
});

test('sight: floors block the view between levels, and high ground sees down over its edge', () => {
  const map = field(12, 12, 2);
  for (let y = 4; y <= 6; y++) for (let x = 4; x <= 6; x++) map.floor[idx(map, x, y, 1)] = F.Wood;
  const below = soldier(0, 5, 5, 0);
  assert.ok(!sees(map, below, 5, 5, 1), 'not through the ceiling');
  const above = soldier(1, 5, 4, 1, 0);
  assert.ok(sees(map, above, 5, 1, 0), 'down to the ground beyond the edge');
  assert.ok(!sees(map, above, 5, 5, 0), 'not through the floor underfoot');
});

test('fog of war: only the cone ahead is seen, and what was seen stays explored', () => {
  const map = field(20, 20);
  const unit = soldier(0, 10, 10, 0, 0);
  const battle = battleOn(map, unit);
  const seen = (x: number, y: number): boolean => (battle.sight.visible[idx(map, x, y, 0)]! & 1) !== 0;
  const explored = (x: number, y: number): boolean => (map.explored[idx(map, x, y, 0)]! & 1) !== 0;
  assert.ok(seen(10, 3), 'ahead');
  assert.ok(seen(10, 11), 'the cell right behind is noticed');
  assert.ok(!seen(10, 16), 'far behind is not');
  assert.ok(!explored(10, 16));
  turnUnit(battle, unit, 4);
  assert.ok(seen(10, 16));
  assert.ok(!seen(10, 3), 'no longer in view');
  assert.ok(explored(10, 3), 'but remembered');
  assert.equal(unit.tu, 60 - 4 * COST.turn);
});

test('a route never crosses unexplored ground, but may end with one step into it', () => {
  const map = field(12, 12);
  // a closed room: walls round cells x 4..6, y 4..6, with a door on its south side
  for (let x = 4; x <= 6; x++) {
    map.wallN[idx(map, x, 4, 0)] = W.Plaster;
    map.wallN[idx(map, x, 7, 0)] = x === 5 ? W.Door : W.Plaster;
  }
  for (let y = 4; y <= 6; y++) {
    map.wallW[idx(map, 4, y, 0)] = W.Plaster;
    map.wallW[idx(map, 7, y, 0)] = W.Plaster;
  }
  const unit = soldier(0, 5, 9, 0, 0);
  const battle = battleOn(map, unit);
  assert.equal(map.explored[idx(map, 5, 6, 0)]! & 1, 0, 'the room has not been seen');
  assert.ok(planMove(battle, unit, { x: 5, y: 6, z: 0 }), 'the cell behind the door can be walked to');
  assert.equal(planMove(battle, unit, { x: 5, y: 5, z: 0 }), null, 'the one beyond it cannot, yet');
  assert.equal(reachOf(battle, unit)[idx(map, 5, 5, 0)], -1);
});

test('orders cost what they should, and are refused without the time units', () => {
  const map = field();
  const unit = soldier(0, 5, 5);
  const battle = battleOn(map, unit);
  toggleKneel(battle, unit);
  assert.deepEqual([unit.kneeling, unit.tu], [true, 60 - COST.kneel]);
  // walking from a kneel: the unit gets up first
  const plan = planMove(battle, unit, { x: 5, y: 3, z: 0 });
  assert.equal(plan?.total, COST.stand + 2 * COST.step);
  stepUnit(battle, unit, 0);
  assert.deepEqual([unit.kneeling, unit.y, unit.tu], [false, 4, 60 - COST.kneel - COST.stand - COST.step]);
  assert.equal(unit.energy, 60 - COST.step / 2);
  unit.tu = 3;
  assert.equal(stepUnit(battle, unit, 0)[0]?.type, 'denied');
  assert.equal(unit.y, 4);
  assert.equal(planMove(battle, unit, { x: 5, y: 0, z: 0 })?.affordable, 0);
  const other = soldier(1, 5, 3);
  battle.game.mission.units.push(other);
  unit.tu = 60;
  assert.equal(stepUnit(battle, unit, 0)[0]?.type, 'denied', 'another operative is standing there');
});

/** A townsperson: unarmed, and on nobody's side. */
function townsperson(id: number, x: number, y: number, z = 0): Unit {
  return { ...soldier(id, x, y, z), name: 'Shopkeeper', rank: '', faction: 'civilian', kind: 'civilian', hands: [null, null], armor: { ...KINDS.civilian.armor } };
}

test('a townsperson in the way steps aside for the squad, even on the stairs', () => {
  const map = field();
  map.obj[idx(map, 3, 5, 0)] = O.StairsN;
  for (let y = 2; y <= 4; y++) for (let x = 2; x <= 4; x++) map.floor[idx(map, x, y, 1)] = F.Wood;
  const unit = soldier(0, 3, 6);
  const person = townsperson(100, 3, 5);
  const battle = battleOn(map, unit, person);
  assert.ok(battle.spotted.has(person.id), 'the squad can see them');
  const plan = planMove(battle, unit, { x: 3, y: 4, z: 1 });
  assert.deepEqual(plan?.steps.map((s) => s.swap === true), [true, false], 'the route goes through them');
  assert.equal(plan?.total, COST.step + COST.swap + COST.step + COST.climb);
  assert.ok(reachOf(battle, unit)[idx(map, 3, 4, 1)]! > 0, 'and so does the reach');
  const events = run(walk(battle, unit, plan!.steps));
  assert.ok(events.some((e) => e.type === 'swapped' && e.unitId === unit.id && e.otherId === person.id));
  assert.deepEqual([unit.x, unit.y, unit.z], [3, 4, 1]);
  assert.deepEqual([person.x, person.y, person.z, person.facing], [3, 6, 0, 4], 'they went down the stairs, facing the way they went');
  assert.equal(unit.tu, 60 - plan!.total);
  assert.equal(person.tu, 60, 'it costs them nothing');
});

test('only the squad is given way to, and only where the townsperson could make the step back', () => {
  const map = field();
  const person = townsperson(100, 5, 4);
  const hostile = skitter(1, 5, 5);
  const battle = battleOn(map, hostile, person);
  assert.equal(stepUnit(battle, hostile, 0)[0]?.type, 'denied', 'a hostile has to go round');
  // a flying operative in the open air beside a balcony: the townsperson on it cannot step off into the air
  const high = field();
  high.floor[idx(high, 5, 4, 1)] = F.Wood;
  const flyer = { ...soldier(0, 5, 5, 1), vest: 'flight' as const };
  const up = townsperson(100, 5, 4, 1);
  const aloft = battleOn(high, flyer, up);
  assert.equal(stepUnit(aloft, flyer, 0)[0]?.type, 'denied');
  assert.deepEqual([up.x, up.y, up.z], [5, 4, 1]);
  // the same flyer, standing on the balcony's edge, can trade places
  high.floor[idx(high, 5, 5, 1)] = F.Wood;
  assert.equal(stepUnit(aloft, flyer, 0).some((e) => e.type === 'swapped'), true);
  assert.deepEqual([up.x, up.y, up.z], [5, 5, 1]);
});

test('doors can be worked by hand, hatches shut by themselves, and a new turn restores time units', () => {
  const map = field();
  map.wallW[idx(map, 6, 5, 0)] = W.HullDoor; // east of (5,5)
  map.wallN[idx(map, 2, 2, 0)] = W.Door;
  const unit = soldier(0, 5, 5, 0, 0);
  const battle = battleOn(map, unit);
  assert.equal(doorNear(battle, unit)?.dir, 2);
  useDoor(battle, unit);
  assert.equal(map.wallW[idx(map, 6, 5, 0)], W.HullDoorOpen);
  assert.deepEqual([unit.facing, unit.tu], [2, 60 - 2 * COST.turn - COST.door], 'turned to the hatch, then opened it');
  unit.energy = 10;
  const events = run(endTurn(battle));
  assert.equal(map.wallW[idx(map, 6, 5, 0)], W.HullDoor, 'the hatch has slid shut');
  assert.equal(map.wallN[idx(map, 2, 2, 0)], W.Door);
  assert.deepEqual([battle.game.mission.turn, unit.tu, unit.energy], [2, 60, 30]);
  assert.ok(events.some((e) => e.type === 'newTurn'));
});

test('the site generator is repeatable and always leaves the important places reachable', () => {
  assert.deepEqual(generateSite(42), generateSite(42));
  for (let seed = 1; seed <= 60; seed++) {
    const { map, spawns } = generateSite(seed);
    const start = spawns[0]!;
    // one cell of each kind that matters: the wreck's deck, the house's upper floor, the top of the bank
    const wanted: Record<string, (i: number, z: number) => boolean> = {
      deck: (i) => map.floor[i] === F.Hull && map.obj[i] === O.None,
      upstairs: (i, z) => z === 1 && map.floor[i] === F.Wood && map.obj[i] === O.None,
      bank: (i, z) => z === 1 && (map.floor[i] === F.Grass || map.floor[i] === F.Meadow) && map.obj[i] === O.None,
    };
    for (const [name, matches] of Object.entries(wanted)) {
      let reached = false;
      let exists = false;
      for (let i = 0; i < map.floor.length && !reached; i++) {
        const x = i % map.w;
        const y = Math.floor(i / map.w) % map.h;
        const z = Math.floor(i / (map.w * map.h));
        if (!matches(i, z)) continue;
        exists = true;
        reached = findPath(map, start, { x, y, z }) !== null;
      }
      assert.ok(exists, `seed ${seed}: the site has a ${name}`);
      assert.ok(reached, `seed ${seed}: the ${name} can be walked to`);
    }
    for (const cell of spawns) assert.equal(map.floor[idx(map, cell.x, cell.y, cell.z)], F.Pad);
  }
});

test('a new mission starts with four operatives who can see around them, and a crew they cannot see yet', () => {
  const game = newGame(1207);
  const { mission } = game;
  const squad = squadOf(mission);
  assert.equal(squad.length, 4);
  assert.equal(new Set(squad.map((u) => u.name.split(' ').pop())).size, 4, 'no two share a surname');
  for (const unit of squad) {
    assert.ok(unit.stats.timeUnits >= 52 && unit.stats.timeUnits <= 66);
    assert.equal(unit.tu, unit.stats.timeUnits);
  }
  const crew = hostilesOf(mission);
  assert.deepEqual(crew.map((u) => u.kind).sort(), ['skitter', 'skitter', 'skitter', 'warder', 'warder']);
  for (const unit of crew) {
    const under = OBJECTS[mission.map.obj[idx(mission.map, unit.x, unit.y, unit.z)]!]!;
    assert.ok(!under.blocksMove && under.climb === undefined, 'each stands on a free cell');
    assert.ok(Math.max(Math.abs(unit.x - squad[0]!.x), Math.abs(unit.y - squad[0]!.y)) >= 12, 'well away from the landing zone');
  }
  assert.equal(openBattle(newGame(1207)).spotted.size, 0);
  assert.equal(surveyed(mission), 0);
  openBattle(game);
  const first = surveyed(mission);
  assert.ok(first > 3 && first < 60, `some of the site is in view at the start, not all: ${first}%`);
  assert.deepEqual(newGame(1207), newGame(1207));
});

test('a saved game comes back exactly as it was', () => {
  const game: GameState = newGame(7);
  const battle = openBattle(game);
  const unit = game.mission.units[0]!;
  stepUnit(battle, unit, 0);
  turnUnit(battle, unit, 2);
  const view = { x: 12.5, y: -40, scale: 3, level: 1, autoLevel: false };
  const file = deserialize(serialize({ ...game, world: null }, view, 1234));
  assert.deepEqual(file, { version: 5, savedAt: 1234, game: { ...game, world: null }, view });
  // and the game goes on from it the same way
  const again = openBattle(file!.game as GameState);
  assert.deepEqual(again.sight.visible, battle.sight.visible);
  assert.equal(deserialize(null), null);
  assert.equal(deserialize('not json'), null);
  assert.equal(deserialize('{"version":2}'), null, 'a save from before there was a world to go with it');
  assert.equal(deserialize(JSON.stringify({ version: 4, game: { version: 4, world: null, mission: null } })), null);
  assert.equal(deserialize(JSON.stringify({ version: 4, game: { version: 4, world: null, mission: { map: { w: 2, h: 2, levels: 1, floor: [1] } } } })), null);
});

/* ---------- gunfire ---------- */

/** What a perfectly aimed shot from one unit at another runs into. */
function straight(battle: Battle, shooter: Unit, target: Unit): string {
  const { map, units } = battle.game.mission;
  const bodies = bodiesOf(map, units);
  const { impact } = lineOfFire(map, bodies, shooter.id, muzzleOf(map, shooter), centreOf(bodyOf(map, target)));
  return impact.kind === 'unit' ? `unit ${impact.unitId}` : impact.kind;
}

function chance(battle: Battle, shooter: Unit, target: Unit, mode: 'snap' | 'aimed' | 'auto' = 'snap'): number {
  const { map, units } = battle.game.mission;
  const bodies = bodiesOf(map, units);
  return hitChance(map, bodies, shooter.id, muzzleOf(map, shooter), bodyOf(map, target), accuracyOf(shooter, mode), 400);
}

test('a shot flies straight until something stops it: a wall, an object, whoever is in the way', () => {
  const map = field(16, 10);
  const shooter = soldier(0, 2, 5, 0, 2);
  const target = skitter(10, 9, 5);
  const battle = battleOn(map, shooter, target);
  assert.equal(straight(battle, shooter, target), 'unit 10');
  map.wallW[idx(map, 6, 5, 0)] = W.Plaster;
  assert.equal(straight(battle, shooter, target), 'wall');
  map.wallW[idx(map, 6, 5, 0)] = W.None;
  map.obj[idx(map, 6, 5, 0)] = O.Crate;
  assert.equal(straight(battle, shooter, target), 'object', 'a skitter is low: the crate covers it');
  map.obj[idx(map, 6, 5, 0)] = O.Bush;
  assert.equal(straight(battle, shooter, target), 'unit 10', 'a bush hides but does not protect');
  const friend = soldier(1, 5, 5);
  battle.game.mission.units.push(friend);
  assert.equal(straight(battle, shooter, target), 'unit 1', 'a friend in the line of fire takes the shot');
});

test('glass breaks and lets the shot through; a fence only stops what flies low', () => {
  const map = field(16, 10);
  const shooter = soldier(0, 2, 5, 0, 2);
  const target = soldier(1, 9, 5);
  const battle = battleOn(map, shooter, target);
  map.wallW[idx(map, 6, 5, 0)] = W.Window;
  const { units } = battle.game.mission;
  const flight = lineOfFire(map, bodiesOf(map, units), 0, muzzleOf(map, shooter), centreOf(bodyOf(map, target)));
  assert.equal(flight.impact.kind, 'unit');
  assert.equal(flight.broken.length, 1);
  run(shoot(battle, shooter, aimAt(battle, target), 'aimed'));
  assert.notEqual(map.wallW[idx(map, 6, 5, 0)], W.Window, 'whatever the shot hit, it went through the glass');
  map.wallW[idx(map, 6, 5, 0)] = W.None;
  map.wallW[idx(map, 9, 5, 0)] = W.Fence; // right in front of the target
  assert.equal(straight(battle, shooter, target), 'unit 1', 'over the fence at chest height');
  target.kneeling = true;
  shooter.kneeling = true;
  assert.equal(straight(battle, shooter, target), 'wall', 'kneeling to kneeling, the rails are in the way');
});

test('the chance of a hit falls with distance and cover, and rises with a careful aim', () => {
  const map = field(24, 10);
  const shooter = soldier(0, 2, 5, 0, 2);
  const near = skitter(10, 6, 5);
  const far = skitter(11, 18, 5);
  const battle = battleOn(map, shooter, near, far);
  const { units } = battle.game.mission;
  units.splice(units.indexOf(near), 1);
  const farSnap = chance(battle, shooter, far);
  const farAimed = chance(battle, shooter, far, 'aimed');
  units.push(near);
  units.splice(units.indexOf(far), 1);
  const nearSnap = chance(battle, shooter, near);
  assert.ok(nearSnap > farSnap + 0.2, `closer is easier: ${nearSnap} against ${farSnap}`);
  assert.ok(farAimed > farSnap + 0.1, `aiming helps: ${farAimed} against ${farSnap}`);
  shooter.kneeling = true;
  assert.ok(chance(battle, shooter, near) > nearSnap, 'so does kneeling');
  shooter.kneeling = false;
  map.wallW[idx(map, 5, 5, 0)] = W.StoneLow;
  assert.ok(chance(battle, shooter, near) < nearSnap * 0.6, 'a low wall in front of a low target covers most of it');
  map.wallW[idx(map, 5, 5, 0)] = W.Plaster;
  assert.equal(chance(battle, shooter, near), 0);
});

test('firing costs a share of the full time units; a burst is three rounds; the squad\'s shooting is counted', () => {
  const map = field(16, 10);
  const shooter = soldier(0, 2, 5, 0, 0);
  const target = skitter(10, 5, 5);
  const battle = battleOn(map, shooter, target);
  assert.deepEqual([shotCost(shooter, 'snap'), shotCost(shooter, 'aimed'), shotCost(shooter, 'auto')], [15, 33, 23]);
  target.health = target.stats.health = 500; // it will not go down during the test
  const events = run(shoot(battle, shooter, aimAt(battle, target), 'auto'));
  assert.equal(events.filter((e) => e.type === 'fired').length, 3);
  assert.deepEqual([shooter.tu, shooter.facing, battle.game.mission.stats.shots], [60 - 23, 2, 3], 'paid once, and turned to face');
  const hits = events.filter((e) => e.type === 'hit').length;
  assert.equal(battle.game.mission.stats.hits, hits);
  assert.ok(hits >= 1, 'at three tiles, a burst lands something');
  shooter.tu = 10;
  assert.equal(run(shoot(battle, shooter, aimAt(battle, target), 'snap'))[0]?.type, 'denied');
});

test('cover can be shot away, and what was behind it comes into view', () => {
  const map = field(16, 10);
  const shooter = soldier(0, 2, 5, 0, 2);
  const target = skitter(10, 9, 5);
  for (let y = 0; y < 10; y++) map.wallW[idx(map, 6, y, 0)] = W.Plank;
  const battle = battleOn(map, shooter, target);
  assert.ok(!battle.spotted.has(10));
  let smashed = 0;
  for (let n = 0; n < 80 && map.wallW[idx(map, 6, 5, 0)] === W.Plank; n++) {
    shooter.tu = 60;
    smashed += run(shoot(battle, shooter, aimAt(battle, target), 'aimed')).filter((e) => e.type === 'smashed').length;
  }
  assert.equal(map.wallW[idx(map, 6, 5, 0)], W.None, 'a plank wall gives way to a hard enough hit');
  assert.ok(smashed >= 1);
  assert.ok(battle.spotted.has(10), 'and the squad sees through the gap');
  map.wallW[idx(map, 6, 5, 0)] = W.Hull;
  for (let n = 0; n < 40; n++) {
    shooter.tu = 60;
    run(shoot(battle, shooter, aimAt(battle, target), 'aimed'));
  }
  assert.equal(map.wallW[idx(map, 6, 5, 0)], W.Hull, 'hull plating does not');
});

test('a death ends the mission when it is the last one, and shakes the side it happened to', () => {
  const map = field(16, 10);
  const a = soldier(0, 2, 5);
  const b = soldier(1, 3, 6);
  const foe = skitter(10, 9, 5);
  const other = skitter(11, 12, 2);
  const battle = battleOn(map, a, b, foe, other);
  const { mission } = battle.game;
  mission.objectives.push({ id: 'clear', text: 'Neutralise its crew', done: false });
  let events = harm(battle, foe, a, 5, { x: 9.5, y: 5.5, z: 0.3 }, { kind: 'shot' });
  assert.deepEqual([foe.health, foe.morale < 100, mission.outcome], [25, true, null]);
  events = harm(battle, foe, a, 999, { x: 9.5, y: 5.5, z: 0.3 }, { kind: 'shot' });
  assert.ok(events.some((e) => e.type === 'died'));
  assert.deepEqual([a.kills, mission.outcome], [1, null]);
  assert.ok(other.morale < 100 && a.morale === 100);
  events = harm(battle, other, b, 999, { x: 12.5, y: 2.5, z: 0.3 }, { kind: 'shot' });
  assert.equal(mission.outcome, 'won');
  assert.ok(events.some((e) => e.type === 'ended' && e.outcome === 'won'));
  assert.ok(mission.objectives[0]!.done);
  const summary = summarize(mission);
  assert.deepEqual([summary.outcome, summary.hostilesDown, summary.hostiles, summary.squad.length], ['won', 2, 2, 2]);

  const lost = battleOn(field(), soldier(0, 2, 2), skitter(10, 7, 7));
  harm(lost, lost.game.mission.units[0]!, lost.game.mission.units[1]!, 999, { x: 2.5, y: 2.5, z: 0.5 }, { kind: 'shot' });
  assert.equal(lost.game.mission.outcome, 'lost');
});

test('reaction fire: a watcher more alert than the mover fires, and the two trade shots while each can', () => {
  const map = field(16, 12);
  const mover = soldier(0, 8, 9, 0, 0);
  const watcher = skitter(10, 8, 3, 0, 4); // facing south, straight at the mover
  const battle = battleOn(map, mover, watcher);
  mover.health = mover.stats.health = 500;
  watcher.health = watcher.stats.health = 500;
  assert.ok(canSeeUnit(map, watcher, mover));
  mover.tu = 20; // a third of its time units left: slow to react
  assert.ok(alertness(watcher) > alertness(mover));
  let events = run(walk(battle, mover, [tryStep(map, 8, 9, 0, 0)!]));
  let shots = events.filter((e) => e.type === 'fired').map((e) => e.type === 'fired' && e.reaction ? e.unitId : -1);
  assert.equal(shots[0], 10, 'the watcher shoots first');
  assert.ok(shots.includes(0), `and the mover answers once the watcher has spent itself: ${shots}`);
  assert.ok(!shots.includes(-1), 'all of it reaction fire');
  assert.ok(watcher.tu < 20, 'the watcher paid for its shots');
  assert.ok(battle.game.mission.lastKnown[0], 'and the hostiles know where the operative is');

  // the other way round: a fresh mover and a watcher that has spent most of its time units: nothing happens
  mover.tu = 60;
  watcher.tu = 20;
  events = run(walk(battle, mover, [tryStep(map, mover.x, mover.y, 0, 0)!]));
  shots = events.filter((e) => e.type === 'fired').map((e) => (e.type === 'fired' ? e.unitId : -1));
  assert.deepEqual(shots, [], 'a mover does not fire first: it is busy moving');
  // and a watcher looking the other way sees nothing to shoot at
  watcher.tu = 60;
  watcher.facing = 0;
  mover.tu = 12;
  events = run(walk(battle, mover, [tryStep(map, mover.x, mover.y, 0, 0)!]));
  assert.equal(events.filter((e) => e.type === 'fired').length, 0);
});

test('reaction fire: an operative on Keep with all of it still kept fires first at a hostile walking past, however fresh', () => {
  const map = field(16, 12);
  const watcher = soldier(0, 8, 3, 0, 4); // facing south, straight at the hostile
  const mover = skitter(10, 8, 9, 0, 0);
  const battle = battleOn(map, watcher, mover);
  watcher.health = watcher.stats.health = 500;
  mover.health = mover.stats.health = 500;
  assert.ok(canSeeUnit(map, watcher, mover));
  // walked down to the snap shot it was told to keep: far less alert than a hostile with all its time units
  watcher.reserve = 'snap';
  watcher.tu = reserveOf(watcher);
  assert.ok(alertness(watcher) < alertness(mover));
  let events = run(walk(battle, mover, [tryStep(map, mover.x, mover.y, 0, 0)!]));
  let shots = events.filter((e) => e.type === 'fired').map((e) => (e.type === 'fired' ? e.unitId : -1));
  assert.equal(shots[0], 0, `the operative on watch shoots first: ${shots}`);

  // with nothing kept, the same time units are not enough to beat a fresh hostile to it
  watcher.reserve = 'none';
  watcher.tu = 15;
  mover.tu = 60;
  events = run(walk(battle, mover, [tryStep(map, mover.x, mover.y, 0, 0)!]));
  assert.ok(!events.some((e) => e.type === 'fired' && e.unitId === 0), 'no Keep, no shot');
  // nor once the kept time units have been spent below the shot
  watcher.reserve = 'snap';
  watcher.tu = reserveOf(watcher) - 1;
  mover.tu = 60;
  events = run(walk(battle, mover, [tryStep(map, mover.x, mover.y, 0, 0)!]));
  assert.ok(!events.some((e) => e.type === 'fired' && e.unitId === 0), 'the Keep spent, no shot');
});

test('time units told to be kept back are not spent on walking', () => {
  const map = field(20, 10);
  const unit = soldier(0, 1, 5, 0, 2);
  const battle = battleOn(map, unit);
  assert.equal(planMove(battle, unit, { x: 12, y: 5, z: 0 })?.affordable, 11, 'eleven steps, 44 time units: all of them');
  unit.reserve = 'aimed';
  assert.equal(planMove(battle, unit, { x: 12, y: 5, z: 0 })?.affordable, Math.floor((60 - 33) / 4));
  assert.equal(reachOf(battle, unit)[idx(map, 7, 5, 0)], 24);
  assert.equal(reachOf(battle, unit)[idx(map, 8, 5, 0)], -1);
});

test('walking stops when a hostile comes into view', () => {
  const map = field(20, 12);
  for (let x = 0; x < 20; x++) if (x !== 10) map.wallN[idx(map, x, 6, 0)] = W.Plaster;
  const unit = soldier(0, 10, 10, 0, 0);
  const foe = skitter(10, 6, 1, 0, 0); // behind the wall, off to one side, looking away
  foe.tu = 0;
  const battle = battleOn(map, unit, foe);
  assert.ok(!battle.spotted.has(10));
  const plan = planMove(battle, unit, { x: 10, y: 1, z: 0 })!;
  const events = run(walk(battle, unit, plan.steps));
  assert.ok(events.some((e) => e.type === 'spotted' && e.unitId === 10));
  assert.ok(unit.y > 1, `stopped on the way, at y = ${unit.y}`);
});

/* ---------- the other side ---------- */

test('hostiles with nobody in sight patrol; with someone in sight they fight', () => {
  const map = field(24, 24);
  const operative = soldier(0, 2, 20, 0, 4);
  const foe = skitter(10, 20, 3, 0, 0);
  const battle = battleOn(map, operative, foe);
  const { mission } = battle.game;
  mission.waypoints = [{ x: 20, y: 12, z: 0 }, { x: 12, y: 3, z: 0 }];
  assert.equal(foesInSight(battle, 'hostile').length, 0);
  run(endTurn(battle));
  assert.deepEqual([mission.turn, mission.side], [2, 'squad']);
  assert.ok(foe.x !== 20 || foe.y !== 3, 'it has moved off towards a waypoint');
  assert.ok(foe.tu > 0, 'keeping some time units to react with');

  // bring them face to face, the operative with nothing left to fire back with
  Object.assign(foe, { x: 6, y: 20, facing: 6 });
  operative.health = operative.stats.health = 500;
  operative.tu = 0;
  const events = run(endTurn(battle));
  assert.ok(events.some((e) => e.type === 'fired' && e.unitId === 10), 'it opens fire');
  assert.ok(mission.lastKnown[0], 'and remembers where the operative was');
});

test('a patrol keeps half its time units back to react with, however many legs the walk takes', () => {
  const map = field(30, 30);
  const operative = soldier(0, 1, 28, 0, 0);
  const foe = skitter(10, 22, 2, 0, 4);
  const battle = battleOn(map, operative, foe);
  const { mission } = battle.game;
  // waypoints a few steps apart, so that each leg ends early and the next one begins
  mission.waypoints = [{ x: 25, y: 2, z: 0 }, { x: 25, y: 5, z: 0 }, { x: 22, y: 5, z: 0 }];
  let moved = 0;
  for (let turn = 0; turn < 6; turn++) {
    assert.equal(foesInSight(battle, 'hostile').length, 0, 'nobody in sight');
    mission.quiet = 0; // not long enough for it to come looking
    const events = run(endTurn(battle));
    moved += events.filter((e) => e.type === 'step' && e.unitId === foe.id).length;
    assert.ok(foe.tu >= Math.ceil(foe.stats.timeUnits / 2), `turn ${turn}: ${foe.tu} of ${foe.stats.timeUnits} left`);
  }
  assert.ok(moved > 6, 'it did patrol');
});

test('a hostile does not fire past one of its own standing in the way', () => {
  // a corridor one cell wide: an operative at its north end, a skitter in the middle, a warder behind the skitter.
  // Most of the warder's lines go over the skitter's head; the lowest does not. A window in front of the warder lets
  // shots through, but not the warder, so it cannot step up close behind the skitter and fire over it.
  const map = field(11, 16);
  for (let y = 0; y < 16; y++) {
    map.wallW[idx(map, 5, y, 0)] = W.Plaster;
    map.wallW[idx(map, 6, y, 0)] = W.Plaster;
  }
  map.wallN[idx(map, 5, 9, 0)] = W.Window;
  const operative = soldier(0, 5, 2, 0, 4);
  const back = unitOf('warder', 10, 5, 9, 0, 0);
  const front = skitter(11, 5, 7, 0, 0);
  for (const u of [operative, back, front]) u.health = u.stats.health = 5000;
  const battle = battleOn(map, operative, back, front);
  for (let turn = 0; turn < 10; turn++) {
    Object.assign(back, { x: 5, y: 9, facing: 0 });
    Object.assign(front, { x: 5, y: 7, facing: 0 });
    operative.tu = 0; // nothing to react with, so every shot is one the hostiles chose
    const events = run(endTurn(battle));
    assert.ok(events.some((e) => e.type === 'fired' && e.unitId === front.id), 'the one in front, with a clear line, fires');
    assert.ok(!events.some((e) => e.type === 'fired' && e.unitId === back.id), `turn ${turn}: the one behind holds its fire`);
    assert.ok(!events.some((e) => e.type === 'hit' && e.unitId === front.id), 'and nobody hits the one in front');
  }
});

test("the hostiles' turn has no refusals in it: what a hostile cannot pay for, it does not try", () => {
  // one in a fight, spent, with its target behind it: it would turn to face it, if it could
  const map = field(12, 12);
  const operative = soldier(0, 5, 6, 0, 0);
  const foe = skitter(10, 5, 5, 0, 0);
  operative.health = operative.stats.health = 500;
  const battle = battleOn(map, operative, foe);
  foe.tu = 0;
  assert.deepEqual(run(hostileTurn(battle)).filter((e) => e.type === 'denied'), []);
  assert.equal(foe.facing, 0, 'it stays as it was');

  // one on guard, spent, with nobody about: it would look round now and then, if it could
  const guard = unitOf('warder', 10, 9, 2, 0, 0);
  guard.post = { x: 9, y: 2, z: 0 };
  const quiet = battleOn(field(12, 30), soldier(0, 1, 28, 0, 0), guard);
  for (let turn = 0; turn < 10; turn++) {
    guard.tu = 0;
    assert.deepEqual(run(hostileTurn(quiet)).filter((e) => e.type === 'denied'), [], `turn ${turn}`);
  }
});

test('a broken unit may lose its turn to panic', () => {
  const map = field(16, 16);
  const unit = soldier(0, 8, 8);
  const foe = skitter(10, 3, 3, 0, 0);
  const battle = battleOn(map, unit, foe);
  let panics = 0;
  unit.stats.health = foe.stats.health = 5000; // nobody dies in this test
  for (let n = 0; n < 30; n++) {
    Object.assign(unit, { morale: 0, x: 8, y: 8, health: 5000 });
    unit.stats.bravery = 0;
    Object.assign(foe, { x: 3, y: 3, health: 5000 });
    const events = run(endTurn(battle));
    if (events.some((e) => e.type === 'panic' && e.unitId === 0)) {
      panics++;
      assert.equal(unit.tu, 0, 'no time units left for the player to spend');
      assert.ok(unit.morale >= 25, 'but some nerve back');
    }
  }
  assert.ok(panics >= 20, `with no morale and no bravery it mostly panics: ${panics} of 30`);
});

test('whole missions play out without breaking the rules', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const game = newGame(seed);
    const battle = openBattle(game);
    const { mission } = game;
    for (let round = 0; round < 25 && !mission.outcome; round++) {
      // the squad walks north a little, firing at whatever it sees; the crew does what it likes
      for (const unit of squadOf(mission)) {
        const seen = hostilesOf(mission).filter((h) => battle.spotted.has(h.id));
        if (seen[0] && unit.tu >= shotCost(unit, 'snap')) run(shoot(battle, unit, aimAt(battle, seen[0]), 'snap'));
        else {
          const plan = planMove(battle, unit, { x: unit.x, y: Math.max(1, unit.y - 4), z: 0 });
          if (plan) run(walk(battle, unit, plan.steps.slice(0, plan.affordable)));
        }
        if (mission.outcome) break;
      }
      if (!mission.outcome) run(endTurn(battle));
      const standing = mission.units.filter((u) => u.health > 0);
      const cells = new Set(standing.map((u) => `${u.x},${u.y},${u.z}`));
      assert.equal(cells.size, standing.length, `seed ${seed}: no two units in one cell`);
      for (const unit of mission.units) {
        assert.ok(unit.tu >= 0 && unit.tu <= unit.stats.timeUnits, `seed ${seed}: time units in range`);
        assert.ok(unit.health >= 0 && unit.morale >= 0 && unit.morale <= 100);
        if (unit.health > 0) assert.notEqual(mission.map.floor[idx(mission.map, unit.x, unit.y, unit.z)], F.None);
      }
      assert.ok(mission.outcome !== null || mission.side === 'squad', 'the turn always comes back to the squad');
    }
  }
});

test('a loaded game rolls the same dice as the one it was saved from', () => {
  const play = (game: GameState): string => {
    const battle = openBattle(game);
    const { mission } = game;
    const events: GameEvent[] = [];
    for (let round = 0; round < 4 && !mission.outcome; round++) {
      const unit = squadOf(mission)[0]!;
      events.push(...run(shoot(battle, unit, { x: unit.x + 0.5, y: unit.y - 6, z: 0.5 }, 'auto')));
      events.push(...run(endTurn(battle)));
    }
    return JSON.stringify([events, game]);
  };
  const game = newGame(99);
  run(endTurn(openBattle(game)));
  const copy = deserialize(serialize({ ...game, world: null }, null))!.game as GameState;
  delete (copy as { world?: unknown }).world;
  assert.equal(play(copy), play(game));
});

/* ---------- grenades ---------- */

const exploreAll = (map: MapState): void => {
  map.explored.fill(1);
};

/** An operative holding a grenade, primed to go off at the end of this turn, in the hand its orders use. */
function grenadier(battle: Battle, unit: Unit): Unit {
  unit.hands = [makeItem(battle.game.mission, 'grenade'), null];
  unit.hand = 0;
  assert.deepEqual(prime(battle, unit, 0).map((e) => e.type), ['handled']);
  return unit;
}

test('a grenade: primed, thrown over what is in the way, it goes off at the end of the turn and hurts whoever is near', () => {
  const map = field(14, 10);
  // a low wall between the thrower and the target: a shot would have to go through it, a throw goes over
  for (let y = 0; y < 10; y++) map.wallW[idx(map, 5, y, 0)] = W.StoneLow;
  const thrower = soldier(1, 2, 5, 0, 2);
  const target = skitter(2, 8, 5, 0, 6);
  const battle = battleOn(map, thrower, target);
  exploreAll(map);
  const tu = thrower.tu;
  grenadier(battle, thrower);
  const events = run(throwItem(battle, thrower, { x: 8, y: 5, z: 0 }));
  assert.deepEqual(events.filter((e) => e.type === 'thrown'), [{ type: 'thrown', unitId: 1, short: false, kind: 'grenade' }]);
  assert.equal(events.filter((e) => e.type === 'blast').length, 0, 'nothing yet: it goes off when the turn ends');
  assert.deepEqual([thrower.hands[0], thrower.tu, thrower.facing], [null, tu - PRIME_TU - throwCost(thrower), 2]);
  const after = run(burnFuses(battle));
  assert.equal(after.filter((e) => e.type === 'blast').length, 1);
  const hit = after.find((e) => e.type === 'hit' && e.unitId === 2);
  assert.ok(hit && hit.type === 'hit' && hit.damage >= 20, `the skitter takes most of the blast: ${JSON.stringify(hit)}`);
  assert.equal(map.wallW[idx(map, 5, 5, 0)], W.StoneLow, 'the wall it went over is far from the blast');
  assert.equal(map.floor[idx(map, 8, 5, 0)], F.Scorch, 'and the grass where it went off is burnt');
  assert.ok(!battle.game.mission.items.some((g) => g.item.kind === 'grenade'), 'nothing of it is left lying about');
});

test('a grenade: what is behind something solid is spared, what is close and weak is broken', () => {
  const map = field(14, 10);
  map.wallN[idx(map, 8, 7, 0)] = W.Hull; // between (8,6) and (8,7)
  map.obj[idx(map, 9, 5, 0)] = O.Crate;
  map.obj[idx(map, 8, 3, 0)] = O.Rock; // a boulder does not break
  const thrower = soldier(1, 3, 5, 0, 2);
  const sheltered = skitter(2, 8, 7, 0, 0);
  const battle = battleOn(map, thrower, sheltered);
  exploreAll(map);
  // a perfect arm, so that it lands where it is meant to
  thrower.stats = { ...thrower.stats, throwing: 140 };
  grenadier(battle, thrower);
  run(throwItem(battle, thrower, { x: 8, y: 5, z: 0 }));
  const events = run(burnFuses(battle));
  assert.ok(!events.some((e) => e.type === 'hit'), 'the hull took it');
  assert.equal(sheltered.health, 30);
  assert.equal(map.obj[idx(map, 9, 5, 0)], O.Rubble, 'the crate next to it is gone');
  assert.equal(map.obj[idx(map, 8, 3, 0)], O.Rock);
  assert.ok(events.some((e) => e.type === 'smashed' && e.what === 'Crate'));
});

test('a grenade: thrown under a roof, the arc stays low and can fall short; and there are limits', () => {
  const map = field(14, 10);
  for (let y = 0; y < 10; y++) map.wallW[idx(map, 6, y, 0)] = W.Plaster; // a full-height wall at x = 6
  const thrower = soldier(1, 3, 5, 0, 2);
  const battle = battleOn(map, thrower);
  exploreAll(map);
  const over = arcOf(battle, thrower, throwAim({ x: 9, y: 5, z: 0 }));
  assert.equal(over.short, false, 'in the open it goes over the wall');
  assert.ok(Math.floor(over.to.x) === 9 && over.to.z < 0.1);

  for (let y = 3; y < 8; y++) for (let x = 1; x < 6; x++) map.floor[idx(map, x, y, 1)] = F.Grass; // a ceiling over the thrower
  const under = arcOf(battle, thrower, throwAim({ x: 9, y: 5, z: 0 }));
  assert.equal(under.short, true, 'under a ceiling it cannot');
  assert.ok(under.to.x < 6 && under.to.x > 5, `it drops at the foot of the wall: ${under.to.x.toFixed(2)}`);

  grenadier(battle, thrower);
  assert.equal(cannotThrow(battle, thrower, { x: 9, y: 5, z: 0 }), null);
  const far = field(30, 10);
  const lone = soldier(1, 1, 5, 0, 2);
  const farBattle = battleOn(far, lone);
  grenadier(farBattle, lone);
  exploreAll(far);
  const reach = throwRange(lone, lone.hands[0]!);
  assert.equal(cannotThrow(farBattle, lone, { x: 1 + reach + 1, y: 5, z: 0 }), 'Too far to throw that');
  assert.equal(cannotThrow(farBattle, lone, { x: 1 + reach, y: 5, z: 0 }), null);
  far.explored.fill(0);
  assert.equal(cannotThrow(farBattle, lone, { x: 6, y: 5, z: 0 }), 'Nobody knows what is there');
  lone.hands = [null, null];
  assert.equal(cannotThrow(farBattle, lone, { x: 6, y: 5, z: 0 }), 'Nothing in hand to throw');
  assert.deepEqual(run(throwItem(farBattle, lone, { x: 6, y: 5, z: 0 })).map((e) => e.type), ['denied']);
});

test('a grenade: the blast falls off with distance, and goes no further than its reach', () => {
  const blast = GEAR.grenade.explosive!.blast;
  assert.equal(blastAt(blast, 0), blast.damage);
  assert.equal(blastAt(blast, blast.radius), blast.damage / 2);
  assert.equal(blastAt(blast, blast.radius + 0.01), 0);
});

test('a walk that cannot be made says why: who is in the way or standing there, ground not seen, nothing to stand on', () => {
  const map = field(10, 10, 2);
  // a wall along the north edge of row 5, with one gap at x = 8, and Novak standing in it
  for (let x = 0; x < 10; x++) if (x !== 8) map.wallN[idx(map, x, 5, 0)] = W.Plaster;
  map.explored.fill(7);
  const mover = soldier(0, 2, 6);
  const novak = { ...soldier(1, 8, 5), name: 'Jan Novak' };
  const battle = battleOn(map, mover, novak);
  const north = { x: 2, y: 3, z: 0 };
  assert.equal(planMove(battle, mover, north), null);
  assert.equal(whyNoWay(battle, mover, north), 'The way is blocked by Novak.');
  assert.equal(whyNoWay(battle, mover, { x: 8, y: 5, z: 0 }), 'Novak is standing there.');
  assert.equal(whyNoWay(battle, mover, { x: 2, y: 3, z: 1 }), 'Nothing to stand on there.');
  map.obj[idx(map, 5, 8, 0)] = O.Crate;
  assert.match(whyNoWay(battle, mover, { x: 5, y: 8, z: 0 }), /^Nobody can stand there: the crate is in the way\.$/);
  // a hostile the squad cannot see is never named: the way is just shut
  novak.x = 0;
  novak.y = 0;
  const hidden = skitter(2, 8, 5);
  battle.game.mission.units.push(hidden);
  battle.spotted.delete(hidden.id);
  assert.ok(planMove(battle, mover, north), 'an unseen hostile does not shut a route');
  map.wallN[idx(map, 8, 5, 0)] = W.Plaster;
  assert.equal(whyNoWay(battle, mover, north), 'No way there through ground already seen: walls, or ground nobody has seen yet.');
  map.explored[idx(map, 2, 3, 0)] = 0;
  assert.equal(whyNoWay(battle, mover, north), 'No known way there: nobody has seen that ground yet.');
});

test('a shot with no chance says what stops it, and a target too far away says so', () => {
  const map = field(10, 10, 2);
  for (let x = 0; x < 10; x++) map.wallN[idx(map, x, 5, 0)] = W.Plaster;
  const shooter = soldier(0, 4, 8);
  const target = skitter(1, 4, 2);
  const bodies = bodiesOf(map, [shooter, target]);
  const odds = shotOdds(map, bodies, shooter.id, muzzleOf(map, shooter), bodies[1]!, 60);
  assert.equal(odds.chance, 0);
  assert.equal(odds.stoppedBy?.kind, 'wall');
  assert.ok(odds.stoppedAt && Math.abs(odds.stoppedAt.y - 5) < 0.01, 'stopped on the wall, at row 5');
  assert.equal(odds.outOfRange, false);
  assert.equal(hitChance(map, bodies, shooter.id, muzzleOf(map, shooter), bodies[1]!, 60), 0, 'the chance on its own is the same');
  const far = field(50, 4, 1);
  const a = soldier(0, 1, 1);
  const b = skitter(1, 48, 1);
  const farBodies = bodiesOf(far, [a, b]);
  const away = shotOdds(far, farBodies, a.id, muzzleOf(far, a), farBodies[1]!, 120);
  assert.deepEqual([away.chance, away.outOfRange], [0, true]);
});

test('hold fire: an operative told to hold fires at nobody of its own accord, and answers no shot', () => {
  const map = field(16, 12);
  // a skitter walks in front of an alert operative, who would fire on it
  const watcher = soldier(0, 8, 9, 0, 0); // facing north, straight at the mover
  const mover = skitter(10, 8, 3, 0, 4);
  const battle = battleOn(map, watcher, mover);
  watcher.health = watcher.stats.health = 500;
  mover.health = mover.stats.health = 500;
  mover.tu = 20;
  battle.game.mission.side = 'hostile';
  watcher.holdFire = true;
  let events = run(walk(battle, mover, [tryStep(map, 8, 3, 0, 4)!]));
  assert.equal(events.filter((e) => e.type === 'fired').length, 0, 'holding fire, nothing');
  watcher.holdFire = false;
  events = run(walk(battle, mover, [tryStep(map, mover.x, mover.y, 0, 4)!]));
  assert.ok(events.some((e) => e.type === 'fired' && e.unitId === 0), 'told to fire again, it does');
});

test('the squad moves together: the leader walks, the others follow to free cells near where it stops', () => {
  const map = field(20, 20);
  map.explored.fill(7);
  const leader = soldier(0, 2, 17);
  const others = [soldier(1, 3, 18), soldier(2, 1, 18), soldier(3, 2, 19)];
  const battle = battleOn(map, leader, ...others);
  run(moveSquad(battle, leader, { x: 10, y: 10, z: 0 }, others));
  assert.deepEqual([leader.x, leader.y], [10, 10]);
  const cells = new Set(others.map((u) => `${u.x},${u.y}`));
  assert.equal(cells.size, 3, 'each on a cell of its own');
  for (const u of others) assert.ok(Math.max(Math.abs(u.x - 10), Math.abs(u.y - 10)) <= 2, `${u.name} near the leader: ${u.x},${u.y}`);

  // a hostile coming into view on the way stops everyone where they are
  const map2 = field(20, 20);
  map2.explored.fill(7);
  const lead2 = soldier(0, 2, 17, 0, 1);
  const rest2 = [soldier(1, 3, 18), soldier(2, 1, 18)];
  const watcher = skitter(9, 12, 9, 0, 4);
  const battle2 = battleOn(map2, lead2, ...rest2, watcher);
  assert.ok(!battle2.spotted.has(watcher.id), 'out of sight to begin with');
  const before = rest2.map((u) => `${u.x},${u.y}`);
  run(moveSquad(battle2, lead2, { x: 12, y: 12, z: 0 }, rest2));
  assert.ok(battle2.spotted.has(watcher.id), 'the leader saw it');
  assert.ok(lead2.x !== 12 || lead2.y !== 12, 'and stopped short');
  assert.deepEqual(rest2.map((u) => `${u.x},${u.y}`), before, 'nobody followed');
});

test('what a program is told is what the squad knows: no hostile out of view, no ground nobody has seen', () => {
  const map = field(12, 12, 1);
  map.wallN[idx(map, 3, 6, 0)] = W.Door;
  const op = soldier(0, 3, 9, 0, 0); // facing north
  const seen = skitter(1, 3, 4);
  const hidden = skitter(2, 10, 11); // behind, out of the cone
  const battle = battleOn(map, op, seen, hidden);
  const known = knownGround(battle);
  assert.deepEqual(known.squad.map((u) => u.id), [0]);
  assert.deepEqual(known.inView.map((u) => u.id), battle.spotted.has(seen.id) ? [1] : [], 'only who is in view');
  assert.ok(!known.inView.some((u) => u.id === hidden.id), 'never the one out of sight');
  const rows = mapText(battle, 0);
  assert.equal(rows.length, 24, 'two rows to a cell');
  assert.equal(rows[19]![7], '0', 'the operative, by its id');
  assert.equal(rows[12]![7], 'D', 'the door, on the north edge of its cell');
  assert.equal(rows[23]![21], '?', 'behind it, not seen');
  assert.ok(!rows.join('').includes('H') || battle.spotted.has(seen.id), 'a hostile only if in view');
  assert.equal(rows.filter((r) => r.includes('H')).length, battle.spotted.has(seen.id) ? 1 : 0);
  // plain characters only: some tools take = & and ; for something else
  for (const text of [...rows, ...MAP_LEGEND.flat()]) assert.ok(!/[=&;]/.test(text), text);
  const compact = mapText(battle, 0, undefined, true);
  assert.deepEqual([compact.length, compact[9]!.length, compact[9]![3]], [12, 12, '0'], 'one character to a cell');
});

test('how each hostile in view would look from another cell: in sight or not, the chance, the time left', () => {
  const map = field(12, 12, 1);
  const op = soldier(0, 5, 9, 0, 0);
  const target = skitter(1, 5, 4);
  const battle = battleOn(map, op, target);
  assert.ok(battle.spotted.has(target.id));
  const [here] = shotsFrom(battle, op, op, 'snap');
  assert.ok(here!.sees && here!.chance! > 0 && here!.canFire, 'from where it stands');
  // a wall across the north edge of row 7, two cells wide: from behind it, out of sight
  for (const x of [1, 2, 3]) map.wallN[idx(map, x, 7, 0)] = W.Plaster;
  map.wallW[idx(map, 4, 7, 0)] = W.Plaster;
  const [behind] = shotsFrom(battle, op, { x: 2, y: 7, z: 0 }, 'snap');
  assert.equal(behind!.sees, false);
  assert.equal(behind!.chance, null);
  const [near] = shotsFrom(battle, op, { x: 5, y: 7, z: 0 }, 'snap');
  assert.ok(near!.sees && near!.tuLeft! < op.tu && near!.tuLeft! > 0, 'walking there costs time units');
});
