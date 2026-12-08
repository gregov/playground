import { bass, hat, kick, lead, pad, pluck, snare, tick } from './synth';

/**
 * The soundtrack: short loops played by a step sequencer, sixteen steps to the bar.
 *
 * Lines are strings with one character per step, repeated every bar:
 * - drums: 'x' a hit, 'o' a soft hit, '.' nothing;
 * - bass: '0' the chord's root, '5' its fifth, '8' its octave, '-' holds the note before, '.' rests;
 * - arpeggio: a digit picks a note of the chord, counting up through the octaves (0 is the lowest).
 * A melody is written bar by bar as "note:steps" pairs, such as "A5:4 F#5:2"; "-" is a rest.
 */

export type TrackId = 'menu' | 'match' | 'timeout';

interface Chord {
  /** The bass note, as a MIDI number. */
  root: number;
  /** The chord, low to high, as MIDI numbers. */
  notes: number[];
}

interface ToneLine {
  line: string;
  level: number;
  /** Semitones added to every note. */
  shift?: number;
  /** Extra level added in proportion to the intensity (0 to 1). */
  hot?: number;
}

export interface TrackDef {
  bpm: number;
  chords: Chord[];
  bass?: ToneLine;
  arp?: ToneLine;
  pad?: { level: number; cutoff: number };
  kick?: ToneLine;
  snare?: ToneLine;
  hat?: ToneLine;
  /** Hats that only play as the intensity rises. */
  hotHat?: ToneLine;
  /** A clock: 'x' a high tick, 'o' a low one. */
  tick?: ToneLine;
  /** One entry per bar; an empty string leaves the bar to the band. */
  melody?: { bars: string[]; level: number };
}

const chord = (root: number, ...notes: number[]): Chord => ({ root, notes });

export const TRACKS: Record<TrackId, TrackDef> = {
  // Warm and unhurried, in D major: the gym before anyone arrives.
  menu: {
    bpm: 92,
    chords: [chord(50, 62, 66, 69, 73), chord(47, 59, 62, 66, 69), chord(43, 55, 59, 62, 66), chord(45, 57, 61, 64, 67)],
    bass: { line: '0-----0---5-----', level: 0.2 },
    arp: { line: '0.2.3.2.1.2.3.2.', level: 0.06, shift: 12 },
    pad: { level: 0.022, cutoff: 1100 },
    kick: { line: 'x.........x.....', level: 0.3 },
    snare: { line: '....o.......o...', level: 0.1 },
    hat: { line: '..o...o...o...o.', level: 0.05 },
    melody: {
      level: 0.055,
      bars: ['', '', '', '', 'A5:4 F#5:2 E5:2 F#5:6 -:2', 'D5:4 F#5:2 A5:2 B5:6 -:2', 'D6:4 B5:2 A5:2 F#5:4 D5:4', 'E5:6 C#5:2 E5:4 -:4'],
    },
  },
  // Match day, in A minor: steady drive, and more of it as the tension climbs.
  match: {
    bpm: 120,
    chords: [
      chord(45, 57, 60, 64),
      chord(41, 57, 60, 65),
      chord(48, 55, 60, 64),
      chord(43, 55, 59, 62),
      chord(45, 57, 60, 64),
      chord(41, 57, 60, 65),
      chord(48, 55, 60, 64),
      chord(40, 56, 59, 64),
    ],
    bass: { line: '0-0-0-0-0-0-8-5-', level: 0.19 },
    arp: { line: '0.1.2.1.3.1.2.1.', level: 0.035, shift: 12, hot: 0.045 },
    pad: { level: 0.014, cutoff: 900 },
    kick: { line: 'x...x...x...x...', level: 0.34 },
    snare: { line: '....x.......x...', level: 0.13 },
    hat: { line: '..o...o...o...o.', level: 0.06 },
    hotHat: { line: 'x.x.x.x.x.x.x.xx', level: 0, hot: 0.045 },
  },
  // The timeout, in D minor: a slow heartbeat and the clock running.
  timeout: {
    bpm: 72,
    chords: [chord(38, 62, 65, 69), chord(46, 58, 62, 65), chord(43, 55, 58, 62), chord(45, 57, 61, 64)],
    bass: { line: '0---------------', level: 0.15 },
    arp: { line: '0.......2.....1.', level: 0.045, shift: 12 },
    pad: { level: 0.024, cutoff: 760 },
    kick: { line: 'x..o............', level: 0.32 },
    tick: { line: 'x...o...x...o...', level: 0.045 },
  },
};

