import { describe, expect, it } from 'vitest';
import casesData from '../src/data/cases.json';
import { Expedition } from '../src/nature/Expedition';
import { Land } from '../src/nature/Land';
import { OBJECTIVES, WatershedSim } from '../src/sim/WatershedSim';

const game = () => new WatershedSim({ mode: 'naturalist' });
const banks = (sim: WatershedSim) => sim.tiles.filter((t) => t.terrain === 'bank' && sim.neighbors(t).some((n) => n.terrain === 'stream'));
/** Plants the whole reach and lays its riffles in one morning. */
function mend(sim: WatershedSim): void {
  for (const b of banks(sim)) {
    sim.plant(b.x, b.z, 'speckled_alder');
    sim.plant(b.x, b.z, 'blue_flag_iris');
  }
  sim.streamPath.forEach((t, i) => i % 3 === 0 && sim.placeRiffle(t.x, t.z));
}

describe('the one game', () => {
  it('leaves an untouched brook alone, however long it takes anybody to begin', () => {
    const sim = game();
    sim.rainsHard = () => true;
    sim.advanceDay(200);
    expect(sim.status).toBe('playing');
    expect(sim.objectives.every((o) => o.status === 'active')).toBe(true);
    expect(sim.log.filter((e) => e.kind === 'event' || e.kind === 'warning')).toEqual([]);
    expect(banks(sim).some((b) => sim.plant(b.x, b.z, 'speckled_alder').ok)).toBe(true);
  });

  it('says what came of the mending, and goes on after the last of it', () => {
    const sim = game();
    mend(sim);
    for (let d = 0; d < 240; d++) {
      for (const t of sim.tiles) if (t.invasive > 0) sim.removeInvasive(t.x, t.z);
      sim.advanceDay(1);
    }
    const said = sim.log.filter((e) => e.kind === 'goal').map((e) => e.message);
    for (const id of ['cool_channel', 'clear_water', 'nymphs', 'trout', 'pristine']) expect(said, id).toContain(OBJECTIVES.find((o) => o.id === id)!.met);
    expect(sim.status).toBe('playing');
    expect(sim.day).toBe(240);
  });

  it('sends trouble singly, and beavers only once they are understood', () => {
    const sim = game();
    mend(sim);
    let most = 0;
    const dams = () => sim.streamPath.filter((t) => t.hasDam).length;
    for (let d = 0; d < 300; d++) {
      sim.advanceDay(1);
      most = Math.max(most, sim.tiles.filter((t) => t.invasive > 0).length);
      expect(dams()).toBe(0);
    }
    expect(most).toBeGreaterThan(0);
    expect(most).toBeLessThanOrEqual(4);
    sim.welcomes = () => true;
    let built = 0;
    for (let d = 0; d < 120; d++) {
      sim.advanceDay(1);
      built = Math.max(built, dams());
    }
    expect(built).toBe(1);
    // Whoever takes the dam out is left in peace for a good while.
    const came = () => sim.log.filter((e) => e.message.startsWith('A beaver')).map((e) => e.day);
    for (let d = 0; d < 200; d++) {
      for (const t of sim.streamPath) if (t.hasDam) sim.removeDam(t.x, t.z);
      sim.advanceDay(1);
    }
    came().slice(1).forEach((day, i) => expect(day - came()[i]).toBeGreaterThanOrEqual(40));
  });

  it('muddies the brook when it really rains, and less where the banks are held', () => {
    const silt = (mended: boolean) => {
      const sim = game();
      if (mended) mend(sim);
      else sim.plant(banks(sim)[0].x, banks(sim)[0].z, 'speckled_alder');
      sim.advanceDay(25);
      const before = sim.meanStreamTurbidity();
      sim.rainsHard = (day) => day === 25;
      sim.advanceDay(1);
      return { rose: sim.meanStreamTurbidity() - before, said: sim.log.filter((e) => e.message.startsWith('Hard rain')).map((e) => e.message) };
    };
    const [bare, held] = [silt(false), silt(true)];
    expect(bare.rose).toBeGreaterThan(held.rose + 0.05);
    expect(bare.said).toHaveLength(1);
    expect(bare.said[0]).toMatch(/washed in off the banks/);
    expect(held.said[0]).toMatch(/banks are holding/);
  });

  it('takes up saves from both the games it was made of', () => {
    const lost = JSON.parse(game().serialize());
    Object.assign(lost, { mode: 'expedition', status: 'lost', day: 130 });
    lost.objectives = lost.objectives.map((o: { id: string }, i: number) => ({ id: o.id, status: i ? 'failed' : 'complete', day: 20 }));
    const book = { ...JSON.parse(game().serialize()), day: 12, objectives: [] };
    for (const [save, stars] of [[lost, 1], [book, 0]] as const) {
      const sim = new WatershedSim({ mode: 'sandbox' });
      sim.load(JSON.stringify(save));
      expect([sim.mode, sim.status, sim.objectives.length, sim.stars]).toEqual(['naturalist', 'playing', 7, stars]);
      expect(sim.objectives.some((o) => o.status === 'failed')).toBe(false);
      sim.advanceDay(1);
      expect(sim.day).toBe(save.day + 1);
    }
  });
});

describe('what mysteries give', () => {
  const cases = casesData.cases as unknown as Array<{ id: string; hypotheses: Array<{ id: string; correct: boolean }>; clues: string[]; reward: { tools?: string[]; reveals?: string[]; gift?: { title: string; text: string } } }>;
  const solve = (e: Expedition, id: string) => {
    const c = cases.find((x) => x.id === id)!;
    e.load(JSON.stringify({ version: 2, tools: [...e.tools], cases: JSON.stringify({ version: 1, cases: { [id]: { solved: { hypothesis: c.hypotheses.find((h) => h.correct)!.id, clues: [] } } } }) }), 'naturalist');
  };

  it('puts the means to mend the brook in the pack with the first of them, in old saves too', () => {
    const e = new Expedition(new Land(() => 0, (x) => Math.abs(x)));
    expect(e.tools.has('kit')).toBe(false);
    solve(e, 'bare_banks');
    expect([e.tools.has('corer'), e.tools.has('kit')]).toEqual([true, true]);
    // And says so, once.
    expect(e.late).toEqual(['corer', 'kit']);
    e.load(e.serialize(), 'naturalist');
    expect(e.late).toEqual([]);
  });

  it('is always something, except the last, which is the end', () => {
    for (const c of cases.slice(0, -1)) expect((c.reward.tools?.length ?? 0) + (c.reward.reveals?.length ?? 0) + (c.reward.gift ? 1 : 0), c.id).toBeGreaterThan(0);
  });

  it('gives back the sense for weather to whoever climbed the summit before it was given', () => {
    const e = new Expedition(new Land(() => 0, (x) => Math.abs(x)));
    expect(e.crafts.has('weather_tomorrow')).toBe(false);
    solve(e, 'leaning_trees');
    expect(e.crafts.has('weather_tomorrow')).toBe(true);
  });
});
