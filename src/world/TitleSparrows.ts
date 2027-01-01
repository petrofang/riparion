import * as THREE from 'three/webgpu';
import type { FaunaRecord } from '../nature/types';
import { createAnimal, type Animal, type Pose } from './fauna/AnimalModels';
import { recordOf } from './wonders/SkyDance';
import { turnToward } from './wonders/Stage';

/** A place to stand, in metres from the foot of the sign: right, up and toward the viewer. */
export interface Perch {
  x: number;
  y: number;
  z: number;
}

type Singer = (record: FaunaRecord, at: { x: number; y: number; z: number }, volume: number) => void;

interface Sparrow {
  animal: Animal;
  state: 'away' | 'coming' | 'perched' | 'leaving';
  /** Seconds left of this state, or of this stretch of a flight. */
  t: number;
  /** How long the flight takes. */
  flight: number;
  from: THREE.Vector3;
  over: THREE.Vector3;
  to: THREE.Vector3;
  at: THREE.Vector3;
  perch: number;
  yaw: number;
  face: number;
  /** Seconds to the next hop, and through this one. */
  hop: number;
  hopping: number;
  /** Seconds to the next song, and left of this one. */
  song: number;
  singing: number;
  /** A moment's hesitation before following the other one out. */
  startle: number;
}

/** How near (page pixels) the pointer may come. */
const WARY = 115;
const HOP = 0.16;
/** Length of "Old Sam Peabody". */
const SONG = 3.4;

/** Two white-throated sparrows that come down to the sign, look about, sing a little, and go when something comes near. */
export class Sparrows {
  perches: readonly Perch[] = [];
  private readonly birds: Sparrow[];
  private readonly camera: THREE.Camera;
  private readonly sing: Singer;
  private readonly parent: THREE.Group;
  private readonly record = recordOf('white_throated_sparrow');
  private readonly pointer = { x: -1e4, y: -1e4, w: 1, h: 1, reach: WARY };
  private readonly tmp = new THREE.Vector3();
  private readonly last = new THREE.Vector3();

  constructor(parent: THREE.Group, camera: THREE.Camera, sing: Singer) {
    this.parent = parent;
    this.camera = camera;
    this.sing = sing;
    this.birds = [0, 1].map((i) => {
      const animal = createAnimal(this.record, { season: 'summer', seed: 0.2 + i * 0.47 });
      animal.object.rotation.order = 'YXZ';
      animal.object.visible = false;
      parent.add(animal.object);
      return {
        animal, state: 'away', t: 1.6 + i * 2.6, flight: 1, from: new THREE.Vector3(), over: new THREE.Vector3(), to: new THREE.Vector3(), at: new THREE.Vector3(),
        perch: -1, yaw: 0, face: 0, hop: 1, hopping: 0, song: 2 + i * 9, singing: 0, startle: 0,
      };
    });
  }

  point(x: number, y: number, w: number, h: number, zoom: number): void {
    Object.assign(this.pointer, { x, y, w, h, reach: WARY * zoom });
  }

  /** Page distance from the pointer to a place by the sign. */
  private nearness(p: { x: number; y: number; z: number }): number {
    const v = this.tmp.set(p.x, p.y + 0.06, p.z).applyMatrix4(this.parent.matrixWorld).project(this.camera);
    return Math.hypot(((v.x + 1) / 2) * this.pointer.w - this.pointer.x, ((1 - v.y) / 2) * this.pointer.h - this.pointer.y);
  }

  private come(b: Sparrow): void {
    const other = this.birds.find((o) => o !== b)!;
    const free = [...this.perches.keys()].filter((i) => i !== other.perch && this.nearness(this.perches[i]) > this.pointer.reach * 1.5);
    if (!free.length) {
      b.t = 2;
      return;
    }
    b.perch = free[Math.floor(Math.random() * free.length)];
    const p = this.perches[b.perch];
    const side = Math.random() < 0.5 ? -1 : 1;
    b.to.set(p.x, p.y, p.z);
    b.from.set(side * (3.4 + Math.random()), p.y + 0.9 + Math.random() * 0.8, -2.5 - Math.random() * 1.5);
    b.over.set(p.x + side * 0.9, p.y + 0.5, p.z - 0.5);
    this.fly(b, 'coming', 1.5);
  }

