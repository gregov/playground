/* Who goes on a mission, and with what. A kit is what an operative is to carry: one thing in each
 * hand, small things on the belt, the rest in the pack. What is put in a kit is spoken for at once:
 * it stays on the shelves, but nobody else can have it, and it cannot be sold or sent (see `free` in
 * base.ts). At take-off the kit is drawn from the stores, and whatever comes home goes back on the
 * shelves; a kit that asks for more than came home keeps asking, and is short until the shelves are
 * stocked again. Standard issue (the carbine, its clips, the field vest) is never short. The same goes
 * for the spare gear loaded on the transport.
 *
 * Also here: what an operative learns on a mission, written into its stats when it comes home. */

import type { Craft, Experience, ItemKind, Kit, KitSlot, PlatformKind, Soldier, VestId, World } from '../state/types.ts';
import type { Rng } from '../state/rng.ts';
import { capacityOf, free, shelved } from './base.ts';
import { CRAFT } from './fleet.ts';
import { BELT_SIZE, GEAR, PACK_SIZE, isGun } from './items.ts';
import { atBase, baseById, here, soldiersAt } from './here.ts';
import { PLATFORM_SEATS, isAboard, loadOf, mainTransport, transportOf } from './transports.ts';

export { VESTS } from './items.ts';
export { PLATFORM_SEATS } from './transports.ts';

/** The room in a transport: seats (less four for each platform loaded) and hold. Without a craft named, the largest
 *  transport in the hangars; with none in the hangars, a Heron's, for whichever comes. */
export function roomIn(world: World, craft: Craft | undefined = mainTransport(world)): { seats: number; hold: number } {
  const def = craft ? CRAFT[craft.kind] : CRAFT.heron;
  return { seats: Math.max(0, def.seats - PLATFORM_SEATS * loadOf(world, craft).platforms.length), hold: def.hold };
}
/** What each platform is on the shelves, and what goes into its weapon. */
export const PLATFORM_ITEM: Record<PlatformKind, string> = { cannon: 'cannonPlatform', rockets: 'rocketPlatform' };
export const PLATFORM_ARMS: Record<PlatformKind, { gun: 'platformCannon' | 'platformLauncher'; clip: 'platformShell' | 'platformRocket' }> = {
  cannon: { gun: 'platformCannon', clip: 'platformShell' },
  rockets: { gun: 'platformLauncher', clip: 'platformRocket' },
};

/** Loads one more platform on a transport (the largest, if none is named), or takes one off. There have to be enough of
 *  them on the shelves, a place in the hold, and four seats for each. */
export function setPlatforms(world: World, kind: PlatformKind, by: 1 | -1, craft: Craft | undefined = mainTransport(world)): string | null {
  const list = loadOf(world, craft).platforms;
  if (by < 0) {
    const at = list.lastIndexOf(kind);
    if (at >= 0) list.splice(at, 1);
    return null;
  }
  if (free(world, PLATFORM_ITEM[kind]) < 1) return 'No more of them on the shelves: buy one';
  if (holdTotal(world, craft) >= roomIn(world, craft).hold) return `The hold takes ${roomIn(world, craft).hold} things`;
  if (roomIn(world, craft).seats < PLATFORM_SEATS) return `No room in the ${craft?.name ?? 'transport'} for it`;
  list.push(kind);
  // whoever no longer has a seat in it stands down (roomIn already counts the platform just loaded)
  const { seats } = roomIn(world, craft);
  const picked = soldiersAt(world).filter((s) => isAboard(world, s, craft));
  for (const s of picked.slice(Math.max(0, seats))) {
    s.squad = false;
    delete s.craft;
  }
  return null;
}

/** Draws the platforms loaded on a transport from the shelves, each with a load for its weapon and a spare if there is
 *  one. */
export function drawPlatforms(world: World, craft: Craft | undefined = mainTransport(world)): { kind: PlatformKind; clips: number }[] {
  const drawn: { kind: PlatformKind; clips: number }[] = [];
  for (const kind of loadOf(world, craft).platforms) {
    const item = PLATFORM_ITEM[kind];
    if (stock(world, item) <= 0) continue;
    here(world).stores[item] = stock(world, item) - 1;
    const clip = PLATFORM_ARMS[kind].clip;
    const clips = Math.min(2, stock(world, clip));
    here(world).stores[clip] = stock(world, clip) - clips;
    drawn.push({ kind, clips });
  }
  return drawn;
}

