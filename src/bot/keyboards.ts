import { InlineKeyboard } from "grammy";

/**
 * Main menu keyboard shown after /start.
 */
export function mainMenu(): InlineKeyboard {
  return new InlineKeyboard()
    .text("💰 Buy USDC", "action:buy")
    .text("💸 Sell USDC", "action:sell")
    .row()
    .text("📊 Price", "action:price")
    .text("📋 My Orders", "action:my_orders")
    .row()
    .text("⭐ Reputation", "action:reputation")
    .text("❓ Help", "action:help");
}

/**
 * Confirm order keyboard (shown after user specifies amount).
 */
export function confirmOrder(orderId: number): InlineKeyboard {
  return new InlineKeyboard()
    .text("✅ Confirm Order", `order:confirm:${orderId}`)
    .text("❌ Cancel", `order:cancel:${orderId}`);
}

/**
 * BUY flow: Buyer pressed confirm -> show payment instructions + "I've Paid" button.
 */
export function buyerPaymentActions(orderId: number): InlineKeyboard {
  return new InlineKeyboard()
    .text("✅ I've Paid", `order:paid:${orderId}`)
    .row()
    .text("❌ Cancel Order", `order:cancel:${orderId}`)
    .text("⚠️ Dispute", `order:dispute:${orderId}`);
}

/**
 * Operator actions: confirm fiat receipt and release crypto.
 */
export function operatorConfirmRelease(orderId: number): InlineKeyboard {
  return new InlineKeyboard()
    .text("✅ Confirm & Release USDC", `operator:release:${orderId}`)
    .row()
    .text("❌ Reject", `operator:reject:${orderId}`)
    .text("⚠️ Dispute", `order:dispute:${orderId}`);
}

/**
 * SELL flow: Seller needs to send crypto -> show wallet address + "I've Sent" button.
 */
export function sellerSendActions(orderId: number): InlineKeyboard {
  return new InlineKeyboard()
    .text("✅ I've Sent USDC", `order:paid:${orderId}`)
    .row()
    .text("❌ Cancel Order", `order:cancel:${orderId}`)
    .text("⚠️ Dispute", `order:dispute:${orderId}`);
}

/**
 * Operator actions for SELL: confirm crypto received, start fiat release.
 */
export function operatorConfirmSellReceived(orderId: number): InlineKeyboard {
  return new InlineKeyboard()
    .text("✅ USDC Received, Send Fiat", `operator:release_fiat:${orderId}`)
    .row()
    .text("❌ Not Received", `operator:reject:${orderId}`)
    .text("⚠️ Dispute", `order:dispute:${orderId}`);
}

/**
 * SELL flow: Seller confirms fiat received.
 */
export function sellerConfirmFiatReceived(orderId: number): InlineKeyboard {
  return new InlineKeyboard()
    .text("✅ Fiat Received", `order:fiat_received:${orderId}`)
    .row()
    .text("⚠️ Dispute", `order:dispute:${orderId}`);
}

/**
 * Order complete - leave feedback.
 */
export function orderComplete(orderId: number): InlineKeyboard {
  return new InlineKeyboard()
    .text("⭐ Leave Feedback", `feedback:${orderId}`)
    .text("🏠 Main Menu", "action:menu");
}

/**
 * Feedback rating keyboard.
 */
export function feedbackRating(orderId: number): InlineKeyboard {
  return new InlineKeyboard()
    .text("👍 Positive", `feedback:positive:${orderId}`)
    .text("👎 Negative", `feedback:negative:${orderId}`);
}

/**
 * Amount selection keyboard for quick amounts.
 */
export function amountSelection(side: string): InlineKeyboard {
  return new InlineKeyboard()
    .text("10 USDC", `amount:${side}:10`)
    .text("50 USDC", `amount:${side}:50`)
    .text("100 USDC", `amount:${side}:100`)
    .row()
    .text("200 USDC", `amount:${side}:200`)
    .text("500 USDC", `amount:${side}:500`)
    .text("Custom", `amount:${side}:custom`)
    .row()
    .text("🔙 Back", "action:menu");
}

/**
 * Currency selection keyboard.
 */
export function currencySelection(): InlineKeyboard {
  return new InlineKeyboard()
    .text("🇨🇴 COP", "currency:COP")
    .text("🇦🇷 ARS", "currency:ARS")
    .text("🇲🇽 MXN", "currency:MXN")
    .row()
    .text("🇧🇷 BRL", "currency:BRL")
    .text("🇵🇪 PEN", "currency:PEN")
    .text("🇨🇱 CLP", "currency:CLP")
    .row()
    .text("🇺🇸 USD", "currency:USD")
    .text("🇪🇺 EUR", "currency:EUR");
}
