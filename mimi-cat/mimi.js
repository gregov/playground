'use strict';
/* Mimi — the playground's cat, modelled once and drawn the same way everywhere.
 *
 * She is a seal-point Persian: a long cream coat, a dark mask, ears and tail, big blue eyes,
 * smoky socks over white paws, and a blue collar with a gold fish hanging from it.
 *
 * Each view is a function of a pose that returns a figure: a plain list of flat shapes.
 * A figure can be painted on a canvas or written out as SVG, so games, menus and covers all
 * share the same cat:
 *
 *   Mimi.side(pose)     in profile, facing right       platformers
 *   Mimi.back(pose)     from behind                    runners
 *   Mimi.front(pose)    facing the viewer              covers and menus
 *   Mimi.face(pose)     just her head                  icons
 *
 *   Mimi.paint(ctx, figure, { x, y, size, flip, alpha, tint, outline, ow })
 *   Mimi.svg(figure, { x, y, size, flip, tint, outline, ow, id })     → '<g>…</g>'
 *
 * Figures live on a grid where y = 0 is the ground under her feet and y = -100 is the top of
 * her head. `x, y` is where that ground point goes and `size` is how many pixels the 100 units
 * should cover. `tint` maps each '#rrggbb' of the palette to the colour to use (for daylight,
 * fog and so on). `outline` draws a cartoon line of that colour around each layer of the figure.
 *
 * Poses (every field is optional):
 *   side   { t, moving, phase, air, rise, squash, munch, blink, dizzy, stars, shadow }
 *   back   { pose: 'run' | 'air' | 'roll' | 'sit' | 'fly', t, phase, rise, roll, lean, squash, spin }
 *   front  { pose: 'sit' | 'run', t, phase, blink, mouth: 'smile' | 'open' }
 *   face   { turn, blink, dizzy, wide, mouth }
 * `t` is a clock in seconds (breathing, tail), `phase` the stride in radians, `rise` runs from
 * -1 (falling fast) to 1 (shooting up). In the 'fly' pose she grows a pair of wings: `phase` is
 * then the wing beat, and `spin` the angle of her tail, which whirls behind her like a fan.
 */
