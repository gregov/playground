'use strict';
/* Neon Whiskers — Mimi the cat, plus the birds and bats that bother her */

const GRAVITY = 1900, JUMP_V = 720, RUN_MAX = 300;
const CAT_SIZE = 43;          // how tall she is drawn, floor to the top of her head

class Cat {
  constructor() {
    this.w = 36; this.h = 30;
    this.face = 1; this.t = 0;
    this.reset(0, 0);
  }

  reset(x, y) {
    this.x = x; this.y = y; this.vx = 0; this.vy = 0;
    this.onGround = false; this.ground = null;
    this.ignore = null; this.ignoreT = 0;
    this.coyote = 0; this.buffer = 0; this.jumping = false;
    this.inv = 0; this.stun = 0; this.squash = 0; this.run = 0;
    this.blink = 0; this.nextBlink = 2;
    this.munch = 0;           // 0..1: head down in a bowl; rooms set it to 1 each step while she eats
  }

  get cx() { return this.x + this.w / 2; }
  get cy() { return this.y + this.h / 2; }
  get feet() { return this.y + this.h; }
  /** True on the frames she is blinked out while invulnerable. */
  get hidden() { return this.inv > 0 && this.stun <= 0 && Math.floor(this.inv * 16) % 2 === 0; }

  /** Is the point within reach of a pounce? (a little larger than the hitbox) */
  touches(px, py, pad = 8) {
    return px > this.x - pad && px < this.x + this.w + pad && py > this.y - pad - 14 && py < this.y + this.h + pad;
  }

  hurt(dir) {
    this.inv = 1.8; this.stun = 0.4;
    this.vx = (dir || -this.face) * 240; this.vy = -400;
    this.onGround = false; this.ground = null; this.jumping = false;
  }

  update(dt, world, fx, ctl = true) {
    this.t += dt;
    if (this.inv > 0) this.inv -= dt;
    if (this.stun > 0) { this.stun -= dt; ctl = false; }
    if (this.ignoreT > 0 && (this.ignoreT -= dt) <= 0) this.ignore = null;

    // run
    const ax = ctl ? (Input.down.right ? 1 : 0) - (Input.down.left ? 1 : 0) : 0;
    if (ax) {
      this.face = ax;
      const turning = this.vx * ax < 0;
      this.vx += ax * (this.onGround ? (turning ? 3800 : 2400) : 1800) * dt;
      this.vx = clamp(this.vx, -RUN_MAX, RUN_MAX);
    } else {
      const f = (this.onGround ? 2600 : 600) * dt;
      this.vx = Math.abs(this.vx) <= f ? 0 : this.vx - Math.sign(this.vx) * f;
    }

    // jump: buffered, with coyote time and variable height
    if (this.onGround) this.coyote = 0.1; else this.coyote -= dt;
    if (ctl && Input.pressed.jump) this.buffer = 0.13; else this.buffer -= dt;
    if (this.buffer > 0 && this.coyote > 0) {
      this.vy = -JUMP_V; this.buffer = 0; this.coyote = 0; this.jumping = true;
      this.onGround = false; this.ground = null; this.squash = -0.3;
      Sound.jump();
      if (fx) fx.emit(this.cx, this.feet, 5, { a0: Math.PI, a1: TAU, s0: 20, s1: 70, l0: 0.2, l1: 0.4, z0: 3, z1: 5, color: 'rgba(230,225,255,.5)', shape: 'puff' });
    }
    if (this.jumping) {
      if (this.vy >= 0) this.jumping = false;
      else if (!Input.down.jump) { this.vy *= 0.45; this.jumping = false; }
    }

    // drop through thin platforms
    if (ctl && Input.pressed.down && this.onGround && this.ground && this.ground.oneway && !this.ground.nodrop) {
      this.ignore = this.ground; this.ignoreT = 0.28;
      this.onGround = false; this.ground = null; this.coyote = 0;
    }

    this.vy = Math.min(this.vy + GRAVITY * dt, 1000);
    const wasGround = this.onGround, fallV = this.vy;
    moveBody(this, dt, world);
    if (this.onGround && !wasGround && fallV > 260) {
      this.squash = Math.min(0.4, fallV / 1800);
      Sound.land();
      if (fx) fx.emit(this.cx, this.feet, 6, { a0: Math.PI, a1: TAU, s0: 30, s1: 90, l0: 0.2, l1: 0.45, z0: 3, z1: 6, color: 'rgba(230,225,255,.45)', shape: 'puff' });
    }

    // animation state
    this.squash *= Math.exp(-11 * dt);
    if (this.onGround) this.run += Math.abs(this.vx) * dt * 0.085;
    if (this.munch > 0) this.munch = Math.max(0, this.munch - dt * 6);
    if (this.blink > 0) this.blink -= dt;
    else if ((this.nextBlink -= dt) <= 0) { this.blink = 0.13; this.nextBlink = rand(1.5, 4.5); }
  }

