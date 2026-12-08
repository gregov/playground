/* The Earth, drawn by hand in a few hundred points: coastlines as flat lists of longitude and
 * latitude, the regions that pay for the unit, and their cities. Coarse on purpose: it is a map
 * for a game, read at a glance, not an atlas.
 *
 * From the outlines a grid is filled in once (half a degree to a cell) that says, for any point,
 * whether it is sea or what kind of land. Everything else asks the grid. */

import type { LonLat } from '../state/types.ts';
import { distanceKm } from './geo.ts';

/* Coastlines: longitude, latitude, longitude, latitude… going round each landmass.
 * Longitudes run past 180 where a coast crosses the date line. */
const LAND: readonly (readonly number[])[] = [
  // North and Central America
  [-168, 66, -162, 70, -156, 71, -141, 70, -128, 70, -115, 69, -105, 68, -95, 69, -86, 69, -81, 66, -87, 64, -94, 60,
    -93, 57, -85, 55, -82, 53, -80, 51, -79, 55, -77, 60, -78, 62, -73, 62, -70, 60, -65, 60, -61, 56, -56, 52, -60, 50,
    -65, 48, -61, 46, -66, 44, -70, 43.5, -70, 41.5, -74, 40.5, -75.5, 38, -76, 35, -81, 31, -80, 26.5, -80.5, 25,
    -82, 27, -83, 30, -88, 30, -90, 29, -94, 29.5, -97, 27.5, -97.5, 22, -96, 19, -94, 18, -91, 18.5, -90, 21, -87, 21.5,
    -88, 16, -83.5, 15, -83.5, 11, -82, 9, -79.5, 9.5, -77.5, 8.5, -78, 7.5, -80, 7.5, -83, 8.5, -85.5, 10, -87.5, 13,
    -91, 14, -94, 16, -97, 15.7, -101, 17.5, -105.5, 20, -105.5, 22.5, -109, 25.5, -112.5, 29, -114.7, 31.5, -114.5, 30,
    -112, 26, -109.5, 23, -112, 24.5, -114.5, 28, -116, 30.5, -117, 32.5, -120.5, 34.5, -122, 37, -124, 40.5, -124, 46.5,
    -125, 49, -128, 51.5, -130.5, 54.5, -134, 58, -137, 58.5, -140, 60, -146, 61, -150, 59.5, -153, 58, -157, 56.5,
    -162, 55, -160, 58.5, -162, 60, -165.5, 62, -164, 64.5],
  // Baffin Island, Victoria Island, Ellesmere Island, Newfoundland
  [-85, 72, -78, 73.5, -68, 71, -62, 67, -65, 62.5, -72, 63.5, -76, 66, -80, 69],
  [-118, 72, -105, 73, -100, 70.5, -108, 68.5, -116, 69],
  [-90, 77, -75, 78.5, -62, 82, -70, 83, -85, 81, -92, 79],
  [-59, 47.6, -55.5, 46.8, -52.7, 47.5, -55.5, 51.5, -58, 50],
  // Cuba, Hispaniola
  [-85, 22, -80, 23.2, -74.2, 20.2, -77.5, 19.9, -82, 21.8],
  [-74.4, 19.8, -70, 19.9, -68.4, 18.5, -71.5, 17.7, -74.4, 18.4],
  // South America
  [-77.5, 8.5, -75, 11, -72, 12, -71, 11.5, -68, 11, -64, 10.5, -61, 10.5, -60, 8.5, -57, 6, -52, 5, -50, 1, -48, -1,
    -44, -2.5, -40, -3, -37, -5, -35, -8, -37.5, -12, -39, -17, -41, -22, -44.5, -23.5, -48.5, -27, -51, -31, -53.5, -34,
    -57, -35, -57, -38, -62, -39, -65, -41, -63.5, -42.5, -65.5, -45, -67.5, -46.5, -66, -48, -69, -51, -68.5, -53,
    -71, -54, -74, -52.5, -75.5, -48, -74, -44, -73.5, -39, -71.5, -33, -71.5, -28, -70.3, -20, -70.5, -18, -76, -14,
    -79, -8, -81, -6, -81, -4.5, -80, -2.5, -80.5, -0.5, -79.5, 1, -78.5, 2.5, -77.5, 4, -77.5, 7],
  // Europe and Asia
  [-9, 37, -9.5, 43, -1.5, 43.5, -1.2, 46, -4.5, 48.3, -1.5, 48.7, 2, 51, 4, 52, 8.5, 54, 8.5, 57, 10.5, 57.5, 10, 55.5,
    12, 54.2, 14, 54, 19, 54.5, 21, 55.5, 21.5, 57.5, 24, 58.5, 23.5, 59.5, 30, 60, 25, 60.2, 22.5, 60, 21.3, 61,
    21.3, 62.5, 22.5, 63.5, 24.5, 64.7, 25.2, 65.5, 23, 65.8, 21.3, 65, 20.5, 63.8, 18.5, 62.8, 17.3, 61.5, 17.2, 60.5,
    18.5, 59.5, 16.5, 57, 14.5, 56, 13, 55.4, 12, 57.5, 11, 59, 8, 58, 5.5, 59, 5, 61.5, 8.5, 63.5, 12, 65.5, 14.5, 68,
    19, 70, 25.5, 71, 31, 70, 33.5, 69.5, 41, 67, 41, 66, 35, 66.5, 34.5, 64.5, 38, 64.5, 40.5, 65, 44, 66, 44, 68.5,
    53, 68.5, 60, 69, 68, 69, 70, 73, 80, 73.5, 87, 75.5, 100, 77.5, 104, 77.7, 113, 74, 120, 73, 130, 71, 140, 72.5,
    150, 71, 160, 70, 170, 70, 178, 69, 190, 66, 187, 64.5, 179, 62.5, 172, 61, 166, 60, 163, 58, 162.5, 56, 160, 53,
    156.7, 51, 156, 54, 155.5, 56, 156.5, 58, 159, 60, 162, 61.8, 157, 61.5, 152, 59, 145, 59.3, 140, 57.5, 137.5, 54.5,
    141, 53.5, 141, 52, 140, 48, 138, 46.5, 135.5, 44, 132, 43, 130, 42.5, 129.5, 41, 129.5, 37, 129, 35, 126.5, 34.5,
    126.5, 37.5, 125, 38, 124.5, 40, 121.5, 39, 122, 40.5, 119, 39, 118, 38, 120.5, 37.5, 122.5, 37, 119.5, 35,
    121, 32, 122, 30, 120, 27, 117, 23.5, 114, 22.3, 110.5, 21, 108, 21.5, 106.5, 19, 108.5, 15.5, 109.3, 12.5,
    106.5, 9.5, 105, 8.7, 105, 10.5, 102.5, 12, 100.5, 13.5, 99.5, 10.5, 101, 6.5, 103.5, 1.5, 100.5, 4, 98.5, 8,
    98, 12, 97.5, 16.5, 95, 16, 94, 19, 92, 21.5, 90, 22, 87, 21.5, 85, 19.5, 80.3, 15, 80, 13, 79.5, 10.5, 77.5, 8,
    75, 12, 73, 17, 72.8, 19, 72.5, 21.5, 70, 21, 69, 22.3, 67, 24.5, 62, 25.2, 57.5, 25.5, 56.5, 27, 51.5, 27.8,
    50, 30, 48, 30, 50, 26.5, 51.5, 25.5, 54, 24, 56.3, 26.2, 56.6, 24.5, 59.8, 22.5, 57.5, 19, 55, 17, 52, 16,
    45, 13, 43.5, 12.7, 42.5, 16.5, 39, 21.5, 35, 28, 34.5, 29.5, 32.5, 30, 34.3, 31.3, 35.5, 33.5, 36, 36.5, 33, 36,
    30.5, 36.5, 27.5, 37, 26.5, 39.5, 29, 41, 35, 42, 41.5, 41.5, 39, 44, 37.5, 45.5, 39.2, 47.2, 35, 46, 33.5, 45,
    30.7, 46.5, 28.5, 44, 28, 41.5, 26, 40.8, 24, 40.8, 23, 40.5, 23, 39, 24, 38, 23, 36.5, 21.5, 37, 20, 39.5,
    19.5, 41.5, 16.5, 43, 13.8, 45.6, 12.3, 45.3, 12.5, 44, 16, 41.5, 18.5, 40.2, 17, 39, 16, 38, 15.7, 40,
    12.5, 41.7, 10.5, 43, 8.8, 44.4, 6, 43, 3, 43.3, 3.2, 41.8, 0.5, 40.5, -0.3, 38.8, -2, 36.8, -5.3, 36.1, -6.5, 37],
  // Great Britain, Ireland, Iceland
  [-5.7, 50, -3, 50.6, 1.4, 51.2, 1.7, 52.7, 0.3, 53, -0.2, 54.5, -1.6, 55.5, -1.8, 57.5, -3.5, 58.6, -5, 58.6,
    -6.2, 57.5, -5.5, 56, -4.8, 54.8, -3, 54, -3.2, 53.3, -4.6, 53.2, -4.2, 52.2, -5.2, 51.8, -3, 51.3],
  [-10, 51.8, -6.3, 52.2, -6, 53.5, -5.5, 54.8, -7.5, 55.3, -10, 54.2],
  [-24, 65.5, -22, 66.4, -16, 66.4, -13.5, 65, -15, 64.2, -19, 63.4, -22.7, 63.8],
  // Africa, Madagascar
  [-5.9, 35.8, -2, 35.2, 3, 36.9, 10, 37.3, 11, 33.5, 15, 32.4, 19.5, 30.5, 20, 32.5, 25, 31.7, 31, 31.5, 32.5, 30,
    34, 27, 35.5, 24, 37.2, 21, 38.5, 18, 39.5, 15.5, 43, 12.5, 44, 10.5, 51.2, 11.8, 50.5, 9, 48, 5, 45.5, 2,
    42, -1.5, 40, -4, 39.3, -7, 40.5, -11, 40.5, -15, 37, -17.5, 35, -20, 35.5, -24, 32.8, -26, 31, -29.8, 27, -33.8,
    20, -34.8, 18.3, -34, 17.5, -31, 15.5, -27, 14.5, -22.5, 12, -17.5, 13.5, -12.5, 12.2, -6, 9, -1, 9.5, 3.5,
    7, 4.5, 4, 6.3, 1, 6, -3, 5, -7.5, 4.5, -11, 6.8, -13.5, 9.5, -16.7, 12.5, -17.5, 14.7, -16.3, 19, -17, 21,
    -16, 24, -13, 27.5, -10, 29.5, -9.7, 31.5, -7, 33.8],
  [49.3, -12, 50.3, -15.5, 47.5, -25, 44, -25, 43.5, -22, 44.5, -16],
  // Australia, Tasmania, New Zealand, New Guinea
  [114, -22, 116, -20.5, 121, -19.5, 123, -17, 126, -14, 129.5, -15, 131, -12.2, 136.5, -12, 135.5, -15, 140.5, -17.5,
    141.5, -12.5, 142.5, -10.7, 145.5, -14.5, 146.5, -19, 149.5, -22.5, 153, -25.5, 153.5, -28.5, 151.3, -33.8,
    150, -37.3, 146.5, -39, 143.5, -38.7, 140.5, -38, 138, -35.5, 136, -35, 135.5, -33, 134, -32.8, 131, -31.5,
    126, -32.3, 123.5, -34, 118, -35, 115.2, -34.3, 115.7, -32, 114, -27.5, 113.5, -24.5],
  [144.7, -40.8, 148.3, -40.9, 148, -43.2, 146, -43.6, 145.2, -42.2],
  [172.7, -34.5, 175.5, -36.5, 178.5, -37.8, 177, -39.5, 175.3, -41.5, 174.8, -39.8, 173.8, -39.3, 174.7, -37],
  [172.7, -40.6, 174.3, -41.8, 172.8, -43.8, 171, -45.8, 168.5, -46.6, 166.5, -45.8, 170.5, -42.8],
  [131, -0.8, 134, -0.8, 137.5, -1.7, 141, -2.6, 145.8, -5, 147.8, -6.5, 150.5, -10.3, 147, -9.5, 143.5, -8.5,
    141, -9, 138.5, -8.3, 138, -5.5, 134.5, -4, 132, -2.8],
  // Borneo, Sumatra, Java, Sulawesi, Luzon, Mindanao
  [109, 1.5, 113, 3.5, 117, 7, 119, 5, 117.8, 1, 116.5, -3.5, 114.5, -4, 110.5, -3],
  [95.3, 5.6, 98, 4, 103.5, -1, 106, -5.8, 104.5, -5.9, 101, -3, 98.5, 1.5],
  [105.5, -6.8, 108.5, -6.6, 111, -6.5, 114.5, -7.7, 114.3, -8.6, 108, -7.8],
  [119.5, -5.5, 119.8, -2.5, 120, 0.8, 124.8, 1.5, 121.5, -0.8, 123, -4.5, 121, -5],
  [120.5, 18.5, 122.3, 18.3, 122, 14, 124, 12.8, 121, 13.5, 120, 16],
  [122, 7, 125.5, 9.7, 126.5, 7, 125.5, 5.8],
  // Japan, Sakhalin, Taiwan, Sri Lanka
  [130.9, 34, 132.5, 35.5, 136, 36, 137, 37.3, 139.5, 38.3, 140, 40.5, 141.4, 41.4, 142, 39.5, 141, 37, 140.8, 35.7,
    139.7, 35, 137, 34.6, 135.7, 33.5, 135, 34.6, 132.5, 34.2],
  [130, 33.6, 131.7, 33.6, 131.3, 31.4, 130.2, 31.2, 129.8, 32.8],
  [140, 41.5, 141.5, 45.3, 145.3, 43.3, 143.3, 42, 141, 42.6],
  [142, 54.3, 143.3, 52, 143.5, 49, 143.2, 46, 142, 46, 142, 50, 141.8, 53],
  [121, 25.2, 122, 24.8, 120.8, 22, 120.1, 23],
  [80, 9.7, 81.8, 7.5, 81, 6, 80, 6, 79.7, 8],
];

