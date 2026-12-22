'use strict';
/*
 * audio: a small synthesiser on WebAudio, the browser twin of playground-native/common/audio.c.
 *
 * A note is one oscillator (or a burst of noise through a filter) with the envelope the games use: a quick
 * exponential attack to vol, then an exponential fade to silence at dur. Its pitch (or, for noise, the filter's
 * frequency) glides exponentially from f0 to f1 over dur.
 *
 * Browsers keep audio locked until the player has pressed something: the AudioContext is made (or woken) by
 * audio_unlock(), which the UI calls from its input handlers and which this file also hooks to the first key press,
 * click or touch. Until then every call here does nothing, and audio_time() is 0.
 *
 * A Note is a plain object with the C field names; a missing field means 0. audio_note({...}) fills them in.
 * Curves (pitch, volume, cut) are arrays of [seconds from the start, value]; their length is the count.
 */

const WAVE_SINE = 0, WAVE_TRIANGLE = 1, WAVE_SQUARE = 2, WAVE_SAW = 3, WAVE_NOISE = 4;
const FILTER_NONE = 0, FILTER_LOW = 1, FILTER_BAND = 2, FILTER_HIGH = 3;
const BUS_SFX = 0, BUS_TUNE = 1;

const AUDIO_MAX_VOICES = 256;
const AUDIO_MAX_GROUPS = 24;
const AUDIO_MASTER = 0.9;
const AUDIO_BUS_GAIN = [0.8, 0.2];
/* the C mixer's own levels for each wave: WebAudio's oscillators all swing to 1 */
const AUDIO_WAVE_LEVEL = [1, 1, 0.6, 0.7, 1];
const AUDIO_WAVE_TYPE = ['sine', 'triangle', 'square', 'sawtooth'];
const AUDIO_FILTER_TYPE = ['', 'lowpass', 'bandpass', 'highpass'];
const AUDIO_LO = 0.0001;

/* A note with every field there, missing ones 0, curves empty. */
function audio_note(fields) {
    const n = {
        wave: 0, f0: 0, f1: 0, dur: 0, vol: 0, at: 0, attack: 0, filter: 0, q: 0, ff: 0, t1: 0, f2: 0, hold: 0, bus: 0,
        pitch: [], volume: [], cut: [],
        vib_rate: 0, vib_rate1: 0, vib_depth: 0,
        sway: 0, sway_rate: 0, swell: 0, swell_rate: 0, flutter: 0, flutter_rate: 0, drift: 0, drift_rate: 0,
        group: 0, group2: 0,
    };
    if (fields) for (const k in fields) n[k] = fields[k];
    return n;
}

const audio_state = {
    Ctor: null,             /* the AudioContext constructor, null if there is no WebAudio */
    ctx: null,
    master: null,           /* GainNode: 0.9, or 0 muted */
    buses: [null, null],    /* GainNodes: the bus's gain, or 0 with the bus off */
    track_bus: null,        /* the recorded piece goes out on the music bus's switch, without its gain */
    noise: null,            /* a few seconds of white noise, looped by each noise note */
    muted: false,
    paused: false,
    bus_on: [1, 1],
    voices: [],             /* the sounds playing or to come: { end, groups }, to keep to AUDIO_MAX_VOICES */
    recent: [],             /* notes started lately: [key, start], to hear the same one only once */
    groups: [],             /* 1..AUDIO_MAX_GROUPS */
    clips: [],              /* every clip asked for by audio_load, decoded once there is a context */
    track: null,            /* the recorded piece playing: { clip, src, gain, stopping } */
    warned: false,
    listening: false,
};

/* a promise whose failure is of no interest (the context gone, say) */
function audio_quiet(p) {
    if (p && p.catch) p.catch(function () {});
}

function audio_warn(what) {
    if (audio_state.warned) return;
    audio_state.warned = true;
    console.warn('audio: ' + what);
}

