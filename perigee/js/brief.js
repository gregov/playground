'use strict';
/* Perigee: a briefing for each kind of contract: what counts, what to build, how to fly it, with a schematic.
 * The schematics are small SVG drawings in one style: Vesper and its moons, orbits, craft, the numbers that matter. */

// ---------- drawing helpers (SVG strings, viewBox 0 0 360 200) ----------

const SV = {
  ink: '#58d6e8', dim: '#2d5563', text: '#cfd6e6', go: '#7CFC7C', node: '#4aa3ff', tgt: '#d65cf6', ap: '#ffb347', hot: '#ff6b4a',
  sea: '#3f7fd8', rock: '#8a5a44', moon: '#b8b4aa',
};
const svg = (body) => '<svg class="schematic" viewBox="0 0 360 200" role="img" xmlns="http://www.w3.org/2000/svg">' +
  '<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">' +
  '<path d="M0 0L10 5L0 10z" fill="' + SV.ink + '"/></marker></defs>' + body + '</svg>';
const circ = (x, y, r, stroke, fill, extra) => '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" stroke="' + (stroke || 'none') +
  '" fill="' + (fill || 'none') + '"' + (extra || '') + '/>';
const ell = (x, y, rx, ry, stroke, extra) => '<ellipse cx="' + x + '" cy="' + y + '" rx="' + rx + '" ry="' + ry + '" stroke="' + stroke + '" fill="none"' + (extra || '') + '/>';
const line = (x1, y1, x2, y2, stroke, extra) => '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" stroke="' + (stroke || SV.ink) + '"' + (extra || '') + '/>';
const arrow = (x1, y1, x2, y2, stroke) => line(x1, y1, x2, y2, stroke || SV.ink, ' stroke-width="1.5" marker-end="url(#ar)"');
const path = (d, stroke, extra) => '<path d="' + d + '" stroke="' + (stroke || SV.ink) + '" fill="none"' + (extra || '') + '/>';
const txt = (x, y, s, fill, anchor, size) => '<text x="' + x + '" y="' + y + '" fill="' + (fill || SV.text) + '" font-size="' + (size || 10) +
  '" text-anchor="' + (anchor || 'start') + '" font-family="system-ui, sans-serif">' + s + '</text>';
const dash = ' stroke-dasharray="4 4"';
const box = (x, y, w, h, stroke, fill, label) => '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="2" stroke="' + (stroke || SV.ink) +
  '" fill="' + (fill || '#0b1626') + '"/>' + (label ? txt(x + w / 2, y + h / 2 + 3.5, label, SV.text, 'middle', 8) : '');
// a planet with its air, a burn marker, a little rocket pointing at an angle (degrees, 0 = up)
const planet = (x, y, r, fill, air) => (air ? circ(x, y, r + air, 'none', 'rgba(110,160,255,0.18)') : '') + circ(x, y, r, 'none', fill);
const burn = (x, y, n, col) => circ(x, y, 7, col || SV.node, '#0b1626', ' stroke-width="2"') + txt(x, y + 3.5, n, col || SV.node, 'middle', 9);
const ship = (x, y, deg, col) => '<g transform="translate(' + x + ' ' + y + ') rotate(' + deg + ')">' +
  '<path d="M0 -9 L4 -3 L4 6 L-4 6 L-4 -3 Z" fill="' + (col || SV.text) + '"/><path d="M-4 6 L-7 9 L-4 3 M4 6 L7 9 L4 3" stroke="' + (col || SV.text) + '" fill="none"/></g>';

// ---------- the schematics ----------

