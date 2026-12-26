# Role & Objective
You are a senior game developer and software architect. Your task is to build a game using **TypeScript, Vite, HTML5 Canvas (or PixiJS), and Tailwind CSS** (for menus/HUDs). 

Do not use external image or audio assets. Generate all visuals procedurally (crisp isometric canvas sprites, vector/pixel silhouettes, and procedural Web Audio API sound effects) so the game runs out of the box with zero broken assets.

# Core Architecture
Separate the codebase cleanly into:
1. `src/state/`: Pure TypeScript game state (serializable to `localStorage` for Save/Load).
2. `src/engine/`: Core simulation logic (Geoscape clock, LoS/Raycasting, A* pathfinding, combat math, alien AI).
3. `src/render/`: Canvas/Isometric rendering engine and camera controls (pan, zoom, elevation levels).
4. `src/ui/`: Retro 1994 tactical UI overlays (beveled panels, high-contrast tactical greens/ambers/reds, monospace/pixel typography).

# Game Layers & Mechanics

## 1. Geoscape (Strategic Layer)
- **World Map:** Interactive 2D/pseudo-3D globe with continents, countries, and day/night terminator line.
- **Time Controls:** Pause, 5 Sec, 1 Min, 5 Min, 30 Min, 1 Hour, 1 Day.
- **UFO Activity:** Spawn UFOs on missions (Scout, Harvester). Bases with Radar Systems detect them within range.
- **Interception:** Dispatch Skyranger (troop transport) or Interceptor (fighter) from base hangars. Include a classic tactical dogfight mini-panel (Standoff, Cautious, Aggressive, Disengage) with weapon range bars and damage states.
- **Economy:** Monthly council funding based on country satisfaction (drops if UFOs are ignored or terror missions fail).

## 2. Base Management
- **6x6 Base Grid:** Start with an Access Lift, Hangar, Living Quarters, General Stores, Laboratory, Workshop, and Small Radar. Allow constructing new facilities with build times and monthly maintenance costs.
- **Personnel:** Hire/manage Soldiers (with randomized stats: Time Units, Stamina, Health, Bravery, Reactions, Firing Accuracy), Scientists, and Engineers.
- **Research & Manufacturing:** Tech tree starting with Alien Alloys, Laser Weapons, and Sectoid Autopsy. Engineers manufacture unlocked gear using funds and salvaged materials.

## 3. Battlescape (Isometric Turn-Based Tactical Layer)
- **Map & Grid:** Procedural isometric tile map (e.g., 30x30 tiles, 2–3 elevation levels) with a crashed/landed UFO, trees, walls, and destructible cover.
- **Time Units (TUs):** Every action costs TUs (moving, turning, kneeling, opening doors, firing, throwing grenades).
- **Vision & Fog of War:** True Line of Sight (LoS) with 3 states: Unexplored (black), Explored (dimmed), Visible (lit).
- **Combat System:**
  - Three firing modes per weapon: **Snap Shot** (low TU, low accuracy), **Aimed Shot** (high TU, high accuracy), **Auto Shot** (3-round burst).
  - **Projectile Physics:** Actual ballistic trajectories—missed shots can hit cover, walls, or other units.
  - **Reaction Fire:** Units with reserved TUs can interrupt and shoot moving enemies during the opponent's turn based on Reactions stat.
  - **Morale & Panic:** Taking casualties or seeing allies die lowers morale; units can panic (drop weapon, flee, or berserk).
- **Alien AI:** Implement at least 2 classic alien types (e.g., **Sectoid** and **Floater**) with patrol, take-cover, and flank behaviors.

# From the manual: still to do

Checked against the 1994 manual in `docs/` and the code as of phase 4 (2026-12-07). Everything above is
built, except where an item below says otherwise. As with the rest of the game, these are the
mechanics only: the names, the hostiles, the craft and the look stay Area 1207's own (see README).
Large items are marked **(big)**.

## Starting and running a campaign

- [x] **Difficulty**: five levels to choose from at the start. They set how bold and how accurate the
      hostiles are, and how often and how aggressively intruders come.
