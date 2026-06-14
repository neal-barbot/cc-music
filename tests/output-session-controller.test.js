const test = require("node:test");
const assert = require("node:assert/strict");
const {
  OutputSessionController,
  mapThroughputToRate,
} = require("../src/output-session-controller");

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

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function createStudioConfig(studioOverrides = {}) {
  return {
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
      ...studioOverrides,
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
  };
}

test("mapThroughputToRate clamps correctly", () => {
  const cfg = { baseRate: 1.0, maxRate: 1.8, minUnitsPerSec: 2, maxUnitsPerSec: 60 };
  assert.equal(mapThroughputToRate(0, cfg), 1.0);
  assert.equal(mapThroughputToRate(2, cfg), 1.0);
  assert.equal(mapThroughputToRate(60, cfg), 1.8);
  assert.ok(mapThroughputToRate(31, cfg) > 1.39 && mapThroughputToRate(31, cfg) < 1.42);
});

test("start/progress/stop controls playback and rate", async () => {
  const music = createFakeMusic();
  const ensureCalls = [];
  let nowMs = 1000;
  const controller = new OutputSessionController(
    {
      output: {
        baseRate: 1.0,
        maxRate: 1.8,
        minUnitsPerSec: 2,
        maxUnitsPerSec: 60,
        windowMs: 3000,
        smoothingAlpha: 1,
        minRateDelta: 0.01,
        fadeInMs: 500,
        fadeOutMs: 800,
      },
      transitionMs: 50,
    },
    music,
    {
      now: () => nowMs,
      ensurePlayerReady: async () => {
        ensureCalls.push(nowMs);
      },
    },
  );

  await controller.handleEvent({ type: "activity-start", ts: nowMs });
  assert.equal(controller.getState().active, true);
  assert.deepEqual(music.calls.find((c) => c[0] === "playLoop"), ["playLoop", 500]);

  nowMs += 200;
  await controller.handleEvent({ type: "activity-progress", ts: nowMs, outputUnits: 20 });
  nowMs += 200;
  await controller.handleEvent({ type: "activity-progress", ts: nowMs, outputUnits: 20 });

  const rates = music.calls.filter((c) => c[0] === "setRate").map((c) => c[1]);
  assert.ok(rates.some((r) => r > 1.2));
  assert.ok(ensureCalls.length >= 2);

  await controller.handleEvent({ type: "activity-stop", ts: nowMs + 100 });
  assert.equal(controller.getState().active, false);
  assert.deepEqual(music.calls.find((c) => c[0] === "stop"), ["stop", 800]);
});

test("stops playback after inactivity when no terminal event arrives", async () => {
  const music = createFakeMusic();
  let timeoutCallback = null;
  const controller = new OutputSessionController(
    {
      output: {
        baseRate: 1.0,
        maxRate: 1.8,
        minUnitsPerSec: 2,
        maxUnitsPerSec: 60,
        windowMs: 3000,
        smoothingAlpha: 1,
        minRateDelta: 0.01,
        idleStopMs: 1000,
      },
      transitionMs: 50,
    },
    music,
    {
      ensurePlayerReady: async () => {},
      setTimeoutFn: (fn, ms) => {
        timeoutCallback = { fn, ms };
        return timeoutCallback;
      },
      clearTimeoutFn: () => {
        timeoutCallback = null;
      },
    },
  );

  await controller.handleEvent({ type: "activity-progress", ts: 1000, outputUnits: 20 });
  assert.equal(controller.getState().active, true);
  assert.equal(timeoutCallback.ms, 1000);

  await timeoutCallback.fn();

  assert.equal(controller.getState().active, false);
  assert.equal(music.calls.filter((c) => c[0] === "stop").length, 1);
});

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

test("studio start primes target volume before playLoop without post-playLoop volume jump", async () => {
  const music = createFakeMusic();
  const controller = new OutputSessionController(
    createStudioConfig(),
    music,
    {
      now: () => 1000,
      ensurePlayerReady: async () => {},
    },
  );

  await controller.handleEvent({ type: "activity-start", ts: 1000 });

  const playLoopIndex = music.calls.findIndex((c) => c[0] === "playLoop");
  const volumeIndex = music.calls.findIndex((c) => c[0] === "setVolume" && c[2] === 0);

  assert.ok(volumeIndex >= 0);
  assert.ok(volumeIndex < playLoopIndex);
  assert.deepEqual(music.calls[volumeIndex], ["setVolume", 0.467, 0]);
  assert.deepEqual(music.calls[playLoopIndex], ["playLoop", 900]);
  assert.equal(music.calls.slice(playLoopIndex + 1).some((c) => c[0] === "setVolume" && c[2] === 0), false);
  assert.equal(controller.getState().volume, 0.467);
});

