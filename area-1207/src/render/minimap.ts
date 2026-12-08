/* The small map in the corner: two pixels per cell, seen straight from above.
 * The page turns it by 45° and flattens it, so that it lines up with the main view. */

import type { Mission } from '../state/types.ts';
import { idx } from '../engine/grid.ts';
import type { Sight } from '../engine/los.ts';
import { F, O } from '../engine/tiles.ts';
import { ACCENTS, accentEdge, accentOf } from './sprites.ts';

const CELL = 2;

const FLOOR_COLORS: Record<number, string> = {
  [F.Grass]: '#2f6b33',
  [F.Meadow]: '#3a7a35',
  [F.Crop]: '#a88c36',
  [F.Dirt]: '#7b6347',
  [F.Wood]: '#8c6239',
  [F.Stone]: '#7f8288',
  [F.Hull]: '#3fb7a4',
  [F.Roof]: '#8e4234',
  [F.HullRoof]: '#4a8fa0',
  [F.Scorch]: '#2b2723',
  [F.Pad]: '#d7b233',
};

const OBJECT_COLORS: Record<number, string> = {
  [O.Tree]: '#1f4a26',
  [O.Pine]: '#1d4a35',
  [O.Rock]: '#8b8e93',
  [O.Earth]: '#6a543b',
  [O.Core]: '#ffd27a',
  [O.Debris]: '#4a6379',
};

export function drawMinimap(canvas: HTMLCanvasElement, mission: Mission, sight: Sight, topLevel: number): void {
  const { map } = mission;
  if (canvas.width !== map.w * CELL) canvas.width = map.w * CELL;
  if (canvas.height !== map.h * CELL) canvas.height = map.h * CELL;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#121c18';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (let y = 0; y < map.h; y++) {
    for (let x = 0; x < map.w; x++) {
      // the highest level on show that has something known in this column
      for (let z = Math.min(topLevel, map.levels - 1); z >= 0; z--) {
        const i = idx(map, x, y, z);
        if ((map.explored[i]! & 1) === 0 || map.floor[i] === F.None) continue;
        ctx.fillStyle = OBJECT_COLORS[map.obj[i]!] ?? FLOOR_COLORS[map.floor[i]!] ?? '#000';
        ctx.globalAlpha = (sight.visible[i]! & 1) !== 0 ? 1 : 0.45;
        ctx.fillRect(x * CELL, y * CELL, CELL, CELL);
        break;
      }
    }
  }
  ctx.globalAlpha = 1;
  for (const unit of mission.units) {
    if (unit.health <= 0 || unit.stun >= unit.health || unit.faction !== 'squad') continue;
    if (unit.id === mission.selectedId) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(unit.x * CELL - 1, unit.y * CELL - 1, CELL + 2, CELL + 2);
    }
    const accent = ACCENTS[accentOf(unit) % ACCENTS.length]!;
    // a colour too dark to see on the map gets a light edge round it
    if (accentEdge(accent) && unit.id !== mission.selectedId) {
      ctx.fillStyle = '#9aa8a1';
      ctx.fillRect(unit.x * CELL - 0.5, unit.y * CELL - 0.5, CELL + 1, CELL + 1);
    }
    ctx.fillStyle = accent;
    ctx.fillRect(unit.x * CELL, unit.y * CELL, CELL, CELL);
  }
}

/** The map screen: one level of the site, large, seen from above. The squad in its colours, hostiles in
 *  view in red, the fallen as white crosses, smoke grey, fire orange, things lying about as small dots. */
