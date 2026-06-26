#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const os = require("os");

// ── pure helpers (exported for tests) ────────────────────────────────────────

function resolveLibraryDir(env) {
  return env.CODEX_MUSIC_LIBRARY_DIR || path.join(os.homedir(), ".cc-music", "tracks");
}

function buildLibraryEntries(trackPath, baseTitle) {
  const now = Date.now();
  return [
    {
      id: `${path.basename(trackPath, path.extname(trackPath))}-focus`,
      path: trackPath,
      title: `${baseTitle} (Focus)`,
      source: "local",
      moods: ["focus", "morning", "afternoon"],
      bpm: 90,
      languages: [],
      energyBaseline: 0.5,
      createdAt: now,
    },
    {
      id: `${path.basename(trackPath, path.extname(trackPath))}-intense`,
      path: trackPath,
      title: `${baseTitle} (Intense)`,
      source: "local",
      moods: ["intense", "focus"],
      bpm: 110,
      languages: [],
      energyBaseline: 0.7,
      createdAt: now,
    },
    {
      id: `${path.basename(trackPath, path.extname(trackPath))}-late`,
      path: trackPath,
      title: `${baseTitle} (Late Night)`,
      source: "local",
      moods: ["late-night", "calm", "evening"],
      bpm: 75,
      languages: [],
      energyBaseline: 0.3,
      createdAt: now,
    },
  ];
}

function readLibraryIndex(indexPath) {
  try {
    const raw = fs.readFileSync(indexPath, "utf8");
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

function writeLibraryIndex(indexPath, entries) {
  fs.mkdirSync(path.dirname(indexPath), { recursive: true });
  fs.writeFileSync(indexPath, JSON.stringify(entries, null, 2), "utf8");
}

function addTrackEntry(indexPath, entry) {
  const existing = readLibraryIndex(indexPath);
  const without = existing.filter((e) => e.id !== entry.id);
  writeLibraryIndex(indexPath, [...without, entry]);
}

// ── CLI ───────────────────────────────────────────────────────────────────────

function main() {
  const libraryDir = resolveLibraryDir(process.env);
  const indexPath = path.join(libraryDir, "library.json");

  // Find bundled track (same dir as package.json)
  const bundledTrack = path.join(__dirname, "..", "克罗地亚狂想曲-马克西姆#1QjDJ.mp3");
  if (!fs.existsSync(bundledTrack)) {
    console.error(`[SEED] bundled track not found: ${bundledTrack}`);
    console.error("[SEED] run from the project root directory.");
    process.exit(1);
  }

  fs.mkdirSync(libraryDir, { recursive: true });

  // Copy bundled track into library dir (permanent location independent of cwd)
  const destName = "croatia-rhapsody.mp3";
  const destPath = path.join(libraryDir, destName);
  if (!fs.existsSync(destPath)) {
    fs.copyFileSync(bundledTrack, destPath);
    console.log(`[SEED] copied → ${destPath}`);
  } else {
    console.log(`[SEED] already exists: ${destPath}`);
  }

  const entries = buildLibraryEntries(destPath, "Croatia Rhapsody");
  writeLibraryIndex(indexPath, entries);

  console.log(`[SEED] wrote ${entries.length} entries to ${indexPath}`);
  console.log("");
  console.log("Library seeded with 3 mood variants (focus / intense / late-night).");
  console.log("All entries share the same audio file for now. For real variety:");
  console.log("");
  console.log("  node scripts/add-track.js /path/to/ambient.mp3 \\");
  console.log('    --title "Lo-fi Beats" --moods calm,focus --langs javascript');
  console.log("");
  console.log("Then start the jukebox daemon:");
  console.log("  npm run daemon");
}

if (require.main === module) {
  main();
}

module.exports = { buildLibraryEntries, resolveLibraryDir, writeLibraryIndex, readLibraryIndex, addTrackEntry };
