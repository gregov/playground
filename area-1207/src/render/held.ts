/* What an operative holds, drawn over the body: the thing in the right hand and the thing in the left, each as the
 * picture of it lying on the ground, set where that hand is for the way the operative faces. The body's art has empty
 * hands; nothing here is drawn from a sheet of its own.
 *
 * The hand whose item the orders use holds a gun in a firing grip: the body is then the one with that arm raised
 * (operative-ready), and the gun is drawn in the raised hand, pointing the way the operative faces. The other hand
 * hangs at the side, and what it holds hangs there.
 *
 * What is held is set in three steps, each of which is the pose editor's record (poses.ts) where there is one and
 * otherwise the rules below: where the hand is in the picture of the body, and whether what it holds is in front of the body
 * or behind (unless the kind of thing is always in front, or always behind); which point of the thing's picture is in the
 * hand; and the angle it points at, for each facing.
 *
 * The camera looks from the south-east (iso.ts), so a facing is a direction on the ground, and the hands are put in
 * the ground's own terms: to the right of the facing and a little ahead of the body. Seen from here a hand on the far
 * side is behind the body, and what it holds is drawn before the body, so that the body covers it. */

import type { Dir, Figure, Item, ItemKind } from '../state/types.ts';
import type { Atlas } from './sprites.ts';
import type { Sprite } from './pix.ts';
import { HALF_H, HALF_W } from './iso.ts';
import { GRIPS } from './grips.ts';
import {
  type Aim, type GripPoint, type HandSpot, type Mode, type PoseTable,
  aimFor, groupOf, gripPointOf, handFor, layerOf, mirrorAim, mirrorFacing, mirrorSpot, shiftFor, wrap,
} from './pose.ts';
import { POSES } from './poses.ts';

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

/** What is carried as a long thing, pointing the way the operative faces; everything else is held upright. */
const LONG: ReadonlySet<ItemKind> = new Set<ItemKind>([
  'sidearm', 'carbine', 'heavyGun', 'launcher', 'beamer', 'needler', 'lance', 'baton', 'rocket',
]);
/** What is held in a firing grip when it is the active hand's. */
const READY: ReadonlySet<ItemKind> = new Set<ItemKind>([
  'sidearm', 'carbine', 'heavyGun', 'launcher', 'beamer', 'needler', 'lance', 'baton',
]);

/** What can be held in a firing grip, for the editor to list. */
export const READY_KINDS: ItemKind[] = [...READY];

/** Whether a thing is held pointing, as a gun is: it has a muzzle, and an angle; the rest are held upright. */
export const isLong = (kind: ItemKind): boolean => LONG.has(kind);

/** The angle a long thing makes in its picture on the ground, which lies along the map's "/" axis, its muzzle up and to the
 *  right (degrees, 0 to the right, 90 down). */
export const LYING = (Math.atan2(-0.5, 1) * 180) / Math.PI;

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

/** Whether the art can raise this hand in this facing. Facing up-left (6) the right arm is on the far side, behind the
 *  body, and the sheet draws the near arm, the left, in its place; so the right hand cannot be raised there, nor the left
 *  facing up-right (0), the same turned about. Those two have both arms down and the gun in the hand where it belongs, on
 *  the far side, set as one that hangs. */
export function raisable(facing: Dir, hand: 0 | 1): boolean {
  return !((hand === 0 && facing === 6) || (hand === 1 && facing === 0));
}

/** The hand whose item is held in a firing grip, if its item is a gun: the body is then the one with that arm raised. */
export function readyHand(unit: { facing: Dir; hand: 0 | 1; hands: readonly (Item | null)[] }): 0 | 1 | null {
  const item = unit.hands[unit.hand];
  return item && READY.has(item.kind) && raisable(unit.facing, unit.hand) ? unit.hand : null;
}

/* ---------- the rules, where the editor has recorded nothing ---------- */

/** Where the right hand is in the body, facing `facing` (as that picture has it): the raised hand where grips.ts measured
 *  it, the hanging hand where the model puts it; for a body `h` tall with its feet `middle` from its left edge. */
export function defaultSpot(mode: Mode, facing: Dir, row: number, middle: number, h: number): HandSpot {
  if (mode === 'ready') {
    const [across, up] = GRIPS[row]![facing]!;
    return { across, up, behind: facing === 7 };
  }
  const hand = hands(facing, middle, h, row === 3)[0];
  return { across: hand.x - middle, up: h - hand.y, behind: hand.behind };
}

