'use strict';
/* Pico the Squirrel — Pico himself: how he runs, jumps, ducks and swims, what the hazelnuts do to him, and how he is drawn. */

/* Tuning, in forest units and seconds. A full jump climbs about 120 and crosses about 160. */
const P = {
  run: 250, accel: 2000, brake: 2600, airAccel: 1500, airDrag: 300,
  jump: 700, hop: 260, gravUp: 2000, gravDown: 2600, maxFall: 900,
  coyote: 0.1,        // grace after running off a ledge, when a jump still counts
  buffer: 0.12,       // a jump pressed this long before landing still counts
  feet: 7,            // half the width of what has to be over a ledge to stand on it
  swim: 170, swimAccel: 900, sink: 45, dive: 230, rise: 190, stroke: 260, leap: 540,     // under water
  fast: 1.6, high: 1.45, big: 1.7,          // what the diamond, purple and golden hazelnuts multiply
  safe: 1.6,          // seconds nothing can hurt him again, after he has been hurt
};

const pico = {
  x: 0, y: 0, vx: 0, vy: 0, face: 1,                // x, y: the spot between his feet
  ground: null,                                     // the ledge he is standing on
  coyote: 0, buffer: 0, rising: false,
  safe: null,                                       // where to put him back after a fall
  duck: false, swim: false,
  size: 1,                                          // the golden hazelnut makes him grow
  hurt: 0,                                          // seconds left of flickering, when nothing can hurt him
  ping: 0,                                          // seconds until his bubble sparkles again
  out: 0,                                           // seconds since he lost his last life
  carried: null,                                    // the end of a level is taking him away: 'fall' or 'rise'
  pow: { speed: 0, big: 0, shield: 0, jump: 0, swim: 0 },     // seconds left of each power
  phase: 0, sq: 0, sqV: 0, blink: 2,                // stride, squash and stretch, blinking
  pose: { run: 0, up: 0, down: 0, duck: 0, swim: 0 },         // how much of each pose he is in: they blend
};

const over = (l, x) => x + P.feet * pico.size > l.x && x - P.feet * pico.size < l.x + l.w;

/** Put Pico at the start of a level. enter: 'drop' lets him fall in from above, 'rise' shoots him up from below. */
function placePico(x, y, enter) {
  const p = pico;
  p.x = x; p.y = y; p.vx = p.vy = 0; p.face = 1; p.size = 1;
  for (const k of POWERS) p.pow[k] = 0;
  p.ground = ledges.find((l) => l.y === y && over(l, x)) || null;
  p.safe = { l: p.ground, x };
  if (enter === 'drop') { p.ground = null; p.y -= 430; p.vy = 250; }
  if (enter === 'rise') { p.ground = null; p.y += 340; p.vy = -1320; }
  p.coyote = p.buffer = 0; p.rising = false;
  p.duck = p.swim = false; p.hurt = p.ping = p.out = 0; p.carried = null;
  p.phase = p.sq = p.sqV = 0;
  for (const k in p.pose) p.pose[k] = 0;
}

/** The part of Pico that can be caught. */
function picoBox() {
  const p = pico, s = p.size;
  if (p.swim) return { x0: p.x - 13 * s, x1: p.x + 13 * s, y0: p.y - 24 * s, y1: p.y - 2 };
  return { x0: p.x - 8 * s, x1: p.x + 8 * s, y0: p.y - (p.duck ? 13 : 28) * s, y1: p.y };
}

/** One physics step. ctl: { dir: -1 | 0 | 1, jump: held, pressed: pressed just now, down: held }. */
function stepPico(dt, ctl) {
  const p = pico;
  for (const k of POWERS) p.pow[k] = Math.max(0, p.pow[k] - dt);
  p.hurt = Math.max(0, p.hurt - dt);
  p.ping = Math.max(0, p.ping - dt);
  const fading = p.pow.big < 1.6 && Math.floor(p.pow.big * 7) % 2;       // he flickers smaller as the gold wears off
  p.size = damp(p.size, p.pow.big > 0 ? (fading ? 1.35 : P.big) : 1, 14, dt);

  if (p.out) {                              // his last life is gone: he tumbles out of the picture
    p.out += dt;
    p.vy = Math.min(P.maxFall, p.vy + P.gravDown * 0.7 * dt);
    p.x += p.vx * dt; p.y += p.vy * dt;
  } else if (p.carried) {
    carry(dt);
  } else {
    if (p.swim) swimStep(dt, ctl); else landStep(dt, ctl);
    bump();
  }
}

