/* Pictures of the game's things, made with its own sprites and renderer, to be shown away from the site: units
 * and things standing on a few cells of floor, and one of their craft on the ground. The archive shows them
 * (src/ui/archive.ts), and the manual's figures are made with them (scripts/manual-figures/). */

import type { IntruderKind } from '../state/types.ts';
import type { Sprite } from './pix.ts';
import type { Atlas } from './sprites.ts';
import { HALF_H, HALF_W, LEVEL_H, cellToWorld } from './iso.ts';
import { Camera } from './camera.ts';
import { Renderer } from './renderer.ts';
import { idx } from '../engine/grid.ts';
import { F, O, W } from '../engine/tiles.ts';
import { missionFor } from '../engine/mission.ts';
import { openBattle } from '../engine/actions.ts';

/** A canvas blown up by a whole number, pixels kept square. */
export function scaled(src: HTMLCanvasElement, k: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = src.width * k;
  c.height = src.height * k;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

/** The part of a canvas that is not clear, with a margin. */
export function trimmed(src: HTMLCanvasElement, margin = 4): HTMLCanvasElement {
  const d = src.getContext('2d')!.getImageData(0, 0, src.width, src.height).data;
  let x0 = src.width, y0 = src.height, x1 = 0, y1 = 0;
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      if (!d[(y * src.width + x) * 4 + 3]) continue;
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
  }
  const c = document.createElement('canvas');
  c.width = x1 - x0 + 1 + margin * 2;
  c.height = y1 - y0 + 1 + margin * 2;
  c.getContext('2d')!.drawImage(src, x0 - margin, y0 - margin, c.width, c.height, 0, 0, c.width, c.height);
  return c;
}

/** Pictures side by side, their middles in line, with a gap between. */
export function beside(pictures: HTMLCanvasElement[], gap = 12): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = pictures.reduce((w, p) => w + p.width, 0) + gap * (pictures.length - 1);
  c.height = Math.max(...pictures.map((p) => p.height));
  const ctx = c.getContext('2d')!;
  let x = 0;
  for (const p of pictures) {
    ctx.drawImage(p, x, Math.round((c.height - p.height) / 2));
    x += p.width + gap;
  }
  return c;
}

/* ---------- a patch of ground with things on it ---------- */

/** What stands in a cell: sprites, each drawn whole or (smoke) see-through. */
export type Thing = Sprite | readonly [Sprite, number];
export interface Spot { x: number; y: number; floor: Sprite; on?: Thing[] }

/** A few cells of floor and what stands on them, drawn as the renderer would (back to front, every sprite from its
 *  cell's top corner) and blown up `k` times. */
export function patch(spots: Spot[], k = 3): HTMLCanvasElement {
  const items = spots.flatMap((s) => {
    const [wx, wy] = cellToWorld(s.x, s.y, 0);
    const things = (s.on ?? []).map((t, n) => ({ sprite: 'lit' in t ? t : t[0], alpha: 'lit' in t ? 1 : t[1], layer: 1 + n }));
    return [{ sprite: s.floor, alpha: 1, layer: 0 }, ...things].map((t) => ({ ...t, wx, wy, depth: s.x + s.y }));
  });
  // a sprite drawn finer than the game's pixels (an operative's) has fewer of them across than its picture has
  const wide = (s: Sprite): number => s.lit.width / (s.res ?? 1);
  const high = (s: Sprite): number => s.lit.height / (s.res ?? 1);
  const x0 = Math.floor(Math.min(...items.map((i) => i.wx + i.sprite.ox)) - 4);
  const y0 = Math.floor(Math.min(...items.map((i) => i.wy + i.sprite.oy)) - 4);
  const x1 = Math.ceil(Math.max(...items.map((i) => i.wx + i.sprite.ox + wide(i.sprite))) + 4);
  const y1 = Math.ceil(Math.max(...items.map((i) => i.wy + i.sprite.oy + high(i.sprite))) + 4);
  // drawn at the size they are shown at, the finer sprites with their own pixels
  const canvas = document.createElement('canvas');
  canvas.width = (x1 - x0) * k;
  canvas.height = (y1 - y0) * k;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  // the floor first, everywhere; then what stands on it, the far cells first
  items.sort((a, b) => (a.layer === 0 ? 0 : 1) - (b.layer === 0 ? 0 : 1) || a.depth - b.depth || a.layer - b.layer);
  for (const i of items) {
    ctx.globalAlpha = i.alpha;
    ctx.drawImage(i.sprite.lit, (i.wx + i.sprite.ox - x0) * k, (i.wy + i.sprite.oy - y0) * k, wide(i.sprite) * k, high(i.sprite) * k);
  }
  return canvas;
}

