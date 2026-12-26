/* The panels round a site: status bar with a button for each hostile in view, squad list, objectives,
 * minimap, the selected operative's card with what it holds and its orders, the inventory, the map
 * screen, and the summary that closes a mission. Plain DOM, styled with Tailwind classes. */

import { foldHead, foldPress, moreButton, showMore } from './fold.ts';
import type { Mission, MissionKind, Unit } from '../state/types.ts';
import { COST } from '../engine/tiles.ts';
import { DIR_NAMES } from '../engine/grid.ts';
import { rankIndex } from '../engine/ranks.ts';
import { VEST_NAMES, totalWounds } from '../engine/items.ts';
import { reviveTurnsLeft } from '../engine/kit.ts';
import { meter } from './worldHud.ts';
import type { Summary } from '../engine/mission.ts';
import { ACCENTS, type Atlas, accentEdge, accentOf, figureOf } from '../render/sprites.ts';

/** The words for how a mission ended, by what kind of mission it was. */
export function outcomeTitle(kind: MissionKind | undefined, outcome: 'won' | 'lost' | 'withdrawn'): string {
  if (kind === 'defence') return outcome === 'won' ? 'The base has held' : outcome === 'lost' ? 'The base has fallen' : 'The base is abandoned';
  if (kind === 'terror' && outcome === 'won') return 'The town is safe';
  if ((kind === 'outpost' || kind === 'infiltration') && outcome === 'won') return 'Outpost destroyed';
  return outcome === 'won' ? 'Site secured' : outcome === 'lost' ? 'Squad lost' : 'Squad withdrawn';
}

export type Tone = 'info' | 'good' | 'warn' | 'bad';

/** The kinds of shot Keep can hold time units back for, as the button says them: a burst is what the rules call auto. */
const KEEP_NAMES: Record<'snap' | 'aimed' | 'auto', string> = { snap: 'snap', aimed: 'aimed', auto: 'burst' };

/** What the buttons do. The controller supplies these; some carry an argument (`data-arg`). */
export type HudAction =
  | 'kneel' | 'turn' | 'door' | 'next' | 'done' | 'centre' | 'endTurn' | 'rise' | 'sink'
  | 'snap' | 'aimed' | 'auto' | 'throw' | 'prime' | 'fuse' | 'reload' | 'strike' | 'use' | 'control' | 'hand' | 'reserve' | 'hold' | 'overwatch'
  | 'inventory' | 'inv' | 'map' | 'mapLevel' | 'contact' | 'objective' | 'allLevels'
  | 'dismiss' | 'finish' | 'closeReport' | 'resetTurn' | 'cardStep' | 'squadMode'
  | 'levelUp' | 'levelDown' | 'levelAuto' | 'zoomIn' | 'zoomOut'
  | 'sound' | 'reach' | 'fullscreen' | 'menu';

/** An order with a price: what it costs, and whether it can be paid for now. */
export interface Priced {
  cost: number;
  ok: boolean;
}

/** One order for one thing the operative carries. */
export interface KitOrder {
  act: HudAction;
  label: string;
  /** Time units, taking it up into a hand included. */
  cost: number;
  /** Why it cannot be given now, or null if it can. */
  why: string | null;
  /** Armed, or waiting for its click. */
  on: boolean;
  /** The kind of shot a plain click on a hostile fires. */
  mark: boolean;
  /** What it does. */
  title: string;
}

/** Something the operative can act with, and its orders: what is in each hand, and what on the belt or in the
 *  pack has an order of its own (a sidearm, a grenade, a medkit). An order for one of those first takes it up
 *  into a free hand; one for the other hand first makes that the hand in use. */
export interface KitGroup {
  /** Where it is, as the buttons' data-arg says it: '0' or '1' for a hand, 'belt:2' or 'pack:0'. */
  at: string;
  where: 'R' | 'L' | 'Belt' | 'Pack';
  /** What it is, in words; empty for an empty hand. */
  text: string;
  /** The hand in use: what the keys and a plain click on a hostile go by. */
  lit: boolean;
  orders: KitOrder[];
  /** The fuse chooser is open for what is in this hand. */
  fusing: boolean;
}

export interface HudView {
  mission: Mission;
  selected: Unit | undefined;
  surveyed: number;
  level: number;
  autoLevel: boolean;
  /** Every level drawn, roofs and all. */
  allLevels: boolean;
  sound: boolean;
  reach: boolean;
  turnMode: boolean;
  /** The door beside the selected operative, if there is one. */
  door: 'open' | 'closed' | null;
  /** What working that door costs: turning to it, then the door. */
  doorCost: number | null;
  /** Going straight up or down a level, flying or on a lift pad: what it costs, or null if it cannot be done. */
  rise: number | null;
  sink: number | null;
  /** True while something is playing out (a walk, gunfire, the other side's turn): orders are locked. */
  busy: boolean;
  /** What the operative carries that it can act with, each with every order it can be given. */
  kit: KitGroup[];
  /** A blow with what is in the hand in use, and whether one is waiting for its click. */
  strike: Priced;
  striking: boolean;
  /** Time units walking leaves untouched, for the kind of shot kept back. */
  keep: number;
  /** Whether Keep does anything: a reserve is set (to be cycled off), or what is left pays for some kind of shot. */
  keepable: boolean;
  /** Hostiles in view right now. */
  contacts: { id: number; name: string }[];
  hostileTurn: boolean;
  /** The mission is over and nothing is playing out: End turn becomes the way back to the report. */
  over: boolean;
  /** Whether the squad can go back to the start of its turn, and whether Reset turn has been pressed once already. */
  canReset: boolean;
  resetArmed: boolean;
  /** Walks are for the whole squad (the Squad button); and whether that can be, with no hostile in view. */
  squadMode: boolean;
  /** Quick mode: the squad walks together unless told otherwise, and Overwatch has a button. */
  quick: boolean;
  /** Whether the selected operative has the time units, and the gun, to go on watch. */
  canWatch: boolean;
  squadOk: boolean;
}

/** An operative as the card shows them, on top of what they carry: who, how they stand now against what they are at
 *  their best, their wounds, their armour, and what weighs on them. */
export interface OperativeCard {
  unit: Unit;
  /** Lines under the name: kneeling, holding fire, time kept back, done for the turn. */
  notes: string[];
  /** Each wound, where, how many, and what it spoils. */
  wounds: { part: string; count: number; spoils: string }[];
  weight: number;
}

/** The inventory: what the selected operative carries, and what lies at its feet; with their card above it. */
export interface InventoryView {
  card: OperativeCard;
  name: string;
  tu: number;
  /** Each place, with what is in it. `picked` marks the one in the cursor; `put` is the price of putting it here, or why not. */
  places: { title: string; slot: string; items: { place: string; text: string; picked: boolean }[]; room: string; put: Priced | string | null }[];
  note: string;
}

