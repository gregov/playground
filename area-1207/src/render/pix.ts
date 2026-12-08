/* A tiny pixel painter. Every sprite in the game is drawn with it at start-up: shapes are filled
 * pixel by pixel with no smoothing, so they stay crisp at any whole-number zoom. */

type RGBA = readonly [number, number, number, number];
export type Pt = readonly [number, number];

const parsed = new Map<string, RGBA>();

/** '#rrggbb' or '#rrggbbaa'. */
function rgba(hex: string): RGBA {
  let color = parsed.get(hex);
  if (!color) {
    const n = (i: number): number => parseInt(hex.slice(i, i + 2), 16);
    color = [n(1), n(3), n(5), hex.length >= 9 ? n(7) : 255];
    parsed.set(hex, color);
  }
  return color;
}

const toHex = (v: number): string => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');

/** Darker below 1, lighter above: 0.8 keeps 80% of each channel, 1.2 goes 20% of the way to white. */
export function shade(hex: string, factor: number): string {
  const [r, g, b] = rgba(hex);
  if (factor <= 1) return `#${toHex(r * factor)}${toHex(g * factor)}${toHex(b * factor)}`;
  const t = factor - 1;
  return `#${toHex(r + (255 - r) * t)}${toHex(g + (255 - g) * t)}${toHex(b + (255 - b) * t)}`;
}

/** A drawn image and where it goes: the canvas is placed at (ox, oy) from the cell's origin.
 *  `dim` is the same picture as it looks in a place the squad remembers but no longer sees. */
export interface Sprite {
  lit: HTMLCanvasElement;
  dim: HTMLCanvasElement;
  ox: number;
  oy: number;
  /** How many of its pixels go to one of the game's, each way: 1 if not given. A marker can be finer than the art. */
  res?: number;
}

export class Pix {
  readonly w: number;
  readonly h: number;
  readonly data: Uint8ClampedArray<ArrayBuffer>;
  private readonly x0: number;
  private readonly y0: number;

  /** The rectangle to draw in, in the same coordinates the drawing calls use. */
  constructor(x0: number, y0: number, x1: number, y1: number) {
    this.x0 = x0;
    this.y0 = y0;
    this.w = x1 - x0;
    this.h = y1 - y0;
    this.data = new Uint8ClampedArray(this.w * this.h * 4);
  }

  px(x: number, y: number, color: string): void {
    const cx = Math.floor(x) - this.x0;
    const cy = Math.floor(y) - this.y0;
    if (cx < 0 || cy < 0 || cx >= this.w || cy >= this.h) return;
    const [r, g, b, a] = rgba(color);
    const d = this.data;
    const i = (cy * this.w + cx) * 4;
    if (a === 255 || d[i + 3] === 0) {
      d[i] = r;
      d[i + 1] = g;
      d[i + 2] = b;
      d[i + 3] = a;
      return;
    }
    // "over" blending onto what is already there
    const sa = a / 255;
    const da = d[i + 3]! / 255;
    const oa = sa + da * (1 - sa);
    d[i] = (r * sa + d[i]! * da * (1 - sa)) / oa;
    d[i + 1] = (g * sa + d[i + 1]! * da * (1 - sa)) / oa;
    d[i + 2] = (b * sa + d[i + 2]! * da * (1 - sa)) / oa;
    d[i + 3] = oa * 255;
  }

  opaque(x: number, y: number): boolean {
    const cx = Math.floor(x) - this.x0;
    const cy = Math.floor(y) - this.y0;
    return cx >= 0 && cy >= 0 && cx < this.w && cy < this.h && this.data[(cy * this.w + cx) * 4 + 3]! > 0;
  }

