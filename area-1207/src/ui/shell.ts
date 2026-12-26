/* What sits above both halves of the game: the title screen, the choices for a new campaign, the list
 * of saves, and the pause menu with its settings. */

import { SLOTS, type Settings, type SlotInfo } from '../state/save.ts';
import { LEVELS } from '../engine/levels.ts';
import { NAME_LENGTH } from '../engine/roster.ts';
import { DEV_MISSION_NAMES, type DevMission, PHASES } from '../engine/dev.ts';
import { INTRUDERS } from '../engine/fleet.ts';
import type { MissionKind } from '../state/types.ts';

export type ShellAction =
  | 'campaign' | 'continue' | 'skirmish' | 'resume' | 'save' | 'load' | 'withdraw' | 'quit' | 'setting'
  | 'level' | 'guide' | 'start' | 'back' | 'saveSlot' | 'loadSlot' | 'dev' | 'devSet' | 'devMission' | 'devPhase';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** A date in the game, as the map's clock shows it. */
const gameDate = (ms: number): string => {
  const d = new Date(ms);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()} · ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
};
/** When something was saved, in the player's own time. */
const savedWhen = (ms: number): string => new Date(ms).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' });
const escape = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/* The title, in a 5 x 7 pixel face drawn by hand: only the characters it needs. */
const GLYPHS: Record<string, number[]> = {
  A: [14, 17, 17, 31, 17, 17, 17],
  R: [30, 17, 17, 30, 20, 18, 17],
  E: [31, 16, 16, 30, 16, 16, 31],
  '1': [4, 12, 4, 4, 4, 4, 14],
  '2': [14, 17, 1, 2, 4, 8, 31],
  '0': [14, 17, 19, 21, 25, 17, 14],
  '7': [31, 1, 2, 4, 8, 8, 8],
};

function drawLogo(canvas: HTMLCanvasElement, text: string): void {
  const block = 6;
  canvas.width = text.length * 6 * block;
  canvas.height = 7 * block;
  const ctx = canvas.getContext('2d')!;
  [...text].forEach((char, n) => {
    const rows = GLYPHS[char];
    if (!rows) return;
    rows.forEach((bits, row) => {
      for (let col = 0; col < 5; col++) {
        if (!(bits & (16 >> col))) continue;
        const x = (n * 6 + col) * block;
        const y = row * block;
        ctx.fillStyle = '#ffb23f';
        ctx.fillRect(x, y, block, block);
        ctx.fillStyle = '#ffe2a0';
        ctx.fillRect(x, y, block, 1);
        ctx.fillRect(x, y, 1, block);
        ctx.fillStyle = '#9a5a10';
        ctx.fillRect(x, y + block - 1, block, 1);
        ctx.fillRect(x + block - 1, y, 1, block);
      }
    });
  });
}

const ON_THE_MAP: readonly (readonly [string, string])[] = [
  ['Drag · wheel', 'turn the globe, zoom'],
  ['Click a contact or a wreck', 'select it, then send a craft from the panel'],
  ['B', 'down into the base: build, take people on, research, the workshop, the squad'],
  ['Space', 'stop and start the clock'],
  ['1–6', 'how fast the clock runs: 5 seconds to a day, each second'],
  ['Esc', 'pause'],
];

/** What quick mode adds. */
const QUICK: readonly (readonly [string, string])[] = [
  ['Click a tile', 'the whole squad walks there while no hostile is in view; Shift+click, one operative'],
  ['Shift+N', 'overwatch: stay here, a snap shot kept ready, done for the turn'],
];

