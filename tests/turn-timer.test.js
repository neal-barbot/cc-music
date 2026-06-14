const test = require("node:test");
const assert = require("node:assert/strict");
const { TurnTimer } = require("../src/turn-timer");

function createTimer() {
  return new TurnTimer({
    thresholdsMs: { fastMax: 10_000, mediumMax: 30_000 },
    playbackRates: { fast: 1.2, medium: 1.0, slow: 0.85 },
  });
}

test("maps 5s to fast/1.2", () => {
  const timer = createTimer();
  timer.onTurnStarted("t1", 0);
  const result = timer.onTurnCompleted("t1", "completed", 5000);
  assert.equal(result.bucket, "fast");
  assert.equal(result.playbackRate, 1.2);
  assert.equal(result.durationMs, 5000);
});

test("maps 20s to medium/1.0", () => {
  const timer = createTimer();
  timer.onTurnStarted("t2", 0);
  const result = timer.onTurnCompleted("t2", "completed", 20_000);
  assert.equal(result.bucket, "medium");
  assert.equal(result.playbackRate, 1.0);
});

test("maps 45s to slow/0.85", () => {
  const timer = createTimer();
  timer.onTurnStarted("t3", 0);
  const result = timer.onTurnCompleted("t3", "completed", 45_000);
  assert.equal(result.bucket, "slow");
  assert.equal(result.playbackRate, 0.85);
});

test("returns null for unknown turn completion", () => {
  const timer = createTimer();
  const result = timer.onTurnCompleted("unknown", "completed", 1000);
  assert.equal(result, null);
});

test("uses latest turn as current decision source", () => {
  const timer = createTimer();
  timer.onTurnStarted("t4", 0);
  const first = timer.onTurnCompleted("t4", "completed", 40_000);
  timer.onTurnStarted("t5", 100_000);
  const second = timer.onTurnCompleted("t5", "completed", 105_000);
  assert.equal(first.bucket, "slow");
  assert.equal(second.bucket, "fast");
});
