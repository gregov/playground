'use strict';
/* Perigee: drawing. The flight view turns with the craft's local vertical (the ground is always below); the map
 * is fixed to the stars. Parts are drawn from the sprite sheet when it is loaded, from shapes otherwise. */

const cv = document.getElementById('view');
const cx2 = cv.getContext('2d');
const art = {};               // sprites by name, filled by loadArt()
const cam = { scale: 6, mapScale: 0, mapFocus: 'vesper', mapPan: [0, 0], mapVessel: true };
let W = 0, H = 0, DPR = 1;

function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  W = cv.clientWidth; H = cv.clientHeight;
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
}

function loadArt(names) {
  return Promise.all(names.map((n) => new Promise((ok) => {
    const img = new Image();
    img.onload = () => { art[n] = img; ok(); };
    img.onerror = () => ok();
    img.src = 'art/' + n + '.webp';
  })));
}

// ---------- stars ----------
let starSeed = 12345;
const starRnd = () => ((starSeed = (starSeed * 16807) % 2147483647) / 2147483647);
const STARS = Array.from({ length: 300 }, () => [starRnd(), starRnd(), 0.4 + starRnd() * 1.2]);
function drawStars(alpha, rot) {
  if (alpha <= 0.02) return;
  const c = cx2;
  c.save();
  c.globalAlpha = alpha;
  c.fillStyle = '#fff';
  const D = Math.hypot(W, H);
  for (const [a, b, s] of STARS) {
    const ang = a * Math.PI * 2 + (rot || 0) * 0.15, rr = Math.sqrt(b) * D * 0.75;
    c.fillRect(W / 2 + Math.cos(ang) * rr, H / 2 + Math.sin(ang) * rr, s, s);
  }
  c.restore();
}

// ---------- parts ----------

function drawPart(c, p, s, opts) {
  const d = partDef(p.id);
  const w = partW(p) * s, h = partH(p) * s;
  c.save();
  c.translate(p.x * s, -p.y * s);
  c.rotate(-p.rot);
  if (p.flip) c.scale(-1, 1);
  const key = d.payload ? 'payload' : SPRITE_ALIAS[d.id] || d.id;
  const img = art['part-' + key];
  if (opts && opts.ghost) c.globalAlpha = 0.55;
  // unfolded panels, dishes, legs and drills have a second picture: as tall as the part, as wide as it is drawn,
  // reaching out from the part's base on the left
  const open = (p.deployed && !p.broken) && art['part-' + key + '-open'];
  if (open) {
    const k = OPEN_SCALE[key] || 1;
    const dh = h * k, dw = dh * open.width / open.height;
    c.drawImage(open, -w / 2, key === 'legs' || key === 'drill' ? -h / 2 : -dh / 2, dw, dh);
  } else if (img && !d.rock) c.drawImage(img, -w / 2, -h / 2, w, h);
  else shapePart(c, p, d, w, h, s);
  if (opts && opts.hilite) {
    c.strokeStyle = opts.hilite; c.lineWidth = 2;
    c.strokeRect(-w / 2 - 2, -h / 2 - 2, w + 4, h + 4);
  }
  c.restore();
}

// parts that share another's picture, and how much taller than the part an unfolded picture is drawn
const SPRITE_ALIAS = { tankM8: 'tankM4', shield2: 'shield', radchute: 'chute' };
const OPEN_SCALE = { array: 1.2, dish: 1.6, legs: 1.3, drill: 1.73 };

