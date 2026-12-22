'use strict';
/* Signal Decay: sound. The title plays a recorded piece (art/title.m4a); everything else is synthesised on audio.js.
 * Most effects are Area 1207's: the footsteps on metal, the carbine, the beam's crack, the blast, the alarm, the
 * hatch, the hits and the deaths. The music in the game is this game's own: a slow theme for the ship in D minor and
 * a pulse for the missions that grows more urgent once a vault is open, played by a small step sequencer.
 *
 * API: sound_init(), sfx(SFX_*), music_play(MUSIC_*), music_intensity(0..1), music_duck(), sound_tick() every frame,
 * sound_toggle() for Select, returning what to show. Needs audio.js loaded first. */

const SFX_CLICK = 0, SFX_BACK = 1, SFX_NO = 2, SFX_STEP = 3, SFX_SHOT = 4, SFX_CUTTER = 5, SFX_BLAST = 6,
    SFX_ICE = 7, SFX_WELD = 8, SFX_HEAL = 9, SFX_ALARM = 10, SFX_TURN = 11, SFX_REPAIR = 12, SFX_WIN = 13,
    SFX_LOSE = 14, SFX_ENEMY_SHOT = 15, SFX_HEAVY_SHOT = 16, SFX_CREW_DOWN = 17, SFX_DRONE_DOWN = 18, SFX_HIT = 19,
    SFX_HIT_HARD = 20, SFX_DOOR = 21, SFX_HATCH = 22, SFX_SCAN = 23, SFX_IGNITE = 24, SFX_METEOR = 25, SFX_VENT = 26,
    SFX_COUNT = 27;
const MUSIC_OFF = 0, MUSIC_TITLE = 1, MUSIC_SHIP = 2, MUSIC_BATTLE = 3, MUSIC_WIN = 4, MUSIC_LOSE = 5;

const SFX_GAIN = 0.7;
const TUNE_GAIN = 5.5;      /* the music bus is mixed at 0.2 */
const SOUND_KEY = 'signal-decay.sound';     /* localStorage: 'all', 'sfx' or 'none' */

const sound_state = {
    ok: false,
    sfx_on: true,
    music_on: true,
    started: false,         /* the music has been started on a live context */
    title: null,            /* the title piece's clip */
    steps: 0,
    seed: 0x2545f491,
    /* the music */
    piece: MUSIC_OFF,
    group: 0,
    step: 0,
    next_at: 0,
    step_len: 0,
    intensity: 0,
    duck_until: 0,
    warned: false,
};

function sound_hz(midi) { return 440 * Math.pow(2, (midi - 69) / 12); }

/* chance for what the sounds vary by: never the game's dice */
function sound_rnd01() {
    let s = sound_state.seed;
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    sound_state.seed = s >>> 0;
    return (sound_state.seed >>> 8) / 16777216;
}

/* sound never stops the game */
function sound_failed(e) {
    if (sound_state.warned) return;
    sound_state.warned = true;
    console.warn('sound: ' + e);
}

/* ------------------------------------------------------------------ the instrument (as area/sound.c) */
function fx_note(wave, delay, vol) {
    return audio_note({ wave: wave, at: audio_time() + 0.01 + (delay > 0 ? delay : 0), bus: BUS_SFX, vol: vol * SFX_GAIN });
}

function sound_tone(wave, from, to, len, vol, delay) {
    if (!sound_state.ok || !sound_state.sfx_on) return;
    const n = fx_note(wave, delay, vol);
    n.f0 = from;
    n.f1 = to < 1 ? 1 : to;
    n.dur = len;
    n.attack = 0.008;
    audio_play(n);
}

function sound_noise(filter, from, to, len, vol, delay, q) {
    if (!sound_state.ok || !sound_state.sfx_on) return;
    const n = fx_note(WAVE_NOISE, delay, vol);
    n.filter = filter;
    n.q = q;
    n.f0 = from;
    n.f1 = to < 1 ? 1 : to;
    n.dur = len;
    n.attack = 0.006;
    audio_play(n);
}

