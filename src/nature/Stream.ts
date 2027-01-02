/**
 * A stream other than the first brook: a line down the country with a bed, pools and steps of its own. Steep water does not
 * slide downhill evenly; it falls from pool to pool over the stones it cannot move. Pure functions of position.
 */
import { clamp01, fbm, lerp, smoothstep } from './noise';

/** Spacing (m) of the points a stream is worked out at. */
const STEP = 3;
/** How far (m) to each side a stream shapes the land. */
export const STREAM_REACH = 26;
const CELL = 32;
/** A slope (m per m) from which water goes by steps and pools. */
const STEEP = 0.03;

export interface StreamPlan {
  id: string;
  /** Surveyed line from the top down: x, z, and height of the water (m). */
  line: ReadonlyArray<readonly [number, number, number]>;
  /** Half its width (m) at the top and at the foot. */
  half: readonly [number, number];
  /** Usual flow (m³/s) at the top and at the foot. */
  flow: readonly [number, number];
  /** Where it goes over a cliff in one drop: distance is found from the point of the line nearest to it. */
  falls?: ReadonlyArray<{ x: number; z: number; height: number }>;
}

export interface StreamPoint {
  x: number;
  z: number;
  /** Height (m) of the usual water. */
  level: number;
  /** Metres from the top. */
  along: number;
  half: number;
  /** 0 in a riffle or on a step – 1 in the middle of a pool. */
  pool: number;
  /** Unit direction of the flow. */
  dx: number;
  dz: number;
}

export interface Beside extends StreamPoint {
  /** Metres from the middle of the stream, and which side: positive to the left of someone facing down it. */
  across: number;
  distance: number;
}

export class Stream {
  readonly id: string;
  readonly points: StreamPoint[] = [];
  readonly length: number;
  readonly flow: readonly [number, number];
  private readonly cells = new Map<number, number[]>();

  constructor(plan: StreamPlan) {
    this.id = plan.id;
    this.flow = plan.flow;
    const way = wander(plan.line, plan.falls ?? []);
    this.length = (way.length - 1) * STEP;
    const falls = (plan.falls ?? []).map((f) => ({ ...f, at: way.reduce((best, p, i) => (Math.hypot(p[0] - f.x, p[1] - f.z) < Math.hypot(way[best][0] - f.x, way[best][1] - f.z) ? i : best), 0) * STEP }));
    for (const f of falls) {
      // All of it in one drop, between two points: none of it halfway down the cliff.
      const near = way.slice(Math.max(0, f.at / STEP - 2), f.at / STEP + 3);
      const [top, foot] = [Math.max(...near.map((p) => p[2])), Math.min(...near.map((p) => p[2]))];
      const [[ax, az], [bx, bz]] = [near[0], near[near.length - 1]];
      for (const p of near) p[2] = (p[0] - f.x) * (bx - ax) + (p[1] - f.z) * (bz - az) < 0 ? top : foot;
    }
    let last = Infinity;
    let beat = 0;
    way.forEach(([x, z, y], i) => {
      const along = i * STEP;
      const [ax, az] = way[Math.max(0, i - 1)];
      const [bx, bz] = way[Math.min(way.length - 1, i + 1)];
      const run = Math.hypot(bx - ax, bz - az) || 1;
      const slope = (way[Math.max(0, i - 2)][2] - way[Math.min(way.length - 1, i + 2)][2]) / (STEP * 4);
      // The steeper it is the closer its steps, for no boulder dam stands much over a man's height.
      const gap = Math.max(STEP * 2, Math.min(lerp(34, 11, smoothstep(STEEP * 0.5, STEEP * 1.6, slope)), 1.5 / Math.max(slope, 0.01))) * (0.8 + 0.4 * fbm(along * 0.02, 5.7));
      beat += STEP / gap;
      const { level, pool } = steps(y, beat - Math.floor(beat), slope * gap, falls.some((f) => Math.abs(f.at - along) < 24));
      // Whatever the survey's rounding says, water never runs uphill.
      last = Math.min(last, level);
      const t = along / this.length;
      // Falling water digs: under every drop there is a pool wider than the brook.
      const dug = falls.reduce((m, f) => Math.max(m, smoothstep(-3, 1, along - f.at) * (1 - smoothstep(6, 13, along - f.at))), 0);
      const half = lerp(plan.half[0], plan.half[1], t) * (0.85 + 0.35 * pool + 0.25 * (fbm(along * 0.04, 3.1) - 0.5));
      this.points.push({ x, z, level: last, along, pool: Math.max(pool, dug), half: lerp(half, Math.max(half, 3), dug), dx: (bx - ax) / run, dz: (bz - az) / run });
    });
    this.points.forEach((p, i) => {
      for (let a = Math.floor((p.x - STREAM_REACH) / CELL); a <= Math.floor((p.x + STREAM_REACH) / CELL); a++) {
        for (let b = Math.floor((p.z - STREAM_REACH) / CELL); b <= Math.floor((p.z + STREAM_REACH) / CELL); b++) {
          const k = (a + 512) * 1024 + b + 512;
          const list = this.cells.get(k);
          if (list) list.push(i);
          else this.cells.set(k, [i]);
        }
      }
    });
  }

