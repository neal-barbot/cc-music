const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { loadConfig } = require("../src/config");

test("loads defaults without codex home dependency", () => {
  const cfg = loadConfig({ HOME: "/tmp/home" }, "/tmp/work");
  assert.equal(cfg.output.baseRate, 1.0);
  assert.equal(cfg.output.maxRate, 1.8);
  assert.equal(cfg.transitionMs, 250);
  assert.equal(cfg.socketPath, "/tmp/code-music.sock");
  assert.equal(cfg.hookTimeoutMs, 20);
  assert.equal(cfg.output.idleStopMs, 5000);
  assert.equal(cfg.output.fadeInMs, 450);
  assert.equal(cfg.output.fadeOutMs, 900);
  assert.equal(cfg.preset, "studio");
  assert.deepEqual(cfg.studio, {
    baseRate: 1.0,
    maxRate: 1.35,
    minVolume: 0.35,
    maxVolume: 1.0,
    engagedEnergy: 0.18,
    minWorkingEnergy: 0.32,
    maxEnergy: 1.0,
    riseAlpha: 0.45,
    fallAlpha: 0.18,
    decayMs: 4000,
    cooldownMs: 2500,
    idleStopMs: 8000,
    fadeInMs: 900,
    fadeOutMs: 1800,
    transitionMs: 600,
    minUnitsPerSec: 2,
    maxUnitsPerSec: 60,
    minEnergyDelta: 0.015,
  });
  assert.equal(cfg.debug.enabled, false);
  assert.equal(cfg.debug.logPath, "/tmp/code-music-debug.log");
  assert.equal(
    cfg.trackPath,
    path.resolve("/tmp/work", "克罗地亚狂想曲-马克西姆#1QjDJ.mp3"),
  );
});

test("supports env overrides", () => {
  const cfg = loadConfig(
    {
      CODEX_MUSIC_OUTPUT_BASE_RATE: "1.1",
      CODEX_MUSIC_OUTPUT_MAX_RATE: "1.9",
      CODEX_MUSIC_TRANSITION_MS: "700",
      CODEX_MUSIC_TRACK_PATH: "custom.mp3",
      CODEX_MUSIC_SOCKET_PATH: "/tmp/custom.sock",
      CODEX_MUSIC_HOOK_TIMEOUT_MS: "35",
      CODEX_MUSIC_OUTPUT_IDLE_STOP_MS: "2500",
      CODEX_MUSIC_OUTPUT_FADE_IN_MS: "300",
      CODEX_MUSIC_OUTPUT_FADE_OUT_MS: "1200",
      CODEX_MUSIC_PRESET: "pulse",
      CODEX_MUSIC_STUDIO_MIN_VOLUME: "0.2",
      CODEX_MUSIC_STUDIO_MAX_VOLUME: "0.9",
      CODEX_MUSIC_STUDIO_MAX_RATE: "1.25",
      CODEX_MUSIC_STUDIO_DECAY_MS: "3500",
      CODEX_MUSIC_STUDIO_COOLDOWN_MS: "1800",
      CODEX_MUSIC_STUDIO_ENERGY_RISE_ALPHA: "0.55",
      CODEX_MUSIC_STUDIO_ENERGY_FALL_ALPHA: "0.12",
      CODEX_MUSIC_STUDIO_TRANSITION_MS: "500",
      CODEX_MUSIC_DEBUG: "true",
      CODEX_MUSIC_DEBUG_LOG_PATH: "/tmp/log.txt",
    },
    "/tmp/work",
  );

  assert.equal(cfg.output.baseRate, 1.1);
  assert.equal(cfg.output.maxRate, 1.9);
  assert.equal(cfg.transitionMs, 700);
  assert.equal(cfg.socketPath, "/tmp/custom.sock");
  assert.equal(cfg.hookTimeoutMs, 35);
  assert.equal(cfg.output.idleStopMs, 2500);
  assert.equal(cfg.output.fadeInMs, 300);
  assert.equal(cfg.output.fadeOutMs, 1200);
  assert.equal(cfg.preset, "pulse");
  assert.equal(cfg.studio.minVolume, 0.2);
  assert.equal(cfg.studio.maxVolume, 0.9);
  assert.equal(cfg.studio.maxRate, 1.25);
  assert.equal(cfg.studio.decayMs, 3500);
  assert.equal(cfg.studio.cooldownMs, 1800);
  assert.equal(cfg.studio.riseAlpha, 0.55);
  assert.equal(cfg.studio.fallAlpha, 0.12);
  assert.equal(cfg.studio.transitionMs, 500);
  assert.equal(cfg.debug.enabled, true);
  assert.equal(cfg.debug.logPath, "/tmp/log.txt");
  assert.equal(cfg.trackPath, path.resolve("/tmp/work", "custom.mp3"));
});
