import type { Leafage } from '../nature/Leafage';
import type { Season } from '../sim/Types';
import { even, LEVEL as LOUDNESS, roll, water } from './Brook';
import { brushes } from './Leaves';
import type { Ears } from './loops';

/** What a drop sounds like where it lands: how gently it begins (ms), how long it takes to fade (ms), and its pitch (Hz). All chosen by ear. */
const DROPS = {
  rainOnLeaves: { attack: 18, decay: 3.9, tone: 3731 },
  rainOnGround: { attack: 5.5, decay: 18, tone: 2684 },
  rainOnWater: { attack: 1.1, decay: 25, tone: 4602 },
  rainOnTent: { attack: 0.9, decay: 38, tone: 620 },
} as const;
export type RainSurface = keyof typeof DROPS;
export const RAIN_SURFACES = Object.keys(DROPS) as RainSurface[];
/** Loudness of rain against everything else. */
const LEVEL = 0.75;
/** About this many drops at once run together into one sound. */
const CROWD = 24;

/** Single drops, and so many that they run together. */
export function rainSamples(rate: number, surface: RainSurface): [few: Ears, many: Ears] {
  const o = { ...DROPS[surface], run: 1 };
  const most = (CROWD * 1000) / (o.attack + 2.6 * o.decay);
  const make = (drops: number, seconds: number, seed: number) => {
    const sound = brushes(rate, seconds, seed, o, Math.min(most, drops));
    if (surface === 'rainOnWater') plips(sound, rate, Math.max(4, Math.min(90, drops * 0.35)), seed);
    return sound;
  };
  const many = make(420, 6, 5);
  const few = make(34, 9, 6);
  const gain = (LOUDNESS / Math.sqrt(many[0].reduce((s, v) => s + v * v, 0) / many[0].length)) * Math.min(1, (2600 / o.tone) ** 0.3);
  return [few, many].map((sound) => sound.map((d) => d.map((v) => Math.tanh((v * gain) / 0.45) * 0.45))) as [Ears, Ears];
}

/** A drop on water shuts an air bubble under it, which rings. */
function plips([left, right]: Ears, rate: number, perSecond: number, seed: number): void {
  const r = roll(seed + 90);
  const n = left.length;
  for (let t = 0; t < n / rate; t += -Math.log(1 - r()) / perSecond) {
    const hz = 900 * 5 ** r();
    const damping = (0.13 * hz) / 3 + 0.0072 * (3 / hz) ** -1.5;
    const loud = 0.5 * r() ** 2;
    const angle = r() * 1.5;
    const first = Math.floor(t * rate);
    for (let i = 0; i < (6 / damping) * rate; i++) {
      const u = i / rate;
      const v = loud * Math.min(1, u / 0.001) * Math.exp(-damping * u) * Math.sin(2 * Math.PI * hz * u * (1 + 0.05 * damping * u));
      left[(first + i) % n] += v * Math.cos(angle);
      right[(first + i) % n] += v * Math.sin(angle);
    }
  }
}

/** Rain on the whole valley, too far off to hear a drop. */
export const farRain = (rate: number): Ears => even(water(rate, 15, 97, [[500, -9, 0.15], [1000, -4, 0.16], [2000, 0, 0.16], [4000, -3, 0.16], [7500, -10, 0.16]], 3, [[-0.7, 1], [0, 1], [0.7, 1]]), rate);

/** Where rain is being listened to. */
export interface RainPlace {
  /** Cover overhead, 0–1, and what it is made of. */
  canopy: number;
  leafage: Leafage;
  season: Season;
  /** Metres to the nearest open water, and to the nearest tent. */
  waterDistance: number;
  tentDistance: number;
  /** In the tent, with the rest of the world outside. */
  inTent: boolean;
  /** Snow on the ground, 0–1. */
  snow: number;
}

/** How much of the rain lands on each surface, as heard from a place. The shares add up to 1. */
export function rainLands(p: RainPlace): Record<RainSurface, number> {
  if (p.inTent) return { rainOnLeaves: 0, rainOnGround: 0, rainOnWater: 0, rainOnTent: 1 };
  const { broad, clinging } = p.leafage;
  const leafy = p.season === 'winter' ? 0.6 * clinging : broad * { spring: 0.7, summer: 1, autumn: 0.8 }[p.season];
  const tent = 0.75 * Math.exp(-((p.tentDistance / 2.6) ** 2));
  // Needles take the rain more quietly than leaves do, and drip it on to the ground.
  const overhead = (1 - tent) * p.canopy * Math.min(1, leafy + 0.4 * (1 - broad));
  const onWater = (1 - tent - overhead) * 0.85 * Math.exp(-((Math.max(0, p.waterDistance) / 5) ** 2));
  return { rainOnLeaves: overhead, rainOnGround: 1 - tent - overhead - onWater, rainOnWater: onWater, rainOnTent: tent };
}

export interface RainMix {
  /** Single drops, and drops that run together, on each surface. */
  on: Record<RainSurface, readonly [few: number, many: number]>;
  far: number;
}

/** How loud rain is. A drizzle is single drops; in a downpour they run together over a soft far-off wash. */
export function rainMix(rain: number, p: RainPlace): RainMix {
  const falling = LEVEL * Math.min(1, rain / 0.05);
  const few = falling * 1.1 * (0.35 + rain);
  const many = falling * 1.5 * Math.max(0, rain - 0.12) ** 1.1;
  const lands = rainLands(p);
  const on = Object.fromEntries(RAIN_SURFACES.map((s) => {
    const heard = Math.sqrt(lands[s]) * (s === 'rainOnGround' ? 1 - 0.7 * p.snow : 1);
    return [s, [few * heard, many * heard]];
  })) as unknown as RainMix['on'];
  return { on, far: falling * (p.inTent ? 0.25 * rain : 0.75 * rain ** 1.5) * (1 - 0.4 * p.snow) };
}
