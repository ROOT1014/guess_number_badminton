import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import * as ui from '../src/ui/controller.js';
import { createMatch, applyAction } from '../src/game/state.js';

function fixture(random = () => 0) {
  const { window } = new JSDOM('<main id="app"></main>', { url: 'https://example.invalid/' });
  const { document } = window;
  const pending = new Map();
  const callbacks = [];
  let nextId = 0;
  ui.mountGame(document.querySelector('#app'), {
    random,
    setTimer(fn, ms) {
      assert.ok(ms >= 1000);
      callbacks.push(fn);
      pending.set(++nextId, fn);
      return nextId;
    },
    clearTimer(id) { pending.delete(id); },
  });
  const query = selector => document.querySelector(selector);
  const button = (action, value) => query(`[data-action="${action}"]${value === undefined ? '' : `[data-value="${value}"]`}`);
  const click = (action, value) => {
    const element = button(action, value);
    assert.ok(element, `missing button ${action} ${value ?? ''}`);
    assert.equal(element.disabled, false, `disabled button ${action}`);
    element.click();
  };
  const digits = value => [...value].forEach(digit => click('digit', digit));
  const names = (mode, values = []) => {
    click('mode', mode);
    document.querySelectorAll('input[data-name]').forEach((input, index) => { input.value = values[index] ?? ''; });
    query('form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  };
  const ready = (a = '625', b = '347') => {
    names('friend');
    digits(a); click('secret'); click('handoff');
    digits(b); click('secret'); click('handoff');
  };
  const guess = value => { digits(value); click('guess'); };
  const pass = () => { click('advance'); button('handoff')?.click(); };
  const data = selector => query(selector)?.textContent;
  const runTimer = () => {
    const [id, fn] = pending.entries().next().value;
    pending.delete(id);
    fn();
  };
  return { window, document, query, button, click, digits, names, ready, guess, pass, data, pending, callbacks, runTimer };
}

test('home rules show a single infographic and an accessible viewer', () => {
  const f = fixture();
  assert.equal(f.query('dialog').open, false);
  assert.equal(f.query('.rules summary').textContent, '규칙 보기');
  assert.equal(f.button('rules-open').textContent, '확대하기');
  assert.equal(f.query('.rules-inline img').getAttribute('width'), '2400');
  assert.equal(f.query('.rules-inline img').getAttribute('height'), '1800');
  assert.equal(f.query('.rules').querySelectorAll('img').length, 1);
  assert.equal(f.query('dialog').getAttribute('aria-labelledby'), 'rules-title');
  assert.match(f.data('.rules-reader'), /쉬움 컴퓨터.*각각 1회.*내 기술.*각각 2회/);
});

test('computer selection offers three difficulties with medium default; friend offers none', () => {
  const f = fixture();
  f.click('mode', 'computer');
  assert.equal(f.document.querySelectorAll('input[name=difficulty]').length, 3);
  assert.equal(f.query('input[name=difficulty]:checked').value, 'medium');
  assert.match(f.data('fieldset'), /쉬움.*부담 없이 도전해요.*보통.*추리 실력을 키워요.*어려움.*뛰어난 컴퓨터와 겨뤄요/s);
  assert.doesNotMatch(f.data('fieldset'), /%|60|70|80/);
  const friend = fixture();
  friend.names('friend');
  assert.equal(friend.query('[data-difficulty], input[name=difficulty]'), null);
});

for (const [difficulty, label, uses] of [['easy', '쉬움', 1], ['medium', '보통', 2], ['hard', '어려움', 2]]) {
  test(`${difficulty} starts, stays locked through rounds and resets on home`, () => {
    const f = fixture();
    f.click('mode', 'computer');
    f.query(`input[value=${difficulty}]`).click();
    f.query('input[data-name]').value = '수빈';
    f.query('form').dispatchEvent(new f.window.Event('submit', { bubbles: true, cancelable: true }));
    assert.equal(f.data('[data-difficulty]'), `난이도 ${label}`);
    assert.equal(f.query('input[name=difficulty]'), null);
    assert.match(f.data('[data-score]'), new RegExp(`컴퓨터.*풋워크 ${uses}회.*스매시 ${uses}회`));
    f.digits('765'); f.click('secret'); f.guess('123');
    f.click('next-round');
    assert.equal(f.data('[data-difficulty]'), `난이도 ${label}`);
    f.click('home'); f.click('confirm-home'); f.click('mode', 'computer');
    assert.equal(f.query('input[name=difficulty]:checked').value, 'medium');
  });
}

test('handoff removes secrets, the keypad and results from the DOM and resets reveal', () => {
  const f = fixture();
  f.names('friend');
  f.digits('625'); f.click('secret');
  assert.match(f.data('h1'), /선수 2에게 기기를 넘겨 주세요/);
  assert.equal(f.data('[role=status]'), '');
  assert.equal(f.query('[data-secret]'), null);
  assert.equal(f.query('[data-keypad]'), null);
  assert.equal(f.query('[data-result]'), null);
  assert.equal(f.document.activeElement, f.query('h1'));
  f.click('handoff'); f.digits('347'); f.click('secret'); f.click('handoff');
  assert.equal(f.data('[data-secret]'), '●●●');
  f.click('reveal');
  assert.equal(f.data('[data-secret]'), '625');
  f.guess('123'); f.click('advance');
  assert.equal(f.query('[data-secret], [data-keypad], [data-result], [data-history]'), null);
  f.click('handoff');
  assert.equal(f.data('[data-secret]'), '●●●');
  f.click('reveal');
  assert.equal(f.data('[data-secret]'), '347');
});

test('keypad clears a selected number and preserves order while limiting the length', () => {
  const f = fixture();
  f.names('computer');
  f.digits('625');
  assert.equal(f.button('digit', '7').disabled, true);
  f.click('digit', '2');
  assert.equal(f.button('secret').disabled, true);
  f.click('digit', '7');
  assert.equal(f.data('[data-slots]'), '657');
});

test('selecting digits updates their state without replacing any controls or match panels', () => {
  const f = fixture();
  f.ready();
  const key = f.button('digit', '2');
  const score = f.query('[data-score]');
  const history = f.query('[data-history]');
  const confirm = f.button('guess');
  key.focus();
  key.click();
  assert.equal(f.document.activeElement, key);
  assert.equal(f.button('digit', '2'), key);
  assert.equal(key.getAttribute('aria-pressed'), 'true');
  assert.equal(f.query('[data-score]'), score);
  assert.equal(f.query('[data-history]'), history);
  f.digits('67');
  assert.equal(f.data('[data-slots]'), '267');
  assert.match(f.query('[data-slots]').getAttribute('aria-label'), /2, 6, 7/);
  assert.equal(f.button('guess'), confirm);
  assert.equal(confirm.disabled, false);
  assert.equal(f.button('digit', '1').disabled, true);
  key.click();
  assert.equal(f.data('[data-slots]'), '67');
  assert.equal(confirm.disabled, true);
  assert.equal(f.button('digit', '1').disabled, false);
});

test('footwork and smash use the same pictograms in scores, controls, dialogs, and history', () => {
  const f = fixture();
  f.ready();
  const pictogram = (root, name) => {
    const svg = root.querySelector(`svg[data-technique="${name}"]`);
    assert.ok(svg, `Missing ${name} pictogram`);
    assert.equal(svg.namespaceURI, 'http://www.w3.org/2000/svg');
    assert.equal(svg.getAttribute('aria-hidden'), 'true');
  };
  pictogram(f.query('[data-score]'), 'footwork');
  pictogram(f.query('[data-score]'), 'smash');
  pictogram(f.button('footwork'), 'footwork');
  pictogram(f.button('smash'), 'smash');
  assert.doesNotMatch(f.data('#app'), /[🦶⚡]/u);

  f.click('footwork');
  pictogram(f.query('[role=dialog] h1'), 'footwork');
  f.click('swap', '0'); f.click('swap', '2'); f.click('confirm-footwork');
  f.pass();
  pictogram(f.query('[data-notice]'), 'footwork');
  pictogram(f.query('[data-footwork]'), 'footwork');

  f.click('smash');
  pictogram(f.query('[role=dialog] h1'), 'smash');
  f.click('confirm-smash');
  pictogram(f.query('h1'), 'smash');
  f.guess('127');
  pictogram(f.query('.result-technique'), 'smash');
  pictogram(f.query('[data-guess]'), 'smash');
  assert.match(f.data('[data-guess] .sr-only'), /스매시/);
  assert.doesNotMatch(f.data('#app'), /[🦶⚡]/u);
});

test('footwork allows multiple swaps, rejects the original order, and cancel spends nothing', () => {
  const f = fixture();
  f.ready();
  f.click('footwork');
  assert.equal(f.button('confirm-footwork').disabled, true);
  f.click('swap', '0'); f.click('swap', '2');
  assert.equal(f.data('[data-slots]'), '526');
  f.click('swap', '0'); f.click('swap', '2');
  assert.equal(f.button('confirm-footwork').disabled, true);
  f.click('swap', '0'); f.click('swap', '1');
  f.click('cancel');
  f.click('reveal');
  assert.equal(f.data('[data-secret]'), '625');
  assert.match(f.button('footwork').textContent, /2회/);
  f.click('footwork'); f.click('swap', '0'); f.click('swap', '2'); f.click('confirm-footwork');
  assert.match(f.data('[data-result]'), /풋워크/);
  f.pass();
  assert.match(f.data('[data-notice]'), /공책에 적은 자리 단서/);
  assert.match(f.data('[role=status]'), /공책에 적은 자리 단서/);
});

test('smash confirmation is cancelable and two results are separately confirmed', () => {
  const f = fixture();
  f.ready();
  f.click('smash'); f.click('cancel');
  assert.match(f.button('smash').textContent, /2회/);
  f.click('smash');
  const old = f.button('confirm-smash');
  old.click(); old.click();
  assert.equal(f.button('cancel'), null);
  assert.equal(f.button('smash').disabled, true);
  assert.match(f.data('h1'), /스매시 1\/2/);
  assert.match(f.data('[data-score]'), /스매시 1회/);
  const previousScore = f.data('[data-score]');
  f.digits('123');
  const confirm = f.button('guess');
  confirm.click(); confirm.click();
  assert.equal(f.query('[data-keypad]'), null);
  assert.equal(f.query('[data-history]').querySelectorAll('[data-guess]').length, 1);
  assert.match(f.data('[data-result]'), /1네트/);
  f.click('advance');
  assert.match(f.data('h1'), /스매시 2\/2/);
  assert.equal(f.data('[data-score]'), previousScore);
  f.guess('124'); f.pass();
  f.click('reveal'); f.guess('123'); f.click('advance');
  assert.equal(f.button('handoff'), null);
  assert.match(f.data('[data-rest]'), /선수 1.*쉬어요/);
  assert.match(f.data('[role=status]'), /선수 1.*쉬어요/);
  assert.equal(f.data('[data-secret]'), '●●●');
});

test('canceling a dialog returns keyboard focus to the button that opened it', () => {
  const f = fixture();
  f.ready();
  f.digits('62');
  for (const action of ['smash', 'footwork', 'home']) {
    const opener = f.button(action);
    opener.focus();
    opener.click();
    const dialog = f.query('[role=dialog]');
    assert.ok(dialog.contains(f.document.activeElement));
    f.document.activeElement.dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(f.query('[role=dialog]'), null);
    assert.equal(f.document.activeElement, f.button(action));
    assert.equal(f.data('[data-slots]'), '62');
  }
});

test('opening smash focuses a dialog that describes the missed-turn consequence', () => {
  const f = fixture();
  f.ready();
  f.click('smash');
  const dialog = f.query('[role=dialog]');
  const description = f.document.getElementById(dialog.getAttribute('aria-describedby'));
  assert.match(description?.textContent ?? '', /모두 실패하면 다음 차례를 쉬어요/);
  assert.equal(f.document.activeElement, dialog);
  const previous = new f.window.KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true });
  dialog.dispatchEvent(previous);
  assert.equal(f.document.activeElement, f.button('confirm-smash'));
});

