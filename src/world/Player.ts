import * as THREE from 'three/webgpu';
import { WORLD_HALF } from '../nature/Land';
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
    const ground = this.terrain.groundAt(this.position.x, this.position.z, this.position.y);
    this.wading = Math.max(0, (this.terrain.waterSurfaceAt(this.position.x, this.position.z) ?? -Infinity) - ground);
    const sprint = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    let speed = sprint && !this.crouching ? SPRINT : WALK;
    if (this.crouching) speed *= 0.5;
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

    if (dt > 0 && this.velocity.lengthSq() > 1e-4) {
      let nx = THREE.MathUtils.clamp(this.position.x + this.velocity.x * dt, -WORLD_HALF, WORLD_HALF);
      let nz = THREE.MathUtils.clamp(this.position.z + this.velocity.y * dt, -WORLD_HALF, WORLD_HALF);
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
      const depth = (this.terrain.waterSurfaceAt(nx, nz) ?? -Infinity) - this.terrain.groundAt(nx, nz, this.position.y);
      // Too steep to climb: slide along instead of walking up cliffs.
      const rise = this.terrain.groundAt(nx, nz, this.position.y) - ground;
      const run = Math.hypot(nx - this.position.x, nz - this.position.z) || 1e-3;
      if (rise / run < (this.wading > 0.05 ? CLAMBER : 1.1) && (depth < MAX_DEPTH || depth < this.wading)) {
        this.position.x = nx;
        this.position.z = nz;
      } else this.velocity.multiplyScalar(0.3);
      const moved = this.velocity.length() * dt;
      const before = this.stepPhase;
      this.stepPhase += moved / (sprint ? 1.6 : 1.25);
      if (Math.floor(before * 2) !== Math.floor(this.stepPhase * 2)) {
        const d = this.terrain.distanceToStream(this.position.x, this.position.z);
        this.onStep?.(this.wading > 0.05 ? 'water' : d < 3.4 ? 'gravel' : 'grass', Math.min(1, this.velocity.length() / WALK));
      }
    }
    this.position.y = this.terrain.groundAt(this.position.x, this.position.z, this.position.y);

    const targetEye = this.crouching ? CROUCH_EYE : EYE;
    this.eye += (targetEye - this.eye) * (1 - Math.exp(-dt * 8));
    const moving = Math.min(1, this.velocity.length() / WALK);
    this.bob += (moving - this.bob) * (1 - Math.exp(-dt * 6));
    const bobY = Math.sin(this.stepPhase * Math.PI * 2) * 0.035 * this.bob;
    const bobX = Math.cos(this.stepPhase * Math.PI) * 0.025 * this.bob;

    this.camera.position.set(this.position.x, this.position.y + this.eye + bobY, this.position.z);
    this.camera.rotation.set(this.pitch, this.yaw, bobX * 0.3, 'YXZ');
    this.camera.translateX(bobX);
  }
}
