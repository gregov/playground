'use strict';
/* Perigee: the parts. Sizes in metres (w wide, h tall, standing upright), mass in tonnes (dry), cost in credits,
 * thrust in kN, power in kW (1 kW drains 1 unit of charge a second), resources in kg (charge in kJ).
 *
 * attach: how the part goes on: 'stack' (above or below another), 'side' (on another's flank, mirrored) or 'both'.
 * side: whether other parts may go on its flanks. tier: the research tier that unlocks it. */

const RESOURCES = {
  fuel: { name: 'Propellant', unit: 'kg', price: 0.8 },
  solid: { name: 'Solid fuel', unit: 'kg', price: 0.4 },
  mono: { name: 'Monopropellant', unit: 'kg', price: 1.5 },
  power: { name: 'Charge', unit: 'kJ', price: 0 },
  ore: { name: 'Ore', unit: 'kg', price: 0.6 },
  cargo: { name: 'Cargo', unit: 'kg', price: 0 },
  ablator: { name: 'Ablator', unit: 'kg', price: 1 },
};

const PARTS = [
  // ---- command ----
  { id: 'probe', name: 'Seed probe core', cat: 'Command', tier: 0, cost: 450, mass: 0.08, w: 1.25, h: 0.75, attach: 'stack', side: true,
    cmd: 'probe', torque: 0.6, use: 0.02, res: { power: 60 }, drag: 0.4, crash: 8,
    desc: 'Flies a craft without crew. Needs charge.' },
  { id: 'capsule', name: 'Kestrel capsule', cat: 'Command', tier: 0, cost: 1600, mass: 0.85, w: 1.25, h: 1.3, attach: 'stack', side: true,
    cmd: 'crew', crew: 1, torque: 3, use: 0.01, res: { power: 50 }, drag: 0.35, crash: 14, maxTemp: 1700, samples: 3,
    exp: 'report', desc: 'One pilot. Files crew reports, holds samples, flies without charge (no SAS).' },
  { id: 'capsule3', name: 'Heron capsule', cat: 'Command', tier: 2, cost: 4800, mass: 2.6, w: 2.5, h: 2.0, attach: 'stack', side: true,
    cmd: 'crew', crew: 3, torque: 12, use: 0.03, res: { power: 150 }, drag: 1.2, crash: 14, maxTemp: 1700, samples: 8,
    exp: 'report', desc: 'Three crew, room for eight samples.' },

  // ---- structure and aerodynamics ----
  { id: 'cone', name: 'Nose cone', cat: 'Structure', tier: 0, cost: 120, mass: 0.04, w: 1.25, h: 1.5, attach: 'stack', side: false,
    drag: 0.05, nose: true, desc: 'Cuts drag on a stack.' },
  { id: 'fairing', name: 'Fairing', cat: 'Structure', tier: 0, cost: 400, mass: 0.15, w: 1.25, h: 1.5, attach: 'stack', side: false,
    drag: 0.05, fairing: true,
    desc: 'Goes on top: one smooth shell over everything down to the first decoupler, heat shield included. While on, it takes the drag and the heat, and the parachutes and panels inside stay shut. Dropped on its own stage, in two halves.' },
  { id: 'dec', name: 'Stack decoupler', cat: 'Structure', tier: 0, cost: 220, mass: 0.05, w: 1.25, h: 0.25, attach: 'stack', side: false,
    decoupler: true, desc: 'Drops what is below it when staged.' },
  { id: 'dec2', name: 'Wide decoupler', cat: 'Structure', tier: 1, cost: 450, mass: 0.15, w: 2.5, h: 0.3, attach: 'stack', side: false,
    decoupler: true, desc: 'A decoupler for 2.5 m stacks.' },
  { id: 'raddec', name: 'Radial decoupler', cat: 'Structure', tier: 0, cost: 400, mass: 0.05, w: 0.35, h: 1.0, attach: 'side', side: true,
    decoupler: true, desc: 'Holds a booster on the flank, lets go when staged.' },
  { id: 'adapter', name: 'Stack adapter', cat: 'Structure', tier: 1, cost: 300, mass: 0.12, w: 2.5, h: 0.9, wTop: 1.25, attach: 'stack', side: true,
    drag: 0.1, desc: 'Joins a 1.25 m part above to a 2.5 m part below.' },
  { id: 'fins', name: 'Tail fins', cat: 'Structure', tier: 0, cost: 150, mass: 0.04, w: 0.6, h: 1.0, attach: 'side', side: false,
    fins: 1, drag: 0.05, desc: 'Keeps a rocket pointing into the wind.' },
  { id: 'truss', name: 'Truss segment', cat: 'Structure', tier: 2, cost: 250, mass: 0.12, w: 1.0, h: 2.0, attach: 'both', side: true,
    desc: 'A light girder for stations and long reaches.' },

  // ---- propellant ----
  { id: 'tank1', name: 'T-50 tank', cat: 'Propellant', tier: 0, cost: 280, mass: 0.06, w: 1.25, h: 1.7, attach: 'both', side: true,
    res: { fuel: 500 }, drag: 0.1, desc: 'Half a tonne of propellant.' },
  { id: 'tank2', name: 'T-100 tank', cat: 'Propellant', tier: 0, cost: 500, mass: 0.11, w: 1.25, h: 3.3, attach: 'both', side: true,
    res: { fuel: 1000 }, drag: 0.1 },
  { id: 'tank4', name: 'T-200 tank', cat: 'Propellant', tier: 1, cost: 900, mass: 0.22, w: 1.25, h: 6.4, attach: 'both', side: true,
    res: { fuel: 2000 }, drag: 0.1 },
  { id: 'tankM2', name: 'W-400 tank', cat: 'Propellant', tier: 1, cost: 1600, mass: 0.45, w: 2.5, h: 1.8, attach: 'both', side: true,
    res: { fuel: 4000 }, drag: 0.2 },
  { id: 'tankM4', name: 'W-800 tank', cat: 'Propellant', tier: 2, cost: 3000, mass: 0.9, w: 2.5, h: 3.2, attach: 'both', side: true,
    res: { fuel: 8000 }, drag: 0.2 },
  { id: 'tankM8', name: 'W-1600 tank', cat: 'Propellant', tier: 3, cost: 5600, mass: 1.8, w: 2.5, h: 6.8, attach: 'both', side: true,
    res: { fuel: 16000 }, drag: 0.2 },
  { id: 'mono', name: 'Mono tank', cat: 'Propellant', tier: 1, cost: 350, mass: 0.05, w: 1.25, h: 1.0, attach: 'stack', side: true,
    res: { mono: 120 }, desc: 'Monopropellant for the RCS thrusters.' },

  // ---- engines ----
  { id: 'cricket', name: 'Cricket engine', cat: 'Engines', tier: 0, cost: 1100, mass: 0.6, w: 1.25, h: 2.4, attach: 'stack', side: false,
    engine: { thrust: 170, ispV: 300, ispA: 260 }, drag: 0.15, maxTemp: 2200, desc: 'A first-stage engine: strong in the air.' },
  { id: 'wren', name: 'Wren engine', cat: 'Engines', tier: 0, cost: 800, mass: 0.22, w: 1.25, h: 2.2, attach: 'stack', side: false,
    engine: { thrust: 55, ispV: 345, ispA: 90 }, drag: 0.15, desc: 'Light and efficient in vacuum, weak in the air.' },
  { id: 'kick', name: 'Kick booster', cat: 'Engines', tier: 0, cost: 350, mass: 0.35, w: 1.25, h: 7.0, attach: 'both', side: true,
    engine: { thrust: 110, ispV: 205, ispA: 180, solid: true }, res: { solid: 2000 }, drag: 0.2,
    desc: 'Solid rocket: cheap and strong, but once lit it burns to the end.' },
  { id: 'hammer', name: 'Hammer booster', cat: 'Engines', tier: 1, cost: 900, mass: 1.1, w: 1.25, h: 8.6, attach: 'both', side: true,
    engine: { thrust: 330, ispV: 210, ispA: 185, solid: true }, res: { solid: 7000 }, drag: 0.3 },
  { id: 'gnat', name: 'Gnat lander engine', cat: 'Engines', tier: 1, cost: 450, mass: 0.05, w: 0.5, h: 0.6, attach: 'side', side: false,
    engine: { thrust: 12, ispV: 315, ispA: 140 }, desc: 'A tiny engine for the flank: landers and probes.' },
  { id: 'falconet', name: 'Falconet engine', cat: 'Engines', tier: 1, cost: 3200, mass: 1.5, w: 2.5, h: 3.4, attach: 'stack', side: false,
    engine: { thrust: 600, ispV: 305, ispA: 275 }, drag: 0.3, desc: 'The workhorse of 2.5 m first stages.' },
  { id: 'kite', name: 'Kite engine', cat: 'Engines', tier: 2, cost: 2600, mass: 1.1, w: 2.5, h: 3.8, attach: 'stack', side: false,
    engine: { thrust: 220, ispV: 350, ispA: 110 }, drag: 0.3, desc: 'A big vacuum engine for upper stages and landers.' },
  { id: 'talon', name: 'Talon engine', cat: 'Engines', tier: 3, cost: 9000, mass: 3.6, w: 2.5, h: 2.0, attach: 'stack', side: false,
    engine: { thrust: 1500, ispV: 310, ispA: 285 }, drag: 0.4, desc: 'Heavy lift.' },
  { id: 'lantern', name: 'Lantern nuclear engine', cat: 'Engines', tier: 4, cost: 14000, mass: 3.0, w: 1.25, h: 4.1, attach: 'stack', side: false,
    engine: { thrust: 60, ispV: 800, ispA: 185 }, drag: 0.2, desc: 'Heats propellant in a reactor: twice the efficiency, little thrust.' },
  { id: 'rcs', name: 'RCS block', cat: 'Engines', tier: 1, cost: 450, mass: 0.04, w: 0.4, h: 0.4, attach: 'side', side: false,
    rcs: { thrust: 1.0, isp: 240 }, desc: 'Monopropellant thrusters: fine moves and turns. R to switch on.' },

  // ---- control and power ----
  { id: 'wheel', name: 'Reaction wheel', cat: 'Control', tier: 1, cost: 600, mass: 0.1, w: 1.25, h: 0.35, attach: 'stack', side: true,
    torque: 6, wheelUse: 0.3, desc: 'Turns the craft with charge instead of propellant.' },
  { id: 'battery', name: 'Battery pack', cat: 'Control', tier: 0, cost: 250, mass: 0.04, w: 1.25, h: 0.25, attach: 'stack', side: true,
    res: { power: 400 } },
  { id: 'panel', name: 'Flat solar panel', cat: 'Control', tier: 0, cost: 300, mass: 0.02, w: 0.4, h: 1.0, attach: 'side', side: false,
    solar: 0.35, fixed: true, desc: 'Works only when its face sees the sun.' },
  { id: 'array', name: 'Wing solar array', cat: 'Control', tier: 1, cost: 1200, mass: 0.05, w: 0.35, h: 0.7, attach: 'side', side: false,
    solar: 1.6, deploy: true, desc: 'Unfolds (U) and follows the sun. Breaks in strong wind.' },
  { id: 'rtg', name: 'Radioisotope generator', cat: 'Control', tier: 3, cost: 9000, mass: 0.08, w: 1.1, h: 0.6, attach: 'side', side: false,
    rtg: 0.75, desc: 'Steady power, day and night.' },
  { id: 'fuelcell', name: 'Fuel cell', cat: 'Control', tier: 2, cost: 1600, mass: 0.12, w: 0.6, h: 0.9, attach: 'side', side: false,
    fuelcell: { kw: 1.5, burn: 0.0025 }, desc: 'Turns propellant into charge when the batteries run low.' },
  { id: 'antenna', name: 'Whisker antenna', cat: 'Control', tier: 0, cost: 350, mass: 0.01, w: 0.4, h: 0.8, attach: 'side', side: false,
    antenna: { range: 5e6 }, desc: 'Sends data home within 5,000 km of Vesper.' },
  { id: 'dish', name: 'Big Ear dish', cat: 'Control', tier: 2, cost: 2200, mass: 0.1, w: 0.9, h: 0.5, attach: 'side', side: false,
    antenna: { range: 1e9 }, deploy: true, desc: 'Sends data home from anywhere in the system. Unfold with U.' },

  // ---- landing and recovery ----
  { id: 'chute', name: 'Canopy parachute', cat: 'Recovery', tier: 0, cost: 420, mass: 0.1, w: 1.0, h: 0.55, attach: 'stack', side: false,
    chute: { area: 700, safe: 250 }, desc: 'Once armed, opens when falling below 250 m/s and 12 km up; torn off if forced open much faster.' },
  { id: 'radchute', name: 'Radial parachute', cat: 'Recovery', tier: 1, cost: 450, mass: 0.1, w: 0.4, h: 0.8, attach: 'side', side: false,
    chute: { area: 500, safe: 250 } },
  { id: 'shield', name: 'Heat shield', cat: 'Recovery', tier: 0, cost: 300, mass: 0.1, w: 1.25, h: 0.3, attach: 'stack', side: false,
    shield: true, res: { ablator: 200 }, maxTemp: 3300, desc: 'Burns away to keep the heat out. Face it into the air (retrograde).' },
  { id: 'shield2', name: 'Wide heat shield', cat: 'Recovery', tier: 2, cost: 900, mass: 0.4, w: 2.5, h: 0.3, attach: 'stack', side: false,
    shield: true, res: { ablator: 800 }, maxTemp: 3300 },
  { id: 'legs', name: 'Landing legs', cat: 'Recovery', tier: 1, cost: 450, mass: 0.05, w: 0.4, h: 1.3, attach: 'side', side: false,
    legs: true, crash: 12, desc: 'Take landings up to 12 m/s. Lower them with G.' },

  // ---- docking and capture ----
  { id: 'port', name: 'Docking port', cat: 'Docking', tier: 2, cost: 500, mass: 0.05, w: 1.0, h: 0.4, attach: 'stack', side: true,
    port: true, desc: 'Joins two craft. Its face must meet another port at under 0.5 m/s.' },
  { id: 'claw', name: 'Grapple claw', cat: 'Docking', tier: 2, cost: 1400, mass: 0.15, w: 1.25, h: 1.1, attach: 'stack', side: false,
    claw: true, desc: 'Grabs anything: asteroids, old satellites. Touch at under 0.8 m/s.' },
  { id: 'cargo', name: 'Cargo pod', cat: 'Docking', tier: 2, cost: 800, mass: 0.2, w: 1.25, h: 2.6, attach: 'both', side: true,
    res: { cargo: 1000 }, desc: 'One tonne of supplies, for stations and bases.' },

  // ---- science ----
  { id: 'thermo', name: 'Thermometer', cat: 'Science', tier: 0, cost: 250, mass: 0.005, w: 0.6, h: 0.5, attach: 'side', side: false,
    exp: 'temp' },
  { id: 'baro', name: 'Barometer', cat: 'Science', tier: 0, cost: 300, mass: 0.005, w: 0.3, h: 0.5, attach: 'side', side: false,
    exp: 'pressure' },
  { id: 'seismo', name: 'Seismometer', cat: 'Science', tier: 1, cost: 700, mass: 0.02, w: 0.35, h: 0.65, attach: 'side', side: false,
    exp: 'seismic' },
  { id: 'scoop', name: 'Sample scoop', cat: 'Science', tier: 1, cost: 900, mass: 0.05, w: 0.6, h: 0.6, attach: 'side', side: false,
    exp: 'sample', samples: 2, desc: 'Digs a surface sample when landed. Samples count only once back on Vesper.' },
  { id: 'gravi', name: 'Gravity scanner', cat: 'Science', tier: 2, cost: 2200, mass: 0.1, w: 1.25, h: 1.0, attach: 'stack', side: true,
    exp: 'gravity' },
  { id: 'lab', name: 'Science lab', cat: 'Science', tier: 3, cost: 9000, mass: 3.5, w: 2.5, h: 3.5, attach: 'stack', side: true,
    lab: { rate: 0.004, use: 3 }, res: { power: 300 }, drag: 0.3,
    desc: 'Studies the data it holds for more science, slowly, with charge. Best on a station.' },

  // ---- mining and stations ----
  { id: 'drill', name: 'Auger drill', cat: 'Industry', tier: 2, cost: 2400, mass: 0.25, w: 0.6, h: 1.4, attach: 'side', side: false,
    drill: { rate: 0.6, use: 3 }, deploy: true, desc: 'Digs ore when landed or held to an asteroid. Unfold with U.' },
  { id: 'oretank', name: 'Ore tank', cat: 'Industry', tier: 2, cost: 900, mass: 0.3, w: 2.5, h: 1.9, attach: 'both', side: true,
    res: { ore: 3000 }, empty: ['ore'] },
  { id: 'isru', name: 'Refinery', cat: 'Industry', tier: 3, cost: 7000, mass: 2.2, w: 2.5, h: 1.8, attach: 'stack', side: true,
    isru: { rate: 0.8, use: 10 }, desc: 'Turns ore into propellant: 1 kg of ore gives 0.8 kg. Needs plenty of charge.' },
  { id: 'hab', name: 'Habitat module', cat: 'Industry', tier: 3, cost: 6500, mass: 3.0, w: 2.5, h: 3.6, attach: 'stack', side: true,
    hab: 4, res: { power: 500 }, use: 0.2, drag: 0.3, desc: 'Living room for four: the heart of a station.' },
];

