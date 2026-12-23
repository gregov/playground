'use strict';
/* Signal Decay: the battle screen. The map in isometric view, what every threat will do this round, the crew on the
 * left, the log on the right and the action bar at the bottom: three things every crew member can do, the cards in
 * hand, and the extraction when someone stands on the dock.
 *
 * Keys: Left and Right along the bar (held, it runs on; past either end, round to the other), the hovered action's aim
 * shown on the map, Enter to pick; then the arrows aim (up is north, the top right of the screen) or move the cursor,
 * Enter to do it, Backspace to go back. [ and ] change crew member, L looks around, E ends the turn. */

const MODE_BAR = 0, MODE_TILE = 1, MODE_DIR = 2, MODE_LOOK = 3, MODE_EXTRACT = 4, MODE_PAUSE = 5, MODE_RESULT = 6;
const BI_MOVE = 0, BI_ROLE = 1, BI_USE = 2, BI_CARD = 3, BI_EXTRACT = 4;

const bt = {
  B: null, sel: 0, mode: MODE_BAR, bar_at: 0, cx: 0, cy: 0, aim: 0, pause_at: 0,
  bar: [], note: '', note_t: 0, clock_t0: 0, busy: 0, end_armed: false, hover_move: false, hover_aim: false,
  ax: [], ay: [], seen_units: 0,
  reach_d: [],
  fx: [],
  floor_layer: null, floor_seen: '', layer_ok: false,
  last_crew: 0, last_hostiles: 0, last_crew_hp: 0,
};

const FLOOR_ART = ['', 'hull', 'hull-lit', 'grate', 'scorch', 'frost', 'ice', 'cracked', 'breach', 'coolant', 'electric',
                   'vault', 'glass', 'dock'];
const FLOOR_TEXT = [
  'Open space.', 'Hull plating.', 'Hull plating.', 'A floor grate.', 'Scorched plating.', 'Frost.',
  'Ice: whoever steps or is pushed onto it slides on.', 'Cracked: a meteor strike here opens a breach.',
  'Breach: open to space. Whoever is pushed in is lost; it pulls on everyone in line, 3 tiles.',
  'A coolant spill.', 'Live floor: 1 damage to whoever ends the round here.', "The vault's floor.",
  'A glass floor panel.', 'The dock: extract from here.',
];
const WALL_ART = ['', 'hull', 'door', 'door-open', 'welded', 'glass', 'glass-cracked', 'airlock', 'airlock-open'];
const PROP_ART = ['', 'crate', 'crates', 'pipe-n', 'pipe-w', 'cryo', 'cryo-burst', 'gas', 'oxygen', 'terminal',
                  'terminal-hacked', 'junction', 'pod', 'pod', 'vault', 'vault-open', 'fuel', 'scrap', 'debris', 'crate',
                  'console'];
const ROLE_ART = ['engineer', 'breaker', 'medic', '', '', ''];
const DIR_WORDS = ['north', 'east', 'south', 'west'];

function bt_say_note(s) { bt.note = s; bt.note_t = 3; }

function alive_crew(u) { const t = bt.B.units[u]; return t.alive && !t.escaped && UNITS[t.kind].crew; }

function pick_crew(step) {
  const B = bt.B;
  for (let k = 0; k < B.nunits; k++) {
    bt.sel = (bt.sel + step + B.nunits) % B.nunits;
    if (alive_crew(bt.sel)) return;
    if (!step) step = 1;
  }
}

function count_standing() {
  const B = bt.B, n = { crew: 0, hostiles: 0, crew_hp: 0 };
  for (let i = 0; i < B.nunits; i++) {
    const t = B.units[i];
    if (!t.alive || t.escaped) continue;
    if (UNITS[t.kind].crew) n.crew++, n.crew_hp += t.hp;
    else n.hostiles++;
  }
  return n;
}

/* what changed since the last frame, heard */
function listen() {
  const n = count_standing();
  if (n.crew < bt.last_crew) sfx(SFX_CREW_DOWN);
  else if (n.crew_hp < bt.last_crew_hp) sfx(SFX_HIT);
  if (n.hostiles < bt.last_hostiles) sfx(SFX_DRONE_DOWN);
  bt.last_crew = n.crew, bt.last_hostiles = n.hostiles, bt.last_crew_hp = n.crew_hp;
  music_intensity(bt.B.gauge >= 0 ? 1 : 0);
}

function battle_ui_open(b) {
  bt.B = b;
  bt.sel = 0;
  pick_crew(0);
  bt.mode = MODE_BAR;
  bt.bar_at = 0;
  bt.fx = [];
  bt.note = '';
  bt.note_t = 0;
  bt.busy = 0;
  bt.end_armed = bt.hover_move = bt.hover_aim = false;
  bt.seen_units = 0;
  bt.layer_ok = false;
  bt.clock_t0 = app_now();
  bt.reach_d = [];
  for (let y = 0; y < MAP_MAX; y++) bt.reach_d.push(new Array(MAP_MAX).fill(-1));
  const n = count_standing();
  bt.last_crew = n.crew, bt.last_hostiles = n.hostiles, bt.last_crew_hp = n.crew_hp;
}

/* ------------------------------------------------------------------ the bar */
function build_bar() {
  const B = bt.B;
  bt.bar = [{ kind: BI_MOVE, index: 0 }, { kind: BI_ROLE, index: 0 }, { kind: BI_USE, index: 0 }];
  for (let i = 0; i < B.nhand; i++) bt.bar.push({ kind: BI_CARD, index: i });
  if (can_act(B, bt.sel, ACT_EXTRACT, DIR_NONE)) bt.bar.push({ kind: BI_EXTRACT, index: 0 });
  if (bt.bar_at >= bt.bar.length) bt.bar_at = bt.bar.length - 1;
}

