/* The catalogue of what a site is made of and who walks on it: floors, walls and objects, and how
 * each one behaves for movement, for sight, for gunfire and for fire; then the kinds of unit.
 * The map stores only the ids. What units carry is in items.ts. */

import type { ArmorSide, Dir, UnitKind } from '../state/types.ts';

export type Surface = 'soft' | 'wood' | 'hard' | 'metal';

export interface FloorDef {
  name: string;
  /** Extra time units to step onto it, on top of the base cost of a step. */
  extraCost: number;
  /** A roof: sight passes through it, so a building's outline can be seen from the ground. */
  seeThrough: boolean;
  surface: Surface;
  /** Turns a fire lasts here, if this burns. A fire only spreads to what burns. */
  burns?: number;
}

export interface WallDef {
  name: string;
  blocksMove: boolean;
  /** Sight is blocked below this height (0 = floor, 1 = ceiling). 1 = a solid wall, 0 = no obstacle. */
  opaqueBelow: number;
  /** Sight is blocked above this height. Only a window has one below 1. */
  opaqueAbove: number;
  /** Shots are stopped below and above these heights. Left out, they are the same as for sight. */
  stopsBelow?: number;
  stopsAbove?: number;
  /** A hit that does at least this much damage destroys it. Left out: nothing a squad carries will. */
  toughness?: number;
  /** What is left when it is destroyed. */
  breaksTo?: number;
  /** Breaks at a touch and does not stop the shot that broke it: glass. */
  fragile?: boolean;
  /** For a closed door: the id it becomes when opened. */
  opensTo?: number;
  /** For an open door: the id it becomes when closed. */
  closesTo?: number;
  /** A door that slides shut by itself when the turn ends. */
  autoCloses?: boolean;
}

export interface ObjDef {
  name: string;
  blocksMove: boolean;
  extraCost: number;
  /** Sight is blocked below this height, measured in levels: a tree is taller than one level. */
  sightHeight: number;
  /** Does it stop shots that pass below its sight height? A bush hides but does not protect. */
  stopsShots: boolean;
  toughness?: number;
  breaksTo?: number;
  /** For stairs and ramps: the direction that leads up to the next level. */
  climb?: Dir;
  /** Drawn tall enough to hide what stands behind it; the renderer fades it when that matters. */
  tall?: boolean;
  /** Turns a fire lasts here, if this burns; what is left afterwards is what it breaks to. */
  burns?: number;
}

export const F = {
  None: 0,
  Grass: 1,
  Meadow: 2,
  Crop: 3,
  Dirt: 4,
  Wood: 5,
  Stone: 6,
  Hull: 7,
  Roof: 8,
  HullRoof: 9,
  Scorch: 10,
  Pad: 11,
  Sand: 12,
  Snow: 13,
  Leaves: 14,
  Scree: 15,
  Paving: 16,
  Road: 17,
  Concrete: 18,
  /** Where a squad starts underground: the lift platform it came down on. Like the landing mat, it is the way out. */
  Lift: 19,
} as const;

export const FLOORS: Record<number, FloorDef> = {
  [F.None]: { name: 'Open air', extraCost: 0, seeThrough: true, surface: 'soft' },
  [F.Grass]: { name: 'Grass', extraCost: 0, seeThrough: false, surface: 'soft' },
  [F.Meadow]: { name: 'Meadow', extraCost: 0, seeThrough: false, surface: 'soft', burns: 2 },
  [F.Crop]: { name: 'Standing crop', extraCost: 2, seeThrough: false, surface: 'soft', burns: 3 },
  [F.Dirt]: { name: 'Dirt track', extraCost: 0, seeThrough: false, surface: 'soft' },
  [F.Wood]: { name: 'Floorboards', extraCost: 0, seeThrough: false, surface: 'wood', burns: 4 },
  [F.Stone]: { name: 'Stone floor', extraCost: 0, seeThrough: false, surface: 'hard' },
  [F.Hull]: { name: 'Deck plating', extraCost: 0, seeThrough: false, surface: 'metal' },
  [F.Roof]: { name: 'Roof', extraCost: 0, seeThrough: true, surface: 'hard' },
  [F.HullRoof]: { name: 'Hull plating', extraCost: 0, seeThrough: true, surface: 'metal' },
  [F.Scorch]: { name: 'Scorched earth', extraCost: 0, seeThrough: false, surface: 'soft' },
  [F.Pad]: { name: 'Landing mat', extraCost: 0, seeThrough: false, surface: 'hard' },
  [F.Sand]: { name: 'Sand', extraCost: 1, seeThrough: false, surface: 'soft' },
  [F.Snow]: { name: 'Snow', extraCost: 1, seeThrough: false, surface: 'soft' },
  [F.Leaves]: { name: 'Undergrowth', extraCost: 1, seeThrough: false, surface: 'soft', burns: 2 },
  [F.Scree]: { name: 'Scree', extraCost: 1, seeThrough: false, surface: 'hard' },
  [F.Paving]: { name: 'Pavement', extraCost: 0, seeThrough: false, surface: 'hard' },
  [F.Road]: { name: 'Road', extraCost: 0, seeThrough: false, surface: 'hard' },
  [F.Concrete]: { name: 'Concrete', extraCost: 0, seeThrough: false, surface: 'hard' },
  [F.Lift]: { name: 'Lift platform', extraCost: 0, seeThrough: false, surface: 'metal' },
};