/* 0 if there is no sound: everything else then does nothing. Hooks the first key press, click or touch. */
function audio_init() {
    const g = typeof globalThis !== 'undefined' ? globalThis : {};
    audio_state.Ctor = g.AudioContext || g.webkitAudioContext || null;
    if (!audio_state.Ctor) {
        audio_warn('no WebAudio in this browser: the game is silent');
        return 0;
    }
    if (!audio_state.listening && typeof g.addEventListener === 'function') {
        audio_state.listening = true;
        for (const type of ['keydown', 'pointerdown', 'pointerup', 'mousedown', 'touchend', 'click'])
            g.addEventListener(type, audio_unlock, true);
    }
    return 1;
}

function audio_stop_listening() {
    const g = globalThis;
    if (!audio_state.listening || typeof g.removeEventListener !== 'function') return;
    audio_state.listening = false;
    for (const type of ['keydown', 'pointerdown', 'pointerup', 'mousedown', 'touchend', 'click'])
        g.removeEventListener(type, audio_unlock, true);
}

/* Call from a key press, click, touch or gamepad press: makes the context the first time, and wakes it after that. */
function audio_unlock() {
    if (!audio_state.Ctor) return;
    try {
        if (!audio_state.ctx) {
            audio_open();
            if (audio_state.paused) audio_quiet(audio_state.ctx.suspend());
        }
        const ctx = audio_state.ctx;
        if (ctx.state !== 'running' && !audio_state.paused) {
            const p = ctx.resume();
            if (p && p.then) p.then(function () { if (ctx.state === 'running') audio_stop_listening(); }, function () {});
        } else if (ctx.state === 'running') {
            audio_stop_listening();
        }
    } catch (e) {
        audio_state.ctx = null;
        audio_state.Ctor = null;
        audio_warn('cannot start WebAudio, the game is silent (' + e + ')');
    }
}

function audio_open() {
    const ctx = new audio_state.Ctor();
    audio_state.ctx = ctx;
    audio_state.master = ctx.createGain();
    audio_state.master.gain.value = audio_state.muted ? 0 : AUDIO_MASTER;
    audio_state.master.connect(ctx.destination);
    for (let b = 0; b < 2; b++) {
        audio_state.buses[b] = ctx.createGain();
        audio_state.buses[b].gain.value = AUDIO_BUS_GAIN[b] * audio_state.bus_on[b];
        audio_state.buses[b].connect(audio_state.master);
    }
    audio_state.track_bus = ctx.createGain();
    audio_state.track_bus.gain.value = audio_state.bus_on[BUS_TUNE];
    audio_state.track_bus.connect(audio_state.master);
    /* four seconds: long enough that a loop of it is not heard repeating */
    const buf = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const s = buf.getChannelData(0);
    for (let i = 0; i < s.length; i++) s[i] = Math.random() * 2 - 1;
    audio_state.noise = buf;
    for (const clip of audio_state.clips) audio_decode(clip);
}

/* true once there is a context: before it, nothing is heard and the clock stands at 0 */
function audio_ready() {
    return audio_state.ctx !== null;
}

function audio_time() {
    return audio_state.ctx ? audio_state.ctx.currentTime : 0;
}

/* ------------------------------------------------------------------ scheduling a note's parameters */

/* A curve put on a parameter: gliding (exponentially) between its points, or in straight lines. */
function audio_curve(param, start, points, glide, scale) {
    const v0 = points[0][1] * scale;
    param.setValueAtTime(glide ? Math.max(AUDIO_LO, v0) : v0, start);
    if (points[0][0] > 0) param.setValueAtTime(glide ? Math.max(AUDIO_LO, v0) : v0, start + points[0][0]);
    for (let i = 1; i < points.length; i++) {
        const v = points[i][1] * scale, t = start + points[i][0];
        if (glide) param.exponentialRampToValueAtTime(Math.max(AUDIO_LO, v), t);
        else param.linearRampToValueAtTime(v, t);
    }
}

