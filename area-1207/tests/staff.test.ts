/* Tests for the scientists and engineers as people: a name each, kept in step with the numbers the rules go by,
 * through hiring, letting go, putting people on projects and jobs and taking them off, moving one by name, and
 * sending one to another base; and the people who were not touched keep what they were on. */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { World } from '../src/state/types.ts';
import { type Rng, bindRng } from '../src/state/rng.ts';
import { release, transfer } from '../src/engine/base.ts';
import { newCampaign } from '../src/engine/campaign.ts';
import { benches, crew, moveStaff } from '../src/engine/staff.ts';
import { setScientists, startProject } from '../src/engine/tech.ts';
import { advance } from '../src/engine/world.ts';
import { here } from '../src/engine/here.ts';

const HOUR = 3_600_000;

function fresh(): { world: World; rng: Rng } {
  const campaign = newCampaign(5);
  const world = campaign.world!;
  world.nextRaid = Infinity;
  return { world, rng: bindRng(campaign) };
}

const onOf = (world: World): (string | null)[] => crew(world, 'scientist').map((p) => p.on);

test('each scientist has a name, and is on what the numbers say', () => {
  const { world } = fresh();
  const people = crew(world, 'scientist');
  assert.equal(people.length, 4);
  assert.equal(new Set(people.map((p) => p.name.split(' ').pop())).size, 4, 'no two surnames alike');
  assert.deepEqual(crew(world, 'scientist').map((p) => p.name), people.map((p) => p.name), 'the same people when asked again');

  assert.equal(startProject(world, 'beam', 3), null);
  assert.deepEqual(onOf(world), ['beam', 'beam', 'beam', null]);
  assert.deepEqual(benches(world, 'scientist'), ['on', 'on', 'on', 'free']);

  // a second project takes the free one; one taken off the first is the last of those on it
  assert.equal(startProject(world, 'sensor', 1), null);
  assert.deepEqual(onOf(world), ['beam', 'beam', 'beam', 'sensor']);
  setScientists(world, 'beam', 2);
  assert.deepEqual(onOf(world), ['beam', 'beam', null, 'sensor']);
});

test('one can be moved by name, and the numbers go with them; the others stay where they were', () => {
  const { world } = fresh();
  startProject(world, 'beam', 2);
  startProject(world, 'sensor', 1);
  const before = crew(world, 'scientist').map((p) => p.name);
  // the first, from beam weapons to the motion sensor
  assert.equal(moveStaff(world, 'scientist', 0, 'sensor'), null);
  assert.deepEqual(onOf(world), ['sensor', 'beam', 'sensor', null]);
  assert.deepEqual(here(world).research.map((p) => [p.id, p.scientists]), [['beam', 1], ['sensor', 2]]);
  assert.deepEqual(crew(world, 'scientist').map((p) => p.name), before);
  // and off everything
  assert.equal(moveStaff(world, 'scientist', 2, null), null);
  assert.deepEqual(here(world).research.map((p) => p.scientists), [1, 1]);
  assert.equal(moveStaff(world, 'scientist', 1, 'nothing'), 'No such project in hand');

  // with more scientists than benches, those beyond the benches have nowhere to work
  here(world).staff.scientists = 12;
  assert.deepEqual(benches(world, 'scientist').filter((b) => b === 'none').length, 2);
  for (let k = 0; k < 8; k++) assert.equal(moveStaff(world, 'scientist', 4 + k, 'beam'), null);
  assert.match(moveStaff(world, 'scientist', 2, 'beam') ?? '', /No bench for them: build another laboratory/);
});

test('hiring, letting go and sending away keep the names in step', () => {
  const { world, rng } = fresh();
  here(world).jobs.push({ id: 'sensor', engineers: 2, quantity: 1, made: 0, progress: 0, paid: true });
  const engineers = crew(world, 'engineer');
  assert.deepEqual(engineers.map((p) => p.on), ['sensor#0', 'sensor#0', null, null]);

  // the one let go is a free one, the last on the list
  const last = engineers[3]!.name;
  assert.equal(release(world, 'engineer'), null);
  assert.deepEqual(crew(world, 'engineer').map((p) => p.name).includes(last), false);
  assert.equal(crew(world, 'engineer').length, 3);

  // a second base: whoever is sent arrives under the same name
  const second = { ...here(world), id: 2, name: 'Kilima', lon: 37, lat: -3, facilities: [...here(world).facilities], staff: { scientists: 0, engineers: 0 },
    stores: {}, hold: {}, arrivals: [], research: [], jobs: [], platforms: [], people: undefined, named: 0 };
  world.bases.push(second);
  const sent = crew(world, 'engineer').filter((p) => p.on === null).at(-1)!.name;
  assert.equal(transfer(world, { kind: 'engineer' }, second.id), null);
  assert.equal(crew(world, 'engineer').some((p) => p.name === sent), false);
  const until = world.time + 48 * HOUR;
  while (world.time < until) {
    const before = world.time;
    advance(world, rng, (until - world.time) / 1000);
    if (world.time === before) break;
  }
  world.here = second.id;
  assert.deepEqual(crew(world, 'engineer').map((p) => p.name), [sent]);
});
