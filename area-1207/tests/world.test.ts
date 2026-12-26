/* Tests for the strategic layer: the globe's geometry, the hand-drawn Earth, the clock and what
 * flies under it, interceptions, and the way a site on the map becomes a mission on the ground. */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Campaign, Intruder, Site, World } from '../src/state/types.ts';
import { type Rng, bindRng } from '../src/state/rng.ts';
import { deserialize, serialize } from '../src/state/save.ts';
import { armBay, monthlyCosts } from '../src/engine/base.ts';
import { battleOf, beginAssault, crewAt, endAssault, newCampaign } from '../src/engine/campaign.ts';
import { concludeDogfight, minimise, stepDogfight, wantedGap } from '../src/engine/dogfight.ts';
import { Biome, REGIONS, biomeAt, isLand, regionAt } from '../src/engine/earth.ts';
import { AIR, AIR_WEAPONS, CRAFT, INTRUDERS } from '../src/engine/fleet.ts';
import { bearing, distanceKm, inDaylight, offset, subsolar, towards } from '../src/engine/geo.ts';
import { type WorldEvent, advance, craftById, detectChance, dispatch, patrolHere, ratingParts, recall, squadFor } from '../src/engine/world.ts';
import { here } from '../src/engine/here.ts';
import { buy } from '../src/engine/tech.ts';

const HOUR = 3_600_000;
const LONDON = { lon: -0.1, lat: 51.5 };
const NEW_YORK = { lon: -74, lat: 40.7 };

function fresh(seed = 5): { campaign: Campaign; world: World; rng: Rng } {
  const campaign = newCampaign(seed);
  const world = campaign.world!;
  world.nextRaid = Infinity; // nothing comes unless a test sends it
  return { campaign, world, rng: bindRng(campaign) };
}

function intruderAt(world: World, kind: Intruder['kind'], lon: number, lat: number, detected = true): Intruder {
  const intruder: Intruder = {
    id: world.nextId++, kind, errand: kind === 'barge' ? 'harvest' : 'survey', state: 'flying', lon, lat,
    route: [{ lon: lon + 30, lat }], until: 0, hull: INTRUDERS[kind].hull, region: 'weu', detected, everSeen: detected, hasLanded: false,
  };
  world.intruders.push(intruder);
  return intruder;
}

function siteAt(world: World, lon: number, lat: number, cause: Site['cause'] = 'crash', kind: Site['kind'] = 'dart'): Site {
  const site: Site = {
    id: world.nextId++, kind, cause, lon, lat, region: regionAt({ lon, lat })?.id ?? null,
    expires: world.time + 40 * HOUR, seed: 4242, intruderId: null, known: true,
  };
  world.sites.push(site);
  return site;
}

/** Runs the clock until an event of one kind turns up, and returns it. */
function runUntil<T extends WorldEvent['type']>(world: World, rng: Rng, type: T, hours = 48): Extract<WorldEvent, { type: T }> | undefined {
  for (let n = 0; n < hours * 12; n++) {
    const found = advance(world, rng, 300).find((e) => e.type === type);
    if (found) return found as Extract<WorldEvent, { type: T }>;
  }
  return undefined;
}

test('distances and directions on the globe', () => {
  const far = distanceKm(LONDON, NEW_YORK);
  assert.ok(Math.abs(far - 5570) < 60, `London to New York: ${far.toFixed(0)} km`);
  assert.ok(Math.abs(distanceKm({ lon: 0, lat: 0 }, { lon: 180, lat: 0 }) - Math.PI * 6371) < 1, 'half way round');
  const part = towards(LONDON, NEW_YORK, 1000);
  assert.ok(Math.abs(distanceKm(LONDON, part) - 1000) < 1);
  assert.ok(Math.abs(distanceKm(part, NEW_YORK) - (far - 1000)) < 1, 'on the straight way there');
  assert.deepEqual(towards(LONDON, NEW_YORK, 99_999), NEW_YORK, 'never past the end');
  const east = offset({ lon: 10, lat: 0 }, 90, 1000);
  assert.ok(Math.abs(east.lat) < 1e-6 && Math.abs(east.lon - (10 + (1000 / 6371) * (180 / Math.PI))) < 1e-6);
  assert.ok(Math.abs(bearing({ lon: 0, lat: 0 }, { lon: 0, lat: 10 })) < 1e-6);
  assert.ok(Math.abs(bearing({ lon: 0, lat: 0 }, { lon: 10, lat: 0 }) - 90) < 1e-6);
  const across = offset({ lon: 179, lat: 10 }, 90, 500);
  assert.ok(across.lon < -170, 'longitudes wrap at the date line');
});

