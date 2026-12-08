'use strict';
/* Run, Kitty, Run! — the cast, drawn from behind: Mimi the Persian, Nero the cane corso, and the treats. */

/**
 * Draws a list of soft shapes [x, y, rx, ry, rotation, colour] twice: first slightly fatter in the
 * outline colour, then filled. The result is one cartoon outline around the whole fluffy silhouette.
 */
function blobs(list, outline, o = 0.035) {
  ctx.fillStyle = outline;
  for (const s of list) {
    ctx.beginPath(); ctx.ellipse(s[0], s[1], s[2] + o, s[3] + o, s[4], 0, TAU); ctx.fill();
  }
  for (const s of list) {
    ctx.fillStyle = s[5];
    ctx.beginPath(); ctx.ellipse(s[0], s[1], s[2], s[3], s[4], 0, TAU); ctx.fill();
  }
}

/* ------------------------------------------------------------------ Mimi */
const CAT_HEIGHT = 1.05;      // metres from the ground to the top of her head

/**
 * sx, sy: where her feet are on screen; s: pixels per metre.
 * c: { pose: 'run' | 'air' | 'roll' | 'sit' | 'fly', phase, vy, rollA, lean, squash, alpha, t }
 * She is the shared model from mimi-cat/mimi.js, seen from behind and lit by the time of day.
 * Flying, she banks harder into a turn, and `phase` beats her wings.
 */
function drawCat(sx, sy, s, c) {
  lightMode = 1;
  const fly = c.pose === 'fly';
  const pose = { pose: c.pose, t: c.t, phase: c.phase, rise: clamp(c.vy / (fly ? 15 : JUMP_V), -1, 1), roll: c.rollA, lean: c.lean * (fly ? 1.7 : 1), squash: c.squash };
  Mimi.paint(ctx, Mimi.back(pose), { x: sx, y: sy, size: s * CAT_HEIGHT, alpha: c.alpha, tint: shade, outline: Mimi.colors.line, ow: 3.3 });
  lightMode = 0;
}

