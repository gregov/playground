import Phaser from 'phaser';
import { Sound } from '../audio/sound';
import { COL, H, W } from '../config';
import { BADGES, BADGE_BY_ID } from '../data/badges';
import { OPPONENTS } from '../data/opponents';
import { HOME_TEAM, PLAYER_BY_ID } from '../data/players';
import { STYLES, type Rating, type StyleId } from '../data/scenarios';
import { STR } from '../data/strings';
import { t, type L } from '../i18n';
import type { PlayerStats } from '../sim/MatchEngine';
import { TUNING } from '../sim/tuning';
import { GameState, type MatchOutcome, type SeasonReport } from '../state/GameState';
import { backdrop, goTo, paintPanel, panel, scrim, setupScene, txt } from '../ui/draw';
import { drawIcon, type IconName } from '../ui/icons';
import { Button, Meter, PlayerToken } from '../ui/widgets';

export interface PostMatchData {
  outcome: MatchOutcome;
  report: SeasonReport;
  opponentId: string;
  totals: { kills: number; aces: number; blocks: number; digs: number; errors: number; gifts: number };
  bestRun: number;
  tensionPeak: number;
  crises: number;
  mvp: ({ id: string } & PlayerStats) | null;
  /** Roster condition before the match, to show what it cost. */
  before: Record<string, { morale: number; stamina: number }>;
}

const STYLE_ICON: Record<StyleId, IconName> = { empathy: 'ear', assertive: 'target', debate: 'table' };
const RATING_COLOR: Record<Rating, number> = { great: COL.mint, ok: COL.amber, poor: COL.red };
const STYLE_IDS: StyleId[] = ['empathy', 'assertive', 'debate'];

/** After the match: the score sheet, feedback on the leadership styles used, and any badge earned. */
export class PostMatchScene extends Phaser.Scene {
  private d!: PostMatchData;

  constructor() {
    super('PostMatch');
  }

  create(data: PostMatchData): void {
    setupScene(this);
    backdrop(this);
    this.d = data;
    Sound.music('menu');
    if (data.report.newBadges.length > 0) Sound.play('unlock', 0.9);
    this.header();
    this.sheet();
    this.leadership();
    this.rewards();

    const { report } = data;
    const next = OPPONENTS[GameState.current.matchIndex];
    new Button(this, W - 180, 664, {
      w: 312,
      h: 60,
      size: 21,
      label: report.seasonOver || !next ? t(STR.post.toSummary) : t(STR.post.next, { opp: next.city }),
      fill: COL.coral,
      onClick: () => (report.seasonOver || !next ? this.seasonSummary() : goTo(this, 'PreMatch')),
    });
    if (!report.seasonOver) {
      new Button(this, W - 470, 664, { w: 220, h: 60, label: t(STR.post.toMenu), quiet: true, stroke: COL.panelLine, onClick: () => goTo(this, 'Menu') });
    }
  }

  private header(): void {
    const { outcome, report } = this.d;
    const opponent = OPPONENTS.find((o) => o.id === this.d.opponentId) ?? OPPONENTS[0];
    const color = outcome.won ? COL.mint : COL.coral;
    txt(this, 36, 16, t(outcome.won ? STR.post.victory : STR.post.defeat).toUpperCase(), { size: 56, weight: '800', color, spacing: 2 });
    txt(this, 40, 86, `${t(HOME_TEAM.name)}  ${outcome.home} – ${outcome.away}  ${t(opponent.name)} (${opponent.city})`, { size: 19, weight: '700', color: COL.inkSoft });

    // the season so far: one dot per match
    const dots = this.add.graphics();
    const results = GameState.current.results;
    OPPONENTS.forEach((o, i) => {
      const x = W - 44 - (OPPONENTS.length - 1 - i) * 62;
      const result = results[i];
      if (result) {
        dots.fillStyle(result.won ? COL.mint : COL.coral, 1);
        dots.fillCircle(x, 46, 15);
        drawIcon(dots, result.won ? 'check' : 'bolt', x, 46, 16, COL.bgDeep);
      } else {
        dots.lineStyle(2, COL.panelLine, 1);
        dots.strokeCircle(x, 46, 15);
      }
      txt(this, x, 68, o.short, { size: 9.5, weight: '700', color: result ? COL.inkSoft : COL.inkDim, ox: 0.5, spacing: 0.5 });
    });
    txt(this, W - 30, 90, t(STR.prep.record, { w: report.wins, l: report.losses }), { size: 14, weight: '700', color: COL.inkSoft, ox: 1 });
  }

