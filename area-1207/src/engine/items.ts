/* What can be carried: guns and what goes into them, things that go off, and the rest of the kit;
 * and the rules for carrying them. A unit has two hands, a belt for small things and a pack.
 * Moving something from one to another costs time units, more to dig it out of the pack than to
 * drop it; carrying more than its strength slows a unit down; and how far it throws depends on
 * its strength and on the weight of what it throws. The numbers for each thing are here. */

import type {
  AmmoId, ArmorSide, Cell, ExplosiveId, FireMode, Item, ItemKind, KitId, Mission, Unit, UnitKind, VestId, WeaponId,
} from '../state/types.ts';
import { KINDS } from './tiles.ts';

export interface ModeDef {
  name: string;
  /** Share of the unit's full time units that the shot costs. */
  tu: number;
  /** Multiplies the unit's firing accuracy. */
  accuracy: number;
  rounds: number;
}

export interface GunDef {
  modes: Partial<Record<FireMode, ModeDef>>;
  /** Fired with the other hand full, it is less steady. */
  twoHanded: boolean;
  /** The clips it takes. None at all: it makes its own rounds, like the beam carbine. */
  clips: readonly AmmoId[];
  /** Average damage of a hit, for a gun that makes its own rounds. With a clip, the clip says. */
  damage?: number;
}

/** What goes off: an explosion, a cloud of smoke, or a fire. */
export interface Blast {
  kind: 'he' | 'smoke' | 'fire';
  /** Damage where it goes off; at the edge, half of it. */
  damage: number;
  /** How far it reaches, in cells. */
  radius: number;
  /** Cover this close to it is broken, if the blast is stronger than it is. */
  breaks: number;
}

export interface AmmoDef {
  gun: WeaponId;
  rounds: number;
  /** Average damage of a hit: between half of this and half as much again. */
  damage: number;
  /** What a hit does besides: armour-piercing rounds take only half the armour's share; explosive and
   *  incendiary ones go off where they stop. */
  effect: 'plain' | 'pierce' | 'blast';
  blast?: Blast;
}

export interface ExplosiveDef {
  blast: Blast;
  /** Armed rather than timed: it goes off when anyone moves next to it. */
  proximity?: boolean;
}

export interface GearDef {
  name: string;
  /** For the hand boxes: a word or two. */
  short: string;
  weight: number;
  /** Fits on the belt. */
  small: boolean;
  /** Thousands, for something bought in. */
  price?: number;
  /** Standard issue: never short, and costs nothing. */
  issue?: boolean;
  /** The research that has to be done before an operative can be sent out with one. */
  after?: string;
  gun?: GunDef;
  ammo?: AmmoDef;
  explosive?: ExplosiveDef;
  text: string;
}

const snap = (tu: number, accuracy: number): ModeDef => ({ name: 'Snap shot', tu, accuracy, rounds: 1 });
const aimed = (tu: number, accuracy: number): ModeDef => ({ name: 'Aimed shot', tu, accuracy, rounds: 1 });
const burst = (tu: number, accuracy: number): ModeDef => ({ name: 'Burst', tu, accuracy, rounds: 3 });

