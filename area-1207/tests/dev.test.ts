/* The developer menu: every kind of mission starts, and a campaign taken up at any stage is a whole one. */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { MissionKind } from '../src/state/types.ts';
import { DEV_MISSION_NAMES, PHASES, campaignAtPhase, devMission } from '../src/engine/dev.ts';
import { capacityOf, hangarsOf } from '../src/engine/base.ts';
import { CRAFT, INTRUDERS } from '../src/engine/fleet.ts';
import { here } from '../src/engine/here.ts';
import { PROJECTS } from '../src/engine/tech.ts';
import { openBattle } from '../src/engine/actions.ts';

test('every kind of mission starts, with the squad on the ground and the crew at their posts', () => {
  for (const kind of Object.keys(DEV_MISSION_NAMES) as MissionKind[]) {
    for (const craft of Object.keys(INTRUDERS) as (keyof typeof INTRUDERS)[]) {
      for (const months of [0, 6, 14]) {
        const game = devMission(1207, { kind, craft, landed: months > 0, night: months === 6, months });
        assert.equal(game.mission.kind, kind);
        // into a town where one of their outposts is hidden, two go in
        assert.equal(game.mission.units.filter((u) => u.faction === 'squad').length, kind === 'infiltration' ? 2 : 4, `${kind} ${craft}: the squad`);
        assert.ok(game.mission.units.some((u) => u.faction === 'hostile'), `${kind} ${craft}: somebody to fight`);
        assert.ok(openBattle(game), `${kind} ${craft}: a battle opens`);
      }
    }
  }
});

test('a campaign at every stage is whole: what is known is known in order, every aircraft has a hangar, nothing is over capacity', () => {
  let months = -1;
  let known = 0;
  for (const phase of PHASES) {
    const campaign = campaignAtPhase(1207, phase.id);
    const world = campaign.world!;
    assert.ok(world.sited && world.outcome === null, phase.id);
    assert.ok(phase.months > months, 'the stages run on in time');
    assert.ok(world.research.done.length >= known, 'and in what is known');
    months = phase.months;
    known = world.research.done.length;
    // each project follows only what is known
    for (const id of world.research.done) {
      const project = PROJECTS.find((p) => p.id === id)!;
      assert.ok(project.after.every((a) => world.research.done.includes(a)), `${phase.id}: ${id} needs ${project.after.join(', ')}`);
    }
    // every room asked for is built and done; every aircraft has a hangar of its own
    for (const room of phase.rooms) assert.ok(here(world).facilities.some((f) => f.kind === room), `${phase.id}: a ${room}`);
    assert.ok(here(world).facilities.every((f) => f.doneAt === 0), `${phase.id}: all of it finished`);
    const fleet = world.craft.length;
    assert.equal(fleet, 3 + phase.craft.length);
    assert.ok(hangarsOf(world).filter((h) => h.craft).length === fleet, `${phase.id}: every aircraft in a hangar`);
    for (const kind of phase.craft) assert.ok(world.craft.some((c) => c.kind === kind) && CRAFT[kind]);
    const cap = capacityOf(world);
    assert.ok(world.soldiers.filter((s) => s.alive).length <= cap.beds, `${phase.id}: beds for everyone`);
    assert.equal(world.funds, phase.funds);
  }
});
