/* Quick mode. The chores a base sees to by itself (the shelves, the laboratories, the rota of the squad), and what keeps a
 * mission moving: hostiles who come looking, and going on watch. */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Campaign, World } from '../src/state/types.ts';
import { type Rng, bindRng } from '../src/state/rng.ts';
import { deserialize, hasSave, loadGame, saveGame, serialize, useSavesOf } from '../src/state/save.ts';
import { checkOutcome, hostilesOf, openBattle, overwatch, squadOf } from '../src/engine/actions.ts';
import { endTurn } from '../src/engine/ai.ts';
import { claimed, release } from '../src/engine/base.ts';
import { beginAssault, newCampaign } from '../src/engine/campaign.ts';
import { onWatch } from '../src/engine/combat.ts';
import { here, soldiersAt } from '../src/engine/here.ts';
import { missionFor, newGame, recovery, recruit, summarize } from '../src/engine/mission.ts';
import { FLOAT, pursue, replaceFallen, restock, rotate, setAuto, staffLabs, wanted } from '../src/engine/stewards.ts';
import { freeScientists } from '../src/engine/tech.ts';
import { advance } from '../src/engine/world.ts';

function fresh(seed = 5): { campaign: Campaign; world: World; rng: Rng } {
  const campaign = newCampaign(seed, { quick: true });
  const world = campaign.world!;
  world.nextRaid = Infinity;
  return { campaign, world, rng: bindRng(campaign) };
}

function pass(world: World, rng: Rng, hours: number): void {
  for (let n = 0; n < hours * 4; n++) advance(world, rng, 900);
}

/** Two more operatives, on no squad. */
function reserves(world: World, rng: Rng): number[] {
  return [0, 1].map(() => {
    const s = recruit(rng, world.nextId++, new Set(world.soldiers.map((x) => x.name.split(' ').pop()!)));
    world.soldiers.push(s);
    return s.id;
  });
}

test('the shelves: what the kits are short of is ordered once, and arrives', () => {
  const { world, rng } = fresh();
  assert.deepEqual(wanted(world), {}, 'the first shelves are full enough');
  here(world).stores.grenade = 0;
  const need = claimed(world).grenade!;
  assert.deepEqual(wanted(world), { grenade: need });
  assert.deepEqual(restock(world), { grenade: need });
  assert.deepEqual(restock(world), {}, 'what is on its way is not ordered again');
  pass(world, rng, 50);
  assert.equal(here(world).stores.grenade, need);
});

test('the shelves: missiles too, and the funds are never taken below the float', () => {
  const { world } = fresh();
  here(world).stores.amraamMissile = 0;
  assert.equal(wanted(world).amraamMissile, 4, 'one full load kept');
  world.funds = FLOAT + 20;
  assert.deepEqual(restock(world), { amraamMissile: 1 });
  assert.ok(world.funds >= FLOAT);
});

test('the laboratories: nobody idle, the shortest project first, and a project chosen by hand goes first', () => {
  const { world } = fresh();
  const all = here(world).staff.scientists;
  here(world).stores.skitter = 1;
  assert.equal(staffLabs(world), 'skitter');
  assert.deepEqual([freeScientists(world), here(world).research[0]!.scientists], [0, all]);
  here(world).research[0]!.progress = 100;
  assert.equal(pursue(world, 'beam'), null);
  assert.deepEqual(here(world).research.map((p) => [p.id, p.scientists, p.progress]), [['skitter', 0, 100], ['beam', all, 0]]);
  here(world).research.pop();
  assert.equal(staffLabs(world), null, 'the one put aside is taken up again');
  assert.equal(here(world).research[0]!.scientists, all);
  assert.equal(release(world, 'scientist'), null, 'one of them can still be let go');
  assert.deepEqual([here(world).staff.scientists, here(world).research[0]!.scientists], [all - 1, all - 1]);
});

test('the rota: the wounded make way for someone fit, and have their seat back when they have mended', () => {
  const { world, rng } = fresh();
  const [first] = reserves(world, rng);
  const hurt = soldiersAt(world).find((s) => s.squad)!;
  const size = soldiersAt(world).filter((s) => s.squad).length;
  hurt.health = 5;
  const [change] = rotate(world);
  assert.equal(change!.resting, hurt);
  assert.deepEqual([hurt.squad, change!.standIn.squad, soldiersAt(world).filter((s) => s.squad).length], [false, true, size]);
  assert.ok(change!.standIn.id >= first!);
  assert.deepEqual(rotate(world), [], 'and only once');
  hurt.health = hurt.stats.health;
  assert.equal(rotate(world)[0]!.back, true);
  assert.deepEqual([hurt.squad, change!.standIn.squad], [true, false]);
});

test('the rota: nobody is swapped with a transport away, or with nobody fit to stand in; the fallen are replaced', () => {
  const { world, rng } = fresh();
  const hurt = soldiersAt(world).find((s) => s.squad)!;
  hurt.health = 5;
  assert.deepEqual(rotate(world), [], 'no reserve');
  assert.equal(hurt.squad, true);
  reserves(world, rng);
  const heron = world.craft.find((c) => c.kind === 'heron')!;
  heron.status = 'out';
  assert.deepEqual(rotate(world), []);
  hurt.squad = false;
  hurt.alive = false;
  assert.equal(replaceFallen(world, hurt, heron)?.craft, heron.id);
});

