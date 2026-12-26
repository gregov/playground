/* The guide for a first campaign, in three parts as the manual's tutorials go: the map and a first
 * interception; a first mission on the ground; then the base, arming a fighter, research and buying in.
 * Each step says what to do and knows, from the state of the game, when it has been done; a step with
 * nothing to do has a button instead. The campaign remembers the step it has reached, so a saved game
 * takes the guide up where it was. Nothing here makes anything happen in the game: it only watches. */

import type { Campaign, World } from '../state/types.ts';
import { CRAFT } from './fleet.ts';
import { here } from './here.ts';
import { onLandingZone } from './mission.ts';

/** What the screen shows, which the game's state does not say. */
export interface GuideView {
  screen: 'map' | 'ground' | 'base';
}

export interface GuideStep {
  /** Which part of the guide it belongs to. */
  part: 'The map' | 'On the ground' | 'The base';
  text: (campaign: Campaign) => string;
  /** Has it been done? A step without this one waits for its button. */
  done?: (campaign: Campaign, view: GuideView) => boolean;
  /** The label of the button that moves a step without a test on. */
  button?: string;
  /** The step after this one; null for the end. */
  then: (campaign: Campaign) => string | null;
  /** What is different about it in quick mode. */
  quick?: { text: (campaign: Campaign) => string; button?: string; done?: undefined };
}

/** The step a campaign has reached, as its mode has it. */
export function guideStep(campaign: Campaign): GuideStep | undefined {
  const step = campaign.guide ? GUIDE[campaign.guide] : undefined;
  return step?.quick && campaign.world?.quick ? { ...step, ...step.quick } : step;
}

export const GUIDE_START = 'welcome';

const knownSite = (world: World): boolean => world.sites.some((s) => s.known);
const transportOut = (world: World): boolean => world.craft.some((c) => CRAFT[c.kind].seats > 0 && c.target?.kind === 'site');
const chasing = (world: World): boolean => world.craft.some((c) => c.target?.kind === 'intruder');

