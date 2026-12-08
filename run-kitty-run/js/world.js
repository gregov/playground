'use strict';
/* Run, Kitty, Run! — the world: lanes, obstacle kinds, and the endless street that is built ahead of the cat. */

const LANE_W = 2.4;
const LANES = [-1, 0, 1];
const laneX = (l) => l * LANE_W;
const ROAD_HALF = 3.9;        // kerb
const WALK_OUT = 6.5;         // where the buildings stand
const HOUSE_HALF = 4.2;       // the inside walls of a house
const CEILING = 6.2;
const DRAW_DIST = 170;
const GEN_AHEAD = 215;
const SKY_Y = 26;             // how high she flies, above the sea of clouds
const SKY_STEP = 1.7;         // up there she can fly one step higher or lower
const DECK_Y = 14;            // the tops of the clouds below her

/** How fast she runs once she has come `dist` metres: quick to pick up, then levelling off. */
const SPEED_MIN = 12.5, SPEED_MAX = 25, SPEED_RAMP = 750;
const cruiseSpeed = (dist) => SPEED_MIN + (SPEED_MAX - SPEED_MIN) * (1 - Math.exp(-Math.max(0, dist) / SPEED_RAMP));

/* Everything the cat can bump into is a box: w across, len along the street, h tall.
 * y0 lifts the underside off the ground — those are the ones to roll under. */
const KINDS = {
  bus:      { w: 2.2, len: 9.6, h: 3.1 },
  tram:     { w: 2.2, len: 10.4, h: 3.3 },      // per carriage
  car:      { w: 1.9, len: 3.8, h: 1.5 },
  bush:     { w: 2.0, len: 0.9, h: 0.95 },
  barrier:  { w: 2.1, len: 0.4, h: 0.95 },
  bin:      { w: 1.0, len: 1.0, h: 1.15 },
  cones:    { w: 2.0, len: 0.6, h: 0.75 },
  banner:   { w: 2.3, len: 0.3, y0: 0.64, h: 2.75 },
  chimney:  { w: 1.1, len: 1.1, h: 2.7 },
  vent:     { w: 1.7, len: 1.1, h: 0.85 },
  skylight: { w: 1.8, len: 1.6, h: 0.55 },
  tank:     { w: 1.9, len: 1.9, h: 3.2 },
  line:     { w: 2.4, len: 0.2, y0: 0.64, h: 2.7 },
  sofa:     { w: 2.1, len: 1.1, h: 1.0 },
  table:    { w: 2.0, len: 1.3, y0: 0.64, h: 1.0 },
  shelf:    { w: 2.0, len: 0.7, h: 3.4 },
  plant:    { w: 0.9, len: 0.9, h: 1.3 },
};
const LOWS = ['bush', 'bush', 'barrier', 'bin', 'cones'];
const TREATS = ['bone', 'magnet', 'bubble'];
const STYLE_COUNT = { bus: 3, tram: 3, car: 5 };

const FACADES = ['#f2dcb8', '#e8b89a', '#dcc67e', '#bcd3e0', '#c7dbb8', '#e3a48a', '#f0e6d6', '#d6b4c8', '#e9cf9a'];
const ROOF_TILES = ['#b5583e', '#9a4b39', '#7a8291', '#a8664a'];
const AWNINGS = ['#d9463e', '#2f8f6a', '#2f6fc4', '#e2a12a', '#8e5bb5'];
const ROOF_TOPS = ['#9c9288', '#b06a4f', '#7d948a', '#a39a7c'];
const ROOF_WALLS = ['#c9765a', '#d9b98a', '#b98f7a', '#9fb0bf', '#cfa15e'];
const ROOM_WALLS = ['#e7c9a0', '#bcd6c8', '#e3b7b0', '#c5cfe6', '#ead9a6'];
const FLOORS = ['wood', 'tile', 'carpet'];

