'use strict';
/* Perigee: flying. The active craft is either integrated step by step (thrust, air, ground: "physics") or follows
 * its Kepler orbit exactly ("on rails", which is what lets time run fast). Every other craft is on rails or
 * sits on the ground. */

const DT = 0.02;                 // physics step, s
const KHEAT = 1.74e-4 * 6;       // Sutton-Graves constant, raised for the small planet
const ABLATE = 2.5e6;            // J taken away by each kg of ablator
const PART_TEMP = 1250;          // K: what a part without its own rating stands

// what the player asks for this frame: set by the UI, read by the flight step
const ctl = { rot: 0, throttle: null, dThrottle: 0, tx: 0, ty: 0 };
const debris = [];               // spent stages, drawn for a while then forgotten
const bursts = [];               // explosions, for the renderer
let flash = () => {};            // the UI replaces it with its message line

const vesselById = (id) => game.vessels.find((v) => v.id === id);
const activeVessel = () => vesselById(game.activeId);
const bodyOf = (v) => BODIES[v.body];

// ---------- frames ----------

// world offset of a point given in the craft's own frame (relative to its centre of mass)
function toWorld(v, lx, ly) {
  const c = Math.cos(v.heading), s = Math.sin(v.heading);
  // local y is along the heading, local x to its right
  return [lx * s + ly * c, -lx * c + ly * s];
}
function toLocal(v, w) {
  const c = Math.cos(v.heading), s = Math.sin(v.heading);
  return [w[0] * s - w[1] * c, w[0] * c + w[1] * s];
}
const spinVel = (b, r) => [-b.spin * r[1], b.spin * r[0]];

// bring a craft's position and velocity up to time t
function syncState(v, t) {
  const b = bodyOf(v);
  if (v.landed) {
    const L = v.landed;
    const th = lonAngle(b, L.lon, t);
    v.r = mul(fromAngle(th), b.R + terrainHeight(b, L.lon) + L.h);
    v.v = spinVel(b, v.r);
    v.heading = th + L.tilt;
    v.omega = 0;
  } else if (v.orbit && !v.orbit.degenerate) {
    const s = stateAt(v.orbit, t);
    v.r = s.r; v.v = s.v;
  }
}

function putOnRails(v, t) {
  v.orbit = orbitOf(bodyOf(v).GM, v.r, v.v, t);
  v.segs = null;
}

// leave a sphere of influence, or enter a moon's
function checkSOI(v, t) {
  const b = bodyOf(v);
  if (b.parent && len(v.r) > b.soi) {
    const m = bodyState(b, t);
    v.r = add(v.r, m.r); v.v = add(v.v, m.v); v.body = b.parent;
    if (v.orbit) putOnRails(v, t);
    if (v.id === game.activeId) flash('Left the sphere of influence of ' + b.name + '.');
    return true;
  }
  for (const m of MOONS) {
    if (m.parent !== b.id) continue;
    const s = bodyState(m, t);
    if (len(sub(v.r, s.r)) < m.soi) {
      v.r = sub(v.r, s.r); v.v = sub(v.v, s.v); v.body = m.id;
      if (v.orbit) putOnRails(v, t);
      if (v.id === game.activeId) flash('Entered the sphere of influence of ' + m.name + '.');
      return true;
    }
  }
  if (!b.parent && len(v.r) > LOST_R) { destroyVessel(v, v.name + ' has left the Vesper system.'); return true; }
  return false;
}

// ---------- what the craft is doing ----------

function litEngines(v) { return v.parts.map((p, i) => i).filter((i) => v.parts[i].lit); }

function needsPhysics(v) {
  const b = bodyOf(v);
  if (v.landed) return false;
  const alt = len(v.r) - b.R;
  if (b.atmo && alt < b.atmo.top) return true;
  if (v.parts.some((p) => p.lit && partDef(p.id).engine.solid && p.res.solid > 0)) return true;
  if (v.throttle > 0 && litEngines(v).length) return true;
  if (v.rcs && (v.tx || v.ty)) return true;
  const o = v.orbit || orbitOf(b.GM, v.r, v.v, game.t);
  if (o.degenerate) return true;
  // near the ground of an airless body, stay in physics so landings are exact
  return alt - surfaceGuess(b) < 2000 && o.pe < b.R + 20e3;
}

function canControl(v) {
  const c = vesselCmd(v);
  if (c.crew) return true;
  return c.probe && resTotal(v, 'power') > 0.01;
}

function vesselTorque(v) {
  if (resTotal(v, 'power') <= 0.01) return 0;
  let t = 0;
  for (const p of v.parts) { const d = partDef(p.id); if (d.torque && !d.dead) t += d.torque; }
  return t * 1000;
}

// how much the craft resists a crash: legs if lowered, else its sturdiest command part
function crashTolerance(v) {
  let tol = 6;
  for (const p of v.parts) {
    const d = partDef(p.id);
    if (d.legs && p.deployed) tol = Math.max(tol, d.crash);
    else if (d.cmd && d.crash) tol = Math.max(tol, Math.min(d.crash, 10));
  }
  return tol;
}

