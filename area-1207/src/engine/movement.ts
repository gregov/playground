/* Where a unit can go and what it costs: the rule for a single step, A* for a route,
 * and a flood fill for everything within reach this turn. */

import type { Dir, MapState } from '../state/types.ts';
import { COST, FLOORS, O, OBJECTS, WALLS } from './tiles.ts';
import { type Cell, DX, DY, climbDir, edgeWall, hasFloor, idx, inBounds, isDiagonal, opposite } from './grid.ts';

export interface Step {
  x: number;
  y: number;
  z: number;
  dir: Dir;
  /** Time units for this step, everything included. */
  cost: number;
  /** Index of the cell whose door this step opens, or -1. */
  door: number;
  doorSide: 'N' | 'W';
  /** A step straight up or down a level: flying, or on a lift pad. The unit keeps the way it faces. */
  vertical?: 1 | -1;
  /** Someone stands there who gives way: they step back into the cell the unit leaves. */
  swap?: true;
}

export interface StepOptions {
  /** Cells that cannot be entered right now: the ones other units stand on. */
  blocked?: (x: number, y: number, z: number) => boolean;
  /** Cells whose occupant gives way: the unit may step in, for `COST.swap` more, if the occupant, on foot,
   *  could make the same step the other way. Where it could not, the cell is shut like any other taken one. */
  givesWay?: (x: number, y: number, z: number) => boolean;
  /** For the two searches: keep to what the squad has seen. A route may end with one step into the dark
   *  (through a closed door, say) but never crosses it, so it cannot give away what is hidden there. */
  knownOnly?: boolean;
  /** The unit flies: it can be in the open air above the ground, and go straight up and down through it. */
  flying?: boolean;
}

/** Can a unit be in this cell? On a floor; or, flying, in the open air above the ground (underground, the open air
 *  of the first level is rock). */
export function standable(map: MapState, x: number, y: number, z: number, flying = false): boolean {
  return hasFloor(map, x, y, z) || (flying && z > 0 && inBounds(map, x, y, z));
}

/** A step straight up or down from (x, y, z), or null if that way is shut: on a lift pad to the pad above or below
 *  it, or flying, through the open air (there must be no floor overhead going up, and none underfoot going down). */
export function tryLift(map: MapState, x: number, y: number, z: number, up: boolean, opts: StepOptions = {}): Step | null {
  const nz = z + (up ? 1 : -1);
  if (!inBounds(map, x, y, nz)) return null;
  const pads = map.obj[idx(map, x, y, z)] === O.LiftPad && map.obj[idx(map, x, y, nz)] === O.LiftPad;
  if (!pads) {
    if (!opts.flying) return null;
    if (up ? hasFloor(map, x, y, nz) : hasFloor(map, x, y, z)) return null;
    if (!standable(map, x, y, nz, true)) return null;
  }
  const target = idx(map, x, y, nz);
  if (OBJECTS[map.obj[target]!]!.blocksMove && !pads) return null;
  if (opts.blocked?.(x, y, nz)) return null;
  const step: Step = { x, y, z: nz, dir: 0, cost: pads ? 4 : up ? 8 : 6, door: -1, doorSide: 'N', vertical: up ? 1 : -1 };
  return opts.givesWay?.(x, y, nz) ? tradePlaces(step, tryLift(map, x, y, nz, !up), x, y, z) : step;
}

/** A step into a cell whose occupant gives way: dearer, and only if `back`, their step the other way on foot,
 *  lands where the unit stood. */
function tradePlaces(step: Step, back: Step | null, x: number, y: number, z: number): Step | null {
  if (!back || back.x !== x || back.y !== y || back.z !== z) return null;
  return { ...step, cost: step.cost + COST.swap, swap: true };
}

/** Every step there is from a cell: the eight ways round, and up and down. */
function stepsFrom(map: MapState, x: number, y: number, z: number, opts: StepOptions): Step[] {
  const steps: Step[] = [];
  for (let d = 0; d < 8; d++) {
    const step = tryStep(map, x, y, z, d as Dir, opts);
    if (step) steps.push(step);
  }
  for (const up of [true, false]) {
    const step = tryLift(map, x, y, z, up, opts);
    if (step) steps.push(step);
  }
  return steps;
}

/** Energy a step takes: half its time units. */
export function energyCost(tu: number): number {
  return tu >> 1;
}

