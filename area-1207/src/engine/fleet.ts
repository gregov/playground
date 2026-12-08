/* What flies: the unit's own aircraft and what they carry, and the others' craft, with the numbers that go with each. */

import type { AirWeaponId, CraftKind, IntruderKind } from '../state/types.ts';

export interface AirWeapon {
  name: string;
  /** Kilometres. */
  range: number;
  /** Average damage of a hit. */
  damage: number;
  /** Chance of a hit, before the target's dodging and the pilot's stance. */
  accuracy: number;
  /** Seconds between shots. */
  reload: number;
  /** Shots a bay holds. The others' weapons do not run out. */
  rounds: number;
}

/** What a weapon bay can be filled with: the weapon itself, and what it fires, kept on the shelves. Most are
 *  bought in, with their rounds; one the workshop makes fires on power, charged while the craft is rearmed. */
export interface BayWeapon extends AirWeapon {
  short: string;
  /** Thousands for the weapon, and for a pack of its rounds; how many rounds there are in a pack. 0 for one that is made. */
  price: number;
  roundPrice: number;
  pack: number;
  /** The name its rounds are kept under in the stores; null for one that is charged at the base and needs none. */
  roundsItem: string | null;
  /** For one the workshop makes: the research that has to be done first. It is not for sale. */
  after?: string;
}

export const AIR_WEAPONS: Record<AirWeaponId, BayWeapon> = {
  cannon: {
    name: 'Cannon', short: 'Cannon', range: 12, damage: 9, accuracy: 0.45, reload: 2, rounds: 120,
    price: 20, roundPrice: 4, pack: 120, roundsItem: 'cannonShells',
  },
  sidewinder: {
    name: 'AIM-9X Sidewinder', short: 'Sidewinder', range: 24, damage: 32, accuracy: 0.8, reload: 6, rounds: 4,
    price: 30, roundPrice: 8, pack: 1, roundsItem: 'sidewinderMissile',
  },
  amraam: {
    name: 'AIM-120D AMRAAM', short: 'AMRAAM', range: 42, damage: 50, accuracy: 0.7, reload: 14, rounds: 4,
    price: 40, roundPrice: 15, pack: 1, roundsItem: 'amraamMissile',
  },
  // made, not bought: it reaches further than a spire's battery, and charges from the base while the craft is rearmed
  beamCannon: {
    name: 'Beam cannon', short: 'Beam', range: 65, damage: 55, accuracy: 0.7, reload: 10, rounds: 10,
    price: 0, roundPrice: 0, pack: 1, roundsItem: null, after: 'beamCannon',
  },
};

/** The weapons that are bought in, with their rounds. */
export const BOUGHT_WEAPONS = (Object.keys(AIR_WEAPONS) as AirWeaponId[]).filter((w) => AIR_WEAPONS[w].roundsItem !== null);

/** How many of a thing in the stores make one piece of gear, as it is bought, shelved, sold and sent: a pack, for
 *  rounds that come by the pack (120 cannon rounds); one, for anything else. */
export function packOf(item: string): number {
  return Object.values(AIR_WEAPONS).find((w) => w.roundsItem === item)?.pack ?? 1;
}

export interface CraftDef {
  name: string;
  role: string;
  /** Leased craft are paid for by the month; the unit's own are built in its workshop, and cost only their upkeep. */
  leased: boolean;
  /** Thousands a month: the lease, or the upkeep. */
  monthly: number;
  /** Kilometres an hour. */
  speed: number;
  /** Kilometres a second by which it can close or open the gap in a fight. An intruder that pulls away faster gets away. */
  closing: number;
  /** Seconds of flying on full tanks, and thousands an hour of flying. */
  fuel: number;
  fuelCost: number;
  hull: number;
  /** Weapon bays, and what is in them when the craft first comes. */
  bays: number;
  armed: readonly (AirWeaponId | null)[];
  /** Operatives it can carry, and things in its hold. */
  seats: number;
  hold: number;
  /** The research that has to be done before it can be built. */
  after?: string;
  text: string;
}

