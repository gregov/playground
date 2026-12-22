'use strict';
/*
 * Signal Decay: the rules, shared by every file (a port of decay.h and the tables of rules.c, mapgen.c and ship.c).
 *
 * A salvage crew of three boards a dying colony ship. A mission is a battle on a small square grid (rules.js, made by
 * mapgen.js); between missions the crew repairs the ship's modules, routes power and places its techs (ship.js).
 * Nothing in the rules draws.
 *
 * The grid: x grows to the east (down and right on the screen), y to the south (down and left). Each cell owns the
 * walls on its north and west edges; the south and east edges of the map are closed and not drawn.
 *
 * As in the C, the grids are indexed [y][x]: b.floor[y][x], b.wall[y][x][EDGE_N], b.prop[y][x], b.fire[y][x].
 * Load order: decay.js, rules.js, mapgen.js, ship.js, save.js. Every top-level name is a global.
 */

const MAP_MAX = 10;
const MAX_UNITS = 16;
const MAX_PILE = 48;
const HAND_MAX = 7;
const HAND_SIZE = 5;
const MAX_SQUAD = 3;      /* crew on a mission: the dock has three places */
const MAX_ROSTER = 6;
const MAX_FALLEN = 12;
const NUM_SECTORS = 6;
const NUM_MODULES = 8;
const NUM_STATIONS = 4;
const LOG_LINES = 6;
const SIGNAL_NEEDED = 6;
const CAMPAIGN_VERSION = 3;   /* raise it whenever a saved meaning changes, such as the order of the cards */

const DIR_N = 0, DIR_E = 1, DIR_S = 2, DIR_W = 3, DIR_NONE = -1;
const DX = Object.freeze([0, 1, 0, -1]), DY = Object.freeze([-1, 0, 1, 0]);

const F_SPACE = 0, F_HULL = 1, F_HULL_LIT = 2, F_GRATE = 3, F_SCORCH = 4, F_FROST = 5, F_ICE = 6, F_CRACKED = 7,
    F_BREACH = 8, F_COOLANT = 9, F_ELECTRIC = 10, F_VAULT = 11, F_GLASS = 12, F_DOCK = 13, F_COUNT = 14;
const EDGE_N = 0, EDGE_W = 1;
const W_NONE = 0, W_HULL = 1, W_DOOR = 2, W_DOOR_OPEN = 3, W_WELDED = 4, W_GLASS = 5, W_GLASS_CRACKED = 6,
    W_AIRLOCK = 7, W_AIRLOCK_OPEN = 8, W_COUNT = 9;
const P_NONE = 0, P_CRATE = 1, P_CRATES = 2, P_PIPE_N = 3, P_PIPE_W = 4, P_CRYO = 5, P_CRYO_BURST = 6, P_GAS = 7,
    P_OXYGEN = 8, P_TERMINAL = 9, P_TERMINAL_HACKED = 10, P_JUNCTION = 11, P_POD = 12, P_POD_EMPTY = 13, P_VAULT = 14,
    P_VAULT_OPEN = 15, P_FUEL = 16, P_SCRAP = 17, P_DEBRIS = 18, P_COVER = 19, P_CONSOLE = 20, P_COUNT = 21;

/* blocks: nobody stands or walks there, and shots stop at it.
 * cover: 0 none, 1 low (a shot goes over it, one less damage to whoever is right behind), 2 high (stops a shot) */
const PROPS = Object.freeze([
    /* P_NONE */ { name: '', blocks: false, cover: 0 },
    /* P_CRATE */ { name: 'Cargo crate', blocks: true, cover: 1 },
    /* P_CRATES */ { name: 'Stacked crates', blocks: true, cover: 2 },
    /* P_PIPE_N */ { name: 'Coolant pipe', blocks: true, cover: 1 },
    /* P_PIPE_W */ { name: 'Coolant pipe', blocks: true, cover: 1 },
    /* P_CRYO */ { name: 'Cryo tank', blocks: true, cover: 2 },
    /* P_CRYO_BURST */ { name: 'Burst cryo tank', blocks: true, cover: 1 },
    /* P_GAS */ { name: 'Gas canister', blocks: true, cover: 2 },
    /* P_OXYGEN */ { name: 'Oxygen rack', blocks: true, cover: 1 },
    /* P_TERMINAL */ { name: 'Security terminal', blocks: true, cover: 1 },
    /* P_TERMINAL_HACKED */ { name: 'Hacked terminal', blocks: true, cover: 1 },
    /* P_JUNCTION */ { name: 'Junction box', blocks: true, cover: 1 },
    /* P_POD */ { name: 'Stasis pod', blocks: true, cover: 2 },
    /* P_POD_EMPTY */ { name: 'Empty pod', blocks: true, cover: 1 },
    /* P_VAULT */ { name: 'Salvage vault', blocks: true, cover: 2 },
    /* P_VAULT_OPEN */ { name: 'Open vault', blocks: true, cover: 2 },
    /* P_FUEL */ { name: 'Fuel cells', blocks: true, cover: 1 },
    /* P_SCRAP */ { name: 'Scrap', blocks: false, cover: 0 },
    /* P_DEBRIS */ { name: 'Debris', blocks: true, cover: 2 },
    /* P_COVER */ { name: 'Cover panel', blocks: true, cover: 1 },
    /* P_CONSOLE */ { name: 'Console', blocks: true, cover: 1 },
].map(Object.freeze));