function look_of(it) {
  const B = bt.B, t = B.units[bt.sel];
  switch (it.kind) {
  case BI_MOVE:
    return { title: 'Move', art: '@ap', text: `Walk up to ${t.move} tiles. Doors open on the way.`, ap: 1, type: CT_PROTOCOL, lit: t.ap >= 1 };
  case BI_ROLE:
    if (t.kind === U_ENGINEER) return { title: 'Weld', art: 'weld', text: 'A door next to you: weld it shut, or cut the weld.', ap: 1, type: CT_PROTOCOL, lit: t.ap >= 1 };
    if (t.kind === U_BREAKER) return { title: 'Shove', art: 'gauntlet', text: 'Push someone next to you 1 tile, into a vent or a breach.', ap: 1, type: CT_PROTOCOL, lit: t.ap >= 1 };
    return { title: 'Patch', art: 'triage', text: 'Heal 1: yourself and every crewmate next to you.', ap: 1, type: CT_PROTOCOL, lit: t.ap >= 1 };
  case BI_USE:
    return { title: 'Use', art: 'hack', text: 'Doors, airlocks, pods, fuel, air next to you. Terminal, vault: 2 AP.', ap: 1, type: CT_PROTOCOL, lit: t.ap >= 1 };
  case BI_EXTRACT:
    return { title: 'Extract', art: 'extract', text: 'Crew on the dock leave. Anyone else is left behind.', ap: 0, type: CT_IMPROVISATION, lit: true };
  }
  const c = CARDS[B.hand[it.index]];
  return { title: c.name, art: c.art, text: c.text, ap: c.ap, type: c.type, lit: t.ap >= c.ap };
}

/* ------------------------------------------------------------------ doing things */
function after_action() {
  const B = bt.B;
  if (B.end) { bt.mode = MODE_RESULT; sfx(B.end === END_EXTRACTED ? SFX_WIN : SFX_LOSE); }
  if (!B.end && !alive_crew(bt.sel)) pick_crew(1);
}

function take_flashes() {
  const B = bt.B;
  for (let i = 0; i < B.nflash && bt.fx.length < 64; i++) bt.fx.push({ x: B.flash[i][0], y: B.flash[i][1], kind: B.flash[i][2], t: 0 });
  const seen = [false, false, false, false, false, false];
  for (let i = 0; i < B.nflash; i++) seen[B.flash[i][2]] = true;
  if (seen[FX_BLAST]) sfx(SFX_BLAST);
  else if (seen[FX_ICE]) sfx(SFX_ICE);
  if (seen[FX_VENT]) sfx(SFX_VENT);
  if (seen[FX_SPARK]) sfx(SFX_HIT_HARD);
  B.nflash = 0;
}

function end_turn() {
  const B = bt.B;
  /* what is about to fire */
  let heavy = false, light = false;
  for (let i = 0; i < B.nunits; i++) {
    const t = B.units[i];
    if (!t.alive || UNITS[t.kind].crew || t.attack === DIR_NONE || t.off) continue;
    if (t.kind === U_HEAVY) heavy = true; else light = true;
  }
  const meteors = B.nmeteor > 0;
  sfx(SFX_TURN);
  battle_end_turn(B);
  if (light) sfx(SFX_ENEMY_SHOT);
  if (heavy) sfx(SFX_HEAVY_SHOT);
  if (meteors) sfx(SFX_METEOR);
  take_flashes();
  if (!B.end && B.gauge >= B.gauge_max - 2) sfx(SFX_ALARM);
  bt.busy = 0.6;
  bt.end_armed = false;
  bt.mode = MODE_BAR;
  bt.bar_at = 0;
  after_action();
  if (!B.end) bt_say_note('A new round: see what is coming.');
}

function choose() {
  const B = bt.B, it = bt.bar[bt.bar_at], l = look_of(it), t = B.units[bt.sel];
  const why = { text: '' };
  switch (it.kind) {
  case BI_MOVE:
    if (!can_act(B, bt.sel, ACT_MOVE, DIR_NONE, why)) { bt_say_note(why.text); sfx(SFX_NO); return; }
    reach(B, bt.sel, bt.reach_d);
    bt.cx = t.x, bt.cy = t.y;
    bt.mode = MODE_TILE;
    break;
  case BI_ROLE:
    if (!can_act(B, bt.sel, ACT_ROLE, DIR_NONE, why)) { bt_say_note(why.text); sfx(SFX_NO); return; }
    if (!role_needs_dir(t.kind)) {
      do_act(B, bt.sel, ACT_ROLE, DIR_NONE);
      sfx(SFX_HEAL);
      take_flashes();
      after_action();
      return;
    }
    bt.aim = Math.trunc(t.facing / 2);
    bt.mode = MODE_DIR;
    break;
  case BI_USE:
    if (!l.lit) { bt_say_note('No AP left.'); sfx(SFX_NO); return; }
    bt.aim = Math.trunc(t.facing / 2);
    bt.mode = MODE_DIR;
    break;
  case BI_CARD: {
    const c = CARDS[B.hand[it.index]];
    if (!can_play(B, bt.sel, it.index, DIR_NONE, why)) { bt_say_note(why.text); sfx(SFX_NO); return; }
    if (c.aim === AIM_SELF) {
      const card = B.hand[it.index];
      play_card(B, bt.sel, it.index, DIR_NONE);
      sfx(card === C_SCAN ? SFX_SCAN : card === C_OVERLOAD ? SFX_IGNITE : card === C_STIM ? SFX_HEAL : SFX_CLICK);
      take_flashes();
      after_action();
      return;
    }
    bt.aim = Math.trunc(t.facing / 2);
    bt.mode = MODE_DIR;
    break;
  }
  case BI_EXTRACT:
    bt.mode = MODE_EXTRACT;
    break;
  }
  sfx(SFX_CLICK);
}

