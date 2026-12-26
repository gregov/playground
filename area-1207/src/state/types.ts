/* Everything the game remembers. Plain data only: numbers, strings, arrays and objects,
 * so the whole state goes through JSON.stringify and back unchanged (see save.ts). */

/** Compass direction. 0 = north (y - 1), then clockwise in 45° steps: NE, E, SE, S, SW, W, NW. */
export type Dir = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

/** Who a unit fights for. Civilians fight for nobody: the hostiles go for them, and they run. */
export type Faction = 'squad' | 'hostile' | 'civilian';

/** What a unit is. The numbers that go with each kind are in engine/tiles.ts. */
export type UnitKind = 'operative' | 'skitter' | 'warder' | 'drifter' | 'civilian' | 'platform';

/** How one of the unit's own people looks, on the ground and in the portraits: an operative in armour, or an
 *  investigator in a suit. They fight by the same rules; investigators are hired as such (engine/mission.ts). */
export type Figure = 'operative' | 'investigator';

export type FireMode = 'snap' | 'aimed' | 'auto';

/** What a unit shoots with. The numbers are in engine/items.ts. */
export type WeaponId = 'sidearm' | 'carbine' | 'heavyGun' | 'launcher' | 'beamer' | 'needler' | 'lance' | 'platformCannon' | 'platformLauncher';
/** What goes into a gun: a clip, a rocket, a charge for one of theirs. */
export type AmmoId = 'sidearmClip' | 'carbineClip' | 'heavyAP' | 'heavyHE' | 'heavyIN' | 'rocket' | 'needlerCharge' | 'lanceCharge' | 'platformShell' | 'platformRocket';
/** What is thrown, dropped or left behind to go off. */
export type ExplosiveId = 'grenade' | 'mine' | 'charge' | 'smoke';
/** Everything else an operative can carry. */
export type KitId = 'baton' | 'medkit' | 'sensor' | 'psiLens';
/** Anything that can be carried, dropped or picked up. A body is what is left of a unit that is down. */
export type ItemKind = WeaponId | AmmoId | ExplosiveId | KitId | 'body';

/** One thing, carried or lying on the ground. Only the fields that belong to its kind are set. */
export interface Item {
  /** Unique within its mission. */
  id: number;
  kind: ItemKind;
  /** A gun that takes clips: the one in it and the rounds left, or null when it is empty. */
  clip?: { kind: AmmoId; rounds: number } | null;
  /** Loose ammunition: rounds left in it. */
  rounds?: number;
  /** An explosive: turns left before it goes off, once primed; null until then. A primed mine is armed instead. */
  fuse?: number | null;
  /** Who primed it: the blast is theirs. */
  by?: number;
  /** A medkit: uses left. */
  uses?: number;
  /** A body: the unit it is. */
  unitId?: number;
  /** A weapon one of them came with: what scores as theirs recovered (the squad's own needlers do not). */
  theirs?: boolean;
}

/** Something lying on the ground, and where. */
export interface GroundItem extends Cell {
  item: Item;
}

export type BodyPart = 'head' | 'torso' | 'rightArm' | 'leftArm' | 'rightLeg' | 'leftLeg';
/** The side of a unit a hit comes from. Blasts and fire come from below. */
export type ArmorSide = 'front' | 'side' | 'rear' | 'under';

/** What a unit did on a mission that teaches it something, counted for the end of it. */
export interface Experience {
  shots: number;
  hits: number;
  throws: number;
  reactions: number;
  melee: number;
  /** Times it was hurt, and times its nerve held when it might have gone. */
  hurt: number;
  nerve: number;
}

export interface Cell {
  x: number;
  y: number;
  z: number;
}

/** A place on the globe, in degrees: longitude east of Greenwich, latitude north of the equator. */
export interface LonLat {
  lon: number;
  lat: number;
}

/** A site, stored as flat arrays with one entry per cell. Index = (z * h + y) * w + x.
 *  The ids are defined in engine/tiles.ts. */
