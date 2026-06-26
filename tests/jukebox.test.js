const test = require("node:test");
const assert = require("node:assert/strict");
const { Jukebox } = require("../src/jukebox");
const { createTrack, createLibrary } = require("../src/track-library");
const { NullProvider } = require("../src/music-provider");

// ── helpers ───────────────────────────────────────────────────────────────────

function makeTrack(overrides = {}) {
  return createTrack({ id: "t1", path: "/music/t1.mp3", title: "Track 1", moods: ["focus"], languages: [], ...overrides });
}

const trackA = makeTrack({ id: "track-a", title: "Track A", moods: ["focus"], languages: ["javascript"] });
const trackB = makeTrack({ id: "track-b", title: "Track B", moods: ["calm"], languages: [] });
const trackC = makeTrack({ id: "track-c", title: "Track C", moods: ["late-night"], languages: ["rust"] });

function createFakeController(stateOverrides = {}) {
  const calls = [];
  let state = {
    active: false,
    studioState: "idle",
    energy: 0,
    rate: 1.0,
    volume: 0,
    currentTrack: null,
    ...stateOverrides,
  };
  return {
    calls,
    getState: () => ({ ...state }),
    setState: (patch) => { Object.assign(state, patch); },
    async setTrack(track) { calls.push(["setTrack", track.id]); },
    async handleEvent(event) {
      calls.push(["handleEvent", event.type]);
      if (event.type === "activity-start") state.active = true;
      if (event.type === "activity-stop") state.active = false;
    },
  };
}

function makeConfig(jukeboxOverrides = {}) {
  return {
    jukebox: {
      minTrackPlayMs: 5000,
      langWeight: 0.5,
      timeWeight: 0.3,
      moodWeight: 0.2,
      maxRecentTracks: 3,
      switchEnergyThreshold: 0.35,
      ...jukeboxOverrides,
    },
    mood: null,
  };
}

// ── onActivityStart ───────────────────────────────────────────────────────────

test("onActivityStart picks a track and calls setTrack then handleEvent", async () => {
  const lib = createLibrary([trackA, trackB]);
  const controller = createFakeController();
  const jukebox = new Jukebox(makeConfig(), lib, new NullProvider(), controller, {
    now: () => 1000,
  });

  const ctx = { language: "javascript", hour: 14, mood: null, recentTrackIds: [] };
  await jukebox.onActivityStart(ctx);

  const setTrackCall = controller.calls.find((c) => c[0] === "setTrack");
  assert.ok(setTrackCall, "should have called setTrack");

  const handleStartCall = controller.calls.find((c) => c[0] === "handleEvent" && c[1] === "activity-start");
  assert.ok(handleStartCall, "should have forwarded activity-start to controller");
});

test("onActivityStart picks js track over universal for javascript context", async () => {
  const lib = createLibrary([trackB, trackA]); // B first (universal), A is js-specific
  const controller = createFakeController();
  const jukebox = new Jukebox(makeConfig(), lib, new NullProvider(), controller, {
    now: () => 1000,
  });

  await jukebox.onActivityStart({ language: "javascript", hour: 14, mood: null, recentTrackIds: [] });

  const setTrackCall = controller.calls.find((c) => c[0] === "setTrack");
  assert.equal(setTrackCall[1], "track-a", "should prefer js-specific track for js context");
});

test("onActivityStart with empty library: no setTrack, still forwards activity-start", async () => {
  const controller = createFakeController();
  const jukebox = new Jukebox(makeConfig(), createLibrary([]), new NullProvider(), controller, {
    now: () => 1000,
  });

  await jukebox.onActivityStart({ language: null, hour: 14, mood: null, recentTrackIds: [] });

  const setTrackCall = controller.calls.find((c) => c[0] === "setTrack");
  assert.equal(setTrackCall, undefined, "no setTrack when library is empty");

  const handleStart = controller.calls.find((c) => c[1] === "activity-start");
  assert.ok(handleStart, "should still forward activity-start");
});

test("onActivityStart records currentTrack and trackStartedAt", async () => {
  const lib = createLibrary([trackA]);
  const controller = createFakeController();
  const jukebox = new Jukebox(makeConfig(), lib, new NullProvider(), controller, {
    now: () => 9999,
  });

  await jukebox.onActivityStart({ language: null, hour: 14, mood: null, recentTrackIds: [] });
  const state = jukebox.getState();
  assert.equal(state.currentTrack?.id, "track-a");
  assert.equal(state.trackStartedAt, 9999);
});