export const GEAR: Record<ItemKind, GearDef> = {
  sidearm: {
    name: 'Sidearm', short: 'Sidearm', weight: 2, small: true, price: 8,
    gun: { twoHanded: false, clips: ['sidearmClip'], modes: { snap: snap(0.18, 0.6), aimed: aimed(0.3, 0.95) } },
    text: 'Light, with a short reach. It leaves the other hand free.',
  },
  sidearmClip: {
    name: 'Sidearm clip', short: 'Clip', weight: 1, small: true, price: 1,
    ammo: { gun: 'sidearm', rounds: 12, damage: 20, effect: 'plain' },
    text: 'Twelve rounds for the sidearm.',
  },
  carbine: {
    name: 'Carbine', short: 'Carbine', weight: 5, small: false, issue: true,
    gun: { twoHanded: true, clips: ['carbineClip'], modes: { snap: snap(0.25, 0.65), aimed: aimed(0.55, 1.15), auto: burst(0.38, 0.42) } },
    text: 'The standard weapon: snap shots, aimed shots and bursts of three.',
  },
  carbineClip: {
    name: 'Carbine clip', short: 'Clip', weight: 1, small: true, issue: true,
    ammo: { gun: 'carbine', rounds: 20, damage: 24, effect: 'plain' },
    text: 'Twenty rounds for the carbine.',
  },
  heavyGun: {
    name: 'Heavy gun', short: 'Heavy gun', weight: 12, small: false, price: 25,
    gun: { twoHanded: true, clips: ['heavyAP', 'heavyHE', 'heavyIN'], modes: { snap: snap(0.33, 0.55), aimed: aimed(0.65, 1.1) } },
    text: 'Slow and heavy, and it hits hard. It takes three kinds of round.',
  },
  heavyAP: {
    name: 'Heavy rounds, armour-piercing', short: 'AP', weight: 3, small: false, price: 3,
    ammo: { gun: 'heavyGun', rounds: 6, damage: 48, effect: 'pierce' },
    text: 'Six rounds that go through half of any armour.',
  },
  heavyHE: {
    name: 'Heavy rounds, explosive', short: 'HE', weight: 3, small: false, price: 4,
    ammo: { gun: 'heavyGun', rounds: 6, damage: 40, effect: 'blast', blast: { kind: 'he', damage: 40, radius: 1.5, breaks: 1.1 } },
    text: 'Six rounds that go off where they stop, and break what is close by.',
  },
  heavyIN: {
    name: 'Heavy rounds, incendiary', short: 'IN', weight: 3, small: false, price: 4,
    ammo: { gun: 'heavyGun', rounds: 6, damage: 34, effect: 'blast', blast: { kind: 'fire', damage: 10, radius: 1.2, breaks: 0 } },
    text: 'Six rounds that start a fire where they stop.',
  },
  launcher: {
    name: 'Rocket launcher', short: 'Launcher', weight: 10, small: false, price: 40,
    gun: { twoHanded: true, clips: ['rocket'], modes: { snap: snap(0.45, 0.6), aimed: aimed(0.75, 1.05) } },
    text: 'One rocket at a time, with a large blast: even a snap shot is worth taking.',
  },
  rocket: {
    name: 'Rocket', short: 'Rocket', weight: 4, small: false, price: 6,
    ammo: { gun: 'launcher', rounds: 1, damage: 70, effect: 'blast', blast: { kind: 'he', damage: 70, radius: 2.5, breaks: 2 } },
    text: 'One rocket for the launcher.',
  },
  // a platform's own weapons: part of it, never handed to anyone
  platformCannon: {
    name: 'Platform cannon', short: 'Cannon', weight: 0, small: false, after: 'never',
    gun: { twoHanded: false, clips: ['platformShell'], modes: { snap: snap(0.25, 0.75), aimed: aimed(0.5, 1.1) } },
    text: 'The cannon on a heavy weapon platform.',
  },
  platformShell: {
    name: 'Platform shells, a box of 30', short: 'Shells', weight: 6, small: false, price: 8, after: 'never',
    ammo: { gun: 'platformCannon', rounds: 30, damage: 58, effect: 'pierce' },
    text: 'Thirty shells for a cannon platform.',
  },
  platformLauncher: {
    name: 'Platform launcher', short: 'Rockets', weight: 0, small: false, after: 'never',
    gun: { twoHanded: false, clips: ['platformRocket'], modes: { snap: snap(0.4, 0.7), aimed: aimed(0.7, 1.05) } },
    text: 'The rocket pod on a heavy weapon platform.',
  },
  platformRocket: {
    name: 'Platform rockets, a rack of 8', short: 'Rack', weight: 8, small: false, price: 40, after: 'never',
    ammo: { gun: 'platformLauncher', rounds: 8, damage: 80, effect: 'blast', blast: { kind: 'he', damage: 80, radius: 2.5, breaks: 2 } },
    text: 'Eight rockets for a rocket platform.',
  },
  beamer: {
    name: 'Beam carbine', short: 'Beam', weight: 5, small: false, after: 'beam',
    gun: { twoHanded: true, clips: [], damage: 33, modes: { snap: snap(0.25, 0.75), aimed: aimed(0.55, 1.25), auto: burst(0.38, 0.5) } },
    text: 'Hits harder than the issue carbine and flies truer. It needs no clips.',
  },
  needler: {
    name: 'Needler', short: 'Needler', weight: 3, small: false, after: 'needler',
    gun: { twoHanded: false, clips: ['needlerCharge'], modes: { snap: snap(0.24, 0.7), auto: burst(0.4, 0.45) } },
    text: 'What the skitters carry: light, quick, and not very hard-hitting.',
  },
  needlerCharge: {
    name: 'Needler charge', short: 'Charge', weight: 1, small: true, after: 'needler',
    ammo: { gun: 'needler', rounds: 24, damage: 12, effect: 'plain' },
    text: 'Twenty-four shots for a needler.',
  },
  lance: {
    name: 'Lance', short: 'Lance', weight: 6, small: false, after: 'lance',
    gun: { twoHanded: true, clips: ['lanceCharge'], modes: { snap: snap(0.3, 0.6), aimed: aimed(0.6, 1.1) } },
    text: 'What the warders carry: slow to fire, and it hits hard.',
  },
  lanceCharge: {
    name: 'Lance charge', short: 'Charge', weight: 1, small: true, after: 'lance',
    ammo: { gun: 'lance', rounds: 10, damage: 26, effect: 'plain' },
    text: 'Ten shots for a lance.',
  },
  grenade: {
    name: 'Grenade', short: 'Grenade', weight: 1, small: true, price: 6,
    explosive: { blast: { kind: 'he', damage: 40, radius: 2.5, breaks: 1.8 } },
    text: 'Primed for a number of turns, then thrown or dropped.',
  },
  mine: {
    name: 'Proximity mine', short: 'Mine', weight: 1, small: true, price: 8,
    explosive: { blast: { kind: 'he', damage: 50, radius: 2, breaks: 1.5 }, proximity: true },
    text: 'Armed, then thrown or put down: it goes off when anyone moves next to it.',
  },
  charge: {
    name: 'Demolition charge', short: 'Demo', weight: 6, small: false, price: 10,
    explosive: { blast: { kind: 'he', damage: 110, radius: 3, breaks: 2.2 } },
    text: 'A large timed blast, too heavy to throw far: for walls, doors and the hull of a wreck.',
  },
  smoke: {
    name: 'Smoke grenade', short: 'Smoke', weight: 1, small: true, price: 3,
    explosive: { blast: { kind: 'smoke', damage: 0, radius: 2.5, breaks: 0 } },
    text: 'A cloud that nobody sees through for a few turns, and that knocks out whoever breathes too much of it.',
  },
  baton: {
    name: 'Stun baton', short: 'Baton', weight: 2, small: false, price: 12,
    text: 'Knocks out what it hits, without wounding it: the way to take a hostile alive.',
  },
  medkit: {
    name: 'Medkit', short: 'Medkit', weight: 2, small: true, price: 10,
    text: 'Stops the two worst wounds bleeding and gives health back. Four uses a mission.',
  },
  sensor: {
    name: 'Motion sensor', short: 'Sensor', weight: 2, small: true, after: 'sensor',
    text: 'Shows where something moved nearby in the last turn, even through walls.',
  },
  psiLens: {
    name: 'Psi lens', short: 'Lens', weight: 1, small: true, after: 'psiLens',
    text: 'Focuses a trained mind on one that can be seen: to break its nerve, or to take it over until the turn ends.',
  },
  body: {
    name: 'Body', short: 'Body', weight: 12, small: false,
    text: 'Someone who is down, dead or knocked out.',
  },
};

