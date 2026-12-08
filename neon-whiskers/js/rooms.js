'use strict';
/* Neon Whiskers — the room base class and the first four skylight challenges */

const NOTE_RGB = ['255,93,143', '255,158,109', '255,209,102', '93,252,154', '110,231,255', '122,162,255', '167,139,250', '255,120,220'];
const NOTE_NAMES = 'CDEFGABC';

/* ---- little bits of set dressing shared by the rooms ---- */
function leafFan(c, x, y, s, col, angles = [-2.5, -1.95, -1.57, -1.2, -0.7]) {
  c.fillStyle = col;
  angles.forEach((a, i) => {
    const len = (i % 2 ? 24 : 18) * s;
    c.save(); c.translate(x, y); c.rotate(a + Math.PI / 2);
    c.beginPath(); c.ellipse(0, -len / 2, 4 * s, len / 2, 0, 0, TAU); c.fill();
    c.restore();
  });
}
function potPlant(c, x, y, s = 1, col = '#3ecf8e') {
  leafFan(c, x, y - 13 * s, s, col);
  c.fillStyle = '#c96f4a';
  c.beginPath(); c.moveTo(x - 9 * s, y - 14 * s); c.lineTo(x + 9 * s, y - 14 * s); c.lineTo(x + 6.5 * s, y); c.lineTo(x - 6.5 * s, y); c.closePath(); c.fill();
  c.fillStyle = 'rgba(255,255,255,.18)'; c.fillRect(x - 9 * s, y - 14 * s, 18 * s, 2);
}
function bookRow(c, x, y, rng, n = 5) {
  const cols = ['#ff5d8f', '#6ee7ff', '#ffd166', '#a78bfa', '#5dfc9a', '#ff9e6d'];
  for (let i = 0; i < n; i++) {
    const h = 22 + rng() * 14, w = 6 + rng() * 3;
    c.fillStyle = cols[(rng() * cols.length) | 0]; c.fillRect(x, y - h, w, h);
    c.fillStyle = 'rgba(0,0,0,.22)'; c.fillRect(x + w - 1.5, y - h, 1.5, h);
    x += w + 1;
  }
}
function bigLeaf(c, x, y, len, ang, col) {
  c.save(); c.translate(x, y); c.rotate(ang);
  c.fillStyle = col;
  c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(len * 0.5, -len * 0.32, len, 0); c.quadraticCurveTo(len * 0.5, len * 0.32, 0, 0); c.fill();
  c.strokeStyle = 'rgba(0,0,0,.2)'; c.lineWidth = 1.5;
  c.beginPath(); c.moveTo(0, 0); c.lineTo(len * 0.92, 0); c.stroke();
  c.restore();
}

/* ------------------------------------------------------------------ base */
class Room {
  constructor(g, id, hint, seconds, goal) {
    this.g = g; this.id = id; this.hint = hint; this.goal = goal; this.count = 0;
    this.label = ROOMS[id].label; this.rgb = ROOMS[id].rgb;
    this.state = 'intro'; this.st = 0; this.t = 0; this.freeze = false;
    this.cam = { x: 0, y: 0 };
    this.solids = []; this.oneways = [];
    this.world = { solids: this.solids, oneways: this.oneways, minX: 0, maxX: W };
    g.setTimer(seconds);
  }

  /** Advances the round clock and the cat. Rooms call this first each step. */
  tick(dt) {
    const g = this.g;
    this.t += dt; this.st += dt;
    if (this.state === 'intro') { if (this.st > 1.3) { this.state = 'play'; this.st = 0; } }
    else if (this.state === 'play') {
      if (!this.freeze) {
        const before = g.timer.t;
        g.timer.t = Math.max(0, before - dt);
        if (g.timer.t <= 5 && Math.ceil(g.timer.t) !== Math.ceil(before)) Sound.tick();
        if (g.timer.t <= 0) this.lose();
      }
    } else if (this.state === 'won') { if (this.st > 2.1) { this.state = 'done'; g.exitRoom(true); } }
    else if (this.state === 'lost') { if (this.st > 1.9) { this.state = 'done'; g.exitRoom(false); } }
    g.cat.update(dt, this.world, g.fx, this.state === 'intro' || this.state === 'play');
  }

  scoreOne(x, y, pts = 100) {
    this.count++;
    this.g.addScore(pts, x, y);
    if (this.count >= this.goal) this.win();
  }

  win() {
    if (this.state !== 'play') return;
    this.state = 'won'; this.st = 0;
    const g = this.g, c = g.cat;
    Sound.win(); Sound.meow();
    g.banner('Purr-fect!', 'Badge earned', this.rgb);
    g.fx.emit(c.cx, c.y, 70, { s0: 80, s1: 400, l0: 0.6, l1: 1.4, z0: 2, z1: 5, color: [`rgb(${this.rgb})`, '#fff', '#ffd166'], g: 320, shape: 'star', glow: true });
  }

  lose() {
    if (this.state !== 'play') return;
    this.state = 'lost'; this.st = 0;
    Sound.fail();
    this.g.banner('Time’s up!', 'Back to the roof', '255,90,110');
  }

  objective() { return `${this.what}  ${this.count} / ${this.goal}`; }

  finish(ctx) {
    this.g.cat.draw(ctx);
    this.g.fx.draw(ctx);
    this.g.drawFloaters(ctx);
  }
}

/* ============================================================ LASER LOFT */
class LaserRoom extends Room {
  constructor(g) {
    super(g, 'laser', 'Pounce on the red dot', 42, Math.min(10, 5 + g.level));
    this.what = 'Dot caught';
    this.solids.push({ x: -60, y: 480, w: W + 120, h: 120 });
    this.plats = [[108, 420, 204], [96, 364, 228], [150, 252, 150], [420, 384, 110], [470, 290, 110], [425, 196, 100],
      [700, 400, 190], [700, 310, 190], [700, 220, 190], [700, 130, 190]].map(([x, y, w]) => ({ x, y, w, h: 10, oneway: true }));
    this.oneways.push(...this.plats);
    // the robot vacuum: a hazard from the side, a free ride from above
    this.vac = { x: 620, y: 463, w: 68, h: 17, oneway: true, nodrop: true, dx: 0, dir: -1, speed: 100 + g.level * 18 };
    this.oneways.push(this.vac);

    this.spots = [];
    for (const p of this.plats) for (const f of [0.22, 0.78]) this.spots.push({ x: p.x + p.w * f, y: p.y - 24 });
    for (let x = 50; x <= 910; x += 107.5) this.spots.push({ x, y: 452 });
    this.spots.push({ x: 370, y: 400 }, { x: 630, y: 380 }, { x: 40, y: 320 }, { x: 925, y: 420 }, { x: 610, y: 250 }, { x: 370, y: 300 });
    this.dot = { x: 480, y: 330, fx: 480, fy: 330, tx: 480, ty: 330, k: 1, move: 0.3, dwell: 1.8, trail: [] };

    this.bg = makeLayer(W, H, (c) => this.paint(c));
    g.cat.reset(190, 420 - g.cat.h);
  }

