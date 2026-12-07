import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const project = new URL('../', import.meta.url);
const read = path => readFile(new URL(path, project), 'utf8');
const [template, css, font, art, license, compiled] = await Promise.all([
  read('index.html'),
  read('src/styles.css'),
  readFile(new URL('src/fonts/suit-variable.ttf', project)),
  readFile(new URL('src/assets/badminton-rally.webp', project)),
  read('src/fonts/SUIT-OFL.txt'),
  build({
    absWorkingDir: fileURLToPath(project),
    entryPoints: ['src/main.js'],
    bundle: true,
    write: false,
    format: 'iife',
    target: ['chrome110', 'firefox115', 'safari16.4'],
    charset: 'utf8',
    legalComments: 'none',
  }),
]);

const stylesheet = '<link rel="stylesheet" href="./src/styles.css">';
const moduleScript = '<script type="module" src="./src/main.js"></script>';
const fontSource = 'url("./fonts/suit-variable.ttf")';
const artSource = 'url("./assets/badminton-rally.webp")';
if (!template.includes(stylesheet) || !template.includes(moduleScript) || !css.includes(fontSource) || !css.includes(artSource)) {
  throw new Error('개발용 HTML 또는 CSS에서 코드, 글꼴 또는 삽화의 진입점을 찾을 수 없습니다.');
}
const embeddedCSS = css
  .replace(fontSource, `url("data:font/ttf;base64,${font.toString('base64')}")`)
  .replace(artSource, `url("data:image/webp;base64,${art.toString('base64')}")`);
const infographic = await readFile(new URL('src/assets/rules-infographic.png', project));
const embeddedScript = compiled.outputFiles[0].text.replaceAll('./src/assets/rules-infographic.png', `data:image/png;base64,${infographic.toString('base64')}`);
const html = template
  .replace(stylesheet, () => `<!--\n${license.trim()}\n-->\n  <style>\n${embeddedCSS}\n</style>`)
  .replace(moduleScript, () => `<script>\n${embeddedScript.replace(/<\/script/gi, '<\\/script')}</script>`);

await mkdir(new URL('dist/', project), { recursive: true });
await writeFile(new URL('dist/index.html', project), html);
console.log(`dist/index.html · ${Buffer.byteLength(html).toLocaleString('en-US')} bytes`);
if (process.argv.includes('--pages')) {
  await mkdir(new URL('docs/', project), { recursive: true });
  await writeFile(new URL('docs/index.html', project), html);
  await writeFile(new URL('docs/.nojekyll', project), '');
  console.log('docs/index.html · GitHub Pages');
}
