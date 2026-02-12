import "dotenv/config";
import { loadConfig } from "./config.js";
import { initializeDb, closeDb } from "./db/index.js";
import { createBot } from "./bot/index.js";
import { ReputationService } from "./services/reputation.js";

async function main() {
  console.log("🚀 Starting P2P Trading Agent...");

  // Load configuration
  const config = loadConfig();
  console.log(
    `📋 Config: ${config.pricing.defaultFiatCurrency}, ${(config.pricing.commissionRate * 100).toFixed(1)}% commission`,
  );

  // Initialize database
  const database = initializeDb(config.database.path);
  console.log(`💾 Database initialized: ${config.database.path}`);

  // Initialize reputation service (optional - may not be configured)
  const reputation = new ReputationService({
    rpcUrl: config.reputation.baseRpcUrl,
    privateKey: config.reputation.agentPrivateKey,
    identityRegistryAddress: config.reputation.identityRegistryAddress,
    reputationRegistryAddress: config.reputation.reputationRegistryAddress,
    agentId: config.reputation.agentId,
  });

  if (reputation.configured) {
    console.log("⭐ ERC-8004 Reputation: configured");
  } else {
    console.log(
      "⭐ ERC-8004 Reputation: not configured (set env vars to enable)",
    );
  }

  // Create and start bot
  const bot = createBot(config, database);

  // Graceful shutdown
  const shutdown = async () => {
    console.log("\n🛑 Shutting down...");
    bot.stop();
    closeDb();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  // Start polling
  console.log("🤖 Bot starting...");
  await bot.start({
    onStart: (botInfo) => {
      console.log(`✅ Bot @${botInfo.username} is running!`);
      console.log(`📱 Open: https://t.me/${botInfo.username}`);
    },
  });
}

main().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});
