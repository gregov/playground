/* Renders one example of every asset Area 1207 draws or synthesises in code, into data URLs on window.out.
 * Bundled by render.mjs against the game's own src/, so what comes out is what the game makes. */

import { buildAtlas } from '../../src/render/sprites.ts';
import { loadArt } from '../../src/render/art.ts';
import { CIVILIAN_TYPES } from '../../src/render/civilians.ts';
import type { Sprite } from '../../src/render/pix.ts';
import { F, O, W } from '../../src/engine/tiles.ts';
import { ALL_KINDS, makeItem } from '../../src/engine/items.ts';
import { bodyOf, bodyShift, drawHeld } from '../../src/render/held.ts';
import type { ItemKind } from '../../src/state/types.ts';
import { BaseView } from '../../src/render/baseView.ts';
import { Globe } from '../../src/render/globe.ts';
import { newCampaign } from '../../src/engine/campaign.ts';
import { type Place, Sfx } from '../../src/audio/sfx.ts';
import type { Cue, GroundMood, MapMood } from '../../src/audio/music.ts';
import { type Bed, runBed } from '../../src/audio/places.ts';
import { drawIcon } from '../../src/icon.ts';
// exported only for this script, by the plugin in render.mjs
// @ts-expect-error
import { drawLogo } from '../../src/ui/shell.ts';

const out: Record<string, string> = {};
const SCALE = 4;

const kebab = (name: string): string => name.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase();

