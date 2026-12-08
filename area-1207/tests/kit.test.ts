/* Tests for what operatives carry and what happens to their bodies: guns and clips, the pack, fuses and
 * mines, smoke and fire, wounds and the medkit, stun and capture, armour by side, the motion sensor;
 * then the end of a mission: who comes home with what, the scorecard, promotions, and old saves. */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Dir, GameState, Item, MapState, Mission, Soldier, Unit, UnitKind } from '../src/state/types.ts';
import { type Battle, type GameEvent, canKeep, keepCost, openBattle, reachOf, reserveOf, seesUnit } from '../src/engine/actions.ts';
import { modesOf, shotCost } from '../src/engine/ballistics.ts';
import { endTurn } from '../src/engine/ai.ts';
import { fall, harm, sideFacing, startOfTurn } from '../src/engine/body.ts';
import { type Script, shoot, walk } from '../src/engine/combat.ts';
import { burnFuses, prime, throwItem } from '../src/engine/explosives.ts';
import { emptyMap, idx } from '../src/engine/grid.ts';
import { ignite, passRound } from '../src/engine/hazards.ts';
import { ARMS, HEAL_TU, RELOAD_TU, REVIVE, isOut, isUp, makeItem, moveCost } from '../src/engine/items.ts';
import { cannotHeal, heal, moveItem, reload, reviveTurnsLeft, scan, strikeAt, swapCost, swapHand, swapItem } from '../src/engine/kit.ts';
import { bodiesOf, muzzleOf, shotOdds } from '../src/engine/ballistics.ts';
import { friendlyFire, knownGround } from '../src/engine/known.ts';
import { canSeeUnit } from '../src/engine/los.ts';
import { recovery, summarize } from '../src/engine/mission.ts';
import { tryStep } from '../src/engine/movement.ts';
import { RANKS, placesFor, promote } from '../src/engine/ranks.ts';
import { learn } from '../src/engine/roster.ts';
import { makeRng } from '../src/state/rng.ts';
import { deserialize } from '../src/state/save.ts';
import { F, KINDS, O, W } from '../src/engine/tiles.ts';

function field(w = 14, h = 10, levels = 2): MapState {
  const map = emptyMap(w, h, levels);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) map.floor[idx(map, x, y, 0)] = F.Grass;
  map.explored.fill(1);
  return map;
}

let nextItem = 500;
const counter = { get nextItem() { return nextItem; }, set nextItem(n: number) { nextItem = n; } };

function unitOf(kind: UnitKind, id: number, x: number, y: number, facing: Dir = 0): Unit {
  const stats = { timeUnits: 60, stamina: 60, health: 30, bravery: 50, reactions: 50, accuracy: 60, strength: 30, throwing: 70 };
  const arms = kind === 'operative' ? { gun: 'carbine' as const, clip: 'carbineClip' as const } : ARMS[kind as 'skitter' | 'warder'];
  return {
    id, name: kind === 'operative' ? `Ana Unit${id}` : kind === 'warder' ? 'Warder' : 'Skitter', rank: 'Operative',
    faction: kind === 'operative' ? 'squad' : 'hostile', kind, x, y, z: 0, facing, kneeling: false, stats,
    tu: 60, energy: 60, health: 30, morale: 100, reserve: 'none', kills: 0, post: null, goal: null, soldierId: null,
    armor: { ...KINDS[kind].armor }, hands: [makeItem(counter, arms.gun, arms.clip), null], belt: [], pack: [], hand: 0,
    wounds: {}, stun: 0, exp: { shots: 0, hits: 0, throws: 0, reactions: 0, melee: 0, hurt: 0, nerve: 0 }, done: false,
  };
}
const soldier = (id: number, x: number, y: number, facing: Dir = 0): Unit => unitOf('operative', id, x, y, facing);
const hostile = (id: number, x: number, y: number, facing: Dir = 0, kind: UnitKind = 'skitter'): Unit => unitOf(kind, id, x, y, facing);

function battleOn(map: MapState, ...units: Unit[]): Battle {
  const mission: Mission = {
    seed: 3, codename: 'Test', turn: 1, side: 'squad', map, units, selectedId: units[0]?.id ?? null, objectives: [], walkable: 1,
    outcome: null, stats: { shots: 0, hits: 0 }, lastKnown: {}, waypoints: [], edge: {}, items: [], nextItem: 1, moved: [], alloys: 10, level: 1, kind: 'wreck',
  };
  return openBattle({ version: 5, rng: 4242, mission });
}

function run(script: Script): GameEvent[] {
  const events: GameEvent[] = [];
  for (const beat of script) events.push(...beat.events);
  return events;
}

const types = (events: readonly GameEvent[]): string[] => events.map((e) => e.type);

