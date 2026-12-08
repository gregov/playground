/* The renderer that turns the player's manual into its page, and the manual itself: every link in it
 * leads somewhere on the page. */

import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';

import { inline, render, slug } from '../src/ui/markdown.ts';

test('headings get the ids GitHub gives them, a repeat with a number after it', () => {
  assert.equal(slug('6. Money, the regions and the month'), '6-money-the-regions-and-the-month');
  assert.equal(slug("The month's report"), 'the-months-report');
  assert.equal(slug('*Their engines* and `code`'), 'their-engines-and-code');
  const { html, headings } = render('# Title\n\n### Controls\n\ntext\n\n### Controls\n');
  assert.deepEqual(headings.map((h) => [h.level, h.id]), [[1, 'title'], [3, 'controls'], [3, 'controls-1']]);
  assert.match(html, /<h3 id="controls-1">Controls<\/h3>/);
});

test('inline: bold, italic, code and links, with everything else escaped', () => {
  assert.equal(inline('**bold** and *it* and `a < b`'), '<strong>bold</strong> and <em>it</em> and <code>a &lt; b</code>');
  assert.equal(inline('see [the scorecard](#the-scorecard)'), 'see <a href="#the-scorecard">the scorecard</a>');
  assert.equal(inline('[out](https://example.org)'), '<a href="https://example.org" target="_blank" rel="noopener">out</a>');
  assert.equal(inline('<script>&'), '&lt;script&gt;&amp;');
  assert.equal(inline('`**not bold**`'), '<code>**not bold**</code>');
  assert.equal(inline('*% TU* is a share'), '<em>% TU</em> is a share');
});

test('pictures: inline, and a paragraph that starts with one is a figure with the rest as its caption', () => {
  assert.equal(inline('see ![a map](images/map.png)'), 'see <img src="images/map.png" alt="a map">');
  assert.equal(inline('![a map](images/map.png)', { picture: (src) => `./docs/${src}` }), '<img src="./docs/images/map.png" alt="a map">');
  assert.equal(render('![The squad](images/squad.png)\n*Four of them, in their colours.*').html,
    '<figure><img src="images/squad.png" alt="The squad"><figcaption>Four of them, in their colours.</figcaption></figure>');
  assert.equal(render('![Alone](a.png)').html, '<figure><img src="a.png" alt="Alone"></figure>');
  assert.equal(render('Text with ![a](a.png) in it.').html, '<p>Text with <img src="a.png" alt="a"> in it.</p>');
});

test('blocks: paragraphs over several lines, rules, lists that run on, tables', () => {
  const { html } = render([
    'One line',
    'and the next.',
    '',
    '---',
    '',
    '- first, running',
    '  on here',
    '- second',
    '',
    '1. one',
    '2. two',
    '',
    '| Room | Cost |',
    '| --- | --- |',
    '| Lift | 300K |',
    '| Hangar | |',
    'After the table.',
  ].join('\n'));
  assert.equal(html, [
    '<p>One line and the next.</p>',
    '<hr>',
    '<ul><li>first, running on here</li><li>second</li></ul>',
    '<ol><li>one</li><li>two</li></ol>',
    '<div class="table"><table><thead><tr><th>Room</th><th>Cost</th></tr></thead><tbody><tr><td>Lift</td><td>300K</td></tr><tr><td>Hangar</td><td></td></tr></tbody></table></div>',
    '<p>After the table.</p>',
  ].join('\n'));
});

test('the manual: every link on its page leads to one of its headings', () => {
  const { html, headings } = render(readFileSync(new URL('../docs/manual.md', import.meta.url), 'utf8'));
  const ids = new Set(headings.map((h) => h.id));
  assert.equal(ids.size, headings.length, 'no two headings share an id');
  const links = [...html.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]!);
  assert.ok(links.length >= 15, `the contents and the cross-references: ${links.length}`);
  assert.deepEqual(links.filter((id) => !ids.has(id)), []);
  assert.ok(ids.has('contents'), 'the bar\'s Contents link has somewhere to go');
  // nothing was left as Markdown: no table rows, no bold markers, no list dashes at the start of a paragraph
  assert.doesNotMatch(html, /<p>\||\*\*|<p>- /);
});

test('the manual: every picture in it is there, and every one in docs/images is used', () => {
  const source = readFileSync(new URL('../docs/manual.md', import.meta.url), 'utf8');
  const pictures = [...source.matchAll(/!\[[^\]]*\]\(([^)\s]+)\)/g)].map((m) => m[1]!);
  assert.ok(pictures.length >= 8, `pictures: ${pictures.length}`);
  assert.deepEqual(pictures.filter((src) => !existsSync(new URL(`../docs/${src}`, import.meta.url))), []);
  const drawn = readdirSync(new URL('../docs/images/', import.meta.url)).map((f) => `images/${f}`);
  assert.deepEqual(drawn.filter((f) => !pictures.includes(f)), [], 'no picture is drawn for nothing');
  const { html } = render(source);
  assert.equal((html.match(/<figure>/g) ?? []).length, pictures.length, 'each picture stands as a figure, with its caption');
});
