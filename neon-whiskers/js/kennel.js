'use strict';
/* Neon Whiskers — Kibble Heist: raid the bowls at the dog hotel without waking the guests */

const DOG_COATS = [
  { fur: '#e2a55c', dark: '#b0703a', muzzle: '#f6dcb4', bed: '#5b6ee0' },
  { fur: '#8f95ba', dark: '#5c628f', muzzle: '#d9dcf0', bed: '#e0638f' },
  { fur: '#a86a4c', dark: '#70402e', muzzle: '#e8c39f', bed: '#2fb8a6' },
  { fur: '#efe4d6', dark: '#4a3757', muzzle: '#ffffff', bed: '#e08a3c', spots: true },
  { fur: '#5d4f78', dark: '#3a2f50', muzzle: '#cf9560', bed: '#8f6be0' },
];

class KennelRoom extends Room {
  constructor(g) {
    const L = g.level, bowls = Math.min(5, 2 + L);
    super(g, 'dogs', 'Raid the bowls — freeze when a dog wakes', 45 + bowls * 5, bowls);
    this.what = 'Bowls emptied';
    this.R = 128;                 // how far away a waking dog notices movement
    this.solids.push({ x: -60, y: 480, w: W + 120, h: 120 });
    this.bunks = [[40, 372, 250], [670, 372, 250], [345, 268, 270]];
    for (const [x, y, w] of this.bunks) this.oneways.push({ x, y, w, h: 10, oneway: true, nodrop: true });

    this.times = {
      nap: () => rand(4, 7.5) - Math.min(1.5, (L - 1) * 0.35),
      stir: Math.max(0.6, 0.95 - (L - 1) * 0.05),
      awake: () => rand(1.2, 1.6) + Math.min(0.6, (L - 1) * 0.1),
    };
    this.dogs = [[400, 480, -1], [585, 480, 1], [120, 372, 1], [840, 372, -1], [520, 268, -1]].map(([x, y, dir], i) => ({
      x, y, dir, coat: DOG_COATS[i], ph: rand(TAU),
      state: 'sleep', t: 2.4 + ((i * 3) % 5) * 0.9 + rand(1.2), lift: 0,
      zx: x + dir * 30, zy: y - 22,                       // centre of the circle it watches
      bowl: { x: x + dir * 68, y, bites: 4, prog: 0 },
    }));
    this.rings = []; this.eating = false; this.atBowl = null; this.danger = 0;

    this.bg = makeLayer(W, H, (c) => this.paint(c));
    g.cat.reset(14, 480 - g.cat.h);
  }

  inRange(d, pad = 0) {
    const c = this.g.cat;
    return Math.hypot(c.cx - d.zx, c.cy - d.zy) < this.R + pad;
  }

  bark(d) {
    d.state = 'bark'; d.t = 1.1;
    Sound.woof();
    this.g.floater('WOOF!', d.zx, d.zy - 52, '#ff8fab');
    // the racket unsettles the neighbours
    for (const o of this.dogs) {
      if (o !== d && o.state === 'sleep' && Math.hypot(o.x - d.x, o.y - d.y) < 330) o.t = Math.min(o.t, rand(0.8, 1.4));
    }
  }

