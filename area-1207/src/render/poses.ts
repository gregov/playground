/* How what an operative holds is set against the hand, written by the pose editor: npm run poses. Do not edit by hand.
 * hands: where the hand is in each picture of the body, and whether what it holds is behind the body;
 * grips: for each kind of thing, the point of its picture that is in the hand; aims: for each facing, the angle it points at;
 * layers: the kinds of thing that are always in front of the body, or behind it, whatever the hand says;
 * body: how far each body is moved on its tile, to stand in the middle of it.
 * Where there is none, held.ts places it by its own rules. See pose.ts. */

import type { PoseTable } from './pose.ts';

export const POSES: PoseTable = {
 "hands": {
  "ready": {
   "stand": [
    { "across": 9.5, "up": 26.5, "behind": true },
    { "across": 8.5, "up": 25, "behind": true },
    { "across": 0.5, "up": 23, "behind": false },
    { "across": -7.5, "up": 22, "behind": false },
    { "across": -11.5, "up": 24.5, "behind": false },
    { "across": -10, "up": 24.5, "behind": false },
    { "across": -18, "up": 27, "behind": true },
    { "across": 4.5, "up": 25, "behind": true }
   ],
   "kneel": [
    { "across": 14.5, "up": 22, "behind": false },
    { "across": 10, "up": 21, "behind": false },
    { "across": 1, "up": 19.5, "behind": false },
    { "across": -8, "up": 19, "behind": false },
    { "across": -11.5, "up": 18, "behind": false },
    { "across": -12, "up": 21, "behind": false },
    { "across": -40, "up": 21.5, "behind": true },
    { "across": 1.5, "up": 24, "behind": true }
   ]
  },
  "hang": {
   "stand": [
    { "across": 6.5, "up": 16, "behind": false },
    { "across": -4.5, "up": 14, "behind": false },
    { "across": -7, "up": 14.5, "behind": false },
    { "across": -8.5, "up": 15, "behind": false },
    { "across": -7.5, "up": 17.5, "behind": true },
    { "across": -5, "up": 17.5, "behind": true },
    { "across": 1, "up": 24, "behind": true },
    { "across": 7, "up": 15, "behind": true }
   ],
   "kneel": [
    { "across": 10.5, "up": 18.5, "behind": false },
    { "across": 7.5, "up": 15, "behind": false },
    { "across": -2, "up": 13.5, "behind": false },
    { "across": -7.5, "up": 14.5, "behind": false },
    { "across": -8.5, "up": 13.5, "behind": true },
    null,
    { "across": -8, "up": 26.5, "behind": true },
    { "across": 4, "up": 17, "behind": true }
   ]
  }
 },
 "aims": {
  "ready": {
   "stand": [
    { "angle": -30, "mirror": false, "scale": 1 },
    { "angle": -20, "mirror": false, "scale": 1.1 },
    { "angle": 5, "mirror": false, "scale": 1 },
    { "angle": 85, "mirror": false, "scale": 0.75 },
    { "angle": -165, "mirror": true, "scale": 1 },
    { "angle": 175, "mirror": true, "scale": 1 },
    null,
    { "angle": -65, "mirror": false, "scale": 0.75 }
   ],
   "kneel": [
    null,
    { "angle": -20, "mirror": false, "scale": 1 },
    { "angle": -8.5, "mirror": false, "scale": 1 },
    { "angle": 55, "mirror": false, "scale": 0.75 },
    { "angle": -171.5, "mirror": true, "scale": 1 },
    { "angle": -170, "mirror": true, "scale": 1 },
    null,
    { "angle": -60, "mirror": false, "scale": 0.75 }
   ]
  },
  "hang": {
   "stand": [
    { "angle": -80, "mirror": false, "scale": 1 },
    null,
    null,
    null,
    null,
    null,
    { "angle": -160, "mirror": true, "scale": 1 },
    null
   ],
   "kneel": [
    null,
    null,
    null,
    { "angle": -70, "mirror": false, "scale": 0.75 },
    null,
    null,
    { "angle": -160, "mirror": true, "scale": 1 },
    null
   ]
  }
 },
 "grips": {
  "carbine": { "x": 10, "y": 6, "angle": -41.5 },
  "heavyGun": { "x": 10, "y": 9.5, "angle": -41.5 },
  "launcher": { "x": 14, "y": 8.5, "angle": -41.5 },
  "rocket": { "x": 7, "y": 4.5, "angle": -41.5 },
  "beamer": { "x": 5, "y": 10.5, "angle": -41.5 },
  "needler": { "x": 5.5, "y": 7, "angle": -16.5 },
  "lance": { "x": 4.5, "y": 11.5, "angle": -36.5 },
  "baton": { "x": 4, "y": 9, "angle": -46.5 },
  "sidearmClip": { "x": 5, "y": 2.5, "angle": 0 },
  "carbineClip": { "x": 5.5, "y": 2.5, "angle": 0 },
  "heavyAP": { "x": 4, "y": 4.5, "angle": 0 },
  "heavyHE": { "x": 4, "y": 4.5, "angle": 0 },
  "heavyIN": { "x": 4.5, "y": 4.5, "angle": 0 },
  "needlerCharge": { "x": 6, "y": 4, "angle": 0 },
  "lanceCharge": { "x": 6, "y": 3.5, "angle": 0 },
  "grenade": { "x": 8, "y": 2, "angle": 0 },
  "mine": { "x": 5.5, "y": 1.5, "angle": 0 },
  "charge": { "x": 7, "y": 4, "angle": 0 },
  "smoke": { "x": 5.5, "y": 4, "angle": 0 },
  "sensor": { "x": 3.5, "y": 6.5, "angle": 0 },
  "psiLens": { "x": 8.5, "y": 0.5, "angle": 0 },
  "medkit": { "x": 6.5, "y": 0.5, "angle": 0 },
  "sidearm": { "x": 6.5, "y": 7.5, "angle": -46.5 }
 },
 "layers": {
  "launcher": "front",
  "medkit": "front"
 },
 "body": {
  "bare": [
   [[2, -1], [0, -2], [0, -2], [0, -2], [0, -2], [0, -2], [-2, -1], [0, -2]],
   [null, null, null, [4, 0], null, null, null, null],
   [null, null, null, [2, 0], null, null, null, null],
   [[-4, -1], [-2, -3], [-1, -3], [5, -1], [2, -3], [6, -1], [5, -1], [3, 0]]
  ],
  "ready": [
   [null, null, null, null, null, null, null, null],
   [null, null, null, null, null, null, null, null],
   [null, null, null, null, null, null, null, null],
   [null, [-2, 0], [-1, -1], [4, 1], null, null, null, null]
  ]
 }
};
