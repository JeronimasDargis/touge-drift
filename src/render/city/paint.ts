import * as THREE from 'three';
import { seeded } from '../toon';

/** Everything lettered or lit in the city, drawn here. All names are made up and the rest are plain trades. */
const UPRIGHT: [string, string][] = [
  ['居酒屋', '#ff5a4a'], ['喫茶', '#ffc46b'], ['酒場', '#ff7ab8'], ['薬局', '#5fe0a8'], ['銭湯', '#6ec8ff'], ['書店', '#ffe07a'],
  ['花屋', '#ff8fd0'], ['麺処', '#ff6a3c'], ['旅館', '#b79bff'], ['時計店', '#7fe6e6'], ['楽器', '#ffd24a'], ['質店', '#7dff9a'],
  ['焼鳥', '#ff4f5e'], ['珈琲', '#ffb27a'], ['釣具', '#57b6ff'], ['夜市', '#ff61d2'],
];
const ACROSS: [string, string, string][] = [
  ['Tin Whale Noodles', '#ff5a4a', '#2a0f1c'], ['Night Kettle', '#ffd27a', '#2b1a2a'], ['Paper Comet Books', '#8fd8ff', '#101c3c'],
  ['Slow Crab Grill', '#ff8a4c', '#2a1420'], ['Moth Lamp Bar', '#ff7ac8', '#28103a'], ['Odd Umbrella', '#7ff0c8', '#0f2a34'],
  ['Salt Moon Baths', '#9cc4ff', '#141c44'], ['Late Train Records', '#ffe066', '#2c1b3c'], ['Three Buttons', '#ffa6d8', '#2a1230'],
  ['Fog Bell Tea', '#b6ffcf', '#10282c'], ['Small Hours Diner', '#ff6d6d', '#2a1024'], ['Lantern Cat', '#ffbf5a', '#30162a'],
  ['Copper Gull', '#ff9e66', '#20162e'], ['Second Moon Arcade', '#c79bff', '#1c1244'], ['Damp Sock Laundry', '#74e4ff', '#0f2440'], ['Quiet Harbour Inn', '#ffe9b0', '#2a2038'],
];
export const SIGNS = 16;
export const SIGN_COLOURS = { upright: UPRIGHT.map((s) => new THREE.Color(s[1])), across: ACROSS.map((s) => new THREE.Color(s[1])) };
const FONT = '"Hiragino Sans", "Yu Gothic", "Noto Sans CJK JP", sans-serif';

type Draw = (c: CanvasRenderingContext2D, w: number, h: number) => void;