// ── onActivityProgress ────────────────────────────────────────────────────────

test("onActivityProgress forwards event to controller", async () => {
  const lib = createLibrary([trackA]);
  const controller = createFakeController({ active: true, studioState: "working", energy: 0.7 });
  const jukebox = new Jukebox(makeConfig(), lib, new NullProvider(), controller, {
    now: () => 1000,
  });

  const event = { type: "activity-progress", ts: 1000, outputUnits: 10 };
  await jukebox.onActivityProgress(event, {});

  const fwd = controller.calls.find((c) => c[0] === "handleEvent" && c[1] === "activity-progress");
  assert.ok(fwd, "should forward activity-progress");
});

test("does NOT switch track when track is too new", async () => {
  const lib = createLibrary([trackA, trackB]);
  const controller = createFakeController({ active: true, studioState: "cooldown", energy: 0.1 });
  let nowMs = 1000;
  const jukebox = new Jukebox(
    makeConfig({ minTrackPlayMs: 5000 }),
    lib,
    new NullProvider(),
    controller,
    { now: () => nowMs },
  );

  // Start with trackA at t=1000
  await jukebox.onActivityStart({ language: "javascript", hour: 14, mood: null, recentTrackIds: [] });
  controller.calls.length = 0;

  // Progress at t=2000 (only 1000ms elapsed, min is 5000)
  nowMs = 2000;
  await jukebox.onActivityProgress({ type: "activity-progress", ts: 2000 }, { language: null, hour: 14, mood: null });
  const switchCall = controller.calls.find((c) => c[0] === "setTrack");
  assert.equal(switchCall, undefined, "should not switch when track is too new");
});

test("DOES switch track when old enough AND in cooldown", async () => {
  const lib = createLibrary([trackA, trackB]);
  const controller = createFakeController({ active: true, studioState: "cooldown", energy: 0.1 });
  let nowMs = 1000;
  const jukebox = new Jukebox(
    makeConfig({ minTrackPlayMs: 1000 }),
    lib,
    new NullProvider(),
    controller,
    { now: () => nowMs },
  );

  // Start: picks trackA (better for js)
  await jukebox.onActivityStart({ language: "javascript", hour: 14, mood: null, recentTrackIds: [] });
  controller.calls.length = 0;

  // Progress at t=3000 (2000ms > minPlayMs=1000) AND state is cooldown
  nowMs = 3000;
  await jukebox.onActivityProgress(
    { type: "activity-progress", ts: 3000 },
    { language: null, hour: 2, mood: null }, // hour=2 → late-night → trackC scores higher? no trackC not in lib
  );

  // with trackA already picked and trackB as alternative, should switch
  const switchCall = controller.calls.find((c) => c[0] === "setTrack");
  assert.ok(switchCall, "should switch when old enough + cooldown");
  assert.notEqual(switchCall[1], "track-a", "should switch to a different track");
});

test("does NOT switch when energy is high even if track is old", async () => {
  const lib = createLibrary([trackA, trackB]);
  const controller = createFakeController({ active: true, studioState: "working", energy: 0.8 });
  let nowMs = 1000;
  const jukebox = new Jukebox(
    makeConfig({ minTrackPlayMs: 100, switchEnergyThreshold: 0.35 }),
    lib,
    new NullProvider(),
    controller,
    { now: () => nowMs },
  );

  await jukebox.onActivityStart({ language: "javascript", hour: 14, mood: null, recentTrackIds: [] });
  controller.calls.length = 0;

  nowMs = 5000;
  await jukebox.onActivityProgress(
    { type: "activity-progress", ts: 5000 },
    { language: "javascript", hour: 14, mood: null },
  );

  const switchCall = controller.calls.find((c) => c[0] === "setTrack");
  assert.equal(switchCall, undefined, "should not switch during high energy working state");
});

// ── onActivityStop ────────────────────────────────────────────────────────────

