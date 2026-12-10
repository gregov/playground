/* Tests for what an operative holds, as it is drawn: where each hand is for each facing, which is raised and which
 * hangs, and how what is held is set against the hand in the pose editor's three steps (the hand, the point of the thing
 * that is in it, the angle it points at), with its record. */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Dir } from '../src/state/types.ts';
import { LYING, bodyOf, bodyShift, defaultAim, defaultGrip, defaultSpot, drawSlot, hands, isLong, onPicture, raisable, readyHand, slots } from '../src/render/held.ts';
import {
  type PoseTable, aimCount, aimOf, clean, gripPointCount, gripPointOf, handCount, handOf, mirrorAim, mirrorFacing, mirrorSpot,
  layerCount, layerOf, poseCount, recordsOf, setAim, setGripPoint, setHand, setLayer, setShift, shiftCount, shiftOf, source, tidyFigures, wrap,
} from '../src/render/pose.ts';
import type { Atlas } from '../src/render/sprites.ts';

const DIRS: Dir[] = [0, 1, 2, 3, 4, 5, 6, 7];

/** A table as poses.ts holds it, read back from its text. */
const readBack = (table: PoseTable): PoseTable => {
  const text = source(table);
  return clean(JSON.parse(text.slice(text.indexOf('{', text.indexOf('POSES')), text.lastIndexOf('};') + 1)));
};

/* ---------- the hands that hang ---------- */

test('facing the camera, the right hand is on the left of the picture', () => {
  const [right, left] = hands(3, 15, 40, false);
  assert.ok(right.x < 15 && left.x > 15);
  assert.equal(right.behind, false);
  assert.equal(left.behind, false);
});

test('facing away from the camera, both hands are behind the body', () => {
  const [right, left] = hands(7, 15, 40, false);
  assert.equal(right.behind, true);
  assert.equal(left.behind, true);
});

test('facing east, the right hand is in front and the left behind', () => {
  const [right, left] = hands(2, 15, 40, false);
  assert.equal(right.behind, false);
  assert.equal(left.behind, true);
});

test('a hand behind the body is put out far enough from its middle to show', () => {
  for (const facing of DIRS) {
    for (const hand of hands(facing, 15, 40, false)) if (hand.behind) assert.ok(Math.abs(hand.x - 15) >= 9, `facing ${facing}`);
  }
});

test('kneeling, the hands are lower', () => {
  for (const facing of DIRS) assert.ok(hands(facing, 15, 40, true)[0].y > hands(facing, 15, 40, false)[0].y);
});

/* ---------- which hand is raised ---------- */

test('only a gun in the hand the orders use is held in a firing grip', () => {
  const gun = { id: 1, kind: 'carbine' } as never;
  const kit = { id: 2, kind: 'medkit' } as never;
  assert.equal(readyHand({ facing: 3, hand: 0, hands: [gun, kit] }), 0);
  assert.equal(readyHand({ facing: 3, hand: 1, hands: [gun, kit] }), null);
  assert.equal(readyHand({ facing: 3, hand: 1, hands: [kit, gun] }), 1);
  assert.equal(readyHand({ facing: 3, hand: 0, hands: [null, gun] }), null);
});

test('where the art raises the other arm, the hand is not raised: facing up-left for the right, up-right for the left', () => {
  const gun = { id: 1, kind: 'carbine' } as never;
  for (const facing of DIRS) {
    assert.equal(raisable(facing, 0), facing !== 6);
    assert.equal(raisable(facing, 1), facing !== 0);
  }
  assert.equal(readyHand({ facing: 6, hand: 0, hands: [gun, null] }), null);
  assert.equal(readyHand({ facing: 0, hand: 1, hands: [null, gun] }), null);
  assert.equal(readyHand({ facing: 6, hand: 1, hands: [null, gun] }), 1);
  assert.equal(readyHand({ facing: 0, hand: 0, hands: [gun, null] }), 0);
});

/* ---------- the records ---------- */

test('the facings a mirror gives are a pairing', () => {
  for (const f of DIRS) assert.equal(mirrorFacing(mirrorFacing(f)), f);
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map(mirrorFacing), [6, 5, 4, 3, 2, 1, 0, 7]);
});

