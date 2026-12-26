/* The panels round the globe: the clock and its controls, the hangars, the contacts, the roster,
 * the log, and the dialogs that stop the clock: an interception, a transport over a site, the
 * report of a mission, the reckoning at the end of a month. */

import { foldHead, foldPress, moreButton } from './fold.ts';
import { isAuto } from '../engine/stewards.ts';
import type { Craft, Dogfight, MonthReport, Site, Stance, World } from '../state/types.ts';
import { costBreakdown } from '../engine/base.ts';
import type { AssaultReport } from '../engine/campaign.ts';
import { closingOf, damageState, isRunning, wantedGap } from '../engine/dogfight.ts';
import { AREAS, isLand, nearestCity, regionAt, regionById, terrainAt } from '../engine/earth.ts';
import { AIR, AIR_WEAPONS, CRAFT, INTRUDERS } from '../engine/fleet.ts';
import { bearing, distanceKm, inDaylight } from '../engine/geo.ts';
import { projectById, unlocks } from '../engine/tech.ts';
import { CUTOFF, SPEED_NAMES, airborne, craftById, fightOf, homeOf, intruderById, ratingParts, siteById, squadFor } from '../engine/world.ts';
import type { Pick } from '../render/globe.ts';
import { type Chart, bindCharts, chartSvg, legendHtml } from './graphs.ts';
import { baseById, here } from '../engine/here.ts';

/** A button was pressed: what it does, and the number that goes with it, if any. */
export type WorldCommand = (action: string, arg: number) => void;