/** Floors that are the way out: where a squad can be lifted from. */
export const WAY_OUT: ReadonlySet<number> = new Set([F.Pad, F.Lift]);

export const W = {
  None: 0,
  Plaster: 1,
  Window: 2,
  Door: 3,
  DoorOpen: 4,
  Plank: 5,
  Fence: 6,
  StoneLow: 7,
  Hedge: 8,
  Hull: 9,
  HullDoor: 10,
  HullDoorOpen: 11,
  WindowBroken: 12,
  Concrete: 13,
} as const;

export const WALLS: Record<number, WallDef> = {
  [W.None]: { name: '', blocksMove: false, opaqueBelow: 0, opaqueAbove: 1 },
  [W.Plaster]: { name: 'Wall', blocksMove: true, opaqueBelow: 1, opaqueAbove: 1, toughness: 34, breaksTo: W.None },
  [W.Window]: {
    name: 'Window', blocksMove: true, opaqueBelow: 0.3, opaqueAbove: 0.9, stopsBelow: 1,
    toughness: 1, breaksTo: W.WindowBroken, fragile: true,
  },
  [W.Door]: { name: 'Door', blocksMove: true, opaqueBelow: 1, opaqueAbove: 1, opensTo: W.DoorOpen, toughness: 18, breaksTo: W.None },
  [W.DoorOpen]: { name: 'Open door', blocksMove: false, opaqueBelow: 0, opaqueAbove: 1, closesTo: W.Door },
  [W.Plank]: { name: 'Plank wall', blocksMove: true, opaqueBelow: 1, opaqueAbove: 1, toughness: 26, breaksTo: W.None },
  [W.Fence]: { name: 'Fence', blocksMove: true, opaqueBelow: 0, opaqueAbove: 1, stopsBelow: 0.35, toughness: 8, breaksTo: W.None },
  [W.StoneLow]: { name: 'Low wall', blocksMove: true, opaqueBelow: 0.4, opaqueAbove: 1, toughness: 32, breaksTo: W.None },
  [W.Hedge]: { name: 'Hedge', blocksMove: true, opaqueBelow: 0.7, opaqueAbove: 1, toughness: 10, breaksTo: W.None },
  [W.Hull]: { name: 'Hull', blocksMove: true, opaqueBelow: 1, opaqueAbove: 1, toughness: 90, breaksTo: W.None },
  [W.HullDoor]: {
    name: 'Hatch', blocksMove: true, opaqueBelow: 1, opaqueAbove: 1, opensTo: W.HullDoorOpen, toughness: 60, breaksTo: W.None,
  },
  [W.HullDoorOpen]: {
    name: 'Open hatch', blocksMove: false, opaqueBelow: 0, opaqueAbove: 1, closesTo: W.HullDoor, autoCloses: true,
  },
  [W.WindowBroken]: {
    name: 'Broken window', blocksMove: true, opaqueBelow: 0.3, opaqueAbove: 0.9, toughness: 34, breaksTo: W.None,
  },
  [W.Concrete]: { name: 'Concrete wall', blocksMove: true, opaqueBelow: 1, opaqueAbove: 1, toughness: 80, breaksTo: W.None },
};

/** Does a wall stop a shot crossing it at this height (0 = floor, 1 = ceiling)? */
export function wallStopsShot(id: number, height: number): boolean {
  if (id === 0) return false;
  const wall = WALLS[id]!;
  return height < (wall.stopsBelow ?? wall.opaqueBelow) || height > (wall.stopsAbove ?? wall.opaqueAbove);
}

