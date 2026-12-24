export const FIXED_DT = 1 / 120;

/**
 * Turns uneven frame times into whole fixed steps, so the simulation gives the
 * same answer at any frame rate. `alpha` is how far the display is between the
 * previous and current step, for smooth drawing.
 */
export class FixedStepper {
  readonly dt: number;
  readonly maxFrame: number;
  alpha = 0;
  steps = 0;
  private bank = 0;

  constructor(dt = FIXED_DT, maxFrame = 0.1) {
    this.dt = dt;
    this.maxFrame = maxFrame;
  }

  advance(frameTime: number, step: (dt: number) => void): void {
    this.bank += Math.min(Math.max(frameTime, 0), this.maxFrame);
    // The tiny allowance stops rounding from pushing a due step to the next frame.
    while (this.bank >= this.dt - 1e-9) {
      step(this.dt);
      this.steps++;
      this.bank -= this.dt;
    }
    this.alpha = Math.min(Math.max(this.bank / this.dt, 0), 1);
  }
}
