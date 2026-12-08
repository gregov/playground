/* Line of sight. The site is a grid of unit cubes; a ray is walked from an eye to a point,
 * cube by cube, and stops at the first wall, floor or object that is opaque at the height it passes. */

import type { MapState, Mission, Unit } from '../state/types.ts';
import { FLOORS, KINDS, O, OBJECTS, WALLS } from './tiles.ts';
import { DX, DY, idx, standHeight } from './grid.ts';
import { isUp } from './items.ts';

/** How far a unit sees, in cells. */
export const VIEW_RANGE = 12;
/** How far off someone kneeling can be made out. */
export const KNEEL_SEEN = 8;
/** At night, how far someone without the hostiles' eyes sees what is not lit. */
export const NIGHT_RANGE = 7;
/** How far round itself a fire lights, at night. */
const FIRE_LIGHT = 2;
/** Smoke this thick, added up along a line of sight, blocks it. */
export const SMOKE_BLOCKS = 3;
/** Half of the field of view: 60° to either side of where the unit faces. */
const FOV_COS = Math.cos((60 * Math.PI) / 180);

const EPS = 1e-9;

/** What the squad sees at this moment. Same bits as MapState.explored; rebuilt, never saved. */
export interface Sight {
  visible: Uint8Array;
}

export function makeSight(map: MapState): Sight {
  return { visible: new Uint8Array(map.floor.length) };
}

export function eyeOf(map: MapState, unit: Unit): [number, number, number] {
  const kind = KINDS[unit.kind];
  const height = standHeight(map, unit.x, unit.y, unit.z) + (unit.kneeling ? kind.kneelEye : kind.eye);
  return [unit.x + 0.5, unit.y + 0.5, unit.z + height];
}

function wallBlocks(id: number, h: number): boolean {
  if (id === 0) return false;
  const wall = WALLS[id]!;
  return h < wall.opaqueBelow || h > wall.opaqueAbove;
}

/** Does what stands in this cell block a ray that passes at absolute height hAbs?
 *  A tree in the cell below counts too: it is taller than one level. */
function objectBlocks(map: MapState, x: number, y: number, z: number, hAbs: number): boolean {
  const here = map.obj[idx(map, x, y, z)]!;
  if (here !== 0 && hAbs - z < OBJECTS[here]!.sightHeight) return true;
  if (z > 0) {
    const below = map.obj[idx(map, x, y, z - 1)]!;
    if (below !== 0 && hAbs - (z - 1) < OBJECTS[below]!.sightHeight) return true;
  }
  return false;
}

/** Is the straight line between two points clear? Coordinates are in cells, z in levels.
 *  Objects in the first and the last cell are not counted: the eye is in one, the thing looked at in the other.
 *  Smoke in the cells between adds up, and enough of it blocks the line as a wall would. */
