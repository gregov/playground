/* Builds a site from a seed. Out in the open it is ground of one kind or another (farmland with a house,
 * a barn, a fenced field and a raised bank; forest, jungle, desert, snow, mountains), with the landing
 * zone to the south and somewhere to the north the craft that came down or landed. A terror site is a
 * town. Underground there are two more: one of their outposts, and the unit's own base, built from its
 * plan; and one of their outposts is hidden in a town, behind a shop front. Same seed, same site. Each one is lit for the night by its lamps, landing lights and consoles. */

import type { Dir, Facility, IntruderKind, MapState } from '../state/types.ts';
import { type Rng, hash2, makeRng } from '../state/rng.ts';
import { F, LIGHTS, O, OBJECTS, W } from './tiles.ts';
import { type Cell, DX, DY, emptyMap, idx, inBounds } from './grid.ts';
import { tryLift, tryStep } from './movement.ts';

export const SITE_W = 30;
export const SITE_H = 30;
export const SITE_LEVELS = 3;

export interface Site {
  map: MapState;
  /** Where the squad starts, one cell each. */
  spawns: Cell[];
  facing: Dir;
  /** Inside the wreck: where its crew stands guard. In the unit's base, where the raiders come in. */
  posts: Cell[];
  /** Places out on the site that a patrol walks between. */
  waypoints: Cell[];
  /** Where the people of a town are when the squad arrives. */
  civilians: Cell[];
  /** Is the power source still in one piece? A crash can break it. */
  core: boolean;
  /** Where their patrols set out from and come back to: only an outpost hidden in a town has them. */
  patrols: Cell[];
}

/** What the ground is like where a site is. */
export type Terrain = 'farmland' | 'forest' | 'jungle' | 'desert' | 'snow' | 'mountains' | 'town';
export const TERRAINS: readonly Terrain[] = ['farmland', 'forest', 'jungle', 'desert', 'snow', 'mountains', 'town'];

export interface SiteOptions {
  terrain?: Terrain;
  /** The craft on the ground: what kind, and whether it landed whole or came down. A dart that crashed if not given. */
  craft?: { kind: IntruderKind; landed: boolean };
  /** Is it dark there? */
  night?: boolean;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/* The north of the map is cut into four plots; each takes one feature. The south keeps the track
 * and the landing zone. The plots leave a free row and a free column between them. */
const PLOTS: readonly Rect[] = [
  { x: 1, y: 1, w: 13, h: 9 },
  { x: 16, y: 1, w: 13, h: 9 },
  { x: 1, y: 11, w: 13, h: 9 },
  { x: 16, y: 11, w: 13, h: 9 },
];

/** A dart, nose to the north. Rotated when it is placed. */
const DART_PLAN: readonly string[] = [
  '....#....',
  '...###...',
  '..#####..',
  '..#####..',
  '.#######.',
  '#########',
  '##.###.##',
  '#...#...#',
];

/** A barge: a bridge in the nose, and a hold behind it split into two bays. */
const BARGE_PLAN: readonly string[] = [
  '...#####...',
  '..#######..',
  '.#########.',
  '###########',
  '###########',
  '###########',
  '###########',
  '.#########.',
  '..##...##..',
];

/** A spire: a bridge across the nose, and a hold of three bays, a hatch on each flank. */
const SPIRE_PLAN: readonly string[] = [
  '....#####....',
  '..#########..',
  '.###########.',
  '#############',
  '#############',
  '#############',
  '#############',
  '.###########.',
  '..###...###..',
];

class Builder {
  readonly map: MapState = emptyMap(SITE_W, SITE_H, SITE_LEVELS);
  readonly civilians: Cell[] = [];
  core = true;
  terrain: Terrain = 'farmland';
  /** Ground cells that scattered trees and rocks have to leave alone. */
  readonly reserved = new Uint8Array(SITE_W * SITE_H);
  /** Cells that must be reachable on foot from the landing zone for the site to be accepted. */
  readonly mustReach: Cell[] = [];
  readonly posts: Cell[] = [];
  readonly waypoints: Cell[] = [];
  readonly patrols: Cell[] = [];
  readonly rng: Rng;

  constructor(rng: Rng) {
    this.rng = rng;
  }

  floor(x: number, y: number, z: number, id: number): void {
    if (inBounds(this.map, x, y, z)) this.map.floor[idx(this.map, x, y, z)] = id;
  }

  floorAt(x: number, y: number, z: number): number {
    return inBounds(this.map, x, y, z) ? this.map.floor[idx(this.map, x, y, z)]! : F.None;
  }

  obj(x: number, y: number, z: number, id: number): void {
    if (inBounds(this.map, x, y, z)) this.map.obj[idx(this.map, x, y, z)] = id;
  }

  objAt(x: number, y: number, z: number): number {
    return inBounds(this.map, x, y, z) ? this.map.obj[idx(this.map, x, y, z)]! : O.None;
  }

  /** Puts a wall on the edge of a cell: d is 0 (north), 2 (east), 4 (south) or 6 (west). */
  edge(x: number, y: number, z: number, d: Dir, id: number): void {
    const cx = d === 2 ? x + 1 : x;
    const cy = d === 4 ? y + 1 : y;
    if (!inBounds(this.map, cx, cy, z)) return;
    const walls = d === 0 || d === 4 ? this.map.wallN : this.map.wallW;
    walls[idx(this.map, cx, cy, z)] = id;
  }

  edgeAt(x: number, y: number, z: number, d: Dir): number {
    const cx = d === 2 ? x + 1 : x;
    const cy = d === 4 ? y + 1 : y;
    if (!inBounds(this.map, cx, cy, z)) return W.None;
    return (d === 0 || d === 4 ? this.map.wallN : this.map.wallW)[idx(this.map, cx, cy, z)]!;
  }

  reserve(x: number, y: number, w = 1, h = 1, margin = 0): void {
    for (let yy = y - margin; yy < y + h + margin; yy++) {
      for (let xx = x - margin; xx < x + w + margin; xx++) {
        if (xx >= 0 && yy >= 0 && xx < SITE_W && yy < SITE_H) this.reserved[yy * SITE_W + xx] = 1;
      }
    }
  }

