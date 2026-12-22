'use strict';
/* Pico the Squirrel — sound: every noise and every tune is made here with Web Audio, so there are no files to load.
 * Browsers only allow sound after a key or a tap, so nothing plays until the first one. M turns it all off and on. */

const MUTE_KEY = 'pico-muted';
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

/** 'C5', 'F#4', 'Bb3' to a MIDI note number; '.' (a rest) to null. */
function note(name) {
  const m = /^([A-G])([#b]?)(\d)$/.exec(name);
  if (!m) return null;
  return 12 * (+m[3] + 1) + { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
}

/* ------------------------------------------------------------------ the tunes
 * Each is eight bars over four chords played twice. chords: [bass note, the chord's notes].
 * The patterns have one character per sixteenth of a bar: bass r root, o an octave up, f the fifth;
 * arp a digit picks a note of the chord; drums x hits. lead: one note (or rest) per eighth, eight bars of them. */
const SONGS = {
  forest: {
    bpm: 112,
    chords: [[43, [67, 71, 74, 79]], [40, [64, 67, 71, 76]], [36, [60, 64, 67, 72]], [38, [62, 66, 69, 74]]],
    bass: 'r..rr.f.r..ro.f.', bassLen: 1.8, bassType: 'triangle',
    arp: '0.1.2.1.3.2.1.2.', arpType: 'square', arpVol: 0.05, arpUp: 0,
    lead: 'D5 . G5 . B5 A5 G5 . | E5 . G5 . B5 . A5 G5 | E5 . G5 . C6 B5 A5 G5 | F#5 . A5 . D6 . A5 . | ' +
          'B5 . A5 . G5 . D5 . | E5 . G5 . E5 . B4 . | C5 . E5 . G5 . E5 . | D5 . . . . . . .',
    leadType: 'square', leadVol: 0.05, leadLen: 1.7,
    kick: 'x...x...x...x...', snare: '....x.......x...', hat: '..x...x...x...x.',
  },
  river: {
    bpm: 96,
    chords: [[41, [65, 69, 72, 77]], [38, [62, 65, 69, 74]], [34, [58, 62, 65, 70]], [36, [60, 64, 67, 72]]],
    bass: 'r.....f.r.....f.', bassLen: 5, bassType: 'sine',
    arp: '0123210101232101', arpType: 'triangle', arpVol: 0.06, arpUp: 0,
    lead: 'A4 . C5 . F5 . E5 C5 | D5 . F5 . A5 . F5 D5 | D5 . Bb4 . D5 F5 D5 Bb4 | C5 . E5 . G5 . E5 . | ' +
          'C5 . . A4 C5 . F5 . | F5 . E5 . D5 . A4 . | Bb4 . D5 . F5 . D5 . | E5 . . . C5 . . .',
    leadType: 'sine', leadVol: 0.12, leadLen: 2.6,
    kick: 'x.......x.......', snare: '', hat: '.x.x.x.x.x.x.x.x',
  },
  sky: {
    bpm: 84,
    chords: [[36, [60, 64, 67, 71]], [33, [69, 72, 76, 79]], [29, [65, 69, 72, 76]], [31, [67, 71, 74, 79]]],
    bass: 'r.......f.......', bassLen: 7, bassType: 'sine',
    arp: '0...2...3...1...', arpType: 'sine', arpVol: 0.09, arpUp: 12,
    lead: 'G5 . . . B5 . . . | A5 . . . E5 . . . | A5 . . . C6 . B5 . | D6 . . . . . . . | ' +
          'E6 . . . D6 . . . | C6 . . . A5 . . . | F5 . . . A5 . . . | G5 . . . . . . .',
    leadType: 'triangle', leadVol: 0.1, leadLen: 5,
    kick: '', snare: '', hat: '........x.......',
  },
  tree: {                     // inside the trees, where the little games are
    bpm: 128,
    chords: [[45, [69, 72, 76, 81]], [41, [65, 69, 72, 77]], [48, [60, 64, 67, 72]], [43, [62, 67, 71, 74]]],
    bass: 'r.o.r.o.r.o.f.o.', bassLen: 1.4, bassType: 'triangle',
    arp: '.1.2.1.3.1.2.1.2', arpType: 'triangle', arpVol: 0.05, arpUp: 0,
    lead: 'A4 C5 E5 C5 A4 . E5 . | F4 A4 C5 A4 F4 . C5 . | E5 G5 C6 G5 E5 . G5 . | D5 G5 B5 G5 D5 . B4 . | ' +
          'E5 . A5 . E5 . C5 . | F5 . C5 . A4 . C5 . | G5 . E5 . C5 . E5 . | D5 . . . G4 . . .',
    leadType: 'triangle', leadVol: 0.11, leadLen: 1.2,
    kick: 'x.....x.x.......', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.',
  },
};
for (const s of Object.values(SONGS)) s.notes = s.lead.split(/\s+/).filter((t) => t !== '|').map(note);

/* ------------------------------------------------------------------ the sound box */
const Sound = {
  ac: null, master: null, sfx: null, tune: null, hiss: null,
  muted: (() => { try { return localStorage.getItem(MUTE_KEY) === '1'; } catch { return false; } })(),
  song: null, next: 0, step: 0,
  lastNut: 0, streak: 0,

  /** Called from the first key or tap, which is when a browser lets a page make sound. */
  unlock() {
    if (!this.ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try { this.ac = new AC(); } catch { return; }
      const ac = this.ac;
      this.master = ac.createGain(); this.master.gain.value = this.muted ? 0 : 0.8; this.master.connect(ac.destination);
      this.sfx = ac.createGain(); this.sfx.gain.value = 0.75; this.sfx.connect(this.master);
      this.tune = ac.createGain(); this.tune.gain.value = 0.17; this.tune.connect(this.master);
      this.hiss = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
      const d = this.hiss.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ac.state === 'suspended') this.ac.resume().catch(() => {});
  },

  toggle() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.8, this.ac.currentTime, 0.02);
    try { localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0'); } catch { /* private windows may refuse */ }
    this.show();
  },

  /** The sound button says whether sound is on. */
  show() {
    const b = document.getElementById('mute-btn');
    b.setAttribute('aria-pressed', String(this.muted));
    b.title = this.muted ? 'Sound off (M)' : 'Sound on (M)';
  },

  /** One note gliding from f0 to f1 hertz. */
  tone(type, f0, f1, dur, vol = 0.2, delay = 0, bus = this.sfx, at = 0) {
    const ac = this.ac;
    if (!ac) return;
    const t = at || ac.currentTime + delay;
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(bus);
    o.start(t); o.stop(t + dur + 0.03);
  },

  /** A burst of filtered noise, its filter sweeping from f0 to f1 hertz. */
  noise(dur, vol, f0, f1, type = 'lowpass', delay = 0, q = 0.8, bus = this.sfx, at = 0) {
    const ac = this.ac;
    if (!ac) return;
    const t = at || ac.currentTime + delay;
    const src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    src.buffer = this.hiss; src.loop = true;
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(bus);
    src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.03);
  },

  /** A run of notes, gap seconds apart. */
  run(type, notes, gap, len, vol, delay = 0) {
    notes.forEach((n, i) => { if (n) this.tone(type, mtof(n), mtof(n), len, vol, delay + i * gap); });
  },

  /* ---------------------------------------------------------------- Pico */
  jump(high) {
    this.tone('sine', 380, 760, 0.13, 0.2);
    if (high) { this.tone('triangle', 300, 1200, 0.32, 0.12, 0.02); this.tone('sine', 900, 1800, 0.2, 0.05, 0.1); }
  },
  land(kind, hard) {
    const v = hard ? 1.4 : 1;
    if (kind === 'cloud') this.noise(0.16, 0.08 * v, 2400, 600);
    else if (kind === 'pad' || kind === 'log' || kind === 'sand') { this.tone('sine', 320, 140, 0.1, 0.12 * v); this.noise(0.12, 0.08 * v, 1600, 400, 'bandpass', 0, 1.2); }
    else { this.tone('sine', 150, 70, 0.09, 0.2 * v); this.noise(0.07, 0.1 * v, 700, 180); }
  },
  /** A plain hazelnut: each one eaten soon after the last goes a step further up the scale. */
  nut() {
    const now = this.ac ? this.ac.currentTime : 0;
    this.streak = now - this.lastNut < 0.6 ? Math.min(this.streak + 1, 10) : 0;
    this.lastNut = now;
    const f = mtof(76 + [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24][this.streak]);
    this.tone('triangle', f, f, 0.09, 0.16);
    this.tone('sine', f * 2, f * 2, 0.12, 0.05, 0.03);
  },
  power(kind) {
    this.run('triangle', [72, 76, 79, 84, 88], 0.055, 0.18, 0.13);
    if (kind === 'speed') this.noise(0.45, 0.1, 600, 5000, 'bandpass', 0.05, 2);
    else if (kind === 'big') this.tone('sawtooth', 70, 160, 0.5, 0.12, 0.05);
    else if (kind === 'shield') this.tone('sine', 400, 1300, 0.35, 0.16, 0.05);
    else if (kind === 'jump') { this.tone('sine', 260, 620, 0.12, 0.2, 0.08); this.tone('sine', 620, 330, 0.2, 0.15, 0.2); }
    else if (kind === 'swim') { for (let i = 0; i < 4; i++) this.tone('sine', 400 + i * 160, 1000 + i * 250, 0.12, 0.1, 0.06 + i * 0.07); }
  },
  regrow() { this.tone('sine', 1760, 1760, 0.25, 0.04); this.tone('sine', 2637, 2637, 0.3, 0.03, 0.08); },
  splash(big) {
    this.noise(big ? 0.5 : 0.28, big ? 0.24 : 0.14, 3200, 500, 'lowpass');
    this.tone('sine', 500, 160, big ? 0.2 : 0.12, 0.12);
  },
  stroke() { this.tone('sine', 300, 700, 0.1, 0.1); },
  hurt() {
    this.tone('square', 980, 520, 0.12, 0.1);
    this.tone('square', 760, 400, 0.14, 0.08, 0.1);
    this.noise(0.12, 0.22, 1400, 300, 'lowpass');
  },
  shield() { this.tone('sine', 700, 1500, 0.14, 0.14); this.tone('sine', 1500, 900, 0.12, 0.07, 0.08); },
  poof() { this.noise(0.3, 0.16, 3000, 400, 'bandpass', 0, 0.9); this.tone('sine', 600, 220, 0.25, 0.08); },
  lost() { this.run('triangle', [72, 67, 64, 60, 55], 0.13, 0.22, 0.16); this.tone('sine', 700, 120, 0.9, 0.1); },
  whoops() { this.tone('sine', 1400, 200, 1.1, 0.16); },                        // a slide whistle, all the way down
  whoosh() { this.noise(1.1, 0.2, 300, 3500, 'bandpass', 0, 1.1); this.tone('sine', 200, 1400, 1, 0.1); },

  /* ---------------------------------------------------------------- the creatures */
  bonk() { this.tone('sine', 300, 700, 0.09, 0.22); this.tone('sine', 700, 350, 0.14, 0.14, 0.08); },
  knock() {
    this.tone('square', 200, 60, 0.16, 0.14);
    this.noise(0.12, 0.25, 1800, 300);
    this.tone('sine', 400, 1600, 0.4, 0.08, 0.12);                               // and up it goes
  },
  snap() { this.noise(0.18, 0.12, 900, 300, 'bandpass', 0, 3); this.tone('sawtooth', 140, 90, 0.18, 0.07); },
  cry(x) {
    if (!near(x)) return;
    for (let i = 0; i < 2; i++) this.tone('sawtooth', 2300, 1500, 0.28, 0.05, i * 0.3);
    this.noise(0.5, 0.06, 4000, 2500, 'bandpass', 0, 4);
  },
  dive(x) { if (near(x)) this.noise(0.6, 0.14, 500, 3000, 'bandpass', 0, 2); },
  jaws(x) { if (near(x)) this.run('sawtooth', [40, 41, 40, 41], 0.18, 0.15, 0.1); },
  rush(x) { if (near(x)) this.noise(0.6, 0.12, 300, 900, 'bandpass', 0, 1.5); },
  leap(x) { if (near(x)) this.splash(false); },

  /* ---------------------------------------------------------------- doors, menus and the end of a level */
  click() { this.tone('triangle', 660, 660, 0.06, 0.12); this.tone('triangle', 990, 990, 0.08, 0.1, 0.05); },
  door() { this.noise(0.5, 0.12, 2500, 200, 'bandpass', 0, 1.4); this.run('sine', [79, 74, 67], 0.1, 0.2, 0.1); },
  away() { this.noise(0.5, 0.12, 200, 2500, 'bandpass', 0, 1.4); this.run('sine', [67, 74, 79], 0.1, 0.2, 0.1); },
  cleared() {
    this.run('square', [67, 72, 76, 79], 0.1, 0.16, 0.08);
    this.run('triangle', [84, 84], 0.18, 0.45, 0.15, 0.4);
    this.tone('triangle', mtof(48), mtof(48), 0.8, 0.2, 0.4);
  },
  over() { this.run('triangle', [67, 66, 65, 64], 0.28, 0.32, 0.15); this.tone('triangle', mtof(52), mtof(40), 1, 0.12, 1.1); },
  won() {
    this.run('square', [60, 64, 67, 72, 67, 72, 76, 79], 0.09, 0.16, 0.07);
    for (const n of [72, 76, 79, 84]) this.tone('triangle', mtof(n), mtof(n), 1.6, 0.08, 0.8);
    for (let i = 0; i < 10; i++) this.tone('sine', mtof(96 + [0, 4, 7, 12][i % 4]), mtof(96 + [0, 4, 7, 12][i % 4]), 0.2, 0.04, 0.9 + i * 0.09);
  },

  /* ---------------------------------------------------------------- the little games inside the trees */
  flip() { this.noise(0.06, 0.12, 2500, 1200, 'bandpass', 0, 1.5); },
  pair() { this.run('triangle', [76, 81, 88], 0.07, 0.2, 0.14); },
  miss() { this.tone('square', 220, 180, 0.18, 0.07); this.tone('square', 196, 160, 0.22, 0.07, 0.15); },
  pip() { this.tone('square', 1100, 1100, 0.03, 0.05); },
  gold() { this.run('square', [72, 76, 79, 84], 0.05, 0.12, 0.08); },
  caught() { this.tone('sawtooth', 700, 120, 0.6, 0.1); },
  bowl() { this.knock(); },
  bounce() { this.tone('sine', 520, 520, 0.06, 0.16); },
  wall() { this.tone('sine', 380, 380, 0.04, 0.08); },
  brick(broken) {
    if (broken) { this.noise(0.14, 0.2, 2400, 500, 'bandpass', 0, 1); this.tone('triangle', 900, 1300, 0.08, 0.1); }
    else this.tone('square', 330, 330, 0.06, 0.08);
  },
  drop() { this.tone('triangle', 500, 140, 0.45, 0.14); },
  miniWon() { this.run('triangle', [72, 76, 79, 84, 79, 84], 0.09, 0.2, 0.15); },
  miniLost() { this.run('triangle', [64, 63, 62], 0.22, 0.3, 0.13); },

  /* ---------------------------------------------------------------- music */
  /** Which tune should be playing: a name from SONGS, or null for none. Changing it starts the new one from the top. */
  play(name) {
    if (name === this.song) return;
    this.song = name; this.step = 0;
    if (this.ac) this.next = this.ac.currentTime + 0.1;
  },

  /** Called every frame: book the notes of the next moment. */
  tick() {
    const ac = this.ac, s = SONGS[this.song];
    if (!ac || !s || ac.state !== 'running') return;
    if (this.next < ac.currentTime - 0.25) this.next = ac.currentTime + 0.05;       // the tab was asleep
    const d = 60 / s.bpm / 4;
    while (this.next < ac.currentTime + 0.12) {
      this.beat(s, this.step, this.next, d);
      this.next += d;
      this.step = (this.step + 1) % 128;
    }
  },

  beat(s, step, t, d) {
    const [root, chord] = s.chords[(step >> 4) & 3], i = step & 15, bus = this.tune;
    const b = s.bass[i];
    if (b !== '.') {
      const n = root + (b === 'o' ? 12 : b === 'f' ? 7 : 0);
      this.tone(s.bassType, mtof(n), mtof(n), d * s.bassLen, 0.5, 0, bus, t);
    }
    const a = s.arp[i];
    if (a !== '.') { const n = chord[+a] + s.arpUp; this.tone(s.arpType, mtof(n), mtof(n), d * 1.5, s.arpVol * 6, 0, bus, t); }
    if (step % 2 === 0) {
      const n = s.notes[step >> 1];
      if (n) this.tone(s.leadType, mtof(n), mtof(n), d * 2 * s.leadLen, s.leadVol * 6, 0, bus, t);
    }
    if (s.kick[i] === 'x') this.tone('sine', 130, 46, 0.13, 0.6, 0, bus, t);
    if (s.snare[i] === 'x') this.noise(0.1, 0.2, 2400, 1200, 'bandpass', 0, 0.7, bus, t);
    if (s.hat[i] === 'x') this.noise(0.03, 0.06, 7000, 6000, 'highpass', 0, 0.7, bus, t);
  },
};

/** Is this spot in the forest close enough to the window to be heard? Only while the game is being played. */
const near = (x) => mode === 'play' && x > cam.x - 150 && x < cam.x + view.ww + 150;

addEventListener('keydown', (e) => {
  Sound.unlock();
  if (e.code === 'KeyM' && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) Sound.toggle();
}, true);
addEventListener('pointerdown', () => Sound.unlock(), true);
