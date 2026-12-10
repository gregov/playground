/* The game for a program to play: `area1207.agent` in the page. It reads what the player could see, as plain data,
 * and gives orders by unit and cell rather than by pixel; each order says what it came to once it has played out.
 * Everything goes through the same buttons and clicks a player has, with the same checks, sounds and saves: nothing
 * here changes the game but what a player could change. The parts that are rules, not wiring (what the squad knows,
 * the map as text) are in engine/known.ts. README, "For agents and scripts", has a short example. */

import type { Campaign, Cell, FireMode } from '../state/types.ts';
import { type Battle, planMove, reachOf, selectedUnit, whyNoWay } from '../engine/actions.ts';
import { accuracyOf, bodiesOf, modeOf, modesOf, muzzleOf, shotCost, shotOdds } from '../engine/ballistics.ts';
import { INTRUDERS } from '../engine/fleet.ts';
import { dirTowards } from '../engine/grid.ts';
import { hostileInView } from '../engine/combat.ts';
import { GEAR, gunIn, isUp, roundsIn } from '../engine/items.ts';
import { bodyPlace } from '../engine/body.ts';
import { MAP_LEGEND, friendlyFire, knownGround, mapText, shotsFrom } from '../engine/known.ts';
import { revivable } from '../engine/kit.ts';
import { canSeeUnit } from '../engine/los.ts';
import { SPEED_NAMES } from '../engine/world.ts';
import type { Game, JournalEntry } from './game.ts';
import type { HudAction } from './hud.ts';

export type Screen = 'title' | 'menu' | 'setup' | 'slots' | 'dev' | 'map' | 'base' | 'ground';

/** What the agent needs of the page: where things are, and the screen on show. */
export interface AgentHost {
  screen(): Screen;
  campaign(): Campaign | null;
  game: Game;
  /** The map's clock, as an index into its speeds. */
  speed(): number;
  /** The root of each screen's panels: where its buttons are. */
  roots: Record<'title' | 'map' | 'base' | 'ground', HTMLElement>;
}

/** One of the squad, in short: where it stands and what it has left. */
export interface Placed {
  id: number;
  x: number;
  y: number;
  z: number;
  facing: number;
  tu: number;
  energy: number;
  health: number;
  up: boolean;
}

/** What an order came to: whether it was carried out, why not if not, what the game said, what happened, and on the
 *  ground, the unit given the order and the whole squad as they are afterwards (no need to ask `state()` again). */
export interface Outcome {
  ok: boolean;
  reason?: string;
  said: string[];
  events: JournalEntry[];
  unit?: Placed;
  squad?: Placed[];
}

