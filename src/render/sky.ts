import * as THREE from 'three';
import type { Scenery } from '../maps/spec';
import { noise, seeded } from './toon';

/** Night sky, moon, ridgelines and the lights of a town in the valley. */
export function buildSky(look: Scenery['sky']): THREE.Group {
  const group = new THREE.Group();
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(900, 32, 20),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      uniforms: {
        moon: { value: new THREE.Vector3(-0.42, 0.36, 0.83).normalize() },
        low: { value: look.low },
        mid: { value: look.mid },
        top: { value: look.top },
        haze: { value: look.cloud },
      },
      vertexShader: `
        varying vec3 dir;
        void main() {
          dir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        varying vec3 dir;
        uniform vec3 moon;
        uniform vec3 low;
        uniform vec3 mid;
        uniform vec3 top;
        uniform vec3 haze;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float vnoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
                     mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
        }
        void main() {
          vec3 d = normalize(dir);
          float h = d.y;
          vec3 c = mix(low, mid, smoothstep(-0.02, 0.22, h));
          c = mix(c, top, smoothstep(0.2, 0.75, h));
          vec2 sky = d.xz / max(h + 0.25, 0.05);
          float a = atan(d.x, d.z);
          // Stars sit on a coarse grid, one per cell at most.
          vec2 g = vec2(a * 60.0, h * 95.0);
          vec2 cell = floor(g);
          float r = hash(cell);
          vec2 at = vec2(hash(cell + 3.1), hash(cell + 7.7)) * 0.6 + 0.2;
          float star = step(0.88, r) * smoothstep(0.13, 0.05, length(fract(g) - at));
          c += star * vec3(0.55, 0.66, 0.9) * (r - 0.8) * 5.0 * smoothstep(0.08, 0.3, h);
          // Flat, hard-edged clouds.
          float n = vnoise(sky * 1.6) * 0.6 + vnoise(sky * 3.7 + 9.0) * 0.4;
          float cloud = step(0.56, n) * 0.5 + step(0.64, n) * 0.5;
          c = mix(c, haze, cloud * 0.6 * smoothstep(0.03, 0.16, h));
          float m = dot(d, moon);
          c += vec3(0.10, 0.15, 0.25) * smoothstep(0.93, 1.0, m) * 0.7;
          c += vec3(0.05, 0.07, 0.11) * step(0.9966, m);
          float disc = smoothstep(0.99925, 0.99932, m);
          c = mix(c, vec3(0.98, 0.95, 0.80), disc);
          gl_FragColor = vec4(c, 1.0);
        }`,
    }),
  );
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  group.add(dome);

  // Three flat ridgelines, paler with distance.
  look.ridges.forEach(([radius, height, color, seed], i) => {
    const pos: number[] = [];
    const index: number[] = [];
    const n = 180;
    for (let k = 0; k <= n; k++) {
      const a = (k / n) * Math.PI * 2;
      // Sampling noise around a circle makes the two ends of the ridge meet.
      const u = Math.cos(a);
      const v = Math.sin(a);
      const h =
        height * (0.35 + noise(u * 3 + seed, v * 3 + seed) * 0.9 + noise(u * 13 + seed, v * 13) * 0.22) - 30;
      pos.push(Math.sin(a) * radius, h, Math.cos(a) * radius, Math.sin(a) * radius, -500, Math.cos(a) * radius);
      if (k < n) index.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(index);
    const m = new THREE.Mesh(
      g,
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, depthWrite: false, depthTest: false, fog: false }),
    );
    m.renderOrder = -9 + i;
    m.frustumCulled = false;
    group.add(m);
  });

  const random = seeded(23);
  const pos: number[] = [];
  const col: number[] = [];
  const c = new THREE.Color();
  for (let i = 0; i < look.town.lights; i++) {
    const cluster = Math.floor(random() * 5);
    const a = look.town.from + cluster * 0.42 + (random() - 0.5) * (random() - 0.2) * 0.9;
    const drop = look.town.sink + random() ** 1.6 * 0.09;
    pos.push(Math.sin(a) * 690, -drop * 690, Math.cos(a) * 690);
    c.set(random() > 0.35 ? 0xffc073 : random() > 0.5 ? 0xcfe2ff : 0xff7a52).multiplyScalar(0.4 + random() * 0.9);
    col.push(c.r, c.g, c.b);
  }
  const lights = new THREE.BufferGeometry();
  lights.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  lights.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const town = new THREE.Points(
    lights,
    new THREE.PointsMaterial({ size: 2.2, sizeAttenuation: false, vertexColors: true, depthWrite: false, depthTest: false, fog: false }),
  );
  town.renderOrder = -5;
  town.frustumCulled = false;
  group.add(town);
  return group;
}