/** The places taken in a transport's hold: the spare gear, and a place for each platform loaded. */
export function holdTotal(world: World, craft: Craft | undefined = mainTransport(world)): number {
  const load = loadOf(world, craft);
  return Object.values(load.hold).reduce((sum, n) => sum + (n ?? 0), 0) + load.platforms.length;
}

const find = (world: World, id: number): Soldier | undefined => world.soldiers.find((s) => s.id === id && s.alive);
export const stock = (world: World, item: string): number => here(world).stores[item] ?? 0;

/** Why operatives cannot be sent out with this, or null if they can. Standard issue always can. */
export function cannotIssue(world: World, kind: ItemKind): string | null {
  const def = GEAR[kind];
  if (kind === 'body') return 'That is not gear';
  if (def.after && !world.research.done.includes(def.after)) return 'The laboratories have to understand it first';
  return null;
}

/** What one kit asks for, by kind, its loaded clips included. */
export function kitNeeds(kit: Kit): Partial<Record<ItemKind, number>> {
  const needs: Partial<Record<ItemKind, number>> = {};
  const add = (kind: ItemKind): void => {
    needs[kind] = (needs[kind] ?? 0) + 1;
  };
  for (const slot of [...kit.hands, ...kit.belt, ...kit.pack]) {
    if (!slot) continue;
    add(slot.kind);
    if (slot.clip) add(slot.clip);
  }
  return needs;
}

/** What those going on a transport's next mission would ask of the stores, all together, its hold included: by default
 *  those picked to fly in it (the largest transport, if none is named). */
export function squadNeeds(
  world: World, going?: readonly Soldier[], craft: Craft | undefined = mainTransport(world),
): Partial<Record<ItemKind, number>> {
  going ??= soldiersAt(world).filter((x) => isAboard(world, x, craft));
  const total: Partial<Record<ItemKind, number>> = { ...loadOf(world, craft).hold };
  for (const s of going) {
    for (const [kind, n] of Object.entries(kitNeeds(s.kit)) as [ItemKind, number][]) total[kind] = (total[kind] ?? 0) + n;
  }
  return total;
}

export type KitPlace = { at: 'hand'; hand: 0 | 1 } | { at: 'belt'; index: number } | { at: 'pack'; index: number };

/** Puts something in a place in an operative's kit, or takes it out (null). The belt and the pack close up behind. */
export function setKitSlot(world: World, soldierId: number, place: KitPlace, entry: KitSlot | null): string | null {
  const soldier = find(world, soldierId);
  if (!soldier) return 'Nobody of that name';
  const kit = soldier.kit;
  const before = place.at === 'hand' ? kit.hands[place.hand] : (place.at === 'belt' ? kit.belt : kit.pack)[place.index] ?? null;
  if (entry) {
    if (before && before.kind === entry.kind && before.clip === entry.clip) return null;
    const refused = cannotIssue(world, entry.kind);
    if (refused) return refused;
    const def = GEAR[entry.kind];
    if (entry.clip && (!def.gun || !def.gun.clips.includes(entry.clip))) return 'That does not go in it';
    if (entry.clip && cannotIssue(world, entry.clip)) return cannotIssue(world, entry.clip);
    if (place.at === 'belt' && !def.small) return 'Too big for the belt';
    if (place.at === 'belt' && place.index >= kit.belt.length && kit.belt.length >= BELT_SIZE) return 'The belt is full';
    if (place.at === 'pack' && place.index >= kit.pack.length && kit.pack.length >= PACK_SIZE) return 'The pack is full';
    // what is put in has to be on the shelves and not spoken for, besides what comes out of this place
    for (const item of [entry.kind, entry.clip].filter((x): x is ItemKind => x !== undefined)) {
      if (GEAR[item].issue) continue;
      const back = (before?.kind === item ? 1 : 0) + (before?.clip === item ? 1 : 0);
      if (free(world, item) + back < 1) return `No ${GEAR[item].name.toLowerCase()} free on the shelves`;
    }
  }
  const clean = entry ? { kind: entry.kind, ...(entry.clip ? { clip: entry.clip } : {}) } : null;
  // a kit changed by hand is no longer the one a role gave them
  delete soldier.role;
  if (place.at === 'hand') kit.hands[place.hand] = clean;
  else {
    const list = place.at === 'belt' ? kit.belt : kit.pack;
    if (clean === null) list.splice(place.index, 1);
    else if (place.index < list.length) list[place.index] = clean;
    else list.push(clean);
  }
  return null;
}

