import * as THREE from 'three/webgpu';
import { float, mix, positionWorld, smoothstep as between, uniform } from 'three/tsl';
import { COUNTRY, FAR_PLACES, POND_LEVEL, canopyAt, canopyLeft, meadowAt, pondShore } from '../nature/Country';
import { LAND_HALF, type Land } from '../nature/Land';
import { clamp01, fbm, hash2, smoothstep } from '../nature/noise';
import { distantMaterial } from './GroundMaterial';
import { iceLine } from './weather/WeatherNodes';

/** Spacing (m) of the survey, and of the ridges past it. */
const CELL = 20;
const RIDGE_CELL = 80;
const RIDGES_OUT = 1900;
/** Ground drawn as closely as the survey: the whole of it, and a strip to the west where trees stand one by one. */
const CLOSE = { ...COUNTRY, x0: COUNTRY.x0 - 480 };
/** Side (m) of a piece that is drawn or skipped as a whole. */
const PIECE = 1040;

const COLORS = {
  hardwood: new THREE.Color(0x5f8040),
  spruce: new THREE.Color(0x4a6b45),
  scrub: new THREE.Color(0x4f5b38),
  rock: new THREE.Color(0x84806f),
  meadow: new THREE.Color(0x98a04c),
  shore: new THREE.Color(0x6c7845),
};

/** The country seen from the valley but not walked: forest by its tops, open meadow, bare rock, Long Pond, and ridge past ridge. */
export class FarCountry {
  readonly group = new THREE.Group();
  private readonly land: Land;

  constructor(land: Land) {
    this.land = land;
    this.group.name = 'far country';
    const material = distantMaterial();
    const edge = LAND_HALF;
    for (let z = COUNTRY.z0; z < COUNTRY.z1; z += PIECE) {
      for (let x = CLOSE.x0; x < CLOSE.x1; x += PIECE) {
        const inside = (cx: number, cz: number) => Math.abs(cx) < edge && Math.abs(cz) < edge;
        this.sheet(x, z, Math.min(PIECE, CLOSE.x1 - x), Math.min(PIECE, COUNTRY.z1 - z), CELL, material, inside);
      }
    }
    const out = { x0: CLOSE.x0 - RIDGES_OUT, z0: COUNTRY.z0 - RIDGES_OUT, x1: COUNTRY.x1 + RIDGES_OUT, z1: COUNTRY.z1 + RIDGES_OUT };
    const surveyed = (cx: number, cz: number) => cx > CLOSE.x0 && cx < CLOSE.x1 && cz > COUNTRY.z0 && cz < COUNTRY.z1;
    const side = RIDGE_CELL * 32;
    for (let z = out.z0; z < out.z1; z += side) for (let x = out.x0; x < out.x1; x += side) this.sheet(x, z, Math.min(side, out.x1 - x), Math.min(side, out.z1 - z), RIDGE_CELL, material, surveyed);
    this.group.add(this.pond());
  }

