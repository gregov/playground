/* The sound effects: what happens, heard as it happens, played on the synth (synth.ts). Under them runs the sound of
 * the place the game is showing (places.ts), and on the ground the roar of fire in sight and the hum of their power
 * source near it. */

import type { WeaponId } from '../state/types.ts';
import type { Surface } from '../engine/tiles.ts';
import { Music } from './music.ts';
import { dropBed, makeBed, placeKey, runBed, type Bed, type Place } from './places.ts';
import { Synth, theirs, type Points } from './synth.ts';

export type { Place } from './places.ts';

/** The three kinds of them that have a voice. */
export type Them = 'skitter' | 'warder' | 'drifter';
/** What is heard from one of them: on coming into view, falling dead, being knocked out, coming round. */
export type Utterance = 'seen' | 'dies' | 'out' | 'wakes';

/** The most blips the motion sensor sounds out; past that, the log counts them. */
const MAX_BLIPS = 12;
/** Cells on fire in sight at which the fire is as loud as it gets. */
const LOUDEST_FIRE = 6;

export class Sfx extends Synth {
  /** The music: on the same audio context, with its own volume and its own switch. */
  readonly music = new Music();
  private stepCount = 0;
  /** The sound of the place on show. */
  private bed: Bed | null = null;
  /** The roar of fire in sight, made the first time there is any, and how loud it was last set. */
  private roar: GainNode | null = null;
  private roarLevel = 0;
  /** The hum of their power source, made the first time one is near, and how loud it was last set. */
  private hum: GainNode | null = null;
  private humLevel = 0;

  /** Call from a click or a key press: makes the audio context, unless both the sound and the music are off. */
  override unlock(): void {
    if (!this.enabled && !this.music.enabled) return;
    super.unlock();
    if (this.ctx && this.noiseBuffer) this.music.attach(this.ctx, this.noiseBuffer);
  }

  /** The place on show: called every frame by whichever screen it is. Going somewhere that sounds different fades
   *  the one into the other. */
  place(place: Place): void {
    if (!this.ctx) return;
    const key = placeKey(place);
    if (this.bed?.key === key) return;
    if (this.bed) dropBed(this, this.bed);
    this.bed = makeBed(this, place);
  }

  /** The game paused or going on: the effects, the place and the music fall silent together, and the music stands
   *  where it was until then. */
  override pause(on: boolean): void {
    super.pause(on);
    this.music.pause(on);
  }

  /** Time passing, every frame: what the place has to say now and then is said. Not while the game is paused. */
  tick(dt: number): void {
    if (this.paused) return;
    if (this.bed && this.enabled) runBed(this.bed, dt);
    this.music.tick();
  }

  /** Their power source, called every frame on the ground with how near it is: 1 beside it, 0 out of earshot or
   *  when there is none. A low chord in their tuning, and a fizz of current. */
  humming(nearness: number): void {
    if (!this.ctx) return;
    const level = Math.round(Math.max(0, Math.min(1, nearness)) * 20) / 20;
    if (!this.hum && level > 0) {
      this.hum = this.bus(0)!;
      this.loopTone(this.hum, 'triangle', theirs(98, 0), 0.5);
      this.loopTone(this.hum, 'sine', theirs(98, 5), 0.35, [0.4, 0.3]);
      this.loopTone(this.hum, 'sine', theirs(98, 16), 0.12, [0.23, 0.5]);
      this.loopNoise(this.hum, 'bandpass', 3100, 10, 0.25, { swell: 0.5, swellRate: 0.3 });
    }
    if (this.hum && level !== this.humLevel) {
      this.hum.gain.setTargetAtTime(level * 0.05, this.now, 0.5);
      this.humLevel = level;
    }
  }

  click(): void {
    this.tone('square', 660, 520, 0.05, 0.05);
  }

  select(): void {
    this.tone('square', 520, 520, 0.05, 0.06);
    this.tone('square', 780, 780, 0.07, 0.06, 0.06);
  }