/** What each vest is on the shelves (the field vest is standard issue). */
export const VEST_ITEM = { alloy: 'alloyVest', flight: 'flightSuit' } as const;

export function setVest(world: World, soldierId: number, vest: VestId): string | null {
  const soldier = find(world, soldierId);
  if (!soldier) return 'Nobody of that name';
  if (vest === 'alloy' && !world.research.done.includes('alloy')) return 'The laboratories have to understand their alloy first';
  if (vest === 'flight' && !world.research.done.includes('flight')) return 'The laboratories have to understand how they fly first';
  if (vest !== soldier.vest && vest !== 'field' && free(world, VEST_ITEM[vest]) < 1) {
    return `No ${vest === 'alloy' ? 'alloy vest' : 'flight suit'} free on the shelves: the workshop makes them`;
  }
  if (vest !== soldier.vest) delete soldier.role;
  soldier.vest = vest;
  return null;
}

/** Puts someone on the squad for the next mission, or takes them off it. The transport has so many seats. */
/** Why an operative cannot be put in the psi lab of their base, or null if they can (or are in it already). */
export function cannotTrainPsi(world: World, soldier: Soldier): string | null {
  if (soldier.psiTraining) return null;
  return atBase(world, soldier.base, () => {
    const seats = capacityOf(world).psiSeats;
    if (seats === 0) return 'There is no psi lab at this base';
    if (soldiersAt(world).filter((s) => s.psiTraining).length >= seats) return 'The psi lab is full';
    return null;
  });
}

/** Puts an operative in the psi lab of their base, to be tested and trained at the end of the month, or takes them out. */
export function setPsiTraining(world: World, soldierId: number, on: boolean): string | null {
  const soldier = find(world, soldierId);
  if (!soldier) return 'Nobody of that name';
  if (on) {
    const refused = cannotTrainPsi(world, soldier);
    if (refused) return refused;
  }
  soldier.psiTraining = on;
  return null;
}

/** Puts someone on a squad or stands them down. On, they fly in the transport named; without one, in the one they
 *  were in, or the largest. Someone in another transport moves to this one, if it has a seat for them. */
export function setSquad(world: World, soldierId: number, on: boolean, craft?: Craft): string | null {
  const soldier = find(world, soldierId);
  if (!soldier) return 'Nobody of that name';
  if (!on) {
    soldier.squad = false;
    delete soldier.craft;
    return null;
  }
  const base = baseById(world, soldier.base) ?? here(world);
  return atBase(world, base, () => {
    const target = craft ?? transportOf(world, soldier) ?? mainTransport(world);
    if (isAboard(world, soldier, target)) return null;
    const { seats } = roomIn(world, target);
    if (soldiersAt(world).filter((s) => s !== soldier && isAboard(world, s, target)).length >= seats) {
      return `The ${target?.name ?? 'transport'} seats ${seats}: take someone off first`;
    }
    soldier.squad = true;
    if (target) soldier.craft = target.id;
    else delete soldier.craft;
    return null;
  });
}

/** Loads one more of a thing on a transport (the largest, if none is named), or takes one off. */
export function setHold(world: World, kind: ItemKind, by: 1 | -1, craft: Craft | undefined = mainTransport(world)): string | null {
  const load = loadOf(world, craft).hold;
  const now = load[kind] ?? 0;
  if (by < 0) {
    if (now <= 0) return null;
    if (now === 1) delete load[kind];
    else load[kind] = now - 1;
    return null;
  }
  const refused = cannotIssue(world, kind);
  if (refused) return refused;
  if (!GEAR[kind].issue && free(world, kind) < 1) return `No ${GEAR[kind].name.toLowerCase()} free on the shelves`;
  const { hold } = roomIn(world, craft);
  if (holdTotal(world, craft) >= hold) return `The hold takes ${hold} things`;
  load[kind] = now + 1;
  return null;
}

