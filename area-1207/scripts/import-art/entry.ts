/* Cuts the hand-drawn sheets into the game's sprites and packs them into one picture with an index. Bundled with
 * the game's src/ by import.mjs and run in headless Chromium; the sheets arrive on globalThis.sources.
 *
 * Every sprite is measured against the one the game draws in code for the same thing (the art is not loaded
 * here, so buildAtlas() gives the code's): it takes that one's size and stands where it stood, feet on the same
 * spot, walls on the same edge of the cell. Units keep the code's shadow under them. */

import { buildAtlas, iconOf } from '../../src/render/sprites.ts';
import type { Sprite } from '../../src/render/pix.ts';
import { FLOOR_ART, ITEM_ART, OBJECT_ART, WALL_ART } from '../../src/render/art.ts';
import { F } from '../../src/engine/tiles.ts';
import { PROJECTS } from '../../src/engine/tech.ts';
import { HALF_H, HALF_W } from '../../src/render/iso.ts';
import type { Dir, FacilityKind, UnitKind } from '../../src/state/types.ts';

const sources = (globalThis as unknown as { sources: Record<string, string> }).sources;
const out: Record<string, string> = {};
const report: string[] = [];
const OUTLINE = [10, 13, 17] as const;

/* ---------- the sheets ---------- */

interface Sheet { key: string; w: number; h: number; d: Uint8ClampedArray; m: Uint8Array }
interface Box { x: number; y: number; w: number; h: number }

async function open(key: string): Promise<Sheet> {
  const image = new Image();
  image.src = sources[key]!;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(image, 0, 0);
  const d = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  // what is figure: everything but the flat magenta key (or, in a sheet saved with transparency, nothing)
  const m = new Uint8Array(canvas.width * canvas.height);
  for (let p = 0; p < m.length; p++) {
    const r = d[p * 4]!;
    const g = d[p * 4 + 1]!;
    const b = d[p * 4 + 2]!;
    m[p] = d[p * 4 + 3]! > 128 && !(r > 190 && b > 180 && g < 110) ? 1 : 0;
  }
  return { key, w: canvas.width, h: canvas.height, d, m };
}

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
};

/** How much figure there is in each row (or column) of a box. */
function profile(s: Sheet, b: Box, along: 'rows' | 'cols'): number[] {
  const counts = new Array<number>(along === 'rows' ? b.h : b.w).fill(0);
  for (let j = 0; j < b.h; j++) {
    for (let i = 0; i < b.w; i++) if (s.m[(b.y + j) * s.w + b.x + i]) counts[along === 'rows' ? j : i]!++;
  }
  return counts;
}

/** The stretches of a profile with more than a speck in them, joined across gaps narrower than `gap`. */
function stretches(counts: number[], gap = 4, least = 8): [number, number][] {
  const found: [number, number][] = [];
  let start = -1;
  let last = -1;
  counts.forEach((v, i) => {
    if (v <= 2) return;
    if (start < 0) start = i;
    else if (i - last > gap) {
      found.push([start, last + 1]);
      start = i;
    }
    last = i;
  });
  if (start >= 0) found.push([start, last + 1]);
  return found.filter(([a, b]) => b - a >= least);
}

/** Joins stretches across their narrowest gaps until there are `n` (a spark or a loose leaf joins its figure). */
function joinTo(found: [number, number][], n: number, what: string): [number, number][] {
  const list = [...found];
  while (list.length > n) {
    let best = 0;
    for (let i = 1; i < list.length - 1; i++) if (list[i + 1]![0] - list[i]![1] < list[best + 1]![0] - list[best]![1]) best = i;
    list.splice(best, 2, [list[best]![0], list[best + 1]![1]]);
  }
  if (list.length < n) throw new Error(`${what}: ${list.length} found where there should be ${n}`);
  return list;
}

/** The box shrunk to the figure in it. */
function tight(s: Sheet, b: Box): Box {
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let j = 0; j < b.h; j++) {
    for (let i = 0; i < b.w; i++) {
      if (!s.m[(b.y + j) * s.w + b.x + i]) continue;
      x0 = Math.min(x0, i); x1 = Math.max(x1, i); y0 = Math.min(y0, j); y1 = Math.max(y1, j);
    }
  }
  return { x: b.x + x0, y: b.y + y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** The figures of a sheet laid out in rows and columns, row by row. */
function grid(s: Sheet, rows: number, cols: number): Box[][] {
  const all = { x: 0, y: 0, w: s.w, h: s.h };
  return joinTo(stretches(profile(s, all, 'rows')), rows, `${s.key}, rows`).map(([y0, y1], r) => {
    const band = { x: 0, y: y0, w: s.w, h: y1 - y0 };
    return joinTo(stretches(profile(s, band, 'cols')), cols, `${s.key}, row ${r + 1}`)
      .map(([x0, x1]) => tight(s, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }));
  });
}

/** The figures of a sheet with no regular grid, cut apart wherever a band of key runs right across, in reading order. */
function pieces(s: Sheet, b: Box = { x: 0, y: 0, w: s.w, h: s.h }): Box[] {
  const rows = stretches(profile(s, b, 'rows'), 6, 20);
  if (rows.length > 1) return rows.flatMap(([y0, y1]) => pieces(s, { x: b.x, y: b.y + y0, w: b.w, h: y1 - y0 }));
  const cols = stretches(profile(s, b, 'cols'), 6, 20);
  if (cols.length > 1) return cols.flatMap(([x0, x1]) => pieces(s, { x: b.x + x0, y: b.y, w: x1 - x0, h: b.h }));
  return [tight(s, b)];
}

function readingOrder(boxes: Box[]): Box[] {
  const tall = median(boxes.map((b) => b.h));
  const rows: Box[][] = [];
  for (const b of [...boxes].sort((p, q) => p.y - q.y)) {
    const row = rows.find((r) => Math.abs(r[0]!.y - b.y) < tall * 0.3);
    if (row) row.push(b);
    else rows.push([b]);
  }
  return rows.flatMap((r) => r.sort((p, q) => p.x - q.x));
}

/* ---------- from the sheet to the game's size ---------- */

type Pixels = Uint8ClampedArray<ArrayBuffer>;

/** The figure in `b` brought down to w × h pixels. Each pixel looks at the middle of its block of the sheet, where
 *  the drawn pixel's colour is cleanest: it is clear if that is mostly key, else the median colour of the figure. */
