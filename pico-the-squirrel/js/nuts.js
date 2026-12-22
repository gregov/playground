'use strict';
/* Pico the Squirrel — hazelnuts: the plain ones Pico collects, the special ones that give him powers,
 * and the giant rainbow one that is his prize. */

/* r: size. lasts: how many seconds the power lasts. rgb: the colour it glows. */
const NUT = {
  nut:    { r: 7.5, light: '#dca668', dark: '#8d5527', cap: '#f0d7ad', line: '#4b2412' },
  speed:  { r: 10.5, light: '#ffffff', dark: '#7fd0ea', cap: '#eafcff', line: '#2f7f9c', rgb: '170,236,255', lasts: 10,
            shout: 'ZOOM!', says: 'Diamond hazelnut! Pico runs like the wind.' },
  big:    { r: 10.5, light: '#fff0a0', dark: '#f0a61c', cap: '#fff8d6', line: '#9a5e08', rgb: '255,221,110', lasts: 10,
            shout: 'HUGE!', says: 'Golden hazelnut! Pico is huge, and nothing can stop him.' },
  shield: { r: 10.5, light: '#ff9c9c', dark: '#cf1f3f', cap: '#ffd6d6', line: '#7d0f25', rgb: '255,140,160', lasts: 12,
            shout: 'SAFE!', says: 'Ruby hazelnut! A bubble keeps Pico safe.' },
  jump:   { r: 10.5, light: '#dcb4ff', dark: '#8644d6', cap: '#f2e2ff', line: '#4c1f8a', rgb: '205,155,255', lasts: 10,
            shout: 'BOING!', says: 'Purple hazelnut! Pico jumps sky-high.' },
  swim:   { r: 10.5, light: '#9ccbff', dark: '#2860dc', cap: '#d9eaff', line: '#143a8f', rgb: '120,175,255', lasts: Infinity,
            shout: 'SPLASH!', says: 'Blue hazelnut! Now Pico can dive into the water.' },
  prize:  { r: 58, cap: '#fff3c4', line: '#5b2a86' },
};
const POWERS = ['speed', 'big', 'shield', 'jump', 'swim'];

const nuts = [];          // { kind, x, y, gone: seconds until it is back, seed }

/** Pico eats whatever hazelnut he touches. */
function stepNuts(dt) {
  const p = pico, cx = p.x, cy = p.y - 14 * p.size;
  for (const n of nuts) {
    if (n.gone > 0) {
      n.gone -= dt;
      if (n.gone <= 0) { spark(n.x, n.y, 6, '#fff', 70); if (near(n.x)) Sound.regrow(); }     // a special one has grown back
      continue;
    }
    const reach = 13 * p.size + NUT[n.kind].r + 4;
    if ((n.x - cx) ** 2 + (n.y - cy) ** 2 < reach * reach) eat(n);
  }
}

function eat(n) {
  const k = NUT[n.kind], p = pico;
  if (n.kind === 'prize') {
    game.won = true;
    for (const c of RAINBOW) spark(n.x, n.y, 8, c, 260);
    ring(n.x, n.y, '#fff', 160, 0.9);
    flash('255,250,220', 0.6);
    return;
  }
  if (n.kind === 'nut') {
    n.gone = Infinity;
    game.nuts++;
    spark(n.x, n.y, 4, '#ffe9a8', 60);
    ring(n.x, n.y, '#ffe9a8', 16, 0.3);
    Sound.nut();
    return;
  }
  p.pow[n.kind] = k.lasts;
  n.gone = k.lasts + 1.5;                   // it grows back once its power has worn off
  p.sq = 0.18;
  spark(n.x, n.y, 14, `rgb(${k.rgb})`, 140);
  ring(n.x, n.y, `rgb(${k.rgb})`, 60, 0.55);
  flash(k.rgb, 0.22);
  Sound.power(n.kind);
  word(p.x, p.y - 44 * p.size, k.shout, `rgb(${k.rgb})`);
  tell(n.kind, k.says);
}

/* ------------------------------------------------------------------ drawing */

/** The outline of a hazelnut around 0, 0: round shoulders, and a little point at the bottom. */
function nutPath(c, r) {
  c.moveTo(0, r * 1.12);
  c.bezierCurveTo(r * 0.5, r * 0.85, r * 1.02, r * 0.45, r, -r * 0.1);
  c.bezierCurveTo(r * 0.98, -r * 0.7, r * 0.55, -r * 0.96, 0, -r * 0.96);
  c.bezierCurveTo(-r * 0.55, -r * 0.96, -r * 0.98, -r * 0.7, -r, -r * 0.1);
  c.bezierCurveTo(-r * 1.02, r * 0.45, -r * 0.5, r * 0.85, 0, r * 1.12);
}

