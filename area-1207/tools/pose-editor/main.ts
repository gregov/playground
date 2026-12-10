/* The pose editor: how what an operative holds is set against the hand, by eye. Run it with `npm run poses`.
 *
 * It draws with the game's own code (held.ts and the art), so what is seen here is what a battle shows. The work is in
 * three phases, each small, and each is used for every kind of thing:
 *
 *   1 Hands   in each picture of the body (the arm raised, or hanging; standing or kneeling; each facing), place the hand,
 *             and say whether what it holds is in front of the body or behind it
 *   2 Grips   for each kind of thing, place the one point of its picture that is in the hand, and the way it points in it
 *   3 Aim     for each facing, set the angle at which what is held points: the same for every kind of thing
 *
 * and a fourth, the body on its tile, to stand in the middle of it. Only the right hand is edited: the left hand's is the
 * right's in a mirror (the strips show it). The operative and the investigator each have their own hands, aims and
 * bodies (the investigator's taken from the operative's until they are placed); the grips are the things', shared. Save writes src/render/poses.ts, which the game reads; where there is no record
 * held.ts places things by its own rules. */

import { ALL_KINDS, makeItem } from '../../src/engine/items.ts';
import { loadArt } from '../../src/render/art.ts';
import { type Atlas, buildAtlas } from '../../src/render/sprites.ts';
import { bodyOf, bodyShift, defaultGrip, drawHeld, isLong, onPicture, raisable, slots, withoutShadow } from '../../src/render/held.ts';
import {
  type Aim, type GripPoint, type HandSpot, type Layer, type Mode, type PoseTable, type Variant,
  aimCount, aimOf, clean, groupOf, gripPointCount, gripPointOf, handCount, handOf, layerOf, mirrorAim, mirrorFacing, mirrorSpot, poseCount,
  recordsOf, setAim, setGripPoint, setHand, setLayer, setShift, shiftCount, shiftFor, shiftOf, tidyFigures, wrap,
} from '../../src/render/pose.ts';
import { POSES } from '../../src/render/poses.ts';
import type { Dir, Figure, ItemKind } from '../../src/state/types.ts';

/* ---------- what is being edited ---------- */

type Phase = 'hands' | 'grips' | 'aim' | 'body';
const PHASES: readonly { phase: Phase; name: string; title: string }[] = [
  { phase: 'hands', name: '1  Hands', title: 'Place the hand in each picture of the body, and say if what it holds is in front or behind' },
  { phase: 'grips', name: '2  Grips', title: 'For each thing, place the point of its picture that is in the hand' },
  { phase: 'aim', name: '3  Aim', title: 'For each facing, set the angle at which what is held points, for every thing' },
  { phase: 'body', name: 'Body', title: 'Move the body on its tile, to stand in the middle of it' },
];

/** The body drawn: 0 standing, 1 and 2 walking, 3 kneeling. Standing and walking share the hand, so share the record. */
type View = 0 | 1 | 2 | 3;
interface Sel { phase: Phase; mode: Mode; kind: ItemKind; facing: number; view: View; figure: Figure }
interface Cfg extends Sel { hand: 0 | 1 }

const DRAFT = 'area-1207-poses-draft-3';
const SELECTED = 'area-1207-poses-selected-3';
const ARROWS = ['↗', '→', '↘', '↓', '↙', '←', '↖', '↑'];
const FACING_NAMES = ['up-right', 'right', 'down-right', 'down', 'down-left', 'left', 'up-left', 'up'];
const VIEWS: readonly { view: View; name: string }[] = [
  { view: 0, name: 'Standing' }, { view: 1, name: 'Walking 1' }, { view: 2, name: 'Walking 2' }, { view: 3, name: 'Kneeling' },
];
/** What can be held, the guns first. */
const KINDS: ItemKind[] = [
  ...ALL_KINDS.filter((k) => !k.startsWith('platform') && k !== 'body' && isLong(k)),
  ...ALL_KINDS.filter((k) => !k.startsWith('platform') && k !== 'body' && !isLong(k)),
];

const groupOfView = (view: View) => groupOf(view);

/** The mode a record is really in: facing up-left the right hand cannot be raised (the art raises the other arm), so its
 *  gun is placed as one that hangs, and so is the left's facing up-right, the same turned about (held.ts: raisable). */
const realMode = (mode: Mode, facing: number): Mode => (mode === 'ready' && !raisable(facing as Dir, 0) ? 'hang' : mode);

function loadTable(): { table: PoseTable; restored: boolean } {
  try {
    const draft = localStorage.getItem(DRAFT);
    if (draft) return { table: clean(JSON.parse(draft)), restored: true };
  } catch { /* a draft that cannot be read is left */ }
  return { table: clean(JSON.parse(JSON.stringify(POSES))), restored: false };
}

await loadArt();
const atlas: Atlas = buildAtlas();
if (!atlas.bareHands) throw new Error('the art did not load: run npm run art');
const { table, restored } = loadTable();

const FIGURES: readonly { figure: Figure; name: string }[] = [{ figure: 'operative', name: 'Operative' }, { figure: 'investigator', name: 'Investigator' }];
const sel: Sel = { phase: 'hands', mode: 'ready', kind: 'carbine', facing: 1, view: 0, figure: 'operative' };
try {
  const saved = JSON.parse(localStorage.getItem(SELECTED) ?? 'null') as Partial<Sel> | null;
  if (saved && PHASES.some((p) => p.phase === saved.phase) && (saved.mode === 'ready' || saved.mode === 'hang') && KINDS.includes(saved.kind as ItemKind)) {
    Object.assign(sel, {
      phase: saved.phase, mode: saved.mode, kind: saved.kind, facing: saved.facing ?? 1, view: saved.view ?? 0,
      figure: FIGURES.some((f) => f.figure === saved.figure) ? saved.figure : 'operative',
    });
  }
} catch { /* start from the default */ }

