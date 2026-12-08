/* What a unit does with what it carries: moving things between its hands, its belt, its pack and the
 * ground; putting a fresh clip in a gun; a blow with whatever is in hand; treating a wound with a
 * medkit; a sweep with the motion sensor. Each one checks that it is allowed, pays its time units,
 * changes the state and returns what happened, as the actions in actions.ts do. */

import type { BodyPart, Cell, GroundItem, Item, Mission, Unit } from '../state/types.ts';
import { type Battle, type GameEvent, denied, look } from './actions.ts';
import { bodyOf, centreOf } from './ballistics.ts';
import { bodyPlace, harm, putDown, wake } from './body.ts';
import { dirTowards } from './grid.ts';
import {
  BELT_SIZE, GEAR, HEAL_TU, MEDKIT, MELEE_TU, PACK_SIZE, type Place, RELOAD_TU, REVIVE, SCAN_RANGE, SCAN_TU, type Slot, TAKE_OUT, aimFactor,
  fitsBelt, fitsPack, gunIn, heldBy, isOut, isUp, makeItem, moveCost, totalWounds,
} from './items.ts';
import { tryStep } from './movement.ts';
import { areFoes } from './tiles.ts';

/** What lies on the ground under a unit, in the order it was put there. */
export function groundAt(mission: Mission, at: Cell): GroundItem[] {
  return mission.items.filter((g) => g.x === at.x && g.y === at.y && g.z === at.z);
}

/** The item in a place, if there is one. A place on the ground counts among what lies under the unit. */
export function itemIn(mission: Mission, unit: Unit, place: Place): Item | null {
  if (place.at === 'hand') return unit.hands[place.hand];
  if (place.at === 'belt') return unit.belt[place.index] ?? null;
  if (place.at === 'pack') return unit.pack[place.index] ?? null;
  return groundAt(mission, unit)[place.index]?.item ?? null;
}

function takeOut(mission: Mission, unit: Unit, place: Place, item: Item): void {
  if (place.at === 'hand') unit.hands[place.hand] = null;
  else if (place.at === 'belt') unit.belt.splice(place.index, 1);
  else if (place.at === 'pack') unit.pack.splice(place.index, 1);
  else mission.items = mission.items.filter((g) => g.item !== item);
}

function putIn(mission: Mission, unit: Unit, item: Item, slot: Slot): void {
  if (slot.at === 'hand') unit.hands[slot.hand] = item;
  else if (slot.at === 'belt') unit.belt.push(item);
  else if (slot.at === 'pack') unit.pack.push(item);
  else putDown(mission, item, unit);
}

/** Why an item cannot go from one place to another, or null if it can. */
export function cannotMove(mission: Mission, unit: Unit, from: Place, to: Slot): string | null {
  const item = itemIn(mission, unit, from);
  if (!item) return 'Nothing there';
  if (to.at === 'hand' && unit.hands[to.hand]) return 'That hand is full';
  if (to.at === 'belt' && !fitsBelt(item)) return 'Too big for the belt';
  if (to.at === 'belt' && unit.belt.length >= BELT_SIZE) return 'The belt is full';
  if (to.at === 'pack' && !fitsPack(item)) return 'That does not go in a pack';
  if (to.at === 'pack' && unit.pack.length >= PACK_SIZE) return 'The pack is full';
  if (unit.tu < moveCost(from.at, to.at)) return 'Not enough time units';
  return null;
}

/** Moves an item: from a hand to the belt, out of the pack into a hand, off the ground, onto it. */
export function moveItem(battle: Battle, unit: Unit, from: Place, to: Slot): GameEvent[] {
  const { mission } = battle.game;
  if (unit.kind === 'platform' && !(from.at === 'belt' && to.at === 'hand')) return denied('A platform carries only its own weapon and its loads');
  if (from.at === to.at && (from.at !== 'hand' || (to.at === 'hand' && from.hand === to.hand))) return [];
  const refused = cannotMove(mission, unit, from, to);
  if (refused) return denied(refused);
  const item = itemIn(mission, unit, from)!;
  unit.tu -= moveCost(from.at, to.at);
  takeOut(mission, unit, from, item);
  putIn(mission, unit, item, to);
  const what = from.at === 'ground' ? 'picked' : to.at === 'ground' ? 'dropped' : 'moved';
  return [{ type: 'handled', unitId: unit.id, kind: item.kind, what }];
}

/** With both hands full, the hand whose load can go where a thing on the belt or in the pack comes out of, to
 *  change places with it: one with nothing burning in it first, then one with no gun, then the hand not in use.
 *  Null if neither load goes there, or a hand is free and nothing has to change places. */
