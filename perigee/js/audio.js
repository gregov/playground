'use strict';
/* Perigee: sound. Engines and wind are noise shaped live; effects are short synthesised sounds; the music is a
 * playlist of tracks played quietly underneath. */

const audio = { ctx: null, on: true, engine: null, wind: null, music: null, track: -1, scene: '' };
const TRACKS = { center: ['center-1'], flight: ['flight-1', 'flight-2', 'flight-3'] };

try { audio.on = localStorage.getItem('perigee.sound') !== 'off'; } catch (e) { /* private */ }

function audioStart() {
  if (audio.ctx) { if (audio.ctx.state === 'suspended') audio.ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* older Safari */ }
  const ctx = audio.ctx = new AC();
  audio.master = ctx.createGain();
  audio.master.gain.value = audio.on ? 1 : 0;
  audio.master.connect(ctx.destination);
  const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noise.getChannelData(0);
  let b = 0;
  for (let i = 0; i < d.length; i++) { b = 0.97 * b + 0.03 * (Math.random() * 2 - 1); d[i] = b * 6; }
  audio.noise = noise;
  const loop = (freq, q) => {
    const src = ctx.createBufferSource(); src.buffer = noise; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.value = 0;
    src.connect(f); f.connect(g); g.connect(audio.master); src.start();
    return { f, g };
  };
  audio.engine = loop(320, 0.7);
  audio.wind = loop(900, 2);
}

function soundToggle() {
  audio.on = !audio.on;
  try { localStorage.setItem('perigee.sound', audio.on ? 'on' : 'off'); } catch (e) { /* private */ }
  if (audio.master) audio.master.gain.value = audio.on ? 1 : 0;
  if (audio.music) audio.music.muted = !audio.on;
  return audio.on;
}

// once a frame: the roar of the engines (muffled in vacuum) and the rush of the air
function soundFrame(v) {
  if (!audio.ctx) return;
  const t = audio.ctx.currentTime;
  let eng = 0, windK = 0, cut = 320;
  if (v && !v.dead) {
    const b = bodyOf(v);
    const p = air(b, len(v.r) - b.R).p;
    const thrust = v.thrust || 0;
    eng = Math.min(1, Math.sqrt(thrust / 400000)) * (0.25 + 0.75 * Math.min(1, p * 3 + 0.15));
    cut = 160 + 500 * Math.min(1, p * 2 + 0.2);
    windK = Math.min(0.5, (v.q || 0) / 40000);
  }
  audio.engine.g.gain.setTargetAtTime(eng * 0.6, t, 0.08);
  audio.engine.f.frequency.setTargetAtTime(cut, t, 0.1);
  audio.wind.g.gain.setTargetAtTime(windK * 0.5, t, 0.2);
}

function sound(kind) {
  const ctx = audio.ctx;
  if (!ctx || !audio.on) return;
  const t = ctx.currentTime;
  const g = ctx.createGain(); g.connect(audio.master);
  const burst = (dur, freq, gain, type) => {
    const s = ctx.createBufferSource(); s.buffer = audio.noise;
    const f = ctx.createBiquadFilter(); f.type = type || 'lowpass'; f.frequency.value = freq;
    s.connect(f); f.connect(g);
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.start(t, Math.random()); s.stop(t + dur);
  };
  const tone = (freqs, dur, type, gain) => {
    freqs.forEach((fq, i) => {
      const o = ctx.createOscillator(); o.type = type || 'sine'; o.frequency.value = fq;
      const og = ctx.createGain(); o.connect(og); og.connect(audio.master);
      const t0 = t + i * dur * 0.6;
      og.gain.setValueAtTime(0, t0); og.gain.linearRampToValueAtTime(gain || 0.15, t0 + 0.02);
      og.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      o.start(t0); o.stop(t0 + dur + 0.05);
    });
  };
  if (kind === 'stage') burst(0.35, 900, 0.9);
  else if (kind === 'dock') { burst(0.25, 300, 1.2); tone([440, 660], 0.25, 'triangle', 0.08); }
  else if (kind === 'boom') burst(2.2, 240, 2.5);
  else if (kind === 'reward') tone([523, 659, 784, 1047], 0.22, 'triangle', 0.12);
  else if (kind === 'click') tone([1200], 0.05, 'square', 0.03);
  else if (kind === 'alarm') tone([880, 660, 880], 0.18, 'square', 0.05);
}

// the music of a scene: plays its tracks in turn; files that are missing are skipped quietly
function musicScene(scene) {
  if (audio.scene === scene) return;
  audio.scene = scene;
  const list = TRACKS[scene];
  if (!list) return;
  if (!audio.music) {
    audio.music = new Audio();
    audio.music.volume = 0.35;
    audio.music.addEventListener('ended', () => nextTrack());
    audio.music.addEventListener('error', () => setTimeout(nextTrack, 500));
  }
  audio.music.muted = !audio.on;
  if (audio.list === list) return;
  audio.list = list;
  audio.track = Math.floor(Math.random() * list.length) - 1;
  nextTrack();
}
function nextTrack() {
  if (!audio.list) return;
  audio.track = (audio.track + 1) % audio.list.length;
  audio.music.src = 'music/' + audio.list[audio.track] + '.m4a';
  audio.music.play().catch(() => {});
}
