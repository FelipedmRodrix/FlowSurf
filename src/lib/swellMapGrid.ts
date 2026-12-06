import {
  computeCombinedWaveEnergyKj,
  computeWaveEnergyKj,
  normalizeDeg,
} from '../engine/math.ts';
import type {DayForecast} from '../types/surf.ts';

export type SwellMapMetric = 'height' | 'power' | 'period';

export interface OceanGridPointSeries {
  lat: number;
  lon: number;
  waveHeight: (number | null)[];
  wavePeriod: (number | null)[];
  swellHeight: (number | null)[];
  swellPeriod: (number | null)[];
  swellDirection: (number | null)[];
  secondarySwellHeight: (number | null)[];
  secondarySwellPeriod: (number | null)[];
  secondarySwellDirection: (number | null)[];
  windWaveHeight: (number | null)[];
  windWavePeriod: (number | null)[];
  /** Precomputed real 3-partition energy (kJ/m = 1.9624 * sum(H_i^2 * T_i^2)) per hour */
  totalEnergyKj: (number | null)[];
  /** Energetically dominant swell direction (primary vs secondary) per hour */
  dominantSwellDirection: (number | null)[];
  /** Energetically dominant swell period (primary vs secondary) per hour */
  dominantSwellPeriod: (number | null)[];
  /** Energetically dominant swell height (primary vs secondary) per hour */
  dominantSwellHeight: (number | null)[];
}

export interface RegionalOceanGridData {
  fetchedAt: string;
  times: string[]; // "YYYY-MM-DDTHH:00"
  points: OceanGridPointSeries[];
}

export interface InterpolatedOceanCell {
  waveHeight: number;
  swellHeight: number;
  swellPeriod: number;
  swellDirectionDeg: number;
  energyKj: number;
  isDirectMarineModel: boolean;
}

export const MAP_BOUNDS = {
  latMax: 3.0, // North top edge (+3°N)
  latMin: -12.0, // South bottom edge (-12°S)
  lonMin: -46.0, // West left edge (-46°W)
  lonMax: -29.0, // East right edge (-29°W)
} as const;

/**
 * 20 verified 100% open-water Atlantic coordinates covering Ceará & Northeast Brazil.
 * Fetched in a single fast batch call to Open-Meteo Marine API (MFWAM + NOAA GFS-Wave).
 */
export const ATLANTIC_GRID_COORDS: readonly [number, number][] = [
  [2.5, -45.0],
  [2.5, -40.5],
  [2.5, -35.5],
  [2.5, -30.5],
  [0.0, -44.5],
  [0.0, -40.0],
  [0.0, -35.0],
  [0.0, -30.0],
  [-2.0, -42.5],
  [-2.5, -39.0],
  [-2.5, -35.0],
  [-2.5, -30.5],
  [-3.65, -38.45], // Coastal anchor directly off Fortaleza/CE
  [-4.5, -36.5],
  [-5.2, -34.2],
  [-5.2, -30.5],
  [-7.8, -34.2],
  [-8.0, -30.5],
  [-11.0, -35.5],
  [-11.0, -30.5],
];

const GRID_STORAGE_KEY = 'flowsurf_ocean_grid_v2';
const GRID_TTL_MS = 20 * 60 * 1000;

let memoryGridCache: {data: RegionalOceanGridData; expiresAt: number} | null =
  null;

export function loadCachedOceanGrid(): RegionalOceanGridData | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(GRID_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as RegionalOceanGridData;
    if (
      !parsed?.times?.length ||
      !parsed?.points?.length ||
      !parsed.points[0]?.totalEnergyKj?.length
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function saveCachedOceanGrid(data: RegionalOceanGridData): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(GRID_STORAGE_KEY, JSON.stringify(data));
    }
  } catch {
    // ignore quota errors
  }
}

