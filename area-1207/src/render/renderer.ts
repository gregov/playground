/* Draws the site: floors, walls, objects and units, back to front, with the fog of war applied.
 * A cell the squad has never seen is left black; one it remembers is drawn dim; one it sees now, lit.
 * Gunfire goes on top: tracers, sparks, the numbers that float up from a hit. */

import type { Cell, Item, MapState, Mission, Unit } from '../state/types.ts';
import { hash2 } from '../state/rng.ts';
import type { Battle, MovePlan } from '../engine/actions.ts';
import type { Vec3 } from '../engine/ballistics.ts';
import { idx, inBounds, standHeight } from '../engine/grid.ts';
import { isUp } from '../engine/items.ts';
import { reviveTurnsLeft } from '../engine/kit.ts';
import { F, LIGHTS, O, OBJECTS } from '../engine/tiles.ts';
import type { Camera } from './camera.ts';
import { HALF_H, HALF_W, LEVEL_H, cellToWorld, worldToCell } from './iso.ts';
import type { Sprite } from './pix.ts';
import { bodyOf, bodyShift, drawHeld } from './held.ts';
import { type Atlas, accentOf, figureOf } from './sprites.ts';

/** A unit on the way from one cell to the next: t runs from 0 to 1. Whoever stepped aside for it
 *  (`swapId`) goes the other way at the same time. */
export interface Walk {
  unitId: number;
  from: Cell;
  to: Cell;
  t: number;
  swapId?: number;
}

/** A shot in flight: t runs from 0 at the muzzle to 1 where it stops. */
export interface Tracer {
  from: Vec3;
  to: Vec3;
  t: number;
  hostile: boolean;
  /** A beam carbine's: all of it at once, pale blue, fading. */
  beam?: boolean;
  /** A rocket's: a bright head with smoke behind it. */
  rocket?: boolean;
  /** A grenade's: it goes up this far above the straight line on the way. */
  arc?: number;
}

/** Something brief at a point in space: sparks off a wall, splinters, a muzzle flash, a number. */
export interface Effect {
  kind: 'spark' | 'debris' | 'flash' | 'text' | 'blast' | 'mark';
  at: Vec3;
  age: number;
  life: number;
  color: string;
  text?: string;
  seed: number;
}

/** What a click would shoot at, and how the shot looks from here. */
export interface Aim {
  from: Vec3;
  /** Where a perfectly aimed shot would stop. */
  to: Vec3;
  cell: Cell;
  tone: 'good' | 'warn' | 'bad';
  /** Drawn over the target: the chance of a hit, as "62%". */
  label: string;
  /** For a throw: how high the arc goes above the straight line, and how far the blast reaches. */
  arc?: number;
  blast?: number;
  /** For a shot with no chance: where what stops it is, marked with a cross. */
  blockedAt?: Vec3;
  /** Friendly fire: where those of ours stand that the shot or the blast could hurt, each marked with a warning. */
  danger?: Cell[];
}

/** Everything the renderer needs to know that is not in the game state. */
export interface Scene {
  battle: Battle;
  /** Seconds since the page opened: drives the pulsing markers. */
  time: number;
  hover: Cell | null;
  /** Can the selected unit be sent to the hovered cell? */
  hoverOk: boolean;
  /** A medkit waits for its click: the pointer is a green square with a cross in it where it can be used. */
  healing?: boolean;
  reach: Int16Array | null;
  plan: MovePlan | null;
  walk: Walk | null;
  aim: Aim | null;
  /** While a walk is being planned: over each hostile in view, the chance of hitting it from the end of the walk,
   *  or a dash if it would be out of sight from there. */
  previews?: readonly Preview[];
  tracers: readonly Tracer[];
  effects: readonly Effect[];
}

export interface Preview {
  cell: Cell;
  label: string;
  tone: 'good' | 'warn' | 'bad';
}

interface Placed {
  unit: Unit;
  wx: number;
  wy: number;
  frame: number;
}

/* A 3 x 5 pixel font for what is written on the map. Each glyph is five rows of three bits. */
const GLYPHS: Record<string, number[]> = {
  '0': [7, 5, 5, 5, 7], '1': [2, 6, 2, 2, 7], '2': [7, 1, 7, 4, 7], '3': [7, 1, 7, 1, 7], '4': [5, 5, 7, 1, 1],
  '5': [7, 4, 7, 1, 7], '6': [7, 4, 7, 5, 7], '7': [7, 1, 2, 2, 2], '8': [7, 5, 7, 5, 7], '9': [7, 5, 7, 1, 7],
  '%': [5, 1, 2, 4, 5], '-': [0, 0, 7, 0, 0],
};

const TONES = { good: '#b6ff7a', warn: '#ffb23f', bad: '#ff6b5a' } as const;

