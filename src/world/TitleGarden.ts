import * as THREE from 'three/webgpu';
import { normalViewGeometry } from 'three/tsl';
import floraData from '../data/flora.json';
import type { FloraRecord } from '../nature/types';
import { windMaterial } from './FoliageRenderer';
import { milkweedHeads } from './understory/Herbs';
import { buildPlant } from './understory/PlantModels';

/** A flower head a butterfly may settle on, in metres from the foot of the sign: right, up and toward the viewer. */
export interface Bloom {
  at: THREE.Vector3;
  r: number;
}

const WILD = (floraData.flora as unknown as FloraRecord[]).find((r) => r.id === 'canada_goldenrod')!;
/** In better light than the woods have to give. */
const GOLDENROD: FloraRecord = { ...WILD, colors: { ...WILD.colors, flower: '#f0c62c' } };
/** Scenery so far: the valley has no milkweed for the field book yet. */
const MILKWEED: FloraRecord = {
  ...GOLDENROD, id: 'common_milkweed', name: 'Common Milkweed', latin: 'Asclepias syriaca', heightCm: 105,
  colors: { leaf: '#7f9a63', flower: '#dd9db6', fruit: '#8a9070', autumn: '#b0a050' }, flowerShape: 'ball', leafShape: 'oval',
};

/** Clumps as [right, toward the viewer, size, turn]. They stand in the sun at either side of the pull-in. */
const MILKWEEDS: ReadonlyArray<readonly [number, number, number, number]> = [[-1.3, 0.55, 0.95, 0.6], [-1.72, 0.2, 0.84, 2.9]];
const GOLDENRODS: ReadonlyArray<readonly [number, number, number, number]> = [
  [1.24, 0.55, 0.86, 0.2], [1.42, 0.3, 1, 2.2], [1.62, 0.5, 0.9, 4.0], [1.5, 0.85, 0.72, 5.1], [1.8, 0.2, 1.04, 1.2], [1.95, 0.6, 0.8, 3.1], [1.2, 0.9, 0.62, 0.9],
  [-2.05, 0.6, 0.8, 3.3], [-2.25, 0.35, 0.95, 1.1], [-1.95, 0.9, 0.66, 5.0],
];

/** The highest points of a plant, each some way from the last. */
function peaks(g: THREE.BufferGeometry, count: number, apart: number): THREE.Vector3[] {
  const pos = g.attributes.position;
  const all = Array.from({ length: pos.count }, (_, i) => i).sort((a, b) => pos.getY(b) - pos.getY(a));
  const out: THREE.Vector3[] = [];
  for (const i of all) {
    const v = new THREE.Vector3().fromBufferAttribute(pos, i);
    if (out.every((o) => Math.hypot(o.x - v.x, o.z - v.z) > apart)) out.push(v);
    if (out.length === count) break;
  }
  return out;
}

/** Milkweed and goldenrod in flower beside the sign. */
export class TitleGarden {
  readonly milkweed: Bloom[] = [];
  readonly goldenrod: Bloom[] = [];
  private readonly parent: THREE.Group;
  private readonly meshes: THREE.Mesh[] = [];
  private readonly material = windMaterial(0.012);

  constructor(parent: THREE.Group, groundAt: (right: number, toward: number) => number) {
    this.parent = parent;
    this.material.normalNode = normalViewGeometry;
    const weed = buildPlant(MILKWEED, 'near', 'bloom');
    const rod = buildPlant(GOLDENROD, 'near', 'bloom');
    for (const [x, z, size, turn] of MILKWEEDS) {
      const mesh = this.stand(weed, x, groundAt(x, z), z, size, turn);
      for (const { at, r } of milkweedHeads(MILKWEED.heightCm / 100)) this.milkweed.push({ at: new THREE.Vector3(...at).applyMatrix4(mesh.matrix), r: r * size });
    }
    const tops = peaks(rod, 3, 0.09);
    for (const [x, z, size, turn] of GOLDENRODS) {
      const mesh = this.stand(rod, x, groundAt(x, z), z, size, turn);
      for (const top of tops) this.goldenrod.push({ at: top.clone().applyMatrix4(mesh.matrix), r: 0 });
    }
  }

  private stand(g: THREE.BufferGeometry, x: number, y: number, z: number, size: number, turn: number): THREE.Mesh {
    const mesh = new THREE.Mesh(g, this.material);
    mesh.position.set(x, y, z);
    mesh.rotation.y = turn;
    mesh.scale.setScalar(size);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.updateMatrix();
    this.parent.add(mesh);
    this.meshes.push(mesh);
    return mesh;
  }

  dispose(): void {
    for (const mesh of this.meshes) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
    }
    this.material.dispose();
  }
}
