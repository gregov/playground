'use strict';
// Checks the contract rewards against what the stock design tuned for each costs to fly, less what recovery gives
// back (measured in tests/perigee/presets.js). Prints the reward / cost ratio by kind; fails outside 1.1 to 3.5.
// usage: node tests/perigee/economy.js
const load = require('./load.js');
const run = load(['physics.js', 'parts.js', 'vessel.js', 'flight.js', 'autopilot.js', 'sim.js', 'career.js', 'designs.js']);
run(`var performance = { now: () => Date.now() }; var sound = () => {}; flash = () => {}; newGame();`);

const out = run(`(() => {
  // credits back at recovery, near the space center or not (0.6 to 0.95 of the value): the middle
  const BACK = { Sounder: 2600, Moth: 1600, Magpie: 2300, Mole: 8000 };
  const cost = (name, mass) => {
    const d = STOCK.find((s) => s.name === name);
    const spec = d.parts.map((x, i) => (i === 0 && d.payload ? ['cone', ...x.slice(1)] : x));
    return vesselCost(buildParts(spec)) - (BACK[name] || 0);
  };
  const pick = (c) => {
    switch (c.type) {
      case 'satellite': return c.body === 'vesper' ? 'Lark probe' : 'Swift';
      case 'payload': return c.mass <= 1.4 ? 'Porter' : c.mass <= 3.2 ? 'Pelican' : 'Pelican Heavy';
      case 'inspect': return 'Gadfly';
      case 'retrieve': return 'Magpie';
      case 'science':
        if (c.body !== 'vesper') return c.sit === 'landed' ? 'Moth' : 'Swift';
        return c.sit === 'spaceHigh' ? 'Lark probe' : 'Sounder';
      case 'ore': return 'Mole';
      case 'refine': return 'Forge';
      case 'station': return c.body === 'vesper' ? 'Outpost' : 'Lumen Outpost';
      case 'cargo': return 'Courier';
    }
  };
  // a station in orbit, for the cargo contracts
  game.vessels.push({ id: 'vS', name: 'Station', kind: 'craft', parts: [newPart('hab')], body: 'vesper', r: [BODIES.vesper.R + 3e5, 0], v: [0, -2000], nodes: [], data: [] });
  game.records['orbit:lumen'] = 1; game.records['soi:lumen'] = 1; game.records['soi:cinder'] = 1;
  const rows = {};
  for (let tier = 0; tier <= 4; tier++) {
    game.tier = tier;
    for (const type of ['satellite', 'payload', 'inspect', 'retrieve', 'science', 'ore', 'refine', 'station', 'cargo']) {
      for (let k = 0; k < 400; k++) {
        const c = makeContract(type);
        const name = pick(c);
        const r = c.reward / cost(name);
        const key = type + ' / ' + name;
        (rows[key] = rows[key] || []).push(r);
      }
    }
  }
  return JSON.stringify(rows);
})()`);

const rows = JSON.parse(out);
let bad = 0;
const q = (a, f) => a[Math.floor((a.length - 1) * f)];
for (const [k, list] of Object.entries(rows)) {
  list.sort((a, b) => a - b);
  const lo = list[0], hi = list[list.length - 1];
  const flag = lo < 1.1 || hi > 3.5 ? '  <-- out of range' : '';
  if (flag) bad++;
  console.log(k.padEnd(28) + ' min ' + lo.toFixed(2) + '  median ' + q(list, 0.5).toFixed(2) + '  max ' + hi.toFixed(2) + flag);
}
console.log(bad ? bad + ' kinds out of range' : 'all kinds within 1.1 - 3.5');
process.exitCode = bad ? 1 : 0;