test('angles are brought into -180 to 180, and an aim in a mirror is across the vertical and turned over', () => {
  assert.equal(wrap(190), -170);
  assert.equal(wrap(-190), 170);
  assert.equal(wrap(540), 180);
  assert.equal(wrap(-180), 180);
  const aim = { angle: 30, mirror: false, scale: 1.25 };
  assert.deepEqual(mirrorAim(aim), { angle: 150, mirror: true, scale: 1.25 });
  assert.deepEqual(mirrorAim(mirrorAim(aim)), aim);
  assert.deepEqual(mirrorSpot({ across: 5, up: 20, behind: true }), { across: -5, up: 20, behind: true });
});

test('the hands, aims and grips that are recorded are kept, counted, written out, read back and taken away', () => {
  const table: PoseTable = {};
  setHand(table, 'ready', 'stand', 2, { across: 6.5, up: 14, behind: false });
  setHand(table, 'hang', 'kneel', 7, { across: -3, up: 8, behind: true });
  setAim(table, 'ready', 'stand', 2, { angle: 26.5, mirror: false, scale: 1 });
  setGripPoint(table, 'carbine', { x: 4.5, y: 3, angle: -26.5 });
  assert.deepEqual(handOf(table, 'ready', 'stand', 2), { across: 6.5, up: 14, behind: false });
  assert.equal(handOf(table, 'ready', 'stand', 3), null);
  assert.equal(handCount(table), 2);
  assert.equal(handCount(table, 'hang'), 1);
  assert.equal(aimCount(table), 1);
  assert.equal(gripPointCount(table), 1);
  assert.equal(poseCount(table), 4);
  assert.deepEqual(gripPointOf(table, 'carbine'), { x: 4.5, y: 3, angle: -26.5 });
  assert.deepEqual(readBack(table), table);
  setHand(table, 'ready', 'stand', 2, null);
  setHand(table, 'hang', 'kneel', 7, null);
  setAim(table, 'ready', 'stand', 2, null);
  setGripPoint(table, 'carbine', null);
  assert.deepEqual(table, {});
});

test('how a body stands on its tile is kept, counted, written out and read back, and taken away', () => {
  const table: PoseTable = {};
  setShift(table, 'bare', 3, 3, [-2, 1]);
  setShift(table, 'ready', 0, 7, [4, 0]);
  assert.deepEqual(shiftOf(table, 'bare', 3, 3), [-2, 1]);
  assert.equal(shiftOf(table, 'bare', 0, 3), null);
  assert.equal(shiftCount(table), 2);
  assert.equal(shiftCount(table, 'ready'), 1);
  assert.ok(source(table).includes('[-2, 1]'), 'one shift to a line');
  assert.deepEqual(readBack(table), table);
  setShift(table, 'bare', 3, 3, null);
  setShift(table, 'ready', 0, 7, null);
  assert.deepEqual(table, {});
});

test('what is not the shape of a table is cleared away, and every number is brought into range', () => {
  assert.throws(() => clean(7));
  assert.throws(() => clean([]));
  const back = clean({
    hands: { ready: { stand: [{ across: 1e9, up: -1e9, behind: 'yes' }, 'no', null] }, hang: 'no' },
    aims: { hang: { kneel: [{ angle: 540, mirror: true, scale: 99 }] } },
    grips: { 'x; evil()': { x: 1, y: 1, angle: 0 }, medkit: { x: 1e9, y: -1e9, angle: 0 } },
    body: { bare: [[[1e9, -1e9], 'no', [1]]], ready: 'no' },
  });
  assert.deepEqual(handOf(back, 'ready', 'stand', 0), { across: 40, up: -10, behind: false });
  assert.equal(handOf(back, 'ready', 'stand', 1), null);
  assert.deepEqual(aimOf(back, 'hang', 'kneel', 0), { angle: 180, mirror: true, scale: 4 });
  assert.deepEqual(gripPointOf(back, 'medkit'), { x: 160, y: -20, angle: 0 });
  assert.equal(gripPointOf(back, 'x; evil()'), null);
  assert.deepEqual(shiftOf(back, 'bare', 0, 0), [40, -40]);
  assert.equal(shiftCount(back, 'ready'), 0);
});

