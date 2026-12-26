/* The single things a unit can do: step, turn, kneel, work a door. Each one checks that it is
 * allowed, pays its time units, changes the state, and returns a list of events for the screen and
 * the speakers. Orders that take several of these, with gunfire in between, are in combat.ts. */

import type { BodyPart, Cell, Dir, Faction, FireMode, GameState, ItemKind, Mission, ObjectiveId, Unit, WeaponId } from '../state/types.ts';
import { type Rng, bindRng } from '../state/rng.ts';
import { type Vec3, shotCost } from './ballistics.ts';
import { dirTowards, edgeWall, idx, inBounds, opposite, turnSteps } from './grid.ts';
import { canFly, isUp } from './items.ts';
import { type Sight, canSeeUnit, inViewCone, makeSight, tooDark, updateSight } from './los.ts';
import { type Step, affordableSteps, energyCost, findPath, findReach, standable, tryLift, tryStep } from './movement.ts';
import { knowTheWayOut, objectiveCell, objectiveMet } from './mission.ts';
import { COST, F, FLOORS, OBJECTS, type Surface, WALLS } from './tiles.ts';

export type GameEvent =
  /** `surface` is what was stepped on: none for a step in the open air, flying. */
  | { type: 'step'; unitId: number; surface: Surface | null }
  /** A townsperson stepped aside for a squad member: they traded places. */
  | { type: 'swapped'; unitId: number; otherId: number }
  | { type: 'turn'; unitId: number }
  | { type: 'kneel'; unitId: number; kneeling: boolean }
  | { type: 'door'; open: boolean; hatch: boolean }
  | { type: 'denied'; reason: string }
  | { type: 'revealed'; cells: number }
  | { type: 'objective'; id: ObjectiveId; text: string; at?: Cell }
  /** The last of them is down, and what is still to be found keeps the mission going: `text` is that order. */
  | { type: 'cleared'; text: string }
  /** Quick mode: nothing has happened for a while: the others come looking for the squad. */
  | { type: 'hunt' }
  /** A hostile has come into the squad's view. */
  | { type: 'spotted'; unitId: number }
  | { type: 'fired'; unitId: number; mode: FireMode; weapon: WeaponId; reaction: boolean }
  /** A hit: health lost, or stun taken if `stun` is set; and the wound it left, if it left one. */
  | { type: 'hit'; unitId: number; by: number; damage: number; at: Vec3; stun?: boolean; wound?: BodyPart }
  | { type: 'died'; unitId: number; by: number }
  /** Knocked out, and come round again. */
  | { type: 'out'; unitId: number; by: number }
  | { type: 'woke'; unitId: number }
  /** Wounds bleeding at the start of a turn. */
  | { type: 'bleed'; unitId: number; damage: number }
  /** Something moved from one place to another, a gun reloaded, an explosive primed or armed. */
  | { type: 'handled'; unitId: number; kind: ItemKind; what: 'moved' | 'picked' | 'dropped' | 'reloaded' | 'primed' }
  /** A blow, landed or not. */
  | { type: 'struck'; unitId: number; targetId: number; hit: boolean }
  | { type: 'healed'; unitId: number; patient: number; parts: BodyPart[]; revived?: boolean }
  /** The motion sensor's sweep: where something moved. */
  | { type: 'scanned'; unitId: number; blips: Cell[] }
  | { type: 'ignited'; at: Vec3 }
  | { type: 'smoked'; at: Vec3 }
  /** A primed charge or an armed mine went off on its own. */
  | { type: 'tripped'; at: Vec3 }
  /** A shot stopped by something that held, and by something that did not. */
  | { type: 'thud'; at: Vec3; what: string }
  | { type: 'smashed'; at: Vec3; what: string }
  /** Something has left someone's hand, and fallen short if it hit something on the way; and an explosion. */
  | { type: 'thrown'; unitId: number; short: boolean; kind: ItemKind }
  | { type: 'blast'; at: Vec3 }
  | { type: 'panic'; unitId: number; how: 'freezes' | 'runs' | 'fires wildly' }
  /** A mind pushed at another, with a psi lens or by one of theirs: to break its nerve, or to take it over. */
  | { type: 'psi'; unitId: number; target: number; how: 'panic' | 'control'; success: boolean }
  /** Those the squad took over go back to the other side. */
  | { type: 'released'; unitIds: number[] }
  /** An outpost hidden in a town: they know the squad is there, and the whole garrison comes hunting. */
  | { type: 'alarm' }
  /** The turn passes to the other side, and comes back. */
  | { type: 'side'; side: Faction }
  | { type: 'newTurn'; turn: number }
  | { type: 'ended'; outcome: 'won' | 'lost' | 'withdrawn' };

