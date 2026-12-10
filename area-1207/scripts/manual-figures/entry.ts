/* Draws the pictures in the player's manual (docs/images/) with the game's own sprites and renderer, as the game
 * shows them: the hand-drawn art where there is some, the code's drawings elsewhere. Bundled with src/ by make.mjs
 * and run in headless Chromium; each picture goes on globalThis.out as a data URL.
 *
 * Each is made at the size it is shown, no wider than the manual's column (800 pixels), so that no browser has to
 * shrink pixel art: the scenes at the game's usual zoom, the units and things three times their size, standing on
 * the game's own floor, the base's rooms and aircraft at the size they were drawn. */

import { artPicture, loadArt } from '../../src/render/art.ts';
import { buildAtlas } from '../../src/render/sprites.ts';
import { BaseView, CELL, PAD } from '../../src/render/baseView.ts';
import { beside, patch, row, trimmed } from '../../src/render/pictures.ts';
import { Renderer } from '../../src/render/renderer.ts';
import { Camera } from '../../src/render/camera.ts';
import { cellToWorld } from '../../src/render/iso.ts';
import { F } from '../../src/engine/tiles.ts';
import { openBattle, type Battle } from '../../src/engine/actions.ts';
import { issueKit, missionFor, newGame, recruit } from '../../src/engine/mission.ts';
import { newCampaign } from '../../src/engine/campaign.ts';
import { here } from '../../src/engine/here.ts';
import { makeRng } from '../../src/state/rng.ts';
import type { Dir, FacilityKind, GameState, Unit } from '../../src/state/types.ts';

const out: Record<string, string> = {};
const WIDE = 800;

// what the game shows is the imported art: without it, what is drawn here would not be what the game shows
if (!(await loadArt())) throw new Error('the art (src/art/atlas.png) did not load: run npm run art');
const atlas = buildAtlas();

const put = (name: string, canvas: HTMLCanvasElement): void => {
  if (canvas.width > WIDE) throw new Error(`${name} is ${canvas.width} pixels wide: more than the manual's column`);
  out[`${name}.png`] = canvas.toDataURL('image/png');
};

/* ---------- units and things, on a patch of ground (src/render/pictures.ts) ---------- */

const grass = atlas.floors[F.Grass]!;
const S = 3 as Dir; // facing the viewer
const SW = 4 as Dir;
const SE = 2 as Dir;

// the squad: four of them, each in the colour that marks them, standing, walking, kneeling; and an investigator
put('squad', patch(row(grass, [
  [atlas.unit(0, SW, false, 0)],
  [atlas.unit(1, S, false, 1)],
  [atlas.unit(2, S, true, 0)],
  [atlas.unit(3, SE, false, 0)],
  [atlas.unit(4, SW, false, 0, 'investigator')],
])));

// the three of them, with an operative for scale, on the deck of their craft
put('hostiles', patch(row(atlas.floors[F.Hull]!, [
  [atlas.unit(0, SE, false, 0)],
  [atlas.hostile('skitter', SW, 0)],
  [atlas.hostile('warder', SW, 0)],
  [atlas.hostile('drifter', SW, 0)],
])));

put('townspeople', patch(row(atlas.floors[F.Paving]!, [11, 12, 7, 0, 1].map((v, n) => [atlas.civilian(v, ([S, SW, SE, S, SW] as Dir[])[n]!, 0)]))));

put('platforms', patch(row(atlas.floors[F.Concrete]!, [
  [atlas.platform('cannon', SW, 0)],
  [atlas.unit(0, SW, false, 0)],
  [atlas.platform('rockets', SW, 0)],
])));

// down: a warder and a skitter, and an operative standing over them
put('fallen', patch(row(grass, [
  [atlas.corpses.warder[0]!],
  [atlas.unit(1, SW, false, 0)],
  [atlas.corpses.skitter[1]!],
])));

