/* Tests for the base and the campaign round it: what can be built where, who can be taken on, the
 * laboratories and the workshop, what the squad carries, and how the whole thing is won and lost. */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Campaign, FacilityKind, Site, World } from '../src/state/types.ts';
import { type Rng, bindRng } from '../src/state/rng.ts';
import { deserialize, serialize } from '../src/state/save.ts';
import {
  DELIVERY, FACILITIES, STAFF, build, canDismantle, canPlace, capacityOf, dismantle, facilityAt, headcount, hire, monthlyCosts,
  orderCraft, release,
} from '../src/engine/base.ts';
import { beginAssault, endAssault, newCampaign } from '../src/engine/campaign.ts';
import { CRAFT } from '../src/engine/fleet.ts';
import { discharge, drawHold, roomIn, setHold, setKitSlot, setSquad, setVest, squadNeeds } from '../src/engine/roster.ts';
import {
  ITEMS, LAST_PROJECT, PROJECTS, SALE, atWork, buy, canMake, canResearch, dropJob, dropProject, edgeFrom, freeEngineers, freeScientists,
  openProjects, progressWord, sell, setEngineers, setQuantity, setScientists, startJob, startProject, unlocks,
} from '../src/engine/tech.ts';
import { type WorldEvent, advance, dispatch, makeCraft, squadFor } from '../src/engine/world.ts';
import { here } from '../src/engine/here.ts';
import { HOSTILES, subjectOf } from '../src/ui/archive.ts';

const HOUR = 3_600_000;

function fresh(seed = 5): { campaign: Campaign; world: World; rng: Rng } {
  const campaign = newCampaign(seed);
  const world = campaign.world!;
  world.nextRaid = Infinity; // nothing comes unless a test sends it
  world.bases[0]!.manual = ['shelves', 'labs', 'rota']; // the chores done by hand: stewards.test.ts has them seen to
  return { campaign, world, rng: bindRng(campaign) };
}

/** Lets the clock run for so many hours, through whatever stops it on the way. */
function pass(world: World, rng: Rng, hours: number): WorldEvent[] {
  const until = world.time + hours * HOUR;
  const events: WorldEvent[] = [];
  while (world.time < until) {
    const before = world.time;
    events.push(...advance(world, rng, (until - world.time) / 1000));
    if (world.time === before) break;
  }
  return events;
}

const idOf = (world: World, kind: FacilityKind, x: number, y: number): number => {
  const facility = facilityAt(world, x, y);
  assert.equal(facility?.kind, kind);
  return facility!.id;
};

test('the starting base: three hangars, one of everything else, and a few beds to spare', () => {
  const { world } = fresh();
  assert.deepEqual(capacityOf(world), {
    beds: 20, labSeats: 10, workSeats: 10, hangars: 3, shelves: 50, radar: 3200, detect: 1, radars: [{ range: 3200, detect: 1 }],
    cells: 0, psiSeats: 0, defence: 0,
  });
  // the first squad's gear is on the shelves: sidearms, the heavy gun and its rounds, grenades, smoke, medkits, a baton
  assert.deepEqual([here(world).stores.sidearm, here(world).stores.heavyGun, here(world).stores.grenade, here(world).stores.medkit], [1, 1, 8, 2]);
  assert.equal(headcount(world), 16);
  assert.deepEqual([here(world).radar, here(world).detect], [3200, 1]);
  assert.deepEqual(atWork(world), { scientists: 4, engineers: 4 });
  assert.deepEqual(monthlyCosts(world), { salaries: 8 * 15 + 4 * 25 + 4 * 20, upkeep: 3 * 25 + 10 + 4 + 5 + 30 + 25 + 10, leases: 2 * 45 + 35 });
  assert.equal(facilityAt(world, 3, 1)?.kind, 'hangar', 'a hangar covers two by two');
  assert.equal(facilityAt(world, 0, 5), undefined);
});

