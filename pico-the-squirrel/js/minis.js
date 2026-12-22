'use strict';
/* Pico the Squirrel — the secret passages: three little games hidden inside the trees.
 * Whoever wins one gets all of Pico's lives back. Each is played in a field of FIELD.w by FIELD.h
 * in the middle of the window, under a strip that says how it is going. */

const FIELD = { w: 520, h: 372, top: 24 };            // top: the height of that strip
const BY_TOUCH = matchMedia('(hover: none)').matches;
const MINIS = {};
let mini = null;      // the one being played: { door, game, s: its state, phase: in, intro, play, won, lost or out, t }

/* ------------------------------------------------------------------ going in, playing, and coming out again */
const IRIS = 0.45, FADE = 0.2;                        // seconds: the forest closing to a dot, and the game fading away

function enterMini(door) {
  mini = { door, game: MINIS[door.mini], s: null, phase: 'in', t: 0, gave: 0 };
  hush();
  Sound.door();
  Input.fire = Input.pressed = false;
  Input.taps.length = 0;
}

/** Is the picture the inside of the tree right now (and not the forest, closing or opening around the door)? */
const insideMini = () => mini && mini.phase !== 'in' && !(mini.phase === 'out' && mini.t >= FADE);

const fieldAt = () => ({ x: (view.ww - FIELD.w) / 2, y: Math.max(64, (view.wh - FIELD.h) / 2 + 10) });

function stepMini(dt) {
  const m = mini, go = Input.fire || Input.pressed || Input.taps.length > 0;
  m.t += dt;
  if (m.phase === 'in') {
    if (m.t >= IRIS) { m.phase = 'intro'; m.t = 0; m.s = m.game.start(); }
  } else if (m.phase === 'intro') {
    if (m.t > 0.4 && go) { m.phase = 'play'; m.t = 0; Sound.click(); }
  } else if (m.phase === 'play') {
    const f = fieldAt();
    m.game.step(m.s, {
      dx: Input.dir, dy: (Input.down ? 1 : 0) - (Input.up ? 1 : 0),       // which way
      fire: Input.fire, go,                                               // "this one", and any press at all
      taps: Input.taps.map((p) => ({ x: p.x - f.x, y: p.y - f.y })),
    }, dt);
    if (m.s.result) {
      m.phase = m.s.result; m.t = 0;
      if (m.phase === 'won') Sound.miniWon(); else Sound.miniLost();
      if (m.phase === 'won') {              // the prize: every life back, and a handful of hazelnuts
        m.gave = 3 - game.lives;
        game.lives = 3; game.nuts += 10;
        m.door.won = true;
      }
    }
  } else if (m.phase === 'won' || m.phase === 'lost') {
    if (m.t > 4 || (m.t > 1 && go)) { m.phase = 'out'; m.t = 0; Sound.away(); }
  } else if (m.t >= FADE + IRIS) {
    mini = null;
  }
  Input.fire = Input.pressed = false;
  Input.taps.length = 0;
}

function write(text, x, y, size, color = '#fffdf3', align = 'center') {
  ctx.font = `900 ${size}px ${ROUND_FONT}`; ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.lineWidth = Math.max(3, size * 0.22); ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(25,14,8,.85)';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color; ctx.fillText(text, x, y);
}

/** A dark board across the middle of the field, with a few lines of writing on it. */
function board(title, lines, foot, color) {
  const h = 92 + lines.length * 22, y = (FIELD.h - h) / 2 + 8;
  ctx.fillStyle = 'rgba(22,12,7,.86)'; ctx.strokeStyle = WOOD; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.roundRect(60, y, FIELD.w - 120, h, 18); ctx.fill(); ctx.stroke();
  write(title, FIELD.w / 2, y + 36, 30, color);
  lines.forEach((line, i) => write(line, FIELD.w / 2, y + 70 + i * 22, 13.5));
  if (foot) { ctx.globalAlpha = 0.6 + 0.4 * Math.sin(clock * 5); write(foot, FIELD.w / 2, y + h - 20, 13, '#b6e36d'); ctx.globalAlpha = 1; }
}

