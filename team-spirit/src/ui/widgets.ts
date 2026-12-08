import Phaser from 'phaser';
import { Sound } from '../audio/sound';
import { COL } from '../config';
import { paintPanel, txt } from './draw';
import { drawFace, drawIcon, moodOf, type IconName } from './icons';

// ───────────────────────────────────────────────────────────── Button

export interface ButtonOpts {
  w: number;
  h: number;
  label?: string;
  icon?: IconName;
  fill?: number;
  ink?: number;
  size?: number;
  radius?: number;
  /** Outline colour; with `quiet`, the button is only an outline until hovered. */
  stroke?: number;
  quiet?: boolean;
  onClick: () => void;
}

/**
 * A rounded button that works the same for mouse and touch.
 *
 * The container itself takes the clicks. (Phaser decides which of two overlapping objects gets a click by
 * their order in the render list, and an invisible Zone is never in it, so a Zone loses to anything drawn under it.)
 */
export class Button extends Phaser.GameObjects.Container {
  readonly label: Phaser.GameObjects.Text;
  enabled = true;
  private readonly bg: Phaser.GameObjects.Graphics;
  private o: ButtonOpts;
  private over = false;
  private pressed = false;

  constructor(scene: Phaser.Scene, x: number, y: number, o: ButtonOpts) {
    super(scene, x, y);
    this.o = o;
    this.bg = scene.add.graphics();
    const ink = o.ink ?? COL.ink;
    const iconSpace = o.icon && o.label ? o.h * 0.5 : 0;
    this.label = txt(scene, iconSpace / 2, 0, o.label ?? '', { size: o.size ?? 20, weight: '700', color: ink, ox: 0.5, oy: 0.5 });
    this.add([this.bg, this.label]);
    this.setInteractive({
      hitArea: new Phaser.Geom.Rectangle(-o.w / 2, -o.h / 2, o.w, o.h),
      hitAreaCallback: Phaser.Geom.Rectangle.Contains,
      useHandCursor: true,
    });
    this.paint();

    this.on(Phaser.Input.Events.GAMEOBJECT_POINTER_OVER, () => {
      this.over = true;
      this.paint();
    });
    this.on(Phaser.Input.Events.GAMEOBJECT_POINTER_OUT, () => {
      this.over = false;
      this.pressed = false;
      this.paint();
    });
    this.on(Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN, () => {
      this.pressed = true;
      this.paint();
    });
    this.on(Phaser.Input.Events.GAMEOBJECT_POINTER_UP, () => {
      const fire = this.pressed && this.enabled;
      this.pressed = false;
      this.paint();
      if (fire) {
        Sound.play('click');
        this.o.onClick();
      }
    });
    scene.add.existing(this);
  }

  setEnabled(enabled: boolean): this {
    if (enabled === this.enabled) return this;
    this.enabled = enabled;
    if (enabled) this.setInteractive();
    else this.disableInteractive();
    this.over = false;
    this.pressed = false;
    this.paint();
    return this;
  }

  setLabel(label: string): this {
    this.label.setText(label);
    return this;
  }

  restyle(patch: Partial<ButtonOpts>): this {
    this.o = { ...this.o, ...patch };
    if (patch.ink !== undefined) this.label.setColor('#' + patch.ink.toString(16).padStart(6, '0'));
    this.paint();
    return this;
  }

  private paint(): void {
    const { w, h } = this.o;
    const g = this.bg;
    const fill = this.o.fill ?? COL.panelHi;
    const radius = this.o.radius ?? Math.min(16, h / 2);
    const lift = this.over && this.enabled ? 0.16 : 0;
    g.clear();
    this.setScale(this.pressed ? 0.97 : 1);
    this.setAlpha(this.enabled ? 1 : 0.42);
    if (!this.o.quiet) {
      g.fillStyle(COL.bgDeep, 0.35);
      g.fillRoundedRect(-w / 2, -h / 2 + 4, w, h, radius);
    }
    paintPanel(g, -w / 2, -h / 2, w, h, {
      fill,
      alpha: this.o.quiet ? (this.over ? 0.22 : 0.08) : 1,
      radius,
      stroke: this.o.stroke,
      strokeWidth: 2,
    });
    if (lift && !this.o.quiet) {
      g.fillStyle(COL.ink, lift);
      g.fillRoundedRect(-w / 2, -h / 2, w, h, radius);
    }
    if (this.o.icon) {
      const s = Math.min(h * 0.56, 30);
      const cx = this.o.label ? -this.label.width / 2 - s * 0.25 : 0;
      drawIcon(g, this.o.icon, cx, 0, s, this.o.ink ?? COL.ink);
    }
  }
}

