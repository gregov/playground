'use strict';
/* Signal Decay: the ship between missions. The eight module bays along the spine (repair, power), the four stations
 * the techs work at, the crew roster (the squad, recruits, the memorial), the lab, the deck (purge, buy at the
 * workshop), and the sector map to launch the next mission from. */

const VIEW_BOARD = 0, VIEW_SECTORS = 1, VIEW_DECK = 2, VIEW_PAUSE = 3, VIEW_CREW = 4, VIEW_RECRUIT = 5, VIEW_LAB = 6, VIEW_GUIDE = 7;
const SB_CREW = 0, SB_LAB = 1, SB_DECK = 2, SB_LAUNCH = 3, SB_SIGNAL = 4, NUM_BUTTONS = 5;
const SHIP_STAY = 0, SHIP_LAUNCH = 1, SHIP_WON = 2, SHIP_TITLE = 3;
const ROLES = ['engineer', 'breaker', 'medic'];

const sh = {
  C: null, view: VIEW_BOARD, row: 1, col: 0, sector_at: 0, deck_at: 0, pause_at: 0, crew_at: 0, recruit_at: 0,
  lab_at: 0, guide_at: 0, note: '', note_t: 0, clock0: 0,
};

/* the guide to the ship: each step lights one part of the board, the rest dimmed */
const GUIDE = [
  { x: 10, y: 10, w: 1260, h: 52, title: 'Your goal',
    text: 'Get the signal home. Build 6 signal, then send it from a working Comms Relay before the last cycle runs out. This bar ' +
          'counts the cycles, scrap, fuel, power, signal, free techs and data cores.' },
  { x: 14, y: 78, w: 1252, h: 222, title: 'Modules',
    text: "The ship's eight bays. Enter repairs one that is offline (scrap, sometimes fuel), or switches its power. Each powered module " +
          'takes 1 power; the Solar Array and the Reactor make it. A red frame: the next debris wave hits that one.' },
  { x: 14, y: 310, w: 762, h: 182, title: 'Stations',
    text: 'Enter puts a free tech on a station, or takes them off. Reactor Maintenance: +1 power. Comms Relay: +1 signal a cycle while ' +
          'the relay works. Medbay: the most wounded heals. Hull Patching: stops the next debris wave.' },
  { x: 784, y: 310, w: 492, h: 182, title: 'The menu',
    text: 'Crew: who goes on missions. Lab: research with free techs. Deck: purge cards, buy at the workshop. Launch: board a ' +
          'sector. Send the signal: the end, once it is strong enough. The panel beside says more about the one picked.' },
  { x: 14, y: 494, w: 1262, h: 202, title: 'Log and squad',
    text: 'What happened last cycle, and the squad that boards the next mission: their health, and the blueprints found so far.' },
  { x: 787, y: 415, w: 206, h: 36, title: 'What to do first',
    text: 'Launch a mission: the squad brings back scrap, fuel and data. Each mission takes one cycle, then the debris wave comes. ' +
          'Between missions, power up the ship, repair the Comms Relay and put a tech on its station.' },
];

function sh_say_note(s) { sh.note = s; sh.note_t = 3; }

function ship_ui_open(c, guide) {
  sh.C = c;
  sh.view = guide ? VIEW_GUIDE : VIEW_BOARD;
  sh.guide_at = 0;
  sh.row = 1;
  sh.col = 4 + SB_LAUNCH;
  sh.note = '';
  sh.note_t = 0;
  sh.clock0 = app_now();
  for (let s = 0; s < NUM_SECTORS; s++)
    if (can_launch(c, s)) { sh.sector_at = s; break; }
}

/* ------------------------------------------------------------------ input */
/* The modules are a row, the stations a row below them, the buttons a column right of the stations (row 1, from col
 * NUM_STATIONS on): the arrows go to what is drawn in that direction. */
function board_move(P) {
  const CREW = NUM_STATIONS + SB_CREW, last = NUM_STATIONS + NUM_BUTTONS - 1;
  const below = [0, 1, 2, 2, 3, CREW, CREW, CREW], above = [0, 1, 3, 4];
  let r = sh.row, c = sh.col;
  const button = sh.row === 1 && sh.col >= NUM_STATIONS;
  if (P[BTN_UP]) {
    if (c === CREW && button) r = 0, c = M_COMMS;
    else if (button) c--;
    else if (sh.row === 1) r = 0, c = above[c];
  } else if (P[BTN_DOWN]) {
    if (sh.row === 0) r = 1, c = below[c];
    else if (button && c < last) c++;
  } else if (P[BTN_LEFT]) {
    if (button) c = NUM_STATIONS - 1;
    else if (c > 0) c--;
  } else if (P[BTN_RIGHT]) {
    if (sh.row === 0 ? c < NUM_MODULES - 1 : c < NUM_STATIONS) c++;
  }
  if (r !== sh.row || c !== sh.col) sh.row = r, sh.col = c, sfx(SFX_CLICK);
}

