const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const {
  buildLibraryEntries,
  resolveLibraryDir,
  writeLibraryIndex,
  readLibraryIndex,
  addTrackEntry,
} = require("../scripts/seed-library");

// ── helpers ───────────────────────────────────────────────────────────────────

function makeTmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "cc-music-test-"));
}

function makeDummyMp3(dir, name = "test.mp3") {
  const p = path.join(dir, name);
  fs.writeFileSync(p, "dummy");
  return p;
}

// ── buildLibraryEntries ───────────────────────────────────────────────────────

test("buildLibraryEntries creates 3 mood variants from one track file", () => {
  const tmpDir = makeTmpDir();
  const trackPath = makeDummyMp3(tmpDir);
  const entries = buildLibraryEntries(trackPath, "My Track");

  assert.equal(entries.length, 3);
  for (const e of entries) {
    assert.equal(e.path, trackPath);
    assert.ok(typeof e.id === "string" && e.id.length > 0);
    assert.ok(typeof e.title === "string" && e.title.includes("My Track"));
    assert.ok(Array.isArray(e.moods) && e.moods.length > 0);
    assert.ok(Array.isArray(e.languages));
    assert.ok(typeof e.bpm === "number");
    assert.ok(typeof e.energyBaseline === "number");
    assert.equal(e.source, "local");
  }

  const moods = entries.flatMap((e) => e.moods);
  assert.ok(moods.includes("focus"), "should include focus mood");
  assert.ok(moods.includes("late-night"), "should include late-night mood");
  fs.rmSync(tmpDir, { recursive: true });
});

test("buildLibraryEntries ids are unique", () => {
  const tmpDir = makeTmpDir();
  const trackPath = makeDummyMp3(tmpDir);
  const entries = buildLibraryEntries(trackPath, "Test");
  const ids = entries.map((e) => e.id);
  assert.equal(new Set(ids).size, ids.length, "all ids should be unique");
  fs.rmSync(tmpDir, { recursive: true });
});

// ── resolveLibraryDir ──────────────────────────────────────────────────────────

test("resolveLibraryDir falls back to ~/.cc-music/tracks", () => {
  const dir = resolveLibraryDir({});
  assert.ok(dir.includes(".cc-music"), `expected .cc-music in path, got: ${dir}`);
  assert.ok(dir.includes("tracks"));
});

test("resolveLibraryDir respects env override", () => {
  const dir = resolveLibraryDir({ CODEX_MUSIC_LIBRARY_DIR: "/custom/path" });
  assert.equal(dir, "/custom/path");
});

// ── writeLibraryIndex / readLibraryIndex ──────────────────────────────────────

test("writeLibraryIndex writes valid JSON and readLibraryIndex parses it back", () => {
  const tmpDir = makeTmpDir();
  const indexPath = path.join(tmpDir, "library.json");
  const entries = [{ id: "t1", path: "/music/t1.mp3", title: "T1" }];

  writeLibraryIndex(indexPath, entries);
  assert.ok(fs.existsSync(indexPath), "library.json should exist");

  const loaded = readLibraryIndex(indexPath);
  assert.deepEqual(loaded, entries);
  fs.rmSync(tmpDir, { recursive: true });
});

test("readLibraryIndex returns empty array when file does not exist", () => {
  const result = readLibraryIndex("/nonexistent/library.json");
  assert.deepEqual(result, []);
});

test("readLibraryIndex returns empty array on corrupt JSON", () => {
  const tmpDir = makeTmpDir();
  const indexPath = path.join(tmpDir, "library.json");
  fs.writeFileSync(indexPath, "not json {{");
  assert.deepEqual(readLibraryIndex(indexPath), []);
  fs.rmSync(tmpDir, { recursive: true });
});

// ── addTrackEntry ──────────────────────────────────────────────────────────────

test("addTrackEntry appends a new entry to the library", () => {
  const tmpDir = makeTmpDir();
  const indexPath = path.join(tmpDir, "library.json");
  const existing = [{ id: "t1", path: "/a.mp3", title: "A" }];
  writeLibraryIndex(indexPath, existing);

  const trackPath = makeDummyMp3(tmpDir, "b.mp3");
  addTrackEntry(indexPath, {
    id: "t2",
    path: trackPath,
    title: "B",
    moods: ["calm"],
    languages: ["rust"],
    bpm: 80,
    energyBaseline: 0.4,
    source: "local",
    createdAt: Date.now(),
  });

  const result = readLibraryIndex(indexPath);
  assert.equal(result.length, 2);
  assert.equal(result[1].id, "t2");
  fs.rmSync(tmpDir, { recursive: true });
});

test("addTrackEntry replaces existing entry with same id", () => {
  const tmpDir = makeTmpDir();
  const indexPath = path.join(tmpDir, "library.json");
  writeLibraryIndex(indexPath, [{ id: "t1", path: "/a.mp3", title: "A" }]);

  addTrackEntry(indexPath, { id: "t1", path: "/a-new.mp3", title: "A Updated" });

  const result = readLibraryIndex(indexPath);
  assert.equal(result.length, 1);
  assert.equal(result[0].title, "A Updated");
  fs.rmSync(tmpDir, { recursive: true });
});

test("addTrackEntry creates library file if it does not exist", () => {
  const tmpDir = makeTmpDir();
  const indexPath = path.join(tmpDir, "new-dir", "library.json");

  addTrackEntry(indexPath, { id: "t1", path: "/a.mp3", title: "A" });

  const result = readLibraryIndex(indexPath);
  assert.equal(result.length, 1);
  fs.rmSync(tmpDir, { recursive: true });
});
