import { type Brook, FLOW } from './Brook';
import type { Land } from './Land';

/** One stretch of running water as it is heard: how much of it there is and how deep, 0–1, and its share of what is heard. */
export interface Heard {
  flow: number;
  depth: number;
  /** Loudness: still pools hardly speak, and broken water does most of the talking. */
  loud: number;
  /** Share of all that is heard, by nearness. The shares add up to 1. */
  share: number;
  /** Where it is from the listener (m). */
  dx: number;
  dz: number;
}

/** Points along the brook that are listened to, each way, and how many points apart. */
const EACH_WAY = 7;
const APART = 4;

/** What is heard of the brook from a place: every stretch for some forty metres each way, from the numbers it is drawn by. */
export function hear(brook: Brook, land: Land, x: number, z: number, built: ReadonlyArray<readonly [x: number, z: number]> = []): Heard[] {
  const middle = Math.round(brook.at(x, z).along / brook.step);
  const flow = Math.min(1, Math.max(0.05, Math.log(land.flow / 0.03) / Math.log(FLOW.spate / 0.03)));
  const out: Heard[] = [];
  let total = 0;
  for (let k = -EACH_WAY; k <= EACH_WAY; k++) {
    const p = brook.points[middle + k * APART];
    if (!p) continue;
    const s = brook.at(p[0], p[1]);
    const m = brook.motion(s, land.flow, land.rise, land.stillness(p[1]));
    let broken = m.froude;
    for (const [bx, bz] of built) broken = Math.max(broken, 0.7 * Math.exp(-((bx - p[0]) ** 2 + (bz - p[1]) ** 2) / 12));
    const dx = p[0] - x;
    const dz = p[1] - z;
    const share = 1 / (9 + dx * dx + dz * dz);
    total += share;
    out.push({ flow, depth: Math.min(1, m.depth / 1.15), loud: 0.3 + 0.7 * Math.min(1, broken / 0.6), share, dx, dz });
  }
  for (const h of out) h.share /= total;
  return out;
}
