/* The panel of the guide for a first campaign: what to do next, in a box that stays out of the way and
 * can be folded down to its title. The steps, and when each is done, are in engine/guide.ts. */

import type { Campaign } from '../state/types.ts';
import { type GuideView, guideStep } from '../engine/guide.ts';

export type GuideAction = 'guideNext' | 'guideSkip' | 'guideFold';

/** Where the box floats on the map and on the ground: clear of the panels that matter most there. In the
 *  base it takes a row of the screen's own, above the line at the bottom, so that it covers nothing. */
const PLACE: Record<'map' | 'ground', string> = {
  map: 'absolute left-1/2 top-14 -translate-x-1/2 w-[min(30rem,calc(100%-1rem))]',
  ground: 'absolute right-2 top-[19rem] w-[min(28rem,calc(100%-1rem))]',
};

export class GuidePanel {
  private readonly root: HTMLElement;
  private readonly baseSlot: HTMLElement;
  /** On the map: where the header ends, in pixels from the top of the screen. The header wraps onto a second row
   *  when the window is narrow, and the box has to clear the clock's buttons either way. */
  private readonly mapTop: () => number | null;
  private folded = false;
  private shown = '';

  constructor(root: HTMLElement, baseSlot: HTMLElement, onAction: (action: GuideAction) => void, mapTop: () => number | null = () => null) {
    this.root = root;
    this.baseSlot = baseSlot;
    this.mapTop = mapTop;
    const listen = (event: MouseEvent): void => {
      const button = (event.target as HTMLElement).closest<HTMLElement>('[data-act^=guide]');
      if (!button) return;
      event.stopPropagation();
      (button as HTMLButtonElement).blur();
      const action = button.dataset.act as GuideAction;
      if (action === 'guideFold') {
        this.folded = !this.folded;
        this.shown = '';
        return;
      }
      onAction(action);
    };
    root.addEventListener('click', listen);
    baseSlot.addEventListener('click', listen);
  }

  /** Shows the step the campaign has reached, on the screen that is showing; nothing if there is no guide. */
  show(campaign: Campaign | null, screen: GuideView['screen'] | null): void {
    const id = campaign?.guide ?? null;
    const step = campaign ? guideStep(campaign) : undefined;
    const key = step && screen ? `${id}|${screen}|${this.folded}` : '';
    if (key === this.shown) {
      if (screen === 'map') this.clearHeader();
      return;
    }
    this.shown = key;
    this.root.innerHTML = '';
    this.baseSlot.innerHTML = '';
    this.baseSlot.classList.add('hidden');
    if (!step || !screen || !campaign) return;
    const inBase = screen === 'base';
    if (inBase) this.baseSlot.classList.remove('hidden');
    const fold = `<button class="btn !px-2" data-act="guideFold" title="${this.folded ? 'Show the guide' : 'Fold the guide away'}">${this.folded ? '+' : '−'}</button>`;
    const buttons = `<button class="btn" data-act="guideSkip" title="No more guide in this campaign">Stop the guide</button>
      ${step.done ? '' : `<button class="btn btn-go" data-act="guideNext">${step.button ?? 'Go on'}</button>`}`;
    const text = `<p class="m-0 normal-case leading-relaxed tracking-normal">${step.text(campaign)}</p>`;
    const title = `<span class="shrink-0 text-amber">Guide · ${step.part}</span>`;
    const box = 'bevel pointer-events-auto font-mono text-[11px] uppercase tracking-widest text-phos shadow-[0_0_0_1px_#ffb23f55]';
    (inBase ? this.baseSlot : this.root).innerHTML = inBase
      // in the base, one row: the title, the words, the buttons
      ? `<aside class="${box} flex items-center gap-3 px-3 py-1.5" aria-live="polite">
          ${title}${this.folded ? '<span class="flex-1"></span>' : `<div class="flex-1">${text}</div><div class="flex shrink-0 gap-2">${buttons}</div>`}${fold}
        </aside>`
      : `<aside class="${box} ${PLACE[screen as 'map' | 'ground']} z-20 flex flex-col gap-2 px-3 py-2" aria-live="polite">
          <div class="flex items-center gap-2">${title}<span class="ml-auto">${fold}</span></div>
          ${this.folded ? '' : `${text}<div class="flex justify-end gap-2">${buttons}</div>`}
        </aside>`;
    if (screen === 'map') this.clearHeader();
  }

  /** On the map, puts the box a little below the header, however many rows it takes. */
  private clearHeader(): void {
    const box = this.root.firstElementChild as HTMLElement | null;
    const bottom = this.mapTop();
    if (!box || bottom === null) return;
    const top = `${Math.round(bottom + 6)}px`;
    if (box.style.top !== top) box.style.top = top;
  }
}
