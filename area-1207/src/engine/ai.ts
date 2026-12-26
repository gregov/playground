/* The other side's turn. A hostile with nobody in sight patrols, stands guard, or goes to where an
 * operative was last seen or heard. One with a target picks the place to fight from by weighing,
 * for each cell it could reach, how well it could shoot from there against how well it could be
 * shot at there, and whether the cell is outside its target's field of view. Two tempers use the
 * same sums with different weights: the skitter works round the flank, the warder fires from
 * cover and steps back out of sight.
 *
 * Also here: the round itself (squad, then hostiles, then the squad again) and panic. */

import type { Cell, Dir, Faction, FireMode, Unit } from '../state/types.ts';
import {
  type Battle, type GameEvent, hostilesOf, look, planMove, raiseAlarm, reachOf, shutHatches, squadOf, turnUnit,
} from './actions.ts';
import { type Body, accuracyOf, bodiesOf, bodyOf, modeOf, modesOf, muzzleOf, roughChance, shotCost } from './ballistics.ts';
import { senior, startOfTurn } from './body.ts';
import { type Script, aimAt, beat, notice, shoot, walk } from './combat.ts';
import { burnFuses } from './explosives.ts';
import { cellOf, dirTowards, turnSteps } from './grid.ts';
import { passRound } from './hazards.ts';
import { gunIn, isUp, roundsIn } from './items.ts';
import { dropHands, reload } from './kit.ts';
import { canSeeUnit, inViewCone } from './los.ts';
import type { Step } from './movement.ts';
import { OFFICER } from './ranks.ts';
import { levelOf } from './levels.ts';
import { hostilePsi, releaseControl } from './psi.ts';
import { COST, areFoes } from './tiles.ts';

interface Temper {
  /** How much a good shot is worth. */
  boldness: number;
  /** How much being shot at is feared. */
  caution: number;
  /** How much a place the target is not looking at is worth. */
  flanking: number;
  /** How far from its post it will go, in cells. */
  leash: number;
  /** Does it walk the site when nothing is happening? Otherwise it stands guard. */
  patrols: boolean;
}

const TEMPERS: Record<'skitter' | 'warder' | 'drifter', Temper> = {
  skitter: { boldness: 1, caution: 0.45, flanking: 0.5, leash: Infinity, patrols: true },
  warder: { boldness: 0.85, caution: 1.1, flanking: 0.1, leash: 9, patrols: false },
  // a drifter comes over the top of cover: bold, and keen on a place its target is not looking at
  drifter: { boldness: 1.1, caution: 0.6, flanking: 0.7, leash: Infinity, patrols: true },
};

const temperOf = (unit: Unit): Temper => TEMPERS[unit.kind === 'warder' || unit.kind === 'drifter' ? unit.kind : 'skitter'];
const apart = (a: Cell, b: Cell): number => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) + Math.abs(a.z - b.z) * 2;
const isSeen = (battle: Battle, unit: Unit): boolean => unit.faction === 'squad' || battle.spotted.has(unit.id);

/** The units of the other side that anyone on this side can see. What one sees, all know. Where they keep out of
 *  sight, in a town where one of their outposts is hidden, they leave the townspeople be until the alarm. */
export function foesInSight(battle: Battle, side: Faction): Unit[] {
  const { mission } = battle.game;
  const own = mission.units.filter((u) => u.faction === side && isUp(u));
  const covert = mission.kind === 'infiltration' && !mission.alarm;
  return mission.units.filter(
    (foe) => areFoes(side, foe.faction) && !(covert && foe.faction === 'civilian') && isUp(foe) && own.some((u) => canSeeUnit(mission.map, u, foe)),
  );
}

/** The others on the unit's side, whom it will not fire through. */
const friendsOf = (battle: Battle, unit: Unit): Set<number> =>
  new Set(battle.game.mission.units.filter((u) => u !== unit && u.faction === unit.faction && isUp(u)).map((u) => u.id));

/** Has the unit a gun in hand with something in it? */
const armed = (unit: Unit): boolean => {
  const held = gunIn(unit);
  return held !== null && roundsIn(held.item) > 0;
};

interface ShotChoice {
  foe: Unit;
  mode: FireMode;
  /** Chance that at least one round hits. */
  value: number;
}