function situation(v) {
  const b = bodyOf(v);
  if (v.landed) return v.landed.water ? 'splashed' : 'landed';
  const alt = len(v.r) - b.R;
  if (b.atmo && alt < b.atmo.top) return alt < 18e3 ? 'flyingLow' : 'flyingHigh';
  const low = { vesper: 250e3, lumen: 60e3, cinder: 15e3 }[b.id];
  return alt < low ? 'spaceLow' : 'spaceHigh';
}

// ---------- one physics step of the active craft ----------

function physicsStep(v, dt, t) {
  const b = bodyOf(v);
  const mp = massProps(v);
  const m = mp.m;
  const ctrl = canControl(v);
  const alt = len(v.r) - b.R;
  const A = air(b, alt);
  let force = [0, 0];

  // engines
  let thrustN = 0;
  const sec = sectionsOf(v.parts);
  const fuel = sectionFuel(v.parts, sec);
  const drawFrom = {};
  for (const i of litEngines(v)) {
    const p = v.parts[i], d = partDef(p.id);
    const mdotMax = d.engine.thrust * 1000 / (d.engine.ispV * G0);
    let k;
    if (d.engine.solid) k = p.res.solid > 0 ? 1 : 0;
    else k = ctrl || vesselCmd(v).crew ? v.throttle : 0;
    if (!d.engine.solid && !((fuel[sec[i]] || 0) > 0)) k = 0;
    if (k <= 0) { p.flame = 0; continue; }
    const md = mdotMax * k;
    const F = md * ispAt(d, A.p) * G0;
    p.flame = k;
    const dir = toWorld(v, ...partUp(p));
    force = add(force, mul(dir, F));
    thrustN += F;
    if (d.engine.solid) p.res.solid = Math.max(0, p.res.solid - md * dt);
    else drawFrom[sec[i]] = (drawFrom[sec[i]] || 0) + md * dt;
  }
  for (const [S, kg] of Object.entries(drawFrom)) {
    const tanks = v.parts.filter((p, i) => sec[i] === +S && p.res.fuel > 0);
    const tot = tanks.reduce((s, p) => s + p.res.fuel, 0);
    for (const p of tanks) p.res.fuel = Math.max(0, p.res.fuel - kg * p.res.fuel / tot);
  }
  v.thrust = thrustN;
  v.thrustAcc = mul(force, 1 / m);

  // RCS: translation along the craft's own axes
  if (v.rcs && (v.tx || v.ty) && ctrl) {
    const blocks = v.parts.filter((p) => partDef(p.id).rcs);
    if (blocks.length && resTotal(v, 'mono') > 0) {
      const F = blocks.length * 1000 * 0.5;            // half the blocks face any one way
      const dir = norm(toWorld(v, v.tx, v.ty));
      force = add(force, mul(dir, F));
      resDraw(v, 'mono', F / (240 * G0) * dt);
      v.rcsPuff = 0.2;
    }
  }

  // air
  v.q = 0;
  if (A.rho > 0) {
    const vAir = sub(v.v, spinVel(b, v.r));
    const sp = len(vAir);
    const q = 0.5 * A.rho * sp * sp;
    v.q = q;
    let cda = 0;
    const cover = fairingCover(v.parts);
    v.parts.forEach((p, i) => {
      if (cover.covered.has(i)) return;     // under a fairing: its shell takes the air
      const d = partDef(p.id);
      // a fairing's drag grows with its shell's face
      if (cover.shells.has(i)) { cda += d.drag * (cover.shells.get(i).w / partW(p)) ** 2; return; }
      cda += d.drag != null ? d.drag : 0.08;
      if (d.chute && p.chute === 'open') cda += chuteArea(v, p, d, t);
      if (d.shield) cda += 0.9;
    });
    if (sp > 0.01) force = add(force, mul(vAir, -q * cda / sp));
    if (sp > 1) chuteSwing(v, mp, q, vAir, dt, t);
    heatStep(v, dt, A.rho, sp, vAir, cover);
    chuteStep(v, dt, sp, A.rho, dot(vAir, norm(v.r)) < -1, cover);   // armed chutes wait for the fall: never on the pad or the way up
    // aerodynamic turning: fins keep the nose into the wind, a shield-first capsule keeps its shield there
    if (sp > 1) aeroTorque(v, mp, q, vAir, dt, cover);
    // unfolded arrays break in strong wind
    for (const p of v.parts) if (partDef(p.id).deploy && p.deployed && q > 3000 && !partDef(p.id).drill) {
      p.deployed = false; p.broken = true; flash(partDef(p.id).name + ' torn off by the wind.');
    }
  } else { v.temp = Math.max(290, (v.temp || 290) - (v.temp - 290) * 0.02 * dt); v.heatFlux = 0; }

  // gravity and motion (velocity Verlet: the gravity half-steps keep orbits honest)
  const g = (r) => mul(r, -b.GM / len(r) ** 3);
  const af = mul(force, 1 / m);
  v.v = add(v.v, mul(add(g(v.r), af), dt / 2));
  v.r = add(v.r, mul(v.v, dt));
  v.v = add(v.v, mul(add(g(v.r), af), dt / 2));
  v.gforce = len(af) / G0;

  groundContact(v, mp, t);
}

