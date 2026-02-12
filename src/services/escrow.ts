import type Database from "better-sqlite3";
import { OrderSide, OrderStatus } from "../types/index.js";
import * as orders from "./orders.js";
import * as wallet from "./wallet.js";
import { formatUsdc } from "./price.js";

export interface EscrowReleaseResult {
  success: boolean;
  txHash?: string;
  netUsdc: number;
  error?: string;
}

/**
 * Process a BUY order: Operator confirmed fiat receipt -> send USDC to buyer.
 *
 * Flow:
 * 1. Validate order is in PAID status and is a BUY order
 * 2. Transition to RELEASING
 * 3. Send net USDC (amount - commission) from bot wallet to buyer address
 * 4. Transition to COMPLETE and record trade
 */
export async function releaseBuyOrder(
  database: Database.Database,
  orderId: number,
): Promise<EscrowReleaseResult> {
  const order = orders.getOrder(database, orderId);

  if (order.side !== OrderSide.BUY) {
    throw new Error(`Order #${orderId} is not a BUY order`);
  }

  if (order.status !== OrderStatus.PAID) {
    throw new Error(
      `Order #${orderId} is in status ${order.status}, expected PAID`,
    );
  }

  const buyerWallet = order.wallet_address as string;
  if (!buyerWallet) {
    throw new Error(`Order #${orderId}: buyer has no wallet address set`);
  }

  const netUsdc = order.net_usdc as number;

  // Transition to RELEASING
  orders.markReleasing(database, orderId);

  // Send USDC to buyer
  const result = await wallet.sendUsdc(netUsdc, buyerWallet);

  if (result.success) {
    // Complete the order
    orders.completeOrder(database, orderId, result.txHash);
    return {
      success: true,
      txHash: result.txHash,
      netUsdc,
    };
  } else {
    // Revert to PAID status on failure (so operator can retry)
    orders.transitionOrder(database, orderId, OrderStatus.DISPUTED);
    return {
      success: false,
      netUsdc,
      error: result.error,
    };
  }
}

/**
 * Process a SELL order: Seller sent USDC to bot wallet -> operator sends fiat.
 *
 * Flow:
 * 1. Validate order is in PAID status and is a SELL order
 * 2. Transition to RELEASING (operator is sending fiat)
 * 3. Wait for seller to confirm fiat received
 * 4. Then call completeSellOrder() to finalize
 *
 * Note: This only transitions to RELEASING. The actual completion
 * happens when the seller confirms receipt via completeSellOrder().
 */
export function startSellRelease(
  database: Database.Database,
  orderId: number,
): { netUsdc: number; fiatAmount: number; fiatCurrency: string } {
  const order = orders.getOrder(database, orderId);

  if (order.side !== OrderSide.SELL) {
    throw new Error(`Order #${orderId} is not a SELL order`);
  }

  if (order.status !== OrderStatus.PAID) {
    throw new Error(
      `Order #${orderId} is in status ${order.status}, expected PAID`,
    );
  }

  // Transition to RELEASING
  orders.markReleasing(database, orderId);

  return {
    netUsdc: order.net_usdc as number,
    fiatAmount: order.fiat_amount as number,
    fiatCurrency: order.fiat_currency as string,
  };
}

/**
 * Complete a SELL order after seller confirms fiat receipt.
 */
export function completeSellOrder(
  database: Database.Database,
  orderId: number,
  txHash?: string,
): void {
  const order = orders.getOrder(database, orderId);

  if (order.side !== OrderSide.SELL) {
    throw new Error(`Order #${orderId} is not a SELL order`);
  }

  if (order.status !== OrderStatus.RELEASING) {
    throw new Error(
      `Order #${orderId} is in status ${order.status}, expected RELEASING`,
    );
  }

  orders.completeOrder(database, orderId, txHash);
}

/**
 * Dispute an order (either party can trigger).
 */
export function disputeEscrow(
  database: Database.Database,
  orderId: number,
): void {
  orders.disputeOrder(database, orderId);
}

/**
 * Cancel an order and potentially refund.
 * Only OPEN and MATCHED orders can be directly cancelled.
 * DISPUTED orders can also be cancelled by the operator.
 */
export function cancelEscrow(
  database: Database.Database,
  orderId: number,
): void {
  orders.cancelOrder(database, orderId);
}

/**
 * Generate an escrow summary message for an order.
 */
export function getEscrowSummary(order: Record<string, unknown>): string {
  const side = order.side as string;
  const status = order.status as string;
  const amountUsdc = order.amount_usdc as number;
  const netUsdc = order.net_usdc as number;
  const commissionUsdc = order.commission_usdc as number;
  const fiatAmount = order.fiat_amount as number;
  const fiatCurrency = order.fiat_currency as string;

  const lines = [
    `Order #${order.id} - ${side}`,
    `Status: ${status}`,
    `Amount: ${formatUsdc(amountUsdc)}`,
    `Commission: ${formatUsdc(commissionUsdc)}`,
    `Net: ${formatUsdc(netUsdc)}`,
    `Fiat: ${new Intl.NumberFormat("en-US", { style: "currency", currency: fiatCurrency }).format(fiatAmount)} ${fiatCurrency}`,
  ];

  if (order.tx_hash) {
    lines.push(`Tx: ${order.tx_hash}`);
  }

  return lines.join("\n");
}