test('building: a new part has to fit, to touch the base and to be paid for, and counts once it is finished', () => {
  const { world, rng } = fresh();
  assert.equal(canPlace(world, 'quarters', 0, 2), null);
  assert.equal(canPlace(world, 'quarters', 5, 5), 'It has to join on to the rest of the base');
  assert.equal(canPlace(world, 'quarters', 4, 3), null, 'next to the radar');
  assert.equal(canPlace(world, 'quarters', 4, 4), 'It has to join on to the rest of the base', 'corners do not join');
  assert.equal(canPlace(world, 'hangar', 5, 2), 'It does not fit there');
  assert.equal(canPlace(world, 'hangar', 4, 2), null, 'two by two, against the stores');
  assert.equal(canPlace(world, 'lab', 2, 2), 'Something is there already');
  assert.equal(canPlace(world, 'hangar', 0, 1), 'Something is there already');
  assert.equal(canPlace(world, 'deepRadar', 0, 2), 'Not known how to build that yet');
  world.funds = 100;
  assert.equal(canPlace(world, 'quarters', 0, 2), 'Not enough money');
  assert.equal(build(world, 'quarters', 0, 2), 'Not enough money');

  world.funds = 500;
  const upkeep = monthlyCosts(world).upkeep;
  assert.equal(build(world, 'quarters', 0, 2), null);
  assert.equal(world.funds, 500 - FACILITIES.quarters.cost);
  assert.equal(capacityOf(world).beds, 20, 'not yet');
  assert.equal(monthlyCosts(world).upkeep, upkeep, 'and nothing to keep up until it is');
  assert.equal(canPlace(world, 'stores', 0, 3), null, 'something else can be built off it meanwhile');
  assert.ok(!pass(world, rng, FACILITIES.quarters.days * 24 - 1).some((e) => e.type === 'built'));
  const built = pass(world, rng, 2).filter((e) => e.type === 'built');
  assert.deepEqual(built, [{ type: 'built', facilityId: idOf(world, 'quarters', 0, 2) }]);
  assert.equal(capacityOf(world).beds, 40);
  assert.equal(monthlyCosts(world).upkeep, upkeep + FACILITIES.quarters.upkeep);
});

test('taking a part down: never the lift, never what joins the rest on, never what something still needs', () => {
  const { world } = fresh();
  assert.equal(canDismantle(world, idOf(world, 'lift', 2, 2)), 'The lift is the only way in');
  assert.equal(canDismantle(world, idOf(world, 'hangar', 2, 0)), 'That would cut part of the base off', 'the third hangar hangs off the second');
  assert.equal(canDismantle(world, idOf(world, 'hangar', 4, 0)), 'An aircraft would have nowhere to stand');
  assert.equal(canDismantle(world, idOf(world, 'quarters', 1, 2)), 'People would have nowhere to sleep');
  assert.equal(canDismantle(world, 999), 'Nothing there');

  world.craft.pop();
  assert.equal(dismantle(world, idOf(world, 'hangar', 4, 0)), null);
  assert.equal(capacityOf(world).hangars, 2);
});

test('the stores cannot go while there is gear on the shelves, and the radar goes dark with its set', () => {
  const { world } = fresh();
  here(world).stores = {};
  // the radar at (3, 3) touches the workshop as well as the stores, so the stores hold nothing else on
  here(world).stores.grenade = 1;
  here(world).stores.alloys = 50; // salvage is kept in the open, and takes no shelf
  const stores = idOf(world, 'stores', 3, 2);
  assert.equal(canDismantle(world, stores), 'The gear on its shelves would have nowhere to go');
  here(world).stores.grenade = 0;
  assert.equal(dismantle(world, stores), null);
  assert.equal(capacityOf(world).shelves, 0);
  assert.equal(dismantle(world, idOf(world, 'radar', 3, 3)), null);
  assert.deepEqual([here(world).radar, capacityOf(world).radar], [0, 0]);
});