test('computer thinking disables play and home cancels the timer and any stale callback', () => {
  const f = fixture(() => 0.99);
  f.names('computer', ['수빈']);
  f.digits('625'); f.click('secret');
  assert.match(f.data('h1'), /생각 중/);
  assert.equal(f.query('[data-keypad]'), null);
  assert.equal(f.pending.size, 1);
  f.click('home'); f.click('cancel');
  assert.equal(f.pending.size, 1);
  f.click('home'); f.click('confirm-home');
  assert.equal(f.pending.size, 0);
  for (const callback of f.callbacks) callback();
  assert.match(f.data('h1'), /숫자 배드민턴/);
  assert.equal(f.window.localStorage.length + f.window.sessionStorage.length, 0);
  assert.equal(f.document.cookie, '');
});

test('the previous computer judgment stays above the keypad until the player submits', () => {
  const f = fixture();
  f.names('computer');
  f.digits('765'); f.click('secret');
  f.guess('712'); f.click('advance');
  f.runTimer();
  assert.equal(f.data('h1'), '아웃!');
  f.runTimer();
  assert.match(f.data('[data-computer-result]'), /컴퓨터.*123.*아웃!/);
  assert.ok(f.query('[data-computer-result]').compareDocumentPosition(f.query('[data-keypad]')) &
    f.window.Node.DOCUMENT_POSITION_FOLLOWING);
  f.digits('234');
  assert.match(f.data('[data-computer-result]'), /123.*아웃!/);
  f.click('guess');
  assert.equal(f.query('[data-computer-result]'), null);
});