const Mimi = (() => {
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  const C = {
    cream: '#f6ecdc',       // her coat
    shade: '#dccbbd',       // the coat in shadow: far legs, fur marks
    white: '#fffaf3',       // paws
    seal: '#3d3338',        // mask, ears and tail
    sealHi: '#5d5058',      // fluff catching the light
    smoke: '#93878d',       // the soft edge of the mask, and her socks
    pink: '#cf929e',        // inside the ears, toe beans
    nose: '#211a1e',
    rim: '#191722',         // the dark line around each eye
    iris: '#3d86ea',
    irisHi: '#8fd0ff',
    pupil: '#0b1024',
    glint: '#ffffff',
    lid: '#dccfd2',         // closed eyes, drawn light so they show on the mask
    mouth: '#7a2233',
    tongue: '#f08aa0',
    collar: '#2f62d6',
    collarHi: '#6c98f2',
    tag: '#f7ba2c',
    tagShade: '#c4850f',
    star: '#ffe066',
    wing: '#fdfdff',        // the feathers she grows when she flies
    wingShade: '#c5d9f1',
    shadow: '#05040f',
    line: '#3a2a26',        // the default cartoon outline
  };

  /* ------------------------------------------------------------------ shapes
   * A figure is a list of nodes:
   *   { e: [cx, cy, rx, ry, rotation], fill }                 an ellipse
   *   { d: ['M', x, y, 'L', …, 'Q', …, 'C', …, 'Z'], fill, stroke, w }   a path
   *   { g: [nodes], tf, clip, layer, detail, a }              a group
   * A group's `clip` is a silhouette: it is painted first, then the children only show inside it.
   * A `layer` gets its own outline; a `detail` (eyes, whiskers, a collar) is never outlined. */
  const E = (fill, cx, cy, rx, ry, rot = 0) => ({ e: [cx, cy, rx, ry, rot], fill });
  const D = (fill, x, y, r) => ({ e: [x, y, r, r, 0], fill });
  const S = (stroke, w, d) => ({ d, stroke, w });
  const G = (g, o) => Object.assign({ g }, o);
  const faint = (node, a) => Object.assign(node, { a, detail: true });

  /** Flat [x, y, x, y, …] points, turned to run clockwise so that shapes in a clip add up. */
  function wound(p) {
    let a = 0;
    for (let i = 0, n = p.length; i < n; i += 2) a += p[i] * p[(i + 3) % n] - p[(i + 2) % n] * p[i + 1];
    if (a >= 0) return p;
    const r = [];
    for (let i = p.length - 2; i >= 0; i -= 2) r.push(p[i], p[i + 1]);
    return r;
  }

  /** A straight-edged shape. `soft` rounds its corners: tufts of fur rather than spikes. */
  function P(fill, pts, soft = 0) {
    pts = wound(pts);
    const d = ['M', pts[0], pts[1]];
    for (let i = 2; i < pts.length; i += 2) d.push('L', pts[i], pts[i + 1]);
    d.push('Z');
    return soft ? { d, fill, stroke: fill, w: soft } : { d, fill };
  }

  /** A smooth closed curve through the points. */
  function B(fill, pts) {
    pts = wound(pts);
    const n = pts.length / 2, X = (i) => pts[((i + n) % n) * 2], Y = (i) => pts[((i + n) % n) * 2 + 1];
    const d = ['M', pts[0], pts[1]];
    for (let i = 0; i < n; i++) {
      d.push('C',
        X(i) + (X(i + 1) - X(i - 1)) / 6, Y(i) + (Y(i + 1) - Y(i - 1)) / 6,
        X(i + 1) - (X(i + 2) - X(i)) / 6, Y(i + 1) - (Y(i + 2) - Y(i)) / 6,
        X(i + 1), Y(i + 1));
    }
    d.push('Z');
    return { d, fill };
  }

  /** Mirrors flat points across x = 0. */
  const flipX = (pts) => pts.map((v, i) => (i & 1 ? v : -v));

  /** A plume: discs strung closely along a curve, with a lighter streak where the fluff catches the light. */
  function plume(at, n, radius) {
    const out = [], hi = [];
    for (let i = 0; i <= n; i++) {
      const k = i / n, p = at(k), r = radius(k);
      out.push(D(C.seal, p[0], p[1], r));
      if (k > 0.12 && k < 0.9) hi.push(D(C.sealHi, p[0] - r * 0.24, p[1] - r * 0.3, r * 0.34 * Math.sin((k - 0.12) / 0.78 * Math.PI) ** 0.5));
    }
    out.push(G(hi, { detail: true }));
    return out;
  }

  /** A scallop of fur: the layered tufts of a long coat. */
  const tuft = (x, y, s = 1) => S(C.shade, 1.8 * s, ['M', x - 6 * s, y, 'Q', x - 3 * s, y + 5.5 * s, x, y + 0.8 * s, 'Q', x + 3 * s, y + 5.5 * s, x + 6 * s, y]);
  const bezier = (p0, p1, p2, p3) => (k) => {
    const u = 1 - k, a = u * u * u, b = 3 * u * u * k, c = 3 * u * k * k, d = k * k * k;
    return [a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]];
  };

  /** The gold fish on her collar, hanging from (x, y). */
  function fishTag(x, y, s = 1) {
    return G([
      S(C.tagShade, 1.3 * s, ['M', x, y, 'L', x, y + 3.2 * s]),
      P(C.tag, [x + 2.5 * s, y + 7 * s, x + 7.6 * s, y + 3.4 * s, x + 7.6 * s, y + 10.6 * s], 0.9 * s),
      E(C.tag, x - 0.6 * s, y + 7 * s, 5.4 * s, 3.9 * s),
      E(C.tagShade, x - 3 * s, y + 6.2 * s, 0.85 * s, 0.85 * s),
    ], { detail: true });
  }

  /** Her left wing: white feathers fanned out from the shoulder at the origin. `lift` swings it up. */
  function wing(lift) {
    const feathers = [E(C.wing, -13, -3, 17, 13, 0.2)], marks = [];
    for (const [a, len, wd] of [[0.62, 45, 9.5], [0.33, 56, 10.5], [0.04, 59, 10.5], [-0.26, 51, 10], [-0.55, 39, 9.5]]) {
      const cs = Math.cos(a), sn = Math.sin(a), r = len / 2, d = r + 6;
      feathers.push(E(C.wing, -cs * d, -sn * d, r, wd, a));
      // each feather shades the one below it
      marks.push(E(C.wingShade, -cs * d - sn * wd * 0.9, -sn * d + cs * wd * 0.9, r * 0.92, wd * 0.42, a));
    }
    return G(marks, { clip: feathers, layer: true, tf: ['r', lift] });
  }

  /** A four-pointed star. */
  function star(x, y, r, rot) {
    const pts = [];
    for (let i = 0; i < 8; i++) {
      const a = rot + (i * Math.PI) / 4, rr = i & 1 ? r * 0.38 : r;
      pts.push(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    return P(C.star, pts);
  }

  /* ------------------------------------------------------------------ her head
   * Centred on (0, 0): about 62 across and 54 tall before the ears and cheek fluff.
   * `turn` (0 to 0.5) swings her face towards +x, for a three-quarter view. */
  function head(o = {}) {
    const u = o.turn || 0, fx = u * 28;
    const kx = (s) => (s > 0 ? 1 - u * 0.36 : 1 + u * 0.04);       // the far side of a turned face is squeezed
    const at = (s, d) => fx + s * d * kx(s);
    const far = [], coat = [], mask = [], near = [], tufts = [];

    // ears, pushed back a little when she turns
    const ex = -u * 9;
    for (const s of [-1, 1]) {
      const k = s > 0 ? 1 - u * 0.2 : 1;
      far.push(P(C.seal, [ex + s * 30 * k, -8, ex + s * 26.5 * k, -43, ex + s * 6 * k, -24], 3));
      far.push(P(C.pink, [ex + s * 25 * k, -15, ex + s * 23.8 * k, -33.5, ex + s * 13.5 * k, -24], 1));
      if (s < 0 || u < 0.2) tufts.push(P(C.cream, [ex + s * 24 * k, -13, ex + s * 20 * k, -24.5, ex + s * 16.5 * k, -17.5, ex + s * 13 * k, -24, ex + s * 10 * k, -18], 1));
    }
    // cheek ruffs and a tuft on top
    const ruff = [-25, -5, -41, 2, -33, 6, -41.5, 13, -31, 15, -34, 23, -17, 21];
    far.push(P(C.cream, ruff, 1.6));
    far.push(P(C.cream, flipX(ruff).map((v, i) => (i & 1 ? v : v * (1 - u * 0.12))), 1.6));
    far.push(P(C.cream, [-8, -23, -4.5, -30.5, -1, -26, 2.5, -31.5, 6.5, -23], 1.4));

    coat.push(E(C.cream, 0, 0, 31, 27), D(C.cream, -18.5, 11, 14), D(C.cream, 18.5, 11, 14));

    // the mask: a blaze up the forehead, a patch round each eye, and her muzzle
    for (const s of [-1, 1]) mask.push(E(C.smoke, at(s, 15.5), 0.5, 15.5 * kx(s), 14.5, s * 0.45));
    mask.push(E(C.smoke, fx, -12, 8.5, 17), E(C.smoke, fx, 14, 18, 14.5));
    for (const s of [-1, 1]) mask.push(E(C.seal, at(s, 15), 0, 13 * kx(s), 12.5, s * 0.45));
    mask.push(E(C.seal, fx, -11, 6, 15), E(C.seal, fx, 14.5, 15.5, 12.5));

    // muzzle, nose and mouth
    near.push(E(C.sealHi, at(-1, 5.4), 12.8, 6.8, 5.4), E(C.sealHi, at(1, 5.4), 12.8, 6.8 * kx(1), 5.4));
    if (o.mouth === 'open') near.push(E(C.mouth, fx, 17.2, 4.8, 5.6), E(C.tongue, fx, 19.6, 3, 2.5));
    near.push(P(C.nose, [fx - 3.5, 5.4, fx + 3.5, 5.4, fx, 9.6], 1.7));
    if (o.mouth !== 'open') {
      near.push(S(C.nose, 1.3, ['M', fx, 9.8, 'L', fx, 12.4,
        'Q', fx - 3, 16.2, at(-1, 6.6), 13.8, 'M', fx, 12.4, 'Q', fx + 3 * kx(1), 16.2, at(1, 6.6), 13.8]));
    }

    // eyes: big and blue, shut when she blinks or eats, crossed out when she is dizzy
    for (const s of [-1, 1]) {
      const k = kx(s), x = at(s, 13.8), y = -1.5;
      if (o.dizzy) {
        near.push(S(C.lid, 2.4, ['M', x - 5 * k, y - 5, 'L', x + 5 * k, y + 5, 'M', x + 5 * k, y - 5, 'L', x - 5 * k, y + 5]));
      } else if (o.blink) {
        near.push(S(C.lid, 2.4, ['M', x - 6.5 * k, y, 'Q', x, y + 5.5, x + 6.5 * k, y]));
      } else {
        const wide = o.wide ? 1.18 : 1;
        near.push(E(C.rim, x, y, 9.6 * k, 10.2), E(C.iris, x, y, 8.3 * k, 8.9));
        near.push(E(C.irisHi, x, y + 3.6, 6.2 * k, 4.6));
        near.push(E(C.pupil, x + u * 1.2, y - 0.3, 5 * k * wide, 6.3 * wide));
        near.push(D(C.glint, x + 2.8 * k, y - 3.6, 2.5), D(C.glint, x - 2.6 * k, y + 3.2, 1.15));
      }
    }

    // whiskers
    const w = [];
    for (const s of [-1, 1]) {
      for (const [y0, len, y1] of [[11.2, 25, 5.5], [13.2, 27, 13.6], [15.2, 24, 21.5]]) w.push('M', at(s, 9.5), y0, 'L', at(s, 9.5) + s * len, y1);
    }
    near.push(faint(S(C.glint, 0.9, w), 0.85));

    return [...far, G(mask, { clip: coat }), G(tufts, { detail: true }), G(near, { detail: true })];
  }

  /* ------------------------------------------------------------------ in profile, facing right */
  function side(p = {}) {
    const t = p.t || 0, air = !!p.air, moving = !air && !!p.moving, ph = p.phase || 0;
    const rise = p.rise || 0, sq = p.squash || 0, m = p.munch || 0;
    const bob = moving ? Math.sin(ph * 2) * 3.2 : Math.sin(t * 2.4) * 1.6;
    const by = -45 + bob;

    // tail: a dark plume, held high when she stands and streaming behind when she runs or jumps
    const sway = Math.sin(t * 3.2) * 11.5;
    const p0 = [-42, -48 + bob];
    let p1, p2, p3;
    if (air) { p1 = [-70, -58]; p2 = [-91, -49 + rise * 28]; p3 = [-112, -63 + rise * 46]; }
    else if (moving) { p1 = [-70, -58 + bob]; p2 = [-95, -72 + sway * 0.5]; p3 = [-112, -88 + sway]; }
    else { p1 = [-77, -49]; p2 = [-93 + sway * 0.4, -84]; p3 = [-77 + sway, -116]; }
    const tail = plume(bezier(p0, p1, p2, p3), 16, (k) => 10.5 + 10 * Math.sin(Math.PI * Math.pow(k, 1.25)));

    // legs: short, under all that fur, with a smoky sock and a white paw
    let aNB = 0, aNF = 0, aFB = 0, aFF = 0;
    if (air) {
      const s = rise > 0 ? 1 : 0.65;
      aFB = -0.95 * s; aNB = -0.7 * s; aFF = 1.05 * s; aNF = 0.8 * s;
    } else if (moving) {
      aNF = Math.sin(ph) * 0.75; aFF = Math.sin(ph + 2.4) * 0.75;
      aNB = Math.sin(ph + Math.PI) * 0.75; aFB = Math.sin(ph + Math.PI + 2.4) * 0.75;
    }
    const leg = (x, a, farSide) => {
      const top = -34, len = 25, sn = Math.sin(a), cs = Math.cos(a);
      const fx = x + sn * len, fy = top + cs * len;
      return [
        S(farSide ? C.shade : C.cream, 17, ['M', x, top + bob, 'L', fx, fy]),
        S(farSide ? C.sealHi : C.smoke, 16, ['M', x + sn * len * 0.62, top + cs * len * 0.62, 'L', fx, fy]),
        E(farSide ? C.shade : C.white, fx + 2.6 * cs, fy + 0.5 - 2.6 * sn, 11, 8.5, -a * 0.7),
      ];
    };

    // body: one fluffy outline (rump, barrel, chest ruff, a skirt of belly fur)
    const coat = [E(C.cream, -2, by, 51, 28), D(C.cream, -39, by - 3, 22), D(C.cream, 30, by - 6, 24.5)];
    for (const x of [-35, -19, -2, 14]) coat.push(D(C.cream, x, by + 18.5, 12));
    const fur = [faint(E(C.shade, -6, by + 36, 58, 16), 0.6)];
    for (const [x, y] of [[-36, -9], [-17, -14], [2, -8], [-27, 4], [-8, 6], [22, 2]]) fur.push(tuft(x, by + y));

    // head: dips towards the floor while she eats
    const hx = 42 + m * 12, hy = -72 + bob * 0.6 + m * (26 + Math.sin(t * 26) * 3.7);
    const face = head({ turn: 0.35, blink: p.blink || m > 0.5, dizzy: p.dizzy, wide: air });
    const neck = [
      S(C.collar, 6.5, ['M', hx - 22, hy + 21, 'Q', hx - 6, hy + 32, hx + 13, hy + 26]),
      fishTag(hx - 4, hy + 29.5),
    ];

    const body = [
      G(tail, { layer: true }),
      G([...leg(-30, aFB, true), ...leg(26, aFF, true)], { layer: true }),
      G([G(fur, { clip: coat }), ...leg(-35, aNB), ...leg(21, aNF)], { layer: true }),
      G(neck, { detail: true }),
      G(face, { layer: true, tf: ['t', hx, hy, 'r', m * 0.22] }),
    ];
    if (p.stars) {
      const stars = [];
      for (let i = 0; i < 3; i++) {
        const a = t * 9 + (i * TAU) / 3;
        stars.push(star(hx + 4 + Math.cos(a) * 30, hy - 56 + Math.sin(a) * 9, 8, a));
      }
      body.push(G(stars, { detail: true }));
    }

    const tf = ['s', 1 + sq * 0.5, 1 - sq * 0.5];
    if (air) tf.push('t', 0, -37, 'r', clamp(-rise * 0.67, -0.4, 0.5), 't', 0, 37);
    const fig = [G(body, { tf })];
    if (p.shadow && !air) fig.unshift(faint(E(C.shadow, 0, 3.5, 56, 7.5), 0.28));
    return fig;
  }

  /* ------------------------------------------------------------------ from behind */
  function back(p = {}) {
    const pose = p.pose || 'run', t = p.t || 0, lean = p.lean || 0;
    const earL = (y) => [-28, y + 13, -23.5, y - 13, -7, y + 3];
    const ruffL = (y) => [-21, y - 4, -37, y + 4, -29.5, y + 7.5, -36.5, y + 15, -21, y + 16];
    const backOfHead = (hy) => [
      P(C.seal, earL(hy - 20), 3), P(C.seal, flipX(earL(hy - 20)), 3),
      E(C.cream, 0, hy, 27.5, 22),
      P(C.cream, ruffL(hy), 1.6), P(C.cream, flipX(ruffL(hy)), 1.6),
    ];
    const collar = (y, w = 23) => G([
      S(C.collar, 6.2, ['M', -w, y - 4, 'Q', 0, y + 7, w, y - 4]),
      faint(S(C.collarHi, 1.6, ['M', -w + 3, y - 4.2, 'Q', 0, y + 5, w - 3, y - 4.2]), 0.8),
    ], { detail: true });
    const furMarks = (by) => {
      const f = [];
      for (const [x, y] of [[-20, -10], [20, -10], [-11, 4], [11, 4], [-25, 7], [25, 7]]) f.push(tuft(x, by + y));
      return G(f, { detail: true });
    };

    if (pose === 'roll') {
      // a tumbling ball of fluff: tail, socks and collar slide over it so it reads as rolling forwards
      const r = 35, cy = -r, a0 = p.roll || 0;
      const marks = [];
      for (const [col, off, x, rx, ry] of [[C.seal, 0, -12, 19, 19], [C.collar, 1.5, 0, 40, 5.5], [C.smoke, 2.4, 15, 15, 15], [C.seal, 3.8, 4, 13, 13], [C.smoke, 5.1, -17, 11, 11]]) {
        const a = a0 + off, vis = Math.cos(a);
        if (vis > 0) marks.push(E(col, x, cy - Math.sin(a) * r * 0.85, rx, ry * (0.25 + vis * 0.75)));
      }
      const e = Math.sin(a0) * 9.5;
      return [G([
        G(marks, { clip: [D(C.cream, 0, cy, r)] }),
        E(C.seal, -11.5, cy - r * 0.9 + e, 5.8, 7.8, -0.3), E(C.seal, 11.5, cy - r * 0.9 + e, 5.8, 7.8, 0.3),
      ], { layer: true, tf: ['r', lean] })];
    }

    if (pose === 'sit') {
      const br = Math.sin(t * 2) * 0.8;
      const tail = plume((k) => {
        const flick = Math.sin(t * 3 - k * 2) * 5 * k;
        return [24 + k * 42, -10 - Math.sin(k * 2.4) * 14 - flick];
      }, 10, (k) => 13 - k * 3.5);
      return [
        G(backOfHead(-68.5), { layer: true }),
        G([
          E(C.cream, 0, -31.5 - br, 34, 32.5 + br),
          E(C.cream, -23, -10, 16.5, 11), E(C.cream, 23, -10, 16.5, 11),
          furMarks(-33), collar(-55 - br * 2, 22),
        ], { layer: true }),
        G(tail, { layer: true }),
      ];
    }

    if (pose === 'fly') {
      // on the wing, flying away from us: hind paws trailing, and her tail whirling like a fan
      const ph = p.phase || 0, beat = Math.sin(ph), rise = clamp(p.rise || 0, -1, 1);
      const spin = p.spin === undefined ? t * 22 : p.spin;
      const by = -47 - beat * 2.2, hy = by - 30 - rise * 7;      // climbing lifts her nose, diving drops it
      const paws = [], beans = [];
      for (const s of [-1, 1]) {
        const x = s * 19, y = by + 24 + Math.sin(ph + s * 1.2) * 2.4 + rise * 4;
        paws.push(E(C.smoke, x, y - 8, 9.5, 8.5), E(C.white, x, y, 10.5, 11.5));
        beans.push(E(C.pink, x, y - 2, 4.8, 3.8));               // seen from behind, her toes are below the pad
        for (const dx of [-5.2, 0, 5.2]) beans.push(D(C.pink, x + dx, y + 4.3, 2));
      }
      const lift = beat * 0.42 - 0.04;
      const blade = plume((k) => [Math.sin(k * 2.4) * 3.5, -3 - k * 39], 8, (k) => 7.5 + Math.sin(k * Math.PI) * 5.5);
      const ghost = (behind, a) => G([E(C.seal, 0, -23, 8.5, 21)], { tf: ['r', spin - behind], a, detail: true });
      return [G([
        G(backOfHead(hy), { layer: true }),
        G([wing(lift)], { tf: ['t', -18, by - 12] }),
        G([wing(lift)], { tf: ['t', 18, by - 12, 's', -1, 1] }),
        G([
          E(C.cream, 0, by, 34, 28.5),
          E(C.cream, -24, by + 13, 13, 12), E(C.cream, 24, by + 13, 13, 12),
          furMarks(by - 2), collar(by - 21),
          ...paws, G(beans, { detail: true }),
        ], { layer: true }),
        // the fan: a blur, two fading after-images and the tail itself
        G([
          faint(D(C.seal, 0, 0, 45), 0.12),
          ghost(1.5, 0.14), ghost(0.75, 0.28),
          G(blade, { layer: true, tf: ['r', spin] }),
        ], { tf: ['t', 0, by + 3] }),
      ], { tf: ['r', lean] })];
    }

    const air = pose === 'air', ph = p.phase || 0, rise = p.rise || 0;
    const bob = air ? 0 : Math.abs(Math.sin(ph)) * 6.6;
    const stretch = air ? (rise > 0 ? rise * 13 : rise * 9.5) : -(p.squash || 0) * 7.6;
    const by = -40 - bob - (air ? 5 : 0), hy = by - 38 - stretch * 0.6;

    const far = backOfHead(hy);
    if (air) far.push(E(C.white, -28.5, hy - 2 - stretch, 7.2, 10.5, 0.2), E(C.white, 28.5, hy - 2 - stretch, 7.2, 10.5, -0.2));   // front paws reach out

    // hind paws kick back in turn, and show their toe beans when they are up
    const k1 = air ? 0.7 : Math.max(0, Math.sin(ph)), k2 = air ? 0.7 : Math.max(0, -Math.sin(ph));
    const drop = air ? 9.5 : 0;
    const paws = [], beans = [];
    for (const [x, k] of [[-18, k1], [18, k2]]) {
      const y = -8.5 - k * 15 + drop;
      paws.push(E(C.smoke, x, y - 8, 9.5, 8.5), E(C.white, x, y, 10.5, 9.5 + k * 3));
      if (k < 0.4) continue;
      beans.push(E(C.pink, x, y - 2, 4.8, 3.8));                 // the sole faces us, toes pointing down
      for (const dx of [-5.2, 0, 5.2]) beans.push(D(C.pink, x + dx, y + 4.3, 2));
    }

    // the tail: a big dark plume held high, nearest the camera
    const sway = Math.sin(ph * 0.5) * 11.5 - lean * 85;
    const tail = plume((k) => [
      sway * k * k * 2.2 + Math.sin(k * 2.6 + ph * 0.5) * 3.8,
      by - 2 - k * (air ? 36 : 47),
    ], 9, (k) => 8.5 + Math.sin(k * Math.PI) * 6);

    return [G([
      G(far, { layer: true }),
      G([
        E(C.cream, 0, by, 35, 31 + stretch),
        E(C.cream, -25.5, by + 16, 13.5, 12.5), E(C.cream, 25.5, by + 16, 13.5, 12.5),
        furMarks(by), collar(by - 23 - stretch * 0.8),
        ...paws, G(beans, { detail: true }),
      ], { layer: true }),
      G(tail, { layer: true }),
    ], { tf: ['r', lean] })];
  }

  /* ------------------------------------------------------------------ facing the viewer */
  function front(p = {}) {
    const t = p.t || 0, run = p.pose === 'run', ph = p.phase === undefined ? 1 : p.phase;
    const face = head({ blink: p.blink, dizzy: p.dizzy, wide: run, mouth: p.mouth || (run ? 'open' : 'smile') });
    const frontLeg = (x, y0, y1) => [
      S(C.cream, 17, ['M', x, y0, 'L', x, y1 - 4]),
      E(C.smoke, x, y1 - 9.5, 8.6, 8.2),
      E(C.white, x, y1, 11, 7.6),
      G([S(C.shade, 1.1, ['M', x - 3.6, y1 + 0.5, 'L', x - 3.6, y1 + 5, 'M', x + 3.6, y1 + 0.5, 'L', x + 3.6, y1 + 5])], { detail: true }),
    ];
    const bib = (y) => {
      const f = [];
      for (const [x, dy] of [[-12, 0], [12, 0], [0, 6]]) f.push(tuft(x, y + dy));
      return G(f, { detail: true });
    };
    const collar = (y) => G([
      S(C.collar, 6.5, ['M', -23, y - 4, 'Q', 0, y + 8, 23, y - 4]),
      faint(S(C.collarHi, 1.6, ['M', -20, y - 4, 'Q', 0, y + 6, 20, y - 4]), 0.8),
      fishTag(0, y + 4.5, 1.15),
    ], { detail: true });

    if (run) {
      // bounding towards us: tail flying, one front paw down and one tucked up
      const hop = Math.abs(Math.sin(ph)) * 4, sw = Math.sin(ph);
      const tail = plume(bezier([-14, -46], [-54, -42], [-64, -86], [-46, -112 + sw * 3]), 14, (k) => 10 + 8 * Math.sin(Math.PI * Math.pow(k, 1.2)));
      const by = -45 - hop;
      return [
        G(tail, { layer: true }),
        G([
          E(C.smoke, -25, -13 - hop, 9, 9, 0.3), E(C.white, -27, -6 - hop * 0.5, 10.5, 7.6, 0.3),
          E(C.smoke, 26, -9, 9, 9, -0.25), E(C.white, 28, -3.5, 10.5, 7.6, -0.25),
        ], { layer: true }),
        G([
          E(C.cream, 0, by, 34, 29),
          bib(by - 8),
          ...frontLeg(-13 - sw * 2, by + 6, -5.5 - Math.max(0, sw) * 9),
          ...frontLeg(14 + sw * 2, by + 6, -5.5 - Math.max(0, -sw) * 9 - 7),
          collar(by - 15),
        ], { layer: true }),
        G(face, { layer: true, tf: ['t', 0, by - 43] }),
      ];
    }

    const br = Math.sin(t * 2) * 0.7;
    const tail = plume(bezier([16, -11], [42, 1], [66, -8], [55 + Math.sin(t * 3) * 2.5, -31]), 12, (k) => 11 + 3.5 * Math.sin(Math.PI * k) - 3.5 * k);
    return [
      G(tail, { layer: true }),
      G([
        E(C.cream, 0, -28 - br, 34, 29 + br), D(C.cream, -22.5, -15.5, 17), D(C.cream, 22.5, -15.5, 17),
        E(C.white, -29.5, -5.5, 11.5, 7), E(C.white, 29.5, -5.5, 11.5, 7),
        bib(-37),
        ...frontLeg(-11.5, -36, -6), ...frontLeg(11.5, -36, -6),
        collar(-41.5 - br),
      ], { layer: true }),
      G(face, { layer: true, tf: ['t', 0, -70 - br] }),
    ];
  }

  /** Just her head, centred on the origin: it spans about 84 across, from -45 (ear tips) to 28 (chin). */
  const face = (p = {}) => [G(head(p), { layer: true })];

  /* ------------------------------------------------------------------ painting on a canvas */
  function trace(ctx, n) {
    if (n.e) {
      const e = n.e;
      ctx.moveTo(e[0] + Math.cos(e[4]) * e[2], e[1] + Math.sin(e[4]) * e[2]);
      ctx.ellipse(e[0], e[1], e[2], e[3], e[4], 0, TAU);
      return;
    }
    const d = n.d;
    for (let i = 0; i < d.length;) {
      switch (d[i]) {
        case 'M': ctx.moveTo(d[i + 1], d[i + 2]); i += 3; break;
        case 'L': ctx.lineTo(d[i + 1], d[i + 2]); i += 3; break;
        case 'Q': ctx.quadraticCurveTo(d[i + 1], d[i + 2], d[i + 3], d[i + 4]); i += 5; break;
        case 'C': ctx.bezierCurveTo(d[i + 1], d[i + 2], d[i + 3], d[i + 4], d[i + 5], d[i + 6]); i += 7; break;
        default: ctx.closePath(); i += 1;
      }
    }
  }

  function transform(ctx, tf) {
    for (let i = 0; i < tf.length;) {
      if (tf[i] === 't') { ctx.translate(tf[i + 1], tf[i + 2]); i += 3; }
      else if (tf[i] === 'r') { ctx.rotate(tf[i + 1]); i += 2; }
      else { ctx.scale(tf[i + 1], tf[i + 2]); i += 3; }
    }
  }

  function paintNodes(ctx, nodes, st) {
    for (const n of nodes) {
      if (st.lining && n.detail) continue;
      if (n.g) {
        const wrap = n.tf || n.a !== undefined;
        if (wrap) { ctx.save(); if (n.tf) transform(ctx, n.tf); if (n.a !== undefined) ctx.globalAlpha *= n.a; }
        for (let pass = n.layer && st.outline && !st.lining ? 0 : 1; pass < 2; pass++) {
          if (!pass) st.lining = true;
          if (!n.clip) paintNodes(ctx, n.g, st);
          else {
            paintNodes(ctx, n.clip, st);
            if (!st.lining) {
              ctx.save();
              ctx.beginPath();
              for (const s of n.clip) trace(ctx, s);
              ctx.clip();
              paintNodes(ctx, n.g, st);
              ctx.restore();
            }
          }
          if (!pass) st.lining = false;
        }
        if (wrap) ctx.restore();
        continue;
      }
      const alpha = n.a === undefined ? 0 : ctx.globalAlpha;
      if (alpha) ctx.globalAlpha = alpha * n.a;
      ctx.beginPath();
      if (st.lining) {
        ctx.fillStyle = ctx.strokeStyle = st.outline;
        if (n.e) { const e = n.e; ctx.ellipse(e[0], e[1], e[2] + st.ow, e[3] + st.ow, e[4], 0, TAU); ctx.fill(); }
        else {
          trace(ctx, n);
          if (n.fill) ctx.fill();
          ctx.lineWidth = (n.stroke ? n.w : 0) + st.ow * 2; ctx.stroke();
        }
      } else {
        trace(ctx, n);
        if (n.fill) { ctx.fillStyle = st.tint ? st.tint(n.fill) : n.fill; ctx.fill(); }
        if (n.stroke) { ctx.strokeStyle = st.tint ? st.tint(n.stroke) : n.stroke; ctx.lineWidth = n.w; ctx.stroke(); }
      }
      if (alpha) ctx.globalAlpha = alpha;
    }
  }

  /** Paints a figure with its ground point at (x, y), `size` pixels tall. */
  function paint(ctx, figure, o = {}) {
    const s = (o.size || 100) / 100;
    ctx.save();
    ctx.translate(o.x || 0, o.y || 0);
    ctx.scale(o.flip ? -s : s, s);
    if (o.alpha !== undefined && o.alpha < 1) ctx.globalAlpha *= o.alpha;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    paintNodes(ctx, figure, { tint: o.tint, outline: o.outline ? (o.tint ? o.tint(o.outline) : o.outline) : null, ow: o.ow || 3, lining: false });
    ctx.restore();
  }

  /* ------------------------------------------------------------------ writing SVG */
  const num = (v) => String(Math.round(v * 100) / 100);

  function pathData(d) {
    let s = '';
    for (const v of d) s += typeof v === 'string' ? v : num(v) + ' ';
    return s.trim();
  }

  function svgTransform(tf) {
    let s = '';
    for (let i = 0; i < tf.length;) {
      if (tf[i] === 't') { s += `translate(${num(tf[i + 1])} ${num(tf[i + 2])}) `; i += 3; }
      else if (tf[i] === 'r') { s += `rotate(${num(tf[i + 1] * 360 / TAU)}) `; i += 2; }
      else { s += `scale(${num(tf[i + 1])} ${num(tf[i + 2])}) `; i += 3; }
    }
    return s.trim();
  }

  function svgShape(n, st, bare) {
    const lining = st.lining && !bare, col = (c) => (st.tint ? st.tint(c) : c);
    const a = n.a === undefined || bare ? '' : ` opacity="${num(n.a)}"`;
    if (n.e) {
      const e = n.e, grow = lining ? st.ow : 0;
      const rot = e[4] ? ` transform="rotate(${num(e[4] * 360 / TAU)} ${num(e[0])} ${num(e[1])})"` : '';
      return `<ellipse cx="${num(e[0])}" cy="${num(e[1])}" rx="${num(e[2] + grow)}" ry="${num(e[3] + grow)}"${rot} fill="${lining ? st.outline : col(n.fill)}"${a}/>`;
    }
    const fill = n.fill ? (lining ? st.outline : col(n.fill)) : 'none';
    const w = lining ? (n.stroke ? n.w : 0) + st.ow * 2 : n.stroke ? n.w : 0;
    const stroke = w ? ` stroke="${lining ? st.outline : col(n.stroke)}" stroke-width="${num(w)}"` : '';
    return `<path d="${pathData(n.d)}" fill="${fill}"${stroke}${a}/>`;
  }

  function svgNodes(nodes, st) {
    let s = '';
    for (const n of nodes) {
      if (st.lining && n.detail) continue;
      if (!n.g) { s += svgShape(n, st); continue; }
      let inner = '';
      for (let pass = n.layer && st.outline && !st.lining ? 0 : 1; pass < 2; pass++) {
        if (!pass) st.lining = true;
        if (!n.clip) inner += svgNodes(n.g, st);
        else {
          inner += svgNodes(n.clip, st);
          if (!st.lining) {
            const id = `${st.id}-clip${st.n++}`;
            inner += `<clipPath id="${id}">${n.clip.map((c) => svgShape(c, st, true)).join('')}</clipPath>`;
            inner += `<g clip-path="url(#${id})">${svgNodes(n.g, st)}</g>`;
          }
        }
        if (!pass) st.lining = false;
      }
      const tf = n.tf && n.tf.length ? ` transform="${svgTransform(n.tf)}"` : '';
      const a = n.a === undefined ? '' : ` opacity="${num(n.a)}"`;
      s += tf || a ? `<g${tf}${a}>${inner}</g>` : inner;
    }
    return s;
  }

  /** The same figure as SVG markup: one <g>, ready to drop into an <svg> or a <symbol>. */
  function svg(figure, o = {}) {
    const s = (o.size || 100) / 100;
    const st = { tint: o.tint, outline: o.outline ? (o.tint ? o.tint(o.outline) : o.outline) : null, ow: o.ow || 3, lining: false, id: o.id || 'mimi', n: 0 };
    const a = o.alpha !== undefined && o.alpha < 1 ? ` opacity="${num(o.alpha)}"` : '';
    return `<g transform="translate(${num(o.x || 0)} ${num(o.y || 0)}) scale(${num(o.flip ? -s : s)} ${num(s)})" stroke-linecap="round" stroke-linejoin="round"${a}>${svgNodes(figure, st)}</g>`;
  }

  return { name: 'Mimi', colors: C, side, back, front, face, paint, svg };
})();

if (typeof module !== 'undefined') module.exports = Mimi;
