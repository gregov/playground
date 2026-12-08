'use strict';
/* Neon Whiskers — engine: maths, input, sound, particles, physics, drawing helpers */

const W = 960, H = 540;      // logical resolution
const RS = 2;                // render scale (canvas is W*RS x H*RS)
const STEP = 1 / 120;        // fixed physics step
const TAU = Math.PI * 2;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
const pick = (arr) => arr[(Math.random() * arr.length) | 0];
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

/** Deterministic PRNG so scenery looks the same every visit. */
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ------------------------------------------------------------------ input */
const Input = {
  down: {}, pressed: {},
  map: {
    ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
    ArrowUp: 'jump', KeyW: 'jump', Space: 'jump',
    ArrowDown: 'down', KeyS: 'down',
    Enter: 'start', KeyP: 'pause', Escape: 'pause', KeyM: 'mute',
  },
  init() {
    addEventListener('keydown', (e) => {
      const a = this.map[e.code];
      if (!a || e.metaKey || e.ctrlKey || e.altKey) return;
      e.preventDefault();
      this.set(a, true);
    });
    addEventListener('keyup', (e) => {
      const a = this.map[e.code];
      if (a) this.set(a, false);
    });
    addEventListener('blur', () => { this.down = {}; });
  },
  set(a, v) {
    if (v && !this.down[a]) this.pressed[a] = true;
    this.down[a] = v;
  },
  take(a) { const v = !!this.pressed[a]; this.pressed[a] = false; return v; },
};

