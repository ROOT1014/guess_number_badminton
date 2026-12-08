import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.NB_PLAYWRIGHT || 'playwright');
const file = new URL('../dist/index.html', import.meta.url).href;
const screenshotDir = process.env.NB_SCREENSHOT_DIR;
if (screenshotDir) await mkdir(screenshotDir, { recursive: true });
const browser = await chromium.launch({ channel: process.env.NB_BROWSER_CHANNEL || 'chrome' });

const button = (page, action, value) => page.locator(
  `button[data-action="${action}"]${value === undefined ? '' : `[data-value="${value}"]`}`,
);
const click = (page, action, value) => button(page, action, value).click();
async function clickWithMotion(page, action, value, selector, expected) {
  const running = await button(page, action, value).evaluate((control, target) => {
    control.click();
    return [...document.querySelectorAll(target)].flatMap(node =>
      node.getAnimations().map(animation => animation.animationName || animation.id));
  }, selector);
  assert.deepEqual(running.sort(), expected.sort(), `${action}: ${selector}`);
}
async function enter(page, digits, action = 'guess') {
  for (const digit of digits) await click(page, 'digit', digit);
  await click(page, action);
}

async function heading(page, text) {
  await page.getByRole('heading', { level: 1, name: text }).waitFor();
}

async function homePressFeedback() {
  const page = await browser.newPage({ offline: true, reducedMotion: 'no-preference' });
  try {
    await page.goto(file);
    const mode = button(page, 'mode', 'friend');
    const style = () => mode.evaluate(node => {
      const computed = getComputedStyle(node);
      return { background: computed.backgroundColor, scale: computed.scale };
    });
    await mode.hover();
    const hovered = await style();
    await page.mouse.down();
    assert.notEqual((await style()).background, hovered.background, 'pointer press differs from hover');
    await page.waitForFunction(() => Math.abs(Number(getComputedStyle(
      document.querySelector('[data-value="friend"]'),
    ).scale) - 0.97) < 0.0001, null, { timeout: 1000 });
    await page.mouse.move(0, 0);
    await page.mouse.up();

    await page.goto(file);
    await page.keyboard.press('Tab');
    const focused = await style();
    await page.keyboard.down('Space');
    assert.notEqual((await style()).background, focused.background, 'keyboard press has color feedback');
    assert.equal((await style()).scale, 'none');
    await page.keyboard.up('Space');
    await heading(page, '선수 이름');

    await page.goto(file);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mode.hover();
    const reducedHover = await style();
    await page.mouse.down();
    assert.notEqual((await style()).background, reducedHover.background, 'reduced motion keeps color feedback');
    assert.equal((await style()).scale, 'none');
    await page.mouse.up();
  } finally {
    await page.close();
  }
}

async function layout(page, stage) {
  const measured = await page.evaluate(() => {
    const keypad = document.querySelector('[data-keypad]');
    return {
      width: window.innerWidth,
      scroll: document.documentElement.scrollWidth,
      tiny: [...document.querySelectorAll('button:not(:disabled), summary')].filter(element => {
        const { width, height } = element.getBoundingClientRect();
        if (element.closest('dialog:not([open])')) return false;
        return width < 44 || height < 44;
      }).map(element => element.textContent),
      wrapped: [...document.querySelectorAll('button, summary')].filter(element =>
        !element.closest('dialog:not([open])') && (getComputedStyle(element).whiteSpace !== 'nowrap' || element.scrollWidth > element.clientWidth)
      ).map(element => element.textContent),
      keypadFits: !keypad || Array.from(keypad.children, key => key.getBoundingClientRect().right)
        .every(right => right <= keypad.getBoundingClientRect().right + 0.5),
    };
  });
  assert.ok(measured.scroll <= measured.width, `${stage}: ${measured.scroll} > ${measured.width}`);
  assert.deepEqual(measured.tiny, [], `${stage}: found touch targets smaller than 44×44`);
  assert.deepEqual(measured.wrapped, [], `${stage}: action labels must fit on one line`);
  assert.ok(measured.keypadFits, `${stage}: keypad extends past its container`);
}

