/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  Waves,
  Star,
  WifiOff,
  Calendar,
  Home,
  Map as MapIcon,
  ArrowRight,
  Sun,
  Moon,
  Navigation,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import {FORTALEZA_SPOTS} from './data/fortalezaSpots.ts';
import {cardinalToPtBr, formatKnots} from './engine/math.ts';
import {getDayTideExtremes} from './lib/tideExtremes.ts';
import type {
  DayForecast,
  FortalezaSpot,
  HourlyForecast,
  SpotForecastResponse,
} from './types/surf.ts';
import {
  clearForecastLocalCache,
  fetchOverviewSmart,
  fetchSpotForecastSmart,
  formatTimestampPtBr,
  getFavoriteSpotIds,
  getLastSelectedSpotId,
  setLastSelectedSpotId,
  toggleFavoriteSpotId,
} from './lib/forecastCache.ts';
import {useOnlineStatus} from './hooks/useOnlineStatus.ts';
import {usePullToRefresh} from './hooks/usePullToRefresh.ts';
import {PWAInstallButton} from './components/PWAInstallButton.tsx';
import {
  DayForecastSection,
  getConditionBadgeStyle,
} from './components/DayForecastSection.tsx';
import {HourDetailModal} from './components/HourDetailModal.tsx';
import {SwellForecastMap} from './components/SwellForecastMap.tsx';
import {TideTableChart} from './components/TideTableChart.tsx';
import {SmartSurfRankingPanel} from './components/SmartSurfRankingPanel.tsx';

type NavTab = 'inicio' | 'praias' | 'previsao' | 'mapa' | 'favoritos';
type ThemeMode = 'dark' | 'light';