function shrink(s: Sheet, b: Box, w: number, h: number): Pixels {
  const px = new Uint8ClampedArray(w * h * 4);
  const kx = b.w / w;
  const ky = b.h / h;
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const xa = Math.floor(b.x + i * kx + kx / 4);
      const xb = Math.max(xa + 1, Math.ceil(b.x + i * kx + (kx * 3) / 4));
      const ya = Math.floor(b.y + j * ky + ky / 4);
      const yb = Math.max(ya + 1, Math.ceil(b.y + j * ky + (ky * 3) / 4));
      rs.length = gs.length = bs.length = 0;
      let total = 0;
      for (let y = ya; y < yb && y < s.h; y++) {
        for (let x = xa; x < xb && x < s.w; x++) {
          total++;
          const p = y * s.w + x;
          if (!s.m[p]) continue;
          rs.push(s.d[p * 4]!); gs.push(s.d[p * 4 + 1]!); bs.push(s.d[p * 4 + 2]!);
        }
      }
      if (!rs.length || rs.length * 2 < total) continue;
      const q = (j * w + i) * 4;
      px[q] = median(rs); px[q + 1] = median(gs); px[q + 2] = median(bs); px[q + 3] = 255;
    }
  }
  despill(px, w, h);
  return px;
}

/** A pixel on the edge of a figure that has taken on the key's magenta (dark, or light against a pale edge) becomes
 *  the outline it was meant to be; or any pixel, `everywhere`, in a sheet with no such colour of its own, where the
 *  key showed through small gaps (between the legs of a stool) that are gone once it is brought down. */
function despill(px: Pixels, w: number, h: number, everywhere = false): void {
  const solid = (i: number, j: number): boolean => i >= 0 && j >= 0 && i < w && j < h && px[(j * w + i) * 4 + 3]! > 0;
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      if (!solid(i, j)) continue;
      if (!everywhere && solid(i - 1, j) && solid(i + 1, j) && solid(i, j - 1) && solid(i, j + 1)) continue;
      const q = (j * w + i) * 4;
      const r = px[q]!;
      const g = px[q + 1]!;
      const b = px[q + 2]!;
      const dark = r - g > 18 && b - g > 18 && Math.abs(r - b) < 30 && r + g + b < 330;
      const pale = r - g > 35 && b - g > 35 && Math.abs(r - b) < 45;
      if (dark || pale) {
        px[q] = OUTLINE[0]; px[q + 1] = OUTLINE[1]; px[q + 2] = OUTLINE[2];
      }
    }
  }
}

/** A pixel of a saturated pink or rose, which a sheet drawn without any (as it was asked) has only where the key mixed
 *  into a glow or a spark: it takes the colour of the pixels round it that are not, or the outline's if it is dark or
 *  has none. A lavender glow is bluer and paler, and stays; but in a sheet with no violet of its own either (`violet`),
 *  any violet goes, as dark as the outline or a little lighter, where the key mixed into the outline. */
function depink(px: Pixels, w: number, h: number, violet = false): void {
  const pink = (q: number): boolean => {
    const r = px[q]! / 255, g = px[q + 1]! / 255, b = px[q + 2]! / 255;
    const max = Math.max(r, g, b);
    const d = max - Math.min(r, g, b);
    if (!px[q + 3] || d === 0 || max === g) return false;
    const hue = max === r ? (((g - b) / d) * 60 + 360) % 360 : ((r - g) / d) * 60 + 240;
    // and, against the outline, a dark violet far stronger than any violet drawn; and a pale rose spark (the missiles'
    // red is deeper)
    return (hue >= 295 && hue <= 350 && d / max > 0.4) || (hue >= 280 && hue <= 350 && d / max > 0.7 && max < 0.45)
      || (hue >= 340 && d / max >= 0.25 && d / max <= 0.5 && max > 0.8)
      || (violet && hue >= 255 && hue <= 350 && d / max > 0.3);
  };
  const found: number[] = [];
  for (let q = 0; q < px.length; q += 4) if (pink(q)) found.push(q);
  for (const q of found) {
    const i = (q / 4) % w;
    const j = Math.floor(q / 4 / w);
    const near: number[] = [];
    for (let y = j - 1; y <= j + 1; y++) {
      for (let x = i - 1; x <= i + 1; x++) {
        const p = (y * w + x) * 4;
        if (x >= 0 && y >= 0 && x < w && y < h && px[p + 3] && !found.includes(p)) near.push(p);
      }
    }
    const dark = px[q]! + px[q + 1]! + px[q + 2]! < 240;
    for (let c = 0; c < 3; c++) px[q + c] = dark || !near.length ? OUTLINE[c]! : near.reduce((sum, p) => sum + px[p + c]!, 0) / near.length;
  }
}

/* ---------- the sprites the game draws in code ---------- */

interface Read { w: number; h: number; d: Uint8ClampedArray }
const reads = new Map<HTMLCanvasElement, Read>();
function read(canvas: HTMLCanvasElement): Read {
  let r = reads.get(canvas);
  if (!r) {
    const d = canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, canvas.width, canvas.height).data;
    r = { w: canvas.width, h: canvas.height, d };
    reads.set(canvas, r);
  }
  return r;
}

/** Where a sprite drawn in code is solid (its shadow is see-through), in the sprite's own pixels. */
function solid(sprite: Sprite): Box {
  const r = read(sprite.lit);
  for (const least of [200, 0]) {
    let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
    for (let j = 0; j < r.h; j++) {
      for (let i = 0; i < r.w; i++) {
        if (r.d[(j * r.w + i) * 4 + 3]! <= least) continue;
        x0 = Math.min(x0, i); x1 = Math.max(x1, i); y0 = Math.min(y0, j); y1 = Math.max(y1, j);
      }
    }
    if (x1 >= 0) return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }
  throw new Error('a sprite drawn in code is empty');
}

/* ---------- what is kept ---------- */

/** A piece: `w` and `h` in its own pixels, `ox` and `oy` where its top left goes from the cell's top corner, in the game's pixels,
 *  and `res` how many of its pixels go to one of the game's, each way (1 if not given: a finer one is drawn smaller). */
interface Piece { name: string; w: number; h: number; ox: number; oy: number; px: Pixels; res?: number }
const kept: Piece[] = [];

/** Keeps a sprite. Given the code's sprite, the art goes over its see-through pixels: the shadow under a unit or a
 *  tree, the dark under a body. */
