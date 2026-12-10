/* Each transport has a squad and a load of its own: who flies in it and what goes in its hold for the next mission.
 * An operative picked for a squad names the transport they fly in (`Soldier.craft`); what is loaded (spare gear and
 * the heavy weapon platforms) is kept on the transport (`Craft.load`). Where nothing is named, it is the largest
 * transport at the base: with only one, everything is as it was when there was a single squad to a base.
 *
 * A base with no transport keeps a load of its own (`Base.hold`, `Base.platforms`), for whichever comes; so did every
 * base, in saves from before each transport had its own. The first time the largest transport's load is asked for,
 * the base's goes into it. */

import type { Base, Craft, ItemKind, PlatformKind, Soldier, World } from '../state/types.ts';
import { CRAFT } from './fleet.ts';
import { baseById, craftAt, here } from './here.ts';

/** What is loaded on a transport for its next mission: spare gear in the hold, and heavy weapon platforms. */
export interface Load {
  hold: Partial<Record<ItemKind, number>>;
  platforms: PlatformKind[];
}

/** Seats a heavy weapon platform takes in the transport. */
export const PLATFORM_SEATS = 4;

/** The transports in the hangars of a base, the largest first (by seats, then by hold, then the first to come). */
export function transportsAt(world: World, base: Base = here(world)): Craft[] {
  return craftAt(world, base).filter((c) => CRAFT[c.kind].seats > 0)
    .sort((a, b) => CRAFT[b.kind].seats - CRAFT[a.kind].seats || CRAFT[b.kind].hold - CRAFT[a.kind].hold || a.id - b.id);
}

/** The transport a squad and a load are made up for when none is named: the largest at the base, or none. */
export const mainTransport = (world: World, base: Base = here(world)): Craft | undefined => transportsAt(world, base)[0];

/** What is loaded on a transport; with none, on the base, for whichever comes. */
export function loadOf(world: World, craft: Craft | undefined = mainTransport(world)): Load {
  if (!craft) return here(world);
  if (!craft.load) {
    const base = baseById(world, craft.base);
    // the base's own load goes into its largest transport, the first time that is asked for
    if (base && mainTransport(world, base) === craft && (Object.keys(base.hold).length > 0 || base.platforms.length > 0)) {
      craft.load = { hold: base.hold, platforms: base.platforms };
      base.hold = {};
      base.platforms = [];
    } else craft.load = { hold: {}, platforms: [] };
  }
  return craft.load;
}

/** Every load at a base: each transport's, and the base's own. */
export function loadsAt(world: World, base: Base = here(world)): Load[] {
  // the transports first: the base's own may go into one of them as it is asked for
  const transports = transportsAt(world, base).map((c) => loadOf(world, c));
  return [...transports, base];
}

/** The transport someone picked for a squad flies in: the one they were put in, if it is still in a hangar at their
 *  base, else the largest there. Undefined if they are not picked, or there is no transport. */
export function transportOf(world: World, soldier: Soldier): Craft | undefined {
  if (!soldier.squad) return undefined;
  const base = baseById(world, soldier.base);
  if (!base) return undefined;
  const list = transportsAt(world, base);
  return list.find((c) => c.id === soldier.craft) ?? list[0];
}

/** Is someone picked to fly in this transport? With none (no transport at the base), picked at all. */
export const isAboard = (world: World, soldier: Soldier, craft: Craft | undefined): boolean =>
  soldier.squad && transportOf(world, soldier)?.id === craft?.id;

/** A transport leaves the base for good (sent to another, or lost): those picked for it are no longer, and its load is
 *  taken off, the gear in it free on the shelves again. */
export function unload(world: World, craft: Craft): void {
  for (const s of world.soldiers) {
    if (s.craft !== craft.id) continue;
    s.squad = false;
    delete s.craft;
  }
  delete craft.load;
}