test('a second computer turn with footwork keeps its preceding judgment visible', () => {
  const rolls = [0, 0, 0.9, 0, 0, 0];
  const f = fixture(() => rolls.shift() ?? 0);
  f.names('computer');
  f.digits('765'); f.click('secret');
  f.click('smash'); f.click('confirm-smash');
  f.guess('712'); f.click('advance');
  f.guess('124'); f.click('advance');
  f.runTimer();
  assert.equal(f.data('h1'), '아웃!');
  f.runTimer(); f.runTimer();
  assert.equal(f.data('h1'), '풋워크 완료');
  f.runTimer();
  assert.match(f.data('[data-computer-result]') ?? '', /123 · 아웃!/);
  assert.match(f.data('[data-notice]'), /풋워크/);
});

test('computer timers keep keyboard focus on the existing home button', () => {
  const f = fixture();
  f.names('computer');
  f.digits('765'); f.click('secret');
  f.guess('712'); f.click('advance');
  const home = f.button('home');
  home.focus();
  f.runTimer();
  assert.equal(f.data('h1'), '아웃!');
  assert.equal(f.document.activeElement, home);
  assert.match(f.data('[role=status]'), /컴퓨터, 아웃!/);
  f.runTimer();
  assert.equal(f.data('h1'), '상대 숫자를 맞혀요');
  assert.equal(f.document.activeElement, home);
  assert.match(f.data('[role=status]'), /나의 차례/);
});