function drawMini() {
  const m = mini, k = view.dpr * view.scale, f = fieldAt();
  ctx.setTransform(k, 0, 0, k, 0, 0);

  // the inside of the tree: dark, warm wood with the rings of its years, and fireflies
  const cx = view.ww / 2, cy = view.wh / 2, far = Math.hypot(cx, cy);
  const wood = ctx.createRadialGradient(cx, cy, 40, cx, cy, far);
  wood.addColorStop(0, '#6f4d36'); wood.addColorStop(1, '#2b1a12');
  ctx.fillStyle = wood;
  ctx.fillRect(0, 0, view.ww, view.wh);
  ctx.strokeStyle = 'rgba(30,16,8,.3)'; ctx.lineWidth = 3;
  for (let r = 80; r < far; r += 48) { ctx.beginPath(); ctx.ellipse(cx + Math.sin(r) * 9, cy, r * 1.25, r * 0.92, 0, 0, TAU); ctx.stroke(); }
  drawMotes('#ffe9a0');

  // the field, in a wooden frame
  ctx.fillStyle = '#1f130d'; ctx.strokeStyle = WOOD; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.roundRect(f.x - 9, f.y - 9, FIELD.w + 18, FIELD.h + 18, 16); ctx.fill(); ctx.stroke();
  ctx.save();
  ctx.translate(f.x, f.y);
  ctx.beginPath(); ctx.rect(-4, -4, FIELD.w + 8, FIELD.h + 8); ctx.clip();
  m.game.draw(m.s);
  write(m.game.name, 6, 11, 13, '#f7a83e', 'left');
  write(m.game.status(m.s), FIELD.w - 6, 11, 12, '#fffdf3', 'right');

  if (m.phase === 'intro') board(m.game.name, m.game.how, BY_TOUCH ? 'Tap to start' : 'Press Space to start', '#f7a83e');
  else if (m.phase === 'won' || (m.phase === 'out' && m.s.result === 'won')) {
    const lives = m.gave ? `${m.gave === 3 ? 'All three lives' : m.gave === 2 ? 'Two lives' : 'One life'} back, and 10 hazelnuts!` : 'Ten hazelnuts for Pico!';
    board('You won!', [lives], '', '#ffd95e');
  } else if (m.phase === 'lost' || m.phase === 'out') {
    board('Not this time', ['The passage stays open: Pico can try again.'], '', '#ffb3a0');
  }
  ctx.restore();

  const dark = m.phase === 'intro' ? 1 - m.t / 0.3 : m.phase === 'out' ? m.t / FADE : 0;      // in from black, out to black
  if (dark > 0) { ctx.fillStyle = `rgba(18,10,6,${Math.min(1, dark)})`; ctx.fillRect(0, 0, view.ww, view.wh); }
}

/** The forest closing to a dot around the door as Pico goes in, and opening again as he comes out. */
function drawIris() {
  const m = mini, open = m.phase === 'in' ? 1 - m.t / IRIS : (m.t - FADE) / IRIS;
  const r = ease(clamp(open, 0, 1)) * Math.hypot(view.ww, view.wh);
  ctx.fillStyle = 'rgb(18,10,6)';
  ctx.beginPath();
  ctx.rect(0, 0, view.ww, view.wh);
  ctx.arc(m.door.x - cam.x, m.door.y - 23 - cam.y, r, 0, TAU, true);
  ctx.fill('evenodd');
}

/* ------------------------------------------------------------------ Nut Pairs: find the two of each hazelnut */
const CARD = { w: 84, h: 98 };

