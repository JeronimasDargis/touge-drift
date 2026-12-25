import type { Area } from '../sim/damage';
import { City } from '../sim/city';
import type { Run } from '../sim/run';
import { Track } from '../sim/track';
import { Minimap, type Blip } from './minimap';
import type { Step } from './menu';
import type { Command } from '../input';

const DEG = 180 / Math.PI;

function time(t: number): string {
  const m = Math.floor(t / 60);
  return `${m}:${(t - m * 60).toFixed(2).padStart(5, '0')}`;
}

/** What is left of the car, as a whole percentage. Only a wreck shows 0. */
function condition(run: Run): number {
  const { wear } = run.damage;
  return wear >= 1 ? 0 : Math.max(1, Math.round((1 - wear) * 100));
}

const number = new Intl.NumberFormat('en-GB');

const KEYS: [string, string][] = [
  ['W / ↑', 'Accelerate'],
  ['S / ↓', 'Brake, then reverse'],
  ['A D / ← →', 'Steer'],
  ['Space', 'Handbrake'],
  ['R', 'Back on the road (hold to restart)'],
  ['P', 'Pause'],
  ['C', 'Main menu, when paused or finished'],
  ['T', 'Tuning panel'],
  ['M', 'Sound on or off'],
];

export type Card = 'paused' | 'finish' | 'busted' | 'wrecked' | null;

/** The car from above, nose up, in the eight areas that take damage. */
const AREA_SHAPES: Record<Area, string> = {
  front: 'M15 3h26v15H15z',
  frontLeft: 'M13 4v26H3V12q1-7 10-8z',
  frontRight: 'M43 4v26h10V12q-1-7-10-8z',
  left: 'M3 32h9v38H3z',
  right: 'M44 32h9v38h-9z',
  rearLeft: 'M3 72h10v26q-9-1-10-6z',
  rearRight: 'M53 72H43v26q9-1 10-6z',
  rear: 'M15 86h26v13H15z',
};