/* ------------------------------------------------------------------ sound */
const Sound = {
  ctx: null, bus: null, muted: false,
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      const c = (this.ctx = new AC());
      this.bus = c.createGain();
      this.bus.gain.value = this.muted ? 0 : 0.6;
      this.bus.connect(c.destination);
      const len = c.sampleRate;
      this.noiseBuf = c.createBuffer(1, len, c.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    } catch (e) { this.ctx = null; }
  },
  toggleMute() {
    this.muted = !this.muted;
    if (this.bus) this.bus.gain.value = this.muted ? 0 : 0.6;
    return this.muted;
  },
  tone(o) {
    const c = this.ctx; if (!c) return;
    try {
      const t = (o.at ?? c.currentTime) + (o.delay || 0);
      const osc = c.createOscillator(), g = c.createGain();
      osc.type = o.type || 'sine';
      osc.frequency.setValueAtTime(o.freq, t);
      if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + o.dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(o.vol ?? 0.15, t + (o.attack ?? 0.008));
      g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
      osc.connect(g); g.connect(this.bus);
      osc.start(t); osc.stop(t + o.dur + 0.03);
    } catch (e) { /* sound is optional: never let it stop the game */ }
  },
  noise(o) {
    const c = this.ctx; if (!c) return;
    try {
      const t = (o.at ?? c.currentTime) + (o.delay || 0);
      const src = c.createBufferSource(); src.buffer = this.noiseBuf;
      const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = o.freq || 1000; f.Q.value = 0.8;
      const g = c.createGain();
      g.gain.setValueAtTime(o.vol ?? 0.1, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
      src.connect(f); f.connect(g); g.connect(this.bus);
      src.start(t); src.stop(t + o.dur + 0.03);
    } catch (e) { /* sound is optional */ }
  },
  jump() { this.tone({ freq: 330, to: 640, dur: 0.14, vol: 0.1 }); },
  land() { this.noise({ dur: 0.07, vol: 0.05, freq: 420 }); },
  collect(i = 0) {
    const f = mtof(84 + [0, 2, 4, 7, 9][i % 5]);
    this.tone({ freq: f, dur: 0.12, type: 'triangle', vol: 0.13 });
    this.tone({ freq: f * 1.5, dur: 0.22, vol: 0.09, delay: 0.06 });
  },
  hurt() {
    this.tone({ freq: 420, to: 90, dur: 0.35, type: 'sawtooth', vol: 0.12 });
    this.noise({ dur: 0.22, vol: 0.1, freq: 1300 });
  },
  meow() {
    this.tone({ freq: 720, to: 1080, dur: 0.11, type: 'triangle', vol: 0.09 });
    this.tone({ freq: 1080, to: 610, dur: 0.26, type: 'triangle', vol: 0.09, delay: 0.11 });
  },
  win() { [0, 4, 7, 12, 16].forEach((n, i) => this.tone({ freq: mtof(72 + n), dur: 0.32, type: 'triangle', vol: 0.13, delay: i * 0.09 })); },
  fanfare() { [0, 4, 7, 12, 7, 12, 16, 19, 24].forEach((n, i) => this.tone({ freq: mtof(67 + n), dur: 0.4, type: 'triangle', vol: 0.13, delay: i * 0.12 })); },
  fail() { [0, -3, -7].forEach((n, i) => this.tone({ freq: mtof(62 + n), dur: 0.36, type: 'sawtooth', vol: 0.08, delay: i * 0.17 })); },
  note(i) {
    const f = [261.63, 293.66, 329.63, 349.23, 392.0, 440.0, 493.88, 523.25][i];
    this.tone({ freq: f, dur: 0.75, type: 'triangle', vol: 0.22 });
    this.tone({ freq: f * 2, dur: 0.4, vol: 0.06 });
  },
  buzz() {
    this.tone({ freq: 110, dur: 0.38, type: 'square', vol: 0.09 });
    this.tone({ freq: 117, dur: 0.38, type: 'square', vol: 0.09 });
  },
  caw() {
    this.tone({ freq: 560, to: 400, dur: 0.11, type: 'sawtooth', vol: 0.045 });
    this.tone({ freq: 540, to: 380, dur: 0.13, type: 'sawtooth', vol: 0.045, delay: 0.17 });
  },
  squeak() { this.tone({ freq: 1500, to: 2100, dur: 0.07, type: 'square', vol: 0.03 }); },
  stomp() { this.tone({ freq: 240, to: 520, dur: 0.12, type: 'square', vol: 0.08 }); this.noise({ dur: 0.1, vol: 0.08, freq: 900 }); },
  boost() { this.noise({ dur: 0.45, vol: 0.12, freq: 2600 }); this.tone({ freq: 190, to: 880, dur: 0.32, vol: 0.09 }); },
  splash() { this.noise({ dur: 0.4, vol: 0.14, freq: 3200 }); },
  enter() { this.tone({ freq: 520, to: 1040, dur: 0.26, vol: 0.11 }); this.tone({ freq: 780, to: 1560, dur: 0.26, vol: 0.06, delay: 0.05 }); },
  tick() { this.tone({ freq: 1250, dur: 0.045, type: 'square', vol: 0.04 }); },
  life() { [0, 7, 12].forEach((n, i) => this.tone({ freq: mtof(79 + n), dur: 0.22, type: 'triangle', vol: 0.12, delay: i * 0.07 })); },
  spicy() { this.tone({ freq: 300, to: 1400, dur: 0.3, type: 'sawtooth', vol: 0.08 }); },
  crunch() { this.noise({ dur: 0.06, vol: 0.1, freq: 2300 }); this.tone({ freq: 170, to: 110, dur: 0.06, type: 'square', vol: 0.04 }); },
  thud() { this.tone({ freq: 130, to: 55, dur: 0.16, vol: 0.16 }); },
  stir() { this.tone({ freq: 250, to: 370, dur: 0.2, type: 'triangle', vol: 0.06 }); },
  woof() {
    for (const d of [0, 0.21]) {
      this.tone({ freq: 250, to: 120, dur: 0.14, type: 'sawtooth', vol: 0.15, delay: d });
      this.noise({ dur: 0.1, vol: 0.09, freq: 700, delay: d });
    }
  },
  plop() { this.tone({ freq: 560, to: 190, dur: 0.11, vol: 0.07 }); this.noise({ dur: 0.08, vol: 0.04, freq: 2600 }); },
  bite() { this.tone({ freq: 620, to: 990, dur: 0.09, type: 'triangle', vol: 0.11 }); this.tone({ freq: 990, to: 1320, dur: 0.1, type: 'triangle', vol: 0.08, delay: 0.08 }); },
  zap() {
    for (let i = 0; i < 6; i++) this.tone({ freq: 1500 - i * 190, to: 90, dur: 0.07, type: 'sawtooth', vol: 0.09, delay: i * 0.045 });
    this.noise({ dur: 0.34, vol: 0.13, freq: 4200 });
  },
};