MINIS.memory = {
  name: 'Nut Pairs',
  how: [BY_TOUCH ? 'Tap two cards to turn them over.' : 'Arrows to choose a card, Space to turn it over.', 'Find all six pairs before the misses run out.'],
  status: (s) => `Misses left: ${s.misses}`,

  start() {
    const kinds = ['nut', 'speed', 'big', 'shield', 'jump', 'swim'], deck = [...kinds, ...kinds];
    for (let i = deck.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [deck[i], deck[j]] = [deck[j], deck[i]]; }
    return {
      cards: deck.map((kind, i) => ({ kind, x: 59 + (i % 4) * 106, y: FIELD.top + 14 + ((i / 4) | 0) * 110, face: 0, open: false, done: false })),
      cur: 0, picked: [], wait: 0, misses: 9, pairs: 0, joy: 0, pdx: 0, pdy: 0, result: null,
    };
  },

  step(s, key, dt) {
    for (const c of s.cards) c.face = approach(c.face, c.open || c.done ? 1 : 0, dt * 5.5);
    s.joy = Math.max(0, s.joy - dt);
    if (s.wait > 0) {                       // two cards are up: a moment to look at them
      s.wait -= dt;
      if (s.wait > 0) return;
      const [a, b] = s.picked;
      if (a.kind === b.kind) { a.done = b.done = true; s.pairs++; s.joy = 0.7; Sound.pair(); }
      else { a.open = b.open = false; s.misses--; Sound.miss(); }
      s.picked = [];
      if (s.pairs === 6) s.result = 'won'; else if (s.misses <= 0) s.result = 'lost';
      return;
    }
    // choose a card with the arrows and Space, or by tapping it
    if (key.dx && !s.pdx) s.cur = s.cur - s.cur % 4 + (s.cur % 4 + key.dx + 4) % 4;
    if (key.dy && !s.pdy) s.cur = (s.cur + key.dy * 4 + 12) % 12;
    s.pdx = key.dx; s.pdy = key.dy;
    let pick = key.fire ? s.cur : -1;
    for (const t of key.taps) {
      const i = s.cards.findIndex((c) => t.x >= c.x && t.x <= c.x + CARD.w && t.y >= c.y && t.y <= c.y + CARD.h);
      if (i >= 0) pick = s.cur = i;
    }
    const c = s.cards[pick];
    if (!c || c.open || c.done) return;
    c.open = true;
    s.picked.push(c);
    Sound.flip();
    if (s.picked.length === 2) s.wait = s.picked[0].kind === c.kind ? 0.55 : 1;
  },

  draw(s) {
    s.cards.forEach((c, i) => {
      const up = c.face > 0.5, x = c.x + CARD.w / 2, y = c.y + CARD.h / 2;
      ctx.save();
      ctx.translate(x, y - Math.sin(c.face * Math.PI) * 6);
      ctx.scale(Math.max(0.05, Math.abs(1 - 2 * c.face)), 1);           // it turns over edge-on
      ctx.fillStyle = up ? '#fff6dc' : '#8a5a34';
      ctx.strokeStyle = c.done ? '#ffd95e' : WOOD_DARK; ctx.lineWidth = c.done ? 4 : 2.5;
      ctx.beginPath(); ctx.roundRect(-CARD.w / 2, -CARD.h / 2, CARD.w, CARD.h, 12); ctx.fill(); ctx.stroke();
      if (up) {
        drawNutShape(ctx, 0, 1, c.kind === 'nut' ? 21 : 25, c.kind, clock);
      } else {                                                          // the back: a leaf on a wooden card
        ctx.fillStyle = '#a8713f';
        ctx.beginPath(); ctx.roundRect(-CARD.w / 2 + 8, -CARD.h / 2 + 8, CARD.w - 16, CARD.h - 16, 7); ctx.fill();
        ctx.fillStyle = LEAF[2];
        ctx.beginPath(); ctx.moveTo(0, -24); ctx.quadraticCurveTo(22, -4, 0, 24); ctx.quadraticCurveTo(-22, -4, 0, -24); ctx.fill();
        ctx.strokeStyle = LEAF[0]; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(0, -18); ctx.lineTo(0, 28); ctx.stroke();
      }
      ctx.restore();
      if (i === s.cur && !BY_TOUCH) {
        ctx.strokeStyle = '#f7a83e'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.roundRect(c.x - 5, c.y - 5, CARD.w + 10, CARD.h + 10, 16); ctx.stroke();
      }
    });
    // Pico looks on, and hops when a pair turns up
    drawPico(ctx, { x: 30, y: FIELD.h - 4 - Math.sin(s.joy / 0.7 * Math.PI) * 14, face: 1, size: 0.8, run: 0, up: s.joy > 0.35 ? 1 : 0, down: s.joy > 0 && s.joy <= 0.35 ? 1 : 0, phase: 0, sq: 0, blink: 1, t: clock });
  },
};

/* ------------------------------------------------------------------ Beetle Tunnels: eat every hazelnut, and keep clear of the beetles */
const MAZE = [            // # wood, . a hazelnut, o a golden hazelnut, P where Pico starts, B where a beetle does
  '#############',
  '#.....#....B#',
  '#.###.o.###.#',
  '#.#...#...#.#',
  '#P..#.#.#...#',
  '#.#...#...#.#',
  '#.###.o.###.#',
  '#.....#....B#',
  '#############',
];
const CELL = 38, MAZE_W = MAZE[0].length;
const tunnel = (c, r) => MAZE[r][c] !== '#';

