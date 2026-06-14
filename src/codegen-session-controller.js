function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function computeRateFromElapsed(elapsedMs, baseRate, maxRate, rampMs) {
  const elapsed = Math.max(0, Number(elapsedMs) || 0);
  const base = Number(baseRate);
  const max = Number(maxRate);
  const ramp = Number(rampMs);

  if (!Number.isFinite(base) || !Number.isFinite(max)) {
    return 1.0;
  }
  if (max <= base) return base;
  if (!Number.isFinite(ramp) || ramp <= 0) return max;

  const progress = clamp(elapsed / ramp, 0, 1);
  return clamp(base + (max - base) * progress, base, max);
}

class CodegenSessionController {
  constructor(config, music, deps = {}) {
    this.config = config;
    this.music = music;
    this.now = deps.now || (() => Date.now());
    this.setIntervalFn = deps.setIntervalFn || setInterval;
    this.clearIntervalFn = deps.clearIntervalFn || clearInterval;

    this.coding = false;
    this.startedAtMs = 0;
    this.lastRate = config.codegen.baseRate;
    this.rateInFlight = false;
    this.tickHandle = null;
  }

  getState() {
    return {
      coding: this.coding,
      startedAtMs: this.startedAtMs,
      lastRate: this.lastRate,
      hasTicker: Boolean(this.tickHandle),
    };
  }

  async handleEvent(event) {
    if (!event || typeof event.type !== "string") return;
    if (event.type === "codegen-start" || event.type === "codegen-progress") {
      await this.#ensureCoding(event.ts);
      return;
    }
    if (event.type === "codegen-stop") {
      await this.#stopCoding();
    }
  }

  async shutdown() {
    await this.#stopCoding();
  }

  async tick(nowMs = this.now()) {
    if (!this.coding) return;
    if (this.rateInFlight) return;

    const elapsedMs = Math.max(0, nowMs - this.startedAtMs);
    const nextRate = computeRateFromElapsed(
      elapsedMs,
      this.config.codegen.baseRate,
      this.config.codegen.maxRate,
      this.config.codegen.rampMs,
    );

    if (nextRate <= this.lastRate + 0.001) return;
    this.lastRate = nextRate;

    this.rateInFlight = true;
    try {
      await this.music.setPlaybackRate(nextRate, this.config.transitionMs);
    } finally {
      this.rateInFlight = false;
    }
  }

  async #ensureCoding(ts) {
    if (this.coding) return;

    this.coding = true;
    this.startedAtMs = Number.isFinite(Number(ts)) ? Number(ts) : this.now();
    this.lastRate = this.config.codegen.baseRate;

    await this.music.playLoop();
    await this.music.setPlaybackRate(this.lastRate, 0);

    if (this.tickHandle) {
      this.clearIntervalFn(this.tickHandle);
      this.tickHandle = null;
    }
    this.tickHandle = this.setIntervalFn(() => {
      void this.tick();
    }, this.config.codegen.tickMs);
  }

  async #stopCoding() {
    if (!this.coding && !this.tickHandle) return;

    this.coding = false;
    this.startedAtMs = 0;
    this.lastRate = this.config.codegen.baseRate;

    if (this.tickHandle) {
      this.clearIntervalFn(this.tickHandle);
      this.tickHandle = null;
    }

    await this.music.stop();
  }
}

module.exports = {
  CodegenSessionController,
  computeRateFromElapsed,
};
