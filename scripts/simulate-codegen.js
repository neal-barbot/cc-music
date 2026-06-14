#!/usr/bin/env node
const net = require("net");
const path = require("path");

function parseNumber(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function resolveSocketPath() {
  if (process.env.CODEX_MUSIC_SOCKET_PATH) return process.env.CODEX_MUSIC_SOCKET_PATH;
  return loadConfig().socketPath;
}

async function sendEvent(socketPath, event) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection(socketPath, () => {
      socket.write(`${JSON.stringify(event)}\n`);
      socket.end();
    });
    socket.on("error", reject);
    socket.on("close", resolve);
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Simulate via notify-hook.js (parses payload just like a real Claude Code hook)
const { handlePayloadText } = require(path.join(__dirname, "../src/notify-hook.js"));
const { loadConfig } = require(path.join(__dirname, "../src/config.js"));
const { createDebugLogger } = require(path.join(__dirname, "../src/debug-log.js"));

async function sendClaudeCodeHookPayload(payload) {
  const config = loadConfig();
  const debug = createDebugLogger({ enabled: false, logPath: "/dev/null", scope: "sim" });
  await handlePayloadText(JSON.stringify(payload), config, debug);
}

async function runClaudeCodeMode() {
  const durationMs = parseNumber(process.env.SIM_ACTIVITY_DURATION_MS, 8000);
  const tickMs = parseNumber(process.env.SIM_ACTIVITY_TICK_MS, 600);
  const sessionId = `sim-claude-${Date.now()}`;

  const tools = ["Read", "Write", "Bash", "Grep", "Glob"];

  console.log("[SIM] mode=claude-code");
  console.log(`[SIM] durationMs=${durationMs} tickMs=${tickMs} sessionId=${sessionId}`);

  await sendClaudeCodeHookPayload({ hook_event_name: "UserPromptSubmit", session_id: sessionId });
  console.log("[SIM] sent UserPromptSubmit");

  const steps = Math.max(1, Math.floor(durationMs / tickMs));
  for (let i = 0; i < steps; i += 1) {
    await sleep(tickMs);
    const toolName = tools[i % tools.length];
    const eventName = i % 2 === 0 ? "PreToolUse" : "PostToolUse";
    await sendClaudeCodeHookPayload({
      hook_event_name: eventName,
      session_id: sessionId,
      tool_name: toolName,
      tool_input: { path: `/some/file_${i}.js` },
    });
    console.log(`[SIM] sent ${eventName} tool=${toolName}`);
  }

  await sendClaudeCodeHookPayload({ hook_event_name: "Stop", session_id: sessionId });
  console.log("[SIM] sent Stop");
}

async function main() {
  const mode = process.env.SIM_MODE || "codegen";

  if (mode === "claude-code") {
    await runClaudeCodeMode();
    return;
  }

  const socketPath = resolveSocketPath();
  const durationMs = parseNumber(process.env.SIM_ACTIVITY_DURATION_MS, 8000);
  const tickMs = parseNumber(process.env.SIM_ACTIVITY_TICK_MS, 300);
  const outputUnits = parseNumber(process.env.SIM_ACTIVITY_OUTPUT_UNITS, 15);
  const turnId = `sim-${Date.now()}`;

  console.log(`[SIM] socket=${socketPath}`);
  console.log(`[SIM] durationMs=${durationMs} tickMs=${tickMs} outputUnits=${outputUnits}`);

  await sendEvent(socketPath, {
    type: "activity-start",
    ts: Date.now(),
    source: "manual-sim",
    turnId,
  });
  console.log("[SIM] sent activity-start");

  const steps = Math.max(1, Math.floor(durationMs / tickMs));
  for (let i = 0; i < steps; i += 1) {
    await sleep(tickMs);
    await sendEvent(socketPath, {
      type: "activity-progress",
      ts: Date.now(),
      source: "manual-sim",
      turnId,
      outputUnits,
    });
  }
  console.log(`[SIM] sent ${steps} activity-progress events`);

  await sendEvent(socketPath, {
    type: "activity-stop",
    ts: Date.now(),
    source: "manual-sim",
    turnId,
  });
  console.log("[SIM] sent activity-stop");
}

main().catch((error) => {
  console.error(`[SIM][FATAL] ${error.message}`);
  process.exit(1);
});
