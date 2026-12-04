import { DIGITS, formatJudgment } from '../game/rules.js';
import { visibleHistory } from '../game/state.js';

export const FOOTWORK_NOTICE = '상대가 풋워크를 사용했어요! 공책에 적은 자리 단서는 지워요. 있는 숫자와 없는 숫자는 그대로예요.';

// Crop rectangles on a 1000 × 563 reference grid for the original comic.
const COMIC_CARDS = [
  [3, 40, 496, 178], [502, 40, 495, 178],
  [3, 221, 496, 165], [502, 221, 495, 165],
  [3, 389, 496, 172], [501, 389, 496, 172],
];

export function showComicCard(reader, index) {
  if (!COMIC_CARDS[index]) return;
  const [x, y, width, height] = COMIC_CARDS[index];
  const card = reader.querySelector('.comic-card');
  const crop = card.firstElementChild;
  const image = crop.firstElementChild;
  reader.dataset.card = index;
  // Preserve the source proportions while fitting every crop in the same card.
  const ratio = (width * 3344 / 1000) / (height * 1882 / 563);
  crop.style.setProperty('--crop-ratio', ratio);
  image.style.width = `${100000 / width}%`;
  image.style.left = `${-100 * x / width}%`;
  image.style.top = `${-100 * y / height}%`;
  image.alt = `놀이 규칙 만화 ${index * 2 + 1}컷과 ${index * 2 + 2}컷`;
  reader.querySelector('.comic-count').textContent = `${index + 1} / ${COMIC_CARDS.length}`;
  reader.querySelector('[data-value="-1"]').setAttribute('aria-disabled', String(index === 0));
  reader.querySelector('[data-value="1"]').setAttribute('aria-disabled', String(index === COMIC_CARDS.length - 1));
  reader.querySelector('.comic-scroll').scrollTo?.(0, 0);
}

const TECHNIQUE_PATHS = {
  footwork: 'M3 9.5l2.6 1.6a2.6 2.6 0 0 0 3.6-1.1l1.1-2 5.3 5 4.4 1.2a2 2 0 0 1 1.5 1.9v.4A1.5 1.5 0 0 1 20 18H5a2 2 0 0 1-2-2V9.5Zm.4 5.5h17.5m-9.1-5.3-1.5 1.6m3.8.5-1.5 1.5',
  smash: 'M16.8 2.8c2.8-.3 4.7 1.7 4.4 4.5-.3 2.8-2.8 5.5-5.6 5.9-2.8.3-4.7-1.6-4.4-4.4.4-2.9 2.8-5.7 5.6-6Zm-4.5 9.3-5.2 5.2m0 0-1.4-1.4-3.4 3.5 1.4 1.4 3.4-3.5Zm6.6-10.8 4.1 4.1m.7-4.8-4.1 4.1',
};

function subject(match, actor) {
  const { name } = match.players[actor];
  if (match.mode === 'computer' && actor === 0 && name === '나') return '내가';
  const last = name.charCodeAt(name.length - 1) - 0xac00;
  if (last >= 0 && last <= 11171) return name + (last % 28 ? '이' : '가');
  return name + ('2459'.includes(name.at(-1)) ? '가' : '이');
}

export function restMessage(match) {
  if (match.skipped.length === 2) return '두 선수 모두 한 차례 쉬어요.';
  if (match.skipped.length === 1) return `${subject(match, match.skipped[0])} 한 차례 쉬어요.`;
  return '';
}

function numberSlotsLabel(digits) {
  return ['세 자리 숫자', ...[0, 1, 2].map(index => digits[index] || '빈칸')].join(', ');
}

function recentComputerGuess(match) {
  for (let index = match.history.length - 1; index >= 0; index--) {
    const entry = match.history[index];
    if (!match.players[entry.actor].computer) break;
    if (entry.type === 'guess') return entry;
  }
  return null;
}

export function updateNumberEntry(entry, digits) {
  const slots = entry.querySelector('[data-slots]');
  slots.setAttribute('aria-label', numberSlotsLabel(digits));
  Array.from(slots.children).forEach((slot, index) => {
    const digit = digits[index] ?? '';
    if (slot.textContent !== digit) {
      slot.getAnimations?.().forEach(animation => animation.cancel());
      slot.textContent = digit;
    }
    slot.classList.toggle('filled', Boolean(digit));
  });
  const complete = digits.length === 3;
  for (const key of entry.querySelector('[data-keypad]').children) {
    const selected = digits.includes(key.dataset.value);
    const pressed = String(selected);
    if (key.getAttribute('aria-pressed') !== pressed) key.setAttribute('aria-pressed', pressed);
    key.disabled = complete && !selected;
  }
  entry.lastElementChild.disabled = !complete;
}