  deny(): void {
    this.tone('sawtooth', 140, 90, 0.18, 0.09);
  }

  step(surface: Surface): void {
    const alt = this.stepCount++ % 2 === 0 ? 1 : 0.86;
    if (surface === 'soft') this.noise('lowpass', 900 * alt, 260, 0.09, 0.16);
    else if (surface === 'wood') {
      this.noise('bandpass', 520 * alt, 300, 0.07, 0.2, 0, 3);
      this.tone('sine', 150 * alt, 90, 0.07, 0.1);
    } else if (surface === 'metal') {
      this.tone('triangle', 420 * alt, 380, 0.09, 0.07);
      this.noise('highpass', 2600, 1800, 0.04, 0.07);
    } else this.noise('bandpass', 1400 * alt, 700, 0.06, 0.18, 0, 2);
  }

  /** A step through the open air in a flight suit: a soft rush of air, rising and falling, and no footfall. */
  hover(): void {
    const alt = this.stepCount++ % 2 === 0 ? 1 : 0.9;
    this.noise('bandpass', 380 * alt, 900 * alt, 0.32, 0.1, 0, 0.7);
    this.noise('bandpass', 900 * alt, 500 * alt, 0.2, 0.05, 0.12, 0.9);
  }

  turn(): void {
    this.noise('highpass', 3200, 2200, 0.05, 0.05);
  }

  kneel(down: boolean): void {
    this.noise('lowpass', down ? 500 : 300, down ? 160 : 600, 0.14, 0.2);
  }

  door(open: boolean, hatch: boolean): void {
    if (hatch) {
      this.tone('sawtooth', open ? 110 : 320, open ? 320 : 110, 0.32, 0.05);
      this.noise('bandpass', open ? 800 : 2400, open ? 2400 : 800, 0.32, 0.1, 0, 4);
      this.tone('sine', 70, 50, 0.12, 0.2, 0.3);
    } else {
      this.noise('bandpass', open ? 300 : 500, open ? 900 : 250, 0.2, 0.12, 0, 5);
      this.tone('sine', 120, 70, 0.08, 0.22, open ? 0.16 : 0.2);
    }
  }

  /** A clip out, a clip in. */
  reload(): void {
    this.noise('bandpass', 2600, 1800, 0.05, 0.25, 0, 4);
    this.noise('bandpass', 1900, 1400, 0.06, 0.3, 0.16, 4);
    this.tone('square', 420, 300, 0.04, 0.05, 0.18);
  }

  /** Something has arrived, or needs looking at. */
  ping(): void {
    this.tone('sine', 1180, 1180, 0.4, 0.05);
  }

  /** The motion sensor: a sweep, then a blip for each thing it picked up, in threes so they can be counted by
   *  ear; a low note if there was nothing. */
  scan(count: number): void {
    this.shaped('sine', [[0, 420], [0.3, 1250]], [[0, 0], [0.04, 0.05], [0.3, 0.05], [0.36, 0]]);
    this.noise('bandpass', 600, 3000, 0.32, 0.05, 0, 3);
    if (count === 0) this.tone('sine', 520, 500, 0.3, 0.06, 0.45);
    for (let i = 0; i < Math.min(count, MAX_BLIPS); i++) {
      this.tone('sine', 1760, 1760, 0.06, 0.09, 0.5 + i * 0.12 + Math.floor(i / 3) * 0.1);
    }
  }

  /** A radar in the base, its sweep come round: a soft note, if there is a radar whose sweep is drawn, and then a
   *  blip for each contact in reach, high and short, in threes as the motion sensor's are. */
  radar(contacts: number, sweep: boolean): void {
    if (sweep) this.tone('sine', 880, 880, 0.08, 0.02);
    for (let i = 0; i < Math.min(contacts, MAX_BLIPS); i++) {
      this.tone('sine', 1760, 1760, 0.05, 0.03, 0.22 + i * 0.12 + Math.floor(i / 3) * 0.1);
    }
  }