const PART = Object.fromEntries(PARTS.map((p) => [p.id, p]));

// a contract's client payload is a part made for it: a sealed satellite with its own probe core and power
function payloadPart(c) {
  return { id: 'payload:' + c.id, name: c.client + ' payload', cat: 'Contracts', tier: 0, cost: 0, mass: c.mass,
    w: 1.25, h: 1.4 + c.mass * 0.3, attach: 'stack', side: false, cmd: 'probe', torque: 0.5, use: 0,
    res: { power: 100 }, solar: 0, payload: c.id, drag: 0.2, desc: 'Carry it to the orbit asked and let it go.' };
}

function partDef(id) {
  if (PART[id]) return PART[id];
  if (id.startsWith('payload:') && typeof game !== 'undefined') {
    const c = game.contracts.find((k) => k.id === id.slice(8));
    if (c) return payloadPart(c);
  }
  if (id.startsWith('payload:')) return payloadPart({ id: id.slice(8), client: 'Client', mass: 1 });
  if (id === 'asteroid' || id === 'derelict') return SPECIAL[id];
  throw new Error('unknown part ' + id);
}

// things in orbit that nobody built in the assembly hall
const SPECIAL = {
  asteroid: { id: 'asteroid', name: 'Asteroid', cat: 'Special', cost: 0, mass: 0, w: 12, h: 10, attach: 'stack', side: false,
    res: { ore: 0 }, drag: 30, rock: true },
  derelict: { id: 'derelict', name: 'Old satellite', cat: 'Special', cost: 0, mass: 0.8, w: 1.25, h: 1.6, attach: 'stack', side: false,
    cmd: 'probe', drag: 0.4, dead: true },
};
