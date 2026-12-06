import {
  angleDiff,
  computeWaveEnergyKj,
  degToCardinal,
  distanceToSector,
  isAngleInSector,
  normalizeDeg,
  roundTo,
} from './math.ts';
import type {
  DataReliabilityLevel,
  DataReliabilityReport,
  MeteorologicalHourInput,
  SeaStateClass,
  SpotRuleConfig,
  SwellDirectionClass,
  SwellHeightClass,
  SwellInterpretation,
  SwellPeriodClass,
  TideCompatibilityClass,
  TideInterpretation,
  TideLevelClass,
  TideTrendClass,
  WindIntensityClass,
  WindInterpretation,
  WindOrientationClass,
} from './types.ts';

function isFiniteNumber(v: number | null | undefined): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/**
 * Assess completeness, physical consistency, and freshness of input meteorological data.
 * Never invents missing waves, winds, tides, or ocean currents.
 */
export function assessDataReliability(
  input: MeteorologicalHourInput
): DataReliabilityReport {
  const missingFields: string[] = [];
  const warnings: string[] = [];

  const hasWindSpeed =
    isFiniteNumber(input.windSpeedKmh) &&
    input.windSpeedKmh >= 0 &&
    input.windSpeedKmh <= 160;
  const hasWindDir =
    isFiniteNumber(input.windDirectionDeg) &&
    input.windDirectionDeg >= -360 &&
    input.windDirectionDeg <= 720;
  const hasWaveHeight =
    isFiniteNumber(input.waveHeightM) &&
    input.waveHeightM >= 0 &&
    input.waveHeightM <= 15;
  const hasSwellPeriod =
    isFiniteNumber(input.swellPeriodS) &&
    input.swellPeriodS > 0 &&
    input.swellPeriodS <= 30;
  const hasSwellDir =
    isFiniteNumber(input.swellDirectionDeg) &&
    input.swellDirectionDeg >= -360 &&
    input.swellDirectionDeg <= 720;
  const hasTideHeight =
    isFiniteNumber(input.tideHeightM) &&
    input.tideHeightM >= -0.5 &&
    input.tideHeightM <= 5.0;

  if (!hasWindSpeed) missingFields.push('velocidade do vento');
  if (!hasWindDir) missingFields.push('direção do vento');
  if (!hasWaveHeight) missingFields.push('altura da ondulação');
  if (!hasSwellPeriod) missingFields.push('período da ondulação');
  if (!hasSwellDir) missingFields.push('direção da ondulação');
  if (!hasTideHeight) missingFields.push('altura da maré');

  // Consistency check: gusts should not be dramatically lower than sustained wind
  if (
    hasWindSpeed &&
    isFiniteNumber(input.windGustsKmh) &&
    input.windGustsKmh < (input.windSpeedKmh as number) - 5
  ) {
    warnings.push('Rajada reportada abaixo da velocidade sustentada do vento.');
  }

  const meta = input.dataMeta;
  const hasDirectWaveData = meta ? meta.hasDirectWaveModel && hasWaveHeight : hasWaveHeight;
  const hasDirectWindData = meta ? meta.hasDirectWindModel && hasWindSpeed : hasWindSpeed;
  const hasRealTideData = meta ? meta.hasRealTideModel && hasTideHeight : hasTideHeight;
  const hasOceanCurrentData = Boolean(
    meta ? meta.hasOceanCurrentData && isFiniteNumber(input.oceanCurrentKmh) : isFiniteNumber(input.oceanCurrentKmh)
  );

  let score = 100;

  // Missing essential meteorological variables heavily penalize reliability
  score -= missingFields.length * 22;

  if (meta?.isStaleCache) {
    score -= 25;
    warnings.push('Dados em cache expirado/offline — podem estar desatualizados.');
  }

  if (meta?.fetchedAtIso) {
    const fetchedMs = Date.parse(meta.fetchedAtIso);
    if (Number.isFinite(fetchedMs)) {
      const ageHours = (Date.now() - fetchedMs) / (3600 * 1000);
      if (ageHours > 12) {
        score -= 20;
        warnings.push(`Previsão atualizada há mais de ${Math.round(ageHours)}h.`);
      } else if (ageHours > 6) {
        score -= 8;
      }
    }
  }

  if (meta && !meta.hasDirectWaveModel) {
    score -= 28;
    warnings.push(
      'Horizonte estendido (>10 dias): ondulação projetada pelo vento real do modelo GFS 30 dias no Atlântico (menor precisão que os primeiros 10 dias).'
    );
  }
  if (meta && !meta.hasRealTideModel) {
    score -= 12;
    warnings.push('Altura de maré projetada por ciclo semidiurno (horizonte estendido).');
  }
  if (meta && !meta.hasDirectWindModel) {
    score -= 15;
    warnings.push('Vento proveniente de modelo ensemble estendido.');
  }

  score = Math.max(0, Math.min(100, Math.round(score)));

  let level: DataReliabilityLevel;
  if (missingFields.length >= 2 || score < 50) {
    level = 'baixa';
  } else if (missingFields.length === 1 || score < 80) {
    level = 'media';
  } else {
    level = 'alta';
  }

  // Must have core wave, wind, and tide values and not be low reliability to issue confident recommendations
  const isReliableForRecommendation =
    missingFields.length === 0 && level !== 'baixa';

  return {
    level,
    score,
    isReliableForRecommendation,
    hasDirectWaveData,
    hasDirectWindData,
    hasRealTideData,
    hasOceanCurrentData,
    missingFields,
    warnings,
  };
}

