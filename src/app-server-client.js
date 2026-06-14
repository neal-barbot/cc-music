const { EventEmitter } = require("events");
const { spawn } = require("child_process");
const readline = require("readline");

function safeJsonParse(line) {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

function extractTurnId(params) {
  return (
    params?.turn?.id ||
    params?.turnId ||
    params?.turn_id ||
    params?.id ||
    null
  );
}

function extractTurnStatus(params) {
  return (
    params?.turn?.status ||
    params?.status ||
    "completed"
  );
}

class AppServerClient extends EventEmitter {
  constructor(codexCommand = "codex") {
    super();
    this.codexCommand = codexCommand;
    this.child = null;
    this.nextId = 1;
    this.pending = new Map();
  }

  async connect() {
    if (this.child) return;
    this.child = spawn(this.codexCommand, ["app-server"], {
      stdio: ["pipe", "pipe", "pipe"],
    });

    this.child.on("close", (code, signal) => {
      this.emit("disconnected", { code, signal });
      this.child = null;
      for (const [, pending] of this.pending) {
        pending.reject(new Error("app-server disconnected"));
      }
      this.pending.clear();
    });

    this.child.stderr.on("data", (chunk) => {
      const text = chunk.toString("utf8").trim();
      if (text) this.emit("stderr", text);
    });

    const rl = readline.createInterface({ input: this.child.stdout });
    rl.on("line", (line) => this.#handleLine(line));
    this.emit("connected");
  }

  async initialize(clientInfo) {
    await this.sendRequest("initialize", {
      clientInfo,
      capabilities: {
        experimentalApi: false,
      },
    });
    this.sendNotification("initialized", {});
  }

  async subscribeToTurnEvents() {
    return;
  }

  async startThread() {
    return this.sendRequest("thread/start", {});
  }

  async resumeThread(threadId) {
    return this.sendRequest("thread/resume", { threadId });
  }

  async disconnect() {
    if (!this.child) return;
    this.child.kill("SIGTERM");
    this.child = null;
  }

  async sendRequest(method, params = {}) {
    const id = this.nextId++;
    const payload = { id, method, params };
    const promise = new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`request timeout: ${method}`));
        }
      }, 15000);
    });
    this.#write(payload);
    return promise;
  }

  sendNotification(method, params = {}) {
    this.#write({ method, params });
  }

  #write(payload) {
    if (!this.child || !this.child.stdin.writable) {
      throw new Error("app-server is not connected");
    }
    this.child.stdin.write(`${JSON.stringify(payload)}\n`);
  }

  #handleLine(line) {
    const message = safeJsonParse(line);
    if (!message) return;

    if (typeof message.id !== "undefined") {
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      if (message.error) {
        pending.reject(
          new Error(message.error.message || "unknown app-server error"),
        );
      } else {
        pending.resolve(message.result);
      }
      return;
    }

    if (!message.method) return;
    const { method, params } = message;
    this.emit("notification", { method, params });

    if (method === "turn/started") {
      const turnId = extractTurnId(params);
      if (turnId) this.emit("turnStarted", { turnId, params });
      return;
    }
    if (method === "turn/completed") {
      const turnId = extractTurnId(params);
      const status = extractTurnStatus(params);
      if (turnId) this.emit("turnCompleted", { turnId, status, params });
    }
  }
}

module.exports = {
  AppServerClient,
};
