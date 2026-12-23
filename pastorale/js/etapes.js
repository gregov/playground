'use strict';
/* La Pastorale des santons: the title, the path to the creche and its eight steps.
 *
 * Each step is a plain object (def) wrapped by Etape(): a card with its name, the characters' introduction, the
 * little game until def.gagne() says it is won, a short celebration, the characters' last words, then back to the
 * path. A step cannot be lost: nothing runs out, and a miss only means trying again. */

const PENTA = [523, 587, 659, 784, 880, 1047, 1175, 1319];

// ------------------------------------------------------------------ the frame of a step
function Etape(id, n, def) {
  return {
    id, n, def,
    enter() {
      this.phase = 'carte';
      this.t = 0;
      def.init();
      Son.musique(def.musique || 'jeu');
    },
    update(dt) {
      this.t += dt;
      if (this.phase === 'carte' && this.t > 1.8) {
        this.phase = 'intro';
        Dialogue.dire(def.intro, () => { this.phase = 'play'; this.t = 0; if (def.onPlay) def.onPlay(); });
      } else if (this.phase === 'play') {
        def.update(dt);
        if (def.gagne()) {
          this.phase = 'bravo';
          this.t = 0;
          Son.victoire();
          etincelles(W / 2, H / 2 - 80, 40);
          if (def.onWin) def.onWin();
        }
      } else if (this.phase === 'bravo') {
        def.update(dt);
        if (this.t > 1.8) {
          this.phase = 'fin';
          Dialogue.dire(def.fin, () => {
            Partie.finir(id);
            if (def.finish) def.finish(); else aller(Chemin);
          });
        }
      }
    },
    draw() {
      background(def.bg);
      def.draw();
      if (this.phase === 'carte') {
        const a = Math.min(1, this.t * 3, (1.8 - this.t) * 3);
        ctx.save();
        ctx.globalAlpha = Math.max(0, a);
        ctx.fillStyle = 'rgba(10,15,40,.6)';
        ctx.fillRect(0, 0, W, H);
        sprite(def.guide, W / 2, 330, 210);
        label(T('etape') + ' ' + n, W / 2, 400, 40, '#fff6e0');
        label(T('titre-' + id), W / 2, 465, 64, '#ffd76a');
        ctx.restore();
      }
    },
    tap(x, y) { if (this.phase === 'play' && def.tap) def.tap(x, y); },
    move(x, y) { if (def.move) def.move(x, y); },
    key(k) { if (this.phase === 'play' && def.key) def.key(k); },
  };
}

// ------------------------------------------------------------------ 1. the angel wakes the village
const annonce = {
  bg: 'bg-titre', guide: 'ange', musique: 'annonce',
  intro: ['annonce-1', 'annonce-2', 'annonce-3'], fin: ['annonce-fin'],
  BIG: [1030, 160],
  SPOTS: [[170, 110], [330, 230], [480, 100], [620, 200], [770, 90], [880, 260], [560, 330]],
  init() {
    this.stars = this.SPOTS.map(([x, y]) => ({ x, y, fly: false, gone: false, t: 0, ph: rnd(0, 6) }));
    this.lit = 0;
    this.tapped = 0;
  },
  update(dt) {
    for (const s of this.stars) {
      if (!s.fly || s.gone) continue;
      s.t += dt * 1.1;
      if (Math.random() < 0.5) etincelles(this.pos(s)[0], this.pos(s)[1], 1);
      if (s.t >= 1) {
        s.gone = true;
        this.lit++;
        Son.chime(PENTA[this.lit % PENTA.length]);
        etincelles(this.BIG[0], this.BIG[1], 18);
      }
    }
  },
  pos(s) {
    if (!s.fly) return [s.x, s.y];
    const k = ease(Math.min(1, s.t));
    return [s.x + (this.BIG[0] - s.x) * k, s.y + (this.BIG[1] - s.y) * k - Math.sin(k * Math.PI) * 80];
  },
  tap(x, y) {
    let best = null;
    for (const s of this.stars) if (!s.fly && dist(x, y, s.x, s.y) < 75) best = s;
    if (!best) return;
    best.fly = true;
    Son.note(PENTA[this.tapped++]);
    bravo(best.x, best.y + 60);
  },
  gagne() { return this.lit >= this.stars.length; },
  draw() {
    const [bx, by] = this.BIG;
    glow(bx, by, 70 + this.lit * 22 + Math.sin(temps * 3) * 8, '255,220,130', 0.5 + this.lit * 0.07);
    for (const s of this.stars) {
      if (s.gone) continue;
      const [x, y] = this.pos(s);
      const tw = 1 + Math.sin(temps * 4 + s.ph) * 0.18;
      glow(x, y, 45 * tw, '255,230,160', 0.7);
      sprite('etoile', x, y + 28 * tw, 56 * tw, { rot: Math.sin(temps + s.ph) * 0.2 });
    }
    sprite('ange', 210 + Math.sin(temps) * 25, 560 + Math.sin(temps * 2) * 14, 290);
    counter('etoile', this.lit, this.stars.length);
  },
};