async function save(page, name) {
  if (screenshotDir) await page.screenshot({ path: join(screenshotDir, `${name}.png`), fullPage: true });
}

async function landscapeControlsFit(page, selector) {
  const { width, height } = page.viewportSize();
  if (width < 640 || width <= height) return;
  const outside = await page.locator(selector).evaluateAll(elements => {
    const { bottom: header } = document.querySelector('.topbar')?.getBoundingClientRect() ?? { bottom: 0 };
    return elements.filter(element => {
      const { top, bottom, left, right } = element.getBoundingClientRect();
      return top < header - 1 || bottom > innerHeight + 1 || left < 0 || right > innerWidth;
    }).map(element => element.textContent.trim());
  });
  assert.deepEqual(outside, [], `${width}×${height}: ${selector} must be visible without scrolling`);
}

async function pass(page, recipient) {
  await click(page, 'advance');
  await heading(page, new RegExp(`${recipient}에게 기기를 넘겨 주세요`));
  assert.equal(await page.locator('[data-secret], [data-keypad], [data-result]').count(), 0);
  await landscapeControlsFit(page, '[data-action="handoff"]');
  await click(page, 'handoff');
}

async function friend(page, suffix) {
  await page.goto(file);
  await heading(page, /숫자\s+배드민턴/);
  assert.equal(new URL(page.url()).protocol, 'file:');
  assert.equal(await page.evaluate(() => navigator.onLine), false);
  const face = await page.evaluate(async () => {
    const [font] = await document.fonts.load('850 24px SUIT', '숫자 배드민턴 625');
    return [font?.family, font?.weight, font?.status];
  });
  assert.deepEqual(face, ['SUIT', '100 900', 'loaded']);
  const art = page.getByRole('img', { name: /배드민턴을 하는 남녀 선수/ });
  assert.equal(await art.count(), 1, 'home rally illustration is present');
  for (const mode of ['friend', 'computer']) {
    assert.equal(await button(page, 'mode', mode).locator('.mode-icon[aria-hidden="true"]').count(), 1);
  }
  const [size, positions] = await art.evaluate(async node => {
    const url = getComputedStyle(node).backgroundImage.match(/^url\("(data:image\/webp;base64,[^"]+)"\)$/)?.[1];
    if (!url) throw new Error('Rally illustration is not embedded');
    const image = new Image();
    image.src = url;
    await image.decode();
    const art = node.getBoundingClientRect();
    const modes = document.querySelector('.modes').getBoundingClientRect();
    return [[image.naturalWidth, image.naturalHeight], {
      artWidth: art.width, artHeight: art.height,
      separate: modes.right <= art.left || art.bottom <= modes.top,
    }];
  });
  assert.deepEqual(size, [1440, 960]);
  assert.ok(positions.separate && Math.abs(positions.artWidth / positions.artHeight - 1.5) < 0.01);
  await layout(page, 'home');
  await landscapeControlsFit(page, '.mode-button, .rules-open');
  await save(page, `home-${suffix}`);
  await page.keyboard.press('Tab');
  assert.equal(await page.locator(':focus').getAttribute('data-value'), 'friend');
  assert.equal(await page.locator(':focus').evaluate(node => getComputedStyle(node).outlineWidth), '3px');
  const rules = page.locator('.rules summary');
  const viewer = page.locator('.rules-dialog');
  assert.ok(await viewer.isHidden());
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  assert.ok(await rules.evaluate(node => node === document.activeElement));
  await page.keyboard.press('Enter');
  const inline = page.locator('.rules-inline');
  assert.ok(await inline.isVisible());
  await click(page, 'rules-open');
  const infographic = viewer.locator('img');
  await infographic.evaluate(image => image.decode());
  assert.equal(await infographic.evaluate(image => image.naturalWidth), 2400);
  assert.ok(await viewer.evaluate(dialog => dialog.open && dialog.matches(':modal')));
  await click(page, 'rules-zoom');
  assert.equal(await button(page, 'rules-zoom').getAttribute('aria-pressed'), 'true');
  assert.ok(await page.locator('.rules-scroll').evaluate(node => node.scrollWidth > node.clientWidth));
  await page.keyboard.press('Escape');
  assert.ok(await viewer.isHidden());
  await inline.locator('img').waitFor();
  assert.equal(await page.locator(':focus').getAttribute('data-action'), 'rules-open');
  await click(page, 'rules-open');
  await click(page, 'rules-close');
  assert.ok(await viewer.isHidden());
  await rules.click();
  assert.ok(await inline.isHidden());
  await rules.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.locator(':focus').getAttribute('data-value'), 'friend');
  await page.keyboard.press('Enter');
  await heading(page, '선수 이름');
  await layout(page, 'names');
  await landscapeControlsFit(page, '[data-names] button[type="submit"]');
  await page.keyboard.press('Tab');
  assert.equal(await page.locator(':focus').getAttribute('id'), 'name-one');
  await page.keyboard.type('A');
  await page.keyboard.press('Tab');
  await page.keyboard.type('B');
  await page.keyboard.press('Enter');
  await heading(page, '비밀 숫자를 정해요');
  await layout(page, 'friend secret');
  await landscapeControlsFit(page, '[data-keypad], [data-action="secret"]');
  await enter(page, '625', 'secret');
  await heading(page, /B에게 기기를 넘겨 주세요/);
  assert.equal(await page.locator('[role=status]').textContent(), '');
  await layout(page, 'handoff');
  await click(page, 'handoff');
  await enter(page, '347', 'secret');
  await heading(page, /A에게 기기를 넘겨 주세요/);
  await click(page, 'handoff');
  await layout(page, 'friend play');
  await landscapeControlsFit(page, '[data-keypad], [data-action="guess"], .skills');
  assert.equal(await page.locator('[data-score] svg[data-technique]').count(), 4);
  for (const technique of ['footwork', 'smash']) {
    assert.equal(await button(page, technique).locator(`svg[data-technique="${technique}"][aria-hidden="true"]`).count(), 1);
  }
  assert.doesNotMatch(await page.locator('.game').textContent(), /[🦶⚡]/u);
  const keyStyle = await button(page, 'digit', '1').evaluate(node => {
    const style = getComputedStyle(node);
    return [style.fontFamily.split(',')[0], style.fontVariantNumeric];
  });
  assert.deepEqual(keyStyle, ['SUIT', 'tabular-nums']);
  if (suffix === '1024x768-light') {
    const key = button(page, 'digit', '1');
    const background = () => key.evaluate(node => getComputedStyle(node).backgroundColor);
    await key.hover();
    const resting = await background();
    await page.mouse.down();
    assert.notEqual(await background(), resting, 'number keys change color before release');
    assert.equal(await page.locator('[data-slots]').textContent(), '');
    await page.mouse.move(0, 0);
    await page.mouse.up();
    assert.equal(await page.locator('[data-slots]').textContent(), '');
  }
  await click(page, 'reveal');
  assert.equal(await page.locator('[data-secret]').textContent(), '625');
  await clickWithMotion(page, 'digit', '1', '.number-entry [data-slots] .slot', ['digit-fill']);
  if (suffix === '640x360-light') {
    const landscape = page.viewportSize();
    await page.setViewportSize({ width: 390, height: 844 });
    await layout(page, 'rotate to portrait during a turn');
    assert.equal(await page.locator('[data-slots]').textContent(), '1');
    await page.setViewportSize(landscape);
    await landscapeControlsFit(page, '[data-keypad], [data-action="guess"], .skills');
    assert.equal(await page.locator('[data-slots]').textContent(), '1');
  }
  await enter(page, '23');
  await heading(page, '1네트');
  await pass(page, 'B');
  assert.equal(await page.locator('[data-secret]').textContent(), '●●●');
  await enter(page, '627');
  await heading(page, '2인');
  await pass(page, 'A');
  await click(page, 'footwork');
  await click(page, 'swap', '0');
  await clickWithMotion(page, 'swap', '2', '[role="dialog"] .slot-digit', ['footwork-swap', 'footwork-swap']);
  assert.equal(await page.locator('[data-slots]').textContent(), '526');
  await click(page, 'confirm-footwork');
  await pass(page, 'B');
  assert.match(await page.locator('[data-notice]').textContent(), /공책에 적은 자리 단서/);
  assert.equal(await page.locator('[data-notice] svg[data-technique="footwork"]').count(), 1);
  assert.match(await page.locator('[data-invalid]').textContent(), /자리 무효 · 있는 숫자 2개/);
  if (suffix === '320x640-light') {
    await page.emulateMedia({ contrast: 'more' });
    const bar = await page.locator('.topbar').evaluate(node => {
      const initial = scrollY;
      window.scrollTo(0, document.documentElement.scrollHeight);
      const top = node.getBoundingClientRect().top;
      const position = scrollY;
      const style = getComputedStyle(node);
      window.scrollTo(0, initial);
      return { top, position, backdrop: style.backdropFilter, border: style.borderBottomWidth };
    });
    assert.ok(bar.position > 0 && Math.abs(bar.top) < 1, 'toolbar remains available while scrolling');
    assert.equal(bar.backdrop, 'none');
    assert.equal(bar.border, '1px');
    await page.emulateMedia({ contrast: 'no-preference' });
  }
  await save(page, `play-${suffix}`);
  for (const digit of '627') await click(page, 'digit', digit);
  await clickWithMotion(page, 'guess', undefined, '.verdict-token', ['verdict-reveal', 'verdict-reveal']);
  await heading(page, '1인 1네트');
  assert.equal(await page.locator('[data-result] .slot.filled').count(), 3);
  assert.equal(await page.locator('[data-result] .slot[class]').count(), 3);
  assert.deepEqual(await page.locator('[data-result] .slot').evaluateAll(nodes => nodes.map(node => node.className)),
    ['slot filled', 'slot filled', 'slot filled']);
  await layout(page, 'mixed judgment');
  await landscapeControlsFit(page, '[data-action="advance"]');
  await pass(page, 'A');
  await click(page, 'smash');
  assert.equal(await page.getByRole('dialog').locator('h1 svg[data-technique="smash"]').count(), 1);
  const description = await page.getByRole('dialog').getAttribute('aria-describedby');
  assert.match(await page.locator(`#${description}`).textContent(), /모두 실패하면 다음 차례를 쉬어요/);
  assert.equal(await page.locator(':focus').getAttribute('role'), 'dialog');
  await layout(page, 'smash dialog');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator(':focus').getAttribute('data-action'), 'smash');
  assert.match(await button(page, 'smash').textContent(), /2회/);
  await click(page, 'smash');
  await click(page, 'confirm-smash');
  await heading(page, /스매시 1\/2/);
  await enter(page, '124');
  await clickWithMotion(page, 'advance', undefined, 'h1 .technique-icon, h1 .smash-count', ['smash-swing', 'smash-step-in']);
  await heading(page, /스매시 2\/2/);
  assert.equal(await page.locator('[data-slots]').textContent(), '');
  for (const digit of '347') await click(page, 'digit', digit);
  await clickWithMotion(page, 'guess', undefined, '.score-total strong, .winning-judgment', ['score-rise', 'win-reveal']);
  await heading(page, /A 1판 승리/);
  assert.equal(await page.locator('.winning-judgment').textContent(), '3인');
  assert.ok(await button(page, 'next-round').isEnabled());
  assert.match(await page.locator('[data-reveal-scores]').textContent(), /526.*347/);
  await layout(page, 'friend round result');
}

