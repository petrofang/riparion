/**
 * The trailhead behind the title screen: the park sign in the round, a few hemlocks, birches and boulders set about it, flowers
 * in the sun on either side, and the birds and butterflies that come to them. It is scenery only. Nothing here belongs to the valley the player walks.
 */
import * as THREE from 'three/webgpu';
import { float, texture, uv, vec3 } from 'three/tsl';
import type { GrownTree } from '../nature/Forest';
import longArt from '../ui/sign/long.webp';
import panelArt from '../ui/sign/panel.webp';
import postArt from '../ui/sign/post.webp';
import titleArt from '../ui/sign/title.webp';
import { branchGeometry } from './fauna/FaunaDirector';
import { boulderGeometry } from './Landscape';
import { makeInstanced } from './FoliageRenderer';
import { groundWear } from './GroundWear';
import { MatteMaterial } from './MatteMaterial';
import type { SceneManager } from './SceneManager';
import { boulderMaterial } from './StoneAndWood';
import { TitleBirds, type Perch } from './TitleBirds';
import { TitleButterflies } from './TitleButterflies';
import { TitleGarden } from './TitleGarden';
import { ForestRenderer } from './trees/ForestRenderer';

/** A board of the sign as the page lays it out: pixels from the middle of the screen, y down, before any zoom. */
export interface Board {
  art: 'title' | 'long' | 'panel';
  /** Which of the four long boards. */
  row: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Where the sign stands, and the way (radians, atan2(z, x)) it faces: where the path from the field station comes to the falls. */
const SITE = { x: 34, z: -100.48, faces: 1.37 };
/** A fine morning in high summer: the first day that Joe-Pye weed, goldenrod, meadowsweet and cardinal flower are all out. */
const DAY = 22;
const PHASE = 0.45;
/** Screen pixels to a metre at the sign, so that the page's lettering falls on the boards. The still picture is taken to match. */
const SCALE = 316;
/** Camera to sign, and its height (m). The middle of the screen is level with the camera. */
const REACH = 4.2;
const EYE = 1.38;

/** Trees as [species, right of the sign, behind it, size]; negative is left, or toward the viewer. */
const TREES: ReadonlyArray<[string, number, number, number]> = [
  ['paper_birch', 2.2, 1.5, 0.62], ['paper_birch', 2.8, 2.3, 0.78], ['paper_birch', 2.45, 3.5, 0.55], ['paper_birch', -1.9, 2.6, 0.5], ['paper_birch', -6.2, 7.5, 0.75],
  ['eastern_hemlock', -3.7, 2.3, 0.5], ['eastern_hemlock', -5.6, 4.6, 0.7], ['eastern_hemlock', 4.5, 3.4, 0.7], ['eastern_hemlock', 3.9, 6.2, 0.42], ['eastern_hemlock', -2.1, 5.6, 0.16],
  // Behind the viewer, to drop its moving shade across the boards.
  ['paper_birch', 3.4, -7, 0.72],
];
/** Boulders as [right, behind, size, shape, moss]. */
const BOULDERS: ReadonlyArray<[number, number, number, number, number]> = [
  [-1.62, 0.35, 0.5, 0, 0.5], [-2.25, 0.05, 0.3, 1, 0.3], [1.7, 0.45, 0.6, 2, 0.6], [2.5, -0.15, 0.36, 0, 0.35], [-3.6, 2.9, 1.15, 2, 0.7], [3.2, 1.2, 0.5, 1, 0.55],
];

/** Dead twigs on the birches as [right, behind, height, way it points, length]; `way` is radians from rightward, turning toward the viewer. */
const TWIGS: ReadonlyArray<readonly [number, number, number, number, number]> = [[2.2, 1.5, 1.86, 2.6, 0.5], [-1.9, 2.6, 2.12, 2.75, 0.56], [2.8, 2.3, 2.3, 2.9, 0.6]];

/** Title board, in the pixels of its picture (see art/sign.py). */
const ART = { w: 1200, h: 440, left: 210, arch: 780, shoulder: 104, crown: 8 };
const archTop = (px: number): number => {
  const t = (px - ART.left) / ART.arch;
  return t <= 0 || t >= 1 ? ART.shoulder : ART.shoulder - (ART.shoulder - ART.crown) * Math.sin(Math.PI * t) ** 0.62;
};

const THICK = 0.045;

async function paint(url: string): Promise<MatteMaterial> {
  const map = await new THREE.TextureLoader().loadAsync(url);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const mat = new MatteMaterial();
  mat.colorNode = texture(map, uv()).rgb.mul(vec3(1.8, 1.72, 1.62));
  mat.skyNode = float(3.2);
  return mat;
}

/** The arched board, cut just inside its picture's edge. */
function titleGeometry(w: number, h: number): THREE.BufferGeometry {
  const pts: Array<[number, number]> = [[24, 428], [12, 416], [12, 120], [24, 108], [206, 108]];
  for (let i = 1; i < 60; i++) {
    const px = ART.left + (ART.arch * i) / 60;
    pts.push([px, archTop(px) + 4]);
  }
  pts.push([994, 108], [1176, 108], [1188, 120], [1188, 416], [1176, 428]);
  const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2((x / ART.w - 0.5) * w, (0.5 - y / ART.h) * h)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: THICK, bevelEnabled: false }).translate(0, 0, -THICK);
  const pos = g.attributes.position;
  const st = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) st.setXY(i, pos.getX(i) / w + 0.5, pos.getY(i) / h + 0.5);
  return g;
}

