'use strict';
// Flies each stock design tuned for a kind of contract through that contract, with the flight computer, headless:
// launch, the mission, and (where it comes home) reentry and recovery. Prints what happened; fails if a mission
// is not done. The hardest case is asked for: the highest orbits, the most cargo or ore.
// usage: node tests/perigee/presets.js [design name...]    (about a minute for all)
const load = require('./load.js');
const FILES = ['physics.js', 'parts.js', 'vessel.js', 'flight.js', 'autopilot.js', 'sim.js', 'career.js', 'designs.js'];

const COMMON = `
  const R = (b) => BODIES[b].R;
  const orbitStr = () => { const o = orbitOf(bodyOf(v).GM, v.r, v.v, game.t); return v.body + ' ' + ((o.pe - R(v.body)) / 1e3).toFixed(1) + ' x ' + (o.e < 1 ? ((o.ap - R(v.body)) / 1e3).toFixed(1) : 'esc') + ' km'; };
  const dvLeft = () => deltaV(v, 0).reduce((s, x) => s + x.dv, 0).toFixed(0);
  const fly = (limit) => {
    for (let i = 0; i < limit && !v.dead && v.ap; i++) {
      const wt = v.ap && v.ap.warpTo;
      simState.warp = wt && game.t < wt - 2000 ? 6 : wt && game.t < wt - 200 ? 4 : wt && game.t < wt - 30 ? 2 : 0;
      simAdvance(1 / 60);
    }
    simState.warp = 0;
  };
  const wait = (s) => { for (let i = 0; i < s * 60; i++) simAdvance(1 / 60); careerTick(2); };
  const node = (err, what) => { LOG.push(what + ': ' + (err || 'ok')); if (err) return; planPath(v, game.t); startProgram(v, 'node', { chain: true }); fly(60 * 8000); LOG.push('  -> ' + orbitStr() + ', dv ' + dvLeft()); };
  const ascend = () => { startProgram(v, 'ascent'); fly(60 * 3000); LOG.push('ascent -> ' + orbitStr() + ', dv ' + dvLeft()); };
  const unfold = (f) => { for (const p of v.parts) if (f(partDef(p.id))) p.deployed = true; };
  const land = () => { startProgram(v, 'land'); fly(60 * 4000); LOG.push('land -> ' + (v.landed ? 'down (' + biome(bodyOf(v), v.landed.lon) + ')' : 'not down') + ', dv ' + dvLeft()); };
  const accept = (type, ok) => { let c; for (let k = 0; k < 2000; k++) { c = makeContract(type); if (ok(c)) break; } game.contracts.push(c); acceptContract(c); return c; };
  // from Vesper orbit or on the way home: drop all but the return part, shield first, parachutes low down
  const reenter = () => {
    while (stagesOf(v).length && stagesOf(v)[0].decouple.length) stage(v, game.t);
    for (const p of v.parts) if (partDef(p.id).deploy && !partDef(p.id).drill) p.deployed = false;
    v.sas = true; v.sasMode = 'retro';
    for (let i = 0; i < 60 * 8000 && !v.dead && !v.landed; i++) {
      simState.warp = len(v.r) - R(v.body) > 75e3 ? 5 : 0;
      simAdvance(1 / 60);
      if (len(sub(v.v, spinVel(bodyOf(v), v.r))) < 400 && len(v.r) - R(v.body) < 15e3) for (const p of v.parts) if (partDef(p.id).chute && !p.chute) p.chute = 'armed';
    }
    simState.warp = 0;
    LOG.push('home -> ' + (v.landed ? 'down' : v.dead ? 'lost' : 'still up'));
    if (v.landed) { const r = recoverVessel(v); LOG.push('  recovered ' + JSON.stringify(r)); }
  };
  const toMoon = (m) => node(planMoonTransfer(v, game.t, m), 'transfer to ' + m);
  const home = () => { node(planReturn(v, game.t, 32e3), 'return'); reenter(); };
`;