export interface MapState {
  w: number;
  h: number;
  levels: number;
  /** What is underfoot in each cell. 0 = nothing (open air). */
  floor: number[];
  /** What stands in the middle of each cell: a tree, a crate, a flight of stairs. 0 = nothing. */
  obj: number[];
  /** The wall on the cell's north edge, between (x, y - 1) and (x, y). 0 = none. */
  wallN: number[];
  /** The wall on the cell's west edge, between (x - 1, y) and (x, y). 0 = none. */
  wallW: number[];
  /** What the squad has seen so far. Bit 1: the cell. Bit 2: its north wall. Bit 4: its west wall. */
  explored: number[];
  /** Smoke and fire, by cell index: how thick the smoke is, how many turns the fire has left. Only cells that have any. */
  smoke: Record<number, number>;
  fire: Record<number, number>;
  /** Is it dark? Then the squad sees far only what is lit; the others see in the dark. */
  night?: boolean;
  /** By cell index, 1 where a lamp, a landing light or their craft's own glow lights the cell. Fire lights it too. */
  light?: number[];
}

export interface SoldierStats {
  timeUnits: number;
  stamina: number;
  health: number;
  bravery: number;
  reactions: number;
  accuracy: number;
  /** How far things can be thrown, and how much can be carried without slowing down. */
  strength: number;
  /** How close a throw lands to where it was meant to. */
  throwing: number;
  /** Psi strength, fixed from birth: how hard a mind pushes, and how hard it pushes back. */
  psiStrength?: number;
  /** Psi skill, trained in a psi lab: how well that strength is used. */
  psiSkill?: number;
}

export interface Unit {
  id: number;
  name: string;
  rank: string;
  faction: Faction;
  kind: UnitKind;
  x: number;
  y: number;
  z: number;
  facing: Dir;
  kneeling: boolean;
  /** The unit's ceilings. The four fields below are what is left of them right now. */
  stats: SoldierStats;
  tu: number;
  energy: number;
  health: number;
  morale: number;
  /** Time units a walking order leaves untouched, so that the unit can still fire back: enough for this kind of shot. */
  reserve: FireMode | 'none';
  kills: number;
  /** For a hostile with nobody in sight: the place it guards, and the place it is walking to. */
  post: Cell | null;
  goal: Cell | null;
  /** For an operative on a campaign: who it is on the unit's roster. */
  soldierId: number | null;
  /** For an operative: their colour, an index into the accents the sprites are drawn in. Without it, the place they
   *  had in the squad. */
  color?: number;
  /** One of the unit's investigators, drawn in a suit rather than armour. */
  investigator?: boolean;
  /** Damage taken off a hit, by the side it comes from. */
  armor: Record<ArmorSide, number>;
  /** What an operative wears: it goes back to the stores with them. */
  vest?: VestId;
  /** What it carries: one thing in each hand (right, then left), small things on the belt, the rest in the pack. */
  hands: [Item | null, Item | null];
  belt: Item[];
  pack: Item[];
  /** The hand whose item the orders use. */
  hand: 0 | 1;
  /** Wounds that bleed, a point of health a turn each, by where they are. */
  wounds: Partial<Record<BodyPart, number>>;
  /** Stun damage. When it reaches the unit's health, the unit is knocked out until it falls back. */
  stun: number;
  exp: Experience;
  /** Taken out of the round of operatives the Tab key goes through, until the next turn. */
  done: boolean;
  /** A hostile the squad has taken control of with a psi lens: it fights for the squad until the turn ends. */
  charmed?: boolean;
  /** Told to hold its fire: it takes no reaction shots, and answers none, until told otherwise. Orders still fire. */
  holdFire?: boolean;
  /** For an operative who died: the turn they fell in. A medkit can still bring them back for a while (REVIVE). */
  fellOn?: number;
}

export type ObjectiveId = 'locate' | 'enter' | 'core' | 'clear' | 'civilians' | 'ingress' | 'quiet' | 'unharmed';

