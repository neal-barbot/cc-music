# Studio Mode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build Studio Mode as the default Code Music experience: a tasteful state-and-energy model that makes music fade in, breathe with agent progress, decay during pauses, and fade out naturally.

**Architecture:** Keep the current hook -> daemon -> `OutputSessionController` -> `MusicController` -> Swift player architecture. Add a focused `studio-mode.js` module for state and energy math, extend the player API with volume control, then have `OutputSessionController` drive rate and volume from Studio energy instead of direct throughput alone.

**Tech Stack:** Node.js CommonJS, `node:test`, macOS Swift `AVAudioPlayer`, Unix socket daemon.

---

## Scope Check

This plan implements one subsystem: the default Studio Mode audio behavior. It does not add a GUI, LaunchAgent, installer, subagent introspection, or Codex stream parser.

## File Structure

- Create: `code_music/src/studio-mode.js`
  - Pure functions and constants for Studio states, energy mapping, audio mapping, and decay.
  - No process, socket, or audio side effects.
- Modify: `code_music/src/config.js`
  - Add `CODEX_MUSIC_PRESET`.
  - Add Studio defaults while preserving existing output env overrides.
- Modify: `code_music/src/music-controller.js`
  - Add `setVolume(volume, transitionMs)`.
- Modify: `code_music/scripts/audio_player.swift`
  - Add a `setVolume` JSON-RPC command using the existing `fadeVolume` helper.
- Modify: `code_music/src/output-session-controller.js`
  - Replace direct active/rate behavior with Studio state, energy, cooldown timer, and idle timer.
  - Keep exported `mapThroughputToRate` for existing tests and compatibility, but add Studio exports from `studio-mode.js`.
- Modify: `code_music/src/daemon.js`
  - Pass the existing debug logger into `OutputSessionController`.
  - Log state, energy, rate, volume, and sample count after each event.
- Modify: `code_music/tests/config.test.js`
  - Cover Studio defaults and env overrides.
- Create: `code_music/tests/studio-mode.test.js`
  - Cover pure Studio energy and audio mapping.
- Modify: `code_music/tests/output-session-controller.test.js`
  - Cover state transitions, volume/rate calls, cooldown decay, and stop fade-out.
- Modify: `code_music/README.md`
  - Explain Studio Mode defaults and the manual test flow.

## Task 1: Add Studio Mode Pure Model

**Files:**
- Create: `code_music/src/studio-mode.js`
- Create: `code_music/tests/studio-mode.test.js`

- [ ] **Step 1: Write failing pure-model tests**

Create `code_music/tests/studio-mode.test.js`:

```js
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

  assert.equal(rising, 0.6);
  assert.equal(falling, 0.88);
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
```

- [ ] **Step 2: Run pure-model tests and verify failure**

Run:

```bash
node --test code_music/tests/studio-mode.test.js
```

Expected: FAIL with `Cannot find module '../src/studio-mode'`.

- [ ] **Step 3: Implement the pure Studio model**

Create `code_music/src/studio-mode.js`:

```js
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

  const normalized = clamp((Number(throughput) - minTp) / (maxTp - minTp), 0, 1);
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
```

- [ ] **Step 4: Verify pure-model tests pass**

Run:

```bash
node --test code_music/tests/studio-mode.test.js
```

Expected: PASS, 6 tests.

- [ ] **Step 5: Commit pure model**

Run:

```bash
git add code_music/src/studio-mode.js code_music/tests/studio-mode.test.js
git commit -m "feat: add studio mode energy model"
```

Expected: commit succeeds and includes only those two files.

## Task 2: Add Studio Defaults to Config

**Files:**
- Modify: `code_music/src/config.js`
- Modify: `code_music/tests/config.test.js`

- [ ] **Step 1: Write failing config assertions**

Modify `code_music/tests/config.test.js` so the first test includes these assertions after the existing fade assertions:

```js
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
```

Modify the second test env object to include:

```js
      CODEX_MUSIC_PRESET: "pulse",
      CODEX_MUSIC_STUDIO_MIN_VOLUME: "0.2",
      CODEX_MUSIC_STUDIO_MAX_VOLUME: "0.9",
      CODEX_MUSIC_STUDIO_MAX_RATE: "1.25",
      CODEX_MUSIC_STUDIO_DECAY_MS: "3500",
      CODEX_MUSIC_STUDIO_COOLDOWN_MS: "1800",
      CODEX_MUSIC_STUDIO_ENERGY_RISE_ALPHA: "0.55",
      CODEX_MUSIC_STUDIO_ENERGY_FALL_ALPHA: "0.12",
      CODEX_MUSIC_STUDIO_TRANSITION_MS: "500",
```

