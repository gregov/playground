import Phaser from 'phaser';
import { Sound } from '../audio/sound';
import { COL, H, RULES, W } from '../config';
import { BADGE_BY_ID, type BadgeId } from '../data/badges';
import type { OpponentDef } from '../data/opponents';
import { HOME_TEAM, PLAYERS, PLAYER_BY_ID } from '../data/players';
import { SCENARIOS } from '../data/scenarios';
import { STR } from '../data/strings';
import { t, type L } from '../i18n';
import { pickScenario } from '../sim/casting';
import { FRONT_ROW, MatchEngine, type ActiveBadge, type Beat, type CourtPlayer, type PointInfo, type Side, type Stance } from '../sim/MatchEngine';
import { TUNING } from '../sim/tuning';
import { GameState, type ChoiceRecord, type MatchOutcome } from '../state/GameState';
import { backdrop, chip, goTo, makeHit, paintPanel, panel, scrim, setupScene, txt } from '../ui/draw';
import { drawBall, drawFace, drawIcon, moodOf, type IconName } from '../ui/icons';
import { soundToggles } from '../ui/soundToggles';
import { Button, Meter, PlayerToken, Segmented } from '../ui/widgets';
import type { PostMatchData } from './PostMatchScene';
import type { TimeoutData } from './TimeoutScene';

interface Point {
  x: number;
  y: number;
}

/** The court, seen from above: home team on the left, net in the middle. A real court is 18 m by 9 m. */
const COURT = { x: 290, y: 176, w: 700, h: 350 };
const NET_X = COURT.x + COURT.w / 2;
const HALF = COURT.w / 2;

/** Where each position stands, as fractions of a half-court: x from the end line to the net, y across. */
const STANDING: [number, number][] = [
  [0.26, 0.82], // 1: back right (serves)
  [0.8, 0.82], //  2: front right
  [0.8, 0.5], //   3: front middle
  [0.8, 0.18], //  4: front left
  [0.26, 0.18], // 5: back left
  [0.2, 0.5], //   6: back middle
];

const other = (side: Side): Side => (side === 'home' ? 'away' : 'home');
/** +1 if this side hits toward the right of the screen, -1 otherwise. */
const facing = (side: Side): number => (side === 'home' ? 1 : -1);

function standing(side: Side, slot: number): Point {
  const [fx, fy] = STANDING[slot];
  return side === 'home'
    ? { x: COURT.x + fx * HALF, y: COURT.y + fy * COURT.h }
    : { x: COURT.x + COURT.w - fx * HALF, y: COURT.y + (1 - fy) * COURT.h };
}
const serveSpot = (side: Side): Point => {
  const base = standing(side, 0);
  return { x: side === 'home' ? COURT.x - 30 : COURT.x + COURT.w + 30, y: base.y };
};
const setterSpot = (side: Side): Point => ({ x: NET_X - facing(side) * 36, y: COURT.y + (side === 'home' ? 0.62 : 0.38) * COURT.h });
const attackSpot = (side: Side, slot: number): Point => ({ x: NET_X - facing(side) * 30, y: standing(side, slot).y });
/** Where players come on and go off: beside the court, level with the attack line, as in a real match. */
const SUB_ZONE: Point = { x: NET_X - COURT.w / 6 - 26, y: COURT.y + COURT.h + 30 };
/** Rows of the team list: six places for the players on court, then two for the bench. */
const ROW_Y = [166, 212, 258, 304, 350, 396, 470, 516];

const tensionColor = (v: number): number => (v >= TUNING.crisisTension ? COL.red : v >= 40 ? COL.amber : COL.mint);
const barColor = (v: number): number => (v >= 60 ? COL.mint : v >= 35 ? COL.amber : COL.red);

interface RosterRow {
  player: CourtPlayer;
  box: Phaser.GameObjects.Container;
  /** Outline and tint showing the row's part in a change of player. */
  mark: Phaser.GameObjects.Graphics;
  disc: Phaser.GameObjects.Graphics;
  number: Phaser.GameObjects.Text;
  name: Phaser.GameObjects.Text;
  morale: Meter;
  stamina: Meter;
  face: Phaser.GameObjects.Graphics;
  place: Phaser.GameObjects.Text;
  flash: Phaser.GameObjects.Graphics;
  /** Index into ROW_Y. */
  at: number;
  hover: boolean;
}

interface BadgeCard {
  id: BadgeId;
  bg: Phaser.GameObjects.Graphics;
  status: Phaser.GameObjects.Text;
  box: Phaser.GameObjects.Container;
}

/** The match: a top-down court where rallies play out, and the coach's controls around it. */
export class MatchScene extends Phaser.Scene {
  private engine!: MatchEngine;
  private opponent!: OpponentDef;
  private alive = false;
  private paused = false;
  private speed = 1;
  private timeoutQueued = false;
  /** A change of player in the making: the first row tapped. */
  private subPick: string | null = null;
  /** A change of player called, made at the next dead ball. */
  private subQueued: { out: string; in: string } | null = null;
  private choices: ChoiceRecord[] = [];

  private homeTokens = new Map<string, PlayerToken>();
  private awayTokens: PlayerToken[] = [];
  /**
   * Who stands on each position during the rally being shown. The engine rotates a team the instant it wins
   * the serve back, so the last touch of a rally has to be drawn from this snapshot, not from the engine.
   */
  private onCourt: { home: PlayerToken[]; away: PlayerToken[]; players: CourtPlayer[] } = { home: [], away: [], players: [] };
  private moves = new Map<PlayerToken, { tween: Phaser.Tweens.Tween; done: () => void }>();
  private ball!: Phaser.GameObjects.Graphics;
  private ballShadow!: Phaser.GameObjects.Graphics;
  private ballAt = { x: 0, y: 0, z: 0 };

  private scoreText!: Record<Side, Phaser.GameObjects.Text>;
  private serveMark!: Phaser.GameObjects.Graphics;
  private serveAt: Record<Side, number> = { home: 0, away: 0 };
  private pointTag!: Phaser.GameObjects.Container;
  private momentumBar!: Phaser.GameObjects.Graphics;
  private momentumShown = 0;
  private momentumTween?: Phaser.Tweens.Tween;
  private tension!: Meter;
  private tensionValue!: Phaser.GameObjects.Text;
  private spirit!: Meter;
  private spiritValue!: Phaser.GameObjects.Text;
  private pips!: Phaser.GameObjects.Graphics;
  private rows: RosterRow[] = [];
  private benchLabel!: Phaser.GameObjects.Text;
  private subCount!: Phaser.GameObjects.Text;
  private subIcon!: Phaser.GameObjects.Graphics;
  private badgeCards: BadgeCard[] = [];
  private planHint!: Phaser.GameObjects.Text;
  private eye!: Phaser.GameObjects.Text;
  private logBox!: Phaser.GameObjects.Container;
  private logLines: { text: string; won: boolean; score: string }[] = [];
  private pauseButton!: Button;
  private pausedLabel!: Phaser.GameObjects.Container;
  private modal?: Phaser.GameObjects.Container;

  constructor() {
    super('Match');
  }