/* ------------------------------------------------------------------ units */
const U_ENGINEER = 0, U_BREAKER = 1, U_MEDIC = 2, U_DRONE = 3, U_HEAVY = 4, U_TURRET = 5, U_COUNT = 6;
const UNITS = Object.freeze([
    /* U_ENGINEER */ { name: 'Engineer', hp: 4, move: 3, damage: 0, crew: true },
    /* U_BREAKER */ { name: 'Breaker', hp: 5, move: 4, damage: 0, crew: true },
    /* U_MEDIC */ { name: 'Medic', hp: 4, move: 3, damage: 0, crew: true },
    /* U_DRONE */ { name: 'Drone', hp: 2, move: 3, damage: 1, crew: false },
    /* U_HEAVY */ { name: 'Heavy drone', hp: 4, move: 2, damage: 2, crew: false },
    /* U_TURRET */ { name: 'Turret', hp: 3, move: 0, damage: 1, crew: false },
].map(Object.freeze));

/* ------------------------------------------------------------------ cards */
const C_ROUNDS = 0, C_AP_ROUNDS = 1, C_CUTTER = 2, C_OVERLOAD = 3, C_GAUNTLET = 4, C_COVER = 5, C_SEAL = 6, C_STIM = 7,
    C_MAGBOOTS = 8, C_COOLANT = 9, C_REROUTE = 10, C_TRIAGE = 11, C_SCAN = 12, C_THERMAL = 13, C_SHORT = 14,
    C_TRAUMA = 15, C_COUNT = 16;
const CT_EQUIPMENT = 0, CT_PROTOCOL = 1, CT_IMPROVISATION = 2, CT_DAMAGE = 3, CT_TRAUMA = 4;
const AIM_SELF = 0, AIM_LINE = 1, AIM_ADJACENT = 2;
/* price: scrap, in the workshop; 0: not sold */
const CARDS = Object.freeze([
    { name: 'Basic Rounds', art: 'rounds', text: 'Shoot along a line: 1 damage.', type: CT_EQUIPMENT, ap: 1, aim: AIM_LINE, price: 1 },
    { name: 'Piercing Rounds', art: 'ap-rounds', text: 'Shoot along a line: 2 damage, cover does not help.', type: CT_EQUIPMENT, ap: 1, aim: AIM_LINE, price: 3 },
    { name: 'Plasma Cutter', art: 'cutter', text: 'A short line: 2 damage to everyone in it. Cuts welds.', type: CT_EQUIPMENT, ap: 2, aim: AIM_LINE, price: 3 },
    { name: 'Overload Capacitor', art: 'overload', text: '+2 AP. A Short Circuit goes into the discard.', type: CT_IMPROVISATION, ap: 0, aim: AIM_SELF, price: 2 },
    { name: 'Ram Gauntlet', art: 'gauntlet', text: 'Next to you: 1 damage and a push of 2 tiles.', type: CT_EQUIPMENT, ap: 1, aim: AIM_ADJACENT, price: 2 },
    { name: 'Deploy Cover', art: 'cover', text: 'An empty tile next to you: a low cover panel.', type: CT_EQUIPMENT, ap: 1, aim: AIM_ADJACENT, price: 2 },
    { name: 'Emergency Seal', art: 'seal', text: 'Next to you: seal a breach, put out a fire.', type: CT_IMPROVISATION, ap: 1, aim: AIM_ADJACENT, price: 2 },
    { name: 'Stim Shot', art: 'stim', text: '+1 AP and heal 1.', type: CT_PROTOCOL, ap: 0, aim: AIM_SELF, price: 2 },
    { name: 'Mag Boots', art: 'magboots', text: 'This round: no vent pulls you, no ice slides you.', type: CT_EQUIPMENT, ap: 0, aim: AIM_SELF, price: 2 },
    { name: 'Coolant Flood', art: 'coolant', text: '3 tiles of ice along a line; fires there go out.', type: CT_IMPROVISATION, ap: 1, aim: AIM_LINE, price: 2 },
    { name: 'Reroute Power', art: 'reroute', text: 'Electrified floors go dead; turrets skip this round.', type: CT_PROTOCOL, ap: 1, aim: AIM_SELF, price: 3 },
    { name: 'Triage', art: 'triage', text: 'A crewmate next to you heals 2.', type: CT_PROTOCOL, ap: 1, aim: AIM_ADJACENT, price: 2 },
    { name: 'Salvage Scan', art: 'scan', text: 'Draw 2 cards.', type: CT_PROTOCOL, ap: 0, aim: AIM_SELF, price: 2 },
    { name: 'Thermal Gear', art: 'thermal', text: 'No burns, no sliding this round. Frozen sectors need it.', type: CT_EQUIPMENT, ap: 0, aim: AIM_SELF, price: 2 },
    { name: 'Short Circuit', art: 'short', text: 'Dead weight. Playing it only clears your hand of it.', type: CT_DAMAGE, ap: 1, aim: AIM_SELF, price: 0 },
    { name: 'Trauma', art: 'trauma', text: 'A bad memory. 2 AP to set it aside.', type: CT_TRAUMA, ap: 2, aim: AIM_SELF, price: 0 },
].map(Object.freeze));

