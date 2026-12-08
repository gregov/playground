/* The base seen from straight above, cut open: six cells by six of rock, and in it the rooms that
 * have been dug. Every room is drawn here, pixel by pixel, once; what moves (a radar's sweep, a
 * light, sparks in the workshop) is drawn over it each frame. */

import type { CraftKind, Facility, FacilityKind, World } from '../state/types.ts';
import { hash2 } from '../state/rng.ts';
import { FACILITIES, GRID, canPlace, cellsOf, facilityAt, hangarsOf } from '../engine/base.ts';
import { Pix, type Pt } from './pix.ts';
import { artPlate } from './art.ts';
import { here } from '../engine/here.ts';

/** Pixels to a cell, and round the whole plan. */
export const CELL = 40;
export const PAD = 4;
export const SIZE = GRID * CELL + PAD * 2;
/** The canvas has this many pixels to each of the plan's: the rooms and aircraft drawn by hand (art.ts) are that
 *  much finer than the plan. What is drawn here in code is simply scaled up. */
const SHARP = 2;
/** How thick the frames and brackets drawn over the plan are: one pixel of the canvas, as fine as the rooms drawn by
 *  hand, and half one of the plan's. */
const LINE = 1 / SHARP;

type At = readonly [x: number, y: number];
/** How fast a radar's sweep goes round, in radians a second, and how many times a second the deep radar's pulse
 *  runs out: the base screen sounds them in step (`Sfx.radar`). */
export const SWEEP_RATE = 1.7;
export const PULSE_RATE = 0.8;

/** Where, in a room's picture, the things that move are: a light, a radar's middle and reach, a workbench. */
interface Spots {
  lift: At; radar: readonly [x: number, y: number, reach: number]; deepRadar: readonly [x: number, y: number, reach: number];
  lab: readonly [At, At, At]; workshop: readonly [lamp: At, sparks: At]; refit: At;
}
/** In the rooms drawn here in code. */
const CODE_SPOTS: Spots = { lift: [32, 22], radar: [20, 23, 10], deepRadar: [20, 23, 12], lab: [[8, 14], [25, 14], [28, 25]], workshop: [[17, 14], [28, 14]], refit: [8, 49] };
/** In the rooms drawn by hand: the lift's lamp, the radar scopes, the lab's two screens and its tank, the lathe and
 *  the grinder, and the fuel bowser in the hangar. */
const ART_SPOTS: Spots = { lift: [32, 28], radar: [20, 20, 9], deepRadar: [20, 23, 8], lab: [[6, 5], [25, 5], [30, 29]], workshop: [[16, 18], [32, 18]], refit: [7, 57] };

export interface BaseScene {
  world: World;
  /** Seconds, for what moves. */
  time: number;
  hover: { x: number; y: number } | null;
  /** The facility that is selected, by id. */
  picked: number | null;
  /** The kind being placed, if one is. */
  placing: FacilityKind | null;
  /** Whether anyone is at work in the laboratories and the workshop. */
  busy: { lab: boolean; workshop: boolean };
}

const WALL = '#3a4f43';
const WALL_HI = '#5d7d69';
const WALL_LO = '#17201b';
const AMBER = '#ffb23f';
const PHOS = '#8dfba0';
const ICE = '#7fe9ff';
const ALERT = '#ff6b5a';
const DOOR = '#2a332f';

/** The walls of a room and its bare floor. */
function shell(p: Pix, size: number, floor: string): void {
  p.rect(1, 1, size - 2, size - 2, WALL);
  p.rect(1, 1, size - 2, 1, WALL_HI);
  p.rect(1, 1, 1, size - 2, WALL_HI);
  p.rect(1, size - 2, size - 2, 1, WALL_LO);
  p.rect(size - 2, 1, 1, size - 2, WALL_LO);
  p.rect(3, 3, size - 6, size - 6, floor);
}

/** A crate, seen from above: boards, a darker rim, a strap across. */
function crate(p: Pix, x: number, y: number, w: number, h: number, color: string): void {
  p.rect(x, y, w, h, color);
  p.rect(x, y + h - 1, w, 1, '#0006');
  p.rect(x + w - 1, y, 1, h, '#0006');
  p.rect(x, y, w, 1, '#ffffff22');
  p.rect(x + Math.floor(w / 2), y, 1, h, '#00000055');
}

/** A bed from above: frame, blanket, pillow at the top. */
function bed(p: Pix, x: number, y: number, blanket: string, sheet = '#d8d8c8'): void {
  p.rect(x, y, 7, 11, '#2b2118');
  p.rect(x + 1, y + 1, 5, 9, blanket);
  p.rect(x + 1, y + 1, 5, 3, sheet);
  p.rect(x + 2, y + 1, 3, 2, '#f4f4ea');
}