function board_pick() {
  const C = sh.C, why = { text: '' };
  if (sh.row === 0) {
    const m = sh.col;
    if (!C.online[m]) {
      if (!can_repair(C, m, why)) { sh_say_note(why.text); sfx(SFX_NO); return; }
      repair(C, m);
      sfx(SFX_REPAIR);
      sh_say_note('Repaired.');
      return;
    }
    if (m === M_SOLAR || m === M_REACTOR) { sh_say_note('It makes power; it needs none.'); sfx(SFX_NO); return; }
    const was = C.powered[m];
    toggle_power(C, m);
    if (was === C.powered[m]) { sh_say_note('Not enough power: switch something else off.'); sfx(SFX_NO); return; }
    sfx(SFX_CLICK);
    return;
  }
  if (sh.col < NUM_STATIONS) {
    if (!toggle_station(C, sh.col)) { sh_say_note('No tech free.'); sfx(SFX_NO); return; }
    sfx(SFX_CLICK);
    return;
  }
  switch (sh.col - NUM_STATIONS) {
  case SB_DECK: sh.view = VIEW_DECK; sh.deck_at = 0; sfx(SFX_CLICK); break;
  case SB_CREW: sh.view = VIEW_CREW; sh.crew_at = 0; sfx(SFX_CLICK); break;
  case SB_LAB: sh.view = VIEW_LAB; sh.lab_at = C.project >= 0 ? C.project : 0; sfx(SFX_CLICK); break;
  case SB_LAUNCH:
    if (must_drift(C)) { drift_cycle(C); sfx(SFX_TURN); sh_say_note('A cycle goes by.'); break; }
    sh.view = VIEW_SECTORS;
    sfx(SFX_CLICK);
    break;
  case SB_SIGNAL:
    if (!can_signal(C, why)) { sh_say_note(why.text); sfx(SFX_NO); return; }
    send_signal(C);
    break;
  }
}

