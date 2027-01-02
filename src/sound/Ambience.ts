import type { DayPart, HabitatId } from '../nature/types';
import type { Leafage } from '../nature/Leafage';
import { cricketChirps } from '../nature/Weather';
import type { Season } from '../sim/Types';
import { CREAKS, creaksFor, creakSteps } from './Creak';
import { leafMix, type LeafKind } from './Leaves';
import { makeLoops } from './loops';
import { limiter, loopBuffer, noteBuffer } from './graph';
import { seededRng, Take, type Note } from './Score';

type Making = Generator<void, AudioBuffer>;
/** Milliseconds of each timer tick spent preparing loops while the game is already running. */
const SLICE = 4;

export interface AmbienceState {
  dt: number;
  habitat: HabitatId;
  /** 0–1 leaf and branch cover overhead. */
  canopy: number;
  season: Season;
  dayPart: DayPart;
  /** ~1 breeze, ~2.6 storm, as in Soundscape. */
  wind: number;
  /** The gust passing over just now, about 0.1 – 1.6. Left out, gusts are made up. */
  gust?: number;
  /** Air temperature (C), which sets the crickets' tempo. */
  tempC?: number;
  /** Rain, 0–1. */
  storm: number;
  /** Metres to running water, and to the nearest pond or vernal pool. */
  waterDistance: number;
  pondDistance: number;
  /** 0 valley floor – 1 summit. */
  elevation: number;
  /** 0–1 snow on the ground. */
  snow: number;
  /** 0–1 watershed health. */
  health: number;
  /** The nearest tree that leans, which is the one that creaks. */
  leaner?: Leaner | null;
  /** The trees at each of EARSHOT. Left out, they are guessed from the habitat. */
  stands?: readonly Stand[];
}

/** Trees heard from one of the places round the listener. */
export interface Stand extends Leafage {
  /** −1 to the listener's left … 1 to the right. */
  side: number;
  /** The gust passing over them, as in AmbienceState. */
  gust: number;
}

/** Places round the listener whose trees are heard apart (m east and south), so that a gust can be followed across a wood. */
export const EARSHOT: ReadonlyArray<readonly [dx: number, dz: number]> = [[0, 0], [34, 0], [0, 34], [-34, 0], [0, -34]];

export interface Leaner {
  /** Metres away. */
  distance: number;
  /** −1 to the listener's left … 1 to the right. */
  side: number;
  dbhCm: number;
}

/** What the wind has to play on in each habitat, 0–1. */
interface Voicing {
  leaves: number;
  needles: number;
  open: number;
  /** Trunks that split in hard frost. */
  trunks: number;
  /** Daytime grasshoppers and bees; night crickets. */
  insects: number;
}

const HABITAT: Readonly<Record<HabitatId, Voicing>> = {
  stream: { leaves: 0.6, needles: 0.25, open: 0.1, trunks: 0.3, insects: 0.4 },
  alder_bank: { leaves: 0.8, needles: 0.05, open: 0.15, trunks: 0.1, insects: 0.6 },
  meadow: { leaves: 0.3, needles: 0, open: 0.45, trunks: 0, insects: 1 },
  old_field: { leaves: 0.35, needles: 0.15, open: 0.4, trunks: 0.05, insects: 1 },
  hardwood: { leaves: 1, needles: 0.05, open: 0, trunks: 0.8, insects: 0.3 },
  rich_cove: { leaves: 0.8, needles: 0, open: 0, trunks: 0.6, insects: 0.3 },
  hemlock_ravine: { leaves: 0.12, needles: 0.9, open: 0, trunks: 1, insects: 0.15 },
  oak_ridge: { leaves: 0.95, needles: 0.2, open: 0.25, trunks: 0.6, insects: 0.5 },
  spruce_fir: { leaves: 0.05, needles: 1, open: 0.1, trunks: 1, insects: 0.1 },
  krummholz: { leaves: 0, needles: 0.6, open: 0.75, trunks: 0.1, insects: 0.05 },
  alpine: { leaves: 0, needles: 0, open: 1, trunks: 0, insects: 0.03 },
  bog: { leaves: 0.15, needles: 0.45, open: 0.35, trunks: 0.15, insects: 0.7 },
  beaver_pond: { leaves: 0.4, needles: 0.2, open: 0.35, trunks: 0.2, insects: 0.8 },
  vernal_pool: { leaves: 0.8, needles: 0.05, open: 0, trunks: 0.5, insects: 0.5 },
};

