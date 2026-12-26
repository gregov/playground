/* Plays through the built game in headless Chromium: the title, a turn of every kind of mission, a campaign on its first
 * day and in its last months, the map and every tab of the base, through the game's text mode (public/agents.txt).
 * It fails on the first error of the page, the first missing file or the first order refused, and leaves a picture of
 * each screen to look at.
 *
 *   npm run play                (builds first; or: node scripts/play.mjs [folder for the pictures]) */

import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';
import { inBrowser } from './headless.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pictures = resolve(process.argv[2] ?? join(tmpdir(), 'area-1207-play'));
const MISSIONS = ['wreck', 'terror', 'outpost', 'infiltration', 'defence'];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

mkdirSync(pictures, { recursive: true });
// the whole playground is served, as on its site: the game loads gamepad.js from two folders up;
// 'mpa': a missing file is a 404, not the front page
const server = await preview({ root, appType: 'mpa', logLevel: 'error', build: { outDir: '..' }, preview: { port: 0 } });
const url = `${new URL(server.resolvedUrls.local[0]).origin}/area-1207/dist/index.html?seed=1207`;

try {
  await inBrowser(async ({ open, evaluate, errors, send }) => {
    /** Runs the code in the page, with `a` the agent; stops at what the page threw or what the code did. */
    const play = async (code) => {
      const result = await evaluate(`(async () => {
        const a = area1207.agent;
        const press = async (act, arg) => { const o = await a.press(act, arg); if (!o.ok) throw new Error(act + ' refused: ' + o.reason); return o; };
        const on = (screen) => { if (a.screen() !== screen) throw new Error('on ' + a.screen() + ', not ' + screen); };
        ${code}
      })().then(() => 'ok', (e) => String(e?.stack ?? e))`);
      if (errors.length || result !== 'ok') throw new Error(`${code.trim()}\n${[...errors, result].join('\n')}`);
    };
    const title = async () => {
      await open(url);
      for (let i = 0; i < 100 && !(await evaluate("typeof area1207 !== 'undefined' && document.readyState === 'complete'")); i++) await wait(100);
      await play("a.instant(true); on('title');");
    };
    const picture = async (name) => {
      await wait(500);   // a few frames, for what fades in
      const { result } = await send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(pictures, `${name}.png`), Buffer.from(result.data, 'base64'));
      console.log(name);
    };

    /** The hidden developer menu: any mission, a campaign at any stage. */
    const start = async (act, arg) => {
      await title();
      await evaluate("dispatchEvent(new KeyboardEvent('keydown', { code: 'Backquote', bubbles: true }))");
      await play(`await press('${act}', '${arg}');`);
    };

    await send('Log.enable');   // a picture or a script that is missing is an error too
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
    await title();
    await picture('title');

    for (const kind of MISSIONS) {
      await start('devMission', kind);
      await play("on('ground'); await a.endTurn();");
      await picture(`mission-${kind}`);
    }

    await title();
    await play("await press('campaign'); on('setup'); await press('start'); on('map');");
    await picture('campaign-new');

    for (const phase of ['dawn', 'end']) {
      await start('devPhase', phase);
      await play("on('map'); await a.waitFor({ hours: 6, speed: 4 }); if (a.dialog()) await press('closeDialog');");
      await picture(`campaign-${phase}-map`);
      await play("await press('base'); on('base');");
      const tabs = await evaluate("area1207.agent.buttons().filter((b) => b.act === 'tab' && !b.disabled).map((b) => b.arg)");
      for (const tab of tabs) {
        await play(`await press('tab', '${tab}');`);
        await picture(`campaign-${phase}-base-${tab}`);
      }
    }
  });
} finally {
  await server.close();
}
console.log(`no errors; pictures in ${pictures}`);