/** What a mission is: a craft on the ground (crashed or landed), a town they have come to frighten, one of
 *  their outposts underground, one hidden in a town behind a shop front, or the unit's own base under attack. */
export type MissionKind = 'wreck' | 'terror' | 'outpost' | 'infiltration' | 'defence';

export interface Objective {
  id: ObjectiveId;
  text: string;
  done: boolean;
  /** For an order to find something (the craft, its power source): where it was first seen, once it has been. */
  at?: Cell;
}

export interface Mission {
  seed: number;
  codename: string;
  turn: number;
  side: Faction;
  map: MapState;
  units: Unit[];
  selectedId: number | null;
  objectives: Objective[];
  /** How many cells there are to walk on, counted once when the site is built: the base of "surveyed %". */
  walkable: number;
  /** Set when the mission is over: the crew is down, the squad is, or the squad has pulled out. */
  outcome: 'won' | 'lost' | 'withdrawn' | null;
  /** The squad's shooting, for the summary. */
  stats: { shots: number; hits: number };
  /** Where the hostiles last knew each operative to be, by unit id, and the turn they knew it. */
  lastKnown: Record<number, Cell & { turn: number }>;
  /** Places a hostile on patrol walks between. */
  waypoints: Cell[];
  /** What the laboratories have learnt about each kind of hostile: a multiplier on the damage the squad does to it. */
  edge: Partial<Record<UnitKind, number>>;
  /** What lies on the ground: dropped, thrown, left by the fallen, or brought down in the transport. */
  items: GroundItem[];
  /** The id the next item made on this mission gets. */
  nextItem: number;
  /** Hostiles that moved during their last turn, by id: what a motion sensor picks up. */
  moved: number[];
  /** How much of their alloy the wreck is worth, if the site is secured. */
  alloys: number;
  /** How hard the hostiles are: an index into LEVELS (engine/levels.ts). */
  level: number;
  /** What kind of mission it is. */
  kind: MissionKind;
  /** Quick mode: the last of them down wins, and they come looking when nothing happens. Absent: the classic game. */
  quick?: true;
  /** Every one of them is down, but the order to find their power source (or their control room) is still open:
   *  the mission goes on, with nobody to fight, until it is found. Those knocked out stay down meanwhile, and one taken
   *  over with the psi lens stays the squad's. */
  cleared?: boolean;
  /** Quick mode: rounds in a row with no shot fired and nobody in sight. Past a point, the others come looking. */
  quiet?: number;
  /** An outpost hidden in a town: they have found out the squad is there. Until then they keep to their posts and their
   *  rounds, and leave the townspeople be; from then on they all come hunting. */
  alarm?: boolean;
}

/** A game with a mission under way: what the tactical rules work on. */
export interface GameState {
  version: 5;
  /** State of the random generator, so that a reloaded game rolls the same dice. */
  rng: number;
  mission: Mission;
}

/* ---------- the strategic layer ---------- */

/** Someone on the unit's roster. On a mission they become a Unit; what happens there is written back here. */
export interface Soldier {
  id: number;
  name: string;
  rank: string;
  stats: SoldierStats;
  health: number;
  kills: number;
  missions: number;
  /** The base they are posted to. */
  base: number;
  alive: boolean;
  /** Picked to go on the next mission, as many as the transport seats. */
  squad: boolean;
  /** The transport they are picked to fly in, by id. Without it, or if it is no longer at their base, the largest
   *  transport there (engine/transports.ts). */
  craft?: number;
  /** What they take on a mission: spoken for on the shelves as it is put in, drawn from the stores at take-off, and
   *  what comes back goes back there. Standard issue (the carbine, its clips, the field vest) is never short. */
  kit: Kit;
  vest: VestId;
  /** Their colour, on the roster and on the ground: an index into the accents the sprites are drawn in. */
  color?: number;
  /** An investigator, hired as one: quicker and a better shot, frailer, and drawn in a suit (engine/mission.ts). */
  investigator?: boolean;
  /** The role whose kit they were last given (a preset's id), until their kit or vest is changed by hand. */
  role?: number;
  /** Sent to the psi lab, to be trained there at the end of each month. */
  psiTraining?: boolean;
  /** Has the psi lab found out how strong their mind is? */
  psiKnown?: boolean;
}