/**
 * Interpret wind using true angular math against each spot's coastal orientation:
 * - angleFromSeawardDeg = shortest angle between wind FROM direction and beach seaward normal.
 *   * ~180° (135°..180°): blowing from land out to sea -> Terral (offshore)
 *   * 100°..134°: Terral Lateral (side-offshore)
 *   * 65°..99°: Lateral (cross-shore)
 *   * 0°..64°: blowing from ocean onto beach -> Maral (onshore)
 */
export function interpretWind(
  input: MeteorologicalHourInput,
  rule: SpotRuleConfig
): WindInterpretation {
  const speed = isFiniteNumber(input.windSpeedKmh)
    ? roundTo(input.windSpeedKmh, 1)
    : null;
  const gusts = isFiniteNumber(input.windGustsKmh)
    ? roundTo(input.windGustsKmh, 1)
    : null;
  const dirDeg = isFiniteNumber(input.windDirectionDeg)
    ? Math.round(normalizeDeg(input.windDirectionDeg))
    : null;

  if (speed === null || dirDeg === null) {
    return {
      orientation: 'Lateral',
      intensity: 'Vento Moderado',
      speedKmh: speed,
      gustsKmh: gusts,
      directionDeg: dirDeg,
      directionCardinal: degToCardinal(dirDeg),
      angleFromSeawardDeg: null,
      effectiveSpeedKmh: null,
      gustRatio: null,
      gustImpact: 'Moderado',
      isFavorable: false,
    };
  }

  const rawAngleFromSeaward = angleDiff(dirDeg, rule.coastalOrientationDeg);
  // Physical shelter effect: groynes/breakwaters on Fortaleza's north shore deflect E/ESE trade winds (85°–145°)
  const isTradeWindSector = dirDeg >= 85 && dirDeg <= 145;
  const effectiveAngle =
    isTradeWindSector &&
    rule.wind.shelteredTradeWindSector &&
    rule.jettyProtection >= 0.55
      ? Math.max(rawAngleFromSeaward, 118)
      : rawAngleFromSeaward;

  let orientation: WindOrientationClass;
  if (effectiveAngle >= 135) {
    orientation = 'Terral';
  } else if (effectiveAngle >= 100) {
    orientation = 'Terral Lateral';
  } else if (effectiveAngle >= 65) {
    orientation = 'Lateral';
  } else if (speed <= rule.wind.moderateMaxSpeedKmh) {
    orientation = 'Maral Moderado';
  } else {
    orientation = 'Maral Forte';
  }

  let intensity: WindIntensityClass;
  if (speed <= rule.wind.idealMaxSpeedKmh) {
    intensity = 'Vento Fraco';
  } else if (speed <= rule.wind.moderateMaxSpeedKmh) {
    intensity = 'Vento Moderado';
  } else {
    intensity = 'Vento Forte';
  }

  // Incorporate gusts into effective wind speed: strong gusts (35-52 km/h) blow out the surface even near jetties
  const effectiveRawSpeed =
    gusts !== null ? speed * 0.65 + Math.max(speed, gusts) * 0.35 : speed;
  // Jetty protection reduces sheltered wind, but loses effectiveness when gusts are severe (>34 km/h)
  const gustShelterDamping =
    gusts !== null && gusts >= 38 ? 0.55 : gusts !== null && gusts >= 30 ? 0.78 : 1.0;
  const effectiveSpeedKmh = roundTo(
    effectiveRawSpeed * (1 - rule.jettyProtection * 0.42 * gustShelterDamping),
    1
  );

  const gustRatio =
    gusts !== null && speed > 0 ? roundTo(gusts / speed, 2) : null;
  const gustDelta = gusts !== null ? gusts - speed : 0;

  let gustImpact: 'Baixo' | 'Moderado' | 'Prejudicial' = 'Baixo';
  if (
    gusts !== null &&
    (gusts >= rule.wind.gustCriticalKmh ||
      (gusts >= rule.wind.gustAlertKmh && gustDelta >= 14))
  ) {
    gustImpact = 'Prejudicial';
  } else if (
    gusts !== null &&
    (gusts >= rule.wind.gustAlertKmh || gustDelta >= 10)
  ) {
    gustImpact = 'Moderado';
  }

  const isFavorable =
    gustImpact !== 'Prejudicial' &&
    ((orientation === 'Terral' || orientation === 'Terral Lateral') &&
      speed <= rule.wind.criticalMaxSpeedKmh ||
      (intensity === 'Vento Fraco' && orientation !== 'Maral Forte'));

  return {
    orientation,
    intensity,
    speedKmh: speed,
    gustsKmh: gusts,
    directionDeg: dirDeg,
    directionCardinal: degToCardinal(dirDeg),
    angleFromSeawardDeg: Math.round(rawAngleFromSeaward),
    effectiveSpeedKmh,
    gustRatio,
    gustImpact,
    isFavorable,
  };
}

