import type { Context } from "grammy";
import type Database from "better-sqlite3";
import { OrderSide } from "../../types/index.js";
import type { AppConfig } from "../../types/index.js";
import * as orderService from "../../services/orders.js";
import {
  formatFiat,
  formatUsdc,
  getQuote,
  formatQuoteSummary,
} from "../../services/price.js";
import {
  amountSelection,
  confirmOrder,
  buyerPaymentActions,
  sellerSendActions,
} from "../keyboards.js";

// ── Conversation state for multi-step order creation ────
// Map of telegramId -> pending order details
const pendingOrders = new Map<
  number,
  {
    side: OrderSide;
    amountUsdc?: number;
    fiatCurrency?: string;
    walletAddress?: string;
    bankInfo?: string;
    step: "amount" | "wallet" | "bank" | "confirm";
  }
>();

export function getPendingOrder(telegramId: number) {
  return pendingOrders.get(telegramId);
}

export function clearPendingOrder(telegramId: number) {
  pendingOrders.delete(telegramId);
}

/**
 * Start a BUY order flow.
 */
export function createBuyHandler(config: AppConfig) {
  return async function handleBuy(ctx: Context): Promise<void> {
    const telegramId = ctx.from?.id;
    if (!telegramId) return;

    // Check if amount was provided as command argument
    const text = ctx.message?.text ?? "";
    const match = text.match(/\/buy\s+(\d+\.?\d*)/);

    if (match) {
      const amount = parseFloat(match[1]);
      if (amount <= 0 || amount > 50000) {
        await ctx.reply("❌ Amount must be between 0.01 and 50,000 USDC.");
        return;
      }
      pendingOrders.set(telegramId, {
        side: OrderSide.BUY,
        amountUsdc: amount,
        fiatCurrency: config.pricing.defaultFiatCurrency,
        step: "wallet",
      });
      await ctx.reply(
        `💰 Buying ${formatUsdc(amount)}\n\nPlease send your Base wallet address where you'll receive USDC:`,
      );
      return;
    }

    // No amount provided - show quick selection
    pendingOrders.set(telegramId, {
      side: OrderSide.BUY,
      fiatCurrency: config.pricing.defaultFiatCurrency,
      step: "amount",
    });

    await ctx.reply("💰 How much USDC would you like to buy?", {
      reply_markup: amountSelection("BUY"),
    });
  };
}

/**
 * Start a SELL order flow.
 */
export function createSellHandler(config: AppConfig) {
  return async function handleSell(ctx: Context): Promise<void> {
    const telegramId = ctx.from?.id;
    if (!telegramId) return;

    const text = ctx.message?.text ?? "";
    const match = text.match(/\/sell\s+(\d+\.?\d*)/);

    if (match) {
      const amount = parseFloat(match[1]);
      if (amount <= 0 || amount > 50000) {
        await ctx.reply("❌ Amount must be between 0.01 and 50,000 USDC.");
        return;
      }
      pendingOrders.set(telegramId, {
        side: OrderSide.SELL,
        amountUsdc: amount,
        fiatCurrency: config.pricing.defaultFiatCurrency,
        step: "bank",
      });
      await ctx.reply(
        `💸 Selling ${formatUsdc(amount)}\n\nPlease send your bank account info (bank name, account number) for receiving fiat:`,
      );
      return;
    }

    pendingOrders.set(telegramId, {
      side: OrderSide.SELL,
      fiatCurrency: config.pricing.defaultFiatCurrency,
      step: "amount",
    });

    await ctx.reply("💸 How much USDC would you like to sell?", {
      reply_markup: amountSelection("SELL"),
    });
  };
}

/**
 * Handle text messages during order creation flow.
 */