  moveDot(move = 0.28) {
    const c = this.g.cat, d = this.dot;
    let s, n = 0;
    do { s = pick(this.spots); }
    while (++n < 30 && (Math.hypot(s.x - d.x, s.y - d.y) < 190 || Math.hypot(s.x - c.cx, s.y - c.cy) < 150));
    d.fx = d.x; d.fy = d.y; d.tx = s.x; d.ty = s.y; d.k = 0; d.move = move;
    d.dwell = Math.max(1.0, 2.4 - this.count * 0.12 - this.g.level * 0.15) + rand(0.5);
  }

  update(dt) {
    const g = this.g, c = g.cat, v = this.vac, d = this.dot;
    const nx = v.x + v.dir * v.speed * dt;
    if (nx < 30) v.dir = 1; else if (nx > W - 30 - v.w) v.dir = -1;
    const x1 = clamp(nx, 30, W - 30 - v.w);
    v.dx = x1 - v.x; v.x = x1;

    this.tick(dt);

    if (Math.random() < dt * 22) g.fx.emit(v.dir > 0 ? v.x : v.x + v.w, v.y + 14, 1, { a0: Math.PI, a1: TAU, s0: 10, s1: 40, l0: 0.2, l1: 0.5, z0: 2, z1: 3.5, color: 'rgba(210,200,240,.3)', shape: 'puff' });

    if (d.k < 1) {
      d.k = Math.min(1, d.k + dt / d.move);
      const e = easeInOut(d.k);
      d.x = lerp(d.fx, d.tx, e); d.y = lerp(d.fy, d.ty, e);
    } else {
      d.x = d.tx + Math.cos(this.t * 9) * 3; d.y = d.ty + Math.sin(this.t * 11) * 3;
      if (this.state === 'play' && (d.dwell -= dt) <= 0) this.moveDot();
    }
    d.trail.push(d.x, d.y);
    if (d.trail.length > 24) d.trail.splice(0, 2);
    if (this.state !== 'play') return;

    if (c.ground !== v && c.feet > v.y + 6 && c.y < v.y + v.h && c.x + c.w > v.x + 4 && c.x < v.x + v.w - 4) {
      g.hurtCat(c.cx < v.x + v.w / 2 ? -1 : 1);
    }
    if (d.k > 0.6 && c.touches(d.x, d.y, 6)) {
      g.fx.emit(d.x, d.y, 18, { s0: 60, s1: 240, l0: 0.25, l1: 0.6, z0: 1.5, z1: 3.5, color: ['#ff5a6e', '#ffd0d6'], glow: true });
      Sound.collect(this.count);
      if (this.count % 3 === 2) Sound.meow();
      this.scoreOne(d.x, d.y - 16, 100 + this.count * 10);
      if (this.state === 'play') this.moveDot(0.14);
    }
  }

