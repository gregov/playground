'use strict';
/* Run, Kitty, Run! — engine: maths, the camera and its projection, daylight, input and sound. */

const TAU = Math.PI * 2;
const STEP = 1 / 120;                 // fixed physics step

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
const irand = (a, b) => Math.floor(rand(a, b + 1));
const pick = (arr) => arr[(Math.random() * arr.length) | 0];
const chance = (p) => Math.random() < p;
const approach = (v, to, step) => (v < to ? Math.min(to, v + step) : Math.max(to, v - step));
const damp = (v, to, rate, dt) => v + (to - v) * (1 - Math.exp(-rate * dt));
const easeOut = (t) => 1 - (1 - t) ** 3;
const smooth = (t) => t * t * (3 - 2 * t);

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0;
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Repeatable noise from an integer seed and an index: 0..1. Keeps scenery details still from frame to frame. */
function hash(seed, i) {
  let h = (seed ^ Math.imul(i + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/* ------------------------------------------------------------------ canvas */
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d', { alpha: false });
const view = { w: 1280, h: 720, dpr: 1, cx: 640, hor: 173, f: 640 };

function resizeView() {
  const w = Math.max(280, window.innerWidth), h = Math.max(220, window.innerHeight);
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  const budget = 2.6e6;                               // keep big screens smooth
  if (w * h * dpr * dpr > budget) dpr = Math.sqrt(budget / (w * h));
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  view.w = w; view.h = h; view.dpr = dpr;
  view.cx = w / 2;
  view.f = Math.min(h * 0.9, w * 1.05);               // portrait screens zoom out so three lanes still fit
  // The horizon sits high on a wide screen. On a tall one it drops, keeping the cat in the lower third.
  view.hor = clamp(h * 0.7 - view.f * 0.694, h * 0.24, h * 0.42);
}
addEventListener('resize', resizeView);
resizeView();

/* ------------------------------------------------------------------ camera
 * World units are metres-ish: x across the street, y up, z along it (the cat runs towards +z).
 * The camera never turns: it sits behind and above the cat, and the horizon is simply drawn
 * high on the screen. That keeps every vertical edge vertical, so boxes are cheap to draw. */
const cam = { x: 0, y: 5, z: -7.2, dist: 7.2, height: 5, ground: 0, tilt: 0, shake: 0, sx: 0, sy: 0 };   // tilt: 0 looking down the street, 1 level with the clouds
const NEAR = 0.8;
let CX = 640, HOR = 173, FOC = 640;   // this frame's screen centre, horizon line and focal length

const SK = (z) => FOC / (z - cam.z);
const SX = (x, z) => CX + (x - cam.x) * FOC / (z - cam.z);
const SY = (y, z) => HOR - (y - cam.y) * FOC / (z - cam.z);

/** A rectangle facing the camera (constant z). */
function rectZ(x0, x1, y0, y1, z) {
  const k = FOC / (z - cam.z);
  ctx.fillRect(CX + (x0 - cam.x) * k, HOR - (y1 - cam.y) * k, (x1 - x0) * k, (y1 - y0) * k);
}

/** A wall running along the street (constant x). */
function fillX(x, y0, y1, z0, z1) {
  const zn = cam.z + NEAR;
  if (z0 < zn) z0 = zn;
  if (z1 <= z0) return;
  const k0 = FOC / (z0 - cam.z), k1 = FOC / (z1 - cam.z), dx = x - cam.x;
  const ax = CX + dx * k0, bx = CX + dx * k1;
  ctx.beginPath();
  ctx.moveTo(ax, HOR - (y0 - cam.y) * k0);
  ctx.lineTo(ax, HOR - (y1 - cam.y) * k0);
  ctx.lineTo(bx, HOR - (y1 - cam.y) * k1);
  ctx.lineTo(bx, HOR - (y0 - cam.y) * k1);
  ctx.fill();
}

/** A floor, roof or ceiling (constant y). */
function fillY(y, x0, x1, z0, z1) {
  const zn = cam.z + NEAR;
  if (z0 < zn) z0 = zn;
  if (z1 <= z0) return;
  const k0 = FOC / (z0 - cam.z), k1 = FOC / (z1 - cam.z), dy = y - cam.y;
  const ay = HOR - dy * k0, by = HOR - dy * k1;
  ctx.beginPath();
  ctx.moveTo(CX + (x0 - cam.x) * k0, ay);
  ctx.lineTo(CX + (x1 - cam.x) * k0, ay);
  ctx.lineTo(CX + (x1 - cam.x) * k1, by);
  ctx.lineTo(CX + (x0 - cam.x) * k1, by);
  ctx.fill();
}

/** Any flat polygon given as [x, y, z, x, y, z, …]; leaves the path open for fill or stroke. */
function poly3(pts) {
  const zn = cam.z + NEAR;
  ctx.beginPath();
  for (let i = 0; i < pts.length; i += 3) {
    const k = FOC / (Math.max(pts[i + 2], zn) - cam.z);
    const sx = CX + (pts[i] - cam.x) * k, sy = HOR - (pts[i + 1] - cam.y) * k;
    if (i) ctx.lineTo(sx, sy); else ctx.moveTo(sx, sy);
  }
  ctx.closePath();
}

/** A round thing standing at depth z, drawn flat to the camera. */
function disc(x, y, z, r) {
  const k = FOC / (z - cam.z);
  ctx.beginPath();
  ctx.arc(CX + (x - cam.x) * k, HOR - (y - cam.y) * k, r * k, 0, TAU);
  ctx.fill();
}

function rrect(x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/* ------------------------------------------------------------------ daylight
 * A run slides from day through a golden hour into night and back. Every colour in the world
 * goes through shade(), which tints it with the ambient light and (far away) with haze. */
const rgbOf = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const cssOf = (c) => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

const SKY_KEYS = [
  { t: 0.00, top: '#3f9be8', bot: '#c9e9fb', amb: [1, 1, 1], haze: '#cfe6f6', night: 0, sun: 0.45 },
  { t: 0.20, top: '#3f9be8', bot: '#c9e9fb', amb: [1, 1, 1], haze: '#cfe6f6', night: 0, sun: 0.7 },
  { t: 0.42, top: '#4795e0', bot: '#d6e8f2', amb: [1, 1, 0.98], haze: '#d5e6f0', night: 0, sun: 0.5 },
  { t: 0.52, top: '#4f6fc0', bot: '#ffcf8f', amb: [1.03, 0.9, 0.76], haze: '#ffd7a6', night: 0.12, sun: 0.13 },
  { t: 0.60, top: '#2c2c74', bot: '#ee7f8c', amb: [0.82, 0.68, 0.8], haze: '#c98aa6', night: 0.6, sun: -0.12 },
  { t: 0.68, top: '#0b1030', bot: '#27306a', amb: [0.52, 0.56, 0.8], haze: '#2a3168', night: 1, sun: -0.5 },
  { t: 0.88, top: '#0b1030', bot: '#27306a', amb: [0.52, 0.56, 0.8], haze: '#2a3168', night: 1, sun: -0.5 },
  { t: 0.95, top: '#5a78c4', bot: '#ffc2a2', amb: [0.93, 0.82, 0.82], haze: '#f3c3b0', night: 0.3, sun: 0.05 },
  { t: 1.00, top: '#3f9be8', bot: '#c9e9fb', amb: [1, 1, 1], haze: '#cfe6f6', night: 0, sun: 0.45 },
].map((k) => ({ ...k, top: rgbOf(k.top), bot: rgbOf(k.bot), haze: rgbOf(k.haze) }));

const Light = {
  t: -1, night: 0, sun: 0.5,
  top: 'rgb(63,155,232)', bot: 'rgb(201,233,251)', botRGB: [201, 233, 251],
  haze: [207, 230, 246],
  hazeCss: 'rgb(207,230,246)', mountain: '#8fa9cf', snow: '#eef4fb', skyline: '#9fb4cf', cloud: '#ffffff',
  cloudLit: [250, 253, 255], cloudDim: [211, 232, 249],      // the clouds she flies through: sunlit tops, shaded bellies
  mult: [[1, 1, 1], [1, 1, 1], [1, 0.97, 0.91]],
  caches: [new Map(), new Map(), new Map()],

  /** t is the time of day, 0..1 (0 = morning, 0.5 = golden hour, 0.78 = midnight). */
  set(t, force) {
    t -= Math.floor(t);
    if (!force && Math.abs(t - this.t) < 0.003) return;
    this.t = t;
    let i = 0;
    while (i < SKY_KEYS.length - 2 && SKY_KEYS[i + 1].t <= t) i++;
    const a = SKY_KEYS[i], b = SKY_KEYS[i + 1];
    const u = clamp((t - a.t) / (b.t - a.t), 0, 1);
    const top = mix3(a.top, b.top, u), bot = mix3(a.bot, b.bot, u);
    this.top = cssOf(top); this.bot = cssOf(bot); this.botRGB = bot;
    this.haze = mix3(a.haze, b.haze, u);
    this.hazeCss = cssOf(this.haze);
    this.night = lerp(a.night, b.night, u);
    this.sun = lerp(a.sun, b.sun, u);
    const amb = mix3(a.amb, b.amb, u);
    this.mult[0] = amb;
    this.mult[1] = mix3(amb, [1, 1, 1], 0.55);       // the cat and the dog stay easy to see after dark
    this.mountain = cssOf(mix3(this.haze, mix3([86, 110, 160], top, 0.35), 0.55));
    this.snow = cssOf(mix3(this.haze, [255, 255, 255], 0.7 - this.night * 0.35));
    this.skyline = cssOf(mix3(this.haze, mix3([96, 108, 138], top, 0.3), 0.5));
    this.cloud = cssOf(mix3([255, 255, 255], bot, 0.25 + this.night * 0.45));
    this.cloudLit = mix3([255, 255, 255], bot, 0.1 + this.night * 0.42);
    this.cloudDim = mix3(this.cloudLit, mix3(top, this.haze, 0.5), 0.34);
    this.caches[0].clear();
    this.caches[1].clear();
  },
};

let lightMode = 0;      // 0 the street · 1 the cat and the dog · 2 lamplit rooms

/** hex is '#rrggbb'; l brightens or darkens a face; fog (0..5) blends towards the horizon haze. */
function shade(hex, l = 1, fog = 0) {
  const cache = Light.caches[lightMode];
  const key = fog ? hex + l + 'f' + fog : hex + l;
  let c = cache.get(key);
  if (c !== undefined) return c;
  const n = parseInt(hex.slice(1), 16), m = Light.mult[lightMode];
  let r = ((n >> 16) & 255) * l * m[0], g = ((n >> 8) & 255) * l * m[1], b = (n & 255) * l * m[2];
  if (fog) {
    const t = fog * 0.15, h = Light.haze;
    r += (h[0] - r) * t; g += (h[1] - g) * t; b += (h[2] - b) * t;
  }
  c = `rgb(${Math.min(255, r) | 0},${Math.min(255, g) | 0},${Math.min(255, b) | 0})`;
  cache.set(key, c);
  return c;
}

/** How hazy something at depth z should look: 0 (clear) to 5. */
const fogOf = (z) => { const d = z - cam.z; return d < 70 ? 0 : d > 160 ? 5 : ((d - 70) / 18) | 0; };

/* ------------------------------------------------------------------ input
 * Everything becomes a queue of actions: left, right, jump, roll, start, pause, mute, tap. */
const Input = {
  queue: [],
  touch: false,
  keymap: {
    ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
    ArrowUp: 'jump', KeyW: 'jump', Space: 'jump',
    ArrowDown: 'roll', KeyS: 'roll',
    Enter: 'start', KeyP: 'pause', Escape: 'pause', KeyM: 'mute',
  },
  init(stage) {
    addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const a = this.keymap[e.code];
      if (!a) return;
      e.preventDefault();
      if (!e.repeat) this.queue.push(a);
    });

    // Swipes fire as soon as the finger has travelled far enough, not on release.
    let id = null, x0 = 0, y0 = 0, t0 = 0, used = false;
    stage.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') this.touch = true;
      if (e.target.closest('button, a')) return;
      id = e.pointerId; x0 = e.clientX; y0 = e.clientY; t0 = performance.now(); used = false;
    });
    stage.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id || used) return;
      const dx = e.clientX - x0, dy = e.clientY - y0;
      if (Math.abs(dx) < 24 && Math.abs(dy) < 24) return;
      used = true;
      this.queue.push(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'roll' : 'jump'));
    });
    const end = (e) => {
      if (e.pointerId !== id) return;
      if (!used && e.type === 'pointerup' && performance.now() - t0 < 320) this.queue.push('tap');
      id = null;
    };
    stage.addEventListener('pointerup', end);
    stage.addEventListener('pointercancel', end);
  },
  take() { const q = this.queue; this.queue = []; return q; },
};

