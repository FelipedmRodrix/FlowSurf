import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SPOT_RULES,
  analyzeHourlyCondition,
  analyzeOffshoreSpectrum,
  angleDiff,
  buildHourlyTimelineRanking,
  computeCalibrationStats,
  computeCombinedWaveEnergyKj,
  computeWaveEnergyKj,
  createCustomSpotRule,
  createObservationRecord,
  exportObservationsJson,
  getSpotRuleConfig,
  interpretWind,
  isAngleInSector,
  listSpotRuleConfigs,
  projectNearshoreSpectrum,
  rankSpotsAtHour,
} from '../index.ts';
import {FORTALEZA_SPOTS} from '../../data/fortalezaSpots.ts';
import type {MeteorologicalHourInput} from '../types.ts';

function makeBaseInput(
  overrides: Partial<MeteorologicalHourInput> = {}
): MeteorologicalHourInput {
  return {
    timestamp: '2026-12-05T06:00',
    dateKey: '2026-12-05',
    hour: 6,
    timeLabel: '06:00',
    windSpeedKmh: 11,
    windGustsKmh: 14,
    windDirectionDeg: 185, // Pure S -> offshore for NNE-facing beaches
    waveHeightM: 1.2,
    swellHeightM: 1.1,
    swellPeriodS: 11.5,
    swellDirectionDeg: 20, // NNE
    tideHeightM: 1.3,
    tideSlopeMPerHour: 0.2,
    oceanCurrentKmh: null,
    dataMeta: {
      hasDirectWaveModel: true,
      hasDirectWindModel: true,
      hasRealTideModel: true,
      hasOceanCurrentData: false,
      fetchedAtIso: new Date().toISOString(),
      forecastHorizonDay: 1,
    },
    ...overrides,
  };
}

test('1. Spot rule configs exist for all 5 required spots + Barra and weights sum to 100', () => {
  const required = ['leste-oeste', 'futuro', 'icarai', 'iracema', 'portao'];
  for (const id of required) {
    assert.ok(SPOT_RULES[id], `Missing rule config for ${id}`);
  }
  for (const rule of listSpotRuleConfigs()) {
    const sum =
      rule.weights.wind +
      rule.weights.swell +
      rule.weights.period +
      rule.weights.tide;
    assert.equal(sum, 100, `Weights for ${rule.spotId} should sum to 100`);
  }
});

test('2. Circular angle math handles North wrap-around accurately', () => {
  assert.equal(angleDiff(350, 10), 20);
  assert.equal(angleDiff(10, 190), 180);
  assert.equal(isAngleInSector(355, 340, 50), true);
  assert.equal(isAngleInSector(25, 340, 50), true);
  assert.equal(isAngleInSector(120, 340, 50), false);
});

test('3. Wind classification uses true coastal orientation angles (Terral vs Maral vs Lateral)', () => {
  const futuroRule = getSpotRuleConfig('futuro'); // faces 62° ENE -> offshore ~242° WSW, onshore ~62° ENE
  const lesteRule = getSpotRuleConfig('leste-oeste'); // faces 14° NNE -> offshore ~194° SSW

  // Wind from 240° WSW -> Terral at Praia do Futuro (diff = 178°)
  const wFuturoOffshore = interpretWind(
    makeBaseInput({windDirectionDeg: 240, windSpeedKmh: 12}),
    futuroRule
  );
  assert.equal(wFuturoOffshore.orientation, 'Terral');

  // Wind from 65° ENE at 22 km/h -> Maral Forte at Praia do Futuro (diff = 3°)
  const wFuturoOnshore = interpretWind(
    makeBaseInput({windDirectionDeg: 65, windSpeedKmh: 22}),
    futuroRule
  );
  assert.equal(wFuturoOnshore.orientation, 'Maral Forte');
  assert.equal(wFuturoOnshore.intensity, 'Vento Forte');

  // Wind from 195° SSW -> Terral at Leste-Oeste (diff = 179°)
  const wLesteOffshore = interpretWind(
    makeBaseInput({windDirectionDeg: 195, windSpeedKmh: 10}),
    lesteRule
  );
  assert.equal(wLesteOffshore.orientation, 'Terral');

  // Severe gusts detected properly
  const wGusty = interpretWind(
    makeBaseInput({windDirectionDeg: 110, windSpeedKmh: 18, windGustsKmh: 36}),
    futuroRule
  );
  assert.equal(wGusty.gustImpact, 'Prejudicial');
});

