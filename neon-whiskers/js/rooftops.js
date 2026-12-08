'use strict';
/* Neon Whiskers — the rooftops: a scrolling hub that links every challenge */

const ROOMS = {
  laser: { label: 'LASER LOFT', rgb: '255,90,110' },
  piano: { label: 'PAW SONATA', rgb: '190,140,255' },
  garden: { label: 'MOTH GARDEN', rgb: '120,255,170' },
  sushi: { label: 'SUSHI DASH', rgb: '255,180,90' },
  dogs: { label: 'KIBBLE HEIST', rgb: '255,140,210' },
  fish: { label: 'NIGHT FISHING', rgb: '90,200,255' },
  tower: { label: 'MOON TOWER', rgb: '255,225,140' },
};
const ROOM_IDS = ['laser', 'piano', 'garden', 'sushi', 'dogs', 'fish'];

class Rooftops {
  constructor(g) {
    this.g = g; this.id = 'roof'; this.state = 'play';
    this.worldW = 4340; this.cam = { x: 0, y: 0 }; this.t = 0;
    this.crows = []; this.crowT = 6; this.prompt = null; this.got = 0;
    this.build();
    this.paint();
    this.spawn = { x: 90, y: this.buildings[0].top - g.cat.h };
    this.safe = { ...this.spawn };
  }

  build() {
    const rng = seeded(11);
    const defs = [[-40, 560, 420], [600, 440, 380], [1130, 380, 430], [1600, 480, 360], [2170, 400, 410],
      [2660, 420, 440], [3170, 440, 385], [3700, 700, 370]];
    const B = (this.buildings = defs.map(([x, w, top], i) => {
      const hue = 236 + ((i * 17) % 40);
      const b = { x, w, top, c1: `hsl(${hue},34%,24%)`, c2: `hsl(${hue},42%,9%)`, c3: `hsl(${hue},30%,38%)`, windows: [] };
      for (let wy = top + 30; wy < H + 10; wy += 42) {
        for (let wx = x + 22; wx < x + w - 34; wx += 36) {
          const lit = rng() < 0.36 ? ['#ffd98a', '#8be9ff', '#ff9ec4', '#ffd98a'][(rng() * 4) | 0] : null;
          b.windows.push({ x: wx, y: wy, lit, fl: rng() < 0.1 ? 1 + rng() * 9 : 0 });
        }
      }
      return b;
    }));
    this.solids = B.map((b) => ({ x: b.x, y: b.top, w: b.w, h: 400 }));
    this.oneways = []; this.props = []; this.vents = []; this.skylights = []; this.flies = [];

    const prop = (kind, b, x, w, h, extra) => {
      const p = { kind, x, y: B[b].top - h, w, h, oneway: true, ...extra };
      this.oneways.push(p); this.props.push(p);
    };
    const sky = (b, x, room) => this.skylights.push({ x, y: B[b].top, room, ...ROOMS[room] });
    const vent = (b, x) => this.vents.push({ x, y: B[b].top, t: rand(1.5) });
    const fly = (x, y) => this.flies.push({ x, y, ph: rand(TAU), got: false });

    prop('board', 0, 150, 190, 150, { text: 'help', rgb: '120,220,255' });
    prop('ac', 0, 372, 76, 38);
    sky(1, 690, 'laser');
    prop('ac', 1, 860, 76, 38);
    vent(2, 1185);
    sky(2, 1250, 'piano');
    prop('tank', 2, 1410, 84, 112);
    sky(3, 1680, 'garden');
    prop('ac', 3, 1812, 76, 38);
    prop('board', 3, 1910, 160, 138, { text: 'ad', rgb: '255,120,220' });
    sky(4, 2230, 'sushi');
    vent(4, 2392);
    prop('tank', 4, 2462, 84, 112);
    sky(5, 2735, 'dogs');
    prop('ac', 5, 2884, 76, 38);
    prop('tank', 5, 2976, 84, 112);
    vent(6, 3212);
    sky(6, 3275, 'fish');
    prop('board', 6, 3428, 160, 138, { text: 'ad', title: 'KOI KOI', sub: 'FRESH EVERY NIGHT', rgb: '90,200,255' });
    prop('ac', 7, 3770, 76, 38);

    this.tower = { x: 4110, y: B[7].top };
    this.antennas = [{ x: 492, y: 420, h: 92 }, { x: 1014, y: 380, h: 80 }, { x: 1626, y: 360, h: 96 }, { x: 2196, y: 410, h: 74 },
      { x: 2686, y: 440, h: 88 }, { x: 3586, y: 385, h: 82 }];

    for (const [x, y] of [[560, 318], [1085, 314], [1555, 296], [2125, 296], [2615, 322], [3125, 318], [3655, 292]]) { fly(x - 30, y + 16); fly(x, y); fly(x + 30, y + 16); }
    for (const [x, y] of [[200, 238], [245, 228], [290, 238], [898, 296], [1185, 280], [1185, 228], [1185, 176], [1452, 276],
      [1950, 190], [1990, 180], [2392, 262], [2392, 208], [2392, 154], [2504, 260], [2922, 356], [3018, 286],
      [3212, 235], [3212, 183], [3212, 131], [3468, 205], [3508, 195], [3548, 205], [3808, 286], [3940, 326]]) fly(x, y);
    this.tuna = { x: 2040, y: 190, got: false };
  }

