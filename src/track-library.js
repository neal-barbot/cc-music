const TIME_BUCKETS = [
  { label: "late-night", start: 0, end: 6 },
  { label: "morning", start: 7, end: 11 },
  { label: "afternoon", start: 12, end: 17 },
  { label: "evening", start: 18, end: 23 },
];

function hourToTimeMood(hour) {
  const h = Number(hour);
  if (!Number.isFinite(h)) return null;
  const bucket = TIME_BUCKETS.find((b) => h >= b.start && h <= b.end);
  return bucket ? bucket.label : null;
}

function createTrack(overrides = {}) {
  return Object.freeze({
    id: overrides.id || `track-${Date.now()}`,
    path: overrides.path || "",
    title: overrides.title || "Untitled",
    source: overrides.source || "local",
    moods: Array.isArray(overrides.moods) ? [...overrides.moods] : [],
    bpm: typeof overrides.bpm === "number" ? overrides.bpm : 90,
    languages: Array.isArray(overrides.languages) ? [...overrides.languages] : [],
    energyBaseline: typeof overrides.energyBaseline === "number" ? overrides.energyBaseline : 0.5,
    createdAt: typeof overrides.createdAt === "number" ? overrides.createdAt : Date.now(),
  });
}

function createLibrary(tracks) {
  const tracksById = new Map();
  for (const t of tracks) {
    tracksById.set(t.id, t);
  }
  return Object.freeze({
    tracks: Array.from(tracksById.values()),
    tracksById,
  });
}

function scoreTrack(track, context, weights) {
  const {
    language = null,
    hour = 12,
    mood = null,
    recentTrackIds = [],
  } = context || {};
  const {
    langWeight = 0.5,
    timeWeight = 0.3,
    moodWeight = 0.2,
  } = weights || {};

  let score = 0;

  // Language score: exact match → full weight; universal (empty) → half; wrong lang → 0
  if (track.languages.length === 0) {
    score += langWeight * 0.5;
  } else if (language && track.languages.includes(language)) {
    score += langWeight;
  }

  // Time-of-day score: map hour → mood label, check if track has it
  const timeMood = hourToTimeMood(hour);
  if (timeMood && track.moods.includes(timeMood)) {
    score += timeWeight;
  }

  // Mood score: explicit mood match
  if (mood && track.moods.includes(mood)) {
    score += moodWeight;
  }

  // Recency penalty: reduce score significantly if played recently
  if (recentTrackIds.includes(track.id)) {
    score -= 1;
  }

  return score;
}

function matchTracks(library, context, weights) {
  if (!library || library.tracks.length === 0) return [];

  return library.tracks
    .map((t) => ({ ...t, _score: scoreTrack(t, context, weights) }))
    .sort((a, b) => b._score - a._score);
}

function pickTrack(library, context, weights, opts = {}) {
  if (!library || library.tracks.length === 0) return null;

  const ranked = matchTracks(library, context, weights);

  // If avoidIfAlternative: skip recently played tracks when there's another option
  const { recentTrackIds = [] } = context || {};
  if (opts.avoidIfAlternative) {
    const fresh = ranked.filter((t) => !recentTrackIds.includes(t.id));
    if (fresh.length > 0) return fresh[0];
  }

  return ranked[0] || null;
}

function addTrackToLibrary(library, track) {
  const existing = library.tracks.filter((t) => t.id !== track.id);
  return createLibrary([...existing, track]);
}

module.exports = {
  createTrack,
  createLibrary,
  addTrackToLibrary,
  scoreTrack,
  matchTracks,
  pickTrack,
  hourToTimeMood,
};