const THEME_STORAGE_KEY = 'flowsurf_theme_v1';

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {
      // ignore
    }
    return 'light';
  });

  const [activeTab, setActiveTab] = useState<NavTab>('inicio');
  const [selectedSpotId, setSelectedSpotId] = useState<string>(() =>
    getLastSelectedSpotId()
  );
  const [selectedDayIndex, setSelectedDayIndex] = useState<number>(0);
  const [selectedHomeHour, setSelectedHomeHour] = useState<number>(() => {
    const nowH = new Date(Date.now() - 3 * 3600 * 1000).getUTCHours();
    return nowH >= 5 && nowH <= 18 ? nowH : 6;
  });
  const [showAllDaysStacked, setShowAllDaysStacked] = useState<boolean>(false);

  const [spotForecast, setSpotForecast] =
    useState<SpotForecastResponse | null>(null);
  const [overviewForecasts, setOverviewForecasts] = useState<
    SpotForecastResponse[]
  >([]);

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [mapRefreshSignal, setMapRefreshSignal] = useState<number>(0);

  const [lastUpdatedIso, setLastUpdatedIso] = useState<string>('');
  const [isFromCache, setIsFromCache] = useState<boolean>(false);
  const [cacheReason, setCacheReason] = useState<
    'live' | 'offline' | 'server-cache' | 'fallback-cache'
  >('live');

  const [favoriteIds, setFavoriteIds] = useState<string[]>(() =>
    getFavoriteSpotIds()
  );

  const [modalHour, setModalHour] = useState<{
    hour: HourlyForecast;
    day: DayForecast;
    spot?: FortalezaSpot;
  } | null>(null);

  const {isOnline} = useOnlineStatus();
  const isInitialPageLoadRef = useRef<boolean>(true);

  // Refs & state for horizontal drag-to-scroll and Left/Right arrow buttons on the 30-day date filter
  const dateFilterScrollRef = useRef<HTMLDivElement | null>(null);
  const isMouseDownOnDatesRef = useRef<boolean>(false);
  const hasDraggedDatesRef = useRef<boolean>(false);
  const dragStartXRef = useRef<number>(0);
  const dragStartScrollLeftRef = useRef<number>(0);
  const [isDraggingDates, setIsDraggingDates] = useState<boolean>(false);
  const [canScrollDatesLeft, setCanScrollDatesLeft] = useState<boolean>(false);
  const [canScrollDatesRight, setCanScrollDatesRight] = useState<boolean>(true);

  const updateDateScrollArrows = useCallback(() => {
    const el = dateFilterScrollRef.current;
    if (!el) return;
    setCanScrollDatesLeft(el.scrollLeft > 4);
    setCanScrollDatesRight(
      el.scrollLeft + el.clientWidth < el.scrollWidth - 4
    );
  }, []);

  const handleScrollDatesByArrow = (direction: 'left' | 'right') => {
    const el = dateFilterScrollRef.current;
    if (!el) return;
    const scrollAmount = Math.max(260, Math.round(el.clientWidth * 0.65));
    el.scrollBy({
      left: direction === 'left' ? -scrollAmount : scrollAmount,
      behavior: 'smooth',
    });
  };

  const handleDateStripMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = dateFilterScrollRef.current;
    if (!el) return;
    isMouseDownOnDatesRef.current = true;
    hasDraggedDatesRef.current = false;
    dragStartXRef.current = e.pageX - el.offsetLeft;
    dragStartScrollLeftRef.current = el.scrollLeft;
  };

  const handleDateStripMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isMouseDownOnDatesRef.current) return;
    const el = dateFilterScrollRef.current;
    if (!el) return;
    const x = e.pageX - el.offsetLeft;
    const walk = x - dragStartXRef.current;
    if (Math.abs(walk) > 6) {
      hasDraggedDatesRef.current = true;
      if (!isDraggingDates) setIsDraggingDates(true);
      e.preventDefault();
      el.scrollLeft = dragStartScrollLeftRef.current - walk * 1.25;
      updateDateScrollArrows();
    }
  };

  const handleDateStripMouseUpOrLeave = () => {
    isMouseDownOnDatesRef.current = false;
    if (isDraggingDates) {
      setIsDraggingDates(false);
    }
  };

  useEffect(() => {
    updateDateScrollArrows();
    window.addEventListener('resize', updateDateScrollArrows);
    return () => window.removeEventListener('resize', updateDateScrollArrows);
  }, [spotForecast, overviewForecasts, updateDateScrollArrows]);

  // Sync theme with <html> class and <meta name="theme-color">
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute(
        'content',
        theme === 'dark' ? '#18191c' : '#f2ede4'
      );
    }
  }, [theme]);

  const loadForecastData = useCallback(
    async (spotId: string, forceRefresh = false) => {
      setIsLoading(true);
      setErrorMessage(null);

      try {
        const [spotEnv, overviewEnv] = await Promise.all([
          fetchSpotForecastSmart(spotId, {
            forceRefresh,
            simulateOffline: !isOnline,
          }),
          fetchOverviewSmart({
            forceRefresh,
            simulateOffline: !isOnline,
          }),
        ]);

        setSpotForecast(spotEnv.data);
        setOverviewForecasts(overviewEnv.forecasts);
        setLastUpdatedIso(spotEnv.cachedAt || spotEnv.data.fetchedAt);
        setIsFromCache(!isOnline || spotEnv.isFromLocalCache);
        setCacheReason(!isOnline ? 'offline' : spotEnv.cacheReason || 'live');
      } catch (err: any) {
        setErrorMessage(
          err?.message ||
            'Não foi possível carregar os dados meteorológicos para Fortaleza.'
        );
      } finally {
        setIsLoading(false);
      }
    },
    [isOnline]
  );

  // Automatically perform a fresh update on initial page load/reload, when switching spots, or every 15 minutes
  useEffect(() => {
    const shouldForceRefresh = isInitialPageLoadRef.current;
    isInitialPageLoadRef.current = false;
    loadForecastData(selectedSpotId, shouldForceRefresh);

    const intervalId = window.setInterval(
      () => {
        if (navigator.onLine) {
          loadForecastData(selectedSpotId, true);
        }
      },
      15 * 60 * 1000
    );

    return () => window.clearInterval(intervalId);
  }, [selectedSpotId, isOnline, loadForecastData]);

  // Full real reload triggered by pulling the page down from the top (Pull-to-Refresh)
  const handlePullToRefresh = useCallback(async () => {
    if (!navigator.onLine) {
      await loadForecastData(selectedSpotId, false);
      return;
    }

    // 1. Clear local forecast storage and runtime Open-Meteo/API HTTP caches
    clearForecastLocalCache();
    setMapRefreshSignal((prev) => prev + 1);
    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(
          keys
            .filter(
              (k) =>
                k.includes('openmeteo') ||
                k.includes('api-cache') ||
                k.includes('flowsurf')
            )
            .map((k) => caches.delete(k))
        );
      }
    } catch {
      // ignore cache API errors
    }

    // 2. Check for any new PWA app version deployed on Cloudflare Pages
    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) {
          await reg.update();
          if (reg.waiting || reg.installing) {
            window.location.reload();
            return;
          }
        }
      }
    } catch {
      // ignore SW update check errors
    }

    // 3. Perform a full real page & data refresh
    const nowH = new Date(Date.now() - 3 * 3600 * 1000).getUTCHours();
    if (selectedDayIndex === 0) {
      setSelectedHomeHour(nowH >= 5 && nowH <= 18 ? nowH : 6);
    }
    await loadForecastData(selectedSpotId, true);
  }, [selectedSpotId, selectedDayIndex, loadForecastData]);

  const {pullDistance, isPulling, isRefreshing, isReadyToRefresh} =
    usePullToRefresh({
      onRefresh: handlePullToRefresh,
      enabled: !modalHour,
    });

  const handleSelectSpot = (
    spotId: string,
    navigateToForecast = false,
    preserveDay = true
  ) => {
    setSelectedSpotId(spotId);
    setLastSelectedSpotId(spotId);
    if (!preserveDay) {
      setSelectedDayIndex(0);
    }
    if (navigateToForecast) {
      setActiveTab('previsao');
      window.scrollTo({top: 0, behavior: 'smooth'});
    }
  };

  const handleToggleFavorite = (spotId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const updated = toggleFavoriteSpotId(spotId);
    setFavoriteIds(updated);
  };

  const currentSpot: FortalezaSpot =
    FORTALEZA_SPOTS.find((s) => s.id === selectedSpotId) || FORTALEZA_SPOTS[0];

  // Reference days list from overviewForecasts or spotForecast for the 30-day filter bar
  const referenceDays: DayForecast[] =
    spotForecast?.days || overviewForecasts[0]?.days || [];
  const safeDayIndex =
    selectedDayIndex < referenceDays.length ? selectedDayIndex : 0;
  const activeDay = referenceDays[safeDayIndex] || referenceDays[0];

  // Build per-beach forecast for the currently selected date (safeDayIndex)
  const spotsOnSelectedDate = FORTALEZA_SPOTS.map((spot) => {
    const f = overviewForecasts.find((item) => item.spot.id === spot.id);
    const dayObj = f?.days?.[safeDayIndex] || f?.days?.[0];
    return {
      spot,
      forecast: f,
      day: dayObj,
      summary: dayObj?.summary,
    };
  });

  // Rank beaches for the selected date from best score to lowest
  const rankedSpotsForSelectedDate = [...spotsOnSelectedDate].sort(
    (a, b) =>
      (b.summary?.score100 ?? (b.summary?.overallQualityScore || 0) * 10) -
      (a.summary?.score100 ?? (a.summary?.overallQualityScore || 0) * 10)
  );

  const bestBeachOnSelectedDate = rankedSpotsForSelectedDate[0];
  const hasRecommendedBeachOnSelectedDate = Boolean(
    bestBeachOnSelectedDate?.summary &&
      !bestBeachOnSelectedDate.summary.isLowQualityDay
  );

  const currentFortalezaHour = new Date(
    Date.now() - 3 * 3600 * 1000
  ).getUTCHours();
  const homeHourOptions = (() => {
    const base = [6, 8, 10, 12, 14, 16];
    if (
      safeDayIndex === 0 &&
      currentFortalezaHour >= 5 &&
      currentFortalezaHour <= 18 &&
      !base.includes(currentFortalezaHour)
    ) {
      return [...base, currentFortalezaHour].sort((a, b) => a - b);
    }
    return base;
  })();

  const selectedSpotEntry =
    spotsOnSelectedDate.find((item) => item.spot.id === currentSpot.id) ||
    spotsOnSelectedDate[0];
  const selectedSpotDay = selectedSpotEntry?.day || activeDay;
  const selectedSpotPrevDay =
    safeDayIndex > 0
      ? selectedSpotEntry?.forecast?.days?.[safeDayIndex - 1] ||
        referenceDays[safeDayIndex - 1]
      : undefined;
  const selectedSpotNextDay =
    safeDayIndex + 1 < referenceDays.length
      ? selectedSpotEntry?.forecast?.days?.[safeDayIndex + 1] ||
        referenceDays[safeDayIndex + 1]
      : undefined;
  const selectedDayTideExtremes = selectedSpotDay
    ? getDayTideExtremes(
        selectedSpotDay,
        selectedSpotPrevDay,
        selectedSpotNextDay
      )
    : [];
  const selectedDayCheias = selectedDayTideExtremes.filter(
    (e) => e.type === 'Cheia'
  );
  const selectedDaySecas = selectedDayTideExtremes.filter(
    (e) => e.type === 'Seca'
  );
  const selectedSpotHourData: HourlyForecast | undefined =
    selectedSpotDay?.hours.find((h) => h.hour === selectedHomeHour) ||
    selectedSpotDay?.hours.find((h) => h.hour === 6) ||
    selectedSpotDay?.hours[0];

  return (
    <div className="min-h-screen bg-[#f2ede4] dark:bg-[#18191c] text-zinc-900 dark:text-zinc-100 pb-24 md:pb-12 flex flex-col transition-colors duration-150">
      {/* Top Bar following the strict 3-zone contract */}
      <header className="sticky top-0 z-30 h-14 bg-[#f7f3eb] dark:bg-[#1e2024] border-b border-[#ded6c6] dark:border-zinc-800 px-4 sm:px-6 flex items-center justify-between gap-8">
        {/* Zone 1: Brand icon + wordmark */}
        <a
          href="#inicio"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('inicio');
          }}
          className="inline-flex items-center gap-2.5 text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-100 whitespace-nowrap shrink-0"
        >
          <img
            src="./pwa-192x192.png"
            alt="FlowSurf"
            width={28}
            height={28}
            className="w-7 h-7 rounded-lg shrink-0 shadow-xs"
          />
          <span>FlowSurf</span>
        </a>

        {/* Zone 2: 5 concise single-line text navigation links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-zinc-600 dark:text-zinc-400">
          {(
            [
              {id: 'inicio', label: 'Início'},
              {id: 'praias', label: 'Praias'},
              {id: 'previsao', label: 'Previsão'},
              {id: 'mapa', label: 'Mapa'},
              {id: 'favoritos', label: 'Favoritos'},
            ] as {id: NavTab; label: string}[]
          ).map((item) => (
            <button
              key={item.id}
              onClick={() => setActiveTab(item.id)}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                activeTab === item.id
                  ? 'text-zinc-950 dark:text-white border-zinc-900 dark:border-zinc-200 font-semibold'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white border-transparent'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center gap-2.5 shrink-0">
          <PWAInstallButton />
        </div>
      </header>

      {/* Pull-to-Refresh Indicator (expands smoothly when pulling down from top of screen) */}
      <div
        aria-live="polite"
        style={{
          height: isRefreshing ? 48 : pullDistance,
          transition: isPulling ? 'none' : 'height 220ms ease-out',
        }}
        className="overflow-hidden bg-[#ebe4d8] dark:bg-[#1b1d21] border-b border-[#ded6c6]/70 dark:border-zinc-800/70 flex items-center justify-center"
      >
        {(pullDistance > 8 || isRefreshing) && (
          <div className="flex items-center gap-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 select-none">
            <RefreshCw
              className={`w-3.5 h-3.5 transition-transform duration-150 ${
                isRefreshing
                  ? 'animate-spin text-zinc-900 dark:text-white'
                  : isReadyToRefresh
                    ? 'rotate-180 text-zinc-900 dark:text-white'
                    : 'text-zinc-500 dark:text-zinc-400'
              }`}
            />
            <span>
              {isRefreshing
                ? 'Atualizando previsão em tempo real...'
                : isReadyToRefresh
                  ? 'Solte para atualizar tudo'
                  : 'Puxe para atualizar'}
            </span>
          </div>
        )}
      </div>

      {/* Sub-header Workspace Toolbar: Cache Status, Last Update Timestamp & Single Icon Theme Toggle */}
      <div className="bg-[#ebe4d8] dark:bg-[#1b1d21] border-b border-[#ded6c6] dark:border-zinc-800 px-4 sm:px-6 py-2">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          {/* Cache & Last Updated Status */}
          <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400">
            {!isOnline || cacheReason === 'offline' ? (
              <span className="text-zinc-800 dark:text-zinc-200 font-medium">
                Modo Offline — Dados Exibidos do Cache Local
              </span>
            ) : isFromCache ? (
              <span>
                Dados em Cache Validado (30 Dias · Atualização Automática)
              </span>
            ) : (
              <span>Previsão de 30 Dias Atualizada Automaticamente</span>
            )}

            <span aria-hidden="true">·</span>

            <span className="font-mono">
              Última atualização:{' '}
              <strong className="text-zinc-900 dark:text-zinc-200 font-semibold">
                {lastUpdatedIso ? formatTimestampPtBr(lastUpdatedIso) : '--:--'}
              </strong>
            </span>
          </div>

          {/* Single Icon-Only Theme Toggle Button */}
          <div className="flex items-center gap-2">
            <button
              onClick={() =>
                setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))
              }
              className="min-h-[34px] min-w-[34px] p-1.5 rounded-lg bg-[#faf7f2] dark:bg-[#22252a] border border-[#dcd3c2] dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white hover:bg-[#e5dec9] dark:hover:bg-zinc-800 transition-colors cursor-pointer flex items-center justify-center shrink-0"
              aria-label={
                theme === 'dark'
                  ? 'Mudar para modo claro (Bege Sólido)'
                  : 'Mudar para modo escuro (Cinza Chumbo)'
              }
              title={
                theme === 'dark'
                  ? 'Mudar para modo claro (Bege Sólido)'
                  : 'Mudar para modo escuro (Cinza Chumbo)'
              }
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 text-zinc-200" />
              ) : (
                <Moon className="w-4 h-4 text-zinc-700" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Main Content Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Offline Banner Alert when offline */}
        {(!isOnline || cacheReason === 'offline') && (
          <div className="rounded-xl bg-[#faf7f2] dark:bg-[#22252a] border border-[#ded6c6] dark:border-zinc-800 p-4 flex items-start sm:items-center gap-3">
            <WifiOff className="w-4 h-4 text-zinc-600 dark:text-zinc-400 shrink-0 mt-0.5 sm:mt-0" />
            <div className="text-xs sm:text-sm text-zinc-700 dark:text-zinc-300">
              <strong className="text-zinc-900 dark:text-zinc-100">
                Você está visualizando dados em cache offline.
              </strong>{' '}
              Esta é a última previsão consultada e armazenada no dispositivo em{' '}
              <span className="font-mono font-semibold underline">
                {lastUpdatedIso ? formatTimestampPtBr(lastUpdatedIso) : '--:--'}
              </span>
              . Os dados serão atualizados automaticamente assim que a conexão
              retornar ou ao recarregar a página.
            </div>
          </div>
        )}

        {/* Error state if any */}
        {errorMessage && (
          <div className="rounded-xl bg-[#faf7f2] dark:bg-[#22252a] border border-[#ded6c6] dark:border-zinc-800 p-4 text-sm text-zinc-800 dark:text-zinc-200">
            <span>{errorMessage}</span>
          </div>
        )}

        {/* 1. SELETOR DE DATA (compacto e limpo — oculto no Mapa, que tem sua própria linha do tempo interativa) */}
        {activeTab !== 'mapa' && (
        <section
          aria-label="Selecionar data da previsão"
          className="space-y-2"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Data
            </span>
            {activeDay && (
              <span className="text-xs font-mono text-zinc-600 dark:text-zinc-400">
                <strong className="text-zinc-900 dark:text-zinc-100 font-semibold">
                  {activeDay.summary.dayOfWeekFull} ·{' '}
                  {activeDay.summary.dateFormatted}
                </strong>
              </span>
            )}
          </div>

          <div className="relative flex items-center gap-2">
            {/* Left Scroll Arrow Button */}
            <button
              type="button"
              onClick={() => handleScrollDatesByArrow('left')}
              disabled={!canScrollDatesLeft}
              aria-label="Rolar datas para a esquerda"
              title="Rolar datas para a esquerda"
              className={`min-h-[52px] min-w-[38px] rounded-lg border flex items-center justify-center transition-colors shrink-0 ${
                canScrollDatesLeft
                  ? 'bg-[#faf7f2] dark:bg-[#22252a] border-[#dcd3c2] dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 hover:bg-[#e8e1d3] dark:hover:bg-zinc-800 cursor-pointer'
                  : 'bg-[#faf7f2]/40 dark:bg-[#22252a]/40 border-[#dcd3c2]/50 dark:border-zinc-800 text-zinc-400 dark:text-zinc-600 cursor-not-allowed opacity-50'
              }`}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            {/* Draggable Horizontal Date Track */}
            <div
              ref={dateFilterScrollRef}
              data-no-ptr="true"
              onScroll={updateDateScrollArrows}
              onMouseDown={handleDateStripMouseDown}
              onMouseMove={handleDateStripMouseMove}
              onMouseUp={handleDateStripMouseUpOrLeave}
              onMouseLeave={handleDateStripMouseUpOrLeave}
              className={`flex-1 flex items-center gap-2 overflow-x-auto no-scrollbar py-1 px-0.5 select-none ${
                isDraggingDates ? 'cursor-grabbing' : 'cursor-grab'
              }`}
            >
              {referenceDays.map((d, idx) => {
                const isSelected = idx === safeDayIndex;
                const firstWordOfDay =
                  d.summary.dayOfWeekFull.split('-')[0] ||
                  d.summary.dayOfWeekShort;

                // Evaluate coastal swell power AND actual surfable condition across Fortaleza spots on day idx
                const summariesOnDay = overviewForecasts
                  .map((f) => ({
                    spotId: f.spot.id,
                    summary: f.days?.[idx]?.summary,
                  }))
                  .filter((item) => Boolean(item.summary));

                const northShoreSummaries = summariesOnDay.filter(
                  (item) => item.spotId !== 'futuro'
                );

                // Check if at least one Fortaleza beach actually has surfable conditions (Regular, Boa, or Excelente) on this day
                const surfableSummariesOnDay = summariesOnDay.filter(
                  (item) =>
                    item.summary &&
                    !item.summary.isLowQualityDay &&
                    item.summary.overallCondition !== 'Baixa Qualidade'
                );
                const hasSurfableBeachOnDay = surfableSummariesOnDay.length > 0;

                const referencePool =
                  surfableSummariesOnDay.length > 0
                    ? surfableSummariesOnDay
                    : northShoreSummaries.length > 0
                      ? northShoreSummaries
                      : summariesOnDay;

                const peakNorthEnergyKj =
                  referencePool.length > 0
                    ? Math.max(
                        ...referencePool.map(
                          (item) => item.summary?.predominantWaveEnergyKj || 0
                        )
                      )
                    : d.summary.predominantWaveEnergyKj;

                const peakNorthWaveHeight =
                  referencePool.length > 0
                    ? Math.max(
                        ...referencePool.map(
                          (item) => item.summary?.predominantWaveHeight || 0
                        )
                      )
                    : d.summary.predominantWaveHeight;

                // Classify day into the 6 requested swell power color tiers
                let swellTier: {
                  label: string;
                  dotClass: string;
                  cardClass: string;
                  selectedClass: string;
                  subTextClass: string;
                };

                if (
                  hasSurfableBeachOnDay &&
                  (peakNorthWaveHeight >= 2.0 || peakNorthEnergyKj >= 420)
                ) {
                  swellTier = {
                    label: 'Swell Épico',
                    dotClass: 'bg-purple-400',
                    cardClass:
                      'bg-purple-900/15 dark:bg-purple-950/50 border-purple-600/50 dark:border-purple-500/50 text-purple-950 dark:text-purple-100 hover:bg-purple-900/25',
                    selectedClass:
                      'bg-purple-800 dark:bg-purple-700 border-purple-950 dark:border-purple-300 text-white',
                    subTextClass: isSelected
                      ? 'text-purple-100'
                      : 'text-purple-900/80 dark:text-purple-200/80',
                  };
                } else if (
                  hasSurfableBeachOnDay &&
                  (peakNorthWaveHeight >= 1.5 || peakNorthEnergyKj >= 220)
                ) {
                  swellTier = {
                    label: 'Mar Gigante',
                    dotClass: 'bg-red-400',
                    cardClass:
                      'bg-red-900/15 dark:bg-red-950/50 border-red-600/50 dark:border-red-500/50 text-red-950 dark:text-red-100 hover:bg-red-900/25',
                    selectedClass:
                      'bg-red-700 dark:bg-red-700 border-red-950 dark:border-red-300 text-white',
                    subTextClass: isSelected
                      ? 'text-red-100'
                      : 'text-red-900/80 dark:text-red-200/80',
                  };
                } else if (
                  hasSurfableBeachOnDay &&
                  (peakNorthWaveHeight >= 1.0 || peakNorthEnergyKj >= 90)
                ) {
                  swellTier = {
                    label: 'Swell na Costa',
                    dotClass: 'bg-orange-400',
                    cardClass:
                      'bg-orange-500/20 dark:bg-orange-950/50 border-orange-500/55 dark:border-orange-500/50 text-orange-950 dark:text-orange-100 hover:bg-orange-500/30',
                    selectedClass:
                      'bg-orange-600 dark:bg-orange-600 border-orange-950 dark:border-orange-200 text-white',
                    subTextClass: isSelected
                      ? 'text-orange-100'
                      : 'text-orange-900/80 dark:text-orange-200/80',
                  };
                } else if (hasSurfableBeachOnDay) {
                  swellTier = {
                    label: 'Já Tem Onda',
                    dotClass: 'bg-amber-500 dark:bg-amber-400',
                    cardClass:
                      'bg-amber-400/25 dark:bg-amber-500/20 border-amber-500/60 dark:border-amber-400/50 text-amber-950 dark:text-amber-100 hover:bg-amber-400/35',
                    selectedClass:
                      'bg-amber-400 dark:bg-amber-400 border-zinc-900 dark:border-white text-zinc-950',
                    subTextClass: isSelected
                      ? 'text-zinc-900'
                      : 'text-amber-900/85 dark:text-amber-200/85',
                  };
                } else if (
                  peakNorthWaveHeight >= 0.4 ||
                  peakNorthEnergyKj >= 12
                ) {
                  swellTier = {
                    label: 'Fraco / Subindo',
                    dotClass: 'bg-zinc-400',
                    cardClass:
                      'bg-white dark:bg-zinc-100 border-zinc-300 dark:border-zinc-300 text-zinc-900 hover:border-zinc-500',
                    selectedClass:
                      'bg-white dark:bg-white border-zinc-950 dark:border-zinc-400 text-zinc-950 ring-1 ring-zinc-900',
                    subTextClass: 'text-zinc-600',
                  };
                } else {
                  swellTier = {
                    label: 'Mar Baixo',
                    dotClass: 'bg-sky-500',
                    cardClass:
                      'bg-sky-700/15 dark:bg-sky-950/60 border-sky-600/45 dark:border-sky-600/45 text-sky-950 dark:text-sky-100 hover:bg-sky-700/25',
                    selectedClass:
                      'bg-sky-800 dark:bg-sky-700 border-sky-950 dark:border-sky-300 text-white',
                    subTextClass: isSelected
                      ? 'text-sky-100'
                      : 'text-sky-900/80 dark:text-sky-300/80',
                  };
                }

                const chipTitle =
                  idx === 0
                    ? `Hoje · ${d.summary.dateFormatted}`
                    : idx === 1
                      ? `Amanhã · ${d.summary.dateFormatted}`
                      : `${d.summary.dateFormatted} ${firstWordOfDay}`;
                const waveMetricText = `${peakNorthWaveHeight
                  .toFixed(1)
                  .replace('.', ',')}m · ${peakNorthEnergyKj}kJ`;
                const chipSubtitle = `${swellTier.label} (${waveMetricText})`;

                return (
                  <button
                    key={d.dateKey}
                    type="button"
                    onClick={() => {
                      if (hasDraggedDatesRef.current) {
                        hasDraggedDatesRef.current = false;
                        return;
                      }
                      setSelectedDayIndex(idx);
                      setShowAllDaysStacked(false);
                      setSelectedHomeHour(
                        idx === 0 &&
                          currentFortalezaHour >= 5 &&
                          currentFortalezaHour <= 18
                          ? currentFortalezaHour
                          : 6
                      );
                    }}
                    className={`min-h-[52px] px-3.5 py-2 rounded-lg border text-left transition-colors shrink-0 flex flex-col justify-center ${
                      isDraggingDates ? 'cursor-grabbing' : 'cursor-pointer'
                    } ${
                      isSelected ? swellTier.selectedClass : swellTier.cardClass
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold whitespace-nowrap">
                        {chipTitle}
                      </span>
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${swellTier.dotClass}`}
                      />
                    </div>
                    <div
                      className={`text-[11px] font-mono whitespace-nowrap mt-0.5 ${swellTier.subTextClass}`}
                    >
                      {chipSubtitle}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Right Scroll Arrow Button */}
            <button
              type="button"
              onClick={() => handleScrollDatesByArrow('right')}
              disabled={!canScrollDatesRight}
              aria-label="Rolar datas para a direita"
              title="Rolar datas para a direita"
              className={`min-h-[52px] min-w-[38px] rounded-lg border flex items-center justify-center transition-colors shrink-0 ${
                canScrollDatesRight
                  ? 'bg-[#faf7f2] dark:bg-[#22252a] border-[#dcd3c2] dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 hover:bg-[#e8e1d3] dark:hover:bg-zinc-800 cursor-pointer'
                  : 'bg-[#faf7f2]/40 dark:bg-[#22252a]/40 border-[#dcd3c2]/50 dark:border-zinc-800 text-zinc-400 dark:text-zinc-600 cursor-not-allowed opacity-50'
              }`}
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </section>
        )}

        {/* TAB 1: INÍCIO — Minimalista e direto: Data (acima) -> Pico -> Condições do Pico -> Tábua da Maré */}
        {activeTab === 'inicio' && (
          <div className="space-y-5">
            {/* 2. SELETOR DE PICO */}
            <section aria-label="Selecionar pico de surf" className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  Pico
                </span>
                <span className="text-xs text-zinc-500 dark:text-zinc-400">
                  {hasRecommendedBeachOnSelectedDate && bestBeachOnSelectedDate
                    ? `Melhor opção no dia: ${bestBeachOnSelectedDate.spot.shortName} (${bestBeachOnSelectedDate.summary?.score100 ?? '--'}/100)`
                    : 'Sem condição ideal no dia'}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                {spotsOnSelectedDate.map(({spot, summary}) => {
                  const isSelected = spot.id === currentSpot.id;
                  const score =
                    summary?.score100 ??
                    (summary ? Math.round(summary.overallQualityScore * 10) : null);
                  const isBest =
                    hasRecommendedBeachOnSelectedDate &&
                    bestBeachOnSelectedDate?.spot.id === spot.id;

                  return (
                    <button
                      key={spot.id}
                      type="button"
                      onClick={() => handleSelectSpot(spot.id, false, true)}
                      className={`min-h-[48px] px-3 py-2 rounded-xl border text-left transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                        isSelected
                          ? 'bg-zinc-900 text-[#faf7f2] border-zinc-900 dark:bg-zinc-100 dark:text-zinc-950 dark:border-zinc-100'
                          : 'bg-[#faf7f2] dark:bg-[#22252a] border-[#ded6c6] dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 hover:bg-[#ebe4d8] dark:hover:bg-zinc-800'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-semibold truncate">
                          {spot.shortName}
                        </div>
                        {isBest && (
                          <div
                            className={`text-[10px] font-mono ${
                              isSelected
                                ? 'text-zinc-300 dark:text-zinc-600'
                                : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            Melhor do dia
                          </div>
                        )}
                      </div>
                      <span
                        className={`text-xs font-mono font-semibold tabular-nums shrink-0 ${
                          isSelected
                            ? 'text-zinc-200 dark:text-zinc-700'
                            : 'text-zinc-500 dark:text-zinc-400'
                        }`}
                      >
                        {score !== null ? `${score}` : '--'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* 3. CONDIÇÕES DO PICO SELECIONADO */}
            <section
              aria-label={`Condições de surf em ${currentSpot.name}`}
              className="rounded-xl bg-[#faf7f2] dark:bg-[#22252a] border border-[#ded6c6] dark:border-zinc-800 p-5 sm:p-6 space-y-5"
            >
              {isLoading && !selectedSpotDay ? (
                <div className="py-10 text-center text-sm text-zinc-600 dark:text-zinc-400">
                  Carregando condições de {currentSpot.name}...
                </div>
              ) : selectedSpotDay && selectedSpotHourData ? (
                <>
                  {/* Cabeçalho limpo: Nome do Pico + Condição + Nota + Favorito */}
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h1 className="text-xl sm:text-2xl font-semibold text-zinc-900 dark:text-zinc-100 tracking-tight">
                          {currentSpot.name}
                        </h1>
                        <span
                          className={`text-xs font-medium px-2.5 py-0.5 rounded-md border ${getConditionBadgeStyle(
                            selectedSpotHourData.condition
                          )}`}
                        >
                          {selectedSpotHourData.condition}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => handleToggleFavorite(currentSpot.id, e)}
                          className="p-1 rounded-md text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer"
                          title="Favoritar pico"
                          aria-label="Favoritar pico"
                        >
                          <Star
                            className={`w-4 h-4 ${
                              favoriteIds.includes(currentSpot.id)
                                ? 'fill-zinc-900 text-zinc-900 dark:fill-zinc-100 dark:text-zinc-100'
                                : 'text-zinc-400'
                            }`}
                          />
                        </button>
                      </div>
                      <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed max-w-2xl">
                        {selectedSpotHourData.analysis?.justification
                          .summaryText || selectedSpotDay.summary.spotFitDiagnosis}
                      </p>
                    </div>

                    {/* Nota 0–100 + Horários de Maré Cheia e Maré Seca no Dia */}
                    <div className="flex items-stretch gap-2.5 w-full lg:w-auto shrink-0">
                      <div className="rounded-lg bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 px-3.5 py-2 text-center shrink-0 flex flex-col justify-center">
                        <div className="text-[10px] font-mono uppercase text-zinc-500 dark:text-zinc-400">
                          Nota ({selectedSpotHourData.timeLabel})
                        </div>
                        <div className="text-2xl font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 leading-tight mt-0.5">
                          {selectedSpotHourData.score100 ??
                            Math.round(selectedSpotHourData.qualityScore * 10)}
                          <span className="text-xs font-normal text-zinc-500 dark:text-zinc-400">
                            /100
                          </span>
                        </div>
                      </div>

                      {selectedDayTideExtremes.length > 0 && (
                        <div className="flex-1 lg:flex-initial rounded-lg bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 px-3 py-2 flex flex-col justify-center gap-1 min-w-0">
                          <div className="text-[10px] font-mono uppercase text-zinc-500 dark:text-zinc-400">
                            Extremos da Maré
                          </div>
                          {selectedDayCheias.length > 0 && (
                            <div className="flex items-center gap-1.5 text-xs font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                              <ArrowUp className="w-3 h-3 text-sky-600 dark:text-sky-400 shrink-0" />
                              <span className="font-sans text-[11px] text-zinc-500 dark:text-zinc-400 shrink-0">
                                Cheia
                              </span>
                              <span className="font-semibold truncate">
                                {selectedDayCheias
                                  .map(
                                    (c) =>
                                      `${c.timeFormatted} (${c.height.toFixed(1).replace('.', ',')}m)`
                                  )
                                  .join(' · ')}
                              </span>
                            </div>
                          )}
                          {selectedDaySecas.length > 0 && (
                            <div className="flex items-center gap-1.5 text-xs font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                              <ArrowDown className="w-3 h-3 text-amber-600 dark:text-amber-400 shrink-0" />
                              <span className="font-sans text-[11px] text-zinc-500 dark:text-zinc-400 shrink-0">
                                Seca
                              </span>
                              <span className="font-semibold truncate">
                                {selectedDaySecas
                                  .map(
                                    (s) =>
                                      `${s.timeFormatted} (${s.height.toFixed(1).replace('.', ',')}m)`
                                  )
                                  .join(' · ')}
                              </span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Seletor compacto de horário */}
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    {homeHourOptions.map((hr) => {
                      const isSel = hr === selectedSpotHourData.hour;
                      const isNow =
                        safeDayIndex === 0 && hr === currentFortalezaHour;
                      return (
                        <button
                          key={hr}
                          type="button"
                          onClick={() => setSelectedHomeHour(hr)}
                          className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-mono border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                            isSel
                              ? 'bg-zinc-900 text-[#faf7f2] border-zinc-900 dark:bg-zinc-100 dark:text-zinc-950 dark:border-zinc-100 font-semibold'
                              : 'bg-[#f2ede4] dark:bg-[#1a1c20] border-[#dcd3c2] dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-[#e8e1d3] dark:hover:bg-zinc-800'
                          }`}
                        >
                          {isNow
                            ? `Agora (${String(hr).padStart(2, '0')}h)`
                            : `${String(hr).padStart(2, '0')}:00`}
                        </button>
                      );
                    })}
                  </div>

                  {/* 4 Informações Essenciais para o Surfista */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
                    {/* 1. Potência das Ondas */}
                    <div className="rounded-lg bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 p-3.5">
                      <div className="text-xs text-zinc-500 dark:text-zinc-400">
                        Potência das Ondas
                      </div>
                      <div className="text-base font-semibold text-zinc-900 dark:text-zinc-100 mt-1">
                        {selectedSpotHourData.wavePowerLabel.replace(
                          'Potência ',
                          ''
                        )}{' '}
                        <span className="font-mono text-sm font-normal text-zinc-600 dark:text-zinc-400">
                          ({selectedSpotHourData.waveHeight
                            .toFixed(1)
                            .replace('.', ',')}
                          m)
                        </span>
                      </div>
                      <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                        <span className="font-mono">
                          {selectedSpotHourData.waveEnergyKj} kJ
                        </span>{' '}
                        · {selectedSpotHourData.swellPeriod.toFixed(0)}s ·{' '}
                        {selectedSpotHourData.analysis?.swell.seaState ===
                        'Limpo'
                          ? 'Mar limpo'
                          : selectedSpotHourData.analysis?.swell.seaState ===
                              'Levemente Mexido'
                            ? 'Pouco mexido'
                            : 'Mar mexido'}
                      </div>
                    </div>

                    {/* 2. Vento (Tipo + Potência em nós) */}
                    <div className="rounded-lg bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 p-3.5">
                      <div className="text-xs text-zinc-500 dark:text-zinc-400">
                        Vento
                      </div>
                      <div className="text-base font-semibold text-zinc-900 dark:text-zinc-100 mt-1">
                        {selectedSpotHourData.windType.startsWith('Maral')
                          ? 'Maral'
                          : selectedSpotHourData.windType}
                      </div>
                      <div className="text-xs font-mono text-zinc-700 dark:text-zinc-300 mt-0.5">
                        <span className="font-sans">
                          {selectedSpotHourData.windStrength.replace(
                            'Vento ',
                            ''
                          )}
                        </span>{' '}
                        · {formatKnots(selectedSpotHourData.windSpeed)}
                      </div>
                      <div className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400 mt-0.5">
                        Rajadas {formatKnots(selectedSpotHourData.windGusts)}
                      </div>
                    </div>

                    {/* 3. Lado do Swell */}
                    <div className="rounded-lg bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 p-3.5">
                      <div className="text-xs text-zinc-500 dark:text-zinc-400">
                        Lado do Swell
                      </div>
                      <div className="text-base font-semibold text-zinc-900 dark:text-zinc-100 mt-1 flex items-center gap-1.5">
                        <span className="truncate">
                          {cardinalToPtBr(
                            selectedSpotHourData.swellDirectionCardinal
                          )}
                        </span>
                        <Navigation
                          className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 shrink-0"
                          style={{
                            transform: `rotate(${
                              selectedSpotHourData.swellDirectionDeg + 180
                            }deg)`,
                          }}
                        />
                      </div>
                      <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                        {selectedSpotHourData.analysis?.swell.isShadowedByCoast
                          ? 'Não entra bem neste pico'
                          : selectedSpotHourData.analysis?.swell
                                .directionClass === 'Favorável'
                            ? 'Entra bem neste pico'
                            : selectedSpotHourData.analysis?.swell
                                  .directionClass === 'Parcialmente Favorável'
                              ? 'Entra parcial neste pico'
                              : 'Direção pouco favorável'}
                      </div>
                    </div>

                    {/* 4. Maré e Melhor Horário */}
                    <div className="rounded-lg bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 p-3.5">
                      <div className="text-xs text-zinc-500 dark:text-zinc-400">
                        Maré
                      </div>
                      <div className="text-base font-semibold text-zinc-900 dark:text-zinc-100 font-mono tabular-nums mt-1">
                        {selectedSpotHourData.tideHeight
                          .toFixed(1)
                          .replace('.', ',')}
                        m ·{' '}
                        <span className="font-sans">
                          {selectedSpotHourData.analysis?.tide.trendClass ||
                            selectedSpotHourData.tideState}
                        </span>
                      </div>
                      <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                        {selectedSpotHourData.analysis?.tide.compatibility ===
                        'Ideal'
                          ? 'Boa pro pico'
                          : selectedSpotHourData.analysis?.tide
                                .compatibility === 'Aceitável'
                            ? 'Razoável'
                            : 'Fora do ideal'}{' '}
                        · Melhor {selectedSpotDay.summary.bestTimeWindow}
                      </div>
                    </div>
                  </div>

                  {/* Link discreto para análise detalhada na aba Previsão */}
                  <div className="flex justify-end pt-2 border-t border-[#ded6c6] dark:border-zinc-800 text-xs">
                    <button
                      type="button"
                      onClick={() => handleSelectSpot(currentSpot.id, true, true)}
                      className="font-medium text-zinc-900 dark:text-zinc-100 hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>Ver previsão completa</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </>
              ) : null}
            </section>

            {/* 4. GRÁFICO TÁBUA DA MARÉ */}
            {selectedSpotDay && (
              <TideTableChart
                day={selectedSpotDay}
                prevDay={selectedSpotPrevDay}
                nextDay={selectedSpotNextDay}
              />
            )}
          </div>
        )}

        {/* TAB 2: PRAIAS */}
        {activeTab === 'praias' && (
          <div className="space-y-5">
            <div>
              <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-100 tracking-tight">
                Parâmetros de Maré, Vento e Swell por Praia — Fortaleza/CE
              </h1>
              <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400">
                Comportamento batimétrico e condições ideais de cada pico na
                maré cheia, seca, enchendo ou secando
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {FORTALEZA_SPOTS.map((spot) => {
                const isFav = favoriteIds.includes(spot.id);
                const f = overviewForecasts.find(
                  (item) => item.spot.id === spot.id
                );
                const selectedDaySummary =
                  f?.days?.[safeDayIndex]?.summary || f?.days?.[0]?.summary;

                return (
                  <div
                    key={spot.id}
                    className="rounded-xl bg-[#faf7f2] dark:bg-[#22252a] border border-[#ded6c6] dark:border-zinc-800 overflow-hidden flex flex-col justify-between"
                  >
                    <div>
                      <div className="relative h-44">
                        <img
                          src={spot.imageUrl}
                          alt={spot.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent" />

                        <div className="absolute top-3 left-3.5 right-3.5 flex items-center justify-between">
                          <span className="px-2.5 py-1 rounded-md bg-zinc-950/80 text-xs font-mono text-zinc-200 border border-zinc-700">
                            {spot.neighborhood} · Fortaleza/CE
                          </span>

                          <button
                            onClick={(e) => handleToggleFavorite(spot.id, e)}
                            className="min-h-[36px] min-w-[36px] rounded-lg bg-zinc-950/80 border border-zinc-700 flex items-center justify-center text-white cursor-pointer"
                            aria-label="Favoritar praia"
                          >
                            <Star
                              className={`w-4 h-4 ${
                                isFav
                                  ? 'fill-zinc-100 text-zinc-100'
                                  : 'text-zinc-400'
                              }`}
                            />
                          </button>
                        </div>

                        <div className="absolute bottom-3 left-4 right-4 flex items-end justify-between">
                          <h2 className="text-xl font-semibold text-white">
                            {spot.name}
                          </h2>

                          {selectedDaySummary && (
                            <span className="text-xs font-medium px-2.5 py-1 rounded-md border bg-zinc-950/85 text-zinc-100 border-zinc-700">
                              {selectedDaySummary.dateFormatted}:{' '}
                              {selectedDaySummary.overallCondition}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="p-5 space-y-4">
                        <div className="rounded-lg bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 p-3.5 text-xs text-zinc-700 dark:text-zinc-300">
                          <strong className="text-zinc-900 dark:text-zinc-100">
                            Regra Principal do Pico:
                          </strong>{' '}
                          {spot.fitRuleSummary}
                        </div>

                        <p className="text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed">
                          {spot.description}
                        </p>

                        <div className="grid grid-cols-2 gap-3 text-xs bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 rounded-lg p-3.5">
                          <div>
                            <span className="text-zinc-500 dark:text-zinc-400 block">
                              Maré Ideal
                            </span>
                            <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                              {spot.idealTide}
                            </span>
                          </div>
                          <div>
                            <span className="text-zinc-500 dark:text-zinc-400 block">
                              Regra de Vento
                            </span>
                            <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                              {spot.idealWindRule}
                            </span>
                          </div>
                          <div>
                            <span className="text-zinc-500 dark:text-zinc-400 block">
                              Direção Ideal do Swell
                            </span>
                            <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                              {spot.idealSwellDirections.join(' · ')}
                            </span>
                          </div>
                          <div>
                            <span className="text-zinc-500 dark:text-zinc-400 block">
                              Tipo de Fundo
                            </span>
                            <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                              {spot.bottomType}
                            </span>
                          </div>
                        </div>

                        <div className="space-y-1.5 text-xs">
                          <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                            Comportamento Local:
                          </div>
                          <ul className="space-y-1 text-zinc-600 dark:text-zinc-400 list-disc list-inside">
                            {spot.localTips.map((tip, i) => (
                              <li key={i}>{tip}</li>
                            ))}
                          </ul>
                        </div>

                        <div className="text-xs text-zinc-600 dark:text-zinc-400 bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 rounded-lg p-3">
                          <strong className="text-zinc-900 dark:text-zinc-200">
                            Atenção:
                          </strong>{' '}
                          {spot.hazards.join(' · ')}
                        </div>
                      </div>
                    </div>

                    <div className="px-5 pb-5 pt-2 flex items-center justify-between gap-3">
                      {selectedDaySummary && (
                        <div className="text-xs text-zinc-500 dark:text-zinc-400">
                          Melhor janela ({selectedDaySummary.dateFormatted}):{' '}
                          <strong className="text-zinc-900 dark:text-zinc-100 font-mono">
                            {selectedDaySummary.bestTimeWindow}
                          </strong>
                        </div>
                      )}
                      <button
                        onClick={() => handleSelectSpot(spot.id, true, true)}
                        className="min-h-[40px] px-4 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-[#faf7f2] dark:bg-zinc-200 dark:hover:bg-white dark:text-zinc-950 font-medium text-xs flex items-center gap-2 transition-colors cursor-pointer ml-auto"
                      >
                        <span>Ver Previsão Horária</span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 3: PREVISÃO */}
        {activeTab === 'previsao' && (
          <div className="space-y-6">
            {overviewForecasts.length > 0 && (
              <SmartSurfRankingPanel
                spots={FORTALEZA_SPOTS}
                overviewForecasts={overviewForecasts}
                selectedDayIndex={safeDayIndex}
                selectedSpotId={selectedSpotId}
                onSelectSpot={(id) => handleSelectSpot(id, false, true)}
              />
            )}

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400 font-mono">
                  {currentSpot.neighborhood} · Fortaleza/CE ·{' '}
                  {currentSpot.fitRuleSummary}
                </div>
                <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-100 tracking-tight">
                  Previsão Detalhada — {currentSpot.name}
                </h1>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Beach Switcher inside Previsão Tab */}
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  {FORTALEZA_SPOTS.map((spot) => (
                    <button
                      key={spot.id}
                      onClick={() => handleSelectSpot(spot.id, false, true)}
                      className={`min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                        spot.id === currentSpot.id
                          ? 'bg-zinc-900 text-[#faf7f2] border-zinc-900 dark:bg-zinc-200 dark:text-zinc-950 dark:border-zinc-200 font-semibold'
                          : 'bg-[#faf7f2] dark:bg-[#22252a] border-[#dcd3c2] dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
                      }`}
                    >
                      {spot.shortName}
                    </button>
                  ))}
                </div>

                <div className="flex items-center p-1 rounded-lg bg-[#ebe4d8] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800">
                  <button
                    onClick={() => setShowAllDaysStacked(false)}
                    className={`min-h-[32px] px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      !showAllDaysStacked
                        ? 'bg-zinc-900 text-[#faf7f2] dark:bg-zinc-200 dark:text-zinc-950 font-semibold'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
                    }`}
                  >
                    Dia Selecionado
                  </button>
                  <button
                    onClick={() => setShowAllDaysStacked(true)}
                    className={`min-h-[32px] px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      showAllDaysStacked
                        ? 'bg-zinc-900 text-[#faf7f2] dark:bg-zinc-200 dark:text-zinc-950 font-semibold'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
                    }`}
                  >
                    Todos os {referenceDays.length || 30} Dias
                  </button>
                </div>
              </div>
            </div>

            {/* Render either Selected Day or All Days Stacked */}
            {isLoading && !spotForecast ? (
              <div className="rounded-xl bg-[#faf7f2] dark:bg-[#22252a] border border-[#ded6c6] dark:border-zinc-800 p-12 text-center text-sm text-zinc-600 dark:text-zinc-400">
                Consultando modelos marítimos para {currentSpot.name}...
              </div>
            ) : showAllDaysStacked ? (
              <div className="space-y-6">
                {(spotForecast?.days || referenceDays).map((day, idx) => (
                  <DayForecastSection
                    key={day.dateKey}
                    day={day}
                    spot={currentSpot}
                    showChart={idx < 3}
                    onSelectHour={(hour, d) =>
                      setModalHour({hour, day: d, spot: currentSpot})
                    }
                  />
                ))}
              </div>
            ) : activeDay ? (
              <DayForecastSection
                day={
                  overviewForecasts.find((f) => f.spot.id === currentSpot.id)
                    ?.days?.[safeDayIndex] || activeDay
                }
                spot={currentSpot}
                onSelectHour={(hour, d) =>
                  setModalHour({hour, day: d, spot: currentSpot})
                }
              />
            ) : null}
          </div>
        )}

        {/* TAB 4: MAPA */}
        {activeTab === 'mapa' && (
          <SwellForecastMap
            days={
              overviewForecasts.find((f) => f.spot.id === 'futuro')?.days ||
              referenceDays
            }
            selectedSpotDays={
              overviewForecasts.find((f) => f.spot.id === currentSpot.id)
                ?.days ||
              spotForecast?.days ||
              referenceDays
            }
            selectedSpotName={currentSpot.shortName}
            selectedDayIndex={safeDayIndex}
            onSelectDayIndex={(idx) => setSelectedDayIndex(idx)}
            theme={theme}
            refreshSignal={mapRefreshSignal}
          />
        )}

        {/* TAB 5: FAVORITOS */}
        {activeTab === 'favoritos' && (
          <div className="space-y-5">
            <div>
              <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-100 tracking-tight">
                Picos Favoritos em Fortaleza
              </h1>
              <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400">
                Resumo das suas praias favoritas para a data selecionada acima (
                {activeDay?.summary.dayOfWeekFull} ·{' '}
                {activeDay?.summary.dateFormatted})
              </p>
            </div>

            {favoriteIds.length === 0 ? (
              <div className="rounded-xl bg-[#faf7f2] dark:bg-[#22252a] border border-[#ded6c6] dark:border-zinc-800 p-8 text-center space-y-4">
                <div className="space-y-1">
                  <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                    Nenhuma praia selecionada nos favoritos
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-md mx-auto">
                    Marque a estrela em qualquer uma das praias de Fortaleza
                    (Leste-Oeste, Iracema, Portão, Barra do Ceará, Icaraí ou
                    Praia do Futuro) para acompanhar rapidamente.
                  </p>
                </div>
                <button
                  onClick={() => setActiveTab('inicio')}
                  className="min-h-[40px] px-5 py-2 rounded-lg bg-zinc-900 text-[#faf7f2] dark:bg-zinc-200 dark:text-zinc-950 font-medium text-xs cursor-pointer"
                >
                  Ver Resumo das Praias
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {FORTALEZA_SPOTS.filter((s) => favoriteIds.includes(s.id)).map(
                  (spot) => {
                    const f = overviewForecasts.find(
                      (item) => item.spot.id === spot.id
                    );
                    const daySum =
                      f?.days?.[safeDayIndex]?.summary ||
                      f?.days?.[0]?.summary;

                    return (
                      <div
                        key={spot.id}
                        className="rounded-xl bg-[#faf7f2] dark:bg-[#22252a] border border-[#ded6c6] dark:border-zinc-800 p-5 flex flex-col justify-between gap-4"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <div className="text-xs text-zinc-500 dark:text-zinc-400 font-mono">
                              {spot.neighborhood} · Fortaleza/CE
                            </div>
                            <h2 className="text-xl font-semibold text-zinc-900 dark:text-zinc-100 mt-0.5">
                              {spot.name}
                            </h2>
                            <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                              {spot.fitRuleSummary}
                            </div>
                          </div>

                          <button
                            onClick={(e) => handleToggleFavorite(spot.id, e)}
                            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 text-xs text-zinc-800 dark:text-zinc-200 font-medium flex items-center gap-1.5 cursor-pointer"
                          >
                            <Star className="w-3.5 h-3.5 fill-zinc-900 text-zinc-900 dark:fill-zinc-100 dark:text-zinc-100" />
                            <span>Favorito</span>
                          </button>
                        </div>

                        {daySum && (
                          <div className="rounded-lg bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 p-4 space-y-3">
                            <div className="flex items-center justify-between">
                              <span className="text-xs text-zinc-600 dark:text-zinc-300 font-medium">
                                {daySum.dayOfWeekFull} ({daySum.dateFormatted})
                              </span>
                              <span
                                className={`text-xs font-medium px-2.5 py-0.5 rounded-md border ${getConditionBadgeStyle(
                                  daySum.overallCondition
                                )}`}
                              >
                                {daySum.overallCondition}
                              </span>
                            </div>

                            <div className="grid grid-cols-2 gap-2 text-xs font-mono">
                              <div>
                                <span className="text-zinc-500 dark:text-zinc-400 font-sans block">
                                  Melhores Horários
                                </span>
                                <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                                  {daySum.sessionWindows
                                    .map((w) => w.timeRangeLabel)
                                    .join(' e ')}
                                </span>
                              </div>
                              <div>
                                <span className="text-zinc-500 dark:text-zinc-400 font-sans block">
                                  Potência & Swell
                                </span>
                                <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                                  {daySum.predominantWaveEnergyKj} kJ ·{' '}
                                  {daySum.predominantSwellDirection} (
                                  {daySum.predominantPeriod}s)
                                </span>
                              </div>
                            </div>

                            <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                              {daySum.spotFitDiagnosis}
                            </p>
                          </div>
                        )}

                        <button
                          onClick={() => handleSelectSpot(spot.id, true, true)}
                          className="w-full min-h-[40px] rounded-lg bg-zinc-900 hover:bg-zinc-800 text-[#faf7f2] dark:bg-zinc-200 dark:hover:bg-white dark:text-zinc-950 font-medium text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
                        >
                          <span>Abrir Previsão Horária de {spot.name}</span>
                          <ArrowRight className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  }
                )}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 border-t border-[#ded6c6] dark:border-zinc-800 text-xs text-zinc-500 dark:text-zinc-400 flex flex-col sm:flex-row items-center justify-between gap-3">
        <div>
          FlowSurf Web + PWA · Previsão de 30 Dias para Fortaleza/CE
          (Leste-Oeste, Iracema, Portão, Barra do Ceará, Icaraí e Praia do Futuro)
        </div>
        <div className="font-mono">
          Atualização Automática ao Recarregar · Modo Offline Ativo
        </div>
      </footer>

      {/* Mobile Fixed Bottom Navigation Bar */}
      <nav
        aria-label="Navegação principal mobile"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-[#f7f3eb] dark:bg-[#1e2024] border-t border-[#ded6c6] dark:border-zinc-800 grid grid-cols-5 items-center px-2"
      >
        {(
          [
            {id: 'inicio', label: 'Início', icon: Home},
            {id: 'praias', label: 'Praias', icon: Waves},
            {id: 'previsao', label: 'Previsão', icon: Calendar},
            {id: 'mapa', label: 'Mapa', icon: MapIcon},
            {id: 'favoritos', label: 'Favoritos', icon: Star},
          ] as {
            id: NavTab;
            label: string;
            icon: React.FC<{className?: string}>;
          }[]
        ).map(({id, label, icon: Icon}) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              onClick={() => {
                setActiveTab(id);
                window.scrollTo({top: 0, behavior: 'smooth'});
              }}
              className={`min-h-[48px] flex flex-col items-center justify-center rounded-lg transition-colors cursor-pointer ${
                isActive
                  ? 'text-zinc-950 dark:text-white font-semibold'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] tracking-tight mt-1 whitespace-nowrap">
                {label}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Hourly Detailed Oceanographic Modal */}
      {modalHour && (
        <HourDetailModal
          hour={modalHour.hour}
          spot={modalHour.spot || currentSpot}
          dayFormatted={modalHour.day.summary.dateFormatted}
          dayOfWeekFull={modalHour.day.summary.dayOfWeekFull}
          onClose={() => setModalHour(null)}
        />
      )}
    </div>
  );
}