function keep(name: string, px: Pixels, w: number, h: number, ox: number, oy: number, under?: Sprite, res = 1): void {
  // (w, h, ox and oy are in the piece's own pixels here; res of them go to one of the game's)
  if (!under) {
    kept.push({ name, w, h, ox: ox / res, oy: oy / res, px, ...(res > 1 ? { res } : {}) });
    return;
  }
  // the code's sprite, with its shadow, in the piece's pixels
  const r0 = read(under.lit);
  const r: Read = res === 1 ? r0 : { w: r0.w * res, h: r0.h * res, d: new Uint8ClampedArray(r0.w * r0.h * res * res * 4) };
  if (res > 1) {
    for (let j = 0; j < r.h; j++) for (let i = 0; i < r.w; i++) r.d.set(r0.d.subarray(((Math.floor(j / res)) * r0.w + Math.floor(i / res)) * 4, ((Math.floor(j / res)) * r0.w + Math.floor(i / res)) * 4 + 4), (j * r.w + i) * 4);
  }
  const uox = under.ox * res;
  const uoy = under.oy * res;
  const x0 = Math.min(ox, uox);
  const y0 = Math.min(oy, uoy);
  const W = Math.max(ox + w, uox + r.w) - x0;
  const H = Math.max(oy + h, uoy + r.h) - y0;
  const all = new Uint8ClampedArray(W * H * 4);
  for (let j = 0; j < r.h; j++) {
    for (let i = 0; i < r.w; i++) {
      const p = (j * r.w + i) * 4;
      const a = r.d[p + 3]!;
      if (a > 0 && a < 200) all.set(r.d.subarray(p, p + 4), ((uoy - y0 + j) * W + uox - x0 + i) * 4);
    }
  }
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const p = (j * w + i) * 4;
      if (px[p + 3]) all.set(px.subarray(p, p + 4), ((oy - y0 + j) * W + ox - x0 + i) * 4);
    }
  }
  // trimmed to what is not clear
  let a0 = Infinity, b0 = Infinity, a1 = -1, b1 = -1;
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      if (!all[(j * W + i) * 4 + 3]) continue;
      a0 = Math.min(a0, i); a1 = Math.max(a1, i); b0 = Math.min(b0, j); b1 = Math.max(b1, j);
    }
  }
  const tw = a1 - a0 + 1;
  const th = b1 - b0 + 1;
  const trimmed = new Uint8ClampedArray(tw * th * 4);
  for (let j = 0; j < th; j++) trimmed.set(all.subarray(((b0 + j) * W + a0) * 4, ((b0 + j) * W + a0 + tw) * 4), j * tw * 4);
  kept.push({ name, w: tw, h: th, ox: (x0 + a0) / res, oy: (y0 + b0) / res, px: trimmed, ...(res > 1 ? { res } : {}) });
}

/** Scales a figure by k (game pixels to a sheet pixel), at least one pixel each way. */
const sized = (b: Box, k: number): [number, number] => [Math.max(1, Math.round(b.w * k)), Math.max(1, Math.round(b.h * k))];

/* ---------- units ---------- */

/** Where a figure's feet are, across: the middle of the solid pixels in its bottom three rows. */
function feet(px: Pixels, w: number, h: number): number {
  let sum = 0;
  let n = 0;
  for (let j = Math.max(0, h - 3); j < h; j++) {
    for (let i = 0; i < w; i++) {
      if (px[(j * w + i) * 4 + 3]) { sum += i + 0.5; n++; }
    }
  }
  return n ? sum / n : w / 2;
}

/** A sheet of eight facings across and a frame to each row. The whole sheet takes one scale, set so that its
 *  standing figures are as tall as the code's; each frame then stands on the code's feet, below the cell's middle. */
async function people(key: string, rows: number, code: (row: number, facing: number) => Sprite, violet = false, scale?: number, fine = FINE, shrinkBy = 1): Promise<number> {
  const s = await open(key);
  const boxes = grid(s, rows, 8);
  // the sheet takes the scale that makes its standing figures as tall as the code's, unless it is given one: of those drawn
  // to the same scale as another, so that a child stays smaller than a grown-up
  const k = (scale ?? median([0, 1, 2, 3, 4, 5, 6, 7].map((f) => solid(code(0, f)).h)) / median(boxes[0]!.map((b) => b.h))) * shrinkBy;
  // `fine` of the sprite's pixels go to one of the game's: a sprite twice as fine is cut to twice the size, and drawn at half
  report.push(`${key}: ${rows} rows of 8, ${(1 / k).toFixed(1)} sheet pixels to a game pixel${fine > 1 ? `, cut ${fine} times as fine` : ''}${scale ? ' (the scale of the first)' : ''}${shrinkBy !== 1 ? `, drawn ${Math.round(shrinkBy * 100)}% the size` : ''}`);
  boxes.forEach((row, r) => row.forEach((b, f) => {
    const sprite = code(r, f);
    const c = solid(sprite);
    const [w, h] = sized(b, k * fine);
    const px = shrink(s, b, w, h);
    // a figure with no pink or violet of its own has none where the key mixed into its edge
    if (violet) depink(px, w, h, true);
    keep(`${key}:${r}:${f}`, px, w, h, Math.round(-feet(px, w, h)), (sprite.oy + c.y + c.h) * fine - h, sprite, fine);
  }));
  return k;
}

/** How many of the art's pixels go to one of the game's, each way, for all of it that is drawn in the game's pixels: the units,
 *  the ground, the walls, the props and what lies about. The pictures are cut at twice the density, and drawn at half the size. */
const FINE = 2;

const atlas = buildAtlas();
const KINDS: UnitKind[] = ['operative', 'skitter', 'warder', 'drifter', 'civilian', 'platform'];

await people('operative', 4, (r, f) => atlas.unit(0, f as Dir, r === 3, r === 3 ? 0 : r), true);
await people('operative-ready', 4, (r, f) => atlas.unit(0, f as Dir, r === 3, r === 3 ? 0 : r), true);
// the investigators: the operative's layout, a suit for the armour; measured against the same code-drawn operative, so
// that they stand as tall
await people('investigator', 4, (r, f) => atlas.unit(0, f as Dir, r === 3, r === 3 ? 0 : r), true);
await people('investigator-ready', 4, (r, f) => atlas.unit(0, f as Dir, r === 3, r === 3 ? 0 : r), true);
for (const kind of ['skitter', 'warder', 'drifter'] as const) await people(kind, 3, (r, f) => atlas.hostile(kind, f as Dir, r));
// the townspeople: every kind drawn to the scale of the first, a grown man, so that the children are smaller
// (none has any pink or violet of its own: the skin is orange, the hair brown or grey, the trousers navy)
const grownUp = await people('civilian-male', 3, (r, f) => atlas.civilian(0, f as Dir, r), true);
// (every sheet was drawn to fill its cell, so the children are made smaller than the grown-ups here: three quarters of their height)
const SIZE: Record<string, number> = { boy: 0.75, girl: 0.75 };
for (const type of ['female', 'boy', 'girl', 'old-male', 'old-female']) await people(`civilian-${type}`, 3, (r, f) => atlas.civilian(0, f as Dir, r), true, grownUp, FINE, SIZE[type] ?? 1);
await people('platform-cannon', 3, (r, f) => atlas.platform('cannon', f as Dir, r));
await people('platform-rockets', 3, (r, f) => atlas.platform('rockets', f as Dir, r));

