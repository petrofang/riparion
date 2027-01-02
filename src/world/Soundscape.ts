import { stretchMix, LAYERS, type Layer } from '../sound/Brook';
import type { Heard } from '../nature/Reach';
import { FALLS_LAYERS, FALLS_RANGE, fallsAir, fallsMix, type Fall, type FallsLayer } from '../sound/Falls';
import { makeLoops, type LoopId } from '../sound/loops';
import { RAIN_SURFACES, rainMix, type RainPlace, type RainSurface } from '../sound/Rain';

/** Everything the soundscape needs to know about the listener's surroundings each frame. */
export interface SoundParams {
  dt: number;
  /** Metres to the stream centreline. */
  streamDist: number;
  /** The stretches of brook within hearing. */
  brook: readonly Heard[];
  /** Which way the listener's right hand lies (x, z). */
  right: readonly [number, number];
  /** How full the brook is, 0–1. */
  full: number;
  /** Metres to the nearest falls, where they lie (m), and what they are. */
  fallsDist: number;
  falls: readonly [dx: number, dz: number];
  fall: Fall;
  /** Metres to the campfire. */
  campDist: number;
  /** Rain, 0–1. */
  storm: number;
  /** What the rain lands on round about. */
  place: RainPlace;
}

/** Loudness of the brook against everything else. */
const BROOK_LEVEL = 0.75;

type Surface = 'grass' | 'water' | 'gravel';

/**
 * Water, weather, campfire, footsteps and tools, all synthesised. Wind, insects and animal voices live in
 * src/sound and join through `onStart`.
 */
export class Soundscape {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  /** Running water: each layer's level, and the air between it and the listener. */
  private readonly brook = {} as Record<Layer, GainNode>;
  private brookAir!: BiquadFilterNode;
  private brookSide!: StereoPannerNode;
  private readonly falls = {} as Record<FallsLayer, GainNode>;
  private fallsAir!: BiquadFilterNode;
  private fallsSide!: StereoPannerNode;
  /** Single drops, and drops that run together, on each surface. */
  private readonly rain = {} as Record<RainSurface, [few: GainNode, many: GainNode]>;
  private farRain!: GainNode;
  /** Loops that have been asked for. Those of the falls and the rain wait until they are wanted. */
  private readonly asked = new Set<LoopId>();
  private crackleTimer = 0;
  private volume = 0.8;

  /** Called once audio may play, so animal voices and ambience can join the same output. */
  onStart: ((ctx: AudioContext, output: AudioNode) => void) | null = null;

  get started(): boolean {
    return this.ctx !== null;
  }

  /** Must be called from a user gesture (browsers block autoplay). */
  start(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(ctx.destination);

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    // Pinkish noise (Paul Kellet's filter) reads as natural rather than hiss.
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < data.length; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099046;
      b1 = 0.963 * b1 + w * 0.2965164;
      b2 = 0.57 * b2 + w * 1.0526913;
      data[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2;
    }

    const silent = (to: AudioNode) => {
      const g = ctx.createGain();
      g.gain.value = 0;
      g.connect(to);
      return g;
    };
    /** Air that dulls a sound with distance, and the side it comes from. */
    const placed = (): [BiquadFilterNode, StereoPannerNode] => {
      const air = ctx.createBiquadFilter();
      air.type = 'lowpass';
      air.Q.value = 0;
      const side = ctx.createStereoPanner();
      air.connect(side).connect(this.master);
      return [air, side];
    };
    [this.brookAir, this.brookSide] = placed();
    [this.fallsAir, this.fallsSide] = placed();
    const layers = Object.keys(LAYERS) as Layer[];
    for (const layer of layers) this.brook[layer] = silent(this.brookAir);
    for (const layer of FALLS_LAYERS) this.falls[layer] = silent(this.fallsAir);
    for (const surface of RAIN_SURFACES) this.rain[surface] = [silent(this.master), silent(this.master)];
    this.farRain = silent(this.master);
    this.ask(layers, (id) => [this.brook[id]]);

    this.onStart?.(ctx, this.master);
  }

