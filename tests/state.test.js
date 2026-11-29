import assert from 'node:assert/strict';
import test from 'node:test';
import { createMatch, applyAction, visibleHistory } from '../src/game/state.js';

function act(state, type, actor = state.turn, digits) {
  return applyAction(state, { type, actor, digits });
}

function ready(first = 0, a = '625', b = '347') {
  let state = createMatch({ mode: 'friend', names: ['A', 'B'], first });
  state = act(state, 'secret', 0, a);
  return act(state, 'secret', 1, b);
}

function missSmash(state) {
  state = act(state, 'start-smash');
  state = act(state, 'guess', state.turn, '123');
  return act(state, 'guess', state.turn, '124');
}

test('sets secrets in fixed player order and rejects invalid or late actions', () => {
  let state = createMatch({ mode: 'friend', names: ['A', 'B'], first: 1 });
  assert.equal(act(state, 'secret', 1, '347'), state);
  assert.equal(act(state, 'secret', 0, '112'), state);
  state = act(state, 'secret', 0, '625');
  assert.equal(act(state, 'guess', 0, '347'), state);
  state = act(state, 'secret', 1, '347');
  assert.equal(state.turn, 1);
  assert.equal(act(state, 'secret', 1, '456'), state);
  assert.equal(act(state, 'guess', 0, '347'), state);
  assert.equal(act(state, 'guess', 1, '112'), state);
});

test('footwork preserves composition, consumes a turn, and invalidates only positional clues', () => {
  let state = act(ready(1), 'guess', 1, '627');
  assert.equal(act(state, 'footwork', 0, '625'), state);
  assert.equal(act(state, 'footwork', 0, '621'), state);
  state = act(state, 'footwork', 0, '526');
  assert.equal(state.players[0].secret, '526');
  assert.equal(state.players[0].footwork, 1);
  assert.equal(state.turn, 1);
  assert.deepEqual(state.history[1], { type: 'footwork', actor: 0 });
  assert.equal(visibleHistory(state)[0].invalid, true);
  assert.equal(state.players[1].notice, true);
  state = act(state, 'guess', 1, '627');
  assert.equal(state.players[1].notice, false);
  assert.deepEqual(state.history.at(-1).judgment, { ins: 1, nets: 1 });
  state = act(state, 'footwork', 0, '265');
  state = act(state, 'guess', 1, '627');
  assert.equal(act(state, 'footwork', 0, '625'), state);
});

test('footwork notice survives a skipped turn until the opponent acts', () => {
  let state = missSmash(ready());
  state = act(state, 'footwork', 1, '374');
  assert.equal(state.turn, 1);
  assert.deepEqual(state.skipped, [0]);
  assert.equal(state.players[0].notice, true);
  state = act(state, 'guess', 1, '123');
  assert.equal(state.turn, 0);
  assert.equal(state.players[0].notice, true);
  state = act(state, 'guess', 0, '123');
  assert.equal(state.players[0].notice, false);
});

test('smash commits once, requires a second guess after a miss and blocks other actions', () => {
  let state = act(ready(), 'start-smash');
  assert.equal(state.players[0].smash, 1);
  assert.equal(state.smashStep, 1);
  assert.equal(act(state, 'start-smash'), state);
  assert.equal(act(state, 'footwork', 0, '526'), state);
  state = act(state, 'guess', 0, '123');
  assert.equal(state.turn, 0);
  assert.equal(state.smashStep, 2);
  assert.equal(state.history.length, 1);
  assert.equal(act(state, 'guess', 1, '123'), state);
  state = act(state, 'guess', 0, '124');
  assert.equal(state.turn, 1);
  assert.equal(state.players[0].resting, true);
  assert.equal(state.history.filter(entry => entry.smash).length, 2);
  assert.equal(act(state, 'guess', 0, '347'), state);
  state = act(state, 'guess', 1, '123');
  assert.equal(state.turn, 1);
  assert.equal(state.players[0].resting, false);
  assert.deepEqual(state.skipped, [0]);
  state = act(state, 'guess', 1, '123');
  assert.equal(state.turn, 0);
});

test('either smash hit ends the round immediately without a pending rest', () => {
  for (const firstHit of [true, false]) {
    let state = act(ready(), 'start-smash');
    if (!firstHit) state = act(state, 'guess', 0, '123');
    state = act(state, 'guess', 0, '347');
    assert.equal(state.winner, 0);
    assert.equal(state.players[0].resting, false);
    assert.equal(state.history.length, firstHit ? 1 : 2);
    assert.equal(act(state, 'guess', 0, '347'), state);
  }
});

test('consecutive smashes consume both rests once and each player has two uses', () => {
  let state = missSmash(missSmash(ready()));
  assert.equal(state.turn, 0);
  assert.deepEqual(state.skipped, [0, 1]);
  assert.deepEqual(state.players.map(player => player.resting), [false, false]);
  state = missSmash(missSmash(state));
  assert.equal(state.players[0].smash, 0);
  assert.equal(act(state, 'start-smash'), state);
});

test('best of three stops at two wins and alternates first player regardless of winner', () => {
  const firstWin = act(ready(), 'guess', 0, '347');
  const second = act(firstWin, 'next-round', undefined);
  assert.equal(second.first, 1);
  assert.equal(second.round, 2);
  const startSecond = act(act(second, 'secret', 0, '517'), 'secret', 1, '263');
  const sweep = act(act(startSecond, 'guess', 1, '123'), 'guess', 0, '263');
  assert.equal(sweep.matchWinner, 0);
  assert.equal(act(sweep, 'next-round'), sweep);
  const tied = act(startSecond, 'guess', 1, '517');
  assert.deepEqual(tied.players.map(player => player.wins), [1, 1]);
  const third = act(tied, 'next-round');
  assert.equal(third.round, 3);
  assert.equal(third.first, 0);
});

test('a new round resets secrets, techniques, rest, notice and history', () => {
  let state = missSmash(ready());
  state = act(state, 'footwork', 1, '374');
  state = act(state, 'guess', 1, '625');
  assert.equal(state.players[0].notice, true);
  state = act(state, 'next-round');
  assert.deepEqual(state.players.map(({ secret, footwork, smash, resting, notice }) => ({ secret, footwork, smash, resting, notice })),
    Array(2).fill({ secret: null, footwork: 2, smash: 2, resting: false, notice: false }));
  assert.deepEqual(state.history, []);
  assert.equal(state.smashStep, 0);
});

test('visible history counts eight guesses, keeps trailing footwork, and never invalidates out', () => {
  let state = act(ready(0, '123', '456'), 'footwork', 0, '213');
  assert.equal(visibleHistory(state)[0].type, 'footwork');
  for (let i = 0; i < 10; i++) state = act(state, 'guess', state.turn, '567');
  state = act(state, 'footwork', 1, '465');
  const history = visibleHistory(state);
  assert.equal(history.filter(entry => entry.type === 'guess').length, 8);
  assert.equal(history[0].type, 'guess');
  assert.equal(history.at(-1).type, 'footwork');
  assert.ok(history.some(entry => entry.invalid));
  assert.ok(history.some(entry => entry.judgment?.ins === 0 && entry.judgment?.nets === 0 && !entry.invalid));
});