// ------------------------------------------------------------------ 2. the shepherd's sheep
const berger = {
  bg: 'bg-bergerie', guide: 'berger', musique: 'berger',
  intro: ['berger-1', 'berger-2'], fin: ['berger-fin'],
  PEN: [[1000, 505], [1070, 500], [1140, 495], [1205, 495], [1030, 527], [1110, 524]],
  init() {
    this.sheep = [];
    for (let i = 0; i < 6; i++) {
      const x = rnd(120, 760), y = rnd(540, 690);
      this.sheep.push({ x, y, tx: x, ty: y, wait: rnd(0, 2), state: 'wander', t: 0, flip: Math.random() < 0.5 });
    }
    this.penned = 0;
  },
  update(dt) {
    for (const s of this.sheep) {
      if (s.state === 'wander') {
        const d = dist(s.x, s.y, s.tx, s.ty);
        if (d < 4) {
          s.wait -= dt;
          if (s.wait <= 0) { s.tx = rnd(110, 770); s.ty = rnd(540, 695); s.wait = rnd(0.8, 2.5); }
        } else {
          s.x += (s.tx - s.x) / d * 45 * dt;
          s.y += (s.ty - s.y) / d * 45 * dt;
          s.flip = s.tx < s.x;
        }
      } else if (s.state === 'jump') {
        s.t += dt / 0.9;
        if (s.t >= 1) { s.state = 'pen'; s.x = s.to[0]; s.y = s.to[1]; s.flip = false; }
      }
    }
  },
  where(s) {
    if (s.state !== 'jump') return [s.x, s.y];
    const k = Math.min(1, s.t);
    return [s.from[0] + (s.to[0] - s.from[0]) * k, s.from[1] + (s.to[1] - s.from[1]) * k - Math.sin(k * Math.PI) * 200];
  },
  tap(x, y) {
    let hit = null;
    for (const s of this.sheep) {
      if (s.state !== 'wander') continue;
      if (Math.abs(x - s.x) < 70 && y > s.y - 100 && y < s.y + 15 && (!hit || s.y > hit.y)) hit = s;
    }
    if (!hit) return;
    hit.state = 'jump';
    hit.t = 0;
    hit.from = [hit.x, hit.y];
    hit.to = this.PEN[this.penned++];
    hit.flip = false;
    Son.bee();
    bravo(hit.x, hit.y - 120);
  },
  gagne() { return this.sheep.every(s => s.state === 'pen'); },
  draw() {
    sprite('berger', 850, 712, 250);
    const order = this.sheep.slice().sort((a, b) => a.y - b.y);
    for (const s of order) {
      const [x, y] = this.where(s);
      const h = s.state === 'wander' ? 90 : 72;
      const bob = s.state === 'wander' && dist(s.x, s.y, s.tx, s.ty) > 4 ? Math.abs(Math.sin(temps * 8 + s.x)) * 4 : 0;
      sprite(s.state === 'jump' ? 'mouton-saut' : 'mouton', x, y - bob, h, { flip: s.flip });
    }
    counter('mouton', this.sheep.filter(s => s.state === 'pen').length, this.sheep.length);
  },
};

