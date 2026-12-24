/* Every picture in the game, drawn in code when the page loads. Where the imported art has a picture of the
 * same thing (art.ts), that one is shown instead; these stay for everything else, and in case it cannot load.
 * Each function paints one thing into a Pix, in pixels relative to its cell's top corner. */

import type { CivilianType } from './civilians.ts';
import type { Dir, Figure, ItemKind, Unit, UnitKind } from '../state/types.ts';
import { GEAR } from '../engine/items.ts';
import { makeRng } from '../state/rng.ts';
import { F, O, W } from '../engine/tiles.ts';
import { DX, DY } from '../engine/grid.ts';
import { HALF_H, HALF_W, LEVEL_H, at } from './iso.ts';
import { Pix, type Pt, type Sprite, shade } from './pix.ts';
import { withArt } from './art.ts';

type Rand = () => number;
type Tones = { top?: string; left?: string; right?: string };

const DIAMOND: Pt[] = [at(0, 0), at(1, 0), at(1, 1), at(0, 1)];

/** Where a pixel of the floor diamond lies inside its cell: (u, v), each from 0 to 1. */
function uvOf(x: number, y: number): [number, number] {
  const a = (x + 0.5) / HALF_W;
  const b = (y + 0.5) / HALF_H;
  return [(a + b) / 2, (b - a) / 2];
}

const frac = (n: number): number => n - Math.floor(n);
const rand = (seed: number): Rand => makeRng(seed).next;

/** A box standing in the cell: from (u0, v0) to (u1, v1) on the ground, from h0 to h1 pixels up.
 *  The camera sees its top, its south face (lit) and its east face (in shade). */
function box(
  p: Pix, u0: number, v0: number, u1: number, v1: number, h0: number, h1: number, color: string, tones: Tones = {},
): void {
  p.poly([at(u0, v1, h1), at(u1, v1, h1), at(u1, v1, h0), at(u0, v1, h0)], tones.left ?? color);
  p.poly([at(u1, v0, h1), at(u1, v1, h1), at(u1, v1, h0), at(u1, v0, h0)], tones.right ?? shade(color, 0.7));
  p.poly([at(u0, v0, h1), at(u1, v0, h1), at(u1, v1, h1), at(u0, v1, h1)], tones.top ?? shade(color, 1.2));
}

function shadow(p: Pix, rx: number, ry: number): void {
  p.ellipse(0, HALF_H + 1, rx, ry, '#00000038');
}

/* ---------- floors ---------- */

function floor(seed: number, paint: (p: Pix, r: Rand) => void, above = 0): Sprite {
  const p = new Pix(-HALF_W, -above, HALF_W, 2 * HALF_H);
  paint(p, rand(seed));
  // a faint shade along the two near edges, so that the grid can be read
  p.each(DIAMOND, (x, y) => {
    const [u, v] = uvOf(x, y);
    if (u > 0.95 || v > 0.95) p.px(x, y, '#00000022');
  });
  return p.toSprite();
}

const speckled = (base: string, flecks: readonly (readonly [string, number])[]) => (p: Pix, r: Rand): void => {
  p.poly(DIAMOND, base);
  p.fleck(DIAMOND, r, flecks);
};

function sprinkle(p: Pix, r: Rand, count: number, colors: readonly string[]): void {
  for (let i = 0; i < count; i++) {
    const [x, y] = at(0.1 + r() * 0.8, 0.1 + r() * 0.8);
    p.px(x, y, colors[Math.floor(r() * colors.length)]!);
  }
}

function grass(seed: number): Sprite {
  return floor(seed, (p, r) => {
    speckled('#41803b', [['#4d9145', 0.14], ['#376f34', 0.12], ['#5aa04c', 0.03]])(p, r);
    for (let i = 0; i < 5; i++) {
      const [x, y] = at(0.15 + r() * 0.7, 0.15 + r() * 0.7);
      p.px(x, y, '#62a852');
      p.px(x, y - 1, '#62a852');
    }
  });
}

function meadow(seed: number): Sprite {
  return floor(seed, (p, r) => {
    speckled('#4b8a3d', [['#5c9c47', 0.16], ['#3f7a38', 0.1], ['#6aa850', 0.04]])(p, r);
    sprinkle(p, r, 4, ['#ead65a', '#eef1f2', '#e08a94']);
  });
}

function crop(seed: number): Sprite {
  return floor(seed, (p, r) => {
    p.each(DIAMOND, (x, y) => {
      const [, v] = uvOf(x, y);
      const row = Math.floor(v * 8) % 2 === 0;
      p.px(x, y, r() < 0.1 ? '#d2b556' : row ? '#b8983c' : '#987a2c');
    });
    // standing stalks, a few pixels proud of the ground
    for (let i = 0; i < 30; i++) {
      const [x, y] = at(0.06 + r() * 0.88, 0.06 + r() * 0.88);
      const tall = 3 + Math.floor(r() * 3);
      for (let k = 1; k < tall; k++) p.px(x, y - k, '#c4a548');
      p.px(x, y - tall, '#ead27a');
    }
  }, 6);
}

function dirt(seed: number): Sprite {
  return floor(seed, (p, r) => {
    speckled('#7b6347', [['#8b7355', 0.15], ['#6a543b', 0.12]])(p, r);
    sprinkle(p, r, 3, ['#a0958a', '#5c4a36']);
  });
}

function scorch(seed: number): Sprite {
  return floor(seed, (p, r) => {
    speckled('#2b2723', [['#383230', 0.15], ['#1e1b19', 0.15], ['#57463a', 0.04]])(p, r);
    sprinkle(p, r, 2, ['#c8612a', '#e08a3a']);
  });
}

function boards(): Sprite {
  return floor(11, (p, r) => {
    p.each(DIAMOND, (x, y) => {
      const [u, v] = uvOf(x, y);
      const plank = Math.floor(v * 4);
      let color = plank % 2 === 0 ? '#8c6239' : '#825a31';
      if (frac(v * 4) < 0.1) color = '#5f3f22';
      else if (Math.abs(u - (0.25 + ((plank * 0.37) % 0.5))) < 0.02) color = '#5f3f22';
      else if (r() < 0.07) color = '#775029';
      p.px(x, y, color);
    });
  });
}

function flagstones(): Sprite {
  return floor(12, (p, r) => {
    p.each(DIAMOND, (x, y) => {
      const [u, v] = uvOf(x, y);
      const slab = Math.floor(u * 2) + 2 * Math.floor(v * 2);
      let color = ['#84878c', '#7b7e84', '#7f8288', '#888b90'][slab]!;
      if (frac(u * 2) < 0.07 || frac(v * 2) < 0.07) color = '#5d6065';
      else if (r() < 0.08) color = '#93969b';
      p.px(x, y, color);
    });
  });
}

function deck(seed: number, lit: boolean): Sprite {
  return floor(seed, (p, r) => {
    p.each(DIAMOND, (x, y) => {
      const [u, v] = uvOf(x, y);
      let color = '#2c3b4b';
      if (frac(u * 2) < 0.06 || frac(v * 2) < 0.06) color = '#1c2732';
      else if (frac(u * 2) < 0.14 && frac(v * 2) < 0.2) color = '#4f6a82';
      else if (lit && Math.abs(u - 0.5) < 0.035 && v > 0.22 && v < 0.78) color = '#3fb7a4';
      else if (r() < 0.05) color = '#33455a';
      p.px(x, y, color);
    });
  });
}

function shingles(): Sprite {
  return floor(13, (p, r) => {
    p.each(DIAMOND, (x, y) => {
      const [u, v] = uvOf(x, y);
      const row = Math.floor(v * 5);
      let color = row % 2 === 0 ? '#9a4a3a' : '#8e4234';
      if (frac(v * 5) < 0.14) color = '#6f2f26';
      else if (frac(u * 4 + row * 0.5) < 0.09) color = '#74332a';
      else if (r() < 0.025) color = '#6f7d45';
      p.px(x, y, color);
    });
  });
}

function hullTop(seed: number, light: boolean): Sprite {
  return floor(seed, (p, r) => {
    // one big plate to a tile: a seam along two edges, a highlight beside it, a vent or a lamp now and then
    p.each(DIAMOND, (x, y) => {
      const [u, v] = uvOf(x, y);
      let color = '#3f566b';
      if (u < 0.035 || v < 0.035) color = '#27384a';
      else if (u < 0.085 || v < 0.085) color = '#5d7c96';
      else if (light && Math.abs(u - 0.5) < 0.07 && Math.abs(v - 0.5) < 0.07) color = '#59d6c0';
      else if (!light && seed % 2 === 0 && u > 0.3 && u < 0.7 && v > 0.36 && v < 0.64) color = frac(u * 10) < 0.5 ? '#1f2d3b' : '#33475a';
      else if (r() < 0.05) color = '#465f76';
      p.px(x, y, color);
    });
  });
}

function mat(): Sprite {
  return floor(14, (p, r) => {
    p.each(DIAMOND, (x, y) => {
      const [u, v] = uvOf(x, y);
      const border = u < 0.14 || u > 0.86 || v < 0.14 || v > 0.86;
      if (border) p.px(x, y, Math.floor((u + v) * 10) % 2 === 0 ? '#d7b233' : '#22262a');
      else p.px(x, y, r() < 0.1 ? '#454c53' : '#3c4248');
    });
  });
}

function sand(seed: number): Sprite {
  return floor(seed, (p, r) => {
    speckled('#d0b06a', [['#c29f58', 0.16], ['#dcc07e', 0.12], ['#b8945a', 0.03]])(p, r);
    // ripples the wind has left
    for (let k = 0; k < 3; k++) {
      const v = 0.2 + k * 0.28 + r() * 0.08;
      for (let u = 0.12; u < 0.88; u += 0.04) {
        const [x, y] = at(u, v + Math.sin(u * 9 + seed) * 0.03);
        p.px(x, y, '#bd9b5c');
      }
    }
  });
}

function snow(seed: number): Sprite {
  return floor(seed, (p, r) => {
    speckled('#e4ebf0', [['#d3dde5', 0.14], ['#f5f9fb', 0.12], ['#c2cfd9', 0.03]])(p, r);
    sprinkle(p, r, 3, ['#ffffff']);
  });
}

