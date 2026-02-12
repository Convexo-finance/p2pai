import { Bot } from "grammy";
import type Database from "better-sqlite3";
import type { AppConfig } from "../types/index.js";
import { handleStart, handleHelp } from "./handlers/start.js";
import { createPriceHandler } from "./handlers/price.js";
import {
  createBuyHandler,
  createSellHandler,
  createOrderTextHandler,
  createOrdersListHandler,
  createOrderStatusHandler,
} from "./handlers/order.js";
import { createCallbackHandler } from "./handlers/callbacks.js";

/**
 * Create and configure the Telegram bot.
 */
export function createBot(
  config: AppConfig,
  database: Database.Database,
): Bot {
  const bot = new Bot(config.telegram.botToken);

  // ── Error handler ─────────────────────────────────
  bot.catch((err) => {
    console.error("Bot error:", err.error);
  });

  // ── Commands ──────────────────────────────────────
  bot.command("start", handleStart);
  bot.command("help", handleHelp);
  bot.command("price", createPriceHandler(config));
  bot.command("buy", createBuyHandler(config));
  bot.command("sell", createSellHandler(config));
  bot.command("orders", createOrdersListHandler(database));
  bot.command("status", createOrderStatusHandler(database));

  bot.command("wallet", async (ctx) => {
    const text = ctx.message?.text ?? "";
    const match = text.match(/\/wallet\s+(0x[a-fA-F0-9]{40})/);
    if (!match) {
      await ctx.reply("Usage: /wallet 0x...\nSet your Base wallet address for receiving USDC.");
      return;
    }
    const { updateUserWallet, upsertUser } = await import("../db/index.js");
    const telegramId = ctx.from?.id;
    if (!telegramId) return;
    upsertUser(database, telegramId, ctx.from?.username ?? null);
    updateUserWallet(database, telegramId, match[1]);
    await ctx.reply(`✅ Wallet address set: ${match[1]}`);
  });

  bot.command("bank", async (ctx) => {
    const text = ctx.message?.text ?? "";
    const bankInfo = text.replace(/^\/bank\s*/, "").trim();
    if (!bankInfo) {
      await ctx.reply("Usage: /bank <bank name, account number>\nSet your bank info for receiving fiat.");
      return;
    }
    const { updateUserBank, upsertUser } = await import("../db/index.js");
    const telegramId = ctx.from?.id;
    if (!telegramId) return;
    upsertUser(database, telegramId, ctx.from?.username ?? null);
    updateUserBank(database, telegramId, bankInfo);
    await ctx.reply(`✅ Bank info set: ${bankInfo}`);
  });

  bot.command("reputation", async (ctx) => {
    // Placeholder for ERC-8004 integration
    await ctx.reply(
      [
        "⭐ Agent Reputation (ERC-8004)",
        "",
        "On-chain reputation is being set up.",
        "Once configured, you'll see trade success rate, volume, and feedback scores.",
      ].join("\n"),
    );
  });

  // ── Callback queries (inline buttons) ─────────────
  bot.on("callback_query:data", createCallbackHandler(config, database));

  // ── Text messages (order creation flow) ───────────
  bot.on("message:text", createOrderTextHandler(config, database));

  return bot;
}
