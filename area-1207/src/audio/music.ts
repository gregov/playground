/* The music. One tune runs through all of it, taken from the name: the first, second and seventh notes of D minor
 * with a rest for the 0 (D, E, a pause, C sharp). It ends on a note that wants to go home to D, and it never gets
 * there, except once: when the laboratories find out where the others come from. Their own music is in their tuning
 * (synth.ts), thirteen steps to the octave, and the map's borrows more of it the more the laboratories learn of them.
 *
 * Each screen asks for a piece every frame (cue), with what the piece follows: a contact on the screens, how close
 * a fight is, whose turn it is. Moving from one piece to another fades the one into the other. The notes are
 * scheduled a little ahead of the audio clock from the frame loop (tick); a few one-off pieces (the month's report,
 * the end of the campaign) play over a lowered piece (sting). The music has its own volume, its own switch, and
 * ducks under explosions. */

import { Synth, theirs } from './synth.ts';

/** What the map's piece follows. */
export interface MapMood {
  /** A contact is on the screens. */
  contact: boolean;
  /** How far the war has gone: 0 at first, 1 from the third month (the needles), 2 from the fifth (the spires). */
  stage: 0 | 1 | 2;
  /** The clock is running at its fastest: only the low note is left. */
  fast: boolean;
  /** How much the laboratories have learnt of them (0 to 1): that share of the notes is in their tuning. */
  learnt: number;
  /** Radar sweeps so far: each new one is a soft tick. */
  sweeps: number;
}

export type Stance = 'standoff' | 'cautious' | 'standard' | 'aggressive' | 'disengage';

/** What the ground's piece follows. */
export interface GroundMood {
  /** What kind of place: open ground, a town under attack, their outpost, the unit's own base under attack. */
  where: 'open' | 'terror' | 'outpost' | 'defence';
  /** The selected operative is inside their craft. */
  aboard: boolean;
  night: boolean;
  /** One of them is in view. */
  contact: boolean;
  /** It is their turn. */
  theirTurn: boolean;
}

export type Cue =
  | { piece: 'title' }
  | { piece: 'map'; mood: MapMood }
  | { piece: 'interception'; closeness: number; stance: Stance }
  | { piece: 'base'; psi: boolean }
  | { piece: 'ground'; mood: GroundMood }
  | { piece: 'silence' };

/** How loud the music is under the effects. */
const VOLUME = 0.4;
/** How far ahead of the audio clock notes are put down, in seconds. */
const AHEAD = 0.25;

/** A note's pitch in Hz, from its MIDI number. 62 is the D above middle C. */
const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);
const D = 62;

/** The tune: the notes of D minor counted from D (1, 2, rest, 7), as semitones above D (null for the rest). */
const TUNE: readonly (number | null)[] = [0, 2, null, -1];

/** Chords, as semitones above D. */
const Dm = [0, 3, 7];
const Bb = [-4, 0, 3];
const Gm = [-7, -4, 0];
const A = [-5, -1, 2];
const C = [-2, 2, 5];

/** A piece being played: its own volume, to be faded, what keeps sounding in it, and where its next step falls. */
interface Playing {
  key: string;
  out: GainNode;
  running: AudioScheduledSourceNode[];
  /** Parts of the piece that are faded in and out as what it follows changes, by name, and the level each was
   *  last sent to. */
  layers: Map<string, GainNode>;
  aims: Map<string, number>;
  /** The audio time of the next step, and its number counted from the start. */
  next: number;
  step: number;
  /** Seconds a step lasts. */
  beat: number;
  play: (step: number, at: number) => void;
  /** The piece's own long echo and short metallic one, which go out through `out`: when the piece is let go, what
   *  is still ringing in them fades with it, instead of carrying on under the next one. */
  echo: AudioNode;
  metal: AudioNode;
}

