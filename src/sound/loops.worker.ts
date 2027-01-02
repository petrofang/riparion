import { samplesOf, type LoopMade, type LoopOrder } from './loops';

const post = postMessage as (message: LoopMade, transfer: Transferable[]) => void;

onmessage = ({ data }: MessageEvent<LoopOrder>) => {
  for (const id of data.ids) {
    const loops = samplesOf(id, data.rate);
    post({ id, loops }, loops.flatMap((ears) => ears.map((d) => d.buffer)));
  }
};