  /** The deep radar's pulse running out: low, quiet, falling a little. */
  radarPulse(): void {
    this.shaped('sine', [[0, 330], [0.45, 290]], [[0, 0], [0.02, 0.014], [0.45, 0]]);
  }

  shot(weapon: WeaponId): void {
    if (weapon === 'carbine' || weapon === 'sidearm') {
      const small = weapon === 'sidearm';
      this.noise('lowpass', small ? 4200 : 3200, 500, small ? 0.09 : 0.13, small ? 0.38 : 0.5);
      this.tone('square', small ? 260 : 190, 55, small ? 0.07 : 0.1, 0.14);
    } else if (weapon === 'heavyGun') {
      // a deep bark
      this.noise('lowpass', 2200, 180, 0.32, 0.75);
      this.tone('square', 110, 38, 0.22, 0.2);
    } else if (weapon === 'launcher') {
      // the rocket leaving: a whoosh that falls away
      this.noise('bandpass', 1600, 400, 0.55, 0.4, 0, 1.5);
      this.tone('sawtooth', 300, 90, 0.4, 0.06);
    } else if (weapon === 'needler') {
      this.tone('sawtooth', 2100, 700, 0.08, 0.07);
      this.noise('highpass', 5200, 3000, 0.05, 0.1);
    } else if (weapon === 'beamer') {
      // a charge that rises, and a crack
      this.tone('sine', 520, 1900, 0.06, 0.09);
      this.tone('square', 1500, 420, 0.14, 0.06, 0.05);
      this.noise('highpass', 6000, 2600, 0.06, 0.16, 0.05);
    } else {
      this.tone('sine', 240, 960, 0.2, 0.13);
      this.tone('sawtooth', 120, 50, 0.26, 0.09);
      this.noise('bandpass', 900, 2600, 0.2, 0.08, 0, 3);
    }
  }

  /** Something leaving the hand: a grunt of effort and the air it goes through. */
  toss(): void {
    this.noise('bandpass', 700, 1400, 0.22, 0.12, 0, 2);
    this.tone('sine', 180, 140, 0.08, 0.06);
  }

  /** A grenade going off: a crack, a deep thump, and what it throws about. The music ducks under it. */
  blast(): void {
    this.music.duck();
    this.noise('lowpass', 5000, 200, 0.7, 0.75);
    this.tone('sine', 120, 32, 0.6, 0.5);
    this.tone('square', 70, 30, 0.3, 0.12);
    this.noise('bandpass', 2400, 600, 0.5, 0.18, 0.08, 1.5);
  }

  /** A smoke grenade going off: a muffled pop, then a long hiss. */
  smoke(): void {
    this.noise('lowpass', 1100, 220, 0.09, 0.22);
    this.shapedNoise('bandpass', [[0, 3600], [1.6, 1500]], [[0, 0], [0.12, 0.13], [0.9, 0.1], [1.6, 0]], 0.04, 0.8);
  }

  /** A fire grenade going off: a rush of air drawn in, and a low whoomph. What burns after it is burning(). */
  ignite(): void {
    this.music.duck(0.5);
    this.shapedNoise('lowpass', [[0, 180], [0.12, 1500], [0.75, 260]], [[0, 0], [0.1, 0.45], [0.75, 0]]);
    this.tone('sine', 95, 42, 0.45, 0.3, 0.04);
  }

  /** Fire in sight. Called every frame with how many cells of it there are (0 when there is none, or the
   *  mission is left): a low roar that grows with it, and crackles at random. */
  burning(cells: number, dt: number): void {
    if (!this.ctx) return;
    const level = Math.min(1, cells / LOUDEST_FIRE);
    if (!this.roar && level > 0) {
      this.roar = this.bus(0)!;
      // the flames lick: the roar's colour sways
      this.loopNoise(this.roar, 'lowpass', 320, 0.7, 1, { cutoff: 110, rate: 0.7 });
    }
    if (this.roar && level !== this.roarLevel) {
      this.roar.gain.setTargetAtTime(level * 0.16, this.now, 0.4);
      this.roarLevel = level;
    }
    if (level > 0 && Math.random() < dt * (3 + 14 * level)) this.crackle();
  }