function sound_shaped(wave, pitch, volume, delay, lowpass) {
    if (!sound_state.ok || !sound_state.sfx_on) return;
    const n = fx_note(wave, delay, 1);
    n.pitch = pitch;
    n.volume = volume.map(function (p) { return [p[0], p[1] * n.vol]; });
    n.dur = Math.max(pitch[pitch.length - 1][0], volume[volume.length - 1][0]);
    if (lowpass > 0) { n.filter = FILTER_LOW; n.ff = lowpass; n.q = 0.7; }
    audio_play(n);
}

/* ------------------------------------------------------------------ the effects */
function sfx(which) {
    try {
        sfx_play(which);
    } catch (e) {
        sound_failed(e);
    }
}

function sfx_play(which) {
    switch (which) {
    case SFX_CLICK: sound_tone(WAVE_SQUARE, 660, 520, 0.05, 0.05, 0); break;                       /* area: click */
    case SFX_BACK: sound_tone(WAVE_SQUARE, 520, 400, 0.06, 0.05, 0); break;
    case SFX_NO: sound_tone(WAVE_SAW, 140, 90, 0.18, 0.09, 0); break;                              /* area: deny */
    case SFX_STEP:                                                                           /* area: a step on metal */
        for (let i = 0; i < 3; i++) {
            const alt = sound_state.steps++ % 2 === 0 ? 1 : 0.86;
            sound_tone(WAVE_TRIANGLE, 420 * alt, 380, 0.09, 0.07, i * 0.16);
            sound_noise(FILTER_HIGH, 2600, 1800, 0.04, 0.07, i * 0.16, 1);
        }
        break;
    case SFX_SHOT:                                                                           /* area: the carbine */
        sound_noise(FILTER_LOW, 3200, 500, 0.13, 0.5, 0, 1);
        sound_tone(WAVE_SQUARE, 190, 55, 0.1, 0.14, 0);
        break;
    case SFX_CUTTER:                                                                         /* area: the beamer */
        sound_tone(WAVE_SINE, 520, 1900, 0.06, 0.09, 0);
        sound_tone(WAVE_SQUARE, 1500, 420, 0.14, 0.06, 0.05);
        sound_noise(FILTER_HIGH, 6000, 2600, 0.06, 0.16, 0.05, 1);
        sound_tone(WAVE_SAW, 220, 900, 0.3, 0.06, 0.08);
        break;
    case SFX_ENEMY_SHOT:                                                                     /* area: the needler */
        sound_tone(WAVE_SAW, 2100, 700, 0.08, 0.07, 0);
        sound_noise(FILTER_HIGH, 5200, 3000, 0.05, 0.1, 0, 1);
        break;
    case SFX_HEAVY_SHOT:                                                                     /* area: the heavy gun */
        sound_noise(FILTER_LOW, 2200, 180, 0.32, 0.75, 0, 1);
        sound_tone(WAVE_SQUARE, 110, 38, 0.22, 0.2, 0);
        break;
    case SFX_BLAST:                                                                          /* area: blast */
        music_duck();
        sound_noise(FILTER_LOW, 5000, 200, 0.7, 0.75, 0, 1);
        sound_tone(WAVE_SINE, 120, 32, 0.6, 0.5, 0);
        sound_tone(WAVE_SQUARE, 70, 30, 0.3, 0.12, 0);
        sound_noise(FILTER_BAND, 2400, 600, 0.5, 0.18, 0.08, 1.5);
        break;
    case SFX_ICE:
        sound_noise(FILTER_HIGH, 6000, 2500, 0.4, 0.16, 0, 1.2);
        sound_tone(WAVE_TRIANGLE, 1800, 2400, 0.2, 0.05, 0.05);
        break;
    case SFX_WELD: sound_noise(FILTER_BAND, 5000, 3000, 0.4, 0.14, 0, 1.2); break;
    case SFX_HEAL:
        sound_tone(WAVE_SINE, 660, 990, 0.2, 0.1, 0);
        sound_tone(WAVE_SINE, 990, 1320, 0.2, 0.08, 0.1);
        break;
    case SFX_ALARM:                                                                          /* area: alarm */
        for (let r = 0; r < 2; r++) {
            const at = r * 0.8;
            sound_shaped(WAVE_SAW, [[0, 200], [0.45, 400], [0.68, 400]], [[0, 0], [0.03, 0.06], [0.6, 0.06], [0.68, 0]], at, 1600);
            sound_shaped(WAVE_SQUARE, [[0, 201.5], [0.45, 403], [0.68, 403]], [[0, 0], [0.03, 0.035], [0.6, 0.035], [0.68, 0]], at, 1600);
        }
        break;
    case SFX_TURN:                                                                           /* area: end of turn */
        sound_tone(WAVE_SQUARE, 330, 330, 0.09, 0.05, 0);
        sound_tone(WAVE_SQUARE, 247, 247, 0.09, 0.05, 0.1);
        sound_tone(WAVE_SQUARE, 392, 392, 0.16, 0.05, 0.2);
        break;
    case SFX_REPAIR:                                                                         /* area: reload */
        sound_noise(FILTER_BAND, 2600, 1800, 0.05, 0.25, 0, 4);
        sound_noise(FILTER_BAND, 1900, 1400, 0.06, 0.3, 0.16, 4);
        sound_tone(WAVE_SQUARE, 420, 300, 0.04, 0.05, 0.18);
        break;
    case SFX_WIN: {                                                                          /* area: objective */
        const F = [523, 659, 784];
        for (let i = 0; i < 3; i++) sound_tone(WAVE_TRIANGLE, F[i], F[i], 0.22, 0.1, i * 0.11);
        break;
    }
    case SFX_LOSE:
    case SFX_CREW_DOWN: {                                                                    /* area: one of ours dies */
        const F = [330, 247, 185];
        for (let i = 0; i < 3; i++) sound_tone(WAVE_TRIANGLE, F[i], F[i] * 0.94, 0.3, 0.1, i * 0.16);
        break;
    }
    case SFX_DRONE_DOWN:                                                                     /* area: one of theirs dies */
        sound_tone(WAVE_SAW, 520, 70, 0.5, 0.08, 0);
        sound_noise(FILTER_BAND, 1600, 300, 0.4, 0.1, 0, 3);
        break;
    case SFX_HIT:                                                                            /* area: impact on a body */
        sound_noise(FILTER_LOW, 700, 180, 0.12, 0.3, 0, 1);
        sound_tone(WAVE_SINE, 110, 60, 0.1, 0.18, 0);
        break;
    case SFX_HIT_HARD: sound_noise(FILTER_BAND, 2400, 1200, 0.05, 0.12, 0, 4); break;            /* area: impact on metal */
    case SFX_DOOR:                                                                           /* area: a door */
        sound_noise(FILTER_BAND, 300, 900, 0.2, 0.12, 0, 5);
        sound_tone(WAVE_SINE, 120, 70, 0.08, 0.22, 0.16);
        break;
    case SFX_HATCH:                                                                          /* area: a hatch */
        sound_tone(WAVE_SAW, 110, 320, 0.32, 0.05, 0);
        sound_noise(FILTER_BAND, 800, 2400, 0.32, 0.1, 0, 4);
        sound_tone(WAVE_SINE, 70, 50, 0.12, 0.2, 0.3);
        break;
    case SFX_SCAN:                                                                           /* area: the motion sensor */
        sound_shaped(WAVE_SINE, [[0, 420], [0.3, 1250]], [[0, 0], [0.04, 0.05], [0.3, 0.05], [0.36, 0]], 0, 0);
        sound_noise(FILTER_BAND, 600, 3000, 0.32, 0.05, 0, 3);
        for (let i = 0; i < 3; i++) sound_tone(WAVE_SINE, 1760, 1760, 0.06, 0.09, 0.5 + i * 0.12);
        break;
    case SFX_IGNITE:                                                                         /* area: ignite */
        sound_noise(FILTER_LOW, 180, 1500, 0.3, 0.3, 0, 1);
        sound_tone(WAVE_SINE, 95, 42, 0.45, 0.3, 0.04);
        break;
    case SFX_METEOR:
        for (let i = 0; i < 4; i++) sound_noise(FILTER_BAND, 3000 + 800 * sound_rnd01(), 900, 0.08, 0.2, 0.25 + i * 0.07 + 0.03 * sound_rnd01(), 3);
        sound_noise(FILTER_LOW, 1500, 150, 0.4, 0.4, 0.55, 1);
        break;
    case SFX_VENT:
        sound_noise(FILTER_BAND, 400, 2600, 0.9, 0.22, 0, 0.8);
        sound_noise(FILTER_HIGH, 3000, 6000, 0.9, 0.08, 0.1, 1);
        break;
    }
}