test("overlapping studio progress eventually applies the latest desired audio", async () => {
  const music = createFakeMusic();
  let blockFirstProgressRate = true;
  const firstProgressRate = createDeferred();
  music.setPlaybackRate = async (rate, transitionMs) => {
    music.calls.push(["setRate", rate, transitionMs]);
    if (transitionMs === 600 && blockFirstProgressRate) {
      blockFirstProgressRate = false;
      await firstProgressRate.promise;
    }
  };

  let nowMs = 1000;
  const controller = new OutputSessionController(
    createStudioConfig(),
    music,
    {
      now: () => nowMs,
      ensurePlayerReady: async () => {},
      setTimeoutFn: (fn, ms) => ({ fn, ms }),
      clearTimeoutFn: () => {},
    },
  );

  await controller.handleEvent({ type: "activity-start", ts: nowMs });

  nowMs += 250;
  const firstProgress = controller.handleEvent({
    type: "activity-progress",
    ts: nowMs,
    outputUnits: 10,
  });
  await Promise.resolve();

  nowMs += 250;
  const latestProgress = controller.handleEvent({
    type: "activity-progress",
    ts: nowMs,
    outputUnits: 200,
  });
  await Promise.resolve();

  firstProgressRate.resolve();
  await Promise.all([firstProgress, latestProgress]);

  const progressRates = music.calls.filter((c) => c[0] === "setRate" && c[2] === 600);
  const progressVolumes = music.calls.filter((c) => c[0] === "setVolume" && c[2] === 600);
  assert.equal(progressRates.at(-1)[1], 1.35);
  assert.equal(progressVolumes.at(-1)[1], 1);
  assert.equal(controller.getState().energy, 1);
});

test("studio shutdown during async start does not leave timers active", async () => {
  const music = createFakeMusic();
  const playLoop = createDeferred();
  music.playLoop = async (fadeInMs) => {
    music.calls.push(["playLoop", fadeInMs]);
    await playLoop.promise;
  };

  let nowMs = 1000;
  const timeouts = [];
  const controller = new OutputSessionController(
    createStudioConfig(),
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

  const start = controller.handleEvent({ type: "activity-start", ts: nowMs });
  await Promise.resolve();
  await controller.shutdown();

  playLoop.resolve();
  await start;

  assert.equal(controller.getState().active, false);
  assert.equal(controller.getState().hasIdleTimer, false);
  assert.equal(controller.getState().hasCooldownTimer, false);
  assert.equal(timeouts.some((t) => t.active), false);
});

test("stale studio cooldown does not overwrite newer progress", async () => {
  const music = createFakeMusic();
  let blockNextRate = false;
  const cooldownRate = createDeferred();
  music.setPlaybackRate = async (rate, transitionMs) => {
    music.calls.push(["setRate", rate, transitionMs]);
    if (blockNextRate) {
      blockNextRate = false;
      await cooldownRate.promise;
    }
  };

  let nowMs = 1000;
  const timeouts = [];
  const controller = new OutputSessionController(
    createStudioConfig(),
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
  nowMs += 250;
  await controller.handleEvent({ type: "activity-progress", ts: nowMs, outputUnits: 200 });

  const cooldownTimer = timeouts.find((t) => t.ms === 1000 && t.active);
  blockNextRate = true;
  nowMs += 1000;
  const cooldown = cooldownTimer.fn();
  await Promise.resolve();
  assert.equal(controller.getState().studioState, "cooldown");

  nowMs += 100;
  const progress = controller.handleEvent({
    type: "activity-progress",
    ts: nowMs,
    outputUnits: 200,
  });
  await Promise.resolve();
  assert.equal(controller.getState().studioState, "working");

  cooldownRate.resolve();
  await Promise.all([cooldown, progress]);

  const progressRates = music.calls.filter((c) => c[0] === "setRate" && c[2] === 600);
  const progressVolumes = music.calls.filter((c) => c[0] === "setVolume" && c[2] === 600);
  assert.equal(controller.getState().studioState, "working");
  assert.equal(controller.getState().energy, 1);
  assert.equal(progressRates.at(-1)[1], 1.35);
  assert.equal(progressVolumes.at(-1)[1], 1);
});
