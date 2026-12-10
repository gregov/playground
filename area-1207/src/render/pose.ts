/* How what an operative holds is set against the hand, as the pose editor (npm run poses) records it, in three parts that
 * are made one after the other, and what is done with a record. The record itself is poses.ts, which the editor writes.
 *
 *   hands   where the hand is in each picture of the body, and whether what it holds is in front of the body or behind it:
 *           for each facing, standing or kneeling, with the arm raised (ready) or hanging (hang)
 *   grips   for each kind of thing, the one point on its picture that is in the hand, and the way it points in the picture
 *   aims    for each facing, the angle at which what is held points on the screen, for every kind of thing
 *   layers  for a kind of thing that must be in front of the body, or behind it, whichever the hand says
 *
 * The right hand's only are recorded: the left hand's is the right's in a mirror. The investigators have hands, aims and
 * bodies of their own under `figures`, each taken from the operative's where theirs is not recorded; grips and layers
 * belong to the things held, and are the same for both. */

import type { Figure } from '../state/types.ts';

/** In a firing grip (the arm is raised: operative-ready), or hanging at the side (the bare body). */
export type Mode = 'ready' | 'hang';
/** The rows of the sheets: standing and walking share the arm, kneeling has its own. */
export type Group = 'stand' | 'kneel';
/** Which body is drawn: the bare one, with the arms down, or the one with an arm raised in a firing grip (the left
 *  hand's being the same turned about). */
export type Variant = 'bare' | 'ready';

export const MODES: readonly Mode[] = ['ready', 'hang'];
export const GROUPS: readonly Group[] = ['stand', 'kneel'];
export const VARIANTS: readonly Variant[] = ['bare', 'ready'];

/** Where the hand is in the picture of the body, in game pixels: across from where the feet are and up from the soles;
 *  and whether what it holds is drawn before the body, so that the body covers it. */
export interface HandSpot {
  across: number;
  up: number;
  behind: boolean;
}

/** How what is held points, on the screen: the angle its muzzle makes (degrees, 0 to the right, 90 down), whether its picture
 *  is turned over left to right (so that its lit side stays up when it points to the left), and how much larger than its
 *  picture on the ground it is drawn. */
export interface Aim {
  angle: number;
  mirror: boolean;
  scale: number;
}

/** The point of a thing's picture that is in the hand, in game pixels from the picture's top-left corner, and the angle
 *  its muzzle makes in the picture itself (0 to the right, 90 down). */
export interface GripPoint {
  x: number;
  y: number;
  angle: number;
}

/** Where a kind of thing is drawn, whatever the hand says: before the body (behind it) or after it (in front). */
export type Layer = 'front' | 'behind';
export const LAYERS: readonly Layer[] = ['front', 'behind'];

/** How far a body is moved on its tile, across and down, in game pixels, to stand in the middle of it. */
export type Shift = [number, number];

/** By body, then row of the sheet (0 standing, 1 and 2 walking, 3 kneeling): the shift in each of the eight facings, or
 *  null where there is none. */
export type BodyShifts = Partial<Record<Variant, (Shift | null)[][]>>;

/** By mode, then group: one for each of the eight facings, or null where none is recorded and the code's own is used. */
export type ByFacing<T> = Partial<Record<Mode, Partial<Record<Group, (T | null)[]>>>>;

export interface PoseTable {
  hands?: ByFacing<HandSpot>;
  aims?: ByFacing<Aim>;
  grips?: Record<string, GripPoint>;
  layers?: Record<string, Layer>;
  body?: BodyShifts;
  /** For a figure other than the operative: its own hands, aims and bodies. */
  figures?: Partial<Record<OtherFigure, FigureTable>>;
}

/** The figures with records of their own: every one but the operative, whose are the table's own. */
export type OtherFigure = Exclude<Figure, 'operative'>;
export const OTHER_FIGURES: readonly OtherFigure[] = ['investigator'];
/** What a figure records of its own. */
export type FigureTable = Pick<PoseTable, 'hands' | 'aims' | 'body'>;

/** Where a figure's own records are written: the table itself for the operative, else the figure's part of it. */
export function recordsOf(table: PoseTable, figure: Figure): PoseTable {
  if (figure === 'operative') return table;
  return ((table.figures ??= {})[figure] ??= {}) as PoseTable;
}

