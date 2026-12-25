'use strict';
/* Perigee: the screens around the simulation: title, space center, assembly hall, flight with its panels and map,
 * the dialogs; input from keys, mouse, touch and game controllers (through ../gamepad.js); the frame loop. */

const $ = (id) => document.getElementById(id);
const ui = { screen: 'title', map: false, keys: new Set(), held: new Set(), lastHud: 0, msgs: [], ascentAlt: 80, orbitAlt: 150,
  moon: 'lumen', lastSave: 0, lost: null, pointers: new Map() };

// ---------- messages ----------

flash = (text) => {
  const box = $('msgs');
  const d = document.createElement('div');
  d.textContent = text;
  box.appendChild(d);
  while (box.children.length > 4) box.firstChild.remove();
  setTimeout(() => { d.style.opacity = '0'; setTimeout(() => d.remove(), 700); }, 5200);
  if (ui.screen === 'editor') { $('ed-hint').textContent = text; $('ed-hint').classList.add('msg'); }
};

// ---------- screens ----------

function showScreen(name) {
  ui.screen = name;
  for (const s of ['title', 'center', 'editor', 'flight']) $(s).hidden = s !== name;
  if (name === 'center') { refreshCenter(); musicScene('center'); }
  if (name === 'editor') { editorOpen(); musicScene('center'); }
  if (name === 'flight') {
    ui.map = false; ui.built = ''; cam.selNode = null; simState.warp = 0;
    const v = activeVessel();
    if (v) { cam.mapFocus = v.body; cam.mapPan = [0, 0]; cam.mapVessel = false; cam.mapScale = 0; }
    musicScene('flight');
  }
  if (game) saveGame();
}

function refreshCenter() {
  $('c-date').textContent = fmtDate(game.t);
  $('c-funds').textContent = money(game.funds);
  $('c-sci').textContent = Math.floor(game.science) + ' science';
  $('pad-note').textContent = game.lastDesign ? 'Launch ' + game.lastDesign.name : 'Build a craft first';
  const act = game.contracts.filter((c) => c.state === 'active').length, off = game.contracts.filter((c) => c.state === 'offer').length;
  $('mc-note').textContent = act + ' active, ' + off + ' offered';
  const next = TIERS[game.tier + 1];
  $('rd-note').textContent = 'Tier ' + game.tier + (next ? ' - next for ' + next.cost + ' science' : ' - all done');
  $('ts-note').textContent = game.vessels.filter((v) => v.kind === 'craft').length + ' craft in flight';
}

// ---------- dialogs ----------

function openModal(title, html, onBuild) {
  $('m-title').textContent = title;
  $('m-body').innerHTML = html;
  $('modal').hidden = false;
  if (game) game.paused = true;
  if (onBuild) onBuild($('m-body'));
}
function closeModal() {
  $('modal').hidden = true;
  if (game) game.paused = false;
  if (ui.afterModal) { const f = ui.afterModal; ui.afterModal = null; f(); }
}
$('m-close').onclick = closeModal;
$('modal').addEventListener('pointerdown', (e) => { if (e.target === $('modal')) closeModal(); });

function contractsDialog(tab) {
  tab = tab || 'offer';
  const tabs = [['offer', 'Offered'], ['active', 'Active'], ['done', 'Done'], ['records', 'Records']];
  let html = '<div class="row">' + tabs.map(([k, n]) => '<button type="button" data-tab="' + k + '" class="' + (k === tab ? 'on' : '') + '">' + n + '</button>').join('') + '</div>';
  if (tab === 'records') {
    for (const r of RECORDS) {
      const got = game.records[r.id] != null;
      html += '<div class="card' + (got ? ' done' : '') + '"><h3>' + (got ? '&#10003; ' : '') + esc(r.title) + '</h3><div class="meta"><span class="funds">' + money(r.reward) + '</span><span class="sci">' + r.sci + ' science</span></div></div>';
    }
  } else {
    const list = game.contracts.filter((c) => (tab === 'done' ? c.state === 'done' || c.state === 'failed' : c.state === tab));
    if (!list.length) html += '<p class="muted">Nothing here' + (tab === 'offer' ? ': new offers come in every few hours of game time.' : '.') + '</p>';
    for (const c of list.slice().reverse()) {
      html += '<div class="card' + (c.state === 'done' || c.state === 'failed' ? ' done' : '') + '"><h3>' + esc(c.title) + (c.state === 'failed' ? ' <span class="bad">(failed)</span>' : '') + '</h3>' +
        '<p>' + esc(c.desc) + '</p><div class="meta"><span class="muted">' + esc(c.client) + '</span><span class="funds">' + money(c.reward) + '</span><span class="sci">' + c.sci + ' science</span>' +
        (c.state === 'offer' ? '<span class="muted">advance ' + money(c.reward * 0.2) + '</span>' : '') + '</div>' +
        '<div class="row">' + (c.state === 'offer' ? '<button type="button" class="go" data-acc="' + c.id + '">Accept</button><button type="button" data-dec="' + c.id + '">Decline</button>' : '') +
        (c.state !== 'done' && c.state !== 'failed' ? '<button type="button" data-brief="' + c.type + '">Briefing</button>' : '') + '</div></div>';
    }
  }
  openModal('Mission control', html, (b) => {
    b.querySelectorAll('[data-tab]').forEach((x) => (x.onclick = () => contractsDialog(x.dataset.tab)));
    b.querySelectorAll('[data-brief]').forEach((x) => (x.onclick = () => briefingDialog(x.dataset.brief, () => contractsDialog(tab))));
    b.querySelectorAll('[data-acc]').forEach((x) => (x.onclick = () => {
      const c = game.contracts.find((k) => k.id === x.dataset.acc);
      const err = acceptContract(c);
      refreshCenter();
      if (err) { flash(err); contractsDialog('offer'); return; }
      sound('click'); refreshOffers();
      // the first contract of a kind comes with its briefing
      game.briefed = game.briefed || {};
      if (!game.briefed[c.type]) { game.briefed[c.type] = true; briefingDialog(c.type, () => contractsDialog('active')); }
      else contractsDialog('offer');
    }));
    b.querySelectorAll('[data-dec]').forEach((x) => (x.onclick = () => {
      declineContract(game.contracts.find((k) => k.id === x.dataset.dec)); refreshOffers(); contractsDialog('offer');
    }));
  });
}

function researchDialog() {
  let html = '<p>Science comes from experiments brought home (or sent home by antenna), from contracts and records. It buys research tiers.</p>';
  TIERS.forEach((t, i) => {
    const parts = PARTS.filter((p) => p.tier === i).map((p) => p.name);
    const have = i <= game.tier;
    html += '<div class="card' + (have ? ' done' : '') + '"><div class="tier"><div><h3>' + (have ? '&#10003; ' : '') + 'Tier ' + i + ': ' + esc(t.name) + '</h3><ul><li>' +
      parts.map(esc).join('</li><li>') + '</li></ul></div>' +
      (i === game.tier + 1 ? '<button type="button" class="go" id="buy"' + (game.science < t.cost ? ' disabled' : '') + '>' + t.cost + ' science</button>' : have ? '' : '<span class="muted">' + t.cost + ' science</span>') + '</div></div>';
  });
  openModal('Research - ' + Math.floor(game.science) + ' science', html, (b) => {
    const x = b.querySelector('#buy');
    if (x) x.onclick = () => { if (buyTier()) { sound('reward'); flash('Tier ' + game.tier + ' unlocked.'); refreshOffers(); } researchDialog(); refreshCenter(); };
  });
}