function leaves(seed: number): Sprite {
  return floor(seed, (p, r) => {
    speckled('#2d5424', [['#3a672d', 0.16], ['#22421b', 0.14], ['#6b5a2a', 0.06]])(p, r);
    sprinkle(p, r, 5, ['#8a6d34', '#4f7a2c', '#a07a3a']);
  });
}

function scree(seed: number): Sprite {
  return floor(seed, (p, r) => {
    speckled('#8a857b', [['#9d978c', 0.16], ['#76716a', 0.16], ['#6a6a5a', 0.04]])(p, r);
    for (let i = 0; i < 4; i++) {
      const [x, y] = at(0.15 + r() * 0.7, 0.15 + r() * 0.7);
      p.px(x, y, '#b0aa9e');
      p.px(x + 1, y, '#5f5a52');
    }
  });
}

function paving(): Sprite {
  return floor(23, (p, r) => {
    p.each(DIAMOND, (x, y) => {
      const [u, v] = uvOf(x, y);
      const seam = frac(u * 3) < 0.06 || frac(v * 3) < 0.06;
      p.px(x, y, seam ? '#7b7c78' : r() < 0.08 ? '#a3a49e' : '#95968f');
    });
  });
}

function road(seed: number): Sprite {
  return floor(seed, (p, r) => {
    speckled('#3d4145', [['#464a4e', 0.16], ['#34373a', 0.14], ['#5a5d60', 0.02]])(p, r);
  });
}

function concrete(): Sprite {
  return floor(24, (p, r) => {
    p.each(DIAMOND, (x, y) => {
      const [u, v] = uvOf(x, y);
      p.px(x, y, u < 0.03 || v < 0.03 ? '#62676c' : r() < 0.1 ? '#858b91' : '#7a8086');
    });
  });
}

function liftPlate(): Sprite {
  return floor(25, (p, r) => {
    p.each(DIAMOND, (x, y) => {
      const [u, v] = uvOf(x, y);
      const border = u < 0.1 || u > 0.9 || v < 0.1 || v > 0.9;
      if (border) p.px(x, y, Math.floor((u + v) * 10) % 2 === 0 ? '#d7b233' : '#22262a');
      else p.px(x, y, frac(u * 6) < 0.12 ? '#3e4852' : r() < 0.08 ? '#6c7884' : '#5a6672');
    });
  });
}

/* ---------- things that stand on the floor ---------- */

const objectPix = (): Pix => new Pix(-34, -80, 34, 36);

function foliage(p: Pix, r: Rand, cx: number, cy: number, rx: number, ry: number, blobs: number, greens: readonly string[]): void {
  p.ellipse(cx, cy + 2, rx - 3, ry - 3, greens[1]!);
  for (let i = 0; i < blobs; i++) {
    const angle = r() * Math.PI * 2;
    const dist = Math.sqrt(r());
    const ox = Math.cos(angle) * dist * rx;
    const oy = Math.sin(angle) * dist * ry;
    // lit from the upper left: the further up and left a blob is, the lighter its green
    const light = 0.5 - (ox * 0.4 + oy * 0.75) / (rx + ry) + (r() - 0.5) * 0.3;
    const tone = greens[Math.max(0, Math.min(greens.length - 1, Math.floor(light * greens.length)))]!;
    p.disc(cx + ox, cy + oy, 2.5 + r() * (rx / 7), tone);
  }
}

function tree(seed: number): Sprite {
  const p = objectPix();
  const r = rand(seed);
  shadow(p, 17, 8);
  p.rect(-2, -14, 5, 31, '#5b4028');
  p.rect(1, -14, 2, 31, '#46301d');
  p.px(-3, 16, '#5b4028');
  p.px(3, 16, '#46301d');
  foliage(p, r, 0, -38 + Math.floor(r() * 4), 21, 19, 95, ['#1f4a26', '#2a6030', '#35763a', '#44893f', '#57a04a']);
  return p.toSprite();
}

function pine(seed: number): Sprite {
  const p = objectPix();
  const r = rand(seed);
  shadow(p, 13, 6);
  p.rect(-1, 6, 3, 11, '#4a3320');
  const lean = Math.floor(r() * 3) - 1;
  for (let k = 0; k < 4; k++) {
    const base = 8 - k * 14;
    const half = 17 - k * 3.5;
    const tip = base - 25;
    p.poly([[-half, base], [lean, tip], [0, base - 4]], '#2f6e4c');
    p.poly([[lean, tip], [half, base], [0, base - 4]], '#1d4a35');
    p.line(-half + 1, base - 2, lean - 1, tip + 2, '#44906a');
  }
  return p.toSprite();
}

function bush(seed: number): Sprite {
  const p = objectPix();
  const r = rand(seed);
  shadow(p, 14, 6);
  foliage(p, r, 0, 8, 13, 9, 40, ['#2a5f2c', '#37783a', '#489043', '#5fa850']);
  if (seed % 2 === 0) for (let i = 0; i < 4; i++) p.px(-9 + r() * 18, 3 + r() * 9, '#c8433d');
  return p.toSprite();
}

function rock(seed: number): Sprite {
  const p = objectPix();
  const flip = seed % 2 === 0 ? 1 : -1;
  const m = (pts: Pt[]): Pt[] => pts.map(([x, y]) => [x * flip, y] as const);
  shadow(p, 14, 6);
  p.poly(m([[-12, 19], [-9, 6], [-1, 1], [9, 6], [13, 17], [5, 24], [-6, 24]]), '#7d8087');
  p.poly(m([[-9, 6], [-1, 1], [2, 9], [-6, 14]]), '#a1a4aa');
  p.poly(m([[2, 9], [9, 6], [13, 17], [5, 24], [1, 16]]), '#5e6168');
  p.px(-3 * flip, 18, '#6b7a4a');
  p.px(-4 * flip, 19, '#6b7a4a');
  return p.toSprite();
}

function crate(): Sprite {
  const p = objectPix();
  shadow(p, 16, 7);
  box(p, 0.22, 0.22, 0.78, 0.78, 0, 19, '#a0733f');
  const frame = '#6b4a25';
  const [ax, ay] = at(0.22, 0.78, 19);
  const [bx, by] = at(0.78, 0.78, 19);
  const [cx, cy] = at(0.78, 0.22, 19);
  p.line(ax, ay, bx, by, frame);
  p.line(ax, ay + 18, bx - 1, by + 18, frame);
  p.line(ax, ay, ax, ay + 18, frame);
  p.line(bx, by, bx, by + 18, frame);
  p.line(ax + 1, ay + 1, bx - 1, by + 17, frame);
  p.line(bx, by, cx, cy, '#5a3d1e');
  p.line(bx + 1, by + 17, cx, cy + 1, '#5a3d1e');
  return p.toSprite();
}

function barrel(): Sprite {
  const p = objectPix();
  shadow(p, 12, 5);
  for (let y = 1; y <= 20; y++) {
    for (let x = -9; x < 9; x++) {
      const bulge = y > 16 ? Math.sqrt(Math.max(0, 1 - ((y - 16) / 4.5) ** 2)) * 9 : 9;
      if (Math.abs(x + 0.5) > bulge) continue;
      const hoop = y === 5 || y === 14;
      p.px(x, y, hoop ? '#3a3f45' : x < -3 ? '#96603a' : x < 3 ? '#7f4f2d' : '#5f3a20');
    }
  }
  p.ellipse(0, 1, 9, 4.5, '#a87548');
  p.ellipse(0, 1, 6.5, 3, '#8e5f38');
  return p.toSprite();
}

function hay(): Sprite {
  const p = objectPix();
  const r = rand(21);
  shadow(p, 19, 8);
  box(p, 0.14, 0.14, 0.86, 0.86, 0, 21, '#cfae45');
  const straw: [string, number][] = [['#e6cc6a', 0.16], ['#a88a30', 0.14]];
  p.fleck([at(0.14, 0.86, 21), at(0.86, 0.86, 21), at(0.86, 0.86), at(0.14, 0.86)], r, straw);
  p.fleck([at(0.14, 0.14, 21), at(0.86, 0.14, 21), at(0.86, 0.86, 21), at(0.14, 0.86, 21)], r, straw);
  for (const u of [0.36, 0.64]) {
    const [tx, ty] = at(u, 0.14, 21);
    const [fx, fy] = at(u, 0.86, 21);
    p.line(tx, ty, fx, fy, '#8a6a2a');
    p.line(fx, fy, fx, fy + 20, '#8a6a2a');
  }
  return p.toSprite();
}

function rubble(seed: number): Sprite {
  const p = objectPix();
  const r = rand(seed);
  for (let i = 0; i < 8; i++) {
    const [x, y] = at(0.18 + r() * 0.64, 0.18 + r() * 0.64);
    const size = 1.5 + r() * 2.2;
    p.disc(x + 1, y + 1, size, '#00000040');
    p.disc(x, y, size, ['#8b8e93', '#6d7076', '#a3a6ab', '#4a5d70'][Math.floor(r() * 4)]!);
    p.px(x - 1, y - 1, '#c2c5c9');
  }
  return p.toSprite();
}

function table(): Sprite {
  const p = objectPix();
  shadow(p, 17, 7);
  for (const [u, v] of [[0.24, 0.24], [0.7, 0.24], [0.24, 0.7], [0.7, 0.7]] as const) {
    box(p, u, v, u + 0.06, v + 0.06, 0, 12, '#6e4a2a');
  }
  box(p, 0.18, 0.18, 0.82, 0.82, 12, 15, '#9a6c3e');
  return p.toSprite();
}