/** A plain board showing one of `rows` pictures stacked in its texture; its edges borrow a strip of the same grain. */
function boardGeometry(w: number, h: number, rows: number, row: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w * 0.99, h * 0.92, THICK).translate(0, 0, -THICK / 2);
  const { uv: st, normal } = g.attributes;
  for (let i = 0; i < st.count; i++) {
    const face = Math.abs(normal.getZ(i)) > 0.5;
    const u = 0.005 + st.getX(i) * 0.99;
    const v = face ? 0.04 + st.getY(i) * 0.92 : 0.08 + st.getY(i) * 0.05;
    st.setXY(i, u, 1 - (row + 1 - v) / rows);
  }
  return g;
}

export class TitleStage {
  private readonly s: SceneManager;
  private readonly group = new THREE.Group();
  private readonly sign = new THREE.Group();
  private readonly birds: TitleBirds;
  private readonly garden: TitleGarden;
  private readonly butterflies: TitleButterflies;
  private readonly bark = new THREE.MeshStandardMaterial({ color: 0x9a8f82, roughness: 0.96 });
  private grove: ForestRenderer | null = null;
  private zoom = 1;
  private shut = false;
  private readonly ground: number;
  private readonly yaw = Math.atan2(Math.cos(SITE.faces), Math.sin(SITE.faces));
  private readonly eye = new THREE.Vector3();
  private before: { x: number; z: number; yaw: number; pitch: number; phase: number; day: number } | null = null;

  constructor(scene: SceneManager) {
    this.s = scene;
    this.ground = scene.terrain.heightAt(SITE.x, SITE.z);
    this.group.position.set(SITE.x, this.ground, SITE.z);
    this.group.rotation.y = this.yaw;
    this.group.add(this.sign);
    this.group.updateMatrixWorld();
    this.birds = new TitleBirds(this.group, scene.camera, (record, at, volume) => scene.fauna.onCall?.(record, at, volume));
    this.garden = new TitleGarden(this.group, (right, toward) => scene.terrain.heightAt(...this.place(right, -toward)) - this.ground);
    this.butterflies = new TitleButterflies(this.group, scene.camera, this.garden);
    const [ex, ez] = this.place(0, -REACH);
    this.eye.set(ex, this.ground + EYE, ez);
  }

  /** World coordinates of a spot so far to the right of the sign and behind it. */
  private place(right: number, behind: number): [number, number] {
    const [c, s] = [Math.cos(SITE.faces), Math.sin(SITE.faces)];
    return [SITE.x - c * behind + s * right, SITE.z - s * behind - c * right];
  }

