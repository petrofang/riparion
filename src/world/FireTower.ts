import * as THREE from 'three/webgpu';
import { attribute, float, mix, uniform, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Land, PlaceId } from '../nature/Land';
import { CAB, DECK, DOOR, FLIGHTS, FLIGHT_RISE, LANE, RUN, SIDES, Tower, WALK, landmarks, sighted, type Landmark } from '../nature/Tower';
import { snowMask } from './GroundMaterial';
import { MatteMaterial } from './MatteMaterial';
import type { TerrainMesh } from './TerrainMesh';

const STEEL = 0x8f9796;
const TREAD = 0x777d7b;
const PLANK = 0x8b8171;
const PAINT = 0x9aa79b;
const ROOF = 0x51655a;
const IRON = 0x2f3231;
/** Half-width (m) of the frame at the ground and under the walk. */
const FOOT = 3.3;
const HEAD = 2.2;
/** Stairs and braces are left out from farther off than this (m). */
const FINE_RANGE = 420;
const MILE = 1609;
const HEIGHT = { rail: 1.05, sill: 0.95, lintel: 2.05 };

type V = [number, number, number];
/** 0 at night, 1 by day. */
const daylight = uniform(1);

/** Gathers painted boxes into one mesh. Heights are over the foot of the stairs. */
class Smith {
  private readonly parts: THREE.BufferGeometry[] = [];

  /** @param snow how readily snow lies on it */
  add(shape: THREE.BufferGeometry, color: number, snow = 0): void {
    // Every part must be laid out the same way to be joined to the rest.
    const g = shape.index ? shape.toNonIndexed() : shape;
    const c = new THREE.Color(color);
    const n = g.attributes.position.count;
    const paint = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) paint.set([c.r, c.g, c.b, snow], i * 4);
    g.setAttribute('paint', new THREE.BufferAttribute(paint, 4));
    g.deleteAttribute('uv');
    this.parts.push(g);
  }

  box(x: number, y: number, z: number, w: number, h: number, d: number, color: number, snow = 0): void {
    this.add(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color, snow);
  }

  /** A bar from one point to another. */
  bar(a: V, b: V, w: number, color: number, h = w): void {
    const from = new THREE.Vector3(...a);
    const along = new THREE.Vector3(...b).sub(from);
    const length = along.length();
    const g = new THREE.BoxGeometry(w, h, length).translate(0, 0, length / 2);
    const turn = new THREE.Matrix4().lookAt(along, new THREE.Vector3(), Math.abs(along.y) > length * 0.98 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0));
    this.add(g.applyMatrix4(turn).translate(...a), color);
  }

  mesh(material: THREE.Material): THREE.Mesh {
    const m = new THREE.Mesh(mergeGeometries(this.parts), material);
    m.castShadow = m.receiveShadow = true;
    return m;
  }
}

/** Half-width of the frame at a height. */
const girth = (y: number): number => FOOT + (HEAD - FOOT) * Math.min(1, Math.max(0, y / DECK));

function frame(s: Smith): void {
  const corners = [[1, 1], [1, -1], [-1, -1], [-1, 1]];
  for (const [x, z] of corners) {
    s.bar([x * girth(-0.9) * 1.03, -0.9, z * girth(-0.9) * 1.03], [x * HEAD, DECK - 0.06, z * HEAD], 0.13, STEEL);
    s.box(x * FOOT, -0.25, z * FOOT, 0.55, 0.7, 0.55, 0x99968d, 0.4);
  }
  for (let i = 1; i <= FLIGHTS; i++) {
    const y = i === FLIGHTS ? DECK - 0.1 : i * FLIGHT_RISE;
    const r = girth(y);
    corners.forEach(([x, z], k) => {
      const [u, w] = corners[(k + 1) % 4];
      s.bar([x * r, y, z * r], [u * r, y, w * r], i === FLIGHTS ? 0.12 : 0.07, STEEL);
    });
  }
}

