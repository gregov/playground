'use strict';
/* Perigee: the flight computer. Planners work out maneuver nodes (when, and how much prograde and radial);
 * programs fly: the ascent, node burns, landings, the final approach and docking. The player can take the stick
 * at any time: the computer then steps back until asked again. */

// ---------- the planned path: coast, then each node in turn ----------

/* Recomputes v.plan: a list of segment lists, plan[0] the coast from now, plan[k] the path after node k.
 * Each node gets its frame: the body, its point and its prograde and radial directions there. */
function planPath(v, t) {
  v.plan = [];
  if (v.landed || !v.r) return v.plan;
  let body = bodyOf(v), r = v.r, vel = v.v, t0 = t;
  v.nodes = v.nodes.filter((n) => n.t > t - 1 || n.dvw);
  for (let k = 0; k <= v.nodes.length; k++) {
    const n = v.nodes[k];
    const segs = predict(body, r, vel, t0, n ? n.t - t0 + 1 : 0, 5);
    if (!n) { v.plan.push(segs); break; }
    let seg = segs.find((s) => s.t0 <= n.t && n.t <= s.t1 && s.end !== 'impact');
    if (!seg) seg = segs[segs.length - 1];
    const cut = segs.indexOf(seg);
    const shown = segs.slice(0, cut + 1).map((s) => ({ ...s }));
    shown[shown.length - 1].t1 = Math.min(seg.t1, n.t);
    shown[shown.length - 1].end = 'node';
    v.plan.push(shown);
    if (seg.orbit.degenerate || n.t > seg.t1 + 1) { n.frame = null; break; }
    const f = nodeFrame(seg.orbit, n.t);
    n.frame = { body: seg.body.id, r: f.s.r, v: f.s.v, pro: f.pro, rad: f.rad };
    const dv = n.dvw || add(mul(f.pro, n.pro), mul(f.rad, n.rad));
    body = seg.body; r = f.s.r; vel = add(f.s.v, dv); t0 = n.t;
  }
  return v.plan;
}

function nodeDv(v, n) {
  if (n.dvw) return n.dvw;
  if (!n.frame) return [0, 0];
  return add(mul(n.frame.pro, n.pro), mul(n.frame.rad, n.rad));
}

// where the craft will be at time t, coasting (and through its nodes, if after them)
function stateOnPlan(v, t) {
  for (const segs of v.plan || []) {
    for (const s of segs) {
      if (t >= s.t0 && t <= s.t1 + 1e-6 && !s.orbit.degenerate) {
        const st = stateAt(s.orbit, t);
        return { body: s.body, r: st.r, v: st.v };
      }
    }
  }
  return null;
}

function addNode(v, t, pro, rad) {
  const n = { t, pro, rad, id: Math.random().toString(36).slice(2, 7) };
  v.nodes.push(n);
  v.nodes.sort((a, b) => a.t - b.t);
  return n;
}

// ---------- planners ----------

function needOrbit(v) {
  if (v.landed) return 'Not while landed.';
  if (!v.orbit || v.orbit.degenerate) return 'Coast first: the computer needs a clean orbit.';
  return null;
}

function planCircularize(v, t, at) {
  const err = needOrbit(v); if (err) return err;
  const o = v.orbit;
  if (at === 'ap' && o.e >= 1) return 'No apoapsis: the craft is escaping.';
  const tn = timeOfNu(o, at === 'ap' ? Math.PI : 0, t + 1);
  if (tn == null) return 'That point is behind us.';
  const s = stateAt(o, tn);
  addNode(v, tn, Math.sqrt(o.GM / len(s.r)) - len(s.v), 0);
  return null;
}

// a Hohmann change to a circular orbit at altitude alt
function planAltitude(v, t, alt) {
  const err = needOrbit(v); if (err) return err;
  const o = v.orbit, b = bodyOf(v);
  const rt = b.R + alt;
  if (o.e >= 1) return 'Capture first: the orbit is open.';
  const raise = rt > o.a;
  const tn = timeOfNu(o, raise ? 0 : Math.PI, t + 1);
  const s = stateAt(o, tn);
  const r0 = len(s.r);
  const at = (r0 + rt) / 2;
  const v1 = Math.sqrt(o.GM * (2 / r0 - 1 / at));
  addNode(v, tn, v1 - len(s.v), 0);
  if (Math.abs(rt - r0) > 500) {
    const v2 = Math.sqrt(o.GM * (2 / rt - 1 / at));
    addNode(v, tn + Math.PI * Math.sqrt(at ** 3 / o.GM), Math.sqrt(o.GM / rt) - v2, 0);
  }
  return null;
}

