/* An interception. Up to four of the unit's fighters against one intruder, and one number between them:
 * the gap in kilometres. The fighters fly together, so the gap closes no faster than the slowest of them.
 * The pilots' stance decides the gap they try to hold. Standing off keeps out of everyone's reach;
 * cautious stays at the edge of the longest weapon, firing only what outranges the intruder; standard
 * closes until every weapon can fire, and fires at an ordinary rate; aggressive closes as far, fires
 * faster, and takes more hits for it. Each weapon fires when the gap is inside its range. The intruder
 * has one weapon, and fires it at one fighter at a time.
 *
 * A fight can be put away: the fighters then shadow their contact at a distance while the clock runs,
 * which is how a contact over the sea is followed until it is over land, and the fight is taken up
 * again when the player says so. */

import type { Dogfight, Site, Stance, World } from '../state/types.ts';
import type { Rng } from '../state/rng.ts';
import { isLand, regionAt } from './earth.ts';
import { AIR, AIR_WEAPONS, CRAFT, INTRUDERS } from './fleet.ts';
import { craftById, crashSite, intruderById, leavesWreck, note, sway, tallyActivity } from './world.ts';

/** Seconds an intruder takes to come about before it starts to pull away. */
const TURNING = 12;

export type AirEvent =
  | { type: 'shot'; by: 'craft' | 'intruder'; craftId: number; weapon: string; hit: boolean; damage: number }
  | { type: 'runs' }
  | { type: 'lost'; craftId: number }
  | { type: 'over'; result: NonNullable<Dogfight['result']> };

/** The fighters in a fight that are still flying. */
function fightersOf(world: World, fight: Dogfight) {
  return fight.craft.map((w) => ({ wing: w, craft: craftById(world, w.id) })).filter((f) => f.craft !== undefined) as {
    wing: Dogfight['craft'][number]; craft: NonNullable<ReturnType<typeof craftById>>;
  }[];
}

/** The ranges of the weapons that can still fire: loaded, and not held back. */
function usableRanges(world: World, fight: Dogfight): number[] {
  return fightersOf(world, fight).flatMap(({ wing, craft }) =>
    craft.weapons.map((w, n) => (w && craft.ammo[n]! > 0 && !wing.holdFire[n] ? AIR_WEAPONS[w].range : 0)).filter((r) => r > 0));
}

/** The gap a stance tries to hold. Cautious means firing only what outranges the intruder: with nothing
 *  that does (the missiles spent, say), a cautious pilot stands off rather than fly into its fire. */
export function wantedGap(world: World, fight: Dogfight, stance: Stance = fight.stance): number {
  const intruder = intruderById(world, fight.intruderId);
  const their = intruder ? INTRUDERS[intruder.kind].weapon.range : 0;
  const ranges = usableRanges(world, fight);
  if (stance === 'disengage') return AIR.gone + 5;
  if (stance === 'standoff' || ranges.length === 0) return AIR.standoff;
  if (stance === 'standard' || stance === 'aggressive') return Math.min(...ranges) * 0.92;
  const longest = Math.max(...ranges);
  return longest > their ? longest * 0.92 : AIR.standoff;
}

/** How fast the fighters close or open the gap: as fast as the slowest of them. */
export function closingOf(world: World, fight: Dogfight): number {
  const speeds = fightersOf(world, fight).map(({ craft }) => CRAFT[craft.kind].closing);
  return speeds.length > 0 ? Math.min(...speeds) : 0.9;
}

/** A word for how much of a hull is left. */
export function damageState(hull: number, full: number): string {
  const share = hull / full;
  return share >= 0.99 ? 'Intact' : share > 0.6 ? 'Hit' : share > 0.3 ? 'Damaged' : share > 0 ? 'Critical' : 'Destroyed';
}

/** Is the intruder trying to get away? The small ones do, once a hit has left them badly hurt. */
export function isRunning(_world: World, fight: Dogfight): boolean {
  return fight.ranAt !== null;
}