test('left to the player, no chore is done', () => {
  const { world, rng } = fresh();
  reserves(world, rng);
  for (const s of ['shelves', 'labs', 'rota'] as const) setAuto(here(world), s, false);
  here(world).stores.grenade = 0;
  const hurt = soldiersAt(world).find((s) => s.squad)!;
  hurt.health = 1;
  pass(world, rng, 3);
  assert.deepEqual([here(world).arrivals.length, here(world).research.length, hurt.squad], [0, 0, true]);
  setAuto(here(world), 'labs', true);
  pass(world, rng, 2);
  assert.equal(here(world).research.length, 1);
});

test('after two rounds with no contact, every hostile leaves its post and comes for the squad', () => {
  const battle = openBattle(newGame(3, true));
  const { mission } = battle.game;
  mission.quiet = 1;
  // nobody moves, so that nobody comes into view
  for (const h of hostilesOf(mission)) h.stats.timeUnits = h.tu = 0;
  assert.equal(battle.spotted.size, 0);
  const events = [...endTurn(battle)].flatMap((b) => b.events);
  assert.equal(events.filter((e) => e.type === 'hunt').length, 1);
  assert.ok(hostilesOf(mission).every((h) => h.post === null));
  assert.equal(Object.keys(mission.lastKnown).length, squadOf(mission).length);
});

test('on watch: a snap shot kept back, fire no longer held, done for the turn; not without the time for it', () => {
  const battle = openBattle(newGame(3, true));
  const [unit, other] = squadOf(battle.game.mission);
  unit!.holdFire = true;
  assert.ok(!overwatch(battle, unit!).some((e) => e.type === 'denied'));
  assert.deepEqual([unit!.reserve, unit!.done, unit!.holdFire, onWatch(unit!)], ['snap', true, undefined, true]);
  other!.tu = 1;
  assert.equal(overwatch(battle, other!)[0]?.type, 'denied');
  assert.equal(other!.done, false);
});

test('the last of them down wins, and their power source comes home whether it was found or not', () => {
  const site = { craft: { kind: 'dart', landed: true } } as const;
  const end = (found: boolean) => {
    const base = newGame(3, true).mission;
    const loads = squadOf(base).map((_, id) => ({ soldier: recruit(bindRng(newCampaign(id)), id, new Set()), kit: { hands: [null, null] as [null, null], belt: [], pack: [] }, vest: 'field' as const }));
    const { mission, rng } = missionFor(7, loads, { warders: 1, skitters: 1 }, { site, quick: true });
    const core = mission.objectives.find((o) => o.id === 'core')!;
    assert.match(core.text, /^Bonus/);
    core.done = found;
    for (const h of hostilesOf(mission)) h.health = 0;
    checkOutcome(openBattle({ version: 5, rng, mission }));
    const points = summarize(mission).lines.find((l) => l.label === 'Power source found in the fight')?.points ?? 0;
    return [mission.outcome, recovery(mission).cores, points];
  };
  assert.deepEqual(end(false), ['won', 1, 0]);
  assert.deepEqual(end(true), ['won', 1, 25]);
});

test('the classic game has none of it: no chores, nobody comes looking', () => {
  const world = newCampaign(5).world!;
  assert.deepEqual([world.quick, here(world).auto], [undefined, undefined]);
  const battle = openBattle(newGame(3));
  const { mission } = battle.game;
  for (const h of hostilesOf(mission)) h.stats.timeUnits = h.tu = 0;
  const events = [0, 1, 2, 3].flatMap(() => [...endTurn(battle)].flatMap((b) => b.events));
  assert.ok(!events.some((e) => e.type === 'hunt'));
  assert.deepEqual([mission.quick, mission.quiet], [undefined, undefined]);
});

test('the mode goes with the campaign: into its missions, and through a save', () => {
  const { campaign, world } = fresh();
  assert.equal(deserialize(serialize(campaign, null))!.game.world!.quick, true);
  const heron = world.craft.find((c) => c.kind === 'heron')!;
  world.sites.push({ id: 900, kind: 'dart', cause: 'crash', lon: 7, lat: 46, region: 'weu', expires: Infinity, seed: 4, intruderId: null, known: true });
  Object.assign(heron, { status: 'onStation', lon: 7, lat: 46, target: { kind: 'site', id: 900 } });
  const mission = beginAssault(campaign, heron.id);
  assert.equal(typeof mission === 'string' ? mission : mission.quick, true);
});

test('each mode has its own saves', () => {
  const kept = new Map<string, string>();
  const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) },
  });
  try {
    useSavesOf('classic');
    saveGame(newCampaign(1), null);
    useSavesOf('quick');
    assert.equal(hasSave(), false);
    saveGame(newCampaign(2, { quick: true }), null);
    assert.equal(loadGame()!.game.world!.quick, true);
    useSavesOf('classic');
    assert.equal(loadGame()!.game.world!.quick, undefined);
    assert.ok(kept.has('area-1207.save') && kept.has('area-1207.quick.save'));
  } finally {
    useSavesOf('classic');
    if (before) Object.defineProperty(globalThis, 'localStorage', before);
    else delete (globalThis as { localStorage?: unknown }).localStorage;
  }
});
