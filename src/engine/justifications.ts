import {cardinalToPtBr, formatKnots} from './math.ts';
import type {
  DataReliabilityReport,
  RuleJustification,
  ScoreBreakdown,
  SpotRuleConfig,
  SwellInterpretation,
  TideInterpretation,
  WindInterpretation,
} from './types.ts';

function simpleWindType(orientation: WindInterpretation['orientation']): string {
  switch (orientation) {
    case 'Terral':
      return 'terral';
    case 'Terral Lateral':
      return 'terral lateral';
    case 'Lateral':
      return 'lateral';
    case 'Maral Moderado':
    case 'Maral Forte':
      return 'maral';
  }
}

function simpleWindForce(intensity: WindInterpretation['intensity']): string {
  switch (intensity) {
    case 'Vento Fraco':
      return 'fraco';
    case 'Vento Moderado':
      return 'moderado';
    case 'Vento Forte':
      return 'forte';
  }
}

/**
 * Pure rule-driven surfer-friendly justification generator (ZERO AI / LLM).
 * Uses clear, direct Brazilian surf terminology focused on what matters:
 * wind type & strength, wave power, swell direction, and tide fit.
 */
export function buildRuleJustification(params: {
  rule: SpotRuleConfig;
  wind: WindInterpretation;
  swell: SwellInterpretation;
  tide: TideInterpretation;
  reliability: DataReliabilityReport;
  breakdown: ScoreBreakdown;
}): RuleJustification {
  const {rule, wind, swell, tide, reliability, breakdown} = params;

  const positiveReasons: string[] = [];
  const negativeReasons: string[] = [];
  const criticalAlerts: string[] = [...breakdown.criticalBlockers];

  const windDirPt = cardinalToPtBr(wind.directionCardinal);
  const swellDirPt = cardinalToPtBr(swell.directionCardinal);
  const windTypeTxt = simpleWindType(wind.orientation);
  const windForceTxt = simpleWindForce(wind.intensity);

  // --- WIND ---
  if (wind.speedKmh !== null) {
    if (breakdown.wind.status === 'favoravel') {
      positiveReasons.push(
        `Vento ${windTypeTxt} ${windForceTxt} (${formatKnots(wind.speedKmh)} de ${windDirPt}).`
      );
    } else if (breakdown.wind.status === 'neutro') {
      positiveReasons.push(
        `Vento ${windTypeTxt} ${windForceTxt} (${formatKnots(wind.speedKmh)} de ${windDirPt}).`
      );
    } else {
      negativeReasons.push(
        `Vento ${windTypeTxt} ${windForceTxt} (${formatKnots(wind.speedKmh)} de ${windDirPt}) atrapalhando o mar.`
      );
    }

    if (wind.gustImpact === 'Prejudicial' && wind.gustsKmh !== null) {
      negativeReasons.push(
        `Rajadas fortes de ${formatKnots(wind.gustsKmh)} deixam o mar mexido.`
      );
    }
  } else {
    negativeReasons.push('Sem dados de vento para este horário.');
  }

  // --- SWELL & WAVE POWER ---
  if (swell.waveHeightM !== null && swell.directionDeg !== null) {
    const hFmt = `${swell.waveHeightM.toFixed(1).replace('.', ',')}m`;
    const powerTxt = swell.powerLabel.toLowerCase();

    if (swell.seaState === 'Muito Mexido') {
      negativeReasons.push('Mar muito mexido pelo vento, sem parede limpa.');
    } else if (swell.seaState === 'Mexido') {
      negativeReasons.push('Mar mexido pelo vento.');
    }

    if (
      swell.directionClass === 'Favorável' &&
      (swell.heightClass === 'Adequada' || swell.heightClass === 'Forte') &&
      swell.seaState !== 'Muito Mexido'
    ) {
      positiveReasons.push(
        `Ondas de ${hFmt} (${powerTxt}) com swell entrando de ${swellDirPt}.`
      );
    } else if (
      swell.directionClass !== 'Desfavorável' &&
      swell.heightClass === 'Pequena'
    ) {
      positiveReasons.push(
        `Swell de ${swellDirPt} entra no pico, mas com ondas pequenas (${hFmt}, ${powerTxt}).`
      );
    } else if (swell.heightClass === 'Insuficiente') {
      negativeReasons.push(
        swell.isShadowedByCoast
          ? `Swell de ${swellDirPt} passa por fora — ondas muito pequenas (${hFmt}).`
          : `Ondas pequenas e sem força (${hFmt}).`
      );
    } else if (swell.heightClass === 'Excessiva') {
      negativeReasons.push(`Mar grande demais (${hFmt}), fechando forte.`);
    } else if (swell.directionClass === 'Desfavorável') {
      negativeReasons.push(
        `Swell de ${swellDirPt} não favorece ${rule.shortName}.`
      );
    }
  } else {
    negativeReasons.push('Sem dados de ondulação para este horário.');
  }

  // --- PERIOD ---
  if (swell.periodS !== null) {
    const pFmt = `${swell.periodS.toFixed(0)}s`;
    if (swell.periodClass === 'Excelente' || swell.periodClass === 'Bom') {
      positiveReasons.push(`Bom período das séries (${pFmt}).`);
    } else if (swell.periodClass === 'Curto') {
      negativeReasons.push(`Período curto (${pFmt}), ondas com pouca força.`);
    }
  }

  // --- TIDE ---
  if (tide.heightM !== null) {
    const tFmt = `${tide.heightM.toFixed(1).replace('.', ',')}m`;
    const trendTxt =
      tide.trendClass === 'Enchendo'
        ? 'enchendo'
        : tide.trendClass === 'Vazando'
          ? 'vazando'
          : 'parada';

    if (tide.compatibility === 'Ideal') {
      positiveReasons.push(`Maré boa para o pico (${tFmt}, ${trendTxt}).`);
    } else if (tide.compatibility === 'Aceitável') {
      positiveReasons.push(`Maré razoável (${tFmt}, ${trendTxt}).`);
    } else {
      negativeReasons.push(`${tide.reason}.`);
    }

    if (
      rule.tide.unfavorableTrends.includes(tide.trendClass) &&
      tide.isAboveMidTide &&
      tide.compatibility !== 'Ideal'
    ) {
      negativeReasons.push(
        `Tendência da maré (${trendTxt}) não favorece ${rule.shortName}.`
      );
    }
  } else {
    negativeReasons.push('Sem dados de maré para este horário.');
  }

  // --- RELIABILITY ---
  let reliabilityNote: string | null = null;
  if (reliability.level === 'baixa') {
    reliabilityNote =
      reliability.missingFields.length > 0
        ? `Baixa confiabilidade: faltam dados de ${reliability.missingFields.join(', ')}.`
        : 'Baixa confiabilidade: previsão de longo prazo ou dados desatualizados.';
  } else if (reliability.level === 'media' && reliability.warnings.length > 0) {
    reliabilityNote = 'Previsão de longo prazo — sujeita a mudanças.';
  }

  // --- HEADLINE ---
  let headline: string;
  if (reliability.level === 'baixa') {
    headline = `${rule.shortName} — Dados insuficientes`;
  } else if (breakdown.rating === 'Excelente') {
    headline = `${rule.shortName} — Mar clássico (${breakdown.finalScore}/100)`;
  } else if (breakdown.rating === 'Boa') {
    headline = `${rule.shortName} — Boas ondas (${breakdown.finalScore}/100)`;
  } else if (breakdown.rating === 'Regular') {
    headline = `${rule.shortName} — Dá pra surfar (${breakdown.finalScore}/100)`;
  } else {
    headline = `${rule.shortName} — Não está bom (${breakdown.finalScore}/100)`;
  }

  // --- CRISP 1-LINE SURFER SUMMARY ---
  const summaryParts: string[] = [];
  if (criticalAlerts.length > 0) {
    summaryParts.push(criticalAlerts[0]);
    if (wind.speedKmh !== null) {
      summaryParts.push(
        `Vento ${windTypeTxt} ${windForceTxt} (${formatKnots(wind.speedKmh)}).`
      );
    }
  } else {
    const hFmt =
      swell.waveHeightM !== null
        ? `${swell.waveHeightM.toFixed(1).replace('.', ',')}m`
        : '--';
    summaryParts.push(
      `Ondas de ${hFmt} (${swell.powerLabel.toLowerCase()}) com swell de ${swellDirPt}, vento ${windTypeTxt} ${windForceTxt} (${formatKnots(wind.speedKmh)}).`
    );
  }
  if (reliabilityNote) {
    summaryParts.push(reliabilityNote);
  }

  return {
    headline,
    positiveReasons,
    negativeReasons,
    criticalAlerts,
    reliabilityNote,
    summaryText: summaryParts.join(' '),
  };
}