/**
 * Interpret swell direction, height, period, energy, and combined synergy for a specific spot.
 */
export function interpretSwell(
  input: MeteorologicalHourInput,
  rule: SpotRuleConfig
): SwellInterpretation {
  const waveHeight = isFiniteNumber(input.waveHeightM)
    ? roundTo(input.waveHeightM, 2)
    : null;
  const swellHeight = isFiniteNumber(input.swellHeightM)
    ? roundTo(input.swellHeightM, 2)
    : waveHeight;
  const windWaveHeight = isFiniteNumber(input.windWaveHeightM)
    ? roundTo(input.windWaveHeightM, 2)
    : null;
  const period = isFiniteNumber(input.swellPeriodS)
    ? roundTo(input.swellPeriodS, 1)
    : null;
  const dirDeg = isFiniteNumber(input.swellDirectionDeg)
    ? Math.round(normalizeDeg(input.swellDirectionDeg))
    : null;

  if (waveHeight === null || period === null || dirDeg === null) {
    return {
      directionClass: 'Desfavorável',
      heightClass: 'Insuficiente',
      periodClass: 'Curto',
      waveHeightM: waveHeight,
      swellHeightM: swellHeight,
      cleanSwellHeightM: swellHeight,
      windWaveHeightM: windWaveHeight,
      chopRatio: 0,
      seaState: 'Limpo',
      periodS: period,
      directionDeg: dirDeg,
      directionCardinal: degToCardinal(dirDeg),
      energyKj: 0,
      powerLabel: 'Potência Fraca',
      isShadowedByCoast: Boolean(input.isShadowedByCoast),
      combinedQuality: 'Fraca',
    };
  }

  // Clean surfable swell height: excludes local short-period wind-wave chop so choppy sea never masquerades as clean swell
  const baseSwell = swellHeight ?? waveHeight;
  const periodCleanFactor =
    period >= 8.0 ? 1.0 : period >= 6.5 ? 0.85 : period >= 5.5 ? 0.65 : 0.48;
  const cleanSwellHeight = roundTo(
    Math.min(waveHeight, baseSwell) * periodCleanFactor,
    2
  );

  // Measure how much of the sea state is local wind-chop vs organized swell
  const chopRatio =
    windWaveHeight !== null && waveHeight > 0
      ? roundTo(Math.min(1, windWaveHeight / Math.max(0.15, waveHeight)), 2)
      : period < 6.0
        ? 0.55
        : 0.15;

  let seaState: SeaStateClass = 'Limpo';
  if (
    (windWaveHeight !== null && windWaveHeight >= 0.45 && chopRatio >= 0.4) ||
    (period < 6.0 && (windWaveHeight ?? 0) >= 0.35) ||
    chopRatio >= 0.55
  ) {
    seaState = 'Muito Mexido';
  } else if (
    (windWaveHeight !== null && windWaveHeight >= 0.35 && chopRatio >= 0.32) ||
    period < 6.8 ||
    chopRatio >= 0.38
  ) {
    seaState = 'Mexido';
  } else if (chopRatio >= 0.24 || period < 7.8) {
    seaState = 'Levemente Mexido';
  }

  let directionClass: SwellDirectionClass;
  if (
    !input.isShadowedByCoast &&
    isAngleInSector(dirDeg, rule.swell.idealDirMinDeg, rule.swell.idealDirMaxDeg)
  ) {
    directionClass = 'Favorável';
  } else if (
    !input.isShadowedByCoast &&
    isAngleInSector(
      dirDeg,
      rule.swell.acceptableDirMinDeg,
      rule.swell.acceptableDirMaxDeg
    )
  ) {
    directionClass = 'Parcialmente Favorável';
  } else {
    const dist = distanceToSector(
      dirDeg,
      rule.swell.acceptableDirMinDeg,
      rule.swell.acceptableDirMaxDeg
    );
    directionClass =
      !input.isShadowedByCoast && dist <= 12 && period >= rule.swell.idealMinPeriodS
        ? 'Parcialmente Favorável'
        : 'Desfavorável';
  }

  // Classify surfable wave height using the clean swell component (when chop dominates, effective surfable height is lower)
  const effectiveSurfableHeight =
    seaState === 'Muito Mexido' || seaState === 'Mexido'
      ? cleanSwellHeight
      : waveHeight;

  let heightClass: SwellHeightClass;
  if (effectiveSurfableHeight < rule.swell.minSurfableHeightM) {
    heightClass = 'Insuficiente';
  } else if (effectiveSurfableHeight < rule.swell.idealMinHeightM) {
    heightClass = 'Pequena';
  } else if (effectiveSurfableHeight <= rule.swell.idealMaxHeightM) {
    heightClass = 'Adequada';
  } else if (effectiveSurfableHeight <= rule.swell.excessiveHeightM) {
    heightClass = 'Forte';
  } else {
    heightClass = 'Excessiva';
  }

  let periodClass: SwellPeriodClass;
  if (period >= rule.swell.idealMinPeriodS + 2.0) {
    periodClass = 'Excelente';
  } else if (period >= rule.swell.idealMinPeriodS) {
    periodClass = 'Bom';
  } else if (period >= rule.swell.minCleanPeriodS) {
    periodClass = 'Moderado';
  } else {
    periodClass = 'Curto';
  }

  // Unified spectral wave energy (1.9624 * sum(H_i^2 * T_i^2) kJ/m) from wavePhysics:
  // When sea is choppy, use clean swell spectral energy so short wind-chop never inflates surfable kJ.
  const hasSpectralEnergy =
    isFiniteNumber(input.spectralCleanSwellEnergyKj) &&
    isFiniteNumber(input.spectralTotalEnergyKj);
  const energyKj = hasSpectralEnergy
    ? seaState === 'Muito Mexido' || seaState === 'Mexido'
      ? Math.round(input.spectralCleanSwellEnergyKj as number)
      : Math.round(input.spectralTotalEnergyKj as number)
    : computeWaveEnergyKj(effectiveSurfableHeight, period);
  const powerLabel: 'Potência Fraca' | 'Potência Moderada' | 'Potência Forte' =
    energyKj >= 220
      ? 'Potência Forte'
      : energyKj >= 75
        ? 'Potência Moderada'
        : 'Potência Fraca';

  let combinedQuality: 'Excelente' | 'Boa' | 'Regular' | 'Fraca';
  if (
    heightClass === 'Insuficiente' ||
    heightClass === 'Excessiva' ||
    input.isShadowedByCoast ||
    seaState === 'Muito Mexido'
  ) {
    combinedQuality = 'Fraca';
  } else if (
    directionClass === 'Favorável' &&
    (heightClass === 'Adequada' || heightClass === 'Forte') &&
    (periodClass === 'Bom' || periodClass === 'Excelente') &&
    seaState === 'Limpo'
  ) {
    combinedQuality = 'Excelente';
  } else if (
    directionClass !== 'Desfavorável' &&
    heightClass !== 'Pequena' &&
    periodClass !== 'Curto' &&
    seaState !== 'Mexido'
  ) {
    combinedQuality = 'Boa';
  } else if (
    effectiveSurfableHeight >= rule.swell.minSurfableHeightM &&
    energyKj >= 30
  ) {
    combinedQuality = 'Regular';
  } else {
    combinedQuality = 'Fraca';
  }

  return {
    directionClass,
    heightClass,
    periodClass,
    waveHeightM: waveHeight,
    swellHeightM: swellHeight,
    cleanSwellHeightM: cleanSwellHeight,
    windWaveHeightM: windWaveHeight,
    chopRatio,
    seaState,
    periodS: period,
    directionDeg: dirDeg,
    directionCardinal: degToCardinal(dirDeg),
    energyKj,
    powerLabel,
    isShadowedByCoast: Boolean(input.isShadowedByCoast),
    combinedQuality,
  };
}

