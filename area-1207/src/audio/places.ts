/* The sound of each place, under everything else. On the map, the wind; in the base, the air in the vents, and the
 * workshop when it has work. On the ground, the ground itself: its wind, its birds by day and its insects at night,
 * a town's traffic and dogs and, when the town is under attack, its sirens; under it, their outpost, dripping and
 * throbbing in their tuning. A place is a bed: layers that never stop, and calls that come now and then. Going from
 * one place to another fades one bed into the next. */

import type { Mission } from '../state/types.ts';
import type { Terrain } from '../engine/mapgen.ts';
import { F, O } from '../engine/tiles.ts';
import { theirs, type Synth } from './synth.ts';

export type Place =
  | { kind: 'map' }
  | { kind: 'base'; busy: boolean }
  | { kind: 'ground'; terrain: Terrain; night: boolean; terror: boolean }
  | { kind: 'outpost' };

/** Where a mission is, as far as its sound goes. The mission keeps no note of its terrain, but its map shows it:
 *  only a town has roads, and of the open ground only the desert has sand, the snow snow, the mountains scree
 *  without either, the jungle palms and the forest undergrowth. */
export function placeOf(mission: Mission): Place {
  if (mission.kind === 'outpost') return { kind: 'outpost' };
  if (mission.kind === 'defence') return { kind: 'base', busy: false };
  const { map } = mission;
  const floors = new Set(map.floor);
  const terrain: Terrain = floors.has(F.Road) ? 'town' : floors.has(F.Sand) ? 'desert' : floors.has(F.Snow) ? 'snow'
    : floors.has(F.Scree) ? 'mountains' : map.obj.includes(O.Palm) ? 'jungle' : floors.has(F.Leaves) ? 'forest' : 'farmland';
  return { kind: 'ground', terrain, night: !!map.night, terror: mission.kind === 'terror' };
}

/** Two places with the same key sound the same. */
export function placeKey(place: Place): string {
  if (place.kind === 'base') return `base:${place.busy ? 'busy' : 'quiet'}`;
  if (place.kind === 'ground') return `${place.terrain}:${place.night ? 'night' : 'day'}${place.terror ? ':terror' : ''}`;
  return place.kind;
}

/** Something heard now and then: every so many seconds, between two numbers. */
interface Call {
  every: readonly [number, number];
  wait: number;
  play: (at: number) => void;
}

export interface Bed {
  key: string;
  /** Everything in the bed goes out through it, to be faded together. */
  out: GainNode;
  /** What keeps it sounding: stopped when it is let go. */
  running: AudioScheduledSourceNode[];
  calls: Call[];
}

const between = (lo: number, hi: number): number => lo + Math.random() * (hi - lo);
const count = (lo: number, hi: number): number => lo + Math.floor(Math.random() * (hi - lo + 1));

/** What a bed is put together with. */
interface Kit {
  s: Synth;
  /** Where what is close goes. */
  out: GainNode;
  /** Where what is far off goes: through a lowpass, one for each cutoff. */
  far(cutoff: number): AudioNode;
  keep(running: AudioScheduledSourceNode[]): void;
  every(lo: number, hi: number, play: (at: number) => void): void;
}

/** Builds the bed for a place, silent, and fades it in. null if there is no sound. */
export function makeBed(s: Synth, place: Place): Bed | null {
  const out = s.bus(0);
  if (!out) return null;
  const bed: Bed = { key: placeKey(place), out, running: [], calls: [] };
  const muffles = new Map<number, AudioNode>();
  const kit: Kit = {
    s,
    out,
    far: (cutoff) => {
      if (!muffles.has(cutoff)) muffles.set(cutoff, s.muffle(out, cutoff)!);
      return muffles.get(cutoff)!;
    },
    keep: (running) => bed.running.push(...running),
    // the first of each comes some way into the wait, so that they do not all come at once
    every: (lo, hi, play) => bed.calls.push({ every: [lo, hi], wait: between(0.2, hi), play }),
  };
  if (place.kind === 'map') mapBed(kit);
  else if (place.kind === 'base') baseBed(kit, place.busy);
  else if (place.kind === 'outpost') outpostBed(kit);
  else GROUND[place.terrain](kit, place.night, place.terror);
  out.gain.setTargetAtTime(1, s.now, 0.6);
  return bed;
}