Add these assertions near the end of the second test:

```js
  assert.equal(cfg.preset, "pulse");
  assert.equal(cfg.studio.minVolume, 0.2);
  assert.equal(cfg.studio.maxVolume, 0.9);
  assert.equal(cfg.studio.maxRate, 1.25);
  assert.equal(cfg.studio.decayMs, 3500);
  assert.equal(cfg.studio.cooldownMs, 1800);
  assert.equal(cfg.studio.riseAlpha, 0.55);
  assert.equal(cfg.studio.fallAlpha, 0.12);
  assert.equal(cfg.studio.transitionMs, 500);
```

- [ ] **Step 2: Run config tests and verify failure**

Run:

```bash
node --test code_music/tests/config.test.js
```

Expected: FAIL because `cfg.preset` and `cfg.studio` are undefined.

- [ ] **Step 3: Implement config parsing**

Modify `code_music/src/config.js`. Keep the existing helpers and `output` object. Add this top-level property before `trackPath`:

```js
    preset: env.CODEX_MUSIC_PRESET || "studio",
```

Add this top-level `studio` object immediately after the existing `output` object:

```js
    studio: {
      baseRate: parseNumber(env.CODEX_MUSIC_STUDIO_BASE_RATE, 1.0),
      maxRate: parseNumber(env.CODEX_MUSIC_STUDIO_MAX_RATE, 1.35),
      minVolume: parseNumber(env.CODEX_MUSIC_STUDIO_MIN_VOLUME, 0.35),
      maxVolume: parseNumber(env.CODEX_MUSIC_STUDIO_MAX_VOLUME, 1.0),
      engagedEnergy: parseNumber(env.CODEX_MUSIC_STUDIO_ENGAGED_ENERGY, 0.18),
      minWorkingEnergy: parseNumber(env.CODEX_MUSIC_STUDIO_MIN_WORKING_ENERGY, 0.32),
      maxEnergy: parseNumber(env.CODEX_MUSIC_STUDIO_MAX_ENERGY, 1.0),
      riseAlpha: parseNumber(env.CODEX_MUSIC_STUDIO_ENERGY_RISE_ALPHA, 0.45),
      fallAlpha: parseNumber(env.CODEX_MUSIC_STUDIO_ENERGY_FALL_ALPHA, 0.18),
      decayMs: parseNumber(env.CODEX_MUSIC_STUDIO_DECAY_MS, 4000),
      cooldownMs: parseNumber(env.CODEX_MUSIC_STUDIO_COOLDOWN_MS, 2500),
      idleStopMs: parseNumber(env.CODEX_MUSIC_STUDIO_IDLE_STOP_MS, 8000),
      fadeInMs: parseNumber(env.CODEX_MUSIC_STUDIO_FADE_IN_MS, 900),
      fadeOutMs: parseNumber(env.CODEX_MUSIC_STUDIO_FADE_OUT_MS, 1800),
      transitionMs: parseNumber(env.CODEX_MUSIC_STUDIO_TRANSITION_MS, 600),
      minUnitsPerSec: parseNumber(env.CODEX_MUSIC_STUDIO_MIN_UNITS_PER_SEC, 2),
      maxUnitsPerSec: parseNumber(env.CODEX_MUSIC_STUDIO_MAX_UNITS_PER_SEC, 60),
      minEnergyDelta: parseNumber(env.CODEX_MUSIC_STUDIO_MIN_ENERGY_DELTA, 0.015),
    },
```

- [ ] **Step 4: Verify config tests pass**

Run:

```bash
node --test code_music/tests/config.test.js
```

Expected: PASS, 2 tests.

- [ ] **Step 5: Commit config changes**

Run:

```bash
git add code_music/src/config.js code_music/tests/config.test.js
git commit -m "feat: add studio mode config"
```

Expected: commit succeeds and includes only config and config tests.

## Task 3: Add Player Volume Command

**Files:**
- Modify: `code_music/src/music-controller.js`
- Modify: `code_music/scripts/audio_player.swift`

- [ ] **Step 1: Add JS player API**

