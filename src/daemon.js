const fs = require("fs");
const net = require("net");
const path = require("path");
const { loadConfig } = require("./config");
const { MusicController } = require("./music-controller");
const { OutputSessionController } = require("./output-session-controller");
const { createDebugLogger } = require("./debug-log");
const { Jukebox } = require("./jukebox");
const { NullProvider } = require("./music-provider");
const { createTrack, createLibrary } = require("./track-library");
const { writeStatusFile } = require("./status-writer");

const EXT_TO_LANG = {
  ".js": "javascript", ".ts": "typescript", ".tsx": "typescript", ".jsx": "javascript",
  ".py": "python", ".rs": "rust", ".go": "go", ".java": "java",
  ".rb": "ruby", ".swift": "swift", ".kt": "kotlin", ".cpp": "cpp",
  ".c": "c", ".cs": "csharp",
};

function ensureParentDir(filePath) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
}

function detectLanguage(cwd) {
  try {
    const files = fs.readdirSync(cwd);
    const counts = {};
    for (const f of files) {
      const ext = path.extname(f).toLowerCase();
      if (EXT_TO_LANG[ext]) counts[ext] = (counts[ext] || 0) + 1;
    }
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
    return top ? EXT_TO_LANG[top[0]] : null;
  } catch {
    return null;
  }
}

class MusicDaemon {
  constructor(config) {
    this.config = config;
    this.music = new MusicController();
    this.trackLoaded = false;
    this.debug = createDebugLogger({
      enabled: config.debug.enabled,
      logPath: config.debug.logPath,
      scope: "daemon",
    });
    this.session = new OutputSessionController(config, this.music, {
      ensurePlayerReady: async () => this.#ensureMusicReady(),
      debug: this.debug,
    });
    this.library = this.#loadLibrary();
    this.provider = new NullProvider();
    this.jukebox = new Jukebox(config, this.library, this.provider, this.session, {
      debug: this.debug,
    });
    this.server = null;
  }

  async start() {
    await this.#ensureMusicReady();
    await this.#listenSocket();
  }

  async stop() {
    if (this.server) {
      await new Promise((resolve) => this.server.close(resolve));
      this.server = null;
    }
    await this.session.shutdown().catch(() => {});
    await this.music.shutdown();
    try {
      if (fs.existsSync(this.config.socketPath)) fs.unlinkSync(this.config.socketPath);
    } catch {}
  }

  #loadLibrary() {
    const libraryDir = this.config.library?.dir;
    const indexPath = libraryDir ? path.join(libraryDir, "library.json") : null;

    if (indexPath) {
      try {
        if (fs.existsSync(indexPath)) {
          const raw = JSON.parse(fs.readFileSync(indexPath, "utf8"));
          const tracks = raw.map((t) =>
            createTrack({
              ...t,
              path: path.isAbsolute(t.path) ? t.path : path.join(libraryDir, t.path),
            }),
          );
          if (tracks.length > 0) {
            console.log(`[LIBRARY] loaded ${tracks.length} track(s) from ${indexPath}`);
            return createLibrary(tracks);
          }
        }
      } catch (err) {
        console.error(`[LIBRARY] failed to load library index: ${err.message}`);
      }
    }

    // Fallback: single-track library from config
    const fallback = createTrack({
      id: "default",
      path: this.config.trackPath,
      title: path.basename(this.config.trackPath, path.extname(this.config.trackPath)),
      moods: ["focus"],
      languages: [],
    });
    return createLibrary([fallback]);
  }

  #buildContext() {
    return {
      language: detectLanguage(process.cwd()),
      hour: new Date().getHours(),
      mood: this.config.mood || null,
      recentTrackIds: this.jukebox.getState().recentTrackIds,
    };
  }

  async #ensureMusicReady() {
    const wasAlive = this.music.isAlive();
    await this.music.ensureRunning();

    if (!wasAlive) {
      this.trackLoaded = false;
      this.debug.info("player-restarted", { pid: this.music.getPid() });
      console.log(`[MUSIC] player active pid=${this.music.getPid()}`);
    }

    if (!this.trackLoaded) {
      await this.music.loadTrack(this.config.trackPath);
      this.trackLoaded = true;
      this.debug.info("track-loaded", { trackPath: this.config.trackPath });
      console.log(`[MUSIC] loaded: ${this.config.trackPath}`);
    }
  }

  async #listenSocket() {
    ensureParentDir(this.config.socketPath);
    try {
      if (fs.existsSync(this.config.socketPath)) fs.unlinkSync(this.config.socketPath);
    } catch {}

    this.server = net.createServer((socket) => {
      socket.setEncoding("utf8");
      let buffer = "";
      socket.on("data", (chunk) => {
        buffer += chunk;
        while (buffer.includes("\n")) {
          const idx = buffer.indexOf("\n");
          const line = buffer.slice(0, idx).trim();
          buffer = buffer.slice(idx + 1);
          if (!line) continue;
          this.#handleEventLine(line);
        }
      });
    });

    await new Promise((resolve, reject) => {
      this.server.once("error", reject);
      this.server.listen(this.config.socketPath, () => {
        this.server.off("error", reject);
        resolve();
      });
    });
    console.log(`[DAEMON] listening: ${this.config.socketPath}`);
    this.debug.info("socket-listening", { socketPath: this.config.socketPath });
  }

  #handleEventLine(line) {
    let event = null;
    try {
      event = JSON.parse(line);
    } catch {
      console.error("[WARN] invalid event json");
      this.debug.warn("invalid-event-json", { linePreview: line.slice(0, 160) });
      return;
    }

    if (!["activity-start", "activity-progress", "activity-stop"].includes(event?.type)) {
      this.debug.info("event-ignored", { type: event?.type || "" });
      return;
    }

    this.debug.info("event-received", {
      type: event.type,
      turnId: event.turnId,
      outputUnits: event.outputUnits,
      ts: event.ts,
    });

    const context = this.#buildContext();

    this.jukebox
      .handleEvent(event, context)
      .then(() => {
        const state = this.session.getState();
        const jukeboxState = this.jukebox.getState();
        this.debug.info("event-applied", {
          type: event.type,
          active: state.active,
          studioState: state.studioState,
          energy: state.energy,
          rate: state.rate,
          volume: state.volume,
          throughput: state.smoothedThroughput,
          sampleCount: state.sampleCount,
          track: jukeboxState.currentTrack?.title,
        });
        console.log(
          `[EVENT] ${event.type} active=${state.active} studio=${state.studioState || "legacy"} energy=${Number(state.energy || 0).toFixed(2)} rate=${Number(state.rate).toFixed(2)} volume=${Number(state.volume || 0).toFixed(2)} throughput=${Number(state.smoothedThroughput).toFixed(2)} track=${jukeboxState.currentTrack?.title || "-"}`,
        );
        try {
          writeStatusFile(this.config.statusFilePath, {
            active: state.active,
            studioState: state.studioState || null,
            energy: state.energy || 0,
            rate: state.rate || 1,
            volume: state.volume || 0,
            track: jukeboxState.currentTrack?.title || null,
            updatedAt: Date.now(),
          });
        } catch {}
      })
      .catch((error) => {
        this.debug.error("event-apply-failed", {
          type: event.type,
          message: error.message,
        });
        console.error(`[WARN] failed to apply activity event: ${error.message}`);
      });
  }
}

async function main() {
  const config = loadConfig();
  const daemon = new MusicDaemon(config);
  const shutdown = async () => {
    await daemon.stop();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
  await daemon.start();
}

main().catch((error) => {
  console.error(`[FATAL] ${error.stack || error.message}`);
  process.exit(1);
});