- [x] **Choosing where the base goes**: the campaign opens on the globe. Click on land to place the
      base and name it. The first base keeps the standard rooms, as in the manual; placing the access
      lift on an empty grid comes with *More bases*.
- [x] **Save slots**: ten named slots that show the game's date, in place of the single slot in
      `state/save.ts`.
- [x] **Renaming** operatives and the base.
- [x] **Settings**: how fast the view scrolls, shots fly, the squad walks and the hostiles walk
      (fixed constants such as `SHOT_SPEED` in `ui/game.ts` today).
- [x] **A guided first campaign**, following the manual's three tutorials in order: the map and a first
      interception, a first mission on the ground, then the base (arming a fighter, research, buying in).

## The map

- [x] **Lost contact**: when the radar loses a fighter's contact, offer *go to where it was last seen*
      (the fighter's own short-range radar may pick it up again), *patrol here* or *return*. Today the
      fighter just turns for home (`targetGone` in `engine/world.ts`). *Patrol* holds any craft over
      a point on the map, which is also how the others' bases are found (see below).
- [x] **Radar sweeps**: a radar looks round once every ten minutes, and each extra radar adds to the
      chance of picking a contact up. Today a second radar adds nothing (`capacityOf` only checks
      `count('radar') > 0`).
- [x] **Putting a fight on hold**: shrink the interception to an icon, so that the fighter shadows its
      contact while the clock runs, and resume the fight once the contact is over land. Today the
      world stops during a dogfight, so there is no waiting for a contact to leave the sea.
- [x] **Several fighters against one contact**, up to four at once (`world.dogfight` holds one).
- [x] **A fifth stance**: *standard*, between cautious and aggressive. It closes to the shortest
      weapon's reach and fires at the normal rate; *aggressive* then fires faster and takes more hits.
- [x] **Arming aircraft**: each fighter has two weapon bays, filled with weapons and rounds from the
      stores. Changing a weapon takes rearming time, and rounds are bought or made. The options are the
      cannon and the two missiles below.
- [x] **Fighter missiles**: replace the Javelin (`CRAFT.kestrel` in `engine/fleet.ts`) with two
      missiles: the **AIM-9X Sidewinder**, short-range, and the **AIM-120D AMRAAM**, long-range. Set
      their numbers so that the Sidewinder outranges a dart (16 km) but not a barge (34 km), and the
      AMRAAM outranges both, as the Javelin does at 42 km. Saves made before the change hold two
      entries in `craft.ammo`, so pad them on load. Update the test that expects `'Javelin'` in
      `tests/world.test.ts`, and the interception paragraph of the README.
- [x] **Aircraft in the month's costs**: craft leased by the month, and fuel and repairs paid for,
      instead of bought outright.
- [x] **Graphs**: month by month, intruder activity and the unit's activity by region, income by
      region, and the finances (income, spending, upkeep, balance, score). Needs a monthly history
      kept in `World`.
- [x] **A funding table** that can be opened at any time: what each region pays, and how that changed
      last month.
- [x] **A monthly rating**: a score built from interceptions, missions, research completed and hostile
      activity, with a verdict from the regions in the month's report. Today the score only moves with
      region mood (`sway`).
- [x] **Regions that quit**: a region the others have reached can make a deal with them and stop
      paying for good. Random events (a change of government, a recession) move funding as well.
- [x] **Contact details**: when a contact is picked up, show its size, altitude and heading as well as
      its speed and reach, with a button that centres the globe on it and sets the clock to 5 seconds.
- [x] **Separate aircraft statuses**: refuelling, rearming and under repair, instead of the single
      *refit*.
- [x] **Two tiers of geography**: large areas for the activity graphs, with the funding countries
      inside them. Today there is one tier, the eleven regions.
- [x] **A breakdown of the month's costs**: by aircraft, by kind of staff and by room.

## New kinds of mission (big)

- [x] **Terror**: a third errand, against a city. The site is a town with civilians, who run and can
      be killed by either side. Civilians saved add to the score; a failed mission can make the region
      quit.
- [x] **Their bases**: the others build bases on the ground, and a craft patrolling overhead can find
      one. Attacking a base is a mission underground; pulling out saves only those still in the
      rooms where they started.
- [x] **Raids on the unit's base**: once the others find it, they attack it. The fight takes place on
      a map built from the base's own grid, with no transport, and pulling out gives up the base. The
      **missile defence** room (built already, with its rating on the base screen) fires at the raider
      on its way in and can shoot it down first.
- [x] **Landed or crashed**: a craft taken intact on the ground has its full crew and nothing broken.
      A wreck has fewer survivors and damaged parts.
- [x] **Different ground**: terrain that depends on where the site is on the globe (desert, forest,
      farmland, snow, jungle, mountains, town), a wreck laid out by intruder kind, and night battles
      when it is night there, with lit and dark tiles. Today every site is built the same way.

## The base

- [x] **The manual's set of rooms**: the same number of room kinds as the manual, each with an
      equivalent function, under Area 1207's own names. That means ten kinds that can be built from the
      start, as in the manual's build list, plus rooms unlocked by research. Today there are nine kinds
      (`FACILITIES` in `engine/base.ts`), and one of them, the infirmary, has no equivalent.

  | Room | Change | What it does |
  | --- | --- | --- |
  | Lift | as it is | the way in; every room has to connect to it |
  | Living quarters | as it is | beds |
  | Laboratory | as it is | benches for scientists |
  | Workshop | as it is | benches for engineers |
  | Stores | as it is | shelves for gear and salvage |
  | Hangar | as it is | room for one aircraft |
  | Radar | as it is | the short-range radar |
  | Long-range radar | new, from the start | reaches half as far again as the radar (the manual's two are 300 and 450 nautical miles), costs more |
  | Missile defence | new, from the start | fires at a craft coming to raid the base, and adds to the base's defence rating (see *Raids on the unit's base*) |
  | Containment | new, from the start | holds hostiles brought back alive; without it they die (see *Stunning and capture alive*) |
  | Deep radar | as it is, after research | the better detection, based on their technology, that the manual says research brings |
  | Psi lab | new, after research | trains operatives' psi skill each month (see *Psionics*) |
  | Infirmary | removed | no equivalent in the manual: the wounded mend at a single rate. Saves that have one get it refunded, or turned into living quarters |

  Update the room table in the README to match.
- [x] **More bases (big)**: up to eight, each with its own grid, staff, stores and craft. What a new
      base costs depends on where it goes. A new base starts as an empty grid: the player places its
      access lift, and builds the rest round it. **Transfers** move people, gear and craft between bases,
      at a cost and with a travel time.
- [x] **Research in parallel**: several projects at once, with scientists assigned to each, within
      the lab space. Progress is shown as a word (poor, average, good, excellent), not exact hours.
      When a project finishes, list what it unlocks and offer to start the next one.
- [x] **The workshop in parallel**: several jobs, with engineers assigned to each, a quantity for each
      and a time left, within the workshop space.
- [x] **Selling**: salvage, spare gear and things the workshop has made.
- [x] **Deliveries**: whatever is bought arrives after some days, not at once (`buy` in
      `engine/tech.ts`), and is listed with the other arrivals.
- [x] **More to buy**: everything marked *bought* in *The manual's weapons and gear* (see *On the
      ground*), with ammunition sold separately from the guns.
