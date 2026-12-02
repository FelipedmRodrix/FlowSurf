import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {createServer as createViteServer} from 'vite';
import zlib from 'zlib';
import {FORTALEZA_SPOTS, getFortalezaSpotById} from './src/data/fortalezaSpots.ts';
import {
  DailySummary,
  DayForecast,
  FortalezaSpot,
  HourlyForecast,
  PeriodShiftSummary,
  SpotForecastResponse,
  SurfConditionLabel,
  SurfSessionWindow,
  TideStateLabel,
  WindStrengthLabel,
  WindTypeLabel,
} from './src/types/surf.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes validity control
const CACHE_DIR = path.resolve(__dirname, '.cache');
const CACHE_FILE = path.join(CACHE_DIR, 'forecasts_v2.json');

interface ServerCacheRecord {
  data: SpotForecastResponse;
  fetchedAtMs: number;
  expiresAtMs: number;
}

const memoryCache = new Map<string, ServerCacheRecord>();

// Load disk cache on startup if valid
function loadDiskCache() {
  try {
    if (fs.existsSync(CACHE_FILE)) {
      const raw = fs.readFileSync(CACHE_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as Record<string, ServerCacheRecord>;
      for (const [spotId, record] of Object.entries(parsed)) {
        if (record && record.data && record.fetchedAtMs) {
          memoryCache.set(spotId, record);
        }
      }
    }
  } catch (err) {
    console.warn('Could not read disk forecast cache:', err);
  }
}

function saveDiskCache() {
  try {
    if (!fs.existsSync(CACHE_DIR)) {
      fs.mkdirSync(CACHE_DIR, {recursive: true});
    }
    const serializable: Record<string, ServerCacheRecord> = {};
    for (const [k, v] of memoryCache.entries()) {
      serializable[k] = v;
    }
    fs.writeFileSync(CACHE_FILE, JSON.stringify(serializable), 'utf-8');
  } catch (err) {
    console.warn('Could not write disk forecast cache:', err);
  }
}

// Generate valid PNG icons for PWA installability (192x192, 512x512, maskable, apple-touch-icon)
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function generateBrandPng(size: number, maskable: boolean): Buffer {
  const rawData = Buffer.alloc(size * (size * 4 + 1));
  const scale = size / 512;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    rawData[rowStart] = 0; // filter type 0

    for (let x = 0; x < size; x++) {
      const px = rowStart + 1 + x * 4;
      const nx = x / size;
      const ny = y / size;

      // Deep ocean gradient background (#07111e -> #0b263d -> #083344)
      let r = Math.round(7 + ny * 6 + nx * 4);
      let g = Math.round(17 + ny * 34 + nx * 12);
      let b = Math.round(30 + ny * 42 + nx * 16);

      // Sun circle in upper right (within safe zone)
      const sunX = (maskable ? 360 : 382) * scale;
      const sunY = (maskable ? 156 : 136) * scale;
      const sunR = (maskable ? 36 : 42) * scale;
      const distSun = Math.hypot(x - sunX, y - sunY);
      if (distSun <= sunR) {
        r = 245;
        g = 158;
        b = 11;
      }

      // Stylized cyan/emerald wave bands
      const waveCenterY1 =
        size * 0.58 +
        Math.sin(nx * Math.PI * 2.1 - 0.5) * (size * (maskable ? 0.08 : 0.1));
      const distWave1 = Math.abs(y - waveCenterY1);
      const waveThickness1 = size * (maskable ? 0.055 : 0.065);

      const waveCenterY2 =
        size * 0.73 +
        Math.sin(nx * Math.PI * 1.8 + 0.3) * (size * (maskable ? 0.045 : 0.055));
      const distWave2 = Math.abs(y - waveCenterY2);
      const waveThickness2 = size * (maskable ? 0.032 : 0.038);

      const margin = maskable ? size * 0.16 : size * 0.11;
      if (x >= margin && x <= size - margin) {
        if (distWave1 <= waveThickness1) {
          r = Math.round(6 + nx * 16);
          g = Math.round(182 + (1 - nx) * 30);
          b = Math.round(212 - nx * 60);
        } else if (distWave2 <= waveThickness2) {
          r = 56;
          g = 189;
          b = 248;
        }
      }

      rawData[px] = r;
      rawData[px + 1] = g;
      rawData[px + 2] = b;
      rawData[px + 3] = 255;
    }
  }

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(rawData, {level: 6});
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function ensurePwaIconsExist() {
  const publicDir = path.resolve(__dirname, 'public');
  if (!fs.existsSync(publicDir)) {
    fs.mkdirSync(publicDir, {recursive: true});
  }
  const iconsToCreate = [
    {file: 'pwa-192x192.png', size: 192, maskable: false},
    {file: 'pwa-512x512.png', size: 512, maskable: false},
    {file: 'pwa-maskable-512x512.png', size: 512, maskable: true},
    {file: 'apple-touch-icon.png', size: 180, maskable: false},
  ];
  for (const icon of iconsToCreate) {
    const targetPath = path.join(publicDir, icon.file);
    if (!fs.existsSync(targetPath)) {
      fs.writeFileSync(targetPath, generateBrandPng(icon.size, icon.maskable));
    }
  }
}

// Convert degrees (0-360) to 16-point compass cardinal
function degToCardinal(deg: number): string {
  const normalized = ((deg % 360) + 360) % 360;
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

// Smallest angular difference between two headings (0 to 180)
function angleDiff(a: number, b: number): number {
  const diff = Math.abs((((a - b) % 360) + 540) % 360 - 180);
  return diff;
}

// Classify wind direction relative to the beach's coastal orientation
function classifyWindType(
  windDirectionDeg: number,
  windSpeedKmh: number,
  spot: FortalezaSpot
): WindTypeLabel {
  const diffFromSeaward = angleDiff(windDirectionDeg, spot.coastalOrientationDeg);
  const isTradeWindSector = windDirectionDeg >= 85 && windDirectionDeg <= 145;
  const effectiveAngle =
    isTradeWindSector && spot.jettyProtection >= 0.55
      ? Math.max(diffFromSeaward, 118)
      : diffFromSeaward;

  if (effectiveAngle >= 135) {
    return 'Terral';
  }
  if (effectiveAngle >= 100) {
    return 'Terral Lateral';
  }
  if (effectiveAngle >= 68) {
    return 'Lateral';
  }
  if (windSpeedKmh <= 18) {
    return 'Maral Moderado';
  }
  return 'Maral Forte';
}

function classifyWindStrength(windSpeedKmh: number): WindStrengthLabel {
  if (windSpeedKmh <= 15) return 'Vento Fraco';
  if (windSpeedKmh <= 23) return 'Vento Moderado';
  return 'Vento Forte';
}

function classifyWavePower(
  energyKj: number
): 'Potência Fraca' | 'Potência Moderada' | 'Potência Forte' {
  if (energyKj >= 130) return 'Potência Forte';
  if (energyKj >= 65) return 'Potência Moderada';
  return 'Potência Fraca';
}

function classifyCurrentStrength(
  windSpeedKmh: number,
  waveHeight: number,
  spot: FortalezaSpot
): 'Correnteza Fraca' | 'Correnteza Moderada' | 'Correnteza Forte' {
  const effectiveWind = windSpeedKmh * (1 - spot.jettyProtection * 0.5);
  const index = effectiveWind * 0.65 + waveHeight * 8.5;
  if (index >= 23) return 'Correnteza Forte';
  if (index >= 16) return 'Correnteza Moderada';
  return 'Correnteza Fraca';
}

// Astronomical semi-diurnal tide model calibrated for Porto do Mucuripe (Fortaleza/CE)
// Returns Cheia, Seca, Secando, or Enchendo
function computeFortalezaTide(isoTimeStr: string): {
  height: number;
  state: TideStateLabel;
} {
  const timestampMs = new Date(`${isoTimeStr}:00-03:00`).getTime();
  const hoursSinceEpoch = timestampMs / (1000 * 3600);

  const m2Period = 12.4206012;
  const s2Period = 12.0;
  const n2Period = 12.6583482;

  const m2Phase = (2 * Math.PI * hoursSinceEpoch) / m2Period + 1.15;
  const s2Phase = (2 * Math.PI * hoursSinceEpoch) / s2Period + 0.42;
  const n2Phase = (2 * Math.PI * hoursSinceEpoch) / n2Period + 2.05;

  const meanSeaLevel = 1.5; // meters
  const height =
    meanSeaLevel +
    0.95 * Math.cos(m2Phase) +
    0.34 * Math.cos(s2Phase) +
    0.18 * Math.cos(n2Phase);

  const derivative =
    -0.95 * (2 * Math.PI / m2Period) * Math.sin(m2Phase) -
    0.34 * (2 * Math.PI / s2Period) * Math.sin(s2Phase) -
    0.18 * (2 * Math.PI / n2Period) * Math.sin(n2Phase);

  const clampedHeight = Number(Math.max(0.15, Math.min(3.0, height)).toFixed(2));

  let state: TideStateLabel;
  if (clampedHeight >= 2.15 && Math.abs(derivative) < 0.22) {
    state = 'Cheia';
  } else if (clampedHeight <= 0.85 && Math.abs(derivative) < 0.22) {
    state = 'Seca';
  } else if (derivative >= 0) {
    state = 'Enchendo';
  } else {
    state = 'Secando';
  }

  return {height: clampedHeight, state};
}

// Evaluate how well the tide & wind fit each specific Fortaleza beach rule
function evaluateTideFitForSpot(
  tideHeight: number,
  tideState: TideStateLabel,
  windSpeed: number,
  currentStrength: 'Correnteza Fraca' | 'Correnteza Moderada' | 'Correnteza Forte',
  spot: FortalezaSpot
): {tideAdj: number; tideFitScore: number; tideFitReason: string} {
  if (spot.tideRuleType === 'meia-pra-cima') {
    // Praia do Leste-Oeste: maré muito cheia não é boa (>2.25m) e nem muito seca (<1.05m).
    // Ideal: meia-maré pra cima (1.10m a 2.15m)
    if (tideHeight >= 1.1 && tideHeight <= 2.15) {
      return {
        tideAdj: 1.1,
        tideFitScore: 1,
        tideFitReason: `Encaixe ideal na Leste-Oeste: meia-maré pra cima (${tideHeight.toFixed(1).replace('.', ',')}m • ${tideState})`,
      };
    }
    if (tideHeight > 2.15) {
      return {
        tideAdj: -1.35,
        tideFitScore: -0.7,
        tideFitReason: `Maré muito cheia (${tideHeight.toFixed(1).replace('.', ',')}m): onda fica gorda na Leste-Oeste`,
      };
    }
    return {
      tideAdj: -1.5,
      tideFitScore: -0.9,
      tideFitReason: `Maré muito seca (${tideHeight.toFixed(1).replace('.', ',')}m): fecha rápido no raso na Leste-Oeste`,
    };
  }

  if (spot.tideRuleType === 'meia-pra-baixo') {
    // Praia de Iracema, Praia dos Crush (Portão) e Barra do Ceará:
    // Funcionam melhor de meia-maré pra baixo (0.25m a 1.45m)
    if (tideHeight <= 1.45) {
      return {
        tideAdj: 1.15,
        tideFitScore: 1,
        tideFitReason: `Encaixe ideal (${spot.shortName}): meia-maré pra baixo (${tideHeight.toFixed(1).replace('.', ',')}m • ${tideState})`,
      };
    }
    if (tideHeight <= 1.75) {
      return {
        tideAdj: -0.4,
        tideFitScore: 0,
        tideFitReason: `Maré acima do meio (${tideHeight.toFixed(1).replace('.', ',')}m): ${spot.shortName} perde força`,
      };
    }
    return {
      tideAdj: -1.6,
      tideFitScore: -1,
      tideFitReason: `Maré cheia (${tideHeight.toFixed(1).replace('.', ',')}m): onda sem parede em ${spot.shortName}`,
    };
  }

  // Praia do Futuro: só fica boa quando não tem vento (Vento Fraco <= 15 km/h) e correnteza não está forte
  if (windSpeed <= 15 && currentStrength !== 'Correnteza Forte') {
    return {
      tideAdj: 1.2,
      tideFitScore: 1,
      tideFitReason: `Encaixe ideal na Praia do Futuro: vento fraco (${windSpeed} km/h) e ${currentStrength.toLowerCase()}`,
    };
  }
  if (windSpeed <= 19 && currentStrength !== 'Correnteza Forte') {
    return {
      tideAdj: -0.6,
      tideFitScore: -0.2,
      tideFitReason: `Vento moderado (${windSpeed} km/h) começa a mexer o mar na Praia do Futuro`,
    };
  }
  return {
    tideAdj: -2.2,
    tideFitScore: -1,
    tideFitReason: `Vento forte (${windSpeed} km/h) e ${currentStrength.toLowerCase()} estragam a Praia do Futuro`,
  };
}

// Compute surf quality score (0-10) and condition classification based on the 4 essential rules
function evaluateSurfQuality(params: {
  waveHeight: number;
  wavePeriod: number;
  swellHeight: number;
  swellPeriod: number;
  swellDirectionDeg: number;
  windSpeed: number;
  windType: WindTypeLabel;
  tideHeight: number;
  tideState: TideStateLabel;
  spot: FortalezaSpot;
}): {
  score: number;
  condition: SurfConditionLabel;
  energyKj: number;
  wavePowerLabel: 'Potência Fraca' | 'Potência Moderada' | 'Potência Forte';
  windStrength: WindStrengthLabel;
  currentStrength: 'Correnteza Fraca' | 'Correnteza Moderada' | 'Correnteza Forte';
  tideFitScore: number;
  tideFitReason: string;
} {
  const {
    waveHeight,
    wavePeriod,
    swellHeight,
    swellPeriod,
    swellDirectionDeg,
    windSpeed,
    windType,
    tideHeight,
    tideState,
    spot,
  } = params;

  const effectivePeriod = Math.max(wavePeriod, swellPeriod);
  const effectiveHeight = Math.max(waveHeight, swellHeight * 0.9);

  // Wave energy formula: E ≈ 0.5 * H^2 * T * 12 (kJ)
  const energyKj = Math.round(
    0.5 * Math.pow(effectiveHeight, 2) * effectivePeriod * 12
  );
  const wavePowerLabel = classifyWavePower(energyKj);
  const windStrength = classifyWindStrength(windSpeed);
  const currentStrength = classifyCurrentStrength(windSpeed, effectiveHeight, spot);
  const tideEval = evaluateTideFitForSpot(
    tideHeight,
    tideState,
    windSpeed,
    currentStrength,
    spot
  );

  if (effectiveHeight < 0.4) {
    return {
      score: 2.2,
      condition: 'Baixa Qualidade',
      energyKj,
      wavePowerLabel,
      windStrength,
      currentStrength,
      tideFitScore: tideEval.tideFitScore,
      tideFitReason: 'Ondas muito pequenas (sem força para surfar)',
    };
  }

  // 1. Wave power & height score (0 - 3.2 pts)
  let heightScore = 0;
  if (effectiveHeight >= 0.9 && effectiveHeight <= 1.8) {
    heightScore = 3.0 + Math.min(0.2, (effectiveHeight - 0.9) * 0.2);
  } else if (effectiveHeight >= 0.65 && effectiveHeight < 0.9) {
    heightScore = 2.1 + ((effectiveHeight - 0.65) / 0.25) * 0.85;
  } else if (effectiveHeight > 1.8) {
    heightScore = 2.9;
  } else {
    heightScore = 1.2;
  }

  // 2. Period score (0 - 2.6 pts)
  let periodScore = 0;
  if (effectivePeriod >= 11) {
    periodScore = 2.5;
  } else if (effectivePeriod >= 9) {
    periodScore = 1.8 + ((effectivePeriod - 9) / 2) * 0.6;
  } else if (effectivePeriod >= 7.5) {
    periodScore = 1.2 + ((effectivePeriod - 7.5) / 1.5) * 0.5;
  } else {
    periodScore = 0.6;
  }

  // 3. Swell Direction alignment score (0 - 1.5 pts)
  const swellDiff = angleDiff(swellDirectionDeg, spot.coastalOrientationDeg);
  let dirScore = 0.4;
  if (swellDiff <= 45) {
    dirScore = 1.5;
  } else if (swellDiff <= 75) {
    dirScore = 1.05;
  } else if (swellDiff <= 95) {
    dirScore = 0.65;
  }

  // 4. Wind score (-1.8 to +1.8 pts)
  const effectiveWindSpeed = windSpeed * (1 - spot.jettyProtection * 0.45);
  let windScore = 0;
  if (spot.id === 'futuro') {
    if (windSpeed <= 14) windScore = 1.8;
    else if (windSpeed <= 18) windScore = 0.4;
    else windScore = -1.6;
  } else {
    if (windType === 'Terral') {
      windScore = effectiveWindSpeed <= 20 ? 1.8 : 1.2;
    } else if (windType === 'Terral Lateral') {
      windScore = effectiveWindSpeed <= 18 ? 1.5 : 1.0;
    } else if (windType === 'Lateral') {
      windScore = effectiveWindSpeed <= 15 ? 1.0 : 0.3;
    } else if (windType === 'Maral Moderado') {
      windScore = effectiveWindSpeed <= 12 ? 0.6 : -0.3;
    } else {
      windScore = -1.3;
    }
  }

  const rawScore =
    heightScore + periodScore + dirScore + windScore + tideEval.tideAdj;
  const clampedScore = Number(Math.max(1.5, Math.min(9.9, rawScore)).toFixed(1));

  let condition: SurfConditionLabel;
  if (clampedScore >= 7.6) {
    condition = 'Excelente';
  } else if (clampedScore >= 6.1) {
    condition = 'Boa';
  } else if (clampedScore >= 4.7) {
    condition = 'Regular';
  } else {
    condition = 'Baixa Qualidade';
  }

  return {
    score: clampedScore,
    condition,
    energyKj,
    wavePowerLabel,
    windStrength,
    currentStrength,
    tideFitScore: tideEval.tideFitScore,
    tideFitReason: tideEval.tideFitReason,
  };
}

function predominantValue<T extends string>(items: T[]): T {
  const counts = new Map<T, number>();
  for (const item of items) {
    counts.set(item, (counts.get(item) || 0) + 1);
  }
  let best = items[0];
  let max = -1;
  for (const [k, v] of counts.entries()) {
    if (v > max) {
      max = v;
      best = k;
    }
  }
  return best;
}

function computeShiftSummary(
  periodName: 'Manhã' | 'Tarde' | 'Noite',
  hoursLabel: '05h – 11h' | '12h – 17h' | '18h – 21h',
  slice: HourlyForecast[]
): PeriodShiftSummary {
  const valid = slice.length > 0 ? slice : [];
  const avgWaveHeight = Number(
    (
      valid.reduce((acc, h) => acc + h.waveHeight, 0) / Math.max(1, valid.length)
    ).toFixed(1)
  );
  const maxWaveHeight = Number(
    Math.max(...valid.map((h) => h.waveHeight), 0).toFixed(1)
  );
  const avgSwellPeriod = Math.round(
    valid.reduce((acc, h) => acc + h.swellPeriod, 0) / Math.max(1, valid.length)
  );
  const avgWindSpeed = Math.round(
    valid.reduce((acc, h) => acc + h.windSpeed, 0) / Math.max(1, valid.length)
  );
  const avgWaveEnergyKj = Math.round(
    valid.reduce((acc, h) => acc + h.waveEnergyKj, 0) / Math.max(1, valid.length)
  );
  const avgQualityScore = Number(
    (
      valid.reduce((acc, h) => acc + h.qualityScore, 0) /
      Math.max(1, valid.length)
    ).toFixed(1)
  );

  let condition: SurfConditionLabel = 'Baixa Qualidade';
  if (avgQualityScore >= 7.6) condition = 'Excelente';
  else if (avgQualityScore >= 6.1) condition = 'Boa';
  else if (avgQualityScore >= 4.7) condition = 'Regular';

  return {
    periodName,
    hoursLabel,
    avgWaveHeight,
    maxWaveHeight,
    avgSwellPeriod,
    predominantSwellDir: predominantValue(
      valid.map((h) => h.swellDirectionCardinal)
    ),
    avgWindSpeed,
    predominantWindDir: predominantValue(
      valid.map((h) => h.windDirectionCardinal)
    ),
    predominantWindType: predominantValue(valid.map((h) => h.windType)),
    predominantWindStrength: classifyWindStrength(avgWindSpeed),
    predominantTideState: predominantValue(valid.map((h) => h.tideState)),
    avgWaveEnergyKj,
    avgQualityScore,
    condition,
  };
}

// Build both Morning (05h-11h) and Afternoon (14h-18h) surf windows when the semi-diurnal tide cycle repeats
function computeSessionWindows(surfableHours: HourlyForecast[]): SurfSessionWindow[] {
  const morningHours = surfableHours.filter((h) => h.hour >= 5 && h.hour <= 11);
  const afternoonHours = surfableHours.filter((h) => h.hour >= 13 && h.hour <= 18);

  const windows: SurfSessionWindow[] = [];

  if (morningHours.length > 0) {
    const bestMorning = [...morningHours].sort(
      (a, b) => b.qualityScore - a.qualityScore
    )[0];
    const startH = Math.max(5, bestMorning.hour - 1);
    const endH = Math.min(11, startH + 3);
    windows.push({
      periodLabel: 'Manhã',
      timeRangeLabel: `${String(startH).padStart(2, '0')}:00 às ${String(endH).padStart(2, '0')}:00`,
      peakTimeLabel: bestMorning.timeLabel,
      tideState: bestMorning.tideState,
      tideHeight: bestMorning.tideHeight,
      qualityScore: bestMorning.qualityScore,
      condition: bestMorning.condition,
    });
  }

  if (afternoonHours.length > 0) {
    const bestAfternoon = [...afternoonHours].sort(
      (a, b) => b.qualityScore - a.qualityScore
    )[0];
    const startH = Math.max(13, bestAfternoon.hour - 1);
    const endH = Math.min(18, startH + 2);
    // Include afternoon session window if it has playable surf or if it's the semi-diurnal twin of the morning session
    if (
      bestAfternoon.qualityScore >= 4.7 ||
      windows.length === 0 ||
      bestAfternoon.tideFitScore > 0
    ) {
      windows.push({
        periodLabel: 'Tarde',
        timeRangeLabel: `${String(startH).padStart(2, '0')}:00 às ${String(endH).padStart(2, '0')}:00`,
        peakTimeLabel: bestAfternoon.timeLabel,
        tideState: bestAfternoon.tideState,
        tideHeight: bestAfternoon.tideHeight,
        qualityScore: bestAfternoon.qualityScore,
        condition: bestAfternoon.condition,
      });
    }
  }

  // Sort so highest quality window is first, or keep chronological if both are good
  if (
    windows.length === 2 &&
    windows[1].qualityScore > windows[0].qualityScore + 0.9
  ) {
    return [windows[1], windows[0]];
  }
  return windows;
}

function buildDailySummary(
  dateKey: string,
  hours: HourlyForecast[],
  spot: FortalezaSpot
): DailySummary {
  const [year, month, day] = dateKey.split('-').map(Number);
  const dateObj = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));

  const dayNamesFull = [
    'Domingo',
    'Segunda-feira',
    'Terça-feira',
    'Quarta-feira',
    'Quinta-feira',
    'Sexta-feira',
    'Sábado',
  ];
  const dayNamesFilter = [
    'Domingo',
    'Segunda',
    'Terça',
    'Quarta',
    'Quinta',
    'Sexta',
    'Sábado',
  ];
  const dayNamesShort = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'];

  const dayIdx = dateObj.getUTCDay();
  const dayOfWeekFull = dayNamesFull[dayIdx];
  const dayOfWeekShort = dayNamesShort[dayIdx];
  const dateFormatted = `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}`;
  const dayFilterLabel = `${dateFormatted} ${dayNamesFilter[dayIdx]}`;

  // Daylight surf hours (05:00 to 18:00)
  const surfableHours = hours.filter((h) => h.hour >= 5 && h.hour <= 18);

  let bestHour = surfableHours[0] || hours[0];
  for (const h of surfableHours) {
    if (h.qualityScore > bestHour.qualityScore) {
      bestHour = h;
    }
  }

  // Mark best hour
  for (const h of hours) {
    h.isBestHourOfDay = h.timeLabel === bestHour.timeLabel;
  }

  const sessionWindows = computeSessionWindows(surfableHours);
  const primaryWindow = sessionWindows[0];
  const bestTimeWindow = primaryWindow
    ? primaryWindow.timeRangeLabel
    : `${bestHour.timeLabel} às ${String(Math.min(18, bestHour.hour + 2)).padStart(2, '0')}:00`;

  const waveHeights = surfableHours.map((h) => h.waveHeight);
  const maxWaveHeight = Number(Math.max(...waveHeights).toFixed(1));
  const minWaveHeight = Number(Math.min(...waveHeights).toFixed(1));
  const predominantWaveHeight = Number(
    (
      waveHeights.reduce((a, b) => a + b, 0) / Math.max(1, waveHeights.length)
    ).toFixed(1)
  );

  const periods = surfableHours.map((h) => h.swellPeriod);
  const bestSwellPeriod = Math.round(Math.max(...periods));
  const predominantPeriod = Math.round(
    periods.reduce((a, b) => a + b, 0) / Math.max(1, periods.length)
  );

  const predominantSwellDirection = predominantValue(
    surfableHours.map((h) => h.swellDirectionCardinal)
  );
  const predominantSwellDirectionDeg = Math.round(
    surfableHours.reduce((a, h) => a + h.swellDirectionDeg, 0) /
      Math.max(1, surfableHours.length)
  );

  const predominantWaveEnergyKj = Math.round(
    surfableHours.reduce((a, h) => a + h.waveEnergyKj, 0) /
      Math.max(1, surfableHours.length)
  );
  const predominantWavePowerLabel = classifyWavePower(predominantWaveEnergyKj);

  // Best wind hour during daylight
  let lightestWindHour = surfableHours[0] || hours[0];
  for (const h of surfableHours) {
    if (h.windSpeed < lightestWindHour.windSpeed) {
      lightestWindHour = h;
    }
  }

  const minWindSpeed = Math.round(lightestWindHour.windSpeed);
  const avgWindSpeed = Math.round(
    surfableHours.reduce((a, h) => a + h.windSpeed, 0) /
      Math.max(1, surfableHours.length)
  );
  const predominantWindDirection = predominantValue(
    surfableHours.map((h) => h.windDirectionCardinal)
  );
  const predominantWindStrength = classifyWindStrength(avgWindSpeed);
  const predominantCurrent = classifyCurrentStrength(
    avgWindSpeed,
    predominantWaveHeight,
    spot
  );
  const bestWindCondition = `${classifyWindStrength(minWindSpeed)} (${minWindSpeed} km/h ${lightestWindHour.windDirectionCardinal}) às ${lightestWindHour.timeLabel}`;

  // Find low and high tide extremes during daylight
  let minTide = surfableHours[0] || hours[0];
  let maxTide = surfableHours[0] || hours[0];
  for (const h of surfableHours) {
    if (h.tideHeight < minTide.tideHeight) minTide = h;
    if (h.tideHeight > maxTide.tideHeight) maxTide = h;
  }
  const tideSummary = `Seca ${minTide.tideHeight.toFixed(1).replace('.', ',')}m (${minTide.timeLabel}) • Cheia ${maxTide.tideHeight.toFixed(1).replace('.', ',')}m (${maxTide.timeLabel})`;

  const shifts = {
    morning: computeShiftSummary(
      'Manhã',
      '05h – 11h',
      hours.filter((h) => h.hour >= 5 && h.hour <= 11)
    ),
    afternoon: computeShiftSummary(
      'Tarde',
      '12h – 17h',
      hours.filter((h) => h.hour >= 12 && h.hour <= 17)
    ),
    evening: computeShiftSummary(
      'Noite',
      '18h – 21h',
      hours.filter((h) => h.hour >= 18 && h.hour <= 21)
    ),
  };

  // Overall day score weighted towards the best session windows of the day
  const topScores = [...surfableHours]
    .sort((a, b) => b.qualityScore - a.qualityScore)
    .slice(0, 4);
  const overallQualityScore = Number(
    (
      topScores.reduce((acc, h) => acc + h.qualityScore, 0) /
      Math.max(1, topScores.length)
    ).toFixed(1)
  );

  let overallCondition: SurfConditionLabel = 'Baixa Qualidade';
  if (overallQualityScore >= 7.6) overallCondition = 'Excelente';
  else if (overallQualityScore >= 6.1) overallCondition = 'Boa';
  else if (overallQualityScore >= 4.7) overallCondition = 'Regular';

  const isLowQualityDay = overallCondition === 'Baixa Qualidade';

  const dualSessionText =
    sessionWindows.length > 1
      ? `Funciona em duas janelas: ${sessionWindows[0].periodLabel} (${sessionWindows[0].timeRangeLabel}, maré ${sessionWindows[0].tideState.toLowerCase()} ${sessionWindows[0].tideHeight.toFixed(1).replace('.', ',')}m) e ${sessionWindows[1].periodLabel} (${sessionWindows[1].timeRangeLabel}, maré ${sessionWindows[1].tideState.toLowerCase()} ${sessionWindows[1].tideHeight.toFixed(1).replace('.', ',')}m).`
      : `Melhor horário: ${bestTimeWindow} com maré ${bestHour.tideState.toLowerCase()} (${bestHour.tideHeight.toFixed(1).replace('.', ',')}m).`;

  const spotFitDiagnosis = isLowQualityDay
    ? `Condições de baixa qualidade para o surf em ${spot.name} neste dia (${bestHour.tideFitReason.toLowerCase()}, ${predominantWindStrength.toLowerCase()} de ${avgWindSpeed} km/h e ${predominantWavePowerLabel.toLowerCase()}).`
    : `${bestHour.tideFitReason}. ${dualSessionText}`;

  const summaryText = `${spotFitDiagnosis} Swell de ${predominantSwellDirection} (${bestSwellPeriod}s) com ${predominantWavePowerLabel.toLowerCase()} (${predominantWaveEnergyKj} kJ) e ${predominantWindStrength.toLowerCase()}.`;

  return {
    dateKey,
    dayOfWeekShort,
    dayOfWeekFull,
    dateFormatted,
    dayFilterLabel,
    bestTimeLabel: bestHour.timeLabel,
    bestTimeWindow,
    sessionWindows,
    bestHourScore: bestHour.qualityScore,
    predominantWaveHeight,
    maxWaveHeight,
    minWaveHeight,
    predominantPeriod,
    bestSwellPeriod,
    predominantSwellDirection,
    predominantSwellDirectionDeg,
    predominantWaveEnergyKj,
    predominantWavePowerLabel,
    bestWindCondition,
    predominantWindStrength,
    minWindSpeed,
    avgWindSpeed,
    predominantWindDirection,
    predominantCurrent,
    tideSummary,
    spotFitDiagnosis,
    isLowQualityDay,
    overallQualityScore,
    overallCondition,
    summaryText,
    shifts,
  };
}