// shapes for parts without a picture: all drawn upright, w by h, centred
function shapePart(c, p, d, w, h, s) {
  const metal = '#c9cdd3', dark = '#4b5058', line = '#2a2d33';
  c.lineWidth = Math.max(1, s * 0.03);
  c.strokeStyle = line;
  const rect = (x, y, ww, hh, f) => { c.fillStyle = f; c.fillRect(x, y, ww, hh); c.strokeRect(x, y, ww, hh); };
  if (d.rock) { drawRock(c, p, w, h); return; }
  if (d.id === 'capsule' || d.id === 'capsule3') {
    c.beginPath(); c.moveTo(-w * 0.22, -h / 2); c.lineTo(w * 0.22, -h / 2); c.lineTo(w / 2, h / 2); c.lineTo(-w / 2, h / 2); c.closePath();
    c.fillStyle = '#e8e6df'; c.fill(); c.stroke();
    c.fillStyle = '#28435e'; c.beginPath(); c.arc(0, -h * 0.02, w * 0.11, 0, 7); c.fill();
    return;
  }
  if (d.cmd === 'probe' || d.dead) {
    rect(-w / 2, -h / 2, w, h, d.dead ? '#8a7d5a' : '#d8b25a');
    c.fillStyle = '#333'; c.fillRect(-w * 0.3, -h * 0.15, w * 0.6, h * 0.3);
    if (d.dead || d.payload) { c.fillStyle = '#2a4b7c'; c.fillRect(-w * 1.1, -h * 0.1, w * 0.55, h * 0.2); c.fillRect(w * 0.55, -h * 0.1, w * 0.55, h * 0.2); }
    return;
  }
  if (d.fairing) {
    // a dropped half: the left one, mirrored for the right (its nose, p.nose metres tall, curves to the seam on the right)
    const nh = (p.nose || partH(p)) * s;
    c.beginPath();
    if (p.half) { c.moveTo(-w / 2, h / 2); c.lineTo(-w / 2, -h / 2 + nh); c.quadraticCurveTo(-w / 2, -h / 2 + nh * 0.45, w / 2, -h / 2); c.lineTo(w / 2, h / 2); }
    else { c.moveTo(-w / 2, h / 2); c.quadraticCurveTo(-w / 2, -h * 0.05, 0, -h / 2); c.quadraticCurveTo(w / 2, -h * 0.05, w / 2, h / 2); }
    c.closePath(); c.fillStyle = '#eeeeea'; c.fill(); c.stroke();
    return;
  }
  if (d.nose) { c.beginPath(); c.moveTo(0, -h / 2); c.quadraticCurveTo(w / 2, -h * 0.1, w / 2, h / 2); c.lineTo(-w / 2, h / 2); c.quadraticCurveTo(-w / 2, -h * 0.1, 0, -h / 2); c.fillStyle = '#e9e9e9'; c.fill(); c.stroke(); return; }
  if (d.decoupler) {
    rect(-w / 2, -h / 2, w, h, '#2d2f33');
    c.fillStyle = '#e3b23c';
    for (let x = -w / 2; x < w / 2; x += h * 1.4) c.fillRect(x, -h / 2, h * 0.6, h);
    return;
  }
  if (d.engine && !d.engine.solid) {
    c.fillStyle = dark; c.fillRect(-w * 0.35, -h / 2, w * 0.7, h * 0.3); c.strokeRect(-w * 0.35, -h / 2, w * 0.7, h * 0.3);
    c.beginPath(); c.moveTo(-w * 0.18, -h * 0.2); c.lineTo(w * 0.18, -h * 0.2); c.lineTo(w * 0.45, h / 2); c.lineTo(-w * 0.45, h / 2); c.closePath();
    const g = c.createLinearGradient(-w / 2, 0, w / 2, 0); g.addColorStop(0, '#3a3a3a'); g.addColorStop(0.5, '#9a9a9a'); g.addColorStop(1, '#3a3a3a');
    c.fillStyle = g; c.fill(); c.stroke();
    return;
  }
  if (d.engine && d.engine.solid) {
    rect(-w / 2, -h / 2, w, h * 0.92, '#e7e3d8');
    c.fillStyle = '#c0392b'; c.fillRect(-w / 2, -h * 0.3, w, h * 0.06);
    c.beginPath(); c.moveTo(-w * 0.25, h * 0.42); c.lineTo(w * 0.25, h * 0.42); c.lineTo(w * 0.35, h / 2); c.lineTo(-w * 0.35, h / 2); c.fillStyle = dark; c.fill();
    c.beginPath(); c.moveTo(-w / 2, -h / 2); c.lineTo(0, -h / 2 - w * 0.5); c.lineTo(w / 2, -h / 2); c.fillStyle = '#e7e3d8'; c.fill(); c.stroke();
    return;
  }
  if (d.res && (d.res.fuel || d.res.ore || d.res.mono)) {
    const col = d.res.ore ? '#9a7b55' : d.res.mono ? '#e2e2e2' : '#f1efe8';
    const g = c.createLinearGradient(-w / 2, 0, w / 2, 0);
    g.addColorStop(0, shade(col, -40)); g.addColorStop(0.45, col); g.addColorStop(1, shade(col, -60));
    rect(-w / 2, -h / 2, w, h, g);
    c.fillStyle = d.res.mono ? '#d6c33b' : '#d2691e';
    c.fillRect(-w / 2, -h / 2, w, Math.min(h * 0.08, s * 0.12)); c.fillRect(-w / 2, h / 2 - Math.min(h * 0.08, s * 0.12), w, Math.min(h * 0.08, s * 0.12));
    if (d.res.fuel) { const f = (p.res.fuel || 0) / d.res.fuel; c.fillStyle = 'rgba(0,0,0,0.12)'; c.fillRect(-w / 2, -h / 2, w, h * (1 - f)); }
    return;
  }
  if (d.fins) { c.beginPath(); c.moveTo(-w / 2, -h / 2); c.lineTo(w / 2, h * 0.1); c.lineTo(w / 2, h / 2); c.lineTo(-w / 2, h / 2); c.closePath(); c.fillStyle = '#b33'; c.fill(); c.stroke(); return; }
  if (d.solar) {
    const open = d.fixed || p.deployed;
    if (!open) { rect(-w / 2, -h / 2, w, h, '#24324a'); return; }
    const ww = d.fixed ? w : w * 0.35, hh = h;
    rect(-w / 2, -hh / 2, d.fixed ? w : w * 0.3, hh, '#555');
    if (!d.fixed) {
      c.fillStyle = '#1d3a6e'; c.fillRect(-w / 2 + w * 0.3, -h * 1.6, s * 0.9, h * 3.2);
      c.strokeStyle = '#7fa6e6'; c.strokeRect(-w / 2 + w * 0.3, -h * 1.6, s * 0.9, h * 3.2);
    } else { c.fillStyle = '#1d3a6e'; c.fillRect(-w / 2, -h / 2, ww, hh); }
    return;
  }
  if (d.legs) {
    c.strokeStyle = '#888'; c.lineWidth = Math.max(1.5, s * 0.08);
    c.beginPath();
    if (p.deployed) { c.moveTo(-w / 2, -h / 2); c.lineTo(w / 2, h * 0.75); c.moveTo(-w / 2, h * 0.1); c.lineTo(w / 2, h * 0.75); }
    else { c.moveTo(-w / 4, -h / 2); c.lineTo(-w / 4, h / 2); }
    c.stroke();
    if (p.deployed) { c.fillStyle = '#666'; c.fillRect(w / 2 - w * 0.4, h * 0.72, w * 0.8, s * 0.08); }
    return;
  }
  if (d.chute) { rect(-w / 2, -h / 2, w, h, '#d35400'); return; }
  if (d.shield) { c.beginPath(); c.ellipse(0, -h * 0.1, w / 2, h * 0.7, 0, 0, Math.PI); c.fillStyle = '#4a2f1d'; c.fill(); c.fillStyle = '#6b4226'; c.fillRect(-w / 2, -h / 2, w, h * 0.5); return; }
  if (d.port) { rect(-w / 2, -h / 2, w, h, '#bfc4cc'); c.fillStyle = '#ffd54a'; c.fillRect(-w * 0.35, -h / 2, w * 0.7, h * 0.25); return; }
  if (d.claw) {
    rect(-w * 0.3, h * 0.0, w * 0.6, h / 2, '#888');
    c.strokeStyle = '#ddd'; c.lineWidth = Math.max(1.5, s * 0.1);
    c.beginPath(); c.moveTo(-w * 0.2, 0); c.lineTo(-w * 0.45, -h * 0.4); c.lineTo(-w * 0.2, -h / 2); c.moveTo(w * 0.2, 0); c.lineTo(w * 0.45, -h * 0.4); c.lineTo(w * 0.2, -h / 2); c.stroke();
    return;
  }
  if (d.rcs) { rect(-w / 2, -h / 2, w, h, '#ddd'); c.fillStyle = '#333'; c.fillRect(w * 0.2, -h * 0.2, w * 0.3, h * 0.4); return; }
  if (d.antenna) {
    c.strokeStyle = '#ccc'; c.lineWidth = Math.max(1, s * 0.05);
    if (d.deploy && p.deployed) { c.beginPath(); c.arc(w * 0.1, 0, w * 0.5, -1.2, 1.2); c.stroke(); }
    else { c.beginPath(); c.moveTo(-w / 2, h / 2); c.lineTo(w / 2, -h / 2); c.stroke(); }
    return;
  }
  if (d.drill) { rect(-w / 2, -h / 2, w * 0.6, h, '#d4a017'); if (p.deployed) { c.fillStyle = '#777'; c.fillRect(-w * 0.1, h / 2, w * 0.25, h * 0.6); } return; }
  if (d.hab) { rect(-w / 2, -h / 2, w, h, '#ecebe6'); c.fillStyle = '#3b6ea5'; for (let i = 0; i < 3; i++) c.fillRect(-w * 0.35 + i * w * 0.27, -h * 0.1, w * 0.16, h * 0.18); return; }
  if (d.lab) { rect(-w / 2, -h / 2, w, h, '#e3e8ef'); c.fillStyle = '#1e8f6f'; c.fillRect(-w / 2, -h * 0.05, w, h * 0.1); return; }
  if (d.isru) { rect(-w / 2, -h / 2, w, h, '#a48b65'); c.fillStyle = '#555'; c.fillRect(-w * 0.3, -h * 0.3, w * 0.6, h * 0.6); return; }
  if (d.cat === 'Science') { rect(-w / 2, -h / 2, w, h, '#e0e0e0'); c.fillStyle = '#2e86de'; c.fillRect(-w / 4, -h / 4, w / 2, h / 2); return; }
  rect(-w / 2, -h / 2, w, h, d.res && d.res.power ? '#d9c36a' : metal);
}