test('4. Portão prioritizes low/falling tide and critically blocks high tide (even with perfect wind)', () => {
  const lowFalling = analyzeHourlyCondition(
    makeBaseInput({
      tideHeightM: 0.75,
      tideSlopeMPerHour: -0.25, // Vazando
      windDirectionDeg: 140, // Sheltered SE
      windSpeedKmh: 11,
      waveHeightM: 1.2,
      swellPeriodS: 11,
      swellDirectionDeg: 35,
    }),
    'portao'
  );

  const highTidePerfectWind = analyzeHourlyCondition(
    makeBaseInput({
      tideHeightM: 2.25, // Maré cheia!
      tideSlopeMPerHour: 0.25, // Enchendo!
      windDirectionDeg: 215, // Pure Terral
      windSpeedKmh: 8,
      waveHeightM: 1.3,
      swellPeriodS: 12,
      swellDirectionDeg: 35,
    }),
    'portao'
  );

  assert.equal(lowFalling.tide.compatibility, 'Ideal');
  assert.equal(lowFalling.tide.trendClass, 'Vazando');
  assert.equal(lowFalling.breakdown.isRecommended, true);
  assert.ok(lowFalling.breakdown.finalScore >= 75);

  // High tide MUST trigger critical blocker & hard cap so wind cannot artificially rescue Portão
  assert.equal(highTidePerfectWind.tide.compatibility, 'Incompatível');
  assert.ok(highTidePerfectWind.breakdown.criticalBlockers.length > 0);
  assert.equal(highTidePerfectWind.breakdown.isRecommended, false);
  assert.ok(highTidePerfectWind.breakdown.finalScore <= 36);
  assert.ok(
    highTidePerfectWind.justification.negativeReasons.some((r) =>
      r.toLowerCase().includes('tendência da maré')
    )
  );
});

test('5. Praia do Futuro penalizes strong wind & choppy gusts critically on open beach', () => {
  const cleanMorning = analyzeHourlyCondition(
    makeBaseInput({
      windSpeedKmh: 10,
      windGustsKmh: 13,
      windDirectionDeg: 220, // Terral
      waveHeightM: 1.3,
      swellPeriodS: 11,
      swellDirectionDeg: 55, // ENE/NE
      tideHeightM: 1.4,
      tideSlopeMPerHour: 0.15,
    }),
    'futuro'
  );

  const windyAfternoon = analyzeHourlyCondition(
    makeBaseInput({
      windSpeedKmh: 24,
      windGustsKmh: 33,
      windDirectionDeg: 75, // Maral
      waveHeightM: 1.3,
      swellPeriodS: 11,
      swellDirectionDeg: 55,
      tideHeightM: 1.4,
      tideSlopeMPerHour: 0.15,
    }),
    'futuro'
  );

  assert.equal(cleanMorning.breakdown.isRecommended, true);
  assert.ok(cleanMorning.breakdown.finalScore >= 80);

  assert.equal(windyAfternoon.breakdown.isRecommended, false);
  assert.ok(windyAfternoon.breakdown.criticalBlockers.length > 0);
  assert.ok(windyAfternoon.breakdown.finalScore <= 42);
});