/** A game being played: the saved state, plus what is worked out from it and never saved. */
export interface Battle {
  game: GameState;
  sight: Sight;
  /** The game's dice. Its state is the `rng` field of the saved game. */
  rng: Rng;
  /** Everyone not of the squad that it can see right now, by id: hostiles and townspeople. */
  spotted: Set<number>;
  /** What the motion sensor picked up this turn: shown until the turn ends. */
  blips: Cell[];
}

export interface MovePlan {
  steps: Step[];
  /** Time units to get up first, if the unit is kneeling. */
  standCost: number;
  /** Time units for the whole route, standing up included. */
  total: number;
  /** How many of the steps the unit can pay for right now, keeping back what it has been told to reserve. */
  affordable: number;
  /** Whether energy, not time units, is what stops the route short. */
  tired: boolean;
}

export function openBattle(game: GameState): Battle {
  const battle: Battle = { game, sight: makeSight(game.mission.map), rng: bindRng(game), spotted: new Set(), blips: [] };
  knowTheWayOut(game.mission.map);
  look(battle);
  return battle;
}

export function selectedUnit(mission: Mission): Unit | undefined {
  return mission.units.find((u) => u.id === mission.selectedId && u.faction === 'squad' && isUp(u));
}

/** The operatives on their feet: not dead, not knocked out. */
export function squadOf(mission: Mission): Unit[] {
  return mission.units.filter((u) => u.faction === 'squad' && isUp(u));
}

export function hostilesOf(mission: Mission): Unit[] {
  return mission.units.filter((u) => u.faction === 'hostile' && isUp(u));
}

export const denied = (reason: string): GameEvent[] => [{ type: 'denied', reason }];

/** Ends the mission if one side has nobody left on its feet. In the classic game, with the last of them down but their
 *  power source (or their control room) not found yet, it goes on instead, with nobody to fight, until it is. */
export function checkOutcome(battle: Battle): GameEvent[] {
  const { mission } = battle.game;
  if (mission.outcome) return [];
  if (squadOf(mission).every((u) => u.charmed)) mission.outcome = 'lost';
  else if (hostilesOf(mission).length === 0) {
    const open = mission.quick ? undefined : mission.objectives.find((o) => o.id === 'core' && !o.done);
    if (open) {
      if (mission.cleared) return [];
      mission.cleared = true;
      return [{ type: 'cleared', text: open.text }];
    }
    mission.outcome = 'won';
  }
  // whatever the end, those the squad took over are theirs again
  if (mission.outcome) freeCharmed(mission);
  return mission.outcome ? [{ type: 'ended', outcome: mission.outcome }] : [];
}

/** Those the squad took over go back to their own side, and out of its hands if one was selected: at the end of
 *  the squad's turn, and when the mission ends, however it ends. Returns their ids. */
export function freeCharmed(mission: Mission): number[] {
  const freed = mission.units.filter((u) => u.charmed);
  for (const unit of freed) {
    unit.charmed = false;
    unit.faction = 'hostile';
    // what the squad told it does not go with it
    delete unit.holdFire;
  }
  if (freed.some((u) => u.id === mission.selectedId)) mission.selectedId = squadOf(mission)[0]?.id ?? null;
  return freed.map((u) => u.id);
}

/** In a town where one of their outposts is hidden they keep to their posts and their rounds, until something gives the
 *  squad away: one of them sees someone of the squad, a gun is fired, something goes off. Then they all come hunting,
 *  knowing where everyone of the squad is. Once only; nothing on any other mission. */