const persist = (): void => {
  tidyFigures(table);
  localStorage.setItem(DRAFT, JSON.stringify(table));
};

/** Where the figure picked has its own hands, aims and bodies written (the operative's are the table's own). */
const writeTo = (): PoseTable => recordsOf(table, sel.figure);
/** The figure picked's own records, to tell what it has placed itself from what it takes from the operative. */
const ownRecords = (): PoseTable => (sel.figure === 'operative' ? table : (table.figures?.[sel.figure] ?? {}) as PoseTable);

/* ---------- drawing ---------- */

const W = 64;
const H = 72;
/** Where the game's reference point for a unit is: the top corner of its tile (iso.ts). The tile's middle is 16 below. */
const FEET_X = 32;
const FEET_Y = 36;
const TILE_Y = FEET_Y + 16;

type Item = ReturnType<typeof makeItem>;

/** The scene for a configuration: the unit with the thing in the one hand and nothing in the other. In the first phase there
 *  is no thing to see, but one is held all the same, for the body to be the right one. */
function scene(cfg: Cfg): { unit: { facing: Dir; kneeling: boolean; hand: 0 | 1; hands: (Item | null)[] }; item: Item } {
  const item = makeItem({ nextItem: 1 }, cfg.phase === 'hands' || cfg.phase === 'body' ? 'carbine' : cfg.kind);
  const hands = cfg.hand === 0 ? [item, null] : [null, item];
  // in a firing grip the thing is in the hand the orders use; hanging, the other is the one they use
  const active = (cfg.mode === 'ready' ? cfg.hand : 1 - cfg.hand) as 0 | 1;
  return { unit: { facing: cfg.facing as Dir, kneeling: cfg.view === 3, hand: active, hands }, item };
}

interface Options {
  /** Draw what is held. */
  held: boolean;
  /** The hand, as a cross: green in front of the body, blue behind. */
  cross: boolean;
  /** The way it points, from the hand. */
  arrow: boolean;
  /** The middle of the tile, and the grid. */
  guides: boolean;
}

/** Draws one configuration on `canvas`; says where the hand is on it, in game pixels. */
function paint(canvas: HTMLCanvasElement, zoom: number, cfg: Cfg, options: Options): { hx: number; hy: number } {
  canvas.width = W * zoom;
  canvas.height = H * zoom;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.setTransform(zoom, 0, 0, zoom, 0, 0);
  ctx.fillStyle = '#1b2a22';
  ctx.fillRect(0, 0, W, H);
  // the tile the operative stands on
  ctx.fillStyle = '#26402f';
  ctx.beginPath();
  ctx.moveTo(FEET_X, FEET_Y);
  ctx.lineTo(FEET_X + 32, TILE_Y);
  ctx.lineTo(FEET_X, TILE_Y + 16);
  ctx.lineTo(FEET_X - 32, TILE_Y);
  ctx.closePath();
  ctx.fill();
  const { unit } = scene(cfg);
  const body = bodyOf(atlas, unit, 0, cfg.view === 3 ? 0 : cfg.view, cfg.figure);
  const [sx, sy] = bodyShift(body, cfg.facing as Dir, table);
  const x = FEET_X + body.sprite.ox + sx;
  const y = FEET_Y + body.sprite.oy + sy;
  if (options.held) drawHeld(ctx, atlas, unit, body, x, y, 'behind', table);
  // (an operative's picture is finer than the game's pixels: it is drawn as large as the others)
  const res = body.sprite.res ?? 1;
  ctx.drawImage(body.sprite.lit, x, y, body.sprite.lit.width / res, body.sprite.lit.height / res);
  if (options.held) drawHeld(ctx, atlas, unit, body, x, y, 'front', table);
  const slot = slots(atlas, unit, body, table)[0];
  const hx = slot ? x + slot.x : FEET_X;
  const hy = slot ? y + slot.y : FEET_Y;
  if (options.guides) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i <= W; i++) { ctx.moveTo(i * zoom + 0.5, 0); ctx.lineTo(i * zoom + 0.5, canvas.height); }
    for (let j = 0; j <= H; j++) { ctx.moveTo(0, j * zoom + 0.5); ctx.lineTo(canvas.width, j * zoom + 0.5); }
    ctx.stroke();
    ctx.setTransform(zoom, 0, 0, zoom, 0, 0);
    // the middle of the tile
    ctx.fillStyle = 'rgba(255,60,200,0.55)';
    ctx.fillRect(FEET_X, 0, 1, H);
    ctx.fillRect(0, TILE_Y, W, 1);
  }
  if (slot && options.arrow && slot.long) {
    ctx.strokeStyle = '#ffd24a';
    ctx.lineWidth = 0.4;
    const a = (slot.aim.angle * Math.PI) / 180;
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.lineTo(hx + Math.cos(a) * 16, hy + Math.sin(a) * 16);
    ctx.stroke();
  }
  if (slot && options.cross) {
    ctx.fillStyle = slot.spot.behind ? '#38b6ff' : '#00ff66';
    const px = Math.round(hx);
    const py = Math.round(hy);
    ctx.fillRect(px - 2, py, 5, 1);
    ctx.fillRect(px, py - 2, 1, 5);
  }
  return { hx, hy };
}

/* ---------- the record ---------- */

const rightCfg = (over: Partial<Sel> = {}): Cfg => ({ ...sel, ...over, hand: 0 });

/** The right hand's slot, as it is drawn: the record, or the code's own where there is none. */
function slotAt(over: Partial<Sel> = {}): ReturnType<typeof slots>[number] {
  const cfg = rightCfg(over);
  const { unit } = scene(cfg);
  const body = bodyOf(atlas, unit, 0, cfg.view === 3 ? 0 : cfg.view, cfg.figure);
  return slots(atlas, unit, body, table)[0]!;
}

