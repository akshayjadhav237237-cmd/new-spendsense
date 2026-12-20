import assert from 'node:assert/strict';
import { allocate, touch, pinnedIds, unitsToText } from '../autoAllocate';

const ids = ['you', 'a', 'b', 'c'];
let failed = 0;
const test = (name: string, fn: () => void) => {
  try { fn(); console.log(`  ✓ ${name}`); } catch (e) { failed++; console.log(`  ✗ ${name}\n    ${(e as Error).message}`); }
};

test('nobody typed: even split, leftover paise to the first person', () => {
  const r = allocate({ ids, typed: {}, touched: [], totalUnits: 100001, unitsPerOne: 100 });
  assert.deepEqual(r, { you: 25001, a: 25000, b: 25000, c: 25000 });
});

test('typed people keep their value; the rest share what is left', () => {
  const r = allocate({ ids, typed: { a: '400' }, touched: ['a'], totalUnits: 100000, unitsPerOne: 100 });
  assert.equal(r.a, 40000);
  assert.equal(r.you + r.b + r.c, 60000);
  assert.equal(r.you, 20000);
});

test('last remaining person gets exactly the rest', () => {
  const r = allocate({ ids, typed: { a: '100', b: '200', c: '300' }, touched: ['a', 'b', 'c'], totalUnits: 100000, unitsPerOne: 100 });
  assert.equal(r.you, 40000);
});

test('editing everyone frees the oldest edit so the total still balances', () => {
  let touched: string[] = [];
  for (const id of ['a', 'b', 'c', 'you']) touched = touch(touched, id);
  assert.deepEqual(pinnedIds(ids, touched), ['b', 'c', 'you']);
  const r = allocate({ ids, typed: { a: '1', b: '200', c: '300', you: '100' }, touched, totalUnits: 100000, unitsPerOne: 100 });
  assert.equal(r.a, 40000);
  assert.equal(Object.values(r).reduce((x, y) => x + y, 0), 100000);
});

test('over-allocating leaves the free people at zero, never negative', () => {
  const r = allocate({ ids, typed: { a: '2000' }, touched: ['a'], totalUnits: 100000, unitsPerOne: 100 });
  assert.equal(r.you, 0);
  assert.equal(r.b, 0);
});

test('percent works in tenths and always totals 100%', () => {
  const r = allocate({ ids: ['you', 'a', 'b'], typed: {}, touched: [], totalUnits: 1000, unitsPerOne: 10 });
  assert.deepEqual(r, { you: 334, a: 333, b: 333 });
  assert.equal(unitsToText(334, 10), '33.4');
  assert.equal(unitsToText(1250, 100), '12.5');
});

if (failed > 0) { console.log(`${failed} failed`); process.exit(1); }
console.log('autoAllocate: all passed');