/** Every call, in a line each: `area1207.agent.help()`. */
const HELP = [
  'Anywhere: screen() · buttons() · press(act, arg?) · state() · events(since) · idle() · instant(on) · help()',
  'Ground, looking: map(z, window?, compact?) · reach(id) · route(id, cell) · odds(id, targetId, { mode, from }) · lookFrom(id, cell, mode?)',
  'Ground, orders: select(id) · move(id, cell) · moveSquad(id, cell, { leave, minHealth }) · fire(id, targetId or cell, mode) · throwAt(id, cell) · face(id, cell) · treat(medicId, patientId) · act(id, button, arg, cell?) · endTurn() · resetTurn()',
  'Map: state() · dialog() · press(act, arg) · waitFor({ hours, speed })',
  'A cell is { x, y, z }. A mode is snap, aimed or auto. Orders resolve once they have played out, with ok, reason, said, events, unit and squad.',
  'All of it, with what the state holds and the rules worth knowing: agents.txt, beside the game\'s page.',
] as const;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export class Agent {
  private readonly host: AgentHost;

  constructor(host: AgentHost) {
    this.host = host;
  }

  /* ---------- anywhere ---------- */

  /** The screen on show: the title, the pause menu, a new campaign's choices, the saves, the map, the base, the ground. */
  screen(): Screen {
    return this.host.screen();
  }

  /** The buttons on show, as a player sees them: what each does (`act`, `arg`), its words, and whether it can be pressed. */
  buttons(): { act: string; arg: string; label: string; disabled: boolean }[] {
    return this.visible().map((el) => ({
      act: el.dataset.act!, arg: el.dataset.arg ?? '',
      label: (el.textContent ?? '').replace(/\s+/g, ' ').trim() || el.title || el.getAttribute('aria-label') || '',
      disabled: (el as HTMLButtonElement).disabled === true,
    }));
  }

  /** Presses a button on show, as a click on it would: the first whose `act` (and `arg`, if given) match. */
  async press(act: string, arg?: string | number): Promise<Outcome> {
    const el = this.visible().find((b) => b.dataset.act === act && (arg === undefined || (b.dataset.arg ?? '') === String(arg)));
    if (!el) return { ok: false, reason: `No button "${act}"${arg === undefined ? '' : ` (${arg})`} on show`, said: [], events: [] };
    if ((el as HTMLButtonElement).disabled) return { ok: false, reason: `"${act}" cannot be pressed now`, said: [], events: [] };
    return this.order(() => {
      el.click();
      return null;
    });
  }

  /** Every call, in a line each. */
  help(): readonly string[] {
    return HELP;
  }

  /** Waits until nothing is playing out on the ground. */
  async idle(): Promise<void> {
    await this.host.game.whenSettled();
  }

  /** Orders on the ground played out with no animation (true), or as they are watched (false). */
  instant(on: boolean): void {
    this.host.game.instant = on;
  }

  /* ---------- the ground ---------- */

  /** Everything the squad knows: its own units in full, who is in view, what lies where it has looked, the orders.
   *  On the map, the map's own state instead. */
  state(): unknown {
    const battle = this.battle();
    if (battle) return { screen: this.screen(), ...knownGround(battle), busy: !this.host.game.settled };
    return { screen: this.screen(), ...(this.mapState() ?? {}) };
  }

  /** One level of the site as text, as far as it has been seen, with what its characters mean; a window of it if
   *  asked for. With walls, two characters to a cell each way; `compact`, one to a cell and no walls. The rows and
   *  the legend hold letters and plain signs only. */
  map(z = 0, window?: { x0?: number; y0?: number; x1?: number; y1?: number }, compact = false): {
    layout: string; legend: readonly (readonly [string, string])[]; rows: string[];
  } {
    const battle = this.need();
    const { map } = battle.game.mission;
    const x0 = window?.x0 ?? 0;
    const y0 = window?.y0 ?? 0;
    return {
      layout: compact
        ? `One character to a cell. Row r is y ${y0} plus r, column c is x ${x0} plus c. Walls are left out: route() knows them.`
        : `Two characters to a cell. Cell (x, y) is at row 2(y minus ${y0}) plus 1, column 2(x minus ${x0}) plus 1, counting from 0. The character above it is its north wall, the one to its left its west wall.`,
      legend: MAP_LEGEND,
      rows: mapText(battle, Math.max(0, Math.min(map.levels - 1, z)), window, compact),
    };
  }

  /** How each hostile in view would look from a cell, before going there: in sight or not, the chance of a hit with
   *  that kind of shot, and whether what is left after the walk and turning to it pays for the shot. With the walk
   *  there, or why there is none. */
  lookFrom(unitId: number, at: Cell, mode?: FireMode): Record<string, unknown> {
    const battle = this.need();
    const unit = this.squadUnit(battle, unitId);
    const here = at.x === unit.x && at.y === unit.y && at.z === unit.z;
    const plan = here ? null : planMove(battle, unit, at);
    return {
      walk: here ? { tu: 0, tuLeft: unit.tu } : plan ? { tu: plan.total, affordable: plan.affordable === plan.steps.length, tuLeft: unit.tu - plan.total } : { reason: whyNoWay(battle, unit, at) },
      targets: shotsFrom(battle, unit, at, mode, plan),
    };
  }

  /** Where an operative can get to this turn, and for how many time units: every cell, nearest first. */
  reach(unitId: number): { x: number; y: number; z: number; tu: number }[] {
    const battle = this.need();
    const unit = this.squadUnit(battle, unitId);
    const costs = reachOf(battle, unit);
    const { map } = battle.game.mission;
    const out: { x: number; y: number; z: number; tu: number }[] = [];
    for (let i = 0; i < costs.length; i++) {
      if (costs[i]! < 0) continue;
      out.push({ x: i % map.w, y: Math.floor(i / map.w) % map.h, z: Math.floor(i / (map.w * map.h)), tu: costs[i]! });
    }
    return out.sort((a, b) => a.tu - b.tu);
  }

  /** The way to a cell: its steps, what it costs, how many steps are paid for; or why there is none. */
  route(unitId: number, to: Cell): { steps: Cell[]; tu: number; affordable: number; tuLeft: number } | { reason: string } {
    const battle = this.need();
    const unit = this.squadUnit(battle, unitId);
    const plan = planMove(battle, unit, to);
    if (!plan) return { reason: whyNoWay(battle, unit, to) };
    return { steps: plan.steps.map((s) => ({ x: s.x, y: s.y, z: s.z })), tu: plan.total, affordable: plan.affordable, tuLeft: unit.tu - plan.total };
  }

  /** A shot at someone in view: the chance of a hit with that kind of shot, what it costs, whether the shooter itself
   *  sees the target, what stops the shots that miss, and friendly fire: who of the squad, or townspeople in view, a
   *  stray round could hit or an explosive round's blast would catch. From where the shooter stands, or `from` another
   *  cell, as if it stood there (standing up, facing the target). */
  odds(unitId: number, targetId: number, options: { mode?: FireMode; from?: Cell } = {}): Record<string, unknown> {
    const battle = this.need();
    const { mission } = battle.game;
    const { map } = mission;
    const unit = this.squadUnit(battle, unitId);
    const target = mission.units.find((u) => u.id === targetId && battle.spotted.has(u.id));
    if (!target) return { reason: 'Nobody in view by that id' };
    const held = gunIn(unit);
    const mode = options.mode ?? modesOf(unit)[0];
    if (!held || !mode || !modesOf(unit).includes(mode)) return { reason: `No ${options.mode ?? ''} shot with what is in hand`.replace('  ', ' ') };
    const at = options.from ?? unit;
    // from another cell: standing there, as a walk leaves it, and turned to the target
    const there = options.from
      ? { ...unit, x: at.x, y: at.y, z: at.z, kneeling: false, facing: dirTowards(target.x - at.x, target.y - at.y) ?? unit.facing }
      : unit;
    const bodies = bodiesOf(map, mission.units.filter((u) => u.faction === 'squad' || battle.spotted.has(u.id)).map((u) => (u.id === unit.id ? there : u)));
    const body = bodies.find((b) => b.id === target.id)!;
    const odds = shotOdds(map, bodies, unit.id, muzzleOf(map, there), body, accuracyOf(there, mode));
    const def = modeOf(unit, mode)!;
    const fired = Math.max(1, Math.min(def.rounds, roundsIn(held.item)));
    const stopped = odds.stoppedBy;
    const ammo = held.item.clip ? GEAR[held.item.clip.kind].ammo : undefined;
    const blast = ammo?.effect === 'blast' && ammo.blast?.kind === 'he' ? { at: { x: body.x, y: body.y, z: body.bottom }, radius: ammo.blast.radius } : undefined;
    const risk = friendlyFire(battle, odds, fired, blast);
    return {
      mode, tu: shotCost(unit, mode), chance: Math.round((1 - (1 - odds.chance) ** fired) * 100) / 100, eachRound: odds.chance,
      sees: canSeeUnit(map, there, target),
      outOfRange: odds.outOfRange,
      stoppedBy: stopped === null ? null : stopped.kind === 'unit' ? { kind: 'unit', unitId: stopped.unitId }
        : stopped.kind === 'ground' ? { kind: 'ground' } : stopped.kind === 'none' ? null
        : { kind: stopped.kind, ...this.cellOf(stopped.index), ...(stopped.kind === 'wall' ? { side: stopped.side } : {}) },
      friendlyFire: risk.map((r) => ({ unitId: r.id, name: r.name, chance: r.chance, inBlast: r.inBlast })),
    };
  }

  /** Picks an operative. */
  async select(unitId: number): Promise<Outcome> {
    return this.order(() => this.host.game.pick(unitId), unitId);
  }

  /** An operative walks to a cell. */
  async move(unitId: number, to: Cell): Promise<Outcome> {
    return this.order(() => this.withUnit(unitId, (battle, unit) => {
      const plan = planMove(battle, unit, to);
      if (!plan) return whyNoWay(battle, unit, to);
      if (plan.affordable === 0) return plan.tired ? 'Too tired to go on' : 'Not enough time units';
      this.host.game.clickCell(to);
      return null;
    }), unitId);
  }

  /** An operative walks to a cell and the rest of the squad follows, as with Shift held: with no hostile in view.
   *  `leave` names those who stay where they are; `minHealth` (a share of their full health, 0.5 for half) leaves
   *  behind those hurt worse than that. Those marked done stay too, as on the screen. */
  async moveSquad(unitId: number, to: Cell, options: { leave?: number[]; minHealth?: number } = {}): Promise<Outcome> {
    return this.order(() => this.withUnit(unitId, (battle, unit) => {
      if (hostileInView(battle)) return 'Not with a hostile in view: one at a time now';
      const plan = planMove(battle, unit, to);
      if (!plan) return whyNoWay(battle, unit, to);
      if (plan.affordable === 0) return plan.tired ? 'Too tired to go on' : 'Not enough time units';
      const leave = new Set(options.leave ?? []);
      const least = options.minHealth ?? 0;
      this.host.game.clickCell(to, 0, true, (u) => !leave.has(u.id) && u.health >= least * u.stats.health);
      return null;
    }), unitId);
  }

  /** A medic treats someone with a medkit: themselves, or someone of the squad right next to them, standing or
   *  lying; or brings back one who died, while `reviveTurns` in their state is above 0. The medkit is taken into a
   *  free hand first, from wherever it is carried, as its box on the screen does. */
  async treat(medicId: number, patientId: number): Promise<Outcome> {
    return this.order(() => this.withUnit(medicId, (battle, medic) => {
      const { mission } = battle.game;
      const patient = mission.units.find((u) => u.id === patientId && u.faction === 'squad');
      if (!patient) return 'Nobody of the squad to treat by that id';
      if (patient.health <= 0 && !revivable(mission, patient)) return `${patient.name} is dead, and it is too late to bring them back`;
      const where = (u: typeof medic): string | null => {
        const usable = (i: { kind: string; uses?: number } | null): boolean => i?.kind === 'medkit' && (i.uses ?? 0) > 0;
        const hand = ([u.hand, u.hand === 0 ? 1 : 0] as const).find((n) => usable(u.hands[n]));
        if (hand !== undefined) return `hand:${hand}`;
        const belt = u.belt.findIndex(usable);
        if (belt >= 0) return `belt:${belt}`;
        const pack = u.pack.findIndex(usable);
        return pack >= 0 ? `pack:${pack}` : null;
      };
      const place = where(medic);
      if (!place) return `${medic.name} has no medkit with uses left`;
      const lying = !isUp(patient) ? bodyPlace(mission, patient.id)?.cell : null;
      const cell = lying ?? { x: patient.x, y: patient.y, z: patient.z };
      this.host.game.press('use', place);
      this.host.game.clickCell(cell);
      return null;
    }), medicId);
  }

  /** An operative fires at someone in view (by id) or at a cell, with that kind of shot. */
  async fire(unitId: number, target: number | Cell, mode: FireMode = 'snap'): Promise<Outcome> {
    return this.order(() => this.withUnit(unitId, (battle) => {
      const at = typeof target === 'number' ? battle.game.mission.units.find((u) => u.id === target && battle.spotted.has(u.id)) : target;
      if (!at) return 'Nobody in view by that id';
      this.host.game.press(mode as HudAction);
      this.host.game.clickCell({ x: at.x, y: at.y, z: at.z });
      return null;
    }), unitId);
  }

  /** An operative throws what is in its hand at a cell. */
  async throwAt(unitId: number, at: Cell): Promise<Outcome> {
    return this.order(() => this.withUnit(unitId, () => {
      this.host.game.press('throw');
      this.host.game.clickCell(at);
      return null;
    }), unitId);
  }

  /** An operative turns to face a cell. */
  async face(unitId: number, at: Cell): Promise<Outcome> {
    return this.order(() => this.withUnit(unitId, () => {
      this.host.game.clickCell(at, 2);
      return null;
    }), unitId);
  }

  /** A button of the panels on the ground, for an operative: 'kneel', 'door', 'reload', 'reserve' (Keep), 'hold'
   *  (hold fire), 'done', 'prime', 'use', 'strike', and so on; then, for those that wait for one, a click on a cell. */
  async act(unitId: number, action: string, arg = '', then?: Cell): Promise<Outcome> {
    return this.order(() => this.withUnit(unitId, () => {
      this.host.game.press(action as HudAction, arg);
      if (then) this.host.game.clickCell(then);
      return null;
    }), unitId);
  }

  /** The squad's turn ends: the other side's turn plays out, and the order comes back when the squad's begins. */
  async endTurn(): Promise<Outcome> {
    return this.order(() => {
      if (!this.battle()) return 'No mission on the ground';
      this.host.game.press('endTurn');
      return null;
    });
  }

  /** Back to the start of the squad's turn: once a turn. */
  async resetTurn(): Promise<Outcome> {
    return this.order(() => this.host.game.resetNow());
  }

  /** What has happened since an entry of the journal (0: since the mission began), as far as the squad knows. */
  events(since = 0): JournalEntry[] {
    return this.host.game.journalSince(since);
  }

  /* ---------- the map ---------- */

  /** Runs the clock until something happens there: a dialog opens, or a line is written in the map's log, or so many
   *  hours go by, or the screen changes. At a speed from 1 (5 seconds a second) to 6 (a day). */
  async waitFor(options: { hours?: number; speed?: number } = {}): Promise<{ why: string; log: string[] }> {
    const world = this.host.campaign()?.world;
    if (!world || this.screen() !== 'map') return { why: 'Not on the map', log: [] };
    const start = world.time;
    const logged = world.log.length;
    const screen = this.screen();
    const hours = options.hours ?? 24;
    await this.press('speed', Math.max(1, Math.min(SPEED_NAMES.length - 1, options.speed ?? 4)));
    for (;;) {
      await sleep(100);
      const said = world.log.slice(logged).map((d) => d.text);
      if (this.screen() !== screen) return { why: 'The screen changed', log: said };
      if (this.dialog()) return { why: 'A dialog is open', log: said };
      if (said.length) return { why: 'Something happened', log: said };
      if (world.time - start >= hours * 3_600_000) return { why: `${hours} hours went by`, log: said };
      if (this.host.speed() === 0) return { why: 'The clock stopped', log: said };
    }
  }

  /** The dialog open on the map, if one is: its words and its buttons. */
  dialog(): { text: string; buttons: { act: string; arg: string; label: string; disabled: boolean }[] } | null {
    const box = this.host.roots.map.querySelector<HTMLElement>('[data-ref="dialog"]');
    if (!box || box.classList.contains('hidden')) return null;
    return {
      text: (box.textContent ?? '').replace(/\s+/g, ' ').trim(),
      buttons: [...box.querySelectorAll<HTMLElement>('[data-act]')].map((el) => ({
        act: el.dataset.act!, arg: el.dataset.arg ?? '', label: (el.textContent ?? '').replace(/\s+/g, ' ').trim(), disabled: (el as HTMLButtonElement).disabled === true,
      })),
    };
  }

  /* ---------- the wiring ---------- */

  private battle(): Battle | null {
    return this.screen() === 'ground' ? this.host.game.current : null;
  }

  private need(): Battle {
    const battle = this.battle();
    if (!battle) throw new Error('No mission on the ground');
    return battle;
  }

  private squadUnit(battle: Battle, unitId: number) {
    const unit = battle.game.mission.units.find((u) => u.id === unitId && u.faction === 'squad');
    if (!unit) throw new Error(`Nobody of the squad has id ${unitId}`);
    return unit;
  }

  private cellOf(i: number): Cell {
    const { map } = this.need().game.mission;
    return { x: i % map.w, y: Math.floor(i / map.w) % map.h, z: Math.floor(i / (map.w * map.h)) };
  }

  /** Picks the operative first, then gives the order; why not, if it cannot be given. */
  private withUnit(unitId: number, give: (battle: Battle, unit: NonNullable<ReturnType<typeof selectedUnit>>) => string | null): string | null {
    const battle = this.battle();
    if (!battle) return 'No mission on the ground';
    this.host.game.clearArmed();
    if (battle.game.mission.selectedId !== unitId) {
      const refused = this.host.game.pick(unitId);
      if (refused) return refused;
    }
    const unit = selectedUnit(battle.game.mission);
    if (!unit) return 'Nobody selected';
    return give(battle, unit);
  }

  /** Gives an order, listens to what the game says while it plays out, and comes back once it has. An order the game
   *  turned down (a line in red in the log, and nothing changed) comes back as not done, with that line as the reason.
   *  On the ground, the unit given it and the whole squad come back as they are afterwards. */
  private async order(give: () => string | null, unitId?: number): Promise<Outcome> {
    const game = this.host.game;
    const said: string[] = [];
    const refusals: string[] = [];
    const from = game.journalSince(0).at(-1)?.seq ?? 0;
    const before = JSON.stringify(this.placed());
    game.listen((text, tone) => {
      said.push(text);
      if (tone === 'bad') refusals.push(text);
    });
    try {
      const refused = give();
      if (refused) return { ok: false, reason: refused, said, events: [], ...this.after(unitId) };
      await sleep(0);
      await game.whenSettled();
      const events = game.journalSince(from);
      // nothing moved, and nothing happened but the game saying no
      const unchanged = JSON.stringify(this.placed()) === before && events.every((e) => e.event.type === 'denied');
      if (unchanged && refusals.length) {
        game.clearArmed();
        return { ok: false, reason: refusals[0]!.replace(/\.$/, ''), said, events, ...this.after(unitId) };
      }
      return { ok: true, said, events, ...this.after(unitId) };
    } finally {
      game.listen(null);
    }
  }

  /** The squad as it stands, in short; nothing off the ground. */
  private placed(): Placed[] {
    const battle = this.battle();
    if (!battle) return [];
    return battle.game.mission.units.filter((u) => u.faction === 'squad').map((u) => ({
      id: u.id, x: u.x, y: u.y, z: u.z, facing: u.facing, tu: u.tu, energy: u.energy, health: u.health, up: isUp(u),
    }));
  }

  private after(unitId?: number): { unit?: Placed; squad?: Placed[] } {
    const squad = this.placed();
    if (squad.length === 0) return {};
    const unit = squad.find((u) => u.id === unitId);
    return unit ? { unit, squad } : { squad };
  }

  /** The buttons a player can see on the screen on show. */
  private visible(): HTMLElement[] {
    const screen = this.screen();
    const root = screen === 'map' ? this.host.roots.map : screen === 'base' ? this.host.roots.base : screen === 'ground' ? this.host.roots.ground : this.host.roots.title;
    // the map's dialog is drawn over it, and the guide over every screen: both are part of what is on show
    const extra = document.getElementById('guide');
    return [...root.querySelectorAll<HTMLElement>('[data-act]'), ...(extra ? [...extra.querySelectorAll<HTMLElement>('[data-act]')] : [])]
      .filter((el) => el.getClientRects().length > 0);
  }

  /** The map as the player sees it: the date, the clock, money, the bases and aircraft, the contacts the radars have,
   *  the sites known, the fights going on, and any dialog. */
  private mapState(): Record<string, unknown> | null {
    const world = this.host.campaign()?.world;
    if (!world) return null;
    const clock = this.host.roots.map.querySelector('[data-ref="clock"]')?.textContent ?? '';
    return {
      date: clock, time: world.time, speed: SPEED_NAMES[this.host.speed()], funds: world.funds, score: world.score,
      bases: world.bases.map((b) => ({ id: b.id, name: b.name, lat: b.lat, lon: b.lon })),
      aircraft: world.craft.map((c) => ({
        id: c.id, name: c.name, kind: c.kind, base: c.base, status: c.status, target: c.target, fuel: c.fuel, hull: c.hull,
        weapons: c.weapons, ammo: c.ammo, lat: c.lat, lon: c.lon,
      })),
      contacts: world.intruders.filter((i) => i.detected).map((i) => ({
        id: i.id, kind: i.kind, name: INTRUDERS[i.kind].name, state: i.state, lat: i.lat, lon: i.lon, region: i.region,
      })),
      sites: world.sites.filter((s) => s.known).map((s) => ({ id: s.id, kind: s.kind, cause: s.cause, lat: s.lat, lon: s.lon, region: s.region, expires: s.expires })),
      fights: world.dogfights.map((f) => ({ intruderId: f.intruderId, craft: f.craft.map((c) => c.id), distance: f.distance, stance: f.stance, result: f.result, minimised: f.minimised })),
      away: world.away,
      log: world.log.slice(-10).map((d) => d.text),
      dialog: this.dialog(),
    };
  }
}

