import type { Gains } from '../sim/autopilot';

export type SectionKind = 'straight' | 'sweeper' | 'hairpin';

export interface Section {
  kind: SectionKind;
  length: number;
  /** Positive bends left, negative bends right. Radians per metre. */
  curvature: number;
  /** Rise per metre. Negative goes downhill. */
  grade: number;
  /** What the road runs through or over here. */
  through?: 'tunnel' | 'bridge';
}

export const straight = (length: number, grade: number): Section => ({ kind: 'straight', length, curvature: 0, grade });

/** Degrees are positive to the left. Anything tighter than 26 m counts as a hairpin. */
export const bend = (degrees: number, radius: number, grade: number): Section => ({
  kind: radius < 26 ? 'hairpin' : 'sweeper',
  length: (Math.abs(degrees) * Math.PI * radius) / 180,
  curvature: Math.sign(degrees) / radius,
  grade,
});

export const tunnel = (s: Section): Section => ({ ...s, through: 'tunnel' });
export const bridge = (s: Section): Section => ({ ...s, through: 'bridge' });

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
    /** Lights of a town in the distance: how many, which way, and how far below the horizon. */
    town: { lights: number; from: number; sink: number };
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
  /** Driving habits that suit this map better than each car's own, by car. The rival uses them. */
  pilots?: Record<string, Partial<Gains>>;
  /** How the police differ from usual here, as multiples: their cornering pace, and how far is far enough to lose them. */
  police?: { pace?: number; escape?: number };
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
  /** Bends up to this radius get arrow boards, m. Hairpins only, if left out. */
  chevrons?: number;
  /** A lake along one side, 1 for left and -1 for right, and how far below the lowest road. */
  water?: { side: number; below: number };
  /** Shrine gates over the road, m. */
  gates?: number[];
  /** Metres between the stone lanterns beside the road. */
  lanterns?: number;
}

export interface StreetSpec {
  name: string;
  /** Corners as [x, z], rounded to the `bend` radius. Ends join the nearest street. */
  points: [number, number][];
  /** Centre line to the kerb, m. */
  half: number;
  bend?: number;
  loop?: boolean;
  /** A lane is a way through a yard: it is planned along, but has no markings. */
  kind?: 'street' | 'lane';
  /** Raised on pillars: how high, and how long the ramps and the flat ends are, m. */
  lift?: { height: number; ramp: number; flat: number };
}

/** An open space to drive about in, with things standing in it. */
export interface YardSpec {
  name: string;
  x: [number, number];
  z: [number, number];
  /** Middle, half sizes and height of each solid thing. */
  blocks: { x: number; z: number; hx: number; hz: number; height: number }[];
}

/** A network of streets with no start or finish. */
export interface CityMap extends MapInfo {
  kind: 'city';
  streets: StreetSpec[];
  yards: YardSpec[];
  /** The ground rises northwards between two lines, m. */
  hill: { from: number; to: number; height: number };
  start: { street: string; s: number };
}

export type MapSpec = PassMap | CityMap;