/** A row of cells of one floor, two deep, with things on the front row: one cell to each entry, null for none. */
export function row(floor: Sprite[], front: (Thing[] | null)[]): Spot[] {
  return front.flatMap((on, x) => [
    { x, y: 0, floor: floor[(x * 2) % floor.length]! },
    { x, y: 1, floor: floor[(x * 2 + 1) % floor.length]!, on: on ?? undefined },
  ]);
}

/* ---------- one of their craft ---------- */

const HULL_WALLS: readonly number[] = [W.Hull, W.HullDoor, W.HullDoorOpen];

/** One of their craft, landed whole on a field of grass, its roof cut away as when the squad goes inside, drawn by
 *  the renderer at the game's own size. The rest of the site it landed on is cleared away, and the craft moved
 *  to the middle of the field, away from its edges. */
export function craftOnGround(atlas: Atlas, kind: IntruderKind): HTMLCanvasElement {
  const { mission, rng } = missionFor(1207, [], { warders: 0, skitters: 0 }, { site: { terrain: 'farmland', craft: { kind, landed: true } } });
  mission.units.length = 0;
  mission.items.length = 0;
  mission.selectedId = null;
  const { map } = mission;
  const inside = (x: number, y: number): boolean => map.floor[idx(map, x, y, 0)] === F.Hull;
  // how far the craft moves: its deck's middle to the field's
  const deck: [number, number][] = [];
  for (let y = 0; y < map.h; y++) for (let x = 0; x < map.w; x++) if (inside(x, y)) deck.push([x, y]);
  const span = (n: 0 | 1): [number, number] => [Math.min(...deck.map((c) => c[n])), Math.max(...deck.map((c) => c[n]))];
  const [[ax, bx], [ay, by]] = [span(0), span(1)];
  const dx = Math.floor((map.w - (bx - ax + 1)) / 2) - ax;
  const dy = Math.floor((map.h - (by - ay + 1)) / 2) - ay;
  // the field, and on it the craft's hull walls (some of which lie on the cells round its deck) and its deck
  const from = { floor: [...map.floor], obj: [...map.obj], wallN: [...map.wallN], wallW: [...map.wallW], light: map.light && [...map.light] };
  const was = (x: number, y: number): boolean => from.floor[idx(map, x, y, 0)] === F.Hull;
  for (let z = 0; z < map.levels; z++) {
    for (let y = 0; y < map.h; y++) {
      for (let x = 0; x < map.w; x++) {
        const i = idx(map, x, y, z);
        const [sx, sy] = [x - dx, y - dy];
        const j = sx >= 0 && sy >= 0 && sx < map.w && sy < map.h ? idx(map, sx, sy, z) : -1;
        const hull = (walls: number[]): number => (j >= 0 && HULL_WALLS.includes(walls[j]!) ? walls[j]! : W.None);
        map.wallN[i] = hull(from.wallN);
        map.wallW[i] = hull(from.wallW);
        const on = j >= 0 && was(sx, sy);
        map.floor[i] = on ? from.floor[j]! : z === 0 ? F.Grass : F.None;
        map.obj[i] = on ? from.obj[j]! : O.None;
        if (map.light && from.light) map.light[i] = on ? from.light[j]! : 0;
      }
    }
  }
  map.smoke = {};
  map.fire = {};
  const battle = openBattle({ version: 5, rng, mission });
  map.explored.fill(7);
  battle.sight.visible.fill(7);
  // the craft's outline on the screen: its deck, and its walls a level high
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let y = 0; y < map.h; y++) {
    for (let x = 0; x < map.w; x++) {
      if (!inside(x, y)) continue;
      const [wx, wy] = cellToWorld(x, y, 0);
      x0 = Math.min(x0, wx - HALF_W);
      x1 = Math.max(x1, wx + HALF_W);
      y0 = Math.min(y0, wy - LEVEL_H);
      y1 = Math.max(y1, wy + HALF_H * 2);
    }
  }
  const margin = 24;
  const canvas = document.createElement('canvas');
  canvas.width = x1 - x0 + margin * 2;
  canvas.height = y1 - y0 + margin * 2;
  const camera = new Camera();
  camera.viewW = canvas.width;
  camera.viewH = canvas.height;
  camera.scale = 1;
  camera.level = 0;
  camera.autoLevel = false;
  camera.x = (x0 + x1) / 2;
  camera.y = (y0 + y1) / 2;
  new Renderer(canvas, atlas, camera).draw({
    battle, time: 0, hover: null, hoverOk: false, reach: null, plan: null, walk: null, aim: null, tracers: [], effects: [],
  });
  return canvas;
}