function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const f = (x) => clamp(x + k, 0, 255);
  return 'rgb(' + f(n >> 16) + ',' + f((n >> 8) & 255) + ',' + f(n & 255) + ')';
}

function drawRock(c, p, w, h) {
  let seed = p.seed || 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  c.beginPath();
  const n = 18;
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2, k = 0.8 + rnd() * 0.25;
    const x = Math.cos(a) * w / 2 * k, y = Math.sin(a) * h / 2 * k;
    i ? c.lineTo(x, y) : c.moveTo(x, y);
  }
  c.closePath();
  const g = c.createRadialGradient(-w * 0.15, -h * 0.2, w * 0.05, 0, 0, w * 0.6);
  g.addColorStop(0, '#8d8173'); g.addColorStop(1, '#3d362f');
  c.fillStyle = g; c.fill();
  c.fillStyle = 'rgba(0,0,0,0.25)';
  for (let i = 0; i < 6; i++) { c.beginPath(); c.arc((rnd() - 0.5) * w * 0.6, (rnd() - 0.5) * h * 0.6, w * (0.04 + rnd() * 0.06), 0, 7); c.fill(); }
}

// a whole craft at the current transform (origin = its centre of mass), s pixels per metre
function drawVessel(c, v, s, opts) {
  const mp = massProps(v);
  c.save();
  c.translate(-mp.cx * s, mp.cy * s);
  // parachute canopies first, behind
  for (const p of v.parts) if (partDef(p.id).chute && p.chute === 'open') drawCanopy(c, p, s, v);
  // parts under a fairing are hidden by its shell
  const cover = fairingCover(v.parts);
  v.parts.forEach((p, i) => { if (!cover.covered.has(i) && !cover.shells.has(i)) drawPart(c, p, s, opts && opts.hilite && opts.hilite(p)); });
  drawShells(c, v.parts, s, false, cover);
  for (const p of v.parts) if (p.flame > 0) drawFlame(c, p, s, v);
  c.restore();
}

// a fairing's shell: one white skin from the foot of its section up to its own nose. In the assembly hall it is drawn
// see-through, so the parts inside still show.
function drawShells(c, parts, s, ghost, cover) {
  for (const [f, sh] of (cover || fairingCover(parts)).shells) {
    const F = parts[f], hw = sh.w / 2 * s, x = F.x * s;
    const tip = -(F.y + partH(F) / 2) * s, shoulder = -(F.y - partH(F) / 2) * s, foot = -sh.lo * s;
    c.save();
    c.beginPath();
    c.moveTo(x - hw, foot); c.lineTo(x - hw, shoulder);
    c.quadraticCurveTo(x - hw, lerp(shoulder, tip, 0.55), x, tip);
    c.quadraticCurveTo(x + hw, lerp(shoulder, tip, 0.55), x + hw, shoulder);
    c.lineTo(x + hw, foot); c.closePath();
    c.lineWidth = Math.max(1, s * 0.03); c.strokeStyle = '#2a2d33';
    if (ghost) { c.fillStyle = 'rgba(240,240,236,0.25)'; c.fill(); c.setLineDash([6, 4]); c.stroke(); }
    else {
      const g = c.createLinearGradient(x - hw, 0, x + hw, 0);
      g.addColorStop(0, '#b9bcc0'); g.addColorStop(0.45, '#f4f4f0'); g.addColorStop(1, '#a9acb1');
      c.fillStyle = g; c.fill(); c.stroke();
      // the seam where the halves part
      c.beginPath(); c.moveTo(x, tip + s * 0.1); c.lineTo(x, foot); c.strokeStyle = 'rgba(0,0,0,0.25)'; c.stroke();
    }
    c.restore();
  }
}

// the canopy trails up the airflow from where it is tied on (straight up the part when there is no wind)
function drawCanopy(c, p, s, v) {
  const k = p.full ? lerp(0.2, 1, Math.min(1, (p.fullT || 0) / 4)) : 0.2 * Math.min(1, (p.chuteT || 0) / 4);
  const up = partUp(p);
  const h = partH(p);
  const x = (p.x + up[0] * h / 2) * s, y = -(p.y + up[1] * h / 2) * s;
  let dir = [up[0], -up[1]];
  if (v && v.v && v.r) {
    const vAir = sub(v.v, spinVel(bodyOf(v), v.r));
    if (len(vAir) > 1) { const l = toLocal(v, norm(mul(vAir, -1))); dir = [l[0], -l[1]]; }
  }
  const L = 9 * s * (0.4 + 0.6 * k), R = 5 * s * k + 0.5 * s;
  c.save();
  c.translate(x, y);
  c.rotate(Math.atan2(dir[0], -dir[1]));        // from here on the canopy is straight up (-y)
  c.strokeStyle = 'rgba(255,255,255,0.6)'; c.lineWidth = 1;
  c.beginPath(); c.moveTo(0, 0); c.lineTo(-R, -L); c.moveTo(0, 0); c.lineTo(R, -L); c.stroke();
  c.beginPath(); c.ellipse(0, -L, R, R * 0.55, 0, Math.PI, 0); c.closePath();
  c.fillStyle = '#e8572a'; c.fill();
  c.fillStyle = '#fff'; c.beginPath(); c.ellipse(0, -L, R * 0.35, R * 0.5, 0, Math.PI, 0); c.fill();
  c.restore();
}

function drawFlame(c, p, s, v) {
  const d = partDef(p.id);
  const b = bodyOf(v);
  const pa = air(b, len(v.r) - b.R).p;
  const up = partUp(p);
  const h = partH(p), w = partW(p);
  const x = (p.x - up[0] * h / 2) * s, y = -(p.y - up[1] * h / 2) * s;
  const k = p.flame;
  const L = (2.5 + d.engine.thrust / 60) * s * k * (0.85 + Math.random() * 0.3) * (1 + (1 - pa) * 0.8);
  const spread = w * s * (0.35 + (1 - pa) * 0.5);
  c.save();
  c.translate(x, y);
  c.rotate(Math.atan2(up[0], up[1]));
  c.globalCompositeOperation = 'lighter';
  const g = c.createLinearGradient(0, 0, 0, L);
  const solid = d.engine.solid;
  g.addColorStop(0, solid ? 'rgba(255,240,200,0.95)' : 'rgba(210,230,255,0.95)');
  g.addColorStop(0.3, solid ? 'rgba(255,150,40,0.8)' : 'rgba(255,170,80,0.7)');
  g.addColorStop(1, 'rgba(255,80,0,0)');
  c.fillStyle = g;
  c.beginPath(); c.moveTo(-w * s * 0.3, 0); c.lineTo(w * s * 0.3, 0); c.lineTo(spread, L); c.lineTo(-spread, L); c.closePath(); c.fill();
  c.restore();
}

