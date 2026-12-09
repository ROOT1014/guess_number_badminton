import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { ALL_NUMBERS, isNumber, judge, pick, reorder } from '../src/game/rules.js';
import { chooseComputerAction, chooseComputerGuess, filterCandidates, expandCandidates } from '../src/game/computer.js';
import { createMatch, applyAction, computerView } from '../src/game/state.js';
import { DIFFICULTIES } from '../src/game/difficulty.js';

// Frozen behavior from baseline c4662de, before difficulty changes.
function legacy({ candidates, secret, lastHit, footwork, smash, smashStep, resting }, random) {
  if (resting) return null;
  if (!candidates.length) throw new Error('empty legacy candidates');
  if (!smashStep && candidates.length > 1) {
    if (candidates.length <= 3 && smash > 0) return { type: 'start-smash' };
    if (footwork > 0 && lastHit?.ins === 2 && random() < .7) return { type: 'footwork', digits: pick(reorder(secret).slice(1), random) };
  }
  return { type: 'guess', digits: pick(candidates, random) };
}
function seeded(seed) {
  let value = seed >>> 0;
  return () => ((value = (Math.imul(value, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}
const ROUNDS = 10000;
const policies = ['legacy', 'hard', 'medium', 'easy'];
function summary(values) {
  assert.ok(values.length, 'empty attack sample');
  const sorted = [...values].sort((a, b) => a - b);
  const distribution = {};
  for (const n of values) distribution[n] = (distribution[n] ?? 0) + 1;
  return { count: values.length, mean: values.reduce((a, b) => a + b, 0) / values.length,
    median: (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2, distribution,
    within5Ratio: values.filter(n => n <= 5).length / values.length,
    within6Ratio: values.filter(n => n <= 6).length / values.length };
}
function selections(counts) {
  const total = counts.logical + counts.random;
  return { ...counts, logicalRatio: counts.logical / total, randomRatio: counts.random / total,
    logicalRollRatio: (counts.logical - counts.fallback) / total,
    randomRollRatio: (counts.random + counts.fallback) / total };
}
const results = { baseline: 'c4662deeb14a737c4cb561e1d3e5fd9c5b780f55', roundsPerPolicyPerExperiment: ROUNDS,
  seed: 20261208, opponent: 'frozen legacy', configuration: DIFFICULTIES,
  previousResults: 'difficulty-simulation-50-60-70.json', previousSource: 'ed4e5c1ff752a8d68a0838a2bae57c39c4d50341',
  notes: 'Independent RNG streams per player/round. Paired secrets, alternating first. Pure guessing has no skills. Full-match attack counts include winners only; losses are censored. Actual logical selections include fallback; logicalRollRatio excludes fallback. Assertions abort on errors before writing results.', guessing: {}, matches: {} };
for (const policy of policies) {
  const attacks = [];
  const counts = { logical: 0, random: 0, fallback: 0 };
  for (let round = 0; round < ROUNDS; round++) {
    const secret = pick(ALL_NUMBERS, seeded(20261208 + round * 997));
    const random = seeded(20261208 + round * 991 + 1);
    let candidates = ALL_NUMBERS;
    const tried = [];
    for (let n = 1; ; n++) {
      assert.ok(n <= 1000, `guess loop ${policy} ${round}`);
      const choice = policy === 'legacy' ? { digits: pick(candidates, random), strategy: 'logical', fallback: false }
        : chooseComputerGuess({ candidates, tried, difficulty: policy }, random);
      assert.ok(isNumber(choice.digits));
      assert.ok(!tried.includes(choice.digits));
      tried.push(choice.digits);
      counts[choice.strategy]++;
      counts.fallback += Number(choice.fallback);
      const judgment = judge(secret, choice.digits);
      candidates = filterCandidates(candidates, choice.digits, judgment);
      assert.ok(candidates.includes(secret));
      if (judgment.ins === 3) { attacks.push(n); break; }
    }
  }
  results.guessing[policy] = { ...summary(attacks), ...selections(counts), errors: 0 };

  const winningAttacks = [];
  const skills = { footwork: 0, smash: 0 };
  const choices = { logical: 0, random: 0, fallback: 0 };
  let wins = 0;
  for (let round = 0; round < ROUNDS; round++) {
    const setupRandom = seeded(20261208 + round * 997);
    const humanSecret = pick(ALL_NUMBERS, setupRandom);
    const computerSecret = pick(ALL_NUMBERS, setupRandom);
    const streams = [seeded(20261208 + round * 991 + 2), seeded(20261208 + round * 991 + 1)];
    let state = createMatch({ mode: 'computer', names: ['baseline', policy], first: round % 2,
      computerSecret, difficulty: policy === 'legacy' ? 'medium' : policy });
    state = applyAction(state, { type: 'secret', actor: 0, digits: humanSecret });
    let opponentCandidates = ALL_NUMBERS;
    let n = 0;
    for (let actions = 0; state.phase === 'play'; actions++) {
      assert.ok(actions < 1000, `match loop ${policy} ${round}`);
      const actor = state.turn;
      const view = actor === 0 ? { ...computerView(state, actor), candidates: opponentCandidates } : computerView(state, actor);
      const draws = [];
      const random = () => { const value = streams[actor](); draws.push(value); return value; };
      const action = actor === 0 || policy === 'legacy' ? legacy(view, random) : chooseComputerAction(view, random);
      if (action.type === 'guess') assert.ok(isNumber(action.digits));
      if (actor === 1) {
        if (action.type === 'footwork') skills.footwork++;
        if (action.type === 'start-smash') skills.smash++;
        if (action.type === 'guess') {
          n++;
          assert.ok(!view.tried.includes(action.digits), `${policy}: repeated attack`);
          const logical = view.candidates.includes(action.digits);
          choices[logical ? 'logical' : 'random']++;
          if (policy !== 'legacy' && logical && draws.at(-2) >= DIFFICULTIES[policy].logic) choices.fallback++;
        }
      }
      const next = applyAction(state, { ...action, actor });
      assert.notEqual(next, state);
      if (actor === 0 && action.type === 'guess') opponentCandidates = filterCandidates(opponentCandidates, action.digits, next.history.at(-1).judgment);
      if (actor === 1 && action.type === 'footwork') opponentCandidates = expandCandidates(opponentCandidates);
      assert.ok(opponentCandidates.includes(next.players[1].secret));
      assert.ok(next.players[1].candidates.includes(next.players[0].secret));
      state = next;
    }
    assert.ok(state.winner === 0 || state.winner === 1);
    assert.equal(state.history.at(-1).judgment.ins, 3);
    if (state.winner === 1) { wins++; winningAttacks.push(n); }
  }
  results.matches[policy] = { wins, winRate: wins / ROUNDS, winningAttacks: summary(winningAttacks),
    meanFootwork: skills.footwork / ROUNDS, meanSmash: skills.smash / ROUNDS, ...selections(choices), errors: 0 };
  console.log(policy, JSON.stringify({ attacks: results.guessing[policy].mean, winRate: wins / ROUNDS,
    footwork: skills.footwork / ROUNDS, smash: skills.smash / ROUNDS }));
}
// The archived pre-adjustment run is immutable; verify its common baseline still reproduces.
const previous = JSON.parse(await readFile(new URL(`../reports/${results.previousResults}`, import.meta.url), 'utf8'));
for (const experiment of ['guessing', 'matches']) {
  for (const [key, value] of Object.entries(previous[experiment].legacy)) {
    if (key === 'winningAttacks') {
      for (const [metric, expected] of Object.entries(value)) assert.deepEqual(results[experiment].legacy[key][metric], expected);
    } else assert.deepEqual(results[experiment].legacy[key], value);
  }
}
for (const [stronger, weaker] of [['legacy', 'hard'], ['hard', 'medium'], ['medium', 'easy']]) {
  assert.ok(results.guessing[stronger].mean < results.guessing[weaker].mean, `${stronger} vs ${weaker}: guessing order`);
  assert.ok(results.matches[stronger].winRate > results.matches[weaker].winRate, `${stronger} vs ${weaker}: win-rate order`);
}
await mkdir(new URL('../reports/', import.meta.url), { recursive: true });
await writeFile(new URL('../reports/difficulty-simulation.json', import.meta.url), JSON.stringify(results, null, 2) + '\n');
