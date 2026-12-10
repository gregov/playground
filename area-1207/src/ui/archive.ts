/* The archive's pictures: what an entry is about, drawn with the game's own sprites. The aircraft and the rooms as
 * the base's plan shows them, a hostile on the deck of its craft (standing, walking, and dead), their craft landed
 * in a field, a piece of gear as it was drawn (or, without the art, lying on the floor as the code draws it). A
 * finding shows its card, as the laboratories' tree does; without the art, the hostile it is about, or the aircraft or
 * room it has made possible. The aircraft weapons, and the rounds they are loaded with, are shown as the art has them
 * (and have no picture without it: nothing draws them). */

import type { CraftKind, Dir, FacilityKind, Figure, IntruderKind, ItemKind } from '../state/types.ts';
import type { Atlas } from '../render/sprites.ts';
import type { BaseView } from '../render/baseView.ts';
import { beside, craftOnGround, patch, row, scaled, trimmed } from '../render/pictures.ts';
import { ITEM_ART, artPicture } from '../render/art.ts';
import { FACILITIES } from '../engine/base.ts';
import { CRAFT } from '../engine/fleet.ts';
import { F } from '../engine/tiles.ts';

/** The hostiles the archive has an entry for, once their autopsy is done. */
export const HOSTILES = ['skitter', 'warder', 'drifter'] as const;
type Hostile = (typeof HOSTILES)[number];

/** A picture, and whether it is to be shown smooth: one drawn in fine detail is let down smoothly to the size it is
 *  shown at, one blown up from the game's sprites is kept pixelated. */
export interface Picture { src: string; width: number; height: number; smooth?: boolean }

const S = 3 as Dir; // facing the viewer
const SW = 4 as Dir;

export class ArchivePictures {
  /** By what they show: an entry's key, or for a finding, that of what it is about. */
  private readonly made = new Map<string, Picture | null>();
  private readonly atlas: Atlas;
  private readonly view: BaseView;

  constructor(atlas: Atlas, view: BaseView) {
    this.atlas = atlas;
    this.view = view;
  }

  /** The picture for an entry, by its key ("craft:kestrel", "finding:skitterLive"), or null if it has none. Each is
   *  drawn the first time it is asked for. */
  of(key: string): Picture | null {
    // a finding with a card of its own: the card, three times its size
    const [group, id] = key.split(':') as [string, string];
    const card = group === 'finding' ? this.card(id, 3) : null;
    if (card) return card;
    const subject = subjectOf(key);
    if (!subject) return null;
    if (!this.made.has(subject)) {
      const canvas = this.draw(subject);
      this.made.set(subject, picture(canvas));
    }
    return this.made.get(subject)!;
  }

  /** A small picture of what an entry is about, fitted in a square `box` pixels across (drawn at twice that, for
   *  sharp screens), or null if it has none: for the rows of the roster, the hangar and the workshop. */
  thumb(key: string, box = 24): Picture | null {
    const memo = `thumb:${box}:${key}`;
    if (!this.made.has(memo)) {
      const subject = subjectOf(key);
      const [group, what] = key.split(':') as [string, string];
      // a piece of gear as drawn, closely cropped; anything else, its archive picture
      const name = group === 'gear' ? ITEM_ART.find(([, kinds]) => kinds.includes(what as ItemKind))?.[0] : undefined;
      const art = name ? artPicture(`item-large:${name}`) : null;
      // a heavy weapon platform, as it stands on the ground
      const platform = group === 'platform' ? trimmed(this.atlas.platform(what as 'cannon' | 'rockets', SW, 0).lit, 1) : null;
      // a finding, its card, whole
      const card = group === 'finding' ? artPicture(`tech:${what}`) : null;
      const src = platform ?? card ?? (art ? trimmed(art, 1) : subject ? trimmed(this.draw(subject), 1) : null);
      this.made.set(memo, src ? picture(fitted(src, box * 2)) : null);
    }
    return this.made.get(memo)!;
  }

  /** An operative in their colour, facing the viewer, drawn at twice the size it is shown at: their portrait as the
   *  art draws it, or without it, their sprite six times life size. An investigator's, with `figure`. */
  operative(color: number, figure: Figure = 'operative'): Picture {
    const memo = `${figure}:${color}`;
    if (!this.made.has(memo)) {
      const art = this.atlas.portrait(color, 'body', figure);
      this.made.set(memo, art ? { ...picture(art), smooth: true } : picture(scaled(trimmed(this.atlas.unit(color, S, false, 0, figure).lit, 1), 6)));
    }
    return this.made.get(memo)!;
  }