  /** One crackle of something burning: mostly a sharp tick, now and then a pop. */
  private crackle(delay = 0): void {
    if (Math.random() < 0.8) {
      this.noise('highpass', 2200 + Math.random() * 3800, 1500, 0.012 + Math.random() * 0.03, 0.05 + Math.random() * 0.12, delay, 0.7);
    } else {
      this.noise('bandpass', 700 + Math.random() * 500, 300, 0.05, 0.14, delay, 2);
    }
  }

  /** A shot arriving: in a body, on something that holds, or through something that does not. */
  impact(kind: 'body' | 'hard' | 'smash'): void {
    if (kind === 'body') {
      this.noise('lowpass', 700, 180, 0.12, 0.3);
      this.tone('sine', 110, 60, 0.1, 0.18);
    } else if (kind === 'hard') {
      this.noise('bandpass', 2400, 1200, 0.05, 0.12, 0, 4);
    } else {
      this.noise('highpass', 1800, 600, 0.3, 0.22);
      this.noise('bandpass', 500, 200, 0.22, 0.2, 0.03, 2);
    }
  }

  death(ours: boolean): void {
    if (ours) [330, 247, 185].forEach((f, i) => this.tone('triangle', f, f * 0.94, 0.3, 0.1, i * 0.16));
    else {
      this.tone('sawtooth', 520, 70, 0.5, 0.08);
      this.noise('bandpass', 1600, 300, 0.4, 0.1, 0, 3);
    }
  }

  /** One of them, heard: each kind has its own voice, pitched in their tuning. */
  voice(kind: Them, what: Utterance): void {
    if (kind === 'skitter') this.skitter(what);
    else if (kind === 'warder') this.warder(what);
    else this.drifter(what);
  }

  /** The skitter, low and quick and frail: it chitters, in quick high clicks. */
  private skitter(what: Utterance): void {
    // clicks at the times given, their pitch going from one to the other, as loud as `volume` and then dying away
    const clicks = (times: readonly number[], from: number, to: number, volume: number, fade = 0): void => {
      times.forEach((t, i) => {
        const share = i / Math.max(1, times.length - 1);
        const f = from * (to / from) ** share * (0.9 + Math.random() * 0.2);
        this.noise('bandpass', f, f * 0.8, 0.012, volume * (1 - fade * share), t, 6);
      });
    };
    const run = (n: number, gap: (i: number) => number): number[] => {
      const times: number[] = [];
      for (let i = 0, t = 0; i < n; i++, t += gap(i)) times.push(t);
      return times;
    };
    if (what === 'seen') {
      clicks(run(10, () => 0.018 + Math.random() * 0.01), 5200, 4200, 0.26);
      this.shaped('sine', [[0, theirs(2600, 0)], [0.06, theirs(2600, 3)]], [[0, 0], [0.01, 0.04], [0.07, 0]], 0.25);
    } else if (what === 'dies') {
      // the chitter slows and falls, under a squeal going down
      clicks(run(12, (i) => 0.02 * (1 + i * 0.25)), 5000, 1500, 0.24, 0.7);
      this.shaped('sine', [[0, theirs(3000, 0)], [0.35, theirs(3000, -22)]], [[0, 0], [0.02, 0.05], [0.35, 0]], 0.05);
      this.fall(0.4, 0.5);
    } else if (what === 'out') {
      clicks([0, 0.07, 0.17, 0.31], 3500, 2000, 0.22, 0.5);
      this.noise('lowpass', 1200, 300, 0.35, 0.08, 0.35);
    } else {
      clicks(run(6, (i) => 0.08 - i * 0.01), 2500, 5000, 0.3);
    }
  }