/* ---------- the portraits ---------- */

/** A bust and the whole figure, facing the viewer, for the Squad tab and the battle's panel; an operative's orange is
 *  painted over in their colour, as on the ground (art.ts). The bust is drawn on a grid of pixels of its own, ten of the
 *  sheet's to one, and is brought down to that grid. What is kept of it is the head and the top of the shoulders, a
 *  square HEAD pixels across from the top of the head: the transport's seats show it at a third, as large as their 28
 *  pixels, and the roster at half, one of its pixels to one of a sharp screen's. The whole figure is drawn on no
 *  regular grid: it is brought down to BODY pixels tall, and the operative's panel shows it at half. Kept as `name`:head
 *  and `name`:body. */
async function portraits(key: string, name: string): Promise<void> {
  const BUST = 10;
  const HEAD = 84;
  const BODY = 256;
  const s = await open(key);
  const [bust, body] = grid(s, 1, 2)[0]! as [Box, Box];
  const [bw, bh] = sized(bust, 1 / BUST);
  // the key that mixed into the edges and the gaps (between the rifle, its sling and the body) is taken out: neither the
  // operative nor the investigator has any pink or violet
  const px = shrink(s, bust, bw, bh);
  depink(px, bw, bh, true);
  // the bust faces the viewer, the head in the middle of it
  const side = Math.min(HEAD, bw, bh);
  const left = Math.round((bw - side) / 2);
  const head = new Uint8ClampedArray(side * side * 4);
  for (let j = 0; j < side; j++) head.set(px.subarray((j * bw + left) * 4, (j * bw + left + side) * 4), j * side * 4);
  keep(`${name}:head`, head, side, side, 0, 0);
  const [w, h] = sized(body, BODY / body.h);
  const figure = shrink(s, body, w, h);
  depink(figure, w, h, true);
  keep(`${name}:body`, figure, w, h, 0, 0);
  report.push(`${key}: a bust ${bw} × ${bh}, ${side} square kept of it; the figure ${w} × ${h}`);
}

await portraits('operative-portrait', 'portrait');
await portraits('investigator-portrait', 'portrait-investigator');

/* ---------- the fallen ---------- */

{
  // two poses of each kind, as wide as the code's bodies are, lying where they lay
  const s = await open('fallen');
  const boxes = grid(s, 2, 6);
  const k = median(KINDS.map((kind) => solid(atlas.corpses[kind][0]!).w)) / median(boxes.flat().map((b) => b.w));
  report.push(`fallen: 2 rows of 6, ${(1 / k).toFixed(1)} sheet pixels to a game pixel`);
  boxes.forEach((row, r) => row.forEach((b, n) => {
    const sprite = atlas.corpses[KINDS[n]!][0]!;
    const c = solid(sprite);
    const [w, h] = sized(b, k * FINE);
    const ox = (sprite.ox + c.x) * FINE + Math.round((c.w * FINE - w) / 2);
    const oy = (sprite.oy + c.y) * FINE + Math.round((c.h * FINE - h) / 2);
    keep(`fallen:${KINDS[n]}:${r}`, shrink(s, b, w, h), w, h, ox, oy, sprite, FINE);
  }));
}
{
  // a second sheet of them: the first one's six again, then those it lacks, each measured against the code's body of its
  // kind, at this sheet's own scale (found from the six it has in common with the first)
  const s = await open('fallen-extended');
  const boxes = grid(s, 2, 11);
  const k = median(KINDS.map((kind) => solid(atlas.corpses[kind][0]!).w)) / median(boxes.flatMap((row) => row.slice(0, 6)).map((b) => b.w));
  const MORE: readonly (readonly [column: number, name: string, kind: UnitKind])[] = [
    [6, 'civilian-female', 'civilian'], [7, 'civilian-girl', 'civilian'], [8, 'civilian-old-female', 'civilian'],
    [9, 'civilian-old-male', 'civilian'], [10, 'investigator', 'operative'],
  ];
  report.push(`fallen-extended: 2 rows of 11, ${(1 / k).toFixed(1)} sheet pixels to a game pixel; the last ${MORE.length} kept`);
  boxes.forEach((row, r) => {
    for (const [n, name, kind] of MORE) {
      const b = row[n]!;
      const sprite = atlas.corpses[kind][0]!;
      const c = solid(sprite);
      const [w, h] = sized(b, k * FINE);
      const ox = (sprite.ox + c.x) * FINE + Math.round((c.w * FINE - w) / 2);
      const oy = (sprite.oy + c.y) * FINE + Math.round((c.h * FINE - h) / 2);
      // drawn smaller than the first sheet, its edges took more of the key: none of these has pink or violet of its own
      const px = shrink(s, b, w, h);
      depink(px, w, h, true);
      keep(`fallen:${name}:${r}`, px, w, h, ox, oy, sprite, FINE);
    }
  });
}

/* ---------- floors ---------- */