  /** Open, unclaimed ground: where a tree may go. */
  free(x: number, y: number): boolean {
    if (x < 0 || y < 0 || x >= SITE_W || y >= SITE_H || this.reserved[y * SITE_W + x]) return false;
    return OPEN_GROUND.has(this.floorAt(x, y, 0)) && this.objAt(x, y, 0) === O.None;
  }
}

/** The floors of open ground, where things grow and a craft can burn a furrow. */
const OPEN_GROUND: ReadonlySet<number> = new Set([F.Grass, F.Meadow, F.Sand, F.Snow, F.Leaves, F.Scree]);

/** The ground of each terrain: its main floor and the one in patches. */
const GROUND: Record<Terrain, readonly [number, number]> = {
  farmland: [F.Grass, F.Meadow],
  forest: [F.Grass, F.Leaves],
  jungle: [F.Leaves, F.Grass],
  desert: [F.Sand, F.Scree],
  snow: [F.Snow, F.Scree],
  mountains: [F.Scree, F.Grass],
  town: [F.Grass, F.Meadow],
};

function ground(b: Builder, seed: number): void {
  const [main, patch] = GROUND[b.terrain];
  for (let y = 0; y < SITE_H; y++) {
    for (let x = 0; x < SITE_W; x++) {
      const n = hash2(x >> 2, y >> 2, seed) * 0.7 + hash2(x, y, seed + 1) * 0.3;
      b.floor(x, y, 0, n > 0.55 ? patch : main);
    }
  }
}

/** A dirt track from the west edge to the east edge, two cells wide. Returns its northern row for each x. */
function track(b: Builder): number[] {
  const top: number[] = [];
  let y = b.rng.int(20, 21);
  let straight = 0;
  for (let x = 0; x < SITE_W; x++) {
    if (straight >= 3 && b.rng.chance(0.35)) {
      y = Math.min(21, Math.max(20, y + (b.rng.chance(0.5) ? 1 : -1)));
      straight = 0;
    }
    straight++;
    top.push(y);
    for (let yy = y; yy <= y + 1; yy++) {
      b.floor(x, yy, 0, F.Dirt);
      b.reserve(x, yy);
    }
  }
  return top;
}

function house(b: Builder, plot: Rect): Cell {
  const rng = b.rng;
  const w = 7;
  const h = 6;
  const x0 = plot.x + rng.int(0, 1);
  const y0 = plot.y + rng.int(0, plot.h - h);
  const x1 = x0 + w - 1;
  const y1 = y0 + h - 1;
  b.reserve(x0, y0, w, h, 1);

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      b.floor(x, y, 0, F.Wood);
      b.floor(x, y, 1, F.Wood);
      b.floor(x, y, 2, F.Roof);
    }
  }
  // Outer walls on both storeys, with a window in every other panel.
  const panel = (n: number): number => (n % 2 === 1 && rng.chance(0.8) ? W.Window : W.Plaster);
  for (let z = 0; z <= 1; z++) {
    for (let x = x0; x <= x1; x++) {
      b.edge(x, y0, z, 0, panel(x - x0));
      b.edge(x, y1, z, 4, panel(x - x0));
    }
    for (let y = y0; y <= y1; y++) {
      b.edge(x0, y, z, 6, panel(y - y0));
      b.edge(x1, y, z, 2, panel(y - y0));
    }
  }

  // Ground floor: a wall splits it into a west room and an east room, joined by a door.
  const keepClear = new Set<string>();
  const clear = (x: number, y: number, z: number): void => void keepClear.add(`${x},${y},${z}`);
  const splitDoor = y0 + rng.int(1, 4);
  for (let y = y0; y <= y1; y++) b.edge(x0 + 4, y, 0, 6, y === splitDoor ? W.Door : W.Plaster);
  clear(x0 + 3, splitDoor, 0);
  clear(x0 + 4, splitDoor, 0);

  const frontX = x0 + rng.int(1, 2);
  b.edge(frontX, y1, 0, 4, W.Door);
  clear(frontX, y1, 0);

  // The stairs go in one of two places, and the back door on the side away from them.
  let stairs: Cell;
  let landing: Cell;
  if (rng.chance(0.5)) {
    stairs = { x: x1, y: y0 + 3, z: 0 }; // east room, climbing north
    landing = { x: x1, y: y0 + 2, z: 1 };
    b.obj(stairs.x, stairs.y, 0, O.StairsN);
    clear(x1, y0 + 4, 0);
    const backX = x0 + rng.int(4, 5);
    b.edge(backX, y0, 0, 0, W.Door);
    clear(backX, y0, 0);
  } else {
    stairs = { x: x0 + 2, y: y0, z: 0 }; // west room, climbing west
    landing = { x: x0 + 1, y: y0, z: 1 };
    b.obj(stairs.x, stairs.y, 0, O.StairsW);
    clear(x0 + 3, y0, 0);
    const backY = y0 + rng.int(1, 4);
    b.edge(x1, backY, 0, 2, W.Door);
    clear(x1, backY, 0);
  }
  clear(stairs.x, stairs.y, 0);
  clear(landing.x, landing.y, 1);
  b.floor(stairs.x, stairs.y, 1, F.None); // the stairwell

  // Upstairs: a north room and a south room.
  const upDoor = x0 + rng.int(1, 4);
  for (let x = x0; x <= x1; x++) {
    if (x === stairs.x && y0 + 3 === stairs.y) continue; // open over the stairwell
    b.edge(x, y0 + 3, 1, 0, x === upDoor ? W.Door : W.Plaster);
  }
  clear(upDoor, y0 + 2, 1);
  clear(upDoor, y0 + 3, 1);

  // Furniture along the outer walls, away from doors and stairs.
  const pieces = [O.Table, O.Shelf, O.Shelf, O.Crate, O.Barrel];
  for (let z = 0; z <= 1; z++) {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const onRing = x === x0 || x === x1 || y === y0 || y === y1;
        if (!onRing || keepClear.has(`${x},${y},${z}`) || b.floorAt(x, y, z) === F.None) continue;
        if (b.objAt(x, y, z) === O.None && rng.chance(0.2)) b.obj(x, y, z, rng.pick(pieces));
      }
    }
  }

  b.mustReach.push({ x: x0 + 1, y: y0 + 2, z: 0 }, { x: x0 + 5, y: y0 + 1, z: 0 }, landing);
  b.mustReach.push({ x: upDoor, y: y0 + 4, z: 1 });
  b.waypoints.push({ x: frontX, y: y1 + 2, z: 0 }, { x: x0 + 1, y: y0 + 2, z: 0 });
  return { x: frontX, y: y1 + 1, z: 0 };
}

function barn(b: Builder, x0: number, y0: number): void {
  const w = 4;
  const h = 5;
  const x1 = x0 + w - 1;
  const y1 = y0 + h - 1;
  b.reserve(x0, y0, w, h, 1);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      b.floor(x, y, 0, F.Stone);
      b.floor(x, y, 1, F.Roof);
    }
  }
  for (let x = x0; x <= x1; x++) {
    b.edge(x, y0, 0, 0, W.Plank);
    b.edge(x, y1, 0, 4, W.Plank);
  }
  for (let y = y0; y <= y1; y++) {
    b.edge(x0, y, 0, 6, W.Plank);
    b.edge(x1, y, 0, 2, W.Plank);
  }
  // a double door on the south side, one leaf left open
  b.edge(x0 + 1, y1, 0, 4, W.Door);
  b.edge(x0 + 2, y1, 0, 4, W.DoorOpen);
  const stock = [O.Hay, O.Hay, O.Crate, O.Barrel];
  for (let x = x0; x <= x1; x++) if (b.rng.chance(0.75)) b.obj(x, y0, 0, b.rng.pick(stock));
  if (b.rng.chance(0.6)) b.obj(x0, y0 + 1, 0, O.Hay);
  if (b.rng.chance(0.6)) b.obj(x1, y0 + 2, 0, O.Crate);
  b.mustReach.push({ x: x0 + 1, y: y0 + 3, z: 0 });
  b.waypoints.push({ x: x0 + 2, y: y1 + 2, z: 0 });
}

function farm(b: Builder, plot: Rect): Cell {
  const door = house(b, plot);
  barn(b, plot.x + 9, plot.y + b.rng.int(0, plot.h - 5));
  return door;
}

function field(b: Builder, plot: Rect): void {
  const rng = b.rng;
  const w = rng.int(8, 11);
  const h = rng.int(5, 7);
  const x0 = plot.x + rng.int(0, plot.w - w);
  const y0 = plot.y + rng.int(0, plot.h - h);
  const x1 = x0 + w - 1;
  const y1 = y0 + h - 1;
  b.reserve(x0, y0, w, h, 1);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) b.floor(x, y, 0, F.Crop);
  // A fence all round, with gaps to walk through.
  const gapsX = [x0 + rng.int(1, 3), x1 - rng.int(1, 3)];
  const gapsY = [y0 + rng.int(1, h - 2)];
  for (let x = x0; x <= x1; x++) {
    if (!gapsX.includes(x)) b.edge(x, y0, 0, 0, W.Fence);
    if (!gapsX.includes(x + 1)) b.edge(x, y1, 0, 4, W.Fence);
  }
  for (let y = y0; y <= y1; y++) {
    if (!gapsY.includes(y)) b.edge(x0, y, 0, 6, W.Fence);
    if (!gapsY.includes(y - 1)) b.edge(x1, y, 0, 2, W.Fence);
  }
  for (let n = rng.int(2, 3); n > 0; n--) b.obj(rng.int(x0 + 1, x1 - 1), rng.int(y0 + 1, y1 - 1), 0, O.Hay);
  b.waypoints.push({ x: gapsX[0]!, y: y0 - 1, z: 0 }, { x: x1 + 1, y: y1 + 1, z: 0 });
}