function confirm_dir() {
  const B = bt.B, it = bt.bar[bt.bar_at], why = { text: '' };
  let ok, sound = SFX_CLICK;
  if (it.kind === BI_CARD) {
    const card = B.hand[it.index];
    ok = can_play(B, bt.sel, it.index, bt.aim, why);
    if (ok) {
      play_card(B, bt.sel, it.index, bt.aim);
      sound = card === C_CUTTER ? SFX_CUTTER : CARDS[card].aim === AIM_LINE && card !== C_COOLANT ? SFX_SHOT :
              card === C_COOLANT ? SFX_ICE : card === C_TRIAGE ? SFX_HEAL : SFX_CLICK;
    }
  } else {
    const act = it.kind === BI_ROLE ? ACT_ROLE : ACT_INTERACT;
    ok = can_act(B, bt.sel, act, bt.aim, why);
    if (ok) {
      const what = act === ACT_INTERACT ? interact_name(B, bt.sel, bt.aim) || '' : '';
      sound = act === ACT_ROLE ? (B.units[bt.sel].kind === U_ENGINEER ? SFX_WELD : SFX_HIT) :
              what.includes('door') ? SFX_DOOR : what.includes('airlock') ? SFX_HATCH : what.includes('Hack') ? SFX_SCAN :
              what.includes('Crack') || what.includes('deeper') ? SFX_ALARM : SFX_REPAIR;
      do_act(B, bt.sel, act, bt.aim);
    }
  }
  if (!ok) { bt_say_note(why.text); sfx(SFX_NO); return; }
  sfx(sound);
  take_flashes();
  bt.mode = MODE_BAR;
  after_action();
}

/* what the hovered action would do, on the map before Enter: where Move reaches, which way the others aim */
function hover() {
  const B = bt.B, it = bt.bar[bt.bar_at], t = B.units[bt.sel];
  bt.hover_move = it.kind === BI_MOVE && can_act(B, bt.sel, ACT_MOVE, DIR_NONE);
  bt.hover_aim = (it.kind === BI_USE && t.ap >= 1) ||
                 (it.kind === BI_ROLE && role_needs_dir(t.kind) && can_act(B, bt.sel, ACT_ROLE, DIR_NONE)) ||
                 (it.kind === BI_CARD && CARDS[B.hand[it.index]].aim !== AIM_SELF && can_play(B, bt.sel, it.index, DIR_NONE));
  if (bt.hover_move) reach(B, bt.sel, bt.reach_d);
  if (bt.hover_aim) bt.aim = Math.trunc(t.facing / 2);
}

function dpad_cursor() {
  const B = bt.B;
  if (app.pressed[BTN_UP]) bt.cy--;
  if (app.pressed[BTN_DOWN]) bt.cy++;
  if (app.pressed[BTN_LEFT]) bt.cx--;
  if (app.pressed[BTN_RIGHT]) bt.cx++;
  if (bt.cx < 0) bt.cx = 0;
  if (bt.cy < 0) bt.cy = 0;
  if (bt.cx >= B.w) bt.cx = B.w - 1;
  if (bt.cy >= B.h) bt.cy = B.h - 1;
}

/* the map's floor, drawn once into a layer whenever it changes, or the canvas does */
function prepare_floor() {
  const B = bt.B, seen = JSON.stringify(B.floor) + canvas.width;
  if (bt.layer_ok && seen === bt.floor_seen) return;
  bt.floor_seen = seen;
  const layer = bt.floor_layer && bt.floor_layer.width === canvas.width && bt.floor_layer.height === canvas.height ?
                bt.floor_layer : new_canvas(canvas.width, canvas.height);
  g = layer.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, layer.width, layer.height);
  /* space behind the floor, in the same layer */
  if (space_tiled()) g.drawImage(space_tiled(), 0, 0);
  ui_screen();
  for (let y = 0; y < B.h; y++)
    for (let x = 0; x < B.w; x++) {
      const f = B.floor[y][x];
      if (f === F_SPACE) continue;
      const p = pic('floor:' + FLOOR_ART[f]);
      const sx = cell_sx(x, y), sy = cell_sy(x, y);
      if (!p) {
        /* no picture yet: the plain plating, tinted */
        pic_draw(pic('floor:hull'), sx, sy, 1);
        const tint = [0, 0, 0, 0, 0, 0xe4eef4, 0xa8e6f0, 0x000000, 0x000000, 0x6ff5dd, 0x6ff5dd, 0xffb23f, 0x7eb5d6, 0];
        g.fillStyle = hexa(tint[f], f === F_BREACH ? 0.9 : 0.45);
        diamond_path(sx, sy, f === F_BREACH ? 0.5 : 1);
        g.fill();
        continue;
      }
      pic_draw(p, sx, sy, 1);
    }
  g = screen_g;
  bt.floor_layer = layer;
  bt.layer_ok = true;
}

