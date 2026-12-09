import assert from 'node:assert/strict';
import test from 'node:test';
import { ALL_NUMBERS, isNumber, judge } from '../src/game/rules.js';
import { DIFFICULTIES, difficultySettings } from '../src/game/difficulty.js';
import { chooseComputerAction, chooseComputerGuess, filterCandidates, expandCandidates } from '../src/game/computer.js';
import { createMatch, applyAction, computerView } from '../src/game/state.js';
import { planComputerTurn } from '../src/ui/controller.js';

const sequence = (...values) => () => {
  assert.ok(values.length, 'unexpected random draw');
  return values.shift();
};
const context = { secret: '625', lastHit: { ins: 2 }, footwork: 2, smash: 2, smashStep: 0, resting: false };
function ready(difficulty, first = 1) {
  return applyAction(createMatch({ mode: 'computer', names: ['S', 'C'], first, computerSecret: '625', difficulty }),
    { type: 'secret', actor: 0, digits: '347' });
}
function guess(state, digits) { return applyAction(state, { type: 'guess', actor: state.turn, digits }); }

test('configuration exactly matches all agreed settings and rejects unknown values', () => {
  assert.deepEqual(Object.values(DIFFICULTIES).map(({ logic, footwork, footworkChance, smash, smashChance }) =>
    [logic, footwork, footworkChance, smash, smashChance]), [[.4, 1, .3, 1, .4], [.5, 2, .45, 2, .6], [.6, 2, .6, 2, .8]]);
  assert.equal(difficultySettings(), DIFFICULTIES.medium);
  assert.throws(() => ready('unknown'), RangeError);
  assert.throws(() => ready('toString'), RangeError);
});

for (const [difficulty, settings] of Object.entries(DIFFICULTIES)) {
  test(`${difficulty}: exact probability boundaries, valid distinct random guesses and sole candidate`, () => {
    for (const candidates of [['123'], ['123', '124', '125', '126']]) {
      const view = Object.freeze({ candidates: Object.freeze(candidates), tried: Object.freeze(['765']), difficulty });
      assert.equal(chooseComputerGuess(view, sequence(settings.logic - 1e-9, 0)).digits, '123');
      for (const roll of [settings.logic, .999999]) {
        const choice = chooseComputerGuess(view, sequence(roll, .999999));
        assert.equal(choice.strategy, 'random');
        assert.ok(isNumber(choice.digits));
        assert.ok(!candidates.includes(choice.digits));
        assert.notEqual(choice.digits, '765');
      }
    }
  });

  test(`${difficulty}: technique thresholds, priorities and failed smash continues normally`, () => {
    const view = { ...context, difficulty, candidates: ['123', '124'] };
    assert.equal(chooseComputerAction(view, sequence(settings.smashChance - 1e-9)).type, 'start-smash');
    assert.equal(chooseComputerAction(view, sequence(settings.smashChance, settings.footworkChance - 1e-9, 0)).type, 'footwork');
    assert.equal(chooseComputerAction(view, sequence(settings.smashChance, settings.footworkChance, 0, 0)).type, 'guess');
    assert.equal(chooseComputerAction({ ...view, smashStep: 1 }, sequence(settings.logic, 0)).type, 'guess');
    assert.equal(chooseComputerAction({ ...view, footwork: 0, smash: 0 }, sequence(0, 0)).type, 'guess');
    assert.equal(chooseComputerAction({ ...view, resting: true }, sequence()), null);
    const larger = { ...view, candidates: ['123', '124', '125', '126'] };
    assert.equal(chooseComputerAction(larger, sequence(settings.footworkChance - 1e-9, 0)).type, 'footwork');
    assert.equal(chooseComputerAction(larger, sequence(settings.footworkChance, 0, 0)).type, 'guess');
  });

  test(`${difficulty}: round retains difficulty, resets AI uses and leaves student two uses`, () => {
    let state = ready(difficulty);
    assert.deepEqual(state.players.map(p => [p.footwork, p.smash]), [[2, 2], [settings.footwork, settings.smash]]);
    state = applyAction(state, { type: 'start-smash', actor: 1 });
    state = guess(state, '347');
    state = applyAction(state, { type: 'next-round', digits: '127' });
    assert.equal(state.difficulty, difficulty);
    assert.equal(state.first, 0);
    assert.deepEqual(state.players.map(p => [p.footwork, p.smash]), [[2, 2], [settings.footwork, settings.smash]]);
    assert.deepEqual(state.players[1].tried, []);
    assert.equal(state.players[1].candidates.length, 210);
    assert.equal(applyAction(state, { type: 'difficulty', difficulty: 'easy' }), state);
  });
}

