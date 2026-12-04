import type {
  HourlyRankingSnapshot,
  HourlySurfAnalysis,
  SpotRankingEntry,
} from './types.ts';

export const DEFAULT_RANKING_HOURS = [6, 8, 10, 12, 14, 16] as const;

/**
 * Rank all analyzed spots for a specific hour of the day.
 *
 * Tie-breaking & recommendation rules:
 * 1. Spots without critical blockers rank ahead of critically blocked spots when scores are close.
 * 2. Higher finalScore (0–100) wins; tie-breaker: higher reliability score, then higher wave energy.
 * 3. Only recommends a "Melhor pico" if the top spot has sufficient data reliability AND passes
 *    minimum surfable quality without critical blockers.
 */
export function rankSpotsAtHour(
  analyses: Array<{
    spotId: string;
    spotName: string;
    shortName: string;
    analysis: HourlySurfAnalysis;
  }>
): HourlyRankingSnapshot {
  if (analyses.length === 0) {
    return {
      dateKey: '',
      hour: 6,
      timeLabel: '06:00',
      bestSpot: null,
      hasReliableRecommendation: false,
      recommendationStatus: 'baixa-confiabilidade',
      statusMessage: 'Nenhuma praia disponível para análise neste horário.',
      ranking: [],
    };
  }

  const ref = analyses[0].analysis;

  const sorted = [...analyses].sort((a, b) => {
    const scoreDiff = b.analysis.breakdown.finalScore - a.analysis.breakdown.finalScore;
    if (scoreDiff !== 0) return scoreDiff;

    const aBlocked = a.analysis.breakdown.criticalBlockers.length > 0 ? 1 : 0;
    const bBlocked = b.analysis.breakdown.criticalBlockers.length > 0 ? 1 : 0;
    if (aBlocked !== bBlocked) return aBlocked - bBlocked;

    const relDiff = b.analysis.reliability.score - a.analysis.reliability.score;
    if (relDiff !== 0) return relDiff;

    return b.analysis.swell.energyKj - a.analysis.swell.energyKj;
  });

  const ranking: SpotRankingEntry[] = sorted.map((item, idx) => ({
    rank: idx + 1,
    spotId: item.spotId,
    spotName: item.spotName,
    shortName: item.shortName,
    score: item.analysis.breakdown.finalScore,
    rating: item.analysis.breakdown.rating,
    isRecommended: item.analysis.breakdown.isRecommended,
    hasCriticalBlocker: item.analysis.breakdown.criticalBlockers.length > 0,
    reliabilityLevel: item.analysis.reliability.level,
    analysis: item.analysis,
  }));

  const anyReliable = ranking.some((r) => r.analysis.reliability.isReliableForRecommendation);
  const topRecommended = ranking.find((r) => r.isRecommended) || null;

  let recommendationStatus: HourlyRankingSnapshot['recommendationStatus'];
  let statusMessage: string;

  if (!anyReliable) {
    recommendationStatus = 'baixa-confiabilidade';
    const warning =
      ranking[0]?.analysis.reliability.warnings[0] ||
      'Dados meteorológicos incompletos ou de longo prazo com baixa confiabilidade.';
    statusMessage = `Análise de baixa confiabilidade às ${ref.timeLabel}: ${warning}`;
  } else if (topRecommended) {
    recommendationStatus = 'recomendado';
    statusMessage = `${topRecommended.spotName} lidera às ${ref.timeLabel} com ${topRecommended.score}/100 (${topRecommended.rating}).`;
  } else {
    recommendationStatus = 'sem-condicao-favoravel';
    const top = ranking[0];
    statusMessage = `Nenhum pico apresenta condição favorável às ${ref.timeLabel}. Menos afetado: ${top.spotName} (${top.score}/100).`;
  }

  return {
    dateKey: ref.dateKey,
    hour: ref.hour,
    timeLabel: ref.timeLabel,
    bestSpot: topRecommended,
    hasReliableRecommendation: Boolean(topRecommended),
    recommendationStatus,
    statusMessage,
    ranking,
  };
}

/**
 * Build a dynamic hour-by-hour ranking timeline across all spots for a given date
 * (default: 06:00, 08:00, 10:00, 12:00, 14:00, 16:00).
 */
export function buildHourlyTimelineRanking(
  spotsByHour: Array<{
    spotId: string;
    spotName: string;
    shortName: string;
    hours: HourlySurfAnalysis[];
  }>,
  targetHours: readonly number[] = DEFAULT_RANKING_HOURS
): HourlyRankingSnapshot[] {
  return targetHours
    .map((targetHour) => {
      const entries = spotsByHour
        .map((s) => {
          const found = s.hours.find((h) => h.hour === targetHour);
          if (!found) return null;
          return {
            spotId: s.spotId,
            spotName: s.spotName,
            shortName: s.shortName,
            analysis: found,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      if (entries.length === 0) return null;
      return rankSpotsAtHour(entries);
    })
    .filter((snap): snap is HourlyRankingSnapshot => snap !== null);
}

/**
 * Identify the best daylight hours for a single spot on a given day.
 */
export function findBestHoursForSpot(
  hours: HourlySurfAnalysis[],
  maxResults = 3
): HourlySurfAnalysis[] {
  const daylight = hours.filter((h) => h.hour >= 5 && h.hour <= 18);
  return [...daylight]
    .sort((a, b) => {
      if (b.breakdown.finalScore !== a.breakdown.finalScore) {
        return b.breakdown.finalScore - a.breakdown.finalScore;
      }
      return b.swell.energyKj - a.swell.energyKj;
    })
    .slice(0, maxResults);
}