test('the sun is overhead where it should be', () => {
  const june = subsolar(Date.UTC(2031, 5, 21, 12, 0));
  assert.ok(Math.abs(june.lat - 23.44) < 0.5 && Math.abs(june.lon) < 0.5, 'northern midsummer, noon at Greenwich');
  const december = subsolar(Date.UTC(2031, 11, 21, 18, 0));
  assert.ok(Math.abs(december.lat + 23.44) < 0.5 && Math.abs(december.lon + 90) < 0.5);
  assert.ok(inDaylight(LONDON, Date.UTC(2031, 5, 21, 12, 0)));
  assert.ok(!inDaylight(LONDON, Date.UTC(2031, 5, 21, 0, 0)));
  assert.ok(inDaylight({ lon: 0, lat: 80 }, Date.UTC(2031, 5, 21, 0, 0)), 'midnight sun in the far north');
});

test('the hand-drawn Earth has land and sea in the right places', () => {
  const land: [string, number, number][] = [
    ['Paris', 2.35, 48.9], ['Moscow', 37.6, 55.75], ['Cairo', 31.2, 30], ['Delhi', 77.2, 28.6], ['Beijing', 116.4, 39.9],
    ['Sydney', 151, -33.7], ['Sao Paulo', -46.8, -23.3], ['Chicago', -87.8, 41.8], ['Nairobi', 36.8, -1.3], ['Madrid', -3.7, 40.4],
  ];
  for (const [name, lon, lat] of land) assert.ok(isLand({ lon, lat }), `${name} is on land`);
  const sea: [string, number, number][] = [
    ['the middle of the Atlantic', -35, 30], ['the Pacific', -150, 0], ['the Indian Ocean', 75, -20], ['the Mediterranean', 18, 35],
    ['the Black Sea', 34, 43.5], ['the Caspian', 51, 41], ['Hudson Bay', -85, 59], ['the Bay of Bengal', 88, 15], ['the Gulf of Mexico', -91, 25],
  ];
  for (const [name, lon, lat] of sea) assert.equal(biomeAt({ lon, lat }), Biome.Sea, `${name} is water`);
  assert.equal(biomeAt({ lon: 10, lat: 23 }), Biome.Desert, 'the Sahara');
  assert.equal(biomeAt({ lon: -62, lat: -4 }), Biome.Forest, 'the Amazon');
  assert.equal(biomeAt({ lon: -40, lat: 72 }), Biome.Ice, 'Greenland');
  assert.equal(biomeAt({ lon: 60, lat: -80 }), Biome.Ice, 'Antarctica');
  assert.ok(!isLand({ lon: -40, lat: 72 }), 'nothing lands on the ice');
});

test('every city is on land, in its own region', () => {
  for (const region of REGIONS) {
    for (const city of region.cities) {
      assert.ok(isLand(city), `${city.name} is on land`);
      assert.equal(regionAt(city)?.id, region.id, `${city.name} is in ${region.name}`);
    }
  }
  assert.equal(regionAt({ lon: -35, lat: 30 }), null, 'the open sea belongs to nobody');
});

test('a campaign starts the same way from the same seed, with a base, three craft and eight people', () => {
  assert.deepEqual(newCampaign(11), newCampaign(11));
  const { world } = fresh();
  assert.deepEqual(world.craft.map((c) => [c.kind, c.status]), [['kestrel', 'ready'], ['kestrel', 'ready'], ['heron', 'ready']]);
  assert.equal(world.soldiers.length, 8);
  assert.equal(new Set(world.soldiers.map((s) => s.name.split(' ').pop())).size, 8);
  assert.equal(squadFor(world).length, CRAFT.heron.seats);
  assert.ok(isLand(here(world)));
});

test('the first intruders come where the radar can see them, and are picked up', () => {
  let seen = 0;
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const campaign = newCampaign(seed);
    const world = campaign.world!;
    const rng = bindRng(campaign);
    for (let hour = 0; hour < 60 && !world.intruders.some((i) => i.everSeen); hour++) advance(world, rng, 3600);
    if (world.intruders.some((i) => i.everSeen) || world.tally.escaped > 0) seen++;
    assert.ok(world.time > world.started);
  }
  assert.ok(seen >= 5, `something shows up in the first days: ${seen} campaigns of 6`);
});

