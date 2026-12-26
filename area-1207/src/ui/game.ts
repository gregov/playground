/* The controller for a mission on the ground: turns clicks and keys into orders, plays out what
 * follows one beat at a time (a step, a shot in flight, the other side's turn) and keeps the panels
 * up to date. It owns no rules: those are all in src/engine. Starting, saving and what comes after
 * a mission belong to whoever hosts it (see app.ts). */

import type { BodyPart, Cell, Dir, Faction, FireMode, Item, ObjectiveId, Unit, ViewState } from '../state/types.ts';
import { type Settings, saveSettings } from '../state/save.ts';
import {
  type Battle, type GameEvent, type MovePlan, canKeep, doorNear, faceCell, keepCost, openBattle, overwatch, planLift, planMove, reachOf, reserveOf,
  selectedUnit, squadOf, toggleKneel, turnUnit, useDoor, whyNoWay,
} from '../engine/actions.ts';
import { endTurn } from '../engine/ai.ts';
import {
  type Impact, RANGE, type Vec3, accuracyOf, bodiesOf, cellAim, centreOf, lineOfFire, modeOf, modesOf, muzzleOf, shotCost, shotOdds,
  strayOdds,
} from '../engine/ballistics.ts';
import { bodyPlace } from '../engine/body.ts';
import { type Beat, type Script, hostileInView, moveSquad, shoot, walk, withdraw } from '../engine/combat.ts';
import { arcOf, cannotThrow, prime, throwAim, throwCost, throwItem } from '../engine/explosives.ts';
import { dirTowards, idx, isIndoors, turnSteps, unitAt } from '../engine/grid.ts';
import {
  BELT_SIZE, GEAR, HEAL_TU, PACK_SIZE, PRIME_TU, type Place, RELOAD_TU, REVIVE, SCAN_RANGE, type Slot, describe, gunIn, heldBy, isUp,
  moveCost, roundsIn, totalWounds, weightOf,
} from '../engine/items.ts';
import type { Step } from '../engine/movement.ts';
import { PSI_TU, cannotPsi, psiAttack, psiChance } from '../engine/psi.ts';
import {
  cannotHeal, cannotMove, cannotStrike, clipFor, groundAt, heal, itemIn, meleeCost, moveItem, reload, reloadCost, reviveTurnsLeft, scan,
  scanCost, strikeAt, swapCost, swapHand, swapItem,
} from '../engine/kit.ts';
import { onLandingZone, summarize, surveyed } from '../engine/mission.ts';
import { canSeeUnit } from '../engine/los.ts';
import { type AtRisk, friendlyFire, shotsFrom } from '../engine/known.ts';
import { COST, F, FLOORS, O, OBJECTS, WALLS } from '../engine/tiles.ts';
import type { Place as SoundPlace, Sfx, Them } from '../audio/sfx.ts';
import { placeOf } from '../audio/places.ts';
import type { GroundMood } from '../audio/music.ts';
import { Camera } from '../render/camera.ts';
import { drawMinimap, drawSiteMap } from '../render/minimap.ts';
import { type Aim, type Effect, type Preview, Renderer, type Tracer, type Walk } from '../render/renderer.ts';
import type { Atlas } from '../render/sprites.ts';
import { Hud, type HudAction, type InventoryView, type KitGroup, type KitOrder, type Tone, outcomeTitle } from './hud.ts';


/** Seconds a unit takes over one step, at the middle speed. */
const STEP_TIME = 0.15;
const DIAGONAL_TIME = 0.2;
const CLIMB_TIME = 0.26;
/** Cells a shot covers in a second, at the middle speed. */
const SHOT_SPEED = 55;
/** How fast the keys move the view, in screen pixels a second, at the middle speed. */
const PAN_SPEED = 620;
/** What each setting from 1 to 6 does to the time a step or a shot takes, and to how fast the view moves. */
const PACE = [1.9, 1.45, 1.15, 1, 0.7, 0.45];
const SCROLL = [0.45, 0.7, 1, 1.4, 1.9];
/** How close to the edge of the screen the pointer has to be to scroll the view, in screen pixels. */
const EDGE = 14;
/** A press that travels less than this many screen pixels is a click, not a drag. */
const DRAG_SLOP = 6;

/** What the mission screen asks of whoever is running it. */
export interface TacticalHost {
  /** Is something of the host's on top (the title, the pause menu)? Then nothing moves and nothing is clicked. */
  blocked(): boolean;
  save(announce: boolean): void;
  openMenu(): void;
  /** The player has read the summary and wants to go on. */
  finish(): void;
  /** What the button that does that says. */
  finishLabel(): string;
}

const sameCell = (a: Cell | null, b: Cell | null): boolean =>
  a === b || (a !== null && b !== null && a.x === b.x && a.y === b.y && a.z === b.z);

/** The orders that are given to one thing the operative carries: from its box, or by a key. */
const KIT_ORDERS: ReadonlySet<HudAction> = new Set<HudAction>(['snap', 'aimed', 'auto', 'reload', 'prime', 'throw', 'strike', 'use', 'control']);
const SHOTS: Record<FireMode, { label: string; text: string; key: string }> = {
  snap: { label: 'Snap', text: 'quick and cheap, not very accurate', key: 'Z' },
  aimed: { label: 'Aimed', text: 'slow and accurate', key: 'X' },
  auto: { label: 'Burst', text: 'three rounds, each one wild. Best up close', key: 'V' },
};

/** Where a box's thing is, from what its buttons say: a hand ('0', '1'), or a place on the belt or in the pack. */
function placeFrom(at: string): Place | null {
  if (at === '0' || at === '1') return { at: 'hand', hand: at === '1' ? 1 : 0 };
  const [where, n] = at.split(':');
  return (where === 'belt' || where === 'pack') && n !== undefined ? { at: where, index: Number(n) } : null;
}

/** The hand something off the belt or out of the pack goes into: the one in use if it is empty, or else the other. */
function freeHand(unit: Unit): 0 | 1 | null {
  for (const n of [unit.hand, unit.hand === 0 ? 1 : 0] as const) if (!unit.hands[n]) return n;
  return null;
}

/** The hand something off the belt or out of the pack goes into, and whether what that hand holds has to change
 *  places with it first, both hands being full. Null if neither hand can take it. */
function intoHand(unit: Unit, place: Place): { hand: 0 | 1; swap: boolean } | null {
  const free = freeHand(unit);
  if (free !== null) return { hand: free, swap: false };
  const swap = swapHand(unit, place);
  return swap === null ? null : { hand: swap, swap: true };
}

/** The operative as it would be with the thing in a place in a hand, and that hand the one in use: what the orders
 *  for it would cost then. With `swap`, what the hand held goes where the thing was. A copy: the operative itself
 *  is not changed. */
function takenUp(unit: Unit, place: Place, hand: 0 | 1, swap = false): Unit {
  if (place.at === 'hand') return { ...unit, hand: place.hand };
  const item = place.at === 'belt' ? unit.belt[place.index] : place.at === 'pack' ? unit.pack[place.index] : undefined;
  const hands: Unit['hands'] = [unit.hands[0], unit.hands[1]];
  const held = hands[hand];
  hands[hand] = item ?? null;
  const left = <T,>(list: T[], at: Place['at']): T[] =>
    place.at !== at ? list : swap && held ? list.map((x, i) => (i === place.index ? held as T : x)) : list.filter((_, i) => i !== place.index);
  return { ...unit, hand, hands, belt: left(unit.belt, 'belt'), pack: left(unit.pack, 'pack') };
}

/** Those of them that have a voice. */
const VOICED: ReadonlySet<string> = new Set<Them>(['skitter', 'warder', 'drifter']);
/** Within this many cells of their power source the hum is as loud as it gets; past the second, it is not heard. */
const HUM_FULL = 4;
const HUM_GONE = 14;

/** What the log says when an order to find something is met: what it means, beyond a line struck through. */
const FOUND: Partial<Record<ObjectiveId, string>> = {
  locate: 'Their craft is in sight. The site map marks it on every level.',
  enter: 'The squad is aboard their craft.',
  core: 'Their power source is in sight. It goes home with the squad when the site is secured.',
}

/** Something the squad saw happen, or that happened to it: the event as the rules gave it, the turn and side it
 *  happened in, and what the log said about it. */
export interface JournalEntry {
  seq: number;
  turn: number;
  side: Faction;
  event: GameEvent;
  text: string;
  tone: Tone;
}

/** Events too small to be worth an entry: a footstep, a turn on the spot, ground coming into view. */
const UNRECORDED = new Set<GameEvent['type']>(['step', 'turn', 'revealed']);
/** Events everyone knows of, seen or not. */
const ANNOUNCED = new Set<GameEvent['type']>(['side', 'newTurn', 'ended', 'objective', 'spotted', 'cleared', 'hunt']);

export class Game {
  /** How the mission's place sounds, and where their power source is (a cell index, or -1): worked out on entering. */
  private place: SoundPlace = { kind: 'map' };
  private core = -1;
  /** Is it the other side's turn (theirs, then the townspeople's)? From the turn passing to them until the next of ours. */
  private theirTurn = false;
  /** Is this the screen the player is looking at? When it is not, it draws nothing and hears nothing. */
  active = false;
  private battle: Battle | null = null;
  private readonly canvas: HTMLCanvasElement;
  private readonly root: HTMLElement;
  private readonly camera = new Camera();
  private readonly renderer: Renderer;
  private readonly hud: Hud;
  private readonly sfx: Sfx;
  private readonly settings: Settings;
  private readonly host: TacticalHost;

  private hover: Cell | null = null;
  private hoverOk = false;
  /** What the squad has seen happen this mission, an entry for each thing, numbered from the first: the turn report
   *  and the agents' interface read it. Kept here, not in the save. */
  private journal: JournalEntry[] = [];
  private seq = 0;
  /** The entry for the event being handled, which the log's words for it are added to. */
  private entry: JournalEntry | null = null;
  /** Where the journal stood when the squad ended its turn: what came after is the next turn's report. */
  private reportFrom: number | null = null;
  /** The squad's turn as it began, to go back to once a turn: the mission and the dice, and where the journal stood.
   *  Kept in memory only: after the page is loaded again, there is none until the next turn. */
  private turnStart: { turn: number; mission: string; rng: number; seq: number } | null = null;
  /** The turn the squad last went back to the start of: once a turn. */
  private resetTurnUsed: number | null = null;
  /** Something has been done since the turn began; and Reset turn has been pressed once, to be pressed again. */
  private acted = false;
  private resetArmed = false;
  private plan: MovePlan | null = null;
  /** Over each hostile in view, while a walk is planned: how it would look from the end of it. */
  private previews: Preview[] = [];
  private reach: Int16Array | null = null;
  /** What a click would fire at, when the pointer is on a target. */
  private aim: Aim | null = null;
  private aimPoint: Vec3 | null = null;

  /** The order being played out, and what is on screen for its current beat. */
  private script: Script | null = null;
  private walk: Walk | null = null;
  private walkTime = STEP_TIME;
  private tracers: Tracer[] = [];
  private tracerTime = 0.1;
  private hold = 0;
  private effects: Effect[] = [];
  /** Set by a click while an operative is walking: it stops at the next tile. */
  private halt = false;
  private saveWhenDone = false;

  private turnMode = false;
  /** A kind of shot armed for the next click, wherever it lands. */
  private armed: FireMode | null = null;
  /** Another order waiting for its click: a throw at a tile, a blow at someone next door, a medkit for someone. */
  private pending: 'throw' | 'strike' | 'use' | null = null;
  /** With a psi lens in hand: what a push at a hostile is to do. */
  private psiMode: 'panic' | 'control' = 'panic';
  /** The fuse chooser is open. */
  private fusing = false;
  /** On a touch screen the first tap on a tile shows what would happen and the second one does it. */
  private tapped: Cell | null = null;
  private overlay: 'summary' | null = null;
  /** The inventory panel, with the thing picked up to move, if any. */
  private inventory: { picked: Place | null } | null = null;
  /** The level the map screen shows, while it is open. */
  private mapLevel: number | null = null;
  /** Every level drawn at once; the view goes back to choosing for itself when it is turned off. */
  private allLevels = false;
  /** Where the pointer is, for scrolling at the edge of the screen. */
  private pointer: { x: number; y: number; inside: boolean; down: boolean } = { x: 0, y: 0, inside: false, down: false };
  private readonly keys = new Set<string>();
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private drag: { x: number; y: number; moved: boolean; button: number; touch: boolean } | null = null;
  /** A walk is for the whole squad: with Shift held at the click, or with the Squad button on (for a touch screen). */
  private shiftHeld = false;
  /** The Squad button. Quick mode remembers it, and has it on to begin with. */
  private squadMode = false;
  /** For a click made by a program: the whole squad or one operative, whatever the settings say. */
  private whole: boolean | null = null;
  /** For a walk for the whole squad given by a program: who among the others goes. */
  private follows: ((unit: Unit) => boolean) | null = null;
  private pinch = 0;
  private wheel = 0;
  private time = 0;

  constructor(canvas: HTMLCanvasElement, hudRoot: HTMLElement, atlas: Atlas, sfx: Sfx, settings: Settings, host: TacticalHost) {
    this.canvas = canvas;
    this.root = hudRoot;
    this.sfx = sfx;
    this.settings = settings;
    this.host = host;
    this.renderer = new Renderer(canvas, atlas, this.camera);
    this.hud = new Hud(hudRoot, atlas, (action, arg) => this.act(action, arg), (id) => this.select(id, true));
    this.bindInput();
    this.root.hidden = true;
  }

  /* ---------- coming and going ---------- */