const PAINT: Record<FacilityKind, (p: Pix) => void> = {
  lift(p) {
    shell(p, CELL, '#27302c');
    for (let x = 8; x < 36; x += 6) p.rect(x, 3, 1, 34, '#222a27');
    p.rect(10, 13, 20, 20, '#7a8f83');
    p.rect(10, 13, 20, 1, '#a5b8ad');
    p.rect(12, 15, 16, 16, '#060908');
    p.line(12, 15, 27, 30, '#2a3731');
    p.line(27, 15, 12, 30, '#2a3731');
    p.rect(17, 20, 6, 6, '#3d4a44');
    p.rect(18, 21, 4, 4, '#55665d');
    for (let i = 0; i < 20; i += 4) {
      p.rect(10 + i, 13, 2, 2, AMBER);
      p.rect(12 + i, 31, 2, 2, AMBER);
    }
    // up and down
    p.poly([[5, 20], [8, 20], [6.5, 17]], PHOS);
    p.poly([[5, 26], [8, 26], [6.5, 29]], PHOS);
  },
  hangar(p) {
    const size = CELL * 2;
    shell(p, size, '#222927');
    for (let i = 14; i < size - 4; i += 13) {
      p.rect(i, 3, 1, size - 6, '#1c2321');
      p.rect(3, i, size - 6, 1, '#1c2321');
    }
    // the doors overhead, and the line in from them
    for (let x = 20; x < 60; x += 4) p.rect(x, 3, 4, 3, (x / 4) % 2 ? AMBER : '#1a1a16');
    for (let y = 9; y < 20; y += 4) p.rect(39, y, 2, 2, '#b8922f');
    // the pad
    p.disc(40, 45, 28, '#3b4841');
    p.disc(40, 45, 27, '#252d2a');
    for (const [x, y] of [[14, 19], [63, 19], [14, 70], [63, 70]] as const) {
      p.rect(x, y, 3, 1, '#b8922f');
      p.rect(x + (x < 40 ? 0 : 2), y - (y < 40 ? 0 : 2), 1, 3, '#b8922f');
    }
    // a bowser and a rack of stores by the wall
    p.rect(6, 52, 7, 11, '#7a3d32');
    p.rect(7, 53, 5, 3, '#9d5648');
    p.rect(67, 52, 7, 4, '#55665d');
    p.rect(67, 58, 7, 4, '#55665d');
  },
  quarters(p) {
    shell(p, CELL, '#3a2e22');
    for (let y = 7; y < 36; y += 5) p.rect(3, y, 34, 1, '#33281d');
    bed(p, 5, 12, '#4f7a8a');
    bed(p, 13, 12, '#7a4f4f');
    bed(p, 5, 25, '#5f7a4f');
    bed(p, 28, 25, '#7a6a3f');
    p.rect(23, 13, 9, 7, '#6b5238');
    p.rect(23, 13, 9, 1, '#8a6c4a');
    p.rect(25, 15, 2, 2, '#d8d8c8');
    p.rect(29, 16, 2, 2, AMBER);
    p.rect(15, 28, 9, 6, '#2b2118');
    p.rect(16, 29, 7, 4, '#55665d');
  },
  stores(p) {
    shell(p, CELL, '#252b24');
    p.rect(4, 12, 3, 24, '#3d4a44');
    for (let y = 13; y < 36; y += 4) p.rect(4, y, 3, 1, '#55665d');
    crate(p, 10, 12, 8, 8, '#8a6a3a');
    crate(p, 19, 12, 8, 8, '#7a5c30');
    crate(p, 28, 13, 7, 7, '#4a6a3a');
    crate(p, 10, 22, 6, 6, '#4a6a3a');
    crate(p, 17, 22, 9, 6, '#8a6a3a');
    crate(p, 12, 29, 9, 6, '#6a5a44');
    crate(p, 27, 26, 8, 9, '#8a6a3a');
    p.rect(22, 30, 3, 5, '#55665d');
  },
  lab(p) {
    shell(p, CELL, '#263638');
    for (let y = 3; y < 37; y += 4) for (let x = 3 + ((y - 3) % 8); x < 37; x += 8) p.rect(x, y, 4, 4, '#2a3c3e');
    p.rect(5, 12, 30, 5, '#cfd8d4');
    p.rect(5, 17, 30, 1, '#7d8a86');
    p.rect(7, 13, 5, 3, '#0e1a1c');
    p.rect(8, 14, 3, 1, ICE);
    p.rect(15, 13, 2, 3, PHOS);
    p.rect(19, 14, 2, 2, AMBER);
    p.rect(24, 13, 5, 3, '#0e1a1c');
    p.rect(25, 14, 3, 1, ICE);
    p.rect(31, 13, 2, 2, '#b06ad8');
    p.rect(5, 30, 16, 5, '#cfd8d4');
    p.rect(7, 31, 3, 3, '#55665d');
    p.rect(12, 31, 2, 2, PHOS);
    p.rect(16, 32, 3, 2, '#0e1a1c');
    // a tank, with something in it
    p.disc(29, 27, 5.5, '#9fc8cf');
    p.disc(29, 27, 4.5, '#12383a');
    p.rect(28, 25, 2, 4, '#3f8f6a');
  },
  workshop(p) {
    shell(p, CELL, '#2b2b2e');
    for (let y = 8; y < 36; y += 9) for (let x = 8; x < 36; x += 9) p.px(x, y, '#3d3d42');
    p.rect(5, 12, 15, 7, '#6a6f78');
    p.rect(5, 12, 15, 1, '#8b919b');
    p.rect(7, 14, 9, 3, '#33363c');
    p.rect(17, 14, 2, 3, '#b8922f');
    p.rect(25, 12, 10, 10, '#585d66');
    p.rect(25, 12, 10, 1, '#7a808a');
    p.rect(28, 15, 4, 4, '#1c1e22');
    p.rect(5, 28, 21, 7, '#7a5c36');
    p.rect(5, 28, 21, 1, '#977446');
    p.rect(7, 30, 5, 1, '#c9d0d6');
    p.rect(8, 32, 1, 2, '#c9d0d6');
    p.rect(14, 30, 4, 3, '#3a4f43');
    p.rect(21, 31, 3, 2, ICE);
    crate(p, 29, 27, 6, 8, '#55665d');
  },
  radar(p) {
    shell(p, CELL, '#1c2420');
    p.disc(20, 23, 12, '#31423a');
    p.disc(20, 23, 11, '#111814');
    p.disc(20, 23, 6.5, '#1b2a22');
    p.disc(20, 23, 5.5, '#111814');
    for (let a = 0; a < 8; a++) p.px(20 + Math.cos((a * Math.PI) / 4) * 13.5, 23 + Math.sin((a * Math.PI) / 4) * 13.5, '#5a9469');
  },
  deepRadar(p) {
    shell(p, CELL, '#161d24');
    p.disc(20, 23, 13, '#2b4a5e');
    p.disc(20, 23, 12, '#0d1319');
    p.disc(20, 23, 8.5, '#24384a');
    p.disc(20, 23, 7.5, '#0d1319');
    p.disc(20, 23, 4, '#24384a');
    p.disc(20, 23, 3, '#0d1319');
    for (const [x, y] of [[5, 13], [34, 13], [5, 34], [34, 34]] as const) p.rect(x, y, 2, 2, '#3b6a86');
  },
  longRadar(p) {
    shell(p, CELL, '#1a2220');
    // a long dish on a turntable, and the cabinets beside it
    p.disc(20, 22, 13, '#2f3f37');
    p.disc(20, 22, 12, '#101714');
    p.rect(9, 20, 22, 4, '#6f8c7c');
    p.rect(9, 20, 22, 1, '#9fbfac');
    p.rect(18, 14, 4, 16, '#4e6658');
    p.disc(20, 22, 2.5, PHOS);
    p.rect(4, 32, 8, 5, '#3a4f43');
    p.rect(28, 32, 8, 5, '#3a4f43');
    p.rect(5, 33, 2, 1, AMBER);
    p.rect(29, 33, 2, 1, PHOS);
  },
  defence(p) {
    shell(p, CELL, '#221c18');
    // a launcher of six cells in a pit, a hatch over it, and a magazine at the back
    p.rect(9, 8, 22, 18, '#3b3530');
    p.rect(9, 8, 22, 1, '#5b524a');
    for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) {
      p.rect(11 + c * 7, 10 + r * 8, 5, 6, '#0d0b0a');
      p.rect(12 + c * 7, 11 + r * 8, 3, 3, '#8a3b2c');
    }
    p.rect(6, 29, 28, 7, '#4a4038');
    p.rect(6, 29, 28, 1, '#6a5c50');
    p.rect(9, 31, 3, 3, ALERT);
    p.rect(28, 31, 3, 3, AMBER);
  },
  psiLab(p) {
    shell(p, CELL, '#18142a');
    // a ring of chairs round a still, lit middle
    p.disc(20, 20, 13, '#2a2244');
    p.disc(20, 20, 11, '#120e1e');
    p.disc(20, 20, 4, '#4d3f80');
    p.disc(20, 20, 2, '#b9a8ff');
    for (let a = 0; a < 6; a++) {
      const x = 20 + Math.cos((a * Math.PI) / 3) * 9;
      const y = 20 + Math.sin((a * Math.PI) / 3) * 9;
      p.rect(Math.round(x) - 2, Math.round(y) - 2, 4, 4, '#5d4f99');
    }
    p.rect(6, 34, 28, 2, '#3d3366');
  },
  containment(p) {
    shell(p, CELL, '#1e1a28');
    // a row of cells behind glass, each with a faint light, and a console in front
    for (const x of [4, 15, 26]) {
      p.rect(x, 5, 10, 18, '#2c2640');
      p.rect(x + 1, 6, 8, 16, '#120f1a');
      p.rect(x + 1, 6, 8, 1, '#4d4470');
      p.rect(x + 4, 12, 2, 4, '#6ff5dd');
    }
    p.rect(4, 24, 32, 1, '#6b5aa0');
    p.rect(9, 28, 22, 7, '#3a3350');
    p.rect(9, 28, 22, 1, '#55497a');
    p.rect(12, 30, 4, 2, '#6ff5dd');
    p.rect(24, 30, 4, 2, ALERT);
  },
};

