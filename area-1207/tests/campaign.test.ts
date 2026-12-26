/* Starting and running a campaign: how hard it is, where the base goes and what it is called, the
 * save slots, and the guide for a first campaign. */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Campaign, Intruder, Site } from '../src/state/types.ts';
import { type Rng, bindRng } from '../src/state/rng.ts';
import { SLOTS, hasSave, latestSlot, listSaves, loadGame, saveGame, serialize } from '../src/state/save.ts';
import { beginAssault, crewAt, newCampaign, regionsInReach, renameBase, siteBase } from '../src/engine/campaign.ts';
import { isLand } from '../src/engine/earth.ts';
import { distanceKm } from '../src/engine/geo.ts';
import { INTRUDERS } from '../src/engine/fleet.ts';
import { GUIDE, GUIDE_START, type GuideView, followGuide, guideButton } from '../src/engine/guide.ts';
import { LEVELS, levelOf } from '../src/engine/levels.ts';
import { missionFor, recruit } from '../src/engine/mission.ts';
import { cleanName, renameSoldier, starterKits } from '../src/engine/roster.ts';
import { advance, dispatch, raid } from '../src/engine/world.ts';
import { makeRng } from '../src/state/rng.ts';
import { here } from '../src/engine/here.ts';

const HOUR = 3_600_000;
const MAP: GuideView = { screen: 'map' };

/** A browser's storage, for the tests: kept in a map. */
class MemoryStorage {
  private readonly items = new Map<string, string>();
  get length(): number {
    return this.items.size;
  }
  clear(): void {
    this.items.clear();
  }
  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }
  key(n: number): string | null {
    return [...this.items.keys()][n] ?? null;
  }
  removeItem(key: string): void {
    this.items.delete(key);
  }
  setItem(key: string, value: string): void {
    this.items.set(key, String(value));
  }
}

function withStorage(run: (store: MemoryStorage) => void): void {
  const holder = globalThis as { localStorage?: unknown };
  const before = holder.localStorage;
  const store = new MemoryStorage();
  holder.localStorage = store;
  try {
    run(store);
  } finally {
    holder.localStorage = before;
  }
}

function squadOf(n: number) {
  const rng = makeRng(77);
  const taken = new Set<string>();
  const kits = starterKits(n);
  return Array.from({ length: n }, (_, id) => {
    const soldier = { ...recruit(rng, id, taken), kit: kits[id]! };
    return { soldier, kit: soldier.kit, vest: 'field' as const, short: [] };
  });
}

test('the level sets how many come, how often, and how well they fight on the ground', () => {
  assert.equal(LEVELS.length, 5);
  assert.equal(levelOf(undefined).name, 'Fair', 'a campaign from before there were levels is played at Fair');
  const site = { kind: 'barge', cause: 'landing' } as Site;
  const usual = crewAt(site);
  assert.deepEqual(crewAt(site, 1), usual);
  assert.ok(crewAt(site, 4).skitters > usual.skitters && crewAt(site, 4).warders > usual.warders);
  assert.ok(crewAt(site, 0).skitters < usual.skitters);
  assert.ok(crewAt({ kind: 'dart', cause: 'crash' } as Site, 0).skitters >= 1, 'never nobody aboard');

  // the same site, the same dice: only the level differs
  const hostilesAt = (level: number) => missionFor(99, squadOf(4), { warders: 2, skitters: 3 }, { level }).mission.units.filter((u) => u.faction === 'hostile');
  const fair = hostilesAt(1);
  const merciless = hostilesAt(4);
  const gentle = hostilesAt(0);
  fair.forEach((u, n) => {
    assert.equal(merciless[n]!.stats.accuracy, u.stats.accuracy + LEVELS[4]!.aim);
    assert.equal(gentle[n]!.stats.reactions, u.stats.reactions + LEVELS[0]!.reactions);
  });
  assert.equal(missionFor(99, squadOf(4), { warders: 1, skitters: 1 }, { level: 3 }).mission.level, 3);

  // and on the map, they come more often
  const gap = (level: number): number => {
    const campaign = newCampaign(11, { level });
    const world = campaign.world!;
    const rng = bindRng(campaign);
    world.nextRaid = world.time;
    world.time += 20 * 24 * HOUR;
    world.started = world.time - 20 * 24 * HOUR;
    world.nextRaid = world.time;
    const before = world.time;
    advance(world, rng, 30);
    return world.nextRaid - before;
  };
  assert.ok(gap(4) < gap(1) && gap(1) < gap(0));
});

