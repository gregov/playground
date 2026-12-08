/* Draws the pictures in the player's manual, docs/images/, with the game's own sprites and renderer (entry.ts, run
 * in headless Chromium: see ../headless.mjs). Run it again after the art or the look of the game changes.
 *
 *   npm run figures          (or: node scripts/manual-figures/make.mjs) */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundle, bytesOf, page, run } from '../headless.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const project = resolve(here, '../..');
const dest = join(project, 'docs/images');

const code = await bundle(project, join(here, 'entry.ts'));
const out = await run(page(code));
mkdirSync(dest, { recursive: true });
for (const [name, url] of Object.entries(out)) {
  const bytes = bytesOf(url);
  writeFileSync(join(dest, name), bytes);
  console.log(`${relative(process.cwd(), join(dest, name))}  ${Math.round(bytes.length / 1024)} KB`);
}