const ON_THE_GROUND: readonly (readonly [string, string])[] = [
  ['Click an operative', 'select'],
  ['Click a tile', 'walk there (tap twice on a touch screen)'],
  ['Click a hostile', 'fire at it, with the gun in the hand in use'],
  ['The boxes at the bottom', 'every order for each hand, and for the sidearm, grenades and medkit on the belt'],
  ['Z · X · V', 'snap shot, aimed shot, burst: then click any target'],
  ['U', 'reload, from the other hand, the belt, the pack or the ground'],
  ['J', 'prime what is in hand (a fuse in turns), or arm a mine'],
  ['B', 'throw what is in hand: then click the tile'],
  ['H', 'strike someone right next to you: a baton knocks out'],
  ['Y', 'use what is in hand: treat with a medkit, sweep with the sensor'],
  ['I', 'the pack: move things between hands, belt, pack and the ground'],
  ['P · 0', 'the map of the site; every level at once'],
  ['N', 'done with this operative for the turn'],
  ['G', 'time units kept back for firing when you walk'],
  ['Right click', 'turn to face, or stop aiming'],
  ['Drag · arrows · WASD', 'move the view'],
  ['Wheel · + −', 'zoom'],
  ['PgUp · PgDn · Home', 'level up, down, automatic'],
  ['Tab · 1–4', 'next operative, pick one'],
  ['K · T · O', 'kneel, turn, work a door'],
  ['. · ,', 'straight up, down a level: flying, or on a lift pad'],
  ['Y with a psi lens', 'once to break a hostile\'s nerve, twice to take it over: then click it'],
  ['Q · E', 'turn left, right'],
  ['C · R · M · F', 'centre, reach overlay, sound, full screen'],
  ['Enter', 'end turn'],
  ['Esc', 'cancel, pause'],
];

const list = (rows: readonly (readonly [string, string])[]): string =>
  `<dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-left text-[11px] normal-case tracking-normal">${rows
    .map(([keys, what]) => `<dt class="text-amber whitespace-nowrap">${keys}</dt><dd class="m-0 text-phos-dim">${what}</dd>`)
    .join('')}</dl>`;

const IN_THE_BASE: readonly (readonly [string, string])[] = [
  ['1–7', 'the base, the squad, the hangar, research, the workshop, the docs, transfers'],
  ['Click a room', 'what it does; pick something to build, then a place for it'],
  ['Esc', 'back to the map'],
];

const controlsHtml = (quick: boolean): string => `
  <h3 class="m-0 mb-1 text-[10px] font-normal text-phos-dim">On the map</h3>${list(ON_THE_MAP)}
  <h3 class="m-0 mb-1 mt-3 text-[10px] font-normal text-phos-dim">In the base</h3>${list(IN_THE_BASE)}
  <h3 class="m-0 mb-1 mt-3 text-[10px] font-normal text-phos-dim">On the ground</h3>${list(quick ? [...QUICK, ...ON_THE_GROUND.filter(([keys]) => keys !== 'Click a tile')] : ON_THE_GROUND)}`;