/** A figure's own records, if it has any (the operative's are the table's own). */
const ownOf = (table: PoseTable, figure: Figure): PoseTable | null =>
  figure === 'operative' ? table : ((table.figures?.[figure] ?? null) as PoseTable | null);

/** A figure's part of the table with nothing left in it goes. */
export function tidyFigures(table: PoseTable): void {
  for (const f of OTHER_FIGURES) {
    const own = table.figures?.[f];
    if (own && !own.hands && !own.aims && !own.body) delete table.figures![f];
  }
  if (table.figures && Object.keys(table.figures).length === 0) delete table.figures;
}

export const groupOf = (row: number): Group => (row === 3 ? 'kneel' : 'stand');

/** The facing a mirror shows: on the screen, up-right (0) and up-left (6) change places, as do right (1) and left (5)
 *  and down-right (2) and down-left (4); down (3) and up (7) stay. */
export const mirrorFacing = (facing: number): number => (((6 - facing) % 8) + 8) % 8;

/** A hand's place in a mirror: across the other way. */
export const mirrorSpot = (s: HandSpot): HandSpot => ({ ...s, across: -s.across });

/** An angle in degrees, brought into -180 to 180 (180 itself, not -180). */
export function wrap(angle: number): number {
  const a = ((((angle + 180) % 360) + 360) % 360) - 180;
  return a === -180 ? 180 : a;
}

/** An aim in a mirror: the angle across the vertical, the picture turned over. */
export const mirrorAim = (a: Aim): Aim => ({ ...a, angle: wrap(180 - a.angle), mirror: !a.mirror });

/* ---------- the records by facing: hands and aims ---------- */

function getIn<T>(by: ByFacing<T> | undefined, mode: Mode, group: Group, facing: number): T | null {
  return by?.[mode]?.[group]?.[facing] ?? null;
}

function setIn<T>(table: PoseTable, key: 'hands' | 'aims', mode: Mode, group: Group, facing: number, value: T | null): void {
  const by = (table[key] ??= {}) as ByFacing<T>;
  const byGroup = (by[mode] ??= {});
  const list = (byGroup[group] ??= Array.from({ length: 8 }, () => null));
  list[facing] = value;
  // nothing left: no entry
  if (list.every((v) => v === null)) delete byGroup[group];
  if (!byGroup.stand && !byGroup.kneel) delete by[mode];
  if (Object.keys(by).length === 0) delete table[key];
}

function countIn<T>(by: ByFacing<T> | undefined, mode?: Mode): number {
  let n = 0;
  for (const m of MODES) if (!mode || m === mode) for (const g of GROUPS) n += (by?.[m]?.[g] ?? []).filter((v) => v !== null).length;
  return n;
}

export const handOf = (table: PoseTable, mode: Mode, group: Group, facing: number): HandSpot | null => getIn(table.hands, mode, group, facing);
export const setHand = (table: PoseTable, mode: Mode, group: Group, facing: number, spot: HandSpot | null): void => setIn(table, 'hands', mode, group, facing, spot);
export const handCount = (table: PoseTable, mode?: Mode): number => countIn(table.hands, mode);

export const aimOf = (table: PoseTable, mode: Mode, group: Group, facing: number): Aim | null => getIn(table.aims, mode, group, facing);
export const setAim = (table: PoseTable, mode: Mode, group: Group, facing: number, aim: Aim | null): void => setIn(table, 'aims', mode, group, facing, aim);
export const aimCount = (table: PoseTable, mode?: Mode): number => countIn(table.aims, mode);

/** A figure's hand, or the operative's where it has none recorded. */
export const handFor = (table: PoseTable, figure: Figure, mode: Mode, group: Group, facing: number): HandSpot | null =>
  (figure === 'operative' ? null : getIn(ownOf(table, figure)?.hands, mode, group, facing)) ?? handOf(table, mode, group, facing);
/** A figure's aim, or the operative's where it has none recorded. */
export const aimFor = (table: PoseTable, figure: Figure, mode: Mode, group: Group, facing: number): Aim | null =>
  (figure === 'operative' ? null : getIn(ownOf(table, figure)?.aims, mode, group, facing)) ?? aimOf(table, mode, group, facing);