/** Lets a bed go: it fades out, and what keeps it sounding stops once it has. */
export function dropBed(s: Synth, bed: Bed): void {
  bed.out.gain.setTargetAtTime(0, s.now, 0.5);
  for (const running of bed.running) running.stop(s.now + 3);
  bed.calls = [];
  setTimeout(() => bed.out.disconnect(), 4000);
}

/** Time passes in a place: what is due is heard, `at` seconds from now. */
export function runBed(bed: Bed, dt: number, at = 0): void {
  for (const call of bed.calls) {
    call.wait -= dt;
    if (call.wait > 0) continue;
    call.play(at);
    call.wait = between(call.every[0], call.every[1]);
  }
}

/* ---------- the places ---------- */

/** The map and the title: the wind that has always been there, rising and falling slowly; and under it, deeper than
 *  the music goes, a drone on A, the note the tune never comes home from, the size of the world. */
function mapBed(k: Kit): void {
  k.keep(k.s.loopNoise(k.out, 'bandpass', 420, 0.6, 0.045, { cutoff: 180, rate: 0.11 }));
  // a triangle at 55 Hz, its pitch drifting a few cents over a minute or so, and its lowpass letting the overtones
  // in and shutting them out again over most of one: E and C sharp above the A, the chord the title waits on
  k.keep(k.s.loopDrone(k.out, 'triangle', 55, 0.08, { drift: 0.25, driftRate: 0.012, cutoff: 150, open: 100, openRate: 0.018, q: 2 }));
}

/** The base: air in the vents, a fan somewhere, the mains; a door now and then; and, when the workshop has work,
 *  the workshop through the rock. */
function baseBed(k: Kit, busy: boolean): void {
  const { s } = k;
  const wall = k.far(2200);
  k.keep(s.loopNoise(k.out, 'lowpass', 260, 0.7, 0.05, { cutoff: 40, rate: 0.05 }));
  k.keep(s.loopNoise(k.out, 'bandpass', 950, 12, 0.02, { cutoff: 12, rate: 0.3 }));
  k.keep(s.loopTone(k.out, 'sine', 100, 0.008));
  k.keep(s.loopTone(k.out, 'sine', 200, 0.004));
  k.every(14, 30, (at) => {
    s.noise('bandpass', 500, 250, 0.2, 0.06, at, 5, wall);
    s.tone('sine', 120, 70, 0.08, 0.1, at + 0.18, wall);
  });
  if (!busy) return;
  // a press coming down
  k.every(2.5, 5, (at) => {
    s.noise('lowpass', 420, 90, 0.25, 0.1, at, 1, wall);
    s.tone('sine', 70, 48, 0.22, 0.08, at, wall);
  });
  // a ratchet
  k.every(4, 9, (at) => {
    const n = count(6, 10);
    for (let i = 0; i < n; i++) s.noise('bandpass', 2000, 1600, 0.012, 0.09, at + i * 0.028, 4, wall);
  });
  // air let out of a line
  k.every(6, 12, (at) => s.shapedNoise('highpass', [[0, 3200], [0.5, 2400]], [[0, 0], [0.04, 0.05], [0.5, 0]], at, 1, wall));
}

/** Their outpost, under the ground: the rock's deep rumble, a throb in their tuning, water dripping and echoing, and
 *  something of theirs groaning far off. */
function outpostBed(k: Kit): void {
  const { s } = k;
  k.keep(s.loopNoise(k.out, 'lowpass', 120, 0.7, 0.055, { cutoff: 30, rate: 0.04 }));
  k.keep(s.loopTone(k.out, 'sine', theirs(110, 0), 0.02, [1.3, 0.6]));
  k.keep(s.loopTone(k.out, 'sine', theirs(110, 4), 0.014, [0.9, 0.7]));
  k.every(1.5, 4, (at) => drip(k, at));
  k.every(10, 20, (at) => {
    s.shaped('sawtooth', [[0, theirs(73, 0)], [1.5, theirs(73, -1)]], [[0, 0], [0.5, 0.015], [1.5, 0]], at, 300, k.out);
  });
}

