/* What a mission sounds like: the place it is in, told from its map, since the mission keeps no other note of its
 * terrain (src/audio/places.ts). The sounds themselves need a browser; npm run assets renders them all. */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { placeOf } from '../src/audio/places.ts';
import { newCampaign } from '../src/engine/campaign.ts';
import { here } from '../src/engine/here.ts';
import { TERRAINS } from '../src/engine/mapgen.ts';
import { missionFor, recruit } from '../src/engine/mission.ts';
import { starterKits } from '../src/engine/roster.ts';
import { makeRng } from '../src/state/rng.ts';

function squadOf(n: number) {
  const rng = makeRng(31);
  const taken = new Set<string>();
  const kits = starterKits(n);
  return Array.from({ length: n }, (_, id) => {
    const soldier = { ...recruit(rng, id, taken), kit: kits[id]! };
    return { soldier, kit: soldier.kit, vest: 'field' as const };
  });
}

test('a mission sounds like the ground it is on, whatever came down there, by day or at night', () => {
  for (const terrain of TERRAINS) {
    for (const seed of [1, 2, 3, 4]) {
      const night = seed % 2 === 0;
      for (const craft of [{ kind: 'dart', landed: false }, { kind: 'barge', landed: true }] as const) {
        const { mission } = missionFor(seed, squadOf(4), { warders: 1, skitters: 2 }, { site: { terrain, night, craft } });
        assert.deepEqual(placeOf(mission), { kind: 'ground', terrain, night, terror: false },
          `${terrain}, seed ${seed}, a ${craft.kind} ${craft.landed ? 'landed' : 'crashed'}`);
      }
    }
  }
});

test('a town under attack has its sirens; an outpost and a raid on the base sound like where they are', () => {
  const terror = missionFor(21, squadOf(6), { warders: 2, skitters: 6 }, { kind: 'terror', site: { terrain: 'town', craft: { kind: 'barge', landed: true } } });
  assert.deepEqual(placeOf(terror.mission), { kind: 'ground', terrain: 'town', night: false, terror: true });
  const outpost = missionFor(4, squadOf(8), { warders: 4, skitters: 6 }, { kind: 'outpost' });
  assert.deepEqual(placeOf(outpost.mission), { kind: 'outpost' });
  const world = newCampaign(5).world!;
  const raid = missionFor(3, squadOf(8), { warders: 2, skitters: 4 }, { kind: 'defence', facilities: here(world).facilities });
  assert.deepEqual(placeOf(raid.mission), { kind: 'base', busy: false });
});
