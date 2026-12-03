import { ALL_NUMBERS, formatJudgment, pick, swapPositions } from '../game/rules.js';
import { applyAction, computerView, createMatch } from '../game/state.js';
import { chooseComputerAction, EmptyCandidatesError } from '../game/computer.js';
import { FOOTWORK_NOTICE, render, restMessage, showComicCard, updateNumberEntry } from './render.js';

const LIMIT = 8;
const REPEAT_TAP_RADIUS = 4;

function limitName(value) {
  return [...value.normalize('NFC')].slice(0, LIMIT).join('');
}

function readNames(form, mode) {
  const values = [...form.querySelectorAll('input')].map(field => limitName(field.value.trim()));
  if (mode === 'computer') return [values[0] === '컴퓨터' ? '컴퓨터 (나)' : values[0] || '나', '컴퓨터'];
  const [first, second] = [values[0] || '선수 1', values[1] || '선수 2'];
  return first === second ? [`${first} (1)`, `${second} (2)`] : [first, second];
}

export function planComputerTurn(state, random, reportError = console.error) {
  const actor = state.turn;
  try {
    return { state, action: chooseComputerAction(computerView(state, actor), random) };
  } catch (error) {
    if (!(error instanceof EmptyCandidatesError)) throw error;
    reportError(error.message);
    const recovered = applyAction(state, { type: 'recover-candidates', actor });
    return { state: recovered, action: chooseComputerAction(computerView(recovered, actor), random) };
  }
}

