const STUDIO_STATES = Object.freeze({
  IDLE: "idle",
  ENGAGED: "engaged",
  WORKING: "working",
  COOLDOWN: "cooldown",
  RESOLVING: "resolving",
});

function clamp(value, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function createStudioState(overrides = {}) {
  return Object.assign({
    state: STUDIO_STATES.IDLE,
    energy: 0,
    rate: 1,
    volume: 0,
    lastProgressAtMs: 0,
  }, overrides);
}

function mapThroughputToEnergy(throughput, config) {
  const minTp = Number(config.minUnitsPerSec);
  const maxTp = Number(config.maxUnitsPerSec);
  const engagedEnergy = clamp(config.engagedEnergy, 0, 1);
  const minWorkingEnergy = clamp(config.minWorkingEnergy, engagedEnergy, 1);
  const maxEnergy = clamp(config.maxEnergy, minWorkingEnergy, 1);

  if (!Number.isFinite(minTp) || !Number.isFinite(maxTp) || maxTp <= minTp) {
    return minWorkingEnergy;
  }

  const tp = Number(throughput);
  if (!Number.isFinite(tp) || tp < minTp) {
    return engagedEnergy;
  }

  const normalized = clamp((tp - minTp) / (maxTp - minTp), 0, 1);
  return minWorkingEnergy + normalized * (maxEnergy - minWorkingEnergy);
}

function smoothEnergy(currentEnergy, targetEnergy, config) {
  const current = clamp(currentEnergy, 0, 1);
  const target = clamp(targetEnergy, 0, 1);
  const alpha = target >= current
    ? clamp(config.riseAlpha, 0, 1)
    : clamp(config.fallAlpha, 0, 1);

  return current + (target - current) * alpha;
}

function decayEnergy(currentEnergy, elapsedMs, config) {
  const current = clamp(currentEnergy, 0, 1);
  const decayMs = Number(config.decayMs);
  if (!Number.isFinite(decayMs) || decayMs <= 0) return 0;

  const progress = clamp(Number(elapsedMs) / decayMs, 0, 1);
  return current * (1 - progress);
}

function roundAudio(value) {
  return Math.round(value * 1000) / 1000;
}

function mapEnergyToAudio(energy, config) {
  const e = clamp(energy, 0, 1);
  const baseRate = Number(config.baseRate);
  const maxRate = Number(config.maxRate);
  const minVolume = Number(config.minVolume);
  const maxVolume = Number(config.maxVolume);

  const safeBaseRate = Number.isFinite(baseRate) ? baseRate : 1;
  const safeMaxRate = Number.isFinite(maxRate) && maxRate >= safeBaseRate
    ? maxRate
    : safeBaseRate;
  const safeMinVolume = clamp(minVolume, 0, 1);
  const safeMaxVolume = clamp(maxVolume, safeMinVolume, 1);

  return {
    rate: roundAudio(safeBaseRate + e * (safeMaxRate - safeBaseRate)),
    volume: roundAudio(safeMinVolume + e * (safeMaxVolume - safeMinVolume)),
  };
}

module.exports = {
  STUDIO_STATES,
  clamp,
  createStudioState,
  mapThroughputToEnergy,
  smoothEnergy,
  decayEnergy,
  mapEnergyToAudio,
};
