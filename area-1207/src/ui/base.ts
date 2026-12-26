/* The base, between flights: what is built and what could be, who goes out and with what, what the
 * laboratories are working on and what the workshop is making. The clock stands still while it is
 * open. The rules are in src/engine (base, roster, tech); this turns clicks into calls to them. */

import type { AirWeaponId, AmmoId, Campaign, Craft, CraftKind, Facility, FacilityKind, IntruderKind, ItemKind, KitSlot, PlatformKind, Soldier, Steward, World } from '../state/types.ts';
import {
  DELIVERY, FACILITIES, GRID, HOLDS, RADAR_KM, STAFF, armBay, build, canDismantle, canPlace, cannotSpare, capacityOf, claimed, craftComing, dismantle, facilityAt,
  free, hangarsOf, headcount, held, hire, monthlyCosts, orderCraft, release, shelved, type Transfer, transfer, transferTerms,
} from '../engine/base.ts';
import { distanceKm } from '../engine/geo.ts';
import { monthOf, squadFor } from '../engine/world.ts';
import { AIR_WEAPONS, COMES_FROM, CRAFT, INTRUDERS, packOf } from '../engine/fleet.ts';
import {
  COLOURS, type KitPlace, PLATFORM_ITEM, PLATFORM_SEATS, VESTS, applyPreset, cannotIssue, cannotTrainPsi, deletePreset, roomIn, discharge, renameSoldier, savePreset, setColour, setHold, setKitSlot,
  VEST_ITEM, setPlatforms, setPsiTraining, setSquad, setVest, shortages, squadNeeds, stock as stockOf,
} from '../engine/roster.ts';
import { renameBase } from '../engine/campaign.ts';
import { regionAt } from '../engine/earth.ts';
import { ALL_KINDS, BELT_SIZE, GEAR, PACK_SIZE, VEST_NAMES } from '../engine/items.ts';
import { badge } from './hud.ts';
import {
  GOODS, ITEMS, HEAD_OF_RESEARCH, PROJECTS, type ProjectDef, SALE, STORE_NAMES, atWork, buy, canMake, canResearch, dropJob, dropProject, freeEngineers,
  freeScientists, itemById, progressWord, projectById, sell, setEngineers, setQuantity, setScientists, startJob, startProject,
} from '../engine/tech.ts';
import { craftLine } from './worldHud.ts';
import type { Sfx } from '../audio/sfx.ts';
import { BaseView, CELL, PAD, PULSE_RATE, SIZE, SWEEP_RATE } from '../render/baseView.ts';
import { ACCENTS, ACCENT_NAMES, type Atlas, accentEdge, figureOf } from '../render/sprites.ts';
import { isAboard, loadOf, transportOf, transportsAt } from '../engine/transports.ts';
import { FLOAT, isAuto, pursue, setAuto } from '../engine/stewards.ts';
import { ArchivePictures, HOSTILES, type Picture } from './archive.ts';
import { specOf } from './specs.ts';

/** The manual's pictures, by where the manual points to them from docs/, at the addresses the build gave them. */
const MANUAL_PICTURES = import.meta.glob<string>('../../docs/images/*.png', { eager: true, query: '?url', import: 'default' });
import { TONES, clockText, meter, money, span } from './worldHud.ts';
import { craftAt, here, soldiersAt } from '../engine/here.ts';
import { type StaffKind, benches, crew, moveStaff, postsOf } from '../engine/staff.ts';
import { BAND_HEAD, NODE_H, NODE_W, layout, opens } from './techTree.ts';

export interface BaseHost {
  campaign(): Campaign | null;
  save(announce: boolean): void;
  /** Back to the map. */
  close(): void;
  /** The pause menu: saving, loading, the settings, quitting. */
  openMenu(): void;
}

const TABS = ['Rooms', 'Squad', 'Hangar', 'Research', 'Workshop', 'Archive', 'Transfers'] as const;
type Tab = (typeof TABS)[number];

/** Names short enough to write on a room. */
const SHORT: Record<FacilityKind, string> = {
  lift: 'Lift', hangar: 'Hangar', quarters: 'Quarters', stores: 'Stores', lab: 'Lab', workshop: 'Workshop', radar: 'Radar',
  longRadar: 'Long radar', deepRadar: 'Deep radar', defence: 'Defence', containment: 'Containment', psiLab: 'Psi lab',
};

/** What a project or an item uses up, in words. */
const NEEDS: Record<string, (n: number) => string> = {
  alloys: (n) => `${n} of their alloy`,
  cores: (n) => (n === 1 ? 'a power source' : `${n} power sources`),
  skitter: () => 'a dead skitter',
  warder: () => 'a dead warder',
  liveSkitter: () => 'a live skitter, in containment',
  liveWarder: () => 'a live warder, in containment',
  drifter: () => 'a dead drifter',
  liveDrifter: () => 'a live drifter, in containment',
  needler: () => 'a needler brought back',
  lance: () => 'a lance brought back',
};
/** The same, shorter, for a box in the Research tab's tree; what is not here is short enough as it is. */
const SHORT_NEEDS: Record<string, (n: number) => string> = {
  alloys: (n) => `${n} alloy`,
  liveSkitter: () => 'a live skitter',
  liveWarder: () => 'a live warder',
  liveDrifter: () => 'a live drifter',
  needler: () => 'a needler',
  lance: () => 'a lance',
};
const needs = (uses: Readonly<Record<string, number>>): string =>
  Object.entries(uses).map(([item, n]) => NEEDS[item]?.(n) ?? `${n} ${item}`).join(', ');

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const head = (text: string, extra = ''): string => `<h2 class="m-0 mb-1.5 flex items-baseline justify-between gap-2 text-[10px] font-normal uppercase tracking-widest text-phos-dim"><span>${text}</span>${extra}</h2>`;
const dim = (text: string): string => `<p class="m-0 text-phos-dim">${text}</p>`;
/** The contacts the radars have picked up within so many kilometres of a base. */
const contactsInReach = (world: World, base: ReturnType<typeof here>, reach: number): number =>
  world.intruders.filter((i) => i.detected && distanceKm(i, base) <= reach).length;
/** What a kit weighs, loaded clips included: more than the operative's strength, and it slows them down. */
function kitWeight(s: Soldier): number {
  const slots = [...s.kit.hands, ...s.kit.belt, ...s.kit.pack].filter((x): x is KitSlot => x !== null);
  return slots.reduce((sum, slot) => sum + GEAR[slot.kind].weight + (slot.clip ? 1 : 0), 0);
}

/** What is in a transport's hold (the largest's, if none is named), place by place: the platforms loaded
 *  ("platform:cannon"), then the gear, in the order of its list. */
function holdEntries(world: World, craft?: Craft): string[] {
  const load = loadOf(world, craft);
  return [
    ...load.platforms.map((p) => `platform:${p}`),
    ...ALL_KINDS.flatMap((k) => Array.from({ length: load.hold[k] ?? 0 }, () => k)),
  ];
}

/** The name of what is in a place in the hold. */
const holdName = (entry: string): string =>
  entry === 'platform:cannon' ? 'Cannon platform' : entry === 'platform:rockets' ? 'Rocket platform' : GEAR[entry as ItemKind].name;

/** A button that does something in the base: `act` and, for most, what to do it to. */
const button = (label: string, act: string, arg: string | number = '', options: { off?: string | null; on?: boolean; tone?: string; cls?: string } = {}): string =>
  `<button class="btn ${options.tone ?? ''} ${options.cls ?? ''}" data-act="${act}" data-arg="${arg}"${options.on === undefined ? '' : ` aria-pressed="${options.on}"`}${
    options.off ? ` disabled title="${options.off}"` : ''}>${label}</button>`;

/** What each steward does, on its button. */
const STEWARDS: Record<Steward, [string, string]> = {
  shelves: ['Restock', 'Orders what is short by itself'],
  labs: ['Labs', 'Keeps every scientist on a project, and starts the shortest when none is in hand. Moving scientists by hand turns this off'],
  rota: ['Rota', 'Stands down the wounded while someone fit can take their seat, and gives it back when they have mended'],
};

/** The button that has a chore seen to, or leaves it to the player. */
const autoButton = (world: World, steward: Steward): string => {
  if (!world.quick) return '';
  const on = isAuto(here(world), steward);
  return `<button class="btn" data-act="auto" data-arg="${steward}" aria-pressed="${on}" title="${STEWARDS[steward][1]}">${STEWARDS[steward][0]}: ${on ? 'auto' : 'by hand'}</button>`;
};

/** Their craft, in a sentence each, for the archive. */
const CRAFT_WORDS: Record<IntruderKind, string> = {
  dart: 'Small and quick: it comes to look, and runs when it is hurt.',
  barge: 'Big and slow: it lands, takes what it came for, and outguns a single fighter.',
  needle: 'Thin and very fast, and hard to hit: it searches, for the unit\'s bases among other things.',
  spire: 'Huge. Its battery outreaches every missile the unit has: it has to be worn down from close in, met on the ground, or fought with the beam cannon, which reaches further.',
};

/** A bay weapon in a sentence, for the archive and the workshop. */
const airWeaponText = (w: AirWeaponId): string => (w === 'cannon' ? 'Rounds by the hundred, short-reached: for finishing what the missiles began.' : w === 'beamCannon'
  ? 'The beam, on the scale of an aircraft: further than a spire\'s battery, and charged at the base instead of rearmed.'
  : `A missile: ${AIR_WEAPONS[w].range} km of reach, one shot at a time.`);

/** A box to type a new name in, with its OK and Cancel. */
const renameForm = (current: string, what: string): string => `<div class="flex items-center gap-1">
  <input data-ref="renameInput" maxlength="48" value="${current}" aria-label="New name"
    class="bevel-in min-w-0 flex-1 bg-transparent px-2 py-1 font-mono text-[11px] normal-case tracking-normal text-ice outline-none" />
  ${button('OK', 'renameDone', what, { tone: 'btn-go', cls: '!px-2' })}${button('Cancel', 'renameCancel', what, { cls: '!px-2' })}</div>`;

const TEMPLATE = `
<div data-ref="screen" class="scanlines pointer-events-auto absolute inset-0 z-20 hidden flex-col gap-2 bg-void p-2 font-mono text-[11px] uppercase tracking-widest text-phos">
  <header class="bevel flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-1.5 max-sm:gap-y-1.5 max-sm:px-2">
    <span class="hidden text-amber sm:inline">Area 1207 <span>· <span data-ref="baseName"></span></span></span>
    <span class="flex items-center gap-1">
      <button class="btn" data-act="menu" title="Pause: save, load, settings">Menu</button>
      <button class="btn" data-act="tab" data-arg="${TABS.indexOf('Archive')}" data-ref="docsBtn" title="Docs: the archive and the player's manual (${TABS.indexOf('Archive') + 1})">Docs</button>
    </span>
    <span data-ref="bases" class="flex flex-wrap gap-1"></span>
    <span data-ref="clock" class="hidden text-ice tabular-nums lg:inline"></span>
    <span>Funds <b data-ref="funds" class="font-normal text-ice tabular-nums"></b></span>
    <span class="hidden md:inline" title="What the regions pay each month, less pay, upkeep and the aircraft">A month <b data-ref="balance" class="font-normal tabular-nums"></b></span>
    <span class="contents items-center gap-1 sm:ml-auto sm:flex sm:flex-wrap">
      <span data-ref="tabs" class="flex flex-wrap gap-1 max-sm:order-last max-sm:grid max-sm:w-full max-sm:grid-cols-3">
        ${TABS.map((name, n) => (name === 'Archive' ? '' : `<button class="btn" data-act="tab" data-arg="${n}" title="${name} (${n + 1})">${name}</button>`)).join('')}
      </span>
      <span class="mx-1 hidden h-5 w-px bg-edge-hi sm:block"></span>
      <button class="btn btn-go w-16 max-sm:ml-auto" data-act="close" title="Back to the map (Esc, or B)">Map</button>
    </span>
  </header>

  <main class="min-h-0 flex-1 overflow-auto">
    <section data-pane="Rooms" class="hidden min-h-0 flex-col gap-2 md:h-full md:flex-row">
      <div class="bevel flex min-h-0 flex-1 items-center justify-center p-2">
        <div class="@container relative aspect-square w-full max-w-[min(100%,calc(100dvh-9.5rem))]">
          <canvas data-ref="plan" class="pixelated block h-full w-full cursor-pointer touch-manipulation" aria-label="The plan of the base: six cells by six"></canvas>
          <div data-ref="labels" class="pointer-events-none absolute inset-0 overflow-hidden normal-case tracking-normal"></div>
        </div>
      </div>
      <aside class="flex w-full shrink-0 flex-col gap-2 md:w-80 md:overflow-auto">
        <section class="bevel px-2 py-1.5">${head('Build')}<div data-ref="buildList" class="grid grid-cols-2 gap-1"></div></section>
        <section data-ref="facility" class="bevel flex flex-col gap-1.5 px-2 py-1.5 normal-case tracking-normal"></section>
        <section data-ref="capacity" class="bevel flex flex-col gap-1 px-2 py-1.5 normal-case tracking-normal"></section>
      </aside>
    </section>

    <section data-pane="Squad" class="hidden min-h-0 flex-col gap-2 md:h-full md:flex-row">
      <!-- the roster scrolls; the transports, each with its seats and hold, stay in view below it -->
      <div class="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
        <div class="bevel flex min-h-0 flex-1 flex-col gap-1 px-2 py-1.5 md:overflow-auto">
          <div data-ref="rosterHead"></div>
          <div data-ref="roster" class="flex flex-col gap-1"></div>
          <div data-ref="rosterFoot" class="mt-1 flex flex-wrap items-center gap-2 normal-case tracking-normal"></div>
        </div>
        <section data-ref="transports" class="bevel flex shrink-0 flex-col gap-1.5 px-2 py-1.5 normal-case tracking-normal md:max-h-[48%] md:overflow-auto"></section>
      </div>
      <aside data-ref="soldier" class="bevel flex w-full shrink-0 flex-col gap-2 px-3 py-2 normal-case tracking-normal md:w-96 md:overflow-auto"></aside>
    </section>

    <section data-pane="Hangar" class="hidden min-h-0 flex-col gap-2 md:h-full md:overflow-auto">
      <div data-ref="hangars" class="flex shrink-0 flex-wrap gap-2"></div>
      <aside data-ref="armoury" class="bevel flex w-full shrink-0 flex-col gap-2 px-3 py-2 normal-case tracking-normal"></aside>
      <section data-ref="hangarLease" class="bevel flex shrink-0 flex-col gap-1.5 px-3 py-2 normal-case tracking-normal"></section>
    </section>

    <section data-pane="Research" class="hidden min-h-0 flex-col gap-2 md:h-full md:flex-row">
      <!-- on a small screen: what can be started or bought first, then what is picked, and the benches last -->
      <div class="flex min-h-0 min-w-0 flex-1 flex-col gap-2 max-md:contents md:overflow-auto">
        <section data-ref="labBenches" class="bevel max-md:order-last flex flex-col gap-1.5 px-3 py-2 normal-case tracking-normal"></section>
        <section data-ref="labTree" class="bevel flex flex-col gap-1.5 px-3 py-2 normal-case tracking-normal"></section>
        <div class="grid gap-2 max-md:order-1 lg:grid-cols-2">
          <section data-ref="labQueue" class="bevel flex flex-col gap-1.5 px-3 py-2 normal-case tracking-normal"></section>
          <section data-ref="labStaff" class="bevel flex flex-col gap-1.5 px-3 py-2 normal-case tracking-normal"></section>
        </div>
      </div>
      <aside data-ref="labProject" class="bevel flex w-full shrink-0 flex-col gap-2 px-3 py-2 normal-case tracking-normal md:w-96 md:overflow-auto"></aside>
    </section>

    <section data-pane="Workshop" class="hidden min-h-0 flex-col gap-2 md:h-full md:flex-row">
      <!-- on a small screen: what can be started or bought first, then what is picked, and the benches last -->
      <div class="flex min-h-0 min-w-0 flex-1 flex-col gap-2 max-md:contents md:overflow-auto">
        <section data-ref="shopBenches" class="bevel max-md:order-last flex flex-col gap-1.5 px-3 py-2 normal-case tracking-normal"></section>
        <section data-ref="shopStock" class="bevel flex flex-col gap-1 px-3 py-2 normal-case tracking-normal"></section>
      </div>
      <aside class="flex w-full shrink-0 flex-col gap-2 md:w-96 md:overflow-auto">
        <section data-ref="shopItem" class="bevel flex flex-col gap-1.5 px-3 py-2 normal-case tracking-normal"></section>
        <section data-ref="shopAuto" class="bevel flex flex-col gap-1.5 px-3 py-2 normal-case tracking-normal"></section>
        <section data-ref="shopQueue" class="bevel flex flex-col gap-1.5 px-3 py-2 normal-case tracking-normal"></section>
        <section data-ref="shopStaff" class="bevel flex flex-col gap-1.5 px-3 py-2 normal-case tracking-normal"></section>
      </aside>
    </section>

    <section data-pane="Archive" class="hidden min-h-0 flex-col gap-2 md:h-full md:flex-row">
      <div class="flex min-h-0 flex-col gap-2 md:w-1/2 md:flex-row">
        <div data-ref="archiveList" class="bevel flex min-h-0 w-full shrink-0 flex-col gap-1 px-2 py-1.5 max-md:max-h-64 max-md:overflow-auto md:w-48 md:overflow-auto lg:w-56"></div>
        <article data-ref="archiveEntry" class="bevel flex min-h-0 min-w-0 flex-1 flex-col gap-2 px-4 py-3 normal-case tracking-normal md:overflow-auto"></article>
      </div>
      <section class="bevel flex min-h-0 flex-col max-md:h-[80dvh] md:w-1/2">
        <div class="flex flex-col gap-1 border-b border-edge-hi/40 px-3 py-1.5">
          <span class="text-[10px] uppercase tracking-widest text-phos-dim">Player's manual</span>
          <div data-ref="manualTabs" role="tablist" aria-label="The chapters of the manual" class="flex flex-wrap gap-1"></div>
        </div>
        <div data-ref="manual" class="manual-pane min-h-0 flex-1 overflow-auto px-4 py-3 normal-case tracking-normal select-text"></div>
      </section>
    </section>

    <section data-pane="Transfers" class="hidden min-h-0 flex-col gap-2 md:h-full md:flex-row">
      <div data-ref="sendList" class="bevel flex min-h-0 flex-1 flex-col gap-1.5 px-3 py-2 normal-case tracking-normal md:overflow-auto"></div>
      <aside data-ref="sendTo" class="bevel flex w-full shrink-0 flex-col gap-1.5 px-3 py-2 normal-case tracking-normal md:w-96 md:overflow-auto"></aside>
    </section>
  </main>

  <div data-ref="guideSlot" class="hidden"></div>
  <footer class="bevel flex flex-col gap-1 p-1.5">
    <div data-ref="say" class="bevel-in min-h-6 truncate px-2 py-1 normal-case tracking-normal"></div>
    <div class="flex items-stretch gap-1.5">
      <ul data-ref="log" aria-label="The unit's log" class="bevel-in m-0 flex min-w-0 flex-1 list-none flex-col gap-0.5 px-2 py-1 normal-case tracking-normal"></ul>
      <button class="btn self-start uppercase tracking-widest" data-ref="logToggle" data-act="logExpand" aria-expanded="false" title="Show everything the log still holds"></button>
    </div>
  </footer>
</div>`;