function edgeOpen(map: MapState, x: number, y: number, z: number, d: Dir): boolean {
  return !WALLS[edgeWall(map, x, y, z, d).id]!.blocksMove;
}

function cellClear(map: MapState, x: number, y: number, z: number, flying = false): boolean {
  return standable(map, x, y, z, flying) && !OBJECTS[map.obj[idx(map, x, y, z)]!]!.blocksMove;
}

/** One step from (x, y, z) in direction d, or null if that way is shut.
 *  Stairs and slopes are entered from their low side and left the same way, or upwards;
 *  the level above is reached by walking on in the direction they climb. */
export function tryStep(map: MapState, x: number, y: number, z: number, d: Dir, opts: StepOptions = {}): Step | null {
  const dx = DX[d]!;
  const dy = DY[d]!;
  const nx = x + dx;
  const ny = y + dy;
  const diagonal = isDiagonal(d);
  const here = climbDir(map, x, y, z);

  let nz = z;
  if (!diagonal) {
    if (here === d) nz = z + 1;
    else if (z > 0 && !hasFloor(map, nx, ny, z) && climbDir(map, nx, ny, z - 1) === opposite(d)) nz = z - 1;
  }
  if (!inBounds(map, nx, ny, nz) || !standable(map, nx, ny, nz, opts.flying)) return null;

  const target = idx(map, nx, ny, nz);
  const obj = OBJECTS[map.obj[target]!]!;
  if (obj.blocksMove) return null;
  if (opts.blocked?.(nx, ny, nz)) return null;

  // a burning cell can be crossed, but everyone goes round one if they can
  let cost = (diagonal ? COST.diagonal : COST.step) + FLOORS[map.floor[target]!]!.extraCost + obj.extraCost + (map.fire[target] ? 6 : 0);
  let door = -1;
  let doorSide: 'N' | 'W' = 'N';

  if (diagonal) {
    if (here !== undefined || obj.climb !== undefined) return null;
    // No cutting corners: both ways round the corner have to be open.
    const dirX: Dir = dx > 0 ? 2 : 6;
    const dirY: Dir = dy > 0 ? 4 : 0;
    if (!cellClear(map, nx, y, z, opts.flying) || !cellClear(map, x, ny, z, opts.flying)) return null;
    if (climbDir(map, nx, y, z) !== undefined || climbDir(map, x, ny, z) !== undefined) return null;
    if (!edgeOpen(map, x, y, z, dirX) || !edgeOpen(map, nx, y, z, dirY)) return null;
    if (!edgeOpen(map, x, y, z, dirY) || !edgeOpen(map, x, ny, z, dirX)) return null;
  } else {
    if (nz === z) {
      if (obj.climb !== undefined && obj.climb !== d) return null; // onto stairs: from the bottom only
      if (here !== undefined && here !== opposite(d)) return null; // off stairs on the level: back down only
    } else if (nz > z) {
      if (hasFloor(map, x, y, nz)) return null; // a ceiling over the stairs
      cost += COST.climb;
    }
    const edge = edgeWall(map, x, y, Math.max(z, nz), d);
    const wall = WALLS[edge.id]!;
    if (wall.blocksMove) {
      if (wall.opensTo === undefined) return null;
      cost += COST.door;
      door = edge.index;
      doorSide = edge.side;
    }
  }
  const step: Step = { x: nx, y: ny, z: nz, dir: d, cost, door, doorSide };
  return opts.givesWay?.(nx, ny, nz) ? tradePlaces(step, tryStep(map, nx, ny, nz, opposite(d)), x, y, z) : step;
}

/* A small binary heap of (priority, value) pairs for the two searches below. */
class Heap {
  private keys: number[] = [];
  private vals: number[] = [];

  get size(): number {
    return this.keys.length;
  }

  push(key: number, val: number): void {
    const { keys, vals } = this;
    let i = keys.length;
    keys.push(key);
    vals.push(val);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (keys[parent]! <= key) break;
      keys[i] = keys[parent]!;
      vals[i] = vals[parent]!;
      i = parent;
    }
    keys[i] = key;
    vals[i] = val;
  }

  pop(): number {
    const { keys, vals } = this;
    const top = vals[0]!;
    const key = keys.pop()!;
    const val = vals.pop()!;
    const n = keys.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        let child = 2 * i + 1;
        if (child >= n) break;
        if (child + 1 < n && keys[child + 1]! < keys[child]!) child++;
        if (keys[child]! >= key) break;
        keys[i] = keys[child]!;
        vals[i] = vals[child]!;
        i = child;
      }
      keys[i] = key;
      vals[i] = val;
    }
    return top;
  }
}

