/* Things that go off, and throwing. Anything in hand can be thrown, in an arc, so it goes over what a
 * shot cannot; it lands near where it was meant to (nearer for a good arm), or short of it if the arc
 * runs into a ceiling or a wall. How far it can go depends on the thrower's strength and on its weight.
 *
 * An explosive does nothing until it is primed. A grenade, a smoke grenade or a demolition charge is
 * given a fuse of so many turns: at the end of each side's turn the fuse burns down by one, and one
 * at nought goes off, wherever it is, in a hand, on a belt or on the ground. A proximity mine is armed
 * instead, and goes off when anyone moves next to it once it is on the ground.
 *
 * An explosion hurts everyone near it who is not behind something solid, less further out, and
 * breaks what is standing close by. Smoke fills the cells round it; fire sets them alight. */

import type { Cell, Item, Mission, Unit } from '../state/types.ts';
import { type Battle, type GameEvent, denied, look, raiseAlarm } from './actions.ts';
import { type Vec3, bodyOf, centreOf, muzzleOf, trace } from './ballistics.ts';
import { bodyPlace, harm, putDown } from './body.ts';
import { type Script, beat } from './combat.ts';
import { dirTowards, hasFloor, idx, inBounds } from './grid.ts';
import { addSmoke, ignite } from './hazards.ts';
import { type Blast, GEAR, PRIME_TU, THROW_TU, carried, heldBy, isUp, throwRange } from './items.ts';
import { F, FLOORS, OBJECTS, WALLS } from './tiles.ts';

/** What throwing costs this unit. */
export function throwCost(unit: Unit): number {
  return Math.ceil(unit.stats.timeUnits * THROW_TU);
}

/** How hard a blast hits at a distance from where it goes off, before armour and luck. */
export function blastAt(blast: Blast, distance: number): number {
  if (distance > blast.radius) return 0;
  return blast.damage * (1 - 0.5 * (distance / blast.radius));
}

const dist = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const unit3 = (v: Vec3): Vec3 => {
  const n = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / n, y: v.y / n, z: v.z / n };
};

/** The floor something falling at this point comes to rest on: the first one at or below it. */
function restOn(battle: Battle, p: Vec3): Vec3 {
  const { map } = battle.game.mission;
  const x = Math.min(map.w - 1, Math.max(0, Math.floor(p.x)));
  const y = Math.min(map.h - 1, Math.max(0, Math.floor(p.y)));
  let z = Math.min(map.levels - 1, Math.max(0, Math.floor(p.z)));
  while (z > 0 && !hasFloor(map, x, y, z)) z--;
  return { x: Math.min(x + 0.98, Math.max(x + 0.02, p.x)), y: Math.min(y + 0.98, Math.max(y + 0.02, p.y)), z: z + 0.05 };
}

/** Is a line from one point to another free of anything solid? Glass and people do not count, and
 *  neither does the object at the far end, if the line is to that object (`object` is its cell). */
function open(battle: Battle, from: Vec3, to: Vec3, object = -1): boolean {
  const length = dist(from, to);
  if (length < 1e-6) return true;
  const flight = trace(battle.game.mission.map, [], -1, from, unit3({ x: to.x - from.x, y: to.y - from.y, z: to.z - from.z }), length);
  if (flight.impact.kind === 'object' && flight.impact.index === object) return true;
  return flight.impact.kind === 'none' && dist(flight.from, flight.to) >= length - 1e-6;
}

export interface Throw {
  /** The hand, the top of the arc above the line, and where it comes down. */
  from: Vec3;
  apex: number;
  to: Vec3;
  /** Did the arc run into something on the way? Then `to` is short of where it was aimed. */
  short: boolean;
}