  /** She is the shared model from mimi-cat/mimi.js, seen in profile. */
  draw(ctx) {
    if (this.hidden) return;
    const air = !this.onGround, dizzy = this.stun > 0;
    Mimi.paint(ctx, Mimi.side({
      t: this.t, phase: this.run, air, moving: !air && Math.abs(this.vx) > 25, rise: clamp(-this.vy / 1000, -1, 1),
      squash: this.squash, munch: this.munch, blink: this.blink > 0, dizzy, stars: dizzy || this.inv > 1.1, shadow: true,
    }), { x: this.cx, y: this.feet, size: CAT_SIZE, flip: this.face < 0 });
  }
}

/** Crows (rooftops) swoop at the cat; bats (tower) weave across. Both can be bopped from above. */
class Flyer {
  constructor(kind, x, y, dir, speed) {
    this.kind = kind; this.x = x; this.y = y; this.baseY = y;
    this.dir = dir; this.speed = speed;
    this.t = rand(TAU); this.dive = null; this.shooed = false;
  }
  get box() { return { x: this.x - 15, y: this.y - 9, w: 30, h: 18 }; }

  update(dt, cat) {
    this.t += dt;
    if (this.shooed) { this.y -= 300 * dt; this.x += this.dir * 240 * dt; return; }
    this.x += this.dir * this.speed * dt;
    if (this.kind === 'crow') {
      const ahead = (cat.cx - this.x) * this.dir;
      if (!this.dive && ahead > 70 && ahead < 300) {
        this.dive = { t: 0, y0: this.y, y1: cat.cy - 2, dur: (ahead / this.speed) * 2 };
      }
      if (this.dive) {
        const d = this.dive; d.t += dt;
        this.y = lerp(d.y0, d.y1, Math.sin(clamp(d.t / d.dur, 0, 1) * Math.PI));
      } else this.y = this.baseY + Math.sin(this.t * 3) * 10;
    } else {
      this.y = this.baseY + Math.sin(this.t * 4.5) * 30;
    }
  }

  draw(ctx) {
    const bat = this.kind === 'bat';
    const flap = Math.sin(this.t * (bat ? 24 : 15));
    const body = bat ? '#7257b8' : '#15131f', wing = bat ? '#9478dc' : '#262338';
    ctx.save();
    ctx.translate(this.x, this.y); ctx.scale(this.dir, 1);
    const wingPath = (k) => {
      ctx.beginPath(); ctx.moveTo(-8, -2);
      ctx.quadraticCurveTo(-8, -4 - k * 20, -18, -5 - k * 26);
      ctx.quadraticCurveTo(-2, -3 - k * 12, 8, -2);
      ctx.closePath(); ctx.fill();
    };
    ctx.fillStyle = wing; wingPath(-flap * 0.8);
    ctx.fillStyle = body;
    ctx.beginPath(); ctx.ellipse(0, 0, bat ? 11 : 15, bat ? 7 : 8, 0, 0, TAU); ctx.fill();
    disc(ctx, bat ? 9 : 12, -4, bat ? 6 : 6.5);
    if (bat) {
      ctx.beginPath(); ctx.moveTo(5, -8); ctx.lineTo(7, -15); ctx.lineTo(10, -9); ctx.lineTo(13, -15); ctx.lineTo(14, -7); ctx.fill();
    } else {
      ctx.beginPath(); ctx.moveTo(-11, -3); ctx.lineTo(-27, -6); ctx.lineTo(-25, 3); ctx.lineTo(-11, 5); ctx.fill();
      ctx.fillStyle = '#f2b134';
      ctx.beginPath(); ctx.moveTo(17, -6); ctx.lineTo(27, -2.5); ctx.lineTo(17, 0); ctx.fill();
    }
    ctx.fillStyle = wing; wingPath(flap);
    disc(ctx, bat ? 11 : 13.5, -5.5, 1.8, bat ? '#ffe066' : '#ff4d6d');
    ctx.restore();
    glow(ctx, this.x + this.dir * (bat ? 11 : 13.5), this.y - 5.5, 9, bat ? '255,224,102' : '255,77,109', 0.6);
  }
}