export function raiseAlarm(battle: Battle): GameEvent[] {
  const { mission } = battle.game;
  if (mission.kind !== 'infiltration' || mission.alarm || mission.outcome) return [];
  mission.alarm = true;
  for (const unit of mission.units) {
    if (unit.faction !== 'hostile') continue;
    unit.post = null;
    unit.goal = null;
  }
  for (const unit of squadOf(mission)) mission.lastKnown[unit.id] = { x: unit.x, y: unit.y, z: unit.z, turn: mission.turn };
  return [{ type: 'alarm' }];
}

/** Does one unit see another, to react to it or push at it with the psi lens? With a clear line to it; or, for one of
 *  the squad, when the squad has it in view (as `look` counts it: through a hedge, on a roof that is in view) and it is
 *  in front of them, within their sight and not lost in the dark. */
export function seesUnit(battle: Battle, viewer: Unit, target: Unit): boolean {
  const { map } = battle.game.mission;
  if (canSeeUnit(map, viewer, target)) return true;
  return viewer.faction === 'squad' && battle.spotted.has(target.id) && inViewCone(viewer, target.x, target.y)
    && !tooDark(map, viewer, target.x, target.y, target.z);
}

/** Refreshes what the squad sees: new ground, hostiles coming into view, objectives met. */
export function look(battle: Battle): GameEvent[] {
  const { mission } = battle.game;
  const events: GameEvent[] = [];
  const revealed = updateSight(mission, battle.sight);
  if (revealed > 0) events.push({ type: 'revealed', cells: revealed });

  // everyone the squad can see is drawn; only a hostile coming into view is news
  const inView = new Set<number>();
  for (const unit of mission.units) {
    if (unit.faction === 'squad' || !isUp(unit)) continue;
    if ((battle.sight.visible[idx(mission.map, unit.x, unit.y, unit.z)]! & 1) === 0) continue;
    inView.add(unit.id);
    if (unit.faction === 'hostile' && !battle.spotted.has(unit.id)) events.push({ type: 'spotted', unitId: unit.id });
  }
  battle.spotted = inView;

  for (const objective of mission.objectives) {
    if (objective.done || !objectiveMet(mission, objective.id)) continue;
    objective.done = true;
    const at = objectiveCell(mission, objective.id);
    if (at) objective.at = at;
    events.push({ type: 'objective', id: objective.id, text: objective.text, ...(at ? { at } : {}) });
  }
  // the site searched once the fight is over: what was still to be found, found, ends it
  if (mission.cleared) events.push(...checkOutcome(battle));
  return events;
}

/** Does a unit standing here step aside for this mover? Townspeople do, for the squad: they trade places. */
const givesWay = (mover: Unit, other: Unit): boolean => mover.faction === 'squad' && other.faction === 'civilian';

/** The cells a route has to go round: the unit's own side, and the other side where it can be seen.
 *  A hostile the squad cannot see does not count, or routes would give its position away. A townsperson
 *  the squad can see is gone through instead, for the price of trading places (see `knownGivers`). */
function knownBlockers(battle: Battle, mover: Unit): (x: number, y: number, z: number) => boolean {
  const { mission } = battle.game;
  return (x, y, z) =>
    mission.units.some(
      (u) =>
        u !== mover && isUp(u) && u.x === x && u.y === y && u.z === z && !givesWay(mover, u) &&
        (u.faction === mover.faction || mover.faction === 'hostile' || battle.spotted.has(u.id)),
    );
}

/** The cells on a route whose occupant will step aside: the townspeople the squad can see. */
function knownGivers(battle: Battle, mover: Unit): ((x: number, y: number, z: number) => boolean) | undefined {
  if (mover.faction !== 'squad') return undefined;
  const { mission } = battle.game;
  return (x, y, z) =>
    mission.units.some((u) => isUp(u) && u.x === x && u.y === y && u.z === z && givesWay(mover, u) && battle.spotted.has(u.id));
}

/** Time units a walking order must leave the unit with: enough for that kind of shot with the gun in the hand
 *  in use, or else with the one in the other hand. With a medkit or a grenade in hand and no gun in the other
 *  that takes that kind of shot, nothing is kept back, rather than everything. */
