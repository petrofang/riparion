import { Rng } from '../sim/Rng';

/** One way two trunks can work against each other. */
interface Creak {
  /** Above 1, a heavier and lower trunk. */
  size: number;
  seconds: number;
  /** Slips a second as the sway begins, and at its strongest. */
  slow: number;
  fast: number;
  seed: number;
}

/** Chosen by ear. The seed sets how each trunk rings, so a new seed is a different creak. */
const HEAVY: readonly Creak[] = [
  { size: 1.25, seconds: 1.5, slow: 9, fast: 46, seed: 3 },
  { size: 1.25, seconds: 1, slow: 11, fast: 60, seed: 109985679 },
  { size: 1.3, seconds: 2.1, slow: 6, fast: 34, seed: 3184581996 },
];
const SLIGHT: readonly Creak[] = [
  { size: 0.85, seconds: 0.75, slow: 16, fast: 105, seed: 167851961 },
  { size: 0.85, seconds: 1.1, slow: 14, fast: 88, seed: 3242448278 },
];
/** Trunks thicker than this (cm) sound heavy. */
const STOUT = 28;

/** Wood rings at unrelated pitches (Hz) and dies fast. Evenly related ones would make a voice of it. */
const MODES: ReadonlyArray<readonly [hz: number, gain: number]> = [[170, 0.16], [263, 0.34], [411, 0.6], [587, 0.8], [842, 1], [1130, 1], [1610, 0.9], [2240, 0.75], [3050, 0.6]];
const TAU = Math.PI * 2;
const ECHOES = 26;

export const creaksFor = (dbhCm: number): 'heavy' | 'slight' => (dbhCm > STOUT ? 'heavy' : 'slight');
export const CREAKS = { heavy: HEAVY, slight: SLIGHT } as const;

/** Wood that sticks, loads up and slips, over and over, with the short scattered echo a wood gives back. Yields between small pieces of work. */
export function* creakSteps(rate: number, o: Creak): Generator<void, [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>]> {
  const rng = new Rng(o.seed);
  const r = () => rng.next();
  const n = Math.floor((o.seconds + 0.5) * rate);
  const dry = new Float32Array(n);
  const modes = MODES.map(([hz, gain], i) => ({
    hz: (hz * (0.86 + 0.28 * r())) / o.size,
    decay: (0.03 / (1 + i * 0.42)) * (0.7 + 0.6 * r()) * Math.sqrt(o.size),
    gain: gain * (0.5 + 0.8 * r()),
  }));
  const bias = r() * 0.4;
  const turns = 1 + Math.floor(r() * 2);
  let last = 1 / o.slow;
  for (let t = 0.02; t < o.seconds; t += last) {
    yield;
    const u = t / o.seconds;
    const sway = Math.max(0, Math.sin(Math.PI * u ** (0.7 + bias)) * (0.72 + 0.28 * Math.sin(TAU * turns * u + bias * 9)));
    const slips = o.slow + (o.fast - o.slow) * sway ** 1.5;
    const gap = (1 / slips) * (0.62 + 0.76 * r()) * (r() < 0.06 ? 2.2 : 1);
    // The longer it sticks, the harder it lets go.
    const hit = Math.min(1.6, (gap + last) * slips * 0.5) ** 1.3 * (0.25 + 0.75 * sway) * (0.55 + 0.6 * r());
    const at = Math.floor(t * rate);
    for (const m of modes) {
      const gain = hit * m.gain * (0.6 + 0.7 * r()) * 0.09;
      const w = (TAU * m.hz * (0.992 + 0.016 * r())) / rate;
      const fall = 1 / (m.decay * rate);
      const length = Math.min(n - at, Math.floor(6 / fall));
      for (let i = 0; i < length; i++) dry[at + i] += gain * Math.exp(-fall * i) * Math.sin(w * i);
    }
    const knock = Math.round(rate / 490);
    for (let i = 0, x = 0; i < knock && at + i < n; i++) {
      x += (r() * 2 - 1 - x) * 0.4;
      dry[at + i] += x * hit * 0.3 * (1 - i / knock);
    }
    last = gap;
  }
  const length = n + Math.ceil(0.35 * rate);
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  for (let i = 0; i < n; i++) left[i] = right[i] = dry[i] * Math.SQRT1_2;
  let low = 0;
  const soft = dry.map((v) => (low += (v - low) * 0.22));
  for (let e = 0; e < ECHOES; e++) {
    yield;
    const delay = Math.floor((0.012 + 0.33 * r() ** 1.6) * rate);
    const angle = (r() * Math.PI) / 2;
    const gain = 0.16 * r() * Math.exp(-delay / (0.14 * rate));
    for (let i = 0; i < n; i++) {
      left[i + delay] += soft[i] * gain * Math.cos(angle);
      right[i + delay] += soft[i] * gain * Math.sin(angle);
    }
  }
  return [left, right];
}