  // ───────────────────────────────────────────────────────────── column 1: the match sheet

  private sheet(): void {
    const { totals, mvp, report, bestRun, tensionPeak } = this.d;
    const x = 24;
    const w = 372;
    panel(this, x, 124, w, 496, { fill: COL.panel, radius: 20, stroke: COL.panelLine, strokeWidth: 1.5 });
    txt(this, x + 22, 140, t(STR.post.sheet).toUpperCase(), { size: 12, weight: '800', color: COL.gold, spacing: 3 });

    let y = 172;
    if (mvp) {
      const def = PLAYER_BY_ID[mvp.id];
      const state = GameState.current.roster[mvp.id];
      const token = new PlayerToken(this, x + 50, y + 30, { radius: 24, color: COL.home, trim: COL.homeTrim, number: def.number, vitals: true, captain: def.captain });
      token.setVitals(state.stamina, state.morale);
      txt(this, x + 92, y + 2, t(STR.post.mvp).toUpperCase(), { size: 11, weight: '800', color: COL.inkDim, spacing: 2.5 });
      txt(this, x + 92, y + 18, def.name, { size: 22, weight: '800' });
      const parts = [
        mvp.kills ? `${t(STR.post.mvpKills)} ${mvp.kills}` : '',
        mvp.aces ? `${t(STR.post.mvpAces)} ${mvp.aces}` : '',
        mvp.blocks ? `${t(STR.post.mvpBlocks)} ${mvp.blocks}` : '',
      ].filter(Boolean);
      txt(this, x + 92, y + 46, parts.join('  ·  '), { size: 13.5, weight: '600', color: COL.inkSoft });
      y += 82;
    }

    const rows: [L, number, number][] = [
      [STR.post.kills, totals.kills, COL.ink],
      [STR.post.aces, totals.aces, COL.ink],
      [STR.post.blocks, totals.blocks, COL.ink],
      [STR.post.digs, totals.digs, COL.ink],
      [STR.post.gifts, totals.gifts, COL.mint],
      [STR.post.errors, totals.errors, COL.coral],
      [STR.post.bestRun, bestRun, COL.ink],
      [STR.post.tensionPeak, tensionPeak, tensionPeak >= TUNING.crisisTension ? COL.coral : COL.ink],
    ];
    const rule = this.add.graphics();
    rule.lineStyle(1, COL.panelLine, 0.7);
    for (const [label, value, color] of rows) {
      txt(this, x + 22, y, t(label), { size: 15, weight: '600', color: COL.inkSoft });
      txt(this, x + w - 22, y, String(value), { size: 16, weight: '800', color, ox: 1 });
      rule.lineBetween(x + 22, y + 25, x + w - 22, y + 25);
      y += 32;
    }

    y += 8;
    const delta = report.spiritAfter - report.spiritBefore;
    const icon = this.add.graphics();
    drawIcon(icon, 'rings', x + 32, y + 9, 20, COL.sky);
    txt(this, x + 50, y, t(STR.common.spirit), { size: 15, weight: '700' });
    txt(this, x + w - 22, y, `${report.spiritBefore} → ${report.spiritAfter}`, { size: 16, weight: '800', color: delta >= 0 ? COL.sky : COL.coral, ox: 1 });
    const meter = new Meter(this, x + 22, y + 28, { w: w - 44, h: 10, color: COL.sky, value: report.spiritBefore });
    this.time.delayedCall(600, () => meter.set(report.spiritAfter));
  }