export function reserveOf(unit: Unit): number {
  if (unit.reserve === 'none') return 0;
  const cost = keepCost(unit, unit.reserve);
  return Number.isFinite(cost) ? cost : 0;
}

/** What keeping time back for a kind of shot comes to: its price with the gun in the hand in use, or else with the
 *  one in the other hand; Infinity if neither takes that kind of shot. */
export function keepCost(unit: Unit, mode: FireMode): number {
  return [unit.hand, unit.hand === 0 ? 1 : 0].map((n) => shotCost(unit, mode, unit.hands[n])).find(Number.isFinite) ?? Infinity;
}

/** Whether there is a kind of shot the unit could keep time back for with what it has left. */
export function canKeep(unit: Unit): boolean {
  return (['snap', 'aimed', 'auto'] as const).some((mode) => keepCost(unit, mode) <= unit.tu);
}

/** A route to a cell. For the squad it keeps to ground the squad has seen. */
export function planMove(battle: Battle, unit: Unit, to: Cell): MovePlan | null {
  const steps = findPath(battle.game.mission.map, unit, to, {
    blocked: knownBlockers(battle, unit),
    givesWay: knownGivers(battle, unit),
    knownOnly: unit.faction === 'squad',
    flying: canFly(unit),
  });
  if (!steps || steps.length === 0) return null;
  const standCost = unit.kneeling ? COST.stand : 0;
  const total = standCost + steps.reduce((sum, s) => sum + s.cost, 0);
  const budget = unit.tu - standCost - reserveOf(unit);
  const affordable = budget > 0 ? affordableSteps(steps, budget, unit.energy) : 0;
  const tired = budget > 0 && affordable < affordableSteps(steps, budget, Infinity);
  return { steps, standCost, total, affordable, tired };
}

/** Why `planMove` finds no route to a cell, in words: ground nobody has seen, nothing to stand on, someone standing
 *  there or in the way, or no way round through what has been seen. It says only what the squad knows: a hostile it
 *  cannot see is never named, and of ground nobody has seen, nothing is said but that. */
export function whyNoWay(battle: Battle, unit: Unit, to: Cell): string {
  const { mission } = battle.game;
  const { map } = mission;
  if (!inBounds(map, to.x, to.y, to.z)) return 'That is off the site.';
  if ((map.explored[idx(map, to.x, to.y, to.z)]! & 1) === 0) return 'No known way there: nobody has seen that ground yet.';
  if (!standable(map, to.x, to.y, to.z, canFly(unit))) return 'Nothing to stand on there.';
  const thing = OBJECTS[map.obj[idx(map, to.x, to.y, to.z)]!];
  if (thing?.blocksMove) return `Nobody can stand there: the ${thing.name.toLowerCase()} is in the way.`;
  const blocked = knownBlockers(battle, unit);
  const known = (u: Unit): boolean => u.faction === unit.faction || battle.spotted.has(u.id);
  const who = (u: Unit): string => (u.faction === 'squad' ? u.name.split(' ').pop()! : u.faction === 'civilian' ? 'a townsperson' : `the ${u.name.toLowerCase()}`);
  const standing = mission.units.find((u) => u !== unit && isUp(u) && known(u) && u.x === to.x && u.y === to.y && u.z === to.z);
  if (standing) {
    const name = who(standing);
    return standing.faction === 'civilian' ? 'A townsperson is there, with nowhere to step aside to.' : `${name[0]!.toUpperCase()}${name.slice(1)} is standing there.`;
  }
  // the way there if nobody stood anywhere: whoever stands on it is what is in the way
  const open = findPath(map, unit, to, { knownOnly: unit.faction === 'squad', flying: canFly(unit) });
  if (open && open.length > 0) {
    for (const step of open) {
      if (!blocked(step.x, step.y, step.z)) continue;
      const there = mission.units.find((u) => u !== unit && isUp(u) && u.x === step.x && u.y === step.y && u.z === step.z);
      if (there) return `The way is blocked by ${who(there)}.`;
    }
    return 'The way is blocked.';
  }
  return 'No way there through ground already seen: walls, or ground nobody has seen yet.';
}

/** A step straight up or down: flying, or on a lift pad; null if there is none. Like a route, it goes round only
 *  what the squad can see, and `total` counts standing up first. */
