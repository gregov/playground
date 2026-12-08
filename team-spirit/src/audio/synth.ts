/**
 * Every sound in the game is made here, from oscillators and noise: there are no audio files.
 * Each voice takes the context, the node to play into and the time to start, so the same code can play live
 * or render offline (which is how the levels were checked).
 */

type Ctx = BaseAudioContext;

const noiseBuffers = new WeakMap<Ctx, AudioBuffer>();

/** Two seconds of white noise per context, reused by every noisy sound from a random offset. */
function noise(ctx: Ctx): AudioBuffer {
  let buffer = noiseBuffers.get(ctx);
  if (!buffer) {
    buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    noiseBuffers.set(ctx, buffer);
  }
  return buffer;
}

export const midiHz = (note: number): number => 440 * 2 ** ((note - 69) / 12);

function gainNode(ctx: Ctx, out: AudioNode, value = 0): GainNode {
  const g = ctx.createGain();
  g.gain.value = value;
  g.connect(out);
  return g;
}

function filter(ctx: Ctx, out: AudioNode, type: BiquadFilterType, frequency: number, q = 0.7): BiquadFilterNode {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = frequency;
  f.Q.value = q;
  f.connect(out);
  return f;
}

/** A sharp attack and an exponential fall to silence. */
function strike(param: AudioParam, t: number, peak: number, decay: number, attack = 0.003): void {
  param.setValueAtTime(0.0001, t);
  param.linearRampToValueAtTime(peak, t + attack);
  param.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}

/** An oscillator that starts at t and stops at `stop`. With no output, it is left for the caller to wire (an LFO). */
function osc(ctx: Ctx, out: AudioNode | null, type: OscillatorType, frequency: number, t: number, stop: number): OscillatorNode {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(frequency, t);
  if (out) o.connect(out);
  o.start(t);
  o.stop(stop);
  return o;
}

function burst(ctx: Ctx, out: AudioNode, t: number, dur: number): AudioBufferSourceNode {
  const src = ctx.createBufferSource();
  src.buffer = noise(ctx);
  src.connect(out);
  src.start(t, Math.random() * 1.5);
  src.stop(t + dur);
  return src;
}

// ───────────────────────────────────────────────────────────── the ball

/** A hand on the ball: a slap of filtered noise over a short thump. */
export function contact(ctx: Ctx, out: AudioNode, t: number, o: { bright: number; body: number; level: number; decay: number }): void {
  const slapGain = gainNode(ctx, out);
  strike(slapGain.gain, t, o.level, o.decay, 0.0015);
  burst(ctx, filter(ctx, slapGain, 'bandpass', o.bright, 1.1), t, o.decay + 0.03);

  const thumpGain = gainNode(ctx, out);
  strike(thumpGain.gain, t, o.level * 0.9, o.decay * 1.4);
  const thump = osc(ctx, thumpGain, 'sine', o.body * 1.8, t, t + o.decay * 1.4 + 0.03);
  thump.frequency.exponentialRampToValueAtTime(o.body, t + 0.035);
}

/** The ball on the floor: lower, duller, with a little bounce of air. */
export function land(ctx: Ctx, out: AudioNode, t: number, level = 0.5): void {
  const g = gainNode(ctx, out);
  strike(g.gain, t, level, 0.16);
  const o = osc(ctx, g, 'sine', 160, t, t + 0.2);
  o.frequency.exponentialRampToValueAtTime(70, t + 0.12);
  const air = gainNode(ctx, out);
  strike(air.gain, t, level * 0.5, 0.06);
  burst(ctx, filter(ctx, air, 'lowpass', 900), t, 0.09);
}

// ───────────────────────────────────────────────────────────── the referee