test('radar: a contact inside its reach is found, one that flies out is lost, one beyond is never seen', () => {
  const { world, rng } = fresh();
  const near = intruderAt(world, 'barge', here(world).lon + 5, here(world).lat, false);
  near.route = [{ lon: 100, lat: 46 }]; // heading east, out of range in a few hours
  const far = intruderAt(world, 'barge', -100, 40, false);
  far.route = [{ lon: -90, lat: 40 }, { lon: -100, lat: 40 }, { lon: -90, lat: 40 }];
  const found = runUntil(world, rng, 'detected', 3);
  assert.equal(found?.intruderId, near.id);
  assert.ok(near.detected && near.everSeen);
  const lost = runUntil(world, rng, 'contactLost', 12);
  assert.equal(lost?.intruderId, near.id);
  assert.ok(!near.detected);
  assert.ok(!far.everSeen, 'the other side of the world is out of sight');
});

test('a fighter flies to its target and brings it to battle; nothing else moves meanwhile', () => {
  const { world, rng } = fresh();
  const intruder = intruderAt(world, 'dart', here(world).lon + 8, here(world).lat + 3);
  assert.equal(dispatch(world, 3, { kind: 'intruder', id: intruder.id }), 'Only a fighter can intercept');
  assert.equal(dispatch(world, 1, { kind: 'intruder', id: intruder.id }), null);
  const engaged = runUntil(world, rng, 'engage', 6);
  assert.deepEqual([engaged?.craftId, engaged?.intruderId], [1, intruder.id]);
  const fight = world.dogfights[0]!;
  assert.ok(distanceKm(craftById(world, 1)!, intruder) <= AIR.engage + 1);
  assert.deepEqual([fight.distance, fight.stance], [AIR.standoff, 'standoff']);
  const frozen = world.time;
  assert.deepEqual(advance(world, rng, 3600), []);
  assert.equal(world.time, frozen, 'the clock waits for the fight');
});

test('an interception: stance sets the gap, and the gap decides who can fire', () => {
  const setUp = (kind: Intruder['kind'], seed = 3) => {
    const { world, rng } = fresh(seed);
    const intruder = intruderAt(world, kind, here(world).lon + 3, here(world).lat);
    dispatch(world, 1, { kind: 'intruder', id: intruder.id });
    runUntil(world, rng, 'engage', 4);
    return { world, rng, intruder, craft: craftById(world, 1)!, fight: world.dogfights[0]! };
  };

  // standing off, nobody reaches anybody
  let s = setUp('barge');
  assert.deepEqual(stepDogfight(s.world, s.rng, 60).filter((e) => e.type === 'shot'), []);
  assert.equal(s.craft.hull, CRAFT.kestrel.hull);

  // cautious against a barge: the missiles reach it, and it cannot reach back
  s.fight.stance = 'cautious';
  assert.ok(wantedGap(s.world, s.fight) > INTRUDERS.barge.weapon.range);
  const shots = stepDogfight(s.world, s.rng, 80).filter((e) => e.type === 'shot');
  assert.ok(shots.length >= 3 && shots.every((e) => e.type === 'shot' && e.by === 'craft' && e.weapon === 'AMRAAM'));
  assert.equal(s.craft.hull, CRAFT.kestrel.hull, 'not a scratch');
  assert.ok(s.intruder.hull < INTRUDERS.barge.hull, 'and at least one of four missiles found it');
  assert.equal(s.craft.ammo[1], 0);
  assert.equal(wantedGap(s.world, s.fight), AIR.standoff, 'with the missiles gone, a cautious pilot holds off');

  // aggressive against a barge: inside its reach, and it shows
  s.fight.stance = 'aggressive';
  stepDogfight(s.world, s.rng, 40);
  assert.ok(s.craft.hull < CRAFT.kestrel.hull);
  s.fight.stance = 'disengage';
  for (let n = 0; n < 200 && !s.fight.result; n++) stepDogfight(s.world, s.rng, 1);
  assert.ok(s.fight.result === 'brokenOff' || s.fight.result === 'craftLost');

  // a weapon told to hold does not fire
  s = setUp('dart');
  s.fight.stance = 'cautious';
  s.fight.craft[0]!.holdFire[1] = true;
  assert.deepEqual(stepDogfight(s.world, s.rng, 60).filter((e) => e.type === 'shot'), []);

  // standard closes to the shortest weapon's reach, as aggressive does, but fires at an ordinary rate
  s = setUp('barge');
  assert.ok(wantedGap(s.world, s.fight, 'standard') < AIR_WEAPONS.cannon.range);
  assert.equal(wantedGap(s.world, s.fight, 'standard'), wantedGap(s.world, s.fight, 'aggressive'));
});

