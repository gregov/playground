/* Psionics. Every operative has a psi strength, fixed from birth and unknown until a psi lab tests it, and a psi
 * skill, which only training in a psi lab raises. With a psi lens in hand, a trained operative can push at a
 * hostile it can see: to break its nerve (it panics on its own turn), or, harder, to take it over until the
 * squad's turn ends. Their warders do the first of these to the squad, which is the second way an operative's
 * nerve can break. */

import type { Rng } from '../state/rng.ts';
import type { Soldier, Unit, World } from '../state/types.ts';
import { type Battle, type GameEvent, checkOutcome, denied, freeCharmed, look, seesUnit } from './actions.ts';
import { atBase, soldiersAt } from './here.ts';
import { capacityOf } from './base.ts';
import { heldBy, isUp } from './items.ts';
import { canSeeUnit } from './los.ts';
import { areFoes } from './tiles.ts';

/** Time units each push takes. */
export const PSI_TU = { panic: 25, control: 45 } as const;
/** What a push does to the nerve of a mind it gets through to. */
const BREAK = 60;
/** How much a month in the psi lab adds to the skill, at most, and the most skill there is. */
const TRAINING = 16;
const MOST = 100;

/** How hard a mind pushes: its strength, made the most of by its skill. */
function power(unit: Unit): number {
  const strength = unit.stats.psiStrength ?? 0;
  const skill = unit.stats.psiSkill ?? 0;
  return strength * (0.3 + skill / 140);
}

/** How hard a mind pushes back: its nerve, and its own strength. */
function resistance(unit: Unit): number {
  return unit.stats.bravery * 0.45 + (unit.stats.psiStrength ?? 0) * 0.35;
}

/** The chance a push gets through. Taking a mind over is harder than breaking its nerve. */
export function psiChance(attacker: Unit, target: Unit, how: 'panic' | 'control'): number {
  const odds = (power(attacker) - resistance(target) + 35) / 100;
  return Math.max(0.03, Math.min(0.92, how === 'control' ? odds * 0.6 : odds));
}

/** Why a unit cannot push at another, or null if it can. */
export function cannotPsi(battle: Battle, unit: Unit, target: Unit, how: 'panic' | 'control'): string | null {
  if (heldBy(unit)?.kind !== 'psiLens') return 'No psi lens in hand';
  if (!(unit.stats.psiSkill ?? 0)) return 'Their mind has not been trained';
  if (!isUp(target) || !areFoes(unit.faction, target.faction) || target.charmed) return 'Nobody to push at there';
  if (!seesUnit(battle, unit, target)) return 'Out of sight';
  if (unit.tu < PSI_TU[how]) return 'Not enough time units';
  return null;
}

/** Pushes at a mind. Broken nerve shows on the target's own turn; one taken over fights for the squad now. */
export function psiAttack(battle: Battle, unit: Unit, target: Unit, how: 'panic' | 'control'): GameEvent[] {
  const refused = cannotPsi(battle, unit, target, how);
  if (refused) return denied(refused);
  unit.tu -= PSI_TU[how];
  const success = battle.rng.chance(psiChance(unit, target, how));
  const events: GameEvent[] = [{ type: 'psi', unitId: unit.id, target: target.id, how, success }];
  if (!success) return events;
  if (how === 'panic') target.morale = Math.max(0, target.morale - BREAK);
  else {
    target.charmed = true;
    target.faction = 'squad';
    target.tu = target.stats.timeUnits;
    // the last of them taken over is the last of them
    events.push(...look(battle), ...checkOutcome(battle));
  }
  return events;
}

/** The squad's turn is over: those it took over go back to their own side. */
export function releaseControl(battle: Battle): GameEvent[] {
  // with the site cleared and being searched, one taken over is held until the mission ends
  if (battle.game.mission.cleared) return [];
  const freed = freeCharmed(battle.game.mission);
  return freed.length > 0 ? [{ type: 'released', unitIds: freed }] : [];
}

/** At the start of their turn, each warder pushes at one operative it can see, now and then. */
export function hostilePsi(battle: Battle): GameEvent[] {
  const { mission } = battle.game;
  const events: GameEvent[] = [];
  for (const warder of mission.units.filter((u) => u.faction === 'hostile' && u.kind === 'warder' && isUp(u))) {
    if (!battle.rng.chance(0.35)) continue;
    const seen = mission.units.filter((u) => u.faction === 'squad' && !u.charmed && isUp(u) && canSeeUnit(mission.map, warder, u));
    if (seen.length === 0) continue;
    const target = battle.rng.pick(seen);
    const success = battle.rng.chance(psiChance(warder, target, 'panic'));
    if (success) target.morale = Math.max(0, target.morale - BREAK);
    events.push({ type: 'psi', unitId: warder.id, target: target.id, how: 'panic', success });
  }
  return events;
}

/** The end of a month: everyone in a psi lab, as far as the labs have room, is tested, and trained. */
export function trainPsi(world: World, rng: Rng): Soldier[] {
  const trained: Soldier[] = [];
  for (const base of world.bases) {
    atBase(world, base, () => {
      const seats = capacityOf(world).psiSeats;
      for (const soldier of soldiersAt(world).filter((s) => s.psiTraining).slice(0, seats)) {
        soldier.psiKnown = true;
        soldier.stats.psiSkill = Math.min(MOST, (soldier.stats.psiSkill ?? 0) + rng.int(TRAINING / 2, TRAINING));
        trained.push(soldier);
      }
    });
  }
  return trained;
}