  update(dt) {
    const g = this.g, c = g.cat, T = this.times;
    const fallV = c.onGround ? 0 : c.vy;
    this.tick(dt);
    const play = this.state === 'play';

    // a heavy landing thumps the boards and disturbs every sleeper in earshot
    if (play && fallV > 480 && c.onGround) {
      this.rings.push({ x: c.cx, y: c.feet, t: 0 });
      Sound.thud();
      let heard = false;
      for (const d of this.dogs) if (d.state === 'sleep' && this.inRange(d, 30)) { d.t = Math.min(d.t, 0.1); heard = true; }
      if (heard) g.floater('THUMP!', c.cx, c.feet + 38, '#ffd166');
    }
    for (let i = this.rings.length - 1; i >= 0; i--) if ((this.rings[i].t += dt) > 0.45) this.rings.splice(i, 1);

    // eating: stand at a bowl and hold ↓ — every crunch shortens its owner's nap
    this.eating = false; this.atBowl = null;
    if (play && c.onGround && c.stun <= 0) {
      for (const d of this.dogs) {
        const b = d.bowl, off = (c.cx - b.x) * d.dir;         // she eats from the side away from the dog
        if (b.bites > 0 && Math.abs(c.feet - b.y) < 2 && off > -4 && off < 42) this.atBowl = d;
      }
    }
    const host = this.atBowl;
    if (host && Input.down.down) {
      const b = host.bowl;
      this.eating = true; c.munch = 1; c.face = -host.dir;
      if (!Input.down.left && !Input.down.right) c.x += (b.x + host.dir * 22 - c.cx) * (1 - Math.exp(-9 * dt));   // settle over the bowl
      if ((b.prog += dt) >= 0.42) {
        b.prog = 0; b.bites--;
        Sound.crunch();
        g.fx.emit(b.x, b.y - 10, 5, { a0: -2.6, a1: -0.5, s0: 40, s1: 120, l0: 0.25, l1: 0.5, z0: 1.5, z1: 2.5, color: ['#c98a4b', '#e8b877'], g: 500 });
        if (host.state === 'sleep') host.t -= 0.5;
        if (b.bites === 0) {
          Sound.collect(this.count);
          g.fx.emit(b.x, b.y - 12, 14, { s0: 40, s1: 170, l0: 0.3, l1: 0.7, z0: 1.5, z1: 3.5, color: [`rgb(${this.rgb})`, '#fff'], glow: true, shape: 'star' });
          this.scoreOne(b.x, b.y - 34, 150);
        } else g.addScore(20, b.x, b.y - 30);
      }
    }

    // the dogs: asleep → stirring (your warning) → awake and watching → asleep again
    const moving = !c.onGround || Math.abs(c.vx) > 14 || this.eating;
    this.danger = 0;
    for (const d of this.dogs) {
      d.t -= dt;
      const near = this.inRange(d);
      if (d.state === 'sleep') {
        if (d.t <= 0 && play) { d.state = 'stir'; d.t = T.stir; if (near) Sound.stir(); }
      } else if (d.state === 'stir') {
        if (d.t <= 0) { d.state = 'awake'; d.t = T.awake(); }
      } else if (d.state === 'awake') {
        if (play && near && moving && g.hurtCat(Math.sign(c.cx - d.x) || 1)) this.bark(d);
        else if (d.t <= 0) { d.state = 'sleep'; d.t = T.nap(); }
      } else if (d.t <= 0) { d.state = 'sleep'; d.t = T.nap(); }

      if (near && d.state === 'stir') this.danger = Math.max(this.danger, 1);
      if (near && d.state === 'awake') this.danger = 2;
      const up = d.state === 'sleep' ? 0 : d.state === 'stir' ? 0.28 : 1;
      d.lift += (up - d.lift) * (1 - Math.exp(-(up > d.lift ? 14 : 5) * dt));
    }
  }