function canvas(w: number, h: number, draw: Draw, repeat = false): THREE.CanvasTexture {
  const el = document.createElement('canvas');
  el.width = w;
  el.height = h;
  draw(el.getContext('2d')!, w, h);
  const t = new THREE.CanvasTexture(el);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Where a sign sits on the sheet: [u0, v0, u1, v1]. */
export function signAt(kind: 'upright' | 'across', i: number): [number, number, number, number] {
  if (kind === 'upright') return [i / 16, 0.5, (i + 1) / 16, 1];
  const x = i % 4;
  const y = Math.floor(i / 4);
  return [x / 4, 0.5 - (y + 1) / 8, (x + 1) / 4, 0.5 - y / 8];
}

export function signSheet(): THREE.Texture {
  return canvas(2048, 1024, (c) => {
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    UPRIGHT.forEach(([word, colour], i) => {
      const x = i * 128;
      const solid = i % 3 === 0;
      c.fillStyle = solid ? colour : '#17132e';
      c.fillRect(x, 0, 128, 512);
      c.strokeStyle = solid ? '#fff4e0' : colour;
      c.lineWidth = 9;
      c.strokeRect(x + 11, 11, 106, 490);
      const size = word.length > 2 ? 100 : 104;
      c.font = `900 ${size}px ${FONT}`;
      [...word].forEach((ch, k) => {
        const y = 256 + (k - (word.length - 1) / 2) * (word.length > 2 ? 142 : 170);
        c.fillStyle = solid ? '#21122a' : '#fff6ea';
        if (!solid) {
          c.strokeStyle = colour;
          c.lineWidth = 12;
          c.strokeText(ch, x + 64, y);
        }
        c.fillText(ch, x + 64, y);
      });
    });
    ACROSS.forEach(([name, colour, back], i) => {
      const x = (i % 4) * 512;
      const y = 512 + Math.floor(i / 4) * 128;
      c.fillStyle = back;
      c.fillRect(x, y, 512, 128);
      c.fillStyle = colour;
      c.fillRect(x, y + 112, 512, 9);
      c.font = `italic 900 58px "Avenir Next", "Segoe UI", sans-serif`;
      c.strokeStyle = colour;
      c.lineWidth = 5;
      c.fillStyle = '#fff6ea';
      c.strokeText(name, x + 256, y + 58, 480);
      c.fillText(name, x + 256, y + 58, 480);
    });
  });
}

/** Eight windows by eight floors: the wall, and the same with only what is lit. */
export function facade(kind: number): { wall: THREE.Texture; lit: THREE.Texture } {
  const N = 8;
  const S = 64;
  const palettes = [
    ['#fff0c4', '#ffd58c', '#cfe4ff'],
    ['#ffcf85', '#ffb765', '#ffe6b0'],
    ['#cfe6ff', '#a9cdff', '#f4fbff'],
    ['#ffc37a', '#ff9d6b', '#ffe2a8'],
  ];
  const chance = [0.42, 0.4, 0.55, 0.34][kind];
  const each = (night: boolean): THREE.Texture =>
    canvas(N * S, N * S, (c, w, h) => {
      const random = seeded(31 + kind);
      c.fillStyle = night ? '#000' : '#fff';
      c.fillRect(0, 0, w, h);
      for (let y = 0; y < N; y++) {
        // Whole floors of an office stay on late.
        const late = kind === 2 && random() < 0.35;
        for (let x = 0; x < N; x++) {
          const on = late || random() < chance;
          const colour = palettes[kind][Math.floor(random() * 3)];
          const dim = 0.45 + random() * 0.55;
          const px = x * S;
          const py = y * S;
          const [l, t, ww, hh] = [[12, 14, 40, 34], [8, 10, 48, 34], [2, 12, 60, 36], [16, 12, 32, 38]][kind];
          if (!night && kind === 1) {
            // Balconies.
            c.fillStyle = '#c3c3d2';
            c.fillRect(px, py + 44, S, 18);
            c.fillStyle = '#8d8da6';
            for (let k = 4; k < S; k += 8) c.fillRect(px + k, py + 46, 3, 14);
          }
          if (!night && kind === 2) {
            c.fillStyle = '#b4b6ca';
            c.fillRect(px, py + 52, S, 5);
          }
          if (!night && kind === 3) {
            c.fillStyle = '#cfc6cf';
            for (let k = 0; k < 4; k++) c.fillRect(px + (k % 2 ? 0 : 8), py + k * 16, S - 10, 2);
          }
          c.globalAlpha = night ? dim : 1;
          c.fillStyle = on ? colour : night ? '#000' : '#30355c';
          c.fillRect(px + l, py + t, ww, hh);
          c.globalAlpha = 1;
          if (on && random() < 0.4) {
            // A half-drawn blind, or somebody still up.
            c.fillStyle = night ? 'rgba(30,14,20,0.6)' : 'rgba(80,50,60,0.6)';
            if (random() < 0.6) c.fillRect(px + l, py + t, ww, hh * (0.2 + random() * 0.4));
            else {
              c.beginPath();
              c.arc(px + l + ww * 0.6, py + t + hh * 0.6, 5, 0, 7);
              c.fill();
              c.fillRect(px + l + ww * 0.6 - 7, py + t + hh * 0.72, 14, hh * 0.28);
            }
          }
          c.fillStyle = night ? '#000' : '#565a80';
          c.fillRect(px + l + ww / 2 - 1.5, py + t, 3, hh);
          if (kind !== 2) c.fillRect(px + l, py + t + hh * 0.45, ww, 2);
        }
      }
    }, true);
  return { wall: each(false), lit: each(true) };
}

export const SHOPS = 8;

/** A row of shopfronts, 4.8 m by 3.6 m each: open, shuttered, a doorway and so on. */
export function shopfronts(): { wall: THREE.Texture; lit: THREE.Texture } {
  const each = (night: boolean): THREE.Texture =>
    canvas(SHOPS * 256, 192, (c, w, h) => {
      const random = seeded(77);
      c.fillStyle = night ? '#000' : '#8d88a6';
      c.fillRect(0, 0, w, h);
      const glow = ['#ffcf8a', '#ffe7b4', '#ff9e7a', '#a8e8ff', '#ffb8e0', '#ffdb8f'];
      for (let i = 0; i < SHOPS; i++) {
        const x = i * 256;
        if (i === 3 || i === 6) {
          // Shutters down, with a lamp over the door.
          c.fillStyle = night ? '#07070d' : '#6d7192';
          c.fillRect(x + 14, 30, 228, 162);
          c.fillStyle = night ? '#000' : '#585c7e';
          for (let y = 36; y < 192; y += 9) c.fillRect(x + 14, y, 228, 2.5);
          c.fillStyle = '#ffd99a';
          c.fillRect(x + 112, 16, 32, 8);
          continue;
        }
        c.fillStyle = glow[i % 6];
        c.globalAlpha = night ? 0.85 : 1;
        c.fillRect(x + 12, 34, 232, 142);
        c.globalAlpha = 1;
        // Shelves, stools and people against the light.
        c.fillStyle = night ? 'rgba(52,18,30,0.86)' : 'rgba(92,48,60,0.8)';
        for (let k = 0; k < 7; k++) {
          const bx = x + 18 + random() * 190;
          const bh = 14 + random() * 52;
          c.fillRect(bx, 176 - bh, 14 + random() * 26, bh);
        }
        for (let k = 0; k < 2; k++) {
          const px = x + 40 + random() * 170;
          c.beginPath();
          c.arc(px, 92, 10, 0, 7);
          c.fill();
          c.fillRect(px - 12, 103, 24, 73);
        }
        c.fillStyle = night ? '#000' : '#3a3658';
        for (const fx of [12, 88, 166, 240]) c.fillRect(x + fx - 3, 34, 6, 142);
        c.fillRect(x + 12, 34, 232, 6);
        if (i % 2 === 0) {
          // A short curtain over the door.
          c.fillStyle = ['#c93a4a', '#2f6fb0', '#2f8f78', '#c9762a'][(i / 2) % 4];
          for (let k = 0; k < 4; k++) c.fillRect(x + 92 + k * 18, 40, 16, 34);
        }
      }
    });
  return { wall: each(false), lit: each(true) };
}

/** Ribbed paper lit from inside, with the character for a lamp on four sides. */
export function lanternPaper(): THREE.Texture {
  return canvas(1024, 256, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#e8602c');
    g.addColorStop(0.35, '#ffb056');
    g.addColorStop(0.7, '#ffb056');
    g.addColorStop(1, '#e8602c');
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#3a1428';
    c.font = `900 150px ${FONT}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (let k = 0; k < 4; k++) c.fillText('灯', 128 + k * 256, 132);
    c.fillStyle = 'rgba(150,44,24,0.55)';
    for (let y = 10; y < h; y += 21) c.fillRect(0, y, w, 4);
  });
}

/** Light on the ground under a lamp, in flat steps. */
export function pool(): THREE.Texture {
  return canvas(256, 256, (c) => {
    c.fillStyle = '#000';
    c.fillRect(0, 0, 256, 256);
    for (const [r, v] of [[126, 34], [98, 66], [68, 104], [38, 140]]) {
      c.fillStyle = `rgb(${v},${v},${v})`;
      c.beginPath();
      c.arc(128, 128, r, 0, 7);
      c.fill();
    }
  });
}