test('next round updates the first player and no old computer callback can act', () => {
  const f = fixture(() => 0.999);
  f.names('computer');
  f.digits('765'); f.click('secret');
  f.runTimer();
  assert.match(f.data('h1'), /컴퓨터.*승리/);
  assert.equal(f.pending.size, 0);
  f.click('next-round');
  for (const callback of f.callbacks) callback();
  assert.match(f.data('h1'), /비밀 숫자/);
  assert.match(f.data('[data-score]'), /2판.*선공.*나/);
  assert.equal(f.query('[data-guess]'), null);
  f.digits('625'); f.click('secret');
  assert.equal(f.pending.size, 0);
  assert.match(f.data('h1'), /상대 숫자/);
});

test('identical names, defaults, name length and special characters are rendered as plain text', () => {
  const f = fixture();
  f.names('friend', ['<script>', '<script>']);
  assert.match(f.data('[data-score]'), /<script> \(1\).*<script> \(2\)/);
  assert.equal(f.query('script'), null);
  const solo = fixture();
  solo.names('computer', ['컴퓨터']);
  assert.match(solo.data('[data-score]'), /컴퓨터 \(나\)/);
  const defaults = fixture();
  defaults.names('friend', [' ', '123456789']);
  assert.match(defaults.data('[data-score]'), /선수 1.*12345678/);
  assert.doesNotMatch(defaults.data('[data-score]'), /123456789/);
});

