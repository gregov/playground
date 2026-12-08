/* Geometry on the globe: positions as longitude and latitude in degrees, distances in kilometres
 * along great circles, and where the sun stands at a given moment. */

import type { LonLat } from '../state/types.ts';

export const EARTH_RADIUS = 6371;
const RAD = Math.PI / 180;

export type Vec = [number, number, number];

/** A point on the globe as a vector of length 1: x through (0°, 0°), y through 90° east, z through the north pole. */
export function toVec(p: LonLat): Vec {
  const lat = p.lat * RAD;
  const lon = p.lon * RAD;
  return [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];
}

export function fromVec(v: Vec): LonLat {
  return { lon: Math.atan2(v[1], v[0]) / RAD, lat: Math.asin(Math.max(-1, Math.min(1, v[2]))) / RAD };
}

/** Longitude brought back into -180 to 180. */
export function wrapLon(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

/** The angle between two points as seen from the centre of the Earth, in radians. */
function angle(a: LonLat, b: LonLat): number {
  const va = toVec(a);
  const vb = toVec(b);
  return Math.acos(Math.max(-1, Math.min(1, va[0] * vb[0] + va[1] * vb[1] + va[2] * vb[2])));
}

export function distanceKm(a: LonLat, b: LonLat): number {
  return angle(a, b) * EARTH_RADIUS;
}

/** The point a given distance from a towards b along the great circle. Never goes past b. */
export function towards(a: LonLat, b: LonLat, km: number): LonLat {
  const total = angle(a, b);
  const want = km / EARTH_RADIUS;
  if (total < 1e-9 || want >= total) return { lon: b.lon, lat: b.lat };
  const va = toVec(a);
  const vb = toVec(b);
  const sin = Math.sin(total);
  const ka = Math.sin(total - want) / sin;
  const kb = Math.sin(want) / sin;
  return fromVec([va[0] * ka + vb[0] * kb, va[1] * ka + vb[1] * kb, va[2] * ka + vb[2] * kb]);
}

/** The point a given distance from p in a compass direction (0 = north, 90 = east). */
export function offset(p: LonLat, bearingDeg: number, km: number): LonLat {
  const d = km / EARTH_RADIUS;
  const lat = p.lat * RAD;
  const bearing = bearingDeg * RAD;
  const lat2 = Math.asin(Math.sin(lat) * Math.cos(d) + Math.cos(lat) * Math.sin(d) * Math.cos(bearing));
  const lon2 = p.lon * RAD + Math.atan2(Math.sin(bearing) * Math.sin(d) * Math.cos(lat), Math.cos(d) - Math.sin(lat) * Math.sin(lat2));
  return { lon: wrapLon(lon2 / RAD), lat: lat2 / RAD };
}

/** The compass direction from a to b, in degrees. */
export function bearing(a: LonLat, b: LonLat): number {
  const la = a.lat * RAD;
  const lb = b.lat * RAD;
  const dl = (b.lon - a.lon) * RAD;
  const deg = Math.atan2(Math.sin(dl) * Math.cos(lb), Math.cos(la) * Math.sin(lb) - Math.sin(la) * Math.cos(lb) * Math.cos(dl)) / RAD;
  return (deg + 360) % 360;
}

/** The point on the Earth that has the sun straight overhead at a given time (milliseconds, UTC).
 *  Good to a degree or two, which is plenty for drawing day and night. */
export function subsolar(time: number): LonLat {
  const date = new Date(time);
  const start = Date.UTC(date.getUTCFullYear(), 0, 1);
  const day = (time - start) / 86_400_000;
  const hours = date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;
  return {
    lat: -23.44 * Math.cos(((day + 10) / 365.25) * 2 * Math.PI),
    lon: wrapLon((12 - hours) * 15),
  };
}

/** Is it day at this point? */
export function inDaylight(p: LonLat, time: number): boolean {
  const a = toVec(p);
  const s = toVec(subsolar(time));
  return a[0] * s[0] + a[1] * s[1] + a[2] * s[2] > 0;
}