async function fetchLiveSpotForecast(
  spot: FortalezaSpot
): Promise<SpotForecastResponse> {
  // Fetch 14 days forward from Open-Meteo Marine & Weather APIs
  const marineUrl = `https://marine-api.open-meteo.com/v1/marine?latitude=${spot.marineLat}&longitude=${spot.marineLon}&hourly=wave_height,wave_direction,wave_period,swell_wave_height,swell_wave_direction,swell_wave_period,wind_wave_height,wind_wave_direction,wind_wave_period&timezone=America%2FFortaleza&forecast_days=14`;
  const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${spot.lat}&longitude=${spot.lon}&hourly=temperature_2m,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m&timezone=America%2FFortaleza&forecast_days=14`;

  const [marineRes, weatherRes] = await Promise.all([
    fetch(marineUrl, {headers: {Accept: 'application/json'}}),
    fetch(weatherUrl, {headers: {Accept: 'application/json'}}),
  ]);

  if (!marineRes.ok || !weatherRes.ok) {
    throw new Error(
      `Upstream meteorological service returned ${marineRes.status}/${weatherRes.status}`
    );
  }

  const marineJson = (await marineRes.json()) as any;
  const weatherJson = (await weatherRes.json()) as any;

  const times: string[] = marineJson?.hourly?.time || [];
  if (!times.length) {
    throw new Error('Empty hourly series returned from marine service');
  }

  const weatherIndexMap = new Map<string, number>();
  const weatherTimes: string[] = weatherJson?.hourly?.time || [];
  weatherTimes.forEach((t, idx) => weatherIndexMap.set(t, idx));

  const daysMap = new Map<string, HourlyForecast[]>();

  for (let i = 0; i < times.length; i++) {
    const isoTime = times[i];
    const [dateKey, timeLabel] = isoTime.split('T');
    const hour = Number(timeLabel.split(':')[0]);

    const wIdx = weatherIndexMap.get(isoTime) ?? i;

    const rawWaveHeight = Number(marineJson.hourly.wave_height?.[i] ?? 0.8);
    const rawSwellHeight = Number(
      marineJson.hourly.swell_wave_height?.[i] ?? rawWaveHeight * 0.85
    );
    const rawWindWaveHeight = Number(
      marineJson.hourly.wind_wave_height?.[i] ?? rawWaveHeight * 0.4
    );

    const waveDirectionDeg = Math.round(
      Number(marineJson.hourly.wave_direction?.[i] ?? 45)
    );
    const swellDirectionDeg = Math.round(
      Number(marineJson.hourly.swell_wave_direction?.[i] ?? waveDirectionDeg)
    );
    const windWaveDirectionDeg = Math.round(
      Number(marineJson.hourly.wind_wave_direction?.[i] ?? 95)
    );

    const swellObliquity = angleDiff(
      swellDirectionDeg,
      spot.coastalOrientationDeg
    );
    const refractionFactor =
      swellObliquity <= 50 ? 1.0 : swellObliquity <= 80 ? 0.92 : 0.82;

    const waveHeight = Number(
      Math.max(
        0.2,
        rawWaveHeight * spot.exposureFactor * refractionFactor
      ).toFixed(1)
    );
    const swellHeight = Number(
      Math.max(
        0.2,
        rawSwellHeight * spot.exposureFactor * refractionFactor
      ).toFixed(1)
    );
    const windWaveHeight = Number(
      Math.max(0.1, rawWindWaveHeight * spot.exposureFactor).toFixed(1)
    );

    const wavePeriod = Number(
      Number(marineJson.hourly.wave_period?.[i] ?? 8.5).toFixed(1)
    );
    const swellPeriod = Number(
      Number(marineJson.hourly.swell_wave_period?.[i] ?? wavePeriod).toFixed(1)
    );
    const windWavePeriod = Number(
      Number(marineJson.hourly.wind_wave_period?.[i] ?? 5.5).toFixed(1)
    );

    const windSpeed = Math.round(
      Number(weatherJson.hourly?.wind_speed_10m?.[wIdx] ?? 15)
    );
    const windGusts = Math.round(
      Number(weatherJson.hourly?.wind_gusts_10m?.[wIdx] ?? windSpeed * 1.3)
    );
    const windDirectionDeg = Math.round(
      Number(weatherJson.hourly?.wind_direction_10m?.[wIdx] ?? 110)
    );
    const airTemp = Number(
      Number(weatherJson.hourly?.temperature_2m?.[wIdx] ?? 28.0).toFixed(1)
    );
    const weatherCode = Number(weatherJson.hourly?.weather_code?.[wIdx] ?? 1);

    const windType = classifyWindType(windDirectionDeg, windSpeed, spot);
    const tide = computeFortalezaTide(isoTime);

    const waterTemp = Number(
      (27.8 + Math.sin(((hour - 9) / 24) * Math.PI * 2) * 0.4).toFixed(1)
    );

    const quality = evaluateSurfQuality({
      waveHeight,
      wavePeriod,
      swellHeight,
      swellPeriod,
      swellDirectionDeg,
      windSpeed,
      windType,
      tideHeight: tide.height,
      tideState: tide.state,
      spot,
    });

    const isKeyInterval = hour % 3 === 0 || hour === 5 || hour === 17;
    const isDaylight = hour >= 5 && hour <= 18;

    const entry: HourlyForecast = {
      timestamp: isoTime,
      dateKey,
      hour,
      timeLabel,
      isKeyInterval,
      isDaylight,
      waveHeight,
      wavePeriod,
      waveDirectionDeg,
      waveDirectionCardinal: degToCardinal(waveDirectionDeg),
      swellHeight,
      swellPeriod,
      swellDirectionDeg,
      swellDirectionCardinal: degToCardinal(swellDirectionDeg),
      windWaveHeight,
      windWavePeriod,
      windWaveDirectionDeg,
      windWaveDirectionCardinal: degToCardinal(windWaveDirectionDeg),
      windSpeed,
      windGusts,
      windDirectionDeg,
      windDirectionCardinal: degToCardinal(windDirectionDeg),
      windType,
      windStrength: quality.windStrength,
      tideHeight: tide.height,
      tideState: tide.state,
      tideFitScore: quality.tideFitScore,
      tideFitReason: quality.tideFitReason,
      currentStrength: quality.currentStrength,
      waterTemp,
      airTemp,
      weatherCode,
      waveEnergyKj: quality.energyKj,
      wavePowerLabel: quality.wavePowerLabel,
      qualityScore: quality.score,
      condition: quality.condition,
    };

    if (!daysMap.has(dateKey)) {
      daysMap.set(dateKey, []);
    }
    daysMap.get(dateKey)!.push(entry);
  }

  // Filter out any past dates relative to America/Fortaleza current date
  const nowFortaleza = new Date(Date.now() - 3 * 3600 * 1000);
  const todayKey = nowFortaleza.toISOString().split('T')[0];
  const currentFortalezaHour = nowFortaleza.getUTCHours();

  const days: DayForecast[] = [];
  for (const [dateKey, hours] of daysMap.entries()) {
    if (dateKey < todayKey && daysMap.size > 1) {
      continue;
    }
    const summary = buildDailySummary(dateKey, hours, spot);
    const keyHours = hours.filter((h) => h.isKeyInterval);
    days.push({
      dateKey,
      summary,
      hours,
      keyHours,
    });
  }

  const firstDay = days[0];
  const currentCondition =
    firstDay.hours.find((h) => h.hour === currentFortalezaHour) ||
    firstDay.hours.find((h) => h.hour >= 6) ||
    firstDay.hours[0];

  const nowMs = Date.now();
  const fetchedAt = new Date(nowMs).toISOString();
  const cacheExpiresAt = new Date(nowMs + CACHE_TTL_MS).toISOString();

  return {
    spot,
    fetchedAt,
    cacheExpiresAt,
    fromServerCache: false,
    sourceName: 'Open-Meteo Marine & GFS/ICON Coastal Grid (Fortaleza/CE)',
    forecastDaysCount: days.length,
    currentCondition,
    days,
  };
}

async function getSpotForecastWithCache(
  spotId: string,
  forceRefresh: boolean
): Promise<SpotForecastResponse> {
  const spot = getFortalezaSpotById(spotId);
  if (!spot) {
    throw new Error(`Praia não encontrada em Fortaleza: ${spotId}`);
  }

  const nowMs = Date.now();
  const cached = memoryCache.get(spot.id);

  if (!forceRefresh && cached && nowMs < cached.expiresAtMs) {
    return {
      ...cached.data,
      fromServerCache: true,
      isStaleServerCache: false,
    };
  }

  try {
    const freshData = await fetchLiveSpotForecast(spot);
    memoryCache.set(spot.id, {
      data: freshData,
      fetchedAtMs: nowMs,
      expiresAtMs: nowMs + CACHE_TTL_MS,
    });
    saveDiskCache();
    return freshData;
  } catch (error) {
    if (cached) {
      return {
        ...cached.data,
        fromServerCache: true,
        isStaleServerCache: true,
      };
    }
    throw error;
  }
}

async function startServer() {
  ensurePwaIconsExist();
  loadDiskCache();

  const app = express();
  const PORT = 3000;

  app.use(express.json());

  app.get('/api/spots', (_req, res) => {
    res.json({
      municipality: 'Fortaleza',
      state: 'CE',
      spots: FORTALEZA_SPOTS,
    });
  });

  app.get('/api/forecasts/overview', async (req, res) => {
    try {
      const forceRefresh = req.query.refresh === 'true';
      const results = await Promise.all(
        FORTALEZA_SPOTS.map((spot) =>
          getSpotForecastWithCache(spot.id, forceRefresh)
        )
      );
      res.json({
        municipality: 'Fortaleza/CE',
        fetchedAt: results[0]?.fetchedAt || new Date().toISOString(),
        forecasts: results,
      });
    } catch (error: any) {
      console.error('Error fetching overview forecasts:', error);
      res.status(503).json({
        error:
          'Não foi possível obter dados meteorológicos em tempo real das fontes costeiras de Fortaleza.',
      });
    }
  });

  app.get('/api/forecast/:spotId', async (req, res) => {
    try {
      const {spotId} = req.params;
      const forceRefresh = req.query.refresh === 'true';
      const forecast = await getSpotForecastWithCache(spotId, forceRefresh);
      res.json(forecast);
    } catch (error: any) {
      console.error(`Error fetching forecast for ${req.params.spotId}:`, error);
      res.status(404).json({
        error:
          error.message || 'Erro ao carregar previsão da praia selecionada.',
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `FortalSurf Web + PWA server running on http://localhost:${PORT}`
    );
  });
}

startServer();