/** The thin work: braces, stairs, rails and floors. */
function works(s: Smith): void {
  const corners = [[-1, 1], [1, 1], [1, -1], [-1, -1]];
  for (let i = 0; i < FLIGHTS; i++) {
    const [lo, hi] = [i * FLIGHT_RISE, (i + 1) * FLIGHT_RISE];
    corners.forEach(([x, z], k) => {
      // The way in, at the southwest corner, is left open.
      if (i === 0 && (k === 0 || k === 3)) return;
      const [u, w] = corners[(k + 1) % 4];
      const [a, b] = [girth(lo), girth(hi)];
      s.bar([x * a, lo, z * a], [u * b, hi, w * b], 0.035, STEEL);
      s.bar([u * a, lo, w * a], [x * b, hi, z * b], 0.035, STEEL);
    });
    const side = SIDES[i % 4];
    /** A point by the stair: along it, out from its middle, and up. */
    const at = (along: number, off: number, y: number): V => [side.nx * (LANE + off) + side.ux * along, y, side.nz * (LANE + off) + side.uz * along];
    const across = side.nx !== 0;
    const treads = 11;
    for (let t = 1; t <= treads; t++) {
      const [x, y, z] = at(-RUN + (RUN * 2 * (t - 0.5)) / treads, 0, lo + (FLIGHT_RISE * t) / treads - 0.02);
      s.box(x, y, z, across ? 0.78 : 0.25, 0.04, across ? 0.25 : 0.78, TREAD);
    }
    for (const off of [-0.41, 0.41]) {
      s.bar(at(-RUN, off, lo - 0.05), at(RUN, off, hi - 0.05), 0.035, STEEL, 0.17);
      s.bar(at(-RUN, off, lo + 0.95), at(RUN, off, hi + 0.95), 0.035, STEEL);
      for (const a of [-RUN, 0, RUN]) s.bar(at(a, off, lo + (FLIGHT_RISE * (a + RUN)) / (RUN * 2)), at(a, off, lo + (FLIGHT_RISE * (a + RUN)) / (RUN * 2) + 0.95), 0.03, STEEL);
    }
    if (i < FLIGHTS - 1) {
      const [x, y, z] = at(LANE, 0, hi - 0.03);
      s.box(x, y, z, 0.86, 0.05, 0.86, TREAD);
      // Rails round the two outer sides of the landing.
      const c = at(LANE + 0.42, 0.42, hi + 0.95);
      s.bar(at(RUN, 0.42, hi + 0.95), c, 0.035, STEEL);
      s.bar(c, at(LANE + 0.42, -0.42, hi + 0.95), 0.035, STEEL);
      s.bar(at(LANE + 0.42, 0.42, hi), c, 0.035, STEEL);
      s.bar(at(LANE, -0.42, hi), at(girth(hi) * 0.98, 0.3, hi - 0.1), 0.04, STEEL);
    }
  }
  // The walk, planked, with the stairs coming up through its east side.
  const inner = LANE - 0.5;
  const plank = (x0: number, z0: number, x1: number, z1: number, lengthwise: 'x' | 'z') => {
    const wide = lengthwise === 'x' ? z1 - z0 : x1 - x0;
    const n = Math.max(1, Math.round(wide / 0.15));
    const w = wide / n;
    for (let i = 0; i < n; i++) {
      const tone = new THREE.Color(PLANK).multiplyScalar(0.86 + 0.26 * ((i * 0.618 + x0 * 0.3) % 1 + 1) % 1 * 0.9 + 0.05).getHex();
      if (lengthwise === 'x') s.box((x0 + x1) / 2, DECK - 0.03, z0 + w * (i + 0.5), x1 - x0, 0.045, w - 0.012, tone);
      else s.box(x0 + w * (i + 0.5), DECK - 0.03, (z0 + z1) / 2, w - 0.012, 0.045, z1 - z0, tone);
    }
  };
  plank(-WALK, -WALK, WALK, -RUN, 'x');
  plank(-WALK, RUN, WALK, WALK, 'x');
  plank(-WALK, -RUN, inner, RUN, 'z');
  const rail = (a: [number, number], b: [number, number]) => {
    for (const y of [0.5, HEIGHT.rail]) s.bar([a[0], DECK + y, a[1]], [b[0], DECK + y, b[1]], 0.04, STEEL);
    const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 1.1));
    for (let i = 0; i <= n; i++) {
      const [x, z] = [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n];
      s.bar([x, DECK - 0.1, z], [x, DECK + HEIGHT.rail, z], 0.04, STEEL);
    }
  };
  for (let k = 0; k < 4; k++) rail([corners[k][0] * WALK, corners[k][1] * WALK], [corners[(k + 1) % 4][0] * WALK, corners[(k + 1) % 4][1] * WALK]);
  rail([inner, RUN], [WALK, RUN]);
}

