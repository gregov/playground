'use strict';
/* Run, Kitty, Run! — the chase itself: Mimi, Nero, the rules, the HUD and the main loop. */

const BEST_KEY = 'run-kitty-run-best';
const JUMP_V = 11.6, GRAVITY = 34, STEP_UP = 0.4;      // a jump tops out just under 2 m
const ROLL_TIME = 0.62, LANE_SPEED = 19;
const CAT_W = 0.3, CAT_D = 0.32, CAT_TALL = 0.95, CAT_LOW = 0.5;
const DANGER_TIME = 6;        // how long Nero stays at her tail after a bump
const WARM_UP = 175;          // the first stretch teaches the moves: bumps there are forgiven sooner
const GHOST_TIME = 1.3;       // how long she blinks and cannot be bumped again
const DAY_LENGTH = 150;       // seconds for a whole day and night
const MAGNET_TIME = 10;
const SHIELD_TIME = 8;        // how long a protection bubble lasts

const Player = {
  lane: 0, fromLane: 0, x: 0, y: 0, z: 0, vy: 0, onGround: true, groundY: 0, lastGround: 0,
  rollT: 0, rollA: 0, dive: false, jumpBuf: 0, coyote: 0, ghostT: 0,
  phase: 0, lean: 0, squash: 0, scramble: null,
  fly: null, level: 0, lvlY: 0, alt: 0, y0: 0,      // on the wing: which flight, and where she is in it
};
const Dog = { x: -1.7, y: 0, z: -3.6, gap: 3.6, side: -1, phase: 0, bark: 0, barkT: 1, hop: 0, hopV: 0, hopT: 0 };
const Game = {
  state: 'title', paused: false,
  time: 0, runTime: 0, dist: 0, fish: 0, bonus: 0, score: -1, best: 0,
  speed: 0, slow: 0, danger: 0, intro: 0, magnet: 0, shield: 0, shieldHit: 0, streak: 0, streakT: 0,
  catchT: 0, arrived: false, overAt: 0, genT: 0,
  shown: {},                  // how many times each hint has been shown
};

const $ = (id) => document.getElementById(id);
const stage = $('stage');
const ui = {
  score: $('score'), fish: $('fish'), chase: $('chase'), toast: $('toast'), magnet: $('magnet'), magnetBar: $('magnet-bar'),
  shield: $('shield'), shieldBar: $('shield-bar'), wings: $('wings'), wingsBar: $('wings-bar'),
  best: $('best'), finalScore: $('final-score'), finalFish: $('final-fish'), finalDist: $('final-dist'), finalBest: $('final-best'),
  newBest: $('new-best'), mute: $('mute-btn'),
  shownFish: -1, shownGap: -1, toastTimer: 0,
};
const fmt = (n) => n.toLocaleString('en-US');

/* ------------------------------------------------------------------ starting and ending a run */
function resetRun() {
  World.reset();
  Fx.reset();
  Object.assign(Player, {
    lane: 0, fromLane: 0, x: 0, y: 0, z: 0, vy: 0, onGround: true, groundY: 0, lastGround: 0,
    rollT: 0, rollA: 0, dive: false, jumpBuf: 0, coyote: 0, ghostT: 0, phase: 0, lean: 0, squash: 0, scramble: null,
    fly: null, level: 0, lvlY: 0, alt: 0, y0: 0,
  });
  Object.assign(Dog, { x: -1.7, y: 0, z: -3.6, gap: 3.6, side: -1, phase: 0, bark: 0, barkT: 1, hop: 0, hopV: 0, hopT: 0 });
  Object.assign(Game, {
    runTime: 0, dist: 0, fish: 0, bonus: 0, score: -1, speed: 0, slow: 0, danger: 0, intro: 0, magnet: 0,
    shield: 0, shieldHit: 0, streak: 0, streakT: 0, catchT: 0, arrived: false, genT: 0,
  });
  Object.assign(cam, { x: -0.85, dist: 9.6, height: 5.3, ground: 0, tilt: 0, shake: 0, sx: 0, sy: 0 });
  cam.y = cam.height; cam.z = -cam.dist;
  Light.set(0.06, true);
  updateHud();
}

function setScreen(name) { stage.dataset.screen = name; }

function startRun() {
  if (Game.state !== 'title') resetRun();
  Game.state = 'run';
  Game.paused = false;
  Game.intro = 2.4;
  setScreen('run');
  Sound.unlock();
  Sound.woof();
  Sound.startMusic();
  Dog.bark = 1;
  Fx.text('WOOF!', Dog.x, 3.0, Dog.z, '#ffd23f', 1.25, 1.0);
  cam.shake = 0.6;
}