function trackingDialog() {
  let html = '';
  const list = game.vessels.slice().sort((a, b) => (a.kind === 'craft' ? 0 : 1) - (b.kind === 'craft' ? 0 : 1));
  if (!list.length) html = '<p class="muted">Nothing in flight.</p>';
  for (const v of list) {
    syncState(v, game.t);
    const b = bodyOf(v);
    let where;
    if (v.landed) where = (v.landed.water ? 'Splashed down on ' : 'Landed on ') + b.name + ' (' + biome(b, v.landed.lon) + ')';
    else if (v.orbit && !v.orbit.degenerate) where = 'Orbiting ' + b.name + ': ' + fmtDist(v.orbit.pe - b.R) + ' x ' + (v.orbit.e < 1 ? fmtDist(v.orbit.ap - b.R) : 'escape');
    else where = 'Flying at ' + b.name;
    const kind = { asteroid: 'Asteroid', derelict: 'Old satellite' }[v.kind] || (v.parts.some((p) => partDef(p.id).hab) ? 'Station' : 'Craft');
    html += '<div class="card"><h3>' + esc(v.name) + ' <span class="muted">' + kind + '</span></h3><p>' + esc(where) + '</p><div class="row">' +
      (v.kind === 'craft' ? '<button type="button" class="go" data-fly="' + v.id + '">Fly</button>' : '') +
      (v.landed && v.body === 'vesper' && v.kind === 'craft' ? '<button type="button" data-rec="' + v.id + '">Recover</button>' : '') +
      (v.kind === 'craft' ? '<button type="button" class="warn" data-end="' + v.id + '">End flight</button>' : '') + '</div></div>';
  }
  openModal('Tracking station', html, (b) => {
    b.querySelectorAll('[data-fly]').forEach((x) => (x.onclick = () => { game.activeId = x.dataset.fly; game.revert = null; closeModal(); showScreen('flight'); }));
    b.querySelectorAll('[data-rec]').forEach((x) => (x.onclick = () => { const r = recoverVessel(vesselById(x.dataset.rec)); closeModal(); recoveryReport(r); }));
    b.querySelectorAll('[data-end]').forEach((x) => (x.onclick = () => {
      if (x.dataset.sure) { const v = vesselById(x.dataset.end); game.vessels = game.vessels.filter((k) => k !== v); onEvent('lost', v); trackingDialog(); refreshCenter(); }
      else { x.dataset.sure = '1'; x.textContent = 'Sure? It is lost.'; }
    }));
  });
}

function recoveryReport(r) {
  if (!r) return;
  openModal('Recovered', '<p>The craft is back. Parts and propellant are refunded at ' + Math.round(r.factor * 100) + '% (full value only near the space center).</p>' +
    '<div class="card"><div class="meta"><span class="funds">+' + money(r.value) + '</span><span class="sci">+' + r.sci.toFixed(1) + ' science</span></div>' +
    (r.notes.length ? '<p>Contracts done: ' + r.notes.map(esc).join(', ') + '</p>' : '') + '</div>');
  ui.afterModal = () => showScreen('center');
  saveGame();
}

function helpDialog() {
  openModal("Pilot's guide", '<div class="help">' + $('help-text').innerHTML + '</div>', (b) => {
    const list = b.querySelector('#brief-list');
    if (!list || !game) return;
    list.innerHTML = Object.entries(BRIEF).map(([k, x]) => '<button type="button" data-brief="' + k + '">' + esc(x.title) + '</button>').join('');
    list.querySelectorAll('[data-brief]').forEach((x) => (x.onclick = () => briefingDialog(x.dataset.brief, helpDialog)));
  });
}

// ---------- the flight panels ----------

function setHtml(el, html) { if (el._html !== html) { el._html = html; el.innerHTML = html; } }

function bar(label, val, cap, cls, extra) {
  if (!cap) return '';
  return '<div class="b"><div class="t"><span>' + label + '</span><span>' + Math.round(val).toLocaleString('en-US') + ' / ' +
    Math.round(cap).toLocaleString('en-US') + (extra || '') + '</span></div><div class="g"><i class="' + cls + '" style="width:' + clamp(val / cap * 100, 0, 100).toFixed(1) + '%"></i></div></div>';
}

