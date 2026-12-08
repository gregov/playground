/* What the scripts that draw with the game's own code share (render-assets, import-art, manual-figures): a script
 * bundled in memory with the game's src/, and a page run in the headless Chromium that Playwright keeps in its cache
 * (no Playwright package needed), driven over the DevTools protocol. The page is loaded from a file, so its script
 * is inlined: Chromium will not load a module file over file://. It puts what it makes on globalThis.out, as
 * name → string, and sets globalThis.done when it has finished. */

import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, platform, tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';

/** The script at `entry`, bundled with what it imports from the project, as one module's code. */
export async function bundle(project, entry, plugins = []) {
  const result = await build({
    configFile: false,
    root: project,
    logLevel: 'error',
    plugins,
    build: { write: false, minify: false, lib: { entry, formats: ['es'], fileName: 'bundle' } },
  });
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output);
  return outputs.find((o) => o.type === 'chunk' && o.isEntry).code;
}

/** A page that runs the bundled code, after a plain script that may set things up for it. */
export function page(code, prelude = '', head = '') {
  return `<!DOCTYPE html><html><head><meta charset="utf-8">${head}</head><body>
${prelude ? `<script>${prelude}</script>` : ''}
<script type="module">\n${code.replace(/<\/script>/g, '<\\/script>')}\n</script></body></html>`;
}

/** Playwright's headless Chromium, the newest there is: where Playwright keeps its browsers on this system, unless
 *  PLAYWRIGHT_BROWSERS_PATH says otherwise. */
function chromium() {
  const os = platform();
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH
    || join(homedir(), os === 'darwin' ? 'Library/Caches' : os === 'win32' ? 'AppData/Local' : '.cache', 'ms-playwright');
  const missing = `no headless Chromium under ${cache}: run "npx playwright install chromium-headless-shell" once`;
  if (!existsSync(cache)) throw new Error(missing);
  const version = (d) => Number(d.split('-').pop()) || 0;
  const shell = readdirSync(cache).filter((d) => d.startsWith('chromium_headless_shell-')).sort((a, b) => version(a) - version(b)).pop();
  if (!shell) throw new Error(missing);
  const folder = readdirSync(join(cache, shell)).find((d) => d.startsWith('chrome-headless-shell'));
  if (!folder) throw new Error(missing);
  return join(cache, shell, folder, os === 'win32' ? 'chrome-headless-shell.exe' : 'chrome-headless-shell');
}

/** Opens the page in headless Chromium, waits for it to finish, and returns everything it put on globalThis.out. */
export async function run(html, { seconds = 120 } = {}) {
  const work = mkdtempSync(join(tmpdir(), 'area-1207-page-'));
  const profile = join(work, 'profile');
  const file = join(work, 'page.html');
  writeFileSync(file, html);
  const chrome = spawn(chromium(), ['--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
  try {
    // Chromium picks a free port and writes it into the profile
    let port;
    for (let i = 0; i < 100 && !port; i++) {
      try { port = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch { await new Promise((r) => setTimeout(r, 100)); }
    }
    if (!port) throw new Error('headless Chromium did not start');
    const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
    await new Promise((r) => ws.addEventListener('open', r));
    let seq = 0;
    const pending = new Map();
    const errors = [];
    ws.addEventListener('message', (e) => {
      const msg = JSON.parse(e.data);
      if (msg.id && pending.has(msg.id)) {
        pending.get(msg.id)(msg);
        pending.delete(msg.id);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        errors.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text);
      }
    });
    const send = (method, params = {}) => new Promise((r) => {
      const id = ++seq;
      pending.set(id, r);
      ws.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async (expression) =>
      (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.result?.value;

    await send('Runtime.enable');
    await send('Page.navigate', { url: `file://${file}` });
    for (let i = 0; i < seconds * 10 && !errors.length && !(await evaluate('globalThis.done === true')); i++) {
      await new Promise((r) => setTimeout(r, 100));
    }
    if (errors.length) throw new Error(`the page failed:\n${errors.join('\n')}`);
    const keys = await evaluate('globalThis.out ? Object.keys(globalThis.out) : null');
    if (!keys) throw new Error(`the page did not finish within ${seconds} seconds`);
    const out = {};
    for (const key of keys) out[key] = await evaluate(`globalThis.out[${JSON.stringify(key)}]`);
    ws.close();
    return out;
  } finally {
    // wait for it to go: until it has, it is still writing into the profile that is about to be removed
    if (chrome.exitCode === null && chrome.signalCode === null) {
      const exited = new Promise((r) => chrome.once('exit', r));
      chrome.kill();
      await exited;
    }
    rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  }
}

/** The bytes of a data URL. */
export const bytesOf = (url) => Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
