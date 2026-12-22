'use strict';
/* Pico the Squirrel — the creatures in Pico's way: pine martens in the trees, fish and sharks in the river,
 * falcons in the clouds. What each of them does, and how each is drawn. */

const critters = [];      // every one has { kind, state, t: seconds in that state or thereabouts, x, y, face }

function addMarten(x, y) {
  critters.push({ kind: 'marten', state: 'prowl', t: 0, x, y, home: x, face: -1, dir: -1, side: -1, h: 0, vy: 0, rear: 0, phase: 0 });
}
function addFish(x0, x1, y, tone) {
  critters.push({ kind: 'fish', state: 'swim', t: hash(x0, 1) * 9, x: lerp(x0, x1, hash(x0, 2)), y, y0: y, x0, x1,
    face: hash(x0, 3) < 0.5 ? -1 : 1, v: 55 + hash(x0, 4) * 35, tone, vy: 0 });
}
function addLeaper(x, period, delay) {
  critters.push({ kind: 'leaper', state: 'wait', t: delay, x, y: WATER.top + 46, period, face: 1, tone: 1, vy: 0 });
}
function addShark(x0, x1, y) {
  critters.push({ kind: 'shark', state: 'patrol', t: 0, x: (x0 + x1) / 2, y, y0: y, x0, x1, face: -1, hp: 3, rest: 0, vy: 0 });
}
function addFalcon(x0, x1) {
  critters.push({ kind: 'falcon', state: 'away', t: 0, x: (x0 + x1) / 2, y: -200, x0, x1, face: 1, dir: 1, wait: 0, level: 0, seed: x0 });
}

/** Send a creature flying: Pico was bigger than it, or bonked it once too often. bonus: the hazelnuts that is worth. */
function knock(c, bonus) {
  const dir = Math.sign(c.x - pico.x) || 1;
  c.state = 'out'; c.t = 0; c.rot = 0; c.h = 0;
  c.vx = dir * rand(150, 230); c.vy = -rand(260, 380); c.spin = dir * rand(5, 9);
  game.nuts += bonus;
  word(c.x, c.y - 44, '+' + bonus, '#ffe27a');
  spark(c.x, c.y - 14, 12, '#fff', 160);
  ring(c.x, c.y - 14, '#fff', 44, 0.35);
  if (c.kind === 'falcon') feathers(c.x, c.y, 10);
  Sound.knock();
  shake(4);
}

/** Pico and a creature of the river have met. hw, hh: half its width and height.
 * Returns 2 if he bowled it over, 1 if he bonked it, -1 if it got him, 0 if nothing came of it. */
function meet(c, hw, hh) {
  const p = pico, b = picoBox();
  if (b.x1 < c.x - hw || b.x0 > c.x + hw || b.y1 < c.y - hh || b.y0 > c.y + hh) return 0;
  if (p.pow.big > 0) return 2;
  if (p.vy - c.vy > 20 && b.y1 < c.y + 3) {           // he came down on it from above
    p.vy = p.swim ? -P.stroke : -480;
    p.rising = false; p.sq = -0.2;
    spark(p.x, b.y1, 6, '#fff', 110);
    ring(p.x, b.y1, '#fff', 22, 0.25);
    Sound.bonk();
    return 1;
  }
  return hurtPico(c.x) ? -1 : 0;
}