const LEAFINESS: Readonly<Record<Exclude<Season, 'winter'>, number>> = { spring: 0.55, summer: 1, autumn: 0.8 };
const WARMTH: Readonly<Record<Season, number>> = { spring: 0.3, summer: 0.9, autumn: 0.45, winter: 0 };
const DRONE: Readonly<Record<Season, number>> = { spring: 0.12, summer: 1, autumn: 0.45, winter: 0 };
const CRICKET: Readonly<Record<Season, number>> = { spring: 0, summer: 1, autumn: 0.65, winter: 0 };
const DAY_INSECTS: Readonly<Record<DayPart, number>> = { dawn: 0.15, day: 1, dusk: 0.35, night: 0 };
const NIGHT_INSECTS: Readonly<Record<DayPart, number>> = { dawn: 0.3, day: 0.05, dusk: 0.8, night: 1 };
const PEEPING: Readonly<Record<DayPart, number>> = { dawn: 0.35, day: 0.05, dusk: 0.8, night: 1 };

const VOICINGS = Object.keys(HABITAT.stream) as Array<keyof Voicing>;

/** Seconds between parameter updates; gains glide between them. */
const TICK = 0.12;
/** Loudness of a creak right beside the listener, and of leaves overall: both lie under the birds. */
const CREAK_LEVEL = 0.8;
const LEAF_LEVEL = 1.6;
const NEEDLE_LEVEL = 0.1;
/** Turns wind and gust into the leaves' own scale, calm to gale. */
const LEAF_WIND = 0.24;
/** Loudness of the trees overhead and of those farther off, and how much (Hz) distance dulls each. */
const OVERHEAD = [0.75, 15000] as const;
const AROUND = [0.42, 6000] as const;

/** A looping sound with a filter and a level that glides instead of jumping. Silent until its loop is ready. */
class Bed {
  readonly filter: BiquadFilterNode;
  private readonly ctx: BaseAudioContext;
  private readonly gain: GainNode;
  private readonly panner: StereoPannerNode | null = null;
  private source: AudioBufferSourceNode | null = null;
  private level = 0;

  constructor(ctx: BaseAudioContext, output: AudioNode, type: BiquadFilterType, hz: number, q: number, pan?: number) {
    this.ctx = ctx;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = type;
    this.filter.frequency.value = hz;
    this.filter.Q.value = q;
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.filter.connect(this.gain);
    if (pan !== undefined) {
      this.panner = ctx.createStereoPanner();
      this.panner.pan.value = pan;
      this.gain.connect(this.panner).connect(output);
    } else this.gain.connect(output);
  }

  load(buffer: AudioBuffer): void {
    this.source?.stop();
    this.source?.disconnect();
    this.source = this.ctx.createBufferSource();
    this.source.buffer = buffer;
    this.source.loop = true;
    this.source.connect(this.filter);
    this.source.start(0, Math.random() * buffer.duration);
  }

  /** Plays the loop faster or slower. */
  hurry(rate: number, seconds: number): void {
    this.source?.playbackRate.setTargetAtTime(rate, this.ctx.currentTime, seconds);
  }

  /** Glides to a level over about three times `seconds`. */
  to(level: number, seconds: number): void {
    const target = level < 0.0004 ? 0 : level;
    if (Math.abs(target - this.level) < 0.00005) return;
    this.level = target;
    this.gain.gain.setTargetAtTime(target, this.ctx.currentTime, seconds);
  }

  turn(side: number, seconds: number): void {
    this.panner?.pan.setTargetAtTime(side, this.ctx.currentTime, seconds);
  }

  tune(hz: number, seconds: number): void {
    this.filter.frequency.setTargetAtTime(hz, this.ctx.currentTime, seconds);
  }
}

/**
 * The air of each habitat: what the wind plays on, insects, distant frogs, a pond's edge, trunks and drips.
 * Runs beside Soundscape, which owns running water, rain, thunder, fire and footsteps.
 */
