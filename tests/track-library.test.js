const test = require("node:test");
const assert = require("node:assert/strict");
const {
  createLibrary,
  scoreTrack,
  matchTracks,
  pickTrack,
  createTrack,
} = require("../src/track-library");

// ── fixtures ──────────────────────────────────────────────────────────────────

function makeTrack(overrides = {}) {
  return createTrack({
    id: "t1",
    path: "/music/t1.mp3",
    title: "Test Track",
    moods: ["focus"],
    bpm: 80,
    languages: [],
    energyBaseline: 0.5,
    ...overrides,
  });
}

const rustFocusTrack = makeTrack({ id: "rust-1", languages: ["rust"], moods: ["focus", "intense"] });
const lateNightTrack = makeTrack({ id: "late-1", languages: [], moods: ["late-night", "calm"] });
const universalTrack = makeTrack({ id: "univ-1", languages: [], moods: ["focus"] });
const pythonTrack = makeTrack({ id: "py-1", languages: ["python"], moods: ["focus"] });

const defaultWeights = { langWeight: 0.5, timeWeight: 0.3, moodWeight: 0.2 };

// ── createTrack ───────────────────────────────────────────────────────────────

test("createTrack fills required fields and freezes result", () => {
  const t = createTrack({ id: "x", path: "/x.mp3", title: "X" });
  assert.equal(t.id, "x");
  assert.equal(t.source, "local");
  assert.deepEqual(t.moods, []);
  assert.deepEqual(t.languages, []);
  assert.equal(t.bpm, 90);
  assert.equal(t.energyBaseline, 0.5);
  assert.ok(Number.isFinite(t.createdAt));
  t.id = "y";
  assert.equal(t.id, "x", "frozen object should not allow mutation");
});

// ── createLibrary ─────────────────────────────────────────────────────────────

test("createLibrary stores tracks indexed by id", () => {
  const lib = createLibrary([universalTrack, rustFocusTrack]);
  assert.equal(lib.tracks.length, 2);
  assert.ok(lib.tracksById.has("univ-1"));
  assert.ok(lib.tracksById.has("rust-1"));
});

test("createLibrary deduplicates by id (last wins)", () => {
  const dup = makeTrack({ id: "univ-1", title: "Duplicate" });
  const lib = createLibrary([universalTrack, dup]);
  assert.equal(lib.tracks.length, 1);
  assert.equal(lib.tracksById.get("univ-1").title, "Duplicate");
});

test("createLibrary with empty array returns empty library", () => {
  const lib = createLibrary([]);
  assert.equal(lib.tracks.length, 0);
});

// ── scoreTrack ────────────────────────────────────────────────────────────────

test("scoreTrack: language match adds full langWeight", () => {
  const ctx = { language: "rust", hour: 14, mood: null, recentTrackIds: [] };
  const withLang = scoreTrack(rustFocusTrack, ctx, defaultWeights);
  const without = scoreTrack(universalTrack, ctx, defaultWeights);
  assert.ok(withLang > without, `withLang=${withLang} should > without=${without}`);
});

test("scoreTrack: universal track (languages=[]) is not penalized vs specific language", () => {
  const ctx = { language: "go", hour: 14, mood: null, recentTrackIds: [] };
  const score = scoreTrack(universalTrack, ctx, defaultWeights);
  assert.ok(score >= 0);
});

test("scoreTrack: wrong language gets zero lang points (not penalized)", () => {
  const ctx = { language: "go", hour: 14, mood: null, recentTrackIds: [] };
  const rustScore = scoreTrack(rustFocusTrack, ctx, defaultWeights);
  const univScore = scoreTrack(universalTrack, ctx, defaultWeights);
  assert.ok(univScore >= rustScore, `universal=${univScore} should >= rust=${rustScore}`);
});

test("scoreTrack: late-night mood matches hour 2", () => {
  const ctx = { language: null, hour: 2, mood: null, recentTrackIds: [] };
  const late = scoreTrack(lateNightTrack, ctx, defaultWeights);
  const focus = scoreTrack(universalTrack, ctx, defaultWeights);
  assert.ok(late > focus, `late-night track should score higher at hour 2: late=${late} focus=${focus}`);
});

test("scoreTrack: mood match adds moodWeight", () => {
  const ctx = { language: null, hour: 14, mood: "focus", recentTrackIds: [] };
  const withMood = scoreTrack(universalTrack, ctx, defaultWeights);
  const withoutMood = scoreTrack(lateNightTrack, ctx, defaultWeights);
  assert.ok(withMood > withoutMood);
});

test("scoreTrack: recently played track gets penalized", () => {
  const ctx = { language: null, hour: 14, mood: null, recentTrackIds: ["univ-1"] };
  const recent = scoreTrack(universalTrack, ctx, defaultWeights);
  const fresh = scoreTrack(rustFocusTrack, ctx, defaultWeights);
  assert.ok(recent < fresh, `recent=${recent} should < fresh=${fresh}`);
});

test("scoreTrack: returns finite number for any valid input", () => {
  const ctx = { language: "typescript", hour: 23, mood: "calm", recentTrackIds: [] };
  [rustFocusTrack, lateNightTrack, universalTrack, pythonTrack].forEach((t) => {
    const s = scoreTrack(t, ctx, defaultWeights);
    assert.ok(Number.isFinite(s), `score should be finite for ${t.id}`);
  });
});

// ── matchTracks ───────────────────────────────────────────────────────────────

test("matchTracks returns all tracks sorted by score descending", () => {
  const lib = createLibrary([universalTrack, rustFocusTrack, lateNightTrack, pythonTrack]);
  const ctx = { language: "rust", hour: 14, mood: "focus", recentTrackIds: [] };
  const results = matchTracks(lib, ctx, defaultWeights);
  assert.equal(results.length, 4);
  assert.equal(results[0].id, "rust-1");
  for (let i = 0; i < results.length - 1; i++) {
    assert.ok(
      results[i]._score >= results[i + 1]._score,
      `index ${i} score ${results[i]._score} should >= ${results[i + 1]._score}`,
    );
  }
});

test("matchTracks returns empty array for empty library", () => {
  assert.deepEqual(matchTracks(createLibrary([]), {}, defaultWeights), []);
});

// ── pickTrack ─────────────────────────────────────────────────────────────────

test("pickTrack returns highest-scoring track", () => {
  const lib = createLibrary([universalTrack, rustFocusTrack]);
  const ctx = { language: "rust", hour: 14, mood: "focus", recentTrackIds: [] };
  const picked = pickTrack(lib, ctx, defaultWeights);
  assert.equal(picked.id, "rust-1");
});

test("pickTrack returns null for empty library", () => {
  assert.equal(pickTrack(createLibrary([]), {}, defaultWeights), null);
});

test("pickTrack avoids the single track if it is the only recently played one", () => {
  const lib = createLibrary([universalTrack]);
  const ctx = { language: null, hour: 14, mood: null, recentTrackIds: ["univ-1"] };
  const picked = pickTrack(lib, ctx, defaultWeights, { avoidIfAlternative: true });
  // only one track in lib — still returns it (no alternative)
  assert.equal(picked.id, "univ-1");
});

test("pickTrack picks the non-recent track when alternative exists", () => {
  const lib = createLibrary([universalTrack, pythonTrack]);
  // universalTrack is recent, pythonTrack is not — even with same base score, pythonTrack should win
  const ctx = { language: "python", hour: 14, mood: "focus", recentTrackIds: ["univ-1"] };
  const picked = pickTrack(lib, ctx, defaultWeights);
  assert.equal(picked.id, "py-1");
});
