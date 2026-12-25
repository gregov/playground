'use strict';
/* Perigee: help mode. The ? button (or H) switches it on and off. While it is on, pointing at a button, a line of
 * the flight data or a gauge says what it is; a click or a tap explains instead of doing, so everything can be
 * tried safely. */

const TIPS = {
  act: {
    resume: 'Give control back to the flight computer (Enter).',
    stop: 'Switch the flight computer off: you fly.',
    warpnode: 'Run time fast until the next burn is about to start.',
    ascent: 'From the ground to a circular orbit at the height in the box (km): the computer steers, stages and circularizes.',
    node: 'Fly the planned maneuver nodes, one after the other (Enter).',
    land: 'A powered landing on whatever is below. With air and parachutes it holds retrograde and opens them low.',
    deorbit: 'Plan a burn that brings the periapsis down into the air (near the ground on a moon), to come home.',
    circAp: 'Plan a burn at the apoapsis that makes the orbit circular at that height.',
    circPe: 'Plan a burn at the periapsis that makes the orbit circular at that height.',
    clear: 'Delete every planned maneuver node.',
    orbit: 'Plan the two burns that take you to a circular orbit at the height in the box (km).',
    moon: 'Plan the transfer to the moon chosen beside it, and the braking burn into orbit there.',
    home: 'Plan the burn that leaves this moon for the planet, with the periapsis low in its air for reentry.',
    homeOrbit: 'Plan the burn that leaves this moon for an orbit round the planet, above its air.',
    rdv: 'Meet: plan two burns that bring you close to the target.',
    match: 'Match: plan one burn at the closest point that cancels the speed difference with the target.',
    approach: 'Close in: creep up to about 30 m from the target and hold there.',
    dock: 'Dock: with RCS, turn your docking port (or claw) to the target and join it gently.',
    stage: 'Fire the next stage (Space): light its engines and drop the spent parts. The numbered list below shows the order.',
    full: 'Full throttle (Z).',
    cut: 'Cut the engines (X).',
    sas: 'SAS on or off (T): it holds the nose where it points, or follows the mode chosen with the buttons beside it.',
    rcs: 'RCS thrusters on or off (R): small moves with I J K L, and extra turning.',
    legs: 'Lower or raise the landing legs (G).',
    unfold: 'Unfold or fold solar wings and dishes (U). Folded they do nothing; unfolded wings tear off in strong wind.',
    chutes: 'Arm the parachutes (C). They are not part of the staging: armed, they open by themselves when falling below 250 m/s, under about 12 km.',
    drill: 'Start or stop the drills: they dig ore when landed, or when holding an asteroid in a claw.',
    isru: 'Start or stop the refinery: it turns ore into propellant, with a lot of charge.',
    lab: 'Start or stop the lab: it turns the data held on board into science, slowly.',
    exp: 'Run every instrument on board, here and now (E).',
    send: 'Send the data held home by antenna, for half its science. Samples must come home.',
    recover: 'Recover the craft: parts and propellant are refunded (fully near the space center) and its science counted.',
  },
  sas: {
    hold: 'SAS holds the nose where it points now.',
    pro: 'SAS points the nose along the motion (prograde): for speeding up.',
    retro: 'SAS points the nose against the motion (retrograde): for braking, and for reentry shield first.',
    radOut: 'SAS points the nose straight away from the body below.',
    radIn: 'SAS points the nose straight at the body below.',
    target: 'SAS points the nose at the target.',
    node: 'SAS points the nose along the next maneuver burn.',
  },
  hold: {
    rotL: 'Turn left.', rotR: 'Turn right.', thrUp: 'More throttle.', thrDown: 'Less throttle.',
    tUp: 'RCS: move forward (RCS must be on).', tDown: 'RCS: move back.', tLeft: 'RCS: move left.', tRight: 'RCS: move right.',
  },
  id: {
    'btn-help': 'Help mode on or off (H). While it is on, point at anything to see what it does; a click explains instead of doing.',
    'btn-sound': 'Sound on or off (N).',
    'btn-map': 'The map (M): orbits, the planned path and its nodes. You can fly from it too.',
    'btn-panel': 'Show or hide the flight computer and the controls.',
    'btn-menu': 'Pause (Esc): space center, tracking station, revert, the guide.',
    'w-down': 'Slower time (,).',
    'w-up': 'Faster time (.): up to 20x while engines push or in the air, far faster when coasting.',
    'f-warp': 'How fast time runs now. "physics" means every moment is computed: thrust, air or ground.',
    'f-name': 'The craft you fly.', 'f-sit': 'Where it is: situation, body and region.', 'f-date': 'The date in the game.',
    'f-funds': 'Money.', 'c-funds': 'Money.', 'c-sci': 'Science, to spend on research.', 'c-date': 'The date in the game.',
    't-stage': 'Fire the next stage.', 't-chute': 'Arm the parachutes: they open by themselves when falling below 250 m/s, under about 12 km.',
    'ed-dice': 'A funny name for the craft.', 'ed-name': 'The craft\'s name.',
    'ed-undo': 'Undo the last change (Ctrl+Z).', 'ed-redo': 'Redo it (Ctrl+Shift+Z).',
    'ed-new': 'Start a new, empty craft.', 'ed-open': 'Open a stock design (each tuned for a kind of mission) or one of yours.',
    'ed-save': 'Save this design under its name.', 'ed-back': 'Back to the space center; the craft stays here.',
    'ed-launch': 'Roll this craft out to the pad and launch it (its price is paid).',
    'in-asc': 'The orbit height Ascent aims for, in km.', 'in-orb': 'The height Orbit at aims for, in km.',
    'in-moon': 'Which moon Go to plans for.', 'in-tgt': 'The target: another craft round the same body, for Meet, Match, Close in and Dock.',
  },
  go: {
    editor: 'The assembly hall: design and build craft.', launch: 'Launch the last design built.',
    contracts: 'Mission control: contracts to accept, with their briefings, and records.', research: 'Spend science on new parts, tier by tier.',
    tracking: 'Every craft in flight: fly one, recover it, end its flight.', help: 'The pilot\'s guide: how to fly.',
  },
  tele: {
    'Altitude': 'Height above the body\'s mean radius (sea level on Vesper).',
    'Above ground': 'Height above the ground right below.',
    'Vertical speed': 'Climbing (+) or falling (-), in m/s.',
    'Surface speed': 'Speed against the turning ground and its air.',
    'Orbital speed': 'Speed round the body: what keeps an orbit up.',
    'Apoapsis': 'The highest point of the orbit, and the time to get there.',
    'Periapsis': 'The lowest point of the orbit, and the time to get there; red when it is in the air or underground.',
    'Period': 'The time one orbit takes.',
    'Mass': 'The craft\'s mass now.',
    'Thrust/weight': 'Engine push against weight here: above 1 to lift off.',
    'Delta-v': 'How much the craft can still change its speed: this stage / the whole craft.',
    'Dynamic pressure': 'How hard the air presses from the speed: high means heat and strain.',
    'G-force': 'The acceleration felt, in g.',
    'Distance': 'Distance to the target.', 'Relative speed': 'Speed against the target.',
    'Closest': 'The closest approach on the planned path, and when.',
  },
  ed: {
    'Parts': 'How many parts the craft has.', 'Mass': 'Its mass, full of propellant.',
    'Cost': 'What a launch costs: parts and propellant. Red: more than you have.',
    'Delta-v (vacuum)': 'How much the craft can change its speed in space, all stages together. About 3,400 m/s reaches orbit.',
    'Delta-v (sea level)': 'The same in thick air, where engines push less.',
    'Lift-off thrust/weight': 'The first stage\'s push against the craft\'s weight: above about 1.2 to lift off well.',
  },
  res: {
    'Stage propellant': 'Propellant left in the stage burning now.', 'Propellant': 'Liquid propellant left in the whole craft.',
    'Solid fuel': 'Solid fuel in the boosters: once lit they burn to the end.', 'Monopropellant': 'Fuel for the RCS thrusters.',
    'Charge': 'Electric charge (kJ), and how fast it rises or falls (kW). A probe core without charge cannot steer.',
    'Ore': 'Ore dug, for a refinery or a contract.', 'Cargo': 'Supplies for a station.', 'Ablator': 'Heat shield material left.',
    'Heat (K)': 'Temperature of the part facing the air, and what it can stand.',
  },
};