// ---------- the flight view ----------

function worldToScreen(p, centre, upAng, s) {
  const d = sub(p, centre);
  const a = Math.PI / 2 - upAng;
  const c = Math.cos(a), sn = Math.sin(a);
  const x = d[0] * c - d[1] * sn, y = d[0] * sn + d[1] * c;
  return [W / 2 + x * s, H / 2 - y * s];
}

function drawFlight(v) {
  const c = cx2;
  c.setTransform(DPR, 0, 0, DPR, 0, 0);
  const b = bodyOf(v);
  const t = game.t;
  const s = cam.scale;
  const centre = v.r;
  const upAng = angleOf(v.r);
  const alt = len(v.r) - b.R;
  // sky
  const A = air(b, alt);
  const night = inShadow(b, v.r, t);
  const thick = b.atmo ? clamp(Math.sqrt(A.rho / b.atmo.rho0) * 1.6, 0, 1) : 0;
  const day = night ? 0.25 : 1;
  const top = mix([4, 6, 14], [70, 130, 210], thick * day), bot = mix([6, 8, 18], [150, 195, 240], thick * day);
  const g = c.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, rgb(top)); g.addColorStop(1, rgb(bot));
  c.fillStyle = g; c.fillRect(0, 0, W, H);
  drawStars(1 - thick * day * 1.3, upAng);
  if (art.bgspace && thick * day < 0.6) {
    c.save(); c.globalAlpha = 0.5 * (1 - thick * day / 0.6);
    const im = art.bgspace, k = Math.max(W / im.width, H / im.height) * 1.2;
    c.translate(W / 2, H / 2); c.rotate(-upAng * 0.1);
    c.drawImage(im, -im.width * k / 2, -im.height * k / 2, im.width * k, im.height * k); c.restore();
  }
  drawHorizon(c, b, v, t);
  // bodies: the one we are near, and the others if they are on screen
  for (const body of Object.values(BODIES)) {
    let pos;
    if (body.id === b.id) pos = [0, 0];
    else if (body.parent === b.id) pos = bodyState(body, t).r;
    else if (b.parent === body.id) pos = mul(bodyState(b, t).r, -1);
    else if (b.parent && body.parent === b.parent) pos = sub(bodyState(body, t).r, bodyState(b, t).r);
    else continue;
    drawBodyFlight(c, body, pos, centre, upAng, s, t, body.id === b.id ? v : null);
  }
  // other craft nearby
  const viewR = Math.hypot(W, H) / s;
  for (const o of game.vessels) {
    if (o === v || o.body !== v.body) continue;
    syncState(o, t);
    const d = len(sub(o.r, v.r));
    if (d > viewR + 200) continue;
    const sp = worldToScreen(o.r, centre, upAng, s);
    c.save(); c.translate(sp[0], sp[1]); c.rotate(upAng - o.heading);
    drawVessel(c, o, s);
    c.restore();
    if (o.id === v.target) {
      c.strokeStyle = '#d65cf6'; c.lineWidth = 1.5;
      c.strokeRect(sp[0] - 14, sp[1] - 14, 28, 28);
    }
  }
  for (const d of debris) {
    if (d.body !== v.body) continue;
    const sp = worldToScreen(d.r, centre, upAng, s);
    if (sp[0] < -500 || sp[0] > W + 500 || sp[1] < -500 || sp[1] > H + 500) continue;
    c.save(); c.translate(sp[0], sp[1]); c.rotate(upAng - d.heading);
    drawVessel(c, d, s);
    c.restore();
  }
  // the craft itself
  c.save();
  c.translate(W / 2, H / 2);
  c.rotate(upAng - v.heading);
  if (!v.dead) {
    if (v.heatFlux > 1.2e5 && A.rho > 0) drawPlasma(c, v, s);
    drawVessel(c, v, s);
    if (v.rcsPuff > 0) drawRcs(c, v, s);
  }
  c.restore();
  // explosions
  for (const x of bursts) {
    if (x.body !== v.body) continue;
    const sp = worldToScreen(x.r, centre, upAng, s);
    const k = x.t / 3, R = (6 + 30 * x.size) * Math.sqrt(k) * Math.max(s, 2);
    c.fillStyle = 'rgba(255,' + Math.round(200 - 150 * k) + ',60,' + (1 - k) + ')';
    c.beginPath(); c.arc(sp[0], sp[1], R, 0, 7); c.fill();
    c.fillStyle = 'rgba(80,80,80,' + (0.6 - 0.6 * k) + ')';
    c.beginPath(); c.arc(sp[0], sp[1], R * 1.3, 0, 7); c.fill();
  }
  // off-screen target arrow
  const T = vesselById(v.target);
  if (T && T.body === v.body) {
    const sp = worldToScreen(T.r, centre, upAng, s);
    if (sp[0] < 0 || sp[0] > W || sp[1] < 0 || sp[1] > H) {
      const a = Math.atan2(sp[1] - H / 2, sp[0] - W / 2);
      const r = Math.min(W, H) / 2 - 30;
      c.save(); c.translate(W / 2 + Math.cos(a) * r, H / 2 + Math.sin(a) * r); c.rotate(a);
      c.fillStyle = '#d65cf6'; c.beginPath(); c.moveTo(12, 0); c.lineTo(-6, -8); c.lineTo(-6, 8); c.fill();
      c.restore();
    }
  }
  if (!v.dead) drawDial(v);
}

// high up, the ground is too far below to see at the craft's scale: show it as a distant horizon, the way
// a camera with a wide lens would see it, fading out as the real ground comes into view
function drawHorizon(c, b, v, t) {
  const r = len(v.r), alt = r - b.R;
  const viewR = Math.hypot(W, H) / 2 / cam.scale;
  if (alt < viewR * 2 || alt > b.R * 3) return;
  const fade = clamp((alt - viewR * 2) / (viewR * 6 + 2000), 0, 1);
  const alpha = Math.asin(b.R / r);
  const f = H * 0.55;
  const hy = H / 2 + f * Math.tan(Math.PI / 2 - alpha) * 0.55;
  if (hy > H + 40) return;
  const rho = Math.max(W, H) * (0.9 + 2.5 * Math.sin(alpha) ** 3);
  const cy = hy + rho;
  c.save();
  c.globalAlpha = fade;
  if (b.atmo) {
    const g = c.createRadialGradient(W / 2, cy, rho, W / 2, cy, rho + H * 0.05);
    g.addColorStop(0, 'rgba(120,175,255,0.75)'); g.addColorStop(1, 'rgba(120,175,255,0)');
    c.fillStyle = g; c.beginPath(); c.arc(W / 2, cy, rho + H * 0.05, 0, 7); c.fill();
  }
  const img = art['globe-' + b.id];
  if (img) fillGlobe(c, img, W / 2, cy, rho, -(surfaceLon(b, v.r, t)) + Math.PI / 2);
  else { c.fillStyle = b.ocean ? '#2f6fbf' : b.ground; c.beginPath(); c.arc(W / 2, cy, rho, 0, 7); c.fill(); }
  if (inShadow(b, v.r, t)) { c.fillStyle = 'rgba(0,0,12,0.75)'; c.beginPath(); c.arc(W / 2, cy, rho, 0, 7); c.fill(); }
  c.restore();
}

