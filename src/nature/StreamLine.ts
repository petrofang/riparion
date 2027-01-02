/** The land with its real winding brook, as pure maths: what the player walks and what the forest was grown on. */
import { Brook, FAR_LIMIT } from './Brook';
import { eastFork } from './EastFork';
import { Land } from './Land';
import { clamp01 } from './noise';

/** Half-width (m) of the ground drawn finely round the restorable reach. */
const TERRAIN_HALF = 160;

/** Distance to the brook, precomputed on a grid and sampled bilinearly. */
class DistanceGrid {
  private readonly min: number;
  private readonly cell: number;
  private readonly n: number;
  private readonly data: Float32Array;

  constructor(brook: Brook, min: number, cell: number, size: number) {
    this.min = min;
    this.cell = cell;
    this.n = Math.ceil(size / cell) + 1;
    this.data = new Float32Array(this.n * this.n);
    for (let j = 0; j < this.n; j++) for (let i = 0; i < this.n; i++) this.data[j * this.n + i] = brook.distance(min + i * cell, min + j * cell);
  }

  covers(x: number, z: number): boolean {
    const max = this.min + (this.n - 1) * this.cell;
    return x >= this.min && z >= this.min && x <= max && z <= max;
  }

  sample(x: number, z: number): number {
    const { data: d, n } = this;
    const fx = (x - this.min) / this.cell;
    const fz = (z - this.min) / this.cell;
    const i = Math.min(n - 2, Math.max(0, Math.floor(fx)));
    const j = Math.min(n - 2, Math.max(0, Math.floor(fz)));
    const tx = clamp01(fx - i);
    const tz = clamp01(fz - j);
    const a = d[j * n + i] + (d[j * n + i + 1] - d[j * n + i]) * tx;
    const b = d[(j + 1) * n + i] + (d[(j + 1) * n + i + 1] - d[(j + 1) * n + i]) * tx;
    return a + (b - a) * tz;
  }
}

export interface Valley {
  brook: Brook;
  land: Land;
  /** Metres to the stream centreline. */
  streamDistance: (x: number, z: number) => number;
}

/** The land with its real winding stream, without a renderer. */
export function createValley(): Valley {
  const brook = new Brook();
  const near = new DistanceGrid(brook, -TERRAIN_HALF - 4, 2, TERRAIN_HALF * 2 + 8);
  const far = new DistanceGrid(brook, -FAR_LIMIT, 10, FAR_LIMIT * 2);

  const axisX = (z: number): number => brook.axisX(z);
  const streamDistance = (x: number, z: number): number => {
    // A grid would blur the channel, so measure exactly close to it.
    if (Math.abs(x - brook.axisX(z)) < 30) return brook.distance(x, z);
    if (x > 930) return Math.min(far.sample(x, z), eastFork.beside(x, z)?.distance ?? eastFork.away(x, z));
    return near.covers(x, z) ? near.sample(x, z) : far.sample(x, z);
  };
  return { brook, land: new Land(axisX, streamDistance, brook), streamDistance };
}
