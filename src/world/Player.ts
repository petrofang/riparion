import * as THREE from 'three/webgpu';
import { walkable } from '../nature/Land';
import { CLIMB, DROP, STAND, STEP, climbTime, climbing, type Tops } from '../nature/Scramble';
import type { TerrainMesh } from './TerrainMesh';

const EYE = 1.65;
const CROUCH_EYE = 0.95;
const WALK = 3.2;
const SPRINT = 6.2;
const WADE = 1.5;
const MAX_PITCH = Math.PI * 0.47;
/** Deepest water (m) the player will wade into. */
const MAX_DEPTH = 1.15;
const BODY_RADIUS = 0.28;
/** Fastest (m/s) the eye follows the feet up or down a step. */
const EYE_SPEED = 2.3;
/** How far (radians) something may stray from the middle of the view before the eye follows, and how fast it does (per second). */
const FOLLOW_SLACK = 0.02;
const FOLLOW_SPEED = 1.1;
/** Steepest bank (m per m) that can be scrambled up out of water, which a walker on dry ground would go round. */
const CLAMBER = 1.9;

export type StepSurface = 'grass' | 'water' | 'gravel';

/** First-person walker: pointer-lock mouse look, WASD movement over the heightfield, wading and head bob. */
export class Player {
  readonly position = new THREE.Vector3();
  yaw = 0;
  pitch = -0.05;
  sensitivity = 0.0022;
  /** Slows the view while looking through a lens. */
  lookScale = 1;
  crouching = false;
  /** Share of the usual pace, when something makes walking awkward. */
  pace = 1;
  /** Water depth at the player's feet (0 when on land). */
  wading = 0;
  onStep: ((surface: StepSurface, intensity: number) => void) | null = null;

  private readonly camera: THREE.PerspectiveCamera;
  private readonly terrain: TerrainMesh;
  private readonly keys = new Set<string>();
  private readonly velocity = new THREE.Vector2();
  private stepPhase = 0;
  private eye = EYE;
  private bob = 0;
  enabled = true;
  /** Trunks near a point, so the player walks around trees instead of through them. */
  obstacles: ((x: number, z: number) => Array<{ x: number; z: number; radius: number }>) | null = null;

  /** Walls, trunks and boulders that can be got over or under. */
  tops: Tops | null = null;
  /** A climb under way: from where, to where, and how far through it is (s). */
  private climb: { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; time: number; takes: number; grip: boolean } | null = null;
  /** How far (m) the eye still lags behind the feet after a step up or down. */
  private lag = 0;
  /** Height (m) of what hangs overhead. */
  private roof = Infinity;
  private lean = 0;
  /** Some people are made ill by a view that tips and nods. */
  private readonly steady = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  /** Whether something other than the ground stops a step to a point: rails and walls up off it. */
  barrier: ((from: THREE.Vector3, x: number, z: number) => boolean) | null = null;

