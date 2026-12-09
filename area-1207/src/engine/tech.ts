/* What the laboratories can find out and what the workshop can build with it; and what is bought in
 * and sold. Several projects can be in hand at once, each with the scientists put on it, and the
 * workshop can have several jobs going, each with its engineers and the number to be made. Things
 * bought arrive a day or two later; things sold are paid for at once. */

import type { AirWeaponId, CraftKind, FacilityKind, ItemKind, World } from '../state/types.ts';
import { DELIVERY, FACILITIES, SHELVED, capacityOf, craftComing, free, refreshBase, roomFor } from './base.ts';
import { AIR_WEAPONS, BOUGHT_WEAPONS, CRAFT, packOf } from './fleet.ts';
import { ALL_KINDS, GEAR } from './items.ts';
import { craftAt, here } from './here.ts';

export interface ProjectDef {
  id: string;
  name: string;
  /** Work in it: one scientist for this many days, or ten for a tenth of them. */
  days: number;
  /** Projects that have to be finished first. */
  after: readonly string[];
  /** What the laboratory uses up: taken from the stores when the project is started. */
  uses: Readonly<Record<string, number>>;
  /** What it does for the unit, in the game's terms: shown from the start, so the player knows what it is for. */
  effect: string;
  /** A word from the head of the laboratories on it, in character: what they make of it and hope to find. */
  note: string;
  /** What is said when it is done. */
  finding: string;
}

/** Who writes the notes on the projects. */
export const HEAD_OF_RESEARCH = 'Dr. Varga, head of the laboratories';

