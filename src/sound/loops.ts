import { LAYERS, layerSamples, type Layer } from './Brook';
import { FALLS_LAYERS, fallsSamples, type FallsLayer } from './Falls';
import { leafSamples, type LeafKind } from './Leaves';
import { farRain, RAIN_SURFACES, rainSamples, type RainSurface } from './Rain';

export type LoopId = Layer | LeafKind | FallsLayer | RainSurface | 'farRain';
/** Left and right samples of one loop. */
export type Ears = [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>];
export interface LoopOrder {
  rate: number;
  ids: readonly LoopId[];
}
export interface LoopMade {
  id: LoopId;
  loops: Ears[];
}

/** One loop for a layer of water; a few and a great many for leaves and for raindrops. */
export function samplesOf(id: LoopId, rate: number): Ears[] {
  if (id === 'farRain') return [farRain(rate)];
  if (id in LAYERS) return [layerSamples(rate, id as Layer)];
  if ((FALLS_LAYERS as string[]).includes(id)) return [fallsSamples(rate, id as FallsLayer)];
  if ((RAIN_SURFACES as string[]).includes(id)) return rainSamples(rate, id as RainSurface);
  return leafSamples(rate, id as LeafKind);
}

/** Makes loops on a thread of their own, as they take seconds and the game must go on being drawn. Offline they are made at once. */
export function makeLoops(ctx: BaseAudioContext, ids: readonly LoopId[], done: (id: LoopId, buffers: AudioBuffer[]) => void): void {
  const hand = ({ id, loops }: LoopMade) => done(id, loops.map((sound) => {
    const buffer = ctx.createBuffer(2, sound[0].length, ctx.sampleRate);
    sound.forEach((d, c) => buffer.copyToChannel(d, c));
    return buffer;
  }));
  if ('startRendering' in ctx) {
    for (const id of ids) hand({ id, loops: samplesOf(id, ctx.sampleRate) });
    return;
  }
  const worker = new Worker(new URL('./loops.worker.ts', import.meta.url), { type: 'module' });
  let left = ids.length;
  worker.onmessage = (e: MessageEvent<LoopMade>) => {
    hand(e.data);
    if (--left === 0) worker.terminate();
  };
  worker.postMessage({ rate: ctx.sampleRate, ids } satisfies LoopOrder);
}