function setPaused(on) {
  if (Game.state !== 'run' || Game.paused === on) return;
  Game.paused = on;
  setScreen(on ? 'paused' : 'run');
  if (on) Sound.stopMusic(); else Sound.startMusic();
}

function caught() {
  Game.state = 'caught';
  Game.catchT = 0;
  Game.arrived = false;
  Game.danger = DANGER_TIME;
  Player.ghostT = 0;
  Sound.stopMusic();
}

function gameOver() {
  Game.state = 'over';
  Game.overAt = performance.now();
  updateHud();
  const fresh = Game.score > Game.best;
  if (fresh) {
    Game.best = Game.score;
    try { localStorage.setItem(BEST_KEY, String(Game.best)); } catch (e) { /* storage unavailable */ }
  }
  ui.finalScore.textContent = fmt(Game.score);
  ui.finalFish.textContent = fmt(Game.fish);
  ui.finalDist.textContent = `${fmt(Math.floor(Game.dist))} m`;
  ui.finalBest.textContent = fmt(Game.best);
  ui.newBest.hidden = !fresh;
  showBest();
  setScreen('over');
}

function showBest() {
  ui.best.textContent = Game.best ? `Best ${fmt(Game.best)}` : '';
}

/* ------------------------------------------------------------------ HUD */
function updateHud() {
  const score = Math.floor(Game.dist) + Game.fish * 10 + Game.bonus;
  if (score !== Game.score) { Game.score = score; ui.score.textContent = fmt(score); }
  if (Game.fish !== ui.shownFish) { ui.shownFish = Game.fish; ui.fish.textContent = fmt(Game.fish); }
  const gap = Math.round(clamp((Dog.gap - 3) / 8, 0, 1) * 50) / 50;
  if (gap !== ui.shownGap) { ui.shownGap = gap; ui.chase.style.setProperty('--gap', gap); }
  ui.chase.classList.toggle('close', Game.state === 'run' && (Game.danger > 0 || Game.intro > 0));
  const f = Player.fly;
  showChip(ui.magnet, ui.magnetBar, Game.magnet / MAGNET_TIME);
  showChip(ui.shield, ui.shieldBar, Game.shield / SHIELD_TIME);
  showChip(ui.wings, ui.wingsBar, f ? (f.z1 - Player.z) / (f.z1 - f.z0) : 0);
}

/** A power-up's chip, with a bar that runs down as it wears off. */
function showChip(el, bar, left) {
  const on = left > 0;
  if (el.hidden === on) el.hidden = !on;
  if (on) bar.style.transform = `scaleX(${clamp(left, 0, 1).toFixed(3)})`;
}

function showToast(html, seconds = 2.4) {
  ui.toast.innerHTML = html;
  ui.toast.classList.add('show');
  clearTimeout(ui.toastTimer);
  ui.toastTimer = setTimeout(() => ui.toast.classList.remove('show'), seconds * 1000);
}

const HINTS = {
  dodge: ['<kbd>←</kbd><kbd>→</kbd> Dodge the bus!', 'Swipe left or right to dodge!'],
  jump: ['<kbd>↑</kbd> Jump the bushes!', 'Swipe up to jump!'],
  roll: ['<kbd>↓</kbd> Roll under!', 'Swipe down to roll under!'],
  roof: ['Take a ramp — up on the roofs!', 'Take a ramp — up on the roofs!'],
  house: ['Through the open door!', 'Through the open door!'],
  sky: ['<kbd>↑</kbd><kbd>↓</kbd> Fly higher or lower!', 'Swipe up or down to fly higher or lower!'],
};

function updateHints() {
  for (const h of World.hints) {
    if (h.done || Player.z < h.z - Game.speed * 2.3) continue;
    h.done = true;
    const n = Game.shown[h.id] || 0;
    if (n >= 2) continue;
    Game.shown[h.id] = n + 1;
    showToast(HINTS[h.id][Input.touch ? 1 : 0]);
  }
}

/* ------------------------------------------------------------------ Mimi: moving, landing, bumping */

/** The highest thing under her that she is already above (or within a small step of). */
let groundSlope = false;          // was the last answer a ramp?
function groundAt(x, z, y) {
  let g = 0;
  groundSlope = false;
  for (const b of World.boxes) {
    if (z + CAT_D <= b.z0 || z - CAT_D >= b.z1) continue;
    const hw = b.w / 2;
    if (x + CAT_W <= b.x - hw || x - CAT_W >= b.x + hw) continue;
    const top = b.slope ? b.y1 * clamp((z + CAT_D - b.z0) / (b.z1 - b.z0), 0, 1) : b.y1;
    if (top > g && y >= top - STEP_UP) { g = top; groundSlope = !!b.slope; }
  }
  return g;
}

