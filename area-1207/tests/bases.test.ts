/* More than one base: digging a new one, building it up from its lift, sending people, gear and aircraft
 * between bases, and each base doing its own work, seeing with its own radar and fighting for itself. */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Base, Dogfight, Intruder, Mission, World } from '../src/state/types.ts';
import { type Rng, bindRng } from '../src/state/rng.ts';
import { deserialize, serialize } from '../src/state/save.ts';
import {
  BASE_SPACING_KM, build, canPlace, cannotFound, capacityOf, foundBase, monthlyCosts, newBaseCost, transfer, transferTerms,
} from '../src/engine/base.ts';
import { beginAssault, beginDefence, endAssault, newCampaign } from '../src/engine/campaign.ts';
import { INTRUDERS } from '../src/engine/fleet.ts';
import { distanceKm, offset } from '../src/engine/geo.ts';
import { MAX_BASES, atBase, craftAt, here, soldiersAt } from '../src/engine/here.ts';
import { buy, startProject } from '../src/engine/tech.ts';
import { EXPOSED, advance, detectChance, makeCraft, raid, squadFor } from '../src/engine/world.ts';

const HOUR = 3_600_000;
const NAIROBI = { lon: 36.8, lat: -1.3 };
const DAY = 24 * HOUR;

function fresh(seed = 5): { campaign: ReturnType<typeof newCampaign>; world: World; rng: Rng } {
  const campaign = newCampaign(seed);
  const world = campaign.world!;
  world.nextRaid = Infinity;
  world.bases[0]!.manual = ['shelves', 'labs', 'rota']; // the chores done by hand: stewards.test.ts has them seen to
  world.funds = 20_000;
  return { campaign, world, rng: bindRng(campaign) };
}

/** A second base at Nairobi, with a lift, quarters, stores, a hangar and a radar, all finished. */
function second(world: World): Base {
  const first = world.here;
  assert.equal(foundBase(world, NAIROBI, 'Kilima'), null);
  const base = here(world);
  for (const [kind, x, y] of [['lift', 2, 2], ['quarters', 3, 2], ['stores', 2, 3], ['hangar', 0, 2], ['radar', 3, 3], ['lab', 4, 2]] as const) {
    assert.equal(build(world, kind, x, y), null, kind);
  }
  for (const f of base.facilities) f.doneAt = 0;
  atBase(world, base, () => {
    base.radar = capacityOf(world).radar;
    base.detect = capacityOf(world).detect;
  });
  world.here = first;
  return base;
}

function pass(world: World, rng: Rng, hours: number): void {
  for (let n = 0; n < hours; n++) advance(world, rng, 3600);
}

test('a new base: where it can go, what it costs, and the empty grid it starts as', () => {
  const { world } = fresh();
  const funds = world.funds;
  assert.equal(cannotFound(world, { lon: -30, lat: 40 }), 'A base has to go on land');
  assert.match(cannotFound(world, { lon: 9, lat: 46 }) ?? '', /Too close/);
  assert.ok(newBaseCost({ lon: 2.3, lat: 48.9 }) > newBaseCost(NAIROBI), 'land costs more where the region is rich');
  assert.equal(foundBase(world, NAIROBI, '  '), 'The base needs a name');
  assert.equal(foundBase(world, NAIROBI, 'Kilima'), null);
  assert.equal(world.funds, funds - newBaseCost(NAIROBI));
  const base = here(world);
  assert.deepEqual([world.bases.length, base.name, base.facilities, base.radar], [2, 'Kilima', [], 0]);
  // the lift first, anywhere; then everything joins on to it
  assert.equal(canPlace(world, 'quarters', 2, 2), 'A new base starts with its access lift');
  assert.equal(canPlace(world, 'lift', 5, 5), null);
  assert.equal(build(world, 'lift', 5, 5), null);
  assert.equal(canPlace(world, 'lift', 0, 0), 'A base has one lift');
  assert.equal(canPlace(world, 'quarters', 0, 0), 'It has to join on to the rest of the base');
  assert.equal(canPlace(world, 'quarters', 4, 5), null);
  // the first base is as it was
  assert.equal(world.bases[0]!.facilities.length, 9);
  assert.match(cannotFound(world, { lon: 38, lat: 0 }) ?? '', new RegExp(`${BASE_SPACING_KM} km`));
  while (world.bases.length < MAX_BASES) world.bases.push({ ...base, id: world.nextId++, lon: base.lon + world.bases.length * 20 });
  assert.match(cannotFound(world, { lon: -100, lat: 40 }) ?? '', /8 bases/);
});

