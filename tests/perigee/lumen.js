'use strict';
// A lander placed in low orbit round Vesper flies to Lumen, lands, takes off and comes home, all by the
// flight computer. usage: node tests/perigee/lumen.js
const load = require('./load.js');
const run = load(['physics.js', 'parts.js', 'vessel.js', 'flight.js', 'autopilot.js', 'sim.js', 'career.js', 'designs.js']);
run(`var performance = { now: () => Date.now() }; var sound = () => {}; var LOG = [];
     flash = (m) => LOG.push(Math.round(game.t) + 's ' + m);`);
console.log(run(`(() => {
  newGame();
  const parts = buildParts([['probe', -1], ['battery', 0, 'bottom'], ['tank4', 1, 'bottom'], ['tank4', 2, 'bottom'], ['wren', 3, 'bottom'],
    ['legs', 3, 'left'], ['legs', 3, 'right'], ['panel', 2, 'left'], ['panel', 2, 'right'], ['scoop', 1, 'left']]);
  const V = BODIES.vesper, r0 = V.R + 100e3;
  const v = { id: 'v' + nextVesselId++, name: 'Test lander', kind: 'craft', parts, body: 'vesper', heading: 0, omega: 0, throttle: 0,
    sas: true, sasMode: 'hold', rcs: false, nodes: [], data: [], temp: 290, flags: {}, r: [r0, 0], v: [0, -Math.sqrt(V.GM / r0)] };
  putOnRails(v, 0); game.vessels.push(v); game.activeId = v.id;
  const R = (b) => BODIES[b].R;
  const orbitStr = () => { const o = v.orbit || orbitOf(bodyOf(v).GM, v.r, v.v, game.t); return v.body + ' ' + ((o.pe - R(v.body)) / 1e3).toFixed(1) + ' x ' + (o.e < 1 ? ((o.ap - R(v.body)) / 1e3).toFixed(1) : 'esc') + ' km'; };
  const dvLeft = () => deltaV(v, 0).reduce((s, x) => s + x.dv, 0).toFixed(0);
  const fly = (limit) => {
    for (let i = 0; i < limit && !v.dead && v.ap; i++) {
      const wt = v.ap && v.ap.warpTo;
      simState.warp = wt && game.t < wt - 2000 ? 7 : wt && game.t < wt - 200 ? 5 : wt && game.t < wt - 30 ? 2 : 0;
      simAdvance(1 / 60);
    }
    simState.warp = 0;
  };
  LOG.push('start ' + orbitStr() + ', dv ' + dvLeft());
  LOG.push('transfer: ' + (planMoonTransfer(v, game.t, 'lumen') || 'ok') + ', nodes ' + v.nodes.map((n) => n.pro.toFixed(0)).join(' / '));
  planPath(v, game.t);
  startProgram(v, 'node', { chain: true });
  fly(60 * 6000);
  LOG.push('after transfer: ' + orbitStr() + ', dv ' + dvLeft());
  startProgram(v, 'land');
  let maxSpd = 0;
  fly(60 * 3000);
  LOG.push('landing: landed ' + !!v.landed + (v.landed ? ' biome ' + biome(bodyOf(v), v.landed.lon) : '') + ', dv ' + dvLeft());
  if (!v.landed) return LOG.join('\\n');
  LOG.push(runExperiments(v).join(' | '));
  startProgram(v, 'ascent');
  fly(60 * 3000);
  LOG.push('ascent: ' + orbitStr() + ', dv ' + dvLeft());
  if (v.dead || v.landed || v.body !== 'lumen') return LOG.join('\\n');
  LOG.push('return: ' + (planReturn(v, game.t, 35e3) || 'ok'));
  planPath(v, game.t);
  startProgram(v, 'node');
  fly(60 * 6000);
  planPath(v, game.t);
  const segs = v.plan[0] || [];
  LOG.push('after return burn: ' + segs.map((s) => s.body.id + ':' + s.end + ' pe ' + ((s.orbit.pe - s.body.R) / 1e3).toFixed(1)).join(' -> ') + ', dv ' + dvLeft());
  return LOG.join('\\n');
})()`));