  constructor(camera: THREE.PerspectiveCamera, terrain: TerrainMesh, dom: HTMLElement) {
    this.camera = camera;
    this.terrain = terrain;
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      this.keys.add(e.code);
      if (e.code === 'KeyC') this.crouching = !this.crouching;
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    document.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== dom || !this.enabled) return;
      const s = this.sensitivity * this.lookScale;
      this.look(-e.movementX * s, -e.movementY * s);
    });
  }

  look(dYaw: number, dPitch: number): void {
    this.yaw += dYaw;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dPitch, -MAX_PITCH, MAX_PITCH);
  }

  teleport(x: number, z: number, yaw = this.yaw, pitch = this.pitch): void {
    this.position.set(x, this.terrain.groundAt(x, z), z);
    this.yaw = yaw;
    this.pitch = pitch;
    this.velocity.set(0, 0);
    this.update(0);
  }

  /** Turns to face a world point. */
  lookAt(x: number, y: number, z: number): void {
    const eye = this.camera.position;
    const dx = x - eye.x;
    const dz = z - eye.z;
    this.yaw = Math.atan2(-dx, -dz);
    this.pitch = Math.atan2(y - eye.y, Math.hypot(dx, dz));
  }

  /**
   * Lets the eye go with something on the move: keeps pace with it, and eases it back toward the middle of the view. The mouse
   * still turns the head meanwhile, and too quick a thing gets away.
   * @param at where it is now
   * @param going its velocity, m/s
   */
  follow(at: { x: number; y: number; z: number }, going: { x: number; y: number; z: number }, dt: number): void {
    const eye = this.camera.position;
    const bearing = (s: number) => [Math.atan2(eye.x - at.x - going.x * s, eye.z - at.z - going.z * s), Math.atan2(at.y + going.y * s - eye.y, Math.hypot(at.x + going.x * s - eye.x, at.z + going.z * s - eye.z))];
    const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
    const [yaw, pitch] = bearing(0);
    const [nextYaw, nextPitch] = bearing(dt);
    const turn = wrap(yaw - this.yaw);
    const lift = pitch - this.pitch;
    const off = Math.hypot(turn, lift);
    const slack = FOLLOW_SLACK * Math.min(1, this.lookScale);
    const ease = off > slack ? ((off - slack) / off) * (1 - Math.exp(-dt * 4)) : 0;
    const dYaw = wrap(nextYaw - yaw) + turn * ease;
    const dPitch = nextPitch - pitch + lift * ease;
    const most = Math.min(1, (FOLLOW_SPEED * dt) / Math.max(1e-6, Math.hypot(dYaw, dPitch)));
    this.look(dYaw * most, dPitch * most);
  }

  get climbing(): boolean {
    return this.climb !== null;
  }

  /** Ground, or whatever lies on it that the feet are on. */
  private floor(x: number, z: number, feet: number): number {
    return Math.max(this.terrain.groundAt(x, z, feet), this.tops?.under(x, z, feet) ?? -Infinity);
  }

  /** Begins to climb what stands in the way, if there is somewhere to stand on top of it. */
  private reach(dx: number, dz: number, y: number): void {
    const { x, y: feet, z } = this.position;
    // A little past the edge, so that both feet come down on it.
    for (const on of [0.55, 0.42, 0.32]) {
      const [tx, tz] = [x + dx * on, z + dz * on];
      const top = this.tops!.under(tx, tz, feet + CLIMB - STEP);
      if (top < y - 0.35 || top <= feet + STEP || top > feet + CLIMB) continue;
      if (this.obstacles?.(tx, tz).some((o) => Math.hypot(tx - o.x, tz - o.z) < o.radius + BODY_RADIUS * 0.6)) continue;
      this.climb = { x0: x, y0: feet, z0: z, x1: tx, y1: top, z1: tz, time: 0, takes: climbTime(top - feet), grip: false };
      this.velocity.set(0, 0);
      return;
    }
  }

  private climbOn(dt: number): void {
    const c = this.climb!;
    c.time += dt;
    const t = Math.min(1, c.time / c.takes);
    const { up, forward, lean } = climbing(t);
    this.position.set(c.x0 + (c.x1 - c.x0) * forward, c.y0 + (c.y1 - c.y0) * up, c.z0 + (c.z1 - c.z0) * forward);
    this.lean = lean;
    if (!c.grip && t > 0.15) {
      c.grip = true;
      this.onStep?.('gravel', 0.5);
    }
    if (t < 1) return;
    this.onStep?.('gravel', 0.8);
    this.climb = null;
  }

  /** Unit forward vector on the ground plane. */
  forward(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  get speed(): number {
    return this.velocity.length();
  }

  update(dt: number): void {
    let mx = 0;
    let mz = 0;
    if (this.enabled) {
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) mz -= 1;
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) mz += 1;
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) mx -= 1;
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) mx += 1;
    }
    const ground = this.floor(this.position.x, this.position.z, this.position.y);
    this.wading = Math.max(0, (this.terrain.waterSurfaceAt(this.position.x, this.position.z) ?? -Infinity) - ground);
    const sprint = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    let speed = sprint && !this.crouching ? SPRINT : WALK;
    const stooped = this.crouching || this.roof < this.position.y + STAND;
    if (stooped) speed *= 0.5;
    if (this.wading > 0.15) speed = Math.min(speed, WADE);
    speed *= this.pace;

    const len = Math.hypot(mx, mz) || 1;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const wx = ((mx * cos + mz * sin) / len) * speed;
    const wz = ((-mx * sin + mz * cos) / len) * speed;
    const k = 1 - Math.exp(-dt * 9);
    this.velocity.x += (wx - this.velocity.x) * k;
    this.velocity.y += (wz - this.velocity.y) * k;

    // The brook leans on whoever is in it. Feet hold against shallow or slow water, and begin to slip as depth times speed mounts.
    const push = this.enabled && this.wading > 0.12 ? this.terrain.currentAt(this.position.x, this.position.z) : null;
    if (push) {
      const force = this.wading * Math.hypot(push.x, push.z);
      const moving = Math.min(1, Math.hypot(wx, wz));
      const hold = (0.35 * moving * Math.min(1, force / 0.3) + 0.55 * THREE.MathUtils.smoothstep(force, 0.3, 0.9)) * k;
      this.velocity.x += push.x * hold;
      this.velocity.y += push.z * hold;
    }

    if (this.climb) this.climbOn(dt);
    else if (dt > 0 && this.velocity.lengthSq() > 1e-4) {
      let nx = this.position.x + this.velocity.x * dt;
      let nz = this.position.z + this.velocity.y * dt;
      if (!walkable(nx, nz)) {
        if (walkable(nx, this.position.z)) nz = this.position.z;
        else if (walkable(this.position.x, nz)) nx = this.position.x;
        else [nx, nz] = [this.position.x, this.position.z];
      }
      for (const o of this.obstacles?.(nx, nz) ?? []) {
        const ox = nx - o.x;
        const oz = nz - o.z;
        const gap = Math.hypot(ox, oz) || 1e-3;
        const reach = o.radius + BODY_RADIUS;
        if (gap < reach) {
          nx = o.x + (ox / gap) * reach;
          nz = o.z + (oz / gap) * reach;
        }
      }
      if (this.barrier?.(this.position, nx, nz)) {
        // Slide along a rail or a wall, as far as it lets one.
        if (!this.barrier(this.position, nx, this.position.z)) nz = this.position.z;
        else if (!this.barrier(this.position, this.position.x, nz)) nx = this.position.x;
        else [nx, nz] = [this.position.x, this.position.z];
      }
      const feet = this.position.y;
      let met = this.tops?.meet(nx, nz, feet, this.terrain.groundAt(nx, nz, feet)) ?? null;
      if (met && met.act !== 'walk') {
        const pace = this.velocity.length() || 1;
        const [dx, dz] = [this.velocity.x / pace, this.velocity.y / pace];
        // Only someone walking into a thing climbs it; brushing past is not enough.
        if (met.act === 'climb' && Math.hypot(mx, mz) > 0 && this.wading < 0.5) this.reach(dx, dz, met.y);
        if (this.climb) return this.settle(dt, false);
        // Otherwise slide along it.
        const passes = (x: number, z: number) => this.tops!.meet(x, z, feet, this.terrain.groundAt(x, z, feet)).act === 'walk';
        if (passes(nx, this.position.z)) nz = this.position.z;
        else if (passes(this.position.x, nz)) nx = this.position.x;
        else [nx, nz] = [this.position.x, this.position.z];
        met = this.tops!.meet(nx, nz, feet, this.terrain.groundAt(nx, nz, feet));
      }
      const depth = (this.terrain.waterSurfaceAt(nx, nz) ?? -Infinity) - this.terrain.groundAt(nx, nz, this.position.y);
      // Too steep to climb: slide along instead of walking up cliffs.
      const on = this.floor(nx, nz, feet);
      const bare = on <= this.terrain.groundAt(nx, nz, feet) && ground <= this.terrain.groundAt(this.position.x, this.position.z, feet);
      // A slope is judged by its steepness; a log or a stone by its height, up or down.
      const rise = on - ground;
      const fits = bare ? rise / Math.max(1e-3, Math.hypot(nx - this.position.x, nz - this.position.z)) < (this.wading > 0.05 ? CLAMBER : 1.1) : rise <= STEP + 0.02 && rise > -DROP;
      if (fits && (depth < MAX_DEPTH || depth < this.wading)) {
        this.position.x = nx;
        this.position.z = nz;
      } else this.velocity.multiplyScalar(0.3);
      const moved = this.velocity.length() * dt;
      const before = this.stepPhase;
      this.stepPhase += moved / (sprint ? 1.6 : 1.25);
      if (Math.floor(before * 2) !== Math.floor(this.stepPhase * 2)) {
        const d = this.terrain.distanceToStream(this.position.x, this.position.z);
        this.onStep?.(this.wading > 0.05 ? 'water' : d < 3.4 || !bare ? 'gravel' : 'grass', Math.min(1, this.velocity.length() / WALK));
      }
    }
    this.settle(dt, true);
  }

  /** Puts the feet down, and brings the eye after them. */
  private settle(dt: number, stand: boolean): void {
    if (stand && !this.climb) {
      const was = this.position.y;
      this.position.y = this.floor(this.position.x, this.position.z, was);
      const moved = this.position.y - was;
      // Ground rises and falls smoothly; a step up or a drop does not, so the eye takes a moment over it.
      if (dt > 0 && Math.abs(moved) > 0.04 + this.velocity.length() * dt * 1.2) {
        this.lag = THREE.MathUtils.clamp(this.lag - moved, -DROP, DROP);
        if (moved < -0.5) this.onStep?.('grass', 1);
      } else if (dt === 0) this.lag = 0;
      const { x, y, z } = this.position;
      this.roof = this.tops?.meet(x, z, y, this.terrain.groundAt(x, z, y)).roof ?? Infinity;
    }
    // A drop is a hop down, not a fall of the camera.
    this.lag -= THREE.MathUtils.clamp(this.lag * (1 - Math.exp(-dt * 8)), -EYE_SPEED * dt, EYE_SPEED * dt);
    if (!this.climb) this.lean *= Math.exp(-dt * 9);

    const targetEye = Math.min(this.crouching ? CROUCH_EYE : EYE, this.roof - this.position.y - 0.14);
    this.eye += (targetEye - this.eye) * (1 - Math.exp(-dt * 8));
    const moving = Math.min(1, this.velocity.length() / WALK);
    this.bob += (moving - this.bob) * (1 - Math.exp(-dt * 6));
    const bobY = Math.sin(this.stepPhase * Math.PI * 2) * 0.035 * this.bob;
    const bobX = Math.cos(this.stepPhase * Math.PI) * 0.025 * this.bob;

    // Climbing, the head goes down to the hands and comes up with the body.
    const bow = this.lean * (this.steady ? 0.3 : 1);
    this.camera.position.set(this.position.x, this.position.y + this.eye + bobY + this.lag - bow * 0.22, this.position.z);
    this.camera.rotation.set(THREE.MathUtils.clamp(this.pitch - bow * 0.17, -MAX_PITCH, MAX_PITCH), this.yaw, bobX * 0.3 + (this.steady ? 0 : bow * 0.035), 'YXZ');
    this.camera.translateX(bobX);
  }
}