/** The best shot a unit can pay for right now. */
function bestShot(battle: Battle, unit: Unit, foes: readonly Unit[]): ShotChoice | null {
  const { map, units } = battle.game.mission;
  const bodies = bodiesOf(map, units);
  const from = muzzleOf(map, unit);
  const friends = friendsOf(battle, unit);
  let best: ShotChoice | null = null;
  if (!armed(unit)) return null;
  for (const foe of foes) {
    const target = bodies.find((b) => b.id === foe.id);
    if (!target) continue;
    for (const mode of modesOf(unit)) {
      if (shotCost(unit, mode) > unit.tu) continue;
      const each = roughChance(map, bodies, unit.id, from, target, accuracyOf(unit, mode), friends);
      const value = 1 - (1 - each) ** modeOf(unit, mode)!.rounds;
      if (!best || value > best.value + 0.001) best = { foe, mode, value };
    }
  }
  return best;
}

/** How good a cell is to fight from. Higher is better. */
function rate(battle: Battle, unit: Unit, cell: Cell, cost: number, foes: readonly Unit[], bodies: readonly Body[]): number {
  const { map } = battle.game.mission;
  const temper = temperOf(unit);
  const self = bodyOf(map, unit, cell);
  const others = bodies.map((b) => (b.id === unit.id ? self : b));
  const from = muzzleOf(map, unit, cell);
  const friends = friendsOf(battle, unit);
  let shot = 0;
  let threat = 0;
  let target: Unit | null = null;
  for (const foe of foes) {
    const foeBody = others.find((b) => b.id === foe.id);
    if (!foeBody) continue;
    // a shot past one of its own is no shot: a place to fight from is one with a clear line
    const mine = armed(unit) ? roughChance(map, others, unit.id, from, foeBody, accuracyOf(unit, modesOf(unit)[0] ?? 'snap'), friends) : 0;
    if (mine > shot) {
      shot = mine;
      target = foe;
    }
    threat += roughChance(map, others, foe.id, muzzleOf(map, foe), self, accuracyOf(foe, modesOf(foe)[0] ?? 'snap'));
  }
  let score = shot * temper.boldness - threat * temper.caution * levelOf(battle.game.mission.level).caution - (cost / unit.stats.timeUnits) * 0.2;
  if (target && !inViewCone(target, cell.x, cell.y)) score += temper.flanking * (shot > 0.05 ? 1 : 0.2);
  if (unit.post && Number.isFinite(temper.leash)) score -= Math.max(0, apart(cell, unit.post) - temper.leash) * 0.15;
  return score;
}

/** The cells a unit could reach while keeping back some time units, with the cost of each. A sample, if there are many. */
function candidates(battle: Battle, unit: Unit, keep: number, most: number): { cell: Cell; cost: number }[] {
  const { map } = battle.game.mission;
  const reach = reachOf(battle, unit, keep);
  const list: { cell: Cell; cost: number }[] = [];
  for (let i = 0; i < reach.length; i++) {
    if (reach[i]! > 0) list.push({ cell: cellOf(map, i), cost: reach[i]! });
  }
  if (list.length > most) battle.rng.shuffle(list).length = most;
  list.push({ cell: { x: unit.x, y: unit.y, z: unit.z }, cost: 0 });
  return list;
}

function stepsWithin(steps: readonly Step[], budget: number): Step[] {
  const taken: Step[] = [];
  for (const step of steps) {
    budget -= step.cost;
    if (budget < 0) break;
    taken.push(step);
  }
  return taken;
}

/** A route to a cell or, if someone is standing on it, to one of the cells beside it. */
function routeNear(battle: Battle, unit: Unit, goal: Cell): Step[] | null {
  for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]] as const) {
    const plan = planMove(battle, unit, { x: goal.x + dx, y: goal.y + dy, z: goal.z });
    if (plan) return plan.steps;
  }
  return null;
}

/** With a target: go to the best place to fight from, fire while it is worth it, then get out of sight if cautious.
 *  A unit whose gun is empty puts a fresh charge in it first; one with nothing to fire keeps its distance. */
