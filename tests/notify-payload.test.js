const test = require("node:test");
const assert = require("node:assert/strict");
const { analyzeMusicPayload, extractMusicEvent } = require("../src/notify-payload");

test("maps turn started to activity-start", () => {
  const event = extractMusicEvent({ method: "turn/started", turn: { id: "t1" } });
  assert.equal(event.type, "activity-start");
  assert.equal(event.turnId, "t1");
});

test("maps desktop delta payload to activity-progress", () => {
  const result = analyzeMusicPayload({
    method: "response/output_text/delta",
    event: { type: "response.delta" },
    delta: "hello world",
    turnId: "tdesktop",
  });
  assert.equal(result.event.type, "activity-progress");
  assert.equal(result.event.outputUnits, 11);
  assert.equal(result.reason, "output-delta");
});

test("maps turn completed to activity-stop", () => {
  const event = extractMusicEvent({ method: "turn/completed", turnId: "t2" });
  assert.equal(event.type, "activity-stop");
  assert.equal(event.turnId, "t2");
});

test("returns debug reason for unmatched payload", () => {
  const result = analyzeMusicPayload({ foo: "bar" });
  assert.equal(result.event, null);
  assert.equal(result.reason, "no-hints");
});

// Claude Code hook payload tests
test("claude-code: UserPromptSubmit → activity-start with session_id as turnId", () => {
  const result = analyzeMusicPayload({
    hook_event_name: "UserPromptSubmit",
    session_id: "sess-abc",
  });
  assert.equal(result.event.type, "activity-start");
  assert.equal(result.event.source, "claude-code-hook");
  assert.equal(result.event.turnId, "sess-abc");
  assert.equal(result.reason, "claude-code-user-prompt");
});

test("claude-code: PreToolUse → activity-progress with outputUnits >= 10", () => {
  const result = analyzeMusicPayload({
    hook_event_name: "PreToolUse",
    session_id: "sess-abc",
    tool_input: { command: "ls" },
  });
  assert.equal(result.event.type, "activity-progress");
  assert.equal(result.event.source, "claude-code-hook");
  assert.ok(result.event.outputUnits >= 10);
  assert.equal(result.reason, "claude-code-tool-use");
});

test("claude-code: PostToolUse outputUnits scales with tool_input size", () => {
  const smallResult = analyzeMusicPayload({
    hook_event_name: "PostToolUse",
    session_id: "sess-abc",
    tool_input: { x: 1 },
  });
  const largeResult = analyzeMusicPayload({
    hook_event_name: "PostToolUse",
    session_id: "sess-abc",
    tool_input: { content: "a".repeat(200) },
  });
  assert.ok(largeResult.event.outputUnits > smallResult.event.outputUnits);
});

test("claude-code: PostToolUse outputUnits scales with tool_response size", () => {
  const smallResult = analyzeMusicPayload({
    hook_event_name: "PostToolUse",
    session_id: "sess-abc",
    tool_input: { command: "ls" },
    tool_response: { output: "ok" },
  });
  const largeResult = analyzeMusicPayload({
    hook_event_name: "PostToolUse",
    session_id: "sess-abc",
    tool_input: { command: "ls" },
    tool_response: { output: "a".repeat(500) },
  });
  assert.ok(largeResult.event.outputUnits > smallResult.event.outputUnits);
});

test("claude-code: Stop → activity-stop", () => {
  const result = analyzeMusicPayload({
    hook_event_name: "Stop",
    session_id: "sess-xyz",
  });
  assert.equal(result.event.type, "activity-stop");
  assert.equal(result.event.turnId, "sess-xyz");
  assert.equal(result.reason, "claude-code-stop");
});

test("claude-code: Notification idle_prompt → activity-stop", () => {
  const result = analyzeMusicPayload({
    hook_event_name: "Notification",
    notification_type: "idle_prompt",
    session_id: "sess-xyz",
  });
  assert.equal(result.event.type, "activity-stop");
  assert.equal(result.reason, "claude-code-idle");
});

test("claude-code: Notification other type → event null (ignored)", () => {
  const result = analyzeMusicPayload({
    hook_event_name: "Notification",
    notification_type: "some-other-notification",
    session_id: "sess-xyz",
  });
  assert.equal(result.event, null);
  assert.equal(result.reason, "claude-code-notification-ignored");
});

test("claude-code: existing Codex payloads still work (regression)", () => {
  const start = extractMusicEvent({ method: "turn/started", turn: { id: "t-reg" } });
  assert.equal(start.type, "activity-start");
  const stop = extractMusicEvent({ method: "turn/completed", turnId: "t-reg" });
  assert.equal(stop.type, "activity-stop");
});
