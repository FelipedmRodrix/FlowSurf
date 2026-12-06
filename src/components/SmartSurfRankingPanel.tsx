import React, {useEffect, useMemo, useState} from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  DEFAULT_RANKING_HOURS,
  analyzeHourlyCondition,
  buildHourlyTimelineRanking,
  computeCalibrationStats,
  createObservationRecord,
  deleteObservation,
  exportObservationsJson,
  formatKnots,
  loadObservations,
  rankSpotsAtHour,
  saveObservation,
} from '../engine/index.ts';
import type {
  HourlyRankingSnapshot,
  HourlySurfAnalysis,
  ObservedWaveQuality,
  SpotRankingEntry,
  SurfObservationRecord,
} from '../engine/types.ts';
import type {FortalezaSpot, SpotForecastResponse} from '../types/surf.ts';
import {getConditionBadgeStyle} from './DayForecastSection.tsx';

interface SmartSurfRankingPanelProps {
  spots: FortalezaSpot[];
  overviewForecasts: SpotForecastResponse[];
  selectedDayIndex: number;
  selectedSpotId: string;
  onSelectSpot: (spotId: string) => void;
}

function getFortalezaCurrentHour(): number {
  const nowFortaleza = new Date(Date.now() - 3 * 3600 * 1000);
  return nowFortaleza.getUTCHours();
}

function buildFallbackAnalysisForHour(
  spot: FortalezaSpot,
  forecast: SpotForecastResponse,
  dayIndex: number,
  hourNum: number
): HourlySurfAnalysis | null {
  const day = forecast.days?.[dayIndex] || forecast.days?.[0];
  if (!day) return null;
  const h = day.hours.find((item) => item.hour === hourNum);
  if (!h) return null;
  if (h.analysis) return h.analysis;

  const prev = day.hours.find((item) => item.hour === Math.max(0, hourNum - 1));
  const next = day.hours.find((item) => item.hour === Math.min(23, hourNum + 1));
  const slope =
    prev && next ? Number(((next.tideHeight - prev.tideHeight) / 2).toFixed(3)) : 0;

  return analyzeHourlyCondition(
    {
      timestamp: h.timestamp,
      dateKey: h.dateKey,
      hour: h.hour,
      timeLabel: h.timeLabel,
      windSpeedKmh: h.windSpeed,
      windGustsKmh: h.windGusts,
      windDirectionDeg: h.windDirectionDeg,
      waveHeightM: h.waveHeight,
      swellHeightM: h.swellHeight,
      windWaveHeightM: h.windWaveHeight,
      windWavePeriodS: h.windWavePeriod,
      swellPeriodS: h.swellPeriod,
      swellDirectionDeg: h.swellDirectionDeg,
      tideHeightM: h.tideHeight,
      tideSlopeMPerHour: slope,
      airTempC: h.airTemp,
      waterTempC: h.waterTemp,
      weatherCode: h.weatherCode,
      oceanCurrentKmh: null,
      dataMeta: {
        hasDirectWaveModel: dayIndex < 16,
        hasDirectWindModel: dayIndex < 16,
        hasRealTideModel: dayIndex < 16,
        hasOceanCurrentData: false,
        fetchedAtIso: forecast.fetchedAt,
        isStaleCache: Boolean(forecast.isStaleServerCache),
        forecastHorizonDay: dayIndex,
      },
    },
    spot.id
  );
}

function getFactorBarColor(
  status: 'favoravel' | 'neutro' | 'desfavoravel' | 'critico'
): string {
  switch (status) {
    case 'favoravel':
      return 'bg-emerald-600 dark:bg-emerald-500';
    case 'neutro':
      return 'bg-amber-500 dark:bg-amber-400';
    case 'desfavoravel':
      return 'bg-orange-500 dark:bg-orange-400';
    case 'critico':
      return 'bg-red-600 dark:bg-red-500';
  }
}

