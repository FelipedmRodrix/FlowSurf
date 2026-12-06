import React, {useState} from 'react';
import {
  Navigation,
  LayoutGrid,
  Table as TableIcon,
  ChevronRight,
} from 'lucide-react';
import type {
  DayForecast,
  FortalezaSpot,
  HourlyForecast,
  SurfConditionLabel,
} from '../types/surf.ts';
import {WaveEvolutionChart} from './WaveEvolutionChart.tsx';
import {formatKnots} from '../engine/math.ts';

interface DayForecastSectionProps {
  day: DayForecast;
  spot: FortalezaSpot;
  onSelectHour: (hour: HourlyForecast, day: DayForecast) => void;
  showChart?: boolean;
}

export function getConditionBadgeStyle(condition: SurfConditionLabel): string {
  switch (condition) {
    case 'Excelente':
      return 'bg-zinc-900 text-[#faf7f2] border-zinc-900 dark:bg-zinc-100 dark:text-zinc-950 dark:border-zinc-100';
    case 'Boa':
      return 'bg-[#e8e1d3] text-zinc-900 border-[#cfc5b3] dark:bg-zinc-800 dark:text-zinc-100 dark:border-zinc-600';
    case 'Regular':
      return 'bg-[#f0eae0] text-zinc-700 border-[#dcd3c2] dark:bg-zinc-800/60 dark:text-zinc-300 dark:border-zinc-700';
    case 'Baixa Qualidade':
    default:
      return 'bg-[#f5f1e8] text-zinc-500 border-[#ded6c6] dark:bg-[#1a1c20] dark:text-zinc-400 dark:border-zinc-800';
  }
}

export function getWaveBarColor(condition: SurfConditionLabel): string {
  switch (condition) {
    case 'Excelente':
    case 'Boa':
      return 'bg-zinc-800 dark:bg-zinc-200';
    case 'Regular':
      return 'bg-zinc-600 dark:bg-zinc-400';
    case 'Baixa Qualidade':
    default:
      return 'bg-zinc-400 dark:bg-zinc-600';
  }
}

