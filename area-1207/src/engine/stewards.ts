/* The chores of a base, done without being asked: the shelves filled up again, the scientists kept busy, and the
 * wounded of a squad stood down for someone fit until they have mended. Only those in `Base.auto` are done: all of
 * them to begin with in quick mode, none in the classic game. They run once an hour, at the base the rules are looking at, and only ever do what the player
 * could do by hand, by the same rules. */

import type { Base, Craft, Soldier, Steward, World } from '../state/types.ts';
import { claimed } from './base.ts';
import { AIR_WEAPONS } from './fleet.ts';
import { craftAt, here, soldiersAt } from './here.ts';
import { setSquad } from './roster.ts';
import { GOODS, LAST_PROJECT, buy, canResearch, freeScientists, openProjects, projectById, setScientists, startProject } from './tech.ts';
import { isAboard, transportOf } from './transports.ts';

/** Thousands the shelves leave in the bank, whatever is short. */
export const FLOAT = 200;
/** Below this share of their health, someone picked for a squad is stood down. */
export const FIT = 0.75;

/** Too dear to be bought without being asked. */
const ASK_FIRST: readonly string[] = ['cannonPlatform', 'rocketPlatform'];

export const STEWARDS: readonly Steward[] = ['shelves', 'labs', 'rota'];

export const isAuto = (base: Base, steward: Steward): boolean => base.auto?.includes(steward) ?? false;

export function setAuto(base: Base, steward: Steward, on: boolean): void {
  const rest = (base.auto ?? []).filter((s) => s !== steward);
  base.auto = on ? [...rest, steward] : rest;
  // those standing in stay where they are: from here on the squad is the player's to pick
  if (steward === 'rota' && !on) base.standIns = [];
}

/* ---------- the shelves ---------- */

/** What the shelves are short of, by item: for the kits and holds, then to top up the fighters and keep one full load
 *  of each weapon fitted. What is on its way counts as here. */
export function wanted(world: World): Record<string, number> {
  const need: Record<string, number> = { ...claimed(world) };
  const spare: Record<string, number> = {};
  for (const craft of craftAt(world)) {
    craft.weapons.forEach((id, bay) => {
      const weapon = id && AIR_WEAPONS[id];
      if (!weapon || !weapon.roundsItem) return;
      need[weapon.roundsItem] = (need[weapon.roundsItem] ?? 0) + weapon.rounds - (craft.ammo[bay] ?? 0);
      spare[weapon.roundsItem] = weapon.rounds;
    });
  }
  for (const [item, n] of Object.entries(spare)) need[item] = (need[item] ?? 0) + n;
  const short: Record<string, number> = {};
  for (const [item, n] of Object.entries(need)) {
    if (!GOODS[item] || ASK_FIRST.includes(item)) continue;
    const coming = here(world).arrivals.reduce((sum, a) => sum + (a.what === 'goods' && a.item === item ? a.count ?? 1 : 0), 0);
    const missing = n - (here(world).stores[item] ?? 0) - coming;
    if (missing > 0) short[item] = missing;
  }
  return short;
}

/** Orders what is short, as far as the money over the float and the room go. Returns the packs ordered, by item. */
export function restock(world: World): Record<string, number> {
  const ordered: Record<string, number> = {};
  for (const [item, missing] of Object.entries(wanted(world))) {
    const { price, count } = GOODS[item]!;
    for (let left = missing; left > 0; left -= count) {
      if (world.funds - price < FLOAT || buy(world, item) !== null) break;
      ordered[item] = (ordered[item] ?? 0) + 1;
    }
  }
  return ordered;
}

/* ---------- the laboratories ---------- */

/** Puts the scientists who are free to work: on the project in hand that most are on, or else the one furthest along;
 *  with none in hand, on the shortest that can be started. Returns the project started, if one was. */
