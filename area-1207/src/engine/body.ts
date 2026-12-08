/* What happens to a unit's body. A hit comes from one side, and the armour on that side takes its
 * share; a hard one can leave a wound that bleeds a point of health every turn until it is
 * treated. Stun damage builds up instead of taking health away, and a unit whose stun reaches its
 * health is knocked out: it falls, drops what it carries, and lies there until it comes round.
 * A unit that dies falls the same way and does not get up. Either way a body is left on the ground,
 * and it can be picked up and carried.
 *
 * Also here: the start of each side's turn, when wounds bleed, the knocked-out may come round,
 * time units and energy come back (less for wounded legs or a wounded chest, and less for a unit
 * carrying more than it can), smoke chokes and fire burns. */

import type { ArmorSide, BodyPart, Cell, Faction, Item, Mission, Unit } from '../state/types.ts';
import { type Battle, type GameEvent, checkOutcome, look, squadOf } from './actions.ts';
import { type Vec3, bodyOf } from './ballistics.ts';
import { dirTowards, hasFloor, idx, inBounds, turnSteps } from './grid.ts';
import {
  breathFactor, carried, isOut, isUp, legFactor, makeItem, overload, totalWounds,
} from './items.ts';
import { OFFICER, rankIndex } from './ranks.ts';
import { OBJECTS, areFoes } from './tiles.ts';

/** How something hurts. A shot or a blow comes from a side; a blast or a fire from below.
 *  `pierce` is a shot that takes only half the armour's share; `stun` and `smoke` knock out instead of wounding. */
export type HarmKind = 'shot' | 'pierce' | 'blow' | 'blast' | 'fire' | 'stun' | 'smoke';

/** The side of a unit that faces a point: front, sides, back, or underneath for anything from a level below. */
export function sideFacing(victim: Unit, from: Vec3 | Cell | undefined): ArmorSide {
  if (!from) return 'front';
  if (from.z < victim.z - 0.4) return 'under';
  const dir = dirTowards(Math.floor(from.x) - victim.x, Math.floor(from.y) - victim.y);
  if (dir === null) return 'front';
  const turn = turnSteps(victim.facing, dir);
  return turn <= 1 ? 'front' : turn <= 3 ? 'side' : 'rear';
}

const BLAST_PARTS: readonly [BodyPart, number][] = [
  ['leftLeg', 0.2], ['rightLeg', 0.2], ['torso', 0.3], ['leftArm', 0.1], ['rightArm', 0.1], ['head', 0.1],
];

/** Where on the body a hit landed. A shot says by the height it came in at; anything else is a guess. */
function partHit(battle: Battle, victim: Unit, at: Vec3, kind: HarmKind): BodyPart {
  const { rng } = battle;
  const side = (): 'left' | 'right' => (rng.chance(0.5) ? 'left' : 'right');
  if (kind === 'shot' || kind === 'pierce' || kind === 'blow') {
    const body = bodyOf(battle.game.mission.map, victim);
    const height = (at.z - body.bottom) / Math.max(0.01, body.top - body.bottom);
    if (height > 0.82) return 'head';
    if (height < 0.45) return `${side()}Leg`;
    return rng.chance(0.6) ? 'torso' : `${side()}Arm`;
  }
  let roll = rng.next();
  for (const [part, share] of BLAST_PARTS) {
    roll -= share;
    if (roll <= 0) return part;
  }
  return 'torso';
}

