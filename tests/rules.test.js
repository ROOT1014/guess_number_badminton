import assert from 'node:assert/strict';
import test from 'node:test';
import { ALL_NUMBERS, isNumber, judge, formatJudgment, reorder, swapPositions } from '../src/game/rules.js';

test('rejects invalid numbers and generates exactly 210 arrangements', () => {
  for (const digits of ['0 2', '812', '112', '12', '1234', ' 123', '１２３', 123, null]) {
    assert.equal(isNumber(digits), false);
  }
  assert.equal(ALL_NUMBERS.length, 210);
  assert.equal(new Set(ALL_NUMBERS).size, 210);
  assert.ok(ALL_NUMBERS.every(isNumber));
  assert.throws(() => judge('625', '112'), RangeError);
});

test('matches each judgment example and omits zero counts', () => {
  for (const [guess, expected] of [
    ['642', '1인 1네트'], ['134', '아웃!'], ['256', '3네트'], ['627', '2인'], ['625', '3인'],
  ]) {
    assert.equal(formatJudgment(judge('625', guess)), expected);
  }
  assert.equal(formatJudgment(judge('526', '627')), '1인 1네트');
});

test('judges all 44,100 valid pairs with positional and set-intersection invariants', () => {
  let checked = 0;
  for (const answer of ALL_NUMBERS) {
    for (const guess of ALL_NUMBERS) {
      const result = judge(answer, guess);
      const common = new Set(answer + guess).size;
      const positions = Number(answer[0] === guess[0]) + Number(answer[1] === guess[1]) + Number(answer[2] === guess[2]);
      assert.equal(result.ins, positions);
      assert.equal(result.ins + result.nets, 6 - common);
      assert.ok(result.nets >= 0 && result.ins + result.nets <= 3);
      assert.equal(result.ins === 3, answer === guess);
      checked++;
    }
  }
  assert.equal(checked, 44_100);
});

test('footwork swaps positions and recognizes all six permutations', () => {
  assert.deepEqual(new Set(reorder('625')), new Set(['625', '652', '265', '256', '526', '562']));
  assert.equal(swapPositions('625', 0, 2), '526');
  assert.equal(swapPositions('526', 0, 2), '625');
});