function aeroTorque(v, mp, q, vAir, dt, cover) {
  const ext = extents(v, mp);
  const L = (ext.hi - ext.lo) / 2;
  const area = Math.PI * Math.max(...v.parts.map((p) => footprint(p)[0])) ** 2 / 4;
  const fins = v.parts.filter((p) => partDef(p.id).fins).length;
  const bottom = v.parts.reduce((a, p) => (p.y < a.y ? p : a), v.parts[0]);
  const capsuleOnly = partDef(bottom.id).shield && !cover.covered.has(v.parts.indexOf(bottom)) && !v.parts.some((p) => partDef(p.id).engine);
  let aoa = wrapPi(v.heading - angleOf(vAir));
  let k;
  if (capsuleOnly) { aoa = wrapPi(aoa - Math.PI); k = 0.6; }
  else k = fins * 0.25 - 0.08;
  const torque = -k * q * area * L * Math.sin(aoa);
  v.omega += torque / mp.I * dt;
  v.omega *= Math.exp(-dt * Math.min(2, q / 20000));     // air damps the spin
}

function heatStep(v, dt, rho, sp, vAir, cover) {
  const qf = KHEAT * Math.sqrt(rho / 0.5) * sp ** 3;       // W/m2 at the leading part
  v.heatFlux = qf;
  const aoa = Math.abs(wrapPi(v.heading - angleOf(vAir)));  // 0 nose first, pi tail first
  const tailFirst = aoa > Math.PI * 3 / 4;
  const sorted = [...v.parts].sort((a, b) => a.y - b.y);
  let lead = tailFirst ? sorted[0] : aoa < Math.PI / 4 ? sorted[sorted.length - 1] : null;
  // a part under a fairing is out of the heat: the shell takes it, over its whole width
  if (lead && cover.covered.has(v.parts.indexOf(lead))) lead = v.parts[cover.covered.get(v.parts.indexOf(lead))];
  const leadDef = lead ? partDef(lead.id) : null;
  const shell = lead && cover.shells.get(v.parts.indexOf(lead));
  const area = Math.PI * (shell ? shell.w : lead ? partW(lead) : 1.25) ** 2 / 4;
  let heat = qf * area * 0.5;
  if (leadDef && leadDef.shield && lead.res.ablator > 0) {
    const taken = heat * 0.92;
    lead.res.ablator = Math.max(0, lead.res.ablator - taken / ABLATE * dt);
    heat -= taken;
  }
  const mFront = lead ? partMassKg(lead) : 800;
  const C = 900 * Math.max(mFront, 300);
  const T = v.temp || 290;
  const cool = 0.8 * SIGMA * 4 * (T ** 4 - 290 ** 4);
  v.temp = T + (heat - cool) * dt / C;
  const limit = lead ? (leadDef.maxTemp || PART_TEMP) : Math.min(...v.parts.filter((p, i) => !cover.covered.has(i)).map((p) => partDef(p.id).maxTemp || PART_TEMP));
  v.tempLimit = limit;
  if (v.temp > limit) destroyVessel(v, v.name + ' burned up on the way down.', true);
}

// a parachute opens reefed (a thirtieth of its canopy), inflating over a few seconds, and blossoms fully 1,500 m above
// the ground
const CHUTE_INFLATE = 4;         // s from the pack opening to the reefed canopy full of air
const CHUTE_REEF = 0.03;         // the reefed canopy's share of the full one
const CHUTE_RHO = 0.14;          // kg/m3: thick enough air to open, about 12 km up on Vesper
function chuteArea(v, p, d, t) {
  const b = bodyOf(v);
  const agl = len(v.r) - b.R - terrainHeight(b, surfaceLon(b, v.r, t));
  if (agl > 1500 && !p.full) return d.chute.area * CHUTE_REEF * Math.min(1, (p.chuteT || 0) / CHUTE_INFLATE) ** 2;
  if (!p.full) { p.full = true; p.fullT = 0; }
  return d.chute.area * lerp(CHUTE_REEF, 1, Math.min(1, (p.fullT || 0) / 4));
}

// open canopies pull from where they are tied on, straight up the airflow: the craft swings round until those points
// hang above its centre of mass. The pull is very stiff, so the swing is eased towards that heading, not integrated.
function chuteSwing(v, mp, q, vAir, dt, t) {
  let ax = 0, ay = 0, A = 0;
  for (const p of v.parts) {
    const d = partDef(p.id);
    if (!d.chute || p.chute !== 'open') continue;
    const a = chuteArea(v, p, d, t), up = partUp(p), h = partH(p);
    ax += a * (p.x - mp.cx + up[0] * h / 2); ay += a * (p.y - mp.cy + up[1] * h / 2); A += a;
  }
  if (A <= 0) return;
  ax /= A; ay /= A;
  if (Math.hypot(ax, ay) < 0.05) return;
  // the heading that puts the tie point straight upwind of the centre of mass. A tie point below it would flip the
  // craft over and land it on its head (a claw holding a satellite above its parachutes): the swing only lines it up.
  const want = angleOf(mul(vAir, -1)) + Math.atan2(ax, Math.abs(ay));
  const k = Math.min(1, q * A / (mp.m * G0 * 0.5));      // a canopy still filling pulls weakly
  const err = wrapPi(want - v.heading);
  const rate = clamp(err * 2.5, -1.5, 1.5) * k;
  v.omega += (rate - v.omega) * (1 - Math.exp(-dt * 4 * k));
}

