/* The controller for the world map: runs the clock, shows what the simulation reports, and turns
 * clicks into orders for the unit's aircraft. The rules are in src/engine (world, dogfight, campaign). */

import type { Campaign, LonLat, Stance, World } from '../state/types.ts';
import type { Rng } from '../state/rng.ts';
import { type AssaultReport, regionsInReach, siteBase } from '../engine/campaign.ts';
import { type AirEvent, concludeDogfight, minimise, stepDogfight } from '../engine/dogfight.ts';
import { STAFF, cannotFound, foundBase, newBaseCost } from '../engine/base.ts';
import { isLand, nearestCity, regionAt, regionById } from '../engine/earth.ts';
import { INTRUDERS } from '../engine/fleet.ts';
import { STORE_NAMES, itemById, projectById } from '../engine/tech.ts';
import { inDaylight } from '../engine/geo.ts';
import {
  SPEEDS, type WorldEvent, advance, craftById, dispatch, fightOpen, intruderById, note, patrolHere, recall, siteById,
} from '../engine/world.ts';
import type { Sfx } from '../audio/sfx.ts';
import { Globe, type Pick } from '../render/globe.ts';
import { WorldHud } from './worldHud.ts';
import { baseById, here } from '../engine/here.ts';

/** What the world screen asks of whoever is running it. */
export interface WorldHost {
  campaign(): Campaign | null;
  rng(): Rng;
  blocked(): boolean;
  save(announce: boolean): void;
  openMenu(): void;
  /** Put the squad down: the transport is over a site. */
  assault(craftId: number): void;
  /** Go down into the base: on the tab it was left on, or on the archive (the Docs button). */
  openBase(tab?: 'Archive'): void;
  /** Leave the campaign for the title screen. */
  quit(): void;
  /** Turn out everyone at the base against a raid. */
  defend(): void;
}

/** What a craft that got away had done, by its errand. */
const LEFT_WITH: Partial<Record<string, string>> = {
  harvest: ', with what it came for',
  infiltrate: ', and the people who run the region have been listening to it',
  build: ', and left something dug in behind it',
  hunt: ', and it was looking for the unit',
};

/** Seconds of the player's time for one second of a dogfight. */
const FIGHT_PACE = 0.11;
const DRAG_SLOP = 6;

type Waiting =
  | { kind: 'month'; report: Extract<WorldEvent, { type: 'month' }>['report'] }
  | { kind: 'report'; report: AssaultReport }
  | { kind: 'finding'; project: string }
  | { kind: 'end'; why: string };

/** What the map says while it waits for a click to say where a new base goes. */
const FOUND_HINT = 'Click on land where the new base is to go. Esc to stop.';

export class WorldScreen {
  active = false;
  /** Index into SPEEDS: 0 is stopped. */
  speed = 0;
  private lastSpeed = 3;
  private selected: Pick | null = null;
  private readonly globe: Globe;
  private readonly hud: WorldHud;
  private readonly canvas: HTMLCanvasElement;
  private readonly root: HTMLElement;
  private readonly host: WorldHost;
  private readonly sfx: Sfx;
  /** Dialogs that are due but have to wait for the one on screen. */
  private waiting: Waiting[] = [];
  /** The campaign the dialogs waiting were for: back from a mission, they are still to be read. */
  private waitingFor: World | null = null;
  private fightClock = 0;
  private glide: LonLat | null = null;
  /** Choosing where a new base goes: a click on land offers to dig it there. */
  private founding = false;
  private foundAt: LonLat | null = null;
  private drag: { x: number; y: number; moved: boolean } | null = null;
  private time = 0;
  private sinceUpdate = 0;
  private lastDay = 0;

  constructor(canvas: HTMLCanvasElement, root: HTMLElement, sfx: Sfx, host: WorldHost) {
    this.canvas = canvas;
    this.root = root;
    this.sfx = sfx;
    this.host = host;
    this.globe = new Globe(canvas);
    this.hud = new WorldHud(root, (action, arg) => this.command(action, arg));
    this.bindInput();
    this.root.hidden = true;
  }