function cupboard(): Sprite {
  const p = objectPix();
  shadow(p, 18, 7);
  box(p, 0.1, 0.32, 0.9, 0.68, 0, 36, '#73502f');
  const face = (u: number, up: number): Pt => at(u, 0.68, up);
  p.poly([face(0.16, 32), face(0.84, 32), face(0.84, 4), face(0.16, 4)], '#3b2a1a');
  for (const up of [13, 23]) p.poly([face(0.16, up + 1.5), face(0.84, up + 1.5), face(0.84, up), face(0.16, up)], '#8a633a');
  const jars = ['#c9b458', '#7fb0c0', '#b85c4a', '#d9d2c0'];
  for (let i = 0; i < 9; i++) {
    const [x, y] = face(0.22 + (i % 3) * 0.2 + (i > 5 ? 0.06 : 0), 5 + Math.floor(i / 3) * 10);
    p.rect(x, y - 4, 2, 4, jars[i % jars.length]!);
  }
  return p.toSprite();
}

const HULL = '#4a6379';
const HULL_DARK = '#2b3c4d';
const GLOW = '#59d6c0';

function consoleDesk(): Sprite {
  const p = objectPix();
  shadow(p, 18, 7);
  box(p, 0.14, 0.3, 0.86, 0.72, 0, 13, '#3f556b');
  p.poly([at(0.86, 0.3, 23), at(0.86, 0.72, 13), at(0.86, 0.3, 13)], HULL_DARK);
  p.poly([at(0.14, 0.3, 23), at(0.86, 0.3, 23), at(0.86, 0.72, 13), at(0.14, 0.72, 13)], '#1c2a36');
  p.poly([at(0.2, 0.36, 21.5), at(0.6, 0.36, 21.5), at(0.6, 0.66, 14.5), at(0.2, 0.66, 14.5)], '#2fc7ae');
  p.poly([at(0.24, 0.44, 19.6), at(0.56, 0.44, 19.6), at(0.56, 0.5, 18.2), at(0.24, 0.5, 18.2)], '#a5f3e4');
  for (const [u, v, color] of [[0.7, 0.4, '#ffb23f'], [0.76, 0.5, '#ff6b4a'], [0.7, 0.6, '#ffb23f']] as const) {
    const [x, y] = at(u, v, 23 - (v - 0.3) * 24);
    p.rect(x, y, 2, 1, color);
  }
  const [gx, gy] = at(0.14, 0.72, 6);
  p.line(gx + 2, gy, gx + 20, gy + 9, GLOW);
  return p.toSprite();
}

function core(): Sprite {
  const p = objectPix();
  shadow(p, 17, 7);
  box(p, 0.22, 0.22, 0.78, 0.78, 0, 5, '#34485b');
  box(p, 0.22, 0.43, 0.32, 0.57, 5, 28, HULL_DARK);
  p.poly([[0, -28], [-7, -13], [-5, 8], [0, 12]], '#ffe2a0');
  p.poly([[0, -28], [7, -13], [5, 8], [0, 12]], '#f08a24');
  p.rect(-1, -20, 2, 26, '#fff6d8');
  p.px(-3, -10, '#ffffff');
  p.px(-3, -9, '#ffffff');
  box(p, 0.68, 0.43, 0.78, 0.57, 5, 28, HULL_DARK);
  return p.toSprite();
}

function debris(seed: number): Sprite {
  const p = objectPix();
  const flip = seed % 2 === 0 ? 1 : -1;
  const m = (pts: Pt[]): Pt[] => pts.map(([x, y]) => [x * flip, y] as const);
  p.ellipse(0, 18, 19, 8, '#00000045');
  p.poly(m([[-15, 21], [-6, -1], [5, -8], [13, 9], [4, 25]]), '#3a5063');
  p.poly(m([[-6, -1], [5, -8], [7, 2], [-3, 8]]), '#5c7d97');
  p.poly(m([[7, 2], [13, 9], [4, 25], [1, 12]]), '#253544');
  p.poly(m([[-18, 24], [-12, 14], [-8, 22]]), '#4a6379');
  p.line(-10 * flip, 12, 2 * flip, 16, GLOW);
  p.px(9 * flip, 22, '#c8612a');
  return p.toSprite();
}

/** Five steps climbing north (towards the upper right) or west (towards the upper left). */
function stairs(climb: 'N' | 'W'): Sprite {
  const p = objectPix();
  const wood = '#9a7044';
  for (let k = 4; k >= 0; k--) {
    const far = 1 - (k + 1) / 5;
    const near = 1 - k / 5;
    const up = ((k + 1) * LEVEL_H) / 5;
    if (climb === 'N') box(p, 0.1, far, 0.9, near, 0, up, wood);
    else box(p, far, 0.1, near, 0.9, 0, up, wood);
  }
  return p.toSprite();
}

/** A grass slope up to the next level. */
function ramp(climb: 'N' | 'W'): Sprite {
  const p = objectPix();
  const r = rand(31);
  const turf: [string, number][] = [['#4d9145', 0.14], ['#376f34', 0.12]];
  if (climb === 'N') {
    const slope = [at(0, 1), at(1, 1), at(1, 0, LEVEL_H), at(0, 0, LEVEL_H)];
    p.poly([at(1, 1), at(1, 0), at(1, 0, LEVEL_H)], '#5d4630');
    p.poly(slope, '#43843c');
    p.fleck(slope, r, turf);
  } else {
    const slope = [at(1, 0), at(1, 1), at(0, 1, LEVEL_H), at(0, 0, LEVEL_H)];
    p.poly([at(1, 1), at(0, 1), at(0, 1, LEVEL_H)], '#7a5a3c');
    p.poly(slope, '#37722f');
    p.fleck(slope, r, turf);
  }
  return p.toSprite();
}

/** A block of raised ground: two cut faces of soil, and a bare top for when the level above is hidden. */
function earth(seed: number): Sprite {
  const p = objectPix();
  const r = rand(seed);
  const south = [at(0, 1, LEVEL_H), at(1, 1, LEVEL_H), at(1, 1), at(0, 1)];
  const east = [at(1, 0, LEVEL_H), at(1, 1, LEVEL_H), at(1, 1), at(1, 0)];
  p.poly(south, '#7a5a3c');
  p.fleck(south, r, [['#8b6a48', 0.16], ['#654a30', 0.14], ['#9a938a', 0.02]]);
  p.poly(east, '#5d4630');
  p.fleck(east, r, [['#6b5238', 0.14], ['#4c3826', 0.14], ['#7d766e', 0.02]]);
  p.poly([at(0, 0, LEVEL_H), at(1, 0, LEVEL_H), at(1, 1, LEVEL_H), at(0, 1, LEVEL_H)], '#6a543b');
  // turf hanging over the cut
  p.poly([at(0, 1, LEVEL_H), at(1, 1, LEVEL_H), at(1, 1, LEVEL_H - 4), at(0, 1, LEVEL_H - 4)], '#3a7435');
  p.poly([at(1, 0, LEVEL_H), at(1, 1, LEVEL_H), at(1, 1, LEVEL_H - 4), at(1, 0, LEVEL_H - 4)], '#2d5c2a');
  return p.toSprite();
}

function beacon(): Sprite {
  const p = objectPix();
  shadow(p, 7, 3);
  p.line(0, 3, -5, 17, '#2a2f35');
  p.line(0, 3, 5, 17, '#2a2f35');
  p.line(0, 3, 0, 19, '#3a4048');
  p.rect(-2, -2, 4, 5, '#d9a531');
  p.rect(-2, -2, 2, 2, '#ffe9a8');
  return p.toSprite();
}

function cactus(seed: number): Sprite {
  const p = objectPix();
  const r = rand(seed);
  shadow(p, 8, 4);
  const top = -14 - Math.floor(r() * 8);
  p.rect(-3, top, 6, 18 - top, '#4f7f3a');
  p.rect(-3, top, 2, 18 - top, '#679a49');
  p.rect(1, top, 2, 18 - top, '#3c6430');
  const arm = (side: number, y: number, up: number): void => {
    p.rect(side > 0 ? 3 : -8, y, 5, 3, '#4f7f3a');
    p.rect(side > 0 ? 6 : -8, y - up, 3, up + 3, '#4f7f3a');
    p.rect(side > 0 ? 6 : -8, y - up, 1, up + 3, '#679a49');
  };
  arm(-1, 2 + Math.floor(r() * 4), 7);
  if (r() < 0.7) arm(1, -2 + Math.floor(r() * 4), 6);
  return p.toSprite();
}

function palm(seed: number): Sprite {
  const p = objectPix();
  const r = rand(seed);
  shadow(p, 14, 6);
  const lean = Math.floor(r() * 5) - 2;
  for (let y = -40; y < 18; y += 2) {
    const x = Math.round(lean * ((18 - y) / 58));
    p.rect(x - 2, y, 4, 2, y % 4 === 0 ? '#7a5a36' : '#6a4c2c');
  }
  const cx = lean;
  const cy = -42;
  for (let k = 0; k < 7; k++) {
    const angle = (k / 7) * Math.PI * 2 + r() * 0.4;
    const ex = cx + Math.cos(angle) * 20;
    const ey = cy + Math.sin(angle) * 8 + 6;
    p.line(cx, cy, ex, ey, '#2f6a2c');
    p.line(cx, cy + 1, ex, ey + 1, '#3f8a38');
    p.line((cx + ex) / 2, (cy + ey) / 2, (cx + ex) / 2, (cy + ey) / 2 + 3, '#2a5a26');
  }
  p.disc(cx, cy + 1, 3, '#5a4022');
  return p.toSprite();
}

function lamp(): Sprite {
  const p = objectPix();
  shadow(p, 5, 2);
  p.rect(-1, -48, 2, 66, '#2a2f35');
  p.rect(-3, 15, 6, 3, '#2a2f35');
  p.rect(-1, -50, 9, 2, '#2a2f35');
  p.rect(4, -48, 6, 3, '#f5e3a0');
  p.rect(5, -48, 3, 1, '#fff8d8');
  return p.toSprite();
}

const CAR_COLOURS = ['#a83a32', '#2f5f8f', '#d8d4c8', '#3b6b3e', '#c9a43a', '#4b4f57'];