test('a second fighter joins the first in its fight, and a fight can be put away while the clock runs', () => {
  const { world, rng } = fresh(3);
  const intruder = intruderAt(world, 'barge', here(world).lon + 3, here(world).lat);
  dispatch(world, 1, { kind: 'intruder', id: intruder.id });
  dispatch(world, 2, { kind: 'intruder', id: intruder.id });
  runUntil(world, rng, 'engage', 4);
  const fight = world.dogfights[0]!;
  if (fight.craft.length < 2) {
    minimise(world, fight, true);
    runUntil(world, rng, 'engage', 4);
  }
  assert.equal(world.dogfights.length, 1, 'one fight with that contact');
  assert.deepEqual(world.dogfights[0]!.craft.map((c) => c.id).sort(), [1, 2]);
  // put away: the clock runs, and the fighters stay with it, out of reach
  minimise(world, fight, true);
  const at = { lon: intruder.lon, lat: intruder.lat };
  advance(world, rng, 1800);
  assert.ok(distanceKm(at, intruder) > 10, 'the contact has moved on');
  assert.ok(distanceKm(craftById(world, 1)!, intruder) <= AIR.standoff + 1, 'and the fighters with it');
  assert.equal(fight.result, null);
  minimise(world, fight, false);
  const frozen = world.time;
  advance(world, rng, 600);
  assert.equal(world.time, frozen, 'back on screen, it stops the clock again');
});

test('a kill over land leaves a wreck to walk up to; over the sea it leaves nothing', () => {
  const finish = (lon: number, lat: number) => {
    const { world, rng } = fresh();
    const intruder = intruderAt(world, 'dart', here(world).lon + 3, here(world).lat);
    dispatch(world, 1, { kind: 'intruder', id: intruder.id });
    runUntil(world, rng, 'engage', 4);
    Object.assign(intruder, { lon, lat, hull: 1 });
    const fight = world.dogfights[0]!;
    fight.stance = 'aggressive';
    fight.craft[0]!.holdFire[1] = true; // guns only: a missile would leave nothing to find
    for (let n = 0; n < 400 && !fight.result; n++) stepDogfight(world, rng, 1);
    const result = fight.result;
    const site = concludeDogfight(world, rng);
    return { world, result, site };
  };
  const land = finish(2.5, 47);
  assert.equal(land.result, 'downed');
  assert.ok(land.site && land.site.known && land.site.cause === 'crash' && land.world.sites.includes(land.site));
  assert.deepEqual([land.world.intruders.length, land.world.dogfights, land.world.tally.downed], [0, [], 1]);
  assert.equal(craftById(land.world, 1)!.status, 'returning');
  assert.ok(land.world.regions.find((r) => r.id === 'weu')!.mood > 0, 'the region it fell in is pleased');
  const sea = finish(-30, 45);
  assert.equal(sea.result, 'destroyed');
  assert.deepEqual([sea.site, sea.world.sites.length], [null, 0]);
});

test('a craft that runs low on fuel turns for home, and is refitted there', () => {
  const { world, rng } = fresh();
  // a wreck on the far side of the world: further than the transport can go and come back from
  const site = siteAt(world, 175, -41);
  site.expires = world.time + 100 * HOUR;
  assert.ok(distanceKm(here(world), site) > 18_000);
  dispatch(world, 3, { kind: 'site', id: site.id });
  const craft = craftById(world, 3)!;
  const low = runUntil(world, rng, 'lowFuel', 16);
  assert.equal(low?.craftId, 3);
  assert.deepEqual([craft.status, craft.target], ['returning', null]);
  assert.ok(runUntil(world, rng, 'home', 16));
  assert.equal(craft.status, 'refuelling');
  assert.ok(craft.fuel > 0, 'it got back with something in the tanks');
  assert.ok(runUntil(world, rng, 'ready', 4));
  assert.deepEqual([craft.status, craft.fuel, craft.hull], ['ready', CRAFT.heron.fuel, CRAFT.heron.hull]);
  // a fighter whose contact goes off the screens makes for where it was last seen, and patrols there
  const far = intruderAt(world, 'barge', 140, 35);
  dispatch(world, 1, { kind: 'intruder', id: far.id });
  assert.equal(runUntil(world, rng, 'targetLost', 2)?.craftId, 1);
  const chaser = craftById(world, 1)!;
  assert.ok(chaser.target?.kind === 'point' && chaser.target.quarry === far.id);
  assert.equal(patrolHere(world, 1), null);
  assert.equal(chaser.status, 'patrol');
  recall(world, 1);
  assert.equal(chaser.status, 'returning');
  const near = intruderAt(world, 'barge', here(world).lon + 20, here(world).lat);
  dispatch(world, 2, { kind: 'intruder', id: near.id });
  advance(world, rng, 600);
  recall(world, 2);
  assert.equal(craftById(world, 2)!.status, 'returning');
});

