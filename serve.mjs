import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { decks } from './rules.mjs';

const root = new URL('./', import.meta.url);
const threeRoot = existsSync(new URL('./three/three.module.js', root))
  ? 'three/' : 'node_modules/three/build/';
const physicsRoot = existsSync(new URL('./physics/cannon-es.js', root))
  ? 'physics/' : 'node_modules/cannon-es/dist/';
const hdrLoader = threeRoot === 'three/' ? 'three/HDRLoader.js' : 'node_modules/three/examples/jsm/loaders/HDRLoader.js';
const debugModule = new URL('./performance-debug.mjs', root);
const hasLocalDebug = existsSync(debugModule);
const files = new Map([
  ...(hasLocalDebug ? [['/performance-debug.mjs', ['performance-debug.mjs', 'text/javascript']]] : []),
  ['/art/roll-die.png', ['art/roll-die.png', 'image/png']],
  ['/art/tile-icons-color.png', ['art/tile-icons-color.png', 'image/png']],
  // Each card has rookie art and, once drawn, a "-pro" variant for riders at bike level 2+.
  ...Object.values(decks).flat().flatMap(([title]) => ['', '-pro'].map(stage =>
    'art/events/' + title.toLowerCase().replaceAll(' ', '-') + stage + '.png'))
    .filter(filename => existsSync(new URL(filename, import.meta.url)))
    .map(filename => ['/' + filename, [filename, 'image/png']]),
  ['/art/oswald.ttf', ['art/oswald.ttf', 'font/ttf']],
  ['/art/lilita-one.woff2', ['art/lilita-one.woff2', 'font/woff2']],
  ['/art/grand-prix-trophy.png', ['art/grand-prix-trophy.png', 'image/png']],
  ...['bike-level-1', 'bike-level-2', 'bike-level-3'].map(name => ['/art/bikes/' + name + '.png', ['art/bikes/' + name + '.png', 'image/png']]),
  // Codex-generated sticker art (see COST_LOG.md).
  ...['icon-coin', 'icon-garage', 'icon-trophy', 'icon-wets', 'title-emblem', 'ground-grass', 'ground-asphalt',
    ...['start', 'garage', 'career', 'pvp', 'upgrade', 'shop', 'ranked', 'tasks', 'settings'].map(name => 'menu-' + name), ...['sunny', 'rain', 'heat', 'fog'].map(name => 'weather-' + name),
    ...['start', 'empty', 'income', 'fine', 'chance', 'fate', 'teleport'].map(name => 'tile-' + name)]
    .map(name => ['/art/' + name + '.png', ['art/' + name + '.png', 'image/png']]),
  ['/three/HDRLoader.js', [hdrLoader, 'text/javascript']],
  ...['asphalt-diff.jpg', 'asphalt-normal.jpg', 'asphalt-rough.jpg', 'grass-diff.jpg', 'grass-normal.jpg']
    .map(name => ['/art/' + name, ['art/' + name, 'image/jpeg']]),
  ['/art/outdoor-sky.hdr', ['art/outdoor-sky.hdr', 'application/octet-stream']],
  ['/physics/cannon-es.js', [physicsRoot + 'cannon-es.js', 'text/javascript']],
  ...['three.module.js', 'three.core.js'].map(name => [
    '/three/' + name, [threeRoot + name, 'text/javascript'],
  ]),
  ['/', ['index.html', 'text/html']],
  ...['main', 'rules', 'state', 'scene', 'track', 'dice', 'dice-worker', 'post-effects', 'audio'].map(name => [
    '/' + name + '.mjs', [name + '.mjs', 'text/javascript'],
  ]),
]);

const port = Number(process.env.F1_PORT ?? 4173);

createServer(async (request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1');
  const file = files.get(url.pathname);
  if (!file) {
    response.writeHead(404).end();
    return;
  }
  try {
    const body = await readFile(new URL(file[0], root));
    const contentType = file[1].startsWith('text/') ? file[1] + '; charset=utf-8' : file[1];
    const debug = hasLocalDebug && url.pathname === '/' && url.searchParams.get('debug') === 'perf';
    const html = debug ? body.toString().replace('<script type="module" src="./main.mjs">',
      '<script type="module" src="./performance-debug.mjs"></script>\n<script type="module" src="./main.mjs">') : body;
    response.writeHead(200, { 'Content-Type': contentType }).end(html);
  } catch (error) {
    console.error(error);
    response.writeHead(500).end();
  }
}).listen(port, '127.0.0.1', () => console.log('http://127.0.0.1:' + port));