function cab(s: Smith): void {
  const mid = DECK + HEIGHT.sill / 2;
  for (const [x, z] of [[1, 1], [1, -1], [-1, -1], [-1, 1]]) s.bar([x * CAB, DECK, z * CAB], [x * CAB, DECK + HEIGHT.lintel + 0.1, z * CAB], 0.08, PAINT);
  const wall = (x: number, z: number, w: number, d: number) => s.box(x, mid, z, w, HEIGHT.sill, d, PAINT);
  wall(0, CAB, CAB * 2, 0.04);
  wall(CAB, 0, 0.04, CAB * 2);
  wall(-CAB, 0, 0.04, CAB * 2);
  const jamb = (CAB - DOOR) / 2;
  for (const k of [-1, 1]) {
    wall(k * (DOOR + jamb), -CAB, jamb * 2, 0.04);
    s.bar([k * DOOR, DECK, -CAB], [k * DOOR, DECK + HEIGHT.lintel, -CAB], 0.06, PAINT);
  }
  for (const y of [HEIGHT.sill, HEIGHT.lintel]) {
    s.box(0, DECK + y, CAB, CAB * 2 + 0.1, 0.06, 0.09, PAINT);
    for (const k of [-1, 1]) s.box(k * CAB, DECK + y, 0, 0.09, 0.06, CAB * 2 + 0.1, PAINT);
  }
  s.box(0, DECK + HEIGHT.lintel, -CAB, CAB * 2 + 0.1, 0.06, 0.09, PAINT);
  for (const k of [-0.36, 0.36]) {
    s.bar([k, DECK + HEIGHT.sill, CAB], [k, DECK + HEIGHT.lintel, CAB], 0.035, PAINT);
    for (const side of [-1, 1]) s.bar([side * CAB, DECK + HEIGHT.sill, k], [side * CAB, DECK + HEIGHT.lintel, k], 0.035, PAINT);
  }
  const roof = new THREE.ConeGeometry((CAB + 0.28) * Math.SQRT2, 0.72, 4).rotateY(Math.PI / 4).toNonIndexed();
  roof.computeVertexNormals();
  s.add(roof.translate(0, DECK + HEIGHT.lintel + 0.44, 0), ROOF, 1);
  s.box(0, DECK + HEIGHT.lintel + 0.065, 0, CAB * 2 + 0.52, 0.02, CAB * 2 + 0.52, 0xcfc8b4);
  s.bar([0, DECK + HEIGHT.lintel + 0.75, 0], [0, DECK + HEIGHT.lintel + 1.7, 0], 0.025, IRON);
  // The stand of the fire finder.
  s.add(new THREE.CylinderGeometry(0.05, 0.07, 0.94, 10).toNonIndexed().translate(0, DECK + 0.47, 0), IRON);
  s.add(new THREE.CylinderGeometry(0.34, 0.34, 0.035, 36).toNonIndexed().translate(0, DECK + 0.955, 0), IRON);
}

/** The finder's ring of degrees round a plain sheet. North on the ring is north on the ground. */
function dial(): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = c.height = 768;
  const g = c.getContext('2d')!;
  g.fillStyle = '#e4dcc4';
  g.fillRect(0, 0, 768, 768);
  g.translate(384, 384);
  g.strokeStyle = g.fillStyle = '#2c261c';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let d = 0; d < 360; d++) {
    const a = (d * Math.PI) / 180;
    const inner = d % 10 === 0 ? 334 : d % 5 === 0 ? 346 : 354;
    g.lineWidth = d % 10 === 0 ? 2.6 : 1.1;
    g.beginPath();
    g.moveTo(Math.sin(a) * 368, -Math.cos(a) * 368);
    g.lineTo(Math.sin(a) * inner, -Math.cos(a) * inner);
    g.stroke();
    if (d % 30) continue;
    g.save();
    g.rotate(a);
    g.font = d % 90 ? '24px Georgia, serif' : 'bold 34px Georgia, serif';
    g.fillText(d % 90 ? String(d) : 'NESW'[d / 90], 0, -308);
    g.restore();
  }
  g.lineWidth = 2;
  g.beginPath();
  g.arc(0, 0, 280, 0, 7);
  g.stroke();
  g.lineWidth = 0.8;
  for (const r of [70, 140, 210]) {
    g.beginPath();
    g.arc(0, 0, r, 0, 7);
    g.stroke();
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(0.325, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map, roughness: 0.9 }));
  mesh.position.y = DECK + 0.975;
  return mesh;
}

