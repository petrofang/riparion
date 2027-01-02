import { Rng } from '../sim/Rng';
import type { Ears } from './loops';

export type Roll = () => number;
/** One octave of water: centre (Hz), level (dB), and how unevenly it splashes. */
type Band = readonly [hz: number, db: number, busy: number];
type Spot = readonly [pan: number, gain: number];

const TAU = Math.PI * 2;
/** Samples between loudness steps, and between steps of a gliding pitch. */
const STEP = 64;
const GLIDE = 16;
/** Loudness every layer is brought to, so that the mix alone sets the balance. */
export const LEVEL = 0.045;
/** Share of babble to splash in low water, chosen by ear. */
const ROUNDNESS = 0.62;

export const roll = (seed: number): Roll => {
  const rng = new Rng(seed);
  return () => rng.next();
};
const normal = (r: Roll) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(TAU * r());
const ears = (pan: number): [number, number] => [Math.cos(((pan + 1) * Math.PI) / 4), Math.sin(((pan + 1) * Math.PI) / 4)];

/** Uneven loudness: quick slaps riding on slower surges. Mean square 1 whatever `busy` is. */
function splashes(r: Roll, rate: number, steps: number, busy: number, quick: number): Float32Array {
  const out = new Float32Array(steps);
  for (const [hz, weight] of [[0.7, 0.3], [4, 0.5], [quick, 0.81]]) {
    const k = 1 - Math.exp((-TAU * hz * STEP) / rate);
    const scale = weight / Math.sqrt(k / (2 - k));
    let x = 0;
    for (let i = -400; i < steps; i++) {
      x += (normal(r) - x) * k;
      if (i >= 0) out[i] += x * scale;
    }
  }
  for (let i = 0; i < steps; i++) out[i] = Math.exp(busy * out[i] - busy * busy);
  return out;
}

/** Broken water heard from a few spots along the bank. Each octave splashes partly on its own, which is what stops it being hiss. */
export function water(rate: number, seconds: number, seed: number, bands: readonly Band[], quick: number, spots: readonly Spot[]): Ears {
  const r = roll(seed);
  const n = Math.floor(seconds * rate);
  const fade = Math.floor(rate * 0.8);
  const total = n + fade;
  const steps = Math.ceil(total / STEP) + 2;
  const long: Ears = [new Float32Array(total), new Float32Array(total)];
  for (const [pan, gain] of spots) {
    const [l, rr] = ears(pan);
    const shared = splashes(r, rate, steps, 0.5, quick);
    for (const [hz, db, busy] of bands) {
      const own = splashes(r, rate, steps, busy, quick * Math.min(2.2, Math.max(0.5, hz / 1500)));
      for (let s = 0; s < steps; s++) own[s] *= shared[s] ** (0.9 * Math.min(1, busy));
      const w = (TAU * hz) / rate;
      const alpha = Math.sin(w) / 2.2;
      const a0 = 1 + alpha;
      const b0 = alpha / a0;
      const a1 = (-2 * Math.cos(w)) / a0;
      const a2 = (1 - alpha) / a0;
      const g = (gain * 10 ** (db / 20)) / Math.sqrt(hz / 1000);
      let x1 = 0;
      let x2 = 0;
      let y1 = 0;
      let y2 = 0;
      for (let i = 0; i < total; i++) {
        const s = (i / STEP) | 0;
        const x = (r() * 2 - 1) * (own[s] + (own[s + 1] - own[s]) * (i / STEP - s));
        const y = b0 * (x - x2) - a1 * y1 - a2 * y2;
        x2 = x1;
        x1 = x;
        y2 = y1;
        y1 = y;
        long[0][i] += y * g * l;
        long[1][i] += y * g * rr;
      }
    }
  }
  return long.map((from) => {
    const out = from.slice(0, n);
    // Fade the overrun into the beginning so the loop has no seam.
    for (let i = 0; i < fade; i++) out[i] = out[i] * Math.sqrt(i / fade) + from[n + i] * Math.sqrt(1 - i / fade);
    return out;
  }) as Ears;
}

/** An air bubble closing in water: a ringing note that rises as it nears the surface. */
export function bubble(out: Ears, rate: number, at: number, hz: number, gain: number, pan: number, rise: number): void {
  const n = out[0].length;
  const radius = 3 / hz;
  const damping = 0.13 / radius + 0.0072 * radius ** -1.5;
  const length = Math.min(n, Math.floor((6.5 / damping) * rate));
  const [l, r] = ears(pan);
  let phase = 0;
  for (let i = 0, k = Math.floor(at * rate) % n; i < length; i++, k = k + 1 === n ? 0 : k + 1) {
    const t = i / rate;
    phase += (TAU * hz * (1 + Math.min(1.2, rise * damping * t))) / rate;
    const v = gain * Math.min(1, t / 0.0012) * Math.exp(-damping * t) * Math.sin(phase);
    out[0][k] += v * l;
    out[1][k] += v * r;
  }
}

