import {clamp, linearRatio, roundTo} from './math.ts';
import type {
  DataReliabilityReport,
  FactorScoreDetail,
  ScoreBreakdown,
  ScorePenalty,
  SpotRuleConfig,
  SurfRatingLabel,
  SwellInterpretation,
  TideInterpretation,
  WindInterpretation,
} from './types.ts';

function toFactorStatus(
  pct: number,
  isCritical = false
): 'favoravel' | 'neutro' | 'desfavoravel' | 'critico' {
  if (isCritical) return 'critico';
  if (pct >= 72) return 'favoravel';
  if (pct >= 45) return 'neutro';
  return 'desfavoravel';
}

function makeFactor(
  points: number,
  maxPoints: number,
  isCritical = false
): FactorScoreDetail {
  const clamped = roundTo(clamp(points, 0, maxPoints), 1);
  const percentage =
    maxPoints > 0 ? Math.round((clamped / maxPoints) * 100) : 0;
  return {
    points: clamped,
    maxPoints,
    percentage,
    status: toFactorStatus(percentage, isCritical),
  };
}

/**
 * Deterministic 0–100 surf quality scoring engine.
 *
 * Factor weights are configurable per spot (default 30 Wind / 35 Swell / 15 Period / 20 Tide = 100).
 * Hard caps and critical blockers prevent one good factor (e.g. offshore wind) from artificially
 * compensating an incompatible tide or flat/unworkable swell.
 */