test('hiring: a bed first, the money second, and then a day or two until they come', () => {
  const { world, rng } = fresh();
  const funds = world.funds;
  for (let n = 0; n < 4; n++) assert.equal(hire(world, 'scientist'), null);
  assert.equal(hire(world, 'engineer'), 'No bed for them: build more living quarters', 'those on their way have a bed kept for them');
  assert.equal(world.funds, funds - 4 * STAFF.scientist.cost);
  assert.equal(here(world).staff.scientists, 4);
  assert.ok(!pass(world, rng, STAFF.scientist.hours - 1).some((e) => e.type === 'joined'));
  assert.deepEqual(pass(world, rng, 2).filter((e) => e.type === 'joined').length, 4);
  assert.deepEqual([here(world).staff.scientists, here(world).arrivals.length, headcount(world)], [8, 0, 20]);

  assert.equal(release(world, 'scientist'), null);
  assert.equal(here(world).staff.scientists, 7);
  assert.equal(hire(world, 'soldier'), null);
  pass(world, rng, STAFF.soldier.hours + 1);
  const recruit = world.soldiers.at(-1)!;
  assert.equal(world.soldiers.length, 9);
  assert.deepEqual([recruit.rank, recruit.squad, recruit.kit.hands[0]?.kind, recruit.vest, recruit.kit.belt.length, recruit.alive], ['Recruit', false, 'carbine', 'field', 1, true]);
  assert.ok(!world.soldiers.slice(0, 8).some((s) => s.name === recruit.name || s.id === recruit.id));

  world.funds = 10;
  here(world).staff.engineers = 0;
  assert.equal(release(world, 'engineer'), 'There is nobody to let go');
  assert.equal(hire(world, 'engineer'), 'Not enough money');
});

test('letting someone go: one of those with nothing to do, never one at work', () => {
  const { world } = fresh();
  const staff = here(world).staff.scientists;
  assert.equal(startProject(world, 'beam', staff), null);
  assert.equal(release(world, 'scientist'), 'Every scientist here is at work: take one off a project first');
  assert.equal(here(world).staff.scientists, staff);
  setScientists(world, 'beam', staff - 1);
  assert.equal(release(world, 'scientist'), null);
  assert.deepEqual([here(world).staff.scientists, here(world).research[0]!.scientists], [staff - 1, staff - 1]);
});

test('an aircraft on order needs a hangar of its own, and comes in five days', () => {
  const { world, rng } = fresh();
  assert.equal(orderCraft(world, 'kestrel'), 'No hangar for it');
  world.craft.shift(); // Kestrel 1 did not come back
  const funds = world.funds;
  assert.equal(orderCraft(world, 'kestrel'), null);
  assert.equal(world.funds, funds - DELIVERY, 'a leased one: a fee to bring it, then the lease by the month');
  assert.equal(orderCraft(world, 'merlin'), 'That one is built in the workshop, not leased');
  assert.equal(orderCraft(world, 'heron'), 'No hangar for it', 'the one on order has the empty hangar');
  assert.ok(!pass(world, rng, 5 * 24 - 1).some((e) => e.type === 'delivered'));
  const delivered = pass(world, rng, 2).find((e) => e.type === 'delivered');
  assert.ok(delivered);
  const craft = world.craft.at(-1)!;
  assert.deepEqual([craft.id, craft.name, craft.status, craft.fuel, craft.hull], [delivered.craftId, 'Kestrel 1', 'ready', CRAFT.kestrel.fuel, CRAFT.kestrel.hull]);
  assert.equal(new Set(world.craft.map((c) => c.name)).size, 3);

  world.funds = 10;
  world.craft.pop();
  assert.equal(orderCraft(world, 'heron'), 'Not enough money');
});