  paint() {
    this.sky = makeLayer(W, H, (c) => {
      c.fillStyle = vgrad(c, 0, H, ['#070720', '#120e3a', '#2a1558', '#5a2372', '#9c3b7c', '#d0607a']);
      c.fillRect(0, 0, W, H);
      const r = seeded(3);
      for (let i = 0; i < 170; i++) {
        const y = r() * 330;
        c.globalAlpha = (0.25 + r() * 0.75) * (1 - y / 420);
        disc(c, r() * W, y, 0.4 + r() * 1.1, '#fff');
      }
      c.globalAlpha = 1;
      glow(c, 770, 105, 200, '255,236,190', 0.34);
      const m = c.createRadialGradient(758, 92, 4, 770, 105, 46);
      m.addColorStop(0, '#fffdf0'); m.addColorStop(1, '#ffe7ae');
      disc(c, 770, 105, 44, m);
      c.fillStyle = 'rgba(205,170,120,.32)';
      disc(c, 756, 96, 9); disc(c, 786, 119, 6); disc(c, 779, 87, 4); disc(c, 760, 124, 3.5);
    });
    const span = this.worldW - W;
    this.far = makeLayer(W + span * 0.12 + 20, H, (c, w) => {
      drawSkyline(c, w, 400, seeded(21), { minW: 34, maxW: 80, minH: 70, maxH: 230, color: '#3a2167', win: ['rgba(255,214,140,.55)', 'rgba(140,220,255,.45)'], lit: 0.16, wx: 8, wy: 11, ws: 3, wh: 5 });
      c.globalCompositeOperation = 'source-atop';
      c.fillStyle = vgrad(c, 150, 420, ['rgba(200,84,140,0)', 'rgba(200,84,140,.55)']);
      c.fillRect(0, 0, w, H);
    });
    this.mid = makeLayer(W + span * 0.3 + 20, H, (c, w) => {
      drawSkyline(c, w, 440, seeded(34), { minW: 50, maxW: 110, minH: 60, maxH: 200, color: '#231650', win: ['rgba(255,214,140,.7)', 'rgba(255,150,200,.55)', 'rgba(140,220,255,.6)'], lit: 0.2, wx: 11, wy: 14, ws: 5, wh: 7 });
      c.globalCompositeOperation = 'source-atop';
      c.fillStyle = vgrad(c, 230, 470, ['rgba(130,54,124,0)', 'rgba(130,54,124,.45)']);
      c.fillRect(0, 0, w, H);
    });
  }