/* ------------------------------------------------------------------ the music: a step sequencer */
function m_note(wave, midi, at, dur, vol, attack, lowpass) {
    const n = audio_note({ wave: wave, f0: sound_hz(midi), f1: sound_hz(midi), at: at, dur: dur, vol: vol * TUNE_GAIN, attack: attack,
        bus: BUS_TUNE, group: sound_state.group });
    if (lowpass > 0) { n.filter = FILTER_LOW; n.ff = lowpass; n.q = 0.8; }
    audio_play(n);
}

/* a held note: up over attack, held, then let go over the last part */
function m_pad(wave, midi, at, dur, vol, lowpass) {
    const n = audio_note({ wave: wave, f0: sound_hz(midi), f1: sound_hz(midi), at: at, dur: dur, vol: vol * TUNE_GAIN,
        attack: dur * 0.25, hold: dur * 0.55, bus: BUS_TUNE, group: sound_state.group,
        drift: sound_hz(midi) * 0.004, drift_rate: 0.3 + sound_rnd01() * 0.3 });
    if (lowpass > 0) { n.filter = FILTER_LOW; n.ff = lowpass; n.q = 0.7; }
    audio_play(n);
}

function m_noise(filter, from, to, at, dur, vol, q) {
    audio_play(audio_note({ wave: WAVE_NOISE, f0: from, f1: to, at: at, dur: dur, vol: vol * TUNE_GAIN, attack: 0.004,
        filter: filter, q: q, bus: BUS_TUNE, group: sound_state.group }));
}