  paint(c) {
    c.fillStyle = vgrad(c, 0, 480, ['#1b1a3c', '#2d2254']); c.fillRect(0, 0, W, 480);
    c.fillStyle = 'rgba(255,255,255,.025)';
    for (let x = 0; x < W; x += 48) c.fillRect(x, 0, 1.5, 480);

    // picture window onto the city
    const wx = 345, wy = 48, ww = 290, wh = 200;
    c.save();
    c.beginPath(); c.roundRect(wx, wy, ww, wh, 10); c.clip();
    c.fillStyle = vgrad(c, wy, wy + wh, ['#090a26', '#2a1558', '#8a3a7c']); c.fillRect(wx, wy, ww, wh);
    const r = seeded(9);
    for (let i = 0; i < 40; i++) { c.globalAlpha = 0.3 + r() * 0.7; disc(c, wx + r() * ww, wy + r() * 110, 0.5 + r() * 0.8, '#fff'); }
    c.globalAlpha = 1;
    glow(c, wx + 226, wy + 52, 70, '255,236,190', 0.4); disc(c, wx + 226, wy + 52, 20, '#fff3cc');
    c.translate(wx, 0);
    drawSkyline(c, ww, wy + wh, seeded(5), { minW: 24, maxW: 52, minH: 30, maxH: 105, color: '#1a1240', win: ['rgba(255,214,120,.8)', 'rgba(140,220,255,.7)'], lit: 0.22, wx: 8, wy: 11, ws: 3, wh: 5 });
    c.restore();
    c.strokeStyle = '#4a4180'; c.lineWidth = 8;
    c.beginPath(); c.roundRect(wx, wy, ww, wh, 10); c.stroke();
    c.lineWidth = 4;
    c.beginPath(); c.moveTo(wx + ww / 2, wy); c.lineTo(wx + ww / 2, wy + wh); c.moveTo(wx, wy + wh * 0.45); c.lineTo(wx + ww, wy + wh * 0.45); c.stroke();
    rrect(c, wx - 12, wy + wh + 2, ww + 24, 9, 3, '#5a4f96');

    // floor, skirting, moonlight, rug
    c.fillStyle = vgrad(c, 480, H, ['#4d3556', '#281a31']); c.fillRect(0, 480, W, 60);
    c.fillStyle = 'rgba(0,0,0,.18)';
    for (let x = 30; x < W; x += 96) c.fillRect(x, 482, 1.5, 58);
    c.fillStyle = '#3a2f66'; c.fillRect(0, 470, W, 10);
    c.fillStyle = 'rgba(255,255,255,.09)'; c.fillRect(0, 470, W, 1.5); c.fillRect(0, 480, W, 1.5);
    const sh = c.createLinearGradient(0, 250, 0, 540);
    sh.addColorStop(0, 'rgba(190,200,255,.11)'); sh.addColorStop(1, 'rgba(190,200,255,0)');
    c.fillStyle = sh;
    c.beginPath(); c.moveTo(wx, wy + wh); c.lineTo(wx + ww, wy + wh); c.lineTo(wx + ww - 110, 540); c.lineTo(wx - 190, 540); c.fill();
    c.fillStyle = 'rgba(214,95,67,.5)'; c.beginPath(); c.ellipse(500, 508, 210, 15, 0, 0, TAU); c.fill();
    c.strokeStyle = 'rgba(255,220,180,.25)'; c.lineWidth = 2; c.beginPath(); c.ellipse(500, 508, 180, 10, 0, 0, TAU); c.stroke();

    // sofa
    rrect(c, 96, 364, 228, 100, 16, vgrad(c, 364, 464, ['#ef7f5f', '#b94a34']));
    c.fillStyle = 'rgba(255,255,255,.16)'; c.fillRect(112, 364, 196, 2);
    rrect(c, 104, 420, 212, 46, 10, vgrad(c, 420, 466, ['#f6957a', '#cf5e45']));
    c.fillStyle = 'rgba(120,40,30,.35)'; c.fillRect(209, 423, 2, 40);
    rrect(c, 80, 404, 30, 70, 12, '#d9644a'); rrect(c, 310, 404, 30, 70, 12, '#d9644a');
    c.fillStyle = '#21162b'; c.fillRect(98, 470, 8, 10); c.fillRect(314, 470, 8, 10);
    c.save(); c.translate(292, 404); c.rotate(0.22); rrect(c, -14, -14, 28, 28, 7, '#22b8b0'); c.restore();

    // wall shelf
    rrect(c, 146, 252, 158, 8, 3, '#a47a5c');
    c.fillStyle = '#6d4c3d'; c.fillRect(166, 260, 5, 14); c.fillRect(280, 260, 5, 14);
    potPlant(c, 166, 252, 0.9);
    bookRow(c, 262, 252, seeded(4), 4);

    // cat tree
    c.fillStyle = '#cbb07c'; c.fillRect(486, 200, 16, 272);
    c.strokeStyle = 'rgba(120,90,50,.4)'; c.lineWidth = 1.5;
    c.beginPath();
    for (let y = 206; y < 470; y += 7) { c.moveTo(486, y + 3); c.lineTo(502, y); }
    c.stroke();
    rrect(c, 440, 468, 110, 12, 5, '#5d51a6');
    for (const [x, y, w] of [[420, 384, 110], [470, 290, 110], [425, 196, 100]]) {
      rrect(c, x - 2, y, w + 4, 13, 6, vgrad(c, y, y + 13, ['#8f83e6', '#5d51a6']));
    }
    c.strokeStyle = 'rgba(255,255,255,.6)'; c.lineWidth = 1;
    c.beginPath(); c.moveTo(566, 303); c.lineTo(566, 334); c.stroke();
    disc(c, 566, 340, 6.5, '#ff5d8f');

    // tall shelving
    c.fillStyle = '#5b4135'; c.fillRect(693, 124, 7, 356); c.fillRect(890, 124, 7, 356);
    for (const y of [400, 310, 220, 130]) rrect(c, 696, y, 198, 9, 2, vgrad(c, y, y + 9, ['#b88a67', '#8a6248']));
    const br = seeded(8);
    bookRow(c, 846, 400, br, 5); bookRow(c, 704, 310, br, 4); bookRow(c, 852, 220, br, 4);
    potPlant(c, 722, 220, 1, '#7ee081'); potPlant(c, 870, 130, 1.1); potPlant(c, 868, 310, 0.8, '#5dfc9a');

    // pendant lamp
    c.strokeStyle = '#0d0c22'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(660, 0); c.lineTo(660, 66); c.stroke();
    c.fillStyle = '#ffd166';
    c.beginPath(); c.moveTo(648, 66); c.lineTo(672, 66); c.lineTo(686, 94); c.lineTo(634, 94); c.closePath(); c.fill();
    c.fillStyle = '#fff6d0'; c.beginPath(); c.ellipse(660, 94, 26, 4, 0, 0, TAU); c.fill();
  }

  draw(ctx) {
    const t = this.t, v = this.vac, d = this.dot;
    blit(ctx, this.bg);
    glow(ctx, 660, 104, 190, '255,214,140', 0.2 + 0.015 * Math.sin(t * 3));

    // vacuum
    ctx.fillStyle = 'rgba(0,0,10,.3)'; ctx.beginPath(); ctx.ellipse(v.x + v.w / 2, 481, 38, 3.2, 0, 0, TAU); ctx.fill();
    rrect(ctx, v.x + v.w / 2 - 10, v.y - 4, 20, 8, 3, '#3a3d5c');
    rrect(ctx, v.x, v.y, v.w, v.h, 8, vgrad(ctx, v.y, v.y + v.h, ['#eef0fa', '#969bb8']));
    ctx.fillStyle = '#2b2d42'; ctx.fillRect(v.x + 3, v.y + 11, v.w - 6, 4);
    const led = Math.sin(t * 8) > 0, lx = v.x + (v.dir > 0 ? v.w - 11 : 11);
    disc(ctx, lx, v.y + 6, 2.3, led ? '#5dfc9a' : '#2c7a4d');
    if (led) glow(ctx, lx, v.y + 6, 12, '93,252,154', 0.7);

    // laser
    ctx.strokeStyle = 'rgba(255,60,90,.12)'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(W + 10, -10); ctx.lineTo(d.x, d.y); ctx.stroke();
    for (let i = 0; i < d.trail.length; i += 2) glow(ctx, d.trail[i], d.trail[i + 1], 9, '255,50,80', (i / d.trail.length) * 0.35);
    glow(ctx, d.x, d.y, 30, '255,50,80', 0.95);
    disc(ctx, d.x, d.y, 3.4, '#fff');
    ctx.strokeStyle = `rgba(255,120,140,${0.5 + 0.4 * Math.sin(t * 10)})`; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(d.x, d.y, 9 + Math.sin(t * 10) * 2, 0, TAU); ctx.stroke();

    this.finish(ctx);
  }
}

/* ============================================================ PAW SONATA */
class PianoRoom extends Room {
  constructor(g) {
    super(g, 'piano', 'Watch the melody, then play it back with ↓', 75, 3);
    this.kx = 64; this.kw = 104; this.ky = 430;
    this.solids.push({ x: -60, y: this.ky, w: W + 120, h: 200 });
    this.keys = NOTE_RGB.map((rgb) => ({ glow: 0, rgb }));
    this.round = 0; this.phase = 'wait'; this.pt = 0; this.idx = 0; this.shown = -1;
    this.freeze = true;
    this.newSeq();
    this.bg = makeLayer(W, H, (c) => this.paint(c));
    g.cat.reset(462, this.ky - g.cat.h);
  }

  newSeq() {
    const n = Math.min(8, 3 + this.round + Math.floor((this.g.level - 1) / 2));
    this.seq = [];
    for (let i = 0, last = -1; i < n; i++) {
      let k;
      do { k = (Math.random() * 8) | 0; } while (k === last);
      this.seq.push(k); last = k;
    }
  }