/* The aircraft, from above, nose to the hangar doors at the top, on a hangar's own coordinates (80 by 80). All
 * four are drawn after the designs in assets/reference/aircraft/. The Kestrel and the Heron: off-white hulls
 * worn to rust, grey panels; the Heron with its orange stripes. The Merlin and the Condor, built round their
 * engines: dark alloy with a sheen of violet and teal, crystal canopies, and the cyan light of what drives them,
 * which shows round the hull even in the hangar. */
const HULL = '#d8d3c4';
const HULL_SHADE = '#b9b3a3';
const PANEL = '#8c96a0';
const PANEL_DARK = '#5d6670';
const HULL_HI = '#ebe7dc';
const RUST = '#b0703a';
const RUST_LIGHT = '#c98d58';
const SOOT = '#2e3238';
const STRIPE = '#e0572a';
const GLASS = '#3c4a52';
const GLASS_HI = '#7fa0ad';
const GILT = '#c9a15a';

/* Their alloy, for the two built round their engines. */
const ALLOY = '#4b4d63';
const ALLOY_HI = '#6b6e8a';
const ALLOY_LO = '#34364b';
const ALLOY_DEEP = '#22233a';
const SHEEN_V = '#7d6aab';
const SHEEN_T = '#5d8c9d';
const CRYSTAL = '#8fd8f2';
const CRYSTAL_V = '#9c84e6';
const CRYSTAL_LINE = '#3b3f72';
const DRIVE = '#7fe9ff';
const DRIVE_HI = '#e2fcff';
const DRIVE_V = '#b48eff';
const INK = '#0a0b16';

/** The same shape on the other side of the craft: the centre line runs between pixels 39 and 40. */
const mirror = (points: readonly Pt[]): Pt[] => points.map(([x, y]) => [80 - x, y] as const);
function both(p: Pix, points: readonly Pt[], color: string): void {
  p.poly(points, color);
  p.poly(mirror(points), color);
}
function bothRect(p: Pix, x: number, y: number, w: number, h: number, color: string): void {
  p.rect(x, y, w, h, color);
  p.rect(80 - x - w, y, w, h, color);
}

/** A crystal pane in a dark frame: slanting facets of cyan and violet, a crack or two, a glint here and there. */
function crystal(p: Pix, points: readonly Pt[], seed: number): void {
  const inside = new Set<number>();
  p.each(points, (x, y) => inside.add(y * 128 + x));
  p.each(points, (x, y) => {
    const rim = [y * 128 + x - 1, y * 128 + x + 1, (y - 1) * 128 + x, (y + 1) * 128 + x].some((k) => !inside.has(k));
    const facet = hash2(Math.floor((x + y) / 3), Math.floor((x - y + 128) / 3), seed);
    p.px(x, y, rim || facet < 0.1 ? CRYSTAL_LINE : facet < 0.55 ? CRYSTAL : CRYSTAL_V);
    if (!rim && hash2(x, y, seed + 1) < 0.07) p.px(x, y, DRIVE_HI);
  });
}

/** The ink line round the hull, and outside it the light their engines throw, fading. */
function haloed(p: Pix): void {
  p.outline(INK);
  p.outline('#7fe9ff58');
  p.outline('#b48eff22');
}

/** Rust and wear over a band: flecks, and short streaks running aft, only where there is hull to stain. */
function wear(p: Pix, x0: number, y0: number, w: number, h: number, seed: number, density = 1): void {
  for (let n = 0; n < Math.max(3, Math.floor((w * h * density) / 30)); n++) {
    const x = x0 + Math.floor(hash2(n, seed) * w);
    const y = y0 + Math.floor(hash2(n, seed, 1) * h);
    const tone = hash2(n, seed, 3) < 0.35 ? RUST_LIGHT : RUST;
    const long = 1 + Math.floor(hash2(n, seed, 2) * 3);
    for (let k = 0; k < long; k++) if (p.opaque(x, y + k)) p.px(x, y + k, tone);
    if (hash2(n, seed, 4) < 0.3 && p.opaque(x + 1, y)) p.px(x + 1, y, RUST);
  }
}