export class Music extends Synth {
  private playing: Playing | null = null;
  private cue: Cue = { piece: 'silence' };
  /** Where the one-off pieces' long echo starts (the month's report, the ending): made the first time it is needed.
   *  Each piece has echoes of its own (Playing). */
  private echo: AudioNode | null = null;
  /** The last radar sweep heard on the map, and the next step a tick may fall on. */
  private sweepsHeard = -1;
  /** For rendering offline: the time the scheduler takes to be now, instead of the audio clock's. */
  private clock: number | null = null;

  /** Takes the sound of the effects' audio context, with a volume of its own that goes straight out. */
  attach(ctx: AudioContext, noise: AudioBuffer): void {
    if (this.ctx) return;
    this.ctx = ctx;
    this.noiseBuffer = noise;
    this.master = ctx.createGain();
    this.master.gain.value = this.level();
    this.master.connect(ctx.destination);
  }

  override unlock(): void {
    // the effects make the audio context; the music only waits for it (attach)
  }

  override setEnabled(on: boolean): void {
    this.enabled = on;
    if (this.master && this.ctx) {
      // a duck's way back up is not to bring the music back after it is turned off
      this.master.gain.cancelScheduledValues(this.ctx.currentTime);
      this.master.gain.setTargetAtTime(this.level(), this.ctx.currentTime, 0.3);
    }
    if (!on && this.playing) this.stopPlaying();
  }

  protected override level(): number {
    return this.enabled && !this.paused ? VOLUME : 0;
  }

  /** The music goes quieter for a moment: under an explosion. */
  duck(depth = 0.35, seconds = 1.2): void {
    if (!this.master || !this.ctx || !this.enabled || this.paused) return;
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(VOLUME * depth, now, 0.03);
    this.master.gain.setTargetAtTime(VOLUME, now + seconds * 0.4, seconds * 0.3);
  }

  /** The piece the screen on show wants: asked every frame. A different piece fades the one into the other; the same
   *  piece takes up what has changed in what it follows. */
  want(cue: Cue): void {
    this.cue = cue;
    if (!this.ctx || !this.enabled) return;
    const key = cueKey(cue);
    if (this.playing?.key !== key) {
      this.stopPlaying();
      this.playing = cue.piece === 'silence' ? null : this.start(cue);
    }
    if (this.playing) this.follow(this.playing, cue);
  }

  /** Time passing: the notes due in the next moment are put down. */
  tick(): void {
    const playing = this.playing;
    if (!playing || !this.ctx) return;
    const now = this.clock ?? this.ctx.currentTime;
    // back after a while with nothing playing (a hidden tab): pick up from now, not with everything missed at once
    if (playing.next < now - 0.5) playing.next = now + 0.05;
    while (playing.next < now + AHEAD) {
      playing.play(playing.step, Math.max(0, playing.next - (this.clock === null ? this.ctx.currentTime : 0)));
      playing.step++;
      playing.next += playing.beat;
    }
  }

  /** For rendering offline only: plays the wanted piece from the start for `seconds`, the clock standing at each
   *  moment in turn. */
  rehearse(seconds: number): void {
    if (!this.ctx) return;
    for (this.clock = 0; this.clock < seconds; this.clock += 1 / 30) {
      this.want(this.cue);
      this.tick();
    }
    this.clock = null;
  }

  private stopPlaying(): void {
    const playing = this.playing;
    if (!playing || !this.ctx) return;
    const now = this.ctx.currentTime;
    playing.out.gain.setTargetAtTime(0, now, 0.6);
    for (const running of playing.running) running.stop(now + 4);
    setTimeout(() => playing.out.disconnect(), 5000);
    this.playing = null;
  }

  /* ---------- the pieces ---------- */

