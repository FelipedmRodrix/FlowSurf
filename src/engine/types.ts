export type WindOrientationClass =
  | 'Terral'
  | 'Terral Lateral'
  | 'Lateral'
  | 'Maral Moderado'
  | 'Maral Forte';

export type WindIntensityClass =
  | 'Vento Fraco'
  | 'Vento Moderado'
  | 'Vento Forte';

export type SwellHeightClass =
  | 'Insuficiente'
  | 'Pequena'
  | 'Adequada'
  | 'Forte'
  | 'Excessiva';

export type SwellPeriodClass = 'Curto' | 'Moderado' | 'Bom' | 'Excelente';

export type SeaStateClass =
  | 'Limpo'
  | 'Levemente Mexido'
  | 'Mexido'
  | 'Muito Mexido';

export type SwellDirectionClass =
  | 'Favorável'
  | 'Parcialmente Favorável'
  | 'Desfavorável';

export type TideLevelClass = 'Seca' | 'Intermediária' | 'Cheia';

export type TideTrendClass = 'Enchendo' | 'Vazando' | 'Estável';

export type TideCompatibilityClass =
  | 'Ideal'
  | 'Aceitável'
  | 'Desfavorável'
  | 'Incompatível';

export type SurfRatingLabel =
  | 'Excelente'
  | 'Boa'
  | 'Regular'
  | 'Baixa Qualidade';

export type DataReliabilityLevel = 'alta' | 'media' | 'baixa';

export interface ScoreWeights {
  wind: number; // default ~30
  swell: number; // default ~35
  period: number; // default ~15
  tide: number; // default ~20
}

export interface SpotRuleConfig {
  spotId: string;
  spotName: string;
  shortName: string;
  /** Direction the beach faces toward the open ocean (0° = N, 90° = E, 180° = S, 270° = W) */
  coastalOrientationDeg: number;
  /** Physical shelter against E/ESE trade winds provided by jetties/headlands (0 = completely open, 1 = fully sheltered) */
  jettyProtection: number;
  /** Custom scoring weights summing to 100 */
  weights: ScoreWeights;
  wind: {
    idealMaxSpeedKmh: number;
    moderateMaxSpeedKmh: number;
    criticalMaxSpeedKmh: number;
    gustAlertKmh: number;
    gustCriticalKmh: number;
    /** Extra sensitivity to onshore / chop on open beach breaks (e.g., Praia do Futuro) */
    openBeachWindSensitivity: number; // 0 to 1
    /** Whether E/ESE trade winds (85°-145°) are refracted/sheltered by jetties into side-offshore */
    shelteredTradeWindSector: boolean;
  };
  swell: {
    /** Ideal swell direction sector [minDeg, maxDeg] (supports wrap-around e.g. 340 -> 55) */
    idealDirMinDeg: number;
    idealDirMaxDeg: number;
    /** Acceptable (marginal/refracted) sector [minDeg, maxDeg] */
    acceptableDirMinDeg: number;
    acceptableDirMaxDeg: number;
    /** Below this breaking height (m), there is not enough wave to surf */
    minSurfableHeightM: number;
    idealMinHeightM: number;
    idealMaxHeightM: number;
    /** Above this breaking height (m), waves become excessive/closed-out for the spot */
    excessiveHeightM: number;
    idealMinPeriodS: number;
    goodMinPeriodS: number;
    minCleanPeriodS: number;
  };
  tide: {
    /** Ideal tide height window in meters (Mucuripe DHN chart datum ~0.1m to 3.1m) */
    idealMinM: number;
    idealMaxM: number;
    /** Outer acceptable window before strong penalty applies */
    acceptableMinM: number;
    acceptableMaxM: number;
    /** Below or above these thresholds, the spot stops working properly (critical factor) */
    criticalLowM?: number;
    criticalHighM?: number;
    /** Favorable trends (e.g. ['Vazando'] for Portão, ['Enchendo'] for Leste-Oeste) */
    favorableTrends: TideTrendClass[];
    /** Penalized trends (e.g. ['Enchendo'] above mid-tide for Portão) */
    unfavorableTrends: TideTrendClass[];
    /** Human-readable description of the spot's tide behavior */
    behaviorSummary: string;
    /** If true, high tide above criticalHighM blocks recommendations completely */
    blockRecommendationOnCriticalTide: boolean;
  };
}

export interface TideExtremeRef {
  type: 'Cheia' | 'Seca';
  timeLabel: string; // e.g. "06:00"
  hour: number;
  heightM: number;
}