/** Greenland is land under ice: drawn like the rest, coloured differently. */
const GREENLAND: readonly number[] = [
  -73, 78, -60, 82, -40, 83.5, -22, 82, -18, 76, -22, 70, -27, 68, -40, 65, -43, 60, -48, 61, -51, 64, -54, 68, -55, 72, -60, 76,
];

/** Water inside the land: the Caspian Sea and the Great Lakes. */
const LAKES: readonly (readonly number[])[] = [
  [47, 45, 51, 46.5, 53, 45, 51, 42.5, 53.5, 40.5, 53.8, 37, 50, 36.8, 49, 38.5, 49.5, 41, 47, 43],
  [-92, 48.5, -85, 48, -80.5, 45.5, -80, 43.2, -83, 41.8, -87.5, 42, -88, 46],
];

/** Dry country, as boxes: west, south, east, north. */
const DESERTS: readonly (readonly number[])[] = [
  [-17, 15, 35, 31], [35, 14, 60, 31], [50, 28, 68, 44], [88, 37, 112, 46], [118, -30, 145, -19],
  [12, -29, 24, -18], [-118, 23, -102, 36], [-72, -28, -68, -16],
];

/** Rain forest, as boxes. */
const JUNGLES: readonly (readonly number[])[] = [[-78, -12, -45, 6], [8, -6, 30, 6], [94, -10, 152, 10]];

