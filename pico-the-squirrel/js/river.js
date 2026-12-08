'use strict';
/* Pico the Squirrel — the river of the second level: lily pads, logs and piers on top of the water,
 * and underneath it the deep lake, with its rocks, its weeds and the geyser at the far end. */

const ROCK = '#687f8e', ROCK_LIGHT = '#93a8b2', ROCK_DARK = '#4a6070';
const PAD = '#57b34f', PAD_DARK = '#2c8745', PAD_LIGHT = '#93d968';
const WEED = ['#1f7d55', '#2f9a63', '#45b877'];

const river = { weeds: [], stones: [] };
const ripple = (x) => WATER.top + Math.sin(x * 0.045 + clock * 2.1) * 1.8 + Math.sin(x * 0.019 - clock * 1.3) * 1.4;
const bedAt = (x) => WATER.bed + Math.sin(x * 0.013) * 6 + Math.sin(x * 0.031 + 2) * 3;

function dressRiver() {
  const inRock = (x) => walls.some((w) => x > w.x0 - 30 && x < w.x1 + 30) || Math.abs(x - GOAL.x) < 70;
  river.weeds.length = river.stones.length = 0;
  for (let i = 0, x = 380; x < WORLD.w - 40; i++, x += 60 + hash(21, i) * 110) {
    if (inRock(x)) continue;
    const blades = [];
    for (let k = 0, n = 3 + (hash(22, i) * 4 | 0); k < n; k++) {
      blades.push({ dx: (k - n / 2) * 7 + hash(23, i * 9 + k) * 5, h: 38 + hash(24, i * 9 + k) * 95, sway: hash(25, i * 9 + k) * TAU, tone: (hash(26, i * 9 + k) * 3) | 0 });
    }
    river.weeds.push({ x, blades });
  }
  for (let i = 0, x = 420; x < WORLD.w; i++, x += 90 + hash(31, i) * 190) {
    if (!inRock(x)) river.stones.push({ x, r: 9 + hash(32, i) * 16, squat: 0.5 + hash(33, i) * 0.25 });
  }
  for (const l of ledges) {
    l.notch = hash(l.seed, 1) * TAU;
    l.flower = l.kind === 'pad' && hash(l.seed, 2) < 0.6 ? (hash(l.seed, 3) < 0.5 ? 0.2 : 0.8) : 0;
  }
}

