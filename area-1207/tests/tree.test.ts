/* Tests for the laboratories' tree: every project after what it follows, no two boxes on top of each other, the bands
 * and the chains, and what a finding opens up; and the archive's figures, taken from the same tables. */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { PROJECTS } from '../src/engine/tech.ts';
import { BAND_HEAD, NODE_H, NODE_W, layout, opens } from '../src/ui/techTree.ts';
import { specOf } from '../src/ui/specs.ts';

test('the tree: every project to the right of what it follows, each with a box of its own', () => {
  const tree = layout();
  assert.equal(tree.nodes.length, PROJECTS.length);
  const at = new Map(tree.nodes.map((n) => [n.id, n]));
  for (const p of PROJECTS) {
    for (const a of p.after) assert.ok(at.get(a)!.col < at.get(p.id)!.col, `${p.id} after ${a}`);
  }
  assert.equal(tree.edges.length, PROJECTS.reduce((sum, p) => sum + p.after.length, 0));
  for (const a of tree.nodes) {
    for (const b of tree.nodes) {
      if (a === b || a.col !== b.col) continue;
      assert.ok(Math.abs(a.y - b.y) >= NODE_H, `${a.id} and ${b.id} overlap`);
    }
    assert.ok(a.x + NODE_W <= tree.width && a.y + NODE_H <= tree.height);
  }
  // the first column holds what follows nothing; the psi lens, four deep (warder, interrogation, psionics), is last
  assert.deepEqual(tree.nodes.filter((n) => n.col === 0).map((n) => n.id).sort(), PROJECTS.filter((p) => p.after.length === 0).map((p) => p.id).sort());
  assert.equal(at.get('psiLens')!.col, Math.max(...tree.nodes.map((n) => n.col)));
  assert.equal(at.get('psiLens')!.col, 3);
});

test('the tree in bands: each project with the first thing it follows, the rest named on its box and a chain for each', () => {
  const tree = layout();
  const at = new Map(tree.nodes.map((n) => [n.id, n]));
  for (const p of PROJECTS) {
    const n = at.get(p.id)!;
    // in the band of the first thing it follows, and inside it
    if (p.after.length) assert.equal(n.band, at.get(p.after[0]!)!.band, `${p.id} with ${p.after[0]}`);
    const band = tree.bands[n.band]!;
    assert.ok(n.y >= band.y + BAND_HEAD && n.y + NODE_H <= band.y + band.height, `${p.id} inside ${band.name}`);
    // what it follows from another band is named on it, and only that
    assert.deepEqual(n.also, p.after.filter((a) => at.get(a)!.band !== n.band));
    // its chain holds itself, what it follows and what follows it
    for (const a of p.after) assert.ok(n.chain.includes(a) && at.get(a)!.chain.includes(p.id), `${a} and ${p.id} chained`);
  }
  assert.deepEqual(tree.bands.map((b) => b.name), ['Arms and kit', 'Their craft', 'Skitters', 'Warders', 'Drifters']);
  // the main lines run straight: the warders' to the psi lens, the craft's to their engines, the beam to its cannon
  for (const line of [['warder', 'warderLive', 'psionics', 'psiLens'], ['alloy', 'core', 'engines'], ['beam', 'beamCannon']]) {
    assert.equal(new Set(line.map((id) => at.get(id)!.y)).size, 1, line.join(' → '));
  }
  // only lines between bands are left to be shown on demand, and a line in a band crosses no box
  assert.deepEqual(tree.edges.filter((e) => e.cross).map((e) => `${e.from}>${e.to}`).sort(),
    ['alloy>flight', 'core>beamCannon', 'drifterLive>psiLens', 'skitter>signal', 'warder>signal']);
  for (const e of tree.edges.filter((e) => !e.cross)) {
    const from = at.get(e.from)!;
    const to = at.get(e.to)!;
    assert.ok(!tree.nodes.some((n) => n.col > from.col && n.col < to.col && n.y === to.y), `${e.from}>${e.to} clear`);
  }
  // a line is on the chain of both its ends, and of what lies before and after them, but not of a project beside it
  const edge = tree.edges.find((e) => e.from === 'warderLive' && e.to === 'psionics')!;
  assert.ok(['warder', 'warderLive', 'psionics', 'psiLens'].every((id) => edge.chain.includes(id)));
  assert.ok(!edge.chain.includes('drifterLive') && !edge.chain.includes('skitter'));
});

test('what a finding opens up: projects, things to make and carry, rooms, aircraft and weapons, each once', () => {
  assert.deepEqual(opens('engines'), { projects: [], things: ['Merlin', 'Condor'] });
  assert.deepEqual(opens('beam'), { projects: ['Beam cannon'], things: ['Beam carbine'] });
  assert.deepEqual(opens('core').projects, ['Their engines', 'Beam cannon', 'Deep radar', 'Where they come from']);
  assert.deepEqual(opens('psionics'), { projects: ['The psi lens'], things: ['Psi lab'] });
  assert.ok(opens('beamCannon').things.includes('Beam cannon'));
});

test('the archive\'s figures come from the tables the rules use', () => {
  const value = (key: string, label: string): string | undefined => specOf(key).find(([l]) => l === label)?.[1];
  assert.equal(value('craft:kestrel', 'Speed'), '2,700 km/h');
  assert.match(value('craft:merlin', 'Made') ?? '', /^450K and 3,000 engineer-hours/);
  assert.equal(value('air:amraam', 'Reach'), '42 km');
  assert.equal(value('gear:carbine', 'Supply'), 'standard issue: never short, and costs nothing');
  assert.match(value('gear:heavyGun', 'Snap shot') ?? '', /^33% of time units/);
  assert.equal(value('room:lab', 'Built'), '400K, in 12 days');
  assert.equal(value('hostile:warder', 'Health'), '36–44');
  assert.equal(value('hostile:warder', 'Armour'), '8 front, 6 side, 4 rear, 4 under');
  assert.match(value('intruder:spire', 'Weapon') ?? '', /reaches 55 km/);
  assert.equal(value('finding:engines', 'Opened'), 'Merlin, Condor');
  assert.equal(value('vest:alloy', 'Armour'), '9 front, 7 side, 6 rear, 4 under');
});