export function swapHand(unit: Unit, from: Place): 0 | 1 | null {
  if (unit.kind === 'platform' || (from.at !== 'belt' && from.at !== 'pack') || !unit.hands[0] || !unit.hands[1]) return null;
  const fits = from.at === 'belt' ? fitsBelt : fitsPack;
  const score = (n: 0 | 1): number => {
    const item = unit.hands[n]!;
    return (item.fuse !== null && item.fuse !== undefined ? 4 : 0) + (GEAR[item.kind].gun ? 2 : 0) + (n === unit.hand ? 1 : 0);
  };
  const hands = ([0, 1] as const).filter((n) => fits(unit.hands[n]!)).sort((a, b) => score(a) - score(b));
  return hands[0] ?? null;
}

/** What changing a hand's load for a thing on the belt or in the pack costs: putting the one away, taking the other out. */
export const swapCost = (from: Place['at']): number => moveCost('hand', from) + moveCost(from, 'hand');

/** Puts what one hand holds away where a thing on the belt or in the pack was, and takes that thing into the hand. */
export function swapItem(battle: Battle, unit: Unit, from: Place, hand: 0 | 1): GameEvent[] {
  const { mission } = battle.game;
  if (from.at !== 'belt' && from.at !== 'pack') return denied('Only what is on the belt or in the pack changes places with a hand');
  const item = itemIn(mission, unit, from);
  const held = unit.hands[hand];
  if (!item || !held) return denied('Nothing there');
  if (from.at === 'belt' ? !fitsBelt(held) : !fitsPack(held)) return denied(from.at === 'belt' ? 'Too big for the belt' : 'That does not go in a pack');
  const cost = swapCost(from.at);
  if (unit.tu < cost) return denied('Not enough time units');
  unit.tu -= cost;
  (from.at === 'belt' ? unit.belt : unit.pack)[from.index] = held;
  unit.hands[hand] = item;
  return [{ type: 'handled', unitId: unit.id, kind: item.kind, what: 'moved' }];
}

/** Lets go of whatever is in both hands: what a unit does when it panics and runs. */
export function dropHands(mission: Mission, unit: Unit): Item[] {
  const dropped = unit.hands.filter((i): i is Item => i !== null);
  for (const item of dropped) putDown(mission, item, unit);
  unit.hands = [null, null];
  return dropped;
}

/* ---------- reloading ---------- */

/** Where the next clip for the gun in hand would come from: the other hand, the belt, the pack, the
 *  ground underfoot, in that order. A clip of the kind already in the gun is preferred. */
export function clipFor(mission: Mission, unit: Unit): { place: Place; item: Item } | null {
  const held = gunIn(unit);
  if (!held || held.gun.clips.length === 0) return null;
  const fits = (item: Item | null | undefined): boolean => !!item && held.gun.clips.includes(item.kind as never) && (item.rounds ?? 0) > 0;
  const places: Place[] = [
    { at: 'hand', hand: unit.hand === 0 ? 1 : 0 },
    ...unit.belt.map((_, index): Place => ({ at: 'belt', index })),
    ...unit.pack.map((_, index): Place => ({ at: 'pack', index })),
    ...groundAt(mission, unit).map((_, index): Place => ({ at: 'ground', index })),
  ];
  const found = places.map((place) => ({ place, item: itemIn(mission, unit, place) })).filter((p): p is { place: Place; item: Item } => fits(p.item));
  const same = held.item.clip?.kind;
  return found.find((p) => p.item.kind === same) ?? found[0] ?? null;
}

/** What reloading would cost this unit right now, or null if it cannot. */
export function reloadCost(mission: Mission, unit: Unit): number | null {
  const source = clipFor(mission, unit);
  return source ? RELOAD_TU + TAKE_OUT[source.place.at] : null;
}

/** Puts a fresh clip in the gun in hand. What was left in the old one goes where the new one came from. */
export function reload(battle: Battle, unit: Unit): GameEvent[] {
  const { mission } = battle.game;
  const held = gunIn(unit);
  if (!held || held.gun.clips.length === 0) return denied('Nothing in hand that takes a clip');
  const full = held.item.clip ? GEAR[held.item.clip.kind].ammo!.rounds : 0;
  const source = clipFor(mission, unit);
  if (!source) return denied('No clip for it within reach');
  if (held.item.clip && held.item.clip.kind === source.item.kind && held.item.clip.rounds >= full) return denied('It is fully loaded');
  const cost = RELOAD_TU + TAKE_OUT[source.place.at];
  if (unit.tu < cost) return denied('Not enough time units');
  unit.tu -= cost;
  const old = held.item.clip;
  held.item.clip = { kind: source.item.kind as NonNullable<Item['clip']>['kind'], rounds: source.item.rounds ?? GEAR[source.item.kind].ammo!.rounds };
  // the spent clip, if anything is left in it, takes the new one's place
  const spent = old && old.rounds > 0 ? { ...makeItem(mission, old.kind), rounds: old.rounds } : null;
  const { place } = source;
  if (place.at === 'hand') unit.hands[place.hand] = spent;
  else if (place.at === 'belt') {
    if (spent) unit.belt[place.index] = spent;
    else unit.belt.splice(place.index, 1);
  } else if (place.at === 'pack') {
    if (spent) unit.pack[place.index] = spent;
    else unit.pack.splice(place.index, 1);
  } else {
    mission.items = mission.items.filter((g) => g.item !== source.item);
    if (spent) putDown(mission, spent, unit);
  }
  return [{ type: 'handled', unitId: unit.id, kind: held.item.kind, what: 'reloaded' }];
}