export interface MeteorologicalHourInput {
  timestamp: string;
  dateKey: string;
  hour: number;
  timeLabel: string;
  /** Wind speed at 10m (km/h), null if unavailable */
  windSpeedKmh: number | null;
  /** Wind gusts at 10m (km/h), null if unavailable */
  windGustsKmh: number | null;
  /** Meteorological wind direction FROM which wind blows (degrees, 0=N, 90=E), null if unavailable */
  windDirectionDeg: number | null;
  /** Effective nearshore breaking wave height at the spot (meters), null if unavailable */
  waveHeightM: number | null;
  /** Primary swell height (meters), null if unavailable */
  swellHeightM: number | null;
  /** Local short-period wind-wave (chop) height nearshore (meters), optional */
  windWaveHeightM?: number | null;
  /** Local short-period wind-wave period (seconds), optional */
  windWavePeriodS?: number | null;
  /** Dominant swell period (seconds), null if unavailable */
  swellPeriodS: number | null;
  /** Direction FROM which dominant swell arrives (degrees), null if unavailable */
  swellDirectionDeg: number | null;
  /** Offshore primary swell direction for shadow diagnostics (optional) */
  offshoreSwellDirectionDeg?: number | null;
  /** Offshore primary swell period for shadow diagnostics (optional) */
  offshoreSwellPeriodS?: number | null;
  /** True spectral nearshore energy from clean swell partitions (s1 + s2), computed by wavePhysics */
  spectralCleanSwellEnergyKj?: number | null;
  /** True spectral nearshore total energy across all transmitted partitions (s1 + s2 + wind wave) */
  spectralTotalEnergyKj?: number | null;
  /** Whether coastal geometry (e.g. Ponta do Mucuripe) shadows the offshore swell */
  isShadowedByCoast?: boolean;
  /** Tide height in meters (DHN Mucuripe datum), null if unavailable */
  tideHeightM: number | null;
  /** Rate of change of tide height in meters per hour (+ rising / - falling), null if unavailable */
  tideSlopeMPerHour: number | null;
  /** Optional daily tide extremes for context */
  tideExtremes?: TideExtremeRef[];
  /** Air temperature (°C), optional */
  airTempC?: number | null;
  /** Sea surface temperature (°C), optional */
  waterTempC?: number | null;
  /** WMO weather code, optional */
  weatherCode?: number | null;
  /** Ocean current velocity (km/h) ONLY when provided by reliable source; null otherwise */
  oceanCurrentKmh?: number | null;
  /** Metadata about upstream data quality/provenance */
  dataMeta?: {
    hasDirectWaveModel: boolean;
    hasDirectWindModel: boolean;
    hasRealTideModel: boolean;
    hasOceanCurrentData: boolean;
    fetchedAtIso?: string;
    isStaleCache?: boolean;
    forecastHorizonDay?: number; // 0 = today, 16+ = long-range ensemble estimate
  };
}

export interface WindInterpretation {
  orientation: WindOrientationClass;
  intensity: WindIntensityClass;
  speedKmh: number | null;
  gustsKmh: number | null;
  directionDeg: number | null;
  directionCardinal: string;
  /** Angle between wind direction and seaward coastal normal (180° = pure offshore, 0° = pure onshore) */
  angleFromSeawardDeg: number | null;
  effectiveSpeedKmh: number | null;
  gustRatio: number | null;
  gustImpact: 'Baixo' | 'Moderado' | 'Prejudicial';
  isFavorable: boolean;
}

export interface SwellInterpretation {
  directionClass: SwellDirectionClass;
  heightClass: SwellHeightClass;
  periodClass: SwellPeriodClass;
  waveHeightM: number | null;
  swellHeightM: number | null;
  /** Effective clean swell height (excluding local short-period wind-wave chop) */
  cleanSwellHeightM: number | null;
  windWaveHeightM: number | null;
  /** Share of wave energy/height coming from short-period wind chop (0 to 1) */
  chopRatio: number;
  seaState: SeaStateClass;
  periodS: number | null;
  directionDeg: number | null;
  directionCardinal: string;
  energyKj: number;
  powerLabel: 'Potência Fraca' | 'Potência Moderada' | 'Potência Forte';
  isShadowedByCoast: boolean;
  combinedQuality: 'Excelente' | 'Boa' | 'Regular' | 'Fraca';
}

