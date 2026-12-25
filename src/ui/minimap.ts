import type { City } from '../sim/city';

/** Size on the page, px, and how much of the city it shows from the middle to the edge, m. */
const SIZE = 180;
const REACH = 125;
/** Drawn once, at this many pixels to the metre. */
const DETAIL = 1.7;

/** Other cars worth knowing about. */
export interface Blip {
  x: number;
  z: number;
  colour: string;
  /** Kept on the edge of the map when it is further away. */
  pin?: boolean;
}

/** The streets from above, turned so the car always points up. */
export class Minimap {
  readonly canvas: HTMLCanvasElement;
  private readonly c: CanvasRenderingContext2D;
  private sheet: HTMLCanvasElement | null = null;
  private city: City | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.c = canvas.getContext('2d')!;
  }

  /** Draws the whole city once. Null puts the map away and frees it. */
  show(city: City | null): void {
    if (city === this.city) return;
    this.city = city;
    this.canvas.hidden = !city;
    if (this.sheet) this.sheet.width = this.sheet.height = 0;
    this.sheet = null;
    if (!city) return;
    const sheet = document.createElement('canvas');
    sheet.width = Math.ceil((city.x1 - city.x0) * DETAIL);
    sheet.height = Math.ceil((city.z1 - city.z0) * DETAIL);
    const c = sheet.getContext('2d')!;
    // West is +x, so x runs right to left on a map with north at the top.
    c.setTransform(-DETAIL, 0, 0, -DETAIL, city.x1 * DETAIL, city.z1 * DETAIL);
    const lines = (over: number, colour: string, raised: boolean): void => {
      c.strokeStyle = c.fillStyle = colour;
      for (const s of city.streets) {
        if (s.spec.kind === 'lane' || !s.spec.lift === raised) continue;
        c.lineWidth = s.half * 2 + over;
        c.lineCap = c.lineJoin = 'round';
        c.beginPath();
        s.x.forEach((x, i) => (i ? c.lineTo(x, s.z[i]) : c.moveTo(x, s.z[i])));
        if (s.loop) c.closePath();
        c.stroke();
      }
      if (raised) return;
      for (const y of city.map.yards) c.fillRect(y.x[0] - over / 2, y.z[0] - over / 2, y.x[1] - y.x[0] + over, y.z[1] - y.z[0] + over);
    };
    lines(7, '#0e1122', false);
    lines(0, '#6f7fb8', false);
    c.fillStyle = '#0e1122';
    for (const y of city.map.yards) for (const b of y.blocks) c.fillRect(b.x - b.hx, b.z - b.hz, b.hx * 2, b.hz * 2);
    lines(6, '#0e1122', true);
    lines(0, '#b9c6f0', true);
    this.sheet = sheet;
  }

  draw(x: number, z: number, yaw: number, blips: readonly Blip[]): void {
    const { city, sheet, c, canvas } = this;
    if (!city || !sheet) return;
    const ratio = Math.min(devicePixelRatio, 2);
    if (canvas.width !== SIZE * ratio) canvas.width = canvas.height = SIZE * ratio;
    const scale = SIZE / 2 / REACH;
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.fillStyle = 'rgba(20, 24, 48, 0.86)';
    c.fillRect(0, 0, SIZE, SIZE);
    // The car sits a little below the middle, to show more of what is coming.
    const cx = SIZE / 2;
    const cy = SIZE * 0.62;
    c.save();
    c.translate(cx, cy);
    c.rotate(yaw);
    c.scale(scale / DETAIL, scale / DETAIL);
    c.drawImage(sheet, -(city.x1 - x) * DETAIL, -(city.z1 - z) * DETAIL);
    c.restore();

    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    for (const b of blips) {
      const dx = b.x - x;
      const dz = b.z - z;
      let px = cx + (dz * sin - dx * cos) * scale;
      let py = cy - (dx * sin + dz * cos) * scale;
      const out = px < 7 || px > SIZE - 7 || py < 7 || py > SIZE - 7;
      if (out && !b.pin) continue;
      px = Math.min(SIZE - 7, Math.max(7, px));
      py = Math.min(SIZE - 7, Math.max(7, py));
      c.fillStyle = b.colour;
      c.strokeStyle = '#0e1122';
      c.lineWidth = 2;
      c.beginPath();
      c.arc(px, py, out ? 4 : 5.5, 0, 7);
      c.stroke();
      c.fill();
    }
    c.fillStyle = '#f6efe0';
    c.strokeStyle = '#0e1122';
    c.lineWidth = 2.5;
    c.beginPath();
    c.moveTo(cx, cy - 9);
    c.lineTo(cx + 6.5, cy + 7);
    c.lineTo(cx, cy + 3.5);
    c.lineTo(cx - 6.5, cy + 7);
    c.closePath();
    c.stroke();
    c.fill();
    // Which way is north.
    const nx = Math.min(SIZE - 11, Math.max(11, cx + sin * 200));
    const ny = Math.min(SIZE - 11, Math.max(11, cy - cos * 200));
    c.font = '800 13px "Avenir Next", system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.strokeText('N', nx, ny);
    c.fillStyle = '#f6b13d';
    c.fillText('N', nx, ny);
  }
}
