/* The laboratories' projects as a tree: each in a column by how many others have to be understood before it, and in
 * its column level with what it follows, as far as the room allows; and what finishing each one opens up. Pure: the
 * Research tab draws it (ui/base.ts), and the archive lists what a finding opened. */

import type { AirWeaponId, CraftKind, FacilityKind, ItemKind } from '../state/types.ts';
import { PROJECTS, type ProjectDef, ITEMS } from '../engine/tech.ts';
import { FACILITIES } from '../engine/base.ts';
import { AIR_WEAPONS, CRAFT } from '../engine/fleet.ts';
import { ALL_KINDS, GEAR } from '../engine/items.ts';

/** A project's box, in pixels: its card on the left (shown at half the size it was imported at, 115 × 84), its name
 *  and how it stands beside it. And the room between boxes. */
export const NODE_W = 226;
export const NODE_H = 52;
export const GAP_X = 40;
export const GAP_Y = 10;

export interface TreeNode { id: string; col: number; x: number; y: number }
export interface TreeEdge { from: string; to: string; path: string }
export interface Tree { nodes: TreeNode[]; edges: TreeEdge[]; width: number; height: number }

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

/** Lays the projects out left to right. Within a column they are put in the order of the projects they follow (and,
 *  for the first column, of those that follow them), then each is moved down level with what it follows, if there
 *  is room. */
export function layout(projects: readonly ProjectDef[] = PROJECTS): Tree {
  const depth = depths(projects);
  const cols = Math.max(0, ...depth.values()) + 1;
  const columns: string[][] = Array.from({ length: cols }, () => []);
  for (const p of projects) columns[depth.get(p.id)!]!.push(p.id);
  const after = new Map(projects.map((p) => [p.id, p.after.filter((a) => depth.has(a))]));
  const before = new Map(projects.map((p) => [p.id, projects.filter((q) => q.after.includes(p.id)).map((q) => q.id)]));
  const rank = (): Map<string, number> => new Map(columns.flatMap((col) => col.map((id, n): [string, number] => [id, n])));
  const centre = (ids: string[], at: Map<string, number>, own: number): number =>
    (ids.length ? ids.reduce((sum, id) => sum + at.get(id)!, 0) / ids.length : own);
  const sweep = (from: number, to: number, step: 1 | -1, by: Map<string, string[]>): void => {
    for (let c = from; c !== to; c += step) {
      const at = rank();
      columns[c]!.sort((a, b) => centre(by.get(a)!, at, at.get(a)!) - centre(by.get(b)!, at, at.get(b)!));
    }
  };
  // forward, back for the first column, and forward again
  sweep(1, cols, 1, after);
  sweep(0, -1, -1, before);
  sweep(1, cols, 1, after);

  const y = new Map<string, number>();
  const nodes: TreeNode[] = [];
  columns.forEach((col, c) => {
    let next = 0;
    for (const id of col) {
      const parents = after.get(id)!;
      const wanted = parents.length ? parents.reduce((sum, p) => sum + y.get(p)!, 0) / parents.length : 0;
      const top = Math.max(next, Math.round(wanted));
      y.set(id, top);
      nodes.push({ id, col: c, x: c * (NODE_W + GAP_X), y: top });
      next = top + NODE_H + GAP_Y;
    }
  });
  const at = new Map(nodes.map((n) => [n.id, n]));
  const edges: TreeEdge[] = projects.flatMap((p) => after.get(p.id)!.map((a) => {
    const from = at.get(a)!;
    const to = at.get(p.id)!;
    const x1 = from.x + NODE_W;
    const y1 = from.y + NODE_H / 2;
    const x2 = to.x;
    const y2 = to.y + NODE_H / 2;
    const bend = (x2 - x1) / 2;
    return { from: a, to: p.id, path: `M${x1} ${y1}C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}` };
  }));
  return {
    nodes, edges,
    width: cols * NODE_W + (cols - 1) * GAP_X,
    height: Math.max(0, ...nodes.map((n) => n.y + NODE_H)),
  };
}

/** What finishing a project opens up, by name: other projects, things the workshop can make, gear operatives can be
 *  sent out with, rooms, aircraft and their weapons. Each named once. */
export function opens(id: string): { projects: string[]; things: string[] } {
  const things = [
    ...ITEMS.filter((i) => i.after === id).map((i) => i.name),
    ...ALL_KINDS.filter((k: ItemKind) => GEAR[k].after === id).map((k) => GEAR[k].name),
    ...(Object.keys(FACILITIES) as FacilityKind[]).filter((k) => FACILITIES[k].after === id).map((k) => FACILITIES[k].name),
    ...(Object.keys(CRAFT) as CraftKind[]).filter((k) => CRAFT[k].after === id).map((k) => CRAFT[k].name),
    ...(Object.keys(AIR_WEAPONS) as AirWeaponId[]).filter((k) => AIR_WEAPONS[k].after === id).map((k) => AIR_WEAPONS[k].name),
  ];
  return {
    projects: PROJECTS.filter((p) => p.after.includes(id)).map((p) => p.name),
    things: [...new Set(things)],
  };
}
