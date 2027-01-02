import { GRID_SIZE, streamCenterX, type WatershedSim } from './WatershedSim';
import type { Tile } from './Types';

export const STORM_CHANCE = { spring: 0.1, summer: 0.05, autumn: 0.08, winter: 0.03 } as const;
export const HEAT_WAVE_CHANCE = 0.1;
const KNOTWEED_CHANCE = 0.05;
const KNOTWEED_GROWTH = 0.07;
const KNOTWEED_SPREAD_THRESHOLD = 0.55;
const KNOTWEED_SPREAD_CHANCE = 0.2;
const BEAVER_CHANCE = 0.04;
const BEAVER_MIN_ALDERS = 4;
const MAX_DAMS = 2;
/** Days that hard rain goes on washing in. */
const STORM_LASTS = 2;
/** The same troubles where nobody is being tested. */
const GENTLE = { knotweedChance: 0.04, knotweedGrowth: 0.035, spreadThreshold: 0.75, spreadChance: 0.08, mostPatches: 4, beaverChance: 0.08 };
/** Days between two remarks on hard rain, and between one beaver and the next where a dam has been taken out. */
const RAIN_REMARK = 12;
const BEAVER_REST = 40;
/** Silt (0 – 1) at which water is no longer clear, and a rise in it that anybody would notice. */
const CLOUDY = 0.3;
const COLOURED = 0.12;

const lately = (sim: WatershedSim, opening: string, days: number) => sim.log.some((e) => e.kind === 'event' && e.message.startsWith(opening) && e.day > sim.day - days);

function alderCount(sim: WatershedSim): number {
  return sim.tiles.reduce((n, t) => n + t.plants.filter((p) => p.speciesId === 'speckled_alder').length, 0);
}

/** A spot on the reach in words, for somebody standing on it. */
export function whereabouts(t: Tile): string {
  const along = t.z / (GRID_SIZE - 1);
  const part = along < 0.3 ? 'near the top of the reach' : along > 0.7 ? 'near the bottom of the reach' : 'halfway down the reach';
  const from = t.x - streamCenterX(t.z);
  const side = from > 0 ? 'east' : 'west';
  return t.terrain === 'stream' ? part : `${Math.abs(from) < 3.2 ? `on the ${side} bank` : `in the grass on the ${side} side`}, ${part}`;
}

/** What befalls a brook that is being mended at its own pace: one thing at a time, and the rain is what fell from the sky yesterday. */
function stirGently(sim: WatershedSim): void {
  if (!sim.tended) return;
  const { rng } = sim;
  if (sim.weather.stormDays === 0 && sim.rainsHard(sim.day - 1)) sim.weather.stormDays = STORM_LASTS;
  if (sim.seasonInfo().season === 'winter') return;
  if (!sim.tiles.some((t) => t.invasive > 0) && rng.next() < GENTLE.knotweedChance) {
    const tile = rng.pick(sim.tiles.filter((t) => t.terrain === 'bank' && sim.coverOf(t) < 0.6));
    if (tile) {
      tile.invasive = 0.2;
      sim.record('event', `Japanese knotweed has come up ${whereabouts(tile)}. It is easy to dig out while it is small.`);
    }
  }
  if (sim.welcomes('beaver') && !sim.streamPath.some((t) => t.hasDam) && alderCount(sim) >= BEAVER_MIN_ALDERS && !lately(sim, 'A beaver', BEAVER_REST) && rng.next() < GENTLE.beaverChance) {
    const site = settleBeaver(sim);
    if (site) sim.record('event', `A beaver has come to your alders. It took one and built a dam ${whereabouts(site)}. The pond will catch silt and hold water, and warm it a little. You can leave it, or notch it with the spade.`);
  }
}

/** Says what the first day after hard rain did to the brook. `before` is how silty it was. Call once the water has run. */
export function remarkOnRain(sim: WatershedSim, before: number): void {
  if (!sim.flags.gentle || sim.weather.stormDays !== STORM_LASTS || lately(sim, 'Hard rain', RAIN_REMARK)) return;
  const now = sim.meanStreamTurbidity();
  const held = now < CLOUDY && now - before < COLOURED;
  sim.record('event', held ? 'Hard rain yesterday, and the brook has hardly coloured. The banks are holding.' : 'Hard rain yesterday. Soil has washed in off the banks, and the brook will run brown for a day or two.');
}