// a field of crops on fire: the fire, the black it leaves, and its smoke (as see-through as the game draws it)
{
  const crop = atlas.floors[F.Crop]!;
  const black = atlas.floors[F.Scorch]!;
  const smoke = atlas.smoke;
  put('fire', patch([
    { x: 0, y: 0, floor: black[0]!, on: [[smoke[0]!, 0.55]] },
    { x: 1, y: 0, floor: crop[0]!, on: [atlas.flames[0], [smoke[1]!, 0.45]] },
    { x: 2, y: 0, floor: crop[1]! },
    { x: 0, y: 1, floor: black[1]! },
    { x: 1, y: 1, floor: black[2]!, on: [atlas.flames[1]] },
    { x: 2, y: 1, floor: crop[0]!, on: [atlas.flames[0]] },
    { x: 3, y: 1, floor: crop[1]! },
    { x: 3, y: 0, floor: crop[0]! },
  ]));
}

/* ---------- the base ---------- */

const campaign = newCampaign(1207);
const world = campaign.world!;
const planCanvas = document.createElement('canvas');
const view = new BaseView(planCanvas);

// the aircraft, as they stand in the hangar, in the order of the manual's table
put('aircraft', beside((['kestrel', 'heron', 'merlin', 'condor'] as const).map((k) => trimmed(view.craft(k))), 24));

// the weapons for a fighter's bays, in the order of the manual's table, and under them the rounds they take
{
  const weapons = ['cannon', 'sidewinder', 'amraam', 'beamCannon'].map((id) => artPicture(`air:weapon:${id}`));
  const rounds = ['cannonShells', 'sidewinderMissile', 'amraamMissile'].map((id) => artPicture(`air:rounds:${id}`));
  if (weapons.some((w) => !w) || rounds.some((r) => !r)) throw new Error('the aircraft weapons are not in the art: run npm run art');
  const top = beside(weapons as HTMLCanvasElement[], 16);
  const bottom = beside(rounds as HTMLCanvasElement[], 16);
  const c = document.createElement('canvas');
  c.width = Math.max(top.width, bottom.width);
  c.height = top.height + 16 + bottom.height;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(top, 0, 0);
  ctx.drawImage(bottom, 0, top.height + 16);
  put('air-weapons', c);
}

// every room: the hangar, then the others in the order of the manual's table, in two rows
{
  const singles: FacilityKind[] = ['lift', 'quarters', 'stores', 'lab', 'workshop', 'radar', 'longRadar', 'defence', 'containment', 'deepRadar', 'psiLab'];
  const gap = 8;
  const size = view.room('lift').width;
  const hangar = view.room('hangar');
  const c = document.createElement('canvas');
  c.width = hangar.width + gap + 6 * (size + gap) - gap;
  c.height = Math.max(hangar.height, 2 * size + gap);
  const ctx = c.getContext('2d')!;
  ctx.drawImage(hangar, 0, 0);
  singles.forEach((kind, n) => ctx.drawImage(view.room(kind), hangar.width + gap + (n % 6) * (size + gap), Math.floor(n / 6) * (size + gap)));
  put('rooms', c);
}

// the base a campaign starts with, cut down to its rooms
{
  view.draw({ world, time: 1.3, hover: null, picked: null, placing: null, busy: { lab: true, workshop: true } });
  const sharp = planCanvas.width / (PAD * 2 + CELL * 6);
  const rooms = here(world).facilities;
  const cells = rooms.flatMap((f) => [[f.x, f.y], [f.x + (f.kind === 'hangar' ? 2 : 1), f.y + (f.kind === 'hangar' ? 2 : 1)]]);
  const [cx0, cy0] = [Math.min(...cells.map((c) => c[0]!)), Math.min(...cells.map((c) => c[1]!))];
  const [cx1, cy1] = [Math.max(...cells.map((c) => c[0]!)), Math.max(...cells.map((c) => c[1]!))];
  const at = (cell: number): number => Math.round((PAD + cell * CELL) * sharp);
  const margin = Math.round(PAD * sharp);
  const c = document.createElement('canvas');
  c.width = at(cx1) - at(cx0) + margin * 2;
  c.height = at(cy1) - at(cy0) + margin * 2;
  c.getContext('2d')!.drawImage(planCanvas, at(cx0) - margin, at(cy0) - margin, c.width, c.height, 0, 0, c.width, c.height);
  put('base', c);
}