/** Raised ground, one level up, with a slope on its south side and one on its east side. */
function bank(b: Builder, plot: Rect): void {
  const rng = b.rng;
  const w = rng.int(6, 8);
  const h = rng.int(5, 7);
  const x0 = plot.x + rng.int(0, plot.w - w - 1);
  const y0 = plot.y + rng.int(0, plot.h - h - 1);
  b.reserve(x0, y0, w + 1, h + 1, 1);

  const inside = (x: number, y: number): boolean => x >= x0 && y >= y0 && x < x0 + w && y < y0 + h;
  const cut = new Set<number>();
  for (const [cx, cy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
    if (!rng.chance(0.75)) continue;
    const cw = rng.int(1, 2);
    const ch = rng.int(1, 2);
    for (let yy = 0; yy < ch; yy++) {
      for (let xx = 0; xx < cw; xx++) {
        cut.add((cy ? y0 + h - 1 - yy : y0 + yy) * SITE_W + (cx ? x0 + w - 1 - xx : x0 + xx));
      }
    }
  }
  const onBank = (x: number, y: number): boolean => inside(x, y) && !cut.has(y * SITE_W + x);

  const rampS = { x: x0 + (w >> 1), y: y0 + h };
  const rampE = { x: x0 + w, y: y0 + (h >> 1) };
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      if (!onBank(x, y)) continue;
      const [main, patch] = GROUND[b.terrain];
      b.obj(x, y, 0, O.Earth);
      b.floor(x, y, 0, F.Dirt);
      b.floor(x, y, 1, hash2(x, y, 7) > 0.5 ? patch : main);
      const top = (x === rampS.x && y === rampS.y - 1) || (x === rampE.x - 1 && y === rampE.y);
      if (top) continue;
      const roll = rng.next();
      const flora = FLORA[b.terrain];
      if (roll < 0.07 && flora.trees.length > 0) b.obj(x, y, 1, rng.pick(flora.trees));
      else if (roll < 0.14) b.obj(x, y, 1, O.Rock);
      else if (roll < 0.22 && flora.small.length > 0) b.obj(x, y, 1, rng.pick(flora.small));
    }
  }
  b.obj(rampS.x, rampS.y, 0, O.RampN);
  b.floor(rampS.x, rampS.y, 0, F.Dirt);
  b.obj(rampE.x, rampE.y, 0, O.RampW);
  b.floor(rampE.x, rampE.y, 0, F.Dirt);
  b.mustReach.push({ x: rampS.x, y: rampS.y - 1, z: 1 }, { x: rampE.x - 1, y: rampE.y, z: 1 });
  b.waypoints.push({ x: rampS.x, y: rampS.y - 1, z: 1 }, { x: rampS.x, y: rampS.y + 2, z: 0 }, { x: rampE.x + 2, y: rampE.y, z: 0 });
}

/** The craft: hull, hatches and compartments. One that crashed has ploughed a burnt furrow on the way in,
 *  may have a flank torn open, and has broken some of what is inside it, the power source perhaps; one
 *  that landed is whole. */
function wreck(b: Builder, plot: Rect, kind: IntruderKind, landed: boolean): void {
  const rng = b.rng;
  const small = kind === 'dart' || kind === 'needle';
  const plan = kind === 'spire' ? SPIRE_PLAN : small ? DART_PLAN : BARGE_PLAN;
  const planW = plan[0]!.length;
  const planH = plan.length;
  // Quarter turns clockwise. The tail, where the furrow starts, ends up pointing south or along the row.
  const turns = small ? rng.pick([0, 0, 1, 3]) : rng.pick([0, 0, 2]);
  const size = turns % 2 === 0 ? { w: planW, h: planH } : { w: planH, h: planW };
  const x0 = plot.x + rng.int(0, Math.max(0, plot.w - size.w));
  const y0 = plot.y + rng.int(0, Math.max(0, plot.h - size.h));
  b.reserve(x0, y0, size.w, size.h, 2);

  const place = (lx: number, ly: number): [number, number] => {
    let x = lx;
    let y = ly;
    let ch = planH;
    let cw = planW;
    for (let i = 0; i < turns; i++) {
      [x, y] = [ch - 1 - y, x];
      [cw, ch] = [ch, cw];
    }
    return [x0 + x, y0 + y];
  };
  const turn = (d: Dir): Dir => ((d + 2 * turns) % 8) as Dir;
  const isHull = (lx: number, ly: number): boolean => plan[ly]?.[lx] === '#';

  for (let ly = 0; ly < planH; ly++) {
    for (let lx = 0; lx < planW; lx++) {
      if (!isHull(lx, ly)) continue;
      const [x, y] = place(lx, ly);
      b.floor(x, y, 0, F.Hull);
      b.floor(x, y, 1, F.HullRoof);
      b.obj(x, y, 0, O.None);
      for (const d of [0, 2, 4, 6] as const) {
        if (!isHull(lx + DX[d]!, ly + DY[d]!)) b.edge(x, y, 0, turn(d), W.Hull);
      }
    }
  }
  const edge = (lx: number, ly: number, d: Dir, id: number): void => {
    const [x, y] = place(lx, ly);
    b.edge(x, y, 0, turn(d), id);
  };
  // a crash breaks some of what is inside
  const put = (lx: number, ly: number, id: number, fragile = true): void => {
    const [x, y] = place(lx, ly);
    b.obj(x, y, 0, !landed && fragile && rng.chance(0.35) ? O.Rubble : id);
  };
  const post = (lx: number, ly: number): void => {
    const [x, y] = place(lx, ly);
    b.posts.push({ x, y, z: 0 });
  };

  const tailX = planW >> 1;
  let hatchSide: 'west' | 'east';
  if (small) {
    // A bulkhead closes the nose off from the bay, with a hatch in the middle.
    for (let lx = 2; lx <= 6; lx++) edge(lx, 2, 4, lx === 4 ? W.HullDoor : W.Hull);
    hatchSide = rng.chance(0.5) ? 'west' : 'east';
    edge(hatchSide === 'west' ? 0 : 8, 5, hatchSide === 'west' ? 6 : 2, W.HullDoor);
    put(4, 0, O.Console);
    put(2, 2, O.Console);
    put(6, 2, O.Console);
    put(1, 4, O.Console);
    put(7, 4, O.Console);
    const coreLost = !landed && rng.chance(0.25);
    put(4, 7, coreLost ? O.Rubble : O.Core, false);
    b.core = !coreLost;
    post(4, 4);
    post(4, 1);
    post(3, 3);
    post(5, 5);
    const [bx, by] = place(4, 4);
    const [nx, ny] = place(4, 1);
    b.mustReach.push({ x: bx, y: by, z: 0 }, { x: nx, y: ny, z: 0 });
  } else if (kind === 'spire') {
    // A bulkhead behind the bridge, and two walls across the hold making three bays, each with a gap.
    for (let lx = 1; lx <= 11; lx++) edge(lx, 2, 4, lx === 6 ? W.HullDoor : W.Hull);
    for (let ly = 3; ly <= 7; ly++) {
      if (ly === 5) continue;
      edge(4, ly, 6, W.Hull);
      edge(9, ly, 6, W.Hull);
    }
    hatchSide = 'west';
    edge(0, 5, 6, W.HullDoor);
    edge(12, 5, 2, W.HullDoor);
    for (const [lx, ly] of [[6, 0], [4, 1], [8, 1], [2, 2], [10, 2]] as const) put(lx, ly, O.Console);
    for (const [lx, ly] of [[1, 7], [2, 7], [11, 7], [10, 7], [3, 3]] as const) put(lx, ly, O.Crate);
    const coreLost = !landed && rng.chance(0.25);
    put(6, 6, coreLost ? O.Rubble : O.Core, false);
    b.core = !coreLost;
    for (const [lx, ly] of [[6, 1], [2, 4], [6, 4], [10, 4], [2, 6], [10, 6], [7, 7], [5, 7]] as const) post(lx, ly);
    for (const [lx, ly] of [[6, 1], [2, 5], [6, 5], [10, 5]] as const) {
      const [x, y] = place(lx, ly);
      b.mustReach.push({ x, y, z: 0 });
    }
    // Over the bridge, a command deck, reached by a lift pad on each level.
    for (let ly = 0; ly <= 2; ly++) {
      for (let lx = 0; lx < planW; lx++) {
        if (!isHull(lx, ly)) continue;
        const [x, y] = place(lx, ly);
        b.floor(x, y, 1, F.Hull);
        b.floor(x, y, 2, F.HullRoof);
        for (const d of [0, 2, 4, 6] as const) {
          const nx = lx + DX[d]!;
          const ny = ly + DY[d]!;
          if (!isHull(nx, ny) || ny > 2) b.edge(x, y, 1, turn(d), W.Hull);
        }
      }
    }
    const [px, py] = place(5, 1);
    b.obj(px, py, 0, O.LiftPad);
    b.obj(px, py, 1, O.LiftPad);
    const [cx, cy] = place(6, 0);
    b.obj(cx, cy, 1, O.Console);
    const [gx, gy] = place(8, 1);
    b.posts.splice(1, 0, { x: gx, y: gy, z: 1 });
    b.mustReach.push({ x: gx, y: gy, z: 1 });
  } else {
    // A bulkhead between the bridge and the hold, and a wall down the middle of the hold with a gap in it.
    for (let lx = 1; lx <= 9; lx++) edge(lx, 2, 4, lx === 5 ? W.HullDoor : W.Hull);
    for (let ly = 3; ly <= 7; ly++) if (ly !== 5) edge(5, ly, 6, W.Hull);
    hatchSide = 'west';
    edge(0, 5, 6, W.HullDoor);
    edge(10, 5, 2, W.HullDoor);
    put(5, 0, O.Console);
    put(3, 1, O.Console);
    put(7, 1, O.Console);
    put(1, 3, O.Console);
    put(9, 3, O.Console);
    for (const [lx, ly] of [[8, 7], [9, 6], [7, 7]] as const) put(lx, ly, O.Crate);
    const coreLost = !landed && rng.chance(0.25);
    put(2, 6, coreLost ? O.Rubble : O.Core, false);
    b.core = !coreLost;
    post(5, 1);
    post(3, 4);
    post(8, 4);
    post(2, 7);
    post(7, 5);
    post(4, 6);
    const [bx, by] = place(5, 1);
    const [lx, ly] = place(3, 5);
    const [rx, ry] = place(8, 5);
    b.mustReach.push({ x: bx, y: by, z: 0 }, { x: lx, y: ly, z: 0 }, { x: rx, y: ry, z: 0 });
  }
  const [hx, hy] = place(hatchSide === 'west' ? -2 : planW + 1, 5);
  b.waypoints.push({ x: hx, y: hy, z: 0 });
  if (landed) return;

  // The flank away from the hatch may have been torn open.
  if (rng.chance(small ? 0.6 : 0.8)) {
    const lx = hatchSide === 'west' ? planW - 1 : 0;
    const ly = small ? 7 : 6;
    edge(lx, ly, hatchSide === 'west' ? 2 : 6, W.None);
    const [x, y] = place(lx, ly);
    b.obj(x, y, 0, O.Rubble);
  }

  // Scorched ground close to the hull.
  for (let ly = -1; ly <= planH; ly++) {
    for (let lx = -1; lx <= planW; lx++) {
      if (isHull(lx, ly)) continue;
      const near = [0, 2, 4, 6].some((d) => isHull(lx + DX[d]!, ly + DY[d]!));
      const [x, y] = place(lx, ly);
      if (near && rng.chance(0.7) && b.floorAt(x, y, 0) !== F.None) scorch(b, x, y);
    }
  }

  // The furrow: a burnt strip running back from the tail until something solid stops it.
  const back = turn(4);
  const side = turn(2);
  const [tx, ty] = place(tailX, planH);
  const length = rng.int(7, 10);
  for (let i = 0; i < length; i++) {
    const cx = tx + DX[back]! * i;
    const cy = ty + DY[back]! * i;
    if (!burnable(b, cx, cy)) break;
    for (let off = -1; off <= 1; off++) {
      const x = cx + DX[side]! * off;
      const y = cy + DY[side]! * off;
      if (off !== 0 && (!burnable(b, x, y) || rng.chance(i >= length - 2 ? 0.7 : 0.25))) continue;
      scorch(b, x, y);
      b.reserve(x, y);
      if (off !== 0 && rng.chance(0.14)) b.obj(x, y, 0, O.Debris);
      else if (rng.chance(0.14)) b.obj(x, y, 0, O.Rubble);
    }
  }
  const behind = { x: tx + DX[back]! * 3, y: ty + DY[back]! * 3, z: 0 };
  if (burnable(b, behind.x, behind.y)) b.waypoints.push(behind);
}

