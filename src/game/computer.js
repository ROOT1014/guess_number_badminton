import { ALL_NUMBERS, judge, pick, reorder } from './rules.js';
import { difficultySettings } from './difficulty.js';

export function filterCandidates(candidates, guess, judgment) {
  return candidates.filter(candidate => {
    const { ins, nets } = judge(candidate, guess);
    return ins === judgment.ins && nets === judgment.nets;
  });
}

export function expandCandidates(candidates) {
  return [...new Set(candidates.flatMap(reorder))];
}

export class EmptyCandidatesError extends Error {
  constructor() {
    super('컴퓨터의 추리 후보가 비어 있어 전체 후보로 복구합니다.');
  }
}

// Each attack rolls independently, including a sole candidate and both smash attacks.
export function chooseComputerGuess({ candidates, tried = [], difficulty }, random) {
  if (candidates.length === 0) throw new EmptyCandidatesError();
  const logical = random() < difficultySettings(difficulty).logic;
  if (!logical) {
    const excluded = new Set([...candidates, ...tried]);
    const alternatives = ALL_NUMBERS.filter(number => !excluded.has(number));
    if (alternatives.length) return { digits: pick(alternatives, random), strategy: 'random', fallback: false };
  }
  return { digits: pick(candidates, random), strategy: 'logical', fallback: !logical };
}

export function chooseComputerAction({ candidates, secret, lastHit, footwork, smash, smashStep, resting, ...options }, random) {
  if (resting) return null;
  if (candidates.length === 0) throw new EmptyCandidatesError();
  const settings = difficultySettings(options.difficulty);
  if (!smashStep && candidates.length > 1) {
    if (candidates.length <= 3 && smash > 0 && random() < settings.smashChance) return { type: 'start-smash' };
    if (footwork > 0 && lastHit?.ins === 2 && random() < settings.footworkChance) {
      return { type: 'footwork', digits: pick(reorder(secret).slice(1), random) };
    }
  }
  const { digits } = chooseComputerGuess({ candidates, ...options }, random);
  return { type: 'guess', digits };
}