export interface WorldView {
  world: World;
  speed: number;
  selected: Pick | null;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** The clock's settings again, for a screen with no room for words. */
const SHORT_NAMES = ['', '5s', '1m', '5m', '30m', '1h', '1d'];
const pad = (n: number): string => String(n).padStart(2, '0');

export function clockText(time: number): string {
  const d = new Date(time);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()} · ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/** A length of time in words: "3 h 20", "2 days". */
export function span(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  if (minutes >= 48 * 60) return `${Math.round(minutes / 1440)} days`;
  return minutes >= 60 ? `${Math.floor(minutes / 60)} h ${pad(minutes % 60)}` : `${minutes} min`;
}

/** How a site is spoken of: its title, its colour, what the squad will find there, and what it is, in a phrase. */
export function siteWords(site: Site): { title: string; tone: string; line: string; what: string } {
  const craft = INTRUDERS[site.kind].name;
  if (site.cause === 'terror') {
    const city = nearestCity(site)?.name ?? 'a town';
    return { title: `Terror: ${city}`, tone: 'text-alert', line: `They have landed in ${city} to frighten it. People are dying there until someone comes.`, what: `${city}, where they have landed` };
  }
  if (site.cause === 'outpost') {
    return { title: 'Their outpost', tone: 'text-alert', line: 'Dug in under the ground. Its garrison will be waiting in its rooms, and its control room is somewhere at the far end.', what: 'one of their outposts' };
  }
  if (site.cause === 'crash') return { title: `Wreck: ${craft}`, tone: 'text-amber', line: 'Some of its crew will have walked away from it.', what: `the wreck of a ${craft.toLowerCase()}` };
  return { title: `Landing: ${craft}`, tone: 'text-alert', line: 'It is on the ground by choice, with all of its crew.', what: `a landed ${craft.toLowerCase()}` };
}

/** The ground a squad would be put down on, in a word or two. */
const GROUND_WORDS = { farmland: 'farmland', forest: 'forest', jungle: 'jungle', desert: 'desert', snow: 'snow', mountains: 'the mountains', town: 'a town' } as const;

export const money = (thousands: number): string => `${thousands < 0 ? '−' : ''}${Math.abs(thousands).toLocaleString('en-US')}K`;
const whereIs = (p: { lon: number; lat: number }): string => regionAt(p)?.name ?? 'open sea';

/** A dialog's title, laid out as the base's bar: on the left, and, for a dialog that only informs, its Close on the right.
 *  `tone` is the title's colour, and its glow if it has one. */
const titled = (text: string, tone = 'text-sm text-amber', close = false): string =>
  `<div class="flex items-baseline justify-between gap-3"><h2 class="m-0 font-normal ${tone}">${text}</h2>${
    close ? '<button class="btn" data-act="closeDialog">Close</button>' : ''}</div>`;
/** A dialog's buttons, as on every bar: to the right, the amber one, the way on, at the far right. */
const actions = (buttons: string): string => `<div class="flex flex-wrap justify-end gap-2">${buttons}</div>`;

export const meter = (share: number, fill: string): string =>
  `<span class="bevel-in relative block h-1.5"><span class="absolute inset-y-0 left-0 ${fill}" style="width:${Math.max(0, Math.min(100, share * 100))}%"></span></span>`;

const TEMPLATE = `
<div class="absolute inset-0 flex flex-col gap-2 p-2 font-mono text-[11px] uppercase tracking-widest text-phos">
  <header class="bevel pointer-events-auto flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-1.5 max-sm:gap-x-2 max-sm:gap-y-1.5 max-sm:px-2 short:py-1">
    <span class="hidden text-amber sm:inline">Area 1207</span>
    <!-- as in the base's header: the menu, and the archive and manual, beside the title -->
    <span class="flex items-center gap-1">
      <button class="btn" data-act="menu" title="Pause: save, load, settings (Esc)">Menu</button>
      <button class="btn hidden sm:inline-flex" data-act="docs" data-ref="docs" title="Docs: the archive and the player's manual, in the base">Docs</button>
    </span>
    <span data-ref="clock" class="text-ice tabular-nums"></span>
    <span class="extra-sm max-sm:order-1">Funds <b data-ref="funds" class="font-normal text-ice tabular-nums"></b></span>
    <span class="hidden lg:inline short:hidden" title="The score so far, and this month's rating as it stands">Score <b data-ref="score" class="font-normal text-ice tabular-nums"></b></span>
    <!-- every button on the right, as in the base and on the ground: what this screen shows, then the clock -->
    <span class="contents items-center gap-1 sm:ml-auto sm:flex sm:flex-wrap" data-ref="speeds">
      <span class="extra-sm contents gap-1 max-sm:order-1 max-sm:flex max-sm:flex-wrap">
      <button class="btn sm:hidden" data-act="docs">Docs</button>
      <button class="btn" data-act="funding" title="What each region pays, and how that changed last month">Funding</button>
      <button class="btn" data-act="graphs" data-arg="0" title="Month by month: activity, income and the accounts">Graphs</button>
      <button class="btn" data-act="newBase" data-ref="newBase" aria-pressed="false" title="Dig another base: choose where on the globe">New base</button>
      </span>
      <span class="mx-1 hidden h-5 w-px bg-edge-hi sm:block"></span>
      <span class="contents max-sm:order-2 max-sm:flex max-sm:w-full max-sm:gap-1">
      ${SPEED_NAMES.map((name, n) => `<button class="btn max-sm:flex-1 max-sm:!px-1" data-act="speed" data-arg="${n}" title="${n === 0 ? 'Stop the clock (Space)' : `Each second, the clock moves on by ${name} (${n})`}">${
        n === 0 ? '❚❚' : `<span class="max-sm:hidden short:hidden">${name}</span><span class="hidden max-sm:inline short:inline">${SHORT_NAMES[n]}</span>`}</button>`).join('')}
      </span>
      ${moreButton('ml-auto sm:!hidden')}
      <!-- at the far right, and as wide as the base's own way back to the map in the same place: one button that
           takes you down into the base and back up to the map -->
      <button class="btn btn-go w-16" data-act="base" title="Down into the base: build, take people on, research, equip the squad (B)">Base</button>
    </span>
  </header>

  <section data-ref="siting" class="bevel pointer-events-auto mx-auto hidden w-full max-w-xl flex-col gap-1 px-3 py-2 text-center">
    <h2 class="m-0 text-sm font-normal text-amber">Where the base goes</h2>
    <p class="m-0 normal-case leading-relaxed tracking-normal">Click on land. The ring is what its radar would reach: the regions whose cities are inside it
      are where the unit will see them coming. Drag to turn the globe; the wheel zooms.</p>
  </section>

  <div data-ref="panels" class="flex min-h-0 flex-1 items-start justify-between gap-2">
    <aside class="pointer-events-auto flex w-40 flex-col gap-2 sm:w-52">
      <section class="fold bevel px-2 py-1.5 max-sm:py-0.5">
        ${foldHead('Hangars', 'craftReady')}
        <div data-ref="craft" class="fold-body flex flex-col gap-1"></div>
      </section>
      <section data-ref="fightsBox" class="bevel hidden px-2 py-1.5">
        <h2 class="m-0 mb-1 text-[10px] font-normal text-phos-dim">Interceptions put away</h2>
        <div data-ref="fights" class="flex flex-col gap-1"></div>
      </section>
      <section class="bevel px-2 py-1.5 max-sm:hidden short:hidden">
        <h2 class="m-0 mb-1 text-[10px] font-normal text-phos-dim">Roster</h2>
        <div data-ref="roster" class="flex flex-col gap-1 normal-case tracking-normal"></div>
      </section>
    </aside>
    <aside class="pointer-events-auto flex w-52 flex-col gap-2 sm:w-64">
      <section class="bevel px-2 py-1.5">
        <h2 class="m-0 mb-1 text-[10px] font-normal text-phos-dim">On the screens</h2>
        <div data-ref="contacts" class="flex flex-col gap-1"></div>
      </section>
      <section data-ref="detail" class="bevel hidden flex-col gap-2 px-2 py-1.5 normal-case tracking-normal"></section>
    </aside>
  </div>

  <ul data-ref="log" class="pointer-events-none m-0 flex list-none flex-col gap-0.5 p-0 normal-case tracking-normal [text-shadow:0_1px_0_#000,0_0_4px_#000] short:[&>li:nth-last-child(n+3)]:hidden max-sm:[&>li:nth-last-child(n+3)]:hidden"></ul>
  <footer class="max-sm:has-[[data-ref=readout]:empty]:hidden bevel pointer-events-auto p-1.5 short:hidden">
    <div data-ref="readout" class="bevel-in min-h-6 truncate px-2 py-1 normal-case tracking-normal"></div>
  </footer>
</div>

<div data-ref="dialog" class="pointer-events-auto absolute inset-0 z-10 hidden place-items-center overflow-auto bg-void/55 p-3 font-mono text-[11px] uppercase tracking-widest text-phos">
  <div data-ref="dialogBody" class="bevel flex w-full max-w-xl flex-col gap-3 p-4"></div>
</div>`;

export const TONES = { info: 'text-phos', good: 'text-ice', warn: 'text-amber', bad: 'text-alert' } as const;

/** What a squad brought back from a site, in words. */
function recovered(report: AssaultReport): string {
  const [skitters, warders, drifters] = report.bodies;
  const [liveSkitters, liveWarders, liveDrifters] = report.live;
  const parts = [
    report.alloys > 0 ? `${report.alloys} of their alloy` : '',
    report.cores > 0 ? 'a power source' : '',
    skitters > 0 ? `${skitters} dead skitter${skitters === 1 ? '' : 's'}` : '',
    warders > 0 ? `${warders} dead warder${warders === 1 ? '' : 's'}` : '',
    liveSkitters > 0 ? `${liveSkitters} live skitter${liveSkitters === 1 ? '' : 's'}` : '',
    liveWarders > 0 ? `${liveWarders} live warder${liveWarders === 1 ? '' : 's'}` : '',
    drifters > 0 ? `${drifters} dead drifter${drifters === 1 ? '' : 's'}` : '',
    liveDrifters > 0 ? `${liveDrifters} live drifter${liveDrifters === 1 ? '' : 's'}` : '',
    ...report.gear,
  ].filter(Boolean);
  return parts.join(', ') || 'nothing';
}

export function craftLine(world: World, craft: Craft): string {
  if (craft.status === 'ready') return 'Ready';
  if (craft.status === 'refuelling') return `Refuelling: ${span(craft.readyAt - world.time)}`;
  if (craft.status === 'rearming') return `Rearming: ${span(craft.readyAt - world.time)}`;
  if (craft.status === 'repairs') return `Under repair: ${span(craft.readyAt - world.time)}`;
  if (craft.status === 'returning') return 'Returning';
  if (craft.status === 'onStation') return 'Over the site';
  if (craft.status === 'patrol') return 'On patrol';
  const fight = fightOf(world, craft.id);
  if (fight) return fight.minimised ? 'Shadowing a contact' : 'In a fight';
  const target = craft.target;
  if (target?.kind === 'site') return 'Carrying the squad';
  if (target?.kind === 'point') return target.quarry !== undefined ? 'Making for where it was last seen' : 'On its way to patrol';
  const intruder = target ? intruderById(world, target.id) : undefined;
  return intruder ? `After a ${INTRUDERS[intruder.kind].name.toLowerCase()}` : 'Out';
}

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
/** Which way an intruder is heading, in words. */
function heading(intruder: { lon: number; lat: number; route: { lon: number; lat: number }[] }): string {
  const next = intruder.route[0];
  if (!next) return 'circling';
  return COMPASS[Math.round(((bearing(intruder, next) % 360) + 360) % 360 / 45) % 8]!;
}

export class WorldHud {
  private readonly refs: Record<string, HTMLElement> = {};
  private keys: Record<string, string> = {};

  private readonly root: HTMLElement;

  constructor(root: HTMLElement, onCommand: WorldCommand) {
    this.root = root;
    root.innerHTML = TEMPLATE;
    for (const el of root.querySelectorAll<HTMLElement>('[data-ref]')) this.refs[el.dataset.ref!] = el;
    // A button can be drawn again between the press and the release (the fight's, as the gap changes ten times a second):
    // the browser then sends the click to no button at all, or drops it. So a button that is gone when the pointer comes up
    // is answered on the pointer coming up, if it comes up on the button that took its place.
    let pressed: HTMLElement | null = null;
    let answered = false;
    const press = (button: HTMLElement): void => {
      if ((button as HTMLButtonElement).disabled) return;
      (button as HTMLButtonElement).blur();
      if (foldPress(root, button)) return;
      onCommand(button.dataset.act!, Number(button.dataset.arg ?? 0));
    };
    root.addEventListener('pointerdown', (event) => {
      pressed = (event.target as HTMLElement).closest<HTMLElement>('[data-act]');
      answered = false;
    });
    root.addEventListener('pointercancel', () => {
      pressed = null;
    });
    root.addEventListener('pointerup', (event) => {
      const was = pressed;
      if (!was || was.isConnected) return;
      pressed = null;
      const now = (event.target as HTMLElement).closest<HTMLElement>('[data-act]');
      if (now && now.dataset.act === was.dataset.act && now.dataset.arg === was.dataset.arg) {
        answered = true;
        press(now);
      }
    });
    root.addEventListener('click', (event) => {
      if (answered) {
        answered = false;
        return;
      }
      pressed = null;
      const button = (event.target as HTMLElement).closest<HTMLElement>('[data-act]');
      if (button) press(button);
    });
  }

