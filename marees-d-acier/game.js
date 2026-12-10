'use strict';
/* Marées d'Acier — a two-player strategy game on a hex map whose shores move with the tide.
 * Everything is in this file: the rules (one act() for the player and the computer alike),
 * the computer's play, the drawing and the page around the map.
 * The whole game is the plain object G, saved to localStorage after every action. */
(() => {
  // ================================================================ constants
  const COLS = 21, ROWS = 13;      // offset hex grid, flat tops, odd columns pushed down half a hex
  const ROUNDS = 15;               // the modules take off at the end of the last one
  const KEEP = 5;                  // energy that may be kept from one turn to the next
  const R = 26, PAD = 12, SQ3 = Math.sqrt(3);
  const W = Math.round(PAD * 2 + R * 2 + 1.5 * R * (COLS - 1));
  const H = Math.round(PAD * 2 + SQ3 * R * (ROWS + 0.5));
  const SAVE = 'marees-d-acier.save.v1';

  // terrain is a height: a hex is under water when its height is at or below the tide
  const MER = 0, RECIF = 1, MARAIS = 2, PLAINE = 3, CRETE = 4;
  const TERRAIN = ['Mer', 'Récif', 'Marais', 'Plaine', 'Crête'];
  const TIDES = ['basse', 'moyenne', 'haute'];

  const TEAM = [
    { name: 'Ambre', main: '#ffad42', dark: '#7a3f06', light: '#ffe1ad' },
    { name: 'Rubis', main: '#ff5a7a', dark: '#6e0f29', light: '#ffc4d1' },
  ];

  const TYPES = {
    glaneur: { nom: 'Glaneur', le: 'le Glaneur', naval: false, pv: 2, portee: 0, tir: 0, crete: false,
      desc: 'Ramasse les cristaux (2 au plus) et les dépose en entrant dans le module. Sans arme ; ne gravit pas les crêtes.' },
    blinde: { nom: 'Blindé', le: 'le Blindé', naval: false, pv: 2, portee: 2, tir: 2, crete: true,
      desc: 'Char robuste : 2 points de structure. Tire à 2 cases pour 2 d’énergie.' },
    obusier: { nom: 'Obusier', le: 'l’Obusier', naval: false, pv: 1, portee: 3, tir: 3, crete: true,
      desc: 'Tire à 3 cases pour 3 d’énergie, à 4 depuis une crête. Fragile.' },
    vedette: { nom: 'Vedette', le: 'la Vedette', naval: true, pv: 1, portee: 2, tir: 2,
      desc: 'Bateau armé : tire à 2 cases pour 2 d’énergie. Échoue quand la mer se retire.' },
    barge: { nom: 'Barge', le: 'la Barge', naval: true, pv: 2, portee: 0, tir: 0, places: 2,
      desc: 'Transporte deux unités terrestres sur l’eau. Sans arme. Entrer dans le module y laisse son chargement.' },
  };
  const FORCE = ['glaneur', 'glaneur', 'blinde', 'blinde', 'obusier', 'vedette', 'barge'];
  const TURRET = { range: 2, cost: 2 };
  const SOUTE = 2;                 // crystals a Glaneur can carry
  const income = (round) => (round === 1 ? 6 : round === 2 ? 8 : 10);
  // who opens a round: Ambre the odd ones, Rubis the even ones, so that neither always answers the other
  const opener = (round) => (round % 2 ? 0 : 1);

  // ================================================================ state
  let G = null;            // the game
  let undo = [];           // snapshots of G taken before each of the player's actions this turn
  let sel = null;          // { unit: id } or { module: player }
  let nodes = null;        // reach() of the selected unit
  let hover = null;        // [q, r] under the pointer
  let preview = false;     // show the map at the next tide
  let busy = false;        // the computer is playing
  let anims = [];
  let tideFade = null;     // { from, t0 }
  let terrain = [];        // one picture of the map per tide

  // ================================================================ random numbers (kept in G, so a save carries on the same way)
  function rand() {
    let t = (G.rng = (G.rng + 0x6D2B79F5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  const hash = (a, b, c) => {
    let h = Math.imul(a + 7, 374761393) ^ Math.imul(b + 13, 668265263) ^ Math.imul(c + 101, 2246822519) ^ G.seed;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };

  // ================================================================ hex geometry
  const idx = (q, r) => r * COLS + q;
  const inside = (q, r) => q >= 0 && q < COLS && r >= 0 && r < ROWS;
  const cube = (q, r) => { const x = q, z = r - ((q - (q & 1)) >> 1); return [x, -x - z, z]; };
  function dist(q1, r1, q2, r2) {
    const a = cube(q1, r1), b = cube(q2, r2);
    return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
  }
  const DIRS = [[1, -1, 0], [1, 0, -1], [0, 1, -1], [-1, 1, 0], [-1, 0, 1], [0, -1, 1]];
  function neighbors(q, r) {
    const [x, , z] = cube(q, r), out = [];
    for (const [dx, , dz] of DIRS) {
      const nq = x + dx, nr = z + dz + ((nq - (nq & 1)) >> 1);
      if (inside(nq, nr)) out.push([nq, nr]);
    }
    return out;
  }
  const cx = (q) => PAD + R + 1.5 * R * q;
  const cy = (q, r) => PAD + SQ3 * R * (0.5 + r + 0.5 * (q & 1));
  function hexAt(x, y) {
    let best = null, bd = Infinity;
    const q0 = Math.round((x - PAD - R) / (1.5 * R));
    for (let q = q0 - 1; q <= q0 + 1; q++) {
      if (q < 0 || q >= COLS) continue;
      const r0 = Math.round((y - PAD) / (SQ3 * R) - 0.5 - 0.5 * (q & 1));
      for (let r = r0 - 1; r <= r0 + 1; r++) {
        if (!inside(q, r)) continue;
        const d = Math.hypot(cx(q) - x, cy(q, r) - y);
        if (d < bd) { bd = d; best = [q, r]; }
      }
    }
    return bd <= R ? best : null;
  }

  // ================================================================ rules: queries
  const cell = (q, r) => G.map[idx(q, r)];
  const wet = (q, r, tide = G.tide) => cell(q, r).e <= tide;
  const U = (id) => G.units.find((u) => u.id === id);
  const unitAt = (q, r) => G.units.find((u) => !u.in && u.q === q && u.r === r);
  function moduleAt(q, r) {
    for (let p = 0; p < 2; p++) { const m = G.players[p].module; if (m && m.q === q && m.r === r) return p; }
    return -1;
  }
  function posOf(u) {
    if (u.in === 'M') return G.players[u.owner].module;
    if (u.in) return posOf(U(u.in));
    return { q: u.q, r: u.r };
  }
  const cargo = (id) => G.units.filter((u) => u.in === id);
  const stuck = (u) => !u.in && wet(u.q, u.r) !== TYPES[u.type].naval;
  function terrainOK(type, q, r) {
    const t = TYPES[type], e = cell(q, r).e;
    if (t.naval) return e <= G.tide;
    if (e <= G.tide) return false;
    return e !== CRETE || t.crete;
  }
  const stepCost = (q, r) => (cell(q, r).e === CRETE ? 2 : 1);

  /* Every place the unit can get to with the energy it is given.
   * Nodes are keyed by idx; end is 'hex' (it can stop there), 'pass' (an own unit it can only go through),
   * 'module' or 'barge' (it boards: the move ends there). */
  function reach(u, budget) {
    const out = new Map();
    if (stuck(u)) return out;
    const t = TYPES[u.type], s = posOf(u);
    const start = { q: s.q, r: s.r, c: 0, from: -1, end: 'start' };
    out.set(idx(s.q, s.r), start);
    const open = [start];
    while (open.length) {
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (open[i].c < open[bi].c) bi = i;
      const n = open.splice(bi, 1)[0];
      if (out.get(idx(n.q, n.r)) !== n) continue;
      if (n.end !== 'start' && n.end !== 'hex' && n.end !== 'pass') continue;
      for (const [q, r] of neighbors(n.q, n.r)) {
        let end, cost = 1, carrier = null;
        const m = moduleAt(q, r);
        if (m >= 0) {
          if (m !== u.owner || u.in === 'M') continue;
          end = 'module';
        } else {
          const o = unitAt(q, r);
          if (o) {
            if (o.owner !== u.owner) continue;
            if (o.type === 'barge' && !t.naval && u.in !== o.id && cargo(o.id).length < TYPES.barge.places) { end = 'barge'; carrier = o.id; }
            else if (terrainOK(u.type, q, r)) { end = 'pass'; cost = stepCost(q, r); }
            else continue;
          } else {
            if (!terrainOK(u.type, q, r)) continue;
            end = 'hex'; cost = stepCost(q, r);
          }
        }
        const c = n.c + cost;
        if (c > budget) continue;
        const k = idx(q, r), old = out.get(k);
        if (old && old.c <= c) continue;
        const nn = { q, r, c, from: idx(n.q, n.r), end, carrier };
        out.set(k, nn);
        open.push(nn);
      }
    }
    return out;
  }
  const isDest = (n) => n && (n.end === 'hex' || n.end === 'module' || n.end === 'barge');
  function pathTo(map, n) {
    const pts = [];
    for (let m = n; m; m = m.from >= 0 ? map.get(m.from) : null) pts.unshift([m.q, m.r]);
    return pts;
  }

  // who can shoot, from where, how far, at what price
  function shooter(p, id) {
    if (id === 'M') {
      const m = G.players[p].module;
      return m && { q: m.q, r: m.r, range: TURRET.range, cost: TURRET.cost, ready: !G.players[p].turret };
    }
    const u = U(id);
    if (!u || u.owner !== p) return null;
    const t = TYPES[u.type];
    if (!t.portee || u.in || stuck(u)) return null;
    const range = t.portee + (u.type === 'obusier' && cell(u.q, u.r).e === CRETE ? 1 : 0);
    return { q: u.q, r: u.r, range, cost: t.tir, ready: !u.fired };
  }
  function targets(p, id) {
    const s = shooter(p, id);
    if (!s || !s.ready || G.players[p].energy < s.cost) return [];
    return G.units.filter((v) => !v.in && v.owner !== p && dist(s.q, s.r, v.q, v.r) <= s.range);
  }
  function canCollect(u) {
    return u && u.type === 'glaneur' && !u.in && !stuck(u) && u.carry < SOUTE &&
      cell(u.q, u.r).cr > 0 && G.players[u.owner].energy >= 1;
  }
  const inZone = (p, q) => (p === 0 ? q >= 1 && q <= 5 : q >= COLS - 6 && q <= COLS - 2);
  function landingOK(p, q, r) {
    if (!inside(q, r) || !inZone(p, q) || r < 1 || r > ROWS - 2) return false;
    const c = cell(q, r);
    if (c.e !== PLAINE || c.cr) return false;
    const other = G.players[1 - p].module;
    if (other && dist(q, r, other.q, other.r) < 4) return false;
    return neighbors(q, r).filter(([a, b]) => cell(a, b).e >= PLAINE).length >= 2;
  }
  function score(p) {
    let cr = G.players[p].stock, n = 0;
    for (const u of G.units) if (u.owner === p && u.in === 'M') { n++; cr += u.carry; }
    return { cr, n, total: cr * 2 + n };
  }
  const teamName = (p) => TEAM[p].name;
  const cristaux = (n) => `${n} ${n > 1 ? 'cristaux' : 'cristal'}`;
  const cap = (s) => s[0].toUpperCase() + s.slice(1);
  function playerName(p) {
    if (G.mode === 'ia') return p === 0 ? 'Vous' : 'L’ordinateur';
    return `Joueur ${p + 1}`;
  }

  // ================================================================ a new game
  function newState(mode) {
    const seed = (Math.random() * 4294967296) >>> 0;
    G = {
      v: 1, mode, seed, rng: seed, map: [], tide: 1, forecast: [], round: 0, cur: 0, phase: 'landing',
      players: [0, 1].map((p) => ({ ia: mode === 'ia' && p === 1, energy: 0, module: null, stock: 0, turret: false })),
      units: [], nextId: 1, log: [], result: null,
    };
    genMap();
    G.forecast = [nextTide(G.tide)];
    G.forecast.push(nextTide(G.forecast[0]));
    undo = []; sel = null; nodes = null; anims = []; tideFade = null; preview = false;
    buildTerrain();
  }

  function nextTide(t) {
    const x = rand();
    if (t === 0) return x < 0.6 ? 1 : 0;
    if (t === 2) return x < 0.6 ? 1 : 2;
    return x < 0.4 ? 0 : x < 0.8 ? 2 : 1;
  }

  // The map is mirrored left to right, so that both sides are dealt the same ground.
  function genMap() {
    const half = (COLS - 1) / 2;
    for (let attempt = 0; attempt < 200; attempt++) {
      const noise = (size) => {
        const gx = Math.ceil(W / size) + 2, gy = Math.ceil(H / size) + 2, v = [];
        for (let i = 0; i < gx * gy; i++) v.push(rand());
        const sm = (t) => t * t * (3 - 2 * t);
        return (x, y) => {
          const fx = x / size, fy = y / size, ix = Math.floor(fx), iy = Math.floor(fy);
          const tx = sm(fx - ix), ty = sm(fy - iy);
          const a = v[iy * gx + ix], b = v[iy * gx + ix + 1], c = v[(iy + 1) * gx + ix], d = v[(iy + 1) * gx + ix + 1];
          return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
        };
      };
      const n1 = noise(160), n2 = noise(72), n3 = noise(34);
      const h = new Array(COLS * ROWS);
      for (let r = 0; r < ROWS; r++) {
        for (let q = 0; q <= half; q++) {
          const x = cx(q), y = cy(q, r);
          let v = n1(x, y) * 0.55 + n2(x, y) * 0.3 + n3(x, y) * 0.15;
          const edge = Math.min(r, ROWS - 1 - r, q);
          if (edge === 0) v -= 0.12; else if (edge === 1) v -= 0.04;
          v -= 0.09 * Math.exp(-(((half - q) / 2.6) ** 2));          // a lower, wetter middle to fight over
          h[idx(q, r)] = v;
          h[idx(COLS - 1 - q, r)] = v;
        }
      }
      const sorted = [...h].sort((a, b) => a - b);
      const cut = (p) => sorted[Math.floor(p * (sorted.length - 1))];
      const c0 = cut(0.17), c1 = cut(0.32), c2 = cut(0.48), c3 = cut(0.87);
      G.map = h.map((v) => ({ e: v <= c0 ? MER : v <= c1 ? RECIF : v <= c2 ? MARAIS : v <= c3 ? PLAINE : CRETE, cr: 0 }));

      // enough room to land, and a dry way (at mid tide) from there to the middle
      const sites = [];
      for (let r = 0; r < ROWS; r++) for (let q = 0; q < COLS; q++) if (landingOK(0, q, r)) sites.push([q, r]);
      if (sites.length < 6) continue;
      const seen = new Set(sites.map(([q, r]) => idx(q, r))), stack = [...sites];
      let middle = 0;
      while (stack.length) {
        const [q, r] = stack.pop();
        if (q === half) middle++;
        for (const [a, b] of neighbors(q, r)) {
          const e = cell(a, b).e;
          if (e >= MARAIS && e <= PLAINE && !seen.has(idx(a, b))) { seen.add(idx(a, b)); stack.push([a, b]); }
        }
      }
      if (middle < 2) continue;
      placeCrystals(half);
      return;
    }
  }

  function placeCrystals(half) {
    const weight = [0, 2.4, 1.8, 1, 0];       // more of them where the sea comes and goes
    const chosen = [];
    const free = (q, r) => chosen.every(([a, b]) => dist(a, b, q, r) >= 2);
    const pick = (qs, n) => {
      for (let k = 0; k < n; k++) {
        const cand = [];
        let total = 0;
        for (let r = 0; r < ROWS; r++) for (const q of qs) {
          const w = weight[cell(q, r).e];
          if (w && free(q, r) && free(COLS - 1 - q, r)) { cand.push([q, r, w]); total += w; }
        }
        if (!cand.length) return;
        let x = rand() * total;
        const c = cand.find((cc) => (x -= cc[2]) <= 0) || cand[cand.length - 1];
        chosen.push([c[0], c[1]]);
        if (c[0] !== half) chosen.push([COLS - 1 - c[0], c[1]]);
      }
    };
    pick([half], 2);
    pick([1, 2, 3, 4, 5, 6, 7, 8, 9], 12);
    for (const [q, r] of chosen) cell(q, r).cr = 1;
  }

  // ================================================================ rules: actions
  // Every change to the game goes through here, for the player and for the computer.
  function act(a) {
    const p = G.cur, P = G.players[p];
    if (a.k === 'land') {
      if (G.phase !== 'landing' || !landingOK(p, a.q, a.r)) return false;
      P.module = { q: a.q, r: a.r };
      for (const type of FORCE) {
        G.units.push({ id: G.nextId++, type, owner: p, q: a.q, r: a.r, in: 'M', pv: TYPES[type].pv, carry: 0, fired: false, f: p === 0 ? 0 : Math.PI });
      }
      log(`<b>${teamName(p)}</b> pose son module.`, p);
      anims.push({ kind: 'land', p, t0: now(), dur: 900 });
      if (p === 0) { G.cur = 1; turnStart(); }
      else startRound(1);
      return true;
    }
    if (G.phase !== 'play') return false;

    if (a.k === 'move') {
      const u = U(a.id);
      if (!u || u.owner !== p) return false;
      const map = reach(u, P.energy), n = map.get(idx(a.q, a.r));
      if (!isDest(n)) return false;
      const pts = pathTo(map, n), from = posOf(u);
      P.energy -= n.c;
      const last = pts.length > 1 ? pts[pts.length - 2] : [from.q, from.r];
      const ang = Math.atan2(cy(a.q, a.r) - cy(last[0], last[1]), cx(a.q) - cx(last[0]));
      anims.push({ kind: 'move', id: u.id, type: u.type, owner: p, pts: pts.map(([q, r]) => [cx(q), cy(q, r)]), f0: u.f, t0: now(), dur: 110 * (pts.length - 1) + 40 });
      u.f = ang;
      if (n.end === 'module') {
        u.in = 'M';
        const dropped = [u, ...(u.type === 'barge' ? cargo(u.id) : [])];
        for (const c of dropped) {
          c.in = 'M';
          if (c.carry) { P.stock += c.carry; log(`<b>${teamName(p)}</b> : ${TYPES[c.type].le} dépose ${cristaux(c.carry)} au module.`, p); c.carry = 0; }
        }
        u.in = 'M';
      } else if (n.end === 'barge') {
        u.in = n.carrier;
      } else {
        u.in = null; u.q = n.q; u.r = n.r;
      }
      return true;
    }

    if (a.k === 'fire') {
      const s = shooter(p, a.id), v = U(a.target);
      if (!s || !v || !targets(p, a.id).includes(v)) return false;
      P.energy -= s.cost;
      const by = a.id === 'M' ? 'la tourelle du module' : TYPES[U(a.id).type].le;
      if (a.id === 'M') P.turret = true;
      else { const u = U(a.id); u.fired = true; u.f = Math.atan2(cy(v.q, v.r) - cy(u.q, u.r), cx(v.q) - cx(u.q)); }
      anims.push({ kind: 'shot', from: [cx(s.q), cy(s.q, s.r)], to: [cx(v.q), cy(v.q, v.r)], t0: now(), dur: 260, big: a.id !== 'M' && U(a.id).type === 'obusier' });
      v.pv--;
      if (v.pv <= 0) {
        destroy(v);
        log(`<b>${teamName(p)}</b> : ${by} détruit ${TYPES[v.type].le} ${teamName(v.owner)}.`, p);
      } else {
        log(`<b>${teamName(p)}</b> : ${by} touche ${TYPES[v.type].le} ${teamName(v.owner)}.`, p);
      }
      return true;
    }

    if (a.k === 'collect') {
      const u = U(a.id);
      if (!u || u.owner !== p || !canCollect(u)) return false;
      P.energy -= 1;
      cell(u.q, u.r).cr--;
      u.carry++;
      anims.push({ kind: 'spark', at: [cx(u.q), cy(u.q, u.r)], t0: now(), dur: 500 });
      log(`<b>${teamName(p)}</b> : ${TYPES[u.type].le} ramasse un cristal.`, p);
      return true;
    }

    if (a.k === 'end') { turnEnd(); return true; }
    return false;
  }

  function destroy(v) {
    const lost = [v, ...cargo(v.id)];
    let drop = 0;
    for (const u of lost) drop += u.carry;
    if (drop) cell(v.q, v.r).cr += drop;
    anims.push({ kind: 'boom', at: [cx(v.q), cy(v.q, v.r)], t0: now() + 200, dur: 650 });
    G.units = G.units.filter((u) => !lost.includes(u));
    if (sel && sel.unit && !U(sel.unit)) sel = null;
  }

  function startRound(n) {
    G.round = n;
    G.phase = 'play';
    let changed = false;
    if (n > 1) {
      const before = G.tide, wasStuck = new Set(G.units.filter(stuck).map((u) => u.id));
      G.tide = G.forecast.shift();
      G.forecast.push(nextTide(G.forecast[G.forecast.length - 1]));
      if (G.tide !== before) {
        changed = true;
        tideFade = { from: before, t0: now() };
        log(`Tour ${n} : la marée ${G.tide > before ? 'monte' : 'descend'}, elle est ${TIDES[G.tide]}.`, 'sys');
      } else log(`Tour ${n} : la marée reste ${TIDES[G.tide]}.`, 'sys');
      const stuckNow = G.units.filter((u) => stuck(u) && !wasStuck.has(u.id));
      for (const u of stuckNow) log(`${cap(TYPES[u.type].le)} ${teamName(u.owner)} est immobilisé${TYPES[u.type].naval ? 'e' : ''} par la marée.`, 'sys');
    } else log('Tour 1 : la marée est moyenne.', 'sys');
    const left = ROUNDS - n;
    if (left === 0) toast('Dernier tour ! Les modules décollent à la fin de ce tour.');
    else if (left <= 3) toast(`Décollage dans ${left + 1} tours : pensez au retour.`);
    else if (changed) toast(`Marée ${TIDES[G.tide]}`);
    G.cur = opener(n);
    turnStart();
  }

  function turnStart() {
    const p = G.cur, P = G.players[p];
    undo = [];
    sel = null; nodes = null;
    if (G.phase === 'play') {
      P.energy = Math.min(P.energy, KEEP) + income(G.round);
      P.turret = false;
      for (const u of G.units) if (u.owner === p) u.fired = false;
    }
    if (!P.ia && G.mode === 'duo') {
      setTimeout(() => toast(G.phase === 'landing' ? `Joueur ${p + 1} (${teamName(p)}) : posez votre module` : `Au tour de Joueur ${p + 1} (${teamName(p)})`), 50);
    }
    if (G.phase === 'landing' && !P.ia) log(`${playerName(p)} : choisissez où poser votre module, du côté ${p === 0 ? 'gauche' : 'droit'}.`, 'sys');
    save();
    if (P.ia) runAI();
  }

  function turnEnd() {
    const p = G.cur, P = G.players[p];
    if (P.energy > KEEP) log(`<b>${teamName(p)}</b> garde ${KEEP} d’énergie et en perd ${P.energy - KEEP}.`, p);
    P.energy = Math.min(P.energy, KEEP);
    if (p === opener(G.round)) { G.cur = 1 - p; turnStart(); }
    else if (G.round >= ROUNDS) finish();
    else startRound(G.round + 1);
  }

  function finish() {
    G.phase = 'over';
    sel = null; nodes = null;
    const s = [score(0), score(1)];
    for (let p = 0; p < 2; p++) {
      const lost = G.units.filter((u) => u.owner === p && u.in !== 'M').length;
      log(`<b>${teamName(p)}</b> décolle avec ${cristaux(s[p].cr)} et ${s[p].n} unité${s[p].n > 1 ? 's' : ''}${lost ? ` ; ${lost} restent sur la planète` : ''}.`, p);
    }
    let w = -1;
    if (s[0].total !== s[1].total) w = s[0].total > s[1].total ? 0 : 1;
    else if (s[0].cr !== s[1].cr) w = s[0].cr > s[1].cr ? 0 : 1;
    G.result = { w, s };
    save();
    setTimeout(showOver, 700);
  }

  // ================================================================ the computer
  let aiToken = 0;
  function runAI() {
    busy = true;
    const token = ++aiToken;
    const step = () => {
      if (token !== aiToken) return;
      if (!G.players[G.cur].ia || G.phase === 'over') { busy = false; ui(); return; }
      if (anims.some((a) => now() < a.t0 + a.dur)) { setTimeout(step, 80); return; }
      const a = aiChoose();
      act(a || { k: 'end' });
      save(); ui();
      if (token !== aiToken) return;           // its turn ended and it opens the next round: a new run has taken over
      if (!a || !G.players[G.cur].ia) { busy = false; ui(); return; }
      setTimeout(step, a.k === 'fire' ? 420 : 260);
    };
    ui();
    setTimeout(step, 600);
  }

  function aiChoose() {
    const p = G.cur, P = G.players[p];
    if (G.phase === 'landing') {
      let best = null;
      for (let r = 0; r < ROWS; r++) for (let q = 0; q < COLS; q++) {
        if (!landingOK(p, q, r)) continue;
        let sc = rand() * 0.3;
        for (let rr = 0; rr < ROWS; rr++) for (let qq = 0; qq < COLS; qq++) {
          const c = cell(qq, rr).cr;
          if (c) sc += c / (1 + dist(q, r, qq, rr));
        }
        sc += 0.25 * neighbors(q, r).filter(([a, b]) => cell(a, b).e <= RECIF).length;
        if (!best || sc > best.sc) best = { sc, q, r };
      }
      return best && { k: 'land', q: best.q, r: best.r };
    }
    return aiFire(p) || aiCollect(p) || aiMove(p);
  }

  function aiFire(p) {
    let best = null;
    const ids = ['M', ...G.units.filter((u) => u.owner === p && TYPES[u.type].portee).map((u) => u.id)];
    for (const id of ids) {
      const s = shooter(p, id);
      if (!s) continue;
      for (const v of targets(p, id)) {
        const worth = { glaneur: 3 + 3 * v.carry, blinde: 3, obusier: 3, vedette: 2, barge: 2 + 3 * cargo(v.id).length }[v.type];
        const sc = worth + (v.pv <= 1 ? 6 : 2) - s.cost * 0.5;
        if (!best || sc > best.sc) best = { sc, id, target: v.id };
      }
    }
    return best && { k: 'fire', id: best.id, target: best.target };
  }

  function aiCollect(p) {
    const u = G.units.find((g) => g.owner === p && canCollect(g));
    return u && { k: 'collect', id: u.id };
  }

  // distances to a set of goal hexes for a unit of this type, at today's tide (units ignored, modules in the way)
  function field(type, goals) {
    const d = new Array(COLS * ROWS).fill(Infinity), done = new Uint8Array(COLS * ROWS);
    for (const [q, r] of goals) d[idx(q, r)] = 0;
    for (;;) {
      let k = -1;
      for (let i = 0; i < d.length; i++) if (!done[i] && d[i] < Infinity && (k < 0 || d[i] < d[k])) k = i;
      if (k < 0) break;
      done[k] = 1;
      const q = k % COLS, r = (k - q) / COLS;
      const enter = moduleAt(q, r) >= 0 ? 1 : stepCost(q, r);
      for (const [a, b] of neighbors(q, r)) {
        const j = idx(a, b);
        if (done[j] || moduleAt(a, b) >= 0 || !terrainOK(type, a, b)) continue;
        if (d[k] + enter < d[j]) d[j] = d[k] + enter;
      }
    }
    return d;
  }

  function danger(p, q, r) {
    let n = 0;
    for (const v of G.units) {
      if (v.owner === p || v.in || !TYPES[v.type].portee || stuck(v)) continue;
      if (dist(q, r, v.q, v.r) <= TYPES[v.type].portee + 2) n++;
    }
    const m = G.players[1 - p].module;
    if (m && dist(q, r, m.q, m.r) <= TURRET.range) n += 2;
    return n;
  }

  function aiMove(p) {
    const P = G.players[p], left = ROUNDS - G.round, mod = P.module;
    const enemies = G.units.filter((v) => v.owner !== p && !v.in);
    const claimed = new Set(G.units.filter((g) => g.owner === p && g.type === 'glaneur' && !g.in).map((g) => idx(g.q, g.r)));
    let best = null;
    for (const u of G.units) {
      if (u.owner !== p || u.type === 'barge') continue;
      if (u.in && u.in !== 'M') continue;
      if (stuck(u)) continue;
      const pos = posOf(u), home = field(u.type, [[mod.q, mod.r]]);
      const dHome = u.in === 'M' ? 0 : home[idx(pos.q, pos.r)];
      const homeBound = u.in !== 'M' && (dHome === Infinity ? left <= 2 : dHome + 1 >= left * 2.5);
      let f, weight = 1;
      if (homeBound) { f = home; weight = 3; }
      else if (u.type === 'glaneur') {
        if (u.in === 'M' && left <= 2) continue;
        const goals = [];
        for (let r = 0; r < ROWS; r++) for (let q = 0; q < COLS; q++) {
          if (!cell(q, r).cr || wet(q, r) || cell(q, r).e === CRETE) continue;
          const o = unitAt(q, r);
          if ((o && o !== u) || (claimed.has(idx(q, r)) && !(u.q === q && u.r === r && !u.in))) continue;
          goals.push([q, r]);
        }
        const toCrystal = goals.length ? field(u.type, goals) : null;
        const dc = toCrystal ? (u.in === 'M' ? 0 : toCrystal[idx(pos.q, pos.r)]) : Infinity;
        if (u.carry >= SOUTE || (u.carry && (dc === Infinity || dc > dHome))) { if (u.in === 'M') continue; f = home; weight = 2; }
        else if (toCrystal) f = toCrystal;
        else continue;
      } else {
        if (u.in === 'M' && left <= 2) continue;
        const range = TYPES[u.type].portee;
        const prey = enemies.filter((v) => v.type === 'glaneur' || v.type === 'barge');
        const list = prey.length ? prey : enemies;
        const goals = [];
        for (const v of list) {
          for (let r = 0; r < ROWS; r++) for (let q = 0; q < COLS; q++) {
            if (dist(q, r, v.q, v.r) <= range && terrainOK(u.type, q, r) && moduleAt(q, r) < 0) goals.push([q, r]);
          }
        }
        if (!goals.length) {         // nobody to chase: stay near our own Glaneurs
          for (const g of G.units) if (g.owner === p && g.type === 'glaneur' && !g.in) for (const nb of neighbors(g.q, g.r)) if (terrainOK(u.type, nb[0], nb[1])) goals.push(nb);
        }
        if (!goals.length) continue;
        f = field(u.type, goals);
      }
      let cur;
      if (u.in === 'M') {
        cur = Infinity;
        for (const [a, b] of neighbors(mod.q, mod.r)) cur = Math.min(cur, f[idx(a, b)] + 1);
      } else cur = f[idx(pos.q, pos.r)];
      const map = reach(u, Math.min(P.energy, 5));
      for (const n of map.values()) {
        if (n.end !== 'hex' && n.end !== 'module') continue;
        let d;
        if (n.end === 'module') { if (f !== home) continue; d = 0; } else d = f[idx(n.q, n.r)];
        if (!(d < cur)) continue;
        let sc = (Math.min(cur, 30) - d) * weight * 2 - n.c * 0.6;
        if (n.end === 'hex') {
          sc -= danger(p, n.q, n.r) * (u.type === 'glaneur' ? 1.5 : 0.4);
          if (u.type === 'glaneur' && cell(n.q, n.r).cr && !wet(n.q, n.r)) sc += 3;
        }
        if (!best || sc > best.sc) best = { sc, u, n };
      }
    }
    return best && best.sc > 0 ? { k: 'move', id: best.u.id, q: best.n.q, r: best.n.r } : null;
  }

  // ================================================================ saving
  function save() {
    try { localStorage.setItem(SAVE, JSON.stringify(G)); } catch (e) { /* private mode, or full */ }
  }
  function load() {
    try {
      const g = JSON.parse(localStorage.getItem(SAVE) || 'null');
      if (g && g.v === 1 && Array.isArray(g.map) && g.map.length === COLS * ROWS) return g;
    } catch (e) { /* a broken save */ }
    return null;
  }

  // ================================================================ the log and the toast
  function log(html, who) {
    G.log.unshift({ h: html, c: typeof who === 'number' ? 'p' + who : who || '' });
    if (G.log.length > 120) G.log.length = 120;
  }
  let toastTimer = 0;
  function toast(text) {
    const el = $('toast');
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  // ================================================================ drawing: the terrain
  const now = () => performance.now();
  const $ = (id) => document.getElementById(id);
  const canvas = $('map'), ctx = canvas.getContext('2d');
  let dpr = 1;

  function hexPath(c, x, y, rad) {
    c.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i;
      c.lineTo(x + rad * Math.cos(a), y + rad * Math.sin(a));
    }
    c.closePath();
  }
  function shade(hex, k) {
    const n = parseInt(hex.slice(1), 16);
    const f = (v) => Math.max(0, Math.min(255, Math.round(k >= 0 ? v + (255 - v) * k : v * (1 + k))));
    return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
  }

  function drawGround(c, q, r) {
    const x = cx(q), y = cy(q, r), e = cell(q, r).e, h = (i) => hash(q, r, i);
    const base = ['#35525e', '#8a7f72', '#6b7040', '#b06e3c', '#5e3c2b'][e];
    hexPath(c, x, y, R + 0.6);
    c.fillStyle = shade(base, (h(0) - 0.5) * 0.14);
    c.fill();
    c.save();
    hexPath(c, x, y, R);
    c.clip();
    if (e === PLAINE) {
      c.fillStyle = 'rgba(255,214,160,.10)';
      c.beginPath(); c.ellipse(x - 6 + h(1) * 12, y - 6 + h(2) * 12, 12, 7, h(3) * 3, 0, 7); c.fill();
      for (let i = 0; i < 7; i++) {
        c.fillStyle = i % 3 ? 'rgba(90,45,20,.45)' : 'rgba(255,220,180,.25)';
        c.beginPath(); c.ellipse(x + (h(10 + i) - 0.5) * 36, y + (h(20 + i) - 0.5) * 32, 1.2 + h(30 + i) * 2, 1 + h(40 + i) * 1.4, h(50 + i) * 3, 0, 7); c.fill();
      }
      c.strokeStyle = 'rgba(80,38,15,.35)'; c.lineWidth = 1;
      c.beginPath();
      const sx = x + (h(60) - 0.5) * 20, sy = y + (h(61) - 0.5) * 20;
      c.moveTo(sx, sy); c.lineTo(sx + 6, sy + 3 * (h(62) - 0.5)); c.lineTo(sx + 11, sy + 4); c.stroke();
    } else if (e === MARAIS) {
      for (let i = 0; i < 3; i++) {
        c.fillStyle = 'rgba(70,92,80,.75)';
        c.beginPath(); c.ellipse(x + (h(10 + i) - 0.5) * 30, y + (h(20 + i) - 0.5) * 26, 5 + h(30 + i) * 5, 2.5 + h(40 + i) * 2, h(50 + i), 0, 7); c.fill();
      }
      c.strokeStyle = '#3e4520'; c.lineWidth = 1.2; c.lineCap = 'round';
      for (let i = 0; i < 7; i++) {
        const rx = x + (h(60 + i) - 0.5) * 36, ry = y + (h(70 + i) - 0.5) * 30;
        c.beginPath();
        c.moveTo(rx, ry); c.lineTo(rx - 2, ry - 6);
        c.moveTo(rx, ry); c.lineTo(rx + 0.5, ry - 7);
        c.moveTo(rx, ry); c.lineTo(rx + 3, ry - 5);
        c.stroke();
      }
    } else if (e === RECIF) {
      for (let i = 0; i < 4; i++) {
        const rx = x + (h(10 + i) - 0.5) * 30, ry = y + (h(20 + i) - 0.5) * 26, s = 3 + h(30 + i) * 4;
        c.fillStyle = '#655b52';
        c.beginPath(); c.moveTo(rx - s, ry + s * 0.5); c.lineTo(rx - s * 0.4, ry - s * 0.7); c.lineTo(rx + s * 0.6, ry - s * 0.5); c.lineTo(rx + s, ry + s * 0.6); c.closePath(); c.fill();
        c.fillStyle = 'rgba(220,210,195,.35)';
        c.beginPath(); c.moveTo(rx - s * 0.4, ry - s * 0.7); c.lineTo(rx + s * 0.6, ry - s * 0.5); c.lineTo(rx + s * 0.1, ry - s * 0.1); c.closePath(); c.fill();
      }
      c.fillStyle = 'rgba(240,230,215,.35)';
      for (let i = 0; i < 8; i++) { c.beginPath(); c.arc(x + (h(40 + i) - 0.5) * 38, y + (h(50 + i) - 0.5) * 34, 0.9, 0, 7); c.fill(); }
    } else if (e === CRETE) {
      const a = h(5) * Math.PI;
      const dx = Math.cos(a), dy = Math.sin(a);
      for (let k = -1; k <= 1; k++) {
        const ox = -dy * k * 9, oy = dx * k * 9, len = 18 - Math.abs(k) * 6;
        c.fillStyle = '#3b2519';
        c.beginPath();
        c.moveTo(x + ox - dx * len, y + oy - dy * len);
        for (let i = -2; i <= 2; i++) c.lineTo(x + ox + dx * i * len / 2.5 - dy * (4 + h(80 + i + k * 5) * 4), y + oy + dy * i * len / 2.5 + dx * (4 + h(80 + i + k * 5) * 4));
        c.lineTo(x + ox + dx * len, y + oy + dy * len);
        c.closePath(); c.fill();
        c.strokeStyle = '#8a5a3c'; c.lineWidth = 1.6;
        c.beginPath();
        c.moveTo(x + ox - dx * len, y + oy - dy * len);
        for (let i = -2; i <= 2; i++) c.lineTo(x + ox + dx * i * len / 2.5 - dy * (4 + h(80 + i + k * 5) * 4), y + oy + dy * i * len / 2.5 + dx * (4 + h(80 + i + k * 5) * 4));
        c.lineTo(x + ox + dx * len, y + oy + dy * len);
        c.stroke();
      }
    } else {
      c.fillStyle = 'rgba(20,40,50,.5)';
      c.beginPath(); c.ellipse(x, y, 16, 10, h(1) * 3, 0, 7); c.fill();
    }
    c.restore();
  }

  function drawWater(c, q, r, tide) {
    const x = cx(q), y = cy(q, r), e = cell(q, r).e;
    const depth = e === MER ? 9 : tide - e;
    hexPath(c, x, y, R + 0.6);
    c.fillStyle = e === MER ? 'rgba(16,52,86,.97)' : depth === 0 ? 'rgba(40,130,150,.62)' : 'rgba(28,92,126,.82)';
    c.fill();
    if (e !== MER) {           // the shape of what lies under water
      c.strokeStyle = 'rgba(180,240,240,.10)'; c.lineWidth = 1;
      hexPath(c, x, y, R - 5); c.stroke();
    }
  }

  function buildTerrain() {
    terrain = [0, 1, 2].map((tide) => {
      const cv = document.createElement('canvas');
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      const c = cv.getContext('2d');
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.fillStyle = '#0f2236'; c.fillRect(0, 0, W, H);
      for (let r = 0; r < ROWS; r++) for (let q = 0; q < COLS; q++) drawGround(c, q, r);
      for (let r = 0; r < ROWS; r++) for (let q = 0; q < COLS; q++) if (wet(q, r, tide)) drawWater(c, q, r, tide);
      // the grid
      c.strokeStyle = 'rgba(0,0,0,.25)'; c.lineWidth = 1;
      for (let r = 0; r < ROWS; r++) for (let q = 0; q < COLS; q++) { hexPath(c, cx(q), cy(q, r), R); c.stroke(); }
      // foam where land meets water
      c.strokeStyle = 'rgba(236,250,245,.6)'; c.lineWidth = 2.2; c.lineCap = 'round';
      for (let r = 0; r < ROWS; r++) for (let q = 0; q < COLS; q++) {
        if (wet(q, r, tide)) continue;
        const x = cx(q), y = cy(q, r);
        for (const [a, b] of neighbors(q, r)) {
          if (!wet(a, b, tide)) continue;
          const ang = Math.atan2(cy(a, b) - y, cx(a) - x);
          const a1 = ang - Math.PI / 6, a2 = ang + Math.PI / 6;
          c.beginPath();
          c.moveTo(x + R * Math.cos(a1), y + R * Math.sin(a1));
          c.lineTo(x + R * Math.cos(a2), y + R * Math.sin(a2));
          c.stroke();
        }
      }
      // a vignette
      const g = c.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, W * 0.7);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.35)');
      c.fillStyle = g; c.fillRect(0, 0, W, H);
      return cv;
    });
  }

  // ================================================================ drawing: units, modules, crystals
  function rr(c, x, y, w, h, rad) {
    c.beginPath();
    c.moveTo(x + rad, y);
    c.arcTo(x + w, y, x + w, y + h, rad); c.arcTo(x + w, y + h, x, y + h, rad);
    c.arcTo(x, y + h, x, y, rad); c.arcTo(x, y, x + w, y, rad);
    c.closePath();
  }
  const fs = (c) => { c.fill(); c.stroke(); };

  function drawUnitBody(c, type, owner, x, y, ang, extra = {}) {
    const T = TEAM[owner], s = R * 0.62;
    c.save();
    c.translate(x, y);
    c.fillStyle = 'rgba(0,0,0,.35)';
    c.beginPath(); c.ellipse(2, 3, s * 0.95, s * 0.72, 0, 0, 7); c.fill();
    c.rotate(ang);
    c.lineJoin = 'round'; c.lineWidth = 1.5; c.strokeStyle = '#160d08';
    if (type === 'blinde') {
      c.fillStyle = '#2d2622';
      rr(c, -s * 0.86, -s * 0.8, s * 1.72, s * 0.42, 3); fs(c);
      rr(c, -s * 0.86, s * 0.38, s * 1.72, s * 0.42, 3); fs(c);
      c.strokeStyle = '#5a4f47'; c.lineWidth = 1;
      c.beginPath();
      for (let i = -3; i <= 3; i++) { c.moveTo(i * s * 0.24, -s * 0.76); c.lineTo(i * s * 0.24, -s * 0.42); c.moveTo(i * s * 0.24, s * 0.42); c.lineTo(i * s * 0.24, s * 0.76); }
      c.stroke();
      c.strokeStyle = '#160d08'; c.lineWidth = 1.5;
      c.fillStyle = T.main; rr(c, -s * 0.74, -s * 0.48, s * 1.42, s * 0.96, 4); fs(c);
      c.fillStyle = T.dark; c.fillRect(-s * 0.7, -s * 0.44, s * 0.22, s * 0.88);
      c.fillStyle = '#2d2622'; rr(c, s * 0.15, -s * 0.1, s * 1.0, s * 0.2, 2); fs(c);
      c.fillStyle = T.light; c.beginPath(); c.arc(0, 0, s * 0.36, 0, 7); fs(c);
      c.fillStyle = T.main; c.beginPath(); c.arc(-s * 0.06, -s * 0.06, s * 0.16, 0, 7); c.fill();
    } else if (type === 'obusier') {
      c.fillStyle = '#2d2622';
      for (const wx of [-0.6, -0.05, 0.5]) for (const wy of [-1, 1]) { c.beginPath(); c.ellipse(wx * s, wy * s * 0.6, s * 0.22, s * 0.15, 0, 0, 7); fs(c); }
      c.fillStyle = T.main; rr(c, -s * 0.88, -s * 0.44, s * 1.6, s * 0.88, 5); fs(c);
      c.fillStyle = T.dark; rr(c, -s * 0.8, -s * 0.36, s * 0.5, s * 0.72, 3); c.fill();
      c.fillStyle = '#3a322d'; c.beginPath(); c.arc(s * 0.1, 0, s * 0.4, 0, 7); fs(c);
      c.fillStyle = '#26201c'; rr(c, s * 0.05, -s * 0.16, s * 1.25, s * 0.32, 3); fs(c);
      c.fillStyle = '#4c433c'; rr(c, s * 1.1, -s * 0.21, s * 0.22, s * 0.42, 2); fs(c);
      c.fillStyle = T.light; c.beginPath(); c.arc(s * 0.1, 0, s * 0.14, 0, 7); c.fill();
    } else if (type === 'glaneur') {
      c.fillStyle = '#2d2622';
      for (const wx of [-0.45, 0.45]) for (const wy of [-1, 1]) { rr(c, wx * s - s * 0.2, wy * s * 0.62 - s * 0.14, s * 0.4, s * 0.28, 3); fs(c); }
      c.fillStyle = '#c8bfb2';
      c.beginPath(); c.moveTo(s * 0.55, -s * 0.62); c.lineTo(s * 1.05, -s * 0.5); c.quadraticCurveTo(s * 1.25, 0, s * 1.05, s * 0.5); c.lineTo(s * 0.55, s * 0.62); c.closePath(); fs(c);
      c.strokeStyle = 'rgba(40,30,25,.6)'; c.lineWidth = 1;
      c.beginPath(); for (let i = -2; i <= 2; i++) { c.moveTo(s * 0.9, i * s * 0.18); c.lineTo(s * 1.15, i * s * 0.2); } c.stroke();
      c.strokeStyle = '#160d08'; c.lineWidth = 1.5;
      c.fillStyle = T.main; c.beginPath(); c.ellipse(0, 0, s * 0.72, s * 0.58, 0, 0, 7); fs(c);
      c.fillStyle = '#2a2420'; rr(c, -s * 0.5, -s * 0.34, s * 0.62, s * 0.68, 3); fs(c);
      const carry = extra.carry || 0;
      for (let i = 0; i < carry; i++) {
        const gx = -s * 0.32 + i * s * 0.26;
        c.fillStyle = '#7ff3ff';
        c.beginPath(); c.moveTo(gx, -s * 0.2); c.lineTo(gx + s * 0.11, 0); c.lineTo(gx, s * 0.2); c.lineTo(gx - s * 0.11, 0); c.closePath(); c.fill();
      }
      c.fillStyle = T.light; c.beginPath(); c.arc(s * 0.38, 0, s * 0.12, 0, 7); c.fill();
    } else if (type === 'vedette') {
      c.fillStyle = 'rgba(255,255,255,.25)';
      c.beginPath(); c.moveTo(-s * 0.9, -s * 0.42); c.lineTo(-s * 1.5, -s * 0.7); c.lineTo(-s * 1.5, -s * 0.5); c.closePath(); c.fill();
      c.beginPath(); c.moveTo(-s * 0.9, s * 0.42); c.lineTo(-s * 1.5, s * 0.7); c.lineTo(-s * 1.5, s * 0.5); c.closePath(); c.fill();
      c.fillStyle = T.main;
      c.beginPath(); c.moveTo(s * 1.1, 0); c.quadraticCurveTo(s * 0.5, -s * 0.62, -s * 0.9, -s * 0.48); c.lineTo(-s * 0.9, s * 0.48); c.quadraticCurveTo(s * 0.5, s * 0.62, s * 1.1, 0); c.closePath(); fs(c);
      c.fillStyle = '#e8e1d6';
      c.beginPath(); c.moveTo(s * 0.8, 0); c.quadraticCurveTo(s * 0.35, -s * 0.4, -s * 0.75, -s * 0.32); c.lineTo(-s * 0.75, s * 0.32); c.quadraticCurveTo(s * 0.35, s * 0.4, s * 0.8, 0); c.closePath(); c.fill();
      c.fillStyle = T.dark; rr(c, -s * 0.55, -s * 0.22, s * 0.55, s * 0.44, 3); fs(c);
      c.fillStyle = '#9fd6ff'; c.fillRect(-s * 0.12, -s * 0.16, s * 0.1, s * 0.32);
      c.fillStyle = '#2d2622'; rr(c, s * 0.2, -s * 0.07, s * 0.65, s * 0.14, 2); fs(c);
      c.beginPath(); c.arc(s * 0.25, 0, s * 0.14, 0, 7); fs(c);
    } else if (type === 'barge') {
      c.fillStyle = '#56616b'; rr(c, -s * 1.0, -s * 0.66, s * 2.0, s * 1.32, 7); fs(c);
      c.fillStyle = T.main; rr(c, -s * 1.0, -s * 0.66, s * 0.36, s * 1.32, 5); fs(c);
      c.fillStyle = '#39424a';
      rr(c, -s * 0.5, -s * 0.5, s * 0.66, s * 1.0, 3); fs(c);
      rr(c, s * 0.22, -s * 0.5, s * 0.66, s * 1.0, 3); fs(c);
      const held = extra.cargo || [];
      held.forEach((t, i) => {
        const bx = i === 0 ? -s * 0.17 : s * 0.55;
        c.fillStyle = T.light; c.beginPath(); c.arc(bx, 0, s * 0.22, 0, 7); fs(c);
        c.fillStyle = '#2a2420'; c.font = `700 ${Math.round(s * 0.36)}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText(TYPES[t].nom[0], bx, s * 0.02);
      });
    }
    c.restore();
  }
  const FONT = '"Avenir Next", "Segoe UI", system-ui, sans-serif';

  function drawUnit(c, u, x, y, t) {
    const T = TEAM[u.owner], s = R * 0.62, isStuck = stuck(u);
    c.save();
    if (isStuck) c.globalAlpha = 0.75;
    drawUnitBody(c, u.type, u.owner, x, y, u.f, { carry: u.carry, cargo: u.type === 'barge' ? cargo(u.id).map((v) => v.type) : null });
    c.restore();
    // structure points
    const max = TYPES[u.type].pv;
    if (max > 1) {
      for (let i = 0; i < max; i++) {
        c.fillStyle = i < u.pv ? T.light : '#3a2a24';
        c.strokeStyle = '#160d08'; c.lineWidth = 1;
        rr(c, x - 9 + i * 10, y + s + 1, 8, 4, 1.5); c.fill(); c.stroke();
      }
    }
    if (u.carry && u.type === 'glaneur') {
      c.fillStyle = '#0d2a30'; c.beginPath(); c.arc(x + s * 0.95, y - s * 0.85, 7, 0, 7); c.fill();
      c.fillStyle = '#7ff3ff'; c.font = `800 10px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(u.carry, x + s * 0.95, y - s * 0.83);
    }
    if (isStuck) {
      c.strokeStyle = TYPES[u.type].naval ? '#e8c590' : '#bfefff'; c.lineWidth = 2; c.lineCap = 'round';
      for (let k = 0; k < 2; k++) {
        c.beginPath();
        for (let i = 0; i <= 12; i++) {
          const px = x - 13 + i * 26 / 12, py = y + 4 + k * 6 + Math.sin(i * 1.1 + t / 300) * 2;
          i ? c.lineTo(px, py) : c.moveTo(px, py);
        }
        c.stroke();
      }
    }
    if (u.fired && u.owner === G.cur && G.phase === 'play') {
      c.fillStyle = 'rgba(20,14,10,.85)'; c.beginPath(); c.arc(x - s * 0.95, y - s * 0.85, 6, 0, 7); c.fill();
      c.strokeStyle = '#9a8a7e'; c.lineWidth = 1.5;
      c.beginPath(); c.moveTo(x - s * 0.95 - 3, y - s * 0.85 - 3); c.lineTo(x - s * 0.95 + 3, y - s * 0.85 + 3); c.stroke();
    }
  }

  function drawModule(c, p, x, y, t, rise = 0) {
    const T = TEAM[p];
    c.save();
    c.translate(x, y - rise);
    if (rise < 1) {
      c.fillStyle = 'rgba(0,0,0,.4)';
      c.beginPath(); c.ellipse(3, 5 + rise, R * 0.95, R * 0.78, 0, 0, 7); c.fill();
    }
    c.strokeStyle = '#120c0a'; c.lineWidth = 2; c.lineJoin = 'round';
    for (let i = 0; i < 3; i++) {
      const a = Math.PI / 2 + i * (2 * Math.PI / 3);
      c.beginPath(); c.moveTo(Math.cos(a) * R * 0.5, Math.sin(a) * R * 0.5); c.lineTo(Math.cos(a) * R * 0.98, Math.sin(a) * R * 0.98); c.stroke();
      c.fillStyle = '#4a525b'; c.beginPath(); c.arc(Math.cos(a) * R * 0.98, Math.sin(a) * R * 0.98, 3.5, 0, 7); c.fill(); c.stroke();
    }
    hexPath(c, 0, 0, R * 0.8); c.fillStyle = '#3c444d'; c.fill(); c.stroke();
    hexPath(c, 0, 0, R * 0.64); c.fillStyle = T.main; c.fill();
    c.strokeStyle = T.dark; c.lineWidth = 1.2;
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i;
      c.beginPath(); c.moveTo(Math.cos(a) * R * 0.4, Math.sin(a) * R * 0.4); c.lineTo(Math.cos(a) * R * 0.64, Math.sin(a) * R * 0.64); c.stroke();
    }
    const g = c.createRadialGradient(-4, -5, 1, 0, 0, R * 0.42);
    g.addColorStop(0, '#f4f8fb'); g.addColorStop(0.6, '#a9b5c0'); g.addColorStop(1, '#5d6873');
    c.fillStyle = g; c.strokeStyle = '#120c0a'; c.lineWidth = 1.6;
    c.beginPath(); c.arc(0, 0, R * 0.4, 0, 7); c.fill(); c.stroke();
    // the turret
    c.fillStyle = '#2d2622'; rr(c, 0, -2.5, R * 0.62, 5, 2); c.fill();
    c.fillStyle = (Math.floor(t / 600) % 2) ? T.light : T.main;
    c.beginPath(); c.arc(0, -R * 0.2, 2.5, 0, 7); c.fill();
    if (rise > 0) {
      const fl = c.createRadialGradient(0, R * 0.8, 0, 0, R * 0.8, R * 1.2);
      fl.addColorStop(0, 'rgba(255,240,200,.95)'); fl.addColorStop(0.4, 'rgba(255,150,60,.6)'); fl.addColorStop(1, 'rgba(255,100,40,0)');
      c.fillStyle = fl; c.beginPath(); c.arc(0, R * 0.8, R * 1.2, 0, 7); c.fill();
    }
    c.restore();
  }

  function drawModuleBadges(c, p, x, y) {
    const aboard = G.units.filter((u) => u.owner === p && u.in === 'M').length;
    const P = G.players[p];
    c.font = `800 10px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
    if (aboard) {
      c.fillStyle = 'rgba(15,10,8,.9)'; rr(c, x + R * 0.42, y + R * 0.42, 18, 14, 4); c.fill();
      c.fillStyle = TEAM[p].light; c.fillText(aboard, x + R * 0.42 + 9, y + R * 0.42 + 7.5);
    }
    if (P.stock) {
      c.fillStyle = 'rgba(15,10,8,.9)'; rr(c, x + R * 0.36, y - R * 0.86, 24, 14, 4); c.fill();
      c.fillStyle = '#7ff3ff';
      const gx = x + R * 0.36 + 7, gy = y - R * 0.86 + 7;
      c.beginPath(); c.moveTo(gx, gy - 4.5); c.lineTo(gx + 3, gy); c.lineTo(gx, gy + 4.5); c.lineTo(gx - 3, gy); c.closePath(); c.fill();
      c.fillText(P.stock, gx + 9, gy + 0.5);
    }
  }

  function drawCrystals(c, q, r, n, t) {
    const x = cx(q), y = cy(q, r), under = wet(q, r);
    c.save();
    c.globalAlpha = under ? 0.45 : 1;
    const pulse = 0.8 + 0.2 * Math.sin(t / 500 + q + r);
    const g = c.createRadialGradient(x, y, 0, x, y, 16);
    g.addColorStop(0, `rgba(127,243,255,${0.45 * pulse})`); g.addColorStop(1, 'rgba(127,243,255,0)');
    c.fillStyle = g; c.beginPath(); c.arc(x, y, 16, 0, 7); c.fill();
    const spots = [[0, -1, 1], [-6, 3, 0.75], [6, 4, 0.8]];
    for (let i = 0; i < Math.min(3, n + 1); i++) {
      const [ox, oy, k] = spots[i];
      const px = x + ox, py = y + oy, w = 4.5 * k, h = 10 * k;
      c.fillStyle = '#2bb9cc'; c.strokeStyle = '#0b4954'; c.lineWidth = 1;
      c.beginPath(); c.moveTo(px, py - h); c.lineTo(px + w, py - h * 0.25); c.lineTo(px, py + h * 0.45); c.lineTo(px - w, py - h * 0.25); c.closePath(); c.fill(); c.stroke();
      c.fillStyle = '#bffaff';
      c.beginPath(); c.moveTo(px, py - h); c.lineTo(px + w, py - h * 0.25); c.lineTo(px, py - h * 0.05); c.closePath(); c.fill();
    }
    if (n > 1) {
      c.font = `800 10px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillStyle = 'rgba(8,30,35,.9)'; c.beginPath(); c.arc(x + 10, y - 9, 7, 0, 7); c.fill();
      c.fillStyle = '#bffaff'; c.fillText(n, x + 10, y - 8.5);
    }
    c.restore();
  }

  // ================================================================ drawing: a frame
  function render() {
    const t = now();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // terrain, cross-faded while the tide turns
    const shown = preview ? G.forecast[0] : G.tide;
    ctx.drawImage(terrain[shown], 0, 0, W, H);
    if (tideFade && !preview) {
      const k = (t - tideFade.t0) / 1100;
      if (k >= 1) tideFade = null;
      else { ctx.globalAlpha = 1 - k; ctx.drawImage(terrain[tideFade.from], 0, 0, W, H); ctx.globalAlpha = 1; }
    }
    // glints on the water
    ctx.strokeStyle = 'rgba(220,250,255,.14)'; ctx.lineWidth = 1.2; ctx.lineCap = 'round';
    ctx.beginPath();
    for (let r = 0; r < ROWS; r++) for (let q = 0; q < COLS; q++) {
      if (!wet(q, r, shown)) continue;
      for (let i = 0; i < 2; i++) {
        const ph = t / 1400 + hash(q, r, 90 + i) * 6.3;
        const x = cx(q) + (hash(q, r, 92 + i) - 0.5) * 26 + Math.sin(ph) * 3, y = cy(q, r) + (hash(q, r, 94 + i) - 0.5) * 24;
        const len = 3 + 3 * (0.5 + 0.5 * Math.sin(ph * 1.3));
        ctx.moveTo(x - len, y); ctx.lineTo(x + len, y);
      }
    }
    ctx.stroke();

    // where a module may land
    if (G.phase === 'landing' && !G.players[G.cur].ia) {
      // dim every hex but the possible sites, and outline those
      ctx.fillStyle = 'rgba(8,5,4,.45)';
      ctx.strokeStyle = TEAM[G.cur].light; ctx.lineWidth = 2;
      for (let r = 0; r < ROWS; r++) for (let q = 0; q < COLS; q++) {
        hexPath(ctx, cx(q), cy(q, r), R + 0.5);
        if (!landingOK(G.cur, q, r)) { ctx.fill(); continue; }
        hexPath(ctx, cx(q), cy(q, r), R - 2.5);
        ctx.globalAlpha = 0.65 + 0.35 * Math.sin(t / 300);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }

    for (let r = 0; r < ROWS; r++) for (let q = 0; q < COLS; q++) {
      const n = cell(q, r).cr;
      if (n) drawCrystals(ctx, q, r, n, t);
    }

    // where the selected unit can go
    const mine = sel && sel.unit && U(sel.unit) && U(sel.unit).owner === G.cur && myTurn();
    if (mine && nodes) {
      ctx.font = `700 10px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (const n of nodes.values()) {
        if (!isDest(n)) continue;
        const x = cx(n.q), y = cy(n.q, n.r);
        if (n.end === 'hex') {
          ctx.fillStyle = 'rgba(255,245,220,.18)'; hexPath(ctx, x, y, R - 2); ctx.fill();
          ctx.fillStyle = 'rgba(255,245,220,.85)'; ctx.fillText(n.c, x, y + R * 0.6);
        } else {
          ctx.strokeStyle = 'rgba(255,245,220,.9)'; ctx.lineWidth = 2; ctx.setLineDash([4, 3]);
          hexPath(ctx, x, y, R - 3); ctx.stroke(); ctx.setLineDash([]);
        }
      }
    }

    const moving = new Set(anims.filter((a) => a.kind === 'move' && t < a.t0 + a.dur).map((a) => a.id));
    for (let p = 0; p < 2; p++) {
      const m = G.players[p].module;
      if (!m) continue;
      const land = anims.find((a) => a.kind === 'land' && a.p === p && t < a.t0 + a.dur);
      let rise = 0;
      if (land) { const k = Math.min(1, (t - land.t0) / land.dur); rise = (1 - k) * (1 - k) * 120; }
      if (G.phase === 'over') rise = Math.min(200, Math.max(0, (t - (G.overAt || t)) / 12));
      drawModule(ctx, p, cx(m.q), cy(m.q, m.r), t, rise);
      if (!rise) drawModuleBadges(ctx, p, cx(m.q), cy(m.q, m.r));
    }
    for (const u of G.units) {
      if (u.in || moving.has(u.id)) continue;
      drawUnit(ctx, u, cx(u.q), cy(u.q, u.r), t);
    }
    // units on the way
    for (const a of anims) {
      if (a.kind !== 'move' || t >= a.t0 + a.dur) continue;
      const k = Math.max(0, Math.min(1, (t - a.t0) / Math.max(1, a.dur - 40))) * (a.pts.length - 1);
      const i = Math.min(a.pts.length - 2, Math.floor(k)), f = k - i;
      if (a.pts.length < 2) continue;
      const [x1, y1] = a.pts[i], [x2, y2] = a.pts[i + 1];
      drawUnitBody(ctx, a.type, a.owner, x1 + (x2 - x1) * f, y1 + (y2 - y1) * f, Math.atan2(y2 - y1, x2 - x1));
    }

    // the selection, and what it can hit
    if (sel) {
      const p = sel.unit ? U(sel.unit) && posOf(U(sel.unit)) : G.players[sel.module].module;
      if (p) {
        ctx.strokeStyle = '#ffe066'; ctx.lineWidth = 2.6;
        hexPath(ctx, cx(p.q), cy(p.q, p.r), R - 1.5); ctx.stroke();
      }
      const owner = sel.unit ? U(sel.unit) && U(sel.unit).owner : sel.module;
      if (owner === G.cur && myTurn()) {
        for (const v of targets(G.cur, sel.unit || 'M')) {
          const x = cx(v.q), y = cy(v.q, v.r), pul = 1 + 0.08 * Math.sin(t / 150);
          ctx.strokeStyle = '#ff3b3b'; ctx.lineWidth = 2.4;
          ctx.beginPath(); ctx.arc(x, y, R * 0.78 * pul, 0, 7); ctx.stroke();
          ctx.beginPath();
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(x + dx * R * 0.6, y + dy * R * 0.6); ctx.lineTo(x + dx * R * 0.95, y + dy * R * 0.95); }
          ctx.stroke();
        }
      }
    }
    // the path to where the pointer is
    if (mine && nodes && hover) {
      const n = nodes.get(idx(hover[0], hover[1]));
      if (isDest(n)) {
        const pts = pathTo(nodes, n);
        ctx.strokeStyle = TEAM[G.cur].light; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.setLineDash([2, 6]);
        ctx.beginPath();
        pts.forEach(([q, r], i) => (i ? ctx.lineTo(cx(q), cy(q, r)) : ctx.moveTo(cx(q), cy(q, r))));
        ctx.stroke(); ctx.setLineDash([]);
      }
    }
    if (hover && !(G.phase === 'landing' && G.players[G.cur].ia)) {
      ctx.strokeStyle = 'rgba(255,255,255,.4)'; ctx.lineWidth = 1.5;
      hexPath(ctx, cx(hover[0]), cy(hover[0], hover[1]), R - 1); ctx.stroke();
    }

    // shots, explosions, sparks
    for (const a of anims) {
      const k = (t - a.t0) / a.dur;
      if (k < 0 || k >= 1) continue;
      if (a.kind === 'shot') {
        const [x1, y1] = a.from, [x2, y2] = a.to;
        const px = x1 + (x2 - x1) * k, py = y1 + (y2 - y1) * k - (a.big ? Math.sin(k * Math.PI) * 40 : 0);
        ctx.strokeStyle = `rgba(255,220,140,${0.5 * (1 - k)})`; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(px, py); ctx.stroke();
        ctx.fillStyle = '#fff3c4'; ctx.beginPath(); ctx.arc(px, py, a.big ? 4 : 3, 0, 7); ctx.fill();
        if (k > 0.85) { ctx.fillStyle = 'rgba(255,170,60,.8)'; ctx.beginPath(); ctx.arc(x2, y2, 10 * (k - 0.85) / 0.15 + 4, 0, 7); ctx.fill(); }
      } else if (a.kind === 'boom') {
        const [x, y] = a.at;
        const g = ctx.createRadialGradient(x, y, 0, x, y, R * (0.4 + k));
        g.addColorStop(0, `rgba(255,250,220,${1 - k})`); g.addColorStop(0.4, `rgba(255,140,40,${0.85 * (1 - k)})`); g.addColorStop(1, 'rgba(120,30,10,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, R * (0.4 + k), 0, 7); ctx.fill();
        ctx.strokeStyle = `rgba(255,200,120,${1 - k})`; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(x, y, R * 1.3 * k, 0, 7); ctx.stroke();
      } else if (a.kind === 'spark') {
        const [x, y] = a.at;
        ctx.fillStyle = `rgba(191,250,255,${1 - k})`;
        for (let i = 0; i < 6; i++) {
          const ang = i * Math.PI / 3 + k;
          ctx.beginPath(); ctx.arc(x + Math.cos(ang) * 16 * k, y - 6 + Math.sin(ang) * 12 * k - 10 * k, 2, 0, 7); ctx.fill();
        }
      }
    }
    if (anims.length && anims.every((a) => t >= a.t0 + a.dur)) anims = [];

    if (preview) {
      ctx.fillStyle = 'rgba(10,20,30,.85)'; rr(ctx, W / 2 - 150, 8, 300, 26, 13); ctx.fill();
      ctx.fillStyle = '#bfefff'; ctx.font = `700 13px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(`Aperçu : marée ${TIDES[G.forecast[0]]} au prochain tour`, W / 2, 21);
    }
  }

  function frame() {
    render();
    requestAnimationFrame(frame);
  }

  // ================================================================ the page around the map
  const myTurn = () => G.phase !== 'over' && !G.players[G.cur].ia && !busy;

  function fit() {
    const board = $('board');
    const bw = board.clientWidth - 20, bh = board.clientHeight - 20;
    const narrow = innerWidth <= 860;
    const k = narrow ? bw / W : Math.min(bw / W, bh / H);
    canvas.style.width = `${Math.floor(W * k)}px`;
    canvas.style.height = `${Math.floor(H * k)}px`;
    const want = Math.min(3, Math.max(1, (window.devicePixelRatio || 1) * Math.max(1, k)));
    if (Math.abs(want - dpr) > 0.01 || canvas.width !== Math.round(W * want)) {
      dpr = want;
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      if (G) buildTerrain();
    }
  }

  function ui() {
    const P = G.players[G.cur];
    // top bar
    $('round').textContent = G.phase === 'landing' ? 'Atterrissage' : G.phase === 'over' ? 'Partie terminée' : `Tour ${G.round} / ${ROUNDS}`;
    $('tide').innerHTML = `Marée <span class="now">${TIDES[G.tide]}</span> <span class="next">→ ${TIDES[G.forecast[0]]} → ${TIDES[G.forecast[1]]}</span>`;
    $('tide').classList.toggle('preview', preview);
    $('scores').innerHTML = [0, 1].map((p) => `<span class="chip p${p}${p === G.cur && G.phase !== 'over' ? ' cur' : ''}" title="Cristaux déposés dans le module">${teamName(p)} ◆ <b>${G.players[p].stock}</b></span>`).join('');

    // whose turn
    let turn = '';
    if (G.phase === 'over') {
      const res = G.result;
      turn = `<div class="who">${res.w < 0 ? 'Égalité' : `Victoire : ${teamName(res.w)}`}</div><div class="sub">${teamName(0)} ${res.s[0].total} pts · ${teamName(1)} ${res.s[1].total} pts</div>`;
    } else {
      turn = `<div class="who p${G.cur}">${playerName(G.cur)} · ${teamName(G.cur)}</div>`;
      if (G.phase === 'play') {
        turn += `<div class="energy" title="Énergie">${'<i></i>'.repeat(P.energy)}</div>`;
        turn += `<div class="sub">Énergie : <b>${P.energy}</b>${P.energy > KEEP ? ` — ${KEEP} au plus seront gardés` : ''}</div>`;
      }
      if (busy) turn += '<div class="sub">L’ordinateur réfléchit…</div>';
    }
    $('turn').innerHTML = turn;

    // the selection
    $('sel').innerHTML = selectionHTML();
    for (const b of $('sel').querySelectorAll('[data-pick]')) b.onclick = () => select({ unit: +b.dataset.pick });
    const col = $('sel').querySelector('[data-collect]');
    if (col) col.onclick = () => doAct({ k: 'collect', id: +col.dataset.collect });

    $('undo').disabled = !myTurn() || !undo.length || G.phase !== 'play';
    $('end').disabled = !myTurn() || G.phase !== 'play';
    $('end').textContent = G.phase === 'play' && G.round === ROUNDS && G.cur !== opener(G.round) ? 'Fin de la partie' : 'Fin du tour';

    $('log').innerHTML = G.log.slice(0, 60).map((l) => `<p class="${l.c}">${l.h}</p>`).join('');
  }

  function selectionHTML() {
    if (G.phase === 'landing') {
      return G.players[G.cur].ia ? '<p class="hint">L’ordinateur choisit son site…</p>'
        : `<p class="hint">Cliquez sur une case éclairée pour poser votre module. Il faut une plaine libre de votre côté (${G.cur === 0 ? 'à gauche' : 'à droite'}), assez loin du module adverse. Les cristaux (◆) valent cher : posez-vous près d’eux.</p>`;
    }
    if (!sel) {
      if (G.phase === 'over') return '<p class="hint">Les modules ont décollé. « Nouvelle partie » pour rejouer.</p>';
      return '<p class="hint">Cliquez sur une de vos unités, ou sur votre module pour voir ce qu’il contient. Survolez une case pour voir son terrain.</p>' + hoverHTML();
    }
    if (sel.module !== undefined) {
      const p = sel.module, P = G.players[p], aboard = G.units.filter((u) => u.owner === p && u.in === 'M');
      let h = `<h3>Module ${teamName(p)}</h3><div class="stats">◆ ${cristaux(P.stock)} déposé${P.stock > 1 ? 's' : ''} · tourelle : portée ${TURRET.range}, tir ${TURRET.cost} d’énergie</div>`;
      if (p === G.cur && G.phase === 'play') {
        h += `<div class="state">${P.turret ? 'La tourelle a tiré ce tour.' : targets(p, 'M').length ? 'Cliquez sur une cible cerclée de rouge pour tirer.' : 'Aucune cible à portée de la tourelle.'}</div>`;
      }
      h += aboard.length ? `<p class="desc">${p === G.cur && G.phase === 'play' ? 'À bord (cliquez pour faire sortir) :' : 'À bord :'}</p><div class="row">${aboard.map((u) => pickButton(u)).join('')}</div>` : '<p class="desc">Personne à bord.</p>';
      return h;
    }
    const u = U(sel.unit);
    if (!u) return '';
    const t = TYPES[u.type], pos = posOf(u);
    let h = `<h3>${t.nom} <span style="color:${TEAM[u.owner].main}">${teamName(u.owner)}</span></h3>`;
    const range = t.portee ? (shooter(u.owner, u.id) || { range: t.portee }).range : 0;
    h += `<div class="stats">Structure ${u.pv}/${t.pv} · ${t.naval ? 'eau' : 'terre'}${t.portee ? ` · portée ${range} · tir ${t.tir}` : ''}${u.type === 'glaneur' ? ` · cristaux ${u.carry}/${SOUTE}` : ''}</div>`;
    let state = '';
    if (u.in === 'M') state = 'À bord du module.';
    else if (u.in) state = 'À bord de la barge.';
    else if (stuck(u)) state = `<span class="warn">Immobilisé${t.naval ? 'e' : ''} : ${t.naval ? 'la mer s’est retirée' : 'la case est sous l’eau'}.</span>`;
    else state = `Sur ${TERRAIN[cell(pos.q, pos.r).e].toLowerCase()}${wet(pos.q, pos.r) ? ' (sous l’eau)' : ''}.`;
    if (u.fired) state += ' A tiré ce tour.';
    h += `<div class="state">${state}</div><p class="desc">${t.desc}</p>`;
    if (u.owner === G.cur && myTurn()) {
      const row = [];
      if (u.type === 'glaneur' && !u.in && cell(u.q, u.r).cr && u.carry < SOUTE) {
        row.push(`<button type="button" data-collect="${u.id}" ${canCollect(u) ? '' : 'disabled'} title="Touche R">Ramasser (1)</button>`);
      }
      if (u.type === 'barge') {
        const held = cargo(u.id);
        if (held.length) h += `<p class="desc">Chargement (cliquez pour débarquer) :</p>`;
        row.push(...held.map(pickButton));
      }
      if (row.length) h += `<div class="row">${row.join('')}</div>`;
      if (t.portee && !u.in && !stuck(u) && !u.fired) {
        const n = targets(u.owner, u.id).length;
        h += `<p class="hint">${n ? `${n} cible${n > 1 ? 's' : ''} à portée : cliquez dessus pour tirer.` : G.players[u.owner].energy < t.tir ? 'Pas assez d’énergie pour tirer.' : 'Aucune cible à portée.'}</p>`;
      }
    } else if (u.type === 'barge' && cargo(u.id).length) {
      h += `<p class="desc">Chargement : ${cargo(u.id).map((v) => TYPES[v.type].nom).join(', ')}.</p>`;
    }
    return h;
  }
  function pickButton(u) {
    const t = TYPES[u.type];
    const extra = u.type === 'glaneur' && u.carry ? ` ◆${u.carry}` : t.pv > 1 ? ` ${u.pv}/${t.pv}` : '';
    return `<button type="button" data-pick="${u.id}" class="${sel && sel.unit === u.id ? 'on' : ''}">${t.nom}${extra}</button>`;
  }
  function hoverHTML() {
    if (!hover) return '';
    const [q, r] = hover, c = cell(q, r);
    return `<p class="desc">${TERRAIN[c.e]} : ${wet(q, r) ? 'sous l’eau' : 'à sec'} à marée ${TIDES[G.tide]}${c.e === RECIF ? ' (à sec seulement à marée basse)' : c.e === MARAIS ? ' (sous l’eau à marée haute)' : c.e === CRETE ? ' (2 d’énergie pour y monter)' : ''}${c.cr ? ` · ◆ ${c.cr}` : ''}</p>`;
  }

  function select(s) {
    sel = s;
    nodes = null;
    if (sel && sel.unit) {
      const u = U(sel.unit);
      if (!u) sel = null;
      else if (u.owner === G.cur && G.phase === 'play') nodes = reach(u, G.players[G.cur].energy);
    }
    ui();
  }

  function doAct(a) {
    if (!myTurn()) return;
    const snap = JSON.stringify(G);
    if (!act(a)) return;
    if (a.k !== 'end' && a.k !== 'land') undo.push(snap);
    if (a.k === 'move') {
      const u = U(a.id);
      select(u ? { unit: u.id } : null);
    } else if (a.k === 'end' || a.k === 'land') {
      // turnStart did the rest
    } else select(sel);
    save();
    ui();
  }

  function onClick(q, r) {
    if (!myTurn()) return;
    if (preview) { preview = false; }
    if (G.phase === 'landing') {
      if (landingOK(G.cur, q, r)) doAct({ k: 'land', q, r });
      else toast('Choisissez une case de plaine éclairée.');
      return;
    }
    if (sel) {
      const owner = sel.unit ? U(sel.unit) && U(sel.unit).owner : sel.module;
      if (owner === G.cur) {
        const v = unitAt(q, r), id = sel.unit || 'M';
        if (v && v.owner !== G.cur && targets(G.cur, id).includes(v)) { doAct({ k: 'fire', id, target: v.id }); return; }
        if (sel.unit && nodes && isDest(nodes.get(idx(q, r)))) { doAct({ k: 'move', id: sel.unit, q, r }); return; }
      }
    }
    const u = unitAt(q, r), m = moduleAt(q, r);
    if (u) select(sel && sel.unit === u.id ? null : { unit: u.id });
    else if (m >= 0) select(sel && sel.module === m ? null : { module: m });
    else select(null);
  }

  function showOver() {
    if (G.phase !== 'over' || !G.result) return;     // a new game was started in the meantime
    const res = G.result;
    G.overAt = now();
    const human = G.mode === 'ia';
    $('over-title').textContent = res.w < 0 ? 'Égalité !' : human ? (res.w === 0 ? 'Vous avez gagné !' : 'L’ordinateur l’emporte') : `Victoire de ${playerName(res.w)} (${teamName(res.w)}) !`;
    const row = (label, f) => `<tr><td>${label}</td>${[0, 1].map((p) => `<td class="p${p}">${f(p)}</td>`).join('')}</tr>`;
    $('over-body').innerHTML = `<p class="tag">Les deux modules ont décollé. Ce qui est resté sur la planète est perdu.${res.w >= 0 && res.s[0].total === res.s[1].total ? ' À égalité de points, le plus de cristaux l\u2019emporte.' : ''}</p><table>
      <tr><th></th>${[0, 1].map((p) => `<th class="p${p}">${teamName(p)}${human ? (p === 0 ? ' (vous)' : ' (ordinateur)') : ''}</th>`).join('')}</tr>
      ${row('Cristaux à bord (×2)', (p) => res.s[p].cr)}
      ${row('Unités à bord (×1)', (p) => res.s[p].n)}
      ${row('Unités perdues', (p) => FORCE.length - res.s[p].n)}
      <tr class="total"><td>Points</td>${[0, 1].map((p) => `<td class="p${p}">${res.s[p].total}</td>`).join('')}</tr></table>`;
    ui();
    $('over').showModal();
  }

  function openMenu() {
    $('resume').hidden = !(G && G.phase !== 'over' && G.started);
    const cv = $('cover'), c = cv.getContext('2d');
    c.drawImage(canvas, canvas.width * 0.18, canvas.height * 0.22, canvas.width * 0.64, canvas.height * 0.64 * (200 / 560) * (W / H), 0, 0, 560, 200);
    const g = c.createLinearGradient(0, 0, 0, 200);
    g.addColorStop(0, 'rgba(28,22,19,0)'); g.addColorStop(1, 'rgba(28,22,19,.7)');
    c.fillStyle = g; c.fillRect(0, 0, 560, 200);
    if (!$('menu').open) $('menu').showModal();
  }

  function start(mode) {
    aiToken++; busy = false;
    newState(mode);
    G.started = true;
    $('menu').close();
    $('over').close();
    turnStart();
    ui();
  }

  // ---------------------------------------------------------------- input
  function pointerHex(e) {
    const rect = canvas.getBoundingClientRect();
    return hexAt((e.clientX - rect.left) * (W / rect.width), (e.clientY - rect.top) * (H / rect.height));
  }
  canvas.addEventListener('pointermove', (e) => {
    const h = pointerHex(e);
    if (String(h) !== String(hover)) { hover = h; if (!sel) ui(); }
  });
  canvas.addEventListener('pointerleave', () => { hover = null; if (!sel) ui(); });
  canvas.addEventListener('click', (e) => { const h = pointerHex(e); if (h) onClick(h[0], h[1]); });
  canvas.addEventListener('contextmenu', (e) => { e.preventDefault(); select(null); });

  $('end').onclick = () => doAct({ k: 'end' });
  $('undo').onclick = doUndo;
  function doUndo() {
    if (!myTurn() || !undo.length) return;
    G = JSON.parse(undo.pop());
    anims = [];
    select(sel && sel.unit && !U(sel.unit) ? null : sel);
    save();
  }
  $('tide').onclick = () => { preview = !preview; ui(); };
  $('show-rules').onclick = () => $('rules').showModal();
  $('menu-rules').onclick = () => $('rules').showModal();
  $('show-menu').onclick = openMenu;
  $('new-ia').onclick = () => start('ia');
  $('new-duo').onclick = () => start('duo');
  $('resume').onclick = () => $('menu').close();
  $('again').onclick = () => { $('over').close(); openMenu(); };
  $('look').onclick = () => $('over').close();
  $('menu').addEventListener('cancel', (e) => { if (!G.started) e.preventDefault(); });
  // a saved game where it was the computer's turn: it carries on once the menu is closed
  $('menu').addEventListener('close', () => { if (G.phase !== 'over' && G.players[G.cur].ia && !busy) runAI(); });

  addEventListener('keydown', (e) => {
    if (e.altKey || document.querySelector('dialog[open]')) return;
    const k = e.key.toLowerCase();
    if (e.metaKey && k !== 'z') return;
    if (k === 'escape') select(null);
    else if (k === 'z' && !e.shiftKey) { e.preventDefault(); doUndo(); }
    else if (k === 'm' && !e.ctrlKey) { preview = !preview; ui(); }
    else if (k === 'r' && !e.ctrlKey && sel && sel.unit && canCollect(U(sel.unit)) && U(sel.unit).owner === G.cur) doAct({ k: 'collect', id: sel.unit });
  });
  addEventListener('resize', fit);

  // ---------------------------------------------------------------- boot
  G = load();
  if (G) G.started = true;
  else newState('ia');
  fit();
  ui();
  requestAnimationFrame(() => {
    frame();
    if (G.phase === 'over') { G.overAt = now() - 5000; ui(); }
    openMenu();
  });

  // for tests and the curious: the game's state and its rules
  window.marees = { get G() { return G; }, act, reach, aiChoose, score, landingOK, stuck, targets, field, start, ROUNDS, art: { unit: drawUnitBody, module: drawModule } };
})();
