import { combinedSlipForce, gripCurve, type TyreForce } from './tyre';
import { COUPE } from '../cars/coupe';
import type { Chassis } from '../cars/spec';
import { NO_FAULTS, type Faults } from './damage';
import type { Tuning } from './tuning';

const G = 9.81;
const DEG = Math.PI / 180;
const AIR_DENSITY = 1.2;
const IDLE_RPM = 900;
/** Below this speed slip is measured against a floor so it stays well behaved. */
const SLOW = 2.5;

/** What the driver is asking for. Steering is positive to the left. */
export interface CarInput {
  steer: number;
  throttle: number;
  brake: number;
  handbrake: boolean;
}

export const NO_INPUT: CarInput = { steer: 0, throttle: 0, brake: 0, handbrake: false };

/** Slope of the ground as rise per metre along world x and z. */
export interface Slope {
  x: number;
  z: number;
}

const FLAT: Slope = { x: 0, z: 0 };

export interface CarState {
  x: number;
  z: number;
  /** Heading. 0 faces +z and positive turns left. */
  yaw: number;
  /** World velocity. */
  vx: number;
  vz: number;
  yawRate: number;
  /** Rear axle speed, rad/s. */
  wheelSpeed: number;
  /** Smoothed steering request, -1 to 1. */
  steerInput: number;
  /** Actual front wheel angle, rad. */
  steerAngle: number;
  /** Smoothed body-frame acceleration, which drives weight transfer. */
  loadLong: number;
  loadLat: number;
  /** -1 is reverse, 1 and up are forward gears. */
  gear: number;
  shiftTimer: number;
  rpm: number;
}

/** Values worked out during a step, for drawing, sound, scoring and tests. */
export interface CarReadout {
  /** Speed along and across the car, m/s. Lateral is positive to the left. */
  forward: number;
  lateral: number;
  speed: number;
  /** Angle between where the car points and where it goes, rad. */
  drift: number;
  slipFront: number;
  slipRear: number;
  /** Slip over peak slip. Above 1 the tyre is sliding. */
  slideFront: number;
  slideRear: number;
  wheelSpin: number;
  loadFront: number;
  loadRear: number;
  accelLong: number;
  accelLat: number;
  throttle: number;
  braking: boolean;
}