/** The angle a thing points at, facing `facing`: the way the operative faces, on the screen. */
export function defaultAim(facing: Dir): Aim {
  const { fx, fy } = frame(facing);
  const ax = fx - fy;
  const ay = (fx + fy) / 2;
  // a thing pointing at or away from the camera is seen end on
  const squash = Math.hypot(ax, ay) / Math.hypot(1, 0.5);
  return { angle: Math.round((Math.atan2(ay, ax) * 180) / Math.PI * 2) / 2, mirror: ax < -1e-9, scale: squash < 1 ? 0.75 : 1 };
}

/** Where a point of a thing's picture lies on the picture itself, from its top left corner, in the game's pixels. A grip is
 *  given on the picture of the thing as it was first drawn, one of the game's pixels to a pixel, with an outline of one of them
 *  round it; a picture drawn finer (`res` of its own pixels to one of the game's) has an outline of one of its own, so the
 *  point is the same distance from the thing, not from the edge of its picture. */
export const onPicture = (point: number, res: number): number => point - 1 + 1 / res;

/** The point of a thing's picture that is in the hand, where nothing is recorded: its middle. */
export function defaultGrip(atlas: Atlas, kind: ItemKind): GripPoint {
  const s = atlas.lying(kind);
  const res = s.res ?? 1;
  // (the thing is the picture but for its outline, which is a pixel of the picture's all round)
  return {
    x: (s.lit.width - 2) / (2 * res) + 1, y: (s.lit.height - 2) / (2 * res) + 1,
    angle: LONG.has(kind) ? Math.round(LYING * 2) / 2 : 0,
  };
}

/* ---------- bodies ---------- */

/** The body of an operative or an investigator drawn, with the hand raised in it if there is one, the row of the sheet
 *  it is from, and which of the two it is (each has its own record of where the hands are). */
export interface Body { sprite: Sprite; ready: 0 | 1 | null; row: number; figure: Figure }

export function bodyOf(
  atlas: Atlas, unit: { facing: Dir; kneeling: boolean; hand: 0 | 1; hands: readonly (Item | null)[] }, accent: number, frameNo: number,
  figure: Figure = 'operative',
): Body {
  const row = unit.kneeling ? 3 : frameNo;
  const hand = atlas.bareHands ? readyHand(unit) : null;
  const ready = hand === null ? null : atlas.ready(accent, unit.facing, unit.kneeling, frameNo, hand, figure);
  if (ready) return { sprite: ready, ready: hand, row, figure };
  return { sprite: atlas.unit(accent, unit.facing, unit.kneeling, frameNo, figure), ready: null, row, figure };
}

/** How far the body is moved on its tile, as the editor has recorded it (the left hand's raised arm being the right's in a
 *  mirror), or not at all. What is held goes with it. */
export function bodyShift(body: Body, facing: Dir, table: PoseTable = POSES): [number, number] {
  if (body.ready === 1) {
    const s = shiftFor(table, body.figure, 'ready', body.row, mirrorFacing(facing));
    return s ? [-s[0], s[1]] : [0, 0];
  }
  return shiftFor(table, body.figure, body.ready === 0 ? 'ready' : 'bare', body.row, facing) ?? [0, 0];
}

/* ---------- what is held ---------- */

/** What is drawn for one hand: the thing, the hand it is in, where that is, and how the thing is turned. `x` and `y` are
 *  where the hand is, from the body sprite's top-left corner; `rot` how far the picture is turned about the point in the hand. */
export interface Slot {
  hand: 0 | 1;
  item: Item;
  mode: Mode;
  /** Where the hand is, as it is for this hand (the left's being the right's in a mirror). */
  spot: HandSpot;
  aim: Aim;
  grip: GripPoint;
  x: number;
  y: number;
  rot: number;
  long: boolean;
  /** Drawn before the body, so that the body covers it: where the hand has it, unless the kind of thing has a layer of its own. */
  behind: boolean;
  /** Which of the three records were used, not the code's own. */
  recorded: { spot: boolean; aim: boolean; grip: boolean };
}

/** What an operative holds, hand by hand, with where it is and how it is turned: the editor's record in `table` where
 *  there is one (the left hand's being the right's in a mirror), else the code's own. */
