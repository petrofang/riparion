import * as THREE from 'three/webgpu';
import { float, mix, mx_noise_float, positionWorld, smoothstep, time, uniform, uv, vec3 } from 'three/tsl';
import { VEIL, eastFork } from '../nature/EastFork';
import type { Land } from '../nature/Land';
import type { Tops } from '../nature/Scramble';
import type { StreamPoint } from '../nature/Stream';
import { brookMaterial } from './BrookMaterial';
import { makeInstanced, rnd, tintable } from './FoliageRenderer';
import { boulderGeometry } from './Landscape';
import { MatteMaterial } from './MatteMaterial';
import { Regions } from './Regions';
import { boulderMaterial } from './StoneAndWood';
import { cobbleGeometry } from './WaterSystem';
import { iceLine } from './weather/WeatherNodes';

const ACROSS = 10;
/** Stones at least this size (m) are in the way of the feet. */
const UNDERFOOT = 0.45;
const SPRAY = 26;
/** Half-width (m) of the fall at the lip and at the foot, where it has spread over the rock. */
const SPREAD = [0.55, 1.9] as const;

/** How much water there is for the time of year, 0 (August) – 1 (the April melt). */
const plenty = uniform(0.4);

interface Puff {
  sprite: THREE.Sprite;
  vel: THREE.Vector3;
  age: number;
  life: number;
}

/** The water of the East Fork: its surface from pool to pool, the boulders it goes round, and The Veil. */
export class EastWater {
  readonly group = new THREE.Group();
  /** Where the fall comes down. */
  readonly base: THREE.Vector3;
  private readonly land: Land;
  private readonly puffs: Puff[] = [];
  private readonly stones = new Regions(170);

  constructor(land: Land, tops: Tops) {
    this.land = land;
    this.group.name = 'east water';
    const { points } = eastFork;
    // The fall parts the brook in two.
    const lip = points.findIndex((p, i) => i > 0 && points[i - 1].level - p.level > 5);
    this.ribbon(points.slice(0, lip));
    this.ribbon(points.slice(lip));
    this.base = new THREE.Vector3(points[lip].x, points[lip].level, points[lip].z);
    this.layStones(points, lip, tops);
    this.fall(points[lip - 1], points[lip]);
    this.pool();
    this.mist();
  }