function battle_ui_step(dt) {
  const B = bt.B;
  if (bt.note_t > 0) bt.note_t -= dt;
  for (const f of bt.fx) f.t += dt;
  while (bt.fx.length && bt.fx[0].t > 0.7) bt.fx.shift();
  /* the units glide to where they are */
  for (let i = 0; i < B.nunits; i++) {
    const t = B.units[i];
    if (i >= bt.seen_units) { bt.ax[i] = t.x; bt.ay[i] = t.y; continue; }
    const dx = t.x - bt.ax[i], dy = t.y - bt.ay[i], step = dt * 7;
    if (dx * dx + dy * dy > 16) { bt.ax[i] = t.x; bt.ay[i] = t.y; continue; }
    bt.ax[i] += dx > step ? step : dx < -step ? -step : dx;
    bt.ay[i] += dy > step ? step : dy < -step ? -step : dy;
  }
  bt.seen_units = B.nunits;
  prepare_floor();
  listen();
  if (bt.busy > 0) { bt.busy -= dt; return 0; }
  build_bar();

  if (bt.mode === MODE_RESULT) {
    if (app.pressed[BTN_A] || app.pressed[BTN_START]) { sfx(SFX_CLICK); return 1; }
    return 0;
  }
  if (bt.mode === MODE_PAUSE) {
    if (app.pressed[BTN_UP] && bt.pause_at > 0) bt.pause_at--, sfx(SFX_CLICK);
    if (app.pressed[BTN_DOWN] && bt.pause_at < 2) bt.pause_at++, sfx(SFX_CLICK);
    if (app.pressed[BTN_B] || app.pressed[BTN_START]) bt.mode = MODE_BAR, sfx(SFX_BACK);
    if (app.pressed[BTN_A]) {
      if (bt.pause_at === 0) bt.mode = MODE_BAR;
      if (bt.pause_at === 1) { extract(B); take_flashes(); bt.mode = MODE_BAR; after_action(); }
      if (bt.pause_at === 2) return 2;
      sfx(SFX_CLICK);
    }
    return 0;
  }
  if (app.pressed[BTN_START]) { bt.mode = MODE_PAUSE; bt.pause_at = 0; sfx(SFX_CLICK); return 0; }

  switch (bt.mode) {
  case MODE_BAR:
    if (app.repeat[BTN_LEFT]) bt.bar_at = (bt.bar_at + bt.bar.length - 1) % bt.bar.length, sfx(SFX_CLICK);
    if (app.repeat[BTN_RIGHT]) bt.bar_at = (bt.bar_at + 1) % bt.bar.length, sfx(SFX_CLICK);
    if (app.pressed[BTN_L1]) pick_crew(-1), sfx(SFX_CLICK);
    if (app.pressed[BTN_R1]) pick_crew(1), sfx(SFX_CLICK);
    if (app.pressed[BTN_A]) choose();
    if (app.pressed[BTN_X]) { bt.mode = MODE_LOOK; bt.cx = B.units[bt.sel].x; bt.cy = B.units[bt.sel].y; sfx(SFX_CLICK); }
    if (app.pressed[BTN_Y]) {
      let spare = false;
      for (let i = 0; i < B.nunits; i++) spare = spare || (alive_crew(i) && B.units[i].ap > 0);
      if (spare && !bt.end_armed) { bt.end_armed = true; bt_say_note('Crew still have AP. Press E again to end the turn.'); sfx(SFX_NO); }
      else end_turn();
    }
    break;
  case MODE_TILE:
    dpad_cursor();
    if (app.pressed[BTN_B]) bt.mode = MODE_BAR, sfx(SFX_BACK);
    if (app.pressed[BTN_A]) {
      if (bt.reach_d[bt.cy][bt.cx] > 0 && do_move(B, bt.sel, bt.cx, bt.cy)) {
        sfx(SFX_STEP);
        take_flashes();
        bt.mode = MODE_BAR;
        after_action();
      } else { bt_say_note('Cannot get there this move.'); sfx(SFX_NO); }
    }
    break;
  case MODE_DIR:
    if (app.pressed[BTN_UP]) bt.aim = DIR_N;
    if (app.pressed[BTN_RIGHT]) bt.aim = DIR_E;
    if (app.pressed[BTN_DOWN]) bt.aim = DIR_S;
    if (app.pressed[BTN_LEFT]) bt.aim = DIR_W;
    if (app.pressed[BTN_B]) bt.mode = MODE_BAR, sfx(SFX_BACK);
    if (app.pressed[BTN_A]) confirm_dir();
    break;
  case MODE_LOOK:
    dpad_cursor();
    if (app.pressed[BTN_B] || app.pressed[BTN_X]) bt.mode = MODE_BAR, sfx(SFX_BACK);
    break;
  case MODE_EXTRACT:
    if (app.pressed[BTN_B]) bt.mode = MODE_BAR, sfx(SFX_BACK);
    if (app.pressed[BTN_A]) { extract(B); take_flashes(); bt.mode = MODE_BAR; after_action(); }
    break;
  }
  /* the bar as it is after this frame's action, so the preview is of the item now hovered */
  if (bt.mode === MODE_BAR) build_bar(), hover();
  return 0;
}

/* ------------------------------------------------------------------ drawing the map */
function diamond(x, y, inset) { diamond_path(cell_sx(x, y), cell_sy(x, y), 1 - inset); }

function center(x, y) { return [cell_sx(x, y), cell_sy(x, y) + CELL_H]; }

function arrow(x0, y0, x1, y1, color, width, alpha) {
  let dx = x1 - x0, dy = y1 - y0;
  const len = Math.sqrt(dx * dx + dy * dy);
  if (len < 1) return;
  dx /= len, dy /= len;
  g.strokeStyle = hexa(color, alpha);
  g.lineWidth = width;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(x0, y0);
  g.lineTo(x1 - dx * 8, y1 - dy * 8);
  g.stroke();
  g.lineCap = 'butt';
  g.fillStyle = hexa(color, alpha);
  g.beginPath();
  g.moveTo(x1, y1);
  g.lineTo(x1 - dx * 12 - dy * 6, y1 - dy * 12 + dx * 6);
  g.lineTo(x1 - dx * 12 + dy * 6, y1 - dy * 12 - dx * 6);
  g.closePath();
  g.fill();
}

/* a shot's path, from the shooter's cell to where it ends */
function shot_line(u, dir, color, alpha) {
  const B = bt.B, t = B.units[u], hit = { hx: 0, hy: 0, hit_unit: -1 };
  const kind = trace(B, t.x, t.y, dir, MAP_MAX * 2, hit);
  const [x0, y0] = center(bt.ax[u], bt.ay[u]);
  let [x1, y1] = center(hit.hx, hit.hy);
  if (kind === 1 || (hit.hx === t.x && hit.hy === t.y)) {
    /* stops at a wall: to the cell's edge */
    x1 += (DX[dir] - DY[dir]) * CELL_W * 0.5;
    y1 += (DX[dir] + DY[dir]) * CELL_H * 0.5;
  }
  arrow(x0, y0 - 10, x1, y1 - 10, color, 3, alpha);
  if (hit.hit_unit >= 0) {
    g.strokeStyle = hexa(color, alpha);
    g.lineWidth = 3;
    diamond(hit.hx, hit.hy, 0.25);
    g.stroke();
  }
}