/* the pitch (no vibrato, no drift): a curve, a rise then a glide, or a glide from f0 to f1 */
function audio_pitch(param, n, start, low) {
    const f = function (x) { return Math.max(low, x); };
    if (n.pitch.length) {
        audio_curve(param, start, n.pitch, true, 1);
        return;
    }
    param.setValueAtTime(f(n.f0), start);
    if (n.t1 > 0) {
        param.linearRampToValueAtTime(f(n.f1), start + n.t1);
        const end = n.dur - 0.02;
        if (end > n.t1) param.exponentialRampToValueAtTime(f(n.f2), start + end);
        else param.setValueAtTime(f(n.f2), start + n.t1);
        return;
    }
    if (n.f1 === n.f0 || n.dur <= 0) return;
    param.exponentialRampToValueAtTime(f(n.f1), start + n.dur);
}

/* the volume: a curve, or up to vol, held, then faded to silence at dur; k is the wave's level */
function audio_envelope(param, n, start, k) {
    if (n.volume.length) {
        audio_curve(param, start, n.volume, false, k);
        return;
    }
    const att = n.attack > 0 ? n.attack : 0.012, lo = AUDIO_LO * k, vol = Math.max(n.vol * k, lo);
    param.setValueAtTime(lo, start);
    param.exponentialRampToValueAtTime(vol, start + att);
    const from = n.hold > att ? n.hold : att;
    if (n.dur <= from) return;      /* held to the end: there is no fade to divide by */
    param.setValueAtTime(vol, start + from);
    param.exponentialRampToValueAtTime(lo, start + n.dur);
}

/* A slow oscillator adding depth * wave(rate t) to a parameter, from start. */
function audio_lfo(param, start, rate, depth, type, sources) {
    const ctx = audio_state.ctx;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = rate;
    const amount = ctx.createGain();
    amount.gain.value = depth;
    osc.connect(amount);
    amount.connect(param);
    osc.start(start);
    sources.push(osc);
    return osc;
}

/* a gain of 1 moved by an lfo: the volume multiplied by 1 + depth * wave */
function audio_modulate(node, start, rate, depth, type, sources) {
    const g = audio_state.ctx.createGain();
    g.gain.value = 1;
    audio_lfo(g.gain, start, rate, depth, type, sources);
    node.connect(g);
    return g;
}

/* a gain at the group's level: 0 of its own, plus the group's ConstantSource */
function audio_through_group(node, group) {
    const g = audio_state.ctx.createGain();
    g.gain.value = 0;
    group.level.connect(g.gain);
    node.connect(g);
    return g;
}

/* The same note asked for again within a few milliseconds of itself (ten hits landing in one frame, say) is heard
 * once: stacked, it would only be louder, cost as many voices, and clip. */
function audio_already_starting(n, start) {
    const key = JSON.stringify(n, function (k, v) { return k === 'at' ? 0 : v; });
    const now = audio_state.ctx.currentTime;
    audio_state.recent = audio_state.recent.filter(function (r) { return r[1] > now - 0.1; });
    for (const r of audio_state.recent)
        if (r[0] === key && Math.abs(r[1] - start) <= 0.005) return true;
    audio_state.recent.push([key, start]);
    return false;
}

function audio_group_ok(id) {
    return id >= 0 && id <= AUDIO_MAX_GROUPS && Number.isInteger(id) && (!id || audio_group_live(id));
}

function audio_group_live(id) {
    return audio_group_alive(audio_state.groups[id]);
}

function audio_group_alive(g) {
    return !!g && g.live && !(g.dropping && audio_state.ctx.currentTime >= g.free_at);
}

/* the sounds still playing, or still to come: over at their end, or with a group of theirs let go */
function audio_voices() {
    const now = audio_state.ctx.currentTime;
    audio_state.voices = audio_state.voices.filter(function (v) {
        return v.end > now && v.groups.every(audio_group_alive);
    });
    return audio_state.voices.length;
}

