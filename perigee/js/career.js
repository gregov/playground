'use strict';
/* Perigee: the career. Money pays for parts; contracts pay money and science; science buys research tiers,
 * which unlock parts. Data and samples are worth science when brought home (data can be sent home for half).
 * Rewards are set against the cost of the stock design tuned for each kind of contract: about 1.3 to 2.5 times
 * what it costs to fly, less what comes back (tests/perigee/economy.js checks it). */

const SAVE_KEY = 'perigee.save';
const TIERS = [
  { cost: 0, name: 'Basic rocketry' },
  { cost: 25, name: 'Orbital flight' },
  { cost: 90, name: 'Deep space and docking' },
  { cost: 220, name: 'Industry and stations' },
  { cost: 450, name: 'Advanced propulsion' },
];
const SITS = ['landed', 'splashed', 'flyingLow', 'flyingHigh', 'spaceLow', 'spaceHigh'];
const SIT_NAME = { landed: 'landed on', splashed: 'splashed down on', flyingLow: 'flying low over', flyingHigh: 'flying high over',
  spaceLow: 'in space near', spaceHigh: 'in space high over' };
const EXPS = {
  temp: { name: 'Temperature scan', base: 4, sits: SITS, biome: ['landed', 'splashed', 'flyingLow'] },
  pressure: { name: 'Pressure reading', base: 5, sits: SITS, biome: ['landed', 'splashed'] },
  seismic: { name: 'Seismic record', base: 12, sits: ['landed'], biome: ['landed'] },
  gravity: { name: 'Gravity survey', base: 14, sits: ['landed', 'spaceLow', 'spaceHigh'], biome: ['landed', 'spaceLow'] },
  sample: { name: 'Surface sample', base: 22, sits: ['landed', 'splashed'], biome: ['landed', 'splashed'], sample: true },
  report: { name: 'Crew report', base: 3, sits: SITS, biome: ['landed', 'splashed', 'flyingLow', 'spaceLow'] },
};
const BODY_SCI = {
  vesper: { landed: 0.3, splashed: 0.4, flyingLow: 0.7, flyingHigh: 0.9, spaceLow: 1, spaceHigh: 1.5 },
  lumen: { landed: 4, spaceLow: 2.5, spaceHigh: 2 },
  cinder: { landed: 5, spaceLow: 3, spaceHigh: 2.5 },
};

let game = null;

function newGame() {
  nextVesselId = 1;
  game = { version: 1, t: 0, funds: 60000, science: 0, tier: 0, vessels: [], activeId: null, contracts: [], sci: {},
    designs: [], stats: {}, records: {}, nextId: 1, offersAt: -1, paused: false };
  spawnAsteroid('Rock 2207', 2.6e6, 5.2e6, 0.4, 2.0, 140);
  spawnAsteroid('Rock 0419', 7.0e6, 8.4e6, 2.6, 4.0, 260);
  refreshOffers();
}

// ---------- spawning things in orbit ----------

function spawnInOrbit(name, kind, part, body, rp, ra, w, phase) {
  const b = BODIES[body];
  const a = (rp + ra) / 2, e = (ra - rp) / (ra + rp);
  const p = a * (1 - e * e);
  const o = { GM: b.GM, e, p, a, w, dir: -1, t0: game.t, degenerate: false };
  const nu = phase;
  const s = stateAtNu(o, nu);
  const v = { id: 'v' + nextVesselId++, name, kind, parts: [part], body, r: s.r, v: s.v, heading: Math.random() * 6,
    omega: 0.02, throttle: 0, sas: false, rcs: false, nodes: [], data: [], temp: 200 };
  layout(v.parts);
  putOnRails(v, game.t);
  game.vessels.push(v);
  return v;
}

function spawnAsteroid(name, rp, ra, w, phase, tonnes) {
  const p = newPart('asteroid');
  p.m = tonnes;
  const k = Math.cbrt(tonnes / 140);
  p.w = 12 * k; p.h = 10 * k;
  p.res = { ore: tonnes * 400 };
  p.cap = { ore: tonnes * 400 };
  p.seed = Math.floor(Math.random() * 1e6);
  return spawnInOrbit(name, 'asteroid', p, 'vesper', BODIES.vesper.R + rp, BODIES.vesper.R + ra, w, phase);
}