test("onActivityStop forwards activity-stop to controller", async () => {
  const controller = createFakeController({ active: true });
  const jukebox = new Jukebox(makeConfig(), createLibrary([trackA]), new NullProvider(), controller, {
    now: () => 1000,
  });
  await jukebox.onActivityStop();
  const stopCall = controller.calls.find((c) => c[1] === "activity-stop");
  assert.ok(stopCall, "should forward activity-stop");
});

// ── recentTrackIds ─────────────────────────────────────────────────────────────

test("played tracks accumulate in recentTrackIds up to maxRecentTracks", async () => {
  const lib = createLibrary([trackA, trackB, trackC]);
  const controller = createFakeController({ active: true, studioState: "cooldown", energy: 0.1 });
  let nowMs = 0;
  const jukebox = new Jukebox(
    makeConfig({ minTrackPlayMs: 100, maxRecentTracks: 2 }),
    lib,
    new NullProvider(),
    controller,
    { now: () => nowMs },
  );

  // Start: first track
  await jukebox.onActivityStart({ language: "javascript", hour: 14, mood: null, recentTrackIds: [] });
  const firstId = jukebox.getState().currentTrack?.id;
  assert.ok(jukebox.getState().recentTrackIds.includes(firstId));

  // Trigger switch
  nowMs = 5000;
  await jukebox.onActivityProgress(
    { type: "activity-progress", ts: 5000 },
    { language: null, hour: 14, mood: null },
  );

  const recent = jukebox.getState().recentTrackIds;
  assert.ok(recent.length <= 2, `recent should be capped at maxRecentTracks=2, got ${recent.length}`);
});

// ── provider (generation) ──────────────────────────────────────────────────────

test("NullProvider.isAvailable is false so generation is not triggered", async () => {
  let generateCalled = false;
  const fakeProvider = {
    isAvailable: () => false,
    generate: async () => { generateCalled = true; return null; },
  };
  const controller = createFakeController({ active: true, studioState: "cooldown", energy: 0.1 });
  let nowMs = 0;
  const jukebox = new Jukebox(
    makeConfig({ minTrackPlayMs: 100 }),
    createLibrary([trackA]), // only one track, can't switch
    fakeProvider,
    controller,
    { now: () => nowMs },
  );

  await jukebox.onActivityStart({ language: null, hour: 14, mood: null, recentTrackIds: [] });
  nowMs = 5000;
  await jukebox.onActivityProgress(
    { type: "activity-progress", ts: 5000 },
    { language: null, hour: 14, mood: null },
  );

  assert.equal(generateCalled, false, "should not call generate when provider.isAvailable() is false");
});

test("available provider.generate is called when no alternative track exists", async () => {
  let generateCalled = false;
  const fakeProvider = {
    isAvailable: () => true,
    generate: async () => { generateCalled = true; return null; },
  };
  const controller = createFakeController({ active: true, studioState: "cooldown", energy: 0.1 });
  let nowMs = 0;
  const jukebox = new Jukebox(
    makeConfig({ minTrackPlayMs: 100 }),
    createLibrary([trackA]), // only one track
    fakeProvider,
    controller,
    { now: () => nowMs },
  );

  await jukebox.onActivityStart({ language: null, hour: 14, mood: null, recentTrackIds: [] });
  nowMs = 5000;
  await jukebox.onActivityProgress(
    { type: "activity-progress", ts: 5000 },
    { language: null, hour: 14, mood: null },
  );

  // give microtask queue a tick for fire-and-forget
  await new Promise((r) => setImmediate(r));
  assert.equal(generateCalled, true, "should call generate when provider is available and no alternative");
});

// ── handleEvent dispatcher ────────────────────────────────────────────────────

test("handleEvent dispatches to correct method based on type", async () => {
  const lib = createLibrary([trackA]);
  const controller = createFakeController();
  const jukebox = new Jukebox(makeConfig(), lib, new NullProvider(), controller, { now: () => 1000 });

  await jukebox.handleEvent({ type: "activity-start", ts: 1000 }, {});
  assert.ok(controller.calls.some((c) => c[1] === "activity-start"));

  await jukebox.handleEvent({ type: "activity-progress", ts: 1100, outputUnits: 5 }, {});
  assert.ok(controller.calls.some((c) => c[1] === "activity-progress"));

  await jukebox.handleEvent({ type: "activity-stop", ts: 1200 }, {});
  assert.ok(controller.calls.some((c) => c[1] === "activity-stop"));
});