export type VestId = 'field' | 'alloy' | 'flight';

/** A scientist or an engineer: a name, and the project (by id) or job ("alloyVest#0", the first job making it) they
 *  are on, or null. */
export interface Person {
  name: string;
  on: string | null;
}

/** A kit kept under the name of a role ("Medic", "Heavy"), to be given to any operative in one go. */
export interface Preset {
  id: number;
  name: string;
  kit: Kit;
  vest: VestId;
}

/** One thing in a kit. A gun names the clip it is loaded with. */
export interface KitSlot {
  kind: ItemKind;
  clip?: AmmoId;
}

/** What an operative is to carry: one thing in each hand, up to four small things on the belt, the rest in the pack. */
export interface Kit {
  hands: [KitSlot | null, KitSlot | null];
  belt: KitSlot[];
  pack: KitSlot[];
}

export type FacilityKind =
  | 'lift' | 'hangar' | 'quarters' | 'stores' | 'lab' | 'workshop' | 'radar' | 'longRadar' | 'deepRadar'
  | 'defence' | 'containment' | 'psiLab';

/** A part of the base, on its grid of six by six. A hangar takes two by two; (x, y) is its top left. */
export interface Facility {
  id: number;
  kind: FacilityKind;
  x: number;
  y: number;
  /** When it will be finished. 0 once it is. */
  doneAt: number;
}

/** Someone or something on its way to the base: people taken on, an aircraft, or goods bought in. */
export interface Arrival {
  time: number;
  /** When it was sent for: bought, ordered, hired or sent from another base. Missing from older saves. */
  from?: number;
  what: 'soldier' | 'scientist' | 'engineer' | 'goods' | CraftKind;
  /** For goods: what, and how many. */
  item?: string;
  count?: number;
  /** For an operative moving from another base: who. Without it, a soldier arriving is a new recruit. */
  soldierId?: number;
  /** For a new recruit: hired as an investigator. */
  investigator?: boolean;
  /** For an operative moving from another base: the gear of their kit that travels with them, by item. */
  gear?: Record<string, number>;
  /** For a scientist or an engineer moving from another base: who, and that they are moving, not newly hired (they
   *  are paid on the way, as an operative is). */
  name?: string;
  moving?: boolean;
  /** For an aircraft moving from another base: the aircraft itself, kept here while it is on its way. */
  craft?: Craft;
}

/** The workshop's jobs at a base: what is being made, by how many engineers, how many are wanted and made, the hours put
 *  into the next one, and whether that one has been paid for yet. */
export interface Job {
  id: string;
  engineers: number;
  quantity: number;
  made: number;
  progress: number;
  paid: boolean;
  /** Emptied by hand: left with nobody, rather than given the engineers who come free. */
  held?: boolean;
}

/** A chore a base sees to by itself (engine/stewards.ts): buying in what is short, keeping the scientists busy, and
 *  standing down the wounded. */
export type Steward = 'shelves' | 'labs' | 'rota';

/** One of the unit's bases: where it is, what is dug there, who works there, what is on its shelves, what is on its way
 *  to it, and what its laboratories and workshop have in hand. */