Modify `code_music/src/music-controller.js` by adding this method after `setPlaybackRate`:

```js
  async setVolume(volume, transitionMs) {
    await this.#request("setVolume", { volume, transitionMs });
  }
```

- [ ] **Step 2: Add Swift command handling**

Modify `code_music/scripts/audio_player.swift`. Add this switch case after `setRate`:

```swift
            case "setVolume":
                let volume = cmd.params?["volume"]?.asDouble ?? 1.0
                let transitionMs = cmd.params?["transitionMs"]?.asDouble ?? 0
                setVolume(volume: Float(volume), transitionMs: transitionMs)
                reply(id: cmd.id, result: state())
```

Add this method after `setRate`:

```swift
    private func setVolume(volume: Float, transitionMs: Double) {
        let clamped = min(max(volume, 0), 1)
        targetVolume = clamped
        fadeVolume(to: clamped, durationMs: transitionMs)
    }
```

- [ ] **Step 3: Manually verify the player volume command**

Run:

```bash
cd code_music
node - <<'NODE'
const path = require("path");
const { MusicController } = require("./src/music-controller");

(async () => {
  const music = new MusicController();
  await music.start();
  await music.loadTrack(path.resolve(process.cwd(), "克罗地亚狂想曲-马克西姆#1QjDJ.mp3"));
  await music.playLoop(200);
  await music.setVolume(0.25, 100);
  await new Promise((resolve) => setTimeout(resolve, 250));
  const low = await music.getPlaybackState();
  await music.setVolume(0.8, 100);
  await new Promise((resolve) => setTimeout(resolve, 250));
  const high = await music.getPlaybackState();
  await music.stop(100);
  await new Promise((resolve) => setTimeout(resolve, 200));
  await music.shutdown();
  console.log(JSON.stringify({ lowVolume: low.volume, highVolume: high.volume }));
})().catch((error) => {
  console.error(error.stack || error.message);
  process.exit(1);
});
NODE
```

Expected: JSON output with `lowVolume` near `0.25` and `highVolume` near `0.8`. Audio should become quieter and louder during the run.

- [ ] **Step 4: Run full tests**

Run:

```bash
npm test
```

Expected: PASS, with the existing legacy skip unchanged.

- [ ] **Step 5: Commit player volume command**

Run:

```bash
git add code_music/src/music-controller.js code_music/scripts/audio_player.swift
git commit -m "feat: add player volume control"
```

Expected: commit succeeds and includes only the JS controller and Swift player.

## Task 4: Implement Studio State in OutputSessionController

**Files:**
- Modify: `code_music/src/output-session-controller.js`
- Modify: `code_music/tests/output-session-controller.test.js`

- [ ] **Step 1: Replace fake music with volume support in tests**

Modify `createFakeMusic()` in `code_music/tests/output-session-controller.test.js` so it includes `setVolume`:

```js
function createFakeMusic() {
  const calls = [];
  return {
    calls,
    async playLoop(fadeInMs) {
      calls.push(["playLoop", fadeInMs]);
    },
    async stop(fadeOutMs) {
      calls.push(["stop", fadeOutMs]);
    },
    async setPlaybackRate(rate, transitionMs) {
      calls.push(["setRate", rate, transitionMs]);
    },
    async setVolume(volume, transitionMs) {
      calls.push(["setVolume", volume, transitionMs]);
    },
  };
}
```

- [ ] **Step 2: Add failing Studio state transition test**

Append this test to `code_music/tests/output-session-controller.test.js`:

```js
test("studio mode transitions through engaged, working, cooldown, and resolving", async () => {
  const music = createFakeMusic();
  let nowMs = 1000;
  const timeouts = [];
  const controller = new OutputSessionController(
    {
      preset: "studio",
      studio: {
        baseRate: 1.0,
        maxRate: 1.35,
        minVolume: 0.35,
        maxVolume: 1.0,
        engagedEnergy: 0.18,
        minWorkingEnergy: 0.32,
        maxEnergy: 1.0,
        riseAlpha: 1,
        fallAlpha: 1,
        decayMs: 4000,
        cooldownMs: 1000,
        idleStopMs: 5000,
        fadeInMs: 900,
        fadeOutMs: 1800,
        transitionMs: 600,
        minUnitsPerSec: 2,
        maxUnitsPerSec: 60,
        minEnergyDelta: 0.001,
      },
      output: {
        baseRate: 1.0,
        maxRate: 1.8,
        minUnitsPerSec: 2,
        maxUnitsPerSec: 60,
        windowMs: 3000,
        smoothingAlpha: 1,
        minRateDelta: 0.01,
        idleStopMs: 5000,
        fadeInMs: 450,
        fadeOutMs: 900,
      },
      transitionMs: 50,
    },
    music,
    {
      now: () => nowMs,
      ensurePlayerReady: async () => {},
      setTimeoutFn: (fn, ms) => {
        const handle = { fn, ms, active: true };
        timeouts.push(handle);
        return handle;
      },
      clearTimeoutFn: (handle) => {
        handle.active = false;
      },
    },
  );

  await controller.handleEvent({ type: "activity-start", ts: nowMs });
  assert.equal(controller.getState().studioState, "engaged");
  assert.equal(controller.getState().energy, 0.18);
  assert.deepEqual(music.calls.find((c) => c[0] === "playLoop"), ["playLoop", 900]);

  nowMs += 250;
  await controller.handleEvent({ type: "activity-progress", ts: nowMs, outputUnits: 40 });
  const workingState = controller.getState();
  assert.equal(workingState.studioState, "working");
  assert.ok(workingState.energy > 0.32);
  assert.ok(music.calls.some((c) => c[0] === "setRate" && c[1] > 1.0 && c[1] <= 1.35));
  assert.ok(music.calls.some((c) => c[0] === "setVolume" && c[1] > 0.35 && c[1] <= 1.0));

  const cooldownTimer = timeouts.find((t) => t.ms === 1000 && t.active);
  nowMs += 1000;
  await cooldownTimer.fn();
  assert.equal(controller.getState().studioState, "cooldown");
  assert.ok(controller.getState().energy < workingState.energy);

  await controller.handleEvent({ type: "activity-stop", ts: nowMs + 100 });
  assert.equal(controller.getState().studioState, "idle");
  assert.equal(controller.getState().energy, 0);
  assert.deepEqual(music.calls.find((c) => c[0] === "stop"), ["stop", 1800]);
});
```

- [ ] **Step 3: Run controller tests and verify failure**

Run:

```bash
node --test code_music/tests/output-session-controller.test.js
```

Expected: FAIL because `studioState`, `energy`, and `setVolume` behavior do not exist yet.

- [ ] **Step 4: Implement Studio mode controller logic**

Replace the contents of `code_music/src/output-session-controller.js` with:

```js
const {
  STUDIO_STATES,
  createStudioState,
  mapThroughputToEnergy,
  smoothEnergy,
  decayEnergy,
  mapEnergyToAudio,
} = require("./studio-mode");

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function mapThroughputToRate(throughput, config) {
  const base = Number(config.baseRate);
  const max = Number(config.maxRate);
  const minTp = Number(config.minUnitsPerSec);
  const maxTp = Number(config.maxUnitsPerSec);

  if (!Number.isFinite(base) || !Number.isFinite(max)) return 1.0;
  if (max <= base) return base;
  if (!Number.isFinite(minTp) || !Number.isFinite(maxTp) || maxTp <= minTp) {
    return base;
  }

  const normalized = clamp((throughput - minTp) / (maxTp - minTp), 0, 1);
  return base + (max - base) * normalized;
}

class OutputSessionController {
  constructor(config, music, deps = {}) {
    this.config = config;
    this.music = music;
    this.now = deps.now || (() => Date.now());
    this.ensurePlayerReady = deps.ensurePlayerReady || (async () => {});
    this.setTimeoutFn = deps.setTimeoutFn || setTimeout;
    this.clearTimeoutFn = deps.clearTimeoutFn || clearTimeout;
    this.debug = deps.debug || null;

    this.active = false;
    this.currentRate = config.output.baseRate;
    this.currentVolume = 0;
    this.samples = [];
    this.smoothedThroughput = 0;
    this.rateInFlight = false;
    this.volumeInFlight = false;
    this.idleTimer = null;
    this.cooldownTimer = null;
    this.studio = createStudioState();
  }

  getState() {
    return {
      active: this.active,
      rate: this.currentRate,
      volume: this.currentVolume,
      smoothedThroughput: this.smoothedThroughput,
      sampleCount: this.samples.length,
      hasIdleTimer: Boolean(this.idleTimer),
      hasCooldownTimer: Boolean(this.cooldownTimer),
      studioState: this.studio.state,
      energy: this.studio.energy,
    };
  }

  async handleEvent(event) {
    if (!event || typeof event.type !== "string") return;

    if (this.#isStudioMode()) {
      await this.#handleStudioEvent(event);
      return;
    }

    await this.#handleLegacyEvent(event);
  }

  async shutdown() {
    await this.#stop();
  }

  #isStudioMode() {
    return (this.config.preset || "studio") === "studio" && this.config.studio;
  }

  async #handleLegacyEvent(event) {
    if (event.type === "activity-start") {
      await this.#startLegacy();
      return;
    }

    if (event.type === "activity-progress") {
      if (!this.active) await this.#startLegacy();
      await this.#applyLegacyProgress(event);
      return;
    }

    if (event.type === "activity-stop") {
      await this.#stop();
    }
  }

  async #handleStudioEvent(event) {
    if (event.type === "activity-start") {
      await this.#startStudio();
      return;
    }

    if (event.type === "activity-progress") {
      if (!this.active) await this.#startStudio();
      await this.#applyStudioProgress(event);
      return;
    }

    if (event.type === "activity-stop") {
      await this.#stop();
    }
  }

  async #startLegacy() {
    if (this.active) return;
    await this.ensurePlayerReady();

    this.active = true;
    this.samples = [];
    this.smoothedThroughput = 0;
    this.currentRate = this.config.output.baseRate;

    await this.music.playLoop(this.config.output.fadeInMs);
    await this.music.setPlaybackRate(this.currentRate, 0);
    this.#scheduleIdleStop(this.config.output.idleStopMs);
  }

  async #applyLegacyProgress(event) {
    this.#scheduleIdleStop(this.config.output.idleStopMs);

    const ts = Number.isFinite(Number(event.ts)) ? Number(event.ts) : this.now();
    const units = Number.isFinite(Number(event.outputUnits))
      ? Math.max(0, Number(event.outputUnits))
      : 1;

    this.samples.push({ ts, units });
    const cutoff = ts - this.config.output.windowMs;
    this.samples = this.samples.filter((s) => s.ts >= cutoff);

    const throughput = this.#estimateThroughput();
    this.smoothedThroughput = this.#smoothThroughput(throughput);

    const nextRate = mapThroughputToRate(this.smoothedThroughput, this.config.output);
    if (Math.abs(nextRate - this.currentRate) < this.config.output.minRateDelta) return;
    await this.#applyRate(nextRate, this.config.transitionMs);
  }

  async #startStudio() {
    if (this.active) return;
    await this.ensurePlayerReady();

    const cfg = this.config.studio;
    const audio = mapEnergyToAudio(cfg.engagedEnergy, cfg);

    this.active = true;
    this.samples = [];
    this.smoothedThroughput = 0;
    this.studio = createStudioState({
      state: STUDIO_STATES.ENGAGED,
      energy: cfg.engagedEnergy,
      rate: audio.rate,
      volume: audio.volume,
      lastProgressAtMs: this.now(),
    });
    this.currentRate = audio.rate;
    this.currentVolume = audio.volume;

    await this.music.playLoop(cfg.fadeInMs);
    await this.#applyAudio(audio, 0);
    this.#scheduleCooldown();
    this.#scheduleIdleStop(cfg.idleStopMs);
    this.#logStudioState("studio-start");
  }

  async #applyStudioProgress(event) {
    const cfg = this.config.studio;
    const ts = Number.isFinite(Number(event.ts)) ? Number(event.ts) : this.now();
    const units = Number.isFinite(Number(event.outputUnits))
      ? Math.max(0, Number(event.outputUnits))
      : 1;

    this.samples.push({ ts, units });
    const cutoff = ts - this.config.output.windowMs;
    this.samples = this.samples.filter((s) => s.ts >= cutoff);

    const throughput = this.#estimateThroughput();
    this.smoothedThroughput = this.#smoothThroughput(throughput);
    const targetEnergy = mapThroughputToEnergy(this.smoothedThroughput, cfg);
    const nextEnergy = smoothEnergy(this.studio.energy, targetEnergy, cfg);

    this.studio.state = STUDIO_STATES.WORKING;
    this.studio.energy = nextEnergy;
    this.studio.lastProgressAtMs = ts;

    const audio = mapEnergyToAudio(nextEnergy, cfg);
    await this.#applyAudioIfChanged(audio, cfg.transitionMs);
    this.#scheduleCooldown();
    this.#scheduleIdleStop(cfg.idleStopMs);
    this.#logStudioState("studio-progress");
  }

  async #enterCooldown() {
    if (!this.active || !this.#isStudioMode()) return;

    const cfg = this.config.studio;
    const elapsedMs = Math.max(0, this.now() - this.studio.lastProgressAtMs);
    const nextEnergy = decayEnergy(this.studio.energy, elapsedMs, cfg);

    this.studio.state = STUDIO_STATES.COOLDOWN;
    this.studio.energy = nextEnergy;

    const audio = mapEnergyToAudio(nextEnergy, cfg);
    await this.#applyAudioIfChanged(audio, cfg.transitionMs);
    this.#logStudioState("studio-cooldown");
  }

  async #stop() {
    if (!this.active) return;
    this.#clearIdleStop();
    this.#clearCooldown();

    const fadeOutMs = this.#isStudioMode()
      ? this.config.studio.fadeOutMs
      : this.config.output.fadeOutMs;

    this.active = false;
    this.samples = [];
    this.smoothedThroughput = 0;
    this.currentRate = this.#isStudioMode() ? this.config.studio.baseRate : this.config.output.baseRate;
    this.currentVolume = 0;
    this.studio = createStudioState({ state: STUDIO_STATES.RESOLVING });

    await this.music.stop(fadeOutMs);
    this.studio = createStudioState();
    this.#logStudioState("studio-stop");
  }

  #estimateThroughput() {
    if (this.samples.length === 0) return 0;
    if (this.samples.length === 1) {
      const seconds = Math.max(0.2, this.config.output.windowMs / 1000);
      return this.samples[0].units / seconds;
    }

    const firstTs = this.samples[0].ts;
    const lastTs = this.samples[this.samples.length - 1].ts;
    const seconds = Math.max(0.2, (lastTs - firstTs) / 1000);
    const totalUnits = this.samples.reduce((sum, s) => sum + s.units, 0);
    return totalUnits / seconds;
  }

  #smoothThroughput(current) {
    const alpha = this.config.output.smoothingAlpha;
    if (!Number.isFinite(this.smoothedThroughput) || this.smoothedThroughput <= 0) {
      return current;
    }
    return alpha * current + (1 - alpha) * this.smoothedThroughput;
  }

  async #applyAudioIfChanged(audio, transitionMs) {
    const delta = Math.max(
      Math.abs(audio.rate - this.currentRate),
      Math.abs(audio.volume - this.currentVolume),
    );
    if (delta < this.config.studio.minEnergyDelta) return;
    await this.#applyAudio(audio, transitionMs);
  }

  async #applyAudio(audio, transitionMs) {
    await Promise.all([
      this.#applyRate(audio.rate, transitionMs),
      this.#applyVolume(audio.volume, transitionMs),
    ]);
  }

  async #applyRate(rate, transitionMs) {
    if (this.rateInFlight) return;
    this.rateInFlight = true;
    try {
      await this.ensurePlayerReady();
      this.currentRate = rate;
      await this.music.setPlaybackRate(rate, transitionMs);
    } finally {
      this.rateInFlight = false;
    }
  }

  async #applyVolume(volume, transitionMs) {
    if (!this.music.setVolume || this.volumeInFlight) return;
    this.volumeInFlight = true;
    try {
      await this.ensurePlayerReady();
      this.currentVolume = volume;
      await this.music.setVolume(volume, transitionMs);
    } finally {
      this.volumeInFlight = false;
    }
  }

  #scheduleCooldown() {
    this.#clearCooldown();
    const cooldownMs = Number(this.config.studio.cooldownMs);
    if (!Number.isFinite(cooldownMs) || cooldownMs <= 0) return;
    this.cooldownTimer = this.setTimeoutFn(() => {
      this.cooldownTimer = null;
      void this.#enterCooldown();
    }, cooldownMs);
  }

  #clearCooldown() {
    if (!this.cooldownTimer) return;
    this.clearTimeoutFn(this.cooldownTimer);
    this.cooldownTimer = null;
  }

  #scheduleIdleStop(idleStopMs) {
    const ms = Number(idleStopMs);
    if (!Number.isFinite(ms) || ms <= 0) return;
    this.#clearIdleStop();
    this.idleTimer = this.setTimeoutFn(() => {
      this.idleTimer = null;
      void this.#stop();
    }, ms);
  }

  #clearIdleStop() {
    if (!this.idleTimer) return;
    this.clearTimeoutFn(this.idleTimer);
    this.idleTimer = null;
  }

  #logStudioState(message) {
    if (!this.debug || !this.debug.info) return;
    this.debug.info(message, {
      state: this.studio.state,
      energy: this.studio.energy,
      rate: this.currentRate,
      volume: this.currentVolume,
      throughput: this.smoothedThroughput,
      sampleCount: this.samples.length,
    });
  }
}

module.exports = {
  OutputSessionController,
  mapThroughputToRate,
};
```

