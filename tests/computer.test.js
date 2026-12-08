import assert from 'node:assert/strict';
import test from 'node:test';
import { ALL_NUMBERS, judge } from '../src/game/rules.js';
import { createMatch, applyAction, computerView } from '../src/game/state.js';
import { chooseComputerAction, expandCandidates, filterCandidates, EmptyCandidatesError } from '../src/game/computer.js';

const random = value => () => value;
const params = { secret: '625', lastHit: { ins: 2 }, footwork: 2, smash: 2, resting: false, smashStep: 0 };
const decide = (candidates, roll, options) => chooseComputerAction({ ...params, ...options, candidates }, random(roll));

function match(first = 0, humanSecret = '526') {
  const setup = createMatch({ mode: 'computer', names: ['S', 'C'], first, computerSecret: '625' });
  return applyAction(setup, { type: 'secret', actor: 0, digits: humanSecret });
}

test('filters candidates by both counts and expands all permutations after footwork', () => {
  assert.equal(match().players[1].candidates.length, 210);
  const filtered = filterCandidates(ALL_NUMBERS, '256', { ins: 0, nets: 3 });
  assert.deepEqual(filtered, ['562', '625']);
  const expanded = expandCandidates(filtered);
  assert.equal(expanded.length, 6);
  assert.deepEqual(new Set(expanded), new Set(['256', '265', '526', '562', '625', '652']));
});

test('one candidate skips skills, two to three can take smash priority, and rest preempts both', () => {
  assert.equal(decide(['123'], 0).type, 'guess');
  assert.equal(decide(['123', '234'], 0).type, 'start-smash');
  assert.equal(decide(['123', '234', '345'], 0).type, 'start-smash');
  assert.equal(decide(['123', '234'], 0, { resting: true }), null);
  assert.equal(decide(['123', '234'], 0, { footwork: 0, smash: 0 }).type, 'guess');
});

test('default footwork uses a strict 45 percent threshold and all five alternative orders', () => {
  const candidates = ['123', '234', '345', '456'];
  assert.equal(decide(candidates, 0.449, {}).type, 'footwork');
  assert.equal(decide(candidates, 0.45, {}).type, 'guess');
  assert.equal(decide(candidates, 0.999, {}).digits, '765');
  const changed = new Set();
  for (const roll of [0, 0.2, 0.4, 0.6, 0.8]) {
    const values = [0, roll];
    const decision = chooseComputerAction({ ...params, candidates }, () => values.shift());
    assert.equal(decision.type, 'footwork');
    changed.add(decision.digits);
  }
  assert.deepEqual(changed, new Set(['652', '265', '256', '562', '526']));
});

test('AI receives only allowed information and footwork ignores results about its old order', () => {
  let state = match();
  state = applyAction(state, { type: 'guess', actor: 0, digits: '627' });
  const view = computerView(state, 1);
  assert.deepEqual(Object.keys(view).sort(), ['candidates', 'difficulty', 'footwork', 'lastHit', 'resting', 'secret', 'smash', 'smashStep', 'tried']);
  assert.equal(view.secret, '625');
  assert.equal(view.lastHit.ins, 2);
  const { candidates: original, ...details } = view;
  assert.deepEqual(original, ALL_NUMBERS);
  assert.equal(Object.values(details).includes('526'), false);
  state = applyAction(state, { ...chooseComputerAction(view, random(0)), actor: 1 });
  assert.equal(state.players[1].secret, '652');
  const current = computerView(state, 1);
  assert.equal(current.lastHit, undefined);
  assert.equal(chooseComputerAction(current, random(0)).type, 'guess');
});

test('AI second smash guess uses the candidates updated by the first result', () => {
  let state = match(1, '214');
  state = applyAction(state, { type: 'start-smash', actor: 1 });
  state = applyAction(state, { ...chooseComputerAction(computerView(state, 1), random(0)), actor: 1 });
  assert.equal(state.history.at(-1).digits, '123');
  const view = computerView(state, 1);
  assert.equal(view.smashStep, 2);
  assert.ok(view.candidates.includes('214'));
  assert.ok(!view.candidates.includes('123'));
  const second = chooseComputerAction(view, random(0));
  assert.equal(second.type, 'guess');
  assert.deepEqual(judge('123', second.digits), { ins: 0, nets: 2 });
});

test('an empty set throws and the explicit recovery restores all 210 candidates', () => {
  const state = match(1);
  const player = state.players[1];
  const broken = { ...state, players: [state.players[0], { ...player, candidates: [] }] };
  assert.throws(() => chooseComputerAction(computerView(broken, 1), random(0)), EmptyCandidatesError);
  const recovered = applyAction(broken, { type: 'recover-candidates', actor: 1 });
  assert.equal(recovered.players[1].candidates.length, 210);
  assert.equal(recovered.turn, 1);
  assert.equal(chooseComputerAction(computerView(recovered, 1), random(0)).type, 'guess');
});
