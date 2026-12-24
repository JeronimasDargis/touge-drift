/**
 * Normalised tyre grip. `s` is slip divided by the slip where grip peaks, so
 * the result rises to 1 at s = 1 and then falls away as the tyre slides.
 * `falloff` near 1 keeps almost all grip in a slide; higher values lose more.
 */
export function gripCurve(s: number, falloff: number): number {
  const b = Math.tan(Math.PI / (2 * falloff));
  return Math.sin(falloff * Math.atan(b * s));
}

/** Longitudinal and lateral force share one grip budget (friction circle). */
export interface TyreForce {
  long: number;
  lat: number;
}

/**
 * Driven tyre: slip in both directions is combined first and the single
 * resulting grip value is split along it. Spinning or locking the wheel
 * therefore uses up cornering grip, which is what starts and holds a drift.
 */
export function combinedSlipForce(
  slipLong: number,
  slipLat: number,
  maxForce: number,
  falloff: number,
  out: TyreForce,
): number {
  const s = Math.hypot(slipLong, slipLat);
  if (s < 1e-9) {
    out.long = 0;
    out.lat = 0;
    return 0;
  }
  const f = maxForce * gripCurve(s, falloff);
  out.long = (f * slipLong) / s;
  out.lat = (f * slipLat) / s;
  return s;
}