  /** Called when the cat comes back out of a skylight. */
  resume() {
    this.crows.length = 0; this.crowT = 4;
    this.cam.x = clamp(this.g.cat.cx - W / 2, 0, this.worldW - W);
  }

  objective() {
    const n = this.g.badges(), all = ROOM_IDS.length;
    return n === all ? 'The Moon Tower is open  →' : `Find a skylight  ·  ${n} / ${all} badges`;
  }

  update(dt) {
    const g = this.g, c = g.cat, L = g.level, title = g.state === 'title';
    this.t += dt;

    for (const v of this.vents) {
      v.t = (v.t + dt) % 3.4;
      v.on = v.t > 2.5; v.warn = v.t > 1.8 && !v.on;
      if (v.on && Math.random() < dt * 70) g.fx.emit(v.x, v.y - 12, 1, { a0: -1.72, a1: -1.42, s0: 260, s1: 430, l0: 0.3, l1: 0.6, z0: 5, z1: 9, color: 'rgba(220,235,255,.55)', shape: 'puff', drag: 1.2 });
      else if (v.warn && Math.random() < dt * 16) g.fx.emit(v.x, v.y - 12, 1, { a0: -1.8, a1: -1.34, s0: 40, s1: 90, l0: 0.3, l1: 0.5, z0: 3, z1: 5, color: 'rgba(220,235,255,.4)', shape: 'puff' });
      if (v.on && !title && Math.abs(c.cx - v.x) < 26 && c.feet > v.y - 70 && c.feet <= v.y + 1 && c.vy > -500) {
        c.vy = -1010; c.onGround = false; c.ground = null; c.jumping = false; c.coyote = 0; c.squash = -0.35;
        Sound.boost();
        g.fx.emit(v.x, v.y - 10, 14, { a0: Math.PI, a1: TAU, s0: 60, s1: 200, l0: 0.3, l1: 0.6, z0: 4, z1: 8, color: 'rgba(220,235,255,.5)', shape: 'puff' });
      }
    }

    c.update(dt, { solids: this.solids, oneways: this.oneways, minX: 0, maxX: this.worldW }, g.fx, !title);
    if (title) return;

    if (c.onGround && c.ground && !c.ground.oneway) {
      const b = c.ground;
      this.safe = { x: clamp(c.x, b.x + 24, Math.min(b.x + b.w, this.worldW) - 24 - c.w), y: b.y - c.h };
    }
    if (c.y > H + 80) {
      if (g.loseLife()) { c.reset(this.safe.x, this.safe.y); c.inv = 1.6; this.crows.length = 0; this.crowT = 3; }
      return;
    }

    // collectibles
    for (const f of this.flies) {
      if (!f.got && c.touches(f.x, f.y + Math.sin(this.t * 2 + f.ph) * 5, 6)) {
        f.got = true;
        g.addScore(50, f.x, f.y - 10);
        Sound.collect(this.got++);
        g.fx.emit(f.x, f.y, 10, { s0: 30, s1: 130, l0: 0.3, l1: 0.6, z0: 1.5, z1: 3, color: '#eaff8f', glow: true });
        if (this.got === this.flies.length) { g.addScore(1000, c.cx, c.y - 30); g.toast('Firefly sweep!  +1000'); Sound.win(); }
      }
    }
    const tu = this.tuna;
    if (!tu.got && c.touches(tu.x, tu.y, 8)) {
      tu.got = true; Sound.life();
      if (g.lives < 9) { g.lives++; g.toast('Tuna!  Extra life'); } else g.addScore(500, tu.x, tu.y - 12);
      g.fx.emit(tu.x, tu.y, 16, { s0: 40, s1: 160, l0: 0.4, l1: 0.8, z0: 2, z1: 4, color: ['#ff8fab', '#fff'], glow: true, shape: 'star' });
    }

    // crows
    this.crowT -= dt;
    if (this.crowT <= 0 && this.crows.length < Math.min(4, L + 1)) {
      const dir = Math.random() < 0.5 ? 1 : -1;
      this.crows.push(new Flyer('crow', this.cam.x + (dir > 0 ? -50 : W + 50), rand(130, 250), dir, 165 + L * 22 + rand(40)));
      this.crowT = Math.max(2.2, 6 - L * 0.7) + rand(2.5);
      Sound.caw();
    }
    for (let i = this.crows.length - 1; i >= 0; i--) {
      const f = this.crows[i];
      f.update(dt, c);
      g.flyerVsCat(f);
      if (f.x < this.cam.x - 160 || f.x > this.cam.x + W + 160 || f.y < -80) this.crows.splice(i, 1);
    }
    if (g.state !== 'play') return;

    // doors
    this.prompt = null;
    if (c.onGround) {
      for (const s of this.skylights) {
        if (Math.abs(c.cx - (s.x + 50)) < 46 && Math.abs(c.feet - s.y) < 2) {
          const done = g.done[s.room];
          this.prompt = { text: done ? 'CLEARED' : '↓  ENTER', ok: !done };
          if (!done && Input.pressed.down) { g.enterRoom(s.room, s.x + 50, s.y); return; }
        }
      }
      const tw = this.tower;
      if (Math.abs(c.cx - tw.x) < 42 && Math.abs(c.feet - tw.y) < 2) {
        const open = g.badges() === ROOM_IDS.length;
        this.prompt = { text: open ? '↓  CLIMB' : `${g.badges()} / ${ROOM_IDS.length} BADGES`, ok: open };
        if (Input.pressed.down) {
          if (open) { g.enterRoom('tower', tw.x, tw.y); return; }
          Sound.buzz(); g.toast('The tower opens once you hold every badge');
        }
      }
    }

    const tx = clamp(c.cx - W / 2 + c.face * 70, 0, this.worldW - W);
    this.cam.x += (tx - this.cam.x) * (1 - Math.exp(-5 * dt));
  }

