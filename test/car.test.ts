import { describe, expect, it } from 'vitest';
import { Car, NO_INPUT, newCarState, type CarInput } from '../src/sim/car';
import { FIXED_DT, FixedStepper } from '../src/sim/stepper';
import { COUPE } from '../src/cars/coupe';
import { defaultTuning, type Tuning } from '../src/sim/tuning';
import { combinedSlipForce, gripCurve } from '../src/sim/tyre';

const DEG = Math.PI / 180;

function rolling(speed: number, tuning: Partial<Tuning> = {}): Car {
  const car = new Car(
    { ...defaultTuning(), ...tuning },
    { ...newCarState(), vz: speed, wheelSpeed: speed / COUPE.chassis.wheelRadius, gear: 2 },
  );
  car.readMotion();
  return car;
}

function drive(car: Car, seconds: number, input: (t: number, car: Car) => Partial<CarInput>): void {
  const steps = Math.round(seconds / FIXED_DT);
  for (let i = 0; i < steps; i++) {
    car.step(FIXED_DT, { ...NO_INPUT, ...input(i * FIXED_DT, car) });
  }
}

/** Slide angle in degrees, positive when the nose points into a left turn. */
const angle = (car: Car): number => -car.out.drift / DEG;

describe('tyres', () => {
  it('peak at the peak slip and lose grip beyond it', () => {
    expect(gripCurve(1, 1.33)).toBeCloseTo(1, 6);
    expect(gripCurve(0.5, 1.33)).toBeLessThan(1);
    expect(gripCurve(3, 1.33)).toBeLessThan(0.97);
    expect(gripCurve(20, 1.33)).toBeLessThan(gripCurve(3, 1.33));
    expect(gripCurve(20, 1.33)).toBeGreaterThan(0.6);
  });

  it('share one grip limit between driving and cornering', () => {
    const only = { long: 0, lat: 0 };
    const both = { long: 0, lat: 0 };
    combinedSlipForce(0, 1, 5000, 1.33, only);
    combinedSlipForce(3, 1, 5000, 1.33, both);
    expect(both.lat).toBeLessThan(only.lat * 0.5);
    expect(Math.hypot(both.long, both.lat)).toBeLessThanOrEqual(5000);
  });
});

describe('car', () => {
  it('goes straight without steering', () => {
    const car = new Car(defaultTuning());
    drive(car, 8, () => ({ throttle: 1 }));
    expect(car.out.speed).toBeGreaterThan(25);
    expect(Math.abs(car.state.x)).toBeLessThan(1e-6);
    expect(Math.abs(car.state.yaw)).toBeLessThan(1e-6);
  });

  it('turns towards the steering, equally in both directions', () => {
    const left = rolling(14);
    const right = rolling(14);
    drive(left, 1.5, () => ({ steer: 1, throttle: 0.3 }));
    drive(right, 1.5, () => ({ steer: -1, throttle: 0.3 }));
    expect(left.state.yaw).toBeGreaterThan(0.5);
    expect(right.state.yaw).toBeCloseTo(-left.state.yaw, 9);
  });

  it('stops under braking, then reverses on the same pedal', () => {
    const car = rolling(25);
    drive(car, 3, () => ({ brake: 1 }));
    expect(car.out.forward).toBeLessThan(1);
    drive(car, 2, () => ({ brake: 1 }));
    expect(car.out.forward).toBeLessThan(-2);
    expect(car.state.gear).toBe(-1);
    drive(car, 3, () => ({ throttle: 1 }));
    expect(car.out.forward).toBeGreaterThan(3);
  });

  it('moves weight forward under braking and back under power', () => {
    const car = rolling(20);
    const still = (car.tuning.mass * 9.81 * car.tuning.cgToRear) / (car.tuning.cgToFront + car.tuning.cgToRear);
    drive(car, 0.5, () => ({ brake: 1 }));
    expect(car.out.loadFront).toBeGreaterThan(still * 1.15);
    drive(car, 1, () => ({ throttle: 1 }));
    expect(car.out.loadFront).toBeLessThan(still);
  });

  it('stays put on a slope when held on the handbrake', () => {
    const car = new Car(defaultTuning());
    for (let i = 0; i < 600; i++) car.step(FIXED_DT, { ...NO_INPUT, handbrake: true }, { x: 0, z: -0.08 });
    expect(Math.hypot(car.state.x, car.state.z)).toBeLessThan(0.05);
  });
});