/** The protection bubble around her. It wobbles when something bounces off it and flickers when it is about to burst. */
function drawBubble(sx, sy, s, left, t, hit, wide) {
  const wob = Math.sin(t * 5) * 0.03 + hit * Math.sin(t * 38) * 0.09;
  const r = wide ? 1.02 : 0.8, cy = -0.6;
  ctx.save();
  ctx.translate(sx, sy);
  ctx.scale(s * (1 + wob), s * (1 - wob));
  if (left < 2 && Math.floor(t * 9) % 2 === 0) ctx.globalAlpha *= 0.35;
  const g = ctx.createRadialGradient(0, cy, r * 0.35, 0, cy, r);
  g.addColorStop(0, 'rgba(150,255,215,0.04)');
  g.addColorStop(0.8, 'rgba(150,255,215,0.22)');
  g.addColorStop(1, 'rgba(190,255,235,0.5)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0, cy, r, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 0.04; ctx.lineCap = 'round';
  ctx.stroke();
  ctx.lineWidth = 0.06;
  ctx.beginPath(); ctx.arc(0, cy, r * 0.8, Math.PI * 1.08, Math.PI * 1.42); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath(); ctx.ellipse(r * 0.5, cy - r * 0.52, r * 0.1, r * 0.06, 0.8, 0, TAU); ctx.fill();
  ctx.restore();
}

/* ------------------------------------------------------------------ Nero */
const DOG = { coat: '#1d1d26', mid: '#2b2b37', hi: '#3d3e52', rim: '#5a5c78', collar: '#d92b3f', spike: '#e3e8f0', tongue: '#f0708a', pad: '#4a4a5c' };

/**
 * A huge black cane corso seen from behind: cropped ears, a spiked collar, a stub of a tail.
 * d: { pose: 'run' | 'sit', phase, bark (0..1), t }
 */
function drawDog(sx, sy, s, d) {
  ctx.save();
  ctx.translate(sx, sy);
  ctx.scale(s, s);
  lightMode = 1;
  const C = shade(DOG.coat), M = shade(DOG.mid), Hi = shade(DOG.hi), R = shade(DOG.rim);
  const sit = d.pose === 'sit';
  const ph = d.phase, t = d.t || 0;
  const bob = sit ? Math.sin(t * 1.7) * 0.015 : Math.abs(Math.sin(ph)) * 0.1;
  const a = sit ? 0 : Math.sin(ph), l1 = Math.max(0, a), l2 = Math.max(0, -a);
  const low = sit ? 0.22 : 0;                       // sitting drops the hips
  const hy = -2.02 + low * 0.5 - bob * 0.6 - d.bark * 0.1;

  // ears first, so the skull overlaps their roots
  for (const side of [-1, 1]) {
    ctx.fillStyle = R;
    ctx.beginPath();
    ctx.moveTo(side * 0.14, hy - 0.2); ctx.lineTo(side * 0.37, hy - 0.68); ctx.lineTo(side * 0.47, hy - 0.08);
    ctx.fill();
    ctx.fillStyle = C;
    ctx.beginPath();
    ctx.moveTo(side * 0.17, hy - 0.2); ctx.lineTo(side * 0.365, hy - 0.61); ctx.lineTo(side * 0.44, hy - 0.1);
    ctx.fill();
  }

  const list = [];
  list.push([0, hy, 0.44, 0.36, 0, C]);                                              // skull
  list.push([-0.4, hy + 0.2, 0.15, 0.2, 0.25, M], [0.4, hy + 0.2, 0.15, 0.2, -0.25, M]);   // jowls
  list.push([0, -1.6 + low * 0.6 - bob, 0.63, 0.44, 0, C]);                          // neck and shoulders
  list.push([0, -1.05 + low - bob, 0.76, 0.6 - low * 0.3, 0, C]);                    // barrel and rump
  if (sit) {
    list.push([-0.52, -0.42, 0.36, 0.4, 0.15, C], [0.52, -0.42, 0.36, 0.4, -0.15, C]);
    list.push([-0.62, -0.1, 0.22, 0.12, 0, M], [0.62, -0.1, 0.22, 0.12, 0, M]);
  } else {
    list.push([-0.44, -0.62 - l1 * 0.12, 0.3, 0.52, 0.08, C], [0.44, -0.62 - l2 * 0.12, 0.3, 0.52, -0.08, C]);
    list.push([-0.46, -0.14 - l1 * 0.32, 0.2, 0.15, 0, M], [0.46, -0.14 - l2 * 0.32, 0.2, 0.15, 0, M]);
  }
  list.push([0, -1.5 + low - bob, 0.085, 0.2, Math.sin(sit ? t * 5 : ph * 2) * 0.25, C]);   // tail stub
  blobs(list, R, 0.03);

  // the shine of a short black coat: shoulder blades and spine
  ctx.strokeStyle = Hi; ctx.lineWidth = 0.05; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(-0.3, -1.52 + low * 0.6 - bob, 0.26, Math.PI * 1.05, Math.PI * 1.75);
  ctx.moveTo(0.52, -1.6 + low * 0.6 - bob);
  ctx.arc(0.3, -1.52 + low * 0.6 - bob, 0.26, Math.PI * 1.9, Math.PI * 1.25, true);
  ctx.moveTo(0, -1.3 + low - bob); ctx.lineTo(0, -0.85 + low - bob);
  ctx.stroke();

  // paw pads on whichever hind foot is in the air
  if (!sit) {
    ctx.fillStyle = shade(DOG.pad);
    for (const [x, k] of [[-0.46, l1], [0.46, l2]]) {
      if (k < 0.4) continue;
      const y = -0.14 - k * 0.32;
      ctx.beginPath(); ctx.ellipse(x, y - 0.03, 0.09, 0.07, 0, 0, TAU); ctx.fill();
      for (const dx of [-0.1, 0, 0.1]) { ctx.beginPath(); ctx.arc(x + dx, y + 0.07, 0.04, 0, TAU); ctx.fill(); }
    }
  }

  // red collar bristling with spikes
  const cy = hy + 0.36;
  ctx.fillStyle = shade(DOG.collar);
  rrect(-0.47, cy - 0.08, 0.94, 0.17, 0.08); ctx.fill();
  ctx.fillStyle = shade(DOG.spike);
  for (let i = -2; i <= 2; i++) {
    const x = i * 0.18;
    ctx.beginPath(); ctx.moveTo(x - 0.055, cy - 0.05); ctx.lineTo(x, cy - 0.2); ctx.lineTo(x + 0.055, cy - 0.05); ctx.fill();
  }

  // a wet tongue flaps out to one side; drool flies when he barks
  const tw = Math.sin((sit ? t * 3 : ph * 2) + 1) * 0.06;
  ctx.fillStyle = shade(DOG.tongue);
  ctx.beginPath(); ctx.ellipse(0.52 + tw, hy + 0.34, 0.07, 0.15 + d.bark * 0.05, -0.5 + tw * 3, 0, TAU); ctx.fill();
  if (d.bark > 0.2) {
    ctx.fillStyle = shade('#eef4ff');
    ctx.beginPath(); ctx.ellipse(-0.62, hy + 0.2 - d.bark * 0.2, 0.03, 0.06, 0.5, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(0.7, hy + 0.12 - d.bark * 0.25, 0.03, 0.06, -0.5, 0, TAU); ctx.fill();
  }
  lightMode = 0;
  ctx.restore();
}

/* ------------------------------------------------------------------ treats */
/** wings: a flying fish, flapping a little pair of them. */
function drawFish(sx, sy, s, t, wings) {
  ctx.save();
  ctx.translate(sx, sy);
  ctx.scale(s, s);
  ctx.rotate(Math.sin(t * 3) * 0.16);
  ctx.fillStyle = 'rgba(255,255,255,0.2)';
  ctx.beginPath(); ctx.arc(0, 0, 0.42, 0, TAU); ctx.fill();
  if (wings) {
    const beat = Math.sin(t * 17) * 0.5;
    for (const pass of [0, 1]) {
      const o = pass ? 0 : 0.032;
      ctx.fillStyle = pass ? '#ffffff' : '#4f7fb8';
      for (const side of [-1, 1]) {
        const a = 0.95 + beat, dx = side * Math.sin(a), dy = -Math.cos(a);     // which way the wing points
        ctx.beginPath();
        ctx.ellipse(0.02 + dx * 0.22, -0.1 + dy * 0.22, 0.25 + o, 0.1 + o, Math.atan2(dy, dx), 0, TAU);
        ctx.fill();
      }
    }
  }
  ctx.fillStyle = '#8a4a0c';                                   // outline
  ctx.beginPath(); ctx.ellipse(0.03, 0, 0.3, 0.2, 0, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.moveTo(-0.16, 0); ctx.lineTo(-0.46, -0.22); ctx.lineTo(-0.46, 0.22); ctx.fill();
  ctx.fillStyle = '#ff9a1f';
  ctx.beginPath(); ctx.moveTo(-0.18, 0); ctx.lineTo(-0.42, -0.16); ctx.lineTo(-0.42, 0.16); ctx.fill();
  ctx.fillStyle = '#ffb52e';
  ctx.beginPath(); ctx.ellipse(0.03, 0, 0.265, 0.165, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = '#ffe08a';
  ctx.beginPath(); ctx.ellipse(0.05, 0.055, 0.19, 0.075, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(0.16, -0.045, 0.058, 0, TAU); ctx.fill();
  ctx.fillStyle = '#3a2a26';
  ctx.beginPath(); ctx.arc(0.175, -0.045, 0.03, 0, TAU); ctx.fill();
  ctx.restore();
}

/** Power-ups float in a bubble: a bone to throw to Nero, a magnet for fish, a shield, or a pair of wings. */
const TREAT_GLOW = { bone: 'rgba(190,150,255,0.4)', magnet: 'rgba(120,220,255,0.4)', bubble: 'rgba(130,240,175,0.45)', wings: 'rgba(255,214,110,0.5)' };
function drawTreat(sx, sy, s, kind, t) {
  ctx.save();
  ctx.translate(sx, sy);
  ctx.scale(s, s);
  const pulse = 1 + Math.sin(t * 5) * 0.05;
  ctx.fillStyle = TREAT_GLOW[kind];
  ctx.beginPath(); ctx.arc(0, 0, 0.56 * pulse, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 0.05;
  ctx.beginPath(); ctx.arc(0, 0, 0.56 * pulse, 0, TAU); ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 0, 0.44, Math.PI * 1.1, Math.PI * 1.45); ctx.stroke();
  if (kind === 'bubble') {
    // a green shield with a paw on it
    ctx.rotate(Math.sin(t * 2) * 0.12);
    ctx.beginPath();
    ctx.moveTo(-0.27, -0.27); ctx.lineTo(0.27, -0.27); ctx.lineTo(0.27, 0);
    ctx.quadraticCurveTo(0.25, 0.25, 0, 0.36); ctx.quadraticCurveTo(-0.25, 0.25, -0.27, 0);
    ctx.closePath();
    ctx.lineJoin = 'round'; ctx.lineWidth = 0.08; ctx.strokeStyle = '#14573c'; ctx.stroke();
    ctx.fillStyle = '#35c486'; ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.ellipse(0, 0.08, 0.1, 0.085, 0, 0, TAU); ctx.fill();
    for (const [x, y] of [[-0.12, -0.05], [0, -0.11], [0.12, -0.05]]) { ctx.beginPath(); ctx.arc(x, y, 0.047, 0, TAU); ctx.fill(); }
    ctx.restore();
    return;
  }
  if (kind === 'wings') {
    const beat = Math.sin(t * 8) * 0.22;
    for (const pass of [0, 1]) {
      const o = pass ? 0 : 0.035;
      ctx.fillStyle = pass ? '#ffffff' : '#8a6a1c';
      for (const side of [-1, 1]) {
        for (const [a0, len] of [[0.6, 0.3], [0.12, 0.37], [-0.36, 0.29]]) {
          const a = a0 + beat, d = len / 2 + 0.03;
          ctx.beginPath();
          ctx.ellipse(side * Math.cos(a) * d, 0.06 - Math.sin(a) * d, len / 2 + o, 0.085 + o, -side * a, 0, TAU);
          ctx.fill();
        }
      }
    }
    ctx.restore();
    return;
  }
  ctx.rotate(Math.sin(t * 2) * 0.2 - 0.5);
  if (kind === 'bone') {
    for (const pass of [0, 1]) {
      const o = pass ? 0 : 0.035;
      ctx.fillStyle = pass ? '#fffaf0' : '#5b4a6e';
      rrect(-0.24, -0.075 - o, 0.48, 0.15 + o * 2, 0.07); ctx.fill();
      for (const [x, y] of [[-0.25, -0.09], [-0.25, 0.09], [0.25, -0.09], [0.25, 0.09]]) {
        ctx.beginPath(); ctx.arc(x, y, 0.1 + o, 0, TAU); ctx.fill();
      }
    }
  } else {
    ctx.lineCap = 'butt';
    ctx.strokeStyle = '#1f3a5c'; ctx.lineWidth = 0.21;
    ctx.beginPath(); ctx.moveTo(-0.17, -0.27); ctx.lineTo(-0.17, 0.05); ctx.arc(0, 0.05, 0.17, Math.PI, 0, true); ctx.lineTo(0.17, -0.27); ctx.stroke();
    ctx.strokeStyle = '#e8383f'; ctx.lineWidth = 0.14;
    ctx.beginPath(); ctx.moveTo(-0.17, -0.12); ctx.lineTo(-0.17, 0.05); ctx.arc(0, 0.05, 0.17, Math.PI, 0, true); ctx.lineTo(0.17, -0.12); ctx.stroke();
    ctx.strokeStyle = '#e9eef4';
    ctx.beginPath(); ctx.moveTo(-0.17, -0.235); ctx.lineTo(-0.17, -0.12); ctx.moveTo(0.17, -0.235); ctx.lineTo(0.17, -0.12); ctx.stroke();
  }
  ctx.restore();
}

/** The little cloud of a scuffle, for the moment Nero catches up. */
function drawScuffle(sx, sy, s, t) {
  ctx.save();
  ctx.translate(sx, sy);
  ctx.scale(s, s);
  const puff = [[0, -0.7, 0.75], [-0.7, -0.5, 0.5], [0.72, -0.55, 0.52], [-0.35, -1.25, 0.5], [0.4, -1.2, 0.48], [0, -0.25, 0.6]];
  for (const pass of [0, 1]) {
    ctx.fillStyle = pass ? '#f3efe6' : '#8f8a80';
    for (let i = 0; i < puff.length; i++) {
      const p = puff[i], w = Math.sin(t * 14 + i * 1.7) * 0.08;
      ctx.beginPath(); ctx.arc(p[0] + w, p[1] - w * 0.6, p[2] * (1 + Math.sin(t * 11 + i) * 0.07) + (pass ? 0 : 0.04), 0, TAU); ctx.fill();
    }
  }
  // stars and a paw or two fly out of the cloud
  ctx.fillStyle = '#ffd23f';
  for (let i = 0; i < 5; i++) {
    const a = t * 5 + i * 1.26, r = 1.15 + Math.sin(t * 7 + i) * 0.15;
    const x = Math.cos(a) * r, y = -0.75 + Math.sin(a) * r * 0.75;
    ctx.beginPath();
    for (let j = 0; j < 8; j++) { const rr = j & 1 ? 0.06 : 0.15, b = (j / 8) * TAU + t * 3; ctx.lineTo(x + Math.cos(b) * rr, y + Math.sin(b) * rr); }
    ctx.fill();
  }
  ctx.restore();
}
