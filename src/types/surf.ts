import type {
  DataReliabilityLevel,
  HourlySurfAnalysis,
} from '../engine/types.ts';

export type SurfConditionLabel =
  | 'Excelente'
  | 'Boa'
  | 'Regular'
  | 'Baixa Qualidade';

export type WindTypeLabel =
  | 'Terral'
  | 'Terral Lateral'
  | 'Lateral'
  | 'Maral Moderado'
  | 'Maral Forte';

export type WindStrengthLabel = 'Vento Fraco' | 'Vento Moderado' | 'Vento Forte';

export type TideStateLabel = 'Cheia' | 'Seca' | 'Secando' | 'Enchendo';

export type TideRuleType = 'meia-pra-cima' | 'meia-pra-baixo' | 'sem-vento-e-correnteza';

export interface SurfSessionWindow {
  periodLabel: 'Manhã' | 'Tarde';
  timeRangeLabel: string; // e.g., "05:00 às 08:00" or "16:00 às 18:00"
  peakTimeLabel: string; // e.g., "06:00"
  tideState: TideStateLabel;
  tideHeight: number;
  qualityScore: number;
  condition: SurfConditionLabel;
}

export interface FortalezaSpot {
  id: string;
  name: string;
  shortName: string;
  neighborhood: string;
  city: 'Fortaleza';
  state: 'CE';
  lat: number;
  lon: number;
  /** Marine grid lookup coordinates (slightly offshore in Fortaleza for clean open-water buoy grid reading) */
  marineLat: number;
  marineLon: number;
  coastalOrientationDeg: number; // Direction the beach faces (0 = N, 90 = E)
  coastalOrientationCardinal: string;
  idealSwellDirections: string[];
  idealSwellMinDeg: number;
  idealSwellMaxDeg: number;
  idealWindDirections: string[];
  idealTide: string;
  tideRuleType: TideRuleType;
  idealWindRule: string;
  fitRuleSummary: string;
  bottomType: string;
  level: string;
  jettyProtection: number; // 0 to 1 (how much an espigão/pier shelters from E/ESE trade winds)
  exposureFactor: number; // 0.7 to 1.15 wave height amplification/attenuation factor
  description: string;
  localTips: string[];
  hazards: string[];
  imageUrl: string;
}

export interface HourlyForecast {
  timestamp: string; // ISO string in America/Fortaleza
  dateKey: string; // YYYY-MM-DD
  hour: number; // 0-23
  timeLabel: string; // "06:00"
  isKeyInterval: boolean; // true for 00, 03, 06, 09, 12, 15, 18, 21
  isDaylight: boolean; // 05:00 - 18:00
  waveHeight: number; // meters
  wavePeriod: number; // seconds
  waveDirectionDeg: number;
  waveDirectionCardinal: string;
  swellHeight: number; // meters
  swellPeriod: number; // seconds
  swellDirectionDeg: number;
  swellDirectionCardinal: string;
  windWaveHeight: number; // meters
  windWavePeriod: number; // seconds
  windWaveDirectionDeg: number;
  windWaveDirectionCardinal: string;
  windSpeed: number; // km/h
  windGusts: number; // km/h
  windDirectionDeg: number;
  windDirectionCardinal: string;
  windType: WindTypeLabel;
  windStrength: WindStrengthLabel;
  tideHeight: number; // meters (Fortaleza Mucuripe range ~0.2m to 3.1m)
  tideState: TideStateLabel;
  tideFitScore: number; // -1 to 1 how well this hour's tide fits the spot's rule
  tideFitReason: string;
  currentStrength: 'Correnteza Fraca' | 'Correnteza Moderada' | 'Correnteza Forte';
  waterTemp: number; // °C
  airTemp: number; // °C
  weatherCode: number;
  waveEnergyKj: number; // kJ per wave crest meter (real linear wave theory 1.9624 * H^2 * T^2)
  wavePowerLabel: 'Potência Fraca' | 'Potência Moderada' | 'Potência Forte';
  /** Unattenuated offshore marine wave metrics for Fortaleza (synced 1-to-1 with the ocean map) */
  offshoreWaveHeight?: number;
  offshoreSwellHeight?: number;
  offshoreSwellPeriod?: number;
  offshoreSwellDirectionDeg?: number;
  offshoreWaveEnergyKj?: number;
  hasDirectWaveModel?: boolean;
  qualityScore: number; // 0 to 10 (legacy scale derived from 0-100 engine score)
  score100?: number; // 0 to 100 deterministic mathematical engine score
  condition: SurfConditionLabel;
  isBestHourOfDay?: boolean;
  /** Full deterministic meteorological & rule-based analysis */
  analysis?: HourlySurfAnalysis;
}

