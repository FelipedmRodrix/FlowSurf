import type {
  CachedForecastEnvelope,
  SpotForecastResponse,
} from '../types/surf.ts';
import {
  fetchClientDirectOverview,
  fetchClientDirectSpotForecast,
} from './clientForecastEngine.ts';

const STORAGE_PREFIX = 'flowsurf_forecast_v10_';
const OVERVIEW_STORAGE_KEY = 'flowsurf_overview_v10';
const FAVORITES_KEY = 'flowsurf_favorites_v2';
const LAST_SPOT_KEY = 'flowsurf_selected_spot_v2';

let backendApiUnavailable = false;

function shouldUseDirectBrowserEngine(): boolean {
  if (backendApiUnavailable) return true;
  if (typeof window !== 'undefined') {
    const host = window.location.hostname || '';
    if (
      host.endsWith('github.io') ||
      host.endsWith('pages.dev') ||
      host.endsWith('workers.dev') ||
      host.endsWith('netlify.app') ||
      host.endsWith('vercel.app') ||
      window.location.protocol === 'file:'
    ) {
      return true;
    }
  }
  return false;
}

// Prune any days from the past so cached data never displays yesterday as current forecast
function prunePastDays(response: SpotForecastResponse): SpotForecastResponse {
  const nowFortaleza = new Date(Date.now() - 3 * 3600 * 1000);
  const todayKey = nowFortaleza.toISOString().split('T')[0];
  const currentHour = nowFortaleza.getUTCHours();

  const validDays = response.days.filter((d) => d.dateKey >= todayKey);
  const daysToUse = validDays.length > 0 ? validDays : response.days.slice(-1);

  const firstDay = daysToUse[0];
  const currentCondition =
    firstDay.hours.find((h) => h.hour === currentHour) ||
    firstDay.hours.find((h) => h.hour >= 6) ||
    firstDay.hours[0];

  return {
    ...response,
    days: daysToUse,
    forecastDaysCount: daysToUse.length,
    currentCondition,
  };
}

export function clearForecastLocalCache(): void {
  try {
    Object.keys(localStorage).forEach((key) => {
      if (
        key.startsWith(STORAGE_PREFIX) ||
        key === OVERVIEW_STORAGE_KEY
      ) {
        localStorage.removeItem(key);
      }
    });
  } catch {
    // ignore
  }
}

export function saveForecastToLocalCache(
  spotId: string,
  data: SpotForecastResponse
): void {
  try {
    const payload = {
      data,
      cachedAt: new Date().toISOString(),
    };
    localStorage.setItem(`${STORAGE_PREFIX}${spotId}`, JSON.stringify(payload));
  } catch (err) {
    console.warn('Unable to save forecast to localStorage cache:', err);
  }
}

export function loadForecastFromLocalCache(
  spotId: string
): {data: SpotForecastResponse; cachedAt: string} | null {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${spotId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      data: SpotForecastResponse;
      cachedAt: string;
    };
    if (
      !parsed ||
      !parsed.data ||
      !Array.isArray(parsed.data.days) ||
      parsed.data.days.length === 0
    ) {
      return null;
    }
    return {
      data: prunePastDays(parsed.data),
      cachedAt: parsed.cachedAt,
    };
  } catch (err) {
    console.warn('Unable to read forecast from localStorage cache:', err);
    return null;
  }
}

export function saveOverviewToLocalCache(
  forecasts: SpotForecastResponse[]
): void {
  try {
    localStorage.setItem(
      OVERVIEW_STORAGE_KEY,
      JSON.stringify({
        forecasts,
        cachedAt: new Date().toISOString(),
      })
    );
    for (const f of forecasts) {
      saveForecastToLocalCache(f.spot.id, f);
    }
  } catch (err) {
    console.warn('Unable to save overview to local cache:', err);
  }
}

export function loadOverviewFromLocalCache(): {
  forecasts: SpotForecastResponse[];
  cachedAt: string;
} | null {
  try {
    const raw = localStorage.getItem(OVERVIEW_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      forecasts: SpotForecastResponse[];
      cachedAt: string;
    };
    if (
      !parsed ||
      !Array.isArray(parsed.forecasts) ||
      parsed.forecasts.length === 0
    ) {
      return null;
    }
    return {
      forecasts: parsed.forecasts.map(prunePastDays),
      cachedAt: parsed.cachedAt,
    };
  } catch {
    return null;
  }
}

