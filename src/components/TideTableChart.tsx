import React, {useEffect, useMemo, useRef, useState} from 'react';
import {ArrowUp, ArrowDown} from 'lucide-react';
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
  const {samples, extremes, maxHeight} = useMemo(() => {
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
  const SVG_HEIGHT = 248;
  const PAD_LEFT = 42;
  const PAD_RIGHT = 24;
  const PAD_TOP = 44;
  const PAD_BOTTOM = 34;
  const PLOT_W = SVG_WIDTH - PAD_LEFT - PAD_RIGHT;
  const PLOT_H = SVG_HEIGHT - PAD_TOP - PAD_BOTTOM;

  const yMin = 0;
  const yMax = Math.max(3.0, Number((maxHeight + 0.35).toFixed(1)));

  const minuteToX = (min: number) =>
    PAD_LEFT + (Math.max(0, Math.min(1440, min)) / 1440) * PLOT_W;
  const heightToY = (h: number) =>
    PAD_TOP + PLOT_H - ((h - yMin) / (yMax - yMin)) * PLOT_H;
  const baseLineY = PAD_TOP + PLOT_H;

  // Build rising (Enchendo) and falling (Secando) area polygons + top curve line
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

  // Daylight X bounds in Fortaleza (~05:14h sunrise to ~17:34h sunset)
  const sunriseMinute = 5 * 60 + 14;
  const sunsetMinute = 17 * 60 + 34;
  const sunriseX = minuteToX(sunriseMinute);
  const sunsetX = minuteToX(sunsetMinute);

  const hourTicks = [0, 3, 6, 9, 12, 15, 18, 21];

  return (
    <section
      aria-label={`Tábua da Maré interativa para ${day.summary.dayOfWeekFull}`}
      className="rounded-xl bg-[#faf7f2] dark:bg-[#22252a] border border-[#ded6c6] dark:border-zinc-800 p-5 sm:p-6 space-y-5"
    >
      {/* Top Header + Live Clicked Point Readout */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400 font-mono">
            <span>Tábua da Maré · Porto do Mucuripe (Fortaleza/CE)</span>
            <span aria-hidden="true">·</span>
            <span className="text-zinc-800 dark:text-zinc-200 font-semibold">
              {day.summary.dayOfWeekFull} ({day.summary.dateFormatted})
            </span>
          </div>
          <h2 className="text-lg sm:text-xl font-semibold text-zinc-900 dark:text-zinc-100 tracking-tight">
            Curva Astronômica da Maré (Cheia, Seca, Enchendo e Secando)
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Clique ou arraste sobre o gráfico para inspecionar o horário exato,
            altura e estado da maré
          </p>
        </div>

        {/* Clean Minimal Readout Strip for the Clicked Time */}
        <div className="rounded-lg bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 px-4 py-2.5 flex flex-wrap items-center gap-4 shrink-0">
          <div>
            <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Horário Selecionado
            </div>
            <div className="text-sm sm:text-base font-semibold font-mono text-zinc-900 dark:text-zinc-100 tabular-nums">
              {inspectedPoint.timeFormatted}
            </div>
          </div>

          <div className="h-7 w-px bg-[#dcd3c2] dark:bg-zinc-800" />

          <div>
            <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Altura da Maré
            </div>
            <div className="text-sm sm:text-base font-semibold font-mono text-zinc-900 dark:text-zinc-100 tabular-nums">
              {inspectedPoint.height.toFixed(1).replace('.', ',')} m
            </div>
          </div>

          <div className="h-7 w-px bg-[#dcd3c2] dark:bg-zinc-800" />

          <div>
            <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Estado
            </div>
            <div className="text-xs sm:text-sm font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-1 mt-0.5">
              {inspectedPoint.state === 'Enchendo' ||
              inspectedPoint.state === 'Cheia' ? (
                <ArrowUp className="w-3.5 h-3.5 text-zinc-700 dark:text-zinc-300" />
              ) : (
                <ArrowDown className="w-3.5 h-3.5 text-zinc-700 dark:text-zinc-300" />
              )}
              <span>Maré {inspectedPoint.state}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Minimalist Oceanographic Tide Chart Canvas */}
      <div
        data-no-ptr="true"
        className="rounded-lg overflow-hidden border border-[#dcd3c2] dark:border-zinc-800 bg-[#1e242b] select-none"
      >
        {/* Top Metadata & Legend Bar inside Chart */}
        <div className="bg-[#f0eae0] dark:bg-[#1a1c20] text-zinc-800 dark:text-zinc-200 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs border-b border-[#dcd3c2] dark:border-zinc-800">
          <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
            {day.summary.dayOfWeekFull} · {day.summary.dateFormatted}
          </span>
          <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono text-zinc-600 dark:text-zinc-400">
            <span>Alvorada: 05:14h</span>
            <span>Crepúsculo: 17:34h</span>
            <span className="hidden sm:inline-flex items-center gap-3">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#4b83a6] inline-block" />
                Enchendo
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#335c75] inline-block" />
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
            className="w-full h-[210px] sm:h-[245px] block cursor-crosshair touch-none"
          >
            {/* Subtle Nighttime & Daylight background bands */}
            <rect
              x={PAD_LEFT}
              y={0}
              width={sunriseX - PAD_LEFT}
              height={baseLineY}
              fill="#171c22"
            />
            <rect
              x={sunriseX}
              y={0}
              width={sunsetX - sunriseX}
              height={baseLineY}
              fill="#222a33"
            />
            <rect
              x={sunsetX}
              y={0}
              width={SVG_WIDTH - PAD_RIGHT - sunsetX}
              height={baseLineY}
              fill="#171c22"
            />

            {/* Sunrise & Sunset vertical hairline dividers */}
            <line
              x1={sunriseX}
              y1={0}
              x2={sunriseX}
              y2={baseLineY}
              stroke="#94a3b8"
              strokeOpacity={0.2}
              strokeWidth={1}
            />
            <line
              x1={sunsetX}
              y1={0}
              x2={sunsetX}
              y2={baseLineY}
              stroke="#94a3b8"
              strokeOpacity={0.2}
              strokeWidth={1}
            />

            {/* Sunrise & Sunset time labels */}
            <text
              x={sunriseX}
              y={18}
              textAnchor="middle"
              fill="#94a3b8"
              fontSize="10.5"
              fontFamily="monospace"
            >
              05:14h
            </text>
            <text
              x={sunsetX}
              y={18}
              textAnchor="middle"
              fill="#94a3b8"
              fontSize="10.5"
              fontFamily="monospace"
            >
              17:34h
            </text>

            {/* Horizontal reference lines for 1.0m and 2.0m */}
            {[1.0, 2.0].map((refH) => {
              const y = heightToY(refH);
              return (
                <g key={refH}>
                  <line
                    x1={PAD_LEFT}
                    y1={y}
                    x2={SVG_WIDTH - PAD_RIGHT}
                    y2={y}
                    stroke="#94a3b8"
                    strokeOpacity={0.22}
                    strokeDasharray="3 4"
                    strokeWidth={1}
                  />
                  <text
                    x={PAD_LEFT - 8}
                    y={y + 3.5}
                    textAnchor="end"
                    fill="#94a3b8"
                    fontSize="10"
                    fontFamily="monospace"
                  >
                    {refH.toFixed(1).replace('.', ',')}m
                  </text>
                </g>
              );
            })}

            {/* Two-tone Muted Oceanographic Fill: Slate-Blue for Enchendo (Rising), Deep Steel for Secando (Falling) */}
            {risingPolygons.map((poly, idx) => (
              <path
                key={`rise-${idx}`}
                d={poly}
                fill="#4b83a6"
                opacity={0.78}
              />
            ))}
            {fallingPolygons.map((poly, idx) => (
              <path
                key={`fall-${idx}`}
                d={poly}
                fill="#335c75"
                opacity={0.78}
              />
            ))}

            {/* Crisp Tide Top Curve Line */}
            <path
              d={linePath}
              fill="none"
              stroke="#cbd5e1"
              strokeWidth={2}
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
                    r={3.5}
                    fill="#f8fafc"
                    stroke="#1e242b"
                    strokeWidth={1.5}
                  />
                  <text
                    x={exX}
                    y={Math.max(30, exY - 10)}
                    textAnchor="middle"
                    fill="#e2e8f0"
                    fontSize="10.5"
                    fontWeight="600"
                    fontFamily="monospace"
                  >
                    {ex.type} {ex.height.toFixed(1).replace('.', ',')}m
                  </text>
                </g>
              );
            })}

            {/* Bottom Axis Strip with 3-hour ticks */}
            <rect
              x={0}
              y={baseLineY}
              width={SVG_WIDTH}
              height={SVG_HEIGHT - baseLineY}
              fill="#14181d"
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
                    y={baseLineY + 20}
                    textAnchor="middle"
                    fill="#94a3b8"
                    fontSize="11"
                    fontFamily="monospace"
                  >
                    {h}h
                  </text>
                </g>
              );
            })}

            {/* Interactive Precision Cursor Line, Marker & Callout Tag */}
            {(() => {
              const cx = inspectedPoint.x;
              const cy = inspectedPoint.y;
              const boxW = 92;
              const boxH = 36;
              const clampedBoxX = Math.max(
                PAD_LEFT + 4,
                Math.min(SVG_WIDTH - PAD_RIGHT - boxW - 4, cx - boxW / 2)
              );
              const boxY = Math.max(8, cy - boxH - 14);

              return (
                <g>
                  <line
                    x1={cx}
                    y1={boxY + boxH}
                    x2={cx}
                    y2={baseLineY}
                    stroke="#f8fafc"
                    strokeOpacity={0.75}
                    strokeWidth={1.25}
                    strokeDasharray="3 3"
                  />

                  <circle
                    cx={cx}
                    cy={cy}
                    r={4.5}
                    fill="#f8fafc"
                    stroke="#0f172a"
                    strokeWidth={2}
                  />

                  <rect
                    x={clampedBoxX}
                    y={boxY}
                    width={boxW}
                    height={boxH}
                    rx={5}
                    fill="#0f172a"
                    stroke="#475569"
                    strokeWidth={1}
                  />
                  <text
                    x={clampedBoxX + boxW / 2}
                    y={boxY + 14}
                    textAnchor="middle"
                    fill="#f8fafc"
                    fontSize="11"
                    fontWeight="600"
                    fontFamily="monospace"
                  >
                    {inspectedPoint.timeFormatted}
                  </text>
                  <text
                    x={clampedBoxX + boxW / 2}
                    y={boxY + 28}
                    textAnchor="middle"
                    fill="#cbd5e1"
                    fontSize="11.5"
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

        {/* High & Low Tide Summary Buttons Below the Axis */}
        <div className="bg-[#f0eae0] dark:bg-[#1a1c20] px-4 py-3 border-t border-[#dcd3c2] dark:border-zinc-800 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {extremes.map((ex, idx) => {
            const isHigh = ex.type === 'Cheia';
            const isSelectedExtreme =
              Math.abs(selectedMinute - ex.minuteOfDay) <= 15;
            return (
              <button
                key={`${ex.timeFormatted}-${idx}`}
                type="button"
                onClick={() => setSelectedMinute(ex.minuteOfDay)}
                title={`Posicionar cursor na Maré ${ex.type} (${ex.timeFormatted})`}
                className={`px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                  isSelectedExtreme
                    ? 'bg-zinc-900 text-[#faf7f2] border-zinc-900 dark:bg-zinc-200 dark:text-zinc-950 dark:border-zinc-200'
                    : 'bg-[#faf7f2] dark:bg-[#22252a] border-[#dcd3c2] dark:border-zinc-700/80 text-zinc-900 dark:text-zinc-100 hover:border-zinc-500'
                }`}
              >
                <div>
                  <div
                    className={`text-[11px] font-medium ${
                      isSelectedExtreme
                        ? 'text-zinc-300 dark:text-zinc-700'
                        : 'text-zinc-500 dark:text-zinc-400'
                    }`}
                  >
                    Maré {ex.type}
                  </div>
                  <div className="text-xs sm:text-sm font-semibold font-mono tabular-nums mt-0.5">
                    {ex.timeFormatted} ·{' '}
                    {ex.height.toFixed(1).replace('.', ',')} m
                  </div>
                </div>
                <span
                  className={`text-xs font-mono ${
                    isSelectedExtreme
                      ? 'text-zinc-200 dark:text-zinc-800'
                      : 'text-zinc-400 dark:text-zinc-500'
                  }`}
                >
                  {isHigh ? '▲' : '▼'}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
};