export const PROJECTS: readonly ProjectDef[] = [
  {
    id: 'beam', name: 'Beam weapons', days: 70, after: [], uses: {},
    effect: 'The workshop can build the Beam carbine: it hits harder than the issue carbine, flies truer and needs no clips. Also the way to the Beam cannon.',
    note: 'The first thing they sent us that we could understand. A bullet is a thing you throw; this is a thing you pour. Give me the lamps, and the budget for the lamps, and I will give you a rifle that never has to be reloaded.',
    finding: 'Light, pumped hard enough, does what a bullet does and does not drop on the way. The workshop can build a carbine round it.',
  },
  {
    id: 'alloy', name: 'Their alloy', days: 50, after: [], uses: { alloys: 10 },
    effect: 'The workshop can cut and wear it: alloy vests take 9 off a hit from the front, where the field vest takes 4. Needler and lance charges are made with a little of it, and several later projects need it.',
    note: 'Every squad comes home with a few plates of it and every squad is told not to lick it. It is cold in a way the room is not. I would like to know what it is cold with.',
    finding: 'It weighs a third of what steel does and stops three times as much. It cannot be made here, but it can be cut and worn: the workshop can turn out vests of it.',
  },
  {
    id: 'skitter', name: 'Skitter autopsy', days: 30, after: [], uses: { skitter: 1 },
    effect: 'A quarter more damage to skitters, for every operative, on every site. Opens the interrogation, and is one of the three bearings for Where they come from.',
    note: 'I have read the squad reports twice, and nobody can tell me where it is soft. I would very much like to know before it finds out where we are.',
    finding: 'Under the shell, everything that matters sits in a ring just behind the eye. The squad now knows where to put a round: a quarter more damage to skitters.',
  },
  {
    id: 'warder', name: 'Warder autopsy', days: 40, after: [], uses: { warder: 1 },
    effect: 'A quarter more damage to warders, for every operative, on every site. Opens the interrogation, and is one of the three bearings for Where they come from.',
    note: 'The hood is what we see, and the hood is not the point. The ones who have stood near it say the room gets quieter. I do not trust a quiet room.',
    finding: 'The hood is armour; the column under it is not, and the light in the chest is what it runs on. A quarter more damage to warders.',
  },
  {
    id: 'core', name: 'Their power source', days: 110, after: ['alloy'], uses: { cores: 1 },
    effect: 'Nothing is made from it at once, but it is the key: their engines, the beam cannon, the deep radar and the last bearing for Where they come from all wait on it. Uses up a power source from the shelves.',
    note: 'It hums. We have put it behind glass, and then behind more glass, and the hum is still there when the lights go off. Whatever it is attached to is not in this building. I want to know where it is plugged in.',
    finding: 'It is not burning anything. It is listening to something a long way off, and what it hears is what drives the craft. That can be listened for.',
  },
  {
    id: 'sensor', name: 'Motion sensor', days: 40, after: [], uses: {},
    effect: 'The workshop can build motion sensors: they show where something moved in the last turn, within ten cells, through walls and in the dark.',
    note: 'Nothing living is ever entirely still, and these things are less still than most. A sheet of foil and a patient engineer, and your squad will know about the corner before the corner knows about them.',
    finding: 'Anything that moves disturbs the air, and the ground, and a sensor can be made that feels it through a wall. The workshop can build them.',
  },
  {
    id: 'needler', name: 'Their needler', days: 25, after: [], uses: { needler: 1 },
    effect: 'Operatives can carry the needler, and the workshop can make charges for it: twenty-four shots each. A fast, light weapon for the hand, not the shoulder.',
    note: 'The grip was made for something with the wrong number of fingers. Give me a week and a good glove-maker, and we will have a squad that can use it anyway. They always say it cannot be done.',
    finding: 'It fires slivers of something like glass, very fast. The grip is the wrong shape for a hand, but a hand can learn it: operatives can carry them, and the workshop can make charges for them.',
  },
  {
    id: 'lance', name: 'Their lance', days: 35, after: ['alloy'], uses: { lance: 1 },
    effect: 'Operatives can carry the lance, and the workshop can make charges for it: ten shots each. Heavy and slow to fire, but the bolt goes through cover.',
    note: 'It is as long as a man and it weighs as much as two. The people who have fired it have no complaints about what it does, and a great many about their shoulders. Send me the stronger ones.',
    finding: 'A long arm that throws a bolt of something that is not quite light. It is heavy, and slow to fire, and it goes through cover: operatives can carry them, and the workshop can make charges for them.',
  },
  {
    id: 'skitterLive', name: 'Skitter interrogation', days: 30, after: ['skitter'], uses: { liveSkitter: 1 },
    effect: 'The radar sees their craft a quarter more often, at every radar the unit has. Opens nothing further, but fewer of them get across the sky unseen.',
    note: 'I will not call it a conversation. It reacts to a map the way a compass does. If it is as afraid of us as the corporal says it is, it will tell us a great deal before it finds a way to stop.',
    finding: 'It does not speak, but it answers: to light, to sounds, to a map. It knows how their craft move, and what they listen for. The radar now picks their craft out more often.',
  },
  {
    id: 'warderLive', name: 'Warder interrogation', days: 45, after: ['warder'], uses: { liveWarder: 1 },
    effect: 'No gain of its own: it is the way to Psionics, and the answer to what the warders have been doing to the staff.',
    note: 'Three of my people have asked to be moved off the containment floor. None of them can say why. That is a symptom, and I intend to find what it is a symptom of.',
    finding: 'The warder thinks at whoever stands near it, and some of the staff hear it. What it thinks of most is a place, a long way off, and the way back to it.',
  },
  {
    id: 'engines', name: 'Their engines', days: 90, after: ['core'], uses: { alloys: 8 },
    effect: 'The workshop can build two aircraft: the Merlin, a fighter faster than anything the unit flies, and the Condor, a transport. Each uses up a power source and a good deal of alloy.',
    note: 'We are not going to understand it. We are going to copy it badly. And badly, I remind the board, is faster than anything we have. Build me an airframe that will not shake itself apart and I will give you a fighter.',
    finding: 'What drives their craft can be copied, badly, and badly is still faster than anything flying. The workshop can build a fighter round it, the Merlin, and a transport, the Condor.',
  },
  {
    id: 'psionics', name: 'Psionics', days: 120, after: ['warderLive'], uses: {},
    effect: 'A psi lab can be built: it trains ten operatives\' psi skill a month, and finds out who has any to train. The way to the psi lens.',
    note: 'The warder is not alone in what it does. Some of ours do it too, a little, and have been told all their lives that they imagine it. Give me a quiet room and the ones who flinch, and we will see who is imagining.',
    finding: 'What the warder does is something some people can learn to do back. A psi lab can be built to find out who, and to train them.',
  },
  {
    id: 'psiLens', name: 'The psi lens', days: 90, after: ['psionics', 'drifterLive'], uses: { alloys: 6, cores: 1 },
    effect: 'The workshop can make psi lenses: an operative whose mind the psi lab has trained can push at a hostile in sight, to break its nerve or to take it over until the turn ends.',
    note: 'We are not building a weapon. We are building a pair of spectacles for a mind that has been taught to look. That the thing on the other side of the lens looks back is a matter I have raised with the board, and been asked to put in writing.',
    finding: 'What the drifter answered to can be made to answer to a trained mind instead. The workshop can make lenses: with one in hand, an operative whose mind the psi lab has trained can push at a hostile it can see.',
  },
  {
    id: 'beamCannon', name: 'Beam cannon', days: 60, after: ['beam', 'core'], uses: { alloys: 6 },
    effect: 'The workshop can build the beam cannon for a fighter\'s weapon bay: it reaches 65 km, further than a spire\'s battery, fires ten shots between charges, and has no rounds to buy.',
    note: 'The carbine was a toy. This is the toy grown up, and fed from a power source instead of a clip. It will reach what the missiles cannot, and when it is done firing it simply waits for the base to refill it.',
    finding: 'The beam, on the scale of an aircraft, fed by what we learned from their power source. It reaches further than a spire\'s battery. The workshop can build one for a fighter\'s weapon bay; it needs no rounds, and charges from the base while the craft is rearmed.',
  },
  {
    id: 'deepRadar', name: 'Deep radar', days: 70, after: ['core'], uses: {},
    effect: 'The base can build a deep radar: it sees 5,500 km, and misses a good deal less than the radar the unit has.',
    note: 'We have been listening on the wrong band. Their craft are quiet on ours, and loud on theirs. Tune a set to the hum in the core, and the sky stops being so empty.',
    finding: 'A set tuned to what their craft run on sees them at 5,500 km, and rarely misses one. It can be built at the base.',
  },
  {
    id: 'drifter', name: 'Drifter autopsy', days: 35, after: [], uses: { drifter: 1 },
    effect: 'A quarter more damage to drifters, for every operative, on every site. Opens the interrogation, and is the way to their flight.',
    note: 'It floats. In a world with weather, this is not a trivial thing to be able to do. Whatever holds it up is also the answer to a lot of questions I did not know to ask.',
    finding: 'What holds it up is a sac of something lighter than air, and something under the sac that pushes against nothing. Hole the sac and it comes down: a quarter more damage to drifters.',
  },
  {
    id: 'drifterLive', name: 'Drifter interrogation', days: 40, after: ['drifter'], uses: { liveDrifter: 1 },
    effect: 'Aircraft on patrol find their outposts twice as often. Opens the psi lens.',
    note: 'It is not the animal I thought. It does not seem to have wanted to come. I would like to give it something to be less afraid of, and see what it offers in return.',
    finding: 'It was carried here, and knows it: it is a passenger, of something bigger, that thinks for it. It knows where their outposts are dug, and the patrols that look for them find them more easily.',
  },
  {
    id: 'flight', name: 'Their flight', days: 80, after: ['drifter', 'alloy'], uses: { alloys: 10 },
    effect: 'The workshop can make flight suits: armour that takes 11 off a hit from the front, and whoever wears one flies, up and down and over what is in the way.',
    note: 'I have the first designs on my desk and I have not slept. Imagine a squad that does not need the stairs. Imagine what they will say when they find out how the alloy was cut.',
    finding: 'What pushes a drifter against nothing can be worn. The workshop can make flight suits: armour of their alloy, and whoever wears one can rise off the ground and come down where they like.',
  },
  {
    id: 'signal', name: 'Where they come from', days: 200, after: ['core', 'skitter', 'warder'], uses: { cores: 2 },
    effect: 'Ends the campaign, in the unit\'s favour. Needs two power sources on the shelves, and a great deal of work from a great many scientists.',
    note: 'Every other project in this building was a step toward this one. The three bearings are there, and the lines cross somewhere. I will say what I have not said to anyone else: I am afraid that the place is closer than we want it to be.',
    finding: 'Three sources, three bearings, and the lines cross. It is not far, as these things go, and now everyone who needs to know it does.',
  },
];