/** The arc from a unit's hand to a point: how high it goes, and where it really comes down. */
export function arcOf(battle: Battle, thrower: Unit, aim: Vec3): Throw {
  const { map } = battle.game.mission;
  const from = muzzleOf(map, thrower);
  const ground = Math.hypot(aim.x - from.x, aim.y - from.y);
  // high in the open, low under a roof: the arc has to stay under any ceiling at either end
  const roofed = (c: Cell): boolean => c.z + 1 < map.levels && hasFloor(map, c.x, c.y, c.z + 1);
  const top = Math.max(from.z, aim.z);
  const under = roofed(thrower) || roofed({ x: Math.floor(aim.x), y: Math.floor(aim.y), z: Math.floor(aim.z) });
  const peak = under ? Math.floor(top) + 0.9 : Math.min(map.levels - 0.05, top + 0.4 + ground * 0.09);
  const apex = Math.max(0, peak - (from.z + aim.z) / 2);
  const at = (s: number): Vec3 => ({
    x: from.x + (aim.x - from.x) * s,
    y: from.y + (aim.y - from.y) * s,
    z: from.z + (aim.z - from.z) * s + 4 * apex * s * (1 - s),
  });
  const segments = 12;
  for (let n = 0; n < segments; n++) {
    const a = at(n / segments);
    const b = at((n + 1) / segments);
    // a little past the end, so that a wall exactly where one piece ends and the next begins is not missed
    const length = dist(a, b) + 0.01;
    const flight = trace(map, [], -1, a, unit3({ x: b.x - a.x, y: b.y - a.y, z: b.z - a.z }), length);
    if (flight.impact.kind === 'none' || flight.impact.kind === 'unit') continue;
    if (n === segments - 1 && flight.impact.kind === 'ground') break; // that is the landing
    // it hits something and drops: stand it off whatever it hit, on the side it came from
    const back = unit3({ x: a.x - b.x, y: a.y - b.y, z: 0 });
    const stopped = { x: flight.to.x + back.x * 0.08, y: flight.to.y + back.y * 0.08, z: flight.to.z };
    return { from, apex, to: restOn(battle, stopped), short: true };
  }
  return { from, apex, to: restOn(battle, aim), short: false };
}

/** Why this unit cannot throw what it has in hand at this cell, or null if it can. */
export function cannotThrow(battle: Battle, thrower: Unit, cell: Cell): string | null {
  const item = heldBy(thrower);
  if (thrower.kind === 'platform') return 'A platform throws nothing';
  if (!item) return 'Nothing in hand to throw';
  if (item.kind === 'body') return 'Too heavy to throw';
  if (GEAR[item.kind].gun) return 'A gun is not for throwing: put it down with I';
  if (thrower.tu < throwCost(thrower)) return 'Not enough time units';
  const { mission } = battle.game;
  if (Math.hypot(cell.x - thrower.x, cell.y - thrower.y) > throwRange(thrower, item, mission.units)) return 'Too far to throw that';
  const { map } = mission;
  if (!inBounds(map, cell.x, cell.y, cell.z)) return 'Off the map';
  if ((map.explored[idx(map, cell.x, cell.y, cell.z)]! & 1) === 0) return 'Nobody knows what is there';
  return null;
}

/** Where a throw at a cell is aimed: the middle of its floor. */
export function throwAim(cell: Cell): Vec3 {
  return { x: cell.x + 0.5, y: cell.y + 0.5, z: cell.z + 0.05 };
}

/** Primes the explosive in hand: a fuse of so many turns, or, for a mine, armed. */
export function prime(_battle: Battle, unit: Unit, fuse: number): GameEvent[] {
  const item = heldBy(unit);
  const def = item ? GEAR[item.kind].explosive : undefined;
  if (!item || !def) return denied('Nothing in hand to prime');
  if (item.fuse !== null && item.fuse !== undefined) return denied(def.proximity ? 'It is armed already' : 'It is primed already');
  if (unit.tu < PRIME_TU) return denied('Not enough time units');
  unit.tu -= PRIME_TU;
  item.fuse = def.proximity ? 0 : Math.max(0, Math.min(23, Math.round(fuse)));
  item.by = unit.id;
  return [{ type: 'handled', unitId: unit.id, kind: item.kind, what: 'primed' }];
}

/** Takes an item out of wherever it is: off the ground, or out of anyone's hands, belt or pack. */
export function removeItem(mission: Mission, item: Item): void {
  mission.items = mission.items.filter((g) => g.item !== item);
  for (const unit of mission.units) {
    unit.hands = unit.hands.map((i) => (i === item ? null : i)) as Unit['hands'];
    unit.belt = unit.belt.filter((i) => i !== item);
    unit.pack = unit.pack.filter((i) => i !== item);
  }
}

/** Where a unit is for a blast to reach it: its body if it is standing, the ground where it lies, or the arms that carry it. */
function blastPoint(mission: Mission, unit: Unit): Vec3 | null {
  if (isUp(unit)) return centreOf(bodyOf(mission.map, unit));
  const place = bodyPlace(mission, unit.id);
  if (!place) return null;
  if (place.carrier) return centreOf(bodyOf(mission.map, place.carrier));
  return { x: place.cell.x + 0.5, y: place.cell.y + 0.5, z: place.cell.z + 0.15 };
}