// what an element is, or null
function tipFor(el) {
  if (el.dataset.tip) return el.dataset.tip;
  if (el.dataset.act) return TIPS.act[el.dataset.act] || null;
  if (el.dataset.sas) return TIPS.sas[el.dataset.sas] || null;
  if (el.dataset.hold) return TIPS.hold[el.dataset.hold] || null;
  if (el.dataset.go) return TIPS.go[el.dataset.go] || null;
  if (el.id && TIPS.id[el.id]) return TIPS.id[el.id];
  if (el.dataset.undock) return 'Undock at this port (or let go with the claw): the other side becomes a craft of its own.';
  if (el.dataset.switch) return 'Fly this other craft, within 2.5 km.';
  if (el.dataset.nd) return 'Change this node\'s burn: ' + (el.dataset.nd === 'pro' ? 'prograde (along the motion; minus is retrograde)' : 'radial (away from the body; minus is towards it)') + ', by ' + el.dataset.k + ' m/s.';
  if (el.dataset.nt) return el.dataset.nt === 'orbit' ? 'Move the node one orbit later.' : 'Move the node in time: ' + el.textContent + '.';
  if (el.dataset.ndel) return 'Delete this node.';
  if (el.dataset.nrun) return 'Fly from this node on.';
  if (el.hasAttribute('data-fullscreen')) return 'Full screen on or off.';
  if (el.matches('#tele tr')) { const k = el.cells[0] && el.cells[0].textContent; return TIPS.tele[k] || (k && k.startsWith('Target') ? 'The craft picked as target.' : null); }
  if (el.matches('#ed-stats tr')) return TIPS.ed[el.cells[0] && el.cells[0].textContent] || null;
  if (el.matches('.stages .stage-row') && el.querySelector('.badge')) return 'Stage ' + el.querySelector('.badge').textContent + ': what this press of Space fires. The same number is on the parts, on the craft.';
  if (el.matches('.stages .stage-row')) return 'A burn: the speed change this stage gives in vacuum, how long it burns, and its thrust/weight.';
  if (el.matches('.stage-list .stage-row')) return 'Each press of Space (or Stage) fires the next line, from the top: the engines it lights and the parts it drops.';
  if (el.matches('#res .b')) { const k = el.querySelector('.t span').textContent; return TIPS.res[k] || null; }
  return null;
}