function hud(v) {
  const b = bodyOf(v), t = game.t;
  const alt = len(v.r) - b.R;
  const lon = v.landed ? v.landed.lon : surfaceLon(b, v.r, t);
  const ground = terrainHeight(b, lon);
  const vs = sub(v.v, spinVel(b, v.r));
  const vvert = dot(v.v, norm(v.r));
  const o = v.landed ? null : (v.orbit || orbitOf(b.GM, v.r, v.v, t));
  const mp = massProps(v);
  const pA = air(b, alt).p;
  const dvs = deltaV(v, pA, b.GM / dot(v.r, v.r));
  const dvTot = dvs.reduce((s, x) => s + x.dv, 0);
  const g = b.GM / dot(v.r, v.r);
  const twr = maxAccel(v) / g;
  $('f-name').textContent = v.name;
  $('f-sit').textContent = SIT_NAME[situation(v)] + ' ' + b.name + ' - ' + biome(b, lon);
  $('f-date').textContent = fmtDate(t);
  $('f-funds').textContent = money(game.funds);
  const w = effectiveWarp(v);
  $('f-warp').textContent = (w === 1 ? '1x' : w + 'x') + (needsPhysics(v) && w > 1 ? ' physics' : '');
  // rows marked extra fold away on small screens until the panel is tapped
  const row = (k, x, cls, extra) => '<tr' + (extra ? ' class="x"' : '') + '><td>' + k + '</td><td' + (cls ? ' class="' + cls + '"' : '') + '>' + x + '</td></tr>';
  let h = '<table>';
  h += row('Altitude', fmtDist(alt));
  if (alt - ground < 30000 || v.landed) h += row('Above ground', fmtDist(Math.max(0, alt - ground)));
  h += row('Vertical speed', vvert.toFixed(1) + ' m/s');
  h += row('Surface speed', len(vs).toFixed(1) + ' m/s');
  h += row('Orbital speed', len(v.v).toFixed(1) + ' m/s', '', true);
  if (o && !o.degenerate) {
    h += row('Apoapsis', o.e < 1 ? fmtDist(o.ap - b.R) + ' <span class="muted">' + fmtT(timeOfNu(o, Math.PI, t) - t) + '</span>' : 'escape');
    h += row('Periapsis', fmtDist(o.pe - b.R) + (o.pe > b.R ? ' <span class="muted">' + fmtT((timeOfNu(o, 0, t) || t) - t) + '</span>' : ''), o.pe < b.R + (b.atmo ? b.atmo.top : 0) ? 'bad' : '');
    if (o.e < 1) h += row('Period', fmtT(o.period), '', true);
  }
  h += row('Mass', (mp.m / 1000).toFixed(2) + ' t', '', true);
  h += row('Thrust/weight', twr.toFixed(2), '', true);
  h += row('Delta-v', Math.round(dvs[0] ? dvs[0].dv : 0) + ' / ' + Math.round(dvTot) + ' m/s');
  if (v.q > 1) h += row('Dynamic pressure', (v.q / 1000).toFixed(1) + ' kPa', '', true);
  if (v.gforce > 0.05) h += row('G-force', v.gforce.toFixed(1) + ' g', '', true);
  const T = vesselById(v.target);
  if (T) {
    if (T.body === v.body) {
      const d = len(sub(T.r, v.r)), rv = len(sub(T.v, v.v));
      h += '<tr><td colspan=2 class="muted">Target: ' + esc(T.name) + '</td></tr>' + row('Distance', fmtDist(d)) + row('Relative speed', rv.toFixed(2) + ' m/s');
      if (v.closest) h += row('Closest', fmtDist(v.closest.d) + ' <span class="muted">' + fmtT(v.closest.t - t) + '</span>');
    } else h += '<tr><td colspan=2 class="muted">Target: ' + esc(T.name) + ' (round ' + BODIES[T.body].name + ')</td></tr>';
  }
  h += '</table>';
  if (b.atmo && alt < b.atmo.top && (v.temp > 400 || (v.heatFlux || 0) > 1e4)) h += '<div class="bars">' + bar('Heat (K)', v.temp, v.tempLimit || PART_TEMP, 'h') + '</div>';
  setHtml($('tele'), h);
  $('touch').classList.toggle('rcs', !!v.rcs);
  // resources
  const sec = sectionsOf(v.parts), fuel = sectionFuel(v.parts, sec);
  let stageFuel = 0, stageCap = 0;
  const lit = litEngines(v).map((i) => sec[i]);
  const st = stagesOf(v)[0];
  const secs = new Set(lit.length ? lit : st ? st.ignite.map((i) => sec[i]) : []);
  v.parts.forEach((p, i) => { if (p.res.fuel != null && secs.has(sec[i])) { stageFuel += p.res.fuel; stageCap += capOf(p, 'fuel'); } });
  void fuel;
  let r = '<div class="bars">';
  if (stageCap && stageCap < resCap(v, 'fuel')) r += bar('Stage propellant', stageFuel, stageCap, '');
  r += bar('Propellant', resTotal(v, 'fuel'), resCap(v, 'fuel'), '');
  r += bar('Solid fuel', resTotal(v, 'solid'), resCap(v, 'solid'), 's');
  r += bar('Monopropellant', resTotal(v, 'mono'), resCap(v, 'mono'), 'm');
  r += bar('Charge', resTotal(v, 'power'), resCap(v, 'power'), 'c', ' kJ <span class="' + ((v.powerNet || 0) < 0 ? 'bad' : 'good') + '">' + (v.powerNet >= 0 ? '+' : '') + (v.powerNet || 0).toFixed(2) + ' kW</span>');
  r += bar('Ore', resTotal(v, 'ore'), resCap(v, 'ore'), 'o');
  r += bar('Cargo', resTotal(v, 'cargo'), resCap(v, 'cargo'), 'o');
  r += bar('Ablator', resTotal(v, 'ablator'), resCap(v, 'ablator'), 'h');
  r += '</div>';
  if (!canControl(v)) r += '<p class="bad">No charge: the probe cannot be controlled.</p>';
  setHtml($('res'), r);
  rightPanel(v);
  nodePanel(v);
}

