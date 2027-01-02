import { describe, expect, it } from 'vitest';
import { CLIMB, DROP, STEP, STOOP, Tops, climbTime, climbing, type Bar } from '../src/nature/Scramble';

const run = (top: number, more: Partial<Bar> = {}): Bar => ({ ax: -6, az: 0, bx: 6, bz: 0, ra: 0.45, rb: 0.45, ya: top, yb: top, round: false, ...more });
const world = (...bars: Bar[]) => {
  const t = new Tops();
  bars.forEach((b) => t.add(b));
  return t;
};

describe('hands and feet', () => {
  it('step over what is low, climb what is waist high, and go round what is taller than they are', () => {
    expect(world(run(0.3)).meet(0, 0, 0, 0).act).toBe('walk');
    expect(world(run(0.9)).meet(0, 0, 0, 0)).toMatchObject({ act: 'climb', y: 0.9 });
    expect(world(run(CLIMB + 0.3)).meet(0, 0, 0, 0).act).toBe('stop');
    expect(world(run(0.9)).meet(0, 1, 0, 0)).toMatchObject({ act: 'walk', y: -Infinity });
  });

  it('stand on a wall once up it, and find the low place in one that has slumped', () => {
    const wall = world(run(0.9));
    expect(wall.meet(2, 0.1, 0.9, 0)).toMatchObject({ act: 'walk', y: 0.9 });
    expect(wall.under(2, 0.1, 0.9)).toBe(0.9);
    expect(wall.under(2, 0.1, 0)).toBe(-Infinity);
    const slumped = world(run(0.9, { bx: 0 }), run(0.35, { ax: 0 }));
    expect(slumped.meet(-2, 0, 0, 0).act).toBe('climb');
    expect(slumped.meet(2, 0, 0, 0).act).toBe('walk');
  });

  it('duck beneath a trunk that is propped up, if there is room', () => {
    const trunk = (under: number) => world(run(under + 0.5, { ra: 0.25, rb: 0.25, round: true, under: [under, under] }));
    const met = trunk(1.3).meet(0, 0, 0, 0);
    expect(met.act).toBe('walk');
    expect(met.roof).toBeCloseTo(1.3);
    // Too low to get under: over it, if it is no higher than the chest.
    expect(trunk(STOOP - 0.1).meet(0, 0, 0, 0).act).toBe('climb');
    expect(world(run(1.9, { under: [0.85, 0.85] })).meet(0, 0, 0, 0).act).toBe('stop');
    expect(trunk(0.3).meet(0, 0, 0, 0).act).toBe('climb');
  });

  it('meet a trunk lower at its thin end, and rounded across', () => {
    const t = world(run(0.8, { yb: 0.2, ra: 0.4, rb: 0.1, round: true }));
    expect(t.meet(-5.5, 0, 0, 0).act).toBe('climb');
    expect(t.meet(5.5, 0, 0, 0).act).toBe('walk');
    expect(t.meet(-5.5, 0.35, 0, 0).y).toBeLessThan(t.meet(-5.5, 0, 0, 0).y - 0.1);
  });

  it('forget a thing that is taken away', () => {
    const b = run(0.9);
    const t = world(b);
    t.remove(new Set([b]));
    expect(t.meet(0, 0, 0, 0).y).toBe(-Infinity);
  });

  it('come up before they go forward, and take longer over what is higher', () => {
    expect(climbing(0)).toMatchObject({ up: 0, forward: 0 });
    expect(climbing(1)).toMatchObject({ up: 1, forward: 1 });
    expect(climbing(0.5).up).toBeGreaterThan(climbing(0.5).forward);
    expect(climbTime(1)).toBeGreaterThan(climbTime(STEP));
    expect(climbTime(CLIMB)).toBeLessThan(1.4);
    expect(DROP).toBeGreaterThan(CLIMB);
  });
});