  private ref(name: string): HTMLElement {
    return this.refs[name]!;
  }

  /** Sets a panel's contents, but only if they have changed: rebuilding a button under the pointer loses the click. */
  private fill(name: string, html: string): void {
    if (this.keys[name] === html) return;
    this.keys[name] = html;
    this.ref(name).innerHTML = html;
  }

  update(view: WorldView): void {
    const { world, selected } = view;
    this.ref('clock').textContent = clockText(world.time);
    this.ref('funds').textContent = money(world.funds);
    const rating = ratingParts(world).reduce((sum, p) => sum + p.points, 0);
    this.ref('score').textContent = `${world.score} ${rating >= 0 ? '+' : ''}${rating}`;
    this.ref('speeds').querySelectorAll<HTMLElement>('[data-act=speed]').forEach((button, n) => {
      button.setAttribute('aria-pressed', String(n === view.speed));
    });

    const isOn = (pick: Pick): boolean =>
      selected !== null && selected.kind === pick.kind && selected.id === pick.id;
    const row = (pick: Pick & { id: number }, title: string, line: string, extra = ''): string => `
      <button class="btn !flex-col !items-stretch !gap-1 !px-1.5 !py-1 text-left" data-act="select-${pick.kind}" data-arg="${pick.id}" aria-pressed="${isOn(pick)}">
        <span class="flex justify-between gap-2"><span class="truncate">${title}</span></span>
        <span class="truncate text-[10px] normal-case tracking-normal text-phos-dim">${line}</span>${extra}
      </button>`;

    this.ref('craftReady').textContent = `${world.craft.filter((c) => craftLine(world, c) === 'Ready').length}/${world.craft.length} ready`;
    this.fill('craft', world.craft.map((craft) => {
      const def = CRAFT[craft.kind];
      const bars = `${meter(craft.fuel / def.fuel, 'bg-amber')}${meter(craft.hull / def.hull, 'bg-alert')}`;
      const where = world.bases.length > 1 ? ` · ${homeOf(world, craft).name}` : '';
      return row({ kind: 'craft', id: craft.id }, craft.name, `${craftLine(world, craft)}${where}`, bars);
    }).join('') + world.bases.flatMap((b) => b.arrivals.filter((a) => a.what in CRAFT).map((a) => ({ a, b }))).map(({ a, b }) =>
      `<p class="m-0 px-1 text-[10px] normal-case tracking-normal text-phos-dim">${a.craft?.name ?? CRAFT[a.what as Craft['kind']].name}: ${a.craft ? 'on its way to' : 'on order for'} ${b.name}, ${span(a.time - world.time)}</p>`).join(''));

    const away = world.dogfights.filter((f) => f.minimised && !f.result);
    this.ref('fightsBox').classList.toggle('hidden', away.length === 0);
    this.fill('fights', away.map((f) => {
      const intruder = intruderById(world, f.intruderId);
      const names = f.craft.map((c) => craftById(world, c.id)?.name ?? '').filter(Boolean).join(', ');
      return `<div class="flex items-center gap-1"><span class="min-w-0 flex-1 truncate normal-case tracking-normal">${names} · ${intruder ? INTRUDERS[intruder.kind].name.toLowerCase() : 'contact'} over ${intruder ? whereIs(intruder) : 'open sea'}</span>
        <button class="btn !px-2" data-act="resume" data-arg="${f.intruderId}" title="Back to the fight">Resume</button></div>`;
    }).join(''));

    // those who would go, in any transport: each has its own squad
    const squad = new Set(world.craft.filter((c) => CRAFT[c.kind].seats > 0).flatMap((c) => squadFor(world, c)).map((s) => s.id));
    this.fill('roster', world.soldiers.filter((s) => s.alive).map((s) => `
      <div class="flex items-center gap-2" title="${s.name}: health ${s.health}/${s.stats.health}, ${s.missions} mission${s.missions === 1 ? '' : 's'}, ${s.kills} kill${s.kills === 1 ? '' : 's'}">
        <span class="w-2 ${squad.has(s.id) ? 'text-amber' : 'text-phos-dim'}">${squad.has(s.id) ? '›' : ''}</span>
        <span class="w-20 truncate">${s.name.split(' ').pop()}</span>
        <span class="flex-1">${meter(s.health / s.stats.health, 'bg-alert')}</span>
      </div>`).join(''));

    const contacts = world.intruders.filter((i) => i.detected && i.state !== 'landed');
    const sites = world.sites.filter((s) => s.known);
    this.fill('contacts',
      contacts.map((i) => row({ kind: 'intruder', id: i.id }, `<span class="text-alert">◆</span> ${INTRUDERS[i.kind].name}`,
        `${whereIs(i)} · ${Math.round(distanceKm(here(world), i))} km · heading ${heading(i)}`)).join('') +
      sites.map((s) => row({ kind: 'site', id: s.id }, `<span class="${siteWords(s).tone}">✕</span> ${siteWords(s).title}`,
        `${regionById(s.region)?.name ?? 'open country'} · ${Number.isFinite(s.expires) ? `${span(s.expires - world.time)} left` : 'dug in'}`)).join('') ||
      '<p class="m-0 px-1 text-[10px] normal-case tracking-normal text-phos-dim">Nothing. The radar turns.</p>');

    this.detail(view);

    const tail = world.log.slice(-5);
    this.fill('log', tail.map((d) => `<li class="${TONES[d.tone]}">› ${d.text}</li>`).join(''));
  }

