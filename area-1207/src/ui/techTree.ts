/* The laboratories' projects as a tree: each in a column by how many others have to be understood before it, and in a
 * band with the line of inquiry it belongs to (what was brought home, or what was built on), so that most of what
 * leads to a project sits on its own row, a straight line away. What it also needs from another band is named on its
 * box rather than drawn, and drawn only when the project is looked at. And what finishing each one opens up. Pure: the
 * Research tab draws it (ui/base.ts), and the archive lists what a finding opened. */

import { PROJECTS, type ProjectDef, opensUp } from '../engine/tech.ts';

/** A project's box, in pixels: its card on the left (shown at half the size it was imported at, 115 × 84), its name
 *  and how it stands beside it. The room between boxes, and the line a band's name takes above it. */
export const NODE_W = 244;
export const NODE_H = 52;
export const GAP_X = 32;
export const GAP_Y = 8;
export const BAND_HEAD = 20;

/** The lines of inquiry, top to bottom, by the projects that start them. A project is in the band of the first project
 *  it follows, back to one that follows nothing; one that starts a line not named here has a band of its own. */
export const BANDS: readonly { name: string; roots: readonly string[] }[] = [
  { name: 'Arms and kit', roots: ['beam', 'needler', 'sensor'] },
  { name: 'Their craft', roots: ['alloy'] },
  { name: 'Skitters', roots: ['skitter'] },
  { name: 'Warders', roots: ['warder'] },
  { name: 'Drifters', roots: ['drifter'] },
];

export interface TreeNode {
  id: string;
  col: number;
  band: number;
  x: number;
  y: number;
  /** What it follows from another band: named on its box, not drawn. */
  also: string[];
  /** The projects whose chain it is in: those it leads to, those that lead to it, and itself. */
  chain: string[];
}
export interface TreeEdge {
  from: string;
  to: string;
  path: string;
  /** From another band: drawn only while the chain it is in is looked at. */
  cross: boolean;
  /** The projects whose chain it is on. */
  chain: string[];
}
export interface TreeBand { name: string; y: number; height: number }
export interface Tree { nodes: TreeNode[]; edges: TreeEdge[]; bands: TreeBand[]; width: number; height: number }

/** How many projects have to be finished, one after the other, before this one can be started. */
function depths(projects: readonly ProjectDef[]): Map<string, number> {
  const byId = new Map(projects.map((p) => [p.id, p]));
  const depth = new Map<string, number>();
  const of = (id: string, seen: Set<string> = new Set()): number => {
    if (depth.has(id)) return depth.get(id)!;
    if (seen.has(id)) return 0; // a loop would be a mistake in the list; it is not followed round
    seen.add(id);
    const after = byId.get(id)?.after.filter((a) => byId.has(a)) ?? [];
    const d = after.length ? 1 + Math.max(...after.map((a) => of(a, seen))) : 0;
    depth.set(id, d);
    return d;
  };
  for (const p of projects) of(p.id);
  return depth;
}

/** Everything reached from a project by following `next`, the project itself left out. */
function reached(id: string, next: Map<string, string[]>): Set<string> {
  const seen = new Set<string>();
  const go = (at: string): void => {
    for (const n of next.get(at) ?? []) if (!seen.has(n)) { seen.add(n); go(n); }
  };
  go(id);
  return seen;
}

/** Lays the projects out: left to right by depth, top to bottom by band. In a band, a project goes on the row of what
 *  it follows if that is free, from the first column after it to its own, or on the next row down that is; what
 *  follows it then, the longest line first, so that the main line of a band runs straight. */