{
  // Each tile is drawn as a slab; only its top is wanted. The top's side corners are where the slab's left and
  // right edges begin, found along each top edge (which climbs one pixel for every two across, away from a corner)
  // so that a tuft of grass over the edge does not move them. Every pixel of the game's diamond then takes the
  // colour of the same place on that top, a little in from its edges, where the drawn outline is.
  //
  // A tile drawn alone is lit from one side, lighter at one end than the other, and that slope repeats from tile
  // to tile across a field: it is taken out, keeping the texture. And floors that lie side by side keep the
  // difference the code's floors had: a meadow is no brighter against grass than the code's meadow was.
  const s = await open('floors');
  const names = FLOOR_ART.map(([name]) => name);
  const boxes = grid(s, 4, 5).flat();
  const shape = atlas.floors[F.Concrete]![0]!;
  // the diamond of the game's tile, at the art's density: FINE pixels across to each of the game's
  const mask = { w: shape.lit.width * FINE, h: shape.lit.height * FINE };
  /** Where each pixel of the diamond lies in the cell, (u, v) from 0 to 1, or null outside the diamond. A pixel on its edge
   *  belongs to both tiles that share it, and to neither is a gap. */
  const uv: ([number, number] | null)[] = [];
  for (let j = 0; j < mask.h; j++) {
    for (let i = 0; i < mask.w; i++) {
      const a = (shape.ox + (i + 0.5) / FINE) / HALF_W;
      const c = (shape.oy + (j + 0.5) / FINE) / HALF_H;
      const u = (a + c) / 2;
      const v = (c - a) / 2;
      const eps = 1e-9;
      uv.push(u >= -eps && u <= 1 + eps && v >= -eps && v <= 1 + eps ? [u, v] : null);
    }
  }
  const tiles = new Map<string, Pixels>();
  boxes.forEach((b, n) => {
    const top = (x: number): number => {
      for (let y = b.y; y < b.y + b.h; y++) if (s.m[y * s.w + x]) return y;
      return b.y + b.h;
    };
    const left = b.x;
    const right = b.x + b.w - 1;
    const span = right - left;
    const corner = (median([...Array(12).keys()].map((d) => top(left + 3 + d) + (3 + d) / 2))
      + median([...Array(12).keys()].map((d) => top(right - 3 - d) + (3 + d) / 2))) / 2;
    const T = [(left + right) / 2, corner - span / 4];
    const R = [right, corner];
    const L = [left, corner];
    const reach = Math.max(1, Math.round(span / (2 * HALF_W * FINE) / 3));
    const px = new Uint8ClampedArray(mask.w * mask.h * 4);
    for (let j = 0; j < mask.h; j++) {
      for (let i = 0; i < mask.w; i++) {
        const at = uv[j * mask.w + i];
        if (!at) continue;
        const [u, v] = at;
        const uu = 0.035 + 0.93 * Math.min(1, Math.max(0, u));
        const vv = 0.035 + 0.93 * Math.min(1, Math.max(0, v));
        const sx = Math.round(T[0]! + uu * (R[0]! - T[0]!) + vv * (L[0]! - T[0]!));
        const sy = Math.round(T[1]! + uu * (R[1]! - T[1]!) + vv * (L[1]! - T[1]!));
        const rs: number[] = [], gs: number[] = [], bs: number[] = [];
        for (let y = sy - reach; y <= sy + reach; y++) {
          for (let x = sx - reach; x <= sx + reach; x++) {
            const p = y * s.w + x;
            if (x < 0 || y < 0 || x >= s.w || y >= s.h || !s.m[p]) continue;
            rs.push(s.d[p * 4]!); gs.push(s.d[p * 4 + 1]!); bs.push(s.d[p * 4 + 2]!);
          }
        }
        if (!rs.length) continue;
        const q = (j * mask.w + i) * 4;
        px[q] = median(rs); px[q + 1] = median(gs); px[q + 2] = median(bs); px[q + 3] = 255;
      }
    }
    tiles.set(names[n]!, px);
  });

  /** A tile's average colour, and how much each channel climbs across u and across v. */
  const lean = (px: Uint8ClampedArray): { mean: number[]; slope: [number, number][] } => {
    const points = uv.flatMap((at, p) => (at && px[p * 4 + 3] ? [[p, at[0], at[1]] as const] : []));
    const mu = points.reduce((t, [, u]) => t + u, 0) / points.length;
    const mv = points.reduce((t, [, , v]) => t + v, 0) / points.length;
    let suu = 0, svv = 0, suv = 0;
    for (const [, u, v] of points) { suu += (u - mu) ** 2; svv += (v - mv) ** 2; suv += (u - mu) * (v - mv); }
    const det = suu * svv - suv * suv;
    const mean: number[] = [];
    const slope: [number, number][] = [];
    for (let ch = 0; ch < 3; ch++) {
      const mc = points.reduce((t, [p]) => t + px[p * 4 + ch]!, 0) / points.length;
      let suc = 0, svc = 0;
      for (const [p, u, v] of points) { suc += (u - mu) * (px[p * 4 + ch]! - mc); svc += (v - mv) * (px[p * 4 + ch]! - mc); }
      mean.push(mc);
      slope.push([(suc * svv - svc * suv) / det, (svc * suu - suc * suv) / det]);
    }
    return { mean, slope };
  };
  const flatten = (px: Pixels): void => {
    const { slope } = lean(px);
    uv.forEach((at, p) => {
      if (!at || !px[p * 4 + 3]) return;
      for (let ch = 0; ch < 3; ch++) px[p * 4 + ch] = px[p * 4 + ch]! - slope[ch]![0] * (at[0] - 0.5) - slope[ch]![1] * (at[1] - 0.5);
    });
  };
  for (const px of tiles.values()) flatten(px);

  // a floor that lies among another: its average colour set the same way off that one's as in the code
  const meanOf = (d: Uint8ClampedArray): number[] => {
    const sum = [0, 0, 0];
    let n = 0;
    for (let p = 0; p < d.length; p += 4) {
      if (!d[p + 3]) continue;
      for (let ch = 0; ch < 3; ch++) sum[ch]! += d[p + ch]!;
      n++;
    }
    return sum.map((t) => t / n);
  };
  const among: [name: string, base: string, floor: number, baseFloor: number][] = [['meadow', 'grass', F.Meadow, F.Grass]];
  for (const [name, base, id, baseId] of among) {
    const art = lean(tiles.get(name)!).mean;
    const artBase = lean(tiles.get(base)!).mean;
    const code = meanOf(read(atlas.floors[id]![0]!.lit).d);
    const codeBase = meanOf(read(atlas.floors[baseId]![0]!.lit).d);
    const px = tiles.get(name)!;
    uv.forEach((at, p) => {
      if (!at || !px[p * 4 + 3]) return;
      for (let ch = 0; ch < 3; ch++) px[p * 4 + ch] = px[p * 4 + ch]! + (artBase[ch]! + code[ch]! - codeBase[ch]!) - art[ch]!;
    });
  }

  for (const [name, px] of tiles) {
    // the faint shade along the two near edges, as the code's floors have, so that the grid can be read
    uv.forEach((at, p) => {
      if (!at || !(at[0] > 0.95 || at[1] > 0.95)) return;
      for (let ch = 0; ch < 3; ch++) px[p * 4 + ch] = px[p * 4 + ch]! * (1 - 0x22 / 255);
    });
    keep(`floor:${name}`, px, mask.w, mask.h, shape.ox * FINE, shape.oy * FINE, undefined, FINE);
  }
  report.push(`floors: ${boxes.length} tiles, ${(boxes[0]!.w / (2 * HALF_W)).toFixed(1)} sheet pixels to a game pixel`);
}

/* ---------- what was painted over a template: walls, ramps, stairs, raised ground ---------- */

/** Pieces painted over a template made from the game's own sprites (the *-template.png beside each sheet in
 *  sheets/battlefield/), so that each has the shape of the sprite it was painted over: each takes that sprite's box
 *  exactly. The sheet's scale is checked to be the same for every piece, which it is when the image model has
 *  kept the template's shapes, as it is asked to. */
