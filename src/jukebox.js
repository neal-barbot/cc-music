const { pickTrack, addTrackToLibrary } = require("./track-library");
const { createGenerationRequest } = require("./music-provider");

class Jukebox {
  constructor(config, library, provider, controller, deps = {}) {
    this.config = config;
    this.library = library;
    this.provider = provider;
    this.controller = controller;
    this.now = deps.now || (() => Date.now());
    this.debug = deps.debug || null;

    this.currentTrack = null;
    this.trackStartedAt = null;
    this.recentTrackIds = [];
    this.generationInFlight = false;
  }

  async handleEvent(event, context = {}) {
    if (!event || typeof event.type !== "string") return;
    if (event.type === "activity-start") return this.onActivityStart(context);
    if (event.type === "activity-progress") return this.onActivityProgress(event, context);
    if (event.type === "activity-stop") return this.onActivityStop();
  }

  async onActivityStart(context = {}) {
    const track = this.#pickBestTrack(context);
    if (track) {
      await this.#playTrack(track);
    }
    await this.controller.handleEvent({ type: "activity-start", ts: this.now() });
    this.#log("jukebox-start", { trackId: track?.id, title: track?.title });
  }

  async onActivityProgress(event, context = {}) {
    await this.controller.handleEvent(event);
    await this.#maybeSwitch(context);
  }

  async onActivityStop() {
    await this.controller.handleEvent({ type: "activity-stop", ts: this.now() });
    this.#log("jukebox-stop", { trackId: this.currentTrack?.id });
  }

  getState() {
    return {
      currentTrack: this.currentTrack,
      trackStartedAt: this.trackStartedAt,
      recentTrackIds: [...this.recentTrackIds],
    };
  }

  #pickBestTrack(context) {
    const weights = this.#weights();
    const ctx = { ...context, recentTrackIds: this.recentTrackIds };
    return pickTrack(this.library, ctx, weights);
  }

  async #playTrack(track) {
    await this.controller.setTrack(track);
    this.currentTrack = track;
    this.trackStartedAt = this.now();
    this.#addToRecent(track.id);
    this.#log("jukebox-track", { id: track.id, title: track.title });
  }

  async #maybeSwitch(context) {
    if (!this.#shouldSwitch()) return;
    const next = this.#pickBestTrack(context);
    if (!next || next.id === this.currentTrack?.id) {
      this.#maybeRequestGeneration(context);
      return;
    }
    this.#log("jukebox-switch", { from: this.currentTrack?.id, to: next.id });
    await this.#playTrack(next);
  }

  #shouldSwitch() {
    if (this.trackStartedAt === null) return false;
    const elapsed = this.now() - this.trackStartedAt;
    const minMs = this.config.jukebox?.minTrackPlayMs ?? 300000;
    if (elapsed < minMs) return false;

    const state = this.controller.getState();
    const threshold = this.config.jukebox?.switchEnergyThreshold ?? 0.35;
    return state.studioState === "cooldown" || state.energy < threshold;
  }

  #maybeRequestGeneration(context) {
    if (!this.provider?.isAvailable()) return;
    if (this.generationInFlight) return;

    this.generationInFlight = true;
    const req = createGenerationRequest({
      moods: context.mood ? [context.mood] : ["focus"],
      languages: context.language ? [context.language] : [],
      bpm: 85,
    });

    this.#log("jukebox-generate", { moods: req.moods, languages: req.languages });

    this.provider
      .generate(req)
      .then((track) => {
        if (track) {
          this.library = addTrackToLibrary(this.library, track);
          this.#log("jukebox-generated", { id: track.id, title: track.title });
        }
      })
      .catch((err) => {
        this.#log("jukebox-generate-error", { error: err?.message });
      })
      .finally(() => {
        this.generationInFlight = false;
      });
  }

  #addToRecent(trackId) {
    const max = this.config.jukebox?.maxRecentTracks ?? 3;
    this.recentTrackIds = [
      trackId,
      ...this.recentTrackIds.filter((id) => id !== trackId),
    ].slice(0, max);
  }

  #weights() {
    const j = this.config.jukebox || {};
    return {
      langWeight: j.langWeight ?? 0.5,
      timeWeight: j.timeWeight ?? 0.3,
      moodWeight: j.moodWeight ?? 0.2,
    };
  }

  #log(event, data = {}) {
    if (!this.debug?.info) return;
    this.debug.info(event, data);
  }
}

module.exports = { Jukebox };