function* fight(battle: Battle, unit: Unit, foes: readonly Unit[]): Script {
  const { mission } = battle.game;
  const { map } = mission;
  const temper = temperOf(unit);
  if (!armed(unit) && gunIn(unit)) {
    const events = reload(battle, unit);
    if (!events.some((e) => e.type === 'denied')) yield beat(events, { kind: 'hold', seconds: isSeen(battle, unit) ? 0.3 : 0 }, isSeen(battle, unit));
  }
  if (!armed(unit)) {
    yield* backAway(battle, unit, foes);
    return;
  }
  const cheapest = Math.min(...modesOf(unit).map((mode) => shotCost(unit, mode)));

  const bodies = bodiesOf(map, mission.units);
  let best = { cell: { x: unit.x, y: unit.y, z: unit.z } as Cell, score: -Infinity };
  let here = -Infinity;
  for (const { cell, cost } of candidates(battle, unit, cheapest, 48)) {
    const score = rate(battle, unit, cell, cost, foes, bodies);
    if (cost === 0) here = score;
    if (score > best.score) best = { cell, score };
  }
  if (best.score > here + 0.05) {
    const plan = planMove(battle, unit, best.cell);
    if (plan) yield* walk(battle, unit, stepsWithin(plan.steps, unit.tu - cheapest));
  }

  // It knows where they are, whichever way the walk left it facing: firing turns it to its target.
  const known = (): Unit[] => [...new Set([...foes, ...foesInSight(battle, unit.faction)])].filter(isUp);
  for (let shots = 0; shots < 4; shots++) {
    if (!isUp(unit) || mission.outcome) return;
    if (!armed(unit) && gunIn(unit)) {
      const events = reload(battle, unit);
      if (events.some((e) => e.type === 'denied')) break;
      yield beat(events, { kind: 'hold', seconds: isSeen(battle, unit) ? 0.3 : 0 }, isSeen(battle, unit));
    }
    const choice = bestShot(battle, unit, known());
    if (!choice || choice.value < 0.08) break;
    yield* shoot(battle, unit, aimAt(battle, choice.foe), choice.mode);
  }
  if (!isUp(unit) || mission.outcome) return;

  // A cautious unit with time units to spare steps back to where it is hardest to hit.
  const still = known();
  if (temper.caution >= 1 && still.length > 0 && unit.tu >= 8) {
    const now = bodiesOf(map, mission.units);
    const danger = (cell: Cell): number => {
      const self = bodyOf(map, unit, cell);
      const others = now.map((b) => (b.id === unit.id ? self : b));
      return still.reduce((sum, foe) => sum + roughChance(map, others, foe.id, muzzleOf(map, foe), self, accuracyOf(foe, modesOf(foe)[0] ?? 'snap')), 0);
    };
    const exposed = danger(unit);
    let safest = { cell: null as Cell | null, danger: exposed - 0.15 };
    for (const { cell, cost } of candidates(battle, unit, 0, 30)) {
      if (cost === 0 || (unit.post && apart(cell, unit.post) > temper.leash)) continue;
      const d = danger(cell);
      if (d < safest.danger) safest = { cell, danger: d };
    }
    if (safest.cell) {
      const plan = planMove(battle, unit, safest.cell);
      if (plan) yield* walk(battle, unit, stepsWithin(plan.steps, unit.tu));
    }
  }
  if (!isUp(unit)) return;

  // Whatever is left, it ends the turn looking at the nearest threat: that is what makes reaction fire possible.
  const nearest = [...still].sort((a, b) => apart(unit, a) - apart(unit, b))[0];
  const facing = nearest ? dirTowards(nearest.x - unit.x, nearest.y - unit.y) : null;
  if (facing !== null) yield* face(battle, unit, facing);
}

/** Turns to face a way, if it has the time units for it; if not, it stays as it is. Asking, and being refused,
 *  is for the squad: a refusal on the other side's turn would show the player a message about nothing they did. */
function* face(battle: Battle, unit: Unit, dir: Dir): Script {
  if (dir === unit.facing || unit.tu < turnSteps(unit.facing, dir) * COST.turn) return;
  yield beat(turnUnit(battle, unit, dir), null, isSeen(battle, unit));
}

/** With nothing to fire: get as far as it can from the nearest threat. */
function* backAway(battle: Battle, unit: Unit, foes: readonly Cell[]): Script {
  if (foes.length === 0) return;
  const nearest = (cell: Cell): number => Math.min(...foes.map((f) => apart(cell, f)));
  let far = { cell: null as Cell | null, dist: nearest(unit) };
  for (const { cell } of candidates(battle, unit, 0, 40)) {
    const d = nearest(cell);
    if (d > far.dist) far = { cell, dist: d };
  }
  const plan = far.cell ? planMove(battle, unit, far.cell) : null;
  if (plan) yield* walk(battle, unit, stepsWithin(plan.steps, unit.tu));
}

/** With nobody in sight: head for where an operative was last known to be, or patrol, or stand guard.
 *  `start` is what the unit had when its turn began: a walk of several legs keeps back a share of that, not of
 *  whatever the last leg left. */