function rightPanel(v) {
  const t = game.t, ap = v.ap;
  // the flight computer
  let s = '';
  if (ap) {
    const name = { ascent: 'Ascent', node: 'Maneuver', land: 'Landing', approach: 'Approach', dock: 'Docking' }[ap.prog];
    let st = name + (ap.paused ? ' - paused (manual control)' : '');
    if (ap.prog === 'node' && v.nodes[0]) st += ap.burnIn > 0 ? ' - burn in ' + fmtT(ap.burnIn) : ' - ' + len(nodeDv(v, v.nodes[0])).toFixed(1) + ' m/s left';
    if (ap.prog === 'ascent') st += ' - ' + ap.phase + ' to ' + Math.round(ap.alt / 1000) + ' km';
    if (ap.prog === 'dock' && ap.dockInfo) st += ' - ' + ap.dockInfo.axial.toFixed(1) + ' m out, ' + ap.dockInfo.lateral.toFixed(2) + ' m off line';
    ui.apStatus = st;
    s += '<div class="row">' + (ap.paused ? '<button type="button" data-act="resume" class="go">Resume (Enter)</button>' : '') +
      '<button type="button" data-act="stop">Stop</button>' + (ap.warpTo && ap.warpTo > t + 30 ? '<button type="button" data-act="warpnode">Warp to burn</button>' : '') + '</div>';
  } else ui.apStatus = 'Idle. You fly; the computer plans and flies on request.';
  if (!$('ap-st')) $('ap').innerHTML = '<div class="status" id="ap-st"></div><div id="ap-b"></div>';
  $('ap-st').textContent = ui.apStatus;
  const b = bodyOf(v);
  const moons = MOONS.filter((m) => m.parent === v.body);
  const T = vesselById(v.target);
  s += '<div class="line"><button type="button" data-act="ascent">Ascent to</button><input type="number" id="in-asc" value="' + ui.ascentAlt + '" min="5" step="5"> km</div>';
  s += '<div class="grid"><button type="button" data-act="node"' + (v.nodes.length ? '' : ' disabled') + '>Run node</button>' +
    '<button type="button" data-act="land">Land</button><button type="button" data-act="deorbit">Deorbit</button></div>';
  s += '<div class="grid"><button type="button" data-act="circAp">Circ. at Ap</button><button type="button" data-act="circPe">Circ. at Pe</button>' +
    '<button type="button" data-act="clear"' + (v.nodes.length ? '' : ' disabled') + '>Clear nodes</button></div>';
  s += '<div class="line"><button type="button" data-act="orbit">Orbit at</button><input type="number" id="in-orb" value="' + ui.orbitAlt + '" min="1" step="10"> km</div>';
  if (moons.length) {
    s += '<div class="line"><button type="button" data-act="moon">Go to</button><select id="in-moon">' +
      moons.map((m) => '<option value="' + m.id + '"' + (m.id === ui.moon ? ' selected' : '') + '>' + m.name + '</option>').join('') + '</select></div>';
  }
  if (b.parent) s += '<div class="row"><button type="button" data-act="home">Return to ' + BODIES[b.parent].name + ' (reentry)</button><button type="button" data-act="homeOrbit">... to its orbit</button></div>';
  const near = game.vessels.filter((o) => o !== v && o.body === v.body);
  s += '<div class="line"><span class="muted">Target</span><select id="in-tgt"><option value="">none</option>' +
    near.map((o) => '<option value="' + o.id + '"' + (o.id === v.target ? ' selected' : '') + '>' + esc(o.name) + '</option>').join('') + '</select></div>';
  if (T && T.body === v.body) {
    s += '<div class="grid4"><button type="button" data-act="rdv">Meet</button><button type="button" data-act="match">Match</button>' +
      '<button type="button" data-act="approach">Close in</button><button type="button" data-act="dock">Dock</button></div>';
  }
  setHtml($('ap-b'), s);
  // stages and controls
  const stages = stagesOf(v);
  let c = '<div class="row"><button type="button" data-act="stage" class="warn"' + (stages.length ? '' : ' disabled') + '>Stage (Space)</button>' +
    '<button type="button" data-act="full">Full</button><button type="button" data-act="cut">Cut (X)</button></div>';
  // every stage still to come, in the order Space fires them
  c += stages.length ? '<div class="stage-list">' + stages.map((st, i) => '<div class="stage-row' + (i ? '' : ' next') + '"><span>' + (i + 1) + (i ? '' : ' next') +
    '</span><span>' + esc(stageText(v, st, stages.slice(0, i))) + '</span></div>').join('') + '</div>' : '<p class="muted">No stages left.</p>';
  const modes = [['hold', 'Hold'], ['pro', 'Pro'], ['retro', 'Retro'], ['radOut', 'Out'], ['radIn', 'In'], ['target', 'Target'], ['node', 'Node']];
  c += '<div class="grid4"><button type="button" data-act="sas" class="' + (v.sas ? 'on' : '') + '">SAS (T)</button>' +
    modes.map(([k, n]) => '<button type="button" data-sas="' + k + '" class="' + (v.sas && v.sasMode === k ? 'on' : '') + '">' + n + '</button>').join('') + '</div>';
  const has = (f) => v.parts.some((p) => f(partDef(p.id)));
  c += '<div class="grid4">';
  if (has((d) => d.rcs)) c += '<button type="button" data-act="rcs" class="' + (v.rcs ? 'on' : '') + '">RCS (R)</button>';
  if (has((d) => d.legs)) c += '<button type="button" data-act="legs" class="' + (v.parts.some((p) => partDef(p.id).legs && p.deployed) ? 'on' : '') + '">Legs (G)</button>';
  if (has((d) => d.deploy)) c += '<button type="button" data-act="unfold" class="' + (v.parts.some((p) => partDef(p.id).deploy && p.deployed) ? 'on' : '') + '">Unfold (U)</button>';
  if (has((d) => d.chute)) c += '<button type="button" data-act="chutes">Parachutes (C)</button>';
  c += '</div>';
  const docked = v.parts.map((p, i) => i).filter((i) => v.parts[i].dockedTo != null && v.parts[i].parent === v.parts[i].dockedTo);
  if (docked.length) c += '<div class="row">' + docked.map((i) => '<button type="button" data-undock="' + i + '">' + (partDef(v.parts[i].id).claw ? 'Let go' : 'Undock') + (docked.length > 1 ? ' ' + (i + 1) : '') + '</button>').join('') + '</div>';
  const others = game.vessels.filter((o) => o !== v && o.kind === 'craft' && o.body === v.body && len(sub(o.r, v.r)) < 2500);
  if (others.length) c += '<div class="row">' + others.map((o) => '<button type="button" data-switch="' + o.id + '">Fly ' + esc(o.name) + '</button>').join('') + '</div>';
  setHtml($('ctrl'), c);
  // science and industry
  let x = '<div class="row"><button type="button" data-act="exp">Run experiments (E)</button><button type="button" data-act="send"' + (antennaRange(v) ? '' : ' disabled') + '>Send data</button></div>';
  if (v.data.length) {
    x += '<div class="datalist">' + v.data.map((d) => '<div><span>' + esc(d.title) + (d.sample ? ' (sample)' : '') + '</span><span class="sci">' + d.value.toFixed(1) + '</span></div>').join('') + '</div>';
  } else x += '<p class="muted">No data held.</p>';
  if (has((d) => d.drill)) x += '<div class="line"><button type="button" data-act="drill" class="' + (v.parts.some((p) => partDef(p.id).drill && p.deployed) ? 'on' : '') + '">Drill</button><span class="muted">' + esc(v.drillNote || 'ore here: ' + oreAbundance(v, t).toFixed(1) + 'x') + '</span></div>';
  if (has((d) => d.isru)) x += '<div class="line"><button type="button" data-act="isru" class="' + (v.parts.some((p) => partDef(p.id).isru && p.isruOn) ? 'on' : '') + '">Refinery</button><span class="muted">' + esc(v.isruNote || '') + '</span></div>';
  if (has((d) => d.lab)) x += '<div class="line"><button type="button" data-act="lab" class="' + (v.parts.some((p) => partDef(p.id).lab && p.labOn) ? 'on' : '') + '">Lab</button><span class="muted">' + (v.labTotal || 0) + ' science made</span></div>';
  if (v.landed && v.body === 'vesper') x += '<div class="row"><button type="button" data-act="recover" class="go">Recover craft</button></div>';
  setHtml($('sci'), x);
}

function stageText(v, st, earlier) { return stageWords(v.parts, st, earlier); }

// the maneuver node being edited on the map
function nodePanel(v) {
  const el = $('node-ed');
  const n = v.nodes.find((x) => x.id === cam.selNode);
  $('flight').classList.toggle('noding', !!(ui.map && n));
  if (!ui.map || !n) { el.hidden = true; return; }
  el.hidden = false;
  const dv = Math.hypot(n.pro, n.rad);
  const bt = burnTime(v, dv);
  const steps = [-100, -10, -1, 1, 10, 100];
  const btn = (axis, k) => '<button type="button" data-nd="' + axis + '" data-k="' + k + '">' + (k > 0 ? '+' : '') + k + '</button>';
  if (!$('nd-st')) el.innerHTML = '<div class="row" id="nd-st"></div><div id="nd-b"></div>';
  $('nd-st').textContent = 'Maneuver in ' + fmtT(n.t - game.t) + ': ' + dv.toFixed(1) + ' m/s, burn ' + (isFinite(bt) ? fmtT(bt) : 'no engine');
  const html = '' +
    '<div class="dv"><span class="good">Prograde ' + n.pro.toFixed(1) + '</span><div class="row">' + steps.map((k) => btn('pro', k)).join('') + '</div></div>' +
    '<div class="dv"><span style="color:#58d6e8">Radial ' + n.rad.toFixed(1) + '</span><div class="row">' + steps.map((k) => btn('rad', k)).join('') + '</div></div>' +
    '<div class="dv"><span>Time</span><div class="row">' + [-600, -60, -10, 10, 60, 600].map((k) => '<button type="button" data-nt="' + k + '">' + (k > 0 ? '+' : '') + (Math.abs(k) >= 60 ? k / 60 + 'm' : k + 's') + '</button>').join('') +
    (v.orbit && v.orbit.e < 1 ? '<button type="button" data-nt="orbit">+orbit</button>' : '') + '</div></div>' +
    '<div class="row"><button type="button" data-ndel="1" class="warn">Delete</button><button type="button" data-nrun="1" class="go">Run this node</button></div>';
  setHtml($('nd-b'), html);
}

// ---------- panel actions ----------