function landStep(dt, ctl) {
  const p = pico, fast = p.pow.speed > 0 ? P.fast : 1;

  p.duck = ctl.down && !!p.ground;          // ducking, he stays where he is
  const dir = p.duck ? 0 : ctl.dir;
  if (ctl.dir) p.face = ctl.dir;
  let rate = dir ? P.airAccel : P.airDrag;
  if (p.ground) rate = dir && p.vx * dir >= 0 ? P.accel : P.brake;
  p.vx = approach(p.vx, dir * P.run * fast, rate * fast * dt);

  // a jump press is remembered for a moment, and so is the ledge he has just run off
  p.buffer = ctl.pressed ? P.buffer : Math.max(0, p.buffer - dt);
  p.coyote = p.ground ? P.coyote : Math.max(0, p.coyote - dt);
  if (p.buffer > 0 && p.coyote > 0) {
    const high = p.pow.jump > 0;
    if (p.ground) kick(p.ground, p.x, 60);
    p.vy = -P.jump * (high ? P.high : 1); p.ground = null; p.rising = true; p.duck = false;
    p.buffer = p.coyote = 0;
    p.sq = 0.16; p.sqV = 0;
    puff(p.x, p.y, high ? 7 : 3);
    if (high) spark(p.x, p.y - 4, 7, `rgb(${NUT.jump.rgb})`, 110);
    if (mode === 'play') Sound.jump(high);
  }

  p.x += p.vx * dt;
  if (p.x < 12 || p.x > WORLD.w - 12) { p.x = clamp(p.x, 12, WORLD.w - 12); p.vx = 0; }

  if (p.ground) {
    // where two ledges meet, look for the next one before falling
    if (!over(p.ground, p.x)) p.ground = ledges.find((l) => l.y === p.y && over(l, p.x)) || null;
  } else {
    if (p.rising && !ctl.jump && p.vy < -P.hop) p.vy = -P.hop;       // letting go early makes it a hop
    p.vy = Math.min(P.maxFall, p.vy + (p.vy < 0 ? P.gravUp : P.gravDown) * dt);
    if (p.vy >= 0) p.rising = false;
    const was = p.y;
    p.y += p.vy * dt;
    if (p.vy > 0) {
      // ledges only stop him on the way down, so he can jump up through them from below
      let hit = null;
      for (const l of ledges) if (l.y >= was && l.y <= p.y && over(l, p.x) && (!hit || l.y < hit.y)) hit = l;
      if (hit) {
        kick(hit, p.x, p.vy * 0.08);
        p.sqV = -2.2 - p.vy / 320;
        if (mode === 'play') Sound.land(hit.kind, p.vy > 650);
        if (p.size > 1.3 && p.vy > 400) shake(3);           // a golden Pico lands with a thump
        if (hit.kind === 'pad' || hit.kind === 'log' || hit.kind === 'sand') splash(p.x, WATER.top, hit.kind === 'sand' ? 12 : 5, 0.6);
        else puff(p.x, hit.y, hit.kind === 'cloud' ? 7 : 4);
        if (hit.kind === 'branch' && p.vy > 420) shed(p.x, hit.y + 16, 2, 26);
        p.y = hit.y; p.vy = 0; p.ground = hit;
      }
    }
  }

  if (p.ground) p.safe = { l: p.ground, x: clamp(p.x, p.ground.x + 16, p.ground.x + p.ground.w - 16) };
  else if (WATER.on && p.y > WATER.top + 14) plunge();
  else if (p.y > WORLD.h + 160) rescue();
}

/** He has fallen into the river. With the blue hazelnut he swims; without it, that is a life lost. */
function plunge() {
  const p = pico;
  splash(p.x, WATER.top, 12, clamp(p.vy / 450, 0.5, 1.3));
  Sound.splash(true);
  if (p.pow.swim > 0) {
    p.swim = true; p.rising = p.duck = false;
    p.vy *= 0.35; p.vx *= 0.7;
    tell('swimming', 'Swim with ← and →. Jump to go up, ↓ to dive. Drop on to a fish from above to bonk it!');
  } else {
    tell('water', 'Pico can\'t swim! He needs a blue hazelnut before he can go in the water.');
    rescue();
  }
}

