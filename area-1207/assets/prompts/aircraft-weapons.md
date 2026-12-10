# Prompt for Gemini: the aircraft weapons and their rounds

One sheet, 4 columns × 2 rows, for `assets/sheets/base/`. Paste the prompt below into Gemini (image generation).
Attach, if you can, `assets/sheets/base/aircraft.webp` and one sheet of `battlefield/items.webp` as style references.
After it comes back: save as `assets/sheets/base/aircraft-weapons.webp`, then the import has to be taught the layout
(`scripts/import-art/entry.ts`, `sheets.ts`) before `npm run art`.

What the game needs (from `src/engine/fleet.ts`): four things that go in a fighter's weapon bay, and three kinds of rounds
kept on the shelves. The beam cannon has no rounds (it is charged at the base), so the last cell of the second row stays empty.

---

## The prompt

Create ONE image: a sprite sheet of aircraft weapons and ammunition for a 2D tactical game about a secret
organisation intercepting alien craft. Pixel-art-inspired but painted, crisp, clean edges, NOT photorealistic, NOT
a 3D render, NOT anti-aliased into the background.

**Sheet layout.** Exactly 4 columns × 2 rows of equal square cells, 2048 × 1024 px in total (each cell 512 × 512).
No grid lines, no labels, no text, no numbers, no watermark, no cell borders. Every object is centred in its
cell with at least 40 px of margin all round; nothing touches a cell edge or crosses into the next cell.

**Background.** Pure flat magenta #FF00FF everywhere outside the objects (chroma key). Do not use magenta, pink or
purple-pink anywhere inside the objects. No shadows cast on the background, no gradients in the background, no ground.

**Viewpoint.** Every object seen from the side (a clean orthographic profile, no perspective), horizontal, **pointing
to the right**. Top-left directional light on every object: highlight on the upper edge, shade on the lower edge.
Each object has a 1-pixel-looking near-black outline #0A0D11 (scaled to about 4 px at this size).

**Row 1: the four weapons a fighter carries in its weapon bay** (each drawn as the whole fitted unit, as it would
hang on the aircraft, about 3 times longer than it is tall, filling about 80% of the cell's width):
1. **Cannon**: a rotary 20 mm autocannon pod: six short barrels in a rotating cluster at the muzzle (right), a
   squat gun body with an ammunition feed chute and a belt of shells entering at the rear, a mounting plate on top.
   Gunmetal grey #7B848C with darker #464D55 barrels, a small orange #E06D2B stripe.
2. **AIM-9X Sidewinder**: a slim short-range infrared air-to-air missile on a launch rail: rounded glass seeker
   dome at the nose, four small canard fins just behind it, four larger cropped tail fins, a rocket nozzle at the
   tail. Off-white body #D8D6CE, cool grey #7B848C bands, a small orange #E06D2B marking and a red-grey #C8433D
   warning band, a dark seeker dome. The rail it hangs from is dark grey #464D55.
3. **AIM-120D AMRAAM**: a longer, heavier medium-range radar-guided missile, with a rounded radome nose, long
   narrow body, small cropped fins at the middle and four cropped control fins at the tail, a launch rail
   above it. Same palette as the Sidewinder but about 40% longer and thicker, with olive-grey #6F7C72 body
   section behind the nose and an orange #E06D2B ring.
4. **Beam cannon**: an alien-human hybrid energy weapon: a long smooth pod with a narrow emitter barrel at the
   muzzle, glowing coils and a visible charge chamber in the middle, cooling fins at the back. Dark violet-slate
   #3D3852 body, highlight #5F587A, glowing cyan #6FF5DD in the emitter and coils with a faint lavender
   #A89BFF edge glow. No flames, no smoke.

**Row 2: the rounds** (drawn larger and more detailed than in row 1, as a stack or loose item for a store shelf,
each filling about 70% of its cell):
1. **Cannon shells**: a small neat pile of about eight 20 mm cannon rounds lying together, brass-coloured cases
   #C9A04A (shade #8A6A28, light #E8CB78) with dark grey #464D55 pointed projectiles, plus a short length of
   linked belt (metal links in #7B848C).
2. **Sidewinder missile** as a spare round: the same missile as row 1 cell 2, but seen as a store item, lying
   horizontally on a short flat grey transport cradle with two straps; no rail.
3. **AMRAAM missile** as a spare round: the same missile as row 1 cell 3, on the same kind of cradle, with a
   protective red-orange #C8433D "remove before flight" cap on the nose.
4. **Empty cell**: nothing at all, pure magenta #FF00FF.

**Style.** Consistent with a top-left lit, hand-painted pixel-art look: flat colour areas with 2 to 3 tones of
shading, a few sharp highlights, small rivets and panel lines, no soft airbrush, no motion blur, no lens flare,
no text or markings that look like letters. Realistic proportions, military and slightly sci-fi, matching these
shared colours: off-white #D8D6CE, cool grey #7B848C, dark slate #2B3744, orange markings #E06D2B, outline
#0A0D11, alien glow #6FF5DD / #A89BFF.

Output only the image.
