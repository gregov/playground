/* The kinds of townsperson the art draws, and which kind each one is. */

/** The kinds of townsperson the art draws, and how many in ten of them each is: mostly grown-ups, and a few children and
 *  old people. */
export const CIVILIAN_TYPES = ['male', 'female', 'boy', 'girl', 'old-male', 'old-female'] as const;
export type CivilianType = (typeof CIVILIAN_TYPES)[number];
const CIVILIAN_SHARES = [3, 3, 1, 1, 1, 1];

/** What kind of townsperson a variant is. Every variant is the same kind every time, and the kinds come in the proportions
 *  of CIVILIAN_SHARES whichever way the variants are numbered (a unit's id, in a battle). */
export function civilianType(variant: number): CivilianType {
  // a spread of the number, for neighbours not to be alike
  let roll = (Math.imul(variant + 1, 2654435761) >>> 0) % 10;
  for (let i = 0; i < CIVILIAN_TYPES.length; i++) {
    roll -= CIVILIAN_SHARES[i]!;
    if (roll < 0) return CIVILIAN_TYPES[i]!;
  }
  return 'male';
}
