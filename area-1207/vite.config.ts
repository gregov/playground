import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { type Plugin, defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { render } from './src/ui/markdown.ts';
import { clean, poseCount, source } from './src/render/pose.ts';

const file = (path: string): string => fileURLToPath(new URL(path, import.meta.url));
const MANUAL = file('docs/manual.md');

/** Puts the player's manual, docs/manual.md, into manual.html as plain HTML, with its chapters down the
 *  side, whenever the page is served or built. The page needs no script to be read. Its pictures are found
 *  from docs/, where the manual is, and Vite takes them into the build like any picture in a page. */
function manual(): Plugin {
  return {
    name: 'area-1207-manual',
    transformIndexHtml: {
      order: 'pre',
      handler(html, context) {
        if (!context.filename.endsWith('manual.html')) return html;
        const picture = (src: string): string => (/^([a-z]+:|\/|#)/i.test(src) ? src : `./docs/${src}`);
        const { html: text, headings } = render(readFileSync(MANUAL, 'utf8'), { picture });
        const chapters = headings.filter((h) => h.level === 2 && h.id !== 'contents').map((h) => `<a href="#${h.id}">${h.html}</a>`).join('');
        return html.replace('<!--contents-->', chapters).replace('<!--manual-->', text);
      },
    },
    configureServer(server) {
      // an edit to the manual shows on the page as soon as it is saved
      server.watcher.add(MANUAL);
      server.watcher.on('change', (changed) => {
        if (changed === MANUAL) server.ws.send({ type: 'full-reload' });
      });
    },
  };
}

/** The pose editor (tools/pose-editor, npm run poses) saves what it records through the dev server: a POST of the table to
 *  /__poses is checked, and written as src/render/poses.ts. Only while the page is served, never in the build, and only
 *  from a page the dev server itself gave. */
function poses(): Plugin {
  const target = file('src/render/poses.ts');
  return {
    name: 'area-1207-poses',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__poses', (req, res) => {
        const reply = (status: number, text: string): void => { res.statusCode = status; res.end(text); };
        if (req.method !== 'POST') return reply(405, 'POST the table of poses');
        if (req.headers.origin !== `http://${req.headers.host}`) return reply(403, 'not from the editor page');
        let body = '';
        req.on('data', (chunk: Buffer) => {
          body += chunk;
          if (body.length > 2_000_000) req.destroy();
        });
        req.on('end', () => {
          try {
            const table = clean(JSON.parse(body));
            writeFileSync(target, source(table));
            reply(200, String(poseCount(table)));
          } catch (error) {
            reply(400, (error as Error).message);
          }
        });
      });
    },
  };
}

// base './' keeps every asset URL relative, so dist/ can be served as it is from any folder.
// Two pages: the game, and its manual.
export default defineConfig({
  base: './',
  plugins: [tailwindcss(), manual(), poses()],
  build: {
    outDir: 'dist',
    rolldownOptions: { input: { main: file('index.html'), manual: file('manual.html') } },
  },
});
