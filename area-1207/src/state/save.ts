/* Save and load, in the browser's localStorage. Slot 0 is the autosave, written whenever the game is
 * at rest (at midnight on the map, after a mission, on leaving the page); slots 1 to 10 are the player's,
 * each with a name. A small index beside them keeps each slot's name and dates, so that the list of saves
 * can be shown without reading every game. A save from the version before this one (4, from before kits,
 * wounds and items on the ground) is brought up to date as it is read. */

import type { Base, Campaign, Craft, FireMode, Item, Kit, Mission, SaveFile, Soldier, Unit, ViewState, World } from './types.ts';
import { freeCharmed } from '../engine/actions.ts';
import { AIR_WEAPONS, CRAFT } from '../engine/fleet.ts';
import { itemById } from '../engine/tech.ts';
import { FIRST_COLOURS } from '../engine/roster.ts';

/** Where each slot is kept. Slot 0, the autosave, is where the single save used to be. */
const keyOf = (slot: number): string => (slot === 0 ? 'area-1207.save' : `area-1207.slot.${slot}`);
const INDEX_KEY = 'area-1207.slots';
/** The player's slots, after the autosave. */
export const SLOTS = 10;

function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null; // storage can be switched off (private windows, embedded pages)
  }
}

/** Turns a game into the text that is stored. Exported so that the tests can check the round trip. */
export function serialize(game: Campaign, view: ViewState | null, now = Date.now(), name?: string): string {
  const file: SaveFile = { version: 5, savedAt: now, game, view, ...(name ? { name } : {}) };
  return JSON.stringify(file);
}

/** Reads a stored game back. Returns null for anything that is not a save this version understands. */
export function deserialize(text: string | null): SaveFile | null {
  if (!text) return null;
  try {
    const raw = JSON.parse(text) as { version?: number; game?: { version?: number } } | null;
    if (raw && raw.version === 4 && raw.game?.version === 4) upgrade(raw as unknown as Old);
    const file = raw as Partial<SaveFile> | null;
    if (!file || file.version !== 5 || !file.game || file.game.version !== 5) return null;
    const { mission, world } = file.game;
    if (!mission && !world) return null;
    if (mission) {
      const map = mission.map;
      if (!map || !Array.isArray(map.floor) || map.floor.length !== map.w * map.h * map.levels) return null;
      if (!Array.isArray(mission.units)) return null;
    }
    const places = world as unknown as { bases?: unknown; facilities?: unknown } | null;
    if (world && (!Array.isArray(world.craft) || !Array.isArray(world.soldiers) || !(Array.isArray(places?.bases) || Array.isArray(places?.facilities)) || typeof world.time !== 'number')) return null;
    if (world) complete(world);
    if (mission) {
      mission.level ??= 1;
      mission.kind ??= 'wreck';
      // from when a site had to be searched after the last of them fell: that is the end of it now
      const old = mission as typeof mission & { cleared?: boolean };
      if (old.cleared) {
        freeCharmed(mission);
        mission.outcome ??= 'won';
        delete old.cleared;
      }
    }
    return { version: 5, savedAt: Number(file.savedAt) || 0, game: file.game, view: file.view ?? null, ...(file.name ? { name: String(file.name) } : {}) };
  } catch {
    return null;
  }
}

/* ---------- bringing an older save up to date ---------- */

/** A world as it was saved before it had more than one base: the base's own fields on the world itself. */
type OneBase = Omit<World, 'research'> & {
  base?: { name: string; lon: number; lat: number; radar: number; detect: number };
  facilities?: Base['facilities'];
  staff?: Base['staff'];
  stores?: Base['stores'];
  hold?: Base['hold'];
  arrivals?: Base['arrivals'];
  exposure?: number;
  research: { done: string[]; active?: Base['research']; queue?: string[]; progress?: number };
  workshop?: { jobs?: Base['jobs']; queue?: string[]; progress?: number };
  dogfight?: { craftId: number; intruderId: number; cooldown: number[]; held: boolean[] } & Omit<World['dogfights'][number], 'craft' | 'minimised'> | null;
};

/** Fills in what a world saved before the aircraft had weapon bays, the laboratories several projects, the month a
 *  ledger, and the unit more than one base, from what it did have. A world that has it all is left as it is. */