export function drawSiteMap(
  canvas: HTMLCanvasElement, mission: Mission, sight: Sight, level: number, spotted: ReadonlySet<number>, cell = 6,
): void {
  const { map } = mission;
  if (canvas.width !== map.w * cell) canvas.width = map.w * cell;
  if (canvas.height !== map.h * cell) canvas.height = map.h * cell;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0a100e';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (let y = 0; y < map.h; y++) {
    for (let x = 0; x < map.w; x++) {
      const i = idx(map, x, y, level);
      if ((map.explored[i]! & 1) === 0 || map.floor[i] === F.None) continue;
      ctx.globalAlpha = (sight.visible[i]! & 1) !== 0 ? 1 : 0.5;
      ctx.fillStyle = OBJECT_COLORS[map.obj[i]!] ?? FLOOR_COLORS[map.floor[i]!] ?? '#000';
      ctx.fillRect(x * cell, y * cell, cell, cell);
      if (map.wallN[i]) {
        ctx.fillStyle = '#c9d0d6';
        ctx.fillRect(x * cell, y * cell, cell, 1);
      }
      if (map.wallW[i]) {
        ctx.fillStyle = '#c9d0d6';
        ctx.fillRect(x * cell, y * cell, 1, cell);
      }
      if (map.fire[i]) {
        ctx.fillStyle = '#ff7a2a';
        ctx.fillRect(x * cell + 1, y * cell + 1, cell - 2, cell - 2);
      } else if (map.smoke[i]) {
        ctx.fillStyle = `rgba(200,205,210,${Math.min(0.8, map.smoke[i]! * 0.2)})`;
        ctx.fillRect(x * cell, y * cell, cell, cell);
      }
    }
  }
  ctx.globalAlpha = 1;
  const mid = cell / 2;
  for (const g of mission.items) {
    if (g.z !== level || (map.explored[idx(map, g.x, g.y, g.z)]! & 1) === 0) continue;
    if (g.item.kind === 'body') {
      ctx.strokeStyle = '#f2f2f2';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(g.x * cell + 1, g.y * cell + 1);
      ctx.lineTo(g.x * cell + cell - 1, g.y * cell + cell - 1);
      ctx.moveTo(g.x * cell + cell - 1, g.y * cell + 1);
      ctx.lineTo(g.x * cell + 1, g.y * cell + cell - 1);
      ctx.stroke();
    } else {
      ctx.fillStyle = '#ffe066';
      ctx.fillRect(g.x * cell + mid - 1, g.y * cell + mid - 1, 2, 2);
    }
  }
  // what the orders found, on every level: boxed where it is, and on the levels above and below, dashed, with an
  // arrow pointing up or down to it
  for (const objective of mission.objectives) {
    if (!objective.at) continue;
    const { x, y, z } = objective.at;
    const there = z === level;
    ctx.save();
    ctx.strokeStyle = '#ffb23f';
    ctx.fillStyle = '#ffb23f';
    ctx.lineWidth = 2;
    ctx.globalAlpha = there ? 1 : 0.65;
    if (!there) ctx.setLineDash([3, 3]);
    ctx.strokeRect(x * cell - cell, y * cell - cell, cell * 3, cell * 3);
    ctx.setLineDash([]);
    ctx.font = `${Math.max(9, Math.round(cell * 0.8))}px ui-monospace, monospace`;
    ctx.textBaseline = 'middle';
    const name = objective.id === 'core' ? 'power source' : 'craft';
    const text = there ? name : `${name} ${z > level ? '▲' : '▼'}`;
    // beside the box, to the right, or to the left if there is no room
    const right = x * cell + cell * 2 + 3 + ctx.measureText(text).width <= canvas.width;
    ctx.textAlign = right ? 'left' : 'right';
    ctx.fillText(text, right ? x * cell + cell * 2 + 3 : x * cell - cell - 3, y * cell + mid);
    ctx.restore();
  }
  for (const unit of mission.units) {
    if (unit.z !== level || unit.health <= 0 || unit.stun >= unit.health) continue;
    if (unit.faction !== 'squad' && !spotted.has(unit.id)) continue;
    const accent = unit.faction === 'squad' ? ACCENTS[accentOf(unit) % ACCENTS.length]! : unit.faction === 'civilian' ? '#e8e2c8' : '#ff4b3a';
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(unit.x * cell + mid, unit.y * cell + mid, mid, 0, Math.PI * 2);
    ctx.fill();
    if (accentEdge(accent) && unit.id !== mission.selectedId) {
      ctx.strokeStyle = '#9aa8a1';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    if (unit.id === mission.selectedId) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }
}