/** A small generative lo-fi loop: bass, arpeggio and a whisper of hi-hat. */
const Music = {
  timer: null, next: 0, step: 0, tempo: 92,
  prog: [[57, 60, 64, 67], [53, 57, 60, 64], [48, 52, 55, 59], [55, 59, 62, 65]],
  start() {
    if (!Sound.ctx || this.timer) return;
    this.next = Sound.ctx.currentTime + 0.1;
    this.timer = setInterval(() => this.tick(), 80);
  },
  stop() { clearInterval(this.timer); this.timer = null; },
  tick() {
    const c = Sound.ctx;
    if (!c || c.state !== 'running') return;
    if (this.next < c.currentTime) this.next = c.currentTime + 0.05;
    const spb = 60 / this.tempo / 2;
    while (this.next < c.currentTime + 0.3) {
      const s = this.step % 8, chord = this.prog[(this.step >> 3) % 4];
      if (s === 0) Sound.tone({ freq: mtof(chord[0] - 24), dur: spb * 3.4, type: 'triangle', vol: 0.085, at: this.next, attack: 0.02 });
      if (s === 5) Sound.tone({ freq: mtof(chord[2] - 24), dur: spb * 2.2, type: 'triangle', vol: 0.06, at: this.next, attack: 0.02 });
      Sound.tone({ freq: mtof(chord[[0, 2, 1, 3, 2, 1, 3, 2][s]] + 12), dur: spb * 1.7, vol: 0.032, at: this.next, attack: 0.012 });
      if (s % 2 === 1) Sound.noise({ dur: 0.03, vol: 0.012, freq: 8000, at: this.next });
      this.next += spb;
      this.step++;
    }
  },
};