/* ---------- the rules where nothing is recorded ---------- */

test('without a record, a thing points the way the operative faces on the screen', () => {
  // up-right, right, down-right... in the map's own terms: north is up and to the right on the screen
  assert.equal(defaultAim(0).angle, -26.5);
  assert.equal(defaultAim(0).mirror, false);
  assert.equal(defaultAim(2).angle, 26.5);
  assert.equal(defaultAim(4).angle, 153.5);
  assert.equal(defaultAim(4).mirror, true);
  assert.equal(defaultAim(6).angle, -153.5);
  // facing the camera or away it is seen end on, and smaller
  assert.equal(defaultAim(3).angle, 90);
  assert.equal(defaultAim(3).scale, 0.75);
  assert.equal(defaultAim(7).angle, -90);
  assert.equal(defaultAim(1).scale, 1);
});

test('without a record, the raised hand is where it was measured, and the hanging one where the model puts it', () => {
  const ready = defaultSpot('ready', 2, 0, 15, 40);
  assert.ok(Number.isFinite(ready.across) && ready.up > 0);
  assert.equal(defaultSpot('ready', 7, 0, 15, 40).behind, true);
  assert.equal(defaultSpot('ready', 3, 0, 15, 40).behind, false);
  const hang = defaultSpot('hang', 3, 0, 15, 40);
  assert.equal(hang.across, hands(3, 15, 40, false)[0].x - 15);
  assert.equal(hang.up, 40 - hands(3, 15, 40, false)[0].y);
});

test('only what points is long', () => {
  for (const kind of ['carbine', 'sidearm', 'baton', 'lance'] as const) assert.equal(isLong(kind), true);
  for (const kind of ['medkit', 'grenade', 'sensor'] as const) assert.equal(isLong(kind), false);
});

/* ---------- putting it together ---------- */

const fake = (w: number, h: number): never => ({ lit: { width: w, height: h } }) as never;
const atlas = {
  bareHands: true,
  lying: (kind: string) => (kind === 'medkit' ? fake(11, 8) : fake(14, 6)),
  unit: () => ({ lit: { width: 20, height: 33 }, ox: -10, oy: -33 }),
  ready: () => ({ lit: { width: 30, height: 33 }, ox: -10, oy: -33 }),
} as unknown as Atlas;
const carbine = { id: 1, kind: 'carbine' } as never;
const medkit = { id: 2, kind: 'medkit' } as never;

test('the thing is turned about the point in the hand, as far as takes its muzzle to the aim', () => {
  const table: PoseTable = {};
  setHand(table, 'ready', 'stand', 2, { across: 6, up: 14, behind: false });
  setGripPoint(table, 'carbine', { x: 3, y: 2, angle: -30 });
  setAim(table, 'ready', 'stand', 2, { angle: 60, mirror: false, scale: 1 });
  const unit = { facing: 2 as const, kneeling: false, hand: 0 as const, hands: [carbine, null] };
  const body = bodyOf(atlas, unit, 0, 0);
  assert.equal(body.ready, 0);
  const [slot] = slots(atlas, unit, body, table);
  assert.equal(slot!.mode, 'ready');
  assert.equal(slot!.x, 10 + 6);
  assert.equal(slot!.y, 33 - 14);
  assert.equal(slot!.rot, 90);
  assert.deepEqual(slot!.recorded, { spot: true, aim: true, grip: true });
  // turned over, the muzzle in the picture points the other way across: -30 becomes 210
  setAim(table, 'ready', 'stand', 2, { angle: 150, mirror: true, scale: 1 });
  const [turned] = slots(atlas, unit, body, table);
  assert.equal(turned!.rot, wrap(150 - 210));
});

