/* The Earth as a globe, seen from space. The surface is painted pixel by pixel into a small
 * buffer (each buffer pixel covers a few screen pixels, so it stays blocky like everything else):
 * for each pixel, which point of the Earth is there, what kind of ground it is, and whether the
 * sun is up. Markers and lines are drawn on top at full resolution. */

import type { LonLat, World } from '../state/types.ts';
import { Biome, MASK_H, MASK_W, REGIONS, landMask } from '../engine/earth.ts';
import { AIR, CRAFT } from '../engine/fleet.ts';
import { type Vec, distanceKm, offset, subsolar, toVec, towards } from '../engine/geo.ts';
import { airborne, homeOf, targetPosition } from '../engine/world.ts';

/** What can be clicked on the globe. */
export type Pick = { kind: 'intruder' | 'site' | 'craft' | 'base'; id: number };

export interface GlobeScene {
  world: World;
  /** Seconds since the page opened, for what pulses. */
  time: number;
  selected: Pick | null;
}

/* Day and night colours for each kind of ground, as red, green, blue. */
const DAY: readonly (readonly number[])[] = [
  [24, 74, 116], [86, 148, 70], [52, 112, 62], [196, 166, 96], [138, 152, 132], [232, 238, 242],
];
const NIGHT: readonly (readonly number[])[] = [
  [7, 16, 30], [14, 30, 26], [10, 24, 24], [34, 30, 28], [24, 30, 34], [58, 66, 82],
];

const RAD = Math.PI / 180;