/** A blast at a point: an explosion, a cloud of smoke or a fire. Returns what it did. */
export function explode(battle: Battle, by: Unit | null, at: Vec3, blast: Blast): GameEvent[] {
  const { mission } = battle.game;
  const { map } = mission;
  const centre = { ...at, z: at.z + 0.3 };
  const z = Math.max(0, Math.min(map.levels - 1, Math.floor(at.z)));
  const reach = Math.ceil(blast.radius);
  const cx = Math.floor(at.x);
  const cy = Math.floor(at.y);
  const cells: { i: number; mid: Vec3; d: number; x: number; y: number }[] = [];
  for (let y = cy - reach; y <= cy + reach; y++) {
    for (let x = cx - reach; x <= cx + reach; x++) {
      if (!inBounds(map, x, y, z)) continue;
      const mid = { x: x + 0.5, y: y + 0.5, z: z + 0.3 };
      cells.push({ i: idx(map, x, y, z), mid, d: dist(centre, mid), x, y });
    }
  }

  if (blast.kind === 'smoke') {
    for (const c of cells) {
      if (c.d > blast.radius + 0.3 || (c.d > 0.6 && !open(battle, centre, c.mid))) continue;
      addSmoke(map, c.i, c.d < 1 ? 4 : c.d < 2 ? 3 : 2);
    }
    return [{ type: 'smoked', at: centre }, ...look(battle)];
  }

  // a fire or an explosion is heard: where they keep out of sight, it is the alarm
  const events: GameEvent[] = [];
  if (blast.kind === 'fire') {
    events.push({ type: 'ignited', at: centre }, ...raiseAlarm(battle));
    const lit = new Set<number>();
    for (const c of cells) {
      if (c.d > blast.radius + 0.2 || (c.d > 0.6 && !open(battle, centre, c.mid))) continue;
      if (ignite(map, c.i)) lit.add(c.i);
    }
    for (const unit of mission.units) {
      if (unit.health <= 0 || unit.z !== z || !lit.has(idx(map, unit.x, unit.y, unit.z))) continue;
      const point = blastPoint(mission, unit);
      if (point) events.push(...harm(battle, unit, by, blast.damage + battle.rng.int(0, 6), point, { kind: 'fire' }));
    }
    return events;
  }

  events.push({ type: 'blast', at: centre }, ...raiseAlarm(battle));
  // people: the nearest first, so that the order of the news makes sense
  const near = mission.units
    .filter((u) => u.health > 0)
    .map((u) => ({ unit: u, point: blastPoint(mission, u) }))
    .filter((e): e is { unit: Unit; point: Vec3 } => e.point !== null)
    .map((e) => ({ ...e, d: dist(centre, e.point) }))
    .filter((e) => e.d <= blast.radius)
    .sort((a, b) => a.d - b.d);
  for (const { unit, point, d } of near) {
    if (unit.health <= 0) continue;
    if (d > 0.6 && !open(battle, centre, point)) continue; // behind something solid
    const edge = by?.faction === 'squad' ? (mission.edge[unit.kind] ?? 1) : 1;
    const damage = Math.round(blastAt(blast, d) * (0.8 + battle.rng.next() * 0.4) * edge);
    events.push(...harm(battle, unit, by, damage, point, { kind: 'blast' }));
  }

  // things: cover close by, glass further out, and the grass burnt where it went off
  let opened = false;
  for (const { i, mid, d, x, y } of cells) {
    const object = OBJECTS[map.obj[i]!]!;
    if (map.obj[i] && object.toughness !== undefined && d <= blast.breaks && blastAt(blast, d) >= object.toughness && open(battle, centre, { ...mid, z: z + 0.15 }, i)) {
      map.obj[i] = object.breaksTo ?? 0;
      events.push({ type: 'smashed', at: mid, what: object.name });
      opened = true;
    }
    for (const [walls, point] of [
      [map.wallN, { x: x + 0.5, y, z: z + 0.4 }],
      [map.wallW, { x, y: y + 0.5, z: z + 0.4 }],
    ] as const) {
      const wall = WALLS[walls[i]!]!;
      if (!walls[i]) continue;
      const dw = dist(centre, point);
      const breaks = wall.fragile ? dw <= blast.radius : wall.toughness !== undefined && dw <= blast.breaks && blastAt(blast, dw) >= wall.toughness;
      if (!breaks) continue;
      walls[i] = wall.breaksTo ?? 0;
      events.push({ type: 'smashed', at: point, what: wall.name });
      opened = true;
    }
    if (z === 0 && d <= 1.3 && FLOORS[map.floor[i]!]!.surface === 'soft' && map.floor[i] !== F.Scorch) map.floor[i] = F.Scorch;
  }
  if (opened) events.push(...look(battle));
  return events;
}

