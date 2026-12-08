'use strict';
/* Neon Whiskers — Night Fishing: hook fish from the aquarium catwalk; an eel on the line means a shock */

/* Three depths: the odd quick fish in the safe shallows, then richer catches down among the eels and below them. */
const FISH_LANES = [
  { y0: 264, y1: 282, want: 1, r: 10, v0: 95, v1: 135, pts: 100, wait: [6.5, 10], rgb: ['110,231,255', '93,252,154'] },
  { y0: 312, y1: 405, want: 3, r: 14, v0: 55, v1: 85, pts: 150, wait: [0.6, 2], rgb: ['255,143,171', '167,139,250'] },
  { y0: 428, y1: 482, want: 2, r: 19, v0: 34, v1: 52, pts: 250, wait: [0.8, 2.4], rgb: ['255,158,109'] },
];

class FishingRoom extends Room {
  constructor(g) {
    const L = g.level;
    super(g, 'fish', 'Hold ↓ to drop the hook — keep the line off the eels', 60, Math.min(7, 4 + L));
    this.what = 'Fish landed';
    this.deckY = 196; this.waterY = 242; this.bedY = 500;
    this.solids.push({ x: -60, y: this.deckY, w: W + 120, h: 14 });

    this.rest = 26;               // line length when fully reeled in
    this.line = { len: this.rest, x: 0, y: 0, tx: 0, ty: 0, fish: null, wet: false, cut: 0 };
    this.fish = []; this.laneT = [0, 0, 0];
    this.bubbles = []; this.bolt = null; this.zapT = 0; this.munchT = 0; this.cast = false;

    this.eels = [[352, 46, 0.45], [432, 44, 0.37], [392, 84, 0.3], [322, 30, 0.52]].slice(0, Math.min(4, 1 + L)).map(([base, amp, om], i) => {
      const dir = i % 2 ? -1 : 1, x = dir > 0 ? rand(80, 300) : rand(660, 880);
      const e = { base, amp, om, ph: rand(TAU), dir, vx: dir * 40, x, y: base, speed: 62 + Math.min(L, 6) * 10 + i * 9, flash: 0, segs: [] };
      for (let k = 0; k < 13; k++) e.segs.push({ x: x - dir * k * 8, y: base });
      return e;
    });

    const wr = seeded(23);
    this.weeds = Array.from({ length: 11 }, (_, i) => ({
      x: 60 + i * 84 + wr() * 40, h: 40 + wr() * 70, ph: wr() * TAU, col: ['#1f8a70', '#2bb58c', '#177a8a'][i % 3],
    }));

    this.bg = makeLayer(W, H, (c) => this.paint(c));
    g.cat.reset(462, this.deckY - g.cat.h);
    FISH_LANES.forEach((s, lane) => { for (let i = 0; i < s.want; i++) this.addFish(lane, true); });
    this.aim();
    this.line.x = this.line.tx; this.line.y = this.line.ty + this.rest;
  }

  /** The rod tip follows the cat; the hook hangs below it. */
  aim() {
    const c = this.g.cat, ln = this.line;
    ln.tx = clamp(c.cx + c.face * 44, 40, 920); ln.ty = c.y - 14;
  }

  addFish(lane, anywhere) {
    const s = FISH_LANES[lane], dir = Math.random() < 0.5 ? 1 : -1;
    const gold = lane === 2 && Math.random() < 0.18;
    this.fish.push({
      lane, dir, gold, ph: rand(TAU), age: anywhere ? 1 : 0,
      x: anywhere ? rand(90, 870) : dir > 0 ? 36 : 924, y: rand(s.y0, s.y1),
      r: gold ? 16 : s.r, speed: gold ? 84 : rand(s.v0, s.v1), pts: gold ? 500 : s.pts,
      rgb: gold ? '255,209,102' : pick(s.rgb),
    });
  }

  zap(e) {
    const g = this.g, c = g.cat, ln = this.line;
    if (!g.hurtCat(-c.face)) return;
    Sound.zap();
    e.flash = 0.6; this.zapT = 0.4; ln.cut = 0.7;
    this.bolt = { x0: ln.tx, y0: ln.ty, x1: ln.x, y1: ln.y };
    g.floater('ZAP!', c.cx, c.y - 34, '#f4ff7a');
    g.fx.emit(c.cx, c.cy, 18, { s0: 80, s1: 260, l0: 0.2, l1: 0.5, z0: 1.5, z1: 3, color: ['#f4ff7a', '#fff'], glow: true });
    if (ln.fish) {                // the catch wriggles free
      const f = ln.fish; ln.fish = null;
      f.x = ln.x; f.y = clamp(ln.y + f.r, this.waterY + 16, this.bedY - 16);
      f.flee = true; f.speed = 300; f.dir = f.x < W / 2 ? 1 : -1;
      this.fish.push(f);
    }
  }

