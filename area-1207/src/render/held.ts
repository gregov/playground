/* What an operative holds, drawn over the body: the thing in the right hand and the thing in the left, each as the
 * picture of it lying on the ground, set where that hand is for the way the operative faces. The body's art has empty
 * hands; nothing here is drawn from a sheet of its own.
 *
 * The hand whose item the orders use holds a gun in a firing grip: the body is then the one with that arm raised
 * (operative-ready), and the gun is drawn in the raised hand, pointing the way the operative faces. The other hand
 * hangs at the side, and what it holds hangs there.
 *
 * The camera looks from the south-east (iso.ts), so a facing is a direction on the ground, and the hands are put in
 * the ground's own terms: to the right of the facing and a little ahead of the body. Seen from here a hand on the far
 * side is behind the body, and what it holds is drawn before the body, so that the body covers it. */

import type { Dir, Item, ItemKind } from '../state/types.ts';
import type { Atlas } from './sprites.ts';
import type { Sprite } from './pix.ts';
import { HALF_H, HALF_W } from './iso.ts';
import { GRIPS } from './grips.ts';

/** Grid direction of each facing, as (dx, dy) with y running south: 0 north, then clockwise. */
const AHEAD: readonly (readonly [number, number])[] = [
  [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1],
];

/** How far to the side of the body's middle a hanging hand is, and how far ahead of it, in cells. */
const SIDE = 0.19;
const FORWARD = 0.1;
/** How far down the sprite the hanging hands are, standing and kneeling (a fraction of its height). */
const HIP = 0.6;
const HIP_KNEELING = 0.66;
/** How far, at least, a hand behind the body is from its middle, in pixels, so that what it holds is not all hidden. */
const PEEK = 9;
/** A gun hanging at the side is drawn this far (a fraction) from the hand towards the body's middle, this many pixels
 *  higher, and its middle this far (a fraction of its length) ahead of the grip. */
const PULL = 0.5;
const RAISE = 3;
const AHEAD_OF_GRIP = 0.12;
/** A gun in a firing grip: its middle is this far ahead of the grip, as a fraction of its length. */
const AHEAD_IN_GRIP = 0.3;

/** What is carried as a long thing, pointing the way the operative faces; everything else is held upright. */
const LONG: ReadonlySet<ItemKind> = new Set<ItemKind>([
  'sidearm', 'carbine', 'heavyGun', 'launcher', 'beamer', 'needler', 'lance', 'baton', 'rocket',
]);
/** What is held in a firing grip when it is the active hand's. */
const READY: ReadonlySet<ItemKind> = new Set<ItemKind>([
  'sidearm', 'carbine', 'heavyGun', 'launcher', 'beamer', 'needler', 'lance', 'baton',
]);

export interface Hand {
  /** Where the hand is, from the sprite's top-left corner. */
  x: number;
  y: number;
  /** On the far side of the body: what it holds is drawn first. */
  behind: boolean;
  /** Which way the operative faces on the screen. */
  ahead: readonly [number, number];
}

/** The way the operative faces, and to the right of it (north's right is east), as unit vectors on the ground. */
function frame(facing: Dir): { fx: number; fy: number; rx: number; ry: number } {
  const [dx, dy] = AHEAD[facing]!;
  const n = Math.hypot(dx, dy);
  const fx = dx / n;
  const fy = dy / n;
  return { fx, fy, rx: -fy, ry: fx };
}

/** Where the right and the left hand hang, for a body sprite `h` tall with its feet `middle` pixels from its left edge,
 *  facing `facing`. */
export function hands(facing: Dir, middle: number, h: number, kneeling: boolean): [Hand, Hand] {
  const { fx, fy, rx, ry } = frame(facing);
  const hand = (side: 1 | -1): Hand => {
    const gx = rx * SIDE * side + fx * FORWARD;
    const gy = ry * SIDE * side + fy * FORWARD;
    const behind = gx + gy < 0;
    // a hand on the far side is behind the body: it is put out far enough to the side that what it holds shows
    let across = (gx - gy) * HALF_W;
    if (behind && Math.abs(across) < PEEK) across = (across < 0 || (across === 0 && side === 1) ? -1 : 1) * PEEK;
    return {
      x: middle + across,
      y: h * (kneeling ? HIP_KNEELING : HIP) + (gx + gy) * HALF_H,
      behind,
      ahead: [fx - fy, (fx + fy) / 2],
    };
  };
  return [hand(1), hand(-1)];
}

/** Where the hand raised in a firing grip is, as the art has it (grips.ts): for the right hand the picture's own, for the
 *  left the right's seen in a mirror, which is the picture of the facing the mirror puts it in, turned about. Facing
 *  away the raised arm is behind the body. */
export function grip(facing: Dir, row: number, middle: number, h: number, hand: 0 | 1): Hand {
  const { fx, fy } = frame(facing);
  const [across, up] = GRIPS[row]![hand === 0 ? facing : (((6 - facing) % 8) + 8) % 8]!;
  return { x: middle + (hand === 0 ? across : -across), y: h - up, behind: facing === 7, ahead: [fx - fy, (fx + fy) / 2] };
}

/** The hand whose item is held in a firing grip, if its item is a gun: the body is then the one with that arm raised. */
export function readyHand(unit: { hand: 0 | 1; hands: readonly (Item | null)[] }): 0 | 1 | null {
  const item = unit.hands[unit.hand];
  return item && READY.has(item.kind) ? unit.hand : null;
}