  /** The stream as it is beside a point, or null farther off than it reaches. */
  beside(x: number, z: number): Beside | null {
    const near = this.cells.get((Math.floor(x / CELL) + 512) * 1024 + Math.floor(z / CELL) + 512);
    if (!near) return null;
    let best = -1;
    let least = (STREAM_REACH + STEP) ** 2;
    for (const i of near) {
      const d = (this.points[i].x - x) ** 2 + (this.points[i].z - z) ** 2;
      if (d < least) [least, best] = [d, i];
    }
    if (best < 0) return null;
    // Between two points, whichever side of the nearest the place lies.
    const p = this.points[best];
    const ahead = (x - p.x) * p.dx + (z - p.z) * p.dz;
    const q = this.points[Math.min(this.points.length - 1, Math.max(0, best + (ahead > 0 ? 1 : -1)))];
    const [ex, ez] = [q.x - p.x, q.z - p.z];
    const between = clamp01(((x - p.x) * ex + (z - p.z) * ez) / (ex * ex + ez * ez || 1));
    // Over a cliff there is no between: it is above or below.
    const t = Math.abs(p.level - q.level) > 4 ? Math.round(between) : between;
    const [cx, cz] = [p.x + ex * t, p.z + ez * t];
    const distance = Math.hypot(x - cx, z - cz);
    if (distance > STREAM_REACH) return null;
    const mix = (k: 'level' | 'along' | 'half' | 'pool' | 'dx' | 'dz') => lerp(p[k], q[k], t);
    const [dx, dz] = [mix('dx'), mix('dz')];
    return { x: cx, z: cz, level: mix('level'), along: mix('along'), half: mix('half'), pool: mix('pool'), dx, dz, distance, across: Math.sign((x - cx) * dz - (z - cz) * dx) * distance };
  }

  /** Roughly how far (m) it is from a point beyond its reach. */
  away(x: number, z: number): number {
    let least = Infinity;
    for (let i = 0; i < this.points.length; i += 5) least = Math.min(least, (this.points[i].x - x) ** 2 + (this.points[i].z - z) ** 2);
    return Math.max(STREAM_REACH, Math.sqrt(least));
  }

  /** Usual water (m³/s) so far down it. */
  flowAt(along: number): number {
    return lerp(this.flow[0], this.flow[1], along / this.length);
  }

  /** How deep (m) its bed lies under its usual water, at a place across it. */
  depth(s: Beside): number {
    const middle = Math.max(0, 1 - (s.distance / s.half) ** 2);
    return (0.16 + 0.62 * s.pool * Math.min(1, s.half / 1.6)) * middle;
  }

  /** The ground beside it, given what the country would be without it. */
  ground(s: Beside, country: number): number {
    const bed = s.level - this.depth(s);
    if (s.distance <= s.half) return bed;
    const bank = s.level + 0.32 + (s.distance - s.half) * 0.16;
    const rise = lerp(s.level, bank, smoothstep(0, 1.3, s.distance - s.half));
    return lerp(rise, country, smoothstep(s.half + 2, STREAM_REACH, s.distance));
  }
}

