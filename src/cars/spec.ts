import type { Gains } from '../sim/autopilot';
import type { Tuning } from '../sim/tuning';

/** A point on the side view: forward along the car, then up, m. */
export type SidePoint = [number, number];

/** The fixed mechanical facts the physics needs about a car. */
export interface Chassis {
  /** Forward gears. Reverse uses the first ratio backwards. */
  gears: readonly number[];
  wheelRadius: number;
  /** Half the overall length and width, used against the guardrail. */
  halfLength: number;
  halfWidth: number;
}

export type Finish = 'paint' | 'trim' | 'accent' | 'black' | 'steel' | 'headlight' | 'indicator' | 'tail';

export interface BodyPart {
  finish: Finish;
  /** Width, height and length. */
  size: [number, number, number];
  /** Left of centre, up, forward. */
  at: [number, number, number];
  /** Adds a copy on the other side. */
  mirror?: boolean;
}

/** What the car looks like. The physics never reads this. */
export interface CarBody {
  halfWidth: number;
  frontAxle: number;
  rearAxle: number;
  axleHeight: number;
  /** Wheel centre from the middle of the car. */
  track: number;
  archRadius: number;
  colours: { paint: number; trim: number; glass: number; rim: number; accent?: number };
  /** Side outline above the sills, tail to nose. Wheel arches are added. */
  outline: SidePoint[];
  /** Windscreen foot, roof front, roof rear, hatch foot. */
  cabin: [SidePoint, SidePoint, SidePoint, SidePoint];
  /** Half width of the cabin at its foot and at the roof. */
  cabinWidth: [number, number];
  /** Where the front doors end and begin, along the car. */
  door: [number, number];
  /** Side windows, front to back. */
  windows: SidePoint[][];
  /** Extra shapes extruded across the car: roof skin, spoiler and so on. */
  slabs: { points: SidePoint[]; halfWidth: number }[];
  /** Height of the coloured lower flank, and how far it runs each way. */
  flank: { top: number; front: number; rear: number } | null;
  parts: BodyPart[];
  /** Flat shapes laid on both sides, in the side view. */
  decals?: { finish: Finish; points: SidePoint[] }[];
  /** Lettering on both sides: centre in the side view, and height. */
  lettering?: { text: string; at: SidePoint; size: number; colour: string };
  /** Flashing roof lights: middle, up, forward, and half the width. */
  lightbar?: { at: [number, number, number]; half: number };
  /** Headlamp and tail lamp on the left side: left of centre, up, forward. */
  lamps: { front: [number, number, number]; rear: [number, number, number] };
  plate: { region: string; number: string; at: [number, number, number] };
}

/**
 * One car. Tuning holds only what differs from the shared table in
 * sim/tuning.ts. To add a car, write another of these and hand it to Run and
 * CarModel.
 */
export interface CarSpec {
  id: string;
  name: string;
  /** One line for the car choice. */
  blurb?: string;
  chassis: Chassis;
  tuning: Partial<Tuning>;
  /** Changes to the scripted driver's habits, for when it drives this car. */
  pilot?: Partial<Gains>;
  body: CarBody;
}
