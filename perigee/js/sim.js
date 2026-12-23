'use strict';
/* Perigee: the clock. Each frame the active craft moves in physics steps (thrust, air, ground: at most 4x time)
 * or on rails (any warp, stopping at the next event: a sphere of influence, the air, a node). */

const WARPS = [1, 5, 10, 50, 100, 1000, 10000, 100000];
const simState = { warp: 0, lastPlan: 0 };

// how fast time may run in physics: 10x up high, 4x near the ground
function physicsCap(v) {
  const b = bodyOf(v);
  const agl = len(v.r) - b.R - terrainHeight(b, surfaceLon(b, v.r, game.t));
  return agl < 3000 ? 4 : 10;
}
function effectiveWarp(v) {
  const w = WARPS[simState.warp];
  return v && needsPhysics(v) ? Math.min(w, physicsCap(v)) : w;
}

function setWarp(i) {
  const v = activeVessel();
  simState.warp = clamp(i, 0, WARPS.length - 1);
  if (v && simState.warp > 0 && !v.landed && needsPhysics(v) && WARPS[simState.warp] > physicsCap(v)) {
    simState.warp = WARPS.indexOf(10);   // faster is refused in physics
  }
  if (v && simState.warp > 0) v.omega = 0;
}

// steer: manual input first, then the program, then SAS
function steer(v, t, dt) {
  let target = null;
  const input = v.id === game.activeId && (ctl.rot || ctl.dThrottle || ctl.tx || ctl.ty);
  if (v.ap && !v.ap.paused && input) {
    v.ap.paused = true;
    flash('Manual control: the flight computer stands by (Enter resumes).');
  }
  if (!(v.ap && !v.ap.paused && (v.ap.prog === 'dock' || v.ap.prog === 'approach'))) { v.tx = v.rcs ? ctl.tx : 0; v.ty = v.rcs ? ctl.ty : 0; }
  if (v.ap && !v.ap.paused) {
    const h = runProgram(v, t, dt);
    if (h != null && isFinite(h)) target = h;
  }
  if (target == null && v.sas && v.sasMode && v.sasMode !== 'hold') {
    const h = sasHeading(v, t);
    if (h != null && isFinite(h)) target = h;
  }
  return target;
}

function simAdvance(realDt) {
  const v = activeVessel();
  if (!v) return;
  realDt = Math.min(realDt, 0.1);
  for (const x of bursts) x.t += realDt;
  for (let i = bursts.length - 1; i >= 0; i--) if (bursts[i].t > 3) bursts.splice(i, 1);
  if (game.paused) return;
  v.rcsPuff = Math.max(0, (v.rcsPuff || 0) - realDt);

  v.throttle = clamp(v.throttle + ctl.dThrottle * realDt * 0.8, 0, 1);
  if (ctl.throttle != null) { v.throttle = ctl.throttle; ctl.throttle = null; }

  if (v.landed) {
    const w = WARPS[simState.warp];
    const dt = realDt * w;
    const target = steer(v, game.t, dt);
    void target;
    if (w === 1) {
      const n = Math.max(1, Math.ceil(dt / DT));
      for (let i = 0; i < n && v.landed; i++) {
        if (!landedStep(v, dt / n, game.t)) break;
        systemsStep(v, dt / n, game.t);
        game.t += dt / n;
      }
    } else {
      systemsStep(v, dt, game.t);
      game.t += dt;
      syncState(v, game.t);
    }
    if (!v.landed) { simState.warp = 0; }
    background(realDt);
    return;
  }

  if (needsPhysics(v)) {
    v.orbit = null; v.segs = null;
    const w = effectiveWarp(v);
    const simDt = realDt * w;
    const n = Math.max(1, Math.ceil(simDt / DT - 1e-9));
    const dt = simDt / n;
    for (let i = 0; i < n; i++) {
      const target = steer(v, game.t, dt);
      attitudeStep(v, dt, target);
      physicsStep(v, dt, game.t);
      if (v.dead) break;
      trackNode(v, dt);
      systemsStep(v, dt, game.t);
      game.t += dt;
      if (v.landed) break;
      checkSOI(v, game.t);
      if (nearOthers(v)) dockingCheck(v, game.t);
      if (v.dead || game.activeId !== v.id) break;
    }
    if (!v.dead && !v.landed && !needsPhysics(v)) putOnRails(v, game.t);
  } else {
    if (!v.orbit) putOnRails(v, game.t);
    if (!v.segs) v.segs = predict(bodyOf(v), v.r, v.v, game.t, 0, 1);
    const w = WARPS[simState.warp];
    let tNext = game.t + realDt * w;
    // stop the warp at events
    const seg = v.segs[0];
    if (seg && seg.end !== 'none' && tNext >= seg.t1) {
      tNext = seg.t1 + 0.001;
      if (w > 1) {
        simState.warp = seg.end === 'enter' || seg.end === 'exit' ? Math.min(simState.warp, 4) : 0;
      }
    }
    if (v.ap && v.ap.warpTo && w > 1 && tNext > v.ap.warpTo) { tNext = Math.max(game.t, v.ap.warpTo); simState.warp = 0; }
    for (const n of v.nodes) if (w > 1 && !n.dvw && tNext > n.t - 60 && game.t < n.t - 60 && !(v.ap && v.ap.prog === 'node')) {
      tNext = n.t - 60; simState.warp = 0; flash('Maneuver node in a minute.');
    }
    const dt = tNext - game.t;
    const target = steer(v, game.t, dt);
    if (w > 1) { v.omega = 0; if (target != null) v.heading = target; }
    else attitudeStep(v, dt, target);
    systemsStep(v, dt, game.t);
    game.t = tNext;
    syncState(v, game.t);
    if (checkSOI(v, game.t)) v.segs = null;
    if (needsPhysics(v)) { v.orbit = null; v.segs = null; }
    if (nearOthers(v)) dockingCheck(v, game.t);
  }
  // keep the planned path fresh for the map and the computer (a few times a second is plenty)
  if (performance.now() - simState.lastPlan > 250 || !v.plan) {
    simState.lastPlan = performance.now();
    if (!v.dead) planPath(v, game.t);
  }
  background(realDt);
}