const MIND = {
  /* A pine marten paces up and down its bough. When Pico comes near it rears up, and it leaps to meet
   * anything that tries to jump over it. Only a purple-hazelnut jump goes higher than it can reach. */
  marten(m, dt, live) {
    const p = pico, dx = p.x - m.x;
    const near = live && Math.abs(dx) < 240 && p.y > m.y - 300 && p.y < m.y + 120;
    if (near && !p.ground && Math.abs(dx) < 115 && p.y < m.y + 6 && p.y > m.y - 140) {     // within its reach
      if (m.state !== 'leap') Sound.snap();
      m.state = 'leap'; m.vy = 0;
      m.h = approach(m.h, clamp(m.y - p.y - 16, 0, 87), 520 * dt);
    } else if (m.h > 0) {                               // nothing to catch any more: it drops back on to the bough
      m.vy += 2200 * dt;
      m.h = Math.max(0, m.h - m.vy * dt);
      if (!m.h) { m.state = 'prowl'; puff(m.x, m.y, 4); }
    } else if (near) {
      m.state = 'prowl';
      m.face = Math.sign(dx) || m.face;
      tell('marten', 'A pine marten blocks the way! A purple hazelnut lets Pico jump right over it.');
    } else {
      m.state = 'prowl';
      m.x += m.dir * 34 * dt; m.face = m.dir; m.phase += dt * 9;
      if ((m.x - m.home) * m.dir > 32) m.dir = -m.dir;
    }
    m.rear = damp(m.rear, near || m.h > 0 ? 1 : 0, 10, dt);
    if (!live) return;

    // it is as good as a wall, as high as it can reach: whatever touches it is swatted back to the side it came from
    const b = picoBox(), half = 17 + 8 * p.size, top = m.y - m.h - lerp(30, 46, m.rear);
    if (Math.abs(dx) >= half) { m.side = Math.sign(dx); return; }
    if (b.y1 <= top || b.y0 >= m.y) return;
    if (p.pow.big > 0) { knock(m, 3); return; }
    hurtPico(p.x - m.side);
    p.x = approach(p.x, m.x + m.side * half, 700 * dt);
    if (p.vx * m.side < 60) p.vx = m.side * 60;
  },

  fish(f, dt, live) {
    f.x += f.face * f.v * dt;
    if (f.x > f.x1) f.face = -1; else if (f.x < f.x0) f.face = 1;
    f.y = f.y0 + Math.sin(f.t * 1.7) * 10;
    if (live && meet(f, 15, 10) > 0) knock(f, 1);
  },

  /* A fish that leaps out of the water, straight up and down again. Bubbles show where it is about to. */
  leaper(f, dt, live) {
    if (f.state === 'wait') {
      f.y = WATER.top + 46 + Math.sin(f.t * 3) * 3;
      if (f.t > f.period - 0.8 && Math.random() < dt * 14) bubble(f.x, WATER.top + 8, 9);
      if (f.t > f.period) { f.state = 'jump'; f.vy = -670; }
    } else {
      const was = f.y;
      f.vy += 1500 * dt; f.y += f.vy * dt;
      if ((was - WATER.top) * (f.y - WATER.top) <= 0) { splash(f.x, WATER.top, 6, 0.7); Sound.leap(f.x); }
      if (f.vy > 0 && f.y > WATER.top + 46) { f.state = 'wait'; f.t = 0; f.vy = 0; }
    }
    if (live && meet(f, 12, 13) > 0) knock(f, 1);
  },

  /* A shark patrols its stretch of the lake. When it sees Pico it shudders, opens its jaws, and charges.
   * Three bonks on the back see it off. */
  shark(s, dt, live) {
    const p = pico, dx = p.x - s.x, dy = p.y - 13 - s.y;
    s.rest -= dt;
    if (s.state === 'patrol') {
      s.x += s.face * 62 * dt;
      if (s.x > s.x1) s.face = -1; else if (s.x < s.x0) s.face = 1;
      s.y = damp(s.y, s.y0, 1.2, dt);
      if (live && p.swim && s.rest <= 0 && Math.abs(dx) < 280 && Math.abs(dy) < 120 && p.x > s.x0 - 70 && p.x < s.x1 + 70) {
        s.state = 'aim'; s.t = 0;
        Sound.jaws(s.x);
        tell('shark', 'A shark! Drop on to its back three times to see it off.');
      }
    } else if (s.state === 'aim') {
      s.face = Math.sign(dx) || s.face;
      if (s.t > 0.6) { s.state = 'charge'; s.t = 0; s.vy = clamp(dy / 0.9, -90, 90); Sound.rush(s.x); }
    } else if (s.state === 'charge') {
      s.x += s.face * 290 * dt;
      s.y = clamp(s.y + s.vy * dt, WATER.top + 50, WATER.bed - 40);
      if (s.t > 1.1 || s.x < s.x0 - 60 || s.x > s.x1 + 60) { s.state = 'patrol'; s.rest = 1.3; s.vy = 0; }
    } else if (s.t > 0.9) {                             // it was dazed by a bonk, and has come round
      s.state = 'patrol'; s.rest = 0.5;
    }
    if (!live || s.state === 'dazed') return;
    const hit = meet(s, 36, 15);
    if (hit === 2 || (hit === 1 && --s.hp <= 0)) knock(s, 5);
    else if (hit === 1) { s.state = 'dazed'; s.t = 0; s.vy = 0; word(s.x, s.y - 34, 'BONK!'); }
  },

  /* A falcon circles over Pico while he is on its stretch of sky. Every few seconds it hangs in the air and screams,
   * then dives and sweeps across the cloud he was standing on, at the height of his head. He has to duck. */
  falcon(f, dt, live) {
    const p = pico, here = live && p.x > f.x0 && p.x < f.x1;
    if (f.state === 'away') {                           // waiting high above, out of sight
      f.x = damp(f.x, clamp(p.x, f.x0, f.x1), 1, dt); f.y = damp(f.y, cam.y - 140, 2, dt);
      if (here) { f.state = 'soar'; f.t = 0; f.wait = 2; }
    } else if (f.state === 'soar') {
      const tx = p.x + Math.sin(f.t * 1.1 + f.seed) * 170, ty = Math.max(cam.y + 84, p.y - 215) + Math.sin(f.t * 2.3) * 10;
      if (Math.abs(tx - f.x) > 6) f.face = Math.sign(tx - f.x);
      f.x = damp(f.x, tx, 2.2, dt); f.y = damp(f.y, ty, 3, dt);
      if (!here) f.state = 'away';
      else if (f.t > f.wait) {
        f.state = 'cry'; f.t = 0;
        Sound.cry(f.x);
        tell('falcon', 'A falcon! When it dives, hold ↓ to duck under it.');
      }
    } else if (f.state === 'cry') {
      f.face = Math.sign(p.x - f.x) || f.face;
      if (f.t > 0.75) {
        f.dir = f.face;
        f.level = p.ground ? p.y : p.safe.l.y;
        f.fx = f.x; f.fy = f.y;
        f.ax = p.x - f.dir * 250; f.bx = p.x + f.dir * 250;
        f.state = 'dive'; f.t = 0;
        Sound.dive(f.x);
      }
    } else if (f.state === 'dive') {
      const u = Math.min(1, f.t / 0.55);
      f.x = lerp(f.fx, f.ax, ease(u)); f.y = lerp(f.fy, f.level - 38, u * u);
      if (u >= 1) { f.state = 'skim'; f.t = 0; }
    } else if (f.state === 'skim') {
      f.x += f.dir * 540 * dt; f.y = f.level - 38;
      if ((f.x - f.bx) * f.dir > 0) { f.state = 'climb'; f.t = 0; }
    } else {                                            // climbing away again
      f.x += f.dir * 300 * dt; f.y -= 340 * Math.min(1, f.t * 3) * dt;
      if (f.t > 0.8) { f.state = here ? 'soar' : 'away'; f.t = 0; f.wait = rand(2, 3.2); }
    }
    if (!live || !(f.state === 'skim' || (f.state === 'dive' && f.t > 0.42))) return;
    const b = picoBox();                                // its talons
    if (b.x1 < f.x - 24 || b.x0 > f.x + 24 || b.y1 < f.y - 14 || b.y0 > f.y + 16) return;
    if (p.pow.big > 0) knock(f, 3); else hurtPico(f.x - f.dir * 12);
  },
};

