'use strict';
/* Signal Decay: the sprites and the backgrounds. Every sprite is cut out of the atlas and scaled once to the size the
 * screen shows it (the map's sprites by ZOOM, everything by the canvas's own scale), and again when the canvas changes
 * size. Positions are in screen pixels of the 1280x720 layout. */

/* the grid: a cell is a 64 x 32 diamond, shown ZOOM times */
const ZOOM = 1.4;
const CELL_W = 32 * ZOOM;          /* half a cell across */
const CELL_H = 16 * ZOOM;          /* half a cell down */
const MAP_X = 640;                 /* where the top corner of cell (0, 0) is */
const MAP_Y = 104;
function cell_sx(x, y) { return MAP_X + (x - y) * CELL_W; }
function cell_sy(x, y) { return MAP_Y + (x + y) * CELL_H; }

const BG_TITLE = 0, BG_BOARD = 1, BG_SECTORS = 2, BG_WIN = 3, BG_LOSE = 4, BG_SPACE = 5, BG_COUNT = 6;
const BG_NAMES = ['title', 'board', 'sectors', 'ending-success', 'ending-failure', 'space'];

let atlas = null;
const bg_images = [];
const pics = new Map();            /* name -> { s: canvas, ox, oy, w, h } with ox, oy, w, h in screen pixels */
let space = null;                  /* the space texture over the whole screen */

function load_image(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(src + ': cannot load'));
    img.src = src;
  });
}

/* loads the atlas and the backgrounds; rejects, with the file's name, if one cannot be read */
async function art_load() {
  const all = await Promise.all([load_image('art/atlas.webp'), ...BG_NAMES.map(n => load_image('art/' + n + '.webp'))]);
  atlas = all[0];
  for (let i = 0; i < BG_COUNT; i++) bg_images[i] = all[i + 1];
  art_scale();
}

function new_canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, w);
  c.height = Math.max(1, h);
  return c;
}

/* every sprite scaled to the canvas, and the space texture tiled over a whole screen */
function art_scale() {
  if (!atlas) return;
  const k = app.k;
  for (const [name, x, y, w, h, ox, oy, res] of ART) {
    const zoom = res > 1 ? ZOOM : 1;
    const f = zoom * k / res;
    const s = new_canvas(Math.floor(w * f + 0.5), Math.floor(h * f + 0.5));
    const c = s.getContext('2d');
    c.imageSmoothingQuality = 'high';
    c.drawImage(atlas, x, y, w, h, 0, 0, s.width, s.height);
    pics.set(name, { s, ox: ox * zoom, oy: oy * zoom, w: s.width / k, h: s.height / k });
  }
  const tile = new_canvas(Math.floor(512 * k + 0.5), Math.floor(512 * k + 0.5));
  const tc = tile.getContext('2d');
  tc.imageSmoothingQuality = 'high';
  tc.drawImage(bg_images[BG_SPACE], 0, 0, tile.width, tile.height);
  space = new_canvas(canvas.width, canvas.height);
  const sc = space.getContext('2d');
  sc.fillStyle = sc.createPattern(tile, 'repeat');
  sc.fillRect(0, 0, space.width, space.height);
}

/* the sprite of that name, or null if there is none */
function pic(name) { return pics.get(name) || null; }

/* its anchor at (x, y), at whole canvas pixels, whatever the transform */
function pic_draw(p, x, y, alpha) {
  if (!p || alpha <= 0) return;
  const k = app.k;
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha *= alpha;
  g.drawImage(p.s, Math.floor((x + p.ox) * k + 0.5), Math.floor((y + p.oy) * k + 0.5));
  g.restore();
}

function bg_draw(which) {
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  if (which === BG_SPACE) { if (space) g.drawImage(space, 0, 0); }
  else if (bg_images[which]) g.drawImage(bg_images[which], 0, 0, canvas.width, canvas.height);
  g.restore();
}

function space_tiled() { return space; }
