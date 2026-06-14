const test = require("node:test");
const assert = require("node:assert/strict");
const {
  STUDIO_STATES,
  clamp,
  createStudioState,
  mapThroughputToEnergy,
  smoothEnergy,
  decayEnergy,
  mapEnergyToAudio,
} = require("../src/studio-mode");

test("createStudioState returns a quiet idle baseline", () => {
  const state = createStudioState();
  assert.equal(state.state, STUDIO_STATES.IDLE);
  assert.equal(state.energy, 0);
  assert.equal(state.rate, 1);
  assert.equal(state.volume, 0);
});

test("mapThroughputToEnergy clamps to the configured range", () => {
  const config = {
    minUnitsPerSec: 2,
    maxUnitsPerSec: 60,
    engagedEnergy: 0.18,
    minWorkingEnergy: 0.32,
    maxEnergy: 1,
  };

  assert.equal(mapThroughputToEnergy(0, config), 0.18);
  assert.equal(mapThroughputToEnergy(2, config), 0.32);
  assert.equal(mapThroughputToEnergy(60, config), 1);
  assert.equal(mapThroughputToEnergy(600, config), 1);

  const mid = mapThroughputToEnergy(31, config);
  assert.ok(mid > 0.64 && mid < 0.68, `mid=${mid}`);
});

test("smoothEnergy rises faster than it falls", () => {
  const rising = smoothEnergy(0.2, 1, { riseAlpha: 0.5, fallAlpha: 0.15 });
  const falling = smoothEnergy(1, 0.2, { riseAlpha: 0.5, fallAlpha: 0.15 });

  assert.ok(Math.abs(rising - 0.6) < Number.EPSILON, `rising=${rising}`);
  assert.equal(falling, 0.88);
});

test("smoothEnergy preserves small deltas near endpoints", () => {
  const rising = smoothEnergy(0.999, 1, { riseAlpha: 0.1, fallAlpha: 0.1 });
  const falling = smoothEnergy(0.001, 0, { riseAlpha: 0.1, fallAlpha: 0.1 });

  assert.ok(rising > 0.999 && rising < 1, `rising=${rising}`);
  assert.ok(falling > 0 && falling < 0.001, `falling=${falling}`);
});

test("decayEnergy lowers energy according to elapsed time", () => {
  const next = decayEnergy(0.8, 1000, { decayMs: 4000 });
  assert.ok(next > 0.59 && next < 0.61, `next=${next}`);
  assert.equal(decayEnergy(0.8, 5000, { decayMs: 4000 }), 0);
});

test("mapEnergyToAudio maps energy to tasteful Studio bounds", () => {
  const config = {
    baseRate: 1,
    maxRate: 1.35,
    minVolume: 0.35,
    maxVolume: 1,
  };

  assert.deepEqual(mapEnergyToAudio(0, config), { rate: 1, volume: 0.35 });
  assert.deepEqual(mapEnergyToAudio(1, config), { rate: 1.35, volume: 1 });

  const mid = mapEnergyToAudio(0.5, config);
  assert.equal(mid.rate, 1.175);
  assert.equal(mid.volume, 0.675);
});

test("clamp handles invalid input conservatively", () => {
  assert.equal(clamp(Number.NaN, 0, 1), 0);
  assert.equal(clamp(-4, 0, 1), 0);
  assert.equal(clamp(4, 0, 1), 1);
});