const World = {
  boxes: [], pickups: [], scenery: [], houses: [], decals: [], decor: [], spans: [], hints: [],
  flights: [], clouds: [],
  genZ: 0, sceneZ: [0, 0], propZ: [0, 0], poleZ: 0, zebraZ: 0,
  nextBlockZ: 0, blocks: 0, lastBlock: '', lastPat: '',
  speed: 13,

  reset() {
    this.boxes = []; this.pickups = []; this.scenery = []; this.houses = [];
    this.decals = []; this.decor = []; this.spans = []; this.hints = [];
    this.flights = []; this.clouds = [];
    this.sceneZ = [-34, -30]; this.propZ = [-20, -14]; this.poleZ = 18; this.zebraZ = 30;
    this.blocks = 0; this.lastBlock = ''; this.lastPat = '';
    this.speed = 14;

    // A hand-made opening teaches the three moves one at a time.
    addVehicle('bus', 0, 64, { front: false });
    fishLine(laneX(-1), 56, 7);
    this.hints.push({ z: 64, id: 'dodge' });
    for (const l of LANES) addBox('bush', laneX(l), 104);
    fishArc(0, 104.45);
    this.hints.push({ z: 104, id: 'jump' });
    for (const l of LANES) addBox('banner', laneX(l), 142);
    fishLine(laneX(1), 137, 5, -0.2);
    this.hints.push({ z: 142, id: 'roll' });
    this.genZ = 172;
    this.nextBlockZ = 330;
    this.extend(0, 0);
  },

  /** Keep the street built well past what the camera can see. */
  extend(pz, diff) {
    const target = pz + GEN_AHEAD;
    while (this.genZ < target) this.genNext(diff);
    this.genScenery(Math.min(target + 10, this.genZ - 20));
  },

  genNext(d) {
    const z = this.genZ;
    this.speed = cruiseSpeed(z);          // everything is spaced for the speed she will have when she gets there
    if (z >= this.nextBlockZ) {
      // the first three set pieces come in a fixed order: a flight, a run over the roofs, a dash through a house
      const all = ['sky', 'roof', 'house'];
      let type = all[this.blocks] || pick(all);
      if (this.blocks > 2 && type === this.lastBlock && (type === 'sky' || chance(0.6))) type = pick(all.filter((t) => t !== type));
      const len = type === 'roof' ? genRoofBlock(z, d) : type === 'house' ? genHouseBlock(z, d) : genSkyBlock(z, d);
      this.blocks++; this.lastBlock = type;
      this.genZ = z + len;
      this.nextBlockZ = this.genZ + this.speed * rand(14, 21);
      return;
    }
    const table = [
      [patLow, 3], [patBanner, 2], [patBus, 3], [patCars, 2],
      [patTram, d > 0.04 ? 3 : 0], [patGate, d > 0.06 ? 2 : 0], [patStairs, d > 0.08 ? 1.3 : 0],
      [patOncoming, d > 0.1 ? 2 + d * 2.5 : 0], [patSlalom, d > 0.14 ? 1 + d * 2 : 0],
    ];
    let total = 0;
    for (const t of table) if (t[0].name !== this.lastPat) total += t[1];
    let r = Math.random() * total, pat = patLow;
    for (const t of table) {
      if (t[0].name === this.lastPat) continue;
      r -= t[1];
      if (r <= 0) { pat = t[0]; break; }
    }
    this.lastPat = pat.name;
    const first = this.boxes.length;
    let end = z + pat(z, d);
    for (let i = first; i < this.boxes.length; i++) end = Math.max(end, this.boxes[i].z1 + 1);
    // breathing space before the next set piece: time to change lane, land a jump, look ahead
    this.genZ = end + this.speed * lerp(1.15, 0.66, d) + rand(0, 4);
  },

  /** Is z within `d` metres of a rainbow? Trees, lamps and wires keep clear of it. */
  gateNear(z, d) { return this.flights.some((f) => Math.abs(f.z0 - z) < d); },

  /** The end of any roof or house block that touches z0..z1, or 0. */
  spanOver(z0, z1) {
    let end = 0;
    for (const s of this.spans) if (s.z0 < z1 && s.z1 > z0) end = Math.max(end, s.z1);
    return end;
  },

  genScenery(toZ) {
    for (let si = 0; si < 2; si++) {
      const side = si ? 1 : -1;
      while (this.sceneZ[si] < toZ) {
        const z0 = this.sceneZ[si];
        if (chance(0.06) && !this.spanOver(z0 - 1, z0 + 7)) { this.sceneZ[si] += rand(4, 6); continue; }   // a side alley
        const len = rand(8, 15), h = rand(6.5, 13.5);
        this.scenery.push({
          type: 'bld', side, z0, z1: z0 + len, h, depth: 10,
          col: pick(FACADES), roof: pick(ROOF_TILES), shop: chance(0.55) ? pick(AWNINGS) : null,
          seed: irand(1, 1e6), under: this.spanOver(z0, z0 + len),
        });
        this.sceneZ[si] += len;
      }
      while (this.propZ[si] < toZ) {
        const z = this.propZ[si];
        this.propZ[si] += rand(9, 17);
        if (this.spanOver(z - 2, z + 2) || this.gateNear(z, 3)) continue;
        this.scenery.push({ type: chance(0.6) ? 'tree' : 'lamp', side, z, seed: irand(1, 1e6) });
      }
    }
    while (this.poleZ < toZ) {
      const z = this.poleZ;
      this.poleZ += 32;
      if (!this.spanOver(z - 30, z + 12) && !this.gateNear(z, 6)) this.scenery.push({ type: 'wire', z });
    }
    while (this.zebraZ < toZ) {
      const z = this.zebraZ;
      this.zebraZ += rand(70, 130);
      if (!this.spanOver(z - 34, z + 12)) this.decals.push({ type: 'zebra', z });
    }
  },

  /** Forget everything the camera has left behind. */
  cull(pz) {
    const back = pz - 26;
    this.boxes = this.boxes.filter((b) => b.z1 > back);
    this.pickups = this.pickups.filter((p) => !p.taken && p.z > back);
    this.scenery = this.scenery.filter((s) => (s.type === 'bld' ? s.z1 : s.z) > back);
    this.houses = this.houses.filter((h) => h.z1 > back);
    this.decals = this.decals.filter((d) => d.z > back - 10);
    this.decor = this.decor.filter((d) => !d.gone && d.z > back);
    this.spans = this.spans.filter((s) => s.z1 > back - 40);
    this.flights = this.flights.filter((f) => f.z1 > back);
    this.clouds = this.clouds.filter((c) => c.z > back);
    this.hints = this.hints.filter((h) => !h.done);
  },
};

