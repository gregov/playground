/* What the hidden developer menu starts (ui/shell.ts, opened with the ` key or ?dev in the address): any kind of mission
 * on its own, as a skirmish is, and a campaign taken up at any stage of its development, with what the laboratories,
 * the workshop and the hangars would have by then. Nothing here is reached by playing. */

import type { Campaign, CraftKind, FacilityKind, GameState, IntruderKind, MissionKind } from '../state/types.ts';
import { makeRng } from '../state/rng.ts';
import { GRID, build, canPlace, refreshBase, starterBase } from './base.ts';
import { crewAt, newCampaign } from './campaign.ts';
import { CRAFT, INTRUDERS } from './fleet.ts';
import { here } from './here.ts';
import { FAIR } from './levels.ts';
import { INVESTIGATOR_KIT, type Loadout, SKIRMISH_KITS, missionFor, recruit } from './mission.ts';
import { RANKS } from './ranks.ts';
import { starterKits } from './roster.ts';
import { makeCraft, monthOf, note } from './world.ts';

/* ---------- a mission on its own ---------- */

export interface DevMission {
  kind: MissionKind;
  /** For a mission with a craft on the ground: which, and whether it landed whole or came down. */
  craft: IntruderKind;
  landed: boolean;
  night: boolean;
  /** How far into a campaign the crew is: later months bring more of them, and the ones that fly. */
  months: number;
}

export const DEV_MISSION_NAMES: Record<MissionKind, string> = {
  wreck: 'A craft on the ground', terror: 'A town under attack', outpost: 'An outpost, underground',
  infiltration: 'An outpost hidden in a town', defence: 'A raid on the base',
};

/** A mission of the kind asked for, with the squad of a skirmish. */
export function devMission(seed: number, spec: DevMission, quick = false): GameState {
  const names = makeRng((seed ^ 0x51f15e5) >>> 0);
  const taken = new Set<string>();
  // the skirmish's own four, made again in the same way
  const loads: Loadout[] = [0, 1, 2, 3].map((id) => {
    const soldier = recruit(names, id, taken);
    soldier.rank = RANKS[id === 0 ? 2 : 1];
    return { soldier, kit: SKIRMISH_KITS[id]!, vest: 'field' as const };
  });
  // into a town where one of their outposts is hidden: two investigators, in front of the four
  if (spec.kind === 'infiltration') {
    for (const id of [4, 5]) {
      const soldier = recruit(names, id, taken, 1, true);
      soldier.rank = RANKS[1];
      loads.unshift({ soldier, kit: INVESTIGATOR_KIT, vest: 'field' });
    }
  }
  const hidden = spec.kind === 'outpost' || spec.kind === 'infiltration';
  const cause = spec.kind === 'terror' ? 'terror' : hidden ? 'outpost' : spec.landed ? 'landing' : 'crash';
  const crew = crewAt({ kind: spec.craft, cause }, FAIR, spec.months);
  const { mission, rng } = missionFor(seed, loads, spec.kind === 'defence' ? { ...crew, warders: crew.warders + 1, skitters: crew.skitters + 2 } : crew, {
    hold: ['carbineClip', 'carbineClip', 'grenade'], kind: spec.kind, quick, alloys: hidden ? 60 : INTRUDERS[spec.craft].alloys,
    ...(spec.kind === 'defence' ? { facilities: starterBase() } : {}),
    site: { terrain: spec.kind === 'terror' ? 'town' : 'farmland', craft: { kind: spec.craft, landed: spec.landed }, night: spec.night },
  });
  return { version: 5, rng, mission };
}

/* ---------- a campaign at a stage ---------- */

export interface Phase {
  id: string;
  name: string;
  text: string;
  /** Whole months into the campaign. */
  months: number;
  /** Everything the laboratories have finished by then. */
  research: readonly string[];
  /** Rooms built besides the first base's. */
  rooms: readonly FacilityKind[];
  craft: readonly CraftKind[];
  funds: number;
  operatives: number;
  scientists: number;
  engineers: number;
  /** On the shelves, besides what a campaign starts with. */
  stores: Readonly<Record<string, number>>;
}

const EARLY = ['skitter', 'sensor', 'needler'];
const AUTOPSIES = [...EARLY, 'warder', 'alloy', 'skitterLive'];
const MIDDLE = [...AUTOPSIES, 'core', 'lance', 'warderLive', 'drifter', 'beam'];
const LATE = [...MIDDLE, 'engines', 'drifterLive', 'flight', 'psionics', 'deepRadar'];
const EVERYTHING = [...LATE, 'psiLens', 'beamCannon', 'signal'];