function audio_add_voice(src, loop) {
    const ctx = audio_state.ctx;
    if (audio_voices() >= AUDIO_MAX_VOICES) return;
    const n = audio_note(src);
    const start = n.at > 0 ? n.at : ctx.currentTime + 0.01;
    if (!loop && audio_already_starting(n, start)) return;
    const sources = [];
    const k = AUDIO_WAVE_LEVEL[n.wave] || 1;
    let head;
    if (n.wave === WAVE_NOISE) {
        head = ctx.createBufferSource();
        head.buffer = audio_state.noise;
        head.loop = true;
    } else {
        head = ctx.createOscillator();
        head.type = AUDIO_WAVE_TYPE[n.wave] || 'sine';
        audio_pitch(head.frequency, n, start, AUDIO_LO);
        if (n.vib_depth) {
            const lfo = audio_lfo(head.frequency, start, n.vib_rate, n.vib_depth, 'sine', sources);
            if (n.dur > 0) {
                lfo.frequency.setValueAtTime(n.vib_rate, start);
                lfo.frequency.linearRampToValueAtTime(n.vib_rate1, start + n.dur);
            } else lfo.frequency.value = n.vib_rate1;
        }
        if (n.drift) audio_lfo(head.frequency, start, n.drift_rate, n.drift, 'sine', sources);
    }
    sources.unshift(head);
    let out = head;
    if (n.filter) {
        const bq = ctx.createBiquadFilter();
        bq.type = AUDIO_FILTER_TYPE[n.filter] || 'lowpass';
        const q = n.q > 0 ? n.q : 0.8;
        /* the C filter takes Q as a ratio; WebAudio's lowpass and highpass take it in dB */
        bq.Q.value = n.filter === FILTER_BAND ? q : 20 * Math.log10(q);
        if (n.cut.length) audio_curve(bq.frequency, start, n.cut, true, 1);
        else if (n.sway) {
            bq.frequency.value = n.ff;
            audio_lfo(bq.frequency, start, n.sway_rate, n.sway, 'sine', sources);
        } else if (n.ff) bq.frequency.value = n.ff;
        else audio_pitch(bq.frequency, n, start, 10);
        out.connect(bq);
        out = bq;
    }
    const env = ctx.createGain();
    env.gain.value = 0;     /* silent until its envelope starts: a new gain would let a click out */
    if (loop) env.gain.setValueAtTime(n.vol * k, start);
    else audio_envelope(env.gain, n, start, k);
    out.connect(env);
    out = env;
    if (n.swell) out = audio_modulate(out, start, n.swell_rate, n.swell, 'sine', sources);
    if (n.flutter) out = audio_modulate(out, start, n.flutter_rate, n.flutter, 'triangle', sources);
    let end = loop ? Infinity : start + n.dur + 0.03;
    const joined = [];      /* [group, the gain it feeds] */
    for (const id of [n.group, n.group2]) {
        if (!id) continue;
        const g = audio_state.groups[id];
        out = audio_through_group(out, g);
        joined.push([g, out]);
        for (const s of sources) g.sources.add(s);
        if (g.dropping) end = Math.min(end, g.free_at);
    }
    out.connect(audio_state.buses[n.bus === BUS_TUNE ? BUS_TUNE : BUS_SFX]);
    audio_state.voices.push({ end: end, groups: joined.map(function (j) { return j[0]; }) });
    head.onended = function () {
        for (const j of joined) {
            for (const s of sources) j[0].sources.delete(s);
            try { j[0].level.disconnect(j[1].gain); } catch (e) { /* the group is gone already */ }
        }
        out.disconnect();
    };
    if (n.wave === WAVE_NOISE) head.start(start, Math.random() * 3);
    else head.start(start);
    if (end !== Infinity) for (const s of sources) s.stop(end);
}

function audio_play(n) {
    if (!audio_state.ctx || !n) return;
    const g1 = n.group || 0, g2 = n.group2 || 0;
    if (!audio_group_ok(g1) || !audio_group_ok(g2)) return;
    try {
        audio_add_voice(n, false);
    } catch (e) {
        audio_warn('a note failed (' + e + ')');
    }
}

