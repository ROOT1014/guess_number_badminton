import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const project = new URL('../', import.meta.url);
const address = '127.0.0.1';
const port = 5173;
const contentTypes = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8', ttf: 'font/ttf', webp: 'image/webp', png: 'image/png' };
const assetRoutes = new Set(['/src/fonts/suit-variable.ttf', '/src/assets/badminton-rally.webp', '/src/assets/rules-infographic.png']);

createServer(async (request, response) => {
  const path = new URL(request.url, `http://${address}`).pathname;
  if (path !== '/' && !assetRoutes.has(path) && !/^\/src\/(?:[a-z]+\/)*[a-z-]+\.(?:js|css)$/.test(path)) {
    response.writeHead(404).end();
    return;
  }
  const name = path === '/' ? 'index.html' : path.slice(1);
  try {
    const data = await readFile(new URL(name, project));
    response.writeHead(200, { 'Content-Type': contentTypes[name.split('.').at(-1)] }).end(data);
  } catch {
    response.writeHead(404).end();
  }
}).listen(port, address, () => console.log(`개발 서버 http://${address}:${port}`));