  /** Puts a mission on screen, new or loaded. */
  enter(battle: Battle, view: ViewState | null, restored = false): void {
    this.battle = battle;
    if (battle.game.mission.quick) this.squadMode = this.settings.squadMoves;
    this.resetArmed = false;
    if (!restored) {
      // a mission begun, or taken up again from a save: a new journal, and the turn's start known only if it is now
      this.journal = [];
      this.seq = 0;
      this.reportFrom = null;
      this.resetTurnUsed = null;
      this.turnStart = null;
      if (!view && battle.game.mission.side === 'squad' && !battle.game.mission.outcome) this.keepTurnStart();
    }
    this.place = placeOf(battle.game.mission);
    this.theirTurn = false;
    this.core = battle.game.mission.map.obj.indexOf(O.Core);
    this.script = null;
    this.walk = null;
    this.tracers = [];
    this.effects = [];
    this.hold = 0;
    this.hover = null;
    this.tapped = null;
    this.turnMode = false;
    this.armed = null;
    this.pending = null;
    this.fusing = false;
    this.overlay = null;
    this.inventory = null;
    this.mapLevel = null;
    this.allLevels = false;
    this.active = true;
    this.root.hidden = false;
    this.hud.clearLog();
    this.hud.showSummary(null);
    this.hud.showInventory(null);
    this.hud.showMap(null);
    this.camera.fit(battle.game.mission.map);
    if (view) this.camera.restore(view);
    else this.frameView();
    this.afterChange();
    if (battle.game.mission.outcome) this.showSummary();
    else if (!view) {
      const { mission } = battle.game;
      this.hud.banner(`Operation ${mission.codename}`);
      const OPENING: Record<NonNullable<typeof mission.kind>, string> = {
        wreck: 'The squad is on the ground. The craft is somewhere to the north, and it is not empty.',
        terror: 'The squad is on the ground. They are somewhere in the town, and so are the people who live there: mind where you fire.',
        outpost: 'The squad is down the lift. Their garrison is in the rooms ahead; the control room is at the far end.',
        infiltration: 'Two of the unit are in the park, in the dark. One of the shops across the street is theirs: watch where their patrols come and go. Smoke clears the street; a shot, a blast, or being seen raises the alarm.',
        defence: 'They are in the hangars. Everyone who can hold a gun is at the lift and in the quarters.',
      };
      this.hud.log(OPENING[mission.kind ?? 'wreck']);
      if (mission.map.night) this.hud.log('It is dark: past a few cells, only what is lit can be seen. They see in the dark.', 'warn');
      this.hud.log(mission.kind === 'defence' || mission.kind === 'outpost'
        ? 'Click a tile to walk there, a hostile to fire at it. I opens the card. The lift is the way out.'
        : 'Click a tile to walk there, a hostile to fire at it. I opens the card; spare gear lies on the landing zone.');
    }
  }

  /* ---------- for the agents' interface (ui/agent.ts) ---------- */

  /** The battle on screen, or none. */
  get current(): Battle | null {
    return this.battle;
  }

  /** Orders played out with nothing to watch: every beat at once, for a program in a hurry. */
  instant = false;
  private settledWaiters: (() => void)[] = [];

  /** Resolves once nothing is playing out: at once if nothing is. */
  whenSettled(): Promise<void> {
    if (this.script === null) return Promise.resolve();
    return new Promise((resolve) => this.settledWaiters.push(resolve));
  }

  /** A button on the panels, pressed: the same checks, sounds and saves as a click on it. */
  press(action: HudAction, arg = ''): void {
    this.act(action, arg);
  }

  /** A click on a cell of the site, as if the pointer were there: walking, firing what is armed, throwing, turning
   *  (button 2, a right click). With `squad`, a walk is for the whole squad, as with Shift held. The panels over the
   *  site (the card, the site map) are put away first. */
  clickCell(cell: Cell, button: 0 | 2 = 0, squad = false, follows?: (unit: Unit) => boolean): void {
    const battle = this.battle;
    if (!battle || !this.active) return;
    if (this.inventory || this.mapLevel !== null) {
      this.inventory = null;
      this.mapLevel = null;
      this.hud.showMap(null);
      this.afterChange();
    }
    if (this.overlay || this.host.blocked() || this.script || battle.game.mission.outcome) return;
    if (button === 2) {
      if (this.armed || this.turnMode || this.pending || this.fusing) {
        this.disarm();
        this.afterChange();
      } else this.order((b, unit) => faceCell(b, unit, cell.x, cell.y));
      return;
    }
    this.whole = squad;
    this.follows = follows ?? null;
    this.clickOn(cell, unitAt(battle.game.mission.units, cell.x, cell.y, cell.z), false);
    this.whole = null;
    this.follows = null;
  }

  /** Puts away whatever is armed or waiting for a click (a shot, a throw, a blow, the medkit, a turn), as a right
   *  click does, so that an order from a program starts from nothing. */
  clearArmed(): void {
    if (!this.armed && !this.pending && !this.turnMode && !this.fusing) return;
    this.disarm();
    this.afterChange();
  }

  /** Picks an operative, as a click on them would; why not, if not. */
  pick(unitId: number): string | null {
    const battle = this.battle;
    if (!battle) return 'No mission on the ground';
    const unit = battle.game.mission.units.find((u) => u.id === unitId);
    if (!unit || unit.faction !== 'squad') return 'Nobody of the squad by that id';
    if (!isUp(unit)) return `${unit.name} is down`;
    if (this.busy) return 'Something is playing out';
    this.select(unitId, false);
    return null;
  }

  /** Back to the start of the turn, without asking twice; why not, if it cannot be done. */
  resetNow(): string | null {
    if (!this.canReset) {
      const mission = this.battle?.game.mission;
      return !mission || mission.outcome ? 'The mission is over'
        : this.resetTurnUsed === mission.turn ? 'Already done once this turn'
        : !this.turnStart || this.turnStart.turn !== mission.turn ? 'The start of this turn is not known: it was loaded from a save'
        : !this.acted ? 'Nothing has been done this turn' : 'Something is playing out';
    }
    this.resetTurn();
    return null;
  }

  /** Every line the log writes from now on goes to this too; null to stop. */
  listen(to: ((text: string, tone: Tone) => void) | null): void {
    this.hud.onLog = to;
  }

  /** Takes the mission off the screen. */
  leave(): void {
    for (const resolve of this.settledWaiters.splice(0)) resolve();
    this.active = false;
    this.root.hidden = true;
    this.script = null;
    this.walk = null;
    this.tracers = [];
    this.keys.clear();
    this.sfx.burning(0, 0);
    this.sfx.humming(0);
  }

  /** Adds a line to the mission's log, on behalf of the host. */
  say(text: string, tone: 'info' | 'good' | 'warn' | 'bad' = 'info'): void {
    this.hud.log(text, tone);
  }

  /** Is the mission at rest, with nothing playing out? Only then can the game be saved. */
  get settled(): boolean {
    return this.script === null;
  }

  /** Where the camera is, to be saved with the game. */
  get view(): ViewState {
    return this.camera.save();
  }

  /** The names of the operatives a withdrawal would leave behind: those on their feet off the landing zone,
   *  and those lying anywhere nobody on the landing zone is carrying them. */
  leftBehind(): string[] {
    const battle = this.battle;
    if (!battle) return [];
    const { mission } = battle.game;
    const aboard = (u: Unit): boolean => {
      if (isUp(u)) return onLandingZone(mission, u);
      const place = bodyPlace(mission, u.id);
      if (!place) return false;
      return place.carrier ? onLandingZone(mission, place.carrier) : onLandingZone(mission, place.cell);
    };
    return mission.units.filter((u) => u.faction === 'squad' && u.health > 0 && !aboard(u)).map((u) => u.name);
  }

  /** The squad pulls out: the mission ends where it stands. */
  withdraw(): void {
    const battle = this.battle;
    if (!battle || this.script || battle.game.mission.outcome) return;
    this.react(withdraw(battle), true);
    this.finish();
  }

  /** Picks a zoom that shows about a dozen tiles across, and centres on the selected operative. */
  private frameView(): void {
    this.renderer.resize();
    const { camera } = this;
    camera.scale = Math.min(camera.maxScale, Math.max(1, Math.round(camera.viewW / (64 * 12))));
    camera.autoLevel = true;
    const unit = this.battle && selectedUnit(this.battle.game.mission);
    if (unit) camera.lookAt(unit.x, unit.y, unit.z, false);
    this.applyAutoLevel();
  }

  private showSummary(): void {
    if (!this.battle?.game.mission.outcome) return;
    this.overlay = 'summary';
    this.hud.showSummary(summarize(this.battle.game.mission), this.host.finishLabel());
  }

  /* ---------- keeping the screen in step with the state ---------- */

  private applyAutoLevel(): void {
    const battle = this.battle;
    if (battle && this.allLevels) {
      this.camera.autoLevel = false;
      this.camera.level = battle.game.mission.map.levels - 1;
      return;
    }
    if (!battle || !this.camera.autoLevel) return;
    const { map } = battle.game.mission;
    const unit = selectedUnit(battle.game.mission);
    this.camera.level = unit && isIndoors(map, unit.x, unit.y, unit.z) ? unit.z : map.levels - 1;
  }

  private get busy(): boolean {
    return this.script !== null || this.overlay !== null || this.host.blocked() || this.battle?.game.mission.outcome != null;
  }

  /** Is a panel over the map (the inventory, the map screen) that takes the clicks? */
  private get panel(): boolean {
    return this.inventory !== null || this.mapLevel !== null;
  }

  private updateHud(): void {
    const battle = this.battle;
    if (!battle) return;
    const { mission } = battle.game;
    const selected = selectedUnit(mission);
    const door = selected ? doorNear(battle, selected) : null;
    this.hud.update({
      mission,
      selected,
      surveyed: surveyed(mission),
      level: this.camera.level,
      autoLevel: this.camera.autoLevel,
      allLevels: this.allLevels,
      sound: this.settings.sound,
      reach: this.settings.showReach,
      turnMode: this.turnMode,
      door: door ? (door.open ? 'open' : 'closed') : null,
      doorCost: door && selected ? turnSteps(selected.facing, door.dir) * COST.turn + COST.door : null,
      rise: selected ? this.lift(selected, true)?.total ?? null : null,
      sink: selected ? this.lift(selected, false)?.total ?? null : null,
      busy: this.script !== null || mission.outcome !== null,
      kit: selected ? this.kitGroups(battle, selected) : [],
      strike: { cost: selected ? meleeCost(selected) : 0, ok: selected !== undefined && selected.kind !== 'platform' && selected.tu >= meleeCost(selected) },
      striking: this.pending === 'strike',
      keep: selected ? reserveOf(selected) : 0,
      // a reserve already set can always be cycled back off
      keepable: selected !== undefined && (selected.reserve !== 'none' || canKeep(selected)),
      contacts: [...battle.spotted].map((id) => mission.units.find((u) => u.id === id)).filter((u): u is Unit => u?.faction === 'hostile')
        .map((u) => ({ id: u.id, name: u.name })),
      hostileTurn: mission.side === 'hostile' && mission.outcome === null,
      over: mission.outcome !== null && this.script === null,
      canReset: this.canReset,
      resetArmed: this.resetArmed,
      squadMode: this.squadMode,
      quick: mission.quick ?? false,
      canWatch: selected !== undefined && keepCost(selected, 'snap') <= selected.tu,
      squadOk: !hostileInView(battle),
    });
    drawMinimap(this.hud.minimap, mission, battle.sight, this.camera.level);
    if (this.mapLevel !== null) drawSiteMap(this.hud.mapCanvas, mission, battle.sight, this.mapLevel, battle.spotted, 12);
    this.showInventory();
  }

  /** A box for each thing the operative can act with: both hands, then what on the belt and in the pack has an order
   *  of its own, one box for each kind of thing (the nearest to hand), and none for what a hand holds the same of. */
  private kitGroups(battle: Battle, unit: Unit): KitGroup[] {
    const { units } = battle.game.mission;
    const groups: KitGroup[] = [];
    const seen = new Set<string>();
    const places: Place[] = [
      { at: 'hand', hand: 0 }, { at: 'hand', hand: 1 },
      ...unit.belt.map((_, index): Place => ({ at: 'belt', index })),
      ...unit.pack.map((_, index): Place => ({ at: 'pack', index })),
    ];
    for (const place of places) {
      const item = place.at === 'hand' ? unit.hands[place.hand] : place.at === 'belt' ? unit.belt[place.index]! : unit.pack[place.index]!;
      const text = item ? describe(item, units) : '';
      const orders = item ? this.ordersFor(battle, unit, place, item) : [];
      if (place.at === 'hand') {
        const lit = unit.hand === place.hand;
        groups.push({ at: String(place.hand), where: place.hand === 0 ? 'R' : 'L', text, lit, orders, fusing: lit && this.fusing });
      } else if (orders.length > 0 && !seen.has(text)) {
        groups.push({ at: `${place.at}:${place.index}`, where: place.at === 'belt' ? 'Belt' : 'Pack', text, lit: false, orders, fusing: false });
      }
      if (text) seen.add(text);
    }
    return groups;
  }

  /** Every order a thing the operative carries can be given, what each costs and why it cannot be given now. For
   *  something on the belt or in the pack the price takes in getting it out into a free hand. */
  private ordersFor(battle: Battle, unit: Unit, place: Place, item: Item): KitOrder[] {
    const { mission } = battle.game;
    const def = GEAR[item.kind];
    const inHand = place.at === 'hand';
    const into = inHand ? null : intoHand(unit, place);
    const hand = inHand ? place.hand : into?.hand ?? null;
    const swap = into?.swap ?? false;
    const lit = inHand && unit.hand === place.hand;
    // both hands full: what one of them holds goes where this was, and this into that hand
    const draw = inHand ? 0 : swap ? swapCost(place.at) : moveCost(place.at, 'hand');
    // the operative with this in the hand in use, which is what each order is priced on
    const as = takenUp(unit, place, hand ?? 0, swap);
    const side = hand === 1 ? 'left' : 'right';
    const from = inHand ? ''
      : swap ? ` Both hands are full: the ${describe(unit.hands[hand!]!, mission.units).toLowerCase()} in the ${side} hand goes ${place.at === 'belt' ? 'on the belt' : 'in the pack'} in its place first: ${draw} TU of it.`
      : ` It comes ${place.at === 'belt' ? 'off the belt' : 'out of the pack'} into the ${side} hand first: ${draw} TU of it.`;
    const orders: KitOrder[] = [];
    const add = (act: HudAction, label: string, cost: number, why: string | null, on: boolean, title: string, mark = false): void => {
      const total = draw + cost;
      orders.push({
        act, label, cost: total, on: lit && on, mark: lit && mark, title: `${title}${from}`,
        why: why ?? (hand === null ? 'Both hands are full: put something away first (I)' : unit.tu < total ? 'Not enough time units' : null),
      });
    };
    if (def.gun) {
      // a plain click fires the kind of shot last chosen, or the gun's first if it has not that kind
      const modes = modesOf(as, item);
      const usual = modes.includes(this.settings.fireMode) ? this.settings.fireMode : modes[0];
      for (const mode of modes) {
        const shot = SHOTS[mode];
        add(mode, shot.label, shotCost(as, mode, item), roundsIn(item) <= 0 ? 'Out of ammunition: reload' : null, this.armed === mode,
          `${def.gun.modes[mode]!.name}: ${shot.text}. Arm it, then click a target (${shot.key}).`, this.armed === null && usual === mode);
      }
      if (def.gun.clips.length > 0) {
        const cost = reloadCost(mission, as);
        // a full gun needs no reload, unless there is another kind of round to change to
        const clip = item.clip;
        const next = clipFor(mission, as);
        const full = !!clip && clip.rounds >= GEAR[clip.kind].ammo!.rounds && (!next || next.item.kind === clip.kind);
        add('reload', 'Reload', cost ?? RELOAD_TU, cost === null ? 'No clip for it within reach' : full ? 'It is fully loaded' : null, false,
          'A fresh clip from the other hand, the belt, the pack or the ground, whichever is quickest (U).');
      }
    }
    const explosive = def.explosive;
    if (explosive && (item.fuse === null || item.fuse === undefined)) {
      add('prime', explosive.proximity ? 'Arm' : 'Prime', PRIME_TU, null, this.fusing,
        explosive.proximity ? 'Arm it: once it is on the ground it goes off when anyone moves next to it (J).'
          : 'Set the fuse: it goes off when the turns run out, wherever it is (J).');
    }
    if (item.kind === 'medkit') {
      add('use', 'Treat', HEAL_TU, (item.uses ?? 0) <= 0 ? 'It is used up' : null, this.pending === 'use',
        'Stop the two worst wounds bleeding and give some health back: then click the operative, or someone right next to them (Y).');
    }
    if (item.kind === 'sensor') {
      add('use', 'Sweep', scanCost(unit), null, false, `Where anything of theirs moved in their last turn, within ${SCAN_RANGE} cells, even through walls (Y).`);
    }
    if (item.kind === 'psiLens') {
      const untrained = (unit.stats.psiSkill ?? 0) > 0 ? null : 'Only a trained mind can use it';
      add('use', 'Unnerve', PSI_TU.panic, untrained, this.pending === 'use' && this.psiMode === 'panic', 'Break the nerve of a hostile in view: then click it (Y).');
      add('control', 'Take over', PSI_TU.control, untrained, this.pending === 'use' && this.psiMode === 'control',
        'Take a hostile in view over until the turn ends: then click it (Y twice).');
    }
    if (item.kind === 'baton' && unit.kind !== 'platform') {
      add('strike', 'Stun', meleeCost(unit), null, this.pending === 'strike',
        'A blow with the baton at someone right next to you: it knocks out without wounding, the way to take one alive (H).');
    }
    // anything in hand but a gun can be thrown; off the belt or out of the pack, only what goes off
    if (item.kind !== 'body' && !def.gun && unit.kind !== 'platform' && (inHand || explosive)) {
      add('throw', 'Throw', throwCost(unit), null, this.pending === 'throw', 'Throw it at a tile: then click where (B).');
    }
    return orders;
  }

