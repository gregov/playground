/* Tests for the transports' own squads and loads: each transport flies the squad picked for it, with what is loaded in
 * its own hold; one not named is the largest at the base; what each has loaded is spoken for on the shelves; and a load
 * kept by the base (or from an older save) goes into the largest transport. And for the investigators: hired as such,
 * paid as such, and drawn in a suit on the ground. */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Campaign, World } from '../src/state/types.ts';
import { type Rng, bindRng } from '../src/state/rng.ts';
import { STAFF, costBreakdown, free, hire, transfer } from '../src/engine/base.ts';
import { newCampaign } from '../src/engine/campaign.ts';
import { CRAFT } from '../src/engine/fleet.ts';
import { recruit } from '../src/engine/mission.ts';
import { drawHold, holdTotal, roomIn, setHold, setPlatforms, setSquad, squadNeeds } from '../src/engine/roster.ts';
import { isAboard, loadOf, mainTransport, transportOf, transportsAt } from '../src/engine/transports.ts';
import { type WorldEvent, advance, makeCraft, squadFor } from '../src/engine/world.ts';
import { here, soldiersAt } from '../src/engine/here.ts';
import { makeRng } from '../src/state/rng.ts';

const HOUR = 3_600_000;

function fresh(seed = 5): { campaign: Campaign; world: World; rng: Rng } {
  const campaign = newCampaign(seed);
  const world = campaign.world!;
  world.nextRaid = Infinity;
  return { campaign, world, rng: bindRng(campaign) };
}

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

/** A base with a Heron and a Condor, and people enough for both. */
function twoTransports(): { world: World; heron: World['craft'][number]; condor: World['craft'][number] } {
  const { world } = fresh();
  world.research.done.push('engines');
  const condor = makeCraft(world.nextId++, 'condor', 'Condor 1', here(world));
  world.craft.push(condor);
  const taken = new Set(world.soldiers.map((s) => s.name.split(' ').pop()!));
  const names = makeRng(11);
  for (let k = 0; k < 12; k++) world.soldiers.push(recruit(names, world.nextId++, taken, here(world).id));
  return { world, heron: world.craft.find((c) => c.kind === 'heron')!, condor };
}

test('the largest transport is the one a squad and a hold are made up for when none is named', () => {
  const { world, heron, condor } = twoTransports();
  assert.deepEqual(transportsAt(world).map((c) => c.kind), ['condor', 'heron']);
  assert.equal(mainTransport(world), condor);
  // the first squad was picked before there was a Condor, and named no transport: it flies in the largest
  const first = soldiersAt(world).filter((s) => s.squad);
  assert.ok(first.length > 0 && first.every((s) => transportOf(world, s) === condor));
  assert.deepEqual(roomIn(world, heron), { seats: CRAFT.heron.seats, hold: CRAFT.heron.hold });
});

test('each transport flies the squad picked for it, up to its seats; someone put in another moves', () => {
  const { world, heron, condor } = twoTransports();
  for (const s of soldiersAt(world)) setSquad(world, s.id, false);
  const ids = soldiersAt(world).map((s) => s.id);
  for (const id of ids.slice(0, 3)) assert.equal(setSquad(world, id, true, heron), null);
  for (const id of ids.slice(3, 5)) assert.equal(setSquad(world, id, true, condor), null);
  assert.deepEqual(squadFor(world, heron).map((s) => s.id), ids.slice(0, 3));
  assert.deepEqual(squadFor(world, condor).map((s) => s.id), ids.slice(3, 5));
  // moved from the Heron to the Condor
  assert.equal(setSquad(world, ids[0]!, true, condor), null);
  assert.deepEqual(squadFor(world, heron).map((s) => s.id), ids.slice(1, 3));
  assert.ok(isAboard(world, world.soldiers.find((s) => s.id === ids[0])!, condor));
  // the Heron's eight seats
  for (const id of ids.slice(5, 11)) assert.equal(setSquad(world, id, true, heron), null);
  assert.match(setSquad(world, ids[11]!, true, heron) ?? '', /The Heron seats 8/);
  // with nobody picked for it, the fittest of those not picked for another go
  for (const id of ids) if (isAboard(world, world.soldiers.find((s) => s.id === id)!, heron)) setSquad(world, id, false);
  const fallback = squadFor(world, heron);
  assert.ok(fallback.length > 0 && fallback.every((s) => !s.squad));
});

