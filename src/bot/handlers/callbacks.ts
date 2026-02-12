import type { Context } from "grammy";
import type Database from "better-sqlite3";
import type { AppConfig } from "../../types/index.js";
import { OrderSide, OrderStatus } from "../../types/index.js";
import * as orderService from "../../services/orders.js";
import * as escrow from "../../services/escrow.js";
import { formatFiat, formatUsdc } from "../../services/price.js";
import {
  mainMenu,
  amountSelection,
  operatorConfirmRelease,
  operatorConfirmSellReceived,
  sellerConfirmFiatReceived,
  orderComplete,
  feedbackRating,
} from "../keyboards.js";
import {
  getPendingOrder,
  clearPendingOrder,
  createPlaceOrderHandler,
} from "./order.js";

/**
 * Register all callback query handlers on the bot.
 */
export function createCallbackHandler(
  config: AppConfig,
  database: Database.Database,
) {
  const placeOrder = createPlaceOrderHandler(config, database);

  return async function handleCallback(ctx: Context): Promise<void> {
    const data = ctx.callbackQuery?.data;
    if (!data) return;

    const telegramId = ctx.from?.id;
    if (!telegramId) return;

    await ctx.answerCallbackQuery();

    // ── Menu Actions ──────────────────────────────────
    if (data === "action:menu") {
      await ctx.editMessageText("What would you like to do?", {
        reply_markup: mainMenu(),
      });
      return;
    }

    if (data === "action:buy") {
      const pending = {
        side: OrderSide.BUY as const,
        fiatCurrency: config.pricing.defaultFiatCurrency,
        step: "amount" as const,
      };
      await ctx.editMessageText("💰 How much USDC would you like to buy?", {
        reply_markup: amountSelection("BUY"),
      });
      return;
    }

    if (data === "action:sell") {
      await ctx.editMessageText("💸 How much USDC would you like to sell?", {
        reply_markup: amountSelection("SELL"),
      });
      return;
    }

    if (data === "action:price") {
      const { getQuote, formatQuoteSummary } = await import(
        "../../services/price.js"
      );
      try {
        const quote = await getQuote(
          config.pricing.defaultFiatCurrency,
          config.pricing.commissionRate,
          config.pricing.coingeckoApiKey,
        );
        await ctx.editMessageText(formatQuoteSummary(quote), {
          reply_markup: mainMenu(),
        });
      } catch (error) {
        await ctx.editMessageText(
          `❌ Error: ${(error as Error).message}`,
          { reply_markup: mainMenu() },
        );
      }
      return;
    }

    if (data === "action:my_orders") {
      const userOrders = orderService.getUserOrders(database, telegramId);
      if (userOrders.length === 0) {
        await ctx.editMessageText(
          "📋 No orders yet. Use the buttons below to start trading!",
          { reply_markup: mainMenu() },
        );
        return;
      }

      const lines = ["📋 Your Recent Orders\n"];
      for (const order of userOrders.slice(0, 10)) {
        const status = order.status as string;
        const side = order.side as string;
        const statusEmoji =
          status === "COMPLETE"
            ? "✅"
            : status === "CANCELLED"
              ? "❌"
              : status === "DISPUTED"
                ? "⚠️"
                : "🔄";
        lines.push(
          `${statusEmoji} #${order.id} ${side} ${formatUsdc(order.amount_usdc as number)} [${status}]`,
        );
      }
      await ctx.editMessageText(lines.join("\n"), {
        reply_markup: mainMenu(),
      });
      return;
    }

    if (data === "action:help") {
      await ctx.editMessageText(
        [
          "📖 Commands",
          "",
          "/price - Current prices",
          "/buy <amount> - Buy USDC",
          "/sell <amount> - Sell USDC",
          "/orders - Your orders",
          "/status <id> - Order details",
          "/reputation - Agent reputation",
        ].join("\n"),
        { reply_markup: mainMenu() },
      );
      return;
    }

    if (data === "action:reputation") {
      // Placeholder - will be filled by reputation service
      await ctx.editMessageText(
        "⭐ Reputation: Coming soon via ERC-8004!",
        { reply_markup: mainMenu() },
      );
      return;
    }

    // ── Amount Selection ──────────────────────────────
    const amountMatch = data.match(/^amount:(BUY|SELL):(\d+|custom)$/);
    if (amountMatch) {
      const side =
        amountMatch[1] === "BUY" ? OrderSide.BUY : OrderSide.SELL;
      const amountStr = amountMatch[2];

      if (amountStr === "custom") {
        await ctx.editMessageText(
          `Enter the amount of USDC you want to ${side.toLowerCase()}:`,
        );
        return;
      }

      const amount = parseInt(amountStr, 10);

      if (side === OrderSide.BUY) {
        await ctx.editMessageText(
          `💰 Buying ${formatUsdc(amount)}\n\nPlease send your Base wallet address (0x...):`,
        );
      } else {
        await ctx.editMessageText(
          `💸 Selling ${formatUsdc(amount)}\n\nPlease send your bank info (bank name, account number):`,
        );
      }
      return;
    }

    // ── Order Confirmation ────────────────────────────
    if (data.startsWith("order:confirm:")) {
      const orderId = await placeOrder(ctx, telegramId);
      // Order placement handles its own reply
      return;
    }

    // ── Order Cancel ──────────────────────────────────
    const cancelMatch = data.match(/^order:cancel:(\d+)$/);
    if (cancelMatch) {
      const orderId = parseInt(cancelMatch[1], 10);
      if (orderId === 0) {
        // Cancel during confirmation (before order is placed)
        clearPendingOrder(telegramId);
        await ctx.editMessageText("❌ Order cancelled.", {
          reply_markup: mainMenu(),
        });
        return;
      }
      try {
        orderService.cancelOrder(database, orderId);
        await ctx.editMessageText(
          `❌ Order #${orderId} cancelled.`,
          { reply_markup: mainMenu() },
        );

        // Notify operator
        try {
          await ctx.api.sendMessage(
            config.telegram.operatorChatId,
            `❌ Order #${orderId} cancelled by user @${ctx.from?.username ?? telegramId}`,
          );
        } catch {
          // Non-critical
        }
      } catch (error) {
        await ctx.editMessageText(
          `❌ ${(error as Error).message}`,
          { reply_markup: mainMenu() },
        );
      }
      return;
    }

    // ── Mark Paid ─────────────────────────────────────
    const paidMatch = data.match(/^order:paid:(\d+)$/);
    if (paidMatch) {
      const orderId = parseInt(paidMatch[1], 10);
      try {
        const order = orderService.getOrder(database, orderId);

        // Validate user owns this order
        if ((order.user_id as number) !== telegramId) {
          await ctx.editMessageText("❌ This is not your order.");
          return;
        }

        orderService.markPaid(database, orderId);

        const side = order.side as string;
        await ctx.editMessageText(
          [
            `✅ Order #${orderId} marked as ${side === "BUY" ? "paid" : "sent"}!`,
            ``,
            `⏳ Waiting for operator confirmation...`,
            `We'll notify you once confirmed.`,
          ].join("\n"),
        );

        // Notify operator with action buttons
        const operatorKeyboard =
          side === "BUY"
            ? operatorConfirmRelease(orderId)
            : operatorConfirmSellReceived(orderId);

        await ctx.api.sendMessage(
          config.telegram.operatorChatId,
          [
            `🔔 Order #${orderId} - ${side === "BUY" ? "FIAT PAID" : "USDC SENT"}`,
            `User: @${ctx.from?.username ?? telegramId}`,
            `Amount: ${formatUsdc(order.amount_usdc as number)}`,
            `Fiat: ${formatFiat(order.fiat_amount as number, order.fiat_currency as string)}`,
            ``,
            side === "BUY"
              ? `⚡ Verify fiat receipt and release USDC`
              : `⚡ Verify USDC received and send fiat`,
          ].join("\n"),
          { reply_markup: operatorKeyboard },
        );
      } catch (error) {
        await ctx.editMessageText(`❌ ${(error as Error).message}`);
      }
      return;
    }

    // ── Dispute ───────────────────────────────────────
    const disputeMatch = data.match(/^order:dispute:(\d+)$/);
    if (disputeMatch) {
      const orderId = parseInt(disputeMatch[1], 10);
      try {
        escrow.disputeEscrow(database, orderId);
        await ctx.editMessageText(
          `⚠️ Order #${orderId} disputed. The operator has been notified and will review.`,
        );

        await ctx.api.sendMessage(
          config.telegram.operatorChatId,
          `⚠️ DISPUTE on order #${orderId} by @${ctx.from?.username ?? telegramId}. Please review immediately.`,
        );
      } catch (error) {
        await ctx.editMessageText(`❌ ${(error as Error).message}`);
      }
      return;
    }

    // ── Operator: Release USDC (BUY order) ────────────
    const releaseMatch = data.match(/^operator:release:(\d+)$/);
    if (releaseMatch) {
      const orderId = parseInt(releaseMatch[1], 10);

      // Verify caller is operator
      if (telegramId !== config.telegram.operatorChatId) {
        await ctx.editMessageText("❌ Only the operator can release funds.");
        return;
      }

      try {
        await ctx.editMessageText(
          `⏳ Releasing USDC for order #${orderId}...`,
        );

        const result = await escrow.releaseBuyOrder(database, orderId);

        if (result.success) {
          const order = orderService.getOrder(database, orderId);
          const userId = order.user_id as number;

          await ctx.editMessageText(
            [
              `✅ Order #${orderId} COMPLETE!`,
              `Sent: ${formatUsdc(result.netUsdc)}`,
              result.txHash ? `Tx: ${result.txHash}` : "",
            ]
              .filter(Boolean)
              .join("\n"),
          );

          // Notify buyer
          try {
            await ctx.api.sendMessage(
              userId,
              [
                `🎉 Order #${orderId} Complete!`,
                ``,
                `${formatUsdc(result.netUsdc)} has been sent to your wallet.`,
                result.txHash
                  ? `\nTx: \`${result.txHash}\``
                  : "",
                ``,
                `Thank you for trading with us!`,
              ]
                .filter(Boolean)
                .join("\n"),
              {
                reply_markup: orderComplete(orderId),
                parse_mode: "Markdown",
              },
            );
          } catch {
            // User may have blocked bot
          }
        } else {
          await ctx.editMessageText(
            `❌ Release failed for order #${orderId}: ${result.error}\nOrder marked as DISPUTED. Please resolve manually.`,
          );
        }
      } catch (error) {
        await ctx.editMessageText(
          `❌ Error: ${(error as Error).message}`,
        );
      }
      return;
    }

    // ── Operator: Confirm SELL received, send fiat ────
    const releaseFiatMatch = data.match(
      /^operator:release_fiat:(\d+)$/,
    );
    if (releaseFiatMatch) {
      const orderId = parseInt(releaseFiatMatch[1], 10);

      if (telegramId !== config.telegram.operatorChatId) {
        await ctx.editMessageText("❌ Only the operator can confirm.");
        return;
      }

      try {
        const { fiatAmount, fiatCurrency } = escrow.startSellRelease(
          database,
          orderId,
        );
        const order = orderService.getOrder(database, orderId);
        const userId = order.user_id as number;

        await ctx.editMessageText(
          [
            `✅ USDC confirmed for order #${orderId}`,
            ``,
            `Now send ${formatFiat(fiatAmount, fiatCurrency)} to the seller's bank.`,
            `Bank info: ${order.bank_info ?? "Not provided"}`,
            ``,
            `The seller will confirm receipt.`,
          ].join("\n"),
        );

        // Notify seller
        try {
          await ctx.api.sendMessage(
            userId,
            [
              `💸 Order #${orderId} - Fiat incoming!`,
              ``,
              `${formatFiat(fiatAmount, fiatCurrency)} is being sent to your bank.`,
              ``,
              `Press "Fiat Received" once you've confirmed the deposit.`,
            ].join("\n"),
            { reply_markup: sellerConfirmFiatReceived(orderId) },
          );
        } catch {
          // User may have blocked bot
        }
      } catch (error) {
        await ctx.editMessageText(
          `❌ Error: ${(error as Error).message}`,
        );
      }
      return;
    }

    // ── Seller: Confirm fiat received ─────────────────
    const fiatReceivedMatch = data.match(
      /^order:fiat_received:(\d+)$/,
    );
    if (fiatReceivedMatch) {
      const orderId = parseInt(fiatReceivedMatch[1], 10);
      try {
        escrow.completeSellOrder(database, orderId);

        await ctx.editMessageText(
          [
            `🎉 Order #${orderId} Complete!`,
            ``,
            `Thank you for trading with us!`,
          ].join("\n"),
          { reply_markup: orderComplete(orderId) },
        );

        // Notify operator
        await ctx.api.sendMessage(
          config.telegram.operatorChatId,
          `✅ Order #${orderId} COMPLETE. Seller confirmed fiat received.`,
        );
      } catch (error) {
        await ctx.editMessageText(
          `❌ ${(error as Error).message}`,
        );
      }
      return;
    }

    // ── Operator: Reject ──────────────────────────────
    const rejectMatch = data.match(/^operator:reject:(\d+)$/);
    if (rejectMatch) {
      const orderId = parseInt(rejectMatch[1], 10);

      if (telegramId !== config.telegram.operatorChatId) {
        await ctx.editMessageText("❌ Only the operator can reject.");
        return;
      }

      try {
        escrow.disputeEscrow(database, orderId);
        const order = orderService.getOrder(database, orderId);
        const userId = order.user_id as number;

        await ctx.editMessageText(
          `⚠️ Order #${orderId} rejected and disputed. Review manually.`,
        );

        try {
          await ctx.api.sendMessage(
            userId,
            `⚠️ Order #${orderId} has been flagged for review. The operator will contact you.`,
          );
        } catch {
          // User may have blocked bot
        }
      } catch (error) {
        await ctx.editMessageText(
          `❌ Error: ${(error as Error).message}`,
        );
      }
      return;
    }

    // ── Feedback ──────────────────────────────────────
    const feedbackMatch = data.match(/^feedback:(\d+)$/);
    if (feedbackMatch) {
      const orderId = parseInt(feedbackMatch[1], 10);
      await ctx.editMessageText(
        `⭐ How was your experience with order #${orderId}?`,
        { reply_markup: feedbackRating(orderId) },
      );
      return;
    }

    const feedbackRatingMatch = data.match(
      /^feedback:(positive|negative):(\d+)$/,
    );
    if (feedbackRatingMatch) {
      const rating = feedbackRatingMatch[1];
      const orderId = parseInt(feedbackRatingMatch[2], 10);

      // TODO: Submit to ERC-8004 Reputation Registry
      await ctx.editMessageText(
        [
          `Thank you for your ${rating === "positive" ? "👍 positive" : "👎 negative"} feedback on order #${orderId}!`,
          ``,
          `Your feedback will be recorded on-chain via ERC-8004.`,
        ].join("\n"),
        { reply_markup: mainMenu() },
      );
      return;
    }
  };
}
