const path = require("path");
const os = require("os");

function parseNumber(input, fallback) {
  if (input === undefined || input === null || input === "") {
    return fallback;
  }
  const value = Number(input);
  return Number.isFinite(value) ? value : fallback;
}

function parseBoolean(input, fallback) {
  if (input === undefined || input === null || input === "") {
    return fallback;
  }
  const normalized = String(input).toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  return fallback;
}

function resolveDefaultTrack(cwd) {
  return path.resolve(cwd, "克罗地亚狂想曲-马克西姆#1QjDJ.mp3");
}

function loadConfig(env = process.env, cwd = process.cwd()) {
  return {
    preset: env.CODEX_MUSIC_PRESET || "studio",
    trackPath: path.resolve(
      cwd,
      env.CODEX_MUSIC_TRACK_PATH || resolveDefaultTrack(cwd),
    ),
    output: {
      baseRate: parseNumber(env.CODEX_MUSIC_OUTPUT_BASE_RATE, 1.0),
      maxRate: parseNumber(env.CODEX_MUSIC_OUTPUT_MAX_RATE, 1.8),
      minUnitsPerSec: parseNumber(env.CODEX_MUSIC_OUTPUT_MIN_UNITS_PER_SEC, 2),
      maxUnitsPerSec: parseNumber(env.CODEX_MUSIC_OUTPUT_MAX_UNITS_PER_SEC, 60),
      windowMs: parseNumber(env.CODEX_MUSIC_OUTPUT_WINDOW_MS, 3000),
      smoothingAlpha: parseNumber(env.CODEX_MUSIC_OUTPUT_SMOOTHING_ALPHA, 0.35),
      minRateDelta: parseNumber(env.CODEX_MUSIC_OUTPUT_MIN_RATE_DELTA, 0.03),
      idleStopMs: parseNumber(env.CODEX_MUSIC_OUTPUT_IDLE_STOP_MS, 5000),
      fadeInMs: parseNumber(env.CODEX_MUSIC_OUTPUT_FADE_IN_MS, 450),
      fadeOutMs: parseNumber(env.CODEX_MUSIC_OUTPUT_FADE_OUT_MS, 900),
    },
    studio: {
      baseRate: parseNumber(env.CODEX_MUSIC_STUDIO_BASE_RATE, 1.0),
      maxRate: parseNumber(env.CODEX_MUSIC_STUDIO_MAX_RATE, 1.35),
      minVolume: parseNumber(env.CODEX_MUSIC_STUDIO_MIN_VOLUME, 0.35),
      maxVolume: parseNumber(env.CODEX_MUSIC_STUDIO_MAX_VOLUME, 1.0),
      engagedEnergy: parseNumber(env.CODEX_MUSIC_STUDIO_ENGAGED_ENERGY, 0.18),
      minWorkingEnergy: parseNumber(
        env.CODEX_MUSIC_STUDIO_MIN_WORKING_ENERGY,
        0.32,
      ),
      maxEnergy: parseNumber(env.CODEX_MUSIC_STUDIO_MAX_ENERGY, 1.0),
      riseAlpha: parseNumber(env.CODEX_MUSIC_STUDIO_ENERGY_RISE_ALPHA, 0.45),
      fallAlpha: parseNumber(env.CODEX_MUSIC_STUDIO_ENERGY_FALL_ALPHA, 0.18),
      decayMs: parseNumber(env.CODEX_MUSIC_STUDIO_DECAY_MS, 4000),
      cooldownMs: parseNumber(env.CODEX_MUSIC_STUDIO_COOLDOWN_MS, 2500),
      idleStopMs: parseNumber(env.CODEX_MUSIC_STUDIO_IDLE_STOP_MS, 8000),
      fadeInMs: parseNumber(env.CODEX_MUSIC_STUDIO_FADE_IN_MS, 900),
      fadeOutMs: parseNumber(env.CODEX_MUSIC_STUDIO_FADE_OUT_MS, 1800),
      transitionMs: parseNumber(env.CODEX_MUSIC_STUDIO_TRANSITION_MS, 600),
      minUnitsPerSec: parseNumber(
        env.CODEX_MUSIC_STUDIO_MIN_UNITS_PER_SEC,
        2,
      ),
      maxUnitsPerSec: parseNumber(
        env.CODEX_MUSIC_STUDIO_MAX_UNITS_PER_SEC,
        60,
      ),
      minEnergyDelta: parseNumber(
        env.CODEX_MUSIC_STUDIO_MIN_ENERGY_DELTA,
        0.015,
      ),
    },
    transitionMs: parseNumber(env.CODEX_MUSIC_TRANSITION_MS, 250),
    codexCommand: env.CODEX_MUSIC_CODEX_CMD || "codex",
    socketPath: env.CODEX_MUSIC_SOCKET_PATH || "/tmp/code-music.sock",
    hookTimeoutMs: parseNumber(env.CODEX_MUSIC_HOOK_TIMEOUT_MS, 20),
    debug: {
      enabled: parseBoolean(env.CODEX_MUSIC_DEBUG, false),
      logPath: env.CODEX_MUSIC_DEBUG_LOG_PATH || "/tmp/code-music-debug.log",
    },
    library: {
      dir: env.CODEX_MUSIC_LIBRARY_DIR || path.join(os.homedir(), ".cc-music", "tracks"),
    },
    jukebox: {
      minTrackPlayMs: parseNumber(env.CODEX_MUSIC_JUKEBOX_MIN_PLAY_MS, 300000),
      langWeight: parseNumber(env.CODEX_MUSIC_JUKEBOX_LANG_WEIGHT, 0.5),
      timeWeight: parseNumber(env.CODEX_MUSIC_JUKEBOX_TIME_WEIGHT, 0.3),
      moodWeight: parseNumber(env.CODEX_MUSIC_JUKEBOX_MOOD_WEIGHT, 0.2),
      maxRecentTracks: parseNumber(env.CODEX_MUSIC_JUKEBOX_MAX_RECENT, 3),
      switchEnergyThreshold: parseNumber(env.CODEX_MUSIC_JUKEBOX_SWITCH_ENERGY, 0.35),
    },
    provider: {
      name: env.CODEX_MUSIC_PROVIDER || "null",
    },
    mood: env.CODEX_MUSIC_MOOD || null,
    statusFilePath: env.CODEX_MUSIC_STATUS_FILE || "/tmp/code-music-status.json",
  };
}

module.exports = {
  loadConfig,
};
