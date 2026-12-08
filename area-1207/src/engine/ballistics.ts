/* Gunfire as geometry. A shot leaves the muzzle in a direction that is off by an angle depending on
 * the shooter's accuracy, and flies straight until it meets something: a unit, a wall, an object,
 * the ground. Nothing is decided by a dice roll for "hit or miss": a miss is a shot that went wide,
 * and it lands wherever that leads. */

import type { Cell, FireMode, Item, MapState, Unit } from '../state/types.ts';
import { type Rng, gauss, makeRng } from '../state/rng.ts';
import { idx, standHeight } from './grid.ts';
import { GEAR, type ModeDef, aimFactor, gunIn, heldBy, isUp } from './items.ts';
import { KINDS, OBJECTS, WALLS, wallStopsShot } from './tiles.ts';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** A unit as gunfire meets it: an upright column. */
export interface Body {
  id: number;
  x: number;
  y: number;
  bottom: number;
  top: number;
  radius: number;
}

export type Impact =
  | { kind: 'unit'; unitId: number }
  | { kind: 'wall'; index: number; side: 'N' | 'W' }
  | { kind: 'object'; index: number }
  | { kind: 'ground' }
  | { kind: 'none' };

/** The path of one shot: where it started, where it stopped and on what, and the glass it went through. */
export interface Flight {
  from: Vec3;
  to: Vec3;
  impact: Impact;
  broken: { index: number; side: 'N' | 'W'; at: Vec3 }[];
}

/** How far a shot carries, in cells. */
export const RANGE = 40;
const EPS = 1e-9;

/** The body of a unit, where it stands or where it would stand. */
export function bodyOf(map: MapState, unit: Unit, at: Cell = unit): Body {
  const kind = KINDS[unit.kind];
  const bottom = at.z + standHeight(map, at.x, at.y, at.z);
  return {
    id: unit.id, x: at.x + 0.5, y: at.y + 0.5, bottom,
    top: bottom + (unit.kneeling ? kind.kneelHeight : kind.height), radius: kind.radius,
  };
}

/** The bodies a shot can meet: units on their feet. Someone lying on the ground is under the line of fire. */
export function bodiesOf(map: MapState, units: readonly Unit[]): Body[] {
  return units.filter(isUp).map((u) => bodyOf(map, u));
}

/** The point shots are aimed at: a little above the middle of the body. */
export function centreOf(body: Body): Vec3 {
  return { x: body.x, y: body.y, z: body.bottom + (body.top - body.bottom) * 0.55 };
}

export function muzzleOf(map: MapState, unit: Unit, at: Cell = unit): Vec3 {
  const kind = KINDS[unit.kind];
  const height = standHeight(map, at.x, at.y, at.z) + (unit.kneeling ? kind.kneelMuzzle : kind.muzzle);
  return { x: at.x + 0.5, y: at.y + 0.5, z: at.z + height };
}

/** The point to aim at to shoot at a cell with nobody in it: its middle, at chest height. */
export function cellAim(cell: Cell): Vec3 {
  return { x: cell.x + 0.5, y: cell.y + 0.5, z: cell.z + 0.45 };
}

/** The kind of shot a unit can take with a gun: the one in the hand its orders use, unless another is named
 *  (the one in the other hand, or on the belt). */
export function modeOf(unit: Unit, mode: FireMode, item: Item | null = heldBy(unit)): ModeDef | undefined {
  return item ? GEAR[item.kind].gun?.modes[mode] : undefined;
}

/** The kinds of shot a gun can take, the one in hand unless another is named: none, if it is no gun. */
export function modesOf(unit: Unit, item: Item | null = heldBy(unit)): FireMode[] {
  const gun = item ? GEAR[item.kind].gun : undefined;
  return gun ? (Object.keys(gun.modes) as FireMode[]) : [];
}

/** Time units a shot costs: a share of the unit's full allowance, so a fast unit does not fire more often.
 *  With the gun in hand, unless another is named. */
export function shotCost(unit: Unit, mode: FireMode, item: Item | null = heldBy(unit)): number {
  const def = modeOf(unit, mode, item);
  return def ? Math.ceil(unit.stats.timeUnits * def.tu) : Infinity;
}

/** How good a shot this unit is right now, in this mode: 1 is very good, 0.3 poor.
 *  Kneeling steadies the aim. Losing health shakes it, wounds to the head and arms spoil it, and a
 *  two-handed gun fired with something in the other hand is held less steadily. */
