/**
 * Trees just past the edge of the walkable land, where the summits look down on them from a few hundred metres. They follow
 * what the grown forest does at each height inside the edge, and thin out into the country that is only drawn from afar.
 * Nobody can reach them, so they have no history.
 */
import { canopyLeft } from './Country';
import type { PlannedTree } from './ForestPlan';
import { EAST_LAND } from './EastFork';
import { LAND_HALF, onLand, type Land } from './Land';
import { hash2, lerp, smoothstep } from './noise';

/** Spacing (m) of one tree, about what the grown forest carries. */
const CELL = 11.5;
/** How far (m) past the edge any stand. */
const DEPTH = 380;

/** Species and their shares by height (m), counted from the grown forest north of z = -700, and how tall they stand there. */
const ZONES: ReadonlyArray<{ below: number; scale: number; mix: ReadonlyArray<readonly [string, number]> }> = [
  { below: 92, scale: 0.9, mix: [['sugar_maple', 0.6], ['american_beech', 0.2], ['yellow_birch', 0.12], ['eastern_hemlock', 0.08]] },
  { below: 118, scale: 0.86, mix: [['yellow_birch', 0.33], ['red_spruce', 0.32], ['balsam_fir', 0.15], ['american_beech', 0.11], ['sugar_maple', 0.09]] },
  { below: 150, scale: 0.75, mix: [['red_spruce', 0.62], ['balsam_fir', 0.2], ['yellow_birch', 0.11], ['paper_birch', 0.07]] },
  { below: 182, scale: 0.62, mix: [['red_spruce', 0.66], ['balsam_fir', 0.28], ['paper_birch', 0.06]] },
  { below: 208, scale: 0.36, mix: [['balsam_fir', 0.68], ['red_spruce', 0.22], ['black_spruce', 0.1]] },
];

export function edgeWoods(land: Land): PlannedTree[] {
  const out: PlannedTree[] = [];
  const [fromX, fromZ] = [-LAND_HALF - DEPTH, EAST_LAND.z0 - DEPTH];
  const [w, d] = [Math.ceil((EAST_LAND.x1 + DEPTH - fromX) / CELL), Math.ceil((LAND_HALF - fromZ) / CELL)];
  for (let j = 0; j < d; j++) {
    for (let i = 0; i < w; i++) {
      const x = fromX + (i + 0.1 + hash2(i + 3.7, j + 91) * 0.8) * CELL;
      const z = fromZ + (j + 0.1 + hash2(i + 57, j + 11.3) * 0.8) * CELL;
      if (onLand(x, z, -1) || hash2(i + 19, j + 43) > 1 - canopyLeft(x, z)) continue;
      const y = land.height(x, z);
      const zone = ZONES.find((q) => y + (hash2(i + 5, j + 7) - 0.5) * 18 < q.below);
      if (!zone) continue;
      let roll = hash2(i + 29, j + 31);
      const id = zone.mix.find(([, share]) => (roll -= share) < 0)?.[0] ?? zone.mix[0][0];
      out.push({ id, x, y, z, scale: zone.scale * lerp(0.72, 1.2, smoothstep(0, 1, hash2(i + 71, j + 13))), seed: Math.floor(hash2(i + 101, j + 103) * 1e6) });
    }
  }
  return out;
}
