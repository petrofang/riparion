/**
 * The fire tower on Mount Wyatt as feet and eyes find it: six flights winding up inside a steel frame to an open walk round a
 * small cab, and what can be picked out from there. Pure logic; the steel is in world/FireTower.
 *
 * Modelled on the galvanized Aermotor towers of the northeastern summits, whose cabs were seven feet square and stood from
 * 35 feet up. The open walk round the cab is this tower's own.
 */
import { FAR_PLACES, canopyAt } from './Country';
import type { Land, PlaceId } from './Land';
import { smoothstep } from './noise';

/** One flight climbs this far (m); there are FLIGHTS of them. */
export const FLIGHT_RISE = 2.4;
export const FLIGHTS = 6;
/** Height (m) of the walk over the foot of the stairs. */
export const DECK = FLIGHT_RISE * FLIGHTS;
/** Half-length (m) of a flight, and how far out from the middle its centre line lies. */
export const RUN = 1.35;
export const LANE = 1.76;
/** Half-width (m) of the cab (seven feet square) and of the walk round it. */
export const CAB = 1.07;
export const WALK = 2.2;
/** Half-width (m) of the cab's doorway, in its north wall. */
export const DOOR = 0.42;

/** How near (m) a walker's middle may come to a rail or wall. */
const CLEAR = 0.24;
const STEP_UP = 0.5;
/** Nobody steps off a stair from higher than this (m). */
const RAILED = 0.6;
const TABLE = 0.42;

/** Each flight's side of the tower, the first at the south going east: outward normal, then the way it climbs. */
export const SIDES: ReadonlyArray<{ nx: number; nz: number; ux: number; uz: number }> = [
  { nx: 0, nz: 1, ux: 1, uz: 0 },
  { nx: 1, nz: 0, ux: 0, uz: -1 },
  { nx: 0, nz: -1, ux: -1, uz: 0 },
  { nx: -1, nz: 0, ux: 0, uz: 1 },
];

export const TOWER_AT = { x: -524, z: -508 } as const;

export interface Landmark {
  name: string;
  /** A place in the valley, named only once it has been reached; null for the far country. */
  place: PlaceId | null;
  x: number;
  y: number;
  z: number;
}

export class Tower {
  readonly x = TOWER_AT.x;
  readonly z = TOWER_AT.z;
  /** Height (m) of the ground at the foot of the stairs. */
  readonly base: number;

  constructor(land: Land) {
    this.base = land.height(this.x - LANE, this.z + LANE);
  }

  get deck(): number {
    return this.base + DECK;
  }

  /** Tread, landing or floor underfoot for someone whose feet are at height `y`; null where there is only ground. */
  floorAt(x: number, z: number, y: number): number | null {
    const lx = x - this.x;
    const lz = z - this.z;
    if (Math.abs(lx) > WALK + 0.5 || Math.abs(lz) > WALK + 0.5) return null;
    let best: number | null = null;
    const offer = (h: number) => {
      const at = this.base + h;
      if (at <= y + STEP_UP && (best === null || at > best)) best = at;
    };
    for (let i = 0; i < FLIGHTS; i++) {
      const s = SIDES[i % 4];
      const along = lx * s.ux + lz * s.uz;
      const off = lx * s.nx + lz * s.nz - LANE;
      // The first runs on down into the ground, so that it meets it wherever that is.
      if (Math.abs(off) < 0.44 - CLEAR / 2 && along > -RUN - (i ? 0.05 : 0.9) && along <= RUN) offer(FLIGHT_RISE * (i + (along + RUN) / (RUN * 2)));
      // The landing at its head, in the corner where the next begins. The last opens on the walk.
      if (i < FLIGHTS - 1 && off > RUN - LANE - 0.02 && off < 0.3 && along > RUN && along < LANE + 0.3) offer(FLIGHT_RISE * (i + 1));
    }
    const walk = WALK - CLEAR;
    const wellhole = lx > LANE - 0.5 && Math.abs(lz) < RUN;
    if (Math.abs(lx) < walk && Math.abs(lz) < walk && !wellhole) offer(DECK);
    return best;
  }

  /** Whether rails, walls or the table stand in the way of a step. */
  stops(from: { x: number; y: number; z: number }, x: number, z: number, ground: number): boolean {
    const near = Math.abs(from.x - this.x) < WALK + 1 && Math.abs(from.z - this.z) < WALK + 1;
    if (!near || from.y < this.base + 0.15) return false;
    const here = this.floorAt(from.x, from.z, from.y);
    if (here === null) return false;
    if (Math.max(this.floorAt(x, z, from.y) ?? -Infinity, ground) < from.y - RAILED) return true;
    if (here < this.deck - 0.05) return false;
    const [lx, lz] = [x - this.x, z - this.z];
    const inside = Math.max(Math.abs(lx), Math.abs(lz));
    if (Math.hypot(lx, lz) < TABLE) return true;
    const wall = inside > CAB - CLEAR && inside < CAB + CLEAR - 0.06;
    return wall && !(lz < 0 && Math.abs(lx) < DOOR - CLEAR * 0.6);
  }