  // ───────────────────────────────────────────────────────────── column 2: leadership feedback

  private leadership(): void {
    const { outcome } = this.d;
    const x = 412;
    const w = 468;
    panel(this, x, 124, w, 496, { fill: COL.panel, radius: 20, stroke: COL.panelLine, strokeWidth: 1.5 });
    txt(this, x + 22, 140, t(STR.post.leadership).toUpperCase(), { size: 12, weight: '800', color: COL.gold, spacing: 3 });

    let y = 170;
    const effective: StyleId[] = [];
    for (const id of STYLE_IDS) {
      const style = STYLES[id];
      const used = outcome.choices.filter((c) => c.style === id);
      const great = used.filter((c) => c.rating === 'great').length;
      const poor = used.filter((c) => c.rating === 'poor').length;
      if (great > 0) effective.push(id);

      const g = this.add.graphics();
      g.fillStyle(style.color, used.length ? 0.18 : 0.07);
      g.fillCircle(x + 42, y + 22, 21);
      g.lineStyle(2, style.color, used.length ? 1 : 0.35);
      g.strokeCircle(x + 42, y + 22, 21);
      drawIcon(g, STYLE_ICON[id], x + 42, y + 22, 24, style.color, used.length ? 1 : 0.4);
      txt(this, x + 76, y, t(style.name), { size: 17, weight: '800', color: used.length ? COL.ink : COL.inkDim });
      // one pip per time the style was used, coloured by how it went
      used.forEach((choice, i) => {
        g.fillStyle(RATING_COLOR[choice.rating], 1);
        g.fillCircle(x + w - 30 - i * 20, y + 11, 7);
      });

      const verdict: L = used.length === 0 ? STR.post.unused : poor > great ? STR.post.feedback[id].poor : great * 2 >= used.length ? STR.post.feedback[id].good : STR.post.feedback[id].mixed;
      const body = txt(this, x + 76, y + 25, t(verdict), { size: 13.5, weight: '500', color: used.length ? COL.inkSoft : COL.inkDim, wrap: w - 100, lineGap: 3 });
      y += Math.max(64, 25 + body.height + 20);
    }

    const overall: L =
      outcome.choices.length === 0
        ? STR.post.noTalk
        : effective.length >= 2
          ? STR.post.balanced
          : new Set(outcome.choices.map((c) => c.style)).size === 1 && outcome.choices.length >= 2
            ? STR.post.oneNote
            : effective.length === 1
              ? STR.post.oneGood
              : STR.post.keepTrying;
    const boxY = Math.max(y + 4, 484);
    const box = this.add.graphics();
    const note = txt(this, x + 62, boxY + 14, t(overall), { size: 14, weight: '600', wrap: w - 100, lineGap: 3 });
    paintPanel(box, x + 18, boxY, w - 36, Math.max(60, note.height + 28), { fill: COL.gold, alpha: 0.1, radius: 14, stroke: COL.gold, strokeAlpha: 0.6, strokeWidth: 1.5 });
    drawIcon(box, 'whistle', x + 40, boxY + 30, 22, COL.gold);
  }

  // ───────────────────────────────────────────────────────────── column 3: badges and the squad

