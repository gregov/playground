import Phaser from 'phaser';
import { Sound } from '../audio/sound';
import { COL, H, W } from '../config';
import type { OpponentDef } from '../data/opponents';
import { HOME_TEAM, TRAITS } from '../data/players';
import { STYLES, type CastKey, type Choice, type Effects, type Line, type Rating, type Scenario, type StyleId } from '../data/scenarios';
import { STR } from '../data/strings';
import { t, type L } from '../i18n';
import type { Cast } from '../sim/casting';
import type { MatchEngine } from '../sim/MatchEngine';
import { TUNING } from '../sim/tuning';
import { chip, makeHit, paintPanel, panel, setupScene, txt } from '../ui/draw';
import { drawIcon, type IconName } from '../ui/icons';
import { Button, Meter, PlayerToken } from '../ui/widgets';

export interface TimeoutData {
  engine: MatchEngine;
  scenario: Scenario;
  cast: Cast;
  /** No timeout left: only the first exchange, at reduced effect. */
  quick: boolean;
  opponent: OpponentDef;
  onChoice: (choice: Choice) => void;
  onDone: () => void;
}

const STYLE_ICON: Record<StyleId, IconName> = { empathy: 'ear', assertive: 'target', debate: 'table' };
const RATING_COLOR: Record<Rating, number> = { great: COL.mint, ok: COL.amber, poor: COL.red };
const SPEAKER_COLOR: Record<CastKey, number> = { a: COL.gold, b: COL.sky };

/** Where the conversation is laid out. */
const STAGE = { x: 394, y: 118, w: 854, bottom: 696 };
const hex = (color: number): string => '#' + color.toString(16).padStart(6, '0');
const tensionColor = (v: number): number => (v >= TUNING.crisisTension ? COL.red : v >= 40 ? COL.amber : COL.mint);
const moraleColor = (v: number): number => (v >= 60 ? COL.mint : v >= 35 ? COL.amber : COL.red);

/**
 * The high-stakes timeout: a conversation laid over the paused match.
 * Each turn offers three things the coach could say, one per leadership style, and shows at once what it did.
 */
export class TimeoutScene extends Phaser.Scene {
  private d!: TimeoutData;
  private turn = 1;
  private turns = 1;
  private stage!: Phaser.GameObjects.Container;
  private stepLabel!: Phaser.GameObjects.Text;
  private castUi!: Record<CastKey, { token: PlayerToken; meter: Meter; value: Phaser.GameObjects.Text; x: number; y: number }>;
  private tension!: Meter;
  private tensionValue!: Phaser.GameObjects.Text;
  private spirit!: Meter;
  private spiritValue!: Phaser.GameObjects.Text;
  private onKey?: (event: KeyboardEvent) => void;
  private keyActions: Record<string, () => void> = {};

  constructor() {
    super('Timeout');
  }