- [x] **Aircraft from the workshop**: once researched, a faster fighter that can catch a dart, and a
      transport with more seats.
- [x] **A bigger squad**: the manual's transport lands eight, and the Heron seats four. A heavy weapon
      platform takes four seats, and the gear loaded on board takes space.
- [x] **An archive**: an in-game reference that fills up as research is completed (aircraft and their
      weapons, gear, rooms, hostiles, intruders, what interrogations revealed). Finishing a project
      opens its entry.
- [x] **Operative records**: the days left until they are fit and the aircraft they are assigned to,
      with previous and next buttons to step through the roster.

## On the ground

- [x] **Inventory (big)**: two hands, plus belt, pockets, a backpack and the ground underfoot. Moving
      an item costs time units (more when it comes out of the backpack). Items can be picked up from
      the ground: a fallen comrade's weapon, or a hostile's. The loadout screen before landing works
      the same way.
- [x] **Ammunition and reloading**: weapons take clips, and reloading costs time units. Weapons are
      loaded and unloaded on the loadout screen. A two-handed weapon fired with the other hand full
      is less accurate.
- [x] **The manual's weapons and gear**: the same range as the manual, with the same functions, under
      Area 1207's own names (new names are proposals). Today an operative carries a carbine or a beam
      carbine, a field vest or an alloy vest, and up to two grenades (`WeaponId` in `state/types.ts`,
      `engine/roster.ts`). How each one works is in the items that follow; this is the list.

  | Item | Kind | What it does | How the unit gets it |
  | --- | --- | --- | --- |
  | Sidearm | gun, one hand | light, short reach, snap and aimed shots; leaves the other hand free | bought |
  | Carbine | gun, two hands | the standard weapon: snap, aimed and burst | exists; bought |
  | Heavy gun | gun, two hands | slow and heavy, hits hard; armour-piercing, explosive or incendiary rounds | bought |
  | Rocket launcher | gun, two hands | one rocket at a time with a large blast, so even a snap shot is worth taking | bought, with its rockets |
  | Beam carbine | gun, two hands | more damage, from *beam weapons* research | exists; made in the workshop |
  | Their weapons (needler, lance) | gun | picked up on a site; once researched, carried by operatives and their charges made | salvaged, then made |
  | Clips and rounds | ammunition | one kind for each gun, loaded in the hand (see *Ammunition and reloading*) | bought, or made for their weapons |
  | Grenade | explosive | thrown or dropped, with a fuse of 0 to 23 turns | exists; bought |
  | Proximity mine | explosive | goes off when anything moves next to it, so it is thrown, never carried primed | bought |
  | Demolition charge | explosive | a large timed blast, too heavy to throw far: for walls, doors and the wreck's hull | bought |
  | Smoke grenade | explosive | a cloud that blocks sight for some turns and deals stun damage (see *Smoke and fire*) | bought |
  | Stun baton | melee | stun damage only, to take a hostile alive (see *Stunning and capture alive*) | bought |
  | Medkit | kit | stops bleeding and gives health back, a few uses a mission (see *Wounds by body part*) | bought |
  | Motion sensor | kit | shows where something moved nearby, even through walls; using it costs time units | researched, then made |
  | Psi lens | kit | lets an operative with psi skill panic a hostile or take it over (see *Psionics*) | researched from their technology, then made |
  | Field vest | armour | standard issue | exists |
  | Alloy vest | armour | better, from *their alloy* research (see *Armour by side*) | exists; made in the workshop |
  | Flight suit | armour | armour that flies, with *up* and *down* orders (see *Flight*) | researched, then made |
  | Heavy weapon platform | vehicle | a cannon or rockets on tracks, with its own rounds (see *Heavy weapon platforms*) | bought |

  The manual's first squad lands with six main guns, one sidearm and one heavy gun, one grenade
  each, and spare ammunition. The unit's first squad should be equipped the same way.

  Done, except the psi lens, the flight suit and the heavy weapon platform, which come with
  *Psionics*, *Flight* and *Heavy weapon platforms*.