test('random pool exhaustion falls back to logical without an extra roll or invalid number', () => {
  for (const view of [{ candidates: ALL_NUMBERS }, { candidates: ['123'], tried: ALL_NUMBERS.filter(n => n !== '123') }]) {
    const choice = chooseComputerGuess({ ...view, difficulty: 'easy' }, sequence(DIFFICULTIES.easy.logic, 0));
    assert.equal(choice.strategy, 'logical');
    assert.equal(choice.fallback, true);
    assert.equal(choice.digits, '123');
  }
});

test('random attacks are remembered, never repeated within epoch, and footwork resets tried only', () => {
  let state = ready('easy');
  state = guess(state, '123');
  const expected = filterCandidates(ALL_NUMBERS, '123', judge('347', '123'));
  assert.deepEqual(state.players[1].candidates, expected);
  state = guess(state, '127'); // human miss
  const action = chooseComputerAction(computerView(state, 1), sequence(.99, 0));
  assert.notEqual(action.digits, '123');
  state = applyAction(state, { ...action, actor: 1 });
  assert.deepEqual(state.players[1].candidates, filterCandidates(expected, action.digits, judge('347', action.digits)));
  assert.deepEqual(state.players[1].tried, ['123', action.digits]);
  const before = state.players[1].candidates;
  state = applyAction(state, { type: 'footwork', actor: 0, digits: '437' });
  assert.deepEqual(state.players[1].tried, []);
  assert.deepEqual(state.players[1].candidates, expandCandidates(before));
  assert.ok(state.players[1].candidates.includes('437'));
});

test('each smash attack rolls independently and second uses first updated candidates', () => {
  let state = applyAction(ready('hard'), { type: 'start-smash', actor: 1 });
  const first = chooseComputerAction(computerView(state, 1), sequence(0, 0));
  state = applyAction(state, { ...first, actor: 1 });
  assert.equal(state.smashStep, 2);
  const view = computerView(state, 1);
  assert.deepEqual(view.candidates, filterCandidates(ALL_NUMBERS, '123', judge('347', '123')));
  const random = chooseComputerAction(view, sequence(DIFFICULTIES.hard.logic, 0));
  assert.ok(!view.candidates.includes(random.digits));
  assert.notEqual(random.digits, first.digits);
  const logical = chooseComputerAction(view, sequence(DIFFICULTIES.hard.logic - 1e-9, 0));
  assert.ok(view.candidates.includes(logical.digits));
});

test('AI view and decisions do not read target secret; identical public clues give identical actions', () => {
  const a = ready('medium');
  const b = { ...a, players: [{ ...a.players[0], secret: '765' }, a.players[1]] };
  assert.deepEqual(computerView(a, 1), computerView(b, 1));
  Object.defineProperty(b.players[0], 'secret', { get() { throw new Error('private target read'); } });
  assert.deepEqual(chooseComputerAction(computerView(a, 1), sequence(.99, 0)), chooseComputerAction(computerView(b, 1), sequence(.99, 0)));
});

test('empty candidates rebuild all public evidence including old footwork without target access', () => {
  let state = guess(ready('medium'), '123');
  state = applyAction(state, { type: 'footwork', actor: 0, digits: '437' });
  state = guess(state, '456');
  state = guess(state, '127');
  const expected = state.players[1].candidates;
  state = { ...state, players: [state.players[0], { ...state.players[1], candidates: [] }] };
  Object.defineProperty(state.players[0], 'secret', { get() { throw new Error('private target read'); } });
  const result = planComputerTurn(state, () => 0, () => {});
  assert.deepEqual(result.state.players[1].candidates, expected);
  assert.ok(expected.includes(result.action.digits));
});

test('contradictory evidence and exhausted tried history recover once without throwing', () => {
  for (const tried of [['123'], ALL_NUMBERS]) {
    const original = ready('easy');
    const state = { ...original, history: [
      { type: 'guess', actor: 1, digits: '123', judgment: { ins: 0, nets: 0 } },
      { type: 'guess', actor: 1, digits: '123', judgment: { ins: 1, nets: 0 } },
    ], players: [original.players[0], { ...original.players[1], candidates: [], tried }] };
    const messages = [];
    const result = planComputerTurn(state, () => 0, m => messages.push(m));
    assert.equal(messages.length, 1);
    assert.equal(result.state.players[1].candidates.length, tried.length === 210 ? 210 : 209);
    assert.ok(isNumber(result.action.digits));
  }
});