/* ------------------------------------------------------------------ building blocks */
function addBox(kind, x, z0, o = {}) {
  const K = KINDS[kind] || {};
  const base = o.base || 0;
  const b = {
    kind, x, w: o.w || K.w, z0, z1: z0 + (o.len || K.len),
    y0: base + (K.y0 || 0), y1: base + (o.h || K.h), base,
    ghost: false, indoor: !!o.indoor, seed: irand(1, 1e6),
  };
  if (o.extra) Object.assign(b, o.extra);
  World.boxes.push(b);
  return b;
}

/** Buses, trams and cars. speed < 0 makes one drive towards the cat once it comes within `trigger`. */
function addVehicle(kind, lane, z0, o = {}) {
  const K = KINDS[kind];
  const cars = kind === 'tram' ? (o.cars || 2) : 1;
  const len = kind === 'tram' ? cars * K.len + (cars - 1) * 0.5 : K.len;
  return addBox(kind, laneX(lane), z0, {
    len,
    extra: {
      vehicle: true, cars, len, style: irand(0, STYLE_COUNT[kind] - 1),
      front: o.front !== undefined ? o.front : !!o.speed || chance(0.4),   // do we see its face or its tail?
      speed: o.speed || 0, trigger: o.trigger || 0, moving: false,
      route: pick(['2', '5', '7', '9', '11', '12', '14', '31']),
    },
  });
}

function addPickup(kind, x, y, z) {
  const p = { kind, x, y, z, taken: false, seed: Math.random() * 10 };
  World.pickups.push(p);
  return p;
}

function fishLine(x, z, n, lift = 0, gap = 1.7) {
  for (let i = 0; i < n; i++) addPickup('fish', x, 0.55 + lift, z + i * gap);
  // now and then a line of fish ends in a treat: a bone for Nero, a fish magnet or a protection bubble
  if (n >= 4 && lift >= 0 && z > 200 && chance(0.1)) addPickup(pick(TREATS), x, 0.85 + lift, z + n * gap + 0.4);
}

