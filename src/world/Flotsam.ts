import * as THREE from 'three/webgpu';
import type { Season } from '../sim/Types';
import { brookRise } from './BrookMaterial';
import { makeInstanced } from './FoliageRenderer';
import type { TerrainMesh } from './TerrainMesh';

const COUNT = 90;
/** Flotsam is kept within this far (m) of the walker. */
const RANGE = 38;

interface Fleck {
  x: number;
  z: number;
  /** Share of the way from the middle to the edge, −1 … 1. */
  side: number;
  spin: number;
  turn: number;
  size: number;
  leaf: boolean;
  /** Seconds until it sinks or is stranded. */
  life: number;
}

const LEAVES = [0xb5542a, 0xc98a2e, 0xa8402a, 0x8a6a3a, 0xd0a93c];

/** Leaves, and flecks of foam from the riffles, that show which way the water goes: quick down the middle, idling in the pools. */
export class Flotsam {
  readonly mesh: THREE.InstancedMesh;
  private readonly terrain: TerrainMesh;
  private readonly flecks: Fleck[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly at = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  private readonly tint = new THREE.Color();

  constructor(terrain: TerrainMesh) {
    this.terrain = terrain;
    const shape = new THREE.CircleGeometry(1, 6).rotateX(-Math.PI / 2);
    this.mesh = makeInstanced(shape, new THREE.MeshStandardMaterial({ roughness: 0.8, side: THREE.DoubleSide }), COUNT);
    this.mesh.renderOrder = 3;
    this.mesh.name = 'flotsam';
  }

  private launch(eye: THREE.Vector3, season: Season, anywhere: boolean): Fleck | null {
    const { brook, land } = this.terrain;
    const z = eye.z + (Math.random() * 2 - 1) * RANGE;
    const s = brook.at(brook.axisX(z), z);
    if (land.stillness(z) > 0.3) return null;
    const fast = brook.motion(s, land.flow).froude;
    const leaf = Math.random() < (season === 'autumn' ? 0.75 : season === 'summer' ? 0.25 : 0.12);
    // Foam is born where water breaks.
    if (!leaf && !anywhere && fast < 0.4) return null;
    const side = (Math.random() * 2 - 1) * 0.8;
    const half = s.half * side;
    const x = brook.axisX(z) - s.dirZ * half;
    return { x, z: z + s.dirX * half, side, spin: (Math.random() - 0.5) * 1.6, turn: Math.random() * 6.28, size: leaf ? 0.03 + Math.random() * 0.03 : 0.008 + Math.random() ** 2 * 0.03, leaf, life: 12 + Math.random() * 40 };
  }

  tick(dt: number, eye: THREE.Vector3, season: Season): void {
    const { brook, land } = this.terrain;
    const close = this.terrain.distanceToStream(eye.x, eye.z) < RANGE;
    this.mesh.visible = close;
    if (!close) {
      this.flecks.length = 0;
      return;
    }
    const empty = this.flecks.length === 0;
    for (let tries = empty ? COUNT * 2 : 2; tries > 0 && this.flecks.length < COUNT; tries--) {
      const f = this.launch(eye, season, empty);
      if (f) this.flecks.push(f);
    }
    let n = 0;
    for (let i = this.flecks.length - 1; i >= 0; i--) {
      const f = this.flecks[i];
      const s = brook.at(f.x, f.z);
      const { speed, froude } = brook.motion(s, land.flow, land.rise, land.stillness(f.z));
      // Water drags on its banks: it runs half as fast again as the mean in the middle, and turns slowly back along the sides of a pool.
      const pace = speed * (1.5 - 1.7 * f.side * f.side * (1 - 0.5 * froude));
      const want = s.half * f.side * 0.92;
      const in_ = (want - s.across) * 0.6;
      f.x += (s.dirX * pace - s.dirZ * in_) * dt;
      f.z += (s.dirZ * pace + s.dirX * in_) * dt;
      f.side += (Math.random() - 0.5 - s.bend * 0.1) * 0.25 * dt;
      f.side = Math.max(-0.9, Math.min(0.9, f.side));
      f.turn += f.spin * (0.25 + speed) * dt;
      f.life -= dt * (f.leaf ? 1 : 1.6);
      if (f.life <= 0 || Math.abs(f.z - eye.z) > RANGE + 6 || land.stillness(f.z) > 0.5) {
        this.flecks.splice(i, 1);
        continue;
      }
      const shown = Math.min(1, f.life / 2);
      this.at.set(f.x, s.level + brookRise.value + 0.012, f.z);
      this.q.setFromAxisAngle(this.up, f.turn);
      this.m.compose(this.at, this.q, this.scale.set(f.size * (f.leaf ? 1.5 : 1) * shown, 1, f.size * shown));
      this.mesh.setMatrixAt(n, this.m);
      this.mesh.setColorAt(n++, f.leaf ? this.tint.setHex(LEAVES[i % LEAVES.length]) : this.tint.setRGB(0.5, 0.5, 0.45));
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
