# Assets

The game's sprites are cut from sheets drawn with an image model. `npm run art` reads the sheets in `sheets/`,
brings each picture to the game's size and packs them all into `src/art/atlas.png`. Everything drawn in the game's
pixels (the units, the ground, the walls, the props, what lies about) is **cut twice as fine as them**, for the detail
the sheets have, and drawn at half the size it is cut: the index says so with a `res` of 2 (`FINE` in
`scripts/import-art/entry.ts`). The pictures shown at a size of their own, away from the map (the base's rooms and aircraft,
the benches, the cards, the portraits), are cut to that size. What has no picture (the markers over the map, the glow of a
lamp) is drawn in code, as every sprite once was.

| Folder | What is in it |
| --- | --- |
| `sheets/` | the sheets the game's art is cut from |
| `reference/` | the designs the code-drawn aircraft follow |
| `generated/` | written by `npm run assets`: every sprite and sound as the game shows it, to look at |

## Sheets

Listed in `scripts/import-art/sheets.ts`. After changing one, run `npm run art`, then `npm run build`.
A `.txt` beside a sheet is the image model's note on it; `description.txt` is its note on the second batch. A
`-template.png` beside a sheet is what it was painted over, made from the game's own sprites so that every
piece has the exact shape the game needs.

| Sheet | Laid out | Gives the game |
| --- | --- | --- |
| `units/operative.webp` | 8 facings × 4 rows: standing, two walking, kneeling.  **Empty-handed**: what they hold is drawn in code over the body, from the pictures of things on the ground (`src/render/held.ts`) | the operatives; their orange is painted over in each one's colour |
| `units/operative-ready.webp` | the same, with the right arm raised in a firing grip, holding nothing | the operative whose active hand holds a gun (`src/render/held.ts`): the gun is drawn in that grip; mirrored, for a gun in the left hand |
| `units/operative-portrait.webp` | 2 in a row: a bust, then the whole figure, both facing the viewer | the operatives' portraits, their orange painted over as on the ground: the head and the top of the shoulders, cut from the middle of the bust (84 pixels square), on the Squad tab's roster and seats and in the battle's panel; the whole figure, 256 pixels tall, in the operative's panel. The bust is drawn on a grid of ten of the sheet's pixels to one and brought down to it |
| `units/investigator.webp`, `investigator-ready.webp`, `investigator-portrait.webp` | laid out as the operative's three sheets, a dark suit for the armour | the investigators, on the ground, with an arm raised, and in their portraits (`portrait-investigator:head` and `:body`). Cut to the operative's scale, measured against the same figure. Their suit has no colour to paint over: they are drawn as they are. What they hold is placed by their own record in the pose editor, the operative's where they have none |
| `units/skitter.webp`, `warder.webp`, `drifter.webp` | 8 facings × 3 rows: standing, two walking | the hostiles |
| `units/civilian-male.webp`, `civilian-female.webp`, `civilian-boy.webp`, `civilian-girl.webp`, `civilian-old-male.webp`, `civilian-old-female.webp` | 8 facings × 3 rows each | the townspeople, one sheet to a kind; shirt and trousers painted over in eight colours, and the hair of all but the old in one of five (blond, red, dark blond, brown as drawn, black: `civilianHair`, `HAIR` in `src/render/art.ts`). All are cut at the scale of `civilian-male`, except the boy and the girl, who are made three quarters the size of the grown-ups (`SIZE` in `scripts/import-art/entry.ts`). Which kind each person is is picked by their id (`src/render/civilians.ts`): three in ten each grown man and woman, one in ten each of the others |
| `units/platform-cannon.webp`, `platform-rockets.webp` | 8 facings × 3 rows | the heavy weapon platforms |
| `units/fallen.webp` | 6 kinds × 2 poses | the bodies |
| `units/fallen-extended.webp` | 11 kinds × 2 poses | the same six, then the bodies the first sheet lacks: four townspeople (a woman, a girl, an old woman, an old man) and an investigator; only those five are taken |
| `battlefield/floors.webp` | 5 × 4 | all the floors |
| `battlefield/walls-building.webp` | 4 × 4: each wall north, then west | concrete, plaster, window, broken window, door, open door, plank, low stone; painted over its template |
| `battlefield/hull-fence-hedge.webp` | 5 × 2: north along the top row, west along the bottom | their craft's hull, hatch and open hatch, the fence, the hedge; painted over its template |
| `battlefield/ramps-stairs-earth.webp` | 5 in a row | the two ramps and the two stairs (climbing north, then west) and raised ground; painted over its template |
| `battlefield/props.webp` | 4 × 4 | fourteen props. **Not used: the two stairs**, which do not climb a whole level |
| `battlefield/nature.webp` | 4 × 3 | trees, bushes, cacti, palms, pine, rock. **Not used: the two ramps**, for the same reason |
| `battlefield/cars-and-effects.webp` | 6 × 2 | six cars, fire, smoke. **Not used: the two glows**: the game's glow is light, drawn in code |
| `battlefield/items.webp` | 5 × 4 | what lies on the ground: every piece of gear, and a pile of several. Each is brought to its width in the game (`ACROSS` in `entry.ts`), and kept four times as large too, for the archive |
| `base/rooms.webp` | 12 rooms, the hangar 2 × 2 | the base's rooms |
| `base/aircraft.webp` | 4, nose up | the aircraft in the hangars. They are not drawn after `reference/aircraft/` |
| `base/aircraft-weapons.webp` | 4 × 2, the last cell empty: the cannon, the AIM-9X, the AIM-120D and the beam cannon, then the rounds for the first three | the weapons for a fighter's bays and their rounds (`air:weapon:…`, `air:rounds:…`, painted, brought down to a quarter): in the Hangar tab's bays, the Workshop's list and its item panel, the archive and the manual. The prompt it was made from is in `prompts/aircraft-weapons.md` |
| `base/benches.webp` | 5 × 2: the laboratory's bench, then the workshop's | the benches at the top of the Research and Workshop tabs: empty, someone at it with nothing to do, and three ways of being at work, each person always in the same one. Kept at the size they were drawn, every one in the same box |
| `base/living-quarter-store.webp` | 5 × 2: a bed, then a rack of shelves | in the Rooms tab, a room's places: a bed empty, an operative asleep or awake, a scientist, an engineer; a rack empty to full. Brought in as the benches are |
| `base/containment-psi-lab.webp` | 4 × 2: a cell, then a psi lab chair | a cell empty or holding a skitter, a warder or a drifter; a chair empty, with an operative training, a strong mind training, or left while they are away |
| `base/radars-missile-defence.webp` | 4 × 2: the three radars and the missile defence, quiet above, at work below | the picture of each of those rooms in the Rooms tab: at work while a contact is in its reach, or a raid is coming |
| `base/technologies.webp` | 5 × 4 cards, in the order of `ORDER` in `entry.ts` | a card for each of the laboratories' projects, and last one for a project that cannot be started yet (for what it follows, or for what it uses up): in the Research tab's tree (at half size), the Project panel, the lab benches and the archive's findings. Painted on no grid of pixels, so each is brought down to a quarter of its size, 115 × 84 (`tech:`), and kept too with none of the sheet's pixels lost, 448 × 324 (`tech-large:`), which the Project panel shows smooth at three times the small size |

A new sheet goes in `sheets/`, and the import is then taught its layout (`scripts/import-art/entry.ts`) before
`npm run art` uses it. Pieces that have to join up on the grid (walls, ramps) are best painted over a template:
the import fits each to the box of the sprite it was painted over, and says if one came out of shape.