const TONES: Record<Tone, string> = {
  info: 'text-phos',
  good: 'text-ice',
  warn: 'text-amber',
  bad: 'text-alert',
};

/** A rank as a badge: a pip for each step up from recruit. */
export function badge(rank: string): string {
  const n = rankIndex(rank);
  if (n === 0) return '<span class="text-phos-dim" title="Recruit">·</span>';
  const officer = n >= 2;
  return `<span class="${officer ? 'text-amber' : 'text-ice'}" title="${rank}">${officer ? '◆'.repeat(n - 1) : '▴'}</span>`;
}

const bar = (id: string, label: string, fill: string, kept = false): string => `
  <div class="flex items-center gap-2">
    <span class="w-12 text-phos-dim">${label}</span>
    <div data-ref="${id}Bar" class="bevel-in relative h-3 min-w-16 flex-1"><div data-ref="${id}Fill" class="absolute inset-y-0 left-0 ${fill}"></div>${
      kept ? `<div data-ref="${id}Kept" class="absolute inset-y-0 hidden"></div>` : ''}</div>
    <span data-ref="${id}Num" class="w-11 text-right tabular-nums"></span>
  </div>`;

/** The orders that wait for a target. */
const AIMS: ReadonlySet<string> = new Set(['snap', 'aimed', 'auto', 'throw', 'strike', 'control', 'turn']);

const FUSES = [0, 1, 2, 3, 4, 5, 8, 12];

const HAND_NAMES = { R: 'The right hand', L: 'The left hand' } as const;

/** A box at the bottom of the screen for one thing the operative carries: what it is and where, then a button
 *  for each order it can be given, and the fuse chooser when it is open for it. */
function kitBox(g: KitGroup, locked: boolean): string {
  const what = g.text || '<span class="text-phos-dim">empty</span>';
  const head = g.where === 'R' || g.where === 'L'
    ? `<button class="btn !justify-start text-left normal-case tracking-normal" data-act="hand" data-arg="${g.at}" aria-pressed="${g.lit}" ${locked ? 'disabled' : ''}
        title="${HAND_NAMES[g.where]}${g.lit ? ', the one in use: the keys and a plain click on a hostile go by it' : ': make it the one in use'}"><span class="text-phos-dim">${g.where}</span> ${what}</button>`
    : `<span class="px-1.5 normal-case tracking-normal" title="${g.where === 'Belt' ? 'On the belt' : 'In the pack'}: an order for it takes it up into a free hand first"><span class="text-phos-dim">${g.where}</span> ${what}</span>`;
  const orders = g.orders.map((o) =>
    `<button class="btn ${o.act === 'reload' && o.why ? 'extra' : ''}" data-act="${o.act}" data-arg="${g.at}" aria-pressed="${o.on}" title="${o.title}${o.why ? ` ${o.why}.` : ''}" ${locked || o.why ? 'disabled' : ''}>${o.mark ? '› ' : ''}${o.label} ${o.cost}</button>`).join('');
  const fuses = g.fusing
    ? `<span class="text-phos-dim">Turns:</span>${FUSES.map((n) => `<button class="btn !px-2" data-act="fuse" data-arg="${n}" title="${n === 0 ? 'Goes off at the end of this turn' : `Goes off at the end of the turn ${n} after this one`}" ${locked ? 'disabled' : ''}>${n}</button>`).join('')}`
    : '';
  return `<span class="bevel-in ${g.lit ? '' : 'extra'} flex flex-wrap items-center gap-1 p-[2px]" role="group" aria-label="${g.where}">${head}${orders}${fuses}</span>`;
}