function draw_walls(x, y) {
  const B = bt.B;
  for (let side = 0; side < 2; side++) {
    const kind = B.wall[y][x][side];
    if (kind === W_NONE) continue;
    const s = side === EDGE_N ? 'N' : 'W';
    let p = pic('wall:' + WALL_ART[kind] + ':' + s);
    if (!p) p = pic('wall:' + (kind === W_AIRLOCK || kind === W_WELDED ? 'door' : kind === W_AIRLOCK_OPEN ? 'door-open' : 'hull') + ':' + s);
    const a = kind === W_GLASS || kind === W_GLASS_CRACKED ? 0.85 : 1;
    pic_draw(p, cell_sx(x, y), cell_sy(x, y), a);
    if ((kind === W_GLASS || kind === W_GLASS_CRACKED || kind === W_AIRLOCK || kind === W_AIRLOCK_OPEN || kind === W_WELDED) &&
        !pic('wall:' + WALL_ART[kind] + ':N')) {
      /* no picture of its own yet: a coloured line along the edge */
      const sx = cell_sx(x, y), sy = cell_sy(x, y);
      const c = kind === W_WELDED ? C_AMBER : kind === W_AIRLOCK || kind === W_AIRLOCK_OPEN ? C_RED : C_CYAN;
      g.strokeStyle = hexa(c);
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(sx, sy - 20);
      g.lineTo(side === EDGE_N ? sx + CELL_W : sx - CELL_W, sy + CELL_H - 20);
      g.stroke();
    }
  }
}

function draw_prop(x, y) {
  const B = bt.B, p = B.prop[y][x];
  if (p === P_NONE) return;
  const pc = pic('prop:' + PROP_ART[p]);
  const sx = cell_sx(x, y), sy = cell_sy(x, y);
  if (pc) { pic_draw(pc, sx, sy, p === P_POD_EMPTY ? 0.55 : 1); return; }
  /* no picture yet: a block, low or high */
  const h = PROPS[p].cover === 2 ? 34 : 18, k = 0.6;
  const c = p === P_GAS ? C_RED : p === P_CRYO ? C_CYAN : p === P_VAULT || p === P_VAULT_OPEN ? C_AMBER :
            p === P_POD ? C_GREEN : p === P_SCRAP ? C_DIM : 0x465768;
  const cxp = sx, cyp = sy + CELL_H;
  g.fillStyle = hexa(c);
  g.beginPath();
  g.moveTo(cxp - CELL_W * k, cyp);
  g.lineTo(cxp, cyp + CELL_H * k);
  g.lineTo(cxp + CELL_W * k, cyp);
  g.lineTo(cxp + CELL_W * k, cyp - h);
  g.lineTo(cxp, cyp - CELL_H * k - h);
  g.lineTo(cxp - CELL_W * k, cyp - h);
  g.closePath();
  g.fill();
  g.strokeStyle = hexa(0x0a0d11);
  g.lineWidth = 2;
  g.stroke();
}

function unit_pic(i) {
  const B = bt.B, t = B.units[i], now = app_now() - bt.clock_t0;
  const moving = Math.abs(bt.ax[i] - t.x) + Math.abs(bt.ay[i] - t.y) > 0.05;
  if (UNITS[t.kind].crew) {
    const role = ROLE_ART[t.kind];
    if (!t.alive) return pic('fallen:' + role + ':0');
    const row = moving ? 1 + Math.trunc(now * 8) % 2 : 0;
    return pic(role + ':' + row + ':' + t.facing);
  }
  if (t.kind === U_TURRET) return t.alive ? pic('turret:0:' + t.facing) : pic('turret-wreck:' + i % 4);
  if (!t.alive) return null;
  const bob = Math.trunc(now * 2.5 + i) % 2;
  return pic((t.kind === U_HEAVY ? 'heavy' : 'drone') + ':' + bob + ':' + t.facing);
}

function draw_unit(i) {
  const B = bt.B, t = B.units[i];
  if (t.escaped) return;
  const sx = cell_sx(bt.ax[i], bt.ay[i]), sy = cell_sy(bt.ax[i], bt.ay[i]);
  if (t.alive && t.kind !== U_TURRET) {
    /* a shadow, under the drones too */
    g.fillStyle = hexa(0x000000, 0.35);
    g.beginPath();
    g.ellipse(sx, sy + CELL_H + 6, 14, 6, 0, 0, TAU);
    g.fill();
  }
  if (i === bt.sel && t.alive && bt.mode !== MODE_RESULT) {
    g.strokeStyle = hexa(C_AMBER);
    g.lineWidth = 2;
    g.beginPath();
    g.ellipse(sx, sy + CELL_H + 6, 20, 9, 0, 0, TAU);
    g.stroke();
  }
  const p = unit_pic(i);
  if (p) pic_draw(p, sx, sy, t.off ? 0.55 : 1);
  else if (t.alive) {
    g.fillStyle = hexa(UNITS[t.kind].crew ? C_AMBER : C_RED);
    g.beginPath();
    g.arc(sx, sy + 6, 10, 0, TAU);
    g.fill();
  }
  if (!t.alive) return;
  /* health pips */
  const w = 6, gap = 2, total = t.maxhp * (w + gap) - gap, x0 = sx - total / 2, y0 = sy - 34;
  for (let k = 0; k < t.maxhp; k++) {
    g.fillStyle = hexa(k < t.hp ? (UNITS[t.kind].crew ? C_GREEN : C_RED) : 0x232b33);
    g.fillRect(x0 + k * (w + gap), y0, w, 4);
  }
}

function draw_fire(x, y) {
  const B = bt.B;
  if (!B.fire[y][x]) return;
  const now = app_now() - bt.clock_t0;
  pic_draw(pic('fx:fire:' + Math.trunc(now * 6 + x + y) % 2), cell_sx(x, y), cell_sy(x, y), 1);
}

