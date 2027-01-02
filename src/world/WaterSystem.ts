import * as THREE from 'three/webgpu';
import { brookMaterial, brookRise } from './BrookMaterial';
import { riseFor, type Station } from '../nature/Brook';
import { clamp, type WatershedSim } from '../sim/WatershedSim';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Tile } from '../sim/Types';
import { HALF_EXTENT, fbm, tileAt, tileCenterXZ, type TerrainMesh } from './TerrainMesh';
import { makeInstanced, tintable } from './FoliageRenderer';

const ACROSS = 14;
/** Half-width (m) of the sheet of water. The ground stands above its edges except in flood. */
const HALF_WIDTH = 4.4;
const MAX_STONES = 1500;
const MAX_COBBLES = 2400;
const COBBLES_PER_RIFFLE = 70;
const MAX_RIPPLES = 96;
const LOGS_PER_DAM = 40;
const MAX_DAM_LOGS = LOGS_PER_DAM * 4;

/** 0 = murky/stagnant, 1 = clear and oxygen-rich. */
function waterQuality(tile: Tile): number {
  const w = tile.water!;
  return clamp((1 - w.turbidity / 0.65) * 0.55 + clamp((w.summerDO - 4) / 6) * 0.45);
}

function hash(seed: number): number {
  const v = Math.sin(seed * 12.9898) * 43758.5453;
  return v - Math.floor(v);
}

