import {FORTALEZA_SPOTS, getFortalezaSpotById} from '../data/fortalezaSpots.ts';
import {
  analyzeHourlyCondition,
  computeCombinedWaveEnergyKj,
  computeWaveEnergyKj,
  formatKnots,
  normalizeDeg,
} from '../engine/index.ts';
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
} from '../types/surf.ts';

// DHN Chart Datum (NR - Nível de Redução) offset for Porto do Mucuripe (Fortaleza/CE)
// Mean Sea Level (Z0) at Porto do Mucuripe is ~1.50m above DHN Chart Datum (marés variam de 0.0m a 3.1m)
const FORTALEZA_DHN_MSL_OFFSET_M = 1.5;
const CACHE_TTL_MS = 15 * 60 * 1000;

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
  const diffFromSeaward = angleDiff(
    windDirectionDeg,
    spot.coastalOrientationDeg
  );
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
  if (energyKj >= 220) return 'Potência Forte';
  if (energyKj >= 75) return 'Potência Moderada';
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

  const transmitComponent = (
    H: number,
    T: number,
    dirDeg: number,
    isWindWave: boolean
  ): number => {
    if (!H || H <= 0.02) return 0;
    const normDir = dirDeg > 180 ? dirDeg - 360 : dirDeg;

    if (spot.id === 'futuro') {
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
      // Praia do Icaraí lies west of Barra do Ceará on an open NNE beach break with wide NNW–NE reception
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

    if (isWindWave) {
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

    let dirFactor = 0.04;
    if (normDir >= -35 && normDir <= 40) {
      dirFactor =
        spot.id === 'iracema'
          ? 0.9
          : spot.id === 'leste-oeste'
            ? 0.92
            : 0.9;
    } else if (normDir > 40 && normDir <= 54) {
      dirFactor = T >= 10 ? 0.68 : T >= 8.2 ? 0.46 : 0.22;
      if (spot.id === 'barra-do-ceara') dirFactor *= 1.06;
    } else if (normDir > 54 && normDir <= 75) {
      dirFactor = T >= 11.5 ? 0.28 : T >= 9.5 ? 0.16 : 0.07;
    } else {
      dirFactor = 0.03;
    }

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

    let bathymetryTideFactor = 1.0;
    if (spot.tideRuleType === 'meia-pra-cima') {
      if (tideHeight < 1.05) bathymetryTideFactor = 0.76;
      else if (tideHeight > 2.25) bathymetryTideFactor = 0.82;
    } else if (spot.tideRuleType === 'meia-pra-baixo') {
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

  // Compare true physical wave energy (E ∝ H^2 * T^2) so real long-period swells properly dominate short chop
  const e1Near = h1Near * h1Near * Math.pow(Math.max(4, s1Period), 2);
  const e2Near = h2Near * h2Near * Math.pow(Math.max(4, s2Period), 2);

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

function evaluateTideFitForSpot(
  tideHeight: number,
  tideState: TideStateLabel,
  windSpeed: number,
  breakingWaveHeight: number,
  isShadowedByMucuripe: boolean,
  offshoreSwellDirDeg: number,
  offshoreSwellPeriod: number,
  currentStrength:
    | 'Correnteza Fraca'
    | 'Correnteza Moderada'
    | 'Correnteza Forte',
  spot: FortalezaSpot
): {tideAdj: number; tideFitScore: number; tideFitReason: string} {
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
  currentStrength:
    | 'Correnteza Fraca'
    | 'Correnteza Moderada'
    | 'Correnteza Forte';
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

  const energyKj = computeWaveEnergyKj(breakingWaveHeight, dominantSwellPeriod);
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

  const swellDiff = angleDiff(dominantSwellDirDeg, spot.coastalOrientationDeg);
  let dirScore = 0.3;
  if (swellDiff <= 38) {
    dirScore = 1.4;
  } else if (swellDiff <= 60) {
    dirScore = 0.95;
  } else if (swellDiff <= 80) {
    dirScore = 0.5;
  }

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
  } else if (
    avgQualityScore >= 6.2 &&
    maxWaveHeight >= 0.65 &&
    avgWaveEnergyKj >= 38
  ) {
    condition = 'Boa';
  } else if (
    avgQualityScore >= 4.8 &&
    maxWaveHeight >= 0.6 &&
    avgWaveEnergyKj >= 28
  ) {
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

function computeSessionWindows(
  surfableHours: HourlyForecast[]
): SurfSessionWindow[] {
  const morningHours = surfableHours.filter((h) => h.hour >= 5 && h.hour <= 11);
  const afternoonHours = surfableHours.filter(
    (h) => h.hour >= 13 && h.hour <= 18
  );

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
    .sort((a, b) => (b.score100 ?? b.qualityScore * 10) - (a.score100 ?? a.qualityScore * 10))
    .slice(0, 3);
  const score100 = Math.round(
    topScores100.reduce((acc, h) => acc + (h.score100 ?? h.qualityScore * 10), 0) /
      Math.max(1, topScores100.length)
  );
  const reliabilityLevel = bestHour.analysis?.reliability.level ?? 'alta';
  const reliabilityNote = bestHour.analysis?.justification.reliabilityNote ?? null;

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

let northAtlanticClientCache: {
  data: any;
  expiresAtMs: number;
} | null = null;

async function fetchNorthAtlantic30dClient(forceRefresh = false): Promise<any> {
  const now = Date.now();
  if (
    !forceRefresh &&
    northAtlanticClientCache &&
    now < northAtlanticClientCache.expiresAtMs
  ) {
    return northAtlanticClientCache.data;
  }
  try {
    const url =
      'https://ensemble-api.open-meteo.com/v1/ensemble?latitude=15.0&longitude=-48.0&hourly=wind_speed_10m,wind_direction_10m&models=gfs_seamless&timezone=America%2FFortaleza&forecast_days=30';
    const res = await fetch(url, {
      headers: {Accept: 'application/json'},
      cache: forceRefresh ? 'no-store' : 'default',
    });
    if (res.ok) {
      const json = await res.json();
      northAtlanticClientCache = {
        data: json,
        expiresAtMs: now + CACHE_TTL_MS,
      };
      return json;
    }
  } catch {
    // ignore
  }
  return northAtlanticClientCache?.data || null;
}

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

/**
 * Direct browser-side Open-Meteo 30-day forecast generator.
 * Used automatically when deployed as a static site (e.g. GitHub Pages) where `/api/*` backend routes do not exist.
 */
export async function fetchClientDirectSpotForecast(
  spotId: string,
  forceRefresh = false
): Promise<SpotForecastResponse> {
  const spot = getFortalezaSpotById(spotId) || FORTALEZA_SPOTS[0];
  const fetchOpts: RequestInit = {
    headers: {Accept: 'application/json'},
    cache: forceRefresh ? 'no-store' : 'default',
  };

  const marineBestUrl = `https://marine-api.open-meteo.com/v1/marine?latitude=${spot.marineLat}&longitude=${spot.marineLon}&hourly=wave_height,wave_direction,wave_period,swell_wave_height,swell_wave_direction,swell_wave_period,secondary_swell_wave_height,secondary_swell_wave_direction,secondary_swell_wave_period,wind_wave_height,wind_wave_direction,wind_wave_period,sea_level_height_msl,ocean_current_velocity,sea_surface_temperature&timezone=America%2FFortaleza&forecast_days=16`;
  const marineGfsUrl = `https://marine-api.open-meteo.com/v1/marine?latitude=${spot.marineLat}&longitude=${spot.marineLon}&hourly=wave_height,wave_direction,wave_period,swell_wave_height,swell_wave_direction,swell_wave_period,secondary_swell_wave_height,secondary_swell_wave_direction,secondary_swell_wave_period,wind_wave_height,wind_wave_direction,wind_wave_period&models=ncep_gfswave025&timezone=America%2FFortaleza&forecast_days=16`;
  const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${spot.lat}&longitude=${spot.lon}&hourly=temperature_2m,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m&timezone=America%2FFortaleza&forecast_days=16`;
  const ensembleFortaleza30dUrl = `https://ensemble-api.open-meteo.com/v1/ensemble?latitude=${spot.lat}&longitude=${spot.lon}&hourly=wind_speed_10m,wind_direction_10m,wind_gusts_10m,temperature_2m,weather_code&models=gfs_seamless&timezone=America%2FFortaleza&forecast_days=30`;

  const [
    marineBestRes,
    marineGfsRes,
    weatherRes,
    ensFortalezaRes,
    ensNorthAtlanticJson,
  ] = await Promise.all([
    fetch(marineBestUrl, fetchOpts),
    fetch(marineGfsUrl, fetchOpts).catch(() => null),
    fetch(weatherUrl, fetchOpts),
    fetch(ensembleFortaleza30dUrl, fetchOpts).catch(() => null),
    fetchNorthAtlantic30dClient(forceRefresh),
  ]);

  if (!marineBestRes.ok || !weatherRes.ok) {
    throw new Error(
      `Falha ao consultar APIs oceanográficas (${marineBestRes.status}/${weatherRes.status})`
    );
  }

  const marineBestJson = (await marineBestRes.json()) as any;
  const marineGfsJson =
    marineGfsRes && marineGfsRes.ok ? ((await marineGfsRes.json()) as any) : null;
  const weatherJson = (await weatherRes.json()) as any;
  const ensFortalezaJson =
    ensFortalezaRes && ensFortalezaRes.ok
      ? ((await ensFortalezaRes.json()) as any)
      : null;

  const times: string[] =
    ensFortalezaJson?.hourly?.time?.length >= 720
      ? ensFortalezaJson.hourly.time
      : build30DayHourlyTimeline(marineBestJson?.hourly?.time || []);

  const marineIndexMap = new Map<string, number>();
  const marineTimes: string[] = marineBestJson?.hourly?.time || [];
  marineTimes.forEach((t, idx) => marineIndexMap.set(t, idx));

  const weatherIndexMap = new Map<string, number>();
  const weatherTimes: string[] = weatherJson?.hourly?.time || [];
  weatherTimes.forEach((t, idx) => weatherIndexMap.set(t, idx));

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

    const hasDirectWaveModel =
      mIdx !== undefined &&
      ((bH?.swell_wave_height?.[mIdx] !== null &&
        bH?.swell_wave_height?.[mIdx] !== undefined) ||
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
      const lagIdx = Math.max(0, i - 60);
      let naWindSum = 0;
      let naSinSum = 0;
      let naCosSum = 0;
      let naCount = 0;
      for (let k = Math.max(0, lagIdx - 6); k <= Math.min(i, lagIdx + 6); k++) {
        const w = Number(ensNAH?.wind_speed_10m?.[k] ?? 22);
        const d = Number(ensNAH?.wind_direction_10m?.[k] ?? 35);
        const rad = (d * Math.PI) / 180;
        naWindSum += w;
        naSinSum += Math.sin(rad);
        naCosSum += Math.cos(rad);
        naCount++;
      }
      const naWindKmh = naWindSum / Math.max(1, naCount);
      // True circular vector average so NNW (350°) and NNE (10°) average to North (0°), never South (180°)
      const naDirDeg = normalizeDeg(
        (Math.atan2(naSinSum / Math.max(1, naCount), naCosSum / Math.max(1, naCount)) *
          180) /
          Math.PI
      );
      const signedNaDir = naDirDeg > 180 ? naDirDeg - 360 : naDirDeg;

      const fetchAlignment = signedNaDir >= -35 && signedNaDir <= 65 ? 1.0 : 0.55;
      const effectiveFetchWind = naWindKmh * fetchAlignment;

      if (effectiveFetchWind >= 24) {
        s1Height = Number(
          Math.min(1.45, 0.55 + (effectiveFetchWind - 24) * 0.055).toFixed(2)
        );
        s1Period = Number(
          Math.min(14.0, 9.8 + (effectiveFetchWind - 24) * 0.28).toFixed(1)
        );
        // Refract North Atlantic corridor cleanly toward Fortaleza's NNW–NNE arrival window
        s1Dir = Math.round(
          normalizeDeg(Math.max(-18, Math.min(42, signedNaDir * 0.65)))
        );
      } else {
        s1Height = Number(
          Math.max(0.45, Math.min(1.05, windSpeed * 0.042)).toFixed(2)
        );
        s1Period = Number(
          Math.max(6.2, Math.min(8.8, 5.5 + windSpeed * 0.12)).toFixed(1)
        );
        s1Dir = Math.round(
          normalizeDeg(Math.max(58, Math.min(95, windDirectionDeg - 18)))
        );
      }

      s2Height = Number(
        Math.max(0.22, Math.min(0.95, (effectiveFetchWind - 12) * 0.042)).toFixed(
          2
        )
      );
      s2Period = Number(
        Math.max(9.0, Math.min(13.5, 8.2 + effectiveFetchWind * 0.16)).toFixed(1)
      );
      s2Dir = Math.round(
        normalizeDeg(Math.max(-16, Math.min(35, signedNaDir * 0.55)))
      );

      wwHeight = Number(
        Math.max(0.25, Math.min(1.1, windSpeed * 0.044)).toFixed(2)
      );
      wwPeriod = Number(
        Math.max(3.2, Math.min(5.5, 2.8 + windSpeed * 0.1)).toFixed(1)
      );
      wwDir = Math.round(normalizeDeg(Math.max(70, Math.min(120, windDirectionDeg))));
    }

    const tide = realTideSeries[i];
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

    // Unattenuated offshore marine wave state (shared 1-to-1 with the ocean map)
    const rawOffshoreWaveHeight =
      hasDirectWaveModel && mIdx !== undefined
        ? Number(
            bH.wave_height?.[mIdx] ??
              gH?.wave_height?.[mIdx] ??
              Math.sqrt(s1Height * s1Height + s2Height * s2Height + wwHeight * wwHeight)
          )
        : Number(
            Math.sqrt(
              s1Height * s1Height + s2Height * s2Height + wwHeight * wwHeight
            ).toFixed(2)
          );
    const e1Off = computeWaveEnergyKj(s1Height, s1Period);
    const e2Off = computeWaveEnergyKj(s2Height, s2Period);
    const domOffIsS2 = e2Off > e1Off && s2Height >= 0.25;
    const offshoreWaveEnergyKj = computeCombinedWaveEnergyKj([
      {heightM: s1Height, periodS: s1Period},
      {heightM: s2Height, periodS: s2Period},
      {heightM: wwHeight, periodS: wwPeriod},
    ]);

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
      offshoreWaveHeight: Number(rawOffshoreWaveHeight.toFixed(2)),
      offshoreSwellHeight: Number((domOffIsS2 ? s2Height : s1Height).toFixed(2)),
      offshoreSwellPeriod: Number((domOffIsS2 ? s2Period : s1Period).toFixed(1)),
      offshoreSwellDirectionDeg: Math.round(domOffIsS2 ? s2Dir : s1Dir),
      offshoreWaveEnergyKj,
      hasDirectWaveModel,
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

export async function fetchClientDirectOverview(
  forceRefresh = false
): Promise<{
  fetchedAt: string;
  forecasts: SpotForecastResponse[];
}> {
  const results = await Promise.all(
    FORTALEZA_SPOTS.map((spot) =>
      fetchClientDirectSpotForecast(spot.id, forceRefresh)
    )
  );
  return {
    fetchedAt: results[0]?.fetchedAt || new Date().toISOString(),
    forecasts: results,
  };
}