function startRoll() {
  Player.rollT = ROLL_TIME;
  Sound.roll();
}

function act(a) {
  const p = Player;
  if (a === 'left' || a === 'right') {
    const to = clamp(p.lane + (a === 'left' ? -1 : 1), -1, 1);
    if (to !== p.lane) { p.fromLane = p.lane; p.lane = to; }
  } else if (p.fly) {
    // on the wing, up and down move her between three heights; she levels off by herself to land
    if (p.z > p.fly.zDown || (a !== 'jump' && a !== 'tap' && a !== 'roll')) return;
    const to = clamp(p.level + (a === 'roll' ? -1 : 1), -1, 1);
    if (to !== p.level) { p.level = to; Sound.swoop(a !== 'roll'); }
  } else if (a === 'jump' || a === 'tap') {
    p.jumpBuf = 0.14;
  } else if (a === 'roll') {
    if (p.onGround) startRoll();
    else { p.dive = true; p.vy = Math.min(p.vy, -15); }     // in the air: dive, then roll on landing
  }
}

function updatePlayer(dt) {
  const p = Player, running = Game.state === 'run';
  p.jumpBuf = Math.max(0, p.jumpBuf - dt);
  p.coyote = Math.max(0, p.coyote - dt);
  p.ghostT = Math.max(0, p.ghostT - dt);
  p.squash = Math.max(0, p.squash - dt * 5);
  const tx = laneX(p.lane);
  p.x = approach(p.x, tx, LANE_SPEED * dt);
  if (p.x === tx) p.fromLane = p.lane;
  p.lean = damp(p.lean, clamp((tx - p.x) * 0.22, -0.3, 0.3), 20, dt);

  if (running && !p.fly) {
    for (const f of World.flights) if (!f.used && p.z >= f.z0 && p.z < f.zUp) { takeOff(f); break; }
  }
  if (p.fly) { updateFlight(dt); return; }

  if (p.scramble) {                       // clawing her way up a wall she ran into
    const s = p.scramble;
    s.t += dt;
    const u = clamp(s.t / s.dur, 0, 1);
    p.y = lerp(s.y0, s.y1, easeOut(u));
    p.z = lerp(s.z0, s.z1, u * u);
    p.groundY = p.lastGround = p.y;
    if (u >= 1) { p.scramble = null; p.onGround = true; p.vy = 0; Fx.dust(p.x, p.y, p.z, 4); }
    return;
  }

  p.z += Game.speed * dt;
  p.phase += Game.speed * dt * 0.95;
  if (p.rollT > 0) { p.rollT -= dt; p.rollA += dt * 17; }

  if (!p.onGround) {
    p.vy = Math.max(-30, p.vy - GRAVITY * dt);
    p.y += p.vy * dt;
  }
  const g = groundAt(p.x, p.z, p.y);
  p.groundY = g;
  if (p.onGround) {
    if (g < p.y - 0.2) { p.onGround = false; p.vy = 0; p.coyote = 0.09; }      // ran off an edge
    else p.y = p.lastGround = g;
  } else if (p.y <= g && (p.vy <= 0 || groundSlope)) {        // a ramp can rise to meet her mid-jump
    const hard = p.vy < -9;
    p.y = p.lastGround = g; p.vy = 0; p.onGround = true; p.squash = 1;
    if (hard) { Fx.dust(p.x, g, p.z, 5); Sound.land(); }
    if (p.dive) { p.dive = false; if (running) startRoll(); }
  }
  if (!running) return;

  collide(dt);
  if (Game.state !== 'run' || p.scramble) return;
  if (p.jumpBuf > 0 && (p.onGround || p.coyote > 0)) {
    p.vy = JUMP_V; p.onGround = false; p.jumpBuf = 0; p.coyote = 0; p.rollT = 0; p.dive = false;
    Sound.jump();
    Fx.dust(p.x, p.y, p.z, 3);
    Dog.hopT = Dog.gap / Math.max(6, Game.speed);
  }
}

/* ------------------------------------------------------------------ Mimi on the wing */

/** Under the rainbow she grows wings and leaves the street, and Nero, behind. */
function takeOff(f) {
  const p = Player;
  f.used = true;
  Object.assign(p, {
    fly: f, level: 0, lvlY: 0, alt: 0, y0: p.y, vy: 0,
    onGround: false, rollT: 0, dive: false, scramble: null, jumpBuf: 0, coyote: 0,
  });
  Game.danger = 0;
  Game.slow = 0;
  Sound.wings();
  Fx.text('WHEEE!', p.x, p.y + 2.4, p.z + 1, '#ffffff', 1.15, 1.1);
  Fx.burst('leaf', p.x, p.y + 0.8, p.z, 12, ['#ffffff', '#dbe8f8'], 5);           // a puff of feathers
  Dog.bark = 1; Dog.barkT = 3;
  Sound.bark(0.35);
  const n = Game.shown.sky || 0;
  if (n < 2) { Game.shown.sky = n + 1; showToast(HINTS.sky[Input.touch ? 1 : 0], 3); }
}