test('without a record, the thing is held by its middle and pointed the way the operative faces', () => {
  const unit = { facing: 2 as const, kneeling: false, hand: 0 as const, hands: [carbine, null] };
  const [slot] = slots(atlas, unit, bodyOf(atlas, unit, 0, 0), {});
  assert.deepEqual(slot!.grip, defaultGrip(atlas, 'carbine'));
  assert.deepEqual(slot!.grip, { x: 7, y: 3, angle: Math.round(LYING * 2) / 2 });
  assert.deepEqual(slot!.aim, defaultAim(2));
  assert.deepEqual(slot!.recorded, { spot: false, aim: false, grip: false });
  // lying "/" and pointing down-right: turned by the difference, which is the flip a mirror of the picture would give
  assert.equal(slot!.rot, wrap(26.5 - -26.5));
});

test('a thing that does not point is not turned, however it is aimed', () => {
  const table: PoseTable = {};
  setAim(table, 'hang', 'stand', 3, { angle: 120, mirror: true, scale: 2 });
  const unit = { facing: 3 as const, kneeling: false, hand: 1 as const, hands: [medkit, null] };
  const [slot] = slots(atlas, unit, bodyOf(atlas, unit, 0, 0), table);
  assert.equal(slot!.mode, 'hang');
  assert.equal(slot!.long, false);
  assert.equal(slot!.rot, 0);
});

test('the left hand is the right\'s in a mirror: the facing the mirror gives, across the other way, aimed across the vertical', () => {
  const table: PoseTable = {};
  setHand(table, 'hang', 'stand', 1, { across: 7, up: 12, behind: true });
  setAim(table, 'hang', 'stand', 1, { angle: -20, mirror: false, scale: 1 });
  // the right hand facing 1, and the left hand in the facing the mirror gives (5)
  const right = { facing: 1 as const, kneeling: false, hand: 1 as const, hands: [carbine, null] };
  const left = { facing: 5 as const, kneeling: false, hand: 0 as const, hands: [null, carbine] };
  const [r] = slots(atlas, right, bodyOf(atlas, right, 0, 0), table);
  const [l] = slots(atlas, left, bodyOf(atlas, left, 0, 0), table);
  assert.equal(r!.spot.across, 7);
  assert.equal(l!.spot.across, -7);
  assert.equal(r!.y, l!.y);
  assert.equal(l!.spot.behind, true);
  assert.deepEqual(l!.aim, mirrorAim(r!.aim));
  assert.equal(l!.aim.angle, 200 - 360);
  assert.equal(l!.aim.mirror, true);
});

test('facing up-left, a gun in the right hand is the far side\'s, set as one that hangs, and the left\'s in the mirror facing up-right', () => {
  const table: PoseTable = {};
  setHand(table, 'hang', 'stand', 6, { across: 4, up: 10, behind: true });
  const right = { facing: 6 as const, kneeling: false, hand: 0 as const, hands: [carbine, null] };
  const bodyRight = bodyOf(atlas, right, 0, 0);
  assert.equal(bodyRight.ready, null);
  const [r] = slots(atlas, right, bodyRight, table);
  assert.equal(r!.mode, 'hang');
  assert.equal(r!.spot.across, 4);
  const left = { facing: 0 as const, kneeling: false, hand: 1 as const, hands: [null, carbine] };
  const bodyLeft = bodyOf(atlas, left, 0, 0);
  assert.equal(bodyLeft.ready, null);
  const [l] = slots(atlas, left, bodyLeft, table);
  assert.equal(l!.mode, 'hang');
  assert.equal(l!.spot.across, -4);
});

test('kneeling has its own record', () => {
  const table: PoseTable = {};
  setHand(table, 'ready', 'stand', 2, { across: 6, up: 14, behind: false });
  const kneeling = { facing: 2 as const, kneeling: true, hand: 0 as const, hands: [carbine, null] };
  const [k] = slots(atlas, kneeling, bodyOf(atlas, kneeling, 0, 0), table);
  assert.equal(k!.recorded.spot, false);
});

/* ---------- the body on its tile ---------- */

test('the left hand\'s raised arm is moved on the tile as the right\'s is, in a mirror', () => {
  const table: PoseTable = {};
  setShift(table, 'ready', 1, 2, [3, 2]);
  const body = (ready: 0 | 1 | null, row: number): never => ({ sprite: {}, ready, row }) as never;
  assert.deepEqual(bodyShift(body(0, 1), 2, table), [3, 2]);
  assert.deepEqual(bodyShift(body(1, 1), mirrorFacing(2) as Dir, table), [-3, 2]);
  assert.deepEqual(bodyShift(body(null, 1), 2, table), [0, 0]);
});

