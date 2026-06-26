#!/usr/bin/env node
"use strict";

/**
 * Standalone status watcher — runs in its own terminal window.
 * Updates the terminal title (OSC 0) and prints a live status line.
 *
 * Works anywhere that honours ANSI escape codes: macOS Terminal, iTerm2,
 * Warp, Ghostty, and most Codex-adjacent terminals.
 *
 * Usage:
 *   node scripts/status-watch.js
 *   # or open a new terminal tab and run:
 *   open -a Terminal "$(pwd)/scripts/status-watch.js"
 */

const { readStatusFile } = require("../src/status-writer");

const STATUS_FILE = process.env.CODEX_MUSIC_STATUS_FILE || "/tmp/code-music-status.json";
const POLL_MS = Number(process.env.CODEX_MUSIC_STATUS_POLL_MS) || 1000;

const BLOCKS = [" ", "▁", "▂", "▃", "▄", "▅", "▆", "▇", "█"];

function energyBar(energy, blocks = 5) {
  const level = Math.max(0, Math.min(1, energy || 0));
  const perBlock = 1 / blocks;
  let bar = "";
  for (let i = 0; i < blocks; i++) {
    const filled = Math.max(0, Math.min(1, (level - i * perBlock) / perBlock));
    bar += BLOCKS[Math.round(filled * (BLOCKS.length - 1))];
  }
  return bar;
}

function renderLine(status) {
  if (!status) return "🎵 cc-music · waiting for daemon…";
  const { track, studioState, energy, rate, active } = status;
  if (!active) return `🎵 ${track || "—"} · idle`;
  const bar = energyBar(energy);
  const rateLabel = `${Number(rate || 1).toFixed(2)}x`;
  return `🎵 ${track || "—"} · ${studioState || "idle"} ${bar} ${rateLabel}`;
}

function setTerminalTitle(title) {
  process.stdout.write(`\x1b]0;${title}\x07`);
}

function clearLine() {
  process.stdout.write("\r\x1b[K");
}

let lastLine = "";

function tick() {
  const status = readStatusFile(STATUS_FILE);
  const line = renderLine(status);
  if (line !== lastLine) {
    lastLine = line;
    setTerminalTitle(line);
    clearLine();
    process.stdout.write(line);
  }
}

tick();
const interval = setInterval(tick, POLL_MS);

function cleanup() {
  clearInterval(interval);
  setTerminalTitle("Terminal");
  clearLine();
  process.exit(0);
}

process.on("SIGINT", cleanup);
process.on("SIGTERM", cleanup);
