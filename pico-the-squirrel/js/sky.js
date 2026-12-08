'use strict';
/* Pico the Squirrel — the sky of the third level: the clouds Pico jumps along, high above everything,
 * with the rainbow over the last of them. */

const CLOUD = '#ffffff', CLOUD_SHADE = '#c6daf2';
const RAINBOW = ['#ff6b6b', '#ffa94d', '#ffe066', '#69db7c', '#4dabf7', '#b197fc'];

function dressSky() {
  for (const l of ledges) {
    const s = l.seed, lumps = l.lumps = [];
    // a row of small lumps along the top, where Pico stands, and bigger ones underneath
    for (let k = 0, n = Math.round(l.w / 21); k <= n; k++) {
      const r = 13 + hash(s, k) * 8;
      lumps.push({ dx: l.w * k / n, dy: r - 1 - hash(s, k + 50) * 4, r });
    }
    for (let k = 0, n = Math.max(2, Math.round(l.w / 38)); k <= n; k++) {
      const r = 19 + hash(s, k + 100) * 9;
      lumps.push({ dx: lerp(12, l.w - 12, k / n), dy: 17 + hash(s, k + 150) * 6, r });
    }
    lumps.push({ dx: -9, dy: 14, r: 13 }, { dx: l.w + 9, dy: 14, r: 13 });
  }
}

/** A drift of far clouds. depth: how slowly it slides past. */
function drawFarClouds(depth, gap, seed, size, alpha, band) {
  const ox = cam.x * depth + clock * 6 * depth, oy = cam.y * depth;
  ctx.fillStyle = `rgba(255,255,255,${alpha})`;
  ctx.beginPath();
  for (let i = Math.floor((ox - 200) / gap); i * gap - ox < view.ww + 200; i++) {
    const x = (i + hash(seed, i) * 0.7) * gap - ox, y = band + hash(seed, i + 300) * view.wh * 0.9 - oy, w = size * (0.7 + hash(seed, i + 600) * 0.8);
    for (let k = 0; k < 4; k++) {
      const px = x + (k - 1.5) * w * 0.42, r = w * (0.24 + hash(seed, i * 4 + k + 900) * 0.16);
      ctx.moveTo(px + r * 1.5, y); ctx.ellipse(px, y - (k % 2) * r * 0.4, r * 1.5, r, 0, 0, TAU);
    }
  }
  ctx.fill();
}

/** Rolling cloud tops across the bottom of the window, where the sky ends. */
function drawCloudSea(above, depth, seed, fill) {
  const y = WORLD.h - above - cam.y, ox = cam.x * depth;
  if (y > view.wh + 60) return;
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.rect(0, y, view.ww, view.wh - y + 10);
  for (let i = Math.floor(ox / 56) - 1; i * 56 - ox < view.ww + 60; i++) {
    const x = i * 56 - ox + hash(seed, i) * 24, r = 34 + hash(seed, i + 40) * 26;
    ctx.moveTo(x + r, y + 8); ctx.arc(x, y + 8, r, 0, TAU);
  }
  ctx.fill();
}

function drawClouds(x0, x1) {
  const seen = ledges.filter((l) => l.x + l.w + 40 > x0 && l.x - 40 < x1);
  for (let pass = 0; pass < 2; pass++) {                // the blue-grey underside first, then the white
    ctx.fillStyle = pass ? CLOUD : CLOUD_SHADE;
    ctx.beginPath();
    for (const l of seen) {
      const y = l.y + l.sag + (pass ? 0 : 8);
      for (const p of l.lumps) { ctx.moveTo(l.x + p.dx + p.r, y + p.dy); ctx.arc(l.x + p.dx, y + p.dy, p.r, 0, TAU); }
    }
    ctx.fill();
  }
}

/** The geyser that brought Pico up here, still spouting under the first cloud. */
function drawSpout() {
  const x = START.x, top = START.y + 26, bottom = WORLD.h + 60;
  if (x < cam.x - 80 || x > cam.x + view.ww + 80) return;
  const jet = ctx.createLinearGradient(x - 30, 0, x + 30, 0);
  jet.addColorStop(0, 'rgba(160,220,255,0)');
  jet.addColorStop(0.5, 'rgba(225,246,255,.85)');
  jet.addColorStop(1, 'rgba(160,220,255,0)');
  ctx.fillStyle = jet;
  ctx.beginPath();
  for (let y = bottom; y >= top; y -= 30) ctx.lineTo(x - 24 - Math.sin(y * 0.05 + clock * 9) * 4, y);
  for (let y = top; y <= bottom; y += 30) ctx.lineTo(x + 24 - Math.sin(y * 0.05 + clock * 9 + 1) * 4, y);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = 2; ctx.lineCap = 'round';
  ctx.setLineDash([16, 30]); ctx.lineDashOffset = clock * 260;
  ctx.beginPath();
  for (const dx of [-9, 0, 9]) { ctx.moveTo(x + dx, bottom); ctx.lineTo(x + dx, top + 10); }
  ctx.stroke();
  ctx.setLineDash([]);
}

function drawRainbow() {
  const x = GOAL.x - 60, y = GOAL.y + 380;
  if (x + 520 < cam.x || x - 520 > cam.x + view.ww) return;
  ctx.lineWidth = 12; ctx.globalAlpha = 0.6;
  RAINBOW.forEach((color, i) => {
    ctx.strokeStyle = color;
    ctx.beginPath(); ctx.arc(x, y, 500 - i * 12, Math.PI, TAU); ctx.stroke();
  });
  ctx.globalAlpha = 1;
}

THEMES.sky = {
  dress: dressSky,
  animate() {},

  back() {
    const sky = ctx.createLinearGradient(0, 0, 0, view.wh);
    sky.addColorStop(0, '#4b98e6');
    sky.addColorStop(0.55, '#a3d6f5');
    sky.addColorStop(1, '#ffe9d0');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, view.ww, view.wh);

    const x = view.ww * 0.76 - cam.x * 0.01, y = view.wh * 0.2 - cam.y * 0.03;
    const sun = ctx.createRadialGradient(x, y, 0, x, y, view.wh * 0.8);
    sun.addColorStop(0, 'rgba(255,254,236,1)');
    sun.addColorStop(0.06, 'rgba(255,251,220,.95)');
    sun.addColorStop(0.2, 'rgba(255,247,205,.4)');
    sun.addColorStop(1, 'rgba(255,247,205,0)');
    ctx.fillStyle = sun;
    ctx.fillRect(0, 0, view.ww, view.wh);

    drawFarClouds(0.06, 260, 61, 90, 0.5, 40);
    drawFarClouds(0.16, 420, 62, 150, 0.7, 120);
    drawCloudSea(330, 0.3, 63, '#dcebfa');
  },

  world(x0, x1) {
    drawRainbow();
    drawSpout();
    drawClouds(x0, x1);
  },

  over() {},

  front() {
    drawCloudSea(170, 0.7, 64, '#eef5fd');
    drawCloudSea(70, 1, 65, '#ffffff');
    drawMotes('#ffffff');
  },
};