function burnable(b: Builder, x: number, y: number): boolean {
  if (!inBounds(b.map, x, y, 0)) return false;
  const floor = b.floorAt(x, y, 0);
  const soft = OPEN_GROUND.has(floor) || floor === F.Crop || floor === F.Dirt || floor === F.Scorch;
  const under = b.objAt(x, y, 0);
  return soft && b.floorAt(x, y, 1) === F.None && OBJECTS[under]!.climb === undefined && under !== O.Earth;
}

/** Burns a cell: bare ground, nothing left standing, and any fence on its edges gone. */
function scorch(b: Builder, x: number, y: number): void {
  if (!burnable(b, x, y)) return;
  b.floor(x, y, 0, F.Scorch);
  b.obj(x, y, 0, O.None);
  for (const d of [0, 2, 4, 6] as const) {
    const wall = b.edgeAt(x, y, 0, d);
    if (wall === W.Fence || wall === W.Hedge || wall === W.StoneLow) b.edge(x, y, 0, d, W.None);
  }
}

/** The landing zone: a mat with a light at each corner, and a path up to the track. */
function landingZone(b: Builder, trackTop: readonly number[]): Cell[] {
  // six cells by five, a light at each corner: room inside for twelve, and the edges for what the hold carries
  const x0 = b.rng.int(8, 18);
  const y0 = 24;
  b.reserve(x0, y0, 6, 5, 2);
  for (let y = y0; y < y0 + 5; y++) for (let x = x0; x < x0 + 6; x++) b.floor(x, y, 0, F.Pad);
  for (const [x, y] of [[x0, y0], [x0 + 5, y0], [x0, y0 + 4], [x0 + 5, y0 + 4]] as const) b.obj(x, y, 0, O.Beacon);
  for (let x = x0 + 1; x <= x0 + 2; x++) {
    for (let y = trackTop[x]! + 2; y < y0; y++) b.floor(x, y, 0, F.Dirt);
  }
  // the front row first, nearest the way out, then the rows behind it
  const spawns: Cell[] = [];
  for (let y = y0 + 1; y <= y0 + 3; y++) for (const dx of [1, 2, 3, 4]) spawns.push({ x: x0 + dx, y, z: 0 });
  return spawns;
}

/** Hedges and low walls along the north side of the track, in runs with gaps between them. */
function hedgerows(b: Builder, trackTop: readonly number[], keepOpen: readonly number[]): void {
  const rng = b.rng;
  let x = rng.int(0, 3);
  while (x < SITE_W) {
    const kind = rng.chance(0.6) ? W.Hedge : W.StoneLow;
    const run = rng.int(3, 6);
    for (let i = 0; i < run && x < SITE_W; i++, x++) {
      const level = trackTop[x] === trackTop[Math.max(0, x - 1)] && trackTop[x] === trackTop[Math.min(SITE_W - 1, x + 1)];
      const open = keepOpen.some((k) => Math.abs(k - x) <= 1);
      const free = b.edgeAt(x, trackTop[x]!, 0, 0) === W.None;
      if (level && !open && free && b.floorAt(x, trackTop[x]! - 1, 0) !== F.Scorch) b.edge(x, trackTop[x]!, 0, 0, kind);
    }
    x += rng.int(2, 4);
  }
}

/** What grows in each terrain: its trees, its small plants, and how thick they are. */
const FLORA: Record<Terrain, { trees: readonly number[]; small: readonly number[]; clumps: [number, number]; scatter: number; rocks: number }> = {
  farmland: { trees: [O.Tree, O.Tree, O.Pine], small: [O.Bush], clumps: [8, 11], scatter: 1, rocks: 0.01 },
  forest: { trees: [O.Tree, O.Pine, O.Pine], small: [O.Bush], clumps: [15, 19], scatter: 1.6, rocks: 0.01 },
  jungle: { trees: [O.Palm, O.Palm, O.Tree], small: [O.Bush, O.Bush], clumps: [16, 20], scatter: 2.2, rocks: 0.005 },
  desert: { trees: [], small: [O.Cactus], clumps: [3, 5], scatter: 0.4, rocks: 0.025 },
  snow: { trees: [O.Pine], small: [], clumps: [6, 9], scatter: 0.6, rocks: 0.02 },
  mountains: { trees: [O.Pine], small: [O.Bush], clumps: [4, 6], scatter: 0.5, rocks: 0.04 },
  town: { trees: [O.Tree], small: [O.Bush], clumps: [0, 1], scatter: 0.3, rocks: 0 },
};

function vegetation(b: Builder, spawns: readonly Cell[]): void {
  const rng = b.rng;
  const flora = FLORA[b.terrain];
  const nearSquad = (x: number, y: number): boolean => spawns.some((s) => Math.abs(s.x - x) <= 3 && Math.abs(s.y - y) <= 3);
  const spread = (r: number): number => Math.round((rng.next() + rng.next() + rng.next() - 1.5) * r);
  const plant = (x: number, y: number, id: number): void => {
    if (b.free(x, y) && !nearSquad(x, y)) b.obj(x, y, 0, id);
  };

  for (let n = rng.int(...flora.clumps); n > 0; n--) {
    const cx = rng.int(1, SITE_W - 2);
    const cy = rng.int(1, SITE_H - 2);
    if (!b.free(cx, cy)) continue;
    if (flora.trees.length > 0) for (let k = rng.int(4, 9); k > 0; k--) plant(cx + spread(2.2), cy + spread(2.2), rng.pick(flora.trees));
    if (flora.small.length > 0) for (let k = rng.int(2, 4); k > 0; k--) plant(cx + spread(3), cy + spread(3), rng.pick(flora.small));
  }
  for (let y = 0; y < SITE_H; y++) {
    for (let x = 0; x < SITE_W; x++) {
      const roll = rng.next();
      if (roll < 0.012 * flora.scatter && flora.trees.length > 0) plant(x, y, rng.pick(flora.trees));
      else if (roll < 0.03 * flora.scatter && flora.small.length > 0) plant(x, y, rng.pick(flora.small));
      else if (roll > 1 - flora.rocks) plant(x, y, O.Rock);
    }
  }
}