/** Move someone along the tunnels by so many cells. turn(a) is called in the middle of each cell, to choose the way on. */
function creep(a, cells, turn) {
  while (cells > 0) {
    if (a.t === 0) { turn(a); if (!a.dc && !a.dr) return; }
    const d = Math.min(cells, 1 - a.t);
    a.t += d; cells -= d;
    if (a.t >= 1 - 1e-9) { a.c += a.dc; a.r += a.dr; a.t = 0; }
  }
}
const spot = (a) => ({ x: (a.c + a.dc * a.t + 0.5) * CELL, y: (a.r + a.dr * a.t + 0.5) * CELL });

function drawBeetle(x, y, face, t, scared, out) {
  ctx.save();
  ctx.translate(x + (scared ? Math.sin(t * 40) * 0.9 : 0), y);
  ctx.scale(face, out ? -1 : 1);                      // on its back, once Pico has bowled it over
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.strokeStyle = '#1b1220'; ctx.lineWidth = 2;
  ctx.beginPath();                                    // three legs, scuttling
  for (let i = 0; i < 3; i++) { const lx = -8 + i * 7; ctx.moveTo(lx, 4); ctx.lineTo(lx + Math.sin(t * 16 + i * 2.1) * 3, 11); }
  ctx.stroke();
  ctx.fillStyle = '#4a3472';
  ctx.beginPath(); ctx.ellipse(-2, 0, 11.5, 8.5, 0, 0, TAU); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,.4)'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.arc(-3, -0.5, 6.5, Math.PI * 1.1, Math.PI * 1.6); ctx.stroke();
  ctx.fillStyle = '#33234f'; ctx.strokeStyle = '#1b1220'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(9.5, 1, 5.2, 0, TAU); ctx.fill(); ctx.stroke();
  ctx.beginPath();                                    // pincers
  ctx.moveTo(13, -2); ctx.quadraticCurveTo(20, -6.5, 18, -0.5);
  ctx.moveTo(13, 4); ctx.quadraticCurveTo(20, 8.5, 18, 2.5);
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(10.4, -0.8, scared ? 2.8 : 2.1, 0, TAU); ctx.fill();
  ctx.fillStyle = '#1b1220';
  ctx.beginPath(); ctx.arc(11, -0.8, 1, 0, TAU); ctx.fill();
  if (!scared && !out) { ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(7.6, -4.6); ctx.lineTo(13, -3); ctx.stroke(); }
  ctx.restore();
}