/* "Drift", for the ship: 8 bars in D minor, Dm - Bb - F - A, two bars each; the tune comes in every other time round */
const DRIFT_ROOT = [38, 34, 41, 33];
const DRIFT_TONES = [[62, 65, 69, 76], [62, 65, 70, 74], [60, 65, 69, 72], [61, 64, 69, 76]];
const DRIFT_TUNE = [    /* step (16ths), note, length */
    [0, 69, 8], [8, 72, 4], [12, 74, 4], [16, 72, 12], [28, 69, 4],
    [32, 70, 8], [40, 74, 4], [44, 77, 4], [48, 76, 12], [60, 74, 4],
    [64, 72, 8], [72, 69, 4], [76, 72, 4], [80, 77, 8], [88, 76, 8],
    [96, 76, 6], [102, 73, 2], [104, 69, 8], [112, 73, 8], [120, 76, 8],
];
const DRIFT_ARP = [0, 1, 2, 3, 2, 1, 2, 3];

function drift_step(s, at) {
    const in_loop = s % 128, chord = Math.floor(in_loop / 32), loop = Math.floor(s / 128);
    const len = sound_state.step_len;
    if (in_loop % 32 === 0) {
        for (let i = 0; i < 3; i++) m_pad(WAVE_TRIANGLE, DRIFT_TONES[chord][i], at, len * 32, 0.035, 1400);
        m_pad(WAVE_SAW, DRIFT_ROOT[chord] + 12, at, len * 32, 0.02, 500);
    }
    if (in_loop % 16 === 0) m_note(WAVE_SINE, DRIFT_ROOT[chord], at, len * 12, 0.11, 0.05, 0);
    if (in_loop % 16 === 10) m_note(WAVE_SINE, DRIFT_ROOT[chord] + 7, at, len * 5, 0.07, 0.03, 0);
    /* the arpeggio, sparse the first time round, then fuller, with an echo */
    if (in_loop % 2 === 0) {
        const i = (in_loop / 2) % 8;
        const play = loop % 2 ? i !== 3 && i !== 7 : i % 2 === 0;
        if (play) {
            const m = DRIFT_TONES[chord][DRIFT_ARP[i]] + 12;
            m_note(WAVE_SINE, m, at, len * 3, 0.035, 0.01, 0);
            m_note(WAVE_SINE, m, at + len * 3, len * 3, 0.015, 0.01, 0);
        }
    }
    if (loop % 2 === 1)
        for (const t of DRIFT_TUNE)
            if (t[0] === in_loop) {
                const n = audio_note({ wave: WAVE_TRIANGLE, f0: sound_hz(t[1]), f1: sound_hz(t[1]), at: at, dur: len * t[2],
                    vol: 0.05 * TUNE_GAIN, attack: 0.05, vib_rate: 5, vib_rate1: 5, vib_depth: 2,
                    filter: FILTER_LOW, ff: 2600, q: 0.7, bus: BUS_TUNE, group: sound_state.group });
                audio_play(n);
                n.at += len * 3;
                n.vol *= 0.35;
                audio_play(n);
            }
}