/** A flight is a fixed path: up through the clouds, along above them, and back down to the street. */
function updateFlight(dt) {
  const p = Player, f = p.fly;
  const beats = Math.floor(p.phase / TAU);
  p.z += Game.speed * dt;
  p.phase += dt * 10;
  if (Math.floor(p.phase / TAU) !== beats) Sound.flap();
  if (p.z > f.zDown) p.level = 0;
  p.alt = flightLift(f, p.z);
  p.lvlY = damp(p.lvlY, p.level * SKY_STEP, 14, dt);
  p.y0 = damp(p.y0, 0, 6, dt);                         // if she took off from mid-jump
  const y = p.y0 + p.alt * (SKY_Y + p.lvlY);
  p.vy = (y - p.y) / dt;
  p.y = y;
  p.groundY = p.lastGround = 0;
  if (p.z >= f.z1) land();
}

function land() {
  const p = Player;
  Object.assign(p, { fly: null, level: 0, lvlY: 0, alt: 0, y0: 0, y: 0, vy: 0, onGround: true, squash: 1 });
  Fx.dust(p.x, 0, p.z, 6);
  Fx.burst('leaf', p.x, 0.9, p.z, 12, ['#ffffff', '#dbe8f8'], 5);                 // the wings moult away
  Sound.land();
}

function collide(dt) {
  const p = Player, tall = p.rollT > 0 ? CAT_LOW : CAT_TALL;
  for (const b of World.boxes) {
    if (b.ghost) continue;
    if (p.z + CAT_D <= b.z0 || p.z - CAT_D >= b.z1) continue;
    const hw = b.w / 2;
    if (p.x + CAT_W <= b.x - hw || p.x - CAT_W >= b.x + hw) continue;
    const top = b.slope ? b.y1 * clamp((p.z + CAT_D - b.z0) / (b.z1 - b.z0), 0, 1) : b.y1;
    if (p.y >= top - STEP_UP) continue;            // she is on top of it
    if (p.y + tall <= b.y0 + 0.02) continue;       // she is underneath it
    // Sideways into something she was already alongside, or head-on?
    const pen = p.z + CAT_D - b.z0;
    const closing = Game.speed - (b.moving ? b.speed : 0);
    const fromClear = Math.abs(laneX(p.fromLane) - b.x) >= hw + CAT_W;
    const side = p.lane !== p.fromLane && fromClear && pen > closing * dt * 2 + 0.3;
    bump(b, side);
    return;
  }
}

function bump(b, side) {
  const p = Player, safe = Game.shield > 0;
  if (b.climb && !side) {
    // A roof she failed to reach: she scrambles up, but it costs her
    p.scramble = { t: 0, dur: 0.32, y0: p.y, y1: b.y1, z0: p.z, z1: b.z0 + CAT_D + 0.2 };
    p.vy = 0; p.onGround = false; p.rollT = 0; p.dive = false;
    if (safe) boing(b);
    else if (p.ghostT <= 0) strike(b, 'OOF!');
    return;
  }
  if (!b.climb) b.ghost = true;                    // never bump the same thing twice
  if (side) { if (p.ghostT <= 0) { const t = p.lane; p.lane = p.fromLane; p.fromLane = t; } }
  else if (b.vehicle) shunt();
  if (safe) { boing(b); return; }
  if (p.ghostT > 0) return;
  if (!side && b.vehicle) Game.speed *= 0.15;
  strike(b, side ? 'BUMP!' : 'BONK!');
}

/** After running head-on into a bus she bounces into the nearest clear lane instead of vanishing inside it. */
function shunt() {
  const p = Player;
  const clear = (l) => {
    if (l < -1 || l > 1) return false;
    const x = laneX(l);
    for (const o of World.boxes) {
      if (o.z1 < p.z - 1 || o.z0 > p.z + 8) continue;
      if (Math.abs(o.x - x) >= o.w / 2 + CAT_W) continue;
      if (o.y1 > p.y + STEP_UP && o.y0 < p.y + CAT_TALL) return false;
    }
    return true;
  };
  const near = chance(0.5) ? [p.lane - 1, p.lane + 1] : [p.lane + 1, p.lane - 1];
  if (p.fromLane !== p.lane) near.unshift(p.fromLane);
  let to = near.find(clear);
  if (to === undefined) to = [p.lane - 2, p.lane + 2].find(clear);
  if (to !== undefined) { p.fromLane = p.lane; p.lane = to; }
}