test('each transport has its own hold and platforms; all of them are spoken for on the shelves, and drawn by the one that flies', () => {
  const { world, heron, condor } = twoTransports();
  here(world).stores.grenade = 30;
  here(world).stores.cannonPlatform = 1;
  // (the kits have some of the grenades already)
  const freeBefore = free(world, 'grenade');
  assert.equal(setHold(world, 'grenade', 1, heron), null);
  assert.equal(setHold(world, 'grenade', 1, condor), null);
  assert.equal(setHold(world, 'grenade', 1, condor), null);
  assert.equal(setPlatforms(world, 'cannon', 1, heron), null);
  assert.equal(holdTotal(world, heron), 2);
  assert.equal(holdTotal(world, condor), 2);
  assert.equal(roomIn(world, heron).seats, CRAFT.heron.seats - 4, 'the platform takes four of the Heron\'s seats');
  assert.equal(roomIn(world, condor).seats, CRAFT.condor.seats);
  assert.equal(free(world, 'grenade'), freeBefore - 3);
  assert.equal(free(world, 'cannonPlatform'), 0);
  assert.equal(setPlatforms(world, 'cannon', 1, condor), 'No more of them on the shelves: buy one');
  assert.equal(squadNeeds(world, [], condor).grenade, 2);
  assert.deepEqual(drawHold(world, heron), ['grenade']);
  assert.equal(here(world).stores.grenade, 29);
});

test('a load kept by the base goes into the largest transport the first time it is asked for', () => {
  const { world, condor } = twoTransports();
  here(world).hold = { grenade: 2 };
  here(world).platforms = ['rockets'];
  assert.deepEqual(loadOf(world, condor), { hold: { grenade: 2 }, platforms: ['rockets'] });
  assert.deepEqual([here(world).hold, here(world).platforms], [{}, []]);
});

test('a transport sent to another base leaves its squad behind, and its load on the shelves', () => {
  const { world, heron } = twoTransports();
  here(world).stores.grenade = 30;
  const freeBefore = free(world, 'grenade');
  const [a] = soldiersAt(world);
  setSquad(world, a!.id, true, heron);
  assert.equal(setHold(world, 'grenade', 1, heron), null);
  assert.equal(free(world, 'grenade'), freeBefore - 1);
  world.bases.push({ ...structuredClone(here(world)), id: 99, name: 'Second', lon: here(world).lon + 30, facilities: here(world).facilities.map((f) => ({ ...f })), arrivals: [] });
  world.funds = 10_000;
  assert.equal(transfer(world, { kind: 'craft', id: heron.id }, 99), null);
  assert.equal(a!.squad, false);
  assert.equal(heron.load, undefined);
  assert.equal(free(world, 'grenade'), freeBefore);
});

test('an investigator is hired as one, arrives as one, quicker and frailer than an operative, and is paid as one', () => {
  const { world, rng } = fresh();
  const before = world.soldiers.length;
  const funds = world.funds;
  assert.equal(hire(world, 'investigator'), null);
  assert.equal(world.funds, funds - STAFF.investigator.cost);
  assert.equal(here(world).arrivals.at(-1)?.investigator, true);
  pass(world, rng, STAFF.investigator.hours + 1);
  const joined = world.soldiers.slice(before);
  assert.equal(joined.length, 1);
  assert.equal(joined[0]!.investigator, true);
  const staff = costBreakdown(world).staff;
  assert.equal(staff.find((s) => s.label === 'Investigators')?.count, 1);
  assert.equal(staff.find((s) => s.label === 'Operatives')?.count, before);
  // over many, the investigators are the better shots and the frailer
  const names = makeRng(3);
  const many = (investigator: boolean) => Array.from({ length: 60 }, (_, n) => recruit(names, 1000 + n, new Set(), 1, investigator));
  const mean = (list: ReturnType<typeof many>, key: 'accuracy' | 'health') => list.reduce((sum, s) => sum + s.stats[key], 0) / list.length;
  const [ops, invs] = [many(false), many(true)];
  assert.ok(mean(invs, 'accuracy') > mean(ops, 'accuracy'));
  assert.ok(mean(invs, 'health') < mean(ops, 'health'));
});
