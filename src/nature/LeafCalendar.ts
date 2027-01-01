/**
 * When the leaves come and go, and how that moves on the mountain: spring climbs it, autumn walks down. Pure functions.
 * Year phase runs from 0 on the first day of spring; a sixtieth is a game day, or about six real ones.
 */
import { clamp01 } from './noise';

/** Compressed heights (m) of the valley floor and of the highest leafy trees. */
export const LEAF_FLOOR = 8;
export const LEAF_TOP = 185;
/** How much later leaves open at the top, and how much sooner they turn. */
const SPRING_LAG = 0.045;
const AUTUMN_LEAD = 0.04;

/**
 * Days later (+) or sooner (−) than sugar maple that each tree colours, from the yearly means at Harvard Forest since
 * 1991 (HF003; .research/params/phenology.json). Trees not watched there keep sugar maple's time.
 */
export const AUTUMN_DAYS: Readonly<Record<string, number>> = {
  red_maple: -9, white_ash: -8, yellow_birch: -7, paper_birch: -4, black_birch: -2, white_oak: 0, american_chestnut: 4, northern_red_oak: 10, american_beech: 11,
};

export interface LeafState {
  /** 0 fresh green – 1 deep summer green. */
  summer: number;
  /** 0 green – 1 every leaf turned. */
  turned: number;
  /** 0 autumn colour – 1 dry brown. */
  dry: number;
  /** Share of leaves on the tree. */
  amount: number;
}

/** @param up 0 on the valley floor – 1 at the top of the hardwoods; @param held share of leaves that hang on, dead, all winter; @param later days by which its autumn lags */
export function leavesAt(yearPhase: number, up = 0, held = 0, later = 0): LeafState {
  const p = ((yearPhase % 1) + 1) % 1;
  const ramp = (a: number, b: number, shift: number) => clamp01((p - a - shift) / (b - a));
  const spring = SPRING_LAG * up;
  const autumn = later / 365 - AUTUMN_LEAD * up;
  // The first of May to the end of it: bare, then a green mist, then shade.
  const open = ramp(0.112, 0.2, spring);
  // Last year's leaves are pushed off by the new buds.
  if (p < 0.112 + spring) return { summer: 0, turned: 1, dry: 1, amount: held * (1 - ramp(0.06, 0.112, spring)) };
  return {
    summer: ramp(0.04, 0.3, spring),
    turned: ramp(0.5, 0.578, autumn),
    dry: ramp(0.6, 0.69, autumn),
    amount: p < 0.5 ? open : 1 - (1 - held) * ramp(0.583, 0.68, autumn),
  };
}
