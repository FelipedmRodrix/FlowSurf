import type {FortalezaSpot} from '../types/surf.ts';
import {
  angleDiff,
  computeCombinedWaveEnergyKj,
  computeWaveEnergyKj,
  normalizeDeg,
} from './math.ts';

export interface WavePartitionInput {
  heightM: number | null | undefined;
  periodS: number | null | undefined;
  dirDeg: number | null | undefined;
}

export interface OffshoreWavePartitions {
  /** Combined significant wave height from model (fallback if partitions are missing) */
  totalWaveHeightM?: number | null;
  /** Mean wave period from model (fallback if partitions are missing) */
  totalWavePeriodS?: number | null;
  swell1: WavePartitionInput;
  swell2?: WavePartitionInput;
  windWave?: WavePartitionInput;
}

export interface OffshoreSpectrumResult {
  combinedWaveHeightM: number;
  dominantSwellHeightM: number;
  dominantSwellPeriodS: number;
  dominantSwellDirDeg: number;
  totalEnergyKj: number;
  swellEnergyKj: number;
  windWaveEnergyKj: number;
  isSecondarySwellDominant: boolean;
}

export interface NearshoreSpectrumResult {
  breakingWaveHeightM: number;
  dominantSwellHeightM: number;
  dominantSwellPeriodS: number;
  dominantSwellDirDeg: number;
  nearshoreWindWaveHeightM: number;
  nearshoreCleanSwellEnergyKj: number;
  nearshoreTotalEnergyKj: number;
  isShadowedByMucuripe: boolean;
}

/**
 * Canonical Fortaleza offshore marine anchor coordinate shared by the ocean map
 * and the coastal surf engine (exact Open-Meteo MFWAM/GFS-Wave point off Mucuripe).
 */
export const FORTALEZA_OFFSHORE_ANCHOR = {
  lat: -3.65,
  lon: -38.45,
} as const;

/**
 * Single source of truth for open-ocean multi-partition wave energy & dominant swell selection.
 * Used identically by BOTH the interactive Atlantic Swell Map and the Fortaleza forecast engine.
 *
 * Physics: E = (rho * g^2 / 16pi) * sum(H_i^2 * T_i^2) ≈ 1.9624 * sum(H_i^2 * T_i^2) [kJ/m].
 */
export function analyzeOffshoreSpectrum(
  input: OffshoreWavePartitions
): OffshoreSpectrumResult {
  const s1H = Math.max(0, Number(input.swell1.heightM ?? 0) || 0);
  const s1P = Math.max(0, Number(input.swell1.periodS ?? 0) || 0);
  const s1D =
    input.swell1.dirDeg !== null &&
    input.swell1.dirDeg !== undefined &&
    Number.isFinite(Number(input.swell1.dirDeg))
      ? normalizeDeg(Number(input.swell1.dirDeg))
      : 70;

  const s2H = Math.max(0, Number(input.swell2?.heightM ?? 0) || 0);
  const s2P = Math.max(0, Number(input.swell2?.periodS ?? 0) || 0);
  const s2D =
    input.swell2?.dirDeg !== null &&
    input.swell2?.dirDeg !== undefined &&
    Number.isFinite(Number(input.swell2.dirDeg))
      ? normalizeDeg(Number(input.swell2.dirDeg))
      : 350;

  const wwH = Math.max(0, Number(input.windWave?.heightM ?? 0) || 0);
  const wwP = Math.max(0, Number(input.windWave?.periodS ?? 0) || 0);

  const hasPartitions = s1H > 0 && s1P > 0;
  const e1 = computeWaveEnergyKj(s1H, s1P);
  const e2 = computeWaveEnergyKj(s2H, s2P);
  const eWw = computeWaveEnergyKj(wwH, wwP);

  const swellEnergyKj = hasPartitions
    ? computeCombinedWaveEnergyKj([
        {heightM: s1H, periodS: s1P},
        {heightM: s2H, periodS: s2P},
      ])
    : computeWaveEnergyKj(
        input.totalWaveHeightM ?? 0,
        input.totalWavePeriodS ?? 6
      );

  const totalEnergyKj = hasPartitions
    ? computeCombinedWaveEnergyKj([
        {heightM: s1H, periodS: s1P},
        {heightM: s2H, periodS: s2P},
        {heightM: wwH, periodS: wwP},
      ])
    : computeWaveEnergyKj(
        input.totalWaveHeightM ?? 0,
        input.totalWavePeriodS ?? s1P ?? 6
      );

  // Energetically dominant real swell (primary vs secondary) so long-period North groundswells lead
  const isSecondarySwellDominant =
    e2 > e1 &&
    s2H >= 0.25 &&
    s2P > 0 &&
    input.swell2?.dirDeg !== null &&
    input.swell2?.dirDeg !== undefined;

  const dominantSwellHeightM = Number(
    (isSecondarySwellDominant
      ? s2H
      : s1H > 0
        ? s1H
        : (input.totalWaveHeightM ?? 0)
    ).toFixed(2)
  );
  const dominantSwellPeriodS = Number(
    (isSecondarySwellDominant
      ? s2P
      : s1P > 0
        ? s1P
        : (input.totalWavePeriodS ?? 6)
    ).toFixed(1)
  );
  const dominantSwellDirDeg = Math.round(
    isSecondarySwellDominant ? s2D : s1D
  );

  const rssHeight = Math.sqrt(s1H * s1H + s2H * s2H + wwH * wwH);
  const combinedWaveHeightM = Number(
    (
      (input.totalWaveHeightM !== null &&
      input.totalWaveHeightM !== undefined &&
      Number.isFinite(Number(input.totalWaveHeightM)) &&
      Number(input.totalWaveHeightM) > 0
        ? Number(input.totalWaveHeightM)
        : rssHeight) || 0
    ).toFixed(2)
  );

  return {
    combinedWaveHeightM,
    dominantSwellHeightM,
    dominantSwellPeriodS,
    dominantSwellDirDeg,
    totalEnergyKj,
    swellEnergyKj,
    windWaveEnergyKj: eWw,
    isSecondarySwellDominant,
  };
}