test('a barge lands, sits a while, and leaves with what it came for unless someone goes there', () => {
  const { world, rng } = fresh();
  const barge = intruderAt(world, 'barge', 14, 49);
  barge.route = [{ lon: 15, lat: 49.5 }];
  const landed = runUntil(world, rng, 'landed', 2);
  assert.ok(landed);
  const site = world.sites.find((s) => s.id === landed.siteId)!;
  assert.deepEqual([site.cause, site.known, site.intruderId, barge.state], ['landing', true, barge.id, 'landed']);
  assert.deepEqual(crewAt(site), { warders: 3, skitters: 4, drifters: 0 });
  assert.ok(runUntil(world, rng, 'tookOff', 12));
  assert.deepEqual([world.sites.length, barge.state], [0, 'leaving']);
  const mood = (): number => world.regions.find((r) => r.id === barge.region)!.mood;
  assert.equal(mood(), 0);
  assert.ok(runUntil(world, rng, 'left', 6));
  assert.ok(mood() < 0, 'and the region minds');
  assert.equal(world.intruders.length, 0);
});

test('a transport takes the squad to a wreck; the mission there is theirs, and its result comes home with them', () => {
  const { campaign, world, rng } = fresh();
  const site = siteAt(world, 2.5, 44.5);
  assert.equal(dispatch(world, 1, { kind: 'site', id: site.id }), 'Only a transport can carry a squad');
  assert.equal(dispatch(world, 3, { kind: 'site', id: site.id }), null);
  const arrived = runUntil(world, rng, 'arrived', 4);
  assert.deepEqual([arrived?.craftId, arrived?.siteId, craftById(world, 3)!.status], [3, site.id, 'onStation']);

  const squad = squadFor(world);
  const mission = beginAssault(campaign, 3);
  assert.ok(typeof mission !== 'string');
  assert.equal(campaign.mission, mission);
  const sent = mission.units.filter((u) => u.faction === 'squad');
  assert.deepEqual(sent.map((u) => u.soldierId), squad.map((s) => s.id));
  assert.deepEqual(sent.map((u) => [u.name, u.health]), squad.map((s) => [s.name, s.health]));
  assert.deepEqual(mission.units.filter((u) => u.faction === 'hostile').map((u) => u.kind).sort(), ['skitter', 'skitter', 'warder']);
  assert.ok(battleOf(campaign), 'and it can be played');
  assert.deepEqual(advance(world, rng, 3600), [], 'the world waits while the squad is on the ground');

  // it goes well, at a price
  sent[0]!.health = 0;
  sent[1]!.health = 5;
  sent[2]!.kills = 3;
  mission.objectives.find((o) => o.id === 'core')!.done = true;
  mission.outcome = 'won';
  const report = endAssault(campaign)!;
  assert.deepEqual([report.outcome, report.lost, report.hurt, report.kills], ['won', [squad[0]!.name], [squad[1]!.name], 3]);
  assert.ok(world.monthly.missions !== 0 && world.monthly.unit.weu === 1, 'the mission counts in the month, for the region it was in');
  assert.deepEqual([report.alloys, report.cores], [INTRUDERS.dart.alloys, 1]);
  assert.deepEqual([squad[0]!.alive, squad[1]!.health, squad[2]!.kills, squad[3]!.missions], [false, 5, 3, 1]);
  assert.deepEqual([campaign.mission, world.away, world.sites.length, craftById(world, 3)!.status], [null, null, 0, 'returning']);
  assert.deepEqual([here(world).stores.alloys, here(world).stores.cores, world.tally.won], [INTRUDERS.dart.alloys, 1, 1]);
  assert.deepEqual(report.bodies, [0, 0, 0], 'nothing was killed, so nothing is brought back for the laboratories');
  assert.ok(!squadFor(world).some((s) => s.id === squad[0]!.id), 'the dead do not go out again');
  assert.equal(squadFor(world).length, squad.length - 1, 'and nobody takes their place until someone is picked');
});

