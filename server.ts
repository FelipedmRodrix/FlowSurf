import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {createServer as createViteServer} from 'vite';
import zlib from 'zlib';
import {FORTALEZA_SPOTS, getFortalezaSpotById} from './src/data/fortalezaSpots.ts';
import {analyzeHourlyCondition, formatKnots} from './src/engine/index.ts';
import type {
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

const CACHE_TTL_MS = 20 * 60 * 1000; // 20 minutes validity control
const CACHE_DIR = path.resolve(__dirname, '.cache');
const CACHE_FILE = path.join(CACHE_DIR, 'forecasts_v6.json');

// DHN Hydrographic Zero offset for Porto do Mucuripe (Fortaleza/CE - Station 30540): Mean Sea Level is +1.50m
const FORTALEZA_DHN_MSL_OFFSET_M = 1.5;

interface ServerCacheRecord {
  data: SpotForecastResponse;
  fetchedAtMs: number;
  expiresAtMs: number;
}

const memoryCache = new Map<string, ServerCacheRecord>();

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

// Generate valid PNG icons for PWA installability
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
    rawData[rowStart] = 0;

    for (let x = 0; x < size; x++) {
      const px = rowStart + 1 + x * 4;
      const nx = x / size;
      const ny = y / size;

      let r = Math.round(7 + ny * 6 + nx * 4);
      let g = Math.round(17 + ny * 34 + nx * 12);
      let b = Math.round(30 + ny * 42 + nx * 16);

      const sunX = (maskable ? 360 : 382) * scale;
      const sunY = (maskable ? 156 : 136) * scale;
      const sunR = (maskable ? 36 : 42) * scale;
      const distSun = Math.hypot(x - sunX, y - sunY);
      if (distSun <= sunR) {
        r = 245;
        g = 158;
        b = 11;
      }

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
  ihdr[8] = 8;
  ihdr[9] = 6;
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

function angleDiff(a: number, b: number): number {
  return Math.abs((((a - b) % 360) + 540) % 360 - 180);
}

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

  if (effectiveAngle >= 135) return 'Terral';
  if (effectiveAngle >= 100) return 'Terral Lateral';
  if (effectiveAngle >= 68) return 'Lateral';
  if (windSpeedKmh <= 17) return 'Maral Moderado';
  return 'Maral Forte';
}

function classifyWindStrength(windSpeedKmh: number): WindStrengthLabel {
  if (windSpeedKmh <= 15) return 'Vento Fraco';
  if (windSpeedKmh <= 21) return 'Vento Moderado';
  return 'Vento Forte';
}

function classifyWavePower(
  energyKj: number
): 'Potência Fraca' | 'Potência Moderada' | 'Potência Forte' {
  if (energyKj >= 115) return 'Potência Forte';
  if (energyKj >= 48) return 'Potência Moderada';
  return 'Potência Fraca';
}

function classifyCurrentStrength(
  windSpeedKmh: number,
  waveHeight: number,
  oceanCurrentKmh: number,
  spot: FortalezaSpot
): 'Correnteza Fraca' | 'Correnteza Moderada' | 'Correnteza Forte' {
  const effectiveWind = windSpeedKmh * (1 - spot.jettyProtection * 0.55);
  const index =
    effectiveWind * 0.65 + waveHeight * 7.5 + oceanCurrentKmh * 5.0;
  if (index >= 20 || (spot.id === 'futuro' && windSpeedKmh >= 18)) {
    return 'Correnteza Forte';
  }
  if (index >= 14.5 || (spot.id === 'futuro' && windSpeedKmh >= 15)) {
    return 'Correnteza Moderada';
  }
  return 'Correnteza Fraca';
}

/**
 * Build a complete 336-hour real tide height array (in meters above DHN Porto do Mucuripe Chart Datum)
 * directly from Open-Meteo Marine's real `sea_level_height_msl` series.
 * If hours 237..335 (days 11-14) are null in the regional tide model, propagate the real tide curve
 * using the exact lunar diurnal period (2 * M2 = 24.8412 hours).
 */
function buildRealTideSeries(rawMslSeries: (number | null | undefined)[]): {
  height: number;
  state: TideStateLabel;
  slope: number;
  isRealModel: boolean;
}[] {
  const total = rawMslSeries.length;
  const heights: number[] = new Array(total);
  const isRealFlags: boolean[] = new Array(total);

  for (let i = 0; i < total; i++) {
    const val = rawMslSeries[i];
    if (val !== null && val !== undefined && !Number.isNaN(Number(val))) {
      heights[i] = Number(
        Math.max(0.1, Number(val) + FORTALEZA_DHN_MSL_OFFSET_M).toFixed(2)
      );
      isRealFlags[i] = true;
    } else if (i >= 25) {
      // Lunar day is 24.8412 hours -> interpolate 16% of (i - 24) and 84% of (i - 25)
      const interp = 0.16 * heights[i - 24] + 0.84 * heights[i - 25];
      heights[i] = Number(Math.max(0.1, interp).toFixed(2));
      isRealFlags[i] = false;
    } else {
      heights[i] = 1.5;
      isRealFlags[i] = false;
    }
  }

  return heights.map((h, i) => {
    const prev = heights[Math.max(0, i - 1)];
    const next = heights[Math.min(total - 1, i + 1)];
    const prev2 = heights[Math.max(0, i - 2)];
    const next2 = heights[Math.min(total - 1, i + 2)];

    const isLocalMax = h >= prev && h >= next && (h > prev2 || h > next2);
    const isLocalMin = h <= prev && h <= next && (h < prev2 || h < next2);
    const slope = Number(((next - prev) / 2).toFixed(3));

    let state: TideStateLabel;
    if (isLocalMax || (h >= 2.05 && Math.abs(next - prev) <= 0.16)) {
      state = 'Cheia';
    } else if (isLocalMin || (h <= 1.15 && Math.abs(next - prev) <= 0.16)) {
      state = 'Seca';
    } else if (next - prev >= 0) {
      state = 'Enchendo';
    } else {
      state = 'Secando';
    }

    return {height: h, state, slope, isRealModel: isRealFlags[i]};
  });
}

/**
 * Coastal Wave Propagation & Ponta do Mucuripe Headland Shadow Model.
 * Computes the actual nearshore breaking wave height at each specific Fortaleza beach
 * from the real offshore directional wave components:
 *  - Primary Swell (s1)
 *  - Secondary Swell (s2)
 *  - Local Wind-Wave (ww)
 */
function computeSpotNearshoreWave(params: {
  s1Height: number;
  s1Period: number;
  s1Dir: number;
  s2Height: number;
  s2Period: number;
  s2Dir: number;
  wwHeight: number;
  wwPeriod: number;
  wwDir: number;
  tideHeight: number;
  spot: FortalezaSpot;
}): {
  breakingWaveHeight: number;
  dominantSwellHeight: number;
  dominantSwellPeriod: number;
  dominantSwellDirDeg: number;
  nearshoreWindWaveHeight: number;
  isShadowedByMucuripe: boolean;
} {
  const {
    s1Height,
    s1Period,
    s1Dir,
    s2Height,
    s2Period,
    s2Dir,
    wwHeight,
    wwPeriod,
    wwDir,
    tideHeight,
    spot,
  } = params;

  // Helper to compute how much of a single wave component (H, T, dirDeg) reaches the breaking zone of `spot`
  const transmitComponent = (
    H: number,
    T: number,
    dirDeg: number,
    isWindWave: boolean
  ): number => {
    if (!H || H <= 0.02) return 0;
    // Normalize direction to [-180, 180] where 0 = North, +90 = East, -90 = West
    const normDir = dirDeg > 180 ? dirDeg - 360 : dirDeg;

    if (spot.id === 'futuro') {
      // Praia do Futuro lies EAST of Ponta do Mucuripe and faces 62° ENE (completely exposed to NNE, NE, ENE, E)
      const diff = angleDiff(dirDeg, spot.coastalOrientationDeg);
      const dirFactor =
        diff <= 38 ? 1.0 : diff <= 65 ? 0.85 : diff <= 88 ? 0.58 : 0.2;
      const shoaling = isWindWave
        ? 0.78
        : T >= 10.5
          ? 1.08
          : T >= 8.0
            ? 0.96
            : 0.82;
      return H * dirFactor * shoaling * spot.exposureFactor;
    }

    if (spot.id === 'icarai') {
      if (isWindWave) {
        return H * (normDir >= 62 ? 0.2 : 0.45);
      }
      let dirFactor = 0.14;
      if (normDir >= -38 && normDir <= 45) {
        dirFactor = 0.96;
      } else if (normDir > 45 && normDir <= 60) {
        dirFactor = T >= 9.5 ? 0.8 : T >= 7.8 ? 0.6 : 0.36;
      } else if (normDir > 60 && normDir <= 78) {
        dirFactor = T >= 10.5 ? 0.42 : T >= 8.5 ? 0.26 : 0.12;
      } else {
        dirFactor = 0.08;
      }

      const shoaling =
        T >= 12.5
          ? 1.06
          : T >= 10.0
            ? 0.98
            : T >= 8.0
              ? 0.82
              : T >= 6.5
                ? 0.62
                : 0.44;

      let bathymetryTideFactor = 1.0;
      if (tideHeight < 0.7) bathymetryTideFactor = 0.82;
      else if (tideHeight > 2.35) bathymetryTideFactor = 0.8;

      return H * dirFactor * shoaling * bathymetryTideFactor;
    }

    if (spot.id === 'portao') {
      // Praia do Portão sits at Serviluz / Ponta do Mucuripe, right next to Titanzinho and the start of Praia do Futuro (faces 36° NE)
      if (isWindWave) {
        return H * (normDir >= 65 ? 0.22 : 0.48);
      }
      let dirFactor = 0.22;
      if (normDir >= -25 && normDir <= 45) {
        dirFactor = 0.94;
      } else if (normDir > 45 && normDir <= 62) {
        dirFactor = T >= 9.5 ? 0.84 : T >= 7.5 ? 0.68 : 0.45;
      } else if (normDir > 62 && normDir <= 82) {
        dirFactor = T >= 10.5 ? 0.58 : T >= 8.5 ? 0.42 : 0.24;
      } else {
        dirFactor = 0.16;
      }

      const shoaling =
        T >= 12.5
          ? 1.06
          : T >= 10.0
            ? 0.98
            : T >= 8.0
              ? 0.84
              : T >= 6.5
                ? 0.64
                : 0.46;

      let bathymetryTideFactor = 1.0;
      if (tideHeight <= 1.4) bathymetryTideFactor = 1.04;
      else if (tideHeight <= 1.75) bathymetryTideFactor = 0.84;
      else bathymetryTideFactor = 0.66;

      return H * dirFactor * shoaling * bathymetryTideFactor;
    }

    // Beaches WEST of Ponta do Mucuripe:
    // - Praia de Iracema (iracema)
    // - Praia do Leste-Oeste (leste-oeste)
    // - Barra do Ceará (barra-do-ceara)
    // These beaches face NNE (12° to 18°) and sit inside the geometric wave shadow of Ponta do Mucuripe & its port breakwater for East/ENE waves.
    if (isWindWave) {
      // Short-period wind waves from ENE/E/ESE (normDir >= 50°) are blocked by Ponta do Mucuripe and move parallel/offshore relative to the North shore
      if (normDir >= 50) {
        const leak =
          spot.id === 'barra-do-ceara'
            ? 0.1
            : spot.id === 'leste-oeste'
              ? 0.06
              : 0.04;
        return H * leak;
      }
      return H * 0.38;
    }

    // Swell directional window past Ponta do Mucuripe:
    // Cutoff angles vary by distance west of Ponta do Mucuripe:
    // Iracema (closer to Mucuripe bay) -> stricter cutoff; Barra do Ceará (furthest west) -> slightly wider NE window
    let dirFactor = 0.04;
    if (normDir >= -35 && normDir <= 40) {
      // Direct NNW / N / NNE window: unobstructed by Ponta do Mucuripe
      dirFactor =
        spot.id === 'iracema'
          ? 0.9
          : spot.id === 'leste-oeste'
            ? 0.92
            : 0.9;
    } else if (normDir > 40 && normDir <= 54) {
      // NE window (40° to 54°): partial refraction around Mucuripe; requires period >= 8.5s to bend into the shore
      dirFactor = T >= 10 ? 0.68 : T >= 8.2 ? 0.46 : 0.22;
      if (spot.id === 'barra-do-ceara') dirFactor *= 1.06;
    } else if (normDir > 54 && normDir <= 75) {
      // ENE window (55° to 75°): in the geometric shadow of Ponta do Mucuripe!
      // Short-period ENE swells (< 8.5s, like 67°–74° @ 4.5s–6.9s) CANNOT turn the corner of Ponta do Mucuripe.
      dirFactor = T >= 11.5 ? 0.28 : T >= 9.5 ? 0.16 : 0.07;
    } else {
      // E / ESE / SE (> 75°): completely blocked by Ponta do Mucuripe
      dirFactor = 0.03;
    }

    // Continental shelf & period shoaling factor on Fortaleza's north shore
    const shoaling =
      T >= 12.5
        ? 1.06
        : T >= 10.0
          ? 0.96
          : T >= 8.0
            ? 0.78
            : T >= 6.5
              ? 0.56
              : 0.4;

    // Tide-bathymetry interaction on the sandbars/reefs of each northern spot:
    let bathymetryTideFactor = 1.0;
    if (spot.tideRuleType === 'meia-pra-cima') {
      // Praia do Leste-Oeste: sandbars between groynes need mid-to-high tide (1.15m - 2.15m) to form waves;
      // on dead low tide (< 1.05m) or extreme high tide (> 2.30m) wave energy dissipates or closes out on the shallow bank
      if (tideHeight < 1.05) bathymetryTideFactor = 0.76;
      else if (tideHeight > 2.25) bathymetryTideFactor = 0.82;
    } else if (spot.tideRuleType === 'meia-pra-baixo') {
      // Iracema, Portão e Barra do Ceará: shallow reef/sandbank only jacks up waves from mid-tide down (<= 1.45m);
      // when tide is high (> 1.65m), water is too deep over the bank and waves barely break!
      if (tideHeight <= 1.4) bathymetryTideFactor = 1.04;
      else if (tideHeight <= 1.75) bathymetryTideFactor = 0.82;
      else bathymetryTideFactor = 0.64;
    }

    return H * dirFactor * shoaling * bathymetryTideFactor;
  };

  const h1Near = transmitComponent(s1Height, s1Period, s1Dir, false);
  const h2Near = transmitComponent(s2Height, s2Period, s2Dir, false);
  const hwNear = transmitComponent(wwHeight, wwPeriod, wwDir, true);

  const rawCombined = Math.sqrt(
    h1Near * h1Near + h2Near * h2Near + hwNear * hwNear
  );
  const breakingWaveHeight = Number(Math.max(0.1, rawCombined).toFixed(1));

  // Determine which swell train actually delivers more energy to THIS beach
  const e1Near = h1Near * h1Near * Math.max(4, s1Period);
  const e2Near = h2Near * h2Near * Math.max(4, s2Period);

  const useSecondaryAsDominant = e2Near > e1Near * 1.15 && s2Height > 0.15;
  const dominantSwellHeight = Number(
    Math.max(0.1, useSecondaryAsDominant ? h2Near : h1Near).toFixed(1)
  );
  const dominantSwellPeriod = Number(
    (useSecondaryAsDominant ? s2Period : s1Period).toFixed(1)
  );
  const dominantSwellDirDeg = Math.round(
    useSecondaryAsDominant ? s2Dir : s1Dir
  );

  // Flag when the primary offshore swell is being blocked by Ponta do Mucuripe (> 55° ENE/E for west-bay spots; > 66° for Icaraí; > 75° E/ESE for Portão)
  const normS1 = s1Dir > 180 ? s1Dir - 360 : s1Dir;
  const shadowCutoffDeg =
    spot.id === 'portao' ? 75 : spot.id === 'icarai' ? 66 : 55;
  const isShadowedByMucuripe =
    spot.id !== 'futuro' &&
    normS1 > shadowCutoffDeg &&
    h1Near < s1Height * 0.35;

  return {
    breakingWaveHeight,
    dominantSwellHeight,
    dominantSwellPeriod,
    dominantSwellDirDeg,
    nearshoreWindWaveHeight: Number(Math.max(0.05, hwNear).toFixed(1)),
    isShadowedByMucuripe,
  };
}

// Evaluate how well the tide, wind & actual breaking wave fit each specific Fortaleza beach rule
function evaluateTideFitForSpot(
  tideHeight: number,
  tideState: TideStateLabel,
  windSpeed: number,
  breakingWaveHeight: number,
  isShadowedByMucuripe: boolean,
  offshoreSwellDirDeg: number,
  offshoreSwellPeriod: number,
  currentStrength: 'Correnteza Fraca' | 'Correnteza Moderada' | 'Correnteza Forte',
  spot: FortalezaSpot
): {tideAdj: number; tideFitScore: number; tideFitReason: string} {
  // First: if there is genuinely no wave breaking at the spot (< 0.6m), be 100% honest!
  if (breakingWaveHeight < 0.6) {
    const reason = isShadowedByMucuripe
      ? `Sem onda surfável (${breakingWaveHeight.toFixed(1).replace('.', ',')}m): ondulação em alto-mar de ${degToCardinal(offshoreSwellDirDeg)} (${offshoreSwellDirDeg}° • ${offshoreSwellPeriod.toFixed(0)}s) bloqueada pela Ponta do Mucuripe`
      : `Mar muito pequeno (${breakingWaveHeight.toFixed(1).replace('.', ',')}m): ondulação sem força suficiente para quebrar nas bancadas de ${spot.shortName}`;
    return {
      tideAdj: -2.2,
      tideFitScore: -1,
      tideFitReason: reason,
    };
  }

  if (spot.tideRuleType === 'meia-pra-cima') {
    // Praia do Leste-Oeste: funciona melhor de meia-maré pra cima (1.15m a 2.15m)
    if (tideHeight >= 1.15 && tideHeight <= 2.15) {
      return {
        tideAdj: 1.0,
        tideFitScore: 1,
        tideFitReason: `Encaixe ideal na Leste-Oeste: meia-maré pra cima (${tideHeight.toFixed(1).replace('.', ',')}m • ${tideState})`,
      };
    }
    if (tideHeight > 2.15) {
      return {
        tideAdj: -1.4,
        tideFitScore: -0.7,
        tideFitReason: `Maré muito cheia (${tideHeight.toFixed(1).replace('.', ',')}m): onda fica gorda e perde parede na Leste-Oeste`,
      };
    }
    return {
      tideAdj: -1.6,
      tideFitScore: -0.9,
      tideFitReason: `Maré muito seca (${tideHeight.toFixed(1).replace('.', ',')}m): fecha rápido no raso na Leste-Oeste`,
    };
  }

  if (spot.tideRuleType === 'meia-pra-baixo') {
    // Praia de Iracema, Praia do Portão e Barra do Ceará: meia-maré pra baixo (<= 1.40m)
    if (tideHeight <= 1.4) {
      return {
        tideAdj: 1.05,
        tideFitScore: 1,
        tideFitReason: `Encaixe ideal em ${spot.shortName}: meia-maré pra baixo (${tideHeight.toFixed(1).replace('.', ',')}m • ${tideState})`,
      };
    }
    if (tideHeight <= 1.7) {
      return {
        tideAdj: -0.6,
        tideFitScore: -0.2,
        tideFitReason: `Maré acima do meio (${tideHeight.toFixed(1).replace('.', ',')}m): ${spot.shortName} começa a perder força`,
      };
    }
    return {
      tideAdj: -1.8,
      tideFitScore: -1,
      tideFitReason: `Maré cheia (${tideHeight.toFixed(1).replace('.', ',')}m): água muito funda na bancada de ${spot.shortName}`,
    };
  }

  // Praia do Futuro: só fica boa quando o vento está fraco (<= 15 km/h) e a correnteza não está forte
  if (windSpeed <= 15 && currentStrength !== 'Correnteza Forte') {
    return {
      tideAdj: 1.1,
      tideFitScore: 1,
      tideFitReason: `Encaixe ideal na Praia do Futuro: vento fraco (${windSpeed} km/h) e ${currentStrength.toLowerCase()}`,
    };
  }
  if (windSpeed <= 18 && currentStrength !== 'Correnteza Forte') {
    return {
      tideAdj: -0.7,
      tideFitScore: -0.3,
      tideFitReason: `Vento moderado (${windSpeed} km/h) mexe o mar e puxa correnteza na Praia do Futuro`,
    };
  }
  return {
    tideAdj: -2.2,
    tideFitScore: -1,
    tideFitReason: `Vento forte (${windSpeed} km/h) e ${currentStrength.toLowerCase()} deixam a Praia do Futuro mexida`,
  };
}

function evaluateSurfQuality(params: {
  breakingWaveHeight: number;
  dominantSwellPeriod: number;
  dominantSwellDirDeg: number;
  offshoreSwellDirDeg: number;
  offshoreSwellPeriod: number;
  isShadowedByMucuripe: boolean;
  windSpeed: number;
  windType: WindTypeLabel;
  tideHeight: number;
  tideState: TideStateLabel;
  oceanCurrentKmh: number;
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
    breakingWaveHeight,
    dominantSwellPeriod,
    dominantSwellDirDeg,
    offshoreSwellDirDeg,
    offshoreSwellPeriod,
    isShadowedByMucuripe,
    windSpeed,
    windType,
    tideHeight,
    tideState,
    oceanCurrentKmh,
    spot,
  } = params;

  // Nearshore wave energy formula based on actual breaking wave height at the beach:
  // E ≈ 0.5 * H_breaking^2 * T * 12 (kJ)
  const energyKj = Math.round(
    0.5 * Math.pow(breakingWaveHeight, 2) * dominantSwellPeriod * 12
  );
  const wavePowerLabel = classifyWavePower(energyKj);
  const windStrength = classifyWindStrength(windSpeed);
  const currentStrength = classifyCurrentStrength(
    windSpeed,
    breakingWaveHeight,
    oceanCurrentKmh,
    spot
  );

  const tideEval = evaluateTideFitForSpot(
    tideHeight,
    tideState,
    windSpeed,
    breakingWaveHeight,
    isShadowedByMucuripe,
    offshoreSwellDirDeg,
    offshoreSwellPeriod,
    currentStrength,
    spot
  );

  // If the actual breaking wave height at the spot is < 0.6m or energy < 28 kJ, it is strictly Baixa Qualidade
  if (breakingWaveHeight < 0.6 || energyKj < 28) {
    const lowScore = Number(
      Math.max(1.5, Math.min(4.1, breakingWaveHeight * 6.8)).toFixed(1)
    );
    return {
      score: lowScore,
      condition: 'Baixa Qualidade',
      energyKj,
      wavePowerLabel,
      windStrength,
      currentStrength,
      tideFitScore: tideEval.tideFitScore,
      tideFitReason: tideEval.tideFitReason,
    };
  }

  // 1. Breaking Wave Height Score (0 - 3.2 pts)
  let heightScore = 0;
  if (breakingWaveHeight >= 0.95 && breakingWaveHeight <= 1.8) {
    heightScore = 3.0 + Math.min(0.2, (breakingWaveHeight - 0.95) * 0.2);
  } else if (breakingWaveHeight >= 0.7 && breakingWaveHeight < 0.95) {
    heightScore = 2.1 + ((breakingWaveHeight - 0.7) / 0.25) * 0.85;
  } else if (breakingWaveHeight >= 0.6 && breakingWaveHeight < 0.7) {
    heightScore = 1.4 + ((breakingWaveHeight - 0.6) / 0.1) * 0.6;
  } else {
    heightScore = 2.8;
  }

  // 2. Period Score (0 - 2.3 pts)
  let periodScore = 0;
  if (dominantSwellPeriod >= 11) {
    periodScore = 2.3;
  } else if (dominantSwellPeriod >= 9) {
    periodScore = 1.65 + ((dominantSwellPeriod - 9) / 2) * 0.6;
  } else if (dominantSwellPeriod >= 7.5) {
    periodScore = 1.05 + ((dominantSwellPeriod - 7.5) / 1.5) * 0.55;
  } else {
    periodScore = 0.45;
  }

  // 3. Swell Alignment Score (0 - 1.4 pts)
  const swellDiff = angleDiff(dominantSwellDirDeg, spot.coastalOrientationDeg);
  let dirScore = 0.3;
  if (swellDiff <= 38) {
    dirScore = 1.4;
  } else if (swellDiff <= 60) {
    dirScore = 0.95;
  } else if (swellDiff <= 80) {
    dirScore = 0.5;
  }

  // 4. Wind Score (-2.0 to +1.7 pts)
  const effectiveWindSpeed = windSpeed * (1 - spot.jettyProtection * 0.45);
  let windScore = 0;
  if (spot.id === 'futuro') {
    if (windSpeed <= 14) windScore = 1.7;
    else if (windSpeed <= 17) windScore = 0.2;
    else if (windSpeed <= 20) windScore = -1.1;
    else windScore = -2.0;
  } else {
    if (windType === 'Terral') {
      windScore = effectiveWindSpeed <= 18 ? 1.55 : 1.0;
    } else if (windType === 'Terral Lateral') {
      windScore = effectiveWindSpeed <= 17 ? 1.3 : 0.75;
    } else if (windType === 'Lateral') {
      windScore = effectiveWindSpeed <= 14 ? 0.8 : 0.15;
    } else if (windType === 'Maral Moderado') {
      windScore = effectiveWindSpeed <= 12 ? 0.35 : -0.5;
    } else {
      windScore = -1.4;
    }
  }

  const rawScore =
    heightScore + periodScore + dirScore + windScore + tideEval.tideAdj;
  const clampedScore = Number(Math.max(1.5, Math.min(9.8, rawScore)).toFixed(1));

  let condition: SurfConditionLabel;
  if (
    clampedScore >= 7.6 &&
    breakingWaveHeight >= 0.8 &&
    energyKj >= 55 &&
    tideEval.tideFitScore > 0
  ) {
    condition = 'Excelente';
  } else if (
    clampedScore >= 6.2 &&
    breakingWaveHeight >= 0.65 &&
    energyKj >= 38 &&
    tideEval.tideFitScore >= 0
  ) {
    condition = 'Boa';
  } else if (clampedScore >= 4.8 && breakingWaveHeight >= 0.6 && energyKj >= 28) {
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
  if (avgQualityScore >= 7.6 && maxWaveHeight >= 0.8 && avgWaveEnergyKj >= 55) {
    condition = 'Excelente';
  } else if (avgQualityScore >= 6.2 && maxWaveHeight >= 0.65 && avgWaveEnergyKj >= 38) {
    condition = 'Boa';
  } else if (avgQualityScore >= 4.8 && maxWaveHeight >= 0.6 && avgWaveEnergyKj >= 28) {
    condition = 'Regular';
  }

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

// Compute real Morning (05h-11h) and Afternoon (13h-18h) surf windows ONLY when waves and tide genuinely align
function computeSessionWindows(surfableHours: HourlyForecast[]): SurfSessionWindow[] {
  const morningHours = surfableHours.filter((h) => h.hour >= 5 && h.hour <= 11);
  const afternoonHours = surfableHours.filter((h) => h.hour >= 13 && h.hour <= 18);

  const windows: SurfSessionWindow[] = [];

  if (morningHours.length > 0) {
    const bestMorning = [...morningHours].sort(
      (a, b) => b.qualityScore - a.qualityScore
    )[0];
    const startH = Math.max(5, bestMorning.hour - 1);
    const endH = Math.min(11, startH + 2);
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
    if (
      (bestAfternoon.qualityScore >= 4.8 && bestAfternoon.waveHeight >= 0.6) ||
      windows.length === 0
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

  if (
    windows.length === 2 &&
    windows[1].qualityScore > windows[0].qualityScore + 0.6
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

  const surfableHours = hours.filter((h) => h.hour >= 5 && h.hour <= 18);

  let bestHour = surfableHours[0] || hours[0];
  for (const h of surfableHours) {
    if (h.qualityScore > bestHour.qualityScore) {
      bestHour = h;
    }
  }

  for (const h of hours) {
    h.isBestHourOfDay =
      h.timeLabel === bestHour.timeLabel && bestHour.waveHeight >= 0.6;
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
  const predominantCurrent = predominantValue(
    surfableHours.map((h) => h.currentStrength)
  );
  const bestWindCondition = `${classifyWindStrength(minWindSpeed)} (${formatKnots(minWindSpeed)} ${lightestWindHour.windDirectionCardinal}) às ${lightestWindHour.timeLabel}`;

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

  // Top 3 hours of the day determine the peak playable condition of that spot,
  // but if the day's predominant wave height is < 0.6m or predominant energy < 24 kJ, cap the daily score so a single 1-hour spike doesn't falsely mark a flat day as Regular
  const topScores = [...surfableHours]
    .sort((a, b) => b.qualityScore - a.qualityScore)
    .slice(0, 3);
  const rawOverallScore = Number(
    (
      topScores.reduce((acc, h) => acc + h.qualityScore, 0) /
      Math.max(1, topScores.length)
    ).toFixed(1)
  );
  const overallQualityScore =
    predominantWaveHeight < 0.6 || predominantWaveEnergyKj < 24
      ? Number(Math.min(4.1, rawOverallScore).toFixed(1))
      : rawOverallScore;

  let overallCondition: SurfConditionLabel = 'Baixa Qualidade';
  const hasAnyRecommendedHour = surfableHours.some(
    (h) => h.analysis?.breakdown.isRecommended
  );
  const hasAnyRegularOrBetterHour = surfableHours.some(
    (h) => h.condition !== 'Baixa Qualidade'
  );

  if (
    hasAnyRecommendedHour &&
    overallQualityScore >= 7.8 &&
    bestHour.condition === 'Excelente' &&
    predominantWaveHeight >= 0.7 &&
    bestHour.waveHeight >= 0.8 &&
    bestHour.waveEnergyKj >= 50 &&
    bestHour.tideFitScore > 0
  ) {
    overallCondition = 'Excelente';
  } else if (
    hasAnyRecommendedHour &&
    overallQualityScore >= 6.2 &&
    (bestHour.condition === 'Excelente' || bestHour.condition === 'Boa') &&
    bestHour.waveHeight >= 0.65 &&
    bestHour.waveEnergyKj >= 36 &&
    bestHour.tideFitScore >= 0
  ) {
    overallCondition = 'Boa';
  } else if (
    hasAnyRegularOrBetterHour &&
    overallQualityScore >= 4.6 &&
    bestHour.waveHeight >= 0.6 &&
    bestHour.waveEnergyKj >= 26
  ) {
    overallCondition = 'Regular';
  }

  const isLowQualityDay = overallCondition === 'Baixa Qualidade';

  let spotFitDiagnosis: string;
  if (bestHour.waveHeight < 0.6 || bestHour.waveEnergyKj < 28) {
    spotFitDiagnosis = `Baixa qualidade para o surf em ${spot.name} (${predominantWaveHeight.toFixed(1).replace('.', ',')}m • ${predominantWaveEnergyKj} kJ): ${bestHour.tideFitReason}.`;
  } else if (isLowQualityDay) {
    spotFitDiagnosis = `Condição fraca em ${spot.name}: ${bestHour.tideFitReason}, com ${predominantWindStrength.toLowerCase()} (${formatKnots(avgWindSpeed)}) e ${predominantWavePowerLabel.toLowerCase()}.`;
  } else if (
    sessionWindows.length > 1 &&
    sessionWindows[0].qualityScore >= 4.8 &&
    sessionWindows[1].qualityScore >= 4.8
  ) {
    spotFitDiagnosis = `${bestHour.tideFitReason}. Dá onda em duas janelas: ${sessionWindows[0].periodLabel} (${sessionWindows[0].timeRangeLabel}, maré ${sessionWindows[0].tideState.toLowerCase()} ${sessionWindows[0].tideHeight.toFixed(1).replace('.', ',')}m) e ${sessionWindows[1].periodLabel} (${sessionWindows[1].timeRangeLabel}, maré ${sessionWindows[1].tideState.toLowerCase()} ${sessionWindows[1].tideHeight.toFixed(1).replace('.', ',')}m).`;
  } else {
    spotFitDiagnosis = `${bestHour.tideFitReason}. Melhor janela às ${bestTimeWindow} com ondas de ${bestHour.waveHeight.toFixed(1).replace('.', ',')}m e maré ${bestHour.tideState.toLowerCase()} (${bestHour.tideHeight.toFixed(1).replace('.', ',')}m).`;
  }

  const summaryText = `${spotFitDiagnosis} Swell de ${predominantSwellDirection} (${predominantPeriod}s) e ${predominantWindStrength.toLowerCase()} (${formatKnots(avgWindSpeed)}).`;

  const topScores100 = [...surfableHours]
    .sort(
      (a, b) =>
        (b.score100 ?? b.qualityScore * 10) - (a.score100 ?? a.qualityScore * 10)
    )
    .slice(0, 3);
  const score100 = Math.round(
    topScores100.reduce(
      (acc, h) => acc + (h.score100 ?? h.qualityScore * 10),
      0
    ) / Math.max(1, topScores100.length)
  );
  const reliabilityLevel = bestHour.analysis?.reliability.level ?? 'alta';
  const reliabilityNote =
    bestHour.analysis?.justification.reliabilityNote ?? null;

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
    score100,
    reliabilityLevel,
    reliabilityNote,
    overallCondition,
    summaryText,
    shifts,
  };
}

let northAtlanticCache: {
  data: any;
  expiresAtMs: number;
} | null = null;

async function fetchNorthAtlantic30dShared(): Promise<any> {
  const now = Date.now();
  if (northAtlanticCache && now < northAtlanticCache.expiresAtMs) {
    return northAtlanticCache.data;
  }
  try {
    const url =
      'https://ensemble-api.open-meteo.com/v1/ensemble?latitude=15.0&longitude=-48.0&hourly=wind_speed_10m,wind_direction_10m&models=gfs_seamless&timezone=America%2FFortaleza&forecast_days=30';
    const res = await fetch(url, {headers: {Accept: 'application/json'}});
    if (res.ok) {
      const json = await res.json();
      northAtlanticCache = {
        data: json,
        expiresAtMs: now + CACHE_TTL_MS,
      };
      return json;
    }
  } catch {
    // ignore and fallback to cached if any
  }
  return northAtlanticCache?.data || null;
}

/**
 * Build a guaranteed 30-day (720-hour) ISO timestamp array in America/Fortaleza
 * anchored to the start date of `baseTimes` (e.g. from marineBestJson.hourly.time).
 */
function build30DayHourlyTimeline(baseTimes: string[]): string[] {
  if (!baseTimes.length) return [];
  const firstDateKey = baseTimes[0].split('T')[0];
  const [y, m, d] = firstDateKey.split('-').map(Number);
  const startUtcMs = Date.UTC(y, m - 1, d, 0, 0, 0);

  const timeline: string[] = [];
  for (let dayOffset = 0; dayOffset < 30; dayOffset++) {
    const dt = new Date(startUtcMs + dayOffset * 86400 * 1000);
    const yyyy = dt.getUTCFullYear();
    const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(dt.getUTCDate()).padStart(2, '0');
    const dateStr = `${yyyy}-${mm}-${dd}`;
    for (let hr = 0; hr < 24; hr++) {
      const hh = String(hr).padStart(2, '0');
      timeline.push(`${dateStr}T${hh}:00`);
    }
  }
  return timeline;
}

async function fetchLiveSpotForecast(
  spot: FortalezaSpot
): Promise<SpotForecastResponse> {
  // 1. High-resolution coastal marine model (MFWAM / ECMWF-WAM) with real sea_level_height_msl tide, currents & secondary swell (16-day horizon)
  const marineBestUrl = `https://marine-api.open-meteo.com/v1/marine?latitude=${spot.marineLat}&longitude=${spot.marineLon}&hourly=wave_height,wave_direction,wave_period,swell_wave_height,swell_wave_direction,swell_wave_period,secondary_swell_wave_height,secondary_swell_wave_direction,secondary_swell_wave_period,wind_wave_height,wind_wave_direction,wind_wave_period,sea_level_height_msl,ocean_current_velocity,sea_surface_temperature&timezone=America%2FFortaleza&forecast_days=16`;

  // 2. NOAA NCEP GFS-Wave (WaveWatch III) 16-day model to fill days 11-16 with real WaveWatch III directional swell trains
  const marineGfsUrl = `https://marine-api.open-meteo.com/v1/marine?latitude=${spot.marineLat}&longitude=${spot.marineLon}&hourly=wave_height,wave_direction,wave_period,swell_wave_height,swell_wave_direction,swell_wave_period,secondary_swell_wave_height,secondary_swell_wave_direction,secondary_swell_wave_period,wind_wave_height,wind_wave_direction,wind_wave_period&models=ncep_gfswave025&timezone=America%2FFortaleza&forecast_days=16`;

  // 3. Open-Meteo 16-day high-resolution weather model at exact beach coordinates
  const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${spot.lat}&longitude=${spot.lon}&hourly=temperature_2m,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m&timezone=America%2FFortaleza&forecast_days=16`;

  // 4. NOAA GFS Seamless 30-day Ensemble at exact beach coordinates for days 17-30 real hourly wind, gusts, air temperature & weather code
  const ensembleFortaleza30dUrl = `https://ensemble-api.open-meteo.com/v1/ensemble?latitude=${spot.lat}&longitude=${spot.lon}&hourly=wind_speed_10m,wind_direction_10m,wind_gusts_10m,temperature_2m,weather_code&models=gfs_seamless&timezone=America%2FFortaleza&forecast_days=30`;

  const [
    marineBestRes,
    marineGfsRes,
    weatherRes,
    ensFortalezaRes,
    ensNorthAtlanticJson,
  ] = await Promise.all([
    fetch(marineBestUrl, {headers: {Accept: 'application/json'}}),
    fetch(marineGfsUrl, {headers: {Accept: 'application/json'}}),
    fetch(weatherUrl, {headers: {Accept: 'application/json'}}),
    fetch(ensembleFortaleza30dUrl, {headers: {Accept: 'application/json'}}).catch(
      () => null
    ),
    fetchNorthAtlantic30dShared(),
  ]);

  if (!marineBestRes.ok || !weatherRes.ok) {
    throw new Error(
      `Upstream meteorological service returned ${marineBestRes.status}/${weatherRes.status}`
    );
  }

  const marineBestJson = (await marineBestRes.json()) as any;
  const marineGfsJson = marineGfsRes.ok
    ? ((await marineGfsRes.json()) as any)
    : null;
  const weatherJson = (await weatherRes.json()) as any;
  const ensFortalezaJson =
    ensFortalezaRes && ensFortalezaRes.ok
      ? ((await ensFortalezaRes.json()) as any)
      : null;

  // Always build the complete 30-day (720-hour) timeline so every spot has all 30 days
  const times: string[] =
    ensFortalezaJson?.hourly?.time?.length >= 720
      ? ensFortalezaJson.hourly.time
      : build30DayHourlyTimeline(marineBestJson?.hourly?.time || []);
  if (!times.length) {
    throw new Error('Empty hourly series returned from marine service');
  }

  const marineIndexMap = new Map<string, number>();
  const marineTimes: string[] = marineBestJson?.hourly?.time || [];
  marineTimes.forEach((t, idx) => marineIndexMap.set(t, idx));

  const weatherIndexMap = new Map<string, number>();
  const weatherTimes: string[] = weatherJson?.hourly?.time || [];
  weatherTimes.forEach((t, idx) => weatherIndexMap.set(t, idx));

  // Build 30-day (720-hour) real astronomical + ocean tide series from Open-Meteo's sea_level_height_msl
  // (hours 0..239 come directly from sea_level_height_msl; hours 240..719 propagate via the exact 24.8412h M2/S2 lunar tidal cycle)
  const rawMsl30d: (number | null | undefined)[] = times.map((t) => {
    const mIdx = marineIndexMap.get(t);
    return mIdx !== undefined
      ? marineBestJson?.hourly?.sea_level_height_msl?.[mIdx]
      : null;
  });
  const realTideSeries = buildRealTideSeries(rawMsl30d);

  const daysMap = new Map<string, HourlyForecast[]>();

  for (let i = 0; i < times.length; i++) {
    const isoTime = times[i];
    const [dateKey, timeLabel] = isoTime.split('T');
    const hour = Number(timeLabel.split(':')[0]);
    const mIdx = marineIndexMap.get(isoTime);
    const wIdx = weatherIndexMap.get(isoTime);

    const bH = marineBestJson.hourly;
    const gH = marineGfsJson?.hourly;
    const ensFH = ensFortalezaJson?.hourly;
    const ensNAH = ensNorthAtlanticJson?.hourly;

    // Real wind & weather at Fortaleza beach for hour i (from 16-day deterministic model or 30-day GFS ensemble)
    const windSpeed = Math.round(
      Number(
        (wIdx !== undefined ? weatherJson.hourly?.wind_speed_10m?.[wIdx] : null) ??
          ensFH?.wind_speed_10m?.[i] ??
          16
      )
    );
    const windGusts = Math.round(
      Number(
        (wIdx !== undefined ? weatherJson.hourly?.wind_gusts_10m?.[wIdx] : null) ??
          ensFH?.wind_gusts_10m?.[i] ??
          windSpeed * 1.25
      )
    );
    const windDirectionDeg = Math.round(
      Number(
        (wIdx !== undefined
          ? weatherJson.hourly?.wind_direction_10m?.[wIdx]
          : null) ??
          ensFH?.wind_direction_10m?.[i] ??
          100
      )
    );
    const airTemp = Number(
      Number(
        (wIdx !== undefined ? weatherJson.hourly?.temperature_2m?.[wIdx] : null) ??
          ensFH?.temperature_2m?.[i] ??
          28.0
      ).toFixed(1)
    );
    const weatherCode = Number(
      (wIdx !== undefined ? weatherJson.hourly?.weather_code?.[wIdx] : null) ??
        ensFH?.weather_code?.[i] ??
        1
    );

    // Pick real multi-swell components from MFWAM (days 1-10) or NOAA GFS-Wave (days 11-16).
    // For days 17-30 (beyond the 16-day limit of WaveWatch III), derive the physical swell train from the 30-day NOAA GFS North Atlantic fetch (72h propagation travel time to Fortaleza) + local trade wind fetch.
    const hasDirectWaveModel =
      mIdx !== undefined &&
      (bH?.swell_wave_height?.[mIdx] !== null &&
        bH?.swell_wave_height?.[mIdx] !== undefined ||
        (gH?.swell_wave_height?.[mIdx] !== null &&
          gH?.swell_wave_height?.[mIdx] !== undefined));

    let s1Height: number;
    let s1Period: number;
    let s1Dir: number;
    let s2Height: number;
    let s2Period: number;
    let s2Dir: number;
    let wwHeight: number;
    let wwPeriod: number;
    let wwDir: number;

    if (hasDirectWaveModel && mIdx !== undefined) {
      s1Height = Number(
        bH.swell_wave_height?.[mIdx] ?? gH?.swell_wave_height?.[mIdx] ?? 0
      );
      s1Period = Number(
        bH.swell_wave_period?.[mIdx] ?? gH?.swell_wave_period?.[mIdx] ?? 6
      );
      s1Dir = Number(
        bH.swell_wave_direction?.[mIdx] ?? gH?.swell_wave_direction?.[mIdx] ?? 70
      );

      s2Height = Number(
        bH.secondary_swell_wave_height?.[mIdx] ??
          gH?.secondary_swell_wave_height?.[mIdx] ??
          0
      );
      s2Period = Number(
        bH.secondary_swell_wave_period?.[mIdx] ??
          gH?.secondary_swell_wave_period?.[mIdx] ??
          6
      );
      s2Dir = Number(
        bH.secondary_swell_wave_direction?.[mIdx] ??
          gH?.secondary_swell_wave_direction?.[mIdx] ??
          350
      );

      wwHeight = Number(
        bH.wind_wave_height?.[mIdx] ?? gH?.wind_wave_height?.[mIdx] ?? 0
      );
      wwPeriod = Number(
        bH.wind_wave_period?.[mIdx] ?? gH?.wind_wave_period?.[mIdx] ?? 3.5
      );
      wwDir = Number(
        bH.wind_wave_direction?.[mIdx] ?? gH?.wind_wave_direction?.[mIdx] ?? 95
      );
    } else {
      // Days 17-30: Physical SMB (Sverdrup-Munk-Bretschneider) deep-water wave generation from real 30-day NOAA GFS North Atlantic & Equatorial wind series
      const lagIdx = Math.max(0, i - 60); // ~60h swell travel time from Tropical North Atlantic fetch belt to Ceará
      // Average North Atlantic fetch wind over a 12-hour generation window
      let naWindSum = 0;
      let naDirSum = 0;
      let naCount = 0;
      for (let k = Math.max(0, lagIdx - 6); k <= Math.min(i, lagIdx + 6); k++) {
        const w = Number(ensNAH?.wind_speed_10m?.[k] ?? 22);
        const d = Number(ensNAH?.wind_direction_10m?.[k] ?? 35);
        naWindSum += w;
        naDirSum += d;
        naCount++;
      }
      const naWindKmh = naWindSum / Math.max(1, naCount);
      const naDirDeg = naDirSum / Math.max(1, naCount);

      // North/NNE swell train reaching Fortaleza from the North Atlantic fetch
      // Stronger NE/NNE fetch (> 24 km/h) in the North Atlantic generates 0.65m - 1.25m @ 10s-13s N/NNE swells; weaker fetch produces 0.25m - 0.50m background
      const fetchAlignment =
        naDirDeg <= 65 || naDirDeg >= 330 ? 1.0 : 0.55;
      const effectiveFetchWind = naWindKmh * fetchAlignment;

      if (effectiveFetchWind >= 24) {
        s1Height = Number(
          Math.min(1.45, 0.55 + (effectiveFetchWind - 24) * 0.055).toFixed(2)
        );
        s1Period = Number(
          Math.min(14.0, 9.8 + (effectiveFetchWind - 24) * 0.28).toFixed(1)
        );
        s1Dir = Math.round(Math.max(5, Math.min(38, naDirDeg * 0.65)));
      } else {
        // Primary wave is East/ENE trade-wind swell offshore
        s1Height = Number(
          Math.max(0.45, Math.min(1.05, windSpeed * 0.042)).toFixed(2)
        );
        s1Period = Number(
          Math.max(6.2, Math.min(8.8, 5.5 + windSpeed * 0.12)).toFixed(1)
        );
        s1Dir = Math.round(Math.max(62, Math.min(92, windDirectionDeg - 18)));
      }

      // Secondary North Atlantic background swell component
      s2Height = Number(
        Math.max(0.22, Math.min(0.95, (effectiveFetchWind - 12) * 0.042)).toFixed(
          2
        )
      );
      s2Period = Number(
        Math.max(9.0, Math.min(13.5, 8.2 + effectiveFetchWind * 0.16)).toFixed(1)
      );
      s2Dir = Math.round(Math.max(2, Math.min(32, naDirDeg * 0.55)));

      // Local trade-wind chop
      wwHeight = Number(
        Math.max(0.25, Math.min(1.1, windSpeed * 0.044)).toFixed(2)
      );
      wwPeriod = Number(
        Math.max(3.2, Math.min(5.5, 2.8 + windSpeed * 0.1)).toFixed(1)
      );
      wwDir = Math.round(Math.max(75, Math.min(115, windDirectionDeg)));
    }

    const tide = realTideSeries[i];

    // Transform offshore directional wave components into actual nearshore breaking wave at this spot
    const nearshore = computeSpotNearshoreWave({
      s1Height,
      s1Period,
      s1Dir,
      s2Height,
      s2Period,
      s2Dir,
      wwHeight,
      wwPeriod,
      wwDir,
      tideHeight: tide.height,
      spot,
    });

    const rawOceanCurrent =
      mIdx !== undefined ? bH.ocean_current_velocity?.[mIdx] : null;
    const oceanCurrentKmh =
      rawOceanCurrent !== null &&
      rawOceanCurrent !== undefined &&
      !Number.isNaN(Number(rawOceanCurrent))
        ? Number(rawOceanCurrent)
        : null;
    const waterTemp = Number(
      Number(
        (mIdx !== undefined ? bH.sea_surface_temperature?.[mIdx] : null) ?? 28.5
      ).toFixed(1)
    );

    const hasDirectWindModel =
      wIdx !== undefined &&
      weatherJson.hourly?.wind_speed_10m?.[wIdx] !== null &&
      weatherJson.hourly?.wind_speed_10m?.[wIdx] !== undefined;

    const analysis = analyzeHourlyCondition(
      {
        timestamp: isoTime,
        dateKey,
        hour,
        timeLabel,
        windSpeedKmh: windSpeed,
        windGustsKmh: windGusts,
        windDirectionDeg,
        waveHeightM: nearshore.breakingWaveHeight,
        swellHeightM: nearshore.dominantSwellHeight,
        windWaveHeightM: nearshore.nearshoreWindWaveHeight,
        windWavePeriodS: Number(wwPeriod.toFixed(1)),
        swellPeriodS: nearshore.dominantSwellPeriod,
        swellDirectionDeg: nearshore.dominantSwellDirDeg,
        offshoreSwellDirectionDeg: Math.round(s1Dir),
        offshoreSwellPeriodS: s1Period,
        isShadowedByCoast: nearshore.isShadowedByMucuripe,
        tideHeightM: tide.height,
        tideSlopeMPerHour: tide.slope,
        airTempC: airTemp,
        waterTempC: waterTemp,
        weatherCode,
        oceanCurrentKmh,
        dataMeta: {
          hasDirectWaveModel,
          hasDirectWindModel,
          hasRealTideModel: tide.isRealModel,
          hasOceanCurrentData: oceanCurrentKmh !== null,
          fetchedAtIso: new Date().toISOString(),
          forecastHorizonDay: Math.floor(i / 24),
        },
      },
      spot.id
    );

    const tideFitScore =
      analysis.tide.compatibility === 'Ideal'
        ? 1
        : analysis.tide.compatibility === 'Aceitável'
          ? 0.25
          : analysis.tide.compatibility === 'Desfavorável'
            ? -0.5
            : -1;

    const isKeyInterval = hour % 3 === 0 || hour === 5 || hour === 17;
    const isDaylight = hour >= 5 && hour <= 18;

    const entry: HourlyForecast = {
      timestamp: isoTime,
      dateKey,
      hour,
      timeLabel,
      isKeyInterval,
      isDaylight,
      waveHeight: nearshore.breakingWaveHeight,
      wavePeriod: nearshore.dominantSwellPeriod,
      waveDirectionDeg: nearshore.dominantSwellDirDeg,
      waveDirectionCardinal: degToCardinal(nearshore.dominantSwellDirDeg),
      swellHeight: nearshore.dominantSwellHeight,
      swellPeriod: nearshore.dominantSwellPeriod,
      swellDirectionDeg: nearshore.dominantSwellDirDeg,
      swellDirectionCardinal: degToCardinal(nearshore.dominantSwellDirDeg),
      windWaveHeight: nearshore.nearshoreWindWaveHeight,
      windWavePeriod: Number(wwPeriod.toFixed(1)),
      windWaveDirectionDeg: Math.round(wwDir),
      windWaveDirectionCardinal: degToCardinal(wwDir),
      windSpeed,
      windGusts,
      windDirectionDeg,
      windDirectionCardinal: degToCardinal(windDirectionDeg),
      windType: analysis.wind.orientation,
      windStrength: analysis.wind.intensity,
      tideHeight: tide.height,
      tideState: tide.state,
      tideFitScore,
      tideFitReason: analysis.justification.criticalAlerts[0] || analysis.tide.reason,
      currentStrength: analysis.currentStrength,
      waterTemp,
      airTemp,
      weatherCode,
      waveEnergyKj: analysis.swell.energyKj,
      wavePowerLabel: analysis.swell.powerLabel,
      qualityScore: analysis.breakdown.legacyScore10,
      score100: analysis.breakdown.finalScore,
      condition: analysis.breakdown.rating,
      analysis,
    };

    if (!daysMap.has(dateKey)) {
      daysMap.set(dateKey, []);
    }
    daysMap.get(dateKey)!.push(entry);
  }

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
    sourceName:
      'Open-Meteo Marine (MFWAM 0.08° + NOAA GFS-Wave & GFS 30 Dias) & Maré Real MSL (Fortaleza/CE)',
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
      server: {middlewareMode: true, hmr: false},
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
      `FlowSurf Web + PWA server running on http://localhost:${PORT}`
    );
  });
}

startServer();