  private get world(): World | null {
    return this.host.campaign()?.world ?? null;
  }

  /** Waits for a click on land to say where a new base goes, or stops waiting. */
  private setFounding(on: boolean): void {
    this.founding = on;
    this.hud.setFounding(on);
    this.hud.readout(on ? FOUND_HINT : '');
  }

  /** Puts the map on screen. */
  enter(): void {
    this.active = true;
    this.root.hidden = false;
    this.speed = 0;
    this.selected = null;
    this.setFounding(false);
    const world = this.world;
    if (world !== this.waitingFor) {
      this.waiting = [];
      this.waitingFor = world;
    }
    this.hud.closeDialog();
    this.hud.setSiting(world !== null && !world.sited);
    if (world) {
      this.globe.lon = here(world).lon;
      this.globe.lat = here(world).lat - 12;
      this.lastDay = Math.floor(world.time / 86_400_000);
      const fight = fightOpen(world);
      if (world.outcome) this.hud.showEnd(world, world.outcome === 'lost' ? [...world.log].reverse().find((l) => l.tone === 'bad')?.text ?? '' : '');
      else if (world.raidId !== null) this.hud.showBaseAttack(world);
      else if (fight) this.hud.showFight(world, fight);
      else this.reopenArrival();
    }
    // what was still to be read when the squad went down comes up now, if nothing else is open
    this.nextDialog();
    this.refresh();
  }

  leave(): void {
    this.active = false;
    this.root.hidden = true;
  }

  /** Says something in the line under the map. */
  say(text: string): void {
    this.hud.readout(text);
  }

  /** Shows what came of a mission, once the squad is back in the air. */
  showReport(report: AssaultReport): void {
    this.waiting.push({ kind: 'report', report });
    this.nextDialog();
  }

  refresh(): void {
    const world = this.world;
    if (world) this.hud.update({ world, speed: this.speed, selected: this.selected });
  }

  private setSpeed(index: number): void {
    if (this.world && !this.world.sited) return;
    this.speed = Math.max(0, Math.min(SPEEDS.length - 1, index));
    if (this.speed > 0) this.lastSpeed = this.speed;
    this.refresh();
  }

  private select(pick: Pick | null, look = true): void {
    const world = this.world;
    this.selected = pick;
    if (pick && look && world) {
      const where = pick.kind === 'base' ? baseById(world, pick.id)
        : pick.kind === 'craft' ? craftById(world, pick.id)
        : pick.kind === 'site' ? siteById(world, pick.id)
        : intruderById(world, pick.id);
      if (where) this.glide = { lon: where.lon, lat: where.lat };
    }
    this.refresh();
  }

  /** If a transport is waiting over a site, asks again what it should do. */
  private reopenArrival(): void {
    const world = this.world;
    const craft = world?.craft.find((c) => c.status === 'onStation' && c.target?.kind === 'site');
    const site = craft?.target?.kind === 'site' ? siteById(world!, craft.target.id) : undefined;
    if (world && craft && site) this.hud.showArrival(world, craft, site);
  }

  private nextDialog(): void {
    if (this.hud.dialogOpen) return;
    const next = this.waiting.shift();
    if (!next) return;
    const world = this.world;
    if (next.kind === 'month' && world) {
      this.hud.showMonth(world, next.report);
      // the tune under a teleprinter: a good month (the regions satisfied or better) ends major, a poor one minor
      this.sfx.music.report(next.report.rating >= 120);
    }
    else if (next.kind === 'report') this.hud.showReport(next.report);
    else if (next.kind === 'finding' && world) this.hud.showFinding(world, next.project);
    else if (next.kind === 'end' && world) this.hud.showEnd(world, next.why);
    this.refresh();
  }

