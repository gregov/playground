/* Orders that play out over time: walking a route, firing, and the other side's fire in reply.
 *
 * Each order is a generator that yields "beats". A beat is one thing for the screen to show
 * (a step, a shot in flight, a pause) together with the events that go with it. The state changes
 * between beats, in step with what is shown: a shot is yielded while it flies, and what it hits is
 * applied when the generator is resumed. A test, or anything else with no screen, can simply run
 * a generator to its end. */

import type { Cell, Dir, FireMode, Unit, WeaponId } from '../state/types.ts';
import { type Battle, type GameEvent, denied, freeCharmed, hostilesOf, look, planMove, raiseAlarm, reserveOf, seesUnit, stepUnit } from './actions.ts';
import {
  type Flight, type Vec3, accuracyOf, bodiesOf, bodyOf, centreOf, fly, modesOf, muzzleOf, shotCost,
} from './ballistics.ts';
import { harm } from './body.ts';
import { explode, tripMines } from './explosives.ts';
import { dirTowards, idx } from './grid.ts';
import { type AmmoDef, GEAR, damageOf, gunIn, isUp, roundsIn } from './items.ts';
import { canSeeUnit } from './los.ts';
import { type Step, tryStep } from './movement.ts';
import { OBJECTS, WALLS, areFoes } from './tiles.ts';

export type Anim =
  /** A step; and whoever stepped aside for it, the other way (`swapId`). A quick one is shown at twice the pace. */
  | { kind: 'step'; unitId: number; from: Cell; to: Cell; swapId?: number; quick?: boolean }
  | { kind: 'shot'; from: Vec3; to: Vec3; hostile: boolean; beam: boolean; rocket?: boolean }
  /** Something in the air: from the hand to where it lands, rising this far above the straight line. */
  | { kind: 'throw'; from: Vec3; to: Vec3; apex: number }
  | { kind: 'hold'; seconds: number };

export interface Beat {
  events: GameEvent[];
  anim: Anim | null;
  /** Is this something the player gets to watch? A hostile moving out of sight is not. */
  seen: boolean;
}

export type Script = Generator<Beat, void, void>;

export const beat = (events: GameEvent[], anim: Anim | null = null, seen = true): Beat => ({ events, anim, seen });

/** The point to aim at to shoot at a unit. */
export function aimAt(battle: Battle, target: Unit): Vec3 {
  return centreOf(bodyOf(battle.game.mission.map, target));
}

/** The squad pulls out. Who goes home is decided by where they are: those on the landing zone, and
 *  whoever they carry (see `recovery` in mission.ts). Everyone else is left behind. */
export function withdraw(battle: Battle): GameEvent[] {
  const { mission } = battle.game;
  if (mission.outcome) return [];
  mission.outcome = 'withdrawn';
  // a hostile the squad holds is not one of the squad, and does not go home with it
  freeCharmed(mission);
  return [{ type: 'ended', outcome: 'withdrawn' }];
}

/** Applies what a shot ran into: a wound, a wall that holds or gives way, glass on the way;
 *  and for an explosive or incendiary round, what goes off where it stops. */
function strike(battle: Battle, shooter: Unit, flight: Flight, base: number, ammo: AmmoDef | null): GameEvent[] {
  const { mission } = battle.game;
  const { map } = mission;
  const events: GameEvent[] = [];
  // what the laboratories know about a kind of hostile shows in where the squad's shots land
  const edge = (victim: Unit): number => (shooter.faction === 'squad' ? mission.edge[victim.kind] ?? 1 : 1);
  const damage = Math.round(base * (0.5 + battle.rng.next()));
  const bursts = ammo?.effect === 'blast' && ammo.blast?.kind === 'he';
  let opened = false;

  for (const pane of flight.broken) {
    const walls = pane.side === 'N' ? map.wallN : map.wallW;
    const def = WALLS[walls[pane.index]!]!;
    if (!def.fragile) continue; // an earlier round of the same burst already broke it
    walls[pane.index] = def.breaksTo ?? 0;
    events.push({ type: 'smashed', at: pane.at, what: def.name });
    opened = true;
  }

  const { impact } = flight;
  if (impact.kind === 'unit' && !bursts) {
    const victim = mission.units.find((u) => u.id === impact.unitId)!;
    const kind = ammo?.effect === 'pierce' ? 'pierce' : 'shot';
    if (victim.health > 0) events.push(...harm(battle, victim, shooter, Math.round(damage * edge(victim)), flight.to, { kind, from: flight.from }));
  } else if ((impact.kind === 'wall' || impact.kind === 'object') && !bursts) {
    const store = impact.kind === 'object' ? map.obj : impact.side === 'N' ? map.wallN : map.wallW;
    const def = impact.kind === 'object' ? OBJECTS[store[impact.index]!]! : WALLS[store[impact.index]!]!;
    if (def.toughness !== undefined && damage >= def.toughness) {
      store[impact.index] = def.breaksTo ?? 0;
      events.push({ type: 'smashed', at: flight.to, what: def.name });
      opened = true;
    } else {
      events.push({ type: 'thud', at: flight.to, what: def.name });
    }
  } else if (impact.kind === 'ground' && !bursts) {
    events.push({ type: 'thud', at: flight.to, what: 'Ground' });
  }
  if (opened) events.push(...look(battle));

  // an explosive or incendiary round goes off where it stopped, a hair short of whatever stopped it
  if (ammo?.effect === 'blast' && ammo.blast && impact.kind !== 'none') {
    const back = Math.hypot(flight.to.x - flight.from.x, flight.to.y - flight.from.y, flight.to.z - flight.from.z) || 1;
    const at = {
      x: flight.to.x - ((flight.to.x - flight.from.x) / back) * 0.12,
      y: flight.to.y - ((flight.to.y - flight.from.y) / back) * 0.12,
      z: Math.max(0, flight.to.z - ((flight.to.z - flight.from.z) / back) * 0.12),
    };
    events.push(...explode(battle, shooter, at, ammo.blast));
  }
  return events;
}