function draw_world() {
  const B = bt.B;
  /* diagonal by diagonal from the back, so what is in front covers what is behind */
  for (let d = 0; d <= B.w + B.h - 2; d++) {
    for (let x = 0; x < B.w; x++) {
      const y = d - x;
      if (y < 0 || y >= B.h) continue;
      draw_walls(x, y);
      draw_prop(x, y);
      draw_fire(x, y);
    }
    for (let i = 0; i < B.nunits; i++)
      if (Math.floor(bt.ax[i] + bt.ay[i] + 0.5) === d && !B.units[i].alive) draw_unit(i);
    for (let i = 0; i < B.nunits; i++)
      if (Math.floor(bt.ax[i] + bt.ay[i] + 0.5) === d && B.units[i].alive) draw_unit(i);
  }
}

function draw_floor_marks() {
  const B = bt.B, now = app_now() - bt.clock_t0;
  const pulse = 0.55 + 0.35 * Math.sin(now * 5);
  /* where the move can go, fainter while only hovered */
  if (bt.mode === MODE_TILE || (bt.mode === MODE_BAR && bt.hover_move)) {
    for (let y = 0; y < B.h; y++)
      for (let x = 0; x < B.w; x++)
        if (bt.reach_d[y][x] > 0) {
          g.fillStyle = hexa(C_CYAN, bt.mode === MODE_TILE ? 0.22 : 0.12);
          diamond(x, y, 0.1);
          g.fill();
        }
  }
  /* the coming shower */
  for (let i = 0; i < B.nmeteor; i++) {
    g.strokeStyle = hexa(C_RED, pulse);
    g.lineWidth = 3;
    diamond(B.meteor[i][0], B.meteor[i][1], 0.05);
    g.stroke();
    g.fillStyle = hexa(C_RED, 0.18);
    g.fill();
  }
  /* where the fire goes next */
  for (let i = 0; i < B.nspread; i++) {
    g.strokeStyle = hexa(C_FIRE, pulse);
    g.lineWidth = 2;
    g.setLineDash([6, 4]);
    diamond(B.spread[i][0], B.spread[i][1], 0.12);
    g.stroke();
    g.setLineDash([]);
  }
  /* a drone dropping in */
  if (B.spawn[0] >= 0) {
    const [px, py] = center(B.spawn[0], B.spawn[1]);
    g.strokeStyle = hexa(C_RED, pulse);
    g.lineWidth = 2;
    g.beginPath();
    g.ellipse(px, py, 22, 11, 0, 0, TAU);
    g.stroke();
  }
  /* the cursor */
  if (bt.mode === MODE_TILE || bt.mode === MODE_LOOK) {
    g.strokeStyle = hexa(bt.mode === MODE_TILE && bt.reach_d[bt.cy][bt.cx] <= 0 ? C_RED : C_AMBER);
    g.lineWidth = 3;
    diamond(bt.cx, bt.cy, 0.02);
    g.stroke();
  }
}

function draw_threats() {
  const B = bt.B;
  /* what each hostile will fire at */
  for (let i = 0; i < B.nunits; i++) {
    const t = B.units[i];
    if (!t.alive || UNITS[t.kind].crew || t.attack === DIR_NONE || t.off) continue;
    shot_line(i, t.attack, C_RED, 0.85);
  }
  /* who the vents will drag */
  for (let i = 0; i < B.nunits; i++) {
    const t = B.units[i];
    if (!t.alive || t.escaped || t.anchored || t.kind === U_TURRET) continue;
    const d = vent_pull(B, t.x, t.y);
    if (d === DIR_NONE) continue;
    const [x0, y0] = center(t.x, t.y);
    const [x1, y1] = center(t.x + DX[d] * 0.8, t.y + DY[d] * 0.8);
    arrow(x0, y0 + 4, x1, y1 + 4, C_CYAN, 3, 0.9);
  }
  /* the aim being chosen, fainter while only hovered */
  if (bt.mode === MODE_DIR || (bt.mode === MODE_BAR && bt.hover_aim)) {
    const it = bt.bar[bt.bar_at], u = bt.sel, a = bt.mode === MODE_DIR ? 1 : 0.5;
    const line = it.kind === BI_CARD && CARDS[B.hand[it.index]].aim === AIM_LINE;
    if (line) {
      const card = B.hand[it.index];
      if (card === C_CUTTER || card === C_COOLANT) {
        const [x0, y0] = center(bt.ax[u], bt.ay[u]);
        const n = card === C_CUTTER ? cutter_range(B) : 3;
        const [x1, y1] = center(B.units[u].x + DX[bt.aim] * n, B.units[u].y + DY[bt.aim] * n);
        arrow(x0, y0 - 10, x1, y1 - 10, card === C_COOLANT ? C_CYAN : C_AMBER, 4, 0.9 * a);
      } else shot_line(u, bt.aim, C_AMBER, 0.95 * a);
    } else {
      g.strokeStyle = hexa(C_AMBER, a);
      g.lineWidth = 3;
      diamond(B.units[u].x + DX[bt.aim], B.units[u].y + DY[bt.aim], 0.08);
      g.stroke();
    }
  }
}

function draw_fx() {
  for (const f of bt.fx) {
    const t = f.t / 0.7, [px, py] = center(f.x, f.y);
    let name = null, frames = 2;
    switch (f.kind) {
    case FX_SHOT: name = 'impact'; break;
    case FX_BLAST: name = 'blast'; frames = 4; break;
    case FX_ICE: name = 'iceburst'; break;
    case FX_SPARK: name = 'sparks'; break;
    case FX_VENT: name = 'vent'; break;
    }
    const n = Math.trunc(t * frames) < frames ? Math.trunc(t * frames) : frames - 1;
    const p = name ? pic('fx:' + name + ':' + n) : null;
    if (p) { pic_draw(p, cell_sx(f.x, f.y), cell_sy(f.x, f.y), 1 - t * 0.5); continue; }
    const c = f.kind === FX_HEAL ? C_GREEN : f.kind === FX_ICE || f.kind === FX_VENT ? C_CYAN : C_FIRE;
    g.fillStyle = hexa(c, 0.7 * (1 - t));
    g.beginPath();
    g.arc(px, py - 8, 8 + 22 * t, 0, TAU);
    g.fill();
  }
}