const TEMPLATE = `
<div class="absolute inset-0 flex flex-col gap-2 p-2 font-mono text-[11px] uppercase tracking-widest text-phos">

  <header class="bevel pointer-events-auto flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-1.5 short:py-1">
    <span class="hidden text-amber sm:inline">Area 1207</span>
    <span class="hidden sm:inline short:hidden">Op <b data-ref="codename" class="font-normal text-ice"></b></span>
    <span>Turn <b data-ref="turn" class="font-normal text-ice tabular-nums"></b></span>
    <span class="hidden items-center gap-2 sm:flex">
      <span class="hidden md:inline short:hidden">Surveyed</span>
      <span class="bevel-in relative hidden h-3 w-24 md:block short:hidden"><span data-ref="surveyFill" class="absolute inset-y-0 left-0 bg-phos"></span></span>
      <b data-ref="survey" class="font-normal text-ice tabular-nums"></b>
    </span>
    <span data-ref="contacts" class="flex flex-wrap items-center gap-1 text-alert"></span>
    <span class="ml-auto flex flex-wrap items-center gap-1">
      <button class="btn" data-act="levelDown" title="Show one level less (Page Down)" aria-label="Level down">▼</button>
      <button class="btn w-20 sm:w-24" data-act="levelAuto" data-ref="level" title="Let the view pick the level (Home)"></button>
      <button class="btn" data-act="levelUp" title="Show one level more (Page Up)" aria-label="Level up">▲</button>
      <button class="btn hidden sm:inline-flex short:hidden" data-act="allLevels" data-ref="allLevels" title="Every level at once, roofs and all (0)">All</button>
      <button class="btn hidden sm:inline-flex" data-act="zoomOut" title="Zoom out (−)" aria-label="Zoom out">−</button>
      <button class="btn hidden sm:inline-flex" data-act="zoomIn" title="Zoom in (+)" aria-label="Zoom in">+</button>
      <button class="btn" data-act="map" title="The map of the site, a level at a time (P)">Site</button>
      <button class="btn hidden sm:inline-flex short:hidden" data-act="reach" data-ref="reach" title="Show where the operative can get to this turn (R)">Reach</button>
      <button class="btn hidden sm:inline-flex" data-act="sound" data-ref="sound" title="Sound (M)">Sound</button>
      <button class="btn hidden sm:inline-flex short:hidden" data-act="fullscreen" data-ref="fullscreen" title="Full screen (F)">Full</button>
      <button class="btn" data-act="menu" title="Pause and settings (Esc)">Menu</button>
    </span>
  </header>

  <div class="flex min-h-0 flex-1 items-start justify-between gap-2 max-sm:flex-wrap max-sm:content-start">
    <aside data-ref="roster" class="pointer-events-auto flex w-full flex-wrap gap-1 sm:w-44 sm:flex-col sm:flex-nowrap short:w-auto short:flex-row"></aside>
    <!-- what happened to the squad in the other side's turn: until it is put away, or the next order is given -->
    <section data-ref="report" class="bevel pointer-events-auto hidden w-[min(28rem,100%)] flex-col gap-1.5 px-3 py-2" aria-live="polite">
      <div class="flex items-center gap-2"><h2 class="m-0 text-[10px] font-normal text-amber">While they moved</h2>
        <button class="btn ml-auto !px-2 !py-0.5" data-act="closeReport" title="Put the report away">Close</button></div>
      <ul data-ref="reportLines" class="m-0 flex list-none flex-col gap-1 p-0 normal-case tracking-normal"></ul>
    </section>
    <aside class="flex max-w-60 flex-col items-end gap-2 max-sm:ml-auto sm:w-52 short:hidden">
      <section class="fold bevel pointer-events-auto w-full px-2 py-1.5 max-sm:py-0.5">
        ${foldHead('Orders', 'ordersDone')}
        <ul data-ref="objectives" class="fold-body m-0 flex list-none flex-col gap-1 p-0 normal-case tracking-normal"></ul>
      </section>
      <section class="bevel pointer-events-auto hidden p-1 sm:block">
        <div class="bevel-in relative h-[92px] w-[176px] overflow-hidden">
          <canvas data-ref="minimap" class="pixelated absolute left-1/2 top-1/2 h-[120px] w-[120px] cursor-pointer"
            style="transform: translate(-50%, -50%) scaleY(0.5) rotate(45deg)" aria-label="Map of the site"></canvas>
        </div>
      </section>
    </aside>
  </div>

  <div data-ref="banner" class="pointer-events-none absolute inset-x-0 top-[22%] text-center" aria-live="polite"></div>

  <ul data-ref="log" class="pointer-events-none m-0 flex list-none flex-col gap-0.5 p-0 normal-case tracking-normal [text-shadow:0_1px_0_#000,0_0_4px_#000] short:[&>li:nth-last-child(n+3)]:hidden max-sm:[&>li:nth-last-child(n+2)]:hidden" aria-live="polite"></ul>

  <footer class="bevel pointer-events-auto flex flex-col gap-2 p-2 max-sm:gap-1.5 max-sm:p-1.5 short:gap-1 short:p-1.5">
    <div data-ref="readout" class="bevel-in min-h-6 truncate px-2 py-1 normal-case tracking-normal"></div>
    <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div class="flex items-center gap-2 short:hidden">
        <button class="bevel-in h-[52px] w-[50px] shrink-0 max-sm:hidden cursor-pointer overflow-hidden p-0" data-act="inventory" title="The operative's card (I)"><canvas data-ref="portrait" width="92" height="96" class="block h-[48px] w-[46px]"></canvas></button>
        <div class="flex w-24 flex-col gap-1 sm:w-36">
          <b data-ref="name" class="truncate font-normal text-amber"></b>
          <span data-ref="rank" class="truncate max-sm:hidden text-[10px] text-phos-dim"></span>
          <span data-ref="stance" class="truncate text-[10px]"></span>
        </div>
      </div>
      <div class="flex min-w-40 flex-1 flex-col gap-1">
        ${bar('tu', 'Time', 'bg-phos', true)}
        ${bar('health', 'Health', 'bg-alert')}
      </div>
      <div class="hidden min-w-40 flex-1 flex-col gap-1 lg:flex">
        ${bar('energy', 'Energy', 'bg-amber')}
        ${bar('morale', 'Morale', 'bg-ice')}
      </div>
      <div data-ref="stats" class="hidden flex-col gap-0.5 text-[10px] text-phos-dim 2xl:flex"></div>
    </div>
    <div class="flex flex-wrap items-center gap-1">
      <!-- a box for each thing the operative can act with, with every order it can be given -->
      <span data-ref="kit" class="contents"></span>
      <button class="btn extra" data-act="strike" data-ref="strike" title="A blow at someone right next to you, with what is in the hand in use: a baton knocks out, a gun butt hurts, a fist dazes (H)"></button>
      <button class="btn extra" data-act="inventory" title="The operative's card: how they stand, their wounds and armour, what they carry and what lies at their feet (I)">Card</button>
      <span class="extra mx-1 h-5 w-px bg-edge-hi max-sm:hidden"></span>
      <button class="btn extra" data-act="reserve" data-ref="reserve" title="Keep time units back from walking: none, or enough for a snap shot, an aimed shot or a burst, so the operative stays on watch: while they still have all of it, they fire first at a hostile moving in their sight. It only holds walking back; it does not stop them firing (G)"></button>
      <button class="btn extra" data-act="hold" data-ref="hold" title="Hold fire: they shoot at nobody of their own accord, on either side's turn, until told otherwise. Orders to fire still fire (Shift+G)">Hold fire</button>
      <button class="btn" data-act="kneel" data-ref="kneel" title="Kneeling steadies the aim and is harder to see (K)"></button>
      <button class="btn hidden" data-act="rise" data-ref="rise" title="Straight up a level: flying, or on a lift pad (.)"></button>
      <button class="btn hidden" data-act="sink" data-ref="sink" title="Straight down a level: flying, or on a lift pad (,)"></button>
      <button class="btn extra" data-act="turn" data-ref="turnBtn" title="Then click the tile to face. Right click does the same in one go (T).">Turn</button>
      <button class="btn" data-act="door" data-ref="door" title="The door beside the operative (O)"></button>
      <!-- the turn's own orders, at the bottom right -->
      <span class="ml-auto flex flex-wrap items-center gap-1">
        <button class="btn" data-act="overwatch" data-ref="overwatch" title="On watch until the next turn: stay here, turn to the nearest hostile in view, and keep a snap shot ready for whatever moves (Shift+N)">Overwatch</button>
        <button class="btn extra" data-act="squadMode" data-ref="squadMode">Squad</button>
        <button class="btn extra" data-act="done" data-ref="doneBtn" title="Done with this one for the turn: Tab passes it by until the next (N)">Done</button>
        <button class="btn" data-act="next" title="The next operative not marked done (Tab)">Next</button>
        <button class="btn extra" data-act="resetTurn" data-ref="resetTurn" title="Undo everything done this turn, and start it again: once a turn. Pressed twice, to be sure (Backspace)">Reset turn</button>
        ${moreButton()}
        <button class="btn btn-go" data-act="endTurn" data-ref="endTurn" title="The squad's turn is over: theirs begins (Enter)">End turn</button>
      </span>
    </div>
  </footer>
</div>

<div data-ref="inventory" class="pointer-events-auto absolute inset-0 z-10 hidden place-items-center overflow-auto bg-void/70 p-3 font-mono text-[11px] uppercase tracking-widest text-phos">
  <div class="bevel flex w-full max-w-3xl flex-col gap-2 p-4">
    <div class="flex items-baseline gap-3">
      <h2 data-ref="invTitle" class="m-0 text-sm font-normal text-amber"></h2>
      <span class="ml-auto flex gap-1">
        <button class="btn !px-2" data-act="cardStep" data-arg="-1" title="The operative before (Shift+Tab)">‹</button>
        <button class="btn !px-2" data-act="cardStep" data-arg="1" title="The next operative (Tab)">›</button>
        <button class="btn" data-act="inventory" title="(I)">Close</button>
      </span>
    </div>
    <div data-ref="invCard"></div>
    <div data-ref="invBody" class="grid gap-2 sm:grid-cols-2"></div>
    <p data-ref="invNote" class="m-0 normal-case tracking-normal text-phos-dim"></p>
  </div>
</div>

<div data-ref="siteMap" class="pointer-events-auto absolute inset-0 z-10 hidden place-items-center overflow-auto bg-void/80 p-3 font-mono text-[11px] uppercase tracking-widest text-phos">
  <div class="bevel flex max-h-full w-full max-w-3xl flex-col gap-2 p-3">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h2 class="m-0 text-sm font-normal text-amber">The site · <span data-ref="mapLevel"></span></h2>
      <span class="flex gap-1">
        <button class="btn" data-act="mapLevel" data-arg="-1" title="One level down">▼</button>
        <button class="btn" data-act="mapLevel" data-arg="1" title="One level up">▲</button>
        <button class="btn" data-act="map" title="(P)">Close</button>
      </span>
    </div>
    <div class="bevel-in relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-2">
      <canvas data-ref="mapCanvas" class="pixelated block aspect-square h-[min(64dvh,560px)] max-w-full cursor-crosshair" aria-label="The site from above"></canvas>
    </div>
    <p class="m-0 normal-case tracking-normal text-phos-dim">Coloured dots: the squad. Red: hostiles in view. White crosses: the fallen. Yellow specks: things lying about. Click to look there.</p>
  </div>
</div>

<div data-ref="summary" class="scanlines pointer-events-auto absolute inset-0 z-20 hidden place-items-center overflow-auto bg-void/80 p-3 font-mono text-[11px] uppercase tracking-widest text-phos">
  <div class="bevel flex w-full max-w-lg flex-col gap-3 p-5">
    <div data-ref="summaryBody" class="flex flex-col gap-3"></div>
    <!-- as on every bar: to the right, the way on at the far right -->
    <div class="flex flex-wrap justify-end gap-2">
      <button class="btn" data-act="dismiss">Look at the site</button>
      <button class="btn btn-go" data-act="finish" data-ref="finishBtn"></button>
    </div>
  </div>
</div>

`;