/* returns SHIP_ and, for a launch, the sector in out.sector */
function ship_ui_step(dt, out) {
  const C = sh.C, P = app.pressed, why = { text: '' };
  if (sh.note_t > 0) sh.note_t -= dt;
  if (C.won) return SHIP_WON;
  switch (sh.view) {
  case VIEW_BOARD:
    board_move(P);
    if (P[BTN_A]) board_pick();
    if (P[BTN_Y]) sh.view = VIEW_GUIDE, sh.guide_at = 0, sfx(SFX_CLICK);
    if (P[BTN_START]) sh.view = VIEW_PAUSE, sh.pause_at = 0, sfx(SFX_CLICK);
    if (C.won) return SHIP_WON;
    break;
  case VIEW_SECTORS:
    if (P[BTN_LEFT] || P[BTN_UP]) sh.sector_at = (sh.sector_at + NUM_SECTORS - 1) % NUM_SECTORS, sfx(SFX_CLICK);
    if (P[BTN_RIGHT] || P[BTN_DOWN]) sh.sector_at = (sh.sector_at + 1) % NUM_SECTORS, sfx(SFX_CLICK);
    if (P[BTN_B]) sh.view = VIEW_BOARD, sfx(SFX_BACK);
    if (P[BTN_A]) {
      if (!can_launch(C, sh.sector_at, why)) { sh_say_note(why.text); sfx(SFX_NO); break; }
      out.sector = sh.sector_at;
      sfx(SFX_CLICK);
      sh.view = VIEW_BOARD;
      return SHIP_LAUNCH;
    }
    break;
  case VIEW_DECK: {
    const n = C.ndeck + 3;
    if (P[BTN_LEFT] && sh.deck_at > 0) sh.deck_at--, sfx(SFX_CLICK);
    if (P[BTN_RIGHT] && sh.deck_at < n - 1) sh.deck_at++, sfx(SFX_CLICK);
    if (P[BTN_UP]) sh.deck_at = sh.deck_at >= C.ndeck ? (C.ndeck ? C.ndeck - 1 : 0) : sh.deck_at >= 4 ? sh.deck_at - 4 : sh.deck_at, sfx(SFX_CLICK);
    if (P[BTN_DOWN]) sh.deck_at = sh.deck_at + 4 < C.ndeck ? sh.deck_at + 4 : sh.deck_at < C.ndeck ? C.ndeck : sh.deck_at, sfx(SFX_CLICK);
    if (sh.deck_at >= n) sh.deck_at = n - 1;
    if (P[BTN_B]) sh.view = VIEW_BOARD, sfx(SFX_BACK);
    if (P[BTN_X] && sh.deck_at < C.ndeck) {
      if (purge_card(C, sh.deck_at)) { sfx(SFX_REPAIR); sh_say_note('Purged from the deck.'); }
      else { sh_say_note(C.ndeck <= 5 ? 'The deck cannot go below 5 cards.' : 'Not enough scrap: 2 needed.'); sfx(SFX_NO); }
    }
    if (P[BTN_A] && sh.deck_at >= C.ndeck) {
      const i = sh.deck_at - C.ndeck;
      if (!working(C, M_WORKSHOP)) { sh_say_note('The workshop must be online and powered.'); sfx(SFX_NO); }
      else if (C.shop[i] < 0) { sh_say_note('Sold.'); sfx(SFX_NO); }
      else if (buy_card(C, i)) { sfx(SFX_REPAIR); sh_say_note('Added to the deck.'); sh.deck_at++; }
      else { sh_say_note('Not enough scrap.'); sfx(SFX_NO); }
    }
    break;
  }
  case VIEW_CREW:
    if (P[BTN_UP] && sh.crew_at > 0) sh.crew_at--, sfx(SFX_CLICK);
    if (P[BTN_DOWN] && sh.crew_at < C.ncrew - 1) sh.crew_at++, sfx(SFX_CLICK);
    if (P[BTN_B]) sh.view = VIEW_BOARD, sfx(SFX_BACK);
    if (P[BTN_A] && C.ncrew) {
      if (toggle_squad(C, sh.crew_at, why)) sfx(SFX_CLICK);
      else { sh_say_note(why.text); sfx(SFX_NO); }
    }
    if (P[BTN_X]) {
      if (can_recruit(C, why)) { sh.view = VIEW_RECRUIT; sh.recruit_at = 0; sfx(SFX_CLICK); }
      else { sh_say_note(why.text); sfx(SFX_NO); }
    }
    break;
  case VIEW_RECRUIT:
    if (P[BTN_LEFT] && sh.recruit_at > 0) sh.recruit_at--, sfx(SFX_CLICK);
    if (P[BTN_RIGHT] && sh.recruit_at < 2) sh.recruit_at++, sfx(SFX_CLICK);
    if (P[BTN_B]) sh.view = VIEW_CREW, sfx(SFX_BACK);
    if (P[BTN_A]) {
      recruit(C, U_ENGINEER + sh.recruit_at);
      sh.crew_at = C.ncrew - 1;
      sh.view = VIEW_CREW;
      sfx(SFX_REPAIR);
      sh_say_note('A tech takes up the gear.');
    }
    break;
  case VIEW_LAB:
    if (P[BTN_UP] && sh.lab_at > 0) sh.lab_at--, sfx(SFX_CLICK);
    if (P[BTN_DOWN] && sh.lab_at < R_COUNT - 1) sh.lab_at++, sfx(SFX_CLICK);
    if (P[BTN_LEFT]) { if (set_lab(C, C.lab - 1)) sfx(SFX_CLICK); else sfx(SFX_NO); }
    if (P[BTN_RIGHT]) {
      if (set_lab(C, C.lab + 1)) sfx(SFX_CLICK);
      else { sh_say_note('No tech free: take one off a station first.'); sfx(SFX_NO); }
    }
    if (P[BTN_B]) sh.view = VIEW_BOARD, sfx(SFX_BACK);
    if (P[BTN_A]) {
      if (can_research(C, sh.lab_at, why)) { start_research(C, sh.lab_at); sfx(SFX_SCAN); sh_say_note('The lab turns to it.'); }
      else { sh_say_note(why.text); sfx(SFX_NO); }
    }
    break;
  case VIEW_PAUSE:
    if (P[BTN_UP] && sh.pause_at > 0) sh.pause_at--, sfx(SFX_CLICK);
    if (P[BTN_DOWN] && sh.pause_at < 2) sh.pause_at++, sfx(SFX_CLICK);
    if (P[BTN_B] || P[BTN_START]) sh.view = VIEW_BOARD, sfx(SFX_BACK);
    if (P[BTN_A]) {
      sfx(SFX_CLICK);
      if (sh.pause_at === 2) return SHIP_TITLE;
      sh.view = sh.pause_at === 1 ? VIEW_GUIDE : VIEW_BOARD;
      sh.guide_at = 0;
    }
    break;
  case VIEW_GUIDE: {
    const last = GUIDE.length - 1;
    if (P[BTN_START] || (P[BTN_A] && sh.guide_at === last)) sh.view = VIEW_BOARD, sfx(SFX_BACK);
    else if ((P[BTN_A] || P[BTN_RIGHT]) && sh.guide_at < last) sh.guide_at++, sfx(SFX_CLICK);
    else if ((P[BTN_B] || P[BTN_LEFT]) && sh.guide_at > 0) sh.guide_at--, sfx(SFX_CLICK);
    break;
  }
  }
  return SHIP_STAY;
}

/* ------------------------------------------------------------------ drawing */
function BAY_X(m) { return 20 + m * 156; }
const BAY_Y = 84, BAY_W = 148, BAY_H = 210;

function stat(icon, text, x, color) {
  ui_icon(icon, x + 14, 36);
  ui_bold(text, x + 34, 36, 15, color, ALIGN_LEFT);
}

function draw_ship_top() {
  const C = sh.C;
  ui_panel(10, 10, 1260, 52, 0.88);
  ui_bold(`Cycle ${C.cycle} / ${C.cycles_max}`, 26, 36, 17, C.cycles_max - C.cycle < 3 ? C_RED : C_TEXT, ALIGN_LEFT);
  stat('salvage', 'Scrap ' + C.scrap, 210, C_TEXT);
  stat('fuel', 'Fuel ' + C.fuel, 380, C_TEXT);
  stat('power', `Power ${power_used(C)} / ${power_made(C)}`, 540, C_CYAN);
  stat('decompression', `Signal ${C.signal} / ${SIGNAL_NEEDED}`, 740, C.signal >= SIGNAL_NEEDED ? C_GREEN : C_AMBER);
  stat('survivor', `Techs ${techs_free(C)}/${C.techs}`, 930, C_TEXT);
  stat('blueprint', 'Data ' + C.data, 1110, C_CYAN);
}

