/* Behind the title: the camera drifting slowly over a town, by day or by night, all of it in view. Nobody is
 * there and nothing moves, so it needs no AI: the first step of an attract mode. */

import { openBattle, type Battle } from '../engine/actions.ts';
import { missionFor } from '../engine/mission.ts';
import { Camera } from '../render/camera.ts';
import { cellToWorld } from '../render/iso.ts';
import { Renderer } from '../render/renderer.ts';
import type { Atlas } from '../render/sprites.ts';

export class TitleTown {
  private readonly camera = new Camera();
  private readonly renderer: Renderer;
  private battle: Battle | null = null;
  private time = 0;

  constructor(canvas: HTMLCanvasElement, atlas: Atlas) {
    this.renderer = new Renderer(canvas, atlas, this.camera);
  }

  /** Has the town been grown yet? Until then the globe turns behind the title. */
  get ready(): boolean {
    return this.battle !== null;
  }

  /** Grows a town of its own, at random, lit for the day or the night. A few milliseconds. */
  grow(seed: number): void {
    const night = (seed & 1) === 1;
    const { mission, rng } = missionFor(seed, [], { warders: 0, skitters: 0 }, { site: { terrain: 'town', night } });
    const battle = openBattle({ version: 5, rng, mission });
    mission.map.explored.fill(7);   // all of it known and in sight: floors and both walls of every cell
    battle.sight.visible.fill(7);
    this.camera.fit(mission.map);
    this.battle = battle;
  }

  frame(dt: number): void {
    const battle = this.battle;
    if (!battle) return;
    this.time += dt;
    this.renderer.resize();
    const { map } = battle.game.mission;
    const camera = this.camera;
    camera.scale = Math.max(2, Math.round((globalThis.devicePixelRatio || 1) * 2));
    // round the middle of the site, slowly, a little more across than up and down
    const [cx, cy] = cellToWorld(map.w / 2, map.h / 2, 0);
    const [left] = cellToWorld(0, map.h, 0);
    const [right] = cellToWorld(map.w, 0, 0);
    const reach = (right - left) * 0.14;
    camera.x = cx + reach * Math.sin(this.time * 0.05);
    camera.y = cy + reach * 0.4 * Math.sin(this.time * 0.037 + 1);
    this.renderer.draw({
      battle,
      time: this.time,
      hover: null,
      hoverOk: false,
      reach: null,
      plan: null,
      walk: null,
      aim: null,
      tracers: [],
      effects: [],
    });
  }
}