/* -------------------------------------------------------------- particles */
class Particles {
  constructor() { this.p = []; }
  clear() { this.p.length = 0; }
  /** o: a0,a1 angle range · s0,s1 speed · l0,l1 life · z0,z1 size · g gravity · drag · color · glow · shape · spread */
  emit(x, y, n, o = {}) {
    for (let i = 0; i < n; i++) {
      const a = rand(o.a0 ?? 0, o.a1 ?? TAU), s = rand(o.s0 ?? 40, o.s1 ?? 160);
      const life = rand(o.l0 ?? 0.3, o.l1 ?? 0.7);
      this.p.push({
        x: x + rand(-1, 1) * (o.spread || 0), y: y + rand(-1, 1) * (o.spreadY ?? o.spread ?? 0),
        vx: Math.cos(a) * s, vy: Math.sin(a) * s, life, max: life,
        size: rand(o.z0 ?? 2, o.z1 ?? 4),
        color: Array.isArray(o.color) ? pick(o.color) : o.color || '#fff',
        g: o.g ?? 0, drag: o.drag ?? 0, glow: !!o.glow, shape: o.shape || 'dot',
        rot: rand(TAU), vr: rand(-7, 7),
      });
    }
    if (this.p.length > 900) this.p.splice(0, this.p.length - 900);
  }
  update(dt) {
    const p = this.p;
    for (let i = p.length - 1; i >= 0; i--) {
      const q = p[i];
      q.life -= dt;
      if (q.life <= 0) { p[i] = p[p.length - 1]; p.pop(); continue; }
      q.vy += q.g * dt;
      if (q.drag) { const k = Math.exp(-q.drag * dt); q.vx *= k; q.vy *= k; }
      q.x += q.vx * dt; q.y += q.vy * dt; q.rot += q.vr * dt;
    }
  }
  draw(ctx) {
    ctx.save();
    for (const q of this.p) {
      const k = q.life / q.max;
      ctx.globalAlpha = Math.min(1, k * 2.2);
      ctx.globalCompositeOperation = q.glow ? 'lighter' : 'source-over';
      ctx.fillStyle = q.color;
      if (q.shape === 'puff') {
        ctx.globalAlpha = k * 0.45;
        ctx.beginPath(); ctx.arc(q.x, q.y, q.size * (2.2 - k * 1.2), 0, TAU); ctx.fill();
      } else if (q.shape === 'star') {
        starPath(ctx, q.x, q.y, q.size * (0.5 + k), q.rot); ctx.fill();
      } else if (q.shape === 'feather') {
        ctx.beginPath(); ctx.ellipse(q.x, q.y, q.size * 2.2, q.size * 0.7, q.rot, 0, TAU); ctx.fill();
      } else if (q.shape === 'drop') {
        const a = Math.atan2(q.vy, q.vx);
        ctx.beginPath(); ctx.ellipse(q.x, q.y, q.size * 1.8, q.size * 0.6, a, 0, TAU); ctx.fill();
      } else if (q.shape === 'note') {
        ctx.beginPath(); ctx.ellipse(q.x, q.y, q.size, q.size * 0.75, -0.4, 0, TAU); ctx.fill();
        ctx.fillRect(q.x + q.size * 0.7, q.y - q.size * 3, q.size * 0.35, q.size * 3);
      } else {
        ctx.beginPath(); ctx.arc(q.x, q.y, q.size * (0.4 + 0.6 * k), 0, TAU); ctx.fill();
      }
    }
    ctx.restore();
  }
}

/* ---------------------------------------------------------------- physics */
/**
 * Moves a body {x,y,w,h,vx,vy} through world {solids, oneways, minX, maxX}.
 * Solids block from every side; one-way platforms only catch a falling body.
 * A platform may carry its rider via `belt` (px/s) or per-step `dx`.
 */
function moveBody(e, dt, world) {
  const solids = world.solids || [], oneways = world.oneways || [];
  const g = e.onGround && e.ground;
  if (g) {
    if (g.belt) e.x += g.belt * dt;
    if (g.dx) e.x += g.dx;
  }

  e.x += e.vx * dt;
  for (const s of solids) {
    if (e.x < s.x + s.w && e.x + e.w > s.x && e.y < s.y + s.h && e.y + e.h - 0.5 > s.y) {
      const fromLeft = e.x + e.w / 2 < s.x + s.w / 2;
      e.x = fromLeft ? s.x - e.w : s.x + s.w;
      e.vx = 0;
    }
  }
  if (world.minX !== undefined && e.x < world.minX) { e.x = world.minX; if (e.vx < 0) e.vx = 0; }
  if (world.maxX !== undefined && e.x + e.w > world.maxX) { e.x = world.maxX - e.w; if (e.vx > 0) e.vx = 0; }

  const prevBottom = e.y + e.h;
  e.y += e.vy * dt;
  e.onGround = false; e.ground = null;
  for (const s of solids) {
    if (overlap(e, s)) {
      if (e.vy >= 0) { e.y = s.y - e.h; e.vy = 0; e.onGround = true; e.ground = s; }
      else { e.y = s.y + s.h; e.vy = 0; }
    }
  }
  if (e.vy >= 0 && !e.onGround) {
    for (const p of oneways) {
      if (p === e.ignore) continue;
      if (e.x + e.w > p.x + 3 && e.x < p.x + p.w - 3 && prevBottom <= p.y + 1 && e.y + e.h >= p.y) {
        e.y = p.y - e.h; e.vy = 0; e.onGround = true; e.ground = p;
        break;
      }
    }
  }
}