export class Renderer {
  readonly camera: Camera;
  private readonly canvas: HTMLCanvasElement;
  private readonly atlas: Atlas;
  private readonly ctx: CanvasRenderingContext2D;
  private placed: Placed[] = [];

  constructor(canvas: HTMLCanvasElement, atlas: Atlas, camera: Camera) {
    this.canvas = canvas;
    this.atlas = atlas;
    this.camera = camera;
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
    this.camera.viewW = w;
    this.camera.viewH = h;
  }

  /** The cell under a point of the canvas: the highest shown level that has a known floor there. */
  pick(map: MapState, sx: number, sy: number): Cell | null {
    const [wx, wy] = this.camera.toWorld(sx, sy);
    for (let z = Math.min(this.camera.level, map.levels - 1); z >= 0; z--) {
      const cell = worldToCell(wx, wy, z);
      if (!inBounds(map, cell.x, cell.y, z)) continue;
      const i = idx(map, cell.x, cell.y, z);
      if (z === 0 || ((map.explored[i]! & 1) !== 0 && map.floor[i] !== F.None)) return cell;
    }
    return null;
  }

  /** The unit whose picture is under a point of the canvas, if any: an operative, or a hostile in view. A hostile
   *  above the level shown is not drawn, so it is not there to point at either (an operative shows through). */
  unitAt(sx: number, sy: number): Unit | null {
    const [wx, wy] = this.camera.toWorld(sx, sy);
    let found: Placed | null = null;
    for (const p of this.placed) {
      if (p.unit.faction !== 'squad' && p.unit.z > this.camera.level) continue;
      const half = p.unit.kind === 'skitter' ? 12 : 9;
      const top = p.unit.kind === 'skitter' ? 4 : p.unit.kind === 'warder' ? -28 : -16;
      if (Math.abs(wx - p.wx) > half || wy < p.wy + top || wy > p.wy + 22) continue;
      if (!found || p.wy > found.wy) found = p;
    }
    return found?.unit ?? null;
  }

  private place(mission: Mission, scene: Scene): Map<number, Placed[]> {
    const { map } = mission;
    const byCell = new Map<number, Placed[]>();
    this.placed = [];
    const worldOf = (c: Cell): [number, number] => {
      const [wx, wy] = cellToWorld(c.x, c.y, c.z);
      return [wx, wy - standHeight(map, c.x, c.y, c.z) * LEVEL_H];
    };
    for (const unit of mission.units) {
      if (!isUp(unit)) continue;
      if (unit.faction !== 'squad' && !scene.battle.spotted.has(unit.id)) continue;
      let [wx, wy] = worldOf(unit);
      let sortCell: Cell = unit;
      let frame = 0;
      const walk = scene.walk;
      if (walk && (walk.unitId === unit.id || walk.swapId === unit.id)) {
        const [from, to] = walk.unitId === unit.id ? [walk.from, walk.to] : [walk.to, walk.from];
        const [ax, ay] = worldOf(from);
        const [bx, by] = worldOf(to);
        wx = Math.round(ax + (bx - ax) * walk.t);
        wy = Math.round(ay + (by - ay) * walk.t);
        // drawn with whichever of the two cells is nearer the camera, so that neither floor covers the feet
        const nearer = to.x + to.y + to.z >= from.x + from.y + from.z;
        sortCell = nearer ? to : from;
        frame = walk.t < 0.5 ? 1 : 2;
      }
      const placed: Placed = { unit, wx, wy, frame };
      this.placed.push(placed);
      const key = idx(map, sortCell.x, sortCell.y, sortCell.z);
      const list = byCell.get(key);
      if (list) list.push(placed);
      else byCell.set(key, [placed]);
    }
    return byCell;
  }