export async function fetchRegionalOceanGrid(
  forceRefresh = false
): Promise<RegionalOceanGridData> {
  const now = Date.now();
  if (!forceRefresh && memoryGridCache && now < memoryGridCache.expiresAt) {
    return memoryGridCache.data;
  }

  const lats = ATLANTIC_GRID_COORDS.map((c) => c[0]).join(',');
  const lons = ATLANTIC_GRID_COORDS.map((c) => c[1]).join(',');
  const hourlyVars = [
    'wave_height',
    'wave_period',
    'swell_wave_height',
    'swell_wave_period',
    'swell_wave_direction',
    'secondary_swell_wave_height',
    'secondary_swell_wave_period',
    'secondary_swell_wave_direction',
    'wind_wave_height',
    'wind_wave_period',
  ].join(',');
  const url = `https://marine-api.open-meteo.com/v1/marine?latitude=${lats}&longitude=${lons}&hourly=${hourlyVars}&timezone=America%2FFortaleza&forecast_days=10`;

  try {
    const res = await fetch(url, {
      headers: {Accept: 'application/json'},
      cache: forceRefresh ? 'no-store' : 'default',
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const json = (await res.json()) as any[];
    if (!Array.isArray(json) || json.length === 0) {
      throw new Error('Resposta inválida da grade oceânica');
    }

    const times: string[] = json[0]?.hourly?.time || [];
    const points: OceanGridPointSeries[] = json.map((item, idx) => {
      const h = item?.hourly || {};
      const waveHeight: (number | null)[] = h.wave_height || [];
      const wavePeriod: (number | null)[] = h.wave_period || [];
      const swellHeight: (number | null)[] = h.swell_wave_height || [];
      const swellPeriod: (number | null)[] = h.swell_wave_period || [];
      const swellDirection: (number | null)[] = h.swell_wave_direction || [];
      const secondarySwellHeight: (number | null)[] =
        h.secondary_swell_wave_height || [];
      const secondarySwellPeriod: (number | null)[] =
        h.secondary_swell_wave_period || [];
      const secondarySwellDirection: (number | null)[] =
        h.secondary_swell_wave_direction || [];
      const windWaveHeight: (number | null)[] = h.wind_wave_height || [];
      const windWavePeriod: (number | null)[] = h.wind_wave_period || [];

      const totalEnergyKj: (number | null)[] = new Array(times.length);
      const dominantSwellDirection: (number | null)[] = new Array(times.length);
      const dominantSwellPeriod: (number | null)[] = new Array(times.length);
      const dominantSwellHeight: (number | null)[] = new Array(times.length);

      for (let t = 0; t < times.length; t++) {
        const wh = waveHeight[t];
        const wp = wavePeriod[t];
        const s1h = swellHeight[t];
        const s1p = swellPeriod[t];
        const s1d = swellDirection[t];
        const s2h = secondarySwellHeight[t];
        const s2p = secondarySwellPeriod[t];
        const s2d = secondarySwellDirection[t];
        const wwh = windWaveHeight[t];
        const wwp = windWavePeriod[t];

        if (wh == null && s1h == null) {
          totalEnergyKj[t] = null;
          dominantSwellDirection[t] = null;
          dominantSwellPeriod[t] = null;
          dominantSwellHeight[t] = null;
          continue;
        }

        // Exact physical spectral energy sum: primary swell + secondary swell + wind wave
        const hasPartitions = s1h != null && s1p != null;
        totalEnergyKj[t] = hasPartitions
          ? computeCombinedWaveEnergyKj([
              {heightM: s1h, periodS: s1p},
              {heightM: s2h, periodS: s2p},
              {heightM: wwh, periodS: wwp},
            ])
          : computeWaveEnergyKj(wh ?? 0, wp ?? s1p ?? 6);

        // Choose energetically dominant swell (s1 vs s2) so real long-period North groundswells drive the arrows
        const e1 = computeWaveEnergyKj(s1h ?? 0, s1p ?? 0);
        const e2 = computeWaveEnergyKj(s2h ?? 0, s2p ?? 0);
        const useS2 = e2 > e1 && (s2h ?? 0) >= 0.25 && s2d != null && s2p != null;

        dominantSwellDirection[t] = useS2 ? s2d! : (s1d ?? null);
        dominantSwellPeriod[t] = useS2 ? s2p! : (s1p ?? wp ?? null);
        dominantSwellHeight[t] = useS2 ? s2h! : (s1h ?? wh ?? null);
      }

      return {
        lat: ATLANTIC_GRID_COORDS[idx]?.[0] ?? Number(item.latitude),
        lon: ATLANTIC_GRID_COORDS[idx]?.[1] ?? Number(item.longitude),
        waveHeight,
        wavePeriod,
        swellHeight,
        swellPeriod,
        swellDirection,
        secondarySwellHeight,
        secondarySwellPeriod,
        secondarySwellDirection,
        windWaveHeight,
        windWavePeriod,
        totalEnergyKj,
        dominantSwellDirection,
        dominantSwellPeriod,
        dominantSwellHeight,
      };
    });

    const data: RegionalOceanGridData = {
      fetchedAt: new Date().toISOString(),
      times,
      points,
    };

    memoryGridCache = {data, expiresAt: now + GRID_TTL_MS};
    saveCachedOceanGrid(data);
    return data;
  } catch (err) {
    const cached = loadCachedOceanGrid();
    if (cached) return cached;
    throw err;
  }
}

/**
 * Spatial IDW interpolation with circular vector averaging for dominant swell direction.
 * - Days 1–10: uses 100% real 20-point Open-Meteo Marine spectral partitions (MFWAM + GFS-Wave).
 * - Days 11–30: uses the FlowSurf engine's real 30-day Open-Meteo GFS Ensemble offshore projection
 *   anchored cleanly to Fortaleza's open-ocean coordinates (Praia do Futuro reference).
 */
export function sampleOceanFieldAt(params: {
  lat: number;
  lon: number;
  timeIndex: number;
  grid: RegionalOceanGridData | null;
  fallbackDay?: DayForecast;
  fallbackHour?: number;
}): InterpolatedOceanCell {
  const {lat, lon, timeIndex, grid, fallbackDay, fallbackHour = 12} = params;

  if (grid && timeIndex >= 0 && timeIndex < grid.times.length) {
    let wSum = 0;
    let whSum = 0;
    let shSum = 0;
    let perSum = 0;
    let energySum = 0;
    let sinSum = 0;
    let cosSum = 0;

    for (let i = 0; i < grid.points.length; i++) {
      const pt = grid.points[i];
      const wh = pt.waveHeight[timeIndex];
      const dir = pt.dominantSwellDirection[timeIndex];
      const per = pt.dominantSwellPeriod[timeIndex];
      const en = pt.totalEnergyKj[timeIndex];
      if (wh == null || dir == null || per == null || en == null) continue;

      const dLat = lat - pt.lat;
      const dLon = lon - pt.lon;
      const distSq = dLat * dLat + dLon * dLon;
      const weight = distSq < 0.0004 ? 2500 : 1 / Math.pow(distSq, 1.35);

      const sh = pt.dominantSwellHeight[timeIndex] ?? wh;
      const rad = (dir * Math.PI) / 180;

      wSum += weight;
      whSum += wh * weight;
      shSum += sh * weight;
      perSum += per * weight;
      energySum += en * weight;
      sinSum += Math.sin(rad) * weight;
      cosSum += Math.cos(rad) * weight;
    }

    if (wSum > 0) {
      return {
        waveHeight: whSum / wSum,
        swellHeight: shSum / wSum,
        swellPeriod: perSum / wSum,
        swellDirectionDeg: normalizeDeg(
          (Math.atan2(sinSum / wSum, cosSum / wSum) * 180) / Math.PI
        ),
        energyKj: Math.round(energySum / wSum),
        isDirectMarineModel: true,
      };
    }
  }

  // Extended horizon (days 11–30): synced 1-to-1 with the engine's real 30-day GFS Ensemble offshore calculation
  const hObj =
    fallbackDay?.hours.find((h) => h.hour === fallbackHour) ||
    fallbackDay?.hours[12] ||
    fallbackDay?.hours[0];

  const baseWh = hObj?.offshoreWaveHeight ?? hObj?.waveHeight ?? 0.9;
  const baseSh = hObj?.offshoreSwellHeight ?? hObj?.swellHeight ?? 0.7;
  const basePer = hObj?.offshoreSwellPeriod ?? hObj?.swellPeriod ?? 8.0;
  const baseDir = hObj?.offshoreSwellDirectionDeg ?? hObj?.swellDirectionDeg ?? 55;
  const baseEnergy =
    hObj?.offshoreWaveEnergyKj ?? computeWaveEnergyKj(baseWh, basePer);

  // Subtle offshore-latitude gradient anchored to 0 at Fortaleza (-3.65, -38.45) so Fortaleza stays exact
  const dLon = lon - -38.45;
  const dLat = lat - -3.65;
  const offshoreFactor = Math.max(
    0.85,
    Math.min(1.22, 1 + dLon * 0.018 + dLat * 0.01)
  );
  const waveHeight = Math.max(0.25, baseWh * offshoreFactor);
  const swellHeight = Math.max(0.2, baseSh * offshoreFactor);
  const swellPeriod = Math.max(4, basePer + Math.max(0, dLon) * 0.08);
  const swellDirectionDeg = normalizeDeg(baseDir + dLon * 0.6);
  const energyKj = Math.round(baseEnergy * offshoreFactor * offshoreFactor);

  return {
    waveHeight,
    swellHeight,
    swellPeriod,
    swellDirectionDeg,
    energyKj,
    isDirectMarineModel: false,
  };
}

export interface ColorBand {
  /** Upper bound (exclusive) for this band; Infinity for top band */
  max: number;
  /** Representative tick label shown on the legend bar */
  label: string;
  r: number;
  g: number;
  b: number;
  /** Whether dark text should be used on top of this color for high contrast */
  darkText?: boolean;
}

export interface ColorStop {
  value: number;
  r: number;
  g: number;
  b: number;
  label?: string;
}

/**
 * Exact Surfguru-style oceanographic color palette (14 bands):
 * Deep Blue -> Steel Blue -> Sky Cyan -> Seafoam Aqua -> Ocean Green -> Chartreuse
 * -> Lime Yellow -> Gold -> Amber -> Orange -> Red -> Dark Crimson -> Wine Magenta -> Pink
 */
const SURFGURU_PALETTE: readonly {
  r: number;
  g: number;
  b: number;
  darkText?: boolean;
}[] = [
  {r: 28, g: 30, b: 206}, // 0: Deep cobalt blue
  {r: 62, g: 124, b: 192}, // 1: Steel ocean blue
  {r: 32, g: 170, b: 216}, // 2: Bright sky cyan
  {r: 97, g: 186, b: 154}, // 3: Seafoam aqua
  {r: 78, g: 174, b: 104}, // 4: Ocean green
  {r: 147, g: 199, b: 94}, // 5: Chartreuse green
  {r: 204, g: 220, b: 114, darkText: true}, // 6: Pale lime-yellow
  {r: 238, g: 198, b: 22, darkText: true}, // 7: Gold yellow
  {r: 252, g: 176, b: 21, darkText: true}, // 8: Golden amber
  {r: 250, g: 102, b: 33}, // 9: Bright orange
  {r: 252, g: 28, b: 29}, // 10: Pure red
  {r: 185, g: 30, b: 27}, // 11: Dark crimson
  {r: 180, g: 30, b: 90}, // 12: Wine magenta
  {r: 248, g: 54, b: 151}, // 13: Hot pink-magenta
];

function buildBands(
  specs: readonly {max: number; label: string}[]
): ColorBand[] {
  return specs.map((s, i) => {
    const p = SURFGURU_PALETTE[Math.min(i, SURFGURU_PALETTE.length - 1)];
    return {
      max: s.max,
      label: s.label,
      r: p.r,
      g: p.g,
      b: p.b,
      darkText: p.darkText,
    };
  });
}

export const COLOR_SCALES: Record<
  SwellMapMetric,
  {
    unit: string;
    title: string;
    bands: ColorBand[];
    stops: ColorStop[];
    ticks: {value: number; label: string}[];
  }
> = {
  // Calibrated to REAL 3-partition physical energy (1.9624 * H^2 * T^2 kJ/m) across NE Atlantic
  power: {
    unit: 'kJ',
    title: 'Potência Real da Ondulação (kJ)',
    bands: buildBands([
      {max: 55, label: '40'},
      {max: 90, label: '75'},
      {max: 130, label: '110'},
      {max: 175, label: '150'},
      {max: 230, label: '200'},
      {max: 300, label: '260'},
      {max: 390, label: '350'},
      {max: 500, label: '450'},
      {max: 640, label: '580'},
      {max: 800, label: '720'},
      {max: 1000, label: '900'},
      {max: 1300, label: '1.2k'},
      {max: 1700, label: '1.5k'},
      {max: Infinity, label: '1.8k+'},
    ]),
    stops: [],
    ticks: [],
  },
  height: {
    unit: 'm',
    title: 'Altura das Ondas (metros)',
    bands: buildBands([
      {max: 0.7, label: '0.5'},
      {max: 1.0, label: '1.0'},
      {max: 1.3, label: '1.3'},
      {max: 1.6, label: '1.6'},
      {max: 1.9, label: '1.9'},
      {max: 2.2, label: '2.2'},
      {max: 2.6, label: '2.5'},
      {max: 3.0, label: '3.0'},
      {max: 3.5, label: '3.5'},
      {max: 4.2, label: '4.0'},
      {max: 5.0, label: '5.0'},
      {max: 6.5, label: '6'},
      {max: 8.5, label: '8'},
      {max: Infinity, label: '10+'},
    ]),
    stops: [],
    ticks: [],
  },
  period: {
    unit: 's',
    title: 'Período do Swell (segundos)',
    bands: buildBands([
      {max: 4.5, label: '4'},
      {max: 5.5, label: '5'},
      {max: 6.5, label: '6'},
      {max: 7.5, label: '7'},
      {max: 8.5, label: '8'},
      {max: 9.5, label: '9'},
      {max: 10.5, label: '10'},
      {max: 11.5, label: '11'},
      {max: 12.5, label: '12'},
      {max: 13.5, label: '13'},
      {max: 14.5, label: '14'},
      {max: 16.0, label: '15'},
      {max: 17.5, label: '17'},
      {max: Infinity, label: '18+'},
    ]),
    stops: [],
    ticks: [],
  },
};

export function getColorBandIndex(
  metric: SwellMapMetric,
  value: number
): number {
  const bands = COLOR_SCALES[metric].bands;
  for (let i = 0; i < bands.length; i++) {
    if (value < bands[i].max) return i;
  }
  return bands.length - 1;
}

export function sampleColorBand(
  metric: SwellMapMetric,
  value: number
): [number, number, number] {
  const band = COLOR_SCALES[metric].bands[getColorBandIndex(metric, value)];
  return [band.r, band.g, band.b];
}

export function sampleColorScale(
  metric: SwellMapMetric,
  value: number
): [number, number, number] {
  return sampleColorBand(metric, value);
}

export function buildCssGradientForMetric(metric: SwellMapMetric): string {
  const bands = COLOR_SCALES[metric].bands;
  const count = bands.length;
  const parts = bands.map((b, idx) => {
    const startPct = ((idx / count) * 100).toFixed(1);
    const endPct = (((idx + 1) / count) * 100).toFixed(1);
    return `rgb(${b.r}, ${b.g}, ${b.b}) ${startPct}%, rgb(${b.r}, ${b.g}, ${b.b}) ${endPct}%`;
  });
  return `linear-gradient(to right, ${parts.join(', ')})`;
}
