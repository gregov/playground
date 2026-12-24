/* The art drawn by hand. Sheets made with an image model (in assets/sheets/) are cut up, cleaned and brought to the
 * game's own size by scripts/import-art (npm run art), which puts them all into one picture, src/art/atlas.png,
 * and writes where each one lies into src/art/index.ts. Where the picture has a sprite, it takes the place of the
 * one drawn in code (sprites.ts, baseView.ts); where it has none, or the picture cannot be loaded, the code's stays.
 *
 * The names below say which sprite serves which part of the game: they are shared with the import. */

import type { Dir, Figure, ItemKind, Unit, UnitKind } from '../state/types.ts';
import { F, O, W } from '../engine/tiles.ts';
import { ART } from '../art/index.ts';
import { type Sprite, spriteOf } from './pix.ts';
import { type CivilianType, civilianHair, civilianType } from './civilians.ts';
import type { Atlas } from './sprites.ts';

const PICTURE = new URL('../art/atlas.png', import.meta.url).href;

/** Floors: the picture, the floor it serves, and which of the floor's variants (all of them if none is given). */
export const FLOOR_ART: readonly (readonly [name: string, floor: number, variant?: number])[] = [
  ['concrete', F.Concrete], ['crop', F.Crop], ['dirt', F.Dirt], ['grass', F.Grass], ['meadow', F.Meadow],
  ['leaves', F.Leaves], ['sand', F.Sand], ['scree', F.Scree], ['snow', F.Snow], ['scorch', F.Scorch],
  ['road', F.Road], ['paving', F.Paving], ['stone', F.Stone], ['wood', F.Wood], ['roof', F.Roof],
  ['hull', F.Hull, 0], ['hull-lit', F.Hull, 1], ['hull-roof', F.HullRoof], ['lift', F.Lift], ['pad', F.Pad],
];
/** Floors with no grain, so that every other tile can be the first one mirrored, and a field repeats less. */
const ANY_WAY_ROUND = new Set(['grass', 'meadow', 'dirt', 'sand', 'snow', 'scree', 'leaves', 'scorch']);

/** Walls: the picture (wall:name:N and wall:name:W) and the wall it serves. */
export const WALL_ART: readonly (readonly [name: string, wall: number])[] = [
  ['concrete', W.Concrete], ['plaster', W.Plaster], ['window', W.Window], ['window-broken', W.WindowBroken],
  ['door', W.Door], ['door-open', W.DoorOpen], ['plank', W.Plank], ['stone-low', W.StoneLow],
  ['hull', W.Hull], ['hull-door', W.HullDoor], ['hull-door-open', W.HullDoorOpen], ['fence', W.Fence], ['hedge', W.Hedge],
];

/** Objects: the picture, the object it serves, and how many pictures there are (object:name:0, :1...). An object
 *  with more variants than pictures takes them in turn, mirrored the second time round. */
export const OBJECT_ART: readonly (readonly [name: string, object: number, count: number])[] = [
  ['barrel', O.Barrel, 1], ['crate', O.Crate, 1], ['hay', O.Hay, 1], ['bed', O.Bed, 1], ['table', O.Table, 1],
  ['shelf', O.Shelf, 1], ['lamp', O.Lamp, 1], ['beacon', O.Beacon, 1], ['console', O.Console, 1], ['core', O.Core, 1],
  ['lift-pad', O.LiftPad, 1], ['machine', O.Machine, 1], ['debris', O.Debris, 1], ['rubble', O.Rubble, 1],
  ['bush', O.Bush, 2], ['cactus', O.Cactus, 2], ['palm', O.Palm, 2], ['pine', O.Pine, 1], ['rock', O.Rock, 1],
  ['tree', O.Tree, 2], ['car', O.Car, 6],
  ['ramp-n', O.RampN, 1], ['ramp-w', O.RampW, 1], ['stairs-n', O.StairsN, 1], ['stairs-w', O.StairsW, 1], ['earth', O.Earth, 1],
];
/** Objects lit on one side and shaded on the other, which a mirror would light from the wrong side: their pictures
 *  are taken in turn, never mirrored. */
const ONE_WAY_ROUND = new Set(['earth']);