/** What is at a point: sea, or one of five kinds of land. */
export const Biome = { Sea: 0, Grass: 1, Forest: 2, Desert: 3, Tundra: 4, Ice: 5 } as const;

export const MASK_W = 720;
export const MASK_H = 360;
let mask: Uint8Array | null = null;

const inBox = (lon: number, lat: number, box: readonly number[]): boolean =>
  lon >= box[0]! && lon <= box[2]! && lat >= box[1]! && lat <= box[3]!;

/** Fills a polygon, given as longitudes and latitudes, into the grid: row by row, between the edges it crosses. */
function fill(grid: Uint8Array, outline: readonly number[], value: number): void {
  const n = outline.length / 2;
  for (let j = 0; j < MASK_H; j++) {
    const lat = 90 - (j + 0.5) * (180 / MASK_H);
    const crossings: number[] = [];
    for (let k = 0; k < n; k++) {
      const ax = outline[2 * k]!;
      const ay = outline[2 * k + 1]!;
      const bx = outline[2 * ((k + 1) % n)]!;
      const by = outline[2 * ((k + 1) % n) + 1]!;
      if ((ay <= lat && by > lat) || (by <= lat && ay > lat)) crossings.push(ax + ((lat - ay) / (by - ay)) * (bx - ax));
    }
    crossings.sort((a, b) => a - b);
    for (let k = 0; k + 1 < crossings.length; k += 2) {
      const from = Math.ceil((crossings[k]! + 180) / (360 / MASK_W) - 0.5);
      const to = Math.ceil((crossings[k + 1]! + 180) / (360 / MASK_W) - 0.5) - 1;
      for (let i = from; i <= to; i++) grid[j * MASK_W + (((i % MASK_W) + MASK_W) % MASK_W)] = value;
    }
  }
}

