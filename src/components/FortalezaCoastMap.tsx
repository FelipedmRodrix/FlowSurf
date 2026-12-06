import React from 'react';
import {ArrowRight} from 'lucide-react';
import type {FortalezaSpot, SpotForecastResponse} from '../types/surf.ts';
import {formatKnots} from '../engine/math.ts';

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
    icarai: {x: 68, y: 196, labelOffsetY: -44},
    'barra-do-ceara': {x: 158, y: 204, labelOffsetY: 40},
    'leste-oeste': {x: 268, y: 210, labelOffsetY: -46},
    iracema: {x: 392, y: 218, labelOffsetY: 40},
    portao: {x: 652, y: 220, labelOffsetY: -46},
    futuro: {x: 735, y: 298, labelOffsetY: 42},
  };

  const selectedForecast =
    overviewForecasts.find((f) => f.spot.id === selectedSpotId) ||
    overviewForecasts[0];

  const activeSpot = spots.find((s) => s.id === selectedSpotId) || spots[0];

  return (
    <div className="space-y-5">
      <div className="rounded-xl bg-[#faf7f2] dark:bg-[#22252a] border border-[#ded6c6] dark:border-zinc-800 p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
          <div>
            <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
              Carta Costeira dos Picos — Fortaleza/CE
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Geometria costeira, batimetria rasa e incidência de ondulação e
              vento no litoral de Fortaleza
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs text-zinc-500 dark:text-zinc-400 font-mono">
            <span>Lat: 03°43&apos;S</span>
            <span>·</span>
            <span>Lon: 38°30&apos;W</span>
          </div>
        </div>

        {/* Interactive Coastal Vector Map of Fortaleza */}
        <div className="w-full overflow-x-auto rounded-lg border border-[#dcd3c2] dark:border-zinc-800 bg-[#171b20]">
          <svg
            viewBox="0 0 860 390"
            className="w-full min-w-[640px] h-auto select-none"
          >
            {/* Ocean background */}
            <rect width="860" height="390" fill="#171b20" />

            {/* Subtle bathymetry & lat/lon grid lines */}
            {[70, 140, 210, 280].map((y) => (
              <line
                key={y}
                x1={0}
                y1={y}
                x2={860}
                y2={y}
                stroke="#262c34"
                strokeDasharray="3 5"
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
                stroke="#262c34"
                strokeDasharray="3 5"
                strokeWidth="0.75"
              />
            ))}

            {/* Bathymetry contour curve */}
            <path
              d="M 0 130 Q 250 135 510 120 Q 640 112 860 225"
              fill="none"
              stroke="#64748b"
              strokeOpacity="0.35"
              strokeWidth="1.25"
              strokeDasharray="5 5"
            />
            <text
              x="40"
              y="120"
              className="fill-zinc-500 text-[10px] font-mono"
            >
              ISÓBATA 10m — OCEANO ATLÂNTICO EQUATORIAL
            </text>

            {/* Fortaleza Landmass & Mucuripe Promontory */}
            <path
              d="M 0 210 Q 120 202 260 212 Q 390 222 490 225 Q 555 215 595 190 L 620 185 Q 645 210 680 255 Q 740 312 860 365 L 860 390 L 0 390 Z"
              fill="#22252a"
              stroke="#52525b"
              strokeWidth="1.5"
            />

            {/* Espigões / Jetties in Fortaleza */}
            <line
              x1="140"
              y1="206"
              x2="145"
              y2="188"
              stroke="#71717a"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <line
              x1="170"
              y1="207"
              x2="175"
              y2="189"
              stroke="#71717a"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <line
              x1="345"
              y1="216"
              x2="352"
              y2="192"
              stroke="#a1a1aa"
              strokeWidth="3"
              strokeLinecap="round"
            />
            <line
              x1="624"
              y1="194"
              x2="646"
              y2="174"
              stroke="#a1a1aa"
              strokeWidth="3.5"
              strokeLinecap="round"
            />
            <text
              x="535"
              y="182"
              textAnchor="middle"
              className="fill-zinc-400 text-[10px] font-mono"
            >
              Ponta do Mucuripe
            </text>
            <text
              x="310"
              y="345"
              className="fill-zinc-500 text-xs font-mono tracking-widest"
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
                  rx="6"
                  fill="#1e2228"
                  stroke="#3f3f46"
                />
                <text
                  x="-90"
                  y="-4"
                  className="fill-zinc-400 text-[10px] font-mono"
                >
                  ONDULAÇÃO (SWELL):{' '}
                  {selectedForecast.currentCondition.swellDirectionCardinal} (
                  {selectedForecast.currentCondition.swellDirectionDeg}°)
                </text>
                <text
                  x="-90"
                  y="12"
                  className="fill-zinc-100 text-[11px] font-mono font-semibold"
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
                  rx="6"
                  fill="#1e2228"
                  stroke="#3f3f46"
                />
                <text
                  x="-90"
                  y="-4"
                  className="fill-zinc-400 text-[10px] font-mono"
                >
                  VENTO ATUAL:{' '}
                  {selectedForecast.currentCondition.windDirectionCardinal} (
                  {selectedForecast.currentCondition.windDirectionDeg}°)
                </text>
                <text
                  x="-90"
                  y="12"
                  className="fill-zinc-100 text-[11px] font-mono font-semibold"
                >
                  {formatKnots(selectedForecast.currentCondition.windSpeed)} (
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
                      r="17"
                      fill="#f8fafc"
                      fillOpacity="0.12"
                      stroke="#e2e8f0"
                      strokeWidth="1.25"
                    />
                  )}
                  <circle
                    cx={pos.x}
                    cy={pos.y}
                    r={isSelected ? 7.5 : 6}
                    fill={isSelected ? '#f8fafc' : '#94a3b8'}
                    stroke="#141517"
                    strokeWidth="2"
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
                      rx="6"
                      fill={isSelected ? '#272a30' : '#1b1e23'}
                      stroke={isSelected ? '#e2e8f0' : '#3f3f46'}
                      strokeWidth={isSelected ? '1.25' : '1'}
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
                      className="fill-zinc-400 text-[10px] font-mono"
                    >
                      {curr
                        ? `${curr.waveHeight.toFixed(1).replace('.', ',')}m · ${curr.swellPeriod.toFixed(0)}s · ${curr.condition}`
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
      <div className="rounded-xl bg-[#faf7f2] dark:bg-[#22252a] border border-[#ded6c6] dark:border-zinc-800 p-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs text-zinc-500 dark:text-zinc-400 font-mono">
              {activeSpot.neighborhood} · Fortaleza/CE ·{' '}
              {activeSpot.lat.toFixed(4)}° S, {activeSpot.lon.toFixed(4)}° W
            </div>
            <h3 className="text-xl font-semibold text-zinc-900 dark:text-zinc-100">
              {activeSpot.name}
            </h3>
            <p className="text-sm text-zinc-700 dark:text-zinc-300 max-w-2xl">
              {activeSpot.description}
            </p>
          </div>

          <button
            onClick={() => onOpenFullForecast(activeSpot.id)}
            className="min-h-[42px] px-4 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-[#faf7f2] dark:bg-zinc-200 dark:hover:bg-white dark:text-zinc-950 font-medium text-xs flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>Ver Previsão por Dia e Horário</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <div className="mt-5 pt-4 border-t border-[#ded6c6] dark:border-zinc-800 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div className="space-y-0.5">
            <span className="text-zinc-500 dark:text-zinc-400 block">
              Orientação Costeira
            </span>
            <p className="font-mono text-zinc-900 dark:text-zinc-100 font-medium">
              Face {activeSpot.coastalOrientationCardinal} (
              {activeSpot.coastalOrientationDeg}°) · Abrigo:{' '}
              {Math.round(activeSpot.jettyProtection * 100)}%
            </p>
          </div>

          <div className="space-y-0.5">
            <span className="text-zinc-500 dark:text-zinc-400 block">
              Janela Ideal de Swell
            </span>
            <p className="font-mono text-zinc-900 dark:text-zinc-100 font-medium">
              {activeSpot.idealSwellDirections.join(' · ')} (
              {activeSpot.idealTide})
            </p>
          </div>

          <div className="space-y-0.5">
            <span className="text-zinc-500 dark:text-zinc-400 block">
              Quadrante de Vento Favorável
            </span>
            <p className="font-mono text-zinc-900 dark:text-zinc-100 font-medium">
              {activeSpot.idealWindDirections.join(' · ')} ·{' '}
              {activeSpot.bottomType}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