/** Fires at a point: one round, or three for a burst, out of the gun in the hand the unit is using.
 *  The unit turns to face its target for free. A gun that runs dry mid-burst stops. */
export function* shoot(battle: Battle, shooter: Unit, aim: Vec3, mode: FireMode, reaction = false): Script {
  const { mission } = battle.game;
  const { map } = mission;
  const held = gunIn(shooter);
  const def = held?.gun.modes[mode];
  if (!held || !def || !isUp(shooter)) return;
  if (roundsIn(held.item) <= 0) {
    yield beat(denied('Out of ammunition: reload'));
    return;
  }
  const cost = shotCost(shooter, mode);
  if (shooter.tu < cost) {
    yield beat(denied('Not enough time units'));
    return;
  }
  shooter.tu -= cost;
  if (mission.quick) mission.quiet = 0;
  if (reaction && shooter.faction === 'squad') shooter.exp.reactions++;
  const turned: GameEvent[] = [];
  const dir = dirTowards(Math.floor(aim.x) - shooter.x, Math.floor(aim.y) - shooter.y);
  if (dir !== null && dir !== shooter.facing) {
    shooter.facing = dir;
    turned.push(...look(battle));
  }

  const gun = held.item;
  for (let round = 0; round < def.rounds; round++) {
    if (!isUp(shooter) || mission.outcome || roundsIn(gun) <= 0) break;
    const ammo = gun.clip ? GEAR[gun.clip.kind].ammo! : null;
    const base = damageOf(gun);
    if (gun.clip) {
      gun.clip.rounds--;
      if (gun.clip.rounds <= 0) gun.clip = null;
    }
    const flight = fly(map, bodiesOf(map, mission.units), shooter.id, muzzleOf(map, shooter), aim, accuracyOf(shooter, mode), battle.rng);
    if (shooter.faction === 'squad') {
      mission.stats.shots++;
      shooter.exp.shots++;
    }
    yield beat(
      [...(round === 0 ? turned : []), { type: 'fired', unitId: shooter.id, mode, weapon: gun.kind as WeaponId, reaction }],
      { kind: 'shot', from: flight.from, to: flight.to, hostile: shooter.faction === 'hostile', beam: gun.kind === 'beamer', rocket: gun.kind === 'launcher' || gun.kind === 'platformLauncher' },
    );
    const events = strike(battle, shooter, flight, base, ammo);
    const pause = events.some((e) => e.type === 'died' || e.type === 'blast') ? 0.55 : round < def.rounds - 1 ? 0.04 : 0.2;
    yield beat(events, { kind: 'hold', seconds: pause });
  }
  // Gunfire is heard: the other side knows where it came from.
  if (shooter.faction === 'squad' && isUp(shooter)) {
    mission.lastKnown[shooter.id] = { x: shooter.x, y: shooter.y, z: shooter.z, turn: mission.turn };
  }
  const alarm = raiseAlarm(battle);
  if (alarm.length > 0) yield beat(alarm, { kind: 'hold', seconds: 0.6 });
}

/** A unit's readiness to react: its reactions, scaled by how much of its time units it still has. */
export function alertness(unit: Unit): number {
  return (unit.stats.reactions * unit.tu) / unit.stats.timeUnits;
}

/** The hand a unit would take a snap shot from: the one in use, or else the other, as keeping time units back
 *  reckons (`keepCost`); null if neither holds a gun with rounds in it and the time units to fire it. */