  /** What is selected, in full, and what can be done about it. */
  private detail(view: WorldView): void {
    const { world, selected } = view;
    const el = this.ref('detail');
    let html = '';
    const send = (craft: Craft, label: string): string => {
      const refit = craft.status === 'refuelling' || craft.status === 'rearming' || craft.status === 'repairs';
      const busy = refit ? `${craftLine(world, craft).toLowerCase()}` : craft.status === 'onStation' ? 'over a site' : fightOf(world, craft.id) ? 'in a fight' : '';
      return `<button class="btn" data-act="send" data-arg="${craft.id}" ${busy ? 'disabled' : ''}>${label}${busy ? ` (${busy})` : ''}</button>`;
    };
    if (selected?.kind === 'intruder') {
      const intruder = intruderById(world, selected.id);
      if (intruder?.detected) {
        const def = INTRUDERS[intruder.kind];
        html = `
          <p class="m-0 uppercase tracking-widest text-alert">${def.name}</p>
          <p class="m-0 text-phos-dim">Size: ${def.size}. Altitude: ${intruder.state === 'landed' ? 'on the ground' : def.altitude}. Heading ${heading(intruder)}
            at ${def.speed} km/h, over ${whereIs(intruder)}. Its ${def.weapon.name.toLowerCase()} reaches ${def.weapon.range} km.
            ${damageState(intruder.hull, def.hull) === 'Intact' ? '' : `Hull: ${damageState(intruder.hull, def.hull).toLowerCase()}.`}</p>
          <button class="btn uppercase tracking-widest" data-act="focus" data-arg="${intruder.id}" title="Centre the globe on it, and slow the clock to 5 seconds">Centre · 5 sec</button>
          <div class="flex flex-col gap-1 uppercase tracking-widest">
            ${world.craft.filter((c) => CRAFT[c.kind].bays > 0).map((c) => send(c, `Send ${c.name}`)).join('') || '<span class="text-phos-dim">No fighter</span>'}
          </div>`;
      }
    } else if (selected?.kind === 'site') {
      const site = siteById(world, selected.id);
      if (site?.known) {
        // each transport takes its own squad: one line for each, named by its base where there is more than one
        const transports = world.craft.filter((c) => CRAFT[c.kind].seats > 0);
        const names = (craft?: Craft): string => squadFor(world, craft).map((s) => s.name.split(' ').pop()).join(', ') || 'nobody';
        const several = world.bases.length > 1;
        const squads = transports.length > 1
          ? transports.map((c) => `<p class="m-0 text-phos-dim">In the ${c.name}${several ? ` at ${homeOf(world, c).name}` : ''}: ${names(c)}.</p>`).join('')
          : `<p class="m-0 text-phos-dim">Squad: ${names(transports[0])}.</p>`;
        html = `
          <p class="m-0 uppercase tracking-widest ${siteWords(site).tone}">${siteWords(site).title}</p>
          <p class="m-0 text-phos-dim">${regionById(site.region)?.name ?? 'Open country'}: ${site.cause === 'outpost' ? 'underground' : GROUND_WORDS[site.cause === 'terror' ? 'town' : terrainAt(site)]}, ${site.cause === 'outpost' || inDaylight(site, world.time) ? 'in daylight' : 'in the dark'}.
            ${siteWords(site).line}
            ${Number.isFinite(site.expires) ? `Gone in ${span(site.expires - world.time)}.` : ''}</p>
          ${squads}
          <div class="flex flex-col gap-1 uppercase tracking-widest">
            ${transports.map((c) =>
              c.status === 'onStation' && c.target?.kind === 'site' && c.target.id === site.id
                ? `<button class="btn btn-go" data-act="assault" data-arg="${c.id}">Begin the assault</button>`
                : send(c, `Send ${c.name} with the squad`)).join('') || '<span class="text-phos-dim">No transport</span>'}
          </div>`;
      }
    } else if (selected?.kind === 'craft') {
      const craft = craftById(world, selected.id);
      if (craft) {
        const def = CRAFT[craft.kind];
        const up = airborne(craft);
        const fight = fightOf(world, craft.id);
        const bays = craft.weapons.map((w, n) => (w ? `${AIR_WEAPONS[w].short}: ${craft.ammo[n]}` : 'empty bay')).join(', ');
        html = `
          <p class="m-0 uppercase tracking-widest text-ice">${craft.name} · ${def.role}</p>
          <p class="m-0 text-phos-dim">${craftLine(world, craft)}. Fuel for ${span(craft.fuel * 1000)}, hull ${Math.max(0, Math.round(craft.hull))}/${def.hull}.
            ${bays ? `${bays}.` : ''}</p>
          <div class="flex flex-wrap gap-1 uppercase tracking-widest">
            ${fight && fight.minimised ? `<button class="btn btn-go" data-act="resume" data-arg="${fight.intruderId}">Resume the fight</button>` : ''}
            ${up && !fight && craft.status !== 'patrol' && craft.status !== 'returning' ? `<button class="btn" data-act="patrol" data-arg="${craft.id}" title="Stay here, circling: what it sees, the unit sees">Patrol here</button>` : ''}
            ${up && !fight && craft.status !== 'returning' ? `<button class="btn" data-act="recall" data-arg="${craft.id}">Return</button>` : ''}
          </div>
          ${up && !fight ? '<p class="m-0 text-[10px] text-phos-dim">For a new target, select a contact or a site and send it from there.</p>' : ''}`;
      }
    } else if (selected?.kind === 'base') {
      const base = baseById(world, selected.id);
      if (base) {
        const projects = base.research.map((p) => projectById(p.id)?.name.toLowerCase()).filter(Boolean);
        const people = world.soldiers.filter((s) => s.alive && s.base === base.id).length;
        html = `
          <p class="m-0 uppercase tracking-widest text-phos">${base.name}</p>
          <p class="m-0 text-phos-dim">${regionAt(base)?.name ?? 'Land no region pays for'}. ${base.radar > 0 ? `Radar to ${base.radar.toLocaleString('en-US')} km.` : 'No radar yet.'}
            ${people} operative${people === 1 ? '' : 's'}, ${base.staff.scientists} scientists, ${base.staff.engineers} engineers.
            ${projects.length ? `The laboratories are on ${projects.join(' and ')}.` : 'The laboratories have nothing in hand.'}</p>
          <button class="btn btn-go uppercase tracking-widest" data-act="base" data-arg="${base.id}">Go down into the base</button>`;
      }
    }
    this.fill('detail', html);
    el.classList.toggle('hidden', html === '');
    el.classList.toggle('flex', html !== '');
  }

  readout(text: string): void {
    this.ref('readout').textContent = text;
  }

  /** The map while the base has no place yet: a word on what to do, and nothing else to look at. */
  /** Shows whether the map is waiting for a click to say where a new base goes. */
  setFounding(on: boolean): void {
    this.ref('newBase').setAttribute('aria-pressed', String(on));
  }

  setSiting(on: boolean): void {
    this.ref('siting').classList.toggle('hidden', !on);
    this.ref('siting').classList.toggle('flex', on);
    this.ref('panels').classList.toggle('invisible', on);
    for (const button of this.root.querySelectorAll<HTMLButtonElement>('header [data-act]')) {
      if (button.dataset.act !== 'menu') button.disabled = on;
    }
  }

  /** A place on land has been clicked: what the base would see from there, and its name. */
  showSiting(world: World, at: { lon: number; lat: number }, reach: string[]): void {
    const lat = `${Math.abs(at.lat).toFixed(1)}°${at.lat >= 0 ? 'N' : 'S'}`;
    const lon = `${Math.abs(at.lon).toFixed(1)}°${at.lon >= 0 ? 'E' : 'W'}`;
    this.dialog(`
      ${titled('Build the base here?')}
      <p class="m-0 normal-case tracking-normal">${regionAt(at)?.name ?? 'Land no region pays for'} · ${lat} ${lon}</p>
      <p class="m-0 normal-case leading-relaxed tracking-normal text-phos-dim">${reach.length > 0
        ? `Its radar would reach the cities of ${reach.join(', ')}.`
        : 'Its radar would reach no region\'s cities: what comes down where people live would be seen only from the air.'}</p>
      <label class="flex items-center gap-2">
        <span class="text-phos-dim">Name</span>
        <input data-ref="baseName" maxlength="48" value="${here(world).name.replace(/"/g, '&quot;')}"
          class="bevel-in min-w-0 flex-1 bg-transparent px-2 py-1 font-mono text-[11px] normal-case tracking-normal text-ice outline-none" />
      </label>
      ${actions(`<button class="btn" data-act="closeDialog">Somewhere else</button>
        <button class="btn btn-go" data-act="site">Build it here</button>`)}`);
    this.root.querySelector<HTMLInputElement>('[data-ref=baseName]')?.focus();
  }

