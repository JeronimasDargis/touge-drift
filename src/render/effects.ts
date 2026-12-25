import * as THREE from 'three';
import { DEPTH_GLSL, type SceneDepth } from './post';

const VERTEX = `
  attribute float size;
  attribute vec4 look;
  varying vec4 vLook;
  varying float vDist;
  uniform vec2 resolution;
  void main() {
    vLook = look;
    vec4 view = modelViewMatrix * vec4(position, 1.0);
    vDist = -view.z;
    gl_Position = projectionMatrix * view;
    gl_PointSize = min(size * projectionMatrix[1][1] * resolution.y * 0.5 / max(vDist, 0.3), 900.0);
  }`;

/** Fixed pool of camera-facing dots, drawn over the ink with a soft depth test. */
class Sprites {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly position: THREE.BufferAttribute;
  readonly size: THREE.BufferAttribute;
  readonly look: THREE.BufferAttribute;

  constructor(count: number, depth: SceneDepth, fragment: string, additive: boolean) {
    const g = new THREE.BufferGeometry();
    this.position = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    this.size = new THREE.BufferAttribute(new Float32Array(count), 1);
    this.look = new THREE.BufferAttribute(new Float32Array(count * 4), 4);
    g.setAttribute('position', this.position);
    g.setAttribute('size', this.size);
    g.setAttribute('look', this.look);
    this.points = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        transparent: true,
        depthTest: false,
        depthWrite: false,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
        uniforms: { ...depth },
        vertexShader: VERTEX,
        fragmentShader: `varying vec4 vLook; varying float vDist; ${DEPTH_GLSL} ${fragment}`,
      }),
    );
    this.points.frustumCulled = false;
  }

  flush(): void {
    this.position.needsUpdate = true;
    this.size.needsUpdate = true;
    this.look.needsUpdate = true;
  }
}

/** Enough for two cars smoking at once. */
const SMOKE = 760;

/** Tyre smoke as flat two-tone puffs that break up as they fade. */
export class Smoke {
  private readonly sprites: Sprites;
  private readonly velocity = new Float32Array(SMOKE * 3);
  private readonly age = new Float32Array(SMOKE).fill(9);
  private readonly life = new Float32Array(SMOKE).fill(1);
  private readonly grow = new Float32Array(SMOKE);
  private next = 0;

  constructor(scene: THREE.Object3D, depth: SceneDepth) {
    this.sprites = new Sprites(
      SMOKE,
      depth,
      `
      void main() {
        if (vLook.x <= 0.0) discard;
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float a = atan(p.y, p.x);
        float seed = vLook.y;
        float edge = 0.80 + 0.10 * sin(a * 5.0 + seed * 6.3) + 0.07 * sin(a * 9.0 - seed * 11.0);
        float r = length(p) / edge;
        float fade = vLook.x;
        // Holes open up from a wobbling centre as the puff dies.
        float hole = length(p - vec2(sin(seed * 9.0), cos(seed * 7.0)) * 0.35);
        if (r > 1.0 || hole < (1.0 - fade) * 1.15 - 0.35) discard;
        float scene = 1.0 / nearness(gl_FragCoord.xy / resolution);
        float soft = smoothstep(-0.25, 0.35, scene - vDist);
        vec3 shade = vec3(0.30, 0.36, 0.52);
        vec3 lit = vec3(0.70, 0.76, 0.90);
        // A scalloped edge between light and shade, calm in the middle of the puff.
        float light = step(0.0, 0.18 - p.y * 0.85 - p.x * 0.45 + 0.13 * length(p) * sin(a * 5.0 + seed * 6.3));
        vec3 c = mix(shade, lit, light);
        c = mix(c, vec3(1.0, 0.36, 0.26), max(vLook.z, 0.0) * 0.2);
        // Below zero is engine smoke, which is darker.
        c = mix(c, vec3(0.085, 0.095, 0.15) + light * vec3(0.10, 0.11, 0.15), max(-vLook.z, 0.0));
        gl_FragColor = vec4(c, soft * min(fade * 1.6, 1.0) * vLook.w);
      }`,
      false,
    );
    scene.add(this.sprites.points);
  }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, amount: number, red: number): void {
    const i = this.next;
    this.next = (this.next + 1) % SMOKE;
    this.sprites.position.setXYZ(i, x, y, z);
    this.velocity.set([vx, vy, vz], i * 3);
    this.age[i] = 0;
    this.life[i] = 0.55 + amount * 0.6 + Math.random() * 0.35;
    this.grow[i] = 1.2 + amount * 1.3 + Math.random() * 0.8;
    this.sprites.size.setX(i, 0.4);
    this.sprites.look.setXYZW(i, 1, Math.random(), red, 0.4 + amount * 0.32);
  }

  update(dt: number): void {
    const { position, size, look } = this.sprites;
    const drag = Math.exp(-dt * 2.2);
    for (let i = 0; i < SMOKE; i++) {
      if (this.age[i] >= this.life[i]) {
        if (look.getX(i) > 0) look.setX(i, 0);
        continue;
      }
      this.age[i] += dt;
      const t = Math.min(this.age[i] / this.life[i], 1);
      const v = i * 3;
      this.velocity[v] *= drag;
      this.velocity[v + 1] = this.velocity[v + 1] * drag + 0.5 * dt;
      this.velocity[v + 2] *= drag;
      position.setXYZ(
        i,
        position.getX(i) + this.velocity[v] * dt,
        position.getY(i) + this.velocity[v + 1] * dt,
        position.getZ(i) + this.velocity[v + 2] * dt,
      );
      size.setX(i, 0.45 + this.grow[i] * Math.sqrt(t));
      look.setX(i, 1 - t);
    }
    this.sprites.flush();
  }

  clear(): void {
    this.age.fill(99);
  }
}