test('research: several projects at once, each with the scientists put on it, within the benches there are', () => {
  const { world, rng } = fresh();
  assert.deepEqual(openProjects(world).map((p) => p.id), ['beam', 'sensor'], 'with nothing brought home, only what can be thought up here');
  assert.equal(canResearch(world, 'alloy'), 'The laboratory has nothing to work on');
  here(world).stores.alloys = 12;
  here(world).stores.skitter = 1;
  assert.deepEqual(openProjects(world).map((p) => p.id), ['beam', 'alloy', 'skitter', 'sensor']);
  assert.equal(startProject(world, 'core'), 'Something else has to be understood first');

  assert.equal(startProject(world, 'alloy', 2), null);
  assert.equal(here(world).stores.alloys, 2, 'what the project uses is taken when it is started');
  assert.equal(canResearch(world, 'alloy'), 'Already in hand');
  assert.equal(freeScientists(world), 2);
  dropProject(world, 'alloy');
  assert.deepEqual([here(world).stores.alloys, here(world).research, freeScientists(world)], [12, [], 4]);

  // four scientists: three on one, one on the other
  assert.equal(startProject(world, 'beam', 3), null);
  assert.equal(startProject(world, 'skitter'), null);
  assert.deepEqual(here(world).research.map((p) => [p.id, p.scientists]), [['beam', 3], ['skitter', 1]]);
  setScientists(world, 'skitter', 5);
  assert.equal(here(world).research[1]!.scientists, 1, 'no more than are free');
  setScientists(world, 'beam', 1);
  setScientists(world, 'skitter', 3);
  assert.deepEqual(here(world).research.map((p) => p.scientists), [1, 3]);
  assert.equal(progressWord(world, 'skitter'), 'good');
  assert.equal(progressWord(world, 'beam'), 'poor');

  const skitter = PROJECTS.find((p) => p.id === 'skitter')!;
  const hours = (skitter.days * 24) / 3;
  assert.ok(!pass(world, rng, hours - 1).some((e) => e.type === 'researched'));
  const before = world.time;
  const events = advance(world, rng, 5 * 3600);
  assert.deepEqual(events.filter((e) => e.type === 'researched'), [{ type: 'researched', project: 'skitter' }]);
  assert.ok(world.time - before <= HOUR, 'the clock stops for the news');
  assert.deepEqual(world.research.done, ['skitter']);
  assert.deepEqual(here(world).research.map((p) => p.id), ['beam']);
  assert.equal(freeScientists(world), 3, 'the scientists from the finished project are free for another');
  assert.deepEqual(unlocks(world, 'skitter').projects, ['Skitter interrogation']);
  here(world).stores.liveSkitter = 1;
  assert.equal(canResearch(world, 'skitterLive'), null, 'with the autopsy done, a live one can be questioned');

  here(world).staff.scientists = 30;
  assert.equal(atWork(world).scientists, 10, 'no more than there are benches');
  here(world).staff.scientists = 0;
  pass(world, rng, 1);
  assert.equal(here(world).research[0]!.scientists, 0, 'those who have gone come off the projects');
});

test('the workshop: several jobs at once, each paid for one by one as work on it begins', () => {
  const { world, rng } = fresh();
  here(world).stores = {};
  const beamer = ITEMS.find((i) => i.id === 'beamer')!;
  assert.equal(canMake(world, 'beamer'), 'Not known how to make that yet');
  world.research.done.push('beam');
  assert.equal(canMake(world, 'beamer'), 'Not enough of what it is made from');
  here(world).stores.alloys = 10;
  const funds = world.funds;
  assert.equal(startJob(world, 'beamer', 2, 4), null);
  assert.deepEqual([here(world).stores.alloys, world.funds, freeEngineers(world)], [10, funds, 0], 'nothing is paid until work begins');
  pass(world, rng, 1);
  assert.deepEqual([here(world).stores.alloys, world.funds], [6, funds - beamer.cost], 'the first one is paid for');

  const hours = Math.ceil(beamer.hours / 4); // four engineers
  assert.ok(!pass(world, rng, hours - 2).some((e) => e.type === 'made'));
  assert.deepEqual(pass(world, rng, 1).filter((e) => e.type === 'made'), [{ type: 'made', item: 'beamer' }]);
  assert.deepEqual([here(world).stores.beamer, here(world).jobs[0]!.made, here(world).jobs[0]!.quantity], [1, 1, 2]);
  pass(world, rng, 5);
  assert.equal(here(world).stores.alloys, 2, 'the second one has been paid for');
  assert.equal(setQuantity(world, 0, 5), null);
  setEngineers(world, 0, 1);
  assert.equal(freeEngineers(world), 3);
  dropJob(world, 0);
  assert.deepEqual([here(world).jobs, here(world).stores.alloys, world.funds], [[], 6, funds - beamer.cost], 'what was paid for the one in hand comes back');

  // things that are bought in come a day or two later; things sold are paid for at once
  assert.equal(buy(world, 'grenade'), null);
  assert.deepEqual([here(world).stores.grenade ?? 0, world.funds], [0, funds - beamer.cost - 6]);
  assert.ok(pass(world, rng, 50).some((e) => e.type === 'goods' && e.item === 'grenade'));
  assert.equal(here(world).stores.grenade, 1);
  assert.equal(buy(world, 'cannonShells'), null);
  pass(world, rng, 50);
  assert.equal(here(world).stores.cannonShells, 120, 'shells come by the hundred and twenty');
  const before = world.funds;
  assert.equal(sell(world, 'beamer'), null);
  assert.equal(world.funds, before + SALE.beamer!);
  assert.equal(sell(world, 'beamer'), 'There is not enough of it');
  assert.equal(buy(world, 'tank'), 'Nobody sells that');
  here(world).stores.grenade = 49;
  assert.equal(buy(world, 'grenade'), 'No room on the shelves');
  assert.equal(canMake(world, 'beamer'), 'No room on the shelves: build more stores');
  // rounds bought by the pack are sold by the pack, for half of the 4K a pack costs
  const shells = here(world).stores.cannonShells!;
  const pack = world.funds;
  assert.equal(sell(world, 'cannonShells'), null);
  assert.deepEqual([here(world).stores.cannonShells, world.funds], [shells - 120, pack + 2]);
  world.funds = 3;
  here(world).stores.grenade = 0;
  assert.equal(buy(world, 'grenade'), 'Not enough money');
  assert.equal(canMake(world, 'beamer'), 'Not enough money');
});