export class Globe {
  /** The point of the Earth at the middle of the view, and how far in the view is zoomed. */
  lon = 8;
  lat = 30;
  zoom = 1;

  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly buffer = document.createElement('canvas');
  private image: ImageData | null = null;
  private painted = '';
  private east: Vec = [0, 1, 0];
  private north: Vec = [0, 0, 1];
  private up: Vec = [1, 0, 0];
  private marks: { x: number; y: number; pick: Pick }[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false })!;
  }

  /** Matches the canvas to its size on the page, in device pixels. */
  resize(): void {
    const ratio = globalThis.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(this.canvas.clientWidth * ratio));
    const h = Math.max(1, Math.round(this.canvas.clientHeight * ratio));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  /** Radius of the globe on the canvas, in device pixels. */
  get radius(): number {
    return Math.min(this.canvas.width, this.canvas.height) * 0.4 * this.zoom;
  }

  private get centre(): [number, number] {
    return [this.canvas.width / 2, this.canvas.height / 2];
  }

  /** Works out the three directions the view is built on: east and north on the screen, and towards the eye. */
  private aim(): void {
    const lon = this.lon * RAD;
    const lat = this.lat * RAD;
    this.east = [-Math.sin(lon), Math.cos(lon), 0];
    this.north = [-Math.sin(lat) * Math.cos(lon), -Math.sin(lat) * Math.sin(lon), Math.cos(lat)];
    this.up = [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];
  }

  /** Where a point of the Earth falls on the canvas, and whether it is on the side facing us. */
  project(p: LonLat): [number, number, boolean] {
    const v = toVec(p);
    const { east, north, up } = this;
    const [cx, cy] = this.centre;
    const r = this.radius;
    const x = v[0] * east[0] + v[1] * east[1] + v[2] * east[2];
    const y = v[0] * north[0] + v[1] * north[1] + v[2] * north[2];
    const z = v[0] * up[0] + v[1] * up[1] + v[2] * up[2];
    return [cx + x * r, cy - y * r, z > 0.02];
  }

  /** The point of the Earth under a point of the canvas, or null off the edge of the globe. */
  unproject(sx: number, sy: number): LonLat | null {
    const [cx, cy] = this.centre;
    const r = this.radius;
    const x = (sx - cx) / r;
    const y = (cy - sy) / r;
    const d = x * x + y * y;
    if (d > 1) return null;
    const z = Math.sqrt(1 - d);
    const { east, north, up } = this;
    const wx = x * east[0] + y * north[0] + z * up[0];
    const wy = x * east[1] + y * north[1] + z * up[1];
    const wz = x * east[2] + y * north[2] + z * up[2];
    return { lon: Math.atan2(wy, wx) / RAD, lat: Math.asin(Math.max(-1, Math.min(1, wz))) / RAD };
  }

  /** Turns the globe by a drag of this many canvas pixels. */
  drag(dx: number, dy: number): void {
    const perPixel = 180 / (Math.PI * this.radius);
    this.lon = ((((this.lon - (dx * perPixel) / Math.max(0.3, Math.cos(this.lat * RAD)) + 180) % 360) + 360) % 360) - 180;
    this.lat = Math.max(-85, Math.min(85, this.lat + dy * perPixel));
  }

  zoomBy(steps: number): void {
    this.zoom = Math.max(0.8, Math.min(5, this.zoom * 1.25 ** steps));
  }

  /** Brings a place to the middle of the view, a part of the way each call: call it every frame to glide there. */
  glideTo(p: LonLat, share: number): boolean {
    const dl = ((((p.lon - this.lon + 180) % 360) + 360) % 360) - 180;
    const da = Math.max(-80, Math.min(80, p.lat)) - this.lat;
    if (Math.abs(dl) < 0.2 && Math.abs(da) < 0.2) return false;
    this.lon += dl * share;
    this.lat += da * share;
    return true;
  }

  /** What is drawn under a point of the canvas, if it can be clicked: the nearest marker within reach. */
  pickAt(sx: number, sy: number): Pick | null {
    const reach = 15 * (globalThis.devicePixelRatio || 1);
    let best: { d: number; pick: Pick } | null = null;
    for (const mark of this.marks) {
      const d = Math.hypot(mark.x - sx, mark.y - sy);
      if (d <= reach && (!best || d < best.d)) best = { d, pick: mark.pick };
    }
    return best?.pick ?? null;
  }

  /** Paints the surface into the buffer. Only done when the view, the size or the light has changed. */
  private paint(world: World): void {
    const texel = Math.max(2, Math.round((globalThis.devicePixelRatio || 1) * 2));
    const bw = Math.ceil(this.canvas.width / texel);
    const bh = Math.ceil(this.canvas.height / texel);
    const sun = toVec(subsolar(world.time));
    const key = [bw, bh, this.lon.toFixed(2), this.lat.toFixed(2), this.zoom.toFixed(3), Math.floor(world.time / 300_000)].join();
    if (key === this.painted && this.image) return;
    this.painted = key;
    if (!this.image || this.image.width !== bw || this.image.height !== bh) {
      this.buffer.width = bw;
      this.buffer.height = bh;
      this.image = new ImageData(bw, bh);
    }
    const data = this.image.data;
    const mask = landMask();
    const { east, north, up } = this;
    const cx = this.canvas.width / 2 / texel;
    const cy = this.canvas.height / 2 / texel;
    const r = this.radius / texel;
    for (let by = 0; by < bh; by++) {
      const y = (cy - (by + 0.5)) / r;
      for (let bx = 0; bx < bw; bx++) {
        const x = (bx + 0.5 - cx) / r;
        const d = x * x + y * y;
        const at = (by * bw + bx) * 4;
        if (d > 1) {
          // space: black, a thin glow of air round the globe, and a few stars
          const glow = d < 1.045 ? (1.045 - d) / 0.045 : 0;
          const star = ((bx * 73856093) ^ (by * 19349663)) % 997 === 0 ? 90 : 0;
          data[at] = 4 + glow * 30 + star;
          data[at + 1] = 7 + glow * 70 + star;
          data[at + 2] = 10 + glow * 110 + star;
          data[at + 3] = 255;
          continue;
        }
        const z = Math.sqrt(1 - d);
        const wx = x * east[0] + y * north[0] + z * up[0];
        const wy = x * east[1] + y * north[1] + z * up[1];
        const wz = x * east[2] + y * north[2] + z * up[2];
        const lat = Math.asin(wz < -1 ? -1 : wz > 1 ? 1 : wz) / RAD;
        const lon = Math.atan2(wy, wx) / RAD;
        const i = Math.min(MASK_W - 1, Math.floor((lon + 180) * (MASK_W / 360)));
        const j = Math.min(MASK_H - 1, Math.floor((90 - lat) * (MASK_H / 180)));
        const biome = mask[j * MASK_W + i]!;
        // the sun: full day well inside the lit half, full night well outside, a band of dusk between
        const light = Math.max(0, Math.min(1, 0.5 + (wx * sun[0] + wy * sun[1] + wz * sun[2]) * 5));
        const rim = 0.7 + 0.3 * z;
        const day = DAY[biome]!;
        const night = NIGHT[biome]!;
        // a faint grid on the sea, every thirty degrees
        const grid = biome === Biome.Sea && (Math.abs(((lon + 360) % 30) - 15) > 14.6 || Math.abs(((lat + 90) % 30) - 15) > 14.6) ? 1.18 : 1;
        data[at] = (night[0]! + (day[0]! - night[0]!) * light) * rim * grid;
        data[at + 1] = (night[1]! + (day[1]! - night[1]!) * light) * rim * grid;
        data[at + 2] = (night[2]! + (day[2]! - night[2]!) * light) * rim * grid;
        data[at + 3] = 255;
      }
    }
    this.buffer.getContext('2d')!.putImageData(this.image, 0, 0);
  }

  /** A line over the surface between two places, along the great circle, drawn where it faces us. */
  private arc(a: LonLat, b: LonLat): void {
    const { ctx } = this;
    const length = distanceKm(a, b);
    let drawing = false;
    for (let k = 0; k <= 24; k++) {
      const [x, y, front] = this.project(towards(a, b, (k / 24) * length));
      if (!front) {
        drawing = false;
        continue;
      }
      if (drawing) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
      drawing = true;
    }
  }

  /** A circle on the surface: everything a given distance from a place. */
  private ring(centre: LonLat, km: number): void {
    const { ctx } = this;
    let drawing = false;
    for (let bearing = 0; bearing <= 360; bearing += 5) {
      const [x, y, front] = this.project(offset(centre, bearing, km));
      if (!front) {
        drawing = false;
        continue;
      }
      if (drawing) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
      drawing = true;
    }
  }

  draw(scene: GlobeScene): void {
    const { ctx } = this;
    const { world } = scene;
    const ratio = globalThis.devicePixelRatio || 1;
    this.aim();
    this.paint(world);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.buffer, 0, 0, this.buffer.width, this.buffer.height, 0, 0,
      this.buffer.width * Math.max(2, Math.round(ratio * 2)), this.buffer.height * Math.max(2, Math.round(ratio * 2)));

    this.marks = [];
    const pulse = 0.5 + 0.5 * Math.sin(scene.time * 5);
    const px = (n: number): number => Math.round(n * ratio);
    const isSelected = (pick: Pick): boolean =>
      scene.selected !== null && scene.selected.kind === pick.kind && scene.selected.id === pick.id;
    const mark = (p: LonLat, pick: Pick, paint: (x: number, y: number) => void): void => {
      const [x, y, front] = this.project(p);
      if (!front) return;
      paint(Math.round(x), Math.round(y));
      this.marks.push({ x, y, pick });
      if (isSelected(pick)) {
        ctx.strokeStyle = '#ffe066';
        ctx.lineWidth = px(1.5);
        ctx.strokeRect(Math.round(x) - px(9) - pulse * px(2), Math.round(y) - px(9) - pulse * px(2), px(18) + pulse * px(4), px(18) + pulse * px(4));
      }
    };
    const label = (text: string, x: number, y: number, color: string): void => {
      ctx.font = `${px(10)}px ui-monospace, Menlo, Consolas, monospace`;
      ctx.fillStyle = '#04070ab0';
      ctx.fillRect(x + px(7), y - px(6), ctx.measureText(text).width + px(6), px(13));
      ctx.fillStyle = color;
      ctx.fillText(text, x + px(10), y + px(4));
    };

    // cities: a dot each, and a name when zoomed in
    for (const region of REGIONS) {
      for (const city of region.cities) {
        const [x, y, front] = this.project(city);
        if (!front) continue;
        ctx.fillStyle = '#f4e6b0';
        ctx.fillRect(Math.round(x) - px(1), Math.round(y) - px(1), px(2), px(2));
        if (this.zoom >= 1.9) {
          ctx.font = `${px(9)}px ui-monospace, Menlo, Consolas, monospace`;
          ctx.fillStyle = '#d8d2b0c0';
          ctx.fillText(city.name, Math.round(x) + px(4), Math.round(y) + px(3));
        }
      }
    }

    // each base's radar
    ctx.strokeStyle = '#8dfba070';
    ctx.lineWidth = px(1);
    ctx.setLineDash([px(4), px(4)]);
    for (const base of world.bases) {
      if (base.radar <= 0) continue;
      ctx.beginPath();
      this.ring(base, base.radar);
      ctx.stroke();
    }

    // where each craft is heading, and how far its own instruments reach
    for (const craft of world.craft) {
      if (!airborne(craft)) continue;
      const goal = craft.status === 'returning' ? homeOf(world, craft) : targetPosition(world, craft);
      ctx.strokeStyle = craft.status === 'returning' ? '#8dfba060' : '#7fe9ffa0';
      ctx.beginPath();
      if (goal) this.arc(craft, goal);
      ctx.stroke();
      ctx.strokeStyle = '#7fe9ff38';
      ctx.beginPath();
      this.ring(craft, AIR.visual);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    for (const base of world.bases) {
      mark(base, { kind: 'base', id: base.id }, (x, y) => {
        ctx.fillStyle = '#04070a';
        ctx.fillRect(x - px(5), y - px(5), px(10), px(10));
        ctx.fillStyle = '#8dfba0';
        ctx.fillRect(x - px(4), y - px(4), px(8), px(8));
        ctx.fillStyle = '#04070a';
        ctx.fillRect(x - px(1), y - px(1), px(2), px(2));
        label(base.name.toUpperCase(), x, y, '#8dfba0');
      });
    }

    for (const site of world.sites) {
      if (!site.known) continue;
      mark(site, { kind: 'site', id: site.id }, (x, y) => {
        const color = site.cause === 'crash' ? '#ffb23f' : site.cause === 'outpost' ? '#c78bff' : '#ff6b5a';
        ctx.strokeStyle = '#04070a';
        ctx.lineWidth = px(4);
        ctx.beginPath();
        ctx.moveTo(x - px(5), y - px(5)); ctx.lineTo(x + px(5), y + px(5));
        ctx.moveTo(x + px(5), y - px(5)); ctx.lineTo(x - px(5), y + px(5));
        ctx.stroke();
        ctx.strokeStyle = color;
        ctx.lineWidth = px(2);
        ctx.stroke();
        label(site.cause === 'crash' ? 'WRECK' : site.cause === 'terror' ? 'TERROR' : site.cause === 'outpost' ? 'OUTPOST' : 'LANDING', x, y, color);
      });
    }

    for (const intruder of world.intruders) {
      if (!intruder.detected || intruder.state === 'landed') continue;
      mark(intruder, { kind: 'intruder', id: intruder.id }, (x, y) => {
        const s = px({ dart: 4.5, needle: 3.5, barge: 6, spire: 7.5 }[intruder.kind]);
        ctx.fillStyle = '#04070a';
        ctx.beginPath();
        ctx.moveTo(x, y - s - px(2)); ctx.lineTo(x + s + px(2), y); ctx.lineTo(x, y + s + px(2)); ctx.lineTo(x - s - px(2), y);
        ctx.fill();
        ctx.fillStyle = pulse > 0.5 ? '#ff6b5a' : '#d2473a';
        ctx.beginPath();
        ctx.moveTo(x, y - s); ctx.lineTo(x + s, y); ctx.lineTo(x, y + s); ctx.lineTo(x - s, y);
        ctx.fill();
      });
    }

    for (const craft of world.craft) {
      if (!airborne(craft)) continue;
      mark(craft, { kind: 'craft', id: craft.id }, (x, y) => {
        const transport = CRAFT[craft.kind].seats > 0;
        const s = px(transport ? 6 : 5);
        ctx.fillStyle = '#04070a';
        ctx.fillRect(x - s - px(1), y - s - px(1), 2 * s + px(2), 2 * s + px(2));
        ctx.fillStyle = transport ? '#7fe9ff' : '#8dfba0';
        ctx.beginPath();
        ctx.moveTo(x, y - s); ctx.lineTo(x + s, y + s); ctx.lineTo(x - s, y + s);
        ctx.fill();
        label(craft.name.toUpperCase(), x, y, '#c8ffd2');
      });
    }
  }
}
