const {
  STUDIO_STATES,
  createStudioState,
  mapThroughputToEnergy,
  smoothEnergy,
  decayEnergy,
  mapEnergyToAudio,
} = require("./studio-mode");

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function mapThroughputToRate(throughput, config) {
  const base = Number(config.baseRate);
  const max = Number(config.maxRate);
  const minTp = Number(config.minUnitsPerSec);
  const maxTp = Number(config.maxUnitsPerSec);

  if (!Number.isFinite(base) || !Number.isFinite(max)) return 1.0;
  if (max <= base) return base;
  if (!Number.isFinite(minTp) || !Number.isFinite(maxTp) || maxTp <= minTp) {
    return base;
  }

  const normalized = clamp((throughput - minTp) / (maxTp - minTp), 0, 1);
  return base + (max - base) * normalized;
}

class OutputSessionController {
  constructor(config, music, deps = {}) {
    this.config = config;
    this.music = music;
    this.now = deps.now || (() => Date.now());
    this.ensurePlayerReady = deps.ensurePlayerReady || (async () => {});
    this.setTimeoutFn = deps.setTimeoutFn || setTimeout;
    this.clearTimeoutFn = deps.clearTimeoutFn || clearTimeout;
    this.debug = deps.debug || null;

    this.active = false;
    this.currentTrack = null;
    this.trackSwitchInFlight = false;
    this.currentRate = config.output.baseRate;
    this.currentVolume = 0;
    this.samples = [];
    this.smoothedThroughput = 0;
    this.rateInFlight = null;
    this.volumeInFlight = null;
    this.pendingAudio = null;
    this.audioDrainPromise = null;
    this.lifecycleId = 0;
    this.idleTimer = null;
    this.cooldownTimer = null;
    this.studio = createStudioState();
  }

  getState() {
    return {
      active: this.active,
      currentTrack: this.currentTrack,
      rate: this.currentRate,
      volume: this.currentVolume,
      smoothedThroughput: this.smoothedThroughput,
      sampleCount: this.samples.length,
      hasIdleTimer: Boolean(this.idleTimer),
      hasCooldownTimer: Boolean(this.cooldownTimer),
      studioState: this.studio.state,
      energy: this.studio.energy,
    };
  }

  async setTrack(track) {
    if (!track || !track.path) return;
    if (this.trackSwitchInFlight) return;

    this.trackSwitchInFlight = true;
    try {
      const wasActive = this.active;
      const cfg = this.#isStudioMode() ? this.config.studio : this.config.output;
      const crossFadeMs = wasActive ? Math.round((cfg.fadeOutMs || 900) / 3) : 0;

      if (wasActive) {
        await this.music.stop(crossFadeMs);
      }

      await this.ensurePlayerReady();
      await this.music.loadTrack(track.path);
      this.currentTrack = track;

      if (wasActive && this.active) {
        const fadeInMs = Math.round((cfg.fadeInMs || 900) / 3);
        await this.music.playLoop(fadeInMs);
        await this.music.setPlaybackRate(this.currentRate, cfg.transitionMs || 0);
        if (this.music.setVolume) {
          await this.music.setVolume(this.currentVolume, cfg.transitionMs || 0);
        }
      }
    } finally {
      this.trackSwitchInFlight = false;
    }
  }

  async handleEvent(event) {
    if (!event || typeof event.type !== "string") return;

    if (this.#isStudioMode()) {
      await this.#handleStudioEvent(event);
      return;
    }

    await this.#handleLegacyEvent(event);
  }

  async shutdown() {
    await this.#stop();
  }