function* roam(battle: Battle, unit: Unit, start: number): Script {
  const { mission } = battle.game;
  const temper = temperOf(unit);
  const sightings = Object.values(mission.lastKnown)
    .filter((s) => mission.turn - s.turn <= 8 && (temper.patrols || !unit.post || apart(s, unit.post) <= temper.leash + 3))
    .sort((a, b) => apart(unit, a) - apart(unit, b));
  const sighting = sightings[0];

  let goal: Cell | null = null;
  if (sighting) {
    if (apart(unit, sighting) <= 1) {
      // been there, nobody home: forget it
      for (const [id, s] of Object.entries(mission.lastKnown)) if (s === sighting) delete mission.lastKnown[Number(id)];
    } else goal = sighting;
  }
  if (!goal && temper.patrols && unit.post && mission.waypoints.length > 0) {
    // a patrol from a post: out to one of the places on its round, and home again
    if (!unit.goal || apart(unit, unit.goal) <= 1) unit.goal = apart(unit, unit.post) <= 1 ? battle.rng.pick(mission.waypoints) : unit.post;
    goal = unit.goal;
  }
  if (!goal && temper.patrols && mission.waypoints.length > 0) {
    if (!unit.goal || apart(unit, unit.goal) <= 1) unit.goal = battle.rng.pick(mission.waypoints);
    goal = unit.goal;
  }
  if (!goal) {
    // on guard: look somewhere else now and then
    if (battle.rng.chance(0.5)) yield* face(battle, unit, ((unit.facing + (battle.rng.chance(0.5) ? 2 : 6)) % 8) as Dir);
    return;
  }
  const route = routeNear(battle, unit, goal);
  if (!route) {
    unit.goal = null;
    return;
  }
  // Not all of its time units: what is kept back is what it reacts with.
  const keep = Math.ceil(start * (sighting ? 0.35 : 0.5));
  yield* walk(battle, unit, stepsWithin(route, unit.tu - keep), { stop: () => foesInSight(battle, unit.faction).length > 0 });
}

function* act(battle: Battle, unit: Unit): Script {
  const { mission } = battle.game;
  const start = unit.tu;
  for (let round = 0; round < 3; round++) {
    if (!isUp(unit) || mission.outcome) return;
    const foes = foesInSight(battle, unit.faction);
    for (const foe of foes) mission.lastKnown[foe.id] = { x: foe.x, y: foe.y, z: foe.z, turn: mission.turn };
    if (foes.length > 0) {
      const alarm = raiseAlarm(battle);
      if (alarm.length > 0) yield beat(alarm, { kind: 'hold', seconds: 0.6 });
      yield* fight(battle, unit, foes);
      return;
    }
    const before = unit.tu;
    yield* roam(battle, unit, start);
    if (unit.tu === before) return; // it did not move: nothing more to do
  }
}

export function* hostileTurn(battle: Battle): Script {
  for (const unit of hostilesOf(battle.game.mission)) {
    if (battle.game.mission.outcome) return;
    yield* act(battle, unit);
  }
}

/** The people of a town, after the hostiles have moved: anyone who can see one of them, or is near smoke, runs from
 *  it, as far as they can; the others stay where they are, or wander a step or two. Where the others keep out of sight,
 *  nobody knows to run from them until the alarm. */
export function* civilianTurn(battle: Battle): Script {
  const { mission } = battle.game;
  const { map } = mission;
  const people = mission.units.filter((u) => u.faction === 'civilian' && isUp(u));
  if (people.length === 0) return;
  startOfTurn(battle, 'civilian');
  const hostiles = mission.kind === 'infiltration' && !mission.alarm ? [] : hostilesOf(mission);
  const smoke = Object.keys(map.smoke).map((k) => cellOf(map, Number(k)));
  for (const person of people) {
    if (mission.outcome || !isUp(person)) continue;
    const seen: Cell[] = hostiles.filter((h) => canSeeUnit(map, person, h) || apart(person, h) <= 3);
    seen.push(...smoke.filter((c) => c.z === person.z && apart(person, c) <= 4));
    if (seen.length > 0) yield* backAway(battle, person, seen);
    else if (battle.rng.chance(0.3)) {
      const options = candidates(battle, person, 0, 8);
      const pick = options.length > 0 ? battle.rng.pick(options) : null;
      const plan = pick ? planMove(battle, person, pick.cell) : null;
      if (plan) yield* walk(battle, person, stepsWithin(plan.steps, Math.floor(person.tu / 2)));
    }
  }
}

/** Units whose morale has broken may lose their turn: they freeze, run, or fire at nothing. An officer
 *  on the ground makes it less likely, the more so the higher the rank. One whose nerve holds learns from it. */
