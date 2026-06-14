const fs = require("fs");
const { AppServerClient } = require("./app-server-client");
const { MusicController } = require("./music-controller");
const { TurnTimer } = require("./turn-timer");

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class CodexMusicPlugin {
  constructor(config) {
    this.config = config;
    this.music = new MusicController();
    this.timer = new TurnTimer(config);
    this.client = null;
    this.started = false;
    this.shuttingDown = false;
    this.playStarted = false;
    this.reconnectAttempt = 0;
    this.lastDecision = null;
  }

  async start() {
    this.started = true;
    await this.music.start();

    try {
      if (!fs.existsSync(this.config.trackPath)) {
        console.error(`[WARN] Track file not found: ${this.config.trackPath}`);
      } else {
        await this.music.loadTrack(this.config.trackPath);
        console.log(`[MUSIC] loaded: ${this.config.trackPath}`);
        if (this.config.playOnBoot) {
          await this.music.playLoop();
          this.playStarted = true;
          console.log("[MUSIC] loop started on boot");
        }
      }
    } catch (error) {
      console.error(`[WARN] Failed to load track: ${error.message}`);
    }

    while (this.started && !this.shuttingDown) {
      try {
        await this.#connectOnce();
        this.reconnectAttempt = 0;
        await this.#waitUntilDisconnected();
      } catch (error) {
        console.error(`[APP] connection error: ${error.message}`);
      }

      if (!this.started || this.shuttingDown) break;
      this.reconnectAttempt += 1;
      const delay = this.config.reconnectDelayMs;
      console.log(`[APP] reconnecting in ${delay}ms (attempt ${this.reconnectAttempt})`);
      await sleep(delay);
    }
  }

  async stop() {
    this.shuttingDown = true;
    this.started = false;
    if (this.client) {
      await this.client.disconnect();
      this.client = null;
    }
    await this.music.shutdown();
  }

  async #connectOnce() {
    this.client = new AppServerClient(this.config.codexCommand);
    this.client.on("stderr", (msg) => console.error(`[app-server] ${msg}`));
    this.client.on("turnStarted", (evt) => this.#handleTurnStarted(evt.turnId));
    this.client.on("turnCompleted", (evt) =>
      this.#handleTurnCompleted(evt.turnId, evt.status),
    );

    await this.client.connect();
    await this.client.initialize({
      name: "codex_music_plugin",
      title: "Codex Music Plugin",
      version: "1.0.0",
    });
    await this.client.subscribeToTurnEvents();
    if (this.config.threadId) {
      try {
        await this.client.resumeThread(this.config.threadId);
        console.log(`[APP] resumed thread: ${this.config.threadId}`);
      } catch (error) {
        console.error(
          `[WARN] failed to resume thread ${this.config.threadId}: ${error.message}`,
        );
      }
    } else if (this.config.autoStartThread) {
      try {
        const result = await this.client.startThread();
        const startedId = result?.thread?.id || result?.id || "unknown";
        console.log(`[APP] started thread: ${startedId}`);
      } catch (error) {
        console.error(`[WARN] failed to start thread: ${error.message}`);
      }
    }
    console.log("[APP] connected and initialized");
  }

  async #waitUntilDisconnected() {
    if (!this.client) return;
    await new Promise((resolve) => {
      this.client.once("disconnected", resolve);
    });
  }

  #handleTurnStarted(turnId) {
    this.timer.onTurnStarted(turnId);
    if (this.config.autoPlayOnFirstTurn && !this.playStarted) {
      this.playStarted = true;
      this.music
        .playLoop()
        .then(() => {
          console.log("[MUSIC] loop started");
        })
        .catch((error) => {
          console.error(`[WARN] Failed to start playback: ${error.message}`);
        });
    }
    console.log(`[TURN] started: ${turnId}`);
  }

  #handleTurnCompleted(turnId, status) {
    const decision = this.timer.onTurnCompleted(turnId, status);
    if (!decision) {
      console.warn(`[TURN] completed for unknown turnId: ${turnId}`);
      return;
    }

    this.lastDecision = decision;
    this.music
      .setPlaybackRate(decision.playbackRate, this.config.transitionMs)
      .then(async () => {
        const state = await this.music.getPlaybackState().catch(() => null);
        const playbackState = state
          ? `playing=${state.playing} paused=${state.paused} rate=${Number(state.rate).toFixed(2)}`
          : "state-unavailable";
        console.log(
          `[TURN] completed: ${decision.turnId} status=${decision.status} durationMs=${decision.durationMs} bucket=${decision.bucket} rate=${decision.playbackRate.toFixed(
            2,
          )} ${playbackState}`,
        );
      })
      .catch((error) => {
        console.error(`[WARN] Failed to set playback rate: ${error.message}`);
      });
  }
}

module.exports = {
  CodexMusicPlugin,
};