const spotOf = (over: Partial<Sel> = {}): HandSpot => slotAt(over).spot;
const aimAt = (over: Partial<Sel> = {}): Aim => slotAt(over).aim;
const gripNow = (kind = sel.kind): GripPoint => gripPointOf(table, kind) ?? defaultGrip(atlas, kind);

function putSpot(spot: HandSpot | null, over: Partial<Sel> = {}): void {
  const s = { ...sel, ...over };
  setHand(writeTo(), realMode(s.mode, s.facing), groupOfView(s.view), s.facing, spot);
  persist();
  refresh();
}

function putAim(aim: Aim | null, over: Partial<Sel> = {}): void {
  const s = { ...sel, ...over };
  setAim(writeTo(), realMode(s.mode, s.facing), groupOfView(s.view), s.facing, aim);
  persist();
  refresh();
}

function putGrip(point: GripPoint | null): void {
  setGripPoint(table, sel.kind, point);
  persist();
  refresh();
}

const half = (v: number): number => Math.round(v * 2) / 2;

function editSpot(change: (s: HandSpot) => void): void {
  const s = { ...spotOf() };
  change(s);
  s.across = half(s.across);
  s.up = half(s.up);
  putSpot(s);
}

function editAim(change: (a: Aim) => void): void {
  const a = { ...aimAt() };
  change(a);
  a.angle = wrap(Math.round(a.angle * 2) / 2);
  a.scale = Math.min(4, Math.max(0.25, Math.round(a.scale * 100) / 100));
  putAim(a);
}

function editGrip(change: (g: GripPoint) => void): void {
  const g = { ...gripNow() };
  change(g);
  g.x = half(g.x);
  g.y = half(g.y);
  g.angle = wrap(Math.round(g.angle * 2) / 2);
  putGrip(g);
}

const isSetHand = (over: Partial<Sel> = {}): boolean => {
  const s = { ...sel, ...over };
  return handOf(ownRecords(), realMode(s.mode, s.facing), groupOfView(s.view), s.facing) !== null;
};
const isSetAim = (over: Partial<Sel> = {}): boolean => {
  const s = { ...sel, ...over };
  return aimOf(ownRecords(), realMode(s.mode, s.facing), groupOfView(s.view), s.facing) !== null;
};

/* ---------- the body on its tile ---------- */

/** The body the selection is drawn with: bare, or with an arm raised (a gun in a firing grip). */
const variantOf = (facing = sel.facing): Variant => (realMode(sel.mode, facing) === 'ready' ? 'ready' : 'bare');
const shiftHere = (): [number, number] => shiftFor(table, sel.figure, variantOf(), sel.view, sel.facing) ?? [0, 0];

function putShift(variant: Variant, row: number, facing: number, shift: [number, number] | null): void {
  setShift(writeTo(), variant, row, facing, shift);
  persist();
}

function moveBody(dx: number, dy: number): void {
  putShift(variantOf(), sel.view, sel.facing, [Math.round(dx), Math.round(dy)]);
  refresh();
}

/** The body as it is drawn, for a row and facing, with nothing in its hands or with a carbine in the right. */
function bodyFor(variant: Variant, row: number, facing: number): ReturnType<typeof bodyOf> {
  const carbine = makeItem({ nextItem: 1 }, 'carbine');
  const unit = { facing: facing as Dir, kneeling: row === 3, hand: 0 as const, hands: variant === 'ready' ? [carbine, null] : [null, null] };
  return bodyOf(atlas, unit, 0, row === 3 ? 0 : row, sel.figure);
}

/** How far across the body must move for the middle of its head to be over the middle of the tile (the picture is placed
 *  by its feet, which are not where the eye takes its middle to be). */
function headShift(variant: Variant, row: number, facing: number): number {
  const { sprite } = bodyFor(variant, row, facing);
  const { width: w, height: h } = sprite.lit;
  const data = sprite.lit.getContext('2d')!.getImageData(0, 0, w, h).data;
  const solid = (i: number, j: number): boolean => data[(j * w + i) * 4 + 3]! > 200;
  let top = h;
  let bottom = 0;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (solid(i, j)) { top = Math.min(top, j); bottom = Math.max(bottom, j); }
  // the head: the top fifth of the figure
  let sum = 0;
  let n = 0;
  for (let j = top; j <= top + Math.round((bottom - top) * 0.2); j++) for (let i = 0; i < w; i++) if (solid(i, j)) { sum += i + 0.5; n++; }
  // (in the game's pixels: the picture's own are finer, and its origin is in the game's)
  return n ? Math.round(-sprite.ox - sum / n / (sprite.res ?? 1)) : 0;
}

function centreHere(): void {
  const [, dy] = shiftHere();
  putShift(variantOf(), sel.view, sel.facing, [headShift(variantOf(), sel.view, sel.facing), dy]);
  refresh();
}

function centreAll(): void {
  const variant = variantOf();
  for (let row = 0; row < 4; row++) {
    for (let facing = 0; facing < 8; facing++) {
      const [, dy] = shiftFor(table, sel.figure, variant, row, facing) ?? [0, 0];
      putShift(variant, row, facing, [headShift(variant, row, facing), dy]);
    }
  }
  refresh();
}

function sameInAllRows(): void {
  const now = shiftHere();
  for (let row = 0; row < 4; row++) putShift(variantOf(), row, sel.facing, [...now]);
  refresh();
}

/* ---------- the page ---------- */

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { className?: string } = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

const app = document.getElementById('app')!;
app.textContent = '';

const big = el('canvas', { id: 'big' });
// (even, so that the fine pixels of an operative are all the same size on the screen)
const BIG_ZOOM = 10;
const GRIP_ZOOM = 22;
const GRIP_BOX = 30;
let grid = true;
/** Where the hand is on the big picture, and where the picture of a thing is drawn, as it was last drawn. */
let geometry = { hx: 0, hy: 0, ox: 0, oy: 0, res: 1 };

const status = el('div', { id: 'status' });
const say = (text: string, bad = false): void => {
  status.textContent = text;
  status.className = bad ? 'bad' : '';
};