export function staffLabs(world: World): string | null {
  const free = freeScientists(world);
  if (free <= 0) return null;
  const share = (p: { id: string; progress: number }): number => p.progress / (projectById(p.id)?.days ?? Infinity);
  const inHand = [...here(world).research].sort((a, b) => b.scientists - a.scientists || share(b) - share(a))[0];
  if (inHand) {
    setScientists(world, inHand.id, inHand.scientists + free);
    return null;
  }
  const next = openProjects(world).sort((a, b) => Number(b.id === LAST_PROJECT) - Number(a.id === LAST_PROJECT) || a.days - b.days)[0];
  if (!next || startProject(world, next.id) !== null) return null;
  return next.id;
}

/** Starts a project with every scientist at a bench, those on other projects too: these keep the work done on them,
 *  and are taken up again when it is finished. */
export function pursue(world: World, id: string): string | null {
  const refused = canResearch(world, id);
  if (refused) return refused;
  for (const project of here(world).research) project.scientists = 0;
  return startProject(world, id);
}

/* ---------- the squads ---------- */

const share = (s: Soldier): number => s.health / s.stats.health;
const atHome = (craft: Craft | undefined): boolean =>
  craft !== undefined && ['ready', 'refuelling', 'rearming', 'repairs'].includes(craft.status);

/** The best to take someone's place: fit and on no squad, of the same kind if there is one, then the fittest, then the
 *  most seasoned. */
function reserveFor(world: World, soldier: Soldier): Soldier | undefined {
  const same = (s: Soldier): number => Number(!!s.investigator === !!soldier.investigator);
  const resting = new Set((here(world).standIns ?? []).map((x) => x.resting));
  return soldiersAt(world)
    .filter((s) => s !== soldier && !s.squad && !resting.has(s.id) && share(s) >= FIT)
    .sort((a, b) => same(b) - same(a) || share(b) - share(a) || b.missions - a.missions || a.id - b.id)[0];
}

/** Someone picked for a squad has died: the best of the reserve takes their seat, for good. */
export function replaceFallen(world: World, fallen: Soldier, craft: Craft): Soldier | null {
  if (!isAuto(here(world), 'rota')) return null;
  const next = reserveFor(world, fallen);
  return next && setSquad(world, next.id, true, craft) === null ? next : null;
}

export interface Relief { resting: Soldier; standIn: Soldier; back: boolean }

/** Stands down the wounded of each squad whose transport is at home, if there is someone fit to stand in; and gives
 *  those who have mended their seat back. */
export function rotate(world: World): Relief[] {
  const base = here(world);
  const changes: Relief[] = [];
  const byId = (id: number): Soldier | undefined => soldiersAt(world).find((s) => s.id === id);
  base.standIns = (base.standIns ?? []).filter((pair) => {
    const resting = byId(pair.resting);
    const standIn = byId(pair.standIn);
    const craft = world.craft.find((c) => c.id === pair.craft);
    // the player has picked otherwise since, or one of them is gone: nothing to give back
    if (!resting || !standIn || !craft || resting.squad || !isAboard(world, standIn, craft)) return false;
    if (share(resting) < 1 || !atHome(craft)) return true;
    setSquad(world, standIn.id, false);
    setSquad(world, resting.id, true, craft);
    changes.push({ resting, standIn, back: true });
    return false;
  });
  for (const resting of soldiersAt(world).filter((s) => s.squad && share(s) < FIT)) {
    const craft = transportOf(world, resting);
    if (!craft || !atHome(craft)) continue;
    const standIn = reserveFor(world, resting);
    if (!standIn) break;
    setSquad(world, resting.id, false);
    setSquad(world, standIn.id, true, craft);
    // someone standing in who is hurt in turn: the seat still belongs to whoever had it first
    const earlier = base.standIns.find((p) => p.standIn === resting.id);
    if (earlier) earlier.standIn = standIn.id;
    else base.standIns.push({ resting: resting.id, standIn: standIn.id, craft: craft.id });
    changes.push({ resting, standIn, back: false });
  }
  return changes;
}