const template = (quick: boolean): string => `
<div data-ref="title" class="scanlines pointer-events-auto absolute inset-0 z-30 hidden place-items-center overflow-auto bg-void/70 p-3 font-mono text-[11px] uppercase tracking-widest text-phos">
  <div class="bevel flex w-full max-w-xl flex-col items-center gap-4 p-6 text-center">
    <canvas data-ref="logo" class="pixelated h-auto w-full max-w-md" aria-label="Area 1207"></canvas>
    <p class="m-0 text-amber">${quick ? 'Quick mode' : 'Field containment unit'}</p>
    <p class="m-0 max-w-md text-xs normal-case leading-relaxed tracking-normal text-phos">
      Things are coming down out of the sky, and something walks away from each of them. Watch the radar, bring them
      down, send a squad to what is left, and find out where they come from before the money runs out.
      ${quick ? 'In this mode the base sees to its own chores, and the last kill ends a mission.' : ''}
    </p>
    <div class="flex w-full max-w-xs flex-col gap-2">
      <button class="btn btn-go !py-3" data-act="continue" data-ref="continueBtn">Continue</button>
      <button class="btn !py-3" data-act="campaign" data-ref="campaignBtn">New campaign</button>
      <button class="btn !py-3" data-act="skirmish" title="One mission on the ground, with a squad made up for the occasion">Skirmish</button>
    </div>
    <div class="flex flex-wrap justify-center gap-2">
      <button class="btn" data-act="load" data-ref="titleLoadBtn">Load</button>
      <a class="btn" href="manual.html" target="_blank" rel="noopener" title="The player's manual, in a new tab">Manual</a>
      <a class="btn" data-ref="otherMode" title="${quick ? 'The game at its own pace, with everything done by hand. Its saves are kept apart' : 'The base sees to its own chores, and missions are shorter. Its saves are kept apart'}">${quick ? 'Classic mode' : 'Quick mode'}</a>
      <a class="btn" data-ref="home" href="#">All games</a>
    </div>
  </div>
</div>

<div data-ref="setup" class="pointer-events-auto absolute inset-0 z-30 hidden place-items-center overflow-auto bg-void/75 p-3 font-mono text-[11px] uppercase tracking-widest text-phos">
  <div class="bevel flex w-full max-w-lg flex-col gap-3 p-5">
    <h2 class="m-0 text-center text-sm font-normal text-amber">A new campaign</h2>
    <p class="m-0 text-phos-dim">How hard</p>
    <div data-ref="levels" class="flex flex-wrap gap-1"></div>
    <p data-ref="levelText" class="bevel-in m-0 min-h-12 p-2 normal-case leading-relaxed tracking-normal"></p>
    <button class="btn !justify-start gap-2 !whitespace-normal !leading-snug text-left normal-case tracking-normal" data-act="guide" data-ref="guideBtn" aria-pressed="false">
      <span data-ref="guideMark" class="w-4 text-amber"></span>
      <span>Show me how, a step at a time</span>
    </button>
    <div class="grid grid-cols-2 gap-2">
      <button class="btn" data-act="back">Back</button>
      <button class="btn btn-go" data-act="start" title="Next, the globe: click on land to put the base there">Place the base</button>
    </div>
  </div>
</div>

<div data-ref="slots" class="pointer-events-auto absolute inset-0 z-30 hidden place-items-center overflow-auto bg-void/75 p-3 font-mono text-[11px] uppercase tracking-widest text-phos">
  <div class="bevel flex w-full max-w-2xl flex-col gap-3 p-5">
    <h2 data-ref="slotsTitle" class="m-0 text-center text-sm font-normal text-amber"></h2>
    <label data-ref="nameRow" class="flex items-center gap-2">
      <span class="text-phos-dim">Name</span>
      <input data-ref="slotName" maxlength="${NAME_LENGTH * 2}" class="bevel-in min-w-0 flex-1 bg-transparent px-2 py-1 font-mono text-[11px] normal-case tracking-normal text-ice outline-none" />
    </label>
    <div data-ref="slotList" class="flex flex-col gap-1"></div>
    <button class="btn" data-act="back">Back</button>
  </div>
</div>

<div data-ref="dev" class="pointer-events-auto absolute inset-0 z-30 hidden place-items-center overflow-auto bg-void/80 p-3 font-mono text-[11px] uppercase tracking-widest text-phos">
  <div class="bevel flex w-full max-w-3xl flex-col gap-3 p-5">
    <h2 class="m-0 text-center text-sm font-normal text-amber">Developer menu</h2>
    <p class="m-0 normal-case tracking-normal text-phos-dim">Not part of the game: for troubleshooting, and for working on a stage of it. Opened with the &#96; key on the title screen or the pause menu.</p>
    <div class="bevel-in flex flex-col gap-2 p-3">
      <p class="m-0 text-phos-dim">A mission on its own, with a skirmish's squad</p>
      <div data-ref="devSettings" class="flex flex-col gap-1"></div>
      <div data-ref="devMissions" class="grid grid-cols-2 gap-1 sm:grid-cols-4"></div>
    </div>
    <div class="bevel-in flex flex-col gap-2 p-3">
      <p class="m-0 text-phos-dim">A campaign taken up at a stage of its development</p>
      <div data-ref="devPhases" class="flex flex-col gap-1"></div>
    </div>
    <button class="btn" data-act="back">Back</button>
  </div>
</div>

<div data-ref="menu" class="pointer-events-auto absolute inset-0 z-30 hidden place-items-center overflow-auto bg-void/75 p-3 font-mono text-[11px] uppercase tracking-widest text-phos">
  <div class="bevel flex w-full max-w-md flex-col gap-3 p-5">
    <h2 class="m-0 text-center text-sm font-normal text-amber">Paused</h2>
    <div class="grid grid-cols-2 gap-2">
      <button class="btn btn-go col-span-2 !py-3" data-act="resume">Resume</button>
      <button class="btn" data-act="save" data-ref="saveBtn">Save</button>
      <button class="btn" data-act="load" data-ref="loadBtn">Load</button>
      <button class="btn col-span-2" data-act="withdraw" data-ref="withdrawBtn" title="The squad takes off. Only those on the landing zone go home.">Withdraw the squad</button>
      <p data-ref="withdrawNote" class="col-span-2 m-0 hidden normal-case tracking-normal text-alert"></p>
      <a class="btn" href="manual.html" target="_blank" rel="noopener" title="The player's manual, in a new tab">Manual</a>
      <button class="btn" data-act="quit" title="Save, and leave for the title screen">Title screen</button>
    </div>
    <details class="w-full">
      <summary class="cursor-pointer text-phos-dim">Settings</summary>
      <div data-ref="settings" class="bevel-in mt-2 flex flex-col gap-2 p-3"></div>
    </details>
    <details class="w-full">
      <summary class="cursor-pointer text-phos-dim">Controls</summary>
      <div class="bevel-in mt-2 max-h-[40vh] overflow-auto p-3">${controlsHtml(quick)}</div>
    </details>
  </div>
</div>`;

