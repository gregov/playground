/* What the squad knows of a mission on the ground, as plain data and as text: for a program that plays the game
 * through `area1207.agent` (ui/agent.ts), and for the tests. Only what the player could see on the screen: the squad's
 * own units in full; hostiles and townspeople only while they are in view; the ground, and what lies on it, only where
 * it has been seen. */

import type { ArmorSide, Cell, Dir, FireMode, MissionKind, ObjectiveId, Unit, VestId } from '../state/types.ts';
import { type Battle, type MovePlan, planMove, reserveOf } from './actions.ts';
import { type Odds, type Vec3, accuracyOf, bodiesOf, modeOf, modesOf, muzzleOf, shotCost, shotOdds } from './ballistics.ts';
import { dirTowards, idx, turnSteps } from './grid.ts';
import { describe, gunIn, isUp, roundsIn, totalWounds } from './items.ts';
import { reviveTurnsLeft } from './kit.ts';
import { canSeeUnit } from './los.ts';
import { COST, F, O, OBJECTS, WALLS } from './tiles.ts';

/** A hostile in view, as it would be from another cell: in sight or not, the chance of hitting it, and whether the
 *  time units left after walking there and turning to it pay for the shot. */
export interface ShotFrom {
  id: number;
  name: string;
  /** In sight from there, standing and turned to it. */
  sees: boolean;
  /** The chance of a hit with that kind of shot (a whole burst, for a burst), if in sight; else null. */
  chance: number | null;
  /** What the shot costs, and what is left after the walk and the turn (null if there is no way there). */
  cost: number;
  tuLeft: number | null;
  canFire: boolean;
}

/** How each hostile in view would look from a cell: what the readout says while a walk is planned, and what a program
 *  asks before moving. The unit stands there, as a walk leaves it, turned to each in turn. The walk is planned unless
 *  one is given; with no way there, nothing can be paid for, but what would be seen is still said. */
export function shotsFrom(battle: Battle, unit: Unit, cell: Cell, mode?: FireMode, plan?: MovePlan | null): ShotFrom[] {
  const { mission } = battle.game;
  const { map } = mission;
  const held = gunIn(unit);
  const modes = modesOf(unit);
  const kind = mode && modes.includes(mode) ? mode : modes[0];
  if (!held || !kind) return [];
  const here = cell.x === unit.x && cell.y === unit.y && cell.z === unit.z;
  const route = plan !== undefined ? plan : here ? null : planMove(battle, unit, cell);
  const steps = route?.steps ?? [];
  const lastDir = steps.length ? steps[steps.length - 1]!.dir : unit.facing;
  const left = here ? unit.tu : route ? unit.tu - route.total : null;
  const def = modeOf(unit, kind)!;
  const cost = shotCost(unit, kind);
  const fired = Math.max(1, Math.min(def.rounds, roundsIn(held.item)));
  const out: ShotFrom[] = [];
  for (const target of mission.units) {
    if (target.faction !== 'hostile' || !isUp(target) || !battle.spotted.has(target.id)) continue;
    const facing = dirTowards(target.x - cell.x, target.y - cell.y) ?? lastDir;
    const there: Unit = { ...unit, x: cell.x, y: cell.y, z: cell.z, kneeling: here ? unit.kneeling : false, facing };
    const turn = turnSteps(lastDir, facing) * COST.turn;
    const sees = canSeeUnit(map, there, target);
    let chance: number | null = null;
    if (sees) {
      // the shot as it would be from there: with the unit's own body moved there, out of its own way
      const bodies = bodiesOf(map, mission.units.filter((u) => u.faction === 'squad' || battle.spotted.has(u.id)).map((u) => (u.id === unit.id ? there : u)));
      const body = bodies.find((b) => b.id === target.id);
      if (body) chance = 1 - (1 - shotOdds(map, bodies, unit.id, muzzleOf(map, there), body, accuracyOf(there, kind)).chance) ** fired;
    }
    const tuLeft = left === null ? null : left - turn;
    out.push({ id: target.id, name: target.name, sees, chance, cost, tuLeft, canFire: sees && tuLeft !== null && tuLeft >= cost });
  }
  return out;
}