function stepCritters(dt) {
  const live = !pico.out && !pico.carried;
  for (let i = critters.length - 1; i >= 0; i--) {
    const c = critters[i];
    c.t += dt;
    if (c.state !== 'out') { MIND[c.kind](c, dt, live); continue; }
    // knocked out: it spins away, through the air or up through the water
    const wet = WATER.on && c.y > WATER.top + 4;
    c.vy = wet ? damp(c.vy, -50, 3, dt) : c.vy + 1500 * dt;
    if (wet) c.vx = damp(c.vx, 0, 2, dt);
    c.x += c.vx * dt; c.y += c.vy * dt; c.rot += c.spin * (wet ? 0.3 : 1) * dt;
    if (c.t > 2.6) critters.splice(i, 1);
  }
}

/* ------------------------------------------------------------------ drawing
 * Each is drawn facing right, in the same outlined style as Pico. */
const MARTEN = { fur: '#80553a', dark: '#573624', bib: '#f6dd9c' };
const MARTEN_TAIL = [4.6, 6, 7, 7.6, 7.8, 7.4, 6.4, 4.8];
const FISH_TONES = [['#ffa13d', '#e2622a'], ['#ffd957', '#e59a1c'], ['#7fe0cf', '#2f9d94'], ['#f790ba', '#cf4a85']];
const SHARK = { top: '#6787a0', dark: '#46647c', belly: '#f1f6f8', line: '#1f3140' };
const FALCON = { back: '#5b6a83', dark: '#3d485c', belly: '#f6ecd4', bar: '#8c7257', beak: '#f8b930', line: '#232b39' };

