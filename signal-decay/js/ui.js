'use strict';
/* Signal Decay: the pieces every screen draws with: colours, text, panels, bars, icons and cards. */

const C_VOID = 0x07090d, C_PANEL = 0x141a21, C_EDGE = 0x36404c, C_TEXT = 0xc9cfd6, C_DIM = 0x6b7785,
      C_AMBER = 0xffb23f, C_RED = 0xe5484d, C_CYAN = 0x6ff5dd, C_GREEN = 0x6bd17a, C_FIRE = 0xff7a2f;
const TAU = Math.PI * 2;
const ALIGN_LEFT = 'left', ALIGN_CENTER = 'center', ALIGN_RIGHT = 'right';
const CARD_W = 136, CARD_H = 192;

/* a colour as the canvas wants it: 0xrrggbb and an alpha */
function hexa(h, a = 1) {
  return 'rgba(' + (h >> 16 & 255) + ',' + (h >> 8 & 255) + ',' + (h & 255) + ',' + a + ')';
}

/* the transform for screen pixels */
function ui_screen() {
  const k = app.k;
  g.setTransform(k, 0, 0, k, 0, 0);
  g.globalAlpha = 1;
}

/* Nunito SemiBold (600) and ExtraBold (800), as the native game */
function font(weight, size) { g.font = weight + ' ' + size + 'px Nunito'; }

function text_in(weight, s, x, y, size, color, align) {
  font(weight, size);
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.fillStyle = hexa(color);
  g.fillText(s, x, y);
}

function ui_text(s, x, y, size, color, align) { text_in(600, s, x, y, size, color, align); }
function ui_bold(s, x, y, size, color, align) { text_in(800, s, x, y, size, color, align); }

/* words wrapped to w across, a line every `line` down; returns the height */
function ui_wrap(s, x, y, w, size, line, color) {
  font(600, size);
  g.textAlign = ALIGN_LEFT;
  g.textBaseline = 'middle';
  g.fillStyle = hexa(color);
  let yy = y, buf = '';
  for (const word of s.split(' ')) {
    if (!word) continue;
    const next = buf ? buf + ' ' + word : word;
    if (buf && g.measureText(next).width > w) {
      g.fillText(buf, x, yy);
      yy += line;
      buf = word;
    } else buf = next;
  }
  if (buf) { g.fillText(buf, x, yy); yy += line; }
  return yy - y;
}

function round_rect(x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function ui_panel(x, y, w, h, alpha) {
  round_rect(x, y, w, h, 6);
  g.fillStyle = hexa(C_PANEL, alpha);
  g.fill();
  g.strokeStyle = hexa(C_EDGE, alpha);
  g.lineWidth = 2;
  g.stroke();
}

function ui_frame(x, y, w, h, color, width) {
  round_rect(x, y, w, h, 6);
  g.strokeStyle = hexa(color);
  g.lineWidth = width;
  g.stroke();
}

function ui_bar(x, y, w, h, frac, color) {
  g.fillStyle = hexa(0x0b0f14);
  g.fillRect(x, y, w, h);
  if (frac > 0) {
    g.fillStyle = hexa(color);
    g.fillRect(x, y, w * (frac > 1 ? 1 : frac), h);
  }
  g.strokeStyle = hexa(C_EDGE);
  g.lineWidth = 1;
  g.strokeRect(x, y, w, h);
}

/* centred there */
function ui_icon(name, x, y) {
  const p = pic('icon:' + name);
  if (p) pic_draw(p, x - p.w / 2, y - p.h / 2, 1);
}

const FRAMES = ['equipment', 'protocol', 'improvisation', 'damage', 'trauma'];

function card_color(type) {
  return type === CT_EQUIPMENT ? C_AMBER : type === CT_PROTOCOL ? C_CYAN : type === CT_IMPROVISATION ? C_GREEN :
         type === CT_DAMAGE ? C_RED : C_DIM;
}

/* a card's top left at (x, y) */
function ui_action_card(title, art, text, ap, type, x, y, lit) {
  const L = CARD_LAYOUT;
  const was = g.globalAlpha;
  g.globalAlpha = lit ? 1 : 0.45;
  const f = pic('frame:' + FRAMES[type]);
  if (f) pic_draw(f, x, y, 1);
  else ui_panel(x, y, CARD_W, CARD_H, 1);
  const p = art ? pic('card:' + art) : null;
  if (p) pic_draw(p, x + L[0], y + L[1], 1);
  else if (art && art[0] === '@') {
    /* no picture: an icon in the window */
    const ic = pic('icon:' + art.slice(1));
    if (ic) pic_draw(ic, x + (L[0] + L[2]) / 2 - ic.w / 2, y + (L[1] + L[3]) / 2 - ic.h / 2, 1);
  }
  /* the cost in its circle */
  ui_bold(String(ap), x + (L[8] + L[10]) / 2, y + (L[9] + L[11]) / 2 + 1, 15, C_TEXT, ALIGN_CENTER);
  /* the name and what it does, in the panel */
  const px = x + L[4] + 8, pw = L[6] - L[4] - 16, py = y + L[5] + 12;
  ui_bold(title, x + (L[4] + L[6]) / 2, py, 12, card_color(type), ALIGN_CENTER);
  ui_wrap(text, px, py + 17, pw, 10.5, 12.5, C_TEXT);
  g.globalAlpha = was;
}

function ui_card(card, x, y, lit) {
  const c = CARDS[card];
  ui_action_card(c.name, c.art, c.text, c.ap, c.type, x, y, lit);
}

/* the line of controls at the very bottom */
function ui_hint(s) {
  if (app.touch) s = s.replace(/Backspace/g, 'Back');     /* as the key on the screen is labelled */
  g.fillStyle = hexa(C_VOID, 0.8);
  g.fillRect(0, 700, 1280, 20);
  ui_text(s, 640, 710, 12, C_DIM, ALIGN_CENTER);
}

/* a filled or stroked diamond path, as the map's cells */
function diamond_path(sx, sy, k) {
  g.beginPath();
  g.moveTo(sx, sy + CELL_H * (1 - k));
  g.lineTo(sx + CELL_W * k, sy + CELL_H);
  g.lineTo(sx, sy + CELL_H * (1 + k));
  g.lineTo(sx - CELL_W * k, sy + CELL_H);
  g.closePath();
}
