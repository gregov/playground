'use strict';
/* La Pastorale des santons: what every step uses. The picture, the art, the sounds, the voice, the dialogue box,
 * the little effects, the pointer and the keys, and which scene is playing. The steps themselves are in etapes.js.
 *
 * The game draws in a 1280x720 world; the canvas is scaled to the window. A scene is an object with any of
 * enter(), update(dt), draw(), tap(x, y), move(x, y) and key(k). */

const W = 1280, H = 720;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const $ = id => document.getElementById(id);
const T = id => $(id).textContent;                    // a text from the page, by id
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = list => list[Math.floor(Math.random() * list.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = t => 1 - (1 - t) * (1 - t);             // fast, then slowing down
const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);

// ------------------------------------------------------------------ picture
function resize() {
  const r = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(r.width * dpr);
  canvas.height = Math.round(r.height * dpr);
}
addEventListener('resize', resize);

// ------------------------------------------------------------------ art
const ART = [
  'bg-titre', 'bg-bergerie', 'bg-moulin', 'bg-port', 'bg-place', 'bg-chemin', 'bg-creche',
  'ange', 'berger', 'meunier', 'poissonniere', 'tambourinaire', 'pistachie', 'bartomieu', 'margarido', 'ravi',
  'joseph', 'marie', 'jesus', 'boeuf', 'ane',
  'mouton', 'mouton-saut', 'sac', 'poisson', 'rouget', 'charrette', 'tonneau', 'buisson', 'foin',
  'lanterne', 'lanterne-allumee', 'etoile',
];
const IMG = {};

function loadArt(progress) {
  let done = 0;
  return Promise.all(ART.map(name => new Promise(ok => {
    const im = new Image();
    im.onload = () => { IMG[name] = im; progress(++done / ART.length); ok(); };
    im.onerror = () => { progress(++done / ART.length); ok(); };   // drawn as a placeholder
    im.src = 'art/' + name + '.webp';
  })));
}

function background(name) {
  const im = IMG[name];
  if (im) ctx.drawImage(im, 0, 0, W, H);
  else {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#0b1636'); g.addColorStop(1, '#3a4a6a');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
}

function spriteW(name, h) {
  const im = IMG[name];
  return im ? h * im.width / im.height : h * 0.6;
}

/* Draws a sprite h pixels tall with its feet at (x, y). o: flip, alpha, rot (radians, about its middle),
 * sx and sy (squash and stretch). */
function sprite(name, x, y, h, o = {}) {
  const w = spriteW(name, h);
  ctx.save();
  ctx.translate(x, y - h / 2);
  if (o.rot) ctx.rotate(o.rot);
  ctx.scale((o.flip ? -1 : 1) * (o.sx || 1), o.sy || 1);
  if (o.alpha !== undefined) ctx.globalAlpha *= o.alpha;
  const im = IMG[name];
  if (im) ctx.drawImage(im, -w / 2, -h / 2, w, h);
  else {
    ctx.fillStyle = 'rgba(255,220,150,.8)';
    ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2, w, h, 12); ctx.fill();
    ctx.fillStyle = '#3b2414'; ctx.font = 'bold 18px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(name, 0, 0);
  }
  ctx.restore();
}

function glow(x, y, r, color = '255,210,110', a = 1) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, 'rgba(' + color + ',' + 0.85 * a + ')');
  g.addColorStop(1, 'rgba(' + color + ',0)');
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
  ctx.restore();
}

function label(text, x, y, size = 40, color = '#fff6e0', align = 'center') {
  ctx.save();
  ctx.font = 'bold ' + size + 'px "Trebuchet MS", "Segoe UI", sans-serif';
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round'; ctx.lineWidth = size / 5; ctx.strokeStyle = 'rgba(20,15,40,.85)';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color; ctx.fillText(text, x, y);
  ctx.restore();
}