/** The ground, by its terrain, by day or at night, and a town under attack. */
const GROUND: Record<Terrain, (k: Kit, night: boolean, terror: boolean) => void> = {
  farmland: (k, night) => {
    wind(k, 500, 0.5, night ? 0.022 : 0.032, 0.09);
    if (night) crickets(k, [4300, 4700, 5100]);
    else {
      k.every(1.5, 4, (at) => larks(k, at));
      k.every(6, 14, (at) => twoNotes(k, at));
    }
  },

  forest: (k, night) => {
    wind(k, 380, 0.6, 0.028, 0.08);
    // the wind in the pines, high and swelling
    k.keep(k.s.loopNoise(k.out, 'bandpass', 1800, 0.5, 0.016, { cutoff: 300, rate: 0.05, swell: 0.8, swellRate: 0.06 }));
    k.every(8, 16, (at) => creak(k, at, 95));
    if (night) {
      k.every(7, 14, (at) => owl(k, at));
      crickets(k, [4500]);
    } else {
      k.every(3, 7, (at) => whistler(k, at));
      k.every(15, 30, (at) => woodpecker(k, at));
    }
  },

  jungle: (k, night) => {
    wind(k, 600, 0.4, 0.012, 0.05);
    // insects, buzzing, thicker at night
    k.keep(k.s.loopNoise(k.out, 'bandpass', 5600, 4, night ? 0.02 : 0.013, { flutter: [38, 0.8], swell: 0.5, swellRate: 0.04 }));
    if (night) k.keep(k.s.loopNoise(k.out, 'bandpass', 4200, 5, 0.012, { flutter: [27, 0.9], swell: 0.6, swellRate: 0.03 }));
    k.every(night ? 0.8 : 3, night ? 2.5 : 6, (at) => frog(k, at));
    if (night) k.every(1.2, 3, (at) => frog(k, at));
    else k.every(2, 5, (at) => trill(k, at));
  },

  desert: (k, night) => {
    // a dry wind, higher than elsewhere, with the sand hissing in it, and gusts
    k.keep(k.s.loopNoise(k.out, 'bandpass', 1200, 1.2, night ? 0.02 : 0.03, { cutoff: 300, rate: 0.07, swell: 0.7, swellRate: 0.04 }));
    k.keep(k.s.loopNoise(k.out, 'highpass', 5000, 0.7, 0.006, { swell: 0.7, swellRate: 0.05 }));
    k.every(6, 12, (at) => gust(k, at, 700, 1600, 0.06, 'bandpass'));
    if (night) crickets(k, [3800], [0.9, 1.6], 0.014);
  },

  snow: (k, night) => {
    // the wind low and muffled; a hiss of blown snow; ice or a branch creaking
    k.keep(k.s.loopNoise(k.out, 'lowpass', 300, 0.8, night ? 0.045 : 0.06, { cutoff: 80, rate: 0.05, swell: 0.6, swellRate: 0.03 }));
    k.every(7, 15, (at) => k.s.shapedNoise('highpass', [[0, 5000], [1.5, 4000]], [[0, 0], [0.6, 0.012], [1.5, 0]], at, 0.7, k.out));
    k.every(12, 25, (at) => creak(k, at, 180));
  },

  mountains: (k, night) => {
    k.keep(k.s.loopNoise(k.out, 'bandpass', 700, 0.8, 0.035, { cutoff: 250, rate: 0.1, swell: 0.9, swellRate: 0.06 }));
    // gusts, whistling over the rocks
    k.every(5, 10, (at) => {
      gust(k, at, 400, 1200, 0.07, 'lowpass');
      k.s.shapedNoise('bandpass', [[0, 900], [1, 1400], [2, 1000]], [[0, 0], [0.8, 0.03], [2, 0]], at, 9, k.out);
    });
    k.every(15, 30, (at) => pebbles(k, at));
    if (!night) k.every(20, 40, (at) => raptor(k, at));
  },

  town: (k, night, terror) => {
    // traffic, all of it far off; none moving when the town is under attack, only sirens
    k.keep(k.s.loopNoise(k.out, 'lowpass', 250, 0.7, terror ? 0.02 : night ? 0.025 : 0.05, { swell: 0.4, swellRate: 0.05 }));
    if (terror) k.every(5, 10, (at) => siren(k, at));
    else k.every(night ? 10 : 4, night ? 20 : 9, (at) => car(k, at));
    k.every(night ? 4 : 6, night ? 10 : 14, (at) => dog(k, at));
  },
};