export class Hud {
  readonly minimap: HTMLCanvasElement;
  readonly mapCanvas: HTMLCanvasElement;
  private readonly refs: Record<string, HTMLElement> = {};
  private rosterKey = '';
  private objectivesKey = '';
  private portraitKey = '';
  /** Each unit's picture on its card, drawn once, as an image's address. */
  private readonly figures = new Map<string, string>();
  private contactsKey = '';
  private kitKey = '';
  private readonly atlas: Atlas;

  constructor(root: HTMLElement, atlas: Atlas, onAction: (action: HudAction, arg: string) => void, onSelect: (unitId: number) => void) {
    this.atlas = atlas;
    root.innerHTML = TEMPLATE;
    for (const el of root.querySelectorAll<HTMLElement>('[data-ref]')) this.refs[el.dataset.ref!] = el;
    this.minimap = this.refs.minimap as HTMLCanvasElement;
    this.mapCanvas = this.refs.mapCanvas as HTMLCanvasElement;

    root.addEventListener('click', (event) => {
      const target = event.target as HTMLElement;
      const button = target.closest<HTMLElement>('[data-act]');
      if (button) {
        (button as HTMLButtonElement).blur(); // or the next press of Enter or Space would click it again
        if ((button as HTMLButtonElement).disabled || foldPress(root, button)) return;
        // what comes next is a tap on the ground: out of its way
        if (AIMS.has(button.dataset.act!)) showMore(root, false);
        onAction(button.dataset.act as HudAction, button.dataset.arg ?? '');
        return;
      }
      const card = target.closest<HTMLElement>('[data-unit]');
      if (card) onSelect(Number(card.dataset.unit));
    });

    const doc = document as Document & { webkitFullscreenEnabled?: boolean };
    if (!(doc.fullscreenEnabled ?? doc.webkitFullscreenEnabled)) this.refs.fullscreen!.remove();
  }

  private ref(name: string): HTMLElement {
    return this.refs[name]!;
  }

  private setBar(id: string, value: number, max: number): void {
    this.ref(`${id}Fill`).style.width = `${Math.max(0, Math.min(100, (100 * value) / Math.max(1, max)))}%`;
    this.ref(`${id}Num`).textContent = `${value}/${max}`;
  }

  /** The end of the time bar that Keep holds back from walking: striped in blue while all of it is there (the
   *  operative is on watch), in amber when what is left falls short of it. */
  private setKept(tu: number, max: number, keep: number, mode: string): void {
    const el = this.ref('tuKept');
    const kept = Math.min(tu, keep);
    el.classList.toggle('hidden', kept <= 0);
    const share = (n: number): string => `${Math.max(0, Math.min(100, (100 * n) / Math.max(1, max)))}%`;
    this.ref('tuFill').style.width = share(tu - kept);
    const short = tu < keep;
    const colour = short ? 'var(--color-amber)' : 'var(--color-ice)';
    Object.assign(el.style, {
      left: share(tu - kept),
      width: share(kept),
      background: `repeating-linear-gradient(135deg, ${colour} 0 2px, transparent 2px 4px)`,
      boxShadow: `inset 1px 0 0 ${colour}`,
    });
    this.ref('tuBar').title = keep <= 0 ? ''
      : short ? `Kept for ${mode}: ${keep}, and only ${tu} left. Not on watch: they react only if quicker than whoever moves`
      : `Kept for ${mode}: ${keep} of the ${tu} left, which walking will not spend. On watch: they fire first at a hostile moving in sight`;
  }

  private priced(name: string, html: string, p: Priced | null, locked: boolean, pressed = false): void {
    const button = this.ref(name) as HTMLButtonElement;
    button.classList.toggle('hidden', p === null);
    button.disabled = locked || !p?.ok;
    button.setAttribute('aria-pressed', String(pressed));
    button.innerHTML = html;
  }

