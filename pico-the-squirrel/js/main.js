'use strict';
/* Pico the Squirrel — the game: its screens, the score line, the camera, and the loop that runs it all. */

const stage = document.getElementById('stage');
const el = (id) => document.getElementById(id);
let mode = 'title';                   // title, play, paused, clear, over or win
let shownFor = 0;                     // seconds since the screen last changed
const OUTRO = { fall: 1.5, rise: 1.3 };     // how long each way of leaving a level takes

const ctl = { dir: 0, jump: false, pressed: false, down: false };

function setMode(m) {
  mode = m;
  stage.dataset.screen = m;
  shownFor = 0;
}

/* ------------------------------------------------------------------ the furthest level reached, kept between visits */
const store = {
  get best() { try { return +localStorage.getItem('pico-best') || 0; } catch { return 0; } },
  set best(v) { try { localStorage.setItem('pico-best', v); } catch { /* private windows may refuse: then nothing is kept */ } },
};

function showLevels() {
  const best = store.best;
  el('levels').hidden = best < 1;
  document.querySelectorAll('#levels button').forEach((b, i) => { b.hidden = i > best; });
}

/* ------------------------------------------------------------------ messages
 * One line at the top of the window. Each hint is given only once. */
const told = new Set(), says = [];
let sayFor = 0;

function say(text) { says.push(text); }
function tell(key, text) {
  if (told.has(key) || mode !== 'play') return;
  told.add(key);
  say(text);
}

/** Clear the line of news: something else is about to take the whole picture. */
function hush() {
  says.length = 0;
  sayFor = Math.min(sayFor, 0.3);
}

function showMessages(dt) {
  const toast = el('toast');
  if (sayFor > 0) {
    sayFor -= dt;
    if (sayFor <= 0.3) toast.classList.remove('on');
  } else if (says.length) {
    toast.textContent = says.shift();
    toast.classList.add('on');
    sayFor = 2.6 + toast.textContent.length * 0.045;
  }
}

/* ------------------------------------------------------------------ the score line: lives, hazelnuts and powers */
const hud = { lives: -1, nuts: -1, hearts: [...document.querySelectorAll('#lives .heart')], badges: {} };

function buildHud() {
  el('nut-icon').src = nutIcon('nut');
  for (const k of POWERS) {
    const badge = hud.badges[k] = document.createElement('span');
    badge.className = 'power';
    badge.hidden = true;
    badge.style.setProperty('--glow', `rgb(${NUT[k].rgb})`);
    const img = new Image();
    img.src = nutIcon(k); img.alt = '';
    badge.append(img);
    el('powers').append(badge);
  }
}

function showHud() {
  if (hud.lives !== game.lives) {
    hud.lives = game.lives;
    hud.hearts.forEach((h, i) => h.classList.toggle('gone', i >= game.lives));
    el('lives').setAttribute('aria-label', `Lives: ${Math.max(0, game.lives)}`);
  }
  if (hud.nuts !== game.nuts) {
    hud.nuts = game.nuts;
    el('nut-count').textContent = game.nuts;
  }
  for (const k of POWERS) {
    const left = pico.pow[k], badge = hud.badges[k];
    badge.hidden = !(left > 0);
    if (badge.hidden) continue;
    badge.style.setProperty('--left', (left === Infinity ? 1 : left / NUT[k].lasts).toFixed(3));
    badge.classList.toggle('ending', left < 2.5);
  }
}

/* ------------------------------------------------------------------ levels and screens */
function startLevel(i) {
  loadLevel(i);
  mini = null;
  game.lives = 3; game.nuts = game.banked; game.won = false; game.outro = 0;
  placePico(START.x, START.y, START.enter);
  drifting.length = puffs.length = bits.length = 0;
  Input.pressed = false;
  aimCamera(0, true);
}

function play() {
  Input.pressed = false;              // the key that starts the game shouldn't also make Pico jump
  setMode('play');
  says.length = 0; sayFor = 0;
  say(`Level ${game.level + 1} · ${level.name}`);
}