export const ALL_KINDS = Object.keys(GEAR) as ItemKind[];

/** What each vest takes off a hit, by the side it comes from. The field vest is standard issue; the
 *  alloy vest is made in the workshop. */
export const VESTS: Record<VestId, Record<ArmorSide, number>> = {
  field: { front: 4, side: 3, rear: 2, under: 2 },
  alloy: { front: 9, side: 7, rear: 6, under: 4 },
  // their alloy again, and what keeps a drifter up: whoever wears it flies
  flight: { front: 11, side: 9, rear: 8, under: 7 },
};
export const VEST_NAMES: Record<VestId, string> = { field: 'Field vest', alloy: 'Alloy vest', flight: 'Flight suit' };

/** Does a unit fly? A drifter does, and so does an operative in a flight suit. */
export const canFly = (unit: Pick<Unit, 'kind' | 'vest'>): boolean => KINDS[unit.kind].flies === true || unit.vest === 'flight';

/* ---------- the rules for carrying ---------- */

export const BELT_SIZE = 4;
export const PACK_SIZE = 5;
/** Time units to put a fresh clip in a gun, to prime something, and to treat a wound. */
export const RELOAD_TU = 15;
export const PRIME_TU = 6;
export const HEAL_TU = 10;
/** Shares of a unit's full time units: a throw, a blow, a sweep with the sensor. */
export const THROW_TU = 0.25;
export const MELEE_TU = 0.2;
export const SCAN_TU = 0.15;
export const MEDKIT_USES = 4;
/** What one use of the medkit does: the worst wounds it stops, the health it gives back (and so much more for each
 *  point a turn of bleeding stopped), the stun it takes off and the morale it gives. */