  objective() {
    const p = { wait: 'Get ready', listen: 'Listen…', input: 'Your turn', cheer: 'Bravo!', oops: 'Once more' }[this.phase];
    return `Round ${Math.min(this.round + 1, this.goal)} / ${this.goal}  ·  ${p}`;
  }

  keyX(k) { return this.kx + (k + 0.5) * this.kw; }

  strike(k) {
    this.keys[k].glow = 1;
    Sound.note(k);
    this.g.fx.emit(this.keyX(k), this.ky - 14, 3, { a0: -2.2, a1: -0.9, s0: 60, s1: 130, l0: 0.7, l1: 1.1, z0: 3, z1: 4, color: `rgb(${NOTE_RGB[k]})`, shape: 'note', g: -30, spread: 16 });
  }

  play(k) {
    const g = this.g, c = g.cat;
    this.strike(k);
    if (k === this.seq[this.idx]) {
      this.idx++;
      g.addScore(25, c.cx, c.y - 22);
      if (this.idx >= this.seq.length) {
        this.round++; this.count = this.round;
        g.addScore(150 * this.round, W / 2, 160);
        if (this.round >= this.goal) this.win();
        else { this.phase = 'cheer'; this.pt = 0; Sound.collect(4); }
      }
    } else {
      Sound.buzz(); g.shake(6, 0.25);
      g.timer.t = Math.max(1, g.timer.t - 5);
      g.floater('−5s', c.cx, c.y - 24, '#ff5d8f');
      this.phase = 'oops'; this.pt = 0;
    }
  }

  update(dt) {
    const g = this.g, c = g.cat;
    this.tick(dt);
    for (const k of this.keys) k.glow = Math.max(0, k.glow - dt * 2.2);
    if (this.state !== 'play') return;
    this.pt += dt;
    if (this.phase === 'wait') {
      if (this.pt > 0.7) { this.phase = 'listen'; this.pt = 0; this.idx = 0; this.shown = -1; }
    } else if (this.phase === 'listen') {
      const step = Math.max(0.42, 0.62 - g.level * 0.03), i = Math.floor(this.pt / step);
      if (i !== this.shown && i < this.seq.length) { this.shown = i; this.strike(this.seq[i]); }
      if (this.pt > step * this.seq.length + 0.2) { this.phase = 'input'; this.pt = 0; this.idx = 0; }
    } else if (this.phase === 'input') {
      if (Input.pressed.down && c.onGround) {
        const k = Math.floor((c.cx - this.kx) / this.kw);
        if (k >= 0 && k < 8) this.play(k);
      }
    } else if (this.pt > 1) {
      if (this.phase === 'cheer') this.newSeq();
      this.phase = 'wait'; this.pt = 0;
    }
    this.freeze = this.phase !== 'input';
  }

  paint(c) {
    c.fillStyle = vgrad(c, 0, H, ['#120d2b', '#231446', '#2c1650']); c.fillRect(0, 0, W, H);
    const r = seeded(77), tints = ['190,140,255', '255,120,220', '110,231,255'];
    for (let i = 0; i < 46; i++) glow(c, 180 + r() * 600, 60 + r() * 270, 10 + r() * 36, tints[(r() * 3) | 0], 0.05 + r() * 0.08);

    // stage boards behind the keyboard
    c.fillStyle = vgrad(c, 384, 440, ['#3a2440', '#24152e']); c.fillRect(0, 384, W, 160);
    c.fillStyle = 'rgba(255,255,255,.07)'; c.fillRect(0, 384, W, 1.5);

    // curtains
    for (const side of [0, 1]) {
      c.save();
      if (side) { c.translate(W, 0); c.scale(-1, 1); }
      c.beginPath(); c.moveTo(0, 0); c.lineTo(205, 0); c.quadraticCurveTo(175, 235, 72, 330); c.lineTo(44, 540); c.lineTo(0, 540); c.closePath();
      c.save(); c.clip();
      for (let x = 0; x < 210; x += 28) {
        const gr = c.createLinearGradient(x, 0, x + 28, 0);
        gr.addColorStop(0, '#4c0f2e'); gr.addColorStop(0.5, '#b0285a'); gr.addColorStop(1, '#4c0f2e');
        c.fillStyle = gr; c.fillRect(x, 0, 28.5, 540);
      }
      c.fillStyle = vgrad(c, 200, 540, ['rgba(10,5,25,0)', 'rgba(10,5,25,.55)']); c.fillRect(0, 200, 210, 340);
      c.restore();
      rrect(c, 50, 322, 36, 12, 6, '#ffd166');
      c.restore();
    }
    for (let x = -20; x < W; x += 80) {
      c.fillStyle = vgrad(c, 0, 52, ['#7a1a44', '#b0285a']);
      c.beginPath(); c.moveTo(x, 0); c.lineTo(x, 24); c.quadraticCurveTo(x + 40, 62, x + 80, 24); c.lineTo(x + 80, 0); c.fill();
    }
    c.fillStyle = '#ffd166'; c.fillRect(0, 0, W, 4);

    // piano case
    rrect(c, 38, 370, 884, 20, 6, '#191433');
    c.fillStyle = '#ffd166'; c.fillRect(60, 386, 840, 1.5);
    c.fillStyle = '#191433'; c.fillRect(38, 380, 26, 170); c.fillRect(896, 380, 26, 170); c.fillRect(38, 524, 884, 20);
    c.fillStyle = '#0c0a1c'; c.fillRect(64, 388, 832, 44);
  }