const button = (text: string, title: string, run: () => void, className = ''): HTMLButtonElement => el('button', { textContent: text, title, className, onclick: run });
const labelled = (name: string, input: HTMLElement): HTMLElement => el('label', {}, el('span', { className: 'name', textContent: name }), input);
const numberField = (step: number, change: (v: number) => void): HTMLInputElement => {
  const input = el('input', { type: 'number', step: String(step), onchange: () => { const v = Number(input.value); if (Number.isFinite(v)) change(v); } });
  return input;
};
const checkField = (change: (on: boolean) => void): HTMLInputElement => {
  const input = el('input', { type: 'checkbox', onchange: () => change(input.checked) });
  return input;
};

/** A part of the side panel, shown only in some phases. */
const section = (phases: Phase[], ...children: (Node | string)[]): HTMLElement => {
  const node = el('div', {}, ...children);
  node.dataset.phases = phases.join(' ');
  return node;
};

// the phases
const phaseButtons = PHASES.map(({ phase, name, title }) => button(name, title, () => { sel.phase = phase; refresh(); }));
// whose body: each figure has its own hands, aims and bodies
const figureButtons = FIGURES.map(({ figure, name }) => button(name, `Place the hands, aims and body of the ${name.toLowerCase()} (F)`, () => { sel.figure = figure; refresh(); }));

// which body, which thing
const modeButtons = (['ready', 'hang'] as const).map((mode) => button(
  mode === 'ready' ? 'Raised arm' : 'Hanging arm',
  mode === 'ready' ? 'The gun is in the hand the orders use: that arm is raised' : 'In the other hand: the arm hangs',
  () => { sel.mode = mode; refresh(); },
));
const kindSelect = el('select', { onchange: () => { sel.kind = kindSelect.value as ItemKind; refresh(); } });
// where this kind of thing is drawn, whatever the hand says
const LAYER_NAMES: Record<string, string> = { hand: 'Follows the hand', front: 'Always in front of the body', behind: 'Always behind the body' };
const layerSelect = el('select', {
  title: 'For this kind of thing, whatever the hand says in phase 1: in front of the body, or behind it',
  onchange: () => {
    const v = layerSelect.value;
    setLayer(table, sel.kind, v === 'front' || v === 'behind' ? (v as Layer) : null);
    persist();
    refresh();
  },
}, ...Object.entries(LAYER_NAMES).map(([value, text]) => el('option', { value, textContent: text })));
const viewButtons = VIEWS.map(({ view, name }) => button(name, '', () => { sel.view = view; refresh(); }));
const facingButtons = ARROWS.map((arrow, facing) => button(arrow, `facing ${FACING_NAMES[facing]}`, () => { sel.facing = facing; refresh(); }));

// phase 1: the hand
const spotAcross = numberField(0.5, (v) => editSpot((s) => { s.across = v; }));
const spotUp = numberField(0.5, (v) => editSpot((s) => { s.up = v; }));
const spotBehind = checkField((on) => editSpot((s) => { s.behind = on; }));
const handCountText = el('div', { className: 'cap' });

// phase 2: the grip
const gripX = numberField(0.5, (v) => editGrip((g) => { g.x = v; }));
const gripY = numberField(0.5, (v) => editGrip((g) => { g.y = v; }));
const gripAngle = numberField(5, (v) => editGrip((g) => { g.angle = v; }));
const gripCountText = el('div', { className: 'cap' });

// phase 3: the aim
const aimAngle = numberField(5, (v) => editAim((a) => { a.angle = v; }));
const aimScale = numberField(0.05, (v) => editAim((a) => { a.scale = v; }));
const aimMirror = checkField((on) => editAim((a) => { a.mirror = on; }));
const aimCountText = el('div', { className: 'cap' });

// the body
const bodyX = numberField(1, (v) => { const [, y] = shiftHere(); moveBody(v, y); });
const bodyY = numberField(1, (v) => { const [x] = shiftHere(); moveBody(x, v); });
const bodyCountText = el('div', { className: 'cap' });

const copySpot = (from: Partial<Sel>, mirror: boolean): void => {
  const spot = spotOf(from);
  putSpot(mirror ? mirrorSpot(spot) : { ...spot });
};
const copyAim = (from: Partial<Sel>, mirror: boolean): void => {
  const aim = aimAt(from);
  putAim(mirror ? mirrorAim(aim) : { ...aim });
};
const prevFacing = (): number => (sel.facing + 7) % 8;
const otherView = (): View => (sel.view === 3 ? 0 : 3);

const handActions = [
  button('Reset to the default', 'Take the record away: the code places it (R)', () => putSpot(null)),
  button('← the previous facing', 'Copy the hand of the facing before this one (C)', () => copySpot({ facing: prevFacing() }, false)),
  button('⇋ the mirror facing', 'Copy the hand of the facing the mirror gives, turned about', () => copySpot({ facing: mirrorFacing(sel.facing) }, true)),
  button('↕ standing ↔ kneeling', 'Copy this facing\'s hand from the other row', () => copySpot({ view: otherView() }, false)),
];
const aimActions = [
  button('Reset to the default', 'Take the record away: the way the operative faces (R)', () => putAim(null)),
  button('← the previous facing', 'Copy the aim of the facing before this one (C)', () => copyAim({ facing: prevFacing() }, false)),
  button('⇋ the mirror facing', 'Copy the aim of the facing the mirror gives, turned about', () => copyAim({ facing: mirrorFacing(sel.facing) }, true)),
  button('↕ standing ↔ kneeling', 'Copy this facing\'s aim from the other row', () => copyAim({ view: otherView() }, false)),
];
const gripActions = [
  button('Reset to the default', 'Its middle (R)', () => putGrip(null)),
  button('Centre', 'The middle of the picture', () => { const mid = defaultGrip(atlas, sel.kind); editGrip((g) => { g.x = mid.x; g.y = mid.y; }); }),
];
const bodyActions = [
  button('Centre on the head', 'Put the middle of the head over the middle of the tile, for this one (the pink cross)', centreHere),
  button('Centre every facing', 'The same, for all four rows and eight facings of this body', centreAll),
  button('Same in all four rows', 'Copy this shift to the other rows of the sheet, in this facing', sameInAllRows),
  button('Reset the body', 'Stand where the picture is placed', () => { putShift(variantOf(), sel.view, sel.facing, null); refresh(); }),
];

