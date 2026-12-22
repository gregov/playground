'use strict';
/* Pico the Squirrel — scene: what is shared by every level (the camera, dust, sparks, bubbles), and the forest of the first one.
 * Each level has a theme, which knows how to draw it: back() is the sky and everything far away, world() is what Pico
 * plays in, over() comes in front of him, and front() is laid over the whole window. */

const BARK = '#6b5345', BARK_DARK = '#4c392e', BARK_LIGHT = '#8d715c';
const MOSS = '#7fb446', MOSS_LIGHT = '#b9de6c';
const LEAF = ['#2a7a45', '#3a9950', '#5cb85a', '#93d263', '#ecbb3d'];   // four greens, dark to light, and one turned gold
const WOOD = '#c99a62', WOOD_DARK = '#5a3d26';
const ROUND_FONT = '"Arial Rounded MT Bold", ui-rounded, "Nunito", system-ui, sans-serif';

const cam = { x: 0, y: 0, focus: 0, look: 0, drop: 50, arriving: false };     // x, y: the top left corner of the window, in forest units
let clock = 0;                                      // seconds of forest time, for everything that sways
const THEMES = {};

/** A four-pointed twinkle. */
function star(c, x, y, r) {
  c.moveTo(x, y - r);
  c.quadraticCurveTo(x, y, x + r, y); c.quadraticCurveTo(x, y, x, y + r);
  c.quadraticCurveTo(x, y, x - r, y); c.quadraticCurveTo(x, y, x, y - r);
}

/* ------------------------------------------------------------------ dressing
 * Decide once where every leaf, twig and knot goes, so nothing flickers from frame to frame. */
const thickAt = (b, u) => lerp(b.thick, 9, u * u * (3 - 2 * u));     // fat at the trunk, easing down to the tip

function leafTone(seed, k) {
  const h = hash(seed, k);
  return h < 0.05 ? 4 : h < 0.3 ? 0 : h < 0.62 ? 1 : h < 0.9 ? 2 : 3;
}

/** A fan of leaves around the end of a twig. aim: the way the fan points. */
function fan(seed, aim, n, size) {
  const leaves = [];
  for (let k = 0; k < n; k++) {
    const a = aim + (k / (n - 1) - 0.5) * 2.5 + (hash(seed, k * 3) - 0.5) * 0.5;
    const len = size * (0.8 + hash(seed, k * 3 + 1) * 0.5);
    leaves.push({ dx: Math.cos(a) * len * 0.8, dy: Math.sin(a) * len * 0.8, rx: len * 0.62, ry: len * 0.37, rot: a, tone: leafTone(seed, k * 3 + 2) });
  }
  return leaves;
}

function dressForest() {
  for (const t of trunks) {
    const s = t.seed;
    // the crown: a heap of round clumps, dark underneath and lit from the top right
    t.crown = [{ dx: 0, dy: 0, r: 66, tone: 1 }];
    for (let k = 0; k < 11; k++) {
      const a = (k / 11) * TAU + hash(s, k) * 0.6, d = 34 + hash(s, 20 + k) * 52;
      const dx = Math.cos(a) * d * 1.3, dy = Math.sin(a) * d * 0.72;
      t.crown.push({ dx, dy, r: 44 + hash(s, 40 + k) * 28, tone: dy > 16 ? 0 : dx - dy > 34 ? 2 : 1 });
    }
    for (let k = 0; k < 5; k++) {
      t.crown.push({ dx: -10 + hash(s, 60 + k) * 100, dy: -22 - hash(s, 70 + k) * 62, r: 13 + hash(s, 80 + k) * 15, tone: 3 });
    }
    // furrows in the bark, and a few knots
    t.furrows = [-0.56, -0.2, 0.14, 0.5].map((f, k) => ({ f: f + (hash(s, 90 + k) - 0.5) * 0.16, wave: hash(s, 95 + k) * TAU }));
    t.knots = [0, 1, 2].map((k) => ({ f: (hash(s, 110 + k) - 0.5) * 0.9, y: t.top + 150 + k * 190 + hash(s, 120 + k) * 120, r: 5 + hash(s, 130 + k) * 4 }));
  }

  for (const b of ledges) {
    const s = b.seed, d = b.dir;
    const twig = (at, tx, ty, aim, n, size, k) => {
      const u = at / b.w, x0 = b.root + d * at;
      const y0 = ty < 0 ? b.y + 2 : b.y + thickAt(b, u) * (at === b.w ? 0.5 : 1) - 2;
      b.twigs.push({ x0, y0, x1: x0 + tx, y1: y0 + ty, bend: bendAt(b, x0), sway: hash(s, 300 + k) * TAU, leaves: fan(s + k * 17, aim, n, size) });
    };
    b.twigs = [];
    twig(b.w, d * 12, 5, d > 0 ? 0.4 : Math.PI - 0.4, 7, 13, 0);                    // the tip
    const under = Math.floor(b.w / 80);
    for (let k = 0; k < under; k++) {                                                 // hanging underneath
      const at = b.w * (0.34 + 0.6 * (k + hash(s, 310 + k) * 0.8) / under);
      twig(at, d * (5 + hash(s, 320 + k) * 12), 13 + hash(s, 330 + k) * 13, Math.PI / 2 - d * 0.5, 5 + (hash(s, 340 + k) > 0.5), 12, 1 + k);
    }
    if (b.w >= 120 && hash(s, 350) < 0.45) {                                          // and sometimes one reaching up
      twig(b.w * (0.5 + hash(s, 351) * 0.3), d * (7 + hash(s, 352) * 9), -(15 + hash(s, 353) * 12), -Math.PI / 2 + d * 0.6, 5, 11, 9);
    }
  }
}