function car(seed: number): Sprite {
  const p = objectPix();
  const color = CAR_COLOURS[seed % CAR_COLOURS.length]!;
  shadow(p, 20, 7);
  box(p, 0.05, 0.22, 0.95, 0.78, 3, 12, color);
  box(p, 0.25, 0.27, 0.75, 0.73, 12, 20, shade(color, 1.05), { left: '#8fb3c6', right: '#6f93a6' });
  box(p, 0.1, 0.22, 0.2, 0.3, 0, 4, '#15181b');
  box(p, 0.8, 0.22, 0.9, 0.3, 0, 4, '#15181b');
  box(p, 0.1, 0.7, 0.2, 0.78, 0, 4, '#15181b');
  box(p, 0.8, 0.7, 0.9, 0.78, 0, 4, '#15181b');
  return p.toSprite();
}

function bed(): Sprite {
  const p = objectPix();
  shadow(p, 16, 6);
  box(p, 0.12, 0.2, 0.88, 0.8, 0, 8, '#4f5862');
  box(p, 0.15, 0.24, 0.85, 0.76, 8, 11, '#6e7d6a', { top: '#7f8f7a' });
  box(p, 0.15, 0.24, 0.32, 0.76, 11, 13, '#d9dcd6');
  return p.toSprite();
}

function machine(): Sprite {
  const p = objectPix();
  shadow(p, 16, 6);
  box(p, 0.12, 0.15, 0.88, 0.85, 0, 26, '#5c646d');
  box(p, 0.2, 0.25, 0.6, 0.75, 26, 30, '#3e454c');
  const face = [at(0.2, 0.85, 22), at(0.8, 0.85, 22), at(0.8, 0.85, 8), at(0.2, 0.85, 8)];
  p.poly(face, '#454c54');
  const [lx, ly] = at(0.3, 0.85, 18);
  p.rect(lx, ly, 2, 2, '#b6ff7a');
  p.rect(lx + 5, ly + 2, 2, 2, '#ffb23f');
  return p.toSprite();
}

/** A lift pad: a disc let into the deck, with a ring of light round it. */
function liftPad(): Sprite {
  const p = objectPix();
  const [cx, cy] = at(0.5, 0.5);
  p.ellipse(cx, cy, 15, 7.5, '#1d2a37');
  p.ellipse(cx, cy, 13, 6.5, GLOW);
  p.ellipse(cx, cy, 11, 5.5, '#4a6379');
  p.ellipse(cx, cy, 7, 3.5, '#7fa3bd');
  p.ellipse(cx - 2, cy - 1, 3, 1.5, '#b9dbe8');
  return p.toSprite();
}

/* ---------- walls ---------- */

const THICK = 0.1;

/** Draws one wall panel. `side` says which edge of the cell it stands on: north or west.
 *  The drawing code below is written once, for a wall running along `a` with thickness along `b`. */
function wall(side: 'N' | 'W', id: number): Sprite {
  const p = new Pix(-36, -LEVEL_H - 6, 36, 2 * HALF_H + 4);
  const r = rand(40 + id);
  const north = side === 'N';
  const slab = (a0: number, a1: number, b0: number, b1: number, h0: number, h1: number, color: string): void => {
    if (north) box(p, a0, b0, a1, b1, h0, h1, color, { left: color, right: shade(color, 0.7) });
    else box(p, b0, a0, b1, a1, h0, h1, color, { left: shade(color, 1.08), right: shade(color, 0.76) });
  };
  // a point on the face that looks at the camera
  const face = (a: number, up: number, b = THICK): Pt => (north ? at(a, b, up) : at(b, a, up));
  const tone = (color: string): string => (north ? color : shade(color, 0.76));
  const panel = (a0: number, a1: number, h0: number, h1: number, color: string, b = THICK): void =>
    p.poly([face(a0, h1, b), face(a1, h1, b), face(a1, h0, b), face(a0, h0, b)], tone(color));
  const H = LEVEL_H;

  const timberFrame = (): void => {
    panel(0, 1, H - 4, H, '#5e4630');
    panel(0, 1, 0, 3, '#5e4630');
    panel(0, 0.07, 0, H, '#5e4630');
    panel(0.93, 1, 0, H, '#5e4630');
  };
  const doorway = (frame: string, post: string): void => {
    slab(0, 0.2, 0, THICK, 0, H, post);
    slab(0.8, 1, 0, THICK, 0, H, post);
    slab(0.2, 0.8, 0, THICK, 33, H, post);
    panel(0.17, 0.2, 0, 33, frame);
    panel(0.8, 0.83, 0, 33, frame);
    panel(0.17, 0.83, 31, 33, frame);
  };

  switch (id) {
    case W.Plaster:
      slab(0, 1, 0, THICK, 0, H, '#cdbd9c');
      timberFrame();
      break;
    case W.Window:
      slab(0, 1, 0, THICK, 0, H, '#cdbd9c');
      timberFrame();
      panel(0.24, 0.76, 13, 32, '#5e4630');
      panel(0.29, 0.71, 15, 30, '#86b9cf');
      panel(0.29, 0.71, 26, 30, '#b9dbe8');
      panel(0.49, 0.51, 15, 30, '#5e4630');
      break;
    case W.WindowBroken:
      slab(0, 1, 0, THICK, 0, H, '#cdbd9c');
      timberFrame();
      panel(0.24, 0.76, 13, 32, '#5e4630');
      panel(0.29, 0.71, 15, 30, '#11161b');
      // what is left of the glass, in the corners of the frame
      p.poly([face(0.29, 30), face(0.4, 30), face(0.29, 24)], tone('#b9dbe8'));
      p.poly([face(0.71, 15), face(0.6, 15), face(0.71, 20)], tone('#86b9cf'));
      p.poly([face(0.29, 15), face(0.36, 15), face(0.29, 19)], tone('#86b9cf'));
      break;
    case W.Door:
      slab(0, 1, 0, THICK, 0, H, '#cdbd9c');
      timberFrame();
      panel(0.18, 0.82, 0, 34, '#4a3521');
      panel(0.22, 0.78, 0, 32, '#8f5e30');
      panel(0.28, 0.72, 17, 28, '#7a4e26');
      panel(0.28, 0.72, 4, 14, '#7a4e26');
      panel(0.68, 0.73, 15, 17, '#e3c35a');
      break;
    case W.DoorOpen:
      doorway('#4a3521', '#cdbd9c');
      panel(0, 0.07, 0, H, '#5e4630');
      panel(0.93, 1, 0, H, '#5e4630');
      panel(0, 1, H - 4, H, '#5e4630');
      // the leaf, swung into the room
      if (north) box(p, 0.76, THICK, 0.82, THICK + 0.52, 0, 32, '#8f5e30');
      else box(p, THICK, 0.76, THICK + 0.52, 0.82, 0, 32, '#8f5e30');
      break;
    case W.Plank:
      slab(0, 1, 0, THICK, 0, H, '#7b4b32');
      for (let k = 1; k < 8; k++) panel(k / 8 - 0.012, k / 8 + 0.012, 0, H, '#573220');
      panel(0, 1, H - 3, H, '#573220');
      panel(0, 1, 18, 20, '#643b26');
      break;
    case W.Fence:
      for (const a of [0, 0.46, 0.92]) slab(a, a + 0.08, 0, 0.08, 0, 17, '#a5814f');
      slab(0, 1, 0.02, 0.06, 11, 13.5, '#b58f5a');
      slab(0, 1, 0.02, 0.06, 5, 7.5, '#b58f5a');
      break;
    case W.StoneLow: {
      slab(0, 1, 0, 0.18, 0, 15, '#8b8e93');
      for (let row = 0; row < 3; row++) {
        panel(0, 1, row * 5, row * 5 + 1, '#5d6065', 0.18);
        for (let k = 0; k < 4; k++) {
          const a = (k + (row % 2) * 0.5 + r() * 0.2) / 4;
          if (a > 0.04 && a < 0.96) panel(a, a + 0.03, row * 5, row * 5 + 5, '#5d6065', 0.18);
        }
      }
      break;
    }
    case W.Hedge: {
      slab(0, 1, 0, 0.24, 0, 27, '#2e5f2c');
      const leaves: [string, number][] = [['#3d7a39', 0.2], ['#234a22', 0.16], ['#52964a', 0.05]];
      p.fleck([face(0, 27, 0.24), face(1, 27, 0.24), face(1, 0, 0.24), face(0, 0, 0.24)], r, leaves);
      p.fleck(north ? [at(0, 0, 27), at(1, 0, 27), at(1, 0.24, 27), at(0, 0.24, 27)] : [at(0, 0, 27), at(0.24, 0, 27), at(0.24, 1, 27), at(0, 1, 27)], r, leaves);
      break;
    }
    case W.Hull:
      slab(0, 1, 0, THICK, 0, H, HULL);
      panel(0, 1, 29, 32, HULL_DARK);
      panel(0.49, 0.51, 0, 29, HULL_DARK);
      panel(0.08, 0.92, 8, 9.5, GLOW);
      panel(0, 1, H - 2, H, '#7fa3bd');
      break;
    case W.HullDoor:
      slab(0, 1, 0, THICK, 0, H, HULL);
      panel(0, 1, H - 2, H, '#7fa3bd');
      panel(0.16, 0.84, 0, 35, '#1d2a37');
      panel(0.2, 0.8, 0, 33, '#7391a8');
      panel(0.49, 0.51, 0, 33, '#1d2a37');
      panel(0.2, 0.8, 31, 33, GLOW);
      panel(0.3, 0.42, 14, 20, '#ffb23f');
      panel(0.58, 0.7, 14, 20, '#ffb23f');
      break;
    case W.HullDoorOpen:
      doorway(GLOW, HULL);
      panel(0, 1, H - 2, H, '#7fa3bd');
      break;
    case W.Concrete:
      slab(0, 1, 0, THICK, 0, H, '#8a9096');
      panel(0, 1, 0, 3, '#5f656b');
      panel(0, 1, H - 3, H, '#a3a9ae');
      for (let k = 1; k < 4; k++) panel(k / 4 - 0.008, k / 4 + 0.008, 3, H - 3, '#737980');
      panel(0.1, 0.9, 20, 21.5, '#ffb23f');
      break;
  }
  return p.toSprite();
}

/* ---------- operatives ---------- */

