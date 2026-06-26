#!/usr/bin/env node
"use strict";

/**
 * Claude Code statusLine script.
 * Output: single line, no trailing newline.
 *
 * Register in ~/.claude/settings.json:
 *   "statusLine": { "command": "node /path/to/scripts/statusline-cc.js" }
 *
 * Or run via setup-hooks.sh which patches the file automatically.
 */

const { readStatusFile } = require("../src/status-writer");

const STATUS_FILE = process.env.CODEX_MUSIC_STATUS_FILE || "/tmp/code-music-status.json";

const BLOCKS = [" ", "▁", "▂", "▃", "▄", "▅", "▆", "▇", "█"];

function energyBar(energy) {
  const level = Math.max(0, Math.min(1, energy || 0));
  const blocks = 3;
  const perBlock = 1 / blocks;
  let bar = "";
  for (let i = 0; i < blocks; i++) {
    const filled = Math.max(0, Math.min(1, (level - i * perBlock) / perBlock));
    bar += BLOCKS[Math.round(filled * (BLOCKS.length - 1))];
  }
  return bar;
}

function main() {
  const status = readStatusFile(STATUS_FILE);
  if (!status || !status.active) {
    process.stdout.write("🎵 —");
    return;
  }

  const { track, studioState, energy, rate } = status;
  const bar = energyBar(energy);
  const rateLabel = `${Number(rate || 1).toFixed(2)}x`;
  process.stdout.write(`🎵 ${track || "—"} · ${studioState || "idle"} ${bar} ${rateLabel}`);
}

main();