/* ---------- guns and the pack ---------- */

test('a shot uses up a round; an empty gun will not fire; a reload comes from the belt and costs more from the pack', () => {
  const map = field();
  const a = soldier(0, 2, 5, 2);
  const foe = hostile(10, 10, 5);
  foe.health = foe.stats.health = 999;
  const battle = battleOn(map, a, foe);
  const gun = a.hands[0]!;
  assert.deepEqual(gun.clip, { kind: 'carbineClip', rounds: 20 });
  run(shoot(battle, a, { x: 10.5, y: 5.5, z: 0.5 }, 'auto'));
  assert.equal(gun.clip!.rounds, 17, 'a burst is three rounds');
  gun.clip!.rounds = 1;
  a.tu = 60;
  run(shoot(battle, a, { x: 10.5, y: 5.5, z: 0.5 }, 'auto'));
  assert.equal(gun.clip, null, 'it runs dry in the middle of a burst');
  a.tu = 60;
  assert.deepEqual(types(run(shoot(battle, a, { x: 10.5, y: 5.5, z: 0.5 }, 'snap'))), ['denied']);
  assert.equal(a.tu, 60, 'and nothing is paid for a shot that is not fired');

  assert.deepEqual(types(reload(battle, a)), ['denied'], 'no clip within reach');
  a.pack.push(makeItem(counter, 'carbineClip'));
  assert.deepEqual(types(reload(battle, a)), ['handled']);
  assert.equal(a.tu, 60 - RELOAD_TU - 10, 'out of the pack');
  const loaded = (): number => a.hands[0]!.clip!.rounds;
  assert.equal(loaded(), 20);
  assert.equal(a.pack.length, 0);
  // a half-spent clip comes out and takes the place the fresh one came from
  a.hands[0]!.clip!.rounds = 7;
  a.belt.push(makeItem(counter, 'carbineClip'));
  a.tu = 60;
  reload(battle, a);
  assert.equal(a.tu, 60 - RELOAD_TU - 4, 'off the belt is quicker');
  assert.deepEqual([loaded(), a.belt.map((i) => [i.kind, i.rounds])], [20, [['carbineClip', 7]]]);
});

test('both hands full: a medkit on a full belt changes places with what the free-most hand holds, and then treats', () => {
  const map = field();
  const medic = soldier(0, 4, 4);
  const hurt = soldier(1, 5, 4);
  const battle = battleOn(map, medic, hurt);
  const grenade = makeItem(counter, 'grenade');
  medic.hands[1] = grenade;
  const kit = makeItem(counter, 'medkit');
  medic.belt = [makeItem(counter, 'carbineClip'), kit, makeItem(counter, 'carbineClip'), makeItem(counter, 'smoke')];
  hurt.health = 10;
  // the grenade, not the carbine in the hand in use, is what goes on the belt
  assert.equal(swapHand(medic, { at: 'belt', index: 1 }), 1);
  assert.deepEqual(types(swapItem(battle, medic, { at: 'belt', index: 1 }, 1)), ['handled']);
  assert.deepEqual([medic.hands[1], medic.belt[1], medic.belt.length], [kit, grenade, 4], 'in the medkit\'s place on the belt');
  assert.equal(medic.tu, 60 - swapCost('belt'));
  medic.hand = 1;
  assert.deepEqual(types(heal(battle, medic, hurt)), ['healed']);
  assert.equal(medic.tu, 60 - swapCost('belt') - HEAL_TU);
  // a primed grenade is not put back on the belt while something else can go
  const primed = makeItem(counter, 'grenade');
  primed.fuse = 1;
  medic.hands = [makeItem(counter, 'sidearm', 'sidearmClip'), primed];
  medic.hand = 0;
  assert.equal(swapHand(medic, { at: 'belt', index: 0 }), 0);
  // nothing changes places when a hand is free, or when neither load goes there
  medic.hands = [makeItem(counter, 'carbine', 'carbineClip'), null];
  assert.equal(swapHand(medic, { at: 'belt', index: 0 }), null);
  medic.hands[1] = makeItem(counter, 'heavyGun', 'heavyAP');
  assert.equal(swapHand(medic, { at: 'belt', index: 0 }), null);
});

