'use strict';
/* Signal Decay: the top of the game. The title, the ship between missions, the missions, and the ending. The campaign
 * is saved after every mission, when leaving the ship for the title, and when the page is closed on the ship. */

const S_TITLE = 0, S_SHIP = 1, S_BATTLE = 2, S_END = 3;

const camp = new_campaign();
const battle = new_battle();
let screen = S_TITLE, menu_at = 0, can_continue = false, clock0 = 0;
let toast = '', toast_t = 0;

function to_title() {
  screen = S_TITLE;
  music_play(MUSIC_TITLE);
  can_continue = has_save();
  menu_at = can_continue ? 0 : 1;
}

function to_ship() {
  const first = !guide_seen();
  if (first) guide_mark_seen();
  ship_ui_open(camp, first);
  screen = S_SHIP;
  music_play(MUSIC_SHIP);
}

/* a save that cannot be written is said, not lost in silence */
function save_now() {
  if (!save_campaign(camp)) { toast = 'Could not save the campaign.'; toast_t = 4; }
}

/* false: leave the game */
function step(dt) {
  const P = app.pressed, out = { sector: 0 };
  switch (screen) {
  case S_TITLE:
    if (P[BTN_UP] && menu_at > (can_continue ? 0 : 1)) menu_at--, sfx(SFX_CLICK);
    if (P[BTN_DOWN] && menu_at < 2) menu_at++, sfx(SFX_CLICK);
    if (P[BTN_A] || P[BTN_START]) {
      sfx(SFX_CLICK);
      if (menu_at === 0) {
        if (load_campaign(camp)) to_ship();
        else { toast = 'The saved campaign cannot be read.'; toast_t = 4; can_continue = false; menu_at = 1; }
      } else if (menu_at === 1) {
        campaign_new(camp, (Math.random() * 4294967296) >>> 0);
        save_now();
        to_ship();
      } else if (menu_at === 2) return false;
    }
    break;
  case S_SHIP:
    switch (ship_ui_step(dt, out)) {
    case SHIP_LAUNCH:
      save_now();
      battle_make(battle, camp, out.sector);
      battle_ui_open(battle);
      screen = S_BATTLE;
      music_play(MUSIC_BATTLE);
      break;
    case SHIP_WON:
      save_now();
      screen = S_END;
      music_play(MUSIC_WIN);
      break;
    case SHIP_TITLE:
      save_now();
      to_title();
      break;
    }
    break;
  case S_BATTLE:
    switch (battle_ui_step(dt)) {
    case 1:
      after_mission(camp, battle);
      save_now();
      if (camp.over) { screen = S_END; music_play(camp.won ? MUSIC_WIN : MUSIC_LOSE); }
      else to_ship();
      break;
    case 2:
      to_title();
      break;
    }
    break;
  case S_END:
    if (P[BTN_A] || P[BTN_START]) { delete_save(); to_title(); sfx(SFX_CLICK); }
    break;
  }
  /* every screen but the battle changes only when a key is pressed: fewer frames once left alone */
  if (screen !== S_BATTLE) app_idle(20);
  return true;
}

function draw_title() {
  bg_draw(BG_TITLE);
  ui_screen();
  const t = app_now() - clock0;
  /* the title, with a flicker of the signal decaying */
  const flick = t % 5 < 0.12 ? 0.5 : 1;
  font(800, 84);
  g.textAlign = ALIGN_CENTER;
  g.textBaseline = 'middle';
  g.strokeStyle = hexa(C_FIRE, 0.8 * flick);
  g.lineWidth = 6;
  g.lineJoin = 'round';
  g.strokeText('SIGNAL DECAY', 640, 120);
  g.fillStyle = hexa(0xe8ecef, flick);
  g.fillText('SIGNAL DECAY', 640, 120);
  ui_bold('A TACTICAL CAMPAIGN OF VOID SALVAGE', 640, 182, 18, C_TEXT, ALIGN_CENTER);
  const items = ['Continue', 'New campaign', 'Quit'];
  ui_panel(520, 470, 240, 150, 0.85);
  for (let i = 0; i < 3; i++) {
    const off = i === 0 && !can_continue;
    if (i === menu_at) { g.fillStyle = hexa(C_AMBER, 0.22); g.fillRect(536, 484 + i * 44, 208, 36); }
    ui_bold(items[i], 640, 502 + i * 44, 17, off ? 0x3a434d : i === menu_at ? C_AMBER : C_TEXT, ALIGN_CENTER);
  }
  ui_hint('Up/Down: choose   Enter: start   M: sound   F: full screen');
}

function draw_end() {
  bg_draw(camp.won ? BG_WIN : BG_LOSE);
  ui_screen();
  ui_panel(340, 470, 600, 200, 0.88);
  ui_bold(camp.won ? 'Signal received' : 'Signal lost', 640, 505, 30, camp.won ? C_GREEN : C_RED, ALIGN_CENTER);
  const alive = crew_alive(camp);
  const s = camp.won ? `Home heard the call on cycle ${camp.cycle}. ${alive} of the crew and ${camp.techs} techs wait for the rescue ship.` :
            (alive ? 'Out of range.' : 'No one is left to send the signal.') + ' The colony ship drifts on, silent.';
  ui_wrap(s, 370, 550, 540, 15, 19, C_TEXT);
  ui_hint('Enter: back to the title');
}

function draw() {
  switch (screen) {
  case S_TITLE: draw_title(); break;
  case S_SHIP: ship_ui_draw(); break;
  case S_BATTLE: battle_ui_draw(); break;
  case S_END: draw_end(); break;
  }
  if (toast_t > 0) {
    ui_screen();
    ui_panel(1040, 12, 228, 32, 0.94);
    ui_text(toast, 1154, 28, 13, C_AMBER, ALIGN_CENTER);
  }
}

/* what went wrong, on the canvas, instead of a black screen */
function show_error(message) {
  g = screen_g;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = '#07090d';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = '#e5484d';
  g.font = Math.round(18 * app.k) + 'px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(message, canvas.width / 2, canvas.height / 2);
}

let last = 0, last_drawn = 0, running = true;

function frame() {
  if (!running) return;
  requestAnimationFrame(frame);
  const t = app_now();
  if (app_should_skip(t, last_drawn)) return;
  app_idle(0);
  app_frame();
  const dt = Math.min(0.05, t - last);
  last = t;
  if (app.pressed[BTN_SELECT]) { toast = sound_toggle(); toast_t = 2; }
  if (toast_t > 0) toast_t -= dt;
  sound_tick();
  if (!step(dt)) {
    running = false;
    location.href = '../index.html';
    return;
  }
  g = screen_g;
  draw();
  last_drawn = t;
}

addEventListener('pagehide', () => { if (screen === S_SHIP) save_campaign(camp); });

async function start() {
  app_fit();
  app.on_resize = () => { art_scale(); bt.layer_ok = false; };
  try {
    await Promise.all([document.fonts.load('600 16px Nunito'), document.fonts.load('800 16px Nunito')]);
    await art_load();
  } catch (e) {
    console.error(e);
    show_error('Signal Decay could not load: ' + e.message);
    return;
  }
  sound_init();
  to_title();
  clock0 = last = app_now();
  requestAnimationFrame(frame);
}

start();