/** A thick stand of trees, with a way through it. */
function grove(b: Builder, plot: Rect): void {
  const rng = b.rng;
  const flora = FLORA[b.terrain];
  const trees = flora.trees.length > 0 ? flora.trees : [O.Rock];
  const pathY = plot.y + rng.int(2, plot.h - 3);
  for (let y = plot.y; y < plot.y + plot.h; y++) {
    for (let x = plot.x; x < plot.x + plot.w; x++) {
      if (Math.abs(y - pathY) <= 0 || !b.free(x, y)) continue;
      const roll = rng.next();
      if (roll < 0.38) b.obj(x, y, 0, rng.pick(trees));
      else if (roll < 0.5 && flora.small.length > 0) b.obj(x, y, 0, rng.pick(flora.small));
    }
  }
  b.reserve(plot.x, plot.y, plot.w, plot.h);
  b.waypoints.push({ x: plot.x + 1, y: pathY, z: 0 }, { x: plot.x + plot.w - 2, y: pathY, z: 0 });
}

/** What is left of a stone building: low walls with gaps, a stone floor, rubble. */
function ruin(b: Builder, plot: Rect): void {
  const rng = b.rng;
  const w = rng.int(6, 9);
  const h = rng.int(5, 7);
  const x0 = plot.x + rng.int(0, plot.w - w);
  const y0 = plot.y + rng.int(0, plot.h - h);
  const x1 = x0 + w - 1;
  const y1 = y0 + h - 1;
  b.reserve(x0, y0, w, h, 1);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) b.floor(x, y, 0, F.Stone);
  const wall = (): number => (rng.chance(0.25) ? W.None : rng.chance(0.3) ? W.Plaster : W.StoneLow);
  for (let x = x0; x <= x1; x++) {
    b.edge(x, y0, 0, 0, wall());
    b.edge(x, y1, 0, 4, wall());
  }
  for (let y = y0; y <= y1; y++) {
    b.edge(x0, y, 0, 6, wall());
    b.edge(x1, y, 0, 2, wall());
  }
  b.edge(x0 + (w >> 1), y1, 0, 4, W.None);
  for (let n = rng.int(3, 6); n > 0; n--) b.obj(rng.int(x0, x1), rng.int(y0, y1), 0, O.Rubble);
  b.mustReach.push({ x: x0 + (w >> 1), y: y0 + (h >> 1), z: 0 });
  b.waypoints.push({ x: x0 + (w >> 1), y: y1 + 2, z: 0 }, { x: x0 + 1, y: y0 + 1, z: 0 });
}

/** Boulders, close together. */
function rockfield(b: Builder, plot: Rect): void {
  const rng = b.rng;
  for (let y = plot.y; y < plot.y + plot.h; y++) {
    for (let x = plot.x; x < plot.x + plot.w; x++) if (b.free(x, y) && rng.chance(0.16)) b.obj(x, y, 0, O.Rock);
  }
  b.reserve(plot.x, plot.y, plot.w, plot.h);
  b.waypoints.push({ x: plot.x + (plot.w >> 1), y: plot.y + (plot.h >> 1), z: 0 });
}

/** Can every listed cell be walked to from the start? Closed doors count as open: they can be opened. */
function allReachable(map: MapState, start: Cell, targets: readonly Cell[]): boolean {
  const seen = new Uint8Array(map.floor.length);
  const queue = [idx(map, start.x, start.y, start.z)];
  seen[queue[0]!] = 1;
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head]!;
    const x = cur % map.w;
    const rest = (cur - x) / map.w;
    const y = rest % map.h;
    const z = (rest - y) / map.h;
    const steps = [...Array.from({ length: 8 }, (_, d) => tryStep(map, x, y, z, d as Dir)), tryLift(map, x, y, z, true), tryLift(map, x, y, z, false)];
    for (const step of steps) {
      if (!step) continue;
      const next = idx(map, step.x, step.y, step.z);
      if (seen[next]) continue;
      seen[next] = 1;
      queue.push(next);
    }
  }
  return targets.every((t) => seen[idx(map, t.x, t.y, t.z)] === 1);
}

/** The three features dealt out to the plots the craft is not in, by terrain. Each one returns, if it has
 *  one, a door a path should lead down to the track from. */
const FEATURES: Record<Exclude<Terrain, 'town'>, readonly ((b: Builder, plot: Rect) => Cell | void)[]> = {
  farmland: [farm, field, bank],
  forest: [house, grove, bank],
  jungle: [grove, grove, bank],
  desert: [ruin, rockfield, bank],
  snow: [house, grove, bank],
  mountains: [bank, bank, rockfield],
};

function build(seed: number, options: SiteOptions): { site: Site; ok: boolean } {
  const rng = makeRng(seed);
  const b = new Builder(rng);
  b.terrain = options.terrain ?? 'farmland';
  if (b.terrain === 'town') return town(b, seed, options);
  ground(b, seed);
  const trackTop = track(b);

  // The craft always comes down in one of the two far plots; the rest is dealt out at random.
  const wreckPlot = rng.int(0, 1);
  const others = rng.shuffle([0, 1, 2, 3].filter((p) => p !== wreckPlot));
  const features = FEATURES[b.terrain];
  let frontDoor: Cell | null = null;
  let doorPlot = -1;
  others.forEach((plot, n) => {
    const door = features[n]!(b, PLOTS[plot]!);
    if (door && !frontDoor) {
      frontDoor = door;
      doorPlot = plot;
    }
  });
  const spawns = landingZone(b, trackTop);
  wreck(b, PLOTS[wreckPlot]!, options.craft?.kind ?? 'dart', options.craft?.landed ?? false);

  // A path from the front door down to the track, when the house is on the near side.
  const keepOpen = [spawns[0]!.x, spawns[1]!.x];
  const door = frontDoor as Cell | null;
  if (door && doorPlot >= 2) {
    for (let y = door.y; y < trackTop[door.x]!; y++) {
      b.floor(door.x, y, 0, F.Dirt);
      b.reserve(door.x, y);
    }
    keepOpen.push(door.x);
  }
  if (b.terrain === 'farmland' || b.terrain === 'forest') hedgerows(b, trackTop, keepOpen);
  vegetation(b, spawns);

  for (const x of [3, 14, 26]) b.waypoints.push({ x, y: trackTop[x]!, z: 0 });
  return finish(b, spawns, options);
}

/** Keeps the waypoints a unit can stand on, lights the site, and checks that everything that matters can be
 *  walked to from where the squad starts. */
function finish(b: Builder, spawns: Cell[], options: SiteOptions): { site: Site; ok: boolean } {
  const usable = (c: Cell): boolean => {
    if (!inBounds(b.map, c.x, c.y, c.z)) return false;
    const i = idx(b.map, c.x, c.y, c.z);
    const obj = OBJECTS[b.map.obj[i]!]!;
    return b.map.floor[i] !== F.None && b.map.floor[i] !== F.Pad && b.map.floor[i] !== F.Lift && !obj.blocksMove && obj.climb === undefined;
  };
  const waypoints = b.waypoints.filter(usable);
  const civilians = b.civilians.filter(usable);
  light(b.map, options.night ?? false);
  const ok = allReachable(b.map, spawns[0]!, [...b.mustReach, ...waypoints, ...civilians]);
  return { site: { map: b.map, spawns, facing: 0, posts: b.posts, waypoints, civilians, core: b.core, patrols: b.patrols }, ok };
}

/** Marks what is lit: round every lamp, landing light and console, as far as each one reaches, on its own level. */
export function light(map: MapState, night: boolean): void {
  map.night = night;
  const lit = new Array<number>(map.floor.length).fill(0);
  for (let z = 0; z < map.levels; z++) {
    for (let y = 0; y < map.h; y++) {
      for (let x = 0; x < map.w; x++) {
        const reach = LIGHTS[map.obj[idx(map, x, y, z)]!];
        if (!reach) continue;
        for (let dy = -reach; dy <= reach; dy++) {
          for (let dx = -reach; dx <= reach; dx++) {
            if (dx * dx + dy * dy > reach * reach || !inBounds(map, x + dx, y + dy, z)) continue;
            lit[idx(map, x + dx, y + dy, z)] = 1;
          }
        }
      }
    }
  }
  map.light = lit;
}

