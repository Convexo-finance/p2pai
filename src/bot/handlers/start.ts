import type { Context } from "grammy";
import { mainMenu } from "../keyboards.js";

/**
 * /start command - Welcome message with main menu.
 */
export async function handleStart(ctx: Context): Promise<void> {
  const name = ctx.from?.first_name ?? "there";

  await ctx.reply(
    [
      `👋 Welcome ${name}!`,
      ``,
      `I'm the P2P Trading Agent. Buy or sell USDC against local fiat currencies with a 0.1% commission.`,
      ``,
      `🔒 Trades are secured through escrow`,
      `⭐ On-chain reputation via ERC-8004`,
      `⚡ USDC on Base network`,
      ``,
      `What would you like to do?`,
    ].join("\n"),
    { reply_markup: mainMenu() },
  );
}

/**
 * /help command - Show all available commands.
 */
export async function handleHelp(ctx: Context): Promise<void> {
  await ctx.reply(
    [
      `📖 Available Commands`,
      ``,
      `/start - Main menu`,
      `/price - Current buy/sell prices`,
      `/buy <amount> - Buy USDC (e.g. /buy 100)`,
      `/sell <amount> - Sell USDC (e.g. /sell 50)`,
      `/orders - Your active orders`,
      `/status <id> - Check order status`,
      `/reputation - View agent reputation`,
      `/wallet <address> - Set your Base wallet address`,
      `/bank <info> - Set your bank info`,
      `/help - This message`,
      ``,
      `You can also use the buttons below for quick access.`,
    ].join("\n"),
    { reply_markup: mainMenu() },
  );
}