async function computer(page) {
  await page.goto(file);
  await click(page, 'mode', 'computer');
  await page.getByRole('button', { name: '경기 시작' }).click();
  await enter(page, '765', 'secret');
  await enter(page, '712');
  await heading(page, '2네트');
  await click(page, 'advance');
  await heading(page, /컴퓨터가 생각 중/);
  assert.equal(await page.locator('[data-keypad]').count(), 0);
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.locator(':focus').getAttribute('data-action'), 'home');
  await heading(page, '아웃!');
  assert.equal(await page.locator(':focus').getAttribute('data-action'), 'home');
  await heading(page, '상대 숫자를 맞혀요');
  assert.equal(await page.locator(':focus').getAttribute('data-action'), 'home');
  assert.match(await page.locator('[data-computer-result]').textContent(), /123 · 아웃!/);
  assert.match(await page.locator('[data-history]').textContent(), /컴퓨터123아웃!/);
  await layout(page, 'computer judgment in play');
  await enter(page, '123');
  await heading(page, /나 1판 승리/);
  await layout(page, 'computer round result');
  const storage = await page.evaluate(async () => ({
    local: localStorage.length,
    session: sessionStorage.length,
    database: (await indexedDB.databases()).length,
    cookie: document.cookie,
  }));
  assert.deepEqual(storage, { local: 0, session: 0, database: 0, cookie: '' });
}