  /** Builds the trailhead and moves the view there. False if the player chose before it was ready. */
  async open(boards: readonly Board[], zoom: number): Promise<boolean> {
    const { s } = this;
    const [title, long, panel, post] = await Promise.all([titleArt, longArt, panelArt, postArt].map(paint));
    if (this.shut) return false;
    this.buildSign(boards, { title, long, panel }, post);
    this.buildBoulders();
    this.birds.spots = [...this.stones(), ...this.buildTwigs()];
    this.grove = new ForestRenderer(TREES.map(([id, right, behind, scale], i): GrownTree => {
      const [x, z] = this.place(right, behind);
      return { id, x, z, y: s.terrain.heightAt(x, z) - 0.05, scale, seed: 31 + i * 17, birthYear: 1950, dbhCm: 30 * scale, releases: [], sprout: 0, brokenTop: false, sapling: false, lean: null };
    }));
    s.scene.add(this.group, this.grove.group);

    const { player, atmosphere, sim } = { player: s.player, atmosphere: s.atmosphere, sim: s.watershed };
    this.before = { x: player.position.x, z: player.position.z, yaw: player.yaw, pitch: player.pitch, phase: atmosphere.phase, day: sim.day };
    sim.day = DAY;
    atmosphere.phase = PHASE;
    s.weather.force('fair');
    player.enabled = false;
    player.teleport(this.eye.x, this.eye.z, this.yaw, 0);
    // The pull-in where cars would stop, worn bare before the sign.
    groundWear.set('title', (x, z) => {
      const [dx, dz] = [x - SITE.x, z - SITE.z];
      const [c, n] = [Math.cos(SITE.faces), Math.sin(SITE.faces)];
      const [out, side] = [dx * c + dz * n, dx * n - dz * c];
      return Math.max(0, Math.min(1, 1.5 - Math.hypot((out - 2.6) / 2.1, side / 2.3)));
    });
    s.keepClear([{ x: SITE.x, z: SITE.z, radius: 1.2 }, { x: this.eye.x, z: this.eye.z, radius: 2.2 }, { x: (SITE.x + this.eye.x) / 2, z: (SITE.z + this.eye.z) / 2, radius: 1.8 }]);
    s.stage = this;
    this.fit(zoom);
    s.view.invalidate();
    await s.renderer.compileAsync(s.scene, s.camera);
    return !this.shut;
  }