/** Five fish along the path of a jump that tops out over zc. */
function fishArc(x, zc, base = 0) {
  const L = World.speed * 0.62;
  for (let i = 0; i < 5; i++) {
    const t = i / 4;
    addPickup('fish', x, base + 0.6 + 6.4 * t * (1 - t), zc - L / 2 + L * t);
  }
}

const maybeTreat = (x, y, z, p = 0.5) => { if (chance(p)) addPickup(pick(TREATS), x, y, z); };

/* ------------------------------------------------------------------ street patterns
 * Each one lays a small set piece starting at z and returns how much street it used.
 * d is the difficulty, 0..1. Every pattern leaves at least one way through. */
function patLow(z, d) {
  const n = d < 0.1 ? pick([1, 2]) : pick([1, 2, 2, 3, 3]);
  const ls = shuffle([-1, 0, 1]);
  const kind = pick(LOWS);
  for (let i = 0; i < n; i++) addBox(chance(0.75) ? kind : pick(LOWS), laneX(ls[i]), z + 3);
  if (n === 3 || chance(0.5)) fishArc(laneX(ls[0]), z + 3.45);
  else fishLine(laneX(ls[2]), z, 4);
  return 7;
}

function patBanner(z, d) {
  const n = d < 0.1 ? pick([2, 3]) : pick([1, 2, 3, 3]);
  const ls = shuffle([-1, 0, 1]);
  for (let i = 0; i < n; i++) addBox('banner', laneX(ls[i]), z + 3);
  for (let i = n; i < 3; i++) if (d > 0.3 && chance(0.6)) addBox(pick(LOWS), laneX(ls[i]), z + 3);
  fishLine(laneX(ls[0]), z + 0.6, 4, -0.2, 1.6);
  return 7;
}

function patBus(z, d) {
  const ls = shuffle([-1, 0, 1]);
  addVehicle('bus', ls[0], z + 2);
  if (d > 0.2 && chance(0.6)) addVehicle(pick(['car', 'bus']), ls[1], z + 2 + rand(0, 4));
  else if (chance(0.5)) { addBox(pick(LOWS), laneX(ls[1]), z + 7); fishArc(laneX(ls[1]), z + 7.45); }
  fishLine(laneX(ls[2]), z + 1, 6);
  return 14;
}

function patCars(z, d) {
  const n = d < 0.15 ? pick([1, 2]) : pick([1, 2, 2, 3]);
  const ls = shuffle([-1, 0, 1]);
  let first = null;
  for (let i = 0; i < n; i++) { const c = addVehicle('car', ls[i], z + 2 + rand(0, 3)); first = first || c; }
  fishArc(laneX(ls[0]), (first.z0 + first.z1) / 2, 0.5);
  if (n < 3 && chance(0.5)) fishLine(laneX(ls[2]), z + 1, 4);
  return 10;
}

function patTram(z, d) {
  const ls = shuffle([-1, 0, 1]);
  const two = d > 0.12 && chance(0.55);
  const tram = addVehicle('tram', ls[0], z + 2, { cars: pick([2, 2, 3]) });
  if (two) addVehicle(chance(0.7) ? 'tram' : 'bus', ls[1], z + 2 + rand(0, 6), { cars: 2 });
  const free = two ? [ls[2]] : [ls[1], ls[2]];
  fishLine(laneX(free[0]), z + 3, 5, 0, 2);
  if (d > 0.25 && chance(0.65)) {
    const zz = z + 2 + tram.len * 0.62;
    if (chance(0.4)) addBox('banner', laneX(free[0]), zz);
    else { addBox(pick(LOWS), laneX(free[0]), zz); fishArc(laneX(free[0]), zz + 0.45); }
  }
  if (!two && chance(0.5)) addBox(pick(LOWS), laneX(free[1]), z + 2 + tram.len * 0.3);
  return tram.len + 4;
}

