/**
 * Joins a newly grown forest to one that is already known, tree by tree. Where the ground is as it was, every tree the player
 * may have met, measured or cored stays; the new growth is used only where the land has risen.
 */
import type { PackedForest, PackedTree, ForestSource } from './ForestFile';
import { liftAt } from './Country';
import { hash2 } from './noise';
import { STAND_SPECIES } from './StandSpecies';

/** Ground that rose by less than this (m) keeps its trees. */
export const SAME_GROUND = 6;
/** Stems closer than this (m) along the join cannot both stand. */
const ELBOW = 1.6;

export const risen = (at: { x: number; z: number }): boolean => liftAt(at.x, at.z) >= SAME_GROUND;

/** @param limit most trees in all; the stunted thickets of the heights are thinned to fit */
export function graft(known: PackedForest, grown: PackedForest, limit: number): ForestSource {
  const kept = known.trees.filter((t) => !risen(t));
  const near = new Set(kept.flatMap((t) => (liftAt(t.x, t.z) > SAME_GROUND - 3 ? [t] : [])));
  let fresh = grown.trees.filter((t) => risen(t) && ![...near].some((o) => Math.hypot(o.x - t.x, o.z - t.z) < ELBOW));
  const room = limit - kept.length;
  if (fresh.length > room) {
    const low = (t: PackedTree) => t.scale * STAND_SPECIES[t.species].matureHeight < 6;
    const lots = fresh.filter(low).sort((a, b) => hash2(a.x, a.z) - hash2(b.x, b.z));
    const out = new Set(lots.slice(0, fresh.length - room));
    fresh = fresh.filter((t) => !out.has(t));
  }
  // The two forests number their sprout clumps each from one.
  const last = Math.max(0, ...kept.map((t) => t.sprout));
  const tall = <T extends { species: number; scale: number }>(t: T) => ({ ...t, height: t.scale * STAND_SPECIES[t.species].matureHeight, light: 1 });
  return {
    year: grown.year,
    trees: [...kept, ...fresh.map((t) => (t.sprout ? { ...t, sprout: t.sprout + last } : t))].map(tall),
    snags: [...known.snags.filter((s) => !risen(s)), ...grown.snags.filter(risen)].map(tall),
    logs: [...known.logs.filter((l) => !risen(l)), ...grown.logs.filter(risen)],
  };
}
