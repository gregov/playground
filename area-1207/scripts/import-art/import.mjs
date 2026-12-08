/* Imports the hand-drawn art: cuts the sheets under assets/sheets/ (listed in sheets.ts) into the game's sprites,
 * at the game's own size, and writes them into one picture, src/art/atlas.png, with an index, src/art/index.ts.
 * The game loads that picture and shows these sprites in place of the ones it draws in code (src/render/art.ts).
 *
 *   npm run art              (or: node scripts/import-art/import.mjs)
 *
 * entry.ts does the work, in headless Chromium (see ../headless.mjs): the sheets go in as data URLs, and each
 * sprite is measured against the one the game draws in code, so that it takes that one's size and place. */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundle, bytesOf, page, run } from '../headless.mjs';
import { SHEETS } from './sheets.ts';

const here = dirname(fileURLToPath(import.meta.url));
const project = resolve(here, '../..');
const assets = join(project, 'assets/sheets');
const dest = join(project, 'src/art');
const TYPES = { '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' };

const sources = {};
for (const [key, file] of Object.entries(SHEETS)) {
  const path = join(assets, file);
  if (!existsSync(path)) throw new Error(`missing sheet: assets/sheets/${file}`);
  sources[key] = `data:${TYPES[extname(path).toLowerCase()]};base64,${readFileSync(path).toString('base64')}`;
}
// the game imports the index: until the first import there is none, so an empty one stands in
mkdirSync(dest, { recursive: true });
if (!existsSync(join(dest, 'index.ts'))) {
  writeFileSync(join(dest, 'index.ts'),
    'export const ART: Record<string, readonly [x: number, y: number, w: number, h: number, ox: number, oy: number]> = {};\n');
}

const code = await bundle(project, join(here, 'entry.ts'));
const out = await run(page(code, `globalThis.sources = ${JSON.stringify(sources)};`));
writeFileSync(join(dest, 'atlas.png'), bytesOf(out['atlas.png']));
writeFileSync(join(dest, 'index.ts'), out['index.ts']);
console.log(out['report.txt']);
console.log(`written: ${relative(process.cwd(), join(dest, 'atlas.png'))}, ${relative(process.cwd(), join(dest, 'index.ts'))}`);