test('a squad that pulls out comes home, and the wreck stays where it is', () => {
  const { campaign, world, rng } = fresh();
  const site = siteAt(world, 2.5, 44.5);
  dispatch(world, 3, { kind: 'site', id: site.id });
  runUntil(world, rng, 'arrived', 4);
  const mission = beginAssault(campaign, 3);
  assert.ok(typeof mission !== 'string');
  mission.outcome = 'withdrawn';
  const report = endAssault(campaign)!;
  assert.deepEqual([report.outcome, report.lost, world.sites.length, world.soldiers.every((s) => s.alive)], ['withdrawn', [], 1, true]);
  // and a wreck nobody goes to is gone in a couple of days
  assert.ok(runUntil(world, rng, 'siteGone', 60));
  assert.equal(world.sites.length, 0);
});

test('at the end of the month the regions pay by how it went, and the base takes its pay, upkeep and leases', () => {
  const { world, rng } = fresh();
  here(world).manual = ['shelves', 'labs', 'rota']; // nothing bought but by hand
  const before = Object.fromEntries(world.regions.map((r) => [r.id, r.funding]));
  world.regions.find((r) => r.id === 'weu')!.mood = 10;
  world.regions.find((r) => r.id === 'afr')!.mood = -10;
  const funds = world.funds;
  const costs = monthlyCosts(world);
  let month: Extract<WorldEvent, { type: 'month' }> | undefined;
  const seen: WorldEvent['type'][] = [];
  for (let day = 0; day < 33 && !month; day++) {
    for (const event of advance(world, rng, 86_400)) {
      seen.push(event.type);
      if (event.type === 'month') month = event;
    }
  }
  assert.ok(month, 'January ends');
  const report = month.report;
  assert.equal(report.title, 'January 2031');
  const now = Object.fromEntries(world.regions.map((r) => [r.id, r.funding]));
  const plain = (name: string): boolean => report.lines.find((l) => l.region === name)!.note === '';
  if (plain('Western Europe')) assert.ok(now.weu! > before.weu!);
  if (plain('Africa south of the Sahara')) assert.ok(now.afr! < before.afr!);
  if (plain('North America')) assert.equal(now.nam, before.nam);
  assert.equal(report.income, world.regions.reduce((sum, r) => sum + r.funding, 0));
  assert.ok(world.regions.every((r) => r.mood === 0), 'a clean slate for February');
  assert.deepEqual([report.salaries, report.upkeep, report.leases], [costs.salaries, costs.upkeep, costs.leases]);
  assert.equal(costs.leases, 2 * CRAFT.kestrel.monthly + CRAFT.heron.monthly);
  assert.equal(world.funds, funds + report.income - costs.salaries - costs.upkeep - costs.leases - report.ledger.fuel);
  assert.ok(report.income > costs.salaries + costs.upkeep + costs.leases, 'a unit that does nothing new can pay its way');
  assert.equal(report.rating, 0, 'a quiet month rates nothing either way');
  assert.match(report.verdict, /without comment/);
  assert.deepEqual(world.history.map((h) => h.title), ['January 2031']);
  assert.ok(!seen.includes('campaign') && world.outcome === null);
});

test('a region the others have too strong a hold on makes its deal with them, and stops paying', () => {
  const { world, rng } = fresh();
  const region = world.regions.find((r) => r.id === 'afr')!;
  region.infiltration = 12;
  let pact = false;
  for (let day = 0; day < 33 && !pact; day++) pact = advance(world, rng, 86_400).some((e) => e.type === 'pact' && e.region === 'afr');
  assert.ok(pact);
  assert.deepEqual([region.withdrawn, region.funding], [true, 0]);
});