const SPARKS = 260;

/** Short-lived sparks where the car meets the rail. */
export class Sparks {
  private readonly sprites: Sprites;
  private readonly velocity = new Float32Array(SPARKS * 3);
  private readonly age = new Float32Array(SPARKS).fill(1);
  private next = 0;

  constructor(scene: THREE.Object3D, depth: SceneDepth) {
    this.sprites = new Sprites(
      SPARKS,
      depth,
      `
      void main() {
        if (vLook.x <= 0.0) discard;
        float r = length(gl_PointCoord * 2.0 - 1.0);
        if (r > 1.0 || 1.0 / nearness(gl_FragCoord.xy / resolution) < vDist - 0.3) discard;
        gl_FragColor = vec4(mix(vec3(1.0, 0.45, 0.12), vec3(1.0, 0.95, 0.7), step(r, 0.5)) * vLook.x, 1.0);
      }`,
      true,
    );
    scene.add(this.sprites.points);
  }

  burst(x: number, y: number, z: number, vx: number, vz: number, count: number): void {
    for (let k = 0; k < count; k++) {
      const i = this.next;
      this.next = (this.next + 1) % SPARKS;
      this.sprites.position.setXYZ(i, x, y + Math.random() * 0.3, z);
      this.velocity.set(
        [vx * 0.6 + (Math.random() - 0.5) * 6, 1 + Math.random() * 3.5, vz * 0.6 + (Math.random() - 0.5) * 6],
        i * 3,
      );
      this.age[i] = Math.random() * 0.2;
    }
  }

  update(dt: number): void {
    const { position, size, look } = this.sprites;
    for (let i = 0; i < SPARKS; i++) {
      this.age[i] += dt * 1.9;
      const v = i * 3;
      this.velocity[v + 1] -= 12 * dt;
      position.setXYZ(
        i,
        position.getX(i) + this.velocity[v] * dt,
        position.getY(i) + this.velocity[v + 1] * dt,
        position.getZ(i) + this.velocity[v + 2] * dt,
      );
      size.setX(i, 0.07);
      look.setX(i, Math.max(0, 1 - this.age[i]));
    }
    this.sprites.flush();
  }
}

/** Soft halos around lamps. Slots are set each frame or once for fixed lights. */
export class Halos {
  private readonly sprites: Sprites;

  constructor(scene: THREE.Object3D, depth: SceneDepth, count: number) {
    this.sprites = new Sprites(
      count,
      depth,
      `
      void main() {
        float r = length(gl_PointCoord * 2.0 - 1.0);
        if (r > 1.0) discard;
        float scene = 1.0 / nearness(gl_FragCoord.xy / resolution);
        float seen = smoothstep(-0.9, -0.2, scene - vDist);
        // Two flat rings and a soft skirt, like painted glare.
        float g = step(r, 0.16) * 0.55 + step(r, 0.36) * 0.16 + pow(1.0 - r, 2.4) * 0.5;
        gl_FragColor = vec4(vLook.rgb * g * vLook.w * seen, 1.0);
      }`,
      true,
    );
    scene.add(this.sprites.points);
  }

  set(i: number, p: THREE.Vector3, size: number, color: THREE.Color, strength: number): void {
    this.sprites.position.setXYZ(i, p.x, p.y, p.z);
    this.sprites.size.setX(i, size);
    this.sprites.look.setXYZW(i, color.r, color.g, color.b, strength);
  }

  flush(): void {
    this.sprites.flush();
  }
}