function doAct(act, el) {
  const v = activeVessel();
  if (!v) return;
  const t = game.t;
  const plan = (err) => { if (err) flash(err); else { planPath(v, t); flash('Planned: ' + v.nodes.length + ' node' + (v.nodes.length > 1 ? 's' : '') + '. Run node to fly it.'); } };
  switch (act) {
    case 'resume': if (v.ap) v.ap.paused = false; break;
    case 'stop': endProgram(v, 'Flight computer off.'); break;
    case 'warpnode': simState.warp = WARPS.indexOf(10000); break;
    case 'ascent': ui.ascentAlt = +$('in-asc').value || 80; startProgram(v, 'ascent', { alt: ui.ascentAlt * 1000 }); break;
    case 'node': if (v.nodes.length) { planPath(v, t); startProgram(v, 'node', { chain: true }); } break;
    case 'land': startProgram(v, 'land'); break;
    case 'deorbit': plan(planDeorbit(v, t)); break;
    case 'circAp': plan(planCircularize(v, t, 'ap')); break;
    case 'circPe': plan(planCircularize(v, t, 'pe')); break;
    case 'clear': v.nodes = []; planPath(v, t); if (v.ap && v.ap.prog === 'node') endProgram(v); break;
    case 'orbit': ui.orbitAlt = +$('in-orb').value || 150; plan(planAltitude(v, t, ui.orbitAlt * 1000)); break;
    case 'moon': ui.moon = $('in-moon').value; plan(planMoonTransfer(v, t, ui.moon)); break;
    case 'home': plan(planReturn(v, t, 32e3)); break;
    case 'homeOrbit': plan(planReturn(v, t, BODIES[bodyOf(v).parent].atmo ? 100e3 : 30e3)); break;
    case 'rdv': plan(planRendezvous(v, t)); break;
    case 'match': plan(planMatch(v, t)); break;
    case 'approach': startProgram(v, 'approach'); break;
    case 'dock': if (!v.rcs) { v.rcs = true; } startProgram(v, 'dock'); break;
    case 'stage': doStage(v); break;
    case 'full': ctl.throttle = 1; break;
    case 'cut': ctl.throttle = 0; break;
    case 'sas': v.sas = !v.sas; if (v.sas && !v.sasMode) v.sasMode = 'hold'; break;
    case 'rcs': v.rcs = !v.rcs; break;
    case 'legs': toggleParts(v, (d) => d.legs, 'deployed'); break;
    case 'unfold': toggleParts(v, (d) => d.deploy && !d.drill, 'deployed'); break;
    case 'chutes': for (const p of v.parts) if (partDef(p.id).chute && !p.chute) p.chute = 'armed'; flash('Parachutes armed.'); break;
    case 'drill': toggleParts(v, (d) => d.drill, 'deployed'); break;
    case 'isru': toggleParts(v, (d) => d.isru, 'isruOn'); break;
    case 'lab': toggleParts(v, (d) => d.lab, 'labOn'); break;
    case 'exp': for (const m of runExperiments(v)) flash(m); break;
    case 'send': flash(transmitData(v)); break;
    case 'recover': { const r = recoverVessel(v); recoveryReport(r); break; }
    default: break;
  }
  void el;
}

function toggleParts(v, f, key) {
  const cover = fairingCover(v.parts);       // nothing unfolds under a fairing
  const list = v.parts.filter((p, i) => f(partDef(p.id)) && !p.broken && !cover.covered.has(i));
  const on = !list.some((p) => p[key]);
  for (const p of list) p[key] = on;
}

function doStage(v) {
  if (!stagesOf(v).length) return;
  stage(v, game.t);
  if (v.landed) v.throttle = Math.max(v.throttle, 1);
}

$('right').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const v = activeVessel();
  if (!v) return;
  if (b.dataset.act) doAct(b.dataset.act, b);
  if (b.dataset.sas) { v.sas = true; v.sasMode = b.dataset.sas; }
  if (b.dataset.undock) undock(v, +b.dataset.undock, game.t);
  if (b.dataset.switch) { game.activeId = b.dataset.switch; game.revert = null; showScreen('flight'); }
  for (const id of ['ap-b', 'ctrl', 'sci']) if ($(id)) $(id)._html = null;
  b.blur();
});
$('right').addEventListener('change', (e) => {
  const v = activeVessel();
  if (e.target.id === 'in-tgt' && v) { v.target = e.target.value || null; v.closest = null; }
  if (e.target.id === 'in-asc') ui.ascentAlt = +e.target.value;
  if (e.target.id === 'in-orb') ui.orbitAlt = +e.target.value;
  if (e.target.id === 'in-moon') ui.moon = e.target.value;
});
$('node-ed').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  const v = activeVessel();
  if (!b || !v) return;
  const n = v.nodes.find((x) => x.id === cam.selNode);
  if (!n) return;
  if (b.dataset.nd) n[b.dataset.nd] += +b.dataset.k;
  if (b.dataset.nt) { n.t += b.dataset.nt === 'orbit' ? v.orbit.period : +b.dataset.nt; n.t = Math.max(game.t + 5, n.t); v.nodes.sort((a, c) => a.t - c.t); }
  if (b.dataset.ndel) { v.nodes = v.nodes.filter((x) => x !== n); cam.selNode = null; }
  if (b.dataset.nrun) { const k = v.nodes.indexOf(n); v.nodes = v.nodes.slice(k); startProgram(v, 'node', { chain: false }); }
  planPath(v, game.t);
  b.blur();
});

// ---------- keys ----------

const HOLD = { ArrowLeft: 'rotL', KeyA: 'rotL', ArrowRight: 'rotR', KeyD: 'rotR', ArrowUp: 'thrUp', KeyW: 'thrUp', ShiftLeft: 'thrUp', ShiftRight: 'thrUp',
  ArrowDown: 'thrDown', KeyS: 'thrDown', ControlLeft: 'thrDown', ControlRight: 'thrDown', KeyI: 'tUp', KeyK: 'tDown', KeyJ: 'tLeft', KeyL: 'tRight' };

addEventListener('keydown', (e) => {
  if (e.target.matches && e.target.matches('input, select, textarea')) {
    if (e.code === 'Escape' || e.code === 'Enter') e.target.blur();
    return;
  }
  audioStart();
  if (!$('modal').hidden) { if (e.code === 'Escape') closeModal(); return; }
  if (ui.screen === 'editor') {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.code === 'KeyZ') { (e.shiftKey ? edRedo : edUndo)(); e.preventDefault(); return; }
    if (mod && e.code === 'KeyY') { edRedo(); e.preventDefault(); return; }
    if (e.code === 'Escape') { ed.held = null; ed.sel = -1; buildPalette(); edRefresh(); }
    if ((e.code === 'Delete' || e.code === 'Backspace') && ed.sel >= 0) { edRemove(ed.sel); e.preventDefault(); }
    return;
  }
  if (ui.screen === 'title' && (e.code === 'Enter' || e.code === 'Space')) { ($('btn-continue').hidden ? $('btn-new') : $('btn-continue')).click(); return; }
  if (ui.screen !== 'flight') return;
  const v = activeVessel();
  if (!v) return;
  if (HOLD[e.code]) { ui.held.add(HOLD[e.code]); e.preventDefault(); return; }
  if (e.repeat) return;
  switch (e.code) {
    case 'Space': doStage(v); e.preventDefault(); break;
    case 'KeyZ': ctl.throttle = 1; break;
    case 'KeyX': case 'Backspace': ctl.throttle = 0; e.preventDefault(); break;
    case 'KeyT': doAct('sas'); break;
    case 'KeyR': doAct('rcs'); break;
    case 'KeyG': doAct('legs'); break;
    case 'KeyU': doAct('unfold'); break;
    case 'KeyC': doAct('chutes'); break;
    case 'KeyE': doAct('exp'); break;
    case 'KeyM': ui.map = !ui.map; break;
    case 'KeyN': $('btn-sound').click(); break;
    case 'Comma': setWarp(simState.warp - 1); break;
    case 'Period': setWarp(simState.warp + 1); break;
    case 'Slash': setWarp(0); break;
    case 'Enter':
      if (v.ap && v.ap.paused) v.ap.paused = false;
      else if (!v.ap && v.nodes.length) doAct('node');
      break;
    case 'Delete': if (cam.selNode) { v.nodes = v.nodes.filter((n) => n.id !== cam.selNode); cam.selNode = null; planPath(v, game.t); } break;
    case 'Escape': case 'KeyP': flightMenu(); break;
    default: return;
  }
  for (const id of ['ap-b', 'ctrl', 'sci']) if ($(id)) $(id)._html = null;
});
addEventListener('keyup', (e) => { if (HOLD[e.code]) ui.held.delete(HOLD[e.code]); });
addEventListener('blur', () => ui.held.clear());