/* a sound that never stops: n.group must be a live group, not being let go */
function audio_loop(n) {
    if (!audio_state.ctx || !n) return;
    const id = n.group || 0;
    if (id < 1 || id > AUDIO_MAX_GROUPS || !audio_group_live(id) || audio_state.groups[id].dropping) return;
    if ((n.group2 || 0) && !audio_group_ok(n.group2)) return;
    try {
        audio_add_voice(n, true);
    } catch (e) {
        audio_warn('a loop failed (' + e + ')');
    }
}

/* ------------------------------------------------------------------ groups */

/* a group's level is a ConstantSource, fed into a gain on every sound of the group */
function audio_group(level) {
    if (!audio_state.ctx) return 0;
    const ctx = audio_state.ctx;
    for (let i = 1; i <= AUDIO_MAX_GROUPS; i++) {
        if (audio_group_live(i)) continue;
        const old = audio_state.groups[i];
        if (old) audio_group_free(old);
        try {
            const src = ctx.createConstantSource();
            src.offset.value = level;
            src.start();
            audio_state.groups[i] = { live: true, dropping: false, free_at: 0, target: level, level: src, sources: new Set() };
            return i;
        } catch (e) {
            audio_warn('no groups (' + e + ')');
            return 0;
        }
    }
    return 0;
}

function audio_group_free(g) {
    g.live = false;
    for (const s of g.sources) try { s.stop(); } catch (e) { /* already stopped */ }
    g.sources.clear();
    try { g.level.stop(); g.level.disconnect(); } catch (e) { /* already stopped */ }
}

/* glides there, tau seconds a step of 63% */
function audio_group_level(id, level, tau) {
    if (!audio_state.ctx || id < 1 || id > AUDIO_MAX_GROUPS || !audio_group_live(id)) return;
    const g = audio_state.groups[id];
    if (g.dropping) return;
    g.target = level;
    g.level.offset.setTargetAtTime(level, audio_state.ctx.currentTime, Math.max(tau, 0.001));
}

/* fades out, then its sounds stop and the group is free */
function audio_group_drop(id, tau) {
    if (!audio_state.ctx || id < 1 || id > AUDIO_MAX_GROUPS || !audio_group_live(id)) return;
    const g = audio_state.groups[id], now = audio_state.ctx.currentTime;
    tau = Math.max(tau, 0.001);
    const free_at = now + tau * Math.log(Math.max(g.target, 1) / AUDIO_LO);
    if (g.dropping && g.free_at <= free_at) return;
    g.dropping = true;
    g.free_at = free_at;
    g.target = 0;
    g.level.offset.cancelScheduledValues(now);
    g.level.offset.setTargetAtTime(0, now, tau);
    for (const s of g.sources) try { s.stop(free_at); } catch (e) { /* already stopped */ }
}

/* ------------------------------------------------------------------ switches */

/* everything stands still, music where it was, until it goes on */
function audio_pause(on) {
    audio_state.paused = !!on;
    const ctx = audio_state.ctx;
    if (!ctx) return;
    try {
        audio_quiet(on ? ctx.suspend() : ctx.resume());
    } catch (e) { /* the context is gone: nothing to stop */ }
}

function audio_mute(muted) {
    audio_state.muted = !!muted;
    if (audio_state.ctx) audio_state.master.gain.setTargetAtTime(muted ? 0 : AUDIO_MASTER, audio_state.ctx.currentTime, 0.01);
}

/* silence one bus (the music, say) */
function audio_bus(bus, on) {
    const b = bus & 1;
    audio_state.bus_on[b] = on ? 1 : 0;
    if (!audio_state.ctx) return;
    const now = audio_state.ctx.currentTime;
    audio_state.buses[b].gain.setTargetAtTime(AUDIO_BUS_GAIN[b] * audio_state.bus_on[b], now, 0.01);
    if (b === BUS_TUNE) audio_state.track_bus.gain.setTargetAtTime(audio_state.bus_on[b], now, 0.01);
}

/* ------------------------------------------------------------------ a recorded piece */