/** A see-through cone of light that fades along its length. */
export function lightCone(length: number, near: number, far: number, color: number, strength: number, depth: SceneDepth): THREE.Mesh {
  const g = new THREE.CylinderGeometry(near, far, length, 20, 1, true);
  g.translate(0, -length / 2, 0);
  return new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { ...depth, color: { value: new THREE.Color(color) }, strength: { value: strength } },
      vertexShader: `
        varying float vAlong; varying float vDist; varying float vFace;
        void main() {
          vAlong = uv.y;
          vec4 view = modelViewMatrix * vec4(position, 1.0);
          vDist = -view.z;
          vFace = abs(dot(normalize(normalMatrix * normal), normalize(view.xyz)));
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: `
        varying float vAlong; varying float vDist; varying float vFace;
        uniform vec3 color; uniform float strength;
        ${DEPTH_GLSL}
        void main() {
          float scene = 1.0 / nearness(gl_FragCoord.xy / resolution);
          float seen = smoothstep(0.0, 1.2, scene - vDist) * smoothstep(0.4, 2.5, vDist);
          float a = pow(vAlong, 1.6) * smoothstep(0.0, 0.7, vFace);
          gl_FragColor = vec4(color * a * strength * seen, 1.0);
        }`,
    }),
  );
}

interface MarkStyle {
  count: number;
  /** Half the width of the line, m. */
  half: number;
  colour: string;
  /** Stands on its edge, for marks along a rail. */
  upright?: boolean;
}

export const RUBBER: MarkStyle = { count: 5200, half: 0.095, colour: '0.004, 0.005, 0.012' };
export const SCRAPE: MarkStyle = { count: 900, half: 0.1, colour: '0.02, 0.022, 0.035', upright: true };

/** Lines laid behind something that rubs, kept in a ring so old ones fade out of use. */
export class SkidMarks {
  private readonly position: THREE.BufferAttribute;
  private readonly alpha: THREE.BufferAttribute;
  private readonly style: MarkStyle;
  private next = 0;
  private readonly last: (THREE.Vector3 | null)[];
  private readonly edge: [THREE.Vector3, THREE.Vector3][];
  private readonly strength: number[];

  constructor(scene: THREE.Object3D, wheels: number, style = RUBBER) {
    this.style = style;
    this.position = new THREE.BufferAttribute(new Float32Array(style.count * 12), 3);
    this.alpha = new THREE.BufferAttribute(new Float32Array(style.count * 4), 1);
    this.last = Array(wheels).fill(null);
    this.edge = Array.from({ length: wheels }, () => [new THREE.Vector3(), new THREE.Vector3()]);
    this.strength = Array(wheels).fill(0);
    const g = new THREE.BufferGeometry();
    const index: number[] = [];
    for (let i = 0; i < style.count; i++) {
      const a = i * 4;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    this.position.setUsage(THREE.DynamicDrawUsage);
    this.alpha.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.position);
    g.setAttribute('alpha', this.alpha);
    g.setIndex(index);
    const m = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
        vertexShader: `attribute float alpha; varying float vA; void main() { vA = alpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `varying float vA; void main() { gl_FragColor = vec4(${style.colour}, vA); }`,
      }),
    );
    m.frustumCulled = false;
    m.renderOrder = 2;
    scene.add(m);
  }

  /** Call each frame per wheel. Zero strength lifts the tyre off the road. */
  lay(wheel: number, p: THREE.Vector3, strength: number): void {
    const last = this.last[wheel];
    if (strength <= 0.02) {
      this.last[wheel] = null;
      return;
    }
    const [l, r] = this.edge[wheel];
    if (!last) {
      this.last[wheel] = p.clone();
      l.copy(p);
      r.copy(p);
      this.strength[wheel] = 0;
      return;
    }
    const dx = p.x - last.x;
    const dz = p.z - last.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.22) return;
    if (d > 6) {
      this.last[wheel] = null;
      return;
    }
    const { half, upright, count } = this.style;
    const ex = upright ? 0 : (dz * half) / d;
    const ey = upright ? half : 0;
    const ez = upright ? 0 : (-dx * half) / d;
    const nl = new THREE.Vector3(p.x + ex, p.y + ey, p.z + ez);
    const nr = new THREE.Vector3(p.x - ex, p.y - ey, p.z - ez);
    if (this.strength[wheel] === 0) {
      l.set(last.x + ex, last.y + ey, last.z + ez);
      r.set(last.x - ex, last.y - ey, last.z - ez);
    }
    const i = this.next * 4;
    this.next = (this.next + 1) % count;
    [l, r, nl, nr].forEach((v, k) => this.position.setXYZ(i + k, v.x, v.y, v.z));
    const was = this.strength[wheel];
    [was, was, strength, strength].forEach((v, k) => this.alpha.setX(i + k, v));
    l.copy(nl);
    r.copy(nr);
    last.copy(p);
    this.strength[wheel] = strength;
    this.position.addUpdateRange(i * 3, 12);
    this.alpha.addUpdateRange(i, 4);
    this.position.needsUpdate = true;
    this.alpha.needsUpdate = true;
  }

  /** Lets the renderer finish an upload before new ranges are collected. */
  sent(): void {
    this.position.clearUpdateRanges();
    this.alpha.clearUpdateRanges();
  }

  clear(): void {
    this.alpha.array.fill(0);
    this.alpha.clearUpdateRanges();
    this.alpha.needsUpdate = true;
    this.last.fill(null);
  }
}