  private start(cue: Exclude<Cue, { piece: 'silence' }>): Playing {
    const ctx = this.ctx!;
    const out = this.bus(0)!;
    out.gain.setTargetAtTime(1, ctx.currentTime, 0.8);
    const [echo, metal] = this.echoes(out);
    const playing: Playing = {
      key: cueKey(cue), out, running: [], layers: new Map(), aims: new Map(), next: (this.clock ?? ctx.currentTime) + 0.1, step: 0, beat: 0.25,
      play: () => {}, echo, metal,
    };
    const layer = (name: string, on = false): GainNode => {
      const gain = ctx.createGain();
      gain.gain.value = on ? 1 : 0;
      gain.connect(out);
      playing.layers.set(name, gain);
      playing.aims.set(name, on ? 1 : 0);
      return gain;
    };
    const keep = (sources: AudioScheduledSourceNode[]): void => { playing.running.push(...sources); };
    if (cue.piece === 'title') this.title(playing);
    else if (cue.piece === 'map') this.map(playing, layer, keep);
    else if (cue.piece === 'interception') this.interception(playing, layer);
    else if (cue.piece === 'base') this.base(playing, layer, keep);
    else this.ground(playing, cue.mood, layer, keep);
    return playing;
  }

  /** Brings a piece's layers up or down to what the cue now says. */
  private follow(playing: Playing, cue: Cue): void {
    const set = (name: string, on: boolean | number, speed = 1.2): void => {
      const gain = playing.layers.get(name);
      if (!gain) return;
      const level = typeof on === 'number' ? on : on ? 1 : 0;
      if (playing.aims.get(name) === level) return;
      playing.aims.set(name, level);
      gain.gain.setTargetAtTime(level, this.now, speed / 3);
    };
    if (cue.piece === 'map') {
      const { mood } = cue;
      set('arp', !mood.fast);
      set('pulse', mood.contact && !mood.fast);
      set('needles', mood.stage >= 1);
      set('spires', mood.stage >= 2);
    } else if (cue.piece === 'interception') {
      const s = cue.stance;
      set('bass', s !== 'standoff' ? (s === 'disengage' ? 0.4 : 1) : 0);
      set('kick', s === 'standard' || s === 'aggressive');
      set('hats', s === 'cautious' || s === 'standard' || s === 'aggressive');
      set('snare', s === 'aggressive');
    } else if (cue.piece === 'base') {
      set('psi', cue.psi, 3);
    } else if (cue.piece === 'ground') {
      const { mood } = cue;
      set('ours', !mood.aboard && mood.where !== 'outpost', 3);
      set('theirs', mood.aboard || mood.where === 'outpost' || mood.where === 'defence', 3);
      set('contact', mood.contact && !mood.theirTurn);
      set('theirTurn', mood.theirTurn, 0.6);
      set('night', mood.night, 3);
    }
  }

  /** The long echo (a delay that feeds back into itself, darkening) and a short metallic one (a comb of short
   *  delays), each a place to send notes to. */
  private makeEchoes(): void {
    [this.echo] = this.echoes(this.master!);
  }

  /** A long echo and a short metallic one, going out to `to`: the one-off pieces' go straight out, each piece's
   *  through its own volume, to fade with it. */
  private echoes(to: AudioNode): [AudioNode, AudioNode] {
    const ctx = this.ctx!;
    const echo = (time: number, feedback: number, cutoff: number, level: number): AudioNode => {
      const input = ctx.createGain();
      const delay = ctx.createDelay(2);
      delay.delayTime.value = time;
      const back = ctx.createGain();
      back.gain.value = feedback;
      const dark = ctx.createBiquadFilter();
      dark.type = 'lowpass';
      dark.frequency.value = cutoff;
      const wet = ctx.createGain();
      wet.gain.value = level;
      input.connect(delay).connect(dark).connect(back).connect(delay);
      dark.connect(wet).connect(to);
      return input;
    };
    return [echo(0.42, 0.55, 2400, 0.7), echo(0.037, 0.72, 5000, 0.5)];
  }

  /** A soft bell: a sine with an inharmonic partial above it, dying away slowly. */
  private bell(f: number, at: number, volume: number, out: AudioNode, length = 2.4, send?: AudioNode | null): void {
    this.tone('sine', f, f, length, volume, at, out);
    this.tone('sine', f * 2.76, f * 2.76, length * 0.45, volume * 0.35, at, out);
    if (send) {
      this.tone('sine', f, f, length, volume * 0.6, at, send);
    }
  }