/** Takes one of a thing from the stores, if there is one: true if it was there to take. */
function take(world: World, kind: ItemKind): boolean {
  if (GEAR[kind].issue) return true;
  if (stock(world, kind) <= 0) return false;
  here(world).stores[kind] = stock(world, kind) - 1;
  return true;
}

/** Draws a kit from the stores for take-off: what is there goes, what is not is left out, except that a
 *  gun for the right hand that is short is made up with a carbine. Returns what is carried and the names
 *  of what was short. */
export function drawKit(world: World, kit: Kit, vest: VestId): { kit: Kit; vest: VestId; short: string[] } {
  const short: string[] = [];
  const pull = (slot: KitSlot | null): KitSlot | null => {
    if (!slot || cannotIssue(world, slot.kind)) return null;
    if (!take(world, slot.kind)) {
      short.push(GEAR[slot.kind].name);
      return null;
    }
    if (slot.clip && isGun(slot.kind)) {
      if (cannotIssue(world, slot.clip) || !take(world, slot.clip)) {
        short.push(GEAR[slot.clip].name);
        return { kind: slot.kind };
      }
    }
    return { ...slot };
  };
  // nobody goes out empty-handed: a gun that is short is made up with a carbine from the armoury
  const armed = (slot: KitSlot | null): KitSlot | null => {
    const got = pull(slot);
    if (got || !slot || !isGun(slot.kind)) return got;
    return { kind: 'carbine', clip: 'carbineClip' };
  };
  const drawn: Kit = {
    hands: [armed(kit.hands[0]), pull(kit.hands[1])],
    belt: kit.belt.map(pull).filter((s): s is KitSlot => s !== null),
    pack: kit.pack.map(pull).filter((s): s is KitSlot => s !== null),
  };
  let worn: VestId = vest;
  if (vest !== 'field') {
    const item = VEST_ITEM[vest];
    if (stock(world, item) > 0) here(world).stores[item] = stock(world, item) - 1;
    else {
      short.push(vest === 'alloy' ? 'Alloy vest' : 'Flight suit');
      worn = 'field';
    }
  }
  return { kit: drawn, vest: worn, short };
}

/** The places in the kits of the operatives here (not those out on a mission) that the shelves cannot fill, by
 *  operative: "hand:0", "belt:2", "pack:1", "vest". The shelves go round as they would at take-off: the squad first,
 *  each kit in order, hands, belt, pack, then the vest. Empty when every kit is covered, as it is unless something
 *  spoken for was lost or used up. */
export function shortages(world: World): Map<number, Set<string>> {
  const left: Record<string, number> = { ...here(world).stores };
  const out = new Map<number, Set<string>>();
  const soldiers = soldiersAt(world).filter((s) => !world.away?.soldierIds.includes(s.id)).sort((a, b) => Number(b.squad) - Number(a.squad));
  for (const s of soldiers) {
    const short = new Set<string>();
    const want = (item: string, key: string): void => {
      if (GEAR[item as ItemKind]?.issue) return;
      if ((left[item] ?? 0) > 0) left[item]!--;
      else short.add(key);
    };
    const places: [string, KitSlot | null][] = [
      ...s.kit.hands.map((slot, n): [string, KitSlot | null] => [`hand:${n}`, slot]),
      ...s.kit.belt.map((slot, n): [string, KitSlot | null] => [`belt:${n}`, slot]),
      ...s.kit.pack.map((slot, n): [string, KitSlot | null] => [`pack:${n}`, slot]),
    ];
    for (const [key, slot] of places) {
      if (!slot) continue;
      want(slot.kind, key);
      if (slot.clip) want(slot.clip, key);
    }
    if (s.vest !== 'field') want(VEST_ITEM[s.vest], 'vest');
    if (short.size > 0) out.set(s.id, short);
  }
  return out;
}

/** Draws a transport's spare gear from the stores: what is there goes aboard, as far as its hold takes it besides the
 *  platforms loaded. */
export function drawHold(world: World, craft: Craft | undefined = mainTransport(world)): ItemKind[] {
  const load = loadOf(world, craft);
  const room = Math.max(0, roomIn(world, craft).hold - load.platforms.length);
  const aboard: ItemKind[] = [];
  for (const [kind, n] of Object.entries(load.hold) as [ItemKind, number][]) {
    for (let k = 0; k < n && aboard.length < room; k++) if (!cannotIssue(world, kind) && take(world, kind)) aboard.push(kind);
  }
  return aboard;
}

