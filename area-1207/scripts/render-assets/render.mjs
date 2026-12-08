/* Renders one example of every asset the game shows (sprites, base rooms, aircraft,
 * the globe, the logo, the sound effects) into assets/generated/, with an index.html to browse them.
 * The game never loads these files: they are for looking at, and for comparing with the art in assets/.
 *
 *   npm run assets              (or: node scripts/render-assets/render.mjs [output folder])
 *
 * entry.ts is bundled with the game's own src/ and run in headless Chromium, the copy Playwright keeps
 * in its cache (no Playwright package needed): the page is loaded from a file, driven over the DevTools
 * protocol, and what it renders is written out here. */

import { mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundle, bytesOf, page, run } from '../headless.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const project = resolve(here, '../..');
const dest = resolve(process.argv[2] ?? join(project, 'assets/generated'));

/** The title logo (ui/shell.ts) is kept to itself by the game: it is exported in the bundle only, never in src/.
 *  (The page icon is src/icon.ts, which exports it.) */
const expose = {
  name: 'expose',
  transform(code, id) {
    if (id.endsWith('/src/ui/shell.ts')) return `${code}\nexport { drawLogo };\n`;
    return null;
  },
};

const ORDER = ['floors', 'walls', 'objects', 'units', 'corpses', 'items', 'effects', 'overlays', 'base/rooms', 'base/aircraft', 'base', 'globe', 'ui', 'sounds', 'sounds/places', 'sounds/music'];
const TITLES = {
  floors: 'Floors (each variant)', walls: 'Walls (north side, west side)', objects: 'Objects (each variant)',
  units: 'Units (the eight facings, poses, colours)', corpses: 'Corpses', items: 'Items on the ground',
  effects: 'Effects', overlays: 'Overlays (on a grass-coloured backing, as they sit over the floor)',
  'base/rooms': 'Base rooms', 'base/aircraft': 'Aircraft in the hangar', base: 'Base ground and starting plan',
  globe: 'Globe', ui: 'Title and page icon', sounds: 'Sound effects (rendered offline, at the volume the game plays them)',
  'sounds/music': 'Music: each piece, and what changes it (10 seconds of each, at 22 kHz)',
  'sounds/places': 'Places: what runs under everything on the map, in the base and on the ground (5 seconds of each, at 22 kHz)',
};

/** index.html: every image and sound in the folder, by section, on the game's dark ground. */
function sheet(root) {
  const walk = (dir) => readdirSync(dir).sort().flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [relative(root, p)];
  });
  const files = walk(root).filter((f) => /\.(png|wav)$/.test(f));
  const section = (f) => f.slice(0, f.lastIndexOf('/'));
  const name = (f) => f.slice(f.lastIndexOf('/') + 1).replace(/\.\w+$/, '');
  const groups = ORDER.map((s) => [s, files.filter((f) => section(f) === s)]).filter(([, list]) => list.length);
  const figure = (f) => f.endsWith('.wav')
    ? `  <figure><audio controls preload="none" src="${f}"></audio><figcaption>${name(f)}</figcaption></figure>`
    : `  <figure><img src="${f}" alt="${name(f)}"><figcaption>${name(f)}</figcaption></figure>`;
  writeFileSync(join(root, 'index.html'), `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Area 1207: generated assets</title>
<style>
  body { background: #04070a; color: #c9d4cc; font: 13px ui-monospace, Menlo, Consolas, monospace; margin: 24px; }
  h1 { color: #ffb23f; font-size: 18px; margin: 0 0 4px; }
  h2 { color: #8dfba0; font-size: 14px; margin: 28px 0 10px; border-bottom: 1px solid #22302a; padding-bottom: 4px; }
  p { margin: 0 0 8px; color: #7d8b82; }
  .grid { display: flex; flex-wrap: wrap; gap: 14px; align-items: flex-end; }
  figure { margin: 0; padding: 8px; background: #0c1512; border: 1px solid #1d2a24; }
  figure img { display: block; image-rendering: pixelated; max-width: min(100%, 1400px); }
  figcaption { margin-top: 6px; color: #9fb0a5; }
  .on-ground figure { background: #3d6b3a; border-color: #4f8049; } .on-ground figcaption { color: #e4efe0; }
  audio { display: block; width: 220px; height: 30px; }
</style></head><body>
<h1>Area 1207: generated assets</h1>
<p>One example of everything the game shows: sprites from the hand-drawn art (src/art, npm run art) where it has them, drawn in code at start-up where it does not; sounds synthesised in code. Sprites are shown at 4× (the game draws them at whole-number zoom); the globe, logo and base plan as the game draws them.</p>
<p>Rendered ${new Date().toISOString().slice(0, 10)} from src/ by scripts/render-assets (npm run assets). The game never loads these files.</p>
${groups.map(([s, list]) => `<h2>${TITLES[s] ?? s}</h2>\n<div class="grid${s === 'overlays' ? ' on-ground' : ''}">\n${list.map(figure).join('\n')}\n</div>`).join('\n')}
</body></html>
`);
  return files.length;
}

const code = await bundle(project, join(here, 'entry.ts'), [expose]);
const out = await run(page(code, '', '<link id="icon" rel="icon">'));
for (const [key, url] of Object.entries(out)) {
  const file = join(dest, key);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, bytesOf(url));
}
const listed = sheet(dest);
const shown = relative(process.cwd(), dest);
console.log(`${Object.keys(out).length} files written to ${shown.startsWith('..') ? dest : shown || '.'}, ${listed} listed in index.html`);