/**
 * Single source of truth for projecting open-ocean spectral wave partitions into
 * nearshore breaking wave height & true spectral breaking energy for each Fortaleza beach.
 *
 * Uses the exact same linear wave theory energy equation (1.9624 * H^2 * T^2 kJ/m)
 * as the Atlantic map, applied after spot-specific coastal refraction, Mucuripe headland
 * diffraction/shadowing, shoaling, and tide-bathymetry modulation.
 */
export function projectNearshoreSpectrum(
  input: OffshoreWavePartitions,
  tideHeightM: number,
  spot: FortalezaSpot
): NearshoreSpectrumResult {
  const s1H = Math.max(0, Number(input.swell1.heightM ?? 0) || 0);
  const s1P = Math.max(0, Number(input.swell1.periodS ?? 0) || 0);
  const s1D = normalizeDeg(Number(input.swell1.dirDeg ?? 70) || 70);

  const s2H = Math.max(0, Number(input.swell2?.heightM ?? 0) || 0);
  const s2P = Math.max(0, Number(input.swell2?.periodS ?? 0) || 0);
  const s2D = normalizeDeg(Number(input.swell2?.dirDeg ?? 350) || 350);

  const wwH = Math.max(0, Number(input.windWave?.heightM ?? 0) || 0);
  const wwP = Math.max(0, Number(input.windWave?.periodS ?? 0) || 0);
  const wwD = normalizeDeg(Number(input.windWave?.dirDeg ?? 95) || 95);

  const transmitComponent = (
    H: number,
    T: number,
    dirDeg: number,
    isWindWave: boolean
  ): number => {
    if (!H || H <= 0.02) return 0;
    const normDir = dirDeg > 180 ? dirDeg - 360 : dirDeg;

    if (spot.id === 'futuro') {
      const diff = angleDiff(dirDeg, spot.coastalOrientationDeg);
      const dirFactor =
        diff <= 38 ? 1.0 : diff <= 65 ? 0.85 : diff <= 88 ? 0.58 : 0.2;
      const shoaling = isWindWave
        ? 0.78
        : T >= 10.5
          ? 1.08
          : T >= 8.0
            ? 0.96
            : 0.82;
      return H * dirFactor * shoaling * spot.exposureFactor;
    }

    if (spot.id === 'icarai') {
      if (isWindWave) {
        return H * (normDir >= 62 ? 0.2 : 0.45);
      }
      let dirFactor = 0.14;
      if (normDir >= -38 && normDir <= 45) {
        dirFactor = 0.96;
      } else if (normDir > 45 && normDir <= 60) {
        dirFactor = T >= 9.5 ? 0.8 : T >= 7.8 ? 0.6 : 0.36;
      } else if (normDir > 60 && normDir <= 78) {
        dirFactor = T >= 10.5 ? 0.42 : T >= 8.5 ? 0.26 : 0.12;
      } else {
        dirFactor = 0.08;
      }

      const shoaling =
        T >= 12.5
          ? 1.06
          : T >= 10.0
            ? 0.98
            : T >= 8.0
              ? 0.82
              : T >= 6.5
                ? 0.62
                : 0.44;

      let bathymetryTideFactor = 1.0;
      if (tideHeightM < 0.7) bathymetryTideFactor = 0.82;
      else if (tideHeightM > 2.35) bathymetryTideFactor = 0.8;

      return H * dirFactor * shoaling * bathymetryTideFactor;
    }

    if (spot.id === 'portao') {
      if (isWindWave) {
        return H * (normDir >= 65 ? 0.22 : 0.48);
      }
      let dirFactor = 0.22;
      if (normDir >= -25 && normDir <= 45) {
        dirFactor = 0.94;
      } else if (normDir > 45 && normDir <= 62) {
        dirFactor = T >= 9.5 ? 0.84 : T >= 7.5 ? 0.68 : 0.45;
      } else if (normDir > 62 && normDir <= 82) {
        dirFactor = T >= 10.5 ? 0.58 : T >= 8.5 ? 0.42 : 0.24;
      } else {
        dirFactor = 0.16;
      }

      const shoaling =
        T >= 12.5
          ? 1.06
          : T >= 10.0
            ? 0.98
            : T >= 8.0
              ? 0.84
              : T >= 6.5
                ? 0.64
                : 0.46;

      let bathymetryTideFactor = 1.0;
      if (tideHeightM <= 1.4) bathymetryTideFactor = 1.04;
      else if (tideHeightM <= 1.75) bathymetryTideFactor = 0.84;
      else bathymetryTideFactor = 0.66;

      return H * dirFactor * shoaling * bathymetryTideFactor;
    }

    if (isWindWave) {
      if (normDir >= 50) {
        const leak =
          spot.id === 'barra-do-ceara'
            ? 0.1
            : spot.id === 'leste-oeste'
              ? 0.06
              : 0.04;
        return H * leak;
      }
      return H * 0.38;
    }

    let dirFactor = 0.04;
    if (normDir >= -35 && normDir <= 40) {
      dirFactor =
        spot.id === 'iracema'
          ? 0.9
          : spot.id === 'leste-oeste'
            ? 0.92
            : 0.9;
    } else if (normDir > 40 && normDir <= 54) {
      dirFactor = T >= 10 ? 0.68 : T >= 8.2 ? 0.46 : 0.22;
      if (spot.id === 'barra-do-ceara') dirFactor *= 1.06;
    } else if (normDir > 54 && normDir <= 75) {
      dirFactor = T >= 11.5 ? 0.28 : T >= 9.5 ? 0.16 : 0.07;
    } else {
      dirFactor = 0.03;
    }

    const shoaling =
      T >= 12.5
        ? 1.06
        : T >= 10.0
          ? 0.96
          : T >= 8.0
            ? 0.78
            : T >= 6.5
              ? 0.56
              : 0.4;

    let bathymetryTideFactor = 1.0;
    if (spot.tideRuleType === 'meia-pra-cima') {
      if (tideHeightM < 1.05) bathymetryTideFactor = 0.76;
      else if (tideHeightM > 2.25) bathymetryTideFactor = 0.82;
    } else if (spot.tideRuleType === 'meia-pra-baixo') {
      if (tideHeightM <= 1.4) bathymetryTideFactor = 1.04;
      else if (tideHeightM <= 1.75) bathymetryTideFactor = 0.82;
      else bathymetryTideFactor = 0.64;
    }

    return H * dirFactor * shoaling * bathymetryTideFactor;
  };

  const h1Near = transmitComponent(s1H, s1P, s1D, false);
  const h2Near = transmitComponent(s2H, s2P, s2D, false);
  const hwNear = transmitComponent(wwH, wwP, wwD, true);

  const rawCombined = Math.sqrt(
    h1Near * h1Near + h2Near * h2Near + hwNear * hwNear
  );
  const breakingWaveHeightM = Number(Math.max(0.1, rawCombined).toFixed(1));

  // True physical spectral energy (1.9624 * H^2 * T^2) for each transmitted nearshore partition
  const e1Near = computeWaveEnergyKj(h1Near, Math.max(4, s1P));
  const e2Near = computeWaveEnergyKj(h2Near, Math.max(4, s2P));

  const nearshoreCleanSwellEnergyKj = computeCombinedWaveEnergyKj([
    {heightM: h1Near, periodS: s1P},
    {heightM: h2Near, periodS: s2P},
  ]);
  const nearshoreTotalEnergyKj = computeCombinedWaveEnergyKj([
    {heightM: h1Near, periodS: s1P},
    {heightM: h2Near, periodS: s2P},
    {heightM: hwNear, periodS: wwP},
  ]);

  const useSecondaryAsDominant = e2Near > e1Near * 1.1 && s2H > 0.15;
  const dominantSwellHeightM = Number(
    Math.max(0.1, useSecondaryAsDominant ? h2Near : h1Near).toFixed(1)
  );
  const dominantSwellPeriodS = Number(
    (useSecondaryAsDominant ? s2P : s1P).toFixed(1)
  );
  const dominantSwellDirDeg = Math.round(
    useSecondaryAsDominant ? s2D : s1D
  );

  const normS1 = s1D > 180 ? s1D - 360 : s1D;
  const shadowCutoffDeg =
    spot.id === 'portao' ? 75 : spot.id === 'icarai' ? 66 : 55;
  const isShadowedByMucuripe =
    spot.id !== 'futuro' &&
    normS1 > shadowCutoffDeg &&
    h1Near < s1H * 0.35 &&
    !useSecondaryAsDominant;

  return {
    breakingWaveHeightM,
    dominantSwellHeightM,
    dominantSwellPeriodS,
    dominantSwellDirDeg,
    nearshoreWindWaveHeightM: Number(Math.max(0.05, hwNear).toFixed(1)),
    nearshoreCleanSwellEnergyKj,
    nearshoreTotalEnergyKj,
    isShadowedByMucuripe,
  };
}