export function createOrderTextHandler(
  config: AppConfig,
  database: Database.Database,
) {
  return async function handleOrderText(ctx: Context): Promise<void> {
    const telegramId = ctx.from?.id;
    if (!telegramId) return;

    const pending = pendingOrders.get(telegramId);
    if (!pending) return; // Not in order flow

    const text = ctx.message?.text?.trim();
    if (!text) return;

    // Skip if it looks like a command
    if (text.startsWith("/")) return;

    switch (pending.step) {
      case "amount": {
        const amount = parseFloat(text);
        if (isNaN(amount) || amount <= 0 || amount > 50000) {
          await ctx.reply(
            "❌ Please enter a valid amount between 0.01 and 50,000.",
          );
          return;
        }
        pending.amountUsdc = amount;
        if (pending.side === OrderSide.BUY) {
          pending.step = "wallet";
          await ctx.reply(
            `💰 Buying ${formatUsdc(amount)}\n\nPlease send your Base wallet address:`,
          );
        } else {
          pending.step = "bank";
          await ctx.reply(
            `💸 Selling ${formatUsdc(amount)}\n\nPlease send your bank info (bank name, account number):`,
          );
        }
        break;
      }

      case "wallet": {
        // Validate it looks like an ETH address
        if (!/^0x[a-fA-F0-9]{40}$/.test(text)) {
          await ctx.reply(
            "❌ That doesn't look like a valid Base address. Please send a 0x... address:",
          );
          return;
        }
        pending.walletAddress = text;
        pending.step = "confirm";
        await showOrderConfirmation(ctx, pending, config);
        break;
      }

      case "bank": {
        if (text.length < 5) {
          await ctx.reply(
            "❌ Please provide more detail (e.g. bank name and account number).",
          );
          return;
        }
        pending.bankInfo = text;
        if (pending.side === OrderSide.SELL) {
          pending.step = "confirm";
          await showOrderConfirmation(ctx, pending, config);
        }
        break;
      }

      case "confirm": {
        // Ignore text in confirm step (user should press buttons)
        break;
      }
    }
  };
}

/**
 * Show order confirmation with price quote.
 */
async function showOrderConfirmation(
  ctx: Context,
  pending: NonNullable<ReturnType<typeof getPendingOrder>>,
  config: AppConfig,
): Promise<void> {
  try {
    const quote = await getQuote(
      pending.fiatCurrency ?? config.pricing.defaultFiatCurrency,
      config.pricing.commissionRate,
      config.pricing.coingeckoApiKey,
    );

    const pricePerUsdc =
      pending.side === OrderSide.BUY ? quote.buyPrice : quote.sellPrice;
    const fiatAmount = pending.amountUsdc! * pricePerUsdc;
    const commission = pending.amountUsdc! * config.pricing.commissionRate;
    const netUsdc = pending.amountUsdc! - commission;
    const currency =
      pending.fiatCurrency ?? config.pricing.defaultFiatCurrency;

    const lines = [
      `📋 Order Summary`,
      ``,
      `Type: ${pending.side}`,
      `Amount: ${formatUsdc(pending.amountUsdc!)}`,
      `Price: ${formatFiat(pricePerUsdc, currency)} per USDC`,
      `Total: ${formatFiat(fiatAmount, currency)}`,
      `Commission: ${formatUsdc(commission)} (${(config.pricing.commissionRate * 100).toFixed(1)}%)`,
      `You ${pending.side === OrderSide.BUY ? "receive" : "send"}: ${formatUsdc(netUsdc)}`,
    ];

    if (pending.walletAddress) {
      lines.push(`Wallet: ${pending.walletAddress}`);
    }
    if (pending.bankInfo) {
      lines.push(`Bank: ${pending.bankInfo}`);
    }

    lines.push(``, `Confirm this order?`);

    // We'll create a temporary orderId of 0 for the confirm keyboard;
    // the real order is created on confirmation callback
    await ctx.reply(lines.join("\n"), {
      reply_markup: confirmOrder(0),
    });
  } catch (error) {
    await ctx.reply(
      `❌ Error fetching price: ${(error as Error).message}. Please try again.`,
    );
  }
}

/**
 * Handle the actual order placement after confirmation.
 */