const saveButton = button('Save to the project', 'Write src/render/poses.ts, which the game reads', () => { void save(); }, 'primary');
const downloadButton = button('Download as a file', 'The table, as JSON', () => {
  const link = el('a', { href: URL.createObjectURL(new Blob([JSON.stringify(clean(table), null, 1)], { type: 'application/json' })), download: 'poses.json' });
  link.click();
});

async function save(): Promise<void> {
  try {
    const reply = await fetch('/__poses', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(clean(table)) });
    if (!reply.ok) throw new Error(await reply.text());
    localStorage.removeItem(DRAFT);
    say(`Saved: ${poseCount(table)} records in src/render/poses.ts. The page reloads with them.`);
  } catch (error) {
    say(`Not saved: ${(error as Error).message}`, true);
  }
}

/** The strips of all eight facings: the right hand, standing and kneeling, and the left, which is the right's in a mirror. */
const strips: { cfgOf: (facing: number) => Cfg; canvases: HTMLCanvasElement[]; derived: boolean; kneel: boolean }[] = [];
const stripBox = el('div');
for (const [hand, derived] of [[0, false], [1, true]] as const) {
  for (const kneel of [false, true]) {
    const canvases = FACING_NAMES.map((_, facing) => el('canvas', {
      onclick: () => {
        sel.facing = derived ? mirrorFacing(facing) : facing;
        sel.view = kneel ? 3 : sel.view === 3 ? 0 : sel.view;
        refresh();
      },
    }));
    strips.push({
      derived, kneel, canvases,
      cfgOf: (facing) => ({ ...sel, facing, view: kneel ? 3 : sel.view === 3 ? 0 : sel.view, hand }),
    });
    stripBox.append(
      el('div', { className: 'cap', textContent: `${hand === 0 ? 'Right hand' : 'Left hand, the right\'s in a mirror'}, ${kneel ? 'kneeling' : 'standing'}` }),
      el('div', { className: 'strip' }, ...canvases),
    );
  }
}
const strip = el('div', { id: 'strips' }, stripBox);

const keys = el('div', { className: 'keys' });
const gridToggle = el('input', { type: 'checkbox', checked: true, onchange: () => { grid = gridToggle.checked; refresh(); } });
const caption = el('div', { className: 'cap', id: 'caption' });
const help = el('p', { className: 'help' });

app.append(
  el('aside', {},
    el('h1', { textContent: 'Pose editor' }),
    el('div', { className: 'row phases' }, ...phaseButtons),
    help,
    section(['hands', 'aim', 'body'], el('h2', { textContent: 'Figure' }), el('div', { className: 'row' }, ...figureButtons)),
    section(['hands', 'aim', 'body'], el('h2', { textContent: 'Body' }), el('div', { className: 'row' }, ...modeButtons), el('div', { className: 'row' }, ...viewButtons)),
    section(['hands', 'aim', 'body'], el('h2', { textContent: 'Facing' }), el('div', { className: 'row facings' }, ...facingButtons)),
    section(['grips', 'aim'], el('h2', { textContent: 'Thing' }), el('div', { className: 'row' }, kindSelect), labelled('layer', layerSelect)),
    section(['hands'],
      el('h2', { textContent: 'Hand' }), labelled('across', spotAcross), labelled('up', spotUp),
      el('label', { title: 'What it holds is drawn before the body, so that the body covers it (B)' }, el('span', { className: 'name' }), spotBehind, 'behind the body'),
      el('div', { className: 'row' }, ...handActions), handCountText),
    section(['grips'],
      el('h2', { textContent: 'Point in the hand' }), labelled('across', gripX), labelled('down', gripY), labelled('muzzle °', gripAngle),
      el('div', { className: 'row' }, ...gripActions), gripCountText),
    section(['aim'],
      el('h2', { textContent: 'Angle' }), labelled('angle °', aimAngle), labelled('scale', aimScale),
      el('label', { title: 'Turn the picture over left to right, so that its lit side stays up (H)' }, el('span', { className: 'name' }), aimMirror, 'turned over'),
      el('div', { className: 'row' }, ...aimActions), aimCountText),
    section(['body'],
      el('h2', { textContent: 'Body on its tile' }), labelled('across', bodyX), labelled('down', bodyY),
      el('div', { className: 'row' }, ...bodyActions), bodyCountText),
    el('h2', { textContent: 'Record' }),
    el('div', { className: 'row' }, saveButton, downloadButton),
    status,
    el('h2', { textContent: 'Keys' }),
    keys,
    el('label', {}, gridToggle, 'pixel grid'),
  ),
  el('main', {}, caption, big, strip),
);

const sectionsOf = [...document.querySelectorAll<HTMLElement>('aside [data-phases]')];