/** A pea whistle: a high tone that warbles as the pea rattles, with a breath of air. */
export function whistle(ctx: Ctx, out: AudioNode, t: number, dur = 0.3, level = 0.2, blasts = 1): void {
  for (let i = 0; i < blasts; i++) {
    const start = t + i * (dur + 0.09);
    const end = start + dur;
    const g = gainNode(ctx, out);
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(level, start + 0.018);
    g.gain.setValueAtTime(level, end - 0.04);
    g.gain.linearRampToValueAtTime(0.0001, end);

    const tremolo = gainNode(ctx, g, 0.7);
    const tone = osc(ctx, tremolo, 'sine', 2650, start, end + 0.01);
    tone.frequency.linearRampToValueAtTime(2900, start + 0.05);
    const pea = osc(ctx, null, 'sine', 34 + Math.random() * 6, start, end + 0.01);
    const warble = ctx.createGain();
    warble.gain.value = 140;
    pea.connect(warble).connect(tone.frequency);
    const depth = ctx.createGain();
    depth.gain.value = 0.3;
    pea.connect(depth).connect(tremolo.gain);

    const breath = gainNode(ctx, g, 0.12);
    burst(ctx, filter(ctx, breath, 'highpass', 3500), start, dur + 0.01);
  }
}

// ───────────────────────────────────────────────────────────── the crowd

/** The stands react: a swell of voices and, when it goes well, a patter of claps. */
export function crowd(ctx: Ctx, out: AudioNode, t: number, o: { level: number; dur: number; claps: number; tone: number }): void {
  const roar = gainNode(ctx, out);
  roar.gain.setValueAtTime(0.0001, t);
  roar.gain.linearRampToValueAtTime(o.level, t + 0.14);
  roar.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
  const band = filter(ctx, filter(ctx, roar, 'lowpass', o.tone * 2.6), 'bandpass', o.tone, 0.55);
  band.frequency.setValueAtTime(o.tone * 1.15, t);
  band.frequency.exponentialRampToValueAtTime(o.tone * 0.8, t + o.dur);
  burst(ctx, band, t, o.dur + 0.05);

  for (let i = 0; i < o.claps; i++) {
    const at = t + 0.05 + Math.random() ** 1.6 * o.dur * 0.85;
    const clap = gainNode(ctx, out);
    strike(clap.gain, at, o.level * (0.35 + Math.random() * 0.45), 0.025, 0.001);
    burst(ctx, filter(ctx, clap, 'bandpass', 1300 + Math.random() * 1400, 1.4), at, 0.04);
  }
}

// ───────────────────────────────────────────────────────────── instruments, for tunes and stings

/** A plucked note: bright at first, then mellow. */
export function pluck(ctx: Ctx, out: AudioNode, t: number, note: number, dur: number, level: number, bright = 2600): void {
  const freq = midiHz(note);
  const g = gainNode(ctx, out);
  strike(g.gain, t, level, Math.max(0.12, dur), 0.004);
  const lp = filter(ctx, g, 'lowpass', bright, 0.9);
  lp.frequency.setValueAtTime(bright, t);
  lp.frequency.exponentialRampToValueAtTime(Math.max(400, freq * 1.5), t + 0.18);
  const end = t + Math.max(0.12, dur) + 0.05;
  osc(ctx, lp, 'triangle', freq, t, end);
  const edge = gainNode(ctx, lp, 0.22);
  osc(ctx, edge, 'square', freq, t, end);
}

/** A soft sustained chord: detuned saws through a low filter. */
export function pad(ctx: Ctx, out: AudioNode, t: number, notes: number[], dur: number, level: number, cutoff = 1100): void {
  const g = gainNode(ctx, out);
  const attack = Math.min(0.35, dur * 0.3);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(level, t + attack);
  g.gain.setValueAtTime(level, t + dur - 0.05);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.45);
  const lp = filter(ctx, g, 'lowpass', cutoff, 0.5);
  for (const note of notes) {
    for (const detune of [-7, 7]) {
      const o = osc(ctx, lp, 'sawtooth', midiHz(note), t, t + dur + 0.5);
      o.detune.value = detune;
    }
  }
}

export function bass(ctx: Ctx, out: AudioNode, t: number, note: number, dur: number, level: number): void {
  const freq = midiHz(note);
  const g = gainNode(ctx, out);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(level, t + 0.008);
  g.gain.exponentialRampToValueAtTime(level * 0.55, t + 0.12);
  g.gain.setValueAtTime(level * 0.55, t + Math.max(0.13, dur - 0.04));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.06);
  const lp = filter(ctx, g, 'lowpass', 520, 1.2);
  osc(ctx, lp, 'triangle', freq, t, t + dur + 0.1);
  const sub = gainNode(ctx, g, 0.6);
  osc(ctx, sub, 'sine', freq, t, t + dur + 0.1);
}