test('a campaign started from the title waits for its base to be placed, on land, and named', () => {
  const campaign = newCampaign(5, { unsited: true, level: 2 });
  const world = campaign.world!;
  const rng = bindRng(campaign);
  assert.equal(world.sited, false);
  assert.equal(world.level, 2);
  assert.equal(world.log.length, 0, 'nothing is operational yet');
  const time = world.time;
  assert.deepEqual(advance(world, rng, 3600), []);
  assert.equal(world.time, time, 'the clock does not run until there is a base');

  const sea = { lon: -30, lat: 40 };
  const nairobi = { lon: 36.8, lat: -1.3 };
  assert.equal(isLand(sea), false);
  assert.equal(siteBase(world, sea, 'Atlantis'), 'The base has to go on land');
  assert.equal(siteBase(world, nairobi, '   '), 'The base needs a name');
  assert.ok(regionsInReach(nairobi, here(world).radar).length > 0);
  assert.equal(siteBase(world, nairobi, '  Kilima   Station  '), null);
  assert.deepEqual([here(world).lon, here(world).lat, here(world).name, world.sited], [36.8, -1.3, 'Kilima Station', true]);
  assert.ok(world.craft.every((c) => c.lon === 36.8 && c.lat === -1.3), 'the aircraft are in its hangars');
  assert.match(world.log.at(-1)!.text, /Kilima Station is operational/);
  assert.equal(siteBase(world, sea, 'Again'), 'The base is built already');
  advance(world, rng, 3600);
  assert.ok(world.time > time);
});

test('in the first days they come where the radar can see them, wherever the base is', () => {
  for (const at of [{ lon: 36.8, lat: -1.3 }, { lon: -58.4, lat: -34.6 }, { lon: 133, lat: -25 }]) {
    const campaign = newCampaign(8, { unsited: true });
    const world = campaign.world!;
    const rng = bindRng(campaign);
    assert.equal(siteBase(world, at, 'Out there'), null);
    for (let n = 0; n < 6; n++) {
      const intruder = raid(world, rng);
      for (const p of intruder.route) assert.ok(distanceKm(p, here(world)) <= here(world).radar * 0.8 + 1, `a waypoint ${distanceKm(p, here(world)).toFixed(0)} km off`);
      world.intruders = [];
    }
  }
});

test('names: the base and the operatives can be renamed; nothing that would be read as markup is kept', () => {
  const world = newCampaign(3).world!;
  assert.equal(cleanName('  <b>Ana</b>  "Sousa" '), 'bAna/b Sousa');
  assert.equal(cleanName('x'.repeat(60)).length, 24);
  assert.equal(renameBase(world, ''), 'The base needs a name');
  assert.equal(renameBase(world, 'Low Hall'), null);
  assert.equal(here(world).name, 'Low Hall');
  const s = world.soldiers[0]!;
  assert.equal(renameSoldier(world, s.id, '   '), 'They need a name');
  assert.equal(renameSoldier(world, s.id, 'Mara Quist'), null);
  assert.equal(s.name, 'Mara Quist');
  assert.equal(renameSoldier(world, 999, 'Nobody'), 'Nobody of that name');
});

test('saves: an autosave and ten named slots, listed with the date in the game, and the latest taken up by Continue', () => {
  withStorage((store) => {
    assert.equal(hasSave(), false);
    assert.equal(loadGame(), null);
    assert.equal(listSaves().length, SLOTS + 1);

    // a save from before there were slots is the autosave, and is found without an index
    const old = newCampaign(21);
    store.setItem('area-1207.save', serialize(old, null, 1000));
    assert.equal(latestSlot(), 0);
    assert.equal(listSaves()[0]?.name, 'Autosave');

    const campaign = newCampaign(22);
    campaign.world!.time += 40 * 24 * HOUR;
    assert.ok(saveGame(campaign, null, 3, 'Before the barge'));
    const list = listSaves();
    assert.deepEqual([list[3]?.name, list[3]?.date, list[3]?.where], ['Before the barge', campaign.world!.time, 'map']);
    assert.equal(list[2], null);
    assert.equal(latestSlot(), 3);
    assert.equal(loadGame()?.name, 'Before the barge');
    assert.equal(loadGame(0)?.game.world?.time, old.world!.time);

    // a skirmish saved on the ground says so
    const skirmish: Campaign = { version: 5, rng: 1, world: null, mission: missionFor(5, squadOf(4), { warders: 1, skitters: 1 }).mission };
    assert.ok(saveGame(skirmish, null, 4, 'Practice'));
    assert.deepEqual([listSaves()[4]?.where, listSaves()[4]?.date], ['skirmish', null]);

    // a slot emptied from outside drops out of the list
    store.removeItem('area-1207.slot.3');
    assert.equal(listSaves()[3], null);
    assert.equal(latestSlot(), 4);
  });
});

