const DEG = Math.PI / 180;

export const DRIFT_START = 12 * DEG;
const DRIFT_KEEP = 8 * DEG;
const SPUN = 100 * DEG;
const MIN_SPEED = 6;
/** Time allowed between two slides for them to count as linked, s. */
const LINK_TIME = 1.1;
const MAX_MULTIPLIER = 8;

export type ScoreEvent =
  | { kind: 'link'; multiplier: number }
  | { kind: 'banked'; points: number }
  | { kind: 'lost'; points: number; reason: 'rail' | 'spin' | 'busted' | 'wrecked' };

/**
 * Points for angle times speed. Swinging into the opposite direction raises
 * the multiplier. The running drift is banked when it ends cleanly and lost on
 * a spin or a hard hit.
 */
export class DriftScore {
  total = 0;
  best = 0;
  /** Points in the drift under way, before the multiplier. */
  running = 0;
  multiplier = 1;
  drifting = false;
  peakAngle = 0;
  private side = 0;
  private gap = 0;

  reset(): void {
    this.total = 0;
    this.best = 0;
    this.drop();
  }

  private drop(): void {
    this.running = 0;
    this.multiplier = 1;
    this.drifting = false;
    this.side = 0;
    this.gap = 0;
  }

  lose(reason: 'rail' | 'spin' | 'busted' | 'wrecked'): ScoreEvent | null {
    const points = Math.round(this.running * this.multiplier);
    this.drop();
    return points > 0 ? { kind: 'lost', points, reason } : null;
  }

  bank(): ScoreEvent | null {
    const points = Math.round(this.running * this.multiplier);
    this.drop();
    if (points <= 0) return null;
    this.total += points;
    this.best = Math.max(this.best, points);
    return { kind: 'banked', points };
  }

  step(dt: number, drift: number, speed: number): ScoreEvent | null {
    const angle = Math.abs(drift);
    if (angle > SPUN && speed > 2) return this.lose('spin');

    this.drifting = speed > MIN_SPEED && angle > (this.drifting ? DRIFT_KEEP : DRIFT_START);
    if (this.drifting) {
      const side = Math.sign(drift);
      let event: ScoreEvent | null = null;
      if (this.running === 0) this.peakAngle = 0;
      if (this.side !== 0 && side !== this.side && this.multiplier < MAX_MULTIPLIER) {
        this.multiplier++;
        event = { kind: 'link', multiplier: this.multiplier };
      }
      this.side = side;
      this.gap = 0;
      this.peakAngle = Math.max(this.peakAngle, angle);
      this.running += Math.min(angle / DEG, 65) * speed * dt * 0.5;
      return event;
    }
    if (this.running > 0) {
      this.gap += dt;
      if (this.gap > LINK_TIME) return this.bank();
    }
    return null;
  }
}