const SCHEM = {
  satellite: () => svg(
    planet(100, 104, 36, SV.sea, 6) + txt(100, 108, 'Vesper', '#fff', 'middle') +
    circ(100, 104, 48, SV.dim, 'none', dash) + txt(100, 52, '80 km', SV.dim, 'middle', 9) +
    // the band: every point of the final orbit between its two heights
    circ(100, 104, 90, 'rgba(124,252,124,0.12)', 'none', ' stroke-width="24"') +
    txt(100, 8, 'contract band', SV.go, 'middle') +
    path('M148 104 A70 62 0 0 0 10 104', SV.ap, ' stroke-width="1.6"') +
    burn(148, 104, 1) + burn(10, 104, 2) + ship(148, 120, 0, SV.text) +
    txt(214, 40, 'Pe and Ap both inside', SV.go) + txt(214, 52, 'the band', SV.go) +
    txt(214, 82, '1 at Pe, burn prograde:', SV.node) + txt(214, 94, '   the Ap rises to the band', SV.text, 'start', 9) +
    txt(214, 118, '2 at Ap, burn prograde:', SV.node) + txt(214, 130, '   the Pe rises to the band', SV.text, 'start', 9) +
    txt(214, 166, 'Orbit at: plans both,', SV.text) + txt(214, 178, 'Run node flies them.', SV.text)),

  payload: () => svg(
    // the stack
    box(40, 20, 26, 26, SV.go, '#0e2a1a', 'P') + txt(74, 36, 'client payload (its own probe core)', SV.go) +
    box(40, 47, 26, 5, SV.hot) + txt(74, 53, 'decoupler: goes with the stage below', SV.hot, 'start', 9) +
    box(40, 53, 26, 46, SV.ink, '#0b1626', 'upper') + txt(74, 80, 'upper stage: up to the band', SV.text, 'start', 9) +
    box(40, 100, 26, 5, SV.hot) +
    box(37, 106, 32, 70, SV.ink, '#0b1626', 'core') + box(22, 120, 13, 50, SV.dim, '#0b1626') + box(71, 120, 13, 50, SV.dim, '#0b1626') +
    txt(74, 140, 'first stage and boosters', SV.text, 'start', 9) +
    // the release
    planet(300, 210, 70, SV.sea, 7) + circ(300, 210, 112, 'rgba(124,252,124,0.10)', 'none', ' stroke-width="22"') +
    box(262, 100, 12, 12, SV.go, '#0e2a1a') + arrow(280, 110, 300, 120, SV.go) + txt(236, 78, 'in the band, Stage:', SV.go, 'start', 9) + txt(236, 90, 'release', SV.go, 'start', 9) +
    txt(232, 196, 'the payload flies away alone', SV.text, 'start', 9)),

  inspect: () => svg(
    planet(110, 110, 34, SV.sea, 6) + circ(110, 110, 48, SV.ink, 'none') + ell(140, 110, 92, 78, SV.tgt, dash) +
    path('M110 62 A70 64 0 0 1 228 128', SV.ap, ' stroke-width="1.6"') + burn(110, 62, 1) + burn(229, 128, 2) +
    txt(20, 184, '1 Meet: leave at the right moment', SV.node, 'start', 9) + txt(20, 196, '2 Match: same speed at the closest point', SV.node, 'start', 9) +
    txt(232, 72, 'target', SV.tgt) +
    // the close-up
    circ(300, 150, 38, SV.go, 'rgba(124,252,124,0.06)', dash) + txt(300, 104, 'within 50 m', SV.go, 'middle', 9) +
    box(292, 142, 16, 16, SV.tgt, '#1d0f26') + ship(276, 164, 60, SV.text) + txt(300, 200, 'under 2 m/s relative', SV.go, 'middle', 9)),

  retrieve: () => svg(
    // the grab
    box(30, 40, 18, 22, '#e0b040', '#1e1808') + txt(39, 32, 'dead satellite', '#e0b040', 'middle', 9) +
    path('M39 66 l-6 8 m6 -8 l6 8', SV.text) + ship(39, 92, 0, SV.text) + txt(56, 80, 'claw first,', SV.text, 'start', 9) +
    txt(56, 92, 'under 0.8 m/s', SV.go, 'start', 9) +
    // the way down
    planet(250, 260, 110, SV.sea, 18) + path('M150 60 Q 220 40 270 150', SV.ap, ' stroke-width="1.6"') + burn(150, 60, 1) +
    txt(140, 46, 'deorbit: Pe to 28 km', SV.node, 'start', 9) +
    '<g transform="translate(262 138) rotate(150)">' + box(-5, -6, 10, 12, SV.text, '#1d2636') + line(-7, 7, 7, 7, SV.hot, ' stroke-width="3"') + '</g>' +
    txt(286, 128, 'heat shield', SV.hot, 'start', 9) + txt(286, 140, 'into the air', SV.hot, 'start', 9) +
    path('M300 160 q8 -10 16 0', SV.text) + line(300, 160, 308, 172, SV.text) + line(316, 160, 308, 172, SV.text) + txt(322, 172, 'chutes', SV.text, 'start', 9)),

  science: () => {
    const rows = [['space high', '250 km +', 1.5], ['space low', '70 - 250 km', 1], ['flying high', '18 - 70 km', 0.9], ['flying low', '0 - 18 km', 0.7], ['landed / splashed', 'ground, sea', 0.35]];
    let s = '';
    rows.forEach(([n, h, k], i) => {
      const y = 14 + i * 34;
      s += '<rect x="10" y="' + y + '" width="190" height="32" fill="rgba(88,214,232,' + (0.04 + i * 0.035) + ')"/>' +
        txt(18, y + 14, n, SV.text) + txt(18, y + 26, h, SV.dim, 'start', 9) + txt(192, y + 20, 'x' + k, SV.go, 'end');
    });
    return svg(s + txt(10, 196, 'Vesper multipliers (each repeat is worth half)', SV.dim, 'start', 9) +
      txt(222, 26, 'Far away pays more:', SV.text) + txt(222, 44, 'Lumen  landed x4', SV.moon, 'start', 9) + txt(222, 56, 'Lumen  orbit x2 - 2.5', SV.moon, 'start', 9) +
      txt(222, 70, 'Cinder landed x5', '#c98a6e', 'start', 9) + txt(222, 82, 'Cinder orbit x2.5 - 3', '#c98a6e', 'start', 9) +
      txt(222, 108, 'Antenna: data home', SV.text) + txt(222, 120, 'for half its value', SV.text, 'start', 9) +
      txt(222, 146, 'Samples: only when', SV.hot) + txt(222, 158, 'landed back on Vesper', SV.hot, 'start', 9) +
      txt(222, 184, 'E runs every instrument', SV.node, 'start', 9));
  },

  ore: () => svg(
    planet(60, 120, 40, SV.sea, 7) + txt(60, 124, 'Vesper', '#fff', 'middle') + planet(300, 60, 14, SV.rock) + txt(300, 36, 'Cinder', '#c98a6e', 'middle') +
    path('M100 118 Q 210 20 286 58', SV.ap, ' stroke-width="1.6"') + path('M290 74 Q 220 150 100 128', SV.go, ' stroke-width="1.6"' + dash) +
    txt(178, 60, 'go: 1,100 m/s', SV.ap, 'middle', 9) + txt(196, 150, 'home with the ore: 500 m/s', SV.go, 'middle', 9) +
    // the miner
    line(250, 190, 350, 190, '#c98a6e', ' stroke-width="2"') + box(292, 152, 16, 26, SV.text, '#1d2636', '') +
    line(292, 178, 284, 190, SV.text) + line(308, 178, 316, 190, SV.text) + line(290, 162, 276, 196, SV.ap, ' stroke-width="2"') +
    txt(250, 140, 'drill (U) 3 kW', SV.ap, 'start', 9) + txt(10, 186, 'ore per drill: Cinder 1.2 kg/s', SV.text, 'start', 9) +
    txt(10, 198, 'Lumen craters 1.3, maria 0.9', SV.dim, 'start', 9)),

  refine: () => svg(
    box(14, 70, 60, 34, SV.ap, '#21170a', 'drill') + arrow(76, 87, 100, 87) + box(102, 70, 60, 34, SV.text, '#1d2636', 'ore tank') +
    arrow(164, 87, 188, 87) + box(190, 70, 64, 34, SV.hot, '#260f0a', 'refinery') + arrow(256, 87, 280, 87) +
    box(282, 70, 64, 34, SV.go, '#0e2a1a', 'propellant') +
    txt(222, 124, '1 kg ore = 0.8 kg', SV.hot, 'middle', 9) + txt(222, 136, 'propellant', SV.hot, 'middle', 9) +
    txt(44, 124, '3 kW', SV.ap, 'middle', 9) + txt(222, 60, '10 kW', SV.hot, 'middle', 9) +
    // the power budget
    txt(14, 22, 'Power: short of it, they work in turns', SV.text) +
    '<rect x="14" y="30" width="200" height="10" fill="#1d2636"/><rect x="14" y="30" width="200" height="10" fill="' + SV.hot + '" opacity="0.5"/>' +
    '<rect x="14" y="30" width="62" height="10" fill="' + SV.ap + '"/>' + txt(220, 39, '13 kW asked', SV.dim, 'start', 9) +
    '<rect x="14" y="44" width="99" height="8" fill="' + SV.go + '"/>' + txt(120, 52, 'four wings: 6.4 kW in sun', SV.go, 'start', 9) +
    txt(14, 170, 'Propellant goes into empty tank space:', SV.text, 'start', 9) + txt(14, 182, 'a lander that has flown has room.', SV.text, 'start', 9) +
    txt(14, 196, 'Counted where it is made: on a moon, or in orbit.', SV.dim, 'start', 9)),

  station: () => svg(
    box(20, 86, 12, 20, SV.go, '#0e2a1a') + box(34, 82, 22, 28, SV.text, '#1d2636', 'core') + box(58, 76, 70, 40, SV.text, '#1d2636', 'habitat') +
    box(130, 76, 70, 40, SV.text, '#1d2636', 'lab') + box(202, 86, 12, 20, SV.go, '#0e2a1a') +
    box(76, 34, 14, 40, SV.node, '#0b1a2e') + box(76, 118, 14, 40, SV.node, '#0b1a2e') +
    txt(26, 80, 'port', SV.go, 'middle', 9) + txt(208, 80, 'port', SV.go, 'middle', 9) + txt(96, 30, 'wings (U)', SV.node, 'start', 9) +
    txt(230, 40, 'Counts when, in the band:', SV.text) + txt(236, 58, '- a habitat', SV.text, 'start', 9) + txt(236, 72, '- a science lab', SV.text, 'start', 9) +
    txt(236, 86, '- two free docking ports', SV.text, 'start', 9) + txt(236, 100, '- 2 kW of power:', SV.text, 'start', 9) +
    txt(236, 112, '  wings unfolded, or RTGs', SV.text, 'start', 9) + txt(20, 186, 'One launch or several: dock modules together in orbit.', SV.dim, 'start', 9)),

  cargo: () => svg(
    box(220, 80, 70, 40, SV.text, '#1d2636', 'station') + box(206, 90, 12, 20, SV.go, '#0e2a1a') +
    box(60, 90, 12, 20, SV.go, '#0e2a1a') + box(74, 84, 50, 32, SV.text, '#1d2636', 'cargo') + box(126, 86, 22, 28, SV.text, '#1d2636', '') +
    line(40, 100, 330, 100, SV.dim, dash) + arrow(150, 132, 198, 132, SV.go) + txt(174, 148, 'under 0.5 m/s', SV.go, 'middle', 9) +
    txt(66, 80, 'port faces port', SV.go, 'start', 9) +
    txt(14, 24, 'Meet', SV.node) + txt(60, 24, 'Match', SV.node) + txt(112, 24, 'Close in (30 m)', SV.node) + txt(206, 24, 'Dock (RCS on)', SV.node) +
    arrow(42, 21, 56, 21) + arrow(92, 21, 108, 21) + arrow(186, 21, 202, 21) +
    txt(14, 186, 'The cargo is unloaded the moment the ports join.', SV.dim, 'start', 9)),
};