export const ACCENTS: readonly string[] = [
  '#ffb23f', '#59d6c0', '#f06fa6', '#b6ff7a', '#8fa8ff', '#ff7a5a', '#ffe066', '#c792ff', '#5ec8ff', '#3fd97f',
  // and four without a hue; the black is a near-black, so that the art's shading still shows in it
  '#f2f1ec', '#b9bdbc', '#6c7071', '#2c2e30',
];

/** Each accent by name, as the colour picker says them. */
export const ACCENT_NAMES: readonly string[] = [
  'Amber', 'Teal', 'Pink', 'Lime', 'Blue', 'Coral', 'Yellow', 'Violet', 'Sky', 'Green', 'White', 'Light grey', 'Dark grey', 'Black',
];

/** A light edge for an accent too dark to see on the panels and maps, as a CSS box-shadow; none for the others. */
export function accentEdge(accent: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(accent.slice(i, i + 2), 16));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! < 120 ? '0 0 0 1px #9aa8a1' : '';
}

/** The accent an operative is drawn in: their own colour, or without one, their place in the squad. */
export const accentOf = (unit: { id: number; color?: number }): number => unit.color ?? unit.id;
/** The figure someone on the roster or on the ground is drawn as. */
export const figureOf = (who: { investigator?: boolean }): Figure => (who.investigator ? 'investigator' : 'operative');

/** One operative: standing or kneeling, facing one of eight ways, in one of three walk frames. */
function operative(accent: string, facing: Dir, kneeling: boolean, frame: number): Sprite {
  const body = new Pix(-16, -30, 16, 26);
  // which way the unit faces on screen: fx across (-1 left, 1 right), fy in depth (1 towards the camera)
  const fx = Math.sign(DX[facing]! - DY[facing]!);
  const fy = Math.sign(DX[facing]! + DY[facing]!);
  const feet = 19;
  const bob = frame === 0 ? 0 : 1;
  const hip = feet - (kneeling ? 6 : 12);
  const shoulder = hip - 12 + bob;
  const SUIT = '#32475c';
  const SUIT_DARK = '#243445';
  const ARMOR = '#6f8aa1';
  const HELMET = '#1f2a36';
  const GUN = '#14181d';

  const rifle = (): void => {
    const hx = fx * 3;
    const hy = shoulder + 6;
    if (fx === 0) {
      if (fy > 0) body.rect(1, hy - 1, 2, 7, GUN);
      else body.rect(2, shoulder - 5, 2, 6, GUN);
      return;
    }
    const ex = hx + fx * 9;
    const ey = hy + fy * 4;
    body.line(hx, hy, ex, ey, GUN);
    body.line(hx, hy + 1, ex, ey + 1, GUN);
    body.px(ex, ey, '#59636e');
  };

  if (fy < 0) rifle();

  // legs
  if (kneeling) {
    body.rect(-5, hip, 10, 6, SUIT_DARK);
    body.rect(-5 + (fx >= 0 ? 6 : 0), feet - 3, 4, 3, '#151a20');
    body.rect(fx >= 0 ? -6 : 3, feet - 2, 4, 2, '#151a20');
  } else {
    const lift = (leg: number): number => (frame === leg ? 2 : 0);
    body.rect(-4, hip, 3, 12 - lift(1), SUIT_DARK);
    body.rect(1, hip, 3, 12 - lift(2), SUIT_DARK);
    body.rect(-4, feet - 3 - lift(1), 3, 3, '#151a20');
    body.rect(1, feet - 3 - lift(2), 3, 3, '#151a20');
  }
  // arms and torso
  body.rect(-7, shoulder + 1, 2, 9, SUIT);
  body.rect(5, shoulder + 1, 2, 9, SUIT);
  body.rect(-5, shoulder, 10, 12, SUIT);
  if (fy < 0) {
    body.rect(-4, shoulder + 1, 8, 8, SUIT_DARK); // pack
    body.rect(-4, shoulder + 1, 8, 1, accent);
  } else {
    const shift = fy === 0 ? fx * 2 : fx;
    body.rect(-3 + shift, shoulder + 2, 6, 7, ARMOR);
    body.rect(-3 + shift, shoulder + 2, 6, 1, shade(ARMOR, 1.25));
    body.rect(-3 + shift, shoulder + 9, 6, 1, '#151a20');
  }
  body.rect(-7, shoulder, 2, 2, accent);
  body.rect(5, shoulder, 2, 2, accent);
  // head
  const head = shoulder - 8;
  body.rect(-4, head, 8, 8, HELMET);
  body.rect(-3, head - 1, 6, 1, HELMET);
  body.rect(-1, head - 1, 2, 1, accent);
  if (fy >= 0) {
    const from = fx > 0 ? (fy === 0 ? 1 : -1) : fx < 0 ? -4 : -3;
    const width = fx === 0 ? 6 : fy === 0 ? 3 : 5;
    // the visor is in the operative's colour, as on the imported art
    body.rect(from, head + 3, width, 2, accent);
    body.px(from, head + 3, shade(accent, 1.4));
  } else {
    body.rect(-2, head + 5, 4, 1, '#31404f');
  }
  if (fy >= 0) rifle();
  body.outline('#0a0d11');

  const p = new Pix(-16, -30, 16, 26);
  p.ellipse(0, feet, 8, 4, '#00000050');
  p.blit(body);
  return p.toSprite();
}

/* ---------- heavy weapon platforms ---------- */

/** A tracked hull, a turret on it turned the way it faces, and on the turret a long cannon or a rocket pod. */
function platformSprite(kind: 'cannon' | 'rockets', facing: Dir, frame: number): Sprite {
  const p = new Pix(-22, -26, 22, 26);
  const fx = DX[facing]! - DY[facing]!;
  const fy = DX[facing]! + DY[facing]!;
  const HULL_GREY = '#56625a';
  p.ellipse(0, 18, 17, 7, '#00000050');
  // tracks, then the hull over them
  box(p, 0.08, 0.12, 0.92, 0.88, 0, 6, '#22272b');
  for (let k = 0; k < 6; k++) {
    const [x, y] = at(0.12 + k * 0.14 + (frame % 2) * 0.05, 0.88, 3);
    p.px(x, y, '#4a5056');
  }
  box(p, 0.14, 0.18, 0.86, 0.82, 6, 13, HULL_GREY, { top: '#6f7c72' });
  const [tx, ty] = at(0.5, 0.5, 13);
  p.ellipse(tx, ty - 2, 8, 4.5, '#3f4a43');
  p.ellipse(tx, ty - 4, 7, 4, '#6a776d');
  const ex = tx + Math.round(fx * 9);
  const ey = ty - 4 + Math.round(fy * 4.5);
  if (kind === 'cannon') {
    p.line(tx, ty - 4, ex + Math.sign(fx) * 4, ey + Math.sign(fy) * 2, '#1d2226');
    p.line(tx, ty - 3, ex + Math.sign(fx) * 4, ey + 1 + Math.sign(fy) * 2, '#2e3539');
  } else {
    p.rect(ex - 3, ey - 3, 6, 5, '#2e3539');
    for (const [dx, dy] of [[-2, -2], [1, -2], [-2, 0], [1, 0]] as const) p.px(ex + dx, ey + dy, '#c8433d');
  }
  p.rect(tx - 1, ty - 7, 2, 2, '#b6ff7a');
  p.outline('#0a0d11');
  return p.toSprite();
}

/* ---------- the people of a town ---------- */

const SHIRTS = ['#c0573f', '#3f78b0', '#d9c27a', '#5f8f4a', '#8a5aa8', '#d0d0c8', '#b0484f', '#4a8a8a'];
const LEGS = ['#2d3a52', '#3d3a34', '#5a4a3a'];
const SKINS = ['#e8c4a0', '#c99a74', '#a8744f', '#7a5234', '#f0d5b8'];
const HAIR = ['#2a1c12', '#5a3a1e', '#a07a3a', '#1a1a1a', '#8a8a86'];

/** Someone who lives there: shirt, trousers and hair in one of a few colours, nothing in their hands. */
function townsperson(variant: number, facing: Dir, frame: number): Sprite {
  const body = new Pix(-16, -30, 16, 26);
  const fx = Math.sign(DX[facing]! - DY[facing]!);
  const fy = Math.sign(DX[facing]! + DY[facing]!);
  const shirt = SHIRTS[variant % SHIRTS.length]!;
  const skin = SKINS[Math.floor(variant / 2) % SKINS.length]!;
  const hair = HAIR[Math.floor(variant / 3) % HAIR.length]!;
  const legs = LEGS[variant % 3]!;
  const feet = 19;
  const hip = feet - 12;
  const shoulder = hip - 11 + (frame === 0 ? 0 : 1);
  const lift = (leg: number): number => (frame === leg ? 2 : 0);
  body.rect(-4, hip, 3, 12 - lift(1), legs);
  body.rect(1, hip, 3, 12 - lift(2), legs);
  body.rect(-4, feet - 2 - lift(1), 3, 2, '#1d1a16');
  body.rect(1, feet - 2 - lift(2), 3, 2, '#1d1a16');
  body.rect(-5, shoulder, 10, 11, shirt);
  body.rect(-5, shoulder, 10, 1, shade(shirt, 1.2));
  body.rect(-7, shoulder + 1, 2, 8, shirt);
  body.rect(5, shoulder + 1, 2, 8, shirt);
  body.rect(-7, shoulder + 9, 2, 2, skin);
  body.rect(5, shoulder + 9, 2, 2, skin);
  const head = shoulder - 7;
  body.rect(-3, head, 6, 7, skin);
  body.rect(-3, head - 1, 6, 2, hair);
  if (fy < 0) body.rect(-3, head, 6, 4, hair);
  else if (fx !== 0) body.rect(fx > 0 ? -3 : 1, head, 2, 3, hair);
  body.outline('#0a0d11');
  const p = new Pix(-16, -30, 16, 26);
  p.ellipse(0, feet, 7, 3, '#00000050');
  p.blit(body);
  return p.toSprite();
}

/* ---------- the wreck's crew ---------- */

