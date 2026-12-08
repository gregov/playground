import type Phaser from 'phaser';
import { COL } from '../config';

/**
 * Every picture in the game is drawn from shapes: there are no image files.
 * Each icon fits a square of side `s` centred on (cx, cy).
 */
export type IconName =
  | 'timeout'
  | 'megaphone'
  | 'rings'
  | 'ear'
  | 'target'
  | 'table'
  | 'flame'
  | 'battery'
  | 'scale'
  | 'lock'
  | 'heart'
  | 'bolt'
  | 'whistle'
  | 'pause'
  | 'play'
  | 'fast'
  | 'expand'
  | 'back'
  | 'check'
  | 'chat'
  | 'star'
  | 'swap'
  | 'speaker'
  | 'speakerOff'
  | 'note'
  | 'noteOff';

type G = Phaser.GameObjects.Graphics;
const rad = (deg: number): number => (deg * Math.PI) / 180;

function poly(g: G, cx: number, cy: number, s: number, points: [number, number][]): void {
  g.fillPoints(
    points.map(([x, y]) => ({ x: cx + x * s, y: cy + y * s })),
    true,
  );
}

export function drawIcon(g: G, name: IconName, cx: number, cy: number, s: number, color: number, alpha = 1): void {
  g.fillStyle(color, alpha);
  g.lineStyle(s * 0.1, color, alpha);
  switch (name) {
    case 'timeout': // the referee's "T"
      g.fillRoundedRect(cx - s * 0.42, cy - s * 0.4, s * 0.84, s * 0.2, s * 0.08);
      g.fillRoundedRect(cx - s * 0.1, cy - s * 0.3, s * 0.2, s * 0.72, s * 0.08);
      break;
    case 'megaphone':
      poly(g, cx, cy, s, [
        [-0.44, -0.11],
        [-0.14, -0.11],
        [0.24, -0.38],
        [0.24, 0.38],
        [-0.14, 0.11],
        [-0.44, 0.11],
      ]);
      g.fillRoundedRect(cx - s * 0.3, cy + s * 0.08, s * 0.15, s * 0.32, s * 0.05);
      g.beginPath();
      g.arc(cx + s * 0.24, cy, s * 0.2, rad(-50), rad(50));
      g.strokePath();
      break;
    case 'rings':
      g.lineStyle(s * 0.11, color, alpha);
      g.strokeCircle(cx - s * 0.16, cy, s * 0.25);
      g.strokeCircle(cx + s * 0.16, cy, s * 0.25);
      break;
    case 'ear':
      g.lineStyle(s * 0.11, color, alpha);
      g.beginPath();
      g.arc(cx + s * 0.02, cy - s * 0.1, s * 0.29, rad(165), rad(55));
      g.lineTo(cx - s * 0.02, cy + s * 0.4);
      g.strokePath();
      g.beginPath();
      g.arc(cx + s * 0.03, cy - s * 0.1, s * 0.12, rad(190), rad(70));
      g.strokePath();
      break;
    case 'target':
      g.lineStyle(s * 0.09, color, alpha);
      g.strokeCircle(cx, cy, s * 0.38);
      g.strokeCircle(cx, cy, s * 0.2);
      g.fillCircle(cx, cy, s * 0.07);
      break;
    case 'table':
      g.lineStyle(s * 0.09, color, alpha);
      g.strokeCircle(cx, cy, s * 0.19);
      for (let i = 0; i < 5; i++) {
        const a = rad(-90 + i * 72);
        g.fillCircle(cx + Math.cos(a) * s * 0.4, cy + Math.sin(a) * s * 0.4, s * 0.075);
      }
      break;
    case 'flame':
      poly(g, cx, cy, s, [
        [0.02, -0.46],
        [0.16, -0.2],
        [0.32, 0.06],
        [0.25, 0.32],
        [0, 0.46],
        [-0.25, 0.32],
        [-0.32, 0.06],
        [-0.2, -0.12],
        [-0.08, -0.02],
      ]);
      break;
    case 'battery':
      g.lineStyle(s * 0.08, color, alpha);
      g.strokeRoundedRect(cx - s * 0.42, cy - s * 0.22, s * 0.74, s * 0.44, s * 0.08);
      g.fillRect(cx + s * 0.34, cy - s * 0.1, s * 0.09, s * 0.2);
      g.fillRoundedRect(cx - s * 0.34, cy - s * 0.14, s * 0.42, s * 0.28, s * 0.04);
      break;
    case 'scale':
      g.fillRect(cx - s * 0.04, cy - s * 0.36, s * 0.08, s * 0.7);
      g.fillRect(cx - s * 0.4, cy - s * 0.32, s * 0.8, s * 0.08);
      g.fillRoundedRect(cx - s * 0.2, cy + s * 0.32, s * 0.4, s * 0.1, s * 0.04);
      for (const side of [-1, 1]) {
        g.beginPath();
        g.arc(cx + side * s * 0.32, cy - s * 0.04, s * 0.15, 0, Math.PI);
        g.fillPath();
      }
      break;
    case 'lock':
      g.fillRoundedRect(cx - s * 0.27, cy - s * 0.06, s * 0.54, s * 0.44, s * 0.08);
      g.lineStyle(s * 0.1, color, alpha);
      g.beginPath();
      g.arc(cx, cy - s * 0.08, s * 0.17, Math.PI, 0);
      g.strokePath();
      break;
    case 'heart':
      g.fillCircle(cx - s * 0.17, cy - s * 0.1, s * 0.2);
      g.fillCircle(cx + s * 0.17, cy - s * 0.1, s * 0.2);
      g.fillTriangle(cx - s * 0.35, cy - s * 0.01, cx + s * 0.35, cy - s * 0.01, cx, cy + s * 0.4);
      break;
    case 'bolt':
      poly(g, cx, cy, s, [
        [0.12, -0.46],
        [-0.28, 0.06],
        [-0.03, 0.06],
        [-0.12, 0.46],
        [0.28, -0.08],
        [0.03, -0.08],
      ]);
      break;
    case 'whistle':
      g.fillCircle(cx - s * 0.1, cy + s * 0.08, s * 0.27);
      g.fillRoundedRect(cx - s * 0.1, cy - s * 0.19, s * 0.54, s * 0.21, s * 0.05);
      g.fillStyle(COL.bgDeep, 0.55 * alpha);
      g.fillCircle(cx - s * 0.1, cy + s * 0.08, s * 0.1);
      break;
    case 'pause':
      g.fillRoundedRect(cx - s * 0.28, cy - s * 0.32, s * 0.2, s * 0.64, s * 0.05);
      g.fillRoundedRect(cx + s * 0.08, cy - s * 0.32, s * 0.2, s * 0.64, s * 0.05);
      break;
    case 'play':
      g.fillTriangle(cx - s * 0.22, cy - s * 0.34, cx - s * 0.22, cy + s * 0.34, cx + s * 0.34, cy);
      break;
    case 'fast':
      g.fillTriangle(cx - s * 0.4, cy - s * 0.3, cx - s * 0.4, cy + s * 0.3, cx + s * 0.02, cy);
      g.fillTriangle(cx, cy - s * 0.3, cx, cy + s * 0.3, cx + s * 0.42, cy);
      break;
    case 'expand': {
      g.lineStyle(s * 0.11, color, alpha);
      const a = s * 0.36;
      const b = s * 0.14;
      for (const [sx, sy] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ]) {
        g.beginPath();
        g.moveTo(cx + sx * a, cy + sy * b);
        g.lineTo(cx + sx * a, cy + sy * a);
        g.lineTo(cx + sx * b, cy + sy * a);
        g.strokePath();
      }
      break;
    }
    case 'back':
      g.lineStyle(s * 0.12, color, alpha);
      g.beginPath();
      g.moveTo(cx + s * 0.02, cy - s * 0.3);
      g.lineTo(cx - s * 0.28, cy);
      g.lineTo(cx + s * 0.02, cy + s * 0.3);
      g.strokePath();
      g.lineBetween(cx - s * 0.26, cy, cx + s * 0.34, cy);
      break;
    case 'check':
      g.lineStyle(s * 0.14, color, alpha);
      g.beginPath();
      g.moveTo(cx - s * 0.3, cy + s * 0.02);
      g.lineTo(cx - s * 0.08, cy + s * 0.24);
      g.lineTo(cx + s * 0.32, cy - s * 0.22);
      g.strokePath();
      break;
    case 'chat':
      g.fillRoundedRect(cx - s * 0.4, cy - s * 0.34, s * 0.8, s * 0.52, s * 0.14);
      g.fillTriangle(cx - s * 0.2, cy + s * 0.14, cx - s * 0.02, cy + s * 0.14, cx - s * 0.24, cy + s * 0.4);
      break;
    case 'swap': // two arrows passing each other: a change of player
      for (const dir of [-1, 1]) {
        const y = cy + dir * s * 0.17;
        g.fillRect(cx - s * 0.3, y - s * 0.05, s * 0.6, s * 0.1);
        const tip = cx + dir * s * 0.42;
        g.fillTriangle(tip, y, tip - dir * s * 0.2, y - s * 0.17, tip - dir * s * 0.2, y + s * 0.17);
      }
      break;
    case 'speaker':
    case 'speakerOff':
      g.fillRect(cx - s * 0.4, cy - s * 0.13, s * 0.18, s * 0.26);
      poly(g, cx, cy, s, [
        [-0.24, -0.13],
        [0.02, -0.36],
        [0.02, 0.36],
        [-0.24, 0.13],
      ]);
      if (name === 'speaker') {
        g.lineStyle(s * 0.08, color, alpha);
        for (const r of [0.17, 0.32]) {
          g.beginPath();
          g.arc(cx + s * 0.04, cy, s * r, rad(-50), rad(50));
          g.strokePath();
        }
      } else {
        g.lineStyle(s * 0.09, color, alpha);
        g.lineBetween(cx + s * 0.16, cy - s * 0.15, cx + s * 0.42, cy + s * 0.15);
        g.lineBetween(cx + s * 0.16, cy + s * 0.15, cx + s * 0.42, cy - s * 0.15);
      }
      break;
    case 'note':
    case 'noteOff':
      g.fillEllipse(cx - s * 0.2, cy + s * 0.27, s * 0.3, s * 0.22);
      g.fillEllipse(cx + s * 0.24, cy + s * 0.17, s * 0.3, s * 0.22);
      g.fillRect(cx - s * 0.08, cy - s * 0.34, s * 0.08, s * 0.62);
      g.fillRect(cx + s * 0.36, cy - s * 0.44, s * 0.08, s * 0.62);
      poly(g, cx, cy, s, [
        [-0.08, -0.34],
        [0.44, -0.44],
        [0.44, -0.3],
        [-0.08, -0.2],
      ]);
      if (name === 'noteOff') {
        g.lineStyle(s * 0.1, COL.bgDeep, alpha);
        g.lineBetween(cx - s * 0.46, cy - s * 0.46, cx + s * 0.46, cy + s * 0.46);
        g.lineStyle(s * 0.08, color, alpha);
        g.lineBetween(cx - s * 0.42, cy - s * 0.42, cx + s * 0.42, cy + s * 0.42);
      }
      break;
    case 'star': {
      const points: [number, number][] = [];
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? 0.46 : 0.2;
        const a = rad(-90 + i * 36);
        points.push([Math.cos(a) * r, Math.sin(a) * r]);
      }
      poly(g, cx, cy, s, points);
      break;
    }
  }
}

