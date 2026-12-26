/* What a small screen keeps folded away (see .extra and .fold in style.css): More shows the rest of a screen's
 * buttons, and a panel's heading opens it. On a large screen everything is on show and neither does anything. */

/** Handles a press on one of those buttons. False if it is another button. */
export function foldPress(root: HTMLElement, button: HTMLElement): boolean {
  if (button.dataset.act === 'more') {
    showMore(root, !root.classList.contains('more'));
    return true;
  }
  if (button.dataset.act !== 'fold') return false;
  button.setAttribute('aria-expanded', String(button.parentElement!.classList.toggle('open')));
  return true;
}

export function showMore(root: HTMLElement, on: boolean): void {
  root.classList.toggle('more', on);
  for (const button of root.querySelectorAll<HTMLElement>('[data-act=more]')) {
    button.textContent = on ? 'Less' : 'More';
    button.setAttribute('aria-pressed', String(on));
  }
}

export const moreButton = (cls = ''): string =>
  `<button class="btn more-btn ${cls}" data-act="more" aria-pressed="false" title="Show the other buttons, or put them away">More</button>`;

/** A panel's heading, which opens and closes it on a small screen. `count` is the element a tally goes in. */
export const foldHead = (title: string, count: string): string =>
  `<button class="fold-head" data-act="fold" aria-expanded="false">${title} <span data-ref="${count}" class="text-ice"></span></button>`;