export function calculateSurfScore(params: {
  wind: WindInterpretation;
  swell: SwellInterpretation;
  tide: TideInterpretation;
  reliability: DataReliabilityReport;
  currentStrength: 'Correnteza Fraca' | 'Correnteza Moderada' | 'Correnteza Forte';
  rule: SpotRuleConfig;
}): ScoreBreakdown {
  const {wind, swell, tide, reliability, currentStrength, rule} = params;
  const {weights} = rule;

  const penalties: ScorePenalty[] = [];
  const criticalBlockers: string[] = [];
  let capApplied: number | null = null;

  const applyCap = (capValue: number) => {
    capApplied =
      capApplied === null ? capValue : Math.min(capApplied, capValue);
  };

  // =========================================================================
  // 1. WIND SCORE (default up to 30 pts)
  // =========================================================================
  let windRatio = 0.4;
  let windCritical = false;

  if (wind.speedKmh === null || wind.directionDeg === null) {
    windRatio = 0.25;
    penalties.push({
      code: 'WIND_MISSING',
      factor: 'dados',
      pointsDeducted: 8,
      reason: 'Dados de vento indisponíveis para este horário.',
      isCriticalBlocker: false,
    });
  } else {
    const effSpeed = wind.effectiveSpeedKmh ?? wind.speedKmh;
    const isOpenBeach = rule.wind.openBeachWindSensitivity >= 0.75;

    if (isOpenBeach) {
      // Open beach break (e.g. Praia do Futuro): wind speed & chop dominate quality
      if (wind.speedKmh <= rule.wind.idealMaxSpeedKmh) {
        windRatio =
          wind.orientation === 'Terral' || wind.orientation === 'Terral Lateral'
            ? 1.0
            : wind.orientation === 'Lateral'
              ? 0.88
              : 0.78;
      } else if (wind.speedKmh <= rule.wind.moderateMaxSpeedKmh) {
        windRatio =
          wind.orientation === 'Terral' || wind.orientation === 'Terral Lateral'
            ? 0.75
            : wind.orientation === 'Lateral'
              ? 0.52
              : 0.35;
      } else if (wind.speedKmh <= rule.wind.criticalMaxSpeedKmh) {
        windRatio =
          wind.orientation === 'Terral' ? 0.55 : 0.22;
      } else {
        windRatio = 0.08;
        windCritical = true;
      }
    } else {
      // Sheltered / structured spots (Leste-Oeste, Iracema, Portão, Icaraí, Barra)
      if (wind.orientation === 'Terral') {
        windRatio =
          effSpeed <= rule.wind.idealMaxSpeedKmh
            ? 1.0
            : effSpeed <= rule.wind.moderateMaxSpeedKmh
              ? 0.88
              : 0.68;
      } else if (wind.orientation === 'Terral Lateral') {
        windRatio =
          effSpeed <= rule.wind.idealMaxSpeedKmh
            ? 0.92
            : effSpeed <= rule.wind.moderateMaxSpeedKmh
              ? 0.78
              : 0.56;
      } else if (wind.orientation === 'Lateral') {
        windRatio =
          effSpeed <= rule.wind.idealMaxSpeedKmh
            ? 0.72
            : effSpeed <= rule.wind.moderateMaxSpeedKmh
              ? 0.5
              : 0.28;
      } else if (wind.orientation === 'Maral Moderado') {
        windRatio = effSpeed <= 12 ? 0.52 : 0.28;
      } else {
        // Maral Forte
        windRatio = 0.1;
        windCritical = true;
      }
    }

    // Gust penalties (rajadas prejudiciais) — now properly enforce critical blockers and hard caps!
    if (wind.gustImpact === 'Prejudicial' && wind.gustsKmh !== null) {
      const gustPenalty = isOpenBeach ? 12 : 8;
      const isGustBlocker =
        (isOpenBeach && wind.gustsKmh >= rule.wind.gustCriticalKmh) ||
        wind.gustsKmh >= rule.wind.gustCriticalKmh + 6;
      const msg = `Rajadas fortes (${wind.gustsKmh} km/h) desorganizam a parede da onda e mexem o mar.`;
      penalties.push({
        code: 'WIND_GUSTS_SEVERE',
        factor: 'vento',
        pointsDeducted: gustPenalty,
        reason: msg,
        isCriticalBlocker: isGustBlocker,
      });
      if (isGustBlocker) {
        windCritical = true;
        criticalBlockers.push(msg);
        applyCap(isOpenBeach ? 38 : 44);
      } else {
        applyCap(54);
      }
    } else if (wind.gustImpact === 'Moderado' && wind.gustsKmh !== null) {
      penalties.push({
        code: 'WIND_GUSTS_MODERATE',
        factor: 'vento',
        pointsDeducted: isOpenBeach ? 5 : 3,
        reason: `Rajadas moderadas (${wind.gustsKmh} km/h) deixam a superfície irregular.`,
        isCriticalBlocker: false,
      });
    }

    // Critical open-beach chop / onshore wind + current blocker
    if (
      isOpenBeach &&
      (wind.speedKmh > rule.wind.criticalMaxSpeedKmh ||
        ((wind.orientation === 'Maral Moderado' ||
          wind.orientation === 'Maral Forte') &&
          (wind.speedKmh >= rule.wind.idealMaxSpeedKmh ||
            (wind.gustsKmh ?? 0) >= rule.wind.gustCriticalKmh)) ||
        (wind.speedKmh > rule.wind.idealMaxSpeedKmh &&
          currentStrength === 'Correnteza Forte'))
    ) {
      const msg = `Vento ${wind.orientation.toLowerCase()} (${wind.speedKmh} km/h${wind.gustsKmh ? `, rajadas ${wind.gustsKmh} km/h` : ''}) e ${currentStrength.toLowerCase()} deixam ${rule.shortName} mexida.`;
      penalties.push({
        code: 'OPEN_BEACH_WIND_BLOCKER',
        factor: 'vento',
        pointsDeducted: 12,
        reason: msg,
        isCriticalBlocker: true,
      });
      criticalBlockers.push(msg);
      applyCap(40);
    } else if (
      wind.orientation === 'Maral Forte' &&
      effSpeed > rule.wind.moderateMaxSpeedKmh
    ) {
      const msg = `Vento maral forte (${wind.speedKmh} km/h ${wind.directionCardinal}) mexendo a formação das ondas.`;
      penalties.push({
        code: 'STRONG_ONSHORE',
        factor: 'vento',
        pointsDeducted: 10,
        reason: msg,
        isCriticalBlocker: true,
      });
      criticalBlockers.push(msg);
      applyCap(44);
    } else if (currentStrength === 'Correnteza Forte') {
      penalties.push({
        code: 'STRONG_CURRENT',
        factor: 'corrente',
        pointsDeducted: isOpenBeach ? 7 : 4,
        reason: `Correnteza forte dificulta o posicionamento no pico em ${rule.shortName}.`,
        isCriticalBlocker: false,
      });
      if (isOpenBeach) applyCap(48);
    }
  }

  const windFactor = makeFactor(windRatio * weights.wind, weights.wind, windCritical);

  // =========================================================================
  // 2. SWELL SCORE: Height + Direction alignment (default up to 35 pts)
  // =========================================================================
  let swellHeightRatio = 0;
  let swellDirRatio = 0;
  let swellCritical = false;

  if (swell.waveHeightM === null || swell.directionDeg === null) {
    swellHeightRatio = 0.2;
    swellDirRatio = 0.2;
    penalties.push({
      code: 'SWELL_MISSING',
      factor: 'dados',
      pointsDeducted: 10,
      reason: 'Dados de ondulação indisponíveis para este horário.',
      isCriticalBlocker: false,
    });
  } else {
    const h =
      swell.seaState === 'Muito Mexido' || swell.seaState === 'Mexido'
        ? (swell.cleanSwellHeightM ?? swell.waveHeightM)
        : swell.waveHeightM;

    // Penalize choppy / messy sea state (mar mexido por vaga de vento)
    if (swell.seaState === 'Muito Mexido') {
      const chopMsg = `Mar muito mexido (${Math.round(swell.chopRatio * 100)}% de vaga curta de vento), sem parede limpa para surfar.`;
      penalties.push({
        code: 'SEA_VERY_CHOPPY',
        factor: 'ondulacao',
        pointsDeducted: 12,
        reason: chopMsg,
        isCriticalBlocker: true,
      });
      criticalBlockers.push(chopMsg);
      swellCritical = true;
      applyCap(38);
    } else if (swell.seaState === 'Mexido') {
      const chopMsg = `Mar mexido por vagas curtas de vento (${Math.round(swell.chopRatio * 100)}% de chop), reduzindo a formação das ondas.`;
      penalties.push({
        code: 'SEA_CHOPPY',
        factor: 'ondulacao',
        pointsDeducted: 7,
        reason: chopMsg,
        isCriticalBlocker: false,
      });
      applyCap(rule.wind.openBeachWindSensitivity >= 0.75 ? 44 : 54);
    }

    if (swell.heightClass === 'Insuficiente') {
      swellHeightRatio = linearRatio(h, 0.1, rule.swell.minSurfableHeightM) * 0.28;
      swellCritical = true;
      const msg = swell.isShadowedByCoast
        ? `Ondulação bloqueada pela geometria costeira (${h.toFixed(1).replace('.', ',')}m na arrebentação).`
        : `Ondulação insuficiente (${h.toFixed(1).replace('.', ',')}m) para formar ondas surfáveis em ${rule.shortName}.`;
      penalties.push({
        code: 'SWELL_INSUFFICIENT',
        factor: 'ondulacao',
        pointsDeducted: 14,
        reason: msg,
        isCriticalBlocker: true,
      });
      criticalBlockers.push(msg);
      // Hard cap: flat sea CANNOT be rescued by perfect tide or offshore wind!
      applyCap(h < 0.4 ? 26 : 38);
    } else if (swell.heightClass === 'Pequena') {
      swellHeightRatio =
        0.45 +
        linearRatio(h, rule.swell.minSurfableHeightM, rule.swell.idealMinHeightM) *
          0.32;
    } else if (swell.heightClass === 'Adequada') {
      swellHeightRatio =
        0.82 +
        linearRatio(h, rule.swell.idealMinHeightM, rule.swell.idealMaxHeightM) *
          0.18;
    } else if (swell.heightClass === 'Forte') {
      swellHeightRatio = 0.92;
    } else {
      // Excessiva
      swellHeightRatio = 0.4;
      swellCritical = true;
      const msg = `Ondulação excessiva (${h.toFixed(1).replace('.', ',')}m) com risco de fechadeira e correnteza intensa em ${rule.shortName}.`;
      penalties.push({
        code: 'SWELL_EXCESSIVE',
        factor: 'ondulacao',
        pointsDeducted: 10,
        reason: msg,
        isCriticalBlocker: true,
      });
      criticalBlockers.push(msg);
      applyCap(46);
    }

    if (swell.directionClass === 'Favorável') {
      swellDirRatio = 1.0;
    } else if (swell.directionClass === 'Parcialmente Favorável') {
      swellDirRatio = 0.68;
    } else {
      swellDirRatio = 0.22;
      penalties.push({
        code: 'SWELL_UNFAVORABLE_DIR',
        factor: 'ondulacao',
        pointsDeducted: 8,
        reason: `Direção da ondulação (${swell.directionCardinal} / ${swell.directionDeg}°) desfavorável para ${rule.shortName}.`,
        isCriticalBlocker: false,
      });
      if (swell.isShadowedByCoast) {
        applyCap(36);
      }
    }
  }

  // Combine height (60% of swell weight) and direction (40% of swell weight)
  const combinedSwellRatio = swellHeightRatio * 0.6 + swellDirRatio * 0.4;
  const swellFactor = makeFactor(
    combinedSwellRatio * weights.swell,
    weights.swell,
    swellCritical
  );

  // =========================================================================
  // 3. PERIOD SCORE (default up to 15 pts)
  // =========================================================================
  let periodRatio = 0.3;
  if (swell.periodS !== null) {
    const p = swell.periodS;
    if (p >= rule.swell.idealMinPeriodS + 2.5) {
      periodRatio = 1.0;
    } else if (p >= rule.swell.idealMinPeriodS) {
      periodRatio =
        0.82 +
        linearRatio(p, rule.swell.idealMinPeriodS, rule.swell.idealMinPeriodS + 2.5) *
          0.18;
    } else if (p >= rule.swell.goodMinPeriodS) {
      periodRatio =
        0.62 +
        linearRatio(p, rule.swell.goodMinPeriodS, rule.swell.idealMinPeriodS) *
          0.2;
    } else if (p >= rule.swell.minCleanPeriodS) {
      periodRatio =
        0.38 +
        linearRatio(p, rule.swell.minCleanPeriodS, rule.swell.goodMinPeriodS) *
          0.24;
    } else {
      periodRatio = 0.16;
      penalties.push({
        code: 'SHORT_PERIOD',
        factor: 'periodo',
        pointsDeducted: 5,
        reason: `Período curto (${p.toFixed(0)}s) gera ondas sem pressão e mais fechadas.`,
        isCriticalBlocker: false,
      });
    }
  }

  const periodFactor = makeFactor(periodRatio * weights.period, weights.period);

  // =========================================================================
  // 4. TIDE SCORE: Height + Trend compatibility (default up to 20 pts)
  // =========================================================================
  let tideRatio = 0.35;
  let tideCritical = false;

  if (tide.heightM === null) {
    tideRatio = 0.2;
    penalties.push({
      code: 'TIDE_MISSING',
      factor: 'dados',
      pointsDeducted: 8,
      reason: 'Dados de maré indisponíveis para este horário.',
      isCriticalBlocker: false,
    });
  } else {
    switch (tide.compatibility) {
      case 'Ideal':
        tideRatio = tide.isTrendFavorable ? 1.0 : 0.88;
        break;
      case 'Aceitável':
        tideRatio = tide.isTrendFavorable ? 0.74 : 0.62;
        break;
      case 'Desfavorável':
        tideRatio = 0.28;
        penalties.push({
          code: 'TIDE_OUT_OF_WINDOW',
          factor: 'mare',
          pointsDeducted: 8,
          reason: tide.reason,
          isCriticalBlocker: false,
        });
        // Prevent incompatible tide from reaching "Excelente"
        applyCap(58);
        break;
      case 'Incompatível':
        tideRatio = 0.05;
        tideCritical = true;
        penalties.push({
          code: 'TIDE_CRITICAL_INCOMPATIBLE',
          factor: 'mare',
          pointsDeducted: 14,
          reason: tide.reason,
          isCriticalBlocker: rule.tide.blockRecommendationOnCriticalTide,
        });
        if (rule.tide.blockRecommendationOnCriticalTide) {
          criticalBlockers.push(tide.reason);
          // Hard cap: great wind/swell CANNOT compensate an incompatible tide!
          applyCap(36);
        } else {
          applyCap(48);
        }
        break;
    }

    // Extra trend mismatch penalty when tide is above mid-tide and rising for low-tide-only breaks (e.g. Portão)
    if (
      rule.tide.unfavorableTrends.includes(tide.trendClass) &&
      tide.isAboveMidTide &&
      tide.compatibility !== 'Ideal'
    ) {
      penalties.push({
        code: 'TIDE_TREND_UNFAVORABLE',
        factor: 'mare',
        pointsDeducted: 5,
        reason: `Tendência da maré (${tide.trendClass.toLowerCase()}) incompatível com o funcionamento habitual de ${rule.shortName}.`,
        isCriticalBlocker: false,
      });
    }
  }

  const tideFactor = makeFactor(
    tideRatio * weights.tide,
    weights.tide,
    tideCritical
  );

  // =========================================================================
  // 5. FINAL AGGREGATION, PENALTIES & HARD CAPS
  // =========================================================================
  const rawTotal = roundTo(
    windFactor.points + swellFactor.points + periodFactor.points + tideFactor.points,
    1
  );
  const penaltiesTotal = roundTo(
    penalties.reduce((sum, p) => sum + p.pointsDeducted, 0),
    1
  );

  let finalScore = Math.round(clamp(rawTotal - penaltiesTotal, 0, 100));
  if (capApplied !== null && finalScore > capApplied) {
    finalScore = capApplied;
  }

  // Low-reliability data cap: never report inflated confidence when essential fields are missing
  if (!reliability.isReliableForRecommendation && reliability.missingFields.length > 0) {
    applyCap(45);
    if (finalScore > 45) finalScore = 45;
  }

  // Classify 0–100 score into clear surfer rating
  let rating: SurfRatingLabel;
  if (
    finalScore >= 78 &&
    criticalBlockers.length === 0 &&
    swell.heightClass !== 'Insuficiente' &&
    tide.compatibility !== 'Incompatível'
  ) {
    rating = 'Excelente';
  } else if (
    finalScore >= 62 &&
    criticalBlockers.length === 0 &&
    swell.heightClass !== 'Insuficiente'
  ) {
    rating = 'Boa';
  } else if (finalScore >= 46 && swell.heightClass !== 'Insuficiente') {
    rating = 'Regular';
  } else {
    rating = 'Baixa Qualidade';
  }

  const isRecommended =
    reliability.isReliableForRecommendation &&
    criticalBlockers.length === 0 &&
    finalScore >= 52 &&
    rating !== 'Baixa Qualidade';

  const legacyScore10 = roundTo(clamp(finalScore / 10, 1.0, 9.8), 1);

  return {
    wind: windFactor,
    swell: swellFactor,
    period: periodFactor,
    tide: tideFactor,
    rawTotal,
    penaltiesTotal,
    penalties,
    criticalBlockers,
    capApplied,
    finalScore,
    legacyScore10,
    rating,
    isRecommended,
  };
}