MINIS.maze = {
  name: 'Beetle Tunnels',
  how: ['Eat every hazelnut, and keep clear of the beetles.', 'A golden hazelnut makes Pico big enough to bowl them over.'],
  status: (s) => `Hazelnuts left: ${s.nuts.size}  ·  Tries: ${s.tries}`,

  start() {
    const s = { nuts: new Set(), golds: new Set(), pico: null, beetles: [], tries: 3, big: 0, pause: 0, result: null };
    MAZE.forEach((row, r) => [...row].forEach((ch, c) => {
      if (ch === '.') s.nuts.add(r * MAZE_W + c);
      if (ch === 'o') s.golds.add(r * MAZE_W + c);
      if (ch === 'P') s.pico = { c, r, c0: c, r0: r, dc: 0, dr: 0, t: 0, wc: 0, wr: 0, face: 1, phase: 0 };
      if (ch === 'B') s.beetles.push({ c, r, c0: c, r0: r, dc: 0, dr: 0, t: 0, face: -1, out: 0, keen: s.beetles.length ? 0.3 : 0.75 });
    }));
    return s;
  },

  home(a) { a.c = a.c0; a.r = a.r0; a.dc = a.dr = a.t = 0; },

  step(s, key, dt) {
    const p = s.pico;
    if (s.pause > 0) {                      // caught: a moment to take it in, then everybody back where they started
      s.pause -= dt;
      if (s.pause <= 0) { this.home(p); p.wc = p.wr = 0; s.beetles.forEach(this.home); }
      return;
    }
    s.big = Math.max(0, s.big - dt);

    // Pico keeps going the way he was last sent, and turns as soon as there is an opening
    if (key.dx && key.dy) { if (p.dc) { p.wc = 0; p.wr = key.dy; } else { p.wc = key.dx; p.wr = 0; } }
    else if (key.dx || key.dy) { p.wc = key.dx; p.wr = key.dy; }
    if (p.t > 0 && p.wc === -p.dc && p.wr === -p.dr) {                  // straight back the way he came
      p.c += p.dc; p.r += p.dr; p.dc = -p.dc; p.dr = -p.dr; p.t = 1 - p.t;
    }
    creep(p, 3.2 * dt, (a) => {
      if ((a.wc || a.wr) && tunnel(a.c + a.wc, a.r + a.wr)) { a.dc = a.wc; a.dr = a.wr; }
      else if (!tunnel(a.c + a.dc, a.r + a.dr)) a.dc = a.dr = 0;
    });
    if (p.dc) p.face = p.dc;
    if (p.dc || p.dr) p.phase += dt * 15;
    const here = Math.round(p.r + p.dr * p.t) * MAZE_W + Math.round(p.c + p.dc * p.t);
    if (s.nuts.delete(here)) Sound.pip();
    if (s.golds.delete(here)) { s.big = 6; Sound.gold(); }

    // the beetles make for Pico at every corner, one more surely than the other; when he is big they make off
    const from = (c, r) => Math.hypot(c - p.c, r - p.r);
    for (const b of s.beetles) {
      if (b.out > 0) { b.out -= dt; if (b.out <= 0) this.home(b); continue; }
      creep(b, (s.big > 0 ? 1.1 : 1.3 + b.keen * 0.4) * dt, (a) => {       // Pico is twice as quick as they are
        const ways = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dc, dr]) => tunnel(a.c + dc, a.r + dr) && !(dc === -a.dc && dr === -a.dr));
        if (!ways.length) { a.dc = -a.dc; a.dr = -a.dr; return; }
        let way = ways[(Math.random() * ways.length) | 0];
        if (s.big > 0) way = ways.reduce((best, w) => (from(a.c + w[0], a.r + w[1]) > from(a.c + best[0], a.r + best[1]) ? w : best));
        else if (Math.random() < a.keen) way = ways.reduce((best, w) => (from(a.c + w[0], a.r + w[1]) < from(a.c + best[0], a.r + best[1]) ? w : best));
        [a.dc, a.dr] = way;
      });
      if (b.dc) b.face = b.dc;
      const P1 = spot(p), B1 = spot(b);
      if (Math.hypot(P1.x - B1.x, P1.y - B1.y) > CELL * 0.62) continue;
      if (s.big > 0) { b.out = 4; Sound.bowl(); }
      else if (--s.tries <= 0) s.result = 'lost';
      else { s.pause = 1.1; Sound.caught(); }
    }
    if (!s.nuts.size) s.result = 'won';
  },

  draw(s) {
    const p = s.pico, P1 = spot(p);
    ctx.save();
    ctx.translate((FIELD.w - MAZE_W * CELL) / 2, FIELD.top + 3);
    ctx.fillStyle = '#2c1c12';
    ctx.fillRect(0, 0, MAZE_W * CELL, MAZE.length * CELL);
    MAZE.forEach((row, r) => [...row].forEach((ch, c) => {
      const x = c * CELL, y = r * CELL;
      if (ch === '#') {                               // wood: lit on top, shaded underneath, wherever a tunnel runs past
        ctx.fillStyle = BARK; ctx.fillRect(x, y, CELL + 0.5, CELL + 0.5);
        if (r > 0 && tunnel(c, r - 1)) { ctx.fillStyle = BARK_DARK; ctx.fillRect(x, y, CELL + 0.5, 4); }
        if (r < MAZE.length - 1 && tunnel(c, r + 1)) { ctx.fillStyle = BARK_LIGHT; ctx.fillRect(x, y + CELL - 4, CELL + 0.5, 4); }
        return;
      }
      const id = r * MAZE_W + c;
      if (s.nuts.has(id)) drawNutShape(ctx, x + CELL / 2, y + CELL / 2, 5, 'nut', 0);
      if (s.golds.has(id)) {
        ctx.fillStyle = `rgba(${NUT.big.rgb},${0.3 + 0.15 * Math.sin(clock * 5)})`;
        ctx.beginPath(); ctx.arc(x + CELL / 2, y + CELL / 2, 15, 0, TAU); ctx.fill();
        drawNutShape(ctx, x + CELL / 2, y + CELL / 2, 9, 'big', 0);
      }
    }));
    for (const b of s.beetles) { const B1 = spot(b); drawBeetle(B1.x, B1.y + 2, b.face, clock + b.c0, s.big > 0 && !b.out, b.out > 0); }
    const fading = s.big > 0 && s.big < 1.5 && Math.floor(s.big * 8) % 2;       // he flickers smaller as the gold wears off
    if (!(s.pause > 0 && Math.floor(s.pause * 12) % 2)) {
      drawPico(ctx, { x: P1.x, y: P1.y + 13, face: p.face, size: s.big > 0 && !fading ? 0.82 : 0.56, run: p.dc || p.dr ? 1 : 0, up: 0, down: 0, phase: p.phase, sq: 0, blink: 1, t: clock });
    }
    ctx.restore();
  },
};