  /** A place has been chosen for a new base: what it costs, and its name. */
  showFounding(world: World, at: { lon: number; lat: number }, cost: number, refused: string | null): void {
    const lat = `${Math.abs(at.lat).toFixed(1)}°${at.lat >= 0 ? 'N' : 'S'}`;
    const lon = `${Math.abs(at.lon).toFixed(1)}°${at.lon >= 0 ? 'E' : 'W'}`;
    this.dialog(`
      ${titled('A new base here?')}
      <p class="m-0 normal-case tracking-normal">${regionAt(at)?.name ?? 'Land no region pays for'} · ${lat} ${lon}</p>
      <p class="m-0 normal-case leading-relaxed tracking-normal text-phos-dim">Digging it out costs ${money(cost)}, more where the region is rich.
        It starts as an empty grid: its access lift goes in first, anywhere on it, and everything else is built on from there.
        People, gear and aircraft can be sent to it from the other bases.</p>
      ${refused ? `<p class="m-0 normal-case tracking-normal text-alert">${refused}.</p>` : ''}
      <label class="flex items-center gap-2">
        <span class="text-phos-dim">Name</span>
        <input data-ref="baseName" maxlength="48" value="Base ${world.bases.length + 1}"
          class="bevel-in min-w-0 flex-1 bg-transparent px-2 py-1 font-mono text-[11px] normal-case tracking-normal text-ice outline-none" />
      </label>
      ${actions(`<button class="btn" data-act="closeDialog">Somewhere else</button>
        <button class="btn btn-go" data-act="found" ${refused ? 'disabled' : ''}>Dig it here</button>`)}`);
    this.root.querySelector<HTMLInputElement>('[data-ref=baseName]')?.select();
  }

  /** The name typed in the dialog that asks for one. */
  typedName(): string {
    return this.root.querySelector<HTMLInputElement>('[data-ref=baseName]')?.value ?? '';
  }

  /* ---------- dialogs ---------- */

  get dialogOpen(): boolean {
    return !this.ref('dialog').classList.contains('hidden');
  }

  /** What kind of dialog is open: a report that can just be put away, or something that wants an answer. */
  private dialogKind: 'report' | 'decision' | null = null;

  get dismissible(): boolean {
    return this.dialogKind === 'report';
  }

  private dialog(html: string | null, kind: 'report' | 'decision' = 'decision'): void {
    this.dialogKind = html === null ? null : kind;
    const el = this.ref('dialog');
    el.classList.toggle('hidden', html === null);
    el.classList.toggle('grid', html !== null);
    if (html !== null) this.fill('dialogBody', html);
    else this.keys.dialogBody = '';
  }

  closeDialog(): void {
    this.dialog(null);
  }

  /** An interception: the gap, what reaches across it from either side, and the state of every craft in it. */
  showFight(world: World, fight: Dogfight): void {
    const intruder = intruderById(world, fight.intruderId);
    if (!intruder) return;
    const their = INTRUDERS[intruder.kind];
    const scale = AIR.gone + 5;
    const at = (km: number): number => Math.max(0, Math.min(100, (km / scale) * 100));
    const gap = fight.distance;
    const stances: [Stance, string, string][] = [
      ['standoff', 'Stand off', 'Hold out of everyone\'s reach, and follow'],
      ['cautious', 'Cautious', 'Stay at the edge of the longest weapon: fire only what outranges it'],
      ['standard', 'Standard', 'Close until every weapon can fire, and fire at an ordinary rate'],
      ['aggressive', 'Aggressive', 'Close as far, fire faster, and take more hits for it'],
      ['disengage', 'Break off', 'Turn for home'],
    ];
    const results: Record<NonNullable<Dogfight['result']>, [string, string]> = {
      downed: ['Brought down', 'text-ice'],
      destroyed: ['Destroyed', 'text-ice'],
      escaped: ['It got away', 'text-amber'],
      brokenOff: ['Broken off', 'text-amber'],
      craftLost: ['Every fighter is lost', 'text-alert'],
      landed: ['It has landed', 'text-amber'],
    };
    const fighters = fight.craft.map((w) => ({ wing: w, craft: craftById(world, w.id) })).filter((f) => f.craft) as { wing: Dogfight['craft'][number]; craft: Craft }[];
    const rows = fighters.map(({ wing, craft }) => {
      const def = CRAFT[craft.kind];
      const bays = craft.weapons.map((w, n) => {
        if (!w) return '';
        const weapon = AIR_WEAPONS[w];
        return `<div class="flex items-center gap-2">
          <button class="btn w-32 !justify-between" data-act="hold" data-arg="${craft.id * 10 + n}" aria-pressed="${!wing.holdFire[n]}" title="Fire it, or hold it back" ${fight.result ? 'disabled' : ''}>
            <span>${weapon.short}</span><span class="tabular-nums">${craft.ammo[n]}</span></button>
          <div class="bevel-in relative h-3 flex-1">
            <div class="absolute inset-y-0 left-0 ${wing.holdFire[n] || craft.ammo[n]! <= 0 ? 'bg-phos-dim/40' : gap <= weapon.range ? 'bg-ice' : 'bg-ice/40'}" style="width:${at(weapon.range)}%"></div>
          </div>
        </div>`;
      }).join('');
      return `<div class="flex flex-col gap-1">
        <div class="flex justify-between gap-2"><span class="text-ice">${craft.name}</span><span>${damageState(craft.hull, def.hull)} · fuel ${Math.round((craft.fuel / def.fuel) * 100)}%</span></div>
        <div class="bevel-in relative h-2"><div class="absolute inset-y-0 left-0 bg-phos" style="width:${Math.max(0, (craft.hull / def.hull) * 100)}%"></div></div>
        ${bays}</div>`;
    }).join('');
    this.dialog(`
      ${titled(`Interception · ${whereIs(intruder)}${isLand(intruder) ? '' : ' · <span class="text-alert">over the sea</span>'}`)}
      <div class="flex items-end justify-between gap-3">
        <div class="text-phos-dim">${fighters.length} fighter${fighters.length === 1 ? '' : 's'} · closing at ${closingOf(world, fight)} km/s</div>
        <div class="text-center text-ice tabular-nums"><div class="text-lg leading-none">${Math.round(gap)}</div><div class="text-[9px] text-phos-dim">km</div></div>
        <div class="flex-1"><div class="flex justify-between"><span>${damageState(intruder.hull, their.hull)}${isRunning(world, fight) && !fight.result ? ' · running' : ''}</span><span class="text-alert">${their.name}</span></div>
          <div class="bevel-in relative h-3"><div class="absolute inset-y-0 right-0 bg-alert" style="width:${Math.max(0, (intruder.hull / their.hull) * 100)}%"></div></div></div>
      </div>
      <div class="flex flex-col gap-1.5">
        <div class="flex items-center gap-2">
          <span class="w-32 text-[10px] text-phos-dim">The gap</span>
          <div class="bevel-in relative h-5 flex-1">
            <div class="absolute inset-y-0 w-px bg-amber/70" style="left:${at(wantedGap(world, fight))}%" title="Where the pilots are trying to be"></div>
            <div class="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rotate-45 bg-alert" style="left:${at(gap)}%"></div>
            <div class="absolute inset-y-0 left-0 w-1 bg-ice"></div>
          </div>
        </div>
        ${rows}
        <div class="flex items-center gap-2">
          <span class="w-32 truncate text-alert">${their.weapon.name}</span>
          <div class="bevel-in relative h-3 flex-1">
            <div class="absolute inset-y-0 ${gap <= their.weapon.range ? 'bg-alert' : 'bg-alert/40'}" style="left:${at(gap - their.weapon.range)}%; width:${at(gap) - at(gap - their.weapon.range)}%"></div>
          </div>
        </div>
      </div>
      <ul class="bevel-in m-0 flex h-[5.2rem] list-none flex-col justify-end gap-0.5 overflow-hidden p-2 normal-case tracking-normal text-phos-dim">
        ${fight.log.slice(-4).map((line) => `<li>${line}</li>`).join('')}
      </ul>
      ${fight.result
        ? `<p class="m-0 text-base ${results[fight.result][1]} [text-shadow:0_0_10px_currentColor]">${results[fight.result][0]}</p>
           ${actions(`<button class="btn btn-go" data-act="closeFight" data-arg="${fight.intruderId}">Continue</button>`)}`
        : `<div class="grid grid-cols-2 gap-1 sm:grid-cols-5">${stances.map(([id, name, hint]) =>
            `<button class="btn" data-act="stance-${id}" aria-pressed="${fight.stance === id}" title="${hint}">${name}</button>`).join('')}</div>
           ${actions(`<button class="btn" data-act="minimise" data-arg="${fight.intruderId}" title="Put the fight away: the fighters follow it out of reach while the clock runs, until it is over land">Put away</button>`)}`}`);
  }

