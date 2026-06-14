const fs = require("fs");
const path = require("path");

function safeJson(value) {
  try {
    return JSON.stringify(value);
  } catch {
    return '"<unserializable>"';
  }
}

function createDebugLogger({ enabled = false, logPath = "", scope = "app" } = {}) {
  function writeLine(level, message, details) {
    if (!enabled || !logPath) return;
    const ts = new Date().toISOString();
    const payload = details === undefined ? "" : ` ${safeJson(details)}`;
    const line = `${ts} [${scope}] [${level}] ${message}${payload}\n`;
    try {
      fs.mkdirSync(path.dirname(logPath), { recursive: true });
      fs.appendFileSync(logPath, line, "utf8");
    } catch {}
  }

  return {
    info(message, details) {
      writeLine("INFO", message, details);
    },
    warn(message, details) {
      writeLine("WARN", message, details);
    },
    error(message, details) {
      writeLine("ERROR", message, details);
    },
  };
}

module.exports = {
  createDebugLogger,
};
