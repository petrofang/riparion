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

/** The top edge of the sign, along which birds hop: its height at a distance right of the middle, and how far it runs each way. */
export interface Ledge {
  half: number;
  z: number;
  height(x: number): number;
}

type Singer = (record: FaunaRecord, at: { x: number; y: number; z: number }, volume: number) => void;

interface Bird {
  animal: Animal;
  record: FaunaRecord;
  /** The sparrows keep the sign. Others come and go. */
  resident: boolean;
  state: 'away' | 'flying' | 'perched';
  /** Seconds left of a flight, or of being away. */
  t: number;
  /** Seconds a visitor still means to stay. */
  visit: number;
  flight: number;
  from: THREE.Vector3;
  over: THREE.Vector3;
  to: THREE.Vector3;
  at: THREE.Vector3;
  /** Standing on the sign, rather than on a stone or a twig. */
  onSign: boolean;
  yaw: number;
  face: number;
  /** Hops still to make along the sign, and seconds through this one. */
  hops: number;
  stride: number;
  hopping: number;
  hopFrom: number;
  /** Seconds to its next idea. */
  next: number;
  /** Seconds of attention it is paying to the bird beside it. */
  chat: number;
  song: number;
  singing: number;
  startle: number;
  leaving: boolean;
}

/** How near (page pixels) the pointer may come. */
const WARY = 115;
const HOP = 0.15;
/** Closest (m) that two birds will stand. */
const ROOM = 0.15;
/** Seconds each song lasts: "Old Sam Peabody", and "chick-a-dee-dee". */
const SONG: Readonly<Record<string, number>> = { white_throated_sparrow: 3.4, black_capped_chickadee: 1.2 };

/**
 * Two white-throated sparrows that live about the sign, and a chickadee that drops in on them. They hop along the top, stand
 * and face each other, follow one another to a stone or a twig and back, and keep out of the pointer's way.
 */
export class TitleBirds {
  ledge: Ledge | null = null;
  /** Stones and twigs to go to, besides the sign. */
  spots: readonly Perch[] = [];
  private readonly birds: Bird[];
  private readonly camera: THREE.Camera;
  private readonly sing: Singer;
  private readonly parent: THREE.Group;
  private readonly pointer = { x: -1e4, y: -1e4, w: 1, h: 1, reach: WARY };
  private readonly tmp = new THREE.Vector3();
  private readonly last = new THREE.Vector3();

  constructor(parent: THREE.Group, camera: THREE.Camera, sing: Singer) {
    this.parent = parent;
    this.camera = camera;
    this.sing = sing;
    const make = (id: string, seed: number, first: number, resident: boolean): Bird => {
      const record = recordOf(id);
      const animal = createAnimal(record, { season: 'summer', seed });
      animal.object.rotation.order = 'YXZ';
      animal.object.visible = false;
      parent.add(animal.object);
      const v = () => new THREE.Vector3();
      return {
        animal, record, resident, state: 'away', t: first, visit: 0, flight: 1, from: v(), over: v(), to: v(), at: v(), onSign: false, yaw: 0, face: 0,
        hops: 0, stride: 0, hopping: 0, hopFrom: 0, next: 1, chat: 0, song: 2 + first * 2, singing: 0, startle: 0, leaving: false,
      };
    };
    this.birds = [
      make('white_throated_sparrow', 0.2, 1.4, true), make('white_throated_sparrow', 0.67, 3.6, true),
      make('black_capped_chickadee', 0.4, 12 + Math.random() * 14, false),
    ];
  }

  point(x: number, y: number, w: number, h: number, zoom: number): void {
    Object.assign(this.pointer, { x, y, w, h, reach: WARY * zoom });
  }

  /** Where a place by the sign falls on the page: −1 to 1 each way. */
  private project(p: Perch): THREE.Vector3 {
    return this.tmp.set(p.x, p.y + 0.06, p.z).applyMatrix4(this.parent.matrixWorld).project(this.camera);
  }

  /** Page distance from the pointer to a place by the sign. */
  private nearness(p: Perch): number {
    const v = this.project(p);
    return Math.hypot(((v.x + 1) / 2) * this.pointer.w - this.pointer.x, ((1 - v.y) / 2) * this.pointer.h - this.pointer.y);
  }

  /** Whether a bird there would be in the picture. */
  private seen(p: Perch): boolean {
    const v = this.project(p);
    return Math.abs(v.x) < 0.95 && Math.abs(v.y) < 0.93;
  }

