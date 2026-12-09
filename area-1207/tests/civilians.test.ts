/* Tests for which kind of townsperson each one is. */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { CIVILIAN_TYPES, civilianType } from '../src/render/civilians.ts';

test('a townsperson is the same kind every time', () => {
  for (let id = 0; id < 200; id++) assert.equal(civilianType(id), civilianType(id));
});

test('the kinds come in their proportions: three in ten each grown man and woman, one in ten each of the others', () => {
  const count = new Map<string, number>();
  const n = 2000;
  for (let id = 0; id < n; id++) count.set(civilianType(id), (count.get(civilianType(id)) ?? 0) + 1);
  const share = (type: string): number => (count.get(type) ?? 0) / n;
  assert.deepEqual([...count.keys()].sort(), [...CIVILIAN_TYPES].sort());
  for (const type of ['male', 'female']) assert.ok(Math.abs(share(type) - 0.3) < 0.04, `${type} ${share(type)}`);
  for (const type of ['boy', 'girl', 'old-male', 'old-female']) assert.ok(Math.abs(share(type) - 0.1) < 0.04, `${type} ${share(type)}`);
});

test('a crowd is not all one kind: of any dozen neighbours, at least three kinds', () => {
  for (let start = 0; start < 300; start += 12) {
    const kinds = new Set(Array.from({ length: 12 }, (_, i) => civilianType(start + i)));
    assert.ok(kinds.size >= 3, `ids ${start} to ${start + 11}: ${[...kinds].join(', ')}`);
  }
});

test('whatever number it is given, it is a kind of townsperson', () => {
  for (const v of [0, 1, 39, 40, 1e6, 2 ** 31, 2 ** 32 + 5]) assert.ok(CIVILIAN_TYPES.includes(civilianType(v)), String(v));
});
