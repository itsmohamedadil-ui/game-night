// Run: node test.mjs
import assert from 'node:assert/strict';
import { deal, resolve, rolesFor } from './game.js';

const count = (arr, r) => arr.filter(x => x === r).length;

for (const n of [4, 5, 7]) {
  const uids = Array.from({ length: n }, (_, i) => 'p' + i);
  const roles = Object.values(deal(uids));
  assert.equal(roles.length, n);
  assert.equal(count(roles, 'police'), 1);
  assert.equal(count(roles, 'thief'), 1);
  assert.equal(count(roles, 'king'), 1);
  assert.equal(count(roles, 'minister'), n >= 5 ? 1 : 0);
  assert.equal(count(roles, 'soldier'), Math.max(0, n - 5));
}
assert.deepEqual(rolesFor(4).sort(), ['king', 'police', 'queen', 'thief']);
assert.throws(() => deal(['a', 'b', 'c']));

const roles = { a: 'king', b: 'queen', c: 'police', d: 'thief' };

// Correct guess: police 500, thief 0, nobody robbed.
let r = resolve(roles, 'd', { a: 100 });
assert.equal(r.correct, true);
assert.deepEqual(r.points, { a: 1000, b: 800, c: 500, d: 0 });
assert.deepEqual(r.totals, { a: 1100, b: 800, c: 500, d: 0 });
assert.deepEqual(r.stolen, {});

// Wrong guess: police 0, thief 500 + 10% of everyone's new total.
r = resolve(roles, 'a', { a: 1000, b: 0, c: 200, d: 50 });
assert.equal(r.correct, false);
// totals before steal: a 2000, b 800, c 200, d 550
assert.deepEqual(r.stolen, { a: 200, b: 80, c: 20 });
assert.deepEqual(r.totals, { a: 1800, b: 720, c: 180, d: 850 });
assert.deepEqual(r.points, { a: 800, b: 720, c: -20, d: 800 });
// Points are moved, never created.
const sum = o => Object.values(o).reduce((s, v) => s + v, 0);
assert.equal(sum(r.totals), 1000 + 0 + 200 + 50 + 1000 + 800 + 0 + 500);

console.log('all game checks passed');