test('transfers: people, gear and aircraft go between bases, at a price and in their time', () => {
  const { world, rng } = fresh();
  const kilima = second(world);
  const home = world.bases[0]!;
  const terms = transferTerms(home, kilima);
  assert.ok(terms.hours > 10 && terms.person > 4);
  const funds = world.funds;

  // the eight grenades at the start are in the eight kits: three more are free to send
  home.stores.grenade = 11;
  const op = soldiersAt(world)[0]!;
  assert.equal(transfer(world, { kind: 'soldier', id: op.id }, kilima.id), null);
  assert.equal(op.base, 0, 'on the way');
  assert.equal(home.stores.grenade, 10, 'the grenade in their kit went with them');
  assert.equal(transfer(world, { kind: 'engineer' }, kilima.id), null);
  assert.equal(transfer(world, { kind: 'item', item: 'grenade', count: 5 }, kilima.id), null);
  assert.equal(transfer(world, { kind: 'item', item: 'grenade', count: 1 }, kilima.id), 'Everything of it here is spoken for');
  const heron = craftAt(world).find((c) => c.kind === 'heron')!;
  assert.equal(transfer(world, { kind: 'craft', id: heron.id }, kilima.id), null);
  assert.equal(world.funds, funds - terms.person * 2 - terms.item * 3 - terms.craft);
  assert.deepEqual([home.stores.grenade, home.staff.engineers], [7, 3], 'only the free ones were sent');
  assert.equal(world.craft.includes(heron), false, 'in the air between them');
  assert.equal(transfer(world, { kind: 'item', item: 'nothing', count: 1 }, kilima.id), 'None on the shelves here');
  assert.equal(transfer(world, { kind: 'soldier', id: op.id }, home.id), 'Nowhere to send it');

  pass(world, rng, terms.hours + 1);
  assert.equal(op.base, kilima.id);
  assert.deepEqual([kilima.stores.grenade, kilima.staff.engineers], [4, 1], 'the three sent, and the one in the kit');
  assert.equal(heron.base, kilima.id);
  assert.ok(world.craft.includes(heron));
  assert.deepEqual([heron.lon, heron.lat], [kilima.lon, kilima.lat]);
  // a second aircraft has no hangar to go to
  const kestrel = craftAt(world).find((c) => c.kind === 'kestrel')!;
  assert.match(transfer(world, { kind: 'craft', id: kestrel.id }, kilima.id) ?? '', /No hangar for it at Kilima/);
});

test('each base sees with its own radar, does its own work, and pays its own way into the month', () => {
  const { world, rng } = fresh();
  const costs = monthlyCosts(world);
  const kilima = second(world);
  const more = monthlyCosts(world);
  assert.ok(more.upkeep > costs.upkeep, 'its rooms are paid for');

  // a contact over East Africa: the Alps cannot see it, Kilima can
  const contact: Intruder = {
    id: world.nextId++, kind: 'barge', errand: 'survey', state: 'flying', lon: 40, lat: 2, route: [{ lon: 45, lat: 2 }], until: 0,
    hull: INTRUDERS.barge.hull, region: 'afr', detected: false, everSeen: false, hasLanded: false,
  };
  world.intruders.push(contact);
  assert.ok(detectChance(world, contact) > 0);
  world.bases = world.bases.filter((b) => b !== kilima);
  assert.equal(detectChance(world, contact), 0);
  world.bases.push(kilima);

  // a project at Kilima, with scientists of its own
  kilima.staff.scientists = 4;
  assert.equal(atBase(world, kilima, () => startProject(world, 'beam', 4)), null);
  assert.equal(startProject(world, 'beam', 2), 'Already in hand at another base');
  pass(world, rng, 24);
  assert.ok(kilima.research[0]!.progress > 0);
  assert.equal(world.bases[0]!.research.length, 0);
});

test('a squad comes from its transport\'s base, draws its kit there, and brings home what it found there', () => {
  const { world, campaign } = fresh();
  const kilima = second(world);
  // the Heron, and two operatives, go to Kilima
  const heron = world.craft.find((c) => c.kind === 'heron')!;
  heron.base = kilima.id;
  const [a, b] = soldiersAt(world);
  a!.base = kilima.id;
  b!.base = kilima.id;
  kilima.stores.grenade = 1;
  assert.deepEqual(squadFor(world, heron).map((s) => s.id).sort(), [a!.id, b!.id].sort());

  const site = { id: world.nextId++, kind: 'dart' as const, cause: 'crash' as const, lon: 37, lat: -1, region: 'afr', expires: world.time + DAY, seed: 9, intruderId: null, known: true };
  world.sites.push(site);
  heron.status = 'onStation';
  heron.target = { kind: 'site', id: site.id };
  const home = world.bases[0]!.stores.grenade ?? 0;
  const mission = beginAssault(campaign, heron.id) as Mission;
  assert.equal(typeof mission, 'object');
  assert.equal(mission.units.filter((u) => u.faction === 'squad').length, 2);
  assert.equal(kilima.stores.grenade, 0, 'the grenade came off Kilima\'s shelves');
  assert.equal(world.bases[0]!.stores.grenade, home, 'and not the first base\'s');
  for (const u of mission.units) if (u.faction === 'hostile') u.health = 0;
  mission.outcome = 'won';
  endAssault(campaign);
  assert.ok((kilima.stores.alloys ?? 0) > 0, 'the alloy went to Kilima');
  assert.equal(world.bases[0]!.stores.alloys ?? 0, 0);
});