// the encounter a trial burn would give: the segment inside moon m, or null
function trialEncounter(v, t, tn, dvPro, m) {
  const o = v.orbit;
  const s = stateAt(o, tn);
  const vel = add(s.v, mul(norm(s.v), dvPro));
  const segs = predict(bodyOf(v), s.r, vel, tn, 0, 2);
  return segs.find((g) => g.body === m) || null;
}

const captureAlt = (m) => ({ lumen: 40e3, cinder: 8e3, vesper: 90e3 }[m.id] || m.R * 0.2);

// go to a moon of the body the craft orbits: depart on a Hohmann arc, tuned to pass the moon at a chosen height,
// then brake into orbit there
function planMoonTransfer(v, t, moonId) {
  const err = needOrbit(v); if (err) return err;
  const m = BODIES[moonId], b = bodyOf(v), o = v.orbit;
  if (m.parent !== b.id) return m.name + ' does not orbit ' + b.name + '.';
  if (o.e > 0.3) return 'Circularize first.';
  const r0 = o.a, at = (r0 + m.a) / 2;
  const tof = Math.PI * Math.sqrt(at ** 3 / b.GM);
  const wantAlt = captureAlt(m);
  // departure: the moon is half a turn ahead of us when we arrive
  const ang = (tt) => wrapPi(m.phase0 + m.n * (tt + tof) - (angleOf(stateAt(o, tt).r) + Math.PI * o.dir));
  const step = o.period / 120;
  let best = null;
  for (let tt = t + 60; tt < t + 60 + Math.max(o.period * 3, 2 * Math.PI / Math.abs(m.n - o.n * o.dir) * 1.05); tt += step) {
    const a1 = ang(tt), a2 = ang(tt + step);
    if (Math.abs(a1) < 1 && Math.sign(a1) !== Math.sign(a2)) {
      let lo = tt, hi = tt + step;
      for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (Math.sign(ang(mid)) === Math.sign(a1)) lo = mid; else hi = mid; }
      best = lo; break;
    }
  }
  if (best == null) return 'No transfer window found.';
  const s0 = stateAt(o, best);
  const dv0 = Math.sqrt(b.GM * (2 / len(s0.r) - 1 / at)) - len(s0.v);
  // tune departure time and burn size so the moon is passed at the chosen height, turning our way round it.
  // The signed periapsis runs smoothly through the moon's centre: (pe on our side) - R, or -(pe) - R beyond.
  const miss = (dt, ddv) => {
    const e = trialEncounter(v, t, best + dt, dv0 + ddv, m);
    if (!e || e.orbit.degenerate) return Infinity;
    const signed = (e.orbit.dir === o.dir ? e.orbit.pe : -e.orbit.pe) - m.R;
    return Math.abs(signed - wantAlt) + Math.abs(ddv) * 50;
  };
  let x = [0, 0], fx = miss(0, 0);
  if (!isFinite(fx)) {
    // no encounter yet: look around for one
    for (const ddv of [5, -5, 10, -10, 20, -20, 40]) { const f = miss(0, ddv); if (f < fx) { fx = f; x = [0, ddv]; } }
  }
  if (!isFinite(fx)) return 'The burn misses ' + m.name + '. Try from a rounder orbit.';
  const stp = [o.period / 100, 8];
  for (let it = 0; it < 120 && (stp[0] > 0.02 || stp[1] > 0.01); it++) {
    let moved = false;
    for (const k of [0, 1]) for (const sg of [1, -1]) {
      const y = x.slice(); y[k] += sg * stp[k];
      const fy = miss(y[0], y[1]);
      if (fy < fx) { x = y; fx = fy; moved = true; }
    }
    if (!moved) { stp[0] /= 2; stp[1] /= 2; }
  }
  const t1 = best + x[0];
  if (t1 < t + 10) return 'The window is now: no time to turn. Try again in an orbit.';
  addNode(v, t1, dv0 + x[1], 0);
  planPath(v, t);
  // brake at the moon's periapsis
  const seg = v.plan[v.plan.length - 1].find((g) => g.body === m);
  if (seg && !seg.orbit.degenerate && seg.orbit.pe > m.R) {
    const tp = timeOfNu(seg.orbit, 0, seg.t0);
    if (tp != null && tp < seg.t1) {
      const sp = stateAt(seg.orbit, tp);
      const n = addNode(v, tp, Math.sqrt(m.GM / len(sp.r)) - len(sp.v), 0);
      n.capture = m.id;
    }
  }
  return null;
}