// a globe picture filling a circle: a pattern fill keeps the edge smooth, where a clip would leave it jagged
function fillGlobe(c, img, x, y, R, rot) {
  const pat = c.createPattern(img, 'no-repeat');
  const k = 2 * R / img.width;
  pat.setTransform(new DOMMatrix().translate(x, y).rotate(rot * 180 / Math.PI).scale(k).translate(-img.width / 2, -img.height / 2));
  c.fillStyle = pat;
  c.beginPath(); c.arc(x, y, R * 0.994, 0, 7); c.fill();
}

const mix = (a, b, k) => a.map((x, i) => x + (b[i] - x) * k);
const rgb = (a) => 'rgb(' + a.map((x) => Math.round(x)).join(',') + ')';

function drawBodyFlight(c, body, pos, centre, upAng, s, t, near) {
  const d = len(sub(pos, centre));
  const viewR = Math.hypot(W, H) / 2 / s;
  if (d - body.R - 12000 > viewR) return;
  const far = viewR > body.R * 0.15 || !near;
  const fill = body.ground;
  if (far) {
    const sp = worldToScreen(pos, centre, upAng, s);
    const R = body.R * s;
    if (body.atmo) {
      const g = c.createRadialGradient(sp[0], sp[1], R, sp[0], sp[1], R * (1 + body.atmo.top / body.R));
      g.addColorStop(0, 'rgba(120,170,255,0.45)'); g.addColorStop(1, 'rgba(120,170,255,0)');
      c.fillStyle = g; c.beginPath(); c.arc(sp[0], sp[1], R * (1 + body.atmo.top / body.R), 0, 7); c.fill();
    }
    const img = art['globe-' + body.id];
    if (img && R < 20000) fillGlobe(c, img, sp[0], sp[1], R, upAng - Math.PI / 2 - (body.spin0 + body.spin * t));
    else { c.fillStyle = fill; c.beginPath(); c.arc(sp[0], sp[1], R, 0, 7); c.fill(); }
    shadeNight(c, body, sp, R, upAng, t);
    if (!near) return;
  }
  // close: the ground as a polygon of sampled heights
  const lon0 = surfaceLon(body, sub(centre, pos), t);
  const span = Math.min(Math.PI, (viewR * 1.5) / body.R);
  const N = 240;
  const pts = [], sea = [];
  for (let i = 0; i <= N; i++) {
    const lon = lon0 - span + 2 * span * i / N;
    const raw = terrainHeightRaw(body, lon);
    const h = body.ocean ? (Math.abs(wrapPi(lon)) < 0.03 ? terrainHeight(body, lon) : raw < 0 ? raw * 0.3 : terrainHeight(body, lon)) : terrainHeight(body, lon);
    const dir = fromAngle(lonAngle(body, lon, t));
    pts.push(worldToScreen(add(pos, mul(dir, body.R + h)), centre, upAng, s));
    if (body.ocean) sea.push(worldToScreen(add(pos, mul(dir, body.R)), centre, upAng, s));
  }
  const deep = (k) => worldToScreen(add(pos, mul(fromAngle(lonAngle(body, lon0 + k, t)), body.R * 0.5)), centre, upAng, s);
  const poly = (list, style) => {
    c.beginPath();
    list.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])));
    const e1 = deep(span), e0 = deep(-span);
    c.lineTo(e1[0], e1[1]); c.lineTo(e0[0], e0[1]); c.closePath();
    c.fillStyle = style; c.fill();
  };
  const tex = art['ground-' + body.id];
  let style = fill;
  if (tex) {
    style = c.createPattern(tex, 'repeat');
    const m = new DOMMatrix();
    // the texture is fixed to the ground: one tile is 400 m
    const k = 400 * s / tex.width;
    const o = worldToScreen(add(pos, mul(fromAngle(lonAngle(body, 0, t)), body.R)), centre, upAng, s);
    style.setTransform(m.translate(o[0], o[1]).rotate((upAng - lonAngle(body, 0, t)) * 180 / Math.PI).scale(k));
  }
  // the sea first: the land covers it wherever the ground stands above the water
  if (body.ocean) poly(sea, '#1f5fa8');
  poly(pts, style);
  // a darker band of soil under the surface line
  c.strokeStyle = 'rgba(0,0,0,0.25)'; c.lineWidth = 3;
  c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]))); c.stroke();
  if (body.id === 'vesper') drawSpaceCenter(c, body, pos, centre, upAng, s, t);
}

function shadeNight(c, body, sp, R, upAng, t) {
  const sd = sunDir(t);
  const a = angleOf(sd);
  // the sun's direction on screen
  const scr = Math.PI / 2 - upAng + a;
  const ux = Math.cos(scr), uy = -Math.sin(scr);
  const g = c.createLinearGradient(sp[0] + ux * R, sp[1] + uy * R, sp[0] - ux * R, sp[1] - uy * R);
  g.addColorStop(0, 'rgba(0,0,10,0)'); g.addColorStop(0.45, 'rgba(0,0,10,0)'); g.addColorStop(0.6, 'rgba(0,0,10,0.7)'); g.addColorStop(1, 'rgba(0,0,10,0.8)');
  c.fillStyle = g; c.beginPath(); c.arc(sp[0], sp[1], R, 0, 7); c.fill();
}

// the launch pad and its buildings, on the flat ground at lon 0
function drawSpaceCenter(c, body, pos, centre, upAng, s, t) {
  const base = add(pos, mul(fromAngle(lonAngle(body, 0, t)), body.R + 75));
  const sp = worldToScreen(base, centre, upAng, s);
  if (sp[0] < -4000 || sp[0] > W + 4000 || sp[1] < -4000 || sp[1] > H + 4000) return;
  c.save();
  c.translate(sp[0], sp[1]);
  c.rotate(upAng - lonAngle(body, 0, t));
  const img = art.pad;
  if (img) {
    // the tower picture: 55 m tall, its platform under the rocket, the tower just east of it
    const k = 55 * s / img.height;
    c.drawImage(img, -img.width * k * 0.42, -img.height * k + 1.5 * s, img.width * k, img.height * k);
  } else {
    c.fillStyle = '#777'; c.fillRect(-12 * s, -1 * s, 24 * s, 1 * s);
    c.fillStyle = '#a33'; c.fillRect(6 * s, -30 * s, 2.2 * s, 29 * s);
    c.strokeStyle = '#ccc'; c.lineWidth = Math.max(1, 0.2 * s);
    for (let y = 0; y < 29; y += 3) { c.beginPath(); c.moveTo(6 * s, -y * s); c.lineTo(8.2 * s, -(y + 3) * s); c.stroke(); }
  }
  const hall = art.hall;
  if (hall) {
    const k = 170 * s / hall.width;
    c.drawImage(hall, -330 * s, -hall.height * k + 1 * s, hall.width * k, hall.height * k);
  } else {
    c.fillStyle = '#d7d9dc'; c.fillRect(-200 * s, -55 * s, 70 * s, 55 * s);
    c.fillStyle = '#3d6fb6'; c.fillRect(-190 * s, -50 * s, 50 * s, 6 * s);
    c.fillStyle = '#cfd2d6'; c.fillRect(-120 * s, -20 * s, 60 * s, 20 * s);
    c.fillStyle = '#e8e8e8'; c.beginPath(); c.arc(80 * s, -8 * s, 12 * s, Math.PI, 0); c.fill();
  }
  c.restore();
}