export interface TideInterpretation {
  levelClass: TideLevelClass;
  trendClass: TideTrendClass;
  /** Legacy UI display label mapped cleanly ('Cheia' | 'Seca' | 'Enchendo' | 'Secando') */
  displayState: 'Cheia' | 'Seca' | 'Enchendo' | 'Secando';
  heightM: number | null;
  slopeMPerHour: number | null;
  compatibility: TideCompatibilityClass;
  isTrendFavorable: boolean;
  isAboveMidTide: boolean;
  reason: string;
}

export interface DataReliabilityReport {
  level: DataReliabilityLevel;
  score: number; // 0 to 100
  isReliableForRecommendation: boolean;
  hasDirectWaveData: boolean;
  hasDirectWindData: boolean;
  hasRealTideData: boolean;
  hasOceanCurrentData: boolean;
  missingFields: string[];
  warnings: string[];
}

export interface FactorScoreDetail {
  points: number;
  maxPoints: number;
  percentage: number; // 0 to 100
  status: 'favoravel' | 'neutro' | 'desfavoravel' | 'critico';
}

export interface ScorePenalty {
  code: string;
  factor: 'vento' | 'ondulacao' | 'periodo' | 'mare' | 'corrente' | 'dados';
  pointsDeducted: number;
  reason: string;
  isCriticalBlocker: boolean;
}

export interface ScoreBreakdown {
  wind: FactorScoreDetail;
  swell: FactorScoreDetail;
  period: FactorScoreDetail;
  tide: FactorScoreDetail;
  rawTotal: number;
  penaltiesTotal: number;
  penalties: ScorePenalty[];
  criticalBlockers: string[];
  capApplied: number | null;
  finalScore: number; // 0 to 100
  /** Legacy 0–10 scale derived directly from finalScore for existing UI compatibility */
  legacyScore10: number;
  rating: SurfRatingLabel;
  isRecommended: boolean;
}

export interface RuleJustification {
  headline: string;
  positiveReasons: string[];
  negativeReasons: string[];
  criticalAlerts: string[];
  reliabilityNote: string | null;
  summaryText: string;
}

export interface HourlySurfAnalysis {
  spotId: string;
  spotName: string;
  timestamp: string;
  dateKey: string;
  hour: number;
  timeLabel: string;
  wind: WindInterpretation;
  swell: SwellInterpretation;
  tide: TideInterpretation;
  reliability: DataReliabilityReport;
  breakdown: ScoreBreakdown;
  justification: RuleJustification;
  currentStrength: 'Correnteza Fraca' | 'Correnteza Moderada' | 'Correnteza Forte';
  oceanCurrentKmh: number | null;
}

export interface SpotRankingEntry {
  rank: number;
  spotId: string;
  spotName: string;
  shortName: string;
  score: number; // 0 to 100
  rating: SurfRatingLabel;
  isRecommended: boolean;
  hasCriticalBlocker: boolean;
  reliabilityLevel: DataReliabilityLevel;
  analysis: HourlySurfAnalysis;
}

export interface HourlyRankingSnapshot {
  dateKey: string;
  hour: number;
  timeLabel: string;
  bestSpot: SpotRankingEntry | null;
  hasReliableRecommendation: boolean;
  recommendationStatus:
    | 'recomendado'
    | 'sem-condicao-favoravel'
    | 'baixa-confiabilidade';
  statusMessage: string;
  ranking: SpotRankingEntry[];
}

export type ObservedWaveQuality =
  | 'Ruim'
  | 'Regular'
  | 'Boa'
  | 'Excelente';

export interface SurfObservationRecord {
  id: string;
  recordedAtIso: string;
  spotId: string;
  spotName: string;
  dateKey: string;
  hour: number;
  timeLabel: string;
  /** Snapshot of the predicted conditions & engine output at the time */
  predicted: {
    waveHeightM: number | null;
    swellPeriodS: number | null;
    swellDirectionCardinal: string;
    windSpeedKmh: number | null;
    windGustsKmh: number | null;
    windOrientation: WindOrientationClass;
    tideHeightM: number | null;
    tideTrend: TideTrendClass;
    calculatedScore: number; // 0 to 100
    predictedRating: SurfRatingLabel;
    recommendedSpotId: string | null;
    recommendedSpotName: string | null;
  };
  /** Real-world surfer report */
  observed: {
    actualQuality: ObservedWaveQuality;
    actualScoreEquivalent: number; // 25 | 52 | 76 | 92
    surferNotes: string;
    workedAsPredicted: boolean;
  };
}