  private rewards(): void {
    const { report } = this.d;
    const x = 896;
    const w = 360;
    panel(this, x, 124, w, 496, { fill: COL.panel, radius: 20, stroke: COL.panelLine, strokeWidth: 1.5 });
    txt(this, x + 22, 140, t(STR.post.badges).toUpperCase(), { size: 12, weight: '800', color: COL.gold, spacing: 3 });

    let y = 168;
    // with three badges at once there is only room for their names
    const compact = report.newBadges.length > 2;
    report.newBadges.slice(0, 3).forEach((id, i) => {
      const badge = BADGE_BY_ID[id];
      const card = this.add.container(x + 16, y);
      const g = this.add.graphics();
      const effect = txt(this, 66, 44, compact ? '' : t(badge.effect), { size: 12.5, weight: '500', color: COL.inkSoft, wrap: w - 110, lineGap: 2 });
      const h = compact ? 80 : Math.max(84, effect.height + 58);
      paintPanel(g, 0, 0, w - 32, h, { fill: badge.color, alpha: 0.14, radius: 16, stroke: badge.color, strokeWidth: 2.5 });
      g.fillStyle(badge.color, 0.25);
      g.fillCircle(34, 40, 22);
      drawIcon(g, badge.icon, 34, 40, 26, badge.color);
      card.add([g, txt(this, 66, 8, t(STR.post.newBadge).toUpperCase(), { size: 10.5, weight: '800', color: badge.color, spacing: 2.5 }), txt(this, 66, 21, t(badge.name), { size: 17, weight: '800' }), effect]);
      card.setScale(0.6).setAlpha(0);
      this.tweens.add({ targets: card, scale: 1, alpha: 1, duration: 420, delay: 500 + i * 300, ease: 'Back.easeOut' });
      y += h + 10;
    });

    // what is still to earn, closest first
    const locked = BADGES.filter((b) => !GameState.isUnlocked(b.id))
      .map((badge) => ({ badge, progress: GameState.badgeProgress(badge.id) ?? [0, 1] }))
      .sort((p, q) => q.progress[0] / q.progress[1] - p.progress[0] / p.progress[1]);
    const room = Math.max(0, Math.floor(((report.seasonOver ? 600 : 456) - y) / 54));
    if (report.newBadges.length === 0 && locked.length === 0) {
      txt(this, x + 22, y, t(STR.post.allBadges), { size: 14, weight: '600', color: COL.inkSoft, wrap: w - 44 });
    }
    for (const { badge, progress } of locked.slice(0, room)) {
      const g = this.add.graphics();
      drawIcon(g, 'lock', x + 34, y + 20, 22, COL.inkDim);
      txt(this, x + 58, y, t(badge.name), { size: 14.5, weight: '800', color: COL.inkSoft });
      txt(this, x + w - 22, y + 1, `${progress[0]} / ${progress[1]}`, { size: 13, weight: '800', color: COL.inkDim, ox: 1 });
      const hint = txt(this, x + 58, y + 20, badge.unlock ? t(badge.unlock) : '', { size: 11.5, weight: '500', color: COL.inkDim, wrap: w - 84 });
      new Meter(this, x + 58, y + 24 + hint.height, { w: w - 82, h: 5, max: progress[1], value: progress[0], color: badge.color });
      y += Math.max(54, hint.height + 40);
    }

    if (report.seasonOver) return;

    // who needs attention before the next match
    const roster = GameState.current.roster;
    const ids = Object.keys(roster);
    // tired means short of her own best, not short of someone else's
    const freshness = (id: string): number => roster[id].stamina / PLAYER_BY_ID[id].stamina;
    const tired = [...ids]
      .filter((id) => freshness(id) < 0.9)
      .sort((p, q) => freshness(p) - freshness(q))
      .slice(0, 2);
    const low = [...ids].sort((p, q) => roster[p].morale - roster[q].morale)[0];
    const rule = this.add.graphics();
    rule.lineStyle(1.5, COL.panelLine, 1);
    rule.lineBetween(x + 22, 466, x + w - 22, 466);
    txt(this, x + 22, 478, t(STR.post.squad).toUpperCase(), { size: 12, weight: '800', color: COL.gold, spacing: 3 });
    const icons = this.add.graphics();
    drawIcon(icons, 'bolt', x + 30, 512, 16, COL.gold);
    drawIcon(icons, 'heart', x + 30, 542, 15, COL.coral);
    const tiredLine = tired.length
      ? t(STR.post.tired, { names: tired.map((id) => `${PLAYER_BY_ID[id].name} (${roster[id].stamina})`).join(', ') })
      : t(STR.post.fresh);
    txt(this, x + 46, 512, tiredLine, {
      size: 13.5,
      weight: '600',
      color: COL.inkSoft,
      oy: 0.5,
      wrap: w - 66,
    });
    txt(this, x + 46, 542, t(STR.post.low, { name: PLAYER_BY_ID[low].name, n: roster[low].morale }), { size: 13.5, weight: '600', color: COL.inkSoft, oy: 0.5, wrap: w - 66 });
    txt(this, x + 22, 566, t(STR.post.rest), { size: 12, weight: '500', color: COL.inkDim, wrap: w - 44 });
  }