const AIRCRAFT: Record<CraftKind, (p: Pix) => void> = {
  kestrel(p) {
    // a leased fighter, after kestrel_top.jpeg: a probe on the nose, the canopy framed in brass, box intakes either
    // side running back to two engines, swept wings with a missile on each tip and two stores under each, and the
    // tailplanes with their fins; off-white worn to rust, grey panels
    // the tailplanes, each with its fin leaning along it
    both(p, [[32.5, 54], [20.5, 74], [22, 77.5], [32.5, 75.5]], HULL);
    both(p, [[32.5, 54], [20.5, 74], [21.5, 74.5], [32.5, 56.5]], HULL_HI);
    both(p, [[32.5, 57], [26, 71.5], [27.5, 72.5], [32.5, 66]], PANEL);
    // the wings: a bright leading edge, grey across the back, the flaps, a fence, and the stores under them
    both(p, [[31.5, 35], [11.7, 52], [11.9, 62.5], [31.5, 60]], HULL);
    both(p, [[31.5, 35], [11.7, 52], [12.7, 52.5], [31.5, 37]], HULL_HI);
    both(p, [[31.5, 47], [12, 57.5], [11.9, 62.5], [31.5, 60]], PANEL);
    both(p, [[31.5, 58], [12, 61.5], [11.9, 62.5], [31.5, 60]], HULL_SHADE);
    p.line(23, 45, 23, 58, HULL_SHADE);
    p.line(56, 45, 56, 58, HULL_SHADE);
    wear(p, 11, 35, 22, 28, 12, 0.7);
    wear(p, 47, 35, 22, 28, 13, 0.7);
    wear(p, 20, 54, 13, 24, 14, 0.6);
    wear(p, 47, 54, 13, 24, 15, 0.6);
    for (const [x, y] of [[20, 40], [25, 38]] as const) {
      bothRect(p, x, y, 2, 7, '#a6acb3');
      bothRect(p, x, y, 2, 1, '#6c737b');
      bothRect(p, x, y + 6, 2, 1, '#6c737b');
    }
    // a missile on each wingtip
    bothRect(p, 10, 48, 2, 15, '#b7bcc2');
    bothRect(p, 10, 47, 1, 1, '#d7dadd');
    bothRect(p, 10, 61, 2, 1, '#6c737b');
    bothRect(p, 9, 60, 1, 3, '#8d939a');
    // the body: the intakes and the engines behind them, a spine between, and the panel seams across
    both(p, [[40, 24], [32, 24], [31.5, 26], [31.5, 70], [32.5, 74], [40, 74]], HULL);
    both(p, [[32, 24], [31.5, 26], [31.5, 70], [32.5, 73], [33, 73], [33, 26]], HULL_SHADE);
    bothRect(p, 32, 24, 5, 2, SOOT);
    bothRect(p, 33, 34, 1, 3, '#a6acb3');
    for (const y of [31, 38, 45, 52, 60, 67]) bothRect(p, 33, y, 5, 1, HULL_SHADE);
    bothRect(p, 37, 33, 1, 41, HULL_SHADE);
    wear(p, 31, 26, 18, 48, 11, 0.8);
    // the spine between the engines, from behind the wing roots to the tail
    p.rect(38, 44, 4, 33, HULL_HI);
    p.rect(38, 44, 1, 33, '#d6d0c2');
    for (const y of [52, 63]) p.rect(39, y, 2, 1, '#a6acb3');
    // the engines
    bothRect(p, 33, 73, 5, 4, SOOT);
    bothRect(p, 34, 74, 3, 2, '#1a1d21');
    bothRect(p, 33, 73, 5, 1, '#4a5058');
    // the nose, its dark band, the probe, and the canopy
    both(p, [[40, 8.5], [38.6, 10.5], [37.5, 14], [36.2, 20], [35.6, 25], [35.6, 31], [37.7, 33], [40, 33]], HULL);
    both(p, [[40, 8.5], [38.6, 10.5], [37.5, 14], [37, 17], [38.5, 17], [39, 12]], HULL_HI);
    both(p, [[40, 15], [37.3, 15], [37, 17], [40, 17]], '#3a3f47');
    wear(p, 35, 18, 10, 14, 16, 0.6);
    p.rect(39, 2, 2, 7, '#9aa1a8');
    p.rect(39, 2, 1, 1, '#d7dadd');
    p.rect(39, 6, 2, 1, '#6c737b');
    p.poly([[40, 17], [38, 19], [37.3, 23], [37.5, 29], [38.5, 30.5], [41.5, 30.5], [42.5, 29], [42.7, 23], [42, 19]], GLASS);
    p.rect(38, 20, 1, 7, GLASS_HI);
    p.rect(38, 22, 4, 1, GILT);
    p.outline('#0a0f0c');
  },
  heron(p) {
    // a leased transport, after heron_top.jpeg: a long nose with the cockpit to one side and two barrels under it,
    // small fins with a gun at each root, the hub with its turret in an oval frame, a pod out on either side with a
    // fin and a cone behind it, and the tail module with its aerials; off-white, grey panels, orange stripes, rust
    // the fins out from the pods, and a small one ahead of each
    both(p, [[14.6, 46.4], [7, 48.4], [7, 51.2], [14.6, 53]], HULL);
    both(p, [[14.6, 50.5], [7, 50.4], [7, 51.2], [14.6, 53]], PANEL_DARK);
    bothRect(p, 10, 48, 1, 3, STRIPE);
    bothRect(p, 12, 47, 1, 3, STRIPE);
    both(p, [[15, 41], [13, 42.5], [15, 44]], HULL_SHADE);
    // the pods: rounded at the front with a port, grey across the middle, a cone aft over the exhaust
    bothRect(p, 24, 49, 2, 9, PANEL_DARK);
    both(p, [[17, 36], [22.5, 36], [24.8, 38.5], [24.8, 64.5], [23.6, 67.6], [16, 67.6], [14.6, 64.5], [14.6, 39]], HULL);
    both(p, [[17, 36], [22.5, 36], [23.5, 37], [16, 37], [14.6, 39]], HULL_HI);
    bothRect(p, 15, 48, 10, 10, PANEL_DARK);
    bothRect(p, 16, 54, 1, 3, '#3e454d');
    bothRect(p, 22, 50, 1, 3, '#3e454d');
    bothRect(p, 15, 39, 1, 25, HULL_SHADE);
    wear(p, 14, 37, 11, 30, 23, 0.5);
    wear(p, 55, 37, 11, 30, 24, 0.5);
    bothRect(p, 16, 65, 8, 3, SOOT);
    bothRect(p, 17, 59, 6, 4, HULL_SHADE);
    bothRect(p, 18, 60, 4, 2, PANEL);
    both(p, [[18.5, 61], [20.5, 61], [20, 67], [19.5, 69], [19, 67]], '#c3bdad');
    bothRect(p, 21, 46, 3, 1, STRIPE);
    bothRect(p, 19, 40, 2, 2, HULL_SHADE);
    bothRect(p, 18, 36, 3, 1, PANEL_DARK);
    // the hub: eight-sided, dark at the back, an oval frame round the turret
    both(p, [[33, 34.8], [40, 34.8], [40, 65.6], [31.8, 65.6], [25.8, 60.4], [25.8, 48.4]], HULL);
    both(p, [[33, 34.8], [40, 34.8], [40, 36], [33.5, 36], [27, 48.5], [25.8, 48.4]], HULL_HI);
    both(p, [[25.8, 60.4], [31.8, 65.6], [40, 65.6], [40, 62.5], [32.5, 62.5], [27.5, 59]], PANEL_DARK);
    wear(p, 26, 36, 28, 26, 21, 0.45);
    p.ellipse(40, 52.4, 12.6, 8.8, HULL_SHADE);
    p.ellipse(40, 52.4, 11.6, 7.8, PANEL_DARK);
    p.ellipse(40, 52.4, 7.6, 7.8, '#c9c3b3');
    bothRect(p, 32, 51, 2, 3, '#c9c3b3');
    p.disc(40, 52.4, 6, '#a8a294');
    p.disc(40, 52.4, 5, PANEL_DARK);
    p.rect(39, 47, 2, 2, PANEL);
    p.rect(39, 56, 2, 2, PANEL);
    bothRect(p, 34, 52, 2, 1, PANEL);
    p.disc(40, 52.4, 3.2, '#d1ccbd');
    p.disc(40, 52.4, 1.6, PANEL);
    p.ellipse(40, 63.2, 2.2, 1.6, SOOT);
    p.rect(39, 63, 2, 1, '#1a1d21');
    // the tail module, striped, with its dome and three aerials
    p.rect(33, 66, 14, 8, HULL);
    p.rect(33, 66, 14, 1, HULL_HI);
    p.rect(33, 70, 14, 1, HULL_SHADE);
    p.rect(34, 68, 1, 5, STRIPE);
    p.rect(36, 68, 1, 5, STRIPE);
    p.rect(44, 67, 2, 2, STRIPE);
    wear(p, 33, 66, 14, 8, 25, 0.5);
    p.poly([[36.5, 73.5], [43.5, 73.5], [45, 75], [43, 76.5], [37, 76.5], [35.5, 75]], '#a8a294');
    p.rect(37, 74, 6, 1, '#c3bdad');
    for (const [x0, x1] of [[37, 35], [38, 38], [40, 41]] as const) p.line(x0, 76, x1, 79, '#9aa1a8');
    // the long nose: panel seams, the cockpit to port, grey to starboard, a hatch, and the two barrels
    both(p, [[40, 4], [35, 4], [33.2, 5], [32.6, 7], [32.6, 35.5], [40, 35.5]], HULL);
    both(p, [[35, 4], [33.2, 5], [32.6, 7], [32.6, 35.5], [33.6, 35.5], [33.6, 7], [35, 5]], HULL_HI);
    for (const y of [12, 15, 22, 30, 33]) p.rect(33, y, 14, 1, HULL_SHADE);
    p.rect(42, 13, 4, 16, PANEL_DARK);
    p.rect(42, 22, 4, 1, '#4a525b');
    wear(p, 33, 6, 14, 30, 22, 0.5);
    p.rect(34, 7, 4, 5, GLASS);
    p.rect(34, 9, 4, 1, '#a6acb3');
    p.rect(36, 7, 1, 5, '#a6acb3');
    p.rect(34, 7, 1, 2, GLASS_HI);
    p.rect(38, 31, 4, 4, '#c9c3b3');
    p.rect(41, 31, 1, 4, PANEL_DARK);
    p.rect(42, 5, 4, 2, PANEL);
    p.rect(43, 0, 1, 5, '#9aa1a8');
    p.rect(45, 0, 1, 5, '#9aa1a8');
    // the small fins, striped, and the gun at each root
    both(p, [[32.6, 27.2], [27.6, 28.8], [27.6, 33], [32.6, 34.8]], HULL);
    bothRect(p, 29, 29, 1, 4, STRIPE);
    bothRect(p, 31, 29, 1, 4, STRIPE);
    bothRect(p, 32, 27, 2, 6, PANEL_DARK);
    bothRect(p, 32, 27, 2, 1, '#8d939a');
    p.outline('#0a0f0c');
  },
  merlin(p) {
    // a fighter built round their engines, after merlin.jpeg: a long nose with a crystal canopy, intakes at the
    // shoulders, swept wings, two canted fins and a tailplane outboard of each, and one drive at the tail
    const ribbed = (points: readonly Pt[]): void => {
      for (const side of [points, mirror(points)]) p.each(side, (x, y) => p.px(x, y, y % 2 ? '#4a4278' : '#8a78c8'));
    };
    // the wings: a bright leading edge, the flaps darker, a ribbed intake, and a seam of light out to the tip
    both(p, [[30, 29], [10, 46.5], [9.5, 51.5], [12.5, 54.5], [29, 57]], ALLOY);
    both(p, [[30, 29], [10, 46.5], [11, 48], [30, 32]], ALLOY_HI);
    both(p, [[12.5, 54.5], [29, 57], [29, 54.5], [13.5, 52.5]], ALLOY_LO);
    ribbed([[20, 41], [29, 36], [29, 39.5], [21, 43]]);
    p.line(29, 45, 15, 49, DRIVE);
    p.line(50, 45, 64, 49, DRIVE);
    bothRect(p, 10, 49, 1, 2, DRIVE_HI);
    // the tailplanes, and the fins leaning out between them and the body
    both(p, [[28, 58], [19.5, 66.5], [19.5, 72], [34, 75.5], [34, 66]], ALLOY);
    both(p, [[28, 58], [19.5, 66.5], [20.5, 67.5], [29, 60.5]], ALLOY_HI);
    p.line(22, 71, 31, 73, SHEEN_T);
    p.line(57, 71, 48, 73, SHEEN_T);
    both(p, [[32, 52], [25.5, 66], [27, 68.5], [34, 56]], ALLOY_HI);
    both(p, [[34, 56], [27, 68.5], [28.5, 68.5], [34.5, 59]], ALLOY_LO);
    // the body, the intakes along its shoulders, and the spine down the middle in plates
    both(p, [[40, 20], [35, 20], [31, 21], [29.5, 25], [29.5, 62], [33, 69], [36.5, 72.5], [40, 72.5]], ALLOY);
    both(p, [[31, 21], [29.5, 25], [29.5, 58], [33.5, 61], [34, 23]], ALLOY_HI);
    bothRect(p, 30, 33, 1, 22, SHEEN_V);
    bothRect(p, 33, 35, 1, 18, SHEEN_T);
    ribbed([[30.5, 24], [33.5, 24], [33.5, 31], [30.5, 31]]);
    both(p, [[40, 21], [37, 21], [36.5, 66], [40, 70]], ALLOY_LO);
    for (let y = 26; y < 66; y += 5) p.rect(37, y, 6, 1, ALLOY_DEEP);
    bothRect(p, 38, 38, 1, 2, DRIVE);
    bothRect(p, 38, 49, 1, 2, DRIVE_V);
    bothRect(p, 38, 59, 1, 2, DRIVE);
    // the nose, and the canopy in it
    both(p, [[40, 3], [37, 10], [35, 21], [40, 21]], ALLOY);
    both(p, [[40, 3], [37, 10], [36, 16], [37.5, 16], [38.5, 10]], ALLOY_HI);
    crystal(p, [[40, 7], [37.5, 11], [37, 18], [38.5, 21], [41.5, 21], [43, 18], [42.5, 11]], 31);
    // the drive
    p.rect(37, 69, 6, 4, ALLOY_DEEP);
    for (let x = 37; x < 43; x += 2) p.rect(x, 72, 1, 1, '#3a3d55');
    haloed(p);
    p.rect(38, 73, 4, 1, DRIVE);
    p.rect(39, 73, 2, 1, DRIVE_HI);
    p.rect(38, 74, 4, 1, '#7fe9ffa0');
    p.rect(39, 75, 2, 2, '#b48eff70');
  },
  condor(p) {
    // a transport built round their engines and their alloy, after condor.jpeg: the Heron's plan made again by
    // their light. A pod out on either side with a blade curving round behind it, the hub round its turret, a long
    // body with crystal at both ends and the twelve seats between, and a crescent either side of the nose
    // the blades behind the pods, curving in towards the tail
    both(p, [[15, 38], [13, 44], [12.5, 52], [13, 60], [15, 67], [19, 72.5], [25, 76.5], [33, 78.5], [31, 77], [25, 74.5], [20, 70.5], [17.5, 66], [16.5, 60], [16.5, 40]], ALLOY_LO);
    both(p, [[13, 50], [12.5, 52], [13, 60], [15, 67], [19, 72.5], [25, 76.5], [25, 75.5], [19.5, 71.5], [16, 66.5], [14, 60], [13.5, 52]], SHEEN_V);
    // the crescents by the nose, and the struts that hold them
    both(p, [[32, 3], [27, 5], [23, 8.5], [19.5, 14], [17, 20], [15.5, 27], [15, 34.5], [17, 31.5], [18.5, 26], [21, 19.5], [24.5, 14], [28.5, 10], [32, 8.5]], ALLOY);
    both(p, [[32, 3], [27, 5], [23, 8.5], [19.5, 14], [17, 20], [15.5, 27], [16.5, 27], [18, 20], [20.5, 14.5], [24, 9.5], [28, 6], [32, 4.5]], ALLOY_HI);
    p.line(18, 28, 26, 13, SHEEN_T);
    p.line(61, 28, 53, 13, SHEEN_T);
    both(p, [[28, 10], [34, 12], [34, 17], [30, 15]], ALLOY_LO);
    // the pods on their pylons, ribbed along the outside, lit at the front
    bothRect(p, 23, 51, 3, 7, ALLOY_LO);
    both(p, [[17, 38], [22, 38], [24, 41], [24, 60], [22, 64], [16, 64], [15, 60], [15, 41]], ALLOY_HI);
    bothRect(p, 20, 41, 1, 21, SHEEN_V);
    bothRect(p, 22, 42, 1, 18, ALLOY);
    for (let y = 44; y < 61; y += 2) bothRect(p, 15, y, 2, 1, ALLOY_LO);
    bothRect(p, 17, 38, 5, 2, DRIVE);
    bothRect(p, 18, 38, 3, 1, DRIVE_HI);
    bothRect(p, 18, 50, 1, 1, DRIVE);
    bothRect(p, 18, 55, 1, 1, DRIVE);
    // the hub, eight-sided, round the turret
    both(p, [[33, 45], [40, 45], [40, 66], [32, 66], [25, 60], [25, 52]], ALLOY);
    both(p, [[33, 45], [40, 45], [40, 46.5], [33.5, 46.5], [26.5, 52.5], [25, 52]], ALLOY_HI);
    p.disc(40, 56, 10, ALLOY_HI);
    p.disc(40, 56, 9, ALLOY_LO);
    p.rect(31, 55, 18, 2, ALLOY);
    p.rect(39, 47, 2, 18, ALLOY);
    p.rect(39, 48, 2, 3, DRIVE);
    p.rect(39, 61, 2, 3, DRIVE);
    bothRect(p, 32, 55, 2, 2, DRIVE_V);
    p.disc(40, 56, 4.5, ALLOY_HI);
    p.disc(40, 56, 3, ALLOY_DEEP);
    p.disc(40, 56, 1.5, DRIVE);
    for (const [x, y] of [[28, 54], [28, 58], [31, 63], [30, 49]] as const) bothRect(p, x, y, 1, 1, DRIVE);
    // the tail, in rings, with a horn either side
    both(p, [[35, 66], [32.5, 70], [30.5, 75.5], [33.5, 72], [36, 69]], ALLOY_LO);
    p.rect(35, 62, 10, 9, ALLOY_LO);
    for (let y = 63; y < 71; y += 2) p.rect(35, y, 10, 1, ALLOY_DEEP);
    // the long body: the nose module with its prongs and its two drives, crystal, the bay, crystal again
    both(p, [[40, 4], [38, 4], [36, 6], [35, 19], [34, 22], [32.5, 25], [32.5, 40], [32, 44], [33, 46], [40, 46]], ALLOY);
    bothRect(p, 38, 1, 1, 4, ALLOY_HI);
    bothRect(p, 31, 8, 4, 6, ALLOY_HI);
    bothRect(p, 31, 10, 4, 1, ALLOY_DEEP);
    bothRect(p, 31, 12, 4, 1, ALLOY_DEEP);
    bothRect(p, 32, 7, 2, 1, DRIVE);
    p.rect(39, 9, 2, 2, DRIVE);
    p.rect(39, 9, 1, 1, DRIVE_HI);
    both(p, [[33, 30], [30, 32], [30, 35], [33, 34]], ALLOY_HI);
    bothRect(p, 31, 33, 1, 1, DRIVE_V);
    crystal(p, [[36, 14], [44, 14], [45.5, 17], [45, 23], [35, 23], [34.5, 17]], 41);
    p.poly([[34, 23], [46, 23], [47, 25], [47, 39], [46, 41], [34, 41], [33, 39], [33, 25]], '#4a5878');
    p.rect(39, 24, 2, 16, '#3a4664');
    for (let n = 0; n < 6; n++) {
      const y = 25 + Math.round(n * 2.6);
      bothRect(p, 35, y, 2, 2, '#232b45');
      bothRect(p, 35, y, 2, 1, '#7f93b8');
    }
    crystal(p, [[33, 41], [47, 41], [48, 45], [46, 49], [34, 49], [32, 45]], 43);
    haloed(p);
    // the light at the tail
    p.rect(35, 71, 10, 3, DRIVE);
    p.rect(37, 72, 6, 1, DRIVE_HI);
    p.rect(36, 74, 8, 1, '#7fe9ff90');
    p.rect(38, 75, 4, 1, '#b48eff60');
  },
};