/** Inside a protection bubble nothing hurts: she bounces off buses and roofs, and smaller things are knocked flying. */
function boing(b) {
  const p = Player;
  Game.shieldHit = 1;
  cam.shake = Math.max(cam.shake, 0.4);
  Sound.boing();
  Fx.text('BOING!', p.x, p.y + 2.0, p.z + 0.5, '#9ff5cf', 1.05, 0.7);
  Fx.burst('spark', p.x, p.y + 0.7, p.z + 0.4, 8, ['#c8ffe6', '#ffffff'], 4);
  if (b.vehicle || b.climb || b.kind === 'hwall') return;
  b.popped = true;
  const leafy = b.kind === 'bush' || b.kind === 'plant';
  if (leafy) Fx.burst('leaf', b.x, b.base + 0.6, b.z0 + 0.5, 12, ['#3c9a4c', '#62bb62'], 5);
  for (let i = 0; i < 6; i++) Fx.add('puff', b.x + rand(-0.7, 0.7), b.base + rand(0.2, 1.2), b.z0 + rand(0, 0.6), { vx: rand(-3, 3), vy: rand(1, 4), vz: Game.speed * 0.6, max: rand(0.35, 0.6), size: rand(0.2, 0.36), col: '#f3efe6' });
}

/** First bump: Nero catches up and snaps at her tail. A second one before he tires: caught. */
function strike(b, word) {
  const p = Player;
  Sound.bonk();
  cam.shake = 1;
  Fx.text(word, p.x, p.y + 2.0, p.z + 0.5, '#ff6b6b', 1.1);
  Fx.burst('star', p.x, p.y + 0.9, p.z, 7, ['#ffd23f', '#ffffff'], 4);
  if (b.kind === 'bush' || b.kind === 'plant') Fx.burst('leaf', p.x, p.y + 0.6, p.z + 0.5, 10, ['#3c9a4c', '#62bb62'], 4);
  if (navigator.vibrate) navigator.vibrate(60);
  if (Game.danger > 0 && Game.intro <= 0) { caught(); return; }
  Game.danger = p.z < WARM_UP ? 2.6 : DANGER_TIME;
  if ((Game.shown.bump || 0) < 2) {
    Game.shown.bump = (Game.shown.bump || 0) + 1;
    showToast('Careful! One more bump and Nero has you!', 2.6);
  }
  Game.slow = 0.6;
  p.ghostT = GHOST_TIME;
  Dog.bark = 1; Dog.barkT = 1.4;
  Sound.bark(0.28);
}

/* ------------------------------------------------------------------ the rest of the street */
function updatePickups(dt) {
  const p = Player, cy = p.y + 0.5, reach = Game.magnet > 0 ? 11 : 0;
  for (const f of World.pickups) {
    if (f.taken) continue;
    const dz = f.z - p.z;
    if (dz > Math.max(1.2, reach) || dz < -1.2) continue;
    if (reach && f.kind === 'fish' && Math.abs(f.x - p.x) < 5.5 && Math.abs(f.y - cy) < 4.5) {
      const pull = 1 - Math.exp(-12 * dt);
      f.x += (p.x - f.x) * pull; f.y += (cy - f.y) * pull; f.z += (p.z + 0.4 - f.z) * pull;
    }
    if (Math.abs(f.x - p.x) > 0.95 || Math.abs(f.z - p.z) > 0.9 || Math.abs(f.y - cy) > 1.15) continue;
    f.taken = true;
    if (f.kind === 'fish') {
      Game.fish++;
      Game.streak = Game.streakT > 0 ? Game.streak + 1 : 0;
      Game.streakT = 0.7;
      Sound.fish(Game.streak);
      for (let i = 0; i < 3; i++) Fx.add('spark', f.x + rand(-0.2, 0.2), f.y + rand(-0.2, 0.2), f.z + 0.6, { vy: rand(1, 3), vx: rand(-2, 2), vz: Game.speed, max: 0.35, size: 0.09, col: '#ffe08a' });
    } else if (f.kind === 'magnet') {
      Game.magnet = MAGNET_TIME;
      Sound.power();
      showToast('Fish magnet!', 1.6);
    } else if (f.kind === 'bubble') {
      Game.shield = SHIELD_TIME;
      Sound.bubble();
      showToast('Protection bubble!', 1.6);
    } else {
      // a bone: Nero cannot resist it
      Game.danger = 0;
      Game.bonus += 25;
      Dog.barkT = 3;
      Sound.power();
      showToast('Nero stopped for the bone!', 1.8);
    }
  }
}

