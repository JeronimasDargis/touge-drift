import * as THREE from 'three';
import type { Track } from '../sim/track';
import type { Ground } from './ground';
import { ribbon } from './road';
import { faceted, glow, merge, tinted, toon } from './toon';

/** Height of a tunnel's crown, and the row of lights under it. */
const CROWN = 6.6;
export const TUNNEL_LIGHTS = 5.7;
/** Half the width of the hill laid over a tunnel, m. */
const HILL = 19;

/** Tunnel lining from the left foot over the top to the right foot. */
function lining(w: number): [number, number][] {
  return [[w, -0.4], [w, 3.1], [w * 0.88, 4.7], [w * 0.58, 6], [w * 0.2, CROWN], [-w * 0.2, CROWN], [-w * 0.58, 6], [-w * 0.88, 4.7], [-w, 3.1], [-w, -0.4]];
}

/** Everything the road runs through or over. */
export function buildPassages(track: Track, ground: Ground): THREE.Group {
  const group = new THREE.Group();
  for (const p of track.passages) {
    if (p.kind === 'tunnel') tunnel(track, ground, p.start, p.end, group);
    else bridge(track, p.start, p.end, group);
  }
  return group;
}

function add(group: THREE.Group, g: THREE.BufferGeometry, m: THREE.Material, shade = true): void {
  const mesh = new THREE.Mesh(g, m);
  mesh.castShadow = shade;
  mesh.receiveShadow = true;
  group.add(mesh);
}

function tunnel(track: Track, ground: Ground, start: number, end: number, group: THREE.Group): void {
  const w = track.rail + 1;
  const inner = lining(w);
  const both = { side: THREE.DoubleSide } as const;
  add(group, ribbon(track, start, end, 4, () => inner), toon({ color: 0xa9a08e, ...both }), false);
  // A pale tiled band at the height of the headlights.
  for (const side of [1, -1]) {
    const x = side * (w - 0.04);
    const band: [number, number][] = side > 0 ? [[x, 1.9], [x, 0.5]] : [[x, 0.5], [x, 1.9]];
    add(group, ribbon(track, start, end, 4, () => band), toon({ color: 0xe0dccb, ...both }), false);
  }
  const lights: THREE.BufferGeometry[] = [];
  for (let s = start + 6; s < end - 3; s += 10) {
    const p = track.at(s);
    for (const side of [1, -1]) {
      const g = new THREE.BoxGeometry(0.28, 0.1, 1.9);
      g.rotateY(Math.atan2(p.tx, p.tz));
      g.translate(p.x + p.tz * side * w * 0.55, p.y + TUNNEL_LIGHTS + 0.12, p.z - p.tx * side * w * 0.55);
      lights.push(g);
    }
  }
  add(group, merge(lights, ['position']), glow(0xffb45c, 1.7), false);

  // The headland over it, meeting the hillside on both sides.
  const over = (s: number): [number, number][] => {
    const p = track.at(s);
    const at = (o: number): [number, number] => [o, ground.sample(p.x + p.tz * o, p.z - p.tx * o).y - p.y - 0.4];
    const top = CROWN + 3.2 + Math.sin(s * 0.21) * 0.9;
    return [at(HILL + 5), [HILL - 5, top * 0.86], [6, top + 0.8], [-6, top + 0.6], [-HILL + 5, top * 0.86], at(-HILL - 5)];
  };
  add(group, faceted(ribbon(track, start, end, 5, over)), toon({ color: track.map.scenery.ground.dark, ...both }));

  // A concrete face at each end, with the mouth cut out and a raised lip.
  for (const s of [start, end]) {
    const p = track.at(s);
    const out = s === start ? -1 : 1;
    const face = new THREE.Shape(over(s).map(([x, y]) => new THREE.Vector2(x, y)));
    face.holes.push(new THREE.Path(inner.map(([x, y]) => new THREE.Vector2(x, y))));
    const lip = new THREE.Shape(inner.map(([x, y]) => new THREE.Vector2(x * 1.13, y < 0 ? y : y * 1.1 + 0.12)));
    lip.holes.push(new THREE.Path(inner.map(([x, y]) => new THREE.Vector2(x, y))));
    const parts = [
      tinted(faceted(new THREE.ShapeGeometry(face)), 0x7c8290),
      tinted(faceted(new THREE.ExtrudeGeometry(lip, { depth: 0.9, bevelEnabled: false }).translate(0, 0, out > 0 ? 0 : -0.9)), 0x9aa0ac),
    ];
    const g = merge(parts);
    // Shapes are drawn with x to the left of the road.
    g.rotateY(Math.atan2(p.tx, p.tz));
    g.translate(p.x, p.y, p.z);
    add(group, g, toon({ vertexColors: true, ...both }));
  }
}