function painted(sheet: string, pieces: [name: string, sprite: Sprite, b: Box, finish?: (px: Pixels, w: number, h: number) => void][], s: Sheet): void {
  const scales = pieces.map(([name, sprite, b, finish]) => {
    const c = solid(sprite);
    // (the box is the code's sprite's, in the game's pixels; the piece is cut to it at the art's density)
    const [w, h] = [c.w * FINE, c.h * FINE];
    const px = shrink(s, b, w, h);
    finish?.(px, w, h);
    keep(name, px, w, h, (sprite.ox + c.x) * FINE, (sprite.oy + c.y) * FINE, undefined, FINE);
    return { name, across: b.w / c.w, down: b.h / c.h };
  });
  const all = scales.flatMap((k) => [k.across, k.down]);
  const middle = median(all);
  const off = scales.filter((k) => Math.abs(k.across / middle - 1) > 0.08 || Math.abs(k.down / middle - 1) > 0.08);
  report.push(`${sheet}: ${pieces.length} pieces, ${middle.toFixed(1)} sheet pixels to a game pixel`
    + (off.length ? `; out of shape: ${off.map((k) => `${k.name} (${k.across.toFixed(1)} across, ${k.down.toFixed(1)} down)`).join(', ')}` : ''));
}

/** A sheet of walls, each kind north then west: the pieces, row by row, and the kinds in their order. */
function walls(s: Sheet, boxes: Box[], side: (n: number) => 'N' | 'W', kind: (n: number) => string): void {
  painted(s.key, boxes.map((b, n) => {
    const name = kind(n);
    return [`wall:${name}:${side(n)}`, atlas.walls[WALL_ART.find(([w]) => w === name)![1]]![side(n)], b];
  }), s);
}

{
  // 4 by 4: each kind north, then west
  const s = await open('walls');
  const order = ['concrete', 'plaster', 'window', 'window-broken', 'door', 'door-open', 'plank', 'stone-low'];
  walls(s, grid(s, 4, 4).flat(), (n) => (n % 2 ? 'W' : 'N'), (n) => order[Math.floor(n / 2)]!);
}
{
  // 5 by 2: the five kinds north along the first row, west along the second
  const s = await open('hull-fence-hedge');
  const order = ['hull', 'hull-door', 'hull-door-open', 'fence', 'hedge'];
  walls(s, grid(s, 2, 5).flat(), (n) => (n < 5 ? 'N' : 'W'), (n) => order[n % 5]!);
}
/** Takes the outline off the two upright sides of a block, giving each pixel of it the colour of the one inside it:
 *  blocks of raised ground stand side by side in a bank, each drawn over the one behind, and the outline of every
 *  one would show as a line down the bank at each cell. Its edges along the ground and along the top keep theirs. */
function withoutSides(px: Pixels, w: number, h: number): void {
  const dark = (p: number): boolean => px[p + 3]! > 0 && px[p]! + px[p + 1]! + px[p + 2]! < 120;
  for (let j = 0; j < h; j++) {
    for (const [i, inner] of [[0, 1], [w - 1, w - 2]] as const) {
      const p = (j * w + i) * 4;
      const q = (j * w + inner) * 4;
      if (dark(p) && px[q + 3]! > 0 && !dark(q)) px.copyWithin(p, q, q + 4);
    }
  }
}

{
  // in a row: the two ramps and the two stairs, climbing north then west, and the block of raised ground
  const s = await open('ramps-stairs-earth');
  const order = ['ramp-n', 'ramp-w', 'stairs-n', 'stairs-w', 'earth'];
  painted(s.key, grid(s, 1, 5)[0]!.map((b, n) => {
    const name = order[n]!;
    return [`object:${name}:0`, atlas.objects[OBJECT_ART.find(([o]) => o === name)![1]]![0]!, b, name === 'earth' ? withoutSides : undefined];
  }), s);
}

/* ---------- objects, cars, fire and smoke ---------- */

/** Fits a picture inside the box of the code's sprite, keeping its shape: standing on the same ground, or (for
 *  smoke) in the same middle. */
function fit(name: string, s: Sheet, b: Box, sprite: Sprite, how: { middle?: boolean; bare?: boolean; box?: Box } = {}): void {
  const c = how.box ?? solid(sprite);
  const k = Math.min(c.w / b.w, c.h / b.h) * FINE;
  const [w, h] = sized(b, k);
  const ox = (sprite.ox + c.x) * FINE + Math.round((c.w * FINE - w) / 2);
  const oy = how.middle ? (sprite.oy + c.y) * FINE + Math.round((c.h * FINE - h) / 2) : (sprite.oy + c.y + c.h) * FINE - h;
  keep(name, shrink(s, b, w, h), w, h, ox, oy, how.bare ? undefined : sprite, FINE);
}

function objects(s: Sheet, layout: (string | null)[][]): void {
  const boxes = grid(s, layout.length, layout[0]!.length);
  layout.forEach((row, r) => row.forEach((piece, n) => {
    if (!piece) return;
    const [name, variant = '0'] = piece.split(':');
    const id = OBJECT_ART.find(([o]) => o === name)![1];
    const variants = atlas.objects[id]!;
    const sprite = variants[Number(variant)] ?? variants[0]!;
    // the lift pad is a disc let into the floor: the code's is mostly its see-through glow, so it gets the floor's box
    const box = name === 'lift-pad' ? { x: -sprite.ox - 22, y: -sprite.oy + 5, w: 44, h: 22 } : undefined;
    fit(`object:${name}:${variant}`, s, boxes[r]![n]!, sprite, { middle: !!box, box });
  }));
}

objects(await open('props'), [
  ['barrel', 'crate', 'hay', 'bed'],
  ['table', 'shelf', 'lamp', 'beacon'],
  ['console', 'core', 'lift-pad', 'machine'],
  ['debris', 'rubble', null, null], // these stairs do not climb a whole level: ramps-stairs-earth has the ones used
]);
objects(await open('nature'), [
  ['bush:0', 'bush:1', 'cactus:0', 'cactus:1'],
  ['palm:0', 'palm:1', 'pine', 'rock'],
  ['tree:0', 'tree:1', null, null], // nor do these ramps
]);
{
  const s = await open('cars-effects');
  const boxes = grid(s, 2, 6);
  boxes[0]!.forEach((b, n) => fit(`object:car:${n}`, s, b, atlas.objects[OBJECT_ART.find(([o]) => o === 'car')![1]]![n]!));
  fit('flames:0', s, boxes[1]![0]!, atlas.flames[0], { bare: true });
  fit('flames:1', s, boxes[1]![1]!, atlas.flames[1], { bare: true });
  fit('smoke:0', s, boxes[1]![2]!, atlas.smoke[0]!, { middle: true, bare: true });
  fit('smoke:1', s, boxes[1]![3]!, atlas.smoke[1]!, { middle: true, bare: true });
  // the two glows are left out: the game's glow is light, not a picture
  report.push('objects: 14 props, 10 plants and rocks, 6 cars, 2 flames, 2 smoke');
}

/* ---------- things lying on the ground ---------- */