function readHeld() {
  const h = ui.held;
  ctl.rot = (h.has('rotR') ? 1 : 0) - (h.has('rotL') ? 1 : 0);
  ctl.dThrottle = (h.has('thrUp') ? 1 : 0) - (h.has('thrDown') ? 1 : 0);
  ctl.ty = (h.has('tUp') ? 1 : 0) - (h.has('tDown') ? 1 : 0);
  ctl.tx = (h.has('tRight') ? 1 : 0) - (h.has('tLeft') ? 1 : 0);
}

// on-screen buttons held down by a finger
document.querySelectorAll('[data-hold]').forEach((b) => {
  const k = b.dataset.hold;
  b.addEventListener('pointerdown', (e) => { ui.held.add(k); b.setPointerCapture(e.pointerId); audioStart(); });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(ev, () => ui.held.delete(k));
});
$('t-stage').onclick = () => { const v = activeVessel(); if (v) doStage(v); };
$('t-chute').onclick = () => { doAct('chutes'); for (const id of ['ap-b', 'ctrl', 'sci']) if ($(id)) $(id)._html = null; };

// ---------- the canvas: zoom, map clicks, the assembly hall ----------

cv.addEventListener('wheel', (e) => {
  e.preventDefault();
  const k = Math.exp(-e.deltaY * 0.0015);
  if (ui.screen === 'editor') { ed.zoom = clamp(ed.zoom * k, 0.3, 4); return; }
  if (ui.screen !== 'flight') return;
  if (ui.map) zoomMap(k, e.clientX, e.clientY);
  else cam.scale = clamp(cam.scale * k, 2e-5, 80);
}, { passive: false });

function zoomMap(k, x, y) {
  const before = s2m(x, y);
  cam.mapScale = clamp(cam.mapScale * k, 1e-7, 0.05);
  const after = s2m(x, y);
  cam.mapPan = add(cam.mapPan, sub(before, after));
}