// each design and its mission; the script returns true when the mission is done
const MISSIONS = {
  'Lark probe': `const c = accept('satellite', (k) => k.body === 'vesper' && k.hi > 2.4e6);
    ascend(); node(planAltitude(v, game.t, (c.lo + c.hi) / 2), 'orbit in ' + c.lo / 1e3 + ' - ' + c.hi / 1e3 + ' km');
    while (stagesOf(v).length) stage(v, game.t); wait(5); return c.state === 'done';`,
  Swift: `game.records['orbit:lumen'] = 1; const c = accept('satellite', (k) => k.body === 'lumen' && k.hi > 8e5);
    ascend(); unfold((d) => d.solar); toMoon('lumen');
    node(planAltitude(v, game.t, (c.lo + c.hi) / 2), 'orbit in ' + c.lo / 1e3 + ' - ' + c.hi / 1e3 + ' km');
    while (stagesOf(v).length) stage(v, game.t); wait(5); return c.state === 'done';`,
  // a sounding rocket: straight up, an experiment in each new situation, down under the parachute
  Sounder: `stage(v, game.t); v.throttle = 1; v.sas = true; v.sasMode = 'radOut'; let top = 0, last = '';
    for (let i = 0; i < 60 * 900 && !v.dead && !(v.landed && i > 600); i++) {
      simAdvance(1 / 60); top = Math.max(top, len(v.r) - R('vesper'));
      if (situation(v) !== last) { last = situation(v); runExperiments(v); }
      if (dot(v.v, norm(v.r)) < -50 && top > 30e3) break;
    }
    LOG.push('top ' + (top / 1e3).toFixed(1) + ' km, data: ' + v.data.map((d) => d.title).join('; '));
    reenter(); return game.science > 3;`,
  Porter: `const c = accept('payload', (k) => k.mass >= 1.3 && k.hi > 8e5);
    v.parts[0].id = 'payload:' + c.id;
    ascend(); node(planAltitude(v, game.t, (c.lo + c.hi) / 2), c.mass + ' t to ' + c.lo / 1e3 + ' - ' + c.hi / 1e3 + ' km');
    stage(v, game.t); wait(5); return c.state === 'done';`,
  Gadfly: `const c = accept('inspect', (k) => k.hi > 1.5e6);
    LOG.push('target ' + c.lo / 1e3 + ' x ' + c.hi / 1e3 + ' km');
    ascend(); v.target = c.vessel; node(planRendezvous(v, game.t), 'meet'); node(planMatch(v, game.t), 'match');
    startProgram(v, 'approach'); fly(60 * 3000); wait(2); return c.state === 'done';`,
  Moth: `ascend(); toMoon('lumen'); land(); if (!v.landed) return false;
    LOG.push(runExperiments(v).join(' | ')); ascend(); home();
    return !!game.records['sample:lumen'];`,
  Magpie: `game.tier = 2; const c = accept('retrieve', (k) => k.hi > 1.4e6);
    LOG.push('target ' + c.lo / 1e3 + ' x ' + c.hi / 1e3 + ' km');
    ascend(); v.target = c.vessel; node(planRendezvous(v, game.t), 'meet'); node(planMatch(v, game.t), 'match');
    startProgram(v, 'approach'); fly(60 * 3000);
    startProgram(v, 'dock'); fly(60 * 1500); LOG.push('grabbed ' + v.parts.some((p) => p.id === 'derelict') + ', dv ' + dvLeft());
    node(planDeorbit(v, game.t), 'deorbit'); reenter(); return c.state === 'done';`,
  Mole: `game.tier = 2; const c = accept('ore', (k) => k.body === 'cinder' && k.amount >= 1700);
    ascend(); unfold((d) => d.solar); toMoon('cinder'); land(); if (!v.landed) return false;
    unfold((d) => d.deploy);
    for (let i = 0; i < 60 * 20000 && resTotal(v, 'ore') < c.amount; i++) { simState.warp = 4; simAdvance(1 / 60); }
    simState.warp = 0; LOG.push('mined ' + resTotal(v, 'ore').toFixed(0) + ' kg (' + c.amount + ' asked)');
    for (const p of v.parts) if (partDef(p.id).deploy) p.deployed = false;
    ascend(); home(); return c.state === 'done';`,
  Forge: `game.tier = 3; const c = accept('refine', (k) => k.where === 'cinder' && k.amount >= 2200);
    ascend(); unfold((d) => d.solar); toMoon('cinder'); land(); if (!v.landed) return false;
    unfold((d) => d.deploy); for (const p of v.parts) if (partDef(p.id).isru) p.isruOn = true;
    for (let i = 0; i < 60 * 40000 && c.state === 'active'; i++) { simState.warp = 4; simAdvance(1 / 60); if (i % 600 === 0) careerTick(2); }
    simState.warp = 0; LOG.push('refined ' + ((game.stats.refinedAt || {}).cinder || 0).toFixed(0) + ' kg (' + c.amount + ' asked)');
    return c.state === 'done';`,
  Outpost: `game.tier = 3; const c = accept('station', (k) => k.body === 'vesper' && k.lo >= 5e5);
    ascend(); unfold((d) => d.solar); node(planAltitude(v, game.t, (c.lo + c.hi) / 2), 'orbit in ' + c.lo / 1e3 + ' - ' + c.hi / 1e3 + ' km');
    while (stagesOf(v).length && stagesOf(v)[0].decouple.length) stage(v, game.t); wait(5); return c.state === 'done';`,
  'Lumen Outpost': `game.tier = 3; game.records['orbit:lumen'] = 1; const c = accept('station', (k) => k.body === 'lumen' && k.lo >= 2e5);
    ascend(); unfold((d) => d.solar); toMoon('lumen'); node(planAltitude(v, game.t, (c.lo + c.hi) / 2), 'orbit in ' + c.lo / 1e3 + ' - ' + c.hi / 1e3 + ' km');
    while (stagesOf(v).length && stagesOf(v)[0].decouple.length) stage(v, game.t); wait(5); return c.state === 'done';`,
  Courier: `game.tier = 3;
    const sp = buildParts([['probe', -1], ['port', 0, 'top'], ['adapter', 0, 'bottom'], ['hab', 2, 'bottom'], ['lab', 3, 'bottom'], ['port', 4, 'bottom'], ['array', 3, 'left'], ['array', 3, 'right']]);
    const r0 = R('vesper') + 600e3, ang = 2.0;
    const st = { id: 'v' + nextVesselId++, name: 'Station', kind: 'craft', parts: sp, body: 'vesper', heading: 0, omega: 0, throttle: 0, sas: true, sasMode: 'hold', rcs: false,
      nodes: [], data: [], temp: 290, flags: {}, r: [r0 * Math.cos(ang), r0 * Math.sin(ang)], v: mul([Math.sin(ang), -Math.cos(ang)], Math.sqrt(BODIES.vesper.GM / r0)) };
    putOnRails(st, game.t); game.vessels.push(st);
    const c = accept('cargo', (k) => k.amount >= 1900);
    ascend(); v.target = st.id; node(planRendezvous(v, game.t), 'meet'); node(planMatch(v, game.t), 'match');
    startProgram(v, 'approach'); fly(60 * 3000); v.rcs = true; startProgram(v, 'dock'); fly(60 * 3000);
    return c.state === 'done';`,
};
// the Pelicans fly the Porter's mission with heavier payloads
MISSIONS.Pelican = 'game.tier = 2; ' + MISSIONS.Porter.replace('k.mass >= 1.3', 'k.mass >= 3');
MISSIONS['Pelican Heavy'] = 'game.tier = 4; ' + MISSIONS.Porter.replace('k.mass >= 1.3', 'k.mass >= 4.8');