/** One of the squad, or a townsperson in view, that a shot or a blast could hurt: friendly fire. */
export interface AtRisk {
  id: number;
  /** The operative's surname, or "a townsperson". */
  name: string;
  x: number;
  y: number;
  z: number;
  /** The chance a shot hits them instead (a whole burst, for a burst); null for one caught in a blast. */
  chance: number | null;
  /** Within the reach of the blast where the shot or the throw would go off. */
  inBlast: boolean;
}

/** Below this chance, a stray shot is not worth a warning. */
const RISK = 0.02;

/** Friendly fire: those of the squad, and townspeople in view, that a shot could hit instead of what it is aimed at
 *  (from the trial shots in `odds`, so many rounds fired), and those a blast going off at a point would reach. The
 *  shooter counts for the blast. The likeliest first. */
export function friendlyFire(
  battle: Battle, odds: Odds | null, rounds: number, blast?: { at: Vec3; radius: number },
): AtRisk[] {
  const { mission } = battle.game;
  const ours = (u: Unit): boolean => isUp(u) && (u.faction === 'squad' || (u.faction === 'civilian' && battle.spotted.has(u.id)));
  const out = new Map<number, AtRisk>();
  const add = (u: Unit, chance: number | null, inBlast: boolean): void => {
    const was = out.get(u.id);
    out.set(u.id, {
      id: u.id, name: u.faction === 'squad' ? u.name.split(' ').pop()! : 'a townsperson', x: u.x, y: u.y, z: u.z,
      chance: chance ?? was?.chance ?? null, inBlast: inBlast || (was?.inBlast ?? false),
    });
  };
  for (const { unitId, share } of odds?.struck ?? []) {
    const unit = mission.units.find((u) => u.id === unitId);
    const chance = 1 - (1 - share) ** Math.max(1, rounds);
    if (unit && ours(unit) && chance >= RISK) add(unit, Math.round(chance * 100) / 100, false);
  }
  if (blast && blast.radius > 0) {
    for (const unit of mission.units) {
      if (!ours(unit)) continue;
      if (Math.hypot(unit.x + 0.5 - blast.at.x, unit.y + 0.5 - blast.at.y) <= blast.radius && Math.abs(unit.z - Math.floor(blast.at.z)) < 1) {
        add(unit, null, true);
      }
    }
  }
  return [...out.values()].sort((a, b) => Number(b.inBlast) - Number(a.inBlast) || (b.chance ?? 0) - (a.chance ?? 0));
}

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
  /** For one who died: the squad's turns left to bring them back with a medkit, this one included (0: too late). */
  reviveTurns?: number;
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
  /** Every one of them is down, and what is still to be found keeps the mission going. */
  cleared: boolean;
  /** Quick mode: the last of them down wins, and they come looking. */
  quick: boolean;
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
    cleared: mission.cleared ?? false,
    quick: mission.quick ?? false,
    size: { w: map.w, h: map.h, levels: map.levels },
    night: !!map.night,
    selectedId: mission.selectedId,
    squad: squad.map((u) => ({
      id: u.id, name: u.name, rank: u.rank, kind: u.kind, x: u.x, y: u.y, z: u.z, facing: u.facing, kneeling: u.kneeling,
      tu: u.tu, tuMax: u.stats.timeUnits, energy: u.energy, energyMax: u.stats.stamina,
      health: u.health, healthMax: u.stats.health, stun: u.stun, morale: u.morale,
      wounds: { ...u.wounds }, bleeding: totalWounds(u), up: isUp(u),
      ...(u.health <= 0 && u.fellOn !== undefined ? { reviveTurns: reviveTurnsLeft(mission, u) } : {}),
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

/** What the characters of `mapText` stand for. Letters and plain signs only: no = & or ; which some tools take for
 *  something else. */
export const MAP_LEGEND: readonly (readonly [string, string])[] = [
  ['?', 'not seen yet'], [' ', 'open air, nothing to stand on'], ['.', 'floor'], ['h', 'the deck of their craft'],
  ['#', 'something in the way'], ['o', 'something low, that costs more to cross'], ['S', 'stairs or a ramp'],
  ['P', 'a power source'], ['*', 'things lying there'], ['F', 'fire'], ['~', 'smoke'],
  ['0-9', 'one of the squad, by its id, as the calls take it'], ['@', 'one of the squad whose id is 10 or more'], ['H', 'a hostile in view'],
  ['c', 'a townsperson in view'],
  ['- |', 'walls: solid'], ['l', 'wall: low (a fence, a hedge, a low wall)'], ['w', 'wall: a window'],
  ['D', 'wall: a closed door'], ['d', 'wall: an open door'],
];

/** One level of the site as text, as far as it has been seen, rows north to south and columns west to east. With
 *  walls (the default), two characters to a cell each way: the cell is at an odd row and an odd column (counting from
 *  0), its north wall the character above it and its west wall the one to its left. `compact` gives one character
 *  to a cell and leaves the walls out. A window of the site can be asked for: from (x0, y0) to (x1, y1), both
 *  included. See `MAP_LEGEND`. */
export function mapText(
  battle: Battle, z: number, window?: { x0?: number; y0?: number; x1?: number; y1?: number }, compact = false,
): string[] {
  const { mission } = battle.game;
  const { map } = mission;
  const x0 = Math.max(0, window?.x0 ?? 0);
  const y0 = Math.max(0, window?.y0 ?? 0);
  const x1 = Math.min(map.w - 1, window?.x1 ?? map.w - 1);
  const y1 = Math.min(map.h - 1, window?.y1 ?? map.h - 1);
  const unitAt = new Map<number, string>();
  for (const u of mission.units) {
    if (!isUp(u) || u.z !== z) continue;
    const i = idx(map, u.x, u.y, u.z);
    // the squad by its ids, which every order goes by
    if (u.faction === 'squad') unitAt.set(i, u.id <= 9 ? String(u.id) : '@');
    else if (battle.spotted.has(u.id)) unitAt.set(i, u.faction === 'hostile' ? 'H' : 'c');
  }
  const lying = new Set(mission.items.filter((g) => g.z === z).map((g) => idx(map, g.x, g.y, g.z)));
  const wall = (id: number, across: boolean): string => {
    if (!id) return ' ';
    const def = WALLS[id]!;
    if (def.opensTo !== undefined) return 'D';
    if (def.closesTo !== undefined) return 'd';
    if (/window/i.test(def.name)) return 'w';
    if (!def.blocksMove) return ' ';
    if (def.opaqueBelow < 1 || def.stopsBelow !== undefined) return 'l';
    return across ? '-' : '|';
  };
  const cellChar = (i: number): string => {
    if ((map.explored[i]! & 1) === 0) return '?';
    const unit = unitAt.get(i);
    if (unit) return unit;
    if ((map.fire[i] ?? 0) > 0) return 'F';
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
    return floor === F.Hull ? 'h' : '.';
  };
  const lines: string[] = [];
  for (let y = y0; y <= y1; y++) {
    let top = '';
    let row = '';
    for (let x = x0; x <= x1; x++) {
      const i = idx(map, x, y, z);
      if (!compact) top += ` ${(map.explored[i]! & 2) !== 0 ? wall(map.wallN[i]!, true) : ' '}`;
      row += `${compact ? '' : (map.explored[i]! & 4) !== 0 ? wall(map.wallW[i]!, false) : ' '}${cellChar(i)}`;
    }
    if (!compact) lines.push(top);
    lines.push(row);
  }
  return lines;
}