/** Throws what is in hand at a cell. The unit turns to face it for free, as it does to fire. */
export function* throwItem(battle: Battle, thrower: Unit, cell: Cell): Script {
  const { mission } = battle.game;
  if (!isUp(thrower) || mission.outcome) return;
  const refused = cannotThrow(battle, thrower, cell);
  const item = heldBy(thrower);
  if (refused || !item) {
    yield beat(denied(refused ?? 'Nothing in hand to throw'));
    return;
  }
  thrower.tu -= throwCost(thrower);
  thrower.hands[thrower.hand] = null;
  if (thrower.faction === 'squad') thrower.exp.throws++;
  const turned: GameEvent[] = [];
  const dir = dirTowards(cell.x - thrower.x, cell.y - thrower.y);
  if (dir !== null && dir !== thrower.facing) {
    thrower.facing = dir;
    turned.push(...look(battle));
  }
  // a throw is never quite where it was meant to go: further off the further it is, less for a good arm
  const aim = throwAim(cell);
  const ground = Math.hypot(cell.x - thrower.x, cell.y - thrower.y);
  const spread = 0.15 + ground * 0.05 * (1.4 - thrower.stats.throwing / 100);
  const angle = battle.rng.next() * Math.PI * 2;
  const off = spread * Math.sqrt(battle.rng.next());
  const arc = arcOf(battle, thrower, { x: aim.x + Math.cos(angle) * off, y: aim.y + Math.sin(angle) * off, z: aim.z });

  yield beat([...turned, { type: 'thrown', unitId: thrower.id, short: arc.short, kind: item.kind }], { kind: 'throw', from: arc.from, to: arc.to, apex: arc.apex });
  const lands: Cell = { x: Math.floor(arc.to.x), y: Math.floor(arc.to.y), z: Math.floor(arc.to.z) };
  putDown(mission, item, lands);
  yield beat([], { kind: 'hold', seconds: 0.15 });
}

/** The end of a side's turn: every fuse burns down by one turn, and whatever was at nought goes off. */
export function* burnFuses(battle: Battle): Script {
  const { mission } = battle.game;
  const due: { item: Item; at: Vec3 }[] = [];
  const consider = (item: Item, at: Vec3 | null): void => {
    const def = GEAR[item.kind].explosive;
    if (!def || def.proximity || item.fuse === null || item.fuse === undefined || !at) return;
    if (item.fuse <= 0) due.push({ item, at });
    else item.fuse--;
  };
  for (const g of mission.items) consider(g.item, { x: g.x + 0.5, y: g.y + 0.5, z: g.z + 0.05 });
  for (const unit of mission.units) {
    if (!isUp(unit)) continue;
    for (const item of carried(unit)) consider(item, { x: unit.x + 0.5, y: unit.y + 0.5, z: unit.z + 0.3 });
  }
  for (const { item, at } of due) {
    if (mission.outcome) return;
    removeItem(mission, item);
    const by = mission.units.find((u) => u.id === item.by) ?? null;
    const seen = (battle.sight.visible[idx(mission.map, Math.floor(at.x), Math.floor(at.y), Math.floor(at.z))]! & 1) !== 0;
    const events = explode(battle, by, at, GEAR[item.kind].explosive!.blast);
    yield beat([{ type: 'tripped', at }, ...events], { kind: 'hold', seconds: seen ? 0.6 : 0.2 }, true);
  }
}

/** A unit has just moved: any armed mine on the ground next to it goes off. */
export function* tripMines(battle: Battle, mover: Unit): Script {
  const { mission } = battle.game;
  const near = mission.items.filter((g) =>
    GEAR[g.item.kind].explosive?.proximity && g.item.fuse !== null && g.item.fuse !== undefined &&
    g.z === mover.z && Math.max(Math.abs(g.x - mover.x), Math.abs(g.y - mover.y)) <= 1);
  for (const mine of near) {
    if (mission.outcome) return;
    removeItem(mission, mine.item);
    const at = { x: mine.x + 0.5, y: mine.y + 0.5, z: mine.z + 0.05 };
    const by = mission.units.find((u) => u.id === mine.item.by) ?? null;
    yield beat([{ type: 'tripped', at }, ...explode(battle, by, at, GEAR[mine.item.kind].explosive!.blast)], { kind: 'hold', seconds: 0.6 });
  }
}