/** The surveyed line as running water would have it: eased at its corners and wandering a little, more where it is slow. */
function wander(line: StreamPlan['line'], falls: NonNullable<StreamPlan['falls']>): Array<[number, number, number]> {
  const gap = (i: number) => Math.hypot(line[i + 1][0] - line[i][0], line[i + 1][1] - line[i][1]);
  // The way it heads at each surveyed point, which the shorter stretch beside it has most say in: otherwise the line would loop there.
  const heading = (i: number, k: 0 | 1): number => {
    if (i === 0) return (line[1][k] - line[0][k]) / gap(0);
    if (i === line.length - 1) return (line[i][k] - line[i - 1][k]) / gap(i - 1);
    const [a, b] = [gap(i - 1), gap(i)];
    return (((line[i][k] - line[i - 1][k]) / a) * b + ((line[i + 1][k] - line[i][k]) / b) * a) / (a + b);
  };
  const fine: Array<[number, number, number]> = [];
  for (let i = 0; i < line.length - 1; i++) {
    const [p1, p2, far] = [line[i], line[i + 1], gap(i)];
    const n = Math.ceil(far / 1.5);
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const [t2, t3] = [t * t, t * t * t];
      const ease = (k: 0 | 1) => (2 * t3 - 3 * t2 + 1) * p1[k] + (t3 - 2 * t2 + t) * far * heading(i, k) + (3 * t2 - 2 * t3) * p2[k] + (t3 - t2) * far * heading(i + 1, k);
      fine.push([ease(0), ease(1), lerp(p1[2], p2[2], t)]);
    }
  }
  fine.push([...line[line.length - 1]] as [number, number, number]);
  const length = fine.reduce((sum, p, i) => sum + (i ? Math.hypot(p[0] - fine[i - 1][0], p[1] - fine[i - 1][1]) : 0), 0);
  let gone = 0;
  const swung = fine.map((p, i): [number, number, number] => {
    const [a, b] = [fine[Math.max(0, i - 1)], fine[Math.min(fine.length - 1, i + 1)]];
    const run = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    if (i) gone += Math.hypot(p[0] - fine[i - 1][0], p[1] - fine[i - 1][1]);
    const slope = Math.abs(a[2] - b[2]) / run;
    const ends = smoothstep(0, 60, gone) * smoothstep(0, 60, length - gone) * falls.reduce((m, f) => m * smoothstep(5, 40, Math.hypot(p[0] - f.x, p[1] - f.z)), 1);
    const off = (Math.sin(gone / 19 + 2 * fbm(gone * 0.011, 9.3)) * 0.6 + (fbm(gone * 0.03, 1.7) - 0.47) * 3) * lerp(5.5, 1.4, smoothstep(0.01, 0.12, slope)) * ends;
    return [p[0] + (-(b[1] - a[1]) / run) * off, p[1] + ((b[0] - a[0]) / run) * off, p[2]];
  });
  // Laid out again at even steps.
  const out: Array<[number, number, number]> = [swung[0]];
  let carry = 0;
  for (let i = 1; i < swung.length; i++) {
    const [a, b] = [swung[i - 1], swung[i]];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let at = STEP - carry;
    for (; at <= d; at += STEP) out.push([lerp(a[0], b[0], at / d), lerp(a[1], b[1], at / d), lerp(a[2], b[2], at / d)]);
    carry = d - (at - STEP);
  }
  return out;
}

/**
 * Turns an even slope into steps and pools where it is steep, and long riffles and pools where it is not.
 * @param t how far along from one step to the next, 0 - 1
 * @param drop how far (m) the water falls from one to the next
 */
function steps(y: number, t: number, drop: number, falling: boolean): { level: number; pool: number } {
  if (falling) return { level: y, pool: 0.3 };
  // Level through the pool, then all the fall at once over its lip.
  return { level: y + drop * 0.92 * (t - smoothstep(0.68, 1, t)), pool: smoothstep(0.02, 0.25, t) * (1 - smoothstep(0.55, 0.75, t)) };
}