// while a node burn runs, take off its vector what the engines gave
function trackNode(v, dt) {
  const n = v.nodes[0];
  if (!n || !n.dvw || !v.thrustAcc) return;
  n.dvw = sub(n.dvw, mul(v.thrustAcc, dt));
}

function nearOthers(v) {
  for (const o of game.vessels) {
    if (o === v || o.body !== v.body || o.landed) continue;
    syncState(o, game.t);
    if (len(sub(o.r, v.r)) < 80) return true;
  }
  return false;
}

// everything else: crafts on rails crossing spheres or falling into the air; debris
function background(realDt) {
  for (const o of [...game.vessels]) {
    if (o.id === game.activeId || o.landed) continue;
    if (!o.orbit) { if (!o.r) continue; putOnRails(o, game.t); }
    if (o.orbit.degenerate) continue;
    if (!o.segs) o.segs = predict(bodyOf(o), stateAt(o.orbit, game.t).r, stateAt(o.orbit, game.t).v, game.t, 0, 1);
    const s = o.segs[0];
    if (s && s.end !== 'none' && game.t >= s.t1) {
      syncState(o, s.t1 + 0.001);
      if (s.end === 'atmo' || s.end === 'impact') destroyVessel(o, o.name + (s.end === 'atmo' ? ' fell into the air of ' : ' crashed on ') + bodyOf(o).name + ' and was lost.', false);
      else { checkSOI(o, s.t1 + 0.001); o.segs = null; }
    }
  }
  for (const d of debris) {
    const b = BODIES[d.body];
    const n = Math.max(1, Math.ceil(realDt * WARPS[simState.warp] / 0.05));
    const dt = Math.min(realDt * WARPS[simState.warp], 5) / n;
    for (let i = 0; i < n; i++) {
      const alt = len(d.r) - b.R;
      const A = air(b, alt);
      const vAir = sub(d.v, spinVel(b, d.r));
      const drag = mul(vAir, -0.5 * A.rho * len(vAir) * 0.6 / Math.max(200, massProps(d).m));
      d.v = add(d.v, mul(add(mul(d.r, -b.GM / len(d.r) ** 3), drag), dt));
      d.r = add(d.r, mul(d.v, dt));
      d.heading += (d.omega || 0.2) * dt;
      if (alt < terrainHeight(b, surfaceLon(b, d.r, game.t))) { d.life = 0; bursts.push({ body: d.body, r: d.r.slice(), t: 0, size: 0.5 }); break; }
    }
    d.life -= realDt;
  }
  for (let i = debris.length - 1; i >= 0; i--) if (debris[i].life <= 0) debris.splice(i, 1);
}
