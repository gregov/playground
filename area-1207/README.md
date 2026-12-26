# Area 1207

A strategy game for the browser, in three parts. On a globe, the clock runs: things come down out of
the sky, the unit's radar picks some of them up, and its fighters go after them. Where one is brought
down, or lands, a squad is flown in, and the game drops to the ground: turn-based squad tactics on a
site grown for the occasion. Between flights there is the base: what is dug into the rock, who works
there, what the laboratories are finding out from what the squads bring home, and what the workshop
makes of it. The campaign is won when the laboratories find out where the others come from, and lost
when the regions stop paying.

It plays in two modes, from one build. The classic game is the default; **quick mode** is the page with `?mode=quick`, and
has its own card on the playground's front page and its own saves (`area-1207.quick.*` in localStorage). A campaign in
quick mode has `World.quick`, and its missions `Mission.quick`; absent, the rules are the classic ones. What it changes:

- each base restocks its shelves (never below 200K in the bank), keeps its scientists on a project and stands down the
  wounded: `engine/stewards.ts`, for the chores in `Base.auto`, each with a button on its tab;
- the last hostile down wins the mission, and the power source comes home (25 points more if it was found first);
- after two rounds with no contact, every hostile leaves its post and comes for the squad (`hunt` in `ai.ts`);
- a click moves the whole squad while no hostile is in view, and Shift+click one operative; Shift+N is overwatch.

It is a game in the tradition of the 1990s games of that shape: the rules are of that family
(a world clock, interceptions, time units, facing, fog of war), while the name, setting, units, craft
and art are its own.

