import { Rng } from '../sim/Rng';
import type { Ears } from './loops';

/** How one kind of leaf brushes its neighbours. */
export interface Brush {
  /** How gently a brush begins, and how long it takes to fade (ms). */
  attack: number;
  decay: number;
  /** Middle of the rubbing sound (Hz). */
  tone: number;
  /** Brushes a second in a light breeze. */
  leaves: number;
  /** Most brushes in a run, as a curled leaf skitters. */
  run: number;
}

export type LeafKind = 'green' | 'brown';

/** All chosen by ear. A short attack turns leaves into clicks, and many clicks are radio static. */
const BRUSHES: Readonly<Record<LeafKind, Brush>> = {
  green: { attack: 20, decay: 100, tone: 5042, leaves: 40, run: 2 },
  brown: { attack: 3.5, decay: 85, tone: 4565, leaves: 22, run: 4 },
};
const LEVEL = 0.034;
/** Past about this many brushes at once more leaves cannot be told apart. */
const CROWD = 26;
const STRIPS = 9;

export function brushes(rate: number, seconds: number, seed: number, o: Omit<Brush, 'leaves'>, perSecond: number): Ears {
  const rng = new Rng(seed);
  const r = () => rng.next();
  const n = Math.floor(rate * seconds);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  // A few strips of rubbing sound, from big soft leaves to small light ones; every brush is cut from one of them.
  const size = Math.floor(rate * 1.7);
  const strips: Float32Array[] = [];
  for (let s = 0; s < STRIPS; s++) {
    const strip = new Float32Array(size);
    const hz = Math.min(rate * 0.4, o.tone * 2 ** ((s - 4) * 0.2));
    const w = (2 * Math.PI * hz) / rate;
    const alpha = Math.sin(w) / 1.5;
    const turn = 2 * Math.cos(w);
    const k = 1 - Math.exp((-2 * Math.PI * hz * 1.8) / rate);
    const scale = 1 / Math.sqrt(hz / 1000);
    let x1 = 0;
    let x2 = 0;
    let y1 = 0;
    let y2 = 0;
    let low = 0;
    for (let i = 0; i < size; i++) {
      const x = r() * 2 - 1;
      const y = (alpha * (x - x2) + turn * y1 - (1 - alpha) * y2) / (1 + alpha);
      x2 = x1;
      x1 = x;
      y2 = y1;
      y1 = y;
      low += (y - low) * k;
      strip[i] = low * scale;
    }
    strips.push(strip);
  }
  for (let t = 0; t < seconds; t += -Math.log(1 - r()) / (perSecond / (1 + (o.run - 1) / 2))) {
    const angle = ((0.05 + 0.9 * r()) * Math.PI) / 2;
    const loud = 0.25 + 0.75 * r() ** 2;
    const count = 1 + Math.floor(r() * o.run);
    for (let c = 0, at = t; c < count; c++) {
      const rise = (o.attack * (0.6 + 0.9 * r()) * rate) / 1000;
      const fall = (o.decay * (0.5 + 1.1 * r()) * rate) / 1000;
      const length = Math.floor(rise + fall * 5);
      const strip = strips[Math.floor(r() * STRIPS)];
      const from = Math.floor(r() * (size - 1));
      const first = Math.floor(at * rate);
      const g = loud * (0.5 + 0.6 * r());
      const l = g * Math.cos(angle);
      const rr = g * Math.sin(angle);
      const drop = Math.exp(-1 / fall);
      let fading = 1;
      for (let i = 0; i < length; i++) {
        let v = fading;
        if (i < rise) v = Math.sin((Math.PI / 2) * (i / rise)) ** 2;
        else fading *= drop;
        v *= strip[(from + i) % size];
        const k = (first + i) % n;
        left[k] += v * l;
        right[k] += v * rr;
      }
      at += ((o.attack + o.decay) * (0.5 + 0.8 * r())) / 1000;
    }
  }
  return [left, right];
}

/** A few leaves stirring, and a whole crown of them. */
export function leafSamples(rate: number, kind: LeafKind): [few: Ears, many: Ears] {
  const o = BRUSHES[kind];
  const most = (CROWD * 1000) / (o.attack + 2.6 * o.decay);
  const many = brushes(rate, 6, 7, o, Math.min(most, o.leaves * 16));
  const few = brushes(rate, 9, 8, o, Math.min(most * 0.6, o.leaves));
  // Both share one loudness, set from the full crown with the deep notes left out.
  let energy = 0;
  let high = 0;
  let before = 0;
  const k = 0.93 ** (44100 / rate);
  for (const v of many[0]) {
    high = k * (high + v - before);
    before = v;
    energy += high * high;
  }
  const gain = LEVEL / Math.sqrt(energy / many[0].length);
  return [few, many].map((sound) => sound.map((d) => d.map((v) => Math.tanh((v * gain) / 0.4) * 0.4))) as [Ears, Ears];
}

/** How loud a few leaves and a whole crown are in this much wind (0 calm – 1 gale). A breath of wind stirs single leaves and no more. */
export function leafMix(wind: number): readonly [few: number, many: number] {
  const clamp = (x: number) => Math.min(1, Math.max(0, x));
  return [0.55 * clamp(wind * 9) * (1 - 0.6 * clamp((wind - 0.3) / 0.5)), 0.9 * Math.max(0, wind - 0.05) ** 1.1];
}