/* ------------------------------------------------------------------ Bouncing Nut: keep the hazelnut in the air until every block is broken */
const LEAF_Y = 322, LEAF_HALF = 40, NUT_R = 7;        // the leaf Pico holds up: how high, and half its width
const BLOCKS = [['#8d6a4e', '#b08a68'], ['#e39a2e', '#f7c869'], ['#5cab52', '#93d263']];      // a colour and its highlight, by row

MINIS.bricks = {
  name: 'Bouncing Nut',
  how: ['Move Pico to keep the hazelnut bouncing off his leaf.', `Break every block. ${BY_TOUCH ? 'Tap' : 'Space'} sends the hazelnut off.`],
  status: (s) => `Blocks left: ${s.blocks.filter((k) => k.hp > 0).length}  ·  Hazelnuts: ${s.balls}`,

  start() {
    const blocks = [];
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 8; c++) {
        const hard = r === 0 && c % 2 === 0;          // the dark ones in the top row take two knocks
        blocks.push({ x: 15 + c * 62, y: FIELD.top + 26 + r * 28, w: 56, h: 20, hp: hard ? 2 : 1, hard, row: r, flash: 0 });
      }
    }
    return { blocks, chips: [], x: FIELD.w / 2, vx: 0, face: 1, phase: 0, ball: { x: 0, y: 0, vx: 0, vy: 0, stuck: true, spin: 0 }, balls: 3, speed: 265, result: null };
  },

  step(s, key, dt) {
    const b = s.ball, aim = (a) => { b.vx = Math.sin(a) * s.speed; b.vy = -Math.cos(a) * s.speed; };
    s.vx = approach(s.vx, key.dx * 340, 2600 * dt);
    s.x = clamp(s.x + s.vx * dt, LEAF_HALF, FIELD.w - LEAF_HALF);
    if (key.dx) s.face = key.dx;
    s.phase += Math.abs(s.vx) * dt * (TAU / 44);
    for (const k of s.blocks) k.flash = Math.max(0, k.flash - dt * 5);
    for (let i = s.chips.length - 1; i >= 0; i--) {
      const c = s.chips[i];
      c.vy += 700 * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.age += dt;
      if (c.age > 0.7) s.chips.splice(i, 1);
    }
    if (b.stuck) {                          // waiting on the leaf to be sent off
      b.x = s.x; b.y = LEAF_Y - NUT_R;
      if (key.go) { b.stuck = false; aim(s.face * 0.35); Sound.bounce(); }
      return;
    }

    b.x += b.vx * dt; b.y += b.vy * dt; b.spin += dt * 9;
    if (b.x < NUT_R) { b.x = NUT_R; b.vx = Math.abs(b.vx); Sound.wall(); }
    else if (b.x > FIELD.w - NUT_R) { b.x = FIELD.w - NUT_R; b.vx = -Math.abs(b.vx); Sound.wall(); }
    if (b.y < FIELD.top + NUT_R) { b.y = FIELD.top + NUT_R; b.vy = Math.abs(b.vy); Sound.wall(); }
    // off the leaf: the further from its middle, the flatter it flies
    if (b.vy > 0 && b.y + NUT_R >= LEAF_Y && b.y + NUT_R <= LEAF_Y + 14 && Math.abs(b.x - s.x) < LEAF_HALF + NUT_R) {
      b.y = LEAF_Y - NUT_R;
      aim(clamp((b.x - s.x) / LEAF_HALF, -1, 1) * 1.05);
      Sound.bounce();
    }
    for (const k of s.blocks) {
      if (k.hp <= 0) continue;
      const mx = k.x + k.w / 2, my = k.y + k.h / 2;
      const ox = k.w / 2 + NUT_R - Math.abs(b.x - mx), oy = k.h / 2 + NUT_R - Math.abs(b.y - my);      // how far in, each way
      if (ox <= 0 || oy <= 0) continue;
      if (ox < oy) b.vx = Math.sign(b.x - mx) * Math.abs(b.vx); else b.vy = Math.sign(b.y - my) * Math.abs(b.vy);
      k.hp--; k.flash = 1;
      Sound.brick(k.hp <= 0);
      if (k.hp <= 0) {
        for (let i = 0; i < 5; i++) s.chips.push({ x: mx + rand(-20, 20), y: my, vx: rand(-90, 90), vy: rand(-160, -20), age: 0, color: BLOCKS[k.row][i % 2] });
        s.speed = Math.min(360, s.speed + 5);         // it gets a little quicker with every block
        const v = Math.hypot(b.vx, b.vy);
        b.vx *= s.speed / v; b.vy *= s.speed / v;
      }
      break;
    }
    if (b.y > FIELD.h + 24) {               // missed it
      Sound.drop();
      if (--s.balls <= 0) s.result = 'lost'; else b.stuck = true;
    }
    if (s.blocks.every((k) => k.hp <= 0)) s.result = 'won';
  },

  draw(s) {
    const b = s.ball;
    for (const k of s.blocks) {
      if (k.hp <= 0) continue;
      const [color, light] = BLOCKS[k.row];
      ctx.fillStyle = k.hard && k.hp === 2 ? '#6b4d3a' : color;
      ctx.beginPath(); ctx.roundRect(k.x, k.y, k.w, k.h, 5); ctx.fill();
      ctx.fillStyle = light;
      ctx.beginPath(); ctx.roundRect(k.x + 3, k.y + 2.5, k.w - 6, 4, 2); ctx.fill();
      if (k.hard && k.hp === 1) {                     // cracked by the first knock
        ctx.strokeStyle = '#4c392e'; ctx.lineWidth = 1.5; ctx.lineJoin = 'round';
        ctx.beginPath(); ctx.moveTo(k.x + 22, k.y + 1); ctx.lineTo(k.x + 27, k.y + 9); ctx.lineTo(k.x + 23, k.y + 12); ctx.lineTo(k.x + 30, k.y + 19); ctx.stroke();
      }
      if (k.flash > 0) { ctx.fillStyle = `rgba(255,255,255,${k.flash * 0.7})`; ctx.beginPath(); ctx.roundRect(k.x, k.y, k.w, k.h, 5); ctx.fill(); }
    }
    for (const c of s.chips) {
      ctx.globalAlpha = 1 - c.age / 0.7; ctx.fillStyle = c.color;
      ctx.fillRect(c.x - 3, c.y - 3, 6, 6);
    }
    ctx.globalAlpha = 1;

    // Pico, holding a big leaf up on a twig
    drawPico(ctx, { x: s.x, y: FIELD.h - 4, face: s.face, size: 0.62, run: Math.min(1, Math.abs(s.vx) / 200), up: 0, down: 0, phase: s.phase, sq: 0, blink: 1, t: clock });
    ctx.strokeStyle = BARK_DARK; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(s.x + s.face * 5, FIELD.h - 22); ctx.lineTo(s.x, LEAF_Y + 5); ctx.stroke();
    ctx.fillStyle = LEAF[2];
    ctx.beginPath();
    ctx.moveTo(s.x - LEAF_HALF, LEAF_Y + 3);
    ctx.quadraticCurveTo(s.x, LEAF_Y - 7, s.x + LEAF_HALF, LEAF_Y + 3);
    ctx.quadraticCurveTo(s.x, LEAF_Y + 15, s.x - LEAF_HALF, LEAF_Y + 3);
    ctx.fill();
    ctx.strokeStyle = LEAF[0]; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(s.x - LEAF_HALF + 5, LEAF_Y + 3); ctx.lineTo(s.x + LEAF_HALF - 5, LEAF_Y + 3); ctx.stroke();

    ctx.save();
    ctx.translate(b.x, b.y); ctx.rotate(b.spin);
    drawNutShape(ctx, 0, 0, NUT_R, 'nut', 0);
    ctx.restore();
  },
};