  update(dt) {
    const g = this.g, c = g.cat, ln = this.line, wy = this.waterY;
    this.tick(dt);
    const play = this.state === 'play';
    if (this.zapT > 0) this.zapT -= dt;
    if (this.munchT > 0) { this.munchT -= dt; c.munch = 0.7; }

    // the line: hold ↓ to pay it out, let go to reel in (slower with a fish on)
    this.aim();
    const maxLen = this.bedY - 10 - ln.ty;
    if (ln.cut > 0) { ln.cut -= dt; ln.len = Math.max(this.rest, ln.len - 900 * dt); }
    else if (play && Input.down.down && c.stun <= 0) { ln.len = Math.min(maxLen, ln.len + 240 * dt); this.cast = true; }
    else ln.len = Math.max(this.rest, ln.len - (ln.fish ? 150 : 430) * dt);
    const deep = clamp((ln.len - this.rest) / 300, 0, 1);
    ln.x += (ln.tx - ln.x) * (1 - Math.exp(-lerp(26, 5, deep) * dt));      // a long line trails behind the rod
    ln.y = ln.ty + ln.len;
    const wet = ln.y > wy;
    if (wet !== ln.wet) {
      ln.wet = wet;
      Sound.plop();
      g.fx.emit(ln.x, wy, 7, { a0: -2.4, a1: -0.7, s0: 50, s1: 150, l0: 0.2, l1: 0.45, z0: 1.2, z1: 2.2, color: 'rgba(200,240,255,.9)', g: 600, shape: 'drop' });
    }

    // fish cross the tank; one that swims past a waiting hook takes it
    FISH_LANES.forEach((s, lane) => {
      let n = ln.fish && ln.fish.lane === lane ? 1 : 0;
      for (const f of this.fish) if (f.lane === lane && !f.flee) n++;
      if (n < s.want && (this.laneT[lane] -= dt) <= 0) { this.addFish(lane, false); this.laneT[lane] = rand(s.wait[0], s.wait[1]); }
    });
    const fishing = play && wet && !ln.fish && ln.cut <= 0;
    for (let i = this.fish.length - 1; i >= 0; i--) {
      const f = this.fish[i];
      f.x += f.dir * f.speed * dt; f.age += dt;
      if (f.x < 30 || f.x > 930) { this.fish.splice(i, 1); continue; }
      if (!fishing || f.flee) continue;
      const dx = ln.x - f.x, dy = ln.y - f.y;
      if (Math.abs(dx) < f.r * 0.9 + 4 && Math.abs(dy) < f.r * 0.5 + 6) {
        this.fish.splice(i, 1); ln.fish = f;
        Sound.bite();
        for (let k = 0; k < 5; k++) this.bubbles.push({ x: ln.x + rand(-8, 8), y: ln.y + rand(-4, 8), r: rand(1.2, 2.8), v: rand(40, 90), ph: rand(TAU) });
        break;
      }
      if (dx * f.dir > 0 && Math.abs(dx) < 100 && Math.abs(dy) < 36) f.y += Math.sign(dy) * 30 * dt;      // curious about the lure
    }
    if (play && ln.fish && ln.len <= this.rest + 0.5) {
      const f = ln.fish; ln.fish = null;
      this.munchT = 0.45;
      Sound.collect(this.count);
      if (f.gold) Sound.meow();
      g.fx.emit(ln.x, ln.y + 8, f.gold ? 26 : 12, { s0: 40, s1: 190, l0: 0.3, l1: 0.7, z0: 1.5, z1: 3.5, color: [`rgb(${f.rgb})`, '#fff'], glow: true, shape: f.gold ? 'star' : 'dot' });
      this.scoreOne(ln.x, ln.y - 22, f.pts);
    }

    // eels patrol the middle water; each drags its body behind its head like a chain
    for (const e of this.eels) {
      if (e.x > 890) e.dir = -1; else if (e.x < 70) e.dir = 1;
      e.vx += (e.dir * e.speed - e.vx) * (1 - Math.exp(-2.5 * dt));
      e.x += e.vx * dt;
      e.y = e.base + e.amp * Math.sin(this.t * e.om + e.ph);
      if (e.flash > 0) e.flash -= dt;
      const s = e.segs;
      s[0].x = e.x; s[0].y = e.y;
      for (let i = 1; i < s.length; i++) {
        const dx = s[i].x - s[i - 1].x, dy = s[i].y - s[i - 1].y, d = Math.hypot(dx, dy) || 1;
        s[i].x = s[i - 1].x + (dx / d) * 8; s[i].y = s[i - 1].y + (dy / d) * 8;
      }
    }
    if (play && wet && ln.cut <= 0 && c.inv <= 0) {
      const k = (wy - ln.ty) / (ln.y - ln.ty), ax = ln.tx + (ln.x - ln.tx) * k, f = ln.fish;
      for (const e of this.eels) {
        if (e.segs.some((s) => segDist(s.x, s.y, ax, wy, ln.x, ln.y) < 7 || (f && Math.hypot(s.x - ln.x, s.y - ln.y - f.r) < f.r * 0.7 + 5))) { this.zap(e); break; }
      }
    }

    if (Math.random() < dt * 5) this.bubbles.push({ x: rand(40, 920), y: this.bedY - rand(0, 26), r: rand(1.2, 3.2), v: rand(26, 60), ph: rand(TAU) });
    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      const b = this.bubbles[i];
      b.y -= b.v * dt; b.x += Math.sin(this.t * 3 + b.ph) * 8 * dt;
      if (b.y < wy + 3) this.bubbles.splice(i, 1);
    }
  }

  /* ------------------------------------------------------------ drawing */
  paint(c) {
    const wy = this.waterY, bed = this.bedY, dy = this.deckY, r = seeded(17);
    c.fillStyle = vgrad(c, 0, H, ['#080d2a', '#121a46', '#0a0f30']); c.fillRect(0, 0, W, H);
    c.fillStyle = 'rgba(255,255,255,.022)';
    for (let x = 0; x < W; x += 60) c.fillRect(x, 0, 1.5, wy);
    for (let y = 30; y < wy; y += 40) c.fillRect(0, y, W, 1.5);

    // display tanks glowing on the back wall
    for (const [x, y, w, h, rgb] of [[64, 58, 150, 74, '110,231,255'], [238, 74, 104, 58, '167,139,250'], [618, 74, 104, 58, '93,252,154'], [746, 58, 150, 74, '255,143,171']]) {
      glow(c, x + w / 2, y + h / 2, w * 0.9, rgb, 0.16);
      rrect(c, x - 4, y - 4, w + 8, h + 8, 5, '#1b2148');
      rrect(c, x, y, w, h, 3, `rgba(${rgb},.2)`);
      c.fillStyle = `rgba(${rgb},.85)`;
      for (let i = 0; i < 5; i++) {
        const fx = x + 14 + r() * (w - 28), fy = y + 12 + r() * (h - 24), d = r() < 0.5 ? 1 : -1;
        c.beginPath(); c.ellipse(fx, fy, 5, 2.4, 0, 0, TAU); c.fill();
        c.beginPath(); c.moveTo(fx - d * 4, fy); c.lineTo(fx - d * 8.5, fy - 3); c.lineTo(fx - d * 8.5, fy + 3); c.fill();
      }
      c.fillStyle = 'rgba(255,255,255,.16)'; c.fillRect(x, y, w, 2);
      rrect(c, x - 8, y + h + 4, w + 16, 6, 2, '#2a3166');
    }
    c.fillStyle = '#060a20'; c.fillRect(0, 0, W, 10);
    c.fillStyle = '#27306a'; c.fillRect(0, 10, W, 6);
    c.fillStyle = 'rgba(255,255,255,.14)'; c.fillRect(0, 10, W, 1.5);

    // water, far rockwork, sand
    c.fillStyle = vgrad(c, wy, bed + 20, ['#11557f', '#0a3764', '#071e46', '#050f2a']); c.fillRect(26, wy, 908, bed + 20 - wy);
    c.fillStyle = 'rgba(6,20,54,.5)';
    for (let x = 30; x < W; x += 96) { c.beginPath(); c.ellipse(x + r() * 40, bed + 6, 56 + r() * 50, 36 + r() * 70, 0, Math.PI, TAU); c.fill(); }
    c.fillStyle = vgrad(c, bed - 8, H, ['#4d4784', '#2a2452']);
    c.beginPath(); c.moveTo(26, H);
    for (let x = 26; x <= 934; x += 12) c.lineTo(x, bed + Math.sin(x * 0.02) * 5 + Math.sin(x * 0.07) * 2);
    c.lineTo(934, H); c.fill();
    for (const [x, w, h, col] of [[124, 74, 34, '#2c2a5c'], [316, 46, 20, '#38347a'], [648, 90, 40, '#2c2a5c'], [846, 56, 26, '#38347a']]) {
      c.fillStyle = col; c.beginPath(); c.ellipse(x, bed + 8, w / 2, h, 0, Math.PI, TAU); c.fill();
      c.fillStyle = 'rgba(255,255,255,.08)'; c.beginPath(); c.ellipse(x - w * 0.12, bed + 8 - h * 0.6, w * 0.2, h * 0.16, -0.3, 0, TAU); c.fill();
    }
    // coral
    c.lineCap = 'round';
    for (const [x, col] of [[204, '#ff5d8f'], [556, '#a78bfa'], [760, '#ff9e6d']]) {
      c.strokeStyle = col; c.globalAlpha = 0.75;
      for (const a of [-2.05, -1.57, -1.1]) {
        const ex = x + Math.cos(a) * 30, ey = bed + 4 + Math.sin(a) * 30;
        c.lineWidth = 4; c.beginPath(); c.moveTo(x, bed + 4); c.lineTo(ex, ey); c.stroke();
        c.lineWidth = 2.6;
        for (const b of [-0.5, 0.5]) { c.beginPath(); c.moveTo(ex, ey); c.lineTo(ex + Math.cos(a + b) * 14, ey + Math.sin(a + b) * 14); c.stroke(); }
      }
      c.globalAlpha = 1;
    }

    // glass, rim and stand
    c.fillStyle = '#0b1030'; c.fillRect(0, H - 22, W, 22);
    c.fillStyle = `rgba(${this.rgb},.75)`; c.fillRect(0, H - 22, W, 2);
    for (const x of [14, 934]) {
      c.fillStyle = 'rgba(190,235,255,.16)'; c.fillRect(x, wy - 16, 12, H - 6 - wy);
      c.fillStyle = 'rgba(255,255,255,.35)'; c.fillRect(x + 2, wy - 16, 1.5, H - 6 - wy);
    }
    rrect(c, 8, wy - 22, 24, 8, 3, '#3a4488'); rrect(c, 928, wy - 22, 24, 8, 3, '#3a4488');

    // catwalk: a railing behind, the deck, and a truss underneath
    c.strokeStyle = 'rgba(120,132,200,.4)'; c.lineWidth = 2;
    c.beginPath();
    for (let x = 30; x < W; x += 100) { c.moveTo(x, dy); c.lineTo(x, dy - 36); }
    c.moveTo(0, dy - 36); c.lineTo(W, dy - 36); c.moveTo(0, dy - 18); c.lineTo(W, dy - 18);
    c.stroke();
    c.strokeStyle = '#353e7c'; c.lineWidth = 3; c.lineJoin = 'round';
    c.beginPath();
    for (let x = 0; x < W; x += 60) { c.moveTo(x, dy + 12); c.lineTo(x + 30, dy + 27); c.lineTo(x + 60, dy + 12); }
    c.moveTo(0, dy + 27); c.lineTo(W, dy + 27);
    c.stroke();
    c.fillStyle = vgrad(c, dy, dy + 13, ['#8792d2', '#454e8e']); c.fillRect(0, dy, W, 13);
    c.fillStyle = 'rgba(255,255,255,.32)'; c.fillRect(0, dy, W, 1.5);
    c.fillStyle = 'rgba(10,12,40,.4)';
    for (let x = 8; x < W; x += 24) c.fillRect(x, dy + 5, 14, 3);
  }

  drawFish(ctx, f, x, y, rot, flip, a = 1) {
    const r = f.r, col = `rgb(${f.rgb})`;
    const wag = Math.sin(this.t * (rot || f.flee ? 24 : 9) + f.ph) * 0.4;
    glow(ctx, x, y, r * 2.3, f.rgb, (f.gold ? 0.5 : 0.28) * a);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(x, y); ctx.rotate(rot); ctx.scale(flip, 1);
    ctx.fillStyle = col;
    ctx.save(); ctx.translate(-r * 0.8, 0); ctx.rotate(wag);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-r * 0.8, -r * 0.58); ctx.lineTo(-r * 0.55, 0); ctx.lineTo(-r * 0.8, r * 0.58); ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.beginPath(); ctx.moveTo(-r * 0.35, -r * 0.4); ctx.quadraticCurveTo(0, -r * 1.02, r * 0.35, -r * 0.4); ctx.fill();
    ctx.beginPath(); ctx.ellipse(0, 0, r, r * 0.52, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.4)';
    ctx.beginPath(); ctx.ellipse(r * 0.08, r * 0.17, r * 0.68, r * 0.2, 0, 0, TAU); ctx.fill();
    if (f.lane === 2 && !f.gold) {        // koi blotches
      ctx.fillStyle = '#fff6ea';
      ctx.beginPath(); ctx.ellipse(-r * 0.25, -r * 0.16, r * 0.3, r * 0.2, 0.3, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.ellipse(r * 0.3, -r * 0.2, r * 0.18, r * 0.14, -0.2, 0, TAU); ctx.fill();
    }
    disc(ctx, r * 0.6, -r * 0.1, Math.max(1.5, r * 0.13), '#0b1030');
    disc(ctx, r * 0.64, -r * 0.15, Math.max(0.5, r * 0.05), '#fff');
    ctx.restore();
  }

  drawEel(ctx, e) {
    const t = this.t, s = e.segs, n = s.length, hot = e.flash > 0;
    const pulse = 0.5 + 0.5 * Math.sin(t * 7 + e.ph);
    const wig = (i) => Math.sin(t * 9 - i * 0.75 + e.ph) * 2.8 * (i / (n - 1));
    for (let i = 0; i < n; i += 3) glow(ctx, s[i].x, s[i].y + wig(i), hot ? 44 : 24, '225,255,110', hot ? 0.6 : 0.16 + 0.12 * pulse);
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = n - 2; i >= 0; i--) {
      ctx.strokeStyle = hot ? '#f4ff7a' : i % 2 ? '#2a8a8f' : '#237a84'; ctx.lineWidth = lerp(11.5, 3, i / (n - 1));
      ctx.beginPath(); ctx.moveTo(s[i].x, s[i].y + wig(i)); ctx.lineTo(s[i + 1].x, s[i + 1].y + wig(i + 1)); ctx.stroke();
    }
    ctx.strokeStyle = `rgba(244,255,122,${0.6 + 0.4 * pulse})`; ctx.lineWidth = 1.7;
    ctx.setLineDash([6, 5]); ctx.lineDashOffset = t * 34;
    ctx.beginPath();
    s.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y + wig(i)) : ctx.moveTo(p.x, p.y)));
    ctx.stroke();
    ctx.setLineDash([]);
    const hd = Math.sign(s[0].x - s[1].x) || 1;
    disc(ctx, s[0].x + hd * 2.5, s[0].y - 2, 2.1, '#fbffd0');
    disc(ctx, s[0].x + hd * 3.1, s[0].y - 2, 1, '#10203a');
    // stray sparks
    if (Math.random() < (hot ? 1 : 0.3)) {
      const p = pick(s);
      let x = p.x, y = p.y;
      ctx.strokeStyle = '#fbffb8'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(x, y);
      for (let k = 0; k < 3; k++) { x += rand(-8, 8); y += rand(-8, 8); ctx.lineTo(x, y); }
      ctx.stroke();
    }
    ctx.restore();
  }

  draw(ctx) {
    const g = this.g, c = g.cat, t = this.t, ln = this.line, wy = this.waterY, bed = this.bedY;
    blit(ctx, this.bg);
    const flick = Math.sin(t * 17) > 0.96 ? 0.5 : 1;
    glow(ctx, 480, 104, 190, this.rgb, 0.13 * flick);
    neonText(ctx, 'AQUARIUM', 480, 96, 34, this.rgb, flick);

    // light shafts, weed, bubbles
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 5; i++) {
      const x = 130 + i * 185 + Math.sin(t * 0.4 + i) * 30, a = 0.07 + 0.035 * Math.sin(t * 0.9 + i * 2);
      const gr = ctx.createLinearGradient(0, wy, 0, bed);
      gr.addColorStop(0, `rgba(140,220,255,${a})`); gr.addColorStop(1, 'rgba(140,220,255,0)');
      ctx.fillStyle = gr;
      ctx.beginPath(); ctx.moveTo(x, wy); ctx.lineTo(x + 46, wy); ctx.lineTo(x - 36, bed); ctx.lineTo(x - 136, bed); ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.lineCap = 'round'; ctx.lineWidth = 5;
    for (const w of this.weeds) {
      const sw = Math.sin(t * 1.3 + w.ph) * 12;
      ctx.strokeStyle = w.col;
      ctx.beginPath(); ctx.moveTo(w.x, bed + 4); ctx.quadraticCurveTo(w.x - sw, bed - w.h * 0.5, w.x + sw, bed - w.h); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(200,240,255,.5)'; ctx.lineWidth = 1;
    for (const b of this.bubbles) { ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, TAU); ctx.stroke(); }

    for (const f of this.fish) this.drawFish(ctx, f, f.x, f.y + Math.sin(t * 2 + f.ph) * 2, 0, f.dir, Math.min(1, f.age * 3, (f.x - 30) / 30, (930 - f.x) / 30));
    for (const e of this.eels) this.drawEel(ctx, e);

    // line, lure and whatever is on it
    ctx.strokeStyle = 'rgba(235,245,255,.8)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(ln.tx, ln.ty); ctx.lineTo(ln.x, ln.y); ctx.stroke();
    if (ln.fish) this.drawFish(ctx, ln.fish, ln.x, ln.y + ln.fish.r, -Math.PI / 2 + Math.sin(t * 20) * 0.22, 1);
    else {
      ctx.strokeStyle = '#e9edff'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(ln.x - 2.6, ln.y + 4, 2.6, 0, Math.PI); ctx.stroke();
      glow(ctx, ln.x, ln.y, 13, '255,93,143', 0.7);
      disc(ctx, ln.x, ln.y, 2.6, '#ff8fb0');
    }

    // water surface
    ctx.fillStyle = 'rgba(150,225,255,.1)'; ctx.fillRect(26, wy, 908, 7);
    ctx.strokeStyle = 'rgba(200,244,255,.75)'; ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let x = 26; x <= 934; x += 12) {
      const y = wy + Math.sin(x * 0.045 + t * 2.2) * 1.5 + Math.sin(x * 0.11 - t * 1.4) * 0.8;
      if (x === 26) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();

    c.draw(ctx);
    if (!c.hidden) {      // the rod, bending under a catch
      const bx = c.cx + c.face * 23, by = c.y + 22;      // held in a front paw, clear of her face
      ctx.strokeStyle = '#e2bd86'; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(bx, by);
      ctx.quadraticCurveTo(lerp(bx, ln.tx, 0.75), ln.ty - (ln.fish ? 8 : 2), ln.tx, ln.ty); ctx.stroke();
      disc(ctx, bx + c.face * 3, by - 4, 2.6, '#ff5d8f');
    }
    g.fx.draw(ctx);
    g.drawFloaters(ctx);

    if (this.zapT > 0 && this.bolt) {       // the shock races up the line
      const b = this.bolt, a = this.zapT / 0.4;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter'; ctx.lineJoin = 'round';
      for (const [w, col] of [[6, `rgba(244,255,122,${0.35 * a})`], [2.2, `rgba(255,255,235,${a})`]]) {
        ctx.strokeStyle = col; ctx.lineWidth = w;
        ctx.beginPath(); ctx.moveTo(b.x1, b.y1);
        for (let i = 1; i < 9; i++) ctx.lineTo(lerp(b.x1, b.x0, i / 9) + rand(-9, 9), lerp(b.y1, b.y0, i / 9) + rand(-4, 4));
        ctx.lineTo(b.x0, b.y0); ctx.lineTo(c.cx, c.cy);
        ctx.stroke();
      }
      ctx.restore();
      glow(ctx, c.cx, c.cy, 60, '244,255,122', 0.5 * a);
    }

    if (this.state === 'play' && g.state === 'play' && !this.cast) pill(ctx, 'HOLD  ↓  TO FISH', c.cx, c.y - 46 + Math.sin(t * 6) * 2.5);
  }
}