export const projectById = (id: string): ProjectDef | undefined => PROJECTS.find((p) => p.id === id);

/** The project that ends the campaign, in the unit's favour, when it is finished. */
export const LAST_PROJECT = 'signal';

export interface ItemDef {
  id: string;
  name: string;
  /** Work in it: one engineer for this many hours. */
  hours: number;
  /** Thousands, and what comes off the shelves, for each one made. */
  cost: number;
  uses: Readonly<Record<string, number>>;
  /** The research that has to be done first. */
  after: string;
  text: string;
  /** An aircraft: it goes to a hangar, not on a shelf. */
  craft?: CraftKind;
}

export const ITEMS: readonly ItemDef[] = [
  { id: 'beamer', name: 'Beam carbine', hours: 350, cost: 80, uses: { alloys: 4 }, after: 'beam', text: 'Hits harder than the issue carbine and flies truer, and needs no clips.' },
  { id: 'alloyVest', name: 'Alloy vest', hours: 250, cost: 50, uses: { alloys: 6 }, after: 'alloy', text: 'Takes 9 off a hit from the front, where the field vest takes 4.' },
  { id: 'sensor', name: 'Motion sensor', hours: 120, cost: 30, uses: {}, after: 'sensor', text: 'Shows where something moved in the last turn, within ten cells.' },
  { id: 'needlerCharge', name: 'Needler charge', hours: 40, cost: 8, uses: { alloys: 1 }, after: 'needler', text: 'Twenty-four shots for a needler.' },
  { id: 'lanceCharge', name: 'Lance charge', hours: 60, cost: 12, uses: { alloys: 1 }, after: 'lance', text: 'Ten shots for a lance.' },
  { id: 'psiLens', name: 'Psi lens', hours: 500, cost: 150, uses: { alloys: 4 }, after: 'psiLens', text: 'In the hand of a trained mind: a push at a hostile in sight, to break its nerve, or to take it over until the turn ends.' },
  { id: 'flightSuit', name: 'Flight suit', hours: 400, cost: 120, uses: { alloys: 12 }, after: 'flight', text: 'Takes 11 off a hit from the front, and whoever wears it flies: up and down, and over what is in the way.' },
  { id: 'beamCannon', name: 'Beam cannon', hours: 800, cost: 180, uses: { alloys: 10 }, after: 'beamCannon', text: 'For a fighter\'s weapon bay: reaches 65 km, further than a spire\'s battery, ten shots between charges, and no rounds to buy.' },
  { id: 'merlin', name: 'Merlin', hours: 3000, cost: 450, uses: { alloys: 20, cores: 1 }, after: 'engines', text: CRAFT.merlin.text, craft: 'merlin' },
  { id: 'condor', name: 'Condor', hours: 3500, cost: 400, uses: { alloys: 30, cores: 1 }, after: 'engines', text: CRAFT.condor.text, craft: 'condor' },
];