  rect(x: number, y: number, w: number, h: number, color: string): void {
    for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) this.px(x + xx, y + yy, color);
  }

  /** Calls fn for every pixel whose centre lies inside the polygon. */
  each(points: readonly Pt[], fn: (x: number, y: number) => void): void {
    let lo = Infinity;
    let hi = -Infinity;
    for (const [, y] of points) {
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
    }
    const n = points.length;
    for (let y = Math.max(Math.ceil(lo - 0.5), this.y0); y <= Math.min(Math.ceil(hi - 0.5) - 1, this.y0 + this.h - 1); y++) {
      const cy = y + 0.5;
      const crossings: number[] = [];
      for (let i = 0; i < n; i++) {
        const [ax, ay] = points[i]!;
        const [bx, by] = points[(i + 1) % n]!;
        if ((ay <= cy && by > cy) || (by <= cy && ay > cy)) crossings.push(ax + ((cy - ay) / (by - ay)) * (bx - ax));
      }
      crossings.sort((a, b) => a - b);
      for (let k = 0; k + 1 < crossings.length; k += 2) {
        const from = Math.ceil(crossings[k]! - 0.5);
        const to = Math.ceil(crossings[k + 1]! - 0.5) - 1;
        for (let x = from; x <= to; x++) fn(x, y);
      }
    }
  }

  poly(points: readonly Pt[], color: string): void {
    this.each(points, (x, y) => this.px(x, y, color));
  }

  /** Scatters colours over a polygon: each entry is a colour and the share of pixels it takes. */
  fleck(points: readonly Pt[], rand: () => number, flecks: readonly (readonly [string, number])[]): void {
    this.each(points, (x, y) => {
      let roll = rand();
      for (const [color, share] of flecks) {
        if (roll < share) {
          this.px(x, y, color);
          return;
        }
        roll -= share;
      }
    });
  }

  line(x0: number, y0: number, x1: number, y1: number, color: string): void {
    let x = Math.floor(x0);
    let y = Math.floor(y0);
    const ex = Math.floor(x1);
    const ey = Math.floor(y1);
    const dx = Math.abs(ex - x);
    const dy = -Math.abs(ey - y);
    const sx = x < ex ? 1 : -1;
    const sy = y < ey ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      this.px(x, y, color);
      if (x === ex && y === ey) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        x += sx;
      }
      if (e2 <= dx) {
        err += dx;
        y += sy;
      }
    }
  }

  ellipse(cx: number, cy: number, rx: number, ry: number, color: string): void {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        if (dx * dx + dy * dy <= 1) this.px(x, y, color);
      }
    }
  }

  disc(cx: number, cy: number, r: number, color: string): void {
    this.ellipse(cx, cy, r, r, color);
  }

  /** Draws a one-pixel border round everything painted so far. */
  outline(color: string): void {
    const edge: [number, number][] = [];
    for (let y = this.y0; y < this.y0 + this.h; y++) {
      for (let x = this.x0; x < this.x0 + this.w; x++) {
        if (this.opaque(x, y)) continue;
        if (this.opaque(x - 1, y) || this.opaque(x + 1, y) || this.opaque(x, y - 1) || this.opaque(x, y + 1)) edge.push([x, y]);
      }
    }
    for (const [x, y] of edge) this.px(x, y, color);
  }

  /** Paints another drawing on top of this one. Both use the same coordinates. */
  blit(other: Pix): void {
    for (let y = 0; y < other.h; y++) {
      for (let x = 0; x < other.w; x++) {
        const i = (y * other.w + x) * 4;
        const a = other.data[i + 3]!;
        if (a === 0) continue;
        const hex = `#${toHex(other.data[i]!)}${toHex(other.data[i + 1]!)}${toHex(other.data[i + 2]!)}${toHex(a)}`;
        this.px(x + other.x0, y + other.y0, hex);
      }
    }
  }

  private canvas(data: Uint8ClampedArray<ArrayBuffer>): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = this.w;
    canvas.height = this.h;
    canvas.getContext('2d')!.putImageData(new ImageData(data, this.w, this.h), 0, 0);
    return canvas;
  }

  toSprite(): Sprite {
    return { lit: this.canvas(this.data), dim: this.canvas(dimmed(this.data)), ox: this.x0, oy: this.y0 };
  }
}

/** The remembered version of a picture: most of the colour drained, darkened, and pushed towards blue. */
function dimmed(data: Uint8ClampedArray): Uint8ClampedArray<ArrayBuffer> {
  const dim = new Uint8ClampedArray(data.length);
  for (let i = 0; i < dim.length; i += 4) {
    const a = data[i + 3]!;
    if (a === 0) continue;
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;
    const grey = 0.3 * r + 0.59 * g + 0.11 * b;
    dim[i] = (r * 0.4 + grey * 0.6) * 0.34 + 4;
    dim[i + 1] = (g * 0.4 + grey * 0.6) * 0.37 + 8;
    dim[i + 2] = (b * 0.4 + grey * 0.6) * 0.44 + 14;
    dim[i + 3] = a;
  }
  return dim;
}

function canvasOf(data: Uint8ClampedArray<ArrayBuffer>, w: number, h: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d')!.putImageData(new ImageData(data, w, h), 0, 0);
  return canvas;
}

/** A sprite from pixels that were not painted here (the imported art, see art.ts), with its remembered version. */
export function spriteOf(data: Uint8ClampedArray<ArrayBuffer>, w: number, h: number, ox: number, oy: number): Sprite {
  return { lit: canvasOf(data, w, h), dim: canvasOf(dimmed(data), w, h), ox, oy };
}