export function accuracyOf(unit: Unit, mode: FireMode): number {
  const held = gunIn(unit);
  const def = held?.gun.modes[mode];
  if (!held || !def) return 0;
  const fitness = 0.6 + 0.4 * (unit.health / unit.stats.health);
  const other = unit.hands[unit.hand === 0 ? 1 : 0];
  const grip = held.gun.twoHanded && other !== null ? 0.8 : 1;
  return (unit.stats.accuracy / 100) * def.accuracy * (unit.kneeling ? 1.15 : 1) * fitness * grip * aimFactor(unit);
}

/** The typical angle a shot is off by, in radians, sideways. Up and down it is half of that. */
export function spreadOf(accuracy: number): number {
  return 0.1 * Math.max(0, 1 - accuracy) + 0.006;
}

function unit3(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

/** Turns a direction by a random angle of the given spread. */
function deviate(dir: Vec3, spread: number, rng: Rng): Vec3 {
  const yaw = Math.atan2(dir.y, dir.x) + gauss(rng) * spread;
  const pitch = Math.atan2(dir.z, Math.hypot(dir.x, dir.y)) + gauss(rng) * spread * 0.5;
  return { x: Math.cos(pitch) * Math.cos(yaw), y: Math.cos(pitch) * Math.sin(yaw), z: Math.sin(pitch) };
}

/** Where along the line a shot enters a body, as a distance from the start, or -1 if it passes by. */
function columnHit(from: Vec3, dir: Vec3, body: Body): number {
  const ox = from.x - body.x;
  const oy = from.y - body.y;
  const a = dir.x * dir.x + dir.y * dir.y;
  if (a < EPS) return -1; // straight up or down: not a shot anyone fires
  const b = 2 * (ox * dir.x + oy * dir.y);
  const c = ox * ox + oy * oy - body.radius * body.radius;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return -1;
  const root = Math.sqrt(disc);
  const leave = (-b + root) / (2 * a);
  if (leave < 0) return -1;
  const enter = Math.max(0, (-b - root) / (2 * a));
  const zEnter = from.z + dir.z * enter;
  const zLeave = from.z + dir.z * leave;
  if (Math.max(zEnter, zLeave) < body.bottom || Math.min(zEnter, zLeave) > body.top) return -1;
  if (zEnter >= body.bottom && zEnter <= body.top) return enter;
  // it comes in through the top or the bottom of the column
  return ((zEnter > body.top ? body.top : body.bottom) - from.z) / dir.z;
}

/** The object, here or reaching up from the cell below, that stops a shot passing at this height. -1 for none. */
function objectInWay(map: MapState, x: number, y: number, z: number, height: number): number {
  const here = idx(map, x, y, z);
  const def = OBJECTS[map.obj[here]!]!;
  if (def.stopsShots && height - z < def.sightHeight) return here;
  if (z > 0) {
    const below = here - map.w * map.h;
    const under = OBJECTS[map.obj[below]!]!;
    if (under.stopsShots && height - (z - 1) < under.sightHeight) return below;
  }
  return -1;
}

/** Follows a shot from a point in a direction (a vector of length 1) until it stops. */
export function trace(
  map: MapState, bodies: readonly Body[], shooterId: number, from: Vec3, dir: Vec3, range = RANGE,
): Flight {
  const { w, h, levels } = map;
  const broken: Flight['broken'] = [];
  const at = (t: number): Vec3 => ({ x: from.x + dir.x * t, y: from.y + dir.y * t, z: from.z + dir.z * t });
  const stop = (t: number, impact: Impact): Flight => ({ from, to: at(t), impact, broken });

  // the nearest body on the line: terrain only matters if it comes before that
  let bodyAt = range;
  let bodyId = -1;
  for (const body of bodies) {
    if (body.id === shooterId) continue;
    const t = columnHit(from, dir, body);
    if (t >= 0 && t < bodyAt) {
      bodyAt = t;
      bodyId = body.id;
    }
  }

  let cx = Math.floor(from.x);
  let cy = Math.floor(from.y);
  let cz = Math.floor(from.z);
  const sx = Math.sign(dir.x);
  const sy = Math.sign(dir.y);
  const sz = Math.sign(dir.z);
  const dtx = sx !== 0 ? 1 / Math.abs(dir.x) : Infinity;
  const dty = sy !== 0 ? 1 / Math.abs(dir.y) : Infinity;
  const dtz = sz !== 0 ? 1 / Math.abs(dir.z) : Infinity;
  let tx = sx > 0 ? (cx + 1 - from.x) * dtx : sx < 0 ? (from.x - cx) * dtx : Infinity;
  let ty = sy > 0 ? (cy + 1 - from.y) * dty : sy < 0 ? (from.y - cy) * dty : Infinity;
  let tz = sz > 0 ? (cz + 1 - from.z) * dtz : sz < 0 ? (from.z - cz) * dtz : Infinity;
  let entered = 0;
  let first = true;

  for (let guard = 0; guard < 400; guard++) {
    const leaving = Math.min(tx, ty, tz);
    if (!first && entered < bodyAt) {
      const lowest = Math.min(from.z + dir.z * entered, from.z + dir.z * Math.min(leaving, bodyAt));
      const object = objectInWay(map, cx, cy, cz, lowest);
      if (object >= 0) return stop(entered, { kind: 'object', index: object });
    }
    if (bodyAt <= leaving) return stop(bodyAt, bodyId >= 0 ? { kind: 'unit', unitId: bodyId } : { kind: 'none' });
    first = false;
    const height = from.z + dir.z * leaving;

    if (tz <= leaving + EPS) {
      const nz = cz + sz;
      if (nz < 0) return stop(leaving, { kind: 'ground' });
      if (nz >= levels) return stop(leaving, { kind: 'none' });
      // going up, the floor of the level above is in the way; going down, the one underfoot
      if (map.floor[idx(map, cx, cy, sz > 0 ? nz : cz)] !== 0) return stop(leaving, { kind: 'ground' });
      cz = nz;
      tz += dtz;
    }
    const level = Math.min(Math.max(height - cz, 0), 0.999);
    if (tx <= leaving + EPS) {
      const nx = cx + sx;
      if (nx < 0 || nx >= w) return stop(leaving, { kind: 'none' });
      const index = idx(map, sx > 0 ? nx : cx, cy, cz);
      const wall = map.wallW[index]!;
      if (wallStopsShot(wall, level)) {
        if (!WALLS[wall]!.fragile) return stop(leaving, { kind: 'wall', index, side: 'W' });
        if (!broken.some((b) => b.index === index && b.side === 'W')) broken.push({ index, side: 'W', at: at(leaving) });
      }
      cx = nx;
      tx += dtx;
    }
    if (ty <= leaving + EPS) {
      const ny = cy + sy;
      if (ny < 0 || ny >= h) return stop(leaving, { kind: 'none' });
      const index = idx(map, cx, sy > 0 ? ny : cy, cz);
      const wall = map.wallN[index]!;
      if (wallStopsShot(wall, level)) {
        if (!WALLS[wall]!.fragile) return stop(leaving, { kind: 'wall', index, side: 'N' });
        if (!broken.some((b) => b.index === index && b.side === 'N')) broken.push({ index, side: 'N', at: at(leaving) });
      }
      cy = ny;
      ty += dty;
    }
    entered = leaving;
  }
  return stop(range, { kind: 'none' });
}

/** One shot: from a muzzle towards a point, off by as much as the accuracy allows. */
export function fly(
  map: MapState, bodies: readonly Body[], shooterId: number, from: Vec3, aim: Vec3, accuracy: number, rng: Rng,
): Flight {
  const straight = unit3({ x: aim.x - from.x, y: aim.y - from.y, z: aim.z - from.z });
  return trace(map, bodies, shooterId, from, deviate(straight, spreadOf(accuracy), rng));
}

/** The same shot with a perfect aim: what the line of fire runs into. */
export function lineOfFire(map: MapState, bodies: readonly Body[], shooterId: number, from: Vec3, aim: Vec3): Flight {
  return trace(map, bodies, shooterId, from, unit3({ x: aim.x - from.x, y: aim.y - from.y, z: aim.z - from.z }));
}

/** The error function, to about one part in ten million. */
function erf(x: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const poly = ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t;
  return Math.sign(x) * (1 - poly * Math.exp(-x * x));
}

/** A quick estimate of the chance of a hit, worked out rather than tried: the share of shots that
 *  would fall within the body's outline, times the share of the body that is not behind something.
 *  It always gives the same answer for the same positions, which is what planning needs: trial
 *  shots are noisy, and the best of fifty noisy numbers is mostly luck.
 *  `friends` are those the shooter will not fire through: with one of them in the way of any of the five lines,
 *  a shot could as well hit them, and it is not worth taking at all. */
export function roughChance(
  map: MapState, bodies: readonly Body[], shooterId: number, from: Vec3, target: Body, accuracy: number,
  friends?: ReadonlySet<number>,
): number {
  const aim = centreOf(target);
  const dx = aim.x - from.x;
  const dy = aim.y - from.y;
  const flat = Math.hypot(dx, dy) || 1;
  const dist = Math.hypot(flat, aim.z - from.z);
  if (dist > RANGE) return 0;
  const spread = spreadOf(accuracy) * dist;
  const height = target.top - target.bottom;
  const inside = erf(target.radius / (spread * Math.SQRT2)) * erf(height / 2 / (spread * 0.5 * Math.SQRT2));
  // five lines: to the middle of the body, near its top, near its bottom, and to either side
  const sx = (-dy / flat) * target.radius * 0.7;
  const sy = (dx / flat) * target.radius * 0.7;
  const points: Vec3[] = [
    aim,
    { x: aim.x, y: aim.y, z: target.bottom + height * 0.9 },
    { x: aim.x, y: aim.y, z: target.bottom + height * 0.15 },
    { x: aim.x + sx, y: aim.y + sy, z: aim.z },
    { x: aim.x - sx, y: aim.y - sy, z: aim.z },
  ];
  let clear = 0;
  for (const point of points) {
    const { impact } = lineOfFire(map, bodies, shooterId, from, point);
    if (impact.kind !== 'unit') continue;
    if (impact.unitId === target.id) clear++;
    else if (friends?.has(impact.unitId)) return 0;
  }
  return (inside * clear) / points.length;
}

/** What a shot at a body comes to, found by firing a number of trial shots: the chance it hits, and what the shots
 *  that did not hit ran into most often, and where (null if they all hit, or flew on off the site); and whether the
 *  target is further than a shot carries. Cover counts as it should: a target half behind a wall is hit half as
 *  often. The trials use their own dice, so asking does not change what the game will roll next. */
export interface Odds {
  chance: number;
  stoppedBy: Impact | null;
  stoppedAt: Vec3 | null;
  outOfRange: boolean;
  /** Everyone else the shot could hit instead, by the share of trial shots that hit them, the likeliest first:
   *  what warns of friendly fire. */
  struck: { unitId: number; share: number }[];
}

export function shotOdds(
  map: MapState, bodies: readonly Body[], shooterId: number, from: Vec3, target: Body, accuracy: number, trials = 200,
): Odds {
  return trialShots(map, bodies, shooterId, from, centreOf(target), target.id, accuracy, trials);
}

/** A shot at a point rather than at someone (a tile with nobody in it): who it could hit, as in `Odds.struck`. */
export function strayOdds(
  map: MapState, bodies: readonly Body[], shooterId: number, from: Vec3, aim: Vec3, accuracy: number, trials = 200,
): Odds {
  return trialShots(map, bodies, shooterId, from, aim, -1, accuracy, trials);
}

function trialShots(
  map: MapState, bodies: readonly Body[], shooterId: number, from: Vec3, aim: Vec3, targetId: number, accuracy: number, trials: number,
): Odds {
  const rng = makeRng(((shooterId + 1) * 7919) ^ (targetId * 104729) ^ Math.floor(from.x * 31 + from.y * 17 + aim.x * 13 + aim.y * 7));
  const straight = unit3({ x: aim.x - from.x, y: aim.y - from.y, z: aim.z - from.z });
  const spread = spreadOf(accuracy);
  let hits = 0;
  const misses = new Map<string, { impact: Impact; at: Vec3; n: number }>();
  const struck = new Map<number, number>();
  for (let i = 0; i < trials; i++) {
    const { impact, to } = trace(map, bodies, shooterId, from, deviate(straight, spread, rng));
    if (impact.kind === 'unit' && impact.unitId === targetId) hits++;
    else if (impact.kind !== 'none') {
      if (impact.kind === 'unit') struck.set(impact.unitId, (struck.get(impact.unitId) ?? 0) + 1);
      const key = impact.kind === 'unit' ? `u${impact.unitId}` : impact.kind === 'wall' ? `w${impact.index}${impact.side}`
        : impact.kind === 'object' ? `o${impact.index}` : 'g';
      const seen = misses.get(key);
      if (seen) seen.n++;
      else misses.set(key, { impact, at: to, n: 1 });
    }
  }
  let most: { impact: Impact; at: Vec3; n: number } | null = null;
  for (const miss of misses.values()) if (!most || miss.n > most.n) most = miss;
  const dist = Math.hypot(aim.x - from.x, aim.y - from.y, aim.z - from.z);
  return {
    chance: hits / trials, stoppedBy: most?.impact ?? null, stoppedAt: most?.at ?? null, outOfRange: dist > RANGE,
    struck: [...struck].map(([unitId, n]) => ({ unitId, share: n / trials })).sort((a, b) => b.share - a.share),
  };
}

/** The chance that a shot at a body hits it: `shotOdds`, for when nothing else is wanted. */
export function hitChance(
  map: MapState, bodies: readonly Body[], shooterId: number, from: Vec3, target: Body, accuracy: number, trials = 200,
): number {
  return shotOdds(map, bodies, shooterId, from, target, accuracy, trials).chance;
}