export const itemById = (id: string): ItemDef | undefined => ITEMS.find((i) => i.id === id);

/** Things that are bought in, not made: thousands, for one, or for a pack of rounds. */
export const GOODS: Readonly<Record<string, { name: string; price: number; count: number }>> = {
  ...Object.fromEntries(
    ALL_KINDS.filter((k: ItemKind) => GEAR[k].price !== undefined).map((k) => [k, { name: GEAR[k].name, price: GEAR[k].price!, count: 1 }]),
  ),
  ...Object.fromEntries(BOUGHT_WEAPONS.map((id) => AIR_WEAPONS[id]).flatMap((w, n) => [
    [BOUGHT_WEAPONS[n]!, { name: w.name, price: w.price, count: 1 }],
    [w.roundsItem!, { name: w.pack > 1 ? `${w.short} rounds, ${w.pack}` : `${w.short} missile`, price: w.roundPrice, count: w.pack }],
  ])),
  cannonPlatform: { name: 'Cannon platform', price: 400, count: 1 },
  rocketPlatform: { name: 'Rocket platform', price: 500, count: 1 },
};

/** What things fetch when they are sold, in thousands for each piece of gear (a pack, for rounds that come by the
 *  pack: see packOf): half of what they cost, for what is bought in; more for what the workshop makes or the squads
 *  bring home, which nobody else has. */
export const SALE: Readonly<Record<string, number>> = {
  ...Object.fromEntries(Object.entries(GOODS).map(([id, g]) => [id, Math.max(1, Math.floor(g.price / 2))])),
  beamer: 60, beamCannon: 90, alloyVest: 35, flightSuit: 80, psiLens: 100, sensor: 20, needler: 30, lance: 45, needlerCharge: 4, lanceCharge: 6,
  alloys: 3, cores: 150, skitter: 15, warder: 25, drifter: 20,
};