- [ ] **Step 5: Verify controller tests pass**

Run:

```bash
node --test code_music/tests/output-session-controller.test.js
```

Expected: PASS, including the new Studio state transition test.

- [ ] **Step 6: Run pure model and controller tests together**

Run:

```bash
node --test code_music/tests/studio-mode.test.js code_music/tests/output-session-controller.test.js
```

Expected: PASS.

- [ ] **Step 7: Commit Studio controller**

Run:

```bash
git add code_music/src/output-session-controller.js code_music/tests/output-session-controller.test.js
git commit -m "feat: drive playback with studio energy"
```

Expected: commit succeeds and includes only controller and controller tests.

## Task 5: Add Daemon Observability

**Files:**
- Modify: `code_music/src/daemon.js`

- [ ] **Step 1: Pass debug logger into the session controller**

Modify the `OutputSessionController` constructor call in `code_music/src/daemon.js` to:

```js
    this.session = new OutputSessionController(config, this.music, {
      ensurePlayerReady: async () => this.#ensureMusicReady(),
      debug: this.debug,
    });
```

- [ ] **Step 2: Expand event-applied console output**

Replace the existing event-applied `console.log` inside `#handleEventLine` with:

```js
        console.log(
          `[EVENT] ${event.type} active=${state.active} studio=${state.studioState || "legacy"} energy=${Number(state.energy || 0).toFixed(2)} rate=${Number(state.rate).toFixed(2)} volume=${Number(state.volume || 0).toFixed(2)} throughput=${Number(state.smoothedThroughput).toFixed(2)}`,
        );
```