function chuteStep(v, dt, sp, rho, falling, cover) {
  for (const [i, p] of v.parts.entries()) {
    const d = partDef(p.id);
    if (!d.chute || cover.covered.has(i)) continue;     // a parachute under a fairing waits for it to go
    if (p.chute === 'armed' && falling && rho > CHUTE_RHO && sp < d.chute.safe) { p.chute = 'open'; p.chuteT = 0; flash('Parachute open.'); }
    if (p.chute === 'open') {
      p.chuteT = (p.chuteT || 0) + dt;
      if (p.full) p.fullT = (p.fullT || 0) + dt;
      if (sp > d.chute.safe * 1.25) { p.chute = 'cut'; flash('A parachute tore away.'); }
    }
  }
}

// ---------- the ground ----------

function lowestPoint(v, mp, up) {
  let lo = Infinity;
  for (const p of v.parts) {
    if (p.chute === 'open') continue;
    const [w, h] = footprint(p);
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const wp = toWorld(v, p.x - mp.cx + sx * w / 2, p.y - mp.cy + sy * h / 2);
      lo = Math.min(lo, dot(wp, up));
    }
  }
  return lo;
}

function groundContact(v, mp, t) {
  const b = bodyOf(v);
  const up = norm(v.r);
  const lon = surfaceLon(b, v.r, t);
  const ground = b.R + terrainHeight(b, lon);
  const low = lowestPoint(v, mp, up);
  const clearance = len(v.r) + low - ground;
  v.clearance = clearance;
  if (clearance > 0) return;
  const vs = sub(v.v, spinVel(b, v.r));
  const speed = len(vs);
  const water = isWater(b, lon);
  const tilt = wrapPi(v.heading - angleOf(up));
  const tol = crashTolerance(v) * (water ? 1.6 : 1);
  if (speed > tol || (Math.abs(tilt) > 0.6 && !water)) {
    destroyVessel(v, v.name + (water ? ' hit the sea' : ' crashed') + ' at ' + speed.toFixed(1) + ' m/s.', true);
    return;
  }
  // settle: upright, resting on the ground
  v.heading = angleOf(up);
  const low2 = lowestPoint(v, mp, up);
  v.landed = { lon, h: -low2, tilt: 0, water };
  v.orbit = null;
  v.omega = 0;
  syncState(v, t);
  flash(water ? 'Splashdown on ' + b.name + '.' : 'Landed on ' + b.name + ' (' + biome(b, lon) + ').');
  onEvent('landed', v);
}

// a landed craft lifts off when its engines beat its weight
function landedStep(v, dt, t) {
  const b = bodyOf(v);
  syncState(v, t);
  const mp = massProps(v);
  let F = 0;
  const sec = sectionsOf(v.parts), fuel = sectionFuel(v.parts, sec);
  const ctrl = canControl(v);
  for (const i of litEngines(v)) {
    const p = v.parts[i], d = partDef(p.id);
    if (d.engine.solid ? p.res.solid > 0 : (fuel[sec[i]] || 0) > 0 && ctrl) {
      F += d.engine.thrust * 1000 * (d.engine.solid ? 1 : v.throttle) * ispAt(d, air(b, 0).p) / d.engine.ispV;
    }
  }
  const g = b.GM / len(v.r) ** 2;
  if (F > mp.m * g * 1.02) {
    v.landed = null;
    v.orbit = null;
    v.r = add(v.r, mul(norm(v.r), 0.05));
    flash('Lift-off!');
    return false;
  }
  // rocking on the pad is not modelled: the craft stands until it leaves
  for (const p of v.parts) p.flame = 0;
  for (const i of litEngines(v)) {
    const p = v.parts[i], d = partDef(p.id);
    if (d.engine.solid && p.res.solid > 0) { p.flame = 1; p.res.solid -= d.engine.thrust * 1000 / (d.engine.ispV * G0) * dt; }
  }
  return true;
}

// ---------- attitude ----------

function attitudeStep(v, dt, target) {
  const mp = massProps(v);
  const ctrl = canControl(v);
  let torque = ctrl ? vesselTorque(v) : 0;
  if (v.rcs && ctrl && resTotal(v, 'mono') > 0) {
    const n = v.parts.filter((p) => partDef(p.id).rcs).length;
    torque += n * 1000 * 0.5 * Math.max(1, extents(v, mp).hi);
  }
  if (v.thrust > 0 && ctrl) torque += v.thrust * 0.04 * Math.max(1, -extents(v, mp).lo);
  const amax = torque / mp.I;
  v.alphaMax = amax;
  let used = 0;
  if (ctrl && ctl.rot && v.id === game.activeId) {
    v.omega += -ctl.rot * amax * dt;
    used = 1;
  } else if (ctrl && target != null) {
    const err = wrapPi(target - v.heading);
    const want = Math.sign(err) * Math.min(Math.sqrt(2 * amax * 0.7 * Math.abs(err)), 1.2);
    const dw = clamp(want - v.omega, -amax * dt, amax * dt);
    v.omega += dw;
    used = Math.abs(dw) / (amax * dt + 1e-9);
  } else if (ctrl && v.sas) {
    const dw = clamp(-v.omega, -amax * dt, amax * dt);
    v.omega += dw;
    used = Math.abs(dw) / (amax * dt + 1e-9);
  }
  v.omega = clamp(v.omega, -3, 3);
  v.heading = wrapPi(v.heading + v.omega * dt);
  // wheels drink charge while they work
  let use = 0;
  for (const p of v.parts) { const d = partDef(p.id); if (d.wheelUse) use += d.wheelUse; }
  resDraw(v, 'power', use * used * dt);
}