export const O = {
  None: 0,
  Tree: 1,
  Pine: 2,
  Bush: 3,
  Rock: 4,
  Crate: 5,
  Barrel: 6,
  Hay: 7,
  Rubble: 8,
  Table: 9,
  Shelf: 10,
  Console: 11,
  Core: 12,
  Debris: 13,
  StairsN: 14,
  StairsW: 15,
  RampN: 16,
  RampW: 17,
  Earth: 18,
  Beacon: 19,
  Cactus: 20,
  Palm: 21,
  Lamp: 22,
  Car: 23,
  Bed: 24,
  Machine: 25,
  /** A disc in the floor that carries whoever stands on it to the disc above or below. */
  LiftPad: 26,
} as const;

export const OBJECTS: Record<number, ObjDef> = {
  [O.None]: { name: '', blocksMove: false, extraCost: 0, sightHeight: 0, stopsShots: false },
  [O.Tree]: { name: 'Tree', blocksMove: true, extraCost: 0, sightHeight: 1.7, stopsShots: true, tall: true, toughness: 46, breaksTo: O.Rubble, burns: 5 },
  [O.Pine]: { name: 'Pine', blocksMove: true, extraCost: 0, sightHeight: 1.9, stopsShots: true, tall: true, toughness: 46, breaksTo: O.Rubble, burns: 5 },
  [O.Bush]: { name: 'Bush', blocksMove: false, extraCost: 2, sightHeight: 0.55, stopsShots: false, burns: 2 },
  [O.Rock]: { name: 'Boulder', blocksMove: true, extraCost: 0, sightHeight: 0.5, stopsShots: true },
  [O.Crate]: { name: 'Crate', blocksMove: true, extraCost: 0, sightHeight: 0.5, stopsShots: true, toughness: 14, breaksTo: O.Rubble, burns: 3 },
  [O.Barrel]: { name: 'Barrel', blocksMove: true, extraCost: 0, sightHeight: 0.5, stopsShots: true, toughness: 12, breaksTo: O.Rubble },
  [O.Hay]: { name: 'Hay bale', blocksMove: true, extraCost: 0, sightHeight: 0.6, stopsShots: true, toughness: 12, breaksTo: O.None, burns: 3 },
  [O.Rubble]: { name: 'Rubble', blocksMove: false, extraCost: 2, sightHeight: 0, stopsShots: false },
  [O.Table]: { name: 'Table', blocksMove: true, extraCost: 0, sightHeight: 0.35, stopsShots: true, toughness: 10, breaksTo: O.Rubble, burns: 3 },
  [O.Shelf]: { name: 'Cupboard', blocksMove: true, extraCost: 0, sightHeight: 0.85, stopsShots: true, toughness: 16, breaksTo: O.Rubble, burns: 3 },
  [O.Console]: { name: 'Console', blocksMove: true, extraCost: 0, sightHeight: 0.55, stopsShots: true, toughness: 30, breaksTo: O.Rubble },
  [O.Core]: { name: 'Power source', blocksMove: true, extraCost: 0, sightHeight: 0.9, stopsShots: true },
  [O.Debris]: { name: 'Wreckage', blocksMove: true, extraCost: 0, sightHeight: 0.5, stopsShots: true, toughness: 40, breaksTo: O.Rubble },
  [O.StairsN]: { name: 'Stairs', blocksMove: false, extraCost: 0, sightHeight: 0, stopsShots: false, climb: 0 },
  [O.StairsW]: { name: 'Stairs', blocksMove: false, extraCost: 0, sightHeight: 0, stopsShots: false, climb: 6 },
  [O.RampN]: { name: 'Slope', blocksMove: false, extraCost: 0, sightHeight: 0, stopsShots: false, climb: 0 },
  [O.RampW]: { name: 'Slope', blocksMove: false, extraCost: 0, sightHeight: 0, stopsShots: false, climb: 6 },
  [O.Earth]: { name: 'Bank', blocksMove: true, extraCost: 0, sightHeight: 1, stopsShots: true },
  [O.Beacon]: { name: 'Landing light', blocksMove: true, extraCost: 0, sightHeight: 0, stopsShots: false },
  [O.Cactus]: { name: 'Cactus', blocksMove: true, extraCost: 0, sightHeight: 0.8, stopsShots: false, toughness: 8, breaksTo: O.None },
  [O.Palm]: { name: 'Palm', blocksMove: true, extraCost: 0, sightHeight: 1.8, stopsShots: true, tall: true, toughness: 40, breaksTo: O.Rubble, burns: 4 },
  [O.Lamp]: { name: 'Street lamp', blocksMove: true, extraCost: 0, sightHeight: 0.2, stopsShots: false, toughness: 12, breaksTo: O.None },
  [O.Car]: { name: 'Car', blocksMove: true, extraCost: 0, sightHeight: 0.6, stopsShots: true, toughness: 36, breaksTo: O.Debris },
  [O.Bed]: { name: 'Bunk', blocksMove: true, extraCost: 0, sightHeight: 0.4, stopsShots: true, toughness: 12, breaksTo: O.Rubble, burns: 3 },
  [O.Machine]: { name: 'Machinery', blocksMove: true, extraCost: 0, sightHeight: 0.8, stopsShots: true, toughness: 40, breaksTo: O.Rubble },
  [O.LiftPad]: { name: 'Lift pad', blocksMove: false, extraCost: 0, sightHeight: 0, stopsShots: false },
};

