'use strict';
/* Perigee: the stock designs in the assembly hall. Each part: [part, parent index, node, vertical offset].
 * mission: the contract type a design is tuned for (each was flown through its mission by the flight computer,
 * see tests/perigee/presets.js). payload: the first part stands for the client payload of an active contract. */

const STOCK = [
  { name: 'Skylark', note: 'A first hop to the edge of space and back.', parts: [
    ['capsule', -1], ['chute', 0, 'top'], ['shield', 0, 'bottom'], ['dec', 2, 'bottom'],
    ['tank2', 3, 'bottom'], ['tank1', 4, 'bottom'], ['cricket', 5, 'bottom'],
    ['fins', 5, 'left'], ['fins', 5, 'right'],
  ] },
  { name: 'Kestrel I', note: 'One pilot to orbit and home again. Boosters, core, upper stage.', parts: [
    ['capsule', -1], ['chute', 0, 'top'], ['shield', 0, 'bottom'], ['dec', 2, 'bottom'],
    ['tank2', 3, 'bottom'], ['wren', 4, 'bottom'], ['dec', 5, 'bottom'],
    ['tank2', 6, 'bottom'], ['tank2', 7, 'bottom'], ['cricket', 8, 'bottom'],
    ['raddec', 8, 'left'], ['raddec', 8, 'right'], ['kick', 10, 'left'], ['kick', 11, 'right'],
    ['fins', 12, 'left', -2.6], ['fins', 13, 'right', -2.6],
  ] },
  { name: 'Lark probe', mission: 'satellite',
    note: 'A relay satellite for any orbit round Vesper: probe core, antenna, panels, and about 1,500 m/s once in orbit.', parts: [
    ['probe', -1], ['battery', 0, 'bottom'], ['antenna', 0, 'left'], ['panel', 1, 'left'], ['panel', 1, 'right'],
    ['dec', 1, 'bottom'], ['tank2', 5, 'bottom'], ['tank1', 6, 'bottom'], ['wren', 7, 'bottom'], ['dec', 8, 'bottom'],
    ['tank2', 9, 'bottom'], ['tank2', 10, 'bottom'], ['cricket', 11, 'bottom'], ['fins', 11, 'left', -1.1],
    ['fins', 11, 'right', -1.1], ['cone', 0, 'top'] ] },
  { name: 'Sounder', mission: 'science',
    note: 'A sounding rocket: straight up past 80 km, an experiment at each height (E), home under its parachute.', parts: [
    ['capsule', -1], ['chute', 0, 'top'], ['shield', 0, 'bottom'], ['dec', 2, 'bottom'], ['tank2', 3, 'bottom'],
    ['tank2', 4, 'bottom'], ['tank2', 5, 'bottom'], ['cricket', 6, 'bottom'], ['fins', 6, 'left'], ['fins', 6, 'right'],
    ['thermo', 0, 'left'], ['baro', 0, 'right'] ] },
  { name: 'Porter', mission: 'payload', payload: true,
    note: 'A launcher for client payloads up to 1.4 t. The payload goes on top: accept a payload contract first.', parts: [
    ['payload', -1], ['dec', 0, 'bottom'], ['tank2', 1, 'bottom'], ['tank2', 2, 'bottom'], ['wren', 3, 'bottom'],
    ['dec', 4, 'bottom'], ['tank2', 5, 'bottom'], ['tank2', 6, 'bottom'], ['tank2', 7, 'bottom'],
    ['cricket', 8, 'bottom'], ['raddec', 8, 'left'], ['raddec', 8, 'right'], ['kick', 10, 'left'],
    ['kick', 11, 'right'], ['fins', 12, 'left', -2.6], ['fins', 13, 'right', -2.6] ] },
  { name: 'Pelican', mission: 'payload', payload: true,
    note: 'A launcher for client payloads of 1.4 to 3.2 t. The payload goes on top: accept a payload contract first.', parts: [
    ['payload', -1], ['dec', 0, 'bottom'], ['tank4', 1, 'bottom'], ['tank4', 2, 'bottom'], ['cricket', 3, 'bottom'],
    ['dec', 4, 'bottom'], ['adapter', 5, 'bottom'], ['tankM2', 6, 'bottom'], ['tankM2', 7, 'bottom'],
    ['falconet', 8, 'bottom'], ['raddec', 8, 'left'], ['raddec', 8, 'right'], ['hammer', 10, 'left'],
    ['hammer', 11, 'right'], ['fins', 12, 'left', -3.2], ['fins', 13, 'right', -3.2] ] },
  { name: 'Pelican Heavy', mission: 'payload', payload: true,
    note: 'Pelican with a longer core, for client payloads up to 5 t. Accept a payload contract first.', parts: [
    ['payload', -1], ['dec', 0, 'bottom'], ['tank4', 1, 'bottom'], ['tank4', 2, 'bottom'], ['cricket', 3, 'bottom'],
    ['dec', 4, 'bottom'], ['adapter', 5, 'bottom'], ['tankM2', 6, 'bottom'], ['tankM2', 7, 'bottom'],
    ['tankM2', 8, 'bottom'], ['falconet', 9, 'bottom'], ['raddec', 9, 'left'], ['raddec', 9, 'right'],
    ['hammer', 11, 'left'], ['hammer', 12, 'right'], ['fins', 13, 'left', -3.2], ['fins', 14, 'right', -3.2] ] },
  { name: 'Gadfly', mission: 'inspect',
    note: 'A nimble probe to meet a silent satellite: about 1,600 m/s in orbit for the chase.', parts: [
    ['probe', -1], ['battery', 0, 'bottom'], ['panel', 1, 'left'], ['panel', 1, 'right'], ['dec', 1, 'bottom'],
    ['tank2', 4, 'bottom'], ['tank1', 5, 'bottom'], ['wren', 6, 'bottom'], ['dec', 7, 'bottom'],
    ['tank2', 8, 'bottom'], ['tank2', 9, 'bottom'], ['cricket', 10, 'bottom'], ['fins', 10, 'left', -1.1],
    ['fins', 10, 'right', -1.1], ['cone', 0, 'top'] ] },
  { name: 'Swift', mission: 'satellite',
    note: 'A relay satellite with the reach for Lumen: about 2,000 m/s once in orbit round Vesper.', parts: [
    ['probe', -1], ['battery', 0, 'bottom'], ['antenna', 0, 'left'], ['panel', 1, 'left'], ['panel', 1, 'right'],
    ['dec', 1, 'bottom'], ['tank2', 5, 'bottom'], ['tank2', 6, 'bottom'], ['wren', 7, 'bottom'], ['cone', 0, 'top'],
    ['dec', 8, 'bottom'], ['tank2', 10, 'bottom'], ['tank2', 11, 'bottom'], ['cricket', 12, 'bottom'],
    ['fins', 12, 'left', -1.1], ['fins', 12, 'right', -1.1] ] },
  { name: 'Moth', mission: 'science',
    note: 'A sample-return lander for Lumen or Cinder: lands, digs, flies home and rides a heat shield down.', parts: [
    ['probe', -1], ['chute', 0, 'top'], ['scoop', 0, 'left'], ['shield', 0, 'bottom'], ['dec', 3, 'bottom'],
    ['wheel', 4, 'bottom'], ['battery', 5, 'bottom'], ['tank4', 6, 'bottom'], ['tank4', 7, 'bottom'],
    ['wren', 8, 'bottom'], ['legs', 8, 'left'], ['legs', 8, 'right'], ['panel', 7, 'left'], ['panel', 7, 'right'],
    ['dec', 9, 'bottom'], ['adapter', 14, 'bottom'], ['tankM2', 15, 'bottom'], ['tankM2', 16, 'bottom'],
    ['falconet', 17, 'bottom'], ['raddec', 17, 'left'], ['raddec', 17, 'right'], ['hammer', 19, 'left'],
    ['hammer', 20, 'right'], ['fins', 21, 'left', -3.2], ['fins', 22, 'right', -3.2] ] },
  { name: 'Magpie', mission: 'retrieve',
    note: 'A claw, RCS and a heat shield: grabs a dead satellite and brings it down under two parachutes.', parts: [
    ['probe', -1], ['claw', 0, 'top'], ['radchute', 0, 'left'], ['radchute', 0, 'right'], ['shield', 0, 'bottom'],
    ['dec', 4, 'bottom'], ['mono', 5, 'bottom'], ['tank2', 6, 'bottom'], ['tank4', 7, 'bottom'],
    ['wren', 8, 'bottom'], ['rcs', 6, 'left'], ['rcs', 6, 'right'], ['panel', 7, 'left'], ['panel', 7, 'right'],
    ['dec', 9, 'bottom'], ['tank2', 14, 'bottom'], ['tank2', 15, 'bottom'], ['tank2', 16, 'bottom'],
    ['cricket', 17, 'bottom'], ['raddec', 17, 'left'], ['raddec', 17, 'right'], ['kick', 19, 'left'],
    ['kick', 20, 'right'], ['fins', 21, 'left', -2.6], ['fins', 22, 'right', -2.6] ] },
  { name: 'Mole', mission: 'ore',
    note: 'A Cinder miner: lands, drills 1.8 t of ore, flies it home behind a wide heat shield.', parts: [
    ['probe', -1], ['chute', 0, 'top'], ['wheel', 0, 'bottom'], ['battery', 2, 'bottom'], ['adapter', 3, 'bottom'],
    ['oretank', 4, 'bottom'], ['shield2', 5, 'bottom'], ['dec2', 6, 'bottom'], ['tankM4', 7, 'bottom'],
    ['kite', 8, 'bottom'], ['legs', 8, 'left'], ['legs', 8, 'right'], ['drill', 5, 'left'], ['array', 4, 'left'],
    ['array', 4, 'right'], ['radchute', 5, 'right'], ['dec2', 9, 'bottom'], ['tankM2', 16, 'bottom'],
    ['tankM2', 17, 'bottom'], ['tankM2', 18, 'bottom'], ['tankM2', 19, 'bottom'], ['falconet', 20, 'bottom'],
    ['raddec', 20, 'left'], ['raddec', 20, 'right'], ['hammer', 22, 'left'], ['hammer', 23, 'right'],
    ['fins', 24, 'left', -3.2], ['fins', 25, 'right', -3.2] ] },
  { name: 'Forge', mission: 'refine',
    note: 'A refinery lander for Cinder: drill, ore tank, refinery and four solar wings. It stays there.', parts: [
    ['probe', -1], ['wheel', 0, 'bottom'], ['battery', 1, 'bottom'], ['adapter', 2, 'bottom'], ['isru', 3, 'bottom'],
    ['oretank', 4, 'bottom'], ['tankM4', 5, 'bottom'], ['kite', 6, 'bottom'], ['legs', 6, 'left'],
    ['legs', 6, 'right'], ['drill', 5, 'left'], ['array', 4, 'left'], ['array', 4, 'right'], ['array', 3, 'left'],
    ['array', 3, 'right'], ['dec2', 7, 'bottom'], ['tankM8', 15, 'bottom'], ['tankM4', 16, 'bottom'],
    ['talon', 17, 'bottom'], ['raddec', 17, 'left'], ['raddec', 17, 'right'], ['hammer', 19, 'left'],
    ['hammer', 20, 'right'], ['fins', 21, 'left', -3.2], ['fins', 22, 'right', -3.2] ] },
  { name: 'Outpost', mission: 'station',
    note: 'A station in one launch: habitat, lab, two docking ports, solar wings. Orbits round Vesper.', parts: [
    ['probe', -1], ['port', 0, 'top'], ['adapter', 0, 'bottom'], ['hab', 2, 'bottom'], ['lab', 3, 'bottom'],
    ['port', 4, 'bottom'], ['array', 3, 'left'], ['array', 3, 'right'], ['dec', 5, 'bottom'],
    ['adapter', 8, 'bottom'], ['tankM4', 9, 'bottom'], ['kite', 10, 'bottom'], ['dec2', 11, 'bottom'],
    ['tankM8', 12, 'bottom'], ['talon', 13, 'bottom'], ['raddec', 13, 'left'], ['raddec', 13, 'right'],
    ['hammer', 15, 'left'], ['hammer', 16, 'right'], ['fins', 17, 'left', -3.2], ['fins', 18, 'right', -3.2] ] },
  { name: 'Lumen Outpost', mission: 'station',
    note: 'The Outpost on a bigger upper stage, with the reach to build the station round Lumen.', parts: [
    ['probe', -1], ['port', 0, 'top'], ['adapter', 0, 'bottom'], ['hab', 2, 'bottom'], ['lab', 3, 'bottom'],
    ['port', 4, 'bottom'], ['array', 3, 'left'], ['array', 3, 'right'], ['dec', 5, 'bottom'],
    ['adapter', 8, 'bottom'], ['tankM8', 9, 'bottom'], ['kite', 10, 'bottom'], ['dec2', 11, 'bottom'],
    ['tankM8', 12, 'bottom'], ['tankM4', 13, 'bottom'], ['talon', 14, 'bottom'], ['raddec', 14, 'left'],
    ['raddec', 14, 'right'], ['hammer', 16, 'left'], ['hammer', 17, 'right'], ['fins', 18, 'left', -3.2],
    ['fins', 19, 'right', -3.2] ] },
  { name: 'Courier', mission: 'cargo',
    note: 'Two tonnes of supplies in cargo pods, a docking port on the nose and RCS to dock with a station.', parts: [
    ['probe', -1], ['port', 0, 'top'], ['battery', 0, 'bottom'], ['mono', 2, 'bottom'], ['rcs', 3, 'left'],
    ['rcs', 3, 'right'], ['cargo', 3, 'bottom'], ['cargo', 6, 'bottom'], ['panel', 2, 'left'], ['panel', 2, 'right'],
    ['tank4', 7, 'bottom'], ['tank4', 10, 'bottom'], ['cricket', 11, 'bottom'], ['dec', 12, 'bottom'],
    ['adapter', 13, 'bottom'], ['tankM2', 14, 'bottom'], ['tankM2', 15, 'bottom'], ['falconet', 16, 'bottom'],
    ['raddec', 16, 'left'], ['raddec', 16, 'right'], ['hammer', 18, 'left'], ['hammer', 19, 'right'],
    ['fins', 20, 'left', -3.2], ['fins', 21, 'right', -3.2] ] },
];