  /** A held chord, swelling in and out: detuned pairs of saws through a lowpass. */
  private pad(notes: readonly number[], at: number, length: number, volume: number, out: AudioNode, cutoff = 900): void {
    for (const f of notes) {
      for (const detune of [0.997, 1.003]) {
        this.shaped('sawtooth', [[0, f * detune], [length, f * detune]],
          [[0, 0], [length * 0.3, volume], [length * 0.75, volume * 0.8], [length, 0]], at, cutoff, out);
      }
    }
  }

  /** A plucked note: a triangle through a lowpass, short. */
  private pluck(f: number, at: number, volume: number, out: AudioNode, length = 0.5): void {
    this.shaped('triangle', [[0, f], [length, f]], [[0, 0], [0.01, volume], [length, 0]], at, 1800, out);
  }

  private kick(at: number, volume: number, out: AudioNode): void {
    this.tone('sine', 120, 42, 0.22, volume, at, out);
  }

  private hat(at: number, volume: number, out: AudioNode): void {
    this.noise('highpass', 7000, 6000, 0.04, volume, at, 1, out);
  }

  private snare(at: number, volume: number, out: AudioNode): void {
    this.noise('bandpass', 1800, 1200, 0.16, volume, at, 0.8, out);
    this.tone('triangle', 190, 160, 0.08, volume * 0.5, at, out);
  }

  /** The tune, on a bell, from `at`, a note every `gap` seconds, in our tuning or in theirs. */
  private tune(at: number, gap: number, volume: number, out: AudioNode, octave = 0, theirsToo = false, send: AudioNode | null = this.echo): void {
    TUNE.forEach((semis, i) => {
      if (semis === null) return;
      const ours = hz(D + octave * 12 + semis);
      // their nearest step to ours: thirteen to the octave instead of twelve
      const f = theirsToo ? theirs(hz(D + octave * 12), Math.round((semis * 13) / 12)) : ours;
      this.bell(f, at + i * gap, volume, out, gap * 2.5, send);
    });
  }

  /** The title: the tune, slowly, over four chords, with a long echo. The last chord (A) leaves it hanging. */
  private title(p: Playing): void {
    p.beat = 1; // a step a second: four to a chord
    const chords = [Dm, Bb, Gm, A];
    p.play = (step, at) => {
      const bar = Math.floor(step / 4) % 4;
      if (step % 4 === 0) {
        this.pad(chords[bar]!.map((s) => hz(D - 12 + s)), at, 4.4, 0.035, p.out, 700);
        this.tone('sine', hz(D - 24 + chords[bar]![0]!), hz(D - 24 + chords[bar]![0]!), 4, 0.12, at, p.out);
        // the tune: one note to a chord, the rest under the third
        const semis = TUNE[bar];
        if (semis !== null && semis !== undefined) this.bell(hz(D + 12 + semis), at + 0.5, 0.08, p.out, 3.5, p.echo);
      }
    };
  }

