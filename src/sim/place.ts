import type { Slope } from './car';

/** A point on a line to drive along. */
export interface LinePoint {
  x: number;
  y: number;
  z: number;
  /** Unit direction of travel. Left is (tz, -tx). */
  tx: number;
  tz: number;
  /** Positive bends left, 1/m. */
  curvature: number;
  /** Rise per metre. Negative goes downhill. */
  grade: number;
}

export interface LinePosition {
  /** Distance along the line, m. */
  s: number;
  /** Offset from the line, positive to the left. */
  offset: number;
}

/** Something to drive along, measured by distance: a pass, a street or a planned route. */
export interface Line {
  readonly length: number;
  at(s: number): LinePoint;
  /** Nearest point on the line. With a hint, only the stretch around it is searched. */
  locate(x: number, z: number, hint?: number): LinePosition;
}

/** Where a car is standing. */
export interface Footing extends LinePosition {
  /** What s and offset are measured along. */
  line: Line;
  y: number;
  /** Direction of the road here. */
  tx: number;
  tz: number;
  readonly slope: Slope;
}

/** How a point stands to the nearest rail. */
export interface Wall {
  /** How far it is past the rail, m. Negative on the road. */
  depth: number;
  /** Which way the rail pushes back. */
  nx: number;
  nz: number;
}

/**
 * The world as the cars know it: the ground under them and the rails around
 * them. A pass answers from its centre line, the city from its streets.
 */
export interface Place {
  /** Updates a footing for a car now at (x, z). False means it is off the road altogether. */
  stand(x: number, z: number, at: Footing): boolean;
  /** Whether corners can poke into the side of a car here, so its sides need checking too. */
  readonly solid?: boolean;
  wall(x: number, z: number, from: Footing, out: Wall): Wall;
  /** Heading of the rail a car at (x, z) is against, given the wall it touched. */
  along(x: number, z: number, from: Footing, wall: Wall): number;
  /** Puts a lost car back somewhere sensible. */
  rescue(at: Footing): { line: Line; s: number };
  /** Moves a camera point back over the road, and gives the height of the road there. */
  frame(x: number, z: number, from: Footing, back: number): { x: number; y: number; z: number };
  /** Direction of the road a distance ahead, or null if there is no telling. */
  ahead(from: Footing, distance: number): { tx: number; tz: number } | null;
  /** Where a run begins. */
  readonly start: { line: Line; s: number };
  /** The best spot to put a car back on the road, clear of the others. */
  recover(car: Footing & { car: { state: { x: number; z: number; yaw: number } } }, others: readonly Footing[]): { line: Line; s: number; offset: number; back: boolean };
  finished(at: Footing): boolean;
  /** How much of the way to the finish is done, 0 to 1, or null if there is none. */
  progress(at: Footing): number | null;
}