/** Sound, then amber, then red. */
function shade(hurt: number): string {
  const mix = (a: number[], b: number[], t: number): string => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join()})`;
  const [sound, amber, red] = [[84, 98, 148], [246, 177, 61], [255, 60, 66]];
  return hurt < 0.35 ? mix(sound, amber, Math.max(0, hurt - 0.03) / 0.32) : mix(amber, red, Math.min(1, (hurt - 0.35) / 0.4));
}

/** Speed, drift angle, score and the cards shown over the game. */
export class Hud {
  private readonly el: Record<string, HTMLElement> = {};
  private readonly root: HTMLElement;
  private readonly act: (what: Command) => void;
  /** Which button of the card is picked, and how long the card has been up, s. */
  private button = 0;
  private up = 0;
  private toastLeft = 0;
  private card: Card = null;
  private readonly areas: [Area, SVGElement][] = [];
  private shown: Record<string, string> = {};
  private readonly map: Minimap;
  private lookLeft = 0;
  /** Time, for whatever blinks on the map, s. */
  private beat = 0;

  constructor(root: HTMLElement, act: (what: Command) => void) {
    this.act = act;
    this.root = root;
    root.innerHTML = `
      <div class="score"><small>Score</small><b data-id="total">0</b></div>
      <div class="run">
        <b data-id="time">0:00.00</b>
        <div class="pass" data-id="pass"><i data-id="progress"></i><u data-id="mark"></u></div>
        <small data-id="rival"></small>
        <canvas class="map" data-id="map" hidden aria-label="Street map"></canvas>
        <small data-id="street"></small>
      </div>
      <div class="drift" data-id="drift">
        <span data-id="points">0</span><em data-id="multiplier">×1</em>
      </div>
      <div class="glare" data-id="glare"><i></i><i></i></div>
      <div class="heat" data-id="heat" hidden>
        <div><b data-id="heatTitle">Chase</b><span data-id="heatNote"></span></div>
        <div class="meter" role="meter" aria-label="Bust meter" aria-valuemin="0" aria-valuemax="100" data-id="meter"><i data-id="bust"></i></div>
        <div class="away"><i data-id="away"></i></div>
      </div>
      <div class="toast" data-id="toast" role="status"></div>
      <div class="angle">
        <svg viewBox="-60 -56 120 64" aria-hidden="true">
          <path d="M-46 0A46 46 0 0 1 46 0" class="dial" />
          <path d="M-33.8 -31.2A46 46 0 0 1 -11.9 -44.4M11.9 -44.4A46 46 0 0 1 33.8 -31.2" class="sweet" />
          <path d="M0 -52V-40" class="tick" />
          <path d="M-3 0L0 -42L3 0Z" class="needle" data-id="needle" />
        </svg>
        <b data-id="angle">0°</b><small>Drift angle</small>
      </div>
      <div class="speed">
        <div class="gear"><b data-id="gear">1</b><small>Gear</small></div>
        <div class="kmh"><b data-id="kmh">0</b><small>km/h</small></div>
        <div class="revs"><i data-id="revs"></i></div>
      </div>
      <div class="state" data-id="state">
        <svg viewBox="0 0 56 102" aria-hidden="true">
          <path d="M15 20h26v64H15z" class="cabin" />
          ${Object.entries(AREA_SHAPES).map(([a, d]) => `<path d="${d}" data-area="${a}" />`).join('')}
        </svg>
        <div><small>Condition</small><b data-id="condition">100%</b><em data-id="fault"></em></div>
      </div>
      <div class="muted" data-id="muted" hidden>Sound off</div>
      <div class="card" data-id="card" hidden></div>`;
    root.querySelectorAll<HTMLElement>('[data-id]').forEach((e) => (this.el[e.dataset.id!] = e));
    root.querySelectorAll<SVGElement>('[data-area]').forEach((e) => this.areas.push([e.dataset.area as Area, e]));
    this.map = new Minimap(this.el.map as HTMLCanvasElement);
    this.el.card.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b) return;
      b.blur();
      act(b.dataset.do as Command);
    });
  }

  private text(id: string, value: string): void {
    if (this.shown[id] === value) return;
    this.shown[id] = value;
    this.el[id].textContent = value;
  }

  toast(message: string, tone: 'good' | 'bad' = 'good'): void {
    const t = this.el.toast;
    t.textContent = message;
    t.className = `toast ${tone}`;
    void t.offsetWidth;
    t.classList.add('show');
    this.toastLeft = 1.5;
  }

  /** The card on show, if any. */
  get showing(): Card {
    return this.card;
  }

  mute(off: boolean): void {
    this.el.muted.hidden = !off;
  }

  /** Hides the driving display while the main menu is open. */
  cover(on: boolean): void {
    this.root.classList.toggle('covered', on || this.card !== null);
  }

  show(card: Card, run: Run, bestRun = 0): void {
    if (card === this.card) return;
    this.card = card;
    this.button = 0;
    this.up = 0;
    const e = this.el.card;
    e.hidden = card === null;
    this.cover(false);
    if (card === null) return;
    const buttons = (first: [string, Command, string][]): string =>
      `<div class="choices">${[...first, ['Main menu', 'menu', 'C'] as const]
        .map(([label, what, key]) => `<button type="button" data-do="${what}">${label}<kbd>${key}</kbd></button>`)
        .join('')}</div>`;
    const again = buttons([['Go again', 'restart', 'R']]);
    const facts = (list: [string, string][]): string =>
      `<div class="result">${list.map(([k, v]) => `<div><small>${k}</small><b>${v}</b></div>`).join('')}</div>`;
    const done = run.place.progress(run);
    const roaming = run.place instanceof City;
    const counts = roaming ? 'Your best drift still counts.' : '';
    const soFar = facts([
      ['Score', number.format(run.score.total)],
      ...(roaming ? [['Best drift', number.format(run.score.best)] as [string, string]] : []),
      ...(done === null ? [] : [['Got as far as', `${Math.round(done * 100)}%`] as [string, string]]),
      ['Time', time(run.time)],
    ]);
    if (card === 'paused') {
      e.innerHTML = `<h2>Paused</h2>${roaming ? soFar : ''}${buttons([['Carry on', 'pause', 'P'], ['Start again', 'restart', 'Hold R']])}
        <dl>${KEYS.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
        <p class="pad">Gamepad: left stick steers, right trigger accelerates, left trigger brakes, A or right bumper is the handbrake, Y puts you back on the road, Start pauses, Back opens the menu when paused.</p>`;
    } else if (card === 'busted') {
      e.innerHTML = `<h2 class="bust">Busted</h2>
        <p class="lead">The patrol stayed on your bumper too long. ${counts || 'A busted run does not count towards your best score.'}</p>
        ${soFar}${again}`;
    } else if (card === 'wrecked') {
      e.innerHTML = `<h2 class="bust">Wrecked</h2>
        <p class="lead">The car has taken all it can. The next run starts with a repaired one. ${counts || 'A wrecked run does not count towards your best score.'}</p>
        ${soFar}${again}`;
    } else {
      const best = run.score.total >= bestRun && run.score.total > 0;
      e.innerHTML = `<h2>${run.place instanceof Track ? run.place.map.arrived : ''}</h2>
        ${facts([['Score', number.format(run.score.total)], ['Best drift', number.format(run.score.best)], ['Time', time(run.time)], ['Condition', `${condition(run)}%`]])}
        <p class="lead">${best ? 'Your best score here so far.' : `Your best score here is ${number.format(bestRun)}.`}</p>
        ${again}`;
    }
    this.point(0);
  }

  /** Moves between the buttons of the card on show. */
  step(to: Step): void {
    if (this.card) this.point(to === 'up' || to === 'left' ? -1 : 1);
  }

  /** Presses the picked button. Not at once: the driver may still be on the handbrake. */
  press(): void {
    if (this.up > (this.card === 'paused' ? 0.1 : 1)) this.act(this.buttons[this.button].dataset.do as Command);
  }

  private get buttons(): HTMLElement[] {
    return [...this.el.card.querySelectorAll<HTMLElement>('.choices button')];
  }

  private point(by: number): void {
    const { buttons } = this;
    this.button = (this.button + by + buttons.length) % buttons.length;
    buttons.forEach((b, i) => b.classList.toggle('here', i === this.button));
  }

  /** Keeps time for the card, paused or not. */
  tick(dt: number): void {
    this.up += dt;
  }

  update(dt: number, run: Run): void {
    const { out, state } = run.car;
    const score = run.score;
    this.text('total', number.format(score.total));
    this.text('time', time(run.time));
    this.text('kmh', String(Math.round(out.speed * 3.6)));
    this.text('gear', state.gear < 0 ? 'R' : String(state.gear));
    const angle = out.speed > 3 && out.forward > 0 ? out.drift * DEG : 0;
    this.text('angle', `${Math.abs(Math.round(angle))}°`);
    this.el.needle.style.transform = `rotate(${Math.max(-85, Math.min(85, -angle * 1.05)).toFixed(1)}deg)`;
    const revs = Math.min(1, state.rpm / run.car.tuning.redline);
    this.el.revs.style.transform = `scaleX(${revs.toFixed(3)})`;
    this.el.revs.classList.toggle('red', revs > 0.92);
    const done = run.place.progress(run);
    this.el.pass.hidden = done === null;
    this.el.progress.style.transform = `scaleX(${(done ?? 0).toFixed(4)})`;
    this.roam(dt, run);

    const { rival } = run;
    this.el.mark.hidden = !rival;
    if (!rival) this.text('rival', '');
    if (rival) {
      this.el.mark.style.left = `${((run.place.progress(rival) ?? 0) * 100).toFixed(2)}%`;
      const gap = Math.round(rival.gap);
      // In a city the map shows where it is.
      const side = run.place instanceof City ? '' : gap > 0 ? ' ahead' : ' behind';
      const where = Math.abs(gap) < 4 ? 'alongside' : `${Math.abs(gap)} m${side}`;
      this.text('rival', rival.finished ? 'Rival is down' : `Rival ${rival.damage.wrecked ? 'broken down, ' : ''}${where}`);
    }

    this.heat(run);
    this.wear(run);

    const active = score.running > 4;
    this.el.drift.classList.toggle('on', active);
    this.el.drift.classList.toggle('live', score.drifting);
    if (active) {
      this.text('points', number.format(Math.round(score.running * score.multiplier)));
      this.text('multiplier', `×${score.multiplier}`);
    }
    if (this.toastLeft > 0 && (this.toastLeft -= dt) <= 0) this.el.toast.classList.remove('show');
  }

  /** In a city: the streets from above, and the name of this one. */
  private roam(dt: number, run: Run): void {
    const city = run.place instanceof City ? run.place : null;
    this.map.show(city);
    if (!city) return this.text('street', '');
    const { x, z, yaw } = run.car.state;
    const blips: Blip[] = [];
    if (run.rival) blips.push({ x: run.rival.car.state.x, z: run.rival.car.state.z, colour: '#f6b13d', pin: true });
    for (const p of run.police?.patrols ?? []) {
      const chasing = p.state === 'chasing';
      if (p.state === 'knocked out') continue;
      blips.push({ x: p.car.state.x, z: p.car.state.z, colour: chasing ? (this.beat % 0.5 < 0.25 ? '#ff4a72' : '#4fb4ff') : '#7fd8ff', pin: chasing });
    }
    this.beat += dt;
    this.map.draw(x, z, yaw, blips);
    this.lookLeft -= dt;
    if (this.lookLeft > 0) return;
    this.lookLeft = 0.25;
    this.text('street', city.where(run));
  }

  /** How the car is: overall, where it is hurt, and what that is doing. */
  private wear(run: Run): void {
    const { damage } = run;
    const left = condition(run);
    this.text('condition', `${left}%`);
    this.el.state.classList.toggle('bad', left <= 30);
    for (const [area, e] of this.areas) {
      const colour = shade(damage.areas[area]);
      if (this.shown[area] === colour) continue;
      this.shown[area] = colour;
      e.style.fill = colour;
    }
    const { power, pull, gripFront, gripRear } = damage.faults;
    const degrees = Math.abs(pull) * DEG;
    const faults: [number, string][] = [
      [(1 - power) * 2, power <= 0 ? 'Engine dead' : `Engine down ${Math.round((1 - power) * 100)}%`],
      [degrees / 2, `Pulls ${pull > 0 ? 'left' : 'right'}`],
      [(1 - gripFront) * 5, 'Front wheel bent'],
      [(1 - gripRear) * 5, 'Rear wheel bent'],
    ];
    const worst = faults.reduce((a, b) => (b[0] > a[0] ? b : a));
    this.text('fault', worst[0] > 0.14 ? worst[1] : '');
  }

  /** The chase panel: who is near, how close to busted, how close to clear. */
  private heat(run: Run): void {
    const { police } = run;
    if (!police) return;
    const range = run.car.tuning.policeRange;
    const chase = police.state !== 'quiet';
    const near = !chase && police.ahead < range + (run.place instanceof City ? 30 : 70) && !run.over;
    this.el.heat.hidden = !chase && !near;
    this.el.heat.classList.toggle('chase', chase);
    this.el.glare.classList.toggle('on', chase && !run.over);
    if (chase) {
      const { bust, away, distance } = police;
      const filling = bust > 0 && distance < run.car.tuning.bustDistance;
      this.text('heatTitle', filling ? 'Too close!' : away > 0 ? 'Losing them' : police.seen ? 'Chase' : 'Out of sight');
      this.text('heatNote', Number.isFinite(distance) ? `${Math.round(distance)} m` : '');
      this.el.bust.style.transform = `scaleX(${bust.toFixed(3)})`;
      this.el.away.style.transform = `scaleX(${away.toFixed(3)})`;
      this.el.meter.setAttribute('aria-valuenow', String(Math.round(bust * 100)));
      this.el.heat.classList.toggle('hot', filling);
    } else if (near) {
      const inRange = police.ahead < range;
      this.text('heatTitle', inRange ? 'In their sight' : run.place instanceof City ? 'Patrol car near' : 'Patrol car ahead');
      this.text('heatNote', `${Math.round(police.ahead / 5) * 5} m`);
      this.el.heat.classList.remove('hot');
    }
  }
}
