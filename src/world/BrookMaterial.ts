import {
  attribute, cameraPosition, float, fract, mix, normalize, positionLocal, positionWorld, smoothstep, texture, time, transformNormalToView, uniform, vec2, vec3,
} from 'three/tsl';
import * as THREE from 'three/webgpu';
import { groundTexture } from './GroundMaterial';
import { iceLine, rainOn, windStrength, windTravel } from './weather/WeatherNodes';

/** How far (m) the brook stands above its lowest summer water. */
export const brookRise = uniform(0.1);

/** Seconds the surface is carried before its pattern is laid afresh. Two patterns take turns, so the change never shows. */
const CARRY = 2.4;

/**
 * Running water. Each point knows how it `moves` (speed in m/s, Froude number) and how it `lies` (depth of the bed in m,
 * whether the pond's own surface has taken over, how far a dam has backed it up), and how clear it is (`quality`); uv is metres
 * across and along.
 */
export function brookMaterial(): THREE.MeshPhysicalNodeMaterial {
  const quality = attribute('quality', 'float');
  // Packed together: a graphics card takes no more than eight lists of points.
  const moves = attribute('moves', 'vec2');
  const lies = attribute('lies', 'vec3');
  const speed = moves.x;
  const froude = moves.y;
  const depth = lies.x.add(brookRise);
  const still = lies.y;
  const backed = lies.z;
  const st = attribute('uv', 'vec2');
  const p = positionWorld;
  const near = smoothstep(6, 70, p.distance(cameraPosition)).oneMinus();

  const turnA = fract(time.div(CARRY));
  const turnB = fract(time.div(CARRY).add(0.5));
  const shareB = turnA.sub(0.5).abs().mul(2);
  const shareA = shareB.oneMinus();
  // The pattern is drawn out along the flow, the more so the faster it runs.
  const carried = (turn: typeof turnA, across: number, along: number, shift: number) =>
    texture(groundTexture(), vec2(st.x.mul(across).add(shift), st.y.sub(speed.mul(turn.sub(0.5)).mul(CARRY)).mul(along).add(shift * 1.7))).r;
  const flowing = (across: number, along: number, shift: number) =>
    carried(turnA, across, along, shift).mul(shareA).add(carried(turnB, across, along, shift + 0.37).mul(shareB));
  const broad = flowing(1 / 2.6, 1 / 4.2, 0.1);
  const fine = flowing(1 / 1.1, 1 / 1.7, 0.6);
  // The smallest ripples are only worth drawing close by.
  const small = flowing(1 / 0.42, 1 / 0.62, 0.23);

  const breeze = texture(groundTexture(), p.xz.sub(windTravel.mul(0.07)).mul(1 / 7)).r.sub(0.5);
  const broken = smoothstep(0.05, 0.6, froude);
  const calm = near.mul(0.8).add(0.2);
  const chop = broken.mul(2.6).add(0.05).mul(calm);
  const gusts = breeze.mul(windStrength.min(2.2).mul(0.05).add(rainOn.mul(0.16))).mul(calm);
  const nx = broad.sub(0.5).add(small.sub(0.5).mul(0.7)).mul(chop).add(gusts);
  const nz = fine.sub(0.5).add(small.sub(0.5).mul(0.5)).mul(chop).add(gusts);

  // White water where it breaks, in streaks and patches that the current carries off.
  const reach = smoothstep(0.42, 1.05, froude);
  const torn = broad.mul(0.3).add(fine.mul(0.35)).add(small.mul(0.35));
  const foam = smoothstep(mix(float(0.6), float(0.43), reach), mix(float(0.72), float(0.62), reach), torn).mul(smoothstep(0.34, 0.6, froude));

  // Light dies away with depth: quickly in silty water, slowly in clear, which is faintly brown from the leaves it has steeped in.
  const dim = mix(float(3.6), float(0.95), quality);
  const taken = depth.max(0).mul(dim).negate().exp().oneMinus();
  const silt = vec3(0.13, 0.098, 0.056);
  const clear = mix(vec3(0.085, 0.09, 0.05), vec3(0.018, 0.04, 0.034), smoothstep(0.1, 0.9, depth));
  // Ripples catch the sky on one face and show the bed through the other.
  const body = mix(mix(silt, clear, quality), uniform(new THREE.Color(0x1b2113)), backed).add(vec3(0.5, 0.56, 0.6).mul(fine.add(small).sub(1).max(0).mul(broken).mul(0.5)));
  const shimmer = small.add(fine).sub(1).max(0).mul(broken).mul(1.1);

  const frozen = smoothstep(iceLine.sub(15), iceLine.add(20), p.y).mul(smoothstep(0.5, 0.2, froude));
  const look = p.sub(cameraPosition).normalize().y.abs();
  const glance = look.oneMinus().pow(5).mul(0.9).add(0.06);

  const mat = new THREE.MeshPhysicalNodeMaterial({ transparent: true, side: THREE.DoubleSide, depthWrite: false });
  mat.colorNode = mix(mix(body, vec3(0.74, 0.78, 0.78), foam.mul(0.85)), vec3(0.6, 0.66, 0.71), frozen);
  mat.normalNode = transformNormalToView(normalize(vec3(nx.mul(frozen.oneMinus()), 1, nz.mul(frozen.oneMinus()))));
  // It thins to nothing at its edge, where the bed comes up through it.
  const edge = smoothstep(0.0, 0.07, depth).mul(smoothstep(4.3, 3.1, st.x.abs()));
  mat.opacityNode = taken.add(taken.oneMinus().mul(glance)).max(backed.mul(0.9)).max(shimmer.min(0.55)).max(foam.mul(0.85)).max(frozen.mul(0.93)).mul(edge).mul(still.oneMinus());
  mat.roughnessNode = mix(mix(float(0.05), float(0.16), broken), float(0.75), foam).max(frozen.mul(0.45));
  mat.metalness = 0;
  mat.ior = 1.333;
  mat.positionNode = positionLocal.add(vec3(0, brookRise.add(broad.sub(0.5).mul(broken).mul(0.07)), 0));
  return mat;
}