  /** A fighter's contact has gone off the screens: what now? */
  showTargetLost(craft: Craft): void {
    this.dialog(`
      ${titled(`${craft.name} has lost its contact`)}
      <p class="m-0 normal-case tracking-normal">It has gone off the screens. ${craft.name} is making for where it was last seen; its own instruments reach ${AIR.visual} km, and if it picks it up again, it will go after it.</p>
      ${actions(`<button class="btn" data-act="patrol" data-arg="${craft.id}">Patrol here</button>
        <button class="btn" data-act="recall" data-arg="${craft.id}">Return to base</button>
        <button class="btn btn-go" data-act="closeDialog">Go on to where it was last seen</button>`)}`);
  }

  /** What each region pays, and how that changed last month. */
  showFunding(world: World): void {
    const last = world.history.at(-1);
    const before = world.history.at(-2);
    const rows = AREAS.map((area) => {
      const regions = area.regions.map((id) => world.regions.find((r) => r.id === id)!).filter(Boolean);
      return `<tr><td colspan="3" class="pt-2 uppercase tracking-widest text-amber">${area.name}</td></tr>` + regions.map((r) => {
        // the change at the last reckoning: from what it paid before it, kept with the month, or in an older save
        // from the month before that
        const was = last?.before?.[r.id] ?? before?.income[r.id];
        const change = last && was !== undefined ? (last.income[r.id] ?? 0) - was : null;
        const tone = change === null || change === 0 ? 'text-phos-dim' : change > 0 ? 'text-ice' : 'text-alert';
        return `<tr><td class="text-phos-dim">${regionById(r.id)?.name ?? r.id}${r.withdrawn ? ' <span class="text-alert">· has made its deal with them</span>' : ''}</td>
          <td class="text-right tabular-nums">${money(r.funding)}</td>
          <td class="w-16 text-right tabular-nums ${tone}">${change === null ? '·' : `${change > 0 ? '+' : ''}${change === 0 ? '·' : change}`}</td></tr>`;
      }).join('');
    }).join('');
    const total = world.regions.reduce((sum, r) => sum + r.funding, 0);
    this.dialog(`
      ${titled('What the regions pay, a month', undefined, true)}
      <table class="bevel-in w-full border-separate border-spacing-x-2 p-2 normal-case tracking-normal">${rows}
        <tr><td class="pt-2 uppercase tracking-widest">All together</td><td class="pt-2 text-right tabular-nums">${money(total)}</td>
          <td class="pt-2 text-right tabular-nums text-phos-dim">${Math.round((total / world.baseline) * 100)}%</td></tr>
      </table>
      <p class="m-0 normal-case tracking-normal text-phos-dim">The change is last month's. The share is of what they paid at the start: below ${Math.round(CUTOFF * 100)}%, the unit is closed down.</p>`, 'report');
  }

  /** The graphs: one view at a time, month by month. */
  showGraphs(world: World, view: number): void {
    const views = ['Their activity', 'The unit\'s activity', 'Income', 'The accounts', 'Funds', 'Rating'];
    const months = world.history.map((h) => h.title.replace(/^(\w{3})\w* (\d{2})(\d{2})$/, "$1 '$3"));
    const byArea = (pick: (h: (typeof world.history)[number]) => Record<string, number>): Chart['series'] =>
      AREAS.map((area) => ({ name: area.name, values: world.history.map((h) => area.regions.reduce((sum, id) => sum + (pick(h)[id] ?? 0), 0)) }));
    let chart: Chart;
    if (view === 0) chart = { title: 'Their activity, by area', unit: 'sightings and landings', months, series: byArea((h) => h.activity) };
    else if (view === 1) chart = { title: 'The unit\'s activity, by area', unit: 'interceptions and missions', months, series: byArea((h) => h.unit) };
    else if (view === 2) chart = { title: 'Income, by area', unit: 'thousands a month', months, series: byArea((h) => h.income) };
    else if (view === 3) {
      chart = { title: 'The accounts', unit: 'thousands a month', months, series: [
        { name: 'Paid in', values: world.history.map((h) => Object.values(h.income).reduce((sum, n) => sum + n, 0)) },
        { name: 'Pay, upkeep, leases', values: world.history.map((h) => h.maintenance) },
        { name: 'Spent', values: world.history.map((h) => h.spending) },
        { name: 'Sold', values: world.history.map((h) => h.sales) },
      ] };
    } else if (view === 4) chart = { title: 'Funds at the end of the month', unit: 'thousands', months, series: [{ name: 'Funds', values: world.history.map((h) => h.balance) }] };
    else chart = { title: 'The month\'s rating', unit: 'points', months, series: [{ name: 'Rating', values: world.history.map((h) => h.rating) }] };
    const body = world.history.length === 0
      ? '<p class="bevel-in m-0 p-4 text-center normal-case tracking-normal text-phos-dim">Nothing yet: the first month has not closed.</p>'
      : `<div class="flex flex-wrap gap-x-4 gap-y-1 text-[10px]">${chart.series.length > 1 ? legendHtml(chart) : ''}</div>
         <div class="bevel-in p-2">${chartSvg(chart)}<p data-ref="tip" class="m-0 min-h-5 normal-case tracking-normal text-phos-dim">Point at the chart to read a month.</p></div>
         <p class="m-0 text-[10px] normal-case tracking-normal text-phos-dim">${chart.unit}.</p>`;
    this.dialog(`
      ${titled(chart.title, undefined, true)}
      <div class="flex flex-wrap gap-1">${views.map((name, n) => `<button class="btn" data-act="graphs" data-arg="${n}" aria-pressed="${n === view}">${name}</button>`).join('')}</div>
      ${body}`, 'report');
    bindCharts(this.ref('dialogBody'));
  }