export class Ambience {
  private readonly ctx: BaseAudioContext;
  private readonly out: GainNode;
  private readonly damp: BiquadFilterNode;
  /** A few leaves and a whole crown, at each place in EARSHOT. */
  private readonly leaves: ReadonlyArray<readonly [few: Bed, many: Bed]>;
  private readonly leafLoops: Partial<Record<LeafKind, readonly [few: AudioBuffer, many: AudioBuffer]>> = {};
  private hanging: LeafKind | null = null;
  private readonly needlesL: Bed;
  private readonly needlesR: Bed;
  private readonly open: Bed;
  private readonly moan: Bed;
  private readonly drone: Bed;
  private readonly crickets: Bed;
  private readonly peepers: Bed;
  private readonly pond: Bed;
  private readonly creaks: Record<'heavy' | 'slight', AudioBuffer[]> = { heavy: [], slight: [] };
  /** The pan of the creak now sounding, which follows the listener's head. */
  private creakPan: StereoPannerNode | null = null;
  private readonly drips: AudioBuffer[] = [];
  private readonly cracks: AudioBuffer[] = [];
  private readonly making: Array<[Making, (buffer: AudioBuffer) => void]> = [];
  /** The habitat being heard: a blend that follows the walker from one place into the next. */
  private readonly around: Voicing = { leaves: 0, needles: 0, open: 0, trunks: 0, insects: 0 };
  private arrived = false;
  private sinceTick = TICK;
  private gustL = 0.3;
  private gustR = 0.3;
  private gustTarget = 0.4;
  private gustTimer = 0;
  private wetness = 0;
  private creakTimer = 12;
  private dripTimer = 1;
  private crackTimer = 40;
  private readonly chirps: AudioBuffer[] = [];
  private chirpTimer = 0;
  private chorus = 0;

  constructor(ctx: BaseAudioContext, output: AudioNode) {
    this.ctx = ctx;
    this.out = limiter(ctx, output);
    this.damp = ctx.createBiquadFilter();
    this.damp.type = 'lowpass';
    this.damp.frequency.value = 16000;
    this.damp.Q.value = 0;
    this.damp.connect(this.out);

    this.leaves = EARSHOT.map((_, i) => {
      const bed = () => new Bed(ctx, this.damp, 'lowpass', (i ? AROUND : OVERHEAD)[1], 0, 0);
      return [bed(), bed()];
    });
    this.needlesL = new Bed(ctx, this.damp, 'bandpass', 560, 0.55, -0.5);
    this.needlesR = new Bed(ctx, this.damp, 'bandpass', 640, 0.55, 0.5);
    this.open = new Bed(ctx, this.damp, 'lowpass', 260, 0.3);
    this.moan = new Bed(ctx, this.damp, 'bandpass', 480, 9);
    this.drone = new Bed(ctx, this.damp, 'highpass', 90, 0);
    this.crickets = new Bed(ctx, this.damp, 'highpass', 900, 0);
    this.peepers = new Bed(ctx, this.damp, 'lowpass', 9000, 0);
    this.pond = new Bed(ctx, this.damp, 'lowpass', 1500, 0);

    const make = (making: Making, ...beds: Bed[]) => this.making.push([making, (buffer) => beds.forEach((b) => b.load(buffer))]);
    make(noiseLoop(ctx, 8, 0.8), this.needlesL, this.needlesR);
    make(noiseLoop(ctx, 7), this.open, this.moan);
    make(loopBuffer(ctx, pondEdge(), 13, 6), this.pond);
    make(loopBuffer(ctx, peeperChorus(), 11, 5), this.peepers);
    make(loopBuffer(ctx, nightCrickets(), 12, 4), this.crickets);
    make(loopBuffer(ctx, summerField(), 14, 3), this.drone);
    for (let i = 0; i < 4; i++) this.making.push([single(ctx, drip(i), 30 + i), (buffer) => this.drips.push(buffer)]);
    for (const kind of ['heavy', 'slight'] as const) CREAKS[kind].forEach((shape) => this.making.push([creakBuffer(ctx, shape), (buffer) => this.creaks[kind].push(buffer)]));
    this.making.push([single(ctx, frostCrack(), 40), (buffer) => this.cracks.push(buffer)]);
    this.making.push([single(ctx, treeCrickets(), 41), (buffer) => this.chirps.push(buffer)]);
    this.prepare('startRendering' in ctx ? Infinity : SLICE);
    makeLoops(ctx, ['green', 'brown'], (kind, [few, many]) => (this.leafLoops[kind as LeafKind] = [few, many]));
  }