export function mountGame(root, {
  random = Math.random,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  delay = 1000,
  resultDelay = 1500,
} = {}) {
  const document = root.ownerDocument;
  const frame = document.createElement('div');
  const live = document.createElement('p');
  live.className = 'sr-only';
  live.setAttribute('role', 'status');
  live.setAttribute('aria-live', 'polite');
  live.setAttribute('aria-atomic', 'true');
  root.replaceChildren(frame, live);

  let match = null;
  const view = { screen: 'home', mode: null, selection: '', priorSelection: '', revealed: false, overlay: null, swap: null, handoff: null, result: null };
  let timer = null;
  let revision = 0;
  let lastPointer = null;

  function paint({ focus = false, retainFocus = false, restoreAction, announcement, motion } = {}) {
    const active = document.activeElement;
    const current = frame.firstElementChild;
    const header = current?.firstElementChild;
    const next = render(document, match, view);
    const keepHeader = retainFocus && header?.matches('.topbar') && header.contains(active)
      && header.isEqualNode(next.firstElementChild);
    if (keepHeader) {
      current.className = next.className;
      current.lastElementChild.replaceWith(next.lastElementChild);
    } else {
      const shouldFocus = focus && (!retainFocus || frame.contains(active));
      frame.replaceChildren(next);
      const heading = frame.querySelector('h1');
      if (shouldFocus) {
        (frame.querySelector('[role="dialog"][tabindex="-1"]') ?? heading)?.focus();
      } else if (restoreAction || active?.dataset?.action) {
        const action = restoreAction ?? active.dataset.action;
        const value = restoreAction ? undefined : active.dataset.value;
        const target = [...frame.querySelectorAll('button[data-action]')].find(
          button => button.dataset.action === action && button.dataset.value === value && !button.disabled,
        );
        (target ?? heading)?.focus({ preventScroll: !restoreAction });
      }
    }
    if (motion) frame.firstElementChild.dataset.motion = motion;
    else delete frame.firstElementChild.dataset.motion;
    if (announcement !== undefined) live.textContent = announcement;
  }

  function show(screen, announcement, { retainFocus = false, motion } = {}) {
    view.screen = screen;
    if (announcement === undefined && screen === 'play') {
      const player = match.players[match.turn];
      announcement = [`${player.name}의 차례예요.`, restMessage(match), player.notice && FOOTWORK_NOTICE]
        .filter(Boolean).join(' ');
    }
    paint({ focus: true, retainFocus, announcement: announcement ?? '', motion });
  }

  function resetInput() {
    view.selection = '';
    view.priorSelection = '';
    view.revealed = false;
    view.swap = null;
    view.result = null;
  }

  function stopTimer() {
    revision++;
    if (timer !== null) clearTimer(timer);
    timer = null;
  }

  function later(callback, duration = delay) {
    stopTimer();
    const ticket = revision;
    timer = setTimer(() => {
      if (ticket !== revision) return;
      timer = null;
      revision++;
      callback();
    }, duration);
  }

  function handover(screen, actor, previous) {
    if (match.mode === 'friend' && actor !== previous) {
      view.handoff = { screen, actor };
      show('handoff');
    } else {
      show(screen);
    }
  }

  function nextTurn(previous) {
    resetInput();
    const { turn, players } = match;
    const retainFocus = players[previous].computer;
    if (players[turn].computer) {
      show('computer', [restMessage(match), '컴퓨터가 생각 중이에요.'].filter(Boolean).join(' '), { retainFocus });
      later(computerAct);
    } else if (retainFocus) {
      show('play', undefined, { retainFocus });
    } else {
      handover('play', turn, previous);
    }
  }

  function confirmSecret() {
    const actor = match.setupIndex;
    const next = applyAction(match, { type: 'secret', actor, digits: view.selection });
    if (next === match) return;
    match = next;
    resetInput();
    if (match.phase === 'setup') handover('setup', match.setupIndex, actor);
    else nextTurn(actor);
  }

  function advance() {
    const { actor, firstSmash } = view.result;
    if (!firstSmash) {
      nextTurn(actor);
      return;
    }
    resetInput();
    if (match.players[actor].computer) {
      computerAct();
    } else {
      show('play', '스매시 두 번째 추리예요.', { motion: 'smash-second' });
    }
  }

  function submit(action) {
    const actor = match.turn;
    const previous = match;
    match = applyAction(match, { ...action, actor });
    if (match === previous) return;
    resetInput();
    const { computer, name } = match.players[actor];
    if (action.type === 'start-smash') {
      show(computer ? 'computer' : 'play', `${name} 스매시 첫 번째 추리`, { retainFocus: computer });
      if (computer) later(computerAct);
      return;
    }
    const entry = match.history.at(-1);
    if (match.phase === 'over') {
      stopTimer();
      show('over', `3인! ${name} 승리!`, { retainFocus: computer, motion: 'win' });
      return;
    }
    const firstSmash = action.type === 'guess' && previous.smashStep === 1;
    view.result = { actor, entry, firstSmash };
    const announcement = entry.type === 'guess' ? formatJudgment(entry.judgment) : '풋워크를 사용했어요.';
    show('result', `${name}, ${announcement}`, {
      retainFocus: computer, motion: entry.type === 'guess' ? 'judgment' : undefined,
    });
    if (computer) later(advance, resultDelay);
  }

  function computerAct() {
    const planned = planComputerTurn(match, random);
    match = planned.state;
    submit(planned.action);
  }

  function newRound() {
    stopTimer();
    const previous = match.winner;
    const digits = match.mode === 'computer' ? pick(ALL_NUMBERS, random) : undefined;
    match = applyAction(match, { type: 'next-round', digits });
    resetInput();
    handover('setup', match.setupIndex, previous);
  }

  function goHome() {
    stopTimer();
    match = null;
    view.overlay = null;
    view.mode = null;
    view.handoff = null;
    resetInput();
    show('home');
  }

  function dismissOverlay() {
    const kind = view.overlay;
    view.overlay = null;
    view.swap = null;
    if (kind === 'footwork') {
      view.selection = view.priorSelection;
      view.priorSelection = '';
    }
    paint({ restoreAction: kind });
    if (kind === 'home' && view.screen === 'computer') later(computerAct);
    if (kind === 'home' && view.screen === 'result' && match.players[view.result.actor].computer) later(advance, resultDelay);
  }

  function selectDigit(digit) {
    const previousLength = view.selection.length;
    if (view.selection.includes(digit)) view.selection = view.selection.replace(digit, '');
    else if (view.selection.length < 3) view.selection += digit;
    const entry = frame.querySelector('.number-entry');
    updateNumberEntry(entry, view.selection);
    if (view.selection.length > previousLength) {
      const slot = entry.querySelector('[data-slots]').children[previousLength];
      slot.animate?.([
        { transform: 'scale(0.95)' },
        { transform: 'scale(1.055)', offset: 0.58 },
        { transform: 'scale(1)' },
      ], { id: 'digit-fill', duration: 160, easing: 'cubic-bezier(.2,.8,.3,1)' });
    }
    live.textContent = `${view.selection.length}개를 골랐어요.`;
  }

  function swapDigit(index) {
    const first = view.swap;
    if (first === null) {
      view.swap = index;
      frame.querySelector(`[data-action="swap"][data-value="${index}"]`).setAttribute('aria-pressed', 'true');
      live.textContent = '바꿀 첫 번째 자리를 골랐어요.';
      return;
    }
    const glyphs = () => frame.querySelectorAll('[data-action="swap"] .slot-digit');
    const current = glyphs();
    const origins = first === index ? null : [current[index].getBoundingClientRect(), current[first].getBoundingClientRect()];
    view.selection = swapPositions(view.selection, first, index);
    view.swap = null;
    paint({ announcement: '자리 선택을 마쳤어요.' });
    if (origins) {
      const next = glyphs();
      [first, index].forEach((target, order) => {
        const glyph = next[target];
        const end = glyph.getBoundingClientRect();
        const x = origins[order].left - end.left;
        const y = origins[order].top - end.top;
        const arc = Math.min(14, Math.abs(x) / 5) * (order === 0 ? -1 : 1);
        glyph.animate?.([
          { transform: `translate(${x}px, ${y}px)` },
          { transform: `translate(${x / 2}px, ${y / 2 + arc}px)` },
          { transform: 'translate(0, 0)' },
        ], { id: 'footwork-swap', duration: 230, easing: 'cubic-bezier(.22,.68,.28,1)' });
      });
    }
  }

  root.addEventListener('click', event => {
    const control = event.target.closest('button[data-action]');
    if (!control || control.disabled || !frame.contains(control)) return;
    const { action, value } = control.dataset;
    const screen = view.overlay ? `dialog-${view.overlay}` : view.screen;
    if (event.detail > 1 && lastPointer && lastPointer.screen !== screen) {
      // Chromium can count nearby taps on different controls as one sequence.
      const movement = Math.hypot(event.clientX - lastPointer.x, event.clientY - lastPointer.y);
      const scroll = Math.hypot(document.defaultView.scrollX - lastPointer.scrollX,
        document.defaultView.scrollY - lastPointer.scrollY);
      if (movement <= REPEAT_TAP_RADIUS && scroll <= REPEAT_TAP_RADIUS) return;
    }
    lastPointer = event.detail > 0 ? { screen, x: event.clientX, y: event.clientY } : null;

    switch (action) {
      case 'comic-open': {
        const dialog = frame.querySelector('.comic-dialog');
        dialog.append(frame.querySelector('.comic-reader'));
        dialog.classList.remove('is-zoomed');
        const zoom = dialog.querySelector('[data-action="comic-zoom"]');
        zoom.textContent = '더 크게';
        zoom.setAttribute('aria-pressed', 'false');
        dialog.showModal();
        break;
      }
      case 'comic-step': {
        const reader = control.closest('.comic-reader');
        showComicCard(reader, Number(reader.dataset.card) + Number(value));
        break;
      }
      case 'comic-close':
        frame.querySelector('.comic-dialog').close();
        break;
      case 'comic-zoom': {
        const dialog = control.closest('dialog');
        const zoomed = dialog.classList.toggle('is-zoomed');
        dialog.querySelector('.comic-scroll').scrollTo(0, 0);
        control.textContent = zoomed ? '화면에 맞추기' : '더 크게';
        control.setAttribute('aria-pressed', String(zoomed));
        break;
      }
      case 'mode':
        view.mode = value;
        show('names');
        break;
      case 'back':
      case 'confirm-home':
      case 'finish-home':
        goHome();
        break;
      case 'home':
        stopTimer();
        view.overlay = 'home';
        paint({ focus: true });
        break;
      case 'cancel':
        dismissOverlay();
        break;
      case 'handoff':
        show(view.handoff.screen);
        view.handoff = null;
        break;
      case 'digit':
        selectDigit(value);
        break;
      case 'secret':
        confirmSecret();
        break;
      case 'reveal':
        view.revealed = !view.revealed;
        paint();
        break;
      case 'guess':
        submit({ type: 'guess', digits: view.selection });
        break;
      case 'footwork':
        view.overlay = 'footwork';
        view.priorSelection = view.selection;
        view.selection = match.players[match.turn].secret;
        view.revealed = false;
        paint({ focus: true });
        break;
      case 'swap':
        swapDigit(Number(value));
        break;
      case 'confirm-footwork': {
        const digits = view.selection;
        view.overlay = null;
        submit({ type: 'footwork', digits });
        break;
      }
      case 'smash':
        view.overlay = 'smash';
        paint({ focus: true });
        break;
      case 'confirm-smash':
        view.overlay = null;
        submit({ type: 'start-smash' });
        break;
      case 'advance':
        advance();
        break;
      case 'next-round':
        newRound();
        break;
    }
    // Compare against the rendered screen so focus scrolling does not bypass handoff protection.
    if (lastPointer) {
      lastPointer.scrollX = document.defaultView.scrollX;
      lastPointer.scrollY = document.defaultView.scrollY;
    }
  });

  root.addEventListener('keydown', event => {
    const dialog = event.target.closest('.comic-dialog[open]');
    const comic = dialog ? dialog.querySelector('.comic-reader') : event.target.closest('.comic-reader');
    if (comic && !event.altKey && !event.ctrlKey && !event.metaKey &&
        ['ArrowLeft', 'ArrowRight'].includes(event.key) &&
        !(dialog?.classList.contains('is-zoomed') && event.target.matches('.comic-scroll'))) {
      event.preventDefault();
      const step = event.key === 'ArrowLeft' ? -1 : 1;
      showComicCard(comic, Number(comic.dataset.card) + step);
      return;
    }
    if (!view.overlay) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      dismissOverlay();
    }
    if (event.key === 'Tab') {
      const buttons = [...frame.querySelectorAll('[role="dialog"] button:not(:disabled)')];
      const [first] = buttons;
      const last = buttons.at(-1);
      if (event.shiftKey && (document.activeElement === first || document.activeElement.matches('h1, [role="dialog"]'))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  });

  root.addEventListener('close', event => {
    if (!event.target.matches('.comic-dialog') || event.target.open) return;
    const reader = event.target.querySelector('.comic-reader');
    if (reader) frame.querySelector('.comic-enlarge').before(reader);
  }, true);

  root.addEventListener('toggle', event => {
    if (event.target.matches('details.rules') && event.target.open) {
      event.target.querySelector('.comic-inline').scrollIntoView?.({ block: 'nearest' });
    }
  }, true);

  let swipe;
  root.addEventListener('pointerdown', event => {
    const reader = event.target.closest('.comic-scroll')?.closest('.comic-reader');
    if (event.pointerType === 'touch' && event.isPrimary && reader && !reader.closest('.is-zoomed')) {
      swipe = { id: event.pointerId, x: event.clientX, y: event.clientY, reader };
    }
  });
  root.addEventListener('pointercancel', () => { swipe = null; });
  root.addEventListener('pointerup', event => {
    if (!swipe || swipe.id !== event.pointerId) return;
    const { x, y, reader } = swipe;
    swipe = null;
    const dx = event.clientX - x;
    const dy = event.clientY - y;
    if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      showComicCard(reader, Number(reader.dataset.card) + (dx < 0 ? 1 : -1));
    }
  });

  function handleNameLimit(event) {
    if (event.target.matches('input[data-name]') && !event.isComposing) {
      const limited = limitName(event.target.value);
      if (limited !== event.target.value) event.target.value = limited;
    }
  }

  root.addEventListener('input', handleNameLimit);
  root.addEventListener('compositionend', handleNameLimit);
  root.addEventListener('submit', event => {
    if (view.screen !== 'names' || !frame.contains(event.target) || !event.target.matches('form[data-names]')) return;
    event.preventDefault();
    const names = readNames(event.target, view.mode);
    const first = Math.floor(random() * 2);
    const computerSecret = view.mode === 'computer' ? pick(ALL_NUMBERS, random) : undefined;
    match = createMatch({ mode: view.mode, names, first, computerSecret });
    resetInput();
    show('setup');
  });

  paint();
}