/** A figure with a one-pixel outline round it, as the code draws round its own: brought down from a drawing many
 *  times its size, a figure loses the drawing's outline, which is thinner than a pixel of the game's. */
function outlined(px: Pixels, w: number, h: number): Pixels {
  const W = w + 2;
  const out = new Uint8ClampedArray(W * (h + 2) * 4);
  const solidAt = (i: number, j: number): boolean => i >= 0 && j >= 0 && i < w && j < h && px[(j * w + i) * 4 + 3]! > 0;
  for (let j = -1; j <= h; j++) {
    for (let i = -1; i <= w; i++) {
      const q = ((j + 1) * W + i + 1) * 4;
      if (solidAt(i, j)) out.set(px.subarray((j * w + i) * 4, (j * w + i) * 4 + 4), q);
      else if (solidAt(i - 1, j) || solidAt(i + 1, j) || solidAt(i, j - 1) || solidAt(i, j + 1)) out.set([...OUTLINE, 255], q);
    }
  }
  return out;
}

{
  // 5 by 4, in the order of ITEM_ART. The drawings are not to one scale: each is brought to the width it has in
  // the game, in game pixels (ACROSS), and lies where the code's shapes lie, in the middle of the cell, over the
  // code's shadow
  const ACROSS: Record<string, number> = {
    sidearm: 8, carbine: 14, 'heavy-gun': 18, launcher: 18, beamer: 14, needler: 9, lance: 16, 'charge-cell': 5, clip: 5,
    'heavy-rounds': 7, rocket: 9, grenade: 5, smoke: 5, mine: 6, charge: 10, medkit: 11, sensor: 7, 'psi-lens': 6, baton: 10, pile: 14,
  };
  const LARGE = 4;
  const s = await open('items');
  grid(s, 4, 5).flat().forEach((b, n) => {
    const [name, kinds] = ITEM_ART[n]!;
    // (in the art's pixels, FINE to one of the game's; the outline round it is one of them)
    const w = ACROSS[name]! * FINE;
    const h = Math.max(1, Math.round((b.h * w) / b.w));
    const bare = shrink(s, b, w, h);
    // the key's pink that mixed into a dark edge, or a spark (a lavender glow stays)
    depink(bare, w, h);
    const px = outlined(bare, w, h);
    const under = atlas.items[kinds.length ? iconOf(kinds[0]!) : 'pile'];
    keep(`item:${name}`, px, w + 2, h + 2, -Math.round((w + 2) / 2), 22 * FINE - (h + 2), under, FINE);
    // and four times as large, for the archive: brought down less far from the drawing, it keeps more of it
    const wl = ACROSS[name]! * LARGE;
    const hl = Math.max(1, Math.round((b.h * wl) / b.w));
    const large = shrink(s, b, wl, hl);
    depink(large, wl, hl);
    keep(`item-large:${name}`, outlined(large, wl, hl), wl + 2, hl + 2, 0, 0);
  });
  report.push(`items: ${ITEM_ART.length}, ${FINE} times as fine as the game's pixels, and each ${LARGE} times as large again for the archive`);
}

/* ---------- the base: rooms and aircraft, at twice the plan's scale ---------- */