  update(view: HudView): void {
    const { mission, selected } = view;
    this.ref('codename').textContent = mission.codename;
    this.ref('turn').textContent = String(mission.turn);
    this.ref('survey').textContent = `${view.surveyed}%`;
    this.ref('surveyFill').style.width = `${view.surveyed}%`;
    this.ref('level').textContent = view.autoLevel ? `Lvl ${view.level + 1} auto` : `Level ${view.level + 1}`;
    this.ref('level').setAttribute('aria-pressed', String(view.autoLevel));
    this.ref('allLevels').setAttribute('aria-pressed', String(view.allLevels));
    this.ref('sound').setAttribute('aria-pressed', String(view.sound));
    this.ref('reach').setAttribute('aria-pressed', String(view.reach));
    this.ref('turnBtn').setAttribute('aria-pressed', String(view.turnMode));

    const contactsKey = view.hostileTurn ? 'turn' : view.contacts.map((c) => c.id).join();
    if (contactsKey !== this.contactsKey) {
      this.contactsKey = contactsKey;
      this.ref('contacts').innerHTML = view.hostileTurn
        ? 'Hostile activity'
        : view.contacts.map((c, n) => `<button class="btn !px-1.5 !py-0.5 !text-alert" data-act="contact" data-arg="${c.id}" title="Look at it">◆${n + 1} <span class="hidden md:inline">${c.name}</span></button>`).join('');
    }

    // The squad list is rebuilt only when something shown in it has changed.
    const squad = mission.units.filter((u) => u.faction === 'squad');
    const rosterKey = squad.map((u) => `${u.id}:${u.tu}:${u.health}:${totalWounds(u)}:${u.stun >= u.health}:${u.morale < 50}:${u.kneeling}:${u.done}:${u.id === mission.selectedId}:${u.rank}:${u.holdFire ?? false}:${reviveTurnsLeft(mission, u)}`).join('|');
    if (rosterKey !== this.rosterKey) {
      this.rosterKey = rosterKey;
      this.ref('roster').innerHTML = squad
        .map((u, n) => {
          const on = u.id === mission.selectedId;
          const down = u.health <= 0 || u.stun >= u.health;
          const tu = Math.round((100 * u.tu) / u.stats.timeUnits);
          const health = Math.round((100 * u.health) / u.stats.health);
          // one who died a medkit can still bring back: a green cross, and the turns left to do it
          const revive = reviveTurnsLeft(mission, u);
          const mark = u.health <= 0 ? (revive > 0 ? ` <span class="text-phos">✚${revive}</span>` : ' ✕') : u.stun >= u.health ? ' z' : u.morale < 50 ? ' !' : u.kneeling ? ' ▾' : u.done ? ' ✓' : '';
          // the wounded stand out: what is left of their health, and what bleeds, in red; a red edge below half
          const bleeding = u.health > 0 ? totalWounds(u) : 0;
          const hurt = u.health > 0 && u.health < u.stats.health;
          const low = u.health > 0 && u.health * 2 < u.stats.health;
          const title = `${u.rank} ${u.name}: health ${Math.max(0, u.health)} of ${u.stats.health}${bleeding ? `, bleeding ${bleeding} a turn` : ''}${u.stun > 0 && !down ? `, dazed ${u.stun}` : ''}; ${u.tu} of ${u.stats.timeUnits} time units${u.holdFire ? '; holding fire' : ''}${revive > 0 ? `; a medkit can still bring them back: ${revive === 1 ? 'this turn only' : `${revive} turns left, this one included`}` : ''}`;
          return `
          <button data-unit="${u.id}" class="btn !justify-start !gap-2 !px-1.5 !py-1 text-left max-sm:min-w-0 max-sm:grow max-sm:basis-[42px] short:w-14 ${on ? '!text-amber' : u.done ? 'opacity-70' : ''}" style="${low ? 'box-shadow:inset 0 0 0 1px #ff4b3a' : ''}" aria-pressed="${on}" title="${title}" ${down ? 'disabled' : ''}>
            <span class="h-7 w-1.5 shrink-0" style="background:${!down ? ACCENTS[accentOf(u) % ACCENTS.length] : '#2a3a31'};box-shadow:${!down ? accentEdge(ACCENTS[accentOf(u) % ACCENTS.length]!) || 'none' : 'none'}"></span>
            <span class="flex min-w-0 flex-1 flex-col gap-0.5">
              <span class="truncate">${n + 1} ${badge(u.rank)}<span class="short:hidden ${squad.length > 5 ? 'max-sm:hidden' : ''}"> ${u.name.split(' ').pop()}</span>${mark}${bleeding ? ` <span class="text-alert">+${bleeding}</span>` : ''}${hurt ? `<span class="short:hidden max-sm:hidden ${low ? 'text-alert' : 'text-phos-dim'}"> ${u.health}/${u.stats.health}</span>` : ''}</span>
              <span class="bevel-in relative block h-1.5"><span class="absolute inset-y-0 left-0 bg-phos" style="width:${tu}%"></span></span>
              <span class="bevel-in relative block h-1.5"><span class="absolute inset-y-0 left-0 bg-alert" style="width:${health}%"></span></span>
            </span>
          </button>`;
        })
        .join('');
    }

    const objectivesKey = mission.objectives.map((o) => `${o.done}:${o.at !== undefined}`).join();
    if (objectivesKey !== this.objectivesKey) {
      this.objectivesKey = objectivesKey;
      this.ref('ordersDone').textContent = `${mission.objectives.filter((o) => o.done).length}/${mission.objectives.length}`;
      // an order met to find something has a button that brings the view back to it: the power source's, not the
      // wreck's (the site map marks that on every level)
      this.ref('objectives').innerHTML = mission.objectives
        .map((o) => `<li class="flex items-center gap-1.5 ${o.done ? 'text-phos-dim' : 'text-phos'}"><span class="${o.done ? 'text-ice' : 'text-amber'}">${o.done ? '■' : '□'}</span><span class="${o.done ? 'line-through' : ''}">${o.text}</span>${
          o.done && o.at && o.id !== 'locate' ? `<button class="btn ml-auto !px-1.5 !py-0" data-act="objective" data-arg="${o.id}" title="Bring the view to it">Show</button>` : ''}</li>`)
        .join('');
    }

    const locked = view.busy || !selected;
    for (const name of ['kneel', 'turnBtn', 'door', 'reserve', 'hold', 'overwatch', 'doneBtn']) (this.ref(name) as HTMLButtonElement).disabled = locked;
    if (selected?.kind === 'platform') (this.ref('kneel') as HTMLButtonElement).disabled = true;
    // and greyed out, what the time units left do not pay for: kneeling or standing up, a turn, a shot to keep time for
    if (selected && selected.tu < (selected.kneeling ? COST.stand : COST.kneel)) (this.ref('kneel') as HTMLButtonElement).disabled = true;
    if (selected && selected.tu < COST.turn) (this.ref('turnBtn') as HTMLButtonElement).disabled = true;
    if (!view.keepable) (this.ref('reserve') as HTMLButtonElement).disabled = true;
    // the boxes are built again only when something in them has changed, so a button is never swapped under a click
    const kitKey = JSON.stringify([locked, view.kit]);
    if (kitKey !== this.kitKey) {
      this.kitKey = kitKey;
      this.ref('kit').innerHTML = view.kit.map((g) => kitBox(g, locked)).join('');
    }
    this.priced('strike', `Hit ${view.strike.cost}`, view.strike, locked, view.striking);

    const reserve = selected?.reserve ?? 'none';
    this.ref('reserve').innerHTML = reserve === 'none' ? 'Keep: none' : `Keep: ${KEEP_NAMES[reserve]} ${view.keep}`;
    this.ref('reserve').setAttribute('aria-pressed', String(reserve !== 'none'));
    if (!view.canWatch) (this.ref('overwatch') as HTMLButtonElement).disabled = true;
    this.ref('hold').setAttribute('aria-pressed', String(selected?.holdFire ?? false));
    this.ref('doneBtn').setAttribute('aria-pressed', String(selected?.done ?? false));
    const endTurn = this.ref('endTurn') as HTMLButtonElement;
    endTurn.disabled = view.busy && !view.over;
    endTurn.textContent = view.over ? 'Report' : 'End turn';
    endTurn.title = view.over ? 'The mission is over: its report, and the way home (Esc)' : "The squad's turn is over: theirs begins (Enter)";
    const squadMode = this.ref('squadMode') as HTMLButtonElement;
    squadMode.title = view.quick
      ? 'On: a click moves the whole squad while no hostile is in view, the selected operative first; Shift+click moves one. Off: the other way round'
      : 'Walks for the whole squad: the selected operative leads, the others follow, while no hostile is in view. Shift+click does the same for one walk';
    this.ref('overwatch').classList.toggle('hidden', !view.quick);
    squadMode.setAttribute('aria-pressed', String(view.squadMode));
    squadMode.classList.toggle('opacity-50', view.squadMode && !view.squadOk);
    const reset = this.ref('resetTurn') as HTMLButtonElement;
    reset.disabled = !view.canReset;
    reset.textContent = view.resetArmed && view.canReset ? 'Reset: sure?' : 'Reset turn';
    reset.classList.toggle('!text-alert', view.resetArmed && view.canReset);
    // greyed out too when the time units left do not pay for turning to the door and working it
    (this.ref('door') as HTMLButtonElement).disabled = locked || view.door === null || (selected?.tu ?? 0) < (view.doorCost ?? 0);
    this.ref('door').classList.toggle('extra', view.door === null);
    this.ref('door').innerHTML = `${view.door === 'open' ? 'Shut door' : 'Open door'}${view.doorCost !== null ? ` ${view.doorCost}` : ''}`;
    this.ref('kneel').innerHTML = selected?.kneeling ? `Stand ${COST.stand}` : `Kneel ${COST.kneel}`;
    for (const [name, cost] of [['rise', view.rise], ['sink', view.sink]] as const) {
      const el = this.ref(name) as HTMLButtonElement;
      el.classList.toggle('hidden', cost === null);
      el.disabled = locked || cost === null || (selected?.tu ?? 0) < cost;
      el.innerHTML = `${name === 'rise' ? 'Up' : 'Down'} ${cost ?? ''}`;
    }

    if (!selected) {
      this.ref('name').textContent = 'No one selected';
      this.ref('rank').textContent = '';
      this.ref('stance').textContent = '';
      this.ref('stats').innerHTML = '';
      for (const id of ['tu', 'energy', 'health', 'morale']) this.setBar(id, 0, 1);
      this.setKept(0, 1, 0, '');
      return;
    }
    this.ref('name').textContent = selected.name;
    this.ref('rank').innerHTML = `${badge(selected.rank)} ${selected.rank}`;
    const wounds = Object.values(selected.wounds).reduce((sum, n) => sum + (n ?? 0), 0);
    this.ref('stance').innerHTML = `${selected.kneeling ? 'Kneeling' : 'Standing'} · facing ${DIR_NAMES[selected.facing]}${wounds ? ` · <span class="text-alert">bleeding ${wounds}</span>` : ''}${selected.stun > 0 ? ` · <span class="text-amber">dazed ${selected.stun}</span>` : ''}${selected.holdFire ? ' · <span class="text-ice">holding fire</span>' : ''}`;
    this.setBar('tu', selected.tu, selected.stats.timeUnits);
    this.setKept(selected.tu, selected.stats.timeUnits, view.keep, reserve === 'none' ? '' : { snap: 'a snap shot', aimed: 'an aimed shot', auto: 'a burst' }[reserve]);
    this.setBar('energy', selected.energy, selected.stats.stamina);
    this.setBar('health', selected.health, selected.stats.health);
    this.setBar('morale', selected.morale, 100);
    this.ref('stats').innerHTML = [
      ['Reactions', selected.stats.reactions],
      ['Accuracy', selected.stats.accuracy],
      ['Strength', selected.stats.strength],
      ['Bravery', selected.stats.bravery],
    ].map(([label, value]) => `<span>${label} <b class="font-normal text-phos">${value}</b></span>`).join('');

    const portraitKey = `${selected.id}:${selected.kneeling}`;
    if (portraitKey !== this.portraitKey) {
      this.portraitKey = portraitKey;
      const canvas = this.ref('portrait') as HTMLCanvasElement;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#0c1512';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      // drawn at twice the size it is shown at: an operative's portrait as the art draws it, the head and the top of the
      // shoulders; or the head and shoulders of the unit's own sprite, six times life size
      const art = selected.kind === 'operative' && !selected.charmed ? this.atlas.portrait(accentOf(selected), 'head', figureOf(selected)) : null;
      ctx.imageSmoothingEnabled = art !== null;
      if (art) ctx.drawImage(art, -2, 0, 96, 96);
      else {
        const sprite = (selected.kind === 'platform'
          ? this.atlas.platform(selected.hands[0]?.kind === 'platformLauncher' ? 'rockets' : 'cannon', 3, 0)
          : selected.charmed ? this.atlas.hostile(selected.kind, 3, 0)
          : this.atlas.unit(accentOf(selected), 3, selected.kneeling, 0, figureOf(selected))).lit;
        ctx.drawImage(sprite, 8, selected.kneeling ? 21 : 15, 16, 16, -2, 0, 96, 96);
      }
    }
  }