/**
 * Interpret tide height, trend (Enchendo / Vazando / Estável), and compatibility with the spot's rules.
 */
export function interpretTide(
  input: MeteorologicalHourInput,
  rule: SpotRuleConfig
): TideInterpretation {
  const height = isFiniteNumber(input.tideHeightM)
    ? roundTo(input.tideHeightM, 2)
    : null;
  const slope = isFiniteNumber(input.tideSlopeMPerHour)
    ? roundTo(input.tideSlopeMPerHour, 3)
    : null;

  if (height === null) {
    return {
      levelClass: 'Intermediária',
      trendClass: 'Estável',
      displayState: 'Enchendo',
      heightM: null,
      slopeMPerHour: slope,
      compatibility: 'Desfavorável',
      isTrendFavorable: false,
      isAboveMidTide: false,
      reason: 'Dados de maré indisponíveis para este horário.',
    };
  }

  // Fortaleza Mucuripe range (~0.1m to 3.1m; mid-tide ~1.45m)
  let levelClass: TideLevelClass;
  if (height <= 1.05) {
    levelClass = 'Seca';
  } else if (height <= 1.95) {
    levelClass = 'Intermediária';
  } else {
    levelClass = 'Cheia';
  }

  let trendClass: TideTrendClass;
  if (slope === null || Math.abs(slope) <= 0.08) {
    trendClass = 'Estável';
  } else if (slope > 0) {
    trendClass = 'Enchendo';
  } else {
    trendClass = 'Vazando';
  }

  // Legacy UI display state
  let displayState: 'Cheia' | 'Seca' | 'Enchendo' | 'Secando';
  if (height >= 2.05 && (slope === null || Math.abs(slope) <= 0.16)) {
    displayState = 'Cheia';
  } else if (height <= 1.15 && (slope === null || Math.abs(slope) <= 0.16)) {
    displayState = 'Seca';
  } else if (trendClass === 'Vazando') {
    displayState = 'Secando';
  } else {
    displayState = 'Enchendo';
  }

  const isAboveMidTide = height > 1.45;
  const isTrendFavorable = rule.tide.favorableTrends.includes(trendClass);
  const isTrendUnfavorable = rule.tide.unfavorableTrends.includes(trendClass);

  const fmtHeight = `${height.toFixed(1).replace('.', ',')}m`;
  const trendLabel =
    trendClass === 'Enchendo'
      ? 'enchendo'
      : trendClass === 'Vazando'
        ? 'vazando'
        : 'estável';

  const isCriticalHigh =
    rule.tide.criticalHighM !== undefined && height >= rule.tide.criticalHighM;
  const isCriticalLow =
    rule.tide.criticalLowM !== undefined && height <= rule.tide.criticalLowM;

  let compatibility: TideCompatibilityClass;
  let reason: string;

  if (isCriticalHigh) {
    compatibility = 'Incompatível';
    reason = `Maré cheia demais para ${rule.shortName} (${fmtHeight}, ${trendLabel})`;
  } else if (isCriticalLow) {
    compatibility = 'Incompatível';
    reason = `Maré seca demais para ${rule.shortName} (${fmtHeight}, ${trendLabel})`;
  } else if (height >= rule.tide.idealMinM && height <= rule.tide.idealMaxM) {
    compatibility = 'Ideal';
    reason = `Maré boa para ${rule.shortName} (${fmtHeight}, ${trendLabel})`;
  } else if (
    height >= rule.tide.acceptableMinM &&
    height <= rule.tide.acceptableMaxM
  ) {
    compatibility = isTrendUnfavorable ? 'Desfavorável' : 'Aceitável';
    reason = isTrendUnfavorable
      ? `Maré no limite em ${rule.shortName} (${fmtHeight}, ${trendLabel})`
      : `Maré razoável para ${rule.shortName} (${fmtHeight}, ${trendLabel})`;
  } else {
    compatibility = 'Desfavorável';
    reason =
      height > rule.tide.acceptableMaxM
        ? `Maré alta para ${rule.shortName} (${fmtHeight}, ${trendLabel})`
        : `Maré baixa para ${rule.shortName} (${fmtHeight}, ${trendLabel})`;
  }

  return {
    levelClass,
    trendClass,
    displayState,
    heightM: height,
    slopeMPerHour: slope,
    compatibility,
    isTrendFavorable,
    isAboveMidTide,
    reason,
  };
}