test('names that look identical in composed and decomposed Hangul are distinguished', () => {
  const f = fixture();
  f.names('friend', ['가나', '가나']);
  assert.match(f.data('[data-score]'), /가나 \(1\).*가나 \(2\)/);
});

test('the actual computer player path logs a generic error and plays from a restored candidate set', () => {
  const setup = createMatch({ mode: 'computer', names: ['수빈', '컴퓨터'], first: 1, computerSecret: '625' });
  const match = applyAction(setup, { type: 'secret', actor: 0, digits: '765' });
  const broken = { ...match, players: [match.players[0], { ...match.players[1], candidates: [] }] };
  const messages = [];
  const { state, action } = ui.planComputerTurn(broken, () => 0, message => messages.push(message));
  assert.equal(messages.length, 1);
  assert.doesNotMatch(messages[0], /수빈|765|625/);
  assert.equal(state.players[1].candidates.length, 210);
  assert.deepEqual(action, { type: 'guess', digits: '123' });
});

test('history preserves early and trailing footwork with at most eight guesses and valid OUT clues', () => {
  const f = fixture();
  f.ready('123', '456');
  f.click('footwork'); f.click('swap', '0'); f.click('swap', '1'); f.click('confirm-footwork');
  assert.match(f.data('[data-history]'), /선수 1이 풋워크/);
  f.pass();
  for (let i = 0; i < 10; i++) { f.guess('567'); f.pass(); }
  f.click('footwork'); f.click('swap', '1'); f.click('swap', '2'); f.click('confirm-footwork');
  const history = f.query('[data-history]');
  assert.equal(history.querySelectorAll('[data-guess]').length, 8);
  assert.equal(history.querySelectorAll('[data-footwork]').length, 1);
  assert.match(history.lastElementChild.textContent, /선수 2이 풋워크|선수 2가 풋워크/);
  assert.equal(history.querySelectorAll('[data-invalid]').length, 4);
  assert.match(history.querySelector('[data-invalid]').textContent, /자리 무효 · 있는 숫자 2개/);
  const outs = [...history.querySelectorAll('[data-guess]')].filter(item => item.textContent.includes('아웃!'));
  assert.equal(outs.length, 4);
  assert.ok(outs.every(item => !item.hasAttribute('data-invalid')));
});

test('footwork before the first displayed guess is omitted once a guess exists', () => {
  const f = fixture();
  f.ready();
  f.click('footwork'); f.click('swap', '0'); f.click('swap', '1'); f.click('confirm-footwork'); f.pass();
  assert.equal(f.document.querySelectorAll('[data-footwork]').length, 1);
  f.guess('123');
  assert.equal(f.document.querySelectorAll('[data-footwork]').length, 0);
});

