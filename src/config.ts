import { type AppConfig } from "./types/index.js";

function requireEnv(key: string): string {
  const value = process.env[key];
  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}

function optionalEnv(key: string, fallback: string): string {
  return process.env[key] ?? fallback;
}

export function loadConfig(): AppConfig {
  return {
    telegram: {
      botToken: requireEnv("TELEGRAM_BOT_TOKEN"),
      operatorChatId: Number(requireEnv("OPERATOR_CHAT_ID")),
    },
    wallet: {
      awalEmail: requireEnv("AWAL_EMAIL"),
    },
    pricing: {
      coingeckoApiKey: optionalEnv("COINGECKO_API_KEY", ""),
      defaultFiatCurrency: optionalEnv("DEFAULT_FIAT_CURRENCY", "COP"),
      commissionRate: Number(optionalEnv("COMMISSION_RATE", "0.001")),
    },
    reputation: {
      baseRpcUrl: optionalEnv("BASE_RPC_URL", "https://mainnet.base.org"),
      agentPrivateKey: optionalEnv("AGENT_PRIVATE_KEY", ""),
      identityRegistryAddress: optionalEnv("IDENTITY_REGISTRY_ADDRESS", ""),
      reputationRegistryAddress: optionalEnv("REPUTATION_REGISTRY_ADDRESS", ""),
      agentId: Number(optionalEnv("AGENT_ID", "0")),
    },
    database: {
      path: optionalEnv("DATABASE_PATH", "./data/p2pai.db"),
    },
    logLevel: optionalEnv("LOG_LEVEL", "info"),
    operatorBankInfo: optionalEnv("OPERATOR_BANK_INFO", ""),
  };
}