function drawPlasma(c, v, s) {
  const b = bodyOf(v);
  const vAir = sub(v.v, spinVel(b, v.r));
  const k = clamp((v.heatFlux - 1.2e5) / 3e5, 0, 1);
  const mp = massProps(v), ext = extents(v, mp);
  // flow direction in the craft's frame
  const l = norm(toLocal(v, vAir));
  const lead = Math.max(Math.abs(ext.lo), ext.hi) * s;
  const x = l[0] * lead, y = -l[1] * lead;
  c.save();
  c.globalCompositeOperation = 'lighter';
  const R = (ext.side * 2 + 2) * s;
  const g = c.createRadialGradient(x, y, 0, x, y, R * 1.6);
  g.addColorStop(0, 'rgba(255,240,220,' + 0.9 * k + ')');
  g.addColorStop(0.4, 'rgba(255,140,60,' + 0.6 * k + ')');
  g.addColorStop(1, 'rgba(255,60,20,0)');
  c.fillStyle = g;
  c.beginPath(); c.arc(x, y, R * 1.6, 0, 7); c.fill();
  // streaks trailing behind
  c.strokeStyle = 'rgba(255,170,90,' + 0.5 * k + ')';
  c.lineWidth = 2;
  for (let i = -3; i <= 3; i++) {
    const ox = -l[1] * i * R * 0.25, oy = -l[0] * i * R * 0.25;
    c.beginPath(); c.moveTo(x + ox, y + oy); c.lineTo(x + ox - l[0] * lead * 3, y + oy + l[1] * lead * 3); c.stroke();
  }
  c.restore();
}

function drawRcs(c, v, s) {
  const mp = massProps(v);
  c.save(); c.translate(-mp.cx * s, mp.cy * s);
  c.fillStyle = 'rgba(255,255,255,0.7)';
  for (const p of v.parts) {
    if (!partDef(p.id).rcs) continue;
    const dx = -(v.tx || 0) * 10, dy = (v.ty || 0) * 10;
    c.beginPath(); c.arc(p.x * s + dx, -p.y * s + dy, 3 + Math.random() * 3, 0, 7); c.fill();
  }
  c.restore();
}

// ---------- the attitude dial ----------

function drawDial(v) {
  const c = cx2;
  const R = Math.min(70, H * 0.11);
  const x = W / 2, y = H - R - 18;
  c.save();
  c.translate(x, y);
  c.fillStyle = 'rgba(10,14,22,0.72)';
  c.beginPath(); c.arc(0, 0, R + 8, 0, 7); c.fill();
  // sky above, ground below the local horizon
  c.save(); c.beginPath(); c.arc(0, 0, R, 0, 7); c.clip();
  c.fillStyle = '#2f5e8c'; c.fillRect(-R, -R, 2 * R, R);
  c.fillStyle = '#6b4a2c'; c.fillRect(-R, 0, 2 * R, R);
  c.strokeStyle = '#fff'; c.lineWidth = 1;
  c.beginPath(); c.moveTo(-R, 0); c.lineTo(R, 0); c.stroke();
  c.restore();
  const up = angleOf(v.r);
  const toDial = (a) => Math.PI / 2 - (a - up);
  const mark = (a, draw) => {
    if (a == null || !isFinite(a)) return;
    const k = toDial(a);
    c.save(); c.translate(Math.cos(k) * R * 0.78, -Math.sin(k) * R * 0.78); draw(); c.restore();
  };
  const b = bodyOf(v);
  const surf = (b.atmo && len(v.r) - b.R < b.atmo.top) || len(v.r) - b.R < 30e3;
  const vel = surf ? sub(v.v, spinVel(b, v.r)) : v.v;
  if (len(vel) > 0.5) {
    mark(angleOf(vel), () => { c.strokeStyle = '#7CFC7C'; c.lineWidth = 2; c.beginPath(); c.arc(0, 0, 6, 0, 7); c.stroke(); c.beginPath(); c.moveTo(0, -6); c.lineTo(0, -11); c.moveTo(-6, 0); c.lineTo(-11, 0); c.moveTo(6, 0); c.lineTo(11, 0); c.stroke(); });
    mark(angleOf(vel) + Math.PI, () => { c.strokeStyle = '#7CFC7C'; c.lineWidth = 2; c.beginPath(); c.arc(0, 0, 6, 0, 7); c.moveTo(-4, -4); c.lineTo(4, 4); c.moveTo(4, -4); c.lineTo(-4, 4); c.stroke(); });
  }
  if (v.nodes[0]) mark(angleOf(nodeDv(v, v.nodes[0])), () => { c.strokeStyle = '#4aa3ff'; c.lineWidth = 2.5; c.beginPath(); c.arc(0, 0, 7, 0, 7); c.stroke(); });
  const T = vesselById(v.target);
  if (T && T.body === v.body) mark(angleOf(sub(T.r, v.r)), () => { c.strokeStyle = '#d65cf6'; c.lineWidth = 2; c.strokeRect(-6, -6, 12, 12); });
  // the craft's nose
  const k = toDial(v.heading);
  c.strokeStyle = '#ffd34d'; c.lineWidth = 3;
  c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(k) * R * 0.95, -Math.sin(k) * R * 0.95); c.stroke();
  c.fillStyle = '#ffd34d'; c.beginPath(); c.arc(0, 0, 4, 0, 7); c.fill();
  // throttle bar
  c.fillStyle = 'rgba(255,255,255,0.15)'; c.fillRect(R + 16, -R, 10, 2 * R);
  c.fillStyle = '#ff9d2e'; c.fillRect(R + 16, R - 2 * R * v.throttle, 10, 2 * R * v.throttle);
  c.restore();
}

// ---------- the map ----------

function mapOrigin() {
  const v = activeVessel();
  const f = BODIES[cam.mapFocus];
  let o = f.parent ? bodyState(f, game.t).r : [0, 0];
  if (cam.mapVessel && v && !v.dead && v.r) o = absPos(v.body, v.r, game.t);
  return add(o, cam.mapPan);
}
const absPos = (bodyId, r, t) => { const b = BODIES[bodyId]; return b.parent ? add(r, bodyState(b, t).r) : r; };
function m2s(p) {
  const o = mapOrigin(), s = cam.mapScale;
  return [W / 2 + (p[0] - o[0]) * s, H / 2 - (p[1] - o[1]) * s];
}
function s2m(x, y) {
  const o = mapOrigin(), s = cam.mapScale;
  return [o[0] + (x - W / 2) / s, o[1] - (y - H / 2) / s];
}

