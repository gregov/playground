/* Tests for the roster's own things: the kits kept by role and handed out in one go, the colour each operative
 * wears on the roster and on the ground, and older saves that had neither. */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Campaign, World } from '../src/state/types.ts';
import { deserialize, serialize } from '../src/state/save.ts';
import { free } from '../src/engine/base.ts';
import { newCampaign } from '../src/engine/campaign.ts';
import { missionFor } from '../src/engine/mission.ts';
import { COLOURS, FIRST_COLOURS, applyPreset, deletePreset, freeColour, savePreset, setColour, setKitSlot } from '../src/engine/roster.ts';
import { here, soldiersAt } from '../src/engine/here.ts';

function fresh(): { campaign: Campaign; world: World } {
  const campaign = newCampaign(5);
  const world = campaign.world!;
  world.nextRaid = Infinity;
  return { campaign, world };
}

test('a kit kept by role is handed out in one go, as far as what is free allows', () => {
  const { world } = fresh();
  const [a, , , , , , medic] = soldiersAt(world) as [...ReturnType<typeof soldiersAt>];
  // the seventh of the first squad carries a sidearm, a spare clip, a grenade and the medkit
  assert.equal(savePreset(world, medic!.id, '  Medic  '), null);
  assert.equal(savePreset(world, medic!.id, ''), 'The role needs a name');
  assert.deepEqual(world.presets!.map((p) => p.name), ['Medic']);
  assert.equal(savePreset(world, medic!.id, 'medic'), null, 'the same role again is kept over the first');
  assert.equal(world.presets!.length, 1);
  const role = world.presets![0]!;
  assert.notEqual(role.kit, medic!.kit, 'a copy: changing the operative does not change the role');

  // the one sidearm is the medic's own: the first operative gets the rest, and is told what was not free
  const { refused, short } = applyPreset(world, a!.id, role.id);
  assert.equal(refused, null);
  assert.deepEqual(short, ['Sidearm']);
  assert.deepEqual(a!.kit.hands, [null, null]);
  assert.deepEqual(a!.kit.belt.map((s) => s.kind), ['sidearmClip', 'grenade', 'medkit']);
  assert.equal(free(world, 'medkit'), 0);
  assert.equal(free(world, 'grenade'), 0, 'their own grenade went back on the shelf and into the new kit');

  // with a sidearm bought, it goes in loaded
  here(world).stores.sidearm = 2;
  here(world).stores.sidearmClip = 6;
  assert.deepEqual(applyPreset(world, a!.id, role.id).short, []);
  assert.deepEqual(a!.kit.hands[0], { kind: 'sidearm', clip: 'sidearmClip' });

  // they are known by the role until their kit is changed by hand
  assert.equal(a!.role, role.id);
  assert.equal(setKitSlot(world, a!.id, { at: 'belt', index: 0 }, { kind: 'sidearmClip' }), null, 'the same thing in the same place changes nothing');
  assert.equal(a!.role, role.id);
  assert.equal(setKitSlot(world, a!.id, { at: 'pack', index: 0 }, { kind: 'carbineClip' }), null);
  assert.equal(a!.role, undefined);
  applyPreset(world, a!.id, role.id);
  assert.equal(a!.role, role.id);

  deletePreset(world, role.id);
  assert.equal(a!.role, undefined, "a role no longer kept is nobody's");
  assert.equal(world.presets!.length, 0);
  assert.equal(applyPreset(world, a!.id, role.id).refused, 'No such role');
});

test('each operative has a colour of their own, on the roster and on the ground', () => {
  const { world } = fresh();
  const colours = soldiersAt(world).map((s) => s.color);
  assert.equal(new Set(colours).size, 8, 'the first eight all different');
  assert.equal(freeColour(world), 8, 'someone new gets one nobody wears');
  const first = soldiersAt(world)[0]!;
  assert.equal(setColour(world, first.id, COLOURS), 'No such colour');
  assert.equal(setColour(world, first.id, 5), null);
  assert.equal(first.color, 5);

  // on the ground, the colour goes with the operative, whatever their place in the squad
  const { mission } = missionFor(3, [{ soldier: first, kit: first.kit, vest: first.vest }], { warders: 0, skitters: 1 });
  assert.equal(mission.units.find((u) => u.soldierId === first.id)?.color, 5);
});

test('a save from before roles and colours loads with none kept and a colour each', () => {
  const { campaign, world } = fresh();
  delete world.presets;
  for (const s of world.soldiers) delete s.color;
  const back = deserialize(serialize(campaign, null))!.game.world!;
  assert.deepEqual(back.presets, []);
  assert.deepEqual(back.soldiers.map((s) => s.color), back.soldiers.map((s) => s.id % FIRST_COLOURS));
});