// ------------------------------------------------------------------ 3. the miller's flour
const meunier = {
  bg: 'bg-moulin', guide: 'meunier', musique: 'meunier',
  intro: ['meunier-1', 'meunier-2'], fin: ['meunier-fin'],
  GOAL: 8, BED: 620,
  init() {
    this.cart = W / 2;
    this.target = W / 2;
    this.sacks = [];
    this.caught = 0;
    this.wait = 0.8;
  },
  move(x) { this.target = x; },
  key(k) {
    if (k === 'ArrowLeft') this.target = this.cart - 160;
    if (k === 'ArrowRight') this.target = this.cart + 160;
  },
  update(dt) {
    if (held.ArrowLeft) this.target = this.cart - 60;
    if (held.ArrowRight) this.target = this.cart + 60;
    this.target = clamp(this.target, 120, W - 120);
    this.cart += (this.target - this.cart) * Math.min(1, dt * 9);

    const falling = this.sacks.filter(s => s.state === 'fall').length;
    this.wait -= dt;
    if (this.caught < this.GOAL && this.wait <= 0 && falling < (this.caught >= 4 ? 2 : 1)) {
      this.sacks.push({ x: rnd(150, W - 150), y: -70, v: rnd(140, 180), rot: rnd(-1, 1), state: 'fall', t: 0 });
      this.wait = 1.1;
    }
    for (const s of this.sacks) {
      if (s.state === 'fall') {
        const before = s.y;
        s.y += s.v * dt;
        s.rot += dt;
        if (before < this.BED && s.y >= this.BED && Math.abs(s.x - this.cart - 30) < 105) {
          s.state = 'caught';
          this.caught++;
          Son.pop();
          bravo(this.cart + 30, this.BED - 110);
          etincelles(s.x, this.BED, 10, '255,255,255');
        } else if (s.y > 700) {
          s.state = 'miss';
          Son.boum();
          etincelles(s.x, 700, 16, '240,240,240');
        }
      } else if (s.state === 'miss') s.t += dt;
    }
    this.sacks = this.sacks.filter(s => s.state !== 'caught' && !(s.state === 'miss' && s.t > 0.6));
  },
  gagne() { return this.caught >= this.GOAL; },
  draw() {
    sprite('meunier', 585, 470, 165, { rot: Math.sin(temps * 2) * 0.03 });
    for (const s of this.sacks) {
      const a = s.state === 'miss' ? 1 - s.t / 0.6 : 1;
      sprite('sac', s.x, s.y + 40, 80, { rot: s.state === 'fall' ? Math.sin(s.rot) * 0.4 : 0, alpha: a });
    }
    // the cart, with what it already holds piled up in it
    const n = Math.min(this.caught, this.GOAL);
    for (let i = 0; i < n; i++) {
      const col = i % 4, row = Math.floor(i / 4);
      sprite('sac', this.cart - 20 + col * 32 + row * 16, this.BED - 2 - row * 26, 52);
    }
    sprite('charrette', this.cart, 712, 140);
    counter('sac', this.caught, this.GOAL);
  },
};

// ------------------------------------------------------------------ 4. the fishwife's fish
const poissonniere = {
  bg: 'bg-port', guide: 'poissonniere', musique: 'port',
  intro: ['poissonniere-1', 'poissonniere-2'], fin: ['poissonniere-fin'],
  GOAL: 8, BASKET: [90, 470], G: 470,
  init() {
    this.fish = [];
    this.caught = 0;
    this.wait = 0.6;
  },
  update(dt) {
    this.wait -= dt;
    const air = this.fish.filter(f => f.state === 'air').length;
    if (this.caught < this.GOAL && this.wait <= 0 && air < 2) {
      this.fish.push({
        x: rnd(420, 1150), y: 770, vx: rnd(-70, 70), vy: -rnd(560, 610),
        kind: Math.random() < 0.5 ? 'poisson' : 'rouget', state: 'air', t: 0, wet: false,
      });
      this.wait = rnd(1.2, 1.8);
    }
    for (const f of this.fish) {
      if (f.state === 'air') {
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        f.vy += this.G * dt;
        if (!f.wet && f.y < 700) { f.wet = true; Son.plouf(); etincelles(f.x, 705, 10, '160,210,255'); }
        if (f.vy > 0 && f.y > 780) f.state = 'gone';
      } else if (f.state === 'caught') {
        f.t += dt / 0.7;
        if (f.t >= 1) { f.state = 'gone'; etincelles(this.BASKET[0], this.BASKET[1], 8); }
      }
    }
    this.fish = this.fish.filter(f => f.state !== 'gone');
  },
  tap(x, y) {
    for (const f of this.fish) {
      if (f.state === 'air' && dist(x, y, f.x, f.y) < 85) {
        f.state = 'caught';
        f.t = 0;
        f.from = [f.x, f.y];
        this.caught++;
        Son.pop();
        bravo(f.x, f.y - 60);
        return;
      }
    }
  },
  gagne() { return this.caught >= this.GOAL; },
  draw() {
    sprite('poissonniere', 85, 580, 240);
    for (const f of this.fish) {
      let x = f.x, y = f.y, rot, flip = f.vx < 0, h = 58;
      if (f.state === 'caught') {
        const k = ease(f.t);
        x = f.from[0] + (this.BASKET[0] - f.from[0]) * k;
        y = f.from[1] + (this.BASKET[1] - f.from[1]) * k - Math.sin(k * Math.PI) * 120;
        rot = f.t * 8;
        h = 58 - 20 * k;
      } else {
        rot = Math.atan2(f.vy, Math.abs(f.vx) + 200) * (flip ? -1 : 1);
      }
      sprite(f.kind, x, y + h / 2, h, { rot, flip });
    }
    counter('poisson', this.caught, this.GOAL);
  },
};