  /** Says what the simulation reported, and stops the clock for what needs a decision. */
  private handle(events: readonly WorldEvent[]): void {
    const world = this.world;
    if (!world) return;
    const named = (id: string | null): string => regionById(id)?.name ?? 'open sea';
    for (const event of events) {
      switch (event.type) {
        case 'detected': {
          const intruder = intruderById(world, event.intruderId);
          if (!intruder) break;
          const where = intruder.state === 'landed' ? 'on the ground in' : 'over';
          note(world, `Contact: a ${INTRUDERS[intruder.kind].name.toLowerCase()} ${where} ${regionAt(intruder)?.name ?? 'open sea'}.`, 'warn');
          this.sfx.alert();
          const site = world.sites.find((s) => s.intruderId === intruder.id && s.known);
          this.select(site ? { kind: 'site', id: site.id } : { kind: 'intruder', id: intruder.id });
          this.setSpeed(Math.min(this.speed, 1));
          break;
        }
        case 'contactLost':
          note(world, 'A contact has gone off the screens.');
          if (this.selected?.kind === 'intruder' && this.selected.id === event.intruderId) this.selected = null;
          break;
        case 'landed': {
          const site = siteById(world, event.siteId);
          note(world, `The ${INTRUDERS[site?.kind ?? 'barge'].name.toLowerCase()} has landed in ${named(site?.region ?? null)}.`, 'bad');
          this.sfx.urgent();
          if (site) this.select({ kind: 'site', id: site.id });
          this.setSpeed(Math.min(this.speed, 1));
          break;
        }
        case 'tookOff':
          note(world, 'The craft on the ground has taken off again.', 'warn');
          break;
        case 'left':
          note(
            world,
            event.seen
              ? `The ${INTRUDERS[event.kind].name.toLowerCase()} over ${named(event.region)} has gone${LEFT_WITH[event.errand] ?? ''}.`
              : `Reports from ${named(event.region)}: something was there, and has gone.`,
            event.seen ? 'warn' : 'info',
          );
          break;
        case 'engage': {
          this.sfx.alert();
          this.fightClock = 0;
          const fight = fightOpen(world);
          if (fight) this.hud.showFight(world, fight);
          break;
        }
        case 'targetLost': {
          const craft = craftById(world, event.craftId);
          note(world, `${craft?.name ?? 'A fighter'} has lost its contact, and is making for where it was last seen.`, 'warn');
          if (craft) {
            this.select({ kind: 'craft', id: craft.id });
            this.hud.showTargetLost(craft);
          }
          this.sfx.urgent();
          break;
        }
        case 'patrolling':
          note(world, `${craftById(world, event.craftId)?.name ?? 'A craft'} is on patrol.`);
          break;
        case 'goods':
          note(world, `Delivered: ${event.count > 1 ? `${event.count} ` : ''}${(STORE_NAMES[event.item] ?? event.item).toLowerCase()}.`, 'good');
          break;
        case 'fightEnded':
          note(world, event.why === 'landed' ? 'The contact the fighters were shadowing has landed. They are circling over it.'
            : event.why === 'fuel' ? 'The fighters shadowing a contact are low on fuel, and are coming home.'
            : 'The contact the fighters were shadowing has gone.', 'warn');
          break;
        case 'pact':
          note(world, `${named(event.region)} has made a deal with them. It pays the unit nothing more.`, 'bad');
          this.sfx.alarm();
          break;
        case 'terror': {
          const site = siteById(world, event.siteId);
          note(world, `Terror: they have landed in ${site ? nearestCity(site)?.name ?? named(site.region) : 'a town'}. Every hour costs lives.`, 'bad');
          this.sfx.urgent();
          if (site) this.select({ kind: 'site', id: site.id });
          this.setSpeed(Math.min(this.speed, 1));
          break;
        }
        case 'outpostFound': {
          const site = siteById(world, event.siteId);
          note(world, event.how === 'patrol'
            ? `A patrol has found one of their outposts, dug in under ${named(site?.region ?? null)}.`
            : `The supply craft gave it away: one of their outposts, under ${named(site?.region ?? null)}.`, 'warn');
          this.sfx.alert();
          if (site) this.select({ kind: 'site', id: site.id });
          break;
        }
        case 'defenceFired':
          note(world, event.destroyed
            ? `The base's missiles brought a raider down before it got there: ${event.hits} of ${event.shots} hit. ${event.siteId !== null ? 'The wreck can be reached.' : 'Nothing is left of it.'}`
            : `A raider is coming for the base. The missiles hit it ${event.hits} times out of ${event.shots}, and it is still coming.`,
          event.destroyed ? 'good' : 'bad');
          if (event.destroyed) this.sfx.alert();
          else this.sfx.urgent();
          if (event.siteId !== null) this.select({ kind: 'site', id: event.siteId });
          break;
        case 'baseAttack':
          note(world, `${(baseById(world, world.raidBase) ?? here(world)).name} is under attack.`, 'bad');
          this.sfx.alarm();
          this.speed = 0;
          this.hud.showBaseAttack(world);
          break;
        case 'arrived': {
          const craft = craftById(world, event.craftId);
          const site = siteById(world, event.siteId);
          if (craft && site) {
            this.select({ kind: 'site', id: site.id });
            this.hud.showArrival(world, craft, site);
            this.sfx.ping();
          }
          break;
        }
        case 'lowFuel':
          note(world, `${craftById(world, event.craftId)?.name ?? 'A craft'} is low on fuel and is coming home.`, 'warn');
          break;
        case 'targetGone':
          note(world, `${craftById(world, event.craftId)?.name ?? 'A craft'} has nothing left to fly at, and is coming home.`, 'warn');
          break;
        case 'home':
          break;
        case 'ready':
          note(world, `${craftById(world, event.craftId)?.name ?? 'A craft'} is ready.`, 'good');
          break;
        case 'siteGone':
          note(world, `The wreck in ${named(event.region)} has gone cold: someone else got there first.`, 'warn');
          if (this.selected?.kind === 'site' && this.selected.id === event.siteId) this.selected = null;
          break;
        case 'delivered':
          note(world, `${craftById(world, event.craftId)?.name ?? 'A craft'} has been delivered and is in its hangar.`, 'good');
          break;
        case 'joined': {
          const recruit = world.soldiers.find((s) => s.id === event.soldierId);
          const who = recruit ? `${recruit.investigator ? 'Investigator ' : ''}${recruit.name}` : 'A recruit';
          note(world, event.what === 'soldier' ? `${who} has reported for duty.` : `${STAFF[event.what].name === 'Engineer' ? 'An engineer' : 'A scientist'} has arrived.`, 'good');
          break;
        }
        case 'built':
          this.sfx.ping();
          break;
        case 'made':
          note(world, `The workshop has finished: ${(itemById(event.item)?.name ?? event.item).toLowerCase()}.`, 'good');
          this.sfx.ping();
          break;
        case 'researched':
          note(world, `The laboratories have finished: ${(projectById(event.project)?.name ?? event.project).toLowerCase()}.`, 'good');
          this.waiting.push({ kind: 'finding', project: event.project });
          this.sfx.objective();
          break;
        case 'campaign':
          this.waiting.push({ kind: 'end', why: event.why });
          // the end has its own music: the tune, going home to D at last, or left hanging
          if (this.sfx.music.enabled) this.sfx.music.ending(event.outcome === 'won');
          else this.sfx.outcome(event.outcome === 'won');
          this.speed = 0;
          break;
        case 'month':
          this.waiting.push({ kind: 'month', report: event.report });
          if (!this.sfx.music.enabled) this.sfx.objective(); // with music on, the report has its own when it opens
          break;
      }
    }
    if (events.length > 0) {
      this.nextDialog();
      this.refresh();
    }
  }