// where SAS wants the nose, from its mode
function sasHeading(v, t) {
  const b = bodyOf(v);
  const inAir = b.atmo && len(v.r) - b.R < b.atmo.top;
  const vel = inAir || v.landed || len(v.r) - b.R < 30e3 ? sub(v.v, spinVel(b, v.r)) : v.v;
  switch (v.sasMode) {
    case 'pro': return angleOf(vel);
    case 'retro': return angleOf(vel) + Math.PI;
    case 'radOut': return angleOf(v.r);
    case 'radIn': return angleOf(v.r) + Math.PI;
    case 'target': case 'antiTarget': {
      const T = vesselById(v.target);
      if (!T || T.body !== v.body) return null;
      const d = sub(T.r, v.r);
      return angleOf(d) + (v.sasMode === 'antiTarget' ? Math.PI : 0);
    }
    case 'node': {
      const n = v.nodes[0];
      if (!n) return null;
      return angleOf(nodeDv(v, n));
    }
    default: return null;
  }
}

// ---------- the ship's systems: power, mining, labs ----------

function systemsStep(v, dt, t) {
  const b = bodyOf(v);
  const shadow = inShadow(b, v.r, t);
  const sun = sunDir(t);
  let gen = 0, use = 0;
  const cover = fairingCover(v.parts);
  for (const [i, p] of v.parts.entries()) {
    const d = partDef(p.id);
    if (d.solar && !shadow && !p.broken && !cover.covered.has(i)) {
      if (d.fixed) {
        // a flat panel faces sideways, away from the part it sits on
        const n = norm(toWorld(v, p.flip ? -1 : 1, 0));
        gen += d.solar * Math.max(0, dot(n, sun)) + d.solar * 0.15 * Math.max(0, -dot(n, sun));
      } else if (p.deployed) gen += d.solar;
    }
    if (d.rtg) gen += d.rtg;
    if (d.use) use += d.use;
    if (d.lab && p.labOn) use += d.lab.use;
  }
  const cap = resCap(v, 'power');
  const have = resTotal(v, 'power');
  // fuel cells top the batteries up
  if (have < cap * 0.25) {
    for (const p of v.parts) {
      const fc = partDef(p.id).fuelcell;
      if (fc && resDraw(v, 'fuel', fc.burn * dt) > 0) gen += fc.kw;
    }
  }
  v.powerNet = gen - use;
  if (gen > use) resFill(v, 'power', (gen - use) * dt);
  else resDraw(v, 'power', (use - gen) * dt);

  miningStep(v, dt, t);
  // a lab turns the data it holds into science, slowly
  for (const p of v.parts) {
    const d = partDef(p.id);
    if (!d.lab || !p.labOn) continue;
    const data = v.data.filter((x) => !x.sample).reduce((s, x) => s + x.value, 0);
    if (data <= 0 || resTotal(v, 'power') < d.lab.use * dt) continue;
    const gain = data * d.lab.rate * dt / 3600;
    p.labSci = (p.labSci || 0) + gain;
    if (p.labSci >= 1) { const k = Math.floor(p.labSci); p.labSci -= k; game.science += k; v.labTotal = (v.labTotal || 0) + k; }
  }
}

function oreAbundance(v, t) {
  const b = bodyOf(v);
  if (v.parts.some((p) => partDef(p.id).rock)) return 1.2;
  if (!v.landed) return 0;
  if (v.landed.water) return 0;
  const bi = biome(b, v.landed.lon);
  if (b.id === 'vesper') return 0.15;
  if (b.id === 'cinder') return 2;
  return { Maria: 1.5, Highlands: 0.6, 'Great Crater': 2.2 }[bi] || 1;
}

