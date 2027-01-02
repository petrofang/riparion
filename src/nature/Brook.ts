/**
 * The brook: where it runs, how deep and wide it lies, and how it moves for the water there is. Everything that shows,
 * sounds or pushes like water reads it from here, so that none of them can disagree.
 */
import { clamp01, hash2, lerp, smoothstep } from './noise';

type Point = readonly [x: number, z: number];

/** Z of the waterfall lip, just upstream of the restorable reach. */
export const FALL_Z = -122;
export const FALL_HEIGHT = 7;
export const WATER_BELOW_GRADE = 0.55;
/** Upstream of this the valley steepens. */
const STEEP_Z = -160;
/** The line runs this far (m) each way, well past the edge of the land. */
export const FAR_LIMIT = 1060;
/** Spacing (m) of the points the line is kept as. */
const STEP = 1.5;

/**
 * Its course through the open reach. It crosses exactly the squares the simulation calls stream, with no bend tighter
 * than 15 m, so what is planted on a bank stands on a bank.
 */
const REACH: readonly Point[] = [
  [20.5, -126], [19.4, -117], [18.9, -107.5], [19.6, -97.1], [21.6, -87], [24.9, -78.6], [29, -71.9], [34.4, -64.8], [38.4, -58.4],
  [39.5, -50.4], [36.8, -42.3], [32.3, -36], [26.3, -29.8], [19.2, -23.9], [11.2, -18.1], [5, -13.8], [-1.4, -9.6], [-7.7, -5.4],
  [-15.8, 0.1], [-23.2, 5.8], [-29.6, 11.5], [-34.7, 17.5], [-38.4, 25.1], [-38.8, 32.9], [-35.7, 40.6], [-31.1, 46.8], [-25.2, 53.1],
  [-18.4, 59.4], [-11, 66], [-5.5, 71.2], [-0.1, 76.6], [5, 82.4], [9.6, 88.7], [13.6, 95.5], [16.7, 102.9], [18.8, 111.1], [19.9, 120],
];

/** Elevation of the valley floor along the channel, stepping up at the falls and steepening above them. */
export function valleyGrade(z: number): number {
  return slopeOnly(z) + FALL_HEIGHT * (1 - smoothstep(FALL_Z - 1.5, FALL_Z + 1.5, z));
}

const slopeOnly = (z: number): number => -z * 0.02 + Math.max(0, STEEP_Z - z) * 0.05;