/** Hurts a unit: health and maybe a wound, or stun. Returns what happened, a fall included. */
export function harm(
  battle: Battle, victim: Unit, by: Unit | null, raw: number, at: Vec3, how: { kind: HarmKind; from?: Vec3 | Cell },
): GameEvent[] {
  if (victim.health <= 0) return [];
  const { mission } = battle.game;
  const from = how.from ?? (by ? { x: by.x, y: by.y, z: by.z } : undefined);
  const side: ArmorSide = how.kind === 'blast' || how.kind === 'fire' ? 'under' : sideFacing(victim, from);
  const armor = how.kind === 'smoke' ? 0 : how.kind === 'pierce' || how.kind === 'stun' ? Math.floor(victim.armor[side] / 2) : victim.armor[side];
  const byId = by?.id ?? -1;
  const wasUp = isUp(victim);

  if (how.kind === 'stun' || how.kind === 'smoke') {
    // a platform has no breath to lose and nothing to knock out
    const dealt = victim.kind === 'platform' ? 0 : Math.max(0, Math.round(raw - armor));
    victim.stun += dealt;
    const events: GameEvent[] = [{ type: 'hit', unitId: victim.id, by: byId, damage: dealt, at, stun: true }];
    if (wasUp && isOut(victim)) events.push(...fall(battle, victim, by, false));
    return events;
  }

  const damage = Math.max(1, Math.round(raw - armor));
  victim.health = Math.max(0, victim.health - damage);
  victim.morale = Math.max(0, victim.morale - Math.round((damage / victim.stats.health) * 30));
  if (victim.faction === 'squad') victim.exp.hurt++;
  let wound: BodyPart | undefined;
  // only a hard hit opens a wound that bleeds: a graze does not; and a platform does not bleed
  if (how.kind !== 'fire' && victim.kind !== 'platform' && victim.health > 0 && damage >= 10 && battle.rng.chance(Math.min(0.7, (damage - 6) / 30))) {
    wound = partHit(battle, victim, at, how.kind);
    victim.wounds[wound] = (victim.wounds[wound] ?? 0) + (damage >= 30 && battle.rng.chance(0.5) ? 2 : 1);
  }
  const events: GameEvent[] = [{ type: 'hit', unitId: victim.id, by: byId, damage, at, wound }];
  // a hit is a shot that found its mark: a throw, a blast, a fire or a blow is not one
  if (by && by.faction === 'squad' && victim.faction === 'hostile' && (how.kind === 'shot' || how.kind === 'pierce')) {
    mission.stats.hits++;
    by.exp.hits++;
  }
  if (victim.health > 0) {
    // a unit already lying down that is hurt again stays where it is
    if (wasUp && isOut(victim)) events.push(...fall(battle, victim, by, false));
    return events;
  }
  events.push(...fall(battle, victim, by, true));
  return events;
}

/** Puts something on the ground: let go of in mid-air (by someone flying), it comes down to the first floor under
 *  it. A body put down takes its unit with it. */
export function putDown(mission: Mission, item: Item, at: Cell): void {
  let { z } = at;
  while (z > 0 && !hasFloor(mission.map, at.x, at.y, z)) z--;
  mission.items.push({ x: at.x, y: at.y, z, item });
  if (item.kind === 'body') {
    const unit = mission.units.find((u) => u.id === item.unitId);
    if (unit) {
      unit.x = at.x;
      unit.y = at.y;
      unit.z = z;
    }
  }
}

/** Where a unit's body is, if it is lying somewhere or being carried: the cell, and who carries it. */
export function bodyPlace(mission: Mission, unitId: number): { cell: Cell; carrier: Unit | null } | null {
  const lying = mission.items.find((g) => g.item.kind === 'body' && g.item.unitId === unitId);
  if (lying) return { cell: { x: lying.x, y: lying.y, z: lying.z }, carrier: null };
  for (const carrier of mission.units) {
    if (carrier.hands.some((i) => i?.kind === 'body' && i.unitId === unitId)) {
      return { cell: { x: carrier.x, y: carrier.y, z: carrier.z }, carrier };
    }
  }
  return null;
}

/** A unit goes down, dead or knocked out. What it carries falls with it, and a body is left where it fell. */
export function fall(battle: Battle, victim: Unit, by: Unit | null, dead: boolean): GameEvent[] {
  const { mission } = battle.game;
  const events: GameEvent[] = [{ type: dead ? 'died' : 'out', unitId: victim.id, by: by?.id ?? -1 }];
  // one that was up in the air comes down to the first floor under it
  while (victim.z > 0 && !hasFloor(mission.map, victim.x, victim.y, victim.z)) victim.z--;
  if (!bodyPlace(mission, victim.id)) {
    const here: Cell = { x: victim.x, y: victim.y, z: victim.z };
    for (const item of carried(victim)) putDown(mission, item, here);
    victim.hands = [null, null];
    victim.belt = [];
    victim.pack = [];
    putDown(mission, { ...makeItem(mission, 'body'), unitId: victim.id }, here);
  }
  victim.kneeling = false;
  victim.done = false;
  // an operative who dies can still be brought back with a medkit for a while (kit.ts, REVIVE)
  if (dead && victim.kind === 'operative' && victim.faction === 'squad') victim.fellOn = mission.turn;

  // the fall shakes the unit's own side, and heartens the other
  const officer = victim.faction === 'squad' ? Math.max(0, rankIndex(victim.rank) - 1) : 0;
  if (dead && by && areFoes(by.faction, victim.faction)) by.kills++;
  for (const unit of mission.units) {
    if (!isUp(unit) || unit === victim || unit.kind === 'platform') continue;
    if (unit.faction === victim.faction) {
      const blow = (dead ? 22 + officer * 5 : 10) * (1 - unit.stats.bravery / 150);
      unit.morale = Math.max(0, unit.morale - Math.round(blow));
    } else if (dead) {
      unit.morale = Math.min(100, unit.morale + (unit === by ? 10 : 4));
    }
  }
  if (dead) delete mission.lastKnown[victim.id];
  if (mission.selectedId === victim.id) mission.selectedId = squadOf(mission)[0]?.id ?? null;
  events.push(...look(battle), ...checkOutcome(battle));
  return events;
}