- [ ] **Step 3: Run tests**

Run:

```bash
npm test
```

Expected: PASS, with the existing legacy skip unchanged.

- [ ] **Step 4: Commit observability**

Run:

```bash
git add code_music/src/daemon.js
git commit -m "chore: log studio mode state"
```

Expected: commit succeeds and includes only `daemon.js`.

## Task 6: Update README for Studio Mode

**Files:**
- Modify: `code_music/README.md`

- [ ] **Step 1: Update product description**

Replace the first paragraph under the H1 with:

```markdown
Studio Mode gives agentic coding a tasteful ambient layer. It plays a local track while Claude Code or Codex-style events are active, then lets the music breathe with agent progress through a small state-and-energy model.
```

- [ ] **Step 2: Add Studio Mode section after Requirements**

Add:

```markdown
## Studio Mode

Studio Mode is the default preset. It treats the terminal like a focused work studio:

- `idle`: silent
- `engaged`: task accepted, music fades in gently
- `working`: progress events raise musical energy
- `cooldown`: short pauses decay naturally instead of cutting out
- `resolving`: task completion fades the track out

The default Studio preset favors long-session comfort over dramatic speed changes:

- max rate: `1.35x`
- fade in: `900ms`
- fade out: `1800ms`
- cooldown decay: `4000ms`
```

- [ ] **Step 3: Add config entries**

Add these entries to the Config section:

```markdown
- `CODEX_MUSIC_PRESET` (default: `studio`)
- `CODEX_MUSIC_STUDIO_MAX_RATE` (default: `1.35`)
- `CODEX_MUSIC_STUDIO_MIN_VOLUME` (default: `0.35`)
- `CODEX_MUSIC_STUDIO_MAX_VOLUME` (default: `1.0`)
- `CODEX_MUSIC_STUDIO_DECAY_MS` (default: `4000`)
- `CODEX_MUSIC_STUDIO_COOLDOWN_MS` (default: `2500`)
- `CODEX_MUSIC_STUDIO_IDLE_STOP_MS` (default: `8000`)
- `CODEX_MUSIC_STUDIO_TRANSITION_MS` (default: `600`)
```