export function slots(
  atlas: Atlas, unit: { facing: Dir; kneeling: boolean; hands: readonly (Item | null)[] }, body: Body, table: PoseTable = POSES,
): Slot[] {
  if (!atlas.bareHands) return [];
  // the body is placed by its feet: that is where its middle is, whatever sticks out of its side. All in the game's pixels:
  // a body drawn finer than them (res of its own pixels to one of the game's) is that much smaller than its picture
  const middle = -body.sprite.ox;
  const h = body.sprite.lit.height / (body.sprite.res ?? 1);
  const group = groupOf(body.row);
  const found: Slot[] = [];
  for (const n of [0, 1] as const) {
    const item = unit.hands[n];
    if (!item) continue;
    const mode: Mode = n === body.ready ? 'ready' : 'hang';
    // the left hand is the right's in a mirror: it takes what is recorded for the facing the mirror gives
    const seen = (n === 0 ? unit.facing : mirrorFacing(unit.facing)) as Dir;
    const set = handFor(table, body.figure, mode, group, seen);
    const aimed = aimFor(table, body.figure, mode, group, seen);
    const gripped = gripPointOf(table, item.kind);
    const spot0 = set ?? defaultSpot(mode, seen, body.row, middle, h);
    const aim0 = aimed ?? defaultAim(seen);
    const spot = n === 0 ? spot0 : mirrorSpot(spot0);
    const aim = n === 0 ? aim0 : mirrorAim(aim0);
    const grip = gripped ?? defaultGrip(atlas, item.kind);
    const long = LONG.has(item.kind);
    // the picture's muzzle, turned over if the picture is, then turned about the grip to point at the aim
    const rot = long ? wrap(aim.angle - (aim.mirror ? 180 - grip.angle : grip.angle)) : 0;
    found.push({
      hand: n, item, mode, spot, aim, grip, x: middle + spot.across, y: h - spot.up, rot, long,
      behind: ((): boolean => { const layer = layerOf(table, item.kind); return layer ? layer === 'behind' : spot.behind; })(),
      recorded: { spot: set !== null, aim: aimed !== null, grip: gripped !== null },
    });
  }
  return found;
}

const unshadowed = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>();

/** The picture of a thing as it is held: the pictures of things on the ground have a shadow under them (a quarter as
 *  opaque as the thing), which would be turned about with it. */
export function withoutShadow(picture: HTMLCanvasElement): HTMLCanvasElement {
  // (where there is no page to make a canvas on, as in the tests, there is nothing to take the shadow from)
  if (typeof document === 'undefined') return picture;
  let copy = unshadowed.get(picture);
  if (!copy) {
    copy = document.createElement('canvas');
    copy.width = picture.width;
    copy.height = picture.height;
    const ctx = copy.getContext('2d')!;
    ctx.drawImage(picture, 0, 0);
    const data = ctx.getImageData(0, 0, copy.width, copy.height);
    for (let q = 3; q < data.data.length; q += 4) if (data.data[q]! < 128) data.data[q] = 0;
    ctx.putImageData(data, 0, 0);
    unshadowed.set(picture, copy);
  }
  return copy;
}

/** One thing, in the hand, as its aim has it. `x` and `y` are where the body sprite's top-left corner is drawn. */
export function drawSlot(ctx: CanvasRenderingContext2D, atlas: Atlas, slot: Slot, x: number, y: number): void {
  const sprite = atlas.lying(slot.item.kind);
  const res = sprite.res ?? 1;
  const picture = withoutShadow(sprite.lit);
  ctx.save();
  ctx.translate(Math.round(x + slot.x), Math.round(y + slot.y));
  if (slot.long) {
    if (slot.rot !== 0) ctx.rotate((slot.rot * Math.PI) / 180);
    ctx.scale(slot.aim.scale * (slot.aim.mirror ? -1 : 1), slot.aim.scale);
  }
  // the point of the picture that is in the hand is the point everything turns about
  ctx.drawImage(picture, -onPicture(slot.grip.x, res), -onPicture(slot.grip.y, res), picture.width / res, picture.height / res);
  ctx.restore();
}

/** What an operative holds, for the part of the figure drawn before the body (what is behind it) or after it.
 *  `x` and `y` are where the body sprite's top-left corner is drawn. */
export function drawHeld(
  ctx: CanvasRenderingContext2D, atlas: Atlas, unit: { facing: Dir; kneeling: boolean; hands: readonly (Item | null)[] },
  body: Body, x: number, y: number, pass: 'behind' | 'front', table: PoseTable = POSES,
): void {
  for (const slot of slots(atlas, unit, body, table)) if (slot.behind === (pass === 'behind')) drawSlot(ctx, atlas, slot, x, y);
}