/** Jump on a car, then onto the bus behind it: fish (and sometimes a treat) wait on the roof. */
function patStairs(z, d) {
  const ls = shuffle([-1, 0, 1]);
  const car = addVehicle('car', ls[0], z + 2, { front: false });
  const big = addVehicle(chance(0.5) ? 'bus' : 'tram', ls[0], car.z1 + 1.3, { front: false, cars: 2 });
  fishArc(laneX(ls[0]), car.z0 + 0.6, 0.4);
  const n = Math.floor((big.len - 3) / 1.9);
  fishLine(laneX(ls[0]), big.z0 + 1.6, n, big.y1, 1.9);
  maybeTreat(laneX(ls[0]), big.y1 + 0.9, big.z1 - 1.2, 0.6);
  if (d > 0.3 && chance(0.5)) addBox(pick(LOWS), laneX(ls[1]), z + 8);
  return big.z1 - z + 2;
}

/** A bus or tram that drives at the cat. Its lane is kept clear for as far as it will travel. */
function patOncoming(z, d) {
  const ls = shuffle([-1, 0, 1]);
  const v = rand(6, 9) + d * 4;
  const trigger = 82;
  const travel = trigger * v / (World.speed + v) + 6;
  const b = addVehicle(chance(0.5) ? 'bus' : 'tram', ls[0], z + travel, { speed: -v, trigger, cars: 2 });
  fishLine(laneX(ls[1]), z + 4, 6, 0, 2);
  if (d > 0.35 && chance(0.55)) addBox(pick(LOWS), laneX(ls[2]), z + rand(5, travel - 4));
  return travel + b.len + 2;
}

/** A run of gates, each with a single open lane, one lane over from the last. */
function patSlalom(z, d) {
  const n = d > 0.5 ? 4 : 3;
  let open = pick(LANES), zz = z + 2;
  for (let i = 0; i < n; i++) {
    const kind = d > 0.3 && chance(0.35) ? 'bus' : 'car';
    for (const l of LANES) if (l !== open) addVehicle(kind, l, zz + rand(0, 1));
    fishLine(laneX(open), zz, 3, 0, 1.8);
    zz += KINDS[kind].len + 1 + World.speed * lerp(0.8, 0.58, d);      // a clear stretch to switch lanes in
    open = open === 0 ? pick([-1, 1]) : 0;
  }
  return zz - z;
}

/** Three lanes, three answers: jump, roll or squeeze past. */
function patGate(z, d) {
  const ls = shuffle([-1, 0, 1]);
  addBox(pick(LOWS), laneX(ls[0]), z + 3);
  addBox('banner', laneX(ls[1]), z + 3);
  const v = addVehicle(d > 0.25 ? pick(['bus', 'car']) : 'car', ls[2], z + 3);
  if (chance(0.5)) fishArc(laneX(ls[0]), z + 3.45); else fishLine(laneX(ls[1]), z + 0.6, 4, -0.2, 1.6);
  return v.len + 5;
}

/* ------------------------------------------------------------------ up on the roofs */
function genRoofBlock(z, d) {
  const wallZ = z + 34, h0 = 5.2, rampLen = 11;
  const lanes = shuffle([-1, 0, 1]);
  const ramps = lanes.slice(0, d < 0.3 || chance(0.4) ? 2 : 1);
  for (const l of ramps) {
    addBox('ramp', laneX(l), wallZ - rampLen, { w: 2.2, len: rampLen, h: h0, extra: { slope: true } });
    World.decals.push({ type: 'arrow', x: laneX(l), z: wallZ - 30 }, { type: 'arrow', x: laneX(l), z: wallZ - 21 });
    for (let i = 0; i < 6; i++) {
      const zz = wallZ - rampLen + 1 + i * 1.8;
      addPickup('fish', laneX(l), h0 * (zz - (wallZ - rampLen)) / rampLen + 0.6, zz);
    }
  }
  World.hints.push({ z: wallZ - rampLen, id: 'roof' });

  let zz = wallZ, h = h0;
  const n = irand(3, 4) + (d > 0.5 ? 1 : 0);
  for (let i = 0; i < n; i++) {
    const len = Math.max(26, World.speed * rand(1.9, 2.6));
    const roof = addBox('roof', 0, zz, {
      w: 13.2, len, h,
      extra: { climb: true, wall: pick(ROOF_WALLS), top: pick(ROOF_TOPS), ramps: i === 0 ? ramps : null, first: i === 0 },
    });
    furnishRoof(roof, d);
    zz += len;
    if (i < n - 1) {
      const gap = chance(0.65) ? rand(3.2, 4.6) : 0;
      let dh = pick([-1.1, -0.6, 0, 0.8, 1.0]);
      if (gap === 0 && dh === 0) dh = pick([-0.8, 0.9]);
      const nh = clamp(h + dh, 4.2, 7.2);
      h = gap === 0 && nh === h ? h - 0.8 : nh;
      zz += gap;
    }
  }
  World.spans.push({ z0: wallZ - 0.5, z1: zz, kind: 'roof' });

  // a trail of fish over the edge, back down to the street
  const lx = laneX(pick(LANES));
  for (let i = 0; i < 5; i++) {
    const t = (i + 1) * 0.11;
    addPickup('fish', lx, Math.max(0.6, h + 0.6 - 17 * t * t), zz + World.speed * t);
  }
  return zz + Math.max(18, World.speed * 1.3) - z;      // a clear stretch to land on
}

