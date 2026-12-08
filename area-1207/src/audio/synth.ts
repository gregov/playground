/* The instrument every sound in the game is played on: oscillators and filtered noise, shaped in pitch and volume,
 * made on the spot with the Web Audio API. There are no audio files. Nothing plays until the player has clicked or
 * pressed a key, because browsers keep audio locked until then. sfx.ts plays the effects on it, places.ts the sound
 * of each place. */

/** Points on a curve, as [seconds from the sound's start, value]. The first is at 0. */
export type Points = readonly (readonly [number, number])[];

/** A pitch in their tuning: steps of an octave cut in thirteen, where ours is cut in twelve. Whatever is theirs
 *  (their voices, their craft's hum, the throb of their outposts) is pitched in it, and sounds a little wrong. */
export const theirs = (base: number, steps: number): number => base * 2 ** (steps / 13);

/** A sung tone: a pitch and a volume each led through their points, with a waver and a vowel if it has them. */
export interface Voice {
  type: OscillatorType;
  pitch: Points;
  volume: Points;
  /** The pitch wavering: how fast, in Hz (through its points), and how far either way, in Hz. */
  vibrato?: { rate: Points; depth: number };
  /** A vowel: the centres of two bandpass filters the tone is sung through, each gliding through its points. */
  vowel?: readonly [Points, Points];
  /** How narrow the vowel's filters are. */
  q?: number;
}

/** How a sound that never stops moves: its filter swaying, its volume swelling, a fast flutter for what buzzes. */
export interface Sway {
  /** The filter's cutoff swings this far either way, in Hz, this many times a second. */
  cutoff?: number;
  rate?: number;
  /** The volume swells by this share of itself either way, this many times a second. */
  swell?: number;
  swellRate?: number;
  /** A fast tremble in the volume: how many times a second, and by what share of itself. */
  flutter?: readonly [number, number];
}

const lastOf = (points: Points): number => points.at(-1)![0];

/** Leads a parameter through the points, gliding (for pitches and cutoffs, which are heard on a ratio). */
function glide(param: AudioParam, start: number, points: Points): void {
  points.forEach(([t, v], i) => {
    if (i === 0) param.setValueAtTime(v, start + t);
    else param.exponentialRampToValueAtTime(Math.max(1e-4, v), start + t);
  });
}

/** Leads a parameter through the points in straight lines (for volumes, which have to reach 0). */
function line(param: AudioParam, start: number, points: Points): void {
  points.forEach(([t, v], i) => {
    if (i === 0) param.setValueAtTime(v, start + t);
    else param.linearRampToValueAtTime(v, start + t);
  });
}

/** A gain that is silent until its envelope says otherwise. A new gain is at full volume until its first scheduled
 *  value, and a sound starting between two samples can get one sample out before that value takes hold: a click. */
function silent(ctx: AudioContext): GainNode {
  const gain = ctx.createGain();
  gain.gain.value = 0;
  return gain;
}

/** The effects' loudness, all together. */
const VOLUME = 0.5;

export class Synth {
  enabled = true;
  /** The game standing paused (its menu open): nothing is heard until it goes on. */
  protected paused = false;
  protected ctx: AudioContext | null = null;
  protected master: GainNode | null = null;
  protected noiseBuffer: AudioBuffer | null = null;