function complete(world: World): void {
  const w = world as unknown as OneBase;
  if (!Array.isArray(w.dogfights)) {
    const old = w.dogfight;
    w.dogfights = old
      ? [{ ...old, craft: [{ id: old.craftId, cooldown: old.cooldown, holdFire: old.held }], minimised: false }]
      : [];
    for (const fight of w.dogfights) {
      const f = fight as unknown as Record<string, unknown>;
      delete f.craftId;
      delete f.cooldown;
      delete f.held;
    }
    delete w.dogfight;
  }
  for (const craft of w.craft as (Craft & { status: string })[]) {
    if (!Array.isArray(craft.weapons)) {
      // the cannon and the Javelin before: the cannon and the AMRAAM now, in the same order
      craft.weapons = [...CRAFT[craft.kind].armed];
      craft.ammo = craft.weapons.map((weapon, n) => (weapon ? Math.min(AIR_WEAPONS[weapon].rounds, craft.ammo?.[n] ?? AIR_WEAPONS[weapon].rounds) : 0));
    }
    if ((craft.status as string) === 'refit') craft.status = 'repairs';
    craft.lastSeen ??= null;
  }
  if (!Array.isArray(w.bases)) {
    // one base, on the world itself: first bring it up to date as it was, then move it into a base of its own
    const stores = w.stores ?? {};
    let funds = w.funds;
    let active = w.research.active;
    if (!Array.isArray(active)) {
      const queue = w.research.queue ?? [];
      active = queue.map((id, n) => ({ id, scientists: n === 0 ? w.staff?.scientists ?? 0 : 0, progress: n === 0 ? w.research.progress ?? 0 : 0 }));
    }
    let jobs = w.workshop?.jobs;
    if (!Array.isArray(jobs)) {
      // everything on the old list was paid for when it went on; now only the one being made is
      const queue = w.workshop?.queue ?? [];
      jobs = [];
      queue.forEach((id, n) => {
        const item = itemById(id);
        if (n > 0 && item) {
          funds += item.cost;
          for (const [key, k] of Object.entries(item.uses)) stores[key] = (stores[key] ?? 0) + k;
        }
        const last = jobs!.at(-1);
        if (last && last.id === id) last.quantity++;
        else jobs!.push({ id, engineers: n === 0 ? w.staff?.engineers ?? 0 : 0, quantity: 1, made: 0, progress: n === 0 ? w.workshop?.progress ?? 0 : 0, paid: n === 0 });
      });
    }
    const facilities = (w.facilities ?? []).map((f) => ((f.kind as string) === 'infirmary' ? { ...f, kind: 'quarters' as const } : f));
    const old = w.base ?? { name: 'Area 1207', lon: 7.6, lat: 46.4, radar: 0, detect: 1 };
    const base: Base = {
      id: 1, name: old.name, lon: old.lon, lat: old.lat, radar: old.radar, detect: old.detect,
      facilities, staff: w.staff ?? { scientists: 0, engineers: 0 }, stores, hold: w.hold ?? {}, arrivals: w.arrivals ?? [],
      research: active, jobs, exposure: w.exposure ?? 0, platforms: [],
    };
    w.funds = funds;
    w.bases = [base];
    w.here = base.id;
    w.research = { done: w.research.done };
    for (const key of ['base', 'facilities', 'staff', 'stores', 'hold', 'arrivals', 'workshop', 'exposure'] as const) delete w[key];
    for (const soldier of w.soldiers) soldier.base ??= base.id;
    for (const craft of w.craft) craft.base ??= base.id;
  }
  for (const region of w.regions) {
    region.infiltration ??= 0;
    region.withdrawn ??= false;
  }
  w.ledger ??= { purchases: 0, sales: 0, construction: 0, manufacture: 0, transfers: 0, fuel: 0, repairs: 0 };
  w.monthly ??= { activity: {}, unit: {}, downed: 0, escaped: 0, missions: 0, research: 0 };
  w.history ??= [];
  w.level ??= 1;
  w.sited ??= true;
  w.outposts ??= [];
  for (const base of w.bases) base.platforms ??= [];
  w.presets ??= [];
  // a colour each, from the place on the roster, among the ten there were then: as they were drawn before
  for (const soldier of w.soldiers) soldier.color ??= soldier.id % FIRST_COLOURS;
  // a mind tested by nobody yet: its strength comes from who they are, as for a new recruit
  for (const soldier of w.soldiers) {
    soldier.stats.psiStrength ??= 10 + (Math.imul(soldier.id + 1, 2654435761) >>> 0) % 81;
    soldier.stats.psiSkill ??= 0;
  }
  w.raidId ??= null;
  w.raidBase ??= w.raidId === null ? null : w.bases[0]!.id;
}