cv.addEventListener('pointerdown', (e) => {
  audioStart();
  $('right').classList.remove('open');   // a tap on the scene closes the drawer on small screens
  ui.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  cv.setPointerCapture(e.pointerId);
  if (ui.pointers.size === 2) { ui.pinch = pinchDist(); ui.drag = null; return; }
  if (ui.screen === 'editor') {
    if (e.button === 2) {
      // right click: off with the part under the pointer, or drop the part in hand
      const hit = edHit(edView(), e.clientX, e.clientY);
      if (hit >= 0) edRemove(hit);
      else { ed.held = null; buildPalette(); edRefresh(); }
      return;
    }
    // a tap is a click; a drag moves the view (pinch zooms)
    ui.drag = { kind: 'ed', x: e.clientX, y: e.clientY, moved: 0 };
    return;
  }
  if (ui.screen !== 'flight' || !ui.map) { ui.drag = { kind: 'none', x: e.clientX, y: e.clientY }; return; }
  const v = activeVessel();
  const hit = mapHits.slice().reverse().find((h) => Math.hypot(h.x - e.clientX, h.y - e.clientY) < h.r);
  ui.drag = { kind: 'pan', x: e.clientX, y: e.clientY, moved: 0, hit };
  if (hit && hit.kind === 'handle') ui.drag.kind = 'handle';
  void v;
});
cv.addEventListener('pointermove', (e) => {
  const p = ui.pointers.get(e.pointerId);
  if (p) { p.x = e.clientX; p.y = e.clientY; }
  if (ui.pointers.size === 2 && ui.pinch) {
    const d = pinchDist(), k = d / ui.pinch; ui.pinch = d;
    if (ui.screen === 'editor') ed.zoom = clamp(ed.zoom * k, 0.3, 4);
    else if (ui.map) { const [a, b] = [...ui.pointers.values()]; zoomMap(k, (a.x + b.x) / 2, (a.y + b.y) / 2); }
    else cam.scale = clamp(cam.scale * k, 2e-5, 80);
    return;
  }
  if (ui.screen === 'editor') {
    const d = ui.drag;
    if (d && d.kind === 'ed') {
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      d.x = e.clientX; d.y = e.clientY;
      d.moved += Math.abs(dx) + Math.abs(dy);
      if (d.moved > 8) { ed.pan[0] += dx; ed.pan[1] += dy; ed.hover = null; return; }
    }
    edPointer(e.clientX, e.clientY);
    return;
  }
  if (ui.screen === 'flight' && ui.map) {
    const hov = mapHits.slice().reverse().find((h) => h.kind === 'vessel' && Math.hypot(h.x - e.clientX, h.y - e.clientY) < h.r);
    cam.hover = hov ? hov.ref : null;
  }
  const d = ui.drag;
  if (!d) return;
  const dx = e.clientX - d.x, dy = e.clientY - d.y;
  d.x = e.clientX; d.y = e.clientY;
  d.moved += Math.abs(dx) + Math.abs(dy);
  if (d.kind === 'pan' && ui.map && d.moved > 4) cam.mapPan = add(cam.mapPan, [-dx / cam.mapScale, dy / cam.mapScale]);
  if (d.kind === 'handle') {
    const v = activeVessel();
    const n = v && v.nodes.find((x) => x.id === d.hit.ref);
    if (n && n.frame) {
      const h = handles(n, [0, 0]).find((k) => k.axis === d.hit.axis && k.dir === d.hit.dir);
      const along = (dx * h.vec[0] - dy * h.vec[1]) * d.hit.dir;
      n[d.hit.axis] += along * (e.shiftKey ? 0.1 : 1) * d.hit.dir;
      planPath(v, game.t);
    }
  }
});
const endPointer = (e) => {
  ui.pointers.delete(e.pointerId);
  if (ui.pointers.size < 2) ui.pinch = null;
  const d = ui.drag;
  ui.drag = null;
  if (d && d.kind === 'ed') { if (d.moved <= 8 && ui.screen === 'editor') edClick(e.clientX, e.clientY); return; }
  if (!d || ui.screen !== 'flight' || !ui.map || d.moved > 6) return;
  const v = activeVessel();
  if (!v) return;
  const hit = d.hit;
  if (hit && hit.kind === 'node') { cam.selNode = cam.selNode === hit.ref ? null : hit.ref; return; }
  if (hit && hit.kind === 'vessel') { v.target = v.target === hit.ref ? null : hit.ref; v.closest = null; flash(v.target ? 'Target: ' + vesselById(v.target).name + '.' : 'No target.'); return; }
  if (hit && hit.kind === 'body') { cam.mapFocus = hit.ref; cam.mapVessel = false; cam.mapPan = [0, 0]; return; }
  if (hit && hit.kind === 'self') { cam.mapVessel = !cam.mapVessel; cam.mapPan = [0, 0]; flash(cam.mapVessel ? 'The map follows ' + v.name + '.' : 'The map stays on ' + BODIES[cam.mapFocus].name + '.'); return; }
  // a click on our own path makes a node there
  const tNode = pathTimeAt(v, e.clientX, e.clientY);
  if (tNode != null) { const n = addNode(v, tNode, 0, 0); cam.selNode = n.id; planPath(v, game.t); }
  else cam.selNode = null;
};
cv.addEventListener('pointerup', endPointer);
cv.addEventListener('pointercancel', endPointer);
cv.addEventListener('contextmenu', (e) => e.preventDefault());
cv.addEventListener('pointerleave', () => { ed.hover = null; ed.hoverPart = -1; });
function pinchDist() { const [a, b] = [...ui.pointers.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; }

// the time on the coasting path nearest a point of the screen, within a few pixels
function pathTimeAt(v, x, y) {
  const segs = (v.plan && v.plan[v.nodes.length ? 0 : 0]) || [];
  let best = null, bd = 14;
  for (const g of segs) {
    if (g.orbit.degenerate || g.body.id !== v.body) continue;
    const t1 = g.end === 'none' && g.orbit.e < 1 ? g.t0 + g.orbit.period : g.t1;
    for (let i = 1; i <= 400; i++) {
      const tt = g.t0 + (t1 - g.t0) * i / 400;
      const st = stateAt(g.orbit, tt);
      const base = g.body.parent ? bodyState(g.body, game.t).r : [0, 0];
      const sp = m2s(add(base, st.r));
      const d = Math.hypot(sp[0] - x, sp[1] - y);
      if (d < bd) { bd = d; best = tt; }
    }
  }
  return best;
}

// ---------- menus ----------

function flightMenu() {
  const v = activeVessel();
  const canLeave = v && (v.landed || !needsPhysics(v));
  const rev = game.revert;
  openModal('Paused', '<div class="row"><button type="button" id="mn-resume" class="go">Resume</button></div>' +
    '<div class="row"><button type="button" id="mn-center"' + (canLeave ? '' : ' disabled') + '>Space center</button><button type="button" id="mn-track"' + (canLeave ? '' : ' disabled') + '>Tracking station</button></div>' +
    (canLeave ? '' : '<p class="muted">Not while flying in the air or under thrust: land, or reach a coasting orbit first.</p>') +
    (rev ? '<div class="row"><button type="button" id="mn-rl">Revert to launch</button><button type="button" id="mn-re">Revert to the assembly hall</button></div>' : '') +
    '<div class="row"><button type="button" id="mn-help">Pilot\'s guide</button><button type="button" id="mn-sound">Sound: ' + (audio.on ? 'on' : 'off') + '</button></div>', (b) => {
    b.querySelector('#mn-resume').onclick = closeModal;
    b.querySelector('#mn-center').onclick = () => { closeModal(); game.activeId = null; showScreen('center'); };
    b.querySelector('#mn-track').onclick = () => { closeModal(); game.activeId = null; showScreen('center'); trackingDialog(); };
    b.querySelector('#mn-help').onclick = helpDialog;
    b.querySelector('#mn-sound').onclick = (e) => { e.target.textContent = 'Sound: ' + (soundToggle() ? 'on' : 'off'); };
    if (rev) {
      b.querySelector('#mn-rl').onclick = () => revert(false);
      b.querySelector('#mn-re').onclick = () => revert(true);
    }
  });
}

function revert(toHall) {
  const rev = game.revert;
  if (!rev) return;
  const name = rev.name, design = game.lastDesign;
  loadGame(rev.launch);
  debris.length = 0; bursts.length = 0;
  closeModal();
  if (toHall) { game.lastDesign = design; showScreen('editor'); return; }
  ed.name = name;
  const err = launchVessel(buildParts(design.parts), name);
  if (err) { flash(err); showScreen('center'); } else showScreen('flight');
}

function lostDialog(why) {
  const rev = game.revert;
  openModal('Craft lost', '<p>' + esc(why) + '</p><div class="row">' + (rev ? '<button type="button" id="ls-rl" class="go">Revert to launch</button><button type="button" id="ls-re">Revert to the assembly hall</button>' : '') +
    '<button type="button" id="ls-c">Space center</button></div>', (b) => {
    if (rev) { b.querySelector('#ls-rl').onclick = () => revert(false); b.querySelector('#ls-re').onclick = () => revert(true); }
    b.querySelector('#ls-c').onclick = () => { closeModal(); showScreen('center'); };
  });
}

// ---------- buttons on the screens ----------

$('btn-new').onclick = () => {
  if (hasSave() && !$('btn-new').dataset.sure) { $('btn-new').dataset.sure = '1'; $('btn-new').textContent = 'Erase the saved career?'; return; }
  audioStart(); newGame(); ed.parts = []; ed.name = 'Untitled'; showScreen('center'); helpDialog();
};
$('btn-continue').onclick = () => { audioStart(); if (loadGame()) showScreen('center'); };
$('btn-sound').onclick = () => { soundToggle(); $('btn-sound').classList.toggle('on', audio.on); };
$('btn-map').onclick = () => { ui.map = !ui.map; };
$('btn-panel').onclick = () => { $('right').classList.toggle('open'); };
$('tele').addEventListener('click', () => $('tele').classList.toggle('full'));

// touch mode: on for touch screens, and as soon as a finger touches anything (?touch forces it, for testing)
const touchOn = () => document.documentElement.classList.add('touch');
if (matchMedia('(pointer: coarse)').matches || /[?&]touch\b/.test(location.search)) touchOn();
addEventListener('touchstart', touchOn, { passive: true, once: true });
$('btn-menu').onclick = flightMenu;
$('w-down').onclick = () => setWarp(simState.warp - 1);
$('w-up').onclick = () => setWarp(simState.warp + 1);
document.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => {
  audioStart();
  const go = b.dataset.go;
  if (go === 'editor') showScreen('editor');
  if (go === 'launch') {
    if (!game.lastDesign) { showScreen('editor'); return; }
    ed.name = game.lastDesign.name;
    const err = launchVessel(buildParts(game.lastDesign.parts), game.lastDesign.name);
    if (err) flash(err); else showScreen('flight');
  }
  if (go === 'contracts') contractsDialog();
  if (go === 'research') researchDialog();
  if (go === 'tracking') trackingDialog();
  if (go === 'help') helpDialog();
}));
$('ed-back').onclick = () => { ed.name = $('ed-name').value.trim() || 'Untitled'; game.lastDesign = { name: ed.name, parts: saveSpec(ed.parts) }; showScreen('center'); };
$('ed-new').onclick = () => { edPush(); ed.zoom = 1; ed.pan = [0, 0]; ed.parts = []; ed.name = 'Untitled'; $('ed-name').value = ed.name; ed.sel = -1; edRefresh(); };
$('ed-undo').onclick = edUndo;
$('ed-redo').onclick = edRedo;
$('ed-save').onclick = edSave;
$('ed-launch').onclick = edLaunch;
$('ed-open').onclick = () => {
  const tierOf = (d) => Math.max(0, ...d.parts.map((p) => { const id = Array.isArray(p) ? p[0] : p.id; return PART[id] ? PART[id].tier : 0; }));
  const list = STOCK.map((d) => ({ ...d, stock: true })).sort((a, c) => tierOf(a) - tierOf(c)).concat(game.designs);
  openModal('Open a design', list.map((d, i) => '<div class="card' + (tierOf(d) > game.tier ? ' done' : '') + '"><h3>' + esc(d.name) +
    (d.stock ? ' <span class="muted">stock, tier ' + tierOf(d) + (d.mission ? ', for ' + esc(BRIEF[d.mission].short) : '') + '</span>' : '') + '</h3>' +
    (d.note ? '<p>' + esc(d.note) + '</p>' : '') + '<div class="row"><button type="button" class="go" data-open="' + i + '">Open</button>' +
    (d.mission ? '<button type="button" data-brief="' + d.mission + '">Briefing</button>' : '') +
    (d.stock ? '' : '<button type="button" class="warn" data-del="' + i + '">Delete</button>') + '</div></div>').join(''), (b) => {
    b.querySelectorAll('[data-brief]').forEach((x) => (x.onclick = () => briefingDialog(x.dataset.brief, () => $('ed-open').click())));
    b.querySelectorAll('[data-open]').forEach((x) => (x.onclick = () => {
      const d = list[+x.dataset.open];
      if (tierOf(d) > game.tier) { flash('Some parts of ' + d.name + ' are not researched yet (tier ' + tierOf(d) + ').'); return; }
      const r = d.stock ? designSpec(d) : { spec: d.parts };
      if (r.err) { flash(r.err); return; }
      edPush(); loadDesign({ ...d, parts: r.spec }); closeModal(); edRefresh();
    }));
    b.querySelectorAll('[data-del]').forEach((x) => (x.onclick = () => { game.designs = game.designs.filter((k) => k !== list[+x.dataset.del]); saveGame(); closeModal(); $('ed-open').click(); }));
  });
};
$('ed-name').addEventListener('input', () => { ed.name = $('ed-name').value; });

