import { AKARIGAURA } from './akarigaura';
import { HOSHIGURE } from './hoshigure';
import { KUROSUGI } from './kurosugi';
import { MIZUHANE } from './mizuhane';
import type { MapSpec } from './spec';

/** Every map, in menu order. To add one, write its data file and list it here. */
export const MAPS: readonly MapSpec[] = [HOSHIGURE, KUROSUGI, MIZUHANE, AKARIGAURA];
