import type Database from "better-sqlite3";
import { OrderStatus, OrderSide } from "../types/index.js";
import * as db from "../db/index.js";
import {
  getQuote,
  calculateFiatAmount,
  calculateCommission,
  calculateNetUsdc,
} from "./price.js";

// ── Valid State Transitions ─────────────────────────────

const VALID_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  [OrderStatus.OPEN]: [OrderStatus.MATCHED, OrderStatus.CANCELLED],
  [OrderStatus.MATCHED]: [
    OrderStatus.PAID,
    OrderStatus.DISPUTED,
    OrderStatus.CANCELLED,
  ],
  [OrderStatus.PAID]: [
    OrderStatus.RELEASING,
    OrderStatus.DISPUTED,
    OrderStatus.CANCELLED,
  ],
  [OrderStatus.RELEASING]: [OrderStatus.COMPLETE, OrderStatus.DISPUTED],
  [OrderStatus.COMPLETE]: [],
  [OrderStatus.DISPUTED]: [OrderStatus.COMPLETE, OrderStatus.CANCELLED],
  [OrderStatus.CANCELLED]: [],
};

/**
 * Validate a state transition.
 */
function validateTransition(
  from: OrderStatus,
  to: OrderStatus,
): void {
  const allowed = VALID_TRANSITIONS[from];
  if (!allowed || !allowed.includes(to)) {
    throw new Error(
      `Invalid order transition: ${from} -> ${to}. Allowed: ${allowed?.join(", ") ?? "none"}`,
    );
  }
}

// ── Order Service ───────────────────────────────────────

export interface CreateOrderParams {
  telegramId: number;
  telegramUsername: string | null;
  side: OrderSide;
  amountUsdc: number;
  fiatCurrency: string;
  commissionRate: number;
  coingeckoApiKey?: string;
  walletAddress?: string;
  bankInfo?: string;
}

export interface OrderResult {
  orderId: number;
  side: OrderSide;
  amountUsdc: number;
  fiatCurrency: string;
  pricePerUsdc: number;
  fiatAmount: number;
  commissionUsdc: number;
  netUsdc: number;
  status: OrderStatus;
}

/**
 * Create a new buy or sell order.
 * Fetches live price, calculates amounts, and persists to DB.
 */
export async function placeOrder(
  database: Database.Database,
  params: CreateOrderParams,
): Promise<OrderResult> {
  // Ensure user exists
  db.upsertUser(database, params.telegramId, params.telegramUsername);

  // Fetch current price
  const quote = await getQuote(
    params.fiatCurrency,
    params.commissionRate,
    params.coingeckoApiKey,
  );

  const pricePerUsdc =
    params.side === OrderSide.BUY ? quote.buyPrice : quote.sellPrice;
  const fiatAmount = calculateFiatAmount(params.amountUsdc, pricePerUsdc);
  const commissionUsdc = calculateCommission(
    params.amountUsdc,
    params.commissionRate,
  );
  const netUsdc = calculateNetUsdc(params.amountUsdc, params.commissionRate);

  const orderId = db.createOrder(database, {
    userId: params.telegramId,
    side: params.side,
    amountUsdc: params.amountUsdc,
    fiatCurrency: params.fiatCurrency,
    pricePerUsdc,
    fiatAmount,
    commissionUsdc,
    netUsdc,
    walletAddress: params.walletAddress ?? null,
    bankInfo: params.bankInfo ?? null,
  });

  return {
    orderId,
    side: params.side,
    amountUsdc: params.amountUsdc,
    fiatCurrency: params.fiatCurrency,
    pricePerUsdc,
    fiatAmount,
    commissionUsdc,
    netUsdc,
    status: OrderStatus.OPEN,
  };
}

/**
 * Transition an order to a new status.
 */
export function transitionOrder(
  database: Database.Database,
  orderId: number,
  newStatus: OrderStatus,
): Record<string, unknown> {
  const order = db.getOrderById(database, orderId);
  if (!order) {
    throw new Error(`Order #${orderId} not found`);
  }

  const currentStatus = order.status as OrderStatus;
  validateTransition(currentStatus, newStatus);

  db.updateOrderStatus(database, orderId, newStatus);

  return { ...order, status: newStatus };
}

/**
 * Mark an order as matched (counterparty accepted).
 */
export function matchOrder(
  database: Database.Database,
  orderId: number,
): Record<string, unknown> {
  return transitionOrder(database, orderId, OrderStatus.MATCHED);
}

/**
 * Mark an order as paid (buyer sent fiat / seller sent crypto).
 */
export function markPaid(
  database: Database.Database,
  orderId: number,
): Record<string, unknown> {
  return transitionOrder(database, orderId, OrderStatus.PAID);
}

/**
 * Mark an order as releasing (operator confirmed, sending funds).
 */
export function markReleasing(
  database: Database.Database,
  orderId: number,
): Record<string, unknown> {
  return transitionOrder(database, orderId, OrderStatus.RELEASING);
}

/**
 * Mark an order as complete.
 */
export function completeOrder(
  database: Database.Database,
  orderId: number,
  txHash?: string,
): Record<string, unknown> {
  const order = transitionOrder(database, orderId, OrderStatus.COMPLETE);

  if (txHash) {
    db.updateOrderTxHash(database, orderId, txHash);
  }

  // Record in trades table
  db.createTrade(database, {
    orderId,
    userId: order.user_id as number,
    side: order.side as string,
    amountUsdc: order.amount_usdc as number,
    fiatCurrency: order.fiat_currency as string,
    fiatAmount: order.fiat_amount as number,
    commissionUsdc: order.commission_usdc as number,
    txHash: txHash ?? (order.tx_hash as string | null),
  });

  return { ...order, status: OrderStatus.COMPLETE, tx_hash: txHash };
}

/**
 * Dispute an order.
 */
export function disputeOrder(
  database: Database.Database,
  orderId: number,
): Record<string, unknown> {
  return transitionOrder(database, orderId, OrderStatus.DISPUTED);
}

/**
 * Cancel an order.
 */
export function cancelOrder(
  database: Database.Database,
  orderId: number,
): Record<string, unknown> {
  return transitionOrder(database, orderId, OrderStatus.CANCELLED);
}

/**
 * Get order by ID with validation.
 */
export function getOrder(
  database: Database.Database,
  orderId: number,
): Record<string, unknown> {
  const order = db.getOrderById(database, orderId);
  if (!order) {
    throw new Error(`Order #${orderId} not found`);
  }
  return order;
}

/**
 * Get a user's orders.
 */
export function getUserOrders(
  database: Database.Database,
  telegramId: number,
): Record<string, unknown>[] {
  return db.getOrdersByUser(database, telegramId);
}

/**
 * Get all open orders, optionally filtered by side.
 */
export function listOpenOrders(
  database: Database.Database,
  side?: OrderSide,
): Record<string, unknown>[] {
  return db.getOpenOrders(database, side);
}

/**
 * Get all active (non-terminal) orders.
 */
export function listActiveOrders(
  database: Database.Database,
): Record<string, unknown>[] {
  return db.getActiveOrders(database);
}

/**
 * Store message ID on the order (for inline button updates).
 */
export function setOrderMessageId(
  database: Database.Database,
  orderId: number,
  messageId: number,
): void {
  db.updateOrderMessageId(database, orderId, messageId);
}
