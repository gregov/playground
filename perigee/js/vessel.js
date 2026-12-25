'use strict';
/* Perigee: craft. A craft is a tree of parts: each part knows its parent and where on it it sits, and its place
 * (x, y in metres, y towards the nose) and turn (rot) in the craft's own frame. Decouplers cut the tree into
 * sections: an engine burns only the propellant of its own section. */

let nextVesselId = 1;

function newPart(id) {
  const d = partDef(id);
  const p = { id, x: 0, y: 0, rot: 0, flip: false, parent: -1, node: null, res: {} };
  for (const [k, v] of Object.entries(d.res || {})) p.res[k] = (d.empty || []).includes(k) ? 0 : v;
  return p;
}

const partW = (p) => p.w || partDef(p.id).w;
const partH = (p) => p.h || partDef(p.id).h;
const partMassKg = (p) => {
  let m = (p.m != null ? p.m : partDef(p.id).mass) * 1000;
  for (const [k, v] of Object.entries(p.res)) if (k !== 'power') m += v;
  return m;
};
const capOf = (p, k) => (p.cap && p.cap[k] != null ? p.cap[k] : (partDef(p.id).res || {})[k] || 0);
// the part's facing in the craft's frame: where its top points
const partUp = (p) => [-Math.sin(p.rot), Math.cos(p.rot)];

// ---------- layout (the assembly hall builds with nodes; flight keeps the places) ----------

// footprint of a part as placed: a side port lies on its side
function footprint(p) {
  const sideways = Math.abs(Math.sin(p.rot)) > 0.5;
  return sideways ? [partH(p), partW(p)] : [partW(p), partH(p)];
}

function layout(parts) {
  const kids = parts.map(() => []);
  parts.forEach((p, i) => { if (p.parent >= 0) kids[p.parent].push(i); });
  const place = (i) => {
    const p = parts[i];
    if (p.parent < 0) { p.x = 0; p.y = 0; p.rot = 0; p.flip = false; }
    else {
      const q = parts[p.parent], d = partDef(p.id);
      const [qw, qh] = footprint(q);
      const facing = d.port || d.claw;
      if (p.node === 'bottom') p.rot = facing || d.shield ? 0 : q.rot === Math.PI && !partDef(q.id).port ? Math.PI : 0;
      if (p.node === 'bottom' && facing) p.rot = Math.PI;
      if (p.node === 'top') p.rot = 0;
      if (p.node === 'left') { p.rot = facing ? Math.PI / 2 : 0; p.flip = true; }
      if (p.node === 'right') { p.rot = facing ? -Math.PI / 2 : 0; p.flip = false; }
      const [w, h] = footprint(p);
      if (p.node === 'bottom') { p.x = q.x; p.y = q.y - qh / 2 - h / 2; }
      else if (p.node === 'top') { p.x = q.x; p.y = q.y + qh / 2 + h / 2; }
      else {
        const s = p.node === 'left' ? -1 : 1;
        p.x = q.x + s * (qw / 2 + w / 2);
        p.y = q.y + (p.off || 0);
      }
    }
    for (const k of kids[i]) place(k);
  };
  parts.forEach((p, i) => { if (p.parent < 0) place(i); });
}

function childrenOf(parts) {
  const kids = parts.map(() => []);
  parts.forEach((p, i) => { if (p.parent >= 0) kids[p.parent].push(i); });
  return kids;
}
function subtree(parts, i) {
  const kids = childrenOf(parts), out = [], stack = [i];
  while (stack.length) { const j = stack.pop(); out.push(j); stack.push(...kids[j]); }
  return out;
}

// ---------- mass ----------

function massProps(v) {
  let m = 0, cx = 0, cy = 0;
  for (const p of v.parts) { const k = partMassKg(p); m += k; cx += k * p.x; cy += k * p.y; }
  cx /= m; cy /= m;
  let I = 0;
  for (const p of v.parts) {
    const k = partMassKg(p), w = partW(p), h = partH(p);
    I += k * ((p.x - cx) ** 2 + (p.y - cy) ** 2) + k * (w * w + h * h) / 12;
  }
  return { m, cx, cy, I: Math.max(I, 1) };
}

