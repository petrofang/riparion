import * as THREE from 'three/webgpu';

const REGION = 300;
/** How near (m) a region must come for its stones and stubs to be seen at all. */
const SEEN = 320;

/** Things scattered over the whole country, batched by region so that only those near by and in view are drawn. */
export class Regions {
  readonly group = new THREE.Group();
  private readonly meshes: THREE.InstancedMesh[] = [];
  private readonly seen: number;

  constructor(seen = SEEN) {
    this.seen = seen;
  }

  /** Deals a filled batch out to the regions its things stand in. The batch itself is not drawn. */
  add(all: THREE.InstancedMesh): void {
    const places = new Map<string, number[]>();
    for (let i = 0; i < all.count; i++) {
      const key = `${Math.floor(all.instanceMatrix.array[i * 16 + 12] / REGION)},${Math.floor(all.instanceMatrix.array[i * 16 + 14] / REGION)}`;
      const list = places.get(key);
      if (list) list.push(i);
      else places.set(key, [i]);
    }
    const own = Object.entries(all.geometry.attributes).filter(([, a]) => a instanceof THREE.InstancedBufferAttribute) as Array<[string, THREE.InstancedBufferAttribute]>;
    const take = (from: THREE.InstancedBufferAttribute, list: number[]) => {
      const n = from.itemSize;
      const out = new Float32Array(list.length * n);
      list.forEach((i, k) => out.set(from.array.subarray(i * n, i * n + n), k * n));
      return new THREE.InstancedBufferAttribute(out, n);
    };
    for (const list of places.values()) {
      let { geometry } = all;
      if (own.length) {
        geometry = new THREE.BufferGeometry();
        geometry.setIndex(all.geometry.index);
        for (const [name, a] of Object.entries(all.geometry.attributes)) geometry.setAttribute(name, a instanceof THREE.InstancedBufferAttribute ? take(a, list) : a);
      }
      const mesh = new THREE.InstancedMesh(geometry, all.material, list.length);
      mesh.instanceMatrix = take(all.instanceMatrix, list);
      if (all.instanceColor) mesh.instanceColor = take(all.instanceColor, list);
      mesh.castShadow = all.castShadow;
      mesh.receiveShadow = all.receiveShadow;
      mesh.visible = false;
      mesh.computeBoundingSphere();
      this.meshes.push(mesh);
      this.group.add(mesh);
    }
  }

  update(eye: THREE.Vector3): void {
    for (const m of this.meshes) m.visible = m.boundingSphere!.distanceToPoint(eye) < this.seen;
  }
}