function drawMarten(c, m) {
  const r = m.rear, ph = m.phase, air = m.h > 0 ? 1 : 0;
  const walk = m.state === 'prowl' ? 1 - r : 0;
  c.save();
  c.translate(m.x, m.y - m.h);
  if (m.state === 'out') { c.translate(0, -18); c.rotate(m.rot); c.translate(0, 18); }
  c.scale(m.face, 1);
  c.lineCap = c.lineJoin = 'round';

  const hx = -14, hy = -15;                             // its hips
  const a = r * 1.05 + air * 0.3;                       // how far it has reared up
  const sx = hx + Math.cos(a) * 30, sy = hy - Math.sin(a) * 30;     // its shoulders

  // tail: long and bushy
  const n = MARTEN_TAIL.length, tx = [], ty = [];
  let x = hx - 4, y = hy + 1;
  for (let i = 0; i < n; i++) {
    tx.push(x); ty.push(y);
    const s = i / (n - 1);
    const up = (6 + 20 * s + Math.sin(clock * 2.4 + s * 2.5 + m.home) * 7 + r * 28 * s - air * 60 * s) * Math.PI / 180;
    x -= Math.cos(up) * 5.6; y -= Math.sin(up) * 5.6;
  }
  c.fillStyle = LINE;
  c.beginPath();
  for (let i = 0; i < n; i++) { c.moveTo(tx[i] + MARTEN_TAIL[i] + 1.5, ty[i]); c.arc(tx[i], ty[i], MARTEN_TAIL[i] + 1.5, 0, TAU); }
  c.fill();
  c.fillStyle = MARTEN.dark;
  c.beginPath();
  for (let i = 0; i < n; i++) { c.moveTo(tx[i] + MARTEN_TAIL[i], ty[i]); c.arc(tx[i], ty[i], MARTEN_TAIL[i], 0, TAU); }
  c.fill();

  const paw = (fill, x0, y0, x1, y1) => {
    limb(c, fill, x0, y0, x1, y1, 4.4);
    c.fillStyle = MARTEN.dark; c.strokeStyle = LINE; c.lineWidth = 1.5;
    c.beginPath(); c.ellipse(x1 + 1.5, y1, 4.6, 2.6, 0, 0, TAU); c.fill(); c.stroke();
  };
  const hind = (far) => {
    const th = ph + (far ? Math.PI : 0);
    paw(far ? MARTEN.dark : MARTEN.fur, hx, hy + 4, hx + 1 + (far ? 5 : 0) + walk * Math.sin(th) * 6, -2.4 - walk * Math.max(0, Math.cos(th)) * 3 + air * 7);
  };
  const fore = (far) => {
    const th = ph + (far ? 0 : Math.PI), k = far ? 1 : 0;
    const gx = sx + 1 + k * 4 + walk * Math.sin(th) * 6, gy = -2.4 - walk * Math.max(0, Math.cos(th)) * 3;     // on the ground
    const ux = sx + 12 + k * 2, uy = sy + 3 - k * 7 + Math.sin(clock * 10 + k * 2) * 1.2 - air * 12;           // or raised to swat
    paw(far ? MARTEN.dark : MARTEN.fur, sx, sy + 3, lerp(gx, ux, r), lerp(gy, uy, r));
  };
  hind(true); fore(true);

  // body, with the creamy bib every pine marten wears
  limb(c, MARTEN.fur, hx, hy, sx, sy, 14.5);
  const nx = Math.sin(a), ny = Math.cos(a);             // towards its belly
  c.fillStyle = MARTEN.bib;
  c.beginPath(); c.ellipse(sx + nx * 2.8 + 1, sy + ny * 2.8 + 0.5, 8, 4.2, -a + 0.45, 0, TAU); c.fill();
  hind(false); fore(false);

  // head: big round ears and a pointed muzzle
  const ha = a * 0.45 + 0.22, X = sx + Math.cos(ha) * 11, Y = sy - Math.sin(ha) * 11;
  const angry = r > 0.4;
  c.fillStyle = MARTEN.dark; c.strokeStyle = LINE; c.lineWidth = 1.5;
  c.beginPath(); c.arc(X + 1.6, Y - 8.4, 4.2, 0, TAU); c.fill(); c.stroke();
  if (angry) {                                          // a snarl
    c.fillStyle = '#7a1f24'; c.strokeStyle = LINE; c.lineWidth = 1.2;
    c.beginPath(); c.moveTo(X + 7, Y + 4.6); c.lineTo(X + 16, Y + 3.4); c.lineTo(X + 11.6, Y + 10.5); c.closePath(); c.fill(); c.stroke();
  }
  blob(c, MARTEN.fur, [
    () => c.ellipse(X, Y, 8.6, 7.6, 0, 0, TAU),
    () => { c.moveTo(X + 3, Y - 5.8); c.quadraticCurveTo(X + 13, Y - 4, X + 18.5, Y + 2.2); c.quadraticCurveTo(X + 11, Y + 6.8, X + 2, Y + 6.6); c.closePath(); },
    () => c.arc(X - 4.4, Y - 7.6, 4.8, 0, TAU),
  ]);
  c.fillStyle = MARTEN.bib;
  c.beginPath(); c.arc(X - 4.4, Y - 7.6, 2.6, 0, TAU); c.fill();
  c.beginPath(); c.ellipse(X + 7.5, Y + 3.9, 7, 2.3, 0.12, 0, TAU); c.fill();      // pale under the chin
  if (angry) {
    c.fillStyle = '#fff';
    c.beginPath(); c.moveTo(X + 12, Y + 4.6); c.lineTo(X + 13.2, Y + 8); c.lineTo(X + 14.4, Y + 4.2); c.fill();
  }
  c.fillStyle = '#1a0d08';
  c.beginPath(); c.arc(X + 4.8, Y - 1.6, 1.8, 0, TAU); c.fill();
  c.beginPath(); c.ellipse(X + 17.8, Y + 1.8, 2.1, 1.8, 0, 0, TAU); c.fill();
  c.fillStyle = '#fff';
  c.beginPath(); c.arc(X + 5.4, Y - 2.2, 0.6, 0, TAU); c.fill();
  if (angry) {
    c.strokeStyle = LINE; c.lineWidth = 1.6;
    c.beginPath(); c.moveTo(X + 1.4, Y - 5.6); c.lineTo(X + 8, Y - 3.2); c.stroke();
  }
  c.restore();
}

