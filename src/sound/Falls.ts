import { bubble, even, roll, water } from './Brook';
import type { Ears } from './loops';

/** The weight of it, the falling sheets, the spray, and the pool boiling underneath. */
const LAYERS = {
  roar: (rate: number) => water(rate, 19, 91, [[55, -4, 0.3], [110, 0, 0.35], [220, -2, 0.35], [440, -9, 0.35]], 4, [[-0.3, 1], [0.3, 1]]),
  curtain: (rate: number) => water(rate, 17, 92, [[350, -8, 0.45], [700, -1, 0.5], [1400, 0, 0.5], [2800, -5, 0.5], [5200, -13, 0.55]], 19, [[-0.6, 0.7], [-0.2, 1], [0.15, 1], [0.6, 0.7]]),
  fizz: (rate: number) => water(rate, 13, 93, [[2200, -7, 0.6], [4200, 0, 0.7], [7600, -4, 0.8]], 28, [[-0.7, 0.8], [0, 1], [0.7, 0.8]]),
  plunge,
} as const;
export type FallsLayer = keyof typeof LAYERS;
export const FALLS_LAYERS = Object.keys(LAYERS) as FallsLayer[];

/** How much of each there is, chosen by ear. */
const WEIGHT = 0.5;
const SPLASH = 0.55;
const SPRAY = 0.3;
const BUBBLING = 0.4;
/** Loudness of the falls against everything else. */
const LEVEL = 0.75;
/** Distance (m) past which the hills have swallowed them. */
export const FALLS_RANGE = 380;

function plunge(rate: number): Ears {
  const seconds = 21;
  const out = water(rate, seconds, 95, [[130, -6, 0.5], [260, -2, 0.7], [520, 0, 0.75], [1040, -5, 0.7]], 9, [[-0.3, 1], [0.35, 0.9]]);
  const r = roll(96);
  for (let t = 0; t < seconds; t += -Math.log(1 - r()) / 140) bubble(out, rate, t, 170 * 7 ** r(), 0.14 * r() ** 2, r() * 1.4 - 0.7, 0.03 + 0.06 * r());
  return out;
}

export const fallsSamples = (rate: number, layer: FallsLayer): Ears => even(LAYERS[layer](rate), rate);

/** A waterfall as the ear knows it. */
export interface Fall {
  /** How far (m) the water drops, and how much of it there usually is (m³/s). */
  height: number;
  flow: number;
  /** Share of each layer, against the headwater falls. */
  voice: Record<FallsLayer, number>;
}
/** The falls the mix was chosen at: broad, and into a deep pool. Every other is measured against them. */
export const HEADWATER: Fall = { height: 7, flow: 0.25, voice: { roar: 1, curtain: 1, fizz: 1, plunge: 1 } };
/** A thin thread down a high wall and onto rock: spray and patter, with little weight behind it. */
export const THE_VEIL: Fall = { height: 23, flow: 0.05, voice: { roar: 0.5, curtain: 0.85, fizz: 1.7, plunge: 0.7 } };

/** Sound comes from the power of falling water, so its loudness goes as the root of height times flow. */
export const fallStrength = ({ height, flow }: Fall): number => Math.sqrt((height * flow) / (HEADWATER.height * HEADWATER.flow));

/** How loud each layer is with the brook this full (0–1) and the falls `away` metres off: spray is lost first, and the roar carries. */
export function fallsMix(full: number, away: number, fall: Fall = HEADWATER): Record<FallsLayer, number> {
  const reach = LEVEL * Math.exp(-((away / 150) ** 2)) * fallStrength(fall);
  const flow = 0.25 + 1.5 * full ** 1.3;
  const near = 1 / (1 + (away / 14) ** 1.25);
  return {
    roar: fall.voice.roar * reach * 1.5 * WEIGHT * flow * Math.sqrt(near),
    curtain: fall.voice.curtain * reach * 1.5 * SPLASH * flow * near,
    fizz: fall.voice.fizz * reach * 1.2 * SPRAY * flow * near ** 1.6,
    plunge: fall.voice.plunge * reach * 1.5 * BUBBLING * (0.5 + 0.5 * flow) * near ** 1.2,
  };
}

/** The highest notes (Hz) that reach the ear through so much air. */
export const fallsAir = (away: number): number => 1500 + 15000 * Math.exp(-away / 28);