  /** The warder, tall and slow and armoured: a low drone through a vowel that slowly changes, and a second drone
   *  an interval of theirs above it. It goes down with a clank of armour. */
  private warder(what: Utterance): void {
    const f0 = theirs(82, 0);
    const second = theirs(82, 6);
    // the vowel goes from something like "oo" (300, 870) to "ah" (700, 1100), or back
    const oo = [300, 870] as const;
    const ah = [700, 1100] as const;
    const vowel = (points: readonly (readonly [number, readonly [number, number]])[]): [Points, Points] =>
      [points.map(([t, v]) => [t, v[0]] as const), points.map(([t, v]) => [t, v[1]] as const)];
    const sing = (pitch: Points, volume: Points, path: readonly (readonly [number, readonly [number, number]])[]): void => {
      this.sing({ type: 'sawtooth', pitch, volume, vowel: vowel(path), q: 7 });
      this.sing({
        type: 'sawtooth', pitch: pitch.map(([t, f]) => [t, f * (second / f0)] as const),
        volume: volume.map(([t, v]) => [t, v * 0.5] as const), vowel: vowel(path), q: 7,
      });
    };
    if (what === 'seen') {
      sing([[0, f0], [0.9, f0 * 0.95]], [[0, 0], [0.15, 0.38], [0.7, 0.34], [0.95, 0]], [[0, oo], [0.45, ah], [0.9, oo]]);
    } else if (what === 'dies') {
      sing([[0, f0], [1.1, f0 * 0.55]], [[0, 0], [0.1, 0.38], [0.8, 0.26], [1.1, 0]], [[0, ah], [1.1, oo]]);
      this.tone('triangle', 420, 380, 0.25, 0.06, 0.95);
      this.noise('bandpass', 2400, 1500, 0.12, 0.12, 0.95, 4);
      this.fall(0.95, 1);
    } else if (what === 'out') {
      sing([[0, f0], [0.7, f0 * 0.7]], [[0, 0], [0.1, 0.3], [0.7, 0]], [[0, ah], [0.7, oo]]);
      this.fall(0.65, 0.8);
    } else {
      sing([[0, f0 * 0.7], [0.6, f0]], [[0, 0], [0.5, 0.3], [0.7, 0]], [[0, oo], [0.7, ah]]);
    }
  }

  /** The drifter, hanging in the air: a hum that wavers, sliding up and down as it moves. Shot down, it falls. */
  private drifter(what: Utterance): void {
    const base = theirs(220, 0);
    const hum = (pitch: Points, rate: Points, volume: Points, delay = 0): void => {
      this.sing({ type: 'triangle', pitch, volume, vibrato: { rate, depth: 7 } }, delay);
      // an overtone of theirs above it, thin
      this.sing({
        type: 'sine', pitch: pitch.map(([t, f]) => [t, theirs(f, 18)] as const), volume: volume.map(([t, v]) => [t, v * 0.3] as const),
        vibrato: { rate, depth: 12 },
      }, delay);
    };
    if (what === 'seen') {
      hum([[0, base], [0.6, theirs(base, 4)], [0.85, theirs(base, 3)]], [[0, 6], [0.85, 6]], [[0, 0], [0.15, 0.06], [0.6, 0.05], [0.85, 0]]);
    } else if (what === 'dies') {
      // the waver quickens as it drops
      hum([[0, theirs(base, 4)], [0.7, 60]], [[0, 6], [0.7, 18]], [[0, 0], [0.05, 0.06], [0.7, 0]]);
      this.fall(0.7, 0.7);
    } else if (what === 'out') {
      hum([[0, base], [0.9, base * 0.55]], [[0, 6], [0.9, 2]], [[0, 0], [0.05, 0.05], [0.9, 0]]);
      this.fall(0.85, 0.5);
    } else {
      hum([[0, base * 0.55], [0.6, base]], [[0, 2], [0.6, 6]], [[0, 0], [0.4, 0.05], [0.7, 0]]);
    }
  }