const HELP: Record<Phase, string> = {
  hands: 'Put the cross on the hand that holds the gun, in each facing: drag, or the arrows. Green: what it holds is in front of the body. Blue: behind it. The strips show all eight facings; the left hand\'s are the right\'s in a mirror.',
  grips: 'Pick a thing and put the red cross on the one point of its picture that sits in the hand: the grip of a gun, the handle of a case. The yellow line is the way it points in its picture: set it along the barrel.',
  aim: 'Everything is now put together: the hand from phase 1, the grip from phase 2. Set the angle the gun points at, for each facing: drag the gun round the hand, or Q and E. It is the same for every thing: step through them with N.',
  body: 'Move each body on its tile so that it stands in the middle of it (the pink cross).',
};
const KEYS: Record<Phase, string> = {
  hands: '<kbd>←↑↓→</kbd> move (<kbd>⇧</kbd> by 4) · <kbd>B</kbd> behind · <kbd>R</kbd> reset · <kbd>C</kbd> copy previous<br><kbd>[</kbd> <kbd>]</kbd> facing · <kbd>,</kbd> <kbd>.</kbd> body · <kbd>M</kbd> raised / hanging · <kbd>F</kbd> figure · <kbd>1</kbd>–<kbd>4</kbd> phase · drag to move',
  grips: '<kbd>←↑↓→</kbd> move (<kbd>⇧</kbd> by 2) · <kbd>Q</kbd> <kbd>E</kbd> muzzle angle 5° (<kbd>⇧</kbd> 1°) · <kbd>R</kbd> reset<br><kbd>N</kbd> next thing (<kbd>⇧</kbd> previous) · <kbd>1</kbd>–<kbd>4</kbd> phase · click to place the point',
  aim: '<kbd>Q</kbd> <kbd>E</kbd> angle 5° (<kbd>⇧</kbd> 1°) · <kbd>H</kbd> turned over · <kbd>+</kbd> <kbd>−</kbd> scale · <kbd>R</kbd> reset · <kbd>C</kbd> copy previous<br><kbd>[</kbd> <kbd>]</kbd> facing · <kbd>,</kbd> <kbd>.</kbd> body · <kbd>M</kbd> raised / hanging · <kbd>F</kbd> figure · <kbd>N</kbd> next thing · <kbd>1</kbd>–<kbd>4</kbd> phase · drag round the hand',
  body: '<kbd>←↑↓→</kbd> move (<kbd>⇧</kbd> by 4) · <kbd>R</kbd> reset · <kbd>[</kbd> <kbd>]</kbd> facing · <kbd>,</kbd> <kbd>.</kbd> body · <kbd>M</kbd> raised / hanging · <kbd>F</kbd> figure · <kbd>1</kbd>–<kbd>4</kbd> phase · drag to move',
};

/** What to draw in the strips, by phase. */
const STRIP_OPTIONS: Record<Phase, Options> = {
  hands: { held: false, cross: true, arrow: false, guides: false },
  grips: { held: true, cross: false, arrow: false, guides: false },
  aim: { held: true, cross: false, arrow: false, guides: false },
  body: { held: false, cross: false, arrow: false, guides: false },
};

/** Draws the picture of a thing alone, large, with the point in the hand and the way it points. */
function paintGrip(): void {
  const picture = atlas.lying(sel.kind);
  const res = picture.res ?? 1;
  const s = withoutShadow(picture.lit);
  // (in the game's pixels, which a finer picture's own are fewer of)
  const wide = s.width / res;
  const high = s.height / res;
  const zoom = GRIP_ZOOM;
  big.width = GRIP_BOX * zoom;
  big.height = GRIP_BOX * zoom;
  const ctx = big.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.setTransform(zoom, 0, 0, zoom, 0, 0);
  // lighter than the other pictures' ground: the things are dark
  ctx.fillStyle = '#5b7466';
  ctx.fillRect(0, 0, GRIP_BOX, GRIP_BOX);
  const ox = Math.floor((GRIP_BOX - wide) / 2);
  const oy = Math.floor((GRIP_BOX - high) / 2);
  geometry = { hx: 0, hy: 0, ox, oy, res };
  ctx.drawImage(s, ox, oy, wide, high);
  if (grid) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i <= GRIP_BOX; i++) { ctx.moveTo(i * zoom + 0.5, 0); ctx.lineTo(i * zoom + 0.5, big.height); ctx.moveTo(0, i * zoom + 0.5); ctx.lineTo(big.width, i * zoom + 0.5); }
    ctx.stroke();
    ctx.setTransform(zoom, 0, 0, zoom, 0, 0);
  }
  const g = gripNow();
  // where the point lies on the picture shown
  const gx = ox + onPicture(g.x, res);
  const gy = oy + onPicture(g.y, res);
  if (isLong(sel.kind)) {
    // the way it points in the picture: a line from the grip along the angle
    ctx.strokeStyle = '#ffd24a';
    ctx.lineWidth = 0.15;
    const a = (g.angle * Math.PI) / 180;
    ctx.beginPath();
    ctx.moveTo(gx, gy);
    ctx.lineTo(gx + Math.cos(a) * 14, gy + Math.sin(a) * 14);
    ctx.stroke();
  }
  // the point in the hand
  ctx.strokeStyle = '#ff4d4d';
  ctx.lineWidth = 0.2;
  ctx.beginPath();
  ctx.moveTo(gx - 1.2, gy);
  ctx.lineTo(gx + 1.2, gy);
  ctx.moveTo(gx, gy - 1.2);
  ctx.lineTo(gx, gy + 1.2);
  ctx.stroke();
}

