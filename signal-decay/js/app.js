'use strict';
/* app: the canvas, the frame loop and the controls (the browser's side of playground-native's common/app.c).
 *
 * The screen is laid out as 1280x720 "screen pixels"; the canvas holds as many device pixels as the page shows it at,
 * and app.k turns screen pixels into canvas pixels. The controls are the native game's buttons, from the keyboard or
 * a gamepad: pressed means it went down since the last frame, held that it is down now, repeat that a held direction
 * repeats as a menu wants it. */

const SCREEN_W = 1280, SCREEN_H = 720;
const BTN_UP = 0, BTN_DOWN = 1, BTN_LEFT = 2, BTN_RIGHT = 3, BTN_A = 4, BTN_B = 5, BTN_X = 6, BTN_Y = 7,
      BTN_L1 = 8, BTN_R1 = 9, BTN_SELECT = 10, BTN_START = 11, BTN_MENU = 12, BTN_COUNT = 13;

const app = {
  k: 1,                                   /* canvas pixels per screen pixel */
  held: new Array(BTN_COUNT).fill(0),
  pressed: new Array(BTN_COUNT).fill(0),
  repeat: new Array(BTN_COUNT).fill(0),
  on_resize: null,                        /* called after the canvas changes size: sprites and layers are remade */
  touch: false,                           /* the keys on the screen are shown */
};

const canvas = document.getElementById('game');
const screen_g = canvas.getContext('2d');
let g = screen_g;                         /* what everything draws on: the screen, or a layer for a while */

/* the keyboard: the native game's usual map, and Signal Decay's own keys for what it leaves out */
const KEYS = {
  ArrowUp: BTN_UP, KeyW: BTN_UP, ArrowDown: BTN_DOWN, KeyS: BTN_DOWN,
  ArrowLeft: BTN_LEFT, KeyA: BTN_LEFT, ArrowRight: BTN_RIGHT, KeyD: BTN_RIGHT,
  Space: BTN_A, Enter: BTN_A, NumpadEnter: BTN_A, Backspace: BTN_B,
  KeyL: BTN_X, KeyE: BTN_Y, BracketLeft: BTN_L1, BracketRight: BTN_R1, Tab: BTN_R1,
  KeyP: BTN_START, Escape: BTN_START, KeyM: BTN_SELECT,
};
/* a standard gamepad: its button index to ours */
const PAD = { 0: BTN_A, 1: BTN_B, 2: BTN_X, 3: BTN_Y, 4: BTN_L1, 5: BTN_R1, 8: BTN_SELECT, 9: BTN_START,
              12: BTN_UP, 13: BTN_DOWN, 14: BTN_LEFT, 15: BTN_RIGHT };

const keys_down = new Array(BTN_COUNT).fill(0);    /* from the keyboard */
const pad_down = new Array(BTN_COUNT).fill(0);     /* from the gamepads, read every frame */
const touch_down = new Array(BTN_COUNT).fill(0);   /* from the keys on the screen */
const went_down = new Array(BTN_COUNT).fill(0);    /* a key pressed since the last frame, even if let go already */
const ignored = new Array(BTN_COUNT).fill(0);      /* held when app_hold_off() was called: not seen until let go */
const held_since = new Array(BTN_COUNT).fill(0), next_repeat = new Array(BTN_COUNT).fill(0);
let last_input = 0;

function app_now() { return performance.now() / 1000; }

addEventListener('keydown', e => {
  const b = KEYS[e.code];
  if (b === undefined || e.ctrlKey || e.metaKey || e.altKey) return;
  e.preventDefault();                    /* no scrolling, no tabbing away, no going back */
  if (e.repeat) return;
  keys_down[b] = 1;
  went_down[b] = 1;
  last_input = app_now();
});
addEventListener('keyup', e => {
  const b = KEYS[e.code];
  if (b !== undefined) keys_down[b] = 0;
});
addEventListener('blur', () => { keys_down.fill(0); touch_down.fill(0); });   /* let go in another window: not stuck */

/* the keys on the screen: shown on a touch screen, or from the first touch */
const TOUCH = { up: BTN_UP, down: BTN_DOWN, left: BTN_LEFT, right: BTN_RIGHT, a: BTN_A, b: BTN_B, x: BTN_X, y: BTN_Y,
                l1: BTN_L1, r1: BTN_R1, start: BTN_START, select: BTN_SELECT };