const TIP_SEL = 'button, select, input, .pitem, .place, #tele tr, #res .b, #ed-stats tr, .stage-row, [data-tip], #f-name, #f-sit, #f-date, #f-warp, #f-funds, #c-funds, #c-sci, #c-date';
ui.help = false;

function setHelp(on) {
  ui.help = on;
  document.documentElement.classList.toggle('helpmode', on);
  document.querySelectorAll('.help-toggle').forEach((b) => b.classList.toggle('on', on));
  hideTip();
  flash(on ? 'Help mode: point at anything to see what it does. A click explains instead of doing. H or ? to leave.' : 'Help mode off.');
}

function showTip(el) {
  const text = tipFor(el);
  const tip = $('tip');
  if (!text) { tip.hidden = true; return; }
  tip.textContent = text;
  tip.hidden = false;
  const r = el.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
  const x = clamp(r.left + r.width / 2 - w / 2, 6, innerWidth - w - 6);
  const y = r.bottom + 8 + h < innerHeight ? r.bottom + 8 : Math.max(6, r.top - h - 8);
  tip.style.left = x + 'px'; tip.style.top = y + 'px';
}
function hideTip() { $('tip').hidden = true; }

// the help buttons, and the titles turned into help (the browser's own tooltips would show outside help mode)
document.querySelectorAll('[title]').forEach((el) => { if (!el.dataset.tip && !(el.id && TIPS.id[el.id])) el.dataset.tip = el.title; el.removeAttribute('title'); });
document.querySelectorAll('.help-toggle').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); setHelp(!ui.help); b.blur(); }));

document.addEventListener('pointerover', (e) => {
  if (!ui.help || e.pointerType === 'touch') return;
  const el = e.target.closest(TIP_SEL);
  if (el && !el.closest('#modal')) showTip(el); else hideTip();
});
// in help mode a press explains instead of doing (the help buttons and dialogs excepted)
for (const kind of ['pointerdown', 'click']) {
  document.addEventListener(kind, (e) => {
    if (!ui.help) return;
    const el = e.target.closest(TIP_SEL);
    if (!el || el.closest('.help-toggle, #modal')) { if (kind === 'pointerdown' && !e.target.closest('#tip')) hideTip(); return; }
    e.preventDefault();
    e.stopPropagation();
    if (kind === 'click' || e.pointerType === 'touch') showTip(el);
  }, true);
}
addEventListener('keydown', (e) => {
  if (e.code !== 'KeyH' || e.repeat || (e.target.matches && e.target.matches('input, select, textarea')) || !$('modal').hidden) return;
  setHelp(!ui.help);
});