type OldUnit = Omit<Unit, 'armor' | 'hands' | 'belt' | 'pack' | 'hand' | 'wounds' | 'stun' | 'exp' | 'done'> & {
  weapon: 'carbine' | 'beamer' | 'needler' | 'lance'; armor: number; grenades: number;
};
type OldSoldier = Omit<Soldier, 'kit'> & { weapon: 'carbine' | 'beamer'; grenades: number };
interface Old {
  version: number;
  game: { version: number; world: (Omit<NonNullable<Campaign['world']>, 'soldiers'> & { soldiers: OldSoldier[]; stores: Record<string, number>; hold?: unknown }) | null; mission: (Omit<Mission, 'units'> & { units: OldUnit[] }) | null };
}

/** The clip each of the old guns came with, and what it held. */
const CLIPS = { carbine: ['carbineClip', 20], needler: ['needlerCharge', 24], lance: ['lanceCharge', 10] } as const;

function upgrade(file: Old): void {
  const { world, mission } = file.game;
  if (world) {
    const stores = world.stores;
    const shelf = (key: string, by: number): void => {
      if (by) stores[key] = (stores[key] ?? 0) + by;
    };
    for (const s of world.soldiers) {
      // what was handed out goes back on the shelves: a kit only asks for it at take-off now. Not the gear of the dead,
      // nor of those on a mission, who bring theirs home with them
      if (s.alive && !world.away?.soldierIds.includes(s.id)) {
        if (s.weapon === 'beamer') shelf('beamer', 1);
        if (s.vest === 'alloy') shelf('alloyVest', 1);
        shelf('grenade', s.grenades ?? 0);
      }
      const kit: Kit = {
        hands: [s.weapon === 'beamer' ? { kind: 'beamer' } : { kind: 'carbine', clip: 'carbineClip' }, null],
        belt: [{ kind: 'carbineClip' }, ...Array.from({ length: s.grenades ?? 0 }, () => ({ kind: 'grenade' as const }))],
        pack: [],
      };
      const stats = s.stats as Soldier['stats'];
      stats.strength ??= 30;
      stats.throwing ??= 65;
      (s as unknown as Soldier).kit = kit;
      delete (s as Partial<OldSoldier>).weapon;
      delete (s as Partial<OldSoldier>).grenades;
    }
    world.hold = {};
  }
  if (mission) {
    let next = 1;
    const items: Mission['items'] = [];
    mission.map.smoke ??= {};
    mission.map.fire ??= {};
    for (const u of mission.units) {
      const old = u as Partial<OldUnit>;
      const unit = u as unknown as Unit;
      const gun: Item = { id: next++, kind: old.weapon ?? 'carbine' };
      if (old.weapon && old.weapon !== 'beamer') {
        const [kind, rounds] = CLIPS[old.weapon];
        gun.clip = { kind, rounds };
      }
      const belt: Item[] = Array.from({ length: old.grenades ?? 0 }, () => ({ id: next++, kind: 'grenade' as const, fuse: null }));
      const armor = old.armor ?? 0;
      unit.armor = u.faction === 'squad'
        ? (armor >= 7 ? { front: 9, side: 7, rear: 6, under: 4 } : { front: 4, side: 3, rear: 2, under: 2 })
        : u.kind === 'warder' ? { front: 8, side: 6, rear: 4, under: 4 } : { front: 1, side: 0, rear: 0, under: 0 };
      if (u.faction === 'squad') unit.vest = armor >= 7 ? 'alloy' : 'field';
      unit.stats.strength ??= 30;
      unit.stats.throwing ??= 65;
      unit.hands = [gun, null];
      unit.belt = belt;
      unit.pack = [];
      unit.hand = 0;
      unit.wounds = {};
      unit.stun = 0;
      unit.exp = { shots: 0, hits: 0, throws: 0, reactions: 0, melee: 0, hurt: 0, nerve: 0 };
      unit.done = false;
      delete old.weapon;
      delete old.grenades;
      if (u.health <= 0) {
        // the fallen leave a body and what they carried where they fell
        for (const item of [gun, ...belt]) items.push({ x: u.x, y: u.y, z: u.z, item });
        unit.hands = [null, null];
        unit.belt = [];
        items.push({ x: u.x, y: u.y, z: u.z, item: { id: next++, kind: 'body', unitId: u.id } });
      }
    }
    const m = mission as unknown as Mission;
    m.items = items;
    m.nextItem = next;
    m.moved = [];
    m.alloys = 10;
  }
  file.version = 5;
  file.game.version = 5;
}

/** What the list of saves shows of one. */
export interface SlotInfo {
  slot: number;
  name: string;
  /** When it was saved, in the player's time. */
  savedAt: number;
  /** The date in the game, for a campaign; null for a skirmish. */
  date: number | null;
  /** Where it was saved: on the map, on the ground in a campaign, or in a skirmish. */
  where: 'map' | 'ground' | 'skirmish';
}

