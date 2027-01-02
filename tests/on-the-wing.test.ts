import { describe, expect, it } from 'vitest';
import { onTheWing, pickSubject, type Eye, type FieldTool } from '../src/nature/Field';
import type { Observable } from '../src/nature/types';

const eye: Eye = { x: 0, y: 1.6, z: 0, dx: 0, dy: 0, dz: -1 };
const none: ReadonlySet<FieldTool> = new Set();
/** Something small, so many degrees to the right of the middle of the view. */
const insect = (degrees: number, distance = 3, more: Partial<Observable> = {}): Observable => {
  const a = (degrees * Math.PI) / 180;
  return { kind: 'fauna', id: 'canadian_tiger_swallowtail', x: Math.sin(a) * distance, y: 1.6, z: -Math.cos(a) * distance, radius: 0.05, state: 'in flight', individual: 1, ...more };
};
const pick = (list: Observable[], kept: Observable | null = null, light = 1) => pickSubject(eye, list, none, undefined, undefined, () => light, undefined, kept);

describe('insects on the wing', () => {
  it('need only be near the middle of the view, unlike one sitting still', () => {
    expect(pick([insect(3)])?.obstacle).toBeNull();
    expect(pick([insect(3, 3, { state: 'resting' })])).toBeNull();
    expect(pick([insect(8)])).toBeNull();
  });

  it('are kept in view once watched, however they dart', () => {
    const before = insect(0);
    expect(pick([insect(14)], before)?.subject.individual).toBe(1);
    expect(pick([insect(14, 3, { individual: 2 })], before)).toBeNull();
    expect(pick([insect(25)], before)).toBeNull();
  });

  it('are not swapped for another that crosses in front', () => {
    expect(pick([insect(6), insect(0, 2, { individual: 2 })], insect(0))?.subject.individual).toBe(1);
  });

  it('do not take the eye from a large animal at rest', () => {
    expect(onTheWing({ ...insect(0), radius: 0.9 })).toBe(false);
  });
});

describe('fireflies', () => {
  const firefly = (distance: number, glows = true) => insect(0, distance, { id: 'eastern_firefly', glows });

  it('are seen by their own light on the darkest night', () => {
    expect(pick([firefly(5)], null, 0)?.obstacle).toBeNull();
    expect(pick([firefly(5, false)], null, 0)?.obstacle).toBe('too_dark');
  });

  it('are still only a light from across the field', () => {
    expect(pick([firefly(11)], null, 0)?.obstacle).toBeNull();
    expect(pick([firefly(16)], null, 0)?.obstacle).toBe('too_far');
  });
});