/** Things lying on the ground: the picture (item:name), and the kinds of thing it serves. The pile is for several
 *  things in one place; a kind with no picture keeps the shape the code draws it as. */
export const ITEM_ART: readonly (readonly [name: string, kinds: readonly ItemKind[]])[] = [
  ['sidearm', ['sidearm']], ['carbine', ['carbine']], ['heavy-gun', ['heavyGun', 'platformCannon']],
  ['launcher', ['launcher', 'platformLauncher']], ['beamer', ['beamer']],
  ['needler', ['needler']], ['lance', ['lance']], ['charge-cell', ['needlerCharge', 'lanceCharge']],
  ['clip', ['sidearmClip', 'carbineClip']], ['heavy-rounds', ['heavyAP', 'heavyHE', 'heavyIN', 'platformShell']],
  ['rocket', ['rocket', 'platformRocket']], ['grenade', ['grenade']], ['smoke', ['smoke']], ['mine', ['mine']],
  ['charge', ['charge']], ['medkit', ['medkit']], ['sensor', ['sensor']], ['psi-lens', ['psiLens']],
  ['baton', ['baton']], ['pile', []],
];

/* Things on the ground are item:name, and item-large:name four times as large, for the archive.
 * Units are named sheet:row:facing (operative-ready is an operative with one arm raised). The rows are the frames: 0 standing, 1 and 2 walking, and for operatives
 * 3 kneeling. Bodies are fallen:kind:row (two poses); fire flames:0 and :1, smoke smoke:0 and :1; the base's
 * rooms room:kind and its aircraft craft:kind, at twice the plan's scale. The benches of the Research and Workshop
 * tabs are bench:lab:pose and bench:workshop:pose, every one the same size: 0 empty, 1 someone at it with nothing to
 * do, 2 to 4 someone at work. The other rooms' places, for the Rooms tab: bed:0 empty, 1 and 2 an operative asleep
 * or awake, 3 a scientist, 4 an engineer; shelf:0 to 4, empty to full; cell:0 empty, 1 to 3 a skitter, a warder, a
 * drifter; psi:0 empty, 1 training, 2 a strong mind, 3 away; station:kind:0 quiet and :1 at work, for the three
 * radars and the missile defence. The laboratories' projects have a card each, tech:project, and tech:unknown is the card
 * of one that cannot be started yet. An operative's portraits, facing the viewer, are portrait:head, the head and the top
 * of the shoulders, and portrait:body, the whole figure. The investigators have the operative's sheets in a suit:
 * investigator:row:facing, investigator-ready:row:facing, portrait-investigator:head and :body. */

let sheet: { data: Uint8ClampedArray; width: number } | null = null;

/** Loads the picture. Until it has loaded (and if it cannot be), every sprite is the one drawn in code. */
export async function loadArt(): Promise<boolean> {
  if (!Object.keys(ART).length) return false;
  try {
    const image = new Image();
    image.src = PICTURE;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(image, 0, 0);
    sheet = { data: ctx.getImageData(0, 0, canvas.width, canvas.height).data, width: canvas.width };
    return true;
  } catch {
    sheet = null;
    return false;
  }
}

interface Pixels { data: Uint8ClampedArray<ArrayBuffer>; w: number; h: number; ox: number; oy: number; res: number }

/** A sprite's pixels, copied out of the picture; mirrored left to right about the cell's middle if asked. */
function pixels(name: string, mirror = false): Pixels | null {
  const entry = ART[name];
  if (!entry || !sheet) return null;
  const [x, y, w, h, ox, oy, res = 1] = entry;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const from = ((y + j) * sheet.width + x + (mirror ? w - 1 - i : i)) * 4;
      data.set(sheet.data.subarray(from, from + 4), (j * w + i) * 4);
    }
  }
  // (a finer sprite is w / res of the game's pixels across, and its origin is in the game's pixels)
  return { data, w, h, ox: mirror ? -(ox + w / res) : ox, oy, res };
}

/** A colour of the picture to paint over: the hues it covers (degrees), the least saturation and value it needs,
 *  at most how bright it may be, and, if given, the top part of the sprite (a fraction of its height) it is kept to. */