/* ------------------------------------------------------------------ under the water */
function drawWater(x0, x1) {
  const top = WATER.top, deep = ctx.createLinearGradient(0, top, 0, WATER.bed);
  deep.addColorStop(0, '#55c3cf');
  deep.addColorStop(0.3, '#2a9ab7');
  deep.addColorStop(1, '#0d5278');
  ctx.fillStyle = deep;
  ctx.fillRect(x0 - 10, top, x1 - x0 + 20, WORLD.h + 400 - top);

  // sunlight slanting down through it
  const fade = ctx.createLinearGradient(0, top, 0, top + 430);
  fade.addColorStop(0, 'rgba(214,250,255,.3)');
  fade.addColorStop(1, 'rgba(214,250,255,0)');
  ctx.fillStyle = fade;
  for (let i = Math.floor(x0 / 210) - 1; i * 210 < x1 + 260; i++) {
    const x = i * 210 + hash(41, i) * 90 + Math.sin(clock * 0.4 + i) * 10, w = 30 + hash(42, i) * 60;
    ctx.globalAlpha = 0.55 + 0.3 * Math.sin(clock * 0.7 + i * 1.9);
    ctx.beginPath();
    ctx.moveTo(x, top); ctx.lineTo(x + w, top); ctx.lineTo(x + w - 200, top + 430); ctx.lineTo(x - 220, top + 430);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawBed(x0, x1) {
  const sand = ctx.createLinearGradient(0, WATER.bed - 10, 0, WATER.bed + 70);
  sand.addColorStop(0, '#b6c398');
  sand.addColorStop(1, '#6f8d7c');
  ctx.fillStyle = sand;
  ctx.beginPath();
  ctx.moveTo(x0 - 20, WORLD.h + 400);
  for (let x = x0 - 20; x <= x1 + 40; x += 20) ctx.lineTo(x, bedAt(x));
  ctx.lineTo(x1 + 40, WORLD.h + 400);
  ctx.fill();

  for (const s of river.stones) {
    if (s.x < x0 - 40 || s.x > x1 + 40) continue;
    const y = bedAt(s.x) + s.r * 0.2;
    ctx.fillStyle = ROCK_DARK;
    ctx.beginPath(); ctx.ellipse(s.x, y, s.r, s.r * s.squat, 0, Math.PI, TAU); ctx.fill();
    ctx.fillStyle = ROCK;
    ctx.beginPath(); ctx.ellipse(s.x + s.r * 0.12, y, s.r * 0.8, s.r * s.squat * 0.8, 0, Math.PI, TAU); ctx.fill();
  }

  for (let tone = 0; tone < 3; tone++) {
    ctx.fillStyle = WEED[tone];
    ctx.beginPath();
    for (const w of river.weeds) {
      if (w.x < x0 - 60 || w.x > x1 + 60) continue;
      for (const b of w.blades) {
        if (b.tone !== tone) continue;
        const bx = w.x + b.dx, by = bedAt(bx) + 3, tip = Math.sin(clock * 1.3 + b.sway) * b.h * 0.2;
        ctx.moveTo(bx - 3, by);
        ctx.quadraticCurveTo(bx - 3 + tip * 0.3, by - b.h * 0.55, bx + tip, by - b.h);
        ctx.quadraticCurveTo(bx + 4 + tip * 0.3, by - b.h * 0.55, bx + 3, by);
      }
    }
    ctx.fill();
  }
}

/** The geyser at the end of the lake: a ring of rocks, and a column of water shooting up out of the river. */
function drawGeyser() {
  const x = GOAL.x, bed = WATER.bed, top = WATER.top - 150;
  const jet = ctx.createLinearGradient(x - 30, 0, x + 30, 0);
  jet.addColorStop(0, 'rgba(255,255,255,0)');
  jet.addColorStop(0.5, 'rgba(240,253,255,.55)');
  jet.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = jet;
  ctx.beginPath();
  ctx.moveTo(x - 20, bed);
  for (let y = bed; y >= top; y -= 30) ctx.lineTo(x - 22 - Math.sin(y * 0.05 + clock * 9) * 4, y);
  for (let y = top; y <= bed; y += 30) ctx.lineTo(x + 22 - Math.sin(y * 0.05 + clock * 9 + 1) * 4, y);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.6)'; ctx.lineWidth = 2; ctx.lineCap = 'round';
  ctx.setLineDash([16, 30]); ctx.lineDashOffset = clock * 260;
  ctx.beginPath();
  for (const dx of [-9, 0, 9]) { ctx.moveTo(x + dx, bed - 10); ctx.lineTo(x + dx, top + 20); }
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(255,255,255,.8)';               // spray where it tops out
  ctx.beginPath();
  for (let i = 0; i < 9; i++) {
    const k = (clock * 1.4 + i / 9) % 1, a = -Math.PI / 2 + (i - 4) * 0.22;
    const px = x + Math.cos(a) * k * 46, py = top + 14 + Math.sin(a) * k * 30 + k * k * 46;
    ctx.moveTo(px + 4, py); ctx.arc(px, py, 4 - k * 2.5, 0, TAU);
  }
  ctx.fill();

  for (const [dx, r] of [[-34, 20], [36, 23], [-8, 12], [14, 10]]) {     // the rocks around the vent
    ctx.fillStyle = ROCK_DARK;
    ctx.beginPath(); ctx.ellipse(x + dx, bed + 4, r, r * 0.7, 0, Math.PI, TAU); ctx.fill();
    ctx.fillStyle = ROCK;
    ctx.beginPath(); ctx.ellipse(x + dx + 2, bed + 4, r * 0.78, r * 0.52, 0, Math.PI, TAU); ctx.fill();
  }
}

/* ------------------------------------------------------------------ rock */
function drawWalls(x0, x1) {
  for (const w of walls) {
    if (w.x1 < x0 - 40 || w.x0 > x1 + 40) continue;
    const cliff = w.kind === 'cliff', seed = w.x0;
    const top = cliff ? cam.y - 30 : w.y0, bottom = cliff ? w.y1 : WORLD.h + 400;
    const jag = (k) => (hash(seed, k) - 0.5) * 9;
    const face = () => {
      ctx.beginPath();
      if (cliff) {
        // from the sky down to its ragged underside, well under the water
        ctx.moveTo(w.x0, top);
        for (let y = Math.ceil(top / 60) * 60; y < bottom - 30; y += 60) ctx.lineTo(w.x0 + jag(y) - 3, y);
        ctx.lineTo(w.x0 + 6, bottom - 14);
        for (let k = 1; k <= 5; k++) ctx.lineTo(lerp(w.x0, w.x1, k / 6), bottom - (k % 2 ? 0 : 12) + jag(k + 500) * 0.6);
        ctx.lineTo(w.x1 - 6, bottom - 14);
        for (let y = Math.floor((bottom - 30) / 60) * 60; y > top; y -= 60) ctx.lineTo(w.x1 + jag(y + 7) + 3, y);
        ctx.lineTo(w.x1, top);
      } else {
        // rising from the bed to a rounded top
        ctx.moveTo(w.x0 - 26, bottom);
        ctx.lineTo(w.x0 - 16, WATER.bed);
        for (let y = WATER.bed - 50; y > w.y0 + 30; y -= 50) ctx.lineTo(w.x0 + jag(y) - 4, y);
        ctx.quadraticCurveTo(w.x0, w.y0, w.x0 + 26, w.y0);
        ctx.lineTo(w.x1 - 26, w.y0);
        ctx.quadraticCurveTo(w.x1, w.y0, w.x1 + jag(3) + 2, w.y0 + 30);
        for (let y = w.y0 + 80; y < WATER.bed; y += 50) ctx.lineTo(w.x1 + jag(y + 7) + 4, y);
        ctx.lineTo(w.x1 + 16, WATER.bed);
        ctx.lineTo(w.x1 + 26, bottom);
      }
      ctx.closePath();
    };
    ctx.fillStyle = ROCK;
    face(); ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = ROCK_DARK;                          // shade on the left, light on the right, as on the trees
    ctx.fillRect(w.x0 - 30, top, (w.x1 - w.x0) * 0.3 + 30, bottom - top);
    ctx.fillStyle = ROCK_LIGHT;
    ctx.fillRect(w.x1 - (w.x1 - w.x0) * 0.24, top, (w.x1 - w.x0) * 0.13, bottom - top);
    ctx.strokeStyle = ROCK_DARK; ctx.lineWidth = 2; ctx.lineCap = 'round';
    ctx.beginPath();                                    // cracks
    for (let y = Math.floor(Math.max(top, cam.y - 80) / 70) * 70; y < Math.min(bottom, cam.y + view.wh + 80); y += 70) {
      const x = lerp(w.x0 + 20, w.x1 - 20, hash(seed, y + 11));
      ctx.moveTo(x, y); ctx.lineTo(x + jag(y + 12) * 1.6, y + 18); ctx.lineTo(x + jag(y + 13) * 2.4, y + 34);
    }
    ctx.stroke();
    ctx.restore();
    if (!cliff) {                                       // weed growing on top
      ctx.fillStyle = WEED[1];
      ctx.beginPath();
      for (let k = 0; k < 5; k++) {
        const bx = lerp(w.x0 + 18, w.x1 - 18, k / 4), h = 16 + hash(seed, k + 40) * 20, tip = Math.sin(clock * 1.4 + k) * 4;
        ctx.moveTo(bx - 3, w.y0 + 2); ctx.quadraticCurveTo(bx - 2 + tip * 0.3, w.y0 - h * 0.5, bx + tip, w.y0 - h);
        ctx.quadraticCurveTo(bx + 4 + tip * 0.3, w.y0 - h * 0.5, bx + 3, w.y0 + 2);
      }
      ctx.fill();
    } else {                                            // moss hanging on to the cliff above the water
      ctx.fillStyle = MOSS;
      ctx.beginPath();
      for (let y = Math.floor((cam.y - 60) / 90) * 90; y < WATER.top - 20; y += 90) {
        const left = hash(seed, y + 21) < 0.5, x = left ? w.x0 + 4 : w.x1 - 4, r = 9 + hash(seed, y + 22) * 8;
        ctx.moveTo(x + r, y); ctx.ellipse(x, y, r, r * 0.6, 0, 0, TAU);
      }
      ctx.fill();
    }
  }
}

/* ------------------------------------------------------------------ what floats, and what stands in the water */
/** floating: draw the pads and logs, which lie on top of the water; otherwise what stands in it. */
function drawFloats(x0, x1, floating) {
  for (const l of ledges) {
    if (l.x + l.w < x0 - 120 || l.x > x1 + 120 || (l.kind === 'pad' || l.kind === 'log') !== floating) continue;
    const y = l.y + l.sag, mid = l.x + l.w / 2;

    if (l.kind === 'sand') {
      // a sandbank just under the surface, with reeds growing out of it
      ctx.fillStyle = '#d9cc90';
      ctx.beginPath();
      ctx.moveTo(l.x - 190, WATER.bed + 20);
      ctx.bezierCurveTo(l.x - 60, WATER.bed - 60, l.x - 50, y, l.x + 14, y);
      ctx.lineTo(l.x + l.w - 14, y);
      ctx.bezierCurveTo(l.x + l.w + 40, y, l.x + l.w + 40, WATER.bed - 80, l.x + l.w + 110, WATER.bed + 20);
      ctx.fill();
      for (let k = 0; k < 5; k++) {
        const rx = l.x + 16 + k * 17 + hash(l.seed, k + 5) * 8, h = 48 + hash(l.seed, k + 10) * 44, tip = Math.sin(clock * 1.2 + k * 1.7) * 5;
        ctx.strokeStyle = '#4c9a4e'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(rx, y + 2); ctx.quadraticCurveTo(rx + tip * 0.3, y - h * 0.5, rx + tip, y - h); ctx.stroke();
        if (k % 2 === 0) {
          ctx.strokeStyle = '#6a4326'; ctx.lineWidth = 6;
          ctx.beginPath(); ctx.moveTo(rx + tip * 0.75, y - h + 12); ctx.lineTo(rx + tip * 0.95, y - h + 2); ctx.stroke();
        }
      }
    } else if (l.kind === 'pier') {
      // planks on two posts that go down to the bed
      ctx.fillStyle = WOOD_DARK;
      ctx.fillRect(l.x + 12, y + 4, 7, WATER.bed - y); ctx.fillRect(l.x + l.w - 19, y + 4, 7, WATER.bed - y);
      ctx.fillStyle = WOOD; ctx.strokeStyle = WOOD_DARK; ctx.lineWidth = 2; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.roundRect(l.x - 5, y, l.w + 10, 9, 2.5); ctx.fill(); ctx.stroke();
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let px = l.x + 15; px < l.x + l.w; px += 20) { ctx.moveTo(px, y + 1); ctx.lineTo(px, y + 8); }
      ctx.stroke();
    } else if (l.kind === 'log') {
      // a floating log: bark below, moss on top where Pico can stand
      ctx.fillStyle = BARK;
      ctx.beginPath(); ctx.roundRect(l.x - 4, y, l.w + 8, 24, 12); ctx.fill();
      ctx.strokeStyle = BARK_DARK; ctx.lineWidth = 2; ctx.lineCap = 'round';
      ctx.beginPath();
      for (let k = 0; k < l.w / 34; k++) { const bx = l.x + 16 + k * 34 + hash(l.seed, k) * 12; ctx.moveTo(bx, y + 9 + hash(l.seed, k + 9) * 6); ctx.lineTo(bx + 14, y + 9 + hash(l.seed, k + 9) * 6); }
      ctx.stroke();
      ctx.fillStyle = WOOD; ctx.strokeStyle = BARK_DARK; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.ellipse(l.x + l.w - 1, y + 12, 5, 10.5, 0, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(l.x + l.w - 1, y + 12, 2, 5, 0, 0, TAU); ctx.stroke();
      ctx.strokeStyle = MOSS; ctx.lineWidth = 4.5;
      ctx.beginPath(); ctx.moveTo(l.x + 6, y + 1.6); ctx.lineTo(l.x + l.w - 10, y + 1.6); ctx.stroke();
      ctx.strokeStyle = MOSS_LIGHT; ctx.lineWidth = 1.8;
      ctx.setLineDash([9, 15]); ctx.lineDashOffset = l.seed % 24;
      ctx.beginPath(); ctx.moveTo(l.x + 6, y + 0.6); ctx.lineTo(l.x + l.w - 10, y + 0.6); ctx.stroke();
      ctx.setLineDash([]);
    } else if (l.kind === 'pad') {
      // a lily pad, seen a little from above. Pico stands on its far edge, so that it never hides his feet.
      const rx = l.w / 2 + 3, cy = y + 6.5;
      ctx.fillStyle = PAD_DARK;
      ctx.beginPath(); ctx.ellipse(mid, cy + 2.5, rx, 7.5, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = PAD;
      ctx.beginPath(); ctx.moveTo(mid, cy);
      ctx.ellipse(mid, cy, rx, 7.5, 0, l.notch + 0.16, l.notch + TAU - 0.16); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = PAD_LIGHT; ctx.lineWidth = 1.2; ctx.lineCap = 'round';
      ctx.beginPath();
      for (let k = 1; k < 7; k++) {
        const a = l.notch + k / 7 * TAU;
        ctx.moveTo(mid, cy); ctx.lineTo(mid + Math.cos(a) * rx * 0.82, cy + Math.sin(a) * 6);
      }
      ctx.stroke();
      if (l.flower) {
        const fx = l.x + l.w * l.flower, fy = y + 1;
        ctx.fillStyle = '#ffb3cf';
        ctx.beginPath();
        for (let k = 0; k < 5; k++) { const a = -Math.PI / 2 + (k - 2) * 0.55; ctx.moveTo(fx, fy + 4); ctx.ellipse(fx + Math.cos(a) * 6, fy + 4 + Math.sin(a) * 6, 6, 2.8, a, 0, TAU); }
        ctx.fill();
        ctx.fillStyle = '#ffe27a';
        ctx.beginPath(); ctx.arc(fx, fy + 2.5, 2.6, 0, TAU); ctx.fill();
      }
    }
  }
}

THEMES.river = {
  dress: dressRiver,

  animate(dt) {
    if (bits.length > 260) return;
    // bubbles in the geyser, and now and then one from the bed
    if (GOAL.x > cam.x - 60 && GOAL.x < cam.x + view.ww + 60) {
      for (let i = 0; i < 2; i++) if (Math.random() < dt * 22) bubble(GOAL.x, WATER.bed - rand(0, WATER.bed - WATER.top), 14);
    }
    if (Math.random() < dt * 2.5) bubble(cam.x + rand(view.ww), WATER.bed - 8);
  },

  back() {
    drawSky();
    drawForest(FOREST[1]);
    drawForest(FOREST[2]);
    // the far bank: a line of bushes along the water's edge
    const y = WATER.top - cam.y, off = cam.x * 0.62;
    if (y < -60 || y > view.wh + 60) return;
    for (let pass = 0; pass < 2; pass++) {
      ctx.fillStyle = pass ? '#5aa873' : '#3c8a62';
      ctx.beginPath();
      for (let i = Math.floor(off / 44) - 1; i * 44 - off < view.ww + 50; i++) {
        const x = i * 44 - off + hash(51, i) * 20, r = 20 + hash(52, i) * 16;
        ctx.moveTo(x + r, y - 4); ctx.arc(x + (pass ? r * 0.2 : 0), y - (pass ? 12 : 4), pass ? r * 0.55 : r, 0, TAU);
      }
      ctx.fill();
    }
  },

  world(x0, x1) {
    drawWater(x0, x1);
    drawBed(x0, x1);
    drawGeyser();
    drawWalls(x0, x1);
    drawFloats(x0, x1, false);
  },

  over(x0, x1) {
    // everything under the water is seen through it
    ctx.fillStyle = 'rgba(22,118,160,.2)';
    ctx.fillRect(x0 - 10, WATER.top, x1 - x0 + 20, WORLD.h + 400 - WATER.top);
    // and the surface is a bright, rippling line
    ctx.fillStyle = 'rgba(200,244,244,.4)';
    ctx.beginPath();
    for (let x = x0 - 14; x <= x1 + 14; x += 14) ctx.lineTo(x, ripple(x));
    for (let x = x1 + 14; x >= x0 - 14; x -= 14) ctx.lineTo(x, ripple(x + 30) + 6);
    ctx.fill();
    ctx.strokeStyle = 'rgba(240,253,252,.95)'; ctx.lineWidth = 2.2; ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let x = x0 - 14; x <= x1 + 14; x += 14) ctx.lineTo(x, ripple(x));
    ctx.stroke();
    drawFloats(x0, x1, true);
  },

  front() {
    drawMotes('#eafcff');
  },
};