  draw(scene: Scene): void {
    const { ctx, atlas, camera } = this;
    const { mission } = scene.battle.game;
    const { map } = mission;
    const { w, h } = map;
    const visible = scene.battle.sight.visible;
    const scale = camera.scale;
    const ox = camera.originX;
    const oy = camera.originY;
    const topLevel = Math.min(camera.level, map.levels - 1);
    const pulse = Math.floor(scene.time * 2.5) % 2;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#04070a';
    ctx.fillRect(0, 0, camera.viewW, camera.viewH);
    ctx.setTransform(scale, 0, 0, scale, ox, oy);
    ctx.imageSmoothingEnabled = false;

    // The footprint of the site: what has not been explored stays this dark.
    const corners = [cellToWorld(0, 0, 0), cellToWorld(w, 0, 0), cellToWorld(w, h, 0), cellToWorld(0, h, 0)];
    ctx.beginPath();
    corners.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = '#0a0f0e';
    ctx.fill();
    ctx.strokeStyle = '#1f3a2c';
    ctx.lineWidth = 1;
    ctx.stroke();

    const blit = (sprite: Sprite, lit: boolean, wx: number, wy: number): void => draw(ctx, sprite, lit, wx, wy);
    // the markers, one of their pixels to one of the screen's
    const marks = atlas.overlays(scale);

    const unitsAt = this.place(mission, scene);
    const selected = mission.units.find((u) => u.id === mission.selectedId && isUp(u));
    const walking = scene.walk !== null;
    const reach = walking ? null : scene.reach;
    const marker = scene.aim?.cell ?? scene.hover;
    // the medkit's own pointer, where it can be used: drawn over the patient, after everything else
    const medkitHere = !scene.aim && scene.healing === true && scene.hoverOk;

    // what lies on the ground, cell by cell: the fallen, and things
    const fallen = new Map<number, Unit[]>();
    const things = new Map<number, Item[]>();
    for (const g of mission.items) {
      const key = idx(map, g.x, g.y, g.z);
      if (g.item.kind === 'body') {
        const who = mission.units.find((u) => u.id === g.item.unitId);
        if (who) fallen.set(key, [...(fallen.get(key) ?? []), who]);
      } else things.set(key, [...(things.get(key) ?? []), g.item]);
    }
    const blips = new Set(scene.battle.blips.map((c) => idx(map, c.x, c.y, c.z)));
    const flicker = Math.floor(scene.time * 6) % 2;

    // Cells that must stay readable: walls and trees in front of them are drawn see-through.
    const keep = new Set<number>();
    for (const p of this.placed) keep.add(idx(map, p.unit.x, p.unit.y, p.unit.z));
    if (scene.walk) keep.add(idx(map, scene.walk.to.x, scene.walk.to.y, scene.walk.to.z));
    if (marker) keep.add(idx(map, marker.x, marker.y, marker.z));
    const kept = (x: number, y: number, z: number): boolean => x >= 0 && y >= 0 && keep.has(idx(map, x, y, z));

    // The planned route: a dot on each step, a frame on the last one the unit can pay for and on the goal.
    const route = new Map<number, Sprite>();
    if (scene.plan && !walking && !scene.aim) {
      const { steps, affordable } = scene.plan;
      steps.forEach((step, k) => {
        const last = k === steps.length - 1;
        const ok = k < affordable;
        route.set(idx(map, step.x, step.y, step.z), last ? (ok ? marks.goalYes : marks.goalNo) : ok ? marks.pathYes : marks.pathNo);
      });
    }

    const viewLeft = -ox / scale - 40;
    const viewRight = (camera.viewW - ox) / scale + 40;
    const viewTop = -oy / scale - 40;
    const viewBottom = (camera.viewH - oy) / scale + 90 + topLevel * LEVEL_H;

    for (let s = 0; s <= w + h - 2; s++) {
      for (let x = Math.max(0, s - (h - 1)); x <= Math.min(w - 1, s); x++) {
        const y = s - x;
        const [wx, groundY] = cellToWorld(x, y, 0);
        if (wx < viewLeft || wx > viewRight || groundY < viewTop || groundY > viewBottom) continue;
        const variant = Math.floor(hash2(x, y) * 9973);

        for (let z = 0; z <= topLevel; z++) {
          const i = idx(map, x, y, z);
          const wy = groundY - z * LEVEL_H;
          const explored = map.explored[i]!;
          const seen = visible[i]!;
          const known = (explored & 1) !== 0;
          const lit = (seen & 1) !== 0;

          if (known) {
            const variants = atlas.floors[map.floor[i]!];
            if (variants) blit(variants[variant % variants.length]!, lit, wx, wy);
            if (z > 0 && variants) {
              if (y > 0 && map.floor[i - w] === F.None) blit(atlas.ledge[0]!, true, wx, wy);
              if (x > 0 && map.floor[i - 1] === F.None) blit(atlas.ledge[3]!, true, wx, wy);
            }
            if (reach && reach[i]! >= 0) {
              blit(marks.reach, true, wx, wy);
              if (y === 0 || reach[i - w]! < 0) blit(marks.reachEdge[0]!, true, wx, wy);
              if (x === w - 1 || reach[i + 1]! < 0) blit(marks.reachEdge[1]!, true, wx, wy);
              if (y === h - 1 || reach[i + w]! < 0) blit(marks.reachEdge[2]!, true, wx, wy);
              if (x === 0 || reach[i - 1]! < 0) blit(marks.reachEdge[3]!, true, wx, wy);
            }
            const mark = route.get(i);
            if (mark) blit(mark, true, wx, wy);
            const bodies = fallen.get(i);
            if (bodies) {
              for (const body of bodies) {
                const poses = atlas.corpses[body.kind];
                blit(poses[body.id % poses.length]!, lit, wx, wy);
              }
            }
            const lyingHere = things.get(i);
            if (lyingHere) {
              blit(lyingHere.length > 1 ? atlas.items.pile : atlas.lying(lyingHere[0]!.kind), lit, wx, wy);
              // something primed or armed blinks
              if (lyingHere.some((t) => t.fuse !== null && t.fuse !== undefined) && pulse === 0) {
                ctx.fillStyle = '#ff3b2a';
                ctx.fillRect(wx - 1, wy + HALF_H - 2, 2, 2);
              }
            }
            if (blips.has(i)) blit(marks.blip[pulse]!, true, wx, wy);
            if (selected && !walking && selected.x === x && selected.y === y && selected.z === z) {
              const lift = standHeight(map, x, y, z) * LEVEL_H;
              blit(marks.ring[pulse]!, true, wx, wy - lift);
              blit(marks.facing[selected.facing]!, true, wx, wy - lift);
            }
          }
          if (marker && marker.x === x && marker.y === y && marker.z === z && !medkitHere) {
            blit(scene.aim ? marks.target[pulse]! : scene.hoverOk ? marks.cursor[pulse]! : marks.cursorNo, true, wx, wy);
          }

          const north = (explored & 2) !== 0 ? map.wallN[i]! : 0;
          if (north !== 0) {
            const fade = kept(x, y - 1, z) || kept(x - 1, y - 1, z);
            if (fade) ctx.globalAlpha = 0.4;
            blit(atlas.walls[north]!.N, (seen & 2) !== 0, wx, wy);
            if (fade) ctx.globalAlpha = 1;
          }
          const west = (explored & 4) !== 0 ? map.wallW[i]! : 0;
          if (west !== 0) {
            const fade = kept(x - 1, y, z) || kept(x - 1, y - 1, z);
            if (fade) ctx.globalAlpha = 0.4;
            blit(atlas.walls[west]!.W, (seen & 4) !== 0, wx, wy);
            if (fade) ctx.globalAlpha = 1;
          }

          const obj = known ? map.obj[i]! : 0;
          if (obj !== 0) {
            const variants = atlas.objects[obj]!;
            const fade = OBJECTS[obj]!.tall === true && (kept(x - 1, y - 1, z) || kept(x - 2, y - 2, z));
            if (fade) ctx.globalAlpha = 0.4;
            blit(variants[variant % variants.length]!, lit, wx, wy);
            if (fade) ctx.globalAlpha = 1;
            if (lit && (obj === O.Core || obj === O.Beacon)) this.glow(obj, wx, wy, scene.time + x);
          }

          if (known && map.fire[i]) blit(atlas.flames[flicker]!, true, wx, wy);
          const here = unitsAt.get(i);
          if (here) for (const p of here) this.drawUnit(p, selected, scene.time);
          const thick = known ? map.smoke[i] ?? 0 : 0;
          if (thick > 0) {
            ctx.globalAlpha = Math.min(0.85, 0.22 * thick);
            const drift = Math.round(Math.sin(scene.time * 0.7 + x * 1.3 + y) * 2);
            const variants = atlas.smoke;
            blit(variants[variant % variants.length]!, true, wx + drift, wy);
            ctx.globalAlpha = 1;
          }
        }
      }
    }

    // A faint second pass: an operative or a marker hidden behind something still shows through.
    ctx.globalAlpha = 0.3;
    for (const p of this.placed) if (p.unit.faction === 'squad') this.drawUnit(p, undefined, scene.time);
    if (marker && !medkitHere) {
      const [hx, hy] = cellToWorld(marker.x, marker.y, marker.z);
      blit(scene.aim ? marks.target[pulse]! : scene.hoverOk ? marks.cursor[pulse]! : marks.cursorNo, true, hx, hy);
    }
    ctx.globalAlpha = 1;

    if (map.night) this.nightfall(scene, topLevel);

    // the fallen a medkit can still bring back: a ring round each, blinking
    for (const [key, bodies] of fallen) {
      const z = Math.floor(key / (w * h));
      if (z > topLevel || !bodies.some((u) => reviveTurnsLeft(mission, u) > 0)) continue;
      this.reviveRing({ x: (key % w) + 0.5, y: Math.floor(key / w) % h + 0.5, z }, scene.time);
    }
    if (marker && medkitHere) this.medkitMark(marker, pulse);

    if (scene.aim) {
      this.drawAim(scene.aim);
      for (const cell of scene.aim.danger ?? []) this.warning(cell, scene.time);
    }
    else if (scene.plan && !walking && selected) {
      const last = scene.plan.steps[scene.plan.steps.length - 1]!;
      const [wx, wy] = cellToWorld(last.x + 0.5, last.y + 0.5, last.z);
      this.label(String(scene.plan.total), wx, wy - HALF_H - 10, scene.plan.affordable === scene.plan.steps.length ? TONES.good : TONES.bad);
    }
    for (const preview of scene.previews ?? []) {
      const [cx, cy] = cellToWorld(preview.cell.x + 0.5, preview.cell.y + 0.5, preview.cell.z);
      this.label(preview.label, cx, cy - HALF_H - 34, TONES[preview.tone]);
    }
    for (const tracer of scene.tracers) this.drawTracer(tracer);
    for (const effect of scene.effects) this.drawEffect(effect);
  }

