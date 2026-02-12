import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import Database from "better-sqlite3";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

// Mock wallet module at the top level for ESM compatibility
vi.mock("../../src/services/wallet.js", () => ({
  sendUsdc: vi.fn(),
  getAddress: vi.fn().mockResolvedValue("0xBotWalletAddress"),
}));

import * as escrow from "../../src/services/escrow.js";
import * as wallet from "../../src/services/wallet.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

function createTestDb(): Database.Database {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  const schema = readFileSync(
    resolve(__dirname, "../../src/db/schema.sql"),
    "utf-8",
  );
  db.exec(schema);
  return db;
}

function seedUser(db: Database.Database, telegramId: number = 12345) {
  db.prepare(
    "INSERT OR IGNORE INTO users (telegram_id, telegram_username) VALUES (?, ?)",
  ).run(telegramId, "testuser");
}

function seedOrder(
  db: Database.Database,
  overrides: Partial<{
    userId: number;
    side: string;
    status: string;
    walletAddress: string;
    bankInfo: string;
  }> = {},
): number {
  const userId = overrides.userId ?? 12345;
  seedUser(db, userId);

  const result = db
    .prepare(
      `INSERT INTO orders (user_id, side, amount_usdc, fiat_currency, price_per_usdc,
        fiat_amount, commission_usdc, net_usdc, status, wallet_address, bank_info)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      userId,
      overrides.side ?? "BUY",
      100,
      "COP",
      4204.2,
      420420,
      0.1,
      99.9,
      overrides.status ?? "PAID",
      overrides.walletAddress ?? "0x1234567890abcdef1234567890abcdef12345678",
      overrides.bankInfo ?? "Bancolombia 123456789",
    );
  return Number(result.lastInsertRowid);
}

describe("Escrow Service", () => {
  let db: Database.Database;

  beforeEach(() => {
    db = createTestDb();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    db.close();
  });

  describe("releaseBuyOrder", () => {
    it("should release USDC for a BUY order when wallet send succeeds", async () => {
      const orderId = seedOrder(db, { side: "BUY", status: "PAID" });

      // Configure the mock return value
      vi.mocked(wallet.sendUsdc).mockResolvedValueOnce({
        success: true,
        txHash: "0xdeadbeef",
      });

      const result = await escrow.releaseBuyOrder(db, orderId);

      expect(result.success).toBe(true);
      expect(result.netUsdc).toBe(99.9);

      // Verify order is COMPLETE
      const order = db
        .prepare("SELECT * FROM orders WHERE id = ?")
        .get(orderId) as Record<string, unknown>;
      expect(order.status).toBe("COMPLETE");

      // Verify trade record exists
      const trade = db
        .prepare("SELECT * FROM trades WHERE order_id = ?")
        .get(orderId) as Record<string, unknown>;
      expect(trade).toBeDefined();
    });

    it("should reject if order is not BUY", async () => {
      const orderId = seedOrder(db, { side: "SELL", status: "PAID" });
      await expect(escrow.releaseBuyOrder(db, orderId)).rejects.toThrow(
        "not a BUY order",
      );
    });

    it("should reject if order is not in PAID status", async () => {
      const orderId = seedOrder(db, { side: "BUY", status: "OPEN" });
      await expect(escrow.releaseBuyOrder(db, orderId)).rejects.toThrow(
        "expected PAID",
      );
    });

    it("should reject if buyer has no wallet", async () => {
      const orderId = seedOrder(db, {
        side: "BUY",
        status: "PAID",
        walletAddress: "",
      });
      // Manually clear the wallet address
      db.prepare("UPDATE orders SET wallet_address = NULL WHERE id = ?").run(
        orderId,
      );

      await expect(escrow.releaseBuyOrder(db, orderId)).rejects.toThrow(
        "no wallet address",
      );
    });
  });

  describe("startSellRelease", () => {
    it("should transition SELL order to RELEASING", () => {
      const orderId = seedOrder(db, { side: "SELL", status: "PAID" });

      const result = escrow.startSellRelease(db, orderId);

      expect(result.netUsdc).toBe(99.9);
      expect(result.fiatCurrency).toBe("COP");

      const order = db
        .prepare("SELECT * FROM orders WHERE id = ?")
        .get(orderId) as Record<string, unknown>;
      expect(order.status).toBe("RELEASING");
    });

    it("should reject if not SELL order", () => {
      const orderId = seedOrder(db, { side: "BUY", status: "PAID" });
      expect(() => escrow.startSellRelease(db, orderId)).toThrow(
        "not a SELL order",
      );
    });
  });

  describe("completeSellOrder", () => {
    it("should complete a SELL order in RELEASING status", () => {
      const orderId = seedOrder(db, { side: "SELL", status: "PAID" });
      // First transition to RELEASING
      escrow.startSellRelease(db, orderId);
      // Then complete
      escrow.completeSellOrder(db, orderId);

      const order = db
        .prepare("SELECT * FROM orders WHERE id = ?")
        .get(orderId) as Record<string, unknown>;
      expect(order.status).toBe("COMPLETE");
    });
  });

  describe("disputeEscrow", () => {
    it("should dispute a PAID order", () => {
      const orderId = seedOrder(db, { status: "PAID" });
      escrow.disputeEscrow(db, orderId);

      const order = db
        .prepare("SELECT * FROM orders WHERE id = ?")
        .get(orderId) as Record<string, unknown>;
      expect(order.status).toBe("DISPUTED");
    });
  });

  describe("cancelEscrow", () => {
    it("should cancel a MATCHED order", () => {
      const orderId = seedOrder(db, { status: "MATCHED" });
      escrow.cancelEscrow(db, orderId);

      const order = db
        .prepare("SELECT * FROM orders WHERE id = ?")
        .get(orderId) as Record<string, unknown>;
      expect(order.status).toBe("CANCELLED");
    });
  });

  describe("getEscrowSummary", () => {
    it("should format order summary correctly", () => {
      const order = {
        id: 1,
        side: "BUY",
        status: "PAID",
        amount_usdc: 100,
        net_usdc: 99.9,
        commission_usdc: 0.1,
        fiat_amount: 420420,
        fiat_currency: "COP",
        tx_hash: null,
      };

      const summary = escrow.getEscrowSummary(order);
      expect(summary).toContain("Order #1 - BUY");
      expect(summary).toContain("Status: PAID");
      expect(summary).toContain("100.00 USDC");
    });
  });
});