  // ───────────────────────────────────────────────────────────── the end of the season

  private seasonSummary(): void {
    const { report } = this.d;
    const season = GameState.current;
    const w = 760;
    const h = 520;
    const x = (W - w) / 2;
    const y = (H - h) / 2;
    const layer = this.add.container(0, 0).setDepth(100);
    layer.add(scrim(this, 0.8));
    layer.add(panel(this, x, y, w, h, { fill: COL.panel, radius: 28, stroke: COL.gold, strokeWidth: 2.5 }));

    const title = report.wins >= 4 ? STR.post.season.champions : report.wins === 3 ? STR.post.season.podium : report.wins === 2 ? STR.post.season.midTable : STR.post.season.building;
    layer.add(txt(this, W / 2, y + 36, t(STR.post.season.over).toUpperCase(), { size: 14, weight: '800', color: COL.gold, spacing: 5, ox: 0.5 }));
    layer.add(txt(this, W / 2, y + 62, t(title.name), { size: 40, weight: '800', ox: 0.5 }));
    layer.add(txt(this, W / 2, y + 116, t(title.line), { size: 17, weight: '500', color: COL.inkSoft, ox: 0.5, wrap: w - 120, align: 'center' }));

    // three numbers
    const cells: [string, string, number][] = [
      [t(STR.post.season.record), `${report.wins} – ${report.losses}`, COL.mint],
      [t(STR.common.spirit), String(season.spirit), COL.sky],
      [t(STR.post.season.badges), `${GameState.profile.badges.length} / ${BADGES.length}`, COL.gold],
    ];
    cells.forEach(([label, value, color], i) => {
      const cx = x + 130 + i * 250;
      layer.add(txt(this, cx, y + 190, value, { size: 44, weight: '800', color, ox: 0.5 }));
      layer.add(txt(this, cx, y + 244, label.toUpperCase(), { size: 12, weight: '800', color: COL.inkDim, spacing: 2.5, ox: 0.5 }));
    });

    // the leader you were
    const tally = season.styles;
    const best = [...STYLE_IDS].sort((p, q) => tally[q].great - tally[p].great)[0];
    const total = STYLE_IDS.reduce((sum, id) => sum + tally[id].great, 0);
    const profile = total === 0 ? STR.post.profile.searching : STYLE_IDS.every((id) => tally[id].great >= 2) ? STR.post.profile.balanced : STR.post.profile[best];
    const box = this.add.graphics();
    paintPanel(box, x + 40, y + 284, w - 80, 132, { fill: COL.bgDeep, alpha: 0.5, radius: 18, stroke: COL.panelLine, strokeWidth: 1.5 });
    layer.add(box);
    layer.add(txt(this, x + 64, y + 300, t(STR.post.season.style).toUpperCase(), { size: 11.5, weight: '800', color: COL.inkDim, spacing: 2.5 }));
    layer.add(txt(this, x + 64, y + 318, t(profile.name), { size: 24, weight: '800', color: COL.gold }));
    layer.add(txt(this, x + 64, y + 352, t(profile.line), { size: 14.5, weight: '500', color: COL.inkSoft, wrap: w - 128, lineGap: 3 }));

    layer.add(
      new Button(this, W / 2, y + h - 52, {
        w: 300,
        h: 58,
        label: t(STR.post.toMenu),
        fill: COL.coral,
        onClick: () => {
          GameState.season = null;
          goTo(this, 'Menu');
        },
      }),
    );
    layer.setAlpha(0);
    this.tweens.add({ targets: layer, alpha: 1, duration: 260 });
  }
}