/* ---------- what is heard in them ---------- */

function wind(k: Kit, centre: number, q: number, volume: number, rate: number): void {
  k.keep(k.s.loopNoise(k.out, 'bandpass', centre, q, volume, { cutoff: centre * 0.4, rate, swell: 0.4, swellRate: rate * 0.6 }));
}

/** Crickets, one at each pitch, each chirping in threes at its own pace. */
function crickets(k: Kit, pitches: readonly number[], every: readonly [number, number] = [0.45, 0.8], volume = 0.02): void {
  for (const f of pitches) {
    k.every(every[0], every[1], (at) => {
      for (let i = 0; i < 3; i++) k.s.tone('sine', f, f, 0.018, volume, at + i * 0.035, k.out);
    });
  }
}

/** A small bird's quick phrase: a few chirps, each sliding up and back. */
function larks(k: Kit, at: number): void {
  const f = between(2600, 3800);
  const gap = between(0.08, 0.13);
  const n = count(2, 5);
  for (let i = 0; i < n; i++) {
    const g = f * between(0.95, 1.08);
    k.s.shaped('sine', [[0, g], [0.03, g * 1.25], [0.07, g * 0.95]], [[0, 0], [0.01, 0.03], [0.07, 0]], at + i * gap, 0, k.out);
  }
}

/** A bird further off, calling two notes, the second lower. */
function twoNotes(k: Kit, at: number): void {
  const f = between(1100, 1500);
  const far = k.far(3000);
  k.s.shaped('sine', [[0, f], [0.18, f * 0.97]], [[0, 0], [0.03, 0.03], [0.18, 0]], at, 0, far);
  k.s.shaped('sine', [[0, f * 0.8], [0.25, f * 0.77]], [[0, 0], [0.03, 0.03], [0.25, 0]], at + 0.24, 0, far);
}

/** A forest bird's whistle, rising and falling, answered a little lower. */
function whistler(k: Kit, at: number): void {
  const f = between(1700, 2100);
  for (const [t, by] of [[0, 1], [0.45, 0.9]] as const) {
    k.s.shaped('sine', [[0, f * by], [0.15, f * by * 1.33], [0.3, f * by * 1.17]], [[0, 0], [0.05, 0.025], [0.3, 0]], at + t, 0, k.out);
  }
}

/** A woodpecker, drumming somewhere: a run of knocks, dying away. */
function woodpecker(k: Kit, at: number): void {
  const n = count(10, 14);
  for (let i = 0; i < n; i++) k.s.noise('bandpass', 900, 800, 0.02, 0.07 * (1 - (i / n) * 0.6), at + i * 0.045, 4, k.far(2500));
}

/** An owl: a short hoot, and a longer one. */
function owl(k: Kit, at: number): void {
  k.s.shaped('sine', [[0, 390], [0.3, 370]], [[0, 0], [0.08, 0.04], [0.35, 0]], at, 0, k.out);
  k.s.shaped('sine', [[0, 400], [0.5, 360]], [[0, 0], [0.1, 0.045], [0.6, 0]], at + 0.55, 0, k.out);
}

/** A frog: two or three croaks. */
function frog(k: Kit, at: number): void {
  const f = between(170, 320);
  const n = count(2, 3);
  for (let i = 0; i < n; i++) k.s.shaped('square', [[0, f], [0.05, f * 0.85]], [[0, 0], [0.008, 0.02], [0.05, 0]], at + i * 0.08, 900, k.out);
}