function* panicPhase(battle: Battle, side: Faction): Script {
  const { mission } = battle.game;
  const rank = side === 'squad' ? senior(mission) : 0;
  const steadied = rank >= OFFICER ? (rank - 1) * 0.04 : 0;
  for (const unit of mission.units.filter((u) => u.faction === side && isUp(u))) {
    if (mission.outcome) return;
    if (!isUp(unit) || unit.morale >= 50 || unit.kind === 'platform') continue;
    const chance = Math.max(0.02, 0.1 + ((50 - unit.morale) / 50) * (1 - unit.stats.bravery / 140) - steadied);
    if (!battle.rng.chance(chance)) {
      if (unit.faction === 'squad') unit.exp.nerve++;
      continue;
    }
    const seen = isSeen(battle, unit);
    const roll = battle.rng.next();
    const how: Extract<GameEvent, { type: 'panic' }>['how'] = roll < 0.4 ? 'freezes' : roll < 0.75 ? 'runs' : 'fires wildly';
    yield beat([{ type: 'panic', unitId: unit.id, how }], { kind: 'hold', seconds: seen ? 0.7 : 0 }, seen);

    const enemies = mission.units.filter((u) => areFoes(u.faction, side) && isUp(u));
    if (how === 'runs') {
      // what is in hand is let go of first
      dropHands(mission, unit);
      if (enemies.length > 0) yield* backAway(battle, unit, enemies);
    } else if (how === 'fires wildly' && armed(unit)) {
      const mode: FireMode = modesOf(unit).includes('auto') ? 'auto' : 'snap';
      for (let n = 0; n < 2 && isUp(unit) && armed(unit) && unit.tu >= shotCost(unit, mode); n++) {
        const angle = battle.rng.next() * Math.PI * 2;
        const reach = 4 + battle.rng.next() * 5;
        const aim = { x: unit.x + 0.5 + Math.cos(angle) * reach, y: unit.y + 0.5 + Math.sin(angle) * reach, z: unit.z + 0.5 };
        yield* shoot(battle, unit, aim, mode);
      }
    }
    if (isUp(unit)) {
      unit.tu = 0;
      unit.morale = Math.min(100, unit.morale + 25);
    }
  }
}

/** Rounds with no contact before the others leave their posts and come looking. */
const PATIENCE = 2;

/** Quick mode. Counts the rounds in which nothing happens. After a few, every hostile leaves its post and knows where the squad
 *  is, so that nobody has to be hunted for. Not where they do not know yet that the squad is there. */
function hunt(battle: Battle): GameEvent[] {
  const { mission } = battle.game;
  if (!mission.quick || (mission.kind === 'infiltration' && !mission.alarm)) return [];
  const contact = foesInSight(battle, 'squad').some((u) => u.faction === 'hostile') || foesInSight(battle, 'hostile').some((u) => u.faction === 'squad');
  mission.quiet = contact ? 0 : (mission.quiet ?? 0) + 1;
  if (mission.quiet < PATIENCE) return [];
  for (const unit of hostilesOf(mission)) unit.post = null;
  for (const unit of squadOf(mission)) mission.lastKnown[unit.id] = { x: unit.x, y: unit.y, z: unit.z, turn: mission.turn };
  return mission.quiet === PATIENCE ? [{ type: 'hunt' }] : [];
}

/** The squad has finished. Fuses burn down; the hostiles take their turn, and fuses burn down again;
 *  fires and smoke move on by a round; then a new turn starts for the squad. */
export function* endTurn(battle: Battle): Script {
  const { mission } = battle.game;
  if (mission.outcome || mission.side !== 'squad') return;
  yield* burnFuses(battle);
  if (mission.outcome) return;
  mission.side = 'hostile';
  mission.moved = [];
  const events: GameEvent[] = [{ type: 'side', side: 'hostile' }, ...releaseControl(battle)];
  if (shutHatches(battle)) events.push({ type: 'door', open: false, hatch: true }, ...look(battle));
  events.push(...startOfTurn(battle, 'hostile'), ...hunt(battle), ...hostilePsi(battle));
  yield beat(events, { kind: 'hold', seconds: 0.4 });
  if (mission.outcome) return;
  yield* panicPhase(battle, 'hostile');
  yield* hostileTurn(battle);
  if (mission.outcome) return;
  yield* civilianTurn(battle);
  if (mission.outcome) return;
  yield* burnFuses(battle);
  if (mission.outcome) return;

  mission.side = 'squad';
  mission.turn++;
  battle.blips = [];
  const round = passRound(battle);
  const start = startOfTurn(battle, 'squad');
  yield beat([{ type: 'newTurn', turn: mission.turn }, ...round, ...start, ...look(battle)], { kind: 'hold', seconds: 0.2 });
  if (mission.outcome) return;
  yield* panicPhase(battle, 'squad');
  for (const operative of squadOf(mission)) {
    const alarm = notice(battle, operative);
    if (alarm.length > 0) yield beat(alarm, { kind: 'hold', seconds: 0.6 });
  }
}
