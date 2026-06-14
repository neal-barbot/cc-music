const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { sendEventFast, handlePayloadText, tryParseJson } = require("../src/notify-hook");

function createNoopLogger() {
  return {
    info() {},
    warn() {},
    error() {},
  };
}

test("tryParseJson returns null for bad json", () => {
  assert.equal(tryParseJson("{bad}"), null);
});

test("sendEventFast returns quickly when socket path is missing", async () => {
  const socketPath = path.resolve("/tmp", `missing-${Date.now()}.sock`);
  const start = Date.now();
  await sendEventFast(socketPath, { type: "activity-start" }, 20);
  const elapsed = Date.now() - start;
  assert.ok(elapsed < 200, `elapsed=${elapsed}ms`);
});

test("handlePayloadText does not throw for invalid json", async () => {
  const config = {
    socketPath: "/tmp/none.sock",
    hookTimeoutMs: 20,
  };
  await handlePayloadText("not-json", config, createNoopLogger());
});

test("handlePayloadText returns quickly when daemon is unavailable", async () => {
  const config = {
    socketPath: path.resolve("/tmp", `missing-${Date.now()}.sock`),
    hookTimeoutMs: 20,
  };
  const start = Date.now();
  await handlePayloadText(
    JSON.stringify({ method: "turn/started", turn: { id: "t1" } }),
    config,
    createNoopLogger(),
  );
  const elapsed = Date.now() - start;
  assert.ok(elapsed < 250, `elapsed=${elapsed}ms`);
});
