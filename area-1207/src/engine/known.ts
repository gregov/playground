/* What the squad knows of a mission on the ground, as plain data and as text: for a program that plays the game
 * through `area1207.agent` (ui/agent.ts), and for the tests. Only what the player could see on the screen: the squad's
 * own units in full; hostiles and townspeople only while they are in view; the ground, and what lies on it, only where
 * it has been seen. */

import type { ArmorSide, Cell, Dir, FireMode, MissionKind, ObjectiveId, Unit, VestId } from '../state/types.ts';
import { type Battle, reserveOf } from './actions.ts';
import { idx } from './grid.ts';
import { describe, isUp, totalWounds } from './items.ts';
import { F, O, OBJECTS, WALLS } from './tiles.ts';

/** One of the squad, as its card shows it. */
export interface KnownOperative {
  id: number;
  name: string;
  rank: string;
  kind: Unit['kind'];
  x: number;
  y: number;
  z: number;
  facing: Dir;
  kneeling: boolean;
  /** Now, and at its best. */
  tu: number;
  tuMax: number;
  energy: number;
  energyMax: number;
  health: number;
  healthMax: number;
  stun: number;
  morale: number;
  wounds: Partial<Record<string, number>>;
  /** Health lost each turn until treated. */
  bleeding: number;
  /** On its feet: not dead, not knocked out. */
  up: boolean;
  reserve: FireMode | 'none';
  /** Time units a walk leaves untouched, for the kind of shot kept back. */
  keep: number;
  holdFire: boolean;
  done: boolean;
  /** Right hand, left hand: what is in each, in words, or null. `hand` is the one in use. */
  hands: [string | null, string | null];
  hand: 0 | 1;
  belt: string[];
  pack: string[];
  vest: VestId | null;
  armor: Record<ArmorSide, number>;
}

/** A hostile or a townsperson in the squad's view now. */
export interface KnownOther {
  id: number;
  faction: 'hostile' | 'civilian';
  kind: Unit['kind'];
  name: string;
  x: number;
  y: number;
  z: number;
  facing: Dir;
  kneeling: boolean;
}

export interface KnownGround {
  codename: string;
  kind: MissionKind;
  turn: number;
  side: Unit['faction'];
  outcome: 'won' | 'lost' | 'withdrawn' | null;
  size: { w: number; h: number; levels: number };
  night: boolean;
  selectedId: number | null;
  squad: KnownOperative[];
  inView: KnownOther[];
  /** What lies on the ground where it has been seen, a cell at a time. */
  items: { x: number; y: number; z: number; things: string[] }[];
  objectives: { id: ObjectiveId; text: string; done: boolean; at?: Cell }[];
}

/** Everything the squad knows, now. */
export function knownGround(battle: Battle): KnownGround {
  const { mission } = battle.game;
  const { map, units } = mission;
  const squad = units.filter((u) => u.faction === 'squad');
  const seen = (c: Cell): boolean => (map.explored[idx(map, c.x, c.y, c.z)]! & 1) !== 0;
  const items = new Map<number, { x: number; y: number; z: number; things: string[] }>();
  for (const g of mission.items) {
    if (!seen(g)) continue;
    const i = idx(map, g.x, g.y, g.z);
    if (!items.has(i)) items.set(i, { x: g.x, y: g.y, z: g.z, things: [] });
    items.get(i)!.things.push(describe(g.item, units));
  }
  return {
    codename: mission.codename,
    kind: mission.kind ?? 'wreck',
    turn: mission.turn,
    side: mission.side,
    outcome: mission.outcome,
    size: { w: map.w, h: map.h, levels: map.levels },
    night: !!map.night,
    selectedId: mission.selectedId,
    squad: squad.map((u) => ({
      id: u.id, name: u.name, rank: u.rank, kind: u.kind, x: u.x, y: u.y, z: u.z, facing: u.facing, kneeling: u.kneeling,
      tu: u.tu, tuMax: u.stats.timeUnits, energy: u.energy, energyMax: u.stats.stamina,
      health: u.health, healthMax: u.stats.health, stun: u.stun, morale: u.morale,
      wounds: { ...u.wounds }, bleeding: totalWounds(u), up: isUp(u),
      reserve: u.reserve, keep: reserveOf(u), holdFire: u.holdFire ?? false, done: u.done,
      hands: [u.hands[0] ? describe(u.hands[0], units) : null, u.hands[1] ? describe(u.hands[1], units) : null],
      hand: u.hand, belt: u.belt.map((i) => describe(i, units)), pack: u.pack.map((i) => describe(i, units)),
      vest: u.vest ?? null, armor: { ...u.armor },
    })),
    inView: units
      .filter((u) => u.faction !== 'squad' && battle.spotted.has(u.id))
      .map((u) => ({
        id: u.id, faction: u.faction as 'hostile' | 'civilian', kind: u.kind, name: u.name,
        x: u.x, y: u.y, z: u.z, facing: u.facing, kneeling: u.kneeling,
      })),
    items: [...items.values()],
    objectives: mission.objectives.map((o) => ({ id: o.id, text: o.text, done: o.done, ...(o.at ? { at: { ...o.at } } : {}) })),
  };
}

