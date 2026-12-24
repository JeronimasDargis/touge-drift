import { CARS } from '../cars';
import type { CarSpec } from '../cars/spec';
import { TUNING_KEYS, TUNING_TABLE, defaultTuning, type Tuning, type TuningKey } from '../sim/tuning';

const STORE = 'touge-drift.tuning';
/** Groups about the game rather than the car, kept once for every car. */
const SHARED = ['Contact', 'Damage', 'Rival', 'Police', 'Camera'];

const shared = (k: TuningKey): boolean => SHARED.includes(TUNING_TABLE[k][4]);
/** The first car keeps the original name, along with the shared values. */
const storeFor = (id: string): string => (id === CARS[0].id ? STORE : `${STORE}.${id}`);

function read(store: string): Partial<Tuning> {
  try {
    return JSON.parse(localStorage.getItem(store) ?? '{}') as Partial<Tuning>;
  } catch {
    // Unreadable storage simply means the defaults are used.
    return {};
  }
}

/** Reads a car's saved slider values, ignoring anything missing or out of range. */
export function loadTuning(tuning: Tuning, id: string): Tuning {
  const everyone = read(STORE);
  const own = read(storeFor(id));
  for (const k of TUNING_KEYS) {
    const v = (shared(k) ? everyone : own)[k];
    const [, lo, hi] = TUNING_TABLE[k];
    if (typeof v === 'number' && v >= lo && v <= hi) tuning[k] = v;
  }
  return tuning;
}

/** Live sliders for every tuning value, with telemetry underneath. */
export class TuningPanel {
  private readonly root = document.createElement('aside');
  private readonly telemetry = document.createElement('pre');
  private readonly rows = new Map<TuningKey, { input: HTMLInputElement; output: HTMLOutputElement; row: HTMLElement }>();
  private readonly title = document.createElement('b');
  private tuning: Tuning = defaultTuning();
  private defaults: Tuning = defaultTuning();
  private id = CARS[0].id;

  constructor(parent: HTMLElement) {
    this.root.className = 'tuning';
    this.root.hidden = true;
    this.root.setAttribute('aria-label', 'Tuning');
    this.root.innerHTML = '<header><span>Changes apply straight away and are kept in this browser.</span></header>';

    this.root.querySelector('header')!.prepend(this.title);

    const buttons = document.createElement('div');
    buttons.className = 'buttons';
    const button = (label: string, act: (b: HTMLButtonElement) => void): void => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.addEventListener('click', () => {
        act(b);
        b.blur();
      });
      buttons.append(b);
    };
    button('Back to defaults', () => {
      Object.assign(this.tuning, this.defaults);
      this.sync();
      this.save();
    });
    button('Copy values', (b) => {
      const changed = this.changes(() => true);
      navigator.clipboard.writeText(JSON.stringify(changed, null, 2)).then(
        () => (b.textContent = 'Copied'),
        () => (b.textContent = 'Could not copy'),
      );
      setTimeout(() => (b.textContent = 'Copy values'), 1200);
    });
    this.telemetry.className = 'telemetry';
    this.root.append(buttons, this.telemetry);

    let group = '';
    let box: HTMLElement = this.root;
    for (const k of TUNING_KEYS) {
      const [, lo, hi, step, name, label] = TUNING_TABLE[k];
      if (name !== group) {
        group = name;
        const d = document.createElement('details');
        d.open = ['Tyres', 'Engine', 'Steering'].includes(name);
        d.innerHTML = `<summary>${name}</summary>`;
        this.root.append(d);
        box = d;
      }
      const row = document.createElement('label');
      const text = document.createElement('span');
      text.textContent = label;
      const output = document.createElement('output');
      const input = document.createElement('input');
      Object.assign(input, { type: 'range', min: String(lo), max: String(hi), step: String(step) });
      input.addEventListener('input', () => {
        this.tuning[k] = Number(input.value);
        this.sync(k);
        this.save();
      });
      // Hand the arrow keys back to the car once a slider is let go.
      input.addEventListener('pointerup', () => input.blur());
      row.append(text, output, input);
      box.append(row);
      this.rows.set(k, { input, output, row });
    }
    parent.append(this.root);
  }

  /** Points the sliders at a car's values. */
  bind(spec: CarSpec, tuning: Tuning): void {
    this.id = spec.id;
    this.tuning = tuning;
    this.defaults = defaultTuning(spec.tuning);
    this.title.textContent = `Tuning: ${spec.name}`;
    this.sync();
  }

  private changes(keep: (k: TuningKey) => boolean): Partial<Tuning> {
    const { tuning, defaults } = this;
    return Object.fromEntries(TUNING_KEYS.filter((k) => keep(k) && tuning[k] !== defaults[k]).map((k) => [k, tuning[k]]));
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  toggle(): void {
    this.root.hidden = !this.root.hidden;
  }

  show(text: string): void {
    this.telemetry.textContent = text;
  }

  private sync(only?: TuningKey): void {
    for (const [k, r] of this.rows) {
      if (only && only !== k) continue;
      const v = this.tuning[k];
      r.input.value = String(v);
      r.row.title = `Default ${this.defaults[k]}`;
      r.output.textContent = String(Number(v.toFixed(3)));
      r.row.classList.toggle('changed', v !== this.defaults[k]);
    }
  }

  private save(): void {
    try {
      const own = this.changes((k) => !shared(k));
      const everyone = this.changes(shared);
      const store = storeFor(this.id);
      if (store !== STORE) {
        localStorage.setItem(store, JSON.stringify(own));
        const first = Object.entries(read(STORE)).filter(([k]) => k in TUNING_TABLE && !shared(k as TuningKey));
        localStorage.setItem(STORE, JSON.stringify({ ...Object.fromEntries(first), ...everyone }));
      } else localStorage.setItem(STORE, JSON.stringify({ ...own, ...everyone }));
    } catch {
      // Private windows may refuse storage; the values still apply.
    }
  }
}
