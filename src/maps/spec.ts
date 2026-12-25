export type SectionKind = 'straight' | 'sweeper' | 'hairpin';

export interface Section {
  kind: SectionKind;
  length: number;
  /** Positive bends left, negative bends right. Radians per metre. */
  curvature: number;
  /** Rise per metre. Negative goes downhill. */
  grade: number;
}

export const straight = (length: number, grade: number): Section => ({ kind: 'straight', length, curvature: 0, grade });

/** Degrees are positive to the left. Anything tighter than 26 m counts as a hairpin. */
export const bend = (degrees: number, radius: number, grade: number): Section => ({
  kind: radius < 26 ? 'hairpin' : 'sweeper',
  length: (Math.abs(degrees) * Math.PI * radius) / 180,
  curvature: Math.sign(degrees) / radius,
  grade,
});

type RGB = [number, number, number];

/** Everything about how a map looks that is not its road. */
export interface Scenery {
  fog: { colour: number; near: number; far: number };
  /** Light from the sky, from the ground, and how strong. */
  ambient: { sky: number; ground: number; strength: number };
  moon: { colour: number; strength: number };
  sky: {
    low: RGB;
    mid: RGB;
    top: RGB;
    cloud: RGB;
    /** Radius, height, colour and shape of each ridgeline, furthest first. */
    ridges: [number, number, number, number][];
    /** Lights of a town in the distance: how many, and which way. */
    town: { lights: number; from: number };
  };
  ground: { grass: number; dark: number; soil: number };
  /** How many, how close to the road, how much taller than usual, and how rare the round ones are. */
  trees: { count: number; seed: number; near: number; tall: number; broadleaf: number };
}

interface MapInfo {
  /** Used in the address and to store the choice and the best score. */
  id: string;
  name: string;
  /** The same in Japanese, for the menu. */
  sign: string;
  blurb: string;
  scenery: Scenery;
}

/** A road from a start to a finish, given as a list of sections. */
export interface PassMap extends MapInfo {
  kind: 'pass';
  /** Heading of the finish card. */
  arrived: string;
  /** Centre line to the edge of the tarmac and to the guardrail, m. */
  road: { half: number; rail: number };
  sections: Section[];
  /** Where street lights stand, besides the hairpins, start and finish, m. */
  lamps: number[];
  /** Shrine gates over the road, m. */
  gates?: number[];
  /** Metres between the stone lanterns beside the road. */
  lanterns?: number;
}

export type MapSpec = PassMap;