function miningStep(v, dt, t) {
  const ab = oreAbundance(v, t);
  for (const p of v.parts) {
    const d = partDef(p.id);
    if (d.drill && p.deployed && ab > 0) {
      const need = d.drill.use * dt;
      if (resTotal(v, 'power') < need) { v.drillNote = 'no charge'; continue; }
      let ore = d.drill.rate * ab * dt;
      const rock = v.parts.find((q) => partDef(q.id).rock);
      if (rock) ore = Math.min(ore, rock.res.ore || 0);
      const put = resFill(v, 'ore', ore);
      if (rock) rock.res.ore -= put;
      if (put > 0) { v.oreFrom = v.oreFrom || {}; const k = rock ? 'asteroid' : v.body; v.oreFrom[k] = (v.oreFrom[k] || 0) + put; }
      if (put > 0) resDraw(v, 'power', need);
      v.drillNote = put > 0 ? 'drilling' : 'ore tanks full';
    }
    if (d.isru && p.isruOn) {
      const need = d.isru.use * dt;
      if (resTotal(v, 'power') < need) { v.isruNote = 'no charge'; continue; }
      const ore = Math.min(resTotal(v, 'ore'), d.isru.rate / 0.8 * dt);
      const made = resFill(v, 'fuel', ore * 0.8);
      if (made > 0) { resDraw(v, 'ore', made / 0.8); resDraw(v, 'power', need); onEvent('refined', v, made); }
      v.isruNote = made > 0 ? 'refining' : resTotal(v, 'ore') <= 0 ? 'no ore' : 'tanks full';
    }
  }
}

// ---------- staging, splitting, docking ----------

function stage(v, t) {
  const st = stagesOf(v)[0];
  if (!st) return;
  for (const i of st.ignite) { v.parts[i].lit = true; }
  if (st.ignite.length && v.throttle === 0 && st.ignite.some((i) => !partDef(v.parts[i].id).engine.solid)) v.throttle = 1;
  for (const i of st.chutes) v.parts[i].chute = 'armed';
  if (st.chutes.length) flash('Parachutes armed: they open when falling below 250 m/s, in the thick air under about 12 km.');
  // each cut renumbers the parts: mark the decouplers first, then find each again
  st.decouple.forEach((i, k) => { v.parts[i].cutNow = k + 1; });
  for (let k = 1; k <= st.decouple.length; k++) {
    const i = v.parts.findIndex((p) => p.cutNow === k);
    if (i >= 0) { v.parts[i].cutNow = 0; separate(v, i, t, 1.5); }
  }
  sound('stage');
}

// cut part i (and what hangs from it) away from craft v; returns v
function separate(v, i, t, push) {
  if (partDef(v.parts[i].id).fairing) return dropFairing(v, i, t);
  const mpOld = massProps(v);
  const p = v.parts[i];
  const [kept, cut] = splitParts(v.parts, i);
  if (!kept.length || !cut.length) return v;
  // the decoupler goes with what it drops
  const other = { id: 'v' + nextVesselId++, name: v.name, parts: cut, body: v.body, heading: v.heading, omega: v.omega,
    throttle: 0, sas: false, rcs: false, nodes: [], data: [], temp: v.temp, kind: 'craft', launched: v.launched };
  v.parts = kept;
  const mpA = massProps(v), mpB = massProps(other);
  const posA = add(v.r, toWorld(v, mpA.cx - mpOld.cx, mpA.cy - mpOld.cy));
  const posB = add(v.r, toWorld(v, mpB.cx - mpOld.cx, mpB.cy - mpOld.cy));
  // push them apart along the line between their centres, keeping the momentum
  const axis = norm(sub(posB, posA));
  const mA = mpA.m, mB = mpB.m;
  const vA = sub(v.v, mul(axis, push * mB / (mA + mB)));
  const vB = add(v.v, mul(axis, push * mA / (mA + mB)));
  other.r = posB; other.v = vB;
  v.r = posA; v.v = vA;
  for (const q of v.parts) if (q.dockedTo != null && q.dockedTo >= v.parts.length) q.dockedTo = null;
  v.orbit = null;
  const cmd = vesselCmd(other);
  if (cmd.any && !other.parts.every((q) => partDef(q.id).dead)) {
    other.name = nameForSplit(v, other);
    if (v.landed) { other.landed = { ...v.landed }; }
    else putOnRails(other, t);
    game.vessels.push(other);
    onEvent('released', other);
    flash(other.name + ' is now a craft of its own.');
  } else {
    debris.push({ ...other, life: 40 });
  }
  if (v.landed) syncState(v, t);
  return v;
}

// a fairing comes off in two halves, thrown out sideways; returns v
function dropFairing(v, i, t) {
  const F = v.parts[i], sh = fairingCover(v.parts).shells.get(i);
  const mpOld = massProps(v), r0 = v.r;     // the halves are placed from where the whole craft was
  v.parts = splitParts(v.parts, i)[0];
  const mpNew = massProps(v);
  v.r = add(v.r, toWorld(v, mpNew.cx - mpOld.cx, mpNew.cy - mpOld.cy));
  const h = F.y + partH(F) / 2 - sh.lo;
  for (const side of [-1, 1]) {
    const half = { id: F.id, x: 0, y: 0, rot: 0, flip: side > 0, parent: -1, node: null, res: {}, half: side,
      w: sh.w / 2, h, nose: partH(F), m: partDef(F.id).mass / 2 };
    const at = toWorld(v, F.x + side * sh.w / 4 - mpOld.cx, sh.lo + h / 2 - mpOld.cy);
    debris.push({ id: 'v' + nextVesselId++, name: v.name, parts: [half], body: v.body, heading: v.heading, omega: -side * 0.5,
      throttle: 0, nodes: [], data: [], temp: v.temp, kind: 'craft', r: add(r0, at), v: add(v.v, toWorld(v, side * 3, 0)), life: 40 });
  }
  v.orbit = null;
  if (v.landed) syncState(v, t);
  flash('Fairing dropped.');
  return v;
}