/* ---------- a town ---------- */

/** A town, for a terror site: two streets crossing, pavements with lamps, cars, houses and shops, and in one of
 *  the blocks the craft they came in. The landing zone is in the park to the south. */
function town(b: Builder, seed: number, options: SiteOptions): { site: Site; ok: boolean } {
  const rng = b.rng;
  ground(b, seed);
  // the high street, east to west: it is the track the landing zone's path joins
  const trackTop: number[] = [];
  for (let x = 0; x < SITE_W; x++) {
    trackTop.push(20);
    for (const y of [20, 21]) {
      b.floor(x, y, 0, F.Road);
      b.reserve(x, y);
    }
    for (const y of [19, 22]) {
      b.floor(x, y, 0, F.Paving);
      b.reserve(x, y);
    }
  }
  // a cross street, north to south, and a back street
  for (let y = 0; y < 19; y++) {
    for (const x of [14, 15]) {
      b.floor(x, y, 0, F.Road);
      b.reserve(x, y);
    }
    for (const x of [13, 16]) {
      b.floor(x, y, 0, F.Paving);
      b.reserve(x, y);
    }
  }
  for (let x = 0; x < SITE_W; x++) {
    if (x >= 13 && x <= 16) continue;
    b.floor(x, 9, 0, F.Paving);
    b.reserve(x, 9);
  }
  // lamps along the pavements, cars along the roads
  for (let x = 2; x < SITE_W; x += 6) {
    b.obj(x, 19, 0, O.Lamp);
    b.obj(x + 3, 22, 0, O.Lamp);
  }
  for (let y = 3; y < 19; y += 6) {
    b.obj(13, y, 0, O.Lamp);
    b.obj(16, y + 3, 0, O.Lamp);
  }
  for (let n = rng.int(3, 5); n > 0; n--) {
    const onHigh = rng.chance(0.6);
    const x = onHigh ? rng.int(1, SITE_W - 2) : rng.pick([14, 15]);
    const y = onHigh ? rng.pick([20, 21]) : rng.int(1, 17);
    if (b.objAt(x, y, 0) === O.None) b.obj(x, y, 0, O.Car);
  }

  // four blocks: the craft in one of the two to the north, houses and shops in the rest
  const blocks: Rect[] = [
    { x: 1, y: 0, w: 12, h: 9 },
    { x: 17, y: 0, w: 12, h: 9 },
    { x: 1, y: 10, w: 12, h: 9 },
    { x: 17, y: 10, w: 12, h: 9 },
  ];
  const craftBlock = rng.int(0, 1);
  wreck(b, { x: blocks[craftBlock]!.x, y: blocks[craftBlock]!.y, w: 13, h: 9 }, options.craft?.kind ?? 'barge', options.craft?.landed ?? true);
  for (const [n, block] of blocks.entries()) {
    if (n === craftBlock) continue;
    const door = house(b, { x: block.x, y: block.y + (n >= 2 ? 1 : 0), w: 7, h: block.h - 2 });
    for (let y = door.y; y <= block.y + block.h - 1 && y < 19; y++) {
      if (b.floorAt(door.x, y, 0) !== F.Wood) b.floor(door.x, y, 0, F.Paving);
    }
    shop(b, { x: block.x + 8, y: block.y + 1, w: 4, h: 6 });
    b.civilians.push({ x: door.x, y: door.y - 2, z: 0 }, { x: door.x + 1, y: door.y - 3, z: 0 });
  }
  // people out on the streets
  for (let n = 0; n < 6; n++) b.civilians.push({ x: rng.int(1, SITE_W - 2), y: rng.pick([19, 22, 9]), z: 0 });
  for (let n = 0; n < 3; n++) b.civilians.push({ x: rng.pick([13, 16]), y: rng.int(1, 17), z: 0 });

  const spawns = landingZone(b, trackTop);
  vegetation(b, spawns);
  for (const c of [{ x: 3, y: 20 }, { x: 26, y: 21 }, { x: 14, y: 3 }, { x: 15, y: 15 }]) b.waypoints.push({ ...c, z: 0 });
  return finish(b, spawns, { ...options, night: options.night });
}

/** A shop: one storey, a big window either side of the door onto the street, shelves inside. */
function shop(b: Builder, plot: Rect): void {
  const rng = b.rng;
  const { x: x0, y: y0, w, h } = plot;
  const x1 = x0 + w - 1;
  const y1 = y0 + h - 1;
  b.reserve(x0, y0, w, h, 0);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      b.floor(x, y, 0, F.Stone);
      b.floor(x, y, 1, F.Roof);
    }
  }
  for (let x = x0; x <= x1; x++) {
    b.edge(x, y0, 0, 0, W.Plaster);
    b.edge(x, y1, 0, 4, x === x0 + 1 ? W.Door : W.Window);
  }
  for (let y = y0; y <= y1; y++) {
    b.edge(x0, y, 0, 6, W.Plaster);
    b.edge(x1, y, 0, 2, W.Plaster);
  }
  for (let x = x0; x <= x1; x++) if (rng.chance(0.6)) b.obj(x, y0, 0, O.Shelf);
  if (rng.chance(0.5)) b.obj(x1, y0 + 2, 0, O.Crate);
  b.mustReach.push({ x: x0 + 1, y: y1 - 1, z: 0 });
  b.civilians.push({ x: x0 + 2, y: y1 - 1, z: 0 });
}

/** Builds the site for a seed. A layout where something important is walled in is thrown away
 *  and the next seed tried, so the result is always playable. */
export function generateSite(seed: number, options: SiteOptions = {}): Site {
  let last: Site | null = null;
  for (let attempt = 0; attempt < 40; attempt++) {
    const { site, ok } = build((seed + attempt * 7919) >>> 0, options);
    if (ok) return site;
    last = site;
  }
  return last!;
}

/* ---------- underground ---------- */

/** Walls every edge between a floor and the rock round it, and between two different rooms, but for the doors
 *  asked for. `zone` gives each floored cell the room it belongs to; 0 is rock. */
function wallUp(b: Builder, zone: (x: number, y: number) => number, wall: number, doors: ReadonlySet<string>, door: number): void {
  for (let y = 0; y <= SITE_H; y++) {
    for (let x = 0; x <= SITE_W; x++) {
      const here = zone(x, y);
      // the north edge of (x, y), between it and (x, y - 1)
      const north = zone(x, y - 1);
      if ((here || north) && here !== north && y < SITE_H + 1) {
        const at = y < SITE_H ? { x, y, d: 0 as Dir } : { x, y: y - 1, d: 4 as Dir };
        if (here && north && doors.has(`${x},${y},N`)) b.edge(at.x, at.y, 0, at.d, door);
        else b.edge(at.x, at.y, 0, at.d, wall);
      }
      const west = zone(x - 1, y);
      if ((here || west) && here !== west) {
        const at = x < SITE_W ? { x, y, d: 6 as Dir } : { x: x - 1, y, d: 2 as Dir };
        if (here && west && doors.has(`${x},${y},W`)) b.edge(at.x, at.y, 0, at.d, door);
        else b.edge(at.x, at.y, 0, at.d, wall);
      }
    }
  }
}

/** One of their outposts: nine rooms in three rows, dug out of the rock and joined by passages. The squad comes
 *  down on a lift in the middle of the south row; the control room, with the power source, is in the middle of
 *  the north row. */
export function outpostSite(seed: number, night = false): Site {
  for (let attempt = 0; attempt < 20; attempt++) {
    const { site, ok } = outpost((seed + attempt * 104729) >>> 0, night);
    if (ok || attempt === 19) return site;
  }
  throw new Error('unreachable');
}