function paintOf(size: number, paint: (p: Pix) => void): { lit: HTMLCanvasElement; dim: HTMLCanvasElement } {
  const p = new Pix(0, 0, size, size);
  paint(p);
  return p.toSprite();
}

/** A copy of a picture on a square `size` pixels across: a room drawn in code is at the plan's own scale, and is
 *  blown up to that of the art. */
function sharpened(src: HTMLCanvasElement, size: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(src, 0, 0, size, size);
  return c;
}

export class BaseView {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly ground: HTMLCanvasElement;
  private readonly rooms = {} as Record<FacilityKind, { lit: HTMLCanvasElement; dim: HTMLCanvasElement }>;
  private readonly aircraft = {} as Record<CraftKind, { lit: HTMLCanvasElement; dim: HTMLCanvasElement }>;
  /** The rooms whose picture is the imported art's. */
  private readonly drawnByHand = new Set<FacilityKind>();

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    canvas.width = canvas.height = SIZE * SHARP;
    this.ctx = canvas.getContext('2d')!;
    this.ground = this.drawGround();
    for (const kind of Object.keys(PAINT) as FacilityKind[]) {
      const size = FACILITIES[kind].size * CELL;
      const art = artPlate(`room:${kind}`, size * SHARP);
      if (art) this.drawnByHand.add(kind);
      this.rooms[kind] = art ?? paintOf(size, PAINT[kind]);
    }
    for (const kind of Object.keys(AIRCRAFT) as CraftKind[]) {
      this.aircraft[kind] = artPlate(`craft:${kind}`, CELL * 2 * SHARP) ?? paintOf(CELL * 2, AIRCRAFT[kind]);
    }
  }

  /** A room as the plan shows it, still, at the plan canvas's own resolution. */
  room(kind: FacilityKind): HTMLCanvasElement {
    return sharpened(this.rooms[kind].lit, FACILITIES[kind].size * CELL * SHARP);
  }

  /** An aircraft as it stands in a hangar, without the hangar, at the plan canvas's own resolution. */
  craft(kind: CraftKind): HTMLCanvasElement {
    return sharpened(this.aircraft[kind].lit, CELL * 2 * SHARP);
  }

  /** The rock the base is dug into, with the grid it is dug on marked faintly. */
  private drawGround(): HTMLCanvasElement {
    const p = new Pix(0, 0, SIZE, SIZE);
    const tones = ['#0b100d', '#0d130f', '#090d0b', '#101712'];
    for (let y = 0; y < SIZE; y += 2) {
      for (let x = 0; x < SIZE; x += 2) {
        const seam = hash2(Math.floor((x + y * 0.35) / 22), Math.floor(y / 9), 7) < 0.18 ? 1 : 0;
        p.rect(x, y, 2, 2, tones[(Math.floor(hash2(x, y, 3) * 3) + seam) % tones.length]!);
      }
    }
    for (let cy = 0; cy <= GRID; cy++) {
      for (let cx = 0; cx <= GRID; cx++) {
        const x = PAD + cx * CELL;
        const y = PAD + cy * CELL;
        p.rect(x - 2, y, 5, 1, '#22302a');
        p.rect(x, y - 2, 1, 5, '#22302a');
      }
    }
    return p.toSprite().lit;
  }

  /** The cell under a point on the page, or null if it is off the plan. */
  cellAt(clientX: number, clientY: number): { x: number; y: number } | null {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width === 0) return null;
    const x = Math.floor((((clientX - rect.left) / rect.width) * SIZE - PAD) / CELL);
    const y = Math.floor((((clientY - rect.top) / rect.height) * SIZE - PAD) / CELL);
    return x >= 0 && y >= 0 && x < GRID && y < GRID ? { x, y } : null;
  }

  /** A frame just inside the rectangle. */
  private frameRect(x: number, y: number, w: number, h: number, color: string): void {
    const { ctx } = this;
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, LINE);
    ctx.fillRect(x, y + h - LINE, w, LINE);
    ctx.fillRect(x, y, LINE, h);
    ctx.fillRect(x + w - LINE, y, LINE, h);
  }

  /** Four corner brackets just inside the rectangle, each arm `arm` of the plan's pixels long. */
  private brackets(x: number, y: number, w: number, h: number, color: string, arm = 5): void {
    const { ctx } = this;
    ctx.fillStyle = color;
    for (const [cx, sx] of [[x, 1], [x + w - LINE, -1]] as const) {
      for (const [cy, sy] of [[y, 1], [y + h - LINE, -1]] as const) {
        ctx.fillRect(sx > 0 ? cx : cx - arm + LINE, cy, arm, LINE);
        ctx.fillRect(cx, sy > 0 ? cy : cy - arm + LINE, LINE, arm);
      }
    }
  }

  /** A line one pixel of the canvas wide: as fine as the rooms drawn by hand, twice as fine as the plan. */
  private line(x0: number, y0: number, x1: number, y1: number, color: string): void {
    const { ctx } = this;
    ctx.fillStyle = color;
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * SHARP));
    for (let i = 0; i <= steps; i++) this.dot(x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps);
  }

  /** One pixel of the canvas, at the one nearest a point of the plan, in the colour set. */
  private dot(x: number, y: number): void {
    this.ctx.fillRect(Math.floor(x * SHARP) / SHARP, Math.floor(y * SHARP) / SHARP, 1 / SHARP, 1 / SHARP);
  }

  /** What moves in a finished room, where its picture has the thing that moves. */
  private animate(facility: Facility, x: number, y: number, scene: BaseScene): void {
    const { ctx } = this;
    const t = scene.time;
    const tick = (rate: number, salt: number): number => hash2(Math.floor(t * rate), salt, facility.id);
    const spot = this.drawnByHand.has(facility.kind) ? ART_SPOTS : CODE_SPOTS;
    switch (facility.kind) {
      case 'lift':
        ctx.fillStyle = Math.floor(t * 1.5) % 2 ? AMBER : '#5a3d12';
        ctx.fillRect(x + spot.lift[0], y + spot.lift[1], 2, 2);
        break;
      case 'radar': {
        const a = t * SWEEP_RATE;
        const [cx, cy, r] = spot.radar;
        // the sweep, and behind it a trail fading out
        for (let k = 6; k >= 1; k--) {
          ctx.globalAlpha = 0.4 * (1 - k / 7);
          this.line(x + cx, y + cy, x + cx + Math.cos(a - k * 0.07) * r, y + cy + Math.sin(a - k * 0.07) * r, PHOS);
        }
        ctx.globalAlpha = 1;
        this.line(x + cx, y + cy, x + cx + Math.cos(a) * r, y + cy + Math.sin(a) * r, PHOS);
        ctx.fillStyle = PHOS;
        ctx.fillRect(x + cx - 0.5, y + cy - 0.5, 1, 1);
        break;
      }
      case 'deepRadar': {
        const a = t * 1.1;
        const [cx, cy, r] = spot.deepRadar;
        for (const turn of [0, Math.PI]) {
          this.line(x + cx, y + cy, x + cx + Math.cos(a + turn) * r, y + cy + Math.sin(a + turn) * r, ICE);
        }
        const pulse = (t * PULSE_RATE) % 1;
        ctx.globalAlpha = 1 - pulse;
        for (let n = 0; n < 48; n++) {
          const b = (n * Math.PI) / 24;
          this.dot(x + cx + Math.cos(b) * pulse * r, y + cy + Math.sin(b) * pulse * r);
        }
        ctx.globalAlpha = 1;
        ctx.fillRect(x + cx - 0.5, y + cy - 0.5, 1, 1);
        break;
      }
      case 'lab': {
        if (!scene.busy.lab) break;
        const [one, two, tank] = spot.lab;
        ctx.fillStyle = tick(3, 1) < 0.5 ? ICE : '#2f6f80';
        ctx.fillRect(x + one[0], y + one[1], 3, 1);
        ctx.fillStyle = tick(2, 2) < 0.5 ? ICE : '#2f6f80';
        ctx.fillRect(x + two[0], y + two[1], 3, 1);
        ctx.fillStyle = tick(1.3, 3) < 0.4 ? '#6fd19a' : '#3f8f6a';
        ctx.fillRect(x + tank[0], y + tank[1], 2, 4);
        break;
      }
      case 'workshop': {
        if (!scene.busy.workshop) break;
        const [lamp, sparks] = spot.workshop;
        ctx.fillStyle = tick(2, 4) < 0.5 ? AMBER : '#5a3d12';
        ctx.fillRect(x + lamp[0], y + lamp[1], 2, 3);
        for (let n = 0; n < 3; n++) {
          if (tick(9, 10 + n) < 0.55) continue;
          ctx.fillStyle = n === 0 ? '#fff3c4' : AMBER;
          ctx.fillRect(x + sparks[0] + Math.floor(tick(9, 20 + n) * 5), y + sparks[1] + Math.floor(tick(9, 30 + n) * 5), 1, 1);
        }
        break;
      }
      default:
        break;
    }
  }

  draw(scene: BaseScene): void {
    const { ctx } = this;
    const { world } = scene;
    ctx.imageSmoothingEnabled = false;
    ctx.setTransform(SHARP, 0, 0, SHARP, 0, 0);
    ctx.drawImage(this.ground, 0, 0);

    // the ways through, where two rooms share a wall
    const owner = new Map<number, Facility>();
    for (const facility of here(world).facilities) for (const cell of cellsOf(facility)) owner.set(cell, facility);
    const doors: [number, number, boolean][] = [];
    for (const [cell, facility] of owner) {
      const cx = cell % GRID;
      const cy = Math.floor(cell / GRID);
      const east = cx + 1 < GRID ? owner.get(cell + 1) : undefined;
      const south = owner.get(cell + GRID);
      if (east && east !== facility) doors.push([PAD + (cx + 1) * CELL, PAD + cy * CELL + CELL / 2, true]);
      if (south && south !== facility) doors.push([PAD + cx * CELL + CELL / 2, PAD + (cy + 1) * CELL, false]);
    }

    for (const facility of here(world).facilities) {
      const def = FACILITIES[facility.kind];
      const size = def.size * CELL;
      const x = PAD + facility.x * CELL;
      const y = PAD + facility.y * CELL;
      const building = facility.doneAt !== 0;
      ctx.drawImage(building ? this.rooms[facility.kind].dim : this.rooms[facility.kind].lit, x, y, size, size);
      if (building) {
        // scaffolding, and how far along it is
        const total = def.days * 86_400_000;
        const done = Math.max(0, Math.min(1, 1 - (facility.doneAt - world.time) / total));
        ctx.fillStyle = '#ffb23f33';
        for (let d = -size; d < size; d += 8) {
          for (let i = 0; i < size - 6; i++) {
            const px = d + i;
            if (px >= 3 && px < size - 3) ctx.fillRect(x + px, y + 3 + i, 2, 1);
          }
        }
        ctx.fillStyle = '#050807';
        ctx.fillRect(x + 5, y + size - 9, size - 10, 4);
        ctx.fillStyle = AMBER;
        ctx.fillRect(x + 6, y + size - 8, Math.round((size - 12) * done), 2);
      } else {
        this.animate(facility, x, y, scene);
      }
    }

    for (const { facility, craft, coming } of hangarsOf(world)) {
      const x = PAD + facility.x * CELL;
      const y = PAD + facility.y * CELL;
      if (craft) {
        const refit = craft.status === 'refuelling' || craft.status === 'rearming' || craft.status === 'repairs';
        const home = craft.status === 'ready' || refit;
        ctx.globalAlpha = home ? 1 : 0.16;
        ctx.drawImage(home ? this.aircraft[craft.kind].lit : this.aircraft[craft.kind].dim, x, y, CELL * 2, CELL * 2);
        ctx.globalAlpha = 1;
        if (refit && Math.floor(scene.time * 2) % 2) {
          ctx.fillStyle = AMBER;
          const [bx, by] = (this.drawnByHand.has('hangar') ? ART_SPOTS : CODE_SPOTS).refit;
          ctx.fillRect(x + bx, y + by, 3, 2);
        }
      } else if (coming && coming.what in this.aircraft) {
        ctx.globalAlpha = 0.14 + 0.08 * Math.sin(scene.time * 3);
        ctx.drawImage(this.aircraft[coming.what as CraftKind].dim, x, y, CELL * 2, CELL * 2);
        ctx.globalAlpha = 1;
      }
    }

    for (const [x, y, upright] of doors) {
      ctx.fillStyle = DOOR;
      if (upright) ctx.fillRect(x - 3, y - 3, 6, 6);
      else ctx.fillRect(x - 3, y - 3, 6, 6);
      ctx.fillStyle = WALL_HI;
      if (upright) {
        ctx.fillRect(x - 3, y - 4, 6, 1);
        ctx.fillRect(x - 3, y + 3, 6, 1);
      } else {
        ctx.fillRect(x - 4, y - 3, 1, 6);
        ctx.fillRect(x + 3, y - 3, 1, 6);
      }
    }

    // what is being placed: everywhere it could go, and how it would sit under the pointer
    if (scene.placing) {
      const size = FACILITIES[scene.placing].size;
      for (let cy = 0; cy <= GRID - size; cy++) {
        for (let cx = 0; cx <= GRID - size; cx++) {
          if (canPlace(world, scene.placing, cx, cy) !== null) continue;
          const glow = 0.35 + 0.2 * Math.sin(scene.time * 4);
          ctx.globalAlpha = glow;
          this.brackets(PAD + cx * CELL + 3, PAD + cy * CELL + 3, size * CELL - 6, size * CELL - 6, PHOS, 4);
          ctx.globalAlpha = 1;
        }
      }
      if (scene.hover) {
        const hx = Math.min(scene.hover.x, GRID - size);
        const hy = Math.min(scene.hover.y, GRID - size);
        const ok = canPlace(world, scene.placing, hx, hy) === null;
        const x = PAD + hx * CELL;
        const y = PAD + hy * CELL;
        ctx.globalAlpha = 0.55;
        ctx.drawImage(this.rooms[scene.placing].dim, x, y, size * CELL, size * CELL);
        ctx.globalAlpha = 0.22;
        ctx.fillStyle = ok ? PHOS : ALERT;
        ctx.fillRect(x + LINE, y + LINE, size * CELL - 2 * LINE, size * CELL - 2 * LINE);
        ctx.globalAlpha = 1;
        this.frameRect(x, y, size * CELL, size * CELL, ok ? PHOS : ALERT);
      }
    } else if (scene.hover) {
      const under = facilityAt(world, scene.hover.x, scene.hover.y);
      if (under && under.id !== scene.picked) {
        const size = FACILITIES[under.kind].size * CELL;
        this.frameRect(PAD + under.x * CELL, PAD + under.y * CELL, size, size, '#5a9469');
      }
    }

    const picked = here(world).facilities.find((f) => f.id === scene.picked);
    if (picked) {
      const size = FACILITIES[picked.kind].size * CELL;
      const out = Math.floor(scene.time * 2) % 2;
      this.brackets(PAD + picked.x * CELL - out, PAD + picked.y * CELL - out, size + out * 2, size + out * 2, AMBER, 7);
    }
  }
}