  /** Works through the waiting loops a few milliseconds at a time. */
  private prepare(budget: number): void {
    const until = performance.now() + budget;
    while (this.making.length) {
      const [making, done] = this.making[0];
      const step = making.next();
      if (step.done) {
        done(step.value);
        this.making.shift();
      }
      if (performance.now() > until) break;
    }
    if (this.making.length) setTimeout(() => this.prepare(budget), 12);
  }

  update(p: AmbienceState): void {
    const dt = Math.min(0.25, p.dt);
    this.gustTimer -= dt;
    if (this.gustTimer <= 0) {
      this.gustTimer = 1.5 + Math.random() * 5;
      this.gustTarget = Math.random();
    }
    if (p.gust !== undefined) this.gustTarget = Math.min(1, Math.max(0, (p.gust - 0.2) / 1.1));
    // The two ears hear the same gust arrive a moment apart, so it seems to cross the wood.
    this.gustL += (this.gustTarget - this.gustL) * Math.min(1, dt * 0.9);
    this.gustR += (this.gustL - this.gustR) * Math.min(1, dt * 1.6);
    const raining = p.storm > 0.05;
    this.wetness = Math.min(1, Math.max(0, this.wetness + (raining ? dt / 12 : -dt / 100)));
    const blend = this.arrived ? 1 - Math.exp(-dt / 1.8) : 1;
    this.arrived = true;
    const target = HABITAT[p.habitat];
    for (const key of VOICINGS) this.around[key] += (target[key] - this.around[key]) * blend;
    this.events(p, dt);

    this.sinceTick += dt;
    if (this.sinceTick < TICK) return;
    this.sinceTick = 0;
    this.mix(p);
  }

  private mix(p: AmbienceState): void {
    const v = this.around;
    const force = Math.pow(Math.max(0, p.wind) / 1.8, 1.35) * (0.75 + 0.6 * p.elevation);
    const gl = force * (0.22 + 0.78 * this.gustL);
    const gr = force * (0.22 + 0.78 * this.gustR);
    const cover = 0.25 + 0.75 * p.canopy;
    // Snow drinks up the high notes and most of the rest.
    const quiet = 1 - 0.6 * p.snow;
    // Beside a stream or falls, leave the room to Soundscape's water.
    const aside = 1 - 0.35 * Math.exp(-Math.max(0, p.waterDistance) / 10);
    const wind = quiet * aside;
    this.damp.frequency.setTargetAtTime(16000 - 11500 * p.snow, this.ctx.currentTime, 1.5);

    this.rustle(p, cover, wind);

    const needle = NEEDLE_LEVEL * v.needles * cover * wind;
    // Even a windless winter wood breathes a little.
    const still = 0.012 * p.snow * (1 - 0.7 * p.elevation);
    this.needlesL.to(needle * (0.05 + gl) + still, 0.8);
    this.needlesR.to(needle * (0.05 + gr) + still, 0.8);
    this.needlesL.tune(380 + 420 * this.gustL * Math.min(1.5, force), 0.9);
    this.needlesR.tune(430 + 420 * this.gustR * Math.min(1.5, force), 0.9);

    const bare = v.open * wind;
    this.open.to(0.2 * bare * gl, 0.7);
    this.open.tune(170 + 260 * this.gustL * Math.min(1.6, force), 0.7);
    // Rock and wire start to moan only once it really blows.
    this.moan.to(0.3 * bare * p.elevation * Math.max(0, gl - 0.45), 0.9);
    this.moan.tune(330 + 330 * this.gustR, 1.1);

    const warm = Math.max(0, WARMTH[p.season] - 0.35 * p.elevation - (p.dayPart === 'night' ? 0.1 : 0));
    const life = (0.4 + 0.6 * p.health) * (1 - 0.85 * p.storm) * (1 - p.snow) * (1 - 0.8 * p.elevation) * (1 - 0.6 * this.wetness) * v.insects;
    this.drone.to(0.32 * life * DRONE[p.season] * DAY_INSECTS[p.dayPart], 2.5);
    this.crickets.to(0.42 * life * CRICKET[p.season] * NIGHT_INSECTS[p.dayPart], 2.5);
    // Field crickets, too, chirp slower and a little lower in the cold.
    this.crickets.hurry(Math.min(1.12, Math.max(0.7, 0.76 + 0.3 * (p.tempC === undefined ? warm : (p.tempC - 10) / 15))), 3);
    this.chorus = this.chirps.length ? 0.3 * life * CRICKET[p.season] * NIGHT_INSECTS[p.dayPart] * cover : 0;

    const pond = Math.max(0, p.pondDistance);
    const chorus = p.season === 'spring' ? PEEPING[p.dayPart] * (0.3 + 0.7 * p.health) * (1 - p.snow) : 0;
    this.peepers.to(0.34 * chorus * Math.exp(-pond / 65), 2);
    this.peepers.tune(2600 + 7000 * Math.exp(-pond / 50), 1);
    const water = p.season === 'winter' ? 0 : Math.exp(-pond / 9);
    this.pond.to(water * (0.16 + 0.2 * Math.min(1.5, gl)), 0.8);
  }