  private leave(b: Sparrow): void {
    const side = Math.sign(b.at.x + (Math.random() - 0.5) * 0.4) || 1;
    b.from.copy(b.at);
    b.over.set(b.at.x + side * 0.5, b.at.y + 0.55, b.at.z - 0.2);
    b.to.set(side * (4.2 + Math.random() * 1.5), b.at.y + 1.1 + Math.random(), -3 - Math.random() * 2);
    b.singing = 0;
    b.perch = -1;
    this.fly(b, 'leaving', 1.15);
  }

  private fly(b: Sparrow, state: 'coming' | 'leaving', seconds: number): void {
    b.state = state;
    b.t = b.flight = seconds;
    b.at.copy(b.from);
  }

  update(dt: number, time: number): void {
    for (const b of this.birds) {
      const { object } = b.animal;
      b.t -= dt;
      if (b.state === 'away') {
        object.visible = false;
        if (b.t <= 0 && this.perches.length) this.come(b);
        continue;
      }
      object.visible = true;
      let pose: Pose = 'fly';
      let pitch = 0;
      let speed = 6;
      if (b.state === 'perched') {
        [pose, speed] = [this.perched(b, dt), 0];
      } else {
        const k = Math.min(1, 1 - b.t / b.flight);
        // Brakes as it lands; springs away as it goes.
        const e = b.state === 'coming' ? 1 - (1 - k) ** 1.8 : k ** 1.35;
        this.last.copy(b.at);
        b.at.copy(b.from).multiplyScalar((1 - e) ** 2).addScaledVector(b.over, 2 * e * (1 - e)).addScaledVector(b.to, e * e);
        // Small birds bound along: a burst of wingbeats, then a dip.
        b.at.y += Math.sin(k * 15) * 0.045 * Math.sin(k * Math.PI);
        const [vx, vy, vz] = [b.at.x - this.last.x, b.at.y - this.last.y, b.at.z - this.last.z];
        const run = Math.hypot(vx, vz);
        if (run > 1e-5) b.yaw = k < 0.02 ? Math.atan2(vx, vz) : turnToward(b.yaw, Math.atan2(vx, vz), dt * 14);
        pitch = b.state === 'coming' && k > 0.82 ? -0.5 : -Math.max(-0.5, Math.min(0.5, Math.atan2(vy, run || 1)));
        if (b.t <= 0) this.arrive(b);
      }
      object.position.copy(b.at);
      object.rotation.set(pitch, b.yaw, 0);
      b.animal.animate(pose, time, dt, speed);
    }
  }

  private arrive(b: Sparrow): void {
    if (b.state === 'leaving') {
      b.state = 'away';
      b.t = 7 + Math.random() * 9;
      return;
    }
    b.state = 'perched';
    b.at.copy(b.to);
    b.t = 14 + Math.random() * 16;
    b.face = this.outlook();
    b.hop = 0.5;
    b.song = Math.min(b.song, 1.5 + Math.random() * 5);
  }

  /** Mostly half turned to the viewer, one way or the other. */
  private readonly outlook = (): number => (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 1);

  private perched(b: Sparrow, dt: number): Pose {
    if (b.startle > 0) {
      b.startle -= dt;
      if (b.startle <= 0) this.leave(b);
      return 'alert';
    }
    if (this.nearness(b.at) < this.pointer.reach) {
      b.startle = 0.01;
      // Where one goes the other follows.
      for (const o of this.birds) if (o !== b && o.state === 'perched' && o.startle <= 0) o.startle = 0.12 + Math.random() * 0.25;
      return 'alert';
    }
    if (b.t <= 0) {
      this.leave(b);
      return 'fly';
    }
    b.song -= dt;
    b.singing -= dt;
    if (b.song <= 0) {
      b.song = 11 + Math.random() * 10;
      b.singing = SONG;
      this.sing(this.record, this.parent.localToWorld(this.tmp.copy(b.at)), 0.55);
    }
    if (b.singing > 0) return 'sing';
    b.hop -= dt;
    if (b.hop <= 0) {
      b.hop = 1.2 + Math.random() * 3.5;
      b.hopping = HOP;
      b.face = this.outlook();
    }
    if (b.hopping > 0) {
      b.hopping = Math.max(0, b.hopping - dt);
      b.at.y = b.to.y + Math.sin((b.hopping / HOP) * Math.PI) * 0.022;
      b.yaw = turnToward(b.yaw, b.face, dt * 16);
    }
    return 'perch';
  }

  hide(): void {
    for (const b of this.birds) {
      b.animal.object.visible = false;
      b.state = 'away';
      b.t = Infinity;
    }
  }

  dispose(): void {
    for (const b of this.birds) b.animal.dispose();
  }
}