function updateStreet(dt) {
  const p = Player;
  for (const b of World.boxes) {
    if (!b.speed) continue;
    if (!b.moving && b.z0 - p.z < b.trigger) {
      b.moving = true;
      if (b.kind === 'tram') Sound.bell(); else Sound.honk();
    }
    if (b.moving) { b.z0 += b.speed * dt; b.z1 += b.speed * dt; }
  }
  for (const h of World.houses) if (h.fade > 0 && p.z > h.z0 - 1.2) h.fade = Math.max(0, h.fade - dt * 7);
  for (const d of World.decor) {
    if (d.type !== 'pigeon') continue;
    if (!d.fly && d.z - p.z < 13) { d.fly = 0.001; Sound.flap(); }
    if (d.fly) { d.fly += dt; if (d.fly > 2.2) d.gone = true; }
  }
}

/** Would Nero run into something solid if he ran at x? */
function dogBlocked(x, z, y) {
  for (const b of World.boxes) {
    if (b.z1 < z - 1.2 || b.z0 > z + 3.6) continue;
    if (Math.abs(b.x - x) >= b.w / 2 + 0.75) continue;
    if (b.y1 > y + 0.6 && b.y0 < y + 2.2) return true;
  }
  return false;
}

function updateDog(dt) {
  const d = Dog, p = Player;
  const close = Game.danger > 0 || Game.intro > 0;
  // He runs at her shoulder rather than straight behind, so he never hides her. In a tight spot he tucks in.
  if (p.lane !== 0) d.side = -p.lane;
  let tuck = false;
  if (close && dogBlocked(p.x + d.side * 1.45, d.z, d.y)) {
    if (p.lane === 0 && !dogBlocked(p.x - d.side * 1.45, d.z, d.y)) d.side = -d.side;
    else tuck = true;
  }
  const target = close ? (tuck ? 4.6 : 2.8) : 11;
  d.gap = approach(d.gap, target, (d.gap > target ? 9 : 3.4) * dt);
  d.x = damp(d.x, p.x + (tuck ? 0 : d.side * 1.45), close ? 6 : 2, dt);
  // he stands on whatever is under him, unless that is a long drop: then he follows her line
  const own = groundAt(d.x, d.z, d.y + 1.2);
  d.y = damp(d.y, own >= d.y - 1 ? own : Math.min(p.lastGround, p.y), 9, dt);
  d.z = p.z - d.gap;
  d.phase += Game.speed * dt * 0.62;
  d.bark = Math.max(0, d.bark - dt * 3);
  // whatever she jumps, he jumps a moment later
  if (d.hopT > 0) { d.hopT -= dt; if (d.hopT <= 0) d.hopV = 8.5; }
  if (d.hop > 0 || d.hopV > 0) {
    d.hopV -= GRAVITY * dt;
    d.hop = Math.max(0, d.hop + d.hopV * dt);
    if (d.hop === 0) d.hopV = 0;
  }
  if (Game.danger > 0 && Game.intro <= 0) {
    d.barkT -= dt;
    if (d.barkT <= 0) {
      d.barkT = rand(1.2, 2.1);
      d.bark = 1;
      Sound.bark();
      Fx.text('WOOF!', d.x + rand(-0.7, 0.7), d.y + 3.0, d.z, '#ffd23f', 0.9, 0.7);
    }
  }
}

function updateRun(dt) {
  Game.runTime += dt;
  const cruise = cruiseSpeed(Game.dist);
  Game.slow = Math.max(0, Game.slow - dt);
  Game.speed = damp(Game.speed, Game.slow > 0 ? cruise * 0.62 : cruise, Game.slow > 0 ? 8 : 2.2, dt);
  Game.danger = Math.max(0, Game.danger - dt);
  Game.intro = Math.max(0, Game.intro - dt);
  Game.magnet = Math.max(0, Game.magnet - dt);
  Game.streakT = Math.max(0, Game.streakT - dt);
  Game.shieldHit = Math.max(0, Game.shieldHit - dt * 3);
  if (Game.shield > 0 && !Player.fly) {            // nothing can hurt her in the clouds, so the bubble waits
    Game.shield -= dt;
    if (Game.shield <= 0) {
      Game.shield = 0;
      Sound.pop();
      Fx.burst('spark', Player.x, Player.y + 0.6, Player.z, 10, ['#c8ffe6', '#ffffff'], 5);
    }
  }
  updatePlayer(dt);
  Game.dist = Math.max(Game.dist, Player.z);
  if (Game.state !== 'run') return;
  updateStreet(dt);
  updatePickups(dt);
  updateDog(dt);
}