test('a raid goes for the base they know most about; losing it, with another left, loses only it', () => {
  const { world, rng, campaign } = fresh();
  const kilima = second(world);
  world.time += 40 * DAY;
  const op = soldiersAt(world)[0]!;
  op.base = kilima.id;
  kilima.exposure = EXPOSED;
  const raider = raid(world, rng);
  assert.equal(raider.errand, 'raid');
  assert.deepEqual([raider.route[0]!.lon, raider.route[0]!.lat], [kilima.lon, kilima.lat]);
  raider.hull = 10_000;
  for (let n = 0; n < 48 && world.raidId === null; n++) advance(world, rng, 1800);
  assert.equal(world.raidBase, kilima.id);
  const mission = beginDefence(campaign) as Mission;
  assert.equal(mission.units.filter((u) => u.faction === 'squad').length, 1, 'only those at Kilima defend it');
  for (const u of mission.units) if (u.faction === 'squad') u.health = 0;
  mission.outcome = 'lost';
  endAssault(campaign);
  assert.equal(world.outcome, null, 'the campaign goes on from the first base');
  assert.deepEqual(world.bases.map((b) => b.name), ['Area 1207']);
  assert.equal(op.alive, false);
  assert.equal(world.craft.some((c) => c.base === kilima.id), false);
});

test('a needle that searched round a base finds out about that base, wherever it leaves from', () => {
  const { world, rng } = fresh();
  const kilima = second(world);
  world.started -= 100 * DAY; // the months when needles come
  let hunter: Intruder | undefined;
  for (let n = 0; n < 500 && !hunter; n++) {
    const one = raid(world, rng);
    world.intruders = world.intruders.filter((i) => i !== one);
    if (one.errand === 'hunt') hunter = one;
  }
  assert.ok(hunter, 'a hunt was drawn');
  const searched = world.bases.find((b) => b.id === hunter.hunted)!;
  assert.ok(searched, 'it says which base it is after');
  for (const point of hunter.route) assert.ok(distanceKm(point, searched) <= 1200, 'and searches round that one');

  // it leaves from over the other base: what it found out is still about the one it searched
  const other = searched === kilima ? world.bases[0]! : kilima;
  const leave = (who: Intruder): void => {
    Object.assign(who, { state: 'leaving', route: [], lon: other.lon, lat: other.lat });
    world.intruders = [who];
    advance(world, rng, 60);
  };
  let before = [searched.exposure, other.exposure];
  leave(hunter);
  assert.ok(searched.exposure - before[0]! >= 4, 'the base it searched round is the better known');
  assert.ok(other.exposure - before[1]! < 1, 'the other is not');

  // one from a save made before hunts said which base they were after: the nearest, as it always was
  before = [searched.exposure, other.exposure];
  const old = { ...hunter, id: world.nextId++ };
  delete old.hunted;
  leave(old);
  assert.ok(other.exposure - before[1]! >= 4);
});

test('a base that falls takes with it whoever was on the way there, and not whoever was on the way from it', () => {
  const { world, rng, campaign } = fresh();
  const kilima = second(world);
  const home = world.bases[0]!;
  world.time += 40 * DAY;
  const [going, leaving] = soldiersAt(world);
  leaving!.base = kilima.id;
  kilima.exposure = EXPOSED;
  raid(world, rng).hull = 10_000;
  for (let n = 0; n < 48 && world.raidId === null; n++) advance(world, rng, 1800);
  assert.equal(world.raidBase, kilima.id);
  // with the raider down at Kilima: one is sent there, and the one who was there is sent away, leaving nobody
  assert.equal(transfer(world, { kind: 'soldier', id: going!.id }, kilima.id), null);
  assert.equal(atBase(world, kilima, () => transfer(world, { kind: 'soldier', id: leaving!.id }, home.id)), null);
  assert.equal(beginDefence(campaign), 'Nobody at the base to defend it');
  assert.deepEqual(world.bases.map((b) => b.name), ['Area 1207']);
  assert.equal(going!.alive, false, 'lost with the base it was going to');
  assert.equal(leaving!.alive, true, 'one on its way from it lives');
  pass(world, rng, 48);
  assert.equal(leaving!.base, home.id, 'and gets home');
});