export const CRAFT: Record<CraftKind, CraftDef> = {
  kestrel: {
    name: 'Kestrel', role: 'Interceptor', leased: true, monthly: 45, speed: 2700, closing: 0.9, fuel: 5 * 3600, fuelCost: 2, hull: 100,
    bays: 2, armed: ['cannon', 'amraam'], seats: 0, hold: 0,
    text: 'A leased fighter: two weapon bays, five hours in the air.',
  },
  heron: {
    name: 'Heron', role: 'Transport', leased: true, monthly: 35, speed: 1500, closing: 0.5, fuel: 22 * 3600, fuelCost: 1, hull: 150,
    bays: 0, armed: [], seats: 8, hold: 16,
    text: 'A leased transport: eight seats, a hold for sixteen things, and a day in the air.',
  },
  merlin: {
    name: 'Merlin', role: 'Interceptor', leased: false, monthly: 15, speed: 5400, closing: 2.2, fuel: 6 * 3600, fuelCost: 1, hull: 150,
    bays: 2, armed: [null, null], seats: 0, hold: 0, after: 'engines',
    text: 'Built round their engines: faster than a needle, quick enough to run one down when it turns away, and tougher than a Kestrel.',
  },
  condor: {
    name: 'Condor', role: 'Transport', leased: false, monthly: 12, speed: 2800, closing: 0.8, fuel: 30 * 3600, fuelCost: 1, hull: 220,
    bays: 0, armed: [], seats: 12, hold: 24, after: 'engines',
    text: 'Built round their engines and their alloy: twelve seats, and twice the Heron\'s speed.',
  },
};

export interface IntruderDef {
  name: string;
  /** In words, for the contact report: how big it is, and how high it flies. */
  size: string;
  altitude: string;
  speed: number;
  hull: number;
  weapon: AirWeapon;
  /** Multiplies the chance of hitting it: below 1, it is nimble. */
  evasion: number;
  /** Kilometres a second it pulls away by when it runs for it. A fighter that closes more slowly than that
   *  (a Kestrel closes at 0.9) loses it in the end; 0, and it does not try. */
  flee: number;
  /** Chance that radar picks it up, each time it looks. */
  detect: number;
  /** Who is aboard, as warders and skitters: after a crash, when it has landed by choice, when it has come to
   *  frighten a town, and (for the craft that builds them) in one of their outposts. */
  crew: Record<'crash' | 'landing' | 'terror' | 'outpost', readonly [number, number]>;
  /** What the unit recovers from one. */
  alloys: number;
}

export const INTRUDERS: Record<IntruderKind, IntruderDef> = {
  // Small and quick. It comes to look, and runs when hurt.
  dart: {
    name: 'Dart', size: 'small', altitude: 'very high', speed: 2300, hull: 70, evasion: 0.75, flee: 1, detect: 0.35, alloys: 10,
    weapon: { name: 'Needle array', range: 16, damage: 7, accuracy: 0.4, reload: 3, rounds: Infinity },
    crew: { crash: [1, 2], landing: [2, 3], terror: [1, 4], outpost: [3, 5] },
  },
  // Big and slow. It lands, takes what it came for, and outguns a single fighter.
  barge: {
    name: 'Barge', size: 'large', altitude: 'low', speed: 1500, hull: 240, evasion: 1, flee: 0, detect: 0.55, alloys: 25,
    weapon: { name: 'Lance battery', range: 34, damage: 16, accuracy: 0.5, reload: 5, rounds: Infinity },
    crew: { crash: [2, 3], landing: [3, 4], terror: [2, 6], outpost: [4, 6] },
  },
  // Thin and very fast, from the third month: it searches, and it is hard to catch and harder to hit.
  needle: {
    name: 'Needle', size: 'very small', altitude: 'very high', speed: 4200, hull: 50, evasion: 0.6, flee: 2, detect: 0.25, alloys: 6,
    weapon: { name: 'Needle array', range: 10, damage: 5, accuracy: 0.35, reload: 3, rounds: Infinity },
    crew: { crash: [1, 1], landing: [1, 2], terror: [1, 3], outpost: [3, 5] },
  },
  // Huge, from the fifth month: its battery outreaches every missile the unit has. Only the beam cannon reaches further.
  spire: {
    name: 'Spire', size: 'huge', altitude: 'low', speed: 1800, hull: 700, evasion: 1.1, flee: 0, detect: 0.75, alloys: 60,
    weapon: { name: 'Spire battery', range: 55, damage: 28, accuracy: 0.55, reload: 4, rounds: Infinity },
    crew: { crash: [3, 5], landing: [5, 7], terror: [4, 8], outpost: [5, 7] },
  },
};

/** The month, counted from the start of the campaign, from which each kind of craft comes. */
export const COMES_FROM: Record<IntruderKind, number> = { dart: 0, barge: 0, needle: 2, spire: 4 };

/** Distances that matter in the air, in kilometres. */
export const AIR = {
  /** How close a fighter has to get to bring an intruder to battle. */
  engage: 40,
  /** How far a craft's own instruments reach, without help from the base. */
  visual: 800,
  /** In a dogfight: where a fighter holds off, out of everyone's reach, and where the fight is broken off for good. */
  standoff: 60,
  gone: 75,
} as const;
