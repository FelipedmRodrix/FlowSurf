import {
  assessDataReliability,
  classifyCoastalCurrent,
  interpretSwell,
  interpretTide,
  interpretWind,
} from './interpreters.ts';
import {buildRuleJustification} from './justifications.ts';
import {calculateSurfScore} from './scoring.ts';
import {getSpotRuleConfig} from './spotRules.ts';
import type {
  HourlySurfAnalysis,
  MeteorologicalHourInput,
  SpotRuleConfig,
} from './types.ts';

/**
 * Main entry point of the FlowSurf Deterministic Surf Analysis Engine.
 * Zero generative AI / zero LLMs: 100% mathematical & rule-based coastal meteorology.
 */
export function analyzeHourlyCondition(
  input: MeteorologicalHourInput,
  ruleOrSpotId: SpotRuleConfig | string
): HourlySurfAnalysis {
  const rule =
    typeof ruleOrSpotId === 'string'
      ? getSpotRuleConfig(ruleOrSpotId)
      : ruleOrSpotId;

  const reliability = assessDataReliability(input);
  const wind = interpretWind(input, rule);
  const swell = interpretSwell(input, rule);
  const tide = interpretTide(input, rule);
  const oceanCurrentKmh =
    typeof input.oceanCurrentKmh === 'number' &&
    Number.isFinite(input.oceanCurrentKmh)
      ? input.oceanCurrentKmh
      : null;

  const currentStrength = classifyCoastalCurrent(
    wind.speedKmh,
    wind.gustsKmh,
    swell.waveHeightM,
    swell.windWaveHeightM,
    oceanCurrentKmh,
    rule
  );

  const breakdown = calculateSurfScore({
    wind,
    swell,
    tide,
    reliability,
    currentStrength,
    rule,
  });

  const justification = buildRuleJustification({
    rule,
    wind,
    swell,
    tide,
    reliability,
    breakdown,
  });

  return {
    spotId: rule.spotId,
    spotName: rule.spotName,
    timestamp: input.timestamp,
    dateKey: input.dateKey,
    hour: input.hour,
    timeLabel: input.timeLabel,
    wind,
    swell,
    tide,
    reliability,
    breakdown,
    justification,
    currentStrength,
    oceanCurrentKmh,
  };
}

export * from './types.ts';
export * from './math.ts';
export * from './wavePhysics.ts';
export * from './spotRules.ts';
export * from './interpreters.ts';
export * from './scoring.ts';
export * from './justifications.ts';
export * from './ranking.ts';
export * from './observations.ts';