  /** Leaves overhead and all round, each place stirred by the gust that is passing over it. */
  private rustle(p: AmbienceState, cover: number, wind: number): void {
    // Beech and oak keep some dead leaves all winter, so hardwoods are never quite silent.
    const kind: LeafKind = p.season === 'winter' || p.season === 'autumn' ? 'brown' : 'green';
    const loops = this.leafLoops[kind];
    if (loops && this.hanging !== kind) {
      this.hanging = kind;
      for (const beds of this.leaves) beds.forEach((bed, i) => bed.load(loops[i]));
    }
    this.leaves.forEach(([few, many], i) => {
      const guess = this.around.leaves * cover;
      const at = p.stands?.[i] ?? { broad: guess, clinging: guess * 0.3, side: [0, 0.9, 0.3, -0.9, -0.3][i], gust: 0.2 + 1.1 * (i === 3 ? this.gustL : this.gustR) };
      const level = LEAF_LEVEL * (i ? AROUND : OVERHEAD)[0] * (p.season === 'winter' ? 0.6 * at.clinging : at.broad * LEAFINESS[p.season]) * wind;
      const mix = leafMix(p.wind * at.gust * LEAF_WIND);
      few.to(level * mix[0], 0.35);
      many.to(level * mix[1], 0.35);
      few.turn(at.side * 0.9, 0.1);
      many.turn(at.side * 0.9, 0.1);
    });
  }

  private events(p: AmbienceState, dt: number): void {
    const v = this.around;
    // Snowy tree crickets sing all together, at a rate fixed by the warmth of the air: count them and you have it.
    const rate = cricketChirps(p.tempC ?? 20);
    this.chirpTimer -= dt;
    if (rate > 0 && this.chorus > 0.004 && this.chirpTimer <= 0) {
      this.chirpTimer = Math.max(-0.05, this.chirpTimer) + 60 / rate;
      this.strike(this.chirps, this.chorus, 0.86 + 0.007 * (p.tempC ?? 20));
    } else if (this.chirpTimer <= 0) this.chirpTimer = 0;
    // Leaning trunks work against their neighbours, but only when it really blows.
    const { leaner } = p;
    if (leaner) {
      this.creakPan?.pan.setTargetAtTime(leaner.side * 0.9, this.ctx.currentTime, 0.06);
      this.creakTimer -= dt * Math.max(0, p.wind * (0.6 + 0.8 * this.gustL) - 1.1);
      if (this.creakTimer <= 0) {
        this.creakTimer = 14 + Math.random() * 26;
        const near = 1 / (1 + (leaner.distance / 15) ** 1.3);
        const pan = this.strike(this.creaks[creaksFor(leaner.dbhCm)], CREAK_LEVEL * near * (0.7 + 0.5 * Math.random()), 0.94 + 0.12 * Math.random(), leaner.side * 0.9);
        if (pan) this.creakPan = pan;
      }
    }
    // Leaves go on dripping for a minute or two after the rain has stopped.
    this.dripTimer -= dt * this.wetness * p.canopy * (1 - 0.8 * p.storm) * 7;
    if (this.dripTimer <= 0) {
      this.dripTimer = 0.2 + Math.random() * 1.6;
      this.strike(this.drips, 0.04 + 0.16 * Math.random() ** 2, 0.7 + Math.random() * 0.7);
    }
    // On the coldest nights a trunk splits now and then.
    if (p.season === 'winter' && p.dayPart === 'night') {
      this.crackTimer -= dt * v.trunks * p.canopy;
      if (this.crackTimer <= 0) {
        this.crackTimer = 50 + Math.random() * 90;
        this.strike(this.cracks, 0.12 + 0.1 * Math.random(), 0.8 + Math.random() * 0.4);
      }
    }
  }

