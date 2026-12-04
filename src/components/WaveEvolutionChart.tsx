import React from 'react';
import type {HourlyForecast} from '../types/surf.ts';

interface WaveEvolutionChartProps {
  hours: HourlyForecast[];
  onSelectHour: (hour: HourlyForecast) => void;
  selectedHourTime?: string;
}

export const WaveEvolutionChart: React.FC<WaveEvolutionChartProps> = ({
  hours,
  onSelectHour,
  selectedHourTime,
}) => {
  const keyHours = hours.filter((h) => h.isKeyInterval);
  const items =
    keyHours.length > 0 ? keyHours : hours.filter((_, i) => i % 3 === 0);

  if (!items.length) return null;

  const maxWave = Math.max(...items.map((h) => h.waveHeight), 1.6);
  const chartHeight = 160;
  const chartWidth = 720;
  const padX = 42;
  const padTop = 28;
  const padBottom = 34;
  const plotW = chartWidth - padX * 2;
  const plotH = chartHeight - padTop - padBottom;

  const points = items.map((h, idx) => {
    const x = padX + (idx / Math.max(1, items.length - 1)) * plotW;
    const yWave =
      padTop + plotH - (Math.min(h.waveHeight, maxWave) / maxWave) * plotH;
    const ySwell =
      padTop + plotH - (Math.min(h.swellHeight, maxWave) / maxWave) * plotH;
    const yTide =
      padTop + plotH - (Math.min(h.tideHeight, 3.2) / 3.2) * (plotH * 0.65);
    return {x, yWave, ySwell, yTide, hour: h};
  });

  const waveLinePath = points
    .map(
      (p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.yWave.toFixed(1)}`
    )
    .join(' ');

  const waveAreaPath = `${waveLinePath} L ${points[
    points.length - 1
  ].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${points[0].x.toFixed(
    1
  )} ${(padTop + plotH).toFixed(1)} Z`;

  const swellLinePath = points
    .map(
      (p, i) =>
        `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.ySwell.toFixed(1)}`
    )
    .join(' ');

  const tideLinePath = points
    .map(
      (p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.yTide.toFixed(1)}`
    )
    .join(' ');

  return (
    <div className="rounded-2xl bg-[#f0eae0] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-700/80 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div>
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Evolução das Ondas, Swell e Maré no Dia
          </h3>
          <p className="text-xs text-zinc-600 dark:text-zinc-400">
            Toque em um horário no gráfico para abrir o boletim oceanográfico
            completo
          </p>
        </div>
        <div className="flex items-center gap-4 text-xs text-zinc-700 dark:text-zinc-300">
          <span className="flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-teal-600 dark:bg-teal-400 inline-block" />
            <span>Onda Total (m)</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-emerald-600 dark:bg-emerald-400 inline-block" />
            <span>Swell Primário</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-3 h-0.5 border-b border-dashed border-amber-600 dark:border-amber-400 inline-block" />
            <span>Maré (m)</span>
          </span>
        </div>
      </div>

      <div className="w-full overflow-x-auto no-scrollbar">
        <svg
          viewBox={`0 0 ${chartWidth} ${chartHeight}`}
          className="w-full min-w-[540px] h-44 select-none"
        >
          <defs>
            <linearGradient id="waveAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0d9488" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#0d9488" stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {/* Horizontal reference lines */}
          {[0.25, 0.5, 0.75, 1].map((ratio) => {
            const y = padTop + plotH * (1 - ratio);
            const val = (maxWave * ratio).toFixed(1).replace('.', ',');
            return (
              <g key={ratio}>
                <line
                  x1={padX}
                  y1={y}
                  x2={chartWidth - padX}
                  y2={y}
                  className="stroke-[#d5cbb8] dark:stroke-zinc-800"
                  strokeDasharray="3 3"
                  strokeWidth="1"
                />
                <text
                  x={padX - 8}
                  y={y + 3}
                  textAnchor="end"
                  className="fill-zinc-500 dark:fill-zinc-500 text-[10px] font-mono"
                >
                  {val}m
                </text>
              </g>
            );
          })}

          {/* Area and curves */}
          <path d={waveAreaPath} fill="url(#waveAreaGrad)" />
          <path
            d={tideLinePath}
            fill="none"
            stroke="#d97706"
            strokeWidth="1.5"
            strokeDasharray="4 4"
            strokeOpacity="0.75"
          />
          <path
            d={swellLinePath}
            fill="none"
            stroke="#10b981"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <path
            d={waveLinePath}
            fill="none"
            stroke="#0d9488"
            strokeWidth="2.75"
            strokeLinecap="round"
          />

          {/* Interactive nodes per 3h slot */}
          {points.map((p) => {
            const isBest = p.hour.isBestHourOfDay;
            const isSelected = selectedHourTime === p.hour.timeLabel;
            return (
              <g
                key={p.hour.timeLabel}
                onClick={() => onSelectHour(p.hour)}
                className="cursor-pointer group"
              >
                {(isBest || isSelected) && (
                  <line
                    x1={p.x}
                    y1={padTop - 8}
                    x2={p.x}
                    y2={padTop + plotH}
                    stroke={isBest ? '#10b981' : '#0d9488'}
                    strokeWidth="1.5"
                    strokeDasharray="2 2"
                  />
                )}

                <rect
                  x={p.x - 24}
                  y={0}
                  width={48}
                  height={chartHeight}
                  fill="transparent"
                />

                <text
                  x={p.x}
                  y={p.yWave - 10}
                  textAnchor="middle"
                  className={`text-[11px] font-mono font-semibold ${
                    isBest
                      ? 'fill-emerald-700 dark:fill-emerald-300'
                      : isSelected
                        ? 'fill-teal-700 dark:fill-teal-300'
                        : 'fill-zinc-800 dark:fill-zinc-200'
                  }`}
                >
                  {p.hour.waveHeight.toFixed(1).replace('.', ',')}m
                </text>

                <circle
                  cx={p.x}
                  cy={p.yWave}
                  r={isBest || isSelected ? 5.5 : 4}
                  className={
                    isBest
                      ? 'fill-emerald-500 stroke-[#faf7f2] dark:stroke-zinc-900 stroke-2'
                      : isSelected
                        ? 'fill-teal-500 stroke-[#faf7f2] dark:stroke-zinc-900 stroke-2'
                        : 'fill-teal-600 dark:fill-teal-400 stroke-[#faf7f2] dark:stroke-zinc-900 stroke-2'
                  }
                />

                <text
                  x={p.x}
                  y={chartHeight - 10}
                  textAnchor="middle"
                  className={`text-[11px] font-mono ${
                    isBest
                      ? 'fill-emerald-700 dark:fill-emerald-400 font-bold'
                      : 'fill-zinc-600 dark:fill-zinc-400 group-hover:fill-zinc-900 dark:group-hover:fill-white'
                  }`}
                >
                  {p.hour.timeLabel}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};