  draw(ctx) {
    const g = this.g, c = g.cat, ky = this.ky, kw = this.kw;
    blit(ctx, this.bg);

    // follow spot
    const gr = ctx.createLinearGradient(0, 0, 0, ky);
    gr.addColorStop(0, 'rgba(255,240,200,.2)'); gr.addColorStop(1, 'rgba(255,240,200,.03)');
    ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = gr;
    ctx.beginPath(); ctx.moveTo(468, -10); ctx.lineTo(492, -10); ctx.lineTo(c.cx + 95, ky); ctx.lineTo(c.cx - 95, ky); ctx.fill();
    ctx.globalCompositeOperation = 'source-over';

    for (const i of [0, 1, 3, 4, 5]) rrect(ctx, this.kx + (i + 1) * kw - 30, ky - 42, 60, 42, 5, vgrad(ctx, ky - 42, ky, ['#5a5488', '#1c1836']));
    const under = this.phase === 'input' && c.onGround ? Math.floor((c.cx - this.kx) / kw) : -1;
    for (let i = 0; i < 8; i++) {
      const k = this.keys[i], x = this.kx + i * kw, dip = k.glow > 0.55 ? 5 : 0;
      rrect(ctx, x + 2, ky + dip, kw - 4, 96 - dip, 7, vgrad(ctx, ky, ky + 96, ['#fffdf5', '#d6d0e8']));
      ctx.fillRect(x + 2, ky + dip, kw - 4, 8);
      if (k.glow > 0) {
        ctx.globalAlpha = k.glow * 0.85;
        rrect(ctx, x + 2, ky + dip, kw - 4, 96 - dip, 7, `rgb(${k.rgb})`);
        ctx.globalAlpha = 1;
        glow(ctx, x + kw / 2, ky + 6, 120, k.rgb, 0.5 * k.glow);
      }
      if (i === under) { ctx.fillStyle = `rgb(${k.rgb})`; ctx.fillRect(x + 2, ky, kw - 4, 5); }
      rrect(ctx, x + kw / 2 - 14, ky + 58 + dip, 28, 21, 6, `rgb(${k.rgb})`);
      label(ctx, NOTE_NAMES[i], x + kw / 2, ky + 69 + dip, 12, '#1b1530', 'center', 800);
    }

    // the melody so far
    const n = this.seq.length, x0 = W / 2 - ((n - 1) * 46) / 2, by = 118;
    const lit = this.phase === 'listen' ? this.shown + 1 : this.phase === 'input' || this.phase === 'cheer' || this.state === 'won' ? this.idx : 0;
    for (let i = 0; i < n; i++) {
      const x = x0 + i * 46, rgb = NOTE_RGB[this.seq[i]];
      const cur = this.phase === 'listen' ? i === this.shown : this.phase === 'input' && i === this.idx;
      disc(ctx, x, by, 17, 'rgba(12,10,34,.82)');
      if (i < lit) {
        glow(ctx, x, by, 40, rgb, 0.5);
        disc(ctx, x, by, 13, `rgb(${rgb})`);
        label(ctx, NOTE_NAMES[this.seq[i]], x, by + 0.5, 12, '#1b1530', 'center', 800);
      }
      ctx.strokeStyle = cur ? '#fff' : 'rgba(255,255,255,.28)'; ctx.lineWidth = cur ? 2.5 : 1.5;
      ctx.beginPath(); ctx.arc(x, by, 17, 0, TAU); ctx.stroke();
    }
    if (this.state === 'play') {
      const cap = { listen: 'LISTEN', input: 'YOUR TURN  ·  PRESS ↓ ON A KEY', cheer: 'BRAVO!', oops: 'NOT QUITE — LISTEN AGAIN' }[this.phase];
      if (cap) { spaced(ctx, 3); label(ctx, cap, W / 2, 162, 12, this.phase === 'oops' ? '#ff8fab' : '#e6dcff', 'center', 800); spaced(ctx, 0); }
    }
    this.finish(ctx);
  }
}

/* =========================================================== MOTH GARDEN */
class GardenRoom extends Room {
  constructor(g) {
    super(g, 'garden', 'Catch the moths — dodge the sprinklers', 50, Math.min(14, 7 + g.level));
    this.what = 'Moths';
    this.solids.push({ x: -60, y: 480, w: W + 120, h: 120 });
    this.benches = [[60, 410, 220], [680, 410, 220]];
    this.hangers = [[190, 300, 120], [420, 330, 120], [650, 290, 120], [400, 196, 160]];
    for (const [x, y, w] of [...this.benches, ...this.hangers]) this.oneways.push({ x, y, w, h: 10, oneway: true });
    this.period = Math.max(3.6, 5.8 - g.level * 0.4);
    this.sprinklers = [250, 480, 730].map((x, i) => ({ x, t: (i * this.period) / 3, on: false, warn: false }));
    this.moths = [];
    this.bg = makeLayer(W, H, (c) => this.paint(c));
    g.cat.reset(120, 480 - g.cat.h);
    for (let i = 0; i < 4; i++) this.spawnMoth();
  }

  spawnMoth() {
    const c = this.g.cat;
    let hx, hy, n = 0;
    do { hx = rand(90, 870); hy = rand(150, 425); } while (++n < 30 && Math.hypot(hx - c.cx, hy - c.cy) < 170);
    this.moths.push({
      hx, hy, x: hx, y: hy, age: 0,
      a: rand(0.9, 1.7), b: rand(1.2, 2.2), pa: rand(TAU), pb: rand(TAU), rx: rand(30, 70), ry: rand(16, 38),
      rgb: pick(['160,255,200', '255,240,150', '150,220,255', '255,170,230']),
    });
  }

  update(dt) {
    const g = this.g, c = g.cat;
    this.tick(dt);
    for (const m of this.moths) {
      m.age += dt;
      m.x = m.hx + Math.sin(this.t * m.a + m.pa) * m.rx;
      m.y = m.hy + Math.sin(this.t * m.b + m.pb) * m.ry;
    }
    if (this.state !== 'play') { for (const s of this.sprinklers) s.on = s.warn = false; return; }

    for (const s of this.sprinklers) {
      s.t += dt;
      const ph = s.t % this.period, on = ph > this.period - 1.4;
      s.warn = !on && ph > this.period - 2.3;
      if (on && !s.on) Sound.splash();
      s.on = on;
      if (!on) continue;
      if (Math.random() < dt * 90) g.fx.emit(s.x + rand(-30, 30), 478, 1, { a0: -2.6, a1: -0.5, s0: 40, s1: 140, l0: 0.2, l1: 0.45, z0: 1.5, z1: 2.5, color: 'rgba(190,230,255,.85)', g: 600, shape: 'drop' });
      if (c.x + c.w > s.x - 30 && c.x < s.x + 30 && g.hurtCat(c.cx < s.x ? -1 : 1)) {
        Sound.splash();
        g.fx.emit(c.cx, c.cy, 22, { s0: 60, s1: 260, l0: 0.3, l1: 0.6, z0: 1.5, z1: 3, color: 'rgba(190,230,255,.9)', g: 700, shape: 'drop' });
      }
    }
    for (let i = this.moths.length - 1; i >= 0; i--) {
      const m = this.moths[i];
      if (m.age > 0.4 && c.touches(m.x, m.y, 7)) {
        this.moths.splice(i, 1);
        g.fx.emit(m.x, m.y, 14, { s0: 30, s1: 150, l0: 0.3, l1: 0.7, z0: 1.5, z1: 3, color: `rgb(${m.rgb})`, glow: true });
        Sound.collect(this.count);
        this.scoreOne(m.x, m.y - 14);
        if (this.state === 'play' && this.count + this.moths.length < this.goal) this.spawnMoth();
      }
    }
  }