// ---------- the texts ----------

const BRIEF = {
  satellite: { short: 'relay satellites', title: 'Relay satellites', presets: ['Lark probe', 'Swift'], body: `
    <p>A client wants a working satellite in an orbit of their choosing. The contract counts the moment a craft of yours,
      launched after you accepted, sits with <b>both its periapsis and its apoapsis inside the band</b>.</p>
    <h3>What counts as working</h3>
    <ul><li>A probe core (a crewed capsule does not count),</li><li>an antenna of any kind,</li>
      <li>a power source: flat panels, solar wings unfolded, or a generator.</li></ul>
    <h3>Flying it</h3>
    <ol><li>Ascent to 80 km with the flight computer, or by hand.</li>
      <li>Type the middle of the band into <b>Orbit at</b> and press it: two nodes appear, one to raise the apoapsis,
        one, half an orbit later, to raise the periapsis. <b>Run node</b> flies both.</li>
      <li>Drop the spent stage, if any is left, once the orbit is right: the satellite is the part with the probe core.</li></ol>
    <h3>Budget</h3>
    <p>Orbit takes about 3,400 m/s. Raising it from 80 km costs about 300 m/s to 500 km, 700 m/s to 1,500 km,
      1,100 m/s to 3,000 km. Round Lumen add about 860 m/s to get there and 300 m/s to brake into orbit.</p>
    <p class="muted">The Lark probe reaches any band round Vesper. Swift has the reach for Lumen.</p>` },

  payload: { short: 'client payloads', title: 'Launching a payload', presets: ['Porter', 'Pelican'], body: `
    <p>The client builds the satellite; you are the taxi. Once you accept, their payload appears in the assembly hall
      under <b>Contracts</b>. Put it on top of a launcher, carry it to the band and let it go.</p>
    <h3>What counts</h3>
    <p>The payload, flying on its own (at most two parts besides it, so a decoupler or a cone), with periapsis and
      apoapsis both inside the band. Lose it and the contract fails, and the advance is paid back.</p>
    <h3>Building</h3>
    <ul><li>The payload is the top of the craft, with a stack decoupler right under it.</li>
      <li>The upper stage keeps it company until the band: give it about 800 m/s beyond orbit.</li>
      <li>The stock Porter and Pelican take the payload of your heaviest active contract when you open them.</li></ul>
    <h3>Flying it</h3>
    <ol><li>Ascent, then <b>Orbit at</b> the middle of the band and <b>Run node</b>.</li>
      <li>Stage once: the decoupler drops the upper stage and the payload flies on alone. Done.</li></ol>
    <p class="muted">Porter: up to 1.4 t, tier 0. Pelican: up to 5 t, tier 1.</p>` },

  inspect: { short: 'inspections', title: 'Inspecting a satellite', presets: ['Gadfly'], body: `
    <p>An old satellite has gone silent. The client wants pictures: fly within <b>50 m</b> of it with the two of you
      moving at <b>under 2 m/s</b> to each other. It appears in orbit, and on the map, when you accept.</p>
    <h3>Flying it</h3>
    <ol><li>Ascent to 80 km. On the map, click the satellite to make it the target (or pick it under Target).</li>
      <li><b>Meet</b> plans a transfer that arrives where the target will be: two nodes. Run them.</li>
      <li><b>Match</b> plans one burn at the closest point to cancel the speed difference.</li>
      <li><b>Close in</b> creeps up to about 30 m and holds. The contract is done the moment you are close and slow.</li></ol>
    <h3>Budget</h3>
    <p>About 1,000 m/s beyond orbit for the highest targets. No RCS needed: the main engine is enough for the
      approach, gently.</p>
    <p class="muted">Gadfly: a probe core, panels and a long upper stage. Cheap, and it can be left up there.</p>` },

  retrieve: { short: 'retrievals', title: 'Bringing a satellite home', presets: ['Magpie'], body: `
    <p>Grab a dead satellite with a <b>grapple claw</b> and bring it down on Vesper. The contract counts when you
      recover the craft holding it. Lose it and the advance goes back.</p>
    <h3>Building</h3>
    <ul><li>The claw on the nose, the probe core behind it, a heat shield under the core.</li>
      <li>Parachutes for the whole return mass: the satellite weighs 0.8 t.</li>
      <li>RCS thrusters and a mono tank on the stage below, for the grab.</li></ul>
    <h3>Flying it</h3>
    <ol><li>Target the satellite, <b>Meet</b>, <b>Match</b>, <b>Close in</b> as for an inspection.</li>
      <li><b>Dock</b> (RCS switches on by itself): the flight computer points the claw at the satellite and touches at
        well under 0.8 m/s. Faster than that and it bounces.</li>
      <li><b>Deorbit</b>, run the node, then stage away everything below the heat shield.</li>
      <li>SAS retrograde, shield into the air. The parachutes open low down; arm them with C if needed.</li></ol>
    <p class="muted">Magpie: about 1,700 m/s in orbit, enough for targets up to about 1,500 km.</p>` },

  science: { short: 'science', title: 'Science', presets: ['Sounder', 'Moth'], body: `
    <p>Each instrument gives a result once per place and situation; repeats are worth half each time. Press
      <b>E</b> to run them all. A science contract asks for one result, from one place, brought or sent home.</p>
    <h3>Getting it home</h3>
    <ul><li><b>Data</b> (temperature, pressure, seismic, gravity, crew reports) can be sent by antenna, for half its
      value and some charge. A whisker antenna reaches 5,000 km; the Big Ear dish reaches anywhere.</li>
      <li><b>Samples</b> count only when the craft lands back on Vesper and is recovered. The scoop holds two.</li></ul>
    <h3>Situations</h3>
    <p>Landed, splashed down, flying low (under 18 km), flying high (to 70 km), in space low and high. On the ground the
      region (biome) counts too: a sample from the Maria and one from the Highlands are two results.</p>
    <h3>Flying it</h3>
    <ul><li>Round Vesper: the Sounder flies straight up past 80 km and comes down by parachute. Press E in each new situation: flying low, flying high, in space.</li>
      <li>A moon sample: Moth. Ascent, <b>Go to</b> the moon, <b>Land</b>, E, Ascent, <b>Return</b>, then stage down to
        the heat shield and ride it home.</li></ul>
    <p class="muted">Moth reaches Lumen and back with about 1,000 m/s to spare, Cinder with 2,000.</p>` },

  ore: { short: 'mining', title: 'Mining ore', presets: ['Mole'], body: `
    <p>Dig ore on a moon (or from an asteroid held in a claw) and land it on Vesper. The contract counts at recovery,
      if the craft carries at least the ore asked, dug where asked.</p>
    <h3>Where</h3>
    <p>Cinder is rich everywhere (a drill digs 1.2 kg/s) and easy: almost no gravity, 1,100 m/s to get there from orbit.
      On Lumen the Great Crater and the Maria are best. An asteroid gives 0.7 kg/s per drill.</p>
    <h3>Power</h3>
    <p>A drill draws 3 kW: two solar wings (1.6 kW each, unfolded with U) keep one going in sunlight. At night it stops.</p>
    <h3>Flying it</h3>
    <ol><li>Ascent; unfold the wings (U) once out of the air.</li><li><b>Go to</b> Cinder, then <b>Land</b>.</li>
      <li>Unfold again (U) to lower the drill, and <b>Drill</b>. Warp time until the ore tank holds enough.</li>
      <li>Fold everything (U), Ascent, <b>Return</b>, stage down to the wide heat shield and come home on the parachutes.</li></ol>
    <p class="muted">Mole lands 1.8 t of ore with about 600 m/s to spare. It needs a reaction wheel to land: a probe core
      alone turns a heavy lander too slowly.</p>` },

  refine: { short: 'refining', title: 'Making propellant', presets: ['Forge'], body: `
    <p>Prove that a craft can make its own fuel: refine the amount asked of propellant from ore, on the surface of the
      moon named or in orbit round Vesper. It counts as it is made, nothing needs to come home.</p>
    <h3>The chain</h3>
    <p>A drill fills the ore tank, the refinery turns 1 kg of ore into 0.8 kg of propellant, which goes into empty
      room in the propellant tanks. A lander that has flown there has that room.</p>
    <h3>Power</h3>
    <p>The refinery draws 10 kW and the drill 3 kW. When the batteries cannot keep up they work in turns, slower but
      steadily: the Forge's four wings give 6.4 kW in sunlight. Warp time.</p>
    <h3>In orbit</h3>
    <p>Grab an asteroid with a claw and drill it, with the refinery on the same craft.</p>
    <p class="muted">Forge stays on Cinder: each later refining contract there is almost free. The propellant it makes
      can also refuel the craft for a trip back.</p>` },

  station: { short: 'stations', title: 'Building a station', presets: ['Outpost', 'Lumen Outpost'], body: `
    <p>Put a station in the band: a <b>habitat</b>, a <b>science lab</b>, <b>two free docking ports</b> and at least
      <b>2 kW</b> of power, all one craft, with periapsis and apoapsis inside the band.</p>
    <h3>One launch or several</h3>
    <p>The Outpost goes up in one piece: about 12 t, on the heaviest engines (tier 3). Or launch modules separately and
      dock them: each docking uses up two ports, so plan for the free ones.</p>
    <h3>Flying it</h3>
    <ol><li>Ascent; unfold the wings (U): folded wings make no power, and the contract counts only real power.</li>
      <li><b>Orbit at</b> the middle of the band, <b>Run node</b>.</li>
      <li>Stage the upper stage away: its decoupler goes with it and leaves the lower port free.</li></ol>
    <p>The lab then turns data held on board into science, slowly; supply contracts follow.</p>
    <p class="muted">Lumen Outpost has a bigger upper stage for the trip to Lumen.</p>` },

  cargo: { short: 'supplies', title: 'Supplying a station', presets: ['Courier'], body: `
    <p>A station needs supplies: dock a craft carrying at least the cargo asked (in cargo pods) to it. The cargo is
      unloaded, and the contract paid, the moment the ports join.</p>
    <h3>Docking</h3>
    <ol><li>Target the station, <b>Meet</b>, <b>Match</b>, <b>Close in</b>: you hold 30 m away.</li>
      <li><b>Dock</b>: with RCS on, the flight computer turns your port to face the station's nearest free port,
        lines up and creeps in. Ports join at under 0.5 m/s; faster, they bounce.</li></ol>
    <h3>By hand</h3>
    <p>RCS on (R), I J K L to move without turning, SAS on target. Keep the relative speed under 0.3 m/s in the last
      metres.</p>
    <p class="muted">Courier carries 2 t in two pods, with about 1,400 m/s in orbit.</p>` },
};

