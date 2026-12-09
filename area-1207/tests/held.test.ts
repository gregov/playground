/* Tests for what an operative holds, as it is drawn: where each hand is for each facing, which of them is behind
 * the body, and how a long thing is turned to point the way the operative faces. */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Dir } from '../src/state/types.ts';
import { aim, hands } from '../src/render/held.ts';

const DIRS: Dir[] = [0, 1, 2, 3, 4, 5, 6, 7];

test('facing the camera, the right hand is on the left of the picture', () => {
  const [right, left] = hands(3, 30, 40, false);
  assert.ok(right.x < 15 && left.x > 15);
  assert.equal(right.behind, false);
  assert.equal(left.behind, false);
});

test('facing away from the camera, both hands are behind the body', () => {
  const [right, left] = hands(7, 30, 40, false);
  assert.equal(right.behind, true);
  assert.equal(left.behind, true);
});

test('facing east, the right hand is in front and the left behind', () => {
  const [right, left] = hands(2, 30, 40, false);
  assert.equal(right.behind, false);
  assert.equal(left.behind, true);
});

test('a hand behind the body is put out far enough from its middle to show', () => {
  for (const facing of DIRS) {
    for (const hand of hands(facing, 30, 40, false)) if (hand.behind) assert.ok(Math.abs(hand.x - 15) >= 9, `facing ${facing}`);
  }
});

test('kneeling, the hands are lower', () => {
  for (const facing of DIRS) assert.ok(hands(facing, 30, 40, true)[0].y > hands(facing, 30, 40, false)[0].y);
});

test('a long thing is flipped, not turned, along the four axes of the map', () => {
  // north, east, south, west: the screen directions (1, -.5), (1, .5), (-1, .5), (-1, -.5)
  for (const [ahead, flipX, flipY] of [[[1, -0.5], false, false], [[1, 0.5], false, true], [[-1, 0.5], true, true], [[-1, -0.5], true, false]] as const) {
    const a = aim(ahead);
    assert.equal(a.flipX, flipX);
    assert.equal(a.flipY, flipY);
    assert.ok(Math.abs(a.turn) < 1e-9);
    assert.equal(a.squash, 1);
  }
});

test('a long thing pointing at the camera is turned and seen end on', () => {
  const a = aim([0, 0.707]);
  assert.ok(Math.abs(a.turn) > 0.5);
  assert.ok(a.squash < 0.7);
});