export const GUIDE: Record<string, GuideStep> = {
  welcome: {
    part: 'The map',
    text: (c) => `This is the world as it is now, day and night. The green ring round ${c.world ? here(c.world).name : 'the base'} is how far its radar reaches. Drag to turn the globe, use the wheel to zoom. On the left are the aircraft in the hangars and the roster; at the top, the clock.`,
    button: 'Go on',
    then: () => 'clock',
  },
  clock: {
    part: 'The map',
    text: () => 'Start the clock: press 4, or click 30 MIN at the top, for half an hour of the world every second. Something will come. When the radar picks it up, the clock slows down by itself.',
    done: (c) => (c.world?.intruders.some((i) => i.detected) ?? false) || chasing(c.world!) || c.world!.dogfights.length > 0,
    then: (c) => (chasing(c.world!) || c.world!.dogfights.length > 0 ? 'chase' : 'send'),
  },
  send: {
    part: 'The map',
    text: () => 'A contact. It is selected, and the panel on the right says what it is, how high and how fast. Send a Kestrel after it: click SEND beside one. A Kestrel is faster than a dart, but not by much.',
    done: (c) => chasing(c.world!) || c.world!.dogfights.length > 0,
    then: () => 'chase',
  },
  chase: {
    part: 'The map',
    text: () => 'The Kestrel is on its way. Keep the clock running. When it is within 40 km of the contact, the interception opens. If the radar loses it, the pilot asks what to do: go where it was last seen.',
    done: (c) => c.world!.dogfights.length > 0 || (!chasing(c.world!) && knownSite(c.world!)),
    then: (c) => (c.world!.dogfights.length > 0 ? 'fight' : knownSite(c.world!) ? 'wreck' : 'again'),
  },
  fight: {
    part: 'The map',
    text: () => 'The interception is about one number: the gap. STANDARD closes until both weapons reach. Click the AMRAAM to hold it: a missile can blow a dart to nothing, while one brought down by the cannon leaves a wreck to visit. When it is over, close the window.',
    done: (c) => c.world!.dogfights.length === 0,
    then: (c) => (knownSite(c.world!) ? 'wreck' : chasing(c.world!) ? 'chase' : 'again'),
  },
  again: {
    part: 'The map',
    text: () => 'Nothing to walk up to this time. Keep the clock running: there will be another, and the radar will stop the clock when it comes. Send a fighter after it as before.',
    done: (c) => c.world!.dogfights.length > 0 || knownSite(c.world!),
    then: (c) => (c.world!.dogfights.length > 0 ? 'fight' : 'wreck'),
  },
  wreck: {
    part: 'The map',
    text: () => 'Something is on the ground. Click it on the globe (or in the list on the right), and send the Heron: it takes the squad, eight operatives picked in the base. It is slower than a fighter, so let the clock run.',
    done: (c) => transportOut(c.world!) || c.mission !== null,
    then: (c) => (c.mission ? 'walk' : 'flight'),
  },
  flight: {
    part: 'The map',
    text: () => 'The Heron is on its way. When it is over the site, a window asks whether to put the squad down. Do.',
    done: (c) => c.mission !== null,
    then: () => 'walk',
  },
  walk: {
    part: 'On the ground',
    text: () => 'The squad is on the landing zone, where the Heron stands. Click an operative to pick them, then click a tile to walk there. Walking, turning, kneeling and firing all use time units, the first bar at the bottom. Nobody can see far: what is dark has not been seen.',
    done: (c) => c.mission !== null && c.mission.units.some((u) => u.faction === 'squad' && !onLandingZone(c.mission!, u)),
    then: () => 'turn',
  },
  turn: {
    part: 'On the ground',
    text: () => 'When everyone has done what they can, end the turn: press Enter, or END TURN at the bottom right. Then the others move. Anyone who kept time units back, and sees one of them, may fire on their own.',
    done: (c) => c.mission === null || c.mission.turn > 1,
    then: (c) => (c.mission ? 'shoot' : 'home'),
    quick: { text: () => 'A click moves the whole squad while nobody is in sight; Shift+click, one operative. OVERWATCH keeps a shot ready. When everyone has done what they can, end the turn: press Enter, or END TURN at the bottom right. Then the others move. Anyone who kept time units back, and sees one of them, may fire on their own.' },
  },
  shoot: {
    part: 'On the ground',
    text: () => 'Find them. When one is in sight, click it to fire: the panel shows the chance of a hit. Z is a snap shot, X an aimed one, slower and surer, V a burst. Kneeling (K) steadies the aim. A grenade is primed with J and thrown with B.',
    done: (c) => c.mission === null || c.mission.stats.shots > 0,
    then: (c) => (c.mission ? 'finish' : 'home'),
  },
  finish: {
    part: 'On the ground',
    text: () => 'The mission is won when the crew is down. It can also be given up: Esc, then Withdraw, takes off with whoever is on the landing zone, and leaves everyone else behind.',
    done: (c) => c.mission === null,
    then: () => 'home',
  },
  home: {
    part: 'The base',
    text: () => 'Back on the map, with whoever came home. What the squad brought back is on the shelves. Go down into the base: press B, or the BASE button at the top right.',
    done: (_c, view) => view.screen === 'base',
    then: () => 'arm',
  },
  arm: {
    part: 'The base',
    text: () => 'The base from above: each room, and what it does when you click it. Open the HANGAR tab (3) and pick a Kestrel. It has two weapon bays: press one, and put the AIM-9X Sidewinder on the shelves in it. It reaches twice as far as the cannon.',
    done: (c) => c.world!.craft.some((craft) => craft.weapons.includes('sidewinder')),
    then: () => 'research',
  },
  research: {
    part: 'The base',
    text: () => 'Now RESEARCH (4). The tree shows every project and what it follows. Pick one that can be started and start it: every free scientist goes on it. Some need something brought home from a site, and use it up; the panel says what. Several can run at once.',
    done: (c) => here(c.world!).research.length > 0,
    then: () => 'buy',
    quick: { text: () => 'Now RESEARCH (4). The tree shows every project and what it follows. The scientists keep themselves busy, on the shortest project first. To choose for them, pick one that can be started and press START IT: they all go on it. Some need something brought home from a site, and use it up; the panel says what.', button: 'Go on', done: undefined },
  },
  buy: {
    part: 'The base',
    text: () => 'Last, the WORKSHOP (5). Its list holds everything the base keeps: the workshop makes what research has made possible, and the rest is bought in there, and comes in a day or two. Buy something: grenades, say. What is not needed, and not in a kit, can be sold.',
    done: (c) => c.world!.ledger.purchases > 0 || here(c.world!).arrivals.some((a) => a.what === 'goods'),
    then: () => 'end',
    quick: { text: () => 'Last, the WORKSHOP (5). Its list holds everything the base keeps: the workshop makes what research has made possible, and the rest is bought in there, and comes in a day or two. What the kits and the fighters are short of is ordered by itself; the rest is up to you. What is not needed, and not in a kit, can be sold.', button: 'Go on', done: undefined },
  },
  end: {
    part: 'The base',
    text: () => 'That is all the guide has to say. The rest, new rooms, more people, the squad\'s kit and the month\'s report, is in the tabs and on the map. The regions pay for as long as they think the unit is worth it.',
    button: 'Close the guide',
    then: () => null,
  },
};

/** Moves the guide on as far as what has been done allows. Returns true if it moved. */
export function followGuide(campaign: Campaign, view: GuideView): boolean {
  let moved = false;
  for (let n = 0; n < 4; n++) {
    const step = guideStep(campaign);
    if (!step?.done || !campaign.world || !step.done(campaign, view)) break;
    campaign.guide = step.then(campaign);
    moved = true;
  }
  return moved;
}

/** The button of a step without a test has been pressed. */
export function guideButton(campaign: Campaign): void {
  const step = guideStep(campaign);
  if (step && !step.done) campaign.guide = step.then(campaign);
}
