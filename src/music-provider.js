function createGenerationRequest(overrides = {}) {
  return Object.freeze({
    moods: Array.isArray(overrides.moods) ? [...overrides.moods] : [],
    bpm: typeof overrides.bpm === "number" ? overrides.bpm : 90,
    languages: Array.isArray(overrides.languages) ? [...overrides.languages] : [],
    durationSec: typeof overrides.durationSec === "number" ? overrides.durationSec : 180,
    instrumental: true,
  });
}

class NullProvider {
  isAvailable() {
    return false;
  }

  async generate(_request) {
    return null;
  }
}

module.exports = {
  NullProvider,
  createGenerationRequest,
};