export const SmartSurfRankingPanel: React.FC<SmartSurfRankingPanelProps> = ({
  spots,
  overviewForecasts,
  selectedDayIndex,
  selectedSpotId,
  onSelectSpot,
}) => {
  const isToday = selectedDayIndex === 0;
  const currentFortalezaHour = getFortalezaCurrentHour();
  const defaultHour =
    isToday && currentFortalezaHour >= 5 && currentFortalezaHour <= 18
      ? currentFortalezaHour
      : 6;

  const [selectedHour, setSelectedHour] = useState<number>(defaultHour);
  const [inspectedSpotId, setInspectedSpotId] = useState<string | null>(null);
  const [showCalibration, setShowCalibration] = useState<boolean>(false);

  // Historical surfer observations state
  const [observations, setObservations] = useState<SurfObservationRecord[]>(() =>
    loadObservations()
  );
  const [obsSpotId, setObsSpotId] = useState<string>(selectedSpotId);
  const [obsQuality, setObsQuality] = useState<ObservedWaveQuality>('Boa');
  const [obsNotes, setObsNotes] = useState<string>('');
  const [obsSavedFeedback, setObsSavedFeedback] = useState<boolean>(false);

  useEffect(() => {
    setSelectedHour(
      isToday && currentFortalezaHour >= 5 && currentFortalezaHour <= 18
        ? currentFortalezaHour
        : 6
    );
    setInspectedSpotId(null);
  }, [selectedDayIndex, isToday, currentFortalezaHour]);

  useEffect(() => {
    setObsSpotId(selectedSpotId);
  }, [selectedSpotId]);

  const targetHours = useMemo(() => {
    const base = [...DEFAULT_RANKING_HOURS] as number[];
    if (
      isToday &&
      currentFortalezaHour >= 5 &&
      currentFortalezaHour <= 18 &&
      !base.includes(currentFortalezaHour)
    ) {
      return [...base, currentFortalezaHour].sort((a, b) => a - b);
    }
    return base;
  }, [isToday, currentFortalezaHour]);

  const timelineSnapshots: HourlyRankingSnapshot[] = useMemo(() => {
    if (overviewForecasts.length === 0) return [];
    const spotsByHour = spots
      .map((spot) => {
        const forecast = overviewForecasts.find((f) => f.spot.id === spot.id);
        if (!forecast) return null;
        const hours = targetHours
          .map((hr) =>
            buildFallbackAnalysisForHour(spot, forecast, selectedDayIndex, hr)
          )
          .filter((a): a is HourlySurfAnalysis => a !== null);
        return {
          spotId: spot.id,
          spotName: spot.name,
          shortName: spot.shortName,
          hours,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    return buildHourlyTimelineRanking(spotsByHour, targetHours);
  }, [spots, overviewForecasts, selectedDayIndex, targetHours]);

  const activeSnapshot: HourlyRankingSnapshot | null = useMemo(() => {
    const exact = timelineSnapshots.find((s) => s.hour === selectedHour);
    if (exact) return exact;

    if (overviewForecasts.length === 0) return null;
    const entries = spots
      .map((spot) => {
        const forecast = overviewForecasts.find((f) => f.spot.id === spot.id);
        if (!forecast) return null;
        const analysis = buildFallbackAnalysisForHour(
          spot,
          forecast,
          selectedDayIndex,
          selectedHour
        );
        if (!analysis) return null;
        return {
          spotId: spot.id,
          spotName: spot.name,
          shortName: spot.shortName,
          analysis,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    return entries.length > 0 ? rankSpotsAtHour(entries) : null;
  }, [timelineSnapshots, selectedHour, overviewForecasts, spots, selectedDayIndex]);

  const calibrationStats = useMemo(
    () => computeCalibrationStats(observations),
    [observations]
  );

  if (!activeSnapshot || activeSnapshot.ranking.length === 0) {
    return null;
  }

  const featuredEntry: SpotRankingEntry =
    activeSnapshot.ranking.find((r) => r.spotId === inspectedSpotId) ||
    activeSnapshot.bestSpot ||
    activeSnapshot.ranking[0];

  const featuredAnalysis = featuredEntry.analysis;
  const featuredForecast = overviewForecasts.find(
    (f) => f.spot.id === featuredEntry.spotId
  );
  const featuredDaySummary =
    featuredForecast?.days?.[selectedDayIndex]?.summary ||
    featuredForecast?.days?.[0]?.summary;

  const handleSaveObservation = (e: React.FormEvent) => {
    e.preventDefault();
    const targetEntry =
      activeSnapshot.ranking.find((r) => r.spotId === obsSpotId) ||
      featuredEntry;
    const rec = createObservationRecord({
      analysis: targetEntry.analysis,
      recommendedSpotId: activeSnapshot.bestSpot?.spotId ?? null,
      recommendedSpotName: activeSnapshot.bestSpot?.spotName ?? null,
      actualQuality: obsQuality,
      surferNotes: obsNotes,
    });
    const updated = saveObservation(rec);
    setObservations(updated);
    setObsNotes('');
    setObsSavedFeedback(true);
    window.setTimeout(() => setObsSavedFeedback(false), 2500);
  };

  const handleExportJson = () => {
    const content = exportObservationsJson(observations);
    const blob = new Blob([content], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `flowsurf-calibracao-${activeSnapshot.dateKey || 'historico'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section
      aria-label="Motor determinístico de ranking horário e recomendação automática de pico"
      className="rounded-xl bg-[#faf7f2] dark:bg-[#22252a] border border-[#ded6c6] dark:border-zinc-800 p-5 sm:p-6 space-y-5"
    >
      {/* Header + Reliability Badge */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-zinc-500 dark:text-zinc-400">
            <span>Motor Meteorológico · Ranking Automático por Horário</span>
            <span>·</span>
            <span className="inline-flex items-center gap-1">
              {featuredAnalysis.reliability.level === 'alta' ? (
                <>
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                    Confiabilidade Alta ({featuredAnalysis.reliability.score}%)
                  </span>
                </>
              ) : featuredAnalysis.reliability.level === 'media' ? (
                <>
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                  <span className="text-amber-700 dark:text-amber-400 font-medium">
                    Confiabilidade Média ({featuredAnalysis.reliability.score}%)
                  </span>
                </>
              ) : (
                <>
                  <ShieldAlert className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
                  <span className="text-red-700 dark:text-red-400 font-medium">
                    Baixa Confiabilidade ({featuredAnalysis.reliability.score}%)
                  </span>
                </>
              )}
            </span>
          </div>
          <h2 className="text-lg sm:text-xl font-semibold text-zinc-900 dark:text-zinc-100 tracking-tight">
            {isToday && selectedHour === currentFortalezaHour
              ? `Melhor Pico Agora (${activeSnapshot.timeLabel})`
              : `Melhor Pico às ${activeSnapshot.timeLabel}`}
          </h2>
        </div>

        <button
          type="button"
          onClick={() => setShowCalibration((prev) => !prev)}
          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#f2ede4] dark:bg-[#1a1c20] hover:bg-[#e8e1d3] dark:hover:bg-zinc-800 border border-[#dcd3c2] dark:border-zinc-700 text-xs font-medium text-zinc-800 dark:text-zinc-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer self-start sm:self-auto"
        >
          <ClipboardList className="w-3.5 h-3.5" />
          <span>
            Calibração Local ({observations.length})
          </span>
        </button>
      </div>

      {/* Reliability Warning Banner when data is low reliability or extended horizon */}
      {featuredAnalysis.justification.reliabilityNote && (
        <div className="rounded-lg bg-amber-500/10 dark:bg-amber-500/10 border border-amber-500/35 px-4 py-2.5 text-xs text-amber-950 dark:text-amber-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          <span>{featuredAnalysis.justification.reliabilityNote}</span>
        </div>
      )}

      {/* Dynamic Hourly Selector Strip (06h, 08h, 10h, 12h, 14h, 16h + Agora) */}
      <div className="space-y-1.5">
        <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
          <Clock className="w-3.5 h-3.5" />
          <span>
            Ranking dinâmico ao longo do dia (clique no horário para ver qual
            praia assume a liderança):
          </span>
        </div>
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          {timelineSnapshots.map((snap) => {
            const isSelected = snap.hour === selectedHour;
            const isNowChip = isToday && snap.hour === currentFortalezaHour;
            const leader = snap.bestSpot || snap.ranking[0];
            return (
              <button
                key={snap.hour}
                type="button"
                onClick={() => {
                  setSelectedHour(snap.hour);
                  setInspectedSpotId(null);
                }}
                className={`min-h-[54px] px-3.5 py-2 rounded-lg border text-left transition-colors shrink-0 cursor-pointer ${
                  isSelected
                    ? 'bg-zinc-900 text-[#faf7f2] border-zinc-900 dark:bg-zinc-100 dark:text-zinc-950 dark:border-zinc-100'
                    : 'bg-[#f2ede4] dark:bg-[#1a1c20] border-[#dcd3c2] dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 hover:bg-[#e8e1d3] dark:hover:bg-zinc-800'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs font-mono font-semibold">
                  <span>
                    {isNowChip ? `Agora (${snap.timeLabel})` : snap.timeLabel}
                  </span>
                  <span
                    className={
                      isSelected
                        ? 'text-zinc-300 dark:text-zinc-700'
                        : 'text-zinc-500 dark:text-zinc-400'
                    }
                  >
                    {leader ? `${leader.score} pts` : '--'}
                  </span>
                </div>
                <div
                  className={`text-[11px] mt-0.5 whitespace-nowrap ${
                    isSelected
                      ? 'text-zinc-200 dark:text-zinc-800'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  {snap.hasReliableRecommendation && leader
                    ? leader.shortName
                    : 'Sem ideal'}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Split: Left = Featured Spot Analysis & Breakdown | Right = Complete Spot Ranking */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left 7 cols: Featured Spot Conclusion, 0-100 Score, Breakdown & Rule Justifications */}
        <div className="lg:col-span-7 rounded-xl bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  {activeSnapshot.bestSpot?.spotId === featuredEntry.spotId
                    ? `1º no Ranking às ${activeSnapshot.timeLabel} · Melhor Opção`
                    : `${featuredEntry.rank}º no Ranking às ${activeSnapshot.timeLabel}`}
                </span>
                <span
                  className={`text-xs font-medium px-2 py-0.5 rounded-md border ${getConditionBadgeStyle(
                    featuredEntry.rating
                  )}`}
                >
                  {featuredEntry.rating}
                </span>
              </div>
              <h3 className="text-xl font-semibold text-zinc-900 dark:text-zinc-100">
                {featuredEntry.spotName}
              </h3>
              {featuredDaySummary && (
                <div className="text-xs text-zinc-500 dark:text-zinc-400 font-mono">
                  Melhor janela do dia: {featuredDaySummary.bestTimeWindow}
                </div>
              )}
            </div>

            {/* Prominent 0-100 Score Pill */}
            <div className="rounded-lg bg-[#faf7f2] dark:bg-[#22252a] border border-[#dcd3c2] dark:border-zinc-700 px-3.5 py-2 text-right shrink-0">
              <div className="text-[10px] font-mono uppercase text-zinc-500 dark:text-zinc-400">
                Nota do Motor
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 leading-tight">
                {featuredEntry.score}
                <span className="text-xs font-normal text-zinc-500 dark:text-zinc-400">
                  /100
                </span>
              </div>
            </div>
          </div>

          {/* 3-Column Quick Reading: Wind / Swell / Tide */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
            <div className="rounded-lg bg-[#faf7f2] dark:bg-[#22252a] border border-[#ded6c6] dark:border-zinc-800 p-3">
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Vento
              </div>
              <div className="font-semibold text-zinc-900 dark:text-zinc-100 mt-0.5">
                {featuredAnalysis.wind.orientation}
              </div>
              <div className="font-mono text-[11px] text-zinc-600 dark:text-zinc-400 mt-0.5">
                {formatKnots(featuredAnalysis.wind.speedKmh)}{' '}
                {featuredAnalysis.wind.directionCardinal}
                {featuredAnalysis.wind.gustsKmh
                  ? ` (raj. ${formatKnots(featuredAnalysis.wind.gustsKmh)})`
                  : ''}
              </div>
            </div>

            <div className="rounded-lg bg-[#faf7f2] dark:bg-[#22252a] border border-[#ded6c6] dark:border-zinc-800 p-3">
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Ondulação
              </div>
              <div className="font-semibold text-zinc-900 dark:text-zinc-100 mt-0.5">
                {featuredAnalysis.swell.waveHeightM !== null
                  ? `${featuredAnalysis.swell.waveHeightM.toFixed(1).replace('.', ',')}m · ${featuredAnalysis.swell.periodS?.toFixed(0)}s`
                  : '--'}
              </div>
              <div className="font-mono text-[11px] text-zinc-600 dark:text-zinc-400 mt-0.5">
                {featuredAnalysis.swell.directionCardinal} ·{' '}
                {featuredAnalysis.swell.seaState}
              </div>
            </div>

            <div className="rounded-lg bg-[#faf7f2] dark:bg-[#22252a] border border-[#ded6c6] dark:border-zinc-800 p-3">
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Maré
              </div>
              <div className="font-semibold text-zinc-900 dark:text-zinc-100 mt-0.5">
                {featuredAnalysis.tide.heightM !== null
                  ? `${featuredAnalysis.tide.heightM.toFixed(1).replace('.', ',')}m (${featuredAnalysis.tide.levelClass})`
                  : '--'}
              </div>
              <div className="font-mono text-[11px] text-zinc-600 dark:text-zinc-400 mt-0.5">
                {featuredAnalysis.tide.trendClass} ·{' '}
                {featuredAnalysis.tide.compatibility}
              </div>
            </div>
          </div>

          {/* Mathematical Factor Score Breakdown (Weights per spot) */}
          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
              <span className="font-medium">
                Pontuação por Critério (pesos individuais de{' '}
                {featuredEntry.shortName})
              </span>
              {featuredAnalysis.breakdown.penaltiesTotal > 0 && (
                <span className="font-mono text-orange-700 dark:text-orange-400">
                  Penalidades: -{featuredAnalysis.breakdown.penaltiesTotal} pts
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {(
                [
                  {label: 'Vento', factor: featuredAnalysis.breakdown.wind},
                  {
                    label: 'Ondulação',
                    factor: featuredAnalysis.breakdown.swell,
                  },
                  {
                    label: 'Período',
                    factor: featuredAnalysis.breakdown.period,
                  },
                  {label: 'Maré', factor: featuredAnalysis.breakdown.tide},
                ] as const
              ).map(({label, factor}) => (
                <div
                  key={label}
                  className="rounded-lg bg-[#faf7f2] dark:bg-[#22252a] border border-[#ded6c6] dark:border-zinc-800 px-2.5 py-2 space-y-1.5"
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-zinc-600 dark:text-zinc-400">
                      {label}
                    </span>
                    <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                      {factor.points}/{factor.maxPoints}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[#e5dec9] dark:bg-zinc-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${getFactorBarColor(factor.status)}`}
                      style={{width: `${factor.percentage}%`}}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Rule-Based Dynamic Justifications (NO AI) */}
          <div className="space-y-2 pt-2 border-t border-[#dcd3c2] dark:border-zinc-800">
            <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              Justificativa do Algoritmo ({featuredEntry.shortName})
            </div>

            {featuredAnalysis.justification.criticalAlerts.length > 0 && (
              <ul className="space-y-1">
                {featuredAnalysis.justification.criticalAlerts.map(
                  (alert, idx) => (
                    <li
                      key={`crit-${idx}`}
                      className="text-xs text-red-700 dark:text-red-400 flex items-start gap-1.5"
                    >
                      <XCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>
                        <strong>Fator crítico:</strong> {alert}
                      </span>
                    </li>
                  )
                )}
              </ul>
            )}

            {featuredAnalysis.justification.positiveReasons.length > 0 && (
              <ul className="space-y-1">
                {featuredAnalysis.justification.positiveReasons.map(
                  (reason, idx) => (
                    <li
                      key={`pos-${idx}`}
                      className="text-xs text-zinc-700 dark:text-zinc-300 flex items-start gap-1.5"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                      <span>{reason}</span>
                    </li>
                  )
                )}
              </ul>
            )}

            {featuredAnalysis.justification.negativeReasons.length > 0 && (
              <ul className="space-y-1">
                {featuredAnalysis.justification.negativeReasons.map(
                  (reason, idx) => (
                    <li
                      key={`neg-${idx}`}
                      className="text-xs text-zinc-600 dark:text-zinc-400 flex items-start gap-1.5"
                    >
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                      <span>{reason}</span>
                    </li>
                  )
                )}
              </ul>
            )}

            <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
                {featuredAnalysis.oceanCurrentKmh !== null
                  ? `Corrente oceânica medida: ${featuredAnalysis.oceanCurrentKmh.toFixed(1)} km/h (${featuredAnalysis.currentStrength})`
                  : `Deriva costeira estimada: ${featuredAnalysis.currentStrength}`}
              </span>
              <button
                type="button"
                onClick={() => onSelectSpot(featuredEntry.spotId)}
                className="text-xs font-medium text-zinc-900 dark:text-zinc-100 hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <span>Ver previsão completa de {featuredEntry.shortName}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Right 5 cols: Automatic Spot Ranking List at the Selected Hour */}
        <div className="lg:col-span-5 rounded-xl bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 p-4 sm:p-5 flex flex-col justify-between gap-3">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Ranking dos Picos às {activeSnapshot.timeLabel}
              </h3>
              <span className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
                0–100 pts
              </span>
            </div>

            <div className="space-y-2">
              {activeSnapshot.ranking.map((entry) => {
                const isInspected = entry.spotId === featuredEntry.spotId;
                return (
                  <button
                    key={entry.spotId}
                    type="button"
                    onClick={() => setInspectedSpotId(entry.spotId)}
                    className={`w-full text-left rounded-lg px-3.5 py-2.5 border transition-colors cursor-pointer ${
                      isInspected
                        ? 'bg-[#faf7f2] dark:bg-[#262a30] border-zinc-900 dark:border-zinc-300'
                        : 'bg-[#faf7f2]/70 dark:bg-[#22252a] border-[#ded6c6] dark:border-zinc-800 hover:border-zinc-500'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-5 h-5 rounded-md text-[11px] font-mono font-bold flex items-center justify-center shrink-0 ${
                            entry.rank === 1 && entry.isRecommended
                              ? 'bg-zinc-900 text-[#faf7f2] dark:bg-zinc-100 dark:text-zinc-950'
                              : 'bg-[#e8e1d3] text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'
                          }`}
                        >
                          {entry.rank}
                        </span>
                        <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                          {entry.shortName}
                        </span>
                        {entry.hasCriticalBlocker && (
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-red-500/15 text-red-700 dark:text-red-400 shrink-0">
                            Bloqueado
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs text-zinc-500 dark:text-zinc-400 hidden sm:inline">
                          {entry.rating}
                        </span>
                        <span className="text-sm font-mono font-bold tabular-nums text-zinc-900 dark:text-zinc-100">
                          {entry.score} pts
                        </span>
                      </div>
                    </div>

                    {/* Score progress bar */}
                    <div className="mt-1.5 h-1.5 w-full rounded-full bg-[#e5dec9] dark:bg-zinc-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          entry.score >= 78
                            ? 'bg-emerald-600 dark:bg-emerald-500'
                            : entry.score >= 62
                              ? 'bg-sky-600 dark:bg-sky-400'
                              : entry.score >= 46
                                ? 'bg-amber-500 dark:bg-amber-400'
                                : 'bg-zinc-400 dark:bg-zinc-600'
                        }`}
                        style={{width: `${entry.score}%`}}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 pt-2 border-t border-[#dcd3c2] dark:border-zinc-800">
            {activeSnapshot.statusMessage}
          </div>
        </div>
      </div>

      {/* Expandable Section 9: Surfer Observation & Rule Calibration History (NO AI/ML) */}
      {showCalibration && (
        <div className="rounded-xl bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Histórico de Observações Reais & Calibração das Regras
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Registre o mar real visto na praia para comparar com a nota do
                motor e refinar os parâmetros locais.
              </p>
            </div>
            {observations.length > 0 && (
              <button
                type="button"
                onClick={handleExportJson}
                className="min-h-[34px] px-3 py-1.5 rounded-lg bg-[#faf7f2] dark:bg-[#22252a] border border-[#dcd3c2] dark:border-zinc-700 text-xs font-medium text-zinc-800 dark:text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#e8e1d3] dark:hover:bg-zinc-800"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Exportar JSON</span>
              </button>
            )}
          </div>

          {/* Log Form */}
          <form
            onSubmit={handleSaveObservation}
            className="grid grid-cols-1 md:grid-cols-12 gap-3 bg-[#faf7f2] dark:bg-[#22252a] border border-[#ded6c6] dark:border-zinc-800 rounded-lg p-3.5"
          >
            <div className="md:col-span-3 space-y-1">
              <label className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400 block">
                Praia observada ({activeSnapshot.timeLabel})
              </label>
              <select
                value={obsSpotId}
                onChange={(e) => setObsSpotId(e.target.value)}
                className="w-full min-h-[36px] rounded-lg bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-700 px-2.5 text-xs text-zinc-900 dark:text-zinc-100"
              >
                {spots.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3 space-y-1">
              <label className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400 block">
                Qualidade real das ondas
              </label>
              <select
                value={obsQuality}
                onChange={(e) =>
                  setObsQuality(e.target.value as ObservedWaveQuality)
                }
                className="w-full min-h-[36px] rounded-lg bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-700 px-2.5 text-xs text-zinc-900 dark:text-zinc-100"
              >
                <option value="Ruim">Ruim (não funcionou)</option>
                <option value="Regular">Regular (surfável)</option>
                <option value="Boa">Boa (boas paredes)</option>
                <option value="Excelente">Excelente (clássico)</option>
              </select>
            </div>

            <div className="md:col-span-4 space-y-1">
              <label className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400 block">
                Observação do surfista (bancada, vento, maré)
              </label>
              <input
                type="text"
                value={obsNotes}
                onChange={(e) => setObsNotes(e.target.value)}
                placeholder="Ex.: Maré vazando encaixou bem na vala do meio..."
                className="w-full min-h-[36px] rounded-lg bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-700 px-2.5 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400"
              />
            </div>

            <div className="md:col-span-2 flex items-end">
              <button
                type="submit"
                className="w-full min-h-[36px] rounded-lg bg-zinc-900 hover:bg-zinc-800 text-[#faf7f2] dark:bg-zinc-200 dark:hover:bg-white dark:text-zinc-950 font-medium text-xs cursor-pointer transition-colors"
              >
                {obsSavedFeedback ? 'Registrado!' : 'Registrar'}
              </button>
            </div>
          </form>

          {/* Calibration Stats per Spot */}
          {calibrationStats.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {calibrationStats.map((st) => (
                <div
                  key={st.spotId}
                  className="rounded-lg bg-[#faf7f2] dark:bg-[#22252a] border border-[#ded6c6] dark:border-zinc-800 p-3 text-xs space-y-1"
                >
                  <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                    {st.spotName} ({st.totalObservations} reg.)
                  </div>
                  <div className="font-mono text-[11px] text-zinc-600 dark:text-zinc-400">
                    Previsto: {st.avgPredictedScore} · Real:{' '}
                    {st.avgObservedScore} · Desvio:{' '}
                    {st.meanBias > 0 ? `+${st.meanBias}` : st.meanBias} pts
                  </div>
                  <div className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                    Aderência: {st.accuracyRatePct}%
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Recent Observation Entries */}
          {observations.length > 0 && (
            <div className="space-y-1.5 max-h-52 overflow-y-auto">
              {observations.slice(0, 10).map((obs) => (
                <div
                  key={obs.id}
                  className="rounded-lg bg-[#faf7f2] dark:bg-[#22252a] border border-[#ded6c6] dark:border-zinc-800 px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="space-y-0.5">
                    <div className="font-medium text-zinc-900 dark:text-zinc-100">
                      {obs.spotName} · {obs.dateKey} às {obs.timeLabel} —{' '}
                      <span className="font-mono">
                        Motor: {obs.predicted.calculatedScore} pts vs Real:{' '}
                        {obs.observed.actualQuality}
                      </span>
                    </div>
                    {obs.observed.surferNotes && (
                      <div className="text-[11px] text-zinc-600 dark:text-zinc-400">
                        “{obs.observed.surferNotes}”
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setObservations(deleteObservation(obs.id))}
                    className="p-1 text-zinc-400 hover:text-red-600 cursor-pointer"
                    title="Excluir registro"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