// ------------------------------------------------------------------ 5. hide and seek with Pistachie
const pistachie = {
  bg: 'bg-place', guide: 'pistachie', musique: 'pistachie',
  intro: ['pistachie-1', 'pistachie-2', 'pistachie-3'], fin: ['pistachie-fin'],
  ROUNDS: 3, TALL: 240,
  init() {
    this.things = [
      { name: 'tonneau', x: 190, y: 690, h: 150 },
      { name: 'buisson', x: 430, y: 700, h: 150 },
      { name: 'foin', x: 690, y: 695, h: 140 },
      { name: 'charrette', x: 950, y: 700, h: 165 },
      { name: 'buisson', x: 1165, y: 700, h: 140, flip: true },
    ];
    for (const o of this.things) o.shake = 0;
    this.round = 0;
    this.at = Math.floor(rnd(0, this.things.length));
    this.found = false;
    this.t = 0;
    this.misses = 0;
  },
  update(dt) {
    this.t += dt;
    for (const o of this.things) o.shake = Math.max(0, o.shake - dt * 2);
    if (this.found && this.t > 2 && this.round < this.ROUNDS) {
      let next;
      do next = Math.floor(rnd(0, this.things.length)); while (next === this.at);
      this.at = next;
      this.found = false;
      this.misses = 0;
    }
  },
  tap(x, y) {
    if (this.found) return;
    for (let i = this.things.length - 1; i >= 0; i--) {
      const o = this.things[i], w = spriteW(o.name, o.h);
      if (Math.abs(x - o.x) > w / 2 + 10 || y < o.y - o.h - 20 || y > o.y + 10) continue;
      if (i === this.at) {
        this.found = true;
        this.t = 0;
        this.round++;
        Son.chime();
        bulle(T('pistachie-trouve'), o.x, o.y - o.h - 170);
      } else {
        o.shake = 1;
        this.misses++;
        Son.oups();
        bulle(T('pistachie-rate'), o.x, o.y - o.h - 30, '#fff6e0', 38);
      }
      return;
    }
  },
  gagne() { return this.round >= this.ROUNDS && this.found && this.t > 1.6; },
  draw() {
    const o = this.things[this.at];
    // Pistachie stands behind his hiding place: only what rises above it shows
    let rise = 0;
    if (this.found) rise = Math.min(1, this.t / 0.35) * 150;          // head and shoulders
    else if (this.misses >= 2) rise = 30 + Math.sin(temps * 3) * 6;  // the tip of his cap, as a hint
    if (rise > 0) {
      ctx.save();
      ctx.beginPath(); ctx.rect(0, 0, W, o.y - 30); ctx.clip();
      const shiver = this.found ? Math.sin(temps * 40) * 3 : 0;
      sprite('pistachie', o.x + shiver, o.y - o.h + this.TALL - rise, this.TALL);
      ctx.restore();
    }
    for (const t of this.things) {
      const rot = Math.sin(temps * 35) * 0.07 * t.shake;
      sprite(t.name, t.x, t.y, t.h, { flip: t.flip, rot });
    }
    counter('pistachie', this.round, this.ROUNDS);
  },
};