/* ---------- scenes on the ground, drawn by the game's renderer ---------- */

/** A site seen whole: everything explored and in sight, every hostile and townsperson spotted, nobody selected. */
function scene(game: GameState, frame: (battle: Battle, camera: Camera) => void, w = WIDE, h = 440): HTMLCanvasElement {
  const battle = openBattle(game);
  const { mission } = battle.game;
  mission.map.explored.fill(7);
  battle.sight.visible.fill(7);
  for (const u of mission.units) if (u.faction !== 'squad') battle.spotted.add(u.id);
  mission.selectedId = null;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const camera = new Camera();
  camera.viewW = w;
  camera.viewH = h;
  camera.fit(mission.map);
  camera.scale = 2;
  camera.autoLevel = false;
  frame(battle, camera);
  new Renderer(canvas, atlas, camera).draw({
    battle, time: 0, hover: null, hoverOk: false, reach: null, plan: null, walk: null, aim: null, tracers: [], effects: [],
  });
  return canvas;
}

/** The middle of some units, for the camera to look at. */
const middle = (units: { x: number; y: number }[]): [number, number] =>
  [units.reduce((t, u) => t + u.x, 0) / units.length, units.reduce((t, u) => t + u.y, 0) / units.length];

/** Points the camera where the picture holds the most of these units, whole, from head to feet; of the places
 *  that hold as many, the one nearest their middle. */
function frameOn(battle: Battle, camera: Camera, who: (u: Unit) => boolean): void {
  const { map, units } = battle.game.mission;
  const them = units.filter(who);
  const [mx, my] = middle(them);
  let best = { n: -1, d: Infinity, x: 0, y: 0 };
  for (let y = 0; y < map.h; y++) {
    for (let x = 0; x < map.w; x++) {
      camera.lookAt(x, y, 0, false);
      const n = them.filter((u) => {
        const [wx, wy] = cellToWorld(u.x, u.y, u.z);
        const sx = camera.originX + wx * camera.scale;
        const feet = camera.originY + (wy + 20) * camera.scale;
        return sx > 40 && sx < camera.viewW - 40 && feet > 60 * camera.scale && feet < camera.viewH - 8;
      }).length;
      const d = (x - mx) ** 2 + (y - my) ** 2;
      if (n > best.n || (n === best.n && d < best.d)) best = { n, d, x, y };
    }
  }
  camera.lookAt(best.x, best.y, 0, false);
}

// the squad on the landing zone of a skirmish's farmland
put('landing', scene(newGame(1207), (battle, camera) => {
  const [x, y] = middle(battle.game.mission.units.filter((u) => u.faction === 'squad'));
  camera.lookAt(x - 1, y - 2, 0, false);
}));

// inside the craft, its roof cut away: the crew at their posts
put('wreck', scene(newGame(1207), (battle, camera) => {
  camera.level = 0;
  frameOn(battle, camera, (u) => u.faction === 'hostile');
}));

// a town the others have come to: its streets, its people, and the barge that landed there
{
  const rng = makeRng(1207);
  const taken = new Set<string>();
  const squad = [0, 1, 2, 3].map((id) => ({ soldier: recruit(rng, id, taken), kit: issueKit(), vest: 'field' as const }));
  const { mission, rng: dice } = missionFor(4242, squad, { warders: 2, skitters: 4 }, {
    kind: 'terror', site: { terrain: 'town', craft: { kind: 'barge', landed: true } }, civilians: 12,
  });
  // the roofs cut away, as when a unit goes indoors: people in the houses and in the streets
  put('town', scene({ version: 5, rng: dice, mission }, (battle, camera) => {
    camera.level = 0;
    frameOn(battle, camera, (u) => u.faction !== 'squad');
  }));
}

(globalThis as { out?: Record<string, string> }).out = out;
(globalThis as { done?: boolean }).done = true;
