/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  Waves,
  Wind,
  MapPin,
  Star,
  WifiOff,
  Database,
  CheckCircle2,
  Calendar,
  Sparkles,
  Home,
  Map as MapIcon,
  ArrowRight,
  ShieldAlert,
  Sun,
  Moon,
  Clock,
  Compass,
  Gauge,
  AlertTriangle,
  Navigation,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import {FORTALEZA_SPOTS} from './data/fortalezaSpots.ts';
import {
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

type NavTab = 'inicio' | 'praias' | 'previsao' | 'mapa' | 'favoritos';
type ThemeMode = 'dark' | 'light';

const THEME_STORAGE_KEY = 'fortalsurf_theme_v1';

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

  // Refs & state for horizontal drag-to-scroll and Left/Right arrow buttons on the 14-day date filter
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
        theme === 'dark' ? '#041d29' : '#e0f4fe'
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

  // Reference days list from overviewForecasts or spotForecast for the 14-day filter bar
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
    <div className="min-h-screen bg-gradient-to-br from-sky-100 via-emerald-50/75 to-amber-100/80 dark:from-[#031824] dark:via-[#062635] dark:to-[#072e2c] text-slate-900 dark:text-sky-50 pb-24 md:pb-12 flex flex-col transition-colors duration-150">
      {/* Top Bar following the strict 3-zone contract */}
      <header className="sticky top-0 z-30 h-14 bg-white/90 dark:bg-[#041e2b]/90 backdrop-blur-md border-b border-sky-200/80 dark:border-cyan-900/60 px-4 sm:px-6 flex items-center justify-between gap-8 shadow-2xs">
        {/* Zone 1: Single text element wordmark */}
        <a
          href="#inicio"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('inicio');
          }}
          className="text-lg font-bold tracking-tight text-sky-950 dark:text-white whitespace-nowrap shrink-0"
        >
          FortalSurf
        </a>

        {/* Zone 2: 5 concise single-line text navigation links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-sky-900/80 dark:text-sky-200/80">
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
                  ? 'text-sky-950 dark:text-white border-emerald-600 dark:border-amber-400 font-semibold'
                  : 'text-sky-800/75 dark:text-sky-300/75 hover:text-sky-950 dark:hover:text-white border-transparent'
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
      <div className="bg-gradient-to-r from-sky-100/90 via-emerald-50/90 to-amber-100/85 dark:from-[#062332] dark:via-[#072c38] dark:to-[#08302e] border-b border-sky-200/80 dark:border-cyan-900/60 px-4 sm:px-6 py-2.5">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          {/* Cache & Last Updated Status */}
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            {!isOnline || cacheReason === 'offline' ? (
              <span className="flex items-center gap-1.5 text-amber-800 dark:text-amber-300 font-medium">
                <WifiOff className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400 shrink-0" />
                <span>Modo Offline — Dados Exibidos do Cache Local</span>
              </span>
            ) : isFromCache ? (
              <span className="flex items-center gap-1.5 text-sky-900 dark:text-cyan-300 font-medium">
                <Database className="w-3.5 h-3.5 text-sky-700 dark:text-cyan-400 shrink-0" />
                <span>Dados em Cache Validado (30 Dias · Atualização Automática)</span>
              </span>
            ) : (
              <span className="flex items-center gap-1.5 text-emerald-800 dark:text-emerald-300 font-medium">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>Previsão de 30 Dias Atualizada Automaticamente</span>
              </span>
            )}

            <span className="text-sky-400 dark:text-cyan-700">·</span>

            <span className="text-sky-900 dark:text-sky-200 font-mono">
              Última atualização:{' '}
              <strong className="text-sky-950 dark:text-white">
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
              className="min-h-[36px] min-w-[36px] p-2 rounded-xl bg-white/95 dark:bg-[#082d3f] border border-sky-200 dark:border-cyan-800 text-sky-900 dark:text-amber-300 hover:text-sky-950 dark:hover:text-white hover:bg-amber-50 dark:hover:bg-[#0b3b52] transition-colors cursor-pointer flex items-center justify-center shrink-0 shadow-2xs"
              aria-label={
                theme === 'dark'
                  ? 'Mudar para modo claro (Praia / Sol & Mar)'
                  : 'Mudar para modo escuro (Oceano Profundo)'
              }
              title={
                theme === 'dark'
                  ? 'Mudar para modo claro (Praia / Sol & Mar)'
                  : 'Mudar para modo escuro (Oceano Profundo)'
              }
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-sky-800" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Main Content Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Offline Banner Alert when offline */}
        {(!isOnline || cacheReason === 'offline') && (
          <div className="rounded-2xl bg-amber-500/15 dark:bg-amber-950/50 border border-amber-600/40 dark:border-amber-500/40 p-4 flex items-start sm:items-center gap-3">
            <WifiOff className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
            <div className="text-xs sm:text-sm text-amber-950 dark:text-amber-200">
              <strong>Você está visualizando dados em cache offline.</strong>{' '}
              Esta é a última previsão consultada e armazenada no dispositivo em{' '}
              <span className="font-mono font-bold underline">
                {lastUpdatedIso ? formatTimestampPtBr(lastUpdatedIso) : '--:--'}
              </span>
              . Os dados serão atualizados automaticamente assim que a conexão
              retornar ou ao recarregar a página.
            </div>
          </div>
        )}

        {/* Error state if any */}
        {errorMessage && (
          <div className="rounded-2xl bg-rose-500/15 dark:bg-rose-950/50 border border-rose-600/40 dark:border-rose-500/40 p-4 text-sm text-rose-900 dark:text-rose-200">
            <span>{errorMessage}</span>
          </div>
        )}

        {/* 30-DAY DATE FILTER STRIP with Coastal Swell Power Colors, Drag-to-Scroll and Left/Right Arrow Buttons */}
        <section
          aria-label="Filtro por data para os próximos 30 dias colorido pela potência do swell na costa"
          className="space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-sky-950 dark:text-sky-200">
              <Calendar className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
              <span>
                Radar de Swell na Costa — Próximos {referenceDays.length || 30}{' '}
                Dias (Arraste para o lado ou use as setas):
              </span>
            </div>
            {activeDay && (
              <span className="text-xs font-mono text-sky-800 dark:text-sky-300">
                Exibindo:{' '}
                <strong className="text-sky-950 dark:text-white">
                  {activeDay.summary.dayOfWeekFull} (
                  {activeDay.summary.dateFormatted})
                </strong>
              </span>
            )}
          </div>

          {/* 6-Color Coastal Swell Power Legend */}
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 text-[11px] font-medium">
            <span className="text-zinc-500 dark:text-zinc-400 mr-0.5">
              Potência do mar na costa:
            </span>
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-sky-500/15 dark:bg-sky-950/70 border border-sky-500/40 text-sky-900 dark:text-sky-200">
              <span className="w-2 h-2 rounded-full bg-sky-500 shrink-0" />
              Azul: Mar Baixo
            </span>
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-white dark:bg-zinc-200 border border-zinc-300 dark:border-zinc-400 text-zinc-900">
              <span className="w-2 h-2 rounded-full bg-zinc-500 shrink-0" />
              Branca: Fraco / Subindo
            </span>
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-amber-400/25 dark:bg-amber-500/25 border border-amber-500/60 text-amber-950 dark:text-amber-200">
              <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" />
              Amarelo: Já Tem Onda
            </span>
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-orange-500/25 dark:bg-orange-500/30 border border-orange-500/60 text-orange-950 dark:text-orange-200">
              <span className="w-2 h-2 rounded-full bg-orange-500 shrink-0" />
              Laranja: Swell na Costa
            </span>
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-red-600/25 dark:bg-red-600/30 border border-red-600/60 text-red-950 dark:text-red-200">
              <span className="w-2 h-2 rounded-full bg-red-600 shrink-0" />
              Vermelho: Mar Gigante
            </span>
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-purple-600/25 dark:bg-purple-600/30 border border-purple-500/60 text-purple-950 dark:text-purple-200">
              <span className="w-2 h-2 rounded-full bg-purple-500 shrink-0" />
              Roxo: Swell Épico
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
              className={`min-h-[54px] min-w-[40px] rounded-2xl border flex items-center justify-center transition-all shrink-0 ${
                canScrollDatesLeft
                  ? 'bg-white/95 dark:bg-[#072736] border-sky-200 dark:border-cyan-800 text-sky-900 dark:text-sky-100 hover:bg-sky-50 dark:hover:bg-[#0b384d] hover:border-sky-400 dark:hover:border-cyan-600 cursor-pointer shadow-2xs'
                  : 'bg-white/40 dark:bg-[#072736]/40 border-sky-200/50 dark:border-cyan-900/40 text-sky-400 dark:text-cyan-700 cursor-not-allowed opacity-50'
              }`}
            >
              <ChevronLeft className="w-5 h-5" />
            </button>

            {/* Draggable Horizontal Date Track */}
            <div
              ref={dateFilterScrollRef}
              onScroll={updateDateScrollArrows}
              onMouseDown={handleDateStripMouseDown}
              onMouseMove={handleDateStripMouseMove}
              onMouseUp={handleDateStripMouseUpOrLeave}
              onMouseLeave={handleDateStripMouseUpOrLeave}
              className={`flex-1 flex items-center gap-2 overflow-x-auto no-scrollbar py-1.5 px-0.5 select-none ${
                isDraggingDates ? 'cursor-grabbing' : 'cursor-grab'
              }`}
            >
              {referenceDays.map((d, idx) => {
                const isSelected = idx === safeDayIndex;
                // Format label like "Hoje", "Amanhã", "04/12 Sexta", "05/12 Sábado"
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

                // Use the surfable spots if any exist on this day, otherwise use the north-shore spots to measure low/rising sea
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

                // Classify day into the 6 requested swell power color tiers:
                // CRITICAL RULE: If all beaches on this day are "Baixa Qualidade" (!hasSurfableBeachOnDay),
                // the day MUST NEVER be Amarelo, Laranja, Vermelho, or Roxo — only Azul (Mar Baixo) or Branca (Fraco / Subindo),
                // even if the same color repeats for several days in a row.
                // 1. Azul: Mar baixo (condição baixa, < 0.4m e < 12 kJ)
                // 2. Branca: Melhorou um pouco mas ainda ruim (condição baixa com 0.4m–0.5m ou 12–27 kJ)
                // 3. Amarelo: Já tem onda (dia com praia surfável Regular/Boa, 0.6m–0.9m ou >= 24 kJ)
                // 4. Laranja: Swell na costa (dia surfável com 1.0m–1.4m ou >= 65 kJ)
                // 5. Vermelho: Mar gigante (dia surfável com 1.5m–1.9m ou >= 145 kJ)
                // 6. Roxo: Swell épico (dia surfável com >= 2.0m ou >= 260 kJ)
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
                    dotClass: 'bg-purple-300',
                    cardClass:
                      'bg-purple-600/25 dark:bg-purple-900/55 border-purple-500/70 dark:border-purple-400/70 text-purple-950 dark:text-purple-100 hover:bg-purple-600/35',
                    selectedClass:
                      'bg-purple-700 dark:bg-purple-700 border-purple-950 dark:border-white text-white ring-2 ring-purple-500/70 dark:ring-purple-300 shadow-sm',
                    subTextClass: isSelected
                      ? 'text-purple-100'
                      : 'text-purple-900 dark:text-purple-200',
                  };
                } else if (
                  hasSurfableBeachOnDay &&
                  (peakNorthWaveHeight >= 1.5 || peakNorthEnergyKj >= 145)
                ) {
                  swellTier = {
                    label: 'Mar Gigante',
                    dotClass: 'bg-red-300',
                    cardClass:
                      'bg-red-600/25 dark:bg-red-900/55 border-red-500/70 dark:border-red-400/70 text-red-950 dark:text-red-100 hover:bg-red-600/35',
                    selectedClass:
                      'bg-red-600 dark:bg-red-600 border-red-950 dark:border-white text-white ring-2 ring-red-500/70 dark:ring-red-300 shadow-sm',
                    subTextClass: isSelected
                      ? 'text-red-100'
                      : 'text-red-900 dark:text-red-200',
                  };
                } else if (
                  hasSurfableBeachOnDay &&
                  (peakNorthWaveHeight >= 1.0 || peakNorthEnergyKj >= 65)
                ) {
                  swellTier = {
                    label: 'Swell na Costa',
                    dotClass: 'bg-orange-300',
                    cardClass:
                      'bg-orange-500/25 dark:bg-orange-900/55 border-orange-500/70 dark:border-orange-400/70 text-orange-950 dark:text-orange-100 hover:bg-orange-500/35',
                    selectedClass:
                      'bg-orange-600 dark:bg-orange-500 border-orange-950 dark:border-white text-white ring-2 ring-orange-500/70 dark:ring-orange-200 shadow-sm',
                    subTextClass: isSelected
                      ? 'text-orange-100'
                      : 'text-orange-900 dark:text-orange-200',
                  };
                } else if (hasSurfableBeachOnDay) {
                  swellTier = {
                    label: 'Já Tem Onda',
                    dotClass: 'bg-amber-500 dark:bg-amber-300',
                    cardClass:
                      'bg-amber-400/30 dark:bg-amber-500/25 border-amber-500/80 dark:border-amber-400/70 text-amber-950 dark:text-amber-100 hover:bg-amber-400/45',
                    selectedClass:
                      'bg-amber-400 dark:bg-amber-400 border-amber-950 dark:border-white text-zinc-950 ring-2 ring-amber-500/80 dark:ring-amber-200 shadow-sm',
                    subTextClass: isSelected
                      ? 'text-zinc-900'
                      : 'text-amber-900 dark:text-amber-200',
                  };
                } else if (
                  peakNorthWaveHeight >= 0.4 ||
                  peakNorthEnergyKj >= 12
                ) {
                  swellTier = {
                    label: 'Fraco / Subindo',
                    dotClass: 'bg-zinc-500',
                    cardClass:
                      'bg-white dark:bg-zinc-100 border-zinc-300 dark:border-zinc-300 text-zinc-900 hover:border-zinc-500',
                    selectedClass:
                      'bg-white dark:bg-white border-zinc-950 dark:border-teal-400 text-zinc-950 ring-2 ring-zinc-900 dark:ring-teal-400 shadow-sm',
                    subTextClass: 'text-zinc-600',
                  };
                } else {
                  swellTier = {
                    label: 'Mar Baixo',
                    dotClass: 'bg-sky-400',
                    cardClass:
                      'bg-sky-500/20 dark:bg-sky-950/75 border-sky-500/55 dark:border-sky-500/50 text-sky-950 dark:text-sky-100 hover:bg-sky-500/30',
                    selectedClass:
                      'bg-sky-700 dark:bg-sky-600 border-sky-950 dark:border-white text-white ring-2 ring-sky-500/70 dark:ring-sky-300 shadow-sm',
                    subTextClass: isSelected
                      ? 'text-sky-100'
                      : 'text-sky-800 dark:text-sky-300',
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
                    className={`min-h-[54px] px-4 py-2 rounded-2xl border text-left transition-all shrink-0 flex flex-col justify-center ${
                      isDraggingDates ? 'cursor-grabbing' : 'cursor-pointer'
                    } ${
                      isSelected ? swellTier.selectedClass : swellTier.cardClass
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold whitespace-nowrap">
                        {chipTitle}
                      </span>
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${swellTier.dotClass}`}
                      />
                    </div>
                    <div
                      className={`text-[11px] font-mono whitespace-nowrap mt-0.5 font-semibold ${swellTier.subTextClass}`}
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
              className={`min-h-[54px] min-w-[40px] rounded-2xl border flex items-center justify-center transition-all shrink-0 ${
                canScrollDatesRight
                  ? 'bg-white/95 dark:bg-[#072736] border-sky-200 dark:border-cyan-800 text-sky-900 dark:text-sky-100 hover:bg-sky-50 dark:hover:bg-[#0b384d] hover:border-sky-400 dark:hover:border-cyan-600 cursor-pointer shadow-2xs'
                  : 'bg-white/40 dark:bg-[#072736]/40 border-sky-200/50 dark:border-cyan-900/40 text-sky-400 dark:text-cyan-700 cursor-not-allowed opacity-50'
              }`}
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>
        </section>

        {/* TAB 1: INÍCIO — Clear Daily Surf Summary + Each Fortaleza Beach with Best Morning/Afternoon Windows */}
        {activeTab === 'inicio' && (
          <div className="space-y-6">
            {/* 1. RESUMO DO SURF NO DIA SELECIONADO */}
            <section className="rounded-3xl bg-white/95 dark:bg-[#072736]/95 border border-sky-200/90 dark:border-cyan-800/70 p-5 sm:p-6 space-y-5 shadow-xs">
              {isLoading && overviewForecasts.length === 0 ? (
                <div className="py-8 text-center text-sm text-zinc-600 dark:text-zinc-400">
                  Carregando resumo das praias de Fortaleza...
                </div>
              ) : allBeachesLowQualityOnSelectedDate ? (
                /* Low Quality Surf Alert Banner when no beach has good surf on the selected day */
                <div className="rounded-2xl bg-rose-500/15 dark:bg-rose-950/40 border border-rose-600/35 dark:border-rose-500/35 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="flex items-start gap-3.5">
                    <div className="w-11 h-11 rounded-2xl bg-rose-500/20 border border-rose-600/30 flex items-center justify-center text-rose-800 dark:text-rose-300 shrink-0">
                      <AlertTriangle className="w-6 h-6" />
                    </div>
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-mono uppercase tracking-wider text-rose-800 dark:text-rose-300 font-semibold">
                          Resumo do Dia ·{' '}
                          {activeDay?.summary.dayOfWeekFull || 'Hoje'} (
                          {activeDay?.summary.dateFormatted})
                        </span>
                        <span className="text-xs font-semibold px-2.5 py-0.5 rounded-lg bg-rose-600/20 text-rose-900 dark:text-rose-200 border border-rose-600/30">
                          Baixa Qualidade para o Surf
                        </span>
                      </div>
                      <h1 className="text-xl sm:text-2xl font-bold text-zinc-900 dark:text-white">
                        Condições de baixa qualidade para o surf neste dia em
                        Fortaleza
                      </h1>
                      <p className="text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed max-w-3xl">
                        {bestBeachOnSelectedDate?.summary?.spotFitDiagnosis ||
                          'Vento forte, maré desfavorável ou pouca potência de onda prejudicam a formação nas praias de Fortaleza hoje.'}{' '}
                        Se quiser cair na água mesmo assim, a opção menos
                        afetada é{' '}
                        <strong>{bestBeachOnSelectedDate?.spot.name}</strong>{' '}
                        entre{' '}
                        <strong>
                          {bestBeachOnSelectedDate?.summary?.bestTimeWindow}
                        </strong>
                        .
                      </p>
                    </div>
                  </div>
                </div>
              ) : (
                /* Clean Daily Recommendation Summary Card */
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                  <div className="space-y-2 max-w-3xl">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-mono uppercase tracking-wider text-teal-800 dark:text-teal-400 font-semibold">
                        Resumo do Surf no Dia ·{' '}
                        {activeDay?.summary.dayOfWeekFull} (
                        {activeDay?.summary.dateFormatted})
                      </span>
                      {bestBeachOnSelectedDate?.summary && (
                        <span
                          className={`text-xs font-semibold px-2.5 py-0.5 rounded-lg border ${getConditionBadgeStyle(
                            bestBeachOnSelectedDate.summary.overallCondition
                          )}`}
                        >
                          Condição{' '}
                          {bestBeachOnSelectedDate.summary.overallCondition}
                        </span>
                      )}
                    </div>

                    <h1 className="text-xl sm:text-3xl font-bold text-zinc-900 dark:text-white tracking-tight">
                      Melhor opção para{' '}
                      {safeDayIndex === 0
                        ? 'hoje'
                        : safeDayIndex === 1
                          ? 'amanhã'
                          : activeDay?.summary.dateFormatted}
                      :{' '}
                      <span className="text-teal-800 dark:text-teal-400">
                        {bestBeachOnSelectedDate?.spot.name}
                      </span>
                    </h1>

                    <p className="text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed">
                      {bestBeachOnSelectedDate?.summary?.spotFitDiagnosis}
                      {goodBeachesOnSelectedDate.length > 1 && (
                        <>
                          {' '}
                          Outras praias que funcionam bem neste dia:{' '}
                          <strong>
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
                            className="rounded-2xl bg-emerald-600/10 dark:bg-emerald-950/35 border border-emerald-600/30 dark:border-emerald-500/30 px-4 py-3 flex items-center gap-3"
                          >
                            <div className="w-9 h-9 rounded-xl bg-emerald-600/15 border border-emerald-600/30 flex items-center justify-center text-emerald-800 dark:text-emerald-400 shrink-0">
                              <Clock className="w-4 h-4" />
                            </div>
                            <div>
                              <div className="text-[11px] font-semibold text-emerald-900 dark:text-emerald-300">
                                {bestBeachOnSelectedDate.spot.shortName} ·{' '}
                                {win.periodLabel}
                              </div>
                              <div className="text-sm font-bold text-zinc-900 dark:text-white font-mono">
                                {win.timeRangeLabel}
                              </div>
                              <div className="text-[11px] text-zinc-600 dark:text-zinc-400 font-mono">
                                Maré{' '}
                                {win.tideHeight.toFixed(1).replace('.', ',')}m (
                                {win.tideState})
                              </div>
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
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-4 border-t border-sky-100 dark:border-cyan-800/70">
                  <div className="rounded-2xl bg-sky-50/90 dark:bg-[#051d29] border border-sky-200/80 dark:border-cyan-800/70 p-3.5">
                    <div className="text-xs text-sky-800 dark:text-sky-300 flex items-center gap-1.5">
                      <Compass className="w-3.5 h-3.5 text-sky-600 dark:text-cyan-400" />
                      <span>Maré no Dia</span>
                    </div>
                    <div className="text-sm font-bold text-slate-900 dark:text-white font-mono mt-1">
                      {bestBeachOnSelectedDate.summary.tideSummary}
                    </div>
                    <div className="text-[11px] text-sky-800/80 dark:text-sky-300/80 mt-0.5">
                      Ciclo semidiurno (2 cheias / 2 secas)
                    </div>
                  </div>

                  <div className="rounded-2xl bg-amber-50/85 dark:bg-[#051d29] border border-amber-200/80 dark:border-cyan-800/70 p-3.5">
                    <div className="text-xs text-amber-900 dark:text-amber-300 flex items-center gap-1.5">
                      <Wind className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                      <span>Vento no Dia</span>
                    </div>
                    <div className="text-sm font-bold text-slate-900 dark:text-white font-mono mt-1">
                      {bestBeachOnSelectedDate.summary.predominantWindStrength}{' '}
                      (Mín {bestBeachOnSelectedDate.summary.minWindSpeed} km/h)
                    </div>
                    <div className="text-[11px] text-amber-900/80 dark:text-sky-300/80 mt-0.5">
                      {bestBeachOnSelectedDate.summary.predominantCurrent}
                    </div>
                  </div>

                  <div className="rounded-2xl bg-emerald-50/85 dark:bg-[#051d29] border border-emerald-200/80 dark:border-cyan-800/70 p-3.5">
                    <div className="text-xs text-emerald-900 dark:text-emerald-300 flex items-center gap-1.5">
                      <Gauge className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>Potência da Onda</span>
                    </div>
                    <div className="text-sm font-bold text-slate-900 dark:text-white font-mono mt-1">
                      {
                        bestBeachOnSelectedDate.summary
                          .predominantWavePowerLabel
                      }{' '}
                      ({bestBeachOnSelectedDate.summary.predominantWaveEnergyKj}{' '}
                      kJ)
                    </div>
                    <div className="text-[11px] text-emerald-900/80 dark:text-sky-300/80 font-mono mt-0.5">
                      Ondas de{' '}
                      {bestBeachOnSelectedDate.summary.predominantWaveHeight
                        .toFixed(1)
                        .replace('.', ',')}
                      m
                    </div>
                  </div>

                  <div className="rounded-2xl bg-sky-50/90 dark:bg-[#051d29] border border-sky-200/80 dark:border-cyan-800/70 p-3.5">
                    <div className="text-xs text-sky-800 dark:text-sky-300 flex items-center gap-1.5">
                      <Waves className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                      <span>Direção do Swell</span>
                    </div>
                    <div className="text-sm font-bold text-slate-900 dark:text-white font-mono mt-1 flex items-center gap-1.5">
                      <span>
                        {
                          bestBeachOnSelectedDate.summary
                            .predominantSwellDirection
                        }{' '}
                        ({bestBeachOnSelectedDate.summary.predominantPeriod}s)
                      </span>
                      <Navigation
                        className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400"
                        style={{
                          transform: `rotate(${
                            bestBeachOnSelectedDate.summary
                              .predominantSwellDirectionDeg + 180
                          }deg)`,
                        }}
                      />
                    </div>
                    <div className="text-[11px] text-sky-800/80 dark:text-sky-300/80 font-mono mt-0.5">
                      Pico de período:{' '}
                      {bestBeachOnSelectedDate.summary.bestSwellPeriod}s
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* INTERACTIVE SURFGURU-STYLE TIDE TABLE CHART FOR THE SELECTED DAY */}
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
                  <h2 className="text-lg sm:text-xl font-bold text-zinc-900 dark:text-white">
                    Condição e Melhor Horário por Praia em{' '}
                    {activeDay?.summary.dateFormatted || 'Fortaleza'} (
                    {activeDay?.summary.dayOfWeekFull})
                  </h2>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400">
                    Veja onde a maré, o vento, a potência da onda e o swell se
                    encaixam melhor neste dia (incluindo sessão da manhã e fim
                    de tarde)
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4">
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
                      className={`rounded-3xl bg-white/95 dark:bg-[#072736]/95 border p-5 transition-all shadow-2xs ${
                        isBestOfTheDay
                          ? 'border-emerald-500/70 dark:border-emerald-400/60 shadow-xs'
                          : isSelectedSpot
                            ? 'border-sky-600 dark:border-cyan-400/70'
                            : 'border-sky-200/90 dark:border-cyan-800/70'
                      }`}
                    >
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                        {/* Left: Beach Name, Condition Badge, Rule Fit & Diagnosis */}
                        <div className="space-y-2 flex-1">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <h3 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
                              {spot.name}
                            </h3>

                            {summary && (
                              <span
                                className={`text-xs font-semibold px-3 py-1 rounded-lg border ${getConditionBadgeStyle(
                                  summary.overallCondition
                                )}`}
                              >
                                {summary.overallCondition === 'Baixa Qualidade'
                                  ? 'Baixa Qualidade para o Surf'
                                  : summary.overallCondition}
                              </span>
                            )}

                            {isBestOfTheDay && (
                              <span className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-900 dark:text-emerald-300 border border-emerald-500/40 flex items-center gap-1">
                                <Sparkles className="w-3.5 h-3.5" />
                                Melhor Pico do Dia
                              </span>
                            )}

                            <button
                              onClick={(e) => handleToggleFavorite(spot.id, e)}
                              className="ml-auto lg:ml-0 p-1.5 rounded-lg text-slate-400 hover:text-amber-500 cursor-pointer"
                              title="Favoritar pico"
                            >
                              <Star
                                className={`w-4 h-4 ${
                                  isFav
                                    ? 'fill-amber-400 text-amber-400'
                                    : 'text-slate-400'
                                }`}
                              />
                            </button>
                          </div>

                          {/* Exact rule for this spot */}
                          <div className="text-xs font-medium text-teal-800 dark:text-teal-300">
                            Onde encaixa melhor: {spot.fitRuleSummary}
                          </div>

                          {/* Diagnosis for the selected date */}
                          {summary && (
                            <p className="text-xs sm:text-sm text-slate-700 dark:text-sky-100/90 leading-relaxed">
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
                                className={`rounded-2xl px-4 py-3 border min-w-[185px] flex flex-col justify-between ${
                                  summary.isLowQualityDay
                                    ? 'bg-rose-500/10 dark:bg-rose-950/25 border-rose-600/30 dark:border-rose-500/30'
                                    : 'bg-emerald-500/15 dark:bg-emerald-950/35 border-emerald-500/40 dark:border-emerald-500/35'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-700 dark:text-sky-200">
                                  <span className="flex items-center gap-1">
                                    <Clock
                                      className={`w-3.5 h-3.5 ${
                                        summary.isLowQualityDay
                                          ? 'text-rose-700 dark:text-rose-400'
                                          : 'text-emerald-700 dark:text-emerald-400'
                                      }`}
                                    />
                                    {summary.maxWaveHeight < 0.5
                                      ? `Sem Onda (${win.periodLabel})`
                                      : summary.isLowQualityDay
                                        ? `Janela Fraca (${win.periodLabel})`
                                        : `Melhor Horário (${win.periodLabel})`}
                                  </span>
                                </div>
                                <div className="text-base font-bold text-slate-900 dark:text-white font-mono tabular-nums mt-1">
                                  {win.timeRangeLabel}
                                </div>
                                <div className="text-[11px] text-slate-600 dark:text-sky-300 font-mono mt-0.5">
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
                        <div className="mt-4 pt-3.5 border-t border-sky-100 dark:border-cyan-800/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs flex-1">
                            <div className="bg-sky-50/90 dark:bg-[#051d29] rounded-xl px-3 py-2 border border-sky-200/80 dark:border-cyan-800/70">
                              <span className="text-sky-800 dark:text-sky-300 block text-[11px]">
                                1. Maré no Melhor Horário
                              </span>
                              <span className="font-mono font-bold text-slate-900 dark:text-white">
                                {summary.sessionWindows[0]
                                  ? `${summary.sessionWindows[0].tideHeight.toFixed(1).replace('.', ',')}m (${summary.sessionWindows[0].tideState})`
                                  : summary.tideSummary}
                              </span>
                            </div>

                            <div className="bg-amber-50/85 dark:bg-[#051d29] rounded-xl px-3 py-2 border border-amber-200/80 dark:border-cyan-800/70">
                              <span className="text-amber-900 dark:text-amber-300 block text-[11px]">
                                2. Vento
                              </span>
                              <span className="font-mono font-bold text-slate-900 dark:text-white">
                                {summary.predominantWindStrength} (
                                {summary.minWindSpeed} km/h)
                              </span>
                            </div>

                            <div className="bg-emerald-50/85 dark:bg-[#051d29] rounded-xl px-3 py-2 border border-emerald-200/80 dark:border-cyan-800/70">
                              <span className="text-emerald-900 dark:text-emerald-300 block text-[11px]">
                                3. Potência da Onda
                              </span>
                              <span className="font-mono font-bold text-slate-900 dark:text-white">
                                {summary.predominantWaveEnergyKj} kJ (
                                {summary.predominantWaveHeight
                                  .toFixed(1)
                                  .replace('.', ',')}
                                m)
                              </span>
                            </div>

                            <div className="bg-sky-50/90 dark:bg-[#051d29] rounded-xl px-3 py-2 border border-sky-200/80 dark:border-cyan-800/70">
                              <span className="text-sky-800 dark:text-sky-300 block text-[11px]">
                                4. Direção do Swell
                              </span>
                              <span className="font-mono font-bold text-slate-900 dark:text-white">
                                {summary.predominantSwellDirection} •{' '}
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
                            className={`min-h-[42px] px-4 py-2 rounded-xl font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                              isSelectedSpot
                                ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                                : 'bg-sky-700 hover:bg-sky-800 text-white dark:bg-sky-600 dark:hover:bg-sky-500 dark:text-white'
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
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="text-2xl font-bold text-zinc-900 dark:text-white">
                  Regras de Maré, Vento e Swell por Praia — Fortaleza/CE
                </h1>
                <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400">
                  Entenda como cada pico de Fortaleza funciona melhor na maré
                  cheia, seca, enchendo ou secando
                </p>
              </div>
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
                    className="rounded-3xl bg-white/95 dark:bg-[#072736]/95 border border-sky-200/90 dark:border-cyan-800/70 overflow-hidden flex flex-col justify-between shadow-2xs"
                  >
                    <div>
                      <div className="relative h-48">
                        <img
                          src={spot.imageUrl}
                          alt={spot.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent" />

                        <div className="absolute top-3.5 left-3.5 right-3.5 flex items-center justify-between">
                          <span className="px-3 py-1 rounded-lg bg-sky-950/80 backdrop-blur-md text-xs font-mono text-teal-300 border border-cyan-800">
                            {spot.neighborhood} · Fortaleza/CE
                          </span>

                          <button
                            onClick={(e) => handleToggleFavorite(spot.id, e)}
                            className="min-h-[40px] min-w-[40px] rounded-xl bg-sky-950/80 backdrop-blur-md border border-cyan-800 flex items-center justify-center text-white cursor-pointer"
                            aria-label="Favoritar praia"
                          >
                            <Star
                              className={`w-4 h-4 ${
                                isFav
                                  ? 'fill-amber-400 text-amber-400'
                                  : 'text-zinc-400'
                              }`}
                            />
                          </button>
                        </div>

                        <div className="absolute bottom-3 left-4 right-4 flex items-end justify-between">
                          <div>
                            <h2 className="text-xl font-bold text-white">
                              {spot.name}
                            </h2>
                          </div>

                          {selectedDaySummary && (
                            <span className="text-xs font-semibold px-3 py-1 rounded-lg border bg-sky-950/90 text-white border-cyan-700">
                              {selectedDaySummary.dateFormatted}:{' '}
                              {selectedDaySummary.overallCondition}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="p-5 space-y-4">
                        <div className="rounded-2xl bg-emerald-500/10 dark:bg-emerald-950/35 border border-emerald-500/30 dark:border-emerald-500/30 p-3.5 text-xs text-emerald-950 dark:text-emerald-200">
                          <strong>Regra Principal do Pico:</strong>{' '}
                          {spot.fitRuleSummary}
                        </div>

                        <p className="text-sm text-slate-700 dark:text-sky-100/90 leading-relaxed">
                          {spot.description}
                        </p>

                        <div className="grid grid-cols-2 gap-3 text-xs bg-sky-50/90 dark:bg-[#051d29] border border-sky-200/80 dark:border-cyan-800/70 rounded-2xl p-3.5">
                          <div>
                            <span className="text-sky-800 dark:text-sky-300 block">
                              Maré Ideal
                            </span>
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {spot.idealTide}
                            </span>
                          </div>
                          <div>
                            <span className="text-sky-800 dark:text-sky-300 block">
                              Regra de Vento
                            </span>
                            <span className="font-semibold text-amber-800 dark:text-amber-300">
                              {spot.idealWindRule}
                            </span>
                          </div>
                          <div>
                            <span className="text-sky-800 dark:text-sky-300 block">
                              Direção Ideal do Swell
                            </span>
                            <span className="font-mono font-semibold text-emerald-800 dark:text-emerald-300">
                              {spot.idealSwellDirections.join(' · ')}
                            </span>
                          </div>
                          <div>
                            <span className="text-sky-800 dark:text-sky-300 block">
                              Tipo de Fundo
                            </span>
                            <span className="font-semibold text-slate-800 dark:text-sky-100">
                              {spot.bottomType}
                            </span>
                          </div>
                        </div>

                        <div className="space-y-1.5 text-xs">
                          <div className="font-semibold text-slate-900 dark:text-sky-100">
                            Comportamento Local:
                          </div>
                          <ul className="space-y-1 text-slate-600 dark:text-sky-200/80 list-disc list-inside">
                            {spot.localTips.map((tip, i) => (
                              <li key={i}>{tip}</li>
                            ))}
                          </ul>
                        </div>

                        <div className="flex items-start gap-2 text-xs text-amber-950 dark:text-amber-300/90 bg-amber-400/20 dark:bg-amber-950/30 border border-amber-500/35 dark:border-amber-500/25 rounded-xl p-3">
                          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
                          <span>
                            <strong>Atenção:</strong> {spot.hazards.join(' • ')}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="px-5 pb-5 pt-2 flex items-center justify-between gap-3">
                      {selectedDaySummary && (
                        <div className="text-xs text-slate-600 dark:text-sky-200">
                          Melhor janela ({selectedDaySummary.dateFormatted}):{' '}
                          <strong className="text-emerald-800 dark:text-emerald-300 font-mono">
                            {selectedDaySummary.bestTimeWindow}
                          </strong>
                        </div>
                      )}
                      <button
                        onClick={() => handleSelectSpot(spot.id, true, true)}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-sky-700 hover:bg-sky-800 text-white dark:bg-emerald-500 dark:hover:bg-emerald-400 dark:text-slate-950 font-semibold text-xs flex items-center gap-2 transition-colors cursor-pointer ml-auto"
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
                <div className="text-xs text-teal-800 dark:text-teal-400 font-mono">
                  {currentSpot.neighborhood} · Fortaleza/CE ·{' '}
                  {currentSpot.fitRuleSummary}
                </div>
                <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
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
                      className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                        spot.id === currentSpot.id
                          ? 'bg-sky-700 text-white border-sky-700 dark:bg-emerald-500 dark:text-slate-950 dark:border-emerald-400'
                          : 'bg-white/95 dark:bg-[#072736] border-sky-200 dark:border-cyan-800 text-sky-900 dark:text-sky-200'
                      }`}
                    >
                      {spot.shortName}
                    </button>
                  ))}
                </div>

                <div className="flex items-center p-1 rounded-xl bg-sky-100/90 dark:bg-[#051d29] border border-sky-200 dark:border-cyan-800">
                  <button
                    onClick={() => setShowAllDaysStacked(false)}
                    className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      !showAllDaysStacked
                        ? 'bg-sky-700 text-white dark:bg-emerald-500 dark:text-slate-950'
                        : 'text-sky-800 dark:text-sky-300 hover:text-sky-950 dark:hover:text-white'
                    }`}
                  >
                    Dia Selecionado
                  </button>
                  <button
                    onClick={() => setShowAllDaysStacked(true)}
                    className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      showAllDaysStacked
                        ? 'bg-sky-700 text-white dark:bg-emerald-500 dark:text-slate-950'
                        : 'text-sky-800 dark:text-sky-300 hover:text-sky-950 dark:hover:text-white'
                    }`}
                  >
                    Todos os {referenceDays.length || 30} Dias
                  </button>
                </div>
              </div>
            </div>

            {/* Render either Selected Day or All Days Stacked */}
            {isLoading && !spotForecast ? (
              <div className="rounded-3xl bg-white/95 dark:bg-[#072736] border border-sky-200 dark:border-cyan-800 p-12 text-center text-sm text-sky-800 dark:text-sky-300">
                Consultando modelos marítimos para {currentSpot.name}...
              </div>
            ) : showAllDaysStacked ? (
              <div className="space-y-8">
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
              <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
                Picos Favoritos em Fortaleza
              </h1>
              <p className="text-xs sm:text-sm text-sky-800 dark:text-sky-300">
                Resumo das suas praias favoritas para a data selecionada acima (
                {activeDay?.summary.dayOfWeekFull} ·{' '}
                {activeDay?.summary.dateFormatted})
              </p>
            </div>

            {favoriteIds.length === 0 ? (
              <div className="rounded-3xl bg-white/95 dark:bg-[#072736] border border-sky-200 dark:border-cyan-800 p-8 text-center space-y-4">
                <Star className="w-8 h-8 text-amber-500 mx-auto" />
                <div className="space-y-1">
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    Nenhuma praia selecionada nos favoritos
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-sky-200 max-w-md mx-auto">
                    Marque a estrela em qualquer uma das praias de Fortaleza
                    (Leste-Oeste, Iracema, Crush/Portão, Barra do Ceará ou Praia
                    do Futuro) para acompanhar rapidamente.
                  </p>
                </div>
                <button
                  onClick={() => setActiveTab('inicio')}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-sky-700 text-white dark:bg-emerald-500 dark:text-slate-950 font-semibold text-xs cursor-pointer"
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
                        className="rounded-3xl bg-white/95 dark:bg-[#072736]/95 border border-sky-200/90 dark:border-cyan-800/70 p-5 flex flex-col justify-between gap-4 shadow-2xs"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <div className="text-xs text-teal-800 dark:text-teal-400 font-mono">
                              {spot.neighborhood} · Fortaleza/CE
                            </div>
                            <h2 className="text-xl font-bold text-slate-900 dark:text-white mt-0.5">
                              {spot.name}
                            </h2>
                            <div className="text-xs text-slate-600 dark:text-sky-200 mt-0.5">
                              {spot.fitRuleSummary}
                            </div>
                          </div>

                          <button
                            onClick={(e) => handleToggleFavorite(spot.id, e)}
                            className="min-h-[40px] px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-[#051d29] border border-amber-200 dark:border-cyan-800 text-xs text-amber-800 dark:text-amber-300 font-medium flex items-center gap-1.5 cursor-pointer"
                          >
                            <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                            <span>Favorito</span>
                          </button>
                        </div>

                        {daySum && (
                          <div className="rounded-2xl bg-sky-50/90 dark:bg-[#051d29] border border-sky-200/80 dark:border-cyan-800/70 p-4 space-y-3">
                            <div className="flex items-center justify-between">
                              <span className="text-xs text-sky-800 dark:text-sky-300 font-semibold">
                                {daySum.dayOfWeekFull} ({daySum.dateFormatted})
                              </span>
                              <span
                                className={`text-xs font-semibold px-2.5 py-0.5 rounded-lg border ${getConditionBadgeStyle(
                                  daySum.overallCondition
                                )}`}
                              >
                                {daySum.overallCondition}
                              </span>
                            </div>

                            <div className="grid grid-cols-2 gap-2 text-xs font-mono">
                              <div>
                                <span className="text-sky-800 dark:text-sky-300 font-sans block">
                                  Melhores Horários
                                </span>
                                <span className="text-sm font-bold text-emerald-800 dark:text-emerald-300">
                                  {daySum.sessionWindows
                                    .map((w) => w.timeRangeLabel)
                                    .join(' e ')}
                                </span>
                              </div>
                              <div>
                                <span className="text-sky-800 dark:text-sky-300 font-sans block">
                                  Potência & Swell
                                </span>
                                <span className="text-sm font-bold text-slate-900 dark:text-white">
                                  {daySum.predominantWaveEnergyKj} kJ •{' '}
                                  {daySum.predominantSwellDirection} (
                                  {daySum.predominantPeriod}s)
                                </span>
                              </div>
                            </div>

                            <p className="text-xs text-slate-700 dark:text-sky-100/90 leading-relaxed">
                              {daySum.spotFitDiagnosis}
                            </p>
                          </div>
                        )}

                        <button
                          onClick={() => handleSelectSpot(spot.id, true, true)}
                          className="w-full min-h-[44px] rounded-xl bg-sky-700 hover:bg-sky-800 text-white dark:bg-emerald-500 dark:hover:bg-emerald-400 dark:text-slate-950 font-semibold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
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
      <footer className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 border-t border-sky-200/80 dark:border-cyan-900/60 text-xs text-sky-900/75 dark:text-sky-300/70 flex flex-col sm:flex-row items-center justify-between gap-3">
        <div>
          FortalSurf Web + PWA · Previsão de 30 Dias para Fortaleza/CE
          (Leste-Oeste, Iracema, Crush/Portão, Barra do Ceará e Praia do Futuro)
        </div>
        <div className="font-mono">
          Atualização Automática ao Recarregar · Modo Offline Ativo
        </div>
      </footer>

      {/* Mobile Fixed Bottom Navigation Bar */}
      <nav
        aria-label="Navegação principal mobile"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-white/95 dark:bg-[#041e2b]/95 backdrop-blur-md border-t border-sky-200 dark:border-cyan-900/70 grid grid-cols-5 items-center px-2"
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
              className={`min-h-[48px] flex flex-col items-center justify-center rounded-xl transition-colors cursor-pointer ${
                isActive
                  ? 'text-zinc-950 dark:text-teal-400 font-semibold'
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
