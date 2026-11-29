import { ALL_NUMBERS, isNumber, judge, reorder } from './rules.js';
import { expandCandidates, filterCandidates } from './computer.js';

function prepareRound(state, first, computerSecret) {
  return {
    ...state, first, turn: null, setupIndex: 0, phase: 'setup', smashStep: 0,
    history: [], skipped: [], winner: null, matchWinner: null,
    players: state.players.map(player => ({
      ...player,
      secret: player.computer ? computerSecret : null,
      candidates: player.computer ? ALL_NUMBERS : null,
      footwork: 2, smash: 2, resting: false, notice: false, epoch: 0,
    })),
  };
}

export function createMatch({ mode, names, first, computerSecret }) {
  if (mode === 'computer' && !isNumber(computerSecret)) throw new RangeError('Invalid computer secret');
  const players = names.map((name, index) => ({ name, wins: 0, computer: mode === 'computer' && index === 1 }));
  return prepareRound({ mode, players, round: 1 }, first, computerSecret);
}

function patchPlayer(state, index, changes) {
  state.players[index] = { ...state.players[index], ...changes };
}

function finishTurn(state, actor) {
  state.smashStep = 0;
  state.turn = 1 - actor;
  // Each of the two players can have at most one pending rest.
  for (let i = 0; i < 2 && state.players[state.turn].resting; i++) {
    const skipped = state.turn;
    state.skipped.push(skipped);
    patchPlayer(state, skipped, { resting: false });
    state.turn = 1 - skipped;
  }
  return state;
}

function submitGuess(state, { actor, digits }) {
  const target = 1 - actor;
  const opponent = state.players[target];
  const player = state.players[actor];
  const judgment = judge(opponent.secret, digits);
  const entry = { type: 'guess', actor, digits, judgment, epoch: opponent.epoch, smash: state.smashStep > 0 };
  state.history = [...state.history, entry];
  const changes = { notice: false };
  if (player.computer) changes.candidates = filterCandidates(player.candidates, digits, judgment);
  if (judgment.ins === 3) {
    patchPlayer(state, actor, { ...changes, wins: player.wins + 1 });
    state.phase = 'over';
    state.winner = actor;
    state.smashStep = 0;
    if (state.players[actor].wins === 2) state.matchWinner = actor;
    return state;
  }
  if (state.smashStep === 1) {
    patchPlayer(state, actor, changes);
    state.smashStep = 2;
    return state;
  }
  patchPlayer(state, actor, { ...changes, resting: state.smashStep === 2 });
  return finishTurn(state, actor);
}

export function applyAction(state, action) {
  const { type, actor, digits } = action;
  if (type === 'next-round' && state.phase === 'over' && state.matchWinner === null) {
    if (state.mode === 'computer' && !isNumber(digits)) return state;
    return prepareRound({ ...state, round: state.round + 1 }, 1 - state.first, digits);
  }
  if (state.phase === 'setup') {
    if (type !== 'secret' || actor !== state.setupIndex || !isNumber(digits)) return state;
    const next = { ...state, players: [...state.players] };
    patchPlayer(next, actor, { secret: digits });
    if (next.players.every(player => player.secret)) {
      next.phase = 'play';
      next.turn = next.first;
      next.setupIndex = null;
    } else {
      next.setupIndex = 1;
    }
    return next;
  }
  if (state.phase !== 'play' || actor !== state.turn) return state;
  const player = state.players[actor];
  if (player.resting) return state;
  const next = { ...state, players: [...state.players], skipped: [] };
  if (type === 'guess' && isNumber(digits)) return submitGuess(next, action);
  if (type === 'recover-candidates' && player.computer && player.candidates.length === 0) {
    patchPlayer(next, actor, { candidates: ALL_NUMBERS });
    return next;
  }
  if (state.smashStep > 0) return state;
  if (type === 'start-smash' && player.smash > 0) {
    patchPlayer(next, actor, { smash: player.smash - 1, notice: false });
    next.smashStep = 1;
    return next;
  }
  if (type === 'footwork' && player.footwork > 0 && digits !== player.secret && reorder(player.secret).includes(digits)) {
    patchPlayer(next, actor, { secret: digits, footwork: player.footwork - 1, notice: false, epoch: player.epoch + 1 });
    const target = 1 - actor;
    const opponent = state.players[target];
    patchPlayer(next, target, { notice: true, candidates: opponent.computer ? expandCandidates(opponent.candidates) : null });
    next.history = [...next.history, { type, actor }];
    return finishTurn(next, actor);
  }
  return state;
}

export function visibleHistory(state) {
  const { history, players } = state;
  let guesses = 0;
  let start = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].type !== 'guess') continue;
    start = i;
    if (++guesses === 8) break;
  }
  return history.slice(start).map(entry => {
    if (entry.type === 'footwork') return entry;
    const total = entry.judgment.ins + entry.judgment.nets;
    return { ...entry, total, invalid: total > 0 && entry.epoch !== players[1 - entry.actor].epoch };
  });
}

export function computerView(state, actor) {
  const { candidates, secret, epoch, footwork, smash, resting } = state.players[actor];
  const lastHit = state.history.findLast(entry => entry.type === 'guess' && entry.actor !== actor && entry.epoch === epoch);
  return { candidates, secret, footwork, smash, resting, smashStep: state.smashStep, lastHit: lastHit?.judgment };
}
