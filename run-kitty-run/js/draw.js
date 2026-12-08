'use strict';
/* Run, Kitty, Run! — painting the world: sky, street, buildings, vehicles, roofs and rooms.
 *
 * Nothing here is a sprite: every frame is built from flat polygons, drawn far-to-near.
 * Long things (trams, buildings) are cut into short pieces so that simple depth sorting works. */

/* ------------------------------------------------------------------ effects that live in the world */
const Fx = {
  time: 0, parts: [], texts: [],

  reset() { this.parts = []; this.texts = []; },

  add(type, x, y, z, o = {}) {
    if (this.parts.length > 260) return;
    this.parts.push({
      type, x, y, z,
      vx: o.vx || 0, vy: o.vy || 0, vz: o.vz || 0,
      life: 0, max: o.max || 0.5, size: o.size || 0.15, col: o.col || '#ffffff',
      rot: rand(TAU), spin: rand(-8, 8), g: o.g || 0,
    });
  },
  dust(x, y, z, n = 5, spread = 0.35) {
    for (let i = 0; i < n; i++) {
      this.add('dust', x + rand(-spread, spread), y + rand(0, 0.15), z + rand(-spread, spread), {
        vx: rand(-1.2, 1.2), vy: rand(0.4, 1.6), vz: rand(-2, 0.5), max: rand(0.3, 0.55), size: rand(0.12, 0.22), col: '#d9d3c6',
      });
    }
  },
  burst(type, x, y, z, n, col, power = 4) {
    for (let i = 0; i < n; i++) {
      const a = rand(TAU);
      this.add(type, x, y, z, {
        vx: Math.cos(a) * rand(0.4, 1) * power, vy: rand(0.3, 1.2) * power, vz: Math.sin(a) * rand(0.2, 0.7) * power,
        max: rand(0.45, 0.8), size: rand(0.09, 0.17), col: Array.isArray(col) ? pick(col) : col, g: 14,
      });
    }
  },
  text(str, x, y, z, col = '#ffffff', size = 1, dur = 0.9) { this.texts.push({ str, x, y, z, t: 0, dur, col, size }); },

  update(dt) {
    this.time += dt;
    for (const p of this.parts) {
      p.life += dt;
      p.vy -= p.g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.rot += p.spin * dt;
    }
    for (const t of this.texts) t.t += dt;
    if (this.parts.length) this.parts = this.parts.filter((p) => p.life < p.max);
    if (this.texts.length) this.texts = this.texts.filter((t) => t.t < t.dur);
  },

  draw() {
    for (const p of this.parts) {
      const dz = p.z - cam.z;
      if (dz < NEAR) continue;
      const k = FOC / dz, sx = CX + (p.x - cam.x) * k, sy = HOR - (p.y - cam.y) * k, u = p.life / p.max;
      ctx.fillStyle = p.col;
      if (p.type === 'dust' || p.type === 'puff') {
        ctx.globalAlpha = (1 - u) * (p.type === 'puff' ? 0.95 : 0.6);
        ctx.beginPath(); ctx.arc(sx, sy, p.size * (1 + u * 1.7) * k, 0, TAU); ctx.fill();
      } else if (p.type === 'star') {
        ctx.globalAlpha = 1 - u * u;
        const r = p.size * k * 1.5;
        ctx.save(); ctx.translate(sx, sy); ctx.rotate(p.rot);
        ctx.beginPath();
        for (let i = 0; i < 8; i++) { const rr = i & 1 ? r * 0.42 : r, a = (i / 8) * TAU; ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
        ctx.fill(); ctx.restore();
      } else if (p.type === 'leaf') {
        ctx.globalAlpha = 1 - u * u;
        ctx.save(); ctx.translate(sx, sy); ctx.rotate(p.rot);
        ctx.beginPath(); ctx.ellipse(0, 0, p.size * k, p.size * k * 0.45, 0, 0, TAU); ctx.fill(); ctx.restore();
      } else {
        ctx.globalAlpha = 1 - u;
        ctx.beginPath(); ctx.arc(sx, sy, p.size * k * (1 - u * 0.5), 0, TAU); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;

    // comic-book words: WOOF!, BONK!
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    for (const t of this.texts) {
      const dz = t.z - cam.z;
      if (dz < NEAR) continue;
      const k = FOC / dz, u = t.t / t.dur;
      const pop = u < 0.14 ? u / 0.14 : 1;
      const s = pop * t.size * clamp(0.75 * k, 20, 86);
      const y = HOR - (t.y - cam.y) * k - u * 34;
      ctx.globalAlpha = u > 0.7 ? (1 - u) / 0.3 : 1;
      ctx.font = `900 ${Math.max(8, s) | 0}px "Arial Rounded MT Bold", ui-rounded, "Nunito", system-ui, sans-serif`;
      const half = ctx.measureText(t.str).width / 2 + s * 0.15;            // keep the word on the screen
      const x = half * 2 < view.w ? clamp(CX + (t.x - cam.x) * k, half, view.w - half) : view.w / 2;
      ctx.lineWidth = s * 0.2; ctx.strokeStyle = '#1b1530';
      ctx.strokeText(t.str, x, y);
      ctx.fillStyle = t.col; ctx.fillText(t.str, x, y);
    }
    ctx.globalAlpha = 1;

  },
};

/** A lamp's bloom. Painted on the spot, so anything nearer the camera still covers it. */
function addGlow(x, y, r, rgb, a) {
  if (r < 3 || a < 0.02) return;
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(${rgb},${a.toFixed(3)})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
  ctx.globalCompositeOperation = 'source-over';
}

/** A soft oval shadow lying on a surface at height y. */
function groundShadow(x, y, z, rx, rz, a = 0.2) {
  if (z - rz < cam.z + NEAR) return;
  const k = SK(z), ya = SY(y, z - rz), yb = SY(y, z + rz);
  ctx.fillStyle = `rgba(8,10,30,${a})`;
  ctx.beginPath();
  ctx.ellipse(SX(x, z), (ya + yb) / 2, rx * k, Math.abs(ya - yb) / 2 + 0.5, 0, 0, TAU);
  ctx.fill();
}

/** An upright crate: draws whichever of its top, one side and near face the camera can see. */
function box3(x0, x1, y0, y1, z0, z1, col, fog = 0, lt = 1.12, ls = 0.78, lf = 1) {
  if (cam.y > y1) { ctx.fillStyle = shade(col, lt, fog); fillY(y1, x0, x1, z0, z1); }
  if (cam.x > x1) { ctx.fillStyle = shade(col, ls, fog); fillX(x1, y0, y1, z0, z1); }
  else if (cam.x < x0) { ctx.fillStyle = shade(col, ls, fog); fillX(x0, y0, y1, z0, z1); }
  if (z0 > cam.z + NEAR) { ctx.fillStyle = shade(col, lf, fog); rectZ(x0, x1, y0, y1, z0); }
}

/* ------------------------------------------------------------------ sky */
const STARS = Array.from({ length: 70 }, (_, i) => [hash(11, i), hash(12, i) * 0.92, 0.6 + hash(13, i) * 1.6]);
const PEAKS = Array.from({ length: 41 }, (_, i) => {
  const x = i / 40;
  return clamp(0.42 + 0.26 * Math.sin(x * 9.1 + 1.3) + 0.2 * Math.sin(x * 23.7 + 0.4) + 0.18 * (hash(5, i) - 0.5), 0.1, 1);
});
const CLOUDS = Array.from({ length: 6 }, (_, i) => ({
  x: hash(21, i), y: 0.1 + hash(22, i) * 0.48, s: 0.55 + hash(23, i) * 0.7, v: 0.003 + hash(24, i) * 0.005,
}));

/** aloft: she is above the clouds, so the town on the horizon is out of sight. */
function drawSky(time, aloft) {
  const w = view.w, hor = Math.max(HOR, 2);
  const g = ctx.createLinearGradient(0, 0, 0, hor);
  g.addColorStop(0, Light.top);
  g.addColorStop(1, Light.bot);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, hor + 2);

  if (Light.night > 0.3) {
    ctx.fillStyle = '#ffffff';
    for (const s of STARS) {
      ctx.globalAlpha = clamp((Light.night - 0.3) * 1.4, 0, 1) * (0.55 + 0.45 * Math.sin(time * s[2] + s[0] * 40));
      ctx.fillRect(s[0] * w, s[1] * hor, 1.7, 1.7);
    }
    ctx.globalAlpha = 1;
  }

  const drift = cam.x * 2;
  if (Light.sun > -0.2) {
    const sx = w * 0.74 - drift, sy = hor - Light.sun * hor * 0.95, r = Math.max(14, hor * 0.13);
    const warm = clamp(1 - Light.sun * 2.2, 0, 1);
    const halo = ctx.createRadialGradient(sx, sy, r * 0.4, sx, sy, r * 3.2);
    halo.addColorStop(0, `rgba(255,${(240 - warm * 60) | 0},${(190 - warm * 90) | 0},0.55)`);
    halo.addColorStop(1, 'rgba(255,220,160,0)');
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(sx, sy, r * 3.2, 0, TAU); ctx.fill();
    ctx.fillStyle = `rgb(255,${(246 - warm * 70) | 0},${(214 - warm * 110) | 0})`;
    ctx.beginPath(); ctx.arc(sx, sy, r, 0, TAU); ctx.fill();
  }
  if (Light.night > 0.3) {
    ctx.globalAlpha = clamp((Light.night - 0.3) * 1.6, 0, 1);
    const mx = w * 0.2 - drift, my = hor * 0.32, r = Math.max(11, hor * 0.1);
    ctx.fillStyle = '#f4f1dc';
    ctx.beginPath(); ctx.arc(mx, my, r, 0, TAU); ctx.fill();
    ctx.fillStyle = Light.top;
    ctx.beginPath(); ctx.arc(mx + r * 0.45, my - r * 0.22, r * 0.86, 0, TAU); ctx.fill();
    ctx.globalAlpha = 1;
  }

  ctx.fillStyle = Light.cloud;
  ctx.globalAlpha = 0.92 - Light.night * 0.55;
  for (const c of CLOUDS) {
    const s = c.s * Math.max(24, hor * 0.2);
    const x = (((c.x + time * c.v) % 1.3) - 0.15) * w - drift, y = c.y * hor;
    ctx.beginPath();
    ctx.arc(x, y, s * 0.5, 0, TAU);
    ctx.moveTo(x + s * 1.2, y - s * 0.22); ctx.arc(x + s * 0.6, y - s * 0.22, s * 0.62, 0, TAU);
    ctx.moveTo(x + s * 1.75, y); ctx.arc(x + s * 1.25, y, s * 0.5, 0, TAU);
    ctx.rect(x, y, s * 1.25, s * 0.5);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // far mountains with snow on the tallest
  const mh = hor * 0.46, span = w * 1.3, x0 = -w * 0.15 - cam.x * 3;
  ctx.fillStyle = Light.mountain;
  ctx.beginPath();
  ctx.moveTo(-20, hor + 2);
  for (let i = 0; i < PEAKS.length; i++) ctx.lineTo(x0 + (i / 40) * span, hor - PEAKS[i] * mh);
  ctx.lineTo(w + 20, hor + 2);
  ctx.fill();
  ctx.fillStyle = Light.snow;
  const dx = span / 40;
  for (let i = 1; i < PEAKS.length - 1; i++) {
    const p = PEAKS[i];
    if (p < 0.5 || p < PEAKS[i - 1] || p < PEAKS[i + 1]) continue;
    const x = x0 + i * dx;
    ctx.beginPath();
    ctx.moveTo(x, hor - p * mh);
    ctx.lineTo(x - dx * 0.5, hor - lerp(p, PEAKS[i - 1], 0.5) * mh);
    ctx.lineTo(x - dx * 0.12, hor - (p - 0.07) * mh);
    ctx.lineTo(x + dx * 0.16, hor - (p - 0.1) * mh);
    ctx.lineTo(x + dx * 0.5, hor - lerp(p, PEAKS[i + 1], 0.5) * mh);
    ctx.fill();
  }

  if (aloft) return;
  // the rest of the town, far off
  ctx.fillStyle = Light.skyline;
  const n = 46, bw = (w * 1.2) / n, sx0 = -w * 0.1 - cam.x * 6;
  for (let i = 0; i < n; i++) {
    const bh = (0.05 + 0.17 * hash(31, i) * hash(33, i >> 2)) * hor + 4;
    ctx.fillRect(sx0 + i * bw, hor - bh, bw + 1, bh + 2);
  }
}

/* ------------------------------------------------------------------ the ground */
function drawGround() {
  const zN = cam.z + NEAR, zF = cam.z + 900;
  lightMode = 0;
  ctx.fillStyle = shade('#8a949d');
  ctx.fillRect(0, HOR, view.w, view.h - HOR + 1);

  // pavements, with a joint every few steps to show speed
  ctx.fillStyle = shade('#bcc2c9');
  fillY(0.16, -WALK_OUT - 14, -ROAD_HALF, zN, zF);
  fillY(0.16, ROAD_HALF, WALK_OUT + 14, zN, zF);
  ctx.fillStyle = shade('#a5acb5');
  for (let z = Math.ceil(zN / 3) * 3; z < cam.z + 100; z += 3) {
    fillY(0.16, ROAD_HALF + 0.25, WALK_OUT, z, z + 0.08);
    fillY(0.16, -WALK_OUT, -ROAD_HALF - 0.25, z, z + 0.08);
  }

  ctx.fillStyle = shade('#4c5260');
  fillY(0, -ROAD_HALF, ROAD_HALF, zN, zF);
  ctx.fillStyle = shade('#8e959f');
  fillX(-ROAD_HALF, 0, 0.16, zN, zF);
  fillX(ROAD_HALF, 0, 0.16, zN, zF);
  ctx.fillStyle = shade('#d5d9de');
  fillY(0.16, -ROAD_HALF - 0.25, -ROAD_HALF, zN, zF);
  fillY(0.16, ROAD_HALF, ROAD_HALF + 0.25, zN, zF);

  for (const d of World.decals) {
    if (d.z + 4 < zN || d.z > cam.z + DRAW_DIST) continue;
    if (d.type === 'zebra') {
      ctx.fillStyle = shade('#e9e7dc', 1, fogOf(d.z));
      for (let x = -3.6; x < 3.4; x += 0.9) fillY(0.004, x, x + 0.5, d.z, d.z + 3);
    } else if (d.z > zN) {
      const x = d.x, z = d.z, y = 0.004;
      ctx.fillStyle = shade('#ffd23f', 1, fogOf(z));
      poly3([x - 0.22, y, z, x + 0.22, y, z, x + 0.22, y, z + 2.4, x + 0.62, y, z + 2.4, x, y, z + 3.9, x - 0.62, y, z + 2.4, x - 0.22, y, z + 2.4]);
      ctx.fill();
    }
  }

  // lane dashes and tram rails
  ctx.fillStyle = shade('#d9d6c8');
  for (let z = Math.floor(zN / 7) * 7; z < cam.z + 130; z += 7) {
    fillY(0.003, -1.26, -1.14, z, z + 2.6);
    fillY(0.003, 1.14, 1.26, z, z + 2.6);
  }
  ctx.fillStyle = shade('#99a2ae');
  for (const l of LANES) {
    const x = laneX(l);
    fillY(0.006, x - 0.56, x - 0.48, zN, zF);
    fillY(0.006, x + 0.48, x + 0.56, zN, zF);
  }

  for (const h of World.houses) {
    if (h.z1 < zN || h.z0 > cam.z + DRAW_DIST) continue;
    lightMode = 2;
    for (const r of h.rooms) drawFloor(r);
    lightMode = 0;
    ctx.fillStyle = shade('#7a5a3c');
    for (const l of h.front) fillY(0.01, laneX(l) - 0.85, laneX(l) + 0.85, h.z0 - 1.6, h.z0 - 0.3);
  }

  // haze where the street meets the sky
  const band = (view.h - HOR) * 0.1, c = Light.haze;
  const hz = ctx.createLinearGradient(0, HOR, 0, HOR + band);
  hz.addColorStop(0, `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},0.9)`);
  hz.addColorStop(1, `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},0)`);
  ctx.fillStyle = hz;
  ctx.fillRect(0, HOR - 1, view.w, band + 1);
}

function drawFloor(r) {
  const X = HOUSE_HALF, zN = cam.z + NEAR;
  if (r.z1 < zN) return;
  if (r.floor === 'wood') {
    ctx.fillStyle = shade('#c99a66'); fillY(0.02, -X, X, r.z0, r.z1);
    ctx.fillStyle = shade('#b28350');
    for (let x = -X + 0.7; x < X - 0.1; x += 0.7) fillY(0.022, x - 0.025, x + 0.025, r.z0, r.z1);
  } else if (r.floor === 'tile') {
    ctx.fillStyle = shade('#ece7db'); fillY(0.02, -X, X, r.z0, r.z1);
    ctx.fillStyle = shade('#7fb0bf');
    const c = 1.4;
    let j = 0;
    for (let z = r.z0; z < r.z1 - 0.01; z += c, j++) {
      if (z + c < zN) continue;
      for (let i = 0; i < 6; i++) if ((i + j) & 1) fillY(0.022, -X + i * c, -X + (i + 1) * c, z, Math.min(z + c, r.z1));
    }
  } else {
    ctx.fillStyle = shade('#a8524a'); fillY(0.02, -X, X, r.z0, r.z1);
    ctx.fillStyle = shade('#bd645a'); fillY(0.022, -X + 0.5, X - 0.5, r.z0 + 0.5, r.z1 - 0.5);
  }
  if (r.rug) {
    ctx.fillStyle = shade(r.rug.col, 0.9); fillY(0.03, -1.7, 1.7, r.rug.z, r.rug.z + 3.4);
    ctx.fillStyle = shade('#f6e7b8'); fillY(0.032, -1.4, 1.4, r.rug.z + 0.3, r.rug.z + 3.1);
    ctx.fillStyle = shade(r.rug.col, 1.05); fillY(0.034, -1.15, 1.15, r.rug.z + 0.55, r.rug.z + 2.85);
  }
}

/* ------------------------------------------------------------------ what to draw, and in which order */
const items = [];
const PROP_DRAW = {};

function paintItems() {
  items.sort((a, b) => b.key - a.key);
  for (const it of items) {
    if (it.a < 1) { ctx.globalAlpha = it.a; it.fn(it); ctx.globalAlpha = 1; }
    else it.fn(it);
  }
}

function collectItems() {
  items.length = 0;
  const zN = cam.z + NEAR, zF = cam.z + DRAW_DIST;
  for (const s of World.scenery) {
    if (s.type === 'bld') {
      if (s.z1 < zN || s.z0 > zF) continue;
      // buildings beside a roof run or a house are drawn before it, so its roof and walls cover them
      items.push({ key: s.under ? s.under + 1 + s.z1 * 1e-4 : s.z1, fn: drawBuilding, o: s });
    } else {
      if (s.z < zN + 0.6 || s.z > zF) continue;
      items.push({ key: s.z, fn: s.type === 'tree' ? drawTree : s.type === 'lamp' ? drawLamp : drawWire, o: s });
    }
  }
  for (const b of World.boxes) {
    if (b.z1 < zN || b.z0 > zF) continue;
    if (b.vehicle) { vehicleItems(b, zN, zF); continue; }
    switch (b.kind) {
      case 'roof':
        items.push({ key: b.z1 + 0.05, fn: drawRoofTop, o: b });
        if (b.z0 > zN) items.push({ key: cam.y >= b.y1 ? b.z0 + 0.1 : b.z0 - 0.05, fn: drawRoofFront, o: b });
        break;
      case 'ramp': items.push({ key: b.z1 - 0.06, fn: drawRamp, o: b }); break;
      case 'hwall': break;                                   // painted as part of its house
      default: {
        // once she is past something it melts away, so it never blocks the camera's view of her
        const behind = Player.z - b.z1;
        if (behind > 2.4 || b.popped) break;
        items.push({ key: b.z1, fn: PROP_DRAW[b.kind], o: b, a: behind > 0.5 ? 1 - (behind - 0.5) / 1.9 : 1 });
      }
    }
  }
  for (const h of World.houses) {
    if (h.z1 < zN || h.z0 > zF) continue;
    items.push({ key: h.z1 + 0.1, fn: drawHouseInside, o: h });
    if (h.z0 > zN) items.push({ key: h.z0 - 0.05, fn: drawHouseFront, o: h });
  }
  for (const p of World.pickups) {
    if (p.sky || p.taken || p.z < zN + 0.3 || p.z > zF) continue;
    items.push({ key: p.z, fn: drawPickup, o: p });
  }
  for (const d of World.decor) {
    if (d.gone || d.z < zN + 0.3 || d.z > zF) continue;
    items.push({ key: d.z, fn: drawDecor, o: d });
  }
  for (const f of World.flights) {
    if (f.z0 < zN + 0.5 || f.z0 > zF) continue;
    items.push({ key: f.z0, fn: drawGate, o: f });
  }
}

/** Everything up in the air: flying fish, and the clouds she flies between. `up` is how far the camera has climbed, 0..1. */
function collectSkyItems(up, mist) {
  items.length = 0;
  const zN = cam.z + NEAR, zF = cam.z + DRAW_DIST;
  for (const p of World.pickups) {
    if (!p.sky || p.taken || p.z < zN + 0.3 || p.z > zF) continue;
    items.push({ key: p.z, fn: drawPickup, o: p });
  }
  // from down in the street those clouds cannot be seen, and in the thick of the mist neither
  const show = smooth(clamp(up * 3.5, 0, 1)) * (1 - mist * mist);
  if (show < 0.02) return;
  for (const c of World.clouds) {
    const dz = c.z - cam.z;
    if (dz < 4 || dz > DRAW_DIST) continue;
    // they come out of the haze, and thin out again before one can swallow the camera
    const a = show * Math.min(1, (DRAW_DIST - dz) / 40, (dz - 4) / 12);
    if (a > 0.02) items.push({ key: c.z, fn: drawCloud, o: c, a });
  }
}

/* ------------------------------------------------------------------ street scenery */
function drawBuilding(it) {
  const b = it.o, s = b.side, xf = s * WALK_OUT, xo = xf + s * b.depth;
  const fog = fogOf(b.z0), near = b.z0 - cam.z < 95;
  const xa = Math.min(xf, xo), xb = Math.max(xf, xo);
  lightMode = 0;
  if (cam.y > b.h) { ctx.fillStyle = shade(b.roof, 1, fog); fillY(b.h, xa, xb, b.z0, b.z1); }
  if (b.z0 > cam.z + NEAR) { ctx.fillStyle = shade(b.col, 0.74, fog); rectZ(xa, xb, 0, b.h, b.z0); }
  ctx.fillStyle = shade(b.col, 1, fog); fillX(xf, 0, b.h, b.z0, b.z1);
  ctx.fillStyle = shade('#fbf6ec', 0.96, fog); fillX(xf, b.h - 0.4, b.h, b.z0, b.z1);       // cornice
  ctx.fillStyle = shade(b.col, 0.86, fog); fillX(xf, 0.16, 0.7, b.z0, b.z1);                 // plinth
  if (fog >= 5) return;

  const len = b.z1 - b.z0, zN = cam.z + NEAR;
  const cols = Math.max(1, Math.floor((len - 0.8) / 2.5)), pitch = len / cols;
  const floors = Math.max(1, Math.floor((b.h - 3.9) / 2.5));
  const glass = shade('#4a6885', 1, fog), lit = Light.night > 0.35;
  for (let f = 0; f < floors; f++) {
    const y = 3.9 + f * 2.5;
    for (let c = 0; c < cols; c++) {
      const zc = b.z0 + (c + 0.5) * pitch;
      if (zc + 0.6 < zN) continue;
      ctx.fillStyle = lit && hash(b.seed, f * 16 + c) < Light.night * 0.5 ? '#ffd98a' : glass;
      fillX(xf, y, y + 1.45, zc - 0.55, zc + 0.55);
      if (near) { ctx.fillStyle = shade('#fbf6ec', 0.95, fog); fillX(xf, y - 0.14, y, zc - 0.68, zc + 0.68); }
    }
  }
  // street level: a shop under a striped awning, or a front door and windows
  if (b.shop) {
    ctx.fillStyle = lit ? '#ffe2a3' : shade('#2f4656', 1, fog);
    fillX(xf, 0.75, 2.5, b.z0 + 0.7, b.z1 - 0.7);
    if (near) {
      const xw = xf - s * 1.25;
      const stripes = Math.max(2, Math.round((len - 0.8) / 1.1)), sw = (len - 0.8) / stripes;
      for (let i = 0; i < stripes; i++) {
        const za = b.z0 + 0.4 + i * sw;
        if (za + sw < zN + 0.2) continue;
        ctx.fillStyle = shade(i & 1 ? '#fbf6ec' : b.shop, 1, fog);
        poly3([xf, 3.25, za, xf, 3.25, za + sw, xw, 2.75, za + sw, xw, 2.75, za]);
        ctx.fill();
      }
      ctx.fillStyle = shade(b.shop, 0.8, fog);
      fillX(xw, 2.5, 2.75, b.z0 + 0.4, b.z1 - 0.4);
    }
  } else {
    const dz = b.z0 + 1.2 + hash(b.seed, 99) * Math.max(0, len - 3.4);
    ctx.fillStyle = shade('#6b4a3a', 1, fog); fillX(xf, 0.16, 2.5, dz, dz + 1.1);
    ctx.fillStyle = lit ? '#ffd98a' : glass;
    for (let c = 0; c < cols; c++) {
      const zc = b.z0 + (c + 0.5) * pitch;
      if (Math.abs(zc - dz - 0.55) < 1.4) continue;
      fillX(xf, 1.1, 2.5, zc - 0.55, zc + 0.55);
    }
  }
}

function drawTree(it) {
  const t = it.o, x = t.side * 5.3, z = t.z, fog = fogOf(z);
  const r = 1.0 + hash(t.seed, 1) * 0.4, h = 2.5 + hash(t.seed, 2) * 0.8;
  lightMode = 0;
  groundShadow(x, 0.17, z, r * 1.1, 0.7, 0.18);
  ctx.fillStyle = shade('#7a5636', 1, fog); rectZ(x - 0.13, x + 0.13, 0.16, h, z);
  ctx.fillStyle = shade('#2f7d3f', 1, fog);
  disc(x - r * 0.55, h + 0.2, z, r * 0.8); disc(x + r * 0.55, h + 0.25, z, r * 0.78);
  ctx.fillStyle = shade('#3f9a4b', 1, fog); disc(x, h + 0.75, z, r);
  ctx.fillStyle = shade('#5cb85f', 1, fog); disc(x - r * 0.25, h + 1.05, z, r * 0.5);
}

function drawLamp(it) {
  const t = it.o, x = t.side * 4.55, z = t.z, fog = fogOf(z), k = SK(z);
  const ax = x - t.side * 1.1, on = Light.night > 0.35;
  lightMode = 0;
  ctx.fillStyle = shade('#3b4352', 1, fog);
  rectZ(x - 0.06, x + 0.06, 0.16, 5.2, z);
  rectZ(Math.min(x, ax), Math.max(x, ax), 5.1, 5.22, z);
  ctx.fillStyle = on ? '#fff3c4' : shade('#e9edf2', 1, fog);
  rectZ(ax - 0.28, ax + 0.28, 4.86, 5.1, z);
  if (on) addGlow(SX(ax, z), SY(4.9, z), 2.6 * k, '255,226,150', 0.5 * Light.night);
}

/** A pair of tram poles with the span wire between them. */
function drawWire(it) {
  const z = it.o.z, fog = fogOf(z), k = SK(z);
  lightMode = 0;
  ctx.fillStyle = shade('#47505e', 1, fog);
  rectZ(-4.5, -4.36, 0.16, 6.9, z);
  rectZ(4.36, 4.5, 0.16, 6.9, z);
  ctx.strokeStyle = shade('#2c323d', 1, fog);
  ctx.lineWidth = Math.max(1, 0.035 * k);
  ctx.beginPath();
  ctx.moveTo(SX(-4.43, z), SY(6.7, z));
  ctx.quadraticCurveTo(SX(0, z), SY(6.1, z), SX(4.43, z), SY(6.7, z));
  ctx.stroke();
}

/* ------------------------------------------------------------------ buses, trams and cars */
const BUS_STYLES = [
  { body: '#e2493b', roof: '#f4ecdf', band: '#ffffff' },
  { body: '#f0b429', roof: '#f7f1e3', band: '#3a3f4a' },
  { body: '#2e9d6e', roof: '#eef3ea', band: '#ffffff' },
];
const TRAM_STYLES = [
  { body: '#2f6fc4', upper: '#f4f1e6', roof: '#8b939f' },
  { body: '#d8443a', upper: '#f6efe2', roof: '#8b939f' },
  { body: '#1f8a8a', upper: '#f1ead8', roof: '#7f8791' },
];
const CAR_STYLES = [{ body: '#29a3a3' }, { body: '#f2c12e' }, { body: '#f5f5f0' }, { body: '#8e6bd1' }, { body: '#ef6f5e' }];
const styleOf = (b) => (b.kind === 'bus' ? BUS_STYLES : b.kind === 'tram' ? TRAM_STYLES : CAR_STYLES)[b.style];

function vehicleItems(b, zN, zF) {
  const len = b.z1 - b.z0, n = Math.max(1, Math.round(len / 3.2)), dl = len / n;
  for (let i = 0; i < n; i++) {
    const s0 = b.z0 + i * dl, s1 = s0 + dl;
    if (s1 < zN || s0 > zF) continue;
    items.push({ key: s1, fn: drawVehicleSlice, o: b, i, s0, s1 });
  }
}

function drawVehicleSlice(it) {
  const b = it.o, s0 = it.s0, s1 = it.s1, kind = b.kind, st = styleOf(b);
  const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2, base = b.base, yb = base + 0.36, yt = b.y1;
  const fog = fogOf(s0), lit = Light.night > 0.45 && kind !== 'car';
  lightMode = 0;
  ctx.fillStyle = 'rgba(8,10,30,0.25)';
  fillY(base + 0.012, x0 - 0.12, x1 + 0.12, s0, s1);

  const sideX = cam.x > x1 ? x1 : cam.x < x0 ? x0 : null;
  if (sideX !== null) {
    // a strip of the side between two depths, clipped to this slice
    const seg = (za, zb, ya, yc) => { za = Math.max(za, s0); zb = Math.min(zb, s1); if (zb > za) fillX(sideX, ya, yc, za, zb); };
    ctx.fillStyle = shade(st.body, 0.8, fog); fillX(sideX, yb, yt, s0, s1);
    if (kind === 'tram') { ctx.fillStyle = shade(st.upper, 0.8, fog); fillX(sideX, base + 1.5, yt, s0, s1); }
    if (kind === 'bus') { ctx.fillStyle = shade(st.band, 0.82, fog); fillX(sideX, base + 1.3, base + 1.46, s0, s1); }
    // windows at a steady pitch along the whole vehicle
    const car = kind === 'car';
    const wy0 = base + (car ? 0.86 : 1.62), wy1 = base + (car ? 1.36 : 2.62);
    const pitch = car ? 1.4 : 1.72, wl = pitch - 0.34;
    const count = Math.max(1, Math.floor((b.len - 1 + 0.34) / pitch));
    const lead = (b.len - (count * pitch - 0.34)) / 2;
    ctx.fillStyle = lit ? '#ffe6a6' : shade('#263850', 0.9, fog);
    for (let i = 0; i < count; i++) { const za = b.z0 + lead + i * pitch; seg(za, za + wl, wy0, wy1); }
    if (kind === 'tram') {
      ctx.fillStyle = shade('#22252d', 1, fog);
      for (let j = 1; j < b.cars; j++) { const zj = b.z0 + j * (KINDS.tram.len + 0.5) - 0.5; seg(zj, zj + 0.5, yb, yt - 0.1); }
    }
    ctx.fillStyle = shade('#1c1e25', 1, fog);
    fillX(sideX, base + 0.18, yb + 0.05, s0, s1);
    if (kind !== 'tram') {
      for (const zc of car ? [b.z0 + 0.75, b.z1 - 0.75] : [b.z0 + 1.7, b.z1 - 2.2]) {
        if (zc < s0 || zc >= s1 || zc - 0.5 < cam.z + NEAR) continue;
        const k = SK(zc), wx = SX(sideX, zc), wy = SY(base + 0.42, zc);
        const rx = Math.max(0.6, Math.abs(SX(sideX, zc - 0.42) - SX(sideX, zc + 0.42)) / 2);
        ctx.fillStyle = shade('#16181d', 1, fog);
        ctx.beginPath(); ctx.ellipse(wx, wy, rx, 0.42 * k, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = shade('#8b929c', 1, fog);
        ctx.beginPath(); ctx.ellipse(wx, wy, rx * 0.45, 0.19 * k, 0, 0, TAU); ctx.fill();
      }
    }
  }

  if (cam.y > yt) {
    const roofCol = kind === 'car' ? st.body : st.roof;
    ctx.fillStyle = shade(roofCol, kind === 'car' ? 1.14 : 1, fog);
    fillY(yt, x0, x1, s0, s1);
    ctx.fillStyle = shade(roofCol, 0.86, fog);
    const top = (za, zb, xa, xb) => { za = Math.max(za, s0); zb = Math.min(zb, s1); if (zb > za) fillY(yt + 0.002, xa, xb, za, zb); };
    if (kind === 'bus') { top(b.z0 + 2, b.z0 + 3.3, b.x - 0.6, b.x + 0.6); top(b.z0 + 6, b.z0 + 7.3, b.x - 0.6, b.x + 0.6); }
    else if (kind === 'tram') {
      for (let j = 0; j < b.cars; j++) { const c0 = b.z0 + j * (KINDS.tram.len + 0.5); top(c0 + 2.5, c0 + 7.5, b.x - 0.55, b.x + 0.55); }
    }
  }
  if (it.i === 0 && b.z0 > cam.z + NEAR) drawVehicleFace(b, st, fog, lit);
}

/** The end of a vehicle that faces the camera: its nose if it is coming at us, otherwise its tail. */
function drawVehicleFace(b, st, fog, lit) {
  const z = b.z0, k = SK(z), kind = b.kind;
  const X0 = SX(b.x - b.w / 2, z), Yg = SY(b.base, z), Yt = SY(b.y1, z);
  const w = b.w * k, Yb = Yg - 0.36 * k, h = Yb - Yt;
  const R = (fx, fy, fw, fh, r = 0) => {
    if (r) { rrect(X0 + fx * w, Yt + fy * h, fw * w, fh * h, r * w); ctx.fill(); }
    else ctx.fillRect(X0 + fx * w, Yt + fy * h, fw * w, fh * h);
  };
  const dot = (fx, fy, r) => { ctx.beginPath(); ctx.arc(X0 + fx * w, Yt + fy * h, r * w, 0, TAU); ctx.fill(); };
  const glass = lit ? '#ffe6a6' : shade('#22344c', 1, fog);
  const dark = shade('#1a1c23', 1, fog);
  const lampOn = '#fff7cf', lampRed = shade('#e0352f', 1.1, fog);
  const number = (fx, fy, fh) => {
    if (h < 70) return;
    ctx.font = `700 ${Math.round(fh * h)}px "Arial Rounded MT Bold", ui-rounded, system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffb52e';
    ctx.fillText(b.route, X0 + fx * w, Yt + fy * h);
  };

  ctx.fillStyle = dark;                                                   // wheels
  ctx.fillRect(X0 + 0.05 * w, Yb - 0.08 * h, 0.2 * w, Yg - Yb + 0.08 * h);
  ctx.fillRect(X0 + 0.75 * w, Yb - 0.08 * h, 0.2 * w, Yg - Yb + 0.08 * h);

  if (kind === 'bus') {
    ctx.fillStyle = shade(st.body, 1, fog); R(0, 0, 1, 1, 0.09);
    ctx.fillStyle = shade(st.band, 1, fog); R(0, 0.6, 1, 0.05);
    ctx.fillStyle = dark; R(0.16, 0.045, 0.68, 0.11, 0.02);
    number(0.5, 0.1, 0.085);
    if (b.front) {
      ctx.fillStyle = glass; R(0.07, 0.2, 0.86, 0.36, 0.04);
      ctx.fillStyle = dark; R(-0.07, 0.22, 0.06, 0.13, 0.01); R(1.01, 0.22, 0.06, 0.13, 0.01);       // mirrors
      ctx.fillStyle = lampOn; dot(0.15, 0.77, 0.055); dot(0.85, 0.77, 0.055);
    } else {
      ctx.fillStyle = glass; R(0.14, 0.2, 0.72, 0.28, 0.04);
      ctx.fillStyle = dark; R(0.3, 0.68, 0.4, 0.16, 0.02);
      ctx.fillStyle = lampRed; R(0.05, 0.7, 0.11, 0.1, 0.02); R(0.84, 0.7, 0.11, 0.1, 0.02);
    }
    ctx.fillStyle = dark; R(0, 0.9, 1, 0.1, 0.03);
    ctx.fillStyle = shade('#f4f1ea', 1, fog); R(0.4, 0.91, 0.2, 0.06);
  } else if (kind === 'tram') {
    ctx.fillStyle = shade(st.body, 1, fog); R(0, 0, 1, 1, 0.16);
    ctx.fillStyle = shade(st.upper, 1, fog); R(0, 0, 1, 0.5, 0.16); R(0, 0.3, 1, 0.25);
    ctx.fillStyle = shade('#ffffff', 0.97, fog); R(0, 0.55, 1, 0.03);
    ctx.fillStyle = glass; R(0.09, 0.15, 0.82, 0.33, 0.07);
    ctx.fillStyle = dark; R(0.3, 0.04, 0.4, 0.085, 0.02);
    number(0.5, 0.083, 0.07);
    if (b.front) { ctx.fillStyle = lampOn; dot(0.5, 0.71, 0.06); dot(0.2, 0.8, 0.04); dot(0.8, 0.8, 0.04); }
    else { ctx.fillStyle = lampRed; dot(0.2, 0.8, 0.045); dot(0.8, 0.8, 0.045); }
    ctx.fillStyle = dark; R(0.05, 0.9, 0.9, 0.1, 0.03); R(0.42, 0.85, 0.16, 0.1);
    // pantograph
    ctx.strokeStyle = dark; ctx.lineWidth = Math.max(1, 0.05 * k);
    ctx.beginPath();
    ctx.moveTo(X0 + 0.32 * w, Yt); ctx.lineTo(X0 + 0.5 * w, Yt - 0.62 * k); ctx.lineTo(X0 + 0.68 * w, Yt);
    ctx.moveTo(X0 + 0.26 * w, Yt - 0.62 * k); ctx.lineTo(X0 + 0.74 * w, Yt - 0.62 * k);
    ctx.stroke();
  } else {
    ctx.fillStyle = shade(st.body, 1, fog); R(0, 0, 1, 1, 0.18);
    ctx.fillStyle = shade(st.body, 0.84, fog); R(0, 0.5, 1, 0.5, 0.1);
    ctx.fillStyle = glass; R(0.13, 0.1, 0.74, 0.34, 0.08);
    if (b.front) { ctx.fillStyle = lampOn; R(0.06, 0.56, 0.17, 0.13, 0.03); R(0.77, 0.56, 0.17, 0.13, 0.03); ctx.fillStyle = dark; R(0.32, 0.58, 0.36, 0.09, 0.02); }
    else { ctx.fillStyle = lampRed; R(0.06, 0.56, 0.17, 0.13, 0.03); R(0.77, 0.56, 0.17, 0.13, 0.03); }
    ctx.fillStyle = dark; R(0.02, 0.84, 0.96, 0.16, 0.05);
    ctx.fillStyle = shade('#f4f1ea', 1, fog); R(0.38, 0.64, 0.24, 0.11);
  }

  if (b.front) {
    const a = 0.22 + Light.night * 0.5, fy = kind === 'car' ? 0.62 : 0.77, r = (1.1 + Light.night) * k;
    addGlow(X0 + 0.15 * w, Yt + fy * h, r, '255,244,190', a);
    addGlow(X0 + 0.85 * w, Yt + fy * h, r, '255,244,190', a);
  }
}

/* ------------------------------------------------------------------ things to jump over, roll under or dodge */
PROP_DRAW.bush = (it) => {
  const b = it.o, fog = fogOf(b.z0), zc = (b.z0 + b.z1) / 2, y = b.base;
  const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2;
  lightMode = 0;
  groundShadow(b.x, y + 0.01, zc, b.w * 0.56, 0.75);
  box3(x0 + 0.1, x1 - 0.1, y, y + 0.36, b.z0 + 0.05, b.z1 - 0.05, '#a8653c', fog);
  for (let i = 0; i < 5; i++) {
    ctx.fillStyle = shade(i & 1 ? '#2f8040' : '#3c9a4c', 1, fog);
    disc(x0 + 0.32 + (i / 4) * (b.w - 0.64), y + 0.58 + hash(b.seed, i + 9) * 0.1, zc, 0.36 + hash(b.seed, i) * 0.12);
  }
  ctx.fillStyle = shade('#62bb62', 1, fog);
  for (let i = 0; i < 3; i++) disc(x0 + 0.5 + i * (b.w - 1) / 2, y + 0.8, zc, 0.17);
  if (!fog) {
    ctx.fillStyle = shade('#ff8fb0');
    for (let i = 0; i < 4; i++) disc(x0 + 0.3 + hash(b.seed, 20 + i) * (b.w - 0.6), y + 0.5 + hash(b.seed, 30 + i) * 0.4, zc, 0.06);
  }
};

PROP_DRAW.barrier = (it) => {
  const b = it.o, fog = fogOf(b.z0), y = b.base, z = b.z0;
  const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2;
  lightMode = 0;
  groundShadow(b.x, y + 0.01, z + 0.2, b.w * 0.52, 0.45);
  ctx.fillStyle = shade('#3a3f4a', 1, fog);
  rectZ(x0 + 0.12, x0 + 0.24, y, y + 0.6, z); rectZ(x1 - 0.24, x1 - 0.12, y, y + 0.6, z);
  box3(x0, x1, y + 0.46, y + 0.95, b.z0, b.z1, '#f4f1ea', fog);
  ctx.fillStyle = shade('#e23b3b', 1, fog);
  const sw = b.w / 9;
  for (let i = 0; i < 5; i++) rectZ(x0 + i * 2 * sw, x0 + i * 2 * sw + sw, y + 0.46, y + 0.95, z);
  ctx.fillStyle = shade('#ffb52e', 1.05, fog);
  disc(x0 + 0.18, y + 1.04, z, 0.09); disc(x1 - 0.18, y + 1.04, z, 0.09);
};

PROP_DRAW.bin = (it) => {
  const b = it.o, fog = fogOf(b.z0), y = b.base;
  const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2;
  lightMode = 0;
  groundShadow(b.x, y + 0.01, (b.z0 + b.z1) / 2, 0.62, 0.62);
  box3(x0 + 0.08, x1 - 0.08, y, y + 1.0, b.z0 + 0.08, b.z1 - 0.08, '#2f8f6a', fog);
  box3(x0, x1, y + 0.98, y + 1.15, b.z0, b.z1, '#256f54', fog);
  ctx.fillStyle = shade('#f4f1ea', 1, fog);
  rectZ(b.x - 0.2, b.x + 0.2, y + 0.42, y + 0.74, b.z0 + 0.08);
};

PROP_DRAW.cones = (it) => {
  const b = it.o, fog = fogOf(b.z0), y = b.base, z = b.z0 + 0.3, k = SK(z);
  lightMode = 0;
  for (const dx of [-0.66, 0, 0.66]) {
    const cx = b.x + dx, X = SX(cx, z), Yb = SY(y + 0.07, z), Yt = SY(y + 0.78, z), hh = Yb - Yt;
    groundShadow(cx, y + 0.01, z, 0.32, 0.3, 0.18);
    ctx.fillStyle = shade('#e8651a', 0.85, fog); rectZ(cx - 0.27, cx + 0.27, y, y + 0.07, z);
    const half = (t) => (0.2 - 0.165 * t) * k;        // half-width at height t (0 bottom, 1 top)
    ctx.fillStyle = shade('#ff7a1f', 1, fog);
    ctx.beginPath(); ctx.moveTo(X - half(0), Yb); ctx.lineTo(X - half(1), Yt); ctx.lineTo(X + half(1), Yt); ctx.lineTo(X + half(0), Yb); ctx.fill();
    ctx.fillStyle = shade('#ffffff', 0.97, fog);
    ctx.beginPath();
    ctx.moveTo(X - half(0.42), Yb - hh * 0.42); ctx.lineTo(X - half(0.64), Yb - hh * 0.64);
    ctx.lineTo(X + half(0.64), Yb - hh * 0.64); ctx.lineTo(X + half(0.42), Yb - hh * 0.42); ctx.fill();
  }
};

/** A works board on two posts with a gap underneath: roll! */
PROP_DRAW.banner = (it) => {
  const b = it.o, fog = fogOf(b.z0), y = b.base, z = b.z0, k = SK(z);
  const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2;
  lightMode = 0;
  groundShadow(b.x, y + 0.01, z + 0.15, b.w * 0.5, 0.35, 0.16);
  box3(x0, x0 + 0.13, y, b.y1 + 0.2, b.z0, b.z1, '#59616e', fog);
  box3(x1 - 0.13, x1, y, b.y1 + 0.2, b.z0, b.z1, '#59616e', fog);
  box3(x0 + 0.13, x1 - 0.13, b.y0, b.y1, b.z0, b.z1, '#f39c2f', fog);
  const xa = x0 + 0.13, wd = b.w - 0.26;
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = shade(i & 1 ? '#22252d' : '#ffd23f', 1, fog);
    rectZ(xa + (i * wd) / 8, xa + ((i + 1) * wd) / 8, b.y0, b.y0 + 0.24, z);
  }
  const cx = SX(b.x, z), cy = SY((b.y0 + b.y1) / 2 + 0.12, z), r = 0.62 * k;
  ctx.fillStyle = shade('#ffffff', 0.98, fog);
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.fill();
  ctx.fillStyle = shade('#2a5db0', 1, fog);
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.2, cy - r * 0.6); ctx.lineTo(cx + r * 0.2, cy - r * 0.6); ctx.lineTo(cx + r * 0.2, cy + r * 0.05);
  ctx.lineTo(cx + r * 0.52, cy + r * 0.05); ctx.lineTo(cx, cy + r * 0.66); ctx.lineTo(cx - r * 0.52, cy + r * 0.05);
  ctx.lineTo(cx - r * 0.2, cy + r * 0.05);
  ctx.fill();
};

PROP_DRAW.chimney = (it) => {
  const b = it.o, fog = fogOf(b.z0), y = b.base;
  const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2;
  lightMode = 0;
  groundShadow(b.x, y + 0.01, (b.z0 + b.z1) / 2, 0.75, 0.75);
  box3(x0, x1, y, b.y1 - 0.25, b.z0, b.z1, '#b5563f', fog);
  ctx.fillStyle = shade('#8e4030', 1, fog);
  for (let yy = y + 0.5; yy < b.y1 - 0.4; yy += 0.5) rectZ(x0, x1, yy, yy + 0.05, b.z0);
  box3(x0 - 0.1, x1 + 0.1, b.y1 - 0.25, b.y1, b.z0 - 0.1, b.z1 + 0.1, '#7c3c2e', fog);
};

PROP_DRAW.vent = (it) => {
  const b = it.o, fog = fogOf(b.z0), y = b.base;
  const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2;
  lightMode = 0;
  groundShadow(b.x, y + 0.01, (b.z0 + b.z1) / 2, b.w * 0.55, 0.75);
  box3(x0, x1, y, b.y1, b.z0, b.z1, '#aab3bd', fog);
  ctx.fillStyle = shade('#6f7883', 1, fog);
  for (let i = 0; i < 4; i++) rectZ(x0 + 0.15, x1 - 0.15, y + 0.14 + i * 0.16, y + 0.21 + i * 0.16, b.z0);
  if (cam.y > b.y1) fillY(b.y1 + 0.002, b.x - 0.4, b.x + 0.4, b.z0 + 0.2, b.z1 - 0.2);
};

PROP_DRAW.skylight = (it) => {
  const b = it.o, fog = fogOf(b.z0), y = b.base;
  const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2;
  lightMode = 0;
  box3(x0, x1, y, b.y1, b.z0, b.z1, '#e2e6eb', fog);
  if (cam.y > b.y1) {
    ctx.fillStyle = Light.night > 0.4 ? '#ffe6a6' : shade('#8fd3f0', 1, fog);
    fillY(b.y1 + 0.002, x0 + 0.15, x1 - 0.15, b.z0 + 0.15, b.z1 - 0.15);
    ctx.fillStyle = shade('#e2e6eb', 1, fog);
    fillY(b.y1 + 0.003, b.x - 0.04, b.x + 0.04, b.z0, b.z1);
  }
};

/** A wooden water tank on legs. */
PROP_DRAW.tank = (it) => {
  const b = it.o, fog = fogOf(b.z0), y = b.base, z = b.z0;
  const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2;
  lightMode = 0;
  groundShadow(b.x, y + 0.01, (b.z0 + b.z1) / 2, 1.2, 1.1);
  ctx.fillStyle = shade('#4a4f5a', 1, fog);
  rectZ(x0 + 0.1, x0 + 0.24, y, y + 1.1, z + 0.2); rectZ(x1 - 0.24, x1 - 0.1, y, y + 1.1, z + 0.2);
  box3(x0, x1, y + 1.0, y + 2.6, b.z0, b.z1, '#a8744a', fog);
  ctx.fillStyle = shade('#6b4a2e', 1, fog);
  rectZ(x0, x1, y + 1.3, y + 1.4, z); rectZ(x0, x1, y + 2.2, y + 2.3, z);
  ctx.fillStyle = shade('#5e6672', 1, fog);
  ctx.beginPath();
  ctx.moveTo(SX(x0 - 0.12, z), SY(y + 2.6, z)); ctx.lineTo(SX(b.x, z), SY(y + 3.25, z)); ctx.lineTo(SX(x1 + 0.12, z), SY(y + 2.6, z));
  ctx.fill();
};

/** A washing line: the long sheet in the middle hangs low enough to need a roll. */
const LAUNDRY = ['#ffffff', '#7fc4f0', '#ff9db5', '#ffe07a', '#b7e3a0'];
PROP_DRAW.line = (it) => {
  const b = it.o, fog = fogOf(b.z0), y = b.base, z = b.z0 + 0.1, k = SK(z);
  const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2;
  lightMode = 0;
  ctx.fillStyle = shade('#6b7480', 1, fog);
  if (b.poleL) rectZ(x0 - 0.05, x0 + 0.07, y, b.y1 + 0.25, z);
  if (b.poleR) rectZ(x1 - 0.07, x1 + 0.05, y, b.y1 + 0.25, z);
  ctx.fillStyle = shade('#3b3f48', 1, fog);
  rectZ(x0, x1, b.y1 + 0.02, b.y1 + 0.07, z);
  const sway = Math.sin(Fx.time * 2.2 + b.seed) * 0.07, drop = b.y1 - b.y0;
  let x = x0 + 0.12;
  for (let i = 0; i < 3; i++) {
    const w = 0.52 + hash(b.seed, i) * 0.14;
    const len = i === 1 ? drop : drop * (0.5 + hash(b.seed, i + 5) * 0.3);
    const Xa = SX(x, z), Xb = SX(x + w, z), Yt = SY(b.y1, z), Yb = SY(b.y1 - len, z), s = sway * k * len * 0.5;
    ctx.fillStyle = shade(LAUNDRY[(b.seed + i) % LAUNDRY.length], 1, fog);
    ctx.beginPath(); ctx.moveTo(Xa, Yt); ctx.lineTo(Xb, Yt); ctx.lineTo(Xb + s, Yb); ctx.lineTo(Xa + s, Yb); ctx.fill();
    x += w + 0.14;
  }
};

const SOFAS = ['#c75b5b', '#5b8fc7', '#6aa56a', '#c79a5b'];
PROP_DRAW.sofa = (it) => {
  const b = it.o, y = b.base, col = SOFAS[b.seed % SOFAS.length];
  const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2;
  lightMode = 2;
  groundShadow(b.x, y + 0.03, (b.z0 + b.z1) / 2, b.w * 0.55, 0.8, 0.18);
  box3(x0, x1, y + 0.5, y + 1.0, b.z1 - 0.3, b.z1, col);
  box3(x0, x1, y, y + 0.5, b.z0, b.z1 - 0.3, col, 0, 1.15, 0.8, 0.92);
  box3(x0, x0 + 0.26, y, y + 0.74, b.z0, b.z1 - 0.3, col, 0, 1.05, 0.75, 0.86);
  box3(x1 - 0.26, x1, y, y + 0.74, b.z0, b.z1 - 0.3, col, 0, 1.05, 0.75, 0.86);
  ctx.fillStyle = shade(col, 0.7);
  rectZ(b.x - 0.02, b.x + 0.02, y + 0.1, y + 0.5, b.z0);
  lightMode = 0;
};

PROP_DRAW.table = (it) => {
  const b = it.o, y = b.base, zc = (b.z0 + b.z1) / 2, leg = '#7a5234';
  const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2;
  lightMode = 2;
  groundShadow(b.x, y + 0.03, zc, b.w * 0.5, 0.75, 0.14);
  box3(x0 + 0.08, x0 + 0.2, y, y + 0.86, b.z1 - 0.2, b.z1 - 0.08, leg);
  box3(x1 - 0.2, x1 - 0.08, y, y + 0.86, b.z1 - 0.2, b.z1 - 0.08, leg);
  box3(x0 + 0.08, x0 + 0.2, y, y + 0.86, b.z0 + 0.08, b.z0 + 0.2, leg);
  box3(x1 - 0.2, x1 - 0.08, y, y + 0.86, b.z0 + 0.08, b.z0 + 0.2, leg);
  box3(x0, x1, y + 0.86, y + 1.0, b.z0, b.z1, '#b98450');
  ctx.fillStyle = shade('#e9eef2'); rectZ(b.x - 0.24, b.x + 0.24, y + 1.0, y + 1.14, zc);
  ctx.fillStyle = shade('#ef6f5e'); disc(b.x - 0.09, y + 1.21, zc, 0.09);
  ctx.fillStyle = shade('#f2c12e'); disc(b.x + 0.08, y + 1.2, zc, 0.09);
  lightMode = 0;
};

const BOOKS = ['#d9463e', '#2f6fc4', '#e2a12a', '#2f8f6a', '#8e5bb5', '#f4f1ea', '#ef8f5e'];
PROP_DRAW.shelf = (it) => {
  const b = it.o, y = b.base, z = b.z0, k = SK(z);
  const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2;
  lightMode = 2;
  groundShadow(b.x, y + 0.03, (b.z0 + b.z1) / 2, b.w * 0.55, 0.6, 0.18);
  box3(x0, x1, y, b.y1, b.z0, b.z1, '#8a5a3c');
  if (z > cam.z + NEAR) {
    const rows = 4, rh = (b.y1 - y - 0.3) / rows;
    for (let r = 0; r < rows; r++) {
      const ya = y + 0.2 + r * rh;
      ctx.fillStyle = shade('#4d3020'); rectZ(x0 + 0.12, x1 - 0.12, ya, ya + rh - 0.12, z);
      if (k < 12) continue;
      let x = x0 + 0.16, i = 0;
      while (x < x1 - 0.32) {
        const w = 0.1 + hash(b.seed, r * 20 + i) * 0.1, hh = (rh - 0.2) * (0.7 + hash(b.seed, r * 20 + i + 7) * 0.3);
        ctx.fillStyle = shade(BOOKS[(b.seed + r * 3 + i) % BOOKS.length]);
        rectZ(x, x + w, ya, ya + hh, z);
        x += w + 0.02; i++;
      }
    }
  }
  lightMode = 0;
};

PROP_DRAW.plant = (it) => {
  const b = it.o, y = b.base, z = (b.z0 + b.z1) / 2;
  lightMode = b.indoor ? 2 : 0;
  groundShadow(b.x, y + 0.03, z, 0.5, 0.45, 0.16);
  const k = SK(z), X = SX(b.x, z), Yb = SY(y, z), Yt = SY(y + 0.5, z);
  ctx.fillStyle = shade('#c96f48');
  ctx.beginPath(); ctx.moveTo(X - 0.24 * k, Yb); ctx.lineTo(X - 0.32 * k, Yt); ctx.lineTo(X + 0.32 * k, Yt); ctx.lineTo(X + 0.24 * k, Yb); ctx.fill();
  ctx.fillStyle = shade('#a85a3a');
  ctx.fillRect(X - 0.34 * k, Yt - 0.07 * k, 0.68 * k, 0.09 * k);
  for (let i = 0; i < 6; i++) {
    const a = -Math.PI / 2 + (i - 2.5) * 0.42;
    ctx.fillStyle = shade(i & 1 ? '#2f8040' : '#45a653');
    ctx.beginPath();
    ctx.ellipse(X + Math.cos(a) * 0.36 * k, Yt + Math.sin(a) * 0.45 * k - 0.05 * k, 0.34 * k, 0.12 * k, a, 0, TAU);
    ctx.fill();
  }
  lightMode = 0;
};

/** A wall between two rooms. The lanes it leaves open are the doorway. */
const PICTURES = ['#7fc4f0', '#f2c12e', '#b7e3a0', '#ff9db5'];
PROP_DRAW.pwall = (it) => {
  const b = it.o, col = b.col || '#e7c9a0';
  const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2;
  lightMode = 2;
  ctx.fillStyle = shade(col, 0.7);
  if (cam.x > x1) fillX(x1, 0, CEILING, b.z0, b.z1);
  else if (cam.x < x0) fillX(x0, 0, CEILING, b.z0, b.z1);
  if (b.z0 > cam.z + NEAR) {
    ctx.fillStyle = shade(col, 0.95); rectZ(x0, x1, 0, CEILING, b.z0);
    ctx.fillStyle = shade('#f6f1e7', 0.95); rectZ(x0, x1, 0, 0.3, b.z0);
    const cx = clamp(b.x, -2.5, 2.5);
    ctx.fillStyle = shade('#7a5234'); rectZ(cx - 0.62, cx + 0.62, 2.1, 3.4, b.z0);
    ctx.fillStyle = shade(PICTURES[b.seed % PICTURES.length]); rectZ(cx - 0.5, cx + 0.5, 2.22, 3.28, b.z0);
    ctx.fillStyle = shade('#f6f1e7'); disc(cx + 0.12, 2.9, b.z0, 0.16);
  }
  lightMode = 0;
};

/* ------------------------------------------------------------------ roofs */
function drawRoofTop(it) {
  const b = it.o;
  if (cam.y <= b.y1) return;
  const fog = fogOf(b.z0), y = b.y1, X = b.w / 2;
  lightMode = 0;
  ctx.fillStyle = shade(b.top, 1, fog); fillY(y, -X, X, b.z0, b.z1);
  ctx.fillStyle = shade(b.top, 1.09, fog);                     // three worn paths mark the lanes
  for (const l of LANES) fillY(y + 0.002, laneX(l) - 1.0, laneX(l) + 1.0, b.z0 + 0.5, b.z1 - 0.5);
  ctx.fillStyle = shade(b.wall, 1.1, fog);                     // parapet
  fillY(y + 0.003, -X, -X + 0.45, b.z0, b.z1);
  fillY(y + 0.003, X - 0.45, X, b.z0, b.z1);
  fillY(y + 0.003, -X, X, b.z0, b.z0 + 0.3);
  fillY(y + 0.003, -X, X, b.z1 - 0.3, b.z1);
}

function drawRoofFront(it) {
  const b = it.o, z = b.z0, fog = fogOf(z), X = b.w / 2, h = b.y1, k = SK(z);
  lightMode = 0;
  ctx.fillStyle = shade(b.wall, 0.9, fog); rectZ(-X, X, 0, h, z);
  ctx.fillStyle = shade(b.wall, 0.72, fog); rectZ(-X, X, 0, 0.5, z);
  ctx.fillStyle = shade('#fbf6ec', 0.92, fog); rectZ(-X, X, h - 0.3, h, z);
  const lit = Light.night > 0.35;
  let row = 0;
  for (let y = h - 2.1; y > 0.9; y -= 2.2, row++) {
    for (let c = 0; c < 5; c++) {
      const x = -4.8 + c * 2.4;
      ctx.fillStyle = lit && hash(b.seed, row * 8 + c) < 0.5 ? '#ffd98a' : shade('#4a6885', 1, fog);
      rectZ(x - 0.6, x + 0.6, y, y + 1.3, z);
    }
  }
  if (!b.first) return;
  for (const l of LANES) {
    const x = laneX(l);
    if (b.ramps.includes(l)) {
      // an arrow board above each ramp
      ctx.fillStyle = shade('#3a3f4a', 1, fog); rectZ(x - 0.06, x + 0.06, h, h + 0.4, z);
      ctx.fillStyle = shade('#ffd23f', 1, fog); rectZ(x - 0.8, x + 0.8, h + 0.3, h + 1.7, z);
      const cx = SX(x, z), cy = SY(h + 1.0, z), r = 0.52 * k;
      ctx.fillStyle = shade('#22252d', 1, fog);
      ctx.beginPath();
      ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r * 0.85, cy); ctx.lineTo(cx + r * 0.32, cy); ctx.lineTo(cx + r * 0.32, cy + r);
      ctx.lineTo(cx - r * 0.32, cy + r); ctx.lineTo(cx - r * 0.32, cy); ctx.lineTo(cx - r * 0.85, cy);
      ctx.fill();
    } else {
      // no way through here
      ctx.fillStyle = shade('#f4f1ea', 1, fog); rectZ(x - 0.95, x + 0.95, 0.75, 1.95, z);
      ctx.fillStyle = shade('#e23b3b', 1, fog);
      for (let i = 0; i < 4; i++) rectZ(x - 0.95 + i * 0.52, x - 0.95 + i * 0.52 + 0.26, 0.75, 1.95, z);
    }
  }
}

function drawRamp(it) {
  const b = it.o, fog = fogOf(b.z0), h = b.y1, z0 = b.z0, z1 = b.z1, len = z1 - z0;
  const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2;
  const at = (z) => (h * (z - z0)) / len;
  lightMode = 0;
  ctx.fillStyle = 'rgba(8,10,30,0.22)';
  fillY(0.012, x0 - 0.1, x1 + 0.1, z0, z1);
  const sx = cam.x > x1 ? x1 : cam.x < x0 ? x0 : null;
  if (sx !== null) {
    ctx.fillStyle = shade('#8a6a45', 0.85, fog);
    poly3([sx, 0, z0, sx, h, z1, sx, 0, z1]); ctx.fill();
    ctx.fillStyle = shade('#6d5236', 0.85, fog);
    for (const t of [0.35, 0.6, 0.85]) { const z = lerp(z0, z1, t); fillX(sx, 0, at(z), z, z + 0.2); }
  }
  ctx.fillStyle = shade('#cfa064', 1, fog);
  poly3([x0, 0, z0, x1, 0, z0, x1, h, z1, x0, h, z1]); ctx.fill();
  ctx.strokeStyle = shade('#a57a45', 1, fog);
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 1; i < 11; i++) {
    const z = lerp(z0, z1, i / 11);
    if (z < cam.z + NEAR) continue;
    ctx.moveTo(SX(x0, z), SY(at(z), z)); ctx.lineTo(SX(x1, z), SY(at(z), z));
  }
  ctx.stroke();
  ctx.fillStyle = shade('#e6c08a', 1, fog);
  poly3([x0, 0, z0, x0 + 0.13, 0, z0, x0 + 0.13, h, z1, x0, h, z1]); ctx.fill();
  poly3([x1 - 0.13, 0, z0, x1, 0, z0, x1, h, z1, x1 - 0.13, h, z1]); ctx.fill();
  ctx.fillStyle = shade('#ffd23f', 1, fog);                      // chevrons pointing up the ramp
  const x = b.x;
  for (const t of [0.16, 0.44, 0.72]) {
    const za = lerp(z0, z1, t);
    if (za < cam.z + NEAR) continue;
    poly3([
      x - 0.62, at(za) + 0.01, za, x, at(za + 0.8) + 0.01, za + 0.8, x + 0.62, at(za) + 0.01, za,
      x + 0.62, at(za + 0.55) + 0.01, za + 0.55, x, at(za + 1.35) + 0.01, za + 1.35, x - 0.62, at(za + 0.55) + 0.01, za + 0.55,
    ]);
    ctx.fill();
  }
}

/* ------------------------------------------------------------------ houses */
function drawHouseInside(it) {
  const h = it.o, X = HOUSE_HALF, zN = cam.z + NEAR;
  const trim = '#f6f1e7';
  lightMode = 2;
  // the back wall and its way out
  if (h.z1 > zN) {
    const z = h.z1, k = SK(z), last = h.rooms[h.rooms.length - 1];
    ctx.fillStyle = shade(last.wallCol, 0.9);
    ctx.beginPath();
    ctx.rect(SX(-X, z), SY(CEILING, z), 2 * X * k, CEILING * k);
    for (const l of h.back) ctx.rect(SX(laneX(l) - 1.0, z), SY(3.7, z), 2 * k, 3.7 * k);
    ctx.fill('evenodd');
    ctx.fillStyle = shade(trim, 0.97);
    for (const l of h.back) {
      const x = laneX(l);
      rectZ(x - 1.13, x - 1.0, 0, 3.83, z); rectZ(x + 1.0, x + 1.13, 0, 3.83, z); rectZ(x - 1.13, x + 1.13, 3.7, 3.83, z);
    }
  }
  for (let i = h.rooms.length - 1; i >= 0; i--) {
    const r = h.rooms[i];
    if (r.z1 < zN) continue;
    ctx.fillStyle = shade(r.wallCol, 0.8);
    fillX(-X, 0, CEILING, r.z0, r.z1); fillX(X, 0, CEILING, r.z0, r.z1);
    ctx.fillStyle = shade(trim, 0.88);
    fillX(-X, 0, 0.32, r.z0, r.z1); fillX(X, 0, 0.32, r.z0, r.z1);
    for (const d of r.decor) {
      const xw = d.side * X, za = d.z, zb = d.z + d.w;
      if (zb < zN) continue;
      if (d.type === 'window') {
        ctx.fillStyle = shade(trim, 0.95); fillX(xw, 1.5, 4.2, za - 0.12, zb + 0.12);
        ctx.fillStyle = Light.bot; fillX(xw, 1.62, 4.08, za, zb);
        ctx.fillStyle = shade(trim, 0.95); fillX(xw, 2.8, 2.9, za, zb);
      } else {
        ctx.fillStyle = shade('#6b4a2e'); fillX(xw, 2.2, 3.9, za, zb);
        ctx.fillStyle = shade(d.col, 0.9); fillX(xw, 2.35, 3.75, za + 0.14, zb - 0.14);
        ctx.fillStyle = shade('#f6e7b8'); fillX(xw, 2.6, 3.1, za + 0.4, zb - 0.5);
      }
    }
    if (cam.y < CEILING) {
      ctx.fillStyle = shade('#f3eee4', 0.93); fillY(CEILING, -X, X, r.z0, r.z1);
      ctx.fillStyle = shade('#b99a72', 0.9);
      for (let z = r.z0 + 2; z < r.z1; z += 4) fillY(CEILING, -X, X, z, z + 0.3);
    }
    // lamps hang clear of the lanes, so the camera never flies through one
    for (let n = 0; n < r.lamps.length; n++) {
      const lz = r.lamps[n], lx = n & 1 ? 3.1 : -3.1;
      if (lz < zN + 0.6) continue;
      const k = SK(lz), x = SX(lx, lz);
      ctx.fillStyle = shade('#3b3f48'); rectZ(lx - 0.025, lx + 0.025, 5.5, CEILING, lz);
      ctx.fillStyle = '#ffe9a8';
      ctx.beginPath();
      ctx.moveTo(x - 0.2 * k, SY(5.5, lz)); ctx.lineTo(x + 0.2 * k, SY(5.5, lz));
      ctx.lineTo(x + 0.46 * k, SY(5.05, lz)); ctx.lineTo(x - 0.46 * k, SY(5.05, lz));
      ctx.fill();
      if (h.fade < 0.5) addGlow(x, SY(5.05, lz), 2.4 * k, '255,230,160', 0.26);
    }
  }
  lightMode = 0;
}

/** The street face of a house: a gable end with open doors where the cat can get in. */
function drawHouseFront(it) {
  const h = it.o, z = h.z0, k = SK(z), W = WALK_OUT + 0.3, wallTop = 6.7, apex = 9.6;
  const X = (x) => SX(x, z), Y = (y) => SY(y, z);
  const lit = Light.night > 0.35, glass = lit ? '#ffd98a' : shade('#4a6885'), trim = shade('#fbf6ec');
  lightMode = 0;
  const gable = () => {
    ctx.beginPath();
    ctx.moveTo(X(-W), Y(0)); ctx.lineTo(X(-W), Y(wallTop)); ctx.lineTo(X(0), Y(apex)); ctx.lineTo(X(W), Y(wallTop)); ctx.lineTo(X(W), Y(0));
    ctx.closePath();
  };
  if (cam.y > wallTop) {                                           // seen from above: the tiled roof itself
    ctx.fillStyle = shade(h.roof, 0.9);
    poly3([-W - 0.6, wallTop - 0.3, z, 0, apex + 0.45, z, 0, apex + 0.45, h.z1, -W - 0.6, wallTop - 0.3, h.z1]); ctx.fill();
    ctx.fillStyle = shade(h.roof, 1.05);
    poly3([W + 0.6, wallTop - 0.3, z, 0, apex + 0.45, z, 0, apex + 0.45, h.z1, W + 0.6, wallTop - 0.3, h.z1]); ctx.fill();
  }
  ctx.fillStyle = shade(h.roof);
  ctx.beginPath();
  ctx.moveTo(X(-W - 0.6), Y(wallTop - 0.3)); ctx.lineTo(X(0), Y(apex + 0.45)); ctx.lineTo(X(W + 0.6), Y(wallTop - 0.3));
  ctx.fill();
  if (h.fade < 1) {
    // Once she is through the door the middle of the wall melts away, like the front of a doll's house,
    // and what is left frames the rooms inside.
    ctx.fillStyle = shade(h.wall, 0.94);
    gable();
    ctx.rect(X(-HOUSE_HALF), Y(CEILING), 2 * HOUSE_HALF * k, CEILING * k);
    ctx.fill('evenodd');
    if (h.fade <= 0.01) return;
  }
  ctx.globalAlpha = h.fade;
  ctx.fillStyle = shade(h.wall);
  gable();
  for (const l of h.front) ctx.rect(X(laneX(l) - 1.0), Y(3.7), 2 * k, 3.7 * k);
  ctx.fill('evenodd');

  for (const l of LANES) {
    const x = laneX(l);
    if (h.front.includes(l)) {
      ctx.fillStyle = trim;
      rectZ(x - 1.14, x - 1.0, 0, 3.84, z); rectZ(x + 1.0, x + 1.14, 0, 3.84, z); rectZ(x - 1.14, x + 1.14, 3.7, 3.84, z);
      ctx.fillStyle = shade(h.door);                               // a little canopy over the door
      ctx.beginPath();
      ctx.moveTo(X(x - 1.25), Y(4.45)); ctx.lineTo(X(x + 1.25), Y(4.45)); ctx.lineTo(X(x + 1.5), Y(3.95)); ctx.lineTo(X(x - 1.5), Y(3.95));
      ctx.fill();
      ctx.fillStyle = shade(h.door, 0.8); rectZ(x - 1.5, x + 1.5, 3.84, 3.95, z);
    } else {
      ctx.fillStyle = shade(h.wall, 0.84); rectZ(x - 1.2, x + 1.2, 0, 0.45, z);
      ctx.fillStyle = trim; rectZ(x - 0.8, x + 0.8, 1.3, 3.3, z);
      ctx.fillStyle = glass; rectZ(x - 0.68, x + 0.68, 1.42, 3.18, z);
      ctx.fillStyle = trim; rectZ(x - 0.04, x + 0.04, 1.42, 3.18, z);
      ctx.fillStyle = shade(h.door, 0.9); rectZ(x - 1.25, x - 0.82, 1.3, 3.3, z); rectZ(x + 0.82, x + 1.25, 1.3, 3.3, z);
      ctx.fillStyle = shade('#8a5a3c'); rectZ(x - 0.85, x + 0.85, 1.05, 1.3, z);
      for (let i = 0; i < 5; i++) { ctx.fillStyle = shade(i & 1 ? '#ff8fb0' : '#ef4f5e'); disc(x - 0.64 + i * 0.32, 1.4, z, 0.13); }
    }
  }
  ctx.fillStyle = shade(h.wall, 0.84);
  rectZ(-W, -3.6, 0, 0.45, z); rectZ(3.6, W, 0, 0.45, z);
  for (const x of [-4.8, -2.4, 0, 2.4, 4.8]) {
    ctx.fillStyle = trim; rectZ(x - 0.62, x + 0.62, 4.75, 6.15, z);
    ctx.fillStyle = glass; rectZ(x - 0.5, x + 0.5, 4.87, 6.03, z);
  }
  ctx.fillStyle = trim; disc(0, 7.9, z, 0.62);
  ctx.fillStyle = glass; disc(0, 7.9, z, 0.48);
  ctx.globalAlpha = 1;
}

/* ------------------------------------------------------------------ up in the clouds */
const RAINBOW = ['#e9453c', '#f6902c', '#ffd23f', '#58b85c', '#3f8fe0', '#8a5bc8'];

/** The rainbow over the street where a flight begins: wings wait under it in every lane. */
function drawGate(it) {
  const f = it.o, z = f.z0, k = SK(z), fog = fogOf(z), cx = SX(0, z), cy = SY(0.16, z);
  const band = 0.3;
  lightMode = 0;
  ctx.lineCap = 'butt';
  ctx.lineWidth = band * k + 0.7;
  for (let i = 0; i < RAINBOW.length; i++) {
    ctx.strokeStyle = shade(RAINBOW[i], 1.05, fog);
    ctx.beginPath(); ctx.arc(cx, cy, (5.75 - i * band) * k, Math.PI, TAU); ctx.stroke();
  }
  if (Light.night > 0.35) addGlow(cx, cy - 4 * k, 7 * k, '255,240,200', 0.2 * Light.night);
  ctx.fillStyle = shade('#ffffff', 1, fog);                  // each foot stands in a little cloud
  for (const s of [-1, 1]) { disc(s * 4.3, 0.55, z, 0.62); disc(s * 5.0, 0.85, z, 0.85); disc(s * 5.8, 0.55, z, 0.66); }
  if (f.used || fog) return;
  for (const l of LANES) drawTreat(SX(laneX(l), z), SY(1.0 + Math.sin(Fx.time * 3 + l) * 0.08, z), k, 'wings', Fx.time + l);
}

/** A puffy cloud outline around (x, y): a row of lobes, the middle ones biggest. */
function cloudPath(x, y, s, seed) {
  ctx.beginPath();
  for (let i = 0; i < 5; i++) {
    const u = i / 4 - 0.5;
    const r = s * (0.3 + 0.22 * hash(seed, i)) * (1 - Math.abs(u) * 0.5);
    const cx = x + u * s * 2, cy = y - r * 0.5;
    ctx.moveTo(cx + r, cy); ctx.arc(cx, cy, r, 0, TAU);
  }
}

function drawCloud(it) {
  const c = it.o, k = SK(c.z), x = SX(c.x, c.z), y = SY(c.y, c.z), s = c.s * k;
  const edge = mix3(Light.cloudLit, Light.haze, 0.5);
  const far = clamp((c.z - cam.z - 40) / 130, 0, 1) * 0.75;
  ctx.fillStyle = cssOf(mix3(Light.cloudDim, edge, far));
  cloudPath(x, y, s, c.seed); ctx.fill();
  ctx.fillStyle = cssOf(mix3(Light.cloudLit, edge, far));
  cloudPath(x - s * 0.04, y - s * 0.13, s * 0.9, c.seed); ctx.fill();
}

/** The sea of clouds under a flight: row upon row of cloud tops, each bright along its crest. */
function drawCloudSea() {
  const w = view.w, h = view.h, lit = Light.cloudLit, dim = Light.cloudDim;
  const edge = mix3(lit, Light.haze, 0.5);                    // where the sea meets the sky
  ctx.fillStyle = cssOf(edge);
  ctx.fillRect(0, HOR - 1, w, h - HOR + 2);
  const H = cam.y - DECK_Y, ROW = 7;
  if (H < 0.5) return;
  for (let z = Math.floor((cam.z + 160) / ROW) * ROW; z > cam.z + 10; z -= ROW) {
    const dz = z - cam.z, k = FOC / dz, n = Math.round(z / ROW);
    const r = 4 + dz * 0.022, y = HOR + H * k;                // bigger clumps far off, so there is less to draw
    if (y - r * k * 1.3 > h) break;                           // every nearer row is under the screen
    const far = clamp((dz - 25) / 125, 0, 1);
    const band = H * FOC * ROW / (dz * Math.max(3, dz - ROW)); // how much of this row shows above the next
    const top = y - r * k, crest = cssOf(mix3(lit, edge, far)), hollow = cssOf(mix3(dim, edge, far * 0.9));
    // Each row shows only a band along its crest, bright fading into shadow; the next row, nearer the
    // camera, hides the rest. Painting just that band keeps the gradient (the costly part) small.
    ctx.fillStyle = hollow;
    ctx.fillRect(0, top + band * 0.9, w, y + band - top);
    const gr = ctx.createLinearGradient(0, top, 0, top + band * 1.25 + 2);
    gr.addColorStop(0, crest); gr.addColorStop(1, hollow);
    ctx.fillStyle = gr;
    const step = r * 1.25, reach = view.cx / k + r * 2;
    const i0 = Math.floor((cam.x - reach) / step), i1 = Math.ceil((cam.x + reach) / step);
    ctx.save();
    ctx.beginPath(); ctx.rect(0, top - r * k * 0.3, w, band * 1.3 + r * k * 0.3 + 2); ctx.clip();
    ctx.beginPath();
    for (let i = i0; i <= i1; i++) {
      const rr = r * (0.78 + 0.44 * hash(n, i)) * k, px = (i + (n & 1) * 0.5 + (hash(n + 7, i) - 0.5) * 0.4) * step;
      const sx = CX + (px - cam.x) * k;
      ctx.moveTo(sx - rr, y); ctx.arc(sx, y, rr, Math.PI, TAU);
    }
    ctx.fill();
    ctx.restore();
  }
}

/** On the way up or down she flies through cloud: the view whites out, with thicker banks sweeping past. */
const MIST = Array.from({ length: 7 }, (_, i) => ({ x: hash(51, i), y: hash(52, i), r: 0.28 + hash(53, i) * 0.3 }));
function drawMist(a) {
  const w = view.w, h = view.h, c = Light.cloudLit, rgb = `${c[0] | 0},${c[1] | 0},${c[2] | 0}`;
  ctx.fillStyle = `rgba(${rgb},${(a * a).toFixed(3)})`;
  ctx.fillRect(0, 0, w, h);
  if (a > 0.98) return;
  const size = Math.max(w, h);
  for (const m of MIST) {
    const x = m.x * w, y = (((m.y + cam.y * 0.05) % 1.4) - 0.2) * h, r = m.r * size;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${rgb},${(a * 0.85).toFixed(3)})`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

/* ------------------------------------------------------------------ small things */
function drawPickup(it) {
  const p = it.o, k = SK(p.z);
  // fish on the street bob gently; flying fish ripple along their ribbon
  const y = p.y + (p.sky ? Math.sin(Fx.time * 4 - p.z * 0.45) * 0.1 : Math.sin(Fx.time * 3 + p.seed) * 0.08);
  const sx = SX(p.x, p.z), sy = SY(y, p.z);
  if (p.kind !== 'fish') drawTreat(sx, sy, k, p.kind, Fx.time + p.seed);
  else if (k < 9) { ctx.fillStyle = '#ffb52e'; ctx.fillRect(sx - 0.2 * k, sy - 0.12 * k, 0.4 * k, 0.24 * k); }
  else drawFish(sx, sy, k, Fx.time + p.seed, p.sky);
}

function drawDecor(it) {
  const d = it.o, z = d.z, k = SK(z), fog = fogOf(z);
  lightMode = 0;
  if (d.type === 'dish') {
    ctx.fillStyle = shade('#59616e', 1, fog); rectZ(d.x - 0.04, d.x + 0.04, d.y, d.y + 0.9, z);
    ctx.fillStyle = shade('#e3e7ec', 1, fog); disc(d.x, d.y + 1.1, z, 0.48);
    ctx.fillStyle = shade('#aab3bd', 1, fog); disc(d.x + 0.08, d.y + 1.12, z, 0.3);
    return;
  }
  // a pigeon: sits and bobs until the cat comes close, then flaps away
  const dir = d.x > 0 ? 1 : -1;
  const x = d.x + d.fly * dir * 3.2, y = d.y + 0.16 + d.fly * d.fly * 3 + d.fly * 2.2;
  const X = SX(x, z), Y = SY(y, z);
  const bob = d.fly ? 0 : Math.max(0, Math.sin(Fx.time * 2 + d.seed)) * 0.03 * k;
  ctx.fillStyle = shade('#8d95a3', 1, fog);
  ctx.beginPath(); ctx.ellipse(X, Y, 0.2 * k, 0.14 * k, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = shade('#6f7786', 1, fog);
  ctx.beginPath(); ctx.arc(X - dir * 0.14 * k, Y - 0.14 * k + bob, 0.085 * k, 0, TAU); ctx.fill();
  if (d.fly) {
    const flap = Math.sin(Fx.time * 26 + d.seed) * 0.22 * k;
    ctx.fillStyle = shade('#aab1bd', 1, fog);
    ctx.beginPath(); ctx.moveTo(X - 0.05 * k, Y); ctx.lineTo(X - 0.36 * k, Y - flap); ctx.lineTo(X - 0.1 * k, Y + 0.07 * k); ctx.fill();
    ctx.beginPath(); ctx.moveTo(X + 0.05 * k, Y); ctx.lineTo(X + 0.36 * k, Y - flap); ctx.lineTo(X + 0.1 * k, Y + 0.07 * k); ctx.fill();
  }
}

/* ------------------------------------------------------------------ over the whole screen */
const STREAKS = Array.from({ length: 12 }, (_, i) => ({ a: hash(41, i) * TAU, o: hash(42, i), l: 0.5 + hash(43, i) * 0.5 }));

/** Speed streaks when the cat is flying along, and a red pulse while the dog is at her tail. */
function drawScreenFx(fast, danger, time) {
  if (fast > 0.02) {
    const reach = Math.hypot(view.w, view.h) * 0.6;
    ctx.strokeStyle = '#ffffff';
    ctx.lineCap = 'round';
    for (const s of STREAKS) {
      const t = (time * (1.4 + s.l) + s.o) % 1;
      const r0 = reach * (0.45 + t * 0.6), r1 = r0 + reach * 0.14 * s.l;
      const cx = Math.cos(s.a), sy = Math.sin(s.a) * 0.6 + 0.25;
      ctx.globalAlpha = fast * 0.22 * Math.sin(t * Math.PI);
      ctx.lineWidth = 1.5 + t * 2;
      ctx.beginPath();
      ctx.moveTo(CX + cx * r0, HOR + sy * r0); ctx.lineTo(CX + cx * r1, HOR + sy * r1);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  if (danger > 0.01) {
    const pulse = 0.55 + 0.45 * Math.sin(time * 9);
    const r = Math.hypot(view.w, view.h) / 2;
    const g = ctx.createRadialGradient(view.w / 2, view.h / 2, r * 0.55, view.w / 2, view.h / 2, r);
    g.addColorStop(0, 'rgba(210,30,40,0)');
    g.addColorStop(1, `rgba(210,30,40,${(0.34 * danger * pulse).toFixed(3)})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, view.w, view.h);
  }
}