  /** The line above the orders: what is under the pointer and what going there would cost. */
  readout(text: string, tone: Tone = 'info'): void {
    const el = this.ref('readout');
    el.textContent = text;
    el.className = `bevel-in min-h-6 truncate px-2 py-1 normal-case tracking-normal ${TONES[tone]}`;
  }

  /** Adds a line to the message log. It fades by itself. */
  /** Told of every line written in the log: the agents' interface listens, to say what an order came to. */
  onLog: ((text: string, tone: Tone) => void) | null = null;

  log(text: string, tone: Tone = 'info'): void {
    this.onLog?.(text, tone);
    const list = this.ref('log');
    const line = document.createElement('li');
    line.className = `log-line ${TONES[tone]}`;
    line.textContent = `› ${text}`;
    line.addEventListener('animationend', () => line.remove());
    list.append(line);
    while (list.children.length > 5) list.firstElementChild!.remove();
  }

  clearLog(): void {
    this.ref('log').innerHTML = '';
    this.ref('banner').innerHTML = '';
  }

  /** A big line across the map for the moments that matter. */
  banner(text: string, tone: Tone = 'warn'): void {
    const holder = this.ref('banner');
    holder.innerHTML = '';
    const line = document.createElement('div');
    line.className = `banner inline-block bg-void/70 px-6 py-2 text-lg sm:text-2xl ${TONES[tone]} [text-shadow:0_0_12px_currentColor]`;
    line.textContent = text;
    line.addEventListener('animationend', () => line.remove());
    holder.append(line);
  }