/** The grid of the Earth: one byte to a cell of half a degree, west to east, north to south. Built once. */
export function landMask(): Uint8Array {
  if (mask) return mask;
  const grid = new Uint8Array(MASK_W * MASK_H);
  for (const outline of LAND) fill(grid, outline, Biome.Grass);
  fill(grid, GREENLAND, Biome.Ice);
  for (const lake of LAKES) fill(grid, lake, Biome.Sea);
  for (let j = 0; j < MASK_H; j++) {
    const lat = 90 - (j + 0.5) * (180 / MASK_H);
    for (let i = 0; i < MASK_W; i++) {
      const lon = -180 + (i + 0.5) * (360 / MASK_W);
      const at = j * MASK_W + i;
      // Antarctica: everything south of a wavering line, with the peninsula reaching up towards Cape Horn
      const shore = lon > -68 && lon < -56 ? -63.5 : -69 - 4 * Math.sin(((lon + 40) * Math.PI) / 90);
      if (lat < shore) grid[at] = Biome.Ice;
      if (grid[at] !== Biome.Grass) continue;
      // The kinds of country are given as boxes and bands. Looked up a little off true, by an amount
      // that wanders from place to place, their edges come out ragged instead of ruled.
      const a = lat + 2.2 * Math.sin(lon * 0.21) + 1.4 * Math.sin(lon * 0.53 + 1);
      const o = lon + 2.2 * Math.sin(lat * 0.31) + 1.4 * Math.sin(lat * 0.47 + 2);
      if (a > 71) grid[at] = Biome.Ice;
      else if (a > 60) grid[at] = Biome.Tundra;
      else if (DESERTS.some((box) => inBox(o, a, box))) grid[at] = Biome.Desert;
      else if (JUNGLES.some((box) => inBox(o, a, box)) || (a > 49 && a <= 60)) grid[at] = Biome.Forest;
    }
  }
  mask = grid;
  return grid;
}