test('6. Leste-Oeste favors mid-to-high rising tide over dead low tide', () => {
  const midRising = analyzeHourlyCondition(
    makeBaseInput({
      tideHeightM: 1.65,
      tideSlopeMPerHour: 0.28, // Enchendo
      waveHeightM: 1.2,
      swellPeriodS: 11,
      swellDirectionDeg: 18,
      windSpeedKmh: 12,
      windDirectionDeg: 145,
    }),
    'leste-oeste'
  );

  const deadLow = analyzeHourlyCondition(
    makeBaseInput({
      tideHeightM: 0.45,
      tideSlopeMPerHour: -0.2,
      waveHeightM: 1.2,
      swellPeriodS: 11,
      swellDirectionDeg: 18,
      windSpeedKmh: 12,
      windDirectionDeg: 145,
    }),
    'leste-oeste'
  );

  assert.equal(midRising.tide.compatibility, 'Ideal');
  assert.equal(midRising.tide.trendClass, 'Enchendo');
  assert.ok(midRising.breakdown.finalScore > deadLow.breakdown.finalScore + 25);
  assert.equal(deadLow.breakdown.isRecommended, false);
});

test('7. Insufficient wave height blocks recommendation even with perfect wind and tide', () => {
  const flatIcarai = analyzeHourlyCondition(
    makeBaseInput({
      waveHeightM: 0.3,
      swellHeightM: 0.3,
      swellPeriodS: 11,
      swellDirectionDeg: 20,
      windSpeedKmh: 6,
      windDirectionDeg: 195, // Pure Terral
      tideHeightM: 1.4, // Ideal tide
      tideSlopeMPerHour: 0.15,
    }),
    'icarai'
  );

  assert.equal(flatIcarai.swell.heightClass, 'Insuficiente');
  assert.equal(flatIcarai.breakdown.isRecommended, false);
  assert.ok(flatIcarai.breakdown.finalScore <= 30);
  assert.ok(flatIcarai.breakdown.criticalBlockers.length > 0);
});

test('8. Dynamic hourly ranking shifts automatically across hours as tide changes', () => {
  const spots = ['leste-oeste', 'futuro', 'icarai', 'iracema', 'portao'];

  // 06:00 -> Low falling tide (0.7m, vazando) + NNE swell + moderate E wind (18 km/h) -> Portão / Iracema excel while Leste-Oeste & Futuro struggle
  const at06 = spots.map((id) => {
    const rule = getSpotRuleConfig(id);
    const analysis = analyzeHourlyCondition(
      makeBaseInput({
        hour: 6,
        timeLabel: '06:00',
        tideHeightM: 0.7,
        tideSlopeMPerHour: -0.25,
        windSpeedKmh: 17,
        windGustsKmh: 21,
        windDirectionDeg: 115,
        waveHeightM: 1.15,
        swellPeriodS: 11,
        swellDirectionDeg: 25,
      }),
      rule
    );
    return {
      spotId: id,
      spotName: rule.spotName,
      shortName: rule.shortName,
      analysis,
    };
  });

  // 12:00 -> High rising tide (1.9m, enchendo) + same swell & wind -> Leste-Oeste takes lead while Portão/Iracema drop sharply
  const at12 = spots.map((id) => {
    const rule = getSpotRuleConfig(id);
    const analysis = analyzeHourlyCondition(
      makeBaseInput({
        hour: 12,
        timeLabel: '12:00',
        tideHeightM: 1.9,
        tideSlopeMPerHour: 0.25,
        windSpeedKmh: 17,
        windGustsKmh: 21,
        windDirectionDeg: 115,
        waveHeightM: 1.15,
        swellPeriodS: 11,
        swellDirectionDeg: 25,
      }),
      rule
    );
    return {
      spotId: id,
      spotName: rule.spotName,
      shortName: rule.shortName,
      analysis,
    };
  });

  const snap06 = rankSpotsAtHour(at06);
  const snap12 = rankSpotsAtHour(at12);

  assert.equal(snap06.hasReliableRecommendation, true);
  assert.ok(
    snap06.bestSpot?.spotId === 'portao' || snap06.bestSpot?.spotId === 'iracema',
    `Expected Portão or Iracema to win at low falling tide 06h, got ${snap06.bestSpot?.spotId}`
  );

  assert.equal(snap12.hasReliableRecommendation, true);
  assert.equal(
    snap12.bestSpot?.spotId,
    'leste-oeste',
    `Expected Leste-Oeste to win at 1.9m rising tide 12h, got ${snap12.bestSpot?.spotId}`
  );

  const portaoAt12 = snap12.ranking.find((r) => r.spotId === 'portao');
  assert.ok(portaoAt12 && portaoAt12.hasCriticalBlocker);
  assert.ok(portaoAt12.score < snap12.bestSpot!.score - 30);

  // Timeline helper produces snapshots for requested hours
  const timeline = buildHourlyTimelineRanking(
    spots.map((id, idx) => ({
      spotId: id,
      spotName: getSpotRuleConfig(id).spotName,
      shortName: getSpotRuleConfig(id).shortName,
      hours: [at06[idx].analysis, at12[idx].analysis],
    })),
    [6, 12]
  );
  assert.equal(timeline.length, 2);
  assert.equal(timeline[0].hour, 6);
  assert.equal(timeline[1].hour, 12);
});