function nameForSplit(v, o) {
  const pay = o.parts.find((p) => partDef(p.id).payload);
  if (pay) return partDef(pay.id).name;
  const base = v.name.replace(/ (Probe|Lander|Module)( \d+)?$/, '');
  const kind = o.parts.some((p) => partDef(p.id).hab) ? 'Module' : o.parts.some((p) => partDef(p.id).legs) ? 'Lander' : 'Probe';
  let n = 1, name = base + ' ' + kind;
  while (game.vessels.some((x) => x.name === name)) name = base + ' ' + kind + ' ' + ++n;
  return name;
}

// a port's face in the world: where it is and which way it looks
function portFace(v, p, mp) {
  const up = partUp(p);
  const [w, h] = [partW(p), partH(p)];
  const lx = p.x - mp.cx + up[0] * h / 2, ly = p.y - mp.cy + up[1] * h / 2;
  return { pos: add(v.r, toWorld(v, lx, ly)), dir: norm(toWorld(v, up[0], up[1])) };
}

// try to dock or grab: called every physics step when another craft is near
function dockingCheck(v, t) {
  const ports = v.parts.map((p, i) => i).filter((i) => {
    const d = partDef(v.parts[i].id);
    return (d.port || d.claw) && v.parts[i].dockedTo == null;
  });
  if (!ports.length) return;
  const mpA = massProps(v);
  for (const o of game.vessels) {
    if (o === v || o.body !== v.body || o.landed) continue;
    syncState(o, t);
    const d = len(sub(o.r, v.r));
    if (d > 60) continue;
    const mpB = massProps(o);
    const rel = len(sub(o.v, v.v));
    for (const i of ports) {
      const fa = portFace(v, v.parts[i], mpA);
      const da = partDef(v.parts[i].id);
      if (da.claw) {
        // a claw holds whatever it touches
        for (let j = 0; j < o.parts.length; j++) {
          const q = o.parts[j];
          const c = add(o.r, toWorld(o, q.x - mpB.cx, q.y - mpB.cy));
          const reach = Math.max(partW(q), partH(q)) / 2 + 0.4;
          if (len(sub(fa.pos, c)) < reach && dot(fa.dir, sub(c, fa.pos)) > -0.2) {
            if (rel > 0.8) { if (!v.bumpT || t - v.bumpT > 2) { flash('Too fast to grab: ' + rel.toFixed(2) + ' m/s.'); v.bumpT = t; } continue; }
            joinVessels(v, i, o, j, t, false);
            return;
          }
        }
        continue;
      }
      for (let j = 0; j < o.parts.length; j++) {
        if (!partDef(o.parts[j].id).port || o.parts[j].dockedTo != null) continue;
        const fb = portFace(o, o.parts[j], mpB);
        const gap = len(sub(fa.pos, fb.pos));
        const facing = -dot(fa.dir, fb.dir);
        if (gap < 0.6 && facing > Math.cos(0.3)) {
          if (rel > 0.6) { if (!v.bumpT || t - v.bumpT > 2) { flash('Bumped: ' + rel.toFixed(2) + ' m/s is too fast to dock.'); v.bumpT = t; } continue; }
          joinVessels(v, i, o, j, t, true);
          return;
        }
      }
    }
  }
}

