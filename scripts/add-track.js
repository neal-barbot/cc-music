#!/usr/bin/env node
"use strict";

/**
 * Add a local audio file to the cc-music library.
 *
 * Usage:
 *   node scripts/add-track.js /path/to/track.mp3 [options]
 *
 * Options:
 *   --title    "Track Title"          (default: filename without extension)
 *   --moods    focus,calm,late-night  (comma-separated)
 *   --langs    javascript,python      (comma-separated; empty = universal)
 *   --bpm      90                     (number)
 *   --energy   0.5                    (0.0–1.0 baseline energy)
 *   --id       custom-id              (default: auto from title+timestamp)
 */

const fs = require("fs");
const path = require("path");
const { resolveLibraryDir, addTrackEntry, readLibraryIndex } = require("./seed-library");

const VALID_MOODS = ["focus", "calm", "intense", "late-night", "morning", "afternoon", "evening"];

function parseArgs(argv) {
  const args = argv.slice(2);
  const filePath = args[0] && !args[0].startsWith("--") ? args[0] : null;
  const opts = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith("--")) {
      opts[args[i].slice(2)] = args[i + 1] ?? "";
      i++;
    }
  }
  return { filePath, opts };
}

function slugify(str) {
  return str.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function buildEntry(filePath, opts) {
  const absPath = path.resolve(filePath);
  const title = opts.title || path.basename(filePath, path.extname(filePath));
  const id = opts.id || `${slugify(title)}-${Date.now()}`;
  const moods = opts.moods ? opts.moods.split(",").map((m) => m.trim()).filter(Boolean) : ["focus"];
  const languages = opts.langs ? opts.langs.split(",").map((l) => l.trim()).filter(Boolean) : [];
  const bpm = Number(opts.bpm) || 90;
  const energyBaseline = Number(opts.energy) || 0.5;

  return {
    id,
    path: absPath,
    title,
    source: "local",
    moods,
    bpm,
    languages,
    energyBaseline,
    createdAt: Date.now(),
  };
}

function validate(filePath, entry) {
  const errors = [];
  if (!filePath) errors.push("first argument must be a path to an audio file");
  if (filePath && !fs.existsSync(filePath)) errors.push(`file not found: ${filePath}`);
  const unknownMoods = entry.moods.filter((m) => !VALID_MOODS.includes(m));
  if (unknownMoods.length > 0) {
    console.warn(`[WARN] unknown moods: ${unknownMoods.join(", ")} — valid: ${VALID_MOODS.join(", ")}`);
  }
  return errors;
}

function main() {
  const { filePath, opts } = parseArgs(process.argv);

  if (!filePath || opts.help || opts.h) {
    console.log("Usage: node scripts/add-track.js <file.mp3> [--title ...] [--moods ...] [--langs ...] [--bpm ...] [--energy ...]");
    console.log(`\nValid moods: ${VALID_MOODS.join(", ")}`);
    console.log("Example:");
    console.log('  node scripts/add-track.js ~/Music/lofi.mp3 --title "Lo-fi Beats" --moods focus,calm --langs javascript');
    if (!filePath) process.exit(1);
    return;
  }

  const entry = buildEntry(filePath, opts);
  const errors = validate(filePath, entry);
  if (errors.length > 0) {
    errors.forEach((e) => console.error(`[ERROR] ${e}`));
    process.exit(1);
  }

  const libraryDir = resolveLibraryDir(process.env);
  const indexPath = path.join(libraryDir, "library.json");

  fs.mkdirSync(libraryDir, { recursive: true });
  addTrackEntry(indexPath, entry);

  const updated = readLibraryIndex(indexPath);
  console.log(`[ADD] "${entry.title}" → id=${entry.id}`);
  console.log(`[ADD] moods: ${entry.moods.join(", ")} | langs: ${entry.languages.join(", ") || "universal"} | bpm: ${entry.bpm}`);
  console.log(`[ADD] library now has ${updated.length} track(s) at ${indexPath}`);
}

main();