function flyMission(name) {
  const run = load(FILES);
  run(`var performance = { now: () => Date.now() }; var sound = () => {}; var LOG = [];
       flash = (m) => { if (!/staging|Parachute|Record/.test(m)) LOG.push(Math.round(game.t) + 's ' + m); };`);
  return JSON.parse(run(`(() => {
    newGame(); game.funds = 1e7;
    const d = STOCK.find((s) => s.name === ${JSON.stringify(name)});
    const spec = d.parts.map((x, i) => (i === 0 && d.payload ? ['payload:none', ...x.slice(1)] : x));
    if (d.payload) game.contracts.push({ id: 'none', type: 'payload', state: 'offer', client: 'Test', mass: 1 });
    const parts = buildParts(spec);
    LOG.push('cost ' + vesselCost(parts));
    launchVessel(parts, d.name);
    const v = activeVessel();
    ${COMMON}
    let ok = false;
    try { ok = (() => { ${MISSIONS[name]} })(); } catch (e) { LOG.push('error ' + e.message); }
    LOG.push((ok ? 'DONE' : 'FAILED') + ' after ' + (game.t / 3600).toFixed(1) + ' h of game time');
    return JSON.stringify({ ok, log: LOG });
  })()`));
}

const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(MISSIONS);
let failed = 0;
for (const name of names) {
  const r = flyMission(name);
  console.log('== ' + name + '\n' + r.log.join('\n') + '\n');
  if (!r.ok) failed++;
}
console.log(failed ? failed + ' of ' + names.length + ' missions failed' : 'all ' + names.length + ' missions done');
process.exitCode = failed ? 1 : 0;