function swimStep(dt, ctl) {
  const p = pico, fast = p.pow.speed > 0 ? P.fast : 1, top = WATER.top + 12;
  if (ctl.dir) p.face = ctl.dir;
  p.ground = null; p.duck = false;
  p.vx = approach(p.vx, ctl.dir * P.swim * fast, P.swimAccel * dt);
  p.vy = approach(p.vy, ctl.down ? P.dive : ctl.jump ? -P.rise : P.sink, 1000 * dt);
  if (ctl.pressed) {                        // every press is a stroke upwards
    p.vy = Math.min(p.vy, -P.stroke);
    p.sq = 0.1;
    bubble(p.x - p.face * 8, p.y - 8); bubble(p.x - p.face * 4, p.y - 16);
    Sound.stroke();
  }
  p.x += p.vx * dt;
  if (p.x < 14 || p.x > WORLD.w - 14) { p.x = clamp(p.x, 14, WORLD.w - 14); p.vx = 0; }
  p.y += p.vy * dt;

  if (p.y < top) {
    if (ctl.jump && p.vy < -120) {          // still pushing up at the surface: he leaps out
      p.swim = false; p.vy = -P.leap; p.rising = true; p.coyote = 0;
      splash(p.x, WATER.top, 8, 0.8);
      Sound.splash(false);
    } else {
      p.y = top; p.vy = Math.max(p.vy, 0);
    }
  }
  if (p.y > WATER.bed - 3) { p.y = WATER.bed - 3; p.vy = Math.min(p.vy, 0); }
  if (Math.random() < dt * 1.6) bubble(p.x + p.face * 12, p.y - 18);
}

/** Rock is solid: push Pico out of it by the shortest way. */
function bump() {
  const p = pico, half = (p.swim ? 13 : 8) * p.size, tall = (p.swim ? 24 : 28) * p.size;
  for (const w of walls) {
    const x0 = w.x0 - half, x1 = w.x1 + half, y0 = w.y0, y1 = w.y1 + tall;
    if (p.x <= x0 || p.x >= x1 || p.y <= y0 || p.y >= y1) continue;
    const left = p.x - x0, right = x1 - p.x, up = p.y - y0, down = y1 - p.y, least = Math.min(left, right, up, down);
    if (least === left) { p.x = x0; p.vx = Math.min(p.vx, 0); }
    else if (least === right) { p.x = x1; p.vx = Math.max(p.vx, 0); }
    else if (least === up) { p.y = y0; p.vy = Math.min(p.vy, 0); }
    else { p.y = y1; p.vy = Math.max(p.vy, 0); }
  }
}

/** The end of a level takes Pico away: he falls out of the forest, or the geyser shoots him out of the river. */
function carry(dt) {
  const p = pico;
  p.ground = null; p.duck = false;
  if (p.carried === 'fall') {
    p.vx = approach(p.vx, 40, 300 * dt);
    p.vy = Math.min(P.maxFall, p.vy + P.gravDown * dt);
  } else {
    p.x = damp(p.x, GOAL.x, 8, dt); p.vx = 0;
    p.vy = approach(p.vy, -780, 2400 * dt);
    p.swim = p.y > WATER.top + 12;
    if (p.swim && Math.random() < 0.3) bubble(p.x, p.y, 16);
  }
  p.x += p.vx * dt; p.y += p.vy * dt;
}

/** A life is lost. Returns false if it was the last one. */
function harm() {
  const p = pico;
  game.lives--;
  flash('255,60,70', 0.35);
  shake(6);
  if (game.lives > 0) return true;
  Sound.lost();
  shake(9);
  p.out = STEP;
  p.ground = null; p.swim = p.duck = false;
  p.vy = Math.min(p.vy, -420);
  return false;
}

