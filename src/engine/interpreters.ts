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
      'Horizonte estendido (>16 dias): ondulação estimada por vento atmosférico (menor precisão).'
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

  const effectiveSpeedKmh = roundTo(
    speed * (1 - rule.jettyProtection * 0.45),
    1
  );

  const gustRatio =
    gusts !== null && speed > 0 ? roundTo(gusts / speed, 2) : null;
  const gustDelta = gusts !== null ? gusts - speed : 0;

  let gustImpact: 'Baixo' | 'Moderado' | 'Prejudicial' = 'Baixo';
  if (
    gusts !== null &&
    (gusts >= rule.wind.gustCriticalKmh ||
      (gusts >= rule.wind.gustAlertKmh && gustDelta >= 9))
  ) {
    gustImpact = 'Prejudicial';
  } else if (
    gusts !== null &&
    (gusts >= rule.wind.gustAlertKmh || gustDelta >= 7)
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
      periodS: period,
      directionDeg: dirDeg,
      directionCardinal: degToCardinal(dirDeg),
      energyKj: 0,
      powerLabel: 'Potência Fraca',
      isShadowedByCoast: Boolean(input.isShadowedByCoast),
      combinedQuality: 'Fraca',
    };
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

  let heightClass: SwellHeightClass;
  if (waveHeight < rule.swell.minSurfableHeightM) {
    heightClass = 'Insuficiente';
  } else if (waveHeight < rule.swell.idealMinHeightM) {
    heightClass = 'Pequena';
  } else if (waveHeight <= rule.swell.idealMaxHeightM) {
    heightClass = 'Adequada';
  } else if (waveHeight <= rule.swell.excessiveHeightM) {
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

  const energyKj = computeWaveEnergyKj(waveHeight, period);
  const powerLabel: 'Potência Fraca' | 'Potência Moderada' | 'Potência Forte' =
    energyKj >= 115
      ? 'Potência Forte'
      : energyKj >= 48
        ? 'Potência Moderada'
        : 'Potência Fraca';

  let combinedQuality: 'Excelente' | 'Boa' | 'Regular' | 'Fraca';
  if (
    heightClass === 'Insuficiente' ||
    heightClass === 'Excessiva' ||
    input.isShadowedByCoast
  ) {
    combinedQuality = 'Fraca';
  } else if (
    directionClass === 'Favorável' &&
    (heightClass === 'Adequada' || heightClass === 'Forte') &&
    (periodClass === 'Bom' || periodClass === 'Excelente')
  ) {
    combinedQuality = 'Excelente';
  } else if (
    directionClass !== 'Desfavorável' &&
    heightClass !== 'Pequena' &&
    periodClass !== 'Curto'
  ) {
    combinedQuality = 'Boa';
  } else if (waveHeight >= rule.swell.minSurfableHeightM && energyKj >= 24) {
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
    reason = `Maré cheia (${fmtHeight}, ${trendLabel}) acima do limite de funcionamento de ${rule.shortName} (máx. ${rule.tide.acceptableMaxM.toFixed(1).replace('.', ',')}m)`;
  } else if (isCriticalLow) {
    compatibility = 'Incompatível';
    reason = `Maré muito seca (${fmtHeight}, ${trendLabel}) abaixo do limite mínimo de funcionamento de ${rule.shortName}`;
  } else if (height >= rule.tide.idealMinM && height <= rule.tide.idealMaxM) {
    compatibility = 'Ideal';
    reason = isTrendFavorable
      ? `Maré dentro da janela ideal em ${rule.shortName} (${fmtHeight}, ${trendLabel})`
      : `Altura de maré ideal em ${rule.shortName} (${fmtHeight}, ${trendLabel})`;
  } else if (
    height >= rule.tide.acceptableMinM &&
    height <= rule.tide.acceptableMaxM
  ) {
    compatibility = isTrendUnfavorable ? 'Desfavorável' : 'Aceitável';
    reason = isTrendUnfavorable
      ? `Maré no limite de ${rule.shortName} (${fmtHeight}) com tendência ${trendLabel} desfavorável`
      : `Maré aceitável para ${rule.shortName} (${fmtHeight}, ${trendLabel})`;
  } else {
    compatibility = 'Desfavorável';
    reason =
      height > rule.tide.acceptableMaxM
        ? `Maré acima da janela ideal de ${rule.shortName} (${fmtHeight}, ${trendLabel})`
        : `Maré abaixo da janela ideal de ${rule.shortName} (${fmtHeight}, ${trendLabel})`;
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
  waveHeightM: number | null,
  oceanCurrentKmh: number | null,
  rule: SpotRuleConfig
): 'Correnteza Fraca' | 'Correnteza Moderada' | 'Correnteza Forte' {
  const w = windSpeedKmh ?? 0;
  const h = waveHeightM ?? 0;
  const c = oceanCurrentKmh ?? 0;
  const effectiveWind = w * (1 - rule.jettyProtection * 0.55);
  const index = effectiveWind * 0.65 + h * 7.5 + c * 5.0;

  if (
    index >= 20 ||
    (rule.wind.openBeachWindSensitivity >= 0.8 && w >= 18)
  ) {
    return 'Correnteza Forte';
  }
  if (
    index >= 14.5 ||
    (rule.wind.openBeachWindSensitivity >= 0.8 && w >= 15)
  ) {
    return 'Correnteza Moderada';
  }
  return 'Correnteza Fraca';
}
