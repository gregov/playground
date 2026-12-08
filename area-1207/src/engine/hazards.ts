/* Smoke and fire, cell by cell. Smoke has a thickness: thick enough, and nobody sees through it (see
 * los.ts); it chokes whoever stands in it, and every round it thins out and drifts a little into the
 * open cells around. A fire has a number of turns to burn: it hurts whoever is in it, it makes smoke,
 * it spreads now and then to anything next to it that burns (standing crops, floorboards, bushes, hay,
 * crates, trees), and when it goes out it leaves the ground scorched and what burnt gone. */

import type { MapState } from '../state/types.ts';
import type { Battle, GameEvent } from './actions.ts';
import { look } from './actions.ts';
import { edgeWall, idx, inBounds } from './grid.ts';
import { F, FLOORS, OBJECTS, WALLS } from './tiles.ts';

export function addSmoke(map: MapState, i: number, thickness: number): void {
  if (thickness <= 0) return;
  map.smoke[i] = Math.min(5, Math.max(map.smoke[i] ?? 0, thickness));
}

/** How long a fire would burn in a cell: as long as what burns longest there, and two turns on bare ground. */
export function fuelOf(map: MapState, i: number): number {
  if (map.floor[i] === F.None) return 0;
  const floor = FLOORS[map.floor[i]!]!.burns ?? 0;
  const obj = map.obj[i] ? OBJECTS[map.obj[i]!]!.burns ?? 0 : 0;
  return Math.max(floor, obj);
}

/** Sets a cell alight, if there is anything to stand on there. */
export function ignite(map: MapState, i: number, turns = Math.max(2, fuelOf(map, i))): boolean {
  if (map.floor[i] === F.None || FLOORS[map.floor[i]!]!.seeThrough) return false;
  map.fire[i] = Math.max(map.fire[i] ?? 0, turns);
  return true;
}

/** The cells next to this one on the same level that nothing solid separates it from. */
function openNeighbours(map: MapState, i: number): number[] {
  const x = i % map.w;
  const rest = (i - x) / map.w;
  const y = rest % map.h;
  const z = (rest - y) / map.h;
  const out: number[] = [];
  for (const [d, dx, dy] of [[0, 0, -1], [2, 1, 0], [4, 0, 1], [6, -1, 0]] as const) {
    if (!inBounds(map, x + dx, y + dy, z)) continue;
    if (WALLS[edgeWall(map, x, y, z, d).id]!.blocksMove) continue;
    out.push(idx(map, x + dx, y + dy, z));
  }
  return out;
}

/** A round has passed: fires burn down and may spread, smoke thins and drifts. */
export function passRound(battle: Battle): GameEvent[] {
  const { map } = battle.game.mission;
  const { rng } = battle;
  const events: GameEvent[] = [];
  let changed = false;

  const burning = Object.keys(map.fire).map(Number);
  for (const i of burning) {
    const left = (map.fire[i] ?? 0) - 1;
    addSmoke(map, i, 2);
    const above = i + map.w * map.h;
    if (above < map.floor.length && map.floor[above] === F.None) addSmoke(map, above, 1);
    if (left > 0) {
      map.fire[i] = left;
      // the more there is to burn next door, the likelier it is to catch
      for (const next of openNeighbours(map, i)) {
        const fuel = fuelOf(map, next);
        if (map.fire[next] || fuel < 3 || !rng.chance(0.2 + 0.08 * fuel)) continue;
        map.fire[next] = fuelOf(map, next);
        changed = true;
      }
      continue;
    }
    delete map.fire[i];
    // what burnt is gone; soft ground is left black
    const obj = map.obj[i]!;
    if (obj && OBJECTS[obj]!.burns) {
      map.obj[i] = OBJECTS[obj]!.breaksTo ?? 0;
      changed = true;
    }
    if (FLOORS[map.floor[i]!]!.surface === 'soft') map.floor[i] = F.Scorch;
  }

  const smoky = Object.entries(map.smoke).map(([k, v]) => [Number(k), v] as const);
  const next: Record<number, number> = {};
  for (const [i, thick] of smoky) {
    if (thick - 1 > 0) next[i] = Math.max(next[i] ?? 0, thick - 1);
    if (thick >= 2) {
      const around = openNeighbours(map, i);
      if (around.length > 0) {
        const to = rng.pick(around);
        next[to] = Math.max(next[to] ?? 0, thick - 1);
      }
    }
  }
  map.smoke = next;
  if (changed || smoky.length > 0 || burning.length > 0) events.push(...look(battle));
  return events;
}