/** Smooth, slightly flattened river stone with a noise-displaced surface. */
export function cobbleGeometry(detail = 3): THREE.BufferGeometry {
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(0.24, detail);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  g = mergeVertices(g);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    v.multiplyScalar(0.88 + fbm(v.x * 5 + 3, v.z * 5 + v.y * 4) * 0.24);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

interface Ripple {
  x: number;
  y: number;
  z: number;
  age: number;
  life: number;
  size: number;
  strength: number;
}

export class WaterSystem {
  readonly group = new THREE.Group();
  private readonly sim: WatershedSim;
  private readonly terrain: TerrainMesh;
  private readonly surface: THREE.Mesh;
  private readonly vertexTiles: Tile[] = [];
  private readonly targetQuality: Float32Array;
  private readonly stations: Station[] = [];
  private readonly stones: THREE.InstancedMesh;
  /** Flow the surface was last worked out for. */
  private shownFlow = NaN;
  private readonly cobbles: THREE.InstancedMesh;
  private readonly damLogs: THREE.InstancedMesh;
  private readonly damMud: THREE.InstancedMesh;
  private readonly rippleMesh: THREE.InstancedMesh;
  private readonly ripples: Ripple[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly riffleAnchors = new Map<string, [number, number]>();

  constructor(sim: WatershedSim, terrain: TerrainMesh) {
    this.sim = sim;
    this.terrain = terrain;
    const geometry = this.buildRibbon();
    const count = geometry.attributes.position.count;
    this.targetQuality = new Float32Array(count);

    this.surface = new THREE.Mesh(geometry, brookMaterial());
    this.surface.receiveShadow = true;
    this.surface.renderOrder = 2;
    this.surface.name = 'stream-surface';

    this.cobbles = makeInstanced(...tintable(cobbleGeometry(), 0.55), MAX_COBBLES);
    this.cobbles.castShadow = true;
    this.cobbles.receiveShadow = true;

    this.stones = makeInstanced(...tintable(cobbleGeometry(), 0.88), MAX_STONES);
    this.stones.castShadow = true;
    this.stones.receiveShadow = true;
    this.layStones();

    const log = new THREE.CylinderGeometry(0.06, 0.08, 1.7, 7, 1).rotateZ(Math.PI / 2);
    this.damLogs = makeInstanced(...tintable(log, 0.95), MAX_DAM_LOGS);
    this.damLogs.castShadow = true;
    this.damLogs.receiveShadow = true;
    this.damMud = makeInstanced(
      new THREE.SphereGeometry(1, 16, 10).scale(1.9, 0.32, 0.55),
      new THREE.MeshStandardMaterial({ color: 0x3e3226, roughness: 1 }),
      4,
    );
    this.damMud.receiveShadow = true;

    this.rippleMesh = makeInstanced(
      new THREE.RingGeometry(0.82, 1, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      MAX_RIPPLES,
    );
    this.rippleMesh.renderOrder = 3;

    this.group.add(this.surface, this.stones, this.cobbles, this.damLogs, this.damMud, this.rippleMesh);
    this.update(true);
  }

  private buildRibbon(): THREE.BufferGeometry {
    const { brook, land } = this.terrain;
    // A point every 1.5 m is ample, but the lip of the falls needs all of them.
    const line = brook.points;
    const positions: number[] = [];
    const uvs: number[] = [];
    const lies: number[] = [];
    const indices: number[] = [];
    line.forEach(([px, pz], i) => {
      const s = brook.at(px, pz);
      this.stations.push(s);
      const tile = this.nearestStreamTile(px, THREE.MathUtils.clamp(pz, -HALF_EXTENT + 0.01, HALF_EXTENT - 0.01));
      for (let j = 0; j <= ACROSS; j++) {
        // Closer together in the channel than out on the banks.
        const u = (j / ACROSS) * 2 - 1;
        const off = Math.sign(u) * (0.55 * Math.abs(u) + 0.45 * u * u) * HALF_WIDTH;
        const wx = px - s.dirZ * off;
        const wz = pz + s.dirX * off;
        positions.push(wx, Math.max(s.level, land.brookLevel(wx, wz) - land.rise), wz);
        uvs.push(off, i * 1.5);
        lies.push(s.level - land.height(wx, wz), land.inPond(wx, wz), land.stillness(wz));
        this.vertexTiles.push(tile);
      }
      if (i === line.length - 1) return;
      for (let j = 0; j < ACROSS; j++) {
        const a = i * (ACROSS + 1) + j;
        const b = a + ACROSS + 1;
        indices.push(a, a + 1, b, b, a + 1, b + 1);
      }
    });
    const g = new THREE.BufferGeometry();
    const count = positions.length / 3;
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setAttribute('lies', new THREE.Float32BufferAttribute(lies, 3));
    g.setAttribute('moves', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    g.setAttribute('quality', new THREE.BufferAttribute(new Float32Array(count), 1));
    g.setIndex(indices);
    g.computeVertexNormals();
    return g;
  }

  /** Works out how the water moves at every point for the flow there is. */
  private stir(flow: number): void {
    this.shownFlow = flow;
    const { brook, land } = this.terrain;
    const rise = riseFor(flow);
    const moves = this.surface.geometry.attributes.moves as THREE.BufferAttribute;
    const places = this.surface.geometry.attributes.uv as THREE.BufferAttribute;
    const built = this.builtRiffles;
    this.stations.forEach((s, i) => {
      const [x, z] = brook.points[i];
      const m = brook.motion(s, flow, rise, land.stillness(z));
      // Water coming down a ledge is white however much of it there is.
      let f = Math.max(m.froude, 1.2 * THREE.MathUtils.smoothstep(s.slope, 0.12, 0.6));
      for (const [ax, az] of built) f = Math.max(f, 0.75 * Math.exp(-(((ax - x) ** 2 + (az - z) ** 2) / 7)));
      for (let j = 0; j <= ACROSS; j++) {
        const k = i * (ACROSS + 1) + j;
        const off = Math.abs(places.getX(k)) / (s.half + rise * 1.6);
        const slack = Math.max(0.12, 1.4 * (1 - 0.8 * off * off));
        moves.setXY(k, Math.min(3, m.speed * slack), f * Math.max(0.25, 1.1 - 0.5 * off * off));
      }
    });
    moves.needsUpdate = true;
  }

  /** Where riffles have been built by hand. */
  get builtRiffles(): Array<[number, number]> {
    return this.sim.streamPath.filter((t) => t.hasRiffle).map((t) => this.riffleAt(t));
  }

  private riffleAt(tile: Tile): [number, number] {
    return this.riffleAnchors.get(`${tile.x},${tile.z}`) ?? this.nearestChannelPoint(...tileCenterXZ(tile.x, tile.z));
  }

  /** Stones of every size on the brook's own riffles, with the largest standing out of it at low water. */
  private layStones(): void {
    const { brook, land } = this.terrain;
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const color = new THREE.Color();
    let n = 0;
    for (let i = 0; i < brook.points.length && n < MAX_STONES; i++) {
      const [px, pz] = brook.points[i];
      const s = this.stations[i];
      const rough = THREE.MathUtils.smoothstep(s.slope, 0.012, 0.05);
      if (Math.abs(pz) > 560 || land.stillness(pz) > 0.1) continue;
      for (let k = 0; k < 7 && n < MAX_STONES; k++) {
        const r = (c: number) => hash(i * 7.31 + k * 78.233 + c * 37.719);
        if (r(1) > 0.06 + 0.62 * rough) continue;
        const off = (r(2) * 2 - 1) * (s.half + 0.7);
        const x = px - s.dirZ * off + s.dirX * (r(3) - 0.5) * 1.5;
        const z = pz + s.dirX * off + s.dirZ * (r(3) - 0.5) * 1.5;
        const size = (0.3 + r(4) ** 4 * 2.1) * (pz < -160 ? 1.5 : 1);
        e.set((r(5) - 0.5) * 0.5, r(6) * 6.28, (r(7) - 0.5) * 0.5);
        this.m.compose(new THREE.Vector3(x, land.height(x, z) - 0.01 * size, z), q.setFromEuler(e), new THREE.Vector3(size * (1 + 0.6 * r(8)), size * (0.38 + 0.4 * r(9)), size));
        this.stones.setMatrixAt(n, this.m);
        this.stones.setColorAt(n++, color.setHSL(0.08 + r(10) * 0.05, 0.05 + r(11) * 0.1, 0.3 + r(12) * 0.24));
      }
    }
    this.stones.count = n;
    this.stones.computeBoundingSphere();
  }

  private nearestStreamTile(wx: number, wz: number): Tile {
    const cell = tileAt(wx, wz);
    let best = this.sim.streamPath[0];
    let bestD = Infinity;
    for (const t of this.sim.streamPath) {
      const [cx, cz] = tileCenterXZ(t.x, t.z);
      let d = (cx - wx) ** 2 + (cz - wz) ** 2;
      if (cell && t.x === cell[0] && t.z === cell[1]) d *= 0.5;
      if (d < bestD) {
        bestD = d;
        best = t;
      }
    }
    return best;
  }

  /** Pulls the latest water quality into GPU attributes (animated in `tick`). */
  update(immediate = false): void {
    const q = this.surface.geometry.attributes.quality as THREE.BufferAttribute;
    this.vertexTiles.forEach((tile, i) => {
      this.targetQuality[i] = waterQuality(tile);
      if (immediate) q.setX(i, this.targetQuality[i]);
    });
    q.needsUpdate = true;
    this.rebuildCobbles();
    this.rebuildDams();
    this.stir(this.terrain.land.flow);
  }

  /** Remembers where the player stacked the first cobbles so the riffle forms there. */
  setRiffleAnchor(tile: Tile, wx: number, wz: number): void {
    this.riffleAnchors.set(`${tile.x},${tile.z}`, [wx, wz]);
  }

  private rebuildCobbles(): void {
    const quat = new THREE.Quaternion();
    const euler = new THREE.Euler();
    const color = new THREE.Color();
    let n = 0;
    for (const tile of this.sim.streamPath) {
      if (!tile.hasRiffle) continue;
      const [cx, cz] = tileCenterXZ(tile.x, tile.z);
      const [ax, az] = this.riffleAnchors.get(`${tile.x},${tile.z}`) ?? this.nearestChannelPoint(cx, cz);
      const dir = this.flowDirectionAt(ax, az);
      const seed = tile.x * 31 + tile.z * 17;
      for (let k = 0; k < COBBLES_PER_RIFFLE && n < MAX_COBBLES; k++) {
        const r = (s: number) => hash(seed + k * 78.233 + s * 37.719);
        // A riffle is a band of stones across the channel, a few metres long.
        const along = (r(1) - 0.5) * 5;
        const across = (r(2) - 0.5) * 4.6;
        const wx = ax + dir.x * along - dir.y * across;
        const wz = az + dir.y * along + dir.x * across;
        const bed = this.terrain.heightAt(wx, wz);
        const waterY = this.terrain.waterLevelAt(wz, wx);
        const s = 0.45 + r(3) * r(3) * 1.6;
        const y = Math.max(bed, waterY - 0.45) + 0.05 * s;
        euler.set((r(4) - 0.5) * 0.5, r(5) * Math.PI, (r(6) - 0.5) * 0.5);
        quat.setFromEuler(euler);
        this.m.compose(new THREE.Vector3(wx, y, wz), quat, new THREE.Vector3(s * 1.25, s * 0.55, s));
        this.cobbles.setMatrixAt(n, this.m);
        // Wet granite and iron-stained sandstone.
        color.setHSL(0.07 + r(7) * 0.06, 0.08 + r(8) * 0.12, 0.36 + r(9) * 0.16);
        this.cobbles.setColorAt(n, color);
        n++;
      }
    }
    this.cobbles.count = n;
    this.cobbles.instanceMatrix.needsUpdate = true;
    if (this.cobbles.instanceColor) this.cobbles.instanceColor.needsUpdate = true;
  }

  /** Closest point on the stream centreline to a world position. */
  nearestChannelPoint(wx: number, wz: number): [number, number] {
    let best = this.terrain.centerline[0];
    let bestD = Infinity;
    for (const p of this.terrain.centerline) {
      const d = (p.x - wx) ** 2 + (p.y - wz) ** 2;
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return [best.x, best.y];
  }

  /** Direction of flow at a world position (unit XZ). */
  flowDirectionAt(wx: number, wz: number): THREE.Vector2 {
    const line = this.terrain.centerline;
    let best = 0;
    let bestD = Infinity;
    line.forEach((p, i) => {
      const d = (p.x - wx) ** 2 + (p.y - wz) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    const a = line[Math.max(0, best - 1)];
    const b = line[Math.min(line.length - 1, best + 1)];
    return new THREE.Vector2(b.x - a.x, b.y - a.y).normalize();
  }

  private rebuildDams(): void {
    const quat = new THREE.Quaternion();
    const euler = new THREE.Euler();
    const tint = new THREE.Color();
    let n = 0;
    let mud = 0;
    for (const tile of this.sim.streamPath) {
      if (!tile.hasDam || mud >= 4) continue;
      const [tcx, tcz] = tileCenterXZ(tile.x, tile.z);
      const [cx, cz] = this.nearestChannelPoint(tcx, tcz);
      const dir = this.flowDirectionAt(cx, cz);
      const across = Math.atan2(dir.x, dir.y) + Math.PI / 2;
      const waterY = this.terrain.waterLevelAt(cz);
      euler.set(0, across, 0);
      this.m.compose(new THREE.Vector3(cx, waterY - 0.15, cz), quat.setFromEuler(euler), new THREE.Vector3(2.6, 2.2, 2.4));
      this.damMud.setMatrixAt(mud++, this.m);
      for (let k = 0; k < LOGS_PER_DAM && n < MAX_DAM_LOGS; k++) {
        const r = (s: number) => hash(tile.x * 13 + tile.z * 7 + k * 3.1 + s);
        const layer = Math.floor(k / 9);
        const off = (r(1) - 0.5) * 3.6;
        const along = (r(2) - 0.5) * 1.1;
        const x = cx + Math.cos(across) * off + dir.x * along;
        const z = cz - Math.sin(across) * off + dir.y * along;
        euler.set((r(3) - 0.5) * 0.5, across + (r(4) - 0.5) * 0.9, (r(5) - 0.5) * 0.35);
        const s = 1.2 + r(6) * 1.4;
        const girth = 1.0 + r(7) * 1.2;
        this.m.compose(new THREE.Vector3(x, waterY + 0.02 + layer * 0.16, z), quat.setFromEuler(euler), new THREE.Vector3(s, girth, girth));
        this.damLogs.setMatrixAt(n, this.m);
        // Freshly peeled sticks are pale; older ones weather grey-brown.
        tint.setHSL(0.08, 0.15 + r(8) * 0.15, r(9) < 0.25 ? 0.62 : 0.36 + r(9) * 0.1);
        this.damLogs.setColorAt(n, tint);
        n++;
      }
    }
    this.damLogs.count = n;
    this.damMud.count = mud;
    this.damLogs.instanceMatrix.needsUpdate = true;
    this.damMud.instanceMatrix.needsUpdate = true;
    if (this.damLogs.instanceColor) this.damLogs.instanceColor.needsUpdate = true;
  }

  /** Spawns an expanding ring on the water surface (dragonfly dips, trout splashes, riffle boils). */
  spawnRipple(x: number, z: number, size = 0.6, strength = 0.35): void {
    if (this.ripples.length >= MAX_RIPPLES) this.ripples.shift();
    this.ripples.push({ x, y: this.terrain.waterLevelAt(z, x) + 0.03, z, age: 0, life: 1.4 + size, size, strength });
  }

  waterLevelAt(z: number): number {
    return this.terrain.waterLevelAt(z);
  }

  /** Brings the brook up or down to a flow (m³/s), at once or over some seconds. */
  run(flow: number, share: number): void {
    const { land } = this.terrain;
    land.flow += (flow - land.flow) * share;
    land.rise = riseFor(land.flow);
    brookRise.value = land.rise;
    if (!(Math.abs(land.flow - this.shownFlow) < 0.04 * this.shownFlow)) this.stir(land.flow);
  }

  tick(dt: number): void {
    const q = this.surface.geometry.attributes.quality as THREE.BufferAttribute;
    const k = 1 - Math.exp(-dt * 1.5);
    let changed = false;
    for (let i = 0; i < q.count; i++) {
      const dq = this.targetQuality[i] - q.getX(i);
      if (Math.abs(dq) > 1e-4) {
        q.setX(i, q.getX(i) + dq * k);
        changed = true;
      }
    }
    if (changed) q.needsUpdate = true;

    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      r.age += dt;
      if (r.age >= r.life) this.ripples.splice(i, 1);
    }
    const c = new THREE.Color();
    const scale = new THREE.Vector3();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    this.ripples.forEach((r, i) => {
      const t = r.age / r.life;
      const radius = r.size * (0.15 + Math.sqrt(t) * 1.6);
      this.m.compose(pos.set(r.x, r.y, r.z), quat, scale.set(radius, 1, radius));
      this.rippleMesh.setMatrixAt(i, this.m);
      // Additive blending: fading toward black fades the ring out.
      const a = r.strength * (1 - t) * (1 - t);
      this.rippleMesh.setColorAt(i, c.setRGB(a * 0.8, a * 0.86, a * 0.9));
    });
    this.rippleMesh.count = this.ripples.length;
    this.rippleMesh.instanceMatrix.needsUpdate = true;
    if (this.rippleMesh.instanceColor) this.rippleMesh.instanceColor.needsUpdate = true;
  }
}