/* What a crew member can do without a card: always on the action bar. */
const ACT_MOVE = 0, ACT_ROLE = 1, ACT_INTERACT = 2, ACT_EXTRACT = 3, ACT_COUNT = 4;

/* ------------------------------------------------------------------ the battle */
const LOOT_CARD = 1, LOOT_BLUEPRINT = 2, LOOT_RELIC = 3;
const END_NONE = 0, END_EXTRACTED = 1, END_CASCADE = 2, END_WIPED = 3;
const FX_SHOT = 0, FX_BLAST = 1, FX_ICE = 2, FX_SPARK = 3, FX_VENT = 4, FX_HEAL = 5;

/* ------------------------------------------------------------------ the campaign */
const M_SOLAR = 0, M_HYDRO = 1, M_SMELTER = 2, M_WORKSHOP = 3, M_REACTOR = 4, M_COMMS = 5, M_MEDBAY = 6, M_PATCHING = 7;
const S_REACTOR = 0, S_COMMS = 1, S_MEDBAY = 2, S_PATCHING = 3;
const SEC_FROZEN = 1, SEC_SCORCHED = 2, SEC_SEALED = 4;
const BP_TECH = 1, BP_CELL = 2, BP_DOCK = 4, BP_AIR = 8, BP_SURGE = 16, BP_COUNT = 5;

/* scrap, fuel: to repair */
const MODULES = Object.freeze([
    { name: 'Solar Array', art: 'solar', text: '+1 power. Linked with Hydroponics: +2 air on missions.', scrap: 3, fuel: 0 },
    { name: 'Hydroponics Bay', art: 'hydro', text: '+3 air on every mission.', scrap: 3, fuel: 0 },
    { name: 'Scrap Smelter', art: 'smelter', text: '+1 scrap after each mission. Linked with the Workshop: basic rounds become piercing.', scrap: 4, fuel: 0 },
    { name: 'Workshop', art: 'workshop', text: 'Sells new cards between missions.', scrap: 4, fuel: 0 },
    { name: 'Reactor', art: 'reactor', text: '+3 power. Burns a fuel cell each cycle; without fuel only +1.', scrap: 5, fuel: 2 },
    { name: 'Comms Relay', art: 'comms', text: 'Sends the signal home. A tech at its station builds the signal.', scrap: 6, fuel: 0 },
    { name: 'Medbay', art: 'medbay', text: 'Wounds heal 2 a cycle instead of 1.', scrap: 3, fuel: 0 },
    { name: 'Hull Patching', art: 'patching', text: 'Debris waves only land every other cycle.', scrap: 3, fuel: 0 },
].map(Object.freeze));