/** A canvas blown up by a whole number, pixels kept square. */
function scaled(src: HTMLCanvasElement, k: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = src.width * k;
  c.height = src.height * k;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

/** How many of a canvas's pixels go to one of the game's, where it is not one: a strip of sprites drawn finer than the game's
 *  pixels is made as fine as the finest of them. */
const fineness = new WeakMap<HTMLCanvasElement, number>();

/** Several sprites in a row, each placed by its own origin so that variants line up as they would on the map. A sprite drawn
 *  finer than the game's pixels (an operative's) is as fine as it is, the others made as fine as it. */
function strip(sprites: Sprite[], gap = 6): HTMLCanvasElement {
  const R = Math.max(...sprites.map((s) => s.res ?? 1));
  // in the game's pixels, which a finer sprite's own are fewer of
  const wide = (s: Sprite): number => s.lit.width / (s.res ?? 1);
  const high = (s: Sprite): number => s.lit.height / (s.res ?? 1);
  const x0 = Math.min(...sprites.map((s) => s.ox));
  const x1 = Math.max(...sprites.map((s) => s.ox + wide(s)));
  const y0 = Math.min(...sprites.map((s) => s.oy));
  const y1 = Math.max(...sprites.map((s) => s.oy + high(s)));
  const slot = x1 - x0;
  const c = document.createElement('canvas');
  c.width = Math.ceil((sprites.length * slot + (sprites.length - 1) * gap) * R);
  c.height = Math.ceil((y1 - y0) * R);
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  sprites.forEach((s, n) => ctx.drawImage(s.lit, (n * (slot + gap) + s.ox - x0) * R, (s.oy - y0) * R, wide(s) * R, high(s) * R));
  fineness.set(c, R);
  return c;
}

const put = (path: string, canvas: HTMLCanvasElement, k = SCALE): void => {
  // a canvas finer than the game's pixels is blown up less, to come out the same size as the rest
  const by = k / (fineness.get(canvas) ?? 1);
  out[path] = (by === 1 ? canvas : scaled(canvas, by)).toDataURL('image/png');
};

// ---- the battlescape atlas ----
// as the game shows them: the imported art where there is some, the code's drawing elsewhere
// what the game shows is the imported art: without it, what is drawn here would not be what the game shows
if (!(await loadArt())) throw new Error('the art (src/art/atlas.png) did not load: run npm run art');
const atlas = buildAtlas();
for (const [name, id] of Object.entries(F)) {
  const variants = atlas.floors[id];
  if (variants?.length) put(`floors/${kebab(name)}.png`, strip(variants));
}
for (const [name, id] of Object.entries(W)) {
  const wall = atlas.walls[id];
  if (wall) put(`walls/${kebab(name)}.png`, strip([wall.N, wall.W], 12));
}
for (const [name, id] of Object.entries(O)) {
  const variants = atlas.objects[id];
  if (variants?.length) put(`objects/${kebab(name)}.png`, strip(variants));
}

const FACINGS = [0, 1, 2, 3, 4, 5, 6, 7] as const;
put('units/operative.png', strip(FACINGS.map((d) => atlas.unit(0, d, false, 0))));
put('units/operative-kneeling.png', strip(FACINGS.map((d) => atlas.unit(0, d, true, 0))));
put('units/operative-walking.png', strip([0, 1, 2].map((f) => atlas.unit(0, 3, false, f))));
{
  // an operative with something in each hand (right, then left), in every facing: a row to a loadout
  const loads: [ItemKind | null, ItemKind | null, boolean][] = [
    ['carbine', 'medkit', false], ['sidearm', 'grenade', false], ['heavyGun', null, false], ['launcher', 'baton', false],
    ['beamer', 'sensor', false], [null, 'medkit', false], ['carbine', 'medkit', true], ['medkit', 'carbine', false],
  ];
  const [cw, ch, fx, fy] = [44, 60, 22, 48];
  // drawn as fine as the operatives are
  const R = 2;
  const sheet = document.createElement('canvas');
  sheet.width = cw * 8 * R;
  sheet.height = ch * loads.length * R;
  const sctx = sheet.getContext('2d')!;
  sctx.imageSmoothingEnabled = false;
  sctx.scale(R, R);
  fineness.set(sheet, R);
  loads.forEach(([right, left, kneeling], row) => {
    const hands = [right, left].map((kind) => (kind ? makeItem({ nextItem: 1 }, kind) : null));
    FACINGS.forEach((facing) => {
      // the right hand's item is the one the orders use, except in the last row, where it is the left's
      const unit = { facing, kneeling, hand: (row === loads.length - 1 ? 1 : 0) as 0 | 1, hands };
      const body = bodyOf(atlas, unit, 0, 0);
      const [sx, sy] = bodyShift(body, facing);
      const [x, y] = [facing * cw + fx + body.sprite.ox + sx, row * ch + fy + body.sprite.oy + sy];
      drawHeld(sctx, atlas, unit, body, x, y, 'behind');
      sctx.drawImage(body.sprite.lit, x, y, body.sprite.lit.width / (body.sprite.res ?? 1), body.sprite.lit.height / (body.sprite.res ?? 1));
      drawHeld(sctx, atlas, unit, body, x, y, 'front');
    });
  });
  put('units/operative-armed.png', sheet);
}
put('units/operative-colours.png', strip([0, 1, 2, 3, 4, 5].map((c) => atlas.unit(c, 3, false, 0))));
for (const kind of ['skitter', 'warder', 'drifter'] as const) {
  put(`units/${kind}.png`, strip(FACINGS.map((d) => atlas.hostile(kind, d, 0))));
}
// every kind of townsperson, then eight of them as the game picks (by variant)
for (const type of CIVILIAN_TYPES) put(`units/civilian-${type}.png`, strip(FACINGS.map((d) => atlas.civilian(0, d, 0, type))));
put('units/civilian-variants.png', strip([0, 1, 2, 3, 4, 5, 6, 7].map((v) => atlas.civilian(v * 5, 3, 0))));
put('units/platform-cannon.png', strip(FACINGS.map((d) => atlas.platform('cannon', d, 0))));
put('units/platform-rockets.png', strip(FACINGS.map((d) => atlas.platform('rockets', d, 0))));
for (const [kind, poses] of Object.entries(atlas.corpses)) put(`corpses/${kind}.png`, strip(poses));
for (const kind of ALL_KINDS) if (kind !== 'body') put(`items/${kebab(kind)}.png`, strip([atlas.lying(kind)]));
put('items/pile.png', strip([atlas.items.pile]));

put('effects/flames.png', strip(atlas.flames));
put('effects/smoke.png', strip(atlas.smoke));
put('effects/glow.png', atlas.glow);

// the markers at the game's own size; in the game they are drawn as fine as the screen
const marks = atlas.overlays(1);
put('overlays/cursor.png', strip(marks.cursor));
put('overlays/cursor-no.png', strip([marks.cursorNo]));
put('overlays/target.png', strip(marks.target));
put('overlays/reach.png', strip([marks.reach]));
put('overlays/reach-edge.png', strip(marks.reachEdge));
put('overlays/ledge.png', strip(atlas.ledge));
put('overlays/path.png', strip([marks.pathYes, marks.pathNo]));
put('overlays/goal.png', strip([marks.goalYes, marks.goalNo]));
put('overlays/ring.png', strip(marks.ring));
put('overlays/facing.png', strip(marks.facing));
put('overlays/arrow.png', strip([marks.arrow]));
put('overlays/blip.png', strip(marks.blip));

// ---- the base ----
const campaign = newCampaign(1207);
const world = campaign.world!;
const baseCanvas = document.createElement('canvas');
const view = new BaseView(baseCanvas) as unknown as {
  rooms: Record<string, { lit: HTMLCanvasElement }>;
  aircraft: Record<string, { lit: HTMLCanvasElement }>;
  ground: HTMLCanvasElement;
  draw: BaseView['draw'];
};
for (const [kind, room] of Object.entries(view.rooms)) put(`base/rooms/${kebab(kind)}.png`, room.lit);
for (const [kind, craft] of Object.entries(view.aircraft)) put(`base/aircraft/${kind}.png`, craft.lit);
put('base/ground.png', view.ground);
view.draw({ world, time: 0, hover: null, picked: null, placing: null, busy: { lab: true, workshop: true } });
put('base/plan.png', baseCanvas);

// ---- the globe ----
const globeCanvas = document.createElement('canvas');
globeCanvas.width = globeCanvas.height = 720;
new Globe(globeCanvas).draw({ world, time: 0, selected: null });
put('globe/globe.png', globeCanvas, 1);

// ---- the title and the page icon ----
const logo = document.createElement('canvas');
drawLogo(logo, 'AREA 1207');
put('ui/logo.png', logo, 1);
drawIcon();
const icon = new Image();
icon.src = document.querySelector<HTMLLinkElement>('#icon')!.href;
await icon.decode();
const iconCanvas = document.createElement('canvas');
iconCanvas.width = iconCanvas.height = 32;
iconCanvas.getContext('2d')!.drawImage(icon, 0, 0);
put('ui/favicon.png', iconCanvas);

// ---- the sound effects, rendered offline ----
// An effect is rendered in 2.5 seconds at 44.1 kHz; a place, in 5 seconds at 22.05 kHz, to keep its file small.
let RATE = 44100;
let LENGTH = 2.5;
(globalThis as { AudioContext: unknown }).AudioContext = class extends OfflineAudioContext {
  constructor() {
    super(1, RATE * LENGTH, RATE);
  }
  override resume(): Promise<void> {
    return Promise.resolve(); // an offline context starts when it is rendered
  }
};

function wav(samples: Float32Array): string {
  // trim the silence at the end, keeping a short tail
  let end = samples.length;
  while (end > 0 && Math.abs(samples[end - 1]!) < 1e-4) end--;
  end = Math.min(samples.length, end + Math.round(RATE * 0.05));
  const bytes = new DataView(new ArrayBuffer(44 + end * 2));
  const text = (at: number, s: string): void => [...s].forEach((ch, i) => bytes.setUint8(at + i, ch.charCodeAt(0)));
  text(0, 'RIFF');
  bytes.setUint32(4, 36 + end * 2, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  bytes.setUint32(16, 16, true);
  bytes.setUint16(20, 1, true);
  bytes.setUint16(22, 1, true);
  bytes.setUint32(24, RATE, true);
  bytes.setUint32(28, RATE * 2, true);
  bytes.setUint16(32, 2, true);
  bytes.setUint16(34, 16, true);
  text(36, 'data');
  bytes.setUint32(40, end * 2, true);
  for (let i = 0; i < end; i++) bytes.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i]!)) * 0x7fff, true);
  let binary = '';
  const u8 = new Uint8Array(bytes.buffer);
  for (let i = 0; i < u8.length; i += 0x8000) binary += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return `data:audio/wav;base64,${btoa(binary)}`;
}