/** The cheapest route from one cell to another as a list of steps, or null if there is none. */
export function findPath(map: MapState, from: Cell, to: Cell, opts: StepOptions = {}): Step[] | null {
  if (!inBounds(map, to.x, to.y, to.z) || !standable(map, to.x, to.y, to.z, opts.flying)) return null;
  const n = map.floor.length;
  const start = idx(map, from.x, from.y, from.z);
  const goal = idx(map, to.x, to.y, to.z);
  if (start === goal) return [];

  const best = new Float64Array(n).fill(Infinity);
  const cameFrom = new Int32Array(n).fill(-1);
  const cameBy: (Step | undefined)[] = new Array<Step | undefined>(n);
  const done = new Uint8Array(n);
  const heap = new Heap();

  // Never more than the true cost: straight steps and diagonals at their base price, plus the climb.
  const estimate = (x: number, y: number, z: number): number => {
    const ax = Math.abs(x - to.x);
    const ay = Math.abs(y - to.y);
    const straight = Math.abs(ax - ay);
    return COST.step * straight + COST.diagonal * Math.min(ax, ay) + COST.climb * Math.max(0, to.z - z);
  };

  best[start] = 0;
  heap.push(estimate(from.x, from.y, from.z), start);

  while (heap.size > 0) {
    const cur = heap.pop();
    if (cur === goal) break;
    if (done[cur]) continue;
    done[cur] = 1;
    if (opts.knownOnly && cur !== start && (map.explored[cur]! & 1) === 0) continue;
    const x = cur % map.w;
    const rest = (cur - x) / map.w;
    const y = rest % map.h;
    const z = (rest - y) / map.h;
    for (const step of stepsFrom(map, x, y, z, opts)) {
      const next = idx(map, step.x, step.y, step.z);
      const g = best[cur]! + step.cost;
      if (g < best[next]!) {
        best[next] = g;
        cameFrom[next] = cur;
        cameBy[next] = step;
        heap.push(g + estimate(step.x, step.y, step.z), next);
      }
    }
  }

  if (cameFrom[goal] === -1) return null;
  const steps: Step[] = [];
  for (let at = goal; at !== start; at = cameFrom[at]!) steps.push(cameBy[at]!);
  return steps.reverse();
}

/** Every cell that can be reached with the given time units and energy.
 *  The result has one entry per cell: the time units it takes to get there, or -1. */
export function findReach(map: MapState, from: Cell, tu: number, energy: number, opts: StepOptions = {}): Int16Array {
  const n = map.floor.length;
  const cost = new Int16Array(n).fill(-1);
  const tired = new Int16Array(n);
  const start = idx(map, from.x, from.y, from.z);
  const heap = new Heap();
  const best = new Float64Array(n).fill(Infinity);
  best[start] = 0;
  heap.push(0, start);

  while (heap.size > 0) {
    const cur = heap.pop();
    if (cost[cur] !== -1) continue;
    cost[cur] = best[cur]!;
    if (opts.knownOnly && cur !== start && (map.explored[cur]! & 1) === 0) continue;
    const x = cur % map.w;
    const rest = (cur - x) / map.w;
    const y = rest % map.h;
    const z = (rest - y) / map.h;
    for (const step of stepsFrom(map, x, y, z, opts)) {
      const next = idx(map, step.x, step.y, step.z);
      const g = best[cur]! + step.cost;
      const e = tired[cur]! + energyCost(step.cost);
      if (g > tu || e > energy || g >= best[next]!) continue;
      best[next] = g;
      tired[next] = e;
      heap.push(g, next);
    }
  }
  return cost;
}

/** How many of a route's steps a unit can pay for, given what it has left. */
export function affordableSteps(steps: readonly Step[], tu: number, energy: number): number {
  let count = 0;
  for (const step of steps) {
    tu -= step.cost;
    energy -= energyCost(step.cost);
    if (tu < 0 || energy < 0) break;
    count++;
  }
  return count;
}