// a stock design's parts, with the heaviest active client payload in place of the placeholder; or an error
function designSpec(d) {
  if (!d.payload) return { spec: d.parts };
  const c = game.contracts.filter((k) => k.state === 'active' && k.type === 'payload').sort((x, y) => y.mass - x.mass)[0];
  if (!c) return { err: d.name + ' carries a client payload: accept a payload contract first.' };
  return { spec: d.parts.map((x, i) => (i === 0 ? ['payload:' + c.id, ...x.slice(1)] : x)) };
}

// a design (tuples, or parts saved from the assembly hall) as fresh parts, laid out
function buildParts(spec) {
  const parts = spec.map((x) => {
    const [id, parent, node, off] = Array.isArray(x) ? x : [x.id, x.parent, x.node, x.off];
    const p = newPart(id);
    p.parent = parent; p.node = node || null;
    if (off) p.off = off;
    return p;
  });
  // mirrored pairs: side parts added together on both sides of the same or of twin parents
  parts.forEach((p, i) => {
    if (p.node !== 'left') return;
    const j = parts.findIndex((q, k) => k > i && q.id === p.id && q.node === 'right' && (q.off || 0) === (p.off || 0) &&
      (q.parent === p.parent || parts[q.parent].twin === p.parent));
    if (j >= 0) { p.twin = j; parts[j].twin = i; }
  });
  parts.forEach((p, i) => {
    if (p.twin != null || p.parent < 0) return;
    const pt = parts[p.parent].twin;
    if (pt == null) return;
    const j = parts.findIndex((q, k) => k !== i && q.id === p.id && q.parent === pt && q.node === p.node && q.twin == null);
    if (j >= 0) { p.twin = j; parts[j].twin = i; }
  });
  layout(parts);
  return parts;
}

const saveSpec = (parts) => parts.map((p) => {
  const o = { id: p.id, parent: p.parent, node: p.node };
  if (p.off) o.off = p.off;
  return o;
});