  /** Call from a click or a key press. Creates the audio context the first time, and wakes it after that. */
  unlock(): void {
    try {
      if (!this.ctx) {
        const Ctor = globalThis.AudioContext ?? (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) return;
        this.ctx = new Ctor();
        this.master = this.ctx.createGain();
        // made silent if the sound is off: what loops (the wind, a fire) is made all the same, and must not be heard
        this.master.gain.value = this.level();
        this.master.connect(this.ctx.destination);
        // four seconds of noise: long enough that what loops it, the wind and the rest, is not heard repeating
        const buffer = this.ctx.createBuffer(1, this.ctx.sampleRate * 4, this.ctx.sampleRate);
        const samples = buffer.getChannelData(0);
        for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
        this.noiseBuffer = buffer;
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume();
    } catch {
      this.ctx = null; // no sound on this browser: the game is silent, nothing else changes
    }
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (on) this.unlock();
    if (this.master && this.ctx) {
      this.master.gain.cancelScheduledValues(this.ctx.currentTime);
      this.master.gain.setTargetAtTime(this.level(), this.ctx.currentTime, 0.05);
    }
  }

  /** How loud it all goes out: not at all with the sound off or the game paused. */
  protected level(): number {
    return this.enabled && !this.paused ? VOLUME : 0;
  }

  /** Silences everything while the game stands paused, and brings it back when it goes on. */
  pause(on: boolean): void {
    if (on === this.paused) return;
    this.paused = on;
    if (this.master && this.ctx) {
      this.master.gain.cancelScheduledValues(this.ctx.currentTime);
      this.master.gain.setTargetAtTime(this.level(), this.ctx.currentTime, on ? 0.05 : 0.2);
    }
  }

  /** The audio clock, in seconds; 0 before there is sound. */
  get now(): number {
    return this.ctx?.currentTime ?? 0;
  }

  /** A gain that sounds go into on their way out, to fade them together. null before there is sound. */
  bus(volume: number): GainNode | null {
    if (!this.ctx || !this.master) return null;
    const gain = this.ctx.createGain();
    gain.gain.value = volume;
    gain.connect(this.master);
    return gain;
  }

  /** A lowpass on the way into `out`: what goes through it sounds far off, or through a wall. */
  muffle(out: AudioNode, cutoff: number): BiquadFilterNode | null {
    if (!this.ctx) return null;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = cutoff;
    filter.connect(out);
    return filter;
  }

  /** A tone that starts at once and dies away, its pitch gliding from one to the other. */
  tone(type: OscillatorType, from: number, to: number, length: number, volume: number, delay = 0, out?: AudioNode): void {
    const { ctx, master } = this;
    if (!ctx || !master || !this.enabled) return;
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = silent(ctx);
    osc.type = type;
    osc.frequency.setValueAtTime(from, start);
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, to), start + length);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    osc.connect(gain).connect(out ?? master);
    osc.start(start);
    osc.stop(start + length + 0.02);
  }

  /** Noise through a filter whose cutoff glides from one to the other, starting at once and dying away. */
  noise(
    filter: BiquadFilterType, from: number, to: number, length: number, volume: number, delay = 0, q = 1, out?: AudioNode,
  ): void {
    const { ctx, master, noiseBuffer } = this;
    if (!ctx || !master || !noiseBuffer || !this.enabled) return;
    const start = ctx.currentTime + delay;
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    source.loop = true;
    const biquad = ctx.createBiquadFilter();
    biquad.type = filter;
    biquad.Q.value = q;
    biquad.frequency.setValueAtTime(from, start);
    biquad.frequency.exponentialRampToValueAtTime(Math.max(1, to), start + length);
    const gain = silent(ctx);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    source.connect(biquad).connect(gain).connect(out ?? master);
    source.start(start, Math.random() * 3);
    source.stop(start + length + 0.02);
  }

  /** A tone whose pitch glides through the points given while its volume follows its own: for what has to swell,
   *  hold or wail, which tone() cannot, since it only ever dies away. A lowpass softens it, if one is given. */
  shaped(type: OscillatorType, pitch: Points, volume: Points, delay = 0, lowpass = 0, out?: AudioNode): void {
    const { ctx, master } = this;
    if (!ctx || !master || !this.enabled) return;
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    glide(osc.frequency, start, pitch);
    const gain = silent(ctx);
    line(gain.gain, start, volume);
    let last: AudioNode = osc;
    if (lowpass > 0) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = lowpass;
      last = osc.connect(filter);
    }
    last.connect(gain).connect(out ?? master);
    osc.start(start);
    osc.stop(start + Math.max(lastOf(pitch), lastOf(volume)) + 0.02);
  }

  /** Filtered noise whose cutoff glides through the points given while its volume follows its own. */
  shapedNoise(filter: BiquadFilterType, cutoff: Points, volume: Points, delay = 0, q = 1, out?: AudioNode): void {
    const { ctx, master, noiseBuffer } = this;
    if (!ctx || !master || !noiseBuffer || !this.enabled) return;
    const start = ctx.currentTime + delay;
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    source.loop = true;
    const biquad = ctx.createBiquadFilter();
    biquad.type = filter;
    biquad.Q.value = q;
    glide(biquad.frequency, start, cutoff);
    const gain = silent(ctx);
    line(gain.gain, start, volume);
    source.connect(biquad).connect(gain).connect(out ?? master);
    source.start(start, Math.random() * 3);
    source.stop(start + Math.max(lastOf(cutoff), lastOf(volume)) + 0.02);
  }

  /** A tone sung: with a waver in its pitch, through a vowel, or both. */
  sing(voice: Voice, delay = 0, out?: AudioNode): void {
    const { ctx, master } = this;
    if (!ctx || !master || !this.enabled) return;
    const start = ctx.currentTime + delay;
    const end = start + Math.max(lastOf(voice.pitch), lastOf(voice.volume)) + 0.02;
    const osc = ctx.createOscillator();
    osc.type = voice.type;
    glide(osc.frequency, start, voice.pitch);
    const gain = silent(ctx);
    line(gain.gain, start, voice.volume);
    if (voice.vibrato) {
      const lfo = ctx.createOscillator();
      line(lfo.frequency, start, voice.vibrato.rate);
      const depth = ctx.createGain();
      depth.gain.value = voice.vibrato.depth;
      lfo.connect(depth).connect(osc.frequency);
      lfo.start(start);
      lfo.stop(end);
    }
    if (voice.vowel) {
      for (const centre of voice.vowel) {
        const formant = ctx.createBiquadFilter();
        formant.type = 'bandpass';
        formant.Q.value = voice.q ?? 6;
        glide(formant.frequency, start, centre);
        osc.connect(formant).connect(gain);
      }
    } else osc.connect(gain);
    gain.connect(out ?? master);
    osc.start(start);
    osc.stop(end);
  }

  /** A slow oscillator moving a parameter by `depth` either way, `rate` times a second. Returned, to be stopped. */
  private lfo(param: AudioParam, rate: number, depth: number, type: OscillatorType = 'sine'): OscillatorNode {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = type;
    // a little off the rate asked for, so that layers asked to sway alike drift apart instead of swinging together
    osc.frequency.value = rate * (0.85 + Math.random() * 0.3);
    const amount = ctx.createGain();
    amount.gain.value = depth;
    osc.connect(amount).connect(param);
    osc.start();
    return osc;
  }

  /** Filtered noise that never stops until what it returns is stopped: wind, a roar, a hiss, a drone of insects. */
  loopNoise(out: AudioNode, filter: BiquadFilterType, freq: number, q: number, volume: number, sway: Sway = {}): AudioScheduledSourceNode[] {
    const { ctx, noiseBuffer } = this;
    if (!ctx || !noiseBuffer) return [];
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    source.loop = true;
    const biquad = ctx.createBiquadFilter();
    biquad.type = filter;
    biquad.frequency.value = freq;
    biquad.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.value = volume;
    source.connect(biquad).connect(gain).connect(out);
    source.start(ctx.currentTime, Math.random() * 4);
    const running: AudioScheduledSourceNode[] = [source];
    if (sway.cutoff) running.push(this.lfo(biquad.frequency, sway.rate ?? 0.1, sway.cutoff));
    if (sway.swell) running.push(this.lfo(gain.gain, sway.swellRate ?? (sway.rate ?? 0.1) * 0.7, volume * sway.swell));
    if (sway.flutter) running.push(this.lfo(gain.gain, sway.flutter[0], volume * sway.flutter[1], 'triangle'));
    return running;
  }

  /** A tone that never stops until what it returns is stopped, trembling if `tremble` is given ([rate, share]). */
  loopTone(out: AudioNode, type: OscillatorType, freq: number, volume: number, tremble?: readonly [number, number]): AudioScheduledSourceNode[] {
    const { ctx } = this;
    if (!ctx) return [];
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const gain = ctx.createGain();
    gain.gain.value = volume;
    osc.connect(gain).connect(out);
    osc.start();
    const running: AudioScheduledSourceNode[] = [osc];
    if (tremble) running.push(this.lfo(gain.gain, tremble[0], volume * tremble[1]));
    return running;
  }

  /** A tone that never stops until what it returns is stopped, through a lowpass, both slowly on the move: for a
   *  drone too deep and too big to stand still. */
  loopDrone(out: AudioNode, type: OscillatorType, freq: number, volume: number, motion: Drone): AudioScheduledSourceNode[] {
    const { ctx } = this;
    if (!ctx) return [];
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = motion.cutoff;
    filter.Q.value = motion.q ?? 0.7;
    const gain = ctx.createGain();
    gain.gain.value = volume;
    osc.connect(filter).connect(gain).connect(out);
    osc.start();
    return [osc, this.lfo(osc.frequency, motion.driftRate, motion.drift), this.lfo(filter.frequency, motion.openRate, motion.open)];
  }
}

/** How a drone moves: its pitch drifting, and the lowpass it goes through opening and closing, each at its own pace. */
export interface Drone {
  /** The pitch drifts this far either way, in Hz, this many times a second. */
  drift: number;
  driftRate: number;
  /** The lowpass sits at this cutoff, in Hz, and opens and closes this far either way, this many times a second. */
  cutoff: number;
  open: number;
  openRate: number;
  /** How much the lowpass rings at its cutoff, picking out each overtone as it sweeps past. */
  q?: number;
}
