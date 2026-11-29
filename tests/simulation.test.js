import assert from 'node:assert/strict';
import test from 'node:test';
import { ALL_NUMBERS, isNumber, pick, reorder } from '../src/game/rules.js';
import { createMatch, applyAction, computerView } from '../src/game/state.js';
import { chooseComputerAction, expandCandidates, filterCandidates } from '../src/game/computer.js';

const ROUNDS = 400;

function seeded(seed) {
  let value = seed;
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 2 ** 32;
  };
}

function randomAction(state, actor, random, mixed) {
  const player = state.players[actor];
  const roll = random();
  if (!state.smashStep && roll < (mixed ? 0.4 : 0.17) && player.footwork > 0) {
    return { type: 'footwork', digits: pick(reorder(player.secret).slice(1), random) };
  }
  if (!state.smashStep && roll < (mixed ? 0.85 : 0.34) && player.smash > 0) return { type: 'start-smash' };
  return { type: 'guess', digits: pick(ALL_NUMBERS, random) };
}

function simulate(kind, seed) {
  const counts = { guess: 0, footwork: 0, 'start-smash': 0, rest: 0 };
  const random = seeded(seed);
  for (let round = 0; round < ROUNDS; round++) {
    const mirrored = kind === 'CPU vs CPU';
    const names = ['A', 'B'];
    const first = Math.floor(random() * 2);
    const computerSecret = pick(ALL_NUMBERS, random);
    let state = createMatch({ mode: mirrored ? 'friend' : 'computer', names, first, computerSecret });
    state = applyAction(state, { type: 'secret', actor: 0, digits: pick(ALL_NUMBERS, random) });
    if (mirrored) state = applyAction(state, { type: 'secret', actor: 1, digits: computerSecret });
    const candidates = [ALL_NUMBERS, ALL_NUMBERS];

    for (let actionCount = 0; state.phase === 'play'; actionCount++) {
      const context = `${kind}, seed ${seed}, round ${round + 1}, action ${actionCount + 1}`;
      assert.ok(actionCount < 400, context);
      const actor = state.turn;
      const target = 1 - actor;
      const player = state.players[actor];
      assert.equal(player.resting, false, context);
      const decision = mirrored || actor === 1
        ? chooseComputerAction({ ...computerView(state, actor), candidates: mirrored ? candidates[actor] : player.candidates }, random)
        : randomAction(state, actor, random, kind === 'mixed skills');
      counts[decision.type]++;
      const next = applyAction(state, { ...decision, actor });
      assert.notEqual(next, state, context);
      const entry = next.history.at(-1);
      if (decision.type === 'guess') candidates[actor] = filterCandidates(candidates[actor], entry.digits, entry.judgment);
      if (decision.type === 'footwork') candidates[target] = expandCandidates(candidates[target]);
      counts.rest += next.skipped.length;

      if (next.phase === 'play') {
        if (decision.type === 'start-smash' || (decision.type === 'guess' && state.smashStep === 1)) {
          assert.equal(next.turn, actor, context);
          assert.deepEqual(next.skipped, [], context);
        } else {
          const expected = state.players[target].resting ? [target] : [];
          if (expected.length && state.smashStep === 2) expected.push(actor);
          assert.deepEqual(next.skipped, expected, context);
          assert.equal(next.turn, expected.length === 1 ? actor : target, context);
          assert.equal(next.players[actor].resting, state.smashStep === 2 && expected.length !== 2, context);
        }
      }
      next.players.forEach((updated, index) => {
        const before = state.players[index];
        assert.ok(isNumber(updated.secret), context);
        assert.equal(updated.footwork, before.footwork - Number(actor === index && decision.type === 'footwork'), context);
        assert.equal(updated.smash, before.smash - Number(actor === index && decision.type === 'start-smash'), context);
        assert.ok(updated.footwork >= 0 && updated.smash >= 0, context);
        assert.ok(candidates[index].includes(next.players[1 - index].secret), context);
        if (updated.computer) assert.deepEqual(updated.candidates, candidates[index], context);
      });
      state = next;
    }
    assert.ok(state.winner === 0 || state.winner === 1);
    assert.equal(state.history.at(-1).judgment.ins, 3);
    assert.equal(applyAction(state, { type: 'guess', actor: state.winner, digits: '123' }), state);
  }
  assert.ok(Object.values(counts).every(value => value > 0), JSON.stringify(counts));
}

for (const [kind, seed] of [['CPU vs CPU', 19235], ['CPU vs random', 5606], ['mixed skills', 3294]]) {
  test(`${ROUNDS} seeded rounds: ${kind} (seed ${seed})`, () => simulate(kind, seed));
}
