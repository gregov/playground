'use strict';
/* Perigee: the physics. Newton's gravity, Kepler orbits in one plane, patched conics, the atmosphere.
 *
 * Units are SI: metres, seconds, kilograms, radians. Every position and velocity is a pair [x, y] in the
 * inertial frame of the body whose sphere of influence the craft is in, with y up and angles counter-clockwise.
 * The star system is scaled down (a 600 km home planet with Earth's gravity), the laws are not. */

const G0 = 9.80665;            // standard gravity, the unit of specific impulse
const SIGMA = 5.670e-8;        // Stefan-Boltzmann
const LOST_R = 60e6;           // past this from Vesper a craft has left the system
const YEAR = 426 * 21600;      // Vesper's year, in seconds: the sun goes round once

const BODIES = {
  vesper: {
    id: 'vesper', name: 'Vesper', parent: null, R: 600e3, GM: 3.5316e12,
    spin: -2 * Math.PI / 21600, spin0: 0,       // everything turns clockwise: east is to the right on screen
    atmo: { top: 70e3, rho0: 1.225, H: 5600 },
    ocean: true, color: '#3f7fd8', ground: '#4f7a3a', soi: Infinity,
    terrain: [[1400, 3, 0.5], [700, 7, 2.1], [300, 17, 0.3], [120, 41, 1.0], [40, 97, 2.6]],
  },
  lumen: {
    id: 'lumen', name: 'Lumen', parent: 'vesper', R: 200e3, GM: 6.5138e10,
    a: 12e6, phase0: 1.7, color: '#b8b4aa', ground: '#8f8b84',
    terrain: [[2600, 2, 0.4], [1500, 5, 1.9], [700, 13, 0.7], [260, 31, 2.2], [90, 79, 0.1]],
  },
  cinder: {
    id: 'cinder', name: 'Cinder', parent: 'vesper', R: 30e3, GM: 3.15e8,
    a: 4.2e6, phase0: 4.1, color: '#8a5a44', ground: '#6e4636',
    terrain: [[900, 2, 0.9], [500, 5, 2.4], [220, 11, 1.3], [80, 29, 0.5]],
  },
};
// moons: circular orbits round their planet, the same face to it (spin = orbital rate), and a sphere of influence
for (const b of Object.values(BODIES)) {
  if (!b.parent) continue;
  const P = BODIES[b.parent];
  b.n = -Math.sqrt(P.GM / b.a ** 3);
  b.spin = b.n;
  b.spin0 = b.phase0 + Math.PI;     // lon 0 faces the planet
  b.soi = b.a * (b.GM / P.GM) ** 0.4;
}
const MOONS = Object.values(BODIES).filter((b) => b.parent);