  private ribbon(line: readonly StreamPoint[]): void {
    // Two rows to each point, so that a step is a step and not a ramp.
    const rows = line.flatMap((p, i) => (i < line.length - 1 ? [0, 0.5].map((t) => ({ t, p, q: line[i + 1] })) : [{ t: 0, p, q: p }]));
    const [pos, st, lies, moves, quality, index]: number[][] = [[], [], [], [], [], []];
    rows.forEach(({ t, p, q }, i) => {
      const at = (k: 'x' | 'z' | 'level' | 'half' | 'pool' | 'along' | 'dx' | 'dz') => p[k] + (q[k] - p[k]) * t;
      const slope = Math.max(0, p.level - q.level) / 3;
      const white = 0.14 + 0.34 * (1 - at('pool')) + 1.1 * THREE.MathUtils.smoothstep(slope, 0.1, 0.5);
      const speed = 0.5 + 1.1 * (1 - at('pool')) + 1.2 * THREE.MathUtils.smoothstep(slope, 0.05, 0.4);
      const wide = Math.min(3.6, at('half') + 1.1);
      for (let j = 0; j <= ACROSS; j++) {
        const u = (j / ACROSS) * 2 - 1;
        const off = u * wide;
        const [x, z] = [at('x') - at('dz') * off, at('z') + at('dx') * off];
        const inner = Math.max(0, 1 - (Math.abs(off) / (at('half') + 0.3)) ** 2);
        pos.push(x, at('level'), z);
        st.push(off, at('along'));
        lies.push(at('level') - this.land.height(x, z), 0, 0);
        moves.push(speed * (0.25 + 0.95 * inner), white * (0.4 + 0.7 * inner));
        quality.push(0.94);
        if (i && j) {
          const a = (i - 1) * (ACROSS + 1) + j - 1;
          const b = a + ACROSS + 1;
          index.push(a, a + 1, b, b, a + 1, b + 1);
        }
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(st, 2));
    g.setAttribute('lies', new THREE.Float32BufferAttribute(lies, 3));
    g.setAttribute('moves', new THREE.Float32BufferAttribute(moves, 2));
    g.setAttribute('quality', new THREE.Float32BufferAttribute(quality, 1));
    g.setIndex(index);
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, brookMaterial());
    mesh.receiveShadow = true;
    mesh.renderOrder = 2;
    this.group.add(mesh);
  }

  /** Boulders the brook cannot move: the steps are made of them. */
  private layStones(points: readonly StreamPoint[], lip: number, tops: Tops): void {
    const [cobble, cobbleStone] = tintable(cobbleGeometry(2), 0.88);
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const small: Array<{ m: THREE.Matrix4; color: THREE.Color }> = [];
    // The great ones are broken granite, not yet rolled smooth.
    const great: Array<{ m: THREE.Matrix4; wear: [number, number] }> = [];
    for (let i = 1; i < points.length - 1; i++) {
      const p = points[i];
      if (p.z > 1000 || (i > lip - 4 && i < lip + 5)) continue;
      const fall = points[i - 1].level - points[i + 1].level;
      const rough = THREE.MathUtils.smoothstep(fall, 0.05, 0.5);
      for (let k = 0; k < 8; k++) {
        const r = (c: number) => rnd(i * 7.31 + k * 78.233 + c * 37.719 + 500);
        if (r(1) > 0.09 + 0.72 * rough) continue;
        const off = (r(2) * 2 - 1) * (p.half + 1.1);
        const x = p.x - p.dz * off + p.dx * (r(3) - 0.5) * 3;
        const z = p.z + p.dx * off + p.dz * (r(3) - 0.5) * 3;
        const size = (0.35 + r(4) ** 3 * 2.6) * (0.75 + 0.5 * rough);
        const y = this.land.height(x, z);
        q.setFromEuler(e.set((r(5) - 0.5) * 0.5, r(6) * 6.28, (r(7) - 0.5) * 0.5));
        if (size > 0.85) {
          const s = size * 0.72;
          great.push({ m: new THREE.Matrix4().compose(new THREE.Vector3(x, y - s * 0.12, z), q, new THREE.Vector3(s * (1 + 0.4 * r(8)), s, s)), wear: [0.72 + r(11) * 0.34, 0.25 + r(12) * 0.5] });
          tops.add({ x, z, radius: s * 0.95, top: y + s * 0.5, foot: y });
          continue;
        }
        const [wide, tall] = [size * (1 + 0.5 * r(8)), size * (0.5 + 0.35 * r(9))];
        small.push({ m: new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(wide, tall, size)), color: new THREE.Color().setHSL(0.08 + r(10) * 0.05, 0.05 + r(11) * 0.08, 0.3 + r(12) * 0.22) });
        if (size > UNDERFOOT) tops.add({ x, z, radius: Math.sqrt(wide * size) * 0.5, top: y + tall * 0.46, foot: y });
      }
    }
    const cobbles = makeInstanced(cobble, cobbleStone, small.length);
    small.forEach((s, i) => (cobbles.setMatrixAt(i, s.m), cobbles.setColorAt(i, s.color)));
    const boulders = makeInstanced(boulderGeometry(9.4), boulderMaterial(), great.length);
    boulders.geometry.setAttribute('stone', new THREE.InstancedBufferAttribute(new Float32Array(great.flatMap((g) => g.wear)), 2));
    boulders.instanceColor = null;
    great.forEach((g, i) => boulders.setMatrixAt(i, g.m));
    for (const [mesh, count] of [[cobbles, small.length], [boulders, great.length]] as const) {
      mesh.count = count;
      mesh.castShadow = mesh.receiveShadow = true;
      this.stones.add(mesh);
    }
    this.group.add(this.stones.group);
  }

