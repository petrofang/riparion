import type { GrownTree } from './Forest';

/** What the trees round a place give the wind to play on, each 0–1. */
export interface Leafage {
  /** Broadleaf crowns. */
  broad: number;
  /** Crowns that keep their dead leaves all winter. */
  clinging: number;
}

const NEEDLED = new Set(['eastern_hemlock', 'eastern_white_pine', 'red_spruce', 'balsam_fir', 'black_spruce', 'tamarack']);
const CLINGING = new Set(['american_beech', 'northern_red_oak', 'white_oak']);
/** Crowns of this many full-grown trees fill the ears. */
const FULL = 2.5;

export function leafageOf(trees: readonly Pick<GrownTree, 'id' | 'dbhCm'>[]): Leafage {
  let all = 0;
  let broad = 0;
  let clinging = 0;
  for (const t of trees) {
    const crown = Math.min(1, t.dbhCm / 30);
    all += crown;
    if (NEEDLED.has(t.id)) continue;
    broad += crown;
    if (CLINGING.has(t.id)) clinging += crown;
  }
  // Among conifers a few birches are only a small part of what is heard.
  const each = 1 / Math.max(FULL, all);
  return { broad: broad * each, clinging: clinging * each };
}
