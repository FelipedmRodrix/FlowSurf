import React from 'react';
import {
  X,
  Waves,
  Wind,
  Compass,
  Gauge,
  Clock,
  Navigation,
  Sparkles,
  CheckCircle2,
} from 'lucide-react';
import {FortalezaSpot, HourlyForecast} from '../types/surf.ts';
import {getConditionBadgeStyle} from './DayForecastSection.tsx';

interface HourDetailModalProps {
  hour: HourlyForecast | null;
  spot: FortalezaSpot;
  dayFormatted: string;
  dayOfWeekFull: string;
  onClose: () => void;
}

export const HourDetailModal: React.FC<HourDetailModalProps> = ({
  hour,
  spot,
  dayFormatted,
  dayOfWeekFull,
  onClose,
}) => {
  if (!hour) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#072736] border-t sm:border border-sky-200 dark:border-cyan-800 p-5 sm:p-6 shadow-2xl max-h-[90vh] overflow-y-auto text-slate-900 dark:text-sky-50"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag handle on mobile */}
        <div className="w-10 h-1.5 bg-sky-200 dark:bg-cyan-700 rounded-full mx-auto mb-4 sm:hidden" />

        <div className="flex items-start justify-between gap-4 border-b border-sky-100 dark:border-cyan-800 pb-4">
          <div>
            <div className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400 font-mono">
              <span>{spot.name}</span>
              <span>·</span>
              <span>
                {dayOfWeekFull} ({dayFormatted})
              </span>
            </div>
            <div className="flex items-center gap-3 mt-1">
              <h3 className="text-2xl font-bold text-zinc-900 dark:text-white font-mono tabular-nums flex items-center gap-2">
                <Clock className="w-5 h-5 text-teal-700 dark:text-teal-400" />
                {hour.timeLabel}
              </h3>
              <span
                className={`text-xs font-semibold px-2.5 py-1 rounded-lg border ${getConditionBadgeStyle(
                  hour.condition
                )}`}
              >
                {hour.condition === 'Baixa Qualidade'
                  ? 'Baixa Qualidade para o Surf'
                  : `Condição ${hour.condition}`}
              </span>
            </div>
          </div>

          <button
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] rounded-xl bg-[#ebe4d5] dark:bg-zinc-800 hover:bg-[#e1d8c6] dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 flex items-center justify-center transition-colors cursor-pointer"
            aria-label="Fechar detalhamento horário"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {hour.isBestHourOfDay && (
          <div className="mt-4 rounded-xl bg-emerald-600/10 dark:bg-emerald-950/40 border border-emerald-600/30 dark:border-emerald-500/30 px-4 py-2.5 flex items-center gap-2.5 text-xs text-emerald-900 dark:text-emerald-300">
            <Sparkles className="w-4 h-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
            <span>
              <strong>Melhor horário estimado do dia:</strong> Melhor combinação
              de maré, vento, potência da onda e direção do swell para{' '}
              {spot.name}.
            </span>
          </div>
        )}

        {/* The 4 Essential Surfer Factors for this Hour */}
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {/* 1. Altura da Maré */}
          <div className="rounded-xl bg-sky-50/90 dark:bg-[#051d29] border border-sky-200/80 dark:border-cyan-800/70 p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-sky-800 dark:text-sky-300 flex items-center gap-1.5">
                <Compass className="w-4 h-4 text-sky-600 dark:text-cyan-400" />
                1. Altura da Maré
              </span>
              <span className="text-xs font-semibold text-teal-800 dark:text-teal-300">
                Maré {hour.tideState}
              </span>
            </div>
            <div className="text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
              {hour.tideHeight.toFixed(1).replace('.', ',')} m ({hour.tideState}
              )
            </div>
            <p className="text-xs text-slate-700 dark:text-sky-200 leading-snug pt-1 border-t border-sky-200/70 dark:border-cyan-800/70">
              {hour.tideFitReason}
            </p>
          </div>

          {/* 2. Vento Forte ou Fraco */}
          <div className="rounded-xl bg-amber-50/85 dark:bg-[#051d29] border border-amber-200/80 dark:border-cyan-800/70 p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-amber-900 dark:text-amber-300 flex items-center gap-1.5">
                <Wind className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                2. Vento (Forte ou Fraco)
              </span>
              <span className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                {hour.windStrength}
              </span>
            </div>
            <div className="text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
              {hour.windSpeed} km/h ({hour.windDirectionCardinal})
            </div>
            <p className="text-xs text-slate-700 dark:text-sky-200 leading-snug pt-1 border-t border-amber-200/70 dark:border-cyan-800/70">
              {hour.windType} • {hour.currentStrength}
            </p>
          </div>

          {/* 3. Potência da Onda */}
          <div className="rounded-xl bg-emerald-50/85 dark:bg-[#051d29] border border-emerald-200/80 dark:border-cyan-800/70 p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-emerald-900 dark:text-emerald-300 flex items-center gap-1.5">
                <Gauge className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                3. Potência da Onda
              </span>
              <span className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                {hour.wavePowerLabel}
              </span>
            </div>
            <div className="text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
              {hour.waveEnergyKj} kJ •{' '}
              {hour.waveHeight.toFixed(1).replace('.', ',')} m
            </div>
            <p className="text-xs text-slate-700 dark:text-sky-200 leading-snug pt-1 border-t border-emerald-200/70 dark:border-cyan-800/70">
              {hour.waveEnergyKj >= 130
                ? 'Onda com bastante pressão e força nas séries'
                : hour.waveEnergyKj >= 65
                  ? 'Energia equilibrada e boa força na parede'
                  : 'Onda mais fraca / pouca força'}
            </p>
          </div>

          {/* 4. Direção do Swell */}
          <div className="rounded-xl bg-sky-50/90 dark:bg-[#051d29] border border-sky-200/80 dark:border-cyan-800/70 p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-sky-800 dark:text-sky-300 flex items-center gap-1.5">
                <Waves className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                4. Direção do Swell
              </span>
              <span className="text-xs font-mono font-semibold text-teal-800 dark:text-teal-400">
                Período {hour.swellPeriod.toFixed(0)} s
              </span>
            </div>
            <div className="text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums flex items-center gap-2">
              <span>
                {hour.swellDirectionCardinal} ({hour.swellDirectionDeg}°)
              </span>
              <Navigation
                className="w-4 h-4 text-teal-700 dark:text-teal-400 inline-block"
                style={{
                  transform: `rotate(${hour.swellDirectionDeg + 180}deg)`,
                }}
              />
            </div>
            <p className="text-xs text-slate-700 dark:text-sky-200 leading-snug pt-1 border-t border-sky-200/70 dark:border-cyan-800/70">
              Direções ideais no pico: {spot.idealSwellDirections.join(' · ')}
            </p>
          </div>
        </div>

        {/* Spot Fit Summary Box */}
        <div className="mt-4 rounded-xl bg-sky-50/90 dark:bg-[#051d29] border border-sky-200/80 dark:border-cyan-800/70 p-4 text-xs text-slate-700 dark:text-sky-200 space-y-1.5">
          <div className="font-bold text-zinc-900 dark:text-white flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            <span>Encaixe em {spot.name}:</span>
          </div>
          <p className="text-zinc-700 dark:text-zinc-300 leading-relaxed">
            <strong>Regra do pico:</strong> {spot.fitRuleSummary}
          </p>
          <p className="text-zinc-600 dark:text-zinc-400 leading-relaxed">
            Às <strong>{hour.timeLabel}</strong>, teremos maré{' '}
            <strong>{hour.tideState}</strong> (
            {hour.tideHeight.toFixed(1).replace('.', ',')}m),{' '}
            <strong>{hour.windStrength.toLowerCase()}</strong> de{' '}
            {hour.windSpeed} km/h ({hour.windDirectionCardinal}), ondas com{' '}
            <strong>{hour.wavePowerLabel.toLowerCase()}</strong> (
            {hour.waveEnergyKj} kJ) e swell de{' '}
            <strong>
              {hour.swellDirectionCardinal} com {hour.swellPeriod.toFixed(0)}s
            </strong>
            .
          </p>
        </div>
      </div>
    </div>
  );
};