/* ---------------------------------------------------------------- drawing */
if (typeof CanvasRenderingContext2D !== 'undefined' && !CanvasRenderingContext2D.prototype.roundRect) {
  CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, r) {
    r = Math.min(Array.isArray(r) ? r[0] : r || 0, w / 2, h / 2);
    this.moveTo(x + r, y);
    this.arcTo(x + w, y, x + w, y + h, r); this.arcTo(x + w, y + h, x, y + h, r);
    this.arcTo(x, y + h, x, y, r); this.arcTo(x, y, x + w, y, r);
    this.closePath();
  };
}

/** Pre-renders static art once into an offscreen canvas at render scale. */
function makeLayer(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = Math.ceil(w * RS); c.height = Math.ceil(h * RS);
  const x = c.getContext('2d');
  x.scale(RS, RS);
  draw(x, w, h);
  c.lw = w; c.lh = h;
  return c;
}
const blit = (ctx, layer, x = 0, y = 0) => ctx.drawImage(layer, x, y, layer.lw, layer.lh);

function vgrad(ctx, y0, y1, stops) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  stops.forEach((c, i) => g.addColorStop(i / (stops.length - 1), c));
  return g;
}

function rrect(ctx, x, y, w, h, r, fill) {
  ctx.beginPath(); ctx.roundRect(x, y, w, h, r);
  if (fill) ctx.fillStyle = fill;
  ctx.fill();
}

function disc(ctx, x, y, r, fill) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU);
  if (fill) ctx.fillStyle = fill;
  ctx.fill();
}

/** Soft additive light. rgb is an "r,g,b" string. */
function glow(ctx, x, y, r, rgb, a = 1) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(${rgb},${a})`);
  g.addColorStop(0.4, `rgba(${rgb},${a * 0.35})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  const op = ctx.globalCompositeOperation;
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  ctx.globalCompositeOperation = op;
}

function starPath(ctx, x, y, r, rot = 0, points = 4) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const a = rot + (i * Math.PI) / points, rr = i % 2 ? r * 0.38 : r;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
}

/** Neon-style text: bright core with a coloured halo. */
function neonText(ctx, text, x, y, size, rgb, a = 1, align = 'center') {
  ctx.save();
  ctx.font = `800 italic ${size}px "Avenir Next", "Segoe UI", system-ui, sans-serif`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.shadowColor = `rgba(${rgb},${a})`; ctx.shadowBlur = size * 0.9 * RS;
  ctx.fillStyle = `rgba(${rgb},${a})`;
  ctx.fillText(text, x, y);
  ctx.shadowBlur = size * 0.3 * RS;
  ctx.fillStyle = `rgba(255,255,255,${0.85 * a})`;
  ctx.fillText(text, x, y);
  ctx.restore();
}

function label(ctx, text, x, y, size = 12, color = '#fff', align = 'center', weight = 700) {
  ctx.font = `${weight} ${size}px "Avenir Next", "Segoe UI", system-ui, sans-serif`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function spaced(ctx, px) { if ('letterSpacing' in ctx) ctx.letterSpacing = px + 'px'; }

/** A small floating prompt, e.g. "↓ ENTER" above the cat. `ok` paints it gold; otherwise it is muted. */
function pill(ctx, text, x, y, ok = true, color = '#ffd166') {
  spaced(ctx, 1.5);
  ctx.font = '800 11px "Avenir Next", "Segoe UI", system-ui, sans-serif';
  const w = ctx.measureText(text).width + 22;
  rrect(ctx, x - w / 2, y - 11, w, 22, 11, 'rgba(12,10,34,.88)');
  ctx.strokeStyle = ok ? color : 'rgba(255,255,255,.3)'; ctx.lineWidth = 1.5; ctx.stroke();
  label(ctx, text, x, y + 0.5, 11, ok ? color : '#b9b4d8', 'center', 800);
  spaced(ctx, 0);
}

/** Distance from point (px,py) to the segment (ax,ay)-(bx,by). */
function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const k = l2 ? clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1) : 0;
  return Math.hypot(px - ax - dx * k, py - ay - dy * k);
}

