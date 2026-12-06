import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Play,
  Pause,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  ArrowUp,
  X,
} from 'lucide-react';
import type {DayForecast} from '../types/surf.ts';
import {
  FORTALEZA_OFFSHORE_ANCHOR,
  cardinalToPtBr,
  degToCardinal,
  normalizeDeg,
} from '../engine/index.ts';
import {
  ATLANTIC_GRID_COORDS,
  COLOR_SCALES,
  MAP_BOUNDS,
  fetchRegionalOceanGrid,
  getColorBandIndex,
  loadCachedOceanGrid,
  sampleColorBand,
  sampleOceanFieldAt,
  type InterpolatedOceanCell,
  type RegionalOceanGridData,
  type SwellMapMetric,
} from '../lib/swellMapGrid.ts';

interface SwellForecastMapProps {
  /** Open-ocean Fortaleza 30-day reference forecast (Praia do Futuro, unshadowed by Mucuripe) */
  days: DayForecast[];
  /** Currently selected Fortaleza beach 30-day forecast from the deterministic surf engine */
  selectedSpotDays?: DayForecast[];
  selectedSpotName?: string;
  selectedDayIndex: number;
  onSelectDayIndex: (dayIndex: number) => void;
  theme: 'dark' | 'light';
  refreshSignal?: number;
}

const VIEW_W = 510;
const VIEW_H = 450;
const FIELD_W = 204;
const FIELD_H = 180;
const HOUR_SLOTS = [6, 12, 18] as const;

const FORTALEZA_COORDS = {lat: -3.72, lon: -38.52} as const;
const FORTALEZA_OFFSHORE_COORDS = FORTALEZA_OFFSHORE_ANCHOR;

function lonToX(lon: number): number {
  return (
    ((lon - MAP_BOUNDS.lonMin) / (MAP_BOUNDS.lonMax - MAP_BOUNDS.lonMin)) *
    VIEW_W
  );
}

function latToY(lat: number): number {
  return (
    ((MAP_BOUNDS.latMax - lat) / (MAP_BOUNDS.latMax - MAP_BOUNDS.latMin)) *
    VIEW_H
  );
}

function xToLon(x: number): number {
  return (
    MAP_BOUNDS.lonMin +
    (x / VIEW_W) * (MAP_BOUNDS.lonMax - MAP_BOUNDS.lonMin)
  );
}

function yToLat(y: number): number {
  return (
    MAP_BOUNDS.latMax -
    (y / VIEW_H) * (MAP_BOUNDS.latMax - MAP_BOUNDS.latMin)
  );
}

function coordsToSvgPoints(coords: readonly [number, number][]): string {
  return coords
    .map(([lon, lat]) => `${lonToX(lon).toFixed(1)},${latToY(lat).toFixed(1)}`)
    .join(' ');
}

function coordsToSvgPath(coords: readonly [number, number][]): string {
  if (coords.length === 0) return '';
  return coords
    .map(
      ([lon, lat], i) =>
        `${i === 0 ? 'M' : 'L'}${lonToX(lon).toFixed(1)} ${latToY(lat).toFixed(1)}`
    )
    .join(' ');
}

// Accurate Northeast Brazil coastline from PA/MA border (-46°W) to northern Bahia (-12°S)
const NE_BRAZIL_COAST_COORDS: readonly [number, number][] = [
  [-46.0, -1.15],
  [-45.65, -1.25],
  [-45.25, -1.35],
  [-44.85, -1.55],
  [-44.55, -2.05],
  [-44.3, -2.45],
  [-43.95, -2.5],
  [-43.45, -2.38],
  [-43.1, -2.55],
  [-42.55, -2.72],
  [-41.82, -2.75],
  [-41.55, -2.85],
  [-41.25, -2.92],
  [-40.85, -2.88],
  [-40.51, -2.79],
  [-40.05, -2.88],
  [-39.65, -3.08],
  [-39.25, -3.22],
  [-38.98, -3.41],
  [-38.8, -3.55],
  [-38.52, -3.72], // Fortaleza
  [-38.3, -3.88],
  [-38.05, -4.12],
  [-37.75, -4.43],
  [-37.35, -4.71],
  [-37.25, -4.83],
  [-36.98, -4.95],
  [-36.55, -5.08],
  [-36.05, -5.1],
  [-35.46, -5.2], // Touros / RN corner
  [-35.28, -5.45],
  [-35.2, -5.79], // Natal
  [-35.04, -6.23],
  [-34.96, -6.49],
  [-34.86, -6.96],
  [-34.79, -7.15], // João Pessoa
  [-34.82, -7.55],
  [-34.87, -8.05], // Recife
  [-35.0, -8.5],
  [-35.15, -8.91],
  [-35.28, -9.12],
  [-35.73, -9.66], // Maceió
  [-36.05, -10.12],
  [-36.39, -10.5],
  [-36.82, -10.76],
  [-37.07, -10.91], // Aracaju
  [-37.38, -11.45],
  [-37.65, -12.0],
];

const NE_BRAZIL_LAND_POLYGON: readonly [number, number][] = [
  ...NE_BRAZIL_COAST_COORDS,
  [-46.0, -12.0],
  [-46.0, -1.15],
];