/** Puts what came home back on the shelves. Standard issue is not counted: there is always enough. */
export function putBack(world: World, gear: Partial<Record<ItemKind, number>>, vests: { alloy: number; flight?: number }): void {
  for (const [kind, n] of Object.entries(gear) as [ItemKind, number][]) {
    if (GEAR[kind].issue || !n) continue;
    here(world).stores[kind] = stock(world, kind) + n;
  }
  if (vests.alloy > 0) here(world).stores.alloyVest = stock(world, 'alloyVest') + vests.alloy;
  if ((vests.flight ?? 0) > 0) here(world).stores.flightSuit = stock(world, 'flightSuit') + vests.flight!;
}

/* ---------- colours ---------- */

/** How many colours there are to tell operatives apart by (the sprites have an accent for each). */
export const COLOURS = 14;
/** How many colours there were when operatives were first given one: a save from before then counts by these. */
export const FIRST_COLOURS = 10;

/** The colour fewest operatives at this base wear, the first of them if several are: for someone new. */
export function freeColour(world: World): number {
  const used = Array.from({ length: COLOURS }, () => 0);
  for (const s of soldiersAt(world)) used[(s.color ?? s.id) % COLOURS]!++;
  return used.indexOf(Math.min(...used));
}

/** Gives an operative a colour of their own. */
export function setColour(world: World, soldierId: number, color: number): string | null {
  const soldier = find(world, soldierId);
  if (!soldier) return 'Nobody of that name';
  if (!Number.isInteger(color) || color < 0 || color >= COLOURS) return 'No such colour';
  soldier.color = color;
  return null;
}

/* ---------- kits kept by role ---------- */

/** Keeps an operative's kit and vest under the name of a role. A role of that name already kept is replaced. */
export function savePreset(world: World, soldierId: number, name: string): string | null {
  const soldier = find(world, soldierId);
  if (!soldier) return 'Nobody of that name';
  const called = cleanName(name);
  if (!called) return 'The role needs a name';
  const presets = (world.presets ??= []);
  const copy = structuredClone(soldier.kit);
  const same = presets.find((p) => p.name.toLowerCase() === called.toLowerCase());
  if (same) Object.assign(same, { name: called, kit: copy, vest: soldier.vest });
  else presets.push({ id: Math.max(0, ...presets.map((p) => p.id)) + 1, name: called, kit: copy, vest: soldier.vest });
  return null;
}

export function deletePreset(world: World, id: number): void {
  world.presets = (world.presets ?? []).filter((p) => p.id !== id);
  for (const s of world.soldiers) if (s.role === id) delete s.role;
}

/** Gives an operative the kit kept for a role: their own kit goes back on the shelves first, then each place is
 *  filled as the role has it, as far as what is free allows. Returns the names of what was not free, which is left
 *  out (a gun whose clips were not free goes in unloaded). They are known by the role until their kit is changed by
 *  hand. */
export function applyPreset(world: World, soldierId: number, presetId: number): { refused: string | null; short: string[] } {
  const soldier = find(world, soldierId);
  const preset = world.presets?.find((p) => p.id === presetId);
  if (!soldier) return { refused: 'Nobody of that name', short: [] };
  if (!preset) return { refused: 'No such role', short: [] };
  if (world.away?.soldierIds.includes(soldierId)) return { refused: 'They are on a mission', short: [] };
  const short: string[] = [];
  soldier.kit = { hands: [null, null], belt: [], pack: [] };
  const fill = (place: KitPlace, slot: KitSlot | null): void => {
    if (!slot) return;
    if (setKitSlot(world, soldierId, place, slot) === null) return;
    if (slot.clip && setKitSlot(world, soldierId, place, { kind: slot.kind }) === null) {
      short.push(GEAR[slot.clip].name);
      return;
    }
    short.push(GEAR[slot.kind].name);
  };
  preset.kit.hands.forEach((slot, hand) => fill({ at: 'hand', hand: hand as 0 | 1 }, slot));
  for (const slot of preset.kit.belt) fill({ at: 'belt', index: soldier.kit.belt.length }, slot);
  for (const slot of preset.kit.pack) fill({ at: 'pack', index: soldier.kit.pack.length }, slot);
  // the vest, if it is free and known; otherwise the field vest
  const vest = preset.vest !== soldier.vest && setVest(world, soldierId, preset.vest) !== null ? 'field' : preset.vest;
  if (vest !== preset.vest) {
    short.push(preset.vest === 'alloy' ? 'Alloy vest' : 'Flight suit');
    soldier.vest = 'field';
  }
  soldier.role = preset.id;
  return { refused: null, short };
}