  private fightSounds(events: readonly AirEvent[]): void {
    for (const event of events) {
      if (event.type === 'shot') {
        if (event.by === 'intruder') this.sfx.shot('lance');
        else this.sfx.shot(event.weapon === 'Cannon' ? 'carbine' : 'launcher');
        if (event.hit) this.sfx.impact(event.damage > 30 ? 'smash' : 'hard');
      } else if (event.type === 'lost') {
        this.sfx.impact('smash');
      } else if (event.type === 'over') {
        if (event.result === 'downed' || event.result === 'destroyed') this.sfx.impact('smash');
        this.sfx.outcome(event.result === 'downed' || event.result === 'destroyed');
      }
    }
  }

  private command(action: string, arg: number): void {
    const world = this.world;
    if (!world || this.host.blocked()) return;
    this.sfx.click();
    if (action === 'menu') return this.host.openMenu();
    if (action === 'quit') return this.host.quit();
    if (action === 'base') {
      if (arg > 0 && baseById(world, arg)) world.here = arg;
      this.setFounding(false);
      return this.openBase();
    }
    if (action === 'docs') {
      this.setFounding(false);
      return this.openBase('Archive');
    }
    if (action === 'newBase') {
      this.setFounding(!this.founding);
      this.setSpeed(0);
      return;
    }
    if (action === 'speed') return this.setSpeed(arg);
    if (action.startsWith('select-')) return this.select({ kind: action.slice(7) as 'intruder' | 'site' | 'craft', id: arg });
    if (action.startsWith('stance-')) {
      const fight = fightOpen(world);
      if (fight && !fight.result) fight.stance = action.slice(7) as Stance;
      if (fight) this.hud.showFight(world, fight);
      return;
    }
    switch (action) {
      case 'found': {
        if (!this.foundAt) return;
        const refused = foundBase(world, this.foundAt, this.hud.typedName());
        if (refused) {
          this.sfx.deny();
          this.hud.readout(`${refused}.`);
          return;
        }
        this.setFounding(false);
        this.foundAt = null;
        this.hud.closeDialog();
        this.sfx.objective();
        this.host.save(false);
        this.refresh();
        this.host.openBase();
        return;
      }
      case 'site': {
        const refused = siteBase(world, { lon: here(world).lon, lat: here(world).lat }, this.hud.typedName());
        if (refused) {
          this.sfx.deny();
          this.hud.readout(`${refused}.`);
          return;
        }
        this.hud.closeDialog();
        this.hud.setSiting(false);
        this.sfx.objective();
        this.host.save(false);
        break;
      }
      case 'send': {
        const chosen = this.selected;
        if (!chosen || chosen.kind === 'base') return;
        const kind = chosen.kind;
        if (kind === 'craft') return;
        const craft = craftById(world, arg);
        const refused = dispatch(world, arg, { kind, id: chosen.id });
        if (refused) {
          this.sfx.deny();
          this.hud.readout(`${refused}.`);
        } else {
          note(world, `${craft?.name ?? 'A craft'} is on its way.`);
          if (this.speed === 0) this.setSpeed(1);
        }
        break;
      }
      case 'recall':
        recall(world, arg);
        note(world, `${craftById(world, arg)?.name ?? 'A craft'} is coming home.`);
        this.hud.closeDialog();
        break;
      case 'patrol': {
        const refused = patrolHere(world, arg);
        if (refused) {
          this.sfx.deny();
          this.hud.readout(`${refused}.`);
        } else note(world, `${craftById(world, arg)?.name ?? 'A craft'} is patrolling where it is.`);
        this.hud.closeDialog();
        break;
      }
      case 'hold': {
        const fight = fightOpen(world);
        const wing = fight?.craft.find((c) => c.id === Math.floor(arg / 10));
        if (fight && wing) {
          wing.holdFire[arg % 10] = !wing.holdFire[arg % 10];
          this.hud.showFight(world, fight);
        }
        return;
      }
      case 'closeFight': {
        const fight = world.dogfights.find((f) => f.intruderId === arg);
        const site = concludeDogfight(world, this.host.rng(), fight);
        this.hud.closeDialog();
        if (site) this.select({ kind: 'site', id: site.id });
        const next = fightOpen(world);
        if (next) this.hud.showFight(world, next);
        this.host.save(false);
        break;
      }
      case 'minimise': {
        const fight = world.dogfights.find((f) => f.intruderId === arg);
        if (!fight) break;
        minimise(world, fight, true);
        this.hud.closeDialog();
        note(world, 'The fighters fall back and follow the contact, out of its reach.');
        if (this.speed === 0) this.setSpeed(1);
        break;
      }
      case 'resume': {
        const fight = world.dogfights.find((f) => f.intruderId === arg);
        if (!fight) break;
        minimise(world, fight, false);
        this.fightClock = 0;
        this.hud.showFight(world, fight);
        return;
      }
      case 'focus': {
        const intruder = intruderById(world, arg);
        if (intruder) this.glide = { lon: intruder.lon, lat: intruder.lat };
        this.setSpeed(1);
        break;
      }
      case 'funding':
        this.setSpeed(0);
        this.hud.showFunding(world);
        return;
      case 'graphs':
        this.setSpeed(0);
        this.hud.showGraphs(world, arg);
        return;
      case 'assault':
        this.hud.closeDialog();
        this.host.assault(arg);
        return;
      case 'defend':
        this.hud.closeDialog();
        this.host.defend();
        return;
      case 'closeDialog':
        this.hud.closeDialog();
        this.host.save(false);
        break;
    }
    this.nextDialog();
    this.refresh();
  }