/** The kind of ground at a point. */
export function biomeAt(p: LonLat): number {
  const i = Math.min(MASK_W - 1, Math.max(0, Math.floor((((p.lon + 180) % 360 + 360) % 360) / (360 / MASK_W))));
  const j = Math.min(MASK_H - 1, Math.max(0, Math.floor((90 - p.lat) / (180 / MASK_H))));
  return landMask()[j * MASK_W + i]!;
}

/** Is there ground here that a craft could come down on and a squad could walk on? Not the ice caps. */
export function isLand(p: LonLat): boolean {
  const biome = biomeAt(p);
  return biome !== Biome.Sea && biome !== Biome.Ice;
}

/* ---------- the regions that fund the unit ---------- */

/** A city: a dot on the globe and a name. Where the coarse coastline would leave one in the water,
 *  it has been moved a few tens of kilometres ashore. */
export interface City extends LonLat {
  name: string;
}

export interface RegionDef {
  id: string;
  name: string;
  /** Roughly where it is: boxes of west, south, east, north. A point belongs to the first region that claims it. */
  boxes: readonly (readonly number[])[];
  cities: readonly City[];
  /** What it pays in a month to begin with, in thousands. */
  funding: number;
  /** How much of the wreck's kind of traffic it draws. The unit's own part of the world sees more of it. */
  traffic: number;
}