/** Puts a fight away, or brings it back on screen. Only one is on screen at a time. */
export function minimise(world: World, fight: Dogfight, away: boolean): void {
  if (!away) for (const other of world.dogfights) if (other !== fight && !other.result) other.minimised = true;
  fight.minimised = away;
}

/** Runs a fight forward by a number of seconds. */
export function stepDogfight(world: World, rng: Rng, seconds: number, fight: Dogfight | undefined = world.dogfights.find((f) => !f.minimised)): AirEvent[] {
  const events: AirEvent[] = [];
  if (!fight || fight.result) return events;
  const intruder = intruderById(world, fight.intruderId);
  if (!intruder) {
    fight.result = 'escaped';
    return [{ type: 'over', result: 'escaped' }];
  }
  const def = INTRUDERS[intruder.kind];
  const say = (text: string): void => {
    fight.log.push(text);
    if (fight.log.length > 6) fight.log.shift();
  };

  for (let t = 0; t < seconds && !fight.result; t++) {
    fight.clock++;
    const fighters = fightersOf(world, fight);
    const wasRunning = isRunning(world, fight);
    const closing = closingOf(world, fight);
    // the gap moves towards what the pilots want; an intruder that is running pulls it open
    const want = wantedGap(world, fight);
    // one that has had time to come about pulls away; once nothing can reach it any more, it is soon gone
    const away = fight.ranAt !== null && fight.clock - fight.ranAt >= TURNING;
    const reach = Math.max(0, ...usableRanges(world, fight));
    const pull = !away ? 0 : fight.distance > reach && def.flee >= closing ? def.flee + 2 : def.flee;
    // the pilots fly to make up for the pull, as far as they can close: a fighter quicker than its quarry holds the gap it wants
    fight.distance = Math.max(1, fight.distance + Math.max(-closing, Math.min(closing, want - fight.distance - pull)) + pull);

    const rate = fight.stance === 'aggressive' ? 0.7 : 1;
    for (const { wing, craft } of fighters) {
      craft.weapons.forEach((weaponId, n) => {
        wing.cooldown[n] = Math.max(0, (wing.cooldown[n] ?? 0) - 1);
        if (!weaponId) return;
        const weapon = AIR_WEAPONS[weaponId];
        if (fight.result || fight.stance === 'disengage' || wing.holdFire[n] || wing.cooldown[n]! > 0 || craft.ammo[n]! <= 0 || fight.distance > weapon.range) return;
        craft.ammo[n]!--;
        wing.cooldown[n] = Math.max(1, Math.round(weapon.reload * rate));
        const chance = weapon.accuracy * def.evasion * (fight.stance === 'aggressive' ? 1.15 : 1) * (wasRunning ? 0.85 : 1);
        const hit = rng.chance(chance);
        const damage = hit ? Math.round(weapon.damage * (0.6 + rng.next() * 0.6)) : 0;
        intruder.hull -= damage;
        events.push({ type: 'shot', by: 'craft', craftId: craft.id, weapon: weapon.short, hit, damage });
        const who = fighters.length > 1 ? `${craft.name}: ` : '';
        if (hit) say(`${who}${weapon.short} hits: ${damage}.`);
        else if (weapon.reload >= 6) say(`${who}${weapon.short} misses.`);
        if (hit && fight.ranAt === null && def.flee > 0 && intruder.hull > 0 && intruder.hull < def.hull * 0.45) {
          fight.ranAt = fight.clock;
          events.push({ type: 'runs' });
          say(`The ${def.name.toLowerCase()} turns away and runs.`);
        }
      });
    }

    fight.intruderCooldown = Math.max(0, fight.intruderCooldown - 1);
    if (!fight.result && intruder.hull > 0 && fight.intruderCooldown <= 0 && fight.distance <= def.weapon.range && fighters.length > 0) {
      fight.intruderCooldown = def.weapon.reload;
      const { craft } = rng.pick(fighters);
      const chance = def.weapon.accuracy * (fight.stance === 'aggressive' ? 1.2 : fight.stance === 'cautious' ? 0.85 : 1);
      const hit = rng.chance(chance);
      const damage = hit ? Math.round(def.weapon.damage * (0.6 + rng.next() * 0.6)) : 0;
      craft.hull -= damage;
      events.push({ type: 'shot', by: 'intruder', craftId: craft.id, weapon: def.weapon.name, hit, damage });
      if (hit) say(`${craft.name} is hit: ${damage}.`);
      if (craft.hull <= 0) {
        // shot down: one fewer in the fight, and an empty hangar at home
        fight.craft = fight.craft.filter((w) => w.id !== craft.id);
        world.craft = world.craft.filter((c) => c !== craft);
        sway(world, regionAt(intruder)?.id ?? null, -3);
        note(world, `${craft.name} has been shot down by a ${def.name.toLowerCase()}. Its hangar stands empty.`, 'bad');
        say(`${craft.name} is going down.`);
        events.push({ type: 'lost', craftId: craft.id });
      }
    }

    if (intruder.hull <= 0) {
      // a clean kill over land leaves something to walk up to; too much damage, or the sea, leaves nothing
      fight.result = leavesWreck(intruder) ? 'downed' : 'destroyed';
    } else if (fight.craft.length === 0) fight.result = 'craftLost';
    else if (fight.distance >= AIR.gone) fight.result = fight.stance === 'disengage' ? 'brokenOff' : 'escaped';
    if (fight.result) events.push({ type: 'over', result: fight.result });
  }
  return events;
}

