import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  Sunrise,
  Sunset,
  ArrowUp,
  ArrowDown,
  Clock,
  Compass,
} from 'lucide-react';
import type {DayForecast, TideStateLabel} from '../types/surf.ts';

interface TideTableChartProps {
  day: DayForecast;
  prevDay?: DayForecast;
  nextDay?: DayForecast;
}

interface TideExtremeEvent {
  type: 'Cheia' | 'Seca';
  minuteOfDay: number;
  timeFormatted: string;
  height: number;
}

function formatMinuteOfDay(min: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(min)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}h`;
}

/**
 * Cubic Hermite (Catmull-Rom) interpolation over hourly tide values
 * so the tide curve and any clicked minute (00:00 to 23:59) are smooth and accurate.
 */
function interpolateTideAtHourFloat(
  hourFloat: number,
  extendedHeights: number[] // index 0 = prevDay 23:00, index 1..24 = day 00:00..23:00, index 25 = nextDay 00:00, index 26 = nextDay 01:00
): number {
  const pos = hourFloat + 1; // shift so 0.0 -> index 1
  const i = Math.max(1, Math.min(24, Math.floor(pos)));
  const t = pos - i;

  const p0 = extendedHeights[Math.max(0, i - 1)];
  const p1 = extendedHeights[i];
  const p2 = extendedHeights[Math.min(extendedHeights.length - 1, i + 1)];
  const p3 = extendedHeights[Math.min(extendedHeights.length - 1, i + 2)];

  const t2 = t * t;
  const t3 = t2 * t;

  const val =
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3);

  return Number(Math.max(0.05, Math.min(3.3, val)).toFixed(2));
}

export const TideTableChart: React.FC<TideTableChartProps> = ({
  day,
  prevDay,
  nextDay,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [isDraggingPointer, setIsDraggingPointer] = useState(false);

  // Default selected minute: current Fortaleza time if viewing Today, or 08:30h
  const [selectedMinute, setSelectedMinute] = useState<number>(() => {
    const now = new Date();
    return now.getHours() * 60 + now.getMinutes();
  });

  // Reset or keep selectedMinute sensible when changing days
  useEffect(() => {
    const todayKey = new Date().toLocaleDateString('en-CA', {
      timeZone: 'America/Fortaleza',
    });
    if (day.dateKey === todayKey) {
      const nowParts = new Intl.DateTimeFormat('pt-BR', {
        timeZone: 'America/Fortaleza',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).formatToParts(new Date());
      const h = Number(
        nowParts.find((p) => p.type === 'hour')?.value ?? '8'
      );
      const m = Number(
        nowParts.find((p) => p.type === 'minute')?.value ?? '0'
      );
      setSelectedMinute(h * 60 + m);
    }
  }, [day.dateKey]);

  // Build extended 27-point hourly array for smooth Catmull-Rom interpolation across midnight
  const extendedHeights = useMemo(() => {
    const sorted = [...day.hours].sort((a, b) => a.hour - b.hour);
    const base = sorted.map((h) => h.tideHeight);
    while (base.length < 24) {
      base.push(base[base.length - 1] ?? 1.5);
    }
    const prev23 =
      prevDay?.hours?.find((h) => h.hour === 23)?.tideHeight ?? base[0];
    const next00 =
      nextDay?.hours?.find((h) => h.hour === 0)?.tideHeight ?? base[23];
    const next01 =
      nextDay?.hours?.find((h) => h.hour === 1)?.tideHeight ?? next00;

    return [prev23, ...base, next00, next01];
  }, [day, prevDay, nextDay]);

  // Sample every 5 minutes (289 points: 0 to 1440 mins) for smooth SVG path & peak/trough detection
  const {samples, extremes, minHeight, maxHeight} = useMemo(() => {
    const pts: {
      minute: number;
      hourFloat: number;
      height: number;
      state: TideStateLabel;
    }[] = [];

    for (let m = 0; m <= 1440; m += 5) {
      const hf = m / 60;
      const height = interpolateTideAtHourFloat(hf, extendedHeights);
      pts.push({
        minute: m,
        hourFloat: hf,
        height,
        state: 'Enchendo',
      });
    }

    // Detect local highs (Cheia) and lows (Seca) using a +-45 min window
    const detectedExtremes: TideExtremeEvent[] = [];
    const windowSteps = 9; // 9 * 5m = 45 mins

    for (let i = 2; i < pts.length - 2; i++) {
      const curr = pts[i];
      let isMax = true;
      let isMin = true;
      const start = Math.max(0, i - windowSteps);
      const end = Math.min(pts.length - 1, i + windowSteps);

      for (let j = start; j <= end; j++) {
        if (j === i) continue;
        if (pts[j].height > curr.height) isMax = false;
        if (pts[j].height < curr.height) isMin = false;
      }

      if (isMax || isMin) {
        const type: 'Cheia' | 'Seca' = isMax ? 'Cheia' : 'Seca';
        const last = detectedExtremes[detectedExtremes.length - 1];
        // Avoid duplicates within 150 minutes of same extreme type
        if (!last || curr.minute - last.minuteOfDay > 150) {
          detectedExtremes.push({
            type,
            minuteOfDay: curr.minute,
            timeFormatted: formatMinuteOfDay(curr.minute),
            height: Number(curr.height.toFixed(1)),
          });
        } else if (
          last.type === type &&
          ((type === 'Cheia' && curr.height > last.height) ||
            (type === 'Seca' && curr.height < last.height))
        ) {
          detectedExtremes[detectedExtremes.length - 1] = {
            type,
            minuteOfDay: curr.minute,
            timeFormatted: formatMinuteOfDay(curr.minute),
            height: Number(curr.height.toFixed(1)),
          };
        }
      }
    }

    // Classify every 5-minute point into Cheia, Seca, Enchendo, or Secando
    for (let i = 0; i < pts.length; i++) {
      const m = pts[i].minute;
      const nearExtreme = detectedExtremes.find(
        (ex) => Math.abs(ex.minuteOfDay - m) <= 22
      );
      if (nearExtreme) {
        pts[i].state = nearExtreme.type;
      } else {
        const prevH = pts[Math.max(0, i - 1)].height;
        const nextH = pts[Math.min(pts.length - 1, i + 1)].height;
        pts[i].state = nextH >= prevH ? 'Enchendo' : 'Secando';
      }
    }

    const heights = pts.map((p) => p.height);
    return {
      samples: pts,
      extremes: detectedExtremes,
      minHeight: Math.min(...heights, 0.2),
      maxHeight: Math.max(...heights, 2.8),
    };
  }, [extendedHeights]);

  // SVG coordinate system
  const SVG_WIDTH = 920;
  const SVG_HEIGHT = 250;
  const PAD_LEFT = 40;
  const PAD_RIGHT = 24;
  const PAD_TOP = 46;
  const PAD_BOTTOM = 36;
  const PLOT_W = SVG_WIDTH - PAD_LEFT - PAD_RIGHT;
  const PLOT_H = SVG_HEIGHT - PAD_TOP - PAD_BOTTOM;

  const yMin = 0;
  const yMax = Math.max(3.0, Number((maxHeight + 0.35).toFixed(1)));

  const minuteToX = (min: number) =>
    PAD_LEFT + (Math.max(0, Math.min(1440, min)) / 1440) * PLOT_W;
  const heightToY = (h: number) =>
    PAD_TOP + PLOT_H - ((h - yMin) / (yMax - yMin)) * PLOT_H;
  const baseLineY = PAD_TOP + PLOT_H;

  // Build rising (Enchendo) and falling (Secando) area polygons like Surfguru's two-tone cyan/blue chart, plus the top curve
  const {linePath, risingPolygons, fallingPolygons} = useMemo(() => {
    if (samples.length === 0) {
      return {linePath: '', risingPolygons: [], fallingPolygons: []};
    }

    const coords = samples.map((s) => ({
      ...s,
      x: minuteToX(s.minute),
      y: heightToY(s.height),
    }));

    const dLine = coords
      .map(
        (pt, idx) =>
          `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`
      )
      .join(' ');

    // Split segments into rising (Enchendo) vs falling (Secando) for the two-tone Surfguru water fill
    const rising: string[] = [];
    const falling: string[] = [];

    let segStart = 0;
    let currentIsRising =
      coords.length > 1 ? coords[1].height >= coords[0].height : true;

    for (let i = 1; i < coords.length; i++) {
      const isRisingNow = coords[i].height >= coords[i - 1].height;
      const isLast = i === coords.length - 1;

      if (isRisingNow !== currentIsRising || isLast) {
        const endIdx = isLast ? i : i;
        const slice = coords.slice(segStart, endIdx + 1);
        if (slice.length >= 2) {
          const topPts = slice
            .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
            .join(' L ');
          const firstX = slice[0].x.toFixed(1);
          const lastX = slice[slice.length - 1].x.toFixed(1);
          const polyPath = `M ${firstX},${baseLineY.toFixed(1)} L ${topPts} L ${lastX},${baseLineY.toFixed(1)} Z`;
          if (currentIsRising) {
            rising.push(polyPath);
          } else {
            falling.push(polyPath);
          }
        }
        segStart = i;
        currentIsRising = isRisingNow;
      }
    }

    return {
      linePath: dLine,
      risingPolygons: rising,
      fallingPolygons: falling,
    };
  }, [samples, yMax]);

  // Exact Tide State & Height at the user's clicked/dragged minute
  const inspectedPoint = useMemo(() => {
    const clampedMin = Math.max(0, Math.min(1439, Math.round(selectedMinute)));
    const hf = clampedMin / 60;
    const height = interpolateTideAtHourFloat(hf, extendedHeights);
    const nextHeight = interpolateTideAtHourFloat(
      Math.min(24, hf + 0.1),
      extendedHeights
    );
    const prevHeight = interpolateTideAtHourFloat(
      Math.max(0, hf - 0.1),
      extendedHeights
    );

    const nearExtreme = extremes.find(
      (ex) => Math.abs(ex.minuteOfDay - clampedMin) <= 22
    );

    let state: TideStateLabel;
    if (nearExtreme) {
      state = nearExtreme.type;
    } else {
      state = nextHeight >= prevHeight ? 'Enchendo' : 'Secando';
    }

    // Approximate Fortaleza wave & wind at that hour for extra context
    const nearestHourObj =
      day.hours.find((h) => h.hour === Math.min(23, Math.round(hf))) ||
      day.hours[0];

    return {
      minute: clampedMin,
      timeFormatted: formatMinuteOfDay(clampedMin),
      height,
      state,
      x: minuteToX(clampedMin),
      y: heightToY(height),
      nearestHourObj,
    };
  }, [selectedMinute, extendedHeights, extremes, day.hours, yMax]);

  const updatePointerFromClientX = (clientX: number) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const relX = ((clientX - rect.left) / rect.width) * SVG_WIDTH;
    const ratio = (relX - PAD_LEFT) / PLOT_W;
    const minute = Math.round(Math.max(0, Math.min(1, ratio)) * 1439);
    setSelectedMinute(minute);
  };

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    setIsDraggingPointer(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    updatePointerFromClientX(e.clientX);
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!isDraggingPointer) return;
    updatePointerFromClientX(e.clientX);
  };

  const handleSvgPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (isDraggingPointer) {
      setIsDraggingPointer(false);
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  // Daylight X bounds in Fortaleza (~05:15h sunrise to ~17:35h sunset)
  const sunriseMinute = 5 * 60 + 14;
  const sunsetMinute = 17 * 60 + 34;
  const sunriseX = minuteToX(sunriseMinute);
  const sunsetX = minuteToX(sunsetMinute);

  const hourTicks = [0, 3, 6, 9, 12, 15, 18, 21];

  const getStateBadgeColors = (state: TideStateLabel) => {
    switch (state) {
      case 'Cheia':
        return 'bg-sky-500/20 text-sky-900 dark:text-sky-200 border-sky-500/40';
      case 'Seca':
        return 'bg-amber-500/20 text-amber-900 dark:text-amber-200 border-amber-500/40';
      case 'Enchendo':
        return 'bg-cyan-500/20 text-cyan-900 dark:text-cyan-200 border-cyan-500/40';
      case 'Secando':
        return 'bg-blue-500/20 text-blue-900 dark:text-blue-200 border-blue-500/40';
    }
  };

  return (
    <section
      aria-label={`Tábua da Maré interativa para ${day.summary.dayOfWeekFull}`}
      className="rounded-3xl bg-[#faf7f2] dark:bg-[#22252a] border border-[#ded6c6] dark:border-zinc-700/80 p-5 sm:p-6 space-y-4 shadow-xs"
    >
      {/* Top Header + Live Clicked Point Readout */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-mono uppercase tracking-wider text-zinc-700 dark:text-zinc-300 font-semibold flex items-center gap-1.5">
              <Compass className="w-3.5 h-3.5 text-zinc-700 dark:text-zinc-300" />
              Tábua da Maré · Porto do Mucuripe (Fortaleza/CE)
            </span>
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-lg bg-[#ebe4d8] dark:bg-[#1a1c20] text-zinc-800 dark:text-zinc-200 border border-[#d8cfc0] dark:border-zinc-700">
              {day.summary.dayOfWeekFull} ({day.summary.dateFormatted})
            </span>
          </div>
          <h2 className="text-lg sm:text-xl font-bold text-zinc-900 dark:text-white">
            Gráfico Interativo da Maré (Cheia, Seca, Enchendo e Secando)
          </h2>
          <p className="text-xs text-zinc-600 dark:text-zinc-400">
            Clique ou arraste o dedo em qualquer ponto do gráfico para ver o
            horário exato, a altura e o estado da maré
          </p>
        </div>

        {/* Highlighted Live Readout Box for the Clicked Time */}
        <div className="rounded-2xl bg-[#f0eae0] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-700/80 px-4 py-3 flex flex-wrap items-center gap-3 sm:gap-4 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-rose-600 text-white flex items-center justify-center shadow-2xs shrink-0">
              <Clock className="w-4 h-4" />
            </div>
            <div>
              <div className="text-[11px] text-zinc-600 dark:text-zinc-400 font-medium">
                Horário Selecionado
              </div>
              <div className="text-base font-bold font-mono text-zinc-900 dark:text-white tabular-nums">
                {inspectedPoint.timeFormatted}
              </div>
            </div>
          </div>

          <div className="h-8 w-px bg-[#d8cfc0] dark:bg-zinc-700 hidden sm:block" />

          <div>
            <div className="text-[11px] text-zinc-600 dark:text-zinc-400 font-medium">
              Altura da Maré
            </div>
            <div className="text-base font-bold font-mono text-zinc-900 dark:text-white tabular-nums">
              {inspectedPoint.height.toFixed(1).replace('.', ',')} m
            </div>
          </div>

          <div className="h-8 w-px bg-[#d8cfc0] dark:bg-zinc-700 hidden sm:block" />

          <div>
            <div className="text-[11px] text-zinc-600 dark:text-zinc-400 font-medium">
              Estado da Maré
            </div>
            <div className="mt-0.5">
              <span
                className={`inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-lg border ${getStateBadgeColors(
                  inspectedPoint.state
                )}`}
              >
                {inspectedPoint.state === 'Enchendo' ||
                inspectedPoint.state === 'Cheia' ? (
                  <ArrowUp className="w-3 h-3" />
                ) : (
                  <ArrowDown className="w-3 h-3" />
                )}
                Maré {inspectedPoint.state}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Interactive Surfguru-Inspired Tide Chart Canvas */}
      <div className="rounded-2xl overflow-hidden border border-[#dcd3c2] dark:border-zinc-800 bg-[#2d5866] dark:bg-[#19323c] shadow-inner select-none">
        {/* Top Day & Sunrise/Sunset Strip inside Chart */}
        <div className="bg-[#e4dfd5] dark:bg-[#23272e] text-zinc-900 dark:text-zinc-100 px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs font-bold border-b border-black/10 dark:border-white/10">
          <span className="uppercase tracking-wider font-mono">
            {day.summary.dayOfWeekFull.toUpperCase()} ·{' '}
            {day.summary.dateFormatted}
          </span>
          <div className="flex items-center gap-4 text-[11px] font-mono text-zinc-700 dark:text-zinc-300">
            <span className="inline-flex items-center gap-1">
              <Sunrise className="w-3.5 h-3.5 text-amber-500" />
              Nascer do Sol: 05:14h
            </span>
            <span className="inline-flex items-center gap-1">
              <Sunset className="w-3.5 h-3.5 text-orange-400" />
              Pôr do Sol: 17:34h
            </span>
            <span className="hidden sm:inline-flex items-center gap-2">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#00d4ff] inline-block" />
                Enchendo
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#0298db] inline-block" />
                Secando
              </span>
            </span>
          </div>
        </div>

        {/* SVG Tide Curve */}
        <div className="relative w-full">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
            onPointerDown={handleSvgPointerDown}
            onPointerMove={handleSvgPointerMove}
            onPointerUp={handleSvgPointerUp}
            onPointerCancel={handleSvgPointerUp}
            className="w-full h-[215px] sm:h-[250px] block cursor-crosshair touch-none"
          >
            {/* Nighttime & Daylight background bands (Surfguru style) */}
            <rect
              x={PAD_LEFT}
              y={0}
              width={sunriseX - PAD_LEFT}
              height={baseLineY}
              fill="#224552"
              opacity={0.75}
            />
            <rect
              x={sunriseX}
              y={0}
              width={sunsetX - sunriseX}
              height={baseLineY}
              fill="#357285"
              opacity={0.55}
            />
            <rect
              x={sunsetX}
              y={0}
              width={SVG_WIDTH - PAD_RIGHT - sunsetX}
              height={baseLineY}
              fill="#224552"
              opacity={0.75}
            />

            {/* Sunrise & Sunset vertical dividers */}
            <line
              x1={sunriseX}
              y1={0}
              x2={sunriseX}
              y2={baseLineY}
              stroke="#ffffff"
              strokeOpacity={0.22}
              strokeWidth={1}
            />
            <line
              x1={sunsetX}
              y1={0}
              x2={sunsetX}
              y2={baseLineY}
              stroke="#ffffff"
              strokeOpacity={0.22}
              strokeWidth={1}
            />

            {/* Sunrise & Sunset time labels at the top of the plot */}
            <g transform={`translate(${sunriseX}, 18)`}>
              <text
                x={0}
                y={0}
                textAnchor="middle"
                fill="#f8fafc"
                fontSize="11"
                fontWeight="700"
                fontFamily="monospace"
              >
                ☀ 05:14h
              </text>
            </g>
            <g transform={`translate(${sunsetX}, 18)`}>
              <text
                x={0}
                y={0}
                textAnchor="middle"
                fill="#f8fafc"
                fontSize="11"
                fontWeight="700"
                fontFamily="monospace"
              >
                ☀ 17:34h
              </text>
            </g>

            {/* Horizontal dashed reference lines for 1.0m (Seca/Meia) and 2.0m (Meia/Cheia) */}
            {[1.0, 2.0].map((refH) => {
              const y = heightToY(refH);
              return (
                <g key={refH}>
                  <line
                    x1={PAD_LEFT}
                    y1={y}
                    x2={SVG_WIDTH - PAD_RIGHT}
                    y2={y}
                    stroke="#0f172a"
                    strokeOpacity={0.45}
                    strokeDasharray="4 4"
                    strokeWidth={1.2}
                  />
                  <text
                    x={PAD_LEFT - 6}
                    y={y + 4}
                    textAnchor="end"
                    fill="#cbd5e1"
                    fontSize="10"
                    fontFamily="monospace"
                    fontWeight="600"
                  >
                    {refH.toFixed(1).replace('.', ',')}m
                  </text>
                </g>
              );
            })}

            {/* Two-tone Water Area: Bright Cyan for Enchendo (Rising), Deeper Blue for Secando (Falling) */}
            {risingPolygons.map((poly, idx) => (
              <path key={`rise-${idx}`} d={poly} fill="#00d4ff" opacity={0.95} />
            ))}
            {fallingPolygons.map((poly, idx) => (
              <path key={`fall-${idx}`} d={poly} fill="#0597d8" opacity={0.95} />
            ))}

            {/* Smooth Tide Top Curve Line */}
            <path
              d={linePath}
              fill="none"
              stroke="#e0f7ff"
              strokeWidth={2.2}
              strokeLinecap="round"
            />

            {/* High & Low Tide Peak Markers directly on the curve */}
            {extremes.map((ex, i) => {
              const exX = minuteToX(ex.minuteOfDay);
              const exY = heightToY(ex.height);
              return (
                <g key={`${ex.type}-${i}`}>
                  <circle
                    cx={exX}
                    cy={exY}
                    r={4}
                    fill={ex.type === 'Cheia' ? '#00d4ff' : '#38bdf8'}
                    stroke="#ffffff"
                    strokeWidth={1.5}
                  />
                  <text
                    x={exX}
                    y={Math.max(32, exY - 10)}
                    textAnchor="middle"
                    fill="#ffffff"
                    fontSize="10.5"
                    fontWeight="700"
                    fontFamily="monospace"
                  >
                    {ex.type} {ex.height.toFixed(1).replace('.', ',')}m
                  </text>
                </g>
              );
            })}

            {/* Bottom White Axis Strip with 3-hour ticks (0h, 3h, 6h, 9h, 12h, 15h, 18h, 21h) */}
            <rect
              x={0}
              y={baseLineY}
              width={SVG_WIDTH}
              height={SVG_HEIGHT - baseLineY}
              fill="#f8fafc"
            />
            {hourTicks.map((h) => {
              const tx = minuteToX(h * 60);
              return (
                <g key={h}>
                  <line
                    x1={tx}
                    y1={baseLineY}
                    x2={tx}
                    y2={baseLineY + 5}
                    stroke="#64748b"
                    strokeWidth={1}
                  />
                  <text
                    x={tx}
                    y={baseLineY + 21}
                    textAnchor="middle"
                    fill="#334155"
                    fontSize="11.5"
                    fontWeight="700"
                    fontFamily="monospace"
                  >
                    {h}h
                  </text>
                </g>
              );
            })}

            {/* Interactive Surfguru Magenta/Crimson Cursor Line, Triangle Marker & Floating Tag */}
            {(() => {
              const cx = inspectedPoint.x;
              const cy = inspectedPoint.y;
              const boxW = 94;
              const boxH = 38;
              const clampedBoxX = Math.max(
                PAD_LEFT + 4,
                Math.min(SVG_WIDTH - PAD_RIGHT - boxW - 4, cx - boxW / 2)
              );
              const boxY = Math.max(8, cy - boxH - 16);

              return (
                <g>
                  {/* Vertical dashed crimson line from badge to bottom axis */}
                  <line
                    x1={cx}
                    y1={boxY + boxH}
                    x2={cx}
                    y2={baseLineY}
                    stroke="#be185d"
                    strokeWidth={2}
                    strokeDasharray="4 3"
                  />

                  {/* Inverted triangle marker sitting right on the tide wave surface */}
                  <polygon
                    points={`${cx},${cy} ${cx - 6},${cy - 11} ${cx + 6},${cy - 11}`}
                    fill="#be185d"
                    stroke="#ffffff"
                    strokeWidth={1.5}
                  />

                  {/* Surfguru-style crimson callout badge showing exact clicked time and tide height */}
                  <rect
                    x={clampedBoxX}
                    y={boxY}
                    width={boxW}
                    height={boxH}
                    rx={6}
                    fill="#9d174d"
                    stroke="#ffffff"
                    strokeWidth={1.2}
                  />
                  <text
                    x={clampedBoxX + boxW / 2}
                    y={boxY + 15}
                    textAnchor="middle"
                    fill="#ffffff"
                    fontSize="11.5"
                    fontWeight="700"
                    fontFamily="monospace"
                  >
                    {inspectedPoint.timeFormatted}
                  </text>
                  <text
                    x={clampedBoxX + boxW / 2}
                    y={boxY + 31}
                    textAnchor="middle"
                    fill="#fde047"
                    fontSize="12"
                    fontWeight="700"
                    fontFamily="monospace"
                  >
                    {inspectedPoint.height.toFixed(1).replace('.', ',')} m
                  </text>
                </g>
              );
            })()}
          </svg>
        </div>

        {/* High & Low Tide Summary Boxes Below the Axis (Surfguru Cyan/Blue Badges) */}
        <div className="bg-[#f8fafc] dark:bg-[#16191e] px-4 py-3 border-t border-slate-200 dark:border-zinc-800 flex flex-wrap items-center justify-around gap-2.5">
          {extremes.map((ex, idx) => {
            const isHigh = ex.type === 'Cheia';
            return (
              <button
                key={`${ex.timeFormatted}-${idx}`}
                type="button"
                onClick={() => setSelectedMinute(ex.minuteOfDay)}
                title={`Clique para posicionar o cursor na Maré ${ex.type} (${ex.timeFormatted})`}
                className={`px-3.5 py-2 rounded-xl border text-left transition-transform hover:scale-[1.02] cursor-pointer flex items-center gap-2.5 shadow-2xs ${
                  isHigh
                    ? 'bg-[#00d4ff] border-[#00b4d8] text-slate-950'
                    : 'bg-[#29a3e3] border-[#0284c7] text-slate-950'
                }`}
              >
                <div className="w-7 h-7 rounded-lg bg-black/10 flex items-center justify-center font-bold text-xs shrink-0">
                  {isHigh ? '▲' : '▼'}
                </div>
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-tight leading-none">
                    Maré {ex.type}
                  </div>
                  <div className="text-xs sm:text-sm font-extrabold font-mono leading-tight mt-0.5">
                    {ex.timeFormatted} ·{' '}
                    {ex.height.toFixed(1).replace('.', ',')} m
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
};
