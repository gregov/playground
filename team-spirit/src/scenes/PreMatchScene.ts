import Phaser from 'phaser';
import { Sound } from '../audio/sound';
import { COL, RULES } from '../config';
import { BADGES, BADGE_BY_ID, type BadgeId } from '../data/badges';
import { OPPONENTS, type OpponentDef } from '../data/opponents';
import { PLAYERS, PLAYER_BY_ID, ROLES, ROLE_SHORT, TRAITS, type PlayerDef } from '../data/players';
import { STR } from '../data/strings';
import { t } from '../i18n';
import { GameState } from '../state/GameState';
import { TUNING } from '../sim/tuning';
import { backdrop, chip, goTo, makeHit, paintPanel, panel, setupScene, txt } from '../ui/draw';
import { drawIcon } from '../ui/icons';
import { Button, Meter, PlayerToken } from '../ui/widgets';

type Focus = { kind: 'player'; id: string } | { kind: 'badge'; id: BadgeId } | null;

/** Mini-court spots by lineup index (0 = position 1). The net is on the right, as in the match. */
const COURT = { x: 420, y: 142, w: 280, h: 240 };
const SPOTS: [number, number][] = [
  [0.26, 0.82], // 1: back right, serves first
  [0.83, 0.82], // 2: front right
  [0.83, 0.5], //  3: front middle
  [0.83, 0.18], // 4: front left
  [0.26, 0.18], // 5: back left
  [0.2, 0.5], //   6: back middle
];
/** The order in which empty spots fill up when a player is simply tapped. */
const FILL_ORDER = [3, 2, 1, 5, 4, 0];

const barColor = (v: number): number => (v >= 60 ? COL.mint : v >= 35 ? COL.amber : COL.red);

/** Prep phase: read the scouting report, choose six starters and where they stand, equip two badges. */
export class PreMatchScene extends Phaser.Scene {
  private opponent!: OpponentDef;
  private lineup: (string | null)[] = [];
  private armed: number | null = null;
  private equipped: BadgeId[] = [];
  private focus: Focus = null;
  private dirty = false;
  private board!: Phaser.GameObjects.Container;
  private focusBox!: Phaser.GameObjects.Container;
  private startButton!: Button;

  constructor() {
    super('PreMatch');
  }

  create(): void {
    setupScene(this);
    backdrop(this);
    Sound.music('menu');
    const season = GameState.current;
    this.opponent = GameState.opponent();
    const valid = season.lineup.length === RULES.startersCount && season.lineup.every((id) => PLAYER_BY_ID[id]);
    this.lineup = valid ? [...season.lineup] : new Array<string | null>(RULES.startersCount).fill(null);
    this.equipped = season.equipped.filter((id) => GameState.isUnlocked(id)).slice(0, RULES.badgeSlots);
    this.armed = null;
    this.focus = null;

    this.header();
    this.scouting();
    this.courtPanel();
    panel(this, 806, 78, 454, 150, { fill: COL.panel, stroke: COL.panelLine, strokeWidth: 1.5 });
    panel(this, 806, 238, 454, 162, { fill: COL.panel, stroke: COL.panelLine, strokeWidth: 1.5 });

    this.board = this.add.container(0, 0);
    this.focusBox = this.add.container(0, 0);
    this.renderBoard();
    this.renderFocus();
  }

