/* The archive's technical specifications: for each entry, its figures as a list of label and value, from the same
 * tables the rules use, so that what is written is what happens. What it costs (bought, made or built, and kept),
 * how long it takes, and what it does: speed, reach, damage, armour, room. */

import type { AirWeaponId, CraftKind, FacilityKind, IntruderKind, ItemKind } from '../state/types.ts';
import { DELIVERY, FACILITIES } from '../engine/base.ts';
import { AIR_WEAPONS, COMES_FROM, CRAFT, INTRUDERS } from '../engine/fleet.ts';
import { ARMS, GEAR, VESTS } from '../engine/items.ts';
import { HOSTILE_PSI, HOSTILE_STATS } from '../engine/mission.ts';
import { SALE, STORE_NAMES, itemById, projectById } from '../engine/tech.ts';
import { KINDS } from '../engine/tiles.ts';
import { opens } from './techTree.ts';

export type Spec = [label: string, value: string][];

const money = (thousands: number): string => `${thousands.toLocaleString('en-US')}K`;
const km = (n: number): string => `${n.toLocaleString('en-US')} km`;
const range = ([lo, hi]: readonly [number, number]): string => (lo === hi ? String(lo) : `${lo}–${hi}`);
const armour = (a: Record<'front' | 'side' | 'rear' | 'under', number>): string => `${a.front} front, ${a.side} side, ${a.rear} rear, ${a.under} under`;

/** What a project or an item uses up, by name and number. */
function materials(uses: Readonly<Record<string, number>>): string {
  const list = Object.entries(uses).map(([item, n]) => `${n} × ${(STORE_NAMES[item] ?? projectById(item)?.name ?? item).toLowerCase()}`);
  return list.length ? list.join(', ') : 'nothing';
}

/** How the workshop makes something, if it does: price, hours and materials, and the research it needs. */
function made(id: string): Spec {
  const item = itemById(id);
  if (!item) return [];
  return [
    ['Made', `${money(item.cost)} and ${item.hours.toLocaleString('en-US')} engineer-hours each`],
    ['Made from', materials(item.uses)],
    ['Known after', projectById(item.after)?.name ?? item.after],
  ];
}

const BLAST = { he: 'explosion', smoke: 'smoke', fire: 'fire' } as const;

function gear(kind: ItemKind): Spec {
  const def = GEAR[kind];
  const spec: Spec = [
    ['Weight', String(def.weight)],
    ['Carried', def.small ? 'in a hand, on the belt or in the pack' : 'in a hand or in the pack (too big for the belt)'],
  ];
  if (def.issue) spec.push(['Supply', 'standard issue: never short, and costs nothing']);
  else if (def.price !== undefined) spec.push(['Bought', `${money(def.price)}, in a day or two`]);
  spec.push(...made(kind));
  if (def.after && def.after !== 'never' && !itemById(kind)) spec.push(['Carried after', projectById(def.after)?.name ?? def.after]);
  if (SALE[kind] !== undefined) spec.push(['Sells for', money(SALE[kind]!)]);
  if (def.gun) {
    for (const mode of Object.values(def.gun.modes)) {
      spec.push([mode.name, `${Math.round(mode.tu * 100)}% of time units, accuracy ×${mode.accuracy}${mode.rounds > 1 ? `, ${mode.rounds} rounds` : ''}`]);
    }
    spec.push(['Hands', def.gun.twoHanded ? 'two: less steady with the other hand full' : 'one: the other stays free']);
    spec.push(['Loads', def.gun.clips.length ? def.gun.clips.map((c) => GEAR[c].name).join(', ') : `nothing: it makes its own rounds, about ${def.gun.damage ?? '?'} damage a hit`]);
  }
  if (def.ammo) {
    const a = def.ammo;
    spec.push(['Rounds', String(a.rounds)], ['Damage', `about ${a.damage}, from ${Math.round(a.damage / 2)} to ${Math.round(a.damage * 1.5)}`]);
    spec.push(['Effect', a.effect === 'pierce' ? 'armour-piercing: armour counts half' : a.effect === 'blast' ? 'goes off where it stops' : 'plain']);
    if (a.blast) spec.push(['Blast', `${BLAST[a.blast.kind]}, ${a.blast.damage} damage, ${a.blast.radius} cells across`]);
    spec.push(['For', GEAR[a.gun].name]);
  }
  if (def.explosive) {
    const b = def.explosive.blast;
    spec.push(['Blast', `${BLAST[b.kind]}, ${b.kind === 'smoke' ? 'no damage' : `${b.damage} damage`}, ${b.radius} cells across`]);
    if (b.breaks) spec.push(['Breaks', `cover weaker than ${b.breaks}`]);
    spec.push(['Goes off', def.explosive.proximity ? 'when anyone moves next to it, once armed' : 'when its fuse burns down']);
  }
  return spec;
}

function craft(kind: CraftKind): Spec {
  const def = CRAFT[kind];
  const spec: Spec = [
    ['Role', def.role],
    ['Speed', `${def.speed.toLocaleString('en-US')} km/h`],
    ['In the air', `${def.fuel / 3600} hours on full tanks, ${money(def.fuelCost)} an hour`],
    ['Hull', String(def.hull)],
  ];
  if (def.bays) spec.push(['Weapon bays', `${def.bays}${def.armed.some(Boolean) ? `: comes with ${def.armed.filter(Boolean).map((w) => AIR_WEAPONS[w!].name).join(' and ')}` : ', empty'}`]);
  if (def.seats) spec.push(['Seats', String(def.seats)], ['Hold', `${def.hold} things`]);
  if (def.leased) spec.push(['Leased', `${money(def.monthly)} a month, and ${money(DELIVERY)} to bring it; here in five days`]);
  else spec.push(...made(kind), ['Upkeep', `${money(def.monthly)} a month`]);
  return spec;
}

