import { DAM_Z } from './Land';

/** What a listener on the bank hears of the stream: how much water there is and how deep it lies, both 0–1. */
export interface Reach {
  flow: number;
  depth: number;
}

/** Metres up and down the stream over which a bend is judged. */
const BEND = 9;
/** A bend this far (m) off the straight is halfway to the deepest pool. */
const HALF = 0.7;

/**
 * Streams scour pools where they bend and drop their stones on the straights between, so the line of the channel says where
 * it runs deep. Steep ground keeps it thin, a riffle built by hand breaks it up, and a dam stills it.
 * @param flow the nearest reach's flow in the simulation: about 0.22 in summer, 0.38 in spring, more in a storm
 * @param riffle 0–1, nearness of a built riffle
 */
export function reachAt(z: number, axisX: (z: number) => number, flow: number, riffle: number): Reach {
  const off = Math.abs((axisX(z - BEND) + axisX(z + BEND)) / 2 - axisX(z));
  const bend = off / (off + HALF);
  const steep = z < -160 ? 0.5 : 0;
  const ponded = z <= DAM_Z && z > DAM_Z - 40;
  const depth = ponded ? 1 : (0.06 + 0.8 * bend) * (1 - steep) * (1 - 0.9 * riffle);
  return { flow: Math.min(1, Math.max(0.05, 0.45 + (flow - 0.38) * 1.3 + 0.2 * steep)), depth };
}
