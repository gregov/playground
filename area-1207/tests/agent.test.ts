/* The page for AI agents and scripts, public/agents.txt, which the game's page links to unseen: it has to name every
 * call `area1207.agent.help()` lists, and the page has to keep its link to it. */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { Agent } from '../src/ui/agent.ts';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

test('the page for agents names every call help() lists, and the game\'s page links to it out of sight', () => {
  const page = read('../public/agents.txt');
  const help = new Agent(null as never).help().join(' ');
  const calls = [...new Set([...help.matchAll(/([a-zA-Z]+)\(/g)].map((m) => m[1]!))];
  assert.ok(calls.length > 20, 'help() lists the calls');
  for (const call of calls) assert.ok(page.includes(`\`${call}(`), `agents.txt says what ${call}() does`);
  const index = read('../index.html');
  assert.match(index, /<a id="for-agents" href="agents.txt" tabindex="-1"/);
  assert.match(index, /window\.area1207\.agent/);
});
