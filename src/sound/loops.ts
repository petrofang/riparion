import { LAYERS, layerSamples, type Layer } from './Brook';
import { leafSamples, type LeafKind } from './Leaves';

export type LoopId = Layer | LeafKind;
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

/** One loop for a layer of the brook; a few leaves and a whole crown for a kind of leaf. */
export function samplesOf(id: LoopId, rate: number): Ears[] {
  return id in LAYERS ? [layerSamples(rate, id as Layer)] : leafSamples(rate, id as LeafKind);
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
