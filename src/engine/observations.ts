import type {
  HourlySurfAnalysis,
  ObservedWaveQuality,
  SurfObservationRecord,
} from './types.ts';

const OBSERVATIONS_STORAGE_KEY = 'flowsurf_calibration_observations_v1';

export const OBSERVED_QUALITY_SCORE_MAP: Record<ObservedWaveQuality, number> = {
  Ruim: 25,
  Regular: 52,
  Boa: 76,
  Excelente: 92,
};

export interface SpotCalibrationStats {
  spotId: string;
  spotName: string;
  totalObservations: number;
  avgPredictedScore: number;
  avgObservedScore: number;
  /** Positive = algorithm overestimated quality; Negative = algorithm underestimated quality */
  meanBias: number;
  accuracyRatePct: number;
}

export function createObservationRecord(params: {
  analysis: HourlySurfAnalysis;
  recommendedSpotId: string | null;
  recommendedSpotName: string | null;
  actualQuality: ObservedWaveQuality;
  surferNotes: string;
}): SurfObservationRecord {
  const {
    analysis,
    recommendedSpotId,
    recommendedSpotName,
    actualQuality,
    surferNotes,
  } = params;

  const actualScoreEquivalent = OBSERVED_QUALITY_SCORE_MAP[actualQuality];
  const scoreDelta = Math.abs(
    analysis.breakdown.finalScore - actualScoreEquivalent
  );

  return {
    id: `obs_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    recordedAtIso: new Date().toISOString(),
    spotId: analysis.spotId,
    spotName: analysis.spotName,
    dateKey: analysis.dateKey,
    hour: analysis.hour,
    timeLabel: analysis.timeLabel,
    predicted: {
      waveHeightM: analysis.swell.waveHeightM,
      swellPeriodS: analysis.swell.periodS,
      swellDirectionCardinal: analysis.swell.directionCardinal,
      windSpeedKmh: analysis.wind.speedKmh,
      windGustsKmh: analysis.wind.gustsKmh,
      windOrientation: analysis.wind.orientation,
      tideHeightM: analysis.tide.heightM,
      tideTrend: analysis.tide.trendClass,
      calculatedScore: analysis.breakdown.finalScore,
      predictedRating: analysis.breakdown.rating,
      recommendedSpotId,
      recommendedSpotName,
    },
    observed: {
      actualQuality,
      actualScoreEquivalent,
      surferNotes: surferNotes.trim(),
      workedAsPredicted: scoreDelta <= 18,
    },
  };
}

export function loadObservations(): SurfObservationRecord[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(OBSERVATIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SurfObservationRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveObservation(
  record: SurfObservationRecord
): SurfObservationRecord[] {
  const existing = loadObservations();
  const next = [record, ...existing].slice(0, 200);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(OBSERVATIONS_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore storage errors
  }
  return next;
}

export function deleteObservation(id: string): SurfObservationRecord[] {
  const next = loadObservations().filter((item) => item.id !== id);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(OBSERVATIONS_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore
  }
  return next;
}

/**
 * Pure statistical summary for rule calibration (NO machine learning / NO AI).
 * Helps maintainers inspect systematic bias per spot and manually tune spotRules.ts.
 */
export function computeCalibrationStats(
  records: SurfObservationRecord[]
): SpotCalibrationStats[] {
  const grouped = new Map<string, SurfObservationRecord[]>();
  for (const r of records) {
    const arr = grouped.get(r.spotId) || [];
    arr.push(r);
    grouped.set(r.spotId, arr);
  }

  const stats: SpotCalibrationStats[] = [];
  for (const [spotId, list] of grouped.entries()) {
    const count = list.length;
    const avgPred =
      list.reduce((sum, r) => sum + r.predicted.calculatedScore, 0) / count;
    const avgObs =
      list.reduce((sum, r) => sum + r.observed.actualScoreEquivalent, 0) /
      count;
    const matches = list.filter((r) => r.observed.workedAsPredicted).length;

    stats.push({
      spotId,
      spotName: list[0].spotName,
      totalObservations: count,
      avgPredictedScore: Math.round(avgPred),
      avgObservedScore: Math.round(avgObs),
      meanBias: Math.round(avgPred - avgObs),
      accuracyRatePct: Math.round((matches / count) * 100),
    });
  }

  return stats.sort((a, b) => b.totalObservations - a.totalObservations);
}

export function exportObservationsJson(
  records: SurfObservationRecord[]
): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      version: '1.0',
      totalRecords: records.length,
      calibrationStats: computeCalibrationStats(records),
      records,
    },
    null,
    2
  );
}
