'use strict';
/* Pico the Squirrel — engine: maths, the canvas and how much of the world it shows, and input. */

const TAU = Math.PI * 2;
const STEP = 1 / 120;                 // fixed physics step

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => t * t * (3 - 2 * t);
const rand = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
const approach = (v, to, step) => (v < to ? Math.min(to, v + step) : Math.max(to, v - step));
const damp = (v, to, rate, dt) => v + (to - v) * (1 - Math.exp(-rate * dt));

/** Repeatable noise from an integer seed and an index: 0..1. Keeps scenery details still from frame to frame. */
function hash(seed, i) {
  let h = (seed ^ Math.imul(i + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/* ------------------------------------------------------------------ canvas
 * Everything is drawn in forest units. The window always shows at least VIEW_W by VIEW_H of them:
 * a wide screen sees further ahead, a tall one sees more sky. */
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d', { alpha: false });
const VIEW_W = 560, VIEW_H = 470;
const view = { w: 1280, h: 720, dpr: 1, scale: 1.5, ww: 853, wh: 480 };   // ww, wh: the window in forest units

function resizeView() {
  const w = Math.max(280, window.innerWidth), h = Math.max(220, window.innerHeight);
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  const budget = 2.6e6;                               // keep big screens smooth
  if (w * h * dpr * dpr > budget) dpr = Math.sqrt(budget / (w * h));
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  view.w = w; view.h = h; view.dpr = dpr;
  view.scale = Math.min(w / VIEW_W, h / VIEW_H);
  view.ww = w / view.scale;
  view.wh = h / view.scale;
}
addEventListener('resize', resizeView);
resizeView();

/* ------------------------------------------------------------------ input
 * Keys are matched by where they sit on the keyboard, so A and D work on any layout. */
const KEY_LEFT = ['ArrowLeft', 'KeyA'], KEY_RIGHT = ['ArrowRight', 'KeyD'];
const KEY_JUMP = ['Space', 'ArrowUp', 'KeyW'], KEY_UP = ['ArrowUp', 'KeyW'], KEY_DOWN = ['ArrowDown', 'KeyS'];

const Input = {
  keys: new Set(),
  pad: 0,                 // the thumb pad: -1 left, 1 right
  thumb: false,           // the thumb jump button is held
  low: false,             // the thumb duck button is held
  pressed: false,         // a fresh jump press, waiting for the next physics step
  fire: false,            // a fresh press of Space or Enter: "do it", in the little games inside the trees
  taps: [],               // where the picture has been clicked or tapped since the last step, in forest units
  menu: [],               // 'go' and 'pause', for the screens

  held(codes) { return codes.some((c) => this.keys.has(c)); },
  get dir() { return this.pad || (this.held(KEY_RIGHT) ? 1 : 0) - (this.held(KEY_LEFT) ? 1 : 0); },
  get jump() { return this.thumb || this.held(KEY_JUMP); },
  get up() { return this.thumb || this.held(KEY_UP); },
  get down() { return this.low || this.held(KEY_DOWN); },

  release() {
    this.keys.clear();
    this.pad = 0; this.thumb = this.low = this.pressed = this.fire = false;
    this.taps.length = 0;
    delete this.padEl.dataset.dir;
    this.jumpEl.classList.remove('down');
    this.duckEl.classList.remove('down');
  },

  listen() {
    const scrolls = new Set([...KEY_LEFT, ...KEY_RIGHT, ...KEY_JUMP, ...KEY_DOWN]);
    addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (scrolls.has(e.code)) e.preventDefault();
      if (e.repeat) return;
      if (e.code === 'Enter' || e.code === 'Space') { this.menu.push('go'); this.fire = true; }
      if (e.code === 'KeyP' || e.code === 'Escape') this.menu.push('pause');
      if (KEY_JUMP.includes(e.code)) this.pressed = true;
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));

    // one pad for both directions, so a thumb can slide from left to right without lifting
    const pad = this.padEl = document.getElementById('pad');
    const steer = (e) => {
      const box = pad.getBoundingClientRect();
      this.pad = e.clientX < box.left + box.width / 2 ? -1 : 1;
      pad.dataset.dir = this.pad;
    };
    const letGo = () => { this.pad = 0; delete pad.dataset.dir; };
    pad.addEventListener('pointerdown', (e) => { pad.setPointerCapture(e.pointerId); steer(e); });
    pad.addEventListener('pointermove', (e) => { if (pad.hasPointerCapture(e.pointerId)) steer(e); });
    pad.addEventListener('pointerup', letGo);
    pad.addEventListener('pointercancel', letGo);

    // buttons that count for as long as a thumb is on them
    const button = (id, hold) => {
      const el = document.getElementById(id);
      const lift = () => { hold(false); el.classList.remove('down'); };
      el.addEventListener('pointerdown', (e) => { el.setPointerCapture(e.pointerId); hold(true); el.classList.add('down'); });
      el.addEventListener('pointerup', lift);
      el.addEventListener('pointercancel', lift);
      return el;
    };
    this.jumpEl = button('jump-btn', (on) => { this.thumb = on; if (on) this.pressed = true; });
    this.duckEl = button('duck-btn', (on) => { this.low = on; });

    canvas.addEventListener('pointerdown', (e) => this.taps.push({ x: e.clientX / view.scale, y: e.clientY / view.scale }));

    document.addEventListener('contextmenu', (e) => e.preventDefault());
  },
};
