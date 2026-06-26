const test = require("node:test");
const assert = require("node:assert/strict");
const { NullProvider, createGenerationRequest } = require("../src/music-provider");

test("NullProvider.isAvailable returns false", () => {
  const p = new NullProvider();
  assert.equal(p.isAvailable(), false);
});

test("NullProvider.generate resolves to null", async () => {
  const p = new NullProvider();
  const req = createGenerationRequest({ moods: ["focus"], bpm: 80, languages: ["rust"] });
  const result = await p.generate(req);
  assert.equal(result, null);
});

test("createGenerationRequest fills defaults", () => {
  const req = createGenerationRequest({});
  assert.deepEqual(req.moods, []);
  assert.equal(req.bpm, 90);
  assert.deepEqual(req.languages, []);
  assert.equal(req.durationSec, 180);
  assert.equal(req.instrumental, true);
});

test("createGenerationRequest respects overrides", () => {
  const req = createGenerationRequest({
    moods: ["calm", "late-night"],
    bpm: 70,
    languages: ["python"],
    durationSec: 240,
  });
  assert.deepEqual(req.moods, ["calm", "late-night"]);
  assert.equal(req.bpm, 70);
  assert.deepEqual(req.languages, ["python"]);
  assert.equal(req.durationSec, 240);
  assert.equal(req.instrumental, true);
});

test("createGenerationRequest is immutable", () => {
  const req = createGenerationRequest({ moods: ["focus"] });
  req.moods = [];
  assert.deepEqual(req.moods, ["focus"], "frozen object should not allow mutation");
});