/** The longest name a base or an operative can have. */
export const NAME_LENGTH = 24;

/** A name as it is kept: trimmed, with no runs of spaces, nothing that could be taken for markup, and no longer
 *  than a name can be. Empty if there was nothing in it. */
export function cleanName(text: string): string {
  return text.replace(/[<>&"'`]/g, '').replace(/\s+/g, ' ').trim().slice(0, NAME_LENGTH).trim();
}

/** Gives an operative a new name. */
export function renameSoldier(world: World, soldierId: number, name: string): string | null {
  const soldier = find(world, soldierId);
  if (!soldier) return 'Nobody of that name';
  const called = cleanName(name);
  if (!called) return 'They need a name';
  soldier.name = called;
  return null;
}

/** Lets an operative go. Their kit was only ever a list: nothing has to be handed in. */
export function discharge(world: World, soldierId: number): string | null {
  const soldier = find(world, soldierId);
  if (!soldier) return 'Nobody of that name';
  if (world.away?.soldierIds.includes(soldierId)) return 'They are on a mission';
  world.soldiers = world.soldiers.filter((s) => s !== soldier);
  return null;
}

/** Is there room on the shelves for one more thing? */
export function shelfRoom(world: World): boolean {
  return shelved(world) < capacityOf(world).shelves;
}

/** What an operative learnt on a mission, written into their stats: a skill grows with use.
 *  Returns the names of what grew. */
export function learn(soldier: Soldier, exp: Experience, rng: Rng): string[] {
  const grew: string[] = [];
  const s = soldier.stats;
  const raise = (key: 'accuracy' | 'reactions' | 'throwing' | 'strength' | 'bravery' | 'timeUnits' | 'stamina' | 'health', by: number, cap: number, name: string): void => {
    const before = s[key];
    s[key] = Math.min(cap, s[key] + by);
    if (s[key] > before) grew.push(name);
  };
  const active = exp.shots + exp.throws + exp.reactions + exp.melee + exp.hurt + exp.nerve > 0;
  if (exp.hits > 0) raise('accuracy', rng.int(1, 2) + Math.min(3, Math.floor(exp.hits / 2)), 120, 'accuracy');
  if (exp.reactions > 0) raise('reactions', rng.int(1, 3), 100, 'reactions');
  if (exp.throws > 0) raise('throwing', rng.int(1, 3), 120, 'throwing');
  if (exp.melee > 0) raise('strength', rng.int(1, 2), 70, 'strength');
  if (exp.nerve > 0) raise('bravery', 10, 100, 'bravery');
  if (active) {
    raise('timeUnits', rng.int(0, 2), 80, 'time units');
    raise('stamina', rng.int(0, 2), 100, 'stamina');
    raise('strength', rng.int(0, 1), 70, 'strength');
  }
  if (exp.hurt > 0) {
    const before = s.health;
    raise('health', rng.int(0, 2), 60, 'health');
    soldier.health += s.health - before;
  }
  return [...new Set(grew)];
}

/** The kits the first operatives of a campaign go out with, as the first squad always has: carbines for
 *  most, a sidearm for one, the heavy gun for one, and a grenade each. */
export function starterKits(n: number): Kit[] {
  return Array.from({ length: n }, (_, k): Kit => {
    if (k === 6) return { hands: [{ kind: 'sidearm', clip: 'sidearmClip' }, null], belt: [{ kind: 'sidearmClip' }, { kind: 'grenade' }, { kind: 'medkit' }], pack: [] };
    if (k === 7) return { hands: [{ kind: 'heavyGun', clip: 'heavyAP' }, null], belt: [{ kind: 'grenade' }], pack: [{ kind: 'heavyAP' }] };
    return { hands: [{ kind: 'carbine', clip: 'carbineClip' }, null], belt: [{ kind: 'carbineClip' }, { kind: 'grenade' }], pack: [] };
  });
}