const mapHits = [];      // what can be clicked on the map: { x, y, r, kind, ref }

function drawMap(v) {
  const c = cx2;
  c.setTransform(DPR, 0, 0, DPR, 0, 0);
  c.fillStyle = '#05070d'; c.fillRect(0, 0, W, H);
  drawStars(0.8, 0);
  if (art.bgspace) { c.save(); c.globalAlpha = 0.35; const im = art.bgspace, k = Math.max(W / im.width, H / im.height); c.drawImage(im, (W - im.width * k) / 2, (H - im.height * k) / 2, im.width * k, im.height * k); c.restore(); }
  mapHits.length = 0;
  const t = game.t, s = cam.mapScale;
  // moon orbits and spheres of influence
  for (const m of MOONS) {
    const cp = m2s([0, 0]);
    c.strokeStyle = 'rgba(150,160,190,0.25)'; c.lineWidth = 1;
    c.beginPath(); c.arc(cp[0], cp[1], m.a * s, 0, 7); c.stroke();
  }
  for (const b of Object.values(BODIES)) {
    const p = b.parent ? bodyState(b, t).r : [0, 0];
    const sp = m2s(p);
    const R = Math.max(3, b.R * s);
    if (b.parent) {
      c.setLineDash([4, 6]); c.strokeStyle = 'rgba(160,170,200,0.3)';
      c.beginPath(); c.arc(sp[0], sp[1], b.soi * s, 0, 7); c.stroke(); c.setLineDash([]);
    }
    if (b.atmo) {
      c.fillStyle = 'rgba(110,160,255,0.18)';
      c.beginPath(); c.arc(sp[0], sp[1], (b.R + b.atmo.top) * s, 0, 7); c.fill();
    }
    const img = art['globe-' + b.id];
    if (img && R > 6) fillGlobe(c, img, sp[0], sp[1], R, -(b.spin0 + b.spin * t) + Math.PI / 2);
    else { c.fillStyle = b.color; c.beginPath(); c.arc(sp[0], sp[1], R, 0, 7); c.fill(); }
    if (R > 6) shadeNight(c, b, sp, R, Math.PI / 2, t);
    c.fillStyle = '#cfd6e6'; c.font = '12px system-ui, sans-serif'; c.textAlign = 'center';
    c.fillText(b.name, sp[0], sp[1] + R + 15);
    mapHits.push({ x: sp[0], y: sp[1], r: Math.max(R, 12), kind: 'body', ref: b.id });
  }
  // other craft
  for (const o of game.vessels) {
    if (o === v) continue;
    syncState(o, t);
    if (!o.r) continue;
    const ap = absPos(o.body, o.r, t);
    const sp = m2s(ap);
    if (o.orbit && !o.orbit.degenerate && (o.id === v.target || cam.mapScale * (o.orbit.a || 0) > 20)) {
      drawConic(c, o.orbit, o.body, o.orbit.e < 1 ? null : [t, t + 2e5], o.id === v.target ? 'rgba(214,92,246,0.8)' : 'rgba(170,170,190,0.35)', t);
    }
    const col = o.kind === 'asteroid' ? '#b59a7a' : o.kind === 'derelict' ? '#e0b040' : '#9ad';
    c.fillStyle = col;
    c.beginPath(); c.arc(sp[0], sp[1], o.id === v.target ? 5 : 3.5, 0, 7); c.fill();
    if (o.id === v.target || cam.hover === o.id) { c.fillStyle = '#e6d6f6'; c.font = '11px system-ui, sans-serif'; c.textAlign = 'left'; c.fillText(o.name, sp[0] + 8, sp[1] - 6); }
    mapHits.push({ x: sp[0], y: sp[1], r: 9, kind: 'vessel', ref: o.id });
  }
  if (v && !v.dead) {
    drawPlan(c, v, t);
    // the craft can be flown from the map too: the dial shows nose, prograde and throttle (not over the node editor)
    if (!v.nodes.some((n) => n.id === cam.selNode)) drawDial(v);
  }
}

// draw a conic (in body frame) between two times, or the whole ellipse
function drawConic(c, o, bodyId, span, style, t, dash, anchorT) {
  if (o.degenerate) return;
  const b = BODIES[bodyId];
  const at = anchorT != null ? anchorT : t;
  const base = b.parent ? bodyState(b, at).r : [0, 0];
  c.strokeStyle = style; c.lineWidth = 2;
  if (dash) c.setLineDash(dash);
  c.beginPath();
  const N = 180;
  let nu0, nu1;
  if (!span) { nu0 = -Math.PI; nu1 = Math.PI; }
  else {
    nu0 = nuAt(o, span[0]); nu1 = nuAt(o, span[1]);
    // unwrap so that we go forward along the orbit
    if (o.e < 1) {
      const full = (span[1] - span[0]) >= o.period - 1;
      if (full) nu1 = nu0 + 2 * Math.PI;
      else while (nu1 <= nu0) nu1 += 2 * Math.PI;
    }
  }
  const lim = o.e >= 1 ? Math.acos(-1 / o.e) - 0.02 : Infinity;
  let first = true;
  for (let i = 0; i <= N; i++) {
    let nu = nu0 + (nu1 - nu0) * i / N;
    if (o.e >= 1 && Math.abs(nu) > lim) continue;
    const rr = radiusAtNu(o, nu);
    const th = o.w + o.dir * nu;
    const p = add(base, mul(fromAngle(th), rr));
    const sp = m2s(p);
    if (first) { c.moveTo(sp[0], sp[1]); first = false; } else c.lineTo(sp[0], sp[1]);
  }
  c.stroke();
  c.setLineDash([]);
}

const PLAN_COLORS = ['#ffb347', '#4aa3ff', '#7CFC7C', '#ff6b9a', '#c9a0ff'];

