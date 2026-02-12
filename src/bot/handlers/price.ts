import type { Context } from "grammy";
import { getQuote, formatQuoteSummary } from "../../services/price.js";
import type { AppConfig } from "../../types/index.js";
import { mainMenu } from "../keyboards.js";

/**
 * /price command - Show current buy/sell prices.
 */
export function createPriceHandler(config: AppConfig) {
  return async function handlePrice(ctx: Context): Promise<void> {
    try {
      await ctx.reply("⏳ Fetching prices...");

      const quote = await getQuote(
        config.pricing.defaultFiatCurrency,
        config.pricing.commissionRate,
        config.pricing.coingeckoApiKey,
      );

      await ctx.reply(formatQuoteSummary(quote), {
        reply_markup: mainMenu(),
      });
    } catch (error) {
      await ctx.reply(
        `❌ Error fetching prices: ${(error as Error).message}`,
      );
    }
  };
}