// the briefing dialog; back: what the Back button returns to
function briefingDialog(type, back) {
  const b = BRIEF[type];
  const presets = b.presets.map((n) => STOCK.find((d) => d.name === n)).filter(Boolean);
  const tierOf = (d) => Math.max(0, ...d.parts.map((p) => (PART[p[0]] ? PART[p[0]].tier : 0)));
  let html = '<div class="brief">' + SCHEM[type]() + b.body;
  html += '<h3>Stock designs for this</h3>' + presets.map((d) => {
    const parts = buildParts(designSpec(d).spec || d.parts.map((x, i) => (i === 0 && d.payload ? ['cone', ...x.slice(1)] : x)));
    return '<div class="card"><h3>' + esc(d.name) + ' <span class="muted">tier ' + tierOf(d) + ', about ' + money(vesselCost(parts)) + '</span></h3><p>' + esc(d.note) + '</p>' +
      (ui.screen === 'editor' || ui.screen === 'center' ? '<div class="row"><button type="button" class="go" data-build="' + esc(d.name) + '"' +
        (tierOf(d) > game.tier ? ' disabled title="Needs research tier ' + tierOf(d) + '"' : '') + '>Build it</button></div>' : '') + '</div>';
  }).join('');
  html += '</div>' + (back ? '<div class="row"><button type="button" id="br-back">Back</button></div>' : '');
  openModal(b.title, html, (box) => {
    if (back) box.querySelector('#br-back').onclick = back;
    box.querySelectorAll('[data-build]').forEach((x) => (x.onclick = () => {
      const d = STOCK.find((k) => k.name === x.dataset.build);
      const r = designSpec(d);
      if (r.err) { flash(r.err); return; }
      closeModal();
      if (ui.screen !== 'editor') showScreen('editor');
      edPush(); loadDesign({ ...d, parts: r.spec }); edRefresh();
    }));
  });
}