/* "Pressure", for the missions: 4 bars of a low ostinato in D, Phrygian; drums and stabs join as the danger grows */
const PRESSURE_BASS = [
    [38, -1, 38, -1, 38, 39, -1, 38, -1, 38, -1, 41, 40, -1, 36, -1],
    [38, -1, 38, -1, 38, 39, -1, 38, -1, 38, -1, 41, 43, -1, 41, -1],
    [38, -1, 38, -1, 38, 39, -1, 38, -1, 38, -1, 41, 40, -1, 36, -1],
    [38, -1, 38, -1, 38, 39, -1, 38, -1, 39, -1, 38, 34, -1, 36, -1],
];

function pressure_step(s, at) {
    const in_loop = s % 64, beat = in_loop % 16, bar = Math.floor(in_loop / 16);
    const len = sound_state.step_len, hot = sound_state.intensity;
    if (in_loop === 0) {
        m_pad(WAVE_SAW, 50, at, len * 64, 0.025, 700);
        m_pad(WAVE_SAW, 57, at, len * 64, 0.02, 700);
        if (hot > 0.5) m_pad(WAVE_TRIANGLE, 63, at, len * 64, 0.02, 1500);    /* the flat second on top: unease */
    }
    const b = PRESSURE_BASS[bar][beat];
    if (b >= 0) m_note(WAVE_SQUARE, b, at, len * 0.9, 0.09, 0.005, 380 + 700 * hot);
    if (beat === 0 || beat === 8 || (hot > 0.5 && (beat === 6 || beat === 14)))
        audio_play(audio_note({ wave: WAVE_SINE, f0: 110, f1: 38, at: at, dur: 0.25, vol: 0.2 * TUNE_GAIN, attack: 0.003,
            bus: BUS_TUNE, group: sound_state.group }));
    if (beat === 4 || beat === 12) m_noise(FILTER_BAND, 1800, 900, at, 0.12, 0.05 + 0.03 * hot, 1.2);
    if (beat % 4 === 2 || (hot > 0.5 && beat % 2 === 1)) m_noise(FILTER_HIGH, 7000, 5000, at, 0.04, 0.025, 1);
    if (hot > 0.5 && beat === 4 && bar % 2 === 1) {
        m_note(WAVE_SQUARE, 74, at, len * 2, 0.03, 0.005, 2200);
        m_note(WAVE_SQUARE, 75, at + len * 2, len * 2, 0.03, 0.005, 2200);
    }
}

/* the endings: a few bars, once */
function music_ending(won) {
    const at = audio_time() + 0.1;
    if (won) {
        const F = [62, 66, 69, 74, 78, 81];
        for (let i = 0; i < 6; i++) m_note(WAVE_TRIANGLE, F[i], at + i * 0.22, 2.2 - i * 0.2, 0.06, 0.02, 3000);
        m_pad(WAVE_TRIANGLE, 50, at, 5, 0.05, 1200);
        m_pad(WAVE_TRIANGLE, 57, at, 5, 0.04, 1200);
    } else {
        const F = [69, 65, 62, 61, 57];
        for (let i = 0; i < 5; i++) m_note(WAVE_TRIANGLE, F[i], at + i * 0.45, 1.6, 0.05, 0.05, 1800);
        m_pad(WAVE_SAW, 38, at, 6, 0.04, 400);
    }
}