test('the pack: things move between hands, belt, pack and the ground, at a price, and only where they fit', () => {
  const map = field();
  const a = soldier(0, 4, 4);
  const battle = battleOn(map, a);
  const { mission } = battle.game;
  const grenade = makeItem(counter, 'grenade');
  mission.items.push({ x: 4, y: 4, z: 0, item: grenade });
  assert.deepEqual(types(moveItem(battle, a, { at: 'ground', index: 0 }, { at: 'hand', hand: 1 })), ['handled']);
  assert.equal(a.hands[1], grenade);
  assert.equal(a.tu, 60 - moveCost('ground', 'hand'));
  moveItem(battle, a, { at: 'hand', hand: 1 }, { at: 'belt' });
  assert.deepEqual([a.hands[1], a.belt], [null, [grenade]]);
  // a heavy gun does not go on a belt, and a full belt takes nothing more
  a.hands[1] = makeItem(counter, 'heavyGun', 'heavyAP');
  assert.deepEqual(moveItem(battle, a, { at: 'hand', hand: 1 }, { at: 'belt' }), [{ type: 'denied', reason: 'Too big for the belt' }]);
  for (let n = 0; n < 3; n++) a.belt.push(makeItem(counter, 'carbineClip'));
  a.hands[1] = makeItem(counter, 'smoke');
  assert.deepEqual(moveItem(battle, a, { at: 'hand', hand: 1 }, { at: 'belt' }), [{ type: 'denied', reason: 'The belt is full' }]);
  // dropping is cheap, and what is dropped lies where the unit stands
  a.tu = 60;
  moveItem(battle, a, { at: 'hand', hand: 1 }, { at: 'ground' });
  assert.equal(a.tu, 60 - moveCost('hand', 'ground'));
  assert.deepEqual(mission.items.map((g) => [g.x, g.y, g.item.kind]), [[4, 4, 'smoke']]);
});

test('a shot is priced on any gun, the one in hand or not; the time kept back goes by the gun in hand, or else the other', () => {
  const map = field();
  const a = soldier(0, 4, 4);
  const battle = battleOn(map, a);
  const sidearm = makeItem(counter, 'sidearm', 'sidearmClip');
  a.belt.push(sidearm);
  // the carbine in hand, the sidearm on the belt: each is priced as it is, without taking it up
  assert.deepEqual([modesOf(a), modesOf(a, sidearm)], [['snap', 'aimed', 'auto'], ['snap', 'aimed']]);
  assert.deepEqual([shotCost(a, 'aimed'), shotCost(a, 'aimed', sidearm), shotCost(a, 'auto', sidearm)], [33, 18, Infinity]);
  // keeping back an aimed shot with a medkit in the hand in use: enough for one with the carbine in the other
  a.reserve = 'aimed';
  a.hands[1] = makeItem(counter, 'medkit');
  a.hand = 1;
  assert.equal(reserveOf(a), 33);
  // no gun in either hand that takes that kind of shot: nothing is kept back, and the operative can still walk
  a.hands[0] = makeItem(counter, 'grenade');
  assert.equal(reserveOf(a), 0);
  assert.ok(reachOf(battle, a).some((n) => n > 0));
  assert.equal(keepCost(a, 'aimed'), Infinity);
  assert.equal(canKeep(a), false, 'and there is nothing to keep time back for');
  // with the carbine back: time can be kept for a shot only while what is left pays for one
  a.hands[0] = makeItem(counter, 'carbine', 'carbineClip');
  a.hand = 0;
  assert.equal(canKeep(a), true);
  a.tu = Math.min(keepCost(a, 'snap'), keepCost(a, 'aimed'), keepCost(a, 'auto')) - 1;
  assert.equal(canKeep(a), false);
});

/* ---------- fuses and mines ---------- */

test('a fuse burns down a turn at the end of each side\'s turn; a dropped charge breaks a wall a grenade cannot', () => {
  const map = field();
  for (let y = 0; y < map.h; y++) map.wallW[idx(map, 7, y, 0)] = 1; // plaster, between x = 6 and x = 7
  const a = soldier(0, 6, 5, 2);
  const battle = battleOn(map, a);
  a.hands = [makeItem(counter, 'charge'), null];
  assert.deepEqual(types(prime(battle, a, 1)), ['handled']);
  assert.deepEqual(prime(battle, a, 1), [{ type: 'denied', reason: 'It is primed already' }]);
  moveItem(battle, a, { at: 'hand', hand: 0 }, { at: 'ground' });
  assert.equal(types(run(burnFuses(battle))).includes('blast'), false, 'one turn to go');
  a.x = 1; // well away
  const events = run(burnFuses(battle));
  assert.ok(types(events).includes('blast'));
  assert.equal(map.wallW[idx(map, 7, 5, 0)], 0, 'the wall it lay against is gone');
});