  /** One piece of country, leaving out the cells whose middle `skip` says belong to something else. */
  private sheet(x0: number, z0: number, w: number, d: number, step: number, material: THREE.Material, skip: (x: number, z: number) => boolean): void {
    const nx = Math.round(w / step);
    const nz = Math.round(d / step);
    const index: number[] = [];
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        if (skip(x0 + (i + 0.5) * step, z0 + (j + 0.5) * step)) continue;
        const a = j * (nx + 1) + i;
        index.push(a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2);
      }
    }
    if (!index.length) return;
    const { land } = this;
    const count = (nx + 1) * (nz + 1);
    const pos = new Float32Array(count * 3);
    const color = new Float32Array(count * 3);
    const wood = new Float32Array(count * 2);
    const c = new THREE.Color();
    for (let j = 0; j <= nz; j++) {
      for (let i = 0; i <= nx; i++) {
        const k = (j * (nx + 1) + i) * 3;
        // Set a little off the square, or the country would show its rows and columns. Edges stay, to meet their neighbours.
        const loose = i > 0 && j > 0 && i < nx && j < nz && !skip(x0 + (i - 0.5) * step, z0 + (j - 0.5) * step) && !skip(x0 + (i + 0.5) * step, z0 + (j + 0.5) * step) && !skip(x0 + (i - 0.5) * step, z0 + (j + 0.5) * step) && !skip(x0 + (i + 0.5) * step, z0 + (j - 0.5) * step);
        const x = x0 + i * step + (loose ? (hash2(x0 + i * 7.3, z0 + j * 3.1) - 0.5) * step * 0.62 : 0);
        const z = z0 + j * step + (loose ? (hash2(z0 + j * 5.7, x0 + i * 2.9) - 0.5) * step * 0.62 : 0);
        const ground = land.height(x, z);
        const shore = pondShore(x, z);
        // Real trees stand up to the edge of the valley, and here and there past it; their tops are carried on from there.
        const past = canopyLeft(x, z);
        const bed = shore < 1 ? 3 * (1 - shore) : 0;
        pos.set([x, ground + canopyAt(x, z, ground) * past - bed, z], k);
        const trees = (1 - meadowAt(x, z)) * (1 - smoothstep(200, 222, ground)) * smoothstep(1, 1.2, shore);
        // Pine and hemlock stand among the hardwoods, in some places more than in others.
        wood.set([trees, trees * (1 - smoothstep(92, 120, ground)) * (0.62 + 0.36 * smoothstep(0.3, 0.6, fbm(x * 0.006, z * 0.006)))], (k / 3) * 2);
        this.tint(x, z, ground, shore, c);
        // Between standing trees one sees down to the shaded floor.
        c.multiplyScalar(1 - 0.34 * trees * (1 - past));
        color.set([c.r, c.g, c.b], k);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(color, 3));
    geo.setAttribute('wood', new THREE.BufferAttribute(wood, 2));
    geo.setIndex(index);
    geo.computeVertexNormals();
    this.group.add(new THREE.Mesh(geo, material));
  }

  private tint(x: number, z: number, ground: number, shore: number, out: THREE.Color): void {
    const h = ground + (fbm(x * 0.02 + 31, z * 0.02 - 12) - 0.47) * 24;
    out.copy(COLORS.hardwood).lerp(COLORS.spruce, smoothstep(92, 120, h)).lerp(COLORS.scrub, smoothstep(190, 208, h)).lerp(COLORS.rock, smoothstep(208, 226, h));
    out.lerp(COLORS.meadow, meadowAt(x, z)).lerp(COLORS.shore, 1 - smoothstep(1.05, 1.3, shore));
    out.multiplyScalar(0.8 + 0.4 * clamp01(fbm(x * 0.021, z * 0.021)));
  }

  private pond(): THREE.Mesh {
    const { z } = FAR_PLACES.pond;
    const rows = 48;
    const pos: number[] = [];
    const uv: number[] = [];
    const index: number[] = [];
    for (let j = 0; j <= rows; j++) {
      const at = z - 449 + (898 * j) / rows;
      const half = 105 * Math.sqrt(Math.max(0, 1 - ((at - z) / 450) ** 2)) * 1.06;
      const mid = 1180 + 25 * Math.sin(at / 130);
      pos.push(mid - half, POND_LEVEL, at, mid + half, POND_LEVEL, at);
      uv.push(0, 0.5, 1, 0.5);
      if (j < rows) index.push(j * 2, j * 2 + 2, j * 2 + 1, j * 2 + 1, j * 2 + 2, j * 2 + 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(index);
    geo.computeVertexNormals();
    // So far off and so low, water is all sky. It shows what the haze over it shows, and brighter than the woods round it.
    const sky = uniform(new THREE.Color());
    const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const frozen = between(iceLine.sub(15), iceLine.add(20), positionWorld.y);
    material.colorNode = sky.mul(mix(float(1.25), float(1.7), frozen));
    const mesh = new THREE.Mesh(geo, material);
    mesh.onBeforeRender = (_renderer, scene) => void sky.value.copy((scene.fog as THREE.FogExp2).color);
    mesh.renderOrder = 2;
    mesh.name = 'long pond';
    return mesh;
  }
}
