import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  calculateFiatAmount,
  calculateCommission,
  calculateNetUsdc,
  formatFiat,
  formatUsdc,
  formatQuoteSummary,
  getQuote,
} from "../../src/services/price.js";
import type { PriceQuote } from "../../src/types/index.js";

describe("Price Service", () => {
  describe("calculateFiatAmount", () => {
    it("should calculate fiat amount correctly", () => {
      expect(calculateFiatAmount(100, 4200)).toBe(420000);
      expect(calculateFiatAmount(50, 4200)).toBe(210000);
      expect(calculateFiatAmount(1, 4200.50)).toBe(4200.50);
    });

    it("should round to 2 decimal places", () => {
      expect(calculateFiatAmount(3, 4200.333)).toBe(12601);
    });
  });

  describe("calculateCommission", () => {
    it("should calculate 0.1% commission", () => {
      expect(calculateCommission(100, 0.001)).toBe(0.1);
      expect(calculateCommission(1000, 0.001)).toBe(1);
      expect(calculateCommission(50, 0.001)).toBe(0.05);
    });

    it("should handle zero commission rate", () => {
      expect(calculateCommission(100, 0)).toBe(0);
    });
  });

  describe("calculateNetUsdc", () => {
    it("should subtract commission from amount", () => {
      expect(calculateNetUsdc(100, 0.001)).toBe(99.9);
      expect(calculateNetUsdc(1000, 0.001)).toBe(999);
    });
  });

  describe("formatUsdc", () => {
    it("should format USDC amounts", () => {
      expect(formatUsdc(100)).toBe("100.00 USDC");
      expect(formatUsdc(99.9)).toBe("99.90 USDC");
      expect(formatUsdc(0.01)).toBe("0.01 USDC");
    });
  });

  describe("formatQuoteSummary", () => {
    it("should format a quote into readable text", () => {
      const quote: PriceQuote = {
        usdcUsd: 1.0,
        usdToFiat: 4200,
        fiatCurrency: "COP",
        buyPrice: 4204.20,
        sellPrice: 4195.80,
        midPrice: 4200,
        commissionRate: 0.001,
        timestamp: 1700000000000,
      };

      const summary = formatQuoteSummary(quote);
      expect(summary).toContain("USDC/COP");
      expect(summary).toContain("Buy:");
      expect(summary).toContain("Sell:");
      expect(summary).toContain("0.1%");
    });
  });

  describe("getQuote", () => {
    beforeEach(() => {
      vi.restoreAllMocks();
    });

    it("should fetch quote from CoinGecko and apply spread", async () => {
      // Mock fetch
      const mockResponse = {
        "usd-coin": {
          usd: 1.0,
          cop: 4200,
        },
      };

      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
        ok: true,
        json: async () => mockResponse,
      } as Response);

      const quote = await getQuote("COP", 0.001);

      expect(quote.usdcUsd).toBe(1.0);
      expect(quote.midPrice).toBe(4200);
      expect(quote.buyPrice).toBeGreaterThan(4200);
      expect(quote.sellPrice).toBeLessThan(4200);
      expect(quote.buyPrice).toBeCloseTo(4204.20, 1);
      expect(quote.sellPrice).toBeCloseTo(4195.80, 1);
      expect(quote.fiatCurrency).toBe("COP");
      expect(quote.commissionRate).toBe(0.001);
    });

    it("should throw on unsupported currency", async () => {
      await expect(getQuote("XYZ", 0.001)).rejects.toThrow("Unsupported fiat currency");
    });

    it("should throw on API error", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
        ok: false,
        status: 429,
        statusText: "Too Many Requests",
      } as Response);

      await expect(getQuote("COP", 0.001)).rejects.toThrow("CoinGecko API error");
    });
  });
});