  private strike(from: readonly AudioBuffer[], level: number, rate: number, side = Math.random() * 1.6 - 0.8): StereoPannerNode | null {
    if (!from.length) return null;
    const source = this.ctx.createBufferSource();
    source.buffer = from[Math.floor(Math.random() * from.length)];
    source.playbackRate.value = rate;
    const gain = this.ctx.createGain();
    gain.gain.value = level;
    const pan = this.ctx.createStereoPanner();
    pan.pan.value = side;
    source.connect(gain).connect(pan).connect(this.damp);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
      pan.disconnect();
      if (this.creakPan === pan) this.creakPan = null;
    };
    source.start();
    return pan;
  }
}

/** Seamless stereo noise: smooth air. */
function* noiseLoop(ctx: BaseAudioContext, seconds: number, softness = 0): Making {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * seconds);
  const blend = Math.floor(rate * 0.5);
  const buffer = ctx.createBuffer(2, length, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let soft = 0;
    for (let i = 0; i < length + blend; i++) {
      if (i % 48000 === 0) yield;
      const w = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099046;
      b1 = 0.963 * b1 + w * 0.2965164;
      b2 = 0.57 * b2 + w * 1.0526913;
      const s = (b0 + b1 + b2 + w * 0.1848) * 0.2;
      soft = soft * softness + s * (1 - softness);
      if (i < length) data[i] = soft;
      else {
        // Fade the overrun into the beginning so the loop has no seam.
        const u = (i - length) / blend;
        data[i - length] = data[i - length] * Math.sqrt(u) + soft * Math.sqrt(1 - u);
      }
    }
  }
  return buffer;
}

function* single(ctx: BaseAudioContext, notes: readonly Note[], seed: number): Making {
  yield;
  return noteBuffer(ctx, notes, seed);
}

function* creakBuffer(ctx: BaseAudioContext, shape: Parameters<typeof creakSteps>[1]): Making {
  const [left, right] = yield* creakSteps(ctx.sampleRate, shape);
  const buffer = ctx.createBuffer(2, left.length, ctx.sampleRate);
  buffer.copyToChannel(left, 0);
  buffer.copyToChannel(right, 1);
  return buffer;
}

function peeperChorus(): Note[] {
  const s = new Take(seededRng(11));
  for (let frog = 0; frog < 34; frog++) {
    // A few near voices and many far ones, each on its own pitch and beat: sleigh bells.
    const a = frog < 4 ? s.n(0.16, 0.24) : s.n(0.03, 0.09);
    const f = s.n(2650, 3180);
    const pan = s.n(-0.9, 0.9);
    const calls = s.i(8, 12);
    s.at = s.n(0, 11);
    for (let i = 0; i < calls; i++) {
      s.add({ d: s.n(0.11, 0.15), f: [f * 0.94, f, f * 1.05], a, amp: [0.6, 1, 0.8], attack: 0.02, release: 0.04, pan }, s.n(-0.02, 0.02));
      s.rest(11 / calls);
    }
  }
  return s.notes.map((n) => ({ ...n, t: Math.max(0, n.t) }));
}

function nightCrickets(): Note[] {
  const s = new Take(seededRng(12));
  // Fall field crickets: chirps of three or four pulses.
  for (let k = 0; k < 5; k++) {
    const f = s.n(4350, 4900);
    const a = k ? s.n(0.05, 0.12) : 0.2;
    const pan = s.n(-0.9, 0.9);
    const chirps = s.i(17, 24);
    for (let i = 0; i < chirps; i++) {
      s.at = ((i + s.n(0, 0.15)) * 12) / chirps + k * 0.13;
      for (let pulse = 0; pulse < 3; pulse++) s.put({ d: 0.021, f: [f * 1.01, f * 0.985], a: a * (0.7 + 0.15 * pulse), attack: 0.005, release: 0.01, pan }, 0.014);
    }
  }
  // Ground crickets: a thin continuous trill, laid end over end.
  for (const [f, pan, a, rate] of [[6100, -0.7, 0.022, 24], [6450, 0.7, 0.018, 27]]) {
    for (s.at = 0; s.at < 12; s.rest(1)) s.add({ d: 1.25, f, a, am: [rate, 0.8], attack: 0.25, release: 0.25, pan });
  }
  // A bush katydid now and then: a few dry ticks.
  for (let k = 0; k < 3; k++) {
    s.at = s.n(0, 10);
    const pan = s.n(-0.8, 0.8);
    for (let i = s.i(3, 6); i > 0; i--) s.put({ d: 0.02, f: 7200, a: 0.12, noise: 0.9, q: 3, attack: 0.002, decay: 0.006, pan }, 0.16);
  }
  return s.notes;
}