  /** The map: a quiet arpeggio over a low note, a pulse when there is a contact, a tick for each sweep of the
   *  radar, darker layers as the war goes on, and the tune now and then. */
  private map(p: Playing, layer: (name: string, on?: boolean) => GainNode, keep: (s: AudioScheduledSourceNode[]) => void): void {
    p.beat = 60 / 70 / 4; // sixteenths at 70 to the minute
    keep(this.loopTone(p.out, 'sine', hz(D - 24), 0.07, [0.08, 0.3]));
    keep(this.loopTone(p.out, 'triangle', hz(D - 17), 0.02, [0.05, 0.4]));
    const arp = layer('arp', true);
    const pulse = layer('pulse');
    const needles = layer('needles');
    const spires = layer('spires');
    // from the third month: a low tritone under everything; from the fifth, a deeper drone in their tuning
    keep(this.loopTone(needles, 'triangle', hz(D - 16), 0.018, [0.07, 0.6]));
    keep(this.loopTone(spires, 'sawtooth', theirs(hz(D - 24), -1), 0.012, [0.04, 0.5]));
    keep(this.loopNoise(spires, 'lowpass', 140, 1, 0.05, { swell: 0.6, swellRate: 0.05 }));
    const chords = [Dm, Dm, Bb, A];
    const order = [0, 2, 1, 2, 0, 2, 1, 2];
    p.play = (step, at) => {
      const cue = this.cue.piece === 'map' ? this.cue.mood : null;
      const bar = Math.floor(step / 16) % 4;
      const chord = chords[bar]!;
      if (step % 2 === 0) {
        const n = order[(step / 2) % 8]!;
        const semis = chord[n]! + (step % 16 >= 8 ? 12 : 0);
        // the more is known of them, the more of the notes are theirs
        const f = cue && Math.random() < cue.learnt * 0.5 ? theirs(hz(D - 12), Math.round(((semis) * 13) / 12)) : hz(D - 12 + semis);
        this.pluck(f, at, 0.065, arp, 0.45);
      }
      if (step % 4 === 0) this.tone('sine', hz(D - 24 + chord[0]!), hz(D - 24 + chord[0]!) * 0.98, 0.3, 0.12, at, pulse);
      if (step % 16 === 0) this.pad([hz(D - 12 + 1)], at, 3.2, 0.01, pulse, 600); // a semitone above D: the contact's unease
      if (cue && cue.sweeps !== this.sweepsHeard && step % 2 === 0) {
        if (this.sweepsHeard >= 0) this.noise('bandpass', 5200, 4600, 0.03, 0.05, at, 6, arp);
        this.sweepsHeard = cue.sweeps;
      }
      // the tune every eight bars, on the bell, a note to a bar
      if (step % 128 === 64) this.tune(at, 16 * p.beat, 0.05, arp, 0, false, p.echo);
    };
  }

  /** An interception: a driving bass line, drums from noise, chords over it. The pilots' stance brings the parts in;
   *  the closer the fight, the brighter it is. */
  private interception(p: Playing, layer: (name: string, on?: boolean) => GainNode): void {
    p.beat = 60 / 120 / 4;
    const bass = layer('bass');
    const kick = layer('kick');
    const hats = layer('hats');
    const snare = layer('snare');
    const line = [0, 0, 12, 0, 0, 0, 10, 0, 0, 0, 7, 0, 0, 0, 8, 10];
    const chords = [Dm, Bb, C, A];
    p.play = (step, at) => {
      const cue = this.cue.piece === 'interception' ? this.cue : null;
      const close = cue?.closeness ?? 0.5;
      const bar = Math.floor(step / 16) % 4;
      const root = chords[bar]![0]!;
      const semis = line[step % 16]! + root;
      this.shaped('sawtooth', [[0, hz(D - 24 + semis)], [0.11, hz(D - 24 + semis)]], [[0, 0], [0.005, 0.07], [0.11, 0]], at, 400 + 1800 * close, bass);
      if (step % 16 === 0) this.pad(chords[bar]!.map((s) => hz(D - 12 + s)), at, 16 * p.beat, 0.022, p.out, 600 + 900 * close);
      if (step % 4 === 0) this.kick(at, 0.25 + 0.15 * close, kick);
      if (step % 2 === 0) this.hat(at, (step % 4 === 2 ? 0.06 : 0.035) * (0.6 + close), hats);
      if (step % 8 === 4) this.snare(at, 0.12 + 0.06 * close, snare);
      // the tune, high and urgent, every eight bars
      if (step % 128 === 0 && step > 0) this.tune(at, 4 * p.beat, 0.05, p.out, 1, false, p.echo);
    };
  }

  /** The base: the only calm piece, with no beat, the clock standing still there. A low note, and bell chords now and
   *  then; once there is a psi lab, the tune in their tuning. */
  private base(p: Playing, layer: (name: string, on?: boolean) => GainNode, keep: (s: AudioScheduledSourceNode[]) => void): void {
    p.beat = 0.5;
    keep(this.loopTone(p.out, 'sine', hz(D - 24), 0.06, [0.06, 0.25]));
    const psi = layer('psi');
    const chords = [[0, 3, 7, 10, 14], [-4, 0, 3, 7], [-7, -4, 0, 2], [3, 7, 10, 12], [-2, 2, 5, 9]];
    let wait = 2;
    p.play = (step, at) => {
      if (--wait > 0) return;
      wait = 6 + Math.floor(Math.random() * 6);
      const chord = chords[Math.floor(Math.random() * chords.length)]!;
      chord.forEach((s, i) => this.bell(hz(D + s), at + i * 0.09, 0.04, p.out, 4, p.echo));
      if (step > 0 && Math.random() < 0.25) this.tune(at + 2, 1.6, 0.035, psi, 0, true, p.echo);
    };
  }