test('setup and footwork do not announce private digits in the live status', () => {
  const f = fixture();
  f.names('friend');
  f.digits('625');
  assert.doesNotMatch(f.data('[role=status]'), /6.*2.*5/);
  f.click('secret'); f.click('handoff'); f.digits('347'); f.click('secret'); f.click('handoff');
  f.click('footwork'); f.click('swap', '0'); f.click('swap', '2');
  assert.doesNotMatch(f.data('[role=status]'), /5.*2.*6/);
});

test('a 2–0 friend match reveals both secrets per round and ends without a third round', () => {
  const f = fixture();
  f.ready();
  f.guess('347');
  assert.match(f.data('h1'), /선수 1.*승리/);
  assert.match(f.data('[data-reveal-scores]'), /625.*347/);
  f.click('next-round');
  f.digits('517'); f.click('secret'); f.click('handoff');
  f.digits('263'); f.click('secret');
  assert.equal(f.button('handoff'), null);
  f.guess('123'); f.pass(); f.guess('263');
  assert.match(f.data('h1'), /선수 1.*최종 승리/);
  assert.equal(f.button('next-round'), null);
  f.click('finish-home');
  assert.match(f.data('h1'), /숫자 배드민턴/);
});

test('player two hands the device back to player one before the next secret is entered', () => {
  const f = fixture();
  f.ready();
  f.guess('123');
  f.pass();
  f.guess('625');
  assert.match(f.data('h1'), /선수 2 1판 승리/);
  f.click('next-round');
  assert.match(f.data('h1'), /선수 1에게 기기를 넘겨 주세요/);
  assert.equal(f.query('[data-keypad], [data-reveal-scores]'), null);
  f.click('handoff');
  assert.match(f.data('h1'), /비밀 숫자를 정해요/);
  assert.match(f.data('[data-score]'), /2판선공 선수 2/);
});

test('a fresh tap can start the next round even when Chrome counts it as a second click', () => {
  const f = fixture();
  f.ready();
  f.digits('347');
  const press = (button, detail, y) =>
    button.dispatchEvent(new f.window.MouseEvent('click', { bubbles: true, detail, clientX: 195, clientY: y }));
  press(f.button('guess'), 1, 462);
  const next = f.button('next-round');
  press(next, 2, 462);
  assert.match(f.data('h1'), /선수 1 1판 승리/);
  press(next, 3, 457);
  assert.match(f.data('h1'), /비밀 숫자를 정해요/);
  assert.match(f.data('[data-score]'), /2판/);
  press(next, 4, 457);
  assert.match(f.data('[data-score]'), /2판/);
});

test('tapping through a handoff cannot select a digit for the next player', () => {
  const f = fixture();
  f.names('friend');
  f.digits('625');
  f.click('secret');
  const press = (button, detail, x, y) =>
    button.dispatchEvent(new f.window.MouseEvent('click', { bubbles: true, detail, clientX: x, clientY: y }));
  press(f.button('handoff'), 1, 195, 367);
  press(f.button('digit', '4'), 2, 197, 366);
  assert.equal(f.data('[data-slots]'), '');
  press(f.button('digit', '4'), 3, 195, 362);
  assert.equal(f.data('[data-slots]'), '4');
  press(f.button('digit', '4'), 4, 195, 362);
  assert.equal(f.data('[data-slots]'), '');
});

test('scrolling to the next-round button permits a fresh tap at the previous viewport coordinates', () => {
  const f = fixture();
  f.ready();
  f.digits('347');
  const press = (button, detail) => button.dispatchEvent(new f.window.MouseEvent('click', {
    bubbles: true, detail, clientX: 320, clientY: 180,
  }));
  press(f.button('guess'), 1);
  Object.defineProperty(f.window, 'scrollY', { configurable: true, value: 240 });
  press(f.button('next-round'), 2);
  assert.match(f.data('h1'), /비밀 숫자를 정해요/);
  assert.match(f.data('[data-score]'), /2판/);
});