const SOUNDS: [string, (s: Sfx) => void][] = [
  ['click', (s) => s.click()],
  ['select', (s) => s.select()],
  ['deny', (s) => s.deny()],
  ['step-soft', (s) => s.step('soft')],
  ['step-wood', (s) => s.step('wood')],
  ['step-hard', (s) => s.step('hard')],
  ['step-metal', (s) => s.step('metal')],
  ['step-in-the-air', (s) => s.hover()],
  ['turn', (s) => s.turn()],
  ['kneel-down', (s) => s.kneel(true)],
  ['kneel-up', (s) => s.kneel(false)],
  ['door-open', (s) => s.door(true, false)],
  ['door-close', (s) => s.door(false, false)],
  ['hatch-open', (s) => s.door(true, true)],
  ['hatch-close', (s) => s.door(false, true)],
  ['reload', (s) => s.reload()],
  ['ping', (s) => s.ping()],
  ['shot-sidearm', (s) => s.shot('sidearm')],
  ['shot-carbine', (s) => s.shot('carbine')],
  ['shot-heavy-gun', (s) => s.shot('heavyGun')],
  ['shot-launcher', (s) => s.shot('launcher')],
  ['shot-needler', (s) => s.shot('needler')],
  ['shot-beamer', (s) => s.shot('beamer')],
  ['shot-lance', (s) => s.shot('lance')],
  ['toss', (s) => s.toss()],
  ['blast', (s) => s.blast()],
  ['impact-body', (s) => s.impact('body')],
  ['impact-hard', (s) => s.impact('hard')],
  ['impact-smash', (s) => s.impact('smash')],
  ['death-operative', (s) => s.death(true)],
  ['death-hostile', (s) => s.death(false)],
  ['skitter-seen', (s) => s.voice('skitter', 'seen')],
  ['skitter-dies', (s) => s.voice('skitter', 'dies')],
  ['skitter-out', (s) => s.voice('skitter', 'out')],
  ['skitter-wakes', (s) => s.voice('skitter', 'wakes')],
  ['warder-seen', (s) => s.voice('warder', 'seen')],
  ['warder-dies', (s) => s.voice('warder', 'dies')],
  ['warder-out', (s) => s.voice('warder', 'out')],
  ['warder-wakes', (s) => s.voice('warder', 'wakes')],
  ['drifter-seen', (s) => s.voice('drifter', 'seen')],
  ['drifter-dies', (s) => s.voice('drifter', 'dies')],
  ['drifter-out', (s) => s.voice('drifter', 'out')],
  ['drifter-wakes', (s) => s.voice('drifter', 'wakes')],
  ['drifter-moves', (s) => s.drift()],
  ['power-source', (s) => s.humming(1)],
  ['alert', (s) => s.alert()],
  ['alert-urgent', (s) => s.urgent()],
  ['alarm', (s) => s.alarm()],
  ['panic', (s) => s.panic()],
  ['psi-works', (s) => s.psi(true)],
  ['psi-pushed-back', (s) => s.psi(false)],
  ['scan-nothing', (s) => s.scan(0)],
  ['scan-five', (s) => s.scan(5)],
  ['smoke', (s) => s.smoke()],
  ['ignite', (s) => s.ignite()],
  ['fire', (s) => {
    // a fire of six cells or more, as it builds: the roar, and crackles at the rate the game draws them
    s.burning(6, 0);
    const crackle = (s as unknown as { crackle(delay: number): void }).crackle.bind(s);
    for (let t = 0.05; t < 2.4; t += 0.02 + Math.random() * 0.1) crackle(t);
  }],
  ['hostile-turn', (s) => s.hostileTurn()],
  ['outcome-won', (s) => s.outcome(true)],
  ['outcome-lost', (s) => s.outcome(false)],
  ['objective', (s) => s.objective()],
  ['end-turn', (s) => s.endTurn()],
];

