import * as THREE from 'three';

/** Depth of the main picture, for effects that are drawn over the ink. */
export interface SceneDepth {
  tDepth: { value: THREE.Texture | null };
  resolution: { value: THREE.Vector2 };
  planes: { value: THREE.Vector2 };
}

export const DEPTH_GLSL = `
  uniform sampler2D tDepth;
  uniform vec2 resolution;
  uniform vec2 planes;
  // One over distance. It is linear across any flat surface on screen.
  float nearness(vec2 uv) {
    float a = 1.0 / planes.x;
    float b = 1.0 / planes.y;
    return a - texture2D(tDepth, uv).r * (a - b);
  }`;

/**
 * Draws the scene to a texture, then adds ink lines, flat light bands, colour
 * grading and speed lines. Ink comes from the depth buffer: nearness changes
 * evenly over a flat face, so any kink in it is a crease or an outline.
 */
export class InkPass {
  readonly depth: SceneDepth = {
    tDepth: { value: null },
    resolution: { value: new THREE.Vector2(1, 1) },
    planes: { value: new THREE.Vector2(0.3, 1200) },
  };
  private target: THREE.WebGLRenderTarget;
  private readonly quad: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  constructor() {
    this.target = this.makeTarget(2, 2);
    const material = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        ...this.depth,
        tColor: { value: null },
        ink: { value: 1.3 },
        speed: { value: 0 },
        time: { value: 0 },
        flash: { value: 0 },
      },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: `
        varying vec2 vUv;
        uniform sampler2D tColor;
        uniform float ink;
        uniform float speed;
        uniform float time;
        uniform float flash;
        ${DEPTH_GLSL}
        float hash(float n) { return fract(sin(n * 91.345) * 47453.5453); }
        void main() {
          vec3 c = texture2D(tColor, vUv).rgb;

          vec2 px = ink / resolution;
          float w = nearness(vUv);
          float cross4 = nearness(vUv + vec2(px.x, 0.0)) + nearness(vUv - vec2(px.x, 0.0))
                       + nearness(vUv + vec2(0.0, px.y)) + nearness(vUv - vec2(0.0, px.y));
          float diag4 = nearness(vUv + px) + nearness(vUv - px)
                      + nearness(vUv + vec2(px.x, -px.y)) + nearness(vUv + vec2(-px.x, px.y));
          float kink = max(abs(cross4 - 4.0 * w), abs(diag4 - 4.0 * w) * 0.7) / max(w, 1e-5);
          float dist = 1.0 / max(w, 1e-5);
          float line = smoothstep(0.018, 0.05, kink) * (1.0 - smoothstep(70.0, 190.0, dist));

          // Gather light into flat bands, keeping the hue.
          c = c / (1.0 + max(max(c.r, c.g), c.b) * 0.28);
          float l = max(dot(c, vec3(0.3, 0.55, 0.15)), 1e-4);
          float e = pow(l, 0.45) * 9.0;
          float banded = pow((floor(e) + smoothstep(0.38, 0.62, fract(e))) / 9.0, 1.0 / 0.45);
          c *= mix(1.0, banded / l, 0.72);

          // Shadows lean blue, and never go fully black.
          c = mix(c, c * vec3(0.86, 0.97, 1.22), 1.0 - smoothstep(0.0, 0.3, l));
          c += vec3(0.004, 0.007, 0.018);
          c = mix(c, vec3(0.004, 0.006, 0.016), line * 0.94);

          // Streaks from the edges of the frame at high speed.
          vec2 p = (vUv - vec2(0.5, 0.52)) * vec2(resolution.x / resolution.y, 1.0);
          float r = length(p);
          float a = atan(p.y, p.x) * 34.0;
          float slot = floor(a);
          float beat = floor(time * 18.0);
          float pick = hash(slot + beat * 13.7);
          float reach = mix(0.98, 0.6, speed) + 0.28 * hash(slot * 3.1 + beat);
          float width = smoothstep(0.5, 0.12, abs(fract(a) - 0.5));
          float streak = step(1.0 - 0.42 * speed, pick) * width * smoothstep(reach, reach + 0.3, r);
          c = mix(c, vec3(0.80, 0.88, 1.0), streak * 0.5 * smoothstep(0.0, 0.25, speed));

          c *= 1.0 - 0.34 * smoothstep(0.55, 1.15, r);
          c = mix(c, vec3(1.0, 0.95, 0.9), flash);
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.quad = new THREE.Mesh(g, material);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  private makeTarget(w: number, h: number): THREE.WebGLRenderTarget {
    return new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      samples: 4,
      depthTexture: new THREE.DepthTexture(w, h, THREE.FloatType),
    });
  }

  resize(width: number, height: number, pixelRatio: number): void {
    const w = Math.max(2, Math.floor(width * pixelRatio));
    const h = Math.max(2, Math.floor(height * pixelRatio));
    this.target.depthTexture?.dispose();
    this.target.dispose();
    this.target = this.makeTarget(w, h);
    this.depth.resolution.value.set(w, h);
    this.quad.material.uniforms.ink.value = Math.max(1, pixelRatio * 0.85);
  }

  /** Main picture first, then ink, then smoke and glows on top of the ink. */
  render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    effects: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    look: { speed: number; time: number; flash: number },
  ): void {
    const u = this.quad.material.uniforms;
    this.depth.planes.value.set(camera.near, camera.far);
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, camera);
    u.tColor.value = this.target.texture;
    this.depth.tDepth.value = this.target.depthTexture;
    u.speed.value = look.speed;
    u.time.value = look.time;
    u.flash.value = look.flash;
    renderer.setRenderTarget(null);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    renderer.render(effects, camera);
  }
}