test('an armed mine goes off when anyone moves next to it, and not before', () => {
  const map = field();
  const a = soldier(0, 1, 5, 2);
  const foe = hostile(10, 9, 5, 6);
  const battle = battleOn(map, a, foe);
  a.hands = [makeItem(counter, 'mine'), null];
  prime(battle, a, 0);
  const mine = a.hands[0]!;
  assert.equal(mine.fuse, 0, 'armed');
  run(throwItem(battle, a, { x: 6, y: 5, z: 0 }));
  const at = battle.game.mission.items.find((g) => g.item === mine)!;
  assert.ok(at, 'it lies where it landed');
  assert.equal(types(run(burnFuses(battle))).includes('blast'), false, 'a mine has no fuse to burn');
  foe.x = at.x + 3;
  foe.y = at.y;
  const step = tryStep(map, foe.x, foe.y, 0, 6)!;
  const steps = [step, tryStep(map, step.x, step.y, 0, 6)!];
  const events = run(walk(battle, foe, steps));
  assert.ok(types(events).includes('tripped') && types(events).includes('blast'));
  assert.ok(foe.health < 30);
});

/* ---------- smoke and fire ---------- */

test('smoke: thick enough, nobody sees through it; it thins and drifts with each round', () => {
  const map = field(16, 10);
  const a = soldier(0, 2, 5, 2);
  const foe = hostile(10, 10, 5, 6);
  const battle = battleOn(map, a, foe);
  assert.ok(canSeeUnit(map, a, foe));
  a.hands = [makeItem(counter, 'smoke'), null];
  prime(battle, a, 0);
  a.stats.throwing = 140;
  run(throwItem(battle, a, { x: 6, y: 5, z: 0 }));
  assert.ok(types(run(burnFuses(battle))).includes('smoked'));
  assert.ok((map.smoke[idx(map, 6, 5, 0)] ?? 0) >= 3);
  assert.ok(!canSeeUnit(map, a, foe), 'the cloud is in the way');
  assert.ok(!battle.spotted.has(10));
  for (let n = 0; n < 6; n++) passRound(battle);
  assert.equal(Object.keys(map.smoke).length, 0, 'and in a few rounds it is gone');
  assert.ok(canSeeUnit(map, a, foe));
});

test('fire: it burns whoever is in it, spreads to what burns, and leaves the ground black', () => {
  let spread = 0;
  for (let attempt = 0; attempt < 8 && spread === 0; attempt++) {
    const map = field();
    for (let x = 3; x < 9; x++) map.floor[idx(map, x, 5, 0)] = F.Crop;
    const a = soldier(0, 3, 5);
    const battle = battleOn(map, a);
    battle.rng.state = 1000 + attempt * 7919;
    assert.ok(ignite(map, idx(map, 3, 5, 0)));
    const burnt = startOfTurn(battle, 'squad');
    assert.ok(burnt.some((e) => e.type === 'hit' && e.unitId === 0), 'standing in it hurts');
    for (let n = 0; n < 20; n++) passRound(battle);
    assert.equal(Object.keys(map.fire).length, 0, 'it burns out');
    assert.equal(map.floor[idx(map, 3, 5, 0)], F.Scorch);
    assert.equal(map.floor[idx(map, 3, 3, 0)], F.Grass, 'the grass round it does not catch');
    spread = [4, 5, 6, 7, 8].filter((x) => map.floor[idx(map, x, 5, 0)] === F.Scorch).length;
  }
  assert.ok(spread >= 1, 'it spreads along the crop');
});

/* ---------- wounds, stun, armour ---------- */

test('wounds bleed a point a turn each, and a medkit stops the two worst of them', () => {
  const map = field();
  const a = soldier(0, 4, 4);
  const medic = soldier(1, 5, 4);
  const battle = battleOn(map, a, medic);
  a.wounds = { leftLeg: 2, head: 1, rightArm: 1 };
  const events = startOfTurn(battle, 'squad');
  assert.deepEqual(events.filter((e) => e.type === 'bleed'), [{ type: 'bleed', unitId: 0, damage: 4 }]);
  assert.equal(a.health, 26);
  assert.ok(a.tu < 60, 'a wounded leg costs time units');
  medic.hands = [makeItem(counter, 'medkit'), null];
  a.health = 10;
  const healed = heal(battle, medic, a);
  assert.deepEqual(healed, [{ type: 'healed', unitId: 1, patient: 0, parts: ['leftLeg', 'head'] }]);
  assert.deepEqual(a.wounds, { rightArm: 1 });
  // 6, and 2 for each point a turn of bleeding stopped
  assert.deepEqual([a.health, medic.tu, medic.hands[0]!.uses], [10 + 6 + 2 * 3, 60 - HEAL_TU, 3]);
  heal(battle, medic, a);
  assert.deepEqual([a.wounds, a.health], [{}, 30], 'and gives health back, up to what they had');
  a.x = 9;
  assert.deepEqual(heal(battle, medic, a), [{ type: 'denied', reason: 'Too far: they have to be right next to each other' }]);
});