  /** Whether the floor of the walk lies between an eye above it and something below. */
  covers(eye: { x: number; y: number; z: number }, at: { x: number; y: number; z: number }): boolean {
    if (eye.y < this.deck || at.y > this.deck) return false;
    const t = (eye.y - this.deck) / (eye.y - at.y);
    return Math.abs(eye.x + (at.x - eye.x) * t - this.x) < WALK && Math.abs(eye.z + (at.z - eye.z) * t - this.z) < WALK;
  }

  onDeck(p: { x: number; y: number; z: number }): boolean {
    return Math.abs(p.x - this.x) < WALK && Math.abs(p.z - this.z) < WALK && p.y > this.deck - 0.1;
  }
}

/** Places that make a mark on the country from above. The rest lie hidden under their trees. */
const OPEN_PLACES: readonly PlaceId[] = ['reach', 'farm', 'bog', 'beaver', 'ridge'];

/** Everything with a name that shows from an eye on the tower, over the hills and the tops of the trees. */
export function landmarks(land: Land, eye: { x: number; y: number; z: number }): Landmark[] {
  const far = (['lucas', 'meadow', 'pond'] as const).map((id): Landmark => ({ ...FAR_PLACES[id], y: land.height(FAR_PLACES[id].x, FAR_PLACES[id].z), place: null }));
  // The near end of the pond lies behind a wooded rise; its far half shows.
  const pond = far.find((f) => f.name === FAR_PLACES.pond.name)!;
  pond.x += 50;
  const near = OPEN_PLACES.map((id): Landmark => {
    const p = land.place(id);
    return { name: p.name, x: p.x, z: p.z, y: land.height(p.x, p.z) + (id === 'ridge' ? 15 : 0), place: id };
  });
  return [...far, ...near].filter((m) => shows(land, eye, m));
}

/** Whether nothing wooded or solid stands between an eye and a place on the ground. */
function shows(land: Land, eye: { x: number; y: number; z: number }, to: Landmark): boolean {
  const length = Math.hypot(to.x - eye.x, to.z - eye.z);
  for (let d = 40; d < length - 70; d += 15) {
    const t = d / length;
    const x = eye.x + (to.x - eye.x) * t;
    const z = eye.z + (to.z - eye.z) * t;
    const ground = land.height(x, z);
    if (ground + canopyAt(x, z, ground) * 0.9 > eye.y + (to.y + 3 - eye.y) * t) return false;
  }
  return true;
}

/** Degrees clockwise from true north (-z). */
export const azimuth = (from: { x: number; z: number }, to: { x: number; z: number }): number => ((Math.atan2(to.x - from.x, from.z - to.z) * 180) / Math.PI + 360) % 360;

/** How much of a thing comes through the haze, 0 – 1. */
export const through = (distance: number, haze: number): number => Math.exp(-((distance * haze) ** 2));

/** The landmark looked at, if it can be made out. `look` is a unit direction; only its bearing and a loose tilt matter. */
export function sighted(marks: readonly Landmark[], eye: { x: number; y: number; z: number }, look: { x: number; y: number; z: number }, haze: number): { mark: Landmark; azimuth: number; distance: number } | null {
  let best: { mark: Landmark; azimuth: number; distance: number } | null = null;
  let bestOff = Infinity;
  const flat = Math.hypot(look.x, look.z) || 1e-6;
  for (const mark of marks) {
    const distance = Math.hypot(mark.x - eye.x, mark.z - eye.z);
    if (through(distance, haze) < 0.05) continue;
    const off = Math.acos(Math.min(1, ((mark.x - eye.x) * look.x + (mark.z - eye.z) * look.z) / (flat * distance)));
    const tilt = Math.abs(Math.atan2(look.y, flat) - Math.atan2(mark.y - eye.y, distance));
    // Near things are broad; far ones want a truer aim.
    const room = 0.035 + 0.05 * (1 - smoothstep(300, 1500, distance));
    if (off > room || tilt > 0.13 || off >= bestOff) continue;
    bestOff = off;
    best = { mark, azimuth: azimuth(eye, mark), distance };
  }
  return best;
}