function drawFish(c, f) {
  const [light, dark] = FISH_TONES[f.tone], out = f.state === 'out';
  c.save();
  c.translate(f.x, f.y);
  if (out) c.rotate(f.rot);
  else if (f.state === 'jump') c.rotate(Math.atan2(f.vy, 130));       // nose up on the way up, nose down on the way down
  c.scale(f.face, out ? -1 : 1);
  c.lineJoin = c.lineCap = 'round';
  c.strokeStyle = SHARK.line; c.lineWidth = 2;

  c.save();                                             // tail
  c.translate(-12, 0); c.rotate(Math.sin(f.t * 10) * 0.42);
  c.fillStyle = dark;
  c.beginPath(); c.moveTo(1, 0); c.lineTo(-11, -9); c.quadraticCurveTo(-7, 0, -11, 9); c.closePath(); c.fill(); c.stroke();
  c.restore();
  c.fillStyle = dark;                                   // fins on its back and belly
  c.beginPath(); c.moveTo(-6, -8); c.quadraticCurveTo(0, -18, 8, -8); c.closePath(); c.fill(); c.stroke();
  c.beginPath(); c.moveTo(-3, 8); c.quadraticCurveTo(-2, 14, 5, 8); c.closePath(); c.fill(); c.stroke();
  c.fillStyle = light;
  c.beginPath(); c.ellipse(0, 0, 15, 10, 0, 0, TAU); c.fill(); c.stroke();
  c.save();
  c.clip();
  c.fillStyle = 'rgba(255,255,255,.5)';
  c.beginPath(); c.ellipse(2, 7, 14, 6, 0, 0, TAU); c.fill();
  c.strokeStyle = dark; c.lineWidth = 2.4;
  c.beginPath(); c.moveTo(-5, -11); c.quadraticCurveTo(-8, 0, -5, 11); c.moveTo(1, -11); c.quadraticCurveTo(-2, 0, 1, 11); c.stroke();
  c.restore();
  c.fillStyle = '#fff'; c.strokeStyle = SHARK.line; c.lineWidth = 1.2;
  c.beginPath(); c.arc(8, -2.6, 3.7, 0, TAU); c.fill(); c.stroke();
  c.lineWidth = 1.6;
  if (out) {
    c.beginPath(); c.moveTo(6, -4.6); c.lineTo(10, -0.6); c.moveTo(10, -4.6); c.lineTo(6, -0.6); c.stroke();
  } else {
    c.fillStyle = '#16212b';
    c.beginPath(); c.arc(9, -2.4, 1.8, 0, TAU); c.fill();
    c.beginPath(); c.moveTo(4.4, -7.6); c.lineTo(11.6, -5.6); c.stroke();     // a cross little brow
  }
  c.beginPath(); c.moveTo(14, 3); c.quadraticCurveTo(11.5, 3, 10.5, 5); c.stroke();
  c.restore();
}