function draw_bays() {
  const C = sh.C, now = app_now() - sh.clock0;
  /* the links between neighbours that work together */
  const pairs = [[M_SOLAR, M_HYDRO], [M_SMELTER, M_WORKSHOP]];
  for (const [a, b] of pairs) {
    const on = linked(C, a, b);
    const x0 = BAY_X(a) + BAY_W - 6, x1 = BAY_X(b) + 6, y = BAY_Y + 96;
    g.strokeStyle = hexa(on ? C_CYAN : C_EDGE, on ? 0.7 + 0.3 * Math.sin(now * 4) : 1);
    g.lineWidth = on ? 6 : 3;
    g.beginPath();
    g.moveTo(x0, y);
    g.lineTo(x1, y);
    g.stroke();
  }
  for (let m = 0; m < NUM_MODULES; m++) {
    const x = BAY_X(m), y = BAY_Y;
    const focus = sh.view === VIEW_BOARD && sh.row === 0 && sh.col === m;
    ui_panel(x, y, BAY_W, BAY_H, 0.9);
    if (m === C.debris_target) ui_frame(x, y, BAY_W, BAY_H, C_RED, 2);
    if (focus) ui_frame(x - 3, y - 3, BAY_W + 6, BAY_H + 6, C_AMBER, 3);
    ui_bold(MODULES[m].name, x + BAY_W / 2, y + 16, 12, C_TEXT, ALIGN_CENTER);
    const p = pic('module:' + MODULES[m].art + ':' + (working(C, m) ? 'on' : 'off'));
    if (p) pic_draw(p, x + (BAY_W - p.w) / 2, y + 30, C.online[m] ? 1 : 0.6);
    else {
      g.fillStyle = hexa(working(C, m) ? 0x1d3a3a : 0x1b2129);
      g.fillRect(x + 14, y + 30, 120, 120);
    }
    if (m === C.debris_target) {
      g.fillStyle = hexa(C_RED, 0.85);
      g.fillRect(x + 14, y + 132, BAY_W - 28, 18);
      ui_bold('DEBRIS WAVE NEXT', x + BAY_W / 2, y + 141, 10, 0xffffff, ALIGN_CENTER);
    }
    if (!C.online[m]) {
      const s = MODULES[m].fuel ? `Repair: ${repair_cost(C, m)} scrap, ${MODULES[m].fuel} fuel` : `Repair: ${repair_cost(C, m)} scrap`;
      ui_text('OFFLINE', x + BAY_W / 2, y + 166, 12, C_RED, ALIGN_CENTER);
      ui_text(s, x + BAY_W / 2, y + 186, 11, can_repair(C, m) ? C_AMBER : C_DIM, ALIGN_CENTER);
    } else if (m === M_SOLAR || m === M_REACTOR) {
      ui_text('ONLINE', x + BAY_W / 2, y + 166, 12, C_GREEN, ALIGN_CENTER);
      ui_text(m === M_SOLAR ? '+1 power' : C.fuel > 0 ? '+3 power' : '+1 power (no fuel)', x + BAY_W / 2, y + 186, 11, C_CYAN, ALIGN_CENTER);
    } else {
      ui_text(C.powered[m] ? 'ONLINE' : 'UNPOWERED', x + BAY_W / 2, y + 166, 12, C.powered[m] ? C_GREEN : C_AMBER, ALIGN_CENTER);
      ui_text(C.powered[m] ? 'Enter: switch off' : 'Enter: power it', x + BAY_W / 2, y + 186, 11, C_DIM, ALIGN_CENTER);
    }
  }
}

function draw_stations() {
  const C = sh.C;
  for (let s = 0; s < NUM_STATIONS; s++) {
    const x = 20 + s * 190, y = 316;
    const focus = sh.view === VIEW_BOARD && sh.row === 1 && sh.col === s;
    ui_panel(x, y, 180, 170, 0.9);
    if (focus) ui_frame(x - 3, y - 3, 186, 176, C_AMBER, 3);
    ui_bold(STATION_NAMES[s], x + 90, y + 16, 12, C_TEXT, ALIGN_CENTER);
    const p = pic('station:' + s + ':' + (C.station[s] ? 'staffed' : 'empty'));
    if (p) pic_draw(p, x + (180 - p.w) / 2, y + 30, 1);
    else {
      g.fillStyle = hexa(C.station[s] ? 0x2a3a22 : 0x1b2129);
      g.fillRect(x + 15, y + 30, 150, 100);
    }
    ui_text(C.station[s] ? 'A tech is on it' : 'Empty', x + 90, y + 152, 12, C.station[s] ? C_GREEN : C_DIM, ALIGN_CENTER);
  }
  const lab = C.project >= 0 ? `Lab: ${C.progress[C.project]}/${RESEARCH[C.project].cost}` : 'Lab: idle';
  const labels = ['Crew', lab, 'Deck', must_drift(C) ? 'Drift a cycle' : 'Launch a mission', 'Send the signal'];
  for (let b = 0; b < NUM_BUTTONS; b++) {
    const x = 790, y = 316 + b * 34;
    const focus = sh.view === VIEW_BOARD && sh.row === 1 && sh.col === NUM_STATIONS + b;
    ui_panel(x, y, 200, 30, 0.92);
    if (focus) ui_frame(x - 3, y - 3, 206, 36, C_AMBER, 3);
    const c = b === SB_SIGNAL ? (can_signal(C) ? C_GREEN : C_DIM) : C_AMBER;
    ui_bold(labels[b], x + 100, y + 15, 14, c, ALIGN_CENTER);
  }
}