test('9. Missing or unreliable data blocks recommendation and never fabricates ocean current', () => {
  const incomplete = analyzeHourlyCondition(
    makeBaseInput({
      waveHeightM: null,
      windSpeedKmh: null,
      tideHeightM: null,
      oceanCurrentKmh: null,
    }),
    'leste-oeste'
  );

  assert.equal(incomplete.reliability.level, 'baixa');
  assert.equal(incomplete.reliability.isReliableForRecommendation, false);
  assert.equal(incomplete.oceanCurrentKmh, null);
  assert.equal(incomplete.breakdown.isRecommended, false);
  assert.ok(incomplete.justification.reliabilityNote?.includes('Baixa confiabilidade'));

  const snap = rankSpotsAtHour([
    {
      spotId: 'leste-oeste',
      spotName: 'Praia do Leste-Oeste',
      shortName: 'Leste-Oeste',
      analysis: incomplete,
    },
  ]);
  assert.equal(snap.recommendationStatus, 'baixa-confiabilidade');
  assert.equal(snap.bestSpot, null);
});

test('10. Custom rule overrides & calibration observation stats work deterministically', () => {
  const tunedPortao = createCustomSpotRule('portao', {
    tide: {criticalHighM: 1.55},
  });
  assert.equal(tunedPortao.tide.criticalHighM, 1.55);
  assert.equal(getSpotRuleConfig('portao').tide.criticalHighM, 1.7);

  const analysis = analyzeHourlyCondition(
    makeBaseInput({tideHeightM: 1.6, tideSlopeMPerHour: 0.2}),
    'leste-oeste'
  );
  const obs1 = createObservationRecord({
    analysis,
    recommendedSpotId: 'leste-oeste',
    recommendedSpotName: 'Praia do Leste-Oeste',
    actualQuality: 'Boa',
    surferNotes: 'Valas bem alinhadas na enchente',
  });
  const obs2 = createObservationRecord({
    analysis,
    recommendedSpotId: 'leste-oeste',
    recommendedSpotName: 'Praia do Leste-Oeste',
    actualQuality: 'Excelente',
    surferNotes: 'Clássico cedo da manhã',
  });

  const stats = computeCalibrationStats([obs1, obs2]);
  assert.equal(stats.length, 1);
  assert.equal(stats[0].totalObservations, 2);
  assert.equal(stats[0].spotId, 'leste-oeste');

  const exported = JSON.parse(exportObservationsJson([obs1, obs2]));
  assert.equal(exported.totalRecords, 2);
  assert.equal(exported.calibrationStats.length, 1);
});

test('11. Real-world Fortaleza calibration: choppy sea + onshore gusts + current must NOT be recommended', () => {
  // Exact live conditions reported on 2026-12-04 06:00 at Praia do Futuro:
  // weak 0.6m swell mixed with 0.4m short-period wind-chop, 15 km/h ESE wind with 31 km/h gusts and 0.5 km/h ocean current
  const choppyFuturo = analyzeHourlyCondition(
    makeBaseInput({
      waveHeightM: 1.0,
      swellHeightM: 0.6,
      windWaveHeightM: 0.4,
      windWavePeriodS: 2.9,
      swellPeriodS: 9.2,
      swellDirectionDeg: 10,
      windSpeedKmh: 15,
      windGustsKmh: 31,
      windDirectionDeg: 112, // ESE onshore for Praia do Futuro
      tideHeightM: 0.93,
      tideSlopeMPerHour: -0.2,
      oceanCurrentKmh: 0.5,
    }),
    'futuro'
  );

  assert.equal(choppyFuturo.swell.seaState, 'Mexido');
  assert.equal(choppyFuturo.currentStrength, 'Correnteza Forte');
  assert.equal(choppyFuturo.breakdown.isRecommended, false);
  assert.equal(choppyFuturo.breakdown.rating, 'Baixa Qualidade');
  assert.ok(choppyFuturo.breakdown.finalScore <= 40);
  assert.ok(choppyFuturo.breakdown.criticalBlockers.length > 0);
});