  /** The transport has reached a site. */
  showArrival(world: World, craft: Craft, site: Site): void {
    // those aboard are the squad of the transport's own base, whichever base is being looked at
    const squad = squadFor(world, craft);
    const words = siteWords(site);
    const dark = site.cause !== 'outpost' && !inDaylight(site, world.time);
    this.dialog(`
      ${titled(`${craft.name} is over the site`)}
      <p class="m-0 normal-case tracking-normal">Below: ${words.what} in ${regionById(site.region)?.name ?? 'open country'}, ${site.cause === 'outpost' ? 'underground' : dark ? 'in the dark' : 'in daylight'}.
        ${words.line}${dark ? ' At night the squad sees far only what is lit; they see in the dark.' : ''}</p>
      <p class="m-0 normal-case tracking-normal text-phos-dim">Aboard: ${squad.map((s) => `${s.name} (${s.health}/${s.stats.health})`).join(', ') || 'nobody'}.</p>
      ${actions(`<button class="btn" data-act="closeDialog" title="Stay over the site for now. Fuel is burning.">Hold here</button>
        <button class="btn" data-act="recall" data-arg="${craft.id}">Return to base</button>
        <button class="btn btn-go" data-act="assault" data-arg="${craft.id}" ${squad.length === 0 ? 'disabled' : ''}>Begin the assault</button>`)}`);
  }

  /** A raider has landed at the base. */
  showBaseAttack(world: World): void {
    const base = baseById(world, world.raidBase) ?? here(world);
    const last = world.bases.length <= 1;
    this.dialog(`
      ${titled(`${base.name} is under attack`, 'text-base text-alert [text-shadow:0_0_10px_currentColor]')}
      <p class="m-0 normal-case leading-relaxed tracking-normal">They have found the base, and a barge has put its crew down at the hangar doors.
        Everyone at the base who can carry a gun turns out, those picked for the squad first: up to twelve, with what their kits ask for.
        If they are beaten, or the base is given up, it is lost with everyone and everything in it${last ? ', and with it the campaign' : ''}.</p>
      ${actions('<button class="btn btn-go" data-act="defend">Defend the base</button>')}`);
  }

  /** What came of a mission on the ground. */
  showReport(report: AssaultReport): void {
    const defence = report.mission === 'defence';
    const titles = defence
      ? { won: ['The base has held', 'text-ice'], lost: ['The base has fallen', 'text-alert'], withdrawn: ['The base is abandoned', 'text-alert'] } as const
      : { won: ['Site secured', 'text-ice'], lost: ['Squad lost', 'text-alert'], withdrawn: ['Squad withdrawn', 'text-amber'] } as const;
    const [title, tone] = titles[report.outcome];
    const names = (list: string[]): string => (list.length > 0 ? list.join(', ') : 'nobody');
    const where = defence ? 'The raid on the base.' : report.mission === 'terror' ? `The terror site in ${report.where}.`
      : report.mission === 'outpost' ? `Their outpost in ${report.where}.` : `The ${INTRUDERS[report.kind].name.toLowerCase()} in ${report.where}.`;
    this.dialog(`
      ${titled(title, `text-base ${tone} [text-shadow:0_0_10px_currentColor]`)}
      <p class="m-0 normal-case tracking-normal text-phos-dim">${where}</p>
      <dl class="bevel-in m-0 flex flex-col gap-1 p-3 normal-case tracking-normal">
        <div class="flex justify-between gap-4"><dt class="text-phos-dim">Hostiles neutralised</dt><dd class="m-0">${report.kills}</dd></div>
        <div class="flex justify-between gap-4"><dt class="text-phos-dim">Did not come back</dt><dd class="m-0 text-right ${report.lost.length ? 'text-alert' : ''}">${names(report.lost)}</dd></div>
        <div class="flex justify-between gap-4"><dt class="text-phos-dim">Wounded</dt><dd class="m-0 text-right">${names(report.hurt)}</dd></div>
        <div class="flex justify-between gap-4"><dt class="text-phos-dim">Recovered</dt><dd class="m-0 text-right">${recovered(report)}</dd></div>
        ${report.perished ? `<div class="flex justify-between gap-4"><dt class="text-phos-dim">Taken alive, not kept</dt><dd class="m-0 text-right text-amber">${report.perished}: there is no containment to keep them in</dd></div>` : ''}
        ${report.promoted.length ? `<div class="flex justify-between gap-4"><dt class="text-phos-dim">Promoted</dt><dd class="m-0 text-right text-ice">${report.promoted.map((p) => `${p.name}, ${p.rank.toLowerCase()}`).join('; ')}</dd></div>` : ''}
        ${report.learnt.length ? `<div class="flex justify-between gap-4"><dt class="text-phos-dim">Better at it</dt><dd class="m-0 text-right">${report.learnt.map((l) => `${l.name.split(' ').pop()}: ${l.grew.join(', ')}`).join('; ')}</dd></div>` : ''}
        ${report.transportLost ? '<div class="flex justify-between gap-4"><dt class="text-phos-dim">Transport</dt><dd class="m-0 text-right text-alert">lost with the squad</dd></div>' : ''}
        <div class="mt-1 flex justify-between gap-4 border-t border-edge-hi pt-2 text-amber"><dt>Score · ${report.rating}</dt><dd class="m-0 tabular-nums">${report.score > 0 ? '+' : ''}${report.score}</dd></div>
      </dl>
      ${actions(`<button class="btn" data-act="base" title="Straight down into the base (B)">To the base</button>
        <button class="btn btn-go" data-act="closeDialog">Continue</button>`)}`, 'report');
  }

  /** The laboratories have finished something: what it is, and what it opens up. */
  showFinding(world: World, id: string): void {
    const project = projectById(id);
    if (!project) return;
    const opens = unlocks(world, id);
    const next = here(world).research.filter((p) => p.scientists > 0).map((p) => projectById(p.id)!.name.toLowerCase()).join(', ');
    const list = [
      ...opens.projects.map((p) => `research: ${p.toLowerCase()}`),
      ...opens.items.map((i) => `the workshop: ${i.toLowerCase()}`),
      ...opens.gear.map((g) => `the squad: ${g.toLowerCase()}`),
      ...opens.rooms.map((r) => `the base: ${r.toLowerCase()}`),
    ];
    this.dialog(`
      ${titled('Research complete', 'text-sm text-ice [text-shadow:0_0_10px_currentColor]')}
      <p class="m-0 text-amber">${project.name}</p>
      <p class="bevel-in m-0 p-3 normal-case leading-relaxed tracking-normal">${project.finding}</p>
      ${list.length ? `<p class="m-0 normal-case tracking-normal text-phos-dim">Now possible: ${list.join('; ')}.</p>` : ''}
      <p class="m-0 normal-case tracking-normal text-phos-dim">${next && isAuto(here(world), 'labs') ? `The scientists have gone on to: ${next}.` : 'The scientists who were on it are free for another project.'}</p>
      ${actions(`<button class="btn" data-act="base" title="Into the base, to put the next project in hand (B)">To the base</button>
        <button class="btn btn-go" data-act="closeDialog">Continue</button>`)}`, 'report');
  }