/** A rounded lead with a little vibrato that arrives late, like a singer's. */
export function lead(ctx: Ctx, out: AudioNode, t: number, note: number, dur: number, level: number): void {
  const freq = midiHz(note);
  const g = gainNode(ctx, out);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(level, t + 0.02);
  g.gain.setValueAtTime(level * 0.8, t + Math.max(0.05, dur - 0.06));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.12);
  const lp = filter(ctx, g, 'lowpass', 2200, 0.6);
  const end = t + dur + 0.15;
  const tone = osc(ctx, lp, 'triangle', freq, t, end);
  const reed = gainNode(ctx, lp, 0.18);
  const square = osc(ctx, reed, 'square', freq, t, end);
  const lfo = osc(ctx, null, 'sine', 5.2, t, end);
  const depth = ctx.createGain();
  depth.gain.setValueAtTime(0, t);
  depth.gain.linearRampToValueAtTime(freq * 0.006, t + Math.min(0.35, dur));
  lfo.connect(depth);
  depth.connect(tone.frequency);
  depth.connect(square.frequency);
}

export function kick(ctx: Ctx, out: AudioNode, t: number, level: number): void {
  const g = gainNode(ctx, out);
  strike(g.gain, t, level, 0.28);
  const o = osc(ctx, g, 'sine', 150, t, t + 0.32);
  o.frequency.exponentialRampToValueAtTime(44, t + 0.13);
}

export function snare(ctx: Ctx, out: AudioNode, t: number, level: number): void {
  const g = gainNode(ctx, out);
  strike(g.gain, t, level, 0.13, 0.001);
  burst(ctx, filter(ctx, g, 'bandpass', 1900, 0.8), t, 0.16);
  const body = gainNode(ctx, out);
  strike(body.gain, t, level * 0.5, 0.07);
  osc(ctx, body, 'triangle', 200, t, t + 0.1);
}

export function hat(ctx: Ctx, out: AudioNode, t: number, level: number, open = false): void {
  const g = gainNode(ctx, out);
  strike(g.gain, t, level, open ? 0.16 : 0.035, 0.001);
  burst(ctx, filter(ctx, g, 'highpass', 7200), t, open ? 0.2 : 0.06);
}

/** A woodblock tick, for the clock running down a timeout. */
export function tick(ctx: Ctx, out: AudioNode, t: number, level: number, high = true): void {
  const g = gainNode(ctx, out);
  strike(g.gain, t, level, 0.045, 0.001);
  const f = filter(ctx, g, 'bandpass', high ? 1700 : 1150, 6);
  osc(ctx, f, 'square', high ? 1700 : 1150, t, t + 0.07);
}

// ───────────────────────────────────────────────────────────── the sound effects, by name

export type SfxName =
  | 'click'
  | 'select'
  | 'whistle'
  | 'whistleLong'
  | 'serve'
  | 'pass'
  | 'set'
  | 'spike'
  | 'block'
  | 'touch'
  | 'land'
  | 'pointWon'
  | 'pointLost'
  | 'badge'
  | 'sub'
  | 'great'
  | 'ok'
  | 'poor'
  | 'win'
  | 'lose'
  | 'unlock';

type Sfx = (ctx: Ctx, out: AudioNode, t: number) => void;

const arpeggio = (ctx: Ctx, out: AudioNode, t: number, notes: number[], gap: number, dur: number, level: number, bright?: number): void => {
  notes.forEach((note, i) => pluck(ctx, out, t + i * gap, note, dur, level, bright));
};