  private buildSign(boards: readonly Board[], art: Record<Board['art'], MatteMaterial>, post: MatteMaterial): void {
    const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z = 0) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = mesh.receiveShadow = true;
      this.sign.add(mesh);
    };
    let half = 0;
    for (const b of boards) {
      const [w, h, x, y] = [b.w / SCALE, b.h / SCALE, b.x / SCALE, EYE - b.y / SCALE];
      add(b.art === 'title' ? titleGeometry(w, h) : boardGeometry(w, h, b.art === 'long' ? 4 : 1, b.row), art[b.art], x, y);
      if (b.art !== 'title') half = Math.max(half, w / 2);
      else this.birds.ledge = { half: 0.465 * w, z: -THICK / 2, height: (right) => y + (0.5 - (archTop(((right - x) / w + 0.5) * ART.w) + 4) / ART.h) * h };
    }
    const top = EYE - Math.min(...boards.filter((b) => b.art !== 'title').map((b) => b.y - b.h)) / SCALE;
    const wide = 38 / SCALE;
    for (const side of [-1, 1]) {
      const g = new THREE.BoxGeometry(wide, top + 0.5, wide * 0.9);
      // The picture is 2000 px of timber, 76 across.
      const st = g.attributes.uv;
      for (let i = 0; i < st.count; i++) st.setXY(i, 0.03 + st.getX(i) * 0.94, 1 - (1 - st.getY(i)) * Math.min(1, ((top + 0.5) * SCALE) / 1000));
      add(g, post, side * (half - wide / 2), (top - 0.5) / 2, -THICK - wide * 0.46);
    }
  }

  private buildBoulders(): void {
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    for (const shape of [0, 1, 2]) {
      const mine = BOULDERS.filter((b) => b[3] === shape);
      const g = boulderGeometry(20 + shape * 5.3);
      const stone = new THREE.InstancedBufferAttribute(new Float32Array(mine.length * 2), 2);
      g.setAttribute('stone', stone);
      const mesh = makeInstanced(g, boulderMaterial(), mine.length);
      mine.forEach(([right, behind, size, , moss], i) => {
        const [x, z] = this.place(right, behind);
        mesh.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(x, this.s.terrain.heightAt(x, z) + size * 0.12, z), q.setFromEuler(e.set(0.1, right * 5, 0.08)), new THREE.Vector3(size, size, size)));
        stone.setXY(i, 1, moss);
      });
      mesh.count = mine.length;
      mesh.castShadow = mesh.receiveShadow = true;
      this.grovePieces.push(mesh);
      this.s.scene.add(mesh);
    }
  }
  private readonly grovePieces: THREE.InstancedMesh[] = [];

  /** Level footholds on the tops of the nearer boulders. */
  private stones(): Perch[] {
    const ray = new THREE.Raycaster();
    const out: Perch[] = [];
    for (const [right, behind, size] of BOULDERS) {
      for (const [dx, dz] of [[0, 0.1], [-0.35, 0.3], [0.35, 0.3]]) {
        const [x, z] = this.place(right + dx * size, behind - dz * size);
        ray.set(new THREE.Vector3(x, this.ground + 4, z), new THREE.Vector3(0, -1, 0));
        const hit = ray.intersectObjects(this.grovePieces, false)[0];
        if (!hit || hit.face!.normal.y < 0.6) continue;
        const p = this.group.worldToLocal(hit.point.clone());
        out.push({ x: p.x, y: p.y, z: p.z });
      }
    }
    return out;
  }

  private buildTwigs(): Perch[] {
    const g = branchGeometry();
    return TWIGS.flatMap(([right, behind, height, way, length]): Perch[] => {
      const from = new THREE.Vector3(right, height, -behind);
      const to = new THREE.Vector3(right + Math.cos(way) * length, height + length * 0.16, -behind + Math.sin(way) * length);
      const rod = (a: THREE.Vector3, b: THREE.Vector3, thick: number) => {
        const twig = new THREE.Mesh(g, this.bark);
        twig.position.copy(a);
        twig.scale.set(thick, thick, a.distanceTo(b));
        twig.castShadow = twig.receiveShadow = true;
        this.group.add(twig);
        twig.lookAt(this.group.localToWorld(b.clone()));
        this.twigs.push(twig);
      };
      rod(from, to, 0.017);
      // Forks, where it once carried leaves.
      for (const [t, rise, out, far] of [[0.45, 0.13, 0.06, 0.17], [0.7, -0.03, 0.1, 0.13], [0.72, 0.1, -0.05, 0.12]]) {
        const a = from.clone().lerp(to, t);
        rod(a, a.clone().add(new THREE.Vector3(Math.cos(way) * far, rise, Math.sin(way) * far + out)), 0.008);
      }
      return [0.55, 0.85].map((t) => {
        const p = from.clone().lerp(to, t);
        return { x: p.x, y: p.y + 0.006, z: p.z };
      });
    });
  }
  private readonly twigs: THREE.Mesh[] = [];

  /** Widens or narrows the view to keep the boards the size the page draws them. */
  fit(zoom: number): void {
    this.zoom = zoom;
    const { camera, canvas } = this.s;
    const fov = THREE.MathUtils.radToDeg(Math.atan(canvas.clientHeight / 2 / (SCALE * zoom) / REACH)) * 2;
    camera.fov = fov;
    camera.updateProjectionMatrix();
    this.s.setZoom(fov);
  }

  /** The pointer, in page pixels. Birds mind it. */
  point(x: number, y: number): void {
    this.birds.point(x, y, this.s.canvas.clientWidth, this.s.canvas.clientHeight, this.zoom);
  }

  /** Called by the scene after the player has been placed and before anything looks through the camera. */
  frame(dt: number, time: number): void {
    const { camera, atmosphere } = this.s;
    atmosphere.phase = PHASE;
    camera.position.copy(this.eye);
    camera.rotation.set(0, this.yaw, 0, 'YXZ');
    this.birds.update(dt, time);
    this.butterflies.update(dt, time);
  }

  /** Trees choose their detail with the rest of the forest. */
  detail(): void {
    const { grove, s } = this;
    if (!grove) return;
    grove.nearDistance = s.landscape.forest.nearDistance;
    grove.update(s.view);
  }

  /** For art/title-still.mjs: the trailhead without its sign, which the page draws for itself until the valley is ready. */
  bare(): void {
    this.sign.visible = false;
    this.birds.hide();
    this.butterflies.hide();
  }

  /** Strikes the set and puts everything back as it was found. Safe to call at any time. */
  close(): void {
    if (this.shut) return;
    this.shut = true;
    const { s, before } = this;
    if (!before) return;
    s.stage = null;
    this.birds.dispose();
    this.butterflies.dispose();
    this.garden.dispose();
    this.twigs[0]?.geometry.dispose();
    this.bark.dispose();
    s.scene.remove(this.group, ...this.grovePieces);
    if (this.grove) s.scene.remove(this.grove.group);
    this.sign.traverse((o) => o instanceof THREE.Mesh && o.geometry.dispose());
    for (const mesh of [...this.grovePieces, ...(this.grove?.group.children ?? [])] as THREE.InstancedMesh[]) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    groundWear.set('title', null);
    s.keepClear([]);
    s.watershed.day = before.day;
    s.atmosphere.phase = before.phase;
    s.weather.force(null);
    s.setZoom(null);
    s.camera.fov = s.fullFov;
    s.camera.updateProjectionMatrix();
    s.player.enabled = true;
    s.player.teleport(before.x, before.z, before.yaw, before.pitch);
    s.view.invalidate();
  }
}