// Inland Northeast state borders
const STATE_BORDERS: readonly (readonly [number, number][])[] = [
  // MA / PI
  [
    [-41.82, -2.75],
    [-42.15, -3.55],
    [-42.8, -4.8],
    [-42.85, -5.2],
    [-43.35, -6.25],
    [-44.05, -7.15],
    [-45.1, -8.35],
    [-45.95, -9.75],
    [-46.0, -10.15],
  ],
  // PI / CE
  [
    [-41.25, -2.92],
    [-41.35, -3.95],
    [-41.15, -4.95],
    [-40.95, -5.95],
    [-40.75, -6.85],
    [-40.55, -7.45],
  ],
  // CE / RN
  [
    [-37.25, -4.83],
    [-37.65, -5.45],
    [-38.05, -5.95],
    [-38.35, -6.3],
    [-38.55, -6.48],
  ],
  // CE / PB
  [
    [-38.55, -6.48],
    [-38.62, -6.95],
    [-38.55, -7.3],
  ],
  // CE / PE
  [
    [-38.55, -7.3],
    [-39.05, -7.65],
    [-39.85, -7.5],
    [-40.55, -7.45],
  ],
  // RN / PB
  [
    [-34.96, -6.49],
    [-35.75, -6.55],
    [-36.55, -6.85],
    [-37.35, -6.6],
    [-38.1, -6.3],
    [-38.55, -6.48],
  ],
  // PB / PE
  [
    [-34.82, -7.55],
    [-35.65, -7.55],
    [-36.55, -7.9],
    [-37.35, -7.75],
    [-38.05, -7.55],
    [-38.55, -7.3],
  ],
  // PE / AL
  [
    [-35.15, -8.91],
    [-35.75, -8.95],
    [-36.55, -9.25],
    [-37.25, -9.05],
    [-37.9, -9.45],
  ],
  // AL / SE
  [
    [-36.39, -10.5],
    [-36.85, -10.15],
    [-37.45, -9.75],
    [-37.9, -9.45],
  ],
  // SE / BA
  [
    [-37.38, -11.45],
    [-37.95, -11.15],
    [-38.15, -10.55],
    [-38.22, -9.9],
    [-37.9, -9.45],
  ],
  // PI / PE
  [
    [-40.55, -7.45],
    [-41.05, -8.3],
    [-41.15, -9.1],
  ],
  // PE / BA
  [
    [-37.9, -9.45],
    [-38.75, -9.05],
    [-39.75, -8.85],
    [-40.5, -9.4],
    [-41.15, -9.1],
  ],
  // PI / BA
  [
    [-41.15, -9.1],
    [-42.3, -9.7],
    [-43.45, -10.2],
    [-44.6, -10.8],
    [-45.95, -10.25],
    [-46.0, -10.15],
  ],
];

const STATE_LABELS: readonly {code: string; lon: number; lat: number}[] = [
  {code: 'MA', lon: -44.45, lat: -4.85},
  {code: 'PI', lon: -42.35, lat: -6.9},
  {code: 'CE', lon: -39.55, lat: -5.25},
  {code: 'RN', lon: -36.45, lat: -5.75},
  {code: 'PB', lon: -36.55, lat: -7.15},
  {code: 'PE', lon: -37.2, lat: -8.35},
  {code: 'AL', lon: -36.4, lat: -9.6},
  {code: 'SE', lon: -37.4, lat: -10.65},
  {code: 'BA', lon: -41.4, lat: -10.95},
];