/* A long thing lies on the ground along the map's "/" axis, its muzzle up and to the right. Turned about, or flipped,
 * it lies along each of the four axes with no pixel changed; the other four facings are the nearest of those, turned the
 * rest of the way. */
const LYING = Math.atan2(-0.5, 1);
const WAYS: readonly { flipX: boolean; flipY: boolean; angle: number }[] = [
  { flipX: false, flipY: false, angle: LYING },
  { flipX: false, flipY: true, angle: -LYING },
  { flipX: true, flipY: false, angle: Math.PI - LYING },
  { flipX: true, flipY: true, angle: Math.PI + LYING },
];

/** The ways a long thing is turned to point along `ahead` on the screen: the flips, the turn and the shortening
 *  (a thing pointing at or away from the camera is seen end on). */
export function aim(ahead: readonly [number, number]): { flipX: boolean; flipY: boolean; turn: number; squash: number } {
  const target = Math.atan2(ahead[1], ahead[0]);
  const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
  let best = WAYS[0]!;
  for (const way of WAYS) if (Math.abs(wrap(target - way.angle)) < Math.abs(wrap(target - best.angle))) best = way;
  const length = Math.hypot(ahead[0], ahead[1]);
  return { flipX: best.flipX, flipY: best.flipY, turn: wrap(target - best.angle), squash: Math.min(1, length / Math.hypot(1, 0.5)) };
}

/** One thing in one hand. `middle` is where the body's feet are, across the body sprite; `held` is a hand raised in a
 *  firing grip, with its gun. */
function drawOne(ctx: CanvasRenderingContext2D, atlas: Atlas, item: Item, hand: Hand, x: number, y: number, middle: number, held: boolean): void {
  const s: Sprite = atlas.lying(item.kind);
  const w = s.lit.width;
  const h = s.lit.height;
  if (!LONG.has(item.kind)) {
    // upright, resting in the palm
    ctx.drawImage(s.lit, Math.round(x + hand.x - w / 2), Math.round(y + hand.y - h / 2 - 1));
    return;
  }
  const a = aim(hand.ahead);
  // a gun in a firing grip has the hand at its rear and runs on ahead of it. One at the side is held in, not out: its
  // grip is drawn nearer the body than the hand that hangs there, a little higher, the barrel running on ahead of it
  const at = held || hand.behind ? hand.x : hand.x + (middle - hand.x) * PULL;
  const up = held ? 0 : RAISE;
  const length = Math.hypot(hand.ahead[0], hand.ahead[1]) || 1;
  const reach = Math.max(w, h) * (held ? AHEAD_IN_GRIP : AHEAD_OF_GRIP) * a.squash;
  ctx.save();
  ctx.translate(Math.round(x + at + (hand.ahead[0] / length) * reach), Math.round(y + hand.y - up + (hand.ahead[1] / length) * reach));
  if (Math.abs(a.turn) > 1e-6 || a.squash < 1) {
    // turned and shortened about its own long axis
    const way = WAYS.find((v) => v.flipX === a.flipX && v.flipY === a.flipY)!;
    ctx.rotate(way.angle + a.turn);
    ctx.scale(a.squash, 1);
    ctx.rotate(-way.angle);
  }
  ctx.scale(a.flipX ? -1 : 1, a.flipY ? -1 : 1);
  ctx.drawImage(s.lit, -w / 2, -h / 2);
  ctx.restore();
}

/** The body of an operative drawn, with the hand raised in it if there is one, and the row of the sheet it is from. */
export interface Body { sprite: Sprite; ready: 0 | 1 | null; row: number }

export function bodyOf(
  atlas: Atlas, unit: { facing: Dir; kneeling: boolean; hand: 0 | 1; hands: readonly (Item | null)[] }, accent: number, frameNo: number,
): Body {
  const row = unit.kneeling ? 3 : frameNo;
  const hand = atlas.bareHands ? readyHand(unit) : null;
  const ready = hand === null ? null : atlas.ready(accent, unit.facing, unit.kneeling, frameNo, hand);
  if (ready) return { sprite: ready, ready: hand, row };
  return { sprite: atlas.unit(accent, unit.facing, unit.kneeling, frameNo), ready: null, row };
}

/** What an operative holds, for the part of the figure drawn before the body (the far hand) or after it.
 *  `x` and `y` are where the body sprite's top-left corner is drawn. */
export function drawHeld(
  ctx: CanvasRenderingContext2D, atlas: Atlas, unit: { facing: Dir; kneeling: boolean; hands: readonly (Item | null)[] },
  body: Body, x: number, y: number, pass: 'behind' | 'front',
): void {
  if (!atlas.bareHands) return;
  // the body is placed by its feet: that is where its middle is, whatever sticks out of its side
  const middle = -body.sprite.ox;
  const h = body.sprite.lit.height;
  hands(unit.facing, middle, h, unit.kneeling).forEach((spot, n) => {
    const item = unit.hands[n];
    if (!item) return;
    if (n === body.ready) {
      const raised = grip(unit.facing, body.row, middle, h, n as 0 | 1);
      if (raised.behind === (pass === 'behind')) drawOne(ctx, atlas, item, raised, x, y, middle, true);
    } else if (spot.behind === (pass === 'behind')) drawOne(ctx, atlas, item, spot, x, y, middle, false);
  });
}