test('12. Real deep-water linear wave energy (1.9624 * H^2 * T^2) distinguishes short chop from real groundswell', () => {
  // Short-period 5s wind chop (0.7m @ 5s) must produce genuinely weak energy (~24 kJ)
  const shortChopKj = computeWaveEnergyKj(0.7, 5.0);
  assert.ok(shortChopKj >= 20 && shortChopKj <= 28, `Expected ~24 kJ, got ${shortChopKj}`);

  // Same 0.7m height on a long 16s North groundswell packs ~10x more real physical energy (~246 kJ)
  const longSwellKj = computeWaveEnergyKj(0.7, 16.0);
  assert.ok(longSwellKj >= 240 && longSwellKj <= 255, `Expected ~246 kJ, got ${longSwellKj}`);

  // Solid 1.3m @ 13s Fortaleza groundswell (~560 kJ)
  const solidSwellKj = computeWaveEnergyKj(1.3, 13.0);
  assert.ok(solidSwellKj >= 550 && solidSwellKj <= 575, `Expected ~560 kJ, got ${solidSwellKj}`);

  // Multi-partition spectral sum matches Fortaleza's real Open-Meteo split (s1 + s2 + wind-wave)
  const combinedKj = computeCombinedWaveEnergyKj([
    {heightM: 0.72, periodS: 5.1},
    {heightM: 0.38, periodS: 10.55},
    {heightM: 1.16, periodS: 4.05},
  ]);
  assert.ok(combinedKj >= 95 && combinedKj <= 108, `Expected ~101 kJ, got ${combinedKj}`);
});

test('13. Unified wavePhysics keeps Map offshore spectrum and Início nearshore projection 100% aligned', () => {
  // Real Fortaleza Open-Meteo scenario (2026-12-09 12:00):
  // s1 = short ENE chop 0.88m @ 4.95s (78°), s2 = real North groundswell 0.48m @ 11.15s (358°), ww = 0.72m @ 3.25s
  const partitions = {
    totalWaveHeightM: 1.34,
    totalWavePeriodS: 6.45,
    swell1: {heightM: 0.88, periodS: 4.95, dirDeg: 78},
    swell2: {heightM: 0.48, periodS: 11.15, dirDeg: 358},
    windWave: {heightM: 0.72, periodS: 3.25, dirDeg: 95},
  };

  const offshore = analyzeOffshoreSpectrum(partitions);
  assert.equal(offshore.isSecondarySwellDominant, true);
  assert.equal(offshore.dominantSwellDirDeg, 358);
  assert.equal(offshore.dominantSwellPeriodS, 11.2);
  assert.ok(offshore.totalEnergyKj >= 100 && offshore.totalEnergyKj <= 112);

  const lesteOeste = FORTALEZA_SPOTS.find((s) => s.id === 'leste-oeste')!;
  const nearshore = projectNearshoreSpectrum(partitions, 1.6, lesteOeste);
  // Both Map and Início identify the real North 358° swell as dominant and do NOT falsely shadow it
  assert.equal(nearshore.dominantSwellDirDeg, 358);
  assert.equal(nearshore.isShadowedByMucuripe, false);
  assert.ok(nearshore.nearshoreCleanSwellEnergyKj > 0);
  assert.ok(nearshore.nearshoreTotalEnergyKj >= nearshore.nearshoreCleanSwellEnergyKj);
  assert.ok(nearshore.nearshoreTotalEnergyKj <= offshore.totalEnergyKj);
});
