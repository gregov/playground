'use strict';
/* Perigee: the stock designs in the assembly hall. Each part: [part, parent index, node, vertical offset]. */

const STOCK = [
  { name: 'Skylark', note: 'A first hop to the edge of space and back.', parts: [
    ['capsule', -1], ['chute', 0, 'top'], ['shield', 0, 'bottom'], ['dec', 2, 'bottom'],
    ['tank2', 3, 'bottom'], ['tank1', 4, 'bottom'], ['cricket', 5, 'bottom'],
    ['fins', 5, 'left'], ['fins', 5, 'right'],
  ] },
  { name: 'Kestrel I', note: 'One pilot to orbit and home again. Boosters, core, upper stage.', parts: [
    ['capsule', -1], ['chute', 0, 'top'], ['shield', 0, 'bottom'], ['dec', 2, 'bottom'],
    ['tank2', 3, 'bottom'], ['wren', 4, 'bottom'], ['dec', 5, 'bottom'],
    ['tank2', 6, 'bottom'], ['tank2', 7, 'bottom'], ['cricket', 8, 'bottom'],
    ['raddec', 8, 'left'], ['raddec', 8, 'right'], ['kick', 10, 'left'], ['kick', 11, 'right'],
    ['fins', 12, 'left', -2.6], ['fins', 13, 'right', -2.6],
  ] },
  { name: 'Lark probe', note: 'An uncrewed satellite on a small launcher: antenna, panels, batteries.', parts: [
    ['probe', -1], ['battery', 0, 'bottom'], ['antenna', 0, 'left'], ['panel', 1, 'left'], ['panel', 1, 'right'],
    ['dec', 1, 'bottom'], ['tank2', 5, 'bottom'], ['wren', 6, 'bottom'], ['dec', 7, 'bottom'],
    ['tank2', 8, 'bottom'], ['tank2', 9, 'bottom'], ['cricket', 10, 'bottom'], ['fins', 10, 'left', -1.1], ['fins', 10, 'right', -1.1],
    ['cone', 0, 'top'],
  ] },
];

// a design (tuples, or parts saved from the assembly hall) as fresh parts, laid out
function buildParts(spec) {
  const parts = spec.map((x) => {
    const [id, parent, node, off] = Array.isArray(x) ? x : [x.id, x.parent, x.node, x.off];
    const p = newPart(id);
    p.parent = parent; p.node = node || null;
    if (off) p.off = off;
    return p;
  });
  // mirrored pairs: side parts added together on both sides of the same or of twin parents
  parts.forEach((p, i) => {
    if (p.node !== 'left') return;
    const j = parts.findIndex((q, k) => k > i && q.id === p.id && q.node === 'right' && (q.off || 0) === (p.off || 0) &&
      (q.parent === p.parent || parts[q.parent].twin === p.parent));
    if (j >= 0) { p.twin = j; parts[j].twin = i; }
  });
  parts.forEach((p, i) => {
    if (p.twin != null || p.parent < 0) return;
    const pt = parts[p.parent].twin;
    if (pt == null) return;
    const j = parts.findIndex((q, k) => k !== i && q.id === p.id && q.parent === pt && q.node === p.node && q.twin == null);
    if (j >= 0) { p.twin = j; parts[j].twin = i; }
  });
  layout(parts);
  return parts;
}

const saveSpec = (parts) => parts.map((p) => {
  const o = { id: p.id, parent: p.parent, node: p.node };
  if (p.off) o.off = p.off;
  return o;
});