// after the transfer burn the path has moved a little: brake where the periapsis really is
function replanCapture(v, t) {
  const n = v.nodes.find((x) => x.capture);
  if (!n) return;
  const b = bodyOf(v);
  const segs = predict(b, v.r, v.v, t, 0, 3);
  const seg = segs.find((g) => g.body.id === n.capture);
  if (!seg || seg.orbit.degenerate || seg.orbit.pe < seg.body.R) return;
  const tp = seg.body.id === v.body ? timeOfNu(seg.orbit, 0, t + 1) : timeOfNu(seg.orbit, 0, seg.t0);
  if (tp == null) return;
  const sp = stateAt(seg.orbit, tp);
  n.t = tp; n.pro = Math.sqrt(seg.body.GM / len(sp.r)) - len(sp.v); n.rad = 0;
  v.nodes.sort((a, c) => a.t - c.t);
  planPath(v, t);
}

// a small burn a minute from now that brings the moon's periapsis back to the height wanted
function planCorrection(v, t, moonId) {
  const m = BODIES[moonId], b = bodyOf(v);
  if (m.parent !== b.id) return false;
  const o = orbitOf(b.GM, v.r, v.v, t);
  if (o.degenerate) return false;
  const tc = t + 60;
  const s = stateAt(o, tc);
  const pro = norm(s.v), rad = norm(sub(norm(s.r), mul(pro, dot(norm(s.r), pro))));
  const want = captureAlt(m);
  const miss = (dp, dr) => {
    const segs = predict(b, s.r, add(s.v, add(mul(pro, dp), mul(rad, dr))), tc, 0, 2);
    const e = segs.find((g) => g.body === m);
    if (!e || e.orbit.degenerate) return Infinity;
    const signed = (e.orbit.dir === o.dir ? e.orbit.pe : -e.orbit.pe) - m.R;
    return Math.abs(signed - want) + (Math.abs(dp) + Math.abs(dr)) * 200;
  };
  const f0 = miss(0, 0);
  let x = [0, 0], fx = f0;
  const stp = [2, 2];
  for (let it = 0; it < 200 && stp[0] > 0.002; it++) {
    let moved = false;
    for (const k of [0, 1]) for (const sg of [1, -1]) {
      const y = x.slice(); y[k] += sg * stp[k];
      const fy = miss(y[0], y[1]);
      if (fy < fx) { x = y; fx = fy; moved = true; }
    }
    if (!moved) { stp[0] /= 2; stp[1] /= 2; }
  }
  if (!(f0 - fx > 5000) || Math.hypot(x[0], x[1]) < 0.05) return false;
  const n = addNode(v, tc, x[0], x[1]);
  n.correction = true;
  planPath(v, t);
  return true;
}

// leave a moon for its planet, to a periapsis at altitude peAlt there
function planReturn(v, t, peAlt) {
  const err = needOrbit(v); if (err) return err;
  const m = bodyOf(v);
  if (!m.parent) return 'Already round ' + m.name + '.';
  const P = BODIES[m.parent], o = v.orbit;
  if (o.e >= 1) return 'Already escaping.';
  const rp = P.R + peAlt;
  const vMoon = m.a * Math.abs(m.n);
  const vAp = Math.sqrt(P.GM * (2 / m.a - 2 / (m.a + rp)));
  const vinf = vMoon - vAp;
  const r0 = o.a;
  const vBurn = Math.sqrt(vinf * vinf + 2 * m.GM / r0);
  const e = 1 + r0 * vinf * vinf / m.GM;
  const nuInf = Math.acos(-1 / e);
  const exitAfter = (tt, dv) => {
    const s = stateAt(o, tt);
    const segs = predict(m, s.r, add(s.v, mul(norm(s.v), dv)), tt, 0, 2);
    const g = segs.find((x) => x.body === P);
    return g && !g.orbit.degenerate ? g.orbit.pe : null;
  };
  // analytic first guess: the outgoing asymptote opposite the moon's motion
  const mv = bodyState(m, t).v;
  const want = angleOf(mv) + Math.PI;
  const peDir = want - o.dir * nuInf;
  const nu0 = wrapPi(o.dir * (peDir - o.w));
  let tb = timeOfNu(o, nu0, t + 30);
  let dv = vBurn - Math.sqrt(m.GM / r0);
  let best = null;
  for (let i = -12; i <= 12; i++) {
    const tt = tb + o.period * i / 120;
    if (tt < t + 30) continue;
    // bisect the burn size for the periapsis wanted
    let lo = dv * 0.7, hi = dv * 1.6;
    const fl = exitAfter(tt, lo), fh = exitAfter(tt, hi);
    if (fh == null || fl == null) continue;
    if (Math.sign(fl - rp) === Math.sign(fh - rp)) continue;
    for (let k = 0; k < 40; k++) {
      const mid = (lo + hi) / 2, f = exitAfter(tt, mid);
      if (f == null) { lo = mid; continue; }
      if (Math.sign(f - rp) === Math.sign(fl - rp)) lo = mid; else hi = mid;
    }
    const d = (lo + hi) / 2;
    if (!best || d < best.dv) best = { t: tt, dv: d };
  }
  if (!best) return 'No way home found from this orbit.';
  addNode(v, best.t, best.dv, 0);
  return null;
}