test('armour: a hit from behind gets through more than one from in front', () => {
  const map = field();
  const target = soldier(0, 5, 5, 0); // facing north
  assert.equal(sideFacing(target, { x: 5, y: 1, z: 0 }), 'front');
  assert.equal(sideFacing(target, { x: 9, y: 5, z: 0 }), 'side');
  assert.equal(sideFacing(target, { x: 5, y: 9, z: 0 }), 'rear');
  const battle = battleOn(map, target);
  const from = (x: number, y: number): number => {
    target.health = 30;
    const hit = harm(battle, target, null, 10, { x: 5.5, y: 5.5, z: 0.5 }, { kind: 'shot', from: { x, y, z: 0 } }).find((e) => e.type === 'hit');
    return hit && hit.type === 'hit' ? hit.damage : 0;
  };
  assert.deepEqual([from(5, 1), from(5, 9)], [10 - target.armor.front, 10 - target.armor.rear]);
  assert.ok(target.armor.front > target.armor.rear);
});

test('a stun baton knocks a hostile out: it drops everything, lies there, and is taken alive if the site is secured', () => {
  const map = field();
  const a = soldier(0, 4, 4, 2);
  const foe = hostile(10, 5, 4, 6);
  const battle = battleOn(map, a, foe);
  a.hands = [makeItem(counter, 'baton'), null];
  let events: GameEvent[] = [];
  for (let n = 0; n < 8 && isUp(foe); n++) {
    a.tu = 60;
    events = strikeAt(battle, a, foe);
  }
  assert.ok(isOut(foe), 'out cold');
  assert.equal(foe.health, 30, 'and not a scratch on it');
  assert.ok(types(events).includes('out'));
  const { mission } = battle.game;
  assert.deepEqual(mission.items.filter((g) => g.x === 5 && g.y === 4).map((g) => g.item.kind).sort(), ['body', 'needler']);
  assert.equal(mission.outcome, 'won', 'nobody left standing on the other side');
  const back = recovery(mission);
  assert.deepEqual([back.live.skitter, back.dead.skitter, back.gear.needler], [1, 0, 1]);
  const summary = summarize(mission);
  assert.ok(summary.lines.some((l) => l.label === 'Skitters taken alive' && l.points === 30));
});

test('someone knocked out comes round once the stun wears off, out of the arms of whoever carried them', () => {
  const map = field();
  const a = soldier(0, 4, 4);
  const b = soldier(1, 6, 6);
  const battle = battleOn(map, a, b);
  b.stun = 40;
  fall(battle, b, null, false);
  assert.ok(isOut(b));
  const body = battle.game.mission.items.find((g) => g.item.kind === 'body')!;
  assert.deepEqual([body.x, body.y, body.item.unitId], [6, 6, 1]);
  // carried off by a
  battle.game.mission.items = battle.game.mission.items.filter((g) => g !== body);
  a.hands[1] = body.item;
  for (let n = 0; n < 12 && isOut(b); n++) startOfTurn(battle, 'squad');
  assert.ok(isUp(b), 'awake');
  assert.equal(a.hands[1], null, 'out of the arms that carried them');
  assert.ok(Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) <= 1, 'and on their feet next to them');
});

test('a medkit brings round someone knocked out, and their body is gone from where it lay', () => {
  const map = field();
  const medic = soldier(0, 4, 4);
  const b = soldier(1, 5, 4);
  const battle = battleOn(map, medic, b);
  b.stun = 40;
  fall(battle, b, null, false);
  assert.ok(isOut(b));
  medic.hands = [makeItem(counter, 'medkit'), null];
  medic.hand = 0;
  const events = heal(battle, medic, b);
  assert.ok(types(events).includes('woke'), 'brought round');
  assert.ok(isUp(b));
  assert.ok(!battle.game.mission.items.some((g) => g.item.kind === 'body'), 'no body left lying');
});