/* ---------- layers ---------- */

test('the kinds of thing that are always in front of the body, or behind it, are kept, written out, read back and taken away', () => {
  const table: PoseTable = {};
  setLayer(table, 'medkit', 'front');
  setLayer(table, 'carbine', 'behind');
  assert.equal(layerOf(table, 'medkit'), 'front');
  assert.equal(layerOf(table, 'grenade'), null);
  assert.equal(layerCount(table), 2);
  assert.equal(poseCount(table), 2);
  assert.deepEqual(readBack(table), table);
  // anything else is not a layer
  assert.equal(layerOf(clean({ layers: { medkit: 'above', 'x; evil()': 'front', smoke: 'behind' } }), 'medkit'), null);
  assert.equal(layerOf(clean({ layers: { smoke: 'behind' } }), 'smoke'), 'behind');
  setLayer(table, 'medkit', null);
  setLayer(table, 'carbine', null);
  assert.deepEqual(table, {});
});

test('a kind of thing with a layer of its own ignores the hand, and any other goes with the hand', () => {
  const table: PoseTable = {};
  // the hand says behind (facing up, away from the camera)
  setHand(table, 'hang', 'stand', 7, { across: 5, up: 14, behind: true });
  const kit = { facing: 7 as const, kneeling: false, hand: 1 as const, hands: [medkit, null] };
  const gun = { facing: 7 as const, kneeling: false, hand: 1 as const, hands: [carbine, null] };
  const bodyKit = bodyOf(atlas, kit, 0, 0);
  const bodyGun = bodyOf(atlas, gun, 0, 0);
  assert.equal(slots(atlas, kit, bodyKit, table)[0]!.behind, true);
  assert.equal(slots(atlas, gun, bodyGun, table)[0]!.behind, true);
  setLayer(table, 'medkit', 'front');
  const [k] = slots(atlas, kit, bodyKit, table);
  assert.equal(k!.behind, false);
  // the hand's own flag is as it was; the gun has no layer of its own, and still goes with the hand
  assert.equal(k!.spot.behind, true);
  assert.equal(slots(atlas, gun, bodyGun, table)[0]!.behind, true);
  // and the other way: always behind, whatever the hand says (facing down, in front)
  setLayer(table, 'carbine', 'behind');
  const gunFront = { facing: 3 as const, kneeling: false, hand: 1 as const, hands: [carbine, null] };
  const [g] = slots(atlas, gunFront, bodyOf(atlas, gunFront, 0, 0), table);
  assert.equal(g!.spot.behind, false);
  assert.equal(g!.behind, true);
});

/* ---------- a body drawn finer than the game's pixels ---------- */

test('a body drawn finer than the game\'s pixels is placed in the game\'s: its height is its picture\'s over res', () => {
  const fine = {
    bareHands: true,
    lying: () => fake(14, 6),
    unit: () => ({ lit: { width: 40, height: 76 }, ox: -10, oy: -33, res: 2 }),
    ready: () => ({ lit: { width: 60, height: 76 }, ox: -10, oy: -33, res: 2 }),
  } as unknown as Atlas;
  const table: PoseTable = {};
  setHand(table, 'ready', 'stand', 2, { across: 6, up: 14, behind: false });
  const unit = { facing: 2 as const, kneeling: false, hand: 0 as const, hands: [carbine, null] };
  const [slot] = slots(fine, unit, bodyOf(fine, unit, 0, 0), table);
  // 76 picture pixels at 2 to a game pixel are 38 of the game's: 14 up from the soles is 24 down from the top
  assert.equal(slot!.y, 38 - 14);
  // and across from the feet, which are in the game's pixels already
  assert.equal(slot!.x, 10 + 6);
});