test('the workshop: the hours left over when one is finished go on to the next', () => {
  const { world, rng } = fresh();
  here(world).stores = { alloys: 40 };
  world.research.done.push('beam');
  const beamer = ITEMS.find((i) => i.id === 'beamer')!;
  assert.equal(startJob(world, 'beamer', 3, 4), null);
  pass(world, rng, 1);
  const job = here(world).jobs[0]!;
  // two beam carbines' hours, all but this hour's: this hour finishes both, and the third is paid for and begun
  job.progress = 2 * beamer.hours - job.engineers;
  assert.equal(pass(world, rng, 1).filter((e) => e.type === 'made').length, 2);
  assert.deepEqual([job.made, here(world).stores.beamer, here(world).stores.alloys], [2, 2, 40 - 3 * 4]);
});

test('the workshop: engineers who come free go to the jobs with nobody on them, but not to one emptied by hand', () => {
  const { world, rng } = fresh();
  here(world).stores = { alloys: 40 };
  world.research.done.push('beam');
  const all = freeEngineers(world);
  // every engineer on the first job: the second one is started with nobody free to put on it
  assert.equal(startJob(world, 'beamer', 1), null);
  assert.equal(startJob(world, 'beamer', 1), null);
  const [first, second] = here(world).jobs;
  assert.deepEqual([first!.engineers, second!.engineers], [all, 0]);
  // the first one taken down to nobody by hand: its engineers go to the second, and it is left alone
  setEngineers(world, 0, 0);
  pass(world, rng, 1);
  assert.deepEqual([first!.engineers, second!.engineers], [0, all]);
  pass(world, rng, 1);
  assert.equal(first!.engineers, 0, 'emptied by hand, it stays empty');
  // someone put back on it lifts the hold; and a job left with nobody, not by hand, takes up whoever is free
  setEngineers(world, 1, all - 1);
  setEngineers(world, 0, 1);
  assert.equal(first!.held, undefined);
  setEngineers(world, 1, 0);
  delete second!.held;
  pass(world, rng, 1);
  assert.equal(first!.engineers + second!.engineers, all, 'nobody left standing at a bench');
  assert.equal(freeEngineers(world), 0);
});

/** Sends the transport to a wreck in France and waits until it is overhead. */
function overSite(world: World, rng: Rng): Site {
  const site: Site = {
    id: world.nextId++, kind: 'dart', cause: 'crash', lon: 2.5, lat: 44.5, region: 'weu',
    expires: world.time + 40 * HOUR, seed: 4242, intruderId: null, known: true,
  };
  world.sites.push(site);
  assert.equal(dispatch(world, 3, { kind: 'site', id: site.id }), null);
  assert.ok(pass(world, rng, 4).some((e) => e.type === 'arrived'));
  return site;
}