const SHELL = '#6b4fa0';
const SHELL_DARK = '#3d2c66';
const SHELL_LIGHT = '#9a7fd0';
const LIMB = '#221a38';
const EYE = '#6ff5dd';

/** Low and wide on four thin legs, with a strip of light where it looks. */
function skitter(facing: Dir, frame: number): Sprite {
  const body = new Pix(-18, -10, 18, 26);
  const fx = Math.sign(DX[facing]! - DY[facing]!);
  const fy = Math.sign(DX[facing]! + DY[facing]!);
  const feet = 20;
  const lift = (leg: number): number => (frame === leg ? 2 : 0);
  if (fy < 0 && fx !== 0) body.line(fx * 6, feet - 12, fx * 13, feet - 15, '#14181d');
  // four legs, each with a knee: the outer pair, then the inner pair
  for (const side of [-1, 1]) {
    const a = lift(side < 0 ? 1 : 2);
    const b = lift(side < 0 ? 2 : 1);
    body.line(side * 5, feet - 8, side * 11, feet - 5 - a, LIMB);
    body.line(side * 11, feet - 5 - a, side * 12, feet - a, LIMB);
    body.line(side * 3, feet - 6, side * 7, feet - 3 - b, LIMB);
    body.line(side * 7, feet - 3 - b, side * 7, feet + 1 - b, LIMB);
  }
  body.ellipse(0, feet - 9, 9.5, 6, SHELL_DARK);
  body.ellipse(0, feet - 10.5, 8.5, 4.8, SHELL);
  body.ellipse(-2.5, feet - 12.5, 4, 1.8, SHELL_LIGHT);
  body.line(-6, feet - 8, 6, feet - 8, SHELL_DARK);
  if (fy >= 0) {
    const from = fx > 0 ? 2 : fx < 0 ? -8 : -3;
    body.rect(from, feet - 8, 6, 2, EYE);
    body.px(from + (fx < 0 ? 0 : 5), feet - 8, '#eafffb');
    if (fx !== 0) body.line(fx * 7, feet - 6, fx * 14, feet - 6 + fy * 3, '#14181d');
    else body.rect(-1, feet - 5, 2, 4, '#14181d');
  } else {
    body.rect(-2, feet - 15, 4, 1, '#3aa896');
    if (fx === 0) body.rect(-1, feet - 17, 2, 3, '#14181d');
  }
  body.outline('#0a0d11');
  const p = new Pix(-18, -10, 18, 26);
  p.ellipse(0, feet, 11, 5, '#00000050');
  p.blit(body);
  return p.toSprite();
}

/** A sac of something lighter than air, a dark body slung under it with a ring of light, and tendrils that
 *  hang down and sway. It floats a little off the ground even when it stands. */
function drifterSprite(facing: Dir, frame: number): Sprite {
  const body = new Pix(-18, -40, 18, 26);
  const fx = Math.sign(DX[facing]! - DY[facing]!);
  const fy = Math.sign(DX[facing]! + DY[facing]!);
  const bob = frame === 1 ? -1 : frame === 2 ? 1 : 0;
  const top = -26 + bob;
  // tendrils first, behind the body
  for (let k = -2; k <= 2; k++) {
    const sway = Math.round(Math.sin(k * 1.7 + frame) * 2);
    body.line(k * 3, top + 22, k * 3 + sway, top + 34 - Math.abs(k), '#3c2f5e');
  }
  body.ellipse(0, top + 8, 11, 9, '#a9b4e8');
  body.ellipse(-3, top + 4, 5, 3.5, '#d8def8');
  body.ellipse(0, top + 18, 8, 4, '#2b2348');
  body.rect(-7, top + 17, 14, 1, fy >= 0 ? '#6ff5dd' : '#3aa896');
  if (fy >= 0) body.rect(fx > 0 ? 1 : fx < 0 ? -5 : -2, top + 15, 4, 2, '#eafffb');
  // the needler it holds out
  if (fx !== 0) body.line(fx * 5, top + 20, fx * 13, top + 21 + fy * 2, '#14181d');
  body.outline('#0a0d11');
  const p = new Pix(-18, -40, 18, 26);
  p.ellipse(0, 19, 8, 3, '#00000038');
  p.blit(body);
  return p.toSprite();
}

/** Tall and narrow under a hooded shell, with no legs to be seen and a lance in its long arm. */
function warder(facing: Dir, frame: number): Sprite {
  const body = new Pix(-18, -34, 18, 26);
  const fx = Math.sign(DX[facing]! - DY[facing]!);
  const fy = Math.sign(DX[facing]! + DY[facing]!);
  const feet = 19 - (frame === 1 ? 1 : 0);
  const ROBE = '#4a3570';
  const ROBE_DARK = '#2c1f47';
  const lance = (): void => {
    const hx = fx * 5;
    const hy = feet - 26;
    if (fx === 0) {
      if (fy > 0) body.rect(3, hy - 2, 2, 12, '#14181d');
      else body.rect(4, hy - 12, 2, 12, '#14181d');
      body.rect(fy > 0 ? 3 : 4, fy > 0 ? hy + 9 : hy - 13, 2, 2, EYE);
      return;
    }
    const ex = hx + fx * 12;
    const ey = hy + fy * 6;
    body.line(hx, hy, ex, ey, '#14181d');
    body.line(hx, hy + 1, ex, ey + 1, '#14181d');
    body.rect(ex - (fx < 0 ? 1 : 0), ey, 2, 2, EYE);
  };
  if (fy < 0) lance();
  // the skirt, the trunk, the shoulders, the helm
  body.poly([[-7, feet], [7, feet], [5, feet - 18], [-5, feet - 18]], ROBE_DARK);
  body.poly([[-7, feet], [-1, feet], [-1, feet - 18], [-5, feet - 18]], ROBE);
  body.poly([[-6, feet - 18], [6, feet - 18], [7, feet - 31], [-7, feet - 31]], ROBE);
  body.poly([[1, feet - 18], [6, feet - 18], [7, feet - 31], [1, feet - 31]], ROBE_DARK);
  body.poly([[-9, feet - 29], [9, feet - 29], [5, feet - 37], [-5, feet - 37]], SHELL);
  body.poly([[-9, feet - 29], [-2, feet - 29], [-2, feet - 37], [-5, feet - 37]], SHELL_LIGHT);
  body.rect(-3, feet - 45, 6, 9, SHELL_DARK);
  body.rect(-2, feet - 46, 4, 1, SHELL_DARK);
  body.rect(-3, feet - 45, 2, 9, SHELL);
  if (fy >= 0) {
    const ex = fx === 0 ? 0 : fx * (fy === 0 ? 2 : 1);
    body.rect(ex - 1 + (fx < 0 ? 0 : 0), feet - 43, 2, 5, EYE);
    body.px(ex - 1, feet - 43, '#eafffb');
    body.rect(-2 + fx * 2, feet - 27, 4, 4, '#1b3d3a');
    body.rect(-1 + fx * 2, feet - 26, 2, 2, EYE);
  } else {
    body.rect(-1, feet - 34, 2, 12, SHELL_DARK);
  }
  if (fy >= 0) lance();
  body.outline('#0a0d11');
  const p = new Pix(-18, -34, 18, 26);
  p.ellipse(0, feet, 9, 4.5, '#00000050');
  p.blit(body);
  return p.toSprite();
}

/** What is left on the ground when a unit falls. */
function corpse(kind: UnitKind): Sprite {
  const p = new Pix(-20, 4, 20, 30);
  if (kind === 'operative') {
    p.ellipse(0, 19, 15, 6, '#2a0d0d70');
    p.rect(-13, 17, 9, 3, '#243445');
    p.rect(-15, 17, 3, 3, '#151a20');
    p.rect(-4, 15, 11, 6, '#32475c');
    p.rect(-1, 16, 6, 4, '#6f8aa1');
    p.rect(7, 15, 6, 5, '#1f2a36');
    p.rect(1, 21, 8, 2, '#243445');
    p.line(-2, 12, 9, 13, '#14181d');
  } else if (kind === 'platform') {
    p.ellipse(0, 19, 17, 6, '#00000070');
    p.poly([[-15, 22], [-12, 14], [12, 13], [15, 21]], '#3a403c');
    p.poly([[-10, 15], [9, 14], [8, 18], [-11, 19]], '#56625a');
    p.line(-6, 12, 10, 9, '#1d2226');
    p.rect(-3, 16, 3, 2, '#2a2420');
  } else if (kind === 'drifter') {
    p.ellipse(0, 19, 14, 5, '#1a0f2a70');
    p.ellipse(-2, 18, 11, 4, '#8a93c4');
    p.ellipse(4, 19, 5, 3, '#2b2348');
    for (let k = 0; k < 4; k++) p.line(6 + k * 2, 19, 11 + k * 2, 22, '#3c2f5e');
  } else if (kind === 'civilian') {
    p.ellipse(0, 19, 14, 5, '#2a0d0d70');
    p.rect(-12, 17, 8, 3, '#3d3a34');
    p.rect(-4, 15, 10, 6, '#c0573f');
    p.rect(6, 15, 5, 5, '#c99a74');
    p.rect(6, 15, 5, 2, '#2a1c12');
  } else if (kind === 'skitter') {
    p.ellipse(0, 19, 13, 5, '#1a0f2a70');
    for (const side of [-1, 1]) {
      p.line(side * 4, 18, side * 13, 15, LIMB);
      p.line(side * 3, 20, side * 11, 23, LIMB);
    }
    p.ellipse(0, 18, 9, 4, SHELL_DARK);
    p.ellipse(-1, 17, 6, 2.5, SHELL);
    p.rect(-3, 19, 6, 1, '#27564f');
  } else {
    p.ellipse(0, 19, 16, 6, '#1a0f2a70');
    p.poly([[-15, 21], [-13, 15], [4, 14], [6, 22]], '#2c1f47');
    p.poly([[-13, 15], [4, 14], [4, 18], [-14, 19]], '#4a3570');
    p.poly([[4, 13], [11, 14], [11, 21], [5, 22]], SHELL);
    p.rect(11, 15, 6, 5, SHELL_DARK);
    p.line(-10, 11, 8, 10, '#14181d');
  }
  p.outline('#0a0d11');
  return p.toSprite();
}