/** Names for what is on the shelves. */
export const STORE_NAMES: Readonly<Record<string, string>> = {
  ...Object.fromEntries(ALL_KINDS.map((k) => [k, GEAR[k].name])),
  ...Object.fromEntries(Object.entries(AIR_WEAPONS).flatMap(([id, w]) => [[id, w.name], ...(w.roundsItem ? [[w.roundsItem, `${w.short} ${w.pack > 1 ? 'rounds' : 'missiles'}`]] : [])])),
  alloys: 'Their alloy', cores: 'Power sources', skitter: 'Skitters, dead', warder: 'Warders, dead', drifter: 'Drifters, dead',
  liveSkitter: 'Skitters, alive', liveWarder: 'Warders, alive', liveDrifter: 'Drifters, alive', alloyVest: 'Alloy vests', flightSuit: 'Flight suits',
  cannonPlatform: 'Cannon platforms', rocketPlatform: 'Rocket platforms',
};

/** Is all of this on the shelves, and not in anyone's kit? (A needler brought back and handed out is not for the laboratories.) */
const has = (world: World, uses: Readonly<Record<string, number>>): boolean =>
  Object.entries(uses).every(([item, n]) => free(world, item) >= n);

function take(world: World, uses: Readonly<Record<string, number>>, sign: 1 | -1 = 1): void {
  for (const [item, n] of Object.entries(uses)) here(world).stores[item] = (here(world).stores[item] ?? 0) - sign * n;
}

/* ---------- the laboratories ---------- */

/** How many are at the benches: no more than there are, and no more than there are benches for. */
export function atWork(world: World): { scientists: number; engineers: number } {
  const capacity = capacityOf(world);
  return {
    scientists: Math.min(here(world).staff.scientists, capacity.labSeats),
    engineers: Math.min(here(world).staff.engineers, capacity.workSeats),
  };
}

/** Scientists at a bench who have no project. */
export function freeScientists(world: World): number {
  return atWork(world).scientists - here(world).research.reduce((sum, p) => sum + p.scientists, 0);
}

/** Why a project cannot be started, or null if it can. */
export function canResearch(world: World, id: string): string | null {
  const project = projectById(id);
  if (!project) return 'No such project';
  if (world.research.done.includes(id)) return 'Already known';
  if (here(world).research.some((p) => p.id === id)) return 'Already in hand';
  if (world.bases.some((b) => b.research.some((p) => p.id === id))) return 'Already in hand at another base';
  if (!project.after.every((p) => world.research.done.includes(p))) return 'Something else has to be understood first';
  if (!has(world, project.uses)) return 'The laboratory has nothing to work on';
  return null;
}

/** The projects that could be started now. */
export function openProjects(world: World): ProjectDef[] {
  return PROJECTS.filter((p) => canResearch(world, p.id) === null);
}

/** Starts a project, with as many scientists as are asked for and free (by default, all who are). What it needs is taken from the stores. */
export function startProject(world: World, id: string, scientists = freeScientists(world)): string | null {
  const refused = canResearch(world, id);
  if (refused) return refused;
  take(world, projectById(id)!.uses);
  here(world).research.push({ id, scientists: Math.max(0, Math.min(scientists, freeScientists(world))), progress: 0 });
  return null;
}

/** Puts more or fewer scientists on a project in hand, within those free and those already on it. */
export function setScientists(world: World, id: string, n: number): void {
  const project = here(world).research.find((p) => p.id === id);
  if (project) project.scientists = Math.max(0, Math.min(n, project.scientists + freeScientists(world)));
}

/** Stops a project. What it had taken goes back; work done on it is lost. */
export function dropProject(world: World, id: string): void {
  const at = here(world).research.findIndex((p) => p.id === id);
  if (at < 0) return;
  here(world).research.splice(at, 1);
  take(world, projectById(id)!.uses, -1);
}

/** How a project is going, in a word, from how long it will take at the rate it is going. */
export function progressWord(world: World, id: string): string {
  const project = here(world).research.find((p) => p.id === id);
  const def = projectById(id);
  if (!project || !def) return '';
  if (project.scientists === 0) return 'stopped';
  const days = (def.days * 24 - project.progress) / project.scientists / 24;
  return days > 60 ? 'poor' : days > 20 ? 'average' : days > 7 ? 'good' : 'excellent';
}

