function pickNumber(...values) {
  for (const value of values) {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function pickString(...values) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value;
  }
  return "";
}

function normalize(value) {
  return String(value || "")
    .trim()
    .toLowerCase();
}

function parseTimestampMs(payload) {
  const raw = pickNumber(
    payload?.timestamp,
    payload?.ts,
    payload?.time,
    payload?.createdAt,
    payload?.created_at,
    payload?.event?.timestamp,
    payload?.event?.ts,
    payload?.turn?.started_at,
    payload?.turn?.completed_at,
  );
  if (raw === null) return Date.now();
  if (raw < 1e12) return Math.round(raw * 1000);
  return Math.round(raw);
}

function collectHints(payload) {
  return [
    payload?.method,
    payload?.type,
    payload?.event,
    payload?.action,
    payload?.phase,
    payload?.status,
    payload?.state,
    payload?.event?.method,
    payload?.event?.type,
    payload?.event?.action,
    payload?.event?.phase,
    payload?.event?.status,
    payload?.event?.state,
    payload?.turn?.status,
  ]
    .map((v) => normalize(v))
    .filter(Boolean);
}

function includesAny(hints, words) {
  return hints.some((hint) => words.some((w) => hint.includes(w)));
}

function findStage(hints) {
  if (includesAny(hints, ["turn/completed", "turn.completed", "response/completed", "response.completed"])) {
    return { type: "activity-stop", reason: "completion" };
  }

  if (includesAny(hints, ["turn/started", "turn.started", "response/started", "response.started"])) {
    return { type: "activity-start", reason: "started" };
  }

  if (
    includesAny(hints, [
      "response/output_text/delta",
      "response/output/delta",
      "output_text.delta",
      "message/delta",
      "assistant",
      "token",
      "stream",
      "chunk",
      "delta",
      "progress",
      "running",
      "in_progress",
    ])
  ) {
    return { type: "activity-progress", reason: "output-delta" };
  }

  if (includesAny(hints, ["completed", "finished", "done", "cancel", "failed", "error"])) {
    return { type: "activity-stop", reason: "terminal-status" };
  }

  if (includesAny(hints, ["started", "start", "begin", "created"])) {
    return { type: "activity-start", reason: "generic-start" };
  }

  return { type: null, reason: "no-stage-match" };
}

function extractOutputUnits(payload) {
  const numeric = pickNumber(
    payload?.outputUnits,
    payload?.output_units,
    payload?.outputTokensDelta,
    payload?.output_tokens_delta,
    payload?.tokenDelta,
    payload?.token_delta,
    payload?.deltaTokens,
    payload?.delta_tokens,
    payload?.usage?.output_tokens,
    payload?.event?.outputTokensDelta,
    payload?.event?.tokenDelta,
  );
  if (numeric !== null && numeric > 0) return numeric;

  const text = pickString(
    payload?.delta,
    payload?.chunk,
    payload?.text,
    payload?.outputText,
    payload?.output_text,
    payload?.event?.delta,
    payload?.event?.chunk,
    payload?.event?.text,
    payload?.message?.content,
  );
  if (text) return text.length;

  return 1;
}

function makeEvent(type, payload) {
  return {
    type,
    ts: parseTimestampMs(payload),
    source: "codex-notify",
    turnId: pickString(payload?.turn?.id, payload?.turnId, payload?.turn_id, payload?.id),
    outputUnits: extractOutputUnits(payload),
  };
}

function summarizePayload(payload) {
  return {
    method: pickString(payload?.method, payload?.event?.method),
    type: pickString(payload?.type, payload?.event?.type),
    status: pickString(payload?.status, payload?.event?.status, payload?.turn?.status),
    action: pickString(payload?.action, payload?.event?.action),
    hasDelta: Boolean(
      pickString(payload?.delta, payload?.event?.delta, payload?.chunk, payload?.event?.chunk),
    ),
    outputUnits: extractOutputUnits(payload),
    turnId: pickString(payload?.turn?.id, payload?.turnId, payload?.turn_id, payload?.id),
  };
}

function jsonSize(value) {
  if (value === undefined || value === null) return 0;
  try {
    return JSON.stringify(value).length;
  } catch {
    return 0;
  }
}

function classifyClaudeCodeEvent(payload) {
  const name = payload?.hook_event_name;
  if (!name) return undefined;

  const ts = Date.now();
  const turnId = payload.session_id || "";

  if (name === "UserPromptSubmit") {
    return {
      event: { type: "activity-start", ts, source: "claude-code-hook", turnId, outputUnits: 1 },
      reason: "claude-code-user-prompt",
      summary: {},
    };
  }
  if (name === "PreToolUse" || name === "PostToolUse") {
    const units = Math.max(
      10,
      jsonSize(payload.tool_input),
      jsonSize(payload.tool_response),
      jsonSize(payload.tool_output),
      jsonSize(payload.response),
    );
    return {
      event: { type: "activity-progress", ts, source: "claude-code-hook", turnId, outputUnits: units },
      reason: "claude-code-tool-use",
      summary: {},
    };
  }
  if (name === "Stop") {
    return {
      event: { type: "activity-stop", ts, source: "claude-code-hook", turnId, outputUnits: 1 },
      reason: "claude-code-stop",
      summary: {},
    };
  }
  if (name === "Notification" && payload.notification_type === "idle_prompt") {
    return {
      event: { type: "activity-stop", ts, source: "claude-code-hook", turnId, outputUnits: 1 },
      reason: "claude-code-idle",
      summary: {},
    };
  }
  return { event: null, reason: "claude-code-notification-ignored", summary: {} };
}

function analyzeMusicPayload(payload) {
  if (!payload || typeof payload !== "object") {
    return { event: null, reason: "invalid-payload", summary: {} };
  }

  const claudeEvent = classifyClaudeCodeEvent(payload);
  if (claudeEvent !== undefined) return claudeEvent;

  const hints = collectHints(payload);
  if (hints.length === 0) {
    return { event: null, reason: "no-hints", summary: summarizePayload(payload) };
  }

  const stage = findStage(hints);
  if (!stage.type) {
    return {
      event: null,
      reason: stage.reason,
      summary: { ...summarizePayload(payload), hints: hints.slice(0, 8) },
    };
  }

  return {
    event: makeEvent(stage.type, payload),
    reason: stage.reason,
    summary: { ...summarizePayload(payload), hints: hints.slice(0, 8) },
  };
}

function extractMusicEvent(payload) {
  return analyzeMusicPayload(payload).event;
}

module.exports = {
  analyzeMusicPayload,
  extractMusicEvent,
};
