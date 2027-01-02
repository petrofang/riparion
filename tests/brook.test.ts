import { describe, expect, it } from 'vitest';
import { bedBelow, FLOW, riseFor } from '../src/nature/Brook';
import { createValley } from '../src/nature/StreamLine';
import { rainMm, WeatherModel } from '../src/nature/Weather';
import { WatershedSim } from '../src/sim/WatershedSim';

const { brook, land } = createValley();
const reach = brook.points.filter(([, z]) => Math.abs(z) < 110);

describe('the brook', () => {
  it('crosses exactly the squares the simulation calls stream', () => {
    const crossed = new Set(brook.points.map(([x, z]) => [Math.floor((x + 96) / 12), Math.floor((z + 96) / 12)]).filter(([, b]) => b >= 0 && b < 16).map(String));
    expect([...crossed].sort()).toEqual(new WatershedSim().streamPath.map((t) => `${t.x},${t.z}`).sort());
  });

  it('bends gently and always runs downhill', () => {
    for (let i = 4; i < brook.points.length - 4; i++) {
      const [a, b, c] = [brook.points[i - 4], brook.points[i], brook.points[i + 4]];
      const turn = Math.abs(Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]));
      expect(turn).toBeLessThan(0.55);
      expect(brook.at(b[0], b[1]).level).toBeLessThanOrEqual(brook.at(a[0], a[1]).level + 1e-9);
    }
  });

  it('has pools and riffles, deepest on the outside of its bends', () => {
    const depths = reach.map(([x, z]) => brook.at(x, z).depth);
    expect(depths.filter((d) => d > 0.6).length / depths.length).toBeGreaterThan(0.25);
    expect(depths.filter((d) => d < 0.15).length / depths.length).toBeGreaterThan(0.15);
    const bend = reach.map(([x, z]) => brook.at(x, z)).reduce((a, b) => (Math.abs(b.bend) * b.depth > Math.abs(a.bend) * a.depth ? b : a));
    const outer = { ...bend, across: -Math.sign(bend.bend) * bend.half * 0.5 };
    const inner = { ...bend, across: Math.sign(bend.bend) * bend.half * 0.5 };
    expect(bedBelow(outer)).toBeGreaterThan(bedBelow(inner) + 0.2);
  });

  it('holds water in its bed and keeps it off the meadow, even in spate', () => {
    for (const flow of [FLOW.low, FLOW.usual, FLOW.spate]) {
      land.flow = flow;
      land.rise = riseFor(flow);
      for (const [x, z] of reach) {
        const s = brook.at(x, z);
        expect(land.waterAt(x, z)).not.toBeNull();
        for (const side of [-6.5, 6.5]) expect(land.waterAt(x - s.dirZ * side, z + s.dirX * side)).toBeNull();
      }
    }
  });

  it('lies glassy in its pools and breaks on its riffles', () => {
    const froude = (flow: number) => reach.map(([x, z]) => brook.motion(brook.at(x, z), flow).froude).sort((a, b) => a - b);
    const usual = froude(FLOW.usual);
    expect(usual[Math.floor(usual.length * 0.2)]).toBeLessThan(0.1);
    expect(usual[Math.floor(usual.length * 0.9)]).toBeGreaterThan(0.5);
    expect(froude(FLOW.low).every((f) => f < 0.4)).toBe(true);
  });
});

describe('the flow of the brook', () => {
  const model = new WeatherModel(1337);

  it('is the same whenever it is asked for', () => {
    const a = model.flow(40.3);
    model.flow(12);
    expect(new WeatherModel(1337).flow(40.3)).toBeCloseTo(a, 9);
    expect(model.flow(40.3)).toBeCloseTo(a, 9);
  });

  it('rises hours after the rain and falls away slowly', () => {
    const hours = Array.from({ length: 24 * 200 }, (_, h) => h / 24);
    const rain = hours.map((t) => rainMm(model.at(t).rain));
    const fell = hours.map((_, i) => rain.slice(Math.max(0, i - 12), i).reduce((a, b) => a + b, 0));
    const end = fell.indexOf(Math.max(...fell));
    const flows = hours.map((t) => model.flow(t));
    const peak = Math.max(...flows.slice(end - 12, end + 12));
    expect(peak).toBeGreaterThan(flows[end - 14] * 2.5);
    // Half a day on it is still high, and two days on it has nearly gone.
    expect(flows[end + 8]).toBeGreaterThan(peak * 0.4);
    expect(flows[end + 8]).toBeLessThan(peak);
    for (const f of flows) expect(f).toBeGreaterThan(0.03);
  });
});