// the closest approach to another craft over the next span seconds, along the plan
function closestApproach(v, T, t, span) {
  if (!T || !v.plan || !v.plan.length) return null;
  let best = null;
  const n = 400;
  const at = (tt) => {
    const s = stateOnPlan(v, tt);
    if (!s || s.body.id !== T.body) return null;
    const ts = T.orbit && !T.orbit.degenerate ? stateAt(T.orbit, tt) : null;
    if (!ts) return null;
    return { d: len(sub(s.r, ts.r)), rv: len(sub(s.v, ts.v)), s, ts };
  };
  for (let i = 1; i <= n; i++) {
    const tt = t + span * i / n;
    const x = at(tt);
    if (x && (!best || x.d < best.d)) best = { ...x, t: tt };
  }
  if (!best) return null;
  let lo = best.t - span / n, hi = best.t + span / n;
  for (let k = 0; k < 40; k++) {
    const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3;
    const a = at(m1), b = at(m2);
    if (!a || !b) break;
    if (a.d < b.d) hi = m2; else lo = m1;
  }
  const x = at((lo + hi) / 2);
  return x ? { ...x, t: (lo + hi) / 2 } : best;
}

// meet another craft: search departure times and flight times, solving Lambert's problem for each
function planRendezvous(v, t) {
  const err = needOrbit(v); if (err) return err;
  const T = vesselById(v.target);
  if (!T) return 'Pick a target first (click it on the map).';
  if (T.body !== v.body) return T.name + ' is round ' + BODIES[T.body].name + ': get there first.';
  if (T.landed || !T.orbit) return 'The target is not in orbit.';
  const b = bodyOf(v), o = v.orbit, ot = T.orbit;
  const floor = b.R + (b.atmo ? b.atmo.top + 5e3 : surfaceGuess(b) + 3e3);
  const P = Math.min(o.period, ot.period);
  const syn = Math.abs(1 / (1 / o.period - 1 / ot.period));
  const window = Math.min(Math.max(syn, P) * 1.05, P * 12);
  const tHoh = Math.PI * Math.sqrt(((o.a + ot.a) / 2) ** 3 / b.GM);
  let best = null;
  const nDep = 90;
  for (let i = 0; i < nDep; i++) {
    const td = t + 90 + window * i / nDep;
    const s1 = stateAt(o, td);
    for (let j = 0; j < 14; j++) {
      const tof = tHoh * (0.35 + j * 0.06);
      const s2 = stateAt(ot, td + tof);
      const L = lambert(b.GM, s1.r, s2.r, tof, o.dir);
      if (!L) continue;
      const dv1 = sub(L.v1, s1.v), dv2 = sub(s2.v, L.v2);
      const cost = len(dv1) + len(dv2);
      if (best && cost >= best.cost) continue;
      const tr = orbitOf(b.GM, s1.r, L.v1, td);
      if (tr.degenerate || tr.pe < floor) continue;
      best = { cost, td, tof, dv1, dv2, s1, L, s2 };
    }
  }
  if (!best) return 'No safe transfer found.';
  const f1 = { pro: norm(best.s1.v), r: norm(best.s1.r) };
  const rad1 = norm(sub(f1.r, mul(f1.pro, dot(f1.r, f1.pro))));
  addNode(v, best.td, dot(best.dv1, f1.pro), dot(best.dv1, rad1));
  const pro2 = norm(best.L.v2), r2 = norm(best.s2.r);
  const rad2 = norm(sub(r2, mul(pro2, dot(r2, pro2))));
  addNode(v, best.td + best.tof, dot(best.dv2, pro2), dot(best.dv2, rad2));
  return null;
}