/** A setting as its buttons name it: on and off for what is either. */
const shown = (value: number | string | boolean): number | string => (typeof value === 'boolean' ? (value ? 'on' : 'off') : value);

/** The settings that can be changed in the menu: their name, the field, and the values on offer. */
const SETTINGS: readonly { label: string; key: 'sound' | 'music' | 'scrollSpeed' | 'shotSpeed' | 'squadSpeed' | 'hostileSpeed' | 'edgeScroll' | 'centreOnPick'; values: readonly (number | string)[] }[] = [
  { label: 'Sound', key: 'sound', values: ['on', 'off'] },
  { label: 'Music', key: 'music', values: ['on', 'off'] },
  { label: 'Scrolling', key: 'scrollSpeed', values: [1, 2, 3, 4, 5] },
  { label: 'Shots', key: 'shotSpeed', values: [1, 2, 3, 4, 5, 6] },
  { label: 'Squad walking', key: 'squadSpeed', values: [1, 2, 3, 4, 5, 6] },
  { label: 'Hostiles walking', key: 'hostileSpeed', values: [1, 2, 3, 4, 5, 6] },
  { label: 'Screen edge', key: 'edgeScroll', values: ['off', 'auto', 'held'] },
  { label: 'Go to who is picked', key: 'centreOnPick', values: ['always', 'off-screen'] },
];

/** Is a point on one of the screens' Menu buttons, the one on show, under the panels? */
function onMenuButton(root: HTMLElement, x: number, y: number): boolean {
  return [...document.querySelectorAll<HTMLElement>('[data-act="menu"]')].some((button) => {
    if (root.contains(button)) return false;
    const box = button.getBoundingClientRect();
    return box.width > 0 && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
  });
}

export class Shell {
  /** Which panel is on screen, if any. While one is, the game underneath stands still. */
  open: 'title' | 'menu' | 'setup' | 'slots' | 'dev' | null = null;
  /** Where Back goes from the setup or the list of saves. */
  private from: 'title' | 'menu' = 'title';
  /** What the setup has chosen so far. */
  level = 1;
  guide = false;
  private readonly refs: Record<string, HTMLElement> = {};
  /** The first press of Withdraw, when it would leave someone behind: the second one confirms it. */
  private withdrawArmed = false;
  private withdrawNote = '';

