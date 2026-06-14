class TurnTimer {
  constructor(config) {
    this.thresholdsMs = config.thresholdsMs;
    this.playbackRates = config.playbackRates;
    this.startTimes = new Map();
  }

  onTurnStarted(turnId, ts = Date.now()) {
    this.startTimes.set(turnId, ts);
  }

  onTurnCompleted(turnId, status, ts = Date.now()) {
    const startedAt = this.startTimes.get(turnId);
    if (startedAt === undefined) {
      return null;
    }
    this.startTimes.delete(turnId);

    const durationMs = Math.max(0, ts - startedAt);
    const bucket = this.bucketFor(durationMs);
    return {
      turnId,
      durationMs,
      bucket,
      playbackRate: this.playbackRates[bucket],
      status,
    };
  }

  bucketFor(durationMs) {
    if (durationMs < this.thresholdsMs.fastMax) return "fast";
    if (durationMs <= this.thresholdsMs.mediumMax) return "medium";
    return "slow";
  }
}

module.exports = {
  TurnTimer,
};