export function rayClear(
  map: MapState, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number,
): boolean {
  let cx = Math.floor(x0);
  let cy = Math.floor(y0);
  let cz = Math.floor(z0);
  const tx = Math.floor(x1);
  const ty = Math.floor(y1);
  const tz = Math.floor(z1);
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dz = z1 - z0;
  const sx = Math.sign(dx);
  const sy = Math.sign(dy);
  const sz = Math.sign(dz);
  const dtx = sx !== 0 ? 1 / Math.abs(dx) : Infinity;
  const dty = sy !== 0 ? 1 / Math.abs(dy) : Infinity;
  const dtz = sz !== 0 ? 1 / Math.abs(dz) : Infinity;
  // the value of t (0 at the eye, 1 at the target) at which the ray next crosses a cell boundary on each axis
  let tx1 = sx > 0 ? (cx + 1 - x0) * dtx : sx < 0 ? (x0 - cx) * dtx : Infinity;
  let ty1 = sy > 0 ? (cy + 1 - y0) * dty : sy < 0 ? (y0 - cy) * dty : Infinity;
  let tz1 = sz > 0 ? (cz + 1 - z0) * dtz : sz < 0 ? (z0 - cz) * dtz : Infinity;

  const { w, h, levels } = map;
  let tEnter = 0;
  let first = true;
  let haze = 0;

  for (let guard = 0; guard < 256; guard++) {
    const tExit = Math.min(tx1, ty1, tz1, 1);
    const atTarget = cx === tx && cy === ty && cz === tz;
    if (!first && !atTarget) {
      const lowest = Math.min(z0 + dz * tEnter, z0 + dz * tExit);
      if (objectBlocks(map, cx, cy, cz, lowest)) return false;
      haze += map.smoke[idx(map, cx, cy, cz)] ?? 0;
      if (haze >= SMOKE_BLOCKS) return false;
    }
    if (atTarget || tExit >= 1) return true;
    first = false;

    const crossX = tx1 <= tExit + EPS;
    const crossY = ty1 <= tExit + EPS;
    const crossZ = tz1 <= tExit + EPS;
    const hAbs = z0 + dz * tExit;

    if (crossZ) {
      const nz = cz + sz;
      if (nz < 0 || nz >= levels) return false;
      // going up, the floor of the level above is in the way; going down, the floor underfoot
      const floor = map.floor[idx(map, cx, cy, sz > 0 ? nz : cz)]!;
      if (floor !== 0 && !FLOORS[floor]!.seeThrough) return false;
      cz = nz;
      tz1 += dtz;
    }

    if (crossX || crossY) {
      const height = Math.min(Math.max(hAbs - cz, 0), 0.999);
      const nx = crossX ? cx + sx : cx;
      const ny = crossY ? cy + sy : cy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) return false;
      // The wall between (cx, cy) and its neighbour along x, then the same along y.
      const wallX = (y: number): number => map.wallW[idx(map, sx > 0 ? cx + 1 : cx, y, cz)]!;
      const wallY = (x: number): number => map.wallN[idx(map, x, sy > 0 ? cy + 1 : cy, cz)]!;
      if (crossX && crossY) {
        // Exactly through a corner: there are two ways round it, and sight is cut only if both are shut.
        const viaX = wallBlocks(wallX(cy), height) || objectBlocks(map, nx, cy, cz, hAbs) || wallBlocks(wallY(nx), height);
        const viaY = wallBlocks(wallY(cx), height) || objectBlocks(map, cx, ny, cz, hAbs) || wallBlocks(wallX(ny), height);
        if (viaX && viaY) return false;
        tx1 += dtx;
        ty1 += dty;
      } else if (crossX) {
        if (wallBlocks(wallX(cy), height)) return false;
        tx1 += dtx;
      } else {
        if (wallBlocks(wallY(cx), height)) return false;
        ty1 += dty;
      }
      cx = nx;
      cy = ny;
    }
    tEnter = tExit;
  }
  return true;
}

/** Can an eye at (ex, ey, ez) see the cell? Two points are tried: head height, then just above the floor. */
export function canSeeCell(map: MapState, ex: number, ey: number, ez: number, x: number, y: number, z: number): boolean {
  return rayClear(map, ex, ey, ez, x + 0.5, y + 0.5, z + 0.7) || rayClear(map, ex, ey, ez, x + 0.5, y + 0.5, z + 0.08);
}

/** Is the cell inside the unit's cone of vision and within range? Sight lines are not checked here. */
export function inViewCone(unit: Unit, x: number, y: number): boolean {
  const ddx = x - unit.x;
  const ddy = y - unit.y;
  const d2 = ddx * ddx + ddy * ddy;
  if (d2 > VIEW_RANGE * VIEW_RANGE) return false;
  if (d2 <= 2) return true; // the eight cells around are always noticed
  const fx = DX[unit.facing]!;
  const fy = DY[unit.facing]!;
  return ddx * fx + ddy * fy >= FOV_COS * Math.hypot(fx, fy) * Math.sqrt(d2) - EPS;
}

/** Is a cell lit, by a lamp or the like, or by a fire close by? */
export function isLit(map: MapState, x: number, y: number, z: number): boolean {
  if (map.light?.[idx(map, x, y, z)]) return true;
  for (const key of Object.keys(map.fire)) {
    const i = Number(key);
    const fx = i % map.w;
    const rest = (i - fx) / map.w;
    const fy = rest % map.h;
    const fz = (rest - fy) / map.h;
    if (fz === z && Math.abs(fx - x) <= FIRE_LIGHT && Math.abs(fy - y) <= FIRE_LIGHT) return true;
  }
  return false;
}

/** Is the cell too dark for this unit to make out? Only at night, only past the short range, only if unlit,
 *  and never for the hostiles, who see in the dark. */
