import type { PriceQuote } from "../types/index.js";

const COINGECKO_BASE = "https://api.coingecko.com/api/v3";

/**
 * Supported fiat currencies for P2P trading.
 * CoinGecko uses lowercase currency codes.
 */
const SUPPORTED_FIAT: Record<string, string> = {
  COP: "cop",
  ARS: "ars",
  MXN: "mxn",
  BRL: "brl",
  PEN: "pen",
  CLP: "clp",
  USD: "usd",
  EUR: "eur",
};

interface CoinGeckoSimplePrice {
  usd: number;
  [fiat: string]: number;
}

/**
 * Fetch USDC price in USD and a target fiat currency from CoinGecko.
 */
async function fetchUsdcPrice(
  fiatCurrency: string,
  apiKey?: string,
): Promise<{ usdcUsd: number; usdcFiat: number }> {
  const fiatCode = SUPPORTED_FIAT[fiatCurrency.toUpperCase()];
  if (!fiatCode) {
    throw new Error(
      `Unsupported fiat currency: ${fiatCurrency}. Supported: ${Object.keys(SUPPORTED_FIAT).join(", ")}`,
    );
  }

  const vsCurrencies = `usd,${fiatCode}`;
  const url = `${COINGECKO_BASE}/simple/price?ids=usd-coin&vs_currencies=${vsCurrencies}`;

  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  if (apiKey) {
    headers["x-cg-demo-api-key"] = apiKey;
  }

  const response = await fetch(url, { headers });
  if (!response.ok) {
    throw new Error(
      `CoinGecko API error: ${response.status} ${response.statusText}`,
    );
  }

  const data = (await response.json()) as { "usd-coin": CoinGeckoSimplePrice };
  const prices = data["usd-coin"];

  if (!prices || !prices.usd) {
    throw new Error("CoinGecko returned unexpected data format");
  }

  return {
    usdcUsd: prices.usd,
    usdcFiat: prices[fiatCode] ?? prices.usd,
  };
}

/**
 * Get a full price quote with buy/sell prices including commission spread.
 *
 * - Buy price: mid-market * (1 + commissionRate) — user pays more fiat
 * - Sell price: mid-market * (1 - commissionRate) — user receives less fiat
 */
export async function getQuote(
  fiatCurrency: string,
  commissionRate: number,
  apiKey?: string,
): Promise<PriceQuote> {
  const { usdcUsd, usdcFiat } = await fetchUsdcPrice(fiatCurrency, apiKey);

  // Mid-market price: 1 USDC in fiat
  const midPrice = usdcFiat;

  // Apply spread
  const buyPrice = midPrice * (1 + commissionRate);
  const sellPrice = midPrice * (1 - commissionRate);

  // USD to fiat rate
  const usdToFiat = usdcFiat / usdcUsd;

  return {
    usdcUsd,
    usdToFiat,
    fiatCurrency: fiatCurrency.toUpperCase(),
    buyPrice,
    sellPrice,
    midPrice,
    commissionRate,
    timestamp: Date.now(),
  };
}

/**
 * Calculate the fiat amount for a USDC order.
 */
export function calculateFiatAmount(
  amountUsdc: number,
  pricePerUsdc: number,
): number {
  return Math.round(amountUsdc * pricePerUsdc * 100) / 100;
}

/**
 * Calculate commission in USDC.
 */
export function calculateCommission(
  amountUsdc: number,
  commissionRate: number,
): number {
  return Math.round(amountUsdc * commissionRate * 1e6) / 1e6;
}

/**
 * Calculate net USDC after commission.
 */
export function calculateNetUsdc(
  amountUsdc: number,
  commissionRate: number,
): number {
  return amountUsdc - calculateCommission(amountUsdc, commissionRate);
}

/**
 * Format a fiat amount for display (e.g. "420,000.00 COP").
 */
export function formatFiat(amount: number, currency: string): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency.toUpperCase(),
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

/**
 * Format USDC amount (e.g. "99.90 USDC").
 */
export function formatUsdc(amount: number): string {
  return `${amount.toFixed(2)} USDC`;
}

/**
 * Get a human-readable price summary.
 */
export function formatQuoteSummary(quote: PriceQuote): string {
  const lines = [
    `📊 USDC/${quote.fiatCurrency} Price`,
    ``,
    `Buy:  ${formatFiat(quote.buyPrice, quote.fiatCurrency)} per USDC`,
    `Sell: ${formatFiat(quote.sellPrice, quote.fiatCurrency)} per USDC`,
    `Mid:  ${formatFiat(quote.midPrice, quote.fiatCurrency)}`,
    ``,
    `Fee: ${(quote.commissionRate * 100).toFixed(1)}%`,
    `Updated: ${new Date(quote.timestamp).toLocaleTimeString()}`,
  ];
  return lines.join("\n");
}