/** Dams the brook beside somebody's alders, at the cost of one of them. */
function settleBeaver(sim: WatershedSim): Tile | undefined {
  const alders = (t: Tile) => t.plants.some((p) => p.speciesId === 'speckled_alder');
  const site = sim.rng.pick(sim.streamPath.filter((t) => !t.hasDam && !t.hasRiffle && sim.neighbors(t).some(alders)));
  if (!site) return undefined;
  site.hasDam = true;
  const felled = sim.neighbors(site).find(alders);
  if (felled) felled.plants = felled.plants.filter((p) => p.speciesId !== 'speckled_alder');
  return site;
}

/** Rolls the day's random events. Runs before plant/hydrology steps so effects apply the same day. */
export function rollDisturbances(sim: WatershedSim): void {
  if (sim.flags.gentle) return stirGently(sim);
  const { season } = sim.seasonInfo();
  const rng = sim.rng;

  if (sim.weather.stormDays === 0 && rng.next() < STORM_CHANCE[season]) {
    sim.weather.stormDays = 2;
    sim.record('event', '⛈ A thunderstorm rolls in! Runoff from bare ground will cloud the stream for two days.');
  }
  if (season === 'summer' && sim.weather.heatDays === 0 && rng.next() < HEAT_WAVE_CHANCE) {
    sim.weather.heatDays = 3;
    sim.record('event', '☀ Heat wave: three days of blazing sun will warm unshaded reaches by 3 °C.');
  }

  if (season !== 'winter' && rng.next() < KNOTWEED_CHANCE) {
    const candidates = sim.tiles.filter((t) => t.terrain !== 'stream' && t.invasive === 0 && sim.coverOf(t) < 0.6);
    const tile = rng.pick(candidates);
    if (tile) {
      tile.invasive = 0.25;
      sim.record('event', `Invasive Japanese Knotweed has sprouted at (${tile.x}, ${tile.z}). Dig it out before it spreads.`);
    }
  }

  const dams = sim.streamPath.filter((t) => t.hasDam).length;
  if (season !== 'winter' && dams < MAX_DAMS && alderCount(sim) >= BEAVER_MIN_ALDERS && rng.next() < BEAVER_CHANCE) {
    const site = settleBeaver(sim);
    if (site) {
      sim.record(
        'event',
        `🦫 A beaver felled an alder and dammed the stream at (${site.x}, ${site.z}). The pond traps silt but slows and warms the water.`,
      );
    }
  }
}

/** Knotweed grows each day outside winter and colonizes neighbours once established. */
export function stepInvasives(sim: WatershedSim): void {
  if (sim.seasonInfo().season === 'winter') return;
  const { gentle } = sim.flags;
  const spreading: Tile[] = [];
  for (const t of sim.tiles) {
    if (t.invasive <= 0) continue;
    t.invasive = Math.min(1, t.invasive + (gentle ? GENTLE.knotweedGrowth : KNOTWEED_GROWTH));
    if (t.invasive > (gentle ? GENTLE.spreadThreshold : KNOTWEED_SPREAD_THRESHOLD)) spreading.push(t);
  }
  if (gentle && sim.tiles.filter((t) => t.invasive > 0).length >= GENTLE.mostPatches) return;
  for (const t of spreading) {
    if (sim.rng.next() >= (gentle ? GENTLE.spreadChance : KNOTWEED_SPREAD_CHANCE)) continue;
    const target = sim.rng.pick(sim.neighbors(t).filter((n) => n.terrain !== 'stream' && n.invasive === 0));
    if (target) {
      target.invasive = 0.2;
      sim.record('warning', `Knotweed is spreading ${gentle ? whereabouts(target) : `to (${target.x}, ${target.z})`}.`);
      if (gentle) return;
    }
  }
}

export function decayWeather(sim: WatershedSim): void {
  if (sim.weather.stormDays > 0) sim.weather.stormDays--;
  if (sim.weather.heatDays > 0) sim.weather.heatDays--;
}