export interface Base extends LonLat {
  id: number;
  name: string;
  /** How far its radar sees, in kilometres, and how good it is at picking things up: both come from what is built. */
  radar: number;
  detect: number;
  facilities: Facility[];
  /** People who do not go on missions. */
  staff: { scientists: number; engineers: number };
  /** What is on the shelves, by item: gear, salvage, the dead for the laboratories and the living for containment. */
  stores: Record<string, number>;
  /** Spare gear loaded for a transport, kept by the base while it has none (and in saves from before each transport
   *  had a hold of its own): it goes into the largest transport (engine/transports.ts). */
  hold: Partial<Record<ItemKind, number>>;
  arrivals: Arrival[];
  /** The projects its laboratories have in hand, each with the scientists on it and the scientist-hours put in. */
  research: { id: string; scientists: number; progress: number }[];
  jobs: Job[];
  /** How much the others know of where it is. Past a point, they come for it. */
  exposure: number;
  /** Heavy weapon platforms to load on a transport, kept as `hold` is. */
  platforms: PlatformKind[];
  /** The scientists and engineers by name, and what each is on: kept in step with the numbers in `staff` and on the
   *  projects and jobs, which are what the rules go by (see engine/staff.ts). Missing until first asked for. */
  people?: { scientists: Person[]; engineers: Person[] };
  /** How many names have been given out here: the next one is picked from this. */
  named?: number;
  /** The chores seen to here without being asked. All of them to begin with in quick mode, none in the classic game. */
  auto?: Steward[];
  /** Those stood down to mend, who has their seat meanwhile, and in which transport. */
  standIns?: { resting: number; standIn: number; craft: number }[];
}

/** A heavy weapon platform: tracked, armoured, with no nerve to lose. One carries a cannon, the other rockets. */
export type PlatformKind = 'cannon' | 'rockets';

/** The unit's aircraft: two that are leased (a fighter and a transport), and two its workshop can build. */
export type CraftKind = 'kestrel' | 'heron' | 'merlin' | 'condor';
/** What goes in a fighter's weapon bay. */
export type AirWeaponId = 'cannon' | 'sidewinder' | 'amraam' | 'beamCannon';
export type IntruderKind = 'dart' | 'barge' | 'needle' | 'spire';

/** What one of the unit's craft has been sent after: a contact, a site, or a point on the map to patrol. A point
 *  can be where a contact was last seen: `quarry` is that contact, taken up again if it comes back on the screens. */
export type Target =
  | { kind: 'intruder'; id: number }
  | { kind: 'site'; id: number }
  | { kind: 'point'; lon: number; lat: number; quarry?: number };

/** One of the unit's own aircraft. */
export interface Craft extends LonLat {
  id: number;
  /** The base whose hangar it lives in. */
  base: number;
  kind: CraftKind;
  name: string;
  /** At home: ready to fly, or being refuelled, then rearmed, then mended. Away: on its way out, holding
   *  over a site, patrolling a point, or on its way home. */
  status: 'ready' | 'refuelling' | 'rearming' | 'repairs' | 'out' | 'onStation' | 'patrol' | 'returning';
  target: Target | null;
  /** Seconds of flying left in the tanks. */
  fuel: number;
  hull: number;
  /** What is in each weapon bay, and the rounds left in it. */
  weapons: (AirWeaponId | null)[];
  ammo: number[];
  /** When the stage of the refit it is in will be done. */
  readyAt: number;
  /** Where the contact it was after was last seen, once the radar has lost it. */
  lastSeen: LonLat | null;
  /** For a transport: what is loaded for its next mission, spare gear in the hold and heavy weapon platforms
   *  (engine/transports.ts). Made when first asked for. */
  load?: { hold: Partial<Record<ItemKind, number>>; platforms: PlatformKind[] };
}

