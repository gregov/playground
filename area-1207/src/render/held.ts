/* What an operative holds, drawn over the body: the thing in the right hand and the thing in the left, each as the
 * picture of it lying on the ground, set where that hand is for the way the operative faces. The body's art has empty
 * hands; nothing here is drawn from a sheet of its own.
 *
 * The camera looks from the south-east (iso.ts), so a facing is a direction on the ground, and the hands are put in
 * the ground's own terms: to the right of the facing and a little ahead of the body. Seen from here a hand on the far
 * side is behind the body, and what it holds is drawn before the body, so that the body covers it. */

import type { Dir, Item, ItemKind } from '../state/types.ts';
import type { Atlas } from './sprites.ts';
import type { Sprite } from './pix.ts';
import { HALF_H, HALF_W } from './iso.ts';

/** Grid direction of each facing, as (dx, dy) with y running south: 0 north, then clockwise. */
const AHEAD: readonly (readonly [number, number])[] = [
  [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1],
];

/** How far to the side of the body's middle a hand is, and how far ahead of it, in cells. */
const SIDE = 0.19;
const FORWARD = 0.1;
/** How far down the sprite the hands are, standing and kneeling (a fraction of its height). */
const HIP = 0.6;
const HIP_KNEELING = 0.66;
/** How far, at least, a hand behind the body is from its middle, in pixels, so that what it holds is not all hidden. */
const PEEK = 9;

/** What is carried as a long thing, pointing the way the operative faces; everything else is held upright. */
const LONG: ReadonlySet<ItemKind> = new Set<ItemKind>([
  'sidearm', 'carbine', 'heavyGun', 'launcher', 'beamer', 'needler', 'lance', 'baton', 'rocket',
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

/** Where the right and the left hand are, for a body sprite `w` by `h` facing `facing`. */
export function hands(facing: Dir, w: number, h: number, kneeling: boolean): [Hand, Hand] {
  const [dx, dy] = AHEAD[facing]!;
  const n = Math.hypot(dx, dy);
  const fx = dx / n;
  const fy = dy / n;
  // to the right of the facing: north's right is east
  const rx = -fy;
  const ry = fx;
  const hand = (side: 1 | -1): Hand => {
    const gx = rx * SIDE * side + fx * FORWARD;
    const gy = ry * SIDE * side + fy * FORWARD;
    const behind = gx + gy < 0;
    // a hand on the far side is behind the body: it is put out far enough to the side that what it holds shows
    let across = (gx - gy) * HALF_W;
    if (behind && Math.abs(across) < PEEK) across = (across < 0 || (across === 0 && side === 1) ? -1 : 1) * PEEK;
    return {
      x: w / 2 + across,
      y: h * (kneeling ? HIP_KNEELING : HIP) + (gx + gy) * HALF_H,
      behind,
      ahead: [fx - fy, (fx + fy) / 2],
    };
  };
  return [hand(1), hand(-1)];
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

/** One thing in one hand. */
function drawOne(ctx: CanvasRenderingContext2D, atlas: Atlas, item: Item, hand: Hand, x: number, y: number): void {
  const s: Sprite = atlas.lying(item.kind);
  const w = s.lit.width;
  const h = s.lit.height;
  if (!LONG.has(item.kind)) {
    // upright, resting in the palm
    ctx.drawImage(s.lit, Math.round(x + hand.x - w / 2), Math.round(y + hand.y - h / 2 - 1));
    return;
  }
  const a = aim(hand.ahead);
  ctx.save();
  ctx.translate(Math.round(x + hand.x), Math.round(y + hand.y));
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

/** What an operative holds, for the part of the figure drawn before the body (the far hand) or after it.
 *  `x` and `y` are where the body sprite's top-left corner is drawn. */
export function drawHeld(
  ctx: CanvasRenderingContext2D, atlas: Atlas, unit: { facing: Dir; kneeling: boolean; hands: readonly (Item | null)[] },
  body: Sprite, x: number, y: number, pass: 'behind' | 'front',
): void {
  if (!atlas.bareHands) return;
  const spots = hands(unit.facing, body.lit.width, body.lit.height, unit.kneeling);
  spots.forEach((spot, n) => {
    const item = unit.hands[n];
    if (item && spot.behind === (pass === 'behind')) drawOne(ctx, atlas, item, spot, x, y);
  });
}