  /* ------------------------------------------------------------ drawing */
  paint(c) {
    c.fillStyle = vgrad(c, 0, 480, ['#131a3c', '#1e2452', '#2a2a5e']); c.fillRect(0, 0, W, 480);
    for (let row = 0, y = 26; y < 400; y += 56, row++) {
      for (let x = 30 + (row % 2) * 40; x < W; x += 80) drawIcon(c, 'paw', x, y, 15, 'rgba(255,255,255,.03)');
    }
    c.fillStyle = 'rgba(8,6,36,.34)'; c.fillRect(0, 404, W, 76);
    c.fillStyle = 'rgba(255,255,255,.08)'; c.fillRect(0, 404, W, 1.5);

    // arched window with the moon in it
    const wx = 150, arch = () => { c.beginPath(); c.moveTo(wx - 56, 236); c.lineTo(wx - 56, 116); c.arc(wx, 116, 56, Math.PI, 0); c.lineTo(wx + 56, 236); c.closePath(); };
    c.save(); arch(); c.clip();
    c.fillStyle = vgrad(c, 60, 236, ['#090a26', '#2a1558', '#7a3a7c']); c.fillRect(wx - 60, 56, 120, 184);
    const r = seeded(41);
    for (let i = 0; i < 26; i++) { c.globalAlpha = 0.3 + r() * 0.7; disc(c, wx - 54 + r() * 108, 64 + r() * 110, 0.5 + r() * 0.8, '#fff'); }
    c.globalAlpha = 1;
    glow(c, wx + 14, 112, 60, '255,236,190', 0.45); disc(c, wx + 14, 112, 19, '#fff3cc');
    c.translate(wx - 60, 0);
    drawSkyline(c, 120, 236, seeded(6), { minW: 18, maxW: 36, minH: 20, maxH: 64, color: '#1a1240', win: ['rgba(255,214,120,.8)'], lit: 0.2, wx: 7, wy: 10, ws: 3, wh: 4 });
    c.restore();
    arch(); c.strokeStyle = '#4a4180'; c.lineWidth = 7; c.stroke();
    c.lineWidth = 3; c.beginPath(); c.moveTo(wx, 60); c.lineTo(wx, 236); c.moveTo(wx - 56, 150); c.lineTo(wx + 56, 150); c.stroke();
    rrect(c, wx - 66, 236, 132, 9, 3, '#5a4f96');
    const beam = c.createLinearGradient(0, 240, 0, 480);
    beam.addColorStop(0, 'rgba(190,200,255,.1)'); beam.addColorStop(1, 'rgba(190,200,255,0)');
    c.fillStyle = beam;
    c.beginPath(); c.moveTo(wx - 56, 240); c.lineTo(wx + 56, 240); c.lineTo(wx + 190, 480); c.lineTo(wx - 20, 480); c.fill();

    // portraits of distinguished guests
    for (const [x, y, w, h, col] of [[380, 88, 54, 66, '#ffd166'], [452, 76, 62, 76, '#ff8fab'], [532, 90, 50, 62, '#6ee7ff']]) {
      rrect(c, x, y, w, h, 4, '#3a2f66');
      rrect(c, x + 5, y + 5, w - 10, h - 10, 2, '#191433');
      disc(c, x + w / 2, y + h * 0.56, w * 0.24, col);                       // a head …
      c.beginPath(); c.ellipse(x + w / 2 - w * 0.25, y + h * 0.5, w * 0.09, h * 0.2, 0.3, 0, TAU); c.fill();       // … and two floppy ears
      c.beginPath(); c.ellipse(x + w / 2 + w * 0.25, y + h * 0.5, w * 0.09, h * 0.2, -0.3, 0, TAU); c.fill();
      disc(c, x + w / 2, y + h * 0.62, w * 0.06, '#191433');
      c.fillStyle = 'rgba(255,255,255,.12)'; c.fillRect(x + 3, y, w - 6, 1.5);
    }

    // floor and rug
    c.fillStyle = vgrad(c, 480, H, ['#41345d', '#221a38']); c.fillRect(0, 480, W, 60);
    c.fillStyle = 'rgba(0,0,0,.2)';
    for (let x = 40; x < W; x += 104) c.fillRect(x, 482, 1.5, 58);
    c.fillStyle = 'rgba(255,255,255,.1)'; c.fillRect(0, 480, W, 1.5);
    c.fillStyle = 'rgba(255,140,210,.2)'; c.beginPath(); c.ellipse(492, 512, 250, 15, 0, 0, TAU); c.fill();
    c.strokeStyle = 'rgba(255,220,240,.2)'; c.lineWidth = 2; c.beginPath(); c.ellipse(492, 512, 216, 10, 0, 0, TAU); c.stroke();

    // bunks on posts, and a loft hung from the ceiling
    this.bunks.forEach(([x, y, w], i) => {
      if (i < 2) {
        c.fillStyle = '#4b3757'; c.fillRect(x + 6, y + 9, 7, 471 - y); c.fillRect(x + w - 13, y + 9, 7, 471 - y);
        c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(x + 11, y + 9, 2, 471 - y); c.fillRect(x + w - 8, y + 9, 2, 471 - y);
        c.fillStyle = '#4b3757'; c.fillRect(x + 6, y + 60, w - 12, 5);
      } else {
        c.strokeStyle = 'rgba(210,205,240,.35)'; c.lineWidth = 1.6; c.setLineDash([4, 3]);
        c.beginPath(); c.moveTo(x + 10, y); c.lineTo(x + 10, 0); c.moveTo(x + w - 10, y); c.lineTo(x + w - 10, 0); c.stroke();
        c.setLineDash([]);
      }
      rrect(c, x - 4, y, w + 8, 11, 4, vgrad(c, y, y + 11, ['#c79a72', '#7d573f']));
      c.fillStyle = 'rgba(255,255,255,.25)'; c.fillRect(x, y, w, 1.5);
    });

    // a cushion for every guest
    for (const d of this.dogs) {
      rrect(c, d.x - 54, d.y - 10, 108, 11, 5.5, d.coat.bed);
      c.fillStyle = 'rgba(255,255,255,.22)'; c.fillRect(d.x - 47, d.y - 10, 94, 1.6);
      c.fillStyle = 'rgba(0,0,20,.22)'; c.fillRect(d.x - 50, d.y - 3, 100, 3);
    }
  }