function planMatch(v, t) {
  const err = needOrbit(v); if (err) return err;
  const T = vesselById(v.target);
  if (!T || T.body !== v.body || !T.orbit) return 'Pick a target in orbit round the same body.';
  planPath(v, t);
  const ca = closestApproach(v, T, t + 5, Math.min(v.orbit.period || 1e5, 2e5));
  if (!ca) return 'No approach found.';
  const dv = sub(ca.ts.v, ca.s.v);
  const pro = norm(ca.s.v), r = norm(ca.s.r);
  const rad = norm(sub(r, mul(pro, dot(r, pro))));
  addNode(v, ca.t, dot(dv, pro), dot(dv, rad));
  return null;
}

// come down from orbit round Vesper: periapsis low in the air, burned at the apoapsis
function planDeorbit(v, t) {
  const err = needOrbit(v); if (err) return err;
  const b = bodyOf(v), o = v.orbit;
  const rp = b.R + (b.atmo ? 28e3 : surfaceGuess(b) + 2e3);
  const tn = o.e < 1 ? timeOfNu(o, Math.PI, t + 20) : t + 20;
  const use = o.e < 1 && tn - t < o.period * 0.6 ? tn : t + 20;
  const s = stateAt(o, use);
  const r0 = len(s.r);
  if (r0 <= rp) return 'Already coming down.';
  // keep the angular momentum's sense, drop the periapsis: speed at r0 for an orbit (r0, rp), all tangential
  const vt = Math.sqrt(2 * o.GM * rp / (r0 * (r0 + rp)));
  const radial = dot(s.v, norm(s.r));
  const tang = Math.sqrt(Math.max(0, dot(s.v, s.v) - radial * radial));
  const pro = norm(s.v);
  const want = add(mul(norm(s.r), radial), mul(norm(sub(s.v, mul(norm(s.r), radial))), vt));
  const dv = sub(want, s.v);
  const rad = norm(sub(norm(s.r), mul(pro, dot(norm(s.r), pro))));
  addNode(v, use, dot(dv, pro), dot(dv, rad));
  void tang;
  return null;
}

// ---------- programs ----------

function startProgram(v, prog, params) {
  v.ap = { prog, phase: 'start', paused: false, ...(params || {}) };
  if (prog === 'ascent' && v.ap.alt == null) v.ap.alt = { vesper: 80e3, lumen: 15e3, cinder: 6e3 }[v.body];
}

// stage when a lit engine has run dry and the next stage drops it or lights something
function autoStage(v, t) {
  if (v.lastAutoStage && t - v.lastAutoStage < 1) return;
  const st = stagesOf(v)[0];
  if (!st) return;
  const sec = sectionsOf(v.parts), fuel = sectionFuel(v.parts, sec);
  const dry = litEngines(v).filter((i) => {
    const p = v.parts[i], d = partDef(p.id);
    return d.engine.solid ? !(p.res.solid > 0) : !((fuel[sec[i]] || 0) > 0);
  });
  const anyLive = litEngines(v).some((i) => !dry.includes(i));
  if (!dry.length && anyLive) return;
  const drops = st.decouple.some((d) => subtree(v.parts, d).some((j) => dry.includes(j)));
  // a fairing comes off when the stage under it runs dry, just before that stage is dropped
  const fairingOnly = !st.ignite.length && st.decouple.every((d) => partDef(v.parts[d].id).fairing);
  if (drops || (st.ignite.length && !anyLive) || (fairingOnly && dry.length)) { stage(v, t); v.lastAutoStage = t; flash('Flight computer: staging.'); }
}

// one tick of the running program: sets heading (returned) and throttle; null heading means "leave it"
function runProgram(v, t, dt) {
  const ap = v.ap;
  if (!ap || ap.paused) return null;
  const b = bodyOf(v);
  const up = norm(v.r);
  const alt = len(v.r) - b.R;
  switch (ap.prog) {
    case 'ascent': return progAscent(v, ap, b, up, alt, t);
    case 'node': return progNode(v, ap, t, dt);
    case 'land': return progLand(v, ap, b, up, t);
    case 'approach': return progApproach(v, ap, t);
    case 'dock': return progDock(v, ap, t);
    default: return null;
  }
}

function endProgram(v, msg) {
  v.ap = null;
  v.throttle = 0;
  if (msg) flash(msg);
}

