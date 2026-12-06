/**
 * Pure mathematical and angular utilities for coastal surf analysis.
 * Zero external dependencies, 100% deterministic.
 */

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function roundTo(value: number, decimals = 1): number {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

/** Normalize any angle in degrees to [0, 360). */
export function normalizeDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/** Shortest angular distance between two bearings in degrees [0, 180]. */
export function angleDiff(a: number, b: number): number {
  const diff = Math.abs((((a - b) % 360) + 540) % 360 - 180);
  return Number(diff.toFixed(4));
}

/**
 * Check if a bearing `deg` lies inside a clockwise directional sector `[minDeg, maxDeg]`,
 * properly supporting North wrap-around (e.g., 340° -> 55°).
 */
export function isAngleInSector(
  deg: number,
  minDeg: number,
  maxDeg: number
): boolean {
  const d = normalizeDeg(deg);
  const min = normalizeDeg(minDeg);
  const max = normalizeDeg(maxDeg);
  if (min <= max) {
    return d >= min && d <= max;
  }
  // Wrap-around across 0°/360°
  return d >= min || d <= max;
}

/**
 * Shortest angular distance from `deg` to the nearest boundary of clockwise sector `[minDeg, maxDeg]`.
 * Returns 0 if `deg` is already inside the sector.
 */
export function distanceToSector(
  deg: number,
  minDeg: number,
  maxDeg: number
): number {
  if (isAngleInSector(deg, minDeg, maxDeg)) return 0;
  return Math.min(angleDiff(deg, minDeg), angleDiff(deg, maxDeg));
}

/** Convert compass bearing in degrees to 16-point cardinal label. */
export function degToCardinal(deg: number | null | undefined): string {
  if (deg === null || deg === undefined || Number.isNaN(deg)) return '--';
  const normalized = normalizeDeg(deg);
  const directions = [
    'N',
    'NNE',
    'NE',
    'ENE',
    'E',
    'ESE',
    'SE',
    'SSE',
    'S',
    'SSW',
    'SW',
    'WSW',
    'W',
    'WNW',
    'NW',
    'NNW',
  ];
  const idx = Math.round(normalized / 22.5) % 16;
  return directions[idx];
}

/** Convert cardinal abbreviation (e.g. "NNE", "ENE") into natural Portuguese compass label. */
export function cardinalToPtBr(cardinal: string): string {
  const map: Record<string, string> = {
    N: 'Norte',
    NNE: 'Norte-Nordeste',
    NE: 'Nordeste',
    ENE: 'Leste-Nordeste',
    E: 'Leste',
    ESE: 'Leste-Sudeste',
    SE: 'Sudeste',
    SSE: 'Sul-Sudeste',
    S: 'Sul',
    SSW: 'Sul-Sudoeste',
    SW: 'Sudoeste',
    WSW: 'Oeste-Sudoeste',
    W: 'Oeste',
    WNW: 'Oeste-Noroeste',
    NW: 'Noroeste',
    NNW: 'Norte-Noroeste',
  };
  return map[cardinal] || cardinal;
}

/** Linear interpolation clamped to [0, 1]. */
export function linearRatio(value: number, min: number, max: number): number {
  if (max === min) return value >= max ? 1 : 0;
  return clamp((value - min) / (max - min), 0, 1);
}

/**
 * Real deep-water wave energy per meter of wave crest per wavelength (linear wave theory):
 * E = (1/8) * rho * g * H^2 * L, where L = (g / 2pi) * T^2
 * => E = (rho * g^2 / 16pi) * H^2 * T^2 ≈ 1.9624 * H^2 * T^2 (in kJ/m).
 * Uses seawater density rho = 1025 kg/m³ and gravity g = 9.80665 m/s².
 * Matches standard oceanographic & surf-forecast kJ scales:
 *   < 75 kJ = Fraca | 75–219 kJ = Moderada | >= 220 kJ = Forte | >= 500 kJ = Pesada.
 */
const DEEP_WATER_ENERGY_COEFF_KJ = (1025 * 9.80665 * 9.80665) / (16 * Math.PI * 1000);

export function computeWaveEnergyKj(
  waveHeightM: number,
  periodS: number
): number {
  if (
    !Number.isFinite(waveHeightM) ||
    !Number.isFinite(periodS) ||
    waveHeightM <= 0 ||
    periodS <= 0
  ) {
    return 0;
  }
  return Math.round(
    DEEP_WATER_ENERGY_COEFF_KJ *
      waveHeightM *
      waveHeightM *
      periodS *
      periodS
  );
}

/**
 * Sum physical wave energy across multiple spectral partitions (primary swell + secondary swell + wind wave).
 */
export function computeCombinedWaveEnergyKj(
  components: readonly {heightM: number | null | undefined; periodS: number | null | undefined}[]
): number {
  let total = 0;
  for (const c of components) {
    const h = c.heightM ?? 0;
    const t = c.periodS ?? 0;
    if (Number.isFinite(h) && Number.isFinite(t) && h > 0 && t > 0) {
      total += DEEP_WATER_ENERGY_COEFF_KJ * h * h * t * t;
    }
  }
  return Math.round(total);
}

/** Convert wind speed from km/h to knots (nós). 1 nó = 1.852 km/h. */
export function kmhToKnots(kmh: number | null | undefined): number {
  if (kmh === null || kmh === undefined || !Number.isFinite(kmh)) return 0;
  return Math.round(kmh / 1.852);
}

/** Format a wind speed in km/h as knots string in Brazilian Portuguese (e.g. "8 nós", "1 nó"). */
export function formatKnots(kmh: number | null | undefined): string {
  if (kmh === null || kmh === undefined || !Number.isFinite(kmh)) return '--';
  const kt = kmhToKnots(kmh);
  return kt === 1 ? '1 nó' : `${kt} nós`;
}