export function planLift(battle: Battle, unit: Unit, up: boolean): { step: Step; total: number } | null {
  const step = tryLift(battle.game.mission.map, unit.x, unit.y, unit.z, up, {
    blocked: knownBlockers(battle, unit),
    givesWay: knownGivers(battle, unit),
    flying: canFly(unit),
  });
  return step && { step, total: (unit.kneeling ? COST.stand : 0) + step.cost };
}

/** Where the unit can get to with what it has left: time units per cell, or -1.
 *  `keep` is an amount of time units to hold back; by default, what the unit has been told to reserve. */
export function reachOf(battle: Battle, unit: Unit, keep = reserveOf(unit)): Int16Array {
  const standCost = unit.kneeling ? COST.stand : 0;
  return findReach(battle.game.mission.map, unit, unit.tu - standCost - keep, unit.energy, {
    blocked: knownBlockers(battle, unit),
    givesWay: knownGivers(battle, unit),
    knownOnly: unit.faction === 'squad',
    flying: canFly(unit),
  });
}

/** Moves a unit one step in a direction. The route was planned earlier, so the step is checked again:
 *  a door may have shut, or something unseen may be standing there. A townsperson in a squad member's way
 *  steps back into the cell the squad member leaves, if they can. */
export function stepUnit(battle: Battle, unit: Unit, dir: Dir, vertical?: 1 | -1): GameEvent[] {
  const { mission } = battle.game;
  const { map } = mission;
  const standing = (x: number, y: number, z: number): Unit | undefined =>
    mission.units.find((u) => u !== unit && isUp(u) && u.x === x && u.y === y && u.z === z);
  const options = {
    blocked: (x: number, y: number, z: number): boolean => { const u = standing(x, y, z); return !!u && !givesWay(unit, u); },
    givesWay: (x: number, y: number, z: number): boolean => { const u = standing(x, y, z); return !!u && givesWay(unit, u); },
    flying: canFly(unit),
  };
  const step = vertical ? tryLift(map, unit.x, unit.y, unit.z, vertical > 0, options) : tryStep(map, unit.x, unit.y, unit.z, dir, options);
  if (!step) return denied('The way is blocked');
  const standCost = unit.kneeling ? COST.stand : 0;
  if (unit.tu < standCost + step.cost) return denied('Not enough time units');
  if (unit.energy < energyCost(step.cost)) return denied('Too tired to go on');

  const events: GameEvent[] = [];
  if (unit.kneeling) {
    unit.kneeling = false;
    unit.tu -= standCost;
  }
  if (step.door >= 0) {
    const walls = step.doorSide === 'N' ? map.wallN : map.wallW;
    const closed = WALLS[walls[step.door]!]!;
    walls[step.door] = closed.opensTo!;
    events.push({ type: 'door', open: true, hatch: WALLS[closed.opensTo!]!.autoCloses === true });
  }
  const other = step.swap ? standing(step.x, step.y, step.z) : undefined;
  if (other) {
    other.x = unit.x;
    other.y = unit.y;
    other.z = unit.z;
    if (!vertical) other.facing = opposite(dir);
    events.push({ type: 'swapped', unitId: unit.id, otherId: other.id });
  }
  unit.x = step.x;
  unit.y = step.y;
  unit.z = step.z;
  if (!vertical) unit.facing = dir;
  unit.tu -= step.cost;
  unit.energy -= energyCost(step.cost);
  const floor = map.floor[idx(map, unit.x, unit.y, unit.z)]!;
  events.push({ type: 'step', unitId: unit.id, surface: floor === F.None ? null : FLOORS[floor]!.surface });
  events.push(...look(battle));
  return events;
}

export function turnUnit(battle: Battle, unit: Unit, dir: Dir): GameEvent[] {
  const cost = turnSteps(unit.facing, dir) * COST.turn;
  if (cost === 0) return [];
  if (unit.tu < cost) return denied('Not enough time units');
  unit.facing = dir;
  unit.tu -= cost;
  return [{ type: 'turn', unitId: unit.id }, ...look(battle)];
}