/** Brings the whole page up to date with the selection and the record. */
function refresh(): void {
  localStorage.setItem(SELECTED, JSON.stringify(sel));
  const phase = sel.phase;
  phaseButtons.forEach((b, i) => b.classList.toggle('on', PHASES[i]!.phase === phase));
  for (const node of sectionsOf) node.style.display = node.dataset.phases!.split(' ').includes(phase) ? '' : 'none';
  help.textContent = HELP[phase];
  keys.innerHTML = KEYS[phase];
  modeButtons.forEach((b, i) => b.classList.toggle('on', (['ready', 'hang'] as const)[i] === sel.mode));
  figureButtons.forEach((b, i) => b.classList.toggle('on', FIGURES[i]!.figure === sel.figure));
  viewButtons.forEach((b, i) => b.classList.toggle('on', VIEWS[i]!.view === sel.view));
  facingButtons.forEach((b, i) => {
    b.classList.toggle('on', i === sel.facing);
    b.classList.toggle('set', phase === 'aim' ? isSetAim({ facing: i }) : phase === 'body' ? shiftOf(ownRecords(), variantOf(i), sel.view, i) !== null : isSetHand({ facing: i }));
  });
  kindSelect.replaceChildren(...KINDS.map((kind) => el('option', {
    value: kind, selected: kind === sel.kind,
    textContent: `${kind}${gripPointOf(table, kind) ? '  ✓' : ''}${layerOf(table, kind) ? `  (${layerOf(table, kind)})` : ''}`,
  })));
  layerSelect.value = layerOf(table, sel.kind) ?? 'hand';

  const figureName = FIGURES.find((f) => f.figure === sel.figure)!.name;
  // what is drawn where the figure picked has no record of its own: the code's, or for the investigator the operative's
  const inherited = sel.figure === 'operative' ? 'the code\'s own' : 'the operative\'s, or the code\'s';
  const spot = spotOf();
  spotAcross.value = String(spot.across);
  spotUp.value = String(spot.up);
  spotBehind.checked = spot.behind;
  handCountText.textContent = `${figureName}: ${handCount(ownRecords(), 'ready')}/16 raised and ${handCount(ownRecords(), 'hang')}/16 hanging placed${isSetHand() ? '' : ` (this one: ${inherited})`}`;
  const g = gripNow();
  gripX.value = String(g.x);
  gripY.value = String(g.y);
  gripAngle.value = String(g.angle);
  gripCountText.textContent = `${gripPointCount(table)}/${KINDS.length} things placed${gripPointOf(table, sel.kind) ? '' : ' (this one: its middle)'}`;
  const aim = aimAt();
  aimAngle.value = String(aim.angle);
  aimScale.value = String(aim.scale);
  aimMirror.checked = aim.mirror;
  aimCountText.textContent = `${figureName}: ${aimCount(ownRecords(), 'ready')}/16 raised and ${aimCount(ownRecords(), 'hang')}/16 hanging aimed${isSetAim() ? '' : ` (this one: ${sel.figure === 'operative' ? 'the way the operative faces' : 'the operative\'s'})`}`;
  const [shiftX, shiftY] = shiftHere();
  bodyX.value = String(shiftX);
  bodyY.value = String(shiftY);
  const bodyName = variantOf() === 'ready' ? 'the body with the arm raised' : 'the bare body';
  bodyCountText.textContent = `${figureName}, ${bodyName}: ${shiftCount(ownRecords(), variantOf())}/32 placed`;

  const where = `${sel.figure}, ${sel.mode === 'ready' ? 'raised arm' : 'hanging arm'}, facing ${FACING_NAMES[sel.facing]}, ${VIEWS[sel.view]!.name.toLowerCase()}`;
  const hangs = sel.mode === 'ready' && realMode(sel.mode, sel.facing) === 'hang';
  const note = hangs ? ' — <span class="tag">the art raises the other arm here, so this is the hanging arm\'s record</span>' : '';
  caption.innerHTML = phase === 'hands' ? `<span class="tag">hand</span>: ${where}${note} — ${isSetHand() ? 'placed' : `<span class="tag">${inherited}, till you place it</span>`}`
    : phase === 'grips' ? `<span class="tag">${sel.kind}</span>: the point of its picture that is in the hand — ${gripPointOf(table, sel.kind) ? 'placed' : '<span class="tag">its middle, till you place it</span>'}`
    : phase === 'aim' ? `<span class="tag">aim</span> of <span class="tag">${sel.kind}</span>: ${where}${note} — ${isSetAim() ? 'set' : '<span class="tag">the way the operative faces, till you set it</span>'}${isLong(sel.kind) ? '' : ' (this thing is held upright: it has no angle)'}`
    : `<span class="tag">body</span>: ${bodyName}, ${where} — the pink cross is the middle of the tile`;

  if (phase === 'grips') paintGrip();
  else geometry = { ...geometry, ...paint(big, BIG_ZOOM, rightCfg(), { held: phase === 'aim', cross: phase !== 'body', arrow: phase === 'aim', guides: grid || phase === 'body' }) };
  strip.style.display = phase === 'grips' ? 'none' : '';
  for (const s of strips) {
    s.canvases.forEach((canvas, facing) => {
      const cfg = s.cfgOf(facing);
      paint(canvas, 2, cfg, STRIP_OPTIONS[phase]);
      const right = s.derived ? mirrorFacing(facing) : facing;
      const over = { facing: right, view: cfg.view };
      const set = phase === 'aim' ? isSetAim(over) : phase === 'body' ? shiftOf(table, variantOf(right), cfg.view, right) !== null : isSetHand(over);
      canvas.classList.toggle('sel', right === sel.facing && groupOfView(cfg.view) === groupOfView(sel.view) && s.kneel === (sel.view === 3));
      canvas.classList.toggle('unset', !set);
      canvas.classList.toggle('derived', s.derived);
      canvas.title = `${FACING_NAMES[facing]}${s.derived ? ' (mirror of ' + FACING_NAMES[right] + ')' : ''}`;
    });
  }
}

/* ---------- moving things about ---------- */

let drag: { x: number; y: number; a: number; b: number } | null = null;
/** The pointer, in game pixels of the picture shown (the canvas may be shown at another size than it is drawn). */
function pointer(event: PointerEvent): [number, number] {
  const box = big.getBoundingClientRect();
  const k = big.width / box.width;
  const zoom = sel.phase === 'grips' ? GRIP_ZOOM : BIG_ZOOM;
  return [((event.clientX - box.left) * k) / zoom, ((event.clientY - box.top) * k) / zoom];
}

/** The gun is turned about the hand to point at the pointer. */
function aimToPointer(px: number, py: number, fine: boolean): void {
  const a = (Math.atan2(py - geometry.hy, px - geometry.hx) * 180) / Math.PI;
  const angle = fine ? a : Math.round(a / 5) * 5;
  if (angle !== aimAt().angle) editAim((aim) => { aim.angle = angle; });
}

