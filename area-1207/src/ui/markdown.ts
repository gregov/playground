/* A small Markdown renderer, for the player's manual (docs/manual.md), which the build turns into
 * manual.html. It knows what the manual uses and nothing more: headings, paragraphs, rules, lists whose
 * items run on over indented lines, tables, pictures, and inline bold, italic, code and links. Headings get
 * the ids GitHub would give them, so the manual's own links work the same on GitHub and in the game's page.
 * A paragraph that starts with a picture is a figure, and the rest of it is the caption.
 * Everything in the source is escaped before any markup is added. */

export interface Options {
  /** Where a picture's address points from the page, given where it points from the Markdown file. */
  picture?: (src: string) => string;
}

export interface Heading {
  level: number;
  id: string;
  /** The heading's text, as HTML. */
  html: string;
}

const escape = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A heading's text without its markup: what a reader sees, and what its id is made from. */
function plain(text: string): string {
  return text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*`]/g, '');
}

/** The id GitHub gives a heading: lower case, punctuation dropped, each space a hyphen. */
export function slug(text: string): string {
  return plain(text).toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, '').replace(/ /g, '-');
}

const PICTURE = /!\[([^\]]*)\]\(([^)\s]+)\)/g;

/** One line's worth of inline markup. Code spans are taken out first, so nothing inside them is touched. */
export function inline(text: string, options: Options = {}): string {
  const codes: string[] = [];
  let html = text.replace(/`([^`]+)`/g, (_, code: string) => `\u{e000}${codes.push(escape(code)) - 1}\u{e001}`);
  html = escape(html)
    .replace(PICTURE, (_, alt: string, src: string) => `<img src="${options.picture ? options.picture(src) : src}" alt="${alt}">`)
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label: string, href: string) =>
      `<a href="${href}"${/^https?:/.test(href) ? ' target="_blank" rel="noopener"' : ''}>${label}</a>`)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*\s](?:[^*]*[^*\s])?)\*/g, '<em>$1</em>');
  return html.replace(/\u{e000}(\d+)\u{e001}/gu, (_, n: string) => `<code>${codes[Number(n)]}</code>`);
}

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^(-{3,}|\*{3,})\s*$/;
const BULLET = /^[-*]\s+/;
const NUMBER = /^\d+\.\s+/;
const SEPARATOR = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;

/** The cells of a table row. */
function cells(row: string): string[] {
  return row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
}

/** Renders a whole document. Returns the HTML and its headings, in order, for a table of contents. */
export function render(source: string, options: Options = {}): { html: string; headings: Heading[] } {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  const headings: Heading[] = [];
  const taken = new Map<string, number>();
  const blank = (n: number): boolean => (lines[n] ?? '').trim() === '';
  const isTable = (n: number): boolean => (lines[n] ?? '').trimStart().startsWith('|') && SEPARATOR.test(lines[n + 1] ?? '');
  const startsBlock = (n: number): boolean => {
    const line = lines[n] ?? '';
    return HEADING.test(line) || RULE.test(line) || BULLET.test(line) || NUMBER.test(line) || isTable(n);
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (blank(i)) {
      i++;
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      const level = heading[1]!.length;
      const text = heading[2]!;
      // a second heading with the same words gets -1, a third -2, as on GitHub
      const base = slug(text);
      const seen = taken.get(base) ?? 0;
      taken.set(base, seen + 1);
      const id = seen === 0 ? base : `${base}-${seen}`;
      const html = inline(text);
      headings.push({ level, id, html });
      out.push(`<h${level} id="${id}">${html}</h${level}>`);
      i++;
    } else if (RULE.test(line)) {
      out.push('<hr>');
      i++;
    } else if (isTable(i)) {
      const head = cells(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i]!.trimStart().startsWith('|')) rows.push(cells(lines[i++]!));
      out.push(`<div class="table"><table><thead><tr>${head.map((c) => `<th>${inline(c, options)}</th>`).join('')}</tr></thead><tbody>${rows
        .map((row) => `<tr>${head.map((_, n) => `<td>${inline(row[n] ?? '', options)}</td>`).join('')}</tr>`)
        .join('')}</tbody></table></div>`);
    } else if (BULLET.test(line) || NUMBER.test(line)) {
      // a list: each item runs on over the indented lines after it; a blank line between two items keeps it going
      const marker = BULLET.test(line) ? BULLET : NUMBER;
      const items: string[] = [];
      while (i < lines.length) {
        if (marker.test(lines[i]!)) {
          items.push(lines[i]!.replace(marker, ''));
          i++;
        } else if (!blank(i) && /^\s/.test(lines[i]!) && items.length > 0) {
          items[items.length - 1] += ` ${lines[i]!.trim()}`;
          i++;
        } else if (blank(i) && marker.test(lines[i + 1] ?? '')) {
          i++;
        } else break;
      }
      const tag = marker === BULLET ? 'ul' : 'ol';
      out.push(`<${tag}>${items.map((item) => `<li>${inline(item, options)}</li>`).join('')}</${tag}>`);
    } else {
      const words: string[] = [];
      while (i < lines.length && !blank(i) && (words.length === 0 || !startsBlock(i))) words.push(lines[i++]!.trim());
      const text = words.join(' ');
      const figure = /^(!\[[^\]]*\]\([^)\s]+\))\s*(.*)$/.exec(text);
      if (figure) {
        // a picture, and what follows it as its caption (in italics in the source, for GitHub's sake)
        const caption = figure[2]!.replace(/^\*([^*].*[^*]|[^*])\*$/, '$1');
        out.push(`<figure>${inline(figure[1]!, options)}${caption ? `<figcaption>${inline(caption, options)}</figcaption>` : ''}</figure>`);
      } else {
        out.push(`<p>${inline(text, options)}</p>`);
      }
    }
  }
  return { html: out.join('\n'), headings };
}