export const DayForecastSection: React.FC<DayForecastSectionProps> = ({
  day,
  spot,
  onSelectHour,
  showChart = true,
}) => {
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [showNightHours, setShowNightHours] = useState(false);

  const {summary} = day;
  const visibleHours = showNightHours
    ? day.keyHours
    : day.keyHours.filter((h) => h.hour >= 5 && h.hour <= 21);

  return (
    <section className="rounded-xl bg-[#faf7f2] dark:bg-[#22252a] border border-[#ded6c6] dark:border-zinc-800 p-5 sm:p-6 space-y-6">
      {/* Warning Banner when day is Low Quality for surf */}
      {summary.isLowQualityDay && (
        <div className="rounded-lg bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 p-4">
          <div className="text-xs font-mono uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
            Aviso Técnico · Condição Limitada
          </div>
          <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 mt-0.5">
            Condições de Baixa Qualidade para o Surf em {spot.name}
          </div>
          <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed mt-1">
            {summary.spotFitDiagnosis}
          </p>
        </div>
      )}

      {/* Day Header & Best Session Windows (Morning + Afternoon) */}
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-5 border-b border-[#ded6c6] dark:border-zinc-800 pb-5">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-xl sm:text-2xl font-semibold text-zinc-900 dark:text-zinc-100 tracking-tight">
              {spot.name} — {summary.dayOfWeekFull} ({summary.dateFormatted})
            </h2>
            <span
              className={`text-xs font-medium px-2.5 py-0.5 rounded-md border ${getConditionBadgeStyle(
                summary.overallCondition
              )}`}
            >
              {summary.overallCondition === 'Baixa Qualidade'
                ? 'Baixa Qualidade para o Surf'
                : `Surf ${summary.overallCondition}`}
            </span>
          </div>

          <p className="text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed max-w-3xl">
            {summary.spotFitDiagnosis}
          </p>
          <div className="text-xs text-zinc-500 dark:text-zinc-400">
            Parâmetro do pico: {spot.fitRuleSummary}
          </div>
        </div>

        {/* Best Surf Windows (Morning & Afternoon cycle) */}
        <div className="flex flex-col sm:flex-row gap-2.5 shrink-0">
          {summary.sessionWindows.map((win, idx) => (
            <div
              key={`${win.periodLabel}-${idx}`}
              className="rounded-lg px-4 py-3 border bg-[#f2ede4] dark:bg-[#1a1c20] border-[#dcd3c2] dark:border-zinc-800"
            >
              <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                {summary.sessionWindows.length > 1
                  ? `${idx + 1}ª Janela (${win.periodLabel})`
                  : `Melhor Horário (${win.periodLabel})`}
              </div>
              <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 font-mono tabular-nums mt-0.5">
                {win.timeRangeLabel}
              </div>
              <div className="text-[11px] text-zinc-600 dark:text-zinc-400 font-mono mt-0.5">
                Maré {win.tideHeight.toFixed(1).replace('.', ',')}m (
                {win.tideState})
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* The 4 Essential Surfer Metrics Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* 1. Altura da Maré */}
        <div className="rounded-lg bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 p-4 space-y-1">
          <div className="text-xs text-zinc-500 dark:text-zinc-400 font-medium">
            01. Altura da Maré
          </div>
          <div className="text-base font-semibold text-zinc-900 dark:text-zinc-100 font-mono tabular-nums">
            {summary.sessionWindows[0]
              ? `${summary.sessionWindows[0].tideHeight.toFixed(1).replace('.', ',')}m · ${summary.sessionWindows[0].tideState}`
              : summary.tideSummary}
          </div>
          <div className="text-xs text-zinc-600 dark:text-zinc-400 leading-snug">
            {summary.tideSummary}
          </div>
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 pt-1">
            Ideal: {spot.idealTide}
          </div>
        </div>

        {/* 2. Vento */}
        <div className="rounded-lg bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 p-4 space-y-1">
          <div className="text-xs text-zinc-500 dark:text-zinc-400 font-medium">
            02. Vento
          </div>
          <div className="text-base font-semibold text-zinc-900 dark:text-zinc-100 font-mono tabular-nums">
            {summary.predominantWindStrength} (
            {formatKnots(summary.minWindSpeed)})
          </div>
          <div className="text-xs text-zinc-600 dark:text-zinc-400">
            Melhor janela: {summary.bestWindCondition}
          </div>
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 pt-1">
            {spot.id === 'futuro'
              ? `Correnteza: ${summary.predominantCurrent}`
              : `Regra: ${spot.idealWindRule}`}
          </div>
        </div>

        {/* 3. Potência da Onda */}
        <div className="rounded-lg bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 p-4 space-y-1">
          <div className="text-xs text-zinc-500 dark:text-zinc-400 font-medium">
            03. Potência da Onda
          </div>
          <div className="text-base font-semibold text-zinc-900 dark:text-zinc-100 font-mono tabular-nums">
            {summary.predominantWavePowerLabel} ({summary.predominantWaveEnergyKj}{' '}
            kJ)
          </div>
          <div className="text-xs text-zinc-600 dark:text-zinc-400 font-mono">
            Altura: {summary.predominantWaveHeight.toFixed(1).replace('.', ',')}m
            (Máx {summary.maxWaveHeight.toFixed(1).replace('.', ',')}m)
          </div>
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 pt-1">
            {summary.predominantWaveEnergyKj >= 220
              ? 'Ondas com bastante pressão'
              : summary.predominantWaveEnergyKj >= 75
                ? 'Força equilibrada para manobras'
                : 'Baixa energia / mar pequeno'}
          </div>
        </div>

        {/* 4. Direção do Swell */}
        <div className="rounded-lg bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 p-4 space-y-1">
          <div className="text-xs text-zinc-500 dark:text-zinc-400 font-medium">
            04. Direção do Swell
          </div>
          <div className="text-base font-semibold text-zinc-900 dark:text-zinc-100 font-mono tabular-nums flex items-center gap-2">
            <span>
              {summary.predominantSwellDirection} (
              {summary.predominantSwellDirectionDeg}°)
            </span>
            <Navigation
              className="w-3.5 h-3.5 text-zinc-600 dark:text-zinc-400 shrink-0"
              style={{
                transform: `rotate(${summary.predominantSwellDirectionDeg + 180}deg)`,
              }}
            />
          </div>
          <div className="text-xs text-zinc-600 dark:text-zinc-400 font-mono">
            Período: {summary.predominantPeriod}s (Pico {summary.bestSwellPeriod}
            s)
          </div>
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 pt-1">
            Ideal: {spot.idealSwellDirections.join(' · ')}
          </div>
        </div>
      </div>

      {/* Comparison Between Morning, Afternoon and Evening */}
      <div className="space-y-2.5">
        <h3 className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
          Comportamento por Turno — Manhã (05h–11h), Tarde (12h–17h) e Noite
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {[
            summary.shifts.morning,
            summary.shifts.afternoon,
            summary.shifts.evening,
          ].map((shift) => (
            <div
              key={shift.periodName}
              className="rounded-lg bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 p-4 flex items-center justify-between gap-3"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    {shift.periodName}
                  </span>
                  <span className="text-xs text-zinc-500 dark:text-zinc-400 font-mono">
                    ({shift.hoursLabel})
                  </span>
                </div>
                <div className="text-xs text-zinc-700 dark:text-zinc-300 font-mono">
                  Ondas {shift.avgWaveHeight.toFixed(1).replace('.', ',')}m ·{' '}
                  {shift.avgSwellPeriod}s {shift.predominantSwellDir} ·{' '}
                  {shift.predominantWindStrength} (
                  {formatKnots(shift.avgWindSpeed)})
                </div>
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono">
                  Maré predominante: {shift.predominantTideState}
                </div>
              </div>

              <div className="text-right shrink-0">
                <span
                  className={`inline-block text-xs font-medium px-2.5 py-0.5 rounded-md border ${getConditionBadgeStyle(
                    shift.condition
                  )}`}
                >
                  {shift.condition}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Wave Evolution Chart */}
      {showChart && (
        <WaveEvolutionChart
          hours={day.hours}
          onSelectHour={(h) => onSelectHour(h, day)}
        />
      )}

      {/* Hourly Breakdown Header & View Controls */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Horários do Dia em {spot.name} ({summary.dateFormatted})
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Selecione um horário para consultar a análise detalhada de maré,
              vento, potência e swell
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowNightHours((prev) => !prev)}
              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#f2ede4] hover:bg-[#e8e1d3] dark:bg-[#1a1c20] dark:hover:bg-zinc-800 border border-[#dcd3c2] dark:border-zinc-800 text-xs font-medium text-zinc-800 dark:text-zinc-200 transition-colors cursor-pointer whitespace-nowrap"
            >
              {showNightHours
                ? 'Apenas 05h–21h'
                : 'Incluir Madrugada (00h/03h)'}
            </button>

            <div className="flex items-center p-1 rounded-lg bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800">
              <button
                onClick={() => setViewMode('cards')}
                className={`min-h-[32px] px-3 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  viewMode === 'cards'
                    ? 'bg-zinc-900 text-[#faf7f2] dark:bg-zinc-200 dark:text-zinc-950 font-semibold'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>Cards</span>
              </button>
              <button
                onClick={() => setViewMode('table')}
                className={`min-h-[32px] px-3 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  viewMode === 'table'
                    ? 'bg-zinc-900 text-[#faf7f2] dark:bg-zinc-200 dark:text-zinc-950 font-semibold'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                }`}
              >
                <TableIcon className="w-3.5 h-3.5" />
                <span>Tabela</span>
              </button>
            </div>
          </div>
        </div>

        {/* Minimalist Hourly Cards View */}
        {viewMode === 'cards' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {visibleHours.map((h) => {
              const heightBarPct = Math.min(
                100,
                Math.max(18, Math.round((h.waveHeight / 2.0) * 100))
              );
              return (
                <button
                  key={h.timeLabel}
                  onClick={() => onSelectHour(h, day)}
                  className={`text-left rounded-lg p-4 border transition-colors cursor-pointer group ${
                    h.isBestHourOfDay
                      ? 'bg-[#ece5d8] dark:bg-[#272a30] border-zinc-800 dark:border-zinc-500'
                      : 'bg-[#f2ede4] dark:bg-[#1a1c20] border-[#dcd3c2] dark:border-zinc-800 hover:border-zinc-400 dark:hover:border-zinc-600'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-base font-semibold text-zinc-900 dark:text-zinc-100 font-mono tabular-nums">
                        {h.timeLabel}
                      </span>
                      {h.isBestHourOfDay && (
                        <span className="text-[11px] font-mono text-zinc-600 dark:text-zinc-300">
                          · Melhor Horário
                        </span>
                      )}
                    </div>

                    <span
                      className={`text-xs font-medium px-2 py-0.5 rounded-md border ${getConditionBadgeStyle(
                        h.condition
                      )}`}
                    >
                      {h.condition}
                    </span>
                  </div>

                  {/* Wave Height + Power Bar + Swell */}
                  <div className="mt-3.5 flex items-end justify-between gap-4">
                    <div>
                      <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        Ondas / Potência
                      </div>
                      <div className="text-xl font-semibold text-zinc-900 dark:text-zinc-100 font-mono tabular-nums mt-0.5">
                        {h.waveHeight.toFixed(1).replace('.', ',')} m
                      </div>
                    </div>

                    <div className="flex-1 max-w-[120px] pb-1">
                      <div className="w-full h-1.5 rounded-full bg-[#dcd3c2] dark:bg-zinc-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${getWaveBarColor(
                            h.condition
                          )}`}
                          style={{width: `${heightBarPct}%`}}
                        />
                      </div>
                      <div className="text-[10px] text-zinc-500 dark:text-zinc-400 font-mono mt-1 text-right">
                        {h.waveEnergyKj} kJ ({h.wavePowerLabel.replace('Potência ', '')})
                      </div>
                    </div>

                    <div className="text-right">
                      <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        Swell
                      </div>
                      <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 font-mono tabular-nums mt-0.5">
                        {h.swellDirectionCardinal} ({h.swellPeriod.toFixed(0)}s)
                      </div>
                    </div>
                  </div>

                  {/* Maré + Vento */}
                  <div className="mt-3.5 pt-3 border-t border-[#dcd3c2] dark:border-zinc-800 grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <div className="text-zinc-500 dark:text-zinc-400">
                        Maré
                      </div>
                      <div className="font-mono font-medium text-zinc-900 dark:text-zinc-100 mt-0.5">
                        {h.tideHeight.toFixed(1).replace('.', ',')}m ·{' '}
                        {h.tideState}
                      </div>
                    </div>

                    <div className="text-right">
                      <div className="text-zinc-500 dark:text-zinc-400">
                        Vento
                      </div>
                      <div className="font-mono font-medium text-zinc-900 dark:text-zinc-100 mt-0.5">
                        {h.windStrength.replace('Vento ', '')} (
                        {formatKnots(h.windSpeed)})
                      </div>
                    </div>
                  </div>

                  <div className="mt-2.5 flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
                    <span className="truncate max-w-[210px]">
                      {h.tideFitReason}
                    </span>
                    <span className="text-zinc-800 dark:text-zinc-200 font-medium flex items-center gap-0.5 shrink-0">
                      Detalhes <ChevronRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          /* Table View with the 4 Core Metrics */
          <div className="overflow-x-auto rounded-lg border border-[#dcd3c2] dark:border-zinc-800 bg-[#f2ede4] dark:bg-[#1a1c20]">
            <table className="w-full text-left border-collapse min-w-[660px]">
              <thead>
                <tr className="border-b border-[#dcd3c2] dark:border-zinc-800 text-xs text-zinc-600 dark:text-zinc-400 bg-[#e8e1d3] dark:bg-[#16181b]">
                  <th className="py-3 px-4 font-medium">Horário</th>
                  <th className="py-3 px-4 font-medium">
                    Maré (Cheia/Seca/Enchendo/Secando)
                  </th>
                  <th className="py-3 px-4 font-medium">
                    Vento (Forte/Fraco)
                  </th>
                  <th className="py-3 px-4 font-medium">Potência da Onda</th>
                  <th className="py-3 px-4 font-medium">Direção do Swell</th>
                  <th className="py-3 px-4 font-medium text-right">
                    Condição no Pico
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#dcd3c2] dark:divide-zinc-800 text-sm font-mono tabular-nums">
                {visibleHours.map((h) => (
                  <tr
                    key={h.timeLabel}
                    onClick={() => onSelectHour(h, day)}
                    className={`cursor-pointer transition-colors ${
                      h.isBestHourOfDay
                        ? 'bg-[#e8e1d3] dark:bg-[#262930] hover:bg-[#dfd7c7] dark:hover:bg-zinc-700/60'
                        : 'hover:bg-[#ebe4d8] dark:hover:bg-zinc-800/60'
                    }`}
                  >
                    <td className="py-3 px-4 font-semibold text-zinc-900 dark:text-zinc-100">
                      <div className="flex items-center gap-2">
                        <span>{h.timeLabel}</span>
                        {h.isBestHourOfDay && (
                          <span className="text-[10px] font-sans font-medium text-zinc-600 dark:text-zinc-400">
                            (Ideal)
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-zinc-800 dark:text-zinc-200">
                      <span className="font-semibold">
                        {h.tideHeight.toFixed(1).replace('.', ',')} m
                      </span>{' '}
                      <span className="text-xs text-zinc-500 dark:text-zinc-400 font-sans">
                        ({h.tideState})
                      </span>
                    </td>
                    <td className="py-3 px-4 text-zinc-800 dark:text-zinc-200">
                      <span className="font-sans font-medium">
                        {h.windStrength}
                      </span>{' '}
                      <span className="text-xs text-zinc-500 dark:text-zinc-400">
                        ({formatKnots(h.windSpeed)} {h.windDirectionCardinal})
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                        {h.waveEnergyKj} kJ
                      </span>{' '}
                      <span className="text-xs text-zinc-500 dark:text-zinc-400 font-sans">
                        ({h.waveHeight.toFixed(1).replace('.', ',')}m ·{' '}
                        {h.wavePowerLabel.replace('Potência ', '')})
                      </span>
                    </td>
                    <td className="py-3 px-4 text-zinc-800 dark:text-zinc-200">
                      <span className="inline-flex items-center gap-1.5">
                        <Navigation
                          className="w-3.5 h-3.5 text-zinc-600 dark:text-zinc-400"
                          style={{
                            transform: `rotate(${h.swellDirectionDeg + 180}deg)`,
                          }}
                        />
                        <span className="font-semibold">
                          {h.swellDirectionCardinal}
                        </span>
                        <span className="text-xs text-zinc-500 dark:text-zinc-400">
                          ({h.swellPeriod.toFixed(0)}s)
                        </span>
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-sans">
                      <span
                        className={`inline-block text-xs font-medium px-2.5 py-0.5 rounded-md border ${getConditionBadgeStyle(
                          h.condition
                        )}`}
                      >
                        {h.condition}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
};
