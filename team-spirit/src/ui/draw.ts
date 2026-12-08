import Phaser from 'phaser';
import { COL, FONT, H, RES, W, css } from '../config';

export interface TextOpts {
  size?: number;
  color?: number;
  weight?: string;
  italic?: boolean;
  wrap?: number;
  align?: 'left' | 'center' | 'right';
  /** Origin, 0 to 1. */
  ox?: number;
  oy?: number;
  /** Letter spacing in px, for small capital labels. */
  spacing?: number;
  lineGap?: number;
}

/** A text object in the game's typeface, rendered at the canvas's real pixel density. */
export function txt(scene: Phaser.Scene, x: number, y: number, text: string, o: TextOpts = {}): Phaser.GameObjects.Text {
  const style: Phaser.Types.GameObjects.Text.TextStyle = {
    fontFamily: FONT,
    fontSize: `${o.size ?? 18}px`,
    fontStyle: `${o.italic ? 'italic ' : ''}${o.weight ?? '600'}`,
    color: css(o.color ?? COL.ink),
    align: o.align ?? 'left',
    resolution: RES,
  };
  if (o.wrap) style.wordWrap = { width: o.wrap };
  if (o.lineGap) style.lineSpacing = o.lineGap;
  const object = scene.add.text(x, y, text, style).setOrigin(o.ox ?? 0, o.oy ?? 0);
  if (o.spacing) object.setLetterSpacing(o.spacing);
  return object;
}

export interface PanelOpts {
  fill?: number;
  alpha?: number;
  radius?: number;
  stroke?: number;
  strokeAlpha?: number;
  strokeWidth?: number;
}

export function paintPanel(g: Phaser.GameObjects.Graphics, x: number, y: number, w: number, h: number, o: PanelOpts = {}): void {
  const radius = Math.min(o.radius ?? 14, w / 2, h / 2);
  g.fillStyle(o.fill ?? COL.panel, o.alpha ?? 1);
  g.fillRoundedRect(x, y, w, h, radius);
  if (o.stroke !== undefined) {
    g.lineStyle(o.strokeWidth ?? 2, o.stroke, o.strokeAlpha ?? 1);
    g.strokeRoundedRect(x, y, w, h, radius);
  }
}

export function panel(scene: Phaser.Scene, x: number, y: number, w: number, h: number, o: PanelOpts = {}): Phaser.GameObjects.Graphics {
  const g = scene.add.graphics();
  paintPanel(g, x, y, w, h, o);
  return g;
}

const leaving = new WeakSet<Phaser.Scene>();

/** Call first in every scene's create(): zooms the camera so the scene can work in W×H design units. */
export function setupScene(scene: Phaser.Scene, fade = true): void {
  leaving.delete(scene);
  const camera = scene.cameras.main;
  camera.setZoom(RES);
  camera.centerOn(W / 2, H / 2);
  if (fade) camera.fadeIn(240, 16, 21, 54);
}

/** Fade out, then start another scene. Ignores repeat calls while the fade is running. */
export function goTo(scene: Phaser.Scene, key: string, data?: object): void {
  if (leaving.has(scene)) return;
  leaving.add(scene);
  const camera = scene.cameras.main;
  camera.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => scene.scene.start(key, data));
  camera.fadeOut(220, 16, 21, 54);
}

/** The shared backdrop: deep blue with a few soft shapes, so no scene sits on a flat colour. */
export function backdrop(scene: Phaser.Scene): Phaser.GameObjects.Graphics {
  const g = scene.add.graphics();
  g.fillStyle(COL.bg, 1);
  g.fillRect(-40, -40, W + 80, H + 80);
  g.fillStyle(COL.violet, 0.1);
  g.fillCircle(W * 0.86, H * 0.08, 300);
  g.fillStyle(COL.sky, 0.06);
  g.fillCircle(W * 0.08, H * 0.96, 340);
  g.fillStyle(COL.coral, 0.05);
  g.fillCircle(W * 0.55, H * 1.1, 260);
  g.lineStyle(2, COL.ink, 0.035);
  for (let x = -H; x < W; x += 56) g.lineBetween(x, H + 20, x + H + 40, -20);
  return g;
}

/** A dark sheet over the whole scene that also swallows clicks, for modals. */
export function scrim(scene: Phaser.Scene, alpha = 0.72): Phaser.GameObjects.Rectangle {
  return scene.add.rectangle(W / 2, H / 2, W + 80, H + 80, COL.bgDeep, alpha).setInteractive();
}

/** A small rounded label, e.g. a trait or a style. Returns the container and its width. */
export function chip(
  scene: Phaser.Scene,
  x: number,
  y: number,
  label: string,
  o: { color: number; size?: number; filled?: boolean; padX?: number; h?: number } = { color: COL.ink },
): { box: Phaser.GameObjects.Container; width: number } {
  const size = o.size ?? 13;
  const h = o.h ?? size + 10;
  const text = txt(scene, 0, h / 2, label, { size, weight: '700', color: o.filled ? COL.bgDeep : o.color, oy: 0.5 });
  const padX = o.padX ?? 9;
  const width = Math.ceil(text.width) + padX * 2;
  text.setX(padX);
  const g = scene.add.graphics();
  if (o.filled) {
    g.fillStyle(o.color, 1);
    g.fillRoundedRect(0, 0, width, h, h / 2);
  } else {
    g.fillStyle(o.color, 0.14);
    g.fillRoundedRect(0, 0, width, h, h / 2);
    g.lineStyle(1.5, o.color, 0.7);
    g.strokeRoundedRect(0, 0, width, h, h / 2);
  }
  const box = scene.add.container(x, y, [g, text]);
  return { box, width };
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/**
 * Make a container clickable over a rectangle given in its own coordinates.
 * Always use this (never an invisible Zone): see the note on Button in widgets.ts.
 */
export function makeHit(target: Phaser.GameObjects.Container, x: number, y: number, w: number, h: number): void {
  target.setInteractive({
    hitArea: new Phaser.Geom.Rectangle(x, y, w, h),
    hitAreaCallback: Phaser.Geom.Rectangle.Contains,
    useHandCursor: true,
  });
}