  override update(): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.renderBoard();
    this.renderFocus();
  }

  // ───────────────────────────────────────────────────────────── static parts

  private header(): void {
    const season = GameState.current;
    new Button(this, 46, 38, { w: 44, h: 44, icon: 'back', quiet: true, stroke: COL.panelLine, radius: 22, onClick: () => goTo(this, 'Menu') });
    txt(this, 84, 13, t(STR.common.matchOf, { n: season.matchIndex + 1, total: OPPONENTS.length }).toUpperCase(), {
      size: 14,
      weight: '700',
      color: COL.gold,
      spacing: 3,
    });
    txt(this, 84, 31, `${t(STR.common.vs)} ${t(this.opponent.name)} · ${this.opponent.city}`, { size: 27, weight: '800' });

    const wins = season.results.filter((r) => r.won).length;
    txt(this, 968, 16, t(STR.common.spirit).toUpperCase(), { size: 12, weight: '700', color: COL.inkDim, spacing: 2, ox: 1 });
    new Meter(this, 818, 36, { w: 150, h: 10, color: COL.sky, value: season.spirit });
    txt(this, 808, 41, String(season.spirit), { size: 15, weight: '800', color: COL.sky, ox: 1, oy: 0.5 });
    txt(this, 968, 52, t(STR.prep.record, { w: wins, l: season.results.length - wins }), { size: 13, weight: '600', color: COL.inkSoft, ox: 1 });

    this.startButton = new Button(this, 1124, 38, { w: 256, h: 52, label: '', fill: COL.coral, size: 20, onClick: () => this.start() });
  }

  private scouting(): void {
    const o = this.opponent;
    const x = 20;
    const w = 350;
    panel(this, x, 78, w, 626, { fill: COL.panel, stroke: COL.panelLine, strokeWidth: 1.5 });
    txt(this, x + 20, 94, t(STR.prep.scouting).toUpperCase(), { size: 12, weight: '700', color: COL.gold, spacing: 3 });

    const crest = this.add.graphics();
    crest.fillStyle(o.color, 1);
    crest.fillCircle(x + 48, 150, 27);
    crest.lineStyle(4, o.trim, 1);
    crest.strokeCircle(x + 48, 150, 27);
    txt(this, x + 48, 150, o.city[0], { size: 28, weight: '800', color: o.trim, ox: 0.5, oy: 0.5 });
    txt(this, x + 88, 126, t(o.name), { size: 22, weight: '800' });
    txt(this, x + 88, 155, o.city, { size: 15, weight: '600', color: COL.inkSoft });

    let y = 194;
    const ratings: [string, number][] = [
      [t(STR.common.attack), o.attack],
      [t(STR.common.defense), o.defense],
      [t(STR.prep.serve), o.serve],
      [t(STR.prep.block), o.block],
    ];
    for (const [label, value] of ratings) {
      txt(this, x + 20, y, label, { size: 14, weight: '600', color: COL.inkSoft });
      new Meter(this, x + 130, y + 4, { w: 150, h: 10, max: 10, value, color: value >= 8 ? COL.coral : value >= 6.6 ? COL.amber : COL.mint });
      txt(this, x + w - 20, y, value.toFixed(1), { size: 14, weight: '800', ox: 1 });
      y += 25;
    }
    y += 10;

    const block = (label: string, color: number, lines: string[], italic = false): void => {
      txt(this, x + 20, y, label.toUpperCase(), { size: 11.5, weight: '800', color, spacing: 2.5 });
      y += 19;
      for (const line of lines) {
        const body = txt(this, x + 20, y, line, { size: 14.5, weight: '500', color: COL.inkSoft, wrap: w - 40, lineGap: 3, italic });
        y += body.height + 5;
      }
      y += 9;
    };
    block(t(o.quirkName), COL.gold, [t(o.quirkEffect)]);
    block(
      t(STR.prep.strengths),
      COL.coral,
      o.strengths.map((s) => `• ${t(s)}`),
    );
    block(t(STR.prep.weakness), COL.mint, [t(o.weakness)]);
    block(t(STR.prep.tip), COL.sky, [t(o.tip)], true);
  }

  private courtPanel(): void {
    panel(this, 386, 78, 404, 322, { fill: COL.panel, stroke: COL.panelLine, strokeWidth: 1.5 });
    txt(this, 406, 94, t(STR.prep.lineup).toUpperCase(), { size: 12, weight: '700', color: COL.gold, spacing: 3 });
    txt(this, 406, 114, t(STR.prep.lineupHint), { size: 12, weight: '500', color: COL.inkDim });

    const { x, y, w, h } = COURT;
    const g = this.add.graphics();
    g.fillStyle(COL.floor, 1);
    g.fillRoundedRect(x - 12, y - 8, w + 28, h + 16, 10);
    g.fillStyle(COL.court, 1);
    g.fillRect(x, y, w, h);
    g.fillStyle(COL.courtFront, 1);
    g.fillRect(x + (w * 2) / 3, y, w / 3, h);
    g.lineStyle(3, COL.line, 0.95);
    g.strokeRect(x, y, w, h);
    g.lineBetween(x + (w * 2) / 3, y, x + (w * 2) / 3, y + h);
    g.fillStyle(COL.ink, 1);
    g.fillRect(x + w - 2, y - 8, 6, h + 16);
    // tucked into the corners, clear of the tokens
    txt(this, x + (w * 2) / 3 + 7, y + 4, t(STR.prep.frontRow).toUpperCase(), { size: 9, weight: '800', color: COL.bgDeep, spacing: 1.5 }).setAlpha(0.6);
    txt(this, x + 7, y + 4, t(STR.prep.backRow).toUpperCase(), { size: 9, weight: '800', color: COL.bgDeep, spacing: 1.5 }).setAlpha(0.6);

    new Button(this, 746, 304, { w: 76, h: 40, label: t(STR.prep.auto), size: 13, fill: COL.panelHi, onClick: () => this.suggest() });
    new Button(this, 746, 352, { w: 76, h: 40, label: t(STR.prep.clear), size: 13, quiet: true, stroke: COL.panelLine, onClick: () => this.clear() });
  }

  // ───────────────────────────────────────────────────────────── the board (redrawn after every change)

  private renderBoard(): void {
    this.board.removeAll(true);
    const add = <V extends Phaser.GameObjects.GameObject>(object: V): V => {
      this.board.add(object);
      return object;
    };
    const season = GameState.current;
    const chosen = this.lineup.filter((id): id is string => id !== null);

    // Lineup summary
    if (chosen.length > 0) {
      const defs = chosen.map((id) => PLAYER_BY_ID[id]);
      const avg = (pick: (p: PlayerDef) => number): string => (defs.reduce((sum, p) => sum + pick(p), 0) / defs.length).toFixed(1);
      const hasSetter = defs.some((p) => p.role === 'setter');
      add(txt(this, 770, 94, `${t(STR.common.atk)} ${avg((p) => p.attack)} · ${t(STR.common.def)} ${avg((p) => p.defense)}`, { size: 12.5, weight: '700', color: COL.inkSoft, ox: 1 }));
      add(
        txt(this, 746, 250, t(hasSetter ? STR.prep.setterYes : STR.prep.setterNo), {
          size: 11.5,
          weight: '700',
          color: hasSetter ? COL.mint : COL.amber,
          ox: 0.5,
          oy: 0.5,
          align: 'center',
          wrap: 80,
        }),
      );
    }

    // Court spots
    this.lineup.forEach((id, index) => {
      const sx = COURT.x + SPOTS[index][0] * COURT.w;
      const sy = COURT.y + SPOTS[index][1] * COURT.h;
      const spot = add(this.add.container(sx, sy));
      const ring = this.add.graphics();
      const isArmed = this.armed === index;
      if (isArmed) {
        ring.fillStyle(COL.gold, 0.3);
        ring.fillCircle(0, 0, 34);
        ring.lineStyle(3, COL.gold, 1);
        ring.strokeCircle(0, 0, 31);
      }
      spot.add(ring);
      if (id) {
        const def = PLAYER_BY_ID[id];
        const state = season.roster[id];
        const token = new PlayerToken(this, 0, -4, { radius: 20, color: COL.home, trim: COL.homeTrim, number: def.number, name: def.name, vitals: true, captain: def.captain });
        token.setVitals(state.stamina, state.morale);
        spot.add(token);
      } else {
        ring.fillStyle(COL.bgDeep, 0.22);
        ring.fillCircle(0, 0, 25);
        ring.lineStyle(2.5, COL.ink, isArmed ? 1 : 0.75);
        ring.strokeCircle(0, 0, 25);
        spot.add(txt(this, 0, 0, String(index + 1), { size: 20, weight: '800', ox: 0.5, oy: 0.5 }).setAlpha(0.85));
      }
      if (index === 0) {
        const serve = chip(this, 0, 0, t(STR.prep.server), { color: COL.gold, size: 10, filled: true, h: 17, padX: 6 });
        serve.box.setPosition(-serve.width / 2 - 58, -8);
        spot.add(serve.box);
      }
      makeHit(spot, -34, -34, 68, 74);
      spot.on(Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN, () => this.tapSpot(index));
    });

    // Roster cards
    PLAYERS.forEach((def, i) => {
      const cx = 386 + (i % 4) * 221;
      const cy = 412 + Math.floor(i / 4) * 151;
      const card = add(this.add.container(cx, cy));
      const position = this.lineup.indexOf(def.id);
      const selected = position >= 0;
      const state = season.roster[def.id];
      const bg = this.add.graphics();
      paintPanel(bg, 0, 0, 211, 141, {
        fill: selected ? COL.panelHi : COL.panel,
        radius: 16,
        stroke: selected ? COL.violetHi : COL.panelLine,
        strokeWidth: selected ? 3 : 1.5,
      });
      card.add(bg);

      const token = new PlayerToken(this, 37, 40, { radius: 20, color: COL.home, trim: COL.homeTrim, number: def.number, vitals: true, captain: def.captain });
      token.setVitals(state.stamina, state.morale);
      card.add(token);
      card.add(txt(this, 72, 13, def.name, { size: 20, weight: '800' }));
      card.add(txt(this, 72, 39, t(ROLE_SHORT[def.role]), { size: 13, weight: '600', color: COL.inkSoft }));
      card.add(chip(this, 12, 72, t(TRAITS[def.trait].name), { color: TRAITS[def.trait].color, size: 12 }).box);
      if (selected) {
        const tag = chip(this, 0, 0, t(STR.prep.position, { n: position + 1 }), { color: COL.violetHi, size: 11, filled: true, h: 19, padX: 7 });
        tag.box.setPosition(211 - tag.width - 9, 9);
        card.add(tag.box);
      }

      card.add(txt(this, 14, 102, t(STR.common.atk), { size: 10.5, weight: '700', color: COL.inkDim, spacing: 1.5 }));
      card.add(txt(this, 14, 113, String(def.attack), { size: 19, weight: '800' }));
      card.add(txt(this, 54, 102, t(STR.common.def), { size: 10.5, weight: '700', color: COL.inkDim, spacing: 1.5 }));
      card.add(txt(this, 54, 113, String(def.defense), { size: 19, weight: '800' }));

      const vitals = this.add.graphics();
      drawIcon(vitals, 'heart', 104, 108, 13, COL.coral);
      drawIcon(vitals, 'bolt', 104, 126, 14, COL.gold);
      card.add(vitals);
      card.add(new Meter(this, 116, 104, { w: 58, h: 8, value: state.morale, color: barColor(state.morale) }).g);
      card.add(new Meter(this, 116, 122, { w: 58, h: 8, value: state.stamina, color: barColor(state.stamina) }).g);
      card.add(txt(this, 199, 108, String(Math.round(state.morale)), { size: 12, weight: '700', color: COL.inkSoft, ox: 1, oy: 0.5 }));
      card.add(txt(this, 199, 126, String(Math.round(state.stamina)), { size: 12, weight: '700', color: COL.inkSoft, ox: 1, oy: 0.5 }));

      makeHit(card, 0, 0, 211, 141);
      card.on(Phaser.Input.Events.GAMEOBJECT_POINTER_OVER, () => this.setFocus({ kind: 'player', id: def.id }));
      card.on(Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN, () => this.tapPlayer(def.id));
    });

    // Badges
    add(txt(this, 822, 252, t(STR.prep.badges).toUpperCase(), { size: 12, weight: '700', color: COL.gold, spacing: 3 }));
    add(
      txt(this, 1244, 252, t(STR.prep.badgesHint, { n: this.equipped.length, max: RULES.badgeSlots }), {
        size: 12.5,
        weight: '600',
        color: this.equipped.length === RULES.badgeSlots ? COL.mint : COL.inkSoft,
        ox: 1,
      }),
    );
    BADGES.forEach((badge, i) => {
      const bx = 820 + (i % 3) * 144;
      const by = 276 + Math.floor(i / 3) * 40;
      const unlocked = GameState.isUnlocked(badge.id);
      const on = this.equipped.includes(badge.id);
      const item = add(this.add.container(bx, by));
      const bg = this.add.graphics();
      paintPanel(bg, 0, 0, 136, 35, {
        fill: on ? badge.color : COL.bgDeep,
        alpha: on ? 0.24 : 0.5,
        radius: 10,
        stroke: on ? badge.color : COL.panelLine,
        strokeWidth: on ? 2.5 : 1.5,
      });
      drawIcon(bg, unlocked ? badge.icon : 'lock', 19, 17.5, 20, unlocked ? badge.color : COL.inkDim);
      item.add(bg);
      item.add(
        txt(this, 36, 17.5, t(badge.name), { size: 11.5, weight: '700', color: unlocked ? COL.ink : COL.inkDim, oy: 0.5, wrap: 96, lineGap: -2 }),
      );
      makeHit(item, 0, 0, 136, 35);
      item.on(Phaser.Input.Events.GAMEOBJECT_POINTER_OVER, () => this.setFocus({ kind: 'badge', id: badge.id }));
      item.on(Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN, () => this.tapBadge(badge.id));
    });

    // Start button
    const missing = RULES.startersCount - chosen.length;
    this.startButton.setEnabled(missing === 0);
    this.startButton.setLabel(missing === 0 ? t(STR.prep.start) : t(STR.prep.needMore, { n: missing }));
  }

  private renderFocus(): void {
    this.focusBox.removeAll(true);
    const add = (object: Phaser.GameObjects.GameObject): void => {
      this.focusBox.add(object);
    };
    const x = 824;
    const focus = this.focus;
    if (!focus) {
      add(txt(this, x, 94, t(STR.prep.focusTitle).toUpperCase(), { size: 12, weight: '700', color: COL.gold, spacing: 3 }));
      add(txt(this, x, 118, t(STR.prep.focusHint), { size: 15, weight: '500', color: COL.inkSoft, wrap: 418, lineGap: 4 }));
      return;
    }
    if (focus.kind === 'player') {
      const def = PLAYER_BY_ID[focus.id];
      const trait = TRAITS[def.trait];
      add(txt(this, x, 90, `${def.name}  ·  ${t(ROLES[def.role])}${def.captain ? `  ·  ${t(STR.prep.captain)}` : ''}`, { size: 17, weight: '800' }));
      const tag = chip(this, x, 116, t(trait.name), { color: trait.color, size: 12 });
      add(tag.box);
      const effect = txt(this, x, 143, t(trait.effect), { size: 13.5, weight: '600', color: COL.ink, wrap: 418, lineGap: 2 });
      add(effect);
      add(txt(this, x, 143 + effect.height + 5, t(def.bio), { size: 12.5, weight: '500', italic: true, color: COL.inkSoft, wrap: 418, lineGap: 1 }));
      return;
    }
    const badge = BADGE_BY_ID[focus.id];
    const unlocked = GameState.isUnlocked(badge.id);
    add(txt(this, x, 90, t(badge.name), { size: 17, weight: '800' }));
    const kind = chip(this, x, 116, t(badge.kind === 'active' ? STR.prep.active : STR.prep.passive), { color: badge.color, size: 12 });
    add(kind.box);
    if (!unlocked) {
      const progress = GameState.badgeProgress(badge.id);
      const lock = chip(this, x + kind.width + 8, 116, `${t(STR.prep.locked)}${progress ? `  ${progress[0]}/${progress[1]}` : ''}`, { color: COL.inkDim, size: 12 });
      add(lock.box);
    }
    const effect = txt(this, x, 143, t(badge.effect), { size: 13.5, weight: '600', wrap: 418, lineGap: 2 });
    add(effect);
    if (!unlocked && badge.unlock) {
      add(txt(this, x, 143 + effect.height + 5, `${t(STR.prep.toUnlock)} ${t(badge.unlock)}`, { size: 12.5, weight: '600', color: COL.gold, wrap: 418 }));
    }
  }

  // ───────────────────────────────────────────────────────────── interactions

  private setFocus(focus: Focus): void {
    const same = focus && this.focus && focus.kind === this.focus.kind && focus.id === this.focus.id;
    if (same) return;
    this.focus = focus;
    this.renderFocus();
  }

  private tapSpot(index: number): void {
    Sound.play('click');
    const occupant = this.lineup[index];
    if (this.armed === index) {
      // Second tap on the same spot: send its player back to the bench.
      this.lineup[index] = null;
      this.armed = null;
    } else if (this.armed !== null) {
      // A different spot was waiting: swap the two.
      const from = this.armed;
      [this.lineup[from], this.lineup[index]] = [this.lineup[index], this.lineup[from]];
      this.armed = null;
    } else {
      this.armed = index;
      if (occupant) this.focus = { kind: 'player', id: occupant };
    }
    this.dirty = true;
  }

  private tapPlayer(id: string): void {
    Sound.play('click');
    this.focus = { kind: 'player', id };
    const current = this.lineup.indexOf(id);
    if (this.armed !== null) {
      const target = this.armed;
      const displaced = this.lineup[target];
      if (current >= 0) this.lineup[current] = displaced; // swap two starters
      this.lineup[target] = id;
      this.armed = null;
    } else if (current >= 0) {
      this.lineup[current] = null;
    } else {
      const free = FILL_ORDER.find((index) => this.lineup[index] === null);
      if (free !== undefined) this.lineup[free] = id;
    }
    this.dirty = true;
  }

  private tapBadge(id: BadgeId): void {
    Sound.play('click');
    this.focus = { kind: 'badge', id };
    if (GameState.isUnlocked(id)) {
      if (this.equipped.includes(id)) this.equipped = this.equipped.filter((b) => b !== id);
      else this.equipped = [...this.equipped, id].slice(-RULES.badgeSlots);
    }
    this.dirty = true;
  }

  /** A sensible six: the fittest and most skilled, with the setter if she can stand, hitters at the net. */
  private suggest(): void {
    const roster = GameState.current.roster;
    const fitness = (p: PlayerDef): number => {
      const s = roster[p.id];
      const stamina = s.stamina >= TUNING.staminaComfort ? 1 : TUNING.staminaFloor + (1 - TUNING.staminaFloor) * (s.stamina / TUNING.staminaComfort);
      return (p.attack + p.defense) * stamina * (0.86 + 0.24 * (s.morale / 100)) + (p.role === 'setter' ? 4 : 0);
    };
    const six = [...PLAYERS].sort((p, q) => fitness(q) - fitness(p)).slice(0, RULES.startersCount);
    const setter = six.find((p) => p.role === 'setter');
    const rest = six.filter((p) => p !== setter).sort((p, q) => q.attack - p.attack);
    const hitters = rest.slice(0, setter ? 2 : 3);
    const backs = rest.slice(setter ? 2 : 3).sort((p, q) => q.defense - p.defense);
    const order: (PlayerDef | undefined)[] = setter
      ? [backs[1], setter, hitters[1], hitters[0], backs[2], backs[0]]
      : [backs[1], hitters[2], hitters[1], hitters[0], backs[2], backs[0]];
    this.lineup = order.map((p) => p?.id ?? null);
    this.armed = null;
    this.dirty = true;
  }

  private clear(): void {
    this.lineup = this.lineup.map(() => null);
    this.armed = null;
    this.dirty = true;
  }

  private start(): void {
    const lineup = this.lineup.filter((id): id is string => id !== null);
    if (lineup.length !== RULES.startersCount) return;
    GameState.setPrep(lineup, this.equipped);
    goTo(this, 'Match');
  }
}