function bridge(track: Track, start: number, end: number, group: THREE.Group): void {
  const w = track.rail + 0.9;
  const steel: THREE.BufferGeometry[] = [];
  const stone: THREE.BufferGeometry[] = [];
  const place = (g: THREE.BufferGeometry, s: number, o: number, y: number, list: THREE.BufferGeometry[]): void => {
    const p = track.at(s);
    g.rotateY(Math.atan2(p.tx, p.tz));
    g.translate(p.x + p.tz * o, p.y + y, p.z - p.tx * o);
    list.push(faceted(g));
  };
  add(
    group,
    ribbon(track, start, end, 6, () => [[w, 0], [w, -1.3], [-w, -1.3], [-w, 0]]),
    toon({ color: 0x59617a, side: THREE.DoubleSide }),
  );
  for (let s = start + 16; s < end - 8; s += 25) {
    for (const side of [1, -1]) place(new THREE.BoxGeometry(1.5, 22, 2), s, side * (w - 2), -12.2, stone);
    place(new THREE.BoxGeometry(2 * w, 1.3, 2.4), s, 0, -1.9, stone);
  }
  // A bowstring arch on each side, tied across the top.
  const n = 16;
  const rise = (t: number): number => 0.4 + 13 * 4 * t * (1 - t);
  for (let k = 0; k < n; k++) {
    const a = k / n;
    const b = (k + 1) / n;
    const s = start + ((a + b) / 2) * (end - start);
    const run = (end - start) / n;
    const up = rise(b) - rise(a);
    for (const side of [1, -1]) {
      const beam = new THREE.BoxGeometry(0.5, 0.75, Math.hypot(run, up) + 0.2);
      beam.rotateX(-Math.atan2(up, run));
      place(beam, s, side * (w + 0.35), (rise(a) + rise(b)) / 2, steel);
      if (k > 0) place(new THREE.BoxGeometry(0.13, rise(a) + 0.4, 0.13), start + a * (end - start), side * (w + 0.35), rise(a) / 2 - 0.2, steel);
    }
    if (rise(a) > 7.6) place(new THREE.BoxGeometry(2 * w + 0.7, 0.4, 0.4), start + a * (end - start), 0, rise(a), steel);
  }
  add(group, merge(steel, ['position', 'normal']), toon({ color: 0xd9e2f0 }));
  add(group, merge(stone, ['position', 'normal']), toon({ color: 0x7f8798 }));
}

/** Flat water with hard-edged glints, brightest under the moon. */
export function buildWater(track: Track): THREE.Mesh | null {
  const level = track.waterLevel;
  if (level === null) return null;
  const { fog, sky } = track.map.scenery;
  const g = new THREE.PlaneGeometry(3000, 3000);
  g.rotateX(-Math.PI / 2);
  const m = new THREE.ShaderMaterial({
    uniforms: {
      time: { value: 0 },
      fogColour: { value: new THREE.Color(fog.colour) },
      deep: { value: new THREE.Color().setRGB(...sky.mid).multiplyScalar(0.9) },
      moon: { value: new THREE.Vector2(-0.42, 0.83).normalize() },
      reach: { value: new THREE.Vector2(fog.near, fog.far) },
    },
    vertexShader: `
      varying vec3 at;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        at = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: `
      varying vec3 at;
      uniform float time;
      uniform vec3 fogColour;
      uniform vec3 deep;
      uniform vec2 moon;
      uniform vec2 reach;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      void main() {
        vec3 to = at - cameraPosition;
        float far = length(to);
        vec2 dir = normalize(to.xz);
        // Ripples stretch across the view, longer with distance.
        vec2 across = vec2(dot(at.xz, vec2(-moon.y, moon.x)), dot(at.xz, moon));
        float ripple = vnoise(vec2(across.x * 0.09, across.y * 0.42 + time * 0.5)) * 0.6 + vnoise(vec2(across.x * 0.21 + time * 0.3, across.y * 1.05)) * 0.4;
        vec3 c = mix(deep, deep * 1.9, step(0.52, ripple));
        float path = smoothstep(0.86, 1.0, dot(dir, moon));
        c = mix(c, vec3(0.62, 0.70, 0.86), step(0.80 - 0.32 * path, ripple) * (0.12 + 0.8 * path));
        // Lights of the far shore, drawn down the water.
        float lane = atan(dir.x, dir.y) * 70.0;
        float lit = step(0.8, hash(vec2(floor(lane), 3.0))) * step(0.42, ripple) * smoothstep(90.0, 420.0, far);
        c += lit * vec3(0.42, 0.24, 0.09) * smoothstep(0.5, 0.15, abs(fract(lane) - 0.5));
        gl_FragColor = vec4(mix(c, fogColour, 0.8 * smoothstep(reach.x, reach.y, far)), 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(g, m);
  const middle = track.at(track.length / 2);
  mesh.position.set(middle.x, level, middle.z);
  return mesh;
}