/** The steel tower on the bare top of Mount Wyatt. */
export class FireTower {
  readonly group = new THREE.Group();
  readonly plan: Tower;
  private readonly land: Land;
  private readonly fine: THREE.Group = new THREE.Group();
  /** Brass sights that the watcher swings round to whatever is being looked at. */
  private readonly sights = new THREE.Group();
  private marks: Landmark[] | null = null;
  private swing = 0;

  constructor(land: Land) {
    this.land = land;
    this.plan = new Tower(land);
    const material = new MatteMaterial();
    const paint = attribute<'vec4'>('paint', 'vec4');
    material.colorNode = mix(paint.rgb, vec3(0.78, 0.82, 0.88), snowMask().mul(paint.w));
    // Up here pale ledge and open sky light the steel from below as well.
    material.skyNode = float(3.1);
    material.emissiveNode = paint.rgb.mul(daylight).mul(0.05);
    const [bones, thin, house] = [new Smith(), new Smith(), new Smith()];
    frame(bones);
    cab(house);
    works(thin);
    const sight = new Smith();
    sight.box(0, DECK + 0.99, 0, 0.022, 0.012, 0.62, 0xa8843c);
    for (const z of [-0.3, 0.3]) for (const x of [-0.022, 0.022]) sight.box(x, DECK + 1.055, z, 0.01, 0.13, 0.01, 0xa8843c);
    this.sights.add(sight.mesh(material));
    this.fine.add(thin.mesh(material), dial(), this.sights);
    this.group.add(bones.mesh(material), house.mesh(material), this.fine);
    this.group.position.set(this.plan.x, this.plan.base, this.plan.z);
    this.group.name = 'fire tower';
  }

  /** The ground as feet find it, with the stairs and the walk to stand on. */
  footing(ground: TerrainMesh): TerrainMesh {
    const walked = Object.create(ground) as TerrainMesh;
    walked.groundAt = (x, z, feet) => {
      const under = ground.groundAt(x, z);
      return feet === undefined ? under : Math.max(under, this.plan.floorAt(x, z, feet) ?? -Infinity);
    };
    return walked;
  }

  /** Whether someone stands on the tower rather than on the mountain. */
  carries(p: { x: number; y: number; z: number }): boolean {
    return (this.plan.floorAt(p.x, p.z, p.y) ?? -Infinity) > this.plan.base + 0.3;
  }

  obstacles(p: { x: number; y: number; z: number }): Array<{ x: number; z: number; radius: number }> {
    if (Math.hypot(p.x - this.plan.x, p.z - this.plan.z) > 8 || p.y > this.plan.base + 2.2) return [];
    return [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([x, z]) => ({ x: this.plan.x + x * (FOOT - 0.06), z: this.plan.z + z * (FOOT - 0.06), radius: 0.16 }));
  }

  update(dt: number, eye: THREE.Vector3, yaw: number, day: number): void {
    daylight.value = day;
    const d = Math.hypot(eye.x - this.plan.x, eye.z - this.plan.z);
    this.fine.visible = d < FINE_RANGE;
    if (d > CAB + 0.4) return;
    const off = Math.atan2(Math.sin(yaw - this.swing), Math.cos(yaw - this.swing));
    this.swing += off * (1 - Math.exp(-dt * 6));
    this.sights.rotation.y = this.swing;
  }

  /** What the watcher is looking at: its name, its bearing and how far it is. */
  reading(feet: { x: number; y: number; z: number }, eye: THREE.Vector3, look: THREE.Vector3, haze: number, known: (id: PlaceId) => boolean): { id: string; text: string } | null {
    if (!this.plan.onDeck(feet)) return null;
    this.marks ??= landmarks(this.land, { x: this.plan.x, y: this.plan.deck + 1.65, z: this.plan.z });
    const s = sighted(this.marks, eye, look, haze);
    if (!s) return null;
    const { place, name } = s.mark;
    const miles = s.distance / MILE;
    return { id: 'tower', text: `${place && !known(place) ? 'Open ground, where you have not been' : name} · ${Math.round(s.azimuth)}° · ${miles < 0.95 ? `${Math.round(miles * 10) / 10} mile` : `${miles.toFixed(1)} miles`}` };
  }
}