  paint(c) {
    c.fillStyle = vgrad(c, 0, 480, ['#06142a', '#0d2a3f', '#1b4a4f']); c.fillRect(0, 0, W, 480);
    const r = seeded(31);
    for (let i = 0; i < 70; i++) { c.globalAlpha = 0.2 + r() * 0.6; disc(c, r() * W, 30 + r() * 220, 0.5 + r() * 0.9, '#fff'); }
    c.globalAlpha = 1;
    glow(c, 160, 112, 130, '220,255,240', 0.35); disc(c, 160, 112, 30, 'rgba(238,255,246,.92)');
    c.fillStyle = '#0b2530';
    for (let x = -20; x < W + 40; x += 60) { c.beginPath(); c.ellipse(x + r() * 30, 480 - r() * 30, 50 + r() * 30, 70 + r() * 60, 0, 0, TAU); c.fill(); }

    // glasshouse frame
    c.strokeStyle = 'rgba(190,255,230,.17)'; c.lineWidth = 3;
    c.beginPath();
    for (let x = 0; x <= W; x += 120) { c.moveTo(x, 38); c.lineTo(x, 480); }
    c.moveTo(0, 150); c.lineTo(W, 150); c.moveTo(0, 300); c.lineTo(W, 300);
    c.stroke();
    c.fillStyle = 'rgba(255,255,255,.022)';
    for (let x = -200; x < W; x += 240) { c.beginPath(); c.moveTo(x, 480); c.lineTo(x + 260, 38); c.lineTo(x + 330, 38); c.lineTo(x + 70, 480); c.fill(); }
    c.fillStyle = '#081621'; c.fillRect(0, 0, W, 30);
    c.fillStyle = '#31566a'; c.fillRect(0, 30, W, 9);
    c.fillStyle = 'rgba(255,255,255,.2)'; c.fillRect(0, 30, W, 1.5);
    for (const x of [250, 480, 730]) { rrect(c, x - 5, 39, 10, 10, 2, '#4d7f96'); rrect(c, x - 10, 48, 20, 6, 3, '#8cc4dc'); }

    // floor
    c.fillStyle = vgrad(c, 480, H, ['#2d4a48', '#132524']); c.fillRect(0, 480, W, 60);
    c.fillStyle = 'rgba(0,0,0,.22)';
    for (let x = 0; x < W; x += 80) c.fillRect(x, 482, 1.5, 58);
    c.fillRect(0, 509, W, 1.5);
    c.fillStyle = 'rgba(255,255,255,.1)'; c.fillRect(0, 480, W, 1.5);

    // jungle corners
    const greens = ['#0f4638', '#15604a', '#0c382f', '#1a7357'];
    [-1.35, -1.0, -0.62, -0.25].forEach((a, i) => bigLeaf(c, -10, 486, 150 + i * 26, a, greens[i]));
    [-1.8, -2.15, -2.52, -2.9].forEach((a, i) => bigLeaf(c, W + 10, 486, 150 + i * 26, a, greens[i]));
    [-1.2, -0.75].forEach((a, i) => bigLeaf(c, 520, 486, 80 + i * 18, a, greens[i + 1]));
    [-1.95, -2.4].forEach((a, i) => bigLeaf(c, 520, 486, 80 + i * 18, a, greens[i]));

    // potting benches
    for (const [x, y, w] of this.benches) {
      c.fillStyle = '#5c4030'; c.fillRect(x + 10, y + 8, 7, 72); c.fillRect(x + w - 17, y + 8, 7, 72); c.fillRect(x + 10, y + 46, w - 20, 5);
      rrect(c, x - 4, y, w + 8, 10, 3, vgrad(c, y, y + 10, ['#c2966d', '#7d5a41']));
      potPlant(c, x + 24, y, 1.15, '#3ecf8e'); potPlant(c, x + w - 26, y, 0.95, '#7ee081');
    }
    // hanging planters
    for (const [x, y, w] of this.hangers) {
      c.strokeStyle = 'rgba(220,240,230,.38)'; c.lineWidth = 1.5;
      c.beginPath(); c.moveTo(x + 8, y + 2); c.lineTo(x + 8, 39); c.moveTo(x + w - 8, y + 2); c.lineTo(x + w - 8, 39); c.stroke();
      c.strokeStyle = '#3ecf8e'; c.lineWidth = 2.5; c.lineCap = 'round';
      for (let k = 0; k < 5; k++) {
        const vx = x + 12 + (k * (w - 24)) / 4, len = 20 + r() * 36;
        c.beginPath(); c.moveTo(vx, y + 16); c.quadraticCurveTo(vx + 7, y + 16 + len * 0.5, vx - 3, y + 16 + len); c.stroke();
        disc(c, vx - 3, y + 17 + len, 3.2, '#5dfc9a'); disc(c, vx + 3, y + 16 + len * 0.5, 2.6, '#5dfc9a');
      }
      rrect(c, x - 2, y, w + 4, 20, 6, vgrad(c, y, y + 20, ['#e08a62', '#9c4f36']));
      c.fillStyle = 'rgba(255,255,255,.22)'; c.fillRect(x + 2, y, w - 4, 1.5);
      leafFan(c, x + 4, y + 2, 0.7, '#3ecf8e', [-2.6, -2.1, -1.7]); leafFan(c, x + w - 4, y + 2, 0.7, '#3ecf8e', [-1.45, -1.05, -0.55]);
    }
  }

  draw(ctx) {
    const t = this.t;
    blit(ctx, this.bg);
    for (const s of this.sprinklers) {
      if (s.warn) {
        ctx.fillStyle = `rgba(150,220,255,${0.05 + 0.04 * Math.sin(t * 18)})`; ctx.fillRect(s.x - 30, 54, 60, 426);
        glow(ctx, s.x, 54, 26, '150,220,255', 0.55);
        disc(ctx, s.x, 58 + ((t * 3) % 1) * 30, 2.6, '#bfe8ff');
      }
      if (s.on) {
        const gr = ctx.createLinearGradient(s.x - 34, 0, s.x + 34, 0);
        gr.addColorStop(0, 'rgba(150,215,255,0)'); gr.addColorStop(0.5, 'rgba(175,228,255,.44)'); gr.addColorStop(1, 'rgba(150,215,255,0)');
        ctx.fillStyle = gr;
        ctx.beginPath(); ctx.moveTo(s.x - 6, 54); ctx.lineTo(s.x + 6, 54); ctx.lineTo(s.x + 34, 480); ctx.lineTo(s.x - 34, 480); ctx.fill();
        ctx.strokeStyle = 'rgba(232,246,255,.6)'; ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let i = 0; i < 9; i++) {
          const k = (t * 2.4 + i * 0.37) % 1, sx = s.x + (i - 4) * 7 * (0.2 + k), y = 54 + k * 400;
          ctx.moveTo(sx, y); ctx.lineTo(sx + (i - 4) * 0.5, y + 26);
        }
        ctx.stroke();
      }
    }
    for (const m of this.moths) {
      const a = Math.min(1, m.age * 2.5), fl = Math.abs(Math.sin(t * 28 + m.pa));
      glow(ctx, m.x, m.y, 24, m.rgb, 0.6 * a);
      ctx.fillStyle = `rgba(${m.rgb},${0.9 * a})`;
      for (const sg of [-1, 1]) { ctx.beginPath(); ctx.ellipse(m.x + sg * 5, m.y - 1, 5.5 * fl + 1.5, 4.5, sg * 0.5, 0, TAU); ctx.fill(); }
      disc(ctx, m.x, m.y, 1.8, '#fff');
    }
    this.finish(ctx);
  }
}