/** A cell near this one where a unit can stand: this one if it is free, or the nearest that is. The unit getting up
 *  (`self`), already counted as on its feet where its body lay, is not in its own way. */
export function freeCellNear(mission: Mission, at: Cell, self?: Unit): Cell {
  const { map } = mission;
  const free = (x: number, y: number, z: number): boolean =>
    inBounds(map, x, y, z) && hasFloor(map, x, y, z) && !OBJECTS[map.obj[idx(map, x, y, z)]!]!.blocksMove &&
    !mission.units.some((u) => u !== self && isUp(u) && u.x === x && u.y === y && u.z === z);
  for (let r = 0; r <= 3; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        if (free(at.x + dx, at.y + dy, at.z)) return { x: at.x + dx, y: at.y + dy, z: at.z };
      }
    }
  }
  return at;
}

/** A knocked-out unit comes round: it gets up where it was lying, or out of the arms of whoever was carrying it. */
export function wake(battle: Battle, unit: Unit): GameEvent[] {
  const { mission } = battle.game;
  const place = bodyPlace(mission, unit.id);
  if (!place) return [];
  if (place.carrier) {
    const hand = place.carrier.hands.findIndex((i) => i?.kind === 'body' && i.unitId === unit.id);
    if (hand >= 0) place.carrier.hands[hand as 0 | 1] = null;
  } else {
    mission.items = mission.items.filter((g) => !(g.item.kind === 'body' && g.item.unitId === unit.id));
  }
  const spot = freeCellNear(mission, place.cell, unit);
  unit.x = spot.x;
  unit.y = spot.y;
  unit.z = spot.z;
  unit.facing = battle.rng.int(0, 7) as Unit['facing'];
  return [{ type: 'woke', unitId: unit.id }, ...look(battle)];
}

/** The highest rank among the operatives on their feet, as an index (see ranks.ts). */
export function senior(mission: Mission): number {
  return squadOf(mission).reduce((best, u) => Math.max(best, rankIndex(u.rank)), 0);
}

/** A side's turn begins. Wounds bleed, the knocked-out may come round, and everyone on their feet
 *  gets back time units, some energy and a little morale; then smoke and fire take their toll. */
export function startOfTurn(battle: Battle, side: Faction): GameEvent[] {
  const { mission } = battle.game;
  const { map } = mission;
  const events: GameEvent[] = [];
  const rank = side === 'squad' ? senior(mission) : 0;
  const steadied = rank >= OFFICER ? rank - 1 : 0;
  for (const unit of mission.units) {
    if (unit.faction !== side || unit.health <= 0) continue;
    unit.done = false;
    const bleed = totalWounds(unit);
    if (bleed > 0) {
      const wasUp = isUp(unit);
      unit.health = Math.max(0, unit.health - bleed);
      events.push({ type: 'bleed', unitId: unit.id, damage: bleed });
      if (unit.health <= 0) {
        events.push(...fall(battle, unit, null, true));
        continue;
      }
      // bled down to what stuns it: it goes down where it stands
      if (wasUp && isOut(unit)) {
        events.push(...fall(battle, unit, null, false));
        continue;
      }
    }
    let woke = false;
    // while the squad searches a site it has cleared, those of theirs it knocked out are held, and stay down
    if (isOut(unit) && side !== 'squad' && mission.cleared) continue;
    if (isOut(unit)) {
      unit.stun = Math.max(0, unit.stun - 4);
      if (unit.stun < unit.health) {
        const came = wake(battle, unit);
        events.push(...came);
        woke = came.length > 0;
      }
      if (!isUp(unit)) continue;
    } else {
      unit.stun = Math.max(0, unit.stun - 2);
    }
    const full = Math.floor(unit.stats.timeUnits * legFactor(unit));
    unit.tu = Math.max(0, (woke ? Math.floor(full / 2) : full) - overload(unit, mission.units));
    unit.energy = Math.min(unit.stats.stamina, unit.energy + Math.ceil((unit.stats.stamina / 3) * breathFactor(unit)));
    unit.morale = Math.min(100, unit.morale + 4 + steadied * 2);

    const i = idx(map, unit.x, unit.y, unit.z);
    const centre: Vec3 = { x: unit.x + 0.5, y: unit.y + 0.5, z: unit.z + 0.5 };
    const thick = map.smoke[i] ?? 0;
    if (thick > 0) events.push(...harm(battle, unit, null, 2 + thick * 2, centre, { kind: 'smoke' }));
    if ((map.fire[i] ?? 0) > 0 && isUp(unit)) events.push(...harm(battle, unit, null, 6 + battle.rng.int(0, 6), centre, { kind: 'fire' }));
  }
  return events;
}
