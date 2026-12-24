/**
 * Every number that shapes how the car drives lives here.
 *
 * Each entry is [default, min, max, step, group, label]. The debug panel (T in
 * game) builds its sliders from the same table, so adding a value here is all
 * it takes to make it adjustable live.
 *
 * Units are SI unless the label says otherwise. Slip angles are in degrees.
 */
type Entry = readonly [number, number, number, number, string, string];

export const TUNING_TABLE = {
  // Chassis
  mass: [1000, 700, 1600, 10, 'Chassis', 'Mass (kg)'],
  yawInertia: [1500, 700, 3000, 20, 'Chassis', 'Yaw inertia (kg m²)'],
  cgToFront: [1.16, 0.9, 1.5, 0.01, 'Chassis', 'Centre of mass to front axle (m)'],
  cgToRear: [1.24, 0.9, 1.5, 0.01, 'Chassis', 'Centre of mass to rear axle (m)'],
  cgHeight: [0.5, 0.2, 0.9, 0.01, 'Chassis', 'Centre of mass height (m)'],
  loadLag: [0.11, 0.02, 0.4, 0.01, 'Chassis', 'Weight transfer lag (s)'],

  // Tyres
  gripFront: [1.4, 0.6, 2, 0.01, 'Tyres', 'Front grip'],
  gripRear: [1.5, 0.6, 2, 0.01, 'Tyres', 'Rear grip'],
  peakSlipFront: [8.5, 3, 20, 0.25, 'Tyres', 'Front peak slip angle (°)'],
  peakSlipRear: [8, 3, 20, 0.25, 'Tyres', 'Rear peak slip angle (°)'],
  peakSlipRatio: [0.17, 0.05, 0.4, 0.01, 'Tyres', 'Rear peak slip ratio'],
  falloff: [1.33, 1.05, 1.8, 0.01, 'Tyres', 'Grip lost past the peak'],
  loadSensitivity: [0.12, 0, 0.4, 0.01, 'Tyres', 'Grip lost to body roll'],

  // Engine and gearbox
  engineTorque: [275, 80, 500, 5, 'Engine', 'Peak torque (Nm)'],
  engineBraking: [62, 0, 160, 2, 'Engine', 'Engine braking (Nm)'],
  finalDrive: [4.5, 3, 6, 0.05, 'Engine', 'Final drive ratio'],
  redline: [7800, 5000, 10000, 100, 'Engine', 'Rev limit (rpm)'],

  // Brakes
  brakeForce: [11500, 3000, 20000, 250, 'Brakes', 'Brake force (N)'],
  brakeBias: [0.64, 0.4, 0.9, 0.01, 'Brakes', 'Brake share at the front'],
  handbrakeTorque: [3600, 500, 6000, 100, 'Brakes', 'Handbrake torque (Nm)'],

  // Steering and help
  steerLock: [42, 20, 60, 1, 'Steering', 'Full steering lock (°)'],
  steerSlipRange: [10.5, 4, 25, 0.5, 'Steering', 'Steering past the corner line at speed (°)'],
  steerRateIn: [3.6, 1, 12, 0.1, 'Steering', 'Steering speed, turning in (1/s)'],
  steerRateOut: [6.5, 1, 20, 0.1, 'Steering', 'Steering speed, centring (1/s)'],
  counterSteerHelp: [0.72, 0, 1, 0.01, 'Steering', 'Countersteer help'],
  slideSteadiness: [2.1, 0, 8, 0.1, 'Steering', 'Slide steadiness'],
  spinHelp: [0.6, 0, 10, 0.1, 'Steering', 'Spin help'],
  spinHelpAngle: [44, 20, 90, 1, 'Steering', 'Spin help starts at (°)'],

  // Resistance
  dragArea: [0.62, 0, 2, 0.01, 'Resistance', 'Drag area (m²)'],
  rollingResistance: [0.013, 0, 0.05, 0.001, 'Resistance', 'Rolling resistance'],

  // Guardrail
  railBounce: [0.22, 0, 0.8, 0.01, 'Guardrail', 'Bounce'],
  railFriction: [0.22, 0, 1, 0.01, 'Guardrail', 'Scrape'],
  railStraighten: [2.2, 0, 8, 0.1, 'Guardrail', 'Straighten along the rail'],

  // Camera
  camDistance: [5.7, 3, 12, 0.1, 'Camera', 'Distance (m)'],
  camHeight: [2.05, 0.8, 6, 0.05, 'Camera', 'Height (m)'],
  camSwing: [0.5, 0, 1, 0.01, 'Camera', 'Swing with the drift angle'],
  camLag: [5.2, 1, 20, 0.1, 'Camera', 'Follow speed (1/s)'],
  camRoadLook: [0.3, 0, 1, 0.01, 'Camera', 'Look along the road ahead'],
  camFov: [62, 40, 100, 1, 'Camera', 'Field of view (°)'],
} as const satisfies Record<string, Entry>;

export type TuningKey = keyof typeof TUNING_TABLE;
export type Tuning = Record<TuningKey, number>;

export const TUNING_KEYS = Object.keys(TUNING_TABLE) as TuningKey[];

export function defaultTuning(): Tuning {
  const t = {} as Tuning;
  for (const k of TUNING_KEYS) t[k] = TUNING_TABLE[k][0];
  return t;
}

/** Forward gears. Reverse uses the first gear ratio backwards. */
export const GEAR_RATIOS = [3.5, 2.05, 1.42, 1.05, 0.84] as const;
export const WHEEL_RADIUS = 0.3;
export const CAR_HALF_LENGTH = 2.08;
export const CAR_HALF_WIDTH = 0.83;