/** What the list shows of a save. */
function infoOf(slot: number, file: SaveFile): SlotInfo {
  const { world, mission } = file.game;
  return {
    slot,
    name: file.name ?? (slot === 0 ? 'Autosave' : world ? world.bases[0]?.name ?? 'Area 1207' : 'Skirmish'),
    savedAt: file.savedAt,
    date: world ? world.time : null,
    where: !world ? 'skirmish' : mission ? 'ground' : 'map',
  };
}

function readIndex(store: Storage): Record<number, SlotInfo> {
  try {
    const raw = JSON.parse(store.getItem(INDEX_KEY) ?? '{}') as Record<number, SlotInfo>;
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}

/** Saves a game in a slot, 0 for the autosave, under a name for one of the player's. */
export function saveGame(game: Campaign, view: ViewState | null, slot = 0, name?: string): boolean {
  try {
    const store = storage();
    if (!store) return false;
    const text = serialize(game, view, Date.now(), slot === 0 ? undefined : name);
    store.setItem(keyOf(slot), text);
    const index = readIndex(store);
    index[slot] = infoOf(slot, JSON.parse(text) as SaveFile);
    store.setItem(INDEX_KEY, JSON.stringify(index));
    return true;
  } catch {
    return false; // full or refused: the game goes on, unsaved
  }
}

/** Reads the game in a slot; with no slot given, the one saved last. */
export function loadGame(slot: number | null = latestSlot()): SaveFile | null {
  if (slot === null) return null;
  try {
    return deserialize(storage()?.getItem(keyOf(slot)) ?? null);
  } catch {
    return null;
  }
}

/** Every slot, the autosave first: what is in it, or null if nothing is. A slot the index has not heard of
 *  (a save from before there were slots) is read once to find out. */
export function listSaves(): (SlotInfo | null)[] {
  const store = storage();
  if (!store) return Array.from({ length: SLOTS + 1 }, () => null);
  const index = readIndex(store);
  let changed = false;
  const list = Array.from({ length: SLOTS + 1 }, (_, slot) => {
    const there = store.getItem(keyOf(slot)) !== null;
    if (!there) {
      if (index[slot]) {
        delete index[slot];
        changed = true;
      }
      return null;
    }
    if (!index[slot]) {
      const file = deserialize(store.getItem(keyOf(slot)));
      if (!file) return null;
      index[slot] = infoOf(slot, file);
      changed = true;
    }
    return index[slot]!;
  });
  if (changed) {
    try {
      store.setItem(INDEX_KEY, JSON.stringify(index));
    } catch {
      /* the list is shown all the same */
    }
  }
  return list;
}

/** The slot saved last, or null if there is none. */
export function latestSlot(): number | null {
  let best: SlotInfo | null = null;
  for (const info of listSaves()) if (info && (!best || info.savedAt > best.savedAt)) best = info;
  return best?.slot ?? null;
}

export function hasSave(): boolean {
  return latestSlot() !== null;
}

/* Preferences are kept apart from the game: they belong to the player, not to a mission. */

export interface Settings {
  sound: boolean;
  music: boolean;
  showReach: boolean;
  /** The kind of shot a click on a hostile fires. */
  fireMode: FireMode;
  /** How fast the view scrolls (1 to 5), shots fly (1 to 6), the squad walks and the hostiles walk (1 to 6). */
  scrollSpeed: number;
  shotSpeed: number;
  squadSpeed: number;
  hostileSpeed: number;
  /** Scrolling at the edge of the screen: never, whenever the pointer is there, or only while a button is held. */
  edgeScroll: 'off' | 'auto' | 'held';
  /** Picking an operative from the roster, with Tab or by number: the view goes to them every time, or only when
   *  they are off the screen, so that what was being looked at stays in view. */
  centreOnPick: 'always' | 'off-screen';
  /** A click on the ground moves the whole squad while no hostile is in view; Shift+click, one operative. */
  squadMoves: boolean;
}

const SETTINGS_KEY = 'area-1207.settings';
const DEFAULTS: Settings = {
  sound: true, music: true, showReach: true, fireMode: 'snap', scrollSpeed: 3, shotSpeed: 4, squadSpeed: 4, hostileSpeed: 4, edgeScroll: 'off', centreOnPick: 'off-screen', squadMoves: true,
};

export function loadSettings(): Settings {
  try {
    const raw = storage()?.getItem(SETTINGS_KEY);
    return raw ? { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Settings>) } : { ...DEFAULTS };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(settings: Settings): void {
  try {
    storage()?.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* not saved: nothing to do about it */
  }
}