  drawBowl(ctx, d) {
    const b = d.bowl, x = b.x, y = b.y, full = b.bites > 0;
    if (full) {
      ctx.fillStyle = '#b3743c';
      ctx.beginPath(); ctx.ellipse(x, y - 9, 10.5, 2 + b.bites * 1.5, 0, Math.PI, TAU); ctx.fill();
      for (let i = 0; i < b.bites; i++) disc(ctx, x - 6 + i * 4, y - 10.5 - ((i * 7) % 3) - b.bites, 2, '#dba462');
    }
    ctx.fillStyle = full ? '#eef0ff' : '#9a9cbc';
    ctx.beginPath(); ctx.moveTo(x - 14, y - 9); ctx.lineTo(x + 14, y - 9); ctx.lineTo(x + 10.5, y); ctx.lineTo(x - 10.5, y); ctx.closePath(); ctx.fill();
    rrect(ctx, x - 15.5, y - 10.5, 31, 3, 1.5, full ? d.coat.bed : '#6c6e94');
    drawIcon(ctx, 'dogs', x, y - 3.6, 10, full ? d.coat.bed : '#6c6e94');
    if (this.atBowl === d) {
      for (let i = 0; i < 4; i++) disc(ctx, x - 9 + i * 6, y - 26, 2, i < b.bites ? '#ffd166' : 'rgba(255,255,255,.22)');
    }
  }

  drawWatch(ctx, d) {
    if (d.state === 'sleep') return;
    const t = this.t, stir = d.state === 'stir';
    const rgb = d.state === 'bark' ? '255,80,110' : stir ? '255,236,170' : '255,196,90';
    if (!stir) glow(ctx, d.zx, d.zy, this.R, rgb, 0.22);
    ctx.save();
    ctx.strokeStyle = `rgba(${rgb},${stir ? 0.35 + 0.3 * Math.sin(t * 18) : 0.6})`; ctx.lineWidth = 1.5;
    ctx.setLineDash(stir ? [3, 8] : [10, 6]); ctx.lineDashOffset = -t * 22;
    ctx.beginPath(); ctx.arc(d.zx, d.zy, this.R, 0, TAU); ctx.stroke();
    ctx.restore();
  }

