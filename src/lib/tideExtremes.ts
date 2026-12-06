import type {DayForecast} from '../types/surf.ts';

export interface TideExtremeEvent {
  type: 'Cheia' | 'Seca';
  minuteOfDay: number;
  timeFormatted: string; // e.g. "09:15"
  timeFormattedH: string; // e.g. "09:15h"
  height: number;
}

export function formatMinuteOfDay(min: number, withSuffix = true): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(min)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  const base = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  return withSuffix ? `${base}h` : base;
}

/**
 * Cubic Hermite (Catmull-Rom) interpolation over hourly tide values
 * so peak high/low times match TideTableChart down to the exact 5-minute resolution.
 */
export function interpolateTideAtHourFloat(
  hourFloat: number,
  extendedHeights: number[]
): number {
  const pos = hourFloat + 1;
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

export function buildExtendedTideHeights(
  day: DayForecast,
  prevDay?: DayForecast,
  nextDay?: DayForecast
): number[] {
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
}

/**
 * Detect exact Cheia (high tide) and Seca (low tide) times for a given day,
 * identical to TideTableChart so Home header and chart stay 100% synchronized.
 */
export function getDayTideExtremes(
  day: DayForecast,
  prevDay?: DayForecast,
  nextDay?: DayForecast
): TideExtremeEvent[] {
  const extendedHeights = buildExtendedTideHeights(day, prevDay, nextDay);
  const pts: {minute: number; height: number}[] = [];

  for (let m = 0; m <= 1440; m += 5) {
    pts.push({
      minute: m,
      height: interpolateTideAtHourFloat(m / 60, extendedHeights),
    });
  }

  const detectedExtremes: TideExtremeEvent[] = [];
  const windowSteps = 9; // +-45 min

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
      if (!last || curr.minute - last.minuteOfDay > 150) {
        detectedExtremes.push({
          type,
          minuteOfDay: curr.minute,
          timeFormatted: formatMinuteOfDay(curr.minute, false),
          timeFormattedH: formatMinuteOfDay(curr.minute, true),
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
          timeFormatted: formatMinuteOfDay(curr.minute, false),
          timeFormattedH: formatMinuteOfDay(curr.minute, true),
          height: Number(curr.height.toFixed(1)),
        };
      }
    }
  }

  return detectedExtremes;
}