function draw_info() {
  const C = sh.C, col = sh.col;
  let s = '', title = '';
  if (sh.row === 0) {
    title = MODULES[col].name;
    s = MODULES[col].text + (col === C.debris_target ? ' The next debris wave strikes it unless the patch team is out.' : '');
  } else if (col < NUM_STATIONS) {
    title = STATION_NAMES[col];
    s = STATION_TEXT[col] + ' Enter: put a tech on it, or take them off.';
  } else if (col === NUM_STATIONS + SB_CREW) {
    title = 'Crew';
    s = `${C.ncrew} aboard, ${squad_size(C)} in the squad. Pick who goes; recruit a free tech; remember the lost.`;
  } else if (col === NUM_STATIONS + SB_LAB) {
    title = 'Lab';
    if (C.project >= 0)
      s = `${RESEARCH[C.project].name}: ${C.progress[C.project]} of ${RESEARCH[C.project].cost}, ${research_rate(C)} a cycle with ${C.lab} tech${C.lab === 1 ? '' : 's'}.`;
    else s = 'Nothing under study. Put techs in the lab and choose a project.';
  } else if (col === NUM_STATIONS + SB_DECK) {
    title = 'Deck';
    s = `${C.ndeck} cards. Purge what slows you down (2 scrap); the workshop sells new ones.`;
  } else if (col === NUM_STATIONS + SB_LAUNCH && must_drift(C)) {
    title = 'Drift a cycle';
    s = 'No sector can be boarded. Wait a cycle: the debris wave, the healing and the signal still come.';
  } else if (col === NUM_STATIONS + SB_LAUNCH) {
    title = 'Launch';
    s = 'Pick a sector and board it. Each mission takes a cycle; then the debris wave comes.';
  } else {
    title = 'Send the signal';
    const why = { text: '' };
    if (can_signal(C, why)) s = 'The relay is ready. Call home and end the campaign.';
    else s = why.text;
  }
  ui_panel(1000, 316, 270, 170, 0.92);
  ui_bold(title, 1014, 336, 14, C_AMBER, ALIGN_LEFT);
  ui_wrap(s, 1014, 360, 244, 12, 15, C_TEXT);
}

function draw_news() {
  const C = sh.C;
  ui_panel(20, 500, 750, 190, 0.9);
  ui_bold("Ship's log", 36, 520, 13, C_DIM, ALIGN_LEFT);
  let y = 546;
  for (let i = 0; i < C.nnews; i++) y += ui_wrap(C.news[i], 36, y, 720, 13, 16, C_TEXT) + 6;
  ui_panel(790, 500, 480, 190, 0.9);
  ui_bold('Squad', 806, 516, 12, C_DIM, ALIGN_LEFT);
  let shown = 0;
  for (let i = 0; i < C.ncrew && shown < MAX_SQUAD; i++) {
    const cr = C.crew[i];
    if (!cr.squad || !crew_ready(cr)) continue;
    const x = 806 + shown++ * 156, y = 528;
    pic_draw(pic('portrait:' + ROLES[cr.kind]), x, y, 1);
    ui_bold(cr.name, x + 68, y + 10, 11, C_TEXT, ALIGN_LEFT);
    ui_text(RANK_NAMES[crew_rank(cr)] + ' ' + UNITS[cr.kind].name, x + 68, y + 28, 10, C_DIM, ALIGN_LEFT);
    ui_text(`Health ${cr.hp}/${cr.maxhp}`, x + 68, y + 46, 10, cr.hp < cr.maxhp ? C_AMBER : C_GREEN, ALIGN_LEFT);
  }
  if (!shown) ui_text('No one fit is picked: open Crew.', 806, 560, 12, C_RED, ALIGN_LEFT);
  let by = 622;
  ui_bold('Blueprints', 806, by, 12, C_DIM, ALIGN_LEFT);
  by += 20;
  let n = 0;
  for (let k = 0; k < BP_COUNT; k++)
    if (C.blueprints & 1 << k) { ui_text(BLUEPRINT_NAMES[k], 806 + (n % 2) * 232, by + Math.trunc(n / 2) * 18, 11, C_CYAN, ALIGN_LEFT); n++; }
  if (!n) ui_text('None yet: push deeper into a vault.', 806, by, 11, C_DIM, ALIGN_LEFT);
}