  /** For a key, which says nothing of what it is for: the hand that can carry the order out, the one in use first.
   *  '' if neither can, and the order goes to the hand in use, to be refused there. */
  private handFor(battle: Battle, unit: Unit, action: HudAction): string {
    for (const n of [unit.hand, unit.hand === 0 ? 1 : 0] as const) {
      const item = unit.hands[n];
      if (item && this.ordersFor(battle, unit, { at: 'hand', hand: n }, item).some((o) => o.act === action && o.why === null)) return String(n);
    }
    return '';
  }

  /** Makes ready the thing an order from a box is for: its hand becomes the one in use, or it is taken up off the
   *  belt or out of the pack into a free hand. False, with the reason given, if it cannot be. */
  private takeUp(battle: Battle, unit: Unit, at: string, action: HudAction): boolean {
    const place = placeFrom(at);
    if (!place) return true;
    if (place.at === 'hand') {
      if (unit.hand !== place.hand) {
        unit.hand = place.hand;
        this.disarm();
      }
      return true;
    }
    const item = itemIn(battle.game.mission, unit, place);
    const order = item ? this.ordersFor(battle, unit, place, item).find((o) => o.act === action) : undefined;
    const into = intoHand(unit, place);
    if (!item || !order || order.why !== null || into === null) {
      this.sfx.deny();
      this.hud.log(`${order?.why ?? 'Nothing there to do that with'}.`, 'bad');
      this.afterChange();
      return false;
    }
    const { hand } = into;
    this.react(into.swap ? swapItem(battle, unit, place, hand) : moveItem(battle, unit, place, { at: 'hand', hand }), true);
    if (unit.hands[hand] !== item) {
      this.afterChange();
      return false;
    }
    unit.hand = hand;
    this.disarm();
    return true;
  }

  /** Call after anything that changes the game: works out reach and route again and redraws the panels. */
  private afterChange(): void {
    const battle = this.battle;
    if (!battle) return;
    const { mission } = battle.game;
    // the selected operative may have fallen: pass on to the next one standing
    if (!selectedUnit(mission)) mission.selectedId = squadOf(mission)[0]?.id ?? null;
    this.applyAutoLevel();
    if (this.hover && this.hover.z > this.camera.level) this.hover = null;
    const selected = selectedUnit(mission);
    if (this.armed && (!selected || selected.tu < shotCost(selected, this.armed))) this.armed = null;
    if (this.turnMode && (!selected || selected.tu < COST.turn)) this.turnMode = false;
    const held = selected ? heldBy(selected) : null;
    if (this.pending === 'throw' && (!selected || !held || held.kind === 'body' || selected.tu < throwCost(selected))) this.pending = null;
    if (this.pending === 'strike' && (!selected || selected.tu < meleeCost(selected))) this.pending = null;
    if (this.pending === 'use' && (!selected || (held?.kind !== 'medkit' && held?.kind !== 'psiLens'))) this.pending = null;
    if (this.fusing && (!held || !GEAR[held.kind].explosive || (held.fuse !== null && held.fuse !== undefined))) this.fusing = false;
    if (this.inventory && !selected) this.inventory = null;
    this.reach = selected && this.settings.showReach && !mission.outcome ? reachOf(battle, selected) : null;
    this.replan();
    this.updateHud();
    this.canvas.style.cursor = this.armed || this.pending ? 'cell' : '';
  }

  /** The kind of shot a click would fire. */
  private get fireMode(): FireMode {
    return this.armed ?? this.settings.fireMode;
  }

  /** The unit whose body lies in a cell, or who stands there: what a medkit can be used on. */
  private patientAt(cell: Cell): Unit | undefined {
    const { mission } = this.battle!.game;
    const standing = unitAt(mission.units, cell.x, cell.y, cell.z);
    if (standing) return standing;
    return mission.units.find((u) => u.faction === 'squad' && (u.health > 0 || u.fellOn !== undefined) && !isUp(u) &&
      ((p) => p !== null && p.cell.x === cell.x && p.cell.y === cell.y && p.cell.z === cell.z)(bodyPlace(mission, u.id)));
  }

  /** Works out what a click on the hovered tile would do, and says so in the read-out line. */
  private replan(): void {
    this.plan = null;
    this.previews = [];
    this.aim = null;
    this.aimPoint = null;
    this.hoverOk = false;
    const battle = this.battle;
    if (!battle || !this.active || this.overlay || this.script || this.panel) return;
    const { mission } = battle.game;
    const { map } = mission;
    if (mission.outcome) {
      this.hud.readout('The mission is over: the Report button (or Esc) brings back its report, and the way home.');
      return;
    }
    const selected = selectedUnit(mission);
    const cell = this.hover;
    if (!cell) {
      const held = selected ? heldBy(selected) : null;
      this.hud.readout(
        this.turnMode ? 'Click the tile to face.'
          : this.pending === 'throw' ? `Click a tile to throw the ${held ? GEAR[held.kind].name.toLowerCase() : 'thing'} there. Right click or Esc to keep it.`
          : this.pending === 'strike' ? 'Click someone right next to the operative to strike at them. Right click or Esc to stop.'
          : this.pending === 'use' ? 'Click the operative, or someone right next to them, to treat. Right click or Esc to stop.'
          : this.armed ? 'Click a target to fire. Right click or Esc to stop aiming.'
          : selected ? `${selected.name}: ${selected.tu} time units left.` : '',
      );
      return;
    }
    const i = idx(map, cell.x, cell.y, cell.z);
    const known = (map.explored[i]! & 1) !== 0;
    // What stands on a tile nobody has seen is not given away: it is just "unexplored".
    const occupant = known ? unitAt(mission.units, cell.x, cell.y, cell.z) : undefined;
    const hostile = occupant?.faction === 'hostile' && battle.spotted.has(occupant.id) ? occupant : undefined;
    if (selected && this.pending === 'throw') {
      this.takeThrow(selected, cell);
      return;
    }
    if (selected && this.pending === 'strike') {
      const target = occupant && (occupant.faction === 'squad' || battle.spotted.has(occupant.id)) ? occupant : undefined;
      const refused = target ? cannotStrike(battle, selected, target) : 'Nobody there to strike';
      const held = heldBy(selected);
      const how = held?.kind === 'baton' ? 'a blow with the baton, to knock out' : held && GEAR[held.kind].gun ? 'a blow with the butt of the gun' : 'a blow with the fist';
      this.hoverOk = !refused;
      this.hud.readout(refused ? `${refused}.` : `${how[0]!.toUpperCase()}${how.slice(1)} at the ${target!.name.toLowerCase()}: ${meleeCost(selected)} TU.`, refused ? 'bad' : 'good');
      return;
    }
    if (selected && this.pending === 'use' && heldBy(selected)?.kind === 'psiLens') {
      const target = occupant && battle.spotted.has(occupant.id) ? occupant : undefined;
      const refused = target ? cannotPsi(battle, selected, target, this.psiMode) : 'Nobody to push at there';
      this.hoverOk = !refused;
      this.hud.readout(refused ? `${refused}.` : `${this.psiMode === 'panic' ? 'Break the nerve of' : 'Take over'} the ${target!.name.toLowerCase()}: ${PSI_TU[this.psiMode]} TU, ${Math.round(psiChance(selected, target!, this.psiMode) * 100)}%.`, refused ? 'bad' : 'good');
      return;
    }
    if (selected && this.pending === 'use') {
      const patient = known ? this.patientAt(cell) : undefined;
      const refused = patient ? cannotHeal(battle, selected, patient) : 'Nobody to treat there';
      this.hoverOk = !refused;
      const wounds = patient ? Object.values(patient.wounds).reduce((sum, n) => sum + (n ?? 0), 0) : 0;
      const name = patient ? patient.name.split(' ').pop() : '';
      const left = patient ? reviveTurnsLeft(mission, patient) : 0;
      this.hud.readout(
        refused ? `${refused}.`
          : patient!.health <= 0 ? `Bring ${name} back: ${HEAL_TU} TU. On their feet with ${REVIVE.health} health, no wound and half their time units, to act at once. ${left > 1 ? `${left} turns left to do it, this one included.` : 'This turn is the last chance.'}`
          : `Treat ${name}: ${HEAL_TU} TU. ${wounds ? `${wounds} wound${wounds > 1 ? 's' : ''} bleeding.` : ''}${isUp(patient!) ? '' : ' It may bring them round.'}`,
        refused ? 'bad' : 'good',
      );
      return;
    }
    if (selected && !this.turnMode && (hostile || (this.armed && occupant?.faction !== 'squad'))) {
      if (!gunIn(selected)) {
        this.hud.readout(`${hostile ? `The ${hostile.name.toLowerCase()}. ` : ''}Nothing to fire with in hand.`, 'warn');
        return;
      }
      this.takeAim(selected, cell, hostile);
      return;
    }
    if (!known && (this.turnMode || !selected)) {
      this.hud.readout('Unexplored.', 'warn');
      return;
    }
    const lying = known ? groundAt(mission, cell) : [];
    const what = known
      ? `${OBJECTS[map.obj[i]!]!.name || FLOORS[map.floor[i]!]!.name}${lying.length ? ` (${lying.map((g) => describe(g.item, mission.units).toLowerCase()).slice(0, 3).join(', ')}${lying.length > 3 ? '…' : ''})` : ''}${map.fire[i] ? ', burning' : map.smoke[i] ? ', in smoke' : ''}`
      : 'Unexplored';
    if (this.turnMode && selected) {
      const dir = dirTowards(cell.x - selected.x, cell.y - selected.y);
      const cost = dir === null ? 0 : turnSteps(selected.facing, dir) * COST.turn;
      this.hoverOk = dir !== null && cost <= selected.tu;
      this.hud.readout(`Turn to face this tile: ${cost} TU.`, this.hoverOk ? 'good' : 'bad');
      return;
    }
    if (occupant?.faction === 'squad') {
      this.hoverOk = true;
      this.hud.readout(
        occupant === selected
          ? `${occupant.name}, ${occupant.rank.toLowerCase()}. Health ${occupant.health}/${occupant.stats.health}, morale ${occupant.morale}.${lying.length ? ` At their feet: ${lying.map((g) => describe(g.item, mission.units).toLowerCase()).join(', ')}.` : ''}`
          : `${occupant.name}: click to select.`,
      );
      return;
    }
    if (!selected) {
      this.hud.readout(`${what}.`);
      return;
    }
    const plan = planMove(battle, selected, cell);
    if (!plan) {
      const why = whyNoWay(battle, selected, cell);
      this.hud.readout(known ? `${what}. ${why}` : why, known ? 'bad' : 'warn');
      return;
    }
    this.plan = plan;
    const kept = selected.reserve === 'none' ? '' : ` (keeping ${reserveOf(selected)} back)`;
    const asides = plan.steps.filter((s) => s.swap).length;
    const where = asides === 0 ? what : `${what}, past ${asides === 1 ? 'a townsperson' : `${asides} townspeople`}`;
    if (plan.affordable === plan.steps.length) {
      this.hoverOk = true;
      const following = hostileInView(battle) ? 0 : this.followers(selected).length;
      const squad = following === 0 ? '' : this.squadMode ? ` The squad follows (${following}).${mission.quick ? ' Shift+click: alone.' : ''}` : ` Shift+click: the squad follows (${following}).`;
      this.hud.readout(`${where}: ${plan.total} TU to walk there, ${selected.tu - plan.total} left.${squad}${this.fromThere(battle, selected, plan, cell)}`, 'good');
    } else if (plan.affordable > 0) {
      this.hoverOk = true;
      const short = plan.tired ? 'more than there is energy for' : `more than can be spent${kept}`;
      this.hud.readout(`${where}: ${plan.total} TU, ${short}. ${selected.name.split(' ')[0]} will stop on the way.`, 'warn');
    } else if (plan.tired) {
      this.hud.readout(`${where}: ${plan.total} TU. ${selected.name.split(' ')[0]} is too tired to go on.`, 'bad');
    } else {
      this.hud.readout(`${where}: ${plan.total} TU, and only ${selected.tu} left this turn${kept}.`, 'bad');
    }
  }