  private show(name: 'summary' | 'inventory' | 'siteMap', on: boolean): void {
    const el = this.ref(name);
    el.classList.toggle('hidden', !on);
    el.classList.toggle('grid', on);
  }

  /** The operative's card: a picture of them on the left; on the right, how they stand now against their best, what
   *  they are good at, their wounds, armour and load. Laid out as the Squad tab lays out an operative. */
  private cardHtml(card: OperativeCard): string {
    const { unit } = card;
    const s = unit.stats;
    const row = (label: string, value: number, top: number, fill = 'bg-phos', shown = `${value}/${top}`): string => `
      <div class="flex items-center gap-2"><span class="w-24 text-phos-dim">${label}</span><span class="w-14 text-right tabular-nums">${shown}</span><span class="flex-1">${meter(value / top, fill)}</span></div>`;
    const plain = (label: string, value: number | string): string =>
      `<div class="flex items-center gap-2"><span class="w-24 text-phos-dim">${label}</span><span class="tabular-nums">${value}</span></div>`;
    const a = unit.armor;
    const bleeding = card.wounds.reduce((sum, w) => sum + w.count, 0);
    const over = Math.max(0, card.weight - s.strength);
    return `<div class="flex gap-3">
      <div class="bevel-in flex w-28 shrink-0 items-center justify-center bg-void px-1 py-2">${this.figure(unit)}</div>
      <div class="flex min-w-0 flex-1 flex-col gap-2">
        <div><p class="m-0 text-ice">${unit.kind === 'operative' ? `${badge(unit.rank)} ${unit.rank} ` : ''}${unit.name}</p>
          ${card.notes.length ? `<p class="m-0 normal-case tracking-normal text-phos-dim">${card.notes.join(' · ')}</p>` : ''}</div>
        <div class="grid gap-x-4 gap-y-0.5 sm:grid-cols-2">
          <div class="flex flex-col gap-0.5">
            ${row('Time units', unit.tu, s.timeUnits)}
            ${row('Energy', unit.energy, s.stamina, 'bg-amber')}
            ${row('Health', Math.max(0, unit.health), s.health, unit.health * 2 < s.health ? 'bg-alert' : 'bg-phos')}
            ${unit.stun > 0 ? row('Dazed', unit.stun, Math.max(1, unit.health), 'bg-ice') : ''}
            ${unit.kind === 'platform' ? '' : row('Morale', unit.morale, 100, unit.morale < 50 ? 'bg-alert' : 'bg-ice')}
          </div>
          <div class="flex flex-col gap-0.5">
            ${plain('Reactions', s.reactions)}${plain('Accuracy', s.accuracy)}
            ${unit.kind === 'platform' ? '' : `${plain('Throwing', s.throwing)}${plain('Strength', s.strength)}${plain('Bravery', s.bravery)}`}
            ${s.psiSkill ? plain('Psi skill', s.psiSkill) : ''}
            ${plain('Kills', unit.kills)}
          </div>
        </div>
        <div class="grid gap-x-4 gap-y-1 sm:grid-cols-2 normal-case tracking-normal">
          <div>
            <h3 class="m-0 mb-0.5 text-[10px] font-normal uppercase tracking-widest text-phos-dim">Wounds</h3>
            ${card.wounds.length ? `${card.wounds.map((w) => `<p class="m-0 text-alert">${w.part} ×${w.count}: ${w.spoils}</p>`).join('')}
              <p class="m-0 text-phos-dim">Bleeding ${bleeding} a turn, until treated with a medkit.</p>` : `<p class="m-0 text-phos-dim">${unit.kind === 'platform' ? 'A machine: it takes no wounds.' : 'None.'}</p>`}
          </div>
          <div>
            <h3 class="m-0 mb-0.5 text-[10px] font-normal uppercase tracking-widest text-phos-dim">Armour${unit.vest ? ` · ${VEST_NAMES[unit.vest]}` : ''}</h3>
            <p class="m-0">Front ${a.front} · side ${a.side} · back ${a.rear} · below ${a.under}</p>
            ${unit.kind === 'platform' ? '' : `<p class="m-0 ${over ? 'text-amber' : 'text-phos-dim'}">Carrying ${card.weight} for a strength of ${s.strength}${over ? `: ${over} time units lost each turn` : ''}.</p>`}
          </div>
        </div>
      </div>
    </div>`;
  }

  /** A picture of a unit for its card: an operative's portrait, whole, as the art draws them; else their sprite. */
  private figure(unit: Unit): string {
    const key = unit.kind === 'operative' && !unit.charmed ? `op:${figureOf(unit)}:${accentOf(unit)}` : `${unit.kind}:${unit.hands[0]?.kind ?? ''}`;
    let src = this.figures.get(key);
    if (src === undefined) {
      const art = unit.kind === 'operative' && !unit.charmed ? this.atlas.portrait(accentOf(unit), 'body', figureOf(unit)) : null;
      const sprite = (unit.kind === 'platform'
        ? this.atlas.platform(unit.hands[0]?.kind === 'platformLauncher' ? 'rockets' : 'cannon', 3, 0)
        : unit.kind === 'operative' ? this.atlas.unit(accentOf(unit), 3, false, 0, figureOf(unit))
        : this.atlas.hostile(unit.kind, 3, 0)).lit;
      const canvas = document.createElement('canvas');
      if (art) {
        canvas.width = art.width;
        canvas.height = art.height;
        canvas.getContext('2d')!.drawImage(art, 0, 0);
      } else {
        canvas.width = sprite.width * 4;
        canvas.height = sprite.height * 4;
        const ctx = canvas.getContext('2d')!;
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(sprite, 0, 0, canvas.width, canvas.height);
      }
      src = canvas.toDataURL();
      this.figures.set(key, src);
    }
    return `<img src="${src}" alt="${unit.name}" class="block h-auto max-h-48 max-w-full ${unit.kind === 'operative' && !unit.charmed ? '' : 'pixelated'}">`;
  }