test('a campaign saved in mid-flight comes back as it was and goes on the same way', () => {
  const run = (campaign: Campaign): string => {
    const world = campaign.world!;
    const rng = bindRng(campaign);
    for (let hour = 0; hour < 24 * 6; hour++) {
      for (const event of advance(world, rng, 3600)) {
        if (event.type === 'detected') dispatch(world, 1, { kind: 'intruder', id: event.intruderId });
        if (event.type === 'engage') {
          const fight = world.dogfights.find((f) => !f.minimised)!;
          fight.stance = 'aggressive';
          while (!fight.result) stepDogfight(world, rng, 1, fight);
          concludeDogfight(world, rng, fight);
        }
      }
    }
    return JSON.stringify(campaign);
  };
  const campaign = newCampaign(21);
  const rng = bindRng(campaign);
  for (let hour = 0; hour < 30; hour++) advance(campaign.world!, rng, 3600);
  const file = deserialize(serialize(campaign, null, 99));
  assert.deepEqual(file?.game, campaign);
  assert.equal(run(file!.game), run(campaign));
});

test('a fighter\'s bays: changed at the base, from the shelves, and filled again from them while it is rearmed', () => {
  const { world, rng } = fresh();
  const craft = craftById(world, 1)!;
  assert.deepEqual([craft.weapons, craft.ammo], [['cannon', 'amraam'], [120, 4]]);
  const missiles = here(world).stores.amraamMissile ?? 0;
  assert.equal(armBay(world, 1, 1, 'amraam'), null, 'the same weapon: nothing to do');
  assert.equal(armBay(world, 1, 1, 'sidewinder'), null);
  assert.deepEqual([craft.weapons[1], craft.ammo[1], craft.status], ['sidewinder', 0, 'rearming']);
  assert.deepEqual([here(world).stores.amraam, here(world).stores.amraamMissile, here(world).stores.sidewinder], [1, missiles + 4, 0], 'the old one and its missiles are back on the shelves');
  const spare = here(world).stores.sidewinderMissile ?? 0;
  assert.ok(runUntil(world, rng, 'ready', 2));
  assert.equal(craft.ammo[1], Math.min(AIR_WEAPONS.sidewinder.rounds, spare), 'and the new one is loaded from them, as far as they go');
  assert.equal(here(world).stores.sidewinderMissile ?? 0, Math.max(0, spare - AIR_WEAPONS.sidewinder.rounds));
  assert.equal(armBay(world, 1, 0, 'sidewinder'), 'No AIM-9X Sidewinder on the shelves: buy one');
  assert.equal(armBay(world, 3, 0, 'cannon'), 'No such bay', 'a transport has none');
});

test('a weapon changed while a fighter is under repair is loaded once the repairs are done, which are paid for once', () => {
  const { world, rng } = fresh();
  const craft = craftById(world, 1)!;
  here(world).stores.sidewinder = 1;
  here(world).stores.sidewinderMissile = 4;
  const paid = world.ledger.repairs;
  Object.assign(craft, { hull: 40, status: 'rearming', readyAt: world.time });
  advance(world, rng, 60);
  assert.equal(craft.status, 'repairs');
  assert.equal(world.ledger.repairs, paid + 30, 'sixty points of hull, paid for as the repairs begin');
  assert.equal(armBay(world, 1, 1, 'sidewinder'), null);
  assert.equal(craft.status, 'repairs', 'the repairs go on');
  assert.ok(runUntil(world, rng, 'ready', 8));
  assert.deepEqual([craft.hull, craft.weapons[1], craft.ammo[1]], [CRAFT.kestrel.hull, 'sidewinder', 4], 'mended, and the new one loaded');
  assert.equal(world.ledger.repairs, paid + 30, 'and paid for once');
});

test('a fighter that came back ready with a bay short is rearmed once missiles for it are on the shelves', () => {
  const { world, rng } = fresh();
  const craft = craftById(world, 1)!;
  here(world).stores.amraamMissile = 0;
  craft.ammo[1] = 0;
  advance(world, rng, 600);
  assert.equal(craft.status, 'ready', 'nothing to load it with: it waits, ready, its bay empty');
  assert.equal(buy(world, 'amraamMissile'), null);
  assert.equal(buy(world, 'amraamMissile'), null);
  const arrived = runUntil(world, rng, 'goods', 60);
  assert.ok(arrived);
  advance(world, rng, 60);
  assert.equal(craft.status, 'rearming', 'they have come: it is rearmed');
  assert.ok(runUntil(world, rng, 'ready', 2));
  assert.deepEqual([craft.ammo[1], here(world).stores.amraamMissile], [2, 0], 'with what there was');
});