/* ------------------------------------------------------------------ the panels */
function cell_text() {
  const B = bt.B, x = bt.cx, y = bt.cy, u = unit_at(B, x, y);
  let s = FLOOR_TEXT[B.floor[y][x]];
  if (B.prop[y][x]) s += ' ' + PROPS[B.prop[y][x]].name + '.';
  if (B.fire[y][x]) s += ' On fire: 1 damage at the end of the round.';
  for (let i = 0; i < B.nmeteor; i++)
    if (B.meteor[i][0] === x && B.meteor[i][1] === y) s += ' Meteors strike here next: 2 damage, the floor cracks.';
  for (let i = 0; i < B.nspread; i++)
    if (B.spread[i][0] === x && B.spread[i][1] === y) s += ' The fire spreads here next.';
  if (u >= 0) {
    const t = B.units[u];
    s += ` ${UNITS[t.kind].name}, health ${t.hp}/${t.maxhp}.`;
    if (!UNITS[t.kind].crew && t.attack !== DIR_NONE && !t.off) s += ` Fires ${DIR_WORDS[t.attack]} for ${UNITS[t.kind].damage}.`;
    if (t.off) s += ' Shut down.';
  }
  return s;
}

function draw_top() {
  const B = bt.B;
  ui_panel(10, 10, 300, 100, 0.85);
  ui_bold(SECTOR_NAMES[B.sector], 24, 30, 16, C_TEXT, ALIGN_LEFT);
  ui_text('Round ' + B.round, 296, 30, 13, C_DIM, ALIGN_RIGHT);
  ui_icon('air', 34, 58);
  ui_text('Air ' + B.air, 54, 58, 13, B.air <= 2 ? C_RED : C_TEXT, ALIGN_LEFT);
  ui_bar(120, 52, 176, 10, B.air / 13, B.air <= 2 ? C_RED : C_GREEN);
  ui_icon('decompression', 34, 88);
  if (B.gauge < 0) ui_text('Vault sealed', 54, 88, 13, C_DIM, ALIGN_LEFT);
  else {
    const near = B.gauge >= B.gauge_max - 2;
    ui_text(`Hull ${B.gauge}/${B.gauge_max}`, 54, 88, 13, near ? C_RED : C_AMBER, ALIGN_LEFT);
    ui_bar(120, 82, 176, 10, B.gauge / B.gauge_max, near ? C_RED : C_AMBER);
    ui_text('+1 to +2 a round', 296, 100, 10, C_DIM, ALIGN_RIGHT);
  }
}

function draw_crew_panel() {
  const B = bt.B;
  let y = 122;
  for (let i = 0; i < B.nunits; i++) {
    const t = B.units[i];
    if (!UNITS[t.kind].crew) continue;
    const on = i === bt.sel && alive_crew(i);
    ui_panel(10, y, 230, 80, 0.85);
    if (on) ui_frame(10, y, 230, 80, C_AMBER, 2);
    pic_draw(pic('portrait:' + ROLE_ART[t.kind]), 18, y + 8, t.alive && !t.escaped ? 1 : 0.35);
    ui_bold(t.name || UNITS[t.kind].name, 92, y + 18, 14, on ? C_AMBER : C_TEXT, ALIGN_LEFT);
    ui_text(UNITS[t.kind].name, 226, y + 18, 10, C_DIM, ALIGN_RIGHT);
    if (!t.alive) ui_text('Lost', 92, y + 44, 12, C_RED, ALIGN_LEFT);
    else if (t.escaped) ui_text('On the shuttle', 92, y + 44, 12, C_GREEN, ALIGN_LEFT);
    else {
      for (let k = 0; k < t.maxhp; k++) {
        g.fillStyle = hexa(k < t.hp ? C_GREEN : 0x232b33);
        g.fillRect(92 + k * 14, y + 36, 11, 8);
      }
      for (let k = 0; k < (t.ap > 3 ? t.ap : 3); k++) {
        const px = 98 + k * 18, py = y + 62;
        g.fillStyle = hexa(k < t.ap ? C_AMBER : 0x232b33);
        g.beginPath();
        g.moveTo(px, py - 7);
        g.lineTo(px + 6, py);
        g.lineTo(px, py + 7);
        g.lineTo(px - 6, py);
        g.closePath();
        g.fill();
      }
      if (t.anchored) ui_text('boots', 226, y + 62, 10, C_CYAN, ALIGN_RIGHT);
      if (t.insulated) ui_text('thermal', 226, y + 48, 10, C_FIRE, ALIGN_RIGHT);
    }
    y += 86;
  }
}

function draw_log() {
  const B = bt.B;
  ui_panel(1040, 10, 230, 330, 0.85);
  ui_bold('Log', 1054, 28, 13, C_DIM, ALIGN_LEFT);
  let y = 48;
  for (let i = 0; i < B.nlog; i++) {
    const h = ui_wrap(B.log[i], 1054, y, 204, 11, 13, i === B.nlog - 1 ? C_TEXT : C_DIM);
    y += h + 4;
  }
  /* what the cursor or the aim is on */
  let s = '';
  if (bt.mode === MODE_LOOK || bt.mode === MODE_TILE) s = cell_text();
  else if (bt.mode === MODE_DIR && bt.bar[bt.bar_at].kind === BI_USE) {
    const n = interact_name(B, bt.sel, bt.aim);
    s = n ? n + (interact_ap(B, bt.sel, bt.aim) === 2 ? ' (2 AP)' : ' (1 AP)') : 'Nothing to use there.';
  }
  if (s) {
    ui_panel(1040, 348, 230, 136, 0.9);
    ui_wrap(s, 1054, 366, 204, 11, 13, C_TEXT);
  }
}