  /** Works out the shot a click would fire: where a true aim would land, and the chance of hitting. */
  private takeAim(shooter: Unit, cell: Cell, target: Unit | undefined): void {
    const battle = this.battle!;
    const { mission } = battle.game;
    const { map } = mission;
    const mode = modesOf(shooter).includes(this.fireMode) ? this.fireMode : modesOf(shooter)[0]!;
    const def = modeOf(shooter, mode)!;
    const cost = shotCost(shooter, mode);
    const from = muzzleOf(map, shooter);
    // Only what the squad can see goes into the estimate: a hostile out of sight must not show up in it.
    const bodies = bodiesOf(map, mission.units.filter((u) => u.faction === 'squad' || battle.spotted.has(u.id)));
    const body = target ? bodies.find((b) => b.id === target.id) : undefined;
    const point = body ? centreOf(body) : cellAim(cell);
    const line = lineOfFire(map, bodies, shooter.id, from, point);
    const blocker = line.impact.kind === 'unit' ? mission.units.find((u) => u.id === (line.impact as { unitId: number }).unitId) : undefined;
    const empty = roundsIn(gunIn(shooter)!.item) <= 0;
    const short = empty ? ' Out of ammunition: reload.' : shooter.tu < cost ? ' Not enough time units.' : '';
    let tone: Aim['tone'] = 'warn';
    let label = '';
    let text: string;
    let blockedAt: Vec3 | undefined;
    // a burst stops when the clip runs dry
    const gun = gunIn(shooter)!.item;
    const fired = Math.max(1, Math.min(def.rounds, roundsIn(gun)));
    // friendly fire: of ours, who a stray round could hit, and who an explosive round would catch where it goes off
    const ammo = gun.clip ? GEAR[gun.clip.kind].ammo : undefined;
    const blast = ammo?.effect === 'blast' && ammo.blast?.kind === 'he' ? { at: line.to, radius: ammo.blast.radius } : undefined;
    const accuracy = accuracyOf(shooter, mode);
    const odds = target && body ? shotOdds(map, bodies, shooter.id, from, body, accuracy) : strayOdds(map, bodies, shooter.id, from, point, accuracy);
    const risk = friendlyFire(battle, odds, fired, blast);
    if (blocker && (blocker.faction === 'squad' || blocker.faction === 'civilian') && !risk.some((r) => r.id === blocker.id)) {
      risk.unshift({ id: blocker.id, name: blocker.faction === 'squad' ? blocker.name.split(' ').pop()! : 'a townsperson', x: blocker.x, y: blocker.y, z: blocker.z, chance: null, inBlast: false });
    }
    const friend = this.riskText(risk, blocker);
    if (target && body) {
      const each = odds.chance;
      const chance = 1 - (1 - each) ** fired;
      label = `${Math.round(chance * 100)}%`;
      tone = chance >= 0.5 ? 'good' : chance >= 0.2 ? 'warn' : 'bad';
      const rounds = fired > 1 ? `, ${Math.round(each * 100)}% a round` : '';
      // no chance at all: what stops the shots, or that it is too far
      let why = '';
      if (Math.round(chance * 100) === 0) {
        why = odds.outOfRange ? ` Out of range: a shot carries ${RANGE} cells.`
          : odds.stoppedBy ? ` No clear shot: ${this.impactName(odds.stoppedBy, odds.stoppedAt)} is in the way.` : ' No clear shot.';
        blockedAt = odds.outOfRange ? undefined : odds.stoppedAt ?? undefined;
      }
      // the squad sees it, but not the one about to shoot
      const blind = canSeeUnit(map, shooter, target) ? '' : ` ${shooter.name.split(' ').pop()} cannot see it, only the others can.`;
      text = `${def.name} at the ${target.name.toLowerCase()}: ${cost} TU, ${label} to hit${rounds}.${why}${friend}${blind}${short}`;
      if (friend) tone = 'bad';
    } else {
      text = `${def.name} at this tile: ${cost} TU. The line of fire ends at ${this.impactName(line.impact, line.to)}.${friend}${short}`;
      if (friend) tone = 'bad';
    }
    if (short) tone = 'bad';
    this.aim = { from, to: line.to, cell, tone, label, ...(blockedAt ? { blockedAt } : {}), ...(risk.length ? { danger: risk.map((r) => ({ x: r.x, y: r.y, z: r.z })) } : {}) };
    this.aimPoint = point;
    this.hoverOk = !short;
    this.hud.readout(text, tone);
  }

  /** Friendly fire, in words: who of ours stands in the line of fire, who a stray round could hit and how likely, who
   *  a blast would catch. Empty if nobody. */
  private riskText(risk: readonly AtRisk[], blocker?: Unit): string {
    if (risk.length === 0) return '';
    const name = (r: AtRisk): string => r.name;
    const line = risk.filter((r) => r.id === blocker?.id && !r.inBlast);
    const blast = risk.filter((r) => r.inBlast);
    const stray = risk.filter((r) => !r.inBlast && r.id !== blocker?.id && r.chance !== null);
    const parts: string[] = [];
    if (line.length) parts.push(`${name(line[0]!)} is in the line of fire`);
    if (blast.length) parts.push(`the blast would catch ${blast.map(name).join(', ')}`);
    if (stray.length) parts.push(`a stray round could hit ${stray.map((r) => `${name(r)} (${Math.round(r.chance! * 100)}%)`).join(', ')}`);
    return ` Friendly fire: ${parts.join('; ')}.`;
  }

  /** How the hostiles in view would look from the end of a walk, facing each in turn, standing: whether it would be
   *  in sight, and the chance of hitting it with the kind of shot marked and the time units left. Also sets the labels
   *  drawn over them. Empty with nobody in view, or nothing to fire. */
  private fromThere(battle: Battle, unit: Unit, plan: MovePlan, cell: Cell): string {
    const modes = modesOf(unit);
    const mode = modes.includes(this.fireMode) ? this.fireMode : modes[0];
    if (!mode || plan.steps.length === 0) return '';
    const name = modeOf(unit, mode)!.name.toLowerCase();
    const parts: string[] = [];
    for (const shot of shotsFrom(battle, unit, cell, mode, plan)) {
      const who = `the ${shot.name.toLowerCase()}`;
      const target = battle.game.mission.units.find((u) => u.id === shot.id)!;
      if (!shot.sees || shot.chance === null) {
        parts.push(`${who} out of sight`);
        this.previews.push({ cell: target, label: '-', tone: 'bad' });
        continue;
      }
      const pct = Math.round(shot.chance * 100);
      parts.push(`${who} in view, ${name} ${pct}%${shot.canFire ? '' : ', but no time left to fire'}`);
      this.previews.push({ cell: target, label: `${pct}%`, tone: !shot.canFire ? 'bad' : shot.chance >= 0.5 ? 'good' : shot.chance >= 0.2 ? 'warn' : 'bad' });
    }
    return parts.length ? ` From there: ${parts.join('; ')}.` : '';
  }

  /** What a shot runs into, in words: the wall, the crate, Novak, the skitter, the ground or a floor. */
  private impactName(impact: Impact, at: Vec3 | null): string {
    const { mission } = this.battle!.game;
    const { map } = mission;
    if (impact.kind === 'wall') return `the ${WALLS[(impact.side === 'N' ? map.wallN : map.wallW)[impact.index]!]!.name.toLowerCase()}`;
    if (impact.kind === 'object') return `the ${OBJECTS[map.obj[impact.index]!]!.name.toLowerCase()}`;
    if (impact.kind === 'unit') {
      const unit = mission.units.find((u) => u.id === impact.unitId);
      return !unit ? 'someone' : unit.faction === 'squad' ? unit.name.split(' ').pop()! : unit.faction === 'civilian' ? 'a townsperson' : `the ${unit.name.toLowerCase()}`;
    }
    if (impact.kind === 'ground') return at && at.z > 0.5 ? 'a floor' : 'the ground';
    return 'nothing';
  }

  /** Works out the throw a click would make: where the arc would come down, and who a blast would reach. */
  private takeThrow(thrower: Unit, cell: Cell): void {
    const battle = this.battle!;
    const { mission } = battle.game;
    const item = heldBy(thrower)!;
    const def = GEAR[item.kind];
    const blast = def.explosive?.blast;
    const primed = item.fuse !== null && item.fuse !== undefined;
    const refused = cannotThrow(battle, thrower, cell);
    const arc = arcOf(battle, thrower, throwAim(cell));
    const cost = throwCost(thrower);
    const radius = blast && blast.kind !== 'fire' ? blast.radius : 0;
    // who the squad knows to be within reach of where it would land
    const caught = radius === 0 ? [] : mission.units.filter((u) =>
      isUp(u) && (u.faction === 'squad' || battle.spotted.has(u.id)) &&
      Math.hypot(u.x + 0.5 - arc.to.x, u.y + 0.5 - arc.to.y) <= radius && Math.abs(u.z - Math.floor(arc.to.z)) < 1);
    const foes = caught.filter((u) => u.faction === 'hostile');
    // friendly fire: of ours, and townspeople in view, who a primed charge would catch where it lands
    const risk = blast && primed && blast.kind === 'he' && !def.explosive?.proximity && !refused
      ? friendlyFire(battle, null, 1, { at: arc.to, radius: blast.radius }) : [];
    let tone: Aim['tone'] = refused ? 'bad' : risk.length > 0 ? 'bad' : foes.length > 0 ? 'good' : 'warn';
    let text = `${def.name} at this tile: ${cost} TU.`;
    if (refused) text += ` ${refused}.`;
    else {
      if (arc.short) text += ' The arc runs into something: it will fall short.';
      if (blast && !primed) text += def.explosive?.proximity ? ' Not armed: it will just lie there.' : ' Not primed: it will just lie there.';
      else if (blast && def.explosive?.proximity) text += ' Armed: it goes off when anyone moves next to it.';
      else if (blast) text += ` It goes off ${item.fuse === 0 ? 'at the end of this turn' : `in ${item.fuse} turn${item.fuse === 1 ? '' : 's'}`}.`;
      if (blast && blast.kind === 'he' && foes.length) text += ` In the blast now: ${foes.map((u) => u.name.toLowerCase()).join(', ')}.`;
      text += this.riskText(risk);
    }
    if (arc.short && !refused && tone === 'good') tone = 'warn';
    this.aim = {
      from: arc.from, to: arc.to, cell, tone, label: '', arc: arc.apex, blast: radius || undefined,
      ...(risk.length ? { danger: risk.map((r) => ({ x: r.x, y: r.y, z: r.z })) } : {}),
    };
    this.aimPoint = null;
    this.hoverOk = !refused;
    this.hud.readout(text, tone);
  }

  /** Throws what is in hand at a tile. */
  private toss(cell: Cell): void {
    const battle = this.battle;
    if (!battle || this.busy) return;
    const unit = selectedUnit(battle.game.mission);
    if (!unit) return;
    const refused = cannotThrow(battle, unit, cell);
    if (refused) {
      this.sfx.deny();
      this.hud.log(`${refused}.`, 'bad');
      return;
    }
    this.tapped = null;
    this.pending = null;
    this.play(throwItem(battle, unit, cell));
  }

  /* ---------- the inventory ---------- */

  /** Turns a place written as "belt:2" back into a place. */
  private static parsePlace(text: string): Place | null {
    const [at, n] = text.split(':');
    const k = Number(n);
    if (at === 'hand' && (k === 0 || k === 1)) return { at, hand: k };
    if ((at === 'belt' || at === 'pack' || at === 'ground') && Number.isInteger(k)) return { at, index: k };
    return null;
  }

  private static placeKey(place: Place): string {
    return place.at === 'hand' ? `hand:${place.hand}` : `${place.at}:${place.index}`;
  }