// the lowest and widest the craft reaches from its centre of mass, along its own axes
function extents(v, mp) {
  let lo = 0, hi = 0, side = 0;
  for (const p of v.parts) {
    const [w, h] = footprint(p);
    lo = Math.min(lo, p.y - h / 2 - mp.cy); hi = Math.max(hi, p.y + h / 2 - mp.cy);
    side = Math.max(side, Math.abs(p.x - mp.cx) + w / 2);
  }
  return { lo, hi, side };
}

// ---------- sections and staging ----------

// for each part, the decoupler that heads its section (or -1 for the root's section)
function sectionsOf(parts) {
  return parts.map((p, i) => {
    let j = i;
    while (j >= 0) { if (partDef(parts[j].id).decoupler && !parts[j].spent) return j; j = parts[j].parent; }
    return -1;
  });
}

/* A fairing sits on top of the stack and shelters its whole section, down to the first decoupler: the parts under its
 * shell feel no air and no heat, and their parachutes and panels stay shut until it is dropped.
 * covered: sheltered part -> its fairing; shells: fairing -> { lo, w }, the shell's foot and width in craft metres. */
function fairingCover(parts) {
  const covered = new Map(), shells = new Map();
  const fairings = parts.map((p, i) => i).filter((i) => partDef(parts[i].id).fairing && !parts[i].spent && !parts[i].half);
  if (!fairings.length) return { covered, shells };
  const sec = sectionsOf(parts);
  for (const f of fairings) {
    const F = parts[f];
    let lo = F.y - partH(F) / 2, w = partW(F);
    parts.forEach((p, i) => {
      if (i === f || sec[i] !== sec[f] || p.spent) return;
      covered.set(i, f);
      const [pw, ph] = footprint(p);
      lo = Math.min(lo, p.y - ph / 2);
      w = Math.max(w, 2 * (Math.abs(p.x - F.x) + pw / 2) + 0.1);
    });
    shells.set(f, { lo, w });
  }
  return { covered, shells };
}

/* The stages still to come, first first: each { ignite: [...], decouple: [...], chutes: [] }. Parachutes are not a
 * stage: they are armed on their own (C, or their button). A fairing is dropped on a stage of its own, just before its
 * section lets go of the stage below (or after its section's engines light, when nothing hangs below).
 * Worked out from the tree each time, so docking and undocking need no bookkeeping. */
function stagesOf(v) {
  const parts = v.parts, sec = sectionsOf(parts);
  const fairings = (S) => parts.map((p, i) => i).filter((i) => sec[i] === S && partDef(parts[i].id).fairing && !parts[i].spent && !parts[i].half)
    .map((f) => ({ ignite: [], decouple: [f], chutes: [] }));
  const engines = (S) => parts.map((p, i) => i).filter((i) => sec[i] === S && partDef(parts[i].id).engine && !parts[i].lit);
  const childSecs = (S, kind) => parts.map((p, i) => i).filter((i) => {
    const p = parts[i];
    if (!partDef(p.id).decoupler || p.spent || p.parent < 0 || sec[p.parent] !== S) return false;
    const radial = p.node === 'left' || p.node === 'right';
    if (kind === 'radial') return radial;
    if (kind === 'payload') return p.node === 'top';
    return !radial && p.node !== 'top';
  });
  const seq = (S) => {
    let out = [];
    const below = childSecs(S, 'below');
    const radial = childSecs(S, 'radial');
    const ign = engines(S);
    for (const R of radial) ign.push(...engines(R));
    if (below.length) {
      for (const b of below) out = out.concat(seq(b));
      out.push(...fairings(S));
      out.push({ ignite: ign, decouple: below, chutes: [] });
    } else out.push({ ignite: ign, decouple: [], chutes: [] }, ...fairings(S));
    if (radial.length) out.push({ ignite: [], decouple: radial, chutes: [] });
    return out;
  };
  let stages = seq(-1);
  const payloads = childSecs(-1, 'payload');
  for (const P of payloads) stages.push(...fairings(P), { ignite: engines(P), decouple: [P], chutes: [] });
  return stages.filter((s) => s.ignite.length || s.decouple.length || s.chutes.length);
}