function act(what) {
  if (what === 'pause') {
    if (mode === 'play') { setMode('paused'); Input.release(); }
    else if (mode === 'paused') setMode('play');
  } else if (mode === 'title') {
    Sound.click();
    play();
  } else if (mode === 'paused') {
    Input.pressed = false;
    setMode('play');
  } else if (mode !== 'play' && shownFor > 0.8) {
    Sound.click();
    if (mode === 'clear') startLevel(game.level + 1);
    else if (mode === 'over') startLevel(game.level);
    else { game.banked = 0; startLevel(0); }            // won: once more from the top
    play();
  }
}

/** The level is over, one way or another: 'clear', 'over' or 'win'. */
function finish(how) {
  const eaten = `${game.nuts} hazelnut${game.nuts === 1 ? '' : 's'}`;
  Input.release();
  if (how === 'clear') {
    game.banked = game.nuts;
    store.best = Math.max(store.best, game.level + 1);
    el('clear-kicker').textContent = `Level ${game.level + 1} done · ${eaten}`;
    el('clear-title').textContent = level.after.title;
    el('clear-story').textContent = level.after.story;
    Sound.cleared();
  } else if (how === 'win') {
    el('win-story').textContent = `Pico ate ${eaten} on the way, and now the biggest and brightest of them all is his.`;
    Sound.won();
  } else {
    Sound.over();
  }
  setMode(how);
}

/** Pico has reached the end of the level: it takes him away. */
function leave() {
  game.outro = STEP;
  if (level.exit === 'fall') {
    kick(pico.ground, pico.x, 620);
    word(pico.x, pico.y - 62, 'WHOOPS!');
    Sound.whoops();
  } else {
    pico.carried = 'rise';
    word(GOAL.x, pico.y - 44, 'WHOOSH!');
    Sound.whoosh();
    shake(3);
  }
}

/* ------------------------------------------------------------------ camera */
function aimCamera(dt, snap) {
  const p = pico;
  // look a little ahead of the way Pico is facing
  cam.look = snap ? 60 : damp(cam.look, p.face * 70, 2.2, dt);
  if (snap) {
    cam.focus = START.y;                // if he is still on his way in, wait for him where he will land
    cam.arriving = !p.ground;
  } else if (cam.arriving && !p.ground && !p.swim) {
    // still waiting
  } else if (p.ground || p.swim || p.carried) {
    cam.arriving = false;
    cam.focus = p.y;
  } else {
    // follow the ledge he stands on rather than every hop, unless a jump or a fall takes him far from it
    cam.focus = clamp(cam.focus, p.y - 30, p.y + 140);
  }
  // he stands a little below the middle of the window; swimming he is in the middle, and the prize needs room above him
  cam.drop = snap ? 50 : damp(cam.drop, p.swim ? 12 : mode === 'win' ? 105 : 50, 3, dt);

  const x = clamp(p.x + cam.look - view.ww / 2, 0, Math.max(0, WORLD.w - view.ww));
  // a window taller than the world rests on the bottom of it and shows more sky
  const y = view.wh >= WORLD.h ? WORLD.h - view.wh : clamp(cam.focus - cam.drop - view.wh / 2, 0, WORLD.h - view.wh);
  cam.x = snap ? x : damp(cam.x, x, 7, dt);
  cam.y = snap ? y : damp(cam.y, y, 5, dt);
}

let ducked = false;                   // was Pico already ducking a step ago? He has to duck afresh to go through a door

/** The secret passages of the forest: Pico goes into one by ducking in front of it. */
function seekDoors() {
  const p = pico;
  for (const d of doors) {
    if (Math.abs(p.x - d.x) > 90 || Math.abs(p.y - d.y) > 60) continue;
    tell('door', 'A secret passage! Stand in front of it and press ↓ to go in.');
    if (p.duck && !ducked && p.ground && p.y === d.y && Math.abs(p.x - d.x) < 20) enterMini(d);
  }
  ducked = p.duck;
}