const RING_X = 645, RING_Y = 400, RING_R = 255;

function sector_pos(s) {
  const a = -Math.PI / 2 + s * TAU / NUM_SECTORS;
  return [RING_X + Math.cos(a) * RING_R, RING_Y + Math.sin(a) * RING_R * 0.92];
}

function draw_sectors() {
  const C = sh.C;
  for (let i = 0; i < NUM_SECTORS; i++) {
    const [x, y] = sector_pos(i);
    const st = C.sector[i];
    const c = st & SEC_SEALED ? C_RED : st & SEC_FROZEN ? C_CYAN : st & SEC_SCORCHED ? C_FIRE : C_AMBER;
    g.fillStyle = hexa(C_PANEL, 0.9);
    g.beginPath();
    g.arc(x, y, 24, 0, TAU);
    g.fill();
    g.strokeStyle = hexa(c);
    g.lineWidth = i === sh.sector_at ? 5 : 2;
    g.stroke();
    ui_bold(String(i + 1), x, y + 1, 18, c, ALIGN_CENTER);
    ui_bold(SECTOR_NAMES[i], x, y + 40, 14, i === sh.sector_at ? C_AMBER : C_TEXT, ALIGN_CENTER);
  }
  const i = sh.sector_at, st = C.sector[i];
  ui_panel(980, 90, 280, 290, 0.93);
  ui_bold(SECTOR_NAMES[i], 996, 114, 18, C_AMBER, ALIGN_LEFT);
  let y = 140;
  y += ui_wrap(SECTOR_TEXT[i], 996, y, 250, 13, 16, C_TEXT) + 8;
  if (st & SEC_SEALED) y += ui_wrap('Sealed for good after a cascade breach.', 996, y, 250, 13, 16, C_RED) + 6;
  if (st & SEC_FROZEN) y += ui_wrap('Frozen: needs Thermal Gear in the deck. Ice everywhere.', 996, y, 250, 13, 16, C_CYAN) + 6;
  if (st & SEC_SCORCHED) y += ui_wrap('Scorched: debris and soot.', 996, y, 250, 13, 16, C_FIRE) + 6;
  const visits = C.visits[i] < 2 ? `Visited ${C.visits[i]} times. Its vault is still there.` : `Visited ${C.visits[i]} times. Its vault is gone.`;
  y += ui_wrap(visits, 996, y, 250, 13, 16, C_DIM) + 6;
  ui_wrap(`Air for the mission: ${mission_air(C)} rounds.`, 996, y, 250, 13, 16, C_GREEN);
  ui_bold('Choose a sector', 40, 40, 24, C_TEXT, ALIGN_LEFT);
}

function draw_deck() {
  const C = sh.C;
  g.fillStyle = hexa(C_VOID, 0.96);
  g.fillRect(0, 0, 1280, 720);
  ui_bold('Deck', 40, 40, 24, C_TEXT, ALIGN_LEFT);
  ui_text(`${C.ndeck} cards   Scrap ${C.scrap}`, 140, 42, 15, C_DIM, ALIGN_LEFT);
  for (let i = 0; i < C.ndeck; i++) {
    const x = 40 + (i % 4) * 190, y = 80 + Math.trunc(i / 4) * 34;
    const c = CARDS[C.deck[i]], on = sh.deck_at === i;
    g.fillStyle = hexa(on ? C_AMBER : C_PANEL, on ? 0.25 : 0.9);
    g.fillRect(x, y, 180, 28);
    g.fillStyle = hexa(card_color(c.type));
    g.fillRect(x, y, 5, 28);
    ui_text(c.name, x + 14, y + 14, 13, on ? C_AMBER : C_TEXT, ALIGN_LEFT);
  }
  const sy = 520, open = working(C, M_WORKSHOP);
  ui_bold(open ? 'Workshop' : 'Workshop (offline)', 40, sy, 16, open ? C_AMBER : C_DIM, ALIGN_LEFT);
  for (let i = 0; i < 3; i++) {
    const x = 40 + i * 250, y = sy + 20, on = sh.deck_at === C.ndeck + i;
    g.fillStyle = hexa(on ? C_AMBER : C_PANEL, on ? 0.25 : 0.9);
    g.fillRect(x, y, 240, 40);
    if (C.shop[i] < 0) { ui_text('Sold', x + 120, y + 20, 13, C_DIM, ALIGN_CENTER); continue; }
    ui_text(`${CARDS[C.shop[i]].name}: ${CARDS[C.shop[i]].price} scrap`, x + 120, y + 20, 13, on ? C_AMBER : C_TEXT, ALIGN_CENTER);
  }
  const card = sh.deck_at < C.ndeck ? C.deck[sh.deck_at] : C.shop[sh.deck_at - C.ndeck];
  if (card >= 0) ui_card(card, 1060, 90, true);
}