- [x] **Melee**: a *hit* order against a unit standing next to the attacker.
- [x] **Stunning and capture alive**: stun damage builds up against health and knocks a unit out, and
      it may come round a few turns later. A stun baton does this. A stunned hostile can be carried
      off and, if a **containment** room has been built, brought home alive for an **interrogation**
      research project. Without containment, it dies.
- [x] **Smoke and fire**: smoke grenades and incendiary rounds. Smoke blocks sight and deals stun
      damage to anyone breathing it. Fire burns for a few turns, hurts anyone standing in it, and
      spreads to crops and wood.
- [x] **Grenades with a fuse**: prime one for 0 to 23 turns, then throw it or drop it. Priming costs
      time units. A proximity mine goes off when anyone moves next to it. Today a grenade goes off
      where it lands.
- [x] **Throwing stats**: strength (how far) and throwing accuracy (how close to the aim). The
      12-tile limit becomes a function of strength and of the weight of what is thrown.
- [x] **Wounds by body part**: a hit can leave a bleeding wound that costs a point of health each
      turn. Head and arm wounds spoil accuracy, torso wounds slow energy recovery, leg wounds cut time
      units. A **medkit** stops the bleeding and restores health.
- [x] **Armour by side**: front, sides, back and underneath, so that a hit from behind or below gets
      through more easily.