// ───────────────────────────────────────────────────────────── Meter

export interface MeterOpts {
  w: number;
  h: number;
  color: number;
  track?: number;
  max?: number;
  value?: number;
  /** Draw a notch at this value (e.g. the tension level that triggers a timeout). */
  mark?: number;
}

/** A horizontal bar that eases to each new value. */
export class Meter {
  readonly g: Phaser.GameObjects.Graphics;
  private shown: number;
  private target: number;
  private color: number;
  private tween?: Phaser.Tweens.Tween;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly x: number,
    private readonly y: number,
    private readonly o: MeterOpts,
  ) {
    this.g = scene.add.graphics();
    this.shown = this.target = o.value ?? 0;
    this.color = o.color;
    this.paint();
  }

  set(value: number, color?: number, animate = true): void {
    if (color !== undefined) this.color = color;
    if (Math.abs(value - this.target) < 0.01 && color === undefined) return;
    this.target = value;
    this.tween?.stop();
    if (!animate) {
      this.shown = value;
      this.paint();
      return;
    }
    this.tween = this.scene.tweens.addCounter({
      from: this.shown,
      to: value,
      duration: 380,
      ease: 'Cubic.easeOut',
      onUpdate: (tween) => {
        this.shown = tween.getValue() ?? value;
        this.paint();
      },
    });
  }

  private paint(): void {
    const { w, h } = this.o;
    const max = this.o.max ?? 100;
    const g = this.g;
    g.clear();
    g.fillStyle(this.o.track ?? COL.bgDeep, 0.7);
    g.fillRoundedRect(this.x, this.y, w, h, h / 2);
    const filled = Math.max(0, Math.min(1, this.shown / max)) * w;
    if (filled > 1) {
      g.fillStyle(this.color, 1);
      g.fillRoundedRect(this.x, this.y, Math.max(filled, h), h, h / 2);
    }
    if (this.o.mark !== undefined) {
      const mx = this.x + (this.o.mark / max) * w;
      g.fillStyle(COL.ink, 0.9);
      g.fillRect(mx - 1, this.y - 3, 2, h + 6);
    }
  }
}

// ───────────────────────────────────────────────────────────── PlayerToken

export interface TokenOpts {
  radius?: number;
  color: number;
  trim: number;
  number: number;
  name?: string;
  /** Show the stamina ring and the mood face (home players). */
  vitals?: boolean;
  captain?: boolean;
}