function updateCaught(dt) {
  const d = Dog, p = Player;
  Game.catchT += dt;
  Game.speed = damp(Game.speed, 0, 7, dt);
  updatePlayer(dt);
  d.gap = approach(d.gap, 0.4, 10 * dt);
  d.x = damp(d.x, p.x, 9, dt);
  d.y = damp(d.y, Math.min(p.lastGround, p.y), 10, dt);
  d.z = p.z - d.gap;
  d.phase += 14 * dt;
  d.bark = Math.max(0, d.bark - dt * 3);
  if (!Game.arrived && d.gap <= 0.9) {
    Game.arrived = true;
    cam.shake = 1;
    Sound.caught();
    Fx.text('GOTCHA!', p.x, p.y + 2.6, p.z, '#ffd23f', 1.3, 1.3);
    for (let i = 0; i < 12; i++) Fx.add('puff', p.x + rand(-0.8, 0.8), p.y + rand(0.2, 1.4), p.z + rand(-0.4, 0.4), { vx: rand(-3, 3), vy: rand(0, 3), max: rand(0.5, 0.9), size: rand(0.25, 0.45), col: '#f3efe6' });
  }
  if (Game.catchT > 2.2) gameOver();
}

function updateCamera(dt) {
  const p = Player;
  let dist = 7.2, height = 5.0, lookX = p.x * 0.55;
  if (Game.state === 'title') { dist = 9.6; height = 5.3; lookX = -0.85; }
  else if (p.fly) { dist = lerp(dist, 8.4, p.alt); height = lerp(height, 1.7, p.alt); lookX = p.x * lerp(0.55, 0.4, p.alt); }   // level with her, looking ahead
  else if (Game.danger > 0 || Game.intro > 0 || Game.state !== 'run') { dist = 9.2; height = 5.7; }   // pull back to show Nero
  cam.dist = damp(cam.dist, dist, 3, dt);
  cam.height = damp(cam.height, height, 3, dt);
  cam.x = damp(cam.x, lookX, 7, dt);
  cam.tilt = damp(cam.tilt, p.fly ? p.alt : 0, 4, dt);
  const support = Math.min(p.lastGround, p.y);          // ignore the drop under a jump, follow a real fall
  // rise with her, but let her move up and down the screen; on the way down keep close, so she stays in view
  if (p.fly) cam.ground = damp(cam.ground, p.y - p.alt * p.lvlY * 0.65, p.vy < -2 ? 20 : 8, dt);
  else cam.ground = damp(cam.ground, support + (p.y - support) * 0.3, 6, dt);
  cam.z = p.z - cam.dist;
  let y = cam.ground + cam.height;
  for (const h of World.houses) if (p.z > h.z0 - 1 && cam.z < h.z1) y = Math.min(y, CEILING - 0.35);   // stay under the ceiling
  cam.y = y;
  cam.shake = Math.max(0, cam.shake - dt * 2.6);
  const a = cam.shake * cam.shake * 13;
  cam.sx = (Math.random() - 0.5) * a;
  cam.sy = (Math.random() - 0.5) * a;
}

function step(dt) {
  Game.time += dt;
  Fx.update(dt);
  if (Game.state === 'run') updateRun(dt);
  else if (Game.state === 'caught') updateCaught(dt);
  updateCamera(dt);
}

/* ------------------------------------------------------------------ drawing the two of them */
function drawPlayerItem() {
  const p = Player, k = SK(p.z), sx = SX(p.x, p.z), sy = SY(p.y, p.z);
  if (Game.arrived && Game.state !== 'run') { drawScuffle(sx, sy, k, Game.time); return; }
  const high = clamp((p.y - p.groundY) / 3, 0, 1), faint = 1 - clamp((p.y - p.groundY - 4) / 8, 0, 1);
  if (faint > 0) groundShadow(p.x, p.groundY + 0.02, p.z, 0.44 * (1 - high * 0.4), 0.3, 0.28 * (1 - high * 0.5) * faint);
  const pose = Game.state === 'title' ? 'sit' : p.fly ? 'fly' : p.rollT > 0 ? 'roll' : p.onGround && !p.scramble ? 'run' : 'air';
  const blink = p.ghostT > 0 && Math.floor(Game.time * 14) % 2 === 0;
  drawCat(sx, sy, k, { pose, phase: p.phase, vy: p.vy, rollA: p.rollA, lean: p.lean, squash: p.squash, alpha: blink ? 0.4 : 1, t: Game.time });
  if (Game.shield > 0 && Game.state === 'run') drawBubble(sx, sy, k, Game.shield, Game.time, Game.shieldHit, !!p.fly);
}