export function createPlaceOrderHandler(
  config: AppConfig,
  database: Database.Database,
) {
  return async function handlePlaceOrder(
    ctx: Context,
    telegramId: number,
  ): Promise<number | null> {
    const pending = pendingOrders.get(telegramId);
    if (!pending || !pending.amountUsdc) {
      await ctx.reply("❌ No pending order found. Please start again.");
      return null;
    }

    try {
      const result = await orderService.placeOrder(database, {
        telegramId,
        telegramUsername: ctx.from?.username ?? null,
        side: pending.side,
        amountUsdc: pending.amountUsdc,
        fiatCurrency:
          pending.fiatCurrency ?? config.pricing.defaultFiatCurrency,
        commissionRate: config.pricing.commissionRate,
        coingeckoApiKey: config.pricing.coingeckoApiKey,
        walletAddress: pending.walletAddress,
        bankInfo: pending.bankInfo,
      });

      pendingOrders.delete(telegramId);

      const currency = result.fiatCurrency;

      if (result.side === OrderSide.BUY) {
        // BUY: show bank details + "I've Paid" button
        const bankInfo =
          config.operatorBankInfo || "Contact operator for bank details";
        await ctx.reply(
          [
            `✅ Order #${result.orderId} created!`,
            ``,
            `💰 BUY ${formatUsdc(result.amountUsdc)}`,
            `Total to pay: ${formatFiat(result.fiatAmount, currency)}`,
            `You receive: ${formatUsdc(result.netUsdc)}`,
            ``,
            `🏦 Send payment to:`,
            bankInfo,
            ``,
            `Press "I've Paid" once your transfer is complete.`,
          ].join("\n"),
          { reply_markup: buyerPaymentActions(result.orderId) },
        );
      } else {
        // SELL: show bot wallet address + "I've Sent" button
        const { getAddress } = await import("../../services/wallet.js");
        let botAddress: string;
        try {
          botAddress = await getAddress();
        } catch {
          botAddress = "[Wallet not configured - contact operator]";
        }

        await ctx.reply(
          [
            `✅ Order #${result.orderId} created!`,
            ``,
            `💸 SELL ${formatUsdc(result.amountUsdc)}`,
            `You'll receive: ${formatFiat(result.fiatAmount, currency)}`,
            ``,
            `📤 Send ${formatUsdc(result.amountUsdc)} to:`,
            `\`${botAddress}\``,
            `(Base network)`,
            ``,
            `Press "I've Sent USDC" once your transfer is confirmed.`,
          ].join("\n"),
          {
            reply_markup: sellerSendActions(result.orderId),
            parse_mode: "Markdown",
          },
        );
      }

      // Notify operator
      try {
        await ctx.api.sendMessage(
          config.telegram.operatorChatId,
          [
            `🔔 New ${result.side} order #${result.orderId}`,
            `User: @${ctx.from?.username ?? telegramId}`,
            `Amount: ${formatUsdc(result.amountUsdc)}`,
            `Fiat: ${formatFiat(result.fiatAmount, currency)}`,
          ].join("\n"),
        );
      } catch {
        // Non-critical: operator notification failed
      }

      return result.orderId;
    } catch (error) {
      await ctx.reply(
        `❌ Order failed: ${(error as Error).message}`,
      );
      return null;
    }
  };
}

/**
 * /orders - List user's orders.
 */
export function createOrdersListHandler(database: Database.Database) {
  return async function handleOrdersList(ctx: Context): Promise<void> {
    const telegramId = ctx.from?.id;
    if (!telegramId) return;

    const userOrders = orderService.getUserOrders(database, telegramId);

    if (userOrders.length === 0) {
      await ctx.reply("📋 You don't have any orders yet. Use /buy or /sell to get started!");
      return;
    }

    const lines = ["📋 Your Orders\n"];
    for (const order of userOrders.slice(0, 10)) {
      const status = order.status as string;
      const side = order.side as string;
      const amountUsdc = order.amount_usdc as number;
      const fiatAmount = order.fiat_amount as number;
      const fiatCurrency = order.fiat_currency as string;
      const statusEmoji =
        status === "COMPLETE"
          ? "✅"
          : status === "CANCELLED"
            ? "❌"
            : status === "DISPUTED"
              ? "⚠️"
              : "🔄";

      lines.push(
        `${statusEmoji} #${order.id} ${side} ${formatUsdc(amountUsdc)} = ${formatFiat(fiatAmount, fiatCurrency)} [${status}]`,
      );
    }

    await ctx.reply(lines.join("\n"));
  };
}

/**
 * /status <id> - Check specific order status.
 */
export function createOrderStatusHandler(database: Database.Database) {
  return async function handleOrderStatus(ctx: Context): Promise<void> {
    const text = ctx.message?.text ?? "";
    const match = text.match(/\/status\s+(\d+)/);

    if (!match) {
      await ctx.reply("Usage: /status <order_id>");
      return;
    }

    const orderId = parseInt(match[1], 10);

    try {
      const order = orderService.getOrder(database, orderId);
      const { getEscrowSummary } = await import("../../services/escrow.js");
      await ctx.reply(getEscrowSummary(order));
    } catch (error) {
      await ctx.reply(`❌ ${(error as Error).message}`);
    }
  };
}