interface Swap { hues: readonly [number, number]; s: number; v: number; vMax?: number; top?: number; to: string }

const ORANGE = { hues: [18, 52], s: 0.45, v: 0.25 } as const;
const SHIRT = { hues: [75, 170], s: 0.3, v: 0.12 } as const;
const TROUSERS = { hues: [195, 250], s: 0.15, v: 0.08, vMax: 0.65 } as const;
// the sheet's townspeople all have brown hair, the dark browns of the head and ponytail: skin is brighter (nothing between
// 0.5 and 0.6 in value), and the shoes, which are brown too, lie below the top third
const HAIR = { hues: [0, 40], s: 0.3, v: 0.12, vMax: 0.5, top: 0.34 } as const;

function hsv(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d > 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  return [(h * 60 + 360) % 360, max === 0 ? 0 : d / max, max / 255];
}

/** Paints each swap's colour over the pixels of its hue, keeping their shading: the brightest of them takes the
 *  new colour as it is, and the others the same colour as much darker as they were. */
function recolour(data: Uint8ClampedArray, swaps: readonly Swap[], w: number): void {
  const which = new Int8Array(data.length / 4).fill(-1);
  const top = swaps.map(() => 0);
  for (let p = 0; p < which.length; p++) {
    if (data[p * 4 + 3] === 0) continue;
    const [h, s, v] = hsv(data[p * 4]!, data[p * 4 + 1]!, data[p * 4 + 2]!);
    const row = Math.floor(p / w);
    const n = swaps.findIndex((sw) => h >= sw.hues[0] && h <= sw.hues[1] && s >= sw.s && v >= sw.v && v <= (sw.vMax ?? 1)
      && (sw.top === undefined || row < sw.top * (which.length / w)));
    if (n < 0) continue;
    which[p] = n;
    top[n] = Math.max(top[n]!, v);
  }
  const rgb = swaps.map((w) => [1, 3, 5].map((i) => parseInt(w.to.slice(i, i + 2), 16)));
  for (let p = 0; p < which.length; p++) {
    const n = which[p]!;
    if (n < 0) continue;
    const k = Math.max(data[p * 4]!, data[p * 4 + 1]!, data[p * 4 + 2]!) / 255 / (top[n] || 1);
    for (let c = 0; c < 3; c++) data[p * 4 + c] = rgb[n]![c]! * k;
  }
}

function artSprite(name: string, mirror = false, swaps: readonly Swap[] = []): Sprite | null {
  const p = pixels(name, mirror);
  if (!p) return null;
  if (swaps.length) recolour(p.data, swaps, p.w);
  return spriteOf(p.data, p.w, p.h, p.ox, p.oy, p.res);
}

/** A picture as it was imported, at its own size: for one shown away from the site, as the archive shows the
 *  large copy of each thing lying on the ground (item-large:name). */
export function artPicture(name: string): HTMLCanvasElement | null {
  return artSprite(name)?.lit ?? null;
}

/** A room or an aircraft for the base's plan, on a square `size` pixels across (twice the plan's own scale). */
export function artPlate(name: string, size: number): { lit: HTMLCanvasElement; dim: HTMLCanvasElement } | null {
  const p = pixels(name);
  if (!p) return null;
  const data = new Uint8ClampedArray(size * size * 4);
  for (let j = 0; j < p.h; j++) {
    const y = p.oy + j;
    if (y < 0 || y >= size) continue;
    for (let i = 0; i < p.w; i++) {
      const x = p.ox + i;
      if (x >= 0 && x < size) data.set(p.data.subarray((j * p.w + i) * 4, (j * p.w + i) * 4 + 4), (y * size + x) * 4);
    }
  }
  const { lit, dim } = spriteOf(data, size, size, 0, 0);
  return { lit, dim };
}

/** The colours drawn in code that the art takes on: an operative's accent, a townsperson's shirt and trousers. */
export interface Palette { accents: readonly string[]; shirts: readonly string[]; legs: readonly string[] }