// ---------- small vector helpers on [x, y] ----------
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const mul = (a, k) => [a[0] * k, a[1] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
const len = (a) => Math.hypot(a[0], a[1]);
const norm = (a) => { const l = Math.hypot(a[0], a[1]) || 1; return [a[0] / l, a[1] / l]; };
const fromAngle = (t) => [Math.cos(t), Math.sin(t)];
const angleOf = (a) => Math.atan2(a[1], a[0]);
const wrapPi = (t) => t - 2 * Math.PI * Math.floor((t + Math.PI) / (2 * Math.PI));
const wrap2Pi = (t) => t - 2 * Math.PI * Math.floor(t / (2 * Math.PI));
const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const lerp = (a, b, k) => a + (b - a) * k;

// ---------- bodies ----------

// a moon's position and velocity relative to its planet at time t; the planet itself sits at the origin
function bodyState(b, t) {
  if (!b.parent) return { r: [0, 0], v: [0, 0] };
  const th = b.phase0 + b.n * t;
  const c = Math.cos(th), s = Math.sin(th);
  return { r: [b.a * c, b.a * s], v: [-b.a * b.n * s, b.a * b.n * c] };
}

// the height of the ground above the body's radius at a surface longitude (fixed to the turning ground)
function terrainHeight(b, lon) {
  let h = 0;
  for (const [amp, k, ph] of b.terrain) h += amp * Math.sin(k * lon + ph);
  if (b.id === 'vesper') {
    const d = Math.abs(wrapPi(lon));                         // the space center sits on flat ground at lon 0
    const flat = clamp((d - 0.004) / 0.02, 0, 1);
    h = lerp(75, h, flat * flat);
    return Math.max(h, 0);                                    // below 0 is sea
  }
  return h;
}
const isWater = (b, lon) => b.ocean && terrainHeightRaw(b, lon) < 0 && Math.abs(wrapPi(lon)) > 0.02;
function terrainHeightRaw(b, lon) {
  let h = 0;
  for (const [amp, k, ph] of b.terrain) h += amp * Math.sin(k * lon + ph);
  return h;
}

// the longitude under a point at time t, in the ground's own frame
const surfaceLon = (b, r, t) => wrap2Pi(angleOf(r) - b.spin0 - b.spin * t);
// and the inertial angle of a longitude
const lonAngle = (b, lon, t) => lon + b.spin0 + b.spin * t;

function biome(b, lon, alt) {
  const h = terrainHeightRaw(b, lon);
  if (b.id === 'vesper') {
    if (Math.abs(wrapPi(lon)) < 0.03) return 'Space Center';
    if (h < 0) return 'Ocean';
    if (h > 1800) return 'Mountains';
    return ['Grasslands', 'Desert', 'Forest'][Math.floor(wrap2Pi(lon) / (2 * Math.PI) * 9) % 3];
  }
  if (b.id === 'lumen') {
    if (Math.abs(wrapPi(lon - Math.PI)) < 0.12) return 'Great Crater';
    if (h > 2200) return 'Highlands';
    if (h < -1500) return 'Maria';
    return 'Plains';
  }
  return 'Surface';
}

// air density (kg/m3) and pressure (atmospheres) at an altitude
function air(b, alt) {
  if (!b.atmo || alt >= b.atmo.top) return { rho: 0, p: 0 };
  const k = Math.exp(-Math.max(alt, 0) / b.atmo.H);
  return { rho: b.atmo.rho0 * k, p: k };
}

// the sun: the direction from the system towards it
const sunDir = (t) => fromAngle(0.6 + 2 * Math.PI * t / YEAR);

// is a point (relative to body b) in the shadow of b or of its planet?
function inShadow(b, r, t) {
  const s = sunDir(t);
  const behind = (p, R) => dot(p, s) < 0 && Math.abs(cross(p, s)) < R;
  if (behind(r, b.R)) return true;
  if (b.parent) return behind(add(r, bodyState(b, t).r), BODIES[b.parent].R);
  return MOONS.some((m) => behind(sub(r, bodyState(m, t).r), m.R));
}

// ---------- Kepler orbits ----------

/* The conic through a state: { GM, a, e, p, w, dir, n, M0, t0 }. a < 0 for a hyperbola, w the direction of
 * periapsis, dir +1 counter-clockwise or -1. degenerate when the orbit is a straight line or almost parabolic. */
function orbitOf(GM, r, v, t) {
  const rm = len(r), v2 = dot(v, v), rv = dot(r, v);
  const h = cross(r, v);
  const k = v2 - GM / rm;
  const ex = (k * r[0] - rv * v[0]) / GM, ey = (k * r[1] - rv * v[1]) / GM;
  const e = Math.hypot(ex, ey);
  const p = h * h / GM;
  const o = { GM, e, p, h, dir: h >= 0 ? 1 : -1, t0: t, degenerate: false };
  if (p < 10 || Math.abs(e - 1) < 1e-6) { o.degenerate = true; return o; }
  o.a = p / (1 - e * e);
  o.w = e > 1e-10 ? Math.atan2(ey, ex) : angleOf(r);
  const nu = wrapPi(o.dir * (angleOf(r) - o.w));
  o.n = Math.sqrt(GM / Math.abs(o.a) ** 3);
  o.M0 = meanFromTrue(o, nu);
  o.pe = p / (1 + e);
  o.ap = e < 1 ? p / (1 - e) : Infinity;
  o.period = e < 1 ? 2 * Math.PI / o.n : Infinity;
  return o;
}

function meanFromTrue(o, nu) {
  const e = o.e;
  if (e < 1) {
    const E = 2 * Math.atan(Math.sqrt((1 - e) / (1 + e)) * Math.tan(nu / 2));
    return E - e * Math.sin(E);
  }
  const H = 2 * Math.atanh(Math.sqrt((e - 1) / (e + 1)) * Math.tan(nu / 2));
  return e * Math.sinh(H) - H;
}

function trueFromMean(o, M) {
  const e = o.e;
  if (e < 1) {
    M = wrapPi(M);
    let E = e < 0.8 ? M : Math.PI * Math.sign(M || 1);
    for (let i = 0; i < 50; i++) {
      const d = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
      E -= d;
      if (Math.abs(d) < 1e-14) break;
    }
    return 2 * Math.atan2(Math.sqrt(1 + e) * Math.sin(E / 2), Math.sqrt(1 - e) * Math.cos(E / 2));
  }
  let H = Math.sign(M) * Math.log(2 * Math.abs(M) / e + 1.8);
  for (let i = 0; i < 80; i++) {
    const d = (e * Math.sinh(H) - H - M) / (e * Math.cosh(H) - 1);
    H -= d;
    if (Math.abs(d) < 1e-14 * Math.max(1, Math.abs(H))) break;
  }
  return 2 * Math.atan(Math.sqrt((e + 1) / (e - 1)) * Math.tanh(H / 2));
}

// position and velocity on an orbit at a true anomaly
function stateAtNu(o, nu) {
  const c = Math.cos(nu), s = Math.sin(nu);
  const rm = o.p / (1 + o.e * c);
  const th = o.w + o.dir * nu;
  const ct = Math.cos(th), st = Math.sin(th);
  const q = Math.sqrt(o.GM / o.p);
  const vr = q * o.e * s, vt = q * (1 + o.e * c);
  return {
    r: [rm * ct, rm * st],
    v: [vr * ct - vt * o.dir * st, vr * st + vt * o.dir * ct],
  };
}

const nuAt = (o, t) => trueFromMean(o, o.M0 + o.n * (t - o.t0));
const stateAt = (o, t) => stateAtNu(o, nuAt(o, t));
const radiusAtNu = (o, nu) => o.p / (1 + o.e * Math.cos(nu));

// the next time after t at which the orbit passes true anomaly nu (null if a hyperbola has passed it)
function timeOfNu(o, nu, t) {
  const Mnow = o.M0 + o.n * (t - o.t0);
  const M = meanFromTrue(o, nu);
  let d = M - Mnow;
  if (o.e < 1) d = wrap2Pi(d);
  else if (d < 0) return null;
  return t + d / o.n;
}

// true anomaly where the orbit reaches radius r, as a positive angle (outbound at +nu, inbound at -nu), or null
function nuAtRadius(o, r) {
  if (o.e < 1e-12) return null;
  const c = (o.p / r - 1) / o.e;
  if (c < -1 || c > 1) return null;
  let nu = Math.acos(c);
  if (o.e >= 1) nu = Math.min(nu, Math.acos(-1 / o.e) - 1e-9);
  return nu;
}
function timeAtRadius(o, r, t, outbound) {
  const nu = nuAtRadius(o, r);
  if (nu == null) return null;
  return timeOfNu(o, outbound ? nu : -nu, t);
}

// speed at radius r on the orbit (vis-viva)
const speedAt = (o, r) => Math.sqrt(Math.max(0, o.GM * (2 / r - 1 / o.a)));

// ---------- patched conics ----------

/* Where a craft goes without thrust from state (body, r, v) at time t: a list of segments
 * { body, orbit, t0, t1, end } with end one of 'enter' (a moon's sphere), 'exit', 'atmo' (enters the air),
 * 'impact', 'lost' (leaves the system) or 'none' (the horizon). */
function predict(body, r, v, t, horizon, maxPatches) {
  const segs = [];
  let from = null;            // the moon we just left, not to be re-entered straight away
  for (let k = 0; k < (maxPatches || 4); k++) {
    const o = orbitOf(body.GM, r, v, t);
    if (o.degenerate) { segs.push({ body, orbit: o, t0: t, t1: t, end: 'none' }); break; }
    let t1 = t + (o.e < 1 ? Math.max(o.period, k === 0 ? (horizon || 0) : 0) : (horizon || 4e6));
    let end = 'none', next = null;
    const rm = len(r);
    const ev = (tt, kind) => { if (tt != null && tt > t && tt < t1) { t1 = tt; end = kind; } };
    if (body.atmo && rm > body.R + body.atmo.top) ev(timeAtRadius(o, body.R + body.atmo.top, t, false), 'atmo');
    else if (rm > body.R) ev(timeAtRadius(o, body.R + (body.atmo ? 0 : surfaceGuess(body)), t, false), 'impact');
    if (body.parent) ev(timeAtRadius(o, body.soi, t, true), 'exit');
    else if (o.ap > LOST_R) ev(timeAtRadius(o, LOST_R, t, true), 'lost');
    for (const m of MOONS) {
      if (m.parent !== body.id) continue;
      const te = findEncounter(o, m, t, t1, m === from);
      if (te != null && te < t1) { t1 = te; end = 'enter'; next = m; }
    }
    segs.push({ body, orbit: o, t0: t, t1, end, next });
    if (end !== 'enter' && end !== 'exit') break;
    const s = stateAt(o, t1);
    if (end === 'enter') {
      const m = bodyState(next, t1);
      r = sub(s.r, m.r); v = sub(s.v, m.v); from = null; body = next;
    } else {
      const m = bodyState(body, t1);
      r = add(s.r, m.r); v = add(s.v, m.v); from = body; body = BODIES[body.parent];
    }
    t = t1;
  }
  return segs;
}
const surfaceGuess = (b) => b.terrain.reduce((s, [a]) => s + a, 0) * 0.3;

// the first time in [tA, tB] the orbit enters moon m's sphere of influence, or null
function findEncounter(o, m, tA, tB, startInside) {
  if (o.pe > m.a + m.soi || o.ap < m.a - m.soi) return null;
  const vmax = speedAt(o, o.pe) + m.a * Math.abs(m.n);
  let t = tA, inside = !!startInside, prev = tA;
  for (let i = 0; i < 20000 && t <= tB; i++) {
    const d = len(sub(stateAt(o, t).r, bodyState(m, t).r));
    if (d < m.soi) {
      if (!inside) {
        let lo = prev, hi = t;
        for (let j = 0; j < 50; j++) {
          const mid = (lo + hi) / 2;
          if (len(sub(stateAt(o, mid).r, bodyState(m, mid).r)) < m.soi) hi = mid; else lo = mid;
        }
        return hi;
      }
    } else inside = false;
    prev = t;
    t += Math.max(Math.abs(d - m.soi) / vmax * 0.9, 0.5);
  }
  return null;
}

// ---------- Lambert's problem (Curtis, universal variables), one revolution ----------

function stumpff(z) {
  if (z > 1e-6) { const s = Math.sqrt(z); return [(1 - Math.cos(s)) / z, (s - Math.sin(s)) / (s * s * s)]; }
  if (z < -1e-6) { const s = Math.sqrt(-z); return [(Math.cosh(s) - 1) / -z, (Math.sinh(s) - s) / (s * s * s)]; }
  return [1 / 2 - z / 24, 1 / 6 - z / 120];
}

// the velocities that take a craft from r1 to r2 in dt seconds, turning the way dir says (+1 counter-clockwise)
function lambert(GM, r1, r2, dt, dir) {
  const r1m = len(r1), r2m = len(r2);
  let th = Math.acos(clamp(dot(r1, r2) / (r1m * r2m), -1, 1));
  if (cross(r1, r2) * dir < 0) th = 2 * Math.PI - th;
  const A = Math.sin(th) * Math.sqrt(r1m * r2m / (1 - Math.cos(th)));
  if (!isFinite(A) || Math.abs(A) < 1e-9) return null;
  const y = (z) => { const [C, S] = stumpff(z); return r1m + r2m + A * (z * S - 1) / Math.sqrt(C); };
  const tof = (z) => {
    const yy = y(z);
    if (yy < 0) return -1;
    const [C, S] = stumpff(z);
    return ((yy / C) ** 1.5 * S + A * Math.sqrt(yy)) / Math.sqrt(GM);
  };
  let lo = -300, hi = 4 * Math.PI * Math.PI - 1e-6;
  if (tof(hi) < dt || tof(lo) > dt) return null;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (tof(mid) < dt) lo = mid; else hi = mid;
  }
  const yy = y((lo + hi) / 2);
  const f = 1 - yy / r1m, g = A * Math.sqrt(yy / GM), gd = 1 - yy / r2m;
  return { v1: mul(sub(r2, mul(r1, f)), 1 / g), v2: mul(sub(mul(r2, gd), r1), 1 / g) };
}