export const PHASES: readonly Phase[] = [
  {
    id: 'dawn', name: 'Day one', text: 'As a campaign begins: nothing known, nothing built but the first base.',
    months: 0, research: [], rooms: [], craft: [], funds: 1200, operatives: 8, scientists: 4, engineers: 4, stores: {},
  },
  {
    id: 'contact', name: 'First contact', text: 'A month in: the first autopsies done, a motion sensor and a needler understood.',
    months: 1, research: EARLY, rooms: ['containment'], craft: [], funds: 1500, operatives: 10, scientists: 6, engineers: 5,
    stores: { alloys: 6, skitter: 1, needler: 1 },
  },
  {
    id: 'alloy', name: 'Their alloy', text: 'Three months: the warder and the skitter known, alloy to work with, a live skitter interrogated.',
    months: 3, research: AUTOPSIES, rooms: ['containment', 'longRadar', 'stores'], craft: [], funds: 2200, operatives: 12, scientists: 8, engineers: 8,
    stores: { alloys: 30, warder: 1, alloyVest: 4, liveSkitter: 1 },
  },
  {
    id: 'power', name: 'Their power', text: 'Six months: a power source understood, the lance, beam weapons, the drifter\'s autopsy; the raiders of the late months are about.',
    months: 6, research: MIDDLE, rooms: ['containment', 'longRadar', 'stores', 'defence', 'lab', 'quarters'], craft: [], funds: 3000, operatives: 14, scientists: 12, engineers: 10,
    stores: { alloys: 50, cores: 2, alloyVest: 8, lance: 1, drifter: 1 },
  },
  {
    id: 'flight', name: 'Their flight', text: 'Nine months: their engines and their flight understood, psionics begun, the deep radar and the first of the new aircraft.',
    months: 9, research: LATE, rooms: ['containment', 'longRadar', 'deepRadar', 'psiLab', 'stores', 'defence', 'lab', 'quarters', 'workshop', 'hangar'], craft: ['merlin'],
    funds: 4200, operatives: 16, scientists: 16, engineers: 14, stores: { alloys: 80, cores: 3, alloyVest: 12, flightSuit: 4 },
  },
  {
    id: 'end', name: 'The last months', text: 'Fourteen months: everything known and built, the beam cannon, the psi lens and where they come from.',
    months: 14, research: EVERYTHING, rooms: ['containment', 'longRadar', 'deepRadar', 'psiLab', 'stores', 'stores', 'defence', 'lab', 'quarters', 'workshop', 'hangar', 'hangar'],
    craft: ['merlin', 'condor'], funds: 6000, operatives: 20, scientists: 20, engineers: 20,
    stores: { alloys: 120, cores: 4, alloyVest: 16, flightSuit: 8, beamer: 2, beamCannon: 2, psiLens: 2 },
  },
];

const DAY = 86_400_000;

/** A campaign as it would be at a stage of its development: the date, what is known, what is built, who and what there is
 *  at the base, the aircraft in the hangars. Its base is placed (in the Alps, as every campaign made behind the title is). */
export function campaignAtPhase(seed: number, phaseId: string, quick = false): Campaign {
  const phase = PHASES.find((p) => p.id === phaseId) ?? PHASES[0]!;
  const campaign = newCampaign(seed, { quick });
  const world = campaign.world!;
  world.nextRaid = world.started + (1 + phase.months * 30) * DAY + 6 * 3_600_000;
  world.time = world.started + phase.months * 30.5 * DAY;
  world.month = monthOf(world.time);
  world.research.done.push(...phase.research);
  world.tally = { downed: phase.months * 2, escaped: phase.months, won: phase.months, lost: Math.floor(phase.months / 4) };
  const base = here(world);
  base.staff = { scientists: phase.scientists, engineers: phase.engineers };

  // the people: more operatives, in the starter kits, a few of them promoted
  const rng = makeRng((seed ^ 0xa5a5) >>> 0);
  const taken = new Set(world.soldiers.map((s) => s.name.split(' ').pop()!));
  const kits = starterKits(phase.operatives);
  for (let id = world.soldiers.length; id < phase.operatives; id++) {
    world.soldiers.push({ ...recruit(rng, id, taken), squad: false, kit: kits[id]! });
  }
  world.soldiers.forEach((s, n) => {
    s.kills = phase.months * (n % 3);
    s.missions = Math.floor(phase.months * ((n % 4) + 1) / 2);
    if (phase.months >= 6 && n < 2) s.rank = RANKS[Math.min(RANKS.length - 1, 2 + (n % 2))]!;
  });

  // the rooms and the hangars they call for: built at once, joined on to the base, wherever there is room
  world.funds = 1_000_000;
  const place = (kind: FacilityKind): void => {
    for (let y = 0; y < GRID; y++) {
      for (let x = 0; x < GRID; x++) {
        if (canPlace(world, kind, x, y) === null) {
          build(world, kind, x, y);
          base.facilities.at(-1)!.doneAt = 0;
          return;
        }
      }
    }
  };
  // the hangars first: they are the ones that need a block of four cells
  for (const kind of [...phase.rooms].sort((a, b) => Number(b === 'hangar') - Number(a === 'hangar'))) place(kind);
  for (const kind of phase.craft) {
    // one hangar more for each aircraft, besides those the base has
    if (CRAFT[kind] && base.facilities.filter((f) => f.kind === 'hangar').length <= world.craft.length) place('hangar');
    const craft = makeCraft(world.nextId++, kind, `${CRAFT[kind].name} ${world.craft.filter((c) => c.kind === kind).length + 1}`, base);
    craft.weapons = craft.weapons.map((w, n) => (CRAFT[kind].bays ? (n === 0 ? 'amraam' : 'sidewinder') : w));
    craft.ammo = craft.weapons.map((w) => (w === 'amraam' || w === 'sidewinder' ? 4 : 0));
    world.craft.push(craft);
  }
  for (const [item, n] of Object.entries(phase.stores)) base.stores[item] = (base.stores[item] ?? 0) + n;
  world.funds = phase.funds;
  refreshBase(world);
  world.log = [];
  note(world, `Developer menu: the campaign taken up at "${phase.name}".`, 'warn');
  return campaign;
}