  /** Night: everything darkened and turned blue, then lit again in pools round each lamp, landing light,
   *  console and fire that the squad knows of. */
  private nightfall(scene: Scene, topLevel: number): void {
    const { ctx, camera } = this;
    const { map } = scene.battle.game.mission;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = '#46537e';
    ctx.fillRect(0, 0, camera.viewW, camera.viewH);
    ctx.restore();
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const pool = (x: number, y: number, z: number, reach: number, warm: boolean): void => {
      const [wx, wy] = cellToWorld(x + 0.5, y + 0.5, z);
      const r = reach * HALF_W * 1.1;
      const g = ctx.createRadialGradient(wx, wy, 0, wx, wy, r);
      g.addColorStop(0, warm ? 'rgba(255,214,140,0.42)' : 'rgba(150,240,220,0.32)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(wx, wy, r, r / 2, 0, 0, Math.PI * 2);
      ctx.fill();
    };
    for (let z = 0; z <= topLevel; z++) {
      for (let y = 0; y < map.h; y++) {
        for (let x = 0; x < map.w; x++) {
          const i = idx(map, x, y, z);
          if ((map.explored[i]! & 1) === 0) continue;
          const reach = LIGHTS[map.obj[i]!];
          if (reach) pool(x, y, z, reach, map.obj[i] !== O.Console && map.obj[i] !== O.Core);
          if (map.fire[i]) pool(x, y, z, 2.5, true);
        }
      }
    }
    ctx.restore();
  }

  private drawUnit(p: Placed, selected: Unit | undefined, time: number): void {
    const { unit } = p;
    // an operative with a gun in the hand the orders use has that arm raised, and what they hold is drawn over them
    const body = unit.kind === 'operative' ? bodyOf(this.atlas, unit, accentOf(unit), p.frame, figureOf(unit)) : null;
    const sprite =
      body ? body.sprite
        : unit.kind === 'platform' ? this.atlas.platform(unit.hands[0]?.kind === 'platformLauncher' ? 'rockets' : 'cannon', unit.facing, p.frame)
        : unit.faction === 'civilian' ? this.atlas.civilian(unit.id, unit.facing, p.frame)
        : this.atlas.hostile(unit.kind, unit.facing, p.frame);
    // an operative stands where the editor has moved them to, in the middle of the tile, and what they hold goes with them
    const [sx, sy] = body ? bodyShift(body, unit.facing) : [0, 0];
    const x = p.wx + sprite.ox + sx;
    const y = p.wy + sprite.oy + sy;
    if (body) drawHeld(this.ctx, this.atlas, unit, body, x, y, 'behind');
    this.drawBody(sprite, x, y);
    if (body) drawHeld(this.ctx, this.atlas, unit, body, x, y, 'front');
    if (unit === selected) {
      const bob = Math.round(Math.sin(time * 5) * 1.5);
      draw(this.ctx, this.atlas.overlays(this.camera.scale).arrow, true, p.wx + sx, p.wy + sy - (unit.kneeling ? 12 : 18) + bob);
    }
  }

  /** A unit's picture at (x, y): one drawn finer than the game's pixels (an operative's) is drawn as large as the others, its
   *  pixels then smaller than the game's. Where that makes them a whole number of the screen's it is drawn as it is; where
   *  it does not (the view zoomed to 1, 3 or 5 screen pixels to a game pixel, so 0.5, 1.5 or 2.5 to one of its own) the
   *  picture is smoothed, which is better than pixels of two sizes. */
  private drawBody(sprite: Sprite, x: number, y: number): void {
    const { ctx } = this;
    if (!sprite.res) {
      ctx.drawImage(sprite.lit, x, y);
      return;
    }
    const whole = Number.isInteger(this.camera.scale / sprite.res);
    if (!whole) ctx.imageSmoothingEnabled = true;
    ctx.drawImage(sprite.lit, x, y, sprite.lit.width / sprite.res, sprite.lit.height / sprite.res);
    if (!whole) ctx.imageSmoothingEnabled = false;
  }

  private glow(obj: number, wx: number, wy: number, time: number): void {
    const { ctx, atlas } = this;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.imageSmoothingEnabled = true;
    if (obj === O.Core) {
      ctx.globalAlpha = 0.5 + 0.25 * Math.sin(time * 3);
      ctx.drawImage(atlas.glow, wx - 40, wy - 48, 80, 80);
    } else {
      ctx.globalAlpha = time % 1.6 < 0.8 ? 0.85 : 0.12;
      ctx.drawImage(atlas.glow, wx - 12, wy - 12, 24, 24);
    }
    ctx.restore();
  }

  /** The medkit's pointer: a green square with a green cross in it, standing over the cell. */
  private medkitMark(cell: Cell, pulse: number): void {
    const { ctx } = this;
    const [cx, cy] = cellToWorld(cell.x + 0.5, cell.y + 0.5, cell.z);
    const half = pulse === 0 ? 9 : 10;
    const x = Math.round(cx);
    const y = Math.round(cy - 10);
    ctx.save();
    ctx.fillStyle = '#05140acc';
    ctx.fillRect(x - half, y - half, half * 2, half * 2);
    ctx.strokeStyle = '#3dff7a';
    ctx.lineWidth = 2;
    ctx.strokeRect(x - half + 1, y - half + 1, half * 2 - 2, half * 2 - 2);
    ctx.fillStyle = '#3dff7a';
    const arm = half - 4;
    ctx.fillRect(x - 2, y - arm, 4, arm * 2);
    ctx.fillRect(x - arm, y - 2, arm * 2, 4);
    ctx.restore();
  }

  /** A ring on the floor round one of the fallen whom a medkit can still bring back: it blinks, and a second one
   *  runs out from it. */
  private reviveRing(at: Vec3, time: number): void {
    const { ctx } = this;
    const on = Math.floor(time * 2) % 2 === 0;
    const swell = (time * 0.8) % 1;
    ctx.save();
    ctx.strokeStyle = '#3dff7a';
    ctx.lineWidth = 1.5;
    ctx.globalAlpha = on ? 1 : 0.3;
    this.ring(at, 0.46);
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.globalAlpha = (1 - swell) * 0.6;
    this.ring(at, 0.46 + swell * 0.35);
    ctx.stroke();
    ctx.restore();
  }

  /** A warning over one of ours that a shot or a blast could hurt: an amber triangle with an exclamation mark. */
  private warning(cell: Cell, time: number): void {
    const { ctx } = this;
    const [cx, cy] = cellToWorld(cell.x + 0.5, cell.y + 0.5, cell.z);
    const x = Math.round(cx);
    const bottom = Math.round(cy - 44 + Math.sin(time * 5) * 1.5);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x, bottom - 13);
    ctx.lineTo(x + 8, bottom);
    ctx.lineTo(x - 8, bottom);
    ctx.closePath();
    ctx.fillStyle = TONES.warn;
    ctx.fill();
    ctx.strokeStyle = '#1a1000';
    ctx.lineWidth = 1.5;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.fillStyle = '#1a1000';
    ctx.fillRect(x - 1, bottom - 9, 2, 5);
    ctx.fillRect(x - 1, bottom - 3, 2, 2);
    ctx.restore();
  }

