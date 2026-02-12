import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import Database from "better-sqlite3";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { OrderStatus, OrderSide } from "../../src/types/index.js";
import * as orderService from "../../src/services/orders.js";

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

describe("Order Service", () => {
  let db: Database.Database;

  beforeEach(() => {
    db = createTestDb();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    db.close();
  });

  describe("placeOrder", () => {
    it("should create a BUY order with correct calculations", async () => {
      // Mock the price fetch
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          "usd-coin": { usd: 1.0, cop: 4200 },
        }),
      } as Response);

      const result = await orderService.placeOrder(db, {
        telegramId: 12345,
        telegramUsername: "testuser",
        side: OrderSide.BUY,
        amountUsdc: 100,
        fiatCurrency: "COP",
        commissionRate: 0.001,
      });

      expect(result.orderId).toBe(1);
      expect(result.side).toBe(OrderSide.BUY);
      expect(result.amountUsdc).toBe(100);
      expect(result.fiatCurrency).toBe("COP");
      expect(result.pricePerUsdc).toBeGreaterThan(4200); // buy price includes spread
      expect(result.commissionUsdc).toBeCloseTo(0.1, 4);
      expect(result.netUsdc).toBeCloseTo(99.9, 4);
      expect(result.status).toBe(OrderStatus.OPEN);
    });

    it("should create a SELL order", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          "usd-coin": { usd: 1.0, cop: 4200 },
        }),
      } as Response);

      const result = await orderService.placeOrder(db, {
        telegramId: 12345,
        telegramUsername: "testuser",
        side: OrderSide.SELL,
        amountUsdc: 50,
        fiatCurrency: "COP",
        commissionRate: 0.001,
      });

      expect(result.side).toBe(OrderSide.SELL);
      expect(result.amountUsdc).toBe(50);
      expect(result.pricePerUsdc).toBeLessThan(4200); // sell price below market
    });
  });

  describe("State Machine Transitions", () => {
    function seedOrder(status: string = "OPEN"): number {
      // Seed a user first
      db.prepare(
        "INSERT INTO users (telegram_id, telegram_username) VALUES (?, ?)",
      ).run(12345, "testuser");

      const result = db
        .prepare(
          `INSERT INTO orders (user_id, side, amount_usdc, fiat_currency, price_per_usdc,
            fiat_amount, commission_usdc, net_usdc, status)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(12345, "BUY", 100, "COP", 4204.2, 420420, 0.1, 99.9, status);
      return Number(result.lastInsertRowid);
    }

    it("should transition OPEN -> MATCHED", () => {
      const orderId = seedOrder("OPEN");
      const result = orderService.matchOrder(db, orderId);
      expect(result.status).toBe(OrderStatus.MATCHED);
    });

    it("should transition MATCHED -> PAID", () => {
      const orderId = seedOrder("MATCHED");
      const result = orderService.markPaid(db, orderId);
      expect(result.status).toBe(OrderStatus.PAID);
    });

    it("should transition PAID -> RELEASING", () => {
      const orderId = seedOrder("PAID");
      const result = orderService.markReleasing(db, orderId);
      expect(result.status).toBe(OrderStatus.RELEASING);
    });

    it("should transition RELEASING -> COMPLETE and create trade record", () => {
      const orderId = seedOrder("RELEASING");
      const result = orderService.completeOrder(db, orderId, "0xabc123");
      expect(result.status).toBe(OrderStatus.COMPLETE);

      // Verify trade record was created
      const trade = db
        .prepare("SELECT * FROM trades WHERE order_id = ?")
        .get(orderId) as Record<string, unknown>;
      expect(trade).toBeDefined();
      expect(trade.tx_hash).toBe("0xabc123");
    });

    it("should reject invalid transitions", () => {
      const orderId = seedOrder("OPEN");
      expect(() =>
        orderService.transitionOrder(db, orderId, OrderStatus.COMPLETE),
      ).toThrow("Invalid order transition");
    });

    it("should reject transition from COMPLETE", () => {
      const orderId = seedOrder("COMPLETE");
      expect(() =>
        orderService.transitionOrder(db, orderId, OrderStatus.OPEN),
      ).toThrow("Invalid order transition");
    });

    it("should allow OPEN -> CANCELLED", () => {
      const orderId = seedOrder("OPEN");
      const result = orderService.cancelOrder(db, orderId);
      expect(result.status).toBe(OrderStatus.CANCELLED);
    });

    it("should allow PAID -> DISPUTED", () => {
      const orderId = seedOrder("PAID");
      const result = orderService.disputeOrder(db, orderId);
      expect(result.status).toBe(OrderStatus.DISPUTED);
    });

    it("should allow DISPUTED -> COMPLETE (resolution)", () => {
      const orderId = seedOrder("DISPUTED");
      const result = orderService.completeOrder(db, orderId);
      expect(result.status).toBe(OrderStatus.COMPLETE);
    });

    it("should allow DISPUTED -> CANCELLED", () => {
      const orderId = seedOrder("DISPUTED");
      const result = orderService.cancelOrder(db, orderId);
      expect(result.status).toBe(OrderStatus.CANCELLED);
    });
  });

  describe("Query Functions", () => {
    function seedMultipleOrders() {
      db.prepare(
        "INSERT INTO users (telegram_id, telegram_username) VALUES (?, ?)",
      ).run(111, "user1");
      db.prepare(
        "INSERT INTO users (telegram_id, telegram_username) VALUES (?, ?)",
      ).run(222, "user2");

      db.prepare(
        `INSERT INTO orders (user_id, side, amount_usdc, fiat_currency, price_per_usdc,
          fiat_amount, commission_usdc, net_usdc, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(111, "BUY", 100, "COP", 4200, 420000, 0.1, 99.9, "OPEN");

      db.prepare(
        `INSERT INTO orders (user_id, side, amount_usdc, fiat_currency, price_per_usdc,
          fiat_amount, commission_usdc, net_usdc, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(222, "SELL", 50, "COP", 4195, 209750, 0.05, 49.95, "OPEN");

      db.prepare(
        `INSERT INTO orders (user_id, side, amount_usdc, fiat_currency, price_per_usdc,
          fiat_amount, commission_usdc, net_usdc, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(111, "BUY", 200, "COP", 4200, 840000, 0.2, 199.8, "COMPLETE");
    }

    it("should list open orders", () => {
      seedMultipleOrders();
      const openOrders = orderService.listOpenOrders(db);
      expect(openOrders).toHaveLength(2);
    });

    it("should filter open orders by side", () => {
      seedMultipleOrders();
      const buyOrders = orderService.listOpenOrders(db, OrderSide.BUY);
      expect(buyOrders).toHaveLength(1);
      expect(buyOrders[0].side).toBe("BUY");
    });

    it("should get user orders", () => {
      seedMultipleOrders();
      const user1Orders = orderService.getUserOrders(db, 111);
      expect(user1Orders).toHaveLength(2);
    });

    it("should get active orders (excluding COMPLETE and CANCELLED)", () => {
      seedMultipleOrders();
      const active = orderService.listActiveOrders(db);
      expect(active).toHaveLength(2); // 2 OPEN, 1 COMPLETE excluded
    });
  });
});
