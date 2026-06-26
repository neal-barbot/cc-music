const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const { writeStatusFile, readStatusFile } = require("../src/status-writer");

function makeTmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "cc-music-status-test-"));
}

test("writeStatusFile creates file with JSON content", () => {
  const dir = makeTmpDir();
  const file = path.join(dir, "status.json");
  const state = { active: true, studioState: "working", energy: 0.7, rate: 1.2, track: "Track A" };

  writeStatusFile(file, state);

  assert.ok(fs.existsSync(file), "status file should exist");
  const raw = fs.readFileSync(file, "utf8");
  const parsed = JSON.parse(raw);
  assert.equal(parsed.active, true);
  assert.equal(parsed.studioState, "working");
  assert.equal(parsed.energy, 0.7);
  fs.rmSync(dir, { recursive: true });
});

test("writeStatusFile creates parent directories if missing", () => {
  const dir = makeTmpDir();
  const file = path.join(dir, "nested", "deep", "status.json");

  writeStatusFile(file, { active: false });

  assert.ok(fs.existsSync(file), "nested status file should exist");
  fs.rmSync(dir, { recursive: true });
});

test("writeStatusFile is atomic — no tmp file left behind", () => {
  const dir = makeTmpDir();
  const file = path.join(dir, "status.json");

  writeStatusFile(file, { active: true });

  const files = fs.readdirSync(dir);
  assert.equal(files.length, 1, "only the final file should exist, no .tmp leftovers");
  fs.rmSync(dir, { recursive: true });
});

test("writeStatusFile overwrites existing file", () => {
  const dir = makeTmpDir();
  const file = path.join(dir, "status.json");

  writeStatusFile(file, { energy: 0.3 });
  writeStatusFile(file, { energy: 0.9 });

  const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(parsed.energy, 0.9);
  fs.rmSync(dir, { recursive: true });
});

test("readStatusFile parses a written status file", () => {
  const dir = makeTmpDir();
  const file = path.join(dir, "status.json");
  const state = { active: true, studioState: "cooldown", energy: 0.2, rate: 1.05, track: "Lo-fi" };

  writeStatusFile(file, state);
  const result = readStatusFile(file);

  assert.deepEqual(result, state);
  fs.rmSync(dir, { recursive: true });
});

test("readStatusFile returns null when file does not exist", () => {
  const result = readStatusFile("/nonexistent/path/status.json");
  assert.equal(result, null);
});

test("readStatusFile returns null on corrupt JSON", () => {
  const dir = makeTmpDir();
  const file = path.join(dir, "status.json");
  fs.writeFileSync(file, "not valid json {{{{");

  const result = readStatusFile(file);
  assert.equal(result, null);
  fs.rmSync(dir, { recursive: true });
});

test("readStatusFile returns null on empty file", () => {
  const dir = makeTmpDir();
  const file = path.join(dir, "status.json");
  fs.writeFileSync(file, "");

  const result = readStatusFile(file);
  assert.equal(result, null);
  fs.rmSync(dir, { recursive: true });
});
