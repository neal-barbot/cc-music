const { loadConfig } = require("./config");
const { CodexMusicPlugin } = require("./plugin");

async function main() {
  const config = loadConfig();
  const plugin = new CodexMusicPlugin(config);

  const shutdown = async (signal) => {
    console.log(`[APP] received ${signal}, shutting down`);
    await plugin.stop();
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  console.log("[APP] codex music plugin starting");
  await plugin.start();
}

main().catch((error) => {
  console.error(`[FATAL] ${error.stack || error.message}`);
  process.exit(1);
});
