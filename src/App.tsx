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
} from 'lucide-react';
import {FORTALEZA_SPOTS} from './data/fortalezaSpots.ts';
import type {
  DayForecast,
  FortalezaSpot,
  HourlyForecast,
  SpotForecastResponse,
} from './types/surf.ts';
import {
  fetchOverviewSmart,
  fetchSpotForecastSmart,
  formatTimestampPtBr,
  getFavoriteSpotIds,
  getLastSelectedSpotId,
  setLastSelectedSpotId,
  toggleFavoriteSpotId,
} from './lib/forecastCache.ts';
import {useOnlineStatus} from './hooks/useOnlineStatus.ts';
import {PWAInstallButton} from './components/PWAInstallButton.tsx';
import {
  DayForecastSection,
  getConditionBadgeStyle,
} from './components/DayForecastSection.tsx';
import {HourDetailModal} from './components/HourDetailModal.tsx';
import {FortalezaCoastMap} from './components/FortalezaCoastMap.tsx';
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
  const [showAllDaysStacked, setShowAllDaysStacked] = useState<boolean>(false);

  const [spotForecast, setSpotForecast] =
    useState<SpotForecastResponse | null>(null);
  const [overviewForecasts, setOverviewForecasts] = useState<
    SpotForecastResponse[]
  >([]);

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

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
  const detailedSectionRef = useRef<HTMLDivElement | null>(null);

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

  // Rank beaches for the selected date from best quality score to lowest
  const rankedSpotsForSelectedDate = [...spotsOnSelectedDate].sort(
    (a, b) =>
      (b.summary?.overallQualityScore || 0) -
      (a.summary?.overallQualityScore || 0)
  );

  const bestBeachOnSelectedDate = rankedSpotsForSelectedDate[0];
  const allBeachesLowQualityOnSelectedDate =
    rankedSpotsForSelectedDate.length > 0 &&
    rankedSpotsForSelectedDate.every(
      (item) => !item.summary || item.summary.isLowQualityDay
    );

  const goodBeachesOnSelectedDate = rankedSpotsForSelectedDate.filter(
    (item) => item.summary && !item.summary.isLowQualityDay
  );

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

        {/* 30-DAY DATE FILTER STRIP with Coastal Swell Power Colors, Drag-to-Scroll and Left/Right Arrow Buttons */}
        <section
          aria-label="Filtro por data para os próximos 30 dias colorido pela potência do swell na costa"
          className="space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Radar de Swell na Costa — Próximos {referenceDays.length || 30}{' '}
              Dias (Arraste para o lado ou use as setas)
            </div>
            {activeDay && (
              <span className="text-xs font-mono text-zinc-600 dark:text-zinc-400">
                Exibindo:{' '}
                <strong className="text-zinc-900 dark:text-zinc-100 font-semibold">
                  {activeDay.summary.dayOfWeekFull} (
                  {activeDay.summary.dateFormatted})
                </strong>
              </span>
            )}
          </div>

          {/* Minimalist Unboxed 6-Color Coastal Swell Power Legend */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-zinc-600 dark:text-zinc-400">
            <span className="font-medium text-zinc-500 dark:text-zinc-400">
              Potência na costa:
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-sky-600 dark:bg-sky-500 shrink-0" />
              <span>Azul: Mar Baixo</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-white border border-zinc-400 shrink-0" />
              <span>Branca: Fraco / Subindo</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" />
              <span>Amarelo: Já Tem Onda</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-orange-500 shrink-0" />
              <span>Laranja: Swell na Costa</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-red-600 shrink-0" />
              <span>Vermelho: Mar Gigante</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-purple-600 shrink-0" />
              <span>Roxo: Swell Épico</span>
            </span>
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
                  (peakNorthWaveHeight >= 2.0 || peakNorthEnergyKj >= 260)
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
                  (peakNorthWaveHeight >= 1.5 || peakNorthEnergyKj >= 145)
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
                  (peakNorthWaveHeight >= 1.0 || peakNorthEnergyKj >= 65)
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
                    ? 'Hoje'
                    : idx === 1
                      ? 'Amanhã'
                      : `${d.summary.dateFormatted} ${firstWordOfDay}`;
                const waveMetricText = `${peakNorthWaveHeight
                  .toFixed(1)
                  .replace('.', ',')}m · ${peakNorthEnergyKj}kJ`;
                const chipSubtitle =
                  idx === 0 || idx === 1
                    ? `${d.summary.dateFormatted} · ${swellTier.label}`
                    : `${swellTier.label} (${waveMetricText})`;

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

        {/* TAB 1: INÍCIO — Clear Daily Surf Summary + Smart Hourly Ranking Engine + Each Beach */}
        {activeTab === 'inicio' && (
          <div className="space-y-6">
            {/* 0. MOTOR INTELIGENTE: MELHOR PICO DO MOMENTO & RANKING HORÁRIO AUTOMÁTICO */}
            {overviewForecasts.length > 0 && (
              <SmartSurfRankingPanel
                spots={FORTALEZA_SPOTS}
                overviewForecasts={overviewForecasts}
                selectedDayIndex={safeDayIndex}
                selectedSpotId={selectedSpotId}
                onSelectSpot={(id) => {
                  setSelectedSpotId(id);
                  setLastSelectedSpotId(id);
                  if (detailedSectionRef.current) {
                    detailedSectionRef.current.scrollIntoView({
                      behavior: 'smooth',
                      block: 'start',
                    });
                  }
                }}
              />
            )}

            {/* 1. RESUMO DO SURF NO DIA SELECIONADO */}
            <section className="rounded-xl bg-[#faf7f2] dark:bg-[#22252a] border border-[#ded6c6] dark:border-zinc-800 p-5 sm:p-6 space-y-5">
              {isLoading && overviewForecasts.length === 0 ? (
                <div className="py-8 text-center text-sm text-zinc-600 dark:text-zinc-400">
                  Carregando resumo das praias de Fortaleza...
                </div>
              ) : allBeachesLowQualityOnSelectedDate ? (
                /* Low Quality Surf Alert Banner when no beach has good surf on the selected day */
                <div className="rounded-lg bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 p-5">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-zinc-500 dark:text-zinc-400">
                      <span>
                        Resumo do Dia ·{' '}
                        {activeDay?.summary.dayOfWeekFull || 'Hoje'} (
                        {activeDay?.summary.dateFormatted})
                      </span>
                      <span>·</span>
                      <span className="font-medium text-zinc-700 dark:text-zinc-300">
                        Baixa Qualidade para o Surf
                      </span>
                    </div>
                    <h1 className="text-xl sm:text-2xl font-semibold text-zinc-900 dark:text-zinc-100 tracking-tight">
                      Condições de baixa qualidade para o surf neste dia em
                      Fortaleza
                    </h1>
                    <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed max-w-3xl">
                      {bestBeachOnSelectedDate?.summary?.spotFitDiagnosis ||
                        'Vento forte, maré desfavorável ou pouca potência de onda prejudicam a formação nas praias de Fortaleza hoje.'}{' '}
                      Se quiser cair na água mesmo assim, a opção menos afetada
                      é <strong>{bestBeachOnSelectedDate?.spot.name}</strong>{' '}
                      entre{' '}
                      <strong>
                        {bestBeachOnSelectedDate?.summary?.bestTimeWindow}
                      </strong>
                      .
                    </p>
                  </div>
                </div>
              ) : (
                /* Clean Daily Recommendation Summary Card */
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                  <div className="space-y-1.5 max-w-3xl">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-mono text-zinc-500 dark:text-zinc-400">
                        Resumo do Surf no Dia ·{' '}
                        {activeDay?.summary.dayOfWeekFull} (
                        {activeDay?.summary.dateFormatted})
                      </span>
                      {bestBeachOnSelectedDate?.summary && (
                        <span
                          className={`text-xs font-medium px-2.5 py-0.5 rounded-md border ${getConditionBadgeStyle(
                            bestBeachOnSelectedDate.summary.overallCondition
                          )}`}
                        >
                          Condição{' '}
                          {bestBeachOnSelectedDate.summary.overallCondition}
                        </span>
                      )}
                    </div>

                    <h1 className="text-xl sm:text-2xl font-semibold text-zinc-900 dark:text-zinc-100 tracking-tight">
                      Melhor opção para{' '}
                      {safeDayIndex === 0
                        ? 'hoje'
                        : safeDayIndex === 1
                          ? 'amanhã'
                          : activeDay?.summary.dateFormatted}
                      :{' '}
                      <span className="underline decoration-zinc-400 dark:decoration-zinc-500 underline-offset-4">
                        {bestBeachOnSelectedDate?.spot.name}
                      </span>
                    </h1>

                    <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
                      {bestBeachOnSelectedDate?.summary?.spotFitDiagnosis}
                      {goodBeachesOnSelectedDate.length > 1 && (
                        <>
                          {' '}
                          Outras praias que funcionam bem neste dia:{' '}
                          <strong className="text-zinc-900 dark:text-zinc-100">
                            {goodBeachesOnSelectedDate
                              .slice(1)
                              .map((item) => item.spot.name)
                              .join(', ')}
                          </strong>
                          .
                        </>
                      )}
                    </p>
                  </div>

                  {/* Highlighted Best Session Windows for the Best Spot on Selected Day */}
                  {bestBeachOnSelectedDate?.summary && (
                    <div className="flex flex-col sm:flex-row gap-2.5 shrink-0">
                      {bestBeachOnSelectedDate.summary.sessionWindows.map(
                        (win, i) => (
                          <div
                            key={`${win.periodLabel}-${i}`}
                            className="rounded-lg bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 px-4 py-3"
                          >
                            <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                              {bestBeachOnSelectedDate.spot.shortName} ·{' '}
                              {win.periodLabel}
                            </div>
                            <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 font-mono tabular-nums mt-0.5">
                              {win.timeRangeLabel}
                            </div>
                            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono mt-0.5">
                              Maré{' '}
                              {win.tideHeight.toFixed(1).replace('.', ',')}m (
                              {win.tideState})
                            </div>
                          </div>
                        )
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* The 4 Core Surfer Metrics Summary Bar for the Selected Day */}
              {bestBeachOnSelectedDate?.summary && (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-4 border-t border-[#ded6c6] dark:border-zinc-800">
                  <div className="rounded-lg bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 p-3.5">
                    <div className="text-xs text-zinc-500 dark:text-zinc-400">
                      Maré no Dia
                    </div>
                    <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 font-mono tabular-nums mt-1">
                      {bestBeachOnSelectedDate.summary.tideSummary}
                    </div>
                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                      Ciclo semidiurno (2 cheias / 2 secas)
                    </div>
                  </div>

                  <div className="rounded-lg bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 p-3.5">
                    <div className="text-xs text-zinc-500 dark:text-zinc-400">
                      Vento no Dia
                    </div>
                    <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 font-mono tabular-nums mt-1">
                      {bestBeachOnSelectedDate.summary.predominantWindStrength}{' '}
                      (Mín {bestBeachOnSelectedDate.summary.minWindSpeed} km/h)
                    </div>
                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                      {bestBeachOnSelectedDate.summary.predominantCurrent}
                    </div>
                  </div>

                  <div className="rounded-lg bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 p-3.5">
                    <div className="text-xs text-zinc-500 dark:text-zinc-400">
                      Potência da Onda
                    </div>
                    <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 font-mono tabular-nums mt-1">
                      {
                        bestBeachOnSelectedDate.summary
                          .predominantWavePowerLabel
                      }{' '}
                      ({bestBeachOnSelectedDate.summary.predominantWaveEnergyKj}{' '}
                      kJ)
                    </div>
                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono mt-0.5">
                      Ondas de{' '}
                      {bestBeachOnSelectedDate.summary.predominantWaveHeight
                        .toFixed(1)
                        .replace('.', ',')}
                      m
                    </div>
                  </div>

                  <div className="rounded-lg bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 p-3.5">
                    <div className="text-xs text-zinc-500 dark:text-zinc-400">
                      Direção do Swell
                    </div>
                    <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 font-mono tabular-nums mt-1 flex items-center gap-1.5">
                      <span>
                        {
                          bestBeachOnSelectedDate.summary
                            .predominantSwellDirection
                        }{' '}
                        ({bestBeachOnSelectedDate.summary.predominantPeriod}s)
                      </span>
                      <Navigation
                        className="w-3.5 h-3.5 text-zinc-600 dark:text-zinc-400"
                        style={{
                          transform: `rotate(${
                            bestBeachOnSelectedDate.summary
                              .predominantSwellDirectionDeg + 180
                          }deg)`,
                        }}
                      />
                    </div>
                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono mt-0.5">
                      Pico de período:{' '}
                      {bestBeachOnSelectedDate.summary.bestSwellPeriod}s
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* INTERACTIVE TIDE TABLE CHART FOR THE SELECTED DAY */}
            {activeDay && (
              <TideTableChart
                day={activeDay}
                prevDay={
                  safeDayIndex > 0 ? referenceDays[safeDayIndex - 1] : undefined
                }
                nextDay={
                  safeDayIndex + 1 < referenceDays.length
                    ? referenceDays[safeDayIndex + 1]
                    : undefined
                }
              />
            )}

            {/* 2. CADA PRAIA DE FORTALEZA COM SUA CONDIÇÃO E MELHORES HORÁRIOS NAQUELE DIA */}
            <section className="space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg sm:text-xl font-semibold text-zinc-900 dark:text-zinc-100 tracking-tight">
                    Condição e Melhor Horário por Praia em{' '}
                    {activeDay?.summary.dateFormatted || 'Fortaleza'} (
                    {activeDay?.summary.dayOfWeekFull})
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Comparativo técnico de maré, vento, energia de onda e
                    direção de swell por praia (sessão da manhã e fim de tarde)
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3.5">
                {spotsOnSelectedDate.map(({spot, summary}) => {
                  const isSelectedSpot = spot.id === selectedSpotId;
                  const isFav = favoriteIds.includes(spot.id);
                  const isBestOfTheDay =
                    bestBeachOnSelectedDate?.spot.id === spot.id &&
                    summary &&
                    !summary.isLowQualityDay;

                  return (
                    <div
                      key={spot.id}
                      className={`rounded-xl bg-[#faf7f2] dark:bg-[#22252a] border p-5 transition-colors ${
                        isBestOfTheDay
                          ? 'border-zinc-900 dark:border-zinc-400'
                          : isSelectedSpot
                            ? 'border-zinc-600 dark:border-zinc-500'
                            : 'border-[#ded6c6] dark:border-zinc-800'
                      }`}
                    >
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                        {/* Left: Beach Name, Condition Badge, Rule Fit & Diagnosis */}
                        <div className="space-y-1.5 flex-1">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <h3 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
                              {spot.name}
                            </h3>

                            {summary && (
                              <span
                                className={`text-xs font-medium px-2.5 py-0.5 rounded-md border ${getConditionBadgeStyle(
                                  summary.overallCondition
                                )}`}
                              >
                                {summary.overallCondition === 'Baixa Qualidade'
                                  ? 'Baixa Qualidade para o Surf'
                                  : summary.overallCondition}
                                {summary.score100 !== undefined
                                  ? ` · ${summary.score100}/100`
                                  : ''}
                              </span>
                            )}

                            {isBestOfTheDay && (
                              <span className="text-xs font-mono text-zinc-600 dark:text-zinc-300">
                                · Melhor Pico do Dia
                              </span>
                            )}

                            <button
                              onClick={(e) => handleToggleFavorite(spot.id, e)}
                              className="ml-auto lg:ml-0 p-1 rounded-md text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer"
                              title="Favoritar pico"
                            >
                              <Star
                                className={`w-4 h-4 ${
                                  isFav
                                    ? 'fill-zinc-900 text-zinc-900 dark:fill-zinc-100 dark:text-zinc-100'
                                    : 'text-zinc-400'
                                }`}
                              />
                            </button>
                          </div>

                          {/* Exact rule for this spot */}
                          <div className="text-xs text-zinc-500 dark:text-zinc-400">
                            Onde encaixa melhor: {spot.fitRuleSummary}
                          </div>

                          {/* Diagnosis for the selected date */}
                          {summary && (
                            <p className="text-xs sm:text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed">
                              {summary.spotFitDiagnosis}
                            </p>
                          )}
                        </div>

                        {/* Middle/Right: Morning & Afternoon Best Time Windows on this Day */}
                        {summary && (
                          <div className="flex flex-wrap sm:flex-nowrap items-stretch gap-2.5 shrink-0">
                            {summary.sessionWindows.map((win, idx) => (
                              <div
                                key={`${spot.id}-${win.periodLabel}-${idx}`}
                                className="rounded-lg px-4 py-2.5 border min-w-[180px] flex flex-col justify-between bg-[#f2ede4] dark:bg-[#1a1c20] border-[#dcd3c2] dark:border-zinc-800"
                              >
                                <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                                  {summary.maxWaveHeight < 0.5
                                    ? `Sem Onda (${win.periodLabel})`
                                    : summary.isLowQualityDay
                                      ? `Janela Fraca (${win.periodLabel})`
                                      : `Melhor Horário (${win.periodLabel})`}
                                </div>
                                <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 font-mono tabular-nums mt-0.5">
                                  {win.timeRangeLabel}
                                </div>
                                <div className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono mt-0.5">
                                  Maré{' '}
                                  {win.tideHeight.toFixed(1).replace('.', ',')}m
                                  ({win.tideState})
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* 4 Core Surfer Metrics Strip for this Beach on the Selected Date + Action Button */}
                      {summary && (
                        <div className="mt-4 pt-3.5 border-t border-[#ded6c6] dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs flex-1">
                            <div className="bg-[#f2ede4] dark:bg-[#1a1c20] rounded-lg px-3 py-2 border border-[#dcd3c2] dark:border-zinc-800">
                              <span className="text-zinc-500 dark:text-zinc-400 block text-[11px]">
                                01. Maré no Melhor Horário
                              </span>
                              <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
                                {summary.sessionWindows[0]
                                  ? `${summary.sessionWindows[0].tideHeight.toFixed(1).replace('.', ',')}m (${summary.sessionWindows[0].tideState})`
                                  : summary.tideSummary}
                              </span>
                            </div>

                            <div className="bg-[#f2ede4] dark:bg-[#1a1c20] rounded-lg px-3 py-2 border border-[#dcd3c2] dark:border-zinc-800">
                              <span className="text-zinc-500 dark:text-zinc-400 block text-[11px]">
                                02. Vento
                              </span>
                              <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
                                {summary.predominantWindStrength} (
                                {summary.minWindSpeed} km/h)
                              </span>
                            </div>

                            <div className="bg-[#f2ede4] dark:bg-[#1a1c20] rounded-lg px-3 py-2 border border-[#dcd3c2] dark:border-zinc-800">
                              <span className="text-zinc-500 dark:text-zinc-400 block text-[11px]">
                                03. Potência da Onda
                              </span>
                              <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
                                {summary.predominantWaveEnergyKj} kJ (
                                {summary.predominantWaveHeight
                                  .toFixed(1)
                                  .replace('.', ',')}
                                m)
                              </span>
                            </div>

                            <div className="bg-[#f2ede4] dark:bg-[#1a1c20] rounded-lg px-3 py-2 border border-[#dcd3c2] dark:border-zinc-800">
                              <span className="text-zinc-500 dark:text-zinc-400 block text-[11px]">
                                04. Direção do Swell
                              </span>
                              <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
                                {summary.predominantSwellDirection} ·{' '}
                                {summary.predominantPeriod}s
                              </span>
                            </div>
                          </div>

                          <button
                            onClick={() => {
                              setSelectedSpotId(spot.id);
                              setLastSelectedSpotId(spot.id);
                              if (detailedSectionRef.current) {
                                detailedSectionRef.current.scrollIntoView({
                                  behavior: 'smooth',
                                  block: 'start',
                                });
                              }
                            }}
                            className={`min-h-[40px] px-4 py-2 rounded-lg font-medium text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                              isSelectedSpot
                                ? 'bg-zinc-900 text-[#faf7f2] dark:bg-zinc-200 dark:text-zinc-950'
                                : 'bg-[#e8e1d3] hover:bg-[#dcd3c2] text-zinc-900 dark:bg-zinc-800 dark:hover:bg-zinc-700 dark:text-zinc-100 border border-[#d5cbb8] dark:border-zinc-700'
                            }`}
                          >
                            <span>
                              {isSelectedSpot
                                ? 'Vendo Horários Abaixo'
                                : 'Ver Horários Desta Praia'}
                            </span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            {/* 3. DETAILED HOURLY FORECAST FOR THE SELECTED BEACH ON THE SELECTED DATE */}
            <div ref={detailedSectionRef}>
              {activeDay && (
                <DayForecastSection
                  day={
                    overviewForecasts.find(
                      (f) => f.spot.id === currentSpot.id
                    )?.days?.[safeDayIndex] || activeDay
                  }
                  spot={currentSpot}
                  onSelectHour={(hour, day) =>
                    setModalHour({hour, day, spot: currentSpot})
                  }
                />
              )}
            </div>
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
          <FortalezaCoastMap
            spots={FORTALEZA_SPOTS}
            overviewForecasts={overviewForecasts}
            selectedSpotId={selectedSpotId}
            onSelectSpot={(id) => handleSelectSpot(id, false, true)}
            onOpenFullForecast={(id) => handleSelectSpot(id, true, true)}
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