test('a world saved before levels and siting is read as Fair, with its base where it was', () => {
  const campaign = newCampaign(4);
  const w = campaign.world as unknown as Record<string, unknown>;
  delete w.level;
  delete w.sited;
  withStorage(() => {
    assert.ok(saveGame(campaign, null));
    const back = loadGame()!.game.world!;
    assert.deepEqual([back.level, back.sited], [1, true]);
  });
});

test('the guide moves on as things are done, and only then', () => {
  const campaign = newCampaign(6, { guide: true });
  const world = campaign.world!;
  const rng: Rng = bindRng(campaign);
  world.nextRaid = Infinity;
  assert.equal(campaign.guide, GUIDE_START);
  assert.equal(followGuide(campaign, MAP), false, 'the first step waits for its button');
  guideButton(campaign);
  assert.equal(campaign.guide, 'clock');
  assert.equal(followGuide(campaign, MAP), false);

  // a contact comes: send something after it
  const dart: Intruder = {
    id: world.nextId++, kind: 'dart', errand: 'survey', state: 'flying', lon: here(world).lon + 4, lat: here(world).lat,
    route: [{ lon: here(world).lon + 9, lat: here(world).lat + 1 }], until: 0, hull: INTRUDERS.dart.hull, region: 'weu',
    detected: true, everSeen: true, hasLanded: false,
  };
  world.intruders.push(dart);
  assert.ok(followGuide(campaign, MAP));
  assert.equal(campaign.guide, 'send');
  assert.equal(dispatch(world, 1, { kind: 'intruder', id: dart.id }), null);
  followGuide(campaign, MAP);
  assert.equal(campaign.guide, 'chase');
  for (let n = 0; n < 200 && world.dogfights.length === 0; n++) advance(world, rng, 30);
  followGuide(campaign, MAP);
  assert.equal(campaign.guide, 'fight');

  // the fight is over and there is a wreck: on to the transport, the ground, and the base
  world.dogfights = [];
  world.intruders = [];
  world.sites.push({ id: world.nextId++, kind: 'dart', cause: 'crash', lon: here(world).lon + 3, lat: here(world).lat, region: 'weu', expires: world.time + 40 * HOUR, seed: 7, intruderId: null, known: true });
  followGuide(campaign, MAP);
  assert.equal(campaign.guide, 'wreck');
  const site = world.sites[0]!;
  assert.equal(dispatch(world, 3, { kind: 'site', id: site.id }), null);
  followGuide(campaign, MAP);
  assert.equal(campaign.guide, 'flight');
  for (let n = 0; n < 400 && world.craft[2]!.status !== 'onStation'; n++) advance(world, rng, 30);
  assert.ok(typeof beginAssault(campaign, 3) !== 'string');
  followGuide(campaign, { screen: 'ground' });
  assert.equal(campaign.guide, 'walk');
  const mover = campaign.mission!.units.find((u) => u.faction === 'squad')!;
  mover.x = 1;
  mover.y = 1;
  followGuide(campaign, { screen: 'ground' });
  assert.equal(campaign.guide, 'turn');
  campaign.mission = null;
  followGuide(campaign, MAP);
  assert.equal(campaign.guide, 'home', 'the mission ended before the turn did: straight to the base');
  followGuide(campaign, { screen: 'base' });
  assert.equal(campaign.guide, 'arm');
  world.craft[0]!.weapons[1] = 'sidewinder';
  followGuide(campaign, { screen: 'base' });
  assert.equal(campaign.guide, 'research', 'the laboratories and the shelves see to themselves: these two are to be read');
  guideButton(campaign);
  assert.equal(campaign.guide, 'buy');
  guideButton(campaign);
  assert.equal(campaign.guide, 'end');
  guideButton(campaign);
  assert.equal(campaign.guide, null);
  assert.ok(Object.values(GUIDE).every((step) => step.done || step.button), 'every step has a way on');
});

test('a campaign without the guide has none to follow', () => {
  const plain = newCampaign(6);
  assert.equal(plain.guide, null);
  assert.equal(followGuide(plain, MAP), false);
});