test('an operative who dies can be brought back with a medkit for the rest of that turn and the squad\'s next two', () => {
  const map = field();
  const medic = soldier(0, 4, 4);
  const b = soldier(1, 5, 4);
  const c = soldier(2, 8, 8);
  // one of theirs still about, far off, or the first to fall would end the mission
  const battle = battleOn(map, medic, b, c, hostile(8, 13, 0));
  const { mission } = battle.game;
  b.wounds = { torso: 2 };
  harm(battle, b, null, 200, { x: 5.5, y: 4.5, z: 0.5 }, { kind: 'blast' });
  assert.equal(b.health, 0);
  assert.equal(b.fellOn, 1);
  assert.equal(reviveTurnsLeft(mission, b), 3, 'this turn, and the next two');
  assert.equal(knownGround(battle).squad.find((u) => u.id === 1)!.reviveTurns, 3);
  medic.hands = [makeItem(counter, 'medkit'), null];
  medic.hand = 0;
  assert.equal(cannotHeal(battle, medic, b), null);
  // two turns go by
  mission.side = 'hostile';
  assert.equal(reviveTurnsLeft(mission, b), 2);
  mission.turn = 2;
  mission.side = 'squad';
  assert.equal(reviveTurnsLeft(mission, b), 2);
  mission.turn = 3;
  assert.equal(reviveTurnsLeft(mission, b), 1);
  const events = heal(battle, medic, b);
  assert.equal(types(events)[0], 'healed');
  assert.ok(!types(events).includes('woke'), 'said once, as brought back');
  assert.equal((events[0] as { revived?: boolean }).revived, true);
  assert.ok(isUp(b), 'on their feet');
  assert.deepEqual([b.x, b.y], [5, 4], 'where they fell');
  assert.deepEqual([b.health, b.wounds, b.tu, b.fellOn], [REVIVE.health, {}, 30, undefined], 'with half their time units');
  assert.ok(b.energy >= 30, 'and the energy to use them');
  // and able to walk at once
  const steps = run(walk(battle, b, [tryStep(map, b.x, b.y, 0, 0)!]));
  assert.ok(types(steps).includes('step'), 'walks off');
  assert.ok(!mission.items.some((g) => g.item.kind === 'body'), 'no body left lying');

  // one whose time has run out stays dead
  harm(battle, c, null, 200, { x: 8.5, y: 8.5, z: 0.5 }, { kind: 'blast' });
  medic.x = 7;
  medic.y = 8;
  medic.tu = 60;
  mission.turn = 6;
  assert.equal(reviveTurnsLeft(mission, c), 0);
  assert.deepEqual(heal(battle, medic, c), [{ type: 'denied', reason: 'Too late: they cannot be brought back now' }]);
  // a fall in the other side's turn leaves the squad's next two whole
  const d = soldier(3, 7, 7);
  mission.units.push(d);
  mission.side = 'hostile';
  harm(battle, d, null, 200, { x: 7.5, y: 7.5, z: 0.5 }, { kind: 'blast' });
  mission.turn = 7;
  mission.side = 'squad';
  assert.equal(reviveTurnsLeft(mission, d), 2);
  mission.turn = 8;
  assert.equal(reviveTurnsLeft(mission, d), 1);
  mission.side = 'hostile';
  assert.equal(reviveTurnsLeft(mission, d), 0);
  // nor does a hostile come back
  const e = hostile(9, 2, 2);
  mission.units.push(e);
  harm(battle, e, null, 200, { x: 2.5, y: 2.5, z: 0.5 }, { kind: 'blast' });
  assert.equal(e.fellOn, undefined);
});

test('friendly fire: one of the squad close to the line of fire is warned of, with the chance; a blast catches who is near', () => {
  const map = field(16, 12);
  const shooter = soldier(0, 4, 10);
  const friend = soldier(1, 5, 6);
  const far = soldier(2, 14, 10);
  const target = hostile(9, 4, 2);
  const battle = battleOn(map, shooter, friend, far, target);
  battle.spotted.add(target.id);
  const bodies = bodiesOf(map, battle.game.mission.units);
  const body = bodies.find((b) => b.id === target.id)!;
  const odds = shotOdds(map, bodies, shooter.id, muzzleOf(map, shooter), body, 0.3);
  assert.ok(odds.struck.some((s) => s.unitId === friend.id), 'a stray round could hit the one beside the line');
  const risk = friendlyFire(battle, odds, 3);
  assert.deepEqual(risk.map((r) => r.id), [friend.id]);
  assert.ok(risk[0]!.chance! > odds.struck.find((s) => s.unitId === friend.id)!.share, 'a burst is likelier to');
  const blast = friendlyFire(battle, null, 1, { at: { x: 5, y: 6.5, z: 0 }, radius: 2 });
  assert.deepEqual(blast.map((r) => [r.id, r.inBlast, r.chance]), [[friend.id, true, null]]);
});

test('reaction fire comes from the gun in the other hand when the one in use has none, as the time kept back reckons', () => {
  const map = field();
  const a = soldier(0, 2, 4, 2);
  const foe = hostile(10, 9, 4, 6);
  const battle = battleOn(map, a, foe);
  a.hands = [makeItem(counter, 'medkit'), a.hands[0]];
  a.hand = 0;
  const events = run(walk(battle, foe, [tryStep(map, foe.x, foe.y, 0, 6)!]));
  assert.ok(events.some((e) => e.type === 'fired' && e.unitId === a.id), 'it fires');
  assert.equal(a.hand, 1, 'with the carbine, brought up');
});

