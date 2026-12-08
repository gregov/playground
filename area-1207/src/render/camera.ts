/* The camera: where the view is centred, how far it is zoomed in, and which levels it shows. */

import type { MapState, ViewState } from '../state/types.ts';
import { cellToWorld, HALF_H, LEVEL_H } from './iso.ts';

export class Camera {
  /** The world point at the middle of the screen. */
  x = 0;
  y = 0;
  /** Screen pixels per sprite pixel. Always a whole number, so that sprites stay crisp. */
  scale = 2;
  /** The highest level that is drawn. */
  level = 2;
  /** When on, the level follows the selected unit: everything outdoors, cut away indoors. */
  autoLevel = true;
  /** Size of the canvas, in device pixels. */
  viewW = 1;
  viewH = 1;

  private goal: [number, number] | null = null;
  private bounds = { x0: -1000, y0: -1000, x1: 1000, y1: 1000 };

  /** Fixes the limits of panning to the site, and how far in the view may zoom on this screen. */
  fit(map: MapState): void {
    const [left] = cellToWorld(0, map.h, 0);
    const [right] = cellToWorld(map.w, 0, 0);
    const [, bottom] = cellToWorld(map.w, map.h, 0);
    this.bounds = { x0: left, y0: -(map.levels - 1) * LEVEL_H, x1: right, y1: bottom };
    this.level = map.levels - 1;
  }

  get minScale(): number {
    return 1;
  }

  get maxScale(): number {
    return Math.max(3, Math.round((globalThis.devicePixelRatio || 1) * 3));
  }

  /** Where the world origin falls on the canvas. Whole pixels. */
  get originX(): number {
    return Math.round(this.viewW / 2 - this.x * this.scale);
  }

  get originY(): number {
    return Math.round(this.viewH / 2 - this.y * this.scale);
  }

  toWorld(sx: number, sy: number): [number, number] {
    return [(sx - this.originX) / this.scale, (sy - this.originY) / this.scale];
  }

  private clamp(): void {
    const b = this.bounds;
    this.x = Math.min(b.x1, Math.max(b.x0, this.x));
    this.y = Math.min(b.y1, Math.max(b.y0, this.y));
  }

  /** Drags the view by a distance given in canvas pixels. */
  pan(dx: number, dy: number): void {
    this.goal = null;
    this.x -= dx / this.scale;
    this.y -= dy / this.scale;
    this.clamp();
  }

  /** Zooms one step in or out, keeping the world point under (sx, sy) where it is. */
  zoom(steps: number, sx = this.viewW / 2, sy = this.viewH / 2): boolean {
    const next = Math.min(this.maxScale, Math.max(this.minScale, this.scale + steps));
    if (next === this.scale) return false;
    const [wx, wy] = this.toWorld(sx, sy);
    this.goal = null;
    this.scale = next;
    this.x = wx - (sx - this.viewW / 2) / next;
    this.y = wy - (sy - this.viewH / 2) / next;
    this.clamp();
    return true;
  }

  /** Centres on a cell, at once or in a short glide. */
  lookAt(x: number, y: number, z: number, glide = true): void {
    const [wx, wy] = cellToWorld(x + 0.5, y + 0.5, z);
    const b = this.bounds;
    if (glide) this.goal = [Math.min(b.x1, Math.max(b.x0, wx)), Math.min(b.y1, Math.max(b.y0, wy))];
    else {
      this.goal = null;
      this.x = wx;
      this.y = wy;
      this.clamp();
    }
  }

  /** Is the cell comfortably on screen, away from the edges and from the panels? */
  inComfortZone(x: number, y: number, z: number): boolean {
    const [wx, wy] = cellToWorld(x + 0.5, y + 0.5, z);
    const sx = wx * this.scale + this.originX;
    const sy = (wy - HALF_H) * this.scale + this.originY;
    return sx > this.viewW * 0.18 && sx < this.viewW * 0.82 && sy > this.viewH * 0.2 && sy < this.viewH * 0.68;
  }

  /** Moves the glide along. Returns true while the view is still moving. */
  update(dt: number): boolean {
    if (!this.goal) return false;
    const [gx, gy] = this.goal;
    const k = 1 - Math.exp(-dt * 9);
    this.x += (gx - this.x) * k;
    this.y += (gy - this.y) * k;
    if (Math.abs(gx - this.x) < 0.5 && Math.abs(gy - this.y) < 0.5) {
      this.x = gx;
      this.y = gy;
      this.goal = null;
    }
    this.clamp();
    return true;
  }

  save(): ViewState {
    return { x: this.x, y: this.y, scale: this.scale, level: this.level, autoLevel: this.autoLevel };
  }

  restore(view: ViewState): void {
    this.goal = null;
    this.x = view.x;
    this.y = view.y;
    this.scale = Math.min(this.maxScale, Math.max(this.minScale, Math.round(view.scale) || 2));
    this.level = view.level;
    this.autoLevel = view.autoLevel;
    this.clamp();
  }
}