test('rounds go between bases by the pack: a hundred and twenty cannon rounds are one piece of gear', () => {
  const { world } = fresh();
  const kilima = second(world);
  const each = transferTerms(here(world), kilima).item;
  here(world).stores.cannonShells = 270;
  let funds = world.funds;
  assert.equal(transfer(world, { kind: 'item', item: 'cannonShells', count: 240 }, kilima.id), null);
  assert.equal(world.funds, funds - 2 * each, 'two packs');
  funds = world.funds;
  assert.equal(transfer(world, { kind: 'item', item: 'cannonShells', count: 30 }, kilima.id), null);
  assert.equal(world.funds, funds - each, 'and what is left of one, as one');
});

test('shelves count what is already on its way: bought, or sent from another base', () => {
  const { world } = fresh();
  const kilima = second(world);
  const shelves = atBase(world, kilima, () => capacityOf(world).shelves);
  here(world).stores.grenade = 2 * shelves;
  assert.equal(transfer(world, { kind: 'item', item: 'grenade', count: shelves - 2 }, kilima.id), null);
  assert.match(transfer(world, { kind: 'item', item: 'grenade', count: 3 }, kilima.id) ?? '', /No room on the shelves at Kilima/, 'nothing there yet, but it is spoken for');
  assert.equal(transfer(world, { kind: 'item', item: 'grenade', count: 2 }, kilima.id), null, 'what is left is still there to be had');
  // a delivery on its way that leaves two shelves free, and a platform takes four
  kilima.arrivals = [{ time: world.time + HOUR, what: 'goods', item: 'grenade', count: shelves - 2 }];
  assert.equal(atBase(world, kilima, () => buy(world, 'cannonPlatform')), 'No room on the shelves');
  assert.equal(atBase(world, kilima, () => buy(world, 'grenade')), null);
});

test('the living go only where there is room for them in containment', () => {
  const { world } = fresh();
  const kilima = second(world);
  here(world).stores.liveSkitter = 2;
  assert.match(transfer(world, { kind: 'item', item: 'liveSkitter', count: 1 }, kilima.id) ?? '', /No room in containment at Kilima/);
  kilima.facilities.push({ id: world.nextId++, kind: 'containment', x: 4, y: 3, doneAt: 0 });
  assert.equal(transfer(world, { kind: 'item', item: 'liveSkitter', count: 2 }, kilima.id), null);
});

test('transfers cost and take what the terms say, by every whole step of the way', () => {
  const from = { lon: 0, lat: 0 };
  const at = (km: number): ReturnType<typeof transferTerms> => transferTerms(from, offset(from, 90, km));
  assert.deepEqual(at(599), { hours: 6, person: 4, item: 1, craft: 10 });
  assert.deepEqual(at(1499), { hours: 8, person: 4, item: 1, craft: 11 });
  assert.deepEqual(at(1501), { hours: 8, person: 5, item: 1, craft: 11 });
  assert.deepEqual(at(5001), { hours: 14, person: 7, item: 2, craft: 15 });
});

test('a base that falls takes its fighters out of the interceptions they were in', () => {
  const { world, rng, campaign } = fresh();
  const kilima = second(world);
  world.time += 40 * DAY;
  kilima.exposure = EXPOSED;
  raid(world, rng).hull = 10_000;
  for (let n = 0; n < 48 && world.raidId === null; n++) advance(world, rng, 1800);
  assert.equal(world.raidBase, kilima.id);
  // two fights put away: one with a fighter from each base, one with Kilima's alone
  const contact = raid(world, rng);
  const theirs = makeCraft(world.nextId++, 'kestrel', 'Kestrel 3', kilima);
  const ours = world.craft.find((c) => c.kind === 'kestrel' && c.base === world.bases[0]!.id)!;
  world.craft.push(theirs);
  const wing = (id: number): Dogfight['craft'][number] => ({ id, cooldown: [0, 0], holdFire: [false, false] });
  const fight = (craft: number[]): Dogfight => ({
    intruderId: contact.id, craft: craft.map(wing), distance: 30, stance: 'standoff', clock: 0, ranAt: null, intruderCooldown: 0, log: [], result: null, minimised: true,
  });
  world.dogfights = [fight([ours.id, theirs.id]), fight([theirs.id])];
  assert.equal(beginDefence(campaign), 'Nobody at the base to defend it');
  assert.deepEqual(world.dogfights.map((f) => f.craft.map((w) => w.id)), [[ours.id]], 'the one with none left is over');
});

test('two bases save and come back as they were', () => {
  const { world, campaign } = fresh();
  const kilima = second(world);
  kilima.stores.grenade = 4;
  const back = deserialize(serialize(campaign, null))!.game.world!;
  assert.deepEqual(back.bases.map((b) => [b.name, b.facilities.length, b.stores.grenade ?? 0]), world.bases.map((b) => [b.name, b.facilities.length, b.stores.grenade ?? 0]));
  assert.equal(back.here, world.here);
});