  /** On the ground. The squad's turn is mostly the place itself, with notes now and then over a low note; one of
   *  them in view brings in a heartbeat and a note that clashes; their turn, a low pulse and a clock. A town under
   *  attack has a bass line and a slow siren; their outpost, and their craft from inside, are in their tuning;
   *  the base under attack is the base's chords in their tuning, with a klaxon far off. */
  private ground(p: Playing, mood: GroundMood, layer: (name: string, on?: boolean) => GainNode, keep: (s: AudioScheduledSourceNode[]) => void): void {
    p.beat = 60 / 80 / 4;
    const ours = layer('ours', true);
    const theirsLayer = layer('theirs');
    const contact = layer('contact');
    const turn = layer('theirTurn');
    // at night the notes are duller and the low note wavers
    const night = layer('night');
    keep(this.loopTone(ours, 'sine', hz(D - 24), 0.055));
    keep(this.loopTone(night, 'sine', hz(D - 24) * 1.003, 0.03, [4.5, 0.8]));
    keep(this.loopTone(theirsLayer, 'sine', theirs(hz(D - 24), 0), 0.05));
    keep(this.loopTone(theirsLayer, 'sine', theirs(hz(D - 24), 4), 0.03, [0.3, 0.5]));
    keep(this.loopTone(theirsLayer, 'triangle', theirs(hz(D - 24), 9), 0.012, [0.17, 0.6]));
    // one of them in view: a semitone above D, held, against the low note
    keep(this.loopTone(contact, 'triangle', hz(D - 11), 0.012, [0.2, 0.4]));
    const where = mood.where;
    const scale = [0, 3, 5, 7, 10, 12, 15];
    let wait = 4;
    p.play = (step, at) => {
      const cue = this.cue.piece === 'ground' ? this.cue.mood : mood;
      // the heartbeat, at 60 to the minute: lub, dub
      if (step % 16 === 0) {
        this.tone('sine', 62, 38, 0.18, 0.22, at, contact);
        this.tone('sine', 58, 36, 0.16, 0.15, at + 0.22, contact);
      }
      // their turn: a low pulse on each beat, a clock ticking and tocking
      if (step % 4 === 0) {
        this.tone('sine', hz(D - 24), hz(D - 24) * 0.97, 0.35, 0.14, at, turn);
        this.pluck(hz(D - 12), at, 0.035, turn, 0.3);
        this.noise('bandpass', step % 8 === 0 ? 3200 : 2400, 2000, 0.02, 0.2, at, 8, turn);
      }
      if (where === 'terror') {
        // a bass line, faster than the place's, and a siren gliding slowly under it
        const semis = [0, 0, 12, 0, 1, 0, 10, 0][step % 8]!;
        if (step % 2 === 0) this.shaped('sawtooth', [[0, hz(D - 24 + semis)], [0.14, hz(D - 24 + semis)]], [[0, 0], [0.005, 0.05], [0.14, 0]], at, 700, ours);
        if (step % 64 === 0) this.shaped('sine', [[0, hz(D)], [6, hz(D + 7)], [12, hz(D)]], [[0, 0], [3, 0.02], [9, 0.02], [12, 0]], at, 0, ours);
      }
      if (where === 'defence' && step % 96 === 0) {
        this.shaped('sawtooth', [[0, 200], [0.45, 400], [0.68, 400]], [[0, 0], [0.03, 0.02], [0.6, 0.02], [0.68, 0]], at + 0.5, 1200, p.out);
      }
      if (--wait > 0 || cue.theirTurn) return;
      // a note now and then, far apart, echoing
      wait = 10 + Math.floor(Math.random() * 14);
      const semis = scale[Math.floor(Math.random() * scale.length)]!;
      const inTheirs = cue.aboard || where === 'outpost' || where === 'defence';
      const f = inTheirs ? theirs(hz(D), Math.round((semis * 13) / 12)) : hz(D + semis);
      const echo = cue.aboard ? p.metal : p.echo;
      const volume = cue.night ? 0.045 : 0.06;
      if (cue.night) this.pluck(f / 2, at, volume, inTheirs ? theirsLayer : ours, 1.2);
      else this.bell(f, at, volume, inTheirs ? theirsLayer : ours, 2.6, echo);
      if (where === 'defence' && Math.random() < 0.5) this.bell(theirs(f, 4), at + 0.12, volume * 0.7, theirsLayer, 2.6, echo);
    };
  }