  /** Has loops made, once, and sets them going in silence. The next update brings them up. */
  private ask<T extends LoopId>(ids: readonly T[], levels: (id: T) => readonly GainNode[]): void {
    const wanted = ids.filter((id) => !this.asked.has(id));
    if (!wanted.length) return;
    const ctx = this.ctx!;
    for (const id of wanted) this.asked.add(id);
    makeLoops(ctx, wanted, (id, buffers) => levels(id as T).forEach((level, i) => {
      const source = ctx.createBufferSource();
      source.buffer = buffers[i];
      source.loop = true;
      source.connect(level);
      level.gain.cancelScheduledValues(0);
      level.gain.setValueAtTime(0, ctx.currentTime);
      source.start(0, Math.random() * buffers[i].duration);
    }));
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.1);
  }

  suspend(): void {
    void this.ctx?.suspend();
  }

  private ramp(g: GainNode, value: number, tc = 0.4): void {
    g.gain.setTargetAtTime(value, this.ctx!.currentTime, tc);
  }

  update(p: SoundParams): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const near = Math.exp(-Math.max(0, p.streamDist - 2) / 8);
    const power = { riffle: 0, babble: 0, run: 0, pool: 0 } satisfies Record<Layer, number>;
    let side = 0;
    let all = 0;
    for (const h of p.brook) {
      const mix = stretchMix(h.flow, h.depth, h.broken);
      let said = 0;
      for (const layer of Object.keys(mix) as Layer[]) {
        const p = h.share * mix[layer] ** 2;
        power[layer] += p;
        said += p;
      }
      side += (said * (h.dx * p.right[0] + h.dz * p.right[1])) / Math.max(4, Math.hypot(h.dx, h.dz));
      all += said;
    }
    for (const layer of Object.keys(power) as Layer[]) this.ramp(this.brook[layer], BROOK_LEVEL * near * Math.sqrt(power[layer]));
    if (all) this.brookSide.pan.setTargetAtTime((0.75 * side) / all, ctx.currentTime, 0.15);
    this.brookAir.frequency.setTargetAtTime(2200 + 14000 * Math.exp(-Math.max(0, p.streamDist - 2) / 12), ctx.currentTime, 0.4);
    this.hearFalls(p);
    this.hearRain(p);
    if (p.campDist < 15) {
      this.crackleTimer -= p.dt * 9;
      if (this.crackleTimer <= 0) {
        this.crackleTimer = Math.random();
        this.click(Math.exp(-p.campDist / 4) * 0.25);
      }
    }
  }

  private hearFalls(p: SoundParams): void {
    const inEarshot = p.fallsDist < FALLS_RANGE;
    if (inEarshot) this.ask(FALLS_LAYERS, (id) => [this.falls[id]]);
    else if (!this.asked.has('roar')) return;
    const mix = fallsMix(p.full, p.fallsDist, p.fall);
    for (const layer of FALLS_LAYERS) this.ramp(this.falls[layer], inEarshot ? mix[layer] : 0, 0.6);
    const now = this.ctx!.currentTime;
    this.fallsAir.frequency.setTargetAtTime(fallsAir(p.fallsDist), now, 0.4);
    // Close to, they fill both ears.
    const [dx, dz] = p.falls;
    this.fallsSide.pan.setTargetAtTime((0.7 * (dx * p.right[0] + dz * p.right[1])) / Math.max(10, Math.hypot(dx, dz)), now, 0.15);
  }

  private hearRain(p: SoundParams): void {
    const raining = p.storm > 0.01;
    if (raining) {
      // What is underfoot and overhead first, as that is what is heard.
      this.ask(['rainOnLeaves', 'rainOnGround', 'farRain', 'rainOnWater', 'rainOnTent'], (id) => (id === 'farRain' ? [this.farRain] : this.rain[id]));
    } else if (!this.asked.has('farRain')) return;
    const mix = rainMix(raining ? p.storm : 0, p.place);
    for (const surface of RAIN_SURFACES) this.rain[surface].forEach((level, i) => this.ramp(level, mix.on[surface][i], 0.5));
    this.ramp(this.farRain, mix.far, 1.2);
  }

  private envelope(peak: number, attack: number, release: number, pan = 0): GainNode {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    const t = ctx.currentTime;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + release);
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    g.connect(panner).connect(this.master);
    return g;
  }

  private burst(filterType: BiquadFilterType, freq: number, peak: number, attack: number, release: number, pan = 0, rate = 1): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = rate;
    const f = ctx.createBiquadFilter();
    f.type = filterType;
    f.frequency.value = freq;
    src.connect(f).connect(this.envelope(peak, attack, release, pan));
    src.start(0, Math.random() * 3, attack + release + 0.1);
  }

  private click(level: number): void {
    this.burst('highpass', 2500, level, 0.002, 0.03 + Math.random() * 0.05, Math.random() - 0.5, 1.5);
  }

  footstep(surface: Surface, intensity = 1): void {
    if (surface === 'water') this.burst('bandpass', 600, 0.28 * intensity, 0.01, 0.32, (Math.random() - 0.5) * 0.3, 0.7);
    else if (surface === 'gravel') this.burst('bandpass', 2000, 0.16 * intensity, 0.005, 0.12, (Math.random() - 0.5) * 0.3, 1.2);
    else this.burst('bandpass', 900, 0.1 * intensity, 0.01, 0.14, (Math.random() - 0.5) * 0.3, 0.9);
  }

  /** Thunder from a stroke `km` away: a crack and a boom close by, farther off only a long low roll. */
  thunder(km: number): void {
    const level = 1 / (1 + (km / 3.2) ** 1.25);
    const pan = Math.random() - 0.5;
    if (km < 1.6) this.burst('highpass', 1500, 0.7 * (1 - km / 1.7), 0.002, 0.35, pan, 1.3);
    if (km < 6) this.burst('lowpass', 420, 0.5 * level, 0.015, 1.2, pan, 0.6);
    // Sound from the far end of the channel goes on arriving, by way of every hillside.
    const rolls = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < rolls; i++) {
      const wait = i === 0 ? 0 : 500 * i + Math.random() * 1100;
      const far = 0.9 * level * (i === 0 ? 1 : 0.35 + 0.5 * Math.random());
      setTimeout(() => this.burst('lowpass', 185 - Math.min(95, km * 8), far, 0.06 + km * 0.03, 2.4 + Math.random() * 2.2, pan * 0.6 + (Math.random() - 0.5) * 0.7, 0.45), wait);
    }
  }

  /** Short tactile cue for tool use (soil, water, stone, leaves, or the click of a switch). */
  toolSound(kind: 'soil' | 'water' | 'stone' | 'leaves' | 'switch'): void {
    if (kind === 'switch') {
      this.burst('bandpass', 2600, 0.12, 0.001, 0.018, -0.2, 1.6);
      setTimeout(() => this.burst('bandpass', 1700, 0.07, 0.001, 0.025, -0.2, 1.4), 45);
    } else if (kind === 'water') this.burst('bandpass', 700, 0.3, 0.01, 0.5, 0, 0.8);
    else if (kind === 'stone') {
      this.burst('bandpass', 1800, 0.35, 0.002, 0.08, 0, 1.4);
      setTimeout(() => this.burst('bandpass', 1400, 0.25, 0.002, 0.1, 0, 1.3), 120);
    } else if (kind === 'leaves') this.burst('highpass', 3000, 0.2, 0.02, 0.3, 0, 1.2);
    else this.burst('lowpass', 500, 0.35, 0.01, 0.25, 0, 0.7);
  }
}
