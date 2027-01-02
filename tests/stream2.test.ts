import { describe, expect, it } from 'vitest';
import { VEIL, eastFork } from '../src/nature/EastFork';
import { STREAM_REACH, Stream } from '../src/nature/Stream';

/** The East Fork as surveyed, from above The Veil to the Forks. */
const EAST = [[1190, -330, 70], [1194, -294, 66.5], [1200, -274, 43], [1230, -120, 37], [1245, 60, 26], [1225, 260, 16], [1250, 470, 7.5], [1215, 680, -0.5], [1190, 860, -7], [1110, 1050, -13], [930, 1165, -16.5], [730, 1155, -18.5], [540, 1190, -20], [330, 1130, -21]] as const;
const stream = new Stream({ id: 'east_fork', line: EAST, half: [0.7, 2.6], flow: [0.05, 0.55], falls: [{ x: 1197, z: -284, height: 23.5 }] });

describe('a second stream', () => {
  it('runs downhill all the way from its top to its foot', () => {
    const levels = stream.points.map((p) => p.level);
    for (let i = 1; i < levels.length; i++) expect(levels[i], `${i * 3} m down`).toBeLessThanOrEqual(levels[i - 1]);
    expect(levels[0]).toBeGreaterThan(68);
    expect(levels.at(-1)!).toBeLessThan(-20);
    expect(stream.length).toBeGreaterThan(2100);
  });

  it('keeps near the surveyed line, and wanders about it', () => {
    let most = 0;
    for (const [x, z] of EAST.slice(1, -1)) {
      const s = stream.beside(x, z);
      expect(s, `${x}, ${z}`).not.toBeNull();
      most = Math.max(most, s!.distance);
    }
    expect(most).toBeLessThan(14);
    const turns = stream.points.filter((p, i, all) => i > 1 && Math.sign(all[i - 1].dx * p.dz - all[i - 1].dz * p.dx) !== Math.sign(all[i - 2].dx * all[i - 1].dz - all[i - 2].dz * all[i - 1].dx)).length;
    expect(turns).toBeGreaterThan(20);
  });

  it('falls from pool to pool where it is steep', () => {
    const upper = stream.points.filter((p) => p.along > 120 && p.along < 700);
    const drops = upper.slice(1).map((p, i) => upper[i].level - p.level);
    const still = drops.filter((d) => d < 0.03).length / drops.length;
    expect(still).toBeGreaterThan(0.35);
    expect(Math.max(...drops)).toBeGreaterThan(0.3);
    expect(upper.some((p) => p.pool > 0.9) && upper.some((p) => p.pool < 0.1)).toBe(true);
  });

  it('goes over its cliff in one drop, into a pool, without doubling back', () => {
    const { points } = eastFork;
    for (let i = 1; i < points.length; i++) expect(points[i].dx * points[i - 1].dx + points[i].dz * points[i - 1].dz, `at ${i}`).toBeGreaterThan(0.7);
    const drops = points.slice(1).map((p, i) => points[i].level - p.level);
    const great = drops.filter((d) => d > 4.5);
    expect(great).toHaveLength(1);
    expect(great[0]).toBeGreaterThan(VEIL.top - VEIL.foot - 0.5);
    const foot = drops.indexOf(great[0]) + 1;
    expect(points[foot + 1].half).toBeGreaterThan(2.5);
    expect(eastFork.depth({ ...points[foot + 1], across: 0, distance: 0 })).toBeGreaterThan(0.6);
  });

  it('has a bed under its water, banks over it, and lets the country be farther off', () => {
    for (const along of [200, 900, 1700]) {
      const p = stream.points[Math.round(along / 3)];
      const side = (d: number) => stream.beside(p.x - p.dz * d, p.z + p.dx * d)!;
      expect(stream.ground(side(0), 99)).toBeLessThan(p.level - 0.1);
      expect(stream.ground(side(p.half + 2), p.level + 3)).toBeGreaterThan(p.level + 0.2);
      expect(stream.ground(side(STREAM_REACH - 0.5), p.level + 12)).toBeGreaterThan(p.level + 11);
    }
    expect(stream.beside(1600, 900)).toBeNull();
  });
});
