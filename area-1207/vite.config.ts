import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { type Plugin, defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { render } from './src/ui/markdown.ts';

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

// base './' keeps every asset URL relative, so dist/ can be served as it is from any folder.
// Two pages: the game, and its manual.
export default defineConfig({
  base: './',
  plugins: [tailwindcss(), manual()],
  build: {
    outDir: 'dist',
    rolldownOptions: { input: { main: file('index.html'), manual: file('manual.html') } },
  },
});
