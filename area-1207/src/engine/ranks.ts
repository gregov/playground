/* The six ranks. Everyone starts as a recruit; one mission in which they fought makes an operative
 * of them; the ranks above that are places, a fixed number for the size of the roster, and a place
 * that falls free goes to the best of the rank below. Officers (team lead and up) steady everyone
 * around them on the ground, and losing one is felt more than losing a recruit. */

import type { Soldier } from '../state/types.ts';

export const RANKS = ['Recruit', 'Operative', 'Team lead', 'Field lead', 'Section chief', 'Unit chief'] as const;
export type Rank = (typeof RANKS)[number];

/** A rank's place in the order, from 0 (recruit) to 5. Anything unknown counts as a recruit. */
export function rankIndex(rank: string): number {
  return Math.max(0, (RANKS as readonly string[]).indexOf(rank));
}

/** The first rank that counts as an officer's. */
export const OFFICER = 2;

/** How many places there are at each rank for a roster of this size. The first two ranks have no limit. */
export function placesFor(roster: number): number[] {
  return [Infinity, Infinity, Math.floor(roster / 5), Math.floor(roster / 11), Math.floor(roster / 23), roster >= 30 ? 1 : 0];
}

/** Who is best placed for a promotion: experience first, then what they have done with it. */
const merit = (s: Soldier): number => s.missions * 10 + s.kills * 6 + s.stats.accuracy / 10 + s.stats.reactions / 20;

/** Promotes whoever is due, and returns their names with their new ranks.
 *  `fought` holds those who saw action on the mission just over: a recruit among them becomes an operative. */
export function promote(soldiers: Soldier[], fought: ReadonlySet<number>): { name: string; rank: string }[] {
  const alive = soldiers.filter((s) => s.alive);
  const promoted: { name: string; rank: string }[] = [];
  for (const s of alive) {
    if (rankIndex(s.rank) === 0 && fought.has(s.id)) {
      s.rank = RANKS[1];
      promoted.push({ name: s.name, rank: s.rank });
    }
  }
  const places = placesFor(alive.length);
  // from the top down, and again until nothing moves: a place filled from below opens one there in
  // turn, and a rank nobody holds yet is filled once the rank under it has someone
  for (let moved = true; moved; ) {
    moved = false;
    for (let rank = RANKS.length - 1; rank >= OFFICER; rank--) {
      for (;;) {
        const held = alive.filter((s) => rankIndex(s.rank) === rank).length;
        if (held >= places[rank]!) break;
        const best = alive.filter((s) => rankIndex(s.rank) === rank - 1).sort((a, b) => merit(b) - merit(a))[0];
        if (!best) break;
        best.rank = RANKS[rank]!;
        moved = true;
        const earlier = promoted.find((p) => p.name === best.name);
        if (earlier) earlier.rank = best.rank;
        else promoted.push({ name: best.name, rank: best.rank });
      }
    }
  }
  return promoted;
}