/** Turns a unit to face a cell. */
export function faceCell(battle: Battle, unit: Unit, x: number, y: number): GameEvent[] {
  const dir = dirTowards(x - unit.x, y - unit.y);
  return dir === null ? [] : turnUnit(battle, unit, dir);
}

/** On watch until the next turn: time kept back for a snap shot, turned to the nearest hostile in view, and done for
 *  the turn. */
export function overwatch(battle: Battle, unit: Unit): GameEvent[] {
  const { mission } = battle.game;
  const cost = keepCost(unit, 'snap');
  if (!Number.isFinite(cost)) return denied('No gun in hand for a snap shot');
  if (unit.tu < cost) return denied('Not enough time units left for a snap shot');
  const apart = (u: Unit): number => Math.max(Math.abs(u.x - unit.x), Math.abs(u.y - unit.y));
  const threat = hostilesOf(mission).filter((u) => battle.spotted.has(u.id)).sort((a, b) => apart(a) - apart(b))[0];
  const dir = threat ? dirTowards(threat.x - unit.x, threat.y - unit.y) : null;
  // turning must not cost the shot it is for
  const turn = dir !== null && dir !== unit.facing && unit.tu - turnSteps(unit.facing, dir) * COST.turn >= cost;
  const events = turn ? turnUnit(battle, unit, dir) : [];
  delete unit.holdFire;
  unit.reserve = 'snap';
  unit.done = true;
  return events;
}

export function toggleKneel(battle: Battle, unit: Unit): GameEvent[] {
  if (unit.kind === 'platform') return denied('A platform does not kneel');
  const cost = unit.kneeling ? COST.stand : COST.kneel;
  if (unit.tu < cost) return denied('Not enough time units');
  unit.kneeling = !unit.kneeling;
  unit.tu -= cost;
  return [{ type: 'kneel', unitId: unit.id, kneeling: unit.kneeling }, ...look(battle)];
}

export interface NearbyDoor {
  index: number;
  side: 'N' | 'W';
  open: boolean;
  /** Which way the unit has to face to work it. */
  dir: Dir;
}

/** The door on one of the four edges of the unit's cell: the one it faces if there is one,
 *  otherwise the one that takes the least turning. */
export function doorNear(battle: Battle, unit: Unit): NearbyDoor | null {
  let found: NearbyDoor | null = null;
  for (const dir of [0, 2, 4, 6] as const) {
    const edge = edgeWall(battle.game.mission.map, unit.x, unit.y, unit.z, dir);
    const wall = WALLS[edge.id]!;
    if (wall.opensTo === undefined && wall.closesTo === undefined) continue;
    if (!found || turnSteps(unit.facing, dir) < turnSteps(unit.facing, found.dir)) {
      found = { index: edge.index, side: edge.side, open: wall.closesTo !== undefined, dir };
    }
  }
  return found;
}

/** Opens the door beside the unit, or shuts it, without walking through. The unit turns to it first. */
export function useDoor(battle: Battle, unit: Unit): GameEvent[] {
  const door = doorNear(battle, unit);
  if (!door) return denied('No door within reach');
  const turning = turnSteps(unit.facing, door.dir) * COST.turn;
  if (unit.tu < turning + COST.door) return denied('Not enough time units');
  const { map } = battle.game.mission;
  const walls = door.side === 'N' ? map.wallN : map.wallW;
  const wall = WALLS[walls[door.index]!]!;
  const becomes = (door.open ? wall.closesTo : wall.opensTo)!;
  const hatch = wall.autoCloses === true || WALLS[becomes]!.autoCloses === true;
  walls[door.index] = becomes;
  unit.facing = door.dir;
  unit.tu -= turning + COST.door;
  return [{ type: 'door', open: !door.open, hatch }, ...look(battle)];
}

/** Hatches slide shut by themselves. Returns true if any did. */
export function shutHatches(battle: Battle): boolean {
  const { map } = battle.game.mission;
  let shut = false;
  for (const walls of [map.wallN, map.wallW]) {
    for (let i = 0; i < walls.length; i++) {
      const wall = WALLS[walls[i]!]!;
      if (wall.autoCloses && wall.closesTo !== undefined) {
        walls[i] = wall.closesTo;
        shut = true;
      }
    }
  }
  return shut;
}