/* ---------- a blow ---------- */

export function meleeCost(unit: Unit): number {
  return Math.ceil(unit.stats.timeUnits * MELEE_TU);
}

/** Is a unit right next to another, with nothing solid between them? */
export function besides(mission: Mission, a: Cell, b: Cell): boolean {
  if (a.z !== b.z || Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) !== 1) return false;
  const dir = dirTowards(b.x - a.x, b.y - a.y);
  return dir !== null && tryStep(mission.map, a.x, a.y, a.z, dir) !== null;
}

/** Why this unit cannot strike that one, or null if it can. */
export function cannotStrike(battle: Battle, attacker: Unit, target: Unit): string | null {
  if (attacker.kind === 'platform') return 'A platform has no blows to strike';
  if (!isUp(target) || target === attacker) return 'Nobody there to strike';
  if (!besides(battle.game.mission, attacker, target)) return 'Too far: it has to be right next to them';
  if (attacker.tu < meleeCost(attacker)) return 'Not enough time units';
  return null;
}

/** A blow with whatever is in hand: a stun baton knocks out, the butt of a gun hurts, a fist stuns a little. */
export function strikeAt(battle: Battle, attacker: Unit, target: Unit): GameEvent[] {
  const refused = cannotStrike(battle, attacker, target);
  if (refused) return denied(refused);
  attacker.tu -= meleeCost(attacker);
  if (attacker.faction === 'squad') attacker.exp.melee++;
  const dir = dirTowards(target.x - attacker.x, target.y - attacker.y);
  const events: GameEvent[] = [];
  if (dir !== null && dir !== attacker.facing) {
    attacker.facing = dir;
    events.push(...look(battle));
  }
  const chance = Math.min(0.95, (0.55 + attacker.stats.accuracy / 300) * aimFactor(attacker));
  const hit = battle.rng.chance(chance);
  events.push({ type: 'struck', unitId: attacker.id, targetId: target.id, hit });
  if (!hit) return events;
  const at = centreOf(bodyOf(battle.game.mission.map, target));
  const held = heldBy(attacker);
  if (held?.kind === 'baton') events.push(...harm(battle, target, attacker, 30 + battle.rng.int(0, 25), at, { kind: 'stun' }));
  else if (held && GEAR[held.kind].gun) events.push(...harm(battle, target, attacker, 10 + battle.rng.int(0, 8), at, { kind: 'blow' }));
  else events.push(...harm(battle, target, attacker, 8 + battle.rng.int(0, 6), at, { kind: 'stun' }));
  return events;
}

/* ---------- treating a wound ---------- */

/** Where a unit is to be treated: where it stands, or where its body lies. */
function patientCell(mission: Mission, patient: Unit): Cell | null {
  if (isUp(patient)) return patient;
  return bodyPlace(mission, patient.id)?.cell ?? null;
}

/** For an operative who died: how many of the squad's turns are left to bring them back with a medkit, this one
 *  included (REVIVE). 0 for anyone else, for one whose time has run out or whose body is gone, and once the mission
 *  is over. */
export function reviveTurnsLeft(mission: Mission, unit: Unit): number {
  if (unit.health > 0 || unit.fellOn === undefined || unit.kind !== 'operative' || unit.faction !== 'squad' || mission.outcome) return 0;
  if (!bodyPlace(mission, unit.id)) return 0;
  // the squad's turn n comes before the other side's turn n: a fall in theirs leaves the squad's next two whole
  const last = unit.fellOn + REVIVE.turns;
  const left = last - mission.turn + (mission.side === 'squad' ? 1 : 0);
  return Math.max(0, Math.min(REVIVE.turns + 1, left));
}

/** Can a medkit still bring this one back? */
export function revivable(mission: Mission, unit: Unit): boolean {
  return reviveTurnsLeft(mission, unit) > 0;
}