  constructor(root: HTMLElement, quick: boolean, onAction: (action: ShellAction, arg: string) => void) {
    root.innerHTML = template(quick);
    for (const el of root.querySelectorAll<HTMLElement>('[data-ref]')) this.refs[el.dataset.ref!] = el;
    drawLogo(this.refs.logo as HTMLCanvasElement, 'AREA 1207');
    root.addEventListener('click', (event) => {
      const button = (event.target as HTMLElement).closest<HTMLElement>('[data-act]');
      if (!button) {
        // the Menu button under the dimmed screen, clicked again: the game goes on
        if (this.open === 'menu' && event.target === this.refs.menu && onMenuButton(root, event.clientX, event.clientY)) onAction('resume', '');
        return;
      }
      (button as HTMLButtonElement).blur();
      const action = button.dataset.act as ShellAction;
      if (action === 'withdraw' && this.withdrawNote && !this.withdrawArmed) {
        // someone would be left behind: say so, and wait for a second press
        this.withdrawArmed = true;
        this.refs.withdrawBtn!.textContent = 'Really withdraw';
        this.refs.withdrawNote!.textContent = this.withdrawNote;
        this.refs.withdrawNote!.classList.remove('hidden');
        return;
      }
      onAction(action, button.dataset.arg ?? '');
    });
    // the same page in the other mode: loaded afresh, so that nothing of this one stays behind
    (this.refs.otherMode as HTMLAnchorElement).href = quick ? location.pathname : '?mode=quick';
    // The way back to the list of games, when the build was told where that is (see .env.production).
    const home: string | undefined = import.meta.env.VITE_HOME_URL;
    if (home) (this.refs.home as HTMLAnchorElement).href = home;
    else this.refs.home!.remove();
  }

  private show(name: 'title' | 'menu' | 'setup' | 'slots' | 'dev', on: boolean): void {
    const el = this.refs[name]!;
    el.classList.toggle('hidden', !on);
    el.classList.toggle('grid', on);
  }

  /** Shows one panel and hides the others. */
  private only(name: 'title' | 'menu' | 'setup' | 'slots' | 'dev'): void {
    this.open = name;
    for (const other of ['title', 'menu', 'setup', 'slots', 'dev'] as const) this.show(other, other === name);
  }

  showTitle(hasSave: boolean): void {
    this.only('title');
    this.from = 'title';
    for (const name of ['continueBtn', 'titleLoadBtn']) this.refs[name]!.classList.toggle('hidden', !hasSave);
    this.refs.campaignBtn!.classList.toggle('btn-go', !hasSave);
  }

  /** The choices for a new campaign: how hard, and whether to have the guide. */
  showSetup(): void {
    this.only('setup');
    this.from = 'title';
    this.refs.levels!.innerHTML = LEVELS.map((level, n) =>
      `<button class="btn grow" data-act="level" data-arg="${n}" aria-pressed="${n === this.level}">${level.name}</button>`).join('');
    this.refs.levelText!.textContent = LEVELS[this.level]!.text;
    this.refs.guideBtn!.setAttribute('aria-pressed', String(this.guide));
    this.refs.guideMark!.textContent = this.guide ? '■' : '□';
  }

  /** What the developer menu has chosen for a mission on its own. */
  dev: DevMission = { kind: 'wreck', craft: 'dart', landed: false, night: false, months: 0 };

  /** The hidden developer menu: any kind of mission, and a campaign at any stage. */
  showDev(from: 'title' | 'menu'): void {
    this.only('dev');
    this.from = from;
    const d = this.dev;
    const row = (label: string, key: string, options: readonly (readonly [string, boolean])[]): string => `<div class="flex flex-wrap items-center gap-1">
      <span class="w-24 text-phos-dim">${label}</span>${options.map(([name, on]) => `<button class="btn !px-2" data-act="devSet" data-arg="${key}:${name}" aria-pressed="${on}">${name}</button>`).join('')}</div>`;
    this.refs.devSettings!.innerHTML = [
      row('Craft', 'craft', (Object.keys(INTRUDERS) as DevMission['craft'][]).map((k) => [k, d.craft === k])),
      row('Craft is', 'landed', [['crashed', !d.landed], ['landed', d.landed]]),
      row('Hour', 'night', [['day', !d.night], ['night', d.night]]),
      row('Months in', 'months', [0, 1, 3, 6, 9, 14].map((n) => [String(n), d.months === n] as const)),
    ].join('');
    this.refs.devMissions!.innerHTML = (Object.keys(DEV_MISSION_NAMES) as MissionKind[]).map((k) =>
      `<button class="btn btn-go !whitespace-normal !leading-snug" data-act="devMission" data-arg="${k}">${DEV_MISSION_NAMES[k]}</button>`).join('');
    this.refs.devPhases!.innerHTML = PHASES.map((p) => `<button class="btn !justify-start gap-3 !whitespace-normal !leading-snug text-left" data-act="devPhase" data-arg="${p.id}">
      <span class="w-32 shrink-0">${p.name}</span><span class="normal-case tracking-normal text-phos-dim">${p.text}</span></button>`).join('');
  }

