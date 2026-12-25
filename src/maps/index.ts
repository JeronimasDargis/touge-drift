import { HOSHIGURE } from './hoshigure';
import { KUROSUGI } from './kurosugi';
import type { MapSpec } from './spec';

/** Every map, in menu order. To add one, write its data file and list it here. */
export const MAPS: readonly MapSpec[] = [HOSHIGURE, KUROSUGI];