function draw_crew_view() {
  const C = sh.C;
  g.fillStyle = hexa(C_VOID, 0.96);
  g.fillRect(0, 0, 1280, 720);
  ui_bold('Crew', 40, 40, 24, C_TEXT, ALIGN_LEFT);
  ui_text(`${C.ncrew} of ${MAX_ROSTER} aboard   Squad ${squad_size(C)} of ${MAX_SQUAD}   Free techs ${techs_free(C)}`, 140, 42, 15, C_DIM, ALIGN_LEFT);
  for (let i = 0; i < C.ncrew; i++) {
    const cr = C.crew[i], x = 40, y = 76 + i * 92, on = sh.crew_at === i;
    ui_panel(x, y, 760, 84, 0.92);
    if (on) ui_frame(x - 2, y - 2, 764, 88, C_AMBER, 3);
    pic_draw(pic('portrait:' + ROLES[cr.kind]), x + 10, y + 10, crew_ready(cr) ? 1 : 0.5);
    ui_bold(cr.name, x + 88, y + 22, 16, on ? C_AMBER : C_TEXT, ALIGN_LEFT);
    ui_text(`${RANK_NAMES[crew_rank(cr)]} ${UNITS[cr.kind].name}   Missions ${cr.missions}   Move ${cr.move}`, x + 88, y + 48, 13, C_DIM, ALIGN_LEFT);
    ui_bar(x + 88, y + 62, 200, 8, cr.hp / cr.maxhp, cr.hp * 2 >= cr.maxhp ? C_GREEN : C_RED);
    ui_text(`${cr.hp}/${cr.maxhp}`, x + 296, y + 66, 11, C_TEXT, ALIGN_LEFT);
    const status = !crew_ready(cr) ? 'Recovering' : cr.squad ? 'In the squad' : 'Ready';
    ui_bold(status, x + 740, y + 42, 15, !crew_ready(cr) ? C_RED : cr.squad ? C_GREEN : C_DIM, ALIGN_RIGHT);
  }
  if (!C.ncrew) ui_text('No crew aboard. Recruit a free tech with L.', 40, 100, 15, C_RED, ALIGN_LEFT);
  /* the memorial */
  ui_panel(830, 76, 410, 560, 0.92);
  ui_bold('Memorial', 850, 100, 16, C_DIM, ALIGN_LEFT);
  if (!C.nfallen) ui_text('No one lost yet.', 850, 132, 13, C_DIM, ALIGN_LEFT);
  for (let i = 0; i < C.nfallen; i++) {
    const f = C.fallen[i], y = 132 + i * 40;
    ui_bold(f.name, 850, y, 13, C_TEXT, ALIGN_LEFT);
    ui_text(`${UNITS[f.kind].name}, ${f.missions} mission${f.missions === 1 ? '' : 's'}, lost in the ${SECTOR_NAMES[f.sector]} on cycle ${f.cycle}`,
            850, y + 17, 10, C_DIM, ALIGN_LEFT);
  }
  if (sh.view === VIEW_RECRUIT) {
    g.fillStyle = hexa(C_VOID, 0.7);
    g.fillRect(0, 0, 1280, 720);
    ui_panel(340, 230, 600, 230, 0.97);
    ui_bold('Which gear does the tech take up?', 640, 260, 18, C_AMBER, ALIGN_CENTER);
    const what = ['Welds doors, fights from cover', 'Pushes, rams, moves fast', 'Patches up the crew'];
    for (let k = 0; k < 3; k++) {
      const x = 370 + k * 185, y = 290;
      if (k === sh.recruit_at) ui_frame(x - 3, y - 3, 176, 146, C_AMBER, 3);
      pic_draw(pic('portrait:' + ROLES[k]), x + 53, y + 8, 1);
      ui_bold(UNITS[k].name, x + 85, y + 92, 15, k === sh.recruit_at ? C_AMBER : C_TEXT, ALIGN_CENTER);
      ui_text(what[k], x + 85, y + 116, 10, C_DIM, ALIGN_CENTER);
    }
  }
}

