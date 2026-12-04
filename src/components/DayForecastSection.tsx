import React, {useState} from 'react';
import {
  Navigation,
  Sparkles,
  Sun,
  Sunset,
  Moon,
  LayoutGrid,
  Table as TableIcon,
  ChevronRight,
  AlertTriangle,
  Compass,
  Wind,
  Gauge,
  Waves,
  Clock,
} from 'lucide-react';
import {
  DayForecast,
  FortalezaSpot,
  HourlyForecast,
  SurfConditionLabel,
} from '../types/surf.ts';
import {WaveEvolutionChart} from './WaveEvolutionChart.tsx';

interface DayForecastSectionProps {
  day: DayForecast;
  spot: FortalezaSpot;
  onSelectHour: (hour: HourlyForecast, day: DayForecast) => void;
  showChart?: boolean;
}

export function getConditionBadgeStyle(condition: SurfConditionLabel): string {
  switch (condition) {
    case 'Excelente':
      return 'bg-emerald-600/15 text-emerald-900 border-emerald-600/35 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/40';
    case 'Boa':
      return 'bg-teal-600/15 text-teal-900 border-teal-600/35 dark:bg-teal-500/15 dark:text-teal-300 dark:border-teal-500/40';
    case 'Regular':
      return 'bg-amber-500/20 text-amber-900 border-amber-600/40 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/40';
    case 'Baixa Qualidade':
    default:
      return 'bg-rose-500/15 text-rose-900 border-rose-600/35 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/40';
  }
}