test('what is held is drawn at the size of its picture over res, with its grip the same distance from the thing', () => {
  // (the grip is given on the picture as first drawn, one of the game's pixels to a pixel, outlined by one of them; a picture
  // twice as fine has an outline of one of its own)
  assert.equal(onPicture(7, 1), 7);
  assert.equal(onPicture(7, 2), 6.5);
  const calls: unknown[][] = [];
  const ctx = {
    save() {}, restore() {}, translate() {}, rotate() {}, scale() {},
    drawImage: (...a: unknown[]) => { calls.push(a); },
  } as unknown as CanvasRenderingContext2D;
  const pic = { lit: { width: 30, height: 12 }, res: 2 };
  const withFine = { ...atlas, lying: () => pic } as unknown as Atlas;
  const slot = { item: carbine, grip: { x: 7, y: 3, angle: -26.5 }, aim: { angle: 0, mirror: false, scale: 1 }, rot: 0, long: true, x: 5, y: 9 } as never;
  drawSlot(ctx, withFine, slot, 0, 0);
  const [image, dx, dy, w, h] = calls[0]!;
  assert.ok(image);
  assert.equal(dx, -6.5);
  assert.equal(dy, -2.5);
  assert.equal(w, 15);
  assert.equal(h, 6);
});

test('the middle of a thing\'s picture is the same point whatever its res', () => {
  const picture = (w: number, h: number, res?: number): Atlas => ({ lying: () => ({ lit: { width: w, height: h }, ...(res ? { res } : {}) }) }) as unknown as Atlas;
  // a thing 10 by 4 of the game's pixels, with its outline: 12 by 6 as first drawn, 22 by 10 twice as fine
  assert.deepEqual(defaultGrip(picture(12, 6), 'medkit'), { x: 6, y: 3, angle: 0 });
  assert.deepEqual(defaultGrip(picture(22, 10, 2), 'medkit'), { x: 6, y: 3, angle: 0 });
});

/* ---------- the investigator ---------- */

test('the investigator takes the operative\'s hands, aims and bodies until it has its own, and the operative never takes the investigator\'s', () => {
  const table: PoseTable = {};
  setHand(table, 'ready', 'stand', 2, { across: 6, up: 14, behind: false });
  setAim(table, 'ready', 'stand', 2, { angle: 30, mirror: false, scale: 1 });
  setShift(table, 'ready', 0, 2, [1, 1]);
  const unit = { facing: 2 as const, kneeling: false, hand: 0 as const, hands: [carbine, null] };
  const suit = bodyOf(atlas, unit, 0, 0, 'investigator');
  assert.equal(suit.figure, 'investigator');
  let [held] = slots(atlas, unit, suit, table);
  assert.deepEqual([held!.spot.across, held!.aim.angle], [6, 30], 'the operative\'s, with none of its own');
  assert.deepEqual(bodyShift(suit, 2, table), [1, 1]);

  const own = recordsOf(table, 'investigator');
  setHand(own, 'ready', 'stand', 2, { across: 4, up: 12, behind: true });
  setShift(own, 'ready', 0, 2, [-2, 0]);
  [held] = slots(atlas, unit, suit, table);
  assert.deepEqual([held!.spot.across, held!.spot.behind, held!.aim.angle], [4, true, 30], 'its own hand, the operative\'s aim');
  assert.deepEqual(bodyShift(suit, 2, table), [-2, 0]);
  const [armour] = slots(atlas, unit, bodyOf(atlas, unit, 0, 0), table);
  assert.equal(armour!.spot.across, 6, 'the operative keeps its own');
  assert.equal(poseCount(table), 3 + 2);
});

test('the investigator\'s records are written out and read back, and taken away when nothing is left in them', () => {
  const table: PoseTable = {};
  setHand(recordsOf(table, 'investigator'), 'hang', 'kneel', 5, { across: -3, up: 9, behind: false });
  const back = readBack(table);
  assert.deepEqual(handOf(back.figures!.investigator!, 'hang', 'kneel', 5), { across: -3, up: 9, behind: false });
  assert.equal(handOf(back, 'hang', 'kneel', 5), null, 'not the operative\'s');
  setHand(recordsOf(table, 'investigator'), 'hang', 'kneel', 5, null);
  tidyFigures(table);
  assert.equal(table.figures, undefined);
  assert.deepEqual(clean({ figures: { investigator: { hands: 'nonsense' }, someoneElse: {} } }), {});
});
