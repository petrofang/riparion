/**
 * Hands and feet: what a walker does on meeting stone walls, fallen trunks and boulders. Each of these has a top to stand on
 * and, if it is held up off the ground, a gap beneath. How high the one is and how low the other decides whether the walker
 * steps over, climbs, ducks or goes round. Pure logic.
 */
import { clamp01, lerp } from './noise';

/** Stepped onto in stride (m above the feet): a log, a flat stone. */
export const STEP = 0.42;
/** Climbed with the hands: up to the chest. */
export const CLIMB = 1.4;
/** Nobody steps down off anything higher than this. */
export const DROP = 1.7;
/** Headroom (m) needed to stand, and the least that can be got through bent double. */
export const STAND = 1.8;
export const STOOP = 0.95;

/** A straight piece of something: a run of wall, a trunk. */
export interface Bar {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  /** Half-width (m) at each end. */
  ra: number;
  rb: number;
  /** Height (m) of the top at each end. */
  ya: number;
  yb: number;
  /** A trunk is round across; a wall is flat. */
  round: boolean;
  /** Height (m) of the underside at each end, if it is held clear of the ground. */
  under?: [number, number];
}

/** A boulder: round from above, humped from the side. */
export interface Dome {
  x: number;
  z: number;
  radius: number;
  /** Height (m) of its top, and of the ground round it. */
  top: number;
  foot: number;
}

export interface Meeting {
  /** `walk` in stride; `climb` with the hands to `y`; `stop` nothing can be done. */
  act: 'walk' | 'climb' | 'stop';
  /** Height (m) of the surface underfoot there; -Infinity where there is only ground. */
  y: number;
  /** Height (m) of whatever hangs overhead. */
  roof: number;
}

const CELL = 4;

/** Everything in the world that can be got over, under or onto. */
export class Tops {
  private readonly cells = new Map<number, Array<Bar | Dome>>();

  private key(i: number, j: number): number {
    return (i + 4096) * 8192 + j + 4096;
  }

  private cover(x0: number, z0: number, x1: number, z1: number): number[] {
    const keys: number[] = [];
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) keys.push(this.key(i, j));
    return keys;
  }

  add(shape: Bar | Dome): void {
    const r = 'ax' in shape ? Math.max(shape.ra, shape.rb) : shape.radius;
    const [x0, z0, x1, z1] = 'ax' in shape ? [Math.min(shape.ax, shape.bx), Math.min(shape.az, shape.bz), Math.max(shape.ax, shape.bx), Math.max(shape.az, shape.bz)] : [shape.x, shape.z, shape.x, shape.z];
    for (const k of this.cover(x0 - r, z0 - r, x1 + r, z1 + r)) {
      const list = this.cells.get(k);
      if (list) list.push(shape);
      else this.cells.set(k, [shape]);
    }
  }

  remove(shapes: ReadonlySet<Bar | Dome>): void {
    for (const [k, list] of this.cells) {
      const left = list.filter((s) => !shapes.has(s));
      if (left.length === list.length) continue;
      if (left.length) this.cells.set(k, left);
      else this.cells.delete(k);
    }
  }

  /** Top and underside of one thing at a point, or null beside it. */
  private static at(s: Bar | Dome, x: number, z: number): { top: number; under: number } | null {
    if (!('ax' in s)) {
      const d = Math.hypot(x - s.x, z - s.z) / s.radius;
      return d < 1 ? { top: s.foot + (s.top - s.foot) * Math.sqrt(1 - d * d), under: -Infinity } : null;
    }
    const [dx, dz] = [s.bx - s.ax, s.bz - s.az];
    const length = Math.hypot(dx, dz) || 1e-6;
    const along = ((x - s.ax) * dx + (z - s.az) * dz) / (length * length);
    if (along < 0 || along > 1) return null;
    const off = Math.abs((x - s.ax) * dz - (z - s.az) * dx) / length;
    const r = lerp(s.ra, s.rb, along);
    if (off >= r) return null;
    const fall = s.round ? r - Math.sqrt(r * r - off * off) : 0;
    return { top: lerp(s.ya, s.yb, along) - fall, under: s.under ? lerp(s.under[0], s.under[1], along) + fall : -Infinity };
  }

  /** The surface someone stands on whose feet are at `feet`; -Infinity where there is only ground. */
  under(x: number, z: number, feet: number): number {
    let best = -Infinity;
    for (const s of this.cells.get(this.key(Math.floor(x / CELL), Math.floor(z / CELL))) ?? []) {
      const h = Tops.at(s, x, z);
      if (h && h.top <= feet + STEP && h.top > best) best = h.top;
    }
    return best;
  }

  /** What comes of stepping to a point from feet at a height. */
  meet(x: number, z: number, feet: number, ground: number): Meeting {
    let y = -Infinity;
    let roof = Infinity;
    for (const s of this.cells.get(this.key(Math.floor(x / CELL), Math.floor(z / CELL))) ?? []) {
      const h = Tops.at(s, x, z);
      if (!h) continue;
      // Whatever leaves room beneath is overhead; the rest is in the way or underfoot.
      if (h.under >= Math.max(feet, ground) + STOOP) roof = Math.min(roof, h.under);
      else if (h.top > y) y = h.top;
    }
    if (roof - Math.max(y, ground, feet - DROP) < STOOP) return { act: 'stop', y, roof };
    const rise = y - feet;
    return { act: rise <= STEP ? 'walk' : rise <= CLIMB ? 'climb' : 'stop', y, roof };
  }
}

/** Seconds it takes to get up onto something so many metres above the feet. */
export const climbTime = (rise: number): number => 0.35 + 0.6 * rise;

/**
 * Where a climber is, `t` of the way through (0 – 1): the hands find the top, the body comes up, and only then goes forward.
 * `lean` is how far the head is bowed to the rock, 0 – 1.
 */
export function climbing(t: number): { up: number; forward: number; lean: number } {
  const ease = (v: number) => v * v * (3 - 2 * v);
  return { up: ease(clamp01((t - 0.12) / 0.66)), forward: ease(clamp01((t - 0.35) / 0.65)), lean: Math.sin(Math.PI * clamp01(t)) };
}
