/* Aurora Volley — a two-player arcade volleyball game on one keyboard.
   Red penguin (left):   A / D move, W jump.
   Blue penguin (right): ← / → move, ↑ jump. */
(() => {
  'use strict';

  // ───────────────────────── Tuning ─────────────────────────
  // The court is laid out in a fixed 960×540 space and scaled to the window.
  const W = 960;
  const H = 540;
  const GROUND = 470;

  const NET_X = W / 2;
  const NET_TOP = GROUND - 170;
  const NET_R = 8;

  const P_R = 32; // a penguin collides as an upright capsule: this radius…
  const P_H = 88; // …and this total height
  const P_SPEED = 340;
  const P_ACCEL = 3600;
  const P_JUMP = 640;
  const P_GRAV = 1700;
  const P_GRAV_RELEASED = 3700; // letting go of jump early cuts the leap short

  const BALL_R = 22;
  const BALL_GRAV = 900;
  const HIT_BASE = 380; // speed the ball leaves a penguin that is standing still
  const HIT_GAIN = 0.4; // share of the closing speed added on top
  const HIT_MAX = 860;
  const HIT_CARRY = 0.2; // share of the penguin's sideways speed passed on

  const MAX_TOUCHES = 3;
  const TOUCH_GAP = 0.2; // contacts closer together than this count as one touch;
  //                      pinning the ball costs another touch each time this much time passes
  const TARGET_SCORE = 11;
  const WIN_BY = 2;

  const SERVE_Y = GROUND - 270;
  const SERVE_FLY = 0.4; // ball glides to the server…
  const SERVE_HOLD = 0.8; // …hovers, then drops
  const POINT_PAUSE = 1.3;
  const MATCH_PAUSE = 2;
  const STEP = 1 / 120;

  const NAMES = ['Red', 'Blue'];
  const SCARF = ['#ff5a5f', '#4db8ff'];
  const KEYMAP = [
    { left: 'KeyA', right: 'KeyD', jump: 'KeyW' },
    { left: 'ArrowLeft', right: 'ArrowRight', jump: 'ArrowUp' },
  ];

  // ───────────────────────── Helpers ─────────────────────────
  const TAU = Math.PI * 2;
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const rand = (lo, hi) => lo + Math.random() * (hi - lo);
  const approach = (v, target, step) =>
    v < target ? Math.min(v + step, target) : Math.max(v - step, target);

  // Small seeded generator so the scenery is identical after every resize.
  function seeded(seed) {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ───────────────────────── DOM ─────────────────────────
  const stage = document.getElementById('stage');
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const el = {
    score: [document.getElementById('score0'), document.getElementById('score1')],
    pips: [
      [...document.querySelectorAll('#pips0 i')],
      [...document.querySelectorAll('#pips1 i')].reverse(), // mirrored for the right side
    ],
    toast: document.getElementById('toast'),
    rule: document.getElementById('rule'),
    sound: document.getElementById('sound'),
    overTitle: document.getElementById('overTitle'),
    overScore: document.getElementById('overScore'),
  };
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  el.rule.textContent = `First to ${TARGET_SCORE} · win by ${WIN_BY}`;
  for (const node of document.querySelectorAll('.target')) node.textContent = TARGET_SCORE;

  function restartAnimation(node, cls) {
    node.classList.remove(cls);
    void node.offsetWidth; // force a reflow so the animation plays again
    node.classList.add(cls);
  }

  function showToast(text, side = -1) {
    el.toast.textContent = text;
    if (side >= 0) el.toast.dataset.side = side;
    else delete el.toast.dataset.side;
    restartAnimation(el.toast, 'show');
  }

  // ───────────────────────── Sound ─────────────────────────
  const audio = (() => {
    let ac = null;
    let master = null;
    let noiseBuf = null;
    let muted = false;
    try {
      muted = localStorage.getItem('aurora-volley-muted') === '1';
    } catch {
      /* storage unavailable — keep the default */
    }

    // Browsers only allow audio after a key press or click, so this runs from input handlers.
    function unlock() {
      if (!ac) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        ac = new AC();
        master = ac.createGain();
        master.gain.value = 0.5;
        master.connect(ac.destination);
        noiseBuf = ac.createBuffer(1, Math.floor(ac.sampleRate * 0.3), ac.sampleRate);
        const data = noiseBuf.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      }
      if (ac.state === 'suspended') ac.resume();
    }

    function envelope(gain, t0, peak, dur) {
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(peak, t0 + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    }

    function tone(from, to, dur, { type = 'sine', gain = 0.3, delay = 0 } = {}) {
      if (!ac || muted) return;
      const t0 = ac.currentTime + delay;
      const osc = ac.createOscillator();
      const g = ac.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(from, t0);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t0 + dur);
      envelope(g, t0, gain, dur);
      osc.connect(g).connect(master);
      osc.start(t0);
      osc.stop(t0 + dur + 0.03);
    }

    function noise(dur, gain, cutoff) {
      if (!ac || muted) return;
      const t0 = ac.currentTime;
      const src = ac.createBufferSource();
      const filter = ac.createBiquadFilter();
      const g = ac.createGain();
      src.buffer = noiseBuf;
      filter.type = 'lowpass';
      filter.frequency.value = cutoff;
      envelope(g, t0, gain, dur);
      src.connect(filter).connect(g).connect(master);
      src.start(t0);
      src.stop(t0 + dur + 0.03);
    }

    function toggle() {
      muted = !muted;
      try {
        localStorage.setItem('aurora-volley-muted', muted ? '1' : '0');
      } catch {
        /* not persisted, still toggled for this session */
      }
      return muted;
    }

    return { unlock, tone, noise, toggle, isMuted: () => muted };
  })();

  // A ball wedged against something touches it every step; don't replay its sound each time.
  const lastPlayed = {};
  function notTooSoon(name, ms) {
    const now = performance.now();
    if (now - (lastPlayed[name] || 0) < ms) return false;
    lastPlayed[name] = now;
    return true;
  }

  const sfx = {
    bump(speed) {
      if (!notTooSoon('bump', 40)) return;
      const f = 240 + speed * 0.42;
      audio.tone(f, f * 0.55, 0.13, { type: 'triangle', gain: 0.35 });
    },
    net() {
      if (notTooSoon('net', 90)) audio.tone(170, 90, 0.1, { type: 'square', gain: 0.09 });
    },
    wall() {
      if (notTooSoon('wall', 90)) audio.tone(210, 130, 0.08, { type: 'triangle', gain: 0.16 });
    },
    ground() {
      if (!notTooSoon('ground', 90)) return;
      audio.noise(0.2, 0.3, 900);
      audio.tone(120, 55, 0.18, { gain: 0.35 });
    },
    jump() {
      audio.tone(330, 560, 0.09, { gain: 0.05 });
    },
    serve() {
      audio.tone(520, 780, 0.08, { gain: 0.08 });
    },
    point() {
      audio.tone(660, 660, 0.12, { type: 'triangle', gain: 0.2, delay: 0.14 });
      audio.tone(990, 990, 0.22, { type: 'triangle', gain: 0.2, delay: 0.28 });
    },
    fault() {
      audio.tone(320, 150, 0.3, { type: 'sawtooth', gain: 0.1 });
    },
    win() {
      [523, 659, 784, 1047, 1319].forEach((f, i) =>
        audio.tone(f, f, 0.24, { type: 'triangle', gain: 0.2, delay: 0.2 + i * 0.11 }));
    },
  };

  function syncSoundLabel() {
    el.sound.textContent = audio.isMuted() ? 'off' : 'on';
  }
  syncSoundLabel();

  // ───────────────────────── State ─────────────────────────
  function makePlayer(side) {
    const left = side === 0;
    const homeX = left ? W * 0.25 : W * 0.75;
    return {
      side,
      dir: left ? 1 : -1, // which way it faces
      homeX,
      minX: left ? P_R : NET_X + NET_R + P_R,
      maxX: left ? NET_X - NET_R - P_R : W - P_R,
      x: homeX,
      y: GROUND,
      vx: 0,
      vy: 0,
      onGround: true,
      lastTouch: -1,
      // animation only
      squash: 0,
      walk: 0,
      blink: rand(1, 4),
    };
  }

  const players = [makePlayer(0), makePlayer(1)];
  const ball = { x: NET_X, y: NET_TOP - 90, vx: 0, vy: 0, angle: 0, spin: 0, fromX: 0, fromY: 0, trail: [] };
  const particles = [];
  const game = {
    phase: 'idle', // idle → serve → rally → point → serve … → over
    phaseTime: 0,
    time: 0,
    steps: 0,
    paused: false,
    scores: [0, 0],
    server: 0,
    winner: -1,
    touchSide: -1,
    touchCount: 0,
    netSway: 0,
    netVel: 0,
    shake: 0,
    players: 1, // 1: Red against the computer, 2: two players at one keyboard, 0: the computer against itself
  };
  const computer = (side) => game.players === 0 || (game.players === 1 && side === 1);

  const setScreen = (name) => {
    stage.dataset.screen = name;
  };

  function syncScores(bumped = -1) {
    el.score[0].textContent = game.scores[0];
    el.score[1].textContent = game.scores[1];
    if (bumped >= 0) restartAnimation(el.score[bumped], 'bump');
  }

  // Each side's three pips show how many touches it has left.
  function syncPips() {
    for (const side of [0, 1]) {
      const used = game.touchSide === side ? game.touchCount : 0;
      el.pips[side].forEach((pip, i) => pip.classList.toggle('used', i < used));
    }
  }

  // ───────────────────────── Match flow ─────────────────────────
  function startMatch() {
    game.scores = [0, 0];
    game.winner = -1;
    game.paused = false;
    particles.length = 0;
    for (const p of players) {
      p.x = p.homeX;
      p.y = GROUND;
      p.vx = p.vy = 0;
      p.onGround = true;
    }
    syncScores();
    setScreen('none');
    startServe(Math.random() < 0.5 ? 0 : 1);
  }

  const wouldWin = (side) =>
    game.scores[side] + 1 >= TARGET_SCORE && game.scores[side] + 1 - game.scores[1 - side] >= WIN_BY;

  function startServe(side) {
    game.phase = 'serve';
    game.phaseTime = 0;
    game.server = side;
    game.touchSide = -1;
    game.touchCount = 0;
    ball.fromX = ball.x;
    ball.fromY = ball.y;
    ball.vx = ball.vy = ball.spin = 0;
    ball.trail.length = 0;
    syncPips();
    if (wouldWin(0)) showToast('Match point', 0);
    else if (wouldWin(1)) showToast('Match point', 1);
  }

  function countTouch(side) {
    if (game.touchSide === side) game.touchCount++;
    else {
      game.touchSide = side;
      game.touchCount = 1;
    }
    syncPips();
    if (game.touchCount > MAX_TOUCHES) {
      sfx.fault();
      awardPoint(1 - side, `Four touches — point to ${NAMES[1 - side]}`);
    }
  }

  function awardPoint(side, message) {
    game.scores[side]++;
    game.server = side; // whoever wins the rally serves next
    game.phase = 'point';
    game.shake = 7;
    syncScores(side);
    showToast(message, side);

    if (game.scores[side] >= TARGET_SCORE && game.scores[side] - game.scores[1 - side] >= WIN_BY) {
      game.winner = side;
      game.phaseTime = MATCH_PAUSE;
      sfx.win();
      confetti(side);
    } else {
      game.phaseTime = POINT_PAUSE;
      sfx.point();
    }
  }

  function endMatch() {
    game.phase = 'over';
    el.overTitle.textContent = game.players === 2 ? `${NAMES[game.winner]} wins!` : game.winner === 0 ? 'You win!' : 'The computer wins!';
    el.overTitle.dataset.side = game.winner;
    el.overScore.textContent = `${game.scores[0]} – ${game.scores[1]}`;
    setScreen('over');
  }

  function setPaused(paused) {
    if (paused === game.paused) return;
    if (paused && !['serve', 'rally', 'point'].includes(game.phase)) return;
    game.paused = paused;
    setScreen(paused ? 'pause' : 'none');
  }

  // Space / Enter / the on-screen buttons: start, rematch or resume, whichever applies.
  function proceed(players = game.players) {
    if (game.paused) setPaused(false);
    else if (game.phase === 'idle' || game.phase === 'over') {
      game.players = players;
      startMatch();
    }
  }

  // ───────────────────────── Input ─────────────────────────
  const keys = new Set();
  const NO_SCROLL = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space']);

  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (NO_SCROLL.has(e.code)) e.preventDefault();
    if (e.repeat) return;
    audio.unlock();
    keys.add(e.code); // e.code is the physical key, so the layout works on any keyboard language

    if (e.code === 'Space' || e.code === 'Enter') proceed();
    else if (e.code === 'Digit1' || e.code === 'Numpad1') proceed(1);
    else if (e.code === 'Digit2' || e.code === 'Numpad2') proceed(2);
    else if (e.code === 'KeyP' || e.code === 'Escape') setPaused(!game.paused);
    else if (e.code === 'KeyM') {
      audio.toggle();
      syncSoundLabel();
    }
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));

  // Keys released while the window is in the background never send keyup; forget them and pause.
  function loseFocus() {
    keys.clear();
    setPaused(true);
  }
  window.addEventListener('blur', loseFocus);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) loseFocus();
  });

  for (const id of ['play', 'play2', 'resume', 'again']) {
    document.getElementById(id).addEventListener('click', (e) => {
      audio.unlock();
      e.currentTarget.blur();
      proceed(id === 'play' ? 1 : id === 'play2' ? 2 : game.players);
    });
  }

  // ───────────────────────── The computer ─────────────────────────
  // It plays Blue with the same moves as a player: left, right and jump, at the same speed.
  // It works out where the ball will come down and stands a little behind that spot, so the ball comes
  // off its head towards the net. Near the net it sometimes jumps to smash. It sees the ball a moment
  // late and never stands quite where it means to, which is what makes it beatable.
  const AI_LOOK = 0.14; // how often it looks at the ball again, in seconds: its reaction time
  const AI_MISS = 16; // how far, at most, from where it means to stand
  const AI_PACE = 0.88; // its top speed, as a share of a player's
  const AI_AHEAD = 2.5; // how far ahead it follows the ball, in seconds
  const AI_LEAP = 0.3; // a jump meets the ball this long after take-off, near the top of the leap
  const HEAD = P_H - P_R; // from the feet to the centre of the head

  const brains = [0, 1].map(() => ({ look: 0, targetX: 0, daring: 0.7, smash: false, rally: '', hold: 0 }));

  // How far behind the ball to stand, so that it comes off the head on a line that clears the net.
  // Of the lines that do, a daring one is flat and fast, a careful one high and slow. When none does
  // (too far back, or too close under the net), it lobs the ball to a spot it can attack from.
  const AI_SET = 150; // that spot: this far from the net
  function aimFrom(meet, daring) {
    const d = Math.abs(NET_X - meet.x);
    const h0 = GROUND - meet.y;
    const speed = clamp(HIT_BASE + HIT_GAIN * meet.vy, HIT_BASE, HIT_MAX);
    const clear = [];
    for (let deg = 4; deg <= 56; deg += 3) {
      const a = (deg * Math.PI) / 180;
      const t = d / (speed * Math.sin(a));
      const h = h0 + speed * Math.cos(a) * t - 0.5 * BALL_GRAV * t * t;
      if (h - BALL_R > GROUND - NET_TOP + NET_R + 14) clear.push(a);
    }
    // the angle from straight up, a lob comes back to the same height this far on: speed² · sin 2a / g
    const lob = 0.5 * Math.asin(clamp((BALL_GRAV * (d - AI_SET)) / (speed * speed), -0.9, 0.9));
    const a = clear.length ? clear[Math.min(clear.length - 1, Math.floor(daring * clear.length))] : lob;
    return (BALL_R + P_R) * Math.sin(a);
  }

  // Where the ball goes from now on, if nobody touches it: a list of points a step apart.
  function foresee() {
    let x = ball.x, y = ball.y, vx = ball.vx, vy = ball.vy, t = 0;
    if (game.phase === 'serve') {
      x = players[game.server].homeX;
      y = SERVE_Y;
      vx = vy = 0;
      t = Math.max(0, SERVE_FLY + SERVE_HOLD - game.phaseTime);
    } else if (game.phase !== 'rally') return [];
    const path = [];
    for (; t < AI_AHEAD; t += STEP) {
      vy += BALL_GRAV * STEP;
      x += vx * STEP;
      y += vy * STEP;
      if (x < BALL_R || x > W - BALL_R) {
        x = clamp(x, BALL_R, W - BALL_R);
        vx *= -0.9;
      }
      // the net, roughly: a ball below its top bounces back off it
      if (y > NET_TOP && Math.abs(x - NET_X) < BALL_R + NET_R) {
        x = NET_X + Math.sign(x - vx * STEP - NET_X) * (BALL_R + NET_R);
        vx *= -0.7;
      }
      path.push({ t, x, y, vy });
      if (y >= GROUND - BALL_R) break;
    }
    return path;
  }

  function think(p, dt) {
    const ai = brains[p.side];
    const mine = (x) => (p.side === 0 ? x < NET_X : x > NET_X);

    // Each new touch is a new ball to play: how to take it is decided once, with a little chance in it.
    const rally = `${game.scores}|${game.touchSide}|${game.touchCount}`;
    if (rally !== ai.rally) {
      ai.rally = rally;
      ai.daring = rand(0.35, 1);
      ai.smash = Math.random() < 0.55;
    }

    ai.look -= dt;
    if (ai.look <= 0) {
      ai.look = AI_LOOK * rand(0.7, 1.3);
      // the first moment the ball is low enough to head, on this side of the net
      const meet = foresee().find((q) => mine(q.x) && q.vy > 0 && q.y >= GROUND - HEAD - BALL_R - 40);
      ai.targetX = meet ? meet.x - p.dir * aimFrom(meet, ai.daring) : p.homeX;
      ai.targetX = clamp(ai.targetX + rand(-AI_MISS, AI_MISS), p.minX, p.maxX);
    }

    // run there, easing off on arrival rather than overshooting
    const gap = ai.targetX - p.x;
    const move = Math.abs(gap) < 4 ? 0 : clamp(gap / 40, -AI_PACE, AI_PACE);

    // a smash: jump when the ball will be just above the head at the top of the leap
    if (p.onGround && ai.smash && game.phase === 'rally') {
      const t = AI_LEAP;
      const bx = ball.x + ball.vx * t;
      const by = ball.y + ball.vy * t + 0.5 * BALL_GRAV * t * t;
      const head = GROUND - HEAD - (P_JUMP * t - 0.5 * P_GRAV * t * t);
      const ahead = (bx - p.x) * p.dir; // how far the ball will be on its net side
      if (mine(bx) && Math.abs(bx - NET_X) < 260 && Math.abs(by - (head - 42)) < 22 && ahead > -10 && ahead < 45) {
        ai.hold = 0.34;
      }
    }
    ai.hold = Math.max(0, ai.hold - dt);
    return { move, jump: ai.hold > 0 };
  }

  // ───────────────────────── Simulation ─────────────────────────
  // Alone against the computer, Red answers to either set of keys, and Space jumps too (a controller's A).
  function readKeys(side) {
    const maps = game.players === 1 ? KEYMAP : [KEYMAP[side]];
    const held = (name) => maps.some((map) => keys.has(map[name]));
    return {
      move: (held('right') ? 1 : 0) - (held('left') ? 1 : 0),
      jump: held('jump') || (game.players === 1 && keys.has('Space')),
    };
  }

  function stepPlayer(p, dt, controllable) {
    let move = 0, jump = false;
    if (controllable) ({ move, jump } = computer(p.side) ? think(p, dt) : readKeys(p.side));

    p.vx = approach(p.vx, move * P_SPEED, (p.onGround ? P_ACCEL : P_ACCEL * 0.75) * dt);
    if (jump && p.onGround) {
      p.vy = -P_JUMP;
      p.onGround = false;
      sfx.jump();
    }
    if (!p.onGround) p.vy += (p.vy < 0 && !jump ? P_GRAV_RELEASED : P_GRAV) * dt;

    p.x += p.vx * dt;
    p.y += p.vy * dt;

    if (p.x < p.minX) {
      p.x = p.minX;
      p.vx = Math.max(0, p.vx);
    } else if (p.x > p.maxX) {
      p.x = p.maxX;
      p.vx = Math.min(0, p.vx);
    }
    if (p.y >= GROUND) {
      if (!p.onGround) {
        p.squash = clamp(p.vy / 800, 0.3, 1);
        if (p.vy > 420) burst(p.x, GROUND, 5, { speed: 70, up: 50, color: '#ffffff', ttl: 0.4, size: 2.4 });
      }
      p.y = GROUND;
      p.vy = 0;
      p.onGround = true;
    }

    p.walk += Math.abs(p.vx) * dt * 0.06;
    p.squash = Math.max(0, p.squash - dt * 5);
    p.blink -= dt;
    if (p.blink < -0.12) p.blink = rand(1.5, 4.5);
  }

  // Test the ball against an upright capsule (the shape of both penguins and the net post).
  // On contact, moves the ball back to the surface and returns the contact normal.
  const contact = { nx: 0, ny: 0 };
  function ballVsCapsule(x, yTop, yBottom, r) {
    const cy = clamp(ball.y, yTop, yBottom);
    let dx = ball.x - x;
    let dy = ball.y - cy;
    const reach = BALL_R + r;
    const d2 = dx * dx + dy * dy;
    if (d2 >= reach * reach) return null;
    const d = Math.sqrt(d2);
    if (d < 1e-6) {
      dx = 0;
      dy = -1;
    } else {
      dx /= d;
      dy /= d;
    }
    ball.x = x + dx * reach;
    ball.y = cy + dy * reach;
    contact.nx = dx;
    contact.ny = dy;
    return contact;
  }

  function collideWalls() {
    if (ball.x < BALL_R) {
      ball.x = BALL_R;
      if (ball.vx < 0) {
        ball.vx *= -0.9;
        sfx.wall();
      }
    } else if (ball.x > W - BALL_R) {
      ball.x = W - BALL_R;
      if (ball.vx > 0) {
        ball.vx *= -0.9;
        sfx.wall();
      }
    }
  }

  function collideNet() {
    const n = ballVsCapsule(NET_X, NET_TOP, GROUND + 60, NET_R);
    if (!n) return;
    const vn = ball.vx * n.nx + ball.vy * n.ny;
    if (vn >= 0) return;
    ball.vx -= 1.7 * vn * n.nx;
    ball.vy -= 1.7 * vn * n.ny;
    // A ball landing dead-centre on the post would balance there; tip it off.
    if (Math.abs(n.nx) < 0.03) ball.vx += Math.random() < 0.5 ? -12 : 12;
    if (vn < -60) {
      game.netVel += clamp(vn * n.nx * 0.001, -0.8, 0.8);
      sfx.net();
    }
  }

  function collidePlayer(p, live) {
    const n = ballVsCapsule(p.x, p.y - P_H + P_R, p.y - P_R, P_R);
    if (!n) return false;
    // How fast the penguin is moving into the ball, and how fast the two are closing.
    const push = p.vx * n.nx + p.vy * n.ny;
    const closing = push - (ball.vx * n.nx + ball.vy * n.ny);
    if (closing <= 0) return true;

    // The ball leaves along the contact normal: where you meet it decides where it goes.
    // It must also leave faster than the penguin is following it.
    let speed = clamp(HIT_BASE + HIT_GAIN * closing, HIT_BASE, HIT_MAX);
    speed = clamp(Math.max(speed, push + 60), HIT_BASE, HIT_MAX);
    ball.vx = n.nx * speed + p.vx * HIT_CARRY;
    ball.vy = n.ny * speed;
    const total = Math.hypot(ball.vx, ball.vy);
    if (total > HIT_MAX) {
      ball.vx *= HIT_MAX / total;
      ball.vy *= HIT_MAX / total;
    }
    ball.spin = (ball.vx / BALL_R) * 0.7 + rand(-1.5, 1.5);

    sfx.bump(speed);
    burst(ball.x - n.nx * BALL_R, ball.y - n.ny * BALL_R, 5, {
      speed: 120, up: 20, color: SCARF[p.side], ttl: 0.3, size: 2.2,
    });

    if (live && game.time - p.lastTouch > TOUCH_GAP) {
      p.lastTouch = game.time;
      countTouch(p.side);
    }
    return true;
  }

  // If the ball is pinned between a penguin and the scenery, the penguin is the one that gives way.
  function yieldToBall(p) {
    const cy = clamp(ball.y, p.y - P_H + P_R, p.y - P_R);
    const dx = ball.x - p.x;
    const d = Math.hypot(dx, ball.y - cy);
    const overlap = BALL_R + P_R - d;
    if (overlap > 0.01 && d > 1e-6) p.x = clamp(p.x - (dx / d) * overlap, p.minX, p.maxX);
  }

  function stepBall(dt) {
    if (game.phase === 'idle') {
      ball.x = NET_X;
      ball.y = NET_TOP - 90 + Math.sin(game.time * 2.4) * 6;
      ball.angle += dt * 0.6;
      return;
    }

    if (game.phase === 'serve') {
      game.phaseTime += dt;
      const k = Math.min(1, game.phaseTime / SERVE_FLY);
      const ease = 1 - (1 - k) ** 3;
      const bob = k === 1 ? Math.sin((game.phaseTime - SERVE_FLY) * 6) * 3 : 0;
      ball.x = ball.fromX + (players[game.server].homeX - ball.fromX) * ease;
      ball.y = ball.fromY + (SERVE_Y - ball.fromY) * ease + bob;
      ball.angle += dt * 5 * (1 - k);
      if (game.phaseTime >= SERVE_FLY + SERVE_HOLD) {
        game.phase = 'rally';
        sfx.serve();
      }
      return;
    }

    const live = game.phase === 'rally';
    ball.vy += BALL_GRAV * dt;
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;
    ball.angle += ball.spin * dt;

    collideWalls();
    collideNet();
    let shoved = false;
    for (const p of players) shoved = collidePlayer(p, live) || shoved;
    if (shoved) {
      // A penguin may have pushed the ball into the post or a wall. The scenery gets the last word,
      // otherwise the ball could be squeezed straight through the net.
      collideWalls();
      collideNet();
      for (const p of players) yieldToBall(p);
    }

    if (ball.y >= GROUND - BALL_R) {
      ball.y = GROUND - BALL_R;
      const impact = ball.vy;
      if (game.phase === 'rally') {
        // Landing on your own side gives the other penguin the point.
        const scorer = ball.x < NET_X ? 1 : 0;
        awardPoint(scorer, `${NAMES[scorer]} scores!`);
      }
      if (impact > 90) {
        ball.vy = -impact * 0.5;
        ball.vx *= 0.85;
        sfx.ground();
        burst(ball.x, GROUND, Math.min(14, 4 + impact / 60), {
          speed: 60 + impact * 0.18, up: 60 + impact * 0.12, color: '#ffffff', ttl: 0.55, size: 2.8,
        });
      } else {
        ball.vy = 0;
        ball.vx *= Math.exp(-2.5 * dt); // rolling to a stop
      }
      ball.spin = ball.vx / BALL_R;
    }

    // A short trail behind fast balls, sampled at 60 Hz.
    if (game.steps % 2 === 0) {
      if (Math.hypot(ball.vx, ball.vy) > 430) ball.trail.push({ x: ball.x, y: ball.y });
      else ball.trail.shift();
      if (ball.trail.length > 7) ball.trail.shift();
    }
  }

  function burst(x, y, count, { speed, up, color, ttl, size, grav = 700 }) {
    if (particles.length > 320) return;
    for (let i = 0; i < count; i++) {
      const a = rand(0, TAU);
      const s = rand(0.3, 1) * speed;
      particles.push({
        x, y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s * 0.6 - rand(0.4, 1) * up,
        age: 0,
        ttl: ttl * rand(0.6, 1.2),
        r: size * rand(0.6, 1.2),
        color,
        grav,
      });
    }
  }

  function confetti(side) {
    const colors = [SCARF[side], '#ffffff', '#ffd76a', '#7dffc0'];
    const x0 = side === 0 ? 0 : NET_X;
    for (let i = 0; i < 90; i++) {
      particles.push({
        x: x0 + rand(20, NET_X - 20),
        y: rand(-160, -10),
        vx: rand(-40, 40),
        vy: rand(40, 160),
        age: 0,
        ttl: rand(2.2, 3.4),
        r: rand(2.5, 4.5),
        color: colors[i % colors.length],
        grav: 140,
      });
    }
  }

  function stepParticles(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const q = particles[i];
      q.age += dt;
      if (q.age >= q.ttl) {
        particles.splice(i, 1);
        continue;
      }
      q.vy += q.grav * dt;
      q.x += q.vx * dt;
      q.y += q.vy * dt;
    }
  }

  function step(dt) {
    game.time += dt;
    game.steps++;

    const controllable = game.phase !== 'idle';
    for (const p of players) stepPlayer(p, dt, controllable);
    stepBall(dt);
    stepParticles(dt);

    // The post is a damped spring that wobbles when the ball strikes it.
    game.netVel += (-260 * game.netSway - 9 * game.netVel) * dt;
    game.netSway += game.netVel * dt;
    game.shake = Math.max(0, game.shake - 26 * dt);

    if (game.phase === 'point') {
      game.phaseTime -= dt;
      if (game.phaseTime <= 0) {
        if (game.winner >= 0) endMatch();
        else startServe(game.server);
      }
    }
  }

  // ───────────────────────── Scenery (painted once per resize) ─────────────────────────
  const BLEED = 10; // the foreground is painted a little oversize so screen shake shows no gaps
  const layers = { sky: document.createElement('canvas'), front: document.createElement('canvas') };
  let scale = 1;

  function paintRidge(c, rnd, o) {
    const peaks = [];
    c.beginPath();
    c.moveTo(-BLEED, GROUND + 2);
    let x = -BLEED - rnd() * 60;
    let up = true;
    c.lineTo(x, GROUND - o.low);
    while (x < W + BLEED + 60) {
      x += o.stepMin + rnd() * (o.stepMax - o.stepMin);
      const y = up ? GROUND - o.high * (0.55 + rnd() * 0.45) : GROUND - o.low * (0.4 + rnd() * 0.9);
      c.lineTo(x, y);
      if (up) peaks.push([x, y]);
      up = !up;
    }
    c.lineTo(W + BLEED, GROUND + 2);
    c.closePath();
    const g = c.createLinearGradient(0, GROUND - o.high, 0, GROUND);
    g.addColorStop(0, o.top);
    g.addColorStop(1, o.bottom);
    c.fillStyle = g;
    c.fill();

    // Snow caps, clipped to the ridge.
    c.save();
    c.clip();
    c.fillStyle = o.snow;
    for (const [px, py] of peaks) {
      c.beginPath();
      c.moveTo(px, py - 4);
      c.lineTo(px + 34, py + 30);
      c.lineTo(px + 16, py + 22);
      c.lineTo(px + 4, py + 36);
      c.lineTo(px - 10, py + 24);
      c.lineTo(px - 30, py + 34);
      c.closePath();
      c.fill();
    }
    c.restore();
  }

  function paintLayers() {
    // Sky: twilight gradient and fixed stars.
    layers.sky.width = canvas.width;
    layers.sky.height = canvas.height;
    let c = layers.sky.getContext('2d');
    c.setTransform(scale, 0, 0, scale, 0, 0);
    const sky = c.createLinearGradient(0, 0, 0, GROUND);
    sky.addColorStop(0, '#050a22');
    sky.addColorStop(0.5, '#0c2250');
    sky.addColorStop(0.86, '#1c5470');
    sky.addColorStop(1, '#3a8690');
    c.fillStyle = sky;
    c.fillRect(0, 0, W, H);
    const starRnd = seeded(7);
    c.fillStyle = '#ffffff';
    for (let i = 0; i < 120; i++) {
      const x = starRnd() * W;
      const y = starRnd() * starRnd() * 340;
      const r = 0.4 + starRnd() * 1.1;
      c.globalAlpha = 0.3 + starRnd() * 0.6;
      c.beginPath();
      c.arc(x, y, r, 0, TAU);
      c.fill();
    }

    // Foreground: two mountain ridges and the ice shelf.
    layers.front.width = Math.round((W + BLEED * 2) * scale);
    layers.front.height = Math.round((H + BLEED * 2) * scale);
    c = layers.front.getContext('2d');
    c.setTransform(scale, 0, 0, scale, BLEED * scale, BLEED * scale);
    const rnd = seeded(42);
    paintRidge(c, rnd, {
      high: 210, low: 60, stepMin: 70, stepMax: 130,
      top: '#3a74a3', bottom: '#1f4c7a', snow: 'rgba(222, 242, 255, 0.5)',
    });
    paintRidge(c, rnd, {
      high: 120, low: 30, stepMin: 50, stepMax: 100,
      top: '#2a5c90', bottom: '#1a3f6c', snow: 'rgba(222, 242, 255, 0.34)',
    });

    const ice = c.createLinearGradient(0, GROUND, 0, H);
    ice.addColorStop(0, '#e6f5fd');
    ice.addColorStop(0.14, '#c3e2f3');
    ice.addColorStop(1, '#7ba6c8');
    c.fillStyle = ice;
    c.fillRect(-BLEED, GROUND, W + BLEED * 2, H - GROUND + BLEED);
    c.fillStyle = 'rgba(255, 255, 255, 0.95)';
    c.fillRect(-BLEED, GROUND, W + BLEED * 2, 3);

    c.strokeStyle = 'rgba(70, 125, 170, 0.3)';
    c.lineWidth = 1.4;
    c.lineCap = 'round';
    for (let i = 0; i < 9; i++) {
      let x = rnd() * W;
      let y = GROUND + 8 + rnd() * 14;
      c.beginPath();
      c.moveTo(x, y);
      for (let j = 0; j < 3; j++) {
        x += (rnd() - 0.5) * 70;
        y += 6 + rnd() * 14;
        c.lineTo(x, y);
      }
      c.stroke();
    }
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = clamp(Math.round(rect.width * dpr), 480, 1920);
    if (width === canvas.width && layers.sky.width === width) return;
    canvas.width = width;
    canvas.height = Math.round((width * H) / W);
    scale = canvas.width / W;
    paintLayers();
  }

  // ───────────────────────── Drawing ─────────────────────────
  function fillCircle(c, x, y, r) {
    c.beginPath();
    c.arc(x, y, r, 0, TAU);
    c.fill();
  }

  function fillEllipse(c, x, y, rx, ry, rot = 0) {
    c.beginPath();
    c.ellipse(x, y, rx, ry, rot, 0, TAU);
    c.fill();
  }

  // Aurora: three curtains built from thin vertical strips of a pre-made gradient,
  // each strip sliding and flickering on its own sine waves.
  const AURORA = [
    { rgb: '92, 255, 176', y: 74, h: 190, amp: 26, freq: 0.006, drift: 0.22, alpha: 0.5 },
    { rgb: '60, 224, 208', y: 44, h: 150, amp: 34, freq: 0.0045, drift: -0.17, alpha: 0.38 },
    { rgb: '168, 112, 255', y: 22, h: 130, amp: 22, freq: 0.008, drift: 0.12, alpha: 0.32 },
  ];
  for (const a of AURORA) {
    a.strip = document.createElement('canvas');
    a.strip.width = 1;
    a.strip.height = 64;
    const c = a.strip.getContext('2d');
    const g = c.createLinearGradient(0, 0, 0, 64);
    g.addColorStop(0, `rgba(${a.rgb}, 0)`);
    g.addColorStop(0.55, `rgba(${a.rgb}, 0.35)`);
    g.addColorStop(0.86, `rgba(${a.rgb}, 1)`);
    g.addColorStop(1, `rgba(${a.rgb}, 0)`);
    c.fillStyle = g;
    c.fillRect(0, 0, 1, 64);
  }

  const twinkleRnd = seeded(99);
  const twinkles = Array.from({ length: 26 }, () => ({
    x: twinkleRnd() * W,
    y: twinkleRnd() * 260,
    size: 1.2 + twinkleRnd() * 1.4,
    speed: 0.8 + twinkleRnd() * 2.4,
    phase: twinkleRnd() * TAU,
  }));

  const flakes = Array.from({ length: 44 }, () => ({
    x: rand(0, W),
    y: rand(0, GROUND),
    r: rand(0.8, 2.2),
    fall: rand(14, 40),
    phase: rand(0, TAU),
  }));

  let ambient = 0; // scenery clock: keeps running while the match is paused

  function drawSky(c) {
    c.drawImage(layers.sky, 0, 0, W, H);

    c.fillStyle = '#ffffff';
    for (const s of twinkles) {
      c.globalAlpha = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(ambient * s.speed + s.phase));
      c.fillRect(s.x, s.y, s.size, s.size);
    }

    const t = reduceMotion ? 0 : ambient;
    c.globalCompositeOperation = 'lighter';
    for (const a of AURORA) {
      for (let x = 0; x < W; x += 6) {
        const wave =
          Math.sin(x * a.freq + t * a.drift * 2) * a.amp +
          Math.sin(x * a.freq * 2.7 - t * a.drift * 3.1 + 1.3) * a.amp * 0.45;
        const flicker = 0.55 + 0.45 * Math.sin(x * 0.021 + t * 0.9 + a.y) * Math.sin(x * 0.0063 - t * 0.35);
        const height = a.h * (0.75 + 0.25 * Math.sin(x * 0.011 + t * 0.5));
        c.globalAlpha = a.alpha * clamp(flicker, 0.08, 1);
        c.drawImage(a.strip, x, a.y + wave, 6.5, height);
      }
    }
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
  }

  function drawSnow(c, dt) {
    c.fillStyle = '#ffffff';
    for (const f of flakes) {
      f.y += f.fall * dt;
      f.x += Math.sin(ambient * 0.8 + f.phase) * 9 * dt;
      if (f.y > GROUND) {
        f.y = -4;
        f.x = rand(0, W);
      }
      c.globalAlpha = 0.25 + f.r * 0.2;
      fillCircle(c, f.x, f.y, f.r);
    }
    c.globalAlpha = 1;
  }

  function drawShadow(c, x, height, radius) {
    const k = clamp(1 - height / 420, 0.2, 1);
    c.fillStyle = `rgba(30, 70, 115, ${0.3 * k})`;
    fillEllipse(c, x, GROUND + 5, radius * k, 5 * k);
  }

  // The net is a striped pole with a mirrored ball on top.
  function drawNet(c) {
    const height = GROUND - NET_TOP;
    c.fillStyle = '#ffffff';
    fillEllipse(c, NET_X, GROUND + 3, 26, 7);

    c.save();
    c.translate(NET_X, GROUND);
    c.rotate(game.netSway);

    c.save();
    c.beginPath();
    c.rect(-6, -height, 12, height + 2);
    c.clip();
    c.fillStyle = '#f7fbff';
    c.fillRect(-6, -height, 12, height + 2);
    c.fillStyle = '#e8414b';
    for (let y = 8; y > -height - 24; y -= 26) {
      c.beginPath();
      c.moveTo(-6, y);
      c.lineTo(6, y - 10);
      c.lineTo(6, y - 23);
      c.lineTo(-6, y - 13);
      c.closePath();
      c.fill();
    }
    const round = c.createLinearGradient(-6, 0, 6, 0);
    round.addColorStop(0, 'rgba(10, 25, 60, 0.38)');
    round.addColorStop(0.35, 'rgba(255, 255, 255, 0.2)');
    round.addColorStop(1, 'rgba(10, 25, 60, 0.45)');
    c.fillStyle = round;
    c.fillRect(-6, -height, 12, height + 2);
    c.restore();

    const orb = c.createRadialGradient(-3, -height - 4, 1, 0, -height, 10);
    orb.addColorStop(0, '#ffffff');
    orb.addColorStop(0.45, '#a9cfe6');
    orb.addColorStop(1, '#3d6283');
    c.fillStyle = orb;
    fillCircle(c, 0, -height, 9.5);
    c.restore();
  }

  function capsulePath(c, r, h) {
    c.beginPath();
    c.arc(0, -h + r, r, Math.PI, 0);
    c.lineTo(r, -r);
    c.arc(0, -r, r, 0, Math.PI);
    c.closePath();
  }

  const RIM = 'rgba(176, 220, 255, 0.6)'; // pale outline so the dark penguins read against the night

  function drawFlipper(c, x, y, angle) {
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.fillStyle = '#1a2240';
    c.strokeStyle = RIM;
    c.lineWidth = 1.5;
    c.beginPath();
    c.ellipse(0, 13, 6.5, 15, 0, 0, TAU);
    c.fill();
    c.stroke();
    c.restore();
  }

  // Drawn in local space: feet at the origin, facing +x (mirrored for the right-hand penguin).
  function drawPenguin(c, p) {
    const air = !p.onGround;
    const pace = Math.min(1, Math.abs(p.vx) / P_SPEED);
    const forward = (p.vx * p.dir) / P_SPEED;

    let sx = 1 + p.squash * 0.16;
    let sy = 1 - p.squash * 0.16;
    if (air) {
      const stretch = clamp(-p.vy / P_JUMP, -1, 1) * 0.07;
      sx -= stretch;
      sy += stretch;
    }
    const waddle = air ? 0 : Math.sin(p.walk) * 0.08 * pace;
    const flap = air
      ? 1.9 + Math.sin(game.time * 34 + p.side * 2) * 0.3
      : 0.22 + Math.sin(p.walk) * 0.18 * pace;

    c.save();
    c.translate(p.x, p.y);
    c.rotate(waddle);
    c.scale(p.dir * sx, sy);

    // tail
    c.fillStyle = '#141b33';
    c.beginPath();
    c.moveTo(-24, -22);
    c.lineTo(-43, -5);
    c.lineTo(-20, -4);
    c.closePath();
    c.fill();

    // scarf tail streams behind when running or falling
    const tailAngle =
      0.4 + clamp(forward, -1, 1) * 0.7 + clamp(p.vy / 900, -0.3, 1) * 0.9 + Math.sin(game.time * 7 + p.side) * 0.07;
    c.save();
    c.translate(-25, -47);
    c.rotate(tailAngle);
    c.fillStyle = SCARF[p.side];
    c.fillRect(-5, 0, 10, 25);
    c.fillStyle = 'rgba(0, 0, 0, 0.18)';
    c.fillRect(-5, 19, 10, 2.5);
    c.restore();

    // feet
    const stride = air ? 0 : Math.sin(p.walk) * 6 * pace;
    c.fillStyle = '#ff9d2e';
    fillEllipse(c, -9 - stride, air ? 1 : -2, 13, 5.5, air ? 0.35 : 0);
    fillEllipse(c, 14 + stride, air ? 1 : -2, 13, 5.5, air ? 0.35 : 0);

    drawFlipper(c, -25, -48, flap);

    // body
    capsulePath(c, P_R, P_H);
    const body = c.createLinearGradient(-P_R, 0, P_R, 0);
    body.addColorStop(0, '#11172b');
    body.addColorStop(0.55, '#252f52');
    body.addColorStop(1, '#161d35');
    c.fillStyle = body;
    c.fill();

    c.save();
    c.clip();
    c.fillStyle = '#f6fafe';
    fillEllipse(c, 10, -24, 20, 31);
    c.fillStyle = SCARF[p.side];
    c.fillRect(-P_R, -52, P_R * 2, 11);
    c.fillStyle = 'rgba(0, 0, 0, 0.16)';
    c.fillRect(-P_R, -44.5, P_R * 2, 3.5);
    c.restore();

    capsulePath(c, P_R, P_H);
    c.lineWidth = 2;
    c.strokeStyle = RIM;
    c.stroke();

    // eyes follow the ball
    for (const ex of [1, 19]) {
      const ey = -68;
      if (p.blink < 0) {
        c.strokeStyle = '#f6fafe';
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(ex - 5, ey);
        c.lineTo(ex + 5, ey);
        c.stroke();
        continue;
      }
      c.fillStyle = '#ffffff';
      fillCircle(c, ex, ey, 7.5);
      const lx = (ball.x - p.x) * p.dir - ex;
      const ly = ball.y - p.y - ey;
      const d = Math.hypot(lx, ly) || 1;
      const px = ex + (lx / d) * 3;
      const py = ey + (ly / d) * 3;
      c.fillStyle = '#10152a';
      fillCircle(c, px, py, 3.7);
      c.fillStyle = '#ffffff';
      fillCircle(c, px - 1.2, py - 1.4, 1.1);
    }

    // beak
    c.fillStyle = '#ffa53a';
    c.beginPath();
    c.moveTo(9, -62);
    c.quadraticCurveTo(26, -62, 35, -56);
    c.quadraticCurveTo(24, -51, 9, -52);
    c.closePath();
    c.fill();
    c.strokeStyle = 'rgba(160, 80, 10, 0.55)';
    c.lineWidth = 1.2;
    c.beginPath();
    c.moveTo(12, -57);
    c.lineTo(31, -56.3);
    c.stroke();

    drawFlipper(c, 24, -46, -flap);
    c.restore();
  }

  const BALL_WEDGES = ['#ff6b5e', '#fff7e6', '#ffc93c', '#fff7e6', '#38c6c0', '#fff7e6'];

  function drawBall(c) {
    for (let i = 0; i < ball.trail.length; i++) {
      const k = (i + 1) / ball.trail.length;
      c.fillStyle = `rgba(255, 244, 214, ${k * 0.14})`;
      fillCircle(c, ball.trail[i].x, ball.trail[i].y, BALL_R * (0.5 + k * 0.4));
    }

    // While the ball hovers before a serve, a ring counts down to the drop.
    if (game.phase === 'serve' && game.phaseTime > SERVE_FLY) {
      const left = 1 - (game.phaseTime - SERVE_FLY) / SERVE_HOLD;
      c.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      c.lineWidth = 3;
      c.lineCap = 'round';
      c.beginPath();
      c.arc(ball.x, ball.y, BALL_R + 8, -Math.PI / 2, -Math.PI / 2 + TAU * left);
      c.stroke();
    }

    c.save();
    c.translate(ball.x, ball.y);
    c.save();
    c.rotate(ball.angle);
    for (let i = 0; i < 6; i++) {
      c.fillStyle = BALL_WEDGES[i];
      c.beginPath();
      c.moveTo(0, 0);
      c.arc(0, 0, BALL_R, (i * TAU) / 6, ((i + 1) * TAU) / 6 + 0.02);
      c.closePath();
      c.fill();
    }
    c.fillStyle = '#fff7e6';
    fillCircle(c, 0, 0, 4.5);
    c.restore();

    const shade = c.createRadialGradient(-7, -8, 2, 0, 0, BALL_R);
    shade.addColorStop(0, 'rgba(255, 255, 255, 0.55)');
    shade.addColorStop(0.45, 'rgba(255, 255, 255, 0)');
    shade.addColorStop(1, 'rgba(10, 20, 60, 0.32)');
    c.fillStyle = shade;
    fillCircle(c, 0, 0, BALL_R);
    c.lineWidth = 1.5;
    c.strokeStyle = 'rgba(14, 24, 56, 0.7)';
    c.beginPath();
    c.arc(0, 0, BALL_R - 0.5, 0, TAU);
    c.stroke();
    c.restore();
  }

  // When the ball flies above the screen, an arrow at the top edge tracks it.
  function drawBallMarker(c) {
    if (ball.y > -BALL_R) return;
    const size = 1 - Math.min(1, -ball.y / 450) * 0.45;
    c.save();
    c.translate(clamp(ball.x, 16, W - 16), 7);
    c.scale(size, size);
    c.fillStyle = '#fff7e6';
    c.strokeStyle = 'rgba(14, 24, 56, 0.7)';
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(11, 16);
    c.lineTo(-11, 16);
    c.closePath();
    c.fill();
    c.stroke();
    c.restore();
  }

  function drawParticles(c) {
    for (const q of particles) {
      c.globalAlpha = clamp(1 - q.age / q.ttl, 0, 1);
      c.fillStyle = q.color;
      fillCircle(c, q.x, q.y, q.r);
    }
    c.globalAlpha = 1;
  }

  function render(dt) {
    const c = ctx;
    c.setTransform(scale, 0, 0, scale, 0, 0);
    drawSky(c);

    c.save();
    if (game.shake > 0 && !reduceMotion) {
      c.translate((Math.random() - 0.5) * game.shake, (Math.random() - 0.5) * game.shake);
    }
    c.drawImage(layers.front, -BLEED, -BLEED, W + BLEED * 2, H + BLEED * 2);
    for (const p of players) drawShadow(c, p.x, GROUND - p.y, 30);
    drawShadow(c, ball.x, GROUND - BALL_R - ball.y, 19);
    drawNet(c);
    for (const p of players) drawPenguin(c, p);
    drawBall(c);
    drawParticles(c);
    c.restore();

    drawSnow(c, dt);
    drawBallMarker(c);
  }

  // ───────────────────────── Main loop ─────────────────────────
  // Physics runs in fixed 1/120 s steps so play feels the same at any refresh rate.
  let lastFrame = performance.now();
  let pending = 0;

  function frame(now) {
    const dt = clamp((now - lastFrame) / 1000, 0, 0.1);
    lastFrame = now;
    ambient += dt;
    if (!game.paused) {
      pending += dt;
      while (pending >= STEP) {
        step(STEP);
        pending -= STEP;
      }
    }
    render(dt);
    requestAnimationFrame(frame);
  }

  // for tests and the curious: the game's state, and a way to run it faster than the clock
  window.aurora = { game, players, ball, step, startMatch, STEP };

  new ResizeObserver(resize).observe(stage);
  resize();
  requestAnimationFrame(frame);
})();