/* ------------------------------------------------------------------ behind the trees */
function drawSky() {
  const sky = ctx.createLinearGradient(0, 0, 0, view.wh);
  sky.addColorStop(0, '#86cdea');
  sky.addColorStop(0.5, '#c6ebdc');
  sky.addColorStop(1, '#f1f6d6');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, view.ww, view.wh);

  const x = view.ww * 0.74 - cam.x * 0.012, y = view.wh * 0.14 - cam.y * 0.04;
  const sun = ctx.createRadialGradient(x, y, 0, x, y, view.wh * 0.85);
  sun.addColorStop(0, 'rgba(255,253,228,1)');
  sun.addColorStop(0.07, 'rgba(255,250,214,.9)');
  sun.addColorStop(0.2, 'rgba(255,246,200,.4)');
  sun.addColorStop(1, 'rgba(255,246,200,0)');
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, view.ww, view.wh);
}

/* Three rows of far trees. The further away a row is, the paler it is and the slower it slides past. */
const FOREST = [
  { depth: 0.08, gap: 150, seed: 11, wood: '#b5ddcc', leaf: '#a6d4c1', w: 16, top: 300, r: 36 },
  { depth: 0.2,  gap: 240, seed: 23, wood: '#8ac5ae', leaf: '#79bba1', w: 26, top: 285, r: 58 },
  { depth: 0.42, gap: 370, seed: 37, wood: '#58a38a', leaf: '#47957c', w: 40, top: 250, r: 84 },
];

function drawForest(L) {
  const ox = cam.x * L.depth, oy = cam.y * L.depth, floor = view.wh + 4;
  const first = Math.floor((ox - L.r * 3) / L.gap) - 1, last = Math.ceil((ox + view.ww + L.r * 3) / L.gap);
  // wood first, then leaves. Every shape in a pass is wound the same way, so overlaps fill solid.
  for (let pass = 0; pass < 2; pass++) {
    ctx.fillStyle = pass ? L.leaf : L.wood;
    ctx.beginPath();
    for (let i = first; i <= last; i++) {
      const h = (k) => hash(L.seed, i * 8 + k);
      const x = (i + h(0) * 0.6) * L.gap - ox;
      const top = L.top + (h(1) - 0.5) * 210 - oy;
      const w = L.w * (0.75 + h(2) * 0.5), r = L.r * (0.8 + h(3) * 0.45);
      if (!pass) {
        ctx.moveTo(x - w * 0.3, top); ctx.lineTo(x + w * 0.3, top);
        ctx.lineTo(x + w * 0.55, floor); ctx.lineTo(x - w * 0.55, floor);
        ctx.closePath();
      } else {
        const clump = (dx, dy, k) => { ctx.moveTo(x + dx * r + k * r, top + dy * r); ctx.arc(x + dx * r, top + dy * r, k * r, 0, TAU); };
        clump(0, 0, 1); clump(-0.78, 0.3, 0.7); clump(0.82, 0.24, 0.72); clump(-0.3, -0.48, 0.68); clump(0.38, -0.42, 0.6);
      }
      for (let k = 0; k < 2; k++) {                       // two side branches, each with a tuft of leaves
        const side = h(4 + k) < 0.5 ? -1 : 1, len = r * (1 + h(6 + k) * 0.6);
        const y = top + r * (1.7 + k * 1.5 + h(4 + k));
        const ex = x + side * len, ey = y - len * 0.4;
        if (!pass) {
          ctx.moveTo(x, y - side * w * 0.16); ctx.lineTo(ex, ey); ctx.lineTo(x, y + side * w * 0.16);
          ctx.closePath();
        } else {
          ctx.moveTo(ex + r * 0.42, ey); ctx.arc(ex, ey, r * 0.42, 0, TAU);
          ctx.moveTo(ex - side * r * 0.4 + r * 0.3, ey + r * 0.14); ctx.arc(ex - side * r * 0.4, ey + r * 0.14, r * 0.3, 0, TAU);
        }
      }
    }
    ctx.fill();
  }
}