/** One hazelnut, without its glow. t: the time, which turns the colours of the rainbow one. */
function drawNutShape(c, x, y, r, kind, t) {
  const k = NUT[kind];
  c.save();
  c.translate(x, y);
  c.lineJoin = 'round';
  c.beginPath(); nutPath(c, r);
  c.strokeStyle = k.line; c.lineWidth = Math.max(1.6, r * 0.24); c.stroke();
  c.save();
  c.clip();
  const shell = c.createLinearGradient(-r * 0.7, -r, r * 0.7, r);
  if (kind === 'prize') {
    for (let i = 0; i <= 6; i++) shell.addColorStop(i / 6, `hsl(${(i * 60 + t * 80) % 360}, 96%, 63%)`);
  } else {
    shell.addColorStop(0, k.light); shell.addColorStop(1, k.dark);
  }
  c.fillStyle = shell;
  c.fillRect(-r * 1.2, -r * 1.2, r * 2.4, r * 2.5);
  if (kind !== 'nut') {                                 // cut like a gem: flat faces that catch the light
    c.fillStyle = 'rgba(255,255,255,.36)';
    c.beginPath(); c.moveTo(-r * 0.15, -r * 0.3); c.lineTo(-r * 1.1, -r * 0.1); c.lineTo(-r * 0.35, r * 0.75); c.fill();
    c.fillStyle = 'rgba(255,255,255,.16)';
    c.beginPath(); c.moveTo(-r * 0.15, -r * 0.3); c.lineTo(r * 0.55, -r * 0.2); c.lineTo(0, r * 1.2); c.lineTo(-r * 0.35, r * 0.75); c.fill();
    c.fillStyle = 'rgba(0,0,50,.1)';
    c.beginPath(); c.moveTo(r * 0.55, -r * 0.2); c.lineTo(r * 1.1, -r * 0.1); c.lineTo(0, r * 1.2); c.fill();
  }
  c.fillStyle = k.cap;                                  // the pale cap it grew from
  c.beginPath(); c.ellipse(0, -r * 0.94, r * 0.9, r * 0.5, 0, 0, TAU); c.fill();
  c.strokeStyle = k.line; c.lineWidth = Math.max(0.8, r * 0.09);
  c.beginPath(); c.ellipse(0, -r * 0.94, r * 0.9, r * 0.5, 0, 0, Math.PI); c.stroke();
  c.restore();
  c.fillStyle = 'rgba(255,255,255,.88)';
  c.beginPath(); c.ellipse(-r * 0.45, -r * 0.02, r * 0.14, r * 0.28, 0.45, 0, TAU); c.fill();
  c.restore();
}

function drawNuts(x0, x1) {
  for (const n of nuts) {
    if (n.gone > 0 || n.x < x0 - 220 || n.x > x1 + 220) continue;
    if (n.kind === 'prize') { drawPrize(n.x, n.y); continue; }
    const k = NUT[n.kind], y = n.y + Math.sin(clock * 2.6 + n.seed) * (k.rgb ? 3.5 : 2);
    if (k.rgb) {
      const glow = ctx.createRadialGradient(n.x, y, 2, n.x, y, 30);
      glow.addColorStop(0, `rgba(${k.rgb},${0.6 + 0.2 * Math.sin(clock * 4 + n.seed)})`);
      glow.addColorStop(1, `rgba(${k.rgb},0)`);
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(n.x, y, 30, 0, TAU); ctx.fill();
    }
    drawNutShape(ctx, n.x, y, k.r, n.kind, clock);
    if (k.rgb) {                                        // twinkles going round it
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      for (let i = 0; i < 3; i++) {
        const a = clock * 1.7 + n.seed + i * TAU / 3;
        star(ctx, n.x + Math.cos(a) * 18, y + Math.sin(a) * 16, 2.6 + 1.8 * Math.sin(clock * 6 + i * 2 + n.seed));
      }
      ctx.fill();
    }
  }
}

/** The giant rainbow hazelnut, shining. */
function drawPrize(x, y0) {
  const r = NUT.prize.r, t = clock, y = y0 + Math.sin(t * 1.5) * 5;
  const glow = ctx.createRadialGradient(x, y, r * 0.5, x, y, r * 3.4);
  glow.addColorStop(0, 'rgba(255,250,214,.85)');
  glow.addColorStop(0.4, 'rgba(255,240,180,.3)');
  glow.addColorStop(1, 'rgba(255,240,180,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(x, y, r * 3.4, 0, TAU); ctx.fill();

  ctx.save();
  ctx.translate(x, y);
  ctx.save();                                           // rays turning slowly behind it
  ctx.rotate(t * 0.22);
  for (let i = 0; i < 14; i++) {
    const a = i / 14 * TAU, len = r * (i % 2 ? 2.0 : 2.9) * (1 + 0.07 * Math.sin(t * 3 + i * 1.7));
    ctx.fillStyle = `rgba(255,255,255,${i % 2 ? 0.24 : 0.4})`;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a - 0.09) * r * 0.8, Math.sin(a - 0.09) * r * 0.8);
    ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len);
    ctx.lineTo(Math.cos(a + 0.09) * r * 0.8, Math.sin(a + 0.09) * r * 0.8);
    ctx.fill();
  }
  ctx.restore();
  const pulse = 1 + Math.sin(t * 2.4) * 0.03;
  ctx.scale(pulse, pulse);
  drawNutShape(ctx, 0, 0, r, 'prize', t);
  ctx.fillStyle = 'rgba(255,255,255,.5)';              // a broad shine across the shell
  ctx.beginPath(); ctx.ellipse(-r * 0.34, -r * 0.05, r * 0.2, r * 0.5, 0.42, 0, TAU); ctx.fill();
  ctx.restore();

  ctx.fillStyle = '#fff';                               // and sparkles all around
  ctx.beginPath();
  for (let i = 0; i < 12; i++) {
    const life = (t * 0.6 + hash(71, i)) % 1, turn = Math.floor(t * 0.6 + hash(71, i));
    const a = hash(72, i + turn * 12) * TAU, d = r * (1.15 + hash(73, i + turn * 12) * 1.5);
    star(ctx, x + Math.cos(a) * d, y + Math.sin(a) * d * 0.9, Math.sin(life * Math.PI) * (5 + hash(74, i) * 7));
  }
  ctx.fill();
}

/** A picture of a hazelnut for the score line, as an image address. */
function nutIcon(kind) {
  const el = document.createElement('canvas');
  el.width = el.height = 72;
  drawNutShape(el.getContext('2d'), 36, 35, 25, kind, 0);
  return el.toDataURL();
}
