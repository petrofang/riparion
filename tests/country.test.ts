import { describe, expect, it } from 'vitest';
import { COUNTRY, FAR_PLACES, canopyAt, countryHeight, liftAt, meadowAt, pondShore } from '../src/nature/Country';
import { edgeWoods } from '../src/nature/EdgeWoods';
import { DAM_Z, FALL_Z, LAND_HALF, type PlaceId } from '../src/nature/Land';
import { createValley } from '../src/nature/StreamLine';

const { land, brook } = createValley();

describe('the country round the valley', () => {
  it('leaves every known place where it was', () => {
    for (const p of land.places) expect(liftAt(p.x, p.z), p.name).toBeLessThan(5);
    for (const id of ['reach', 'falls', 'ravine', 'farm', 'vernal', 'cove', 'bog', 'beaver', 'erratic', 'chestnuts'] as PlaceId[]) {
      const p = land.place(id);
      expect(liftAt(p.x, p.z), id).toBeLessThan(0.3);
    }
  });

  it('keeps the brook in its bed, running downhill all the way', () => {
    let last = Infinity;
    for (let z = -900; z <= 900; z += 10) {
      const x = brook.axisX(z);
      const bed = land.height(x, z);
      // The fall and the beaver dam stand across the brook.
      if (Math.abs(z - FALL_Z) > 30 && Math.abs(z - DAM_Z) > 30) expect(land.height(x + 30, z), `bank at ${z}`).toBeGreaterThan(bed);
      const level = land.brookLevel(x, z);
      expect(level, `brook at ${z}`).toBeLessThanOrEqual(last + 0.25);
      last = level;
    }
  });

  it('runs on past the edge without a step', () => {
    for (let t = -LAND_HALF; t <= LAND_HALF; t += 40) {
      for (const [x, z, ux, uz] of [[t, -LAND_HALF, 0, -1], [t, LAND_HALF, 0, 1], [LAND_HALF, t, 1, 0]]) {
        const inside = land.height(x - ux, z - uz);
        const outside = land.height(x + ux, z + uz);
        expect(Math.abs(inside - outside), `${x}, ${z}`).toBeLessThan(3.5);
      }
    }
  });

  it('has a horn to the northeast, as high as the spruce will grow, and a long pond to the south', () => {
    const { lucas, pond, meadow } = FAR_PLACES;
    const top = countryHeight(lucas.x, lucas.z);
    expect(top).toBeGreaterThan(200);
    for (let a = 0; a < 6.28; a += 0.5) expect(countryHeight(lucas.x + Math.cos(a) * 240, lucas.z + Math.sin(a) * 240)).toBeLessThan(top - 20);
    expect(pondShore(pond.x, pond.z)).toBeLessThan(0.2);
    expect(canopyAt(pond.x, pond.z, -27)).toBe(0);
    expect(meadowAt(meadow.x, meadow.z)).toBe(1);
    expect(Number.isFinite(countryHeight(COUNTRY.x1 + 900, COUNTRY.z1 + 900))).toBe(true);
  });
});

describe('the woods past the edge', () => {
  it('carry on to the north and west as thick as inside, then thin out, and never within reach', () => {
    const woods = edgeWoods(land);
    expect(woods.length).toBeGreaterThan(1500);
    expect(woods.length).toBeLessThan(9000);
    expect(woods.every((t) => Math.max(-t.x, -t.z) >= LAND_HALF)).toBe(true);
    const strip = (from: number, to: number) => woods.filter((t) => -t.z - LAND_HALF >= from && -t.z - LAND_HALF < to && Math.abs(t.x) < 900).length;
    expect(strip(0, 100)).toBeGreaterThan(strip(260, 360) * 2);
    for (const t of woods) expect(Math.abs(t.y - land.height(t.x, t.z))).toBeLessThan(0.01);
  });
});
