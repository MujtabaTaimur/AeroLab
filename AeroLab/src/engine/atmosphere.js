export const R_DRY = 287.058;
export const R_VAP = 461.495;

export const saturationVapourPressure = (tC) =>
  611.21 * Math.exp((18.678 - tC / 234.5) * (tC / (257.14 + tC)));

export function airDensity(tC, pressure, rh = 0) {
  const T = tC + 273.15;
  const e = Math.min(rh * saturationVapourPressure(tC), pressure);
  return (pressure - e) / (R_DRY * T) + e / (R_VAP * T);
}

export const isaPressure = (h) => 101325 * Math.pow(1 - 2.25577e-5 * h, 5.25588);

export const pressureAtAltitude = (p0, h0, h, tC) =>
  p0 * Math.exp(-9.80665 * (h - h0) / (R_DRY * (tC + 273.15)));