function furnishRoof(roof, d) {
  const base = roof.y1;
  // leave room to land after a gap, and a clear run-up to the next one
  const zA = roof.z0 + World.speed * 0.8 + 2, zB = roof.z1 - Math.max(8, World.speed * 0.5);
  const step = World.speed * lerp(1.1, 0.85, d);
  for (let zz = zA + rand(0, 2); zz <= zB; zz += step + rand(0, 3)) {
    const ls = shuffle([-1, 0, 1]);
    const r = Math.random();
    if (r < 0.3) {                                   // chimneys and water tanks: go round
      const n = d > 0.3 && chance(0.5) ? 2 : 1;
      for (let i = 0; i < n; i++) addBox(chance(0.72) ? 'chimney' : 'tank', laneX(ls[i]), zz, { base });
      fishLine(laneX(ls[2]), zz - 2.5, 4, base);
    } else if (r < 0.62) {                           // vents and skylights: hop over
      const n = pick([1, 2, 3]);
      for (let i = 0; i < n; i++) addBox(chance(0.6) ? 'vent' : 'skylight', laneX(ls[i]), zz, { base });
      fishArc(laneX(ls[0]), zz + 0.6, base);
    } else {                                         // washing lines: roll under
      const n = pick([1, 2, 3, 3]);
      const first = n === 3 ? -1 : n === 2 ? pick([-1, 0]) : pick(LANES);
      for (let i = 0; i < n; i++) {
        addBox('line', laneX(first + i), zz, { base, extra: { poleL: i === 0, poleR: i === n - 1 } });
      }
      fishLine(laneX(first), zz - 2.4, 4, base - 0.2, 1.6);
      if (n === 1 && chance(0.5)) addBox('vent', laneX(first === 0 ? pick([-1, 1]) : 0), zz, { base });
    }
  }
  // pigeons sunning themselves out of the way
  const birds = irand(0, 3);
  for (let i = 0; i < birds; i++) {
    World.decor.push({
      type: 'pigeon', x: pick([-1, 1]) * rand(4.3, 5.9), y: base, z: rand(roof.z0 + 2, roof.z1 - 2),
      seed: Math.random() * 10, fly: 0, gone: false,
    });
  }
  if (chance(0.4)) World.decor.push({ type: 'dish', x: pick([-1, 1]) * 5.4, y: base, z: rand(roof.z0 + 3, roof.z1 - 3), seed: Math.random() * 10 });
}

/* ------------------------------------------------------------------ up in the clouds
 * A rainbow stands over the street. Under it Mimi grows wings and climbs through the clouds to a
 * ribbon of flying fish; a while later she glides back down. The street underneath is left clear. */

/** How much of the way up a flight is at z: 0 on the street, 1 at cruising height. */
function flightLift(f, z) {
  return Math.min(smooth(clamp((z - f.z0) / (f.zUp - f.z0), 0, 1)), smooth(clamp((f.z1 - z) / (f.z1 - f.zDown), 0, 1)));
}