function airWeapon(id: AirWeaponId): Spec {
  const w = AIR_WEAPONS[id];
  const spec: Spec = [
    ['Reach', km(w.range)],
    ['Damage', `about ${w.damage} a hit`],
    ['Accuracy', `${Math.round(w.accuracy * 100)}%, before the target dodges`],
    ['Fires', `every ${w.reload} seconds`],
    ['A bay holds', `${w.rounds} ${w.roundsItem ? (w.pack > 1 ? 'rounds' : 'missiles') : 'shots between charges'}`],
  ];
  if (w.price) spec.push(['Bought', `${money(w.price)}; ${w.pack > 1 ? `${w.pack} rounds` : 'a missile'} ${money(w.roundPrice)}`]);
  spec.push(...made(id));
  if (!w.roundsItem) spec.push(['Rounds', 'none: charged at the base while the craft is rearmed']);
  return spec;
}

/** What each room adds to the base. */
const PROVIDES: Record<FacilityKind, string> = {
  lift: 'the way in: everything else is built off it',
  hangar: 'room for one aircraft',
  quarters: 'beds for 20',
  stores: 'shelves for 50 pieces of gear',
  lab: 'benches for 10 scientists',
  workshop: 'benches for 10 engineers',
  radar: `radar to ${km(3200)}`,
  longRadar: `radar to ${km(4800)}, a little less sure`,
  deepRadar: `radar to ${km(5500)}, and far surer`,
  defence: '25 to the base\'s defence against a raid',
  containment: 'cells for 10 hostiles taken alive',
  psiLab: 'psi training for 10 operatives a month',
};

function room(kind: FacilityKind): Spec {
  const def = FACILITIES[kind];
  return [
    ['Size', def.size === 2 ? 'two cells by two' : 'one cell'],
    ['Adds', PROVIDES[kind]],
    ['Built', `${money(def.cost)}, in ${def.days} days`],
    ['Upkeep', `${money(def.upkeep)} a month`],
    ...(def.after ? [['Built after', projectById(def.after)?.name ?? def.after] as [string, string]] : []),
  ];
}

function hostile(kind: 'skitter' | 'warder' | 'drifter'): Spec {
  const s = HOSTILE_STATS[kind];
  const arms = ARMS[kind];
  return [
    ['Health', range(s.health)],
    ['Time units', range(s.timeUnits)],
    ['Reactions', `${range(s.reactions)}, more on a harder level`],
    ['Accuracy', `${range(s.accuracy)}, more on a harder level`],
    ['Bravery', range(s.bravery)],
    ['Armour', armour(KINDS[kind].armor)],
    ['Carries', `${GEAR[arms.gun].name}, with ${GEAR[arms.clip].name.toLowerCase()}s`],
    ['Psi', `strength ${HOSTILE_PSI[kind].strength}${HOSTILE_PSI[kind].skill ? `, skill ${HOSTILE_PSI[kind].skill}` : ''}`],
    ...(KINDS[kind].flies ? [['Moves', 'flies: up and down, and over what is in the way'] as [string, string]] : []),
  ];
}

function intruder(kind: IntruderKind): Spec {
  const def = INTRUDERS[kind];
  const w = def.weapon;
  return [
    ['Size', def.size],
    ['Flies', `${def.altitude}, at ${def.speed.toLocaleString('en-US')} km/h`],
    ['Hull', String(def.hull)],
    ['Weapon', `${w.name}: reaches ${km(w.range)}, about ${w.damage} a hit, every ${w.reload} seconds`],
    ['To hit it', def.evasion < 1 ? `hard: ${Math.round((1 - def.evasion) * 100)}% fewer hits` : def.evasion > 1 ? 'easy: it is big' : 'as anything else'],
    ['Seen on radar', `${Math.round(def.detect * 100)}% of the time, at each look`],
    ['Crew', `${range(def.crew.crash)} after a crash, ${range(def.crew.landing)} landed`],
    ['Alloy aboard', String(def.alloys)],
    ['Comes from', COMES_FROM[kind] === 0 ? 'the first month' : `the ${['first', 'second', 'third', 'fourth', 'fifth', 'sixth'][COMES_FROM[kind]]} month`],
  ];
}

function finding(id: string): Spec {
  const p = projectById(id);
  if (!p) return [];
  const opened = opens(id);
  return [
    ['Does', p.effect],
    ['Work', `${p.days} scientist-days`],
    ['Uses up', materials(p.uses)],
    ['After', p.after.map((a) => projectById(a)?.name ?? a).join(', ') || 'nothing'],
    ['Opened', [...opened.things, ...opened.projects].join(', ') || 'nothing more'],
  ];
}

/** The figures for an archive entry, by its key ("gear:carbine", "craft:kestrel", "finding:core"). */
export function specOf(key: string): Spec {
  const [group, id] = key.split(':') as [string, string];
  switch (group) {
    case 'gear': return gear(id as ItemKind);
    case 'craft': return craft(id as CraftKind);
    case 'air': return airWeapon(id as AirWeaponId);
    case 'room': return room(id as FacilityKind);
    case 'hostile': return hostile(id as 'skitter' | 'warder' | 'drifter');
    case 'intruder': return intruder(id as IntruderKind);
    case 'finding': return finding(id);
    case 'vest': {
      const v = id as 'alloy' | 'flight';
      return [['Armour', armour(VESTS[v])], ...made(v === 'alloy' ? 'alloyVest' : 'flightSuit')];
    }
    default: return [];
  }
}