export function layout(projects: readonly ProjectDef[] = PROJECTS): Tree {
  const ids = new Set(projects.map((p) => p.id));
  const depth = depths(projects);
  const after = new Map(projects.map((p) => [p.id, p.after.filter((a) => ids.has(a))]));
  const before = new Map(projects.map((p) => [p.id, projects.filter((q) => after.get(q.id)!.includes(p.id)).map((q) => q.id)]));
  const primary = (id: string): string | undefined => after.get(id)![0];
  const rootOf = (id: string, seen: Set<string> = new Set()): string => {
    const up = primary(id);
    if (up === undefined || seen.has(up)) return id;
    seen.add(id);
    return rootOf(up, seen);
  };

  // the bands, in the order given, then one for each line nobody named
  const bands = BANDS.map((b) => ({ name: b.name, roots: b.roots.filter((r) => ids.has(r)) })).filter((b) => b.roots.length);
  const bandOfRoot = new Map(bands.flatMap((b, n) => b.roots.map((r): [string, number] => [r, n])));
  for (const p of projects) {
    const root = rootOf(p.id);
    if (!bandOfRoot.has(root)) {
      bandOfRoot.set(root, bands.length);
      bands.push({ name: projects.find((q) => q.id === root)!.name, roots: [root] });
    }
  }
  const band = new Map(projects.map((p) => [p.id, bandOfRoot.get(rootOf(p.id))!]));

  // what follows each project in its own band, through the first thing it follows; the longest line first
  const children = new Map(projects.map((p) => [p.id, before.get(p.id)!.filter((c) => primary(c) === p.id && band.get(c) === band.get(p.id))]));
  const size = (id: string): number => 1 + children.get(id)!.reduce((sum, c) => sum + size(c), 0);
  for (const list of children.values()) list.sort((a, b) => size(b) - size(a));

  const row = new Map<string, number>();
  const rows: number[] = [];
  bands.forEach((b, n) => {
    const taken = new Map<number, Set<number>>(); // column → rows taken in this band
    const free = (r: number, from: number, to: number): boolean => {
      for (let c = from; c <= to; c++) if (taken.get(c)?.has(r)) return false;
      return true;
    };
    const place = (id: string, least: number): void => {
      const col = depth.get(id)!;
      const up = primary(id);
      const from = up !== undefined && band.get(up) === n ? depth.get(up)! + 1 : col;
      let r = least;
      while (!free(r, from, col)) r++;
      // the row is kept from the column after what it follows to its own, so that the line to it runs clear
      for (let c = from; c <= col; c++) {
        if (!taken.has(c)) taken.set(c, new Set());
        taken.get(c)!.add(r);
      }
      row.set(id, r);
      for (const c of children.get(id)!) place(c, r);
    };
    for (const root of b.roots) place(root, 0);
    // anything left in the band (following a loop in the list) goes below
    for (const p of projects) if (band.get(p.id) === n && !row.has(p.id)) place(p.id, 0);
    rows.push(Math.max(0, ...[...taken.values()].flatMap((s) => [...s])) + 1);
  });

  const pitch = NODE_H + GAP_Y;
  const bandTop: number[] = [];
  let top = 0;
  for (const r of rows) {
    bandTop.push(top);
    top += BAND_HEAD + r * pitch;
  }
  const cols = Math.max(0, ...depth.values()) + 1;

  // each project's chain: what it leads to and what leads to it
  const up = new Map(projects.map((p) => [p.id, reached(p.id, after)]));
  const down = new Map(projects.map((p) => [p.id, reached(p.id, before)]));
  const chainOf = (id: string): string[] => [id, ...up.get(id)!, ...down.get(id)!];

  const nodes: TreeNode[] = projects.map((p) => {
    const b = band.get(p.id)!;
    const col = depth.get(p.id)!;
    return {
      id: p.id, col, band: b,
      x: col * (NODE_W + GAP_X),
      y: bandTop[b]! + BAND_HEAD + row.get(p.id)! * pitch,
      also: after.get(p.id)!.filter((a) => band.get(a) !== b),
      chain: chainOf(p.id),
    };
  });
  const at = new Map(nodes.map((n) => [n.id, n]));

  /** Whether a straight line along a row, between two columns (not counting them), crosses no box. */
  const clear = (y: number, fromCol: number, toCol: number): boolean =>
    !nodes.some((n) => n.col > fromCol && n.col < toCol && n.y === y);
  const edges: TreeEdge[] = projects.flatMap((p) => after.get(p.id)!.map((a) => {
    const from = at.get(a)!;
    const to = at.get(p.id)!;
    const x1 = from.x + NODE_W;
    const y1 = from.y + NODE_H / 2;
    const x2 = to.x;
    const y2 = to.y + NODE_H / 2;
    // it turns in the gap after what it follows and runs along the row of the project, or, if that row is in the way,
    // runs along the row of what it follows and turns in the gap before the project
    const turn = clear(to.y, from.col, to.col) || !clear(from.y, from.col, to.col) ? x1 : x2 - GAP_X;
    const bend = GAP_X / 2;
    const path = y1 === y2 ? `M${x1} ${y1}H${x2}`
      : `M${x1} ${y1}H${turn}C${turn + bend} ${y1} ${turn + bend} ${y2} ${turn + GAP_X} ${y2}H${x2}`;
    // the line is on a chain if it leads to the project looked at, or away from it
    const chain = [...new Set([p.id, ...down.get(p.id)!, a, ...up.get(a)!])];
    return { from: a, to: p.id, path, cross: from.band !== to.band, chain };
  }));

  return {
    nodes, edges,
    bands: bands.map((b, n) => ({ name: b.name, y: bandTop[n]!, height: BAND_HEAD + rows[n]! * pitch })),
    width: cols * NODE_W + (cols - 1) * GAP_X,
    height: top - GAP_Y,
  };
}

/** What finishing a project opens up, by name: other projects, things the workshop can make, gear operatives can be
 *  sent out with, rooms, aircraft and their weapons. Each named once. */
export function opens(id: string): { projects: string[]; things: string[] } {
  const { items, gear, rooms } = opensUp(id);
  return {
    projects: PROJECTS.filter((p) => p.after.includes(id)).map((p) => p.name),
    things: [...new Set([...items, ...gear, ...rooms])],
  };
}