/* ---------- what lies on the ground, smoke and fire ---------- */

/** The few shapes things lying on the ground are drawn as, in code. */
export type ItemIcon = 'gun' | 'heavy' | 'ammo' | 'grenade' | 'charge' | 'kit' | 'pile';

/** The shape a kind of thing lying on the ground is drawn as, in code. */
export function iconOf(kind: ItemKind): ItemIcon {
  const def = GEAR[kind];
  if (kind === 'heavyGun' || kind === 'launcher') return 'heavy';
  if (def.gun) return 'gun';
  if (def.ammo) return 'ammo';
  if (kind === 'charge') return 'charge';
  if (def.explosive) return 'grenade';
  return 'kit';
}

function lying(icon: ItemIcon): Sprite {
  const p = new Pix(-14, 6, 14, 28);
  p.ellipse(0, 19, 7, 3, '#00000040');
  switch (icon) {
    case 'gun':
      p.line(-7, 19, 6, 14, '#14181d');
      p.line(-7, 20, 6, 15, '#2a3038');
      p.rect(-2, 18, 2, 3, '#14181d');
      p.px(6, 14, '#59636e');
      break;
    case 'heavy':
      p.line(-9, 20, 8, 13, '#14181d');
      p.line(-9, 21, 8, 14, '#2a3038');
      p.line(-9, 22, 8, 15, '#14181d');
      p.rect(-3, 18, 4, 4, '#3b4450');
      break;
    case 'ammo':
      p.rect(-3, 15, 6, 4, '#6b5a2e');
      p.rect(-3, 15, 6, 1, '#a08a4a');
      p.rect(-1, 16, 2, 2, '#d8c27a');
      break;
    case 'grenade':
      p.disc(0, 17, 2.6, '#2f4a32');
      p.px(-1, 16, '#5e8a5f');
      p.rect(1, 13, 1, 2, '#a5acb3');
      break;
    case 'charge':
      p.rect(-5, 14, 10, 5, '#7a3a22');
      p.rect(-5, 14, 10, 1, '#a8573a');
      p.line(4, 14, 7, 11, '#d6d0c2');
      p.px(-2, 16, '#ffcf6b');
      break;
    case 'kit':
      p.rect(-4, 14, 8, 5, '#d8d8d0');
      p.rect(-1, 15, 2, 3, '#d9493a');
      p.rect(-2, 16, 4, 1, '#d9493a');
      break;
    case 'pile':
      p.rect(-6, 16, 5, 3, '#6b5a2e');
      p.line(-2, 19, 8, 14, '#14181d');
      p.disc(4, 19, 2, '#2f4a32');
      break;
  }
  p.outline('#0a0d11');
  return p.toSprite();
}

/** A fire in a cell: tongues of flame, in two frames that alternate. */
function flames(frame: number): Sprite {
  const p = new Pix(-18, -14, 18, 30);
  const r = rand(300 + frame);
  for (let n = 0; n < 6; n++) {
    const x = -12 + n * 4.5 + r() * 3;
    const y = 18 + (n % 2) * 4;
    const h = 10 + r() * 12 + (frame === n % 2 ? 4 : 0);
    p.poly([[x - 3.5, y], [x + 3.5, y], [x + 0.5 + (r() - 0.5) * 3, y - h]], '#e2541f');
    p.poly([[x - 2, y], [x + 2, y], [x + 0.3, y - h * 0.65]], '#ff9a2e');
    p.poly([[x - 1, y], [x + 1, y], [x, y - h * 0.35]], '#ffe29a');
  }
  return p.toSprite();
}

/** A puff of smoke, drawn see-through over the cell: the thicker the smoke, the less see-through. */
function puff(seed: number): Sprite {
  const p = new Pix(-30, -22, 30, 34);
  const r = rand(seed);
  for (let n = 0; n < 9; n++) {
    const x = -16 + r() * 32;
    const y = -4 + r() * 26;
    const rx = 8 + r() * 9;
    p.ellipse(x, y, rx, rx * 0.7, n % 3 === 0 ? '#8d9296' : n % 3 === 1 ? '#a9adb0' : '#c3c6c8');
  }
  return p.toSprite();
}

/* ---------- markers drawn over the floor ---------- */

/** A marker over the floor diamond, painted pixel by pixel at `res` of its pixels to one of the game's. */
function overlay(paint: (u: number, v: number) => string | null, res = 1): Sprite {
  const p = new Pix(-HALF_W * res, 0, HALF_W * res, 2 * HALF_H * res);
  p.each(DIAMOND.map(([x, y]) => [x * res, y * res] as Pt), (x, y) => {
    // the middle of the pixel, in the game's pixels (uvOf adds the half back)
    const [u, v] = uvOf((x + 0.5) / res - 0.5, (y + 0.5) / res - 0.5);
    const color = paint(u, v);
    if (color) p.px(x, y, color);
  });
  return finer(p.toSprite(), res);
}

/** A sprite painted at `res` of its pixels to one of the game's, placed in the game's pixels. */
function finer(sprite: Sprite, res: number): Sprite {
  return res === 1 ? sprite : { ...sprite, ox: sprite.ox / res, oy: sprite.oy / res, res };
}

/** An outline about as thick as one of the game's pixels at a resolution, or a little thinner: sharper than that. */
function outlineAt(p: Pix, color: string, res: number): void {
  for (let n = 0; n < Math.max(1, Math.round(res / 2)); n++) p.outline(color);
}

const edgeDist = (u: number, v: number): number => Math.min(u, v, 1 - u, 1 - v);
const centreDist = (u: number, v: number): number => Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5));

function brackets(inset: number, color: string, res = 1): Sprite {
  return overlay((u, v) => {
    const d = edgeDist(u, v);
    const corner = Math.min(u, 1 - u) < 0.34 && Math.min(v, 1 - v) < 0.34;
    return corner && d >= inset && d < inset + 0.09 ? color : null;
  }, res);
}

function facingMark(d: Dir, res = 1): Sprite {
  const p = new Pix(-HALF_W * res, 0, HALF_W * res, 2 * HALF_H * res);
  // the direction on screen, flattened like the floor
  const sx = (DX[d]! - DY[d]!) * HALF_W;
  const sy = (DX[d]! + DY[d]!) * HALF_H;
  const len = Math.hypot(sx, sy * 2);
  const ux = sx / len;
  const uy = sy / len;
  // a diagonal points at a corner of the diamond, a straight direction at the nearer middle of an edge
  const far = d % 2 === 1 ? 28 : 21;
  const tip: Pt = [ux * far, HALF_H + uy * far];
  const base: Pt = [ux * (far - 9), HALF_H + uy * (far - 9)];
  const side: Pt = [-uy * 2 * 7, ux * 0.5 * 7];
  const points: Pt[] = [tip, [base[0] + side[0], base[1] + side[1]], [base[0] - side[0], base[1] - side[1]]];
  p.poly(points.map(([x, y]) => [x * res, y * res] as Pt), '#ffe066');
  outlineAt(p, '#1a1400', res);
  return finer(p.toSprite(), res);
}

function arrow(res = 1): Sprite {
  const p = new Pix(-6 * res, -8 * res, 7 * res, 4 * res);
  p.poly(([[-4, -6], [5, -6], [0.5, 1]] as Pt[]).map(([x, y]) => [x * res, y * res] as Pt), '#ffe066');
  outlineAt(p, '#1a1400', res);
  return finer(p.toSprite(), res);
}

function glowCanvas(inner: string, outer: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createRadialGradient(48, 48, 2, 48, 48, 48);
  gradient.addColorStop(0, inner);
  gradient.addColorStop(0.35, outer);
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 96, 96);
  return canvas;
}

/* ---------- the atlas ---------- */

/** A line along one edge of the floor diamond: index 0 north, 1 east, 2 south, 3 west. */
function edgeMarks(color: string, width: number, res = 1): Sprite[] {
  return [
    overlay((_, v) => (v < width ? color : null), res),
    overlay((u) => (u > 1 - width ? color : null), res),
    overlay((_, v) => (v > 1 - width ? color : null), res),
    overlay((u) => (u < width ? color : null), res),
  ];
}

export interface Atlas {
  /** Indexed by floor id, then by variant. */
  floors: Sprite[][];
  /** Indexed by wall id. */
  walls: ({ N: Sprite; W: Sprite } | undefined)[];
  /** Indexed by object id, then by variant. */
  objects: Sprite[][];
  /** One of the unit's own, in their colour: an operative, or (`figure`) an investigator, whose suit has no colour to
   *  paint over. Where the art has no investigator, they are drawn as an operative. */
  unit(colorIndex: number, facing: Dir, kneeling: boolean, frame: number, figure?: Figure): Sprite;
  /** An operative's portrait in their colour, facing the viewer, as the art draws it: the head and the top of the
   *  shoulders, or the whole figure; or an investigator's. Null where there is no art: the Squad tab and the battle's
   *  panel then blow up the unit's own sprite. */
  portrait(colorIndex: number, part: 'head' | 'body', figure?: Figure): HTMLCanvasElement | null;
  /** One of the wreck's crew, walking (frames 1 and 2) or standing still (frame 0). */
  hostile(kind: UnitKind, facing: Dir, frame: number): Sprite;
  /** Someone who lives in the town: the variant picks their colours, and what kind of townsperson they are, unless `type`
   *  says. */
  civilian(variant: number, facing: Dir, frame: number, type?: CivilianType): Sprite;
  /** A heavy weapon platform, with its cannon or its rockets. */
  platform(kind: 'cannon' | 'rockets', facing: Dir, frame: number): Sprite;
  /** What lies on the ground when a unit falls: one or more poses, picked by the unit. */
  corpses: Record<UnitKind, Sprite[]>;
  /** The poses of one who has fallen: their kind's, or, where the art has them, a townsperson's of their own kind and in
   *  their own clothes, an investigator's in a suit. */
  fallen(unit: Unit): Sprite[];
  /** A dark line for the far edges of raised ground, so that a bank stands out from the grass behind it. */
  ledge: Sprite[];
  /** The markers drawn over the site, at `res` of their pixels to one of the game's: the renderer asks for them at
   *  its zoom, so that they are as fine as the screen (each set is made once, then kept). */
  overlays(res: number): Overlays;
  glow: HTMLCanvasElement;
  /** Things lying on the ground, by the shape the code draws them as; `pile` for several in one place. */
  items: Record<ItemIcon, Sprite>;
  /** One thing lying on the ground on its own, by its kind. */
  lying(kind: ItemKind): Sprite;
  /** The operatives' bodies, as the art draws them, have empty hands: what they hold is drawn over them (held.ts). The
   *  code's own drawing has a rifle in the hands, and has no need of it. */
  bareHands: boolean;
  /** An operative with the arm of one hand raised in a firing grip, holding nothing: the right hand's, or the left's
   *  (the same picture turned about). Null where the art has none. */
  ready(colorIndex: number, facing: Dir, kneeling: boolean, frame: number, hand: 0 | 1, figure?: Figure): Sprite | null;
  flames: [Sprite, Sprite];
  smoke: Sprite[];
}

