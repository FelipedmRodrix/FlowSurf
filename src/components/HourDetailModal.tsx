import React from 'react';
import {X, Navigation} from 'lucide-react';
import type {FortalezaSpot, HourlyForecast} from '../types/surf.ts';
import {getConditionBadgeStyle} from './DayForecastSection.tsx';
import {formatKnots} from '../engine/math.ts';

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
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-t-2xl sm:rounded-xl bg-[#faf7f2] dark:bg-[#22252a] border-t sm:border border-[#ded6c6] dark:border-zinc-800 p-5 sm:p-6 shadow-xl max-h-[90vh] overflow-y-auto text-zinc-900 dark:text-zinc-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag handle on mobile */}
        <div className="w-10 h-1 bg-[#d8cfc0] dark:bg-zinc-700 rounded-full mx-auto mb-4 sm:hidden" />

        <div className="flex items-start justify-between gap-4 border-b border-[#ded6c6] dark:border-zinc-800 pb-4">
          <div>
            <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400 font-mono">
              <span>{spot.name}</span>
              <span>·</span>
              <span>
                {dayOfWeekFull} ({dayFormatted})
              </span>
            </div>
            <div className="flex items-center gap-3 mt-1">
              <h3 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-100 font-mono tabular-nums">
                {hour.timeLabel}
              </h3>
              <span
                className={`text-xs font-medium px-2.5 py-0.5 rounded-md border ${getConditionBadgeStyle(
                  hour.condition
                )}`}
              >
                {hour.condition === 'Baixa Qualidade'
                  ? 'Baixa Qualidade para o Surf'
                  : `Condição ${hour.condition}`}
                {hour.score100 !== undefined ? ` · ${hour.score100}/100` : ''}
              </span>
            </div>
          </div>

          <button
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] rounded-lg bg-[#f0eae0] dark:bg-[#1a1c20] hover:bg-[#e5dec9] dark:hover:bg-zinc-800 border border-[#dcd3c2] dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 flex items-center justify-center transition-colors cursor-pointer"
            aria-label="Fechar detalhamento horário"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {hour.isBestHourOfDay && (
          <div className="mt-4 rounded-lg bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 px-4 py-2.5 text-xs text-zinc-700 dark:text-zinc-300">
            <strong className="text-zinc-900 dark:text-zinc-100">
              Melhor horário estimado do dia:
            </strong>{' '}
            Melhor combinação de maré, vento, potência da onda e direção do
            swell para {spot.name}.
          </div>
        )}

        {/* The 4 Essential Surfer Factors for this Hour */}
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
          {/* 1. Altura da Maré */}
          <div className="rounded-lg bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 p-4 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
              <span>01. Altura da Maré</span>
              <span className="font-medium text-zinc-700 dark:text-zinc-300">
                Maré {hour.tideState}
              </span>
            </div>
            <div className="text-xl font-semibold text-zinc-900 dark:text-zinc-100 font-mono tabular-nums">
              {hour.tideHeight.toFixed(1).replace('.', ',')} m ({hour.tideState}
              )
            </div>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-snug pt-1.5 border-t border-[#dcd3c2] dark:border-zinc-800">
              {hour.tideFitReason}
            </p>
          </div>

          {/* 2. Vento */}
          <div className="rounded-lg bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 p-4 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
              <span>02. Vento</span>
              <span className="font-medium text-zinc-700 dark:text-zinc-300">
                {hour.windStrength}
              </span>
            </div>
            <div className="text-xl font-semibold text-zinc-900 dark:text-zinc-100 font-mono tabular-nums">
              {formatKnots(hour.windSpeed)} ({hour.windDirectionCardinal})
            </div>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-snug pt-1.5 border-t border-[#dcd3c2] dark:border-zinc-800">
              {hour.windType} · Rajadas {formatKnots(hour.windGusts)} ·{' '}
              {hour.currentStrength}
            </p>
          </div>

          {/* 3. Potência da Onda */}
          <div className="rounded-lg bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 p-4 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
              <span>03. Potência da Onda</span>
              <span className="font-medium text-zinc-700 dark:text-zinc-300">
                {hour.wavePowerLabel}
              </span>
            </div>
            <div className="text-xl font-semibold text-zinc-900 dark:text-zinc-100 font-mono tabular-nums">
              {hour.waveEnergyKj} kJ ·{' '}
              {hour.waveHeight.toFixed(1).replace('.', ',')} m
            </div>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-snug pt-1.5 border-t border-[#dcd3c2] dark:border-zinc-800">
              {hour.waveEnergyKj >= 220
                ? 'Onda com bastante pressão e força nas séries'
                : hour.waveEnergyKj >= 75
                  ? 'Energia equilibrada e boa força na parede'
                  : 'Onda mais fraca / pouca força'}
            </p>
          </div>

          {/* 4. Direção do Swell */}
          <div className="rounded-lg bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 p-4 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
              <span>04. Direção do Swell</span>
              <span className="font-mono font-medium text-zinc-700 dark:text-zinc-300">
                Período {hour.swellPeriod.toFixed(0)} s
              </span>
            </div>
            <div className="text-xl font-semibold text-zinc-900 dark:text-zinc-100 font-mono tabular-nums flex items-center gap-2">
              <span>
                {hour.swellDirectionCardinal} ({hour.swellDirectionDeg}°)
              </span>
              <Navigation
                className="w-4 h-4 text-zinc-600 dark:text-zinc-400 inline-block"
                style={{
                  transform: `rotate(${hour.swellDirectionDeg + 180}deg)`,
                }}
              />
            </div>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-snug pt-1.5 border-t border-[#dcd3c2] dark:border-zinc-800">
              Direções ideais no pico: {spot.idealSwellDirections.join(' · ')}
            </p>
          </div>
        </div>

        {/* Mathematical Engine Breakdown & Rule Justification */}
        {hour.analysis && (
          <div className="mt-4 rounded-lg bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 p-4 text-xs space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                Pontuação do Motor ({hour.analysis.breakdown.finalScore}/100)
              </span>
              <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                Confiabilidade: {hour.analysis.reliability.level} (
                {hour.analysis.reliability.score}%)
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[11px]">
              <div className="rounded bg-[#faf7f2] dark:bg-[#22252a] border border-[#ded6c6] dark:border-zinc-800 px-2.5 py-1.5">
                Vento: {hour.analysis.breakdown.wind.points}/
                {hour.analysis.breakdown.wind.maxPoints}
              </div>
              <div className="rounded bg-[#faf7f2] dark:bg-[#22252a] border border-[#ded6c6] dark:border-zinc-800 px-2.5 py-1.5">
                Ondulação: {hour.analysis.breakdown.swell.points}/
                {hour.analysis.breakdown.swell.maxPoints}
              </div>
              <div className="rounded bg-[#faf7f2] dark:bg-[#22252a] border border-[#ded6c6] dark:border-zinc-800 px-2.5 py-1.5">
                Período: {hour.analysis.breakdown.period.points}/
                {hour.analysis.breakdown.period.maxPoints}
              </div>
              <div className="rounded bg-[#faf7f2] dark:bg-[#22252a] border border-[#ded6c6] dark:border-zinc-800 px-2.5 py-1.5">
                Maré: {hour.analysis.breakdown.tide.points}/
                {hour.analysis.breakdown.tide.maxPoints}
              </div>
            </div>
            {hour.analysis.justification.criticalAlerts.length > 0 && (
              <div className="text-red-700 dark:text-red-400 font-medium">
                Fator crítico: {hour.analysis.justification.criticalAlerts[0]}
              </div>
            )}
            <p className="text-zinc-700 dark:text-zinc-300 leading-relaxed">
              {hour.analysis.justification.summaryText}
            </p>
          </div>
        )}

        {/* Spot Fit Summary Box */}
        <div className="mt-4 rounded-lg bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 p-4 text-xs text-zinc-700 dark:text-zinc-300 space-y-1.5">
          <div className="font-semibold text-zinc-900 dark:text-zinc-100">
            Análise de Encaixe — {spot.name}
          </div>
          <p className="text-zinc-700 dark:text-zinc-300 leading-relaxed">
            <strong>Parâmetro do pico:</strong> {spot.fitRuleSummary}
          </p>
          <p className="text-zinc-600 dark:text-zinc-400 leading-relaxed">
            Às <strong>{hour.timeLabel}</strong>, teremos maré{' '}
            <strong>{hour.tideState}</strong> (
            {hour.tideHeight.toFixed(1).replace('.', ',')}m),{' '}
            <strong>{hour.windStrength.toLowerCase()}</strong> de{' '}
            {formatKnots(hour.windSpeed)} ({hour.windDirectionCardinal}), ondas com{' '}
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