test('radars add up: the chance of picking a contact up grows with every radar that reaches it', () => {
  const { world } = fresh();
  const contact = intruderAt(world, 'dart', here(world).lon + 20, here(world).lat, false);
  const one = detectChance(world, contact);
  here(world).facilities.push({ id: 900, kind: 'radar', x: 0, y: 2, doneAt: 0 });
  const two = detectChance(world, contact);
  assert.ok(one > 0 && two > one && two < 1);
  assert.ok(Math.abs(two - (1 - (1 - one) ** 2)) < 1e-9);
  const far = intruderAt(world, 'dart', here(world).lon + 60, here(world).lat, false);
  assert.equal(detectChance(world, far), 0, 'beyond every radar');
});

test('a fight put away ends by itself when its contact lands; the month\'s rating counts what happened', () => {
  const { world, rng } = fresh(3);
  const barge = intruderAt(world, 'barge', here(world).lon + 3, here(world).lat);
  barge.errand = 'harvest';
  barge.route = [{ lon: here(world).lon + 6, lat: here(world).lat + 1 }];
  dispatch(world, 1, { kind: 'intruder', id: barge.id });
  runUntil(world, rng, 'engage', 4);
  minimise(world, world.dogfights[0]!, true);
  const ended = runUntil(world, rng, 'fightEnded', 4);
  assert.equal(ended?.why, 'landed');
  assert.deepEqual([world.dogfights, craftById(world, 1)!.status], [[], 'out']);
  world.monthly.downed = 2;
  world.monthly.research = 1;
  world.monthly.activity = { weu: 3 };
  assert.deepEqual(ratingParts(world).map((p) => p.points), [50, 0, 15, -18]);
});

test('a world saved before bays, parallel research, the ledger and more bases is completed when it is read', () => {
  const { campaign } = fresh();
  const old = JSON.parse(JSON.stringify(campaign));
  const w = old.world;
  // one base, its fields on the world itself, as saves had it
  const b = w.bases[0];
  w.base = { name: b.name, lon: b.lon, lat: b.lat, radar: b.radar, detect: b.detect };
  for (const key of ['facilities', 'staff', 'stores', 'hold', 'arrivals', 'exposure']) w[key] = b[key];
  delete w.bases;
  delete w.here;
  for (const s of [...w.soldiers, ...w.craft]) delete s.base;
  w.dogfight = null;
  delete w.dogfights;
  w.research = { done: [], queue: ['beam', 'alloy'], progress: 30 };
  w.workshop = { queue: ['beamer', 'beamer'], progress: 10 };
  w.craft = w.craft.map((c: Record<string, unknown>) => ({ ...c, weapons: undefined, lastSeen: undefined, ammo: [100, 3], status: 'refit' }));
  w.regions = w.regions.map((r: Record<string, unknown>) => ({ id: r.id, funding: r.funding, mood: 0 }));
  w.facilities.push({ id: 900, kind: 'infirmary', x: 0, y: 2, doneAt: 0 });
  delete w.ledger;
  delete w.monthly;
  delete w.history;
  const funds = w.funds;
  const back = deserialize(JSON.stringify({ version: 5, savedAt: 1, game: old, view: null }))!.game.world!;
  const base = back.bases[0]!;
  assert.deepEqual([back.bases.length, back.here, base.name], [1, base.id, 'Area 1207']);
  assert.ok(back.soldiers.every((s) => s.base === base.id) && back.craft.every((c) => c.base === base.id));
  assert.deepEqual(back.dogfights, []);
  assert.deepEqual(base.research.map((p) => [p.id, p.progress]), [['beam', 30], ['alloy', 0]]);
  assert.deepEqual(base.jobs.map((j) => [j.id, j.quantity, j.paid]), [['beamer', 2, true]]);
  assert.equal(back.funds, funds + 80, 'the second carbine, paid for on the old list, is paid back');
  assert.deepEqual(back.craft[0]!.weapons, ['cannon', 'amraam']);
  assert.deepEqual([back.craft[0]!.ammo, back.craft[0]!.status], [[100, 3], 'repairs']);
  assert.ok(back.regions.every((r) => r.infiltration === 0 && !r.withdrawn));
  assert.equal(base.facilities.at(-1)!.kind, 'quarters');
  assert.deepEqual(back.history, []);
  assert.equal('facilities' in back, false, 'and nothing left of the old fields');
});