/** The atlas drawn in code, with every sprite the picture has put in its place. */
export function withArt(atlas: Atlas, palette: Palette): Atlas {
  if (!sheet) return atlas;

  for (const [name, id, only] of FLOOR_ART) {
    const variants = atlas.floors[id];
    if (!variants) continue;
    variants.forEach((_, n) => {
      if (only !== undefined && n !== only) return;
      const sprite = artSprite(`floor:${name}`, n % 2 === 1 && ANY_WAY_ROUND.has(name));
      if (sprite) variants[n] = sprite;
    });
  }
  for (const [name, id] of WALL_ART) {
    const north = artSprite(`wall:${name}:N`);
    const west = artSprite(`wall:${name}:W`);
    if (north && west) atlas.walls[id] = { N: north, W: west };
  }
  for (const [name, id, count] of OBJECT_ART) {
    const variants = atlas.objects[id];
    if (!variants) continue;
    variants.forEach((_, n) => {
      const sprite = artSprite(`object:${name}:${n % count}`, Math.floor(n / count) % 2 === 1 && !ONE_WAY_ROUND.has(name));
      if (sprite) variants[n] = sprite;
    });
  }

  // units are made the first time each one is needed, then kept
  const made = new Map<string, Sprite | null>();
  const once = (key: string, make: () => Sprite | null): Sprite | null => {
    if (!made.has(key)) made.set(key, make());
    return made.get(key)!;
  };
  const coded = { unit: atlas.unit, hostile: atlas.hostile, civilian: atlas.civilian, platform: atlas.platform };

  const corpses = { ...atlas.corpses };
  // a townsperson's body wears what the code's does, not the sheet's green shirt, which no townsperson wears
  const dressed = [{ ...SHIRT, to: palette.shirts[0]! }, { ...TROUSERS, to: palette.legs[1 % palette.legs.length]! }];
  for (const kind of Object.keys(corpses) as UnitKind[]) {
    const poses = [0, 1].flatMap((row) => [false, true].map((mirror) => artSprite(`fallen:${kind}:${row}`, mirror, kind === 'civilian' ? dressed : [])));
    const found = poses.filter((s): s is Sprite => s !== null);
    if (found.length) corpses[kind] = found;
  }
  const lying = new Map<ItemKind, Sprite>();
  for (const [name, kinds] of ITEM_ART) {
    const sprite = artSprite(`item:${name}`);
    if (sprite) for (const kind of kinds) lying.set(kind, sprite);
  }
  const pile = artSprite('item:pile');
  const flames = [artSprite('flames:0'), artSprite('flames:1')];
  const smoke = [artSprite('smoke:0'), artSprite('smoke:1'), artSprite('smoke:0', true)];

  // the townspeople the first sheet has no body for, and the investigators, from the second
  const BODIES: Partial<Record<CivilianType, string>> = {
    female: 'civilian-female', girl: 'civilian-girl', 'old-female': 'civilian-old-female', 'old-male': 'civilian-old-male',
  };
  const fallen = (unit: Unit): Sprite[] => {
    let name: string | undefined;
    let swaps: Swap[] = [];
    if (unit.kind === 'operative' && unit.investigator) name = 'investigator';
    else if (unit.kind === 'civilian') {
      // in their own clothes, and their own hair unless they are old, as they were standing
      const type = civilianType(unit.id);
      name = BODIES[type] ?? 'civilian';
      swaps = [{ ...SHIRT, to: palette.shirts[unit.id % palette.shirts.length]! }, { ...TROUSERS, to: palette.legs[unit.id % palette.legs.length]! }];
      const hair = type.startsWith('old-') ? null : civilianHair(unit.id);
      if (hair) swaps.push({ ...HAIR, to: hair });
    }
    if (!name) return corpses[unit.kind];
    const poses = [0, 1].flatMap((row) => [false, true].map((mirror) =>
      once(`fallen:${name}:${row}:${mirror}:${swaps.map((s) => s.to).join()}`, () => artSprite(`fallen:${name}:${row}`, mirror, swaps))));
    const found = poses.filter((s): s is Sprite => s !== null);
    return found.length ? found : corpses[unit.kind];
  };

  return {
    ...atlas,
    corpses,
    fallen,
    items: pile ? { ...atlas.items, pile } : atlas.items,
    lying: (kind: ItemKind): Sprite => lying.get(kind) ?? atlas.lying(kind),
    bareHands: artSprite('operative:0:0') !== null,
    ready: (colorIndex: number, facing: Dir, kneeling: boolean, frame: number, hand: 0 | 1, figure: Figure = 'operative'): Sprite | null => {
      // an investigator's suit has none of the operative's orange: they are drawn as they are, whatever their colour
      const c = figure === 'investigator' ? 0 : colorIndex % palette.accents.length;
      const row = kneeling ? 3 : frame;
      const swaps = c === 0 ? [] : [{ ...ORANGE, to: palette.accents[c]! }];
      // the left hand's is the right's seen in a mirror: turned about, it faces the way the mirror puts it (0 and 6, 1 and 5,
      // 2 and 4 change places; 3 and 7 stay)
      const seen = hand === 0 ? facing : (((6 - facing) % 8) + 8) % 8;
      return once(`${figure}-ready:${c}:${row}:${hand}:${facing}`, () => artSprite(`${figure}-ready:${row}:${seen}`, hand === 1, swaps))
        ?? (figure === 'operative' ? null : once(`operative-ready:0:${row}:${hand}:${facing}`, () => artSprite(`operative-ready:${row}:${seen}`, hand === 1, [])));
    },
    flames: flames[0] && flames[1] ? [flames[0], flames[1]] : atlas.flames,
    smoke: smoke.every((s) => s) ? (smoke as Sprite[]) : atlas.smoke,
    unit: (colorIndex: number, facing: Dir, kneeling: boolean, frame: number, figure: Figure = 'operative'): Sprite => {
      const row = kneeling ? 3 : frame;
      if (figure === 'investigator') {
        const suit = once(`investigator:${row}:${facing}`, () => artSprite(`investigator:${row}:${facing}`));
        if (suit) return suit;
      }
      const c = colorIndex % palette.accents.length;
      // the art's accent is the first colour, so the first needs no painting over
      const swaps = c === 0 ? [] : [{ ...ORANGE, to: palette.accents[c]! }];
      return once(`operative:${c}:${row}:${facing}`, () => artSprite(`operative:${row}:${facing}`, false, swaps))
        ?? coded.unit(colorIndex, facing, kneeling, frame);
    },
    portrait: (colorIndex: number, part: 'head' | 'body', figure: Figure = 'operative'): HTMLCanvasElement | null => {
      if (figure === 'investigator') {
        const suit = once(`portrait-investigator:${part}`, () => artSprite(`portrait-investigator:${part}`));
        if (suit) return suit.lit;
      }
      const c = colorIndex % palette.accents.length;
      const swaps = c === 0 ? [] : [{ ...ORANGE, to: palette.accents[c]! }];
      return once(`portrait:${part}:${c}`, () => artSprite(`portrait:${part}`, false, swaps))?.lit ?? null;
    },
    hostile: (kind: UnitKind, facing: Dir, frame: number): Sprite =>
      once(`${kind}:${frame}:${facing}`, () => artSprite(`${kind}:${frame}:${facing}`)) ?? coded.hostile(kind, facing, frame),
    civilian: (variant: number, facing: Dir, frame: number, type: CivilianType = civilianType(variant)): Sprite => {
      const shirt = palette.shirts[variant % palette.shirts.length]!;
      const legs = palette.legs[variant % palette.legs.length]!;
      // the old keep the grey the art gives them; the others' hair is one of the colours, brown being the art's own
      const hair = type.startsWith('old-') ? null : civilianHair(variant);
      const swaps: Swap[] = [{ ...SHIRT, to: shirt }, { ...TROUSERS, to: legs }];
      if (hair) swaps.push({ ...HAIR, to: hair });
      return once(`civilian-${type}:${shirt}:${legs}:${hair}:${frame}:${facing}`, () =>
        artSprite(`civilian-${type}:${frame}:${facing}`, false, swaps))
        ?? coded.civilian(variant, facing, frame);
    },
    platform: (kind: 'cannon' | 'rockets', facing: Dir, frame: number): Sprite =>
      once(`platform-${kind}:${frame}:${facing}`, () => artSprite(`platform-${kind}:${frame}:${facing}`))
        ?? coded.platform(kind, facing, frame),
  };
}