/** What the characters of `mapText` stand for. */
export const MAP_LEGEND = [
  'Each cell is the character at an odd row and an odd column; its north wall is the character above it, its west',
  'wall the one to its left. Cells: ? not seen; (space) open air; . floor; , their craft\'s deck; # something in the',
  'way; o something low (it costs more to cross); S stairs or a ramp; P a power source; * things lying there;',
  '! fire; ~ smoke; 1-9 the squad, by its place on the roster (@ after the ninth); H a hostile; c a townsperson.',
  'Walls: - and | solid; = low (a fence, a hedge, a low wall); : a window; D a closed door; / an open one.',
] as const;

/** One level of the site as text, as far as it has been seen: two characters to a cell each way, so that the walls
 *  between cells have a place of their own (see `MAP_LEGEND`). Rows run north to south, columns west to east. A
 *  window of the site can be asked for: from (x0, y0) to (x1, y1), both included. */
export function mapText(battle: Battle, z: number, window?: { x0: number; y0: number; x1: number; y1: number }): string[] {
  const { mission } = battle.game;
  const { map } = mission;
  const x0 = Math.max(0, window?.x0 ?? 0);
  const y0 = Math.max(0, window?.y0 ?? 0);
  const x1 = Math.min(map.w - 1, window?.x1 ?? map.w - 1);
  const y1 = Math.min(map.h - 1, window?.y1 ?? map.h - 1);
  const squad = mission.units.filter((u) => u.faction === 'squad');
  const unitAt = new Map<number, string>();
  for (const u of mission.units) {
    if (!isUp(u) || u.z !== z) continue;
    const i = idx(map, u.x, u.y, u.z);
    if (u.faction === 'squad') {
      const n = squad.indexOf(u) + 1;
      unitAt.set(i, n <= 9 ? String(n) : '@');
    } else if (battle.spotted.has(u.id)) unitAt.set(i, u.faction === 'hostile' ? 'H' : 'c');
  }
  const lying = new Set(mission.items.filter((g) => g.z === z).map((g) => idx(map, g.x, g.y, g.z)));
  const wall = (id: number, across: boolean): string => {
    if (!id) return ' ';
    const def = WALLS[id]!;
    if (def.opensTo !== undefined) return 'D';
    if (def.closesTo !== undefined) return '/';
    if (/window/i.test(def.name)) return ':';
    if (!def.blocksMove) return ' ';
    if (def.opaqueBelow < 1 || def.stopsBelow !== undefined) return '=';
    return across ? '-' : '|';
  };
  const cellChar = (i: number): string => {
    if ((map.explored[i]! & 1) === 0) return '?';
    const unit = unitAt.get(i);
    if (unit) return unit;
    if ((map.fire[i] ?? 0) > 0) return '!';
    if ((map.smoke[i] ?? 0) > 1) return '~';
    const obj = map.obj[i]!;
    if (obj === O.Core) return 'P';
    if (lying.has(i)) return '*';
    if (obj) {
      const def = OBJECTS[obj]!;
      if (def.climb !== undefined) return 'S';
      return def.blocksMove ? '#' : 'o';
    }
    const floor = map.floor[i]!;
    if (floor === F.None) return ' ';
    return floor === F.Hull ? ',' : '.';
  };
  const lines: string[] = [];
  for (let y = y0; y <= y1; y++) {
    let top = '';
    let row = '';
    for (let x = x0; x <= x1; x++) {
      const i = idx(map, x, y, z);
      top += `+${(map.explored[i]! & 2) !== 0 ? wall(map.wallN[i]!, true) : ' '}`;
      row += `${(map.explored[i]! & 4) !== 0 ? wall(map.wallW[i]!, false) : ' '}${cellChar(i)}`;
    }
    lines.push(top, row);
  }
  return lines;
}
