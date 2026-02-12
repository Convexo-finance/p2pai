// ── Order Status State Machine ──────────────────────────
// OPEN -> MATCHED -> PAID -> RELEASING -> COMPLETE
//                        \-> DISPUTED -> CANCELLED / COMPLETE

export enum OrderStatus {
  /** Order created, waiting for counterparty */
  OPEN = "OPEN",
  /** Counterparty accepted, awaiting payment/transfer */
  MATCHED = "MATCHED",
  /** Buyer marked fiat as paid OR seller sent crypto */
  PAID = "PAID",
  /** Operator confirmed, releasing funds */
  RELEASING = "RELEASING",
  /** Trade completed successfully */
  COMPLETE = "COMPLETE",
  /** Trade disputed */
  DISPUTED = "DISPUTED",
  /** Trade cancelled */
  CANCELLED = "CANCELLED",
}

export enum OrderSide {
  /** User wants to buy USDC (sends fiat) */
  BUY = "BUY",
  /** User wants to sell USDC (sends crypto) */
  SELL = "SELL",
}

// ── User ────────────────────────────────────────────────

export interface User {
  id: number;
  telegramId: number;
  telegramUsername: string | null;
  walletAddress: string | null;
  bankInfo: string | null;
  createdAt: string;
  updatedAt: string;
}

// ── Order ───────────────────────────────────────────────

export interface Order {
  id: number;
  /** Telegram ID of the user who created the order */
  userId: number;
  side: OrderSide;
  /** Amount of USDC */
  amountUsdc: number;
  /** Fiat currency code (COP, ARS, MXN, etc.) */
  fiatCurrency: string;
  /** Price per USDC in fiat at time of order creation */
  pricePerUsdc: number;
  /** Total fiat amount (amountUsdc * pricePerUsdc) */
  fiatAmount: number;
  /** Commission in USDC (amountUsdc * commissionRate) */
  commissionUsdc: number;
  /** Net USDC the user receives (buy) or sends (sell) after commission */
  netUsdc: number;
  status: OrderStatus;
  /** User's Base wallet address (for receiving USDC on buy) */
  walletAddress: string | null;
  /** User's bank info (for receiving fiat on sell) */
  bankInfo: string | null;
  /** On-chain tx hash of USDC transfer (escrow deposit or release) */
  txHash: string | null;
  /** Telegram message ID for the order card (for inline button updates) */
  messageId: number | null;
  createdAt: string;
  updatedAt: string;
}

// ── Trade (completed order record) ──────────────────────

export interface Trade {
  id: number;
  orderId: number;
  userId: number;
  side: OrderSide;
  amountUsdc: number;
  fiatCurrency: string;
  fiatAmount: number;
  commissionUsdc: number;
  txHash: string | null;
  completedAt: string;
}

// ── Price Quote ─────────────────────────────────────────

export interface PriceQuote {
  /** USDC price in USD (should be ~1.00) */
  usdcUsd: number;
  /** USD to fiat exchange rate */
  usdToFiat: number;
  /** Fiat currency code */
  fiatCurrency: string;
  /** Buy price per USDC in fiat (user pays this to buy USDC) */
  buyPrice: number;
  /** Sell price per USDC in fiat (user receives this when selling USDC) */
  sellPrice: number;
  /** Mid-market price (no spread) */
  midPrice: number;
  /** Commission rate (e.g. 0.001 = 0.1%) */
  commissionRate: number;
  /** Timestamp of the quote */
  timestamp: number;
}

// ── ERC-8004 ────────────────────────────────────────────

export interface AgentRegistration {
  type: string;
  name: string;
  description: string;
  image: string;
  services: AgentService[];
  x402Support: boolean;
  active: boolean;
  registrations: AgentRegistryEntry[];
  supportedTrust: string[];
}

export interface AgentService {
  name: string;
  endpoint: string;
  version?: string;
}

export interface AgentRegistryEntry {
  agentId: number;
  agentRegistry: string;
}

export interface ReputationFeedback {
  agentId: number;
  value: number;
  valueDecimals: number;
  tag1: string;
  tag2: string;
  endpoint: string;
  feedbackURI: string;
  feedbackHash: string;
}

// ── Config ──────────────────────────────────────────────

export interface AppConfig {
  telegram: {
    botToken: string;
    operatorChatId: number;
  };
  wallet: {
    awalEmail: string;
  };
  pricing: {
    coingeckoApiKey: string;
    defaultFiatCurrency: string;
    commissionRate: number;
  };
  reputation: {
    baseRpcUrl: string;
    agentPrivateKey: string;
    identityRegistryAddress: string;
    reputationRegistryAddress: string;
    agentId: number;
  };
  database: {
    path: string;
  };
  logLevel: string;
  operatorBankInfo: string;
}