big.addEventListener('pointerdown', (event) => {
  const [px, py] = pointer(event);
  if (sel.phase === 'grips') {
    editGrip((g) => { g.x = px - geometry.ox + 1 - 1 / geometry.res; g.y = py - geometry.oy + 1 - 1 / geometry.res; });
    drag = { x: px, y: py, a: 0, b: 0 };
  } else if (sel.phase === 'aim') {
    drag = { x: px, y: py, a: 0, b: 0 };
    aimToPointer(px, py, event.shiftKey);
  } else {
    const [a, b] = sel.phase === 'hands' ? [spotOf().across, spotOf().up] : shiftHere();
    drag = { x: px, y: py, a, b };
  }
  big.setPointerCapture(event.pointerId);
  big.classList.add('drag');
});

big.addEventListener('pointermove', (event) => {
  if (!drag) return;
  const [px, py] = pointer(event);
  if (sel.phase === 'grips') {
    editGrip((g) => { g.x = px - geometry.ox + 1 - 1 / geometry.res; g.y = py - geometry.oy + 1 - 1 / geometry.res; });
  } else if (sel.phase === 'aim') {
    aimToPointer(px, py, event.shiftKey);
  } else if (sel.phase === 'hands') {
    // across grows to the right, up grows upward: the other way from the pointer
    const across = drag.a + Math.round(px - drag.x);
    const up = drag.b - Math.round(py - drag.y);
    const now = spotOf();
    if (across !== now.across || up !== now.up) editSpot((s) => { s.across = across; s.up = up; });
  } else {
    const dx = drag.a + Math.round(px - drag.x);
    const dy = drag.b + Math.round(py - drag.y);
    const [nx, ny] = shiftHere();
    if (dx !== nx || dy !== ny) moveBody(dx, dy);
  }
});
const drop = (): void => { drag = null; big.classList.remove('drag'); };
big.addEventListener('pointerup', drop);
big.addEventListener('pointercancel', drop);
big.addEventListener('wheel', (event) => {
  event.preventDefault();
  const turn = (event.deltaY < 0 ? -1 : 1) * (event.shiftKey ? 1 : 5);
  if (sel.phase === 'aim') editAim((a) => { a.angle += turn; });
  else if (sel.phase === 'grips') editGrip((g) => { g.angle += turn; });
}, { passive: false });

document.addEventListener('keydown', (event) => {
  const focus = event.target as HTMLElement;
  if (focus.tagName === 'INPUT' && (focus as HTMLInputElement).type === 'number') return;
  if (event.metaKey || event.ctrlKey) return;
  const key = event.key.toLowerCase();
  const phase = sel.phase;
  const step = event.shiftKey ? (phase === 'grips' ? 2 : 4) : phase === 'grips' ? 0.5 : 1;
  const turn = event.shiftKey ? 1 : 5;
  const move = (across: number, down: number): boolean => {
    if (phase === 'hands') editSpot((s) => { s.across += across; s.up -= down; });
    else if (phase === 'grips') editGrip((g) => { g.x += across; g.y += down; });
    else if (phase === 'body') { const [x, y] = shiftHere(); moveBody(x + across, y + down); }
    else return false;
    return true;
  };
  const handled = ((): boolean => {
    switch (key) {
      case 'arrowleft': return move(-step, 0);
      case 'arrowright': return move(step, 0);
      case 'arrowup': return move(0, -step);
      case 'arrowdown': return move(0, step);
      case 'q': if (phase === 'aim') editAim((a) => { a.angle -= turn; }); else if (phase === 'grips') editGrip((g) => { g.angle -= turn; }); else return false; return true;
      case 'e': if (phase === 'aim') editAim((a) => { a.angle += turn; }); else if (phase === 'grips') editGrip((g) => { g.angle += turn; }); else return false; return true;
      case '+': case '=': if (phase !== 'aim') return false; editAim((a) => { a.scale += 0.25; }); return true;
      case '-': case '_': if (phase !== 'aim') return false; editAim((a) => { a.scale -= 0.25; }); return true;
      case 'h': if (phase !== 'aim') return false; editAim((a) => { a.mirror = !a.mirror; }); return true;
      case 'b': if (phase !== 'hands') return false; editSpot((s) => { s.behind = !s.behind; }); return true;
      case 'r':
        if (phase === 'hands') putSpot(null); else if (phase === 'aim') putAim(null); else if (phase === 'grips') putGrip(null);
        else { putShift(variantOf(), sel.view, sel.facing, null); refresh(); }
        return true;
      case 'c': if (phase === 'hands') copySpot({ facing: prevFacing() }, false); else if (phase === 'aim') copyAim({ facing: prevFacing() }, false); else return false; return true;
      case '[': sel.facing = prevFacing(); refresh(); return true;
      case ']': sel.facing = (sel.facing + 1) % 8; refresh(); return true;
      case ',': sel.view = ((sel.view + 3) % 4) as View; refresh(); return true;
      case '.': sel.view = ((sel.view + 1) % 4) as View; refresh(); return true;
      case 'm': sel.mode = sel.mode === 'ready' ? 'hang' : 'ready'; refresh(); return true;
      case 'f': sel.figure = sel.figure === 'operative' ? 'investigator' : 'operative'; refresh(); return true;
      case 'n': {
        const at = KINDS.indexOf(sel.kind);
        sel.kind = KINDS[(at + (event.shiftKey ? KINDS.length - 1 : 1)) % KINDS.length]!;
        refresh();
        return true;
      }
      case '1': case '2': case '3': case '4': sel.phase = PHASES[Number(key) - 1]!.phase; refresh(); return true;
      default: return false;
    }
  })();
  if (handled) event.preventDefault();
});

refresh();
if (restored) say('A draft that was not saved is back. Save to the project to keep it.');
