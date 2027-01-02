/**
 * The East Fork: a cold, steep brook that gathers on the shoulder of Mount Lucas, goes over a cliff at The Veil, and comes
 * down through boulders to the Forks. Its line and heights are those of the approved survey.
 */
import { countryHeight } from './Country';
import { fbm, lerp, smoothstep } from './noise';
import { Stream } from './Stream';

/** Ground east of the first valley that can be walked. */
export const EAST_LAND = { x0: 960, z0: -1120, x1: 1600, z1: 960 } as const;

/** The fall: where its lip is, the height (m) of water over and under it, and the way it faces. */
export const VEIL = { x: 1197, z: -284.5, top: 66.2, foot: 43.2, ux: 0.24, uz: 0.97 } as const;

export const eastFork = new Stream({
  id: 'east_fork',
  line: [
    [1290, -560, 165], [1230, -440, 105], [1190, -330, 70], [1194, -294, 66.5], [VEIL.x - 0.4, VEIL.z - 1.2, VEIL.top], [VEIL.x + 0.4, VEIL.z + 1.8, VEIL.foot], [1200, -272, 43], [1230, -120, 37],
    [1245, 60, 26], [1225, 260, 16], [1250, 470, 7.5], [1215, 680, -0.5], [1190, 860, -7], [1110, 1050, -13], [930, 1165, -16.5], [730, 1155, -18.5], [540, 1190, -20], [330, 1130, -21],
  ],
  half: [0.45, 2.7],
  flow: [0.02, 0.55],
  falls: [{ x: VEIL.x, z: VEIL.z, height: VEIL.top - VEIL.foot }],
});

/** Where a point lies against the face of the fall: metres out from it, and along it from the water. */
function face(x: number, z: number): { out: number; along: number } {
  const [dx, dz] = [x - VEIL.x, z - VEIL.z];
  const along = dx * VEIL.uz - dz * VEIL.ux;
  // The water has worn its own part of the cliff back, so the walls stand forward on both sides like cupped hands.
  const line = 0.0105 * along * along + (fbm(along * 0.12, 4.4) - 0.47) * 3.2 * smoothstep(2, 9, Math.abs(along));
  return { out: dx * VEIL.ux + dz * VEIL.uz - line, along };
}

/** How far (m) from the foot of the face a point of the cliff lies, for what hangs and grows there; null away from it. */
export function veilFace(x: number, z: number): { out: number; along: number } | null {
  if (Math.hypot(x - VEIL.x, z - VEIL.z) > 90) return null;
  return face(x, z);
}

/** Stands the fall's cliff up out of the slope the survey shows there. */
function cliff(h: number, x: number, z: number): number {
  const r = Math.hypot(x - VEIL.x, z - VEIL.z);
  if (r > 96) return h;
  const { out, along } = face(x, z);
  const side = Math.abs(along);
  const above = Math.max(h, VEIL.top + 0.5 + side * 0.06);
  // Broken rock has piled against the wall, except where the water carries it off.
  const talus = 7.5 * smoothstep(5, 16, side) * (1 - smoothstep(0, 17, out)) + (fbm(x * 0.22, z * 0.22) - 0.47) * 2.4 * smoothstep(4, 9, side) * (1 - smoothstep(10, 30, out));
  const below = Math.min(h, VEIL.foot + 0.5 + Math.max(0, side - 8) * 0.16) + Math.max(0, talus);
  // Ledges: the face goes up in two or three great steps.
  const t = smoothstep(1.5, -1.7, out + (fbm(along * 0.3, 8.8) - 0.47) * 1.3);
  return lerp(h, lerp(below, above, t), 1 - smoothstep(44, 92, r));
}

/** Ground anywhere in the eastern country, without the seam where it meets the valley. `own` eases in its finer shapes, 0 - 1. */
export function eastGround(x: number, z: number, own: number): number {
  let h = countryHeight(x, z);
  h += ((fbm(x * 0.016 + 40, z * 0.016) - 0.47) * 5.5 + (fbm(x * 0.07, z * 0.07 + 9) - 0.47) * 1.5) * own;
  h = cliff(h, x, z);
  const s = eastFork.beside(x, z);
  if (s) {
    // Close under the fall the walls stand nearer than the brook's own banks would let them.
    const near = Math.hypot(x - VEIL.x, z - VEIL.z) < 30 ? smoothstep(s.half + 1.4, s.half + 4.5, s.distance) : 0;
    h = lerp(eastFork.ground(s, h), h, near);
  }
  return h + (fbm(x * 0.35, z * 0.35) - 0.47) * 0.24 * own;
}