/** A player seen from above: a jersey-coloured disc with her number, ringed by her stamina, with a face for her morale. */
export class PlayerToken extends Phaser.GameObjects.Container {
  readonly radius: number;
  /** Where she stands when nothing is happening. */
  homeX = 0;
  homeY = 0;
  private readonly disc: Phaser.GameObjects.Graphics;
  private readonly ring: Phaser.GameObjects.Graphics;
  private readonly face: Phaser.GameObjects.Graphics;
  private readonly inner: Phaser.GameObjects.Container;
  private stamina = 100;
  private morale = 70;
  private glow = 0;

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    private readonly o: TokenOpts,
  ) {
    super(scene, x, y);
    this.radius = o.radius ?? 20;
    const r = this.radius;
    this.homeX = x;
    this.homeY = y;

    const shadow = scene.add.graphics();
    shadow.fillStyle(0x000000, 0.28);
    shadow.fillEllipse(2, r * 0.55, r * 2.1, r * 1.3);

    this.ring = scene.add.graphics();
    this.disc = scene.add.graphics();
    this.face = scene.add.graphics();
    const number = txt(scene, 0, 0, String(o.number), { size: Math.round(r * 0.95), weight: '800', color: o.trim, ox: 0.5, oy: 0.5 });
    this.inner = scene.add.container(0, 0, [this.ring, this.disc, number, this.face]);
    this.add([shadow, this.inner]);

    if (o.name) {
      const label = txt(scene, 0, r + 9, o.name, { size: 13, weight: '700', ox: 0.5, oy: 0 });
      const plate = scene.add.graphics();
      plate.fillStyle(COL.bgDeep, 0.62);
      plate.fillRoundedRect(-label.width / 2 - 6, r + 7, label.width + 12, label.height + 3, 8);
      this.add([plate, label]);
    }
    this.paint();
    scene.add.existing(this);
  }

  setVitals(stamina: number, morale: number): void {
    if (Math.round(stamina) === Math.round(this.stamina) && moodOf(morale) === moodOf(this.morale)) return;
    this.stamina = stamina;
    this.morale = morale;
    this.paint();
  }

  /** A bright halo: 0 for none. Used to show who has the ball or who is speaking. */
  setGlow(alpha: number): void {
    if (alpha === this.glow) return;
    this.glow = alpha;
    this.paint();
  }

  /** A quick jump, as seen from above: she grows for a moment. */
  hop(scale = 1.25, duration = 150): void {
    this.scene.tweens.add({ targets: this.inner, scale, duration, yoyo: true, ease: 'Quad.easeOut' });
  }

  shake(): void {
    this.scene.tweens.add({ targets: this.inner, x: { from: -4, to: 4 }, duration: 55, yoyo: true, repeat: 2, onComplete: () => this.inner.setX(0) });
  }

  private paint(): void {
    const r = this.radius;
    const { color, trim, vitals } = this.o;

    this.disc.clear();
    this.disc.fillStyle(color, 1);
    this.disc.fillCircle(0, 0, r);
    this.disc.fillStyle(0xffffff, 0.14);
    this.disc.fillEllipse(-r * 0.2, -r * 0.42, r * 1.1, r * 0.6);
    this.disc.lineStyle(Math.max(2, r * 0.13), trim, 1);
    this.disc.strokeCircle(0, 0, r);
    if (this.o.captain) {
      this.disc.fillStyle(COL.gold, 1);
      this.disc.fillRoundedRect(-r * 0.5, r * 0.62, r, r * 0.28, r * 0.1);
    }

    this.ring.clear();
    if (this.glow > 0) {
      this.ring.fillStyle(COL.gold, this.glow * 0.35);
      this.ring.fillCircle(0, 0, r + 11);
    }
    this.face.clear();
    if (!vitals) return;
    this.ring.fillStyle(COL.bgDeep, 0.85);
    this.ring.fillCircle(0, 0, r + 5.5);
    const level = Math.max(0, Math.min(1, this.stamina / 100));
    const ringColor = this.stamina >= 50 ? COL.mint : this.stamina >= 25 ? COL.amber : COL.red;
    if (level > 0.01) {
      this.ring.lineStyle(3.5, ringColor, 1);
      this.ring.beginPath();
      this.ring.arc(0, 0, r + 3.4, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * level);
      this.ring.strokePath();
    }
    drawFace(this.face, r * 0.82, -r * 0.82, Math.max(6.5, r * 0.36), moodOf(this.morale));
  }
}

// ───────────────────────────────────────────────────────────── Toggle (segmented control)

export interface SegmentOpts<V extends string> {
  w: number;
  h: number;
  options: { value: V; label: string }[];
  value: V;
  color?: number;
  size?: number;
  onChange: (value: V) => void;
}

/** A row of mutually exclusive choices. */
export class Segmented<V extends string> extends Phaser.GameObjects.Container {
  private readonly bg: Phaser.GameObjects.Graphics;
  private readonly labels: Phaser.GameObjects.Text[] = [];
  private value: V;

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    private readonly o: SegmentOpts<V>,
  ) {
    super(scene, x, y);
    this.value = o.value;
    this.bg = scene.add.graphics();
    this.add(this.bg);
    const cell = o.w / o.options.length;
    o.options.forEach((option, i) => {
      const label = txt(scene, cell * (i + 0.5), o.h / 2, option.label, { size: o.size ?? 15, weight: '700', ox: 0.5, oy: 0.5 });
      this.labels.push(label);
      this.add(label);
    });
    this.setInteractive({
      hitArea: new Phaser.Geom.Rectangle(0, 0, o.w, o.h),
      hitAreaCallback: Phaser.Geom.Rectangle.Contains,
      useHandCursor: true,
    });
    this.on(Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN, (_pointer: Phaser.Input.Pointer, localX: number) => {
      const option = o.options[Math.min(o.options.length - 1, Math.max(0, Math.floor(localX / cell)))];
      if (this.value === option.value) return;
      Sound.play('click');
      this.set(option.value);
      o.onChange(option.value);
    });
    this.paint();
    scene.add.existing(this);
  }

  set(value: V): void {
    this.value = value;
    this.paint();
  }

  private paint(): void {
    const { w, h, options } = this.o;
    const cell = w / options.length;
    const g = this.bg;
    g.clear();
    paintPanel(g, 0, 0, w, h, { fill: COL.bgDeep, alpha: 0.7, radius: h / 2, stroke: COL.panelLine, strokeWidth: 1.5 });
    const index = options.findIndex((o) => o.value === this.value);
    if (index >= 0) {
      paintPanel(g, index * cell + 3, 3, cell - 6, h - 6, { fill: this.o.color ?? COL.violet, radius: (h - 6) / 2 });
    }
    this.labels.forEach((label, i) => label.setAlpha(i === index ? 1 : 0.6));
  }
}