function show_touch() {
  app.touch = true;
  document.body.classList.add('touch');
}
if (matchMedia('(pointer: coarse)').matches) show_touch();
addEventListener('touchstart', show_touch, { once: true, passive: true });
for (const el of document.querySelectorAll('#touch [data-btn]')) {
  const b = TOUCH[el.dataset.btn];
  const up = () => { touch_down[b] = 0; el.classList.remove('held'); };
  el.addEventListener('pointerdown', e => {
    e.preventDefault();                  /* no focus, no zoom, no text selection */
    el.setPointerCapture(e.pointerId);
    touch_down[b] = 1;
    went_down[b] = 1;
    last_input = app_now();
    el.classList.add('held');
  });
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('lostpointercapture', up);
  el.addEventListener('contextmenu', e => e.preventDefault());
}

function read_pads() {
  pad_down.fill(0);
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const p of pads) {
    if (!p || !p.connected) continue;
    for (const i in PAD) if (p.buttons[i] && p.buttons[i].pressed) pad_down[PAD[i]] = 1;
    const sx = p.axes[0] || 0, sy = p.axes[1] || 0;
    if (sx < -0.5) pad_down[BTN_LEFT] = 1;
    if (sx > 0.5) pad_down[BTN_RIGHT] = 1;
    if (sy < -0.5) pad_down[BTN_UP] = 1;
    if (sy > 0.5) pad_down[BTN_DOWN] = 1;
  }
}

/* Buttons held down now are ignored until they are let go: called when a screen changes, so that the press that
 * closed one does not count again on the next. */
function app_hold_off() {
  for (let b = 0; b < BTN_COUNT; b++) {
    if (app.held[b]) ignored[b] = 1;
    app.held[b] = app.pressed[b] = app.repeat[b] = 0;
  }
}

/* reads the controls, once a frame */
function app_frame() {
  read_pads();
  const now = app_now();
  for (let b = 0; b < BTN_COUNT; b++) {
    const down = keys_down[b] || pad_down[b] || touch_down[b];
    if (ignored[b]) {
      if (!down && !went_down[b]) ignored[b] = 0;
      app.held[b] = app.pressed[b] = 0;
      went_down[b] = 0;
      continue;
    }
    app.pressed[b] = (down && !app.held[b]) || went_down[b] ? 1 : 0;
    if (pad_down[b] && !app.held[b]) last_input = now;
    app.held[b] = down ? 1 : 0;
    went_down[b] = 0;
  }
  /* a held direction repeats: after 0.4 s, then every 0.12 s, then faster, down to every 0.04 s */
  for (let b = 0; b < BTN_COUNT; b++) app.repeat[b] = app.pressed[b];
  for (let b = BTN_UP; b <= BTN_RIGHT; b++) {
    if (app.pressed[b]) { held_since[b] = now; next_repeat[b] = now + 0.4; continue; }
    if (!app.held[b] || now < next_repeat[b]) continue;
    app.repeat[b] = 1;
    const gap = 0.12 - 0.05 * (now - held_since[b] - 0.4);
    next_repeat[b] = now + (gap < 0.04 ? 0.04 : gap);
  }
}

/* This frame shows a screen that changes only when a button is pressed: once nothing has been pressed for a second,
 * the loop draws only fps frames a second (it saves a laptop's battery). */
let idle_fps = 0;
function app_idle(fps) { idle_fps = fps; }
function app_should_skip(now, last_drawn) {
  const skip = idle_fps > 0 && now - last_input > 1 && now - last_drawn < 1 / idle_fps;
  return skip;
}

/* the canvas as many device pixels as it is shown at (at most 2560 across), in 16:9 */
function app_fit() {
  const r = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  let w = Math.round(r.width * dpr);
  if (w < 640) w = 640;
  if (w > 2560) w = 2560;
  const h = Math.round(w * SCREEN_H / SCREEN_W);
  if (w === canvas.width && h === canvas.height) return;
  canvas.width = w;
  canvas.height = h;
  app.k = w / SCREEN_W;
  if (app.on_resize) app.on_resize();
}
addEventListener('resize', app_fit);