export async function fetchSpotForecastSmart(
  spotId: string,
  options: {forceRefresh?: boolean; simulateOffline?: boolean} = {}
): Promise<CachedForecastEnvelope> {
  const {forceRefresh = false, simulateOffline = false} = options;

  // If device is offline or user activated offline simulation mode, serve from local PWA cache
  if (simulateOffline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    const local = loadForecastFromLocalCache(spotId);
    if (local) {
      return {
        data: local.data,
        cachedAt: local.cachedAt,
        isFromLocalCache: true,
        cacheReason: 'offline',
      };
    }
    throw new Error(
      'Sem conexão com a internet e nenhuma previsão armazenada em cache para esta praia.'
    );
  }

  if (!shouldUseDirectBrowserEngine()) {
    try {
      const url = `./api/forecast/${encodeURIComponent(spotId)}${
        forceRefresh ? '?refresh=true' : ''
      }`;
      const res = await fetch(url, {
        cache: forceRefresh ? 'no-store' : 'default',
      });
      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || !contentType.includes('application/json')) {
        backendApiUnavailable = true;
        throw new Error(`API indisponível (${res.status})`);
      }
      const liveData = prunePastDays((await res.json()) as SpotForecastResponse);
      saveForecastToLocalCache(spotId, liveData);

      return {
        data: liveData,
        cachedAt: liveData.fetchedAt,
        isFromLocalCache: Boolean(liveData.fromServerCache && !forceRefresh),
        cacheReason: liveData.isStaleServerCache
          ? 'fallback-cache'
          : liveData.fromServerCache && !forceRefresh
            ? 'server-cache'
            : 'live',
      };
    } catch {
      backendApiUnavailable = true;
    }
  }

  // Direct browser calculation from Open-Meteo Marine + Weather + 30d GFS APIs (works on GitHub Pages and static hosts)
  try {
    const directData = prunePastDays(
      await fetchClientDirectSpotForecast(spotId, forceRefresh)
    );
    saveForecastToLocalCache(spotId, directData);
    return {
      data: directData,
      cachedAt: directData.fetchedAt,
      isFromLocalCache: false,
      cacheReason: 'live',
    };
  } catch (directErr) {
    const local = loadForecastFromLocalCache(spotId);
    if (local) {
      return {
        data: local.data,
        cachedAt: local.cachedAt,
        isFromLocalCache: true,
        cacheReason: 'fallback-cache',
      };
    }
    throw directErr;
  }
}

export async function fetchOverviewSmart(
  options: {forceRefresh?: boolean; simulateOffline?: boolean} = {}
): Promise<{
  forecasts: SpotForecastResponse[];
  cachedAt: string;
  isFromCache: boolean;
}> {
  const {forceRefresh = false, simulateOffline = false} = options;

  if (simulateOffline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    const local = loadOverviewFromLocalCache();
    if (local) {
      return {
        forecasts: local.forecasts,
        cachedAt: local.cachedAt,
        isFromCache: true,
      };
    }
  }

  if (!shouldUseDirectBrowserEngine()) {
    try {
      const res = await fetch(
        `./api/forecasts/overview${forceRefresh ? '?refresh=true' : ''}`,
        {cache: forceRefresh ? 'no-store' : 'default'}
      );
      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || !contentType.includes('application/json')) {
        backendApiUnavailable = true;
        throw new Error(`API indisponível (${res.status})`);
      }
      const json = (await res.json()) as {
        fetchedAt: string;
        forecasts: SpotForecastResponse[];
      };
      const cleaned = json.forecasts.map(prunePastDays);
      saveOverviewToLocalCache(cleaned);
      return {
        forecasts: cleaned,
        cachedAt: json.fetchedAt,
        isFromCache: Boolean(
          cleaned.some((f) => f.fromServerCache) && !forceRefresh
        ),
      };
    } catch {
      backendApiUnavailable = true;
    }
  }

  // Static host fallback (GitHub Pages): fetch and compute all 5 Fortaleza spots directly in the browser
  try {
    const direct = await fetchClientDirectOverview(forceRefresh);
    const cleaned = direct.forecasts.map(prunePastDays);
    saveOverviewToLocalCache(cleaned);
    return {
      forecasts: cleaned,
      cachedAt: direct.fetchedAt,
      isFromCache: false,
    };
  } catch (directErr) {
    const local = loadOverviewFromLocalCache();
    if (local) {
      return {
        forecasts: local.forecasts,
        cachedAt: local.cachedAt,
        isFromCache: true,
      };
    }
    throw directErr;
  }
}

export function getFavoriteSpotIds(): string[] {
  try {
    const raw = localStorage.getItem(FAVORITES_KEY);
    if (!raw) return ['futuro', 'iracema']; // Helpful initial defaults in Fortaleza
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return ['futuro'];
    return Array.from(
      new Set(parsed.map((id: string) => (id === 'crush' ? 'portao' : id)))
    );
  } catch {
    return ['futuro'];
  }
}

export function toggleFavoriteSpotId(spotId: string): string[] {
  const current = getFavoriteSpotIds();
  const next = current.includes(spotId)
    ? current.filter((id) => id !== spotId)
    : [...current, spotId];
  try {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export function getLastSelectedSpotId(): string {
  try {
    const saved = localStorage.getItem(LAST_SPOT_KEY) || 'futuro';
    return saved === 'crush' ? 'portao' : saved;
  } catch {
    return 'futuro';
  }
}

export function setLastSelectedSpotId(spotId: string): void {
  try {
    localStorage.setItem(LAST_SPOT_KEY, spotId);
  } catch {
    // ignore
  }
}

export function formatTimestampPtBr(isoString: string): string {
  try {
    const d = new Date(isoString);
    return d.toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
    });
  } catch {
    return '--:--';
  }
}
