import { type Brook, FLOW } from './Brook';
import type { Land } from './Land';
import type { Stream } from './Stream';

/** One stretch of running water as it is heard: how much of it there is and how deep, 0–1, and its share of what is heard. */
export interface Heard {
  flow: number;
  depth: number;
  /** How broken the water is, 0–1: still pools hardly speak, and riffles do most of the talking. */
  broken: number;
  /** Share of all that is heard, by nearness. The shares add up to 1. */
  share: number;
  /** Where it is from the listener (m). */
  dx: number;
  dz: number;
}

/** How full the brook is, 0–1, as the ear judges it: about 0.1 in August, half at its usual flow, 1 in a spate. */
export const fullness = (flow: number): number => Math.min(1, Math.max(0.05, Math.log(flow / 0.03) / Math.log(FLOW.spate / 0.03)));

/** Points along the brook that are listened to, each way, and how many points apart. */
const EACH_WAY = 7;
const APART = 4;

/** What is heard of the brook from a place: every stretch for some forty metres each way, from the numbers it is drawn by. */
export function hear(brook: Brook, land: Land, x: number, z: number, built: ReadonlyArray<readonly [x: number, z: number]> = []): Heard[] {
  const middle = Math.round(brook.at(x, z).along / brook.step);
  const flow = fullness(land.flow);
  const out: Heard[] = [];
  let total = 0;
  for (let k = -EACH_WAY; k <= EACH_WAY; k++) {
    const p = brook.points[middle + k * APART];
    if (!p) continue;
    const s = brook.at(p[0], p[1]);
    const m = brook.motion(s, land.flow, land.rise, land.stillness(p[1]));
    let broken = m.froude;
    for (const [bx, bz] of built) broken = Math.max(broken, 0.8 * Math.exp(-((bx - p[0]) ** 2 + (bz - p[1]) ** 2) / 12));
    const dx = p[0] - x;
    const dz = p[1] - z;
    // Near water crowds out far, so that each riffle is heard coming, passed and left behind.
    const share = 1 / (5 + dx * dx + dz * dz) ** 1.25;
    total += share;
    out.push({ flow, depth: Math.min(1, m.depth / 1.15), broken: Math.min(1, broken / 0.65), share, dx, dz });
  }
  for (const h of out) h.share /= total;
  return out;
}

/** The same for one of the other streams, which goes by steps and pools. */
export function hearStream(stream: Stream, land: Land, x: number, z: number): Heard[] {
  const here = stream.beside(x, z);
  let middle = here ? Math.round((here.along / stream.length) * (stream.points.length - 1)) : 0;
  if (!here) stream.points.forEach((p, i) => (Math.hypot(p.x - x, p.z - z) < Math.hypot(stream.points[middle].x - x, stream.points[middle].z - z) ? (middle = i) : 0));
  const out: Heard[] = [];
  let total = 0;
  for (let k = -12; k <= 12; k++) {
    const p = stream.points[middle + k];
    const next = stream.points[middle + k + 1];
    if (!p || !next) continue;
    const drop = Math.min(1.2, p.level - next.level);
    const [dx, dz] = [p.x - x, p.z - z];
    const share = 1 / (5 + dx * dx + dz * dz) ** 1.25;
    total += share;
    // A brook a third the size of the other speaks that much more softly for it.
    out.push({ flow: fullness(land.flow) * (0.45 + 0.4 * (p.along / stream.length)), depth: 0.15 + 0.5 * p.pool, broken: Math.min(1, 0.12 + 0.35 * (1 - p.pool) + drop * 1.3), share, dx, dz });
  }
  for (const h of out) h.share /= total;
  return out;
}