async function difficulties(page, suffix) {
  for (const [value, label, uses] of [['easy', '쉬움', 1], ['medium', '보통', 2], ['hard', '어려움', 2]]) {
    await page.goto(file);
    await click(page, 'mode', 'computer');
    assert.equal(await page.locator('input[name=difficulty]:checked').inputValue(), 'medium');
    await page.getByRole('radio', { name: new RegExp(`^${label}`) }).check();
    await layout(page, `${suffix}-${value}-selection`);
    if (value === 'easy') {
      await page.getByRole('radio', { name: /^쉬움/ }).focus();
      await page.keyboard.press('ArrowDown');
      assert.equal(await page.locator('input[name=difficulty]:checked').inputValue(), 'medium');
      await page.keyboard.press('ArrowUp');
      assert.equal(await page.locator('input[name=difficulty]:checked').inputValue(), 'easy');
    }
    await save(page, `${suffix}-${value}-selection`);
    await page.getByRole('button', { name: '경기 시작' }).click();
    assert.equal(await page.locator('[data-difficulty]').textContent(), `난이도 ${label}`);
    assert.equal(await page.locator('input[name=difficulty]').count(), 0);
    assert.match(await page.locator('.score-side').nth(1).textContent(), new RegExp(`풋워크 ${uses}회.*스매시 ${uses}회`));
    await enter(page, '765', 'secret');
    // Exercise a real computer turn before completing both rounds.
    await enter(page, '712');
    await click(page, 'advance');
    await heading(page, /컴퓨터가 생각 중/);
    await heading(page, '상대 숫자를 맞혀요');
    await enter(page, '123');
    await heading(page, /나 1판 승리/);
    await click(page, 'next-round');
    assert.equal(await page.locator('[data-difficulty]').textContent(), `난이도 ${label}`);
    await enter(page, '765', 'secret');
    await heading(page, '상대 숫자를 맞혀요');
    await enter(page, '123');
    await heading(page, /나 최종 승리/);
    await layout(page, `${suffix}-${value}-final`);
    await click(page, 'finish-home');
    await click(page, 'mode', 'computer');
    assert.equal(await page.locator('input[name=difficulty]:checked').inputValue(), 'medium');
    await click(page, 'back');
    await click(page, 'mode', 'friend');
    assert.equal(await page.locator('input[name=difficulty]').count(), 0);
  }
  console.log(`${suffix} · 3종 난이도 선택·실제 컴퓨터 턴·2판 종료·홈 초기화·키보드 통과`);
}

