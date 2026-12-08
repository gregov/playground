import Phaser from 'phaser';
import { Sound } from '../audio/sound';
import { COL, H, W } from '../config';
import { OPPONENTS } from '../data/opponents';
import { STR } from '../data/strings';
import { getLang, t, type Lang } from '../i18n';
import { GameState } from '../state/GameState';
import { backdrop, goTo, panel, scrim, setupScene, txt } from '../ui/draw';
import { drawBall } from '../ui/icons';
import { soundToggles } from '../ui/soundToggles';
import { Button, Segmented } from '../ui/widgets';

/** Title screen: start or continue a season, read the rules, choose the language. */
export class MenuScene extends Phaser.Scene {
  private modal?: Phaser.GameObjects.Container;

  constructor() {
    super('Menu');
  }

  create(): void {
    setupScene(this);
    backdrop(this);
    this.modal = undefined;
    Sound.music('menu');
    this.courtArt();

    txt(this, 92, 112, t(STR.menu.kicker), { size: 15, weight: '700', color: COL.gold, spacing: 4 });
    txt(this, 88, 136, t(STR.title), { size: 74, weight: '800' });
    txt(this, 92, 232, t(STR.subtitle).toUpperCase(), { size: 25, weight: '700', color: COL.sky, spacing: 8 });
    txt(this, 92, 284, t(STR.menu.tagline), { size: 20, weight: '500', color: COL.inkSoft, wrap: 520, lineGap: 6 });

    const saved = GameState.hasSeason();
    const start = (): void => {
      GameState.newSeason();
      goTo(this, 'PreMatch');
    };
    let y = 428;
    if (saved) {
      const season = GameState.current;
      const next = OPPONENTS[season.matchIndex];
      new Button(this, 252, y, { w: 328, h: 64, label: t(STR.menu.continue), fill: COL.coral, size: 23, onClick: () => goTo(this, 'PreMatch') });
      txt(this, 436, y, t(STR.menu.continueHint, { n: season.matchIndex + 1, total: OPPONENTS.length, opp: next.city }), {
        size: 16,
        weight: '600',
        color: COL.inkSoft,
        oy: 0.5,
      });
      y += 78;
      new Button(this, 252, y, { w: 328, h: 56, label: t(STR.menu.newSeason), fill: COL.panelHi, onClick: () => this.confirmRestart(start) });
    } else {
      new Button(this, 252, y, { w: 328, h: 64, label: t(STR.menu.newSeason), fill: COL.coral, size: 23, onClick: start });
      y += 78;
      new Button(this, 252, y, { w: 328, h: 56, label: t(STR.menu.continue), fill: COL.panelHi, onClick: () => undefined }).setEnabled(false);
    }
    y += 70;
    new Button(this, 252, y, { w: 328, h: 56, label: t(STR.menu.howTo), quiet: true, stroke: COL.panelLine, onClick: () => this.howTo() });

    const footer = [t(STR.menu.footer)];
    if (GameState.profile.seasonsFinished > 0) footer.push(t(STR.menu.best, { n: GameState.profile.bestWins, total: OPPONENTS.length }));
    txt(this, 92, 668, footer.join('   ·   '), { size: 14, weight: '500', color: COL.inkDim });

    new Segmented<Lang>(this, 1128, 26, {
      w: 124,
      h: 40,
      options: [
        { value: 'en', label: 'EN' },
        { value: 'fr', label: 'FR' },
      ],
      value: getLang(),
      onChange: (lang) => {
        GameState.setLanguage(lang);
        this.scene.restart();
      },
    });
    let x = 1094;
    if (this.scale.fullscreen.available) {
      new Button(this, x, 46, { w: 40, h: 40, icon: 'expand', quiet: true, stroke: COL.panelLine, radius: 20, onClick: () => this.scale.toggleFullscreen() });
      x -= 50;
    }
    soundToggles(this, [x - 50, 46], [x, 46], { w: 40, h: 40 });

    // When the game lives among others, offer the way back to the list. The address comes from .env.production;
    // without it (the game hosted on its own, or the dev server) there is no button.
    const home: string | undefined = import.meta.env.VITE_HOME_URL;
    if (home) {
      new Button(this, 108, 46, {
        w: 168,
        h: 42,
        icon: 'back',
        label: t(STR.menu.allGames),
        size: 15,
        quiet: true,
        stroke: COL.panelLine,
        radius: 21,
        onClick: () => window.location.assign(home),
      });
    }
  }

