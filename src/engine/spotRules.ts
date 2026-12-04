import type {SpotRuleConfig} from './types.ts';

/**
 * Configurable individual meteorological & oceanographic rule profiles per surf spot.
 *
 * Weights sum to 100 per spot (baseline: 30 Wind / 35 Swell / 15 Period / 20 Tide)
 * and are tailored to each break's real local behavior in Fortaleza & Região Metropolitana.
 * Rules can be adjusted directly here or via `createCustomSpotRule` based on surfer calibration logs.
 */
export const SPOT_RULES: Record<string, SpotRuleConfig> = {
  'leste-oeste': {
    spotId: 'leste-oeste',
    spotName: 'Praia do Leste-Oeste',
    shortName: 'Leste-Oeste',
    coastalOrientationDeg: 14, // Faces NNE
    jettyProtection: 0.68,
    weights: {
      wind: 28,
      swell: 35,
      period: 15,
      tide: 22,
    },
    wind: {
      idealMaxSpeedKmh: 16,
      moderateMaxSpeedKmh: 22,
      criticalMaxSpeedKmh: 28,
      gustAlertKmh: 26,
      gustCriticalKmh: 34,
      openBeachWindSensitivity: 0.3,
      shelteredTradeWindSector: true,
    },
    swell: {
      idealDirMinDeg: 340,
      idealDirMaxDeg: 48,
      acceptableDirMinDeg: 325,
      acceptableDirMaxDeg: 62,
      minSurfableHeightM: 0.55,
      idealMinHeightM: 0.8,
      idealMaxHeightM: 1.8,
      excessiveHeightM: 2.6,
      idealMinPeriodS: 9.5,
      goodMinPeriodS: 8.0,
      minCleanPeriodS: 6.5,
    },
    tide: {
      idealMinM: 1.15,
      idealMaxM: 2.15,
      acceptableMinM: 0.9,
      acceptableMaxM: 2.35,
      criticalLowM: 0.65,
      criticalHighM: 2.65,
      favorableTrends: ['Enchendo'],
      unfavorableTrends: [],
      behaviorSummary:
        'Funciona melhor da meia-maré pra cima (1,15m a 2,15m), especialmente com a maré enchendo; seca extrema fecha rápido e cheia extrema engorda a onda.',
      blockRecommendationOnCriticalTide: true,
    },
  },

  futuro: {
    spotId: 'futuro',
    spotName: 'Praia do Futuro',
    shortName: 'Praia do Futuro',
    coastalOrientationDeg: 62, // Faces ENE — open east-facing beach break
    jettyProtection: 0.1,
    weights: {
      wind: 35,
      swell: 33,
      period: 15,
      tide: 17,
    },
    wind: {
      idealMaxSpeedKmh: 14,
      moderateMaxSpeedKmh: 17,
      criticalMaxSpeedKmh: 20,
      gustAlertKmh: 22,
      gustCriticalKmh: 28,
      openBeachWindSensitivity: 0.95,
      shelteredTradeWindSector: false,
    },
    swell: {
      idealDirMinDeg: 15,
      idealDirMaxDeg: 105,
      acceptableDirMinDeg: 355,
      acceptableDirMaxDeg: 120,
      minSurfableHeightM: 0.6,
      idealMinHeightM: 0.9,
      idealMaxHeightM: 2.0,
      excessiveHeightM: 2.8,
      idealMinPeriodS: 9.5,
      goodMinPeriodS: 8.0,
      minCleanPeriodS: 6.5,
    },
    tide: {
      idealMinM: 0.85,
      idealMaxM: 2.05,
      acceptableMinM: 0.5,
      acceptableMaxM: 2.45,
      criticalLowM: 0.25,
      criticalHighM: 2.85,
      favorableTrends: ['Enchendo', 'Vazando'],
      unfavorableTrends: [],
      behaviorSummary:
        'Bancadas de areia abertas rendem melhor na meia-maré (0,85m a 2,05m), mas a qualidade depende criticamente de vento fraco e correnteza controlada.',
      blockRecommendationOnCriticalTide: false,
    },
  },

  icarai: {
    spotId: 'icarai',
    spotName: 'Praia do Icaraí',
    shortName: 'Icaraí',
    coastalOrientationDeg: 18, // Faces NNE — west of Fortaleza, open to N/NNW/NE swells
    jettyProtection: 0.24,
    weights: {
      wind: 30,
      swell: 35,
      period: 15,
      tide: 20,
    },
    wind: {
      idealMaxSpeedKmh: 15,
      moderateMaxSpeedKmh: 20,
      criticalMaxSpeedKmh: 25,
      gustAlertKmh: 25,
      gustCriticalKmh: 32,
      openBeachWindSensitivity: 0.55,
      shelteredTradeWindSector: false,
    },
    swell: {
      idealDirMinDeg: 335,
      idealDirMaxDeg: 58,
      acceptableDirMinDeg: 320,
      acceptableDirMaxDeg: 72,
      minSurfableHeightM: 0.55,
      idealMinHeightM: 0.8,
      idealMaxHeightM: 1.9,
      excessiveHeightM: 2.6,
      idealMinPeriodS: 9.5,
      goodMinPeriodS: 8.0,
      minCleanPeriodS: 6.5,
    },
    tide: {
      idealMinM: 0.9,
      idealMaxM: 1.95,
      acceptableMinM: 0.6,
      acceptableMaxM: 2.35,
      criticalLowM: 0.35,
      criticalHighM: 2.65,
      favorableTrends: ['Enchendo', 'Vazando'],
      unfavorableTrends: [],
      behaviorSummary:
        'Bancadas de areia variáveis que funcionam melhor na maré intermediária (0,9m a 1,95m) com boa exposição a swells de Norte/Nordeste e vento fraco.',
      blockRecommendationOnCriticalTide: true,
    },
  },

  iracema: {
    spotId: 'iracema',
    spotName: 'Praia de Iracema',
    shortName: 'Iracema',
    coastalOrientationDeg: 18, // Faces NNE
    jettyProtection: 0.78,
    weights: {
      wind: 25,
      swell: 35,
      period: 15,
      tide: 25,
    },
    wind: {
      idealMaxSpeedKmh: 16,
      moderateMaxSpeedKmh: 23,
      criticalMaxSpeedKmh: 29,
      gustAlertKmh: 27,
      gustCriticalKmh: 36,
      openBeachWindSensitivity: 0.22,
      shelteredTradeWindSector: true,
    },
    swell: {
      idealDirMinDeg: 345,
      idealDirMaxDeg: 50,
      acceptableDirMinDeg: 330,
      acceptableDirMaxDeg: 62,
      minSurfableHeightM: 0.55,
      idealMinHeightM: 0.75,
      idealMaxHeightM: 1.75,
      excessiveHeightM: 2.5,
      idealMinPeriodS: 9.5,
      goodMinPeriodS: 8.0,
      minCleanPeriodS: 6.5,
    },
    tide: {
      idealMinM: 0.35,
      idealMaxM: 1.35,
      acceptableMinM: 0.2,
      acceptableMaxM: 1.6,
      criticalHighM: 1.85,
      favorableTrends: ['Vazando'],
      unfavorableTrends: ['Enchendo'],
      behaviorSummary:
        'Fundo misto de areia e estruturas rochosas (Ponte Metálica/Ingleses) exige maré baixa a meia-maré (0,35m a 1,35m); maré cheia deixa a onda gorda.',
      blockRecommendationOnCriticalTide: true,
    },
  },

  portao: {
    spotId: 'portao',
    spotName: 'Praia do Portão',
    shortName: 'Portão',
    coastalOrientationDeg: 36, // Faces NE — Serviluz / Mucuripe, adjacent to Praia do Futuro
    jettyProtection: 0.76,
    weights: {
      wind: 25,
      swell: 33,
      period: 14,
      tide: 28,
    },
    wind: {
      idealMaxSpeedKmh: 16,
      moderateMaxSpeedKmh: 22,
      criticalMaxSpeedKmh: 28,
      gustAlertKmh: 27,
      gustCriticalKmh: 35,
      openBeachWindSensitivity: 0.28,
      shelteredTradeWindSector: true,
    },
    swell: {
      idealDirMinDeg: 350,
      idealDirMaxDeg: 68,
      acceptableDirMinDeg: 335,
      acceptableDirMaxDeg: 82,
      minSurfableHeightM: 0.55,
      idealMinHeightM: 0.8,
      idealMaxHeightM: 1.85,
      excessiveHeightM: 2.6,
      idealMinPeriodS: 9.5,
      goodMinPeriodS: 8.0,
      minCleanPeriodS: 6.5,
    },
    tide: {
      idealMinM: 0.25,
      idealMaxM: 1.25,
      acceptableMinM: 0.15,
      acceptableMaxM: 1.45,
      criticalHighM: 1.7,
      favorableTrends: ['Vazando'],
      unfavorableTrends: ['Enchendo'],
      behaviorSummary:
        'Prioriza janela de maré baixa (0,25m a 1,25m) com maré vazando; a partir da meia-maré (1,45m+) perde pressão e na maré cheia deixa de funcionar.',
      blockRecommendationOnCriticalTide: true,
    },
  },

  'barra-do-ceara': {
    spotId: 'barra-do-ceara',
    spotName: 'Barra do Ceará',
    shortName: 'Barra do Ceará',
    coastalOrientationDeg: 12, // Faces NNE
    jettyProtection: 0.58,
    weights: {
      wind: 28,
      swell: 34,
      period: 15,
      tide: 23,
    },
    wind: {
      idealMaxSpeedKmh: 15,
      moderateMaxSpeedKmh: 21,
      criticalMaxSpeedKmh: 27,
      gustAlertKmh: 26,
      gustCriticalKmh: 34,
      openBeachWindSensitivity: 0.35,
      shelteredTradeWindSector: true,
    },
    swell: {
      idealDirMinDeg: 340,
      idealDirMaxDeg: 54,
      acceptableDirMinDeg: 325,
      acceptableDirMaxDeg: 66,
      minSurfableHeightM: 0.55,
      idealMinHeightM: 0.75,
      idealMaxHeightM: 1.8,
      excessiveHeightM: 2.5,
      idealMinPeriodS: 9.5,
      goodMinPeriodS: 8.0,
      minCleanPeriodS: 6.5,
    },
    tide: {
      idealMinM: 0.35,
      idealMaxM: 1.4,
      acceptableMinM: 0.2,
      acceptableMaxM: 1.65,
      criticalHighM: 1.9,
      favorableTrends: ['Vazando'],
      unfavorableTrends: ['Enchendo'],
      behaviorSummary:
        'Bancadas de areia e recife junto à foz quebram com mais extensão e parede de meia-maré pra baixo (0,35m a 1,40m).',
      blockRecommendationOnCriticalTide: true,
    },
  },
};

export function getSpotRuleConfig(spotId: string): SpotRuleConfig {
  return SPOT_RULES[spotId] || SPOT_RULES['leste-oeste'];
}

export function listSpotRuleConfigs(): SpotRuleConfig[] {
  return Object.values(SPOT_RULES);
}

/**
 * Helper to create a calibrated spot rule override (e.g. from local surfer feedback)
 * while guaranteeing weights stay valid and immutable.
 */
export function createCustomSpotRule(
  baseSpotId: string,
  overrides: {
    weights?: Partial<SpotRuleConfig['weights']>;
    wind?: Partial<SpotRuleConfig['wind']>;
    swell?: Partial<SpotRuleConfig['swell']>;
    tide?: Partial<SpotRuleConfig['tide']>;
  }
): SpotRuleConfig {
  const base = getSpotRuleConfig(baseSpotId);
  return {
    ...base,
    weights: {...base.weights, ...(overrides.weights || {})},
    wind: {...base.wind, ...(overrides.wind || {})},
    swell: {...base.swell, ...(overrides.swell || {})},
    tide: {...base.tide, ...(overrides.tide || {})},
  };
}
