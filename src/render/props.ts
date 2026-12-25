import * as THREE from 'three';
import type { Track } from '../sim/track';
import type { Ground } from './ground';
import { TUNNEL_LIGHTS } from './passages';
import { faceted, glow, merge, noise, seeded, tinted, toon } from './toon';

const CHUNK = 110;

export function cedar(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.16, 0.26, 3, 5);
  trunk.translate(0, 1.2, 0);
  parts.push(tinted(faceted(trunk), 0x54423c));
  const tiers: [number, number, number, number][] = [
    [2.0, 3.6, 3.4, 0x274a40],
    [1.6, 3.3, 5.4, 0x2f5848],
    [1.1, 3.0, 7.3, 0x396650],
  ];
  for (const [r, h, y, color] of tiers) {
    const cone = new THREE.ConeGeometry(r, h, 7);
    cone.rotateY(y);
    cone.translate(0, y, 0);
    parts.push(tinted(faceted(cone), color));
  }
  return merge(parts);
}

export function broadleaf(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.14, 0.24, 2.6, 5);
  trunk.translate(0, 1.1, 0);
  parts.push(tinted(faceted(trunk), 0x5b4a44));
  const lumps: [number, number, number, number, number][] = [
    [0, 3.7, 0, 1.75, 0x3c6350],
    [1.0, 3.0, 0.5, 1.15, 0x32564a],
    [-0.8, 3.2, -0.7, 1.2, 0x466e55],
  ];
  for (const [x, y, z, r, color] of lumps) {
    const blob = new THREE.IcosahedronGeometry(r, 0);
    blob.rotateY(x + z);
    blob.scale(1, 0.85, 1);
    blob.translate(x, y, z);
    parts.push(tinted(faceted(blob), color));
  }
  return merge(parts);
}

/** Instanced trees, split into square chunks so far ones can be skipped. */
export function buildTrees(track: Track, ground: Ground): THREE.Group {
  const group = new THREE.Group();
  const { count, seed, near, tall, broadleaf: rare } = track.map.scenery.trees;
  const random = seeded(seed);
  const mat = toon({ vertexColors: true });
  const water = track.waterLevel;
  const kinds = [cedar(), broadleaf()];
  const chunks = new Map<string, THREE.Matrix4[]>();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);

  for (let i = 0; i < count; i++) {
    // Scattered from the road outwards, thickest near it.
    const p = track.at(random() * track.length);
    const o = (random() < 0.5 ? -1 : 1) * (near - 0.5 + random() ** 1.7 * 95);
    const x = p.x + p.tz * o + (random() - 0.5) * 6;
    const z = p.z - p.tx * o + (random() - 0.5) * 6;
    if (noise(x * 0.03, z * 0.03) < 0.3) continue;
    const g = ground.sample(x, z);
    if (g.road < near + g.bay * 1.4) continue;
    if (water !== null && g.y < water + 0.8) continue;
    if (track.inside('tunnel', g.s) > -6 && g.road < 24) continue;
    const kind = noise(x * 0.015 + 7, z * 0.015) > rare ? 1 : 0;
    const size = (kind ? 0.9 : 0.85) + random() * 0.75;
    const key = `${kind}:${Math.floor(x / CHUNK)}:${Math.floor(z / CHUNK)}`;
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, g.y - 0.3, z),
      q.setFromAxisAngle(up, random() * 6.28),
      new THREE.Vector3(size, size * tall * (0.9 + random() * 0.35), size),
    );
    let list = chunks.get(key);
    if (!list) chunks.set(key, (list = []));
    list.push(m);
  }
  for (const [key, list] of chunks) {
    const mesh = new THREE.InstancedMesh(kinds[Number(key[0])], mat, list.length);
    list.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.computeBoundingSphere();
    mesh.castShadow = true;
    group.add(mesh);
  }
  return group;
}

export interface Lamp {
  position: THREE.Vector3;
  /** Straight down from the lamp to the road. */
  drop: number;
}