function snapHand(unit: Unit): 0 | 1 | null {
  for (const hand of [unit.hand, unit.hand === 0 ? 1 : 0] as const) {
    const held = gunIn(unit, hand);
    if (held && roundsIn(held.item) > 0 && modesOf(unit, held.item).includes('snap') && unit.tu >= shotCost(unit, 'snap', held.item)) return hand;
  }
  return null;
}

/** Can this unit take a snap shot at that one right now: on its feet, not told to hold its fire, a gun in a hand
 *  with rounds in it, the time units for it, and the other in sight (as the squad counts it, for one of the squad:
 *  `seesUnit`)? */
function ready(battle: Battle, unit: Unit, at: Unit): boolean {
  return isUp(unit) && isUp(at) && !unit.holdFire && snapHand(unit) !== null && seesUnit(battle, unit, at);
}

/** Whether a unit is on watch: told to keep time units back for a shot, and still holding all of them. */
export function onWatch(unit: Unit): boolean {
  const kept = reserveOf(unit);
  return kept > 0 && unit.tu >= kept;
}

/** Reaction fire, as an exchange. When a unit moves in sight of one of the other side that is on watch,
 *  or more alert than it is, that one fires at it: so an operative who kept time units back shoots
 *  before a hostile walking into view can do anything, however fresh the hostile. Then the one fired at
 *  may answer, if it can see the shooter and is now the more alert of the two (a shot costs time units,
 *  and so readiness), and the exchange goes on for as long as either can. Four shots at most between two. */
function* reactions(battle: Battle, mover: Unit): Script {
  const { mission } = battle.game;
  // where they keep out of sight, nobody fires at the townspeople until the alarm
  if (mover.faction === 'civilian' && mission.kind === 'infiltration' && !mission.alarm) return;
  const watchers = mission.units
    .filter((u) => isUp(u) && areFoes(u.faction, mover.faction))
    .sort((a, b) => Number(onWatch(b)) - Number(onWatch(a)) || alertness(b) - alertness(a));
  for (const watcher of watchers) {
    if (!isUp(mover) || mission.outcome) return;
    if (!ready(battle, watcher, mover)) continue;
    let next: Unit | null = onWatch(watcher) || alertness(watcher) > alertness(mover) ? watcher : null;
    for (let shots = 0; next && shots < 4; shots++) {
      const target = next === watcher ? mover : watcher;
      // the gun in the other hand is brought up if the one in use cannot fire
      next.hand = snapHand(next) ?? next.hand;
      yield* shoot(battle, next, aimAt(battle, target), 'snap', true);
      if (!isUp(mover) || !isUp(watcher) || mission.outcome) break;
      if (ready(battle, target, next) && alertness(target) > alertness(next)) next = target;
      else if (!(ready(battle, next, target) && alertness(next) > alertness(target))) next = null;
    }
  }
}

/** The hostiles take note of an operative that any of them can see; where they keep out of sight, that is the alarm. */
export function notice(battle: Battle, operative: Unit): GameEvent[] {
  const { mission } = battle.game;
  if (!hostilesOf(mission).some((h) => canSeeUnit(mission.map, h, operative))) return [];
  mission.lastKnown[operative.id] = { x: operative.x, y: operative.y, z: operative.z, turn: mission.turn };
  return raiseAlarm(battle);
}

export interface WalkOptions {
  /** Asked after every step: return true to stop there. */
  stop?: () => boolean;
  /** Shown at twice the pace: those following someone else's lead. */
  quick?: boolean;
}

/** Walks a route, one step to a beat. Each step may set off a mine, burn whoever walks into a fire, and
 *  draw reaction fire. An operative stops by itself when a hostile comes into view or an objective is met. */