- [x] **Experience**: what an operative does in a mission (shooting, throwing, being shot at, reaction
      fire) raises the matching stat afterwards. Reactions, accuracy, time units, throwing accuracy,
      psi skill, health, strength, energy and bravery can all grow this way.
- [x] **The manual's six ranks**: as many ranks as the manual, with the same rules, under Area 1207's
      own names. Today there are three names, handed out by place in the squad when an operative is
      recruited (`RANKS` in `engine/mission.ts`), and they never change. Promotions are decided at the
      end of each mission. The names below are a proposal and keep the three that exist:

  | Rank | How it is reached |
  | --- | --- |
  | Recruit | every new operative starts here |
  | Operative | after a mission in which they fought (one spent waiting in the transport does not count) |
  | Team lead | one for every 5 operatives on the roster; a free place goes to the best Operative |
  | Field lead | one for every 11; a free place goes to the best Team lead |
  | Section chief | one for every 23; a free place goes to the best Field lead |
  | Unit chief | only one, once the roster reaches 30; it goes to the best Section chief |

  Officers (Team lead and above) on a mission raise everyone's morale and make panic less likely,
  more so the higher their rank. Losing one costs more morale than losing a Recruit. Rank itself
  does not improve aim or any other stat: officers tend to be better only because they have more
  experience. Each rank has a badge, on the roster and in the HUD.
- [x] **Panic**: an operative who runs drops what is in hand first.
- [x] **Kneeling** also makes a unit harder to see, not only steadier.
- [x] **Pulling out**: the squad starts in the transport. Pulling out saves only those on board or on
      the landing zone, and the rest are lost. If the whole squad dies, the transport is lost too.
- [x] **Heavy weapon platforms**: a tracked or hovering platform carried in the transport. It takes up
      2×2 tiles and four of the transport's seats, has no morale, never panics, and carries a cannon or
      rockets. *Done as a tracked platform on one cell, wide and heavily armoured: every unit in the
      engine stands on one cell, and four cells would mean reworking movement, sight, gunfire and
      collisions throughout. Still to do: platforms that cover 2×2 cells.*
- [x] **Flight**: a third kind of hostile that flies (the brief above asked for a flier; the warder
      is not one), and later flying armour for operatives, with *up* and *down* orders. Also lift
      pads that carry a unit between levels.
- [x] **A scored mission summary**: each thing recovered or lost, with its points, a total and a
      rating word, fed into the monthly rating.
- [x] **HUD details**: one button for each hostile in sight, which centres the view on it; and *done
      for this turn*, which takes an operative out of the Tab cycle until the next turn.
- [x] **Reaction fire as an exchange**: the unit fired on can answer back if it is alert enough, and a
      well-placed operative can shoot first. Today the watchers fire up to twice each and the mover
      never fires back (`reactions` in `engine/combat.ts`).
- [x] **A full view** that shows every level at once, hiding units inside buildings and the wreck.
- [x] **A full-screen site map**, one level at a time, where a click recentres the view.
- [x] **Edge scrolling**: the view moves when the pointer touches the edge of the screen, either
      automatically or only while the button is held (a choice in *Settings*).

## Late game (big)

- [x] **Psionics**: two new stats, psi strength (fixed from birth) and psi skill (trained). A psi lab
      trains operatives over the month, and a psi lens lets one of them cause panic in a hostile or take
      control of it. The hostiles can do the same, which becomes a second cause of panic.
