import type {
  DataReliabilityReport,
  RuleJustification,
  ScoreBreakdown,
  SpotRuleConfig,
  SwellInterpretation,
  TideInterpretation,
  WindInterpretation,
} from './types.ts';

/**
 * Pure rule-driven textual justification generator (ZERO AI / LLM).
 * Every sentence is deterministically assembled from the rules activated during calculation.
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

  // --- WIND ---
  if (wind.speedKmh !== null) {
    if (breakdown.wind.status === 'favoravel') {
      positiveReasons.push(
        `Vento ${wind.orientation.toLowerCase()} com intensidade favorável (${wind.speedKmh} km/h ${wind.directionCardinal}).`
      );
    } else if (breakdown.wind.status === 'neutro') {
      positiveReasons.push(
        `Vento ${wind.orientation.toLowerCase()} moderado (${wind.speedKmh} km/h ${wind.directionCardinal}), gerenciável no pico.`
      );
    } else {
      negativeReasons.push(
        `Vento ${wind.orientation.toLowerCase()} (${wind.speedKmh} km/h ${wind.directionCardinal}) prejudicando a parede da onda.`
      );
    }

    if (wind.gustImpact === 'Prejudicial' && wind.gustsKmh !== null) {
      negativeReasons.push(
        `Rajadas fortes de até ${wind.gustsKmh} km/h desorganizam a superfície.`
      );
    }
  } else {
    negativeReasons.push('Dados de vento ausentes para este horário.');
  }

  // --- SWELL ---
  if (swell.waveHeightM !== null && swell.directionDeg !== null) {
    const hFmt = `${swell.waveHeightM.toFixed(1).replace('.', ',')}m`;
    if (swell.seaState === 'Muito Mexido') {
      negativeReasons.push(
        `Mar muito mexido por vagas curtas de vento (${Math.round(swell.chopRatio * 100)}% de chop), sem formação limpa.`
      );
    } else if (swell.seaState === 'Mexido') {
      negativeReasons.push(
        `Superfície mexida por ondas de vento (${Math.round(swell.chopRatio * 100)}% de chop).`
      );
    }

    if (
      swell.directionClass === 'Favorável' &&
      (swell.heightClass === 'Adequada' || swell.heightClass === 'Forte') &&
      swell.seaState !== 'Muito Mexido'
    ) {
      positiveReasons.push(
        `Ondulação de ${swell.directionCardinal} (${hFmt}) com direção compatível e boa formação.`
      );
    } else if (
      swell.directionClass !== 'Desfavorável' &&
      swell.heightClass === 'Pequena'
    ) {
      positiveReasons.push(
        `Ondulação de ${swell.directionCardinal} compatível, porém pequena (${hFmt}).`
      );
    } else if (swell.heightClass === 'Insuficiente') {
      negativeReasons.push(
        swell.isShadowedByCoast
          ? `Ondulação em alto-mar bloqueada pela ponta costeira (${hFmt} na arrebentação).`
          : `Ondulação insuficiente (${hFmt}) para quebrar com força em ${rule.shortName}.`
      );
    } else if (swell.heightClass === 'Excessiva') {
      negativeReasons.push(
        `Ondulação excessiva (${hFmt}) acima do limite confortável das bancadas.`
      );
    } else if (swell.directionClass === 'Desfavorável') {
      negativeReasons.push(
        `Direção da ondulação (${swell.directionCardinal} / ${swell.directionDeg}°) fora da janela ideal de ${rule.shortName}.`
      );
    }
  } else {
    negativeReasons.push('Dados de ondulação ausentes para este horário.');
  }

  // --- PERIOD ---
  if (swell.periodS !== null) {
    const pFmt = `${swell.periodS.toFixed(0)}s`;
    if (swell.periodClass === 'Excelente' || swell.periodClass === 'Bom') {
      positiveReasons.push(`Período adequado para o pico (${pFmt} · ${swell.energyKj} kJ).`);
    } else if (swell.periodClass === 'Curto') {
      negativeReasons.push(`Período curto (${pFmt}) reduz a pressão e o alinhamento das séries.`);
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
          : 'estável';

    if (tide.compatibility === 'Ideal') {
      positiveReasons.push(
        `Maré dentro da janela favorável (${tFmt}, ${trendTxt}).`
      );
    } else if (tide.compatibility === 'Aceitável') {
      positiveReasons.push(
        `Maré aceitável (${tFmt}, ${trendTxt}) para o funcionamento das bancadas.`
      );
    } else {
      negativeReasons.push(tide.reason + '.');
    }

    if (
      rule.tide.unfavorableTrends.includes(tide.trendClass) &&
      tide.isAboveMidTide &&
      tide.compatibility !== 'Ideal'
    ) {
      negativeReasons.push(
        `Tendência da maré (${trendTxt}) incompatível com o funcionamento habitual do pico.`
      );
    }
  } else {
    negativeReasons.push('Dados de maré ausentes para este horário.');
  }

  // --- RELIABILITY ---
  let reliabilityNote: string | null = null;
  if (reliability.level === 'baixa') {
    reliabilityNote =
      reliability.missingFields.length > 0
        ? `Baixa confiabilidade: faltam dados de ${reliability.missingFields.join(', ')}.`
        : `Baixa confiabilidade: ${reliability.warnings[0] || 'dados estimados ou desatualizados.'}`;
  } else if (reliability.level === 'media' && reliability.warnings.length > 0) {
    reliabilityNote = `Confiabilidade moderada: ${reliability.warnings[0]}`;
  }

  // --- HEADLINE ---
  let headline: string;
  if (reliability.level === 'baixa') {
    headline = `${rule.shortName} — Dados insuficientes ou de baixa confiabilidade`;
  } else if (breakdown.rating === 'Excelente') {
    headline = `${rule.shortName} — Condições excelentes (${breakdown.finalScore}/100)`;
  } else if (breakdown.rating === 'Boa') {
    headline = `${rule.shortName} — Boas condições para o surf (${breakdown.finalScore}/100)`;
  } else if (breakdown.rating === 'Regular') {
    headline = `${rule.shortName} — Condição regular / surfável (${breakdown.finalScore}/100)`;
  } else {
    headline = `${rule.shortName} — Condições desfavoráveis (${breakdown.finalScore}/100)`;
  }

  // --- SUMMARY TEXT ---
  const summaryParts: string[] = [];
  if (criticalAlerts.length > 0) {
    summaryParts.push(criticalAlerts[0]);
  } else if (positiveReasons.length > 0) {
    summaryParts.push(positiveReasons.slice(0, 2).join(' '));
  }
  if (negativeReasons.length > 0 && criticalAlerts.length === 0) {
    summaryParts.push(negativeReasons[0]);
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