export class BaseScreen {
  open = false;
  private tab: Tab = 'Rooms';
  /** The log at the foot of the screen shows all it holds, not only the last lines. */
  private logOpen = false;
  private said: { text: string; tone: 'info' | 'good' | 'bad' } = { text: '', tone: 'info' };
  private placing: FacilityKind | null = null;
  private picked: number | null = null;
  private soldierId: number | null = null;
  /** The place in the selected operative's kit that is being chosen for, as "hand:0", "belt:2", "pack:5". */
  private slot: string | null = null;
  /** The transport picked on the Squad tab: the ◆ on a row puts someone in it, and the hold being loaded is its. */
  private transportId: number | null = null;
  /** The place in that transport's hold that is being chosen for. */
  private holdSlot: number | null = null;
  /** The part of the workshop's list on show. */
  private shopTab = 'gear';
  /** The line picked in the workshop's list, whose panel is on the right. */
  private shopItem: string | null = null;
  /** The project picked in the Research tab's tree. */
  private project: string | null = null;
  /** The project the pointer is over in the tree, whose chain is lit and the rest dimmed. */
  private treeFocus: string | null = null;
  /** The aircraft picked on the Hangar tab, and the weapon bay being chosen for. */
  private craftId: number | null = null;
  private bay: number | null = null;
  /** The entry open in the archive, and the section of it on show. */
  private entry = 'craft:kestrel';
  private docGroup = 'Aircraft';
  /** The base the transfers tab sends to. */
  private sendTo: number | null = null;
  /** What is being named: "base", an operative's id, or "role" for the kit of the selected operative kept as a role. */
  private renaming: string | null = null;
  /** A button that has to be pressed twice, and has been pressed once: "dismantle 12", "discharge 3". */
  private armed = '';
  private hover: { x: number; y: number } | null = null;
  private time = 0;
  private readonly refs: Record<string, HTMLElement> = {};
  private readonly panes: HTMLElement[];
  private keys: Record<string, string> = {};
  private readonly view: BaseView;
  private readonly pictures: ArchivePictures;
  private readonly sfx: Sfx;
  private readonly host: BaseHost;

