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

/** The hair colours townspeople have besides the old, and the colour of the brightest strands of each: the art's own brown
 *  is null, for it is left as drawn. */
export const HAIR_COLOURS: readonly { name: string; to: string | null }[] = [
  { name: 'blond', to: '#f4d27a' },
  { name: 'red', to: '#c4521c' },
  { name: 'dark blond', to: '#b58c4a' },
  { name: 'brown', to: null },
  { name: 'black', to: '#58525c' },
];

/** The colour a townsperson's hair is painted (null for the art's brown), one of five in equal shares, whichever way the
 *  variants are numbered, and not following from the kind or the clothes. */
export function civilianHair(variant: number): string | null {
  return HAIR_COLOURS[(Math.imul(variant + 7, 2246822519) >>> 11) % HAIR_COLOURS.length]!.to;
}