function progAscent(v, ap, b, up, alt, t) {
  const dir = b.spin >= 0 ? 1 : -1;
  if (v.landed && ap.phase === 'start') {
    if (!litEngines(v).length) stage(v, t);
    v.throttle = 1; ap.phase = 'climb';
  }
  if (ap.phase === 'start') ap.phase = 'climb';
  autoStage(v, t);
  const o = v.orbit && !v.orbit.degenerate ? v.orbit : orbitOf(b.GM, v.r, v.v, t);
  const apAlt = (o.e < 1 ? o.ap : Infinity) - b.R;
  const ground = b.R + terrainHeight(b, surfaceLon(b, v.r, t));
  const agl = len(v.r) - ground;
  if (ap.phase === 'climb') {
    // a gravity turn: lean over with height, never far from the airflow while the air is thick
    let phi;
    if (b.atmo) phi = Math.PI / 2 * clamp((alt - 300) / 52000, 0, 1) ** 0.5;
    else phi = Math.PI / 2 * clamp((agl - 150) / (ap.alt * 0.35), 0, 1) ** 0.5 * 0.95;
    let hd = angleOf(up) + dir * phi;
    const vAir = sub(v.v, spinVel(b, v.r));
    if (b.atmo && len(vAir) > 60) {
      const pro = angleOf(vAir);
      const room = v.q > 15000 ? 0.1 : 0.25;
      hd = pro + clamp(wrapPi(hd - pro), -room, room);
    }
    if (apAlt >= ap.alt) { v.throttle = 0; ap.phase = 'coast'; flash('Apoapsis reached: coasting out of the air.'); }
    else {
      // low down, hold the thrust to about twice the weight: faster only heats and strains
      let k = apAlt > ap.alt * 0.95 ? 0.3 : 1;
      const g = b.GM / dot(v.r, v.r), m = massProps(v).m;
      if (b.atmo && alt < 25e3 && v.thrust > 0) {
        const solid = v.parts.reduce((s, p) => s + (p.lit && partDef(p.id).engine.solid && p.res.solid > 0 ? partDef(p.id).engine.thrust * 1000 : 0), 0);
        const liquidFull = maxAccel(v) * m - solid;
        if (liquidFull > 0) k = Math.min(k, clamp((2.1 * m * g - solid) / liquidFull, 0.1, 1));
      }
      v.throttle = k;
    }
    return hd;
  }
  if (ap.phase === 'coast') {
    const vel = b.atmo && alt < b.atmo.top ? sub(v.v, spinVel(b, v.r)) : v.v;
    if (apAlt < ap.alt * 0.995) v.throttle = 0.2; else v.throttle = 0;
    const out = !b.atmo || alt > b.atmo.top;
    if (out && v.orbit && !v.orbit.degenerate) {
      v.throttle = 0;
      v.nodes = [];
      planCircularize(v, t, 'ap');
      planPath(v, t);
      ap.prog = 'node'; ap.phase = 'start'; ap.then = 'Orbit reached.';
      return angleOf(v.v);
    }
    return angleOf(vel);
  }
  return null;
}

function progNode(v, ap, t, dt) {
  const n = v.nodes[0];
  if (!n) { endProgram(v, ap.then || 'Burn complete.'); return null; }
  if (!n.dvw && !n.frame) planPath(v, t);
  const dvv = nodeDv(v, n);
  const dvm = len(dvv);
  const a = maxAccel(v);
  if (a <= 0) {
    if (stagesOf(v).length) { stage(v, t); return angleOf(dvv); }
    endProgram(v, 'Out of propellant: the burn is not finished.'); return null;
  }
  const bt = burnTime(v, dvm);
  const start = n.t - bt / 2;
  if (!n.dvw) {
    if (t < start) {
      v.throttle = 0;
      ap.warpTo = start - 15;
      ap.burnIn = start - t;
      return angleOf(dvv);
    }
    n.dvw = dvv.slice();
    ap.warpTo = null;
  }
  // burning: the node's vector is fixed in space and shrinks with what the engines give
  autoStage(v, t);
  const left = len(n.dvw);
  const hd = angleOf(n.dvw);
  const aligned = Math.abs(wrapPi(hd - v.heading)) < 0.1;
  if (left < 0.08 || (n.startLeft && left > n.startLeft + 2)) {
    v.nodes.shift(); v.throttle = 0;
    planPath(v, t);
    const nx = v.nodes[0];
    if (nx && nx.capture && !nx.corrected) {
      // a long burn is never quite the instant kick the plan assumed: trim the path to the moon first
      nx.corrected = true;
      if (planCorrection(v, t, nx.capture)) flash('Flight computer: a small correction burn first.');
      else replanCapture(v, t);
    } else if (nx && nx.capture) replanCapture(v, t);
    if (!v.nodes.length) endProgram(v, ap.then || 'Burn complete.');
    else if (!ap.chain) endProgram(v, 'Burn complete. Next node waiting.');
    return null;
  }
  n.startLeft = n.startLeft || left;
  v.throttle = aligned ? clamp(left / (a * 1.2), 0.02, 1) : 0;
  ap.burnIn = 0;
  return left > 2 ? hd : v.heading;
}