export function render(document, match, view) {
  function h(tag, attributes, ...children) {
    const element = document.createElement(tag);
    for (const [key, value] of Object.entries(attributes ?? {})) {
      if (value !== null && value !== undefined && value !== false) {
        element.setAttribute(key, value === true ? '' : value);
      }
    }
    for (const child of children.flat()) {
      if (child !== null && child !== undefined && child !== false) element.append(child);
    }
    return element;
  }

  const line = (text, className) => h('p', { class: className }, text);
  const title = text => h('h1', { tabindex: '-1', id: 'screen-title' }, text);
  const button = (action, label, options = {}) => h('button', {
    type: 'button', class: `btn ${options.class ?? ''}`, 'data-action': action, 'data-value': options.value,
    disabled: options.disabled, 'aria-pressed': options.pressed, 'aria-label': options.label,
    title: options.reason,
  }, label);

  const courtIcon = () => h('span', { class: 'court-icon', 'aria-hidden': 'true' });
  const homeIcon = () => h('span', { class: 'home-mark', 'aria-hidden': 'true' });
  const modeArrow = () => h('span', { class: 'mode-arrow', 'aria-hidden': 'true' });
  const modeIcon = mode => h('span', { class: `mode-icon mode-icon-${mode}`, 'aria-hidden': 'true' },
    h('i'), mode === 'friend' && h('i'));

  function techniqueIcon(name) {
    const element = tag => document.createElementNS('http://www.w3.org/2000/svg', tag);
    const svg = element('svg');
    for (const [attribute, value] of Object.entries({
      class: 'technique-icon', 'data-technique': name, 'aria-hidden': 'true', focusable: 'false',
      viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
      'stroke-width': '1.75', 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    })) svg.setAttribute(attribute, value);
    const path = element('path');
    path.setAttribute('d', TECHNIQUE_PATHS[name]);
    svg.append(path);
    return svg;
  }

  function header() {
    return h('header', { class: 'topbar' },
      h('div', { class: 'brand' }, courtIcon(), h('span', null, '숫자 배드민턴')),
      match && match.matchWinner === null && button('home', [homeIcon(), '처음으로'], { class: 'quiet home-button' }));
  }

  function rules() {
    const comic = h('img', {
      src: './src/assets/rules-comic.webp', alt: '',
      width: '3344', height: '1882', decoding: 'async',
    });
    const reader = h('div', { class: 'comic-reader' },
      h('div', { class: 'comic-scroll', tabindex: '0', 'aria-label': '규칙 만화' },
        h('div', { class: 'comic-card' }, h('div', { class: 'comic-crop' }, comic))),
      h('nav', { class: 'comic-nav', 'aria-label': '만화 넘기기' },
        button('comic-step', '‹ 이전', { value: '-1' }),
        h('span', { class: 'comic-count', 'aria-live': 'polite', 'aria-atomic': 'true' }),
        button('comic-step', '다음 ›', { value: '1' })));
    showComicCard(reader, 0);
    const dialog = h('dialog', { class: 'comic-dialog', 'aria-labelledby': 'comic-title' },
      h('div', { class: 'comic-toolbar' }, h('h2', { id: 'comic-title' }, '숫자 배드민턴 놀이 규칙'),
        button('comic-zoom', '더 크게', { pressed: 'false' }),
        button('comic-close', '닫기', { class: 'primary' })));
    return h('details', { class: 'rules' },
      h('summary', { class: 'comic-open' }, '규칙 보기'),
      h('div', { class: 'comic-inline' },
        reader,
        button('comic-open', '확대하기', { class: 'comic-enlarge' })),
      dialog);
  }

  function home() {
    return h('main', { class: 'home' },
      title(['숫자 ', h('br', { class: 'home-title-break' }), '배드민턴']),
      h('div', { class: 'home-rally', role: 'img', 'aria-label': '네트를 사이에 두고 배드민턴을 하는 남녀 선수' }),
      h('section', { class: 'modes', 'aria-label': '대결 방식 선택' },
        button('mode', [modeIcon('friend'), '친구와 대결', modeArrow()], { value: 'friend', class: 'mode-button' }),
        button('mode', [modeIcon('computer'), '컴퓨터와 대결', modeArrow()], { value: 'computer', class: 'mode-button' })),
      rules());
  }

  function names() {
    const friend = view.mode === 'friend';
    const label = (id, text, placeholder) => h('label', { for: id },
      h('span', null, text),
      h('input', { id, 'data-name': true, placeholder, type: 'text', autocomplete: 'off',
        'aria-describedby': 'name-hint', spellcheck: 'false' }));
    return h('main', { class: 'center-wrap' },
      h('section', { class: 'setup-panel', 'aria-labelledby': 'screen-title' },
        title('선수 이름'),
        h('p', { class: 'helper', id: 'name-hint' }, '최대 8자. 빈칸은 기본 이름으로 시작해요.'),
        h('form', { 'data-names': true },
          label('name-one', friend ? '선수 1 이름' : '내 이름', friend ? '선수 1' : '나'),
          friend && label('name-two', '선수 2 이름', '선수 2'),
          h('div', { class: 'actions' }, button('back', '뒤로', { class: 'quiet' }),
            h('button', { class: 'btn primary', type: 'submit' }, '경기 시작')))));
  }

  function scoreboard() {
    let active = null;
    if (view.screen === 'setup') active = match.setupIndex;
    if (view.screen === 'computer' || view.screen === 'play') active = match.turn;
    if (view.screen === 'result') active = view.result.actor;

    return h('section', { class: 'scoreboard', 'data-score': true, 'aria-label': '경기 점수판' },
      h('div', { class: 'score-meta' },
        h('strong', null, `${match.round}판`), h('span', null, `선공 ${match.players[match.first].name}`), h('span', { class: 'series' }, '3판 2선승')),
      h('div', { class: 'score-court' },
        match.players.map((player, index) => h('div', { class: `score-side${index === active ? ' active' : ''}` },
          h('div', { class: 'score-player' }, h('strong', { class: 'score-name' }, player.name),
            index === active && h('span', { class: 'turn-pill' },
              view.screen === 'setup' ? '숫자 설정' : view.screen === 'result' ? '결과 확인' : '현재 차례')),
          h('div', { class: 'score-total', 'data-score-winner': match.winner === index },
            h('strong', null, String(player.wins)), h('span', null, '승')),
          h('div', { class: 'score-techniques' },
            h('span', null, techniqueIcon('footwork'), `풋워크 ${player.footwork}회`),
            h('span', null, techniqueIcon('smash'), `스매시 ${player.smash}회`),
            player.resting && h('span', { class: 'rest-pill' }, '다음 차례 휴식'))))));
  }

  function slots(digits, editable = false) {
    const label = editable ? '바꿀 숫자 자리' : numberSlotsLabel(digits);
    return h('div', { class: 'slots', 'data-slots': true, role: 'group', 'aria-label': label },
      [0, 1, 2].map(index => editable
        ? button('swap', h('span', { class: 'slot-digit' }, digits[index]), {
          value: index, class: 'slot', pressed: view.swap === index ? 'true' : 'false',
          label: `${index + 1}번째 자리, 숫자 ${digits[index]}` })
        : h('span', { class: digits[index] ? 'slot filled' : 'slot' }, digits[index] || '')));
  }

  function numbers(confirmAction, label) {
    const entry = h('div', { class: 'number-entry' },
      slots(''),
      h('div', { class: 'keypad', 'data-keypad': true, role: 'group', 'aria-label': '숫자 선택 키패드' },
        [...DIGITS].map(digit => button('digit', digit, { value: digit, class: 'number-key' }))),
      button(confirmAction, label, { class: 'primary wide' }));
    updateNumberEntry(entry, view.selection);
    return entry;
  }

  function setup() {
    return h('main', { class: 'game' }, scoreboard(),
      h('section', { class: 'setup-panel secret-setup', 'aria-labelledby': 'screen-title' },
        title('비밀 숫자를 정해요'),
        line('서로 다른 숫자 3개를 골라요.', 'helper'),
        numbers('secret', '비밀 숫자 확정')));
  }

  function handoff() {
    const { name } = match.players[view.handoff.actor];
    return h('main', { class: 'center-wrap' },
      h('section', { class: 'handoff', 'aria-labelledby': 'screen-title' },
        title(`${name}에게 기기를 넘겨 주세요.`),
        button('handoff', '확인', { class: 'primary' })));
  }

  function notice() {
    return match.players[match.turn].notice && h('p', { class: 'footwork-notice', 'data-notice': true },
      techniqueIcon('footwork'), FOOTWORK_NOTICE);
  }

  function restNotice() {
    const message = restMessage(match);
    return message && h('p', { class: 'rest-notice', 'data-rest': true }, message);
  }

  function ownSecret(player) {
    return h('div', { class: 'secret' },
      h('span', null, '내 비밀 숫자'), h('strong', { 'data-secret': true, 'aria-label': view.revealed ? null : '가린 숫자 3개' },
        view.revealed ? player.secret : '●●●'),
      button('reveal', view.revealed ? '가리기' : '보기', { class: 'quiet', pressed: String(view.revealed),
        label: view.revealed ? '내 비밀 숫자 가리기' : '내 비밀 숫자 보기' }));
  }

  function skills(player) {
    const showReason = match.smashStep ? '스매시 중에는 다른 기술을 쓸 수 없어요.' : '';
    return h('div', { class: 'skills' },
      h('div', { class: 'skill-buttons' },
        button('footwork', [techniqueIcon('footwork'), '풋워크', h('small', null, `${player.footwork}회`)], {
          disabled: player.footwork === 0 || !!match.smashStep, class: 'skill',
          reason: player.footwork === 0 ? '이번 판의 풋워크를 모두 사용했어요.' : showReason,
        }),
        button('smash', [techniqueIcon('smash'), '스매시', h('small', null, `${player.smash}회`)], {
          disabled: player.smash === 0 || !!match.smashStep, class: 'skill',
          reason: player.smash === 0 ? '이번 판의 스매시를 모두 사용했어요.' : showReason,
        })),
      showReason && line(showReason, 'skill-hint'));
  }

  function playPanel() {
    const player = match.players[match.turn];
    const { smashStep } = match;
    const last = recentComputerGuess(match);
    return h('section', { class: 'play-panel', 'aria-labelledby': 'screen-title' },
      h('div', { class: 'turn-heading' },
        title(smashStep ? [techniqueIcon('smash'), '스매시 ', h('span', { class: 'smash-count' }, `${smashStep}/2`)] : '상대 숫자를 맞혀요'),
        last && h('p', { class: 'computer-judgment', 'data-computer-result': true },
          '직전 컴퓨터 판정 ', h('strong', null, `${last.digits} · ${formatJudgment(last.judgment)}`)),
        restNotice(), notice()),
      ownSecret(player),
      numbers('guess', smashStep ? '스매시 추리 확정' : '일반 추리 확정'),
      skills(player));
  }

  function resultPanel() {
    const { entry, actor, firstSmash } = view.result;
    const player = match.players[actor];
    const result = entry.type === 'guess';
    // Judgments count matches without identifying any matching positions in a guess.
    const labels = result ? formatJudgment(entry.judgment).split(' ').map(text => h('span', {
      class: `verdict-token${text.endsWith('인') ? ' verdict-in' : text.endsWith('네트') ? ' verdict-net' : ''}`,
    }, text)) : ['풋워크 완료'];
    return h('section', { class: 'result-panel', 'aria-labelledby': 'screen-title' },
      h('div', { class: 'result-content', 'data-result': true },
        title(labels.length === 2 ? [labels[0], ' ', labels[1]] : labels),
        entry.smash && line([techniqueIcon('smash'), `스매시 ${firstSmash ? '1' : '2'}/2`],
          player.computer && !firstSmash ? 'result-technique result-technique-second' : 'result-technique'),
        result && slots(entry.digits)),
      !player.computer && button('advance', firstSmash ? '두 번째 추리하기' : '차례 넘기기', { class: 'primary wide' }));
  }

  function thinkingPanel() {
    return h('section', { class: 'thinking-panel', 'aria-labelledby': 'screen-title' },
      title('컴퓨터가 생각 중이에요…'),
      match.smashStep > 0 && line([techniqueIcon('smash'), `스매시 ${match.smashStep}/2`], 'result-technique'),
      restNotice());
  }

  function history() {
    const rows = visibleHistory(match);
    return h('aside', { class: 'history', 'aria-labelledby': 'history-title' },
      h('h2', { id: 'history-title' }, '추리 기록'),
      h('ol', { 'data-history': true, class: 'rows' },
        rows.map(entry => {
          const name = match.players[entry.actor].name;
          if (entry.type === 'footwork') {
            return h('li', { class: 'history-footwork', 'data-footwork': true },
              techniqueIcon('footwork'), `${subject(match, entry.actor)} 풋워크를 사용했어요.`);
          }
          return h('li', {
            class: 'history-row', 'data-guess': true, 'data-invalid': entry.invalid,
            'data-own-guess': match.mode === 'computer' && !match.players[entry.actor].computer,
          },
            h('div', { class: 'guess-row' },
              h('span', { class: 'guess-name' }, entry.smash && [techniqueIcon('smash'), h('span', { class: 'sr-only' }, '스매시 ')], name),
              h('strong', { class: 'guess-digits' }, entry.digits),
              h('strong', { class: 'guess-result' }, formatJudgment(entry.judgment))),
            entry.invalid && line(`자리 무효 · 있는 숫자 ${entry.total}개`, 'invalid-note'));
        })),
      !rows.length && line('아직 기록이 없어요.', 'empty-history'));
  }

  function game() {
    const panels = { play: playPanel, result: resultPanel, computer: thinkingPanel };
    return h('main', { class: 'game' }, scoreboard(),
      h('div', { class: 'play-grid' }, panels[view.screen](), history()));
  }

  function over() {
    const final = match.matchWinner !== null;
    const winner = match.players[match.winner].name;
    return h('main', { class: 'game' }, scoreboard(),
      h('section', { class: 'finish-panel', 'aria-labelledby': 'screen-title' },
        title(`${winner} ${final ? '최종 승리!' : `${match.round}판 승리!`}`),
        line(formatJudgment(match.history.at(-1).judgment), 'winning-judgment'),
        h('h2', { class: 'reveal-title', id: 'reveal-title' }, '비밀 숫자'),
        h('div', { class: 'reveal-scores', 'data-reveal-scores': true, role: 'group', 'aria-labelledby': 'reveal-title' },
          match.players.map(player => h('div', null,
            h('strong', null, player.name),
            h('div', { class: 'end-digits' }, [...player.secret].map(digit => h('span', null, digit)))))),
        button(final ? 'finish-home' : 'next-round', final ? '처음으로' : '다음 판 시작', { class: 'primary' })),
      history());
  }

  function overlay() {
    const cancel = button('cancel', '취소', { class: 'quiet' });
    const smash = view.overlay === 'smash';
    let contents;
    if (view.overlay === 'home') {
      contents = [title('처음으로 갈까요?'), line('지금 경기 기록은 사라져요.', 'helper'),
        h('div', { class: 'actions' }, cancel, button('confirm-home', '처음으로', { class: 'primary' }))];
    } else if (smash) {
      contents = [title([techniqueIcon('smash'), '스매시']),
        h('p', { id: 'smash-description', class: 'helper' }, '두 번 추리해요. 모두 실패하면 다음 차례를 쉬어요.'),
        notice(), h('div', { class: 'actions' }, cancel, button('confirm-smash', '스매시 하기', { class: 'primary' }))];
    } else {
      const player = match.players[match.turn];
      contents = [title([techniqueIcon('footwork'), '풋워크']), line('두 숫자를 눌러 자리를 바꿔요.', 'helper'),
        notice(), slots(view.selection, true),
        h('div', { class: 'actions' }, cancel,
          button('confirm-footwork', '바꾼 순서 확정', { class: 'primary', disabled: view.selection === player.secret }))];
    }
    return h('main', { class: 'center-wrap modal-wrap' },
      h('section', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'screen-title',
        'aria-describedby': smash ? 'smash-description' : null, tabindex: smash ? '-1' : null }, contents));
  }

  const screens = { home, names, handoff, setup, play: game, computer: game, result: game, over };
  return h('div', { class: `layout screen-${view.screen}` }, !view.overlay && view.screen !== 'home' && header(),
    view.overlay ? overlay() : screens[view.screen]());
}