/** What lights the ground round it at night, and how far: in cells. */
export const LIGHTS: Readonly<Record<number, number>> = { [O.Lamp]: 4, [O.Beacon]: 3, [O.Console]: 2, [O.Core]: 3, [O.LiftPad]: 2 };

/* Time unit costs. */
export const COST = {
  step: 4,
  diagonal: 6,
  climb: 4, // added to a step that goes up a level
  door: 4, // added to a step that opens a door, and the price of working a door by hand
  swap: 4, // added to a step into a townsperson's cell: they step aside into the one left behind
  turn: 1, // per 45°
  kneel: 4,
  stand: 8,
} as const;

/* ---------- kinds of unit ---------- */

export interface KindDef {
  name: string;
  /** Damage taken off a hit, by the side it comes from. An operative's comes from the vest it wears. */
  armor: Record<ArmorSide, number>;
  /** The body, for gunfire: a column of this radius (in cells) and height (in levels). */
  radius: number;
  height: number;
  kneelHeight: number;
  /** Heights of the eyes and of the muzzle above the floor, standing and kneeling. */
  eye: number;
  kneelEye: number;
  muzzle: number;
  kneelMuzzle: number;
  /** Sees as far by night as by day. */
  nightVision?: boolean;
  /** Flies: it can hang in the open air, and go up and down through it. */
  flies?: boolean;
}

export const KINDS: Record<UnitKind, KindDef> = {
  operative: {
    name: 'Operative', armor: { front: 4, side: 3, rear: 2, under: 2 },
    radius: 0.27, height: 0.8, kneelHeight: 0.52, eye: 0.75, kneelEye: 0.45, muzzle: 0.62, kneelMuzzle: 0.42,
  },
  // Low, quick and fragile: it works its way round to where it is not being looked at.
  skitter: {
    name: 'Skitter', armor: { front: 1, side: 0, rear: 0, under: 0 },
    radius: 0.3, height: 0.5, kneelHeight: 0.5, eye: 0.42, kneelEye: 0.42, muzzle: 0.38, kneelMuzzle: 0.38, nightVision: true,
  },
  // Tall, slow and armoured: it holds its ground, fires from cover and steps back out of sight.
  warder: {
    name: 'Warder', armor: { front: 8, side: 6, rear: 4, under: 4 },
    radius: 0.28, height: 0.92, kneelHeight: 0.92, eye: 0.82, kneelEye: 0.82, muzzle: 0.66, kneelMuzzle: 0.66, nightVision: true,
  },
  // A drifter: it hangs in the air on what holds it up, and comes at the squad from above.
  drifter: {
    name: 'Drifter', armor: { front: 4, side: 3, rear: 2, under: 1 },
    radius: 0.32, height: 0.7, kneelHeight: 0.7, eye: 0.55, kneelEye: 0.55, muzzle: 0.45, kneelMuzzle: 0.45, nightVision: true, flies: true,
  },
  // A heavy weapon platform: a tracked hull with a turret, wide and low, armoured all round.
  platform: {
    name: 'Platform', armor: { front: 30, side: 24, rear: 18, under: 14 },
    radius: 0.42, height: 0.6, kneelHeight: 0.6, eye: 0.55, kneelEye: 0.55, muzzle: 0.5, kneelMuzzle: 0.5,
  },
  // Someone who lives there: no armour, no weapon, and no wish to be anywhere near either side.
  civilian: {
    name: 'Civilian', armor: { front: 0, side: 0, rear: 0, under: 0 },
    radius: 0.25, height: 0.78, kneelHeight: 0.5, eye: 0.72, kneelEye: 0.44, muzzle: 0.6, kneelMuzzle: 0.4,
  },
};

/** Are the two sides at war? The squad and the hostiles are; the hostiles go for civilians too; nobody else is. */
export function areFoes(a: string, b: string): boolean {
  if (a === b) return false;
  if (a === 'civilian') return false;
  if (b === 'civilian') return a === 'hostile';
  return true;
}