/* ------------------------------------------------------------------ one step, one picture */
function step(dt) {
  if (mini) { stepMini(dt); return; }                 // inside a tree, playing one of the little games: the forest waits
  Input.fire = false; Input.taps.length = 0;

  const playing = mode === 'play' && !game.outro;
  ctl.dir = playing ? Input.dir : 0;
  ctl.jump = playing && Input.jump;
  ctl.down = playing && Input.down;
  ctl.pressed = playing && Input.pressed;
  Input.pressed = false;
  shownFor += dt;
  if (mode === 'win') ctl.pressed = !!pico.ground && shownFor % 0.9 < dt;      // little hops for joy

  stepPico(dt, ctl);
  stepLedges(dt, pico.ground, pico.x, pico.size);
  stepCritters(dt);
  if (mode !== 'play') return;

  stepNuts(dt);
  if (pico.out) {
    if (pico.out > 1.4) finish('over');
  } else if (game.outro) {
    game.outro += dt;
    if (game.outro > 0.3) pico.carried = level.exit;
    if (game.outro > OUTRO[level.exit]) finish('clear');
  } else if (game.won) {
    finish('win');
  } else if (level.reached()) {
    leave();
  } else {
    seekDoors();
  }
}

function draw() {
  if (insideMini()) { drawMini(); return; }

  const k = view.dpr * view.scale, theme = THEMES[level.theme];
  ctx.setTransform(k, 0, 0, k, 0, 0);
  theme.back();

  // the world itself, with the camera snapped to whole pixels so edges stay crisp, and thrown about by any knock
  const q = shaken(), cx = Math.round((cam.x + q.x) * k) / k, cy = Math.round((cam.y + q.y) * k) / k;
  const x0 = cam.x, x1 = cam.x + view.ww;
  ctx.translate(-cx, -cy);
  theme.world(x0, x1);
  drawNuts(x0, x1);
  drawCritters(x0, x1);
  drawHero();
  drawLoose();
  theme.over(x0, x1);
  ctx.translate(cx, cy);

  theme.front();
  drawFlash();
  if (mini) drawIris();
}

/** The tune for what is on the screen: the level's own, the one inside the trees, or none. */
function song() {
  if (mini) return mini.phase === 'intro' || mini.phase === 'play' ? 'tree' : null;
  return mode === 'play' && !pico.out ? level.theme : null;
}

let last = 0, owed = 0;

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;

  for (const what of Input.menu.splice(0)) act(what);

  if (mode !== 'paused') {
    owed += dt;
    while (owed >= STEP) { step(STEP); owed -= STEP; }
    clock += dt;
    animatePico(dt);
    animateScene(dt);
    aimCamera(dt, false);
    showMessages(dt);
  }
  showHud();
  draw();
  Sound.play(song());
  Sound.tick();
}

/* ------------------------------------------------------------------ start */
(function boot() {
  buildHud();
  startLevel(0);
  showLevels();
  Input.listen();

  const press = (id, what) => el(id).addEventListener('click', (e) => { e.currentTarget.blur(); Input.menu.push(what); });
  for (const id of ['start-btn', 'resume-btn', 'next-btn', 'retry-btn', 'again-btn']) press(id, 'go');
  press('pause-btn', 'pause');
  el('mute-btn').addEventListener('click', (e) => { e.currentTarget.blur(); Sound.unlock(); Sound.toggle(); });
  Sound.show();
  document.querySelectorAll('#levels button').forEach((b, i) => b.addEventListener('click', () => {
    b.blur();
    if (mode !== 'title') return;
    game.banked = 0;
    if (i) startLevel(i);
    play();
  }));

  const away = () => { if (mode === 'play') act('pause'); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) away(); });
  addEventListener('blur', away);

  last = performance.now();
  requestAnimationFrame(frame);
})();