function genSkyBlock(z, d) {
  const z0 = z + 34;
  const climb = Math.max(32, World.speed * 1.9);
  const flight = { z0, zUp: z0 + climb, zDown: 0, z1: 0, used: false };
  flight.zDown = flight.zUp + World.speed * rand(11, 14);
  flight.z1 = flight.zDown + climb;
  World.flights.push(flight);
  const { zUp, zDown, z1 } = flight;
  for (const l of LANES) World.decals.push({ type: 'arrow', x: laneX(l), z: z0 - 30 }, { type: 'arrow', x: laneX(l), z: z0 - 21 });

  const gap = 1.9;
  const sky = (kind, x, y, zz) => { addPickup(kind, x, y, zz).sky = true; };
  const pathY = (zz) => flightLift(flight, zz) * SKY_Y + 0.5;
  let lane = pick(LANES), level = 0;

  // fish lead her under the rainbow and all the way up
  for (let i = 0; i < 5; i++) addPickup('fish', laneX(lane), 0.55, z0 - 10 + i * gap);
  for (let zz = z0 + 2.5; zz < zUp; zz += gap * 1.25) sky('fish', laneX(lane), pathY(zz), zz);

  // then a ribbon of them wanders between the three lanes and the three heights
  const glide = Math.max(3, Math.round(World.speed * 0.45 / gap));      // fish between one spot and the next
  const end = zDown - 4;
  let treatZ = chance(0.6) ? lerp(zUp, end, rand(0.2, 0.75)) : Infinity;
  let zz = zUp + 3;
  while (zz < end) {
    const x = laneX(lane), y = SKY_Y + level * SKY_STEP + 0.5;
    for (let i = irand(3, 6); i > 0 && zz < end; i--, zz += gap) {
      if (zz < treatZ) { sky('fish', x, y, zz); continue; }
      sky(pick(['magnet', 'bubble', 'bubble']), x, y + 0.2, zz);
      treatZ = Infinity;
    }
    if (chance(0.25)) for (const [dx, dy] of [[-0.62, 0], [0.62, 0], [0, 0.62], [0, -0.62]]) sky('fish', x + dx, y + dy, zz - gap);   // a whole school
    const home = zz > end - World.speed * 1.8;        // finish at the middle height, ready to glide down
    let nl, nv;
    do {
      nl = lane; nv = level;
      if (home && level !== 0) nv = 0;
      else if (!home && d > 0.3 && chance(0.3)) { nl += pick([-1, 1]); nv += pick([-1, 1]); }
      else if (home || chance(0.5)) nl += pick([-1, 1]);
      else nv += pick([-1, 1]);
    } while (nl < -1 || nl > 1 || nv < -1 || nv > 1);
    for (let i = 1; i <= glide && zz < end; i++, zz += gap) {
      const t = smooth(i / (glide + 1));
      sky('fish', lerp(x, laneX(nl), t), y + (nv - level) * SKY_STEP * t, zz);
    }
    lane = nl; level = nv;
    if (!home && chance(0.2)) zz += World.speed * rand(0.3, 0.55);      // a breath of empty sky
  }
  for (zz = zDown + 3; zz < z1 - 5; zz += gap * 1.25) sky('fish', laneX(lane), pathY(zz), zz);

  // clouds drift either side of her path, overhead, and down below
  for (let zc = z0 + 24; zc < z1 - 16; zc += rand(4.5, 8)) {
    const r = Math.random(), s = rand(2.2, 4.4);
    let x, y;
    if (r < 0.5) { x = pick([-1, 1]) * (5.5 + s * 1.4 + rand(0, 16)); y = SKY_Y + rand(-6, 8); }
    else if (r < 0.75) { x = rand(-9, 9); y = SKY_Y + rand(7.5, 15); }
    else { x = rand(-12, 12); y = rand(DECK_Y + 3, SKY_Y - 5.5); }
    World.clouds.push({ x, y, z: zc, s, seed: irand(1, 1e6) });
  }
  return z1 + Math.max(20, World.speed * 1.4) - z;      // a clear stretch to land on
}