// a powered landing on whatever is below: follow a speed that falls with height, cancel the drift
function progLand(v, ap, b, up, t) {
  if (v.landed) { endProgram(v, 'Down safe.'); return null; }
  autoStage(v, t);
  const vs = sub(v.v, spinVel(b, v.r));
  const vVert = dot(vs, up);
  const hor = sub(vs, mul(up, vVert));
  const h = Math.max(0, len(v.r) + lowestPoint(v, massProps(v), up) - b.R - terrainHeight(b, surfaceLon(b, v.r, t)));
  const g = b.GM / dot(v.r, v.r);
  const a = maxAccel(v);
  if (h < 600) for (const p of v.parts) if (partDef(p.id).legs && !p.deployed) { p.deployed = true; ap.legs = true; }
  if (b.atmo && v.parts.some((p) => partDef(p.id).chute)) {
    // with air and parachutes: hold retrograde, open them low and slow enough
    if (len(vs) < 420 && len(v.r) - b.R < 9000 && v.parts.some((p) => partDef(p.id).chute && !p.chute)) {
      for (const p of v.parts) if (partDef(p.id).chute && !p.chute) p.chute = 'armed';
    }
    v.throttle = 0;
    return angleOf(vs) + Math.PI;
  }
  if (a <= g * 1.05) {
    if (stagesOf(v).length && !litEngines(v).length) stage(v, t);
    v.throttle = 1;
    return angleOf(vs) + Math.PI;
  }
  const aEff = a - g;
  const horSpd = len(hor);
  // the vertical speed wanted: fast high up, slow low down, and no faster than lets the drift be killed in time
  // (v^2 = 2 aD h: braking at a steady aD, which the feed-forward term asks for)
  const aD = 0.45 * aEff;
  let vWant = -Math.sqrt(2 * aD * Math.max(0, h - 3) + 1.5 * 1.5);
  if (horSpd > 3) vWant = Math.max(vWant, -h / (horSpd / (0.8 * a) + 15));
  const ff = h < 5 ? 0 : aD * clamp((vWant + 2 - vVert) / 2, 0, 1);
  let up_ = g + ff + 2 * (vWant - vVert);
  up_ = clamp(up_, 0, a);
  const side = mul(hor, -0.9);
  let sideA = len(side);
  const room = Math.sqrt(Math.max(0, a * a - up_ * up_));
  if (sideA > room) sideA = room;
  const want = add(mul(up, up_), mul(norm(side), horSpd > 0.05 ? sideA : 0));
  const wl = len(want);
  // a small drift needs only a small lean: turning far for it, on a weak moon, can tumble the craft
  const tiltMax = Math.min(h < 60 ? 0.3 : Math.PI / 2, 0.2 + horSpd * 0.05);
  // falling freely with little drift: keep the nose up, ready for the braking burn
  if (horSpd < 1) ap.killed = true;
  if (horSpd > 20) ap.killed = false;
  const coasting = up_ <= 0.01 && ap.killed;
  let ang = wl > a * 0.05 && !coasting ? angleOf(want) : angleOf(up);
  ang = angleOf(up) + clamp(wrapPi(ang - angleOf(up)), -tiltMax, tiltMax);
  const aligned = Math.abs(wrapPi(ang - v.heading)) < 0.3;
  // off line but nose roughly up: a touch of thrust lends the engine's steering, which a weak probe core lacks
  const noseUp = Math.cos(wrapPi(v.heading - angleOf(up))) > 0.4;
  v.throttle = aligned && !coasting ? clamp(wl / a, 0, 1) : !coasting && noseUp && h < 3000 ? 0.06 : 0;
  return ang;
}