// a counter in the top left corner: a picture and "3 / 6"
function counter(name, n, of) {
  ctx.save();
  ctx.fillStyle = 'rgba(16,24,52,.75)';
  ctx.beginPath(); ctx.roundRect(16, 14, 230, 76, 38); ctx.fill();
  ctx.restore();
  const h = Math.min(62, 62 * 72 / spriteW(name, 62));          // wide pictures fit the same room
  sprite(name, 66, 52 + h / 2, h);
  label(n + ' / ' + of, 165, 52, 40, n >= of ? '#ffd76a' : '#fff6e0');
}

// ------------------------------------------------------------------ sound
// The pieces of music (music/<name>.mp3), in the order they follow one another
const PLAYLIST = ['titre', 'annonce', 'berger', 'meunier', 'port', 'pistachie', 'jeu', 'bartomieu', 'creche', 'fin'];

const Son = {
  on: localStorage.getItem('pastorale-musique') !== 'non',
  el: null,          // one player for every piece: iOS lets a page start again a player it has already started
  current: null,     // the piece the scene asked for
  playing: null,     // the piece playing: when one ends, the next in PLAYLIST follows
  ducked: false,
  ac: null,

  musique(name) {
    if (this.current === name) return;
    this.current = name;
    if (name) this.load(name);
    else if (this.el) this.el.pause();
  },
  load(name) {
    if (!this.el) {
      this.el = new Audio();
      this.el.addEventListener('ended', () => this.load(PLAYLIST[(PLAYLIST.indexOf(this.playing) + 1) % PLAYLIST.length]));
    }
    this.playing = name;
    this.el.src = 'music/' + name + '.mp3';
    this.el.volume = 0.45;
    if (this.on && !this.ducked) this.el.play().catch(() => {});
  },
  duck(low) {        // silent while the drummer plays (iOS does not let a page lower a player's volume)
    this.ducked = low;
    if (!this.el) return;
    if (low) this.el.pause();
    else if (this.on) this.el.play().catch(() => {});
  },
  toggle() {
    this.on = !this.on;
    localStorage.setItem('pastorale-musique', this.on ? 'oui' : 'non');
    if (this.el) this.on && !this.ducked ? this.el.play().catch(() => {}) : this.el.pause();
    return this.on;
  },

  // short sounds, made on the spot
  ctx() {
    if (!this.ac) {
      // iOS silences made sounds when the ring switch is on silent, unless the page says it plays media
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
      this.ac = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (this.ac.state !== 'running') this.ac.resume();
    return this.ac;
  },
  tone(freq, dur = 0.2, type = 'triangle', vol = 0.25, when = 0, slide = 0) {
    const ac = this.ctx(), t = ac.currentTime + when;
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(ac.destination);
    o.start(t); o.stop(t + dur + 0.05);
  },
  noise(dur = 0.2, vol = 0.2, freq = 1200, when = 0) {
    const ac = this.ctx(), t = ac.currentTime + when;
    const buf = ac.createBuffer(1, Math.ceil(ac.sampleRate * dur), ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = buf; f.type = 'bandpass'; f.frequency.value = freq; g.gain.value = vol;
    s.connect(f).connect(g).connect(ac.destination);
    s.start(t);
  },
  pop() { this.tone(660, 0.12, 'sine', 0.3, 0, 1.8); },
  oups() { this.tone(300, 0.25, 'triangle', 0.2, 0, 0.6); },
  chime(base = 784) { [1, 1.25, 1.5, 2].forEach((m, i) => this.tone(base * m, 0.5, 'sine', 0.18, i * 0.08)); },
  victoire() { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => this.tone(f, 0.35, 'triangle', 0.22, i * 0.12)); },
  plouf() { this.noise(0.35, 0.35, 700); this.tone(500, 0.15, 'sine', 0.15, 0, 0.5); },
  boum() { this.noise(0.18, 0.5, 220); this.tone(110, 0.2, 'sine', 0.35, 0, 0.6); },
  bee() {                                             // a sheep, more or less
    const ac = this.ctx(), t = ac.currentTime;
    const o = ac.createOscillator(), lfo = ac.createOscillator(), lg = ac.createGain(), g = ac.createGain();
    o.type = 'sawtooth'; o.frequency.value = rnd(380, 480);
    lfo.frequency.value = 28; lg.gain.value = 40;
    lfo.connect(lg).connect(o.frequency);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.12, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
    o.connect(g).connect(ac.destination);
    o.start(t); lfo.start(t); o.stop(t + 0.65); lfo.stop(t + 0.65);
  },
  note(freq) {                                        // a galoubet note: a pipe with a little vibrato
    this.tone(freq, 0.45, 'triangle', 0.3);
    this.tone(freq * 2, 0.3, 'sine', 0.06);
  },
};

// ------------------------------------------------------------------ voice
/* No speech voice has a Provencal accent, so the spoken text is respelled to fake one; the screen keeps the real
   text. Two traits of the Midi: a nasal vowel at the end of a word ends in a "g" ("pain" -> "paingue"), and the
   mute final e is said ("petite" -> "petiteu"). Verbs in -ent are left alone: their ending stays silent. */
const NASALE = /^(.*?(?:an|en|in|un|on))(?:s|t|ts|d|ds|c)?$/i;
const MUET = /^(.*(?:[^aeiouy\u00e0\u00e2\u00e8-\u00ef\u00f4\u00f9\u00fb\u00fc]|qu|gu))es?$/i;
function accent(text) {
  return text.replace(/[\p{L}]+/gu, w => {
    if (NASALE.test(w) && !/ent$/i.test(w)) return w.replace(NASALE, '$1gue');
    const muet = w.endsWith('s') ? w.length > 3 : w.length > 2;
    if (muet && w.toLowerCase() !== 'que' && MUET.test(w)) return w.replace(MUET, '$1eu');
    return w;
  });
}

const Voix = {
  on: localStorage.getItem('pastorale-voix') !== 'non',
  voice: null,
  pickVoice() {
    if (!window.speechSynthesis) return;
    const all = speechSynthesis.getVoices().filter(v => v.lang && v.lang.startsWith('fr'));
    this.voice = all.find(v => v.lang === 'fr-FR' && /Thomas|Amelie|Am.lie|Google/i.test(v.name))
      || all.find(v => v.lang === 'fr-FR') || all[0] || null;
  },
  dire(text) {
    if (!this.on || !window.speechSynthesis) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(accent(text));
    u.lang = 'fr-FR';
    if (this.voice) u.voice = this.voice;
    u.rate = 0.95;
    speechSynthesis.speak(u);
  },
  toggle() {
    this.on = !this.on;
    localStorage.setItem('pastorale-voix', this.on ? 'oui' : 'non');
    if (!this.on && window.speechSynthesis) speechSynthesis.cancel();
    return this.on;
  },
};
if (window.speechSynthesis) {
  Voix.pickVoice();
  speechSynthesis.addEventListener?.('voiceschanged', () => Voix.pickVoice());
}

// ------------------------------------------------------------------ dialogue
/* Shows the texts with these ids one after the other, each with its speaker's portrait, then calls done. */
const Dialogue = {
  queue: [], done: null,
  get open() { return $('dialogue').classList.contains('on'); },
  dire(ids, done) {
    this.queue = ids.slice();
    this.done = done || null;
    this.next();
  },
  next() {
    const box = $('dialogue');
    if (!this.queue.length) {
      box.classList.remove('on');
      if (window.speechSynthesis) speechSynthesis.cancel();
      const d = this.done; this.done = null;
      if (d) d();
      return;
    }
    const el = $(this.queue.shift());
    const qui = el.dataset.qui || 'narr';
    const img = $('dlg-portrait');
    img.hidden = qui === 'narr';
    if (qui !== 'narr') img.src = 'art/' + qui + '.webp';
    $('dlg-nom').textContent = T('nom-' + qui);
    $('dlg-texte').textContent = el.textContent;
    box.classList.add('on');
    Voix.dire(el.textContent);
  },
};
$('dialogue').addEventListener('click', () => { Son.pop(); Dialogue.next(); });

// ------------------------------------------------------------------ effects
const effets = [];

function bulle(text, x, y, color = '#ffd76a', size = 46) {
  effets.push({ kind: 'text', text, x, y, color, size, t: 0, life: 1.3 });
}
function bravo(x, y) { bulle(pick(T('bravo').split('|')), x, y); }
function etincelles(x, y, n = 14, color = '255,215,110') {
  for (let i = 0; i < n; i++) {
    const a = rnd(0, Math.PI * 2), v = rnd(80, 260);
    effets.push({ kind: 'spark', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, color, t: 0, life: rnd(0.6, 1.1), r: rnd(3, 7) });
  }
}

function updateEffets(dt) {
  for (let i = effets.length - 1; i >= 0; i--) {
    const e = effets[i];
    e.t += dt;
    if (e.kind === 'spark') { e.x += e.vx * dt; e.y += e.vy * dt; e.vy += 220 * dt; }
    if (e.t >= e.life) effets.splice(i, 1);
  }
}
function drawEffets() {
  for (const e of effets) {
    const k = e.t / e.life;
    if (e.kind === 'text') {
      ctx.save();
      ctx.globalAlpha = 1 - k * k;
      const s = k < 0.15 ? 0.5 + k / 0.3 : 1;
      ctx.translate(e.x, e.y - 60 * k);
      ctx.scale(s, s);
      label(e.text, 0, 0, e.size, e.color);
      ctx.restore();
    } else {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(' + e.color + ',' + (1 - k) + ')';
      ctx.beginPath(); ctx.arc(e.x, e.y, e.r * (1 - k * 0.5), 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }
}

// ------------------------------------------------------------------ scenes and input
let scene = null;
const pointer = { x: W / 2, y: H / 2, down: false };

function aller(next) {
  effets.length = 0;
  scene = next;
  if (scene.enter) scene.enter();
}

function toWorld(e) {
  const r = canvas.getBoundingClientRect();
  return [(e.clientX - r.left) / r.width * W, (e.clientY - r.top) / r.height * H];
}
canvas.addEventListener('pointerdown', e => {
  [pointer.x, pointer.y] = toWorld(e);
  pointer.down = true;
  Son.ctx();
  if (!Dialogue.open && scene && scene.tap) scene.tap(pointer.x, pointer.y);
});
canvas.addEventListener('pointermove', e => {
  [pointer.x, pointer.y] = toWorld(e);
  if (scene && scene.move) scene.move(pointer.x, pointer.y);
});
addEventListener('pointerup', () => { pointer.down = false; });
// iOS starts sound only from a touch that ends (or a click): wake it there too, after the page has slept
for (const ev of ['touchend', 'click']) addEventListener(ev, () => Son.ctx(), { capture: true, passive: true });

const held = {};
addEventListener('keydown', e => {
  held[e.key] = true;
  if (Dialogue.open && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); Dialogue.next(); return; }
  if (scene && scene.key && !Dialogue.open) scene.key(e.key);
});
addEventListener('keyup', e => { held[e.key] = false; });

let last = performance.now();
let temps = 0;                                         // seconds since the start, for things that sway
function frame(now) {
  const dt = Math.min(0.05, Math.max(0, now - last) / 1000);
  last = now;
  temps += dt;
  ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
  if (scene) {
    if (scene.update && !Dialogue.open) scene.update(dt);
    if (scene.idle) scene.idle(dt);                   // animations that go on during a dialogue
    scene.draw();
  }
  updateEffets(dt);
  drawEffets();
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------------ progress
const Partie = {
  done: JSON.parse(localStorage.getItem('pastorale') || '{}'),
  finir(id) { this.done[id] = true; localStorage.setItem('pastorale', JSON.stringify(this.done)); },
  reset() { this.done = {}; localStorage.removeItem('pastorale'); },
};