// ---------- the frame loop ----------

let lastFrame = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - lastFrame) / 1000);
  lastFrame = now;
  if (cv.clientWidth !== W || cv.clientHeight !== H) resize();
  readHeld();
  if (ui.screen === 'flight') flightFrame(dt, now);
  else if (ui.screen === 'editor') drawEditor();
  else drawBackdrop();
  requestAnimationFrame(frame);
}

function flightFrame(dt, now) {
  const v = activeVessel();
  if (!v) {
    // the craft is gone: keep the scene a moment for the explosion, then say so
    for (const x of bursts) x.t += dt;
    if (ui.lastV && ui.lastV.dead) { if (ui.map) drawMap(ui.lastV); else drawFlight(ui.lastV); }
    else { cx2.setTransform(DPR, 0, 0, DPR, 0, 0); cx2.fillStyle = '#05070d'; cx2.fillRect(0, 0, W, H); }
    soundFrame(null);
    ui.deadT = (ui.deadT || 0) + dt;
    if ($('modal').hidden && !ui.lost && ui.deadT > 2.5) { ui.lost = true; lostDialog(ui.lostWhy || 'The craft is gone.'); }
    return;
  }
  ui.lost = false; ui.deadT = 0; ui.lastV = v;
  const t0 = game.t;
  simAdvance(dt);
  if (!v.dead) careerTick(game.t - t0);
  if (v.dead) { soundFrame(null); return; }
  if (!cam.mapScale) cam.mapScale = Math.min(W, H) * 0.42 / Math.max(len(v.r) * 1.4, bodyOf(v).R * 2.2);
  if (v.target && now - (ui.lastCA || 0) > 500) {
    ui.lastCA = now;
    const T = vesselById(v.target);
    v.closest = T && T.body === v.body && v.orbit && !v.orbit.degenerate ? closestApproach(v, T, game.t + 1, Math.min(v.orbit.period || 2e5, 2e5)) : null;
  }
  if (ui.map) drawMap(v); else drawFlight(v);
  $('flight').classList.toggle('map', ui.map);
  soundFrame(v);
  if (now - ui.lastHud > 120) { ui.lastHud = now; hud(v); }
  if (now - ui.lastSave > 20000) { ui.lastSave = now; saveGame(); }
  if (now - (ui.lastWarn || 0) > 4000) {
    // falling fast towards Vesper with parachutes not armed
    const b = bodyOf(v);
    const down = dot(sub(v.v, spinVel(b, v.r)), norm(v.r));
    if (b.atmo && !v.landed && down < -60 && len(v.r) - b.R < 8000 && v.parts.some((p) => partDef(p.id).chute && !p.chute) && !litEngines(v).some((i) => v.parts[i].flame > 0)) {
      ui.lastWarn = now; flash('Parachutes not armed: press C, or the parachute button.'); sound('alarm');
    }
  }
}

function drawBackdrop() {
  const c = cx2;
  c.setTransform(DPR, 0, 0, DPR, 0, 0);
  const im = ui.screen === 'center' ? art.center : art.title;
  if (im) {
    const k = Math.max(W / im.width, H / im.height);
    c.drawImage(im, (W - im.width * k) / 2, (H - im.height * k) / 2, im.width * k, im.height * k);
  } else {
    c.fillStyle = '#05070d'; c.fillRect(0, 0, W, H);
    drawStars(1, performance.now() / 60000);
    const R = Math.min(W, H) * 0.9;
    const g = c.createRadialGradient(W * 0.5, H + R * 0.55, R * 0.5, W * 0.5, H + R * 0.55, R);
    g.addColorStop(0, '#2f6fbf'); g.addColorStop(0.92, '#3f7fd8'); g.addColorStop(1, 'rgba(120,170,255,0)');
    c.fillStyle = g; c.beginPath(); c.arc(W * 0.5, H + R * 0.55, R, 0, 7); c.fill();
  }
  if (ui.screen === 'center' && performance.now() - (ui.lastCenter || 0) > 1000) { ui.lastCenter = performance.now(); refreshCenter(); }
}

// a lost craft: remember why, for the dialog
const baseOnEvent = onEvent;
onEvent = function (kind, v, extra) {
  if (kind === 'lost' && v && v.id === game.activeId) ui.lostWhy = extra || 'The craft is gone.';
  return baseOnEvent(kind, v, extra);
};

// ---------- start ----------

resize();
addEventListener('resize', resize);
if (hasSave()) $('btn-continue').hidden = false;
loadArt(['title', 'center', 'hallbg', 'pad', 'hall', 'bgspace', 'globe-vesper', 'globe-lumen', 'globe-cinder',
  'ground-vesper', 'ground-lumen', 'ground-cinder', ...PARTS.map((p) => 'part-' + p.id), 'part-payload', 'part-derelict',
  'part-array-open', 'part-dish-open', 'part-legs-open', 'part-drill-open']).then(() => {
});
requestAnimationFrame(frame);
