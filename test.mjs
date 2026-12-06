// Run: node test.mjs
import assert from 'node:assert/strict';
import { deal, resolve, rolesFor, pickLetter, scoreNpat, roast, seeded, roastCount, villageRoles, dealVillage, resolveNight, resolveVote, villageWinner, villagePoints } from './game.js';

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

// ---------- Name Place Animal Thing ----------
for (let i = 0; i < 200; i++) assert.ok(!'QXYZ'.includes(pickLetter()));
assert.equal(pickLetter([...'ABCDEFGHIJKLMNOPRSTUV']), 'W');
assert.ok('ABCDEFGHIJKLMNOPRSTUVW'.includes(pickLetter([...'ABCDEFGHIJKLMNOPRSTUVW']))); // all used: starts over

const ans = {
  p1: { name: 'Bilal', place: 'Bangalore', animal: 'Bear', thing: 'Ball' },
  p2: { name: 'bilal ', place: 'Berlin', animal: 'Cat', thing: '' },
  p3: { name: 'Bushra', place: 'B', animal: 'buffalo!', thing: 'Bat' },
};
let n = scoreNpat(ans, 'B', {}, ['p1', 'p2', 'p3']);
assert.deepEqual(n.detail.p1, { name: 5, place: 10, animal: 10, thing: 10 });   // Bilal shared with p2
assert.deepEqual(n.detail.p2, { name: 5, place: 10, animal: 0, thing: 0 });     // wrong letter, empty
assert.deepEqual(n.detail.p3, { name: 10, place: 0, animal: 10, thing: 10 });   // one letter is not an answer
assert.deepEqual(n.points, { p1: 35, p2: 15, p3: 30 });

// Vetoes: 2 of the other 2 players veto p3's Bat -> 0; 1 of 2 vetoes p1's Ball -> kept.
n = scoreNpat(ans, 'B', { thing: { p3: { p1: true, p2: true }, p1: { p2: true, p1: true } } }, ['p1', 'p2', 'p3']);
assert.equal(n.detail.p3.thing, 0);
assert.equal(n.detail.p1.thing, 10);
// A missing player scores 0 everywhere.
assert.deepEqual(scoreNpat({}, 'B', {}, ['x']).points, { x: 0 });

// ---------- Roasts ----------
const k = o => roast({ name: 'Zaid', players: 4, ...o }).kind;
assert.equal(k({ score: 3000, rank: 1, lead: 1500 }), 'champion');
assert.equal(k({ score: 3000, rank: 1, lead: 100 }), 'closeWin');
assert.equal(k({ score: 3000, rank: 1, tiedTop: true }), 'tiedTop');
assert.equal(k({ score: 2000, rank: 2 }), 'second');
assert.equal(k({ score: 1500, rank: 3 }), 'middle');
assert.equal(k({ score: 900, rank: 4, bottom: true }), 'last');
assert.equal(k({ score: 0, rank: 4, bottom: true }), 'zero');
assert.equal(roast({ name: 'Solo', score: 500, rank: 1, players: 1 }).kind, 'champion');
assert.match(roast({ name: 'Zaid', score: 0, rank: 4, players: 4, bottom: true }).text, /Zaid/);
assert.equal(seeded('ABCD3u1')(), seeded('ABCD3u1')()); // same game, same line on every phone

assert.ok(roastCount() >= 1000, 'at least 1000 roasts');
const usedJabs = new Set(), lines = [1, 2, 3, 4].map(i => roast({ name: 'P' + i, score: 100, rank: 3, players: 6 }, () => 0.5, usedJabs).text);
assert.equal(new Set(lines).size, 4); // same random draw, still no repeated jab on one screen
assert.ok(!lines.some(l => l.includes('{')));

// ---------- Night Village ----------
for (const [n, w] of [[5, 1], [7, 1], [8, 2], [10, 2]]) {
  const r = villageRoles(n);
  assert.equal(r.length, n); assert.equal(count(r, 'wolf'), w);
  assert.equal(count(r, 'doctor'), 1); assert.equal(count(r, 'detective'), 1);
}
assert.throws(() => dealVillage(['a', 'b', 'c', 'd']));
assert.equal(Object.keys(dealVillage(['a', 'b', 'c', 'd', 'e'])).length, 5);

const vr = { w: 'wolf', d: 'doctor', k: 'detective', a: 'villager', b: 'villager' };
let nr = resolveNight({ roles: vr, picks: { w: 'a', d: 'b', k: 'w', a: 'b', b: 'w' } });
assert.deepEqual([nr.victim, nr.saved], ['a', false]);
assert.deepEqual(nr.check, { by: 'k', target: 'w', isWolf: true });
nr = resolveNight({ roles: vr, picks: { w: 'a', d: 'a', k: 'b' } });
assert.deepEqual([nr.victim, nr.saved, nr.check.isWolf], [null, true, false]); // doctor saved a
assert.equal(resolveNight({ roles: vr, picks: { w: 'w' } }).victim, null);   // wolf can't pick a wolf or itself
assert.equal(resolveNight({ roles: vr, out: { a: 'vote' }, picks: { w: 'a' } }).victim, null); // already out
const two = { w1: 'wolf', w2: 'wolf', d: 'doctor', k: 'detective', a: 'villager', b: 'villager', c: 'villager', e: 'villager' };
assert.equal(resolveNight({ roles: two, picks: { w1: 'a', w2: 'b' } }, () => 0).victim, 'a');     // disagreement: random pick
assert.equal(resolveNight({ roles: two, picks: { w1: 'a', w2: 'b' } }, () => 0.99).victim, 'b');
assert.equal(resolveNight({ roles: two, out: { d: 'night' }, picks: { w1: 'a', d: 'a' } }).saved, false); // out doctor can't save

assert.equal(resolveVote({ w: 'a', d: 'w', k: 'w', a: 'w', b: 'a' }, vr).out, 'w');
assert.equal(resolveVote({ w: 'a', d: 'w', k: 'b', a: 'w', b: 'a' }, vr).out, null);  // tie
assert.equal(resolveVote({ w: 'a', d: 'w', k: 'w', a: 'b' }, vr, { k: 'night', d: 'vote' }).out, null); // out voters don't count: a 1 vs b 1

assert.equal(villageWinner(vr), null);
assert.equal(villageWinner(vr, { w: 'vote' }), 'village');
assert.equal(villageWinner(vr, { d: 'night', k: 'night', a: 'vote' }), 'wolves'); // 1 wolf vs 1 villager
assert.deepEqual(villagePoints(vr, { a: 'night' }, 'village'), { w: 0, d: 700, k: 700, a: 500, b: 700 });
assert.deepEqual(villagePoints(vr, {}, 'wolves'), { w: 700, d: 0, k: 0, a: 0, b: 0 });

console.log('all game checks passed, roasts:', roastCount());
