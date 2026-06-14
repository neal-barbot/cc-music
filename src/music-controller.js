const { spawn } = require("child_process");
const path = require("path");
const readline = require("readline");

function safeJsonParse(line) {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

class MusicController {
  constructor() {
    this.child = null;
    this.nextId = 1;
    this.pending = new Map();
  }

  isAlive() {
    return Boolean(this.child && this.child.exitCode === null && !this.child.killed);
  }

  getPid() {
    return this.child?.pid || 0;
  }

  async start() {
    if (this.isAlive()) return;

    const scriptPath = path.resolve(__dirname, "..", "scripts", "audio_player.swift");
    this.child = spawn("swift", [scriptPath], {
      stdio: ["pipe", "pipe", "pipe"],
    });

    this.child.on("error", (error) => {
      console.error(`[music-player] process error: ${error.message}`);
    });

    this.child.on("close", (code, signal) => {
      console.error(`[music-player] process closed code=${code ?? "null"} signal=${signal ?? "null"}`);
      this.child = null;
      for (const [, p] of this.pending) {
        p.reject(new Error("music player process exited"));
      }
      this.pending.clear();
    });

    this.child.stderr.on("data", (chunk) => {
      const text = chunk.toString("utf8").trim();
      if (text) {
        process.stderr.write(`[music-player] ${text}\n`);
      }
    });

    const rl = readline.createInterface({ input: this.child.stdout });
    rl.on("line", (line) => this.#handleLine(line));
  }

  async ensureRunning() {
    if (this.isAlive()) return;
    await this.start();
  }

  async loadTrack(filePath) {
    await this.#request("load", { path: filePath });
  }

  async playLoop(fadeInMs = 0) {
    await this.#request("playLoop", { fadeInMs });
  }

  async pause() {
    await this.#request("pause", {});
  }

  async stop(fadeOutMs = 0) {
    await this.#request("stop", { fadeOutMs });
  }

  async setPlaybackRate(rate, transitionMs) {
    await this.#request("setRate", { rate, transitionMs });
  }

  async setVolume(volume, transitionMs) {
    await this.#request("setVolume", { volume, transitionMs });
  }

  async getPlaybackState() {
    return this.#request("state", {});
  }

  async shutdown() {
    if (!this.child) return;
    this.child.kill("SIGTERM");
    this.child = null;
  }

  async #request(method, params) {
    if (!this.child || !this.child.stdin.writable) {
      throw new Error("music player is not running");
    }
    const id = this.nextId++;
    const payload = { id, method, params };
    const promise = new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`music player timeout: ${method}`));
        }
      }, 10000);
    });
    this.child.stdin.write(`${JSON.stringify(payload)}\n`);
    return promise;
  }

  #handleLine(line) {
    const message = safeJsonParse(line);
    if (!message || typeof message.id === "undefined") return;
    const pending = this.pending.get(message.id);
    if (!pending) return;
    this.pending.delete(message.id);
    if (message.ok === false) {
      pending.reject(new Error(message.error || "unknown music player error"));
      return;
    }
    pending.resolve(message.result);
  }
}

module.exports = {
  MusicController,
};