Built with TypeScript, Vite, the HTML canvas and Tailwind CSS. Every sound, and the music, is made with the Web Audio API.
The sprites are pixel art drawn by hand, with an image model, on sheets kept in `assets/sheets/`;
`npm run art` cuts them (twice as fine as the game's pixels, for what is drawn in them) and packs them into one picture, `src/art/atlas.png`. What
has no picture there (the markers over the map, the glow of a lamp) is drawn in code when the page loads,
as every sprite once was; so is everything, if the picture cannot be loaded. [assets/README.md](assets/README.md) lists the sheets, and what
is still to be redone.

## Run it

```sh
npm install
npm run dev       # play at the address Vite prints
npm test          # the rules, checked by Node's own test runner
npm run play      # build, then play through every screen in headless Chromium: fails on the first error, leaves a picture of each
npm run build     # type-check, then write the static site to dist/
npm run preview   # serve dist/ locally
npm run art       # after a change to the sheets in assets/sheets/: cut them again into src/art/, then build
npm run assets    # one example of every sprite and sound, as the game shows it, into assets/generated/
npm run figures   # the manual's pictures, drawn with the game's sprites and renderer, into docs/images/
npm run poses     # the pose editor, in three phases: the hands, the grip of each thing, the aim for each facing, for the operative and the investigator; then Save (writes src/render/poses.ts)
```

`dist/` uses relative URLs, so it can be served from any folder. It has to be served over http(s):
browsers do not load script modules from `file://`.

In the playground the folder is served as plain files, with no build step: the home page links to
`dist/index.html`, and `index.html` here forwards to `dist/` when it finds it is not being run by Vite.
`dist/` is not committed: the Pages run builds it afresh on every push to main. To play from a local copy of the
playground, run `npm run build` here first. The
"All games" buttons lead where `VITE_HOME_URL` in `.env.production` says; without it they are left out.

Add `?seed=1207` to the address to get the same campaign, or the same skirmish, every time.

A hidden **developer menu** (`src/engine/dev.ts`) opens with the ` key on the title screen or the pause menu: it starts any kind
of mission on its own (a craft that crashed or landed, a town, an outpost, an outpost hidden in a town, a raid on the base; by day or night, at a month
of the campaign), or a campaign taken up at a stage of its development, with the research, rooms, aircraft, people and
stores it would have by then.

The player's manual is [docs/manual.md](docs/manual.md). The build also turns it into a page of the
site, `manual.html`, which the title screen and the pause menu link to.

## Where things are

```
index.html               the game's page
manual.html              the manual's page: docs/manual.md is put into it when it is served or built
docs/manual.md           the player's manual
docs/images/             its pictures (npm run figures)
public/agents.txt        for AI agents and scripts: playing in text mode with area1207.agent; the game's page links to it out of sight
src/
  main.ts                entry point
  manual.ts, manual.css  the manual's page: its look and its icon
  icon.ts                the pages' icon, drawn in code
  style.css              Tailwind, the terminal palette, bevelled panels and buttons
  state/                 what the game remembers: plain data, nothing else
    types.ts               map, units, mission, save file
    rng.ts                 seeded random numbers
    save.ts                save and load in localStorage: the autosave and ten named slots
  engine/                the rules; no drawing, no DOM
    tiles.ts               the catalogue: floors, walls, objects, and what each costs or hides
    grid.ts                indices, directions, the wall on an edge
    movement.ts            one step, A* routes, everything within reach
    los.ts                 line of sight through a grid of cubes; what is seen, what is remembered
    ballistics.ts          a shot as a line through the same cubes; the chance of a hit
    mapgen.ts              builds a site from a seed: seven kinds of ground, a town, their outposts, the unit's
                           own base from its plan; craft by kind, landed or crashed; lit for the night
    items.ts               what can be carried: guns, clips, explosives, kit, vests; hands, belt, pack, weight
    mission.ts             a new mission: the squad and its kit, the crew; who comes home, the scorecard
    dev.ts                 the developer menu: any mission on its own; a campaign at any stage of its development
    actions.ts             the single things a unit does: step, turn, kneel, work a door
    kit.ts                 what a unit does with what it carries: move it, reload, strike, treat, sweep
    body.ts                hits from a side, armour, wounds, stun; falling and coming round; a turn's start
    combat.ts              orders that play out over time: walking, firing, reaction fire
    explosives.ts          throwing, priming, fuses and mines; explosions, smoke and fire where they go off
    hazards.ts             smoke and fire, cell by cell, from round to round
    ranks.ts               the six ranks and who is promoted
    psi.ts                 psionics: a push at a mind with a psi lens, the warders' pushes, the psi lab
    levels.ts              the five levels: how often they come, how many, how well they fight
    ai.ts                  the hostiles' turn, panic, and the round
    geo.ts                 the globe: great circles, distances, where the sun is
    earth.ts               the Earth, drawn by hand: coastlines, regions and the five areas they make, cities,
                           and the ground at any point
    fleet.ts               the unit's aircraft, their weapons and the others' craft, in numbers
    world.ts               the clock, intruders coming and going, radar sweeps, the unit's flights and refits,
                           lost contacts and patrols, the month's reckoning, rating and history
    dogfight.ts            an interception: up to four fighters, the gap, the stances, a fight put away
    here.ts                which of the unit's bases the rules are looking at
    base.ts                a base: its grid, what can be built where, room, people, pay, upkeep and leases,
                           aircraft ordered and armed; new bases, and transfers between them
    tech.ts                research and manufacture, several at once; buying, deliveries and selling
    stewards.ts            quick mode's chores: restocking, keeping the scientists busy, standing down the wounded
    staff.ts               the scientists and engineers by name, kept in step with the numbers, and moved by name
    roster.ts              who goes out, with what kit, drawn from the stores; roles, colours; what they learn
    transports.ts          each transport's own squad and load (hold, platforms); the largest when none is named
    campaign.ts            a new campaign, where its base goes and what it is called; a site on the map
                           becomes a mission, and its result comes home
    guide.ts               the guide for a first campaign: its steps, and when each is done
    known.ts               what the squad knows of a mission, as data and as a text map: for a program playing it
  render/                the picture
    iso.ts                 the projection
    pix.ts                 a pixel painter with no smoothing
    sprites.ts             every sprite, drawn in code
    art.ts                 the hand-drawn sprites, loaded from src/art/, put in place of the code's
    held.ts                what an operative holds, drawn over the body's empty hands, in the right hand and the left
    pose.ts, poses.ts      how what is held is set against the hand (hands, grips, aims): the rules for a record, and the record the pose editor writes
    camera.ts              pan, zoom, levels
    renderer.ts            draws the site back to front, with the fog
    minimap.ts
    globe.ts               the Earth from space, painted pixel by pixel, with day and night
    baseView.ts            the base from above, room by room
    pictures.ts            units and things on a patch of floor, and a craft of theirs alone: for the archive and the manual
  art/                   written by npm run art: the hand-drawn sprites in one picture, and where each lies
  audio/
    synth.ts               the instrument: oscillators and filtered noise, shaped; their tuning, thirteen to the octave
    sfx.ts                 footsteps, shots, doors, alarms, fire; the voices of the three kinds of them
    places.ts              what runs under it all: the map's drone, the base's air, each terrain by day and night
    music.ts               the music: one tune through all of it, each screen's piece, and what each follows
  ui/
    app.ts                 the top: which screen is showing, saving and loading
    shell.ts               title screen, a new campaign's choices, the list of saves, the pause menu, the hidden developer menu
    titleTown.ts           behind the title: the camera drifting over a town grown at random, by day or by night
    guide.ts               the guide's panel
    fold.ts                what a small screen keeps folded away: the More button, and panels opened by their heading
    world.ts, worldHud.ts  the world map: its controller and its panels and dialogs
    graphs.ts              line charts, month by month, drawn as SVG
    markdown.ts            the little Markdown renderer that makes the manual's page
    base.ts                the base screen: build, squad, hangar, research, workshop, docs, transfers
    archive.ts             the archive's pictures: which an entry shows, drawn once each; thumbnails, faces
    techTree.ts            the research tree's layout, and what each finding opens up
    specs.ts               each archive entry's figures, from the tables the rules use
    game.ts, hud.ts        a mission on the ground: its controller and its panels
    agent.ts               the game for a program to play: area1207.agent in the page
tests/
  engine.test.ts           the ground
  kit.test.ts              what is carried, bodies, smoke and fire, the end of a mission
  world.test.ts            the map
  base.test.ts             the base and the campaign, and which picture each archive entry shows
  campaign.test.ts         levels, where the base goes, names, save slots, the guide
  missions.test.ts         ground and night, landed and crashed, civilians, terror, outposts, raids on the base
  bases.test.ts            new bases, transfers, each base's radar, work, squad and defence
  late.test.ts             escalation, flight and lift pads, psionics, heavy weapon platforms
  stock.test.ts            gear spoken for in kits, the hold and platforms; what is free; short kits
  squad.test.ts            roles, operatives' colours, and saves from before them
  staff.test.ts            scientists and engineers by name, through hiring, moving and transfers
  stewards.test.ts         quick mode: the chores a base sees to, hostiles who come looking, overwatch, its own saves
  tree.test.ts             the research tree, what a finding opens, the archive's figures
  dev.test.ts              the developer menu: every mission starts, every stage of a campaign is whole
  markdown.test.ts         the manual's renderer, and every link in the manual
  sound.test.ts            what a mission sounds like: the ground, day or night, sirens in a town
```

`state` is serialisable as it stands, `engine` changes it and reports what happened as a list of events,
`render` and `ui` only read it. The engine runs under Node without a browser, which is how the tests use it.

An order that takes time (a walk, a burst, the other side's whole turn) is a generator that yields
"beats": one thing to show, with its events. The state changes between beats, in step with the screen.
The controller plays a generator a beat at a time; a test just runs it to the end.

## How it plays

### Starting a campaign

**A new campaign** asks how hard it is to be, and whether to have the guide. The level changes the
others, never the unit:

| Level | Their craft come | Aboard | On the ground |
| --- | --- | --- | --- |
| Gentle | less often; barges after day 8, and fewer of them | one skitter fewer | poorer shots, slower to react, quicker to panic, warier of being shot at |
| Fair | as the game was balanced; barges after day 4 | the usual crew | as they are described below |
| Hard | a quarter more often; barges after day 3 | one skitter more | a little better at everything, bolder |
| Harsh | half as often again; barges after day 2 | one more of each | better shots, steadier, bolder |
| Merciless | nearly twice as often; barges after the first day | two skitters and a warder more | the best shots, the steadiest, hardly minding being shot at |

Then the globe: the base and its radar's ring follow the pointer over land, and a click asks for a
name and says which regions' cities the radar would reach. The first base has the standard rooms; the
aircraft are in its hangars. In the first days, whatever comes, comes where the radar can see it.

**The guide** takes a first campaign a step at a time, as the manual's three tutorials do: the map
and a first interception, a first mission on the ground, then the base, arming a fighter, starting
research and buying in. Each step says what to do and moves on when it has been done; it can be
folded away, or stopped. A guided campaign's first contact comes within a couple of hours.

**Saving.** The game saves itself whenever it is at rest: at midnight on the map, after a mission,
on leaving the page. That is the autosave. The menu also saves in ten named slots, each listed with
the date in the game and when it was saved; Continue takes up whichever was saved last. The base and
the operatives can be renamed in the base.

### On the map

| Do this | To |
| --- | --- |
| Drag, wheel | turn the globe, zoom |
| Click a contact, a wreck or a craft | select it; the panel on the right then offers what can be done |
| B, or the Base button | go down into the base; the clock stands still there |
| Funding, Graphs | what each region pays, and how that changed; the months so far, as charts |
| New base, then a click on land | dig another base there |
| Space, 1–6 | stop and start the clock; set how fast it runs, from 5 seconds to a day for each second |
| Esc | pause |

The unit has one base, where the player put it, with radar to 3,200 km, two Kestrel fighters and a Heron transport.
The others come in two kinds: the dart, small and quick, which looks and leaves; and the barge, big and
slow, which lands for some hours to take what it came for. The radars look round every ten minutes, and
see a contact only while it is in reach, and not always at once: each radar that reaches it adds to the
chance. A contact that is picked up shows its size, altitude, heading and speed, with a button that
turns the globe to it and sets the clock to 5 seconds.

**Interception.** A fighter sent after a contact brings it to battle when it gets within 40 km, and up to
three more can join it there. The fight is about one number, the gap between the fighters and the
intruder, which closes no faster than the slowest of them, and the pilots' stance sets it: *stand off*
keeps out of everyone's reach, *cautious* fires only what outranges the intruder, *standard* closes until
every weapon can fire, *aggressive* closes as far and fires faster but is hit more often, *break off*
turns for home. Bars show how far each weapon reaches. A dart that is badly hit turns and runs, and gets
away from a pilot who does not press it; a pilot who is quicker than it holds the gap all the same. A
barge outranges the cannon and the Sidewinder, and has to be worn down with AMRAAMs or taken on the
ground. A weapon can be held: a kill with the cannon leaves a
wreck, a missile on a failing hull may leave nothing, and nothing is left of anything shot down over the
sea.

A fight can be **put away**: the fighters then shadow their contact out of its reach while the clock
runs, which is how one over the sea is followed until it is over land, and the fight is taken up again
from the list on the left. It ends by itself if the contact lands or gets away.

**Lost contact.** When the radars lose a contact a fighter is after, the clock stops and the pilot asks
what to do: fly to where it was last seen (the fighter's own instruments may pick it up again), patrol
there, or come home. Any aircraft can be told to patrol where it is; it circles there until its fuel
runs low.

**Aircraft.** The two Kestrels and the Heron are leased by the month, as is any other ordered for an
empty hangar. The Merlin and the Condor are built in the workshop once their engines are understood, and
cost only their keep. A fighter has two weapon bays, armed in the hangar from the shelves. Back home, an
aircraft is refuelled, then rearmed from the shelves, then repaired, each only if it needs it. Repairs
are paid for as they begin; the fuel burnt is added up, and paid for with the month's bills.

| Aircraft | Kind | Speed | Hull | Carries | A month |
| --- | --- | --- | --- | --- | --- |
| Kestrel | fighter, leased | 2,700 km/h | 100 | two bays; comes with a cannon and an AMRAAM | 45K |
| Heron | transport, leased | 1,500 km/h | 150 | 8 operatives, 16 things in the hold | 35K |
| Merlin | fighter, built | 5,400 km/h | 150 | two bays, empty | 15K |
| Condor | transport, built | 2,800 km/h | 220 | 12 operatives, 24 things in the hold | 12K |

| Weapon | Reach | Damage | Rounds | Bought | Rounds bought |
| --- | --- | --- | --- | --- | --- |
| Cannon | 12 km | 9 | 120 | 20K | 120 for 4K |
| AIM-9X Sidewinder | 24 km | 32 | 4 | 30K | 8K each |
| AIM-120D AMRAAM | 42 km | 50 | 4 | 40K | 15K each |
| Beam cannon | 65 km | 55 | 10 | made in the workshop | none: charged at the base |

The dart's needle array reaches 16 km, the barge's lance battery 34, the needle's 10 and the spire's
battery 55. Only the Merlin, at 5,400 km/h, is quicker than a needle (4,200), and only the beam cannon
reaches further than a spire.

**Sites.** A wreck lies for a day or two before someone else clears it; a landed barge leaves when it
is done. The transport takes the squad there, as many of those picked in the base as it seats, with what
they were given to carry; if nobody is picked, the fittest go. The mission that follows is played on the
ground. Who comes back, hurt or not, is who is on the roster afterwards, and the wounded mend with time.
A site that is secured gives up its alloy, the crew's dead and its power source, which has to be found first.

**As the months go by** the others send more, and more of them. From the third month the needle comes,
thin and very fast and hard to hit, which no Kestrel can catch; from the fifth, the spire, huge, with a
battery that outreaches every missile the unit has, which a fighter with beam cannons can stand off
from, out of its reach. Crews grow by a skitter every three months, and from the third month the
drifters come too. And their craft come with a purpose: to look, to take, to frighten a town, to
supply an outpost; from the second month to land by a city and work on the people who run a region,
which gives them a firmer hold on it; from the third, to land and dig an outpost, which they have if
the craft is left to take off again; and, in a needle, to search for one of the unit's bases, which
tells them more about where it is.

**Terror.** After the first ten days or so, a barge may come down in a town instead, to frighten it. That
is always reported, seen or not, and stops the clock. It stays for half a day. A squad that clears it
saves whoever is left alive, and the region is grateful; a town left to them, or given up, costs the
region dearly and gives them a firmer hold on it.

**Their outposts.** At the end of a month, in a region where their hold is strong, they may dig in: an
outpost, hidden, that tightens their hold on the region every month it is there, and that their barges
come to supply. An aircraft told to patrol within 500 km of one has a chance every hour of finding it,
and a supply barge seen landing gives it away. A found outpost is a site that does not go away; the
squad goes down a lift into it, and clearing it loosens their hold on the region by a good deal.

**Raids on the base.** The others learn where each base is a little at a time: from searching, and more
from each of their craft that flies within 1,200 km of it. When they know enough about one, a barge
comes for it.
Each missile defence room fires two missiles at it on the way in, 250 km out, one after another until it
comes down; brought down over land, it leaves a wreck like any other. If it lands, the clock stops and everyone at the base who can carry a gun turns out, up to twelve,
those picked for the squad first, with what their kits ask for. The fight is on the base's own plan:
they come in through the hangars. Lose it, or give it up by the lift, and it is gone, with everyone
and everything in it and on its way to it; if it was the last base, so is the campaign.

**Money.** Eleven regions, in five areas, pay for the unit each month. A region pays more when what
comes down there is dealt with, and less when it is left alone or a mission there fails. Now and then
something that has nothing to do with the unit moves one: a recession, a new government, a good year.
Out of it come everyone's pay, the upkeep of everything built and the aircraft leases. If what the
regions pay falls below 65% of what they paid at the start, or the unit ends a month more than 1,000K in
debt, it is closed down and the campaign is lost.

**The month's report** gives a rating, 25 for each craft brought down, the missions' scores, 15 for each
project finished and 6 off for each point of their activity (a craft the radars pick up scores one;
one that gets away, seen or not, scores one more, or three if it had landed, or five after a town's
terror), with the regions' verdict on it;
what each region pays now; and where the money went, by kind of staff, by room and by aircraft. What
the others do unhindered in a region gives them a hold on it, which a mission won there loosens; past a
point, the region makes its deal with them and stops paying for good. The graphs show, month by month,
their activity and the unit's by area, income by area, the accounts, funds and the rating.

### In the base

| Do this | To |
| --- | --- |
| 1–7, or the tabs | the rooms, the squad, the hangar, research, the workshop, the docs, transfers |
| The base names in the header | look at another base |
| Click a room | see what it does, and take it down |
| Pick something to build, then a cell | build it there: the cells it can go in are marked |
| Esc, B, or Map | back to the map |

**The base** is six cells by six. It starts with three hangars, living quarters, stores, a laboratory,
a workshop, a radar and the access lift, and there is room for more. Ten kinds of room can be built from
the start, and two more once research allows. A new room has to join on to one
that is there; it is paid for at once and is of use when it is finished, days later. A room that would
cut another off from the lift cannot be taken down, nor one whose aircraft, people or gear would then
have nowhere to go.

| Room | Cost | Days | A month | What it gives |
| --- | --- | --- | --- | --- |
| Access lift | 300K | 4 | 4K | the way in; every room has to connect to it |
| Hangar (2×2) | 220K | 10 | 25K | room for one aircraft |
| Living quarters | 180K | 8 | 10K | beds for 20 |
| Stores | 120K | 5 | 5K | shelves for 50 pieces of gear (a fighter's missile is one, 120 cannon rounds are one) |
| Laboratory | 400K | 12 | 30K | benches for 10 scientists |
| Workshop | 350K | 12 | 25K | benches for 10 engineers |
| Radar | 250K | 6 | 10K | sees 3,200 km |
| Long-range radar | 450K | 10 | 18K | sees 4,800 km |
| Missile defence | 480K | 12 | 15K | adds to the base's defence, shown on the rooms tab, against a raid |
| Containment | 400K | 12 | 15K | keeps 10 hostiles brought back alive; without it, they die on the way |
| Deep radar | 600K | 14 | 25K | sees 5,500 km and misses less; once it is researched |
| Psi lab | 750K | 16 | 40K | trains 10 operatives' psi skill at the end of each month; once psionics is researched |

Radars add up: each one that reaches a contact is another chance of picking it up. The wounded mend at
one rate, a point of health every six hours. A save from before the infirmary was taken out has it
turned into living quarters.

**More bases.** Up to eight, each with its own plan, people, shelves, hangars, laboratories and
workshop; what is known is known everywhere, but a project is worked on at one base at a time. A new
one is dug from the map: 400K, and on top twice what the region paid a month when the campaign began,
so land costs more where the region is rich; it has to be 600 km from the others. It starts as an
empty grid: its access lift goes in first, anywhere, and the rest is built on from there. Each base
sees with its own radar, its aircraft fly home to it and are rearmed from its shelves, and a squad goes
out from the base its transport lives at, with kit from there, and brings home to there what it finds.

**Transfers.** From one base to another: operatives, scientists and engineers, gear from the shelves,
and aircraft, which fly themselves. They leave at once, are paid for at once, and arrive after six hours
and an hour for every 600 km. A person costs 4K and 1K more for every 1,500 km, a piece of gear 1K
and 1K more for every 5,000 km, an aircraft 10K and 1K more for every 1,000 km; every whole stretch
counts, and no part of one. There has to be a bed, a shelf, a hangar or, for a hostile taken alive, a
place in containment for them at the other end, besides whatever is already on its way there. Buying
in and the workshop count what is on its way to a base's shelves, too.

**People.** Operatives (40K to hire, 15K a month), scientists (60K, 25K) and engineers (50K, 20K)
each need a bed, and arrive a day or two after they are hired. Scientists and engineers are known by
name (`engine/staff.ts`): each panel lists them one by one with what each is on, and any of them can be
moved to another project or job; the numbers the rules go by move with them. A leased aircraft can be ordered for
an empty hangar: it comes in five days, for 50K to bring it, and the lease runs from then.

**The hangar** shows each aircraft with its picture and its state; the one picked is set out as an
operative is, its figures on top and its equipment below. A fighter has two bays: a weapon from the
shelves can be put in either, and the one it replaces goes back on them with its rounds. The new
weapon is loaded while the fighter is rearmed: at once, or for one being refuelled or repaired, when
that is done.

**The squad.** Up to as many operatives as the largest transport seats are picked for the next mission,
eight in a Heron. Their records show each one's stats, missions and kills, the days until they are fit
and the aircraft they fly in; the arrows step through the roster. Each has a kit: one thing in each
hand, up to four small things on the belt, up to five in the pack, and a vest. What goes in a kit is
spoken for at once (`free` and `claimed` in `engine/base.ts`): it stays on the shelves, but nobody else
can be given it, and it cannot be sold, sent or used up. At take-off the kit is drawn from the shelves,
and whatever comes home goes back on them; a kit keeps asking for what was used up or lost, and shows
it as short until the shelves are stocked again (what is short stays behind, and a gun that is short
is made up with a carbine). An operative sent to another base takes their kit along. The carbine, its
clips and the field vest are standard issue and never run short. More things can be loaded in the
transport's hold, sixteen in a Heron, and are spoken for in the same way: they lie on the landing zone
for the squad to pick up. The first squad goes out as the first squad always has: carbines for most, a
sidearm for one, the heavy gun for another, and a grenade each. The roster shows every kit at a glance,
place by place. A kit can be kept under the name of a role and given to anyone in one go, as far as what
is free allows. The hold is shown place by place beside the transports at the base, each place filled
from a list. Each operative has a colour of their own, one of fourteen (ten, then white, two greys and black), which
marks them on the roster and on the ground (their sprite, their bar, their dot on the minimap).

| Gear | Kind | Bought | What it does |
| --- | --- | --- | --- |
| Sidearm, clip | gun, one hand | 8K, 1K | light and short-reached; leaves the other hand free; twelve rounds a clip |
| Carbine, clip | gun, two hands | issue | snap, aimed and bursts of three; twenty rounds a clip |
| Heavy gun | gun, two hands | 25K | slow and hard-hitting; six rounds a clip, armour-piercing (3K), explosive or incendiary (4K) |
| Rocket launcher, rocket | gun, two hands | 40K, 6K | one rocket at a time, with a large blast |
| Beam carbine | gun, two hands | made | needs no clips; hits harder and flies truer |
| Needler, lance, and their charges | gun | salvaged, then made | the hostiles' own: usable where they are picked up; carried and made once researched |
| Grenade | explosive | 6K | primed for 0 to 23 turns, then thrown or dropped |
| Proximity mine | explosive | 8K | armed, then thrown or put down: it goes off when anyone moves next to it |
| Demolition charge | explosive | 10K | a large timed blast, too heavy to throw far: it breaks hull plating |
| Smoke grenade | explosive | 3K | a cloud nobody sees through, that knocks out whoever breathes too much of it |
| Stun baton | kit | 12K | a blow that knocks out without wounding: the way to take a hostile alive |
| Medkit | kit | 10K | four uses: stops the two worst wounds bleeding, gives health back, brings someone round |
| Motion sensor | kit | made | shows where something moved in the last turn, within ten cells, through walls |
| Field vest, alloy vest | armour | issue, made | 4 and 9 off a hit from the front; less from the sides and behind, least from below |

**Research.** The projects are shown as a tree (`ui/techTree.ts`), each in a column by how many others
come first, coloured by where it stands. The laboratories work on several projects at once, each with
the scientists given to it, at one scientist-day of work for each. Progress is told in a word, from *poor* to *excellent*, not in
hours. When a project is finished, the report says what it has made possible, and its entry opens in
the archive. Most projects need something brought home from a site, and use it up:

| Project | Scientist-days | Needs | Gives |
| --- | --- | --- | --- |
| Beam weapons | 70 | | the beam carbine can be made |
| Their alloy | 50 | 10 alloy | the alloy vest can be made |
| Skitter autopsy | 30 | a dead skitter | a quarter more damage to skitters |
| Warder autopsy | 40 | a dead warder | a quarter more damage to warders |
| Motion sensor | 40 | | the motion sensor can be made |
| Their needler | 25 | a needler brought back | needlers can be issued, and their charges made |
| Their lance | 35 | a lance brought back; their alloy | lances can be issued, and their charges made |
| Skitter interrogation | 30 | a live skitter; its autopsy | the radar picks their craft out more often |
| Warder interrogation | 45 | a live warder; its autopsy | |
| Their power source | 110 | a power source; their alloy | |
| Their engines | 90 | 8 alloy; their power source | the Merlin and the Condor can be built |
| Beam cannon | 60 | 6 alloy; beam weapons and their power source | the beam cannon can be made |
| Psionics | 120 | the warder interrogation | the psi lab can be built |
| Drifter autopsy | 35 | a dead drifter | a quarter more damage to drifters |
| Drifter interrogation | 40 | a live drifter; its autopsy | patrols find their outposts twice as easily |
| Their flight | 80 | 10 alloy; the drifter autopsy and their alloy | flight suits can be made |
| The psi lens | 90 | 6 alloy and a power source; psionics and the drifter interrogation | psi lenses can be made |
| Deep radar | 70 | their power source | the deep radar can be built |
| Where they come from | 200 | 2 power sources; the power source and both autopsies | the campaign is won |

**The workshop** makes what research has made possible, several jobs at once, each with the engineers
given to it and a number to make: beam carbines (350 engineer-hours, 80K and 4 alloy each), alloy vests
(250 hours, 50K and 6 alloy), motion sensors (120 hours, 30K), charges for their needlers and lances (40
and 60 hours, 8K and 12K and an alloy each), flight suits (400 hours, 120K and 12 alloy), psi lenses
(500 hours, 150K and 4 alloy), beam cannons for the fighters' bays (800 hours, 180K and 10 alloy), and
the two aircraft, the Merlin (3,000 hours, 450K, 20 alloy and a power source) and the Condor (3,500
hours, 400K, 30 alloy and a power source), which need an empty hangar. A new job takes every engineer
free at a bench, and those who come free later go, within the hour, to the jobs with nobody on them that
were not emptied by hand. Each one is paid for when work on it begins. Everything else is bought in, and comes in a day or two. Salvage, spare gear and what the
workshop has made can be sold, for about half what it is worth, unless it is spoken for. The tab lists
everything the base keeps in one place, a line each: how many are here and coming, and its *Make*, *Buy*
and *Sell*.

**The docs** (the *Docs* button beside *Menu*, at the top left) open the archive and the manual, each a section or a chapter to a page. **The archive** fills as research is finished: what each finding said and what it made possible, the
aircraft and their weapons, the gear, the rooms, the hostiles and their craft. Each entry has a picture
drawn with the game's own sprites where there is one to draw: the aircraft and rooms as the base shows
them, the gear as it lies on the ground, the hostiles standing, walking and dead, their craft landed with
the roof off, and for a finding the hostile it is about or what it has made possible. The aircraft
weapons and their rounds are shown as the art draws them (`assets/sheets/base/aircraft-weapons.webp`). Under each is its specification (`ui/specs.ts`): what it costs, how long it takes and
what it does, from the same tables the rules use. The other half of the screen is the player's manual,
loaded the first time the archive is opened, with a link from each entry to its chapter.

### On the ground

| Do this | To |
| --- | --- |
| Click an operative | select |
| Click a tile | walk there; on a touch screen the first tap shows the route, the second walks it |
| Shift+click a tile, or Squad then click | the whole squad goes there, while no hostile is in view: the selected operative first, then the others, nearest first, to free cells round where it stopped; anyone marked done stays |
| Click a hostile | fire at it with the gun in the hand in use, with the kind of shot marked `›` |
| The boxes along the bottom | a button for every order, with its price: a box for each hand, and one for each thing on the belt or in the pack with an order of its own (sidearm, grenade, medkit). An order for something on the belt takes it into a free hand first (both hands full, what one holds changes places with it, if it goes on the belt); one for the other hand makes it the hand in use |
| Z, X, V | arm a snap shot, an aimed shot or a burst: the next click fires it, at a hostile or at any tile |
| U | reload: a fresh clip from the other hand, the belt, the pack or the ground |
| J | prime what is in hand: a fuse of so many turns; a mine is armed instead |
| B | throw what is in hand, a gun apart: the next click throws it at that tile |
| H | strike someone right next to you: a baton knocks out, a gun butt hurts |
| Y | use what is in hand: treat someone with the medkit, sweep with the motion sensor |
| I, Card, or the portrait | the operative's card: how they stand against their best, wounds and what each spoils, armour by side, load; under it, hands, belt, pack and the ground underfoot, to move things between. ‹ › step through the squad |
| G | Keep: how many time units walking leaves untouched, named on the button: none, a snap shot, an aimed shot or a burst |
| Shift+G | Hold fire: no shots of the operative's own accord, in either turn, until pressed again |
| Right click, or T then click | turn to face; right click also puts away whatever was armed |
| Drag, arrows, WASD; the screen's edge | move the view (the edge only if the settings say so) |
| Wheel, + and − | zoom |
| PgUp, PgDn, Home, 0 | show one level more, one less, let the view choose, or every level at once |
| P, or Site | the map of the site, a level at a time: a click looks there |
| The hostile buttons | look at that one |
| Tab, 1–4, N | next operative, pick one; done with this one for the turn (Tab then passes it by) |
| K, O | kneel or stand, open or shut the door beside you |
| Q, E | turn left, right |
| C, R, M, F | centre, reach overlay, sound, full screen |
| Show, beside an order met | bring the view to their power source once it has been found; the site map marks it, and their craft, on every level |
| Enter | end the turn |
| Backspace, or Reset turn | back to the start of the turn, everything in it undone, the dice too: once a turn, pressed twice |
| Esc | cancel, stop walking, pause and settings |

A walk that cannot be made says why: who is in the way, what stands in the cell, nothing to stand on,
ground nobody has seen. A shot with no chance says what most of the trial shots ran into, crossed out
in red where it is, or that it is out of range; and when the one aiming cannot see the target itself.
While a walk is planned with hostiles in view, the readout, and a label over each, say how each would
look from its end: in view or not, and the chance with the kind of shot marked. The squad's list shows
health left and bleeding in red, and a red edge below half; when the squad's turn begins, *While they
moved* says what happened to each operative in the other side's turn and who came into view. Picking
an operative from the list or with Tab brings the view to them only if they are off the screen, unless
the settings (*Go to who is picked*) say every time.

Everything costs time units, which come back at the start of each turn:

| Action | Time units |
| --- | --- |
| A step | 4 straight, 6 diagonal |
| Standing crop, a bush, rubble | 2 more |
| A burning cell | 6 more |
| Climbing a level, opening a door, trading places with a townsperson | 4 more |
| Turning | 1 for each 45° |
| Kneeling, standing up | 4, 8 |
| Snap shot, aimed shot, burst | a share of the operative's full time units, which depends on the gun: 25%, 55% and 38% for the carbine |
| Reloading | 15, and what it takes to get the clip out (4 off the belt, 10 out of the pack, 6 off the ground) |
| Moving something | to get it out (a hand 0, the belt 4, the pack 10, the ground 6) and to put it away (a hand 2, the belt 4, the pack 8, the ground 2) |
| Priming, treating a wound | 6, 10 |
| Throwing, a blow, a sweep with the sensor | 25%, 20%, 15% of the operative's full time units |

Walking also uses energy (half the time units spent), and a third of it comes back each turn. Carrying
more than its strength costs a unit time units at the start of every turn, one for each point over.

An operative sees 12 tiles, in a cone 120° wide in front, plus the eight tiles around. Walls, closed
doors, trees, floors and thick smoke block the view; windows, fences and low walls do not, and a hedge
only hides things from someone kneeling. Someone kneeling can only be made out from 8 tiles away or
nearer. A tile nobody has seen is black, one that was seen earlier is drawn dim, and one in view now is
lit. Routes keep to what has been seen, except that the last step may go into the dark, which is how a
closed door is walked through.

### Where and when

**The ground** is what the globe shows where the site is: farmland with a house, a barn, a fenced field
and a raised bank; forest, with a cabin and stands of trees; jungle, thick with palms; desert, sand and
the ruin of a stone building; snow and pines; the mountains, scree and banks of raised ground; and within
40 km of a city, a town, with streets, pavements and lamps, parked cars, houses and shops.

**The craft** is laid out as its kind is: the dart, and the needle, a nose and a bay; the barge a
bridge and a hold split in two, with a hatch on each flank; the spire a bridge with a command deck
over it, reached by a lift pad, and a hold of three bays. One that landed is whole, with its whole crew. One
that crashed has burnt a furrow on the way in, may have a flank torn open and some of its consoles in
pieces, and one time in four has lost its power source; its crew came through it hurt, and fewer.

**Night.** When it is dark where the site is, the squad sees past seven cells only what is lit: by a
street lamp, a landing light, the glow of their consoles, or a fire. The others see in the dark.

**Civilians.** In a town under attack, a dozen people are about, on the streets and in the houses. The
hostiles go for them; after the hostiles' turn, anyone who can see one runs from it. One in an
operative's way, on a stair or in a doorway, steps aside: they trade places, for 4 more time units,
wherever the townsperson could make the same step the other way. The squad's
reaction fire leaves them alone, but a shot aimed at a hostile can still hit one, and so can a grenade.
Each one alive when the town is cleared is worth 8 to the score; each one dead costs 10.

**Underground.** Their outposts are nine rooms dug out of the rock, joined by passages with hatches;
the squad comes down a lift in the middle of the south row, and the control room, with the power source,
is in the middle of the north row. The unit's own base, when it is raided, is its plan, room for room,
five cells to a cell of the plan, with doors where rooms meet. Underground, the lift is the way out.

### Flight, minds and machines

**The drifter** hangs in the air: it flies over what is in the way, up onto roofs and down again, and
comes at the squad from above. It sees in the dark, as they all do. Shot out of the air, it falls to
the floor below. Its autopsy and interrogation teach the laboratories how it flies; then the workshop
makes **flight suits**: armour of their alloy, 11 off a hit from the front, and whoever wears one flies
too. A flying operative goes straight up a level with `.` and down with `,`, and a route to anywhere
it can see goes through the air if that is shorter. **Lift pads** carry anyone, flying or not, from a
pad to the pad above or below it.

**Psionics.** Every operative has a psi strength, fixed from birth and unknown until a psi lab tests
it, and a psi skill that only the psi lab trains, at the end of each month, ten operatives to a lab.
With a **psi lens** in hand, a trained operative can push at a hostile it can see: to break its nerve
(25 time units; it panics on its own turn), or to take it over until the squad's turn ends (45, and
harder). The stronger and better trained the mind, and the weaker the target's nerve, the likelier it
gets through. Taking over the last of them ends the fight. Their warders push back: at the start of
their turn, a warder may push at an operative it can see, and a broken nerve is the second way an
operative comes to panic.

**Heavy weapon platforms** are bought: a cannon platform (400K) with thirty-shell boxes, and a rocket
platform (500K) with racks of eight. Loaded in the hold, each takes a place there and four of the transport's seats,
goes in with a load for its weapon and a spare, and comes home with what is left. It is tracked and
armoured all round, 30 off a hit from the front, and it has no nerve to lose: it never panics, and the
fall of others does not shake it. It carries only its weapon: it does not kneel, throw or strike. It
stands on one cell, as every unit does.

### Gunfire

A shot is not rolled as a hit or a miss. It leaves the muzzle off by an angle that depends on the
shooter's accuracy, the kind of shot, kneeling (steadier), wounds to the head and arms (shakier), lost
health, and a two-handed gun fired with something in the other hand (less steady); and it flies straight
until it meets something: its target, a wall, a crate, someone else. The percentage shown when aiming is
found by firing two hundred trial shots through the real terrain, so cover counts for exactly what it covers.

Every round comes out of a clip. A burst stops when the clip runs dry, and an empty gun has to be
reloaded before it fires again. Armour-piercing rounds take only half the armour's share; explosive
rounds and rockets go off where they stop; incendiary rounds start a fire there.

Cover can be shot away. Glass breaks at a touch and lets the shot through; fences, hedges, crates and
doors go easily, plank and plaster walls to a hard hit, hull plating not at all.

**Reaction fire.** Every step is watched. A unit of the other side that sees the mover, can pay for a
snap shot, and is on watch or more alert than the mover fires at it. On watch is told to keep time units
back for a shot (Keep) and still holding all of them: so an operative on Keep fires first at a hostile
walking into view, however fresh. Then the two trade shots: the one fired at answers if it can see the
shooter and is now the more alert of the two, and so on, four shots at most. Alertness is reactions
times the share of time units still unspent, so one that has spent everything is helpless until its next
turn. Keep only holds walking back; an operative told to **hold fire** takes no reaction shots and answers none.

**Morale.** Wounds, and the fall of someone on one's own side, wear morale down; losing an officer hurts
more. Kills raise it. Below 50 a unit may panic at the start of its turn and freeze, run (dropping what is
in hand), or fire at nothing. An officer on the ground (a team lead or higher) makes it less likely, the
more so the higher the rank, and helps morale back every turn.

### Wounds, stun and armour

A hit comes from one side: front, side, back or, for a blast, a fire or anything from a level below,
underneath. The armour on that side takes its share. A hard hit can leave a wound, to the head, the
body, an arm or a leg, that bleeds a point of health every turn until it is treated: head and arm wounds
spoil the aim, body wounds slow the return of energy, leg wounds cut time units. A medkit stops the two
worst wounds and gives health back.

Stun damage builds up instead of taking health: from a stun baton, a fist, or breathing smoke. A unit
whose stun reaches its health is knocked out. It falls, drops what it carries, and lies there as a body
until its stun wears off and it comes round: where it lies, or out of the arms of whoever is carrying it.
A body can be picked up and carried in a hand. A medkit brings someone round sooner. Hostiles knocked out
count as neutralised, and if the site is secured they are taken home alive, to containment.

### Things that go off

Anything in hand can be thrown, in an arc, at any tile that has been seen, as far as the thrower's
strength allows for its weight: a grenade a dozen tiles, a demolition charge a few. It goes over low
walls and hedges, but under a roof the arc stays low, and if it runs into a wall or a ceiling it drops
there. It lands near where it was aimed, nearer for a good arm.

An explosive does nothing until it is primed. A grenade, a smoke grenade or a charge gets a fuse of 0 to
23 turns: at the end of each side's turn every fuse burns down by one, and one at nought goes off wherever
it is, on the ground, in a hand, or on a belt. So a grenade primed at 0 and thrown goes off when the turn
is ended, before the hostiles move. A proximity mine is armed instead: once it is on the ground it goes
off when anyone moves next to it.

A grenade's blast reaches 2.5 tiles: 40 damage where it goes off, half that at the edge, less the armour
underneath, and nothing for anyone behind something solid. It breaks crates, fences, doors and glass close
by, and a plaster wall right next to it. A demolition charge reaches 3 tiles at 110, and breaks hull
plating. While something is in hand the arc is shown, and for an explosive the reach of its blast, with
who is in it.

### Smoke and fire

Smoke has a thickness; enough of it, added up along a line of sight, and nobody sees through it. Whoever
stands in it at the start of their turn breathes it, as stun. Every round it thins and drifts a little
into the open cells round it. A fire burns for some turns: it hurts whoever is in it or walks into it,
makes smoke, spreads now and then to what burns next to it (standing crops, floorboards, hay, crates,
furniture, trees), and leaves the ground black and what burnt gone.

### The end of a mission

**Pulling out** takes those on the landing zone, what they carry and what lies there; everyone else is
left behind, and lost. If the whole squad falls, the transport is lost with it. A secured site gives up
everything on it: the dead, those knocked out, and all the gear lying about, theirs and the squad's.

**The scorecard** counts what was done and what was lost: 15 for each skitter killed and 25 for each
warder, twice that for one taken alive, 5 for each of their weapons brought back, 1 for each piece of
their alloy, 50 for a power source, 8 for each townsperson saved, 250 for an outpost destroyed and 100
for a raid beaten off; 10 off for each townsperson killed, 20 for each operative lost (30 for an
officer), 100 for the transport and 500 for the base. The total, in a word from *a disaster* to *excellent*, goes into the unit's score.

**Experience and rank.** What an operative did on a mission teaches them: hits raise accuracy, reaction
shots reactions, throws throwing, blows strength, a nerve that held bravery, and anyone who saw action
gains a little time, stamina and strength. There are six ranks. Everyone starts as a recruit and becomes
an operative after a mission in which they fought. The ranks above are places, one team lead for every 5
on the roster, a field lead for every 11, a section chief for every 23 and a single unit chief from 30,
and a place that falls free goes to the best of the rank below.

### The wreck's crew

| | Skitter | Warder |
| --- | --- | --- |
| Build | low, quick, frail | tall, slow, armoured |
| Weapon | needler: snap shots and bursts | lance: snap and aimed shots, hits hard |
| With nobody in sight | patrols the site, goes to look where it last saw or heard the squad | stands guard at its post in the wreck |
| With a target | works round to a place its target is not looking at | fires from cover, then steps back out of sight |

Both pick where to fight from the same way: for each cell within reach, how well it could shoot from
there, how well it could be shot at there, and whether the cell is outside its target's field of view.
They differ in how much each of those weighs. What one of them sees, all of them know. Neither fires
past one of its own standing in the way of the shot, and a patrol keeps half its time units back to
react with.

The mission is won when the crew is neutralised and, if their craft still has its power source (or their
outpost its control room), when it has been found; it is lost when the squad is. With the last of them down
and that still to find, the mission goes on, with nobody to fight, until someone sees it: the log says what
is left to do, those knocked out stay down, and one taken over with the psi lens stays the squad's.
Withdrawing is still open, and gives up all but the landing zone. Locating the wreck and getting someone
inside count towards the score.

## For agents and scripts

`area1207.agent`, in the page's console or from a browser driven by a program, plays the game without
pixels (`ui/agent.ts`, with `engine/known.ts`). It tells only what the player could see: the squad in full,
hostiles and townspeople only while in view, the ground and what lies on it only where it has been seen.
Every order goes through the same buttons and clicks a player has, and comes back once it has played out,
as `{ ok, reason?, said, events, unit, squad }`: whether it was carried out (an order the game turns down
comes back `ok: false` with its words as the reason), what the log said, what happened, and the unit given
the order and the whole squad as they stand afterwards, with their place and time units. `help()` lists
every call.

The game's page links, out of sight, to [public/agents.txt](public/agents.txt) (served as `agents.txt` beside
it): the whole of this for a program that finds the page, with the state's fields, the journal's events and
the rules worth knowing. `tests/agent.test.ts` checks that it names every call `help()` lists.

| Call | What it does |
| --- | --- |
| `screen()`, `buttons()`, `press(act, arg?)` | the screen on show (title, menu, setup, slots, map, base, ground); the buttons on it; a click on one |
| `state()` | on the ground: the turn, the squad, who is in view, what lies where, the orders and where they were met. On the map: the date, funds, bases, aircraft, contacts, sites, fights, the last of the log and any dialog |
| `map(z, window?, compact?)` | a level of the site as text: two characters to a cell so that walls have a place, or one with `compact`; the squad drawn by id. Letters and plain signs only (no `=`, `&` or `;`), with its legend |
| `reach(id)`, `route(id, cell)`, `odds(id, targetId, { mode, from })` | where an operative can get and for what; the way to a cell or why there is none; a shot's chance, its cost, whether the shooter sees, what stops it, and who of ours it could hurt (`friendlyFire`), from where it stands or another cell |
| `lookFrom(id, cell, mode?)` | before going there: the walk, and each hostile in view as it would be from that cell, in sight or not, the chance, and whether what is left pays for the shot |
| `select`, `move`, `moveSquad(id, cell, { leave, minHealth })`, `fire`, `throwAt`, `face`, `treat(medicId, patientId)`, `act(id, button, arg, cell?)`, `endTurn`, `resetTurn` | orders by unit and cell. `moveSquad` leaves behind those named in `leave` and anyone under `minHealth` of their full health (0.5 for half); `treat` takes the medkit into a hand from wherever it is carried, and brings back one who died while their `reviveTurns` is above 0 |
| `events(since)` | the journal: what the squad saw happen, numbered, since a given entry |
| `idle()`, `instant(on)` | wait for whatever is playing out; play orders with no animation |
| `dialog()`, `waitFor({ hours, speed })` | on the map: the dialog open and its buttons; run the clock until something happens |

```js
const a = area1207.agent;
await a.press('skirmish');
const { squad } = a.state();
await a.moveSquad(squad[0].id, { x: 12, y: 20, z: 0 }, { minHealth: 0.5 });
a.lookFrom(squad[1].id, { x: 14, y: 18, z: 0 });
const r = await a.endTurn();      // the other side's turn, played out
r.events.filter((e) => e.event.type === 'hit');
```

## Where it stands

Ten phases are done:

1. Project, isometric renderer, camera, movement with A* and time units, line of sight and fog of war.
2. Firing modes, ballistics, destructible cover, reaction fire, morale and panic, two kinds of hostile
   with their own behaviour, and the summary that closes a mission.
3. The globe with day and night, the clock, intruders on their errands, radar, interceptions, wrecks and
   landings that become missions, a roster that carries over, and monthly funding by region.
4. The base on its six-by-six grid, people and their pay, the squad and its loadout, research and
   manufacture, grenades on the ground, and a campaign that can be won or lost. Everything is saved.
5. On the ground, in full: hands, belt, pack and the ground underfoot; clips and reloading; the sidearm,
   the heavy gun and its three rounds, the rocket launcher, their own weapons; fuses, mines, demolition
   charges and smoke; blows, the stun baton and capture alive, with containment and interrogation;
   wounds by part of the body, the medkit, armour by side; smoke and fire; the motion sensor; reaction
   fire as an exchange; six ranks with promotion and experience; pulling out from the landing zone; the
   scorecard; the map screen, every level at once, scrolling at the screen's edge and speed settings.
6. The map and the base, in full: radar sweeps that add up, the long-range radar, missile defence and
   the psi lab; up to four fighters against one contact, five stances, a fight put away and taken up
   again, lost contacts, patrols; two bays for each fighter, the cannon, the Sidewinder and the AMRAAM;
   aircraft leased or built, the Merlin and the Condor, eight seats in the transport; refuelling,
   rearming and repairs; research and the workshop in parallel, deliveries and selling; the archive; the
   month's rating, its verdict and its costs, chance events and regions that quit; the funding table and
   the graphs.
7. Starting and running a campaign: five levels, the base placed on the globe and named, renaming,
   an autosave and ten named slots, and a guide for a first campaign.
8. New kinds of mission: ground by place and night by the hour, darts and barges laid out as they are,
   landed or crashed; terror in towns, with civilians; their outposts underground, found by patrols;
   and raids on the unit's base, with missile defence, fought on the base's own plan.
9. Up to eight bases, each with its own plan, people, shelves, aircraft, research and workshop, dug
   from an empty grid; transfers between them.
10. The late game: the needle and the spire, bigger crews and errands with a purpose; the drifter,
    flight suits and lift pads; psionics, the psi lab and the psi lens; heavy weapon platforms.

What is still to do is in TODO.md. Not in yet, among other things: hostiles that throw grenades back,
and platforms that cover more than one cell.

The title screen also offers a skirmish: one mission on the ground with a squad made up for it.