async function touchHandoff(page) {
  await page.goto(file);
  await click(page, 'mode', 'friend');
  await page.getByRole('button', { name: '경기 시작' }).click();
  await enter(page, '625', 'secret');

  async function center(action) {
    const box = await button(page, action).boundingBox();
    return [Math.round(box.x + box.width / 2), Math.round(box.y + box.height / 2)];
  }

  const confirmation = await center('handoff');
  await page.touchscreen.tap(...confirmation);
  await page.touchscreen.tap(...confirmation);
  assert.equal(await page.locator('[data-slots]').textContent(), '');
  await enter(page, '347', 'secret');
  await click(page, 'handoff');
  assert.equal((await page.locator('[data-score]').ariaSnapshot()).match(/text: 승(?:\s|$)/g)?.length, 2);

  await click(page, 'smash');
  await click(page, 'confirm-smash');
  await enter(page, '123');
  await click(page, 'advance');
  await enter(page, '124');
  const contrast = await page.locator('.rest-pill').evaluate(node => {
    const canvas = document.createElement('canvas');
    const pixel = canvas.getContext('2d', { willReadFrequently: true });
    const luminance = color => {
      pixel.fillStyle = color;
      pixel.fillRect(0, 0, 1, 1);
      const [r, g, b] = Array.from(pixel.getImageData(0, 0, 1, 1).data).map(value => value / 255)
        .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const fg = luminance(getComputedStyle(node).color);
    const bg = luminance(getComputedStyle(node.closest('.score-side')).backgroundColor);
    return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
  });
  assert.ok(contrast >= 4.5, `휴식 안내 명암비 ${contrast.toFixed(2)}:1`);
  await pass(page, '선수 2');

  for (const digit of '625') await click(page, 'digit', digit);
  await page.touchscreen.tap(...await center('guess'));
  await heading(page, /선수 2 1판 승리/);
  await page.touchscreen.tap(...await center('next-round'));
  await heading(page, /선수 1에게 기기를 넘겨 주세요/);
  assert.equal(await page.locator('[data-keypad], [data-reveal-scores]').count(), 0);
  console.log(`390x844 터치 · 연타 후 빈 키패드 유지 · 다음 판 기기 넘기기 · 승수 접근성 트리 · 휴식 명암비 ${contrast.toFixed(2)}:1`);
}

try {
  console.log(`Chrome ${browser.version()}`);
  await homePressFeedback();
  console.log('홈 버튼 · 포인터 누름 0.97배 · 키보드와 모션 감소는 색 반응');
  const sizes = [[320, 640], [375, 667], [390, 844], [414, 896], [640, 360], [768, 432], [844, 390],
    [960, 540], [768, 1024], [1024, 768], [1280, 620], [1280, 720], [1366, 768], [1920, 1080]];
  for (const [width, height] of sizes) {
    const viewport = { width, height };
    for (const colorScheme of ['light', 'dark']) {
      const touch = viewport.width === 390 && colorScheme === 'light';
      const reducedMotion = width === 640 ? 'reduce' : 'no-preference';
      const context = await browser.newContext({ viewport, colorScheme, reducedMotion, offline: true, hasTouch: touch, isMobile: touch });
      const errors = [];
      const extraRequests = [];
      context.on('request', request => {
        const url = request.url();
        if (!(request.isNavigationRequest() && url === file) && !url.startsWith('data:')) extraRequests.push(url);
      });
      try {
        await context.addInitScript(() => { Math.random = () => 0; });
        const page = await context.newPage();
        page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
        page.on('pageerror', error => errors.push(error.message));
        const suffix = `${viewport.width}x${viewport.height}-${colorScheme}`;
        await friend(page, suffix);
        await computer(page);
        if ((width === 390 || (width === 1280 && height === 720))) await difficulties(page, suffix);
        if (touch) await touchHandoff(page);
        const light = [242, 245, 235];
        const dark = [20, 39, 31];
        const base = colorScheme === 'light' ? light : dark;
        const flipped = colorScheme === 'light' ? dark : light;
        const background = () => page.locator('html').evaluate(node => {
          const canvas = document.createElement('canvas');
          const pixel = canvas.getContext('2d', { willReadFrequently: true });
          pixel.fillStyle = getComputedStyle(node).backgroundColor;
          pixel.fillRect(0, 0, 1, 1);
          return Array.from(pixel.getImageData(0, 0, 1, 1).data).slice(0, 3);
        });
        assert.deepEqual(await background(), base);
        await page.emulateMedia({ colorScheme: colorScheme === 'light' ? 'dark' : 'light' });
        assert.deepEqual(await background(), flipped);
        assert.deepEqual(errors, []);
        assert.deepEqual(extraRequests, [], '배포 HTML 외부의 리소스 요청');
        console.log(`${suffix} · file:// 오프라인 · 친구 1판, 컴퓨터 1판 완료 · 콘솔 0 · 추가 리소스 요청 0 · 가로 넘침 0 · 테마 전환과 키보드 통과`);
      } finally {
        await context.close();
      }
    }
  }
} finally {
  await browser.close();
}