test('a hostile the squad has in view is seen by whoever faces it, to react to: behind a hedge too', () => {
  const map = field();
  for (let y = 0; y < map.h; y++) map.wallW[idx(map, 8, y, 0)] = W.Hedge;
  const a = soldier(0, 2, 4, 2);
  const away = soldier(1, 2, 5, 6);
  const foe = hostile(10, 8, 4, 6);
  const battle = battleOn(map, a, away, foe);
  assert.ok(battle.spotted.has(foe.id), 'in view');
  assert.ok(!canSeeUnit(map, a, foe), 'though the hedge hides it from a clear line');
  assert.ok(seesUnit(battle, a, foe), 'it is seen by the one who faces it');
  assert.ok(!seesUnit(battle, away, foe), 'and not by the one who faces away');
});

test('a platform does not bleed, and smoke does nothing to it', () => {
  const map = field();
  const battle = battleOn(map, soldier(0, 2, 2));
  const platform: Unit = { ...soldier(5, 6, 6), kind: 'platform', name: 'Cannon platform', health: 90, stats: { ...soldier(5, 6, 6).stats, health: 90 } };
  battle.game.mission.units.push(platform);
  for (let n = 0; n < 20; n++) harm(battle, platform, null, 40, { x: 6.5, y: 6.5, z: 0.5 }, { kind: 'shot' });
  assert.deepEqual(platform.wounds, {});
  harm(battle, platform, null, 200, { x: 6.5, y: 6.5, z: 0.5 }, { kind: 'smoke' });
  assert.equal(platform.stun, 0);
});

test('kneeling: harder to make out at a distance', () => {
  const map = field(20, 10);
  const watcher = hostile(10, 1, 5, 2);
  const far = soldier(0, 12, 5);
  battleOn(map, watcher, far);
  assert.ok(canSeeUnit(map, watcher, far));
  far.kneeling = true;
  assert.ok(!canSeeUnit(map, watcher, far));
  far.x = 7;
  assert.ok(canSeeUnit(map, watcher, far), 'close up, kneeling does not hide anyone');
});

test('the motion sensor picks up what moved in the last turn, through walls, within its reach', () => {
  const map = field(20, 10);
  for (let y = 0; y < 10; y++) map.wallW[idx(map, 5, y, 0)] = 1;
  const a = soldier(0, 2, 5);
  const near = hostile(10, 8, 5);
  const far = hostile(11, 18, 5);
  const still = hostile(12, 7, 2);
  const battle = battleOn(map, a, near, far, still);
  battle.game.mission.moved = [10, 11];
  a.hands = [makeItem(counter, 'sensor'), null];
  const events = scan(battle, a);
  assert.deepEqual(events, [{ type: 'scanned', unitId: 0, blips: [{ x: 8, y: 5, z: 0 }] }]);
  assert.deepEqual(battle.blips, [{ x: 8, y: 5, z: 0 }]);
});

/* ---------- the end of a mission ---------- */

test('pulling out: only those on the landing zone go home, with what they carry and what lies there', () => {
  const map = field();
  for (let x = 1; x < 4; x++) map.floor[idx(map, x, 8, 0)] = F.Pad;
  const onPad = soldier(0, 1, 8);
  const away = soldier(1, 9, 2);
  const carried = soldier(2, 5, 5);
  const battle = battleOn(map, onPad, away, carried, hostile(10, 12, 2));
  const { mission } = battle.game;
  carried.stun = 99;
  fall(battle, carried, null, false);
  const body = mission.items.find((g) => g.item.kind === 'body')!;
  mission.items = mission.items.filter((g) => g !== body);
  onPad.hands[1] = body.item;
  mission.items.push({ x: 2, y: 8, z: 0, item: makeItem(counter, 'grenade') });
  mission.items.push({ x: 9, y: 2, z: 0, item: makeItem(counter, 'medkit') });
  mission.outcome = 'withdrawn';
  const back = recovery(mission);
  assert.deepEqual(back.home.sort(), [0, 2]);
  assert.deepEqual(back.lost, [1]);
  assert.deepEqual([back.gear.grenade, back.gear.medkit], [1, undefined]);
  const summary = summarize(mission);
  assert.deepEqual(summary.squad.map((u) => u.state), ['fit', 'left behind', 'fit']);
  assert.ok(summary.lines.some((l) => l.label === 'Operatives lost' && l.points === -20));
});