  constructor(root: HTMLElement, sfx: Sfx, atlas: Atlas, host: BaseHost) {
    this.sfx = sfx;
    this.host = host;
    root.innerHTML = TEMPLATE;
    // Enter in the box a new name is typed in is the same as its OK
    root.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && (event.target as HTMLElement).dataset.ref === 'renameInput' && this.renaming !== null) {
        this.command('renameDone', this.renaming);
      }
    });
    for (const el of root.querySelectorAll<HTMLElement>('[data-ref]')) this.refs[el.dataset.ref!] = el;
    this.panes = [...root.querySelectorAll<HTMLElement>('[data-pane]')];
    this.view = new BaseView(this.ref('plan') as HTMLCanvasElement);
    this.pictures = new ArchivePictures(atlas, this.view);
    root.addEventListener('click', (event) => {
      const el = (event.target as HTMLElement).closest<HTMLElement>('[data-act]');
      // a list acts when something is chosen from it (below), not when it is clicked open
      if (!el || (el as HTMLButtonElement).disabled || el.tagName === 'SELECT') return;
      (el as HTMLButtonElement).blur();
      this.command(el.dataset.act!, el.dataset.arg ?? '');
    });
    // a list to choose from (a role for an operative): what was chosen goes with the order, and the list goes back to its prompt
    root.addEventListener('change', (event) => {
      const el = event.target as HTMLSelectElement;
      if (el.tagName !== 'SELECT' || !el.dataset.act || !el.value) return;
      const value = el.value;
      // a list that is only a prompt goes back to it; any other is drawn again, as it now is
      if (el.dataset.reset !== undefined) el.value = '';
      else this.keys = {};
      this.command(el.dataset.act, `${el.dataset.arg ?? ''}:${value}`);
    });
    this.bindPlan();
    // in the Research tab's tree, the chain of the project the pointer is over: what leads to it and what it leads to
    const tree = this.ref('labTree');
    tree.addEventListener('pointerover', (event) => {
      this.focusTree((event.target as HTMLElement).closest<HTMLElement>('[data-node]')?.dataset.node ?? null);
    });
    tree.addEventListener('pointerleave', () => this.focusTree(null));
  }

  /** Lights the chain of a project in the Research tab's tree and dims the rest; with none, shows the tree as it is. */
  private focusTree(id: string | null): void {
    this.treeFocus = id;
    const box = this.ref('labTree').querySelector<HTMLElement>('[data-tree]');
    if (!box) return;
    box.classList.toggle('focusing', id !== null);
    for (const el of box.querySelectorAll<Element>('[data-in]')) {
      el.classList.toggle('lit', id !== null && el.getAttribute('data-in')!.split(' ').includes(id));
    }
  }

  private get world(): World | null {
    return this.host.campaign()?.world ?? null;
  }

  private ref(name: string): HTMLElement {
    return this.refs[name]!;
  }

  private fill(name: string, html: string): void {
    if (this.keys[name] === html) return;
    this.keys[name] = html;
    this.ref(name).innerHTML = html;
  }

  show(tab: Tab = this.tab): void {
    this.open = true;
    this.tab = tab;
    this.placing = null;
    this.armed = '';
    this.hover = null;
    const screen = this.ref('screen');
    screen.classList.remove('hidden');
    screen.classList.add('flex');
    this.say('');
    this.refresh();
  }

  hide(): void {
    this.open = false;
    const screen = this.ref('screen');
    screen.classList.add('hidden');
    screen.classList.remove('flex');
  }

  /** What the last order, or the room the pointer is over, has to say: on the line above the log, or, with the log
   *  folded, in place of its older line. */
  say(text: string, tone: 'info' | 'good' | 'bad' = 'info'): void {
    this.said = { text, tone };
    if (this.world) this.showLog(this.world);
  }

  /* ---------- the plan ---------- */

  private bindPlan(): void {
    const canvas = this.view.canvas;
    canvas.addEventListener('pointermove', (event) => {
      const at = this.view.cellAt(event.clientX, event.clientY);
      if (at?.x === this.hover?.x && at?.y === this.hover?.y) return;
      this.hover = at;
      const world = this.world;
      if (!world || !at) return;
      if (this.placing) {
        const size = FACILITIES[this.placing].size;
        const refused = canPlace(world, this.placing, Math.min(at.x, GRID - size), Math.min(at.y, GRID - size));
        this.say(refused ? `${refused}.` : `${FACILITIES[this.placing].name}: it can go here.`, refused ? 'bad' : 'info');
      } else {
        const under = facilityAt(world, at.x, at.y);
        this.say(under ? `${FACILITIES[under.kind].name}. ${FACILITIES[under.kind].text}` : 'Rock.');
      }
    });
    canvas.addEventListener('pointerleave', () => (this.hover = null));
    canvas.addEventListener('click', (event) => {
      const world = this.world;
      const at = this.view.cellAt(event.clientX, event.clientY);
      if (!world || !at) return;
      this.armed = '';
      if (this.placing) {
        const kind = this.placing;
        const size = FACILITIES[kind].size;
        const x = Math.min(at.x, GRID - size);
        const y = Math.min(at.y, GRID - size);
        if (this.done(build(world, kind, x, y), `Work has started on the ${FACILITIES[kind].name.toLowerCase()}: ${FACILITIES[kind].days} days.`)) {
          this.placing = null;
          this.picked = facilityAt(world, x, y)?.id ?? null;
        }
      } else {
        this.picked = facilityAt(world, at.x, at.y)?.id ?? null;
        this.sfx.click();
      }
      this.refresh();
    });
  }

  /** Reports how an order went: says why it was refused, or what was done. Returns true if it was done. */
  private done(refused: string | null, said = ''): boolean {
    if (refused) {
      this.sfx.deny();
      this.say(`${refused}.`, 'bad');
      return false;
    }
    this.sfx.select();
    if (said) this.say(said, 'good');
    this.host.save(false);
    return true;
  }

  /* ---------- orders ---------- */

  private command(act: string, arg: string): void {
    const world = this.world;
    if (!world) return;
    const id = Number(arg);
    const armedBefore = this.armed;
    this.armed = '';
    switch (act) {
      case 'logExpand':
        this.sfx.click();
        this.logOpen = !this.logOpen;
        this.showLog(world, true);
        return;
      case 'close':
        this.sfx.click();
        this.host.close();
        return;
      case 'menu':
        this.host.openMenu();
        return;
      case 'toBase':
        this.sfx.click();
        if (world.bases.some((b) => b.id === id)) world.here = id;
        this.picked = null;
        this.placing = null;
        this.soldierId = null;
        this.slot = null;
        this.holdSlot = null;
        this.renaming = null;
        break;
      case 'sendTo':
        this.sfx.click();
        this.sendTo = id;
        break;
      case 'send': {
        const to = this.sendTo ?? 0;
        const [kind, rest] = arg.split(':') as [string, string | undefined];
        const what: Transfer = kind === 'soldier' || kind === 'craft' ? { kind, id: Number(rest) }
          : kind === 'scientist' || kind === 'engineer' ? { kind }
          : { kind: 'item', item: rest ?? '', count: kind === 'all' ? Infinity : Number(kind) };
        const dest = world.bases.find((b) => b.id === to);
        this.done(transfer(world, what, to), dest ? `On its way to ${dest.name}.` : '');
        break;
      }
      case 'renameStart':
        this.sfx.click();
        this.renaming = arg;
        this.refresh();
        document.querySelector<HTMLInputElement>('#base [data-ref=renameInput]')?.select();
        return;
      case 'renameCancel':
        this.sfx.click();
        this.renaming = null;
        break;
      case 'renameDone': {
        const text = document.querySelector<HTMLInputElement>('#base [data-ref=renameInput]')?.value ?? '';
        if (arg === 'role') {
          if (this.soldierId !== null && this.done(savePreset(world, this.soldierId, text), `Kept as a role: ${text.trim()}. Give it to anyone from the roster.`)) this.renaming = null;
        } else if (this.done(arg === 'base' ? renameBase(world, text) : renameSoldier(world, id, text), 'Renamed.')) this.renaming = null;
        break;
      }
      case 'color':
        if (this.soldierId !== null) this.done(setColour(world, this.soldierId, id));
        break;
      case 'roleDelete':
        if (armedBefore !== `roleDelete ${id}`) {
          this.sfx.click();
          this.armed = `roleDelete ${id}`;
          this.say('Press × again to stop keeping this role. Nobody\'s kit changes.', 'bad');
        } else {
          deletePreset(world, id);
          this.done(null, 'The role is no longer kept.');
        }
        break;
      case 'preset': {
        // "soldierId:presetId", from the list at the end of an operative's row
        const [who, which] = arg.split(':').map(Number) as [number, number];
        const to = world.soldiers.filter((x) => x.id === who);
        const name = world.presets?.find((p) => p.id === which)?.name ?? '';
        const missing: string[] = [];
        let refused: string | null = null;
        for (const soldier of to) {
          const result = applyPreset(world, soldier.id, which);
          refused ??= result.refused;
          missing.push(...result.short);
        }
        this.soldierId = who;
        this.slot = null;
        if (refused) this.done(refused);
        else if (missing.length) {
          this.done(null);
          const counts = [...new Set(missing)].map((m) => `${missing.filter((x) => x === m).length} × ${m.toLowerCase()}`);
          this.say(`Given the kit of the ${name.toLowerCase()}, all but what was not free on the shelves: ${counts.join(', ')}.`, 'bad');
        } else this.done(null, `${to.length === 1 ? to[0]!.name : 'The squad'}: given the kit of the ${name.toLowerCase()}.`);
        break;
      }
      case 'tab':
        this.sfx.click();
        this.tab = TABS[id] ?? 'Rooms';
        this.placing = null;
        this.say('');
        break;
      case 'place':
        this.sfx.click();
        this.placing = this.placing === arg ? null : (arg as FacilityKind);
        this.picked = null;
        this.say(this.placing ? `Pick a place for the ${FACILITIES[this.placing].name.toLowerCase()}: the marked cells will take it.` : '');
        break;
      case 'cancelPlace':
        this.sfx.click();
        this.placing = null;
        this.say('');
        break;
      case 'dismantle':
      case 'discharge': {
        // twice, because neither can be taken back
        const key = `${act} ${id}`;
        if (armedBefore !== key) {
          const refused = act === 'dismantle' ? canDismantle(world, id) : null;
          if (refused) this.done(refused);
          else {
            this.sfx.click();
            this.armed = key;
            this.say(act === 'dismantle' ? 'Nothing is paid back for it. Press again to take it down.' : 'They will not come back. Press again to let them go.', 'bad');
          }
        } else if (act === 'dismantle') {
          if (this.done(dismantle(world, id), 'It has been taken down.')) this.picked = null;
        } else if (this.done(discharge(world, id), 'They have handed in their kit and gone.')) this.soldierId = null;
        break;
      }
      case 'order':
        this.done(orderCraft(world, arg as CraftKind), `A ${CRAFT[arg as CraftKind].name} is on its way: five days, and the lease runs from then.`);
        break;
      case 'arm': {
        // "craftId:bay:weapon" (an empty weapon empties the bay)
        const [craftId, bay, weapon] = arg.split(':');
        this.done(armBay(world, Number(craftId), Number(bay), (weapon || null) as AirWeaponId | null), 'The bay is being rearmed.');
        break;
      }
      case 'sell':
        this.done(sell(world, arg), `Sold: ${(STORE_NAMES[arg] ?? arg).toLowerCase()}.`);
        break;
      case 'prevSoldier':
      case 'nextSoldier': {
        const alive = soldiersAt(world);
        const at = alive.findIndex((x) => x.id === this.soldierId);
        const next = alive[(at + (act === 'nextSoldier' ? 1 : -1) + alive.length) % alive.length];
        if (next) this.soldierId = next.id;
        this.slot = null;
        if (this.renaming === 'role') this.renaming = null;
        this.sfx.click();
        break;
      }
      case 'craft':
        this.sfx.click();
        if (this.craftId !== id) this.bay = null;
        this.craftId = id;
        break;
      case 'prevCraft':
      case 'nextCraft': {
        const fleet = craftAt(world);
        const at = fleet.findIndex((c) => c.id === this.craftId);
        const next = fleet[(at + (act === 'nextCraft' ? 1 : -1) + fleet.length) % fleet.length];
        if (next) this.craftId = next.id;
        this.bay = null;
        this.sfx.click();
        break;
      }
      case 'bay':
        this.sfx.click();
        this.bay = this.bay === id ? null : id;
        break;
      case 'shopTab':
        this.sfx.click();
        this.shopTab = arg;
        break;
      case 'docGroup':
        this.sfx.click();
        this.docGroup = arg;
        break;
      case 'shopItem':
        this.sfx.click();
        this.shopItem = this.shopItem === arg ? null : arg;
        break;
      case 'project':
        this.sfx.click();
        this.project = arg;
        break;
      case 'staff': {
        // "scientist:3:beam": the fourth scientist, onto beam weapons ("-" for nothing)
        const [kind, at, to] = arg.split(':') as [StaffKind, string, string];
        if (kind === 'scientist') setAuto(here(world), 'labs', false);
        this.done(moveStaff(world, kind, Number(at), to === '-' ? null : to));
        break;
      }
      case 'entry':
        this.entry = arg;
        this.sfx.click();
        break;
      case 'chapter':
        this.sfx.click();
        this.toChapter(arg);
        return;
      case 'hire': {
        const what = arg as keyof typeof STAFF;
        this.done(hire(world, what), `${STAFF[what].name} hired: here in ${span(STAFF[what].hours * 3_600_000)}.`);
        break;
      }
      case 'release':
        this.done(release(world, arg as 'scientist' | 'engineer'), 'One of them has been let go.');
        break;
      case 'soldier':
        this.sfx.click();
        this.soldierId = id;
        this.slot = null;
        if (this.renaming === 'role') this.renaming = null;
        break;
      case 'slot':
        this.sfx.click();
        this.slot = this.slot === arg ? null : arg;
        this.holdSlot = null;
        break;
      case 'kit': {
        if (this.soldierId === null || !this.slot) break;
        const [at, n] = this.slot.split(':');
        const place: KitPlace = at === 'hand' ? { at: 'hand', hand: n === '1' ? 1 : 0 } : { at: at as 'belt' | 'pack', index: Number(n) };
        const [kind, clip] = arg.split(':');
        const entry: KitSlot | null = kind === 'empty' ? null : { kind: kind as ItemKind, ...(clip ? { clip: clip as AmmoId } : {}) };
        if (this.done(setKitSlot(world, this.soldierId, place, entry))) this.slot = null;
        break;
      }
      case 'transport':
        // the transport the ◆ puts people in, and whose hold is loaded
        this.sfx.click();
        if (this.transportId !== id) this.holdSlot = null;
        this.transportId = id;
        break;
      case 'squadOf':
        // from the Hangar: to the Squad tab, with this transport picked
        this.sfx.click();
        this.transportId = id;
        this.holdSlot = null;
        this.tab = 'Squad';
        break;
      case 'holdSlot': {
        // "craft:place": a place in a transport's hold, which picks that transport too
        const [craftId, n] = arg.split(':').map(Number) as [number, number];
        this.sfx.click();
        const same = this.transportId === craftId && this.holdSlot === n;
        this.transportId = craftId;
        this.holdSlot = same ? null : n;
        this.slot = null;
        break;
      }
      case 'holdPut': {
        // what goes in the place picked in the hold: the thing there comes out first, and goes back in if the new one cannot
        if (this.holdSlot === null) break;
        const craft = this.transport(world);
        const old = holdEntries(world, craft)[this.holdSlot];
        // a thing, or a platform ("platform:cannon"), put in or taken out
        const load = (entry: string, by: 1 | -1): string | null => entry.startsWith('platform:')
          ? setPlatforms(world, entry.slice(9) as PlatformKind, by, craft) : setHold(world, entry as ItemKind, by, craft);
        if (arg === 'empty') {
          if (old) load(old, -1);
          if (this.done(null, old ? `Taken out of the hold: ${holdName(old).toLowerCase()}.` : '')) this.holdSlot = null;
          break;
        }
        if (old === arg) {
          this.sfx.click();
          this.holdSlot = null;
          break;
        }
        if (old) load(old, -1);
        const refused = load(arg, 1);
        if (refused && old) load(old, 1);
        if (this.done(refused, `Loaded in the hold: ${holdName(arg).toLowerCase()}.`)) this.holdSlot = null;
        break;
      }
      case 'squad': {
        // the ◆ on a row: in the transport picked, or out of it; someone in another transport moves to this one
        const soldier = world.soldiers.find((s) => s.id === id);
        const craft = this.transport(world);
        if (soldier) {
          const aboard = isAboard(world, soldier, craft);
          this.done(setSquad(world, id, !aboard, craft), aboard ? '' : craft ? `${soldier.name} flies in the ${craft.name}.` : '');
        }
        this.soldierId = id;
        break;
      }
      case 'squadIn': {
        // "soldier:craft": in that transport; with no craft, stood down
        const [soldierId, craftId] = arg.split(':').map(Number) as [number, number];
        const craft = transportsAt(world).find((c) => c.id === craftId);
        const soldier = world.soldiers.find((s) => s.id === soldierId);
        if (!soldier) break;
        this.done(setSquad(world, soldierId, craftId > 0, craft), craft ? `${soldier.name} flies in the ${craft.name}.` : `${soldier.name} stands down.`);
        if (craft) this.transportId = craft.id;
        break;
      }
      case 'psiTrain': {
        const soldier = world.soldiers.find((x) => x.id === id);
        if (!soldier) break;
        const on = !soldier.psiTraining;
        this.done(setPsiTraining(world, id, on), on ? `${soldier.name} will train in the psi lab at the end of the month.` : '');
        break;
      }
      case 'vest':
        if (this.soldierId !== null) this.done(setVest(world, this.soldierId, arg as Soldier['vest']));
        break;
      case 'buy':
        this.done(buy(world, arg), `${GOODS[arg]?.name ?? 'It'} bought: it will be here in a day or two.`);
        break;
      case 'auto': {
        const on = !isAuto(here(world), arg as Steward);
        setAuto(here(world), arg as Steward, on);
        this.done(null, on ? 'Seen to from here on, every hour the clock runs.' : 'Left to you from here on.');
        break;
      }
      case 'startProject':
        if (world.quick) this.done(pursue(world, arg), `${projectById(arg)?.name ?? 'It'}: in hand, with every scientist at a bench.`);
        else this.done(startProject(world, arg), `${projectById(arg)?.name ?? 'It'}: in hand, with every scientist who was free.`);
        break;
      case 'dropProject':
        setAuto(here(world), 'labs', false);
        dropProject(world, arg);
        this.done(null, 'Stopped. What it was using is back on the shelves; the work done on it is lost.');
        break;
      case 'scientists': {
        const [project, by] = arg.split(':');
        const now = here(world).research.find((p) => p.id === project)?.scientists ?? 0;
        setAuto(here(world), 'labs', false);
        setScientists(world, project!, now + Number(by));
        this.done(null);
        break;
      }
      case 'startJob':
        this.done(startJob(world, arg), `${itemById(arg)?.name ?? 'It'}: on the benches, with every engineer who was free.`);
        break;
      case 'dropJob':
        dropJob(world, id);
        this.done(null, 'Stopped. What was paid for the one in hand is back.');
        break;
      case 'engineers': {
        const [at, by] = arg.split(':');
        const job = here(world).jobs[Number(at)];
        if (job) setEngineers(world, Number(at), job.engineers + Number(by));
        this.done(null);
        break;
      }
      case 'quantity': {
        const [at, by] = arg.split(':');
        const job = here(world).jobs[Number(at)];
        if (job) this.done(setQuantity(world, Number(at), job.quantity + Number(by)));
        break;
      }
    }
    this.refresh();
  }

  /** Handles a key. Returns true if the key was the base's. */
  onKey(code: string, repeat: boolean): boolean {
    if (repeat) return false;
    if (code === 'Escape') {
      if (this.placing || this.armed) {
        this.placing = null;
        this.armed = '';
        this.say('');
        this.refresh();
      } else {
        this.sfx.click();
        this.host.close();
      }
      return true;
    }
    // B, as on the map: the same key down into the base and back up to the map
    if (code === 'KeyB') {
      this.sfx.click();
      this.host.close();
      return true;
    }
    if (/^Digit[1-7]$/.test(code)) {
      this.command('tab', String(Number(code.slice(5)) - 1));
      return true;
    }
    return code === 'Space';
  }

  /** Where the guide for a first campaign goes while the base is open: a row of the screen's own. */
  get guideSlot(): HTMLElement {
    return this.ref('guideSlot');
  }

  /* ---------- what is shown ---------- */

  refresh(): void {
    const world = this.world;
    if (!world || !this.open) return;
    this.ref('clock').textContent = clockText(world.time);
    this.ref('baseName').textContent = here(world).name;
    this.fill('bases', world.bases.length > 1
      ? world.bases.map((b) => button(b.name, 'toBase', b.id, { on: b.id === world.here, cls: '!px-2 !py-1' })).join('') : '');
    this.ref('funds').textContent = money(world.funds);
    const costs = monthlyCosts(world);
    const balance = world.regions.reduce((sum, r) => sum + r.funding, 0) - costs.salaries - costs.upkeep - costs.leases;
    const el = this.ref('balance');
    el.textContent = `${balance >= 0 ? '+' : ''}${money(balance)}`;
    el.className = `font-normal tabular-nums ${balance >= 0 ? 'text-ice' : 'text-alert'}`;
    this.ref('screen').querySelectorAll<HTMLElement>('[data-act=tab]').forEach((b) => b.setAttribute('aria-pressed', String(TABS[Number(b.dataset.arg)] === this.tab)));
    for (const pane of this.panes) {
      const on = pane.dataset.pane === this.tab;
      pane.classList.toggle('hidden', !on);
      pane.classList.toggle('flex', on);
    }
    this.showLog(world);
    if (this.tab === 'Rooms') this.showBase(world);
    else if (this.tab === 'Squad') this.showSquad(world);
    else if (this.tab === 'Hangar') this.showHangar(world);
    else if (this.tab === 'Research') this.showResearch(world);
    else if (this.tab === 'Workshop') this.showWorkshop(world);
    else if (this.tab === 'Transfers') this.showTransfers(world);
    else this.showArchive(world);
  }

  /** The log at the foot of the screen: the last lines of what the unit has been told and has done, or, expanded, all it
   *  still holds, each with when it was, the newest at the bottom. */
  private showLog(world: World, toggled = false): void {
    const SAID = { info: 'text-phos', good: 'text-ice', bad: 'text-alert' } as const;
    const { text, tone } = this.said;
    const open = this.logOpen;
    // folded, the log is two lines, and what is being said takes the older one
    const lines = open ? world.log : world.log.slice(-(text ? 1 : 2));
    const html = (!open && text ? `<li class="truncate ${SAID[tone]}">» ${text}</li>` : '') + lines.map((d) =>
      `<li class="${open ? '' : 'truncate '}${TONES[d.tone]}">${open ? `<span class="mr-2 tabular-nums text-phos-dim">${clockText(d.time)}</span>` : '› '}${d.text}</li>`).join('')
      || '<li class="text-phos-dim">Nothing yet. The radar turns.</li>';
    const el = this.ref('log');
    const atEnd = el.scrollHeight - el.scrollTop - el.clientHeight < 8;
    this.fill('log', html);
    el.className = `bevel-in m-0 flex min-w-0 flex-1 list-none flex-col gap-0.5 px-2 py-1 normal-case tracking-normal ${open ? 'max-h-[35vh] overflow-auto' : 'short:[&>li:nth-last-child(n+2)]:hidden'}`;
    // expanded, what is being said keeps a line of its own above the log
    const say = this.ref('say');
    say.textContent = open ? text : '';
    say.className = `bevel-in min-h-6 truncate px-2 py-1 normal-case tracking-normal ${open ? '' : 'hidden'} ${SAID[tone]}`;
    const toggle = this.ref('logToggle');
    toggle.textContent = open ? 'Collapse' : 'Expand';
    toggle.setAttribute('aria-expanded', String(open));
    if (open && (atEnd || toggled)) el.scrollTop = el.scrollHeight;
  }

  private showBase(world: World): void {
    const hangars = hangarsOf(world);
    this.fill('labels', here(world).facilities.map((f) => {
      const hangar = hangars.find((h) => h.facility === f);
      let text = SHORT[f.kind];
      if (f.doneAt !== 0) text += ` · ${span(f.doneAt - world.time)}`;
      else if (hangar?.craft) {
        const c = hangar.craft;
        text = `${c.name}${c.status === 'ready' ? '' : c.status === 'refuelling' || c.status === 'rearming' || c.status === 'repairs' ? ` · ${c.status}` : ' · out'}`;
      }
      else if (hangar?.coming) text = `${hangar.coming.craft ? `${hangar.coming.craft.name} · on the way` : 'On order'} · ${span(hangar.coming.time - world.time)}`;
      else if (hangar) text = 'Hangar · empty';
      // on a hangar the label goes along the bottom, out of the way of the doors
      const left = ((PAD + f.x * CELL + 3) / SIZE) * 100;
      const place = hangar
        ? `bottom:${((SIZE - (PAD + (f.y + 2) * CELL - 3)) / SIZE) * 100}%`
        : `top:${((PAD + f.y * CELL + 3) / SIZE) * 100}%`;
      // the labels go with the size of the plan, and give way when it is too small for them
      return `<span class="absolute whitespace-nowrap bg-void/75 px-1 text-[8px] leading-[1.5] @md:text-[10px] @max-2xs:hidden ${f.doneAt !== 0 ? 'text-amber' : 'text-phos'}" style="left:${left}%;${place}">${text}</span>`;
    }).join(''));

    this.fill('buildList', (Object.keys(FACILITIES) as FacilityKind[])
      // an empty base offers its lift, and only that; a base with a lift never offers another
      .filter((kind) => (here(world).facilities.length === 0 ? kind === 'lift' : kind !== 'lift') && (!FACILITIES[kind].after || world.research.done.includes(FACILITIES[kind].after!)))
      .map((kind) => {
        const def = FACILITIES[kind];
        const short = world.funds < def.cost;
        return `<button class="btn !flex-col !items-stretch !gap-1 !px-1.5 !py-1 text-left" data-act="place" data-arg="${kind}" aria-pressed="${this.placing === kind}"
          title="${def.text} ${def.upkeep}K a month to run." ${short ? 'disabled' : ''}>
          <span class="truncate">${def.name}</span>
          <span class="truncate text-[10px] normal-case tracking-normal ${short ? '' : 'text-phos-dim'}">${money(def.cost)} · ${def.days} days</span>
        </button>`;
      }).join(''));

    const picked = here(world).facilities.find((f) => f.id === this.picked);
    let detail: string;
    if (this.placing) {
      const def = FACILITIES[this.placing];
      detail = `<p class="m-0 uppercase tracking-widest text-amber">Building: ${def.name}</p>
        ${dim(`${def.text} ${money(def.cost)} now, ${def.days} days to build, ${def.upkeep}K a month after that. It has to touch a part of the base that is there already.`)}
        ${button('Cancel', 'cancelPlace')}`;
    } else if (picked) detail = this.facilityDetail(world, picked);
    else detail = dim('Select a room on the plan to see what it does, or pick something above and then a place for it.');
    this.fill('facility', detail);

    const capacity = capacityOf(world);
    const costs = monthlyCosts(world);
    const line = (label: string, used: number, room: number): string => `
      <div class="flex items-center gap-2"><span class="w-32 text-phos-dim">${label}</span>
        <span class="w-14 text-right tabular-nums ${used > room ? 'text-alert' : ''}">${used}/${room}</span><span class="flex-1">${meter(room ? used / room : 0, used >= room ? 'bg-amber' : 'bg-phos')}</span></div>`;
    const craft = craftAt(world).length + craftComing(world);
    const work = atWork(world);
    const radars = capacity.radars.map((r) => `${r.range.toLocaleString('en-US')} km`).join(', ');
    this.fill('capacity', `${this.renaming === 'base' ? renameForm(here(world).name, 'base')
      : head(here(world).name, button('Rename', 'renameStart', 'base', { cls: '!px-2 !py-0' }))}
      ${dim(`In ${regionAt(here(world))?.name ?? 'land no region pays for'}.`)}
      ${head('Room')}
      ${line('Beds', headcount(world), capacity.beds)}
      ${line('Hangars', craft, capacity.hangars)}
      ${line('Shelves', shelved(world), capacity.shelves)}
      ${line('Lab benches', work.scientists, capacity.labSeats)}
      ${line('Workshop benches', work.engineers, capacity.workSeats)}
      ${capacity.cells ? line('Containment', held(world), capacity.cells) : ''}
      ${dim(capacity.radars.length ? `Radars: ${radars}. Each one that reaches a contact adds to the chance of picking it up.` : '<span class="text-alert">No radar: nothing will be seen coming.</span>')}
      ${dim(`Defence: ${capacity.defence}${capacity.defence ? '' : ': nothing to stop a raid but the people inside'}.`)}
      ${craft < capacity.hangars ? `<div class="mt-1 flex flex-wrap gap-1">
        ${(['kestrel', 'heron'] as const).map((kind) => button(`Lease a ${CRAFT[kind].name} · ${money(CRAFT[kind].monthly)} a month`, 'order', kind, { off: world.funds < DELIVERY ? 'Not enough money' : null })).join('')}
        </div>${dim(`A hangar stands empty: a leased aircraft is here in five days, for ${money(DELIVERY)} to bring it. The workshop can build others, once it is known how.`)}` : ''}
      ${dim(`Each month, every base together: ${money(costs.salaries)} in pay, ${money(costs.upkeep)} in upkeep, ${money(costs.leases)} for the aircraft.`)}`);
  }

  private facilityDetail(world: World, facility: Facility): string {
    const def = FACILITIES[facility.kind];
    const hangar = hangarsOf(world).find((h) => h.facility === facility);
    let state = '';
    if (facility.doneAt !== 0) state = `<p class="m-0 text-amber">Being built: ready in ${span(facility.doneAt - world.time)}.</p>`;
    else if (hangar?.craft) {
      const craft = hangar.craft;
      const where = craft.status === 'ready' ? 'in the hangar, ready' : craftLine(world, craft).toLowerCase();
      state = dim(`${craft.name} (${CRAFT[craft.kind].role.toLowerCase()}): ${where}.`);
    } else if (hangar?.coming) {
      const { craft } = hangar.coming;
      state = dim(craft ? `${craft.name} is on its way here from another base: ${span(hangar.coming.time - world.time)}.`
        : `An aircraft is on order for it: ${span(hangar.coming.time - world.time)}.`);
    }
    else if (hangar) state = dim('Empty. An aircraft can be ordered for it, below.');
    const refused = canDismantle(world, facility.id);
    const armed = this.armed === `dismantle ${facility.id}`;
    return `<p class="m-0 uppercase tracking-widest text-ice">${def.name}</p>
      ${dim(`${def.text} ${def.upkeep}K a month to run.`)}${state}
      ${facility.doneAt === 0 ? this.placesIn(world, facility) : ''}
      ${button(armed ? 'Really take it down' : 'Dismantle', 'dismantle', facility.id, { off: refused, tone: armed ? '!text-alert' : '', cls: 'uppercase tracking-widest' })}
      ${refused ? dim(`It cannot be taken down: ${refused.charAt(0).toLowerCase()}${refused.slice(1)}.`) : ''}`;
  }

  /** The places in a room as drawn, with what is in each: its beds and who sleeps in them, its racks of shelves and how
   *  full they are, its cells and what is held in them, its chairs and who trains in them; or a radar or the missile
   *  defence, quiet or at work. Rooms of a kind are filled in the order they were built. Nothing without the art. */
  private placesIn(world: World, facility: Facility): string {
    const base = here(world);
    const nth = base.facilities.filter((f) => f.kind === facility.kind && f.doneAt === 0).indexOf(facility);
    const away = (s: Soldier): boolean => world.away?.soldierIds.includes(s.id) ?? false;
    const tile = (name: string, caption: string, title: string, empty: boolean): string => {
      const pic = this.pictures.place(name);
      return pic ? `<span class="flex flex-col items-center gap-0.5 ${empty ? 'opacity-60' : ''}" style="width:${pic.width / 2}px" title="${title}">
        <img src="${pic.src}" width="${pic.width / 2}" height="${pic.height / 2}" alt="">
        <span class="w-full truncate text-center text-[10px] ${empty ? 'text-phos-dim' : 'text-ice'}">${caption}</span></span>` : '';
    };
    const tiles = (title: string, count: string, list: string[]): string =>
      list.some(Boolean) ? `<div>${head(title, `<span class="tabular-nums">${count}</span>`)}<div class="flex flex-wrap gap-1">${list.join('')}</div></div>` : '';
    // a radar or the missile defence: one picture, twice the size, quiet or at work
    const station = (on: boolean, text: string): string => {
      const pic = this.pictures.place(`station:${facility.kind}:${on ? 1 : 0}`);
      return pic ? `<div class="flex items-center gap-3"><img src="${pic.src}" width="${pic.width}" height="${pic.height}" alt="" class="pixelated shrink-0">
        <p class="m-0 ${on ? 'text-amber' : 'text-phos-dim'}">${text}</p></div>` : '';
    };
    switch (facility.kind) {
      case 'quarters': {
        // everyone at the base, a bed each: the operatives (asleep or awake, each always the same), then the scientists
        // and the engineers; an operative away on a mission has left their bed made
        const sleepers = [
          ...soldiersAt(world).map((s) => ({ name: s.name, pose: away(s) ? 0 : 1 + ([...s.name].reduce((sum, c) => sum + c.charCodeAt(0), 0) % 2), note: away(s) ? 'away on a mission' : 'an operative' })),
          ...crew(world, 'scientist').map((p) => ({ name: p.name, pose: 3, note: 'a scientist' })),
          ...crew(world, 'engineer').map((p) => ({ name: p.name, pose: 4, note: 'an engineer' })),
        ].slice(nth * HOLDS.quarters, (nth + 1) * HOLDS.quarters);
        return tiles('Beds', `${sleepers.length}/${HOLDS.quarters}`, Array.from({ length: HOLDS.quarters }, (_, n) => {
          const who = sleepers[n];
          return who ? tile(`bed:${who.pose}`, who.name, `${who.name}, ${who.note}`, who.pose === 0) : tile('bed:0', 'empty', 'Nobody sleeps here', true);
        }));
      }
      case 'stores': {
        // its shelves in five racks, each drawn as full as it is: the rooms are filled in the order they were built
        const racks = 5;
        const rack = HOLDS.stores / racks;
        const used = Math.max(0, Math.min(HOLDS.stores, shelved(world) - nth * HOLDS.stores));
        return tiles('Shelves', `${used}/${HOLDS.stores}`, Array.from({ length: racks }, (_, n) => {
          const on = Math.max(0, Math.min(rack, used - n * rack));
          return tile(`shelf:${Math.ceil((on / rack) * 4)}`, `${on}/${rack}`, `${plural(on, 'piece')} of gear on this rack`, on === 0);
        }));
      }
      case 'containment': {
        const live = [['liveSkitter', 'Skitter'], ['liveWarder', 'Warder'], ['liveDrifter', 'Drifter']] as const;
        const inside = live.flatMap(([item, name], n) => Array.from({ length: base.stores[item] ?? 0 }, () => ({ pose: n + 1, name })))
          .slice(nth * HOLDS.containment, (nth + 1) * HOLDS.containment);
        return tiles('Cells', `${inside.length}/${HOLDS.containment}`, Array.from({ length: HOLDS.containment }, (_, n) => {
          const it = inside[n];
          return it ? tile(`cell:${it.pose}`, it.name, `A ${it.name.toLowerCase()}, held alive`, false) : tile('cell:0', 'empty', 'An empty cell', true);
        }));
      }
      case 'psiLab': {
        // the operatives sent to train, a chair each; a mind the lab has found strong (60 or more) glows brighter
        const trainees = soldiersAt(world).filter((s) => s.psiTraining).slice(nth * HOLDS.psiLab, (nth + 1) * HOLDS.psiLab);
        return tiles('Chairs', `${trainees.length}/${HOLDS.psiLab}`, Array.from({ length: HOLDS.psiLab }, (_, n) => {
          const s = trainees[n];
          if (!s) return tile('psi:0', 'empty', 'Nobody trains here', true);
          const strong = (s.psiKnown ?? false) && (s.stats.psiStrength ?? 0) >= 60;
          return tile(`psi:${away(s) ? 3 : strong ? 2 : 1}`, s.name, `${s.name}: ${away(s) ? 'away on a mission' : strong ? 'training, a strong mind' : 'training'}`, away(s));
        }));
      }
      case 'radar':
      case 'longRadar':
      case 'deepRadar': {
        const reach = RADAR_KM[facility.kind];
        const seen = contactsInReach(world, base, reach);
        return station(seen > 0, seen ? `${plural(seen, 'contact')} in its reach, ${reach.toLocaleString('en-US')} km.`
          : `Quiet: nothing in its reach, ${reach.toLocaleString('en-US')} km.`);
      }
      case 'defence': {
        const raid = world.raidBase === base.id || world.intruders.some((i) => i.errand === 'raid' && i.state === 'flying' && i.detected
          && i.route[0] !== undefined && distanceKm(i.route[0], base) < 1);
        return station(raid, raid ? 'A raid is coming: it fires at their craft as it comes in.' : 'Ready, and nothing coming.');
      }
      default:
        return '';
    }
  }

  /** The transport picked on the Squad tab: the one chosen, if it is still in a hangar here, else the largest. */
  private transport(world: World): Craft | undefined {
    const list = transportsAt(world);
    return list.find((c) => c.id === this.transportId) ?? list[0];
  }

  /** A transport seen from above and cut open: the seats in the cabin, two by two behind the cockpit, the platforms loaded
   *  first (four seats each), then those who fly in it, then the seats still empty; the hold behind a bulkhead, place by
   *  place. On the Squad tab (`edit`) a seat picks who is in it and a place in the hold is loaded from the panel on the
   *  right; elsewhere it is only a picture. With no transport at the base, a Heron's, made up for whichever comes. */
  private cabin(world: World, craft: Craft | undefined, edit: boolean): string {
    const room = roomIn(world, craft);
    const load = loadOf(world, craft);
    const going = squadFor(world, craft);
    const picked = soldiersAt(world).filter((s) => isAboard(world, s, craft)).length;
    const seatsAll = room.seats + PLATFORM_SEATS * load.platforms.length;
    const seatsTaken = PLATFORM_SEATS * load.platforms.length + going.length;
    const seats = [
      ...load.platforms.map((p) => {
        const pic = this.pictures.thumb(`platform:${p}`, 28);
        return `<span class="kit-cell platform !flex-col gap-0.5 normal-case tracking-normal" title="${holdName(`platform:${p}`)}: four seats, and a place in the hold">
          ${pic ? `<img src="${pic.src}" alt="">` : ''}<span class="text-[8px] text-phos-dim">${p === 'cannon' ? 'cannon' : 'rockets'}</span></span>`;
      }),
      ...going.map((g) => {
        const face = this.pictures.head(g.color ?? g.id, figureOf(g));
        const colour = ACCENTS[(g.color ?? g.id) % ACCENTS.length]!;
        const tag = edit ? 'button' : 'span';
        return `<${tag} class="kit-cell seat ${picked === 0 ? 'opacity-60' : ''}" ${edit ? `data-act="soldier" data-arg="${g.id}" aria-pressed="${g.id === this.soldierId}"` : ''}
          title="${g.rank} ${g.name}${g.investigator ? ', investigator' : ''}${picked === 0 ? ': goes, with nobody picked' : ''}" style="border-bottom:2px solid ${colour};${accentEdge(colour) ? 'box-shadow:0 1px 0 #9aa8a1' : ''}">
          <img src="${face.src}" alt="" class="${face.smooth ? '' : 'pixelated'}" style="width:${face.width / 3}px;height:${face.height / 3}px"></${tag}>`;
      }),
      ...Array.from({ length: Math.max(0, seatsAll - seatsTaken) }, () =>
        `<span class="kit-cell seat empty" title="An empty seat${edit ? ': put someone in it with the ◆ on their row' : ''}"></span>`),
    ].join('');
    const entries = holdEntries(world, craft);
    const places = Array.from({ length: Math.max(room.hold, entries.length) }, (_, n) => {
      const k = entries[n];
      const over = n >= room.hold;
      const pic = k ? this.holdPicture(k) : null;
      const what = k ? `${holdName(k)}${over ? ': no room for it in this transport' : ''}` : 'Empty';
      return edit
        ? `<button class="kit-cell ${k ? '' : 'empty'} ${over ? 'short' : ''}" data-act="holdSlot" data-arg="${craft?.id ?? 0}:${n}"
            aria-pressed="${this.holdSlot === n && (craft?.id ?? null) === (this.transport(world)?.id ?? null)}"
            title="${what}: press to ${k ? 'change it' : 'load something'}">${pic ? `<img src="${pic.src}" alt="">` : ''}</button>`
        : `<span class="kit-cell ${k ? '' : 'empty'} ${over ? 'short' : ''}" title="${what}">${pic ? `<img src="${pic.src}" alt="">` : ''}</span>`;
    }).join('');
    const count = (taken: number, all: number): string => `<span class="tabular-nums ${taken > all ? 'text-alert' : taken === all ? 'text-amber' : 'text-phos'}">${taken}/${all}</span>`;
    return `<div class="overflow-x-auto pb-0.5"><div class="fuselage" role="group" aria-label="${craft?.name ?? 'The transport'}, seen from above">
      <div class="flex flex-col gap-1">
        <span class="flex justify-between gap-3 text-[10px] uppercase tracking-widest text-phos-dim"><span>Seats</span>${count(seatsTaken, seatsAll)}</span>
        <div class="cabin-seats">${seats}</div>
      </div>
      <span class="bulkhead"></span>
      <div class="flex flex-col gap-1">
        <span class="flex justify-between gap-3 text-[10px] uppercase tracking-widest text-phos-dim"><span>Hold</span>${count(entries.length, room.hold)}</span>
        <div class="cabin-hold">${places}</div>
      </div>
    </div></div>`;
  }

  private showSquad(world: World): void {
    const alive = soldiersAt(world);
    if (!alive.some((s) => s.id === this.soldierId)) {
      this.soldierId = alive[0]?.id ?? null;
      this.slot = null;
    }
    const transports = transportsAt(world);
    const chosen = this.transport(world);
    this.transportId = chosen?.id ?? null;
    const shortAll = shortages(world);
    // every place in a kit, as a small box with what is in it: the hands, the belt, the pack, then the vest
    const cell = (label: string, entry: KitSlot | null, short: boolean): string => {
      const pic = entry ? this.pictures.thumb(`gear:${entry.kind}`, 28) : null;
      const what = entry ? `${GEAR[entry.kind].name}${entry.clip ? `, ${GEAR[entry.clip].short.toLowerCase()}` : ''}${short ? ': short' : ''}` : 'empty';
      return `<span class="kit-cell ${entry ? '' : 'empty'} ${short ? 'short' : ''}" title="${label}: ${what}">${
        pic ? `<img src="${pic.src}" alt="">` : entry ? GEAR[entry.kind].short.slice(0, 3) : ''}</span>`;
    };
    const strip = (s: Soldier): string => {
      const short = shortAll.get(s.id);
      const places = (list: readonly (KitSlot | null)[], size: number, at: string, label: string): string =>
        Array.from({ length: size }, (_, n) => cell(`${label}${size > 2 ? ` ${n + 1}` : ''}`, list[n] ?? null, short?.has(`${at}:${n}`) ?? false)).join('');
      const vestShort = short?.has('vest') ?? false;
      return `<span class="flex flex-wrap items-center gap-x-1.5 gap-y-1">
        <span class="flex gap-0.5">${cell('Right hand', s.kit.hands[0], short?.has('hand:0') ?? false)}${cell('Left hand', s.kit.hands[1], short?.has('hand:1') ?? false)}</span>
        <span class="flex gap-0.5">${places(s.kit.belt, BELT_SIZE, 'belt', 'Belt')}</span>
        <span class="flex gap-0.5">${places(s.kit.pack, PACK_SIZE, 'pack', 'Pack')}</span>
        <span class="w-12 truncate text-[10px] normal-case tracking-normal ${vestShort ? 'text-alert' : s.vest === 'field' ? 'text-phos-dim' : 'text-ice'}"
          title="Vest: ${VEST_NAMES[s.vest]}${vestShort ? ': short' : ''}">${VEST_NAMES[s.vest].split(' ')[0]}</span>
      </span>`;
    };
    const presets = world.presets ?? [];
    const investigators = alive.filter((s) => s.investigator).length;
    // how full each transport is, in the roster's head
    const fill = (c: Craft | undefined): string => {
      const n = alive.filter((s) => isAboard(world, s, c)).length;
      return `<span class="${n === 0 ? 'text-alert' : 'text-amber'}">${c ? c.name : 'Squad'} ${n}/${roomIn(world, c).seats}</span>`;
    };
    this.fill('rosterHead', head(`${plural(alive.length - investigators, 'operative')}${investigators ? ` · ${plural(investigators, 'investigator')}` : ''}`,
      `<span class="flex flex-wrap items-center justify-end gap-x-3">${autoButton(world, 'rota')}${(transports.length ? transports : [undefined]).map(fill).join('')}</span>`));

    this.fill('roster', alive.map((s) => {
      const face = this.pictures.head(s.color ?? s.id, figureOf(s));
      const colour = ACCENTS[(s.color ?? s.id) % ACCENTS.length];
      const flies = transportOf(world, s);
      const inIt = isAboard(world, s, chosen);
      const elsewhere = s.squad && !inIt;
      // the ◆: in the transport picked; ◈ in another one, pressed to move them to this one; ◇ on no squad
      const title = inIt ? `In the ${chosen?.name ?? 'squad'}: press to stand them down`
        : elsewhere ? `In the ${flies?.name ?? 'other transport'}: press to move them to the ${chosen?.name ?? 'squad'}`
        : `Put them in the ${chosen?.name ?? 'squad'} for the next mission`;
      return `
      <div class="flex items-stretch gap-1">
        <button class="btn !px-2" data-act="squad" data-arg="${s.id}" aria-pressed="${inIt}" title="${title}">${inIt ? '◆' : elsewhere ? '◈' : '◇'}</button>
        <button class="btn min-w-0 flex-1 !flex-wrap !justify-start !gap-x-3 !gap-y-1 !py-1 text-left" data-act="soldier" data-arg="${s.id}" aria-pressed="${s.id === this.soldierId}">
          <span class="flex w-44 shrink-0 items-center gap-2 sm:w-52">
            <img src="${face.src}" alt="" width="${face.width / 2}" height="${face.height / 2}" class="${face.smooth ? '' : 'pixelated'} shrink-0 border-b-2" style="border-color:${colour};${accentEdge(colour!) ? 'box-shadow:0 1px 0 #9aa8a1' : ''}">
            <span class="flex min-w-0 flex-col gap-0.5">
              <span class="truncate">${badge(s.rank)} ${s.name}</span>
              <span class="truncate text-[10px] normal-case tracking-normal text-phos-dim">${s.rank}${s.investigator ? ' · investigator' : ''}${
                flies ? ` · <span class="${inIt ? 'text-amber' : 'text-ice'}">${flies.name}</span>` : ''}</span>
            </span>
          </span>
          <span class="w-12 shrink-0 sm:w-14" title="Health ${s.health}/${s.stats.health}">${meter(s.health / s.stats.health, 'bg-alert')}</span>
          <span class="contents max-sm:hidden">${strip(s)}</span>
        </button>
        ${presets.length ? `<select data-act="preset" data-arg="${s.id}" aria-label="The role ${s.name} has: choose one to give them its kit"
          title="The role whose kit they have: choose one to give it to them"
          class="bevel w-24 shrink-0 cursor-pointer bg-panel px-1 text-[11px] normal-case tracking-normal ${presets.some((p) => p.id === s.role) ? 'text-amber' : 'text-phos-dim'} outline-none">
          <option value=""${presets.some((p) => p.id === s.role) ? '' : ' selected'} disabled>No role</option>${
            presets.map((p) => `<option value="${p.id}"${p.id === s.role ? ' selected' : ''}>${p.name}</option>`).join('')}</select>` : ''}
      </div>`;
    }).join('') || dim('Nobody. Hire someone.'));

    const coming = here(world).arrivals.filter((a) => a.what === 'soldier' && a.soldierId === undefined);
    const beds = capacityOf(world).beds;
    this.fill('rosterFoot', `
      <div class="flex w-full flex-col gap-1">
        <div class="flex flex-wrap items-center gap-2">
          ${button(`Hire an operative · ${money(STAFF.soldier.cost)}`, 'hire', 'soldier', { cls: 'uppercase tracking-widest' })}
          ${button(`Hire an investigator · ${money(STAFF.investigator.cost)}`, 'hire', 'investigator', { cls: 'uppercase tracking-widest' })}
          <span class="text-phos-dim">Beds: ${headcount(world)}/${beds}.
            ${coming.length ? `${plural(coming.length, 'recruit')} on the way: ${span(Math.min(...coming.map((a) => a.time)) - world.time)}.` : ''}</span>
        </div>
        ${dim(`Operatives ${STAFF.soldier.salary}K a month each, here in a day. Investigators ${STAFF.investigator.salary}K a month, here in two: quicker, steadier and better shots, but frailer and weaker, and in a suit rather than armour.`)}
      </div>`);

    // the transports, each with who flies in it and what is in its hold; the one picked is the one the ◆ fills
    const card = (c: Craft | undefined): string => {
      const def = c ? CRAFT[c.kind] : CRAFT.heron;
      const pic = c ? this.pictures.thumb(`craft:${c.kind}`, 44) : null;
      const on = (c?.id ?? null) === (chosen?.id ?? null);
      const going = squadFor(world, c);
      const picked = alive.filter((s) => isAboard(world, s, c)).length;
      // what those who would go in it would be short of, if it went now
      const needs = squadNeeds(world, going, c);
      const short = (Object.entries(needs) as [ItemKind, number][])
        .filter(([kind, n]) => !GEAR[kind].issue && n > stockOf(world, kind))
        .map(([kind, n]) => `${n - stockOf(world, kind)} × ${GEAR[kind].name.toLowerCase()}`);
      for (const vest of ['alloy', 'flight'] as const) {
        const lacking = going.filter((s) => s.vest === vest).length - stockOf(world, VEST_ITEM[vest]);
        if (lacking > 0) short.push(`${lacking} × ${VEST_NAMES[vest].toLowerCase()}`);
      }
      const load = loadOf(world, c);
      const holdUsed = Object.values(load.hold).reduce((sum, n) => sum + (n ?? 0), 0) + load.platforms.length;
      // the transport picked is drawn whole; another is a line, pressed to pick it
      if (!on) {
        return `<div class="flex flex-wrap items-center gap-2 border border-edge-hi/25 p-1.5">
          <button class="btn !justify-start !gap-2 !py-0.5 !pl-1 text-left" data-act="transport" data-arg="${c!.id}" aria-pressed="false" title="Pick the ${c!.name}: its seats and hold are drawn, and the ◆ on a row puts someone in it">
            ${pic ? `<img src="${pic.src}" alt="" width="22" height="22">` : ''}<span class="uppercase tracking-widest text-ice">${c!.name}</span></button>
          <span class="text-[10px] text-phos-dim">seats <span class="tabular-nums text-phos">${PLATFORM_SEATS * load.platforms.length + going.length}/${def.seats}</span>${picked === 0 && going.length ? ' (the fittest of the rest)' : ''}
            · hold <span class="tabular-nums text-phos">${holdUsed}/${def.hold}</span> · <span class="${c!.status === 'ready' ? 'text-phos' : 'text-amber'}">${craftLine(world, c!)}</span></span>
          <span class="flex gap-0.5">${going.map((g) => {
            const face = this.pictures.head(g.color ?? g.id, figureOf(g));
            return `<img src="${face.src}" alt="" title="${g.name}" class="${face.smooth ? '' : 'pixelated'} ${picked === 0 ? 'opacity-60' : ''}" width="${face.width / 4}" height="${face.height / 4}">`;
          }).join('')}</span>
          ${short.length ? '<span class="text-[10px] text-alert">short of gear</span>' : ''}
        </div>`;
      }
      return `<div class="flex flex-col gap-1 border p-1.5 ${on ? 'border-amber/70 bg-panel-hi/40' : 'border-edge-hi/25'}">
        <div class="flex flex-wrap items-center gap-2">
          ${c ? `<button class="btn !justify-start !gap-2 !py-0.5 !pl-1 text-left" data-act="transport" data-arg="${c.id}" aria-pressed="${on}"
            title="${on ? 'The ◆ on a row puts someone in this one' : `Pick the ${c.name}: the ◆ on a row then puts someone in it`}">
            ${pic ? `<img src="${pic.src}" alt="" width="22" height="22">` : ''}<span class="uppercase tracking-widest ${on ? 'text-amber' : 'text-ice'}">${c.name}</span></button>`
            : `<span class="uppercase tracking-widest text-phos-dim">No transport here</span>`}
          <span class="text-[10px] text-phos-dim">${def.seats} seats · a hold for ${def.hold}${c ? ` · <span class="${c.status === 'ready' ? 'text-phos' : 'text-amber'}">${craftLine(world, c)}</span>` : ''}</span>
          <span class="ml-auto text-[10px] text-phos-dim">${picked === 0 && going.length ? 'Nobody picked: the fittest of the rest go' : ''}</span>
        </div>
        ${this.cabin(world, c, true)}
        ${short.length ? `<p class="m-0 text-[10px] text-alert">Short at take-off, as things stand: ${short.join(', ')}. What is short stays behind.</p>` : ''}
        ${c ? '' : dim('Lease a Heron on the Hangar tab. Until one comes, a squad and a hold are made up for it.')}
      </div>`;
    };
    // the one picked first, then the others, a line each
    const order = transports.length ? [chosen, ...transports.filter((c) => c !== chosen)] : [undefined];
    this.fill('transports', `${head('Transports', `<span class="text-phos-dim">${transports.length > 1 ? 'Press a name to pick the one the ◆ fills' : ''}</span>`)}
      <div class="flex flex-col items-start gap-1.5">${order.map(card).join('')}</div>
      ${dim('Each transport flies its own squad. Press a place in a hold to load spare gear, which the squad finds on the landing zone, or a heavy weapon platform, which takes four seats as well. What is loaded is spoken for, drawn from the shelves at take-off, and what is left on the landing zone comes home.')}`);

    // a place in the hold picked: what can go in it, at the top of the panel on the right
    const entries = holdEntries(world, chosen);
    const holdSize = roomIn(world, chosen).hold;
    if (this.holdSlot !== null && this.holdSlot >= Math.max(holdSize, entries.length)) this.holdSlot = null;
    let holdChooser = '';
    if (this.holdSlot !== null) {
      const now = entries[this.holdSlot];
      const kinds = ALL_KINDS.filter((k) => k !== 'body' && !cannotIssue(world, k) && (GEAR[k].issue || stockOf(world, k) > 0 || k === now));
      // the platforms first, like anything else that goes in the hold, but with four seats each as well
      const platforms = (['cannon', 'rockets'] as const).filter((p) => stockOf(world, PLATFORM_ITEM[p]) > 0 || now === `platform:${p}`).map((p) => {
        const key = `platform:${p}`;
        const spare = Math.max(0, free(world, PLATFORM_ITEM[p])) + (now === key ? 1 : 0);
        return `<button class="btn !justify-start !gap-2 !py-1 text-left normal-case tracking-normal" data-act="holdPut" data-arg="${key}" aria-pressed="${now === key}"${spare < 1 ? ' disabled title="None free on the shelves"' : ''}>
          ${this.holdCell(key)}<span class="flex-1">${holdName(key)} <span class="text-phos-dim">· takes four seats as well</span></span><span class="text-phos-dim">${spare} free</span></button>`;
      }).join('');
      holdChooser = `<div class="bevel-in flex flex-col gap-1 p-2">
        <div class="flex items-center gap-2"><p class="m-0 flex-1 text-[10px] uppercase tracking-widest text-phos-dim">${chosen?.name ?? 'The transport'}, place ${this.holdSlot + 1} in the hold: ${now ? `${holdName(now).toLowerCase()}, to change or take out` : 'what to load in it'}</p>
          ${button('Done', 'holdSlot', `${chosen?.id ?? 0}:${this.holdSlot}`, { cls: '!px-2 !py-0.5' })}</div>
        ${now ? `<button class="btn !justify-start !gap-2 !py-1 text-left normal-case tracking-normal" data-act="holdPut" data-arg="empty">${this.thumbCell(null)}<span class="flex-1">Take it out</span></button>` : ''}
        ${platforms}
        ${kinds.map((k) => {
          const spare = Math.max(0, free(world, k)) + (k === now ? 1 : 0);
          const off = !GEAR[k].issue && spare < 1;
          return `<button class="btn !justify-start !gap-2 !py-1 text-left normal-case tracking-normal" data-act="holdPut" data-arg="${k}" aria-pressed="${k === now}"${off ? ' disabled title="None free on the shelves"' : ''}>
            ${this.thumbCell(k)}<span class="flex-1">${GEAR[k].name}</span><span class="text-phos-dim">${GEAR[k].issue ? 'issue' : `${spare} free`}</span></button>`;
        }).join('')}
      </div>`;
    }

    const s = alive.find((x) => x.id === this.soldierId);
    if (!s) return this.fill('soldier', holdChooser || dim('Nobody is selected.'));
    const stat = (label: string, value: number, top: number): string => `
      <div class="flex items-center gap-2"><span class="w-24 text-phos-dim">${label}</span><span class="w-7 text-right tabular-nums">${value}</span><span class="flex-1">${meter(value / top, 'bg-phos')}</span></div>`;
    const armed = this.armed === `discharge ${s.id}`;
    const hurt = s.health < s.stats.health;
    const shortHere = shortages(world).get(s.id);
    const slotButton = (key: string, label: string, entry: KitSlot | null): string => `
      <div class="flex items-center gap-2"><span class="w-16 shrink-0 text-[10px] text-phos-dim">${label}</span>
        <button class="btn min-w-0 flex-1 !justify-start !py-1 text-left normal-case tracking-normal ${shortHere?.has(key) ? '!text-alert' : ''}" data-act="slot" data-arg="${key}" aria-pressed="${this.slot === key}"
          ${shortHere?.has(key) ? 'title="Short: not enough of it on the shelves. Buy or make more, or choose something else."' : ''}>
          ${this.thumbCell(entry?.kind ?? null, shortHere?.has(key) ?? false)}
          ${entry ? `${GEAR[entry.kind].name}${entry.clip ? ` <span class="text-phos-dim">· ${GEAR[entry.clip].short}</span>` : ''}${shortHere?.has(key) ? ' · short' : ''}` : '<span class="text-phos-dim">empty</span>'}</button></div>`;
    const slots = [
      slotButton('hand:0', 'Right', s.kit.hands[0]),
      slotButton('hand:1', 'Left', s.kit.hands[1]),
      ...s.kit.belt.map((e, n) => slotButton(`belt:${n}`, `Belt ${n + 1}`, e)),
      ...(s.kit.belt.length < BELT_SIZE ? [slotButton(`belt:${s.kit.belt.length}`, `Belt ${s.kit.belt.length + 1}`, null)] : []),
      ...s.kit.pack.map((e, n) => slotButton(`pack:${n}`, `Pack ${n + 1}`, e)),
      ...(s.kit.pack.length < PACK_SIZE ? [slotButton(`pack:${s.kit.pack.length}`, `Pack ${s.kit.pack.length + 1}`, null)] : []),
    ].join('');

    let chooser = '';
    if (this.slot) {
      const belt = this.slot.startsWith('belt');
      const options: { arg: string; label: string; stock: string; off?: boolean; kind?: ItemKind }[] = [{ arg: 'empty', label: 'Nothing', stock: '' }];
      // what is free on the shelves, counting what is in this place now as free
      const [at, n] = this.slot.split(':');
      const now = at === 'hand' ? s.kit.hands[Number(n)] : (at === 'belt' ? s.kit.belt : s.kit.pack)[Number(n)];
      const spare = (item: ItemKind): number => free(world, item) + (now?.kind === item ? 1 : 0) + (now?.clip === item ? 1 : 0);
      const count = (item: ItemKind): string => (GEAR[item].issue ? 'issue' : `${Math.max(0, spare(item))} free`);
      for (const k of ALL_KINDS) {
        if (k === 'body' || cannotIssue(world, k) || (belt && !GEAR[k].small)) continue;
        const gun = GEAR[k].gun;
        if (gun && gun.clips.length > 0) {
          for (const clip of gun.clips) {
            if (cannotIssue(world, clip)) continue;
            options.push({
              kind: k, arg: `${k}:${clip}`, label: `${GEAR[k].name}, loaded${gun.clips.length > 1 ? ` with ${GEAR[clip].short}` : ''}`, stock: `${count(k)} · clips ${count(clip)}`,
              off: (!GEAR[k].issue && spare(k) < 1) || (!GEAR[clip].issue && spare(clip) < 1),
            });
          }
        } else options.push({ kind: k, arg: k, label: GEAR[k].name, stock: count(k), off: !GEAR[k].issue && spare(k) < 1 });
      }
      chooser = `<div class="bevel-in flex flex-col gap-1 p-2">
        <p class="m-0 text-[10px] uppercase tracking-widest text-phos-dim">${belt ? 'Small things only on the belt' : 'Choose'}: what goes in a kit is spoken for, and nobody else can have it</p>
        ${options.map((o) => `<button class="btn !justify-start !gap-2 !py-1 text-left normal-case tracking-normal" data-act="kit" data-arg="${o.arg}"${o.off ? ' disabled title="None free on the shelves"' : ''}>${this.thumbCell(o.kind ?? null)}<span class="flex-1">${o.label}</span><span class="text-phos-dim">${o.stock}</span></button>`).join('')}
      </div>`;
    }

    const flies = transportOf(world, s);
    const fitIn = Math.ceil((s.stats.health - s.health) / 4);
    const colour = s.color ?? s.id;
    const preview = this.pictures.operative(colour, figureOf(s));
    this.fill('soldier', `
      ${holdChooser}
      <div class="flex items-start gap-2">
        <div class="flex-1">
          ${this.renaming === String(s.id) ? renameForm(s.name, String(s.id))
            : `<p class="m-0 uppercase tracking-widest text-ice">${badge(s.rank)} ${s.rank} ${s.name}</p>`}
          ${dim(`${s.investigator ? 'Investigator. ' : ''}${plural(s.missions, 'mission')}, ${plural(s.kills, 'kill')}. ${hurt ? `Wounded: ${s.health} of ${s.stats.health}, fit in ${plural(fitIn, 'day')}. They can go, as they are.` : 'Fit.'}
            ${s.squad ? `Flies in the ${flies?.name ?? 'transport, when one comes'}.` : 'Not on a squad.'}`)}
        </div>
        ${this.renaming === String(s.id) ? '' : `${button('Rename', 'renameStart', s.id, { cls: '!px-2' })}${button('‹', 'prevSoldier', '', { cls: '!px-2' })}${button('›', 'nextSoldier', '', { cls: '!px-2' })}`}
      </div>
      <div class="flex gap-3">
        <div class="flex w-28 shrink-0 flex-col items-center gap-1.5">
          <div class="bevel-in flex w-full justify-center bg-void px-1 py-2"><img src="${preview.src}" width="${preview.width / 2}" height="${preview.height / 2}" alt="${s.name}, facing you" class="${preview.smooth ? '' : 'pixelated'} block h-auto max-w-full"></div>
          <div class="grid grid-cols-5 gap-1" role="group" aria-label="Their colour, on the roster and on the ground">
            ${ACCENTS.slice(0, COLOURS).map((c, n) => `<button class="swatch" style="background:${c}" data-act="color" data-arg="${n}" aria-pressed="${n === colour % COLOURS}" title="${ACCENT_NAMES[n]}: their colour, on the roster${s.investigator ? ' and the map' : ' and on the ground'}"></button>`).join('')}
          </div>
        </div>
        <div class="flex min-w-0 flex-1 flex-col justify-center gap-0.5">
          ${stat('Time units', s.stats.timeUnits, 80)}${stat('Stamina', s.stats.stamina, 100)}${stat('Health', s.health, 60)}
          ${stat('Bravery', s.stats.bravery, 100)}${stat('Reactions', s.stats.reactions, 100)}${stat('Accuracy', s.stats.accuracy, 120)}
          ${stat('Throwing', s.stats.throwing, 120)}${stat('Strength', s.stats.strength, 70)}
        </div>
      </div>
      <div>${head('Vest')}<div class="flex flex-wrap gap-1 uppercase tracking-widest">
        ${(['field', 'alloy', 'flight'] as const).filter((v) => v !== 'flight' || world.research.done.includes('flight')).map((v) => button(`${VEST_NAMES[v]} · ${VESTS[v].front}`, 'vest', v, {
          on: s.vest === v,
          off: v === 'alloy' && s.vest !== 'alloy' && !world.research.done.includes('alloy') ? 'The laboratories have to understand their alloy first'
            : v !== 'field' && s.vest !== v && free(world, v === 'alloy' ? 'alloyVest' : 'flightSuit') < 1 ? 'None free on the shelves' : null,
        })).join('')}
        </div>${dim(`The number is what it takes off a hit from the front; less from the sides and behind. Free on the shelves: alloy vests ${Math.max(0, free(world, 'alloyVest'))}${world.research.done.includes('flight') ? `, flight suits ${Math.max(0, free(world, 'flightSuit'))}: whoever wears one flies` : ''}.`)}</div>
      ${capacityOf(world).psiSeats > 0 || s.psiKnown ? `<div>${head('Psi', button(s.psiTraining ? 'In the psi lab' : 'Train in the psi lab', 'psiTrain', s.id, {
        on: s.psiTraining === true, cls: '!px-2 !py-0',
        off: cannotTrainPsi(world, s),
      }))}${dim(s.psiKnown
        ? `Strength ${s.stats.psiStrength ?? 0}, skill ${s.stats.psiSkill ?? 0}. With a psi lens in hand, the stronger and the better trained, the likelier a push gets through.`
        : 'How strong their mind is will be known after a month in the psi lab, which also trains it.')}</div>` : ''}
      <div>${head(`Kit${presets.some((p) => p.id === s.role) ? ` · <span class="text-amber">${presets.find((p) => p.id === s.role)!.name}</span>` : ''}`, `<span class="text-phos-dim">carried weight ${kitWeight(s)} · strength ${s.stats.strength}</span>`)}
        <div class="flex flex-col gap-1">${slots}</div>${chooser}
        <div class="mt-1.5">${this.renaming === 'role' ? renameForm('', 'role').replace('aria-label="New name"', 'aria-label="The name of the role" placeholder="Medic, Heavy, Scout…"')
          : button('Keep this kit as a role', 'renameStart', 'role', { cls: '!px-2 uppercase tracking-widest', off: presets.length >= 12 ? 'Twelve roles are kept: forget one first' : null })}</div>
        ${presets.length ? `<div class="mt-1.5 flex flex-wrap items-center gap-1"><span class="text-[10px] uppercase tracking-widest text-phos-dim">Roles kept</span>
          ${presets.map((p) => `<span class="inline-flex items-center gap-1 border border-edge-hi/40 py-0.5 pl-2 ${p.id === s.role ? 'text-amber' : ''}">${p.name}${
            button('×', 'roleDelete', p.id, { cls: '!px-1.5 !py-0.5', tone: this.armed === `roleDelete ${p.id}` ? '!text-alert' : '' })}</span>`).join('')}</div>
          ${dim('Give a role to anyone from the list at the end of their row.')}` : ''}</div>
      <div class="mt-auto flex flex-col gap-1 pt-2">
        <span class="text-[10px] uppercase tracking-widest text-phos-dim">Flies in</span>
        <div class="flex flex-wrap gap-1 uppercase tracking-widest">
          ${transports.map((c) => button(c.name, 'squadIn', `${s.id}:${c.id}`, { on: s.squad && flies?.id === c.id })).join('')}
          ${transports.length ? '' : button('The squad', 'squad', s.id, { on: s.squad })}
          ${button('Stands down', 'squadIn', `${s.id}:0`, { on: !s.squad })}
          <span class="flex-1"></span>
          ${button(armed ? 'Really let them go' : 'Discharge', 'discharge', s.id, { tone: armed ? '!text-alert' : '' })}
        </div>
      </div>`);
  }

  /** The picture of what is in a place in the hold: a piece of gear, or a platform. */
  private holdPicture(entry: string): Picture | null {
    return entry.startsWith('platform:') ? this.pictures.thumb(entry, 28) : this.pictures.thumb(`gear:${entry}`, 28);
  }

  /** What is in a place in the hold, in a small box. */
  private holdCell(entry: string): string {
    const pic = this.holdPicture(entry);
    return `<span class="kit-cell">${pic ? `<img src="${pic.src}" alt="">` : ''}</span>`;
  }

  /** A piece of gear's picture in a small box, or an empty box; red when it is short. */
  private thumbCell(kind: ItemKind | null, short = false): string {
    const pic = kind ? this.pictures.thumb(`gear:${kind}`, 28) : null;
    return `<span class="kit-cell ${kind ? '' : 'empty'} ${short ? 'short' : ''}">${pic ? `<img src="${pic.src}" alt="">` : kind ? GEAR[kind].short.slice(0, 3) : ''}</span>`;
  }

  /** A bar, and how long is left at the rate things are going. */
  private progress(done: number, total: number, rate: number, idle: string): string {
    const left = rate > 0 ? span(((total - done) / rate) * 3_600_000) : null;
    return `<div class="flex items-center gap-2"><span class="flex-1">${meter(done / total, 'bg-ice')}</span>
      <span class="w-40 text-right ${left ? 'text-phos-dim' : 'text-alert'}">${left ? `about ${left} more` : idle}</span></div>`;
  }

  /** The benches of the laboratories or the workshops, one by one: who is at each, and what they are working on, or
   *  that it is empty. Engineers and scientists beyond the benches are counted below them. */
  private benchPanel(world: World, what: StaffKind): string {
    const lab = what === 'scientist';
    const people = crew(world, what);
    const states = benches(world, what);
    const atBench = people.map((p, n) => ({ p, state: states[n]! })).filter((x) => x.state !== 'none')
      .sort((a, b) => Number(b.state === 'on') - Number(a.state === 'on'));
    const posts = postsOf(here(world), what);
    const seats = lab ? capacityOf(world).labSeats : capacityOf(world).workSeats;
    const working = atBench.filter((x) => x.state === 'on').length;
    const bench = (n: number): string => {
      const who = atBench[n];
      const post = who?.p.on ? posts.find((p) => p.key === who.p.on) : undefined;
      // what they work on: a project, or the thing a job makes, with its picture if it has one
      const project = lab && post ? projectById(post.name) : undefined;
      const item = !lab && post ? itemById(post.name) : undefined;
      const title = project?.name ?? item?.name;
      const pic = project ? this.pictures.thumb(`finding:${project.id}`, 28)
        : item ? (item.craft ? this.pictures.thumb(`craft:${item.craft}`, 28) : (ALL_KINDS as readonly string[]).includes(item.id) ? this.pictures.thumb(`gear:${item.id}`, 28) : null)
        : null;
      const tone = title ? '#ffb23f' : who ? '#8dfba0' : '';
      // the bench as drawn: empty, someone at it with nothing to do, or at work in one of three ways, each person
      // always in the same one (by their name)
      const pose = !who ? 0 : !title ? 1 : 2 + ([...who.p.name].reduce((sum, c) => sum + c.charCodeAt(0), 0) % 3);
      const drawn = this.pictures.bench(lab ? 'lab' : 'workshop', pose);
      // without the art, a bench from the side: its top and legs, a flask or a vice on it; whoever works at it behind it
      const tool = lab
        ? '<path d="M8 6h4v3l3 6H5l3-6z" fill="#4a6453"/><rect x="7.5" y="5" width="5" height="1.5" fill="#4a6453"/>'
        : '<rect x="6" y="10" width="7" height="5" fill="#4a6453"/><rect x="8" y="8" width="3" height="2" fill="#4a6453"/>';
      const icon = drawn ? `<img src="${drawn.src}" width="${drawn.width / 2}" height="${drawn.height / 2}" alt="" class="shrink-0">`
        : `<svg width="34" height="26" viewBox="0 0 34 26" aria-hidden="true" class="shrink-0">
        ${who ? `<circle cx="24" cy="5" r="3.2" fill="${tone}"/><rect x="20.5" y="9" width="7" height="7" rx="1.5" fill="${tone}" opacity="0.8"/>` : ''}
        ${tool}
        <rect x="1" y="15" width="32" height="3" fill="${who ? '#5a9469' : '#2c3f34'}"/>
        <rect x="3" y="18" width="2.5" height="8" fill="#2c3f34"/><rect x="28.5" y="18" width="2.5" height="8" fill="#2c3f34"/>
      </svg>`;
      const doing = title ? `${lab ? 'working on' : 'making'} ${title.toLowerCase()}` : `at the bench, with nothing to ${lab ? 'work on' : 'make'}`;
      return `<div class="bevel-in flex min-w-0 items-center gap-2 px-1.5 py-1 ${who ? '' : 'opacity-60'}" title="${who ? `${who.p.name}: ${doing}` : 'Nobody at this bench'}">
        ${icon}
        <span class="flex min-w-0 flex-1 flex-col">
          <span class="truncate text-[10px] text-phos-dim">Bench ${n + 1}</span>
          <span class="truncate ${who ? 'text-ice' : 'text-phos-dim'}">${who ? who.p.name : 'empty'}</span>
          <span class="truncate text-[10px] ${title ? 'text-amber' : 'text-phos-dim'}">${title ?? (who ? `nothing to ${lab ? 'work on' : 'make'}` : '')}</span>
        </span>
        ${pic ? `<span class="kit-cell"><img src="${pic.src}" alt=""></span>` : ''}
      </div>`;
    };
    const idle = here(world).staff[lab ? 'scientists' : 'engineers'] - atBench.length;
    return `${head(lab ? 'Laboratory benches' : 'Workshop benches', `<span class="tabular-nums">${atBench.length}/${seats} manned · ${working} ${lab ? 'at work' : 'making'}</span>`)}
      ${seats ? `<div class="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-1">${Array.from({ length: seats }, (_, n) => bench(n)).join('')}</div>`
        : dim(`No ${lab ? 'laboratory' : 'workshop'}: build one on the Rooms tab.`)}
      ${idle > 0 ? `<p class="m-0 text-alert">${plural(idle, what)} with no bench: build another ${lab ? 'laboratory' : 'workshop'}.</p>` : ''}`;
  }

  /** The scientists or the engineers: how many, at how many benches, hiring and letting go; then each of them by name,
   *  with what they are on and a list to move them to something else; then those on their way. */
  private staffPanel(world: World, what: StaffKind, title: string): string {
    const many = what === 'scientist' ? here(world).staff.scientists : here(world).staff.engineers;
    const work = what === 'scientist' ? atWork(world).scientists : atWork(world).engineers;
    const seats = what === 'scientist' ? capacityOf(world).labSeats : capacityOf(world).workSeats;
    const coming = here(world).arrivals.filter((a) => a.what === what).sort((a, b) => a.time - b.time);
    const people = crew(world, what);
    const state = benches(world, what);
    const posts = postsOf(here(world), what).map((p) => {
      const name = what === 'scientist' ? projectById(p.name)?.name : itemById(p.name)?.name;
      const k = Number(p.key.split('#')[1] ?? 0);
      return { key: p.key, label: `${name ?? p.name}${k > 0 ? ` (${k + 1})` : ''}` };
    });
    const rows = people.map((p, n) => `<div class="flex items-center gap-2">
        <span class="min-w-0 flex-1 truncate ${p.on ? 'text-ice' : ''}">${p.name}</span>
        ${state[n] === 'none' ? `<span class="w-40 text-right text-alert" title="More of them than there are benches: build another ${what === 'scientist' ? 'laboratory' : 'workshop'}">no bench</span>`
          : `<select data-act="staff" data-arg="${what}:${n}" aria-label="What ${p.name} works on"
              class="bevel w-40 shrink-0 cursor-pointer truncate bg-panel px-1 py-0.5 text-[11px] ${p.on ? 'text-amber' : 'text-phos-dim'} outline-none">
              <option value="-"${p.on === null ? ' selected' : ''}>free</option>
              ${posts.map((o) => `<option value="${o.key}"${p.on === o.key ? ' selected' : ''}>${o.label}</option>`).join('')}</select>`}
      </div>`).join('');
    return `${head(title, `<span class="text-ice">${plural(many, what)}</span>`)}
      ${dim(`${work} of them at ${plural(seats, 'bench', 'benches')}${many > seats ? ` <span class="text-alert">(${many - seats} with nowhere to work: build another ${what === 'scientist' ? 'laboratory' : 'workshop'})</span>` : ''}. ${STAFF[what].salary}K a month each.`)}
      <div class="flex flex-wrap gap-1 uppercase tracking-widest">
        ${button(`Hire one · ${money(STAFF[what].cost)}`, 'hire', what)}
        ${button('Let one go', 'release', what, { off: ((why) => (why === 'nobody' ? 'There is nobody to let go' : why))(cannotSpare(here(world), what)) })}
      </div>
      <div class="flex flex-col gap-1">${rows || dim('Nobody.')}</div>
      ${coming.length ? `<div class="flex flex-col gap-0.5 text-phos-dim">${coming.map((a) => `<div class="flex justify-between gap-2"><span>${a.name ?? `A new ${what}`}, on the way</span><span>${span(a.time - world.time)}</span></div>`).join('')}</div>` : ''}
      ${people.some((p) => p.on === null) && posts.length ? dim(`Free: ${people.filter((p) => p.on === null).length}. Pick what each one works on${what === 'scientist' ? ': the more on a project, the sooner it is done.' : '.'}`) : ''}`;
  }

  private showResearch(world: World): void {
    const done = (id: string): boolean => world.research.done.includes(id);
    const active = here(world).research;
    this.fill('labBenches', this.benchPanel(world, 'scientist'));
    this.fill('labStaff', this.staffPanel(world, 'scientist', 'Scientists'));

    const row = (p: (typeof active)[number]): string => {
      const def = projectById(p.id)!;
      const rate = p.scientists;
      return `<div class="flex flex-col gap-1">
        <div class="flex items-center gap-2"><button class="min-w-0 flex-1 cursor-pointer truncate text-left uppercase tracking-widest text-ice" data-act="project" data-arg="${p.id}">${def.name}</button>
          ${button('−', 'scientists', `${p.id}:-1`, { off: p.scientists <= 0 ? 'Nobody on it' : null, cls: '!px-2' })}
          <span class="w-20 text-center tabular-nums" title="Scientists on it">${plural(p.scientists, 'scientist')}</span>
          ${button('+', 'scientists', `${p.id}:1`, { off: freeScientists(world) <= 0 ? 'Nobody free: hire more, or take them off another project' : null, cls: '!px-2' })}
          ${button('×', 'dropProject', p.id, { cls: '!px-2' })}</div>
        <div class="flex items-center gap-2"><span class="w-24 text-phos-dim">Progress</span>
          <span class="${rate === 0 ? 'text-alert' : 'text-amber'}">${progressWord(world, p.id)}</span></div>
      </div>`;
    };
    this.fill('labQueue', `${head('In hand', autoButton(world, 'labs'))}
      ${active.map(row).join('') || dim('Nothing. Pick something that can be started in the tree above.')}
      ${active.length ? dim('How far along a project is cannot be told for sure, only how well it is going: the more scientists on it, the better.') : ''}`);

    // the tree: each project in the state it is in, the lines from what it follows
    type State = 'known' | 'active' | 'elsewhere' | 'open' | 'needs' | 'locked';
    const stateOf = (p: ProjectDef): State => done(p.id) ? 'known' : active.some((a) => a.id === p.id) ? 'active'
      : world.bases.some((b) => b.research.some((a) => a.id === p.id)) ? 'elsewhere' : canResearch(world, p.id) === null ? 'open'
      : p.after.every(done) ? 'needs' : 'locked';
    // a project that cannot be started for what it follows shows the covered card; one that waits only for what it
    // uses up is known well enough to show its own
    const covered = (state: State): boolean => state === 'locked';
    // what is known is told quietly, what can be started loudly
    const TONE: Record<State, [string, string]> = {
      known: ['text-[#5fb6c6]', '#3c8a9a'], active: ['text-amber', '#ffb23f'], elsewhere: ['text-amber', '#a8782f'],
      open: ['text-phos', '#8dfba0'], needs: ['text-phos-dim', '#5a9469'], locked: ['text-[#4b6b55]', '#22342a'],
    };
    const word = (p: ProjectDef, state: State): string => {
      if (state === 'known') return 'Known';
      if (state === 'active') return `In hand · ${progressWord(world, p.id)}`;
      if (state === 'elsewhere') return `In hand at ${world.bases.find((b) => b.research.some((a) => a.id === p.id))?.name ?? 'another base'}`;
      if (state === 'open') return `Can start · ${p.days} scientist-days`;
      if (state === 'needs') return `Needs ${needs(p.uses)}`;
      return `After ${p.after.filter((a) => !done(a)).map((a) => projectById(a)?.name.toLowerCase() ?? a).join(', ')}`;
    };
    const tree = layout(PROJECTS);
    const states = new Map(PROJECTS.map((p) => [p.id, stateOf(p)]));
    if (!this.project || !projectById(this.project)) {
      this.project = active[0]?.id ?? PROJECTS.find((p) => states.get(p.id) === 'open')?.id ?? PROJECTS[0]!.id;
    }
    const lower = (id: string): string => projectById(id)?.name.toLowerCase() ?? id;
    // on its box, in a few words: what it waits for (the full sentence is in its tooltip and the panel beside)
    const brief = (p: ProjectDef, state: State, also: readonly string[]): string => {
      if (state === 'open') return `Can start · ${p.days} days`;
      if (state === 'elsewhere') return `In hand at ${world.bases.find((b) => b.research.some((a) => a.id === p.id))?.name ?? 'another base'}`;
      if (state === 'needs') {
        // only what is short; with more than one, the list alone, to fit
        const short = Object.entries(p.uses).filter(([item, n]) => free(world, item) < n);
        const list = (short.length ? short : Object.entries(p.uses)).map(([item, n]) => SHORT_NEEDS[item]?.(n) ?? NEEDS[item]?.(n) ?? `${n} ${item}`);
        return list.length > 1 ? list.join(', ') : `Needs ${list[0]}`;
      }
      if (state === 'locked') {
        // what it follows from another band is named on the line below
        const waiting = p.after.filter((a) => !done(a) && !also.includes(a));
        return waiting.length ? `After ${waiting.map(lower).join(', ')}` : 'Later';
      }
      return word(p, state);
    };
    // the chain of the project picked: the lines to it and from it drawn brighter, and those from another band shown
    const chosen = (chain: readonly string[]): boolean => chain.includes(this.project!);
    const edges = tree.edges.map((e) => {
      const lit = done(e.from);
      const on = chosen(e.chain);
      const stroke = lit ? (done(e.to) ? (on ? '#7fe9ff' : '#3c8a9a') : (on ? '#8dfba0' : '#5a9469')) : (on ? '#4b6b55' : '#22342a');
      return `<path d="${e.path}" fill="none" stroke="${stroke}" stroke-width="${(lit ? 2 : 1.5) + (on ? 0.5 : 0)}"${e.cross ? ' stroke-dasharray="4 3"' : ''}
        class="${e.cross ? 'cross' : ''}${on ? ' chosen' : ''}" data-in="${e.chain.join(' ')}"/>`;
    }).join('');
    const bands = tree.bands.map((b) => `<div class="pointer-events-none absolute left-0 flex items-center gap-2 text-[10px] uppercase tracking-widest text-phos-dim"
      style="top:${b.y}px;width:${tree.width}px;height:${BAND_HEAD}px"><span>${b.name}</span><span class="h-px flex-1 bg-[#1d2c24]"></span></div>`).join('');
    const nodes = tree.nodes.map((n) => {
      const p = projectById(n.id)!;
      const state = states.get(n.id)!;
      const [tone, colour] = TONE[state];
      // its card, at half the size it was drawn at; while it cannot be started, the card of what is not yet known, and
      // while it waits for what it uses up, its own, dimmed
      const card = this.pictures.card(covered(state) ? 'unknown' : p.id);
      // what it also follows, from another band: named here rather than drawn across the tree
      // two names that end alike are run together: "skitter, warder autopsy"
      const names = n.also.map(lower);
      const last = names[0]?.split(' ').pop() ?? '';
      const shared = names.length > 1 && names.every((name) => name.includes(' ') && name.endsWith(` ${last}`));
      const also = n.also.length ? `<span class="truncate text-[10px]">+ ${n.also.map((a, k) =>
        `<span class="${done(a) ? 'text-[#5fb6c6]' : 'text-[#4b6b55]'}">${shared && k < names.length - 1 ? names[k]!.slice(0, -last.length - 1) : names[k]}</span>`).join(', ')}</span>` : '';
      const ring = state === 'open' ? '0 0 0 1px #8dfba0, 0 0 10px #8dfba066' : '0 0 0 1px #000';
      const tip = `${p.name}: ${word(p, state)}${n.also.length ? `. Also after ${n.also.map(lower).join(', ')}` : ''}`;
      return `<button class="btn !absolute !items-center !justify-start !gap-2 !py-1 ${card ? '!pl-1.5' : '!pl-2.5'} !pr-2.5 text-left normal-case tracking-normal" data-act="project" data-arg="${p.id}"
        data-node="${p.id}" data-in="${n.chain.join(' ')}" aria-pressed="${p.id === this.project}" title="${tip}"
        style="left:${n.x}px;top:${n.y}px;width:${NODE_W}px;height:${NODE_H}px;box-shadow:${ring}, inset 3px 0 0 ${colour}">
        ${card ? `<img src="${card.src}" width="${card.width / 2}" height="${card.height / 2}" alt="" class="shrink-0${state === 'needs' ? ' opacity-50' : ''}">` : ''}
        <span class="flex min-w-0 flex-1 flex-col ${also ? 'gap-0.5' : 'gap-1'}"><span class="truncate ${tone}">${p.name}</span><span class="truncate text-[10px] text-phos-dim">${brief(p, state, n.also)}</span>${also}</span></button>`;
    }).join('');
    const legend = (['known', 'active', 'open', 'needs', 'locked'] as const).map((st) =>
      `<span class="inline-flex items-center gap-1"><span class="inline-block h-2 w-2" style="background:${TONE[st][1]}"></span>${{ known: 'known', active: 'in hand', open: 'can start', needs: 'needs material', locked: 'later' }[st]}</span>`).join('');
    this.fill('labTree', `${head('Technology', `<span class="flex flex-wrap gap-x-3 normal-case tracking-normal">${legend}</span>`)}
      <div class="overflow-x-auto pb-1"><div data-tree class="tech-tree relative" style="width:${tree.width}px;height:${tree.height}px">
        <svg class="pointer-events-none absolute inset-0" width="${tree.width}" height="${tree.height}" aria-hidden="true">${edges}</svg>${bands}${nodes}
      </div></div>`);
    this.focusTree(this.treeFocus);

    // the project picked in the tree
    const p = projectById(this.project)!;
    const state = states.get(p.id)!;
    const opened = opens(p.id);
    const have = (item: string, n: number): string => {
      const spare = Math.max(0, free(world, item));
      return `<span class="${spare >= n ? '' : 'text-alert'}">${NEEDS[item]?.(n) ?? `${n} ${item}`} <span class="text-phos-dim">(${spare} here)</span></span>`;
    };
    // its card, three times the size it was drawn at but from the sheet's own pixels, or while it cannot be started the
    // card of what is not yet known
    const card = this.pictures.cardLarge(covered(state) ? 'unknown' : p.id);
    this.fill('labProject', `${head('Project', `<span class="${TONE[state][0]}">${word(p, state).split(' · ')[0]}</span>`)}
      ${card ? `<div class="bevel-in self-start bg-void p-1"><img src="${card.src}" width="${card.width}" height="${card.height}" alt="" class="${card.smooth ? '' : 'pixelated '}block h-auto max-w-full"></div>` : ''}
      <p class="m-0 uppercase tracking-widest text-ice">${p.name}</p>
      <div class="flex flex-col gap-0.5">
        <div class="flex gap-2"><span class="w-24 shrink-0 text-phos-dim">${state === 'known' ? 'Does' : 'Will do'}</span><span>${p.effect}</span></div>
        <div class="flex gap-2"><span class="w-24 shrink-0 text-phos-dim">Work</span><span>${p.days} scientist-days: ${p.days} for one, ${Math.ceil(p.days / 10)} for ten</span></div>
        <div class="flex gap-2"><span class="w-24 shrink-0 text-phos-dim">Uses up</span><span>${Object.keys(p.uses).length ? Object.entries(p.uses).map(([item, n]) => have(item, n)).join(', ') : 'nothing'}</span></div>
        <div class="flex gap-2"><span class="w-24 shrink-0 text-phos-dim">After</span><span>${p.after.length ? p.after.map((a) => `<span class="${done(a) ? 'text-ice' : 'text-alert'}">${projectById(a)?.name ?? a}${done(a) ? ' ✓' : ''}</span>`).join(', ') : 'nothing: it can be started from the first'}</span></div>
        <div class="flex gap-2"><span class="w-24 shrink-0 text-phos-dim">Opens</span><span>${[...opened.things, ...opened.projects.map((n) => `${n} (project)`)].join(', ') || 'nothing more, but it is worth knowing'}</span></div>
      </div>
      <blockquote class="m-0 flex flex-col gap-1 border-l-2 border-phos-dim pl-2 leading-relaxed"><p class="m-0 italic text-phos-dim">“${p.note}”</p><footer class="text-[0.85em] uppercase tracking-widest text-phos-dim">${HEAD_OF_RESEARCH}</footer></blockquote>
      ${state === 'known' ? `<p class="m-0 leading-relaxed"><span class="uppercase tracking-widest text-ice">Found</span> ${p.finding}</p>` : ''}
      ${state === 'open' ? `<div>${button('Start it', 'startProject', p.id, { tone: 'btn-go', cls: 'uppercase tracking-widest', off: world.quick ? (atWork(world).scientists <= 0 ? 'Nobody at a bench' : null) : freeScientists(world) <= 0 ? 'Nobody free to put on it' : null })}</div>
        ${dim(world.quick ? 'Every scientist at a bench goes on it, and what it uses up comes off the shelves now. Projects in hand keep the work done on them.'
          : `Every scientist who is free goes on it, and what it uses up comes off the shelves now. ${plural(freeScientists(world), 'scientist')} free.`)}` : ''}
      ${state === 'needs' ? dim('What the squads bring home is what the laboratories have to work on: their alloy, their power sources, their dead, and the living.') : ''}`);
  }

  /** The workshop: what is on its benches, and its engineers; and everything the base keeps, makes or buys in, a line
   *  each: how many are on the shelves (free, and spoken for), how many are on their way, and making, buying and
   *  selling them. */
  private showWorkshop(world: World): void {
    const jobs = here(world).jobs;
    this.ref('shopAuto').classList.toggle('!hidden', !world.quick);
    this.fill('shopAuto', head('Restocking', autoButton(world, 'shelves')) + dim(`Buys in what the kits, the holds and the fighters are short of, and never takes the funds below ${money(FLOAT)}.`));
    this.fill('shopStaff', this.staffPanel(world, 'engineer', 'Engineers'));

    this.fill('shopQueue', `${head('In hand')}
      ${jobs.map((job, n) => {
        const item = itemById(job.id);
        if (!item) return '';
        const left = job.engineers > 0 ? span((((job.quantity - job.made) * item.hours - job.progress) / job.engineers) * 3_600_000) : null;
        const waiting = !job.paid && job.engineers > 0 && (world.funds < item.cost || Object.entries(item.uses).some(([k, v]) => free(world, k) < v));
        return `<div class="flex flex-col gap-1">
          <div class="flex flex-wrap items-center gap-2"><span class="flex-1 uppercase tracking-widest text-ice">${item.name}</span>
            <span class="tabular-nums" title="Made, of how many">${job.made}/${job.quantity}</span>
            ${button('−', 'quantity', `${n}:-1`, { off: job.quantity <= job.made + 1 ? 'No fewer than the one in hand' : null, cls: '!px-2' })}
            ${button('+', 'quantity', `${n}:1`, { cls: '!px-2' })}
            ${button('×', 'dropJob', n, { cls: '!px-2' })}</div>
          <div class="flex flex-wrap items-center gap-2"><span class="w-24 text-phos-dim">Engineers</span>
            ${button('−', 'engineers', `${n}:-1`, { off: job.engineers <= 0 ? 'Nobody on it' : null, cls: '!px-2' })}
            <span class="w-8 text-center tabular-nums">${job.engineers}</span>
            ${button('+', 'engineers', `${n}:1`, { off: freeEngineers(world) <= 0 ? 'Nobody free' : null, cls: '!px-2' })}
            <span class="flex-1 text-right ${waiting || !left ? 'text-alert' : 'text-phos-dim'}">${waiting ? 'waiting for money or materials' : left ? `about ${left} for the rest` : 'nobody on it'}</span></div>
          ${this.progress(job.progress, item.hours, job.engineers, '')}
        </div>`;
      }).join('') || dim('Nothing. The lathes are still. Make something from the list.')}
      ${jobs.length ? dim('Each one is paid for, money and materials, when work on it begins; a job waits when it cannot be.') : ''}`);

    this.fill('shopBenches', this.benchPanel(world, 'engineer'));
    const capacity = capacityOf(world);

    // everything there is to keep, make or buy, in tabs; what is not known of yet is left out
    const spoken = claimed(world);
    const done = (id?: string): boolean => !id || world.research.done.includes(id);
    const known = (id: string): boolean => {
      const make = itemById(id);
      if (make) return done(make.after);
      const gear = GEAR[id as ItemKind];
      if (gear && gear.after !== 'never') return done(gear.after);
      return done(AIR_WEAPONS[id as AirWeaponId]?.after);
    };
    const rounds = Object.values(AIR_WEAPONS).flatMap((w) => (w.roundsItem ? [w.roundsItem] : []));
    const tabs: [string, string, string[]][] = [
      ['gear', 'Personal gear', ALL_KINDS.filter((k) => k !== 'body' && !GEAR[k].issue && GEAR[k].after !== 'never')],
      ['armour', 'Armour', ['alloyVest', 'flightSuit']],
      ['air', 'Aircraft and their weapons', [...ITEMS.filter((i) => i.craft).map((i) => i.id), ...Object.keys(AIR_WEAPONS), ...rounds]],
      ['platforms', 'Heavy weapon platforms', ['cannonPlatform', 'rocketPlatform', 'platformShell', 'platformRocket']],
      ['salvage', 'Brought home', ['alloys', 'cores', 'skitter', 'warder', 'drifter', 'liveSkitter', 'liveWarder', 'liveDrifter']],
    ];
    const listed = new Set(tabs.flatMap(([, , ids]) => ids));
    const others = Object.keys(here(world).stores).filter((id) => !listed.has(id) && (here(world).stores[id] ?? 0) > 0);
    tabs.at(-1)![2].push(...others);
    if (!tabs.some(([key]) => key === this.shopTab)) this.shopTab = 'gear';
    // what is on its way: bought, sent, or still to be made, and how near the next of them is
    const HOUR_MS = 3_600_000;
    const coming = (id: string): { n: number; share: number; left: number } | null => {
      let n = 0;
      let next: { share: number; left: number } | null = null;
      const consider = (share: number, left: number): void => {
        if (!next || left < next.left) next = { share: Math.max(0, Math.min(1, share)), left };
      };
      for (const a of here(world).arrivals) {
        if (a.what !== 'goods' || a.item !== id) continue;
        n += a.count ?? 1;
        const from = a.from ?? a.time - 48 * HOUR_MS;
        consider((world.time - from) / Math.max(1, a.time - from), a.time - world.time);
      }
      for (const j of jobs) {
        if (j.id !== id) continue;
        const item = itemById(j.id)!;
        n += j.quantity - j.made;
        consider(j.progress / item.hours, j.engineers > 0 ? ((item.hours - j.progress) / j.engineers) * HOUR_MS : Infinity);
      }
      return n > 0 ? { n, ...next! } : null;
    };
    // on a small screen, two rows for each: what it is and how many, then its buttons
    const COLS = 'max-sm:grid-cols-[30px_1fr_1fr_1fr] max-sm:gap-y-1 sm:grid-cols-[30px_minmax(9rem,1fr)_3.5rem_9.5rem_6.5rem_6.5rem_7rem]';
    const small = '!w-full !px-1 !py-1 text-[10px]';
    const line = (id: string): string => {
      const make = itemById(id);
      const goods = GOODS[id];
      const have = here(world).stores[id] ?? 0;
      const kept = Math.min(have, spoken[id] ?? 0);
      const soon = coming(id);
      if (!known(id) && have <= 0 && !soon) return '';
      if (have <= 0 && !soon && !goods && !make) return '';
      const gear = (ALL_KINDS as readonly string[]).includes(id);
      const platform = id === 'cannonPlatform' ? 'cannon' : id === 'rocketPlatform' ? 'rockets' : null;
      const roundsOf = Object.values(AIR_WEAPONS).some((w) => w.roundsItem === id);
      const pic = gear ? this.pictures.thumb(`gear:${id}`, 28) : id in AIR_WEAPONS ? this.pictures.thumb(`air:${id}`, 28) : roundsOf ? this.pictures.thumb(`rounds:${id}`, 28) : make?.craft ? this.pictures.thumb(`craft:${make.craft}`, 28)
        : platform ? this.pictures.thumb(`platform:${platform}`, 28) : null;
      const name = STORE_NAMES[id] ?? make?.name ?? goods?.name ?? id;
      const about = make?.text ?? (gear ? GEAR[id as ItemKind].text : '');
      const pack = packOf(id);
      const value = SALE[id];
      const madeOf = make && known(id) ? `${make.hours} engineer-hours${Object.keys(make.uses).length ? `, ${needs(make.uses)}` : ''}` : '';
      const sellCell = value !== undefined && have > 0
        ? button(`Sell${pack > 1 ? ` ${pack}` : ''} · ${money(value)}`, 'sell', id, { off: have - kept < pack ? (have >= pack ? 'Spoken for: in kits, in the hold or loaded' : 'Not enough of it') : null, cls: small })
        : '';
      const buyCell = goods ? button(`Buy${goods.count > 1 ? ` ${goods.count}` : ''} · ${money(goods.price)}`, 'buy', id, { off: world.funds < goods.price ? 'Not enough money' : null, cls: small }) : '';
      const makeCell = make && known(id) ? button(`Make · ${money(make.cost)}`, 'startJob', id, { off: canMake(world, id), cls: `${small} btn-go` }) : '';
      const comingCell = soon
        ? `<span class="flex flex-col gap-0.5" title="${soon.n} on the way: the next ${Number.isFinite(soon.left) ? `in ${span(soon.left)}` : 'when an engineer is put on it'}">
            ${meter(soon.share, Number.isFinite(soon.left) ? 'bg-ice' : 'bg-alert')}
            <span class="flex justify-between text-[10px] tabular-nums text-phos-dim"><span>+${soon.n}</span><span>${Number.isFinite(soon.left) ? span(soon.left) : 'nobody on it'}</span></span></span>`
        : '';
      return `<div class="shop-line grid ${COLS} cursor-pointer items-center gap-x-2 border-b border-edge-hi/20 px-1 py-1" data-act="shopItem" data-arg="${id}" aria-pressed="${id === this.shopItem}">
        <span class="kit-cell ${pic ? '' : 'empty'}">${pic ? `<img src="${pic.src}" alt="">` : ''}</span>
        <span class="min-w-0 max-sm:col-span-2" title="${about}"><span class="block truncate">${name}</span>${madeOf ? `<span class="block truncate text-[10px] text-phos-dim">${madeOf}</span>` : ''}</span>
        <span class="text-right tabular-nums" title="${kept ? `${kept} more spoken for: in kits, in the hold or loaded` : 'On the shelves'}">${have - kept}${kept ? `<span class="text-phos-dim">+${kept}</span>` : ''}</span>
        <span class="${comingCell ? '' : 'max-sm:hidden'} max-sm:order-last max-sm:col-span-3 max-sm:col-start-2">${comingCell}</span>
        <span class="max-sm:col-start-2">${sellCell}</span><span>${buyCell}</span><span>${makeCell}</span>
      </div>`;
    };
    const [, , ids] = tabs.find(([key]) => key === this.shopTab)!;
    // the line picked has to be one on show; with none picked, the first
    const shown = ids.filter((id) => line(id) !== '');
    if (!this.shopItem || !shown.includes(this.shopItem)) this.shopItem = shown[0] ?? null;
    const lines = ids.map(line).join('');
    this.fill('shopItem', this.shopPanel(world, this.shopItem, coming));
    this.fill('shopStock', `
      <div class="flex flex-wrap items-center gap-1">
        ${tabs.map(([key, label]) => button(label, 'shopTab', key, { on: key === this.shopTab, cls: '!px-2 !py-1.5' })).join('')}
        <span class="ml-auto flex items-center gap-2 text-[10px] uppercase tracking-widest text-phos-dim">Shelves
          <span class="tabular-nums ${shelved(world) >= capacity.shelves ? 'text-amber' : 'text-phos'}">${shelved(world)}/${capacity.shelves}</span>
          <span class="w-24">${meter(capacity.shelves ? shelved(world) / capacity.shelves : 0, 'bg-phos')}</span></span>
      </div>
      <div class="overflow-x-auto"><div class="sm:min-w-[46rem]">
        <div class="hidden ${COLS} items-end sm:grid gap-x-2 border-b border-edge-hi/40 pt-2 pb-1 text-[10px] uppercase tracking-widest text-phos-dim">
          <span></span><span></span><span class="text-right">Here</span><span>Coming</span><span class="text-center">Sell</span><span class="text-center">Buy</span><span class="text-center">Make</span>
        </div>
        ${lines || `<p class="m-0 py-2 text-phos-dim">Nothing here yet. ${this.shopTab === 'salvage' ? 'What the squads bring home from a site comes here.' : 'More comes with research.'}</p>`}
      </div></div>
      ${dim('Here: free on the shelves, and + what is spoken for (in kits, in the hold, loaded), which cannot be sold. Coming: bought or sent, arriving in a day or two, or still to be made; the bar is how near the next one is.')}`);
  }

  /** The panel for the line picked in the workshop's list: what it looks like, what it is, its figures, and what it costs
   *  to buy, to sell and to make, and how long that takes. */
  private shopPanel(world: World, id: string | null, coming: (id: string) => { n: number; left: number } | null): string {
    if (!id) return `${head('Item')}${dim('Nothing listed here yet. Pick a line of the list to see it.')}`;
    const make = itemById(id);
    const goods = GOODS[id];
    const value = SALE[id];
    const gear = (ALL_KINDS as readonly string[]).includes(id);
    const air = id in AIR_WEAPONS;
    const rounds = Object.entries(AIR_WEAPONS).find(([, w]) => w.roundsItem === id)?.[1];
    const key = gear ? `gear:${id}` : air ? `air:${id}` : rounds ? `rounds:${id}` : make?.craft ? `craft:${make.craft}`
      : id === 'alloyVest' ? 'vest:alloy' : id === 'flightSuit' ? 'vest:flight' : null;
    const platform = id === 'cannonPlatform' ? 'cannon' : id === 'rocketPlatform' ? 'rockets' : null;
    const big = key ? this.pictures.of(key) : null;
    const thumb = !big && platform ? this.pictures.thumb(`platform:${platform}`, 120) : null;
    const pic = big ?? thumb;
    const name = STORE_NAMES[id] ?? make?.name ?? goods?.name ?? id;
    const about = make?.text ?? (gear ? GEAR[id as ItemKind].text : air ? airWeaponText(id as AirWeaponId)
      : rounds ? `What loads a ${rounds.short.toLowerCase()} bay: ${rounds.pack > 1 ? `a pack of ${rounds.pack} rounds fills a bay` : `a bay holds ${rounds.rounds} of them`}.`
      : platform ? 'A heavy weapon on its own mount: it goes in the transport\'s hold, and takes four seats.' : '');
    // what the spec says of cost is given below, for this base, so it is left out of the list
    const spec = (key ? specOf(key) : []).filter(([label]) => !['Bought', 'Made', 'Made from', 'Sells for', 'Known after'].includes(label));
    const have = here(world).stores[id] ?? 0;
    const incoming = coming(id);
    const engineers = Math.max(1, freeEngineers(world));
    const ship = goods ? `${goods.count > 1 ? `${goods.count} in a pack, ` : ''}in the stores in 24 to 47 hours` : null;
    const rows: [string, string][] = [
      ['In stock', `${have}${incoming ? ` · ${incoming.n} on the way` : ''}`],
      ...(goods ? [['Buy', `${money(goods.price)}${goods.count > 1 ? ` for ${goods.count}` : ''}`], ['Shipping', ship!]] as [string, string][] : []),
      ...(value !== undefined ? [['Sell', `${money(value)}${packOf(id) > 1 ? ` for ${packOf(id)}` : ''}`]] as [string, string][] : []),
      ...(make ? [
        ['Build', `${money(make.cost)} an item`],
        ['Work', `${make.hours.toLocaleString('en-US')} engineer-hours: ${span((make.hours / engineers) * 3_600_000)} with ${freeEngineers(world) > 0 ? `${engineers} free engineer${engineers === 1 ? '' : 's'}` : 'one engineer'}`],
        ...(Object.keys(make.uses).length ? [['Uses up', needs(make.uses)]] as [string, string][] : []),
      ] as [string, string][] : []),
    ];
    return `${head('Item')}
      <div class="flex gap-3">
        <div class="bevel-in flex h-28 w-32 shrink-0 items-center justify-center bg-void p-1">${pic ? `<img src="${pic.src}" alt="" class="pixelated block max-h-full max-w-full">` : ''}</div>
        <div class="flex min-w-0 flex-1 flex-col gap-1"><p class="m-0 uppercase tracking-widest text-ice">${name}</p>${about ? dim(about) : ''}</div>
      </div>
      <dl class="m-0 grid grid-cols-[minmax(4.5rem,auto)_1fr] gap-x-3 gap-y-1 border-t border-edge-hi/30 pt-1.5">
        ${rows.map(([label, value]) => `<dt class="text-phos-dim">${label}</dt><dd class="m-0">${value}</dd>`).join('')}
      </dl>
      ${spec.length ? `<dl class="m-0 grid grid-cols-[minmax(4.5rem,auto)_1fr] gap-x-3 gap-y-1 border-t border-edge-hi/30 pt-1.5">
        ${spec.map(([label, value]) => `<dt class="text-phos-dim">${label}</dt><dd class="m-0">${value}</dd>`).join('')}</dl>` : ''}`;
  }

  /** The hangars: a row for each aircraft, with its picture, its state and what it carries; and the one picked, as an
   *  operative is on the Squad tab: what it is, then what is in its weapon bays, or what it takes on a mission. */
  private showHangar(world: World): void {
    const atHome = (status: string): boolean => status === 'ready' || status === 'refuelling' || status === 'rearming' || status === 'repairs';
    const fleet = craftAt(world);
    if (!fleet.some((c) => c.id === this.craftId)) {
      this.craftId = fleet[0]?.id ?? null;
      this.bay = null;
    }
    const capacity = capacityOf(world);
    const hours = (seconds: number): string => `${(seconds / 3600).toFixed(seconds % 3600 ? 1 : 0)} h`;
    // a bay short of rounds, with none of them on the shelves to fill it: "no missiles", or "no rounds" for the cannon
    const bareBay = (craft: (typeof fleet)[number], n: number): string | null => {
      const w = craft.weapons[n] ? AIR_WEAPONS[craft.weapons[n]!] : null;
      if (!w?.roundsItem || (craft.ammo[n] ?? 0) >= w.rounds || (here(world).stores[w.roundsItem] ?? 0) > 0) return null;
      return w.pack > 1 ? 'no rounds' : 'no missiles';
    };
    // the top: each hangar seen from above, as the plan draws it, with what is in it
    this.fill('hangars', hangarsOf(world).map(({ craft, coming }) => {
      if (craft) {
        const def = CRAFT[craft.kind];
        const home = atHome(craft.status);
        const pic = this.pictures.hangar(craft.kind, home);
        return `<button class="btn !flex !h-auto w-44 !flex-col !items-stretch !gap-1 !p-2 text-left normal-case tracking-normal" data-act="craft" data-arg="${craft.id}" aria-pressed="${craft.id === this.craftId}" title="${craft.name}: ${def.role}">
          <span class="bevel-in flex items-center justify-center bg-void p-1"><img src="${pic.src}" alt="" class="pixelated block h-auto w-32"></span>
          <span class="truncate uppercase tracking-widest text-ice">${craft.name}</span>
          <span class="truncate ${craft.status === 'ready' ? 'text-phos' : 'text-amber'}">${craftLine(world, craft)}</span>
          <span class="flex flex-col gap-0.5">${meter(craft.fuel / def.fuel, 'bg-amber')}${meter(craft.hull / def.hull, 'bg-alert')}</span>
        </button>`;
      }
      const pic = this.pictures.hangar(coming && coming.what in CRAFT ? (coming.what as CraftKind) : null, false);
      return `<div class="bevel flex w-44 flex-col gap-1 p-2 text-phos-dim">
        <span class="bevel-in flex items-center justify-center bg-void p-1"><img src="${pic.src}" alt="" class="pixelated block h-auto w-32 opacity-70"></span>
        <span class="uppercase tracking-widest">${coming ? (coming.craft?.name ?? `A ${CRAFT[coming.what as CraftKind]?.name ?? 'craft'}`) : 'Empty'}</span>
        <span>${coming ? `on its way · ${span(coming.time - world.time)}` : 'No aircraft'}</span></div>`;
    }).join('') || dim('There is no hangar here. Build one on the Rooms tab.'));
    this.fill('hangarLease', `
        ${head('Hangars', `<span class="tabular-nums ${fleet.length + craftComing(world) >= capacity.hangars ? 'text-amber' : ''}">${fleet.length + craftComing(world)}/${capacity.hangars}</span>`)}
        ${fleet.length + craftComing(world) < capacity.hangars ? `<div class="flex flex-wrap gap-1">
          ${(['kestrel', 'heron'] as const).map((kind) => button(`Lease a ${CRAFT[kind].name} · ${money(CRAFT[kind].monthly)} a month`, 'order', kind, { off: world.funds < DELIVERY ? 'Not enough money' : null })).join('')}
          </div>${dim(`A leased aircraft is here in five days, for ${money(DELIVERY)} to bring it. The workshop can build others, once it is known how.`)}`
          : dim('Every hangar is taken. Build another on the Rooms tab to keep more aircraft here.')}`);

    const craft = fleet.find((c) => c.id === this.craftId);
    if (!craft) return this.fill('armoury', dim('No aircraft here.'));
    const def = CRAFT[craft.kind];
    const big = this.pictures.of(`craft:${craft.kind}`);
    const stat = (label: string, value: string, share: number, tone = 'bg-phos'): string => `
      <div class="flex items-center gap-2"><span class="w-16 text-phos-dim">${label}</span><span class="w-20 text-right tabular-nums">${value}</span><span class="flex-1">${meter(share, tone)}</span></div>`;
    // the weapons there are to choose from: those bought in, and those the workshop has learned to make
    const known = (Object.keys(AIR_WEAPONS) as AirWeaponId[]).filter((w) => !AIR_WEAPONS[w].after || world.research.done.includes(AIR_WEAPONS[w].after!));
    const home = atHome(craft.status);
    const weaponPic = (id: string, group: 'air' | 'rounds', size: string): string => {
      const pic = this.pictures.of(`${group}:${id}`);
      return pic ? `<img src="${pic.src}" alt="" class="block h-auto ${size} shrink-0">` : '';
    };
    let equipment: string;
    if (def.bays) {
      if (this.bay !== null && this.bay >= def.bays) this.bay = null;
      const bays = craft.weapons.map((weapon, bay) => {
        const w = weapon ? AIR_WEAPONS[weapon] : null;
        return `<div class="flex items-center gap-2"><span class="w-16 shrink-0 text-[10px] text-phos-dim">Bay ${bay + 1}</span>
          <button class="btn min-w-0 flex-1 !justify-between text-left normal-case tracking-normal" data-act="bay" data-arg="${bay}" aria-pressed="${this.bay === bay}">
            <span class="flex items-center gap-2">${w ? weaponPic(craft.weapons[bay]!, 'air', 'w-16') : ''}<span>${w ? w.name : '<span class="text-phos-dim">empty</span>'}</span></span><span class="text-phos-dim">${w ? `${bareBay(craft, bay) ? `<span class="text-amber">${craft.ammo[bay]}/${w.rounds} · ${bareBay(craft, bay)}</span>` : `${craft.ammo[bay]}/${w.rounds}`} · ${w.range} km` : ''}</span></button></div>`;
      }).join('');
      let chooser = '';
      if (this.bay !== null) {
        const bay = this.bay;
        const now = craft.weapons[bay] ?? null;
        const option = (w: AirWeaponId): string => {
          const weapon = AIR_WEAPONS[w];
          const have = here(world).stores[w] ?? 0;
          const off = now === w ? null : !home ? 'Only at the base' : have <= 0 ? `No ${weapon.name} on the shelves` : null;
          const rounds = weapon.roundsItem ? `rounds ${here(world).stores[weapon.roundsItem] ?? 0}` : 'charged at the base';
          return `<div class="flex items-stretch gap-1">
            <button class="btn min-w-0 flex-1 !flex-col !items-stretch !gap-1 text-left normal-case tracking-normal" data-act="arm" data-arg="${craft.id}:${bay}:${w}" aria-pressed="${now === w}"${off && now !== w ? ` disabled title="${off}"` : ''}>
              <span class="flex items-center gap-2 truncate">${weaponPic(w, 'air', 'w-16')}<span class="truncate">${weapon.name}</span></span>
              <span class="truncate text-[10px] text-phos-dim">${have} on the shelves · ${rounds}</span>
              <span class="truncate text-[10px] text-phos-dim">reach ${weapon.range} km · ${weapon.rounds} a bay</span></button>
            ${weapon.roundsItem ? `<span class="flex w-28 shrink-0 flex-col justify-center gap-1">${button(`Buy · ${money(weapon.price)}`, 'buy', w, { off: world.funds < weapon.price ? 'Not enough money' : null, cls: '!px-1.5 !py-1 text-[10px]' })}${
              button(`${weapon.pack > 1 ? `${weapon.pack} rounds` : 'Missile'} · ${money(weapon.roundPrice)}`, 'buy', weapon.roundsItem, { off: world.funds < weapon.roundPrice ? 'Not enough money' : null, cls: '!px-1.5 !py-1 text-[10px]' })}</span>` : ''}
          </div>`;
        };
        chooser = `<div class="bevel-in flex flex-col gap-1 p-2">
          <p class="m-0 text-[10px] uppercase tracking-widest text-phos-dim">For bay ${bay + 1}: changing it takes half an hour, and the rounds come off the shelves</p>
          ${[...known, ...(now && !known.includes(now) ? [now] : [])].map(option).join('')}
          ${button('Leave it empty', 'arm', `${craft.id}:${bay}:`, { on: now === null, off: now === null ? 'It is empty' : !home ? 'Only at the base' : null, cls: '!justify-start normal-case tracking-normal' })}
        </div>`;
      }
      const beam = known.includes('beamCannon') ? ' The beam cannon reaches 65 km, further than a spire\'s battery, and is charged at the base instead of rearmed.' : '';
      equipment = `${head('Weapon bays', home ? '' : '<span class="text-amber">away from the base</span>')}
        <div class="flex flex-col gap-1">${bays}</div>${chooser}
        ${dim(`The cannon reaches 12 km; the AIM-9X Sidewinder 24, further than a dart's needles; the AIM-120D AMRAAM 42, further than a barge's lances.${beam}`)}`;
    } else {
      // a transport: who flies in it and what is in its hold, as the Squad tab shows it, and who they are by name
      const going = squadFor(world, craft);
      const picked = soldiersAt(world).filter((s) => isAboard(world, s, craft)).length;
      const platforms = loadOf(world, craft).platforms;
      const names = going.map((s) => `<span class="whitespace-nowrap"><span style="color:${ACCENTS[(s.color ?? s.id) % ACCENTS.length]}">■</span> ${s.name.split(' ').pop()}${s.investigator ? ' <span class="text-phos-dim">(inv.)</span>' : ''}</span>`);
      equipment = `${head('Seats and hold', home ? '' : '<span class="text-amber">away from the base</span>')}
        ${this.cabin(world, craft, false)}
        <p class="m-0 text-[11px] leading-relaxed">${names.length ? `${picked === 0 ? '<span class="text-phos-dim">Nobody picked: the fittest go.</span> ' : ''}${names.join(', ')}` : '<span class="text-phos-dim">Nobody to fly in it.</span>'}</p>
        ${dim(`${platforms.length ? `${plural(platforms.length, 'platform')} aboard, a place in the hold and four seats each. ` : ''}Who flies in it, what they carry and what goes in its hold are picked on the Squad tab.`)}
        <div>${button(`Its squad and hold`, 'squadOf', craft.id, { cls: 'uppercase tracking-widest' })}</div>`;
    }
    this.fill('armoury', `
      <div class="flex items-start gap-2">
        <div class="flex-1">
          <p class="m-0 uppercase tracking-widest text-ice">${craft.name} · ${def.role}</p>
          ${dim(`${craftLine(world, craft)}. ${def.leased ? `Leased: ${money(def.monthly)} a month.` : `Built here: ${money(def.monthly)} a month to keep.`}`)}
        </div>
        ${fleet.length > 1 ? `${button('‹', 'prevCraft', '', { cls: '!px-2' })}${button('›', 'nextCraft', '', { cls: '!px-2' })}` : ''}
      </div>
      <div class="grid gap-x-6 gap-y-3 md:grid-cols-2">
        <div class="flex flex-col gap-2">
          <div class="flex gap-3">
            <div class="bevel-in flex w-28 shrink-0 items-center justify-center bg-void p-1">${big ? `<img src="${big.src}" alt="" class="pixelated block h-auto max-w-full">` : ''}</div>
            <div class="flex min-w-0 flex-1 flex-col justify-center gap-0.5">
              ${stat('Speed', `${def.speed.toLocaleString('en-US')} km/h`, def.speed / 6000)}
              ${stat('Fuel', `${hours(craft.fuel)} / ${hours(def.fuel)}`, craft.fuel / def.fuel, 'bg-amber')}
              ${stat('Hull', `${Math.round(craft.hull)}/${def.hull}`, craft.hull / def.hull, 'bg-alert')}
              ${def.bays ? stat('Bays', String(def.bays), def.bays / 2) : `${stat('Seats', String(def.seats), def.seats / 12)}${stat('Hold', String(def.hold), def.hold / 24)}`}
            </div>
          </div>
          ${dim(def.text)}
        </div>
        <div class="flex flex-col gap-1.5">${equipment}</div>
      </div>`);
  }

  /** Transfers: what can be sent from this base to another, and what is on its way here. */
  private showTransfers(world: World): void {
    const from = here(world);
    const others = world.bases.filter((b) => b !== from);
    if (!others.some((b) => b.id === this.sendTo)) this.sendTo = others[0]?.id ?? null;
    const to = others.find((b) => b.id === this.sendTo);
    const coming = from.arrivals.map((a) => {
      const what = a.craft ? a.craft.name : a.soldierId !== undefined ? world.soldiers.find((x) => x.id === a.soldierId)?.name ?? 'An operative'
        : a.what === 'goods' ? `${a.count ?? 1} × ${(STORE_NAMES[a.item ?? ''] ?? a.item ?? '').toLowerCase()}` : a.what === 'soldier' ? (a.investigator ? 'An investigator' : 'A recruit')
        : a.what === 'scientist' ? 'A scientist' : a.what === 'engineer' ? 'An engineer' : `A ${CRAFT[a.what as CraftKind]?.name ?? a.what}`;
      return `<div class="flex justify-between gap-2"><span>${what}</span><span class="text-phos-dim">${span(a.time - world.time)}</span></div>`;
    }).join('');
    this.fill('sendTo', `${head('Send to')}
      ${others.length ? `<div class="flex flex-wrap gap-1">${others.map((b) => button(b.name, 'sendTo', b.id, { on: b.id === this.sendTo })).join('')}</div>` : dim('There is no other base to send anything to. A new one is dug from the map.')}
      ${to ? (() => {
        const t = transferTerms(from, to);
        return dim(`${Math.round(distanceKm(from, to)).toLocaleString('en-US')} km away: ${t.hours} hours on the way. ${money(t.person)} a person, ${money(t.item)} a piece of gear, ${money(t.craft)} an aircraft, which flies itself.`);
      })() : ''}
      <div class="mt-2">${head('On its way here')}${coming || dim('Nothing.')}</div>`);
    if (!to) {
      this.fill('sendList', dim('Nothing to send, and nowhere to send it.'));
      return;
    }
    const row = (label: string, buttons: string): string => `<div class="flex items-center gap-2"><span class="min-w-0 flex-1 truncate">${label}</span>${buttons}</div>`;
    const people = soldiersAt(world).filter((s) => !world.away?.soldierIds.includes(s.id))
      .map((s) => row(`${s.rank} ${s.name}${s.squad ? ' · on the squad' : ''}`, button('Send', 'send', `soldier:${s.id}`, { cls: '!px-2' }))).join('');
    const staff = (['scientist', 'engineer'] as const).map((k) =>
      row(`${k === 'scientist' ? 'Scientists' : 'Engineers'}: ${from.staff[k === 'scientist' ? 'scientists' : 'engineers']}`, button('Send one', 'send', k, { cls: '!px-2' }))).join('');
    const aircraft = craftAt(world).map((c) => row(`${c.name} · ${craftLine(world, c)}`, button('Send', 'send', `craft:${c.id}`, { off: c.status !== 'ready' ? 'Not ready to fly' : null, cls: '!px-2' }))).join('');
    const gear = Object.entries(from.stores).filter(([, n]) => n > 0).map(([item]) => {
      const spare = Math.max(0, free(world, item));
      const off = spare <= 0 ? 'Spoken for: in kits, in the hold or loaded' : null;
      return row(`${STORE_NAMES[item] ?? item} <span class="text-phos-dim">${spare} free</span>`, `${button('1', 'send', `1:${item}`, { off, cls: '!px-2' })}${button('All', 'send', `all:${item}`, { off, cls: '!px-2' })}`);
    }).join('');
    this.fill('sendList', `${head(`Operatives at ${from.name}`)}${people || dim('Nobody.')}
      <div class="mt-2">${head('Staff')}${staff}</div>
      <div class="mt-2">${head('Aircraft')}${aircraft || dim('None.')}</div>
      <div class="mt-2">${head('On the shelves')}${gear || dim('Nothing.')}</div>`);
  }

  /** The archive: what is known about everything there is, as far as it is known, each with its figures; and beside
   *  it, the player's manual, open at the chapter about what is picked. */
  private showArchive(world: World): void {
    const done = (id: string): boolean => world.research.done.includes(id);
    const entries: { key: string; group: string; title: string; text: string; chapter: RegExp }[] = [
      ...(Object.keys(CRAFT) as CraftKind[]).filter((k) => !CRAFT[k].after || done(CRAFT[k].after!)).map((k) => ({
        key: `craft:${k}`, group: 'Aircraft', title: CRAFT[k].name, text: CRAFT[k].text, chapter: /^your aircraft$/,
      })),
      ...(Object.keys(AIR_WEAPONS) as AirWeaponId[]).filter((w) => !AIR_WEAPONS[w].after || done(AIR_WEAPONS[w].after!)).map((w) => ({
        key: `air:${w}`, group: 'Aircraft weapons', title: AIR_WEAPONS[w].name,
        text: airWeaponText(w),
        chapter: /^weapons for the bays$/,
      })),
      ...ALL_KINDS.filter((k) => k !== 'body' && GEAR[k].after !== 'never' && !cannotIssue(world, k)).map((k) => ({
        key: `gear:${k}`, group: 'Gear', title: GEAR[k].name, text: GEAR[k].text,
        chapter: GEAR[k].gun || GEAR[k].ammo ? /^guns$/ : GEAR[k].explosive ? /^things that go off$/ : k === 'medkit' ? /^wounds and armour$/ : k === 'baton' ? /^stun, and taking them alive$/ : k === 'sensor' ? /^the motion sensor$/ : k === 'psiLens' ? /^psionics$/ : /^carrying/,
      })),
      ...(['field', 'alloy', 'flight'] as const).filter((v) => v === 'field' || done(v)).map((v) => ({
        key: `vest:${v}`, group: 'Gear', title: VEST_NAMES[v],
        text: v === 'field' ? 'Standard issue: every operative has one, and it never runs short.' : v === 'alloy' ? 'Cut from their alloy: more than twice what the field vest takes off a hit.' : 'Their alloy, and what keeps a drifter up: whoever wears it flies.',
        chapter: /^wounds and armour$/,
      })),
      ...(Object.keys(FACILITIES) as FacilityKind[]).filter((k) => !FACILITIES[k].after || done(FACILITIES[k].after!)).map((k) => ({
        key: `room:${k}`, group: 'Rooms', title: FACILITIES[k].name, text: FACILITIES[k].text, chapter: /^the rooms tab: building$/,
      })),
      ...HOSTILES.filter((k) => done(k)).map((k) => ({
        key: `hostile:${k}`, group: 'Hostiles', title: `${k[0]!.toUpperCase()}${k.slice(1)}`,
        text: `${projectById(k)!.finding}${done(`${k}Live`) ? ` ${projectById(`${k}Live`)!.finding}` : ''}`, chapter: /^9\. the others, close up$/,
      })),
      ...(Object.keys(INTRUDERS) as IntruderKind[])
        .filter((k) => world.tally.downed + world.tally.escaped + world.tally.won > 0 && monthOf(world.time) - monthOf(world.started) >= COMES_FROM[k]).map((k) => ({
          key: `intruder:${k}`, group: 'Their craft', title: INTRUDERS[k].name, text: CRAFT_WORDS[k], chapter: /^their craft$/,
        })),
      ...world.research.done.map((id) => projectById(id)).filter((p): p is ProjectDef => p !== undefined).map((p) => ({
        key: `finding:${p.id}`, group: 'Findings', title: p.name, text: p.finding, chapter: /^the research tab$/,
      })),
    ];
    const groups = [...new Set(entries.map((e) => e.group))];
    // one section at a time: the section of the entry open, unless another has been picked
    const current = entries.find((e) => e.key === this.entry);
    if (!groups.includes(this.docGroup)) this.docGroup = current?.group ?? groups[0] ?? '';
    this.fill('archiveList', `<div class="flex flex-wrap gap-1">${groups.map((g) =>
      button(g, 'docGroup', g, { on: g === this.docGroup, cls: '!px-2 !py-0.5 normal-case tracking-normal' })).join('')}</div>
      ${entries.filter((e) => e.group === this.docGroup).map((e) =>
      `<button class="btn !justify-start !whitespace-normal text-left !leading-tight normal-case tracking-normal" data-act="entry" data-arg="${e.key}" aria-pressed="${e.key === this.entry}">${e.title}</button>`).join('')}`);
    const open = entries.find((e) => e.key === this.entry && e.group === this.docGroup) ?? entries.find((e) => e.group === this.docGroup) ?? entries[0];
    // what the entry is about, drawn with the game's sprites, if it has a picture (archive.ts); then its figures
    const picture = open && this.pictures.of(open.key);
    const spec = open ? specOf(open.key) : [];
    const chapter = open ? this.chapters.find((h) => open.chapter.test(h.text.toLowerCase())) : undefined;
    this.fill('archiveEntry', open
      ? `<p class="m-0 text-[10px] uppercase tracking-widest text-phos-dim">${open.group}</p><h2 class="m-0 text-base font-normal text-ice">${open.title}</h2>${picture
        ? `<div class="bevel-in max-w-full self-start bg-void p-2"><img src="${picture.src}" width="${picture.width}" height="${picture.height}" alt="" class="pixelated block h-auto max-w-full"></div>`
        : ''}<p class="m-0 max-w-[60ch] leading-relaxed">${open.text}</p>
        ${spec.length ? `<div>${head('Specification')}<dl class="m-0 grid grid-cols-[minmax(6rem,auto)_1fr] gap-x-3 gap-y-1 border-t border-edge-hi/30 pt-1.5">
          ${spec.map(([label, value]) => `<dt class="text-phos-dim">${label}</dt><dd class="m-0">${value}</dd>`).join('')}</dl></div>` : ''}
        ${chapter ? `<p class="m-0 text-phos-dim">In the manual: ${button(chapter.text, 'chapter', chapter.id, { cls: '!px-2 !py-1 normal-case tracking-normal' })}</p>` : ''}`
      : dim('Nothing is known yet.'));
    if (this.manualState === 'none') void this.loadManual();
  }

  /** The manual's headings, once it is loaded: the chapters and their sections, for the list and the archive's links. */
  private chapters: { id: string; text: string; level: number }[] = [];
  private manualState: 'none' | 'loading' | 'ready' = 'none';

  /** Loads the player's manual into the archive the first time it is opened: the text, and its pictures by the
   *  addresses the build gave them. */
  private async loadManual(): Promise<void> {
    this.manualState = 'loading';
    const pane = this.ref('manual');
    pane.innerHTML = '<p class="text-phos-dim">Opening the manual…</p>';
    try {
      const [{ default: source }, { render }] = await Promise.all([import('../../docs/manual.md?raw'), import('./markdown.ts')]);
      const { html, headings } = render(source, { picture: (src) => MANUAL_PICTURES[`../../docs/${src}`] ?? src });
      pane.innerHTML = html;
      // links out of the game open beside it
      for (const a of pane.querySelectorAll<HTMLAnchorElement>('a[href^="http"]')) Object.assign(a, { target: '_blank', rel: 'noopener' });
      const text = (h: string): string => h.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&');
      this.chapters = headings.filter((h) => h.level <= 3 && h.id !== 'contents').map((h) => ({ id: h.id, text: text(h.html), level: h.level }));
      // one page to a chapter: the front matter and the contents together, then each numbered chapter, one at a time
      const sections: { id: string; title: string; el: HTMLElement }[] = [];
      let into: HTMLElement | null = null;
      for (const node of [...pane.childNodes]) {
        const starts = node instanceof HTMLElement && node.tagName === 'H2' && node.id !== 'contents';
        if (!into || starts) {
          into = document.createElement('section');
          into.dataset.chapter = starts ? (node as HTMLElement).id : 'intro';
          pane.insertBefore(into, node);
          sections.push({ id: into.dataset.chapter, title: starts ? text((node as HTMLElement).innerHTML) : 'Intro', el: into });
        }
        into.appendChild(node);
      }
      this.sections = sections;
      this.ref('manualTabs').innerHTML = sections.map((c) =>
        `<button class="btn !px-2 !py-0.5 normal-case tracking-normal" role="tab" data-chapter-tab="${c.id}">${c.title}</button>`).join('');
      this.ref('manualTabs').addEventListener('click', (event) => {
        const tab = (event.target as HTMLElement).closest<HTMLElement>('[data-chapter-tab]');
        if (tab) this.toChapter(tab.dataset.chapterTab!);
      });
      this.showChapter(sections[0]?.id ?? 'intro');
      pane.addEventListener('click', (event) => {
        const a = (event.target as HTMLElement).closest<HTMLAnchorElement>('a[href^="#"]');
        if (!a) return;
        event.preventDefault();
        this.toChapter(decodeURIComponent(a.getAttribute('href')!.slice(1)));
      });
      this.manualState = 'ready';
      this.keys.archiveEntry = '';
      this.refresh();
    } catch {
      this.manualState = 'none';
      pane.innerHTML = '<p class="text-alert">The manual could not be opened.</p>';
    }
  }

  /** The manual's chapters, one page each, and the one on show. */
  private sections: { id: string; title: string; el: HTMLElement }[] = [];

  /** Shows one chapter of the manual and hides the others. */
  private showChapter(id: string): void {
    for (const c of this.sections) c.el.classList.toggle('hidden', c.id !== id);
    this.ref('manualTabs').querySelectorAll<HTMLElement>('[data-chapter-tab]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.chapterTab === id)));
  }

  /** Opens the manual at a chapter or at a heading in one, by its id. */
  private toChapter(id: string): void {
    const pane = this.ref('manual');
    const target = this.sections.find((c) => c.id === id)?.el ?? pane.querySelector<HTMLElement>(`[id="${CSS.escape(id)}"]`);
    if (!target) return;
    const page = target.closest<HTMLElement>('[data-chapter]');
    if (page) this.showChapter(page.dataset.chapter!);
    pane.scrollTo({ top: target === page ? 0 : target.offsetTop - pane.offsetTop - 6 });
  }

  /* ---------- the frame loop ---------- */

  frame(dt: number): void {
    const world = this.world;
    const before = this.time;
    this.time += dt;
    if (!world || !this.open || this.tab !== 'Rooms') return;
    this.view.draw({
      world, time: this.time, hover: this.hover, picked: this.picked, placing: this.placing,
      busy: { lab: here(world).research.some((p) => p.scientists > 0), workshop: here(world).jobs.some((j) => j.engineers > 0) },
    });
    this.radarSound(world, before, this.time);
  }

  /** The radars heard while their rooms are on show, in step with how they are drawn: each time the sweeps come
   *  round, a note and a blip for each contact in reach; the deep radar's pulse each time it runs out. */
  private radarSound(world: World, before: number, now: number): void {
    const base = here(world);
    const radars = base.facilities.filter((f) => f.doneAt === 0 && f.kind in RADAR_KM);
    if (radars.length === 0) return;
    const past = (rate: number, period: number): boolean => Math.floor((now * rate) / period) > Math.floor((before * rate) / period);
    if (past(SWEEP_RATE, Math.PI * 2)) {
      const reach = Math.max(...radars.map((f) => RADAR_KM[f.kind as keyof typeof RADAR_KM]));
      this.sfx.radar(contactsInReach(world, base, reach), radars.some((f) => f.kind !== 'deepRadar'));
    }
    if (radars.some((f) => f.kind === 'deepRadar') && past(PULSE_RATE, 1)) this.sfx.radarPulse();
  }
}
