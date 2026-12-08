'use strict';
/* Neon Whiskers — the Moon Tower: a vertical climb that ends each night */

function gearPath(ctx, x, y, r, rot, teeth) {
  const step = TAU / teeth;
  ctx.beginPath();
  for (let i = 0; i < teeth; i++) {
    const a = rot + i * step;
    for (const [k, rr] of [[0, 0.86], [0.15, 1], [0.45, 1], [0.6, 0.86]]) ctx.lineTo(x + Math.cos(a + step * k) * r * rr, y + Math.sin(a + step * k) * r * rr);
  }
  ctx.closePath();
  ctx.moveTo(x + r * 0.32, y); ctx.arc(x, y, r * 0.32, 0, TAU, true);
}

class TowerRoom {
  constructor(g) {
    this.g = g; this.id = 'tower'; this.label = ROOMS.tower.label; this.rgb = ROOMS.tower.rgb;
    this.hint = 'Climb to the moon lantern';
    this.state = 'intro'; this.st = 0; this.t = 0; this.boom = 0;
    const L = g.level, rng = seeded(100 + L * 7);
    this.TH = 2600;
    const floor = (this.floor = this.TH - 40);
    this.solids = [{ x: -60, y: floor, w: W + 120, h: 300 }];
    this.oneways = [];

    let y = floor, x = 420;
    for (let i = 0; i < 23; i++) {
      y -= 92 + rng() * 10;
      let p;
      if (i % 6 === 5) p = { x: 200, y, w: 560, h: 12, oneway: true, check: true };
      else {
        const w = 150 - Math.min(40, L * 6) + rng() * 30;
        const dir = x < 280 ? 1 : x > 600 ? -1 : rng() < 0.5 ? -1 : 1;
        x = clamp(x + dir * (130 + rng() * 90), 110, W - 110 - w);
        p = { x, y, w, h: 12, oneway: true, dx: 0 };
        if (i > 1 && rng() < 0.18 + L * 0.06) p.move = { base: x, range: 46 + rng() * 40, speed: 0.9 + rng() * 0.8, ph: rng() * TAU };
      }
      this.oneways.push(p);
    }
    y -= 96;
    this.oneways.push({ x: 320, y, w: 320, h: 12, oneway: true, check: true, top: true });
    this.topY = y;
    this.lantern = { x: 480, y: y - 74 };

    this.world = { solids: this.solids, oneways: this.oneways, minX: 0, maxX: W };
    this.check = { x: 380, y: floor, w: 200 };
    this.cam = { x: 0, y: this.TH - H };
    this.anchor = floor;            // height of the last ledge the cat stood on
    this.minCam = this.topY - 250;
    this.bats = []; this.batT = 3.5;
    this.gears = Array.from({ length: 8 }, (_, i) => ({ x: [150, 800, 330, 690][i % 4], y: 120 + i * 285, r: 70 + ((i * 37) % 50), s: (i % 2 ? -1 : 1) * (0.25 + (i % 3) * 0.1), teeth: 10 + (i % 3) * 2 }));
    this.windows = Array.from({ length: 5 }, (_, i) => ({ x: i % 2 ? 800 : 160, y: floor - 330 - i * 500 }));
    this.wall = makeLayer(W, 240, (c) => {
      c.fillStyle = '#231b45'; c.fillRect(0, 0, W, 240);
      const r = seeded(55);
      for (let row = 0; row < 8; row++) {
        for (let bx = (row % 2) * -40; bx < W; bx += 80) {
          c.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '0,0,20'},${0.02 + r() * 0.045})`;
          rrect(c, bx + 2, row * 30 + 2, 76, 26, 3);
        }
      }
    });
    g.setTimer(0);
    g.cat.reset(462, floor - g.cat.h);
  }

  objective() {
    const m = Math.max(0, Math.round((this.floor - this.g.cat.feet) / 24));
    return this.state === 'won' ? 'You caught the moon!' : `Climb!  ▲ ${m} m`;
  }

  update(dt) {
    const g = this.g, c = g.cat, L = g.level;
    this.t += dt; this.st += dt;
    for (const p of this.oneways) {
      if (!p.move) continue;
      const m = p.move, nx = m.base + Math.sin(this.t * m.speed + m.ph) * m.range;
      p.dx = nx - p.x; p.x = nx;
    }
    if (this.state === 'intro' && this.st > 1.2) { this.state = 'play'; this.st = 0; }
    c.update(dt, this.world, g.fx, this.state === 'intro' || this.state === 'play');

    if (this.state === 'won') {
      if ((this.boom -= dt) <= 0) {
        this.boom = 0.22;
        g.fx.emit(this.lantern.x + rand(-300, 300), this.lantern.y + rand(-120, 120), 26, { s0: 80, s1: 260, l0: 0.5, l1: 1.1, z0: 1.5, z1: 3.5, color: pick(['#ffd166', '#ff5d8f', '#6ee7ff', '#a78bfa', '#5dfc9a']), glow: true, g: 160, drag: 1.5 });
      }
      if (this.st > 3.8) { this.state = 'done'; g.nextNight(); }
      return;
    }

    // checkpoints
    const gr = c.ground;
    if (c.onGround && gr && gr.check && gr.y < this.check.y) {
      this.check = gr;
      if (!gr.top) {
        g.toast('Checkpoint'); Sound.collect(2);
        g.fx.emit(gr.x + gr.w - 24, gr.y - 22, 14, { s0: 40, s1: 150, l0: 0.3, l1: 0.7, z0: 1.5, z1: 3, color: '#ffd166', glow: true });
      }
    }

    // the camera follows the last ledge stood on and only ever ratchets upward;
    // fall out of view and you lose a life
    if (c.onGround) this.anchor = c.feet;
    const tgt = clamp(this.anchor - 360, this.minCam, this.TH - H);
    if (tgt < this.cam.y) this.cam.y += (tgt - this.cam.y) * (1 - Math.exp(-7 * dt));
    if (c.y > this.cam.y + H + 50) {
      if (g.loseLife()) {
        const k = this.check;
        c.reset(k.x + k.w / 2 - c.w / 2, k.y - c.h); c.inv = 1.6;
        this.anchor = k.y;
        this.cam.y = clamp(k.y - 400, this.minCam, this.TH - H);
        this.bats.length = 0; this.batT = 2.5;
      }
      return;
    }

    if (this.state === 'play') {
      this.batT -= dt;
      if (this.batT <= 0 && c.feet < this.floor - 220) {
        const dir = Math.random() < 0.5 ? 1 : -1;
        this.bats.push(new Flyer('bat', dir > 0 ? -40 : W + 40, c.y - rand(20, 170), dir, 150 + L * 20 + rand(40)));
        this.batT = Math.max(1.3, 3.2 - L * 0.3) + rand(1.2);
        Sound.squeak();
      }
    }
    for (let i = this.bats.length - 1; i >= 0; i--) {
      const f = this.bats[i];
      f.update(dt, c);
      if (this.state === 'play') g.flyerVsCat(f);
      if (f.x < -90 || f.x > W + 90 || f.y < this.cam.y - 120) this.bats.splice(i, 1);
    }
    if (g.state !== 'play') return;

    const ln = this.lantern;
    if (this.state === 'play' && Math.hypot(c.cx - ln.x, c.cy - ln.y) < 54) {
      this.state = 'won'; this.st = 0;
      Sound.fanfare(); Sound.meow();
      g.banner(`Night ${L} complete!`, 'You caught the moon', this.rgb);
      g.addScore(1000 + g.lives * 100, ln.x, ln.y - 60);
      g.shake(6, 0.4);
    }
  }

  drawPlat(ctx, p) {
    if (p.check) {
      ctx.fillStyle = '#3a3166';
      for (const sx of [p.x + 18, p.x + p.w - 18]) {
        const d = sx < p.x + p.w / 2 ? 1 : -1;
        ctx.beginPath(); ctx.moveTo(sx, p.y + 12); ctx.lineTo(sx + d * 34, p.y + 12); ctx.lineTo(sx, p.y + 40); ctx.fill();
      }
      rrect(ctx, p.x, p.y, p.w, 14, 4, vgrad(ctx, p.y, p.y + 14, ['#8f84cc', '#4a3f80']));
      ctx.fillStyle = 'rgba(255,255,255,.26)'; ctx.fillRect(p.x + 3, p.y, p.w - 6, 1.5);
      if (!p.top) {
        const lit = p.y >= this.check.y, lx = p.x + p.w - 24;
        ctx.fillStyle = '#2b2449'; ctx.fillRect(lx - 1.5, p.y - 18, 3, 18);
        disc(ctx, lx, p.y - 22, 6, lit ? '#ffe18c' : '#4b4474');
        if (lit) glow(ctx, lx, p.y - 22, 34, '255,225,140', 0.6 + 0.15 * Math.sin(this.t * 5));
      }
      return;
    }
    const brass = !!p.move;
    if (brass) {
      ctx.strokeStyle = 'rgba(240,194,123,.16)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(p.move.base - p.move.range, p.y + 6); ctx.lineTo(p.move.base + p.move.range + p.w, p.y + 6); ctx.stroke();
    } else {
      ctx.strokeStyle = 'rgba(255,255,255,.1)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(p.x + 10, p.y); ctx.lineTo(p.x + 10, p.y - 70); ctx.moveTo(p.x + p.w - 10, p.y); ctx.lineTo(p.x + p.w - 10, p.y - 70); ctx.stroke();
    }
    rrect(ctx, p.x, p.y, p.w, 12, 5, vgrad(ctx, p.y, p.y + 12, brass ? ['#f3c884', '#a26f35'] : ['#b9927a', '#6b4c3b']));
    ctx.fillStyle = 'rgba(255,255,255,.3)'; ctx.fillRect(p.x + 4, p.y, p.w - 8, 1.5);
    if (brass) { disc(ctx, p.x + 9, p.y + 6, 3.5, '#6b4a22'); disc(ctx, p.x + p.w - 9, p.y + 6, 3.5, '#6b4a22'); }
  }

  draw(ctx) {
    const g = this.g, t = this.t, cy = this.cam.y;
    const off = (((cy * 0.6) % 240) + 240) % 240;
    for (let y = -off; y < H; y += 240) blit(ctx, this.wall, 0, y);

    // clockwork in the walls
    ctx.save(); ctx.translate(0, -cy * 0.8);
    for (const gr of this.gears) {
      if (gr.y + gr.r < cy * 0.8 - 10 || gr.y - gr.r > cy * 0.8 + H + 10) continue;
      gearPath(ctx, gr.x, gr.y, gr.r, t * gr.s, gr.teeth);
      ctx.fillStyle = 'rgba(132,110,210,.17)'; ctx.fill('evenodd');
    }
    ctx.restore();

    const sg = ctx.createLinearGradient(0, 0, W, 0);
    sg.addColorStop(0, 'rgba(5,4,15,.8)'); sg.addColorStop(0.2, 'rgba(5,4,15,0)'); sg.addColorStop(0.8, 'rgba(5,4,15,0)'); sg.addColorStop(1, 'rgba(5,4,15,.8)');
    ctx.fillStyle = sg; ctx.fillRect(0, 0, W, H);

    ctx.save(); ctx.translate(0, -cy);
    for (const w of this.windows) {
      if (w.y < cy - 200 || w.y > cy + H + 200) continue;
      const arch = () => { ctx.beginPath(); ctx.moveTo(w.x - 34, w.y + 60); ctx.lineTo(w.x - 34, w.y - 20); ctx.arc(w.x, w.y - 20, 34, Math.PI, 0); ctx.lineTo(w.x + 34, w.y + 60); ctx.closePath(); };
      arch(); ctx.fillStyle = vgrad(ctx, w.y - 54, w.y + 60, ['#0b0b2a', '#3b1c63', '#8a3a7c']); ctx.fill();
      disc(ctx, w.x - 10, w.y - 14, 1.2, '#fff'); disc(ctx, w.x + 12, w.y - 30, 1, '#fff'); disc(ctx, w.x + 6, w.y + 6, 0.9, '#fff');
      arch(); ctx.strokeStyle = '#4f4289'; ctx.lineWidth = 6; ctx.stroke();
      const d = w.x < W / 2 ? 1 : -1, bg = ctx.createLinearGradient(w.x, w.y, w.x + d * 300, w.y + 300);
      bg.addColorStop(0, 'rgba(190,170,255,.13)'); bg.addColorStop(1, 'rgba(190,170,255,0)');
      ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = bg;
      ctx.beginPath(); ctx.moveTo(w.x - 30, w.y - 40); ctx.lineTo(w.x + 30, w.y + 60); ctx.lineTo(w.x + d * 330, w.y + 380); ctx.lineTo(w.x + d * 240, w.y + 240); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }

    ctx.fillStyle = vgrad(ctx, this.floor, this.TH, ['#40366f', '#1d1838']); ctx.fillRect(0, this.floor, W, 60);
    ctx.fillStyle = 'rgba(255,255,255,.14)'; ctx.fillRect(0, this.floor, W, 1.5);

    for (const p of this.oneways) if (p.y > cy - 40 && p.y < cy + H + 80) this.drawPlat(ctx, p);

    // the moon lantern
    const ln = this.lantern, pulse = 0.85 + 0.15 * Math.sin(t * 3);
    if (ln.y < cy + H + 260) {
      ctx.strokeStyle = 'rgba(255,225,140,.5)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(ln.x, ln.y - 38); ctx.lineTo(ln.x, ln.y - 320); ctx.stroke();
      glow(ctx, ln.x, ln.y, 250, '255,225,140', 0.34 * pulse);
      glow(ctx, ln.x, ln.y, 95, '255,245,200', 0.7 * pulse);
      const mg = ctx.createRadialGradient(ln.x - 10, ln.y - 12, 4, ln.x, ln.y, 40);
      mg.addColorStop(0, '#fffef2'); mg.addColorStop(1, '#ffe08a');
      disc(ctx, ln.x, ln.y, 38, mg);
      ctx.fillStyle = 'rgba(205,160,90,.34)';
      disc(ctx, ln.x - 12, ln.y - 8, 8); disc(ctx, ln.x + 14, ln.y + 12, 5.5); disc(ctx, ln.x + 8, ln.y - 17, 3.5);
      ctx.fillStyle = '#fff6d0';
      for (let i = 0; i < 6; i++) {
        const a = t * 1.2 + (i * TAU) / 6;
        starPath(ctx, ln.x + Math.cos(a) * 64, ln.y + Math.sin(a) * 26, 3 + (i % 2) * 2, a); ctx.fill();
      }
    }

    for (const f of this.bats) f.draw(ctx);
    g.cat.draw(ctx);
    g.fx.draw(ctx);
    g.drawFloaters(ctx);
    ctx.restore();

    // moonlight pours in from above as you climb; darkness waits below
    const k = 1 - (cy - this.minCam) / (this.TH - H - this.minCam);
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = vgrad(ctx, 0, H * 0.7, [`rgba(255,225,140,${0.04 + 0.16 * k})`, 'rgba(255,225,140,0)']);
    ctx.fillRect(0, 0, W, H * 0.7);
    ctx.globalCompositeOperation = 'source-over';
    if (cy + H < this.floor - 20) {
      ctx.fillStyle = vgrad(ctx, H - 110, H, ['rgba(5,4,15,0)', 'rgba(5,4,15,.8)']);
      ctx.fillRect(0, H - 110, W, 110);
    }
  }
}