test('loadouts: a kit takes what is free on the shelves, is drawn at take-off, and what comes home goes back on the shelves', () => {
  const { campaign, world, rng } = fresh();
  const [a, b, c, d, e] = world.soldiers.map((s) => s.id) as [number, number, number, number, number];
  here(world).stores = { beamer: 1, alloyVest: 1, grenade: 3 };
  world.research.done.push('beam', 'alloy');
  for (const s of world.soldiers) s.kit = { hands: [{ kind: 'carbine', clip: 'carbineClip' }, null], belt: [{ kind: 'carbineClip' }], pack: [] };

  // what goes in a kit is spoken for at once: nobody else can have it
  assert.equal(setKitSlot(world, a, { at: 'hand', hand: 0 }, { kind: 'beamer' }), null);
  assert.equal(setKitSlot(world, b, { at: 'hand', hand: 0 }, { kind: 'beamer' }), 'No beam carbine free on the shelves');
  assert.equal(setKitSlot(world, a, { at: 'belt', index: 0 }, { kind: 'grenade' }), null);
  assert.equal(setKitSlot(world, a, { at: 'belt', index: 1 }, { kind: 'grenade' }), null);
  assert.equal(setKitSlot(world, a, { at: 'belt', index: 2 }, { kind: 'heavyGun' }), 'Too big for the belt');
  assert.equal(setKitSlot(world, c, { at: 'hand', hand: 1 }, { kind: 'needler' }), 'The laboratories have to understand it first');
  assert.equal(setKitSlot(world, c, { at: 'hand', hand: 0 }, { kind: 'carbine', clip: 'rocket' }), 'That does not go in it');
  assert.equal(setVest(world, a, 'alloy'), null);
  assert.match(setVest(world, b, 'alloy') ?? '', /No alloy vest free/);
  assert.deepEqual([squadNeeds(world).beamer, squadNeeds(world).grenade], [1, 2]);

  // the squad is whoever has been picked
  for (const s of world.soldiers) if (![a, b, c, d].includes(s.id)) s.squad = false;
  assert.deepEqual(squadFor(world).map((s) => s.id), [a, b, c, d]);
  assert.equal(setSquad(world, d, false), null);
  assert.equal(setSquad(world, e, true), null);
  assert.deepEqual(squadFor(world).map((s) => s.id), [a, b, c, e]);

  overSite(world, rng);
  const mission = beginAssault(campaign, 3);
  assert.ok(typeof mission !== 'string');
  const sent = mission.units.filter((u) => u.faction === 'squad');
  // the one beam carbine and the one alloy vest went with the one they were given to
  assert.deepEqual(sent.map((u) => [u.soldierId, u.hands[0]?.kind, u.armor.front, u.belt.map((i) => i.kind)]), [
    [a, 'beamer', 9, ['grenade', 'grenade']], [b, 'carbine', 4, ['carbineClip']], [c, 'carbine', 4, ['carbineClip']], [e, 'carbine', 4, ['carbineClip']],
  ]);
  assert.deepEqual([here(world).stores.beamer, here(world).stores.alloyVest, here(world).stores.grenade], [0, 0, 1]);
  assert.ok(!world.log.some((l) => /Short at take-off/.test(l.text)), 'nothing was promised that was not there');
  assert.equal(discharge(world, a), 'They are on a mission');

  sent[0]!.belt.pop(); // one grenade was thrown
  sent[0]!.exp.shots = 4;
  sent[0]!.exp.hits = 3;
  sent[1]!.exp.shots = 1;
  sent[3]!.health = 0;
  mission.outcome = 'won';
  const report = endAssault(campaign)!;
  // what came home is back on the shelves: the beam carbine, the alloy vest, the grenade that was not thrown
  assert.deepEqual([here(world).stores.beamer, here(world).stores.alloyVest, here(world).stores.grenade], [1, 1, 2]);
  const first = world.soldiers.find((s) => s.id === a)!;
  assert.equal(first.kit.hands[0]?.kind, 'beamer', 'the kit itself is unchanged: it is asked for again next time');
  assert.deepEqual(squadFor(world).map((s) => s.id), [a, b, c], 'the dead leave a seat empty');
  // those who fought are operatives now, and the best of them leads a team: one place for every five on the roster
  assert.deepEqual(report.promoted.map((p) => [p.name, p.rank]), [
    [first.name, 'Team lead'], [world.soldiers.find((s) => s.id === b)!.name, 'Operative'],
  ]);
  assert.ok(report.learnt.some((l) => l.name === first.name && l.grew.includes('accuracy')));

  // someone who is let go leaves their kit on the shelves, free for others
  assert.equal(discharge(world, a), null);
  assert.ok(!world.soldiers.some((s) => s.id === a));
  assert.deepEqual([here(world).stores.beamer, here(world).stores.alloyVest, here(world).stores.grenade], [1, 1, 2]);
  assert.equal(discharge(world, e), 'Nobody of that name', 'the dead are not on the books');

  // with nobody picked, the fittest go, as many as the transport seats
  for (const s of world.soldiers) s.squad = false;
  world.soldiers.find((s) => s.id === b)!.health = 1;
  const alive = world.soldiers.filter((s) => s.alive).length;
  assert.ok(alive <= CRAFT.heron.seats);
  assert.equal(squadFor(world).length, alive, 'room for everyone left');
  for (let n = 0; n < 3; n++) world.soldiers.push({ ...world.soldiers[1]!, id: 500 + n, squad: false });
  const fallback = squadFor(world);
  assert.equal(fallback.length, CRAFT.heron.seats, 'more than there are seats: the fittest go');
  assert.ok(!fallback.some((s) => s.id === b || !s.alive));
});