/** An hour in the laboratories. Returns the projects finished in it. */
export function researchHour(world: World): ProjectDef[] {
  const finished: ProjectDef[] = [];
  // scientists who have gone, or lost their benches, come off the projects, the last ones first
  for (let over = -freeScientists(world); over > 0; ) {
    const project = [...here(world).research].reverse().find((p) => p.scientists > 0);
    if (!project) break;
    const cut = Math.min(over, project.scientists);
    project.scientists -= cut;
    over -= cut;
  }
  for (const project of [...here(world).research]) {
    const def = projectById(project.id);
    if (!def) continue;
    project.progress += project.scientists;
    if (project.progress < def.days * 24) continue;
    here(world).research = here(world).research.filter((p) => p !== project);
    world.research.done.push(def.id);
    finished.push(def);
  }
  return finished;
}

/** What finishing a project opens up: projects that can now be started, things that can be made, rooms that can be built. */
export function unlocks(world: World, id: string): { projects: string[]; items: string[]; gear: string[]; rooms: string[] } {
  return {
    projects: PROJECTS.filter((p) => p.after.includes(id) && p.after.every((a) => world.research.done.includes(a)) && !world.research.done.includes(p.id)).map((p) => p.name),
    ...opensUp(id),
  };
}

/** What a finding opens up besides projects, by name: what the workshop can make (aircraft and their weapons too), the
 *  gear the squad can be given, and the rooms that can be built. */
export function opensUp(id: string): { items: string[]; gear: string[]; rooms: string[] } {
  const items = [
    ...ITEMS.filter((i) => i.after === id).map((i) => i.name),
    ...(Object.keys(CRAFT) as CraftKind[]).filter((k) => CRAFT[k].after === id).map((k) => CRAFT[k].name),
    ...(Object.keys(AIR_WEAPONS) as AirWeaponId[]).filter((k) => AIR_WEAPONS[k].after === id).map((k) => AIR_WEAPONS[k].name),
  ];
  const gear = ALL_KINDS.filter((k: ItemKind) => GEAR[k].after === id).map((k) => GEAR[k].name);
  const rooms = (Object.keys(FACILITIES) as FacilityKind[]).filter((k) => FACILITIES[k].after === id).map((k) => FACILITIES[k].name);
  return { items: [...new Set(items)], gear: gear.filter((g) => !items.includes(g)), rooms };
}

/* ---------- the workshop ---------- */

/** Engineers at a bench who have no job. */
export function freeEngineers(world: World): number {
  return atWork(world).engineers - here(world).jobs.reduce((sum, j) => sum + j.engineers, 0);
}

/** Why an item cannot be made, or null if it can. */
export function canMake(world: World, id: string, quantity = 1): string | null {
  const item = itemById(id);
  if (!item) return 'No such thing';
  if (!world.research.done.includes(item.after)) return 'Not known how to make that yet';
  if (!has(world, item.uses)) return 'Not enough of what it is made from';
  if (world.funds < item.cost) return 'Not enough money';
  if (item.craft) {
    if (craftAt(world).length + craftComing(world) + quantity > capacityOf(world).hangars) return 'No hangar for it: build another';
  } else if (!roomFor(world, id, quantity)) return 'No room on the shelves: build more stores';
  return null;
}

/** Starts a job: so many of an item, with as many engineers as are asked for and free. Each one is paid for,
 *  money and materials, when work on it begins. */
export function startJob(world: World, id: string, quantity = 1, engineers = freeEngineers(world)): string | null {
  const refused = canMake(world, id, quantity);
  if (refused) return refused;
  here(world).jobs.push({ id, engineers: Math.max(0, Math.min(engineers, freeEngineers(world))), quantity: Math.max(1, quantity), made: 0, progress: 0, paid: false });
  return null;
}

export function setEngineers(world: World, at: number, n: number): void {
  const job = here(world).jobs[at];
  if (!job) return;
  job.engineers = Math.max(0, Math.min(n, job.engineers + freeEngineers(world)));
  // taken down to nobody by hand, it stays so; anyone put back on it lets it have the engineers who come free again
  if (job.engineers === 0) job.held = true;
  else delete job.held;
}

/** The engineers free at a bench go to the jobs with nobody on them (those not emptied by hand), shared out among
 *  them in their order: those hired after a job was started, or freed by one that is done, do not stand idle. */
export function staffWaitingJobs(world: World): void {
  const waiting = here(world).jobs.filter((j) => j.engineers === 0 && !j.held);
  let free = freeEngineers(world);
  for (let n = 0; n < waiting.length && free > 0; n++) {
    const share = Math.ceil(free / (waiting.length - n));
    waiting[n]!.engineers = share;
    free -= share;
  }
}