/** Row of silhouetted towers with lit windows, for distant skylines. */
function drawSkyline(ctx, w, baseY, rng, o) {
  let x = -30;
  while (x < w + 30) {
    const bw = lerp(o.minW, o.maxW, rng()), bh = lerp(o.minH, o.maxH, rng());
    ctx.fillStyle = o.color;
    ctx.fillRect(x, baseY - bh, bw, bh + 300);
    if (rng() < 0.35) ctx.fillRect(x + bw * 0.45, baseY - bh - 16, 2, 16);
    if (rng() < 0.3) ctx.fillRect(x + bw * 0.15, baseY - bh - 7, bw * 0.35, 7);
    if (o.win) {
      const sx = o.wx || 9, sy = o.wy || 12;
      for (let wy = baseY - bh + 8; wy < baseY + 120; wy += sy) {
        for (let wx = x + 5; wx < x + bw - 6; wx += sx) {
          if (rng() < o.lit) { ctx.fillStyle = o.win[(rng() * o.win.length) | 0]; ctx.fillRect(wx, wy, o.ws || 4, o.wh || 6); }
        }
      }
    }
    x += bw + lerp(-4, 12, rng());
  }
}

/** Icon paths on a 24×24 grid, shared by the HUD (SVG) and the canvas (Path2D). */
const ICONS = {
  laser: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18zM12 6a6 6 0 1 1 0 12a6 6 0 0 1 0-12zM12 9.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 0 0 0-5z',
  piano: 'M10 3v11.1a3.6 3.6 0 1 0 2 3.4V7.6l6-1.5V3z',
  garden: 'M4 20C4 10 10 4 20 4C20 14 14 20 4 20z',
  sushi: 'M3 12c3-5 9-6 13-3l5-4v14l-5-4c-4 3-10 2-13-3z',
  dogs: 'M7.6 10H16.4A2.7 2.7 0 1 1 20.6 12A2.7 2.7 0 1 1 16.4 14H7.6A2.7 2.7 0 1 1 3.4 12A2.7 2.7 0 1 1 7.6 10z',
  fish: 'M14.2 6.6V15A5.2 5.2 0 0 1 3.8 15V11.5L5 8.6L6.2 11.5V15A2.8 2.8 0 0 0 11.8 15V6.6z'
    + 'M13 2a2.3 2.3 0 1 0 0 4.6a2.3 2.3 0 0 0 0-4.6zM13 3.3a1 1 0 1 1 0 2a1 1 0 0 1 0-2z',
  tower: 'M15 3a9 9 0 1 0 6 13a7.5 7.5 0 0 1-6-13z',
  paw: 'M12 11c-3 0-6 3-6 6c0 2 1.6 3 3.4 3c1 0 1.8-.5 2.6-.5s1.6.5 2.6.5c1.8 0 3.4-1 3.4-3c0-3-3-6-6-6z'
    + 'M3.2 8a1.9 2.4 0 1 0 3.8 0a1.9 2.4 0 1 0-3.8 0zM7.600 4.200a1.9 2.4 0 1 0 3.8 0a1.9 2.4 0 1 0-3.8 0z'
    + 'M12.600 4.200a1.9 2.4 0 1 0 3.8 0a1.9 2.4 0 1 0-3.8 0zM17 8a1.9 2.4 0 1 0 3.8 0a1.9 2.4 0 1 0-3.8 0z',
};
const iconSVG = (name) => `<svg viewBox="0 0 24 24" fill-rule="evenodd"><path d="${ICONS[name]}"/></svg>`;
const iconPaths = {};
function drawIcon(ctx, name, x, y, size, fill) {
  const p = iconPaths[name] || (iconPaths[name] = new Path2D(ICONS[name]));
  ctx.save();
  ctx.translate(x - size / 2, y - size / 2); ctx.scale(size / 24, size / 24);
  ctx.fillStyle = fill; ctx.fill(p, 'evenodd');
  ctx.restore();
}