  create(data: TimeoutData): void {
    setupScene(this, false);
    this.d = data;
    this.turn = 1;
    this.turns = 1;
    if (!data.quick) {
      for (let options = data.scenario.choices[0]?.next; options?.length; options = options[0].next) this.turns += 1;
    }
    this.keyActions = {};
    Sound.music('timeout');

    const shade = this.add.rectangle(W / 2, H / 2, W + 80, H + 80, COL.bgDeep, 0.94).setInteractive();
    shade.setAlpha(0);
    this.tweens.add({ targets: shade, alpha: 1, duration: 260 });

    this.header();
    this.huddle();
    panel(this, STAGE.x - 16, 104, STAGE.w + 32, 604, { fill: COL.panel, radius: 22, stroke: COL.panelLine, strokeWidth: 1.5 });
    this.stage = this.add.container(0, 0);
    this.ask(data.scenario.intro, data.scenario.choices);

    this.onKey = (event: KeyboardEvent) => {
      const action = this.keyActions[event.key];
      if (action) action();
    };
    this.input.keyboard?.on('keydown', this.onKey);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      if (this.onKey) this.input.keyboard?.off('keydown', this.onKey);
    });
  }

  private say(text: L): string {
    return t(text, { a: this.d.cast.a.def.name, b: this.d.cast.b.def.name });
  }

  // ───────────────────────────────────────────────────────────── the frame around the conversation

  private header(): void {
    const { engine, opponent, quick, scenario } = this.d;
    const g = this.add.graphics();
    g.fillStyle(COL.red, 0.2);
    g.fillCircle(62, 56, 30);
    g.lineStyle(2.5, COL.red, 1);
    g.strokeCircle(62, 56, 30);
    drawIcon(g, 'whistle', 62, 56, 32, COL.red);
    txt(this, 106, 26, t(quick ? STR.timeout.quickHeader : STR.timeout.header).toUpperCase(), { size: 13, weight: '800', color: COL.red, spacing: 3.5 });
    txt(this, 104, 44, t(scenario.title), { size: 32, weight: '800' });
    txt(this, 1248, 30, `${HOME_TEAM.short}  ${engine.score.home} – ${engine.score.away}  ${opponent.short}`, { size: 18, weight: '800', ox: 1 });
    this.stepLabel = txt(this, 1248, 60, '', { size: 13, weight: '700', color: COL.inkSoft, ox: 1 });
  }

  private huddle(): void {
    const { engine, cast, quick } = this.d;
    const x = 32;
    const w = 330;
    panel(this, x, 104, w, 604, { fill: COL.panel, radius: 22, stroke: COL.panelLine, strokeWidth: 1.5 });
    txt(this, x + 22, 122, t(STR.timeout.inHuddle).toUpperCase(), { size: 12, weight: '800', color: COL.gold, spacing: 3 });

    this.castUi = {} as TimeoutScene['castUi'];
    (['a', 'b'] as const).forEach((key, i) => {
      const player = cast[key];
      const y = 164 + i * 132;
      const benched = engine.bench.includes(player);
      const token = new PlayerToken(this, x + 54, y + 34, {
        radius: 28,
        color: COL.home,
        trim: COL.homeTrim,
        number: player.def.number,
        vitals: true,
        captain: player.def.captain,
      });
      token.setVitals(player.stamina, player.morale);
      txt(this, x + 104, y, player.def.name, { size: 22, weight: '800', color: SPEAKER_COLOR[key] });
      const trait = chip(this, x + 104, y + 30, t(TRAITS[player.def.trait].name), { color: TRAITS[player.def.trait].color, size: 12 });
      if (benched) chip(this, x + 104 + trait.width + 6, y + 30, t(STR.match.bench), { color: COL.inkDim, size: 12 });
      const icon = this.add.graphics();
      drawIcon(icon, 'heart', x + 111, y + 72, 13, COL.coral);
      txt(this, x + 124, y + 72, t(STR.common.morale), { size: 12, weight: '700', color: COL.inkSoft, oy: 0.5 });
      const value = txt(this, x + w - 22, y + 72, String(Math.round(player.morale)), { size: 14, weight: '800', ox: 1, oy: 0.5 });
      const meter = new Meter(this, x + 104, y + 84, { w: w - 126, h: 9, value: player.morale, color: moraleColor(player.morale) });
      this.castUi[key] = { token, meter, value, x: x + 54, y: y + 34 };
    });

    const rule = this.add.graphics();
    rule.lineStyle(1.5, COL.panelLine, 1);
    rule.lineBetween(x + 22, 432, x + w - 22, 432);

    const icons = this.add.graphics();
    drawIcon(icons, 'bolt', x + 32, 462, 18, COL.amber);
    drawIcon(icons, 'rings', x + 32, 524, 20, COL.sky);
    txt(this, x + 50, 462, t(STR.common.tension).toUpperCase(), { size: 12, weight: '800', color: COL.inkSoft, spacing: 2.5, oy: 0.5 });
    this.tensionValue = txt(this, x + w - 22, 462, '', { size: 17, weight: '800', ox: 1, oy: 0.5 });
    this.tension = new Meter(this, x + 22, 478, { w: w - 44, h: 12, color: COL.mint, value: engine.tension, mark: TUNING.crisisTension });
    txt(this, x + 50, 524, t(STR.common.spirit).toUpperCase(), { size: 12, weight: '800', color: COL.inkSoft, spacing: 2.5, oy: 0.5 });
    this.spiritValue = txt(this, x + w - 22, 524, '', { size: 17, weight: '800', color: COL.sky, ox: 1, oy: 0.5 });
    this.spirit = new Meter(this, x + 22, 540, { w: w - 44, h: 10, color: COL.sky, value: engine.spirit });

    const note = quick ? STR.timeout.quickNote : STR.timeout.note;
    txt(this, x + 22, 578, t(note, { n: engine.timeouts }), { size: 13, weight: '500', color: quick ? COL.amber : COL.inkSoft, wrap: w - 44, lineGap: 3 });
    this.syncMeters(false);
  }

  private syncMeters(animate = true): void {
    const { engine, cast } = this.d;
    this.tension.set(engine.tension, tensionColor(engine.tension), animate);
    this.tensionValue.setText(String(Math.round(engine.tension))).setColor(hex(tensionColor(engine.tension)));
    this.spirit.set(engine.spirit, undefined, animate);
    this.spiritValue.setText(String(Math.round(engine.spirit)));
    for (const key of ['a', 'b'] as const) {
      const ui = this.castUi[key];
      const player = cast[key];
      ui.meter.set(player.morale, moraleColor(player.morale), animate);
      ui.value.setText(String(Math.round(player.morale)));
      ui.token.setVitals(player.stamina, player.morale);
    }
  }

  // ───────────────────────────────────────────────────────────── a turn: the scene, then three things to say

  /** Lay the stage out with the biggest type that fits, so long scenes and long translations never overflow. */
  private fit(build: (size: number) => number): void {
    for (const size of [19, 18, 17, 16, 15, 14, 13]) {
      this.tweens.killTweensOf(this.stage.list);
      this.stage.removeAll(true);
      if (build(size) <= STAGE.bottom || size === 13) return;
    }
  }

  private lines(lines: Line[], y: number, size: number, reveal: boolean): number {
    lines.forEach((line, i) => {
      const made: Phaser.GameObjects.GameObject[] = [];
      if (line.who === 'narrator') {
        const body = txt(this, STAGE.x, y, this.say(line.text), { size, weight: '500', italic: true, color: COL.inkSoft, wrap: STAGE.w, lineGap: 4 });
        made.push(body);
        y += body.height + 12;
      } else {
        const color = SPEAKER_COLOR[line.who];
        const name = txt(this, STAGE.x, y, this.d.cast[line.who].def.name.toUpperCase(), { size: size - 5, weight: '800', color, spacing: 2 });
        const bar = this.add.graphics();
        const body = txt(this, STAGE.x + 16, y + size + 1, this.say(line.text), { size, weight: '600', wrap: STAGE.w - 16, lineGap: 4 });
        bar.fillStyle(color, 1);
        bar.fillRoundedRect(STAGE.x, y + size + 3, 4, body.height - 4, 2);
        made.push(name, bar, body);
        y += size + 1 + body.height + 12;
      }
      this.stage.add(made);
      if (reveal) {
        for (const object of made as unknown as Phaser.GameObjects.Components.Alpha[]) object.setAlpha(0);
        this.tweens.add({ targets: made, alpha: 1, duration: 260, delay: 120 + i * 260 });
      }
    });
    return y;
  }

  private ask(lines: Line[], choices: Choice[]): void {
    // The data lists each scene's options in the author's order; on screen the order is drawn at random,
    // so the position of an option says nothing about how good it is.
    const options = Phaser.Utils.Array.Shuffle([...choices]);
    this.stepLabel.setText(this.turns > 1 ? t(STR.timeout.turn, { n: this.turn, total: this.turns }) : '');
    this.keyActions = {};
    const revealAt = 120 + lines.length * 260;

    this.fit((size) => {
      let y = this.lines(lines, STAGE.y, size, true);
      const prompt = txt(this, STAGE.x, y + 2, t(this.turn > 1 ? STR.timeout.promptNext : STR.timeout.prompt).toUpperCase(), {
        size: 12,
        weight: '800',
        color: COL.gold,
        spacing: 3,
      });
      this.stage.add(prompt);
      y += 26;

      const cards: (Phaser.GameObjects.Text | Phaser.GameObjects.Container)[] = [prompt];
      options.forEach((option, i) => {
        const style = STYLES[option.style];
        const card = this.add.container(STAGE.x, y);
        const bg = this.add.graphics();
        const label = txt(this, 22, 30, this.say(option.label), { size, weight: '600', wrap: STAGE.w - 44, lineGap: 3 });
        const h = 30 + label.height + 13;
        const paint = (hover: boolean): void => {
          bg.clear();
          paintPanel(bg, 0, 0, STAGE.w, h, { fill: hover ? COL.panelLine : COL.panelHi, radius: 14, stroke: style.color, strokeAlpha: hover ? 1 : 0.55, strokeWidth: hover ? 2.5 : 1.5 });
          bg.fillStyle(style.color, 1);
          bg.fillRoundedRect(0, 0, 7, h, { tl: 14, bl: 14, tr: 0, br: 0 });
          drawIcon(bg, STYLE_ICON[option.style], 31, 17, 16, style.color);
        };
        paint(false);
        const name = txt(this, 46, 17, t(style.name).toUpperCase(), { size: 11.5, weight: '800', color: style.color, spacing: 2.5, oy: 0.5 });
        const key = txt(this, STAGE.w - 16, 17, String(i + 1), { size: 12, weight: '800', color: COL.inkDim, ox: 1, oy: 0.5 });
        card.add([bg, name, key, label]);
        makeHit(card, 0, 0, STAGE.w, h);
        card.on(Phaser.Input.Events.GAMEOBJECT_POINTER_OVER, () => paint(true));
        card.on(Phaser.Input.Events.GAMEOBJECT_POINTER_OUT, () => paint(false));
        card.on(Phaser.Input.Events.GAMEOBJECT_POINTER_UP, () => this.choose(option));
        this.keyActions[String(i + 1)] = () => this.choose(option);
        this.stage.add(card);
        cards.push(card);
        y += h + 10;
      });
      cards.forEach((card, i) => {
        card.setAlpha(0);
        this.tweens.add({ targets: card, alpha: 1, duration: 240, delay: revealAt + i * 90 });
      });
      return y;
    });
  }

  // ───────────────────────────────────────────────────────────── what the choice did

  private choose(choice: Choice): void {
    const { engine, cast, quick } = this.d;
    this.keyActions = {};
    this.tweens.killTweensOf(this.stage.list);
    const landed = engine.applyEffects(choice.effects, cast, quick ? TUNING.quickHuddle : 1);
    this.d.onChoice(choice);
    Sound.play('click');
    Sound.play(choice.rating, 0.2 + choice.reply.length * 0.26);
    this.syncMeters();
    this.reactions(landed);

    const style = STYLES[choice.style];
    const last = quick || !choice.next?.length;
    const color = RATING_COLOR[choice.rating];

    this.fit((size) => {
      let y = STAGE.y;
      // what the coach said
      const said = txt(this, STAGE.x + 16, y + size, this.say(choice.label), { size, weight: '600', color: COL.inkSoft, wrap: STAGE.w - 16, lineGap: 4 });
      const who = txt(this, STAGE.x, y, `${t(STR.timeout.you)}  ·  ${t(style.name)}`.toUpperCase(), { size: size - 5, weight: '800', color: style.color, spacing: 2 });
      const bar = this.add.graphics();
      bar.fillStyle(style.color, 1);
      bar.fillRoundedRect(STAGE.x, y + size + 2, 4, said.height - 4, 2);
      this.stage.add([who, bar, said]);
      y += size + said.height + 16;

      y = this.lines(choice.reply, y, size, true);

      // the verdict and its effects
      const boxY = y + 6;
      const box = this.add.graphics();
      const verdict = txt(this, STAGE.x + 54, boxY + 14, t(STR.timeout.rating[choice.rating]), { size: 21, weight: '800', color });
      const lesson = txt(this, STAGE.x + 54, boxY + 42, t(style.blurb), { size: 13, weight: '500', color: COL.inkSoft, wrap: STAGE.w - 76 });
      let chipY = boxY + 42 + lesson.height + 12;
      let chipX = STAGE.x + 20;
      const chips: Phaser.GameObjects.Container[] = [];
      for (const effect of this.effectChips(landed)) {
        const made = chip(this, 0, 0, effect.text, { color: effect.good ? COL.mint : COL.red, size: 14, h: 28, padX: 12 });
        if (chipX + made.width > STAGE.x + STAGE.w - 20) {
          chipX = STAGE.x + 20;
          chipY += 36;
        }
        made.box.setPosition(chipX, chipY);
        chipX += made.width + 8;
        chips.push(made.box);
      }
      const boxH = chipY + 28 + 16 - boxY;
      paintPanel(box, STAGE.x, boxY, STAGE.w, boxH, { fill: color, alpha: 0.1, radius: 16, stroke: color, strokeWidth: 2 });
      drawIcon(box, choice.rating === 'great' ? 'star' : choice.rating === 'ok' ? 'check' : 'bolt', STAGE.x + 30, boxY + 27, 24, color);
      this.stage.add([box, verdict, lesson, ...chips]);
      const result = [box, verdict, lesson, ...chips];
      const delay = 200 + choice.reply.length * 260;
      result.forEach((object) => {
        object.setAlpha(0);
        this.tweens.add({ targets: object, alpha: 1, duration: 280, delay });
      });
      y = boxY + boxH + 14;

      const next = (): void => {
        if (last) this.leave();
        else {
          this.turn += 1;
          this.ask(choice.reply, choice.next ?? []);
        }
      };
      const button = new Button(this, STAGE.x + STAGE.w - 130, y + 27, {
        w: 260,
        h: 54,
        label: t(last ? STR.timeout.back : STR.timeout.next),
        fill: COL.coral,
        onClick: next,
      });
      button.setAlpha(0);
      this.tweens.add({ targets: button, alpha: 1, duration: 240, delay: delay + 200 });
      this.stage.add(button);
      this.keyActions['Enter'] = next;
      this.keyActions[' '] = next;
      return y + 58;
    });
  }

  private effectChips(landed: Effects): { text: string; good: boolean }[] {
    const { cast } = this.d;
    const out: { text: string; good: boolean }[] = [];
    const signed = (v: number): string => (v > 0 ? `+${v}` : `−${Math.abs(v)}`);
    if (landed.tension) out.push({ text: `${t(STR.common.tension)} ${signed(landed.tension)}`, good: landed.tension < 0 });
    for (const key of ['a', 'b'] as const) {
      const v = landed[key];
      if (v) out.push({ text: `${cast[key].def.name}: ${t(STR.common.morale).toLowerCase()} ${signed(v)}`, good: v > 0 });
    }
    if (landed.team) out.push({ text: `${t(STR.timeout.teamMorale)} ${signed(landed.team)}`, good: landed.team > 0 });
    if (landed.spirit) out.push({ text: `${t(STR.common.spirit)} ${signed(landed.spirit)}`, good: landed.spirit > 0 });
    if (landed.momentum) out.push({ text: `${t(STR.common.momentum)} ${signed(landed.momentum)}`, good: landed.momentum > 0 });
    if (out.length === 0) out.push({ text: t(STR.timeout.noChange), good: true });
    return out;
  }

  /** The players in the huddle react straight away: a number rises off anyone whose morale moved. */
  private reactions(landed: Effects): void {
    for (const key of ['a', 'b'] as const) {
      const delta = landed[key];
      if (!delta) continue;
      const ui = this.castUi[key];
      const up = delta > 0;
      const label = txt(this, ui.x, ui.y - 34, up ? `+${delta}` : `−${Math.abs(delta)}`, { size: 26, weight: '800', color: up ? COL.mint : COL.red, ox: 0.5, oy: 0.5 });
      label.setStroke('#0a0e27', 6);
      this.tweens.add({ targets: label, y: ui.y - 76, alpha: { from: 1, to: 0 }, duration: 1300, ease: 'Cubic.easeOut', onComplete: () => label.destroy() });
      if (up) ui.token.hop(1.2, 180);
      else ui.token.shake();
    }
  }

  private leave(): void {
    this.keyActions = {};
    Sound.music('match');
    const done = this.d.onDone;
    this.scene.resume('Match');
    this.scene.stop();
    done();
  }
}
