import test from 'node:test';
import assert from 'node:assert/strict';
import { checkBallot, cost, risk, tally } from '../src/domain.ts';

test('votes cost their square', () => assert.equal(cost({ a: 6, b: 8 }), 100));
test('ballots over budget, empty or altered are refused', () => {
  assert.equal(checkBallot({ a: 6, b: 8 }, ['a', 'b']), null);
  for (const bad of [{ a: 11 }, { a: 0 }, { a: -3, b: 1 }, { a: 1.5 }, { z: 1 }]) assert.ok(checkBallot(bad as Record<string, number>, ['a', 'b']));
});
test('shares add up to one', () => {
  const result = tally([{ a: 3 }, { a: 1, b: 4 }], ['a', 'b', 'c']);
  assert.deepEqual(result.map(r => r.votes), [4, 4, 0]);
  assert.equal(result.reduce((n, r) => n + r.share, 0), 1);
});
test('no ballots means no division by zero', () => assert.equal(tally([], ['a'])[0]!.share, 0));
test('spending far ahead of progress is high risk', () => {
  assert.equal(risk({ cost: 100, spent: 80, progress: 40 }), 'high');
  assert.equal(risk({ cost: 100, spent: 50, progress: 50 }), 'fine');
});