// Point-in-polygon check (lon, lat) so clicking on land doesn't drop an ocean probe pin
function isPointOnLand(lon: number, lat: number): boolean {
  const poly = NE_BRAZIL_LAND_POLYGON;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    const intersect =
      yi > lat !== yj > lat &&
      lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

// Precompute normalized IDW interpolation weights once for lightning-fast (<2ms) canvas frames
let cachedIdwWeights: Float32Array | null = null;
function getPrecomputedIdwWeights(): Float32Array {
  if (cachedIdwWeights) return cachedIdwWeights;
  const numPts = ATLANTIC_GRID_COORDS.length;
  const weights = new Float32Array(FIELD_W * FIELD_H * numPts);

  for (let py = 0; py < FIELD_H; py++) {
    const lat =
      MAP_BOUNDS.latMax -
      ((py + 0.5) / FIELD_H) * (MAP_BOUNDS.latMax - MAP_BOUNDS.latMin);
    for (let px = 0; px < FIELD_W; px++) {
      const lon =
        MAP_BOUNDS.lonMin +
        ((px + 0.5) / FIELD_W) * (MAP_BOUNDS.lonMax - MAP_BOUNDS.lonMin);
      const base = (py * FIELD_W + px) * numPts;
      let sum = 0;
      for (let i = 0; i < numPts; i++) {
        const dLat = lat - ATLANTIC_GRID_COORDS[i][0];
        const dLon = lon - ATLANTIC_GRID_COORDS[i][1];
        const distSq = dLat * dLat + dLon * dLon;
        const w = distSq < 0.0004 ? 2500 : 1 / Math.pow(distSq, 1.35);
        weights[base + i] = w;
        sum += w;
      }
      if (sum > 0) {
        const inv = 1 / sum;
        for (let i = 0; i < numPts; i++) {
          weights[base + i] *= inv;
        }
      }
    }
  }
  cachedIdwWeights = weights;
  return weights;
}

function getMetricValue(
  cell: InterpolatedOceanCell,
  metric: SwellMapMetric
): number {
  if (metric === 'power') return cell.energyKj;
  if (metric === 'period') return cell.swellPeriod;
  return cell.waveHeight;
}

function getPowerLabel(energyKj: number): string {
  if (energyKj >= 500) return 'Pesada';
  if (energyKj >= 220) return 'Forte';
  if (energyKj >= 75) return 'Moderada';
  return 'Fraca';
}

function formatDayShortPt(day: DayForecast): string {
  const short = (day.summary.dayOfWeekShort || '').replace('.', '').toUpperCase();
  const dd = day.summary.dateFormatted.split('/')[0] || '';
  return `${short} ${dd}`;
}

function formatDayBadgePt(day: DayForecast): string {
  const raw = (day.summary.dayOfWeekShort || '').replace('.', '');
  const cap = raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
  const dd = day.summary.dateFormatted.split('/')[0] || '';
  return `${cap} ${dd}`;
}

function getDefaultSlotForToday(): number {
  const fortHour = new Date(Date.now() - 3 * 3600 * 1000).getUTCHours();
  if (fortHour < 10) return 6;
  if (fortHour < 16) return 12;
  return 18;
}

export const SwellForecastMap: React.FC<SwellForecastMapProps> = ({
  days,
  selectedSpotDays,
  selectedSpotName = 'Fortaleza',
  selectedDayIndex,
  onSelectDayIndex,
  theme,
  refreshSignal = 0,
}) => {
  const [grid, setGrid] = useState<RegionalOceanGridData | null>(() =>
    loadCachedOceanGrid()
  );
  const [isLoadingGrid, setIsLoadingGrid] = useState<boolean>(!grid);
  const [gridError, setGridError] = useState<string | null>(null);

  const [metric, setMetric] = useState<SwellMapMetric>('power');
  const [selectedHour, setSelectedHour] = useState<number>(() =>
    selectedDayIndex === 0 ? getDefaultSlotForToday() : 12
  );
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [probePoint, setProbePoint] = useState<{
    lat: number;
    lon: number;
    xPct: number;
    yPct: number;
  } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const offscreenRef = useRef<HTMLCanvasElement | null>(null);
  const timelineScrollRef = useRef<HTMLDivElement | null>(null);
  const timelineItemRefs = useRef<Record<number, HTMLDivElement | null>>({});

  // Full 30-day timeline: Days 1–10 direct 20-point Open-Meteo Marine model, Days 11–30 real GFS 30d Atlantic projection
  const mapDays = days;

  const activeDayIndex = useMemo(() => {
    if (mapDays.length === 0) return 0;
    return Math.min(Math.max(0, selectedDayIndex), mapDays.length - 1);
  }, [mapDays.length, selectedDayIndex]);

  const activeDay = mapDays[activeDayIndex] || days[0];

  // Selected beach surf-engine hour for exact breaking-wave comparison below the map
  const activeSpotHour = useMemo(() => {
    const spotDay = selectedSpotDays?.[activeDayIndex] || activeDay;
    if (!spotDay) return null;
    return (
      spotDay.hours.find((h) => h.hour === selectedHour) ||
      spotDay.hours[12] ||
      spotDay.hours[0] ||
      null
    );
  }, [selectedSpotDays, activeDayIndex, activeDay, selectedHour]);

  const loadGrid = useCallback(async (force = false) => {
    setIsLoadingGrid(true);
    setGridError(null);
    try {
      const data = await fetchRegionalOceanGrid(force);
      setGrid(data);
    } catch {
      setGridError(
        'Não foi possível atualizar a grade oceânica agora. Exibindo dados costeiros.'
      );
    } finally {
      setIsLoadingGrid(false);
    }
  }, []);

  useEffect(() => {
    void loadGrid(refreshSignal > 0);
  }, [loadGrid, refreshSignal]);

  // Resolve exact hourly index in the 10-day Open-Meteo regional marine grid (returns -1 on days 11–30)
  const activeTimeIndex = useMemo(() => {
    if (!grid || !activeDay) return -1;
    const hourStr = String(selectedHour).padStart(2, '0');
    const targetIso = `${activeDay.dateKey}T${hourStr}:00`;
    const exact = grid.times.indexOf(targetIso);
    if (exact >= 0) {
      // Ensure this hour actually has non-null marine model values (Open-Meteo Marine stops around hour 237)
      const hasData = grid.points.some(
        (pt) => pt.totalEnergyKj[exact] !== null && pt.totalEnergyKj[exact] !== undefined
      );
      if (hasData) return exact;
    }
    return -1;
  }, [grid, activeDay, selectedHour]);

  const isDirectMarineFrame = activeTimeIndex >= 0;

  // Step forward/backward across (dayIndex, hourSlot) frames
  const stepFrame = useCallback(
    (delta: number) => {
      if (mapDays.length === 0) return;
      const slotsCount = HOUR_SLOTS.length;
      const totalFrames = mapDays.length * slotsCount;
      const curSlotIdx = Math.max(
        0,
        HOUR_SLOTS.indexOf(selectedHour as (typeof HOUR_SLOTS)[number])
      );
      const curFlat = activeDayIndex * slotsCount + curSlotIdx;
      const nextFlat = (curFlat + delta + totalFrames) % totalFrames;
      const nextDayIdx = Math.floor(nextFlat / slotsCount);
      const nextHour = HOUR_SLOTS[nextFlat % slotsCount];
      setSelectedHour(nextHour);
      if (nextDayIdx !== activeDayIndex) {
        onSelectDayIndex(nextDayIdx);
      }
    },
    [mapDays.length, selectedHour, activeDayIndex, onSelectDayIndex]
  );

  // Playback loop across days and hours
  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      stepFrame(1);
    }, 680);
    return () => window.clearInterval(timer);
  }, [isPlaying, stepFrame]);

  // Keep active day visible in the horizontal timeline WITHOUT ever scrolling the page vertically (prevents iOS fixed-bar desync)
  useEffect(() => {
    const container = timelineScrollRef.current;
    const el = timelineItemRefs.current[activeDayIndex];
    if (!container || !el) return;

    const elLeft = el.offsetLeft;
    const elRight = elLeft + el.offsetWidth;
    const viewLeft = container.scrollLeft;
    const viewRight = viewLeft + container.clientWidth;

    if (elLeft < viewLeft) {
      container.scrollTo({
        left: Math.max(0, elLeft - 8),
        behavior: isPlaying ? 'smooth' : 'auto',
      });
    } else if (elRight > viewRight) {
      container.scrollTo({
        left: elRight - container.clientWidth + 8,
        behavior: isPlaying ? 'smooth' : 'auto',
      });
    }
  }, [activeDayIndex, isPlaying]);

  // Fortaleza offshore reading for the active day & hour
  const fortalezaReading = useMemo(() => {
    return sampleOceanFieldAt({
      lat: FORTALEZA_OFFSHORE_COORDS.lat,
      lon: FORTALEZA_OFFSHORE_COORDS.lon,
      timeIndex: activeTimeIndex,
      grid,
      fallbackDay: activeDay,
      fallbackHour: selectedHour,
    });
  }, [activeTimeIndex, grid, activeDay, selectedHour]);

  // Optional user-tapped ocean point reading
  const probeReading = useMemo(() => {
    if (!probePoint) return null;
    return sampleOceanFieldAt({
      lat: probePoint.lat,
      lon: probePoint.lon,
      timeIndex: activeTimeIndex,
      grid,
      fallbackDay: activeDay,
      fallbackHour: selectedHour,
    });
  }, [probePoint, activeTimeIndex, grid, activeDay, selectedHour]);

  // Per-day Fortaleza reading for color badges inside the 30-day timeline strip
  const dayTimelineBadges = useMemo(() => {
    return mapDays.map((day) => {
      const targetIso = `${day.dateKey}T12:00`;
      let tIdx = grid ? grid.times.indexOf(targetIso) : -1;
      if (
        tIdx >= 0 &&
        grid &&
        !grid.points.some(
          (pt) => pt.totalEnergyKj[tIdx] !== null && pt.totalEnergyKj[tIdx] !== undefined
        )
      ) {
        tIdx = -1;
      }
      const cell = sampleOceanFieldAt({
        lat: FORTALEZA_OFFSHORE_COORDS.lat,
        lon: FORTALEZA_OFFSHORE_COORDS.lon,
        timeIndex: tIdx,
        grid,
        fallbackDay: day,
        fallbackHour: 12,
      });
      const val = getMetricValue(cell, metric);
      const [r, g, b] = sampleColorBand(metric, val);
      return {
        cell,
        isDirect: tIdx >= 0,
        colorRgb: `rgb(${r}, ${g}, ${b})`,
      };
    });
  }, [mapDays, grid, metric]);

  // Render smooth oceanographic heatmap + crisp directional swell arrows onto Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(VIEW_W * dpr);
    const targetH = Math.round(VIEW_H * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    if (!offscreenRef.current) {
      const off = document.createElement('canvas');
      off.width = FIELD_W;
      off.height = FIELD_H;
      offscreenRef.current = off;
    }
    const offCanvas = offscreenRef.current;
    const offCtx = offCanvas.getContext('2d');
    if (!offCtx) return;

    const imgData = offCtx.createImageData(FIELD_W, FIELD_H);
    const pixels = imgData.data;
    const bandIndices = new Uint8Array(FIELD_W * FIELD_H);
    const bands = COLOR_SCALES[metric].bands;

    const hasRealGridFrame =
      Boolean(grid) &&
      activeTimeIndex >= 0 &&
      activeTimeIndex < (grid?.times.length ?? 0);

    if (hasRealGridFrame && grid) {
      const weights = getPrecomputedIdwWeights();
      const numPts = grid.points.length;

      // Extract real 3-partition values once for this timestamp (matching 1.9624 * H^2 * T^2 physics)
      const ptVal = new Float32Array(numPts);
      const ptValid = new Uint8Array(numPts);

      for (let i = 0; i < numPts; i++) {
        const pt = grid.points[i];
        const raw =
          metric === 'power'
            ? pt.totalEnergyKj[activeTimeIndex]
            : metric === 'period'
              ? pt.dominantSwellPeriod[activeTimeIndex]
              : pt.waveHeight[activeTimeIndex];
        if (raw != null && Number.isFinite(raw)) {
          ptVal[i] = raw;
          ptValid[i] = 1;
        }
      }

      for (let idx = 0; idx < FIELD_W * FIELD_H; idx++) {
        const base = idx * numPts;
        let wSum = 0;
        let valSum = 0;
        for (let i = 0; i < numPts; i++) {
          if (!ptValid[i]) continue;
          const w = weights[base + i];
          wSum += w;
          valSum += ptVal[i] * w;
        }
        const val = wSum > 0 ? valSum / wSum : metric === 'power' ? 60 : metric === 'period' ? 6 : 0.8;
        bandIndices[idx] = getColorBandIndex(metric, val);
      }
    } else {
      for (let py = 0; py < FIELD_H; py++) {
        const lat =
          MAP_BOUNDS.latMax -
          ((py + 0.5) / FIELD_H) * (MAP_BOUNDS.latMax - MAP_BOUNDS.latMin);
        for (let px = 0; px < FIELD_W; px++) {
          const lon =
            MAP_BOUNDS.lonMin +
            ((px + 0.5) / FIELD_W) * (MAP_BOUNDS.lonMax - MAP_BOUNDS.lonMin);
          const cell = sampleOceanFieldAt({
            lat,
            lon,
            timeIndex: -1,
            grid: null,
            fallbackDay: activeDay,
            fallbackHour: selectedHour,
          });
          const val = getMetricValue(cell, metric);
          bandIndices[py * FIELD_W + px] = getColorBandIndex(metric, val);
        }
      }
    }

    // Fill clean edge-to-edge oceanographic color bands (matching Surfguru clarity)
    for (let idx = 0; idx < FIELD_W * FIELD_H; idx++) {
      const band = bands[bandIndices[idx]];
      const p4 = idx * 4;
      pixels[p4] = band.r;
      pixels[p4 + 1] = band.g;
      pixels[p4 + 2] = band.b;
      pixels[p4 + 3] = 255;
    }

    offCtx.putImageData(imgData, 0, 0);

    // Draw clean ocean color field
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(offCanvas, 0, 0, VIEW_W, VIEW_H);

    // Draw sleek crisp black swell direction arrows (filled arrowhead, Surfguru style)
    const cols = 12;
    const rows = 11;
    const cellW = VIEW_W / cols;
    const cellH = VIEW_H / rows;

    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const cx = (col + 0.5) * cellW;
        const cy = (row + 0.5) * cellH;
        const lon = xToLon(cx);
        const lat = yToLat(cy);

        if (isPointOnLand(lon, lat)) continue;

        const cell = sampleOceanFieldAt({
          lat,
          lon,
          timeIndex: activeTimeIndex,
          grid,
          fallbackDay: activeDay,
          fallbackHour: selectedHour,
        });

        // Swell comes FROM swellDirectionDeg -> travels TOWARD swellDirectionDeg + 180°
        const travelDeg = normalizeDeg(cell.swellDirectionDeg + 180);
        const travelRad = (travelDeg * Math.PI) / 180;
        const dx = Math.sin(travelRad);
        const dy = -Math.cos(travelRad);

        const len = Math.max(10.5, Math.min(16, 9 + cell.waveHeight * 2.5));
        const half = len * 0.5;
        const x1 = cx - dx * half;
        const y1 = cy - dy * half;
        const x2 = cx + dx * half;
        const y2 = cy + dy * half;

        const headLen = 5.2;
        const headHalfW = 2.6;
        const angle = Math.atan2(y2 - y1, x2 - x1);
        const cosA = Math.cos(angle);
        const sinA = Math.sin(angle);
        const baseX = x2 - headLen * cosA;
        const baseY = y2 - headLen * sinA;
        const lx = baseX - headHalfW * sinA;
        const ly = baseY + headHalfW * cosA;
        const rx = baseX + headHalfW * sinA;
        const ry = baseY - headHalfW * cosA;

        // Clean solid dark shaft
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.9)';
        ctx.lineWidth = 1.35;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(baseX, baseY);
        ctx.stroke();

        // Crisp filled triangular arrowhead
        ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
        ctx.beginPath();
        ctx.moveTo(x2, y2);
        ctx.lineTo(lx, ly);
        ctx.lineTo(rx, ry);
        ctx.closePath();
        ctx.fill();
      }
    }

    ctx.restore();
  }, [grid, activeTimeIndex, activeDay, selectedHour, metric]);

  const handleMapClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    const relY = (e.clientY - rect.top) / rect.height;
    const lon = xToLon(relX * VIEW_W);
    const lat = yToLat(relY * VIEW_H);

    if (isPointOnLand(lon, lat)) {
      setProbePoint(null);
      return;
    }

    setProbePoint({
      lat,
      lon,
      xPct: Math.max(2, Math.min(98, relX * 100)),
      yPct: Math.max(2, Math.min(98, relY * 100)),
    });
  };

  // Position marker on the discrete color band bar showing Fortaleza's active band
  const fortalezaBandIdx = useMemo(() => {
    const val = getMetricValue(fortalezaReading, metric);
    return getColorBandIndex(metric, val);
  }, [fortalezaReading, metric]);

  const fortalezaScalePct = useMemo(() => {
    const count = COLOR_SCALES[metric].bands.length;
    return ((fortalezaBandIdx + 0.5) / count) * 100;
  }, [fortalezaBandIdx, metric]);

  const landFill = theme === 'dark' ? '#1f2329' : '#ffffff';
  const landStroke = theme === 'dark' ? '#52525b' : '#334155';
  const borderStroke = theme === 'dark' ? '#3f3f46' : '#64748b';
  const stateLabelColor = theme === 'dark' ? '#a1a1aa' : '#334155';

  const scaleMeta = COLOR_SCALES[metric];

  const fortCardinal = degToCardinal(fortalezaReading.swellDirectionDeg);
  const fortSwellPt = cardinalToPtBr(fortCardinal);
  const fortTravelDeg = normalizeDeg(fortalezaReading.swellDirectionDeg + 180);

  return (
    <div className="space-y-4">
      {/* Main Oceanographic Map Card */}
      <section
        aria-label="Mapa interativo de ondulação e direção do swell"
        className="rounded-xl bg-[#faf7f2] dark:bg-[#22252a] border border-[#ded6c6] dark:border-zinc-800 p-4 sm:p-5 space-y-4"
      >
        {/* Header + Metric Switcher */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg sm:text-xl font-semibold text-zinc-900 dark:text-zinc-100 tracking-tight">
                Mapa de Ondulação
              </h1>
              {isLoadingGrid && (
                <RefreshCw className="w-3.5 h-3.5 text-zinc-500 animate-spin" />
              )}
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Potência do mar e direção do swell · Atlântico / Ceará
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Camada do mapa"
            className="inline-flex rounded-lg bg-[#efe9de] dark:bg-[#1a1c20] border border-[#ded6c6] dark:border-zinc-800 p-0.5 self-start sm:self-auto"
          >
            {(
              [
                {id: 'power', label: 'Potência (kJ)'},
                {id: 'height', label: 'Altura (m)'},
                {id: 'period', label: 'Período (s)'},
              ] as const
            ).map((opt) => {
              const active = metric === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setMetric(opt.id)}
                  className={`min-h-[32px] px-2.5 sm:px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-zinc-900 text-[#faf7f2] dark:bg-zinc-100 dark:text-zinc-950 font-semibold'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {gridError && (
          <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
            {gridError}
          </div>
        )}

        {/* Map Canvas + Geographic Coastline Vector Overlay */}
        <div
          data-no-ptr="true"
          onClick={handleMapClick}
          className="relative mx-auto w-full max-w-[580px] aspect-[17/15] rounded-xl overflow-hidden border border-[#d6cdbc] dark:border-zinc-700 bg-sky-950 select-none cursor-crosshair shadow-inner"
        >
          {/* Layer 1: Smooth Ocean Color Field + Directional Swell Arrows */}
          <canvas
            ref={canvasRef}
            className="absolute inset-0 w-full h-full block"
          />

          {/* Layer 2: Accurate Northeast Brazil Landmass, State Borders & Fortaleza Marker */}
          <svg
            viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full pointer-events-none"
            aria-hidden="true"
          >
            {/* Subtle ocean lat/lon reference grid */}
            <g
              stroke="rgba(255,255,255,0.18)"
              strokeWidth="0.7"
              strokeDasharray="3 4"
            >
              <line
                x1="0"
                y1={latToY(0)}
                x2={VIEW_W}
                y2={latToY(0)}
              />
              <line
                x1="0"
                y1={latToY(-5)}
                x2={VIEW_W}
                y2={latToY(-5)}
              />
              <line
                x1="0"
                y1={latToY(-10)}
                x2={VIEW_W}
                y2={latToY(-10)}
              />
              <line
                x1={lonToX(-40)}
                y1="0"
                x2={lonToX(-40)}
                y2={VIEW_H}
              />
              <line
                x1={lonToX(-35)}
                y1="0"
                x2={lonToX(-35)}
                y2={VIEW_H}
              />
            </g>

            {/* Equator label */}
            <text
              x={VIEW_W - 8}
              y={latToY(0) - 4}
              textAnchor="end"
              fill="rgba(255,255,255,0.72)"
              fontSize="8.5"
              fontFamily="JetBrains Mono, monospace"
            >
              0° Equador
            </text>

            {/* Northeast Brazil Landmass Mask */}
            <polygon
              points={coordsToSvgPoints(NE_BRAZIL_LAND_POLYGON)}
              fill={landFill}
            />

            {/* Inland State Borders */}
            <g
              fill="none"
              stroke={borderStroke}
              strokeWidth="1"
              strokeLinejoin="round"
            >
              {STATE_BORDERS.map((border, i) => (
                <path key={i} d={coordsToSvgPath(border)} />
              ))}
            </g>

            {/* Crisp Coastline Stroke */}
            <path
              d={coordsToSvgPath(NE_BRAZIL_COAST_COORDS)}
              fill="none"
              stroke={landStroke}
              strokeWidth="1.5"
              strokeLinejoin="round"
              strokeLinecap="round"
            />

            {/* State Abbreviations */}
            <g
              fill={stateLabelColor}
              fontSize="10.5"
              fontWeight="600"
              fontFamily="Inter, system-ui, sans-serif"
              textAnchor="middle"
            >
              {STATE_LABELS.map((st) => (
                <text
                  key={st.code}
                  x={lonToX(st.lon)}
                  y={latToY(st.lat)}
                >
                  {st.code}
                </text>
              ))}
            </g>

            {/* Fortaleza Highlight Marker */}
            <g>
              <circle
                cx={lonToX(FORTALEZA_COORDS.lon)}
                cy={latToY(FORTALEZA_COORDS.lat)}
                r="8.5"
                fill="rgba(15, 23, 42, 0.2)"
              />
              <circle
                cx={lonToX(FORTALEZA_COORDS.lon)}
                cy={latToY(FORTALEZA_COORDS.lat)}
                r="4"
                fill="#0f172a"
                stroke="#ffffff"
                strokeWidth="1.8"
              />
              <rect
                x={lonToX(FORTALEZA_COORDS.lon) - 66}
                y={latToY(FORTALEZA_COORDS.lat) + 6}
                width="62"
                height="16"
                rx="4"
                fill="rgba(15, 23, 42, 0.88)"
              />
              <text
                x={lonToX(FORTALEZA_COORDS.lon) - 35}
                y={latToY(FORTALEZA_COORDS.lat) + 17}
                textAnchor="middle"
                fill="#ffffff"
                fontSize="9.5"
                fontWeight="700"
                fontFamily="Inter, system-ui, sans-serif"
              >
                Fortaleza
              </text>
            </g>
          </svg>

          {/* Optional tapped ocean point pin */}
          {probePoint && (
            <div
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 z-10"
              style={{left: `${probePoint.xPct}%`, top: `${probePoint.yPct}%`}}
            >
              <span className="block w-3.5 h-3.5 rounded-full border-2 border-white bg-zinc-950 shadow-md" />
            </div>
          )}

          {/* Top-left probe readout when user taps ocean */}
          {probePoint && probeReading && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute top-2.5 left-2.5 z-30 max-w-[230px]"
            >
              <div className="rounded-lg bg-zinc-950/90 text-white border border-white/15 backdrop-blur-xs px-3 py-2 shadow-lg space-y-1">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-300">
                    Ponto no Mar
                  </span>
                  <button
                    type="button"
                    onClick={() => setProbePoint(null)}
                    aria-label="Fechar leitura do ponto"
                    className="p-0.5 rounded hover:bg-white/15 cursor-pointer"
                  >
                    <X className="w-3 h-3 text-zinc-300" />
                  </button>
                </div>
                <div className="flex items-baseline gap-2 font-mono">
                  <span className="text-sm font-bold tabular-nums">
                    {probeReading.energyKj} kJ
                  </span>
                  <span className="text-xs text-zinc-300 tabular-nums">
                    {probeReading.waveHeight.toFixed(1).replace('.', ',')}m ·{' '}
                    {probeReading.swellPeriod.toFixed(0)}s
                  </span>
                </div>
                <div className="text-[11px] text-zinc-300">
                  Swell de{' '}
                  <strong className="text-white font-semibold">
                    {cardinalToPtBr(
                      degToCardinal(probeReading.swellDirectionDeg)
                    )}
                  </strong>
                </div>
              </div>
            </div>
          )}

          {/* Subtle tap hint at bottom-left so it never overlaps the top-right provenance badge */}
          {!probePoint && (
            <div className="pointer-events-none absolute bottom-2.5 left-2.5 z-20 rounded-md bg-zinc-950/65 text-white/90 border border-white/10 backdrop-blur-xs px-2 py-0.5 text-[10px] font-medium">
              Toque no mar para medir
            </div>
          )}

          {/* Top-right honest data-provenance badge: Direct 10d Marine Model vs Extended 30d GFS Wind Projection */}
          <div className="pointer-events-none absolute top-2.5 right-2.5 z-20">
            <div
              className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[10px] font-mono font-semibold backdrop-blur-xs shadow-xs ${
                isDirectMarineFrame
                  ? 'bg-zinc-950/75 text-emerald-200 border-emerald-400/35'
                  : isLoadingGrid && activeDayIndex < 10
                    ? 'bg-zinc-950/75 text-sky-200 border-sky-400/35'
                    : 'bg-zinc-950/82 text-amber-200 border-amber-400/45'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  isDirectMarineFrame
                    ? 'bg-emerald-400'
                    : isLoadingGrid && activeDayIndex < 10
                      ? 'bg-sky-400 animate-pulse'
                      : 'bg-amber-400'
                }`}
              />
              {isDirectMarineFrame
                ? `Modelo Marítimo · Dia ${activeDayIndex + 1}/${mapDays.length}`
                : isLoadingGrid && activeDayIndex < 10
                  ? 'Carregando grade marítima...'
                  : `Tendência GFS 30d · Dia ${activeDayIndex + 1}/${mapDays.length}`}
            </div>
          </div>

          {/* Bottom-right Live Day & Hour Badge (matches Surfguru clarity in FlowSurf styling) */}
          {activeDay && (
            <div className="pointer-events-none absolute bottom-2.5 right-2.5 z-20 rounded-lg overflow-hidden border border-white/20 shadow-md font-mono text-center min-w-[82px]">
              <div className="bg-white/95 text-zinc-950 text-[11px] font-bold px-2.5 py-0.5 tracking-tight">
                {formatDayBadgePt(activeDay)}
              </div>
              <div className="bg-zinc-950/92 text-white text-[11px] font-semibold px-2.5 py-0.5 tabular-nums">
                {String(selectedHour).padStart(2, '0')}:00h
              </div>
            </div>
          )}
        </div>

        {/* Continuous Color Scale Legend Bar */}
        <div className="mx-auto w-full max-w-[580px] space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-zinc-700 dark:text-zinc-300">
              {scaleMeta.title}
            </span>
            <span className="font-mono text-zinc-500 dark:text-zinc-400 tabular-nums">
              Fortaleza:{' '}
              <strong className="text-zinc-900 dark:text-zinc-100">
                {metric === 'power'
                  ? `${fortalezaReading.energyKj} kJ`
                  : metric === 'period'
                    ? `${fortalezaReading.swellPeriod.toFixed(1).replace('.', ',')}s`
                    : `${fortalezaReading.waveHeight.toFixed(1).replace('.', ',')}m`}
              </strong>
            </span>
          </div>

          <div className="relative pt-1.5">
            {/* Marker showing where Fortaleza sits on the scale */}
            <div
              className="pointer-events-none absolute top-0 -translate-x-1/2 transition-all duration-300"
              style={{left: `${fortalezaScalePct}%`}}
            >
              <div className="w-0 h-0 border-l-[5px] border-r-[5px] border-t-[6px] border-l-transparent border-r-transparent border-t-zinc-900 dark:border-t-zinc-100" />
            </div>

            <div
              className="h-7 rounded-md overflow-hidden border border-black/15 dark:border-white/15 grid"
              style={{
                gridTemplateColumns: `repeat(${scaleMeta.bands.length}, minmax(0, 1fr))`,
              }}
            >
              {scaleMeta.bands.map((band, idx) => {
                const isFortBand = idx === fortalezaBandIdx;
                // On narrow mobile screens, skip penultimate label so last two ticks never touch
                const isLast = idx === scaleMeta.bands.length - 1;
                const isPenultimate = idx === scaleMeta.bands.length - 2;
                const showLabelOnMobile =
                  isLast || (idx % 2 === 0 && !isPenultimate);
                return (
                  <div
                    key={band.label}
                    className={`flex items-center justify-center text-[8.5px] sm:text-[10px] font-mono font-bold tabular-nums ${
                      band.darkText
                        ? 'text-zinc-950'
                        : 'text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.65)]'
                    } ${
                      isFortBand
                        ? 'ring-2 ring-inset ring-zinc-950 dark:ring-white'
                        : ''
                    }`}
                    style={{
                      backgroundColor: `rgb(${band.r}, ${band.g}, ${band.b})`,
                    }}
                  >
                    <span className={showLabelOnMobile ? 'inline' : 'hidden sm:inline'}>
                      {band.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Play/Pause + Horizontal Day & Hour Timeline Scrubber */}
        <div
          data-no-ptr="true"
          className="mx-auto w-full max-w-[580px] pt-1 flex items-stretch gap-2"
        >
          {/* Playback Controls */}
          <div className="flex flex-col items-center justify-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setIsPlaying((prev) => !prev)}
              aria-label={isPlaying ? 'Pausar animação' : 'Animar dias'}
              title={isPlaying ? 'Pausar animação' : 'Animar dias'}
              className={`w-11 h-11 rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
                isPlaying
                  ? 'bg-zinc-900 text-[#faf7f2] border-zinc-900 dark:bg-zinc-100 dark:text-zinc-950 dark:border-zinc-100'
                  : 'bg-[#f2ede4] dark:bg-[#1a1c20] border-[#ded6c6] dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 hover:bg-[#e8e1d3] dark:hover:bg-zinc-800'
              }`}
            >
              {isPlaying ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current ml-0.5" />
              )}
            </button>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setIsPlaying(false);
                  stepFrame(-1);
                }}
                aria-label="Horário anterior"
                className="w-5 h-5 rounded border border-[#ded6c6] dark:border-zinc-700 bg-[#f2ede4] dark:bg-[#1a1c20] text-zinc-700 dark:text-zinc-300 flex items-center justify-center hover:bg-[#e8e1d3] dark:hover:bg-zinc-800 cursor-pointer"
              >
                <ChevronLeft className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsPlaying(false);
                  stepFrame(1);
                }}
                aria-label="Próximo horário"
                className="w-5 h-5 rounded border border-[#ded6c6] dark:border-zinc-700 bg-[#f2ede4] dark:bg-[#1a1c20] text-zinc-700 dark:text-zinc-300 flex items-center justify-center hover:bg-[#e8e1d3] dark:hover:bg-zinc-800 cursor-pointer"
              >
                <ChevronRight className="w-3 h-3" />
              </button>
            </div>
          </div>

          {/* Scrollable 30-Day Cards with Hour Slots (06h · 12h · 18h) */}
          <div
            ref={timelineScrollRef}
            className="relative flex-1 flex items-stretch gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
          >
            {mapDays.map((day, idx) => {
              const isDaySelected = idx === activeDayIndex;
              const badge = dayTimelineBadges[idx];
              const prevBadge = idx > 0 ? dayTimelineBadges[idx - 1] : null;
              const showExtendedDivider =
                idx > 0 && Boolean(prevBadge?.isDirect) && !badge?.isDirect;
              const dayTitle =
                idx === 0
                  ? 'HOJE'
                  : idx === 1
                    ? 'AMANHÃ'
                    : formatDayShortPt(day);

              return (
                <React.Fragment key={day.dateKey}>
                  {showExtendedDivider && (
                    <div
                      className="shrink-0 flex flex-col items-center justify-center px-1.5 rounded-lg border border-dashed border-amber-500/45 bg-amber-500/10 text-[9px] font-mono font-semibold text-amber-900 dark:text-amber-200 text-center leading-tight"
                      title="A partir do dia 11 a ondulação é projetada pelo vento real do modelo GFS 30 dias no Atlântico"
                    >
                      <span>GFS</span>
                      <span>30d</span>
                    </div>
                  )}
                  <div
                    ref={(el) => {
                      timelineItemRefs.current[idx] = el;
                    }}
                    className={`shrink-0 rounded-xl border px-2 py-1.5 flex flex-col justify-between min-w-[104px] transition-colors ${
                      isDaySelected
                        ? 'bg-zinc-900 text-[#faf7f2] border-zinc-900 dark:bg-zinc-100 dark:text-zinc-950 dark:border-zinc-100'
                        : 'bg-[#f2ede4] dark:bg-[#1a1c20] border-[#ded6c6] dark:border-zinc-800 text-zinc-800 dark:text-zinc-200'
                    }`}
                  >
                    {/* Hour buttons row */}
                    <div className="flex items-center justify-between gap-1">
                      {HOUR_SLOTS.map((hr) => {
                        const isSlotActive = isDaySelected && selectedHour === hr;
                        return (
                          <button
                            key={hr}
                            type="button"
                            onClick={() => {
                              setIsPlaying(false);
                              setSelectedHour(hr);
                              onSelectDayIndex(idx);
                            }}
                            className={`px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums transition-colors cursor-pointer ${
                              isSlotActive
                                ? 'bg-white text-zinc-950 dark:bg-zinc-950 dark:text-white font-bold shadow-xs'
                                : isDaySelected
                                  ? 'text-zinc-300 dark:text-zinc-600 hover:text-white dark:hover:text-zinc-950'
                                  : 'text-zinc-500 dark:text-zinc-400 hover:bg-black/5 dark:hover:bg-white/10'
                            }`}
                          >
                            {hr}h
                          </button>
                        );
                      })}
                    </div>

                    {/* Day label + color dot matching map scale */}
                    <button
                      type="button"
                      onClick={() => {
                        setIsPlaying(false);
                        onSelectDayIndex(idx);
                      }}
                      className="mt-1.5 flex items-center justify-between gap-1.5 text-left cursor-pointer"
                    >
                      <span className="text-[11px] font-semibold tracking-tight whitespace-nowrap">
                        {dayTitle}
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono text-[10px] tabular-nums opacity-85">
                        <span
                          className="w-2 h-2 rounded-full shrink-0 border border-black/20"
                          style={{backgroundColor: badge?.colorRgb}}
                        />
                        {metric === 'power'
                          ? `${badge?.cell.energyKj ?? 0}`
                          : metric === 'period'
                            ? `${(badge?.cell.swellPeriod ?? 0).toFixed(0)}s`
                            : `${(badge?.cell.waveHeight ?? 0).toFixed(1).replace('.', ',')}m`}
                      </span>
                    </button>
                  </div>
                </React.Fragment>
              );
            })}
          </div>
        </div>
      </section>

      {/* Fortaleza Offshore + Engine Breaking Wave Comparison Strip */}
      <section
        aria-label="Leitura real da ondulação em Fortaleza e na arrebentação"
        className="grid grid-cols-2 sm:grid-cols-4 gap-2.5"
      >
        <div className="rounded-xl bg-[#faf7f2] dark:bg-[#22252a] border border-[#ded6c6] dark:border-zinc-800 p-3.5">
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
            Potência em Alto-Mar
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-lg font-mono font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
              {fortalezaReading.energyKj} kJ
            </span>
          </div>
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
            {getPowerLabel(fortalezaReading.energyKj)} ·{' '}
            {fortalezaReading.waveHeight.toFixed(1).replace('.', ',')}m no mar
          </div>
        </div>

        <div className="rounded-xl bg-[#faf7f2] dark:bg-[#22252a] border border-[#ded6c6] dark:border-zinc-800 p-3.5">
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
            Na Arrebentação · {selectedSpotName}
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-lg font-mono font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
              {activeSpotHour
                ? `${activeSpotHour.waveEnergyKj} kJ`
                : '--'}
            </span>
            {activeSpotHour && (
              <span className="text-xs font-mono text-zinc-500 dark:text-zinc-400 tabular-nums">
                ({activeSpotHour.waveHeight.toFixed(1).replace('.', ',')}m)
              </span>
            )}
          </div>
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
            {activeSpotHour
              ? `${activeSpotHour.condition} · Nota ${activeSpotHour.score100 ?? Math.round(activeSpotHour.qualityScore * 10)}/100`
              : 'Motor costeiro'}
          </div>
        </div>

        <div className="rounded-xl bg-[#faf7f2] dark:bg-[#22252a] border border-[#ded6c6] dark:border-zinc-800 p-3.5">
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
            Período Dominante
          </div>
          <div className="mt-1 text-lg font-mono font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
            {fortalezaReading.swellPeriod.toFixed(1).replace('.', ',')}s
          </div>
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
            {fortalezaReading.swellPeriod >= 11
              ? 'Ondulação longa'
              : fortalezaReading.swellPeriod >= 8
                ? 'Período médio'
                : 'Vaga curta'}
          </div>
        </div>

        <div className="rounded-xl bg-[#faf7f2] dark:bg-[#22252a] border border-[#ded6c6] dark:border-zinc-800 p-3.5">
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
            Lado do Swell
          </div>
          <div className="mt-1 flex items-center gap-1.5">
            <span className="text-base font-semibold text-zinc-900 dark:text-zinc-100 leading-tight">
              {fortSwellPt}
            </span>
            <ArrowUp
              className="w-4 h-4 text-zinc-700 dark:text-zinc-300 shrink-0 transition-transform duration-300"
              style={{
                transform: `rotate(${fortTravelDeg}deg)`,
              }}
            />
          </div>
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 font-mono tabular-nums">
            Vem de {Math.round(fortalezaReading.swellDirectionDeg)}° ({fortCardinal})
          </div>
        </div>
      </section>

      {!isDirectMarineFrame && (
        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 px-1">
          Dias 1 a 10 usam grade marítima direta (Open-Meteo MFWAM / NOAA GFS-Wave).
          Do dia 11 ao 30 o mapa exibe a tendência projetada a partir do vento real
          do modelo GFS 30 dias no Atlântico Norte e litoral cearense.
        </p>
      )}
    </div>
  );
};