  /** An operative's head in their colour, facing the viewer, in a square: the art's portrait, the head and the top of
   *  the shoulders; or without it, cut from their sprite, the rows from the top down to where the shoulders begin
   *  (where the sprite suddenly widens), six times life size. Either is shown at a half or a third of its size. */
  head(color: number, figure: Figure = 'operative'): Picture {
    const memo = `head:${figure}:${color}`;
    if (!this.made.has(memo)) {
      const art = this.atlas.portrait(color, 'head', figure);
      if (art) {
        this.made.set(memo, { ...picture(art), smooth: true });
        return this.made.get(memo)!;
      }
      const body = trimmed(this.atlas.unit(color, S, false, 0, figure).lit, 0);
      const data = body.getContext('2d')!.getImageData(0, 0, body.width, body.height).data;
      let x0 = body.width;
      let x1 = -1;
      let end = body.height;
      for (let y = 0; y < body.height; y++) {
        let lo = -1;
        let hi = -1;
        for (let x = 0; x < body.width; x++) {
          if (!data[(y * body.width + x) * 4 + 3]) continue;
          if (lo < 0) lo = x;
          hi = x;
        }
        if (lo < 0) continue;
        // the shoulders: a row much wider than the head above it
        if (y > 3 && x1 >= 0 && hi - lo > x1 - x0 + 2) {
          end = y;
          break;
        }
        x0 = Math.min(x0, lo);
        x1 = Math.max(x1, hi);
      }
      const width = x1 - x0 + 1;
      const side = Math.max(width, end);
      // six times life size, shown at half that: three screen pixels to each of the sprite's, never a fraction
      const k = 6;
      const c = document.createElement('canvas');
      c.width = side * k;
      c.height = side * k;
      const ctx = c.getContext('2d')!;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(body, x0, 0, width, end, Math.floor((side - width) / 2) * k, (side - end) * k, width * k, end * k);
      this.made.set(memo, picture(c));
    }
    return this.made.get(memo)!;
  }

  /** The card of one of the laboratories' projects, or of one that cannot be started yet (`unknown`), `k` times its size,
   *  or null without the art. The tree shows it at half its size: on a sharp screen, one of the screen's pixels to
   *  each of the card's. */
  card(id: string, k = 1): Picture | null {
    const memo = `card:${k}:${id}`;
    if (!this.made.has(memo)) {
      const art = artPicture(`tech:${id}`);
      this.made.set(memo, art ? picture(k === 1 ? art : scaled(art, k)) : null);
    }
    return this.made.get(memo)!;
  }

  /** The same card as the sheet has it, every pixel of it, for the Project panel: shown smooth at three times the small
   *  card's size (the sheet's picture is about four times the small card's detail, let down to that). Without it, the
   *  small card blown up; null without the art. */
  cardLarge(id: string): Picture | null {
    const memo = `card-large:${id}`;
    if (!this.made.has(memo)) {
      const art = artPicture(`tech-large:${id}`);
      const small = artPicture(`tech:${id}`);
      this.made.set(memo, art && small ? { src: art.toDataURL('image/png'), width: small.width * 3, height: small.height * 3, smooth: true } : this.card(id, 3));
    }
    return this.made.get(memo)!;
  }

  /** A hangar seen from above as the plan shows it, with the aircraft standing in it (dimmed while it is away), or
   *  empty: for the Hangar tab. Twice the size the plan draws it at, and shown at that. */
  hangar(craft: CraftKind | null, home: boolean): Picture {
    const memo = `hangar:${craft ?? ''}:${home}`;
    if (!this.made.has(memo)) {
      const room = this.view.room('hangar');
      const c = document.createElement('canvas');
      c.width = room.width;
      c.height = room.height;
      const ctx = c.getContext('2d')!;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(room, 0, 0);
      if (craft) {
        ctx.globalAlpha = home ? 1 : 0.35;
        ctx.drawImage(this.view.craft(craft), 0, 0, c.width, c.height);
      }
      this.made.set(memo, picture(c));
    }
    return this.made.get(memo)!;
  }