/** One of the others' craft, somewhere over the Earth. */
export interface Intruder extends LonLat {
  id: number;
  kind: IntruderKind;
  /** What it came for: to look; to land and take; to land in a town and frighten it; to bring supplies to one of
   *  their outposts; to find the unit's base and attack it; to land and work on the people who run a region; to land
   *  and dig an outpost; or to search for one of the unit's bases. */
  errand: 'survey' | 'harvest' | 'terror' | 'supply' | 'raid' | 'infiltrate' | 'build' | 'hunt';
  state: 'flying' | 'landed' | 'leaving';
  /** Where it is going next, in order. */
  route: LonLat[];
  /** For one on the ground: when it takes off again. */
  until: number;
  hull: number;
  /** The region it came for, if it came for one. */
  region: string | null;
  /** Is it on the unit's screens right now? */
  detected: boolean;
  /** Has it ever been? One that came and went unseen is only heard of afterwards. */
  everSeen: boolean;
  hasLanded: boolean;
  /** For a raid on the base: has the base's missile defence fired at it yet? */
  defended?: boolean;
  /** For one searching for a base: which base, by id. What it finds out is about that one. Not in saves from before. */
  hunted?: number;
}

/** A place on the ground where one of the others' craft is: shot down, or landed. A squad can be sent there. */
export interface Site extends LonLat {
  id: number;
  kind: IntruderKind;
  /** Shot down; landed; landed in a town to frighten it; or one of their outposts, dug in. */
  cause: 'crash' | 'landing' | 'terror' | 'outpost';
  region: string | null;
  /** When it will be gone. */
  expires: number;
  /** The seed the ground there is built from. */
  seed: number;
  /** For a landing: the craft that is sitting there. */
  intruderId: number | null;
  /** Does the unit know of it? A wreck it shot down, always; a landing, only if it was seen. */
  known: boolean;
}

/** One of their outposts: dug in somewhere in a region, adding to their hold on it until it is found and cleared. */
export interface Outpost extends LonLat {
  id: number;
  region: string | null;
  /** When it was dug. */
  built: number;
  /** Has the unit found it? Then it is a site the squad can be sent to. */
  found: boolean;
  /** The site it is, once found. */
  siteId: number | null;
}

export interface RegionState {
  id: string;
  /** What it pays this month, in thousands. */
  funding: number;
  /** How the month has gone there, for and against. It decides next month's funding. */
  mood: number;
  /** How far the others have got with the people who run it: past a point, it makes a deal with them. */
  infiltration: number;
  /** It has made its deal, and pays nothing any more. */
  withdrawn: boolean;
}

export type Stance = 'standoff' | 'cautious' | 'standard' | 'aggressive' | 'disengage';

/** One fighter in an interception: its weapons' cooldowns, and which of them it has been told to hold. */
export interface Wingman {
  id: number;
  /** For each weapon bay, seconds until it can fire again. */
  cooldown: number[];
  /** Bays the pilot has been told not to fire: a missile leaves less of a wreck than a cannon does. */
  holdFire: boolean[];
}

/** An interception in progress: up to four of the unit's fighters and one of the others' craft, and the gap between them. */
export interface Dogfight {
  intruderId: number;
  craft: Wingman[];
  /** Kilometres apart. */
  distance: number;
  stance: Stance;
  /** Seconds since it began. */
  clock: number;
  /** When the intruder turned to run, on the fight's clock, or null if it has not. It does when a hit leaves it badly hurt. */
  ranAt: number | null;
  /** Seconds until the intruder's one weapon can fire again. */
  intruderCooldown: number;
  /** What has happened, newest last. */
  log: string[];
  /** How it ended, once it has. */
  result: 'downed' | 'destroyed' | 'escaped' | 'brokenOff' | 'craftLost' | 'landed' | null;
  /** Put away: the fighters shadow the contact at a distance while the clock runs, and the fight waits. */
  minimised: boolean;
}

/** Money spent and made in a month, by heading, besides pay, upkeep and leases: the month's report and the graphs are made of it. */
export interface Ledger {
  purchases: number;
  sales: number;
  construction: number;
  manufacture: number;
  transfers: number;
  fuel: number;
  repairs: number;
}

/** What a month comes to, kept for the graphs. */
export interface MonthRecord {
  month: number;
  title: string;
  /** What each region paid, by id. */
  income: Record<string, number>;
  /** What each region paid the month before, by id: the change is the month's. Missing from older saves. */
  before?: Record<string, number>;
  /** Pay, upkeep and leases; and everything else spent. */
  maintenance: number;
  spending: number;
  /** What was made from sales. */
  sales: number;
  /** Funds when the month closed. */
  balance: number;
  /** The month's rating. */
  rating: number;
  /** Their activity, and the unit's, by region id. */
  activity: Record<string, number>;
  unit: Record<string, number>;
}