/** Sparse street lights: the outside of each hairpin, the start and the finish. */
export function buildLamps(track: Track): { group: THREE.Group; lamps: Lamp[] } {
  const group = new THREE.Group();
  const lamps: Lamp[] = [];
  const spots: [number, number][] = [
    [track.startS + 4, 1],
    [track.finishS + 4, -1],
  ];
  for (const c of track.corners) {
    if (c.kind === 'hairpin') spots.push([(c.start + c.end) / 2, -Math.sign(c.curvature)]);
  }
  for (const s of track.map.lamps) {
    if (s > track.length - 8 || track.inside('tunnel', s) > -8) continue;
    spots.push([s, track.map.water?.side ?? (s % 2 ? 1 : -1)]);
  }

  const pole: THREE.BufferGeometry[] = [];
  const heads: THREE.BufferGeometry[] = [];
  for (const [s, side] of spots) {
    const p = track.at(s);
    const yaw = Math.atan2(p.tx, p.tz);
    const place = (g: THREE.BufferGeometry, o: number, y: number): THREE.BufferGeometry => {
      g.rotateY(yaw);
      g.translate(p.x + p.tz * o, p.y + y, p.z - p.tx * o);
      return g;
    };
    const foot = side * (track.railAt(s, side) + 0.6);
    pole.push(place(new THREE.CylinderGeometry(0.07, 0.11, 6.6, 6), foot, 3));
    pole.push(place(new THREE.BoxGeometry(1.9, 0.09, 0.09), foot - side * 0.9, 6.3));
    pole.push(place(new THREE.BoxGeometry(0.75, 0.13, 0.3), foot - side * 1.95, 6.3));
    heads.push(place(new THREE.BoxGeometry(0.62, 0.06, 0.22), foot - side * 1.95, 6.2));
    const at = foot - side * 1.95;
    lamps.push({ position: new THREE.Vector3(p.x + p.tz * at, p.y + 6.15, p.z - p.tx * at), drop: 6.15 });
  }
  // Down the middle of each tunnel. The fittings come with the lining.
  for (const t of track.passages) {
    if (t.kind !== 'tunnel') continue;
    for (let s = t.start + 11; s < t.end - 5; s += 20) {
      const p = track.at(s);
      lamps.push({ position: new THREE.Vector3(p.x, p.y + TUNNEL_LIGHTS, p.z), drop: TUNNEL_LIGHTS });
    }
  }
  const poles = new THREE.Mesh(merge(pole, ['position', 'normal']), toon({ color: 0x7d8798 }));
  poles.castShadow = true;
  group.add(poles, new THREE.Mesh(merge(heads, ['position']), glow(0xffd9a0, 1.6)));
  return { group, lamps };
}

function board(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): THREE.MeshBasicMaterial {
  const el = document.createElement('canvas');
  el.width = w;
  el.height = h;
  draw(el.getContext('2d')!);
  const map = new THREE.CanvasTexture(el);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  // Reflective sheeting: bright enough to read at night, not a light source.
  const m = new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide, transparent: true, alphaTest: 0.5 });
  m.color.setScalar(0.62);
  return m;
}