/* ---------- grips ---------- */

export const gripPointOf = (table: PoseTable, kind: string): GripPoint | null => table.grips?.[kind] ?? null;

export function setGripPoint(table: PoseTable, kind: string, point: GripPoint | null): void {
  if (point) (table.grips ??= {})[kind] = point;
  else if (table.grips) {
    delete table.grips[kind];
    if (Object.keys(table.grips).length === 0) delete table.grips;
  }
}

export const gripPointCount = (table: PoseTable): number => Object.keys(table.grips ?? {}).length;

/* ---------- layers ---------- */

/** Where a kind of thing is drawn whatever the hand says, or null: it goes with the hand. */
export const layerOf = (table: PoseTable, kind: string): Layer | null => table.layers?.[kind] ?? null;

export function setLayer(table: PoseTable, kind: string, layer: Layer | null): void {
  if (layer) (table.layers ??= {})[kind] = layer;
  else if (table.layers) {
    delete table.layers[kind];
    if (Object.keys(table.layers).length === 0) delete table.layers;
  }
}

export const layerCount = (table: PoseTable): number => Object.keys(table.layers ?? {}).length;

/* ---------- bodies on their tiles ---------- */

/** The shift recorded for a body in a row and facing, or null. */
export function shiftOf(table: PoseTable, variant: Variant, row: number, facing: number): Shift | null {
  return table.body?.[variant]?.[row]?.[facing] ?? null;
}

/** A figure's shift, or the operative's where it has none recorded. */
export const shiftFor = (table: PoseTable, figure: Figure, variant: Variant, row: number, facing: number): Shift | null =>
  (figure === 'operative' ? null : shiftOf(ownOf(table, figure) ?? {}, variant, row, facing)) ?? shiftOf(table, variant, row, facing);

/** Records how a body stands on its tile, or with null takes the record away. */
export function setShift(table: PoseTable, variant: Variant, row: number, facing: number, shift: Shift | null): void {
  const body = (table.body ??= {});
  const rows = (body[variant] ??= Array.from({ length: 4 }, () => Array.from({ length: 8 }, () => null)));
  rows[row]![facing] = shift;
  if (rows.every((r) => r.every((s) => s === null))) delete body[variant];
  if (Object.keys(body).length === 0) delete table.body;
}

/** How many bodies have a shift recorded. */
export function shiftCount(table: PoseTable, variant?: Variant): number {
  let n = 0;
  for (const v of VARIANTS) if (!variant || v === variant) for (const row of table.body?.[v] ?? []) n += row.filter((s) => s !== null).length;
  return n;
}

/** How much is recorded, all told. */
export const poseCount = (table: PoseTable): number => handCount(table) + aimCount(table) + gripPointCount(table) + layerCount(table) + shiftCount(table)
  + OTHER_FIGURES.reduce((n, f) => { const own = ownOf(table, f); return n + (own ? handCount(own) + aimCount(own) + shiftCount(own) : 0); }, 0);

/* ---------- from anything to a table, and a table to the text of poses.ts ---------- */

function number(v: unknown, least: number, most: number, step: number, fallback = 0): number {
  // (rounded again, to what the steps come to, for 0.05 times 21 is not 1.05)
  return typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(most, Math.max(least, Math.round(v / step) * step)) * 1e4) / 1e4 : fallback;
}

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

/** What a table is, from anything: kept only what is the shape of one, every number brought into range. Throws if what
 *  it is given is not a table at all. */