/** The markers drawn over the site: where the pointer is, where a unit can go and the way there, who is selected. */
export interface Overlays {
  /** Brackets round the tile being aimed at. */
  target: [Sprite, Sprite];
  reach: Sprite;
  /** The outline of the reachable area, one sprite per edge of a cell. */
  reachEdge: Sprite[];
  pathYes: Sprite;
  pathNo: Sprite;
  goalYes: Sprite;
  goalNo: Sprite;
  cursor: [Sprite, Sprite];
  cursorNo: Sprite;
  ring: [Sprite, Sprite];
  facing: Sprite[];
  arrow: Sprite;
  /** Where the motion sensor picked something up. */
  blip: [Sprite, Sprite];
}

function overlaysAt(res: number): Overlays {
  const rim = (color: string, fill: string | null) => (u: number, v: number): string | null =>
    edgeDist(u, v) < 0.07 ? color : fill;
  const dot = (color: string) => (u: number, v: number): string | null => {
    const d = centreDist(u, v);
    return d < 0.1 ? color : d < 0.15 ? '#00000090' : null;
  };
  const ringAt = (r: number) => (u: number, v: number): string | null => {
    const d = centreDist(u, v);
    return d >= r && d < r + 0.07 ? '#ffe066' : null;
  };
  return {
    target: [brackets(0, '#ff6b5a', res), brackets(0.06, '#ff6b5a', res)],
    reach: overlay(() => '#7fe9ff1a', res),
    reachEdge: edgeMarks('#7fe9ffb0', 0.07, res),
    pathYes: overlay(dot('#b6ff7a'), res),
    pathNo: overlay(dot('#ff6b5a'), res),
    goalYes: overlay(rim('#b6ff7a', '#b6ff7a40'), res),
    goalNo: overlay(rim('#ff6b5a', '#ff6b5a40'), res),
    cursor: [brackets(0, '#ffe066', res), brackets(0.06, '#ffe066', res)],
    cursorNo: brackets(0, '#ff6b5a', res),
    ring: [overlay(ringAt(0.36), res), overlay(ringAt(0.41), res)],
    facing: [0, 1, 2, 3, 4, 5, 6, 7].map((d) => facingMark(d as Dir, res)),
    arrow: arrow(res),
    blip: [overlay((u, v) => {
      const d = centreDist(u, v);
      return d >= 0.3 && d < 0.38 ? '#ff6b5a' : d < 0.08 ? '#ff6b5a' : null;
    }, res), overlay((u, v) => {
      const d = centreDist(u, v);
      return d >= 0.4 && d < 0.46 ? '#ff6b5a90' : d < 0.08 ? '#ff6b5a' : null;
    }, res)],
  };
}

export function buildAtlas(): Atlas {
  const floors: Sprite[][] = [];
  floors[F.Grass] = [grass(1), grass(2), grass(3)];
  floors[F.Meadow] = [meadow(4), meadow(5), meadow(6)];
  floors[F.Crop] = [crop(7), crop(8)];
  floors[F.Dirt] = [dirt(9), dirt(10)];
  floors[F.Wood] = [boards()];
  floors[F.Stone] = [flagstones()];
  floors[F.Hull] = [deck(15, false), deck(16, true)];
  floors[F.Roof] = [shingles()];
  floors[F.HullRoof] = [hullTop(17, false), hullTop(18, false), hullTop(19, true)];
  floors[F.Scorch] = [scorch(20), scorch(21), scorch(22)];
  floors[F.Pad] = [mat()];
  floors[F.Sand] = [sand(26), sand(27), sand(28)];
  floors[F.Snow] = [snow(29), snow(30), snow(31)];
  floors[F.Leaves] = [leaves(32), leaves(33), leaves(34)];
  floors[F.Scree] = [scree(35), scree(36), scree(37)];
  floors[F.Paving] = [paving()];
  floors[F.Road] = [road(38), road(39)];
  floors[F.Concrete] = [concrete()];
  floors[F.Lift] = [liftPlate()];

  const walls: Atlas['walls'] = [];
  for (const id of Object.values(W)) {
    if (id !== W.None) walls[id] = { N: wall('N', id), W: wall('W', id) };
  }

  const objects: Sprite[][] = [];
  objects[O.Tree] = [tree(51), tree(52), tree(53)];
  objects[O.Pine] = [pine(54), pine(55)];
  objects[O.Bush] = [bush(56), bush(57), bush(58)];
  objects[O.Rock] = [rock(59), rock(60)];
  objects[O.Crate] = [crate()];
  objects[O.Barrel] = [barrel()];
  objects[O.Hay] = [hay()];
  objects[O.Rubble] = [rubble(61), rubble(62)];
  objects[O.Table] = [table()];
  objects[O.Shelf] = [cupboard()];
  objects[O.Console] = [consoleDesk()];
  objects[O.Core] = [core()];
  objects[O.Debris] = [debris(63), debris(64)];
  objects[O.StairsN] = [stairs('N')];
  objects[O.StairsW] = [stairs('W')];
  objects[O.RampN] = [ramp('N')];
  objects[O.RampW] = [ramp('W')];
  objects[O.Earth] = [earth(65), earth(66)];
  objects[O.Beacon] = [beacon()];
  objects[O.Cactus] = [cactus(71), cactus(72), cactus(73)];
  objects[O.Palm] = [palm(74), palm(75), palm(76)];
  objects[O.Lamp] = [lamp()];
  objects[O.Car] = CAR_COLOURS.map((_, n) => car(n));
  objects[O.Bed] = [bed()];
  objects[O.Machine] = [machine()];
  objects[O.LiftPad] = [liftPad()];

  // Operatives are drawn the first time each pose is needed, then kept.
  const units = new Map<number, Sprite>();
  const unit = (colorIndex: number, facing: Dir, kneeling: boolean, frame: number): Sprite => {
    const color = colorIndex % ACCENTS.length;
    const key = ((color * 8 + facing) * 2 + (kneeling ? 1 : 0)) * 3 + frame;
    let sprite = units.get(key);
    if (!sprite) {
      sprite = operative(ACCENTS[color]!, facing, kneeling, kneeling ? 0 : frame);
      units.set(key, sprite);
    }
    return sprite;
  };

  const crew = new Map<number, Sprite>();
  const hostile = (kind: UnitKind, facing: Dir, frame: number): Sprite => {
    const key = ((kind === 'warder' ? 1 : kind === 'drifter' ? 2 : 0) * 8 + facing) * 3 + frame;
    let sprite = crew.get(key);
    if (!sprite) {
      sprite = kind === 'warder' ? warder(facing, frame) : kind === 'drifter' ? drifterSprite(facing, frame) : skitter(facing, frame);
      crew.set(key, sprite);
    }
    return sprite;
  };

  const people = new Map<number, Sprite>();
  const machines = new Map<number, Sprite>();
  const civilian = (variant: number, facing: Dir, frame: number): Sprite => {
    const key = ((variant % 40) * 8 + facing) * 3 + frame;
    let sprite = people.get(key);
    if (!sprite) {
      sprite = townsperson(variant % 40, facing, frame);
      people.set(key, sprite);
    }
    return sprite;
  };

  const overlays = new Map<number, Overlays>();

  const items: Record<ItemIcon, Sprite> = {
    gun: lying('gun'), heavy: lying('heavy'), ammo: lying('ammo'), grenade: lying('grenade'),
    charge: lying('charge'), kit: lying('kit'), pile: lying('pile'),
  };
  return withArt({
    floors,
    walls,
    objects,
    unit,
    portrait: () => null,
    hostile,
    civilian,
    corpses: { operative: [corpse('operative')], skitter: [corpse('skitter')], warder: [corpse('warder')], drifter: [corpse('drifter')], civilian: [corpse('civilian')], platform: [corpse('platform')] },
    fallen(unit: Unit): Sprite[] {
      return this.corpses[unit.kind];
    },
    platform: (kind: 'cannon' | 'rockets', facing: Dir, frame: number): Sprite => {
      const key = (kind === 'cannon' ? 0 : 1) * 24 + facing * 3 + frame;
      let sprite = machines.get(key);
      if (!sprite) {
        sprite = platformSprite(kind, facing, frame);
        machines.set(key, sprite);
      }
      return sprite;
    },
    ledge: edgeMarks('#0c1a1070', 0.09),
    overlays: (res: number): Overlays => {
      let set = overlays.get(res);
      if (!set) {
        set = overlaysAt(res);
        overlays.set(res, set);
      }
      return set;
    },
    glow: glowCanvas('rgba(255,236,170,0.95)', 'rgba(255,160,50,0.35)'),
    items,
    lying: (kind: ItemKind): Sprite => items[iconOf(kind)],
    bareHands: false,
    ready: () => null,
    flames: [flames(0), flames(1)],
    smoke: [puff(401), puff(402), puff(403)],
  }, { accents: ACCENTS, shirts: SHIRTS, legs: LEGS });
}
