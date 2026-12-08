/* The isometric projection. A cell is a 64 x 32 diamond; each level sits 40 pixels above the last.
 * "World" coordinates are sprite pixels, before the camera scales and shifts them.
 *
 * The camera looks from the south-east: x runs down and to the right, y down and to the left.
 * A cell's origin is the top corner of its diamond. */

import type { Cell } from '../engine/grid.ts';

export const HALF_W = 32;
export const HALF_H = 16;
export const LEVEL_H = 40;

/** World position of a cell's top corner. Fractions are fine: (x + 0.5, y + 0.5) is its middle. */
export function cellToWorld(x: number, y: number, z: number): [number, number] {
  return [(x - y) * HALF_W, (x + y) * HALF_H - z * LEVEL_H];
}

/** The cell under a world position, assuming it lies on level z. */
export function worldToCell(wx: number, wy: number, z: number): Cell {
  const a = wx / HALF_W;
  const b = (wy + z * LEVEL_H) / HALF_H;
  return { x: Math.floor((a + b) / 2), y: Math.floor((b - a) / 2), z };
}

/** A point inside a cell, relative to the cell's origin: u along x, v along y (both 0 to 1), `up` in pixels. */
export function at(u: number, v: number, up = 0): [number, number] {
  return [(u - v) * HALF_W, (u + v) * HALF_H - up];
}
