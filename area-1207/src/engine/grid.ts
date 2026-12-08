/* Getting around the map arrays: indices, directions, and the wall that lies on an edge. */

import type { Cell, Dir, MapState, Unit } from '../state/types.ts';
import { F, OBJECTS } from './tiles.ts';

export const DX: readonly number[] = [0, 1, 1, 1, 0, -1, -1, -1];
export const DY: readonly number[] = [-1, -1, 0, 1, 1, 1, 0, -1];
export const DIR_NAMES: readonly string[] = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

export type { Cell };

export function idx(map: MapState, x: number, y: number, z: number): number {
  return (z * map.h + y) * map.w + x;
}

export function inBounds(map: MapState, x: number, y: number, z: number): boolean {
  return x >= 0 && y >= 0 && z >= 0 && x < map.w && y < map.h && z < map.levels;
}

export function cellOf(map: MapState, i: number): Cell {
  const x = i % map.w;
  const rest = (i - x) / map.w;
  const y = rest % map.h;
  return { x, y, z: (rest - y) / map.h };
}

export function opposite(d: Dir): Dir {
  return ((d + 4) % 8) as Dir;
}

export function isDiagonal(d: Dir): boolean {
  return (d & 1) === 1;
}

/** The direction that best matches a step of (dx, dy). (0, 0) gives null. */
export function dirTowards(dx: number, dy: number): Dir | null {
  if (dx === 0 && dy === 0) return null;
  // atan2 measured clockwise from north, in eighths of a turn
  const eighths = Math.round((Math.atan2(dx, -dy) / Math.PI) * 4);
  return ((eighths + 8) % 8) as Dir;
}

/** How many 45° steps separate two directions, by the shorter way round (0 to 4). */
export function turnSteps(from: Dir, to: Dir): number {
  const diff = Math.abs(from - to) % 8;
  return diff > 4 ? 8 - diff : diff;
}

/** The wall a straight step from (x, y, z) in direction d would cross, and where it is stored.
 *  Only for the four straight directions. Off the map there is no wall (id 0, index -1). */
export function edgeWall(
  map: MapState, x: number, y: number, z: number, d: Dir,
): { id: number; index: number; side: 'N' | 'W' } {
  let cx = x;
  let cy = y;
  let side: 'N' | 'W';
  if (d === 0) side = 'N';
  else if (d === 4) { side = 'N'; cy = y + 1; }
  else if (d === 6) side = 'W';
  else { side = 'W'; cx = x + 1; }
  if (!inBounds(map, cx, cy, z)) return { id: 0, index: -1, side };
  const index = idx(map, cx, cy, z);
  return { id: (side === 'N' ? map.wallN : map.wallW)[index]!, index, side };
}

/** Is there something to stand on here? */
export function hasFloor(map: MapState, x: number, y: number, z: number): boolean {
  return inBounds(map, x, y, z) && map.floor[idx(map, x, y, z)] !== F.None;
}

/** The direction that leads up from this cell, if it holds stairs or a slope. */
export function climbDir(map: MapState, x: number, y: number, z: number): Dir | undefined {
  if (!inBounds(map, x, y, z)) return undefined;
  return OBJECTS[map.obj[idx(map, x, y, z)]!]!.climb;
}

/** Is anything overhead? Decides whether the camera has to cut the upper levels away. */
export function isIndoors(map: MapState, x: number, y: number, z: number): boolean {
  for (let zz = z + 1; zz < map.levels; zz++) {
    if (map.floor[idx(map, x, y, zz)] !== F.None) return true;
  }
  return false;
}

/** The unit standing in a cell: one on its feet. Bodies lie on the ground, under foot. */
export function unitAt(units: readonly Unit[], x: number, y: number, z: number): Unit | undefined {
  return units.find((u) => u.health > 0 && u.stun < u.health && u.x === x && u.y === y && u.z === z);
}

/** How far above its cell's floor a unit stands: half a level on stairs and slopes. */
export function standHeight(map: MapState, x: number, y: number, z: number): number {
  return climbDir(map, x, y, z) !== undefined ? 0.5 : 0;
}

export function emptyMap(w: number, h: number, levels: number): MapState {
  const n = w * h * levels;
  const zeros = (): number[] => new Array<number>(n).fill(0);
  return { w, h, levels, floor: zeros(), obj: zeros(), wallN: zeros(), wallW: zeros(), explored: zeros(), smoke: {}, fire: {} };
}
