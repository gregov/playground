'use strict';
/* Perigee: the assembly hall. A craft grows from its first part: pick a part in the list, then one of the green
 * points where it can go. Parts put on a flank are mirrored on the other side. */

const ed = { parts: [], name: 'Untitled', held: null, sel: -1, cat: null, hover: null, zoom: 1, pan: [0, 0], sym: true, undo: [], redo: [] };

// ---------- undo: every change to the craft is one step back ----------

const edState = () => JSON.stringify({ name: ed.name, parts: ed.parts.map((p) => ({ id: p.id, parent: p.parent, node: p.node, off: p.off, twin: p.twin })) });
function edRestore(text) {
  const st = JSON.parse(text);
  ed.parts = st.parts.map((x) => {
    const p = newPart(x.id);
    p.parent = x.parent; p.node = x.node;
    if (x.off) p.off = x.off;
    if (x.twin != null) p.twin = x.twin;
    return p;
  });
  layout(ed.parts);
  ed.name = st.name;
  document.getElementById('ed-name').value = ed.name;
  ed.sel = -1;
  edRefresh();
}
// call before changing the craft
function edPush() {
  ed.undo.push(edState());
  if (ed.undo.length > 200) ed.undo.shift();
  ed.redo = [];
}
function edUndo() {
  if (!ed.undo.length) { flash('Nothing to undo.'); return; }
  ed.redo.push(edState());
  edRestore(ed.undo.pop());
}
function edRedo() {
  if (!ed.redo.length) { flash('Nothing to redo.'); return; }
  ed.undo.push(edState());
  edRestore(ed.redo.pop());
}
// the canvas between the two side panels, whatever their width on this screen
const ED_LEFT = () => document.getElementById('ed-palette').offsetWidth, ED_RIGHT = () => document.getElementById('ed-side').offsetWidth;

function editorOpen() {
  if (!ed.parts.length && game.lastDesign) loadDesign(game.lastDesign);
  ed.held = null; ed.sel = -1;
  document.getElementById('ed-name').value = ed.name;
  buildPalette();
  edRefresh();
}

function loadDesign(d) {
  ed.parts = buildParts(d.parts.map((x) => (Array.isArray(x) ? { id: x[0], parent: x[1], node: x[2], off: x[3] } : x))
    .filter((x) => { try { partDef(x.id); return true; } catch (e) { return false; } }));
  ed.name = d.name;
  ed.sel = -1;
  ed.zoom = 1; ed.pan = [0, 0];
  document.getElementById('ed-name').value = ed.name;
}

function buildPalette() {
  const list = partsAvailable();
  const cats = [...new Set(list.map((p) => p.cat))];
  if (!cats.includes(ed.cat)) ed.cat = cats[0];
  const cb = document.getElementById('ed-cats');
  cb.innerHTML = '';
  for (const c of cats) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = c; b.className = c === ed.cat ? 'on' : '';
    b.dataset.tip = 'Show the ' + c.toLowerCase() + ' parts.';
    b.onclick = () => { ed.cat = c; buildPalette(); };
    cb.appendChild(b);
  }
  const box = document.getElementById('ed-parts');
  box.innerHTML = '';
  for (const d of list.filter((p) => p.cat === ed.cat)) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'pitem' + (ed.held === d.id ? ' held' : '');
    b.dataset.tip = (d.desc ? d.desc + ' ' : '') + partFacts(d);
    const thumb = document.createElement('canvas');
    thumb.width = 88; thumb.height = 88;
    const c = thumb.getContext('2d');
    const p = newPart(d.id);
    const s = 70 / Math.max(d.w, d.h, 0.6);
    c.translate(44, 44);
    drawPart(c, p, s);
    const txt = document.createElement('div');
    txt.innerHTML = '<div class="nm"></div><div class="ct"></div>';
    txt.querySelector('.nm').textContent = d.name;
    txt.querySelector('.ct').textContent = money(d.cost) + '  ' + (d.mass * 1000 + Object.values(d.res || {}).reduce((x, y) => x + y, 0) - (d.res && d.res.power || 0) - (d.empty ? d.res.ore : 0)).toFixed(0) + ' kg';
    b.append(thumb, txt);
    b.onclick = () => { ed.held = ed.held === d.id ? null : d.id; ed.sel = -1; buildPalette(); edRefresh(); sound('click'); };
    box.appendChild(b);
  }
}

