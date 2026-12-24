'use strict';
// Flies the stock designs with the flight computer, headless, and prints what happened.
// usage: node tests/perigee/ascent.js
const load = require('./load.js');
const FILES = ['physics.js', 'parts.js', 'vessel.js', 'flight.js', 'autopilot.js', 'sim.js', 'career.js', 'designs.js'];

function fly(design, script) {
  const run = load(FILES);
  run(`var performance = { now: () => Date.now() }; var sound = () => {}; var LOG = [];
       flash = (m) => LOG.push(fmt(game.t) + ' ' + m);
       function fmt(t) { return 'T+' + Math.round(t - (game.launchT || 0)) + 's'; }`);
  return run(`(() => {
    newGame();
    const d = STOCK.find((s) => s.name === ${JSON.stringify(design)});
    const err = launchVessel(buildParts(d.parts), d.name);
    if (err) return err;
    const v = activeVessel();
    game.launchT = game.t;
    ${script}
    return LOG.join('\\n');
  })()`);
}

const ASCENT = `
  startProgram(v, 'ascent');
  let maxQ = 0;
  for (let i = 0; i < 60 * 900 && !v.dead; i++) {
    simAdvance(1 / 60);
    maxQ = Math.max(maxQ, v.q || 0);
    if (!v.ap) break;
  }
  const o = v.orbit || orbitOf(bodyOf(v).GM, v.r, v.v, game.t);
  const R = bodyOf(v).R;
  LOG.push('end: ap ' + ((o.ap - R) / 1e3).toFixed(1) + ' km, pe ' + ((o.pe - R) / 1e3).toFixed(1) + ' km, maxQ ' + (maxQ / 1e3).toFixed(1) + ' kPa');
  const dv = deltaV(v, 0); LOG.push('dv left ' + dv.reduce((s, x) => s + x.dv, 0).toFixed(0) + ' m/s, mass ' + (massProps(v).m / 1e3).toFixed(2) + ' t, parts ' + v.parts.length);
`;

const which = process.argv[2] || 'Kestrel I';
if (process.argv[3] !== 'return') console.log(fly(which, ASCENT));

// to orbit, then down again: deorbit burn, drop the stage, ride the heat shield, parachutes
const RETURN = ASCENT + `
  let maxT = 0, maxG = 0, maxFlux = 0;
  LOG.push('plan deorbit: ' + (planDeorbit(v, game.t) || 'ok') + ', dv ' + len(nodeDv(v, v.nodes[0] || {pro:0,rad:0,frame:null})).toFixed(1));
  planPath(v, game.t);
  startProgram(v, 'node');
  for (let i = 0; i < 60 * 3000 && !v.dead && v.ap; i++) { simState.warp = v.ap && v.ap.warpTo && game.t < v.ap.warpTo - 30 ? 5 : 0; simAdvance(1 / 60); }
  simState.warp = 0;
  const o2 = orbitOf(bodyOf(v).GM, v.r, v.v, game.t);
  LOG.push('after burn pe ' + ((o2.pe - bodyOf(v).R) / 1e3).toFixed(1) + ' km');
  // drop everything below the capsule
  while (stagesOf(v).length && stagesOf(v)[0].decouple.length) stage(v, game.t);
  v.sas = true; v.sasMode = 'retro';
  for (let i = 0; i < 60 * 3000 && !v.dead && !v.landed; i++) {
    simState.warp = len(v.r) - bodyOf(v).R > 72e3 ? 5 : 0;
    simAdvance(1 / 60);
    maxT = Math.max(maxT, v.temp || 0); maxG = Math.max(maxG, v.gforce || 0); maxFlux = Math.max(maxFlux, v.heatFlux || 0);
    if (!v.parts.some((p) => p.chute) && len(sub(v.v, spinVel(bodyOf(v), v.r))) < 400 && len(v.r) - bodyOf(v).R < 15e3) for (const p of v.parts) if (partDef(p.id).chute) p.chute = 'armed';
  }
  const sh = v.parts.find((p) => p.id === 'shield');
  LOG.push('down: landed ' + !!v.landed + ', max temp ' + maxT.toFixed(0) + ' K, max g ' + maxG.toFixed(1) + ', peak flux ' + (maxFlux / 1e3).toFixed(0) + ' kW/m2, ablator left ' + (sh ? sh.res.ablator.toFixed(0) : '-'));
  if (v.landed) { const r = recoverVessel(v); LOG.push('recovered ' + JSON.stringify(r)); }
`;
if (process.argv[3] === 'return') console.log(fly(which, RETURN));