function outpost(seed: number, night: boolean): { site: Site; ok: boolean } {
  const rng = makeRng(seed);
  const b = new Builder(rng);
  const SIZE = 8;
  const starts = [1, 11, 21];
  const zones = new Int16Array(SITE_W * SITE_H);
  const roomAt = (col: number, row: number): Rect => ({ x: starts[col]!, y: starts[row]!, w: SIZE, h: SIZE });
  const fill = (r: Rect, id: number): void => {
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) zones[y * SITE_W + x] = id;
  };
  for (let row = 0; row < 3; row++) for (let col = 0; col < 3; col++) fill(roomAt(col, row), 1 + row * 3 + col);
  // passages: every room is joined to the one to its east or south, along a spanning tree, and a few more
  const doors = new Set<string>();
  const links: [number, number, number, number][] = [];
  for (let row = 0; row < 3; row++) for (let col = 0; col < 3; col++) {
    if (col < 2) links.push([col, row, col + 1, row]);
    if (row < 2) links.push([col, row, col, row + 1]);
  }
  const parent = Array.from({ length: 9 }, (_, n) => n);
  const root = (n: number): number => (parent[n] === n ? n : (parent[n] = root(parent[n]!)));
  let passage = 20;
  for (const [c0, r0, c1, r1] of rng.shuffle(links)) {
    const a = r0 * 3 + c0;
    const c = r1 * 3 + c1;
    const joins = root(a) !== root(c);
    if (!joins && !rng.chance(0.35)) continue;
    parent[root(a)] = root(c);
    const from = roomAt(c0, r0);
    const id = passage++;
    if (r0 === r1) {
      // east: a passage two wide through the gap between the rooms
      const y = from.y + rng.int(2, SIZE - 4);
      fill({ x: from.x + SIZE, y, w: 2, h: 2 }, id);
      doors.add(`${from.x + SIZE},${y},W`).add(`${from.x + SIZE + 2},${y + 1},W`);
    } else {
      const x = from.x + rng.int(2, SIZE - 4);
      fill({ x, y: from.y + SIZE, w: 2, h: 2 }, id);
      doors.add(`${x + 1},${from.y + SIZE},N`).add(`${x},${from.y + SIZE + 2},N`);
    }
  }
  const zone = (x: number, y: number): number => (x < 0 || y < 0 || x >= SITE_W || y >= SITE_H ? 0 : zones[y * SITE_W + x]!);
  for (let y = 0; y < SITE_H; y++) for (let x = 0; x < SITE_W; x++) if (zone(x, y)) b.floor(x, y, 0, F.Hull);
  wallUp(b, zone, W.Hull, doors, W.HullDoor);

  // the lift the squad comes down on, in the middle of the south row
  const entry = roomAt(1, 2);
  const spawns: Cell[] = [];
  for (let y = entry.y + 2; y < entry.y + 6; y++) {
    for (let x = entry.x + 2; x < entry.x + 6; x++) {
      b.floor(x, y, 0, F.Lift);
      spawns.push({ x, y, z: 0 });
    }
  }
  for (const [x, y] of [[entry.x + 1, entry.y + 1], [entry.x + 6, entry.y + 1], [entry.x + 1, entry.y + 6], [entry.x + 6, entry.y + 6]] as const) b.obj(x, y, 0, O.Beacon);
  // the control room: the power source and the consoles round it
  const control = roomAt(1, 0);
  b.obj(control.x + 4, control.y + 2, 0, O.Core);
  for (const [dx, dy] of [[1, 1], [6, 1], [1, 4], [6, 4], [3, 5]] as const) b.obj(control.x + dx, control.y + dy, 0, O.Console);
  b.mustReach.push({ x: control.x + 4, y: control.y + 4, z: 0 });
  // the other rooms: stores, machines, and somewhere to stand guard
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      const r = roomAt(col, row);
      const isControl = col === 1 && row === 0;
      const isEntry = col === 1 && row === 2;
      if (!isControl && !isEntry) {
        const stock = rng.pick([[O.Crate, O.Crate, O.Barrel], [O.Machine, O.Console], [O.Console, O.Crate]]);
        for (let n = rng.int(3, 6); n > 0; n--) {
          const x = r.x + rng.pick([0, r.w - 1]);
          const y = r.y + rng.int(0, r.h - 1);
          // along the walls, but not in front of a passage's door
          const passage = zone(x - 1, y) >= 20 || zone(x + 1, y) >= 20;
          if (!passage && b.objAt(x, y, 0) === O.None) b.obj(x, y, 0, rng.pick(stock));
        }
      }
      if (isEntry) continue;
      // a guard's post is somewhere to stand: not on the power source, a console or a crate
      let post: Cell;
      do post = { x: r.x + rng.int(2, 5), y: r.y + rng.int(2, 5), z: 0 };
      while (b.objAt(post.x, post.y, 0) !== O.None);
      b.posts.push(post);
      b.waypoints.push({ x: r.x + 3, y: r.y + 3, z: 0 });
      b.mustReach.push({ x: r.x + 4, y: r.y + 4, z: 0 });
    }
  }
  // the guards nearest the power source come first
  b.posts.sort((p, q) => Math.abs(p.y - 5) + Math.abs(p.x - 15) - (Math.abs(q.y - 5) + Math.abs(q.x - 15)));
  return finish(b, spawns, { night });
}

/* ---------- an outpost behind a shop front ---------- */

/** One of their outposts, hidden in a town: three rooms behind a row of shops, and one of the shops a front, with a
 *  hatch in its back wall. Outside, a street with its lamps, its cars and its people; across it, a park with the landing
 *  zone. Their patrols go out through the shop and come back the same way: that is how it is found. Always at night. */
export function infiltrationSite(seed: number): Site {
  for (let attempt = 0; attempt < 20; attempt++) {
    const { site, ok } = infiltration((seed + attempt * 7919) >>> 0);
    if (ok || attempt === 19) return site;
  }
  throw new Error('unreachable');
}

function infiltration(seed: number): { site: Site; ok: boolean } {
  const rng = makeRng(seed);
  const b = new Builder(rng);
  b.terrain = 'town';
  ground(b, seed);

  // the outpost: rows 1 to 10, cut into three rooms, under a roof; from outside, a building with no windows
  const cuts = [rng.int(9, 11), rng.int(19, 21)] as const;
  const room = (x: number): number => (x < cuts[0] ? 0 : x < cuts[1] ? 1 : 2);
  const zone = (x: number, y: number): number => (x >= 1 && x <= 28 && y >= 1 && y <= 10 ? 1 + room(x) : 0);
  for (let y = 1; y <= 10; y++) {
    for (let x = 1; x <= 28; x++) {
      b.floor(x, y, 0, F.Hull);
      b.floor(x, y, 1, F.Roof);
    }
  }
  b.reserve(0, 0, SITE_W, 11);
  const doors = new Set([`${cuts[0]},${rng.int(3, 8)},W`, `${cuts[1]},${rng.int(3, 8)},W`]);
  wallUp(b, zone, W.Hull, doors, W.HullDoor);
  for (let x = 1; x <= 28; x++) {
    b.edge(x, 1, 0, 0, W.Plaster);
    b.edge(x, 10, 0, 4, W.Plaster);
  }
  for (let y = 1; y <= 10; y++) {
    b.edge(1, y, 0, 6, W.Plaster);
    b.edge(28, y, 0, 2, W.Plaster);
  }

  // the shops in front of it, the alleys between them, and which shop is theirs
  const shops = [1, 8, 16, 23];
  const front = rng.int(0, 3);
  for (const [n, x0] of shops.entries()) {
    shop(b, { x: x0, y: 11, w: 6, h: 6 });
    if (n === front) b.civilians.pop(); // nobody minds their shop
  }
  for (const x of [0, 7, 14, 15, 22, 29]) {
    for (let y = 11; y <= 16; y++) b.floor(x, y, 0, F.Paving);
    b.reserve(x, 11, 1, 6);
    if (x > 0 && x < 29 && rng.chance(0.6)) b.obj(x, rng.int(11, 13), 0, rng.pick([O.Crate, O.Barrel]));
  }
  const hatch = shops[front]! + rng.int(2, 4);
  b.edge(hatch, 11, 0, 0, W.HullDoor);
  for (const [x, y] of [[hatch, 11], [hatch, 12], [hatch + 1, 12], [hatch, 10]] as const) b.obj(x, y, 0, O.None);
  b.patrols.push({ x: hatch, y: 12, z: 0 }, { x: hatch + 1, y: 12, z: 0 });

  // the control room is the one furthest from the hatch: the power source, and consoles round it
  const centres = [(1 + cuts[0] - 1) >> 1, (cuts[0] + cuts[1] - 1) >> 1, (cuts[1] + 28) >> 1];
  const far = [0, 1, 2].sort((p, q) => Math.abs(centres[q]! - hatch) - Math.abs(centres[p]! - hatch))[0]!;
  const cx = centres[far]!;
  b.obj(cx, 4, 0, O.Core);
  for (const [dx, dy] of [[-3, 2], [3, 2], [-3, 7], [3, 7], [0, 8]] as const) b.obj(cx + dx, dy, 0, O.Console);
  b.posts.push({ x: cx - 1, y: 5, z: 0 }, { x: cx + 2, y: 6, z: 0 });
  b.mustReach.push({ x: cx, y: 6, z: 0 });
  // the other rooms: machines and stores along the north wall, a console, and a guard
  for (const n of [0, 1, 2]) {
    if (n === far) continue;
    const lo = n === 0 ? 1 : cuts[n - 1]!;
    const hi = n === 2 ? 28 : cuts[n]! - 1;
    for (let x = lo + 1; x < hi; x++) if (rng.chance(0.45)) b.obj(x, 1, 0, rng.pick([O.Machine, O.Crate, O.Crate, O.Barrel]));
    b.obj(lo + 1, rng.int(4, 6), 0, O.Console);
    b.posts.push({ x: centres[n]!, y: rng.int(4, 7), z: 0 });
    b.mustReach.push({ x: centres[n]!, y: 8, z: 0 });
  }

  // the street: pavements either side of the road, lamps, a few cars
  for (let x = 0; x < SITE_W; x++) {
    b.floor(x, 17, 0, F.Paving);
    b.floor(x, 18, 0, F.Road);
    b.floor(x, 19, 0, F.Road);
    b.floor(x, 20, 0, F.Paving);
  }
  b.reserve(0, 17, SITE_W, 4);
  for (const x of [4, 12, 20, 27]) b.obj(x, 17, 0, O.Lamp);
  for (let n = rng.int(2, 3); n > 0; n--) {
    const x = rng.int(1, SITE_W - 2);
    const y = rng.int(18, 19);
    if (b.objAt(x, y, 0) === O.None) b.obj(x, y, 0, O.Car);
  }
  // the park across it: the transport is down in the dark at its far end, with no lights on the mat; low walls and
  // hedges along the park's edge
  const x0 = rng.int(8, 18);
  b.reserve(x0, 25, 6, 5, 1);
  for (let y = 25; y < SITE_H; y++) for (let x = x0; x < x0 + 6; x++) b.floor(x, y, 0, F.Pad);
  const spawns: Cell[] = [];
  for (let y = 29; y >= 27; y--) for (const dx of [1, 2, 3, 4]) spawns.push({ x: x0 + dx, y, z: 0 });
  const path = [x0 + 1, x0 + 2];
  for (const x of [1, 9, 17, 25]) b.obj(x, 20, 0, O.Lamp);
  hedgerows(b, new Array<number>(SITE_W).fill(21), path);
  vegetation(b, spawns);

  // people: on the pavements, in the park, in the alleys
  for (let n = 0; n < 5; n++) b.civilians.push({ x: rng.int(1, SITE_W - 2), y: rng.pick([17, 20]), z: 0 });
  for (let n = 0; n < 2; n++) b.civilians.push({ x: rng.int(2, SITE_W - 3), y: rng.int(22, 27), z: 0 });
  b.civilians.push({ x: rng.pick([7, 14, 22]), y: rng.int(14, 16), z: 0 });
  // where a patrol walks to before it turns for home: along the shops' side of the street, and into the alleys
  for (const c of [{ x: 2, y: 17 }, { x: 11, y: 17 }, { x: 19, y: 17 }, { x: 27, y: 17 }, { x: rng.pick([7, 22]), y: 15 }]) b.waypoints.push({ ...c, z: 0 });
  b.mustReach.push(...b.patrols);
  return finish(b, spawns, { night: true });
}