for (const [name, play] of SOUNDS) {
  const sfx = new Sfx();
  sfx.unlock();
  const inner = sfx as unknown as { ctx: OfflineAudioContext };
  play(sfx);
  out[`sounds/${name}.wav`] = wav((await inner.ctx.startRendering()).getChannelData(0));
}

// ---- the places, each as it sounds once it has faded in ----
const PLACES: [string, Place][] = [
  ['map', { kind: 'map' }],
  ['base', { kind: 'base', busy: false }],
  ['base-workshop-busy', { kind: 'base', busy: true }],
  ['outpost', { kind: 'outpost' }],
  ['farmland-day', { kind: 'ground', terrain: 'farmland', night: false, terror: false }],
  ['farmland-night', { kind: 'ground', terrain: 'farmland', night: true, terror: false }],
  ['forest-day', { kind: 'ground', terrain: 'forest', night: false, terror: false }],
  ['forest-night', { kind: 'ground', terrain: 'forest', night: true, terror: false }],
  ['jungle-day', { kind: 'ground', terrain: 'jungle', night: false, terror: false }],
  ['jungle-night', { kind: 'ground', terrain: 'jungle', night: true, terror: false }],
  ['desert-day', { kind: 'ground', terrain: 'desert', night: false, terror: false }],
  ['desert-night', { kind: 'ground', terrain: 'desert', night: true, terror: false }],
  ['snow', { kind: 'ground', terrain: 'snow', night: false, terror: false }],
  ['mountains', { kind: 'ground', terrain: 'mountains', night: false, terror: false }],
  ['town-day', { kind: 'ground', terrain: 'town', night: false, terror: false }],
  ['town-night', { kind: 'ground', terrain: 'town', night: true, terror: false }],
  ['town-terror', { kind: 'ground', terrain: 'town', night: false, terror: true }],
];
RATE = 22050;
LENGTH = 5;
for (const [name, place] of PLACES) {
  const sfx = new Sfx();
  sfx.unlock();
  sfx.place(place);
  const inner = sfx as unknown as { ctx: OfflineAudioContext; bed: Bed };
  inner.bed.out.gain.cancelScheduledValues(0);
  inner.bed.out.gain.value = 1;
  for (const call of inner.bed.calls) call.wait = Math.random() * 2; // each kind of call heard early, within the five seconds
  // what the place says now and then, as the game's frames would have it said, over the whole length
  for (let t = 0; t < LENGTH; t += 1 / 60) runBed(inner.bed, 1 / 60, t);
  out[`sounds/places/${name}.wav`] = wav((await inner.ctx.startRendering()).getChannelData(0));
}