// ---------- science ----------

function sciKey(exp, v) {
  const b = bodyOf(v), sit = situation(v);
  const bi = EXPS[exp].biome.includes(sit) ? biome(b, v.landed ? v.landed.lon : surfaceLon(b, v.r, game.t)) : '';
  return { key: exp + '@' + b.id + ':' + sit + (bi ? ':' + bi : ''), sit, bi, body: b };
}
function sciValue(exp, body, sit, key) {
  const mult = (BODY_SCI[body.id] || {})[sit] || 1;
  return EXPS[exp].base * mult * 0.5 ** (game.sci[key] || 0);
}
const sciTitle = (exp, k) => EXPS[exp].name + ': ' + SIT_NAME[k.sit] + ' ' + k.body.name + (k.bi ? ' (' + k.bi + ')' : '');

function sampleRoom(v) {
  const cap = v.parts.reduce((s, p) => s + (partDef(p.id).samples || 0), 0);
  return cap - v.data.filter((d) => d.sample).length;
}

// run every instrument that can work here; returns the messages
function runExperiments(v) {
  const out = [];
  const seen = new Set();
  for (const p of v.parts) {
    const exp = partDef(p.id).exp;
    if (!exp || seen.has(exp)) continue;
    seen.add(exp);
    const sit = situation(v);
    if (!EXPS[exp].sits.includes(sit)) { out.push(EXPS[exp].name + ': nothing to measure ' + SIT_NAME[sit].replace(/ (near|over|on)$/, '') + '.'); continue; }
    const k = sciKey(exp, v);
    if (v.data.some((d) => d.key === k.key)) { out.push(EXPS[exp].name + ': already held.'); continue; }
    if (EXPS[exp].sample && sampleRoom(v) <= 0) { out.push('No room for another sample.'); continue; }
    const value = sciValue(exp, k.body, k.sit, k.key);
    v.data.push({ key: k.key, exp, title: sciTitle(exp, k), value, sample: !!EXPS[exp].sample, body: k.body.id });
    out.push(sciTitle(exp, k) + ': ' + value.toFixed(1) + ' science' + (value < 0.5 ? ' (nothing new)' : '') + '.');
  }
  if (!out.length) out.push('No instruments on board.');
  return out;
}

function antennaRange(v) {
  let r = 0;
  for (const p of v.parts) { const a = partDef(p.id).antenna; if (a && (!partDef(p.id).deploy || p.deployed)) r = Math.max(r, a.range); }
  return r;
}
function distFromHome(v) {
  const b = bodyOf(v);
  return len(b.parent ? add(v.r, bodyState(b, game.t).r) : v.r) - BODIES.vesper.R;
}

function transmitData(v) {
  const range = antennaRange(v);
  if (!range) return 'No antenna (a dish must be unfolded with U).';
  if (distFromHome(v) > range) return 'Out of range: ' + Math.round(distFromHome(v) / 1e3) + ' km from home.';
  const send = v.data.filter((d) => !d.sample);
  if (!send.length) return 'No data to send (samples must come home).';
  let got = 0;
  for (const d of send) {
    const cost = 10 * Math.max(1, d.value);
    if (resTotal(v, 'power') < cost) return 'Not enough charge to send the rest.' + (got ? ' Sent ' + got.toFixed(1) + ' science.' : '');
    resDraw(v, 'power', cost);
    const val = sciValue(d.exp, BODIES[d.body], d.key.split(':')[1], d.key) * 0.5;
    game.science += val; got += val;
    game.sci[d.key] = (game.sci[d.key] || 0) + 1;
    v.data = v.data.filter((x) => x !== d);
    onEvent('science', v, d);
  }
  return 'Sent home: ' + got.toFixed(1) + ' science.';
}

// ---------- research ----------

function buyTier() {
  const next = TIERS[game.tier + 1];
  if (!next || game.science < next.cost) return false;
  game.science -= next.cost;
  game.tier++;
  return true;
}

function partsAvailable() {
  const list = PARTS.filter((p) => p.tier <= game.tier);
  for (const c of game.contracts) if (c.state === 'active' && c.type === 'payload') list.push(payloadPart(c));
  return list;
}

// ---------- recovery ----------

