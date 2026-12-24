import { CARS } from '../cars';
import type { Area } from '../sim/damage';
import type { Run } from '../sim/run';
import { defaultTuning } from '../sim/tuning';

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
  ['C', 'Change car, when paused or finished'],
  ['T', 'Tuning panel'],
  ['M', 'Sound on or off'],
];

export type Card = 'title' | 'paused' | 'finish' | 'busted' | 'wrecked' | null;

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
  private toastLeft = 0;
  private card: Card = null;
  private readonly areas: [Area, SVGElement][] = [];
  private shown: Record<string, string> = {};

  /** `act` gets a car's number when one is clicked, or a command. */
  constructor(root: HTMLElement, act: (what: number | 'any') => void) {
    this.root = root;
    root.innerHTML = `
      <div class="score"><small>Score</small><b data-id="total">0</b></div>
      <div class="run">
        <b data-id="time">0:00.00</b>
        <div class="pass"><i data-id="progress"></i><u data-id="mark"></u></div>
        <small data-id="rival"></small>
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
    this.el.card.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b) return;
      b.blur();
      act(b.dataset.car === undefined ? 'any' : Number(b.dataset.car));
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

  show(card: Card, run: Run, bestRun = 0, picked = 0): void {
    if (card === this.card && card !== 'title') return;
    this.card = card;
    const e = this.el.card;
    e.hidden = card === null;
    e.classList.toggle('title', card === 'title');
    this.root.classList.toggle('covered', card !== null);
    if (card === null) return;
    const keys = `<dl>${KEYS.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
      <p class="pad">Gamepad: left stick steers, right trigger accelerates, left trigger brakes, A or right bumper is the handbrake, Y puts you back on the road.</p>`;
    if (card === 'title') {
      e.innerHTML = `<h1><span>峠</span>Touge Drift</h1>
        <p class="lead">Race a rival down the pass and link the drifts. Slide past a patrol car and it comes after you. Every knock hurts the car.</p>
        <div class="cars" role="group" aria-label="Choose your car">${CARS.map((c, i) => {
          const t = defaultTuning(c.tuning);
          return `<button type="button" data-car="${i}" aria-pressed="${i === picked}"><b>${c.name}</b>
            <span>${number.format(t.mass)} kg, ${t.engineTorque} Nm</span><em>${c.blurb ?? ''}</em></button>`;
        }).join('')}</div>
        <p class="hint">A and D or ← and → to choose. The rival takes the other one.</p>
        <button type="button" class="go">Press W or ↑ to set off</button>
        ${keys}`;
    } else if (card === 'paused') {
      e.innerHTML = `<h2>Paused</h2>${keys}<p class="go">Press P to carry on, C to change car</p>`;
    } else if (card === 'busted') {
      e.innerHTML = `<h2 class="bust">Busted</h2>
        <p class="lead">The patrol stayed on your bumper too long. A busted run does not count towards your best score.</p>
        <div class="result"><div><small>Score</small><b>${number.format(run.score.total)}</b></div>
        <div><small>Got as far as</small><b>${Math.round(Math.max(0, (run.s - run.track.startS) / (run.track.finishS - run.track.startS)) * 100)}%</b></div>
        <div><small>Time</small><b>${time(run.time)}</b></div></div>
        <p class="go">Press R to go again, C to change car</p>`;
    } else if (card === 'wrecked') {
      e.innerHTML = `<h2 class="bust">Wrecked</h2>
        <p class="lead">The car has taken all it can. The next run starts with a repaired one. A wrecked run does not count towards your best score.</p>
        <div class="result"><div><small>Score</small><b>${number.format(run.score.total)}</b></div>
        <div><small>Got as far as</small><b>${Math.round(Math.max(0, (run.s - run.track.startS) / (run.track.finishS - run.track.startS)) * 100)}%</b></div>
        <div><small>Time</small><b>${time(run.time)}</b></div></div>
        <p class="go">Press R to go again, C to change car</p>`;
    } else {
      const best = run.score.total >= bestRun && run.score.total > 0;
      e.innerHTML = `<h2>Bottom of the pass</h2>
        <div class="result"><div><small>Score</small><b>${number.format(run.score.total)}</b></div>
        <div><small>Best drift</small><b>${number.format(run.score.best)}</b></div>
        <div><small>Time</small><b>${time(run.time)}</b></div>
        <div><small>Condition</small><b>${condition(run)}%</b></div></div>
        <p class="lead">${best ? 'Your best score so far.' : `Your best score is ${number.format(bestRun)}.`}</p>
        <p class="go">Press R to go again, C to change car</p>`;
    }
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
    const done = (run.s - run.track.startS) / (run.track.finishS - run.track.startS);
    this.el.progress.style.transform = `scaleX(${Math.min(1, Math.max(0, done)).toFixed(4)})`;

    const { rival } = run;
    this.el.mark.hidden = !rival;
    if (rival) {
      const there = (rival.s - run.track.startS) / (run.track.finishS - run.track.startS);
      this.el.mark.style.left = `${(Math.min(1, Math.max(0, there)) * 100).toFixed(2)}%`;
      const gap = Math.round(rival.gap);
      const where = Math.abs(gap) < 4 ? 'alongside' : `${Math.abs(gap)} m ${gap > 0 ? 'ahead' : 'behind'}`;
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
    const near = !chase && police.ahead < range + 70 && !run.over;
    this.el.heat.hidden = !chase && !near;
    this.el.heat.classList.toggle('chase', chase);
    this.el.glare.classList.toggle('on', chase && !run.over);
    if (chase) {
      const { bust, away, distance } = police;
      const filling = bust > 0 && distance < run.car.tuning.bustDistance;
      this.text('heatTitle', filling ? 'Too close!' : away > 0 ? 'Losing them' : 'Chase');
      this.text('heatNote', Number.isFinite(distance) ? `${Math.round(distance)} m` : '');
      this.el.bust.style.transform = `scaleX(${bust.toFixed(3)})`;
      this.el.away.style.transform = `scaleX(${away.toFixed(3)})`;
      this.el.meter.setAttribute('aria-valuenow', String(Math.round(bust * 100)));
      this.el.heat.classList.toggle('hot', filling);
    } else if (near) {
      const inRange = police.ahead < range;
      this.text('heatTitle', inRange ? 'In their sight' : 'Patrol car ahead');
      this.text('heatNote', `${Math.round(police.ahead / 5) * 5} m`);
      this.el.heat.classList.remove('hot');
    }
  }
}