- [ ] **Step 4: Add real manual test**

Add this under the Debug Mode section:

```markdown
## Real Claude Code Test

Start the daemon:

```bash
npm run daemon
```

In another terminal, trigger a real Claude Code hook flow:

```bash
printf '%s\n' 'Call Bash to run: node -e "console.log(\"music-test-\" + \"x\".repeat(1500))"; then reply done.' | claude -p --verbose --output-format stream-json --include-hook-events --allowedTools 'Bash(node -e*)'
```

Expected daemon output includes `studio=working`, rising `energy`, and a final `activity-stop`.
```

- [ ] **Step 5: Run markdown sanity checks**

Run:

```bash
rg -n "T[B]D|T[O]DO|PLACE[H]OLDER" code_music/README.md || true
git diff --check -- code_music/README.md
```

Expected: no placeholder matches and no whitespace errors.

- [ ] **Step 6: Commit README**

Run:

```bash
git add code_music/README.md
git commit -m "docs: explain studio mode"
```

Expected: commit succeeds and includes only README.

## Task 7: Full Verification

**Files:**
- No source changes expected.

- [ ] **Step 1: Run all automated tests**

Run:

```bash
cd code_music
npm test
```

Expected: all tests pass, with the existing legacy test skip unchanged.

- [ ] **Step 2: Run a direct player smoke test**

Run:

```bash
cd code_music
node - <<'NODE'
const path = require("path");
const { MusicController } = require("./src/music-controller");

(async () => {
  const music = new MusicController();
  await music.start();
  await music.loadTrack(path.resolve(process.cwd(), "克罗地亚狂想曲-马克西姆#1QjDJ.mp3"));
  await music.playLoop(900);
  await music.setPlaybackRate(1.2, 600);
  await music.setVolume(0.6, 600);
  await new Promise((resolve) => setTimeout(resolve, 1800));
  const state = await music.getPlaybackState();
  await music.stop(1800);
  await new Promise((resolve) => setTimeout(resolve, 2200));
  await music.shutdown();
  console.log(JSON.stringify({ playingDuringTest: state.playing, rate: state.rate, volume: state.volume }));
})().catch((error) => {
  console.error(error.stack || error.message);
  process.exit(1);
});
NODE
```

Expected: JSON output has `playingDuringTest: true`, `rate` near `1.2`, and `volume` near `0.6`. The music fades in and fades out audibly if the Mac output device is active.

- [ ] **Step 3: Run a real Claude Code hook test**

Start the daemon:

```bash
cd code_music
CODEX_MUSIC_DEBUG=1 npm run daemon
```

In another terminal:

```bash
cd code_music
printf '%s\n' 'Call Bash to run: node -e "console.log(\"music-test-\" + \"x\".repeat(1500))"; then reply done.' | claude -p --verbose --output-format stream-json --include-hook-events --allowedTools 'Bash(node -e*)'
```

Expected daemon output contains lines like:

```text
[EVENT] activity-start active=true studio=engaged energy=0.18 rate=1.06 volume=0.47 throughput=0.00
[EVENT] activity-progress active=true studio=working energy=0.50 rate=1.18 volume=0.68 throughput=48.33
[EVENT] activity-stop active=false studio=idle energy=0.00 rate=1.00 volume=0.00 throughput=0.00
```

- [ ] **Step 4: Stop the daemon**

Press `Ctrl-C` in the daemon terminal.

Expected: daemon exits and `/tmp/code-music.sock` is removed.

- [ ] **Step 5: Commit verification notes if docs changed**

If the manual test reveals README corrections, update README and run:

```bash
git add code_music/README.md
git commit -m "docs: refine studio mode manual test"
```

Expected: commit is only needed if documentation changed during verification.

## Plan Self-Review

- Spec coverage: The plan covers the Studio state machine, energy model, audio mapping, config, observability, testing, and non-goals from `code_music/docs/superpowers/specs/2026-06-13-studio-mode-design.md`.
- Placeholder scan: No unfinished placeholder markers or unspecified implementation steps are present.
- Type consistency: The plan consistently uses `preset`, `studio`, `studioState`, `energy`, `setVolume(volume, transitionMs)`, and the `STUDIO_STATES` constants.
- Scope check: The plan does not add UI, LaunchAgent, hidden thinking parsing, per-tool sound effects, or a Codex stream parser.
