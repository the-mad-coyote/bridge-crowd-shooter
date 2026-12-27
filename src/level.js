import { SETTINGS, bossZForStage } from './settings.js';

/**
 * Procedural level layout. Builds the deterministic spawn lists for gates,
 * barrels and enemy waves across the full bridge length. Called once per
 * stage; the managers consume the returned data and re-read it on reset.
 */
export function buildLevelLayout(stage = 1) {
  const bossZ = bossZForStage(stage);
  return {
    stage,
    bossZ,
    gates: buildGatePlacements(bossZ),
    barrels: buildBarrelPositions(bossZ),
    waves: buildWaveTriggers(bossZ, stage),
  };
}

/** Hand-placed divider-section gates + procedurally generated gate pairs. */
function buildGatePlacements(bossZ) {
  const g = SETTINGS.gates;
  const placements = [...g.placements];
  const p = g.procedural;
  const endZ = bossZ + p.endZOffset;
  const span = p.startZ - endZ;

  let i = 0;
  for (let z = p.startZ; z >= endZ; z -= p.spacing, i++) {
    const t = (p.startZ - z) / span; // 0 near the start -> 1 near the boss
    const good = { op: 'add', value: Math.round(3 + t * 9) }; // +3 -> +12
    const bad = { op: 'sub', value: Math.round(2 + t * 6) }; // -2 -> -8
    if (i % 3 === 2) {
      good.op = 'mult';
      good.value = 2;
    }
    const goodLeft = i % 2 === 0;
    placements.push({
      z: Math.round(z),
      left: goodLeft ? good : bad,
      right: goodLeft ? bad : good,
    });
  }
  return placements;
}

/** One destructible barrel per step, cycling through lateral offsets. */
function buildBarrelPositions(bossZ) {
  const cfg = SETTINGS.barrels.procedural;
  const endZ = bossZ + cfg.endZOffset;
  const positions = [];
  let i = 0;
  for (let z = cfg.startZ; z >= endZ; z -= cfg.spacing, i++) {
    positions.push({ x: cfg.xs[i % cfg.xs.length], z: Math.round(z) });
  }
  return positions;
}

/**
 * Dense stationary carpet: full-width enemy blocks every `spacing` units from
 * startZ to the boss. Each block is `rows` rows deep; row count scales per
 * stage. enemies.js lays them out on a tight grid, skipping the pad lane,
 * divider strips, gates and barrels.
 */
function buildWaveTriggers(bossZ, stage) {
  const cfg = SETTINGS.enemies.carpet;
  const gaps = SETTINGS.enemies.gaps;
  const endZ = bossZ + cfg.endZOffset;
  const stageScale = 1 + (stage - 1) * SETTINGS.stage.waveSizePerStage;
  const waves = [];
  let i = 0;
  const ed = SETTINGS.enemies.earlyDensity;
  for (let z = cfg.startZ; z >= endZ; z -= cfg.spacing, i++) {
    // v1.9.0: first-quarter density ramps from minFactor to 1.0 (~45% fewer
    // early enemies), reaching full density by the quarter mark.
    const progress = Math.min(1, Math.max(0, (cfg.startZ - z) / Math.max(1, cfg.startZ - endZ)));
    const densityFactor = progress < ed.quarter
      ? ed.minFactor + (1 - ed.minFactor) * (progress / ed.quarter) : 1;
    // v1.9.13: waves overlapping a divider spawn on one side only.
    const rows = Math.max(1, Math.round(cfg.rows * stageScale * densityFactor));
    const baseZ = Math.round(z) - SETTINGS.enemies.waveLead;
    const overlapsDivider = SETTINGS.bridge.dividerSections.some((s) => baseZ <= s.zStart && baseZ - (rows - 1) * SETTINGS.enemies.formation.rowSpacing >= s.zEnd);
    waves.push({
      triggerZ: Math.round(z),
      rows,
      // Tactical gaps: Z breathing row every `everyRows` rows + a lateral
      // corridor cycled per wave (deterministic for a given stage)
      gapEvery: gaps.everyRows,
      gapStyle: gaps.styles[i % gaps.styles.length],
      dividerSide: overlapsDivider ? (i % 2 === 0 ? 1 : -1) : 0,
    });
  }
  return waves;
}