export function newCarState(x = 0, z = 0, yaw = 0): CarState {
  return {
    x,
    z,
    yaw,
    vx: 0,
    vz: 0,
    yawRate: 0,
    wheelSpeed: 0,
    steerInput: 0,
    steerAngle: 0,
    loadLong: 0,
    loadLat: 0,
    gear: 1,
    shiftTimer: 0,
    rpm: IDLE_RPM,
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(lo: number, hi: number, v: number): number {
  const t = clamp((v - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Flat, peaky-at-the-top curve for a small twin-cam engine, 0 to 1. */
function torqueCurve(rpm: number, redline: number): number {
  const t = rpm / redline;
  if (t >= 1) return 0;
  return clamp(0.62 + 1.05 * t - 0.72 * t * t, 0, 1);
}

/**
 * A rear-wheel-drive car seen from above, with one tyre per axle.
 * Everything is in SI units and advanced in fixed steps. Each instance is
 * self-contained, so any number can run at once, each with its own driver.
 */
export class Car {
  readonly tuning: Tuning;
  readonly chassis: Chassis;
  readonly state: CarState;
  /** What damage takes away. Shared with whoever keeps the damage. */
  faults: Readonly<Faults> = NO_FAULTS;
  readonly out: CarReadout = {
    forward: 0,
    lateral: 0,
    speed: 0,
    drift: 0,
    slipFront: 0,
    slipRear: 0,
    slideFront: 0,
    slideRear: 0,
    wheelSpin: 0,
    loadFront: 0,
    loadRear: 0,
    accelLong: 0,
    accelLat: 0,
    throttle: 0,
    braking: false,
  };
  private rear: TyreForce = { long: 0, lat: 0 };

  constructor(tuning: Tuning, state: CarState = newCarState(), chassis: Chassis = COUPE.chassis) {
    this.tuning = tuning;
    this.chassis = chassis;
    this.state = state;
  }

  reset(x: number, z: number, yaw: number): void {
    Object.assign(this.state, newCarState(x, z, yaw));
    this.readMotion();
  }

  step(dt: number, input: CarInput, slope: Slope = FLAT): void {
    const t = this.tuning;
    const s = this.state;
    const o = this.out;
    const sin = Math.sin(s.yaw);
    const cos = Math.cos(s.yaw);
    // Forward is (sin, cos) and left is (cos, -sin) in world x and z.
    const vf = s.vx * sin + s.vz * cos;
    const vl = s.vx * cos - s.vz * sin;

    // Pedals. The brake becomes reverse once the car has stopped.
    let throttle = clamp(input.throttle, 0, 1);
    let brake = clamp(input.brake, 0, 1);
    if (s.gear > 0 && brake > 0.1 && throttle < 0.1 && vf < 0.6 && Math.abs(vl) < 1.5) s.gear = -1;
    else if (s.gear < 0 && throttle > 0.1 && vf > -0.6) s.gear = 1;
    if (s.gear < 0) [throttle, brake] = [brake, throttle];

    this.steer(dt, clamp(input.steer, -1, 1), vf, vl);

    // Weight transfer
    const wheelbase = t.cgToFront + t.cgToRear;
    const weight = t.mass * G;
    const shift = (t.mass * s.loadLong * t.cgHeight) / wheelbase;
    const loadFront = clamp((weight * t.cgToRear) / wheelbase - shift, weight * 0.08, weight * 0.92);
    const loadRear = weight - loadFront;
    const rollLoss = 1 - t.loadSensitivity * Math.min(1, (s.loadLat / G) ** 2);
    const maxFront = loadFront * t.gripFront * rollLoss * this.faults.gripFront;
    const maxRear = loadRear * t.gripRear * rollLoss * this.faults.gripRear;

    // Front axle: free-rolling, steered, braked. Cornering gets what braking leaves.
    const sd = Math.sin(s.steerAngle);
    const cd = Math.cos(s.steerAngle);
    const frontLat = vl + s.yawRate * t.cgToFront;
    const alongWheel = vf * cd + frontLat * sd;
    const acrossWheel = frontLat * cd - vf * sd;
    const slipFront = Math.atan2(-acrossWheel, Math.max(Math.abs(alongWheel), SLOW));
    const slideFront = slipFront / (t.peakSlipFront * DEG);
    const brakeFront = Math.min(brake * t.brakeForce * t.brakeBias, maxFront * 0.86);
    const ff = -brakeFront * clamp(alongWheel / 0.6, -1, 1);
    const budget = Math.sqrt(Math.max(maxFront * maxFront - ff * ff, 0));
    const fl = budget * Math.sign(slideFront) * gripCurve(Math.abs(slideFront), t.falloff);

    // Rear axle: slip in both directions is combined, so wheelspin or a locked
    // wheel spends the grip that would otherwise hold the back in line.
    const rearLat = vl - s.yawRate * t.cgToRear;
    const rollSpeed = Math.max(Math.abs(vf), SLOW);
    const slipLong = (s.wheelSpeed * this.chassis.wheelRadius - vf) / rollSpeed;
    const slipLat = -rearLat / rollSpeed;
    const slideRear = combinedSlipForce(
      slipLong / t.peakSlipRatio,
      slipLat / Math.tan(t.peakSlipRear * DEG),
      maxRear,
      t.falloff,
      this.rear,
    );
    this.driveline(dt, throttle, brake, input.handbrake, vf, slipLong, rollSpeed, maxRear);

    // Sum of forces in the car's frame
    const drag = 0.5 * AIR_DENSITY * t.dragArea * o.speed;
    const roll = t.rollingResistance * weight * clamp(vf / 0.5, -1, 1);
    const forceF = ff * cd - fl * sd + this.rear.long - drag * vf - roll;
    const forceL = ff * sd + fl * cd + this.rear.lat - drag * vl;
    const tyreTorque = t.cgToFront * (ff * sd + fl * cd) - t.cgToRear * this.rear.lat;

    const accF = forceF / t.mass;
    const accL = forceL / t.mass;
    const k = 1 - Math.exp(-dt / Math.max(t.loadLag, 1e-3));
    s.loadLong += (accF - s.loadLong) * k;
    s.loadLat += (accL - s.loadLat) * k;

    const help = this.stability(vf, vl, accF, accL);

    s.vx += (accF * sin + accL * cos - G * slope.x) * dt;
    s.vz += (accF * cos - accL * sin - G * slope.z) * dt;
    s.yawRate += (tyreTorque / t.yawInertia + help) * dt;

    // Held on the brakes at a standstill, the car stays put on a slope.
    if ((input.handbrake || brake > 0.1) && Math.hypot(s.vx, s.vz) < 0.25 && throttle < 0.1) {
      s.vx = 0;
      s.vz = 0;
      s.yawRate = 0;
    }
    s.x += s.vx * dt;
    s.z += s.vz * dt;
    s.yaw += s.yawRate * dt;

    o.slipFront = slipFront;
    o.slideFront = Math.abs(slideFront);
    o.slipRear = Math.atan2(-rearLat, rollSpeed);
    o.slideRear = slideRear;
    o.loadFront = loadFront;
    o.loadRear = loadRear;
    o.accelLong = accF;
    o.accelLat = accL;
    o.throttle = throttle;
    o.braking = brake > 0.05;
    this.readMotion();
  }

  /** Refreshes the motion readouts after the state was changed from outside. */
  readMotion(): void {
    const s = this.state;
    const o = this.out;
    const sin = Math.sin(s.yaw);
    const cos = Math.cos(s.yaw);
    o.forward = s.vx * sin + s.vz * cos;
    o.lateral = s.vx * cos - s.vz * sin;
    o.speed = Math.hypot(s.vx, s.vz);
    o.drift = o.speed > 1.5 ? Math.atan2(o.lateral, o.forward) : 0;
    o.wheelSpin = s.wheelSpeed * this.chassis.wheelRadius - o.forward;
  }

  /**
   * The wheel turns towards the request at a limited rate, so keys behave like
   * hands on a wheel. At speed the request means "this much slip at the front"
   * instead of a raw angle. When the back slides, the help turns the front
   * wheels towards the direction of travel, as caster does on a real car.
   */
  private steer(dt: number, request: number, vf: number, vl: number): void {
    const t = this.tuning;
    const s = this.state;
    const centring = request === 0 || request * s.steerInput < 0;
    const rate = (centring ? t.steerRateOut : t.steerRateIn) * dt;
    s.steerInput += clamp(request - s.steerInput, -rate, rate);

    const lock = t.steerLock * DEG;
    const speed = Math.hypot(vf, vl);
    const wheelbase = t.cgToFront + t.cgToRear;
    // Tightest turn the tyres could hold at this speed, plus room to over-steer.
    const cornerAngle = Math.atan((wheelbase * G * t.gripFront) / Math.max(speed * speed, 1));
    let range = Math.min(lock, cornerAngle + t.steerSlipRange * DEG);

    let help = 0;
    if (vf > 3) {
      const rearSlip = Math.abs(Math.atan2(vl - s.yawRate * t.cgToRear, vf));
      const sliding = smoothstep(t.peakSlipRear * 0.9 * DEG, t.peakSlipRear * 2.2 * DEG, rearSlip);
      const travel = Math.atan2(vl + s.yawRate * t.cgToFront, vf);
      help = travel * t.counterSteerHelp * sliding;
      // With less help, the driver needs more lock to catch the slide alone.
      if (s.steerInput * travel > 0) range += (lock - range) * sliding * (1 - t.counterSteerHelp);
    }
    s.steerAngle = clamp(s.steerInput * range + help + this.faults.pull, -lock, lock);
  }

  /**
   * Driving help, as a yaw acceleration. While the back is sliding it resists
   * the slide angle changing quickly, which gives a keyboard player time to
   * react without choosing the angle for them. Past the spin help angle it
   * pushes back harder, but enough yaw speed still gets through to a spin.
   */
  private stability(vf: number, vl: number, accF: number, accL: number): number {
    const t = this.tuning;
    const s = this.state;
    const speed = Math.hypot(vf, vl);
    if (vf < 2 || speed < 4) return 0;
    const drift = Math.atan2(vl, vf);
    const angle = Math.abs(drift);
    const sliding = smoothstep(t.peakSlipRear * DEG, t.peakSlipRear * 2 * DEG, angle);
    // How fast the direction of travel is turning. The rest of the yaw rate is
    // the slide angle opening (positive when it grows) or closing.
    const pathRate = (accL * vf - accF * vl) / (speed * speed);
    const opening = (s.yawRate - pathRate) * -Math.sign(drift);
    let help = t.slideSteadiness * opening * sliding;
    const beyond = angle - t.spinHelpAngle * DEG;
    if (beyond > 0 && opening > 0) help += t.spinHelp * opening * Math.min(1, beyond / (12 * DEG));
    return help * Math.sign(drift);
  }

  private driveline(
    dt: number,
    throttle: number,
    brake: number,
    handbrake: boolean,
    vf: number,
    slipLong: number,
    rollSpeed: number,
    maxRear: number,
  ): void {
    const t = this.tuning;
    const s = this.state;
    const { gears, wheelRadius } = this.chassis;
    this.pickGear(dt, vf);

    const reverse = s.gear < 0;
    const ratio = (reverse ? -gears[0] : gears[s.gear - 1]) * t.finalDrive;
    const wheelRpm = Math.abs(s.wheelSpeed * ratio) * (30 / Math.PI);
    // The clutch slips at low speed, so the engine can sit above wheel speed.
    const { power } = this.faults;
    const idle = power > 0 ? IDLE_RPM : 0;
    const target = Math.max(wheelRpm, idle + throttle * 2600);
    const free = handbrake || s.shiftTimer > 0;
    const rpmGoal = power <= 0 ? 0 : free ? Math.max(IDLE_RPM, IDLE_RPM + throttle * (t.redline - IDLE_RPM) * 0.9) : target;
    s.rpm += (Math.min(rpmGoal, t.redline) - s.rpm) * (1 - Math.exp(-dt * (free ? 6 : 28)));

    let torque = 0;
    let inertia = 1.6;
    if (!free) {
      const drive = throttle * power * t.engineTorque * torqueCurve(target, t.redline);
      const overrun = (1 - throttle) * t.engineBraking * clamp((wheelRpm - IDLE_RPM) / 4000, 0, 1.3);
      torque = drive * ratio * 0.9 - overrun * Math.abs(ratio) * Math.sign(s.wheelSpeed);
      inertia += 0.09 * ratio * ratio;
    }

    // Semi-implicit: the tyre is a very stiff spring on a light wheel, and
    // including its stiffness keeps the step stable at any speed.
    const stiffness =
      Math.abs(slipLong) > 1e-5
        ? Math.abs(this.rear.long / slipLong) / rollSpeed
        : (maxRear * 2) / (t.peakSlipRatio * rollSpeed);
    const effective = inertia + dt * wheelRadius * wheelRadius * stiffness;
    s.wheelSpeed += (dt * (torque - this.rear.long * wheelRadius)) / effective;

    const foot = Math.min(
      brake * t.brakeForce * (1 - t.brakeBias) * wheelRadius,
      maxRear * 0.8 * wheelRadius,
    );
    const stop = ((foot + (handbrake ? t.handbrakeTorque : 0)) * dt) / effective;
    s.wheelSpeed -= clamp(s.wheelSpeed, -stop, stop);
  }

  private pickGear(dt: number, vf: number): void {
    const s = this.state;
    const t = this.tuning;
    const { gears, wheelRadius } = this.chassis;
    s.shiftTimer = Math.max(0, s.shiftTimer - dt);
    if (s.gear < 0 || s.shiftTimer > 0) return;
    // Road speed decides, not wheel speed, so wheelspin does not cause upshifts,
    // and the box holds its gear while the car is sideways.
    const toRpm = (gear: number): number =>
      ((Math.abs(vf) / wheelRadius) * gears[gear - 1] * t.finalDrive * 30) / Math.PI;
    const sideways = Math.abs(this.out.drift) > 14 * DEG && this.out.speed > 5;
    const up = sideways ? 0.97 : 0.9;
    if (s.gear < gears.length && toRpm(s.gear) > t.redline * up) {
      s.gear++;
      s.shiftTimer = 0.14;
    } else if (s.gear > 1 && toRpm(s.gear - 1) < t.redline * (sideways ? 0.66 : 0.72)) {
      s.gear--;
      s.shiftTimer = 0.1;
    }
  }
}