const STATION_NAMES = Object.freeze(['Reactor Maintenance', 'Comms Relay', 'Medbay', 'Hull Patching']);
const STATION_TEXT = Object.freeze([
    '+1 power while the reactor is online.',
    '+1 signal each cycle while the relay works.',
    'The most wounded crew member heals fully; one Trauma card goes.',
    'Stops the next debris wave.',
]);
const SECTOR_NAMES = Object.freeze(['Cargo Spine', 'Cryo Vaults', 'Reactor Ring', 'Hab Ring', 'Hydro Deck', 'Command Bridge']);
const SECTOR_TEXT = Object.freeze([
    'Crates and coolant lines. Open to the debris belt.',
    'Frozen sleepers and cryo tanks. Ice underfoot.',
    'Live floors and fires around the old reactor.',
    'Living quarters. Sleepers in stasis, glass everywhere.',
    'Hydroponics gone wild. Coolant spills, scrap.',
    'Terminals, turrets and the heaviest drones.',
]);
const BLUEPRINT_NAMES = Object.freeze([
    'Expanded bunks: +1 tech', 'Spare power cell: +1 power', 'Dock barricades: cover by the dock',
    'Air scrubbers: +2 air', 'Adrenal surge: +1 AP on the first round',
]);

const RANK_RECRUIT = 0, RANK_SPACER = 1, RANK_SPECIALIST = 2, RANK_VETERAN = 3, RANK_CHIEF = 4, RANK_COUNT = 5;
const RANK_NAMES = Object.freeze(['Recruit', 'Spacer', 'Specialist', 'Veteran', 'Chief']);

/* the lab's projects: they take techs' cycles, and the bigger ones data cores */
const R_MEDICINE = 0, R_TEARDOWN = 1, R_CUTTER = 2, R_VAULT = 3, R_AIR = 4, R_THERMAL = 5, R_COMPOSITES = 6,
    R_RELIC = 7, R_RELAY = 8, R_MAGNETS = 9, R_COUNT = 10;
/* needs: a project that must be done first, or -1 */
const RESEARCH = Object.freeze([
    { name: 'Field Medicine', text: "The Medic's patch heals 2 instead of 1.", cost: 3, data: 0, needs: -1 },
    { name: 'Drone Teardown', text: 'Drones and heavy drones come in with 1 less health.', cost: 5, data: 1, needs: -1 },
    { name: 'Cutter Refit', text: 'The Plasma Cutter reaches 4 tiles instead of 3.', cost: 4, data: 1, needs: -1 },
    { name: 'Vault Bracing', text: "An open vault's hull gauge holds to 10 instead of 8.", cost: 4, data: 0, needs: -1 },
    { name: 'Air Recyclers', text: '+2 air on every mission.', cost: 3, data: 0, needs: -1 },
    { name: 'Thermal Weave', text: 'Frozen sectors can be boarded without Thermal Gear.', cost: 4, data: 1, needs: R_AIR },
    { name: 'Hull Composites', text: 'Every repair costs 1 scrap less.', cost: 5, data: 1, needs: -1 },
    { name: 'Relic Analysis', text: 'What the relics hold boosts the signal: +2 at once.', cost: 4, data: 2, needs: -1 },
    { name: 'Relay Amplifier', text: 'A tech at the Comms Relay builds 2 signal a cycle instead of 1.', cost: 6, data: 2, needs: R_RELIC },
    { name: 'Mag Anchors', text: 'Two pairs of Mag Boots join the deck.', cost: 2, data: 0, needs: -1 },
].map(Object.freeze));

/* names for the crew, mixed at random */
const FIRST = Object.freeze(['Ines', 'Tomas', 'Mara', 'Oskar', 'Lena', 'Dario', 'Yuki', 'Femi', 'Sol', 'Petra',
    'Ilya', 'Noor', 'Kasimir', 'Ada', 'Rui', 'Hollis', 'Zara', 'Bram', 'Esme', 'Teo']);
const LAST = Object.freeze(['Varga', 'Okafor', 'Lindqvist', 'Moreau', 'Castell', 'Brandt', 'Ito', 'Sahin',
    'Kowal', 'Reyes', 'Dufresne', 'Achebe', 'Holm', 'Novak', 'Quist', 'Ferro']);

/* ------------------------------------------------------------------ the structs, zero-filled as memset leaves them */

/* What snprintf leaves of text in a char buffer of size bytes (the text is ASCII). */
function cut_to(text, size) { return text.length < size ? text : text.slice(0, size - 1); }

/* A MAP_MAX x MAP_MAX grid, [y][x], every cell set to value: for reach()'s dist and the like. */
function new_grid(value) {
    const g = [];
    for (let y = 0; y < MAP_MAX; y++) g.push(new Array(MAP_MAX).fill(value));
    return g;
}