  /** Whether a bird may go there: nobody else is there, bound there or about to hop past, and the pointer is not near. */
  private free(p: Perch, b: Bird): boolean {
    return this.nearness(p) > this.pointer.reach * 1.5 && this.birds.every((o) => {
      if (o === b || o.state === 'away') return true;
      const from = o.state === 'perched' ? o.at.x : o.to.x;
      const x = Math.max(Math.min(from, o.to.x), Math.min(Math.max(from, o.to.x), p.x));
      return Math.hypot(x - p.x, o.to.y - p.y, o.to.z - p.z) > ROOM;
    });
  }

  private onLedge(x: number): Perch {
    const l = this.ledge!;
    const at = Math.max(-l.half, Math.min(l.half, x));
    return { x: at, y: l.height(at), z: l.z };
  }

  private readonly some = <T>(list: readonly T[]): T | undefined => list[Math.floor(Math.random() * list.length)];

  /** A free place on the sign, near `x` if that is given. */
  private signPlace(b: Bird, x?: number): Perch | undefined {
    const tries = Array.from({ length: 8 }, (_, i) => this.onLedge(x === undefined ? (Math.random() * 2 - 1) * this.ledge!.half : x + (i % 2 ? 1 : -1) * (ROOM + 0.03 + i * 0.05)));
    return tries.find((p) => this.free(p, b));
  }

  private spotPlace(b: Bird, near?: Perch): Perch | undefined {
    const open = this.spots.filter((p) => this.free(p, b) && this.seen(p) && Math.hypot(p.x - b.at.x, p.z - b.at.z) > 0.1);
    if (!near) return this.some(open);
    return open.sort((p, q) => Math.hypot(p.x - near.x, p.y - near.y, p.z - near.z) - Math.hypot(q.x - near.x, q.y - near.y, q.z - near.z))[0];
  }

  private fly(b: Bird, to: Perch, onSign: boolean): void {
    b.from.copy(b.at);
    b.to.set(to.x, to.y, to.z);
    const far = b.from.distanceTo(b.to);
    b.over.addVectors(b.from, b.to).multiplyScalar(0.5);
    b.over.y = Math.max(b.from.y, b.to.y) + 0.25 + far * 0.12;
    // From one side of the boards to the other they go over the top.
    if (this.ledge && b.from.x * b.to.x < 0 && Math.min(Math.abs(b.from.x), Math.abs(b.to.x)) > this.ledge.half) b.over.y = this.ledge.height(0) * 2 - Math.min(b.from.y, b.to.y) + 0.5;
    b.onSign = onSign;
    b.state = 'flying';
    b.flight = b.t = 0.42 + far * 0.24;
    b.hops = b.hopping = b.singing = b.chat = 0;
  }

  /** Off the edge of the picture, for a visitor or when there is nowhere else. */
  private leave(b: Bird, away: number): void {
    const side = Math.sign(b.at.x + (Math.random() - 0.5) * 0.4) || 1;
    this.fly(b, { x: side * 5.4, y: b.at.y + 1.2 + Math.random(), z: -3 - Math.random() * 2 }, false);
    b.leaving = true;
    b.song = Math.max(b.song, 1);
    b.next = away;
  }

  update(dt: number, time: number): void {
    if (!this.ledge) return;
    for (const b of this.birds) {
      const { object } = b.animal;
      b.t -= dt;
      if (b.state === 'away') {
        object.visible = false;
        if (b.t <= 0) this.arrive(b);
        continue;
      }
      object.visible = true;
      b.visit -= dt;
      let pose: Pose = 'fly';
      let pitch = 0;
      let speed = 6;
      if (b.state === 'perched') [pose, speed] = [this.perched(b, dt), 0];
      if (b.state === 'flying') {
        pose = 'fly';
        speed = 6;
        pitch = this.wing(b, dt);
      }
      object.position.copy(b.at);
      object.rotation.set(pitch, b.yaw, 0);
      b.animal.animate(pose, time, dt, speed);
    }
  }

  private arrive(b: Bird): void {
    const company = this.birds.find((o) => o !== b && o.state === 'perched' && o.onSign);
    const place = this.signPlace(b, b.resident || !company || Math.random() < 0.4 ? undefined : company.at.x);
    if (!place) {
      b.t = 2;
      return;
    }
    const side = Math.sign(place.x + (Math.random() - 0.5) * 0.8) || 1;
    b.at.set(side * (4 + Math.random()), place.y + 0.9 + Math.random() * 0.6, -2.5 - Math.random() * 1.5);
    b.leaving = false;
    this.fly(b, place, true);
    b.yaw = Math.atan2(b.to.x - b.from.x, b.to.z - b.from.z);
    if (!b.resident) {
      b.visit = 18 + Math.random() * 24;
      b.song = 3 + Math.random() * 5;
    }
  }

