'use strict';
/* Pico the Squirrel — the levels: what Pico can stand on in each, what there is to eat, and who is in the way. */

const game = { level: 0, lives: 3, nuts: 0, banked: 0, won: false, outro: 0 };   // banked: the nuts he had when the level began

const WORLD = { w: 0, h: 0 };                 // whatever falls below h is lost
const START = { x: 0, y: 0, enter: null };    // enter: how Pico arrives, 'drop' from above or 'rise' from below
const GOAL = { x: 0, y: 0 };
const WATER = { on: false, top: 0, bed: 0 };  // the river: where its surface and its bed are
let level = null;                             // the one being played

const ledges = [];        // what Pico can stand on: a flat top from x to x + w. He can jump up through one from below.
const trunks = [];        // the trees of the forest
const walls = [];         // solid rock, which nothing swims or jumps through: { x0, x1, y0, y1 }
const doors = [];         // secret passages in the trunks, each to a little game: { x, y, mini, won }

/* ------------------------------------------------------------------ building blocks */
function ledge(kind, x, y, w, flex) {
  const l = { kind, x, y, w, flex, sag: 0, sagV: 0, seed: 900 + ledges.length * 41 };
  ledges.push(l);
  return l;
}

/* A row of trees. x: middle of the trunk, w: its width, b: its branches as [height, reach].
 * Heights grow downwards, and a negative reach grows to the left. */
function growForest(trees) {
  trees.forEach((t, i) => {
    const highest = Math.min(...t.b.map(([y]) => y));
    trunks.push({ x: t.x, w: t.w, top: Math.min(highest - 200, 620) - hash(7, i) * 60, seed: 100 + i * 37 });
    t.b.forEach(([y, reach], j) => {
      const len = Math.abs(reach);
      const b = ledge('branch', reach > 0 ? t.x : t.x - len, y, len, clamp(len / 170, 0.6, 1.3));   // long branches bend more
      b.root = t.x; b.dir = Math.sign(reach); b.trunk = t.w;
      b.thick = clamp(14 + len * 0.06, 21, 30);             // at the trunk; scene.js tapers it to the tip
      b.seed = 500 + i * 53 + j * 11;
    });
  });
  // where two branches of a tree meet at the trunk, they are one bough: give them the same thickness
  for (const a of ledges) {
    for (const b of ledges) if (a.root === b.root && a.y === b.y) a.thick = b.thick = Math.max(a.thick, b.thick);
  }
}

const nut = (kind, x, y) => nuts.push({ kind, x, y, gone: 0, seed: nuts.length * 7 + 3 });

/** A row of hazelnuts, about a stride apart. */
function row(x0, x1, y, n = Math.round((x1 - x0) / 30) + 1) {
  for (let i = 0; i < n; i++) nut('nut', n > 1 ? lerp(x0, x1, i / (n - 1)) : x0, y);
}

/** Hazelnuts along the path of a full running jump from x, y: from and to are how far along it they start and end. */
function leapNuts(x, y, dir, n, from, to) {
  const up = P.jump / P.gravUp;
  for (let i = 0; i < n; i++) {
    const t = lerp(from, to, i / (n - 1)) / P.run;
    const h = t < up ? P.jump * t - P.gravUp * t * t / 2 : P.jump * up / 2 - P.gravDown * (t - up) ** 2 / 2;
    nut('nut', x + dir * t * P.run, y - h - 14);
  }
}

/** Hazelnuts strung along a line through the given points. */
function trail(points, gap = 44) {
  let owed = 0;
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1], [x1, y1] = points[i], len = Math.hypot(x1 - x0, y1 - y0);
    for (; owed <= len; owed += gap) nut('nut', lerp(x0, x1, owed / len), lerp(y0, y1, owed / len));
    owed -= len;
  }
}

/* ------------------------------------------------------------------ the three levels
 * A full jump climbs about 120 and crosses about 160, less when it also has to climb.
 * With the purple hazelnut it climbs about 255. */