/** A jungle bird's trill: a quick warble, rising. */
function trill(k: Kit, at: number): void {
  const f = between(2000, 2800);
  k.s.sing({
    type: 'sine', pitch: [[0, f], [0.35, f * 1.2]], vibrato: { rate: [[0, 22], [0.35, 22]], depth: 250 },
    volume: [[0, 0], [0.03, 0.025], [0.3, 0.02], [0.38, 0]],
  }, at, k.out);
}

/** A gust of wind, rising and falling. */
function gust(k: Kit, at: number, lo: number, hi: number, volume: number, filter: BiquadFilterType): void {
  k.s.shapedNoise(filter, [[0, lo], [1.2, hi], [2.4, lo * 1.2]], [[0, 0], [1, volume], [2.4, 0]], at, 1, k.out);
}

/** Wood or ice under strain, creaking. */
function creak(k: Kit, at: number, f: number): void {
  k.s.shaped('sawtooth', [[0, f], [0.25, f * 1.25], [0.45, f * 1.1]], [[0, 0], [0.1, 0.02], [0.45, 0]], at, 900, k.out);
}

/** Stones coming loose somewhere up the slope and rattling down. */
function pebbles(k: Kit, at: number): void {
  const n = count(4, 7);
  let t = 0;
  for (let i = 0; i < n; i++) {
    k.s.noise('bandpass', 3000, 2200, 0.015, 0.06 * (1 - i / n), at + t, 3, k.far(5000));
    t += between(0.04, 0.12);
  }
}

/** A bird of prey, high and far off. */
function raptor(k: Kit, at: number): void {
  k.s.sing({
    type: 'sine', pitch: [[0, 2900], [0.1, 3100], [0.6, 2300]], vibrato: { rate: [[0, 9], [0.6, 9]], depth: 60 },
    volume: [[0, 0], [0.05, 0.02], [0.6, 0]],
  }, at, k.far(4000));
}

/** A car going by in the next street: its noise and its engine rising and falling as it passes. */
function car(k: Kit, at: number): void {
  k.s.shapedNoise('lowpass', [[0, 300], [1.4, 1100], [3, 300]], [[0, 0], [1.4, 0.05], [3, 0]], at, 1, k.out);
  k.s.shaped('sawtooth', [[0, 70], [1.4, 85], [3, 60]], [[0, 0], [1.4, 0.012], [3, 0]], at, 400, k.out);
}

/** A dog barking, once or a few times, some streets away. */
function dog(k: Kit, at: number): void {
  const far = k.far(1800);
  const f = between(420, 540);
  const n = count(1, 3);
  for (let i = 0; i < n; i++) {
    k.s.noise('bandpass', 750, 500, 0.1, 0.08, at + i * 0.25, 2, far);
    k.s.tone('sawtooth', f, f * 0.7, 0.09, 0.03, at + i * 0.25, far);
  }
}

/** A siren across the town: a wail, or two tones. */
function siren(k: Kit, at: number): void {
  const far = k.far(2000);
  if (Math.random() < 0.5) {
    k.s.shaped('triangle', [[0, 650], [1.5, 950], [3, 650], [4.5, 950], [6, 650]], [[0, 0], [1, 0.035], [5, 0.035], [6, 0]], at, 0, far);
  } else {
    for (let i = 0; i < 8; i++) {
      const f = i % 2 === 0 ? 760 : 580;
      const v = 0.032 * Math.min(1, (8 - i) / 3);
      k.s.shaped('triangle', [[0, f], [0.5, f]], [[0, 0], [0.02, v], [0.48, v], [0.5, 0]], at + i * 0.5, 0, far);
    }
  }
}

/** A drop of water falling into a pool, with its echo off the rock. */
function drip(k: Kit, at: number): void {
  const f = between(1600, 2400);
  for (const [t, share] of [[0, 1], [0.13, 0.33], [0.27, 0.11]] as const) {
    k.s.shaped('sine', [[0, f], [0.06, f * 0.6]], [[0, 0], [0.005, 0.03 * share], [0.08, 0]], at + t, 0, k.out);
  }
}