function drawDogItem() {
  const d = Dog, k = SK(d.z);
  groundShadow(d.x, d.y + 0.02, d.z, 0.9, 0.55, 0.3);
  drawDog(SX(d.x, d.z), SY(d.y + d.hop, d.z), k, { pose: Game.state === 'title' ? 'sit' : 'run', phase: d.phase, bark: d.bark, t: Game.time });
}

function render() {
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  // in flight the camera tips up from the street until the horizon sits halfway down the screen
  CX = view.cx + cam.sx; HOR = lerp(view.hor, view.h * 0.5, cam.tilt) + cam.sy; FOC = view.f;
  // On the way up the street is lost in mist; when that clears, a sea of clouds lies below her.
  const flying = !!Player.fly;
  const up = flying ? clamp(cam.ground / SKY_Y, 0, 1) : 0;
  const above = up > 0.62;
  const mist = above ? 1 - smooth(clamp((up - 0.62) / 0.33, 0, 1)) : smooth(clamp((up - 0.12) / 0.38, 0, 1));
  drawSky(Game.time, above);
  if (above) drawCloudSea();
  else {
    drawGround();
    collectItems();
    if (!flying) items.push({ key: Player.z - 0.3, fn: drawPlayerItem });
    if (Dog.z - cam.z > 1.5 && !(Game.arrived && Game.state !== 'run')) items.push({ key: Dog.z, fn: drawDogItem });
    paintItems();
  }
  if (mist > 0.01) drawMist(mist);
  collectSkyItems(up, mist);
  if (flying) items.push({ key: Player.z - 0.3, fn: drawPlayerItem });
  paintItems();
  Fx.draw();
  const fast = Game.state === 'run' ? Math.max(clamp((Game.speed - 15) / 9, 0, 1), flying ? Player.alt * 0.7 : 0) : 0;
  const danger = Game.state === 'run' ? clamp(Math.min(Game.danger, 1) * (Game.intro > 0 ? 0 : 1), 0, 1) : 0;
  drawScreenFx(fast, danger, Game.time);
}

/* ------------------------------------------------------------------ input and the main loop */
function handleInput() {
  for (const a of Input.take()) {
    Sound.unlock();
    if (a === 'mute') { Sound.setMuted(!Sound.muted); showMute(); continue; }
    const go = a === 'start' || a === 'jump' || a === 'tap';
    if (Game.state === 'title') { if (go) startRun(); }
    else if (Game.state === 'over') { if (go && performance.now() - Game.overAt > 600) startRun(); }
    else if (Game.state === 'run') {
      if (a === 'pause') setPaused(!Game.paused);
      else if (Game.paused) { if (go) setPaused(false); }
      else act(a);
    }
  }
}

function showMute() {
  ui.mute.setAttribute('aria-pressed', String(Sound.muted));
  ui.mute.title = Sound.muted ? 'Sound off (M)' : 'Sound on (M)';
}

let lastFrame = performance.now(), acc = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - lastFrame) / 1000);
  lastFrame = now;
  handleInput();
  if (!Game.paused) {
    acc += dt;
    let n = 0;
    while (acc >= STEP && n++ < 14) { step(STEP); acc -= STEP; }
    if (acc > STEP) acc = 0;

    Game.genT -= dt;
    if (Game.genT <= 0 && Game.state !== 'over') {
      Game.genT = 0.2;
      World.extend(Player.z, clamp(Game.dist / 3200, 0, 1));
      World.cull(Player.z);
    }
    if (Game.state === 'run') {
      Light.set(0.06 + Game.runTime / DAY_LENGTH);
      updateHints();
      updateHud();
      Sound.tick(0.96 + clamp((Game.speed - 12.5) / 12, 0, 1) * 0.16);
    }
  }
  render();
}

function boot() {
  $('face-cat').innerHTML = Mimi.svg(Mimi.face(), { x: 60, y: 67, size: 128, outline: Mimi.colors.line, ow: 2.4, id: 'face-cat' });
  Sound.load();
  try { Game.best = +localStorage.getItem(BEST_KEY) || 0; } catch (e) { /* storage unavailable */ }
  Input.init(stage);
  const press = (id, action) => $(id).addEventListener('click', (e) => { e.currentTarget.blur(); Input.queue.push(action); });
  press('start-btn', 'start');
  press('again-btn', 'start');
  press('resume-btn', 'start');
  press('pause-btn', 'pause');
  press('mute-btn', 'mute');
  document.addEventListener('visibilitychange', () => { if (document.hidden) setPaused(true); });
  addEventListener('blur', () => setPaused(true));
  resetRun();
  showBest();
  showMute();
  requestAnimationFrame(frame);
}

boot();