  /** The report on the other side's turn, or none. */
  showReport(lines: readonly { text: string; tone: Tone }[] | null): void {
    const el = this.ref('report');
    el.classList.toggle('hidden', lines === null);
    el.classList.toggle('flex', lines !== null);
    if (lines) this.ref('reportLines').innerHTML = lines.map((l) => `<li class="${TONES[l.tone]}">${l.text}</li>`).join('');
  }

  /** The inventory panel, or none. */
  showInventory(view: InventoryView | null): void {
    this.show('inventory', view !== null);
    if (!view) return;
    this.ref('invTitle').textContent = `${view.name} · ${view.tu} TU`;
    this.ref('invCard').innerHTML = this.cardHtml(view.card);
    this.ref('invBody').innerHTML = view.places.map((p) => `
      <section class="bevel-in flex flex-col gap-1 p-2">
        <h3 class="m-0 flex items-baseline justify-between gap-2 text-[10px] font-normal text-phos-dim"><span>${p.title}</span><span>${p.room}</span></h3>
        ${p.items.map((i) => `<button class="btn !justify-start text-left normal-case tracking-normal" data-act="inv" data-arg="pick:${i.place}" aria-pressed="${i.picked}">${i.text}</button>`).join('')
          || '<span class="normal-case tracking-normal text-phos-dim">Nothing.</span>'}
        ${p.put === null ? '' : typeof p.put === 'string'
          ? `<span class="normal-case tracking-normal text-phos-dim">${p.put}</span>`
          : `<button class="btn btn-go" data-act="inv" data-arg="put:${p.slot}" ${p.put.ok ? '' : 'disabled'}>Put it here · ${p.put.cost} TU</button>`}
      </section>`).join('');
    this.ref('invNote').textContent = view.note;
  }

  /** The map screen, or none: its level is written in the title. */
  showMap(level: number | null): void {
    this.show('siteMap', level !== null);
    if (level !== null) this.ref('mapLevel').textContent = `level ${level + 1}`;
  }

  /** The screen that closes a mission: how it went, its scorecard, and who is still standing. */
  showSummary(summary: Summary | null, finishLabel = ''): void {
    this.show('summary', summary !== null);
    if (!summary) return;
    this.ref('finishBtn').textContent = finishLabel;
    const won = summary.outcome === 'won';
    const title = outcomeTitle(summary.kind, summary.outcome);
    const LINES: Record<MissionKind, [string, string, string]> = {
      wreck: ['The wreck is quiet. Recovery teams are on their way.', 'Nobody is answering. The site, and the transport, are written off.',
        'Whoever was on the landing zone is aboard. Everyone and everything else stays behind.'],
      terror: ['The streets are quiet. The people who are left are coming out of their houses.', 'Nobody is answering. The town is theirs, and so is the transport.',
        'Whoever was on the landing zone is aboard. The town is left to them.'],
      outpost: ['The outpost is silent. Its control room is in the unit\'s hands.', 'Nobody is answering from underground. The transport waits, then goes.',
        'Whoever reached the lift is on the way up. Everyone else stays below.'],
      infiltration: ['The shop is closed for good, and what was behind it is in the unit\'s hands.', 'Nobody is answering from the shop. The transport waits, then goes.',
        'Whoever was on the landing zone is aboard. The shop opens again in the morning.'],
      defence: ['The base is the unit\'s again. The hangars will need some work.', 'The base is theirs.', 'The lift has gone up for the last time. The base is theirs.'],
    };
    const line = LINES[summary.kind][won ? 0 : summary.outcome === 'lost' ? 1 : 2];
    const accuracy = summary.shots > 0 ? `${Math.round((100 * summary.hits) / summary.shots)}%` : 'none fired';
    const row = (label: string, value: string | number, tone = ''): string =>
      `<div class="flex justify-between gap-4"><dt class="text-phos-dim">${label}</dt><dd class="m-0 tabular-nums ${tone}">${value}</dd></div>`;
    const states = { fit: ['back', 'text-ice'], hurt: ['back, hurt', 'text-amber'], lost: ['lost', 'text-alert'], 'left behind': ['left behind', 'text-alert'] } as const;
    this.ref('summaryBody').innerHTML = `
      <h2 class="m-0 text-xl font-normal ${won ? 'text-ice' : summary.outcome === 'lost' ? 'text-alert' : 'text-amber'} [text-shadow:0_0_12px_currentColor]">${title}</h2>
      <p class="m-0 normal-case tracking-normal text-phos-dim">${line}</p>
      <dl class="bevel-in m-0 flex flex-col gap-1 p-3">
        ${row('Turns', summary.turns)}
        ${row('Hostiles neutralised', `${summary.hostilesDown} of ${summary.hostiles}`)}
        ${row('Rounds on target', `${summary.hits} of ${summary.shots} · ${accuracy}`)}
        ${row('Site surveyed', `${summary.surveyed}%`)}
        ${summary.objectives.map((o) => row(o.text, o.done ? 'done' : 'not done')).join('')}
      </dl>
      <dl class="bevel-in m-0 flex flex-col gap-1 p-3">
        ${summary.lines.map((l) => row(`${l.label}${l.count > 1 ? ` × ${l.count}` : ''}`, `${l.points > 0 ? '+' : ''}${l.points}`, l.points < 0 ? 'text-alert' : 'text-ice')).join('') || row('Nothing to show for it', 0)}
        <div class="mt-1 flex justify-between gap-4 border-t border-edge-hi pt-2 text-amber"><dt>Score · ${summary.rating}</dt><dd class="m-0 tabular-nums">${summary.score}</dd></div>
      </dl>
      <ul class="m-0 flex list-none flex-col gap-1 p-0">
        ${summary.squad.map((u) => `
          <li class="flex items-baseline justify-between gap-3 ${u.state === 'fit' || u.state === 'hurt' ? '' : 'text-phos-dim'}">
            <span class="truncate">${badge(u.rank)} ${u.name}</span>
            <span class="shrink-0 tabular-nums ${states[u.state][1]}">${states[u.state][0]}${u.state === 'hurt' ? ` ${u.health}/${u.maxHealth}` : ''} · ${u.kills} kill${u.kills === 1 ? '' : 's'}</span>
          </li>`).join('')}
      </ul>`;
  }
}