/* ------------------------------------------------------------------ through a house */
function genHouseBlock(z, d) {
  const z0 = z + 34;
  const nRooms = irand(2, 3);
  const roomLen = Math.max(21, World.speed * rand(1.5, 1.85));
  const z1 = z0 + nRooms * roomLen;
  const doorways = (prev) => {
    // which lanes are open in the next wall: never the very same set as before
    const wide = d < 0.3 || chance(0.25);
    let open;
    do { open = wide ? pick([[-1, 0], [0, 1]]) : [pick(LANES)]; }
    while (prev && open.length === prev.length && open.every((l, i) => l === prev[i]));
    return open;
  };
  const wallOff = (zz, open, kind, col) => {
    for (const l of LANES) {
      if (open.includes(l)) continue;
      // the outer pieces reach all the way to the side walls
      const x0 = l === -1 ? -HOUSE_HALF : l * LANE_W - LANE_W / 2;
      const x1 = l === 1 ? HOUSE_HALF : l * LANE_W + LANE_W / 2;
      addBox(kind, (x0 + x1) / 2, zz, { w: x1 - x0, len: 0.4, h: kind === 'hwall' ? 9 : CEILING, indoor: kind === 'pwall', extra: { col } });
    }
  };

  const house = {
    z0, z1, front: doorways(null), back: null, rooms: [],
    wall: pick(FACADES), roof: pick(ROOF_TILES), door: pick(AWNINGS),
    fade: 1, seed: irand(1, 1e6),
  };
  wallOff(z0, house.front, 'hwall');
  for (const l of house.front) {
    World.decals.push({ type: 'arrow', x: laneX(l), z: z0 - 30 }, { type: 'arrow', x: laneX(l), z: z0 - 21 });
    fishLine(laneX(l), z0 - 6, 6, 0, 1.8);
  }
  World.hints.push({ z: z0 - 8, id: 'house' });

  let open = house.front;
  const f0 = irand(0, 2);
  for (let r = 0; r < nRooms; r++) {
    const rz0 = z0 + r * roomLen, rz1 = rz0 + roomLen;
    const room = { z0: rz0, z1: rz1, floor: FLOORS[(f0 + r) % 3], wallCol: ROOM_WALLS[(house.seed + r * 2) % ROOM_WALLS.length], decor: [], seed: irand(1, 1e6) };
    furnishRoom(room, d);
    open = doorways(open);
    if (r < nRooms - 1) wallOff(rz1 - 0.2, open, 'pwall', room.wallCol);
    else { house.back = open; wallOff(z1 - 0.4, open, 'hwall'); }
    fishLine(laneX(open[0]), rz1 - 4, 4, 0, 1.8);
    house.rooms.push(room);
  }
  World.houses.push(house);
  World.spans.push({ z0: z0 - 0.5, z1, kind: 'house' });
  return z1 + Math.max(18, World.speed * 1.3) - z;      // a clear stretch outside the back door
}

function furnishRoom(room, d) {
  const len = room.z1 - room.z0;
  // one row of furniture, mid-room: far enough from both doorways to line up for it and for the way out
  const zz = room.z0 + len * 0.46;
  const ls = shuffle([-1, 0, 1]);
  const easy = [['sofa', 'shelf', null], ['table', 'plant', null], ['sofa', 'sofa', null], ['table', 'table', null], ['plant', 'shelf', null]];
  const hard = [['sofa', 'table', 'shelf'], ['shelf', 'shelf', 'table'], ['sofa', 'sofa', 'plant'], ['plant', 'shelf', 'sofa'], ['table', 'table', 'sofa']];
  const set = pick(d < 0.25 ? easy : easy.concat(hard, hard));
  set.forEach((kind, i) => { if (kind) addBox(kind, laneX(ls[i]), zz, { indoor: true }); });
  // pictures and windows along the side walls, lamps overhead
  for (const side of [-1, 1]) {
    for (let zz = room.z0 + 3; zz < room.z1 - 4; zz += rand(4.5, 7)) {
      room.decor.push({ side, z: zz, type: chance(0.45) ? 'window' : 'picture', w: rand(1.4, 2.4), col: pick(AWNINGS), seed: irand(1, 1e6) });
    }
  }
  room.lamps = [room.z0 + len * 0.3, room.z0 + len * 0.75];
  room.rug = chance(0.6) ? { z: room.z0 + len * rand(0.15, 0.25), col: pick(AWNINGS) } : null;
}
