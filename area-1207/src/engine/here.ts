/* The base the rules are looking at. A world has up to eight bases; most of what the base rules do (build,
 * hire, research, make, buy, issue kit) happens at one of them, and that one is `world.here`. The base
 * screen points it at the base on screen; the clock points it at each base in turn for that base's hour;
 * a mission points it at the base its squad flew from. */

import type { Base, Craft, Soldier, World } from '../state/types.ts';

/** The base the rules are looking at. */
export function here(world: World): Base {
  return world.bases.find((b) => b.id === world.here) ?? world.bases[0]!;
}

export function baseById(world: World, id: number | null | undefined): Base | undefined {
  return world.bases.find((b) => b.id === id);
}

/** Does something with the rules looking at another base, then looks back where they were. */
export function atBase<T>(world: World, base: Base | number, run: () => T): T {
  const before = world.here;
  world.here = typeof base === 'number' ? base : base.id;
  try {
    return run();
  } finally {
    // back to the base looked at before, unless it fell in the meantime
    world.here = world.bases.some((b) => b.id === before) ? before : world.bases[0]?.id ?? before;
  }
}

/** The living posted to a base: the one the rules are looking at, if none is named. */
export function soldiersAt(world: World, base: Base = here(world)): Soldier[] {
  return world.soldiers.filter((s) => s.alive && s.base === base.id);
}

/** The aircraft whose hangars are at a base. */
export function craftAt(world: World, base: Base = here(world)): Craft[] {
  return world.craft.filter((c) => c.base === base.id);
}

/** The most bases the unit can have. */
export const MAX_BASES = 8;
