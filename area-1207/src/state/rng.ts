/* A small seeded random generator (mulberry32). Its whole state is one number,
 * which lives in the game state: the same seed always builds the same site. */

export interface Rng {
  /** The generator's state. Read it to save, write it to restore. */
  state: number;
  /** A float in [0, 1). */
  next(): number;
  /** An integer in [lo, hi], both included. */
  int(lo: number, hi: number): number;
  /** True with probability p. */
  chance(p: number): boolean;
  pick<T>(items: readonly T[]): T;
  shuffle<T>(items: T[]): T[];
}

/** A generator whose state lives in someone else's object: here, the `rng` field of the saved game.
 *  Every number drawn moves that field on, so a game saved and loaded goes on rolling the same dice. */
export function bindRng(holder: { rng: number }): Rng {
  const rng = makeRng(holder.rng);
  Object.defineProperty(rng, 'state', {
    get: () => holder.rng >>> 0,
    set: (value: number) => {
      holder.rng = value >>> 0;
    },
  });
  return rng;
}

/** A number from a bell curve centred on 0 with a spread of 1. */
export function gauss(rng: Rng): number {
  const u = Math.max(1e-12, rng.next());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng.next());
}

export function makeRng(seed: number): Rng {
  const rng: Rng = {
    state: seed >>> 0,
    next() {
      rng.state = (rng.state + 0x6d2b79f5) >>> 0;
      let t = rng.state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    int(lo, hi) {
      return lo + Math.floor(rng.next() * (hi - lo + 1));
    },
    chance(p) {
      return rng.next() < p;
    },
    pick(items) {
      return items[Math.floor(rng.next() * items.length)]!;
    },
    shuffle(items) {
      for (let i = items.length - 1; i > 0; i--) {
        const j = Math.floor(rng.next() * (i + 1));
        [items[i], items[j]] = [items[j]!, items[i]!];
      }
      return items;
    },
  };
  return rng;
}

/** A position-based hash in [0, 1): the same cell always gets the same value. Used to vary sprites. */
export function hash2(x: number, y: number, salt = 0): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(salt, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