  /** Down into the base, if nothing on the map is waiting for an answer. */
  private openBase(tab?: 'Archive'): void {
    const world = this.world;
    if (!world || !world.sited || fightOpen(world) || world.outcome) return;
    if (this.hud.dialogOpen) {
      // a report that is being read is done with; anything else has to be answered first
      if (!this.hud.dismissible) return this.sfx.deny();
      this.hud.closeDialog();
    }
    if (this.waiting.length > 0) return this.nextDialog();
    this.setSpeed(0);
    this.host.openBase(tab);
  }

  /* ---------- input ---------- */

  private point(event: MouseEvent): [number, number] {
    const rect = this.canvas.getBoundingClientRect();
    const ratio = this.canvas.width / Math.max(1, rect.width);
    return [(event.clientX - rect.left) * ratio, (event.clientY - rect.top) * ratio];
  }

  private bindInput(): void {
    const { canvas } = this;
    canvas.addEventListener('pointerdown', (event) => {
      if (!this.active || this.host.blocked()) return;
      canvas.setPointerCapture(event.pointerId);
      this.drag = { x: event.clientX, y: event.clientY, moved: false };
    });
    canvas.addEventListener('pointermove', (event) => {
      if (!this.active) return;
      const ratio = canvas.width / Math.max(1, canvas.getBoundingClientRect().width);
      if (this.drag) {
        const dx = event.clientX - this.drag.x;
        const dy = event.clientY - this.drag.y;
        if (!this.drag.moved && Math.hypot(dx, dy) <= DRAG_SLOP) return;
        this.drag = { x: event.clientX, y: event.clientY, moved: true };
        this.glide = null;
        this.globe.drag(dx * ratio, dy * ratio);
        return;
      }
      const world = this.world;
      const spot = this.globe.unproject(...this.point(event));
      if (!world || !spot) return this.hud.readout('');
      if (!world.sited && !this.hud.dialogOpen && isLand(spot)) {
        // the base, and its radar's ring, follow the pointer over land until a place is chosen
        here(world).lon = spot.lon;
        here(world).lat = spot.lat;
      }
      const lat = `${Math.abs(spot.lat).toFixed(1)}°${spot.lat >= 0 ? 'N' : 'S'}`;
      const lon = `${Math.abs(spot.lon).toFixed(1)}°${spot.lon >= 0 ? 'E' : 'W'}`;
      const where = `${regionAt(spot)?.name ?? 'Open sea'} · ${lat} ${lon} · ${inDaylight(spot, world.time) ? 'day' : 'night'}`;
      // while a new base is being placed, what to do stays in view
      this.hud.readout(this.founding ? `${FOUND_HINT} · ${where}` : where);
    });
    const release = (event: PointerEvent): void => {
      const drag = this.drag;
      this.drag = null;
      if (!this.active || !drag || drag.moved || this.host.blocked() || this.hud.dialogOpen) return;
      const world = this.world;
      if (world && this.founding) {
        const spot = this.globe.unproject(...this.point(event));
        if (!spot || !isLand(spot)) return this.hud.readout('That is the sea: a base has to go on land.');
        this.foundAt = spot;
        this.hud.showFounding(world, spot, newBaseCost(spot), cannotFound(world, spot));
        return;
      }
      if (world && !world.sited) {
        const spot = this.globe.unproject(...this.point(event));
        if (!spot || !isLand(spot)) return this.hud.readout('That is the sea: the base has to go on land.');
        here(world).lon = spot.lon;
        here(world).lat = spot.lat;
        this.hud.showSiting(world, spot, regionsInReach(spot, here(world).radar));
        return;
      }
      this.select(this.globe.pickAt(...this.point(event)), false);
    };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', () => (this.drag = null));
    canvas.addEventListener('wheel', (event) => {
      if (!this.active) return;
      event.preventDefault();
      this.globe.zoomBy(event.deltaY < 0 ? 1 : -1);
    }, { passive: false });
  }

