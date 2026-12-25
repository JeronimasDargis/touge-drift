import * as THREE from 'three';
import type { Line } from '../sim/place';
import type { Track } from '../sim/track';
import type { Ground } from './ground';
import { clamp, faceted, glow, merge, noise, seeded, tinted, toon } from './toon';

/** Cross-section point: offset to the left of the centre line, and height. */
type Profile = readonly [number, number][];

/** Sweeps a cross-section, listed left to right, along part of the road. */
export function ribbon(
  track: Line,
  from: number,
  to: number,
  step: number,
  profile: (s: number) => Profile,
  uv: (s: number, offset: number, k: number) => [number, number] = (s, o) => [o, s],
): THREE.BufferGeometry {
  const rows = Math.max(1, Math.ceil((to - from) / step));
  const pos: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  let width = 0;
  for (let r = 0; r <= rows; r++) {
    const s = from + ((to - from) * r) / rows;
    const p = track.at(s);
    const line = profile(s);
    width = line.length;
    line.forEach(([o, y], k) => {
      pos.push(p.x + p.tz * o, p.y + y, p.z - p.tx * o);
      uvs.push(...uv(s, o, k));
    });
    if (r === rows) break;
    for (let k = 0; k < width - 1; k++) {
      const a = r * width + k;
      const b = a + 1;
      index.push(a, b, a + width, b, b + width, a + width);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

function canvas(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const el = document.createElement('canvas');
  el.width = w;
  el.height = h;
  draw(el.getContext('2d')!);
  const t = new THREE.CanvasTexture(el);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function asphalt(): THREE.Texture {
  const random = seeded(4);
  const t = canvas(512, 512, (c) => {
    c.fillStyle = '#787b88';
    c.fillRect(0, 0, 512, 512);
    // Flat patches and streaks read as speed without looking photographic.
    for (let i = 0; i < 60; i++) {
      c.fillStyle = random() > 0.5 ? 'rgba(98,101,116,0.55)' : 'rgba(136,138,148,0.4)';
      const x = random() * 512;
      const y = random() * 512;
      const w = 6 + random() * 30;
      const h = 30 + random() * 120;
      for (const ox of [0, -512]) for (const oy of [0, -512]) c.fillRect(x + ox, y + oy, w, h);
    }
    c.strokeStyle = 'rgba(52,54,68,0.8)';
    c.lineWidth = 2.5;
    for (let i = 0; i < 5; i++) {
      let x = 60 + random() * 390;
      let y = 60 + random() * 330;
      c.beginPath();
      c.moveTo(x, y);
      for (let k = 0; k < 5; k++) {
        x = clamp(x + (random() - 0.5) * 70, 4, 508);
        y = clamp(y + random() * 40, 4, 508);
        c.lineTo(x, y);
      }
      c.stroke();
    }
    for (let i = 0; i < 900; i++) {
      c.fillStyle = random() > 0.5 ? 'rgba(170,172,184,0.5)' : 'rgba(58,60,74,0.5)';
      c.fillRect(random() * 510, random() * 510, 2, 2);
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function paint(color: number): THREE.MeshToonMaterial {
  return toon({ color, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
}

export function buildRoad(track: Track): THREE.Group {
  const { half, rail } = track;
  const group = new THREE.Group();
  const end = track.length;
  const add = (g: THREE.BufferGeometry, m: THREE.Material): THREE.Mesh => {
    const mesh = new THREE.Mesh(g, m);
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  const edge = half + 0.45;
  add(
    ribbon(track, 0, end, 1.5, () => [[edge, 0], [0, 0], [-edge, 0]], (s, o) => [o / 9, s / 9]),
    toon({ map: asphalt() }),
  );
  const verge = toon({ color: 0x55584f });
  const out = (s: number, side: number): number => track.railAt(s, side) - rail;
  // On a bridge the edge of the deck stands in for the bank.
  const bank = (s: number, side: number): [number, number] =>
    track.inside('bridge', s) > 0 ? [rail + 0.9, rail + 0.9] : [rail + 3.7 + out(s, side), rail + 1.5 + out(s, side)];
  add(ribbon(track, 0, end, 2, (s) => [[bank(s, 1)[0], -1.6], [bank(s, 1)[1], -0.12], [edge, -0.01]]), verge);
  add(ribbon(track, 0, end, 2, (s) => [[-edge, -0.01], [-bank(s, -1)[1], -0.12], [-bank(s, -1)[0], -1.6]]), verge);

  // Lay-bys: a patch of older tarmac out to the rail, with a painted bay.
  const patch = toon({ color: 0x6d7080, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const bays: THREE.BufferGeometry[] = [];
  for (const { s: mid, side } of track.layBys) {
    const across = (a: number, b: number, y: number): Profile => (side > 0 ? [[b, y], [a, y]] : [[-a, y], [-b, y]]);
    add(ribbon(track, mid - 12, mid + 12, 1, (s) => across(edge - 0.02, Math.max(edge, track.railAt(s, side) - 0.12), 0.008)), patch);
    for (const s of [mid - 3.2, mid + 3.2]) bays.push(ribbon(track, s - 0.06, s + 0.06, 0.12, () => across(rail + 0.2, rail + 2.3, 0.02)));
  }

  // Markings: white edges, broken white centre, solid amber through bends.
  const strip = (from: number, to: number, at: number, width: number): THREE.BufferGeometry =>
    ribbon(track, from, to, 1.5, () => [[at + width / 2, 0.012], [at - width / 2, 0.012]]);
  const white = [...bays, strip(0, end, half - 0.15, 0.16), strip(0, end, 0.15 - half, 0.16)];
  const amber: THREE.BufferGeometry[] = [];
  let run = -1;
  for (let s = 0; s < end; s += 4) {
    let tight = 0;
    for (let d = -24; d <= 24; d += 6) tight = Math.max(tight, Math.abs(track.at(s + d).curvature));
    if (tight > 0.014) {
      if (run < 0) run = s;
    } else {
      if (run >= 0) amber.push(strip(run, s, 0, 0.17));
      run = -1;
      if (s % 12 < 4) white.push(strip(s, s + 5, 0, 0.15));
    }
  }
  if (run >= 0) amber.push(strip(run, end, 0, 0.17));
  add(merge(white, ['position', 'normal']), paint(0xe8ebf2));
  if (amber.length) add(merge(amber, ['position', 'normal']), paint(0xf2a63a));

  // Slow-down writing and rumble bars on the way into each hairpin.
  const slow = canvas(256, 512, (c) => {
    c.fillStyle = '#eef0f6';
    c.font = '900 210px "Hiragino Sans", "Yu Gothic", "Noto Sans CJK JP", sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('徐', 128, 128);
    c.fillText('行', 128, 384);
  });
  const text = paint(0xffffff);
  text.map = slow;
  text.transparent = true;
  text.alphaTest = 0.4;
  const bars: THREE.BufferGeometry[] = [];
  for (const c of track.corners) {
    if (c.kind !== 'hairpin') continue;
    const s = c.start - 42;
    add(
      ribbon(track, s, s + 9, 1.5, () => [[1.5, 0.014], [-1.5, 0.014]], (at, o) => [0.5 - o / 3, (at - s) / 9]),
      text,
    );
    for (let i = 0; i < 6; i++) {
      const at = c.start - 28 + i * 3;
      bars.push(ribbon(track, at, at + 0.5, 0.5, () => [[half - 0.4, 0.012], [0.4 - half, 0.012]]));
    }
  }
  if (bars.length) add(merge(bars, ['position', 'normal']), paint(0xd8604a));

  // Chequered start and finish lines.
  const checks = canvas(256, 64, (c) => {
    for (let x = 0; x < 16; x++)
      for (let y = 0; y < 4; y++) {
        c.fillStyle = (x + y) % 2 ? '#f4f5fa' : '#20222c';
        c.fillRect(x * 16, y * 16, 16, 16);
      }
  });
  const chequered = paint(0xffffff);
  chequered.map = checks;
  for (const s of [track.startS + 6, track.finishS]) {
    add(
      ribbon(track, s, s + 2.2, 1.1, () => [[half, 0.013], [-half, 0.013]], (at, o) => [
        o / (2 * half) + 0.5,
        (at - s) / 2.2,
      ]),
      chequered,
    );
  }

  buildRails(track, group);
  return group;
}

function buildRails(track: Track, group: THREE.Group): void {
  const steel = toon({ color: 0xd5dbe6, side: THREE.DoubleSide });
  // Pressed W-shaped beam, bulging towards the road.
  const beam: Profile = [[0.06, 0.82], [-0.02, 0.76], [0.05, 0.67], [-0.02, 0.58], [0.06, 0.5]];
  const flip: Profile = beam.map(([a, y]) => [-a, y] as [number, number]).reverse();
  for (const side of [1, -1]) {
    const line = (s: number): Profile => {
      const at = side * track.railAt(s, side);
      return (side > 0 ? beam : flip).map(([a, y]) => [at + a, y] as [number, number]);
    };
    const m = new THREE.Mesh(ribbon(track, 0, track.length, 2, line), steel);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  }

  const posts: THREE.Matrix4[] = [];
  const studs: THREE.Matrix4[] = [];
  const m = new THREE.Matrix4();
  for (let s = 1; s < track.length; s += 4) {
    const p = track.at(s);
    for (const side of [1, -1]) {
      const o = track.railAt(s, side);
      const at = side * (o + 0.14);
      m.makeRotationY(Math.atan2(p.tx, p.tz));
      m.setPosition(p.x + p.tz * at, p.y + 0.4, p.z - p.tx * at);
      posts.push(m.clone());
      if (Math.round(s) % 8 === 1) {
        const r = side * (o - 0.03);
        m.setPosition(p.x + p.tz * r, p.y + 0.92, p.z - p.tx * r);
        studs.push(m.clone());
      }
    }
  }
  const make = (g: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[]): void => {
    const mesh = new THREE.InstancedMesh(g, mat, list.length);
    list.forEach((x, i) => mesh.setMatrixAt(i, x));
    group.add(mesh);
  };
  make(new THREE.BoxGeometry(0.12, 0.95, 0.12), toon({ color: 0x9aa3b4 }), posts);
  make(new THREE.BoxGeometry(0.1, 0.12, 0.1), glow(0xff9a3c, 1.1), studs);

  // Solid barriers close off both ends of the pass.
  for (const s of [2.4, track.length - 2.4]) {
    const p = track.at(s);
    for (let k = -3; k <= 3; k++) {
      const block = new THREE.Mesh(
        new THREE.BoxGeometry(1.6, 0.9, 0.7),
        toon({ color: k % 2 ? 0xe9ebf0 : 0xd8503c }),
      );
      const at = k * 1.66;
      block.position.set(p.x + p.tz * at, p.y + 0.45, p.z - p.tx * at);
      block.rotation.y = Math.atan2(p.tx, p.tz);
      block.castShadow = true;
      group.add(block);
    }
  }
}

/** Rock faces and concrete retaining walls wherever the hill is cut away. */
export function buildWalls(track: Track, ground: Ground): THREE.Group {
  const group = new THREE.Group();
  const step = 3;
  const n = Math.floor(track.length / step) + 1;
  const rockTints = [0x6f6c78, 0x5c5b69, 0x7d7780];
  const rocks: THREE.BufferGeometry[] = [];
  const concrete: THREE.BufferGeometry[] = [];

  for (const side of [1, -1]) {
    const raw = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const p = track.at(i * step);
      const o = side * 15;
      raw[i] = ground.sample(p.x + p.tz * o, p.z - p.tx * o, true).y - p.y;
    }
    const height = raw.map((_, i) => {
      let sum = 0;
      for (let k = -3; k <= 3; k++) sum += raw[clamp(i + k, 0, n - 1)];
      const h = sum / 7;
      return h < 0.9 ? 0 : clamp(h * 0.95, 1.4, 9);
    });
    for (let i = 0; i < n - 1; i++) {
      if (height[i] <= 0 && height[i + 1] <= 0) continue;
      const s = i * step;
      if (track.inside('tunnel', s + step) > 0 || track.inside('tunnel', s) > 0 || track.inside('bridge', s) > -step) continue;
      const built = noise(s * 0.012 + side * 9, 3.3) > 0.62;
      const top = (at: number): number => {
        const f = clamp(at / step, 0, n - 1.001);
        const k = Math.floor(f);
        return height[k] + (height[k + 1] - height[k]) * (f - k);
      };
      const rough = (at: number, row: number): number => (noise(at * 0.37 + side * 50, row * 3.1) - 0.5) * 2;
      const profile = (at: number): Profile => {
        const h = Math.max(top(at), 0.02);
        const foot = track.railAt(at, side) + 1;
        const lean = built ? 0.16 : 0.24;
        const line: [number, number][] = [];
        for (let r = 0; r <= 4; r++) {
          const t = r / 4;
          const jut = built ? 0 : rough(at, r) * 0.95 * Math.min(1, h / 2);
          line.push([side * (foot + 0.2 + h * lean * t + jut), -0.5 + (h + 0.5) * t]);
        }
        line.push([side * (foot + 9), Math.max(h, raw[clamp(Math.round(at / step), 0, n - 1)]) - 0.6]);
        return side > 0 ? line.reverse() : line;
      };
      const g = faceted(ribbon(track, s, Math.min(s + step, track.length), step, profile));
      if (built) concrete.push(tinted(g, i % 2 ? 0x8b909c : 0x7c8290));
      else rocks.push(tinted(g, rockTints[Math.floor(noise(s * 0.4, side) * 2.99)]));
    }
  }
  const mat = toon({ vertexColors: true, side: THREE.DoubleSide });
  for (const list of [rocks, concrete]) {
    if (!list.length) continue;
    const mesh = new THREE.Mesh(merge(list), mat);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    group.add(mesh);
  }
  return group;
}