export function setQuantity(world: World, at: number, n: number): string | null {
  const job = here(world).jobs[at];
  if (!job) return null;
  const wanted = Math.max(job.made + 1, n);
  if (wanted > job.quantity && itemById(job.id)?.craft && craftAt(world).length + craftComing(world) + (wanted - job.quantity) > capacityOf(world).hangars) {
    return 'No hangar for another one';
  }
  if (wanted > job.quantity && !itemById(job.id)?.craft && !roomFor(world, job.id, wanted - job.quantity)) return 'No room on the shelves for more';
  job.quantity = wanted;
  return null;
}

/** Stops a job. What was paid for the one being made comes back. */
export function dropJob(world: World, at: number): void {
  const job = here(world).jobs[at];
  if (!job) return;
  const item = itemById(job.id);
  here(world).jobs.splice(at, 1);
  if (job.paid && item) {
    world.funds += item.cost;
    world.ledger.manufacture -= item.cost;
    take(world, item.uses, -1);
  }
}

/** An hour in the workshop. Returns what was finished in it. */
export function workshopHour(world: World): ItemDef[] {
  const made: ItemDef[] = [];
  for (let over = -freeEngineers(world); over > 0; ) {
    const job = [...here(world).jobs].reverse().find((j) => j.engineers > 0);
    if (!job) break;
    const cut = Math.min(over, job.engineers);
    job.engineers -= cut;
    over -= cut;
  }
  staffWaitingJobs(world);
  for (const job of [...here(world).jobs]) {
    const item = itemById(job.id);
    if (!item || job.engineers === 0) continue;
    // the next one is paid for as work on it begins, or it waits until it can be
    const pay = (): boolean => {
      if (world.funds < item.cost || !has(world, item.uses)) return false;
      world.funds -= item.cost;
      world.ledger.manufacture += item.cost;
      take(world, item.uses);
      job.paid = true;
      return true;
    };
    if (!job.paid && !pay()) continue;
    job.progress += job.engineers;
    // the hours left over from one go on to the next, as many as they finish
    while (job.paid && job.progress >= item.hours) {
      job.progress -= item.hours;
      job.paid = false;
      job.made++;
      if (!item.craft) here(world).stores[item.id] = (here(world).stores[item.id] ?? 0) + 1;
      made.push(item);
      if (job.made >= job.quantity) here(world).jobs = here(world).jobs.filter((j) => j !== job);
      else if (pay()) continue;
      job.progress = 0;
    }
  }
  return made;
}

/* ---------- buying and selling ---------- */

/** Buys something in: a thing, or a pack of rounds. It is paid for now and arrives in a day or two. */
export function buy(world: World, id: string): string | null {
  const goods = GOODS[id];
  if (!goods) return 'Nobody sells that';
  if (world.funds < goods.price) return 'Not enough money';
  if (SHELVED.includes(id) && !roomFor(world, id, goods.count)) return 'No room on the shelves';
  world.funds -= goods.price;
  world.ledger.purchases += goods.price;
  here(world).arrivals.push({ from: world.time, time: world.time + (24 + Math.round((world.time / 3_600_000) % 24)) * 3_600_000, what: 'goods', item: id, count: goods.count });
  return null;
}

/** Sells one piece of something on the shelves, or that was brought home: one of it, or a pack of rounds. */
export function sell(world: World, id: string): string | null {
  const value = SALE[id];
  if (value === undefined) return 'Nobody buys that';
  const count = packOf(id);
  if (free(world, id) < count) return (here(world).stores[id] ?? 0) >= count ? 'What there is of it is spoken for' : 'There is not enough of it';
  here(world).stores[id] = (here(world).stores[id] ?? 0) - count;
  world.funds += value;
  world.ledger.sales += value;
  return null;
}

/** What research has taught the squad about each kind of hostile: a multiplier on the damage it does. */
export function edgeFrom(world: World): { skitter?: number; warder?: number; drifter?: number } {
  const edge: { skitter?: number; warder?: number; drifter?: number } = {};
  if (world.research.done.includes('skitter')) edge.skitter = 1.25;
  if (world.research.done.includes('warder')) edge.warder = 1.25;
  if (world.research.done.includes('drifter')) edge.drifter = 1.25;
  return edge;
}

export { DELIVERY, refreshBase };
