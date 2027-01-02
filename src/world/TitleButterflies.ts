import * as THREE from 'three/webgpu';
import type { FaunaRecord } from '../nature/types';
import { createAnimal, type Animal, type Pose } from './fauna/AnimalModels';
import type { Bloom } from './TitleGarden';
import { recordOf } from './wonders/SkyDance';

interface Flyer {
  animal: Animal;
  state: 'away' | 'aloft' | 'down' | 'leaving';
  /** Seconds left of this state. */
  t: number;
  at: THREE.Vector3;
  v: THREE.Vector3;
  goal: THREE.Vector3;
  /** Seconds until it changes its mind about where it is going. */
  whim: number;
  push: THREE.Vector3;
  gust: number;
  up: THREE.Vector3;
  ahead: THREE.Vector3;
  /** The flower it is making for, or standing on. */
  bloom: Bloom | null;
}

/** Kept clear of the boards: half their width, and the heights between which they stand (m). */
const BOARDS = { half: 1.08, top: 2.42 };
/** A butterfly never comes into view within this long (s) of another. */
const APART = 6;
const UP = new THREE.Vector3(0, 1, 0);

const MONARCH: FaunaRecord = { ...recordOf('viceroy'), id: 'monarch', name: 'Monarch', latin: 'Danaus plexippus', lengthCm: 3.3 };

/**
 * A tiger swallowtail that can hardly keep still, and a monarch that takes its time over the milkweed. Nothing they do is
 * written down beforehand: each has its habits, and the rest is chance.
 */
export class TitleButterflies {
  private readonly swallowtail: Flyer;
  private readonly monarch: Flyer;
  private readonly flyers: readonly Flyer[];
  private readonly camera: THREE.PerspectiveCamera;
  private readonly garden: { milkweed: readonly Bloom[]; goldenrod: readonly Bloom[] };
  private readonly tmp = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private readonly basis = new THREE.Matrix4();
  private readonly turn = new THREE.Quaternion();
  /** Seconds since one last came into view. */
  private quiet = APART;
  /** Landings the swallowtail has left in it. */
  private sips = 0;
  /** The monarch's walk: where on the flower head it is bound, and how long it rests first. */
  private readonly bound = new THREE.Vector3();
  private rest = 0;
  /** A short flight from one head to the next, 0 to 1. */
  private flit = 1;
  private readonly flitFrom = new THREE.Vector3();

  constructor(parent: THREE.Group, camera: THREE.PerspectiveCamera, garden: { milkweed: readonly Bloom[]; goldenrod: readonly Bloom[] }) {
    this.camera = camera;
    this.garden = garden;
    const make = (record: FaunaRecord, seed: number, first: number): Flyer => {
      const animal = createAnimal(record, { season: 'summer', seed });
      animal.object.visible = false;
      parent.add(animal.object);
      const v = () => new THREE.Vector3();
      return { animal, state: 'away', t: first, at: v(), v: v(), goal: v(), whim: 0, push: v(), gust: 0, up: UP.clone(), ahead: new THREE.Vector3(0, 0, 1), bloom: null };
    };
    this.swallowtail = make(recordOf('canadian_tiger_swallowtail'), 0.3, 4 + Math.random() * 9);
    this.monarch = make(MONARCH, 0.7, 9 + Math.random() * 14);
    this.flyers = [this.swallowtail, this.monarch];
  }

  /** Half the width (m) of what is seen at a distance toward the viewer. */
  private halfWidth(z: number): number {
    return Math.tan((this.camera.fov * Math.PI) / 360) * this.camera.aspect * (4.2 - z);
  }

  private enter(f: Flyer, side: number): void {
    const z = 0.3 + Math.random() * 0.5;
    f.at.set(side * (this.halfWidth(z) + 0.2), 1.3 + Math.random() * 0.8, z);
    f.v.set(-side, 0, 0);
    f.ahead.set(-side, 0, 0);
    f.up.copy(UP);
    f.state = 'aloft';
    f.bloom = null;
    f.whim = 0;
    f.animal.object.visible = true;
    this.quiet = 0;
  }

