import React from 'react';
import {MapPin, Compass, Waves, Wind, ArrowRight} from 'lucide-react';
import {FortalezaSpot, SpotForecastResponse} from '../types/surf.ts';

interface FortalezaCoastMapProps {
  spots: FortalezaSpot[];
  overviewForecasts: SpotForecastResponse[];
  selectedSpotId: string;
  onSelectSpot: (spotId: string) => void;
  onOpenFullForecast: (spotId: string) => void;
}

export const FortalezaCoastMap: React.FC<FortalezaCoastMapProps> = ({
  spots,
  overviewForecasts,
  selectedSpotId,
  onSelectSpot,
  onOpenFullForecast,
}) => {
  const spotMapPositions: Record<
    string,
    {x: number; y: number; labelOffsetY: number}
  > = {
    'barra-do-ceara': {x: 68, y: 198, labelOffsetY: -44},
    'leste-oeste': {x: 195, y: 207, labelOffsetY: 38},
    iracema: {x: 345, y: 215, labelOffsetY: -46},
    crush: {x: 455, y: 222, labelOffsetY: 38},
    futuro: {x: 725, y: 295, labelOffsetY: -46},
  };

  const selectedForecast =
    overviewForecasts.find((f) => f.spot.id === selectedSpotId) ||
    overviewForecasts[0];

  const activeSpot = spots.find((s) => s.id === selectedSpotId) || spots[0];

  return (
    <div className="space-y-5">
      <div className="rounded-2xl bg-white/95 dark:bg-[#072736]/95 border border-sky-200/90 dark:border-cyan-800/70 p-5 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
          <div>
            <h2 className="text-lg font-bold text-zinc-900 dark:text-white">
              Mapa Costeiro dos Picos — Fortaleza/CE
            </h2>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              Cobertura exclusiva do litoral de Fortaleza: geometria costeira,
              incidência do swell e direção do vento em tempo real
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs text-zinc-600 dark:text-zinc-300 font-mono">
            <span>Lat: 03°43&apos;S</span>
            <span>·</span>
            <span>Lon: 38°30&apos;W</span>
          </div>
        </div>

        {/* Interactive Coastal Vector Map of Fortaleza */}
        <div className="w-full overflow-x-auto rounded-xl border border-[#dcd3c2] dark:border-zinc-800 bg-[#181b1f]">
          <svg
            viewBox="0 0 860 390"
            className="w-full min-w-[640px] h-auto select-none"
          >
            <defs>
              <linearGradient id="oceanGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#14171a" />
                <stop offset="65%" stopColor="#1a2129" />
                <stop offset="100%" stopColor="#1f2933" />
              </linearGradient>
              <linearGradient id="landGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#2c2e33" />
                <stop offset="100%" stopColor="#202226" />
              </linearGradient>
            </defs>

            {/* Ocean background */}
            <rect width="860" height="390" fill="url(#oceanGrad)" />

            {/* Subtle bathymetry & lat/lon grid lines */}
            {[70, 140, 210, 280].map((y) => (
              <line
                key={y}
                x1={0}
                y1={y}
                x2={860}
                y2={y}
                stroke="#2e323b"
                strokeDasharray="4 6"
                strokeWidth="0.75"
              />
            ))}
            {[150, 300, 450, 600, 750].map((x) => (
              <line
                key={x}
                x1={x}
                y1={0}
                x2={x}
                y2={390}
                stroke="#2e323b"
                strokeDasharray="4 6"
                strokeWidth="0.75"
              />
            ))}

            {/* Bathymetry contour curve */}
            <path
              d="M 0 130 Q 250 135 510 120 Q 640 112 860 225"
              fill="none"
              stroke="#14b8a6"
              strokeOpacity="0.3"
              strokeWidth="1.5"
              strokeDasharray="6 6"
            />
            <text
              x="40"
              y="120"
              className="fill-teal-400/50 text-[10px] font-mono"
            >
              ISÓBATA 10m — OCEANO ATLÂNTICO EQUATORIAL
            </text>

            {/* Fortaleza Landmass & Mucuripe Promontory */}
            <path
              d="M 0 210 Q 120 202 260 212 Q 390 222 490 225 Q 555 215 595 190 L 620 185 Q 645 210 680 255 Q 740 312 860 365 L 860 390 L 0 390 Z"
              fill="url(#landGrad)"
              stroke="#d6cbb5"
              strokeOpacity="0.45"
              strokeWidth="2"
            />

            {/* Espigões / Jetties in Fortaleza */}
            <line
              x1="140"
              y1="206"
              x2="145"
              y2="188"
              stroke="#71717a"
              strokeWidth="3"
              strokeLinecap="round"
            />
            <line
              x1="170"
              y1="207"
              x2="175"
              y2="189"
              stroke="#71717a"
              strokeWidth="3"
              strokeLinecap="round"
            />
            <line
              x1="345"
              y1="216"
              x2="352"
              y2="192"
              stroke="#a1a1aa"
              strokeWidth="3.5"
              strokeLinecap="round"
            />
            <line
              x1="448"
              y1="223"
              x2="458"
              y2="193"
              stroke="#a1a1aa"
              strokeWidth="4"
              strokeLinecap="round"
            />
            <text
              x="585"
              y="175"
              textAnchor="middle"
              className="fill-zinc-400 text-[10px] font-mono"
            >
              Ponta do Mucuripe
            </text>
            <text
              x="310"
              y="345"
              className="fill-zinc-500 text-sm font-bold tracking-widest"
            >
              FORTALEZA — CEARÁ
            </text>

            {/* Incoming Swell Vector Indicator */}
            {selectedForecast && (
              <g transform="translate(270, 62)">
                <rect
                  x="-105"
                  y="-24"
                  width="210"
                  height="48"
                  rx="10"
                  fill="#202226"
                  stroke="#3f3f46"
                />
                <text
                  x="-90"
                  y="-4"
                  className="fill-teal-400 text-[10px] font-mono font-semibold"
                >
                  ONDULAÇÃO (SWELL):{' '}
                  {selectedForecast.currentCondition.swellDirectionCardinal} (
                  {selectedForecast.currentCondition.swellDirectionDeg}°)
                </text>
                <text
                  x="-90"
                  y="12"
                  className="fill-zinc-200 text-[11px] font-mono"
                >
                  {selectedForecast.currentCondition.swellHeight
                    .toFixed(1)
                    .replace('.', ',')}
                  m @ {selectedForecast.currentCondition.swellPeriod.toFixed(0)}s
                </text>
              </g>
            )}

            {/* Trade Wind Vector Indicator */}
            {selectedForecast && (
              <g transform="translate(690, 82)">
                <rect
                  x="-105"
                  y="-24"
                  width="210"
                  height="48"
                  rx="10"
                  fill="#202226"
                  stroke="#3f3f46"
                />
                <text
                  x="-90"
                  y="-4"
                  className="fill-amber-400 text-[10px] font-mono font-semibold"
                >
                  VENTO ATUAL:{' '}
                  {selectedForecast.currentCondition.windDirectionCardinal} (
                  {selectedForecast.currentCondition.windDirectionDeg}°)
                </text>
                <text
                  x="-90"
                  y="12"
                  className="fill-zinc-200 text-[11px] font-mono"
                >
                  {selectedForecast.currentCondition.windSpeed} km/h (
                  {selectedForecast.currentCondition.windType})
                </text>
              </g>
            )}

            {/* Spot Markers */}
            {spots.map((spot) => {
              const pos = spotMapPositions[spot.id] || {
                x: 400,
                y: 220,
                labelOffsetY: -40,
              };
              const isSelected = spot.id === selectedSpotId;
              const forecast = overviewForecasts.find(
                (f) => f.spot.id === spot.id
              );
              const curr = forecast?.currentCondition;

              const strokeColor =
                curr?.condition === 'Excelente'
                  ? '#10b981'
                  : curr?.condition === 'Boa'
                    ? '#14b8a6'
                    : curr?.condition === 'Regular'
                      ? '#f59e0b'
                      : '#f43f5e';

              return (
                <g
                  key={spot.id}
                  onClick={() => onSelectSpot(spot.id)}
                  className="cursor-pointer"
                >
                  {isSelected && (
                    <circle
                      cx={pos.x}
                      cy={pos.y}
                      r="20"
                      fill={strokeColor}
                      fillOpacity="0.2"
                      stroke={strokeColor}
                      strokeWidth="1.5"
                    />
                  )}
                  <circle
                    cx={pos.x}
                    cy={pos.y}
                    r={isSelected ? 9 : 7}
                    fill={strokeColor}
                    stroke="#141517"
                    strokeWidth="2.5"
                  />

                  <g
                    transform={`translate(${pos.x}, ${
                      pos.y + pos.labelOffsetY
                    })`}
                  >
                    <rect
                      x="-74"
                      y="-18"
                      width="148"
                      height="38"
                      rx="8"
                      fill={isSelected ? '#272a30' : '#181a1e'}
                      stroke={isSelected ? '#14b8a6' : '#3f3f46'}
                      strokeWidth={isSelected ? '1.5' : '1'}
                    />
                    <text
                      x="0"
                      y="-2"
                      textAnchor="middle"
                      className={`text-[11px] font-semibold ${
                        isSelected ? 'fill-white' : 'fill-zinc-200'
                      }`}
                    >
                      {spot.name}
                    </text>
                    <text
                      x="0"
                      y="12"
                      textAnchor="middle"
                      className="fill-teal-300 text-[10px] font-mono"
                    >
                      {curr
                        ? `${curr.waveHeight.toFixed(1).replace('.', ',')}m • ${curr.swellPeriod.toFixed(0)}s • ${curr.condition}`
                        : `${spot.lat.toFixed(3)}, ${spot.lon.toFixed(3)}`}
                    </text>
                  </g>
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      {/* Selected Spot Technical Geolocation & Orientation Panel */}
      <div className="rounded-2xl bg-white/95 dark:bg-[#072736]/95 border border-sky-200/90 dark:border-cyan-800/70 p-5 shadow-2xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs text-teal-800 dark:text-teal-400 font-mono">
              <MapPin className="w-3.5 h-3.5" />
              <span>
                {activeSpot.neighborhood} • Fortaleza/CE • Coordenadas:{' '}
                {activeSpot.lat.toFixed(4)}° S, {activeSpot.lon.toFixed(4)}° W
              </span>
            </div>
            <h3 className="text-xl font-bold text-slate-900 dark:text-white">
              {activeSpot.name}
            </h3>
            <p className="text-sm text-slate-700 dark:text-sky-100/90 max-w-2xl">
              {activeSpot.description}
            </p>
          </div>

          <button
            onClick={() => onOpenFullForecast(activeSpot.id)}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-sky-700 hover:bg-sky-800 text-white dark:bg-emerald-500 dark:hover:bg-emerald-400 dark:text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>Ver Previsão por Dia e Horário</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <div className="mt-5 pt-4 border-t border-sky-100 dark:border-cyan-800/70 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div className="space-y-1">
            <span className="text-zinc-600 dark:text-zinc-400 flex items-center gap-1.5">
              <Compass className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
              Orientação Costeira
            </span>
            <p className="font-mono text-zinc-900 dark:text-zinc-100 font-semibold">
              Face {activeSpot.coastalOrientationCardinal} (
              {activeSpot.coastalOrientationDeg}°) • Abrigo:{' '}
              {Math.round(activeSpot.jettyProtection * 100)}%
            </p>
          </div>

          <div className="space-y-1">
            <span className="text-zinc-600 dark:text-zinc-400 flex items-center gap-1.5">
              <Waves className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
              Janela Ideal de Swell
            </span>
            <p className="font-mono text-zinc-900 dark:text-zinc-100 font-semibold">
              {activeSpot.idealSwellDirections.join(' · ')} (
              {activeSpot.idealTide})
            </p>
          </div>

          <div className="space-y-1">
            <span className="text-zinc-600 dark:text-zinc-400 flex items-center gap-1.5">
              <Wind className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
              Quadrante de Vento Favorável
            </span>
            <p className="font-mono text-zinc-900 dark:text-zinc-100 font-semibold">
              {activeSpot.idealWindDirections.join(' · ')} •{' '}
              {activeSpot.bottomType}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
