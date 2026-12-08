/* Tests for what the shelves hold and who it is for: gear put in a kit is spoken for at once, so nobody
 * else can have it and it cannot be sold, sent or loaded twice; standard issue is never counted; a squad
 * out on a mission is not counted twice; and a kit that asks for more than came home is short. */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Campaign, Site, World } from '../src/state/types.ts';
import { type Rng, bindRng } from '../src/state/rng.ts';
import { claimed, free } from '../src/engine/base.ts';
import { beginAssault, endAssault, newCampaign } from '../src/engine/campaign.ts';
import { drawHold, holdTotal, roomIn, setHold, setKitSlot, setPlatforms, setVest, shortages } from '../src/engine/roster.ts';
import { sell } from '../src/engine/tech.ts';
import { type WorldEvent, advance, dispatch } from '../src/engine/world.ts';
import { here, soldiersAt } from '../src/engine/here.ts';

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

test('standard issue is never counted; anything else is spoken for as soon as it goes in a kit', () => {
  const { world } = fresh();
  const [a, b] = soldiersAt(world).map((s) => s.id) as [number, number];
  // the starting shelves were stocked for the starting kits: two medkits, one of them in a kit
  assert.equal(here(world).stores.medkit, 2);
  assert.equal(free(world, 'medkit'), 1);
  assert.equal(claimed(world).carbine, undefined, 'carbines are standard issue');
  assert.equal(setKitSlot(world, b, { at: 'pack', index: 0 }, { kind: 'carbine', clip: 'carbineClip' }), null, 'and there is always another');

  assert.equal(setKitSlot(world, a, { at: 'pack', index: 0 }, { kind: 'medkit' }), null);
  assert.equal(free(world, 'medkit'), 0);
  assert.equal(setKitSlot(world, b, { at: 'pack', index: 1 }, { kind: 'medkit' }), 'No medkit free on the shelves');
  assert.equal(setKitSlot(world, a, { at: 'pack', index: 0 }, { kind: 'medkit' }), null, 'the same thing in the same place is no new claim');
  assert.equal(setKitSlot(world, a, { at: 'pack', index: 0 }, null), null);
  assert.equal(free(world, 'medkit'), 1, 'taken out, it is free again');

  // a gun and the clip in it are counted each on its own: one sidearm on the shelves, and it is in a kit
  assert.equal(setKitSlot(world, a, { at: 'hand', hand: 1 }, { kind: 'sidearm', clip: 'sidearmClip' }), 'No sidearm free on the shelves');
  here(world).stores.sidearm = 3;
  assert.equal(free(world, 'sidearmClip'), 1);
  assert.equal(setKitSlot(world, a, { at: 'hand', hand: 1 }, { kind: 'sidearm', clip: 'sidearmClip' }), null);
  assert.equal(setKitSlot(world, b, { at: 'hand', hand: 1 }, { kind: 'sidearm', clip: 'sidearmClip' }), 'No sidearm clip free on the shelves');
  assert.equal(setKitSlot(world, b, { at: 'hand', hand: 1 }, { kind: 'sidearm' }), null, 'unloaded, it can go');

  // vests: the field vest is issue, the others come off the shelves
  world.research.done.push('alloy');
  assert.match(setVest(world, a, 'alloy') ?? '', /No alloy vest free/);
  here(world).stores.alloyVest = 1;
  assert.equal(setVest(world, a, 'alloy'), null);
  assert.match(setVest(world, b, 'alloy') ?? '', /No alloy vest free/);
  assert.equal(setVest(world, a, 'field'), null);
  assert.equal(setVest(world, b, 'alloy'), null, 'given back, it can go to someone else');
});

test('what is spoken for cannot be sold or loaded twice; what is free can', () => {
  const { world } = fresh();
  // the eight grenades at the start are in the eight kits
  assert.equal(free(world, 'grenade'), 0);
  assert.equal(sell(world, 'grenade'), 'What there is of it is spoken for');
  assert.equal(setHold(world, 'grenade', 1), 'No grenade free on the shelves');
  here(world).stores.grenade = 10;
  assert.equal(setHold(world, 'grenade', 1), null);
  assert.equal(sell(world, 'grenade'), null);
  assert.equal(free(world, 'grenade'), 0, 'one in the hold, one sold');
  assert.equal(sell(world, 'grenade'), 'What there is of it is spoken for');
  // the hold takes standard issue without counting it
  assert.equal(setHold(world, 'carbineClip', 1), null);

  // a platform loaded on the transport is spoken for too
  here(world).stores.cannonPlatform = 1;
  assert.equal(setPlatforms(world, 'cannon', 1), null);
  assert.equal(setPlatforms(world, 'cannon', 1), 'No more of them on the shelves: buy one');
  assert.equal(sell(world, 'cannonPlatform'), 'What there is of it is spoken for');
});

test('a squad out on a mission is not counted twice; a kit that asks for more than came home is short', () => {
  const { campaign, world, rng } = fresh();
  assert.equal(shortages(world).size, 0, 'the starting kits are all covered');
  const site: Site = {
    id: world.nextId++, kind: 'dart', cause: 'crash', lon: 2.5, lat: 44.5, region: 'weu',
    expires: world.time + 40 * HOUR, seed: 4242, intruderId: null, known: true,
  };
  world.sites.push(site);
  assert.equal(dispatch(world, 3, { kind: 'site', id: site.id }), null);
  assert.ok(pass(world, rng, 4).some((e) => e.type === 'arrived'));
  const before = free(world, 'medkit');
  const mission = beginAssault(campaign, 3);
  assert.ok(typeof mission !== 'string');
  // the medkit left the shelves with the squad, and the kit it was in is not here to claim it
  assert.equal(free(world, 'medkit'), before);
  assert.equal(shortages(world).size, 0);

  // every grenade is thrown, and the site is secured
  for (const unit of mission.units.filter((u) => u.faction === 'squad')) unit.belt = unit.belt.filter((i) => i.kind !== 'grenade');
  mission.outcome = 'won';
  endAssault(campaign);
  assert.equal(here(world).stores.grenade ?? 0, 0);
  assert.equal(free(world, 'grenade'), -8, 'the kits still ask for them');
  const short = shortages(world);
  assert.equal(short.size, 8);
  assert.ok([...short.values()].every((places) => [...places].some((p) => p.startsWith('belt:'))), 'a grenade short on every belt');

  // stocked again, the first in the roster are covered first
  here(world).stores.grenade = 3;
  assert.equal(shortages(world).size, 5);
  const ids = soldiersAt(world).map((s) => s.id);
  assert.ok(ids.slice(0, 3).every((id) => !shortages(world).has(id)));
});

test('a platform loaded takes a place in the hold, as well as four seats', () => {
  const { world } = fresh();
  here(world).stores.cannonPlatform = 2;
  here(world).stores.grenade = 30;
  const { hold } = roomIn(world);
  assert.equal(setPlatforms(world, 'cannon', 1), null);
  assert.equal(holdTotal(world), 1);
  for (let k = 1; k < hold; k++) assert.equal(setHold(world, 'grenade', 1), null);
  assert.equal(setHold(world, 'grenade', 1), `The hold takes ${hold} things`, 'the platform has the last place');
  assert.equal(setPlatforms(world, 'cannon', 1), `The hold takes ${hold} things`);
  // at take-off, what is in the hold goes as far as the places the platform leaves
  assert.equal(drawHold(world).length, hold - 1);
});