test('ranks: places at each rank for the size of the roster, filled from below by the best', () => {
  assert.deepEqual(placesFor(8).slice(2), [1, 0, 0, 0]);
  assert.deepEqual(placesFor(30).slice(2), [6, 2, 1, 1]);
  const roster: Soldier[] = Array.from({ length: 12 }, (_, id) => ({
    id, name: `S${id}`, rank: RANKS[1], stats: { timeUnits: 60, stamina: 60, health: 40, bravery: 50, reactions: 50, accuracy: 50, strength: 30, throwing: 60 },
    health: 40, kills: id, missions: 3, alive: true, squad: false, kit: { hands: [null, null], belt: [], pack: [] }, vest: 'field', base: 1,
  }));
  roster[0]!.rank = RANKS[0];
  const promoted = promote(roster, new Set([0]));
  assert.deepEqual(promoted.map((p) => [p.name, p.rank]), [['S0', 'Operative'], ['S11', 'Field lead'], ['S10', 'Team lead'], ['S9', 'Team lead']]);
  assert.deepEqual(promote(roster, new Set()), [], 'nothing more until a place falls free');
});

test('experience: a skill grows with use', () => {
  const s: Soldier = {
    id: 1, name: 'S', rank: RANKS[1], stats: { timeUnits: 60, stamina: 60, health: 40, bravery: 50, reactions: 50, accuracy: 50, strength: 30, throwing: 60 },
    health: 40, kills: 0, missions: 1, alive: true, squad: true, kit: { hands: [null, null], belt: [], pack: [] }, vest: 'field', base: 1,
  };
  const grew = learn(s, { shots: 6, hits: 4, throws: 1, reactions: 0, melee: 0, hurt: 0, nerve: 2 }, makeRng(9));
  assert.ok(grew.includes('accuracy') && grew.includes('throwing') && grew.includes('bravery'));
  assert.ok(!grew.includes('reactions'));
  assert.ok(s.stats.accuracy >= 53 && s.stats.bravery === 60);
});

test('an end turn with a fuse at nought sets it off before the hostiles move', () => {
  const map = field();
  const a = soldier(0, 1, 1);
  const foe = hostile(10, 12, 8);
  const battle = battleOn(map, a, foe);
  const grenade: Item = makeItem(counter, 'grenade');
  grenade.fuse = 0;
  battle.game.mission.items.push({ x: 6, y: 5, z: 0, item: grenade });
  const events = run(endTurn(battle));
  const blast = events.findIndex((e) => e.type === 'blast');
  const side = events.findIndex((e) => e.type === 'side');
  assert.ok(blast >= 0 && blast < side);
});

test('a save from the version before is brought up to date: kits, armour by side, the fallen as bodies', () => {
  const old = {
    version: 4, savedAt: 1, view: null,
    game: {
      version: 4, rng: 1,
      world: null,
      mission: {
        seed: 1, codename: 'Old', turn: 3, side: 'squad', map: { ...emptyMap(4, 4, 1) }, selectedId: 0, objectives: [], walkable: 1,
        outcome: null, stats: { shots: 0, hits: 0 }, lastKnown: {}, waypoints: [], edge: {},
        units: [
          { id: 0, name: 'A', rank: 'Operative', faction: 'squad', kind: 'operative', x: 1, y: 1, z: 0, facing: 0, kneeling: false,
            stats: { timeUnits: 60, stamina: 60, health: 30, bravery: 50, reactions: 50, accuracy: 60 }, tu: 60, energy: 60, health: 30, morale: 100,
            reserve: 'none', kills: 0, post: null, goal: null, soldierId: null, weapon: 'beamer', armor: 7, grenades: 2 },
          { id: 10, name: 'Skitter', rank: '', faction: 'hostile', kind: 'skitter', x: 2, y: 2, z: 0, facing: 0, kneeling: false,
            stats: { timeUnits: 60, stamina: 60, health: 20, bravery: 40, reactions: 50, accuracy: 50 }, tu: 60, energy: 60, health: 0, morale: 100,
            reserve: 'none', kills: 0, post: null, goal: null, soldierId: null, weapon: 'needler', armor: 0, grenades: 0 },
        ],
      },
    },
  };
  delete (old.game.mission.map as Partial<MapState>).smoke;
  delete (old.game.mission.map as Partial<MapState>).fire;
  const file = deserialize(JSON.stringify(old))!;
  assert.equal(file.version, 5);
  const mission = (file.game as GameState).mission;
  const [a, dead] = mission.units as [Unit, Unit];
  assert.deepEqual([a.hands[0]?.kind, a.belt.map((i) => i.kind), a.armor.front, a.vest, a.stats.strength], ['beamer', ['grenade', 'grenade'], 9, 'alloy', 30]);
  assert.deepEqual(mission.items.map((g) => g.item.kind).sort(), ['body', 'needler']);
  assert.deepEqual([dead.hands, mission.map.smoke, mission.map.fire], [[null, null], {}, {}]);
  assert.equal(mission.map.obj[0], O.None);
});