function drawShark(c, s) {
  const out = s.state === 'out', aim = s.state === 'aim', charge = s.state === 'charge', dazed = s.state === 'dazed';
  const open = aim ? Math.min(1, s.t / 0.3) : charge ? 1 : 0;
  c.save();
  c.translate(s.x + (aim ? Math.sin(s.t * 70) * 1.6 : 0), s.y);
  if (out) c.rotate(s.rot);
  c.scale(s.face, out ? -1 : 1);
  c.lineJoin = c.lineCap = 'round';
  c.strokeStyle = SHARK.line; c.lineWidth = 2.5;

  c.save();                                             // tail
  c.translate(-34, 0); c.rotate(Math.sin(s.t * (charge ? 16 : 5)) * (charge ? 0.32 : 0.2));
  c.fillStyle = SHARK.dark;
  c.beginPath(); c.moveTo(2, -3); c.lineTo(-18, -22); c.quadraticCurveTo(-11, -2, -14, 15); c.lineTo(2, 4); c.closePath(); c.fill(); c.stroke();
  c.restore();
  c.fillStyle = SHARK.dark;                             // fins
  c.beginPath(); c.moveTo(-8, -12); c.lineTo(-15, -33); c.quadraticCurveTo(3, -23, 9, -12); c.closePath(); c.fill(); c.stroke();
  c.beginPath(); c.moveTo(6, 8); c.lineTo(-6, 26); c.quadraticCurveTo(10, 20, 17, 9); c.closePath(); c.fill(); c.stroke();

  const jaw = open * 7;                                 // body: a long snout, with the mouth cut in underneath
  const body = () => {
    c.moveTo(42, -3);
    c.bezierCurveTo(26, -17, -10, -17, -36, -4);
    c.lineTo(-36, 4);
    c.bezierCurveTo(-12, 15, 8, 16, 22, 11 + jaw);
    c.lineTo(27, 5);
    c.lineTo(38, 3 + jaw * 0.2);
    c.closePath();
  };
  c.fillStyle = dazed && Math.floor(s.t * 12) % 2 ? '#c9dbe6' : SHARK.top;
  c.beginPath(); body(); c.fill(); c.stroke();
  c.save();
  c.clip();
  c.fillStyle = SHARK.belly;
  c.beginPath(); c.moveTo(-40, 5); c.bezierCurveTo(-10, 2, 14, 4, 44, 1); c.lineTo(44, 30); c.lineTo(-40, 30); c.fill();
  c.restore();
  if (open) {                                           // jaws
    c.fillStyle = '#8c1d2a';
    c.beginPath(); c.moveTo(22, 11 + jaw); c.lineTo(27, 5); c.lineTo(38, 3 + jaw * 0.2); c.lineTo(34, 9 + jaw); c.closePath(); c.fill(); c.stroke();
  }
  c.fillStyle = '#fff'; c.strokeStyle = SHARK.line; c.lineWidth = 1;
  c.beginPath();                                        // teeth along the top of the mouth
  for (let i = 0; i < 4; i++) { const x = 27.5 + i * 2.7; c.moveTo(x, 5 - i * 0.5); c.lineTo(x + 1.3, 8.4 - i * 0.5); c.lineTo(x + 2.6, 4.6 - i * 0.5); }
  c.fill(); c.stroke();
  c.strokeStyle = SHARK.line; c.lineWidth = 1.6;        // gills
  c.beginPath();
  for (let i = 0; i < 3; i++) { c.moveTo(9 + i * 4, -6); c.quadraticCurveTo(7 + i * 4, 0, 9 + i * 4, 6); }
  c.stroke();
  if (out || dazed) {
    c.beginPath(); c.moveTo(25, -9); c.lineTo(30, -4); c.moveTo(30, -9); c.lineTo(25, -4); c.stroke();
  } else {
    c.fillStyle = '#10181f';
    c.beginPath(); c.arc(27.5, -6.4, 2.3, 0, TAU); c.fill();
    c.lineWidth = 2;
    c.beginPath(); c.moveTo(22.5, -10.6); c.lineTo(31, -8); c.stroke();
  }
  c.restore();

  if (out) return;
  if (dazed) {                                          // stars going round its head
    c.fillStyle = '#ffe27a';
    c.beginPath();
    for (let i = 0; i < 3; i++) { const a = s.t * 9 + i * TAU / 3; star(c, s.x + s.face * 24 + Math.cos(a) * 13, s.y - 22 + Math.sin(a) * 4, 4.4); }
    c.fill();
  }
  if (s.hp < 3) {                                       // how many bonks it can still take
    for (let i = 0; i < 3; i++) {
      c.fillStyle = i < s.hp ? '#ff6b7d' : 'rgba(255,255,255,.3)';
      c.beginPath(); c.arc(s.x - 9 + i * 9, s.y - 40, 3, 0, TAU); c.fill();
    }
  }
}