function draw_bar() {
  const n = bt.bar.length;
  let step = 142;
  const room = 1150;
  if (n * step > room) step = (room - CARD_W) / (n - 1);
  for (let i = 0; i < n; i++) {
    if (i === bt.bar_at) continue;
    const l = look_of(bt.bar[i]);
    ui_action_card(l.title, l.art, l.text, l.ap, l.type, 10 + i * step, 504, l.lit);
  }
  if (n) {
    const l = look_of(bt.bar[bt.bar_at]);
    const x = 10 + bt.bar_at * step, y = bt.mode === MODE_BAR ? 488 : 496;
    ui_action_card(l.title, l.art, l.text, l.ap, l.type, x, y, l.lit);
    ui_frame(x - 2, y - 2, CARD_W + 4, CARD_H + 4, bt.mode === MODE_BAR ? C_AMBER : C_CYAN, 3);
  }
  /* end of turn */
  ui_panel(1164, 560, 106, 80, 0.9);
  ui_bold('END TURN', 1217, 588, 14, bt.end_armed ? C_RED : C_AMBER, ALIGN_CENTER);
  ui_text('E', 1217, 614, 14, C_DIM, ALIGN_CENTER);
}

function draw_result() {
  const B = bt.B;
  g.fillStyle = hexa(C_VOID, 0.75);
  g.fillRect(0, 0, 1280, 720);
  ui_panel(340, 150, 600, 400, 0.97);
  const title = B.end === END_EXTRACTED ? 'Back on the shuttle' : B.end === END_CASCADE ? 'Cascade breach' : 'Crew lost';
  ui_bold(title, 640, 190, 26, B.end === END_EXTRACTED ? C_GREEN : C_RED, ALIGN_CENTER);
  let y = 240, home = 0;
  for (let i = 0; i < B.nunits; i++) {
    const t = B.units[i];
    if (!UNITS[t.kind].crew) continue;
    if (t.escaped) home++;
    ui_text(`${t.name || UNITS[t.kind].name} (${UNITS[t.kind].name}): ${t.escaped ? 'made it' : 'lost'}`, 380, y, 15, t.escaped ? C_TEXT : C_RED, ALIGN_LEFT);
    y += 24;
  }
  y += 10;
  if (!home) ui_text('Nothing comes back.', 380, y, 15, C_DIM, ALIGN_LEFT);
  else {
    const l = B.loot;
    ui_text(`Scrap ${l.scrap}   Fuel ${l.fuel}   Data cores ${l.data}   Sleepers ${l.survivors}   Relics ${l.relics}`, 380, y, 15, C_AMBER, ALIGN_LEFT);
    y += 28;
    for (let i = 0; i < l.ncards; i++, y += 22) ui_text('New card: ' + CARDS[l.cards[i]].name, 380, y, 14, C_CYAN, ALIGN_LEFT);
    for (let k = 0; k < BP_COUNT; k++)
      if (l.blueprints & 1 << k) { ui_text('Blueprint: ' + BLUEPRINT_NAMES[k], 380, y, 14, C_CYAN, ALIGN_LEFT); y += 22; }
  }
  ui_text('Enter: back to the ship', 640, 520, 14, C_DIM, ALIGN_CENTER);
}

function draw_battle_pause() {
  g.fillStyle = hexa(C_VOID, 0.7);
  g.fillRect(0, 0, 1280, 720);
  ui_panel(440, 240, 400, 220, 0.97);
  ui_bold('Paused', 640, 275, 22, C_AMBER, ALIGN_CENTER);
  const items = ['Resume', 'Retreat: whoever is on the dock leaves', 'Quit to the title (this mission is not kept)'];
  for (let i = 0; i < 3; i++) {
    if (i === bt.pause_at) { g.fillStyle = hexa(C_AMBER, 0.2); g.fillRect(460, 310 + i * 40, 360, 32); }
    ui_text(items[i], 640, 326 + i * 40, 14, i === bt.pause_at ? C_AMBER : C_TEXT, ALIGN_CENTER);
  }
}

const BATTLE_HINTS = [
  'Left/Right: action   Enter: use   [ ]: crew member   L: look   E: end turn   Esc: pause',
  'Arrows: where (up is north, top right)   Enter: go   Backspace: back',
  'Arrows: which way (up is north, top right)   Enter: do it   Backspace: back',
  'Arrows: look around   Backspace: back',
  'Enter: cast off   Backspace: back',
  'Up/Down: choose   Enter: pick   Backspace: back',
  'Enter: back to the ship',
];

function battle_ui_draw() {
  const B = bt.B;
  if (bt.floor_layer) {
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(bt.floor_layer, 0, 0);
  }
  ui_screen();
  draw_floor_marks();
  draw_world();
  draw_threats();
  draw_fx();
  draw_top();
  draw_crew_panel();
  draw_log();
  if (bt.mode !== MODE_RESULT) draw_bar();
  if (bt.note_t > 0) {
    ui_panel(340, 448, 600, 34, 0.92);
    ui_text(bt.note, 640, 465, 14, C_AMBER, ALIGN_CENTER);
  }
  if (bt.mode === MODE_EXTRACT) {
    ui_panel(340, 400, 600, 80, 0.95);
    let left = 0;
    for (let i = 0; i < B.nunits; i++) if (alive_crew(i) && !on_dock(B, i)) left++;
    ui_bold(left ? 'Leave now? Crew off the dock are left behind.' : 'Leave now?', 640, 425, 16, left ? C_RED : C_TEXT, ALIGN_CENTER);
    ui_text('Enter: cast off   Backspace: stay', 640, 455, 13, C_DIM, ALIGN_CENTER);
  }
  if (bt.mode === MODE_PAUSE) draw_battle_pause();
  if (bt.mode === MODE_RESULT) draw_result();
  ui_hint(BATTLE_HINTS[bt.mode]);
}