  /** One step of a flight. Returns its tilt. */
  private wing(b: Bird, dt: number): number {
    const k = Math.min(1, 1 - b.t / b.flight);
    // Springs away, and brakes as it lands.
    const e = b.leaving ? k ** 1.35 : k < 0.5 ? 2 * k * k : 1 - 2 * (1 - k) ** 2;
    this.last.copy(b.at);
    b.at.copy(b.from).multiplyScalar((1 - e) ** 2).addScaledVector(b.over, 2 * e * (1 - e)).addScaledVector(b.to, e * e);
    // Small birds bound along: a burst of wingbeats, then a dip.
    b.at.y += Math.sin(k * 15) * 0.03 * Math.sin(k * Math.PI);
    const [vx, vy, vz] = [b.at.x - this.last.x, b.at.y - this.last.y, b.at.z - this.last.z];
    const run = Math.hypot(vx, vz);
    if (run > 1e-5) b.yaw = turnToward(b.yaw, Math.atan2(vx, vz), dt * 14);
    if (b.t <= 0) this.land(b);
    return !b.leaving && k > 0.82 ? -0.5 : -Math.max(-0.5, Math.min(0.5, Math.atan2(vy, run || 1)));
  }

  private land(b: Bird): void {
    if (b.leaving) {
      b.state = 'away';
      b.t = b.next;
      return;
    }
    b.state = 'perched';
    b.at.copy(b.to);
    b.face = this.outlook();
    b.next = 0.4 + Math.random();
    // Company that lands close by is looked at.
    for (const o of this.birds) {
      if (o === b || o.state !== 'perched' || o.at.distanceTo(b.at) > 0.5) continue;
      this.regard(b, o);
      this.regard(o, b);
    }
  }

  /** Mostly half turned to the viewer, one way or the other. */
  private readonly outlook = (): number => (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random());

  /** Turns to face another for a moment. */
  private regard(b: Bird, o: Bird): void {
    if (b.hops) return;
    b.face = Math.sign(o.at.x - b.at.x || 1) * 1.25;
    b.chat = 0.8 + Math.random() * 1.6;
    b.next = Math.max(b.next, b.chat);
  }

  private neighbour(b: Bird): Bird | undefined {
    return this.birds.filter((o) => o !== b && o.state === 'perched' && o.onSign === b.onSign).sort((p, q) => p.at.distanceTo(b.at) - q.at.distanceTo(b.at))[0];
  }

  /** Sets off along the sign in hops, stopping short of anyone in the way. */
  private hopTo(b: Bird, x: number): void {
    if (b.hopping > 0) return;
    const l = this.ledge!;
    let goal = Math.max(-l.half, Math.min(l.half, x));
    const way = Math.sign(goal - b.at.x);
    for (const o of this.birds) {
      if (o === b || o.state === 'away' || !o.onSign) continue;
      for (const ox of o.state === 'perched' ? [o.at.x, o.to.x] : [o.to.x]) if ((ox - b.at.x) * way > 0) goal = way > 0 ? Math.min(goal, ox - ROOM) : Math.max(goal, ox + ROOM);
    }
    const far = (goal - b.at.x) * way;
    if (far < 0.03) return;
    b.hops = Math.max(1, Math.round(far / 0.065));
    b.stride = (far / b.hops) * way;
    b.to.set(goal, l.height(goal), l.z);
    b.face = way * 1.2;
    b.chat = 0;
  }