function drawFalcon(c, f) {
  let tilt = 0, flap = 0.12 + Math.sin(f.t * 5) * 0.2, span = 1, cry = false, claws = 0;
  if (f.state === 'cry') { tilt = -0.4; flap = 0.7 + Math.sin(f.t * 26) * 0.6; cry = true; }
  else if (f.state === 'dive') { tilt = lerp(0.9, 0.1, Math.min(1, f.t / 0.55) ** 2); flap = 0.25; span = 0.6; claws = Math.min(1, f.t / 0.4); }
  else if (f.state === 'skim') { tilt = 0.04; flap = 0.5 + Math.sin(f.t * 30) * 0.05; claws = 1; }
  else if (f.state === 'climb') { tilt = -0.5; flap = 0.5 + Math.sin(f.t * 18) * 0.7; }
  else if (f.state === 'out') { flap = 1.2; }

  c.save();
  c.translate(f.x, f.y);
  if (f.state === 'out') c.rotate(f.rot);
  c.scale(f.face, 1);
  c.rotate(tilt);
  c.lineJoin = c.lineCap = 'round';
  c.strokeStyle = FALCON.line; c.lineWidth = 2;

  const wing = (fill, lift) => {                        // long and pointed, hinged at the shoulder
    c.save();
    c.translate(4, -5); c.rotate(flap + lift); c.scale(span, 1);
    c.fillStyle = fill;
    c.beginPath();
    c.moveTo(8, 2);
    c.quadraticCurveTo(-8, -12, -52, -9);
    c.lineTo(-41, -3); c.lineTo(-45, 1); c.lineTo(-32, 3); c.lineTo(-35, 7); c.lineTo(-20, 7); c.lineTo(-21, 11);
    c.quadraticCurveTo(-4, 10, 8, 2);
    c.fill(); c.stroke();
    c.restore();
  };

  wing(FALCON.dark, 0.3);
  c.fillStyle = FALCON.dark;                            // tail
  c.beginPath(); c.moveTo(-13, -4); c.lineTo(-37, -7); c.lineTo(-39, 1); c.lineTo(-35, 6); c.lineTo(-13, 5); c.closePath(); c.fill(); c.stroke();
  if (claws) {                                          // talons, reaching down and forward
    c.strokeStyle = FALCON.line; c.lineWidth = 5.5;
    c.beginPath(); c.moveTo(1, 6); c.lineTo(1 + claws * 7, 6 + claws * 9); c.stroke();
    c.strokeStyle = FALCON.beak; c.lineWidth = 3;
    c.beginPath(); c.moveTo(1, 6); c.lineTo(1 + claws * 7, 6 + claws * 9); c.stroke();
    c.strokeStyle = FALCON.line; c.lineWidth = 1.8;
    c.beginPath();
    for (let i = -1; i <= 1; i++) { c.moveTo(1 + claws * 7, 6 + claws * 9); c.quadraticCurveTo(6 + claws * 7 + i * 3, 9 + claws * 9, 5 + claws * 7 + i * 4, 13 + claws * 9); }
    c.stroke();
    c.lineWidth = 2;
  }
  const body = () => c.ellipse(0, 0, 19, 9.5, 0, 0, TAU);
  const head = () => c.arc(16, -5, 7.8, 0, TAU);
  c.fillStyle = FALCON.back;
  c.beginPath(); body(); c.fill(); c.stroke();
  c.beginPath(); head(); c.fill(); c.stroke();
  c.beginPath(); body(); c.fill();                      // hide the line where head and body join
  c.save();
  c.beginPath(); body(); head(); c.clip();
  c.fillStyle = FALCON.belly;                           // pale underneath, with dark bars
  c.beginPath(); c.ellipse(4, 8, 22, 8, -0.1, 0, TAU); c.fill();
  c.beginPath(); c.ellipse(20, -1, 6, 5, 0, 0, TAU); c.fill();
  c.strokeStyle = FALCON.bar; c.lineWidth = 1.5;
  c.beginPath();
  for (let i = 0; i < 5; i++) { c.moveTo(-9 + i * 5, 3.5); c.lineTo(-8 + i * 5, 8); }
  c.stroke();
  c.strokeStyle = FALCON.dark; c.lineWidth = 3;         // the dark stripe under its eye
  c.beginPath(); c.moveTo(17.5, -4); c.lineTo(16.5, 3); c.stroke();
  c.restore();
  c.fillStyle = FALCON.beak; c.strokeStyle = FALCON.line; c.lineWidth = 1.5;
  c.beginPath(); c.moveTo(22.6, -7); c.quadraticCurveTo(30, -6.5, 29, 0.5); c.quadraticCurveTo(27, -2.6, 22.8, -2.4); c.closePath(); c.fill(); c.stroke();
  if (cry) { c.beginPath(); c.moveTo(22.8, -1.6); c.lineTo(27.5, 3.4); c.lineTo(22, 1.4); c.closePath(); c.fill(); c.stroke(); }
  c.beginPath(); c.arc(19, -6.6, 2.7, 0, TAU); c.fill();
  c.fillStyle = '#12161d';
  c.beginPath(); c.arc(19.4, -6.4, 1.6, 0, TAU); c.fill();
  c.strokeStyle = FALCON.line; c.lineWidth = 2;
  c.beginPath(); c.moveTo(14.6, -10.6); c.lineTo(22.6, -8.6); c.stroke();
  wing(FALCON.back, 0);
  c.restore();

  if (cry) {                                            // watch out!
    const x = f.x, y = f.y - 44 - Math.abs(Math.sin(f.t * 12)) * 4;
    c.fillStyle = '#fff'; c.strokeStyle = '#c0272d'; c.lineWidth = 2.5; c.lineJoin = 'round';
    c.beginPath(); c.arc(x, y, 10, 0, TAU); c.fill(); c.stroke();
    c.fillStyle = '#c0272d';
    c.font = `900 15px ${ROUND_FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('!', x, y + 1);
  }
}

const DRAW = { marten: drawMarten, fish: drawFish, leaper: drawFish, shark: drawShark, falcon: drawFalcon };

function drawCritters(x0, x1) {
  for (const c of critters) {
    if (c.x < x0 - 90 || c.x > x1 + 90) continue;
    if (c.state === 'out') ctx.globalAlpha = clamp(2.6 - c.t, 0, 1);
    DRAW[c.kind](ctx, c);
    ctx.globalAlpha = 1;
  }
}