// a stage in words: what it lights and what it drops ("light Cricket engine, Kick booster x2; drop Kick booster x2");
// earlier: the stages fired before it, whose dropped parts are gone by then
function stageWords(parts, st, earlier) {
  const gone = new Set();
  for (const e of earlier || []) for (const d of e.decouple) for (const j of subtree(parts, d)) gone.add(j);
  const tally = (names) => {
    const n = new Map();
    for (const x of names) n.set(x, (n.get(x) || 0) + 1);
    return [...n].map(([k, c]) => (c > 1 ? k + ' x' + c : k)).join(', ');
  };
  const out = [];
  if (st.ignite.length) out.push('light ' + tally(st.ignite.map((i) => partDef(parts[i].id).name)));
  if (st.decouple.length) {
    // each dropped section by its engines, or by its heaviest part
    const labels = st.decouple.map((d) => {
      if (partDef(parts[d].id).fairing) return 'fairing';
      const sub = subtree(parts, d).filter((j) => j !== d && !gone.has(j));
      const eng = sub.filter((j) => partDef(parts[j].id).engine);
      if (eng.length) return [...new Set(eng.map((j) => partDef(parts[j].id).name))].join(' + ');
      const big = sub.reduce((a, j) => (a < 0 || partMassKg(parts[j]) > partMassKg(parts[a]) ? j : a), -1);
      return big >= 0 ? partDef(parts[big].id).name : 'a decoupler';
    });
    out.push('drop ' + tally(labels));
  }
  return out.join('; ');
}

// ---------- engines and propellant ----------

function ispAt(d, pAtm) { return lerp(d.engine.ispV, d.engine.ispA, clamp(pAtm, 0, 1)); }

// propellant left for each section's liquid engines
function sectionFuel(parts, sec) {
  const f = {};
  parts.forEach((p, i) => { if (p.res.fuel != null) f[sec[i]] = (f[sec[i]] || 0) + p.res.fuel; });
  return f;
}

/* Delta-v by stage, from now on, staging as soon as a stage's engines are dry: [{ dv, t, twr, m0 }].
 * pAtm is the outside pressure (0 in vacuum, 1 at Vesper's sea level). */
function deltaV(v, pAtm, gHere) {
  const parts = v.parts.map((p) => ({ ...p, res: { ...p.res } }));
  const sim = { parts };
  const out = [];
  let stages = stagesOf(sim);
  const lit = new Set(parts.map((p, i) => i).filter((i) => parts[i].lit));
  const gone = new Set();
  for (let guard = 0; guard < 40; guard++) {
    // burn with what is lit until nothing burns
    let dv = 0, time = 0, m0 = 0, twr = 0, first = true;
    for (let k = 0; k < 30; k++) {
      const live = [...parts.keys()].filter((i) => !gone.has(i));
      const sec = sectionsOf(parts);
      const fuel = {};
      live.forEach((i) => { if (parts[i].res.fuel != null) fuel[sec[i]] = (fuel[sec[i]] || 0) + parts[i].res.fuel; });
      let F = 0, mdot = 0;
      const draw = {};      // kg/s from each section, or from each solid motor
      for (const i of lit) {
        if (gone.has(i)) continue;
        const d = partDef(parts[i].id);
        const isp = ispAt(d, pAtm);
        const md = d.engine.thrust * 1000 / (isp * G0);
        if (d.engine.solid) { if (parts[i].res.solid > 1e-6) { F += d.engine.thrust * 1000; mdot += md; draw['s' + i] = md; } }
        else if ((fuel[sec[i]] || 0) > 1e-6) { F += d.engine.thrust * 1000; mdot += md; draw[sec[i]] = (draw[sec[i]] || 0) + md; }
      }
      let m = 0;
      for (const i of live) m += partMassKg(parts[i]);
      if (first) { m0 = m; twr = F / (m * (gHere || G0)); first = false; }
      if (mdot <= 0) break;
      let tmin = Infinity;
      for (const [key, md] of Object.entries(draw)) {
        const left = key[0] === 's' ? parts[+key.slice(1)].res.solid : fuel[key];
        tmin = Math.min(tmin, left / md);
      }
      dv += F / mdot * Math.log(m / (m - mdot * tmin));
      time += tmin;
      for (const [key, md] of Object.entries(draw)) {
        if (key[0] === 's') { parts[+key.slice(1)].res.solid -= md * tmin; continue; }
        // a section drains its tanks evenly
        const tanks = live.filter((i) => sec[i] === +key && parts[i].res.fuel != null);
        const tot = fuel[key];
        for (const i of tanks) parts[i].res.fuel = Math.max(0, parts[i].res.fuel - md * tmin * parts[i].res.fuel / tot);
      }
    }
    if (out.length || dv > 0 || lit.size) out.push({ dv, t: time, twr, m0 });
    // next stage
    if (!stages.length) break;
    const s = stages.shift();
    for (const i of s.ignite) { lit.add(i); parts[i].lit = true; }
    for (const i of s.chutes) parts[i].chute = 'open';
    for (const d of s.decouple) for (const j of subtree(parts, d)) gone.add(j);
    // what is gone stays in the tree, emptied and weightless, so the indices hold
    for (const j of gone) { parts[j].res = {}; parts[j].m = 0; parts[j].lit = false; parts[j].spent = true; lit.delete(j); }
    stages = stagesOf(sim).map((st) => ({
      ignite: st.ignite.filter((i) => !gone.has(i)),
      decouple: st.decouple.filter((i) => !gone.has(i)),
      chutes: st.chutes.filter((i) => !gone.has(i)),
    })).filter((st) => st.ignite.length || st.decouple.length || st.chutes.length);
  }
  // drop the empty stages at the front (a stage that only opens chutes)
  return out.filter((s, i) => s.dv > 0.5 || i === 0);
}