describe('drifting', () => {
  it('builds a slide from a handbrake turn, where steering alone grips', () => {
    const grip = rolling(17);
    const pull = rolling(17);
    drive(grip, 1, () => ({ steer: 1, throttle: 0.3 }));
    drive(pull, 1, (t) => ({ steer: 1, throttle: 0.3, handbrake: t > 0.25 && t < 0.55 }));
    expect(Math.abs(angle(grip))).toBeLessThan(8);
    expect(angle(pull)).toBeGreaterThan(25);
  });

  it('slides further the longer the handbrake is held', () => {
    const peak = (hold: number): number => {
      const car = rolling(19);
      let most = 0;
      drive(car, 2.5, (t, c) => {
        most = Math.max(most, angle(c));
        const pulling = t > 0.2 && t < 0.2 + hold;
        return { steer: t < 0.2 + hold ? 1 : 0, handbrake: pulling, throttle: t > 0.2 + hold ? 1 : 0 };
      });
      return most;
    };
    expect(peak(0.15)).toBeLessThan(30);
    expect(peak(0.4)).toBeGreaterThan(peak(0.15) + 10);
    expect(peak(0.6)).toBeGreaterThan(peak(0.4));
    expect(peak(0.6)).toBeLessThan(65);
  });

  it('starts a slide with power alone', () => {
    const car = rolling(13);
    drive(car, 2, (t) => ({ steer: 1, throttle: t > 0.4 ? 1 : 0.2 }));
    expect(angle(car)).toBeGreaterThan(20);
  });

  it('starts a slide by lifting off mid-corner', () => {
    const steady = rolling(24);
    const lift = rolling(24);
    drive(steady, 3, () => ({ steer: 1, throttle: 0.6 }));
    drive(lift, 3, (t) => ({ steer: 1, throttle: t < 1.2 ? 0.6 : 0 }));
    expect(Math.abs(angle(steady))).toBeLessThan(10);
    expect(angle(lift)).toBeGreaterThan(18);
  });

  it('starts a slide by flicking the car the other way first', () => {
    const flick = rolling(22);
    let peak = 0;
    drive(flick, 2.5, (t, car) => {
      peak = Math.max(peak, angle(car));
      return { steer: t < 0.45 ? -1 : 1, throttle: t < 0.45 ? 0.5 : t < 0.8 ? 0 : 1 };
    });
    expect(peak).toBeGreaterThan(15);
  });

  it('holds a drift with countersteer and throttle, with all driving help off', () => {
    const car = rolling(16, { counterSteerHelp: 0, slideSteadiness: 0, spinHelp: 0 });
    let last = 0;
    let low = Infinity;
    let high = -Infinity;
    let countered = 0;
    drive(car, 9, (t, c) => {
      const now = angle(c);
      const opening = (now - last) / FIXED_DT;
      last = now;
      if (t < 0.4) return { steer: 1, handbrake: t > 0.25 };
      if (t > 3) {
        low = Math.min(low, now);
        high = Math.max(high, now);
        // Front wheels pointing right during a left-hand slide.
        if (c.state.steerAngle < 0) countered += FIXED_DT;
      }
      return { steer: 0.05 * (42 - now) - 0.015 * opening - 0.45, throttle: 1 };
    });
    expect(low).toBeGreaterThan(20);
    expect(high).toBeLessThan(50);
    expect(car.out.speed).toBeGreaterThan(9);
    expect(countered).toBeGreaterThan(3);
  });

  it('holds a drift on keys alone with the default help', () => {
    const car = rolling(13);
    drive(car, 6, (t) => ({ steer: 1, throttle: t > 0.4 ? 1 : 0.2 }));
    expect(angle(car)).toBeGreaterThan(20);
    expect(angle(car)).toBeLessThan(55);
    expect(car.out.speed).toBeGreaterThan(10);
  });

  it('recovers when the driver countersteers', () => {
    const car = rolling(17);
    let peak = 0;
    let crossed = false;
    drive(car, 2, (t, c) => {
      peak = Math.max(peak, angle(c));
      if (t > 1 && Math.abs(angle(c)) < 5) crossed = true;
      return { steer: t < 0.7 ? 1 : -1, handbrake: t > 0.25 && t < 0.55, throttle: t > 0.6 ? 0.7 : 0 };
    });
    expect(peak).toBeGreaterThan(25);
    expect(crossed).toBe(true);
  });

  it('spins when overdone', () => {
    const car = rolling(19);
    let peak = 0;
    drive(car, 4, (t, c) => {
      if (c.out.speed > 2) peak = Math.max(peak, Math.abs(angle(c)));
      return { steer: 1, handbrake: t > 0.2 && t < 1.8, throttle: t > 1.8 ? 1 : 0 };
    });
    expect(peak).toBeGreaterThan(90);
  });
});