export function getWaveBarColor(condition: SurfConditionLabel): string {
  switch (condition) {
    case 'Excelente':
      return 'bg-emerald-600 dark:bg-emerald-400';
    case 'Boa':
      return 'bg-teal-600 dark:bg-teal-400';
    case 'Regular':
      return 'bg-amber-500 dark:bg-amber-400';
    case 'Baixa Qualidade':
    default:
      return 'bg-rose-500 dark:bg-rose-400';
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
    <section className="rounded-3xl bg-white/95 dark:bg-[#072736]/95 border border-sky-200/90 dark:border-cyan-800/70 p-4 sm:p-6 space-y-6 shadow-xs">
      {/* Warning Banner when day is Low Quality for surf */}
      {summary.isLowQualityDay && (
        <div className="rounded-2xl bg-rose-500/15 dark:bg-rose-950/45 border border-rose-600/35 dark:border-rose-500/35 p-4 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-rose-700 dark:text-rose-400 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <div className="text-sm font-bold text-rose-950 dark:text-rose-200">
              Condições de Baixa Qualidade para o Surf em {spot.name}
            </div>
            <p className="text-xs text-rose-900/90 dark:text-rose-300/90 leading-relaxed">
              {summary.spotFitDiagnosis}
            </p>
          </div>
        </div>
      )}

      {/* Day Header & Best Session Windows (Morning + Afternoon) */}
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 border-b border-sky-100 dark:border-cyan-800/70 pb-5">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-xl sm:text-2xl font-bold text-zinc-900 dark:text-white tracking-tight">
              {spot.name} — {summary.dayOfWeekFull} ({summary.dateFormatted})
            </h2>
            <span
              className={`text-xs font-semibold px-3 py-1 rounded-lg border ${getConditionBadgeStyle(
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
          <div className="text-xs text-teal-800 dark:text-teal-300 font-medium">
            Regra deste pico: {spot.fitRuleSummary}
          </div>
        </div>

        {/* Best Surf Windows (Morning & Afternoon cycle) */}
        <div className="flex flex-col sm:flex-row gap-2.5 shrink-0">
          {summary.sessionWindows.map((win, idx) => (
            <div
              key={`${win.periodLabel}-${idx}`}
              className={`rounded-2xl px-4 py-3 border flex items-center gap-3 ${
                summary.isLowQualityDay
                  ? 'bg-rose-500/10 dark:bg-rose-950/30 border-rose-600/30 dark:border-rose-500/30'
                  : 'bg-emerald-600/10 dark:bg-emerald-950/35 border-emerald-600/30 dark:border-emerald-500/30'
              }`}
            >
              <div
                className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
                  summary.isLowQualityDay
                    ? 'bg-rose-500/15 border-rose-600/30 text-rose-800 dark:text-rose-300'
                    : 'bg-emerald-600/15 border-emerald-600/30 text-emerald-800 dark:text-emerald-400'
                }`}
              >
                <Clock className="w-4 h-4" />
              </div>
              <div>
                <div className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
                  {summary.sessionWindows.length > 1
                    ? `${idx + 1}ª Janela (${win.periodLabel})`
                    : `Melhor Horário (${win.periodLabel})`}
                </div>
                <div className="text-sm font-bold text-zinc-900 dark:text-white font-mono tabular-nums">
                  {win.timeRangeLabel}
                </div>
                <div className="text-[11px] text-zinc-600 dark:text-zinc-400 font-mono">
                  Maré {win.tideHeight.toFixed(1).replace('.', ',')}m (
                  {win.tideState})
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* The 4 Essential Surfer Metrics Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* 1. Altura da Maré (Cheia, Seca, Secando, Enchendo) */}
        <div className="rounded-2xl bg-sky-50/90 dark:bg-[#051d29] border border-sky-200/80 dark:border-cyan-800/70 p-4 space-y-1.5">
          <div className="text-xs text-sky-800 dark:text-sky-300 flex items-center gap-1.5 font-medium">
            <Compass className="w-4 h-4 text-sky-600 dark:text-cyan-400" />
            <span>1. Altura da Maré</span>
          </div>
          <div className="text-base font-bold text-slate-900 dark:text-white font-mono">
            {summary.sessionWindows[0]
              ? `${summary.sessionWindows[0].tideHeight.toFixed(1).replace('.', ',')}m • ${summary.sessionWindows[0].tideState}`
              : summary.tideSummary}
          </div>
          <div className="text-xs text-slate-600 dark:text-sky-200/85 leading-snug">
            {summary.tideSummary}
          </div>
          <div className="text-[11px] text-teal-800 dark:text-teal-300 font-semibold pt-0.5">
            Ideal aqui: {spot.idealTide}
          </div>
        </div>

        {/* 2. Vento (Forte ou Fraco) */}
        <div className="rounded-2xl bg-amber-50/85 dark:bg-[#051d29] border border-amber-200/80 dark:border-cyan-800/70 p-4 space-y-1.5">
          <div className="text-xs text-amber-900 dark:text-amber-300 flex items-center gap-1.5 font-medium">
            <Wind className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            <span>2. Vento (Forte ou Fraco)</span>
          </div>
          <div className="text-base font-bold text-slate-900 dark:text-white font-mono">
            {summary.predominantWindStrength} ({summary.minWindSpeed} km/h)
          </div>
          <div className="text-xs text-slate-600 dark:text-sky-200/85">
            Melhor janela: {summary.bestWindCondition}
          </div>
          <div className="text-[11px] text-amber-800 dark:text-amber-300 font-semibold pt-0.5">
            {spot.id === 'futuro'
              ? `Correnteza: ${summary.predominantCurrent}`
              : `Regra: ${spot.idealWindRule}`}
          </div>
        </div>

        {/* 3. Potência da Onda */}
        <div className="rounded-2xl bg-emerald-50/85 dark:bg-[#051d29] border border-emerald-200/80 dark:border-cyan-800/70 p-4 space-y-1.5">
          <div className="text-xs text-emerald-900 dark:text-emerald-300 flex items-center gap-1.5 font-medium">
            <Gauge className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>3. Potência da Onda</span>
          </div>
          <div className="text-base font-bold text-slate-900 dark:text-white font-mono">
            {summary.predominantWavePowerLabel} ({summary.predominantWaveEnergyKj}{' '}
            kJ)
          </div>
          <div className="text-xs text-slate-600 dark:text-sky-200/85 font-mono">
            Altura: {summary.predominantWaveHeight.toFixed(1).replace('.', ',')}m
            (Máx {summary.maxWaveHeight.toFixed(1).replace('.', ',')}m)
          </div>
          <div className="text-[11px] text-emerald-800 dark:text-emerald-300 font-semibold pt-0.5">
            {summary.predominantWaveEnergyKj >= 130
              ? 'Ondas com bastante pressão'
              : summary.predominantWaveEnergyKj >= 65
                ? 'Força boa para manobras'
                : 'Onda mais fraca / mar pequeno'}
          </div>
        </div>

        {/* 4. Direção do Swell */}
        <div className="rounded-2xl bg-sky-50/90 dark:bg-[#051d29] border border-sky-200/80 dark:border-cyan-800/70 p-4 space-y-1.5">
          <div className="text-xs text-sky-800 dark:text-sky-300 flex items-center gap-1.5 font-medium">
            <Waves className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            <span>4. Direção do Swell</span>
          </div>
          <div className="text-base font-bold text-slate-900 dark:text-white font-mono flex items-center gap-2">
            <span>
              {summary.predominantSwellDirection} (
              {summary.predominantSwellDirectionDeg}°)
            </span>
            <Navigation
              className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0"
              style={{
                transform: `rotate(${summary.predominantSwellDirectionDeg + 180}deg)`,
              }}
            />
          </div>
          <div className="text-xs text-slate-600 dark:text-sky-200/85 font-mono">
            Período: {summary.predominantPeriod}s (Pico {summary.bestSwellPeriod}
            s)
          </div>
          <div className="text-[11px] text-teal-800 dark:text-teal-300 font-semibold pt-0.5">
            Ideal: {spot.idealSwellDirections.join(' · ')}
          </div>
        </div>
      </div>

      {/* Comparison Between Morning, Afternoon and Evening */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-zinc-600 dark:text-zinc-400 tracking-wide">
            Comportamento por Turno — Manhã (05h–11h), Tarde (12h–17h) e Noite
          </h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {[
            {
              shift: summary.shifts.morning,
              icon: Sun,
              accent: 'text-amber-600 dark:text-amber-400',
            },
            {
              shift: summary.shifts.afternoon,
              icon: Sunset,
              accent: 'text-orange-600 dark:text-orange-400',
            },
            {
              shift: summary.shifts.evening,
              icon: Moon,
              accent: 'text-teal-700 dark:text-teal-400',
            },
          ].map(({shift, icon: Icon, accent}) => (
            <div
              key={shift.periodName}
              className="rounded-2xl bg-sky-50/90 dark:bg-[#051d29] border border-sky-200/80 dark:border-cyan-800/70 p-4 flex items-center justify-between gap-3"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Icon className={`w-4 h-4 ${accent}`} />
                  <span className="text-sm font-bold text-zinc-900 dark:text-white">
                    {shift.periodName}
                  </span>
                  <span className="text-xs text-zinc-600 dark:text-zinc-400 font-mono">
                    ({shift.hoursLabel})
                  </span>
                </div>
                <div className="text-xs text-zinc-700 dark:text-zinc-300 font-mono">
                  Ondas {shift.avgWaveHeight.toFixed(1).replace('.', ',')}m •{' '}
                  {shift.avgSwellPeriod}s {shift.predominantSwellDir} •{' '}
                  {shift.predominantWindStrength} ({shift.avgWindSpeed} km/h)
                </div>
                <div className="text-[11px] text-teal-800 dark:text-teal-300 font-mono">
                  Maré predominante: {shift.predominantTideState}
                </div>
              </div>

              <div className="text-right shrink-0">
                <span
                  className={`inline-block text-xs font-semibold px-2.5 py-1 rounded-lg border ${getConditionBadgeStyle(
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
            <h3 className="text-sm font-bold text-zinc-900 dark:text-white">
              Horários do Dia em {spot.name} ({summary.dateFormatted})
            </h3>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              Toque em um horário para ver o encaixe detalhado de maré, vento,
              potência e swell
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowNightHours((prev) => !prev)}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-sky-100/90 hover:bg-sky-200/80 dark:bg-[#051d29] dark:hover:bg-[#0b384d] border border-sky-200 dark:border-cyan-800 text-xs font-medium text-sky-950 dark:text-sky-100 transition-colors cursor-pointer whitespace-nowrap"
            >
              {showNightHours
                ? 'Apenas 05h–21h'
                : 'Incluir Madrugada (00h/03h)'}
            </button>

            <div className="flex items-center p-1 rounded-xl bg-sky-100/90 dark:bg-[#051d29] border border-sky-200 dark:border-cyan-800">
              <button
                onClick={() => setViewMode('cards')}
                className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  viewMode === 'cards'
                    ? 'bg-sky-700 text-white dark:bg-emerald-500 dark:text-slate-950 font-semibold'
                    : 'text-sky-800 dark:text-sky-300 hover:text-sky-950 dark:hover:text-white'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>Cards</span>
              </button>
              <button
                onClick={() => setViewMode('table')}
                className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  viewMode === 'table'
                    ? 'bg-sky-700 text-white dark:bg-emerald-500 dark:text-slate-950 font-semibold'
                    : 'text-sky-800 dark:text-sky-300 hover:text-sky-950 dark:hover:text-white'
                }`}
              >
                <TableIcon className="w-3.5 h-3.5" />
                <span>Tabela</span>
              </button>
            </div>
          </div>
        </div>

        {/* Modern Hourly Cards View */}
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
                  className={`text-left rounded-2xl p-4 border transition-all cursor-pointer group ${
                    h.isBestHourOfDay
                      ? 'bg-emerald-500/15 dark:bg-emerald-950/30 border-emerald-500/60 dark:border-emerald-400/60 hover:border-emerald-600 dark:hover:border-emerald-400'
                      : 'bg-sky-50/85 dark:bg-[#051d29] border-sky-200/80 dark:border-cyan-800/70 hover:border-sky-400 dark:hover:border-cyan-600'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-base font-bold text-zinc-900 dark:text-white font-mono tabular-nums">
                        {h.timeLabel}
                      </span>
                      {h.isBestHourOfDay && (
                        <span className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-1">
                          <Sparkles className="w-3 h-3" />
                          Melhor Horário
                        </span>
                      )}
                    </div>

                    <span
                      className={`text-xs font-semibold px-2.5 py-0.5 rounded-lg border ${getConditionBadgeStyle(
                        h.condition
                      )}`}
                    >
                      {h.condition}
                    </span>
                  </div>

                  {/* Wave Height + Power Bar + Swell */}
                  <div className="mt-3.5 flex items-end justify-between gap-4">
                    <div>
                      <div className="text-xs text-zinc-600 dark:text-zinc-400">
                        Ondas / Potência
                      </div>
                      <div className="text-2xl font-bold text-zinc-900 dark:text-white font-mono tabular-nums">
                        {h.waveHeight.toFixed(1).replace('.', ',')} m
                      </div>
                    </div>

                    <div className="flex-1 max-w-[120px] pb-1">
                      <div className="w-full h-2 rounded-full bg-[#dcd3c2] dark:bg-zinc-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${getWaveBarColor(
                            h.condition
                          )}`}
                          style={{width: `${heightBarPct}%`}}
                        />
                      </div>
                      <div className="text-[10px] text-zinc-600 dark:text-zinc-400 font-mono mt-1 text-right">
                        {h.waveEnergyKj} kJ ({h.wavePowerLabel.replace('Potência ', '')})
                      </div>
                    </div>

                    <div className="text-right">
                      <div className="text-xs text-zinc-600 dark:text-zinc-400">
                        Swell
                      </div>
                      <div className="text-sm font-bold text-emerald-800 dark:text-emerald-400 font-mono tabular-nums flex items-center justify-end gap-1">
                        <span>
                          {h.swellDirectionCardinal} ({h.swellPeriod.toFixed(0)}s)
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Maré + Vento */}
                  <div className="mt-3.5 pt-3 border-t border-[#dcd3c2] dark:border-zinc-800 grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <div className="text-zinc-600 dark:text-zinc-400">
                        Maré
                      </div>
                      <div className="font-mono font-semibold text-zinc-900 dark:text-zinc-100 mt-0.5">
                        {h.tideHeight.toFixed(1).replace('.', ',')}m •{' '}
                        <span className="text-teal-800 dark:text-teal-300">
                          {h.tideState}
                        </span>
                      </div>
                    </div>

                    <div className="text-right">
                      <div className="text-zinc-600 dark:text-zinc-400">
                        Vento
                      </div>
                      <div className="font-mono font-semibold text-zinc-900 dark:text-zinc-100 mt-0.5">
                        {h.windStrength.replace('Vento ', '')} ({h.windSpeed}{' '}
                        km/h)
                      </div>
                    </div>
                  </div>

                  <div className="mt-2.5 flex items-center justify-between text-[11px] text-zinc-600 dark:text-zinc-400">
                    <span className="truncate max-w-[210px]">
                      {h.tideFitReason}
                    </span>
                    <span className="text-teal-800 dark:text-teal-400 font-medium group-hover:translate-x-0.5 transition-transform flex items-center gap-0.5 shrink-0">
                      Detalhes <ChevronRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          /* Table View with the 4 Core Metrics */
          <div className="overflow-x-auto rounded-2xl border border-sky-200 dark:border-cyan-800 bg-sky-50/75 dark:bg-[#051d29]">
            <table className="w-full text-left border-collapse min-w-[660px]">
              <thead>
                <tr className="border-b border-sky-200 dark:border-cyan-800 text-xs text-sky-900 dark:text-sky-300 bg-sky-100/90 dark:bg-[#041620]">
                  <th className="py-3 px-4 font-semibold">Horário</th>
                  <th className="py-3 px-4 font-semibold">
                    Maré (Cheia/Seca/Enchendo/Secando)
                  </th>
                  <th className="py-3 px-4 font-semibold">
                    Vento (Forte/Fraco)
                  </th>
                  <th className="py-3 px-4 font-semibold">Potência da Onda</th>
                  <th className="py-3 px-4 font-semibold">Direção do Swell</th>
                  <th className="py-3 px-4 font-semibold text-right">
                    Condição no Pico
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sky-200/80 dark:divide-cyan-800/60 text-sm font-mono tabular-nums">
                {visibleHours.map((h) => (
                  <tr
                    key={h.timeLabel}
                    onClick={() => onSelectHour(h, day)}
                    className={`cursor-pointer transition-colors ${
                      h.isBestHourOfDay
                        ? 'bg-emerald-500/15 dark:bg-emerald-950/30 hover:bg-emerald-500/25 dark:hover:bg-emerald-950/45'
                        : 'hover:bg-sky-100/70 dark:hover:bg-[#082d3f]/60'
                    }`}
                  >
                    <td className="py-3.5 px-4 font-bold text-zinc-900 dark:text-white">
                      <div className="flex items-center gap-2">
                        <span>{h.timeLabel}</span>
                        {h.isBestHourOfDay && (
                          <span title="Melhor horário estimado do dia">
                            <Sparkles className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-zinc-800 dark:text-zinc-200">
                      <span className="font-bold">
                        {h.tideHeight.toFixed(1).replace('.', ',')} m
                      </span>{' '}
                      <span className="text-xs text-teal-800 dark:text-teal-300 font-sans font-semibold">
                        ({h.tideState})
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-zinc-800 dark:text-zinc-200">
                      <span className="font-sans font-semibold">
                        {h.windStrength}
                      </span>{' '}
                      <span className="text-xs text-zinc-600 dark:text-zinc-400">
                        ({h.windSpeed} km/h {h.windDirectionCardinal})
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="font-bold text-zinc-900 dark:text-white">
                        {h.waveEnergyKj} kJ
                      </span>{' '}
                      <span className="text-xs text-zinc-600 dark:text-zinc-400 font-sans">
                        ({h.waveHeight.toFixed(1).replace('.', ',')}m •{' '}
                        {h.wavePowerLabel.replace('Potência ', '')})
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-zinc-800 dark:text-zinc-200">
                      <span className="inline-flex items-center gap-1.5">
                        <Navigation
                          className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400"
                          style={{
                            transform: `rotate(${h.swellDirectionDeg + 180}deg)`,
                          }}
                        />
                        <span className="font-bold">
                          {h.swellDirectionCardinal}
                        </span>
                        <span className="text-xs text-emerald-800 dark:text-emerald-300">
                          ({h.swellPeriod.toFixed(0)}s)
                        </span>
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right font-sans">
                      <span
                        className={`inline-block text-xs font-semibold px-2.5 py-1 rounded-lg border ${getConditionBadgeStyle(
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