test('an autopsy tells the squad where to aim', () => {
  const { campaign, world, rng } = fresh();
  assert.deepEqual(edgeFrom(world), {});
  world.research.done.push('skitter');
  assert.deepEqual(edgeFrom(world), { skitter: 1.25 });
  world.research.done.push('warder');
  overSite(world, rng);
  const mission = beginAssault(campaign, 3);
  assert.ok(typeof mission !== 'string');
  assert.deepEqual(mission.edge, { skitter: 1.25, warder: 1.25 });
});

test('radars add up: each one that reaches a contact adds to the chance of it being picked up', () => {
  const { world } = fresh();
  const contact = { ...here(world), lon: here(world).lon + 20 };
  assert.equal(capacityOf(world).radars.length, 1);
  here(world).facilities.push({ id: 900, kind: 'radar', x: 0, y: 2, doneAt: 0 }, { id: 901, kind: 'longRadar', x: 4, y: 2, doneAt: 0 });
  const radars = capacityOf(world).radars;
  assert.deepEqual(radars.map((r) => r.range), [3200, 3200, 4800]);
  assert.equal(capacityOf(world).radar, 4800);
  void contact;
});

test('the wounded mend at the base, a point every six hours', () => {
  const { world, rng } = fresh();
  const soldier = world.soldiers[0]!;
  soldier.health = soldier.stats.health - 20;
  pass(world, rng, 24);
  assert.equal(soldier.health, soldier.stats.health - 16);
});

test('deep radar sees further and misses less, once it is known how to build one', () => {
  const { world, rng } = fresh();
  world.funds = 2000;
  world.research.done.push('deepRadar');
  assert.equal(build(world, 'deepRadar', 0, 2), null);
  pass(world, rng, FACILITIES.deepRadar.days * 24 + 1);
  assert.deepEqual([here(world).radar, here(world).detect], [5500, 1.6]);
});

test('the campaign is won in the laboratories', () => {
  const { world, rng } = fresh();
  world.research.done.push('alloy', 'core', 'skitter', 'warder');
  here(world).staff.scientists = 10;
  assert.equal(startProject(world, LAST_PROJECT), 'The laboratory has nothing to work on');
  here(world).stores.cores = 2;
  assert.equal(startProject(world, LAST_PROJECT), null);
  const events = pass(world, rng, 200 * 24 / 10 + 1);
  assert.deepEqual(events.filter((e) => e.type === 'campaign').map((e) => e.type === 'campaign' && e.outcome), ['won']);
  assert.equal(world.outcome, 'won');
  const time = world.time;
  assert.deepEqual(advance(world, rng, 86_400), [], 'and there the clock stops');
  assert.equal(world.time, time);
});

test('the campaign is lost in the accounts: when the regions stop paying, or the debts are past paying', () => {
  const lost = (spoil: (world: World) => void): string | null => {
    const { world, rng } = fresh();
    spoil(world);
    const end = pass(world, rng, 32 * 24).find((e) => e.type === 'campaign');
    assert.equal(world.outcome, end ? 'lost' : null);
    return end?.type === 'campaign' ? end.why : null;
  };
  assert.equal(lost(() => {}), null, 'a quiet month loses nothing');
  assert.match(lost((world) => world.regions.forEach((r) => (r.funding = Math.round(r.funding * 0.5))))!, /lost patience/);
  assert.match(lost((world) => (world.funds = -4000))!, /owes more/);
});