// ---------- splitting and joining ----------

// cut the subtree under part i away: returns [kept, cut] as new part lists with parents renumbered
function splitParts(parts, i) {
  const cut = new Set(subtree(parts, i));
  const keptIdx = [...parts.keys()].filter((j) => !cut.has(j));
  const cutIdx = [...parts.keys()].filter((j) => cut.has(j));
  const remap = (list) => {
    const map = new Map(list.map((j, k) => [j, k]));
    return list.map((j) => {
      const p = { ...parts[j], res: { ...parts[j].res } };
      p.parent = map.has(p.parent) ? map.get(p.parent) : -1;
      if (p.parent < 0) p.node = null;
      if (p.dockedTo != null) p.dockedTo = map.has(p.dockedTo) ? map.get(p.dockedTo) : null;
      return p;
    });
  };
  return [remap(keptIdx), remap(cutIdx)];
}

// make part i the root of its tree, turning the parent links along the way
function reroot(parts, i) {
  const path = [];
  for (let j = i; j >= 0; j = parts[j].parent) path.push(j);
  for (let k = path.length - 1; k > 0; k--) {
    parts[path[k]].parent = path[k - 1];
    parts[path[k]].node = 'dock';
  }
  parts[i].parent = -1;
  parts[i].node = null;
}

function vesselCmd(v) {
  let crew = false, probe = false;
  for (const p of v.parts) {
    const d = partDef(p.id);
    if (d.cmd === 'crew') crew = true;
    if (d.cmd === 'probe' && !d.dead) probe = true;
  }
  return { crew, probe, any: crew || probe };
}

function resTotal(v, k) { let s = 0; for (const p of v.parts) if (p.res[k] != null) s += p.res[k]; return s; }
function resCap(v, k) { let s = 0; for (const p of v.parts) if (p.res[k] != null) s += capOf(p, k); return s; }
// take amount of a resource from the whole craft, evenly; returns what was taken
function resDraw(v, k, amount) {
  const have = resTotal(v, k);
  if (have <= 0 || amount <= 0) return 0;
  const take = Math.min(have, amount);
  for (const p of v.parts) if (p.res[k] > 0) p.res[k] -= take * p.res[k] / have;
  return take;
}
// put amount in, filling the room there is; returns what went in
function resFill(v, k, amount) {
  let room = 0;
  for (const p of v.parts) if (p.res[k] != null) room += capOf(p, k) - p.res[k];
  if (room <= 0 || amount <= 0) return 0;
  const put = Math.min(room, amount);
  for (const p of v.parts) if (p.res[k] != null) p.res[k] += put * (capOf(p, k) - p.res[k]) / room;
  return put;
}

function vesselCost(parts) {
  let c = 0;
  for (const p of parts) {
    const d = partDef(p.id);
    c += d.cost;
    for (const [k, v] of Object.entries(p.res)) c += v * (RESOURCES[k] ? RESOURCES[k].price : 0);
  }
  return Math.round(c);
}