{
  const s = await open('rooms');
  const found = readingOrder(pieces(s));
  const order: FacilityKind[] = ['lift', 'quarters', 'stores', 'hangar', 'lab', 'workshop', 'radar', 'longRadar', 'deepRadar', 'defence', 'containment', 'psiLab'];
  if (found.length !== order.length) throw new Error(`rooms: ${found.length} found where there should be ${order.length}`);
  found.forEach((b, n) => {
    const size = (order[n] === 'hangar' ? 2 : 1) * 40 * 2;
    keep(`room:${order[n]}`, shrink(s, b, size, size), size, size, 0, 0);
  });
  report.push(`rooms: ${found.length}, ${(found[0]!.w / 80).toFixed(1)} sheet pixels to a game pixel`);
}
{
  const s = await open('aircraft');
  const boxes = grid(s, 1, 4)[0]!;
  (['condor', 'heron', 'kestrel', 'merlin'] as const).forEach((kind, n) => {
    const b = boxes[n]!;
    // each on the hangar's pad: at most 64 of the plan's pixels long or wide, centred where the pad is
    const k = Math.min(128 / b.w, 128 / b.h);
    const [w, h] = sized(b, k);
    keep(`craft:${kind}`, shrink(s, b, w, h), w, h, 80 - Math.round(w / 2), 88 - Math.round(h / 2));
  });
  report.push('aircraft: 4');
}
{
  // 4 across above, 3 below (the beam cannon has no rounds): the four things that go in a fighter's weapon bay, then the
  // rounds kept on the shelves for the first three. Painted, not drawn on a grid of pixels, so each is brought down by
  // the same fraction, and keeps its size against the others: the weapon pod as long as 160 pixels or so, which is
  // the size the Workshop's and the Hangar's panels show it at, and the archive's picture.
  const s = await open('aircraft-weapons');
  const found = readingOrder(pieces(s));
  const order = ['weapon:cannon', 'weapon:sidewinder', 'weapon:amraam', 'weapon:beamCannon', 'rounds:cannonShells', 'rounds:sidewinderMissile', 'rounds:amraamMissile'];
  if (found.length !== order.length) throw new Error(`aircraft-weapons: ${found.length} found where there should be ${order.length}`);
  found.forEach((b, n) => {
    const [w, h] = sized(b, 1 / 4);
    const px = shrink(s, b, w, h);
    depink(px, w, h);
    keep(`air:${order[n]}`, px, w, h, 0, 0);
  });
  report.push('aircraft-weapons: 7');
}
{
  // The places in the base's rooms, as the Rooms, Research and Workshop tabs show them, each empty or with what is in
  // it: the benches, the beds, the racks of shelves, the cells, the psi lab's chairs, the radars and the missile
  // defence. These sheets were all drawn at one size, about 8.4 of their pixels to a pixel of the game's, and are
  // brought down at that size; every picture of a sheet stands in one box, at the foot of it and in the middle, so
  // that a place stays where it is whatever is in it. The key that showed through small gaps (between the legs of a
  // stool) is taken out everywhere, except in a row that glows lavender, whose glow would be taken for it.
  const DRAWN = 8.4;
  const places = async (key: string, names: string[][], glowing: readonly number[] = []): Promise<void> => {
    const s = await open(key);
    const boxes = grid(s, names.length, names[0]!.length);
    const sizes = boxes.map((row) => row.map((b) => sized(b, 1 / DRAWN)));
    const W = Math.max(...sizes.flat().map(([w]) => w));
    const H = Math.max(...sizes.flat().map(([, h]) => h));
    names.forEach((row, r) => row.forEach((name, n) => {
      const [w, h] = sizes[r]![n]!;
      const px = shrink(s, boxes[r]![n]!, w, h);
      if (!glowing.includes(r)) despill(px, w, h, true);
      depink(px, w, h);
      const all = new Uint8ClampedArray(W * H * 4);
      const x0 = Math.floor((W - w) / 2);
      for (let j = 0; j < h; j++) all.set(px.subarray(j * w * 4, (j + 1) * w * 4), ((H - h + j) * W + x0) * 4);
      keep(name, all, W, H, 0, 0);
    }));
    report.push(`${key}: ${names.length} rows of ${names[0]!.length}, each ${W} × ${H}`);
  };
  const five = (name: string): string[] => [0, 1, 2, 3, 4].map((n) => `${name}:${n}`);
  const four = (name: string): string[] => [0, 1, 2, 3].map((n) => `${name}:${n}`);
  // the laboratory's bench, then the workshop's: empty, someone at it with nothing to do, three ways of being at work
  await places('benches', [five('bench:lab'), five('bench:workshop')]);
  // a bed: empty, an operative asleep, one awake, the scientist, the engineer; a rack of shelves, empty to full
  await places('quarters-stores', [five('bed'), five('shelf')]);
  // a cell: empty, a skitter, a warder, a drifter; a psi lab chair: empty, training, a strong mind, away on a mission
  await places('containment-psi', [four('cell'), four('psi')], [1]);
  // the radar, the long-range radar, the deep radar and the missile defence: quiet along the top, at work below
  const STATIONS = ['radar', 'longRadar', 'deepRadar', 'defence'];
  await places('radars-defence', [0, 1].map((r) => STATIONS.map((kind) => `station:${kind}:${r}`)));
}
{
  // 5 by 4: a card for each of the laboratories' projects, in the order of ORDER, and last the card of a project not
  // yet open to the laboratories. The cards are painted, not drawn on a grid
  // of pixels: each is brought down to a quarter of its size, the size of the smallest card the game shows (the tree
  // shows it at half that, which on a sharp screen is its own size)
  const ORDER = [
    'skitter', 'warder', 'drifter', 'needler', 'lance',
    'skitterLive', 'warderLive', 'drifterLive', 'psionics', 'psiLens',
    'alloy', 'core', 'engines', 'flight', 'signal',
    'beam', 'beamCannon', 'sensor', 'deepRadar', 'unknown',
  ];
  const without = PROJECTS.filter((p) => !ORDER.includes(p.id)).map((p) => p.id);
  if (without.length) throw new Error(`technologies: no card for ${without.join(', ')}`);
  const s = await open('technologies');
  const boxes = grid(s, 4, 5).flat();
  const W = Math.round(median(boxes.map((b) => b.w)) / 4);
  const H = Math.round(median(boxes.map((b) => b.h)) / 4);
  let holes = 0;
  /** A card is solid to its edges: a pixel taken for the key (a bright violet glow can be) takes its neighbours' colour. */
  const solid = (px: Pixels, w: number, h: number): void => {
    for (let filled = -1; filled !== 0;) {
      filled = 0;
      for (let j = 0; j < h; j++) {
        for (let i = 0; i < w; i++) {
          const q = (j * w + i) * 4;
          if (px[q + 3]) continue;
          const near = [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]]
            .filter(([x, y]) => x! >= 0 && y! >= 0 && x! < w && y! < h && px[(y! * w + x!) * 4 + 3])
            .map(([x, y]) => (y! * w + x!) * 4);
          if (!near.length) continue;
          for (let c = 0; c < 3; c++) px[q + c] = near.reduce((sum, p) => sum + px[p + c]!, 0) / near.length;
          px[q + 3] = 255;
          filled++;
        }
      }
      holes += filled;
    }
  };
  // the large card, for the Project panel and the archive: every pixel of the sheet's, none lost, every card cut to the
  // size of the smallest, from its middle (a card's edge fades into the key over a few pixels: cut inside that)
  const EDGE = 6;
  const LW = Math.min(...boxes.map((b) => b.w)) - 2 * EDGE;
  const LH = Math.min(...boxes.map((b) => b.h)) - 2 * EDGE;
  boxes.forEach((b, n) => {
    const px = shrink(s, { x: b.x + Math.floor((b.w - LW) / 2), y: b.y + Math.floor((b.h - LH) / 2), w: LW, h: LH }, LW, LH);
    solid(px, LW, LH);
    keep(`tech-large:${ORDER[n]}`, px, LW, LH, 0, 0);
  });
  boxes.forEach((b, n) => {
    const px = shrink(s, { x: b.x + EDGE, y: b.y + EDGE, w: b.w - 2 * EDGE, h: b.h - 2 * EDGE }, W, H);
    solid(px, W, H);
    keep(`tech:${ORDER[n]}`, px, W, H, 0, 0);
  });
  report.push(`technologies: ${boxes.length} cards, each ${W} × ${H}, and ${LW} × ${LH} large${holes ? `, ${holes} pixels filled in` : ''}`);
}

/* ---------- one picture, and the index ---------- */

{
  // shelves, tallest first
  const WIDTH = 1024;
  const order = [...kept].sort((a, b) => b.h - a.h || b.w - a.w);
  const at = new Map<Piece, [number, number]>();
  let x = 0, y = 0, shelf = 0;
  for (const p of order) {
    if (x + p.w > WIDTH) { x = 0; y += shelf + 1; shelf = 0; }
    at.set(p, [x, y]);
    x += p.w + 1;
    shelf = Math.max(shelf, p.h);
  }
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = y + shelf;
  const ctx = canvas.getContext('2d')!;
  for (const p of kept) ctx.putImageData(new ImageData(p.px, p.w, p.h), ...at.get(p)!);
  out['atlas.png'] = canvas.toDataURL('image/png');
  const lines = [...kept].sort((a, b) => (a.name < b.name ? -1 : 1))
    .map((p) => `  '${p.name}': [${[...at.get(p)!, p.w, p.h, p.ox, p.oy, ...(p.res ? [p.res] : [])].join(', ')}],`);
  out['index.ts'] = `// Written by scripts/import-art (npm run art): where each imported sprite lies in atlas.png, as
// [x, y, width, height, and where its top left goes from the cell's top corner in the game's pixels, and, for one drawn
// finer than the game's pixels, how many of its pixels go to one of them]. Do not edit.
export const ART: Record<string, readonly [x: number, y: number, w: number, h: number, ox: number, oy: number, res?: number]> = {
${lines.join('\n')}
};
`;
  report.push(`${kept.length} sprites in a picture ${canvas.width} × ${canvas.height}`);
}

out['report.txt'] = report.join('\n');
(globalThis as { out?: Record<string, string> }).out = out;
(globalThis as { done?: boolean }).done = true;