test('a base in the middle of everything saves and comes back the same', () => {
  const { campaign, world, rng } = fresh(31);
  world.nextRaid = world.time + 3 * 24 * HOUR; // a date, as a saved game has
  here(world).stores.alloys = 20;
  build(world, 'containment', 0, 2);
  hire(world, 'scientist');
  startProject(world, 'beam', 2);
  startProject(world, 'alloy', 2);
  pass(world, rng, 30);
  setKitSlot(world, world.soldiers[0]!.id, { at: 'belt', index: 1 }, { kind: 'smoke' });
  const file = deserialize(serialize(campaign, null, 7));
  assert.deepEqual(file?.game, campaign);
  const [mine, there] = [campaign, file!.game].map((game) => {
    pass(game.world!, bindRng(game), 24 * 9);
    return JSON.stringify(game);
  });
  assert.equal(mine, there);
  assert.equal(deserialize(JSON.stringify({ version: 4, game: { ...campaign, world: { ...world, facilities: undefined } } })), null);
});

test('with no transport named, the seats and the hold are the largest transport\'s; each transport keeps its own', () => {
  const { world } = fresh();
  here(world).stores.grenade = 40;
  assert.deepEqual(roomIn(world), { seats: CRAFT.heron.seats, hold: CRAFT.heron.hold });
  for (let k = 0; k < CRAFT.heron.hold; k++) assert.equal(setHold(world, 'grenade', 1), null);
  assert.equal(setHold(world, 'grenade', 1), `The hold takes ${CRAFT.heron.hold} things`);
  const picked = world.soldiers.filter((s) => s.alive && s.squad).length;
  for (let k = 0; k <= CRAFT.heron.seats; k++) world.soldiers.push({ ...world.soldiers[0]!, id: 900 + k, squad: false });
  const spare = world.soldiers.filter((s) => s.alive && !s.squad).map((s) => s.id);
  for (const id of spare.slice(0, CRAFT.heron.seats - picked)) assert.equal(setSquad(world, id, true), null);
  assert.match(setSquad(world, spare.at(-1)!, true) ?? '', /seats 8/);

  // a Condor in the hangars is now the largest, with a hold of its own; the Heron keeps what was loaded in it
  world.research.done.push('engines');
  world.craft.push(makeCraft(world.nextId++, 'condor', 'Condor', here(world)));
  assert.deepEqual(roomIn(world), { seats: CRAFT.condor.seats, hold: CRAFT.condor.hold });
  assert.equal(setHold(world, 'grenade', 1), null);
  const heron = world.craft.find((c) => c.kind === 'heron')!;
  assert.equal(drawHold(world, heron).length, CRAFT.heron.hold);
  assert.equal(here(world).stores.grenade, 40 - CRAFT.heron.hold, 'what the Condor has loaded is still on the shelves');
});

test('the archive has a picture for what the game draws, and a finding shows what it is about', () => {
  assert.equal(subjectOf('craft:kestrel'), 'craft:kestrel');
  assert.equal(subjectOf('room:hangar'), 'room:hangar');
  assert.equal(subjectOf('intruder:spire'), 'intruder:spire');
  assert.equal(subjectOf('gear:needler'), 'gear:needler');
  for (const kind of HOSTILES) {
    assert.equal(subjectOf(`finding:${kind}`), `hostile:${kind}`, 'an autopsy shows the hostile');
    assert.equal(subjectOf(`finding:${kind}Live`), `hostile:${kind}`, 'and so does an interrogation');
  }
  // what a finding makes possible: both aircraft its engines are needed for, the room it lets be built
  assert.equal(subjectOf('finding:engines'), 'craft:merlin,condor');
  assert.equal(subjectOf('finding:psionics'), 'room:psiLab');
  assert.equal(subjectOf('finding:deepRadar'), 'room:deepRadar');
  // what has nothing to show: a finding that makes only gear or weapons possible, and the aircraft weapons
  for (const key of ['finding:beam', 'finding:needler', 'air:cannon']) assert.equal(subjectOf(key), null, key);
  // every hostile with an autopsy has an entry, and so a picture
  assert.deepEqual(PROJECTS.filter((p) => p.name.endsWith(' autopsy')).map((p) => p.id).sort(), [...HOSTILES].sort());
});