describe('robustness', () => {
  it('never produces NaN or runaway values under random input', () => {
    let seed = 7;
    const random = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let trial = 0; trial < 30; trial++) {
      const car = rolling(random() * 45);
      let input: CarInput = NO_INPUT;
      for (let i = 0; i < 2400; i++) {
        if (i % 20 === 0) {
          input = {
            steer: random() * 2 - 1,
            throttle: random() > 0.4 ? random() : 0,
            brake: random() > 0.7 ? random() : 0,
            handbrake: random() > 0.8,
          };
        }
        car.step(FIXED_DT, input, { x: random() * 0.2 - 0.1, z: random() * 0.2 - 0.1 });
      }
      for (const v of Object.values(car.state)) expect(Number.isFinite(v)).toBe(true);
      expect(car.out.speed).toBeLessThan(90);
      expect(Math.abs(car.state.yawRate)).toBeLessThan(15);
    }
  });

  it('keeps several cars fully independent', () => {
    const plan = (t: number): Partial<CarInput> => ({ steer: 1, throttle: 0.8, handbrake: t > 0.3 && t < 0.6 });
    const alone = rolling(17);
    drive(alone, 3, plan);
    const first = rolling(17);
    const second = rolling(25, { mass: 1300 });
    for (let i = 0; i < 3 / FIXED_DT; i++) {
      first.step(FIXED_DT, { ...NO_INPUT, ...plan(i * FIXED_DT) });
      second.step(FIXED_DT, { ...NO_INPUT, steer: -1, brake: 0.4 });
    }
    expect(first.state).toEqual(alone.state);
  });

  it('gives the same drive at any frame rate', () => {
    // Inputs are a function of simulated time, so only the frame slicing differs.
    const plan = (t: number): CarInput => ({
      steer: t < 1 ? 0 : t < 3 ? 1 : -0.6,
      throttle: t > 1.2 && t < 1.6 ? 0 : 1,
      brake: 0,
      handbrake: t > 1.2 && t < 1.5,
    });
    const play = (frames: (i: number) => number): number[] => {
      const car = rolling(16);
      const stepper = new FixedStepper();
      const total = 5 / FIXED_DT;
      for (let i = 0; stepper.steps < total; i++) {
        stepper.advance(frames(i), (dt) => {
          if (stepper.steps < total) car.step(dt, plan(stepper.steps * dt));
        });
      }
      const s = car.state;
      return [s.x, s.z, s.yaw, s.vx, s.vz, s.yawRate];
    };
    const at60 = play(() => 1 / 60);
    for (const frames of [() => 1 / 30, () => 1 / 144, () => 1 / 240, (i: number) => 0.004 + (i % 7) * 0.006]) {
      expect(play(frames)).toEqual(at60);
    }
  });
});
