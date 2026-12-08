'use strict';
/* Neon Whiskers — game state, HUD, transitions and the main loop */

const SCENES = { laser: LaserRoom, piano: PianoRoom, garden: GardenRoom, sushi: SushiRoom, dogs: KennelRoom, fish: FishingRoom, tower: TowerRoom };
const BEST_KEY = 'neon-whiskers-best';

const Game = {
  state: 'title',           // title | play | paused | over
  level: 1, score: 0, lives: 9, best: 0,
  done: {}, scene: null, roof: null, back: null,
  cat: new Cat(), fx: new Particles(), floaters: [],
  timer: { t: 0, max: 0 },
  trans: null, shakeT: 0, shakeMag: 0, shakeDur: 1,
  acc: 0, last: 0, el: {},

  init() {
    this.canvas = document.getElementById('game');
    this.canvas.width = W * RS; this.canvas.height = H * RS;
    this.ctx = this.canvas.getContext('2d');
    for (const id of ['stage', 'hud', 'score', 'lives', 'badges', 'night', 'objective', 'timer', 'timer-bar', 'timer-text',
      'banner', 'banner-title', 'banner-sub', 'toast', 'flash', 'title', 'pause', 'gameover', 'final', 'best']) this.el[id] = document.getElementById(id);
    try { this.best = +localStorage.getItem(BEST_KEY) || 0; } catch (e) { /* storage unavailable */ }
    this.vignette = makeLayer(W, H, (c) => {
      const g = c.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, H * 1.05);
      g.addColorStop(0, 'rgba(4,3,14,0)'); g.addColorStop(1, 'rgba(4,3,14,.62)');
      c.fillStyle = g; c.fillRect(0, 0, W, H);
    });

    Input.init();
    this.bindUI();
    this.fit();
    addEventListener('resize', () => this.fit());
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.state === 'play') this.pause(); });

    this.reset();
    this.el.best.textContent = this.best ? `Best score  ${this.best.toLocaleString('en-US')}` : '';

    // practice links: ?room=laser|piano|garden|sushi|dogs|fish|tower  and  ?night=3
    const q = new URLSearchParams(location.search);
    if (q.has('night')) this.level = clamp(parseInt(q.get('night'), 10) || 1, 1, 99);
    if (q.has('room') || q.has('play')) {
      this.start();
      const id = q.get('room');
      if (SCENES[id]) {
        const s = this.roof.skylights.find((k) => k.room === id);
        this.back = s ? { x: s.x + 50 - this.cat.w / 2, y: s.y - this.cat.h } : { ...this.roof.spawn };
        this.scene = new SCENES[id](this);
        this.banner(this.scene.label, this.scene.hint, this.scene.rgb);
      }
    }
    requestAnimationFrame((ts) => { this.last = ts / 1000; this.frame(ts); });
  },

  fit() { document.documentElement.style.setProperty('--u', this.el.stage.clientWidth / W + 'px'); },

  bindUI() {
    const unlock = () => Sound.init();
    addEventListener('keydown', unlock); addEventListener('pointerdown', unlock);
    document.getElementById('start-btn').addEventListener('click', () => this.start());
    document.getElementById('again-btn').addEventListener('click', () => this.start());
    document.getElementById('resume-btn').addEventListener('click', () => this.resume());
    if (matchMedia('(pointer: coarse)').matches) {
      document.body.classList.add('touch');
      document.getElementById('start-btn').textContent = 'Tap to start';
      document.getElementById('again-btn').textContent = 'Tap to play again';
      document.getElementById('resume-btn').textContent = 'Tap to resume';
    }
    for (const b of document.querySelectorAll('#touch button')) {
      const act = b.dataset.act;
      const set = (v) => (e) => { e.preventDefault(); Input.set(act, v); b.classList.toggle('held', v); };
      b.addEventListener('pointerdown', (e) => { b.setPointerCapture(e.pointerId); set(true)(e); });
      b.addEventListener('pointerup', set(false));
      b.addEventListener('pointercancel', set(false));
      b.addEventListener('contextmenu', (e) => e.preventDefault());
    }
  },

  reset() {
    this.level = 1; this.score = 0; this.lives = 9; this.done = {};
    this.fx.clear(); this.floaters.length = 0; this.trans = null; this.timer.max = 0;
    this.roof = new Rooftops(this); this.scene = this.roof;
    this.cat.face = 1; this.cat.reset(this.roof.spawn.x, this.roof.spawn.y);
  },

  start() {
    if (this.state === 'play') return;
    Sound.init(); Music.start();
    if (this.state === 'over') this.reset();
    this.state = 'play';
    for (const id of ['title', 'pause', 'gameover']) this.el[id].classList.add('hidden');
    this.el.hud.classList.remove('hidden');
    this.banner(`Night ${this.level}`, 'Find the six skylights', '110,231,255');
  },

  pause() { this.state = 'paused'; this.el.pause.classList.remove('hidden'); Music.stop(); },
  resume() { this.state = 'play'; this.el.pause.classList.add('hidden'); Music.start(); },

  gameOver() {
    this.state = 'over';
    Music.stop(); Sound.fail();
    const fresh = this.score > this.best;
    if (fresh) { this.best = this.score; try { localStorage.setItem(BEST_KEY, this.best); } catch (e) { /* ignore */ } }
    const n = (v) => v.toLocaleString('en-US');
    this.el.final.innerHTML = `You reached <b>night ${this.level}</b> with <b>${n(this.score)}</b> points.<br>` + (fresh ? 'That’s a new best!' : `Best so far: ${n(this.best)}`);
    this.el.banner.classList.add('hidden'); this.el.toast.classList.add('hidden');
    this.el.gameover.classList.remove('hidden');
  },

  /* ---------------------------------------------------- scene changes */
  go(swap) { if (!this.trans) this.trans = { phase: 'out', t: 0, dur: 0.42, swap }; },

  badges() { return ROOM_IDS.reduce((n, id) => n + (this.done[id] ? 1 : 0), 0); },

  enterRoom(id, x, y) {
    if (this.trans) return;
    Sound.enter();
    this.back = { x: x - this.cat.w / 2, y: y - this.cat.h };
    this.go(() => {
      this.scene = new SCENES[id](this);
      this.banner(this.scene.label, this.scene.hint, this.scene.rgb);
    });
  },

  exitRoom(won) {
    const id = this.scene.id;
    let bonus = 0;
    if (won) { this.done[id] = true; bonus = Math.ceil(this.timer.t) * 10; this.addScore(bonus); }
    else if (!this.loseLife()) return;
    this.go(() => {
      this.scene = this.roof; this.timer.max = 0;
      this.cat.reset(this.back.x, this.back.y);
      this.roof.resume();
      if (!won) this.toast('Out of time — that cost a life');
      else if (this.badges() === ROOM_IDS.length) this.banner('Tower unlocked', 'Head east to the Moon Tower', ROOMS.tower.rgb);
      else this.toast(`Badge ${this.badges()} of ${ROOM_IDS.length}   ·   +${bonus} time bonus`);
    });
  },

  nextNight() {
    this.go(() => {
      this.level++; this.done = {}; this.timer.max = 0;
      this.roof = new Rooftops(this); this.scene = this.roof;
      this.cat.face = 1; this.cat.reset(this.roof.spawn.x, this.roof.spawn.y);
      this.banner(`Night ${this.level}`, 'Everything moves a little faster', '110,231,255');
    });
  },

  /* ------------------------------------------------------- game rules */
  setTimer(sec) { this.timer.t = this.timer.max = sec; },

  addScore(pts, x, y) {
    const before = this.score;
    this.score += pts;
    if (x !== undefined) this.floater('+' + pts, x, y, '#fff3b0');
    if (Math.floor(this.score / 5000) > Math.floor(before / 5000) && this.lives < 9) { this.lives++; Sound.life(); this.toast('5,000 points — extra life!'); }
  },

  /** Damage from a hazard. Returns false if the cat was already invulnerable. */
  hurtCat(dir) {
    const c = this.cat, s = this.scene.state;
    if (c.inv > 0 || this.state !== 'play' || s === 'won' || s === 'lost' || s === 'done') return false;
    this.fx.emit(c.cx, c.cy, 14, { s0: 60, s1: 220, l0: 0.3, l1: 0.6, z0: 2, z1: 4, color: ['#ff5d8f', '#fff'], shape: 'star' });
    c.hurt(dir);
    this.loseLife();
    return true;
  },

  /** Takes a life. Returns false when that was the last one. */
  loseLife() {
    this.lives--;
    this.shake(9, 0.32); Sound.hurt(); this.flash();
    if (this.lives > 0) return true;
    this.gameOver();
    return false;
  },

  flyerVsCat(f) {
    const c = this.cat;
    if (f.shooed || !overlap(c, f.box)) return;
    if (c.vy > 120 && c.feet < f.y + 8) {
      f.shooed = true; c.vy = -540; c.jumping = false;
      this.addScore(200, f.x, f.y - 16);
      Sound.stomp();
      this.fx.emit(f.x, f.y, 12, { s0: 40, s1: 180, l0: 0.5, l1: 1, z0: 2, z1: 3.5, color: f.kind === 'bat' ? '#6a55a6' : '#2c2940', g: 260, drag: 2, shape: 'feather' });
    } else this.hurtCat(Math.sign(c.cx - f.x) || 1);
  },

  /* ---------------------------------------------------------- feedback */
  shake(mag, dur) { this.shakeMag = mag; this.shakeT = this.shakeDur = dur; },
  floater(text, x, y, color) { this.floaters.push({ text, x, y, color, t: 0 }); },

  replay(el) { el.classList.remove('hidden'); el.style.animation = 'none'; void el.offsetWidth; el.style.animation = ''; },
  banner(title, sub, rgb = '160,120,255') {
    this.el['banner-title'].textContent = title;
    this.el['banner-sub'].textContent = sub || '';
    this.el.banner.style.setProperty('--c', rgb);
    this.replay(this.el.banner);
  },
  toast(msg) { this.el.toast.textContent = msg; this.replay(this.el.toast); },
  flash() { const f = this.el.flash; f.classList.remove('on'); void f.offsetWidth; f.classList.add('on'); },

  drawFloaters(ctx) {
    ctx.save();
    ctx.lineJoin = 'round'; ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(10,8,30,.85)';
    for (const f of this.floaters) {
      const k = f.t / 0.9, y = f.y - easeOut(k) * 34;
      ctx.globalAlpha = 1 - k * k;
      ctx.font = '800 14px "Avenir Next", "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.strokeText(f.text, f.x, y);
      ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, y);
    }
    ctx.restore();
  },

  syncHud() {
    const e = this.el, s = this.scene, n = (v) => v.toLocaleString('en-US');
    if (this._score !== this.score) { this._score = this.score; e.score.textContent = n(this.score); }
    if (this._lives !== this.lives) {
      this._lives = this.lives;
      let h = '';
      for (let i = 0; i < 9; i++) h += iconSVG('paw').replace('<svg', i < this.lives ? '<svg' : '<svg class="lost"');
      e.lives.innerHTML = h;
    }
    const key = ROOM_IDS.map((id) => (this.done[id] ? 1 : 0)).join('');
    if (this._badges !== key) {
      this._badges = key;
      e.badges.innerHTML = ROOM_IDS.map((id) => `<div class="badge${this.done[id] ? ' on' : ''}" style="--c:${ROOMS[id].rgb}" title="${ROOMS[id].label}">${iconSVG(id)}</div>`).join('');
    }
    if (this._level !== this.level) { this._level = this.level; e.night.textContent = 'Night ' + this.level; }
    const obj = this.state === 'title' ? '' : s.objective();
    if (this._obj !== obj) { this._obj = obj; e.objective.textContent = obj; }
    const on = this.timer.max > 0 && s !== this.roof;
    if (this._timerOn !== on) { this._timerOn = on; e.timer.classList.toggle('hidden', !on); }
    if (on) {
      const secs = Math.ceil(this.timer.t), w = Math.round((this.timer.t / this.timer.max) * 200) / 2;
      if (this._tw !== w) { this._tw = w; e['timer-bar'].style.width = w + '%'; }
      if (this._secs !== secs) { this._secs = secs; e['timer-text'].textContent = secs; e.timer.classList.toggle('low', secs <= 8); }
    }
  },

  /* -------------------------------------------------------------- loop */
  frame(ts) {
    const now = ts / 1000, dt = clamp(now - this.last, 0, 0.1);
    this.last = now;

    if (Input.take('mute')) this.toast(Sound.toggleMute() ? 'Sound off' : 'Sound on');
    const go = Input.take('start'), pause = Input.take('pause');
    if (this.state === 'title') { if (go || Input.take('jump')) this.start(); }
    else if (this.state === 'over') { if (go) this.start(); }
    else if (this.state === 'paused') { if (go || pause) this.resume(); }
    else if (pause) this.pause();

    if (this.state === 'play' || this.state === 'title') {
      this.acc += dt;
      let n = 0;
      while (this.acc >= STEP) {
        this.update(STEP);
        this.acc -= STEP;
        if (++n >= 12) { this.acc = 0; break; }
      }
    } else Input.pressed = {};

    this.draw();
    this.syncHud();
    requestAnimationFrame((t) => this.frame(t));
  },

  update(dt) {
    const tr = this.trans;
    if (tr) {
      tr.t += dt;
      if (tr.t >= tr.dur) {
        if (tr.phase === 'out') { this.fx.clear(); this.floaters.length = 0; tr.swap(); tr.phase = 'in'; tr.t = 0; }
        else this.trans = null;
      }
    } else this.scene.update(dt);

    this.fx.update(dt);
    for (let i = this.floaters.length - 1; i >= 0; i--) if ((this.floaters[i].t += dt) >= 0.9) this.floaters.splice(i, 1);
    if (this.shakeT > 0) this.shakeT -= dt;
    Input.pressed = {};
  },

  draw() {
    const ctx = this.ctx;
    ctx.setTransform(RS, 0, 0, RS, 0, 0);
    ctx.fillStyle = '#05040f'; ctx.fillRect(0, 0, W, H);
    ctx.save();
    if (this.shakeT > 0) {
      const k = (this.shakeT / this.shakeDur) * this.shakeMag;
      ctx.translate(rand(-k, k), rand(-k, k));
    }
    this.scene.draw(ctx);
    ctx.restore();
    blit(ctx, this.vignette);

    const tr = this.trans;
    if (tr) {
      const k = easeInOut(clamp(tr.t / tr.dur, 0, 1)), c = this.cat, cam = this.scene.cam;
      const r = (tr.phase === 'out' ? 1 - k : k) * 1150;
      ctx.fillStyle = '#05040f';
      ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.arc(c.cx - cam.x, c.cy - cam.y, Math.max(0.01, r), 0, TAU);
      ctx.fill('evenodd');
    }
  },
};

addEventListener('DOMContentLoaded', () => Game.init());