  #isStudioMode() {
    return (this.config.preset || "studio") === "studio" && this.config.studio;
  }

  async #handleLegacyEvent(event) {
    if (event.type === "activity-start") {
      await this.#startLegacy();
      return;
    }

    if (event.type === "activity-progress") {
      if (!this.active) await this.#startLegacy();
      await this.#applyLegacyProgress(event);
      return;
    }

    if (event.type === "activity-stop") {
      await this.#stop();
    }
  }

  async #handleStudioEvent(event) {
    if (event.type === "activity-start") {
      await this.#startStudio(event);
      return;
    }

    if (event.type === "activity-progress") {
      if (!this.active) await this.#startStudio(event);
      if (!this.active) return;
      await this.#applyStudioProgress(event);
      return;
    }

    if (event.type === "activity-stop") {
      await this.#stop();
    }
  }

  async #startLegacy() {
    if (this.active) return;
    const lifecycleId = ++this.lifecycleId;
    await this.ensurePlayerReady();
    if (!this.#isCurrentLifecycle(lifecycleId)) return;

    this.active = true;
    this.samples = [];
    this.smoothedThroughput = 0;
    this.currentRate = this.config.output.baseRate;

    await this.music.playLoop(this.config.output.fadeInMs);
    if (!this.#isActiveLifecycle(lifecycleId)) return;
    await this.#applyRate(this.currentRate, 0, lifecycleId);
    if (!this.#isActiveLifecycle(lifecycleId)) return;
    this.#scheduleIdleStop(this.config.output.idleStopMs, lifecycleId);
  }

  async #applyLegacyProgress(event) {
    this.#scheduleIdleStop(this.config.output.idleStopMs);
    this.#recordProgressSample(event);

    const nextRate = mapThroughputToRate(this.smoothedThroughput, this.config.output);
    if (Math.abs(nextRate - this.currentRate) < this.config.output.minRateDelta) return;
    await this.#applyRate(nextRate, this.config.transitionMs);
  }

  async #startStudio(event) {
    if (this.active) return;
    const lifecycleId = ++this.lifecycleId;
    await this.ensurePlayerReady();
    if (!this.#isCurrentLifecycle(lifecycleId)) return;

    const cfg = this.config.studio;
    const energy = Number(cfg.engagedEnergy);
    const audio = mapEnergyToAudio(energy, cfg);
    const ts = this.#eventTs(event);

    this.active = true;
    this.samples = [];
    this.smoothedThroughput = 0;
    this.studio = createStudioState({
      state: STUDIO_STATES.ENGAGED,
      energy,
      rate: audio.rate,
      volume: audio.volume,
      lastProgressAtMs: ts,
    });
    this.currentRate = audio.rate;
    this.currentVolume = audio.volume;

    await this.#applyVolume(audio.volume, 0, lifecycleId);
    if (!this.#isActiveLifecycle(lifecycleId)) return;
    await this.music.playLoop(cfg.fadeInMs);
    if (!this.#isActiveLifecycle(lifecycleId)) return;
    await this.#applyRate(audio.rate, 0, lifecycleId);
    if (!this.#isActiveLifecycle(lifecycleId)) return;
    this.#scheduleCooldown(lifecycleId);
    this.#scheduleIdleStop(cfg.idleStopMs, lifecycleId);
    this.#logStudioState("studio-start");
  }

  async #applyStudioProgress(event) {
    const lifecycleId = ++this.lifecycleId;
    const cfg = this.config.studio;
    const ts = this.#recordProgressSample(event);
    const targetEnergy = mapThroughputToEnergy(this.smoothedThroughput, cfg);
    const nextEnergy = smoothEnergy(this.studio.energy, targetEnergy, cfg);

    this.studio.state = STUDIO_STATES.WORKING;
    this.studio.energy = nextEnergy;
    this.studio.lastProgressAtMs = ts;

    const audio = mapEnergyToAudio(nextEnergy, cfg);
    const audioPromise = this.#applyAudioIfChanged(audio, cfg.transitionMs, lifecycleId);
    this.#scheduleCooldown(lifecycleId);
    this.#scheduleIdleStop(cfg.idleStopMs, lifecycleId);
    this.#logStudioState("studio-progress");
    await audioPromise;
  }

  async #enterCooldown(lifecycleId) {
    if (!this.#isActiveLifecycle(lifecycleId) || !this.#isStudioMode()) return;

    const cfg = this.config.studio;
    const elapsedMs = Math.max(0, this.now() - this.studio.lastProgressAtMs);
    const nextEnergy = decayEnergy(this.studio.energy, elapsedMs, cfg);

    this.studio.state = STUDIO_STATES.COOLDOWN;
    this.studio.energy = nextEnergy;

    const audio = mapEnergyToAudio(nextEnergy, cfg);
    await this.#applyAudioIfChanged(audio, cfg.transitionMs, lifecycleId);
    if (!this.#isActiveLifecycle(lifecycleId)) return;
    this.#logStudioState("studio-cooldown");
  }

  #recordProgressSample(event) {
    const ts = this.#eventTs(event);
    const units = Number.isFinite(Number(event.outputUnits))
      ? Math.max(0, Number(event.outputUnits))
      : 1;

    this.samples.push({ ts, units });
    const cutoff = ts - this.config.output.windowMs;
    this.samples = this.samples.filter((s) => s.ts >= cutoff);

    const throughput = this.#estimateThroughput();
    this.smoothedThroughput = this.#smoothThroughput(throughput);
    return ts;
  }

  #eventTs(event) {
    return Number.isFinite(Number(event?.ts)) ? Number(event.ts) : this.now();
  }

  #estimateThroughput() {
    if (this.samples.length === 0) return 0;
    if (this.samples.length === 1) {
      const seconds = Math.max(0.2, this.config.output.windowMs / 1000);
      return this.samples[0].units / seconds;
    }

    const firstTs = this.samples[0].ts;
    const lastTs = this.samples[this.samples.length - 1].ts;
    const seconds = Math.max(0.2, (lastTs - firstTs) / 1000);
    const totalUnits = this.samples.reduce((sum, s) => sum + s.units, 0);
    return totalUnits / seconds;
  }

  #smoothThroughput(current) {
    const alpha = this.config.output.smoothingAlpha;
    if (!Number.isFinite(this.smoothedThroughput) || this.smoothedThroughput <= 0) {
      return current;
    }
    return alpha * current + (1 - alpha) * this.smoothedThroughput;
  }

  async #stop() {
    const lifecycleId = ++this.lifecycleId;
    this.pendingAudio = null;
    this.#clearIdleStop();
    this.#clearCooldown();

    if (!this.active) return;

    const isStudioMode = this.#isStudioMode();
    const fadeOutMs = isStudioMode
      ? this.config.studio.fadeOutMs
      : this.config.output.fadeOutMs;

    this.active = false;
    this.samples = [];
    this.smoothedThroughput = 0;
    this.currentRate = isStudioMode ? this.config.studio.baseRate : this.config.output.baseRate;
    this.currentVolume = 0;

    if (isStudioMode) {
      this.studio = createStudioState({ state: STUDIO_STATES.RESOLVING });
      this.#logStudioState("studio-resolving");
    }

    await this.music.stop(fadeOutMs);
    if (!this.#isCurrentLifecycle(lifecycleId)) return;

    if (isStudioMode) {
      this.studio = createStudioState();
      this.#logStudioState("studio-stop");
    }
  }

  async #applyAudioIfChanged(audio, transitionMs, lifecycleId) {
    if (!this.#isActiveLifecycle(lifecycleId)) return;
    const reference = this.pendingAudio?.audio || {
      rate: this.currentRate,
      volume: this.currentVolume,
    };
    if (!this.#audioChanged(audio, reference)) return;

    this.pendingAudio = { audio, transitionMs, lifecycleId };
    if (!this.audioDrainPromise) {
      this.audioDrainPromise = this.#drainPendingAudio();
    }
    await this.audioDrainPromise;
  }

  async #drainPendingAudio() {
    try {
      while (this.pendingAudio) {
        const pending = this.pendingAudio;
        this.pendingAudio = null;

        if (!this.#isActiveLifecycle(pending.lifecycleId)) continue;

        await this.#applyRate(pending.audio.rate, pending.transitionMs, pending.lifecycleId);
        if (!this.#isActiveLifecycle(pending.lifecycleId)) continue;

        await this.#applyVolume(pending.audio.volume, pending.transitionMs, pending.lifecycleId);
        if (!this.#isActiveLifecycle(pending.lifecycleId)) continue;

        this.studio.rate = this.currentRate;
        this.studio.volume = this.currentVolume;
      }
    } finally {
      this.audioDrainPromise = null;
    }
  }

  #audioChanged(audio, reference) {
    const minDelta = Number(this.config.studio.minEnergyDelta);
    const threshold = Number.isFinite(minDelta) ? minDelta : 0;
    const delta = Math.max(
      Math.abs(audio.rate - reference.rate),
      Math.abs(audio.volume - reference.volume),
    );
    return delta >= threshold;
  }

  async #applyRate(rate, transitionMs, lifecycleId = null) {
    while (this.rateInFlight) await this.rateInFlight;

    const operation = (async () => {
      if (lifecycleId !== null && !this.#isActiveLifecycle(lifecycleId)) return;
      await this.ensurePlayerReady();
      if (lifecycleId !== null && !this.#isActiveLifecycle(lifecycleId)) return;
      this.currentRate = rate;
      await this.music.setPlaybackRate(rate, transitionMs);
    })();

    this.rateInFlight = operation;
    try {
      await operation;
    } finally {
      if (this.rateInFlight === operation) this.rateInFlight = null;
    }
  }

  async #applyVolume(volume, transitionMs, lifecycleId = null) {
    if (!this.music.setVolume) return;
    while (this.volumeInFlight) await this.volumeInFlight;

    const operation = (async () => {
      if (lifecycleId !== null && !this.#isActiveLifecycle(lifecycleId)) return;
      await this.ensurePlayerReady();
      if (lifecycleId !== null && !this.#isActiveLifecycle(lifecycleId)) return;
      this.currentVolume = volume;
      await this.music.setVolume(volume, transitionMs);
    })();

    this.volumeInFlight = operation;
    try {
      await operation;
    } finally {
      if (this.volumeInFlight === operation) this.volumeInFlight = null;
    }
  }

  #scheduleCooldown(lifecycleId = this.lifecycleId) {
    this.#clearCooldown();
    const cooldownMs = Number(this.config.studio.cooldownMs);
    if (!Number.isFinite(cooldownMs) || cooldownMs <= 0) return;
    let handle = null;
    handle = this.setTimeoutFn(() => {
      if (!this.#isActiveLifecycle(lifecycleId)) return;
      if (this.cooldownTimer === handle) this.cooldownTimer = null;
      void this.#enterCooldown(lifecycleId);
    }, cooldownMs);
    this.cooldownTimer = handle;
  }

  #clearCooldown() {
    if (!this.cooldownTimer) return;
    this.clearTimeoutFn(this.cooldownTimer);
    this.cooldownTimer = null;
  }

  #scheduleIdleStop(idleStopMs, lifecycleId = this.lifecycleId) {
    const ms = Number(idleStopMs);
    if (!Number.isFinite(ms) || ms <= 0) return;
    this.#clearIdleStop();
    let handle = null;
    handle = this.setTimeoutFn(() => {
      if (!this.#isActiveLifecycle(lifecycleId)) return;
      if (this.idleTimer === handle) this.idleTimer = null;
      void this.#stop();
    }, ms);
    this.idleTimer = handle;
  }

  #clearIdleStop() {
    if (!this.idleTimer) return;
    this.clearTimeoutFn(this.idleTimer);
    this.idleTimer = null;
  }

  #isCurrentLifecycle(lifecycleId) {
    return lifecycleId === this.lifecycleId;
  }

  #isActiveLifecycle(lifecycleId) {
    return this.active && this.#isCurrentLifecycle(lifecycleId);
  }

  #logStudioState(message) {
    if (!this.debug || typeof this.debug.info !== "function") return;
    this.debug.info(message, {
      state: this.studio.state,
      energy: this.studio.energy,
      rate: this.currentRate,
      volume: this.currentVolume,
      throughput: this.smoothedThroughput,
      sampleCount: this.samples.length,
    });
  }
}

module.exports = {
  OutputSessionController,
  mapThroughputToRate,
};
