import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';

const dist = new URL('../dist/', import.meta.url);
assert.deepEqual(await readdir(dist), ['index.html'], '배포 폴더에는 index.html만 있어야 합니다.');
const html = await readFile(new URL('index.html', dist), 'utf8');
const dom = new JSDOM(html);
const { document } = dom.window;
const script = document.querySelector('script');
const style = document.querySelector('style');
const linkAttributes = new Set(['src', 'href', 'srcset', 'poster', 'action', 'formaction', 'ping', 'data', 'background', 'xlink:href']);
assert.equal(document.querySelectorAll('script').length, 1);
assert.equal(document.querySelectorAll('style').length, 1);
assert.ok(script.textContent.trim() && style.textContent.trim(), 'JS와 CSS가 모두 인라인이어야 합니다.');
assert.equal(script.getAttribute('type'), null, '클래식 인라인 스크립트로 실행되어야 합니다.');
assert.equal(document.querySelector('[crossorigin], [http-equiv="refresh" i], link[rel~="modulepreload"]'), null);

for (const element of document.querySelectorAll('*')) {
  for (const { name, value } of element.attributes) {
    if (element.matches('link[rel="icon"]') && name === 'href' && value === 'data:,') continue;
    assert.ok(!linkAttributes.has(name), `배포 HTML에서 참조 발견. ${element.tagName} ${name}=${value}`);
  }
}
const [font, art, license] = await Promise.all([
  readFile(new URL('../src/fonts/suit-variable.ttf', import.meta.url)),
  readFile(new URL('../src/assets/badminton-rally.webp', import.meta.url)),
  readFile(new URL('../src/fonts/SUIT-OFL.txt', import.meta.url), 'utf8'),
]);
const fontURL = `url("data:font/ttf;base64,${font.toString('base64')}")`;
const artURL = `url("data:image/webp;base64,${art.toString('base64')}")`;
const licenseComment = `<!--\n${license.trim()}\n-->`;
assert.ok(style.textContent.includes(fontURL), 'SUIT 원본을 내장해야 합니다.');
assert.ok(style.textContent.includes(artURL), '홈 경기 삽화를 내장해야 합니다.');
assert.ok(html.includes(licenseComment), '내장 글꼴의 라이선스 주석이 필요합니다.');
const content = html.replace(fontURL, '').replace(artURL, '').replace(licenseComment, '')
  .replace(/\bxmlns(?::xlink)?=(["'])http:\/\/www\.w3\.org\/(?:2000\/svg|1999\/xlink)\1/g, '')
  .replace(/(\bcreateElementNS\(\s*)(["'])http:\/\/www\.w3\.org\/2000\/svg\2/g, '$1$2$2');
assert.doesNotMatch(content, /https?:\/\/|@import\s|\burl\s*\(/i, 'URL 또는 외부 스타일 참조');
assert.doesNotMatch(script.textContent,
  /\b(?:fetch|fetchLater|XMLHttpRequest|WebSocket|EventSource|RTCPeerConnection|localStorage|sessionStorage|indexedDB|sendBeacon|cookieStore|serviceWorker)\b|document\s*\.\s*cookie\b/,
  '네트워크 또는 저장소 API');
assert.doesNotMatch(script.textContent, /\bimport\s*(?:\(|\.|["'{*])/);
new vm.Script(script.textContent, { filename: 'dist/index.html' });
dom.window.close();
console.log('정적 감사 통과 · 외부 참조 0건 · JS/CSS, SUIT, 홈 삽화 인라인 · 네트워크·저장소 API 및 외부 청크 0건');