const NOTE = /^([A-G])(#|b)?(-?\d)$/;
const PITCH: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

function parseNote(name: string): number | null {
  const m = NOTE.exec(name);
  if (!m) return null;
  return 12 * (Number(m[3]) + 1) + PITCH[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
}

/** A melody bar as [step, note, length in steps]. Parsed once per track. */
const parsedBars = new WeakMap<TrackDef, [number, number, number][][]>();

function melodyBars(track: TrackDef): [number, number, number][][] {
  let bars = parsedBars.get(track);
  if (!bars) {
    bars = (track.melody?.bars ?? []).map((bar) => {
      const notes: [number, number, number][] = [];
      let step = 0;
      for (const token of bar.split(/\s+/).filter(Boolean)) {
        const [name, steps] = token.split(':');
        const length = Number(steps) || 1;
        const note = parseNote(name);
        if (note !== null) notes.push([step, note, length]);
        step += length;
      }
      return notes;
    });
    parsedBars.set(track, bars);
  }
  return bars;
}

/** How many steps a note at `step` lasts: itself plus every '-' after it. */
function held(line: string, step: number): number {
  let n = 1;
  while (step + n < line.length && line[step + n] === '-') n++;
  return n;
}

const hit = (char: string | undefined): number => (char === 'x' ? 1 : char === 'o' ? 0.55 : 0);

/** The number of bars before the music repeats. */
export function loopBars(track: TrackDef): number {
  return Math.max(track.chords.length, track.melody?.bars.length ?? 0);
}

/** Schedule everything that sounds on one step of the loop. */
export function playStep(ctx: BaseAudioContext, out: AudioNode, track: TrackDef, step: number, t: number, intensity: number): void {
  const stepDur = 60 / track.bpm / 4;
  const inBar = step % 16;
  const bar = Math.floor(step / 16) % loopBars(track);
  const ch = track.chords[bar % track.chords.length];

  if (inBar === 0 && track.pad) pad(ctx, out, t, ch.notes, stepDur * 16, track.pad.level, track.pad.cutoff);

  if (track.bass) {
    const c = track.bass.line[inBar];
    const offset = c === '0' ? 0 : c === '5' ? 7 : c === '8' ? 12 : null;
    if (offset !== null) bass(ctx, out, t, ch.root + offset, held(track.bass.line, inBar) * stepDur * 0.95, track.bass.level);
  }

  if (track.arp) {
    const c = track.arp.line[inBar];
    if (c >= '0' && c <= '9') {
      const i = Number(c);
      const n = ch.notes.length;
      const note = ch.notes[i % n] + 12 * Math.floor(i / n) + (track.arp.shift ?? 0);
      const level = track.arp.level + (track.arp.hot ?? 0) * intensity;
      if (level > 0.002) pluck(ctx, out, t, note, stepDur * 2.5, level, 1800 + 1600 * intensity);
    }
  }

  const drum = (line: ToneLine | undefined, play: (level: number, char: string) => void): void => {
    if (!line) return;
    const char = line.line[inBar];
    const level = (line.level + (line.hot ?? 0) * intensity) * hit(char);
    if (level > 0.002) play(level, char);
  };
  drum(track.kick, (level) => kick(ctx, out, t, level));
  drum(track.snare, (level) => snare(ctx, out, t, level));
  drum(track.hat, (level) => hat(ctx, out, t, level));
  drum(track.hotHat, (level) => hat(ctx, out, t, level));
  drum(track.tick, (_level, char) => tick(ctx, out, t, track.tick!.level, char === 'x'));

  if (track.melody) {
    for (const [at, note, length] of melodyBars(track)[bar] ?? []) {
      if (at === inBar) lead(ctx, out, t, note, length * stepDur * 0.92, track.melody.level);
    }
  }
}

/** Plays one track live, a little ahead of the clock, until stopped. */
export class MusicPlayer {
  readonly out: GainNode;
  intensity = 0;
  private step = 0;
  private next: number;
  private readonly timer: number;
  private stopped = false;

  constructor(
    private readonly ctx: AudioContext,
    destination: AudioNode,
    readonly id: TrackId,
  ) {
    this.out = ctx.createGain();
    this.out.gain.setValueAtTime(0.0001, ctx.currentTime);
    this.out.gain.exponentialRampToValueAtTime(1, ctx.currentTime + 0.9);
    this.out.connect(destination);
    this.next = ctx.currentTime + 0.08;
    this.timer = window.setInterval(() => this.pump(), 30);
    this.pump();
  }

  private pump(): void {
    if (this.stopped) return;
    const track = TRACKS[this.id];
    const stepDur = 60 / track.bpm / 4;
    const now = this.ctx.currentTime;
    // After the tab slept, don't try to catch up on every missed step: start again from now.
    if (this.next < now - 0.25) this.next = now + 0.05;
    while (this.next < now + 0.16) {
      playStep(this.ctx, this.out, track, this.step, this.next, this.intensity);
      this.step = (this.step + 1) % (loopBars(track) * 16);
      this.next += stepDur;
    }
  }

  stop(fade = 0.7): void {
    if (this.stopped) return;
    this.stopped = true;
    window.clearInterval(this.timer);
    const now = this.ctx.currentTime;
    this.out.gain.cancelScheduledValues(now);
    this.out.gain.setValueAtTime(Math.max(0.0001, this.out.gain.value), now);
    this.out.gain.exponentialRampToValueAtTime(0.0001, now + fade);
    window.setTimeout(() => this.out.disconnect(), (fade + 1) * 1000);
  }
}