export const REGIONS: readonly RegionDef[] = [
  {
    id: 'mea', name: 'North Africa and the Middle East', funding: 75, traffic: 2,
    boxes: [[-18, 15, 63, 37], [26, 36, 45, 42]],
    cities: [
      { name: 'Cairo', lon: 31.2, lat: 30 }, { name: 'Istanbul', lon: 29, lat: 41 }, { name: 'Tehran', lon: 51.4, lat: 35.7 },
      { name: 'Riyadh', lon: 46.7, lat: 24.7 }, { name: 'Algiers', lon: 3.1, lat: 36.7 },
    ],
  },
  {
    id: 'weu', name: 'Western Europe', funding: 155, traffic: 3,
    boxes: [[-25, 35, 16, 72]],
    cities: [
      { name: 'London', lon: -0.1, lat: 51.5 }, { name: 'Paris', lon: 2.35, lat: 48.9 }, { name: 'Berlin', lon: 13.4, lat: 52.5 },
      { name: 'Madrid', lon: -3.7, lat: 40.4 }, { name: 'Rome', lon: 12.5, lat: 41.9 }, { name: 'Oslo', lon: 10.75, lat: 59.9 },
    ],
  },
  {
    id: 'eeu', name: 'Eastern Europe', funding: 80, traffic: 2.5,
    boxes: [[16, 35, 45, 72]],
    cities: [
      { name: 'Warsaw', lon: 21, lat: 52.2 }, { name: 'Kyiv', lon: 30.5, lat: 50.45 }, { name: 'Moscow', lon: 37.6, lat: 55.75 },
      { name: 'Athens', lon: 23.7, lat: 38 }, { name: 'Helsinki', lon: 24.9, lat: 60.2 },
    ],
  },
  {
    id: 'afr', name: 'Africa south of the Sahara', funding: 50, traffic: 1,
    boxes: [[-18, -36, 52, 15]],
    cities: [
      { name: 'Lagos', lon: 3.4, lat: 6.5 }, { name: 'Nairobi', lon: 36.8, lat: -1.3 }, { name: 'Kinshasa', lon: 15.3, lat: -4.3 },
      { name: 'Johannesburg', lon: 28, lat: -26.2 }, { name: 'Dakar', lon: -17.4, lat: 14.7 },
    ],
  },
  {
    id: 'nas', name: 'Northern Asia', funding: 60, traffic: 1,
    boxes: [[45, 42, 180, 78]],
    cities: [
      { name: 'Novosibirsk', lon: 82.9, lat: 55 }, { name: 'Almaty', lon: 76.9, lat: 43.2 }, { name: 'Irkutsk', lon: 104.3, lat: 52.3 },
      { name: 'Vladivostok', lon: 131.9, lat: 43.1 },
    ],
  },
  {
    id: 'sas', name: 'South Asia', funding: 75, traffic: 0.7,
    boxes: [[63, 5, 93, 42]],
    cities: [
      { name: 'Delhi', lon: 77.2, lat: 28.6 }, { name: 'Mumbai', lon: 73.4, lat: 19.1 }, { name: 'Karachi', lon: 67, lat: 24.9 },
      { name: 'Dhaka', lon: 90.4, lat: 23.8 },
    ],
  },
  {
    id: 'eas', name: 'East Asia', funding: 145, traffic: 0.7,
    boxes: [[93, 20, 146, 42]],
    cities: [
      { name: 'Beijing', lon: 116.4, lat: 39.9 }, { name: 'Shanghai', lon: 121, lat: 31.2 }, { name: 'Tokyo', lon: 139.7, lat: 35.7 },
      { name: 'Seoul', lon: 127, lat: 37.6 }, { name: 'Hong Kong', lon: 113.7, lat: 22.6 },
    ],
  },
  {
    id: 'oce', name: 'South-east Asia and Oceania', funding: 65, traffic: 0.6,
    boxes: [[93, -50, 180, 20]],
    cities: [
      { name: 'Jakarta', lon: 106.8, lat: -6.9 }, { name: 'Bangkok', lon: 100.5, lat: 13.75 }, { name: 'Sydney', lon: 151.2, lat: -33.9 },
      { name: 'Manila', lon: 121, lat: 14.6 }, { name: 'Perth', lon: 115.9, lat: -32 },
    ],
  },
  {
    id: 'cam', name: 'Central America', funding: 40, traffic: 0.6,
    boxes: [[-118, 7, -58, 25]],
    cities: [
      { name: 'Mexico City', lon: -99.1, lat: 19.4 }, { name: 'Havana', lon: -81.9, lat: 22.5 }, { name: 'Panama', lon: -79.5, lat: 9 },
      { name: 'Caracas', lon: -66.9, lat: 10.5 },
    ],
  },
  {
    id: 'nam', name: 'North America', funding: 180, traffic: 1,
    boxes: [[-170, 25, -50, 75], [-75, 58, -10, 85]],
    cities: [
      { name: 'New York', lon: -74, lat: 40.7 }, { name: 'Chicago', lon: -87.6, lat: 41.9 }, { name: 'Los Angeles', lon: -118.2, lat: 34 },
      { name: 'Toronto', lon: -79.4, lat: 43.7 }, { name: 'Vancouver', lon: -123.1, lat: 49.3 }, { name: 'Houston', lon: -95.4, lat: 29.8 },
    ],
  },
  {
    id: 'sam', name: 'South America', funding: 65, traffic: 0.6,
    boxes: [[-82, -56, -34, 13]],
    cities: [
      { name: 'Sao Paulo', lon: -46.6, lat: -23.5 }, { name: 'Buenos Aires', lon: -58.4, lat: -34.6 }, { name: 'Lima', lon: -77, lat: -12 },
      { name: 'Bogota', lon: -74.1, lat: 4.7 }, { name: 'Santiago', lon: -70.7, lat: -33.4 },
    ],
  },
];