  /** The list of saves: to save in one of the player's slots, or to load any of them. */
  showSlots(mode: 'save' | 'load', saves: readonly (SlotInfo | null)[], suggested: string, from: 'title' | 'menu'): void {
    this.only('slots');
    this.from = from;
    this.refs.slotsTitle!.textContent = mode === 'save' ? 'Save in a slot' : 'Load a game';
    this.refs.nameRow!.classList.toggle('hidden', mode !== 'save');
    const input = this.refs.slotName as HTMLInputElement;
    input.value = suggested;
    const rows: string[] = [];
    for (let slot = mode === 'save' ? 1 : 0; slot <= SLOTS; slot++) {
      const info = saves[slot] ?? null;
      if (mode === 'load' && !info) continue;
      const what = info
        ? `<span class="flex-1 truncate normal-case tracking-normal text-ice">${escape(info.name)}</span>
           <span class="w-44 text-right normal-case tracking-normal text-phos">${info.date === null ? 'A skirmish' : gameDate(info.date)}${info.where === 'ground' ? ' · on the ground' : ''}</span>
           <span class="w-32 text-right normal-case tracking-normal text-phos-dim">${savedWhen(info.savedAt)}</span>`
        : '<span class="flex-1 normal-case tracking-normal text-phos-dim">Empty</span>';
      rows.push(`<button class="btn !justify-start gap-3 text-left" data-act="${mode === 'save' ? 'saveSlot' : 'loadSlot'}" data-arg="${slot}">
        <span class="w-6 shrink-0 text-amber">${slot === 0 ? 'A' : slot}</span>${what}</button>`);
    }
    this.refs.slotList!.innerHTML = rows.join('') || '<p class="m-0 normal-case tracking-normal text-phos-dim">Nothing has been saved yet.</p>';
    if (mode === 'save') input.focus();
  }

  /** The name typed for a save. */
  typedName(): string {
    return (this.refs.slotName as HTMLInputElement).value;
  }

  /** Back from the setup or the list of saves to where they were opened from. */
  get backTo(): 'title' | 'menu' {
    return this.from;
  }

  showMenu(options: { hasSave: boolean; canSave: boolean; canWithdraw: boolean; leftBehind?: string; settings: Settings; abandon?: boolean }): void {
    this.only('menu');
    this.from = 'menu';
    (this.refs.loadBtn as HTMLButtonElement).disabled = !options.hasSave;
    (this.refs.saveBtn as HTMLButtonElement).disabled = !options.canSave;
    this.refs.withdrawBtn!.classList.toggle('hidden', !options.canWithdraw);
    this.refs.withdrawBtn!.textContent = options.abandon ? 'Abandon the base' : 'Withdraw the squad';
    this.refs.withdrawBtn!.title = options.abandon ? 'Those in the lift get out. The base, and the campaign, are lost.' : 'The squad takes off. Only those on the landing zone go home.';
    this.refs.withdrawNote!.classList.add('hidden');
    this.withdrawArmed = false;
    this.withdrawNote = options.leftBehind ?? '';
    this.showSettings(options.settings);
  }

  /** The settings, as rows of buttons: the one in force is lit. */
  showSettings(settings: Settings): void {
    this.refs.settings!.innerHTML = SETTINGS.map(({ label, key, values }) => `
      <div class="flex flex-wrap items-center gap-1">
        <span class="w-36 text-phos-dim">${label}</span>
        ${values.map((v) => `<button class="btn !px-2" data-act="setting" data-arg="${key}:${v}" aria-pressed="${shown(settings[key]) === v}">${v}</button>`).join('')}
      </div>`).join('') + '<p class="m-0 normal-case tracking-normal text-phos-dim">Speeds run from slow (1) to fast. Screen edge: the view moves when the pointer is at the edge of the screen, always, or only with a button held. Go to who is picked: an operative picked from the roster, with Tab or by number brings the view to them every time, or only when they are off the screen.</p>';
  }

  close(): void {
    this.open = null;
    for (const name of ['title', 'menu', 'setup', 'slots', 'dev'] as const) this.show(name, false);
  }
}