  /* ---------- the one-off pieces ---------- */

  /** The month's report: a teleprinter ticking under the tune, and a chord to end on: major for a good month, minor
   *  for a poor one, with the tune's last note, C sharp, still in it either way. */
  report(good: boolean): void {
    if (!this.ctx || !this.enabled || !this.master) return;
    if (!this.echo) this.makeEchoes();
    this.duckFor(6);
    const out = this.master;
    for (let t = 0; t < 3.6; t += 0.06 + Math.random() * 0.05) this.noise('bandpass', 3400, 2800, 0.012, 0.05, t, 5, out);
    this.tune(0.3, 0.7, 0.07, out);
    const chord = good ? [0, 4, 7, 11] : [0, 3, 7, 11];
    chord.forEach((s, i) => this.bell(hz(D + s), 3.2 + i * 0.05, 0.045, out, 3.5, this.echo));
    this.pad(chord.map((s) => hz(D - 12 + s)), 3.2, 3.6, 0.025, out, 800);
  }

  /** The end of the campaign. Won: the tune, and at last its C sharp goes home to D, over A and then D major.
   *  Lost: the tune stops on its C sharp, held alone, and fades. */
  ending(won: boolean): void {
    if (!this.ctx || !this.enabled || !this.master) return;
    this.want({ piece: 'silence' });
    if (!this.echo) this.makeEchoes();
    const out = this.master;
    const gap = 1.1;
    this.pad(Dm.map((s) => hz(D - 12 + s)), 0, gap * 2, 0.03, out);
    this.pad(Bb.map((s) => hz(D - 12 + s)), gap * 2, gap * 1.1, 0.03, out);
    this.tune(0, gap, 0.08, out, 1);
    if (won) {
      this.pad(A.map((s) => hz(D - 12 + s)), gap * 3, gap * 1.5, 0.03, out);
      // home
      this.bell(hz(D + 12), gap * 4.2, 0.09, out, 6, this.echo);
      this.pad([0, 4, 7, 12].map((s) => hz(D - 12 + s)), gap * 4.2, 7, 0.035, out, 1200);
      this.tone('sine', hz(D - 24), hz(D - 24), 7, 0.14, gap * 4.2, out);
    } else {
      // the C sharp held on, with nothing under it
      this.shaped('sine', [[0, hz(D + 11)], [6, hz(D + 11)]], [[0, 0], [0.05, 0.05], [2, 0.04], [6, 0]], gap * 3, 0, out);
    }
  }

  /** Lowers whatever piece is playing for a one-off one, then lets it back up. */
  private duckFor(seconds: number): void {
    const playing = this.playing;
    if (!playing || !this.ctx) return;
    const now = this.ctx.currentTime;
    playing.out.gain.setTargetAtTime(0.25, now, 0.3);
    playing.out.gain.setTargetAtTime(1, now + seconds, 1);
  }
}

/** Two cues with the same key are the same piece: what changes inside a piece (a contact, the stance) is followed
 *  without starting it again. */
function cueKey(cue: Cue): string {
  if (cue.piece === 'ground') return `ground:${cue.mood.where}`;
  return cue.piece;
}