// ---- the music: each piece from its start, and the one-off pieces ----
const calm: MapMood = { contact: false, stage: 0, fast: false, learnt: 0, sweeps: 0 };
const day: GroundMood = { where: 'open', aboard: false, night: false, contact: false, theirTurn: false };
const PIECES: [string, Cue | ((s: Sfx) => void)][] = [
  ['title', { piece: 'title' }],
  ['map', { piece: 'map', mood: calm }],
  ['map-contact-fifth-month-much-learnt', { piece: 'map', mood: { ...calm, contact: true, stage: 2, learnt: 1 } }],
  ['interception-standing-off', { piece: 'interception', closeness: 0.2, stance: 'standoff' }],
  ['interception-standard', { piece: 'interception', closeness: 0.5, stance: 'standard' }],
  ['interception-aggressive-close', { piece: 'interception', closeness: 0.95, stance: 'aggressive' }],
  ['base', { piece: 'base', psi: false }],
  ['base-psi-lab', { piece: 'base', psi: true }],
  ['ground', { piece: 'ground', mood: day }],
  ['ground-one-of-them-in-view', { piece: 'ground', mood: { ...day, contact: true } }],
  ['ground-their-turn', { piece: 'ground', mood: { ...day, theirTurn: true } }],
  ['ground-night', { piece: 'ground', mood: { ...day, night: true } }],
  ['ground-aboard-their-craft', { piece: 'ground', mood: { ...day, aboard: true } }],
  ['ground-terror', { piece: 'ground', mood: { ...day, where: 'terror' } }],
  ['ground-outpost', { piece: 'ground', mood: { ...day, where: 'outpost' } }],
  ['ground-base-under-attack', { piece: 'ground', mood: { ...day, where: 'defence' } }],
  ['month-good', (s) => s.music.report(true)],
  ['month-poor', (s) => s.music.report(false)],
  ['campaign-won', (s) => s.music.ending(true)],
  ['campaign-lost', (s) => s.music.ending(false)],
];
LENGTH = 10;
for (const [name, piece] of PIECES) {
  const sfx = new Sfx();
  sfx.unlock();
  if (typeof piece === 'function') piece(sfx);
  else {
    sfx.music.want(piece);
    sfx.music.rehearse(LENGTH);
  }
  const inner = sfx as unknown as { ctx: OfflineAudioContext };
  out[`sounds/music/${name}.wav`] = wav((await inner.ctx.startRendering()).getChannelData(0));
}

(globalThis as { out?: typeof out }).out = out;
(globalThis as { done?: boolean }).done = true;
