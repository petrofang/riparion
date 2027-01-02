import { describe, expect, it } from 'vitest';
import { FAR_PLACES } from '../src/nature/Country';
import { createValley } from '../src/nature/StreamLine';
import { CAB, DECK, FLIGHTS, FLIGHT_RISE, LANE, SIDES, Tower, landmarks, sighted } from '../src/nature/Tower';

const { land } = createValley();
const tower = new Tower(land);

/** Walks as the player does, a few centimetres at a time. Returns false where something stops them. */
class Walker {
  x: number;
  y: number;
  z: number;
  constructor(x: number, z: number) {
    this.x = x;
    this.z = z;
    this.y = land.height(x, z);
  }
  to(x: number, z: number): boolean {
    const n = Math.ceil(Math.hypot(x - this.x, z - this.z) / 0.05);
    const [dx, dz] = [(x - this.x) / n, (z - this.z) / n];
    for (let i = 0; i < n; i++) {
      const [nx, nz] = [this.x + dx, this.z + dz];
      const ground = land.height(nx, nz);
      if (tower.stops(this, nx, nz, ground)) return false;
      const floor = Math.max(ground, tower.floorAt(nx, nz, this.y) ?? -Infinity);
      if ((floor - this.y) / 0.05 > 1.1) return false;
      [this.x, this.z, this.y] = [nx, nz, floor];
    }
    return true;
  }
}
const at = (lx: number, lz: number): [number, number] => [tower.x + lx, tower.z + lz];
function climb(): Walker {
  const w = new Walker(...at(-LANE - 1.5, LANE));
  for (let i = 0; i < FLIGHTS; i++) {
    const s = SIDES[i % 4];
    expect(w.to(...at(s.nx * LANE + s.ux * LANE, s.nz * LANE + s.uz * LANE)), `flight ${i + 1}`).toBe(true);
    expect(w.y - tower.base, `head of flight ${i + 1}`).toBeCloseTo(FLIGHT_RISE * (i + 1), 1);
  }
  return w;
}

describe('the fire tower', () => {
  it('can be climbed from the ground to the walk, and down again', () => {
    const w = climb();
    expect(tower.onDeck(w)).toBe(true);
    for (let i = FLIGHTS - 1; i >= 0; i--) {
      const s = SIDES[i % 4];
      expect(w.to(...at(s.nx * LANE - s.ux * LANE, s.nz * LANE - s.uz * LANE)), `down flight ${i + 1}`).toBe(true);
    }
    expect(w.to(...at(-LANE - 1.5, LANE))).toBe(true);
    expect(w.y).toBeCloseTo(land.height(w.x, w.z), 1);
  });

  it('cannot be fallen off, from the walk or from any stair', () => {
    const w = climb();
    for (const [lx, lz] of [[0, -6], [-6, -LANE], [6, -LANE]]) {
      w.to(...at(0, -LANE));
      w.to(...at(lx, lz));
      expect(tower.onDeck(w), `${lx}, ${lz}`).toBe(true);
    }
    const half = new Walker(...at(-LANE - 1.5, LANE));
    for (let i = 0; i < 3; i++) half.to(...at(SIDES[i].nx * LANE + SIDES[i].ux * LANE, SIDES[i].nz * LANE + SIDES[i].uz * LANE));
    for (const [lx, lz] of [[-9, -LANE], [-LANE, -9], [0, 0]]) {
      half.to(...at(lx, lz));
      expect(half.y - tower.base, `${lx}, ${lz}`).toBeGreaterThan(FLIGHT_RISE * 2);
    }
  });

  it('lets one into the cab by its door and by nothing else', () => {
    const w = climb();
    expect(w.to(...at(0, -LANE))).toBe(true);
    expect(w.to(...at(0, -0.7))).toBe(true);
    expect(w.to(...at(0, 0))).toBe(false);
    expect(w.to(...at(0.7, -0.7)) && w.to(...at(0.7, 0.7)) && w.to(...at(0, 0.7))).toBe(true);
    expect(w.to(...at(0, LANE))).toBe(false);
    expect(Math.abs(w.z - tower.z)).toBeLessThan(CAB);
  });

  it('hides what is straight below the planks, and not what is out on the slope', () => {
    const eye = { x: tower.x + 1.7, y: tower.deck + 1.65, z: tower.z - 1.7 };
    expect(tower.covers(eye, { x: tower.x, y: tower.base, z: tower.z })).toBe(true);
    expect(tower.covers(eye, { x: tower.x + 30, y: tower.base, z: tower.z - 30 })).toBe(false);
    expect(tower.covers({ ...eye, y: tower.base + 1.65 }, { x: tower.x, y: tower.base, z: tower.z })).toBe(false);
  });

  it('is no obstacle to someone walking under it', () => {
    const w = new Walker(...at(0, 5));
    expect(w.to(...at(0, 2.5)) || w.y < tower.base + 1).toBe(true);
    expect(tower.floorAt(tower.x, tower.z, tower.base)).toBeNull();
  });

  it('looks out on the mountain, the meadow and the pond, if the air is clear', () => {
    const eye = { x: tower.x, y: tower.base + DECK + 1.65, z: tower.z };
    const marks = landmarks(land, eye);
    const names = marks.map((m) => m.name);
    for (const id of ['lucas', 'meadow', 'pond'] as const) expect(names, id).toContain(FAR_PLACES[id].name);
    const { lucas } = FAR_PLACES;
    const d = Math.hypot(lucas.x - eye.x, lucas.z - eye.z);
    const look = { x: (lucas.x - eye.x) / d, y: -0.03, z: (lucas.z - eye.z) / d };
    const seen = sighted(marks, eye, look, 0.0004)!;
    expect(seen.mark.name).toBe(lucas.name);
    expect(seen.azimuth).toBeGreaterThan(75);
    expect(seen.azimuth).toBeLessThan(90);
    expect(sighted(marks, eye, look, 0.0012)).toBeNull();
    expect(sighted(marks, eye, { ...look, x: -look.x }, 0.0004)?.mark.name).not.toBe(lucas.name);
  });
});