  /* ------------------------------------------------------------ drawing */
  draw(ctx) {
    const g = this.g, cam = this.cam.x, t = this.t;
    blit(ctx, this.sky);
    ctx.fillStyle = '#fff';
    for (let i = 0; i < 14; i++) {
      ctx.globalAlpha = 0.25 + 0.65 * (0.5 + 0.5 * Math.sin(t * (1.3 + i * 0.37) + i * 2));
      starPath(ctx, (i * 197.3 + 40) % W, (i * 83.7 + 20) % 250, 2 + (i % 3)); ctx.fill();
    }
    ctx.fillStyle = 'rgba(170,130,230,.07)';
    for (let i = 0; i < 4; i++) {
      const x = ((i * 330 + t * (5 + i * 2) - cam * 0.05) % (W + 500) + W + 500) % (W + 500) - 250, y = 150 + i * 34;
      ctx.beginPath(); ctx.ellipse(x, y, 150, 16, 0, 0, TAU); ctx.ellipse(x + 70, y - 12, 90, 14, 0, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;
    blit(ctx, this.far, -cam * 0.12);
    blit(ctx, this.mid, -cam * 0.3);

    ctx.save();
    ctx.translate(-cam, 0);
    const vis = (x, w) => x + w > cam - 140 && x < cam + W + 140;

    for (const a of this.antennas) if (vis(a.x, 4)) this.drawAntenna(ctx, a);
    for (const b of this.buildings) if (vis(b.x, b.w)) this.drawBuilding(ctx, b);
    if (vis(this.tower.x - 100, 200)) this.drawTower(ctx);
    for (const p of this.props) {
      if (!vis(p.x, p.w)) continue;
      if (p.kind === 'ac') this.drawAC(ctx, p);
      else if (p.kind === 'tank') this.drawTank(ctx, p);
      else this.drawBoard(ctx, p);
    }
    for (const v of this.vents) if (vis(v.x, 0)) this.drawVent(ctx, v);
    for (const s of this.skylights) if (vis(s.x, 100)) this.drawSkylight(ctx, s);

    for (const f of this.flies) {
      if (f.got || !vis(f.x, 0)) continue;
      const y = f.y + Math.sin(t * 2 + f.ph) * 5, x = f.x + Math.cos(t * 1.3 + f.ph) * 3;
      glow(ctx, x, y, 15, '234,255,143', 0.55 + 0.3 * Math.sin(t * 5 + f.ph));
      disc(ctx, x, y, 2.1, '#fbffd6');
    }
    const tu = this.tuna;
    if (!tu.got && vis(tu.x, 0)) {
      const y = tu.y + Math.sin(t * 2.4) * 4;
      glow(ctx, tu.x, y, 30, '255,143,171', 0.45);
      rrect(ctx, tu.x - 12, y - 7, 24, 14, 4, vgrad(ctx, y - 7, y + 7, ['#eef1ff', '#9aa0c4']));
      ctx.fillStyle = '#22b8b0'; ctx.fillRect(tu.x - 12, y - 3, 24, 7);
      drawIcon(ctx, 'sushi', tu.x, y + 0.5, 9, '#fff');
      label(ctx, '+1', tu.x, y - 17, 11, '#ff8fab', 'center', 800);
    }

    for (const f of this.crows) f.draw(ctx);
    g.cat.draw(ctx);
    g.fx.draw(ctx);

    if (this.prompt && g.state === 'play') {
      const c = g.cat;
      pill(ctx, this.prompt.text, c.cx, c.y - 44 + Math.sin(t * 6) * 2.5, this.prompt.ok);
    }
    g.drawFloaters(ctx);
    ctx.restore();
  }

  drawBuilding(ctx, b) {
    ctx.fillStyle = vgrad(ctx, b.top, H, [b.c1, b.c2]);
    ctx.fillRect(b.x, b.top, b.w, H - b.top + 20);
    ctx.fillStyle = 'rgba(0,0,10,.22)';
    ctx.fillRect(b.x + b.w - 16, b.top + 8, 16, H);
    for (const w of b.windows) {
      if (w.lit && !(w.fl && Math.sin(this.t * w.fl) > 0.93)) {
        ctx.fillStyle = w.lit; ctx.globalAlpha = 0.9; ctx.fillRect(w.x, w.y, 17, 23);
        ctx.globalAlpha = 0.12; ctx.fillRect(w.x - 4, w.y - 4, 25, 31);
        ctx.globalAlpha = 1;
        ctx.fillStyle = 'rgba(20,10,40,.45)'; ctx.fillRect(w.x + 7.5, w.y, 2, 23);
      } else { ctx.fillStyle = 'rgba(8,6,26,.6)'; ctx.fillRect(w.x, w.y, 17, 23); }
    }
    ctx.fillStyle = b.c3; ctx.fillRect(b.x - 5, b.top, b.w + 10, 8);
    ctx.fillStyle = 'rgba(255,255,255,.2)'; ctx.fillRect(b.x - 5, b.top, b.w + 10, 1.5);
    ctx.fillStyle = 'rgba(0,0,10,.3)'; ctx.fillRect(b.x - 5, b.top + 8, b.w + 10, 3);
  }

  drawAntenna(ctx, a) {
    ctx.strokeStyle = '#1b1738'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(a.x, a.y - a.h);
    for (let i = 1; i <= 3; i++) { const y = a.y - a.h + i * 11, w = 15 - i * 3; ctx.moveTo(a.x - w, y); ctx.lineTo(a.x + w, y); }
    ctx.stroke();
    if (Math.sin(this.t * 3 + a.x) > 0) { disc(ctx, a.x, a.y - a.h, 2, '#ff4d6d'); glow(ctx, a.x, a.y - a.h, 14, '255,77,109', 0.7); }
  }

  drawAC(ctx, p) {
    rrect(ctx, p.x, p.y, p.w, p.h, 5, vgrad(ctx, p.y, p.y + p.h, ['#6d719b', '#3a3d61']));
    ctx.fillStyle = 'rgba(255,255,255,.2)'; ctx.fillRect(p.x + 4, p.y, p.w - 8, 1.6);
    const fx = p.x + 22, fy = p.y + p.h / 2 + 1;
    disc(ctx, fx, fy, 13, '#202140');
    ctx.strokeStyle = '#9498c4'; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const a = this.t * 9 + (i * TAU) / 3;
      ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(fx + Math.cos(a) * 10, fy + Math.sin(a) * 10); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(20,20,45,.6)'; ctx.lineWidth = 2;
    ctx.beginPath();
    for (let y = p.y + 10; y < p.y + p.h - 5; y += 6) { ctx.moveTo(p.x + 43, y); ctx.lineTo(p.x + p.w - 8, y); }
    ctx.stroke();
  }

  drawTank(ctx, p) {
    const { x, y, w, h } = p, by = y + h * 0.6;
    ctx.strokeStyle = '#2b2449'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x + 14, by); ctx.lineTo(x + 7, y + h); ctx.moveTo(x + w - 14, by); ctx.lineTo(x + w - 7, y + h);
    ctx.moveTo(x + 12, by + 8); ctx.lineTo(x + w - 9, y + h - 6); ctx.moveTo(x + w - 12, by + 8); ctx.lineTo(x + 9, y + h - 6);
    ctx.stroke();
    const gr = ctx.createLinearGradient(x, 0, x + w, 0);
    gr.addColorStop(0, '#8a5a44'); gr.addColorStop(0.35, '#b07a57'); gr.addColorStop(1, '#55352b');
    rrect(ctx, x + 4, y + 5, w - 8, by - y - 5, 4, gr);
    ctx.strokeStyle = 'rgba(30,15,20,.25)'; ctx.lineWidth = 1;
    ctx.beginPath();
    for (let k = x + 13; k < x + w - 6; k += 9) { ctx.moveTo(k, y + 8); ctx.lineTo(k, by); }
    ctx.stroke();
    ctx.fillStyle = 'rgba(35,28,60,.85)'; ctx.fillRect(x + 4, y + 20, w - 8, 3); ctx.fillRect(x + 4, by - 12, w - 8, 3);
    rrect(ctx, x, y, w, 8, 3, '#4a4174');
    ctx.fillStyle = 'rgba(255,255,255,.22)'; ctx.fillRect(x + 3, y, w - 6, 1.5);
  }

  drawBoard(ctx, p) {
    const flick = Math.sin(this.t * 23 + p.x) > 0.965 ? 0.45 : 1, cx = p.x + p.w / 2;
    ctx.fillStyle = '#231d42';
    ctx.fillRect(p.x + 22, p.y + 60, 6, p.h - 60); ctx.fillRect(p.x + p.w - 28, p.y + 60, 6, p.h - 60);
    rrect(ctx, p.x, p.y, p.w, 68, 7, '#12102c');
    ctx.fillStyle = 'rgba(255,255,255,.16)'; ctx.fillRect(p.x + 4, p.y, p.w - 8, 1.5);
    glow(ctx, cx, p.y + 34, p.w * 0.75, p.rgb, 0.17 * flick);
    ctx.strokeStyle = `rgba(${p.rgb},${0.9 * flick})`; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(p.x + 5, p.y + 6, p.w - 10, 56, 5); ctx.stroke();
    if (p.text === 'help') {
      const col = `rgba(${p.rgb},${flick})`;
      spaced(ctx, 1.2);
      label(ctx, '←  →   MOVE', cx, p.y + 20, 11, col, 'center', 800);
      label(ctx, '↑   JUMP', cx, p.y + 34, 11, col, 'center', 800);
      label(ctx, '↓   ENTER SKYLIGHT', cx, p.y + 48, 11, col, 'center', 800);
      spaced(ctx, 0);
    } else {
      neonText(ctx, p.title || 'PURR COLA', cx, p.y + 28, 21, p.rgb, flick);
      spaced(ctx, 2);
      label(ctx, p.sub || 'OPEN ALL NIGHT', cx, p.y + 49, 8.5, p.title ? 'rgba(255,190,225,.9)' : 'rgba(140,230,255,.9)', 'center', 800);
      spaced(ctx, 0);
    }
  }

  drawVent(ctx, v) {
    rrect(ctx, v.x - 17, v.y - 12, 34, 12, 3, '#555880');
    ctx.fillStyle = '#1d1e3a';
    for (let i = 0; i < 3; i++) ctx.fillRect(v.x - 11 + i * 9, v.y - 9, 4, 6);
    if (v.on || v.warn) glow(ctx, v.x, v.y - 14, v.on ? 46 : 20, '200,230,255', v.on ? 0.4 : 0.22);
    ctx.strokeStyle = `rgba(140,230,255,${0.3 + 0.3 * Math.sin(this.t * 5)})`; ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath();
    for (const dy of [0, 8]) { ctx.moveTo(v.x - 6, v.y - 24 - dy); ctx.lineTo(v.x, v.y - 30 - dy); ctx.lineTo(v.x + 6, v.y - 24 - dy); }
    ctx.stroke();
  }

  drawSkylight(ctx, s) {
    const done = this.g.done[s.room], t = this.t, rgb = done ? '125,130,170' : s.rgb;
    const x = s.x, y = s.y, cx = x + 50, pulse = 0.72 + 0.28 * Math.sin(t * 3 + x);
    if (!done) {
      const gr = ctx.createLinearGradient(0, y - 210, 0, y - 20);
      gr.addColorStop(0, `rgba(${rgb},0)`); gr.addColorStop(1, `rgba(${rgb},${0.2 * pulse})`);
      ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = gr;
      ctx.beginPath(); ctx.moveTo(x + 14, y - 24); ctx.lineTo(x - 22, y - 210); ctx.lineTo(x + 122, y - 210); ctx.lineTo(x + 86, y - 24); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 12, y - 24); ctx.lineTo(x + 88, y - 24); ctx.lineTo(x + 100, y); ctx.closePath();
    ctx.fillStyle = '#0d0b24'; ctx.fill();
    ctx.fillStyle = `rgba(${rgb},${done ? 0.22 : 0.5 + 0.35 * pulse})`; ctx.fill();
    ctx.strokeStyle = '#6a6d9c'; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x + 37, y - 24); ctx.lineTo(x + 33, y); ctx.moveTo(x + 63, y - 24); ctx.lineTo(x + 67, y); ctx.stroke();
    glow(ctx, cx, y - 12, 74, rgb, done ? 0.07 : 0.3 * pulse);

    const by = y - 124 + Math.sin(t * 2 + x) * 4;
    if (!done) glow(ctx, cx, by, 46, rgb, 0.28);
    disc(ctx, cx, by, 19, 'rgba(12,10,34,.88)');
    ctx.strokeStyle = `rgb(${rgb})`; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, by, 19, 0, TAU); ctx.stroke();
    drawIcon(ctx, s.room, cx, by, 20, `rgb(${rgb})`);
    spaced(ctx, 2);
    label(ctx, done ? 'CLEARED' : s.label, cx, by - 33, 10.5, `rgb(${rgb})`, 'center', 800);
    spaced(ctx, 0);
  }

  drawTower(ctx) {
    const { x, y } = this.tower, t = this.t, open = this.g.badges() === ROOM_IDS.length;
    const gr = ctx.createLinearGradient(x - 90, 0, x + 90, 0);
    gr.addColorStop(0, '#2c2452'); gr.addColorStop(0.45, '#4a3d7e'); gr.addColorStop(1, '#1d1838');
    ctx.fillStyle = gr; ctx.fillRect(x - 90, -20, 180, y + 20);
    ctx.fillStyle = 'rgba(255,255,255,.04)';
    for (let r = 0; r < 14; r++) for (let k = 0; k < 4; k++) ctx.fillRect(x - 84 + k * 44 + (r % 2) * 20, 6 + r * 27, 30, 9);
    ctx.fillStyle = '#5d4f98'; ctx.fillRect(x - 98, 62, 196, 8); ctx.fillRect(x - 98, y - 8, 196, 8);

    // clock
    const cy = 146;
    glow(ctx, x, cy, 110, '255,225,140', 0.2);
    disc(ctx, x, cy, 47, '#171332');
    disc(ctx, x, cy, 41, '#fff3cc');
    ctx.strokeStyle = '#3b2f66'; ctx.lineWidth = 2; ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < 12; i++) { const a = (i * TAU) / 12; ctx.moveTo(x + Math.cos(a) * 34, cy + Math.sin(a) * 34); ctx.lineTo(x + Math.cos(a) * 38, cy + Math.sin(a) * 38); }
    ctx.stroke();
    ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.moveTo(x, cy); ctx.lineTo(x + Math.cos(t * 0.05 - 2.4) * 20, cy + Math.sin(t * 0.05 - 2.4) * 20); ctx.stroke();
    ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(x, cy); ctx.lineTo(x + Math.cos(t * 0.6 - 1.4) * 31, cy + Math.sin(t * 0.6 - 1.4) * 31); ctx.stroke();
    disc(ctx, x, cy, 3.2, '#3b2f66');

    spaced(ctx, 3);
    label(ctx, 'MOON TOWER', x, 222, 11, open ? '#ffe18c' : 'rgba(255,255,255,.4)', 'center', 800);
    spaced(ctx, 0);
    drawIcon(ctx, 'tower', x, 250, 20, open ? '#ffe18c' : 'rgba(255,255,255,.3)');

    // door
    const door = () => { ctx.beginPath(); ctx.moveTo(x - 30, y); ctx.lineTo(x - 30, y - 52); ctx.arc(x, y - 52, 30, Math.PI, 0); ctx.lineTo(x + 30, y); ctx.closePath(); };
    door(); ctx.fillStyle = '#0c0a20'; ctx.fill();
    if (open) {
      const k = 0.8 + 0.2 * Math.sin(t * 4);
      door(); ctx.fillStyle = vgrad(ctx, y - 82, y, [`rgba(255,244,200,${k})`, `rgba(255,190,90,${k})`]); ctx.fill();
      glow(ctx, x, y - 40, 130, '255,215,120', 0.4 * k);
      ctx.fillStyle = `rgba(255,215,120,${0.18 * k})`;
      ctx.beginPath(); ctx.ellipse(x, y + 4, 70, 7, 0, 0, TAU); ctx.fill();
    } else {
      ctx.strokeStyle = '#3b3564'; ctx.lineWidth = 3;
      ctx.beginPath();
      for (const dx of [-15, 0, 15]) { ctx.moveTo(x + dx, y - 2); ctx.lineTo(x + dx, y - 52 - Math.sqrt(900 - dx * dx) + 2); }
      ctx.stroke();
      rrect(ctx, x - 8, y - 42, 16, 13, 3, '#8a84b8');
      ctx.strokeStyle = '#8a84b8'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(x, y - 42, 5, Math.PI, 0); ctx.stroke();
      disc(ctx, x, y - 96, 3.5, '#ff4d6d'); glow(ctx, x, y - 96, 18, '255,77,109', 0.5 + 0.3 * Math.sin(t * 4));
    }
    door(); ctx.strokeStyle = '#6d5fae'; ctx.lineWidth = 4; ctx.stroke();
  }
}
