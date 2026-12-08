export const DEFAULT_DIFFICULTY = 'medium';

export const DIFFICULTIES = Object.freeze({
  easy: Object.freeze({ label: '쉬움', description: '부담 없이 도전해요.', logic: 0.6, footwork: 1, footworkChance: 0.3, smash: 1, smashChance: 0.4 }),
  medium: Object.freeze({ label: '보통', description: '추리 실력을 키워요.', logic: 0.7, footwork: 2, footworkChance: 0.45, smash: 2, smashChance: 0.6 }),
  hard: Object.freeze({ label: '어려움', description: '뛰어난 컴퓨터와 겨뤄요.', logic: 0.8, footwork: 2, footworkChance: 0.6, smash: 2, smashChance: 0.8 }),
});

export function difficultySettings(difficulty = DEFAULT_DIFFICULTY) {
  if (!Object.hasOwn(DIFFICULTIES, difficulty)) throw new RangeError('Invalid difficulty');
  return DIFFICULTIES[difficulty];
}