export interface MonthReport {
  /** The month that has just ended, as a name and a year. */
  title: string;
  lines: { region: string; before: number; after: number; mood: number; note: string }[];
  income: number;
  salaries: number;
  upkeep: number;
  leases: number;
  ledger: Ledger;
  /** The month's rating, what went into it, and what the regions make of it. */
  rating: number;
  parts: { label: string; points: number }[];
  verdict: string;
}

/** A line in the unit's log. */
export interface Dispatch {
  time: number;
  text: string;
  tone: 'info' | 'good' | 'warn' | 'bad';
}

export interface World {
  /** Quick mode, for this campaign and its missions. Absent: the classic game. */
  quick?: true;
  /** Milliseconds since 1970, universal time. */
  time: number;
  /** When the campaign began. */
  started: number;
  /** Thousands. */
  funds: number;
  score: number;
  /** The unit's bases, the first one first. Up to eight. */
  bases: Base[];
  /** The base the rules are looking at: the one on screen in the base view, or the one something is happening at. */
  here: number;
  /** Research: what is known. What is in hand is each base's own. */
  research: { done: string[] };
  /** How the campaign ended, once it has. */
  outcome: 'won' | 'lost' | null;
  soldiers: Soldier[];
  /** Kits kept under the names of roles, for every base. */
  presets?: Preset[];
  craft: Craft[];
  intruders: Intruder[];
  sites: Site[];
  regions: RegionState[];
  nextId: number;
  /** When the next intruder is due. */
  nextRaid: number;
  /** The month the clock was in when it was last looked at, counted from year 0. */
  month: number;
  /** Interceptions going on: one shown at a time; the rest put away, their fighters shadowing their contacts. */
  dogfights: Dogfight[];
  /** A squad on the ground: where, who, and what brought them. */
  away: { siteId: number; craftId: number; soldierIds: number[] } | null;
  log: Dispatch[];
  tally: { downed: number; escaped: number; won: number; lost: number };
  /** What the regions paid in the first month, all together: the mark the campaign is measured against. */
  baseline: number;
  /** This month so far: money by heading, their activity and the unit's by region, and what goes into the rating. */
  ledger: Ledger;
  monthly: {
    activity: Record<string, number>;
    unit: Record<string, number>;
    downed: number;
    escaped: number;
    missions: number;
    research: number;
  };
  /** Every month that has closed, oldest first. */
  history: MonthRecord[];
  /** How hard the campaign is: an index into LEVELS (engine/levels.ts). */
  level: number;
  /** Has the player chosen where the base is? Until then the clock does not run, and the map waits for a click on land. */
  sited: boolean;
  /** Their outposts, found or not. */
  outposts: Outpost[];
  /** A raid on a base being fought: the craft that brought it, and the base. */
  raidId: number | null;
  raidBase: number | null;
}

/** Everything that is saved. A campaign has a world, and a mission while a squad is on the ground.
 *  A skirmish is a mission and nothing else. */
export interface Campaign {
  version: 5;
  rng: number;
  world: World | null;
  mission: Mission | null;
  /** The guided first campaign: the step it has reached, or null when there is no guide (any more). */
  guide?: string | null;
}

/** Where the camera was, saved next to the game so that Continue opens on the same view. */
export interface ViewState {
  x: number;
  y: number;
  scale: number;
  level: number;
  autoLevel: boolean;
}

export interface SaveFile {
  version: 5;
  savedAt: number;
  /** What the player called it, for a save in one of the slots. */
  name?: string;
  game: Campaign;
  /** The tactical camera, when the game was saved in the middle of a mission. */
  view: ViewState | null;
}
