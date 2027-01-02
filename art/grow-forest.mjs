// Grows the valley's forest from old woods to today and writes public/data/forest.bin.
// Usage: node art/grow-forest.mjs [--budget=28000] [--seed=1775] [--out=public/data/forest.bin] [--keep=<older forest.bin>]
// --part=east grows the woods of the East Fork instead: node art/grow-forest.mjs --part=east --out=public/data/forest-east.bin
// With --keep, trees of the older forest stay wherever the ground has not risen (src/nature/ForestGraft.ts). The forest of
// 0.5.0 keeps that of 0.4.0: git show v0.4.0:public/data/forest.bin
// The same seed always gives the same bytes. Needs node 22.18+ (runs TypeScript directly).
import './ts-loader.mjs';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const { createValley } = await import('../src/nature/StreamLine.ts');
const { growStands } = await import('../src/nature/StandSim.ts');
const { sampleStand } = await import('../src/nature/StandSample.ts');
const { decodeForest, encodeForest } = await import('../src/nature/ForestFile.ts');
const { EAST_LAND } = await import('../src/nature/EastFork.ts');
const { graft } = await import('../src/nature/ForestGraft.ts');
const { MAX_SLOPE, slopeAt } = await import('../src/nature/StandSite.ts');

const flag = (name, fallback) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const out = resolve(flag('out', fileURLToPath(new URL('../public/data/forest.bin', import.meta.url))));

const start = performance.now();
const seconds = () => `${((performance.now() - start) / 1000).toFixed(0)} s`;
const valley = createValley();
const { land } = valley;
const east = flag('part', 'valley') === 'east';
const stand = growStands(valley, {
  ...(east ? { bounds: EAST_LAND } : {}),
  seed: Number(flag('seed', 1775)),
  onYear: (year, living) => year % 50 === 0 && console.log(`${year}: ${living} trees, ${seconds()}`),
});
// The coarse site map can miss a ledge or a wet edge, so ask the land itself once more.
stand.trees = stand.trees.filter((t) => land.waterAt(t.x, t.z) === null && slopeAt(land, t.x, t.z) <= MAX_SLOPE);
const sample = sampleStand(stand, land, Number(flag('budget', east ? 9000 : 28000)));
const budget = Number(flag('budget', east ? 9000 : 28000));
const frame = east ? { x: (EAST_LAND.x0 + EAST_LAND.x1) / 2, z: (EAST_LAND.z0 + EAST_LAND.z1) / 2, half: 1060 } : undefined;
const older = flag('keep', null);
const unpack = (b) => decodeForest(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
let bytes = encodeForest({ year: stand.year, ...sample }, frame);
if (older) bytes = encodeForest(graft(unpack(readFileSync(older)), unpack(bytes), budget));
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, bytes);
console.log(`${stand.trees.length} trees grown; kept ${sample.trees.length} trees, ${sample.snags.length} snags, ${sample.logs.length} logs`);
console.log(`${out}: ${(bytes.length / 1024).toFixed(0)} KB, sha256 ${createHash('sha256').update(bytes).digest('hex').slice(0, 16)}, ${seconds()}`);