/* A clip: fetched now, decoded once there is a context. clip.buffer is set when it is ready, clip.failed if not. */
function audio_load(url) {
    const clip = { url: url, bytes: null, buffer: null, failed: false, decoding: false };
    audio_state.clips.push(clip);
    if (!audio_state.Ctor || typeof fetch !== 'function') {
        clip.failed = true;
        return clip;
    }
    fetch(url).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.arrayBuffer();
    }).then(function (bytes) {
        clip.bytes = bytes;
        if (audio_state.ctx) audio_decode(clip);
    }).catch(function (e) {
        audio_clip_failed(clip, e);
    });
    return clip;
}

function audio_clip_failed(clip, e) {
    clip.failed = true;
    clip.bytes = null;
    if (audio_state.track && audio_state.track.clip === clip) audio_state.track = null;
    audio_warn('cannot load ' + clip.url + ' (' + e + ')');
}

function audio_decode(clip) {
    if (!clip.bytes || clip.decoding || clip.buffer || clip.failed) return;
    clip.decoding = true;
    const done = function (buffer) {
        clip.buffer = buffer;
        clip.bytes = null;
        const t = audio_state.track;
        if (t && t.clip === clip && !t.src && !t.stopping) audio_track_start(t);
    };
    const fail = function (e) { audio_clip_failed(clip, e || 'cannot decode'); };
    try {
        const p = audio_state.ctx.decodeAudioData(clip.bytes, done, fail);
        if (p && p.catch) p.catch(function () {});
    } catch (e) {
        fail(e);
    }
}

function audio_track_start(t) {
    const ctx = audio_state.ctx;
    try {
        const src = ctx.createBufferSource();
        src.buffer = t.clip.buffer;
        src.loop = t.loop;
        const gain = ctx.createGain();
        const now = ctx.currentTime;
        gain.gain.value = t.fade_in > 0 ? 0 : t.level;
        if (t.fade_in > 0) gain.gain.setTargetAtTime(t.level, now, t.fade_in);
        src.connect(gain);
        gain.connect(audio_state.track_bus);
        src.onended = function () {
            gain.disconnect();
            if (audio_state.track === t) audio_state.track = null;
        };
        src.start(now);
        t.src = src;
        t.gain = gain;
    } catch (e) {
        audio_clip_failed(t.clip, e);
    }
}

/* Plays a clip from audio_load on the music bus, one at a time; it starts once decoded, if still wanted.
 * fade_in: seconds to come up to level (a time constant, as in the C); a fade to 0 stops it. */
function audio_track(clip, loop, level, fade_in) {
    if (!audio_state.ctx) return;
    if (audio_state.track && audio_state.track.src) {
        try { audio_state.track.src.stop(); } catch (e) { /* already stopped */ }
    }
    audio_state.track = null;
    if (!clip || clip.failed) return;
    const t = { clip: clip, loop: !!loop, level: level, fade_in: fade_in, src: null, gain: null, stopping: false };
    audio_state.track = t;
    if (clip.buffer) audio_track_start(t);
    else audio_decode(clip);
}

function audio_track_fade(level, seconds) {
    const t = audio_state.track;
    if (!audio_state.ctx || !t) return;
    const now = audio_state.ctx.currentTime, tau = Math.max(seconds, 0.001);
    t.level = level;
    t.stopping = level <= 0;
    if (!t.src) {
        if (t.stopping) audio_state.track = null;     /* not started yet: it never will */
        return;
    }
    t.gain.gain.cancelScheduledValues(now);
    t.gain.gain.setTargetAtTime(level, now, tau);
    if (t.stopping) {
        t.src.stop(now + tau * Math.log(1 / AUDIO_LO));
        audio_state.track = null;
    }
}

/* the clip playing (or waiting to be decoded to play), not fading out; null: any */
function audio_track_playing(clip) {
    const t = audio_state.track;
    if (!audio_state.ctx || !t) return 0;
    return t.clip.failed || t.stopping || (clip && t.clip !== clip) ? 0 : 1;
}