  update(dt: number, time: number): void {
    this.quiet += dt;
    for (const f of this.flyers) {
      f.t -= dt;
      if (f.state === 'away') {
        if (f.t > 0 || this.quiet < APART) continue;
        const mine = f === this.monarch ? this.garden.milkweed : this.garden.goldenrod;
        // From the nearer side, as a rule.
        this.enter(f, Math.sign(mine[0].at.x) * (Math.random() < 0.75 ? 1 : -1));
        f.t = f === this.monarch ? 5 + Math.random() * 5 : 4 + Math.random() * 6;
        this.sips = 2 + Math.floor(Math.random() * 4);
      }
      const pose = f === this.monarch ? this.dawdle(f, dt) : this.flutter(f, dt, time);
      this.show(f, dt, time, pose);
    }
  }

  private show(f: Flyer, dt: number, time: number, pose: Pose): void {
    const { object } = f.animal;
    object.position.copy(f.at);
    // Built from the way it faces and the way its feet press, so it can stand on the side of a flower.
    this.side.crossVectors(f.up, f.ahead);
    if (this.side.lengthSq() > 1e-6) {
      this.side.normalize();
      this.tmp.crossVectors(this.side, f.up).normalize();
      this.turn.setFromRotationMatrix(this.basis.makeBasis(this.side, f.up, this.tmp));
      object.quaternion.slerp(this.turn, 1 - Math.exp(-dt * (f.state === 'down' ? 5 : 9)));
    }
    f.animal.animate(pose, time, dt, f.v.length());
  }

  /** Steers toward the goal at about `speed` (m/s), jinking by `jink`. */
  private steer(f: Flyer, dt: number, speed: number, grip: number, jink: number): void {
    f.gust -= dt;
    if (f.gust <= 0) {
      f.gust = 0.08 + Math.random() * 0.2;
      f.push.set(Math.random() - 0.5, (Math.random() - 0.45) * 1.3, Math.random() - 0.5).multiplyScalar(2 * jink);
    }
    this.tmp.copy(f.goal).sub(f.at);
    const far = this.tmp.length();
    // Close to, it slows and steadies.
    const ease = f.bloom ? Math.min(1, far / 0.3 + 0.12) : 1;
    this.tmp.multiplyScalar((speed * ease) / Math.max(1e-4, far)).sub(f.v).multiplyScalar(Math.min(1, grip * (2 - ease) * dt));
    f.v.add(this.tmp).addScaledVector(f.push, dt * ease);
    // Over the boards, never through them.
    const before = Math.abs(f.at.x) < BOARDS.half && f.at.y < BOARDS.top;
    if (before && f.state !== 'leaving') f.v.y += dt * 9;
    f.at.addScaledVector(f.v, dt);
    if (before && f.at.z < 0.16) {
      f.at.z = 0.16;
      f.v.z = Math.abs(f.v.z);
    }
    const run = Math.hypot(f.v.x, f.v.z);
    if (run > 0.08) f.ahead.set(f.v.x, 0, f.v.z).divideScalar(run);
    f.up.lerp(UP, Math.min(1, dt * 6)).normalize();
  }

  /** Somewhere in the air, by its flowers or anywhere about; by way of the top of the sign if it lies beyond. */
  private wander(f: Flyer, near: Bloom, reach: number): void {
    const z = 0.3 + Math.random() * 0.6;
    const wide = Math.min(2.3, this.halfWidth(z) - 0.25);
    if (Math.random() < 0.55) f.goal.set(near.at.x + (Math.random() - 0.5) * reach, near.at.y + 0.1 + Math.random() * 0.8, near.at.z + (Math.random() - 0.5) * 0.5);
    else f.goal.set((Math.random() * 2 - 1) * wide, 0.9 + Math.random() * 1.4, z);
    const over = Math.sign(f.goal.x) !== Math.sign(f.at.x) && Math.abs(f.at.x) > 0.5;
    if (over || Math.abs(f.goal.x) < BOARDS.half) f.goal.set(Math.sign(f.goal.x || 1) * Math.min(Math.abs(f.goal.x), 0.7), 2.46 + Math.random() * 0.16, 0.35);
  }