export const MEDKIT = { wounds: 2, health: 6, perBleed: 2, stun: 30, morale: 20 } as const;
/** An operative who dies can be brought back with a medkit until the end of the squad's second turn after the one
 *  they fell in (all of it, if they fell in the other side's turn), on their feet with so much health and no wound,
 *  and this share of their time units (and of their energy, at least) to act with at once. */
export const REVIVE = { turns: 2, health: 5, tu: 0.5 } as const;
/** How far the motion sensor reaches, in cells. */
export const SCAN_RANGE = 10;

/** Where something is: in one hand, on the belt, in the pack, or on the ground under the unit. */
export type Place =
  | { at: 'hand'; hand: 0 | 1 }
  | { at: 'belt'; index: number }
  | { at: 'pack'; index: number }
  | { at: 'ground'; index: number };

/** Where something can be put: a hand, the belt or the pack (at the end), or the ground. */
export type Slot = { at: 'hand'; hand: 0 | 1 } | { at: 'belt' } | { at: 'pack' } | { at: 'ground' };

export const TAKE_OUT: Record<Place['at'], number> = { hand: 0, belt: 4, pack: 10, ground: 6 };
export const PUT_IN: Record<Place['at'], number> = { hand: 2, belt: 4, pack: 8, ground: 2 };

/** Time units to move something from one place to another: nothing within the belt, the pack or the ground, which
 *  is no move at all, but from one hand to the other as from anywhere into a hand. */
export function moveCost(from: Place['at'], to: Place['at']): number {
  return from === to && from !== 'hand' ? 0 : TAKE_OUT[from] + PUT_IN[to];
}

export const isUp = (unit: Unit): boolean => unit.health > 0 && unit.stun < unit.health;
export const isOut = (unit: Unit): boolean => unit.health > 0 && unit.stun >= unit.health;

/** What the unit has in the hand its orders use. */
export const heldBy = (unit: Unit): Item | null => unit.hands[unit.hand];

/** The gun in a hand, with what is known about it, or null if that hand holds no gun. */
export function gunIn(unit: Unit, hand: 0 | 1 = unit.hand): { item: Item; gun: GunDef } | null {
  const item = unit.hands[hand];
  const gun = item ? GEAR[item.kind].gun : undefined;
  return item && gun ? { item, gun } : null;
}

/** Rounds a gun can still fire before it needs reloading. */
export function roundsIn(item: Item): number {
  const gun = GEAR[item.kind].gun;
  if (!gun) return 0;
  if (gun.clips.length === 0) return Infinity;
  return item.clip?.rounds ?? 0;
}

/** Average damage of the next round out of a gun. */
export function damageOf(item: Item): number {
  const gun = GEAR[item.kind].gun;
  if (!gun) return 0;
  if (item.clip) return GEAR[item.clip.kind].ammo!.damage;
  return gun.damage ?? 0;
}

/** Everything a unit carries. */
export function carried(unit: Unit): Item[] {
  return [...unit.hands.filter((i): i is Item => i !== null), ...unit.belt, ...unit.pack];
}

const BODY_WEIGHT: Record<UnitKind, number> = { operative: 14, skitter: 8, warder: 16, drifter: 10, civilian: 12, platform: 99 };

export function weightOfItem(item: Item, units: readonly Unit[] = []): number {
  if (item.kind === 'body') {
    const who = units.find((u) => u.id === item.unitId);
    return who ? BODY_WEIGHT[who.kind] : GEAR.body.weight;
  }
  const own = GEAR[item.kind].weight;
  return item.clip ? own + 1 : own;
}

export function weightOf(unit: Unit, units: readonly Unit[] = []): number {
  return carried(unit).reduce((sum, item) => sum + weightOfItem(item, units), 0);
}

/** Time units a unit loses at the start of its turn for carrying more than its strength. */
export function overload(unit: Unit, units: readonly Unit[] = []): number {
  return Math.max(0, weightOf(unit, units) - unit.stats.strength);
}

/** How far a unit can throw something, in cells along the ground. */
export function throwRange(unit: Unit, item: Item, units: readonly Unit[] = []): number {
  if (item.kind === 'body') return 0;
  const weight = weightOfItem(item, units);
  return Math.max(1, Math.min(15, Math.floor((unit.stats.strength * 0.42) / (0.6 + weight * 0.25))));
}

