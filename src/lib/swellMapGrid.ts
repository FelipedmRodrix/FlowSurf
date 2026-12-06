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

export interface ColorStop {
  value: number;
  r: number;
  g: number;
  b: number;
  label?: string;
}

/**
 * Classic oceanographic swell & wave color scales (inspired by Surfguru / WW3):
 * Deep Indigo/Blue -> Cyan -> Sea Green -> Lime -> Yellow -> Orange -> Red -> Crimson/Magenta
 */
export const COLOR_SCALES: Record<
  SwellMapMetric,
  {
    unit: string;
    title: string;
    stops: ColorStop[];
    ticks: {value: number; label: string}[];
  }
> = {
  height: {
    unit: 'm',
    title: 'Altura das Ondas (metros)',
    stops: [
      {value: 0.3, r: 22, g: 38, b: 176}, // Deep indigo
      {value: 0.8, r: 26, g: 102, b: 214}, // Royal blue
      {value: 1.3, r: 24, g: 168, b: 214}, // Ocean cyan
      {value: 1.8, r: 34, g: 186, b: 152}, // Turquoise-green
      {value: 2.3, r: 62, g: 184, b: 92}, // Emerald green
      {value: 2.9, r: 126, g: 204, b: 64}, // Lime green
      {value: 3.4, r: 212, g: 216, b: 48}, // Yellow-lime
      {value: 4.0, r: 245, g: 184, b: 36}, // Warm amber
      {value: 4.6, r: 242, g: 118, b: 28}, // Deep orange
      {value: 5.5, r: 224, g: 42, b: 38}, // Red
      {value: 7.0, r: 156, g: 22, b: 68}, // Dark crimson
      {value: 9.0, r: 194, g: 52, b: 156}, // Magenta-purple
    ],
    ticks: [
      {value: 0.5, label: '0.5'},
      {value: 1.0, label: '1.0'},
      {value: 1.5, label: '1.5'},
      {value: 2.0, label: '2.0'},
      {value: 2.5, label: '2.5'},
      {value: 3.0, label: '3.0'},
      {value: 3.5, label: '3.5'},
      {value: 4.0, label: '4.0'},
      {value: 5.0, label: '5.0'},
      {value: 6.5, label: '6+'},
    ],
  },
  power: {
    unit: 'kJ',
    title: 'Potência da Ondulação (kJ)',
    stops: [
      {value: 40, r: 22, g: 38, b: 176}, // Deep indigo
      {value: 140, r: 26, g: 104, b: 214}, // Royal blue
      {value: 280, r: 24, g: 172, b: 212}, // Ocean cyan
      {value: 460, r: 36, g: 188, b: 148}, // Turquoise-green
      {value: 700, r: 68, g: 188, b: 86}, // Emerald green
      {value: 1000, r: 136, g: 206, b: 58}, // Lime green
      {value: 1350, r: 218, g: 216, b: 46}, // Yellow-lime
      {value: 1750, r: 246, g: 176, b: 34}, // Warm amber
      {value: 2250, r: 240, g: 108, b: 28}, // Deep orange
      {value: 2900, r: 222, g: 40, b: 40}, // Red
      {value: 3800, r: 162, g: 24, b: 86}, // Crimson
      {value: 4800, r: 192, g: 52, b: 154}, // Magenta
    ],
    ticks: [
      {value: 50, label: '50'},
      {value: 150, label: '150'},
      {value: 300, label: '300'},
      {value: 500, label: '500'},
      {value: 800, label: '800'},
      {value: 1200, label: '1.2k'},
      {value: 1800, label: '1.8k'},
      {value: 2500, label: '2.5k'},
      {value: 3500, label: '3.5k+'},
    ],
  },
  period: {
    unit: 's',
    title: 'Período do Swell (segundos)',
    stops: [
      {value: 3.5, r: 28, g: 52, b: 176},
      {value: 5.5, r: 24, g: 136, b: 214},
      {value: 7.5, r: 34, g: 188, b: 168},
      {value: 9.5, r: 76, g: 196, b: 84},
      {value: 11.5, r: 206, g: 214, b: 48},
      {value: 13.5, r: 246, g: 146, b: 30},
      {value: 15.5, r: 224, g: 42, b: 46},
      {value: 18.0, r: 172, g: 34, b: 142},
    ],
    ticks: [
      {value: 4, label: '4s'},
      {value: 6, label: '6s'},
      {value: 8, label: '8s'},
      {value: 10, label: '10s'},
      {value: 12, label: '12s'},
      {value: 14, label: '14s'},
      {value: 16, label: '16s+'},
    ],
  },
};

export function sampleColorScale(
  metric: SwellMapMetric,
  value: number
): [number, number, number] {
  const stops = COLOR_SCALES[metric].stops;
  if (value <= stops[0].value) {
    return [stops[0].r, stops[0].g, stops[0].b];
  }
  const last = stops[stops.length - 1];
  if (value >= last.value) {
    return [last.r, last.g, last.b];
  }

  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    if (value >= a.value && value <= b.value) {
      const t = (value - a.value) / Math.max(0.0001, b.value - a.value);
      return [
        Math.round(a.r + (b.r - a.r) * t),
        Math.round(a.g + (b.g - a.g) * t),
        Math.round(a.b + (b.b - a.b) * t),
      ];
    }
  }
  return [last.r, last.g, last.b];
}

export function buildCssGradientForMetric(metric: SwellMapMetric): string {
  const ticks = COLOR_SCALES[metric].ticks;
  const count = ticks.length;
  if (count <= 1) return 'linear-gradient(to right, rgb(22, 38, 176), rgb(192, 52, 154))';
  const parts = ticks.map((tick, idx) => {
    const [r, g, b] = sampleColorScale(metric, tick.value);
    const pct = ((idx / (count - 1)) * 100).toFixed(1);
    return `rgb(${r}, ${g}, ${b}) ${pct}%`;
  });
  return `linear-gradient(to right, ${parts.join(', ')})`;
}