// ---------- geometry ----------

function edView() {
  const left = ED_LEFT(), right = ED_RIGHT();
  let x0 = -1, x1 = 1, y0 = -1, y1 = 1;
  for (const p of ed.parts) {
    const [w, h] = footprint(p);
    x0 = Math.min(x0, p.x - w / 2); x1 = Math.max(x1, p.x + w / 2);
    y0 = Math.min(y0, p.y - h / 2); y1 = Math.max(y1, p.y + h / 2);
  }
  const aw = W - left - right, ah = H - 40;
  const s = clamp(Math.min(aw / (x1 - x0 + 6), ah / (y1 - y0 + 4)), 6, 70) * ed.zoom;
  return { s, ox: left + aw / 2 - (x0 + x1) / 2 * s + ed.pan[0], oy: 20 + ah / 2 + (y0 + y1) / 2 * s + ed.pan[1] };
}
const edToScreen = (V, x, y) => [V.ox + x * V.s, V.oy - y * V.s];

// the places the held part could go: { parent, node, x, y } in craft metres
function edNodes(held) {
  const d = partDef(held);
  const out = [];
  if (!ed.parts.length) return d.fairing ? [] : [{ parent: -1, node: null, x: 0, y: 0 }];
  const kids = childrenOf(ed.parts);
  ed.parts.forEach((q, i) => {
    const qd = partDef(q.id);
    const [w, h] = footprint(q);
    const taken = (node) => kids[i].some((k) => ed.parts[k].node === node) ||
      (node === 'bottom' && q.node === 'top') || (node === 'top' && q.node === 'bottom');
    // a docking port's face stays free; only a port that starts the craft takes a part on its back
    const stackOk = !qd.port || q.parent < 0;
    // a fairing goes only on top, and nothing goes on a fairing
    if (qd.fairing) return;
    if (d.fairing) { if (!taken('top') && !qd.port) out.push({ parent: i, node: 'top', x: q.x, y: q.y + h / 2 }); return; }
    if (d.attach !== 'side' && stackOk) {
      if (!taken('bottom')) out.push({ parent: i, node: 'bottom', x: q.x, y: q.y - h / 2 });
      if (!taken('top') && !qd.port) out.push({ parent: i, node: 'top', x: q.x, y: q.y + h / 2 });
    }
    // flanks take side parts, and a radial decoupler's flank takes a whole booster
    if (d.attach !== 'stack' || qd.decoupler) {
      if (qd.side) {
        if (q.node !== 'right') out.push({ parent: i, node: 'left', x: q.x - w / 2, y: q.y, side: true });
        if (q.node !== 'left') out.push({ parent: i, node: 'right', x: q.x + w / 2, y: q.y, side: true });
      }
    }
  });
  return out;
}

function edPointer(x, y) {
  const V = edView();
  if (ed.held) {
    let best = null, bd = 48;
    for (const n of edNodes(ed.held)) {
      const [sx, sy] = edToScreen(V, n.x, n.y);
      let d = Math.hypot(sx - x, sy - y);
      let off = 0;
      if (n.side) {
        // slide along the flank
        const q = ed.parts[n.parent];
        const h = footprint(q)[1], ch = partDef(ed.held).h;
        const lim = Math.max(0, (h - Math.min(ch, h)) / 2);
        off = clamp(Math.round(((V.oy - y) / V.s - q.y) * 10) / 10, -lim, lim);
        d = Math.hypot(sx - x, V.oy - (q.y + off) * V.s - y);
      }
      if (d < bd) { bd = d; best = { ...n, off, dist: d }; }
    }
    ed.hover = best;
  } else {
    ed.hover = null;
    ed.hoverPart = edHit(V, x, y);
  }
}

function edHit(V, x, y) {
  for (let i = ed.parts.length - 1; i >= 0; i--) {
    const p = ed.parts[i];
    const [w, h] = footprint(p);
    const [sx, sy] = edToScreen(V, p.x, p.y);
    if (Math.abs(x - sx) < w * V.s / 2 + 3 && Math.abs(y - sy) < h * V.s / 2 + 3) return i;
  }
  return -1;
}