  private perched(b: Bird, dt: number): Pose {
    const close = this.nearness(b.at) < this.pointer.reach;
    if (b.startle > 0) {
      b.startle -= close ? 1 : dt;
      if (b.startle <= 0) this.flee(b);
      return 'alert';
    }
    if (close) {
      b.startle = 0.01;
      // Where one goes the others follow.
      for (const o of this.birds) if (o !== b && o.state === 'perched' && o.startle <= 0 && o.at.distanceTo(b.at) < 0.9) o.startle = 0.12 + Math.random() * 0.3;
      return 'alert';
    }
    b.yaw = turnToward(b.yaw, b.face, dt * 15);
    if (b.hopping > 0) {
      b.hopping = Math.max(0, b.hopping - dt);
      const k = 1 - b.hopping / HOP;
      const x = b.stride && b.hops ? b.hopFrom + b.stride * k : b.at.x;
      b.at.x = x;
      b.at.y = (b.onSign ? this.ledge!.height(x) : b.to.y) + Math.sin(k * Math.PI) * 0.024;
      if (b.hopping === 0) {
        if (b.hops) b.hops--;
        b.at.y = b.onSign ? this.ledge!.height(b.at.x) : b.to.y;
        b.next = b.hops ? 0.03 + Math.random() * 0.14 : 0.4 + Math.random() * (b.resident ? 2.2 : 0.9);
      }
      return 'perch';
    }
    b.song -= dt;
    b.singing -= dt;
    b.chat -= dt;
    if (b.song <= 0) {
      b.song = 11 + Math.random() * 12;
      b.singing = SONG[b.record.id] ?? 1;
      this.sing(b.record, this.parent.localToWorld(this.tmp.copy(b.at)), 0.55);
      // The other one listens, and after a while it answers.
      const o = this.neighbour(b);
      if (o && o.resident && b.resident) {
        this.regard(o, b);
        o.song = Math.min(o.song, b.singing + 1.5 + Math.random() * 4);
        if (o.song < b.singing + 0.8) o.song = b.singing + 0.8;
      }
    }
    if (b.singing > 0) return 'sing';
    b.next -= dt;
    if (b.next <= 0) {
      if (b.hops) this.spring(b);
      else if (!b.resident && b.visit <= 0) this.leave(b, 16 + Math.random() * 24);
      else this.idea(b);
      if (b.state !== 'perched') return 'fly';
    }
    return b.chat > 0 && Math.sin(b.chat * 9) > 0.2 ? 'alert' : 'perch';
  }

  private spring(b: Bird): void {
    b.hopping = HOP;
    b.hopFrom = b.at.x;
  }

  /** What a bird does next, by inclination and by who is beside it. */
  private idea(b: Bird): void {
    b.next = b.resident ? 0.8 + Math.random() * 2.4 : 0.3 + Math.random() * 0.9;
    const mate = this.neighbour(b);
    const gap = mate ? Math.abs(mate.at.x - b.at.x) : Infinity;
    const roll = Math.random();
    if (!b.onSign) {
      // A stone or a twig will do for a little while.
      const back = roll < (b.resident ? 0.24 : 0.3) ? this.signPlace(b, mate && Math.random() < 0.5 ? mate.at.x : undefined) : undefined;
      if (back) return this.fly(b, back, true);
      const on = roll > 0.86 ? this.spotPlace(b) : undefined;
      if (on) return this.fly(b, on, false);
      b.face = this.outlook();
      this.spring(b);
      return;
    }
    if (roll < 0.1) {
      const away = this.spotPlace(b);
      if (away) {
        this.fly(b, away, false);
        // As often as not the other goes along.
        if (mate && Math.random() < (b.resident && mate.resident ? 0.65 : 0.35)) this.follow(mate, b);
        return;
      }
    }
    if (mate && gap > ROOM * 1.6 && roll < 0.42) return this.hopTo(b, mate.at.x);
    if (mate && gap <= ROOM * 1.6 && roll < 0.55) {
      this.regard(b, mate);
      this.regard(mate, b);
      // Close quarters with a chickadee are too close.
      if (b.resident !== mate.resident && Math.random() < 0.6) this.hopTo(b.resident ? b : mate, (b.resident ? b : mate).at.x + Math.sign((b.resident ? b.at.x - mate.at.x : mate.at.x - b.at.x) || 1) * 0.25);
      return;
    }
    if (roll < 0.82) return this.hopTo(b, b.at.x + (Math.random() < 0.5 ? -1 : 1) * (0.07 + Math.random() * (b.resident ? 0.45 : 0.3)));
    b.face = this.outlook();
    b.stride = 0;
    this.spring(b);
  }

  private follow(b: Bird, leader: Bird): void {
    const near = { x: leader.to.x, y: leader.to.y, z: leader.to.z };
    const at = this.spotPlace(b, near);
    if (at && !b.singing) this.fly(b, at, false);
  }

  /** Out of the pointer's way, and no farther than it must. */
  private flee(b: Bird): void {
    const [rock, sign] = [this.spotPlace(b), this.signPlace(b)];
    const to = rock && (!sign || Math.random() < 0.75) ? rock : sign;
    if (to) this.fly(b, to, to === sign);
    else this.leave(b, 4 + Math.random() * 4);
  }

  /** What each is doing, for tests. */
  get doing(): Array<{ id: string; state: string; at: THREE.Vector3; seen: boolean; onSign: boolean }> {
    return this.birds.map((b) => ({ id: b.record.id, state: b.state, at: b.at, seen: this.seen(b.at), onSign: b.onSign }));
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