/* ---------- the unit's own base ---------- */

/** Cells of the site to one cell of the base's plan. */
const BASE_CELL = 5;

/** The unit's base, under attack: its plan, room for room, five cells of ground to a cell of the plan. The squad
 *  is in the lift and the quarters; the raiders come in through the hangars. */
export function baseSite(facilities: readonly Facility[], seed: number): Site {
  const rng = makeRng(seed);
  const b = new Builder(rng);
  const zones = new Int16Array(SITE_W * SITE_H);
  for (const f of facilities) {
    const size = f.kind === 'hangar' ? 2 : 1;
    for (let y = f.y * BASE_CELL; y < (f.y + size) * BASE_CELL; y++) {
      for (let x = f.x * BASE_CELL; x < (f.x + size) * BASE_CELL; x++) zones[y * SITE_W + x] = f.id + 1;
    }
  }
  const zone = (x: number, y: number): number => (x < 0 || y < 0 || x >= SITE_W || y >= SITE_H ? 0 : zones[y * SITE_W + x]!);
  // a door in the middle of every wall two rooms share
  const doors = new Set<string>();
  for (let y = 0; y < SITE_H; y++) {
    for (let x = 0; x < SITE_W; x++) {
      if (!zone(x, y)) continue;
      if (zone(x, y - 1) && zone(x, y - 1) !== zone(x, y) && x % BASE_CELL === 2) doors.add(`${x},${y},N`);
      if (zone(x - 1, y) && zone(x - 1, y) !== zone(x, y) && y % BASE_CELL === 2) doors.add(`${x},${y},W`);
    }
  }
  for (let y = 0; y < SITE_H; y++) for (let x = 0; x < SITE_W; x++) if (zone(x, y)) b.floor(x, y, 0, F.Concrete);
  wallUp(b, zone, W.Concrete, doors, W.Door);

  const spawns: Cell[] = [];
  const furnish = (f: Facility): void => {
    const x0 = f.x * BASE_CELL;
    const y0 = f.y * BASE_CELL;
    const put = (dx: number, dy: number, id: number): void => {
      if (b.objAt(x0 + dx, y0 + dy, 0) === O.None) b.obj(x0 + dx, y0 + dy, 0, id);
    };
    switch (f.kind) {
      case 'lift':
        for (let y = y0 + 1; y < y0 + 4; y++) for (let x = x0 + 1; x < x0 + 4; x++) {
          b.floor(x, y, 0, F.Lift);
          spawns.unshift({ x, y, z: 0 });
        }
        break;
      case 'quarters':
        for (const dx of [0, 4]) for (const dy of [0, 1, 3, 4]) put(dx, dy, O.Bed);
        for (let y = y0 + 1; y < y0 + 4; y++) for (let x = x0 + 1; x < x0 + 4; x++) spawns.push({ x, y, z: 0 });
        break;
      case 'lab': put(0, 0, O.Table); put(4, 0, O.Console); put(0, 4, O.Table); put(4, 4, O.Shelf); break;
      case 'workshop': put(0, 0, O.Machine); put(4, 0, O.Machine); put(0, 4, O.Crate); put(4, 4, O.Barrel); break;
      case 'stores': for (const dx of [0, 4]) for (const dy of [0, 1, 3]) put(dx, dy, rng.chance(0.5) ? O.Shelf : O.Crate); break;
      case 'hangar': {
        for (const [dx, dy] of [[0, 0], [9, 0], [0, 9], [9, 9], [1, 0], [8, 9]] as const) put(dx, dy, rng.chance(0.5) ? O.Crate : O.Barrel);
        for (const [dx, dy] of [[3, 3], [6, 3], [3, 6], [6, 6]] as const) b.posts.push({ x: x0 + dx, y: y0 + dy, z: 0 });
        break;
      }
      default: put(0, 0, O.Console); put(4, 4, O.Machine); break;
    }
    b.waypoints.push({ x: x0 + 2, y: y0 + 2, z: 0 });
  };
  for (const f of facilities) furnish(f);
  // more room for the squad: the cells round the lift, nearest first
  const lift = facilities.find((f) => f.kind === 'lift');
  if (lift && spawns.length < 12) {
    const near: Cell[] = [];
    for (let y = 0; y < SITE_H; y++) for (let x = 0; x < SITE_W; x++) {
      if (zone(x, y) && b.objAt(x, y, 0) === O.None && !spawns.some((s) => s.x === x && s.y === y)) near.push({ x, y, z: 0 });
    }
    const cx = lift.x * BASE_CELL + 2;
    const cy = lift.y * BASE_CELL + 2;
    near.sort((p, q) => Math.hypot(p.x - cx, p.y - cy) - Math.hypot(q.x - cx, q.y - cy));
    spawns.push(...near.slice(0, 12 - spawns.length));
  }
  // with no hangar, they come down the lift shaft's far side: the room furthest from it
  if (b.posts.length === 0) {
    const far = [...b.waypoints].sort((p, q) => Math.hypot(q.x - (lift?.x ?? 0) * BASE_CELL, q.y - (lift?.y ?? 0) * BASE_CELL) - Math.hypot(p.x - (lift?.x ?? 0) * BASE_CELL, p.y - (lift?.y ?? 0) * BASE_CELL));
    b.posts.push(...far.slice(0, 3));
  }
  return finish(b, spawns, { night: false }).site;
}