/** Something has caught Pico. fromX: where it is. Returns true if that cost him a life. */
function hurtPico(fromX) {
  const p = pico;
  if (p.hurt > 0 || p.out || p.carried) return false;
  if (p.pow.shield > 0) {                   // his bubble takes it
    if (!p.ping) {
      spark(p.x, p.y - 14 * p.size, 6, `rgb(${NUT.shield.rgb})`, 120); p.ping = 0.4;
      ring(p.x, p.y - (p.swim ? 13 : 21) * p.size, `rgb(${NUT.shield.rgb})`, 34 * p.size, 0.3);
      Sound.shield();
    }
    return false;
  }
  const away = Math.sign(p.x - fromX) || -p.face;
  p.hurt = P.safe;
  p.vx = away * (p.swim ? 190 : 150);
  p.vy = p.swim ? -70 : -270;
  if (!p.swim) { p.ground = null; p.rising = p.duck = false; }
  p.sq = 0.2;
  spark(p.x, p.y - 14 * p.size, 9, '#fff', 130);
  Sound.hurt();
  harm();
  return true;
}

/** Pico fell out of the world, or into water he can't swim in: back to where he last stood.
 * If he has any super powers the fall costs him those; only if he has none does it cost a life. */
function rescue() {
  const p = pico, lost = POWERS.filter((k) => k !== 'swim' && p.pow[k] > 0);      // with the blue one, water is no fall
  if (lost.length) {
    for (const k of lost) p.pow[k] = 0;
    tell('fall', 'Phew! That fall cost Pico his super power, but not a life.');
  } else if (p.hurt <= 0 && !harm()) {
    return;                                         // (a fall straight after being hurt doesn't cost a second life)
  }
  p.x = p.safe.x; p.y = p.safe.l.y; p.vx = p.vy = 0;
  p.ground = p.safe.l; p.swim = false; p.hurt = P.safe;
  puff(p.x, p.y, 7);
  Sound.poof();
  if (lost.length) word(p.x, p.y - 46, 'POOF!');
}

function animatePico(dt) {
  const p = pico, air = !p.ground && !p.swim;
  p.pose.run = damp(p.pose.run, p.ground && !p.duck ? clamp(Math.abs(p.vx) / P.run, 0, 1) : 0, 14, dt);
  p.pose.up = damp(p.pose.up, air ? clamp(-p.vy / 380, 0, 1) : 0, 16, dt);
  p.pose.down = damp(p.pose.down, air ? clamp(p.vy / 380, 0, 1) : 0, 16, dt);
  p.pose.duck = damp(p.pose.duck, p.duck ? 1 : 0, 24, dt);
  p.pose.swim = damp(p.pose.swim, p.swim ? 1 : 0, 10, dt);
  p.phase += (p.swim ? 70 + Math.abs(p.vx) * 0.7 + Math.abs(p.vy) * 0.3 : Math.abs(p.vx)) * dt * (TAU / 44);
  p.sqV += (-p.sq * 340 - p.sqV * 17) * dt;
  p.sq = clamp(p.sq + p.sqV * dt, -0.3, 0.3);
  p.blink -= dt;
  if (p.blink < -0.13) p.blink = rand(1.6, 4.5);
}

/* ------------------------------------------------------------------ drawing
 * Pico is drawn facing right, with his feet at the origin, about 50 units tall to the tips of his ears. */
const FUR = '#df6c2c', FUR_FAR = '#b9541f', CREAM = '#ffe9c8', PINK = '#f2a183';
const TAIL = '#e77f35', TAIL_LIGHT = '#f9b066', LINE = '#4b2412';
const TAIL_R = [5.2, 7.2, 8.8, 9.8, 10.4, 10.4, 9.8, 8.6, 6.6];     // how bushy the tail is, from rump to tip

/** Give a group of shapes one outline around all of them, then fill them. */
function blob(c, fill, shapes) {
  c.strokeStyle = LINE; c.lineWidth = 3;
  for (const shape of shapes) { c.beginPath(); shape(); c.stroke(); }
  c.fillStyle = fill;
  for (const shape of shapes) { c.beginPath(); shape(); c.fill(); }
}

function limb(c, fill, x0, y0, x1, y1, w) {
  c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1);
  c.strokeStyle = LINE; c.lineWidth = w + 3; c.stroke();
  c.strokeStyle = fill; c.lineWidth = w; c.stroke();
}