function edClick(x, y) {
  edPointer(x, y);
  const hit = edHit(edView(), x, y);
  // on the craft itself only a click right on a green point attaches; elsewhere it picks the part
  if (ed.held && ed.hover && (hit < 0 || ed.hover.dist < 16)) {
    edAttach(ed.hover);
    sound('click');
    return;
  }
  if (hit >= 0) {
    if (ed.held) { ed.held = null; buildPalette(); }
    ed.sel = hit;
  } else if (ed.held) {
    flash(edNodes(ed.held).length ? 'Click one of the green points to put the ' + partDef(ed.held).name + ' on.' : edNowhere(ed.held));
  } else ed.sel = -1;
  edRefresh();
}

// why a part has nowhere to go
function edNowhere(id) {
  const d = partDef(id);
  if (d.attach === 'side') return 'The ' + d.name + ' goes on the flank of a capsule, probe core, tank or similar: add one first.';
  return 'No free top or bottom for the ' + d.name + ': remove a part, or add one it can go under.';
}

function edAttach(n) {
  edPush();
  const mk = (parent, node) => {
    const p = newPart(ed.held);
    p.parent = parent; p.node = node; if (n.off) p.off = n.off;
    ed.parts.push(p);
    return ed.parts.length - 1;
  };
  const i = mk(n.parent, n.node);
  if (ed.sym && n.parent >= 0) {
    const q = ed.parts[n.parent];
    let j = -1;
    if (n.node === 'left' || n.node === 'right') {
      const other = n.node === 'left' ? 'right' : 'left';
      if (q.twin != null) j = mk(q.twin, other);
      else if (Math.abs(q.x) < 0.01) j = mk(n.parent, other);
    } else if (q.twin != null) j = mk(q.twin, n.node);
    if (j >= 0) { ed.parts[i].twin = j; ed.parts[j].twin = i; }
  }
  layout(ed.parts);
  ed.sel = -1;
  edRefresh();
}

function edRemove(i) {
  if (i < 0) return;
  edPush();
  const gone = new Set(subtree(ed.parts, i));
  const t = ed.parts[i].twin;
  if (t != null) for (const k of subtree(ed.parts, t)) gone.add(k);
  const keep = [...ed.parts.keys()].filter((k) => !gone.has(k));
  const map = new Map(keep.map((k, n) => [k, n]));
  ed.parts = keep.map((k) => {
    const p = ed.parts[k];
    return { ...p, parent: map.has(p.parent) ? map.get(p.parent) : -1, twin: map.has(p.twin) ? map.get(p.twin) : undefined };
  });
  if (ed.parts.length && ed.parts.filter((p) => p.parent < 0).length > 1) {
    // never leave pieces floating: keep the root's tree only
    const root = ed.parts.findIndex((p) => p.parent < 0);
    const sub = new Set(subtree(ed.parts, root));
    const k2 = [...ed.parts.keys()].filter((k) => sub.has(k));
    const m2 = new Map(k2.map((k, n) => [k, n]));
    ed.parts = k2.map((k) => ({ ...ed.parts[k], parent: m2.has(ed.parts[k].parent) ? m2.get(ed.parts[k].parent) : -1,
      twin: m2.has(ed.parts[k].twin) ? m2.get(ed.parts[k].twin) : undefined }));
  }
  layout(ed.parts);
  ed.sel = -1;
  edRefresh();
}

// ---------- drawing ----------