function drawPlan(c, v, t) {
  const ap = absPos(v.body, v.r, t);
  const plan = v.plan || [];
  plan.forEach((segs, k) => {
    segs.forEach((g, i) => {
      if (g.orbit.degenerate) return;
      const col = k === 0 ? (i === 0 ? '#ffb347' : '#ffe08a') : PLAN_COLORS[(k + i) % PLAN_COLORS.length];
      const full = g.end === 'none' && g.orbit.e < 1;
      // a segment inside a moon is drawn round where the moon will be when we get there
      const anchor = g.body.parent ? g.t0 : null;
      drawConic(c, g.orbit, g.body.id, full ? null : [g.t0, g.t1], col, t, k > 0 ? [7, 5] : null, anchor);
      if (anchor != null && i > 0) {
        const mp = m2s(bodyState(g.body, g.t0).r);
        c.strokeStyle = 'rgba(200,200,220,0.5)'; c.setLineDash([2, 4]);
        c.beginPath(); c.arc(mp[0], mp[1], Math.max(3, g.body.R * cam.mapScale), 0, 7); c.stroke(); c.setLineDash([]);
      }
      if (k === plan.length - 1 || k === 0) markApsides(c, g, t, k === 0 && i === 0);
      // ends
      if (g.end !== 'none' && g.end !== 'node') {
        const st = stateAt(g.orbit, g.t1);
        const base = g.body.parent ? bodyState(g.body, anchor != null ? anchor : g.t1).r : [0, 0];
        const sp = m2s(add(base, st.r));
        const label = { enter: 'Encounter', exit: 'Escape', atmo: 'Atmosphere', impact: 'Impact', lost: 'Leaves the system' }[g.end];
        c.fillStyle = g.end === 'impact' || g.end === 'atmo' ? '#ff6b5b' : '#e6e6e6';
        c.beginPath(); c.arc(sp[0], sp[1], 4, 0, 7); c.fill();
        c.font = '11px system-ui, sans-serif'; c.textAlign = 'left';
        c.fillText(label + ' ' + fmtT(g.t1 - t), sp[0] + 7, sp[1] + 4);
      }
    });
  });
  // nodes
  v.nodes.forEach((n, i) => {
    if (!n.frame) return;
    const b = BODIES[n.frame.body];
    const base = b.parent ? bodyState(b, b.id === v.body ? t : n.t).r : [0, 0];
    const sp = m2s(add(base, n.frame.r));
    c.strokeStyle = '#4aa3ff'; c.lineWidth = 2.5;
    c.beginPath(); c.arc(sp[0], sp[1], 7, 0, 7); c.stroke();
    if (cam.selNode === n.id) {
      // handles: prograde, retrograde, radial out, radial in
      const H2 = handles(n, sp);
      for (const h of H2) {
        c.fillStyle = h.col; c.beginPath(); c.arc(h.x, h.y, 8, 0, 7); c.fill();
        c.strokeStyle = 'rgba(255,255,255,0.4)'; c.beginPath(); c.moveTo(sp[0], sp[1]); c.lineTo(h.x, h.y); c.stroke();
        mapHits.push({ x: h.x, y: h.y, r: 11, kind: 'handle', ref: n.id, axis: h.axis, dir: h.dir });
      }
    }
    mapHits.push({ x: sp[0], y: sp[1], r: 10, kind: 'node', ref: n.id });
    void i;
  });
  // the craft, its nose, and a flame when an engine pushes
  const sp = m2s(ap);
  c.save(); c.translate(sp[0], sp[1]); c.rotate(-v.heading + Math.PI / 2);
  if (v.thrust > 0) {
    const k = 8 + 14 * clamp(v.throttle, 0, 1) * (0.85 + 0.15 * Math.sin(performance.now() / 40));
    c.fillStyle = '#ff9d2e'; c.beginPath(); c.moveTo(-4, 7); c.lineTo(4, 7); c.lineTo(0, 7 + k); c.closePath(); c.fill();
  }
  c.fillStyle = '#ffd34d'; c.beginPath(); c.moveTo(0, -9); c.lineTo(6, 7); c.lineTo(-6, 7); c.closePath(); c.fill();
  c.restore();
  mapHits.push({ x: sp[0], y: sp[1], r: 12, kind: 'self', ref: v.id });
  // closest approach to the target
  const T = vesselById(v.target);
  if (T && v.closest && T.body === v.body) {
    const ca = v.closest;
    const base = bodyOf(v).parent ? bodyState(bodyOf(v), ca.t).r : [0, 0];
    const a = m2s(add(base, ca.s.r)), b = m2s(add(base, ca.ts.r));
    c.strokeStyle = '#d65cf6'; c.lineWidth = 1.5;
    c.beginPath(); c.arc(a[0], a[1], 5, 0, 7); c.stroke(); c.beginPath(); c.arc(b[0], b[1], 5, 0, 7); c.stroke();
    c.fillStyle = '#e6c6f6'; c.font = '11px system-ui, sans-serif'; c.textAlign = 'left';
    c.fillText('Closest ' + fmtDist(ca.d) + ' in ' + fmtT(ca.t - t), a[0] + 8, a[1] - 8);
  }
}

function handles(n, sp) {
  const pro = n.frame.pro, rad = n.frame.rad;
  const L = 42;
  const at = (d, k) => ({ x: sp[0] + d[0] * L * k, y: sp[1] - d[1] * L * k });
  return [
    { ...at(pro, 1), col: '#7CFC7C', axis: 'pro', dir: 1, vec: pro },
    { ...at(pro, -1), col: '#4c9c4c', axis: 'pro', dir: -1, vec: pro },
    { ...at(rad, 1), col: '#58d6e8', axis: 'rad', dir: 1, vec: rad },
    { ...at(rad, -1), col: '#2f8a99', axis: 'rad', dir: -1, vec: rad },
  ];
}

function markApsides(c, g, t, labels) {
  const o = g.orbit;
  const b = g.body;
  const base = b.parent ? bodyState(b, b.id === (activeVessel() || {}).body ? t : g.t0).r : [0, 0];
  const put = (nu, name, alt) => {
    const tt = timeOfNu(o, nu, g.t0);
    if (tt == null || tt > g.t1 + 1) return;
    const sp = m2s(add(base, stateAtNu(o, nu).r));
    c.fillStyle = '#9fd0ff'; c.beginPath(); c.arc(sp[0], sp[1], 3.5, 0, 7); c.fill();
    c.font = '11px system-ui, sans-serif'; c.textAlign = 'left';
    if (labels) c.fillText(name + ' ' + fmtDist(alt), sp[0] + 6, sp[1] - 4);
  };
  put(0, 'Pe', o.pe - b.R);
  if (o.e < 1) put(Math.PI, 'Ap', o.ap - b.R);
}

// ---------- formats ----------

function fmtT(s) {
  if (!isFinite(s)) return '-';
  const neg = s < 0; s = Math.abs(s);
  const d = Math.floor(s / 21600), h = Math.floor(s % 21600 / 3600), m = Math.floor(s % 3600 / 60), x = Math.floor(s % 60);
  const pad = (n) => String(n).padStart(2, '0');
  return (neg ? '-' : '') + (d ? d + 'd ' : '') + (d || h ? h + 'h ' : '') + (d ? '' : pad(m) + 'm ') + (d || h ? '' : pad(x) + 's');
}
function fmtDist(m) {
  const a = Math.abs(m);
  if (a < 1000) return m.toFixed(a < 10 ? 1 : 0) + ' m';
  if (a < 1e6) return (m / 1000).toFixed(a < 1e5 ? 1 : 0) + ' km';
  return Math.round(m / 1000).toLocaleString('en-US') + ' km';
}
function fmtDate(t) {
  const y = Math.floor(t / YEAR) + 1, d = Math.floor(t % YEAR / 21600) + 1;
  const h = Math.floor(t % 21600 / 3600), m = Math.floor(t % 3600 / 60);
  return 'Year ' + y + ', day ' + d + ', ' + h + ':' + String(m).padStart(2, '0');
}