/**
 * Classify ocean current ONLY from reliable measured/modeled velocity when available,
 * or conservative wind/wave-driven coastal drift proxy when oceanCurrentKmh is null.
 * Note: oceanCurrentKmh is kept null when not provided by the source (never invented).
 */
export function classifyCoastalCurrent(
  windSpeedKmh: number | null,
  windGustsKmh: number | null,
  waveHeightM: number | null,
  windWaveHeightM: number | null,
  oceanCurrentKmh: number | null,
  rule: SpotRuleConfig
): 'Correnteza Fraca' | 'Correnteza Moderada' | 'Correnteza Forte' {
  const w = windSpeedKmh ?? 0;
  const g = windGustsKmh ?? w;
  const h = waveHeightM ?? 0;
  const ww = windWaveHeightM ?? 0;
  const c = oceanCurrentKmh ?? 0;
  const blendedWind = w * 0.65 + Math.max(w, g) * 0.35;
  const effectiveWind = blendedWind * (1 - rule.jettyProtection * 0.48);
  const index =
    effectiveWind * 0.65 + h * 6.5 + ww * 5.0 + c * 6.0;

  if (
    index >= 21 ||
    (rule.wind.openBeachWindSensitivity >= 0.75 &&
      (w >= 17 || g >= 30 || (w >= 14 && c >= 0.45 && ww >= 0.35)))
  ) {
    return 'Correnteza Forte';
  }
  if (
    index >= 14.5 ||
    (rule.wind.openBeachWindSensitivity >= 0.75 && (w >= 13 || g >= 24))
  ) {
    return 'Correnteza Moderada';
  }
  return 'Correnteza Fraca';
}
