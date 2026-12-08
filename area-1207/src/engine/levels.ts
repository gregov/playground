/* How hard a campaign is: five levels, chosen at the start and kept to the end. A level changes the
 * others, never the unit: how often their craft come and how soon the big ones join them, how many are
 * aboard, and on the ground how well they shoot, how quick they are to react, how steady they are, and
 * how little they mind being shot at. "Fair" is the game as it was balanced; a skirmish is played at it. */

export interface Level {
  name: string;
  text: string;
  /** Added to every hostile's accuracy, reactions and bravery. */
  aim: number;
  reactions: number;
  bravery: number;
  /** How much a hostile minds a place where it could be shot: below 1 it stands in the open more. */
  caution: number;
  /** How much more often their craft come. */
  pace: number;
  /** The chance that one that comes, once the big ones have started, is a barge; and the day they start. */
  barges: number;
  bargesFrom: number;
  /** Skitters, then warders, aboard each craft over the usual crew. */
  extraSkitters: number;
  extraWarders: number;
}

export const LEVELS: readonly Level[] = [
  {
    name: 'Gentle', text: 'Fewer of them, less often, and poor shots. For learning the game.',
    aim: -12, reactions: -10, bravery: -15, caution: 1.4, pace: 0.7, barges: 0.25, bargesFrom: 8, extraSkitters: -1, extraWarders: 0,
  },
  {
    name: 'Fair', text: 'The game as it was meant to be played.',
    aim: 0, reactions: 0, bravery: 0, caution: 1, pace: 1, barges: 0.35, bargesFrom: 4, extraSkitters: 0, extraWarders: 0,
  },
  {
    name: 'Hard', text: 'They come more often, shoot a little better, hold their nerve longer, and bring one more.',
    aim: 6, reactions: 6, bravery: 10, caution: 0.85, pace: 1.25, barges: 0.4, bargesFrom: 3, extraSkitters: 1, extraWarders: 0,
  },
  {
    name: 'Harsh', text: 'Often, in strength, and they shoot well. Mistakes cost operatives.',
    aim: 12, reactions: 12, bravery: 20, caution: 0.7, pace: 1.5, barges: 0.45, bargesFrom: 2, extraSkitters: 1, extraWarders: 1,
  },
  {
    name: 'Merciless', text: 'As many as there are, as often as they like, and they do not miss much.',
    aim: 18, reactions: 18, bravery: 30, caution: 0.55, pace: 1.8, barges: 0.5, bargesFrom: 1, extraSkitters: 2, extraWarders: 1,
  },
];

/** The level a campaign or a skirmish is played at when nothing says otherwise. */
export const FAIR = 1;

export const levelOf = (n: number | undefined): Level => LEVELS[Math.max(0, Math.min(LEVELS.length - 1, n ?? FAIR))]!;