/** Can this go on the belt, or in the pack? Bodies go in a hand, or on the ground. */
export const fitsBelt = (item: Item): boolean => GEAR[item.kind].small;
export const fitsPack = (item: Item): boolean => item.kind !== 'body';

/* ---------- making things ---------- */

/** A new item, given the next id of the mission. */
export function makeItem(mission: Pick<Mission, 'nextItem'>, kind: ItemKind, clip?: AmmoId | null): Item {
  const item: Item = { id: mission.nextItem++, kind };
  const def = GEAR[kind];
  if (def.gun && def.gun.clips.length > 0) {
    const fill = clip && def.gun.clips.includes(clip) ? clip : null;
    item.clip = fill ? { kind: fill, rounds: GEAR[fill].ammo!.rounds } : null;
  }
  if (def.ammo) item.rounds = def.ammo.rounds;
  if (def.explosive) item.fuse = null;
  if (kind === 'medkit') item.uses = MEDKIT_USES;
  return item;
}

/** What a hostile of each kind carries: its weapon, loaded, and a spare charge. */
export const ARMS: Record<'skitter' | 'warder' | 'drifter', { gun: WeaponId; clip: AmmoId }> = {
  skitter: { gun: 'needler', clip: 'needlerCharge' },
  warder: { gun: 'lance', clip: 'lanceCharge' },
  drifter: { gun: 'needler', clip: 'needlerCharge' },
};

export const isGun = (kind: ItemKind): kind is WeaponId => GEAR[kind].gun !== undefined;
export const isAmmo = (kind: ItemKind): kind is AmmoId => GEAR[kind].ammo !== undefined;
export const isExplosive = (kind: ItemKind): kind is ExplosiveId => GEAR[kind].explosive !== undefined;
export const isKit = (kind: ItemKind): kind is KitId => kind === 'baton' || kind === 'medkit' || kind === 'sensor';

/** A short description of an item as it is now: "Carbine 14/20", "Grenade, 2 turns", "Medkit ×3". */
export function describe(item: Item, units: readonly Unit[] = []): string {
  const def = GEAR[item.kind];
  if (item.kind === 'body') {
    const who = units.find((u) => u.id === item.unitId);
    if (!who) return 'Body';
    const state = who.health > 0 ? 'out' : 'dead';
    return who.faction === 'squad' ? `${who.name.split(' ').pop()} (${state})` : `${who.name} (${state})`;
  }
  if (def.gun) {
    if (def.gun.clips.length === 0) return def.short;
    if (!item.clip) return `${def.short}, empty`;
    const clip = GEAR[item.clip.kind];
    const label = def.gun.clips.length > 1 ? ` ${clip.short}` : '';
    return `${def.short}${label} ${item.clip.rounds}/${clip.ammo!.rounds}`;
  }
  if (def.ammo) return `${def.short} ${item.rounds ?? def.ammo.rounds}`;
  if (def.explosive) {
    if (item.fuse === null || item.fuse === undefined) return def.short;
    return def.explosive.proximity ? `${def.short}, armed` : `${def.short}, ${item.fuse}t`;
  }
  if (item.kind === 'medkit') return `${def.short} ×${item.uses ?? 0}`;
  return def.short;
}

/** Things on the ground in one cell. */
export function itemsAt(mission: Mission, cell: Cell): Item[] {
  return mission.items.filter((g) => g.x === cell.x && g.y === cell.y && g.z === cell.z).map((g) => g.item);
}

/* ---------- what wounds do ---------- */

const count = (unit: Unit, ...parts: (keyof Unit['wounds'])[]): number => parts.reduce((sum, p) => sum + (unit.wounds[p] ?? 0), 0);

export function totalWounds(unit: Unit): number {
  return Object.values(unit.wounds).reduce((sum, n) => sum + (n ?? 0), 0);
}

/** Wounds to the head and the arms spoil the aim. */
export const aimFactor = (unit: Unit): number => Math.max(0.4, 1 - 0.1 * count(unit, 'head', 'rightArm', 'leftArm'));
/** Wounds to the legs cost time units, every turn. */
export const legFactor = (unit: Unit): number => Math.max(0.5, 1 - 0.1 * count(unit, 'rightLeg', 'leftLeg'));
/** Wounds to the body slow down how fast energy comes back. */
export const breathFactor = (unit: Unit): number => Math.max(0, 1 - 0.25 * count(unit, 'torso'));
