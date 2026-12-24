import { TUNING_KEYS, TUNING_TABLE, type Tuning, type TuningKey } from '../sim/tuning';

const STORE = 'touge-drift.tuning';

/** Reads saved slider values, ignoring anything missing or out of range. */
export function loadTuning(tuning: Tuning): Tuning {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) ?? '{}') as Partial<Tuning>;
    for (const k of TUNING_KEYS) {
      const v = saved[k];
      const [, lo, hi] = TUNING_TABLE[k];
      if (typeof v === 'number' && v >= lo && v <= hi) tuning[k] = v;
    }
  } catch {
    // Unreadable storage simply means the defaults are used.
  }
  return tuning;
}

/** Live sliders for every tuning value, with telemetry underneath. */
export class TuningPanel {
  private readonly root = document.createElement('aside');
  private readonly telemetry = document.createElement('pre');
  private readonly rows = new Map<TuningKey, { input: HTMLInputElement; output: HTMLOutputElement; row: HTMLElement }>();
  private readonly tuning: Tuning;
  private readonly defaults: Tuning;

  constructor(parent: HTMLElement, tuning: Tuning, defaults: Tuning) {
    this.tuning = tuning;
    this.defaults = defaults;
    this.root.className = 'tuning';
    this.root.hidden = true;
    this.root.setAttribute('aria-label', 'Tuning');
    this.root.innerHTML = '<header><b>Tuning</b><span>Changes apply straight away and are kept in this browser.</span></header>';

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
      Object.assign(tuning, defaults);
      this.sync();
      this.save();
    });
    button('Copy values', (b) => {
      const changed = Object.fromEntries(TUNING_KEYS.filter((k) => tuning[k] !== defaults[k]).map((k) => [k, tuning[k]]));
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
      row.title = `Default ${defaults[k]}`;
      const text = document.createElement('span');
      text.textContent = label;
      const output = document.createElement('output');
      const input = document.createElement('input');
      Object.assign(input, { type: 'range', min: String(lo), max: String(hi), step: String(step) });
      input.addEventListener('input', () => {
        tuning[k] = Number(input.value);
        this.sync(k);
        this.save();
      });
      // Hand the arrow keys back to the car once a slider is let go.
      input.addEventListener('pointerup', () => input.blur());
      row.append(text, output, input);
      box.append(row);
      this.rows.set(k, { input, output, row });
    }
    this.sync();
    parent.append(this.root);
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
      r.output.textContent = String(Number(v.toFixed(3)));
      r.row.classList.toggle('changed', v !== this.defaults[k]);
    }
  }

  private save(): void {
    try {
      localStorage.setItem(STORE, JSON.stringify(this.tuning));
    } catch {
      // Private windows may refuse storage; the values still apply.
    }
  }
}
