/**
 * The country the valley belongs to: four square miles from the summits to Long Pond, and the ridges past it. The first
 * valley keeps its own finely shaped ground (see Land); this gives the rise added to it, and everything beyond its edge.
 * Pure functions of position.
 */
import { GROUND, LIFT, SURVEY } from './countryData';
import { clamp01, fbm, lerp, smoothstep } from './noise';

const { x0, z0, nx, nz, cell, quarter, liftHalf, liftN } = SURVEY;
/** The survey's own edges. */
export const COUNTRY = { x0, z0, x1: x0 + (nx - 1) * cell, z1: z0 + (nz - 1) * cell } as const;

/** Names of the far country, each written in this one place. Nothing that is saved may be built from them. */
export const FAR_PLACES = {
  lucas: { name: 'Mount Lucas', x: 1270, z: -760 },
  veil: { name: 'The Veil', x: 1197, z: -284 },
  forks: { name: 'The Forks', x: 330, z: 1130 },
  ledges: { name: 'The Ledges', x: 320, z: 1207 },
  meadow: { name: 'The Great Meadow', x: 540, z: 1440 },
  pond: { name: 'Long Pond', x: 1180, z: 2070 },
} as const;
export type FarPlace = keyof typeof FAR_PLACES;

/** Height (m) of Long Pond's surface. */
export const POND_LEVEL = -26.6;

const bytes = (text: string): Uint8Array => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

function readGround(): Float32Array {
  const b = bytes(GROUND);
  const view = new DataView(b.buffer);
  const out = new Float32Array(nx * nz);
  let at = nz * 2;
  for (let j = 0; j < nz; j++) {
    let h = view.getInt16(j * 2, true);
    out[j * nx] = h * quarter;
    for (let i = 1; i < nx; i++) out[j * nx + i] = (h += view.getInt8(at++)) * quarter;
  }
  return out;
}

const ground = readGround();
const lift = Float32Array.from(bytes(LIFT), (v) => v * quarter);

/** A smooth surface through (close to) the points of a grid, with no creases along its lines. */
function smoothly(data: Float32Array, n: number, m: number, fx: number, fz: number): number {
  const x = Math.min(n - 1, Math.max(0, fx));
  const z = Math.min(m - 1, Math.max(0, fz));
  const i = Math.min(n - 2, Math.floor(x));
  const j = Math.min(m - 2, Math.floor(z));
  const weights = (t: number) => [((1 - t) ** 3) / 6, (3 * t ** 3 - 6 * t * t + 4) / 6, (-3 * t ** 3 + 3 * t * t + 3 * t + 1) / 6, t ** 3 / 6];
  const wx = weights(x - i);
  const wz = weights(z - j);
  let h = 0;
  for (let b = 0; b < 4; b++) {
    const row = Math.min(m - 1, Math.max(0, j + b - 1)) * n;
    let r = 0;
    for (let a = 0; a < 4; a++) r += data[row + Math.min(n - 1, Math.max(0, i + a - 1))] * wx[a];
    h += r * wz[b];
  }
  return h;
}

/** How far (m) the first valley's ground has risen at a point. */
export function liftAt(x: number, z: number): number {
  return smoothly(lift, liftN, liftN, (x + liftHalf) / cell, (z + liftHalf) / cell);
}

/** 0 in the middle of Long Pond, 1 at its shore. */
export function pondShore(x: number, z: number): number {
  const along = 1 - ((z - 2070) / 450) ** 2;
  return along <= 0 ? 9 : Math.abs(x - 1180 - 25 * Math.sin(z / 130)) / (105 * Math.sqrt(along));
}

/** Open grass in the Great Meadow: 1 inside, 0 under the trees round it. */
export const meadowAt = (x: number, z: number): number => 1 - smoothstep(0.9, 1.06, Math.hypot((x - 540) / 330, (z - 1440) / 225));

/** Ground as surveyed, anywhere in the country. Beyond it, ridge after ridge runs out to the horizon. */
export function countryHeight(x: number, z: number): number {
  const cx = Math.max(COUNTRY.x0, Math.min(COUNTRY.x1, x));
  const cz = Math.max(COUNTRY.z0, Math.min(COUNTRY.z1, z));
  const h = smoothly(ground, nx, nz, (cx - x0) / cell, (cz - z0) / cell);
  const out = Math.hypot(x - cx, z - cz);
  if (out === 0) return h;
  const ridge = Math.abs(fbm(x * 0.0011 + 3, z * 0.0011 + 8) - 0.47) * 2;
  const far = 20 + 190 * (1 - Math.min(1, ridge * 2.2)) + 60 * fbm(x * 0.004, z * 0.004);
  return lerp(h, far, smoothstep(0, 620, out));
}

const VALLEY = { x0: -liftHalf, z0: -liftHalf, x1: liftHalf, z1: liftHalf };
/** Ground past the valley's east edge with trees and footing of its own. */
export const EAST = { x0: 960, z0: -1120, x1: 1600, z1: 960 } as const;

/**
 * How much of the forest is drawn by its tops alone: 0 where trees stand one by one, as they do in the valley and for a way
 * past the edges that Mount Wyatt and Mount Lucas look down on; 1 where the country is only seen from afar.
 */
export function canopyLeft(x: number, z: number): number {
  const past = (a: { x0: number; z0: number; x1: number; z1: number }) => Math.max(a.x0 - x, x - a.x1, a.z0 - z, z - a.z1);
  const out = Math.min(past(VALLEY), past(EAST));
  if (out <= 0) return 0;
  const overlooked = (-x > liftHalf && z < liftHalf) || z < -liftHalf || (x > EAST.x1 && z < -250);
  return overlooked ? smoothstep(150, 360, out + (fbm(x * 0.011, z * 0.011) - 0.47) * 120) : smoothstep(0, 30, out);
}

/** Standing height (m) of the forest over the far country, as its tops are seen from a distance. It swells and sinks too slowly for the survey's grid to show. */
export function canopyAt(x: number, z: number, height: number): number {
  if (pondShore(x, z) < 1.05) return 0;
  const zone = lerp(17, 9, smoothstep(95, 118, height)) * (1 - smoothstep(190, 212, height));
  return zone * (1 - meadowAt(x, z)) * (0.84 + 0.32 * clamp01(fbm(x * 0.013 + 7, z * 0.013)));
}