function music_play(which) {
    if (!sound_state.ok || which === sound_state.piece) return;
    try {
        sound_state.piece = which;
        if (sound_state.group) audio_group_drop(sound_state.group, 0.6);
        sound_state.group = 0;
        if (audio_track_playing(null)) audio_track_fade(0, 1.2);
        if (!sound_state.music_on) return;
        if (which === MUSIC_TITLE && sound_state.title && !sound_state.title.failed) {
            audio_track(sound_state.title, 1, 0.7, 1.5);
            return;
        }
        sound_state.group = audio_group(1);
        sound_state.step = 0;
        sound_state.next_at = audio_time() + 0.3;
        sound_state.step_len = which === MUSIC_BATTLE ? 60 / 100 / 4 : 60 / 66 / 4;
        if (which === MUSIC_WIN || which === MUSIC_LOSE) music_ending(which === MUSIC_WIN);
    } catch (e) {
        sound_failed(e);
    }
}

function music_intensity(x) { sound_state.intensity = x; }

/* an explosion: the music steps back for a moment */
function music_duck() {
    if (sound_state.group) {
        audio_group_level(sound_state.group, 0.35, 0.05);
        sound_state.duck_until = audio_time() + 1.2;
    }
}

/* the piece asked for, started again from the top */
function music_restart() {
    const was = sound_state.piece;
    sound_state.piece = -1;
    if (sound_state.music_on) music_play(was);
    else sound_state.piece = was;
}

function sound_tick() {
    if (!sound_state.ok) return;
    try {
        /* the browser lets sound start at the first key press: the piece asked for before then starts now */
        if (!sound_state.started && audio_ready()) {
            sound_state.started = true;
            music_restart();
        }
        /* the title piece could not be loaded: the ship's theme plays instead */
        if (sound_state.piece === MUSIC_TITLE && sound_state.music_on && !sound_state.group && sound_state.title && sound_state.title.failed) music_restart();
        if (!sound_state.group) return;
        const now = audio_time();
        if (sound_state.duck_until && now > sound_state.duck_until) { audio_group_level(sound_state.group, 1, 0.6); sound_state.duck_until = 0; }
        if (sound_state.piece !== MUSIC_SHIP && sound_state.piece !== MUSIC_BATTLE && sound_state.piece !== MUSIC_TITLE) return;
        /* frames stop while the page is hidden, the audio clock does not: skip what was missed, keeping the beat */
        if (sound_state.next_at < now) {
            const missed = Math.ceil((now - sound_state.next_at) / sound_state.step_len);
            sound_state.step += missed;
            sound_state.next_at += missed * sound_state.step_len;
        }
        while (sound_state.next_at < now + 0.4) {
            if (sound_state.piece === MUSIC_BATTLE) pressure_step(sound_state.step, sound_state.next_at);
            else drift_step(sound_state.step, sound_state.next_at);
            sound_state.step++;
            sound_state.next_at += sound_state.step_len;
        }
    } catch (e) {
        sound_failed(e);
    }
}

function sound_init() {
    let saved = null;
    try {
        saved = globalThis.localStorage ? globalThis.localStorage.getItem(SOUND_KEY) : null;
    } catch (e) { /* storage refused: start with everything on */ }
    sound_state.sfx_on = saved !== 'none';
    sound_state.music_on = saved !== 'none' && saved !== 'sfx';
    sound_state.ok = !!audio_init();
    audio_bus(BUS_TUNE, sound_state.music_on);
    if (sound_state.ok) sound_state.title = audio_load('art/title.m4a');
}

/* Select: sound and music, sound only, nothing */
function sound_toggle() {
    if (sound_state.sfx_on && sound_state.music_on) sound_state.music_on = false;
    else if (sound_state.sfx_on) sound_state.sfx_on = false;
    else sound_state.sfx_on = sound_state.music_on = true;
    try {
        globalThis.localStorage.setItem(SOUND_KEY, sound_state.sfx_on && sound_state.music_on ? 'all' : sound_state.sfx_on ? 'sfx' : 'none');
    } catch (e) { /* not remembered: no matter */ }
    try {
        audio_bus(BUS_TUNE, sound_state.music_on);
        const was = sound_state.piece;
        sound_state.piece = -1;
        if (sound_state.music_on) music_play(was);
        else {
            if (sound_state.group) audio_group_drop(sound_state.group, 0.3);
            sound_state.group = 0;
            audio_track_fade(0, 0.3);
            sound_state.piece = was;
        }
    } catch (e) {
        sound_failed(e);
    }
    return sound_state.sfx_on && sound_state.music_on ? 'Sound and music on' : sound_state.sfx_on ? 'Music off' : 'Sound off';
}