const LEVELS = [
  {
    name: 'The Treetops', theme: 'forest',
    after: { title: 'Whoops!', story: 'The last branch bends a little too far, and Pico tumbles down towards the river.', next: 'Splash' },
    exit: 'fall',
    reached: () => pico.ground && pico.y === GOAL.y && pico.x >= GOAL.x,

    build() {
      WORLD.w = 6400; WORLD.h = 1240;
      // The low road runs along the 800s and 900s. Trees with a ladder of branches lead up to a high road.
      growForest([
        { x: 240,  w: 70, b: [[900, 260], [900, -160]] },                                   // Pico's own tree
        { x: 660,  w: 62, b: [[870, -100], [870, 150], [780, -120]] },
        { x: 1050, w: 72, b: [[900, -150], [900, 120], [800, -110], [700, 140]] },
        { x: 1460, w: 64, b: [[930, -180], [930, 190], [670, -180], [670, 120]] },          // a marten
        { x: 1860, w: 76, b: [[880, -180], [880, 170], [790, 120], [700, -100], [610, -190], [610, 160]] },
        { x: 2270, w: 60, b: [[920, -130], [920, 150], [560, -150], [560, 130]] },
        { x: 2680, w: 70, b: [[860, -180], [860, 140], [520, -170], [520, 150]] },
        { x: 3080, w: 64, b: [[900, -190], [900, 190], [480, -140], [480, 110]] },          // a marten
        { x: 3470, w: 72, b: [[840, -170], [840, 150], [750, 110], [655, -110], [560, -170], [560, 150]] },
        { x: 3880, w: 60, b: [[880, -150], [880, 100], [590, -150], [590, 120]] },
        { x: 4300, w: 74, b: [[940, -200], [940, 190], [620, -190], [620, 130]] },          // a marten
        { x: 4700, w: 62, b: [[900, -190], [900, 140], [700, -150], [700, 140]] },
        { x: 5110, w: 70, b: [[850, -180], [850, 150], [740, -170], [740, 110]] },
        { x: 5520, w: 64, b: [[800, -170], [800, 120], [700, 130]] },
        { x: 5960, w: 100, b: [[720, -230], [720, 260]] },                                  // a marten, and the way out
      ]);
      START.x = 330; START.y = 900;
      GOAL.x = 6168; GOAL.y = 720;
      this.nest = { x: 240, y: 900 };
      // three secret passages, on boughs a little off the beaten track: the first is easy to find, the others less so
      doors.push({ x: 650, y: 780, mini: 'memory' }, { x: 2680, y: 520, mini: 'maze' }, { x: 5110, y: 740, mini: 'bricks' });

      // every marten has a hazelnut on its own bough that gets Pico past it
      addMarten(1460, 930); nut('jump', 1325, 900);
      addMarten(3080, 900); nut('jump', 2925, 870);
      addMarten(4300, 940); nut('big', 4150, 908);
      addMarten(5960, 720); nut('jump', 5775, 690);
      nut('speed', 2190, 530);
      nut('shield', 3545, 720);
      nut('speed', 4570, 870);

      // the low road
      row(370, 430, 874); row(600, 780, 844, 5);
      leapNuts(810, 870, 1, 3, 30, 110);
      row(950, 1010, 874);
      leapNuts(1170, 900, 1, 3, 30, 120);
      row(1540, 1630, 904); row(1730, 1820, 854); row(1900, 1990, 854);
      leapNuts(2030, 880, 1, 3, 30, 120);
      row(2310, 2400, 894);
      leapNuts(2420, 920, 1, 3, 25, 85);
      row(2560, 2650, 834); row(3160, 3250, 874); row(3340, 3430, 814);
      leapNuts(3620, 840, 1, 3, 30, 120);
      row(3780, 3840, 854);
      leapNuts(3980, 880, 1, 3, 30, 125);
      row(4380, 4470, 914); row(4630, 4810, 874, 6);
      leapNuts(4840, 900, 1, 3, 25, 95);
      row(5000, 5060, 824); row(5150, 5240, 824); row(5400, 5460, 774); row(5560, 5620, 674);
      row(6040, 6130, 694);
      // the high road
      row(560, 620, 754); row(1090, 1170, 674); row(1320, 1410, 644);
      row(1700, 1790, 584); row(1900, 1990, 584); row(2290, 2380, 534);
      row(2560, 2800, 494, 7); row(2980, 3160, 454, 6); row(3340, 3430, 534);
      row(3770, 3970, 564, 6); row(4150, 4400, 594, 7); row(4590, 4810, 674, 6); row(4980, 5070, 714);
    },
  },

  {
    name: 'The River', theme: 'river',
    after: { title: 'Whoosh!', story: 'The geyser shoots Pico out of the river and high up into the sky.', next: 'Up and away' },
    exit: 'rise',
    reached: () => pico.swim && Math.abs(pico.x - GOAL.x) < 30 && pico.y > WATER.top + 40,

    build() {
      WORLD.w = 5200; WORLD.h = 1180;
      WATER.on = true; WATER.top = 600; WATER.bed = 1120;
      const top = WATER.top;

      // the first half: across the water on whatever floats
      ledge('sand', 60, top + 8, 270, 0);
      ledge('pad', 400, top - 4, 80, 1);
      ledge('pad', 560, top - 4, 80, 1);
      ledge('log', 730, top - 8, 180, 0.7);
      ledge('pier', 1000, top - 34, 120, 0);
      ledge('pad', 1200, top - 4, 80, 1);
      ledge('pad', 1360, top - 4, 80, 1);
      ledge('log', 1530, top - 8, 200, 0.7);
      ledge('pad', 1810, top - 4, 80, 1);
      ledge('pier', 1970, top - 28, 100, 0);
      ledge('pier', 2140, top - 40, 160, 0);
      // the great rock: the only way on is underneath it
      walls.push({ x0: 2340, x1: 2480, y0: -1e5, y1: top + 150, kind: 'cliff' });
      // the second half: the deep lake, with two rocks rising from its bed
      walls.push({ x0: 2900, x1: 3020, y0: 860, y1: WATER.bed + 80, kind: 'mount' });
      walls.push({ x0: 3800, x1: 3920, y0: 800, y1: WATER.bed + 80, kind: 'mount' });

      START.x = 190; START.y = top + 8; START.enter = 'drop';
      GOAL.x = 4960; GOAL.y = WATER.bed;

      addLeaper(520, 2.6, 0.4); addLeaper(1320, 2.4, 1.2); addLeaper(1770, 2.8, 0);
      addFish(430, 900, 800, 0); addFish(1150, 1700, 880, 2); addFish(1800, 2250, 780, 1);
      addFish(2520, 2860, 880, 3); addFish(2560, 2840, 700, 0); addFish(2880, 3050, 770, 1);
      addFish(3100, 3500, 720, 2); addFish(3780, 3950, 705, 3); addFish(4050, 4500, 720, 0);
      addFish(4300, 4760, 1040, 1);
      addShark(3110, 3710, 990);
      addShark(4020, 4780, 930);

      nut('swim', 2225, top - 70);
      nut('speed', 2700, 965);
      nut('big', 3075, 800);
      nut('shield', 3860, 740);

      row(250, 310, top - 20);
      nut('nut', 440, top - 32); nut('nut', 600, top - 32);
      leapNuts(640, top - 4, 1, 3, 25, 85);
      row(770, 870, top - 34, 4); row(1030, 1090, top - 60);
      nut('nut', 1240, top - 32); nut('nut', 1400, top - 32);
      leapNuts(1440, top - 4, 1, 3, 25, 85);
      row(1570, 1690, top - 34, 5);
      nut('nut', 1850, top - 32);
      row(1995, 2045, top - 54);
      // down beside the great rock, under it, and on through the lake
      trail([[2320, 650], [2320, 790], [2400, 830], [2500, 810]], 40);
      trail([[2560, 830], [2700, 920], [2840, 850], [2960, 790], [3040, 800]]);
      trail([[3150, 870], [3400, 1040], [3640, 900], [3780, 760]]);
      trail([[3960, 790], [4240, 1000], [4540, 830], [4800, 990], [4900, 1040]]);
    },
  },

  {
    name: 'The Clouds', theme: 'sky',
    reached: () => game.won,

    build() {
      WORLD.w = 5640; WORLD.h = 1420;
      const cloud = (x, y, w) => ledge('cloud', x, y, w, 0.8);
      cloud(80, 1100, 280); cloud(440, 1060, 180); cloud(700, 1000, 160); cloud(950, 1040, 240);
      cloud(1280, 960, 160); cloud(1530, 900, 230); cloud(1850, 960, 160); cloud(2100, 880, 260);
      cloud(2450, 800, 150); cloud(2690, 840, 240); cloud(3020, 760, 160); cloud(3270, 700, 230);
      cloud(3590, 760, 160); cloud(3840, 680, 240); cloud(4170, 600, 160); cloud(4420, 640, 220);
      cloud(4730, 560, 160);
      cloud(4980, 500, 480);                        // the last one, where the prize is
      cloud(1570, 690, 150); cloud(3300, 490, 170); // two high ones, for whoever has eaten a purple hazelnut

      START.x = 200; START.y = 1100; START.enter = 'rise';
      GOAL.x = 5300; GOAL.y = 500;

      addFalcon(900, 2380); addFalcon(2440, 3760); addFalcon(3830, 4960);

      nut('prize', GOAL.x, GOAL.y - 80);            // low enough to touch without jumping
      nut('jump', 1325, 930);
      nut('shield', 2150, 850);
      nut('jump', 3060, 730);
      nut('big', 3385, 455);
      nut('speed', 3890, 650);
      nut('shield', 4465, 610);

      row(270, 330, 1074); row(480, 580, 1034, 4); row(740, 830, 974, 4);
      leapNuts(860, 1000, 1, 3, 25, 95);
      row(1000, 1150, 1014, 5); row(1380, 1420, 934, 2); row(1590, 1700, 874, 4);
      row(1595, 1695, 664, 5);
      leapNuts(1760, 900, 1, 3, 25, 95);
      row(1890, 1980, 934, 4); row(2210, 2330, 854, 4); row(2480, 2570, 774, 4);
      leapNuts(2600, 800, 1, 3, 25, 95);
      row(2740, 2890, 814, 5); row(3110, 3160, 734, 2); row(3310, 3460, 674, 5);
      row(3320, 3350, 464, 2); row(3420, 3450, 464, 2);
      row(3620, 3720, 734, 4); row(3950, 4050, 654, 4); row(4200, 4300, 574, 4);
      leapNuts(4330, 600, 1, 3, 25, 95);
      row(4520, 4610, 614, 4); row(4760, 4860, 534, 4);
      row(5030, 5150, 474, 5);
    },
  },
];