/** o: { x, y, face, size, run, up, down, duck, swim, spin, phase, sq, blink, t }.
 * run, up, down, duck and swim are 0..1 and blend the poses. */
function drawPico(c, o) {
  const swim = o.swim || 0, air0 = Math.min(1, o.up + o.down), air = air0 * (1 - swim), feet = (1 - air0) * (1 - swim);
  const wUp = air0 ? air * o.up / (o.up + o.down) : 0, wDown = air - wUp;
  const wDuck = feet * (o.duck || 0), wRun = (feet - wDuck) * o.run, wIdle = feet - wDuck - wRun;
  const mix = (idle, run, up, down, duck = idle, wet = up) => idle * wIdle + run * wRun + up * wUp + down * wDown + duck * wDuck + wet * swim;
  const ph = o.phase, size = o.size || 1;
  const lean = mix(0, 0.26, -0.12, 0.14, 0.8, 0.1);
  const bob = mix(Math.sin(o.t * 2.6) * 0.5, -Math.abs(Math.sin(ph)) * 1.6, 0, 0, 0, Math.sin(ph) * 0.7);
  const low = wDuck * 5;                              // ducking, he presses himself down on to the ledge
  const body = -9 + bob + low;

  c.save();
  c.translate(o.x, o.y);
  c.scale(o.face * size * (1 - o.sq * 0.6 + wDuck * 0.1), size * (1 + o.sq - wDuck * 0.24));
  const tilt = swim * 1.15 + (o.spin || 0);           // swimming, he lies along the water
  if (tilt) { c.translate(0, -13); c.rotate(tilt); c.translate(0, 13); }
  c.lineJoin = c.lineCap = 'round';

  // --- tail: curled up his back when he stands, streaming behind when he runs or swims, trailing every jump, laid flat when he ducks
  const n = TAIL_R.length, tx = [], ty = [];
  const link = mix(5, 5.8, 5.6, 5.4, 5.4, 5.8);
  let x = -6.5, y = -10 + bob * 0.5 + low;
  for (let i = 0; i < n; i++) {
    tx.push(x); ty.push(y);
    const s = i / (n - 1);
    const up = mix(                                   // degrees above pointing straight back
      38 + 70 * Math.sin(Math.PI * s ** 0.85) - 55 * s ** 4 + Math.sin(o.t * 1.8 + s * 2) * 5 * s,
      14 + 60 * s ** 1.4 + Math.sin(ph * 2 - s * 3.2) * (3 + 8 * s),
      -8 - 42 * s,
      64 + 40 * s,
      4 + 14 * Math.sin(Math.PI * s),
      -62 + Math.sin(ph * 2 - s * 3.4) * (5 + 12 * s)) * Math.PI / 180;
    x -= Math.cos(up) * link; y -= Math.sin(up) * link;
  }
  c.fillStyle = LINE;
  c.beginPath();
  for (let i = 0; i < n; i++) { c.moveTo(tx[i] + TAIL_R[i] + 1.5, ty[i]); c.arc(tx[i], ty[i], TAIL_R[i] + 1.5, 0, TAU); }
  c.fill();
  c.fillStyle = TAIL;
  c.beginPath();
  for (let i = 0; i < n; i++) { c.moveTo(tx[i] + TAIL_R[i], ty[i]); c.arc(tx[i], ty[i], TAIL_R[i], 0, TAU); }
  c.fill();
  c.fillStyle = TAIL_LIGHT;                           // a paler streak down the outside
  c.beginPath();
  for (let i = 2; i < n; i++) {
    const dx = tx[i] - tx[i - 1], dy = ty[i] - ty[i - 1], d = Math.hypot(dx, dy) || 1, r = TAIL_R[i];
    const lx = tx[i] + dy / d * r * 0.34, ly = ty[i] - dx / d * r * 0.34;
    c.moveTo(lx + r * 0.5, ly); c.arc(lx, ly, r * 0.5, 0, TAU);
  }
  c.fill();

  // --- legs: the feet go round in a stride, tuck back on the way up, reach forward on the way down, and kick in the water
  const leg = (far) => {
    const th = ph + (far ? Math.PI : 0);
    const fx = mix(far ? 7 : 2.5, 1 - 9 * Math.cos(th), far ? -2.5 : -6, far ? 8.5 : 4.5, far ? 5 : -4, -4 + 3.5 * Math.sin(th));
    const fy = mix(0, -Math.max(0, Math.sin(th)) * 5.5, far ? 4.5 : 3.5, far ? -2 : -1, 0, (far ? 5.5 : 4.5) + Math.cos(th));
    const fur = far ? FUR_FAR : FUR;
    limb(c, fur, -1, body, fx - 1.5, fy - 3, 3.2);
    c.fillStyle = fur; c.strokeStyle = LINE; c.lineWidth = 1.5;
    c.beginPath(); c.ellipse(fx, fy - 2.4, 5.4, 2.5, mix(0, Math.sin(th) * 0.25, 0.7, -0.25, 0, 1.2), 0, TAU);
    c.fill(); c.stroke();
  };
  leg(true);

  // --- body, leaning into the run
  const arm = (far) => {
    const th = ph + (far ? Math.PI : 0), k = far ? 1.5 : 0;
    limb(c, far ? FUR_FAR : FUR, 4.5, -13,
      mix(10 + k, 5 + 6.5 * Math.sin(th), 14 + k, 13.5 + k, 10 + k, 12 + k + 3 * Math.sin(th)),
      mix(-9 - k * 0.6, -10 + 1.5 * Math.cos(th), -15.5 - k, -11.5 - k, -7.5, -18 + 2.5 * Math.cos(th)), 3);
  };
  const torso = () => c.ellipse(0.5, -8, 9.2, 11.5, 0, 0, TAU);
  const haunch = () => c.ellipse(-2.5, 0.5, 6.4, 7, 0, 0, TAU);
  c.save();
  c.translate(0, body);
  c.rotate(lean);
  arm(true);
  blob(c, FUR, [torso, haunch]);
  c.save();
  c.beginPath(); torso(); c.clip();
  c.fillStyle = CREAM;
  c.beginPath(); c.ellipse(4.5, -6.5, 5.4, 8.4, 0, 0, TAU); c.fill();
  c.restore();
  c.strokeStyle = LINE; c.lineWidth = 1.2;            // just a hint of where the haunch ends
  c.beginPath(); c.ellipse(-2.5, 0.5, 6.4, 7, 0, -1.1, 1.2); c.stroke();
  c.restore();
  leg(false);

  // --- head: it stays more level than the body
  c.save();
  c.translate(0, body);
  c.rotate(lean);
  c.save();
  c.translate(3 + wDuck * 2, -18 + wDuck * 5);
  c.rotate(-lean * 0.6 - swim * 0.75);
  // the ears fold back when he ducks or swims
  const fold = -(wDuck * 1.1 + swim * 0.8), fc = Math.cos(fold), fs = Math.sin(fold);
  const at = (dx, px, py) => [dx - 0.5 + (px + 0.5) * fc - (py + 13) * fs, -13 + (px + 0.5) * fs + (py + 13) * fc];
  const curve = (dx, pts) => {
    const q = pts.map(([px, py]) => at(dx, px, py));
    c.moveTo(q[0][0], q[0][1]);
    c.quadraticCurveTo(q[1][0], q[1][1], q[2][0], q[2][1]);
    c.quadraticCurveTo(q[3][0], q[3][1], q[4][0], q[4][1]);
  };
  const ear = (dx) => { curve(dx, [[-5, -12], [-8, -21], [-3.5, -25.5], [1.5, -21.5], [4, -14.5]]); c.closePath(); };
  const skull = () => c.ellipse(2.5, -7, 10.2, 9.2, 0, 0, TAU);
  const muzzle = () => c.ellipse(10.5, -4.2, 5, 4, 0, 0, TAU);
  c.fillStyle = FUR_FAR; c.strokeStyle = LINE; c.lineWidth = 1.5;
  c.beginPath(); ear(6.5); c.fill(); c.stroke();
  blob(c, FUR, [skull, muzzle, () => ear(0)]);
  c.save();
  c.beginPath(); skull(); muzzle(); c.clip();
  c.fillStyle = CREAM;
  c.beginPath(); c.ellipse(9.5, -1.2, 7.5, 5, -0.15, 0, TAU); c.fill();
  c.restore();
  c.fillStyle = PINK;
  c.beginPath(); curve(0, [[-3.4, -14], [-5.2, -20], [-3.3, -22.6], [0, -20], [1.6, -15.4]]); c.fill();
  if (o.blink > 0) {
    c.fillStyle = '#22120c';
    c.beginPath(); c.ellipse(7, -8.6, 2.4, 3, 0, 0, TAU); c.fill();
    c.fillStyle = '#fff';
    c.beginPath(); c.arc(7.9, -9.8, 1, 0, TAU); c.arc(6.3, -7.2, 0.5, 0, TAU); c.fill();
  } else {
    c.strokeStyle = LINE; c.lineWidth = 1.3;
    c.beginPath(); c.moveTo(4.8, -8.6); c.quadraticCurveTo(7, -6.8, 9.2, -8.6); c.stroke();
  }
  c.fillStyle = '#3a1a12';
  c.beginPath(); c.ellipse(15.2, -5.6, 1.9, 1.6, 0, 0, TAU); c.fill();
  c.strokeStyle = LINE; c.lineWidth = 1.1;
  c.beginPath(); c.moveTo(14.2, -2.6); c.quadraticCurveTo(12.2, -0.9, 10.2, -1.9); c.stroke();
  c.restore();
  arm(false);
  c.restore();

  c.restore();
}