/** A volleyball seen from above: yellow with blue swirls. */
export function drawBall(g: G, x: number, y: number, r: number): void {
  g.fillStyle(0xffd23f, 1);
  g.fillCircle(x, y, r);
  g.lineStyle(r * 0.34, 0x2456d6, 1);
  for (let i = 0; i < 3; i++) {
    const a = rad(i * 120 + 20);
    g.beginPath();
    g.arc(x + Math.cos(a) * r * 0.95, y + Math.sin(a) * r * 0.95, r * 1.05, a + Math.PI - 0.62, a + Math.PI + 0.62);
    g.strokePath();
  }
  g.lineStyle(Math.max(1, r * 0.14), 0x0a0e27, 0.55);
  g.strokeCircle(x, y, r);
}

export type Mood = 'happy' | 'ok' | 'low';

export function moodOf(morale: number): Mood {
  return morale >= 65 ? 'happy' : morale >= 40 ? 'ok' : 'low';
}

export const MOOD_COLOR: Record<Mood, number> = { happy: COL.mint, ok: COL.gold, low: COL.red };

/** A small face that shows a player's morale at a glance. */
export function drawFace(g: G, cx: number, cy: number, r: number, mood: Mood): void {
  g.fillStyle(COL.bgDeep, 1);
  g.fillCircle(cx, cy, r + 1.5);
  g.fillStyle(MOOD_COLOR[mood], 1);
  g.fillCircle(cx, cy, r);
  g.fillStyle(COL.bgDeep, 1);
  g.fillCircle(cx - r * 0.36, cy - r * 0.2, r * 0.15);
  g.fillCircle(cx + r * 0.36, cy - r * 0.2, r * 0.15);
  g.lineStyle(Math.max(1.2, r * 0.18), COL.bgDeep, 1);
  g.beginPath();
  if (mood === 'happy') g.arc(cx, cy + r * 0.02, r * 0.5, rad(25), rad(155));
  else if (mood === 'low') g.arc(cx, cy + r * 0.72, r * 0.45, rad(215), rad(325));
  else {
    g.moveTo(cx - r * 0.4, cy + r * 0.34);
    g.lineTo(cx + r * 0.4, cy + r * 0.34);
  }
  g.strokePath();
}