  /** Handles a key. Returns true if the key was the map's. */
  onKey(code: string, repeat: boolean): boolean {
    if (repeat) return false;
    if (code === 'Space') {
      this.setSpeed(this.speed === 0 ? this.lastSpeed : 0);
      return true;
    }
    if (/^Digit[1-6]$/.test(code)) {
      this.setSpeed(Number(code.slice(5)));
      return true;
    }
    if (code === 'KeyB') {
      this.openBase();
      return true;
    }
    if (code === 'Equal' || code === 'NumpadAdd' || code === 'Minus' || code === 'NumpadSubtract') {
      this.globe.zoomBy(code === 'Equal' || code === 'NumpadAdd' ? 1 : -1);
      return true;
    }
    if (code === 'Escape') {
      if (this.founding && !this.hud.dialogOpen) this.setFounding(false);
      else if (this.selected && !this.hud.dialogOpen) this.select(null);
      else this.host.openMenu();
      return true;
    }
    return false;
  }

  /* ---------- the frame loop ---------- */

  /** One frame. `demo` turns the globe slowly with nothing else going on, behind the title screen. */
  frame(dt: number, demo = false): void {
    const world = this.world;
    this.time += dt;
    this.globe.resize();
    if (!world) return;

    if (demo) this.globe.lon += dt * 4;
    else if (!this.host.blocked()) {
      const fight = fightOpen(world);
      if (fight) {
        // an interception plays out in its own time, a second of it every tenth of a second
        if (!fight.result) {
          this.fightClock += dt;
          while (this.fightClock >= FIGHT_PACE && !fight.result) {
            this.fightClock -= FIGHT_PACE;
            this.fightSounds(stepDogfight(world, this.host.rng(), 1, fight));
          }
          this.hud.showFight(world, fight);
        }
      } else if (this.speed > 0 && !this.hud.dialogOpen) {
        this.handle(advance(world, this.host.rng(), SPEEDS[this.speed]! * dt));
        // a save at every midnight, so that little is ever lost
        const day = Math.floor(world.time / 86_400_000);
        if (day !== this.lastDay) {
          this.lastDay = day;
          this.host.save(false);
        }
      }
      if (this.glide && !this.globe.glideTo(this.glide, 1 - Math.exp(-dt * 6))) this.glide = null;
      this.sinceUpdate += dt;
      if (this.sinceUpdate > 0.25) {
        this.sinceUpdate = 0;
        this.refresh();
      }
    }
    this.globe.draw({ world, time: this.time, selected: demo ? null : this.selected });
  }
}