// craft o joins craft v: o's part j fixes to v's part i
function joinVessels(v, i, o, j, t, snap) {
  const mpA = massProps(v), mpB = massProps(o);
  const total = mpA.m + mpB.m;
  // o's parts into v's frame
  const dh = o.heading - v.heading;
  const parts = o.parts.map((p) => ({ ...p, res: { ...p.res } }));
  if (o.kind === 'asteroid' || o.kind === 'derelict') {
    for (const p of parts) p.origin = { id: o.id, kind: o.kind, name: o.name, contract: o.contract };
  }
  for (const p of parts) {
    const w = add(sub(o.r, v.r), toWorld(o, p.x - mpB.cx, p.y - mpB.cy));
    const l = toLocal(v, w);
    p.x = l[0] + mpA.cx; p.y = l[1] + mpA.cy;
    p.rot = wrapPi(p.rot + dh);
  }
  if (snap) {
    // turn and slide o's parts so the two faces meet exactly
    const pa = v.parts[i], pb = parts[j];
    const ua = partUp(pa);
    const want = angleOf(ua) + Math.PI, have = angleOf(partUp(pb));
    const turn = wrapPi(want - have);
    const fbx = pb.x + partUp(pb)[0] * partH(pb) / 2, fby = pb.y + partUp(pb)[1] * partH(pb) / 2;
    const c = Math.cos(turn), s = Math.sin(turn);
    for (const p of parts) {
      const dx = p.x - fbx, dy = p.y - fby;
      p.x = fbx + dx * c - dy * s; p.y = fby + dx * s + dy * c;
      p.rot = wrapPi(p.rot + turn);
      if (Math.abs(p.rot) < 1e-6) p.rot = 0;
    }
    const fax = pa.x + ua[0] * partH(pa) / 2, fay = pa.y + ua[1] * partH(pa) / 2;
    const pb2 = parts[j];
    const fx = pb2.x + partUp(pb2)[0] * partH(pb2) / 2, fy = pb2.y + partUp(pb2)[1] * partH(pb2) / 2;
    for (const p of parts) { p.x += fax - fx; p.y += fay - fy; }
  }
  reroot(parts, j);
  const base = v.parts.length;
  for (const p of parts) {
    if (p.parent >= 0) p.parent += base;
    if (p.dockedTo != null) p.dockedTo += base;
  }
  parts[j].parent = i; parts[j].node = 'dock'; parts[j].dockedTo = i;
  v.parts[i].dockedTo = base + j;
  const comOld = [mpA.cx, mpA.cy];
  v.parts = v.parts.concat(parts);
  const mpN = massProps(v);
  v.r = add(v.r, toWorld(v, mpN.cx - comOld[0], mpN.cy - comOld[1]));
  v.v = mul(add(mul(v.v, mpA.m), mul(o.v, mpB.m)), 1 / total);
  v.omega = (v.omega * mpA.m + (o.omega || 0) * mpB.m) / total * 0.3;
  v.data = v.data.concat(o.data || []);
  for (const [k, x] of Object.entries(o.oreFrom || {})) { v.oreFrom = v.oreFrom || {}; v.oreFrom[k] = (v.oreFrom[k] || 0) + x; }
  // the heavier keeps its name: a ferry docking to a station becomes part of the station
  if (mpB.m > mpA.m && o.kind === 'craft') {
    v.id = o.id; v.name = o.name; v.isStation = o.isStation; v.launched = o.launched;
    game.activeId = v.id;
  }
  game.vessels = game.vessels.filter((x) => x !== o);
  if (v.target === o.id) v.target = null;
  v.orbit = null;
  sound('dock');
  flash((snap ? 'Docked with ' : 'Grabbed ') + o.name + '.');
  onEvent('docked', v, o);
}

// undock at a port (or let go with a claw): the side that docked to it leaves
function undock(v, i, t) {
  const p = v.parts[i];
  if (p.dockedTo == null) return;
  const q = v.parts[p.dockedTo];
  // the child side is the one whose parent is the other
  const child = q.parent === i ? p.dockedTo : i;
  const other = v.parts[child].dockedTo;
  v.parts[child].dockedTo = null;
  v.parts[other].dockedTo = null;
  const before = game.vessels.length;
  separate(v, child, t, 0.4);
  const o = game.vessels.length > before ? game.vessels[game.vessels.length - 1] : null;
  if (o) {
    // an asteroid or an old satellite let go becomes itself again
    const from = o.parts[0].origin;
    if (from && o.parts.every((q2) => q2.origin && q2.origin.id === from.id)) {
      o.kind = from.kind; o.name = from.name; o.contract = from.contract; o.id = from.id;
    }
    flash('Undocked: ' + o.name + '.');
  }
  sound('stage');
}

function destroyVessel(v, why, boom) {
  if (boom) bursts.push({ body: v.body, r: v.r.slice(), t: 0, size: Math.sqrt(massProps(v).m) / 6 });
  game.vessels = game.vessels.filter((x) => x !== v);
  v.dead = true;
  flash(why);
  if (boom) sound('boom');
  onEvent('lost', v, why);
}

// ---------- maneuver nodes ----------

// the world-frame velocity change a node asks for, from its prograde and radial parts at the node's point
function nodeFrame(o, t) {
  const s = stateAt(o, t);
  const pro = norm(s.v);
  const rad = norm(sub(norm(s.r), mul(pro, dot(norm(s.r), pro))));
  return { s, pro, rad };
}
// the craft's acceleration at full throttle now, m/s2
function maxAccel(v) {
  const mp = massProps(v);
  const b = bodyOf(v);
  const p = air(b, len(v.r) - b.R).p;
  let F = 0;
  const sec = sectionsOf(v.parts), fuel = sectionFuel(v.parts, sec);
  for (const i of litEngines(v)) {
    const d = partDef(v.parts[i].id);
    if (d.engine.solid ? v.parts[i].res.solid > 0 : (fuel[sec[i]] || 0) > 0) F += d.engine.thrust * 1000 * ispAt(d, p) / d.engine.ispV;
  }
  if (F === 0) {
    // nothing lit: what the next stage would give
    const st = stagesOf(v)[0];
    if (st) for (const i of st.ignite) { const d = partDef(v.parts[i].id); F += d.engine.thrust * 1000 * ispAt(d, p) / d.engine.ispV; }
  }
  return F / mp.m;
}

// how long a burn of dv takes with the engines now lit (rocket equation, constant thrust)
function burnTime(v, dv) {
  const mp = massProps(v);
  const a = maxAccel(v);
  if (a <= 0) return Infinity;
  const F = a * mp.m;
  let isp = 0, n = 0;
  for (const i of litEngines(v)) { isp += partDef(v.parts[i].id).engine.ispV; n++; }
  isp = n ? isp / n : 300;
  const mdot = F / (isp * G0);
  const m1 = mp.m / Math.exp(dv / (isp * G0));
  return (mp.m - m1) / mdot;
}