  private depart(f: Flyer): void {
    const side = Math.sign(f.at.x) || 1;
    f.state = 'leaving';
    f.bloom = null;
    f.goal.set(side * (this.halfWidth(0.4) + 1), 1.6 + Math.random() * 1.2, 0.4 - Math.random() * 1.2);
  }

  private gone(f: Flyer, away: number): boolean {
    if (f.state !== 'leaving' || Math.abs(f.at.x) < this.halfWidth(f.at.z) + 0.2) return false;
    f.state = 'away';
    f.t = away;
    f.animal.object.visible = false;
    return true;
  }

  private any<T>(list: readonly T[], not?: T | null): T {
    const rest = list.length > 1 ? list.filter((x) => x !== not) : list;
    return rest[Math.floor(Math.random() * rest.length)];
  }

  /** Mostly on the wing. It touches down on goldenrod for a sip, hardly folding its wings, and is off again. */
  private flutter(f: Flyer, dt: number, time: number): Pose {
    if (f.state === 'down') {
      if (f.t <= 0) {
        f.v.set((Math.random() - 0.5) * 0.8, 1, 0.4);
        f.state = 'aloft';
        f.bloom = null;
        f.t = 4 + Math.random() * 8;
        f.whim = 0.5;
        f.goal.copy(f.at).add(this.tmp.set((Math.random() - 0.5) * 0.8, 0.5, 0.2));
      }
      return Math.sin(time * 3.1) + Math.sin(time * 1.7) > -0.2 ? 'fly' : 'perch';
    }
    this.gone(f, 14 + Math.random() * 26);
    if (f.state === 'away') return 'fly';
    f.whim -= dt;
    const home = this.garden.goldenrod;
    if (f.state === 'aloft') {
      if (f.bloom) {
        if (f.at.distanceTo(f.goal) < 0.035) {
          f.at.copy(f.goal);
          f.v.set(0, 0, 0);
          f.state = 'down';
          f.t = 0.9 + Math.random() * 2.4;
          this.sips--;
        }
      } else if (f.t <= 0) {
        if (this.sips <= 0) this.depart(f);
        else {
          f.bloom = [...home].sort((a, b) => a.at.distanceTo(f.at) * (0.6 + Math.random()) - b.at.distanceTo(f.at) * (0.6 + Math.random()))[0];
          // Never straight through the boards to the far side.
          if (Math.sign(f.bloom.at.x) !== Math.sign(f.at.x)) {
            f.bloom = null;
            f.t = 1;
            f.whim = 0;
          } else f.goal.copy(f.bloom.at);
        }
      }
      if (!f.bloom && (f.whim <= 0 || f.at.distanceTo(f.goal) < 0.18)) {
        f.whim = 0.5 + Math.random() * 1.1;
        this.wander(f, this.any(home), 1.3);
      }
    }
    this.steer(f, dt, f.bloom ? 0.9 : 1.15, 4, 5);
    return 'fly';
  }