/** Closes a finished fight: what is left of each side goes where it goes. Returns the crash site, if there is one. */
export function concludeDogfight(world: World, rng: Rng, fight: Dogfight | undefined = world.dogfights.find((f) => f.result)): Site | null {
  if (!fight?.result) return null;
  const intruder = intruderById(world, fight.intruderId);
  const def = intruder ? INTRUDERS[intruder.kind] : INTRUDERS.dart;
  const where = intruder ? regionAt(intruder) : null;
  const names = fightersOf(world, fight).map(({ craft }) => craft.name).join(' and ') || 'The fighters';
  let site: Site | null = null;
  world.dogfights = world.dogfights.filter((f) => f !== fight);

  if ((fight.result === 'downed' || fight.result === 'destroyed') && intruder) {
    world.intruders = world.intruders.filter((i) => i !== intruder);
    world.tally.downed++;
    world.monthly.downed++;
    tallyActivity(world, where?.id ?? intruder.region, 'ours');
    sway(world, where?.id ?? intruder.region, fight.result === 'downed' ? 8 : 6);
    const region = world.regions.find((r) => r.id === (where?.id ?? intruder.region));
    if (region) region.infiltration = Math.max(0, region.infiltration - 1);
    if (fight.result === 'downed') {
      site = crashSite(world, rng, intruder);
      note(world, `${names} brought a ${def.name.toLowerCase()} down${where ? ` in ${where.name}` : ''}. The wreck can be reached.`, 'good');
    } else {
      note(world, `${names} destroyed a ${def.name.toLowerCase()}${intruder && isLand(intruder) ? '' : ' over the sea'}. Nothing is left of it.`, 'good');
    }
  } else if (fight.result === 'escaped') {
    note(world, `The ${def.name.toLowerCase()} has outrun ${names}.`, 'warn');
  } else if (fight.result === 'brokenOff') {
    note(world, `${names} broke off.`, 'info');
  } else if (fight.result === 'craftLost') {
    note(world, `Every fighter sent after the ${def.name.toLowerCase()} has been lost.`, 'bad');
  }

  for (const { craft } of fightersOf(world, fight)) {
    craft.target = null;
    craft.lastSeen = null;
    craft.status = 'returning';
  }
  return site;
}