function drawEditor() {
  const c = cx2;
  c.setTransform(DPR, 0, 0, DPR, 0, 0);
  if (art.hallbg) {
    const im = art.hallbg, k = Math.max(W / im.width, H / im.height);
    c.drawImage(im, (W - im.width * k) / 2, (H - im.height * k) / 2, im.width * k, im.height * k);
    c.fillStyle = 'rgba(8,12,20,0.55)'; c.fillRect(0, 0, W, H);
  } else {
    c.fillStyle = '#121925'; c.fillRect(0, 0, W, H);
  }
  const V = edView();
  // a grid in metres
  c.strokeStyle = 'rgba(120,150,200,0.08)'; c.lineWidth = 1;
  const step = V.s;
  for (let x = V.ox % step; x < W; x += step) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke(); }
  for (let y = V.oy % step; y < H; y += step) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
  c.strokeStyle = 'rgba(120,150,200,0.2)';
  c.beginPath(); c.moveTo(V.ox, 0); c.lineTo(V.ox, H); c.stroke();
  c.save();
  c.translate(V.ox, V.oy);
  const mp = ed.parts.length ? massProps({ parts: ed.parts }) : null;
  ed.parts.forEach((p, i) => drawPart(c, p, V.s, {
    hilite: i === ed.sel ? '#ffd34d' : i === ed.hoverPart && !ed.held ? 'rgba(255,255,255,0.4)' : null }));
  drawShells(c, ed.parts, V.s, true);
  // the ghost of the part about to go on
  if (ed.held && ed.hover) {
    const tmp = ed.parts.map((p) => ({ ...p }));
    const g = newPart(ed.held); g.parent = ed.hover.parent; g.node = ed.hover.node; if (ed.hover.off) g.off = ed.hover.off;
    tmp.push(g);
    if (ed.sym && ed.hover.parent >= 0) {
      const q = tmp[ed.hover.parent];
      const side = ed.hover.node === 'left' || ed.hover.node === 'right';
      const other = ed.hover.node === 'left' ? 'right' : 'left';
      let tw = null;
      if (side && q.twin != null) tw = { parent: q.twin, node: other };
      else if (side && Math.abs(q.x) < 0.01) tw = { parent: ed.hover.parent, node: other };
      else if (!side && q.twin != null) tw = { parent: q.twin, node: ed.hover.node };
      if (tw) { const g2 = newPart(ed.held); g2.parent = tw.parent; g2.node = tw.node; if (ed.hover.off) g2.off = ed.hover.off; tmp.push(g2); }
    }
    layout(tmp);
    for (let k = ed.parts.length; k < tmp.length; k++) drawPart(c, tmp[k], V.s, { ghost: true });
  }
  // centre of mass
  if (mp) {
    c.strokeStyle = '#ffd34d'; c.fillStyle = '#ffd34d'; c.lineWidth = 2;
    c.beginPath(); c.arc(mp.cx * V.s, -mp.cy * V.s, 7, 0, 7); c.stroke();
    c.beginPath(); c.moveTo(mp.cx * V.s, -mp.cy * V.s); c.arc(mp.cx * V.s, -mp.cy * V.s, 7, 0, Math.PI / 2); c.fill();
    c.beginPath(); c.moveTo(mp.cx * V.s, -mp.cy * V.s); c.arc(mp.cx * V.s, -mp.cy * V.s, 7, Math.PI, Math.PI * 1.5); c.fill();
  }
  // the stage each engine lights in and each decoupler lets go in
  if (ed.parts.length) {
    const num = new Map();
    stagesOf({ parts: ed.parts }).forEach((st, k) => { for (const i of st.ignite.concat(st.decouple)) if (!num.has(i)) num.set(i, k + 1); });
    c.font = 'bold 12px system-ui, sans-serif'; c.textAlign = 'center';
    for (const [i, n] of num) {
      const p = ed.parts[i], [w] = footprint(p);
      const x = (p.x + (p.x < -0.01 ? -1 : 1) * (w / 2) ) * V.s + (p.x < -0.01 ? -12 : 12), y = -p.y * V.s;
      c.fillStyle = partDef(p.id).decoupler || partDef(p.id).fairing ? '#e3b23c' : '#ff7b3a';
      c.beginPath(); c.arc(x, y, 9, 0, 7); c.fill();
      c.fillStyle = '#111'; c.fillText(String(n), x, y + 4);
    }
  }
  c.restore();
  if (ed.held) {
    // the places the held part can go: big, outlined and pulsing, so they show on any background
    const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 220);
    for (const n of edNodes(ed.held)) {
      const [sx, sy] = edToScreen(V, n.x, n.y + (ed.hover && ed.hover.parent === n.parent && ed.hover.node === n.node ? ed.hover.off || 0 : 0));
      const on = ed.hover && ed.hover.parent === n.parent && ed.hover.node === n.node;
      // smaller when the craft is drawn small, so the points do not hide it
      const k = clamp(V.s / 40, 0.55, 1);
      const r = (on ? 11 : 7 + 2 * pulse) * k;
      c.fillStyle = 'rgba(0,0,0,0.55)';
      c.beginPath(); c.arc(sx, sy, r + 3, 0, 7); c.fill();
      c.fillStyle = on ? '#9dff9d' : '#46e046';
      c.beginPath(); c.arc(sx, sy, r, 0, 7); c.fill();
      c.strokeStyle = '#fff'; c.lineWidth = 2;
      c.beginPath(); c.arc(sx, sy, r, 0, 7); c.stroke();
    }
  }
}

