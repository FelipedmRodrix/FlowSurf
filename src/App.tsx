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
    return 'dark';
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
        theme === 'dark' ? '#141517' : '#f5f0e6'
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
    <div className="min-h-screen bg-[#f5f0e6] dark:bg-[#141517] text-zinc-900 dark:text-zinc-100 pb-24 md:pb-12 flex flex-col transition-colors duration-150">
      {/* Top Bar following the strict 3-zone contract */}
      <header className="sticky top-0 z-30 h-14 bg-[#f5f0e6]/90 dark:bg-[#141517]/90 backdrop-blur-md border-b border-[#dcd3c2] dark:border-zinc-800 px-4 sm:px-6 flex items-center justify-between gap-8">
        {/* Zone 1: Single text element wordmark */}
        <a
          href="#inicio"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('inicio');
          }}
          className="text-lg font-bold tracking-tight text-zinc-900 dark:text-white whitespace-nowrap shrink-0"
        >
          FortalSurf
        </a>

        {/* Zone 2: 5 concise single-line text navigation links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-zinc-600 dark:text-zinc-300">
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
                  ? 'text-zinc-950 dark:text-white border-zinc-900 dark:border-teal-400 font-semibold'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white border-transparent'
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
      <div className="bg-[#ebe4d5] dark:bg-[#1b1c1f] border-b border-[#dcd3c2] dark:border-zinc-800 px-4 sm:px-6 py-2.5">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          {/* Cache & Last Updated Status */}
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            {!isOnline || cacheReason === 'offline' ? (
              <span className="flex items-center gap-1.5 text-amber-800 dark:text-amber-300 font-medium">
                <WifiOff className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400 shrink-0" />
                <span>Modo Offline — Dados Exibidos do Cache Local</span>
              </span>
            ) : isFromCache ? (
              <span className="flex items-center gap-1.5 text-teal-800 dark:text-teal-300 font-medium">
                <Database className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                <span>Dados em Cache Validado (Atualização Automática)</span>
              </span>
            ) : (
              <span className="flex items-center gap-1.5 text-emerald-800 dark:text-emerald-300 font-medium">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>Previsão Atualizada Automaticamente</span>
              </span>
            )}

            <span className="text-zinc-400 dark:text-zinc-600">·</span>

            <span className="text-zinc-700 dark:text-zinc-300 font-mono">
              Última atualização:{' '}
              <strong className="text-zinc-950 dark:text-white">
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
              className="min-h-[36px] min-w-[36px] p-2 rounded-xl bg-[#faf7f2] dark:bg-zinc-900 border border-[#dcd3c2] dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white hover:bg-[#efe8da] dark:hover:bg-zinc-800 transition-colors cursor-pointer flex items-center justify-center shrink-0"
              aria-label={
                theme === 'dark'
                  ? 'Mudar para modo claro (Bege)'
                  : 'Mudar para modo escuro (Grafite)'
              }
              title={
                theme === 'dark'
                  ? 'Mudar para modo claro (Bege)'
                  : 'Mudar para modo escuro (Grafite)'
              }
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-zinc-800" />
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

        {/* 14-DAY DATE FILTER STRIP with Drag-to-Scroll and Left/Right Arrow Buttons */}
        <section
          aria-label="Filtro por data para os próximos 14 dias"
          className="space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
              <Calendar className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
              <span>
                Escolha a Data da Previsão (Arraste para o lado ou use as setas):
              </span>
            </div>
            {activeDay && (
              <span className="text-xs font-mono text-zinc-600 dark:text-zinc-400">
                Exibindo:{' '}
                <strong className="text-zinc-900 dark:text-white">
                  {activeDay.summary.dayOfWeekFull} (
                  {activeDay.summary.dateFormatted})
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
              className={`min-h-[48px] min-w-[40px] rounded-2xl border flex items-center justify-center transition-all shrink-0 ${
                canScrollDatesLeft
                  ? 'bg-[#faf7f2] dark:bg-[#202226] border-[#dcd3c2] dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 hover:bg-[#ebe4d5] dark:hover:bg-zinc-800 hover:border-zinc-400 dark:hover:border-zinc-700 cursor-pointer shadow-2xs'
                  : 'bg-[#faf7f2]/40 dark:bg-[#202226]/40 border-[#dcd3c2]/50 dark:border-zinc-800/50 text-zinc-400 dark:text-zinc-600 cursor-not-allowed opacity-50'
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
              className={`flex-1 flex items-center gap-2 overflow-x-auto no-scrollbar py-1 select-none ${
                isDraggingDates ? 'cursor-grabbing' : 'cursor-grab'
              }`}
            >
              {referenceDays.map((d, idx) => {
                const isSelected = idx === safeDayIndex;
                // Format label like "Hoje", "Amanhã", "04/12 Sexta", "05/12 Sábado"
                const firstWordOfDay =
                  d.summary.dayOfWeekFull.split('-')[0] ||
                  d.summary.dayOfWeekShort;
                // Compute the best condition across all Fortaleza spots on day idx
                const bestSummaryOnDayIdx = overviewForecasts
                  .map((f) => f.days?.[idx]?.summary)
                  .filter(Boolean)
                  .sort(
                    (a, b) =>
                      (b?.overallQualityScore || 0) -
                      (a?.overallQualityScore || 0)
                  )[0];
                const dayBestCondition =
                  bestSummaryOnDayIdx?.overallCondition ||
                  d.summary.overallCondition;

                const chipTitle =
                  idx === 0
                    ? 'Hoje'
                    : idx === 1
                      ? 'Amanhã'
                      : `${d.summary.dateFormatted} ${firstWordOfDay}`;
                const chipSubtitle =
                  idx === 0 || idx === 1
                    ? `${d.summary.dateFormatted} · ${dayBestCondition}`
                    : dayBestCondition;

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
                    className={`min-h-[48px] px-4 py-2 rounded-2xl border text-left transition-all shrink-0 flex flex-col justify-center ${
                      isDraggingDates ? 'cursor-grabbing' : 'cursor-pointer'
                    } ${
                      isSelected
                        ? 'bg-zinc-900 border-zinc-900 text-[#faf7f2] dark:bg-zinc-800 dark:border-teal-400 dark:text-white shadow-xs'
                        : 'bg-[#faf7f2] dark:bg-[#202226] border-[#dcd3c2] dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-zinc-400 dark:hover:border-zinc-700 hover:text-zinc-950 dark:hover:text-white'
                    }`}
                  >
                    <div className="text-xs font-bold whitespace-nowrap">
                      {chipTitle}
                    </div>
                    <div
                      className={`text-[11px] font-mono whitespace-nowrap mt-0.5 ${
                        isSelected
                          ? 'text-teal-300 dark:text-teal-300'
                          : 'text-zinc-500 dark:text-zinc-400'
                      }`}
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
              className={`min-h-[48px] min-w-[40px] rounded-2xl border flex items-center justify-center transition-all shrink-0 ${
                canScrollDatesRight
                  ? 'bg-[#faf7f2] dark:bg-[#202226] border-[#dcd3c2] dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 hover:bg-[#ebe4d5] dark:hover:bg-zinc-800 hover:border-zinc-400 dark:hover:border-zinc-700 cursor-pointer shadow-2xs'
                  : 'bg-[#faf7f2]/40 dark:bg-[#202226]/40 border-[#dcd3c2]/50 dark:border-zinc-800/50 text-zinc-400 dark:text-zinc-600 cursor-not-allowed opacity-50'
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
            <section className="rounded-3xl bg-[#faf7f2] dark:bg-[#202226] border border-[#dcd3c2] dark:border-zinc-800 p-5 sm:p-6 space-y-5 shadow-xs">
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
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-4 border-t border-[#dcd3c2] dark:border-zinc-800">
                  <div className="rounded-2xl bg-[#f1eadc] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 p-3.5">
                    <div className="text-xs text-zinc-600 dark:text-zinc-400 flex items-center gap-1.5">
                      <Compass className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                      <span>Maré no Dia</span>
                    </div>
                    <div className="text-sm font-bold text-zinc-900 dark:text-white font-mono mt-1">
                      {bestBeachOnSelectedDate.summary.tideSummary}
                    </div>
                    <div className="text-[11px] text-zinc-600 dark:text-zinc-400 mt-0.5">
                      Ciclo semidiurno (2 cheias / 2 secas)
                    </div>
                  </div>

                  <div className="rounded-2xl bg-[#f1eadc] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 p-3.5">
                    <div className="text-xs text-zinc-600 dark:text-zinc-400 flex items-center gap-1.5">
                      <Wind className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
                      <span>Vento no Dia</span>
                    </div>
                    <div className="text-sm font-bold text-zinc-900 dark:text-white font-mono mt-1">
                      {bestBeachOnSelectedDate.summary.predominantWindStrength}{' '}
                      (Mín {bestBeachOnSelectedDate.summary.minWindSpeed} km/h)
                    </div>
                    <div className="text-[11px] text-zinc-600 dark:text-zinc-400 mt-0.5">
                      {bestBeachOnSelectedDate.summary.predominantCurrent}
                    </div>
                  </div>

                  <div className="rounded-2xl bg-[#f1eadc] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 p-3.5">
                    <div className="text-xs text-zinc-600 dark:text-zinc-400 flex items-center gap-1.5">
                      <Gauge className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                      <span>Potência da Onda</span>
                    </div>
                    <div className="text-sm font-bold text-zinc-900 dark:text-white font-mono mt-1">
                      {
                        bestBeachOnSelectedDate.summary
                          .predominantWavePowerLabel
                      }{' '}
                      ({bestBeachOnSelectedDate.summary.predominantWaveEnergyKj}{' '}
                      kJ)
                    </div>
                    <div className="text-[11px] text-zinc-600 dark:text-zinc-400 font-mono mt-0.5">
                      Ondas de{' '}
                      {bestBeachOnSelectedDate.summary.predominantWaveHeight
                        .toFixed(1)
                        .replace('.', ',')}
                      m
                    </div>
                  </div>

                  <div className="rounded-2xl bg-[#f1eadc] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 p-3.5">
                    <div className="text-xs text-zinc-600 dark:text-zinc-400 flex items-center gap-1.5">
                      <Waves className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                      <span>Direção do Swell</span>
                    </div>
                    <div className="text-sm font-bold text-zinc-900 dark:text-white font-mono mt-1 flex items-center gap-1.5">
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
                    <div className="text-[11px] text-zinc-600 dark:text-zinc-400 font-mono mt-0.5">
                      Pico de período:{' '}
                      {bestBeachOnSelectedDate.summary.bestSwellPeriod}s
                    </div>
                  </div>
                </div>
              )}
            </section>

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
                      className={`rounded-3xl bg-[#faf7f2] dark:bg-[#202226] border p-5 transition-all ${
                        isBestOfTheDay
                          ? 'border-emerald-600/50 dark:border-emerald-500/50 shadow-xs'
                          : isSelectedSpot
                            ? 'border-zinc-900 dark:border-teal-400/60'
                            : 'border-[#dcd3c2] dark:border-zinc-800'
                      }`}
                    >
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                        {/* Left: Beach Name, Condition Badge, Rule Fit & Diagnosis */}
                        <div className="space-y-2 flex-1">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <h3 className="text-lg sm:text-xl font-bold text-zinc-900 dark:text-white">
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
                              <span className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-emerald-600/15 text-emerald-900 dark:text-emerald-300 border border-emerald-600/30 flex items-center gap-1">
                                <Sparkles className="w-3.5 h-3.5" />
                                Melhor Pico do Dia
                              </span>
                            )}

                            <button
                              onClick={(e) => handleToggleFavorite(spot.id, e)}
                              className="ml-auto lg:ml-0 p-1.5 rounded-lg text-zinc-500 hover:text-amber-500 cursor-pointer"
                              title="Favoritar pico"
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

                          {/* Exact rule for this spot */}
                          <div className="text-xs font-medium text-teal-800 dark:text-teal-300">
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
                                className={`rounded-2xl px-4 py-3 border min-w-[185px] flex flex-col justify-between ${
                                  summary.isLowQualityDay
                                    ? 'bg-rose-500/10 dark:bg-rose-950/25 border-rose-600/30 dark:border-rose-500/30'
                                    : 'bg-emerald-600/10 dark:bg-emerald-950/30 border-emerald-600/30 dark:border-emerald-500/30'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
                                  <span className="flex items-center gap-1">
                                    <Clock
                                      className={`w-3.5 h-3.5 ${
                                        summary.isLowQualityDay
                                          ? 'text-rose-700 dark:text-rose-400'
                                          : 'text-teal-700 dark:text-teal-400'
                                      }`}
                                    />
                                    {summary.maxWaveHeight < 0.5
                                      ? `Sem Onda (${win.periodLabel})`
                                      : summary.isLowQualityDay
                                        ? `Janela Fraca (${win.periodLabel})`
                                        : `Melhor Horário (${win.periodLabel})`}
                                  </span>
                                </div>
                                <div className="text-base font-bold text-zinc-900 dark:text-white font-mono tabular-nums mt-1">
                                  {win.timeRangeLabel}
                                </div>
                                <div className="text-[11px] text-zinc-600 dark:text-zinc-400 font-mono mt-0.5">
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
                        <div className="mt-4 pt-3.5 border-t border-[#dcd3c2] dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs flex-1">
                            <div className="bg-[#f1eadc] dark:bg-[#1a1c20] rounded-xl px-3 py-2 border border-[#dcd3c2] dark:border-zinc-800/80">
                              <span className="text-zinc-500 dark:text-zinc-400 block text-[11px]">
                                1. Maré no Melhor Horário
                              </span>
                              <span className="font-mono font-bold text-zinc-900 dark:text-white">
                                {summary.sessionWindows[0]
                                  ? `${summary.sessionWindows[0].tideHeight.toFixed(1).replace('.', ',')}m (${summary.sessionWindows[0].tideState})`
                                  : summary.tideSummary}
                              </span>
                            </div>

                            <div className="bg-[#f1eadc] dark:bg-[#1a1c20] rounded-xl px-3 py-2 border border-[#dcd3c2] dark:border-zinc-800/80">
                              <span className="text-zinc-500 dark:text-zinc-400 block text-[11px]">
                                2. Vento
                              </span>
                              <span className="font-mono font-bold text-zinc-900 dark:text-white">
                                {summary.predominantWindStrength} (
                                {summary.minWindSpeed} km/h)
                              </span>
                            </div>

                            <div className="bg-[#f1eadc] dark:bg-[#1a1c20] rounded-xl px-3 py-2 border border-[#dcd3c2] dark:border-zinc-800/80">
                              <span className="text-zinc-500 dark:text-zinc-400 block text-[11px]">
                                3. Potência da Onda
                              </span>
                              <span className="font-mono font-bold text-zinc-900 dark:text-white">
                                {summary.predominantWaveEnergyKj} kJ (
                                {summary.predominantWaveHeight
                                  .toFixed(1)
                                  .replace('.', ',')}
                                m)
                              </span>
                            </div>

                            <div className="bg-[#f1eadc] dark:bg-[#1a1c20] rounded-xl px-3 py-2 border border-[#dcd3c2] dark:border-zinc-800/80">
                              <span className="text-zinc-500 dark:text-zinc-400 block text-[11px]">
                                4. Direção do Swell
                              </span>
                              <span className="font-mono font-bold text-zinc-900 dark:text-white">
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
                                ? 'bg-teal-700 text-white dark:bg-teal-500 dark:text-zinc-950'
                                : 'bg-zinc-900 hover:bg-zinc-800 text-[#faf7f2] dark:bg-zinc-800 dark:hover:bg-zinc-700 dark:text-white'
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
                    className="rounded-3xl bg-[#faf7f2] dark:bg-[#202226] border border-[#dcd3c2] dark:border-zinc-800 overflow-hidden flex flex-col justify-between"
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
                          <span className="px-3 py-1 rounded-lg bg-zinc-950/80 backdrop-blur-md text-xs font-mono text-teal-300 border border-zinc-800">
                            {spot.neighborhood} · Fortaleza/CE
                          </span>

                          <button
                            onClick={(e) => handleToggleFavorite(spot.id, e)}
                            className="min-h-[40px] min-w-[40px] rounded-xl bg-zinc-950/80 backdrop-blur-md border border-zinc-800 flex items-center justify-center text-white cursor-pointer"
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
                            <span className="text-xs font-semibold px-3 py-1 rounded-lg border bg-zinc-900/90 text-white border-zinc-700">
                              {selectedDaySummary.dateFormatted}:{' '}
                              {selectedDaySummary.overallCondition}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="p-5 space-y-4">
                        <div className="rounded-2xl bg-teal-600/10 dark:bg-teal-950/35 border border-teal-600/30 dark:border-teal-500/30 p-3.5 text-xs text-teal-950 dark:text-teal-200">
                          <strong>Regra Principal do Pico:</strong>{' '}
                          {spot.fitRuleSummary}
                        </div>

                        <p className="text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed">
                          {spot.description}
                        </p>

                        <div className="grid grid-cols-2 gap-3 text-xs bg-[#f1eadc] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 rounded-2xl p-3.5">
                          <div>
                            <span className="text-zinc-600 dark:text-zinc-400 block">
                              Maré Ideal
                            </span>
                            <span className="font-semibold text-zinc-900 dark:text-white">
                              {spot.idealTide}
                            </span>
                          </div>
                          <div>
                            <span className="text-zinc-600 dark:text-zinc-400 block">
                              Regra de Vento
                            </span>
                            <span className="font-semibold text-amber-800 dark:text-amber-300">
                              {spot.idealWindRule}
                            </span>
                          </div>
                          <div>
                            <span className="text-zinc-600 dark:text-zinc-400 block">
                              Direção Ideal do Swell
                            </span>
                            <span className="font-mono font-semibold text-emerald-800 dark:text-emerald-300">
                              {spot.idealSwellDirections.join(' · ')}
                            </span>
                          </div>
                          <div>
                            <span className="text-zinc-600 dark:text-zinc-400 block">
                              Tipo de Fundo
                            </span>
                            <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                              {spot.bottomType}
                            </span>
                          </div>
                        </div>

                        <div className="space-y-1.5 text-xs">
                          <div className="font-semibold text-zinc-900 dark:text-zinc-200">
                            Comportamento Local:
                          </div>
                          <ul className="space-y-1 text-zinc-600 dark:text-zinc-400 list-disc list-inside">
                            {spot.localTips.map((tip, i) => (
                              <li key={i}>{tip}</li>
                            ))}
                          </ul>
                        </div>

                        <div className="flex items-start gap-2 text-xs text-amber-900 dark:text-amber-300/90 bg-amber-500/15 dark:bg-amber-950/30 border border-amber-600/30 dark:border-amber-500/25 rounded-xl p-3">
                          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
                          <span>
                            <strong>Atenção:</strong> {spot.hazards.join(' • ')}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="px-5 pb-5 pt-2 flex items-center justify-between gap-3">
                      {selectedDaySummary && (
                        <div className="text-xs text-zinc-600 dark:text-zinc-400">
                          Melhor janela ({selectedDaySummary.dateFormatted}):{' '}
                          <strong className="text-emerald-800 dark:text-emerald-300 font-mono">
                            {selectedDaySummary.bestTimeWindow}
                          </strong>
                        </div>
                      )}
                      <button
                        onClick={() => handleSelectSpot(spot.id, true, true)}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-[#faf7f2] dark:bg-teal-500 dark:hover:bg-teal-400 dark:text-zinc-950 font-semibold text-xs flex items-center gap-2 transition-colors cursor-pointer ml-auto"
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
                <h1 className="text-2xl font-bold text-zinc-900 dark:text-white">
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
                          ? 'bg-zinc-900 text-[#faf7f2] border-zinc-900 dark:bg-teal-500 dark:text-zinc-950 dark:border-teal-400'
                          : 'bg-[#faf7f2] dark:bg-[#202226] border-[#dcd3c2] dark:border-zinc-800 text-zinc-700 dark:text-zinc-300'
                      }`}
                    >
                      {spot.shortName}
                    </button>
                  ))}
                </div>

                <div className="flex items-center p-1 rounded-xl bg-[#ebe4d5] dark:bg-[#202226] border border-[#dcd3c2] dark:border-zinc-800">
                  <button
                    onClick={() => setShowAllDaysStacked(false)}
                    className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      !showAllDaysStacked
                        ? 'bg-zinc-900 text-[#faf7f2] dark:bg-zinc-200 dark:text-zinc-950'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                    }`}
                  >
                    Dia Selecionado
                  </button>
                  <button
                    onClick={() => setShowAllDaysStacked(true)}
                    className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      showAllDaysStacked
                        ? 'bg-zinc-900 text-[#faf7f2] dark:bg-zinc-200 dark:text-zinc-950'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                    }`}
                  >
                    Todos os 14 Dias
                  </button>
                </div>
              </div>
            </div>

            {/* Render either Selected Day or All Days Stacked */}
            {isLoading && !spotForecast ? (
              <div className="rounded-3xl bg-[#faf7f2] dark:bg-[#202226] border border-[#dcd3c2] dark:border-zinc-800 p-12 text-center text-sm text-zinc-600 dark:text-zinc-400">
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
              <h1 className="text-2xl font-bold text-zinc-900 dark:text-white">
                Picos Favoritos em Fortaleza
              </h1>
              <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400">
                Resumo das suas praias favoritas para a data selecionada acima (
                {activeDay?.summary.dayOfWeekFull} ·{' '}
                {activeDay?.summary.dateFormatted})
              </p>
            </div>

            {favoriteIds.length === 0 ? (
              <div className="rounded-3xl bg-[#faf7f2] dark:bg-[#202226] border border-[#dcd3c2] dark:border-zinc-800 p-8 text-center space-y-4">
                <Star className="w-8 h-8 text-zinc-500 mx-auto" />
                <div className="space-y-1">
                  <h3 className="text-base font-bold text-zinc-900 dark:text-white">
                    Nenhuma praia selecionada nos favoritos
                  </h3>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400 max-w-md mx-auto">
                    Marque a estrela em qualquer uma das praias de Fortaleza
                    (Leste-Oeste, Iracema, Crush/Portão, Barra do Ceará ou Praia
                    do Futuro) para acompanhar rapidamente.
                  </p>
                </div>
                <button
                  onClick={() => setActiveTab('inicio')}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-zinc-900 text-[#faf7f2] dark:bg-teal-500 dark:text-zinc-950 font-semibold text-xs cursor-pointer"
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
                        className="rounded-3xl bg-[#faf7f2] dark:bg-[#202226] border border-[#dcd3c2] dark:border-zinc-800 p-5 flex flex-col justify-between gap-4"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <div className="text-xs text-teal-800 dark:text-teal-400 font-mono">
                              {spot.neighborhood} · Fortaleza/CE
                            </div>
                            <h2 className="text-xl font-bold text-zinc-900 dark:text-white mt-0.5">
                              {spot.name}
                            </h2>
                            <div className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">
                              {spot.fitRuleSummary}
                            </div>
                          </div>

                          <button
                            onClick={(e) => handleToggleFavorite(spot.id, e)}
                            className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#ebe4d5] dark:bg-zinc-900 border border-[#dcd3c2] dark:border-zinc-800 text-xs text-amber-800 dark:text-amber-300 font-medium flex items-center gap-1.5 cursor-pointer"
                          >
                            <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                            <span>Favorito</span>
                          </button>
                        </div>

                        {daySum && (
                          <div className="rounded-2xl bg-[#f1eadc] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 p-4 space-y-3">
                            <div className="flex items-center justify-between">
                              <span className="text-xs text-zinc-600 dark:text-zinc-400 font-semibold">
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
                                <span className="text-zinc-600 dark:text-zinc-400 font-sans block">
                                  Melhores Horários
                                </span>
                                <span className="text-sm font-bold text-emerald-800 dark:text-emerald-300">
                                  {daySum.sessionWindows
                                    .map((w) => w.timeRangeLabel)
                                    .join(' e ')}
                                </span>
                              </div>
                              <div>
                                <span className="text-zinc-600 dark:text-zinc-400 font-sans block">
                                  Potência & Swell
                                </span>
                                <span className="text-sm font-bold text-zinc-900 dark:text-white">
                                  {daySum.predominantWaveEnergyKj} kJ •{' '}
                                  {daySum.predominantSwellDirection} (
                                  {daySum.predominantPeriod}s)
                                </span>
                              </div>
                            </div>

                            <p className="text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed">
                              {daySum.spotFitDiagnosis}
                            </p>
                          </div>
                        )}

                        <button
                          onClick={() => handleSelectSpot(spot.id, true, true)}
                          className="w-full min-h-[44px] rounded-xl bg-zinc-900 hover:bg-zinc-800 text-[#faf7f2] dark:bg-teal-500 dark:hover:bg-teal-400 dark:text-zinc-950 font-semibold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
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
      <footer className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 border-t border-[#dcd3c2] dark:border-zinc-800/80 text-xs text-zinc-600 dark:text-zinc-500 flex flex-col sm:flex-row items-center justify-between gap-3">
        <div>
          FortalSurf Web + PWA · Previsão de 14 Dias para Fortaleza/CE
          (Leste-Oeste, Iracema, Crush/Portão, Barra do Ceará e Praia do Futuro)
        </div>
        <div className="font-mono">
          Atualização Automática ao Recarregar · Modo Offline Ativo
        </div>
      </footer>

      {/* Mobile Fixed Bottom Navigation Bar */}
      <nav
        aria-label="Navegação principal mobile"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-[#faf7f2]/95 dark:bg-[#18191c]/95 backdrop-blur-md border-t border-[#dcd3c2] dark:border-zinc-800 grid grid-cols-5 items-center px-2"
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