function loadLevel(i) {
  game.level = i;
  level = LEVELS[i];
  ledges.length = trunks.length = walls.length = doors.length = nuts.length = critters.length = 0;
  WATER.on = false; START.enter = null;
  level.build();
  THEMES[level.theme].dress();
}

/* ------------------------------------------------------------------ how ledges give under Pico */

/** How much of a ledge's bend is felt at x. A branch gives nothing at the trunk and all of it at the tip; the rest bob as a whole. */
function bendAt(l, x) {
  if (l.kind !== 'branch') return 1;
  const u = clamp((Math.abs(x - l.root) - l.trunk / 2) / (l.w - l.trunk / 2), 0, 1);
  return u * Math.sqrt(u);
}

/** Push a ledge down (or up) at x, as when Pico lands on it or jumps off. */
function kick(l, x, speed) {
  l.sagV += speed * bendAt(l, x) * l.flex;
}

const SPRING = { branch: [190, 7], pad: [140, 5], log: [170, 6], cloud: [120, 7] };      // stiffness and damping

/** Ledges spring back, and give a little under Pico's weight. */
function stepLedges(dt, rider, riderX, weight) {
  for (const l of ledges) {
    if (!l.flex) continue;
    const load = l === rider ? 5 * weight * bendAt(l, riderX) * l.flex : 0;
    if (!load && Math.abs(l.sag) < 0.01 && Math.abs(l.sagV) < 0.01) { l.sag = l.sagV = 0; continue; }
    const [k, d] = SPRING[l.kind];
    l.sagV += ((load - l.sag) * k - l.sagV * d) * dt;
    l.sag += l.sagV * dt;
  }
}