  create(): void {
    setupScene(this);
    backdrop(this);
    const season = GameState.current;
    this.opponent = GameState.opponent();
    const enter = (id: string) => ({ def: PLAYER_BY_ID[id], ...season.roster[id] });
    this.engine = new MatchEngine({
      opponent: this.opponent,
      lineup: season.lineup.map(enter),
      bench: PLAYERS.filter((p) => !season.lineup.includes(p.id)).map((p) => enter(p.id)),
      badges: season.equipped,
      spirit: season.spirit,
    });

    this.alive = true;
    this.paused = false;
    this.speed = 1;
    this.timeoutQueued = false;
    this.subPick = null;
    this.subQueued = null;
    this.choices = [];
    this.homeTokens = new Map();
    this.awayTokens = [];
    this.moves = new Map();
    this.rows = [];
    this.badgeCards = [];
    this.logLines = [];
    this.momentumShown = 0;
    this.modal = undefined;
    this.tweens.timeScale = 1;
    this.time.timeScale = 1;

    this.drawCourt();
    this.buildTokens();
    this.syncPositions();
    this.buildScoreboard();
    this.buildMeters();
    this.buildSystemButtons();
    this.buildRoster();
    this.buildOpponentPanel();
    this.buildBadges();
    this.buildPlan();
    this.refresh(false);

    const keys = this.input.keyboard;
    keys?.on('keydown-SPACE', () => this.togglePause());
    keys?.on('keydown-ONE', () => this.pressBadge(0));
    keys?.on('keydown-TWO', () => this.pressBadge(1));
    keys?.on('keydown-ESC', () => {
      if (!this.subPick) return;
      this.subPick = null;
      this.paintRows();
    });
    Sound.setIntensity(0);
    Sound.music('match');
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.alive = false;
      keys?.removeAllListeners();
    });

    this.run().catch((error: unknown) => console.error(error));
  }

  // ───────────────────────────────────────────────────────────── building the screen

  private drawCourt(): void {
    const { x, y, w, h } = COURT;
    const g = this.add.graphics();
    g.fillStyle(COL.bgDeep, 0.4);
    g.fillRoundedRect(x - 44, y - 38, w + 88, h + 88, 26);
    g.fillStyle(COL.floor, 1);
    g.fillRoundedRect(x - 44, y - 44, w + 88, h + 88, 26);
    g.fillStyle(COL.court, 1);
    g.fillRect(x, y, w, h);
    g.fillStyle(COL.courtFront, 1);
    g.fillRect(NET_X - w / 6, y, w / 3, h);
    g.lineStyle(4, COL.line, 1);
    g.strokeRect(x, y, w, h);
    g.lineStyle(3, COL.line, 0.9);
    g.lineBetween(NET_X - w / 6, y, NET_X - w / 6, y + h);
    g.lineBetween(NET_X + w / 6, y, NET_X + w / 6, y + h);
    // the net, its shadow and its posts
    g.fillStyle(COL.bgDeep, 0.3);
    g.fillRect(NET_X + 1, y - 18, 9, h + 36);
    g.fillStyle(COL.ink, 1);
    g.fillRect(NET_X - 3.5, y - 18, 7, h + 36);
    g.fillStyle(COL.bgDeep, 0.5);
    for (let ny = y - 12; ny < y + h + 14; ny += 12) g.fillRect(NET_X - 3.5, ny, 7, 2);
    g.fillStyle(COL.gold, 1);
    g.fillCircle(NET_X, y - 20, 6);
    g.fillCircle(NET_X, y + h + 20, 6);

    this.ballShadow = this.add.graphics().setDepth(11).setVisible(false);
    this.ballShadow.fillStyle(0x000000, 0.3);
    this.ballShadow.fillEllipse(0, 0, 20, 11);
    this.ball = this.add.graphics().setDepth(14).setVisible(false);
    drawBall(this.ball, 0, 0, 10);
  }

  private buildTokens(): void {
    // Bench players get a token too, kept out of sight by the substitution zone until they come on.
    [...this.engine.home, ...this.engine.bench].forEach((player, i) => {
      const onCourt = i < this.engine.home.length;
      const at = onCourt ? standing('home', i) : SUB_ZONE;
      const token = new PlayerToken(this, at.x, at.y, {
        color: COL.home,
        trim: COL.homeTrim,
        number: player.def.number,
        name: player.def.name,
        vitals: true,
        captain: player.def.captain,
      }).setDepth(10);
      token.setVisible(onCourt);
      this.homeTokens.set(player.def.id, token);
    });
    [2, 6, 9, 11, 13, 17].forEach((number, slot) => {
      const at = standing('away', slot);
      this.awayTokens.push(new PlayerToken(this, at.x, at.y, { color: this.opponent.color, trim: this.opponent.trim, number }).setDepth(10));
    });
  }

  private buildScoreboard(): void {
    panel(this, 404, 8, 472, 72, { fill: COL.panel, radius: 20, stroke: COL.panelLine, strokeWidth: 1.5 });
    const dot = this.add.graphics();
    dot.fillStyle(COL.home, 1);
    dot.fillCircle(424, 44, 7);
    dot.lineStyle(2, COL.homeTrim, 1);
    dot.strokeCircle(424, 44, 7);
    dot.fillStyle(this.opponent.color, 1);
    dot.fillCircle(856, 44, 7);
    dot.lineStyle(2, this.opponent.trim, 1);
    dot.strokeCircle(856, 44, 7);
    const homeName = txt(this, 440, 44, HOME_TEAM.short, { size: 16, weight: '800', oy: 0.5, spacing: 1 });
    const awayName = txt(this, 840, 44, this.opponent.short, { size: 16, weight: '800', ox: 1, oy: 0.5, spacing: 1 });
    this.serveAt = { home: 440 + homeName.width + 14, away: 840 - awayName.width - 14 };
    txt(this, 640, 42, '–', { size: 30, weight: '700', color: COL.inkDim, ox: 0.5, oy: 0.5 });
    this.scoreText = {
      home: txt(this, 604, 44, '0', { size: 44, weight: '800', ox: 0.5, oy: 0.5 }),
      away: txt(this, 676, 44, '0', { size: 44, weight: '800', ox: 0.5, oy: 0.5 }),
    };
    this.serveMark = this.add.graphics();
    drawBall(this.serveMark, 0, 0, 7);

    this.momentumBar = this.add.graphics();
    txt(this, 640, 113, t(STR.common.momentum).toUpperCase(), { size: 10.5, weight: '800', color: COL.inkDim, spacing: 3, ox: 0.5, oy: 0.5 });
    this.pointTag = this.add.container(640, 150).setDepth(30).setVisible(false);
  }

  private buildMeters(): void {
    panel(this, 16, 8, 380, 112, { fill: COL.panel, radius: 20, stroke: COL.panelLine, strokeWidth: 1.5 });
    const icons = this.add.graphics();
    drawIcon(icons, 'bolt', 42, 31, 18, COL.amber);
    drawIcon(icons, 'rings', 42, 81, 20, COL.sky);
    txt(this, 60, 31, t(STR.common.tension).toUpperCase(), { size: 12, weight: '800', color: COL.inkSoft, spacing: 2.5, oy: 0.5 });
    this.tensionValue = txt(this, 376, 31, '0', { size: 17, weight: '800', ox: 1, oy: 0.5 });
    this.tension = new Meter(this, 34, 46, { w: 342, h: 13, color: COL.mint, mark: TUNING.crisisTension });
    txt(this, 60, 81, t(STR.common.spirit).toUpperCase(), { size: 12, weight: '800', color: COL.inkSoft, spacing: 2.5, oy: 0.5 });
    this.spiritValue = txt(this, 376, 81, '0', { size: 17, weight: '800', color: COL.sky, ox: 1, oy: 0.5 });
    this.spirit = new Meter(this, 34, 96, { w: 342, h: 10, color: COL.sky });
  }

  private buildSystemButtons(): void {
    panel(this, 884, 8, 380, 112, { fill: COL.panel, radius: 20, stroke: COL.panelLine, strokeWidth: 1.5 });
    txt(this, 906, 31, t(STR.common.timeouts).toUpperCase(), { size: 12, weight: '800', color: COL.inkSoft, spacing: 2.5, oy: 0.5 });
    this.pips = this.add.graphics();

    new Segmented<'1' | '2'>(this, 1040, 20, {
      w: 96,
      h: 38,
      options: [
        { value: '1', label: '1×' },
        { value: '2', label: '2×' },
      ],
      value: '1',
      onChange: (value) => {
        this.speed = Number(value);
        this.applyClock();
      },
    });
    this.pauseButton = new Button(this, 1170, 39, { w: 44, h: 38, icon: 'pause', fill: COL.panelHi, radius: 19, onClick: () => this.togglePause() });
    new Button(this, 1226, 39, { w: 44, h: 38, icon: 'back', quiet: true, stroke: COL.panelLine, radius: 19, onClick: () => this.askLeave() });
    const fullscreen = this.scale.fullscreen.available;
    if (fullscreen) {
      new Button(this, 1226, 89, { w: 44, h: 38, icon: 'expand', quiet: true, stroke: COL.panelLine, radius: 19, onClick: () => this.scale.toggleFullscreen() });
    }
    const right = fullscreen ? 1170 : 1226;
    soundToggles(this, [right - 56, 89], [right, 89], { w: 44, h: 38 });
    txt(this, 906, 104, t(STR.match.keys), { size: 11, weight: '600', color: COL.inkDim, oy: 0.5 });

    this.pausedLabel = this.add.container(NET_X, COURT.y + COURT.h / 2).setDepth(45).setVisible(false);
    const plate = this.add.graphics();
    paintPanel(plate, -150, -40, 300, 80, { fill: COL.bgDeep, alpha: 0.9, radius: 20, stroke: COL.gold, strokeWidth: 2.5 });
    this.pausedLabel.add([plate, txt(this, 0, 0, t(STR.match.paused).toUpperCase(), { size: 28, weight: '800', color: COL.gold, spacing: 5, ox: 0.5, oy: 0.5 })]);
  }

  private buildRoster(): void {
    panel(this, 16, 132, 216, 438, { fill: COL.panel, radius: 18, stroke: COL.panelLine, strokeWidth: 1.5 });
    txt(this, 32, 144, t(HOME_TEAM.name).toUpperCase(), { size: 12, weight: '800', color: COL.gold, spacing: 2.5 });
    // Changes left, top right of the list.
    this.subIcon = this.add.graphics();
    this.subCount = txt(this, 216, 151, '', { size: 13, weight: '800', ox: 1, oy: 0.5 });
    this.benchLabel = txt(this, 32, ROW_Y[6] - 8, '', { size: 10.5, weight: '800', color: COL.inkDim, spacing: 1.5, oy: 1 });

    [...this.engine.home, ...this.engine.bench].forEach((player, i) => {
      const box = this.add.container(0, ROW_Y[i]);
      const mark = this.add.graphics();
      const flash = this.add.graphics().setAlpha(0);
      flash.fillStyle(COL.ink, 0.16);
      flash.fillRoundedRect(22, -3, 204, 46, 10);
      const disc = this.add.graphics();
      const number = txt(this, 43, 21, String(player.def.number), { size: 13, weight: '800', ox: 0.5, oy: 0.5 });
      const name = txt(this, 66, 1, player.def.name, { size: 14.5, weight: '800' });
      const place = txt(this, 196, 3, '', { size: 11, weight: '700', color: COL.inkDim, ox: 1 });
      const icons = this.add.graphics();
      drawIcon(icons, 'heart', 71, 26, 10, COL.coral);
      drawIcon(icons, 'bolt', 71, 37, 11, COL.gold);
      const morale = new Meter(this, 82, 23, { w: 114, h: 6, color: COL.mint, value: player.morale });
      const stamina = new Meter(this, 82, 34, { w: 114, h: 6, color: COL.mint, value: player.stamina });
      const face = this.add.graphics();
      box.add([mark, flash, disc, number, name, place, icons, morale.g, stamina.g, face]);
      const row: RosterRow = { player, box, mark, disc, number, name, morale, stamina, face, place, flash, at: i, hover: false };
      makeHit(box, 22, -3, 204, 46);
      box.on(Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN, () => this.tapRow(row));
      box.on(Phaser.Input.Events.GAMEOBJECT_POINTER_OVER, () => {
        row.hover = true;
        this.paintRow(row);
      });
      box.on(Phaser.Input.Events.GAMEOBJECT_POINTER_OUT, () => {
        row.hover = false;
        this.paintRow(row);
      });
      this.rows.push(row);
    });
    this.paintRows();
  }

  private rowOf(id: string): RosterRow | undefined {
    return this.rows.find((r) => r.player.def.id === id);
  }

  /** Redraw the team list's part in changes of player: who is picked, who is called, who can be tapped. */
  private paintRows(): void {
    const e = this.engine;
    const left = e.subsLeft;
    this.subIcon.clear();
    drawIcon(this.subIcon, 'swap', 216 - 34, 151, 15, left > 0 ? COL.sky : COL.inkDim);
    this.subCount.setText(`${left}/${e.subsMax}`).setColor(left > 0 ? '#ffffff' : '#7d86bd');

    let label: string = t(STR.match.bench).toUpperCase();
    let color: number = COL.inkDim;
    if (this.subQueued) {
      label = t(STR.match.subQueued).toUpperCase();
      color = COL.gold;
    } else if (this.subPick) {
      const picked = this.rowOf(this.subPick);
      label = t(picked && e.home.includes(picked.player) ? STR.match.subPickIn : STR.match.subPickOut).toUpperCase();
      color = COL.gold;
    } else if (left === 0) {
      label = `${t(STR.match.bench)} · ${t(STR.match.subsNone)}`.toUpperCase();
    }
    this.benchLabel.setText(label).setColor('#' + color.toString(16).padStart(6, '0'));
    for (const row of this.rows) this.paintRow(row);
  }

  private paintRow(row: RosterRow): void {
    const e = this.engine;
    const id = row.player.def.id;
    const slot = e.home.indexOf(row.player);
    const onCourt = slot >= 0;
    const queuedOut = this.subQueued?.out === id;
    const queuedIn = this.subQueued?.in === id;
    const picked = this.subPick === id;
    const pickedRow = this.subPick ? this.rowOf(this.subPick) : undefined;
    const candidate = !!pickedRow && !picked && e.home.includes(pickedRow.player) !== onCourt;
    const tappable = !e.finished && (queuedOut || queuedIn || (!this.subQueued && e.canSubstitute()));

    row.disc.clear();
    row.disc.fillStyle(COL.home, onCourt ? 1 : 0.45);
    row.disc.fillCircle(43, 21, 14);
    row.disc.lineStyle(2, COL.homeTrim, onCourt ? 1 : 0.5);
    row.disc.strokeCircle(43, 21, 14);
    row.number.setAlpha(onCourt ? 1 : 0.6);
    row.name.setColor(onCourt ? '#ffffff' : '#b9c0ea');

    row.mark.clear();
    const outline = queuedOut ? COL.coral : queuedIn ? COL.mint : picked ? COL.gold : candidate ? COL.sky : null;
    if (outline !== null) {
      row.mark.fillStyle(outline, picked || queuedOut || queuedIn ? 0.14 : 0.07);
      row.mark.fillRoundedRect(22, -3, 204, 46, 10);
      row.mark.lineStyle(picked || queuedOut || queuedIn ? 2 : 1.5, outline, candidate ? 0.6 : 1);
      row.mark.strokeRoundedRect(22, -3, 204, 46, 10);
    } else if (row.hover && tappable) {
      row.mark.fillStyle(COL.ink, 0.06);
      row.mark.fillRoundedRect(22, -3, 204, 46, 10);
    }

    if (queuedOut || queuedIn) {
      row.place.setText(t(queuedOut ? STR.match.subOut : STR.match.subIn)).setColor(queuedOut ? '#ff6b5e' : '#3ddc97');
    } else if (onCourt) {
      const front = (FRONT_ROW as readonly number[]).includes(slot);
      row.place.setText(`${t(front ? STR.match.front : STR.match.back)} ${slot + 1}`).setColor(front ? '#ffd23f' : '#7d86bd');
    } else {
      row.place.setText('');
    }

    if (tappable) row.box.setInteractive();
    else row.box.disableInteractive();
  }

  /** The coach taps a name in the team list: pick, complete, or cancel a change of player. */
  private tapRow(row: RosterRow): void {
    const e = this.engine;
    if (this.modal || !this.alive || e.finished) return;
    const id = row.player.def.id;
    if (this.subQueued) {
      // Tapping either player of a change already called takes it back.
      if (this.subQueued.out === id || this.subQueued.in === id) {
        this.subQueued = null;
        Sound.play('click');
        this.paintRows();
      }
      return;
    }
    if (!e.canSubstitute()) return;
    const onCourt = e.home.includes(row.player);
    const picked = this.subPick ? this.rowOf(this.subPick) : undefined;
    if (picked && picked !== row && e.home.includes(picked.player) !== onCourt) {
      this.subQueued = onCourt ? { out: id, in: picked.player.def.id } : { out: picked.player.def.id, in: id };
      this.subPick = null;
      Sound.play('select');
    } else {
      this.subPick = this.subPick === id ? null : id;
      Sound.play('click');
    }
    this.paintRows();
  }

  private buildOpponentPanel(): void {
    const o = this.opponent;
    panel(this, 1048, 132, 216, 438, { fill: COL.panel, radius: 18, stroke: COL.panelLine, strokeWidth: 1.5 });
    txt(this, 1064, 144, `${t(o.name)}`.toUpperCase(), { size: 12, weight: '800', color: COL.gold, spacing: 2, wrap: 190 });
    txt(this, 1064, 164, t(o.quirkName), { size: 14, weight: '800' });
    const effect = txt(this, 1064, 184, t(o.quirkEffect), { size: 12.5, weight: '500', color: COL.inkSoft, wrap: 186, lineGap: 2 });
    const top = 184 + effect.height + 14;
    const rule = this.add.graphics();
    rule.lineStyle(1.5, COL.panelLine, 1);
    rule.lineBetween(1064, top, 1248, top);
    txt(this, 1064, top + 10, t(STR.match.log).toUpperCase(), { size: 10.5, weight: '800', color: COL.inkDim, spacing: 2.5 });
    this.logBox = this.add.container(1064, top + 32);

    rule.lineBetween(1064, 478, 1248, 478);
    const eyeIcon = this.add.graphics();
    drawIcon(eyeIcon, 'whistle', 1073, 495, 16, COL.gold);
    txt(this, 1086, 495, t(STR.match.eye).toUpperCase(), { size: 10.5, weight: '800', color: COL.gold, spacing: 2.5, oy: 0.5 });
    this.eye = txt(this, 1064, 508, '', { size: 12.5, weight: '600', color: COL.ink, wrap: 186, lineGap: 2 });
  }

  private buildBadges(): void {
    const equipped = GameState.current.equipped;
    for (let i = 0; i < RULES.badgeSlots; i++) {
      const x = 16 + i * 310;
      const id = equipped[i];
      const box = this.add.container(x, 584);
      const bg = this.add.graphics();
      box.add(bg);
      if (!id) {
        paintPanel(bg, 0, 0, 300, 120, { fill: COL.panel, alpha: 0.5, radius: 18, stroke: COL.panelLine, strokeWidth: 1.5 });
        box.add(txt(this, 150, 60, t(STR.match.noBadge), { size: 14, weight: '600', color: COL.inkDim, ox: 0.5, oy: 0.5 }));
        continue;
      }
      const badge = BADGE_BY_ID[id];
      const art = this.add.graphics();
      art.fillStyle(badge.color, 0.18);
      art.fillCircle(46, 60, 30);
      art.lineStyle(2, badge.color, 0.9);
      art.strokeCircle(46, 60, 30);
      drawIcon(art, badge.icon, 46, 60, 34, badge.color);
      box.add(art);
      box.add(txt(this, 90, 18, t(badge.name), { size: 18, weight: '800' }));
      box.add(txt(this, 90, 43, t(STR.match.badgeShort[id]), { size: 12.5, weight: '500', color: COL.inkSoft, wrap: 196, lineGap: 1 }));
      const status = txt(this, 90, 94, '', { size: 13, weight: '800', color: COL.mint });
      box.add(status);
      if (badge.kind === 'active') {
        const key = chip(this, 0, 0, String(i + 1), { color: COL.inkDim, size: 11, h: 18, padX: 6 });
        key.box.setPosition(300 - key.width - 10, 10);
        box.add(key.box);
        makeHit(box, 0, 0, 300, 120);
        box.on(Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN, () => this.pressBadge(i));
      }
      this.badgeCards.push({ id, bg, status, box });
    }
  }

  private buildPlan(): void {
    panel(this, 636, 584, 628, 120, { fill: COL.panel, radius: 18, stroke: COL.panelLine, strokeWidth: 1.5 });
    txt(this, 656, 598, t(STR.match.plan).toUpperCase(), { size: 12, weight: '800', color: COL.gold, spacing: 2.5 });
    new Segmented<Stance>(this, 654, 620, {
      w: 592,
      h: 44,
      size: 16,
      options: [
        { value: 'attack', label: t(STR.match.planName.attack) },
        { value: 'balanced', label: t(STR.match.planName.balanced) },
        { value: 'safe', label: t(STR.match.planName.safe) },
      ],
      value: 'balanced',
      color: COL.violet,
      onChange: (stance) => {
        this.engine.stance = stance;
        this.planHint.setText(t(STR.match.planHint[stance]));
      },
    });
    this.planHint = txt(this, 656, 674, t(STR.match.planHint.balanced), { size: 13, weight: '500', color: COL.inkSoft, wrap: 590 });
  }

  // ───────────────────────────────────────────────────────────── keeping the screen in step with the engine

  private refresh(animate = true): void {
    const e = this.engine;
    this.scoreText.home.setText(String(e.score.home));
    this.scoreText.away.setText(String(e.score.away));
    this.serveMark.setPosition(this.serveAt[e.serving], 44);

    const point = e.finished ? null : e.setPoint();
    this.pointTag.removeAll(true);
    this.pointTag.setVisible(point !== null);
    if (point) {
      const tag = chip(this, 0, 0, t(STR.match.setPoint), { color: point === 'home' ? COL.mint : COL.red, size: 13, filled: true, h: 24, padX: 12 });
      tag.box.setPosition(-tag.width / 2, -12);
      this.pointTag.add(tag.box);
    }

    this.tension.set(e.tension, tensionColor(e.tension), animate);
    this.tensionValue.setText(String(Math.round(e.tension))).setColor('#' + tensionColor(e.tension).toString(16).padStart(6, '0'));
    this.spirit.set(e.spirit, undefined, animate);
    this.spiritValue.setText(String(Math.round(e.spirit)));

    if (animate && Math.abs(this.momentumShown - e.momentum) > 0.5) {
      this.momentumTween?.stop();
      this.momentumTween = this.tweens.addCounter({
        from: this.momentumShown,
        to: e.momentum,
        duration: 380,
        ease: 'Cubic.easeOut',
        onUpdate: (tween) => {
          this.momentumShown = tween.getValue() ?? e.momentum;
          this.paintMomentum();
        },
      });
    } else if (!animate) {
      this.momentumShown = e.momentum;
      this.paintMomentum();
    }

    this.pips.clear();
    for (let i = 0; i < e.timeoutsMax; i++) {
      const x = 918 + i * 34;
      const left = i < e.timeouts;
      this.pips.fillStyle(left ? COL.gold : COL.bgDeep, left ? 1 : 0.6);
      this.pips.fillCircle(x, 70, 13);
      this.pips.lineStyle(2, left ? COL.gold : COL.panelLine, 1);
      this.pips.strokeCircle(x, 70, 13);
      drawIcon(this.pips, 'timeout', x, 70, 15, left ? COL.bgDeep : COL.panelLine);
    }

    for (const row of this.rows) {
      const p = row.player;
      row.morale.set(p.morale, barColor(p.morale), animate);
      row.stamina.set(p.stamina, barColor(p.stamina), animate);
      row.face.clear();
      drawFace(row.face, 214, 21, 8, moodOf(p.morale));
      this.homeTokens.get(p.def.id)?.setVitals(p.stamina, p.morale);
    }
    this.paintRows();

    this.refreshBadges();
    this.eye.setText(this.coachEye());

    // The music heats up with the tension, and again in a close finish.
    const close = Math.max(e.score.home, e.score.away) >= 11 && Math.abs(e.score.home - e.score.away) <= 2 ? 0.75 : 0;
    Sound.setIntensity(e.finished ? 0 : Math.max(close, (e.tension - 28) / 40));
  }

  private paintMomentum(): void {
    const g = this.momentumBar;
    const w = 440;
    const x = NET_X - w / 2;
    const y = 92;
    g.clear();
    g.fillStyle(COL.bgDeep, 0.75);
    g.fillRoundedRect(x, y, w, 12, 6);
    const m = Phaser.Math.Clamp(this.momentumShown, -100, 100);
    const reach = (Math.abs(m) / 100) * (w / 2);
    if (reach > 1) {
      g.fillStyle(m > 0 ? COL.violetHi : this.opponent.trim, 1);
      // the bar grows from the middle toward the team that has the momentum
      if (m > 0) g.fillRoundedRect(NET_X - reach, y, reach, 12, { tl: 6, bl: 6, tr: 0, br: 0 });
      else g.fillRoundedRect(NET_X, y, reach, 12, { tl: 0, bl: 0, tr: 6, br: 6 });
    }
    g.fillStyle(COL.ink, 1);
    g.fillRect(NET_X - 1.5, y - 3, 3, 18);
  }

  private refreshBadges(): void {
    const e = this.engine;
    for (const card of this.badgeCards) {
      const badge = BADGE_BY_ID[card.id];
      let text: string;
      let color: number = COL.mint;
      let lit = false;
      let dim = false;
      if (badge.kind === 'passive') {
        text = t(STR.match.passiveOn);
      } else {
        const id = card.id as ActiveBadge;
        const running = id === 'inspiringSpeech' ? e.buffs.speech : id === 'straightTalk' ? e.buffs.clear : id === 'tacticalTimeout' ? e.buffs.focus : 0;
        if (id === 'tacticalTimeout' && this.timeoutQueued) {
          text = t(STR.match.queued);
          color = COL.gold;
          lit = true;
        } else if (running > 0) {
          text = t(STR.match.running, { n: running });
          color = COL.gold;
          lit = true;
        } else if (e.canUse(id)) {
          text = t(id === 'tacticalTimeout' ? STR.match.readyTimeout : STR.match.ready);
          lit = true;
        } else {
          text = t(id === 'tacticalTimeout' ? STR.match.noTimeoutLeft : STR.match.used);
          color = COL.inkDim;
          dim = true;
        }
      }
      card.status.setText(text).setColor('#' + color.toString(16).padStart(6, '0'));
      card.box.setAlpha(dim ? 0.55 : 1);
      card.bg.clear();
      paintPanel(card.bg, 0, 0, 300, 120, {
        fill: lit ? COL.panelHi : COL.panel,
        radius: 18,
        stroke: lit ? badge.color : COL.panelLine,
        strokeWidth: lit ? 2.5 : 1.5,
      });
    }
  }

  /** One line of advice about whatever most needs the coach's attention right now. */
  private coachEye(): string {
    const e = this.engine;
    const tired = [...e.home].sort((a, b) => a.stamina - b.stamina)[0];
    const down = [...e.home].sort((a, b) => a.morale - b.morale)[0];
    if (e.tension >= TUNING.crisisTension - 12) return t(STR.match.eyeTension);
    if (tired.stamina < 28 && e.buffs.speech <= 0) {
      return t(e.canSubstitute() && !this.subQueued ? STR.match.eyeTiredSub : STR.match.eyeTired, { name: tired.def.name });
    }
    if (down.morale < 35) return t(STR.match.eyeDown, { name: down.def.name });
    if (e.momentum <= -40) return t(STR.match.eyeMomentumLost);
    if (e.momentum >= 40) return t(STR.match.eyeMomentum);
    return t(STR.match.eyeCalm);
  }

  // ───────────────────────────────────────────────────────────── time, pause, leaving

  private applyClock(): void {
    this.tweens.timeScale = this.speed;
    this.time.timeScale = this.speed;
    this.tweens.paused = this.paused;
    this.time.paused = this.paused;
  }

  private togglePause(): void {
    if (this.modal || !this.alive || this.engine.finished) return;
    this.paused = !this.paused;
    this.applyClock();
    this.pausedLabel.setVisible(this.paused);
    this.pauseButton.restyle({ icon: this.paused ? 'play' : 'pause', fill: this.paused ? COL.gold : COL.panelHi, ink: this.paused ? COL.bgDeep : COL.ink });
  }

  private askLeave(): void {
    if (this.modal) return;
    const wasPaused = this.paused;
    this.paused = true;
    this.applyClock();
    const w = 560;
    const h = 250;
    const x = (W - w) / 2;
    const y = (H - h) / 2;
    const layer = this.add.container(0, 0).setDepth(100);
    layer.add(scrim(this));
    layer.add(panel(this, x, y, w, h, { fill: COL.panel, radius: 26, stroke: COL.panelLine }));
    layer.add(txt(this, x + 40, y + 34, t(STR.match.leaveTitle), { size: 28, weight: '800' }));
    layer.add(txt(this, x + 40, y + 84, t(STR.match.leaveBody), { size: 18, weight: '500', color: COL.inkSoft, wrap: w - 80, lineGap: 5 }));
    const close = (): void => {
      layer.destroy();
      this.modal = undefined;
      this.paused = wasPaused;
      this.applyClock();
    };
    layer.add(new Button(this, x + w / 2 - 125, y + h - 54, { w: 220, h: 54, label: t(STR.match.stay), fill: COL.coral, onClick: close }));
    layer.add(
      new Button(this, x + w / 2 + 125, y + h - 54, {
        w: 220,
        h: 54,
        label: t(STR.match.leave),
        fill: COL.panelHi,
        onClick: () => {
          this.tweens.paused = false;
          this.time.paused = false;
          goTo(this, 'Menu');
        },
      }),
    );
    this.modal = layer;
  }

  // ───────────────────────────────────────────────────────────── small animation tools

  private tweenTo(config: Phaser.Types.Tweens.TweenBuilderConfig): Promise<void> {
    return new Promise((resolve) => {
      this.tweens.add({ ...config, onComplete: () => resolve() });
    });
  }

  private wait(ms: number): Promise<void> {
    return new Promise((resolve) => {
      this.time.delayedCall(ms, resolve);
    });
  }

  /** Walk a token somewhere. A newer move for the same token replaces the one in progress. */
  private move(token: PlayerToken, to: Point, ms: number): Promise<void> {
    const running = this.moves.get(token);
    if (running) {
      running.tween.stop();
      running.done();
    }
    return new Promise((resolve) => {
      const tween = this.tweens.add({
        targets: token,
        x: to.x,
        y: to.y,
        duration: ms,
        ease: 'Sine.easeInOut',
        onComplete: () => {
          if (this.moves.get(token)?.tween === tween) this.moves.delete(token);
          resolve();
        },
      });
      this.moves.set(token, { tween, done: resolve });
    });
  }

  private syncPositions(): void {
    const e = this.engine;
    this.onCourt = {
      players: [...e.home],
      home: e.home.map((p) => this.homeTokens.get(p.def.id)!),
      away: this.awayTokens.map((_, slot) => this.awayTokens[(slot + e.awayRotation) % this.awayTokens.length]),
    };
  }

  private tokenAt(side: Side, slot: number): PlayerToken {
    return this.onCourt[side][slot];
  }

  private tokensOf(side: Side): PlayerToken[] {
    return [0, 1, 2, 3, 4, 5].map((slot) => this.tokenAt(side, slot));
  }

  /** Send players back to where their position stands. */
  private settle(side: Side, ms: number, except: PlayerToken[] = []): Promise<void> {
    const walks = [0, 1, 2, 3, 4, 5]
      .map((slot) => ({ token: this.tokenAt(side, slot), at: standing(side, slot) }))
      .filter(({ token }) => !except.includes(token))
      .map(({ token, at }) => this.move(token, at, ms));
    return Promise.all(walks).then(() => undefined);
  }

  private placeBall(at: Point): void {
    this.ballAt = { x: at.x, y: at.y, z: 0 };
    this.ball.setVisible(true);
    this.ballShadow.setVisible(true);
    this.paintBall();
  }

  private paintBall(): void {
    const { x, y, z } = this.ballAt;
    this.ballShadow.setPosition(x + z * 0.1, y + 7 + z * 0.08).setAlpha(1 - Math.min(0.6, z / 130)).setScale(1 + z / 160);
    this.ball.setPosition(x, y - z * 0.5).setScale(1 + z / 95);
  }

  /** Fly the ball to a spot on the floor plan, rising to `peak` on the way. */
  private fly(to: Point, ms: number, peak: number): Promise<void> {
    const from = { x: this.ballAt.x, y: this.ballAt.y };
    const flight = { p: 0 };
    return this.tweenTo({
      targets: flight,
      p: 1,
      duration: ms,
      ease: 'Linear',
      onUpdate: () => {
        const p = flight.p;
        this.ballAt.x = Phaser.Math.Linear(from.x, to.x, p);
        this.ballAt.y = Phaser.Math.Linear(from.y, to.y, p);
        this.ballAt.z = peak * 4 * p * (1 - p);
        this.ball.rotation += 0.18;
        this.paintBall();
      },
    });
  }

  /** A ring spreading on the floor where the ball lands. */
  private impact(at: Point, color: number): void {
    Sound.play('land');
    const ring = this.add.graphics().setDepth(9).setPosition(at.x, at.y);
    ring.lineStyle(4, color, 1);
    ring.strokeCircle(0, 0, 12);
    this.tweens.add({ targets: ring, scale: 3.2, alpha: 0, duration: 520, ease: 'Cubic.easeOut', onComplete: () => ring.destroy() });
  }

  private float(at: Point, text: string, color: number, size = 34): void {
    const x = Phaser.Math.Clamp(at.x, COURT.x + 40, COURT.x + COURT.w - 40);
    const y = Phaser.Math.Clamp(at.y, COURT.y + 30, COURT.y + COURT.h - 20);
    const label = txt(this, x, y, text, { size, weight: '800', color, ox: 0.5, oy: 0.5, spacing: 1 }).setDepth(30).setStroke('#0a0e27', 7);
    label.setScale(0.5);
    this.tweens.add({ targets: label, scale: 1, duration: 180, ease: 'Back.easeOut' });
    this.tweens.add({ targets: label, y: y - 46, alpha: 0, delay: 620, duration: 480, ease: 'Cubic.easeIn', onComplete: () => label.destroy() });
  }

  private async banner(title: string, sub: string, color: number, hold = 1150, icon?: IconName): Promise<void> {
    const layer = this.add.container(NET_X, COURT.y + COURT.h / 2).setDepth(40);
    const plate = this.add.graphics();
    paintPanel(plate, -340, -66, 680, 132, { fill: COL.bgDeep, alpha: 0.93, radius: 26, stroke: color, strokeWidth: 3 });
    if (icon) drawIcon(plate, icon, -280, 0, 54, color);
    const shift = icon ? 34 : 0;
    layer.add([
      plate,
      txt(this, shift, sub ? -18 : 0, title, { size: 38, weight: '800', color, ox: 0.5, oy: 0.5 }),
      txt(this, shift, 28, sub, { size: 17, weight: '600', color: COL.inkSoft, ox: 0.5, oy: 0.5, wrap: 520, align: 'center' }),
    ]);
    layer.setScale(0.85).setAlpha(0);
    await this.tweenTo({ targets: layer, scale: 1, alpha: 1, duration: 200, ease: 'Back.easeOut' });
    await this.wait(hold);
    await this.tweenTo({ targets: layer, alpha: 0, duration: 180 });
    layer.destroy();
  }

  private flashRow(player: CourtPlayer | undefined): void {
    const row = this.rows.find((r) => r.player === player);
    if (!row) return;
    row.flash.setAlpha(1);
    this.tweens.add({ targets: row.flash, alpha: 0, duration: 700 });
  }

  // ───────────────────────────────────────────────────────────── the match loop

  private async run(): Promise<void> {
    const e = this.engine;
    Sound.play('whistle');
    await this.banner(`${HOME_TEAM.short}  ·  ${this.opponent.short}`, t(e.serving === 'home' ? STR.match.weServe : STR.match.theyServe), COL.gold, 1200, 'whistle');
    while (this.alive && !e.finished) {
      await this.rally();
      if (!this.alive || e.finished) break;
      if (this.subQueued) await this.substitution();
      if (!this.alive) break;
      if (e.pendingCrisis) await this.crisis();
      else if (this.timeoutQueued) await this.tacticalTimeout();
    }
    if (this.alive) await this.finish();
  }

  private async rally(): Promise<void> {
    const e = this.engine;
    e.startRally();
    let beat = e.nextBeat();
    for (;;) {
      await this.animate(beat);
      if (!this.alive) return;
      this.refresh();
      if (beat.point) break;
      beat = e.nextBeat();
    }
    await this.celebrate(beat.point);
  }

  private animate(beat: Beat): Promise<void> {
    switch (beat.kind) {
      case 'serve':
        return this.animateServe(beat);
      case 'receive':
        return this.animatePass(beat);
      case 'dig':
        return this.animatePass(beat);
      case 'set':
        return this.animateSet(beat);
      case 'attack':
        return this.animateAttack(beat);
    }
  }

  private async animateServe(beat: Beat): Promise<void> {
    const side = beat.side;
    const dir = facing(side);
    const server = this.tokenAt(side, 0);
    const from = serveSpot(side);
    Sound.play('whistle');
    await this.move(server, from, 300);
    this.placeBall({ x: from.x + dir * 12, y: from.y });
    await this.wait(160);
    server.hop(1.22);
    Sound.play('serve');
    if (side === 'home') this.flashRow(this.onCourt.players[0]);

    if (beat.result === 'fault') {
      if (Math.random() < 0.5) {
        await this.fly({ x: NET_X - dir * 9, y: Phaser.Math.Linear(from.y, COURT.y + COURT.h / 2, 0.5) }, 520, 34);
        Sound.play('touch');
      } else {
        const far = side === 'home' ? COURT.x + COURT.w + 46 : COURT.x - 46;
        await this.fly({ x: far, y: COURT.y + COURT.h * Phaser.Math.FloatBetween(0.25, 0.75) }, 780, 66);
        Sound.play('land');
      }
      return;
    }
    const receiver = this.tokenAt(other(side), beat.target);
    const landing = this.jitter({ x: receiver.x, y: receiver.y }, 12);
    void this.move(receiver, { x: landing.x + dir * 8, y: landing.y }, 420);
    await this.fly(landing, this.opponent.quirk === 'fastServers' && side === 'away' ? 600 : 760, 62);
  }

  /** A pass up to the setter: either the reception of a serve, or the follow-up to a dig. */
  private async animatePass(beat: Beat): Promise<void> {
    const side = beat.side;
    const passer = this.tokenAt(side, beat.slot);
    if (beat.result === 'ace') {
      passer.shake();
      Sound.play('touch');
      const away = side === 'home' ? COURT.x - 50 : COURT.x + COURT.w + 50;
      await this.fly({ x: away, y: this.ballAt.y + Phaser.Math.FloatBetween(-110, 110) }, 430, 30);
      Sound.play('land');
      return;
    }
    passer.hop(1.12);
    Sound.play('pass');
    void this.settle(other(side), 420);
    const spot = setterSpot(side);
    const setter = this.tokenAt(side, beat.target);
    void this.move(setter, spot, 480);
    await this.fly({ x: spot.x - facing(side) * 6, y: spot.y }, 640, 80);
  }

  private async animateSet(beat: Beat): Promise<void> {
    const side = beat.side;
    const setter = this.tokenAt(side, beat.slot);
    const hitter = this.tokenAt(side, beat.target);
    const spot = attackSpot(side, beat.target);
    setter.hop(1.12);
    Sound.play('set');
    void this.move(hitter, spot, 440);
    // The two defenders nearest the hitter close the block.
    const blockers = FRONT_ROW.map((slot) => this.tokenAt(other(side), slot))
      .sort((a, b) => Math.abs(a.y - spot.y) - Math.abs(b.y - spot.y))
      .slice(0, 2);
    blockers.forEach((token, i) => void this.move(token, { x: NET_X + facing(side) * 24, y: spot.y + (i === 0 ? -17 : 17) }, 460));
    await this.fly({ x: spot.x + facing(side) * 4, y: spot.y }, 520, 62);
  }

  private async animateAttack(beat: Beat): Promise<void> {
    const side = beat.side;
    const dir = facing(side);
    const defense = other(side);
    const hitter = this.tokenAt(side, beat.slot);
    const from = { x: this.ballAt.x, y: this.ballAt.y };
    hitter.hop(1.32, 140);
    Sound.play('spike');
    if (side === 'home') this.flashRow(this.onCourt.players[beat.slot]);
    for (const slot of FRONT_ROW) {
      const token = this.tokenAt(defense, slot);
      if (Math.abs(token.x - NET_X) < 40) token.hop(1.24, 150);
    }
    await this.wait(90);

    if (beat.result === 'out') {
      if (Math.random() < 0.4) {
        await this.fly({ x: NET_X - dir * 8, y: from.y + 14 }, 170, 10);
        Sound.play('touch');
      } else {
        const wide = Math.random() < 0.5;
        const end = defense === 'away' ? COURT.x + COURT.w + 40 : COURT.x - 40;
        const spot = wide
          ? { x: NET_X + dir * HALF * 0.6, y: from.y < COURT.y + COURT.h / 2 ? COURT.y - 34 : COURT.y + COURT.h + 34 }
          : { x: end, y: COURT.y + COURT.h * Phaser.Math.FloatBetween(0.2, 0.8) };
        await this.fly(spot, 360, 22);
        this.impact(spot, COL.ink);
      }
      return;
    }
    if (beat.result === 'stuffed') {
      await this.fly({ x: NET_X, y: from.y }, 120, 22);
      Sound.play('block');
      const spot = { x: NET_X - dir * Phaser.Math.Between(46, 100), y: from.y + Phaser.Math.Between(-36, 36) };
      await this.fly(spot, 240, 6);
      this.impact(spot, defense === 'home' ? COL.mint : COL.red);
      return;
    }
    if (beat.touched) {
      await this.fly({ x: NET_X + dir * 4, y: from.y }, 110, 24);
      Sound.play('touch');
    }

    const digger = this.tokenAt(defense, beat.target);
    if (beat.result === 'kill') {
      const spot = {
        x: NET_X + dir * HALF * Phaser.Math.FloatBetween(0.3, 0.88),
        y: COURT.y + COURT.h * Phaser.Math.FloatBetween(0.12, 0.88),
      };
      void this.move(digger, { x: Phaser.Math.Linear(digger.x, spot.x, 0.55), y: Phaser.Math.Linear(digger.y, spot.y, 0.55) }, 260);
      await this.fly(spot, beat.touched ? 340 : 290, 18);
      this.impact(spot, side === 'home' ? COL.mint : COL.red);
      await this.fly({ x: spot.x + dir * 46, y: spot.y + Phaser.Math.Between(-18, 18) }, 300, 20);
      return;
    }
    // dug: kept alive
    const landing = this.jitter({ x: digger.x, y: digger.y }, 16);
    void this.move(digger, { x: landing.x - dir * 6, y: landing.y }, 240);
    await this.fly(landing, beat.touched ? 380 : 320, 22);
    digger.hop(1.16);
    Sound.play('pass');
    if (defense === 'home') this.flashRow(this.onCourt.players[beat.target]);
  }

  private jitter(at: Point, by: number): Point {
    return { x: at.x + Phaser.Math.FloatBetween(-by, by), y: at.y + Phaser.Math.FloatBetween(-by, by) };
  }

  private async celebrate(point: PointInfo | undefined): Promise<void> {
    if (!point) return;
    const won = point.winner === 'home';
    Sound.play(won ? 'pointWon' : 'pointLost');
    const text = (won ? STR.match.callWon : STR.match.callLost)[point.reason];
    const where = { x: this.ballAt.x, y: this.ballAt.y - 30 };
    this.float(where, t(text), won ? COL.mint : COL.red);

    const score = this.scoreText[point.winner];
    score.setScale(1.45);
    this.tweens.add({ targets: score, scale: 1, duration: 420, ease: 'Back.easeOut' });

    if (point.scorer) {
      const token = this.homeTokens.get(point.scorer.def.id);
      token?.setGlow(1);
      token?.hop(1.3, 180);
      this.flashRow(point.scorer);
    }
    if (point.culprit) {
      this.homeTokens.get(point.culprit.def.id)?.shake();
      this.flashRow(point.culprit);
    }
    const winners = point.winner === 'home' ? this.tokensOf('home') : this.awayTokens;
    winners.forEach((token, i) => this.time.delayedCall(60 * i, () => token.hop(1.14, 130)));

    this.addLog(point);
    await this.wait(1000);
    for (const token of this.homeTokens.values()) token.setGlow(0);
    this.ball.setVisible(false);
    this.ballShadow.setVisible(false);
    this.syncPositions(); // the rally is over: from here on, everyone walks to her new position
    await Promise.all([this.settle('home', 440), this.settle('away', 440)]);
    this.refresh();
  }

  private addLog(point: PointInfo): void {
    const e = this.engine;
    const won = point.winner === 'home';
    const name = (point.scorer ?? point.culprit)?.def.name ?? '';
    const line: L = (won ? STR.match.logWon : STR.match.logLost)[point.reason];
    this.logLines.unshift({ text: t(line, { name }), won, score: `${e.score.home}–${e.score.away}` });
    const room = Math.floor((470 - (this.logBox.y + 4)) / 21);
    this.logLines = this.logLines.slice(0, Math.max(3, room));

    this.logBox.removeAll(true);
    this.logLines.forEach((entry, i) => {
      const y = i * 21;
      const dot = this.add.graphics();
      dot.fillStyle(entry.won ? COL.mint : COL.red, 1);
      dot.fillCircle(4, y + 8, 4);
      const score = txt(this, 14, y, entry.score, { size: 12, weight: '800', color: COL.inkSoft });
      const text = txt(this, 54, y, entry.text, { size: 12, weight: '600', color: i === 0 ? COL.ink : COL.inkSoft });
      if (text.width > 132) text.setScale(132 / text.width, 1);
      this.logBox.add([dot, score, text]);
      if (i > 0) [dot, score, text].forEach((o) => o.setAlpha(Math.max(0.35, 1 - i * 0.09)));
    });
  }

  // ───────────────────────────────────────────────────────────── the coach's actions

  private pressBadge(index: number): void {
    const card = this.badgeCards.find((c) => c.id === GameState.current.equipped[index]);
    if (!card || this.modal || this.paused || !this.alive) return;
    const badge = BADGE_BY_ID[card.id];
    if (badge.kind !== 'active') return;
    const id = card.id as ActiveBadge;
    if (!this.engine.canUse(id)) return;

    if (id === 'tacticalTimeout') {
      // A timeout can only be taken when the ball is dead: it is granted at the next whistle.
      if (this.timeoutQueued) return;
      this.timeoutQueued = true;
      Sound.play('select');
      this.refreshBadges();
      return;
    }
    this.engine.use(id);
    Sound.play('badge');
    this.tweens.add({ targets: card.box, scale: { from: 1.06, to: 1 }, duration: 260, ease: 'Back.easeOut' });
    const at = { x: COURT.x + HALF / 2, y: COURT.y + COURT.h / 2 };
    this.float(at, t(badge.name), badge.color, 30);
    for (const token of this.tokensOf('home')) token.hop(1.18, 160);
    this.refresh();
  }

  private huddlePoint(): Point {
    return { x: COURT.x + 70, y: COURT.y + COURT.h + 22 };
  }

  private async gather(): Promise<void> {
    const centre = this.huddlePoint();
    const tokens = this.tokensOf('home');
    await Promise.all(
      tokens.map((token, i) => {
        const angle = (i / tokens.length) * Math.PI * 2;
        return this.move(token, { x: centre.x + Math.cos(angle) * 44, y: centre.y + Math.sin(angle) * 26 }, 520);
      }),
    );
  }

  private async tacticalTimeout(): Promise<void> {
    this.timeoutQueued = false;
    if (!this.engine.use('tacticalTimeout')) {
      this.refresh();
      return;
    }
    this.refresh();
    void this.gather();
    Sound.play('whistleLong');
    await this.banner(t(BADGE_BY_ID.tacticalTimeout.name), t(STR.match.tacticalSub), COL.sky, 1500, 'whistle');
    await this.settle('home', 460);
    this.refresh();
  }

  /** Make the change of player that was called: the newcomer jogs on, the other goes to sit down. */
  private async substitution(): Promise<void> {
    const e = this.engine;
    const change = this.subQueued;
    this.subQueued = null;
    this.subPick = null;
    if (!change) return;
    const slot = e.substitute(change.out, change.in);
    const outRow = this.rowOf(change.out);
    const inRow = this.rowOf(change.in);
    if (slot < 0 || !outRow || !inRow) {
      this.refresh();
      return;
    }
    Sound.play('sub');

    // The two names trade places in the team list.
    [outRow.at, inRow.at] = [inRow.at, outRow.at];
    for (const row of [outRow, inRow]) this.tweens.add({ targets: row.box, y: ROW_Y[row.at], duration: 420, ease: 'Cubic.easeInOut' });
    this.refresh();

    const leaving = this.homeTokens.get(change.out)!;
    const entering = this.homeTokens.get(change.in)!;
    this.syncPositions();
    entering.setPosition(SUB_ZONE.x, SUB_ZONE.y).setAlpha(0).setVisible(true);
    this.tweens.add({ targets: entering, alpha: 1, duration: 200 });
    const walks = Promise.all([
      this.move(leaving, SUB_ZONE, 560).then(
        () =>
          new Promise<void>((resolve) => {
            this.tweens.add({ targets: leaving, alpha: 0, duration: 200, onComplete: () => (leaving.setVisible(false).setAlpha(1), resolve()) });
          }),
      ),
      this.wait(180).then(() => this.move(entering, standing('home', slot), 620)),
    ]);
    const names = { in: inRow.player.def.name, out: outRow.player.def.name };
    await Promise.all([walks, this.banner(t(STR.match.subBanner), t(STR.match.subLine, names), COL.sky, 900, 'swap')]);
    this.refresh();
  }

  private async crisis(): Promise<void> {
    const e = this.engine;
    const crisis = e.pendingCrisis;
    if (!crisis) return;
    const season = GameState.current;
    const found = pickScenario(SCENARIOS, { court: e.home, bench: e.bench }, crisis, season.seenScenarios);
    if (!found) {
      e.endCrisis();
      return;
    }
    this.timeoutQueued = false; // the huddle is happening anyway
    const { quick } = e.beginCrisis();
    GameState.markScenarioSeen(found.scenario.id);
    this.refresh();
    void this.gather();
    const why = quick ? STR.match.crisisQuick : STR.match.crisisWhy[crisis.why];
    Sound.play('whistleLong');
    await this.banner(t(quick ? STR.match.quickBanner : STR.match.crisisBanner), t(why), COL.red, 1500, 'whistle');
    if (!this.alive) return;

    await new Promise<void>((resolve) => {
      const data: TimeoutData = {
        engine: e,
        scenario: found.scenario,
        cast: found.cast,
        quick,
        opponent: this.opponent,
        onChoice: (choice) => this.choices.push({ style: choice.style, rating: choice.rating, scenarioId: found.scenario.id }),
        onDone: resolve,
      };
      this.scene.launch('Timeout', data);
      this.scene.pause();
    });
    e.endCrisis();
    this.refresh();
    await this.settle('home', 460);
  }

  private async finish(): Promise<void> {
    const e = this.engine;
    const won = e.winner === 'home';
    this.subPick = null;
    this.subQueued = null;
    this.refresh();
    Sound.music(null);
    Sound.play('whistleLong');
    Sound.play(won ? 'win' : 'lose', 0.5);
    for (const token of won ? this.tokensOf('home') : this.awayTokens) token.hop(1.35, 220);
    await this.banner(t(won ? STR.match.won : STR.match.lost), `${e.score.home} – ${e.score.away}`, won ? COL.mint : COL.coral, 1500);
    if (!this.alive) return;

    const outcome: MatchOutcome = {
      opponentId: this.opponent.id,
      home: e.score.home,
      away: e.score.away,
      won,
      players: [...e.home, ...e.bench].map((p) => ({
        id: p.def.id,
        morale: p.morale,
        stamina: p.stamina,
        played: e.played.has(p.def.id),
        started: e.starters.has(p.def.id),
      })),
      spirit: e.spirit - e.spiritLoan,
      choices: this.choices,
    };
    const before = Object.fromEntries(Object.entries(GameState.current.roster).map(([id, s]) => [id, { ...s }]));
    const report = GameState.recordMatch(outcome);
    const mvp = [...e.home, ...e.bench]
      .filter((p) => e.played.has(p.def.id))
      .sort((a, b) => b.stats.points - a.stats.points || a.stats.errors - b.stats.errors)[0];
    const data: PostMatchData = {
      outcome,
      report,
      opponentId: this.opponent.id,
      totals: { ...e.totals },
      bestRun: e.bestRun,
      tensionPeak: Math.round(e.tensionPeak),
      crises: e.crises,
      mvp: mvp.stats.points > 0 ? { id: mvp.def.id, ...mvp.stats } : null,
      before,
    };
    goTo(this, 'PostMatch', data);
  }
}