/* ------------------------------------------------------------------ sound
 * Everything is synthesised with WebAudio: no files to load. */
const MUTE_KEY = 'run-kitty-run-muted';
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

const Sound = {
  ac: null, master: null, sfx: null, tune: null, hiss: null,
  muted: false,
  music: { on: false, next: 0, step: 0 },

  load() { try { this.muted = localStorage.getItem(MUTE_KEY) === '1'; } catch (e) { /* storage unavailable */ } },

  /** Browsers only allow audio after a key or a tap, so this is called from the first one. */
  unlock() {
    if (!this.ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try { this.ac = new AC(); } catch (e) { return; }
      const ac = this.ac;
      this.master = ac.createGain();
      this.master.gain.value = this.muted ? 0 : 0.9;
      this.master.connect(ac.destination);
      this.sfx = ac.createGain(); this.sfx.gain.value = 0.8; this.sfx.connect(this.master);
      this.tune = ac.createGain(); this.tune.gain.value = 0.2; this.tune.connect(this.master);
      const len = ac.sampleRate;
      this.hiss = ac.createBuffer(1, len, ac.sampleRate);
      const d = this.hiss.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ac.state === 'suspended') this.ac.resume().catch(() => {});
  },

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.9;
    try { localStorage.setItem(MUTE_KEY, m ? '1' : '0'); } catch (e) { /* ignore */ }
  },

  /** One oscillator note gliding from f0 to f1. */
  tone(type, f0, f1, dur, vol = 0.2, delay = 0, bus = null, at = 0) {
    const ac = this.ac;
    if (!ac) return;
    const t = at || ac.currentTime + delay;
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(bus || this.sfx);
    o.start(t); o.stop(t + dur + 0.03);
  },

  /** A burst of filtered noise sweeping from one frequency to another. */
  noise(dur, vol, f0, f1, type = 'lowpass', delay = 0, q = 0.8, bus = null, at = 0) {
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
    src.connect(f); f.connect(g); g.connect(bus || this.sfx);
    src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.03);
  },

  jump() { this.tone('sine', 430, 800, 0.15, 0.2); this.tone('triangle', 640, 1100, 0.1, 0.06, 0.02); },
  roll() { this.noise(0.26, 0.16, 500, 1700, 'bandpass', 0, 1.4); },
  land() { this.noise(0.09, 0.14, 320, 110); },
  fish(streak) {
    const f = 880 * Math.pow(2, Math.min(streak, 14) / 12);
    this.tone('triangle', f, f, 0.08, 0.16);
    this.tone('sine', f * 1.5, f * 1.5, 0.12, 0.1, 0.05);
  },
  power() { [72, 76, 79, 84].forEach((n, i) => this.tone('triangle', mtof(n), mtof(n), 0.16, 0.18, i * 0.06)); },
  bark(delay = 0) {
    this.tone('sawtooth', 200, 82, 0.17, 0.34, delay);
    this.tone('square', 142, 68, 0.15, 0.16, delay + 0.004);
    this.noise(0.14, 0.32, 1500, 480, 'bandpass', delay, 1.1);
  },
  woof() { this.bark(0); this.bark(0.23); },
  meow() {
    const ac = this.ac;
    if (!ac) return;
    const t = ac.currentTime;
    const o = ac.createOscillator(), f = ac.createBiquadFilter(), g = ac.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(560, t);
    o.frequency.linearRampToValueAtTime(930, t + 0.09);
    o.frequency.exponentialRampToValueAtTime(430, t + 0.42);
    f.type = 'bandpass'; f.frequency.value = 1700; f.Q.value = 2.2;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.4, t + 0.04);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.44);
    o.connect(f); f.connect(g); g.connect(this.sfx);
    o.start(t); o.stop(t + 0.5);
  },
  bonk() { this.tone('sine', 190, 55, 0.2, 0.5); this.noise(0.12, 0.3, 900, 200); this.meow(); },
  bell() {
    for (const d of [0, 0.3]) { this.tone('sine', 1568, 1568, 0.5, 0.14, d); this.tone('sine', 2093, 2093, 0.4, 0.08, d); }
  },
  honk() { this.tone('square', 349, 349, 0.36, 0.09); this.tone('square', 440, 440, 0.36, 0.09); },
  flap() { this.noise(0.2, 0.07, 1800, 700, 'bandpass', 0, 2); },
  wings() {
    [67, 72, 76, 79, 84].forEach((n, i) => this.tone('triangle', mtof(n), mtof(n) * 1.01, 0.2, 0.16, i * 0.07));
    this.noise(0.7, 0.12, 400, 2600, 'bandpass', 0, 1.2);
  },
  swoop(up) { this.noise(0.16, 0.07, up ? 900 : 2200, up ? 2400 : 800, 'bandpass', 0, 1.6); },
  bubble() { this.tone('sine', 320, 980, 0.28, 0.22); this.tone('sine', 640, 1960, 0.22, 0.08, 0.05); },
  boing() { this.tone('sine', 260, 620, 0.12, 0.3); this.tone('sine', 620, 330, 0.2, 0.22, 0.1); },
  pop() { this.tone('sine', 900, 240, 0.09, 0.26); this.noise(0.06, 0.2, 3000, 900, 'highpass'); },
  caught() {
    this.woof();
    [64, 60, 57, 52].forEach((n, i) => this.tone('triangle', mtof(n), mtof(n) * 0.97, 0.26, 0.2, 0.5 + i * 0.17));
  },

  /* A small loop: bass, a plucked arpeggio and a soft beat over C – Am – F – G. */
  startMusic() {
    if (!this.ac) return;
    this.music.on = true; this.music.step = 0; this.music.next = this.ac.currentTime + 0.08;
  },
  stopMusic() { this.music.on = false; },
  tick(tempo = 1) {
    const ac = this.ac, m = this.music;
    if (!ac || !m.on || ac.state !== 'running') return;
    if (m.next < ac.currentTime - 0.25) m.next = ac.currentTime + 0.05;   // the tab was asleep
    const sixteenth = 60 / (124 * tempo) / 4;
    while (m.next < ac.currentTime + 0.12) {
      this.musicStep(m.step, m.next, sixteenth);
      m.next += sixteenth;
      m.step = (m.step + 1) % 64;
    }
  },
  musicStep(step, t, d) {
    const bar = (step >> 4) & 3, s = step & 15, bus = this.tune;
    const root = [36, 33, 29, 31][bar];
    const chord = [[60, 64, 67, 72], [57, 60, 64, 69], [53, 57, 60, 65], [55, 59, 62, 67]][bar];
    if (s === 0 || s === 6 || s === 8 || s === 11 || s === 14) {
      const n = root + (s === 11 ? 12 : s === 14 ? 7 : 0);
      this.tone('triangle', mtof(n), mtof(n), d * 2.2, 0.55, 0, bus, t);
    }
    if (s % 2 === 0) {
      const n = chord[[0, 1, 2, 1, 3, 2, 1, 2][s >> 1]] + 12;
      this.tone('square', mtof(n), mtof(n), d * 1.6, 0.085, 0, bus, t);
    }
    if (s % 4 === 0) this.tone('sine', 130, 46, 0.13, 0.7, 0, bus, t);                          // kick
    if (s % 8 === 4) this.noise(0.1, 0.22, 2400, 1200, 'bandpass', 0, 0.7, bus, t);             // snare
    if (s % 2 === 1) this.noise(0.03, 0.07, 7000, 6000, 'highpass', 0, 0.7, bus, t);            // hat
  },
};