/** Bend warnings, chevrons, convex mirrors and a lit rest stop at the start. */
export function buildSigns(track: Track): THREE.Group {
  const group = new THREE.Group();
  const posts: THREE.BufferGeometry[] = [];
  const chevron = board(128, 160, (c) => {
    c.fillStyle = '#f3c52e';
    c.fillRect(0, 0, 128, 160);
    c.strokeStyle = '#1b1d26';
    c.lineWidth = 26;
    c.beginPath();
    c.moveTo(38, 26);
    c.lineTo(88, 80);
    c.lineTo(38, 134);
    c.stroke();
  });
  const warning = board(192, 192, (c) => {
    c.translate(96, 96);
    c.rotate(Math.PI / 4);
    c.fillStyle = '#1b1d26';
    c.fillRect(-66, -66, 132, 132);
    c.fillStyle = '#f6cb35';
    c.fillRect(-59, -59, 118, 118);
    c.rotate(-Math.PI / 4);
    c.strokeStyle = '#1b1d26';
    c.lineWidth = 13;
    c.beginPath();
    c.moveTo(-20, 44);
    c.lineTo(-20, -8);
    c.quadraticCurveTo(-20, -34, 4, -34);
    c.quadraticCurveTo(26, -34, 26, -8);
    c.lineTo(26, 12);
    c.stroke();
    c.beginPath();
    c.moveTo(6, 8);
    c.lineTo(46, 8);
    c.lineTo(26, 36);
    c.fillStyle = '#1b1d26';
    c.fill();
  });

  /** Posts stand just behind their signs. */
  const upright = (at: number, o: number, h: number): void => {
    const s = at + 0.09;
    const p = track.at(s);
    const g = new THREE.CylinderGeometry(0.045, 0.045, h, 5);
    g.translate(p.x + p.tz * o, p.y + h / 2 - 0.2, p.z - p.tx * o);
    posts.push(g);
  };
  /** A flat sign facing up the road, towards the oncoming driver. */
  const sign = (s: number, o: number, y: number, w: number, h: number, mat: THREE.Material, mirror: boolean, turn = 0): void => {
    const p = track.at(s);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(p.x + p.tz * o, p.y + y, p.z - p.tx * o);
    m.rotation.y = Math.atan2(p.tx, p.tz) + Math.PI + turn;
    if (mirror) m.scale.x = -1;
    group.add(m);
  };

  const orange = toon({ color: 0xf07a24 });
  const glass = toon({ color: 0xaecbe8, emissive: 0x26364e });
  for (const c of track.corners) {
    const slow = c.kind === 'hairpin';
    if (!slow && 1 / Math.abs(c.curvature) > (track.map.chevrons ?? 0)) continue;
    const outer = -Math.sign(c.curvature);
    // Seen from the road, a left bend needs arrows pointing left.
    const left = c.curvature > 0;
    const boards = slow ? 6 : Math.round((c.end - c.start) / 11);
    for (let k = 0; k < boards; k++) {
      const s = c.start + 6 + ((c.end - c.start - 10) * k) / (boards - 1);
      const o = outer * (track.railAt(s, outer) + 0.55);
      sign(s, o, 1.6, 0.72, 0.9, chevron, left, outer * 0.62);
      upright(s, o, 1.9);
    }
    if (!slow) continue;
    const w = c.start - 58;
    const beside = track.railAt(w, 1) + 0.7;
    sign(w, beside, 2.5, 1.35, 1.35, warning, !left);
    upright(w, beside, 2.6);

    const mid = (c.start + c.end) / 2 + 5;
    const p = track.at(mid);
    const at = outer * (track.railAt(mid, outer) + 0.7);
    upright(mid, at, 3);
    const face = new THREE.Group();
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.5, 0.14, 16), orange);
    const dish = new THREE.Mesh(new THREE.SphereGeometry(0.95, 14, 6, 0, Math.PI * 2, 0, 0.52), glass);
    dish.position.y = -0.76;
    face.add(rim, dish);
    face.rotation.set(Math.PI / 2 + 0.12, 0, 0);
    const holder = new THREE.Group();
    holder.add(face);
    holder.position.set(p.x + p.tz * at, p.y + 2.95, p.z - p.tx * at);
    holder.rotation.y = Math.atan2(-outer * p.tz, outer * p.tx) - outer * 0.5;
    group.add(holder);
  }

  buildRestStop(track, group);
  buildGates(track, group);
  group.add(new THREE.Mesh(merge(posts, ['position', 'normal']), toon({ color: 0xaab2c0 })));
  return group;
}

/** Shrine gates over the road, painted vermilion with a dark cap. */
function buildGates(track: Track, group: THREE.Group): void {
  const parts: THREE.BufferGeometry[] = [];
  for (const s of track.map.gates ?? []) {
    const p = track.at(s);
    const foot = track.rail + 0.95;
    const red = 0xd9472f;
    const part = (g: THREE.BufferGeometry, x: number, y: number, colour: number): void => {
      g.translate(x, y, 0);
      g.rotateY(Math.atan2(p.tx, p.tz));
      g.translate(p.x, p.y, p.z);
      parts.push(tinted(faceted(g), colour));
    };
    for (const side of [1, -1]) {
      part(new THREE.CylinderGeometry(0.24, 0.29, 8.4, 9), side * foot, 3.3, red);
      part(new THREE.CylinderGeometry(0.36, 0.4, 1.5, 9), side * foot, -0.1, 0x2b2c38);
      // The top beam lifts a little at each end.
      const tip = new THREE.BoxGeometry(1.9, 0.42, 0.62);
      tip.rotateZ(side * 0.13);
      part(tip, side * (foot + 0.75), 7.76, 0x2b2c38);
    }
    part(new THREE.BoxGeometry(2 * foot + 0.6, 0.42, 0.62), 0, 7.62, 0x2b2c38);
    part(new THREE.BoxGeometry(2 * foot + 1.5, 0.36, 0.44), 0, 7.24, red);
    part(new THREE.BoxGeometry(2 * foot + 0.9, 0.36, 0.34), 0, 6.1, red);
    part(new THREE.BoxGeometry(0.5, 0.8, 0.3), 0, 6.67, 0x2b2c38);
  }
  if (!parts.length) return;
  const gates = new THREE.Mesh(merge(parts), toon({ vertexColors: true }));
  gates.castShadow = true;
  gates.receiveShadow = true;
  group.add(gates);
}