  /** Writes a short text in the pixel font, centred on a point, on a dark plate. */
  private label(text: string, wx: number, wy: number, color: string, alpha = 1): void {
    const { ctx } = this;
    const width = text.length * 4 - 1;
    const x = Math.round(wx - width / 2);
    const y = Math.round(wy);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#05080acc';
    ctx.fillRect(x - 2, y - 2, width + 4, 9);
    ctx.fillStyle = color;
    for (let c = 0; c < text.length; c++) {
      const rows = GLYPHS[text[c]!];
      if (!rows) continue;
      rows.forEach((bits, row) => {
        for (let col = 0; col < 3; col++) if (bits & (4 >> col)) ctx.fillRect(x + c * 4 + col, y + row, 1, 1);
      });
    }
    ctx.globalAlpha = 1;
  }

  /** A point on a grenade's arc, s from 0 (the hand) to 1 (where it lands), in world pixels. */
  private arcPoint(from: Vec3, to: Vec3, apex: number, s: number): [number, number] {
    return cellToWorld(
      from.x + (to.x - from.x) * s,
      from.y + (to.y - from.y) * s,
      from.z + (to.z - from.z) * s + 4 * apex * s * (1 - s),
    );
  }

  /** A circle on the floor round a point, as the view shows it: flattened. */
  private ring(at: Vec3, radius: number): void {
    const { ctx } = this;
    ctx.beginPath();
    for (let n = 0; n <= 32; n++) {
      const a = (n / 32) * Math.PI * 2;
      const [x, y] = cellToWorld(at.x + Math.cos(a) * radius, at.y + Math.sin(a) * radius, at.z);
      if (n === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
  }

  /** The line a shot would take, dashed, and the chance of a hit written where it ends; for a throw,
   *  the arc and the reach of the blast. */
  private drawAim(aim: Aim): void {
    const { ctx } = this;
    const [ax, ay] = cellToWorld(aim.from.x, aim.from.y, aim.from.z);
    const [bx, by] = cellToWorld(aim.to.x, aim.to.y, aim.to.z);
    ctx.save();
    ctx.strokeStyle = TONES[aim.tone];
    ctx.globalAlpha = 0.85;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    if (aim.arc !== undefined) {
      for (let n = 0; n <= 20; n++) {
        const [x, y] = this.arcPoint(aim.from, aim.to, aim.arc, n / 20);
        if (n === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
    } else {
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
    }
    ctx.stroke();
    if (aim.blast) {
      ctx.setLineDash([]);
      ctx.globalAlpha = 0.14;
      ctx.fillStyle = TONES[aim.tone];
      this.ring(aim.to, aim.blast);
      ctx.fill();
      ctx.globalAlpha = 0.7;
      this.ring(aim.to, aim.blast);
      ctx.stroke();
      ctx.globalAlpha = 0.85;
    }
    ctx.setLineDash([]);
    ctx.fillStyle = TONES[aim.tone];
    ctx.fillRect(Math.round(bx) - 1, Math.round(by) - 1, 3, 3);
    if (aim.blockedAt) {
      // what stops the shot, crossed out
      const [kx, ky] = cellToWorld(aim.blockedAt.x, aim.blockedAt.y, aim.blockedAt.z);
      ctx.strokeStyle = TONES.bad;
      ctx.globalAlpha = 1;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(kx - 4, ky - 4);
      ctx.lineTo(kx + 4, ky + 4);
      ctx.moveTo(kx + 4, ky - 4);
      ctx.lineTo(kx - 4, ky + 4);
      ctx.stroke();
    }
    ctx.restore();
    if (aim.label) {
      const [cx, cy] = cellToWorld(aim.cell.x + 0.5, aim.cell.y + 0.5, aim.cell.z);
      this.label(aim.label, cx, cy - HALF_H - 34, TONES[aim.tone]);
    }
  }

  private drawTracer(tracer: Tracer): void {
    const { ctx } = this;
    const at = (t: number): [number, number] =>
      cellToWorld(
        tracer.from.x + (tracer.to.x - tracer.from.x) * t,
        tracer.from.y + (tracer.to.y - tracer.from.y) * t,
        tracer.from.z + (tracer.to.z - tracer.from.z) * t,
      );
    if (tracer.arc !== undefined) {
      // a grenade: a dark lump turning over as it goes, with a faint trail behind it
      const s = Math.min(1, tracer.t);
      for (let n = 4; n >= 0; n--) {
        const [x, y] = this.arcPoint(tracer.from, tracer.to, tracer.arc, Math.max(0, s - n * 0.035));
        ctx.fillStyle = n === 0 ? '#1c2a20' : '#d6ffdd';
        ctx.globalAlpha = n === 0 ? 1 : 0.12 * (5 - n);
        ctx.fillRect(Math.round(x) - (n === 0 ? 2 : 0), Math.round(y) - (n === 0 ? 2 : 0), n === 0 ? 4 : 1, n === 0 ? 4 : 1);
        if (n === 0) {
          ctx.fillStyle = '#8dfba0';
          ctx.fillRect(Math.round(x) - 1 + (Math.floor(s * 12) % 2), Math.round(y) - 1, 1, 1);
        }
      }
      ctx.globalAlpha = 1;
      return;
    }
    if (tracer.rocket) {
      // a rocket: a bright head, and a trail of smoke that hangs behind it
      const s = Math.min(1, tracer.t);
      for (let n = 8; n >= 0; n--) {
        const [x, y] = at(Math.max(0, s - n * 0.03));
        ctx.globalAlpha = n === 0 ? 1 : 0.5 - n * 0.05;
        ctx.fillStyle = n === 0 ? '#fff3c4' : '#9aa0a5';
        const r = n === 0 ? 2 : 1 + Math.floor(n / 3);
        ctx.fillRect(Math.round(x) - r, Math.round(y) - r, r * 2, r * 2);
      }
      ctx.globalAlpha = 1;
      return;
    }
    const beam = tracer.beam === true;
    // a round is a short streak travelling along the line; a beam is the whole line, there and gone
    const [hx, hy] = at(beam ? 1 : Math.min(1, tracer.t));
    const [tx, ty] = at(beam ? 0 : Math.max(0, tracer.t - 0.3));
    const fade = beam ? Math.max(0, 1 - tracer.t) : 1;
    const glow = beam ? '#3fd0ff' : tracer.hostile ? '#7f5cff' : '#ff9a2e';
    const core = beam ? '#e8fbff' : tracer.hostile ? '#e6dcff' : '#fff3c4';
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (const [width, color, alpha] of [[beam ? 5 : 3, glow, 0.55], [beam ? 2 : 1, core, 1]] as const) {
      ctx.strokeStyle = color;
      ctx.globalAlpha = alpha * fade;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(hx, hy);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawEffect(effect: Effect): void {
    const { ctx, atlas } = this;
    const [wx, wy] = cellToWorld(effect.at.x, effect.at.y, effect.at.z);
    const k = Math.min(1, effect.age / effect.life);
    if (effect.kind === 'text') {
      this.label(effect.text ?? '', wx, wy - 12 - k * 14, effect.color, k < 0.7 ? 1 : (1 - k) / 0.3);
      return;
    }
    if (effect.kind === 'blast') {
      // a ball of fire that swells and fades, a shock ring running out over the floor, and smoke
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.imageSmoothingEnabled = true;
      const size = 26 + 46 * Math.sqrt(k);
      ctx.globalAlpha = Math.max(0, 1 - k * 1.3);
      ctx.drawImage(atlas.glow, wx - size, wy - size * 0.8, size * 2, size * 1.6);
      ctx.globalAlpha = Math.max(0, 0.9 - k * 1.6);
      ctx.drawImage(atlas.glow, wx - size * 0.45, wy - size * 0.5, size * 0.9, size * 0.8);
      ctx.restore();
      ctx.save();
      ctx.strokeStyle = effect.color;
      ctx.globalAlpha = Math.max(0, 0.8 - k);
      ctx.lineWidth = 1;
      this.ring({ ...effect.at, z: Math.floor(effect.at.z) }, 0.3 + k * 2.4);
      ctx.stroke();
      ctx.fillStyle = '#3a3a36';
      for (let n = 0; n < 10; n++) {
        const angle = hash2(n, effect.seed) * Math.PI * 2;
        const reach = (10 + hash2(n, effect.seed, 1) * 22) * Math.sqrt(k);
        ctx.globalAlpha = Math.max(0, 0.55 - k * 0.55);
        const r = 2 + Math.round(k * 4);
        ctx.fillRect(Math.round(wx + Math.cos(angle) * reach) - r, Math.round(wy + Math.sin(angle) * reach * 0.55 - k * 18) - r, r * 2, r * 2);
      }
      ctx.restore();
      return;
    }
    if (effect.kind === 'mark') {
      // something found: rings running out over the floor of its cell, again and again, and a beam standing over it
      const fade = k < 0.8 ? 1 : (1 - k) / 0.2;
      const pulse = (effect.age * 0.9) % 1;
      ctx.save();
      ctx.strokeStyle = effect.color;
      ctx.lineWidth = 1;
      ctx.globalAlpha = (1 - pulse) * fade;
      this.ring(effect.at, 0.25 + pulse * 1.1);
      ctx.stroke();
      ctx.globalAlpha = 0.8 * fade;
      this.ring(effect.at, 0.45);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(Math.round(wx) + 0.5, wy - 4);
      ctx.lineTo(Math.round(wx) + 0.5, wy - 44);
      ctx.stroke();
      ctx.restore();
      if (effect.text) this.label(effect.text, wx, wy - 50, effect.color, fade);
      return;
    }
    if (effect.kind === 'flash') {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.imageSmoothingEnabled = true;
      ctx.globalAlpha = 1 - k;
      ctx.drawImage(atlas.glow, wx - 11, wy - 11, 22, 22);
      ctx.restore();
      return;
    }
    // bits flying out from the point: sparks go every way and fade, debris is thrown up and falls
    const count = effect.kind === 'debris' ? 12 : 7;
    ctx.fillStyle = effect.color;
    ctx.globalAlpha = 1 - k * k;
    for (let n = 0; n < count; n++) {
      const angle = hash2(n, effect.seed) * Math.PI * 2;
      const speed = 6 + hash2(n, effect.seed, 1) * 12;
      const fall = effect.kind === 'debris' ? k * k * 16 - k * 9 : 0;
      const size = effect.kind === 'debris' && n % 3 === 0 ? 2 : 1;
      ctx.fillRect(Math.round(wx + Math.cos(angle) * speed * k), Math.round(wy + Math.sin(angle) * speed * k * 0.6 + fall), size, size);
    }
    ctx.globalAlpha = 1;
  }
}

/** Draws a sprite from a cell's top corner, at its size in the game's pixels: a finer one (a marker) is drawn as
 *  large as the others, its pixels then as small as the screen's. */
function draw(ctx: CanvasRenderingContext2D, sprite: Sprite, lit: boolean, wx: number, wy: number): void {
  const picture = lit ? sprite.lit : sprite.dim;
  if (!sprite.res) ctx.drawImage(picture, wx + sprite.ox, wy + sprite.oy);
  else ctx.drawImage(picture, wx + sprite.ox, wy + sprite.oy, picture.width / sprite.res, picture.height / sprite.res);
}