function draw_lab() {
  const C = sh.C;
  g.fillStyle = hexa(C_VOID, 0.96);
  g.fillRect(0, 0, 1280, 720);
  ui_bold('Lab', 40, 40, 24, C_TEXT, ALIGN_LEFT);
  ui_text(`Techs in the lab: ${C.lab} (Left/Right)   Progress ${research_rate(C)} a cycle${C.lab && working(C, M_WORKSHOP) ? ' (the workshop helps)' : ''}   Data cores ${C.data}   Free techs ${techs_free(C)}`,
          110, 42, 14, C_DIM, ALIGN_LEFT);
  for (let r = 0; r < R_COUNT; r++) {
    const ri = RESEARCH[r], x = 40, y = 74 + r * 52;
    const on = sh.lab_at === r, done = has_research(C, r), current = C.project === r;
    ui_panel(x, y, 760, 46, 0.92);
    if (on) ui_frame(x - 2, y - 2, 764, 50, C_AMBER, 3);
    ui_bold(ri.name, x + 14, y + 23, 15, done ? C_GREEN : on ? C_AMBER : C_TEXT, ALIGN_LEFT);
    ui_bar(x + 250, y + 19, 200, 8, C.progress[r] / ri.cost, done ? C_GREEN : C_CYAN);
    const why = { text: '' };
    let status;
    if (done) status = 'Done';
    else if (current) status = 'Under study';
    else if (can_research(C, r, why)) status = (C.funded >> r & 1) || !ri.data ? 'Ready' : 'Ready: uses data';
    else status = why.text;
    ui_text(`${C.progress[r]}/${ri.cost}`, x + 462, y + 23, 12, C_TEXT, ALIGN_LEFT);
    ui_text(status, x + 746, y + 23, 12, done ? C_GREEN : current ? C_CYAN : C_DIM, ALIGN_RIGHT);
  }
  const ri = RESEARCH[sh.lab_at];
  ui_panel(830, 74, 410, 300, 0.92);
  ui_bold(ri.name, 850, 100, 18, C_AMBER, ALIGN_LEFT);
  let y = 130;
  y += ui_wrap(ri.text, 850, y, 370, 14, 18, C_TEXT) + 10;
  const takes = ri.data ? `Takes ${ri.cost} tech-cycles and ${ri.data} data core${ri.data === 1 ? '' : 's'}, paid when it starts.` :
                `Takes ${ri.cost} tech-cycles.`;
  y += ui_wrap(takes, 850, y, 370, 13, 17, C_DIM) + 8;
  if (ri.needs >= 0) ui_wrap(`Needs ${RESEARCH[ri.needs].name} first.`, 850, y, 370, 13, 17, has_research(C, ri.needs) ? C_GREEN : C_RED);
  ui_wrap('Data cores come from hacked terminals and cracked vaults; relics hold one each.', 850, 330, 370, 11, 14, C_DIM);
}

function draw_guide() {
  const s = GUIDE[sh.guide_at];
  g.fillStyle = hexa(C_VOID, 0.75);
  g.fillRect(0, 0, 1280, s.y);
  g.fillRect(0, s.y + s.h, 1280, 720 - s.y - s.h);
  g.fillRect(0, s.y, s.x, s.h);
  g.fillRect(s.x + s.w, s.y, 1280 - s.x - s.w, s.h);
  ui_frame(s.x, s.y, s.w, s.h, C_AMBER, 3);
  /* the text away from the part it is about */
  const y = s.y > 300 ? 90 : 470;
  ui_panel(340, y, 600, 140, 0.97);
  ui_bold(s.title, 360, y + 24, 18, C_AMBER, ALIGN_LEFT);
  ui_text(`Guide to the ship  ${sh.guide_at + 1}/${GUIDE.length}`, 920, y + 24, 12, C_DIM, ALIGN_RIGHT);
  ui_wrap(s.text, 360, y + 54, 560, 14, 18, C_TEXT);
}

function ship_ui_draw() {
  if (sh.view === VIEW_SECTORS) {
    bg_draw(BG_SECTORS);
    ui_screen();
    draw_sectors();
    if (sh.note_t > 0) { ui_panel(340, 640, 600, 34, 0.92); ui_text(sh.note, 640, 657, 14, C_AMBER, ALIGN_CENTER); }
    ui_hint('Left/Right: sector   Enter: launch   Backspace: back');
    return;
  }
  bg_draw(BG_BOARD);
  ui_screen();
  draw_ship_top();
  draw_bays();
  draw_stations();
  draw_info();
  draw_news();
  if (sh.view === VIEW_DECK) {
    draw_deck();
    ui_hint('Arrows: choose   L: purge a card (2 scrap)   Enter: buy from the workshop   Backspace: back');
  } else if (sh.view === VIEW_CREW || sh.view === VIEW_RECRUIT) {
    draw_crew_view();
    ui_hint(sh.view === VIEW_RECRUIT ? 'Left/Right: gear   Enter: recruit   Backspace: back' :
            'Up/Down: choose   Enter: in or out of the squad   L: recruit a free tech   Backspace: back');
  } else if (sh.view === VIEW_LAB) {
    draw_lab();
    ui_hint('Up/Down: project   Enter: study it   Left/Right: techs in the lab   Backspace: back');
  } else if (sh.view === VIEW_GUIDE) {
    draw_guide();
    ui_hint(sh.guide_at === GUIDE.length - 1 ? 'Enter: close   Backspace/Left: back   Esc: close' :
            'Enter/Right: next   Backspace/Left: back   Esc: close');
  } else ui_hint('Arrows: choose   Enter: repair, power, staff, open   E: guide   Esc: menu');
  if (sh.view === VIEW_PAUSE) {
    g.fillStyle = hexa(C_VOID, 0.7);
    g.fillRect(0, 0, 1280, 720);
    ui_panel(440, 250, 400, 190, 0.97);
    const items = ['Resume', 'Guide to the ship', 'Save and quit to the title'];
    for (let i = 0; i < 3; i++) {
      if (i === sh.pause_at) { g.fillStyle = hexa(C_AMBER, 0.2); g.fillRect(460, 290 + i * 44, 360, 34); }
      ui_text(items[i], 640, 307 + i * 44, 15, i === sh.pause_at ? C_AMBER : C_TEXT, ALIGN_CENTER);
    }
  }
  if (sh.note_t > 0) { ui_panel(340, 452, 600, 34, 0.92); ui_text(sh.note, 640, 469, 14, C_AMBER, ALIGN_CENTER); }
}