  drawDog(ctx, d) {
    const t = this.t, k = d.coat, l = d.lift, c = this.g.cat;
    const asleep = d.state === 'sleep', bark = d.state === 'bark';
    const breath = Math.sin(t * 1.7 + d.ph) * (asleep ? 1.3 : 0.4);
    const hx = lerp(37, 30, l), hy = lerp(-11, -37, l) + (bark ? Math.sin(t * 26) * 1.5 : 0);

    ctx.save();
    ctx.translate(d.x, d.y - 9); ctx.scale(d.dir, 1);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';

    ctx.strokeStyle = k.dark; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(-36, -9); ctx.quadraticCurveTo(-50, -8 + (bark ? Math.sin(t * 30) * 5 : 0), -46, -1); ctx.stroke();

    ctx.fillStyle = k.fur;
    ctx.beginPath(); ctx.ellipse(-4, -15 - breath * 0.5, 36, 15 + breath, 0, 0, TAU); ctx.fill();
    disc(ctx, -23, -15 - breath * 0.3, 16);
    if (k.spots) { ctx.fillStyle = k.dark; for (const [sx, sy, sr] of [[-20, -22, 4.5], [-6, -12, 3.5], [8, -23, 4], [-30, -10, 3]]) disc(ctx, sx, sy, sr); }
    rrect(ctx, -36, -7, 22, 7, 3.5, k.dark);
    rrect(ctx, 12, -7, 30, 7, 3.5, k.muzzle);

    ctx.strokeStyle = k.fur; ctx.lineWidth = 21;
    ctx.beginPath(); ctx.moveTo(18, -15); ctx.lineTo(hx - 5, hy + 4); ctx.stroke();
    disc(ctx, hx, hy, 13.5, k.fur);
    if (bark) {
      const open = 3 + Math.abs(Math.sin(t * 13)) * 6;
      ctx.fillStyle = '#6d1b38'; ctx.beginPath(); ctx.moveTo(hx + 3, hy + 5); ctx.lineTo(hx + 20, hy + 5); ctx.lineTo(hx + 16, hy + 7 + open); ctx.lineTo(hx + 4, hy + 8 + open * 0.6); ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = k.muzzle; ctx.beginPath(); ctx.ellipse(hx + 11, hy + 3.5, 9.5, 6.6, 0, 0, TAU); ctx.fill();
    disc(ctx, hx + 19, hy + 0.5, 3.1, '#2a1c30');

    // floppy ear: it twitches while the dog is stirring
    ctx.save();
    ctx.translate(hx - 5, hy - 8); ctx.rotate(0.35 - l * 0.25 + (d.state === 'stir' ? Math.sin(t * 34) * 0.28 : 0));
    ctx.fillStyle = k.dark; ctx.beginPath(); ctx.ellipse(0, 9, 6, 11.5, 0, 0, TAU); ctx.fill();
    ctx.restore();

    const ex = hx + 4.5, ey = hy - 3.5;
    if (asleep) {
      ctx.strokeStyle = '#2a1c30'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(ex - 3, ey); ctx.quadraticCurveTo(ex, ey + 2.6, ex + 3, ey); ctx.stroke();
    } else {
      const open = d.state === 'stir' ? 0.4 : 1;
      const dx = (c.cx - d.x) * d.dir - hx, dy = c.cy - (d.y - 9 + hy), n = Math.hypot(dx, dy) || 1;
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.ellipse(ex, ey, 3.8, 3.8 * open, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#1b1530'; ctx.beginPath(); ctx.ellipse(ex + (dx / n) * 1.5, ey + (dy / n) * 1.2 * open, 2, 2 * open, 0, 0, TAU); ctx.fill();
      if (bark) { ctx.strokeStyle = '#2a1c30'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(ex - 5, ey - 7); ctx.lineTo(ex + 4, ey - 4.5); ctx.stroke(); }
    }
    ctx.strokeStyle = k.bed; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(hx - 12, hy + 8); ctx.quadraticCurveTo(hx - 8, hy + 13, hx - 1, hy + 13.5); ctx.stroke();
    ctx.restore();

    // what the dog is up to, spelled out above its head
    const wx = d.x + d.dir * hx, wy = d.y - 9 + hy;
    if (asleep) {
      for (let i = 0; i < 3; i++) {
        const q = (t * 0.45 + i / 3 + d.ph) % 1;
        ctx.globalAlpha = Math.sin(Math.PI * q) * 0.85;
        label(ctx, 'z', wx + d.dir * (2 + q * 16), wy - 16 - q * 30, 9 + q * 8, '#bfe3ff', 'center', 800);
      }
      ctx.globalAlpha = 1;
    } else if (d.state !== 'awake') {
      const ch = bark ? '!' : '?', y = wy - 30 + Math.sin(t * 9) * 2;
      ctx.font = '900 22px "Avenir Next", "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(10,8,30,.9)'; ctx.strokeText(ch, wx, y);
      ctx.fillStyle = bark ? '#ff5d8f' : '#ffd166'; ctx.fillText(ch, wx, y);
    }
  }

  draw(ctx) {
    const g = this.g, c = g.cat, t = this.t;
    blit(ctx, this.bg);
    const flick = Math.sin(t * 21) > 0.96 ? 0.5 : 1;
    glow(ctx, 800, 104, 170, this.rgb, 0.1 * flick);
    neonText(ctx, 'PAWS INN', 800, 96, 30, this.rgb, flick);
    spaced(ctx, 3);
    label(ctx, 'QUIET HOURS  ·  ZZZ', 802, 128, 9, 'rgba(140,230,255,.85)', 'center', 800);
    spaced(ctx, 0);

    for (const d of this.dogs) this.drawWatch(ctx, d);
    for (const d of this.dogs) { this.drawBowl(ctx, d); this.drawDog(ctx, d); }
    for (const r of this.rings) {
      const k = r.t / 0.45;
      ctx.strokeStyle = `rgba(255,209,102,${0.7 * (1 - k)})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(r.x, r.y, 14 + k * 110, 3 + k * 12, 0, 0, TAU); ctx.stroke();
    }
    this.finish(ctx);

    if (this.state !== 'play' || g.state !== 'play') return;
    const y = c.y - 46 + Math.sin(t * 6) * 2.5;
    if (this.danger === 2) pill(ctx, 'HOLD STILL', c.cx, y, true, '#ff8fab');
    else if (this.danger === 1) { if (Math.sin(t * 20) > -0.4) pill(ctx, 'FREEZE!', c.cx, y); }
    else if (this.atBowl && !this.eating) pill(ctx, 'HOLD  ↓  TO EAT', c.cx, y);
  }
}