  /** A drifter moving: its hum slides a step or two of their tuning up or down. Instead of footsteps. */
  drift(): void {
    const from = theirs(220, Math.floor(Math.random() * 5) - 2);
    const to = theirs(from, Math.random() < 0.5 ? -2 : 2);
    this.sing({ type: 'triangle', pitch: [[0, from], [0.3, to]], volume: [[0, 0], [0.05, 0.025], [0.3, 0]], vibrato: { rate: [[0, 6], [0.3, 6]], depth: 5 } });
  }

  /** A body hitting the floor: a thud, heavier with `weight` (0 to 1). */
  private fall(delay: number, weight: number): void {
    this.noise('lowpass', 400 + 200 * weight, 80, 0.25, 0.15 + 0.15 * weight, delay);
    this.tone('sine', 80 - 15 * weight, 45, 0.22, 0.1 + 0.15 * weight, delay);
  }

  /** A hostile has come into view; on the map, something worth a look. */
  alert(): void {
    this.tone('square', 880, 880, 0.07, 0.07);
    this.tone('square', 1175, 1175, 0.12, 0.07, 0.09);
  }

  /** On the map, something that needs seeing to now: three notes going up, twice. */
  urgent(): void {
    for (const at of [0, 0.42]) {
      [784, 988, 1319].forEach((f, i) => this.tone('square', f, f, 0.09, 0.07, at + i * 0.1));
    }
  }

  /** On the map, the worst news: a klaxon, wailing up twice. */
  alarm(): void {
    for (const at of [0, 0.8]) {
      this.shaped('sawtooth', [[0, 200], [0.45, 400], [0.68, 400]], [[0, 0], [0.03, 0.06], [0.6, 0.06], [0.68, 0]], at, 1600);
      this.shaped('square', [[0, 201.5], [0.45, 403], [0.68, 403]], [[0, 0], [0.03, 0.035], [0.6, 0.035], [0.68, 0]], at, 1600);
    }
  }

  panic(): void {
    this.tone('sawtooth', 300, 620, 0.25, 0.07);
    this.tone('sawtooth', 620, 300, 0.25, 0.07, 0.25);
  }

  /** A mind pushing at another: pairs of tones a few beats apart, swelling together. A push that works falls
   *  away into the other mind; one that is pushed back stops short, with a snap. */
  psi(success: boolean): void {
    const swell = 0.7;
    const end = success ? swell + 0.6 : swell + 0.015;
    for (const [f, v] of [[196, 0.065], [199.5, 0.065], [588, 0.025], [594, 0.025]] as const) {
      const pitch: Points = success ? [[0, f], [swell, f * 1.06], [end, f * 0.6]] : [[0, f], [swell, f * 1.06]];
      this.shaped('sine', pitch, [[0, 0], [swell, v], [end, 0]]);
    }
    if (!success) this.noise('highpass', 3200, 1800, 0.05, 0.16, swell);
  }

  /** The turn passes to the other side. */
  hostileTurn(): void {
    this.tone('sawtooth', 82, 62, 0.9, 0.09);
    this.tone('sine', 123, 92, 0.9, 0.08);
  }

  outcome(won: boolean): void {
    const notes = won ? [392, 523, 659, 784, 1047] : [392, 349, 294, 247, 196];
    notes.forEach((f, i) => this.tone('triangle', f, f, 0.34, 0.1, i * 0.15));
  }

  objective(): void {
    [523, 659, 784].forEach((f, i) => this.tone('triangle', f, f, 0.22, 0.1, i * 0.11));
  }

  endTurn(): void {
    this.tone('square', 330, 330, 0.09, 0.05);
    this.tone('square', 247, 247, 0.09, 0.05, 0.1);
    this.tone('square', 392, 392, 0.16, 0.05, 0.2);
  }
}
