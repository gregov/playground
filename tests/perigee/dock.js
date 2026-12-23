'use strict';
// Two craft in orbit round Vesper: the chaser meets the target (Lambert), closes in and docks with RCS, all by the
// flight computer. usage: node tests/perigee/dock.js
const load = require('./load.js');
const run = load(['physics.js', 'parts.js', 'vessel.js', 'flight.js', 'autopilot.js', 'sim.js', 'career.js', 'designs.js']);
run(`var performance = { now: () => Date.now() }; var sound = () => {}; var LOG = [];
     flash = (m) => LOG.push(Math.round(game.t) + 's ' + m);`);
console.log(run(`(() => {
  newGame();
  game.vessels = game.vessels.filter((v) => v.kind === 'craft');
  const V = BODIES.vesper;
  const mk = (name, spec, alt, ang) => {
    const r0 = V.R + alt, vc = Math.sqrt(V.GM / r0);
    const v = { id: 'v' + nextVesselId++, name, kind: 'craft', parts: buildParts(spec), body: 'vesper', heading: ang + Math.PI / 2, omega: 0,
      throttle: 0, sas: true, sasMode: 'hold', rcs: false, nodes: [], data: [], temp: 290, flags: {},
      r: mul(fromAngle(ang), r0), v: mul(fromAngle(ang - Math.PI / 2), vc) };
    putOnRails(v, 0); game.vessels.push(v); return v;
  };
  const station = mk('Station', [['hab', -1], ['port', 0, 'top'], ['port', 0, 'bottom'], ['array', 0, 'left'], ['array', 0, 'right']], 200e3, 1.2);
  const ferry = mk('Ferry', [['port', -1], ['probe', 0, 'bottom'], ['mono', 1, 'bottom'], ['tank2', 2, 'bottom'], ['wren', 3, 'bottom'],
    ['rcs', 2, 'left'], ['rcs', 2, 'right'], ['rcs', 3, 'left', -0.5], ['rcs', 3, 'right', -0.5], ['battery', 1, 'top'], ['panel', 3, 'left'], ['panel', 3, 'right']], 100e3, 0);
  game.activeId = ferry.id;
  const v = ferry;
  v.target = station.id;
  stage(v, 0); v.throttle = 0;
  LOG.push('rdv: ' + (planRendezvous(v, 0) || 'ok') + ' nodes ' + v.nodes.map((n) => Math.round(n.t) + ':' + Math.hypot(n.pro, n.rad).toFixed(0)).join(' '));
  planPath(v, 0);
  const fly = (limit) => {
    for (let i = 0; i < limit && !v.dead && v.ap; i++) {
      const wt = v.ap && v.ap.warpTo;
      simState.warp = wt && game.t < wt - 2000 ? 6 : wt && game.t < wt - 200 ? 4 : wt && game.t < wt - 30 ? 2 : 0;
      simAdvance(1 / 60);
    }
    simState.warp = 0;
  };
  startProgram(v, 'node', { chain: true });
  fly(60 * 3000);
  syncState(station, game.t);
  LOG.push('after burns: dist ' + len(sub(station.r, v.r)).toFixed(0) + ' m, rel ' + len(sub(station.v, v.v)).toFixed(2) + ' m/s');
  startProgram(v, 'approach', { stopAt: 50 });
  fly(60 * 1500);
  syncState(station, game.t);
  LOG.push('after approach: dist ' + len(sub(station.r, v.r)).toFixed(1) + ' m, rel ' + len(sub(station.v, v.v)).toFixed(2) + ' m/s, mono ' + resTotal(v, 'mono').toFixed(0));
  v.rcs = true;
  startProgram(v, 'dock');
  let i = 0;
  for (; i < 60 * 900 && v.ap; i++) { simAdvance(1 / 60); if (i % 1800 === 0 && v.ap && v.ap.dockInfo) LOG.push('  dock ' + JSON.stringify(v.ap.dockInfo)); }
  const a = activeVessel();
  LOG.push('end: active ' + (a && a.name) + ', parts ' + (a && a.parts.length) + ', vessels ' + game.vessels.map((x) => x.name).join(',') + ', mono ' + (a ? resTotal(a, 'mono').toFixed(0) : '-') + ', t ' + (i / 60).toFixed(0) + ' s');
  return LOG.join('\\n');
})()`));
