import {computeWaveEnergyKj, normalizeDeg} from '../engine/math.ts';
import type {DayForecast} from '../types/surf.ts';

export type SwellMapMetric = 'height' | 'power' | 'period';

export interface OceanGridPointSeries {
  lat: number;
  lon: number;
  waveHeight: (number | null)[];
  swellHeight: (number | null)[];
  swellPeriod: (number | null)[];
  swellDirection: (number | null)[];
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
}

export const MAP_BOUNDS = {
  latMax: 3.0, // North top edge (+3°N)
  latMin: -12.0, // South bottom edge (-12°S)
  lonMin: -46.0, // West left edge (-46°W)
  lonMax: -29.0, // East right edge (-29°W)
} as const;

/**
 * 20 verified 100% open-water Atlantic coordinates covering Ceará & Northeast Brazil.
 * Fetched in a single fast batch call to Open-Meteo Marine API.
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

const GRID_STORAGE_KEY = 'flowsurf_ocean_grid_v1';
const GRID_TTL_MS = 20 * 60 * 1000;

let memoryGridCache: {data: RegionalOceanGridData; expiresAt: number} | null =
  null;

export function loadCachedOceanGrid(): RegionalOceanGridData | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(GRID_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as RegionalOceanGridData;
    if (!parsed?.times?.length || !parsed?.points?.length) return null;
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
  const url = `https://marine-api.open-meteo.com/v1/marine?latitude=${lats}&longitude=${lons}&hourly=wave_height,swell_wave_height,swell_wave_direction,swell_wave_period&timezone=America%2FFortaleza&forecast_days=10`;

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
    const points: OceanGridPointSeries[] = json.map((item, idx) => ({
      lat: ATLANTIC_GRID_COORDS[idx]?.[0] ?? Number(item.latitude),
      lon: ATLANTIC_GRID_COORDS[idx]?.[1] ?? Number(item.longitude),
      waveHeight: item?.hourly?.wave_height || [],
      swellHeight: item?.hourly?.swell_wave_height || [],
      swellPeriod: item?.hourly?.swell_wave_period || [],
      swellDirection: item?.hourly?.swell_wave_direction || [],
    }));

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
 * Spatial IDW interpolation with circular vector averaging for swell direction.
 * Falls back cleanly to Fortaleza's coastal forecast for extended days (>10 days) or offline mode.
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
    let sinSum = 0;
    let cosSum = 0;

    for (let i = 0; i < grid.points.length; i++) {
      const pt = grid.points[i];
      const wh = pt.waveHeight[timeIndex];
      const dir = pt.swellDirection[timeIndex];
      const per = pt.swellPeriod[timeIndex];
      if (wh == null || dir == null || per == null) continue;

      const dLat = lat - pt.lat;
      const dLon = lon - pt.lon;
      const distSq = dLat * dLat + dLon * dLon;
      const weight = distSq < 0.0004 ? 2500 : 1 / Math.pow(distSq, 1.35);

      const sh = pt.swellHeight[timeIndex] ?? wh;
      const rad = (dir * Math.PI) / 180;

      wSum += weight;
      whSum += wh * weight;
      shSum += sh * weight;
      perSum += per * weight;
      sinSum += Math.sin(rad) * weight;
      cosSum += Math.cos(rad) * weight;
    }

    if (wSum > 0) {
      const waveHeight = whSum / wSum;
      const swellHeight = shSum / wSum;
      const swellPeriod = perSum / wSum;
      const swellDirectionDeg = normalizeDeg(
        (Math.atan2(sinSum / wSum, cosSum / wSum) * 180) / Math.PI
      );
      return {
        waveHeight,
        swellHeight,
        swellPeriod,
        swellDirectionDeg,
        energyKj: computeWaveEnergyKj(waveHeight, swellPeriod),
      };
    }
  }

  // Extended forecast fallback (days 11-30) with gentle realistic open-ocean gradient away from coast
  const hObj =
    fallbackDay?.hours.find((h) => h.hour === fallbackHour) ||
    fallbackDay?.hours[12] ||
    fallbackDay?.hours[0];

  const baseWh = Math.max(0.4, (hObj?.waveHeight ?? 0.9) * 1.25);
  const baseSh = Math.max(0.35, (hObj?.swellHeight ?? 0.8) * 1.2);
  const basePer = hObj?.swellPeriod ?? 8.5;
  const baseDir = hObj?.swellDirectionDeg ?? 55;

  // Mild deterministic spatial gradient across the open Atlantic so extended days remain visually readable
  const offshoreDist = Math.max(0, (lon - -38.5) * 0.045 + (lat - -3.7) * 0.03);
  const waveHeight = Math.max(0.25, baseWh * (1 + offshoreDist));
  const swellPeriod = Math.max(4, basePer + offshoreDist * 0.8);
  const swellDirectionDeg = normalizeDeg(baseDir + (lon + 38.5) * 0.8);

  return {
    waveHeight,
    swellHeight: Math.max(0.2, baseSh * (1 + offshoreDist)),
    swellPeriod,
    swellDirectionDeg,
    energyKj: computeWaveEnergyKj(waveHeight, swellPeriod),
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
 * High-contrast, Northeast Atlantic calibrated oceanographic iso-bands:
 * Deep Navy -> Cobalt -> Bright Cyan -> Emerald -> Vivid Lime -> Sun Yellow -> Tangerine -> Crimson -> Magenta
 * Tuned specifically to Ceará / Northeast Brazil swell ranges so daily evolution pops with crystal clarity.
 */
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
  power: {
    unit: 'kJ',
    title: 'Potência da Ondulação (kJ)',
    bands: [
      {max: 180, label: '<180', r: 23, g: 46, b: 148}, // Deep navy
      {max: 300, label: '250', r: 29, g: 99, b: 224}, // Vivid cobalt
      {max: 440, label: '380', r: 6, g: 172, b: 214}, // Crisp cyan
      {max: 600, label: '520', r: 16, g: 185, b: 129}, // Emerald
      {max: 800, label: '700', r: 132, g: 204, b: 22, darkText: true}, // Vivid lime
      {max: 1050, label: '950', r: 250, g: 204, b: 21, darkText: true}, // Sun yellow
      {max: 1380, label: '1.2k', r: 249, g: 115, b: 22}, // Tangerine orange
      {max: 1750, label: '1.6k', r: 220, g: 38, b: 38}, // Crimson red
      {max: Infinity, label: '1.8k+', r: 162, g: 28, b: 175}, // Vivid magenta
    ],
    stops: [
      {value: 100, r: 23, g: 46, b: 148},
      {value: 250, r: 29, g: 99, b: 224},
      {value: 380, r: 6, g: 172, b: 214},
      {value: 520, r: 16, g: 185, b: 129},
      {value: 700, r: 132, g: 204, b: 22},
      {value: 950, r: 250, g: 204, b: 21},
      {value: 1200, r: 249, g: 115, b: 22},
      {value: 1600, r: 220, g: 38, b: 38},
      {value: 1950, r: 162, g: 28, b: 175},
    ],
    ticks: [
      {value: 120, label: '<180'},
      {value: 240, label: '250'},
      {value: 370, label: '380'},
      {value: 520, label: '520'},
      {value: 700, label: '700'},
      {value: 920, label: '950'},
      {value: 1200, label: '1.2k'},
      {value: 1560, label: '1.6k'},
      {value: 1950, label: '1.8k+'},
    ],
  },
  height: {
    unit: 'm',
    title: 'Altura das Ondas (metros)',
    bands: [
      {max: 0.9, label: '0.8', r: 23, g: 46, b: 148}, // Deep navy
      {max: 1.25, label: '1.1', r: 29, g: 99, b: 224}, // Vivid cobalt
      {max: 1.55, label: '1.4', r: 6, g: 172, b: 214}, // Crisp cyan
      {max: 1.85, label: '1.7', r: 16, g: 185, b: 129}, // Emerald
      {max: 2.15, label: '2.0', r: 132, g: 204, b: 22, darkText: true}, // Vivid lime
      {max: 2.5, label: '2.3', r: 250, g: 204, b: 21, darkText: true}, // Sun yellow
      {max: 2.9, label: '2.7', r: 249, g: 115, b: 22}, // Tangerine orange
      {max: 3.4, label: '3.2', r: 220, g: 38, b: 38}, // Crimson red
      {max: Infinity, label: '3.5+', r: 162, g: 28, b: 175}, // Vivid magenta
    ],
    stops: [
      {value: 0.7, r: 23, g: 46, b: 148},
      {value: 1.1, r: 29, g: 99, b: 224},
      {value: 1.4, r: 6, g: 172, b: 214},
      {value: 1.7, r: 16, g: 185, b: 129},
      {value: 2.0, r: 132, g: 204, b: 22},
      {value: 2.3, r: 250, g: 204, b: 21},
      {value: 2.7, r: 249, g: 115, b: 22},
      {value: 3.2, r: 220, g: 38, b: 38},
      {value: 3.7, r: 162, g: 28, b: 175},
    ],
    ticks: [
      {value: 0.75, label: '0.8'},
      {value: 1.1, label: '1.1'},
      {value: 1.4, label: '1.4'},
      {value: 1.7, label: '1.7'},
      {value: 2.0, label: '2.0'},
      {value: 2.3, label: '2.3'},
      {value: 2.7, label: '2.7'},
      {value: 3.2, label: '3.2'},
      {value: 3.7, label: '3.5+'},
    ],
  },
  period: {
    unit: 's',
    title: 'Período do Swell (segundos)',
    bands: [
      {max: 5.5, label: '5s', r: 23, g: 46, b: 148},
      {max: 7.0, label: '6s', r: 29, g: 99, b: 224},
      {max: 8.5, label: '8s', r: 6, g: 172, b: 214},
      {max: 10.0, label: '9s', r: 16, g: 185, b: 129},
      {max: 11.5, label: '11s', r: 132, g: 204, b: 22, darkText: true},
      {max: 13.0, label: '12s', r: 250, g: 204, b: 21, darkText: true},
      {max: 14.5, label: '14s', r: 249, g: 115, b: 22},
      {max: 16.0, label: '15s', r: 220, g: 38, b: 38},
      {max: Infinity, label: '16s+', r: 162, g: 28, b: 175},
    ],
    stops: [
      {value: 4.5, r: 23, g: 46, b: 148},
      {value: 6.2, r: 29, g: 99, b: 224},
      {value: 7.8, r: 6, g: 172, b: 214},
      {value: 9.2, r: 16, g: 185, b: 129},
      {value: 10.8, r: 132, g: 204, b: 22},
      {value: 12.2, r: 250, g: 204, b: 21},
      {value: 13.8, r: 249, g: 115, b: 22},
      {value: 15.2, r: 220, g: 38, b: 38},
      {value: 17.0, r: 162, g: 28, b: 175},
    ],
    ticks: [
      {value: 4.8, label: '5s'},
      {value: 6.2, label: '6s'},
      {value: 7.8, label: '8s'},
      {value: 9.2, label: '9s'},
      {value: 10.8, label: '11s'},
      {value: 12.2, label: '12s'},
      {value: 13.8, label: '14s'},
      {value: 15.2, label: '15s'},
      {value: 16.8, label: '16s+'},
    ],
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