/** Pico as he is right now, with whatever his hazelnuts have given him. */
function drawHero() {
  const p = pico, l = p.ground, s = p.size;
  const y = p.y + (l ? l.sag * bendAt(l, p.x) : 0), mid = y - 14 * s;
  if (l) {
    ctx.fillStyle = 'rgba(40,30,20,.22)';
    ctx.beginPath(); ctx.ellipse(p.x, y + 1.5, 11 * s, 2.6 * s, 0, 0, TAU); ctx.fill();
  }
  if (p.pow.jump > 0 && !p.swim) {                    // rings of purple light springing from his feet
    ctx.strokeStyle = `rgb(${NUT.jump.rgb})`; ctx.lineWidth = 2;
    for (let i = 0; i < 2; i++) {
      const k = (clock * 1.6 + i * 0.5) % 1;
      ctx.globalAlpha = 1 - k;
      ctx.beginPath(); ctx.ellipse(p.x, y + 2 - k * 5, (6 + k * 11) * s, (1.6 + k * 2.6) * s, 0, 0, TAU); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  if (p.pow.speed > 0 && Math.abs(p.vx) > 140) {      // streaks of speed behind him
    ctx.strokeStyle = `rgba(${NUT.speed.rgb},.85)`; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const yy = mid - 9 * s + i * 6 * s, x0 = p.x - p.face * (17 + (i % 2) * 7) * s;
      ctx.moveTo(x0, yy); ctx.lineTo(x0 - p.face * (12 + 14 * hash(i, Math.floor(clock * 18))), yy);
    }
    ctx.stroke();
  }
  if (!(p.hurt > 0 && Math.floor(p.hurt * 12) % 2)) {     // he flickers for a moment after he has been hurt
    drawPico(ctx, {
      x: p.x, y, face: p.face, size: s, run: p.pose.run, up: p.pose.up, down: p.pose.down, duck: p.pose.duck, swim: p.pose.swim,
      spin: p.out ? p.out * 9 : 0, phase: p.phase, sq: p.sq, blink: p.out ? -1 : p.blink, t: clock,
    });
  }
  const left = p.pow.shield;
  if (left > 2 || (left > 0 && Math.floor(left * 8) % 2)) {     // the ruby bubble, blinking as it wears off
    const r = 31 * s + Math.sin(clock * 5) * 0.8, cy = y - (p.swim ? 13 : 21) * s;
    const glass = ctx.createRadialGradient(p.x - r * 0.3, cy - r * 0.3, r * 0.2, p.x, cy, r);
    glass.addColorStop(0, `rgba(${NUT.shield.rgb},.04)`);
    glass.addColorStop(0.75, `rgba(${NUT.shield.rgb},.16)`);
    glass.addColorStop(1, `rgba(${NUT.shield.rgb},.5)`);
    ctx.fillStyle = glass;
    ctx.beginPath(); ctx.arc(p.x, cy, r, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.lineWidth = 2.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(p.x, cy, r - 5, -2.5, -1.7); ctx.stroke();
  }
}