  /** The campaign is over, one way or the other. */
  showEnd(world: World, why: string): void {
    const won = world.outcome === 'won';
    const days = Math.floor((world.time - world.started) / 86_400_000);
    const reason = why || (won ? 'The unit has found out where they come from.' : 'The unit has been wound up.');
    this.dialog(`
      ${titled(won ? 'The source is found' : 'Area 1207 is closed', `text-lg ${won ? 'text-ice' : 'text-alert'} [text-shadow:0_0_12px_currentColor]`)}
      <p class="m-0 normal-case leading-relaxed tracking-normal">${reason}</p>
      <dl class="bevel-in m-0 flex flex-col gap-1 p-3 normal-case tracking-normal">
        <div class="flex justify-between gap-4"><dt class="text-phos-dim">Days in the field</dt><dd class="m-0">${days}</dd></div>
        <div class="flex justify-between gap-4"><dt class="text-phos-dim">Craft brought down</dt><dd class="m-0">${world.tally.downed}</dd></div>
        <div class="flex justify-between gap-4"><dt class="text-phos-dim">Sites secured, lost</dt><dd class="m-0">${world.tally.won}, ${world.tally.lost}</dd></div>
        <div class="flex justify-between gap-4"><dt class="text-phos-dim">Operatives lost</dt><dd class="m-0">${world.soldiers.filter((s) => !s.alive).length}</dd></div>
        <div class="flex justify-between gap-4"><dt class="text-phos-dim">Projects finished</dt><dd class="m-0">${world.research.done.length}</dd></div>
      </dl>
      <p class="m-0 normal-case tracking-normal text-phos-dim">${won
        ? 'What happens next is someone else\'s campaign. This one is won.'
        : 'Another unit, another base: a new campaign starts from the title screen.'}</p>
      ${actions(`<button class="btn" data-act="menu">Menu</button>
        <button class="btn btn-go" data-act="quit">To the title screen</button>`)}`);
  }

  /** The end of a month: the rating and what the regions make of it, what each region pays now, and what the base cost. */
  showMonth(world: World, report: MonthReport): void {
    const ledger = report.ledger;
    // what was spent besides the month's bill: fuel is in the bill, above
    const spent = ledger.purchases + ledger.construction + ledger.manufacture + ledger.transfers + ledger.repairs;
    const net = report.income - report.salaries - report.upkeep - report.leases - ledger.fuel;
    const paid = world.regions.reduce((sum, r) => sum + r.funding, 0);
    const warn = paid < world.baseline * (CUTOFF + 0.15)
      ? `<p class="m-0 normal-case tracking-normal text-alert">The regions are paying ${Math.round((paid / world.baseline) * 100)}% of what they paid at the start. Below ${Math.round(CUTOFF * 100)}%, they will close the unit down.</p>`
      : world.funds < 0
        ? `<p class="m-0 normal-case tracking-normal text-alert">The unit is in debt. Past ${money(-1000)} at the end of a month, it will be closed down.</p>`
        : '';
    const breakdown = costBreakdown(world);
    const line = (label: string, value: string, tone = ''): string =>
      `<tr><td class="text-phos-dim">${label}</td><td class="text-right tabular-nums ${tone}">${value}</td><td></td></tr>`;
    this.dialog(`
      ${titled(`${report.title}: the regions report`)}
      <div class="bevel-in flex flex-col gap-1 p-2 normal-case tracking-normal">
        <div class="flex justify-between gap-4"><span class="uppercase tracking-widest">Rating</span><b class="font-normal tabular-nums ${report.rating >= 0 ? 'text-ice' : 'text-alert'}">${report.rating >= 0 ? '+' : ''}${report.rating}</b></div>
        ${report.parts.filter((p) => p.points !== 0).map((p) => `<div class="flex justify-between gap-4 text-phos-dim"><span>${p.label}</span><span class="tabular-nums">${p.points > 0 ? '+' : ''}${p.points}</span></div>`).join('')}
        <p class="m-0 text-amber">${report.verdict}</p>
      </div>
      <table class="bevel-in w-full border-separate border-spacing-x-2 p-2 normal-case tracking-normal">
        ${report.lines.map((l) => {
          const change = l.after - l.before;
          const tone = change > 0 ? 'text-ice' : change < 0 ? 'text-alert' : 'text-phos-dim';
          return `<tr><td class="text-phos-dim">${l.region}${l.note ? ` <span class="${l.note.includes('deal') ? 'text-alert' : 'text-amber'}">· ${l.note}</span>` : ''}</td><td class="text-right tabular-nums">${money(l.after)}</td>
            <td class="w-16 text-right tabular-nums ${tone}">${change > 0 ? '+' : ''}${change === 0 ? '·' : change}</td></tr>`;
        }).join('')}
        <tr><td class="pt-2 uppercase tracking-widest text-amber">Paid in</td><td class="pt-2 text-right tabular-nums text-amber">${money(report.income)}</td><td></td></tr>
        ${line('Pay', money(-report.salaries), 'text-alert')}
        ${line('Upkeep of the rooms', money(-report.upkeep), 'text-alert')}
        ${line('Leases and upkeep of the aircraft', money(-report.leases), 'text-alert')}
        ${line('Fuel', money(-ledger.fuel), 'text-alert')}
        <tr><td class="pt-1 uppercase tracking-widest">Left over</td><td class="pt-1 text-right tabular-nums ${net >= 0 ? 'text-ice' : 'text-alert'}">${money(net)}</td><td></td></tr>
        ${spent || ledger.sales ? line('Spent during the month', money(-spent), 'text-phos-dim') + line('Sold during the month', money(ledger.sales), 'text-phos-dim') : ''}
      </table>
      <details class="normal-case tracking-normal"><summary class="cursor-pointer text-phos-dim">What the month's costs are made of</summary>
        <table class="bevel-in mt-1 w-full border-separate border-spacing-x-2 p-2">
          ${breakdown.staff.map((x) => line(`${x.label} · ${x.count} at ${money(x.each)}`, money(-x.count * x.each))).join('')}
          ${breakdown.rooms.map((x) => line(`${x.label} · ${x.count} at ${money(x.each)}`, money(-x.count * x.each))).join('')}
          ${breakdown.craft.map((x) => line(x.label, money(-x.amount))).join('')}
          ${line('Fuel, by the hour flown', money(-ledger.fuel))}
          ${line('Repairs (paid when they begin)', money(-ledger.repairs))}
        </table></details>
      ${warn}
      ${actions('<button class="btn btn-go" data-act="closeDialog">Continue</button>')}`, 'report');
  }
}