function new_unit() {
    return {
        kind: 0, x: 0, y: 0, hp: 0, maxhp: 0, ap: 0, move: 0,
        crew: 0,            /* index into the campaign's crew, or -1 */
        facing: 0,          /* 0..7, the sprite's: 0 up-right (north) and on clockwise */
        attack: 0,          /* a hostile's telegraphed attack: a direction, or DIR_NONE */
        alive: false,
        anchored: false,    /* mag boots: no pull, no slide this round */
        insulated: false,   /* thermal gear: no fire, no slide this round */
        off: false,         /* a turret shut down by a hacked terminal */
        escaped: false,     /* left on the shuttle */
        name: '',           /* a crew member's own name: 19 characters at most */
    };
}

function new_loot() {
    return {
        scrap: 0, fuel: 0, survivors: 0, relics: 0, data: 0,
        cards: new Array(8).fill(0), ncards: 0,
        blueprints: 0,      /* bits of BP_ */
    };
}

function new_battle() {
    const wall = [];
    for (let y = 0; y < MAP_MAX; y++) {
        const row = [];
        for (let x = 0; x < MAP_MAX; x++) row.push([0, 0]);
        wall.push(row);
    }
    const units = [];
    for (let i = 0; i < MAX_UNITS; i++) units.push(new_unit());
    const pairs = (n, k) => Array.from({ length: n }, () => new Array(k).fill(0));
    return {
        w: 0, h: 0, sector: 0,
        floor: new_grid(0),
        wall,               /* [y][x][EDGE_N or EDGE_W] */
        prop: new_grid(0),
        fire: new_grid(false),
        units, nunits: 0,
        draw: new Array(MAX_PILE).fill(0), ndraw: 0,
        hand: new Array(HAND_MAX).fill(0), nhand: 0,
        discard: new Array(MAX_PILE).fill(0), ndiscard: 0,
        round: 0, air: 0,
        gauge: 0, gauge_max: 0, pulls: 0,   /* gauge < 0: the vault is still shut */
        meteor: pairs(4, 2), nmeteor: 0,    /* cells the next shower strikes */
        spread: pairs(6, 2), nspread: 0,    /* cells the fire takes next */
        spawn: [0, 0],                      /* where a drone comes in next round; x < 0: none */
        loot: new_loot(),
        end: 0,
        perks: 0,                           /* what the lab has worked out: bits of 1 << R_ */
        rng: 0,                             /* uint32 */
        log: new Array(LOG_LINES).fill(''), /* lines of 95 characters at most */
        nlog: 0,
        flash: pairs(24, 3), nflash: 0,     /* what happened, for the screen to show: x, y, kind (FX_) */
    };
}

function new_crew() {
    return {
        kind: 0, hp: 0, maxhp: 0, move: 0, missions: 0,
        alive: false, squad: false,         /* squad: picked for the next mission */
        name: '',
    };
}

function new_fallen() {                     /* the memorial */
    return { name: '', kind: 0, missions: 0, cycle: 0, sector: 0 };
}

function new_campaign() {
    const crew = [], fallen = [];
    for (let i = 0; i < MAX_ROSTER; i++) crew.push(new_crew());
    for (let i = 0; i < MAX_FALLEN; i++) fallen.push(new_fallen());
    return {
        version: 0, seed: 0, rng: 0,        /* uint32 */
        cycle: 0, cycles_max: 0,
        scrap: 0, fuel: 0, signal: 0, techs: 0, data: 0,
        crew, ncrew: 0,
        fallen, nfallen: 0,
        lab: 0, project: 0,                 /* techs in the lab; the project they work on, or -1 */
        progress: new Array(R_COUNT).fill(0),
        researched: 0,                      /* bits of 1 << R_ */
        funded: 0,                          /* projects whose data cores are paid: bits of 1 << R_ */
        online: new Array(NUM_MODULES).fill(false), powered: new Array(NUM_MODULES).fill(false),
        station: new Array(NUM_STATIONS).fill(0),   /* techs at each: 0 or 1 */
        deck: new Array(MAX_PILE).fill(0), ndeck: 0,
        sector: new Array(NUM_SECTORS).fill(0),     /* SEC_ bits */
        visits: new Array(NUM_SECTORS).fill(0),
        blueprints: 0,
        debris_target: 0,                   /* the module the next debris wave strikes, or -1 */
        shop: [0, 0, 0],                    /* the workshop's offer this cycle; -1: bought */
        upgraded: false,                    /* the smelter and the workshop turned basic rounds into piercing ones */
        over: false, won: false,
        news: new Array(6).fill(''),        /* what the last cycle brought, for the ship screen: 95 characters at most */
        nnews: 0,
    };
}