/* ============================================================ SUSHI DASH */
class SushiRoom extends Room {
  constructor(g) {
    super(g, 'sushi', 'Snatch the sushi — skip the wasabi!', 50, Math.min(14, 7 + g.level));
    this.what = 'Sushi';
    const sp = 1 + (g.level - 1) * 0.14;
    this.solids.push({ x: -60, y: 490, w: W + 120, h: 120 });
    this.belts = [
      { x: 70, y: 410, w: 820, h: 14, oneway: true, belt: 70 * sp },
      { x: 150, y: 305, w: 660, h: 14, oneway: true, belt: -92 * sp },
      { x: 230, y: 200, w: 500, h: 14, oneway: true, belt: 118 * sp },
    ];
    this.oneways.push(...this.belts);
    this.wasabiP = Math.min(0.5, 0.24 + g.level * 0.05);
    this.plates = [];
    for (const b of this.belts) {
      b.gap = 120;
      for (let x = b.x + 150; x < b.x + b.w - 150; x += rand(150, 210)) this.addPlate(b, x);
    }
    this.bg = makeLayer(W, H, (c) => this.paint(c));
    g.cat.reset(16, 490 - g.cat.h);
  }

  addPlate(b, x) {
    const r = Math.random();
    const type = r < this.wasabiP ? 'wasabi' : r < this.wasabiP + 0.07 ? 'gold' : Math.random() < 0.5 ? 'nigiri' : 'maki';
    this.plates.push({ b, type, x: x ?? (b.belt > 0 ? b.x + 14 : b.x + b.w - 14), age: x === undefined ? 0 : 1 });
  }

  update(dt) {
    const g = this.g, c = g.cat;
    this.tick(dt);
    for (const b of this.belts) {
      b.gap -= Math.abs(b.belt) * dt;
      if (b.gap <= 0) { this.addPlate(b); b.gap = rand(150, 215); }
    }
    for (let i = this.plates.length - 1; i >= 0; i--) {
      const p = this.plates[i], b = p.b;
      p.x += b.belt * dt; p.age += dt;
      if (p.x < b.x + 8 || p.x > b.x + b.w - 8) { this.plates.splice(i, 1); continue; }
      if (this.state !== 'play' || p.age < 0.3) continue;
      if (c.x < p.x + 13 && c.x + c.w > p.x - 13 && c.y < b.y - 2 && c.feet > b.y - (p.type === 'wasabi' ? 13 : 20)) {
        this.plates.splice(i, 1);
        if (p.type === 'wasabi') {
          Sound.spicy();
          g.fx.emit(p.x, b.y - 12, 18, { s0: 60, s1: 220, l0: 0.3, l1: 0.6, z0: 2, z1: 4, color: ['#6fdc5a', '#c8ff9a'], g: 300 });
          if (g.hurtCat(c.cx < p.x ? -1 : 1)) g.floater('SPICY!', p.x, b.y - 34, '#8dff6a');
        } else {
          const gold = p.type === 'gold';
          Sound.collect(this.count);
          g.fx.emit(p.x, b.y - 12, gold ? 24 : 10, { s0: 40, s1: 180, l0: 0.3, l1: 0.6, z0: 1.5, z1: 3.5, color: gold ? ['#ffd166', '#fff'] : ['#ff9e6d', '#fff'], glow: true, shape: gold ? 'star' : 'dot' });
          this.scoreOne(p.x, b.y - 34, gold ? 300 : 100);
        }
      }
    }
  }

  paint(c) {
    c.fillStyle = vgrad(c, 0, 490, ['#2a1424', '#3b1c2c', '#472232']); c.fillRect(0, 0, W, 490);
    for (let x = 0; x < W; x += 32) {
      c.fillStyle = 'rgba(0,0,0,.17)'; c.fillRect(x, 0, 2, 490);
      c.fillStyle = 'rgba(255,200,150,.028)'; c.fillRect(x + 2, 0, 12, 490);
    }
    // moon window with lattice
    const mg = c.createRadialGradient(480, 262, 20, 480, 262, 150);
    mg.addColorStop(0, 'rgba(255,220,160,.36)'); mg.addColorStop(1, 'rgba(255,150,110,.12)');
    disc(c, 480, 262, 150, mg);
    c.save(); c.beginPath(); c.arc(480, 262, 150, 0, TAU); c.clip();
    c.strokeStyle = 'rgba(40,16,24,.75)'; c.lineWidth = 3;
    c.beginPath();
    for (let k = 330; k <= 630; k += 50) { c.moveTo(k, 100); c.lineTo(k, 420); }
    for (let k = 112; k <= 412; k += 50) { c.moveTo(320, k); c.lineTo(640, k); }
    c.stroke(); c.restore();
    c.strokeStyle = '#1c0d16'; c.lineWidth = 9; c.beginPath(); c.arc(480, 262, 150, 0, TAU); c.stroke();

    // noren curtain
    for (let i = 0; i < 8; i++) {
      const x = i * 120;
      rrect(c, x + 3, -8, 114, 66, 6, vgrad(c, 0, 58, ['#1f2a63', '#2c3a86']));
      disc(c, x + 60, 30, 13, 'rgba(255,255,255,.88)');
      drawIcon(c, 'sushi', x + 60, 30, 15, '#2c3a86');
    }
    c.fillStyle = '#12091a'; c.fillRect(0, 0, W, 6);

    // lanterns
    for (const x of [112, 848]) {
      c.strokeStyle = '#12091a'; c.lineWidth = 2; c.beginPath(); c.moveTo(x, 58); c.lineTo(x, 96); c.stroke();
      const lg = c.createLinearGradient(x - 22, 0, x + 22, 0);
      lg.addColorStop(0, '#b3202f'); lg.addColorStop(0.5, '#ff5a4d'); lg.addColorStop(1, '#a01c2a');
      c.fillStyle = lg; c.beginPath(); c.ellipse(x, 124, 22, 28, 0, 0, TAU); c.fill();
      c.strokeStyle = 'rgba(90,10,20,.5)'; c.lineWidth = 1.2;
      for (const dy of [-16, -8, 0, 8, 16]) { const hw = 22 * Math.sqrt(1 - (dy * dy) / 784); c.beginPath(); c.moveTo(x - hw, 124 + dy); c.lineTo(x + hw, 124 + dy); c.stroke(); }
      c.fillStyle = '#1c0d16'; rrect(c, x - 9, 92, 18, 6, 2); rrect(c, x - 9, 150, 18, 6, 2);
      c.fillStyle = '#ffd166'; c.fillRect(x - 1, 156, 2, 14);
    }

    // conveyor frames
    c.fillStyle = '#1a1b33';
    for (const b of this.belts) { c.fillRect(b.x + 4, b.y + 12, 7, 490 - b.y - 12); c.fillRect(b.x + b.w - 11, b.y + 12, 7, 490 - b.y - 12); }

    // floor
    c.fillStyle = vgrad(c, 490, H, ['#2b1a2c', '#150b18']); c.fillRect(0, 490, W, 50);
    c.fillStyle = 'rgba(255,255,255,.035)';
    for (let x = 0; x < W; x += 64) c.fillRect(x, 492, 32, 48);
    c.fillStyle = 'rgba(255,255,255,.1)'; c.fillRect(0, 490, W, 1.5);
  }