export interface PeriodShiftSummary {
  periodName: 'Manhã' | 'Tarde' | 'Noite';
  hoursLabel: '05h – 11h' | '12h – 17h' | '18h – 21h';
  avgWaveHeight: number;
  maxWaveHeight: number;
  avgSwellPeriod: number;
  predominantSwellDir: string;
  avgWindSpeed: number;
  predominantWindDir: string;
  predominantWindType: WindTypeLabel;
  predominantWindStrength: WindStrengthLabel;
  predominantTideState: TideStateLabel;
  avgWaveEnergyKj: number;
  avgQualityScore: number;
  condition: SurfConditionLabel;
}

export interface DailySummary {
  dateKey: string; // YYYY-MM-DD
  dayOfWeekShort: string; // "SEX"
  dayOfWeekFull: string; // "SEXTA-FEIRA"
  dateFormatted: string; // "04/12"
  dayFilterLabel: string; // "04/12 Sexta"
  bestTimeLabel: string; // "05:00"
  bestTimeWindow: string; // "05:00 às 08:00"
  sessionWindows: SurfSessionWindow[]; // Morning and/or Afternoon ideal windows (e.g. 05:00 and 17:00)
  bestHourScore: number;
  predominantWaveHeight: number;
  maxWaveHeight: number;
  minWaveHeight: number;
  predominantPeriod: number;
  bestSwellPeriod: number;
  predominantSwellDirection: string;
  predominantSwellDirectionDeg: number;
  predominantWaveEnergyKj: number;
  predominantWavePowerLabel: 'Potência Fraca' | 'Potência Moderada' | 'Potência Forte';
  bestWindCondition: string; // e.g. "Vento Fraco (10 km/h ESE)"
  predominantWindStrength: WindStrengthLabel;
  minWindSpeed: number;
  avgWindSpeed: number;
  predominantWindDirection: string;
  predominantCurrent: 'Correnteza Fraca' | 'Correnteza Moderada' | 'Correnteza Forte';
  tideSummary: string; // e.g. "Seca 0,4m às 07:00 • Cheia 2,7m às 13:15"
  spotFitDiagnosis: string; // Explanation of why this spot works or doesn't work on this day
  isLowQualityDay: boolean;
  overallQualityScore: number; // 0 to 10
  score100?: number; // 0 to 100 deterministic day score
  reliabilityLevel?: DataReliabilityLevel;
  reliabilityNote?: string | null;
  overallCondition: SurfConditionLabel;
  summaryText: string;
  shifts: {
    morning: PeriodShiftSummary;
    afternoon: PeriodShiftSummary;
    evening: PeriodShiftSummary;
  };
}

export interface DayForecast {
  dateKey: string;
  summary: DailySummary;
  hours: HourlyForecast[]; // All 24 hours
  keyHours: HourlyForecast[]; // 3-hour intervals
}

export interface SpotForecastResponse {
  spot: FortalezaSpot;
  fetchedAt: string; // ISO timestamp when fetched from upstream meteorological APIs
  cacheExpiresAt: string; // ISO timestamp when server cache expires
  fromServerCache: boolean;
  isStaleServerCache?: boolean;
  sourceName: string;
  forecastDaysCount: number;
  currentCondition: HourlyForecast;
  days: DayForecast[];
}

export interface CachedForecastEnvelope {
  data: SpotForecastResponse;
  cachedAt: string;
  isFromLocalCache: boolean;
  cacheReason?: 'live' | 'offline' | 'server-cache' | 'fallback-cache';
}
