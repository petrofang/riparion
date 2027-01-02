import * as THREE from 'three/webgpu';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Rng } from '../src/sim/Rng';
import { TitleBirds } from '../src/world/TitleBirds';
import { TitleButterflies } from '../src/world/TitleButterflies';

/** The title screen's stage without its scenery: a sign two metres wide, two stones and a twig. */
function stage() {
  const group = new THREE.Group();
  const camera = new THREE.PerspectiveCamera(37.5, 16 / 9, 0.1, 100);
  camera.position.set(0, 1.38, 4.2);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  return { group, camera };
}
const STEP = 1 / 30;

let chance = new Rng(1);
beforeEach(() => void vi.spyOn(Math, 'random').mockImplementation(() => chance.next()));
afterEach(() => void vi.restoreAllMocks());

describe('birds at the title sign', () => {
  const run = (seconds: number, each: (birds: TitleBirds, t: number) => void) => {
    const { group, camera } = stage();
    const birds = new TitleBirds(group, camera, () => undefined);
    birds.ledge = { half: 0.88, z: 0, height: (x) => 2.2 - 0.1 * Math.abs(x) };
    birds.spots = [{ x: -1.6, y: 0.5, z: -0.3 }, { x: -1.4, y: 0.52, z: -0.2 }, { x: 1.7, y: 0.55, z: -0.4 }, { x: 1.9, y: 0.5, z: -0.3 }, { x: 1.7, y: 1.9, z: -1.3 }];
    for (let t = 0; t < seconds; t += STEP) {
      birds.update(STEP, t);
      each(birds, t);
    }
  };

  it.each([1, 2, 3, 4])('the two sparrows stay in the picture once they have come, and no two birds stand in one place (%i)', (seed) => {
    chance = new Rng(seed);
    const states = new Set<string>();
    let visits = 0;
    let was = 'away';
    run(300, (birds, t) => {
      const [a, b, chickadee] = birds.doing;
      if (t > 12) for (const s of [a, b]) expect(s.state).not.toBe('away');
      for (const s of [a, b]) if (s.state === 'perched') expect(s.seen).toBe(true);
      const standing = birds.doing.filter((d) => d.state === 'perched');
      standing.forEach((p, i) => standing.slice(i + 1).forEach((q) => expect(p.at.distanceTo(q.at)).toBeGreaterThan(0.1)));
      for (const s of standing) states.add(s.onSign ? 'sign' : 'elsewhere');
      if (chickadee.state !== 'away' && was === 'away') visits++;
      was = chickadee.state;
    });
    expect([...states].sort()).toEqual(['elsewhere', 'sign']);
    expect(visits).toBeGreaterThan(1);
  });

  it('a bird moves when the pointer comes near it', () => {
    chance = new Rng(5);
    let frame = 0;
    run(40, (birds, t) => {
      const [bird] = birds.doing;
      if (t < 10 || frame++ % 60) return;
      const v = bird.at.clone().setY(bird.at.y + 0.06).project(stage().camera);
      birds.point(((v.x + 1) / 2) * 1600, ((1 - v.y) / 2) * 900, 1600, 900, 1);
      for (let k = 0; k < 6 && (k < 2 || birds.doing[0].state === 'perched'); k++) birds.update(STEP, t);
      expect(birds.doing[0].state).not.toBe('perched');
      birds.point(-1e4, -1e4, 1600, 900, 1);
      for (let k = 0; k < 120; k++) birds.update(STEP, t);
    });
  });
});

describe('butterflies at the title sign', () => {
  it.each([1, 2, 3])('the swallowtail mostly flies and the monarch mostly stays, both on their own flowers and never through the boards (%i)', (seed) => {
    chance = new Rng(seed);
    const { group, camera } = stage();
    const head = (x: number) => ({ at: new THREE.Vector3(x, 0.9, 0.5), r: x < 0 ? 0.04 : 0 });
    const butterflies = new TitleButterflies(group, camera, { milkweed: [head(-1.3), head(-1.2)], goldenrod: [head(1.3), head(1.45)] });
    const spent: Record<string, Record<string, number>> = { canadian_tiger_swallowtail: {}, monarch: {} };
    const came: number[] = [];
    const was: Record<string, string> = {};
    for (let t = 0; t < 600; t += STEP) {
      butterflies.update(STEP, t);
      for (const { id, state, at } of butterflies.doing) {
        spent[id][state] = (spent[id][state] ?? 0) + STEP;
        if (state !== 'away' && (was[id] ?? 'away') === 'away') came.push(t);
        was[id] = state;
        expect(Number.isFinite(at.x + at.y + at.z)).toBe(true);
        if (state === 'away') continue;
        expect(Math.abs(at.x) < 0.95 && Math.abs(at.z) < 0.05 && at.y < 2.1, `${id} ${state} at ${at.toArray()}`).toBe(false);
        if (state === 'down') expect(Math.sign(at.x)).toBe(id === 'monarch' ? -1 : 1);
      }
    }
    const { canadian_tiger_swallowtail: tiger, monarch } = spent;
    expect(tiger.down).toBeGreaterThan(5);
    expect(tiger.aloft).toBeGreaterThan(tiger.down * 2);
    expect(monarch.down).toBeGreaterThan(monarch.aloft * 2);
    for (let i = 1; i < came.length; i++) expect(came[i] - came[i - 1]).toBeGreaterThan(5);
  });
});