/** Why this unit cannot treat that one with the medkit in hand, or null if it can. */
export function cannotHeal(battle: Battle, medic: Unit, patient: Unit): string | null {
  const { mission } = battle.game;
  const kit = heldBy(medic);
  if (!kit || kit.kind !== 'medkit') return 'No medkit in hand';
  if (patient.kind === 'platform') return 'A platform is not mended with a medkit';
  if ((kit.uses ?? 0) <= 0) return 'The medkit is used up';
  if (patient.faction !== medic.faction) return 'Nobody to treat there';
  const dead = patient.health <= 0;
  if (dead && !revivable(mission, patient)) {
    return patient.fellOn !== undefined && patient.kind === 'operative' ? 'Too late: they cannot be brought back now' : 'Nobody to treat there';
  }
  const cell = patientCell(mission, patient);
  if (!cell) return 'Out of reach';
  const near = cell.x === medic.x && cell.y === medic.y && cell.z === medic.z ? true : besides(mission, medic, cell);
  if (!near) return 'Too far: they have to be right next to each other';
  if (!dead && totalWounds(patient) === 0 && patient.health >= patient.stats.health && patient.stun <= 0) return 'Nothing to treat';
  if (medic.tu < HEAL_TU) return 'Not enough time units';
  return null;
}

/** Treats the worst wounds, gives health back, and brings round someone who was knocked out (MEDKIT says how much);
 *  or brings back an operative who died not long ago, on their feet, with REVIVE's health, no wound, and half their
 *  time units to act with at once, as one who comes round at the start of a turn. */
export function heal(battle: Battle, medic: Unit, patient: Unit): GameEvent[] {
  const refused = cannotHeal(battle, medic, patient);
  if (refused) return denied(refused);
  const kit = heldBy(medic)!;
  const wasOut = isOut(patient);
  medic.tu -= HEAL_TU;
  kit.uses = (kit.uses ?? 1) - 1;
  if (patient.health <= 0) {
    const parts = (Object.keys(patient.wounds) as BodyPart[]).filter((part) => (patient.wounds[part] ?? 0) > 0);
    patient.health = REVIVE.health;
    patient.wounds = {};
    patient.stun = 0;
    patient.tu = Math.floor(patient.stats.timeUnits * REVIVE.tu);
    patient.energy = Math.max(patient.energy, Math.floor(patient.stats.stamina * REVIVE.tu));
    patient.done = false;
    patient.morale = Math.max(patient.morale, 30);
    delete patient.fellOn;
    // up again where the body lay: the healed event says so, a "woke" one would say it twice
    return [{ type: 'healed', unitId: medic.id, patient: patient.id, parts, revived: true }, ...wake(battle, patient).filter((e) => e.type !== 'woke')];
  }
  const worst = (Object.entries(patient.wounds) as [BodyPart, number][]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])
    .slice(0, MEDKIT.wounds);
  const stopped = worst.reduce((sum, [, n]) => sum + n, 0);
  for (const [part] of worst) delete patient.wounds[part];
  patient.health = Math.min(patient.stats.health, patient.health + MEDKIT.health + MEDKIT.perBleed * stopped);
  patient.stun = Math.max(0, patient.stun - MEDKIT.stun);
  patient.morale = Math.min(100, patient.morale + MEDKIT.morale);
  const events: GameEvent[] = [{ type: 'healed', unitId: medic.id, patient: patient.id, parts: worst.map(([part]) => part) }];
  if (wasOut && isUp(patient)) events.push(...wake(battle, patient));
  return events;
}

/* ---------- the motion sensor ---------- */

export function scanCost(unit: Unit): number {
  return Math.ceil(unit.stats.timeUnits * SCAN_TU);
}

/** A sweep with the motion sensor: where anything of the other side moved during its last turn, within reach. */
export function scan(battle: Battle, unit: Unit): GameEvent[] {
  const { mission } = battle.game;
  const sensor = heldBy(unit);
  if (!sensor || sensor.kind !== 'sensor') return denied('No motion sensor in hand');
  if (unit.tu < scanCost(unit)) return denied('Not enough time units');
  unit.tu -= scanCost(unit);
  const blips = mission.units
    .filter((u) => areFoes(unit.faction, u.faction) && isUp(u) && mission.moved.includes(u.id))
    .filter((u) => Math.max(Math.abs(u.x - unit.x), Math.abs(u.y - unit.y)) <= SCAN_RANGE)
    .map((u) => ({ x: u.x, y: u.y, z: u.z }));
  battle.blips = blips;
  return [{ type: 'scanned', unitId: unit.id, blips }];
}