// ------------------------------------------------------------------ 6. the drummer's tune
const tambourinaire = {
  bg: 'bg-place', guide: 'tambourinaire',
  intro: ['tambourinaire-1', 'tambourinaire-2'], fin: ['tambourinaire-fin'],
  ROUNDS: 4,
  PADS: [
    { x: 470, color: '#d9443a', f: 523 },
    { x: 650, color: '#f2c230', f: 659 },
    { x: 830, color: '#4caf50', f: 784 },
    { x: 1010, color: '#3d7fd9', f: 1047 },
  ],
  PY: 560, R: 78,
  init() {
    this.seq = [this.any(), this.any()];
    this.round = 0;
    this.phase = 'wait';
    this.timer = 0.8;
    this.step = 0;
    this.lit = this.PADS.map(() => 0);
  },
  any() { return Math.floor(rnd(0, this.PADS.length)); },
  onPlay() { Son.duck(true); },
  onWin() { Son.duck(false); },
  play(i) {
    this.lit[i] = 0.4;
    Son.note(this.PADS[i].f);
  },
  update(dt) {
    this.lit = this.lit.map(v => Math.max(0, v - dt));
    if (this.phase === 'wait' || this.phase === 'ecoute') {
      this.timer -= dt;
      if (this.timer > 0) return;
      if (this.phase === 'wait') { this.phase = 'ecoute'; this.step = 0; }
      if (this.step < this.seq.length) {
        this.play(this.seq[this.step++]);
        Son.noise(0.08, 0.25, 300);                // the tambourin keeps time
        this.timer = 0.7;
      } else {
        this.phase = 'atoi';
        this.step = 0;
      }
    }
  },
  tap(x, y) {
    if (this.phase !== 'atoi') return;
    const i = this.PADS.findIndex(p => dist(x, y, p.x, this.PY) < this.R + 10);
    if (i < 0) return;
    this.play(i);
    if (i !== this.seq[this.step]) {
      Son.oups();
      bulle(T('tambourinaire-encore'), W / 2, 380, '#fff6e0');
      this.phase = 'wait';
      this.timer = 1.4;
      return;
    }
    if (++this.step < this.seq.length) return;
    this.round++;
    Son.chime(1047);
    bravo(W / 2, 380);
    if (this.round < this.ROUNDS) {
      this.seq.push(this.any());
      this.phase = 'wait';
      this.timer = 1.6;
    } else this.phase = 'fini';
  },
  gagne() { return this.phase === 'fini'; },
  draw() {
    const playing = this.lit.some(v => v > 0);
    sprite('tambourinaire', 200, 712, 300, { rot: playing ? Math.sin(temps * 14) * 0.03 : 0 });
    for (let i = 0; i < this.PADS.length; i++) {
      const p = this.PADS[i], on = this.lit[i] > 0;
      const r = this.R * (on ? 1.12 : 1);
      if (on) glow(p.x, this.PY, r * 2, '255,240,180');
      ctx.save();
      ctx.fillStyle = p.color;
      ctx.globalAlpha = on ? 1 : 0.8;
      ctx.lineWidth = 8;
      ctx.strokeStyle = on ? '#fff6e0' : 'rgba(30,20,10,.6)';
      ctx.beginPath(); ctx.arc(p.x, this.PY, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.restore();
      label('\u266A', p.x, this.PY, 70, '#fff6e0');
    }
    if (this.phase === 'ecoute') label(T('tambourinaire-ecoute'), W / 2, 400, 52);
    if (this.phase === 'atoi') label(T('tambourinaire-atoi'), W / 2, 400, 52, '#ffd76a');
    counter('tambourinaire', this.round, this.ROUNDS);
  },
};

// ------------------------------------------------------------------ 7. Bartomieu's lanterns
const PATH = [[190, 705], [430, 660], [700, 610], [640, 495], [800, 460], [930, 430], [1050, 490], [1110, 370]];

const bartomieu = {
  bg: 'bg-chemin', guide: 'bartomieu', musique: 'bartomieu',
  intro: ['bartomieu-1', 'bartomieu-2', 'bartomieu-3'], fin: ['bartomieu-fin'],
  init() {
    this.lamps = PATH.slice(0, 7).map(([x, y]) => ({ x, y, lit: false, shake: 0 }));
    this.next = 0;
    this.misses = 0;
    this.walk = { x: 80, y: 705, tx: 80, ty: 705, right: true };
  },
  size(y) { return 0.35 + 0.65 * clamp((y - 300) / 420, 0, 1); },   // farther up the path is farther away
  update(dt) {
    for (const l of this.lamps) l.shake = Math.max(0, l.shake - dt * 2);
    const w = this.walk, d = dist(w.x, w.y, w.tx, w.ty);
    if (d > 2) {
      const s = Math.min(d, 160 * dt);
      if (Math.abs(w.tx - w.x) > 2) w.right = w.tx > w.x;   // the donkey faces where it goes
      w.x += (w.tx - w.x) / d * s; w.y += (w.ty - w.y) / d * s;
    }
  },
  tap(x, y) {
    for (let i = 0; i < this.lamps.length; i++) {
      const l = this.lamps[i], h = 120 * this.size(l.y);
      if (l.lit || Math.abs(x - l.x) > h * 0.6 || y < l.y - h - 50 || y > l.y + 15) continue;
      if (i === this.next) {
        l.lit = true;
        this.next++;
        this.misses = 0;
        Son.note(PENTA[i]);
        Son.chime(PENTA[i]);
        etincelles(l.x, l.y - h / 2, 14);
        this.walk.tx = l.x + 40 * this.size(l.y);
        this.walk.ty = l.y + 5;
      } else {
        l.shake = 1;
        this.misses++;
        Son.oups();
        bulle(T('bartomieu-cherche') + ' ' + (this.next + 1), l.x, l.y - h - 40, '#fff6e0', 36);
      }
      return;
    }
  },
  gagne() {
    const w = this.walk;
    return this.next >= this.lamps.length && dist(w.x, w.y, w.tx, w.ty) < 3;
  },
  draw() {
    ctx.fillStyle = 'rgba(5,10,35,.5)';
    ctx.fillRect(0, 0, W, H);
    for (const l of this.lamps) if (l.lit) glow(l.x, l.y - 50 * this.size(l.y), 170 * this.size(l.y), '255,190,90', 0.8);
    const w = this.walk, s = this.size(w.y), moving = dist(w.x, w.y, w.tx, w.ty) > 2;
    const hop = moving ? Math.abs(Math.sin(temps * 9)) * 5 : 0;
    sprite('margarido', w.x - 90 * s, w.y - hop, 200 * s, { flip: w.right });   // drawn facing left
    sprite('bartomieu', w.x + 20 * s, w.y + 4 - hop, 210 * s);
    for (let i = 0; i < this.lamps.length; i++) {
      const l = this.lamps[i], sc = this.size(l.y), h = 120 * sc;
      const hint = !l.lit && i === this.next && this.misses >= 2;
      if (hint) glow(l.x, l.y - h / 2, 90 + Math.sin(temps * 6) * 20, '255,255,200', 0.8);
      sprite(l.lit ? 'lanterne-allumee' : 'lanterne', l.x, l.y, h, { rot: Math.sin(temps * 35) * 0.08 * l.shake });
      const r = 26 * Math.max(sc, 0.7);
      ctx.save();
      ctx.fillStyle = l.lit ? '#ffd76a' : '#fff6e0';
      ctx.strokeStyle = '#3b2414'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(l.x, l.y - h - r - 4, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.restore();
      ctx.save();
      ctx.fillStyle = '#3b2414';
      ctx.font = 'bold ' + Math.round(r * 1.4) + 'px "Trebuchet MS", sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), l.x, l.y - h - r - 2);
      ctx.restore();
    }
    counter('lanterne-allumee', this.next, this.lamps.length);
  },
};

// ------------------------------------------------------------------ 8. the creche
const SANTONS = ['ange', 'berger', 'meunier', 'poissonniere', 'pistachie', 'tambourinaire', 'bartomieu', 'margarido'];

const creche = {
  bg: 'bg-creche', guide: 'ange', musique: 'creche',
  intro: ['creche-1', 'creche-2'], fin: ['creche-3', 'creche-4'],
  HOLY: [['boeuf', 300, 560, 150, true], ['ane', 1000, 560, 150], ['joseph', 430, 630, 250], ['marie', 850, 630, 195],
    ['jesus', 640, 525, 190]],
  SPOTS: {
    ange: [640, 330, 150], berger: [200, 640, 215], meunier: [75, 700, 230], poissonniere: [1100, 640, 220],
    pistachie: [1215, 700, 225], tambourinaire: [980, 700, 225], bartomieu: [540, 712, 210], margarido: [745, 712, 200],
  },
  init() {
    this.items = SANTONS.map((name, i) => ({ name, x: 115 + i * 150, y: 712, t: 0, state: 'tray' }));
    this.ravi = 0;
  },
  onWin() { Son.musique('fin'); },
  update(dt) {
    for (const it of this.items) if (it.state === 'go') { it.t += dt / 0.8; if (it.t >= 1) it.state = 'set'; }
    if (this.done()) this.ravi = Math.min(1, this.ravi + dt * 1.5);
    if (this.ravi > 0 && Math.random() < 0.3) etincelles(rnd(100, W - 100), rnd(80, 300), 2);
  },
  done() { return this.items.every(it => it.state === 'set'); },
  tap(x, y) {
    for (const it of this.items) {
      if (it.state !== 'tray' || Math.abs(x - it.x) > 65 || y < it.y - 120 || y > it.y + 10) continue;
      it.state = 'go';
      it.t = 0;
      Son.chime(PENTA[this.items.indexOf(it)]);
      return;
    }
  },
  gagne() { return this.done() && this.ravi >= 1; },
  finish() { $('fin').classList.add('on'); },
  draw() {
    glow(935, 195, 130 + Math.sin(temps * 2) * 15, '255,220,140', 0.6);
    for (const [name, x, y, h, flip] of this.HOLY) sprite(name, x, y, h, { flip });
    glow(640, 470, 130, '255,230,150', 0.4);
    // santons in place, far ones first
    const placed = this.items.filter(it => it.state !== 'tray')
      .sort((a, b) => this.SPOTS[a.name][1] - this.SPOTS[b.name][1]);
    if (this.items.some(it => it.state === 'tray')) {
      const g = ctx.createLinearGradient(0, 590, 0, H);
      g.addColorStop(0, 'rgba(20,12,6,0)'); g.addColorStop(1, 'rgba(20,12,6,.75)');
      ctx.fillStyle = g; ctx.fillRect(0, 590, W, H - 590);
    }
    for (const it of placed) {
      const [sx, sy, sh] = this.SPOTS[it.name];
      const k = it.state === 'set' ? 1 : ease(it.t);
      const x = it.x + (sx - it.x) * k, y = it.y + (sy - it.y) * k - Math.sin(k * Math.PI) * 120;
      const bob = it.name === 'ange' ? Math.sin(temps * 2) * 8 : 0;
      sprite(it.name, x, y + bob, 110 + (sh - 110) * k);
    }
    for (const it of this.items) {
      if (it.state !== 'tray') continue;
      sprite(it.name, it.x, it.y - Math.abs(Math.sin(temps * 3 + it.x)) * 6, 110);
    }
    if (this.ravi > 0) {
      const s = ease(this.ravi);
      sprite('ravi', 330, 715, 250 * s, { rot: Math.sin(temps * 4) * 0.05 });
    }
  },
};

const ETAPES = [annonce, berger, meunier, poissonniere, pistachie, tambourinaire, bartomieu, creche];
const IDS = ['annonce', 'berger', 'meunier', 'poissonniere', 'pistachie', 'tambourinaire', 'bartomieu', 'creche'];

// ------------------------------------------------------------------ the path to the creche
const Chemin = {
  enter() {
    Son.musique('titre');
    Son.duck(false);
    this.t = 0;
  },
  next() { return IDS.findIndex(id => !Partie.done[id]); },
  ready(i) { return i < 7 || IDS.slice(0, 7).every(id => Partie.done[id]); },
  update(dt) { this.t += dt; },
  tap(x, y) {
    for (let i = 0; i < PATH.length; i++) {
      const [px, py] = PATH[i];
      if (dist(x, y, px, py - 55) > 70) continue;
      if (!this.ready(i)) { Son.oups(); bulle(T('chemin-bloque'), W / 2, 200, '#fff6e0', 38); return; }
      Son.pop();
      aller(Etape(IDS[i], i + 1, ETAPES[i]));
      return;
    }
  },
  key(k) {
    const i = this.next();
    if ((k === 'Enter' || k === ' ') && i >= 0) aller(Etape(IDS[i], i + 1, ETAPES[i]));
  },
  draw() {
    background('bg-chemin');
    ctx.fillStyle = 'rgba(5,10,35,.25)';
    ctx.fillRect(0, 0, W, H);
    label(T('chemin-titre'), W / 2, 58, 54, '#ffd76a');
    label(T('chemin-aide'), W / 2, 112, 30);
    const next = this.next();
    for (let i = 0; i < PATH.length; i++) {
      const [x, y] = PATH[i], cy = y - 55, done = Partie.done[IDS[i]];
      const r = 56;
      if (i === next) glow(x, cy, 110 + Math.sin(temps * 4) * 15, '255,230,150', 0.9);
      ctx.save();
      ctx.fillStyle = done ? 'rgba(255,215,106,.9)' : 'rgba(255,246,224,.85)';
      ctx.strokeStyle = i === next ? '#fff' : '#7a2e1c';
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(x, cy, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.clip();
      const who = i === 7 ? 'jesus' : ETAPES[i].guide;
      sprite(who, x, cy + r + (i === 7 ? -14 : 30), i === 7 ? 80 : 120);
      ctx.restore();
      if (!this.ready(i)) { ctx.fillStyle = 'rgba(10,15,40,.55)'; ctx.beginPath(); ctx.arc(x, cy, r, 0, Math.PI * 2); ctx.fill(); }
      ctx.save();
      ctx.fillStyle = '#7a2e1c';
      ctx.beginPath(); ctx.arc(x - r * 0.75, cy - r * 0.75, 20, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      label(done ? '\u2713' : String(i + 1), x - r * 0.75, cy - r * 0.74, done ? 30 : 26, '#fff6e0');
    }
  },
};

// ------------------------------------------------------------------ title
const PARADE = ['berger', 'mouton', 'meunier', 'poissonniere', 'tambourinaire', 'pistachie', 'bartomieu'];
const Titre = {
  enter() { $('titre').classList.add('on'); },
  draw() {
    background('bg-titre');
    glow(1030, 160, 120 + Math.sin(temps * 2) * 15, '255,220,130', 0.7);
    sprite('ange', 1040 + Math.sin(temps) * 20, 330 + Math.sin(temps * 2) * 10, 170);
    for (let i = 0; i < PARADE.length; i++) {
      const x = ((temps * 45 + i * 210) % 1700) - 200;
      const hop = Math.abs(Math.sin(temps * 5 + i)) * 6;
      sprite(PARADE[i], x, 712 - hop, PARADE[i] === 'mouton' ? 80 : 150);
    }
  },
};

// ------------------------------------------------------------------ buttons
function quitterEtape() {
  Dialogue.queue = [];
  Dialogue.done = null;
  $('dialogue').classList.remove('on');
  if (window.speechSynthesis) speechSynthesis.cancel();
}
$('btn-jouer').addEventListener('click', () => {
  $('titre').classList.remove('on');
  Son.ctx();
  aller(Chemin);
});
$('btn-chemin').addEventListener('click', () => {
  if (scene === Titre) return;
  quitterEtape();
  $('fin').classList.remove('on');
  aller(Chemin);
});
$('btn-rejouer').addEventListener('click', () => {
  $('fin').classList.remove('on');
  Partie.reset();
  aller(Chemin);
});
$('btn-fin-chemin').addEventListener('click', () => {
  $('fin').classList.remove('on');
  aller(Chemin);
});
$('btn-musique').setAttribute('aria-pressed', String(Son.on));
$('btn-voix').setAttribute('aria-pressed', String(Voix.on));
$('btn-musique').addEventListener('click', () => $('btn-musique').setAttribute('aria-pressed', String(Son.toggle())));
$('btn-voix').addEventListener('click', () => $('btn-voix').setAttribute('aria-pressed', String(Voix.toggle())));

// ------------------------------------------------------------------ start
resize();
aller(Titre);
requestAnimationFrame(frame);
loadArt(p => { $('btn-jouer').textContent = Math.round(p * 100) + ' %'; }).then(() => {
  const b = $('btn-jouer');
  b.disabled = false;
  b.textContent = Object.keys(Partie.done).length ? 'Continuer' : 'Jouer';
});
