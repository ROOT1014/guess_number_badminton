import { judge, pick, reorder } from './rules.js';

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

export function chooseComputerAction({ candidates, secret, lastHit, footwork, smash, smashStep, resting }, random) {
  if (resting) return null;
  if (candidates.length === 0) throw new EmptyCandidatesError();
  if (!smashStep && candidates.length > 1) {
    if (candidates.length <= 3 && smash > 0) return { type: 'start-smash' };
    if (footwork > 0 && lastHit?.ins === 2 && random() < 0.7) {
      return { type: 'footwork', digits: pick(reorder(secret).slice(1), random) };
    }
  }
  return { type: 'guess', digits: pick(candidates, random) };
}