/** A smooth curve through all the points, resampled evenly. */
function trace(): Point[] {
  const knots: Point[] = [];
  for (let z = -FAR_LIMIT; z < -138; z += 18) {
    const t = (-90 - z) / 120;
    knots.push([18 + Math.sin(t * 2.1) * 14 * Math.min(1, t), z]);
  }
  knots.push(...REACH);
  for (let z = 138; z < FAR_LIMIT; z += 18) {
    const t = (z - 90) / 120;
    knots.push([18 + Math.sin(t * 1.7) * 18 * Math.min(1, t), z]);
  }
  const fine: Point[] = [];
  for (let i = 0; i < knots.length - 1; i++) {
    const [p0, p1, p2, p3] = [knots[Math.max(0, i - 1)], knots[i], knots[i + 1], knots[Math.min(knots.length - 1, i + 2)]];
    for (let k = 0; k < 24; k++) {
      const t = k / 24;
      const at = (c: 0 | 1) => 0.5 * (2 * p1[c] + (p2[c] - p0[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t * t + (3 * p1[c] - p0[c] - 3 * p2[c] + p3[c]) * t ** 3);
      fine.push([at(0), at(1)]);
    }
  }
  const out: Point[] = [fine[0]];
  let left = STEP;
  for (let i = 1; i < fine.length; i++) {
    let [ax, az] = fine[i - 1];
    const [bx, bz] = fine[i];
    let d = Math.hypot(bx - ax, bz - az);
    while (d >= left) {
      ax += ((bx - ax) * left) / d;
      az += ((bz - az) * left) / d;
      out.push([ax, az]);
      d -= left;
      left = STEP;
    }
    left -= d;
  }
  return out;
}

/** Shape of the brook at one station. Depths are for the lowest water of summer. */
export interface Stretch {
  /** Water surface at its lowest (world m). */
  level: number;
  /** Greatest depth (m), and half the width of the water (m). */
  depth: number;
  half: number;
  /** Fall of the surface (m per m). */
  slope: number;
  /** −1 … 1: bends to the left or right of the flow, which push the deep water to the outer side. */
  bend: number;
}

/** A place on or near the brook. */
export interface Station extends Stretch {
  /** Distance along the brook (m), and to the right of its middle, looking downstream. */
  along: number;
  across: number;
  /** Which way it flows here. */
  dirX: number;
  dirZ: number;
}

/** How water moves through a stretch. */
export interface Motion {
  /** Greatest depth now (m), and mean speed (m/s). */
  depth: number;
  speed: number;
  /**
   * Speed against that of a ripple on water so deep (the Froude number). Below about 0.1 the surface is glassy, by 0.5 it
   * breaks, and toward 1 it runs white.
   */
  froude: number;
}

/** Bends sharper than this (1/m) are as sharp as any. */
const SHARP = 1 / 22;
/** Mean depth as a share of the greatest, for a channel rounded like this one. */
const ROUNDED = 0.62;
/** Water spreads this much (m) each side for each metre it rises. */
const SPREAD = 1.6;

/** The brook's own flow (m³/s): a trickle in August, a good stream in spring, a spate after heavy rain. */
export const FLOW = { low: 0.05, usual: 0.25, spate: 2.2 } as const;

/** Rise (m) above the lowest summer water for a flow (m³/s), as a riffle would pass it. */
export function riseFor(flow: number): number {
  const half = 1.9;
  const carried = (rise: number) => {
    const width = 2 * (half + rise * SPREAD);
    const mean = rise + 0.1 * ROUNDED;
    return (width * mean * mean ** (2 / 3) * Math.sqrt(0.03)) / 0.055;
  };
  let low = 0;
  let high = 1.5;
  for (let i = 0; i < 24; i++) {
    const mid = (low + high) / 2;
    if (carried(mid) < flow) low = mid;
    else high = mid;
  }
  return low;
}

export class Brook {
  /** Distance between points of its line (m). */
  readonly step = STEP;
  /** Its line, far upstream to far downstream, every STEP metres. */
  readonly points: readonly Point[];
  private readonly shape: Stretch[];
  /** Index of the point nearest each 2 m of z. The brook never turns back on itself. */
  private readonly rows: Int32Array;

  constructor() {
    this.points = trace();
    const n = this.points.length;
    this.rows = new Int32Array(FAR_LIMIT + 1);
    for (let i = 0, k = 0; i <= FAR_LIMIT; i++) {
      const z = -FAR_LIMIT + i * 2;
      while (k < n - 1 && Math.abs(this.points[k + 1][1] - z) <= Math.abs(this.points[k][1] - z)) k++;
      this.rows[i] = k;
    }
    const bends = this.points.map((_, i) => this.bendAt(i));
    // Beds are sorted over a few widths, so a bend is felt a little downstream of where it turns.
    const felt = bends.map((_, i) => {
      let sum = 0;
      for (let k = -6; k <= 2; k++) sum += bends[Math.min(n - 1, Math.max(0, i + k))];
      return Math.max(-1, Math.min(1, sum / 9));
    });
    const pools = this.pools(felt);
    this.shape = this.points.map((p, i) => this.stretch(p[1], i * STEP, felt[i], pools));
    for (let i = 0; i < n; i++) {
      const [a, b] = [Math.max(0, i - 1), Math.min(n - 1, i + 1)];
      this.shape[i].slope = Math.max(0, (this.shape[a].level - this.shape[b].level) / ((b - a) * STEP));
    }
  }

  private bendAt(i: number): number {
    const n = this.points.length;
    const [a, b, c] = [this.points[Math.max(0, i - 4)], this.points[i], this.points[Math.min(n - 1, i + 4)]];
    const turn = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    const reach = Math.hypot(b[0] - a[0], b[1] - a[1]) * Math.hypot(c[0] - b[0], c[1] - b[1]) * Math.hypot(c[0] - a[0], c[1] - a[1]);
    return reach ? Math.max(-1, Math.min(1, (2 * turn) / reach / SHARP)) : 0;
  }

  /** Where the pools lie (m along): five to seven widths apart, drawn to the bends; closer on steep ground, as steps. */
  private pools(bends: readonly number[]): number[] {
    const out: number[] = [];
    const end = (this.points.length - 1) * STEP;
    for (let s = 5, k = 0; s < end; k++) {
      const at = Math.round(s / STEP);
      const steep = this.points[at][1] < STEEP_Z;
      let best = at;
      if (!steep) for (let i = Math.max(0, at - 4); i <= Math.min(bends.length - 1, at + 4); i++) if (Math.abs(bends[i]) > Math.abs(bends[best])) best = i;
      const place = best * STEP;
      if (!out.length || place > out[out.length - 1] + 6) out.push(place);
      s = Math.max(s, place) + (steep ? 9 + 5 * hash2(k, 3) : 21 + 9 * hash2(k, 3));
    }
    return out;
  }

  private stretch(z: number, along: number, bend: number, pools: readonly number[]): Stretch {
    let i = 0;
    while (i < pools.length - 2 && pools[i + 1] < along) i++;
    const u = clamp01((along - pools[i]) / (pools[i + 1] - pools[i]));
    const row = (s: number) => slopeOnly(this.points[Math.min(this.points.length - 1, Math.round(s / STEP))][1]);
    // Pools lie almost level; what the valley falls is lost in the riffles between them.
    const fall = 0.12 * u + 0.88 * smoothstep(0.34, 0.72, u);
    const level = lerp(row(pools[i]), row(pools[i + 1]), fall) + FALL_HEIGHT * (1 - smoothstep(FALL_Z - 1.5, FALL_Z + 1.5, z)) - WATER_BELOW_GRADE;
    // A pool deepens at once below its riffle and shoals slowly to the next.
    const pool = Math.max(1 - smoothstep(0.1, 0.36, u), smoothstep(0.72, 0.88, u));
    const run = Math.max(1 - smoothstep(0.34, 0.46, u), smoothstep(0.66, 0.76, u));
    const plunge = Math.exp(-(((z - FALL_Z - 4) / 3.5) ** 2));
    const size = 0.42 + 0.34 * Math.abs(bend) + 0.18 * hash2(i, 9);
    const depth = 0.1 + 0.14 * run + pool * size + 0.6 * plunge;
    return { level, depth, half: 1.9 - 0.15 * run + 0.45 * pool + 0.5 * plunge, slope: 0, bend };
  }

  /** X of the brook at a z. */
  axisX(z: number): number {
    const i = this.before(z);
    const a = this.points[i];
    const b = this.points[i + 1];
    return lerp(a[0], b[0], clamp01((z - a[1]) / (b[1] - a[1] || 1)));
  }

  private row(z: number): number {
    return this.rows[Math.round(Math.min(FAR_LIMIT, Math.max(0, (z + FAR_LIMIT) / 2)))];
  }

  /** Index of the last point at or upstream of a z. */
  private before(z: number): number {
    const last = this.points.length - 2;
    let i = Math.min(last, this.row(z));
    while (i > 0 && this.points[i][1] > z) i--;
    while (i < last && this.points[i + 1][1] < z) i++;
    return i;
  }

  /** The nearest piece of the line, as its index and the share along it, and the square of the distance. */
  private nearest(x: number, z: number): { i: number; t: number; d2: number } {
    const p = this.points;
    // Nothing nearer than the point straight across can lie farther up or down the valley than that point is away.
    const reach = Math.abs(x - p[this.before(z)][0]) + 2 * STEP;
    const last = p.length - 2;
    const from = this.before(z - reach);
    let best = 0;
    let bestT = 0;
    let least = Infinity;
    for (let i = from; i <= last && p[i][1] <= z + reach; i++) {
      const ax = p[i][0];
      const az = p[i][1];
      const dx = p[i + 1][0] - ax;
      const dz = p[i + 1][1] - az;
      const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
      const ex = x - ax - dx * t;
      const ez = z - az - dz * t;
      const d2 = ex * ex + ez * ez;
      if (d2 < least) {
        least = d2;
        best = i;
        bestT = t;
      }
    }
    return { i: best, t: bestT, d2: least };
  }

  /** Metres to the middle of the brook. */
  distance(x: number, z: number): number {
    return Math.sqrt(this.nearest(x, z).d2);
  }

  /** The nearest station to a place. */
  at(x: number, z: number): Station {
    const { i: best, t: bestT, d2: least } = this.nearest(x, z);
    const [ax, az] = this.points[best];
    const [bx, bz] = this.points[best + 1];
    const long = Math.hypot(bx - ax, bz - az);
    const dirX = (bx - ax) / long;
    const dirZ = (bz - az) / long;
    const [a, b] = [this.shape[best], this.shape[best + 1]];
    return {
      along: (best + bestT) * STEP, across: Math.sign((x - ax) * -dirZ + (z - az) * dirX) * Math.sqrt(least), dirX, dirZ,
      level: lerp(a.level, b.level, bestT), depth: lerp(a.depth, b.depth, bestT), half: lerp(a.half, b.half, bestT),
      slope: lerp(a.slope, b.slope, bestT), bend: lerp(a.bend, b.bend, bestT),
    };
  }

  /** How the water moves here with so much flowing (m³/s). `still` is 1 where a dam backs it up. */
  motion(s: Stretch, flow: number, rise = riseFor(flow), still = 0): Motion {
    const mean = rise + s.depth * ROUNDED;
    const speed = (flow / (2 * (s.half + rise * SPREAD) * Math.max(0.03, mean))) * (1 - 0.95 * still);
    return { depth: s.depth + rise, speed, froude: speed / Math.sqrt(9.81 * Math.max(0.03, mean)) };
  }
}

/**
 * Depth (m) below the lowest water surface of the bed `across` from the middle, or how far it stands above it if negative.
 * Bends carry the deep water to the outer side, under a steep bank, and leave a bar of gravel on the inner.
 */
export function bedBelow(s: Station): number {
  const shift = -s.bend * 0.42 * s.half;
  const off = s.across - shift;
  const reach = off > 0 ? s.half - shift : s.half + shift;
  const u = Math.abs(off) / reach;
  return u < 1 ? s.depth * (1 - u * u) : -(u - 1) * reach * 0.18;
}