  /** A bench of the laboratories or the workshops as drawn, `pose` 0 empty, 1 someone at it with nothing to do, 2 to
   *  4 someone at work: made twice its size and shown at its own, so that a sharp screen gives each of the drawing's
   *  pixels two of its own. Every pose is the same size, the bench in the same place. Null without the art. */
  bench(room: 'lab' | 'workshop', pose: number): Picture | null {
    return this.place(`bench:${room}:${pose}`);
  }

  /** One of the places in the base's rooms as drawn, by its name in the art ("bed:0", "cell:2", "station:radar:1"),
   *  made twice its size as a bench is; null without the art. */
  place(name: string): Picture | null {
    if (!this.made.has(name)) {
      const art = artPicture(name);
      this.made.set(name, art ? picture(scaled(art, 2)) : null);
    }
    return this.made.get(name)!;
  }

  private draw(subject: string): HTMLCanvasElement {
    const [group, what] = subject.split(':') as [string, string];
    const { atlas, view } = this;
    switch (group) {
      // twice the size the plan shows them at, as is everything below
      case 'craft':
        return scaled(beside(what.split(',').map((k) => trimmed(view.craft(k as CraftKind))), 24), 2);
      case 'room':
        return scaled(view.room(what as FacilityKind), 2);
      case 'hostile': {
        const kind = what as Hostile;
        return patch(row(atlas.floors[F.Hull]!, [[atlas.hostile(kind, SW, 0)], [atlas.hostile(kind, S, 1)], [atlas.corpses[kind][0]!]]));
      }
      case 'gear': {
        // the drawing kept four times the size it lies on the ground at, shown twice that
        const name = ITEM_ART.find(([, kinds]) => kinds.includes(what as ItemKind))?.[0];
        const drawn = name ? artPicture(`item-large:${name}`) : null;
        if (drawn) return scaled(trimmed(drawn, 6), 2);
        return patch([{ x: 0, y: 0, floor: atlas.floors[F.Concrete]![0]!, on: [atlas.lying(what as ItemKind)] }], 4);
      }
      case 'air':
      case 'rounds': {
        const drawn = artPicture(`air:${group === 'air' ? 'weapon' : 'rounds'}:${what}`);
        return drawn ? scaled(trimmed(drawn, 1), 2) : document.createElement('canvas');
      }
      default:
        return craftOnGround(atlas, what as IntruderKind);
    }
  }
}

const picture = (canvas: HTMLCanvasElement): Picture => ({ src: canvas.toDataURL('image/png'), width: canvas.width, height: canvas.height });

/** A picture made to fit a square `size` pixels across, in the middle of it; smoothed when it is made smaller, blown up
 *  by whole numbers with its pixels kept square when it is made larger. */
function fitted(src: HTMLCanvasElement, size: number): HTMLCanvasElement {
  const fit = Math.min(size / src.width, size / src.height);
  const k = fit >= 1 ? Math.floor(fit) : fit;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = k < 1;
  ctx.imageSmoothingQuality = 'high';
  const w = Math.round(src.width * k);
  const h = Math.round(src.height * k);
  ctx.drawImage(src, Math.floor((size - w) / 2), Math.floor((size - h) / 2), w, h);
  return c;
}

/** What an entry's picture shows, as the key of an entry that shows it ("craft:merlin,condor" for two aircraft),
 *  or null for nothing. */
export function subjectOf(key: string): string | null {
  const [group, id] = key.split(':') as [string, string];
  if (group === 'air' || group === 'rounds') return artPicture(`air:${group === 'air' ? 'weapon' : 'rounds'}:${id}`) ? key : null;
  if (group === 'craft' || group === 'room' || group === 'hostile' || group === 'intruder' || group === 'gear') return key;
  if (group !== 'finding') return null;
  const hostile = HOSTILES.find((h) => id === h || id === `${h}Live`);
  if (hostile) return `hostile:${hostile}`;
  const craft = (Object.keys(CRAFT) as CraftKind[]).filter((k) => CRAFT[k].after === id);
  if (craft.length) return `craft:${craft.join(',')}`;
  const room = (Object.keys(FACILITIES) as FacilityKind[]).find((k) => FACILITIES[k].after === id);
  return room ? `room:${room}` : null;
}