/** The region a point lies in, or null over open sea and the ice. */
export function regionAt(p: LonLat): RegionDef | null {
  return REGIONS.find((region) => region.boxes.some((box) => inBox(p.lon, p.lat, box))) ?? null;
}

/** The five areas the regions fall into: the larger picture, for the graphs. */
export const AREAS: readonly { id: string; name: string; regions: readonly string[] }[] = [
  { id: 'americas', name: 'The Americas', regions: ['nam', 'cam', 'sam'] },
  { id: 'europe', name: 'Europe', regions: ['weu', 'eeu'] },
  { id: 'africa', name: 'Africa and the Middle East', regions: ['mea', 'afr'] },
  { id: 'asia', name: 'Asia', regions: ['nas', 'sas', 'eas'] },
  { id: 'oceania', name: 'Oceania', regions: ['oce'] },
];

/** The area a region belongs to. */
export function areaOf(regionId: string): (typeof AREAS)[number] | undefined {
  return AREAS.find((a) => a.regions.includes(regionId));
}

export function regionById(id: string | null): RegionDef | undefined {
  return REGIONS.find((region) => region.id === id);
}

/* ---------- the ground, by place ---------- */

/** Coarse boxes of mountains, west, south, east, north. The rest of the ground is what the globe shows. */
const MOUNTAINS: readonly (readonly [number, number, number, number])[] = [
  [5, 44, 16, 48], // the Alps
  [70, 27, 100, 40], // the Himalaya and the plateau behind
  [-80, -40, -65, 5], // the Andes
  [-125, 35, -104, 55], // the Rockies
  [38, 36, 50, 43], // the Caucasus and the highlands to the south
];

/** How close to a city a site has to be for the squad to land in a town. */
const TOWN_KM = 40;

/** The city nearest a point, and how far it is. */
export function nearestCity(p: LonLat): { name: string; km: number; at: LonLat } | null {
  let best: { name: string; km: number; at: LonLat } | null = null;
  for (const region of REGIONS) {
    for (const city of region.cities) {
      const km = distanceKm(p, city);
      if (!best || km < best.km) best = { name: city.name, km, at: city };
    }
  }
  return best;
}

/** What the ground is like at a point on land, as the globe paints it: a town close to a city; mountains where
 *  they are; then desert, snow on the tundra, jungle where the forest is tropical, forest, and farmland. */
export function terrainAt(p: LonLat): 'farmland' | 'forest' | 'jungle' | 'desert' | 'snow' | 'mountains' | 'town' {
  if ((nearestCity(p)?.km ?? Infinity) <= TOWN_KM) return 'town';
  if (MOUNTAINS.some((box) => inBox(p.lon, p.lat, box))) return 'mountains';
  const biome = biomeAt(p);
  if (biome === Biome.Desert) return 'desert';
  if (biome === Biome.Tundra || biome === Biome.Ice) return 'snow';
  if (biome === Biome.Forest) return Math.abs(p.lat) < 25 ? 'jungle' : 'forest';
  return 'farmland';
}