- [x] **Escalation**: more kinds of intruder and of hostile as the months go by, bigger crews, and
      missions with a purpose (surveying, harvesting, terror, building a base, infiltrating a region,
      hunting for the unit's base).

## Art: using what is drawn

Survey of 2026-12-26: the sheets are all imported, but the large pictures show in one or two places only, and
the moments that matter (a finding, a report, the end) are text. Easiest first.

- [ ] **Research complete**: the project's `tech-large:` card (448 x 324) above the text in `showFinding`
      (`ui/worldHud.ts`). Today only the Project panel and the archive show it.
- [ ] **Mission report**: head portraits beside *Did not come back*, *Wounded* and *Promoted*; what was
      recovered as `item-large:` pictures, the bodies and live ones as their `tech:` cards (`showReport`).
- [ ] **The end of a campaign**: a memorial in `showEnd`, a head portrait in their colour for each operative
      lost, with name, rank and kills; on a win, the survivors in front, whole (`portrait:body`).
- [ ] **Title screen**: one of
      - `public/cover.webp` behind the logo, or as a splash while the atlas loads. It is painted, not pixel
        art, and its soldiers are in green, not the operatives' armour: check it sits well first.
      - a parade under the logo: operatives, investigators and hostiles walking across, from their walk
        cycles.
- [ ] **An intro to a new campaign**: three or four panels with a line each (the crash, the radar, the
      hangar, the squad) before the base is placed, drawn like the manual's figures (`npm run figures`), or
      the figures in `docs/images/` themselves.
- [ ] **Infiltration briefing**: the three sheets in `missions-experimental/` (infiltration, extraction,
      outpost-breach) as cards before an infiltration mission, one per phase. Their words are painted in:
      crop or redo them; bring them down from 2720 x 1530 (about 2 MB together); copy them into `assets/`,
      as that folder is not tracked.
- [ ] **Attract mode** (big): after a while idle on the title, a seeded town site with the camera panning,
      townspeople walking and hostiles patrolling (`civilianTurn`, `hostileTurn` in `engine/ai.ts`). With the
      squad playing too it needs a squad AI, which there is none of: how much of the hostiles' could serve
      is not checked.
- [ ] **Tips while waiting**: while a site is grown, a manual figure or an `item-large:` picture with a line
      of advice.
- [ ] **Leftover cells** (small, optional): the teal and amber glows of `cars-and-effects.webp` as a halo
      for the logo or a beacon's pulse. The props' and nature's stairs and ramps, and
      `assets/reference/aircraft/`, are not worth it.
- [ ] **Native port**: whichever of these are done, in `playground-native/area` too (UI only: parity tests
      unaffected).

## Cutscenes

Decided on 2026-12-26 (first written down for another game by mistake). In the game's own picture, with no new
sheets: the camera or the globe moves, the game waits, and any key or click skips it. With `instant` on
(`ui/game.ts`, the text mode and `npm run play`) they are left out. Best value first.

- [ ] **A great discovery**: about 5 seconds before *Research complete*. The laboratory in the base's plan lights
      up as the view closes in on it, then a card: the project's `tech-large:` picture, its name and what it
      opens. Only for the projects that open a new stage (a new armour, weapon, craft or the way to the end), to
      be chosen from `engine/tech.ts`; the others keep the dialog. Goes with *Research complete* above.
- [ ] **A squad lost**: about 3 seconds before the report. The camera draws back from the last one to fall, the
      ground going dark, with what brought them down over it, then the summary (`showSummary` in `ui/game.ts`).
      Today the summary comes at once.
- [ ] **A call**: about 3 seconds looking at the place when a town is attacked, an outpost is found or the base is
      raided (`terror`, `outpostFound` and `baseAttack` in `ui/world.ts`). The globe goes there and closes in
      (`glideTo` and `zoom` in `render/globe.ts`), with a card: the town, the hour, what is at stake. Today the
      globe only turns to it, with a line in the log. Only the first time for each kind of event in a campaign, so
      that it seldom interrupts: no option for it.
- [x] **Behind the title**: the camera drifting slowly over a town, by day or by night, in place of the turning
      globe. Nobody moves, so no AI is needed: it is the first step of *Attract mode* above. The title must show
      as soon as it does now: the globe first, the town once it is grown.