// close in on the target until about 30 m off, matching its speed
function progApproach(v, ap, t) {
  const T = vesselById(v.target);
  if (!T || T.body !== v.body) { endProgram(v, 'Lost the target.'); return null; }
  syncState(T, t);
  const d = sub(T.r, v.r), dist = len(d);
  const rv = sub(v.v, T.v);
  const stopAt = ap.stopAt || 30;
  const speed = clamp(0.08 * (dist - stopAt), 0, Math.min(60, Math.sqrt(2 * Math.max(0.1, maxAccel(v)) * 0.25 * Math.max(0, dist - stopAt))));
  const want = mul(norm(d), speed);
  const corr = sub(want, rv);
  const c = len(corr);
  if (dist < stopAt + 8 && len(rv) < 0.15) { endProgram(v, 'Holding ' + dist.toFixed(0) + ' m from ' + T.name + '.'); return null; }
  const a = maxAccel(v);
  const rcs = v.parts.some((p) => partDef(p.id).rcs) && resTotal(v, 'mono') > 0;
  // small corrections with RCS when there is some, big ones with the engine
  if (rcs && c < 1.5) {
    v.rcs = true;
    const l = toLocal(v, corr);
    v.tx = Math.abs(l[0]) > 0.02 ? clamp(l[0] * 3, -1, 1) : 0;
    v.ty = Math.abs(l[1]) > 0.02 ? clamp(l[1] * 3, -1, 1) : 0;
    v.throttle = 0;
    return angleOf(d);
  }
  v.tx = 0; v.ty = 0;
  if (a <= 0) { endProgram(v, 'No engine to approach with.'); return null; }
  const hd = angleOf(corr);
  const aligned = Math.abs(wrapPi(hd - v.heading)) < 0.08;
  v.throttle = c > 0.3 && aligned ? clamp(c / (a * 1.5), 0.01, 1) : 0;
  return c > 0.3 ? hd : angleOf(d);
}

// line the chosen port up with the target's free port and creep in with RCS
function progDock(v, ap, t) {
  const T = vesselById(v.target);
  if (!T) { endProgram(v, 'Docked, or lost the target.'); return null; }
  syncState(T, t);
  const free = (f) => v.parts.findIndex((p, i) => f(partDef(p.id)) && p.dockedTo == null && (ap.port == null || ap.port === i));
  const mpA = massProps(v), mpB = massProps(T);
  let mine = free((d) => d.port), theirs = -1, fb = null;
  if (mine >= 0) {
    let bestD = Infinity;
    T.parts.forEach((p, j) => {
      if (!partDef(p.id).port || p.dockedTo != null) return;
      const f = portFace(T, p, mpB);
      const dd = len(sub(f.pos, v.r));
      if (dd < bestD) { bestD = dd; theirs = j; }
    });
    if (theirs >= 0) fb = portFace(T, T.parts[theirs], mpB);
  }
  if (!fb) {
    // a claw grabs anything: aim it at the nearest part of the target, from where we are
    const claw = free((d) => d.claw);
    if (claw < 0) { endProgram(v, mine < 0 ? 'No free docking port or claw on this craft.' : T.name + ' has no free docking port.'); return null; }
    mine = claw;
    let c = T.r, reach = 1, bestD = Infinity;
    for (const q of T.parts) {
      const qc = add(T.r, toWorld(T, q.x - mpB.cx, q.y - mpB.cy));
      const dd = len(sub(qc, v.r));
      if (dd < bestD) { bestD = dd; c = qc; reach = Math.max(partW(q), partH(q)) / 2; }
    }
    const dir = norm(sub(v.r, c));
    fb = { pos: add(c, mul(dir, reach * 0.8)), dir };
  }
  if (!v.rcs || !v.parts.some((p) => partDef(p.id).rcs)) { endProgram(v, 'Docking needs RCS thrusters, switched on (R).'); return null; }
  const fa = portFace(v, v.parts[mine], mpA);
  // turn so our port faces theirs
  const pu = partUp(v.parts[mine]);
  const localAng = angleOf(pu) - Math.PI / 2;     // how far the port's face is turned from the nose
  const hd = angleOf(mul(fb.dir, -1)) - localAng;
  const rel = sub(fa.pos, fb.pos);                 // from their face to ours
  const axial = dot(rel, fb.dir), lateral = sub(rel, mul(fb.dir, axial));
  const rv = sub(v.v, T.v);
  let approach = 0;
  if (len(lateral) < 0.3 + axial * 0.05 && Math.abs(wrapPi(hd - v.heading)) < 0.1) approach = clamp(0.06 * axial, 0.12, 1.2);
  else if (axial < 3) approach = -0.3;            // back off to line up
  const want = add(mul(lateral, -clamp(0.15, 0, 1)), mul(fb.dir, -approach));
  const corr = sub(want, rv);
  const l = toLocal(v, corr);
  const dead = 0.03;
  v.tx = Math.abs(l[0]) > dead ? clamp(l[0] * 4, -1, 1) : 0;
  v.ty = Math.abs(l[1]) > dead ? clamp(l[1] * 4, -1, 1) : 0;
  v.throttle = 0;
  ap.dockInfo = { axial, lateral: len(lateral), rel: len(rv) };
  return hd;
}