  /** Sails in, settles on the milkweed, and walks about its flower heads opening and closing its wings. */
  private dawdle(f: Flyer, dt: number): Pose {
    const heads = this.garden.milkweed;
    if (f.state === 'down') return this.browse(f, dt);
    this.gone(f, 18 + Math.random() * 30);
    if (f.state === 'away') return 'fly';
    f.whim -= dt;
    if (f.state === 'aloft') {
      if (f.bloom) {
        if (f.at.distanceTo(f.goal) < 0.03) {
          f.v.set(0, 0, 0);
          f.state = 'down';
          f.t = 32 + Math.random() * 40;
          this.rest = 2 + Math.random() * 3;
          this.flit = 1;
          this.bound.copy(f.at);
        }
      } else if (f.t <= 0 && Math.sign(f.at.x) === Math.sign(heads[0].at.x)) {
        f.bloom = this.any(heads);
        this.spot(f.bloom, 1.2, f.goal);
      } else if (f.whim <= 0 || f.at.distanceTo(f.goal) < 0.2) {
        f.whim = 1.4 + Math.random() * 1.6;
        this.wander(f, this.any(heads), 1.6);
      }
    }
    this.steer(f, dt, 0.8, 1.9, 1.1);
    return 'fly';
  }

  /** A foothold on a flower head, on the side toward the viewer. `height` 1.57 is the crown, 0 its waist. */
  private spot(b: Bloom, height: number, out: THREE.Vector3): THREE.Vector3 {
    const a = (Math.random() - 0.5) * 2.6;
    return out.set(Math.sin(a) * Math.cos(height), Math.sin(height), Math.cos(a) * Math.cos(height)).multiplyScalar(b.r).add(b.at);
  }

  private browse(f: Flyer, dt: number): Pose {
    let b = f.bloom!;
    if (this.flit < 1) {
      this.flit = Math.min(1, this.flit + dt / 0.8);
      const k = this.flit * this.flit * (3 - 2 * this.flit);
      f.at.lerpVectors(this.flitFrom, this.bound, k);
      f.at.y += Math.sin(k * Math.PI) * 0.07;
      f.at.z += Math.sin(k * Math.PI) * 0.05;
      f.up.lerp(UP, Math.min(1, dt * 8)).normalize();
      return 'fly';
    }
    if (f.t <= 0) {
      f.state = 'aloft';
      f.bloom = null;
      f.v.set(0, 0.7, 0.4);
      f.whim = 1.2;
      f.goal.copy(f.at).add(this.tmp.set(Math.sign(f.at.x) * 0.3, 0.7, 0.3));
      // Once more round the plant, or away.
      if (Math.random() < 0.7) this.depart(f);
      else f.t = 2 + Math.random() * 3;
      return 'fly';
    }
    this.rest -= dt;
    if (this.rest > 0) return 'perch';
    this.tmp.copy(this.bound).sub(f.at);
    const left = this.tmp.length();
    if (left < 0.003) {
      this.rest = 1.2 + Math.random() * 4.5;
      if (Math.random() < 0.3) {
        // On to another head.
        f.bloom = b = this.any(this.garden.milkweed, b);
        this.spot(b, 0.5 + Math.random() * 0.9, this.bound);
        this.flitFrom.copy(f.at);
        this.flit = 0;
        this.rest = 1.5 + Math.random() * 2;
      } else this.spot(b, 0.35 + Math.random() * 1.1, this.bound);
      return 'perch';
    }
    // Step by step round the ball of flowers, feet to its surface.
    f.at.addScaledVector(this.tmp, Math.min(1, (0.014 * dt) / left));
    this.side.copy(f.at).sub(b.at).setLength(b.r);
    f.at.copy(b.at).add(this.side);
    f.up.lerp(this.side.normalize(), Math.min(1, dt * 3)).normalize();
    f.ahead.lerp(this.tmp.normalize(), Math.min(1, dt * 2.5)).normalize();
    return 'perch';
  }

  /** What each is doing, for tests. */
  get doing(): Array<{ id: string; state: string; at: THREE.Vector3 }> {
    return this.flyers.map((f) => ({ id: f.animal.object.name, state: f.state, at: f.at }));
  }

  hide(): void {
    for (const f of this.flyers) {
      f.animal.object.visible = false;
      f.state = 'away';
      f.t = Infinity;
    }
  }

  dispose(): void {
    for (const f of this.flyers) f.animal.dispose();
  }
}