  /** Height of the cliff as it is drawn: a little less sharp than it is, in facets as large as its plot's (see FINE_GROUND). */
  private drawn(x: number, z: number): number {
    const [fx, fz] = [x, z * 2];
    const [i, j] = [Math.floor(fx), Math.floor(fz)];
    const [tx, tz] = [fx - i, fz - j];
    const at = (a: number, b: number) => this.land.height(i + a, (j + b) / 2);
    const [b, c] = [at(1, 0), at(0, 1)];
    return tx + tz < 1 ? at(0, 0) * (1 - tx - tz) + b * tx + c * tz : at(1, 1) * (tx + tz - 1) + b * (1 - tz) + c * (1 - tx);
  }

  /** The water hangs as the rock lets it: it runs down the steps of the face, and springs clear only under the lip. */
  private fall(top: StreamPoint, foot: StreamPoint): void {
    const [rows, cols] = [46, 9];
    const pos: number[] = [];
    const st: number[] = [];
    const index: number[] = [];
    const { ux, uz } = VEIL;
    for (let i = 0; i <= rows; i++) {
      const t = i / rows;
      const y = top.level + 0.05 + (foot.level - top.level - 0.1) * t;
      const half = SPREAD[0] + (SPREAD[1] - SPREAD[0]) * t ** 0.7;
      for (let j = 0; j <= cols; j++) {
        const u = (j / cols) * 2 - 1;
        const across = u * half + 0.25 * Math.sin(t * 9 + u * 2) * t;
        const [bx, bz] = [top.x + (foot.x - top.x) * t + uz * across, top.z + (foot.z - top.z) * t - ux * across];
        // Out from inside the rock to where its face is at this height.
        let out = 5;
        while (out > -5 && this.drawn(bx + ux * out, bz + uz * out) < y - 0.05) out -= 0.1;
        const clear = 0.16 + 0.75 * Math.sqrt(t) * (1 - smoothUp(0.1, 0.55, t));
        pos.push(bx + ux * (out + clear), y, bz + uz * (out + clear));
        st.push(j / cols, t);
        if (i && j) {
          const a = (i - 1) * (cols + 1) + j - 1;
          const b = a + cols + 1;
          index.push(a, b, a + 1, a + 1, b, b + 1);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(st, 2));
    g.setIndex(index);
    g.computeVertexNormals();
    const at = uv();
    const frozen = smoothstep(iceLine.sub(15), iceLine.add(20), positionWorld.y);
    const moving = time.mul(frozen.oneMinus());
    // Long threads, each falling at its own pace, and the beads they break into.
    const threads = mx_noise_float(vec3(at.x.mul(15), at.y.mul(2.6).sub(moving.mul(0.75)), 3.1)).mul(0.5).add(0.5);
    const beads = mx_noise_float(vec3(at.x.mul(34), at.y.mul(21).sub(moving.mul(2.3)), 7.7)).mul(0.5).add(0.5);
    const white = threads.mul(0.68).add(beads.mul(0.32));
    // Ice builds in columns, each from its own drip, blue in the grooves between and ragged at the sides.
    const columns = mx_noise_float(vec3(at.x.mul(11), at.y.mul(1.7), 1.3)).add(mx_noise_float(vec3(at.x.mul(27), at.y.mul(5), 4.2)).mul(0.45)).mul(0.5).add(0.5);
    const ice = mix(vec3(0.34, 0.47, 0.55), vec3(0.88, 0.93, 0.95), smoothstep(0.24, 0.66, columns));
    // Its edges fray: the threads there are fewer and thinner.
    const middle = float(1).sub(at.x.sub(0.5).abs().mul(2).pow(2));
    const side = smoothstep(0, 0.12, middle);
    const mat = new MatteMaterial({ transparent: true, side: THREE.DoubleSide, depthWrite: false });
    mat.skyNode = mix(float(2.8), float(1.9), smoothstep(iceLine.sub(15), iceLine.add(20), positionWorld.y));
    mat.colorNode = mix(mix(vec3(0.6, 0.62, 0.58), vec3(0.96, 0.97, 0.96), smoothstep(0.35, 0.7, white)), ice, frozen);
    // In August it is a few threads down a dark wall; in April a sheet.
    const gaps = mix(float(0.47), float(0.24), plenty);
    mat.opacityNode = smoothstep(gaps, gaps.add(0.3), white.sub(middle.oneMinus().mul(0.34))).mul(mix(float(0.72), float(0.95), plenty)).mul(side).max(frozen.mul(smoothstep(0.2, 0.34, middle.sub(columns.oneMinus().mul(0.5)).add(0.1))).mul(0.94));
    const mesh = new THREE.Mesh(g, mat);
    mesh.renderOrder = 4;
    this.group.add(mesh);
  }

  private pool(): void {
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const r = uv().sub(0.5).length().mul(2);
    const churn = mx_noise_float(vec3(uv().mul(8), time.mul(1.2))).mul(0.5).add(0.5);
    const frozen = smoothstep(iceLine.sub(15), iceLine.add(20), positionWorld.y);
    mat.colorNode = vec3(0.86, 0.9, 0.9);
    mat.opacityNode = smoothstep(1, 0.15, r).mul(smoothstep(0.42, 0.78, churn)).mul(mix(float(0.35), float(0.75), plenty)).mul(frozen.oneMinus());
    const mesh = new THREE.Mesh(new THREE.CircleGeometry(2.7, 32).rotateX(-Math.PI / 2), mat);
    mesh.position.copy(this.base).add(new THREE.Vector3(VEIL.ux * 1.6, 0.14, VEIL.uz * 1.6));
    mesh.renderOrder = 5;
    this.group.add(mesh);
  }

  private mist(): void {
    const size = 64;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    for (const [t, a] of [[0, 0.8], [0.4, 0.3], [1, 0]]) grad.addColorStop(t, `rgba(255,255,255,${a})`);
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    const map = new THREE.CanvasTexture(c);
    for (let i = 0; i < SPRAY; i++) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, opacity: 0 }));
      sprite.renderOrder = 6;
      this.group.add(sprite);
      const p: Puff = { sprite, vel: new THREE.Vector3(), age: 0, life: 1 };
      this.respawn(p);
      p.age = Math.random() * p.life;
      this.puffs.push(p);
    }
  }

  private respawn(p: Puff): void {
    const r = Math.random;
    p.sprite.position.set(this.base.x + (r() - 0.5) * 3, this.base.y + r() * 3, this.base.z + VEIL.uz * (0.4 + r() * 1.4));
    p.vel.set(VEIL.ux * 0.5 + (r() - 0.5) * 0.9, 0.35 + r() * 0.7, VEIL.uz * (0.5 + r() * 0.8));
    p.age = 0;
    p.life = 2.4 + r() * 2.8;
  }

  /** @param full how full the brooks run, 0 – 1; @param cold whether the fall stands frozen */
  tick(dt: number, eye: THREE.Vector3, daylight: number, full: number, cold: boolean): void {
    plenty.value += (Math.min(1, Math.max(0, full)) - plenty.value) * (1 - Math.exp(-dt * 0.5));
    this.stones.update(eye);
    const near = eye.distanceTo(this.base) < 130;
    for (const p of this.puffs) {
      p.sprite.visible = near && !cold;
      if (!p.sprite.visible) continue;
      p.age += dt;
      if (p.age >= p.life) this.respawn(p);
      p.sprite.position.addScaledVector(p.vel, dt);
      const t = p.age / p.life;
      const size = 1 + t * 3.4;
      p.sprite.scale.set(size, size, 1);
      (p.sprite.material as THREE.SpriteMaterial).opacity = Math.sin(Math.PI * t) * (0.06 + 0.13 * plenty.value) * (0.3 + 0.7 * daylight);
    }
  }
}

const smoothUp = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