  /** A small court with a rally going on, drawn in the game's own shapes. */
  private courtArt(): void {
    const art = this.add.container(960, 388).setRotation(-0.1);
    const g = this.add.graphics();
    const w = 500;
    const h = 250;
    g.fillStyle(COL.bgDeep, 0.35);
    g.fillRoundedRect(-w / 2 - 44, -h / 2 - 32, w + 88, h + 88, 28);
    g.fillStyle(COL.floor, 1);
    g.fillRoundedRect(-w / 2 - 44, -h / 2 - 44, w + 88, h + 88, 28);
    g.fillStyle(COL.court, 1);
    g.fillRect(-w / 2, -h / 2, w, h);
    g.fillStyle(COL.courtFront, 1);
    g.fillRect(-w / 6, -h / 2, w / 3, h);
    g.lineStyle(4, COL.line, 1);
    g.strokeRect(-w / 2, -h / 2, w, h);
    g.lineBetween(-w / 6, -h / 2, -w / 6, h / 2);
    g.lineBetween(w / 6, -h / 2, w / 6, h / 2);
    g.fillStyle(COL.bgDeep, 0.3);
    g.fillRect(-1, -h / 2 - 14, 10, h + 28);
    g.fillStyle(COL.ink, 1);
    g.fillRect(-4, -h / 2 - 14, 8, h + 28);
    art.add(g);

    const spots: [number, number][] = [
      [-0.11, -0.3],
      [-0.11, 0],
      [-0.11, 0.3],
      [-0.36, -0.3],
      [-0.4, 0],
      [-0.36, 0.3],
    ];
    const away = OPPONENTS[Math.min(GameState.season?.matchIndex ?? 0, OPPONENTS.length - 1)];
    for (const side of [-1, 1]) {
      spots.forEach(([fx, fy], i) => {
        const dot = this.add.graphics();
        const x = side * -fx * w;
        const y = fy * h;
        dot.fillStyle(0x000000, 0.25);
        dot.fillEllipse(x + 2, y + 9, 36, 22);
        dot.fillStyle(side < 0 ? COL.home : away.color, 1);
        dot.fillCircle(x, y, 16);
        dot.lineStyle(3, side < 0 ? COL.homeTrim : away.trim, 1);
        dot.strokeCircle(x, y, 16);
        art.add(dot);
        this.tweens.add({ targets: dot, y: { from: -2, to: 3 }, duration: 900 + i * 130, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      });
    }

    const shadow = this.add.graphics();
    shadow.fillStyle(0x000000, 0.25);
    shadow.fillEllipse(0, 0, 22, 12);
    const ball = this.add.graphics();
    drawBall(ball, 0, 0, 13);
    art.add([shadow, ball]);
    const flight = { p: 0 };
    this.tweens.add({
      targets: flight,
      p: 1,
      duration: 1500,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
      onUpdate: () => {
        const x = Phaser.Math.Linear(-w * 0.33, w * 0.33, flight.p);
        const y = Phaser.Math.Linear(h * 0.22, -h * 0.2, flight.p);
        const lift = Math.sin(flight.p * Math.PI);
        shadow.setPosition(x, y + 10).setAlpha(1 - lift * 0.5);
        ball.setPosition(x, y - lift * 70).setScale(1 + lift * 0.5);
        ball.setRotation(flight.p * 5);
      },
    });
  }

  private openModal(w: number, h: number): { layer: Phaser.GameObjects.Container; x: number; y: number } {
    this.modal?.destroy();
    const layer = this.add.container(0, 0).setDepth(100);
    const x = (W - w) / 2;
    const y = (H - h) / 2;
    layer.add(scrim(this));
    layer.add(panel(this, x, y, w, h, { fill: COL.panel, radius: 26, stroke: COL.panelLine }));
    this.modal = layer;
    return { layer, x, y };
  }

  private closeModal(): void {
    this.modal?.destroy();
    this.modal = undefined;
  }

  private howTo(): void {
    const w = 960;
    const h = 620;
    const { layer, x, y } = this.openModal(w, h);
    layer.add(txt(this, x + 48, y + 34, t(STR.how.title), { size: 34, weight: '800' }));
    let rowY = y + 100;
    STR.how.items.forEach((item, i) => {
      const bullet = this.add.graphics();
      bullet.fillStyle(COL.gold, 1);
      bullet.fillCircle(x + 66, rowY + 13, 15);
      const number = txt(this, x + 66, rowY + 13, String(i + 1), { size: 17, weight: '800', color: COL.bgDeep, ox: 0.5, oy: 0.5 });
      const text = txt(this, x + 100, rowY, t(item), { size: 18, weight: '500', color: COL.inkSoft, wrap: w - 160, lineGap: 5 });
      layer.add([bullet, number, text]);
      rowY += Math.max(34, text.height) + 16;
    });
    layer.add(new Button(this, x + w - 130, y + h - 52, { w: 180, h: 54, label: t(STR.how.close), fill: COL.coral, onClick: () => this.closeModal() }));
  }

  private confirmRestart(start: () => void): void {
    const w = 560;
    const h = 270;
    const { layer, x, y } = this.openModal(w, h);
    layer.add(txt(this, x + 40, y + 34, t(STR.menu.confirmTitle), { size: 28, weight: '800' }));
    layer.add(txt(this, x + 40, y + 84, t(STR.menu.confirmBody), { size: 18, weight: '500', color: COL.inkSoft, wrap: w - 80, lineGap: 5 }));
    layer.add(new Button(this, x + w / 2 - 125, y + h - 58, { w: 220, h: 54, label: t(STR.menu.confirmNo), fill: COL.panelHi, onClick: () => this.closeModal() }));
    layer.add(new Button(this, x + w / 2 + 125, y + h - 58, { w: 220, h: 54, label: t(STR.menu.confirmYes), fill: COL.coral, onClick: start }));
  }
}