export function clean(raw: unknown): PoseTable {
  if (!isObject(raw)) throw new Error('not a table of poses');
  const out: PoseTable = {};
  const eachFacing = (by: unknown, take: (mode: Mode, group: Group, facing: number, v: Record<string, unknown>) => void): void => {
    if (!isObject(by)) return;
    for (const mode of MODES) {
      const byGroup = by[mode];
      if (!isObject(byGroup)) continue;
      for (const group of GROUPS) {
        const list = byGroup[group];
        if (!Array.isArray(list)) continue;
        for (let facing = 0; facing < 8; facing++) {
          const v = list[facing];
          if (isObject(v)) take(mode, group, facing, v);
        }
      }
    }
  };
  eachFacing(raw.hands, (mode, group, facing, v) => setHand(out, mode, group, facing, {
    across: number(v.across, -40, 40, 0.5), up: number(v.up, -10, 80, 0.5), behind: v.behind === true,
  }));
  eachFacing(raw.aims, (mode, group, facing, v) => setAim(out, mode, group, facing, {
    angle: number(v.angle, -180, 180, 0.5), mirror: v.mirror === true, scale: number(v.scale, 0.25, 4, 0.05, 1),
  }));
  if (isObject(raw.grips)) {
    for (const [kind, v] of Object.entries(raw.grips)) {
      if (!/^[A-Za-z][A-Za-z0-9]*$/.test(kind) || !isObject(v)) continue;
      setGripPoint(out, kind, { x: number(v.x, -20, 160, 0.5), y: number(v.y, -20, 160, 0.5), angle: number(v.angle, -180, 180, 0.5) });
    }
  }
  if (isObject(raw.layers)) {
    for (const [kind, v] of Object.entries(raw.layers)) {
      if (/^[A-Za-z][A-Za-z0-9]*$/.test(kind) && (v === 'front' || v === 'behind')) setLayer(out, kind, v);
    }
  }
  if (isObject(raw.body)) {
    for (const variant of VARIANTS) {
      const rows = raw.body[variant];
      if (!Array.isArray(rows)) continue;
      for (let row = 0; row < 4; row++) {
        const list = rows[row];
        if (!Array.isArray(list)) continue;
        for (let facing = 0; facing < 8; facing++) {
          const s = list[facing];
          if (Array.isArray(s) && s.length === 2) setShift(out, variant, row, facing, [number(s[0], -40, 40, 1), number(s[1], -40, 40, 1)]);
        }
      }
    }
  }
  if (isObject(raw.figures)) {
    for (const figure of OTHER_FIGURES) {
      const own = raw.figures[figure];
      if (!isObject(own)) continue;
      // the figure's own records are cleaned as a table is, and only what a figure has of its own is kept
      const { hands, aims, body } = clean({ hands: own.hands, aims: own.aims, body: own.body });
      const kept: FigureTable = { ...(hands ? { hands } : {}), ...(aims ? { aims } : {}), ...(body ? { body } : {}) };
      if (Object.keys(kept).length) (out.figures ??= {})[figure] = kept;
    }
  }
  return out;
}

/** The text of poses.ts for a table. */
export function source(table: PoseTable): string {
  const body = JSON.stringify(clean(table), null, 1)
    // one hand, aim or grip to a line, one shift, and a row of shifts
    .replace(/\{(?:\s*"[A-Za-z]+": (?:-?\d+(?:\.\d+)?|true|false),?)+\s*\}/g, (m) => m.replace(/\s*\n\s*/g, ' '))
    .replace(/\[\s*-?\d+(?:\.\d+)?,\s*-?\d+(?:\.\d+)?\s*\]/g, (m) => m.replace(/\[\s*/, '[').replace(/,\s*/, ', ').replace(/\s*\]/, ']'))
    .replace(/\[(?:\s*(?:null|\[-?[\d.]+, -?[\d.]+\]),?)+\s*\]/g, (m) => m.replace(/\[\s+/, '[').replace(/\s*\n\s*/g, ' ').replace(/\s+\]/, ']'));
  return `/* How what an operative holds is set against the hand, written by the pose editor: npm run poses. Do not edit by hand.
 * hands: where the hand is in each picture of the body, and whether what it holds is behind the body;
 * grips: for each kind of thing, the point of its picture that is in the hand; aims: for each facing, the angle it points at;
 * layers: the kinds of thing that are always in front of the body, or behind it, whatever the hand says;
 * body: how far each body is moved on its tile, to stand in the middle of it;
 * figures: the investigator's own hands, aims and bodies, where they differ from the operative's.
 * Where there is none, held.ts places it by its own rules. See pose.ts. */

import type { PoseTable } from './pose.ts';

export const POSES: PoseTable = ${body};
`;
}