function summerField(): Note[] {
  const s = new Take(seededRng(13));
  // Meadow katydids and grasshoppers: soft whirring washes, tick-tick-buzzzz.
  for (let k = 0; k < 11; k++) {
    s.at = s.n(0, 13);
    const pan = s.n(-0.9, 0.9);
    const f = s.n(6200, 8200);
    const a = s.n(0.1, 0.26);
    for (let i = s.i(2, 4); i > 0; i--) s.put({ d: 0.02, f, a: a * 0.8, noise: 1, q: 2, attack: 0.002, decay: 0.006, pan }, s.n(0.09, 0.14));
    s.put({ d: s.n(1.2, 3), f, a, amp: [0.3, 1, 1, 0.9, 0.2], noise: 1, q: 2.2, am: [s.n(34, 56), 0.65], attack: 0.5, release: 0.9, pan });
  }
  // One dog-day cicada far off, swelling and dying.
  s.at = 3;
  s.add({ d: 9, f: [5900, 6100, 6150, 6000], a: 0.05, amp: [0.1, 0.7, 1, 0.9, 0], noise: 0.55, q: 9, am: [94, 0.6], attack: 1.5, release: 1.5, pan: 0.35 });
  // Bees going by.
  for (let k = 0; k < 4; k++) {
    s.at = (k * 14) / 4 + s.n(0, 2);
    const f = s.n(165, 225);
    s.add({ d: s.n(1.4, 2.8), f: [f * 1.04, f * 1.05, f * 0.97, f * 0.95], a: s.n(0.05, 0.13), amp: [0, 0.4, 1, 0.4, 0], h: [1, 0.7, 0.5, 0.35, 0.2, 0.12], fm: [5, 0.012], rough: 0.08, attack: 0.3, release: 0.4, pan: s.n(-0.8, 0.8) });
  }
  return s.notes;
}

function pondEdge(): Note[] {
  const s = new Take(seededRng(14));
  let side = -0.4;
  for (let k = 0; k < 10; k++) {
    s.at = k * 1.3 + s.n(0, 0.9);
    side = -side * s.n(0.6, 1.3);
    const f = s.n(260, 400);
    s.add({ d: s.n(0.8, 1.5), f: [f, f * 1.7, f * 1.1, f * 0.8], a: s.n(0.25, 0.6), amp: [0, 0.6, 1, 0.45, 0.15, 0], noise: 1, q: 1.7, attack: 0.2, release: 0.4, pan: side });
    for (let i = s.i(0, 3); i > 0; i--) {
      const b = s.n(380, 800);
      s.add({ d: 0.06, f: [b, b * 1.5], a: s.n(0.08, 0.26), attack: 0.005, decay: 0.022, pan: side }, s.n(0.15, 0.7));
    }
  }
  return s.notes;
}

function drip(kind: number): Note[] {
  const f = [820, 1050, 1320, 700][kind];
  return [
    { t: 0, d: 0.012, f: 2600, a: 0.5, noise: 1, q: 1, attack: 0.001, decay: 0.003 },
    { t: 0.006, d: 0.08, f: [f, f * 1.35, f * 1.6], a: 0.8, attack: 0.002, decay: 0.016 },
  ];
}

/** One chirp of all the snowy tree crickets within earshot, soft and low, near enough together to sound as one. */
function treeCrickets(): Note[] {
  return [[2700, -0.5, 0.5, 0], [2760, 0.6, 0.4, 0.012], [2650, 0.1, 0.3, 0.026]].map(([f, pan, a, t]) => ({ t, d: 0.2, f, a, amp: [0.4, 1, 1, 0.3], am: [38, 0.9] as [number, number], attack: 0.03, release: 0.05, pan }));
}

function frostCrack(): Note[] {
  return [
    { t: 0, d: 0.03, f: 1900, a: 0.8, noise: 1, q: 0.8, attack: 0.001, decay: 0.005 },
    { t: 0, d: 0.12, f: 520, a: 0.6, attack: 0.001, decay: 0.022 },
    { t: 0, d: 0.16, f: 230, a: 0.6, attack: 0.001, decay: 0.035 },
  ];
}