/** Sunbeams slanting down between the far trees. */
function drawBeams() {
  const gap = 230, slant = view.wh * 0.55, off = cam.x * 0.07;
  const fade = ctx.createLinearGradient(0, 0, 0, view.wh);
  fade.addColorStop(0, 'rgba(255,252,222,1)');
  fade.addColorStop(0.9, 'rgba(255,252,222,0)');
  ctx.fillStyle = fade;
  for (let i = Math.floor(off / gap) - 1; i * gap - off < view.ww + slant + gap; i++) {
    const x = i * gap - off + hash(5, i) * 90, w = 34 + hash(6, i) * 70;
    ctx.globalAlpha = 0.1 + hash(7, i) * 0.09 + Math.sin(clock * 0.5 + i * 2.1) * 0.03;
    ctx.beginPath();
    ctx.moveTo(x, 0); ctx.lineTo(x + w, 0); ctx.lineTo(x + w - slant, view.wh); ctx.lineTo(x - slant, view.wh);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/** Mist rising from far below. from: where it starts, in forest units above the bottom of the world. */
function drawMist(from, strength) {
  const y0 = WORLD.h - from - cam.y, y1 = WORLD.h - cam.y;
  if (y0 > view.wh) return;
  const mist = ctx.createLinearGradient(0, y0, 0, y1);
  mist.addColorStop(0, 'rgba(238,247,226,0)');
  mist.addColorStop(1, `rgba(238,247,226,${strength})`);
  ctx.fillStyle = mist;
  ctx.fillRect(0, y0, view.ww, view.wh - y0);
}

/* ------------------------------------------------------------------ the trees Pico plays in */
function drawTrunks(x0, x1) {
  const bottom = WORLD.h + 40;
  const seen = trunks.filter((t) => t.x + 220 > x0 && t.x - 220 < x1);

  for (const t of seen) {
    const a = t.w * 0.36, b = t.w * 0.6;                  // half the width at the top and at the bottom
    const edge = (f, y) => t.x + f * lerp(a, b, (y - t.top) / (bottom - t.top));
    const strip = (f0, f1) => {
      ctx.beginPath();
      ctx.moveTo(edge(f0, t.top), t.top); ctx.lineTo(edge(f1, t.top), t.top);
      ctx.lineTo(edge(f1, bottom), bottom); ctx.lineTo(edge(f0, bottom), bottom);
      ctx.fill();
    };
    ctx.fillStyle = BARK; strip(-1, 1);
    ctx.fillStyle = BARK_DARK; strip(-1, -0.42);          // shade on the left, sun on the right
    ctx.fillStyle = BARK_LIGHT; strip(0.6, 0.86);

    ctx.strokeStyle = BARK_DARK; ctx.lineWidth = 2; ctx.lineCap = 'round';
    ctx.beginPath();
    for (const fur of t.furrows) {
      for (let y = Math.max(t.top + 40, cam.y - 60), end = Math.min(bottom, cam.y + view.wh + 60); y < end; y += 46) {
        const seg = Math.floor(y / 46);
        if (hash(t.seed, seg * 7 + Math.round(fur.f * 50)) < 0.3) continue;      // furrows are broken, not ruled lines
        const y0 = seg * 46, wob = (yy) => Math.sin(yy * 0.03 + fur.wave) * 0.07;
        ctx.moveTo(edge(fur.f + wob(y0), y0), y0);
        ctx.lineTo(edge(fur.f + wob(y0 + 30), y0 + 30), y0 + 30);
      }
    }
    ctx.stroke();

    for (const k of t.knots) {
      const x = edge(k.f, k.y);
      ctx.fillStyle = BARK_DARK;
      ctx.beginPath(); ctx.ellipse(x, k.y, k.r, k.r * 1.3, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = BARK_LIGHT; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.ellipse(x, k.y, k.r + 2.5, k.r * 1.3 + 2.5, 0, 0.4, 2.6); ctx.stroke();
    }
  }

  for (let tone = 0; tone < 4; tone++) {
    ctx.fillStyle = LEAF[tone];
    ctx.beginPath();
    for (const t of seen) {
      const sway = Math.sin(clock * 0.9 + t.seed) * 2.5;
      for (const c of t.crown) {
        if (c.tone !== tone) continue;
        const x = t.x + c.dx + sway * (c.dy < 0 ? 1 : 0.4), y = t.top + c.dy;
        ctx.moveTo(x + c.r, y); ctx.arc(x, y, c.r, 0, TAU);
      }
    }
    ctx.fill();
  }
}

/** Where a branch is this frame: points along its flat top, bent by whatever stands on it, and its thickness at each. */
function shapeBranch(b, xs, ys, th) {
  const n = Math.max(5, Math.round(b.w / 22));
  for (let i = 0; i <= n; i++) {
    const u = i / n, x = b.root + b.dir * b.w * u;
    xs[i] = x; ys[i] = b.y + b.sag * bendAt(b, x);
    th[i] = thickAt(b, u) + Math.sin(u * 9 + b.seed) * 0.9 * Math.min(1, u * 5);
  }
  return n;
}

function drawBranches(x0, x1) {
  const seen = ledges.filter((b) => b.x + b.w + 50 > x0 && b.x - 50 < x1);
  const xs = [], ys = [], th = [];

  // all the wood first, so that where two branches meet at a trunk neither covers the other's moss
  for (const b of seen) {
    for (const t of b.twigs) {
      t.dy = b.sag * t.bend;
      t.lean = Math.sin(clock * 1.4 + t.sway) * 0.07;
    }
    ctx.strokeStyle = BARK; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
    ctx.beginPath();
    for (const t of b.twigs) { ctx.moveTo(t.x0, t.y0 + t.dy); ctx.lineTo(t.x1, t.y1 + t.dy); }
    ctx.stroke();

    // the branch itself: a flat top, tapering to a round tip
    const n = shapeBranch(b, xs, ys, th), back = b.dir < 0;
    ctx.fillStyle = BARK;
    ctx.beginPath();
    ctx.moveTo(xs[0], ys[0]);
    for (let i = 1; i <= n; i++) ctx.lineTo(xs[i], ys[i]);
    ctx.arc(xs[n], ys[n] + th[n] / 2, th[n] / 2, -Math.PI / 2, Math.PI / 2, back);
    for (let i = n; i >= 0; i--) ctx.lineTo(xs[i], ys[i] + th[i]);
    ctx.arc(xs[0], ys[0] + th[0] / 2, th[0] / 2, Math.PI / 2, -Math.PI / 2, back);
    ctx.fill();
  }

  for (const b of seen) {
    const n = shapeBranch(b, xs, ys, th);
    const along = (dy, grow) => {                       // a line along the branch, starting a little past the trunk's middle
      ctx.beginPath();
      ctx.moveTo(xs[0] - b.dir * 5, ys[0] + dy + grow * th[0]);
      for (let i = 0; i <= n; i++) ctx.lineTo(xs[i], ys[i] + dy + grow * th[i]);
      ctx.stroke();
    };
    ctx.lineCap = 'round';
    ctx.strokeStyle = BARK_DARK; ctx.lineWidth = 3;     // shade underneath
    along(-1.5, 1);
    ctx.strokeStyle = MOSS; ctx.lineWidth = 4.5;        // moss on top: this is where Pico can stand
    along(1.6, 0);
    ctx.strokeStyle = MOSS_LIGHT; ctx.lineWidth = 1.8;
    ctx.setLineDash([9, 15]); ctx.lineDashOffset = b.seed % 24;
    along(0.6, 0);
    ctx.setLineDash([]);
  }

  for (let tone = 0; tone < LEAF.length; tone++) {
    ctx.fillStyle = LEAF[tone];
    ctx.beginPath();
    for (const b of seen) {
      for (const t of b.twigs) {
        const cos = Math.cos(t.lean), sin = Math.sin(t.lean);
        for (const l of t.leaves) {
          if (l.tone !== tone) continue;
          const x = t.x1 + l.dx * cos - l.dy * sin, y = t.y1 + t.dy + l.dx * sin + l.dy * cos, rot = l.rot + t.lean;
          ctx.moveTo(x + Math.cos(rot) * l.rx, y + Math.sin(rot) * l.rx);
          ctx.ellipse(x, y, l.rx, l.ry, rot, 0, TAU);
        }
      }
    }
    ctx.fill();
  }
}

/** A signpost: a board on a stake, pointing right or down, with a picture of what lies that way. */
function drawSign(x, y, down, picture) {
  ctx.fillStyle = WOOD_DARK;
  ctx.fillRect(x - 2.5, y - 42, 5, 44);
  ctx.fillStyle = WOOD; ctx.strokeStyle = WOOD_DARK; ctx.lineWidth = 2; ctx.lineJoin = 'round';
  ctx.beginPath();
  if (down) {
    ctx.moveTo(x - 20, y - 62); ctx.lineTo(x + 20, y - 62); ctx.lineTo(x + 20, y - 34); ctx.lineTo(x, y - 22); ctx.lineTo(x - 20, y - 34);
  } else {
    ctx.moveTo(x - 24, y - 56); ctx.lineTo(x + 14, y - 56); ctx.lineTo(x + 29, y - 42); ctx.lineTo(x + 14, y - 28); ctx.lineTo(x - 24, y - 28);
  }
  ctx.closePath();
  ctx.fill(); ctx.stroke();
  picture(x, y);
}

function drawSigns() {
  // by Pico's door: this way to the giant rainbow hazelnut
  drawSign(START.x + 130, START.y, false, (x, y) => {
    drawNutShape(ctx, x - 8, y - 42.5, 7, 'prize', clock);
    ctx.fillStyle = WOOD_DARK;
    ctx.beginPath(); ctx.moveTo(x + 6, y - 46); ctx.lineTo(x + 6, y - 38); ctx.lineTo(x + 18, y - 42); ctx.fill();
  });
  // at the far end: the river is down there
  drawSign(GOAL.x - 66, GOAL.y, true, (x, y) => {
    ctx.strokeStyle = '#2f8fc4'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
    for (let k = 0; k < 2; k++) {
      const yy = y - 52 + k * 8;
      ctx.beginPath(); ctx.moveTo(x - 12, yy);
      ctx.bezierCurveTo(x - 8, yy - 5, x - 4, yy + 5, x, yy); ctx.bezierCurveTo(x + 4, yy - 5, x + 8, yy + 5, x + 12, yy);
      ctx.stroke();
    }
  });
}

/** Pico's nest: a round door in the trunk of his tree, with the lamp left on. */
function drawNest(nest) {
  const x = nest.x, y = nest.y - 31;
  ctx.fillStyle = WOOD; ctx.strokeStyle = WOOD_DARK; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.ellipse(x, y, 27, 36, 0, 0, TAU); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#2a1810';
  ctx.beginPath(); ctx.ellipse(x, y, 22, 31, 0, 0, TAU); ctx.fill();
  const glow = ctx.createRadialGradient(x, y + 16, 2, x, y + 8, 34);
  glow.addColorStop(0, `rgba(255,205,112,${0.9 + Math.sin(clock * 3) * 0.06})`);
  glow.addColorStop(1, 'rgba(255,170,70,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.ellipse(x, y, 22, 31, 0, 0, TAU); ctx.fill();

  ctx.fillStyle = WOOD; ctx.strokeStyle = WOOD_DARK; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.roundRect(x - 21, y - 58, 42, 15, 4); ctx.fill(); ctx.stroke();
  ctx.fillStyle = WOOD_DARK;
  ctx.font = `900 9.5px ${ROUND_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('PICO', x, y - 50);
}

const DOOR_GLOW = { memory: '255,150,190', maze: '255,214,110', bricks: '140,200,255' };     // the light in each secret passage, by the game inside

/** The secret passages: a hollow in a trunk behind a curtain of ivy, which parts when Pico comes near. */
function drawDoors() {
  for (const d of doors) {
    if (d.x < cam.x - 70 || d.x > cam.x + view.ww + 70) continue;
    const x = d.x, y = d.y - 23, rgb = DOOR_GLOW[d.mini];
    const near = ease(clamp(1.3 - Math.hypot(pico.x - x, pico.y - 14 - y) / 85, 0, 1));
    ctx.fillStyle = BARK_DARK;
    ctx.beginPath(); ctx.ellipse(x, y, 19, 24, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#1d100a';
    ctx.beginPath(); ctx.ellipse(x, y + 1, 15.5, 20.5, 0, 0, TAU); ctx.fill();
    const glow = ctx.createRadialGradient(x, y + 8, 1, x, y + 4, 22);
    glow.addColorStop(0, `rgba(${rgb},${(0.3 + 0.6 * near) * (0.85 + 0.15 * Math.sin(clock * 4 + d.x))})`);
    glow.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.ellipse(x, y + 1, 15.5, 20.5, 0, 0, TAU); ctx.fill();

    // strands of ivy hang over it, and swing aside as he comes up
    for (let k = 0; k < 7; k++) {
      const u = k / 6 - 0.5, side = u < 0 ? -1 : 1;
      const hx = x + u * 36, hy = y - 23 + Math.abs(u) * 12, len = 22 + hash(d.x, k) * 16;
      const a = u * 0.35 + side * near * (0.75 + hash(d.x, k + 10) * 0.5) + Math.sin(clock * 1.5 + k * 1.3) * 0.06;       // from straight down
      const sin = Math.sin(a), cos = Math.cos(a);
      ctx.strokeStyle = LEAF[0]; ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(hx + sin * len, hy + cos * len); ctx.stroke();
      for (let j = 1; j <= 3; j++) {
        const at = len * j / 3;
        ctx.fillStyle = LEAF[(k + j) % 3];
        ctx.beginPath(); ctx.ellipse(hx + sin * at, hy + cos * at, 6.5, 3.8, Math.PI / 2 - a + (j % 2 ? 0.7 : -0.7), 0, TAU); ctx.fill();
      }
    }
    if (near > 0.05) {                                  // a twinkle or two gives it away
      ctx.fillStyle = `rgba(255,255,255,${near})`;
      ctx.beginPath();
      for (let k = 0; k < 3; k++) { const a = clock * 1.3 + k * TAU / 3; star(ctx, x + Math.cos(a) * 27, y + Math.sin(a) * 30, 2.5 + 1.5 * Math.sin(clock * 6 + k * 2)); }
      ctx.fill();
    }
    if (d.won) {                                        // a gold star over a passage whose game has been won
      ctx.fillStyle = '#ffd95e';
      ctx.beginPath(); star(ctx, x, y - 36, 8); ctx.fill();
    }
    if (pico.ground && pico.y === d.y && Math.abs(pico.x - x) < 20) {     // right in front of it: an arrow says how to go in
      const bob = Math.sin(clock * 6) * 2.5, ay = d.y - 66 * pico.size + bob;
      ctx.fillStyle = '#fff'; ctx.strokeStyle = 'rgba(30,25,45,.8)'; ctx.lineWidth = 1.5; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(x - 7, ay); ctx.lineTo(x + 7, ay); ctx.lineTo(x, ay + 9); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
  }
}

THEMES.forest = {
  dress: dressForest,
  animate(dt) {
    nextLeaf -= dt;
    if (nextLeaf < 0 && drifting.length < 16) {           // now and then a leaf comes down from the crowns
      shed(cam.x + rand(view.ww), cam.y - 12, 1, 0);
      nextLeaf = rand(0.7, 2.2);
    }
  },
  back() {
    drawSky();
    drawForest(FOREST[0]);
    drawForest(FOREST[1]);
    drawBeams();
    drawForest(FOREST[2]);
    drawMist(420, 0.85);
  },
  world(x0, x1) {
    drawTrunks(x0, x1);
    drawNest(level.nest);
    drawDoors();
    drawSigns();
    drawBranches(x0, x1);
  },
  over() {},
  front() {
    drawMist(230, 0.95);
    drawMotes('#fffbe0');
  },
};

/* ------------------------------------------------------------------ loose leaves, dust, sparks, bubbles and pollen */
const drifting = [];      // leaves on their way down
const puffs = [];         // dust kicked up by Pico's feet
const bits = [];          // sparks, bubbles, drops of water, feathers, and words that float up
const motes = Array.from({ length: 22 }, (_, i) => ({ x: hash(3, i), y: hash(4, i), r: 0.8 + hash(8, i) * 1.3, v: 0.4 + hash(9, i) }));
let nextLeaf = 1;

function shed(x, y, n, spread) {
  for (let i = 0; i < n; i++) {
    drifting.push({
      x: x + rand(-spread, spread), y: y + rand(-4, 8), vx: rand(-18, 18), vy: rand(-10, 30),
      rot: rand(TAU), spin: rand(-3, 3), sway: rand(TAU), size: rand(5, 7.5), tone: Math.random() < 0.2 ? 4 : 1 + (Math.random() * 3 | 0),
    });
  }
}

function puff(x, y, n) {
  for (let i = 0; i < n; i++) puffs.push({ x: x + rand(-7, 7), y: y - rand(0, 3), vx: rand(-34, 34), vy: rand(-26, -4), r: rand(2, 3.6), age: 0 });
}

function spark(x, y, n, color, speed = 90) {
  for (let i = 0; i < n; i++) {
    const a = rand(TAU), v = rand(0.4, 1) * speed;
    bits.push({ kind: 'spark', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 20, age: 0, life: rand(0.35, 0.75), size: rand(2.5, 5), color });
  }
}

function bubble(x, y, spread = 5) {
  bits.push({ kind: 'bubble', x: x + rand(-spread, spread), y: y + rand(-spread, spread), vx: rand(-8, 8), vy: -rand(40, 80), age: 0, life: rand(1.2, 2.6), size: rand(1.4, 3.6), sway: rand(TAU) });
}

function splash(x, y, n, power = 1) {
  for (let i = 0; i < n; i++) bits.push({ kind: 'drop', x: x + rand(-10, 10), y, vx: rand(-110, 110) * power, vy: -rand(120, 300) * power, age: 0, life: 1, size: rand(1.6, 3.2) });
}

function feathers(x, y, n) {
  for (let i = 0; i < n; i++) bits.push({ kind: 'feather', x, y, vx: rand(-130, 130), vy: rand(-170, -20), age: 0, life: rand(1.2, 2), size: rand(5, 8), rot: rand(TAU), spin: rand(-5, 5), sway: rand(TAU) });
}

function word(x, y, text, color = '#fff') {
  bits.push({ kind: 'word', x, y, vx: 0, vy: -44, age: 0, life: 1.1, text, color });
}

/** A ring of light spreading out from a spot. size: how far it gets. */
function ring(x, y, color, size = 30, life = 0.4) {
  bits.push({ kind: 'ring', x, y, vx: 0, vy: 0, age: 0, life, size, color });
}

/* Knocks that shake the whole picture, and flashes of colour over all of it. Shaking is left out for those who ask for less motion. */
const jolt = { power: 0, flash: 0, color: '255,255,255' };
const STILL = matchMedia('(prefers-reduced-motion: reduce)').matches;

function shake(power) { if (!STILL) jolt.power = Math.max(jolt.power, power); }
function flash(rgb, strength) { jolt.color = rgb; jolt.flash = Math.max(jolt.flash, strength); }

/** How far the picture is thrown this frame. */
function shaken() {
  const k = jolt.power;
  return k > 0.2 ? { x: rand(-k, k), y: rand(-k, k) } : { x: 0, y: 0 };
}

function drawFlash() {
  if (jolt.flash <= 0.01) return;
  ctx.fillStyle = `rgba(${jolt.color},${jolt.flash})`;
  ctx.fillRect(0, 0, view.ww, view.wh);
}

function animateScene(dt) {
  THEMES[level.theme].animate(dt);
  jolt.power = Math.max(0, jolt.power - dt * (8 + jolt.power * 6));
  jolt.flash = Math.max(0, jolt.flash - dt * 1.8);
  for (let i = drifting.length - 1; i >= 0; i--) {
    const l = drifting[i];
    l.sway += dt * 2.6;
    l.vy = damp(l.vy, 52, 1.8, dt);
    l.x += (l.vx + Math.sin(l.sway) * 34) * dt;
    l.y += l.vy * dt;
    l.rot += l.spin * dt;
    if (l.y > cam.y + view.wh + 30 || l.y > WORLD.h) drifting.splice(i, 1);
  }
  for (let i = puffs.length - 1; i >= 0; i--) {
    const p = puffs[i];
    p.age += dt * 2.6;
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.vx *= 1 - 3 * dt; p.vy *= 1 - 3 * dt;
    if (p.age >= 1) puffs.splice(i, 1);
  }
  for (let i = bits.length - 1; i >= 0; i--) {
    const b = bits[i];
    b.age += dt;
    if (b.kind === 'drop') b.vy += 900 * dt;
    else if (b.kind === 'bubble') { b.sway += dt * 5; b.x += Math.sin(b.sway) * 10 * dt; }
    else if (b.kind === 'feather') { b.sway += dt * 3; b.vy = damp(b.vy, 46, 2.4, dt); b.vx = damp(b.vx, Math.sin(b.sway) * 30, 2, dt); b.rot += b.spin * dt; }
    else if (b.kind === 'spark') { b.vx *= 1 - 2.5 * dt; b.vy *= 1 - 2.5 * dt; }
    b.x += b.vx * dt; b.y += b.vy * dt;
    const wet = WATER.on && ((b.kind === 'bubble' && b.y < WATER.top + 2) || (b.kind === 'drop' && b.vy > 0 && b.y > WATER.top + 3));
    if (b.age >= b.life || wet) bits.splice(i, 1);
  }
}

function drawLoose() {
  for (const l of drifting) {
    ctx.fillStyle = LEAF[l.tone];
    ctx.beginPath();
    ctx.ellipse(l.x, l.y, l.size, l.size * 0.55 * Math.abs(Math.cos(l.sway * 0.7)) + 1, l.rot, 0, TAU);
    ctx.fill();
  }
  ctx.fillStyle = '#fffbe6';
  for (const p of puffs) {
    ctx.globalAlpha = (1 - p.age) * 0.75;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (1 + p.age), 0, TAU); ctx.fill();
  }
  for (const b of bits) {
    const u = b.age / b.life;
    if (b.kind === 'spark') {
      ctx.globalAlpha = 1 - u * u; ctx.fillStyle = b.color;
      ctx.beginPath(); star(ctx, b.x, b.y, b.size * (1.2 - u * 0.6)); ctx.fill();
    } else if (b.kind === 'bubble') {
      ctx.globalAlpha = 0.75 * (1 - u * u); ctx.strokeStyle = '#e8fbff'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(b.x, b.y, b.size, 0, TAU); ctx.stroke();
    } else if (b.kind === 'drop') {
      ctx.globalAlpha = 0.9; ctx.fillStyle = '#e4f8fb';
      ctx.beginPath(); ctx.arc(b.x, b.y, b.size, 0, TAU); ctx.fill();
    } else if (b.kind === 'ring') {
      ctx.globalAlpha = (1 - u) * 0.9; ctx.strokeStyle = b.color; ctx.lineWidth = 3 * (1 - u) + 0.5;
      ctx.beginPath(); ctx.arc(b.x, b.y, 4 + b.size * ease(u), 0, TAU); ctx.stroke();
    } else if (b.kind === 'feather') {
      ctx.globalAlpha = 1 - u ** 3; ctx.fillStyle = '#e9edf3';
      ctx.beginPath(); ctx.ellipse(b.x, b.y, b.size, b.size * 0.3, b.rot, 0, TAU); ctx.fill();
    } else {
      ctx.globalAlpha = 1 - u ** 3;
      ctx.font = `900 13px ${ROUND_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 3.5; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(30,25,45,.85)';
      ctx.strokeText(b.text, b.x, b.y); ctx.fillStyle = b.color; ctx.fillText(b.text, b.x, b.y);
    }
  }
  ctx.globalAlpha = 1;
}

/** Specks hanging in the light. They wrap around the window, so there are always some in view. */
function drawMotes(color) {
  const w = view.ww + 40, h = view.wh + 40;
  ctx.fillStyle = color;
  for (const m of motes) {
    const x = (((m.x * w + clock * 7 * m.v - cam.x * 0.8) % w) + w) % w - 20;
    const y = (((m.y * h + Math.sin(clock * 0.5 * m.v + m.x * 9) * 14 - cam.y * 0.8) % h) + h) % h - 20;
    ctx.globalAlpha = 0.3 + 0.25 * Math.sin(clock * m.v + m.y * 20);
    ctx.beginPath(); ctx.arc(x, y, m.r, 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;
}