export const SFX: Record<SfxName, Sfx> = {
  click: (ctx, out, t) => {
    const g = gainNode(ctx, out);
    strike(g.gain, t, 0.16, 0.05, 0.002);
    const o = osc(ctx, g, 'sine', 1150, t, t + 0.07);
    o.frequency.exponentialRampToValueAtTime(760, t + 0.05);
  },
  select: (ctx, out, t) => {
    arpeggio(ctx, out, t, [79, 86], 0.05, 0.12, 0.13, 3200);
  },
  whistle: (ctx, out, t) => whistle(ctx, out, t, 0.24, 0.13),
  whistleLong: (ctx, out, t) => whistle(ctx, out, t, 0.62, 0.15),
  serve: (ctx, out, t) => contact(ctx, out, t, { bright: 1500, body: 210, level: 0.55, decay: 0.07 }),
  pass: (ctx, out, t) => contact(ctx, out, t, { bright: 1050, body: 170, level: 0.38, decay: 0.06 }),
  set: (ctx, out, t) => contact(ctx, out, t, { bright: 1700, body: 260, level: 0.26, decay: 0.045 }),
  spike: (ctx, out, t) => contact(ctx, out, t, { bright: 2300, body: 150, level: 0.8, decay: 0.09 }),
  block: (ctx, out, t) => {
    contact(ctx, out, t, { bright: 900, body: 120, level: 0.75, decay: 0.11 });
    land(ctx, out, t + 0.02, 0.25);
  },
  touch: (ctx, out, t) => contact(ctx, out, t, { bright: 1300, body: 190, level: 0.22, decay: 0.04 }),
  land: (ctx, out, t) => land(ctx, out, t, 0.42),
  pointWon: (ctx, out, t) => {
    crowd(ctx, out, t, { level: 0.2, dur: 1.5, claps: 34, tone: 1000 });
    arpeggio(ctx, out, t + 0.02, [76, 81], 0.085, 0.22, 0.1, 3600);
  },
  pointLost: (ctx, out, t) => {
    crowd(ctx, out, t, { level: 0.1, dur: 0.9, claps: 4, tone: 520 });
    arpeggio(ctx, out, t + 0.02, [69, 64], 0.11, 0.3, 0.075, 1400);
  },
  badge: (ctx, out, t) => {
    arpeggio(ctx, out, t, [72, 76, 79, 84, 88], 0.055, 0.3, 0.11, 4200);
    hat(ctx, out, t + 0.25, 0.05, true);
  },
  sub: (ctx, out, t) => {
    whistle(ctx, out, t, 0.16, 0.12, 2);
    const g = gainNode(ctx, out);
    g.gain.setValueAtTime(0.0001, t + 0.3);
    g.gain.linearRampToValueAtTime(0.12, t + 0.45);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.8);
    const sweep = filter(ctx, g, 'bandpass', 600, 2);
    sweep.frequency.setValueAtTime(500, t + 0.3);
    sweep.frequency.exponentialRampToValueAtTime(2600, t + 0.75);
    burst(ctx, sweep, t + 0.3, 0.55);
  },
  great: (ctx, out, t) => {
    arpeggio(ctx, out, t, [67, 71, 74, 79], 0.07, 0.6, 0.12, 3800);
    pad(ctx, out, t + 0.22, [67, 71, 74], 0.7, 0.03, 1800);
  },
  ok: (ctx, out, t) => {
    arpeggio(ctx, out, t, [69, 74], 0.1, 0.4, 0.11, 2600);
  },
  poor: (ctx, out, t) => {
    arpeggio(ctx, out, t, [63, 62], 0.16, 0.5, 0.1, 1100);
    bass(ctx, out, t + 0.16, 38, 0.5, 0.16);
  },
  win: (ctx, out, t) => {
    crowd(ctx, out, t, { level: 0.26, dur: 2.8, claps: 90, tone: 1100 });
    const beat = 0.14;
    [72, 76, 79].forEach((note, i) => lead(ctx, out, t + i * beat, note, beat * 0.9, 0.09));
    lead(ctx, out, t + 3 * beat, 84, beat * 5, 0.1);
    pad(ctx, out, t + 3 * beat, [60, 64, 67, 72], 1.1, 0.035, 2200);
    bass(ctx, out, t + 3 * beat, 36, 1.0, 0.2);
  },
  lose: (ctx, out, t) => {
    crowd(ctx, out, t, { level: 0.08, dur: 1.4, claps: 10, tone: 600 });
    const beat = 0.3;
    [69, 67, 65].forEach((note, i) => pluck(ctx, out, t + i * beat, note, 0.55, 0.1, 1500));
    pad(ctx, out, t + 3 * beat, [57, 60, 64], 1.3, 0.035, 900);
    bass(ctx, out, t + 3 * beat, 45, 1.1, 0.16);
  },
  unlock: (ctx, out, t) => {
    arpeggio(ctx, out, t, [72, 79, 84, 88, 91, 96], 0.045, 0.35, 0.09, 5200);
    pad(ctx, out, t + 0.2, [72, 76, 79], 0.9, 0.028, 2600);
  },
};