// ---------- the side panel ----------

function edRefresh() {
  const sel = document.getElementById('ed-sel');
  if (ed.sel >= 0 && ed.parts[ed.sel]) {
    const p = ed.parts[ed.sel], d = partDef(p.id);
    sel.innerHTML = '<b></b><p class="muted"></p><div class="row"><button type="button" class="warn" id="ed-del">Remove' +
      (p.twin != null ? ' (both)' : '') + '</button></div>';
    sel.querySelector('b').textContent = d.name + ' - ' + money(d.cost);
    sel.querySelector('p').textContent = (d.desc || '') + ' ' + partFacts(d);
    sel.querySelector('#ed-del').onclick = () => edRemove(ed.sel);
  } else if (ed.held) {
    const d = partDef(ed.held);
    sel.innerHTML = '<b></b><p class="muted"></p>';
    sel.querySelector('b').textContent = d.name;
    sel.querySelector('p').textContent = (d.desc || '') + ' ' + partFacts(d);
  } else sel.innerHTML = '';
  const st = document.getElementById('ed-stats');
  if (!ed.parts.length) { st.innerHTML = '<p class="muted">Start with a capsule or a probe core.</p>'; return; }
  const v = { parts: ed.parts };
  const mp = massProps(v);
  const asl = deltaV(v, 1, G0), vac = deltaV(v, 0, G0);
  const cost = vesselCost(ed.parts);
  let html = '<table><tr><td>Parts</td><td>' + ed.parts.length + '</td></tr>' +
    '<tr><td>Mass</td><td>' + (mp.m / 1000).toFixed(2) + ' t</td></tr>' +
    '<tr><td>Cost</td><td class="' + (cost > game.funds ? 'bad' : '') + '">' + money(cost) + '</td></tr>' +
    '<tr><td>Delta-v (vacuum)</td><td>' + Math.round(vac.reduce((s, x) => s + x.dv, 0)).toLocaleString('en-US') + ' m/s</td></tr>' +
    '<tr><td>Delta-v (sea level)</td><td>' + Math.round(asl.reduce((s, x) => s + x.dv, 0)).toLocaleString('en-US') + ' m/s</td></tr>' +
    '<tr><td>Lift-off thrust/weight</td><td>' + (asl[0] ? asl[0].twr.toFixed(2) : '0') + '</td></tr></table>';
  // the staging, in the order Space fires it (the numbers are on the craft too)
  const stg = stagesOf(v);
  if (stg.length) html += '<div class="stages"><b>Staging (Space), first to last</b>' + stg.map((x, i) => '<div class="stage-row"><span class="badge">' + (i + 1) +
    '</span><span>' + esc(stageWords(ed.parts, x, stg.slice(0, i))) + '</span></div>').join('') + '</div>';
  html += '<div class="stages">';
  vac.forEach((s, i) => {
    if (s.dv < 1) return;
    html += '<div class="stage-row"><span>Burn ' + (i + 1) + '</span><span>' + Math.round(s.dv) + ' m/s, ' + Math.round(s.t) + ' s, TWR ' + s.twr.toFixed(1) + '</span></div>';
  });
  html += '</div>';
  const warn = [];
  const cmd = vesselCmd(v);
  if (!cmd.any) warn.push('No capsule or probe core: it cannot fly.');
  if (cmd.crew && !ed.parts.some((p) => partDef(p.id).chute)) warn.push('A crew with no parachute.');
  if (cmd.crew && !ed.parts.some((p) => partDef(p.id).shield)) warn.push('No heat shield: a return from orbit will burn.');
  if (asl[0] && asl[0].twr < 1.05) warn.push('Too heavy to lift off: thrust/weight under 1.');
  if (cmd.probe && !cmd.crew && !ed.parts.some((p) => { const d = partDef(p.id); return d.solar || d.rtg || d.fuelcell; })) warn.push('No power source: the probe dies when its battery is flat.');
  if (warn.length) html += '<div class="warnings">' + warn.map((w) => '&#9888; ' + esc(w)).join('<br>') + '</div>';
  st.innerHTML = html;
  document.getElementById('ed-launch').disabled = !cmd.any;
}