  /** Redraws the inventory panel, if it is open. */
  private showInventory(): void {
    const battle = this.battle;
    const unit = battle ? selectedUnit(battle.game.mission) : undefined;
    if (!battle || !this.inventory || !unit) {
      this.hud.showInventory(null);
      return;
    }
    const { mission } = battle.game;
    const picked = this.inventory.picked;
    const pickedItem = picked ? itemIn(mission, unit, picked) : null;
    const key = picked ? Game.placeKey(picked) : '';
    const entry = (place: Place): { place: string; text: string; picked: boolean } => {
      const k = Game.placeKey(place);
      return { place: k, text: describe(itemIn(mission, unit, place)!, mission.units), picked: k === key };
    };
    const put = (slot: Slot, slotKey: string): InventoryView['places'][number]['put'] => {
      if (!picked || !pickedItem) return null;
      if (picked.at === slot.at && (slot.at !== 'hand' || (picked.at === 'hand' && picked.hand === slot.hand))) return null;
      const refused = cannotMove(mission, unit, picked, slot);
      if (refused && refused !== 'Not enough time units') return refused === 'That hand is full' ? 'Full.' : `${refused}.`;
      void slotKey;
      return { cost: moveCost(picked.at, slot.at), ok: refused === null };
    };
    const ground = groundAt(mission, unit);
    const hand = (n: 0 | 1): InventoryView['places'][number] => ({
      title: n === 0 ? 'Right hand' : 'Left hand', slot: `hand:${n}`, room: n === unit.hand ? 'in use' : '',
      items: unit.hands[n] ? [entry({ at: 'hand', hand: n })] : [], put: put({ at: 'hand', hand: n }, `hand:${n}`),
    });
    const notes = [
      unit.kneeling ? 'kneeling' : 'standing',
      unit.reserve === 'none' ? '' : `keeps ${reserveOf(unit)} back for ${unit.reserve === 'auto' ? 'a burst' : unit.reserve === 'aimed' ? 'an aimed shot' : 'a snap shot'}`,
      unit.holdFire ? 'holding fire' : '',
      unit.done ? 'done for the turn' : '',
    ].filter(Boolean);
    const SPOILS: Record<BodyPart, string> = {
      head: 'spoils the aim', rightArm: 'spoils the aim', leftArm: 'spoils the aim', torso: 'slows the return of energy',
      rightLeg: 'cuts time units', leftLeg: 'cuts time units',
    };
    const wounds = (Object.entries(unit.wounds) as [BodyPart, number][]).filter(([, n]) => n > 0)
      .map(([part, count]) => ({ part: part.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()).replace(/ (\w)/, (_, c: string) => ` ${c.toLowerCase()}`), count, spoils: SPOILS[part] }));
    this.hud.showInventory({
      card: { unit, notes, wounds, weight: weightOf(unit, mission.units) },
      name: unit.name,
      tu: unit.tu,
      places: [
        hand(0), hand(1),
        { title: 'Belt', slot: 'belt', room: `${unit.belt.length}/${BELT_SIZE}`, items: unit.belt.map((_, index) => entry({ at: 'belt', index })), put: put({ at: 'belt' }, 'belt') },
        { title: 'Pack', slot: 'pack', room: `${unit.pack.length}/${PACK_SIZE}`, items: unit.pack.map((_, index) => entry({ at: 'pack', index })), put: put({ at: 'pack' }, 'pack') },
        { title: `On the ground${onLandingZone(mission, unit) ? ' · landing zone' : ''}`, slot: 'ground', room: String(ground.length), items: ground.map((_, index) => entry({ at: 'ground', index })), put: put({ at: 'ground' }, 'ground') },
      ],
      note: pickedItem
        ? `${GEAR[pickedItem.kind].name}: ${GEAR[pickedItem.kind].text} Pick where it goes.`
        : 'Pick something up, then where it goes. Out of the pack costs more than off the belt; dropping costs little. A body goes in a hand, or on the ground.',
    });
  }

  /** A click in the inventory: pick something up, or put what was picked up somewhere. */
  private invAction(arg: string): void {
    const battle = this.battle;
    const unit = battle ? selectedUnit(battle.game.mission) : undefined;
    if (!battle || !unit || !this.inventory || this.busy) return;
    this.acted = true;
    const [what, ...rest] = arg.split(':');
    if (what === 'pick') {
      const place = Game.parsePlace(rest.join(':'));
      const same = place && this.inventory.picked && Game.placeKey(place) === Game.placeKey(this.inventory.picked);
      this.inventory.picked = same ? null : place;
      this.sfx.click();
      this.showInventory();
      return;
    }
    const from = this.inventory.picked;
    if (!from) return;
    const slotText = rest.join(':');
    const slot: Slot | null = slotText === 'belt' ? { at: 'belt' } : slotText === 'pack' ? { at: 'pack' } : slotText === 'ground' ? { at: 'ground' }
      : slotText === 'hand:0' ? { at: 'hand', hand: 0 } : slotText === 'hand:1' ? { at: 'hand', hand: 1 } : null;
    if (!slot) return;
    this.inventory.picked = null;
    this.react(moveItem(battle, unit, from, slot), true);
    this.afterChange();
  }

  /* ---------- playing an order out ---------- */

  /** Starts an order. Its beats are then shown one after another by the frame loop. */
  private play(script: Script): void {
    this.hud.showReport(null);
    this.acted = true;
    this.resetArmed = false;
    this.script = script;
    this.plan = null;
    this.previews = [];
    this.aim = null;
    this.halt = false;
    this.advance();
    this.updateHud();
  }

  /** Takes beats off the script until one needs time on screen, or the script ends. */
  private advance(): void {
    for (let n = 0; n < 400 && this.script; n++) {
      const next = this.script.next();
      if (next.done) {
        this.script = null;
        this.finish();
        return;
      }
      this.react(next.value.events, next.value.seen);
      if (this.stage(next.value)) return;
    }
  }

  /** Puts a beat on screen. Returns false if it takes no time: the next one can follow at once. */
  private stage(beat: Beat): boolean {
    const { anim } = beat;
    const battle = this.battle!;
    if (!anim || !beat.seen || this.instant) return false;
    if (anim.kind === 'step') {
      this.walk = { unitId: anim.unitId, from: anim.from, to: anim.to, t: 0, swapId: anim.swapId };
      const dx = anim.to.x - anim.from.x;
      const dy = anim.to.y - anim.from.y;
      const ours = battle.game.mission.units.find((u) => u.id === anim.unitId)?.faction === 'squad';
      const pace = (PACE[(ours ? this.settings.squadSpeed : this.settings.hostileSpeed) - 1] ?? 1) * (anim.quick ? 0.5 : 1);
      this.walkTime = (anim.from.z !== anim.to.z ? CLIMB_TIME : dx !== 0 && dy !== 0 ? DIAGONAL_TIME : STEP_TIME) * pace;
      this.applyAutoLevel();
      if (!this.camera.inComfortZone(anim.to.x, anim.to.y, anim.to.z)) this.camera.lookAt(anim.to.x, anim.to.y, anim.to.z);
      this.updateHud();
      return true;
    }
    if (anim.kind === 'shot') {
      const length = Math.hypot(anim.to.x - anim.from.x, anim.to.y - anim.from.y, anim.to.z - anim.from.z);
      this.tracers = [{ from: anim.from, to: anim.to, t: 0, hostile: anim.hostile, beam: anim.beam, rocket: anim.rocket }];
      this.tracerTime = (anim.beam ? 0.16 : Math.max(0.07, length / (anim.rocket ? SHOT_SPEED * 0.4 : SHOT_SPEED))) * (PACE[this.settings.shotSpeed - 1] ?? 1);
      // show where it is going, if that is off to one side
      const tx = Math.min(battle.game.mission.map.w - 1, Math.max(0, Math.floor(anim.to.x)));
      const ty = Math.min(battle.game.mission.map.h - 1, Math.max(0, Math.floor(anim.to.y)));
      const tz = Math.max(0, Math.floor(anim.to.z));
      if (!this.camera.inComfortZone(tx, ty, tz)) this.camera.lookAt(tx, ty, tz);
      return true;
    }
    if (anim.kind === 'throw') {
      const length = Math.hypot(anim.to.x - anim.from.x, anim.to.y - anim.from.y);
      this.tracers = [{ from: anim.from, to: anim.to, t: 0, hostile: false, arc: anim.apex }];
      this.tracerTime = (0.35 + length * 0.035) * (PACE[this.settings.shotSpeed - 1] ?? 1);
      // show where it is going, if that is off to one side
      const tx = Math.min(battle.game.mission.map.w - 1, Math.max(0, Math.floor(anim.to.x)));
      const ty = Math.min(battle.game.mission.map.h - 1, Math.max(0, Math.floor(anim.to.y)));
      const tz = Math.max(0, Math.floor(anim.to.z));
      if (!this.camera.inComfortZone(tx, ty, tz)) this.camera.lookAt(tx, ty, tz);
      return true;
    }
    if (anim.seconds <= 0) return false;
    this.hold = anim.seconds;
    this.updateHud();
    return true;
  }

  /** The order has played out to its end. */
  private finish(): void {
    const battle = this.battle;
    this.halt = false;
    this.afterChange();
    if (!battle) return;
    if (battle.game.mission.outcome) {
      this.sfx.outcome(battle.game.mission.outcome === 'won');
      setTimeout(() => {
        if (this.battle === battle && this.overlay === null) this.showSummary();
      }, 1200);
    }
    if (this.saveWhenDone || battle.game.mission.outcome) this.host.save(false);
    this.saveWhenDone = false;
    for (const resolve of this.settledWaiters.splice(0)) resolve();
    if (this.reportFrom !== null) {
      const lines = battle.game.mission.outcome ? [] : this.turnReport(this.reportFrom);
      this.reportFrom = null;
      this.hud.showReport(lines.length ? lines : null);
      if (!battle.game.mission.outcome && battle.game.mission.side === 'squad') this.keepTurnStart();
    }
  }

  /** Keeps the squad's turn as it begins, to go back to. */
  private keepTurnStart(): void {
    const game = this.battle!.game;
    this.turnStart = { turn: game.mission.turn, mission: JSON.stringify(game.mission), rng: game.rng, seq: this.seq };
    this.acted = false;
  }

  /** Can the squad go back to the start of its turn now? Once a turn, with something done since, nothing playing out. */
  private get canReset(): boolean {
    const mission = this.battle?.game.mission;
    return !!mission && !!this.turnStart && this.turnStart.turn === mission.turn && this.acted && this.script === null
      && mission.side === 'squad' && !mission.outcome && this.resetTurnUsed !== mission.turn;
  }

  /** Everything done this turn undone: the mission and the dice as they were when it began, the journal cut back to
   *  then, the view left where it is. The autosave follows. */
  private resetTurn(): void {
    const battle = this.battle;
    const start = this.turnStart;
    if (!battle || !start || !this.canReset) return;
    const game = battle.game;
    game.mission = JSON.parse(start.mission) as typeof game.mission;
    game.rng = start.rng;
    this.journal = this.journal.filter((e) => e.seq <= start.seq);
    this.resetTurnUsed = start.turn;
    this.acted = false;
    this.enter(openBattle(game), this.view, true);
    this.sfx.endTurn();
    this.hud.banner(`Turn ${start.turn}, again`);
    this.hud.log('Back to the start of the turn: everything done in it is undone. Once a turn.', 'warn');
    this.host.save(false);
  }

  /** Brings the view to a cell, and up to its level if that is above the one shown, where it would not be drawn. */
  private showCell(at: Cell): void {
    if (at.z > this.camera.level) {
      this.allLevels = false;
      this.camera.autoLevel = false;
      this.camera.level = at.z;
    }
    this.camera.lookAt(at.x, at.y, at.z);
  }

  /** Rings over what an order found, for a few seconds, with what it is above them. */
  private markFound(id: ObjectiveId, at: Cell, seconds: number): void {
    this.effects = this.effects.filter((e) => e.kind !== 'mark');
    this.spawn('mark', { x: at.x + 0.5, y: at.y + 0.5, z: at.z }, '#ffb23f', seconds, id === 'core' ? 'Power source' : 'Their craft');
  }

  private spawn(kind: Effect['kind'], at: Vec3, color: string, life: number, text?: string): void {
    this.effects.push({ kind, at, age: 0, life, color, text, seed: Math.floor(this.time * 1000) + this.effects.length });
  }

  /** Keeps an entry for an event, if the squad knows of it: one it saw, one that happened to one of its own, one that
   *  everyone knows of (a turn, the end, an order met, a hostile coming into view). null for the rest. */
  private record(event: GameEvent, seen: boolean, shown: (id: number) => boolean): JournalEntry | null {
    if (UNRECORDED.has(event.type)) return null;
    const { mission } = this.battle!.game;
    const unitId = 'unitId' in event ? event.unitId : undefined;
    const ours = unitId !== undefined && mission.units.find((u) => u.id === unitId)?.faction === 'squad';
    if (!seen && !ours && !ANNOUNCED.has(event.type) && !(unitId !== undefined && shown(unitId))) return null;
    const entry: JournalEntry = { seq: ++this.seq, turn: mission.turn, side: mission.side, event: structuredClone(event), text: '', tone: 'info' };
    this.journal.push(entry);
    if (this.journal.length > 4000) this.journal.splice(0, this.journal.length - 4000);
    return entry;
  }

  /** Writes a line in the log, and adds it to the journal's entry for the event being handled. */
  private note(text: string, tone: Tone = 'info'): void {
    this.hud.log(text, tone);
    if (!this.entry) return;
    this.entry.text = this.entry.text ? `${this.entry.text} ${text}` : text;
    if (tone !== 'info') this.entry.tone = tone;
  }

  /** The journal's entries after a given one: everything, from 0. */
  journalSince(seq: number): JournalEntry[] {
    return this.journal.filter((e) => e.seq > seq);
  }

  /** What happened to the squad between the end of its turn and now, an operative to a line, and what came into
   *  view: shown when its next turn begins, so that a wound taken in the other side's turn is not missed. */
  private turnReport(from: number): { text: string; tone: Tone }[] {
    const { mission } = this.battle!.game;
    interface Tally { hits: number; damage: number; stun: number; wounds: string[]; bleed: number; died: boolean; out: boolean; panic: string }
    const tallies = new Map<number, Tally>();
    const tally = (id: number): Tally => {
      let t = tallies.get(id);
      if (!t) tallies.set(id, (t = { hits: 0, damage: 0, stun: 0, wounds: [], bleed: 0, died: false, out: false, panic: '' }));
      return t;
    };
    const seen = new Map<string, number>();
    const fell = new Map<string, number>();
    for (const { event } of this.journalSince(from)) {
      const unit = 'unitId' in event ? mission.units.find((u) => u.id === event.unitId) : undefined;
      if (!unit) continue;
      if (unit.faction !== 'squad') {
        if (event.type === 'spotted') seen.set(unit.kind, (seen.get(unit.kind) ?? 0) + 1);
        if ((event.type === 'died' || event.type === 'out') && unit.faction === 'hostile') fell.set(unit.kind, (fell.get(unit.kind) ?? 0) + 1);
        continue;
      }
      const t = tally(unit.id);
      if (event.type === 'hit') {
        if (event.stun) t.stun += event.damage;
        else {
          t.hits++;
          t.damage += event.damage;
          if (event.wound) t.wounds.push(event.wound.replace(/([A-Z])/g, ' $1').toLowerCase());
        }
      } else if (event.type === 'bleed') t.bleed += event.damage;
      else if (event.type === 'died') t.died = true;
      else if (event.type === 'out') t.out = true;
      else if (event.type === 'panic') t.panic = event.how;
    }
    const lines: { text: string; tone: Tone }[] = [];
    for (const unit of mission.units.filter((u) => u.faction === 'squad')) {
      const t = tallies.get(unit.id);
      if (!t) continue;
      const parts: string[] = [];
      if (t.died) parts.push('down');
      else if (t.out) parts.push('knocked out');
      if (t.hits) parts.push(`hit ${t.hits === 1 ? 'once' : `${t.hits} times`}, ${t.damage} in all${t.wounds.length ? `, a wound to the ${t.wounds.join(' and the ')}` : ''}`);
      if (t.stun) parts.push(`dazed ${t.stun}`);
      if (t.bleed) parts.push(`bled ${t.bleed}`);
      if (t.panic) parts.push(`panicked and ${t.panic}`);
      if (parts.length === 0) continue;
      const bleeding = totalWounds(unit);
      const state = unit.health > 0 ? ` ${unit.health}/${unit.stats.health} health${bleeding ? `, bleeding ${bleeding} a turn` : ''}.` : '';
      lines.push({ text: `${unit.name}: ${parts.join('; ')}.${state}`, tone: t.died || t.out || t.hits ? 'bad' : 'warn' });
    }
    const count = (m: Map<string, number>): string => [...m].map(([kind, n]) => (n === 1 ? `a ${kind}` : `${n} ${kind}s`)).join(', ');
    if (fell.size) lines.push({ text: `Neutralised in their turn: ${count(fell)}.`, tone: 'good' });
    if (seen.size) lines.push({ text: `Came into view: ${count(seen)}.`, tone: 'warn' });
    return lines;
  }

  /** Plays the sound, shows the effect and writes the message for each thing that happened. */
  private react(events: readonly GameEvent[], seen: boolean): void {
    const battle = this.battle!;
    const { mission } = battle.game;
    const unitOf = (id: number): Unit | undefined => mission.units.find((u) => u.id === id);
    const called = (unit: Unit | undefined): string =>
      !unit ? 'Someone' : unit.faction === 'squad' ? unit.name.split(' ').pop()! : `The ${unit.name.toLowerCase()}`;
    const ours = (id: number): boolean => unitOf(id)?.faction === 'squad';
    const shown = (id: number): boolean => {
      const unit = unitOf(id);
      return !!unit && (unit.faction === 'squad' || battle.spotted.has(unit.id) || (battle.sight.visible[idx(mission.map, unit.x, unit.y, unit.z)]! & 1) !== 0);
    };
    const heard = new Set<string>(); // the kinds of them already heard coming into view
    for (const event of events) {
      this.entry = this.record(event, seen, shown);
      switch (event.type) {
        case 'step':
          if (!seen) break;
          if (unitOf(event.unitId)?.kind === 'drifter') this.sfx.drift();
          else if (event.surface) this.sfx.step(event.surface);
          else this.sfx.hover(); // a flight suit in the open air: no footstep
          break;
        case 'swapped':
          this.note(`${called(unitOf(event.otherId))} steps aside for ${called(unitOf(event.unitId))}.`);
          break;
        case 'turn':
          if (seen) this.sfx.turn();
          break;
        case 'kneel':
          this.sfx.kneel(event.kneeling);
          break;
        case 'door':
          if (seen) this.sfx.door(event.open, event.hatch);
          break;
        case 'denied':
          if (seen) {
            this.sfx.deny();
            this.note(`${event.reason}.`, 'bad');
          }
          break;
        case 'objective':
          if (event.id === 'clear') break; // the summary says it better
          this.sfx.objective();
          this.hud.banner(event.text, 'good');
          this.note(FOUND[event.id] ?? `Done: ${event.text.toLowerCase()}.`, 'good');
          if (event.at) {
            // what was found is marked where it is, and the view goes there if it is off the screen
            this.markFound(event.id, event.at, 6);
            if (!this.camera.inComfortZone(event.at.x, event.at.y, event.at.z)) this.showCell(event.at);
          }
          break;
        case 'spotted': {
          const unit = unitOf(event.unitId);
          // several coming into view at once are one alert, and one voice of each kind
          if (heard.size === 0) this.sfx.alert();
          if (unit && VOICED.has(unit.kind) && !heard.has(unit.kind)) {
            heard.add(unit.kind);
            this.sfx.voice(unit.kind as Them, 'seen');
          }
          this.note(`Hostile in view: a ${unit?.name.toLowerCase() ?? 'contact'}.`, 'warn');
          if (unit && !this.camera.inComfortZone(unit.x, unit.y, unit.z)) this.camera.lookAt(unit.x, unit.y, unit.z);
          break;
        }
        case 'fired': {
          const shooter = unitOf(event.unitId);
          this.sfx.shot(event.weapon);
          if (shooter && (shooter.faction === 'squad' || battle.spotted.has(shooter.id))) {
            this.spawn('flash', muzzleOf(mission.map, shooter), '#fff3c4', 0.09);
          }
          if (event.reaction) this.note(`${called(shooter)} fires in reaction.`, shooter?.faction === 'squad' ? 'good' : 'warn');
          break;
        }
        case 'hit': {
          const victim = unitOf(event.unitId);
          const mine = victim?.faction === 'squad';
          if (!shown(event.unitId) && !mine) break;
          if (event.stun) {
            this.spawn('text', event.at, '#b9dbe8', 0.9, `-${event.damage}`);
            if (event.damage > 0 && event.by !== -1) this.note(`${called(victim)} is dazed: ${event.damage}.`, mine ? 'warn' : 'info');
            break;
          }
          this.sfx.impact('body');
          this.spawn('spark', event.at, mine ? '#ff6b5a' : '#6ff5dd', 0.35);
          this.spawn('text', event.at, mine ? '#ff6b5a' : '#ffe066', 0.9, `-${event.damage}`);
          const where = event.wound ? `, a wound to the ${event.wound.replace(/([A-Z])/g, ' $1').toLowerCase()}` : '';
          this.note(`${called(victim)} is hit: ${event.damage}${where}.`, mine ? 'bad' : 'info');
          break;
        }
        case 'bleed':
          if (ours(event.unitId)) this.note(`${called(unitOf(event.unitId))} is bleeding: ${event.damage}.`, 'bad');
          break;
        case 'died': {
          const victim = unitOf(event.unitId);
          const mine = victim?.faction === 'squad';
          if (victim && VOICED.has(victim.kind)) this.sfx.voice(victim.kind as Them, 'dies');
          else this.sfx.death(mine);
          this.note(mine ? `${victim?.name ?? 'An operative'} is down.` : `${called(victim)} is neutralised.`, mine ? 'bad' : 'good');
          break;
        }
        case 'out': {
          const victim = unitOf(event.unitId);
          const mine = victim?.faction === 'squad';
          if (victim && VOICED.has(victim.kind)) this.sfx.voice(victim.kind as Them, 'out');
          else this.sfx.death(mine);
          this.note(mine ? `${victim?.name ?? 'An operative'} is knocked out.` : `${called(victim)} is knocked out: it can be taken alive.`, mine ? 'bad' : 'good');
          break;
        }
        case 'woke': {
          const unit = unitOf(event.unitId);
          if (unit?.faction === 'squad') this.note(`${unit.name} comes round.`, 'good');
          else if (shown(event.unitId)) {
            this.note(`${called(unit)} comes round.`, 'warn');
            if (unit && VOICED.has(unit.kind)) this.sfx.voice(unit.kind as Them, 'wakes');
          }
          break;
        }
        case 'thud':
          this.sfx.impact('hard');
          this.spawn('spark', event.at, event.what === 'Ground' ? '#8b7355' : '#ffe9a8', 0.3);
          break;
        case 'thrown': {
          const thrower = unitOf(event.unitId);
          this.sfx.toss();
          this.note(`${called(thrower)} throws a ${GEAR[event.kind].name.toLowerCase()}${event.short ? ': it hits something and drops short' : ''}.`, event.short ? 'warn' : 'info');
          break;
        }
        case 'blast':
          this.sfx.blast();
          this.spawn('blast', event.at, '#ffb23f', 0.9);
          this.spawn('debris', event.at, '#6b5a44', 0.8);
          break;
        case 'tripped':
          this.note('Something goes off.', 'warn');
          break;
        case 'smoked':
          this.sfx.smoke();
          this.spawn('debris', event.at, '#c9d0d6', 0.9);
          this.note('Smoke billows out.', 'info');
          break;
        case 'ignited':
          this.sfx.ignite();
          this.spawn('flash', event.at, '#ff9a2e', 0.4);
          this.note('Fire!', 'warn');
          break;
        case 'smashed':
          this.sfx.impact('smash');
          this.spawn('debris', event.at, event.what.includes('indow') ? '#b9dbe8' : '#a58a66', 0.6);
          break;
        case 'psi': {
          const who = unitOf(event.unitId);
          const target = unitOf(event.target);
          this.sfx.psi(event.success);
          if (who?.faction === 'squad') {
            const done = event.how === 'control' ? 'it fights for the squad until the turn ends' : 'its nerve breaks';
            this.note(`${called(who)} pushes at the ${target?.name.toLowerCase() ?? 'mind'}: ${event.success ? done : 'it holds'}.`, event.success ? 'good' : 'warn');
          } else if (target) {
            this.note(`Something pushes at ${called(target)}'s mind${event.success ? ', and their nerve breaks' : ', and is pushed back'}.`, event.success ? 'bad' : 'info');
          }
          break;
        }
        case 'released':
          if (event.unitIds.length > 0) this.note('Those the squad took over are theirs again.', 'warn');
          break;
        case 'alarm':
          this.sfx.alarm();
          this.hud.banner('The alarm is up', 'bad');
          this.note('They know the squad is here. Their whole garrison is coming out to hunt, and the townspeople are fair game to them now.', 'bad');
          break;
        case 'panic': {
          const unit = unitOf(event.unitId);
          if (!seen) break;
          this.sfx.panic();
          this.note(`${called(unit)} panics and ${event.how}${event.how === 'runs' ? ', dropping what is in hand' : ''}.`, unit?.faction === 'squad' ? 'bad' : 'good');
          break;
        }
        case 'handled': {
          const name = GEAR[event.kind].name.toLowerCase();
          if (event.what === 'reloaded') {
            this.sfx.reload();
            this.note(`${called(unitOf(event.unitId))} reloads the ${name}.`);
          } else if (event.what === 'primed') {
            this.sfx.click();
            this.note(`${called(unitOf(event.unitId))} ${event.kind === 'mine' ? 'arms' : 'primes'} the ${name}.`, 'warn');
          } else this.sfx.kneel(event.what === 'dropped');
          break;
        }
        case 'struck': {
          this.sfx.impact(event.hit ? 'body' : 'hard');
          this.note(`${called(unitOf(event.unitId))} strikes at ${called(unitOf(event.targetId)).toLowerCase()}${event.hit ? '' : ', and misses'}.`, event.hit ? 'info' : 'warn');
          break;
        }
        case 'healed': {
          this.sfx.objective();
          const patient = unitOf(event.patient);
          if (event.revived) {
            this.note(`${called(patient)} is brought back: on their feet again, with ${patient?.health ?? REVIVE.health} health.`, 'good');
            break;
          }
          const parts = event.parts.map((part) => `the ${part.replace(/([A-Z])/g, ' $1').toLowerCase()}`);
          this.note(`${called(patient)} is treated${parts.length ? `: ${parts.join(' and ')} ${parts.length > 1 ? 'stop' : 'stops'} bleeding` : ''}.`, 'good');
          break;
        }
        case 'scanned':
          this.sfx.scan(event.blips.length);
          this.note(event.blips.length ? `The sensor picks up ${event.blips.length} thing${event.blips.length > 1 ? 's' : ''} that moved.` : 'The sensor picks up nothing moving nearby.', event.blips.length ? 'warn' : 'info');
          break;
        case 'side':
          this.theirTurn = event.side !== 'squad';
          // with every one of them down, their turn is only the clock going round
          if (mission.cleared) break;
          this.sfx.hostileTurn();
          this.hud.banner('Hostile activity', 'bad');
          break;
        case 'cleared':
          this.sfx.objective();
          this.hud.banner('The site is clear', 'good');
          this.note(`The last of them is down. Still to do: ${event.text.toLowerCase()}. The mission ends when it is found; those knocked out stay down meanwhile.`, 'warn');
          break;
        case 'hunt':
          this.sfx.alarm();
          this.hud.banner('They are coming', 'bad');
          this.note('Nothing has happened for a while, and they have left their posts: they are coming for the squad.', 'warn');
          break;
        case 'newTurn': {
          this.theirTurn = false;
          this.sfx.endTurn();
          this.hud.banner(`Turn ${event.turn}`);
          // the other side's turn may have left the view anywhere: back to whoever is selected
          const unit = selectedUnit(mission);
          if (unit && !this.camera.inComfortZone(unit.x, unit.y, unit.z)) this.camera.lookAt(unit.x, unit.y, unit.z);
          break;
        }
        case 'ended':
          this.hud.banner(outcomeTitle(this.battle?.game.mission.kind, event.outcome), event.outcome === 'won' ? 'good' : 'bad');
          break;
        case 'revealed':
          break;
      }
    }
    this.entry = null;
  }

  /* ---------- orders ---------- */

  /** A step straight up or down for an operative, and what it costs; null if there is none. */
  private lift(unit: Unit, up: boolean): { step: Step; total: number } | null {
    const battle = this.battle;
    if (!battle || unit.faction !== 'squad') return null;
    return planLift(battle, unit, up);
  }

  private order(run: (battle: Battle, unit: Unit) => GameEvent[]): void {
    const battle = this.battle;
    if (!battle || this.busy) return;
    const unit = selectedUnit(battle.game.mission);
    if (!unit) return;
    this.acted = true;
    this.resetArmed = false;
    this.hud.showReport(null);
    const before = battle.game.mission.outcome;
    this.react(run(battle, unit), true);
    // an order of a moment can end the mission too (a blow, a mind taken over, a door or a turn that shows their
    // power source): then it ends as one played out does, with its sound, the save and the summary
    if (!before && battle.game.mission.outcome) this.finish();
    else this.afterChange();
  }

  private select(id: number, centre: boolean): void {
    const battle = this.battle;
    if (!battle || this.busy) return;
    const unit = battle.game.mission.units.find((u) => u.id === id && isUp(u) && u.faction === 'squad');
    if (!unit) return;
    battle.game.mission.selectedId = id;
    this.turnMode = false;
    this.armed = null;
    this.pending = null;
    this.fusing = false;
    this.tapped = null;
    if (this.inventory) this.inventory.picked = null;
    this.sfx.select();
    this.afterChange();
    // picked from the roster, with Tab or by number: to them, unless the settings say to leave the view be while
    // they are on the screen
    const always = centre && this.settings.centreOnPick === 'always';
    if (always || !this.camera.inComfortZone(unit.x, unit.y, unit.z)) this.camera.lookAt(unit.x, unit.y, unit.z);
  }

  /** The next operative, or the one before: those marked done for the turn are passed by, while there are others. */
  private cycle(by: number): void {
    const battle = this.battle;
    if (!battle) return;
    const squad = squadOf(battle.game.mission);
    const n = squad.length;
    if (n === 0) return;
    const at = squad.findIndex((u) => u.id === battle.game.mission.selectedId);
    const allDone = squad.every((u) => u.done);
    for (let k = 1; k <= n; k++) {
      const next = squad[(((at + by * k) % n) + n) % n]!;
      if (allDone || !next.done) {
        this.select(next.id, true);
        return;
      }
    }
  }

  private walkTo(cell: Cell): void {
    const battle = this.battle;
    if (!battle || this.busy) return;
    const unit = selectedUnit(battle.game.mission);
    if (!unit) return;
    const plan = planMove(battle, unit, cell);
    if (!plan || plan.affordable === 0) {
      this.sfx.deny();
      this.hud.log(!plan ? whyNoWay(battle, unit, cell) : plan.tired ? 'Too tired to go on.' : 'Not enough time units.', 'bad');
      return;
    }
    this.tapped = null;
    this.play(walk(battle, unit, plan.steps.slice(0, plan.affordable), { stop: () => this.halt }));
  }

  /** Fires the armed kind of shot at the point the pointer is on. */
  private fire(): void {
    const battle = this.battle;
    const point = this.aimPoint;
    if (!battle || this.busy || !point) return;
    const unit = selectedUnit(battle.game.mission);
    if (!unit || !gunIn(unit)) return;
    const mode = modesOf(unit).includes(this.fireMode) ? this.fireMode : modesOf(unit)[0]!;
    if (roundsIn(gunIn(unit)!.item) <= 0) {
      this.sfx.deny();
      this.hud.log('Out of ammunition: reload.', 'bad');
      return;
    }
    if (unit.tu < shotCost(unit, mode)) {
      this.sfx.deny();
      this.hud.log('Not enough time units.', 'bad');
      return;
    }
    this.tapped = null;
    this.play(shoot(battle, unit, point, mode));
  }

  private setLevel(by: number): void {
    const battle = this.battle;
    if (!battle) return;
    this.allLevels = false;
    this.camera.autoLevel = false;
    this.camera.level = Math.min(battle.game.mission.map.levels - 1, Math.max(0, this.camera.level + by));
    this.afterChange();
  }

  /** Puts every pending order away: a shot, a throw, a blow, a medkit, the fuse chooser, turning. */
  private disarm(): void {
    this.turnMode = false;
    this.armed = null;
    this.pending = null;
    this.fusing = false;
  }

  private act(action: HudAction, arg = ''): void {
    this.sfx.unlock();
    const battle = this.battle;
    switch (action) {
      case 'finish':
        this.sfx.click();
        this.host.finish();
        return;
      case 'endTurn':
        // the mission over, the button is the way back to its report, and from there home
        if (battle?.game.mission.outcome && !this.script && this.overlay === null) {
          this.sfx.click();
          this.showSummary();
          return;
        }
        break;
      case 'dismiss':
        if (this.overlay === 'summary') {
          this.overlay = null;
          this.hud.showSummary(null);
          this.afterChange();
        }
        return;
      case 'menu':
        this.sfx.click();
        this.host.openMenu();
        return;
      case 'sound':
        this.settings.sound = !this.settings.sound;
        this.sfx.setEnabled(this.settings.sound);
        saveSettings(this.settings);
        this.sfx.click();
        this.updateHud();
        return;
      case 'reach':
        this.settings.showReach = !this.settings.showReach;
        saveSettings(this.settings);
        this.sfx.click();
        this.afterChange();
        return;
      case 'fullscreen':
        this.toggleFullscreen();
        return;
      case 'zoomIn':
      case 'zoomOut':
        if (this.camera.zoom(action === 'zoomIn' ? 1 : -1)) this.sfx.click();
        return;
      case 'levelUp':
        this.setLevel(1);
        return;
      case 'levelDown':
        this.setLevel(-1);
        return;
      case 'levelAuto':
        this.allLevels = false;
        this.camera.autoLevel = !this.camera.autoLevel;
        this.afterChange();
        return;
      case 'allLevels':
        this.allLevels = !this.allLevels;
        if (!this.allLevels) this.camera.autoLevel = true;
        this.sfx.click();
        this.afterChange();
        return;
      case 'centre': {
        const unit = battle && selectedUnit(battle.game.mission);
        if (unit) this.camera.lookAt(unit.x, unit.y, unit.z);
        return;
      }
      case 'contact': {
        const unit = battle?.game.mission.units.find((u) => u.id === Number(arg));
        if (!unit) return;
        this.showCell(unit);
        this.afterChange();
        return;
      }
      case 'resetTurn':
        if (!this.canReset) {
          this.sfx.deny();
          return;
        }
        if (!this.resetArmed) {
          this.sfx.click();
          this.resetArmed = true;
          this.hud.log('Reset turn again to undo everything done this turn. It can be done once a turn.', 'warn');
          this.afterChange();
          return;
        }
        this.resetArmed = false;
        this.resetTurn();
        return;
      case 'cardStep': {
        // the next operative on their feet, or the one before, marked done or not; the card stays open
        if (!battle) return;
        const squad = squadOf(battle.game.mission);
        const at = squad.findIndex((u) => u.id === battle.game.mission.selectedId);
        const next = squad[(((at + Number(arg)) % squad.length) + squad.length) % squad.length];
        if (next) this.select(next.id, true);
        return;
      }
      case 'squadMode':
        this.sfx.click();
        this.squadMode = !this.squadMode;
        if (this.battle?.game.mission.quick) {
          this.settings.squadMoves = this.squadMode;
          saveSettings(this.settings);
        }
        this.hud.log(this.squadMode ? 'Walks are for the whole squad now, while no hostile is in view. Squad again for one at a time.' : 'Walks are for one operative again.');
        this.afterChange();
        return;
      case 'closeReport':
        this.sfx.click();
        this.hud.showReport(null);
        return;
      case 'objective': {
        const objective = battle?.game.mission.objectives.find((o) => o.id === arg);
        if (!objective?.at) return;
        this.sfx.click();
        this.showCell(objective.at);
        this.markFound(objective.id, objective.at, 3);
        this.afterChange();
        return;
      }
      case 'map':
        if (!battle) return;
        this.sfx.click();
        this.mapLevel = this.mapLevel === null ? Math.min(this.camera.level, selectedUnit(battle.game.mission)?.z ?? 0) : null;
        this.inventory = null;
        this.hud.showMap(this.mapLevel);
        this.afterChange();
        return;
      case 'mapLevel':
        if (!battle || this.mapLevel === null) return;
        this.mapLevel = Math.max(0, Math.min(battle.game.mission.map.levels - 1, this.mapLevel + Number(arg)));
        this.hud.showMap(this.mapLevel);
        this.updateHud();
        return;
    }
    if (!battle || this.busy) return;
    const unit = selectedUnit(battle.game.mission);
    // An order for one thing: from its box, which says what it is for, or by a key, which goes by the hand in use
    // or else the other. That hand is made the one in use, or the thing is taken up into a free hand, first.
    if (unit && KIT_ORDERS.has(action) && !this.takeUp(battle, unit, arg || this.handFor(battle, unit, action), action)) return;
    const held = unit ? heldBy(unit) : null;
    switch (action) {
      case 'kneel':
        this.order(toggleKneel);
        break;
      case 'rise':
      case 'sink': {
        if (!unit) break;
        const lift = this.lift(unit, action === 'rise');
        if (!lift || unit.tu < lift.total) {
          this.sfx.deny();
          this.hud.log(lift ? 'Not enough time units.' : `No way ${action === 'rise' ? 'up' : 'down'} from here.`, 'bad');
          break;
        }
        this.play(walk(battle, unit, [lift.step]));
        break;
      }
      case 'door':
        this.order(useDoor);
        break;
      case 'turn':
        if (!this.turnMode && unit && unit.tu < COST.turn) {
          this.sfx.deny();
          this.hud.log('Not enough time units.', 'bad');
          break;
        }
        this.turnMode = !this.turnMode;
        this.armed = null;
        this.pending = null;
        this.sfx.click();
        this.afterChange();
        break;
      case 'hand':
        if (!unit) break;
        unit.hand = arg === '1' ? 1 : 0;
        this.disarm();
        this.sfx.click();
        this.afterChange();
        break;
      case 'reload':
        this.order(reload);
        break;
      case 'prime':
        if (!unit || !held || !GEAR[held.kind].explosive) {
          this.sfx.deny();
          break;
        }
        if (GEAR[held.kind].explosive!.proximity) this.order((b, u) => prime(b, u, 0));
        else {
          this.fusing = !this.fusing;
          this.sfx.click();
          this.afterChange();
        }
        break;
      case 'fuse':
        this.fusing = false;
        this.order((b, u) => prime(b, u, Number(arg)));
        break;
      case 'throw':
      case 'strike':
        if (!unit || (action === 'throw' && (!held || held.kind === 'body' || GEAR[held.kind].gun || unit.tu < throwCost(unit))) || (action === 'strike' && (unit.kind === 'platform' || unit.tu < meleeCost(unit)))) {
          this.sfx.deny();
          if (action === 'throw' && unit && !held) this.hud.log('Nothing in hand to throw.', 'bad');
          else if (action === 'throw' && held && GEAR[held.kind].gun) this.hud.log('A gun is not for throwing: put it down with I.', 'bad');
          break;
        }
        this.pending = this.pending === action ? null : action;
        this.armed = null;
        this.turnMode = false;
        this.fusing = false;
        this.sfx.click();
        this.afterChange();
        break;
      case 'use':
      case 'control': {
        const tool = held;
        if (!unit || (tool?.kind !== 'sensor' && tool?.kind !== 'psiLens' && tool?.kind !== 'medkit')) {
          this.sfx.deny();
          if (unit) this.hud.log('Nothing in hand to use: a medkit, a motion sensor or a psi lens.', 'bad');
          break;
        }
        if (tool.kind === 'sensor') this.order(scan);
        else if (tool.kind === 'psiLens') {
          if (arg || action === 'control') {
            // a box's button: that push, or the lens put away again if it was the one waiting
            const how = action === 'control' ? 'control' : 'panic';
            if (this.pending === 'use' && this.psiMode === how) this.pending = null;
            else {
              this.pending = 'use';
              this.psiMode = how;
            }
          } else if (this.pending !== 'use') {
            // the key: first press to break a nerve, the second to take a mind over, the third puts the lens away
            this.pending = 'use';
            this.psiMode = 'panic';
          } else if (this.psiMode === 'panic') this.psiMode = 'control';
          else this.pending = null;
          this.armed = null;
          this.turnMode = false;
          this.sfx.click();
          this.afterChange();
        } else {
          this.pending = this.pending === 'use' ? null : 'use';
          this.armed = null;
          this.turnMode = false;
          this.sfx.click();
          this.afterChange();
        }
        break;
      }
      case 'inventory':
        this.inventory = this.inventory ? null : { picked: null };
        this.mapLevel = null;
        this.hud.showMap(null);
        this.disarm();
        this.sfx.click();
        this.afterChange();
        break;
      case 'inv':
        this.invAction(arg);
        break;
      case 'snap':
      case 'aimed':
      case 'auto':
        // arming a shot also makes it the kind a plain click on a hostile fires
        if (!unit || !modesOf(unit).includes(action) || unit.tu < shotCost(unit, action)) {
          this.sfx.deny();
          break;
        }
        this.armed = this.armed === action ? null : action;
        this.pending = null;
        this.fusing = false;
        this.settings.fireMode = action;
        saveSettings(this.settings);
        this.turnMode = false;
        this.sfx.click();
        this.afterChange();
        break;
      case 'reserve': {
        if (!unit) break;
        const order = ['none', 'snap', 'aimed', 'auto'] as const;
        // the kinds of shot a gun in either hand takes (the one in use is kept for first, the other if it cannot),
        // and that what is left would pay for: keeping back more than there is would only stop the unit moving
        let next = order[(order.indexOf(unit.reserve) + 1) % order.length]!;
        while (next !== 'none' && keepCost(unit, next) > unit.tu) next = order[(order.indexOf(next) + 1) % order.length]!;
        unit.reserve = next;
        this.sfx.click();
        this.afterChange();
        break;
      }
      case 'hold':
        if (!unit) break;
        unit.holdFire = !unit.holdFire;
        this.sfx.click();
        this.hud.log(`${unit.name.split(' ').pop()} ${unit.holdFire ? 'holds fire: no shots of their own accord' : 'fires back again'}.`);
        this.afterChange();
        break;
      case 'overwatch':
        if (!unit) break;
        this.order(overwatch);
        if (unit.done) this.cycle(1);
        break;
      case 'done':
        if (!unit) break;
        unit.done = !unit.done;
        this.sfx.click();
        if (unit.done) this.cycle(1);
        this.afterChange();
        break;
      case 'next':
        this.cycle(1);
        break;
      case 'endTurn':
        this.disarm();
        this.inventory = null;
        this.mapLevel = null;
        this.hud.showMap(null);
        this.saveWhenDone = true;
        this.reportFrom = this.seq;
        this.play(endTurn(battle));
        break;
    }
  }

  private toggleFullscreen(): void {
    const doc = document as Document & { webkitFullscreenElement?: Element; webkitExitFullscreen?: () => void };
    const root = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
    try {
      if (doc.fullscreenElement ?? doc.webkitFullscreenElement) void (doc.exitFullscreen ?? doc.webkitExitFullscreen)?.call(doc);
      else void (root.requestFullscreen ?? root.webkitRequestFullscreen)?.call(root);
    } catch {
      /* refused: carry on in the window */
    }
  }

  /* ---------- input ---------- */

  /** A pointer position in canvas pixels. */
  private point(event: MouseEvent): [number, number] {
    const rect = this.canvas.getBoundingClientRect();
    const ratio = this.canvas.width / Math.max(1, rect.width);
    return [(event.clientX - rect.left) * ratio, (event.clientY - rect.top) * ratio];
  }

  private setHover(cell: Cell | null): void {
    if (sameCell(cell, this.hover)) return;
    this.hover = cell;
    this.replan();
  }

  private click(sx: number, sy: number, button: number, touch: boolean): void {
    const battle = this.battle;
    if (!battle || this.overlay || this.host.blocked() || this.panel) return;
    if (this.script) {
      if (this.walk && battle.game.mission.side === 'squad') this.halt = true; // stop at the next tile
      return;
    }
    const { mission } = battle.game;
    if (mission.outcome) return;
    const cell = this.renderer.pick(mission.map, sx, sy);
    if (button === 2) {
      if (this.armed || this.turnMode || this.pending || this.fusing) {
        this.disarm();
        this.afterChange();
      } else if (cell) this.order((b, unit) => faceCell(b, unit, cell.x, cell.y));
      return;
    }
    if (button !== 0) return;
    if (this.turnMode) {
      if (cell) this.order((b, unit) => faceCell(b, unit, cell.x, cell.y));
      this.turnMode = false;
      this.afterChange();
      return;
    }
    const under = this.renderer.unitAt(sx, sy) ?? (cell ? unitAt(mission.units, cell.x, cell.y, cell.z) : undefined);
    this.clickOn(cell, under, touch);
  }

  /** A left click on a cell, with whoever is drawn there: what it does depends on what is armed or waiting. */
  private clickOn(cell: Cell | null, under: Unit | undefined, touch: boolean): void {
    const battle = this.battle!;
    if (this.pending === 'strike') {
      const target = under && (under.faction === 'squad' || battle.spotted.has(under.id)) ? under : undefined;
      if (!target) {
        this.sfx.deny();
        return;
      }
      this.pending = null;
      this.order((b, unit) => strikeAt(b, unit, target));
      return;
    }
    const lensHolder = selectedUnit(battle.game.mission);
    if (this.pending === 'use' && lensHolder && heldBy(lensHolder)?.kind === 'psiLens') {
      if (!under || !battle.spotted.has(under.id)) {
        this.sfx.deny();
        return;
      }
      const how = this.psiMode;
      this.pending = null;
      this.order((b, unit) => psiAttack(b, unit, under, how));
      return;
    }
    if (this.pending === 'use') {
      // by the cell, as the pointer and the readout say: a standing operative's figure reaches over the cell behind
      // them, and a click on a body lying there would otherwise go to whoever stands in front
      const patient = (cell ? this.patientAt(cell) : undefined) ?? (under?.faction === 'squad' ? under : undefined);
      if (!patient) {
        this.sfx.deny();
        return;
      }
      this.pending = null;
      this.order((b, unit) => heal(b, unit, patient));
      return;
    }
    if (under?.faction === 'squad' && this.pending !== 'throw') {
      this.select(under.id, false);
      return;
    }
    const target: Cell | null = under && battle.spotted.has(under.id) ? { x: under.x, y: under.y, z: under.z } : cell;
    if (!target) return;
    // On a touch screen there is no hovering: the first tap shows what would happen, the second does it.
    if (touch && !sameCell(this.tapped, target)) {
      this.tapped = target;
      this.hover = null;
      this.setHover(target);
      return;
    }
    this.hover = null;
    this.setHover(target);
    if (this.pending === 'throw') this.toss(target);
    else if (this.aim) this.fire();
    else if (!this.armed) {
      // in quick mode Shift is for one operative, and so is a plain click with a hostile in view
      const together = this.whole ?? (battle.game.mission.quick && this.squadMode ? !this.shiftHeld && !hostileInView(battle) : this.shiftHeld || this.squadMode);
      if (together) this.squadTo(target);
      else this.walkTo(target);
    }
  }

  /** Those who follow the selected operative in a walk for the whole squad: everyone else on their feet who is not
   *  marked done for the turn (N leaves someone behind), and none taken over from the other side. */
  private followers(unit: Unit): Unit[] {
    return squadOf(this.battle!.game.mission).filter((u) => u !== unit && !u.done && !u.charmed && (this.follows?.(u) ?? true));
  }

  /** The selected operative walks there, and the rest of the squad comes after: only with no hostile in view. */
  private squadTo(cell: Cell): void {
    const battle = this.battle;
    if (!battle || this.busy) return;
    const unit = selectedUnit(battle.game.mission);
    if (!unit) return;
    if (hostileInView(battle)) {
      this.sfx.deny();
      this.hud.log('Not with a hostile in view: one at a time now.', 'bad');
      return;
    }
    const plan = planMove(battle, unit, cell);
    if (!plan || plan.affordable === 0) {
      this.sfx.deny();
      this.hud.log(!plan ? whyNoWay(battle, unit, cell) : plan.tired ? 'Too tired to go on.' : 'Not enough time units.', 'bad');
      return;
    }
    this.tapped = null;
    this.play(moveSquad(battle, unit, cell, this.followers(unit), { stop: () => this.halt }));
  }

  private bindInput(): void {
    const { canvas } = this;

    canvas.addEventListener('pointerdown', (event) => {
      if (!this.active) return;
      if (event.pointerType === 'mouse') this.pointer.down = true;
      canvas.setPointerCapture(event.pointerId);
      this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (this.pointers.size === 1) {
        this.drag = { x: event.clientX, y: event.clientY, moved: false, button: event.button, touch: event.pointerType !== 'mouse' };
        this.shiftHeld = event.shiftKey;
      } else if (this.pointers.size === 2 && this.drag) {
        this.drag.moved = true; // two fingers: a pinch, never a tap
        const [a, b] = [...this.pointers.values()];
        this.pinch = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      }
    });

    canvas.addEventListener('pointermove', (event) => {
      if (!this.active) return;
      if (event.pointerType === 'mouse') {
        const rect = canvas.getBoundingClientRect();
        this.pointer = { ...this.pointer, x: event.clientX - rect.left, y: event.clientY - rect.top, inside: true };
      }
      const ratio = canvas.width / Math.max(1, canvas.getBoundingClientRect().width);
      const known = this.pointers.get(event.pointerId);
      if (known && this.drag) {
        const dx = event.clientX - known.x;
        const dy = event.clientY - known.y;
        known.x = event.clientX;
        known.y = event.clientY;
        if (this.pointers.size === 2) {
          const [a, b] = [...this.pointers.values()];
          const spread = Math.hypot(a!.x - b!.x, a!.y - b!.y);
          const mid: [number, number] = [((a!.x + b!.x) / 2) * ratio, ((a!.y + b!.y) / 2) * ratio];
          if (spread > this.pinch * 1.3 && this.camera.zoom(1, ...mid)) this.pinch = spread;
          else if (spread < this.pinch * 0.77 && this.camera.zoom(-1, ...mid)) this.pinch = spread;
          this.camera.pan((dx * ratio) / 2, (dy * ratio) / 2);
          return;
        }
        if (!this.drag.moved && Math.hypot(event.clientX - this.drag.x, event.clientY - this.drag.y) > DRAG_SLOP) {
          this.drag.moved = true;
          canvas.style.cursor = 'grabbing';
        }
        if (this.drag.moved) this.camera.pan(dx * ratio, dy * ratio);
        return;
      }
      if (event.pointerType === 'mouse' && this.battle && !this.overlay && !this.host.blocked()) {
        const [sx, sy] = this.point(event);
        const unit = this.renderer.unitAt(sx, sy);
        this.setHover(unit ? { x: unit.x, y: unit.y, z: unit.z } : this.renderer.pick(this.battle.game.mission.map, sx, sy));
      }
    });

    const release = (event: PointerEvent, cancelled: boolean): void => {
      if (event.pointerType === 'mouse') this.pointer.down = false;
      if (!this.pointers.delete(event.pointerId)) return;
      const drag = this.drag;
      if (this.pointers.size > 0 || !drag) return;
      this.drag = null;
      canvas.style.cursor = this.armed || this.pending ? 'cell' : '';
      if (!drag.moved && !cancelled) this.click(...this.point(event), drag.button, drag.touch);
    };
    canvas.addEventListener('pointerup', (event) => release(event, false));
    canvas.addEventListener('pointercancel', (event) => release(event, true));
    canvas.addEventListener('pointerleave', (event) => {
      if (event.pointerType === 'mouse') this.pointer.inside = false;
      if (this.active && event.pointerType === 'mouse' && !this.drag) this.setHover(null);
    });

    // the map screen: a click looks at that spot, on that level, and closes it
    this.hud.mapCanvas.addEventListener('click', (event) => {
      const battle = this.battle;
      if (!battle || this.mapLevel === null) return;
      const { map } = battle.game.mission;
      const rect = this.hud.mapCanvas.getBoundingClientRect();
      const x = Math.floor(((event.clientX - rect.left) / rect.width) * map.w);
      const y = Math.floor(((event.clientY - rect.top) / rect.height) * map.h);
      const z = this.mapLevel;
      this.mapLevel = null;
      this.hud.showMap(null);
      this.camera.autoLevel = false;
      this.allLevels = false;
      this.camera.level = z;
      this.camera.lookAt(Math.min(map.w - 1, Math.max(0, x)), Math.min(map.h - 1, Math.max(0, y)), z);
      this.afterChange();
    });

    canvas.addEventListener('wheel', (event) => {
      if (!this.active) return;
      event.preventDefault();
      // a mouse wheel sends one big notch at a time, a trackpad a stream of small ones
      this.wheel += event.deltaY;
      if (Math.abs(this.wheel) < 40) return;
      this.camera.zoom(this.wheel < 0 ? 1 : -1, ...this.point(event));
      this.wheel = 0;
    }, { passive: false });

    this.hud.minimap.addEventListener('click', (event) => {
      const battle = this.battle;
      if (!battle || this.overlay) return;
      // The minimap is shown turned by 45° and flattened: undo both to find the cell that was clicked.
      const { map } = battle.game.mission;
      const rect = this.hud.minimap.getBoundingClientRect();
      const dx = event.clientX - (rect.left + rect.width / 2);
      const dy = (event.clientY - (rect.top + rect.height / 2)) * 2;
      const side = rect.width / Math.SQRT2;
      const x = Math.floor(((dx + dy) / Math.SQRT2 / side + 0.5) * map.w);
      const y = Math.floor(((dy - dx) / Math.SQRT2 / side + 0.5) * map.h);
      this.camera.lookAt(Math.min(map.w - 1, Math.max(0, x)), Math.min(map.h - 1, Math.max(0, y)), 0);
    });

    addEventListener('keyup', (event) => this.keys.delete(event.code));
    addEventListener('blur', () => this.keys.clear());
  }

  /** Handles a key. Returns true if the key was the game's, so that the browser leaves it alone. */
  onKey(code: string, shift: boolean, repeat: boolean): boolean {
    if (this.overlay === 'summary') {
      if (code === 'Escape' && !repeat) this.act('dismiss');
      return code === 'Escape';
    }
    if (this.inventory && (code === 'Escape' || code === 'KeyI')) {
      if (!repeat) this.act('inventory');
      return true;
    }
    if (this.mapLevel !== null && (code === 'Escape' || code === 'KeyP' || code === 'PageUp' || code === 'PageDown')) {
      if (!repeat) {
        if (code === 'PageUp' || code === 'PageDown') this.act('mapLevel', code === 'PageUp' ? '1' : '-1');
        else this.act('map');
      }
      return true;
    }
    const pan = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyA', 'KeyD', 'KeyW', 'KeyS'];
    if (pan.includes(code)) {
      this.keys.add(code);
      return true;
    }
    if (repeat) return false;
    const actions: Record<string, HudAction> = {
      KeyK: 'kneel', KeyT: 'turn', KeyO: 'door', KeyC: 'centre', Space: 'centre', Enter: 'endTurn', Period: 'rise', Comma: 'sink',
      KeyZ: 'snap', KeyX: 'aimed', KeyV: 'auto', KeyB: 'throw', KeyG: 'reserve',
      KeyU: 'reload', KeyJ: 'prime', KeyH: 'strike', KeyY: 'use', KeyI: 'inventory', KeyP: 'map', KeyN: 'done',
      KeyR: 'reach', KeyM: 'sound', KeyF: 'fullscreen', Digit0: 'allLevels',
      Equal: 'zoomIn', NumpadAdd: 'zoomIn', Minus: 'zoomOut', NumpadSubtract: 'zoomOut',
      PageUp: 'levelUp', BracketRight: 'levelUp', PageDown: 'levelDown', BracketLeft: 'levelDown',
    };
    const action = code === 'KeyG' && shift ? 'hold' : code === 'KeyN' && shift && this.battle?.game.mission.quick ? 'overwatch' : code === 'Backspace' ? 'resetTurn' : actions[code];
    if (action) {
      this.act(action);
      return true;
    }
    if (code === 'Home' || code === 'KeyL') {
      this.allLevels = false;
      this.camera.autoLevel = true;
      this.afterChange();
      return true;
    }
    if (code === 'Tab') {
      this.cycle(shift ? -1 : 1);
      return true;
    }
    if (code === 'KeyQ' || code === 'KeyE') {
      const by = code === 'KeyQ' ? 7 : 1;
      this.order((battle, unit) => turnUnit(battle, unit, ((unit.facing + by) % 8) as Dir));
      return true;
    }
    if (/^Digit[1-9]$/.test(code) && this.battle) {
      const unit = this.battle.game.mission.units.filter((u) => u.faction === 'squad')[Number(code.slice(5)) - 1];
      if (unit) this.select(unit.id, true);
      return true;
    }
    if (code === 'Escape') {
      if (this.walk && this.script && this.battle?.game.mission.side === 'squad') this.halt = true;
      else if (this.turnMode || this.armed || this.pending || this.fusing || this.tapped) {
        this.disarm();
        this.tapped = null;
        this.afterChange();
      } else if (this.battle?.game.mission.outcome && !this.script) this.showSummary();
      else this.act('menu');
      return true;
    }
    return false;
  }

  /** What the music on the ground follows: where it is, whose turn, one of them in view, and the selected operative
   *  aboard their craft (on its deck plating, which only their craft and their outposts have). */
  private mood(): GroundMood {
    const battle = this.battle!;
    const { mission } = battle.game;
    const unit = selectedUnit(mission);
    return {
      where: mission.kind === 'terror' ? 'terror' : mission.kind === 'outpost' ? 'outpost' : mission.kind === 'defence' ? 'defence' : 'open',
      aboard: !!unit && mission.map.floor[idx(mission.map, unit.x, unit.y, unit.z)] === F.Hull,
      night: !!mission.map.night,
      contact: mission.units.some((u) => u.faction === 'hostile' && battle.spotted.has(u.id)),
      theirTurn: this.theirTurn,
    };
  }

  /** How near their power source the selected operative is, as its hum goes: 1 close by, 0 out of earshot, or if
   *  there is none, or it has been destroyed. Levels count three times as far, there being floors between. */
  private nearCore(): number {
    const mission = this.battle?.game.mission;
    if (!mission || this.core < 0 || mission.map.obj[this.core] !== O.Core) return 0;
    const unit = selectedUnit(mission);
    if (!unit) return 0;
    const { w, h } = mission.map;
    const x = this.core % w;
    const y = Math.floor(this.core / w) % h;
    const z = Math.floor(this.core / (w * h));
    const d = Math.hypot(unit.x - x, unit.y - y, (unit.z - z) * 3);
    return Math.max(0, Math.min(1, (HUM_GONE - d) / (HUM_GONE - HUM_FULL)));
  }

  /* ---------- the frame loop ---------- */

  /** One frame: move what is moving, then draw. Called by the host while this screen is the one showing. */
  frame(dt: number): void {
    this.time += dt;
    this.renderer.resize();
    const frozen = this.host.blocked();

    const reach = PAN_SPEED * (SCROLL[this.settings.scrollSpeed - 1] ?? 1) * dt * (globalThis.devicePixelRatio || 1);
    if (!frozen && this.keys.size > 0) {
      const held = (...codes: string[]): number => (codes.some((c) => this.keys.has(c)) ? 1 : 0);
      const dx = held('ArrowRight', 'KeyD') - held('ArrowLeft', 'KeyA');
      const dy = held('ArrowDown', 'KeyS') - held('ArrowUp', 'KeyW');
      if (dx !== 0 || dy !== 0) this.camera.pan(-dx * reach, -dy * reach);
    }
    // the pointer at the edge of the screen moves the view: always, or only with a button held down
    const edge = this.settings.edgeScroll;
    if (!frozen && !this.panel && this.pointer.inside && edge !== 'off' && (edge === 'auto' || this.pointer.down) && !this.drag?.moved) {
      const w = this.canvas.clientWidth;
      const h = this.canvas.clientHeight;
      const ex = this.pointer.x < EDGE ? -1 : this.pointer.x > w - EDGE ? 1 : 0;
      const ey = this.pointer.y < EDGE ? -1 : this.pointer.y > h - EDGE ? 1 : 0;
      if (ex !== 0 || ey !== 0) this.camera.pan(-ex * reach, -ey * reach);
    }
    this.camera.update(dt);

    // fire the squad can see is heard, the louder the more of it there is
    if (this.battle) {
      const { map } = this.battle.game.mission;
      let burning = 0;
      for (const key in map.fire) if ((this.battle.sight.visible[Number(key)]! & 1) !== 0) burning++;
      this.sfx.burning(burning, dt);
      this.sfx.place(this.place);
      this.sfx.humming(this.nearCore());
      this.sfx.music.want({ piece: 'ground', mood: this.mood() });
    }

    // Whatever is on screen for the current beat runs its course, then the next beat is fetched.
    // The pause menu freezes it.
    if (this.script && !frozen) {
      if (this.walk) {
        this.walk.t += dt / this.walkTime;
        if (this.walk.t >= 1) {
          this.walk = null;
          this.advance();
        }
      } else if (this.tracers.length > 0) {
        for (const tracer of this.tracers) tracer.t += dt / this.tracerTime;
        if (this.tracers[0]!.t >= 1) {
          this.tracers = [];
          this.advance();
        }
      } else {
        this.hold -= dt;
        if (this.hold <= 0) this.advance();
      }
    }
    for (const effect of this.effects) effect.age += dt;
    if (this.effects.some((e) => e.age >= e.life)) this.effects = this.effects.filter((e) => e.age < e.life);

    if (this.battle) {
      const quiet = this.overlay !== null || this.script !== null || frozen || this.panel;
      const medic = this.pending === 'use' ? selectedUnit(this.battle.game.mission) : undefined;
      this.renderer.draw({
        battle: this.battle,
        time: this.time,
        hover: quiet ? null : this.hover,
        hoverOk: this.hoverOk,
        healing: !!medic && heldBy(medic)?.kind === 'medkit',
        reach: quiet ? null : this.reach,
        plan: quiet ? null : this.plan,
        walk: this.walk,
        aim: quiet ? null : this.aim,
        previews: quiet ? [] : this.previews,
        tracers: this.tracers,
        effects: this.effects,
      });
    }
  }
}