/** Stone lanterns with a flame inside, down alternate sides of the road. */
export function buildLanterns(track: Track): { group: THREE.Group; flames: THREE.Vector3[] } {
  const group = new THREE.Group();
  const flames: THREE.Vector3[] = [];
  const every = track.map.lanterns;
  if (!every) return { group, flames };
  const stone: THREE.BufferGeometry[] = [];
  const fire: THREE.BufferGeometry[] = [];
  for (let s = track.startS + 16, k = 0; s < track.length - 10; s += every, k++) {
    const side = k % 2 ? 1 : -1;
    const p = track.at(s);
    const o = side * (track.railAt(s, side) + 0.75);
    const put = (g: THREE.BufferGeometry, y: number, list: THREE.BufferGeometry[]): void => {
      g.rotateY(Math.atan2(p.tx, p.tz) + Math.PI / 4);
      g.translate(p.x + p.tz * o, p.y + y, p.z - p.tx * o);
      list.push(faceted(g));
    };
    put(new THREE.CylinderGeometry(0.34, 0.42, 0.7, 6), -0.1, stone);
    put(new THREE.CylinderGeometry(0.13, 0.17, 0.95, 6), 0.65, stone);
    put(new THREE.CylinderGeometry(0.36, 0.24, 0.16, 6), 1.18, stone);
    put(new THREE.BoxGeometry(0.34, 0.36, 0.34), 1.44, fire);
    put(new THREE.CylinderGeometry(0.06, 0.52, 0.32, 6), 1.78, stone);
    flames.push(new THREE.Vector3(p.x + p.tz * o, p.y + 1.45, p.z - p.tx * o));
  }
  const body = new THREE.Mesh(merge(stone, ['position', 'normal']), toon({ color: 0x8b95a0 }));
  body.castShadow = true;
  group.add(body, new THREE.Mesh(merge(fire, ['position']), glow(0xffa64d, 1.7)));
  return { group, flames };
}

/** Drinks machines glowing beside the start line, with made-up labels. */
function buildRestStop(track: Track, group: THREE.Group): void {
  const s = track.startS + 9;
  const p = track.at(s);
  const stop = new THREE.Group();
  stop.position.set(p.x, p.y, p.z);
  stop.rotation.y = Math.atan2(p.tx, p.tz);
  const face = (accent: string): THREE.MeshBasicMaterial => {
    const m = board(128, 224, (c) => {
      c.fillStyle = accent;
      c.fillRect(0, 0, 128, 224);
      c.fillStyle = '#f5fbff';
      c.fillRect(10, 12, 108, 120);
      const colours = ['#d9483b', '#2f7fc9', '#efb52f', '#3b9e6a', '#7b4c36'];
      for (let r = 0; r < 3; r++)
    for (let k = 0; k < 6; k++) {
          c.fillStyle = colours[(r * 2 + k) % 5];
          c.fillRect(16 + k * 17, 20 + r * 38, 11, 25);
          c.fillStyle = '#39405a';
          c.fillRect(16 + k * 17, 48 + r * 38, 11, 4);
        }
      c.fillStyle = '#f5fbff';
      c.font = '700 26px "Hiragino Sans", "Yu Gothic", sans-serif';
      c.textAlign = 'center';
      c.fillText('のみもの', 64, 162);
      c.fillStyle = '#20222c';
      c.fillRect(22, 182, 84, 26);
    });
    m.color.setScalar(1.15);
    return m;
  };
  const accents = ['#2c5fae', '#c23b32', '#e8ecf2'];
  accents.forEach((accent, i) => {
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.86, 1.02), toon({ color: accent }));
    box.position.set(track.rail + 1.35, 0.85, i * 1.12 - 1);
    box.castShadow = true;
    const front = new THREE.Mesh(new THREE.PlaneGeometry(0.98, 1.8), face(accent));
    front.position.set(track.rail + 0.94, 0.87, i * 1.12 - 1);
    front.rotation.y = -Math.PI / 2;
    stop.add(box, front);
  });
  group.add(stop);
}