function recoverVessel(v) {
  if (!v.landed || v.body !== 'vesper') return null;
  const dist = Math.abs(wrapPi(v.landed.lon));
  const factor = dist < 0.03 ? 0.95 : Math.max(0.6, 0.95 - dist * 0.25);
  const value = Math.round(vesselCost(v.parts.filter((p) => !partDef(p.id).payload && !partDef(p.id).rock)) * factor);
  let sci = 0;
  for (const d of v.data) {
    const val = sciValue(d.exp, BODIES[d.body], d.key.split(':')[1], d.key);
    sci += val;
    game.sci[d.key] = (game.sci[d.key] || 0) + 1;
  }
  game.funds += value;
  game.science += sci;
  const notes = onEvent('recovered', v) || [];
  game.vessels = game.vessels.filter((x) => x !== v);
  if (game.activeId === v.id) game.activeId = null;
  return { value, factor, sci, notes };
}

// ---------- contracts ----------

const CLIENTS = ['Halcyon Telecom', 'Brightwater Weather', 'Orbweaver Labs', 'Northlight Survey', 'Tessel Mapping',
  'Vesper Science Council', 'Ferrous Prospects', 'Quill Broadcasting'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const roundTo = (x, k) => Math.round(x / k) * k;

const RECORDS = [
  { id: 'alt10', title: 'Reach 10 km', reward: 2500, sci: 2 },
  { id: 'space', title: 'Reach space (70 km)', reward: 6000, sci: 5 },
  { id: 'orbit', title: 'Orbit Vesper', reward: 12000, sci: 10 },
  { id: 'returnOrbit', title: 'Bring a craft home from orbit', reward: 9000, sci: 8 },
  { id: 'soi:cinder', title: 'Reach Cinder', reward: 12000, sci: 10 },
  { id: 'orbit:cinder', title: 'Orbit Cinder', reward: 16000, sci: 12 },
  { id: 'land:cinder', title: 'Land on Cinder', reward: 26000, sci: 20 },
  { id: 'soi:lumen', title: 'Reach Lumen', reward: 15000, sci: 12 },
  { id: 'orbit:lumen', title: 'Orbit Lumen', reward: 20000, sci: 15 },
  { id: 'land:lumen', title: 'Land on Lumen', reward: 32000, sci: 25 },
  { id: 'sample:lumen', title: 'Bring a sample home from Lumen', reward: 45000, sci: 40 },
  { id: 'dock', title: 'Dock two craft', reward: 20000, sci: 10 },
  { id: 'station', title: 'Put a habitat in orbit', reward: 35000, sci: 20 },
];

function record(id) {
  if (game.records[id]) return;
  const r = RECORDS.find((x) => x.id === id);
  if (!r) return;
  game.records[id] = game.t;
  game.funds += r.reward;
  game.science += r.sci;
  flash('Record: ' + r.title + '! +' + money(r.reward) + ', +' + r.sci + ' science.');
  sound('reward');
}

const money = (x) => (x < 0 ? '-' : '') + '\u20a1' + Math.abs(Math.round(x)).toLocaleString('en-US');
const km = (m) => (m / 1000).toLocaleString('en-US', { maximumFractionDigits: 0 }) + ' km';

function makeContract(type) {
  const id = 'c' + game.nextId++;
  const c = { id, type, state: 'offer', client: pick(CLIENTS) };
  const V = BODIES.vesper;
  if (type === 'satellite') {
    const body = game.records['orbit:lumen'] && Math.random() < 0.35 ? 'lumen' : 'vesper';
    const b = BODIES[body];
    const lo = body === 'vesper' ? roundTo(150e3 + Math.random() * 1500e3, 10e3) : roundTo(60e3 + Math.random() * 500e3, 10e3);
    const hi = roundTo(lo * (1.15 + Math.random() * 0.6), 10e3);
    Object.assign(c, { body, lo, hi, title: 'Relay satellite round ' + b.name,
      desc: 'Put a working satellite (probe core, antenna, solar panels or generator) in an orbit round ' + b.name +
        ' with periapsis and apoapsis between ' + km(lo) + ' and ' + km(hi) + '.',
      reward: roundTo(body === 'vesper' ? 13000 + hi / 300 : 20000 + hi / 100, 500), sci: body === 'vesper' ? 6 : 15 });
  } else if (type === 'payload') {
    // light ones (Porter's) or, from tier 1, heavy ones of 2 t and more (Pelican's): nothing falls between
    const heavy = game.tier >= 1 && Math.random() < 0.5;
    const mass = Math.round((heavy ? 2 + Math.random() * 0.75 * game.tier : 0.6 + Math.random() * 0.8) * 10) / 10;
    const lo = roundTo(90e3 + Math.random() * 600e3, 10e3), hi = roundTo(lo * 1.3 + 30e3, 10e3);
    Object.assign(c, { mass, lo, hi, title: 'Launch a ' + mass + ' t payload',
      desc: c.client + ' needs their ' + mass + ' t satellite released in an orbit round Vesper between ' + km(lo) +
        ' and ' + km(hi) + '. The payload is in the assembly hall under Contracts. Losing it voids the contract.',
      reward: roundTo(12000 + mass * 11000 + hi / 150, 500), sci: 2 });
  } else if (type === 'inspect' || type === 'retrieve') {
    const lo = roundTo(130e3 + Math.random() * 700e3, 10e3), hi = roundTo(lo + Math.random() * (type === 'inspect' ? 900e3 : 700e3), 10e3);
    const name = pick(['Pathcrest', 'Sondra', 'Kite', 'Lodestar', 'Harrow', 'Vigil']) + '-' + (2 + Math.floor(Math.random() * 30));
    Object.assign(c, { satName: name, lo, hi,
      title: (type === 'inspect' ? 'Inspect ' : 'Bring home ') + name,
      desc: type === 'inspect'
        ? 'The old satellite ' + name + ' has gone silent at ' + km(lo) + ' x ' + km(hi) + '. Fly within 50 m of it, matching its speed to under 2 m/s.'
        : 'Grab the dead satellite ' + name + ' (' + km(lo) + ' x ' + km(hi) + ') with a grapple claw and bring it down on Vesper for recovery.',
      reward: type === 'inspect' ? roundTo(11000 + hi / 200, 500) : roundTo(30000 + hi / 100, 500), sci: type === 'inspect' ? 8 : 20 });
  } else if (type === 'science') {
    const opts = [];
    for (const [exp, e] of Object.entries(EXPS)) {
      if (exp === 'report') continue;
      const tierOk = { temp: 0, pressure: 0, seismic: 1, sample: 1, gravity: 2 }[exp] <= game.tier;
      if (!tierOk) continue;
      for (const body of ['vesper', 'lumen', 'cinder']) {
        if (body !== 'vesper' && !game.records['soi:' + body] && game.tier < 2) continue;
        // landed on Vesper is the launch pad itself: no contract for that
        for (const sit of e.sits) if (BODY_SCI[body][sit] && !(body === 'vesper' && sit === 'landed')) opts.push({ exp, body, sit });
      }
    }
    const o = pick(opts);
    const b = BODIES[o.body];
    Object.assign(c, o, { title: EXPS[o.exp].name + ', ' + SIT_NAME[o.sit] + ' ' + b.name,
      desc: 'Bring home (or send home) a ' + EXPS[o.exp].name.toLowerCase() + ' taken ' + SIT_NAME[o.sit] + ' ' + b.name + '.',
      // a moon landing costs a big lander, whatever the instrument; space round Vesper a real rocket
      reward: roundTo(6000 + EXPS[o.exp].base * (BODY_SCI[o.body][o.sit] || 1) * 550 +
        (o.body === 'vesper' ? (o.sit === 'spaceHigh' ? 3000 : 0) : o.sit === 'landed' ? 25000 : 4000), 500),
      sci: Math.round(EXPS[o.exp].base * 0.6) });
  } else if (type === 'ore') {
    const body = pick(['lumen', 'cinder', 'asteroid']);
    const amount = roundTo(300 + Math.random() * 1500, 100);
    Object.assign(c, { body, amount, title: 'Ore from ' + (body === 'asteroid' ? 'an asteroid' : BODIES[body].name),
      desc: 'Dig ' + amount.toLocaleString('en-US') + ' kg of ore ' + (body === 'asteroid' ? 'from an asteroid (grab it with a claw, then drill)' : 'on ' + BODIES[body].name) +
        ' and land it on Vesper for recovery.',
      reward: roundTo(55000 + amount * 20, 500), sci: 10 });
  } else if (type === 'refine') {
    const amount = roundTo(500 + Math.random() * 2000, 100);
    const where = pick(['lumen', 'cinder', 'vesperOrbit']);
    Object.assign(c, { where, amount, title: 'Make propellant ' + (where === 'vesperOrbit' ? 'in orbit' : 'on ' + BODIES[where].name),
      desc: 'Prove local fuel: refine ' + amount.toLocaleString('en-US') + ' kg of propellant from ore ' +
        (where === 'vesperOrbit' ? 'while in orbit round Vesper (ore from an asteroid or carried up).' : 'on the surface of ' + BODIES[where].name + '.'),
      reward: roundTo(80000 + amount * 16, 500), sci: 12 });
  } else if (type === 'station') {
    const body = game.records['orbit:lumen'] && Math.random() < 0.4 ? 'lumen' : 'vesper';
    const b = BODIES[body];
    const lo = body === 'vesper' ? roundTo(150e3 + Math.random() * 400e3, 10e3) : roundTo(50e3 + Math.random() * 200e3, 10e3);
    const hi = roundTo(lo * 1.5, 10e3);
    Object.assign(c, { body, lo, hi, title: 'Build a station round ' + b.name,
      desc: 'Assemble in orbit round ' + b.name + ' (' + km(lo) + ' to ' + km(hi) + ') a station with a habitat module, a science lab, ' +
        'two free docking ports and at least 2 kW of power.',
      reward: roundTo(body === 'vesper' ? 110000 : 170000, 1000), sci: 40 });
  } else if (type === 'cargo') {
    const st = stations()[0];
    const amount = roundTo(500 + Math.random() * 1500, 100);
    Object.assign(c, { station: st.id, amount, title: 'Supplies for ' + st.name,
      desc: 'Dock a craft carrying at least ' + amount.toLocaleString('en-US') + ' kg of cargo (cargo pods) to ' + st.name + '.',
      reward: roundTo(34000 + amount * 16, 500), sci: 4 });
  }
  return c;
}

const stations = () => game.vessels.filter((v) => v.parts.some((p) => partDef(p.id).hab) && !v.landed);

function refreshOffers() {
  const offers = game.contracts.filter((c) => c.state === 'offer');
  const types = ['satellite', 'payload', 'science', 'inspect'];
  if (game.tier >= 1) types.push('science', 'payload');
  if (game.tier >= 2) types.push('retrieve', 'ore', 'satellite');
  if (game.tier >= 3) types.push('refine', 'station', 'ore');
  if (stations().length) types.push('cargo', 'cargo');
  for (let k = offers.length; k < 5; k++) {
    let c;
    for (let tries = 0; tries < 10; tries++) {
      c = makeContract(pick(types));
      if (!game.contracts.some((x) => x.state !== 'done' && x.title === c.title)) break;
    }
    game.contracts.push(c);
  }
  game.offersAt = game.t;
}

function acceptContract(c) {
  if (game.contracts.filter((x) => x.state === 'active').length >= 5) return 'Five contracts at a time.';
  c.state = 'active';
  c.adv = Math.round(c.reward * 0.2);
  game.funds += c.adv;
  if (c.type === 'inspect' || c.type === 'retrieve') {
    const s = spawnInOrbit(c.satName, 'derelict', newPart('derelict'), 'vesper', BODIES.vesper.R + c.lo, BODIES.vesper.R + c.hi,
      Math.random() * 6.28, Math.random() * 6.28);
    s.contract = c.id;
    c.vessel = s.id;
  }
  if (c.type === 'ore' && c.body === 'asteroid' && !game.vessels.some((v) => v.kind === 'asteroid')) {
    spawnAsteroid('Rock ' + (1000 + Math.floor(Math.random() * 9000)), 1.5e6, 4e6, Math.random() * 6, Math.random() * 6, 120);
  }
  c.start = game.t;
  return null;
}

function declineContract(c) { game.contracts = game.contracts.filter((x) => x !== c); }

function completeContract(c, note) {
  if (c.state !== 'active') return;
  c.state = 'done';
  c.doneAt = game.t;
  game.funds += c.reward - (c.adv || 0);
  game.science += c.sci;
  flash('Contract done: ' + c.title + '. +' + money(c.reward - (c.adv || 0)) + ', +' + c.sci + ' science.' + (note ? ' ' + note : ''));
  sound('reward');
}

function failContract(c, why) {
  if (c.state !== 'active') return;
  c.state = 'failed';
  game.funds -= c.adv || 0;
  flash('Contract failed: ' + c.title + '. ' + why);
}

// ---------- checking ----------

const inOrbitBand = (v, body, lo, hi) => v.body === body && !v.landed && v.orbit && !v.orbit.degenerate &&
  v.orbit.e < 1 && v.orbit.pe - BODIES[body].R >= lo && v.orbit.ap - BODIES[body].R <= hi;
const powerGen = (v) => v.parts.reduce((s, p) => {
  const d = partDef(p.id);
  return s + (d.rtg || 0) + (d.solar && (d.fixed || p.deployed) ? d.solar * (d.fixed ? 0.5 : 1) : 0);
}, 0);
const stableOrbit = (v) => {
  const b = bodyOf(v);
  return !v.landed && v.orbit && !v.orbit.degenerate && v.orbit.e < 1 && v.orbit.pe > b.R + (b.atmo ? b.atmo.top : surfaceGuess(b) + 1000);
};

let tickAcc = 0;
function careerTick(dtGame) {
  tickAcc += dtGame;
  if (tickAcc < 1) return;
  tickAcc = 0;
  const a = activeVessel();
  if (a && !a.dead) {
    const b = bodyOf(a), alt = len(a.r) - b.R;
    a.flags = a.flags || {};
    if (b.id === 'vesper' && alt > 10e3) record('alt10');
    if (b.id === 'vesper' && alt > 70e3) record('space');
    if (b.id !== 'vesper') record('soi:' + b.id);
    if (stableOrbit(a)) { record(b.id === 'vesper' ? 'orbit' : 'orbit:' + b.id); a.flags.orbited = true; }
  }
  for (const v of game.vessels) {
    if (v.parts.some((p) => partDef(p.id).hab) && stableOrbit(v)) record('station');
  }
  for (const c of game.contracts) {
    if (c.state !== 'active') continue;
    if (c.type === 'satellite') {
      const ok = game.vessels.find((v) => inOrbitBand(v, c.body, c.lo, c.hi) && v.kind === 'craft' && vesselCmd(v).probe &&
        antennaRange(v) > 0 && powerGen(v) > 0 && (v.launched || 0) >= c.start);
      if (ok) completeContract(c);
    } else if (c.type === 'payload') {
      const v = game.vessels.find((x) => x.parts.some((p) => p.id === 'payload:' + c.id));
      if (v && v.parts.length <= 3 && inOrbitBand(v, 'vesper', c.lo, c.hi)) {
        completeContract(c, v.name + ' handed over to its owners.');
        game.vessels = game.vessels.filter((x) => x !== v);
      }
    } else if (c.type === 'inspect') {
      const s = vesselById(c.vessel);
      if (a && s && a.body === s.body && !a.dead) {
        syncState(s, game.t);
        if (len(sub(a.r, s.r)) < 50 && len(sub(a.v, s.v)) < 2) completeContract(c, 'Photos sent home.');
      }
    } else if (c.type === 'station') {
      const ok = game.vessels.find((v) => inOrbitBand(v, c.body, c.lo, c.hi) &&
        v.parts.some((p) => partDef(p.id).hab) && v.parts.some((p) => partDef(p.id).lab) &&
        v.parts.filter((p) => partDef(p.id).port && p.dockedTo == null).length >= 2 && powerGen(v) >= 2);
      if (ok) { completeContract(c); ok.isStation = true; }
    } else if (c.type === 'refine') {
      const got = (game.stats.refinedAt || {})[c.where] || 0;
      if (got >= c.amount) completeContract(c);
    }
  }
  if (game.t - game.offersAt > 6 * 3600) refreshOffers();
}

// called by the flight code when something happens; returns notes for a recovery report
function onEvent(kind, v, extra) {
  const notes = [];
  if (kind === 'landed' && v.body !== 'vesper') record('land:' + v.body);
  if (kind === 'docked') record('dock');
  if (kind === 'refined') {
    const where = v.landed ? v.body : v.body === 'vesper' && stableOrbit(v) ? 'vesperOrbit' : null;
    if (where) { game.stats.refinedAt = game.stats.refinedAt || {}; game.stats.refinedAt[where] = (game.stats.refinedAt[where] || 0) + extra; }
  }
  if (kind === 'recovered') {
    if (v.flags && v.flags.orbited) record('returnOrbit');
    if (v.data.some((d) => d.sample && d.body === 'lumen')) record('sample:lumen');
  }
  for (const c of game.contracts) {
    if (c.state !== 'active') continue;
    if (kind === 'recovered') {
      if (c.type === 'science' && v.data.some((d) => d.exp === c.exp && d.body === c.body && d.key.split(':')[1] === c.sit)) {
        completeContract(c); notes.push(c.title);
      }
      if (c.type === 'retrieve' && v.parts.some((p) => p.origin && p.origin.contract === c.id)) { completeContract(c); notes.push(c.title); }
      if (c.type === 'ore') {
        const from = c.body === 'asteroid' ? 'asteroid' : c.body;
        const mined = (v.oreFrom || {})[from] || 0;
        if (mined >= c.amount && resTotal(v, 'ore') >= c.amount * 0.98) { completeContract(c); notes.push(c.title); }
      }
    }
    if (kind === 'science' && c.type === 'science' && extra.exp === c.exp && extra.body === c.body && extra.key.split(':')[1] === c.sit) completeContract(c);
    if (kind === 'docked' && c.type === 'cargo') {
      const hasStation = v.id === c.station || extra.id === c.station;
      if (hasStation && resTotal(v, 'cargo') >= c.amount) {
        resDraw(v, 'cargo', c.amount);
        completeContract(c, 'Cargo unloaded.');
      }
    }
    if (kind === 'lost') {
      if (c.type === 'payload' && v.parts.some((p) => p.id === 'payload:' + c.id)) failContract(c, 'The payload was lost.');
      if ((c.type === 'inspect' || c.type === 'retrieve') && (v.id === c.vessel || v.parts.some((p) => p.origin && p.origin.contract === c.id))) {
        failContract(c, c.satName + ' was lost.');
      }
    }
  }
  return notes;
}

// ---------- saving ----------

const SKIP = new Set(['orbit', 'segs', 'plan', 'frame', 'thrustAcc']);
function saveGame() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(game, (k, x) => (SKIP.has(k) ? undefined : x))); } catch (e) { /* full or private */ }
}
function loadGame(text) {
  const g = JSON.parse(text || localStorage.getItem(SAVE_KEY) || 'null');
  if (!g || g.version !== 1) return false;
  game = g;
  nextVesselId = 1 + Math.max(0, ...game.vessels.map((v) => +String(v.id).slice(1) || 0));
  for (const v of game.vessels) {
    if (!v.landed && v.r) putOnRails(v, game.t);
    v.nodes = v.nodes || [];
  }
  return true;
}
const hasSave = () => { try { return !!localStorage.getItem(SAVE_KEY); } catch (e) { return false; } };

// ---------- launching ----------

function launchVessel(parts, name) {
  const cost = vesselCost(parts);
  if (cost > game.funds) return 'Not enough money: this craft costs ' + money(cost) + '.';
  if (!vesselCmd({ parts }).any) return 'A craft needs a capsule or a probe core.';
  const before = JSON.stringify(game, (k, x) => (SKIP.has(k) || k === 'revert' ? undefined : x));
  game.funds -= cost;
  const v = { id: 'v' + nextVesselId++, name: name || 'Untitled', kind: 'craft', parts: parts.map((p) => ({ ...p, res: { ...p.res } })),
    body: 'vesper', heading: 0, omega: 0, throttle: 0, sas: true, sasMode: 'hold', rcs: false, nodes: [], data: [], temp: 290,
    launched: game.t, flags: {}, landed: { lon: 0, h: 0, tilt: 0, water: false } };
  syncState(v, game.t);
  const up = norm(v.r);
  v.heading = angleOf(up);
  v.landed.h = -lowestPoint(v, massProps(v), up) + 0.01;
  syncState(v, game.t);
  game.vessels.push(v);
  game.activeId = v.id;
  game.revert = { launch: before, name };
  game.stats.launches = (game.stats.launches || 0) + 1;
  return null;
}
