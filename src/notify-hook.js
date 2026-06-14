const net = require("net");
const { loadConfig } = require("./config");
const { analyzeMusicPayload } = require("./notify-payload");
const { createDebugLogger } = require("./debug-log");

async function readStdinIfAny() {
  if (process.stdin.isTTY) return "";
  return new Promise((resolve) => {
    let data = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => {
      data += chunk;
    });
    process.stdin.on("end", () => resolve(data.trim()));
    process.stdin.resume();
  });
}

async function readPayloadText() {
  if (process.argv[2]) return process.argv[2];
  if (process.env.CODEX_NOTIFY_PAYLOAD) return process.env.CODEX_NOTIFY_PAYLOAD;
  const stdin = await readStdinIfAny();
  if (stdin) return stdin;
  return "";
}

function tryParseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function sendEventFast(socketPath, event, timeoutMs = 20) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };

    let socket;
    try {
      socket = net.createConnection(socketPath);
    } catch {
      finish();
      return;
    }

    socket.setTimeout(timeoutMs);
    socket.on("connect", () => {
      try {
        socket.write(`${JSON.stringify(event)}\n`);
      } catch {}
      socket.destroy();
      finish();
    });
    socket.on("timeout", () => {
      socket.destroy();
      finish();
    });
    socket.on("error", () => {
      socket.destroy();
      finish();
    });
    socket.on("close", finish);

    setTimeout(() => {
      if (!done) {
        try {
          socket.destroy();
        } catch {}
        finish();
      }
    }, Math.max(1, timeoutMs + 5));
  });
}

async function handlePayloadText(payloadText, config, debug) {
  if (!payloadText) {
    debug.info("empty-payload");
    return;
  }

  const payload = tryParseJson(payloadText);
  if (!payload) {
    debug.info("invalid-json-payload", { length: payloadText.length });
    return;
  }

  const analysis = analyzeMusicPayload(payload);
  if (!analysis.event) {
    debug.info("payload-unmatched", { reason: analysis.reason });
    return;
  }

  await sendEventFast(config.socketPath, analysis.event, config.hookTimeoutMs);
}

async function main() {
  const config = loadConfig();
  const debug = createDebugLogger({
    enabled: config.debug.enabled,
    logPath: config.debug.logPath,
    scope: "notify-hook",
  });

  debug.info("hook-invoked", {
    pid: process.pid,
    argvHasPayload: Boolean(process.argv[2]),
    envHasPayload: Boolean(process.env.CODEX_NOTIFY_PAYLOAD),
  });

  const payloadText = await readPayloadText();
  await handlePayloadText(payloadText, config, debug);
}

if (require.main === module) {
  main()
    .then(() => process.exit(0))
    .catch(() => process.exit(0));
}

module.exports = {
  tryParseJson,
  sendEventFast,
  handlePayloadText,
};
