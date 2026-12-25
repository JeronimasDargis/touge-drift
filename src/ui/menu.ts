import { CARS } from '../cars';
import { MAPS } from '../maps';
import type { MapSpec } from '../maps/spec';
import { City } from '../sim/city';
import { Track } from '../sim/track';
import { defaultTuning } from '../sim/tuning';

export type Step = 'up' | 'down' | 'left' | 'right';

const number = new Intl.NumberFormat('en-GB');
/** Size of a map preview, in its own units. */
const W = 120;
const H = 92;

/** The road or streets from above, with a dot where it starts, and what to expect of it. */
function preview(map: MapSpec): { svg: string; facts: string } {
  const place = map.kind === 'city' ? new City(map) : new Track(map);
  const lines = place instanceof City ? place.streets : [place];
  const xs = lines.flatMap((l) => Array.from(l.x));
  const zs = lines.flatMap((l) => Array.from(l.z));
  const x0 = Math.min(...xs);
  const z0 = Math.min(...zs);
  const wide = Math.max(...xs) - x0;
  const tall = Math.max(...zs) - z0;
  const scale = Math.min((W - 14) / wide, (H - 14) / tall);
  // Seen from above, x runs to the left when z runs up the page.
  const at = (x: number, z: number): string => `${(W / 2 - (x - x0 - wide / 2) * scale).toFixed(1)} ${(H / 2 - (z - z0 - tall / 2) * scale).toFixed(1)}`;
  const { line, s } = place.start;
  const [cx, cy] = at(line.at(s).x, line.at(s).z).split(' ');
  const dot = `<circle cx="${cx}" cy="${cy}" r="4.5"/>`;
  const draw = (paths: string): string => `<svg viewBox="0 0 ${W} ${H}" aria-hidden="true">${paths}${dot}</svg>`;
  const trace = (l: { x: ArrayLike<number>; z: ArrayLike<number> }, every: number): string => {
    const points = Array.from(l.x, (_, i) => i).filter((i) => i % every === 0 || i === l.x.length - 1);
    return `M${points.map((i) => at(l.x[i], l.z[i])).join('L')}`;
  };
  const km = (m: number): string => `${(m / 1000).toFixed(1)} km`;
  if (place instanceof City) {
    const streets = place.streets.filter((k) => k.spec.kind !== 'lane');
    return {
      svg: draw(streets.map((k) => `<path d="${trace(k, 8)}${k.loop ? 'Z' : ''}" class="road" style="stroke-width:${(k.half * 0.3).toFixed(1)}"/>`).join('')),
      facts: `${km(streets.reduce((sum, k) => sum + k.length, 0))} of streets<br>No finish line`,
    };
  }
  const path = trace(place, 6);
  const drop = Math.round(place.y[0] - place.y[place.count - 1]);
  const hairpins = place.corners.filter((c) => c.kind === 'hairpin').length;
  return {
    svg: draw(`<path d="${path}" class="bed"/><path d="${path}" class="road"/>`),
    facts: `${km(place.length)}, ${drop} m drop<br>${hairpins} hairpin${hairpins === 1 ? '' : 's'}`,
  };
}

/**
 * The main menu: a map, a car and a start button. Steering keys, D-pad and
 * mouse all work, and Enter starts from anywhere.
 */
export class Menu {
  map = 0;
  car = 0;
  private readonly el: HTMLElement;
  private readonly groups: { items: HTMLElement[]; columns: number }[];
  private group = 0;
  private readonly onChoose: () => void;
  private readonly onStart: () => void;

  constructor(root: HTMLElement, onChoose: () => void, onStart: () => void) {
    this.onChoose = onChoose;
    this.onStart = onStart;
    this.el = document.createElement('div');
    this.el.className = 'menu';
    this.el.hidden = true;
    this.el.innerHTML = `
      <h1><span>峠</span>Touge Drift</h1>
      <h2>Where to</h2>
      <div class="maps" role="group" aria-label="Choose a map">${MAPS.map((m, i) => {
        const { svg, facts } = preview(m);
        return `<button type="button" data-map="${i}"><b>${m.name}<i lang="ja">${m.sign}</i></b>
          ${svg}<div><em>${m.blurb}</em><span>${facts}</span><span data-best="${m.id}"></span></div></button>`;
      }).join('')}</div>
      <h2>In what</h2>
      <div class="cars" role="group" aria-label="Choose your car">${CARS.map((c, i) => {
        const t = defaultTuning(c.tuning);
        return `<button type="button" data-car="${i}"><b>${c.name}</b>
          <span>${number.format(t.mass)} kg, ${t.engineTorque} Nm</span><em>${c.blurb ?? ''}</em></button>`;
      }).join('')}</div>
      <button type="button" class="start">Start</button>
      <p>W A S D or arrow keys to choose, Enter to start. On a gamepad, D-pad or stick, then A. Pause for the full controls.</p>`;
    root.append(this.el);
    const all = (q: string): HTMLElement[] => [...this.el.querySelectorAll<HTMLElement>(q)];
    this.groups = [
      { items: all('[data-map]'), columns: 2 },
      { items: all('[data-car]'), columns: 2 },
      { items: all('.start'), columns: 1 },
    ];
    this.el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b) return;
      // Enter is ours, so the browser must not press the button again.
      b.blur();
      this.group = this.groups.findIndex((g) => g.items.includes(b));
      if (this.group === 2) this.onStart();
      else this.choose(this.groups[this.group].items.indexOf(b));
    });
  }

  get open(): boolean {
    return !this.el.hidden;
  }

  show(best: (map: MapSpec) => number): void {
    for (const m of MAPS) {
      const score = best(m);
      this.el.querySelector(`[data-best="${m.id}"]`)!.textContent = score > 0 ? `Best ${m.kind === 'city' ? 'drift ' : ''}${number.format(score)}` : '';
    }
    this.el.hidden = false;
    this.mark();
  }

  hide(): void {
    this.el.hidden = true;
  }

  step(to: Step): void {
    const { items, columns } = this.groups[this.group];
    const now = this.group === 0 ? this.map : this.group === 1 ? this.car : 0;
    if (to === 'left' || to === 'right') {
      if (this.group < 2) this.choose((now + (to === 'left' ? -1 : 1) + items.length) % items.length);
      return;
    }
    const next = now + (to === 'up' ? -columns : columns);
    if (this.group < 2 && next >= 0 && next < items.length) this.choose(next);
    else {
      this.group = Math.min(2, Math.max(0, this.group + (to === 'up' ? -1 : 1)));
      this.mark();
    }
  }

  private choose(index: number): void {
    const before = `${this.map} ${this.car}`;
    if (this.group === 0) this.map = index;
    else this.car = index;
    this.mark();
    if (before !== `${this.map} ${this.car}`) this.onChoose();
  }

  private mark(): void {
    const picked = [this.map, this.car, 0];
    this.groups.forEach(({ items }, g) =>
      items.forEach((e, i) => {
        if (g < 2) e.setAttribute('aria-pressed', String(i === picked[g]));
        e.classList.toggle('here', g === this.group && i === picked[g]);
        if (g === this.group && i === picked[g] && this.open) e.scrollIntoView({ block: 'nearest' });
      }),
    );
  }
}