export function* walk(battle: Battle, unit: Unit, steps: readonly Step[], options: WalkOptions = {}): Script {
  const { mission } = battle.game;
  const { map } = mission;
  const seen = (c: Cell): boolean => (battle.sight.visible[idx(map, c.x, c.y, c.z)]! & 1) !== 0;
  for (const step of steps) {
    if (!isUp(unit) || mission.outcome) return;
    const from: Cell = { x: unit.x, y: unit.y, z: unit.z };
    const wasSeen = unit.faction === 'squad' || seen(from);
    const events = stepUnit(battle, unit, step.dir, step.vertical);
    if (events.some((e) => e.type === 'denied')) {
      yield beat(events, null, unit.faction === 'squad');
      return;
    }
    const to: Cell = { x: unit.x, y: unit.y, z: unit.z };
    const swapId = events.find((e) => e.type === 'swapped')?.otherId;
    yield beat(events, { kind: 'step', unitId: unit.id, from, to, swapId, ...(options.quick ? { quick: true } : {}) }, wasSeen || seen(to));
    if (unit.faction === 'hostile' && !mission.moved.includes(unit.id)) mission.moved.push(unit.id);
    if ((map.fire[idx(map, to.x, to.y, to.z)] ?? 0) > 0) {
      const burnt = harm(battle, unit, null, 6 + battle.rng.int(0, 6), { x: to.x + 0.5, y: to.y + 0.5, z: to.z + 0.3 }, { kind: 'fire' });
      yield beat(burnt, { kind: 'hold', seconds: 0.25 }, wasSeen || seen(to));
    }
    yield* tripMines(battle, unit);
    if (unit.faction === 'squad') {
      const alarm = notice(battle, unit);
      if (alarm.length > 0) yield beat(alarm, { kind: 'hold', seconds: 0.6 });
    }
    yield* reactions(battle, unit);
    if (!isUp(unit) || mission.outcome) return;
    if (unit.faction === 'squad' && events.some((e) => e.type === 'spotted' || e.type === 'objective')) return;
    if (options.stop?.()) return;
  }
}

/** Is a hostile in the squad's view now? While one is, the squad moves one at a time. */
export function hostileInView(battle: Battle): boolean {
  const { units } = battle.game.mission;
  return [...battle.spotted].some((id) => units.find((u) => u.id === id)?.faction === 'hostile');
}

/** The free cells of ground the squad has seen around a cell, nearest first by the steps between them (walls and all):
 *  where those following someone go, when that one stops. As many as asked for, at most, within a few steps. */
export function cellsAround(battle: Battle, at: Cell, count: number): Cell[] {
  const { mission } = battle.game;
  const { map } = mission;
  const taken = new Set(mission.units.filter(isUp).map((u) => idx(map, u.x, u.y, u.z)));
  const found: Cell[] = [];
  const seen = new Set([idx(map, at.x, at.y, at.z)]);
  let ring: Cell[] = [at];
  for (let depth = 0; depth < 6 && found.length < count && ring.length; depth++) {
    const next: Cell[] = [];
    for (const cell of ring) {
      for (let dir = 0; dir < 8; dir++) {
        const step = tryStep(map, cell.x, cell.y, cell.z, dir as Dir);
        if (!step || step.vertical) continue;
        const i = idx(map, step.x, step.y, step.z);
        if (seen.has(i) || (map.explored[i]! & 1) === 0) continue;
        seen.add(i);
        const c = { x: step.x, y: step.y, z: step.z };
        next.push(c);
        if (!taken.has(i)) found.push(c);
      }
    }
    ring = next;
  }
  return found.slice(0, count);
}

/** The squad on the move together, with no hostile in view: the leader walks to the cell; then each of the others,
 *  the nearest to where the leader stopped first, to a free cell of known ground near it, as far as its time units go
 *  (keeping back what it was told to). Each route is planned when its turn to walk comes, round the others where
 *  they are by then. Everyone stops where they are as soon as a hostile comes into view or an order is met, as one
 *  operative walking would; and when `stop` says so. */
export function* moveSquad(battle: Battle, leader: Unit, to: Cell, followers: readonly Unit[], options: WalkOptions = {}): Script {
  const { mission } = battle.game;
  const met = (): number => mission.objectives.filter((o) => o.done).length;
  const before = met();
  const halted = (): boolean => !!mission.outcome || hostileInView(battle) || met() !== before || !!options.stop?.();
  const plan = planMove(battle, leader, to);
  if (!plan || plan.affordable === 0) return;
  yield* walk(battle, leader, plan.steps.slice(0, plan.affordable), options);
  if (halted() || !isUp(leader)) return;
  const end: Cell = { x: leader.x, y: leader.y, z: leader.z };
  const away = (u: Unit): number => Math.max(Math.abs(u.x - end.x), Math.abs(u.y - end.y)) + Math.abs(u.z - end.z) * 4;
  const claimed = new Set<number>();
  for (const unit of [...followers].sort((a, b) => away(a) - away(b))) {
    // one already beside where the leader stopped stays where it is
    if (!isUp(unit) || away(unit) <= 1) continue;
    // the free cells near the leader, nearest first, that nobody before it has gone for
    const spots = cellsAround(battle, end, followers.length + 6).filter((c) => !claimed.has(idx(mission.map, c.x, c.y, c.z)));
    for (const spot of spots) {
      const route = planMove(battle, unit, spot);
      if (!route || route.affordable === 0) continue;
      claimed.add(idx(mission.map, spot.x, spot.y, spot.z));
      yield* walk(battle, unit, route.steps.slice(0, route.affordable), { ...options, quick: true });
      break;
    }
    if (halted()) return;
  }
}