  drawPlate(ctx, p) {
    const x = p.x, y = p.b.y, t = this.t;
    const a = Math.min(1, p.age * 4);
    ctx.globalAlpha = a;
    ctx.fillStyle = p.type === 'wasabi' ? '#ff5a6e' : p.type === 'gold' ? '#ffd166' : '#7bdff2';
    ctx.beginPath(); ctx.ellipse(x, y - 2, 17, 4.5, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#f7f7ff';
    ctx.beginPath(); ctx.ellipse(x, y - 3, 14, 3.2, 0, 0, TAU); ctx.fill();
    if (p.type === 'nigiri') {
      rrect(ctx, x - 11, y - 12, 22, 9, 4, '#fffaf0');
      rrect(ctx, x - 12.5, y - 17, 25, 8, 4, '#ff7b54');
      ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (const dx of [-6, 0, 6]) { ctx.moveTo(x + dx - 2, y - 16); ctx.lineTo(x + dx + 2, y - 10.5); }
      ctx.stroke();
    } else if (p.type === 'maki') {
      disc(ctx, x, y - 13, 9.5, '#16382b'); disc(ctx, x, y - 13, 7, '#fffaf0');
      disc(ctx, x - 1.5, y - 13.5, 3, '#ff7b54'); disc(ctx, x + 2.4, y - 11.4, 2, '#7ee081');
    } else if (p.type === 'gold') {
      glow(ctx, x, y - 14, 28, '255,209,102', 0.6 + 0.2 * Math.sin(t * 6));
      drawIcon(ctx, 'sushi', x, y - 14, 24, '#ffd166');
      disc(ctx, x - 5, y - 15, 1.3, '#7a4b00');
    } else {
      ctx.fillStyle = '#6fdc5a';
      ctx.beginPath(); ctx.moveTo(x - 10, y - 4); ctx.quadraticCurveTo(x - 9, y - 16, x - 1, y - 19); ctx.quadraticCurveTo(x + 9, y - 15, x + 10, y - 4); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#3f9e36'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(x - 6, y - 8); ctx.quadraticCurveTo(x, y - 13, x + 6, y - 8); ctx.moveTo(x - 3, y - 13); ctx.quadraticCurveTo(x, y - 16, x + 3, y - 13); ctx.stroke();
      ctx.strokeStyle = `rgba(255,90,110,${0.55 + 0.3 * Math.sin(t * 7 + x)})`; ctx.lineWidth = 1.3;
      ctx.beginPath();
      for (const dx of [-5, 1, 7]) { const w = Math.sin(t * 6 + dx) * 2; ctx.moveTo(x + dx, y - 22); ctx.quadraticCurveTo(x + dx + 3 + w, y - 26, x + dx, y - 30); }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  draw(ctx) {
    const t = this.t;
    blit(ctx, this.bg);
    for (const x of [112, 848]) glow(ctx, x, 124, 96, '255,96,70', 0.3 + 0.04 * Math.sin(t * 5 + x));
    const flick = Math.sin(t * 19) > 0.95 ? 0.5 : 1;
    glow(ctx, 480, 108, 70, '255,120,160', 0.22 * flick);
    drawIcon(ctx, 'sushi', 480, 108, 50, `rgba(255,140,175,${0.95 * flick})`);

    for (const b of this.belts) {
      rrect(ctx, b.x - 10, b.y, b.w + 20, 16, 8, '#22233f');
      rrect(ctx, b.x - 8, b.y, b.w + 16, 5, 2.5, '#8b93b8');
      ctx.strokeStyle = 'rgba(20,20,45,.6)'; ctx.lineWidth = 2;
      const off = (((t * b.belt) % 26) + 26) % 26, sl = b.belt > 0 ? 4 : -4;
      ctx.beginPath();
      for (let x = b.x - 4 + off; x < b.x + b.w + 2; x += 26) { ctx.moveTo(x, b.y + 0.8); ctx.lineTo(x + sl, b.y + 4.4); }
      ctx.stroke();
      ctx.strokeStyle = '#8b93b8'; ctx.lineWidth = 1.5;
      for (const rx of [b.x - 1, b.x + b.w + 1]) {
        disc(ctx, rx, b.y + 9, 5.5, '#3d4066');
        const a = (t * b.belt) / 6;
        ctx.beginPath(); ctx.moveTo(rx - Math.cos(a) * 4.5, b.y + 9 - Math.sin(a) * 4.5); ctx.lineTo(rx + Math.cos(a) * 4.5, b.y + 9 + Math.sin(a) * 4.5); ctx.stroke();
      }
      // direction hint
      ctx.fillStyle = 'rgba(255,180,90,.55)';
      const dir = Math.sign(b.belt), ax = b.x + b.w / 2 + ((((t * b.belt * 0.6) % 120) + 120) % 120) - 60;
      ctx.beginPath(); ctx.moveTo(ax + dir * 5, b.y + 11); ctx.lineTo(ax - dir * 3, b.y + 7.5); ctx.lineTo(ax - dir * 3, b.y + 14.5); ctx.fill();
    }
    for (const p of this.plates) this.drawPlate(ctx, p);
    this.finish(ctx);
  }
}