/** Hollows between stones: where (pan), the note each one holds (Hz), and how loud. */
const HOLLOWS: ReadonlyArray<readonly [pan: number, hz: number, gain: number]> = [
  [-0.7, 420, 0.6], [-0.45, 840, 0.85], [-0.15, 610, 0.9], [0.1, 1250, 0.85], [0.3, 720, 0.85], [0.55, 1020, 0.85],
  [0.8, 500, 0.6], [-0.9, 1600, 0.7], [0.95, 1950, 0.6], [-0.3, 1430, 0.7], [0.45, 2400, 0.5], [0, 930, 0.8],
];

/**
 * Low water going round pebbles. Each hollow fills and empties, so its note opens and closes like a mouth saying b-l-b-l:
 * soft at both ends, never a click.
 */
function babble(rate: number): Ears {
  const seconds = 17;
  const r = roll(71);
  const n = Math.floor(seconds * rate);
  const out: Ears = [new Float32Array(n), new Float32Array(n)];
  for (const [pan, home, gain] of HOLLOWS) {
    const [l, rr] = ears(pan);
    for (let t = r() * 0.3; t < seconds; t += 0.05 + 0.5 * r() ** 2) {
      // One mouthful: a few round syllables run together, then a breath.
      const loud = gain * (0.2 + 1.3 * r() ** 2.5);
      let hz = home * (0.8 + 0.45 * r());
      for (let i = 2 + Math.floor(r() * 7); i > 0; i--) {
        const d = 0.045 + 0.11 * r();
        const length = Math.floor(d * rate);
        const first = Math.floor(t * rate);
        const from = hz * (0.72 + 0.1 * r());
        const peak = hz * (1 + 0.22 * r());
        const g = loud * (0.35 + 0.65 * r());
        let phase = r() * TAU;
        let waver = 0;
        let x1 = 0;
        let x2 = 0;
        let y1 = 0;
        let y2 = 0;
        let turn = 0;
        let open = 0;
        let alpha = 0;
        let cos = 0;
        for (let j = 0; j < length; j++) {
          if (j % GLIDE === 0) {
            const u = j / length;
            open = Math.sin(Math.PI * u ** 0.75) ** 2;
            const f = from + (peak - from) * Math.sin(Math.PI * u * 0.85);
            waver += (normal(r) - waver) * 0.016;
            turn = (TAU * f * (1 + waver * 0.9)) / rate;
            const w = (TAU * f) / rate;
            alpha = Math.sin(w) / 8;
            cos = 2 * Math.cos(w);
          }
          phase += turn;
          const x = r() * 2 - 1;
          const y = ((x - x2) * alpha + cos * y1 - (1 - alpha) * y2) / (1 + alpha);
          x2 = x1;
          x1 = x;
          y2 = y1;
          y1 = y;
          // Partly a wavering note, mostly water noise shaped by the same hollow.
          const v = g * open * (0.05 * Math.sin(phase) + 0.46 * y);
          const k = (first + j) % n;
          out[0][k] += v * l;
          out[1][k] += v * rr;
        }
        hz = Math.min(home * 1.6, Math.max(home * 0.65, hz * (0.86 + 0.3 * r())));
        t += d * (0.55 + 0.5 * r());
      }
    }
  }
  for (let t = 0; t < seconds; t += -Math.log(1 - r()) / 70) {
    bubble(out, rate, t, 420 * 6 ** (r() ** 1.3), 0.05 * r() ** 2, r() * 1.8 - 0.9, 0.02 + 0.05 * r());
  }
  const film = water(rate, seconds, 72, [[400, -5, 0.35], [800, 0, 0.35], [1600, -3, 0.35], [3200, -11, 0.35]], 5, [[-0.5, 1], [0.5, 1]]);
  for (const c of [0, 1]) for (let i = 0; i < n; i++) out[c][i] += film[c][i] * 0.02;
  return out;
}

/** Takes the edge off the very top, as a few metres of air and wet stone do. */
function soften(sound: Ears, rate: number, hz: number): Ears {
  const k = 1 - Math.exp((-TAU * hz) / rate);
  for (const d of sound) {
    let a = d[d.length - 1];
    for (let i = 0; i < d.length; i++) d[i] = a += (d[i] - a) * k;
  }
  return sound;
}