export function tooDark(map: MapState, viewer: Unit, x: number, y: number, z: number): boolean {
  if (!map.night || KINDS[viewer.kind].nightVision) return false;
  if ((x - viewer.x) ** 2 + (y - viewer.y) ** 2 <= NIGHT_RANGE * NIGHT_RANGE) return false;
  return !isLit(map, x, y, z);
}

/** Can one unit see another? In its cone, in range (less, if the other is kneeling), and with a clear line to the head or the chest.
 *  To ask about somewhere a unit is not, pass a copy of it with other coordinates. */
export function canSeeUnit(map: MapState, viewer: Unit, target: Unit): boolean {
  if (!inViewCone(viewer, target.x, target.y)) return false;
  if (tooDark(map, viewer, target.x, target.y, target.z)) return false;
  // someone kneeling is harder to make out, further off
  if (target.kneeling && (target.x - viewer.x) ** 2 + (target.y - viewer.y) ** 2 > KNEEL_SEEN * KNEEL_SEEN) return false;
  const [ex, ey, ez] = eyeOf(map, viewer);
  const kind = KINDS[target.kind];
  const base = target.z + standHeight(map, target.x, target.y, target.z);
  const height = target.kneeling ? kind.kneelHeight : kind.height;
  return (
    rayClear(map, ex, ey, ez, target.x + 0.5, target.y + 0.5, base + height * 0.9) ||
    rayClear(map, ex, ey, ez, target.x + 0.5, target.y + 0.5, base + height * 0.5)
  );
}

/** A roof is known as a whole: once any tile of it is in view, so are all the tiles joined to it.
 *  From the ground only the near edge of a roof can really be seen, and a building drawn with
 *  a few roof tiles and holes between them would be harder to read, not easier. */
function spreadOverRoofs(map: MapState, visible: Uint8Array): void {
  const { w, h } = map;
  const isRoof = (i: number): boolean => map.floor[i] !== 0 && FLOORS[map.floor[i]!]!.seeThrough;
  const queue: number[] = [];
  for (let i = 0; i < visible.length; i++) if ((visible[i]! & 1) !== 0 && isRoof(i)) queue.push(i);
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head]!;
    const x = i % w;
    const y = ((i - x) / w) % h;
    const around = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1];
    for (const next of around) {
      if (next < 0 || (visible[next]! & 1) !== 0 || !isRoof(next)) continue;
      visible[next] = visible[next]! | 1;
      queue.push(next);
    }
  }
}

/** Rebuilds what the squad sees and adds it to what has been explored.
 *  Returns the number of cells seen for the first time. */
export function updateSight(mission: Mission, sight: Sight): number {
  const { map } = mission;
  const { w, h, levels } = map;
  const visible = sight.visible;
  visible.fill(0);

  for (const unit of mission.units) {
    if (unit.faction !== 'squad' || !isUp(unit)) continue;
    const [ex, ey, ez] = eyeOf(map, unit);
    const xa = Math.max(0, unit.x - VIEW_RANGE);
    const xb = Math.min(w - 1, unit.x + VIEW_RANGE);
    const ya = Math.max(0, unit.y - VIEW_RANGE);
    const yb = Math.min(h - 1, unit.y + VIEW_RANGE);
    for (let z = 0; z < levels; z++) {
      for (let y = ya; y <= yb; y++) {
        for (let x = xa; x <= xb; x++) {
          const i = idx(map, x, y, z);
          if (visible[i]! & 1) continue;
          if (!inViewCone(unit, x, y)) continue;
          if (tooDark(map, unit, x, y, z)) continue;
          if (!canSeeCell(map, ex, ey, ez, x, y, z)) continue;
          // the cell, the walls on its north and west edges, and the two on its far edges
          visible[i] = visible[i]! | 7;
          if (y + 1 < h) visible[i + w] = visible[i + w]! | 2;
          if (x + 1 < w) visible[i + 1] = visible[i + 1]! | 4;
          // standing on a bank, the bank itself is known
          if (z > 0 && map.obj[i - w * h] === O.Earth) visible[i - w * h] = visible[i - w * h]! | 1;
        }
      }
    }
  }

  spreadOverRoofs(map, visible);

  let revealed = 0;
  for (let i = 0; i < visible.length; i++) {
    const seen = visible[i]!;
    if (seen === 0) continue;
    const before = map.explored[i]!;
    if ((seen & 1) !== 0 && (before & 1) === 0) revealed++;
    map.explored[i] = before | seen;
  }
  return revealed;
}
