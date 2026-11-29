export const DIGITS = '1234567';

export function isNumber(value) {
  return typeof value === 'string' && /^[1-7]{3}$/.test(value) && new Set(value).size === 3;
}

export const ALL_NUMBERS = Object.freeze(Array.from(DIGITS).flatMap(first =>
  Array.from(DIGITS).flatMap(second =>
    Array.from(DIGITS, third => first + second + third))).filter(isNumber));

export function judge(secret, guess) {
  if (!isNumber(secret) || !isNumber(guess)) throw new RangeError('Invalid badminton number');
  let ins = 0;
  let nets = 0;
  for (let index = 0; index < 3; index++) {
    if (guess[index] === secret[index]) ins++;
    else if (secret.includes(guess[index])) nets++;
  }
  return { ins, nets };
}

export function formatJudgment({ ins, nets }) {
  return [ins && `${ins}인`, nets && `${nets}네트`].filter(Boolean).join(' ') || '아웃!';
}

export function reorder(digits) {
  const [a, b, c] = digits;
  return [a + b + c, a + c + b, b + a + c, b + c + a, c + a + b, c + b + a];
}

export function swapPositions(digits, first, second) {
  const swapped = [...digits];
  [swapped[first], swapped[second]] = [swapped[second], swapped[first]];
  return swapped.join('');
}

export function pick(values, random) {
  return values[Math.floor(random() * values.length)];
}