/** Water thrown about by the bed and breaking at the surface. */
function riffle(rate: number): Ears {
  const seconds = 19;
  const bands: Band[] = [[150, -15, 0.5], [300, -8, 0.8], [600, -1, 0.85], [1200, 1, 0.8], [2400, -2, 0.8], [4800, -9, 0.85], [8500, -18, 0.9]];
  const out = soften(water(rate, seconds, 31, bands, 17, [[-0.8, 0.5], [-0.2, 1], [0.35, 0.8], [0.85, 0.45]]), rate, 3600);
  const r = roll(32);
  for (let t = 0; t < seconds; t += -Math.log(1 - r()) / 60) {
    bubble(out, rate, t, 420 * 5 ** r(), 0.11 * r() ** 2.5, r() * 1.8 - 0.9, 0.02 + 0.03 * r());
  }
  return out;
}

/** The weight of deep moving water. */
function run(rate: number): Ears {
  const bands: Band[] = [[90, -6, 0.4], [180, -1, 0.5], [360, 0, 0.55], [720, -4, 0.5], [1400, -12, 0.5], [2800, -22, 0.5]];
  return soften(water(rate, 13, 41, bands, 8, [[-0.6, 1], [0.1, 1], [0.7, 0.9]]), rate, 2600);
}

/** A slow pool: now and then water folds under a stone or a bank. */
function pool(rate: number): Ears {
  const seconds = 23;
  const bands: Band[] = [[200, -6, 0.7], [400, -3, 0.9], [800, -8, 0.9], [1600, -17, 0.9], [3200, -28, 0.9]];
  const out = water(rate, seconds, 51, bands, 5, [[-0.5, 0.5], [0.5, 0.5]]);
  const r = roll(52);
  for (let t = r(); t < seconds; t += 0.5 + 2.6 * r()) {
    const hz = 240 + 380 * r();
    const pan = r() * 1.2 - 0.6;
    const loud = 0.05 + 0.07 * r();
    for (let i = 1 + Math.floor(r() * 3), at = t; i > 0; i--) {
      bubble(out, rate, at, hz * (0.85 + 0.3 * r()), loud * (0.5 + 0.5 * r()), pan, 0.03 + 0.05 * r());
      at += 0.06 + 0.12 * r();
    }
  }
  return out;
}

/** In the order they are made: whatever is wanted most is heard first. */
export const LAYERS = { riffle, babble, run, pool } as const;
export type Layer = keyof typeof LAYERS;

export const layerSamples = (rate: number, layer: Layer): Ears => even(LAYERS[layer](rate), rate);

/** Brings a sound to the common loudness. Deep notes count for less, as they do to the ear. */
export function even(sound: Ears, rate: number): Ears {
  const k = 1 - Math.exp((-TAU * 500) / rate);
  let low = 0;
  let energy = 0;
  for (let i = 0; i < sound[0].length; i++) {
    const v = (sound[0][i] + sound[1][i]) / 2;
    low += (v - low) * k;
    energy += (v - low) ** 2;
  }
  const gain = LEVEL / Math.sqrt(energy / sound[0].length);
  return sound.map((d) => d.map((v) => Math.tanh((v * gain) / 0.6) * 0.6)) as Ears;
}

/**
 * How loud each layer is for a flow and a depth, both 0–1. Low, shallow water goes round the stones and babbles; more of it
 * breaks over them; deep water only murmurs until there is a lot of it.
 */
export function brookMix(flow: number, depth: number): Record<Layer, number> {
  const shallow = 1 - depth;
  const low = Math.exp(-((Math.max(0, flow - 0.12) / 0.42) ** 2));
  const wet = 0.35 + 0.65 * Math.min(1, flow * 5);
  return {
    babble: 1.25 * Math.sqrt(ROUNDNESS) * shallow ** 0.8 * wet * (0.3 + 0.7 * low) * (0.75 + 0.5 * flow),
    riffle: (1.7 * flow ** 1.25 + 0.6 * (1 - ROUNDNESS) * low * wet) * (0.1 + 0.9 * shallow ** 1.1),
    run: 1.9 * flow ** 1.6 * (0.3 + 0.7 * depth),
    pool: 0.55 * Math.sqrt(depth) * Math.max(0, 1 - flow) ** 0.8 * (0.4 + flow),
  };
}

/** The mix for one stretch of water, given how broken it is (0–1): a riffle splashes and chatters, and a pool keeps its murmur to itself. */
export function stretchMix(flow: number, depth: number, broken: number): Record<Layer, number> {
  const mix = brookMix(flow, depth);
  return {
    babble: mix.babble * (0.22 + 0.95 * broken ** 0.7),
    riffle: mix.riffle * (0.06 + 1.3 * broken ** 1.3),
    run: mix.run * (0.35 + 0.65 * broken),
    pool: mix.pool * (1 - 0.6 * broken),
  };
}