function partFacts(d) {
  const f = [];
  f.push((d.mass * 1000).toFixed(0) + ' kg dry');
  if (d.engine) f.push(d.engine.thrust + ' kN, Isp ' + d.engine.ispA + '-' + d.engine.ispV + ' s');
  if (d.res) for (const [k, x] of Object.entries(d.res)) f.push(x + ' ' + RESOURCES[k].unit + ' ' + RESOURCES[k].name.toLowerCase());
  if (d.solar) f.push(d.solar + ' kW in sunlight');
  if (d.torque) f.push(d.torque + ' kN m turning');
  return f.join(', ') + '.';
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function edSave() {
  ed.name = document.getElementById('ed-name').value.trim() || 'Untitled';
  const d = { name: ed.name, parts: saveSpec(ed.parts) };
  game.designs = game.designs.filter((x) => x.name !== d.name).concat([d]);
  game.lastDesign = d;
  saveGame();
  flash('Saved: ' + d.name + '.');
}

function edLaunch() {
  ed.name = document.getElementById('ed-name').value.trim() || 'Untitled';
  game.lastDesign = { name: ed.name, parts: saveSpec(ed.parts) };
  const err = launchVessel(buildParts(saveSpec(ed.parts)), ed.name);
  if (err) { flash(err); return; }
  saveGame();
  showScreen('flight');
}

// ---------- funny names for the craft ----------

const NAME_BITS = {
  adj: ['Wobbly', 'Mostly Round', 'Ambitious', 'Slightly Singed', 'Unflappable', 'Overconfident', 'Sleepy', 'Polite',
    'Glorious', 'Questionable', 'Very Brave', 'Reasonably Safe', 'Sparkly', 'Grumpy', 'Lucky', 'Hopeful', 'Sideways',
    'Tiny', 'Majestic', 'Bouncy', 'Rusty', 'Fearless', 'Peculiar', 'Optimistic', 'Noisy', 'Untested'],
  noun: ['Teapot', 'Pickle', 'Biscuit', 'Hedgehog', 'Toaster', 'Pancake', 'Walrus', 'Potato', 'Dumpling', 'Noodle',
    'Comet', 'Kettle', 'Penguin', 'Waffle', 'Muffin', 'Badger', 'Lighthouse', 'Accordion', 'Turnip', 'Goose',
    'Sardine', 'Trombone', 'Cabbage', 'Pebble', 'Llama', 'Doughnut'],
  verb: ['Goes Up', 'Probably Lands', 'Escapes Gravity', 'Visits Lumen', 'Tries Again', 'Holds Together',
    'Finds the Moon', 'Comes Home', 'Misses the Sea', 'Reaches Orbit'],
  title: ['Sir', 'Lady', 'Captain', 'Professor', 'Auntie', 'Grandpa', 'Little', 'Big', 'Old', 'Admiral'],
};

const plural = (w) => ({ Goose: 'Geese', Walrus: 'Walruses', Potato: 'Potatoes' }[w] || w + 's');

function funnyName() {
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const mk = Math.random() < 0.35 ? ' Mk ' + ['I', 'II', 'III', 'IV', 'V', 'IX', 'XII'][Math.floor(Math.random() * 7)] : '';
  const forms = [
    () => 'The ' + pick(NAME_BITS.adj) + ' ' + pick(NAME_BITS.noun),
    () => pick(NAME_BITS.adj) + ' ' + pick(NAME_BITS.noun) + mk,
    () => pick(NAME_BITS.title) + ' ' + pick(NAME_BITS.noun) + mk,
    () => pick(NAME_BITS.noun) + ' ' + pick(NAME_BITS.verb),
    () => pick(NAME_BITS.noun) + ' of ' + plural(pick(NAME_BITS.noun)),
  ];
  let name;
  do name = pick(forms)(); while (name === ed.name || name.length > 40);
  return name;
}

document.getElementById('ed-dice').onclick = (e) => {
  ed.name = funnyName();
  document.getElementById('ed-name').value = ed.name;
  sound('click');
  e.currentTarget.blur();
};
