import Database from "better-sqlite3";
import { readFileSync } from "node:fs";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

let db: Database.Database | null = null;

const __dirname = dirname(fileURLToPath(import.meta.url));

export function getDb(dbPath: string): Database.Database {
  if (db) return db;

  // Ensure directory exists
  mkdirSync(dirname(resolve(dbPath)), { recursive: true });

  db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");

  return db;
}

export function initializeDb(dbPath: string): Database.Database {
  const database = getDb(dbPath);

  const schemaPath = resolve(__dirname, "schema.sql");
  const schema = readFileSync(schemaPath, "utf-8");
  database.exec(schema);

  return database;
}

export function closeDb(): void {
  if (db) {
    db.close();
    db = null;
  }
}

// ── User Queries ────────────────────────────────────────

export function upsertUser(
  database: Database.Database,
  telegramId: number,
  telegramUsername: string | null,
): void {
  const stmt = database.prepare(`
    INSERT INTO users (telegram_id, telegram_username)
    VALUES (?, ?)
    ON CONFLICT(telegram_id) DO UPDATE SET
      telegram_username = excluded.telegram_username
  `);
  stmt.run(telegramId, telegramUsername);
}

export function getUserByTelegramId(
  database: Database.Database,
  telegramId: number,
) {
  return database
    .prepare("SELECT * FROM users WHERE telegram_id = ?")
    .get(telegramId) as Record<string, unknown> | undefined;
}

export function updateUserWallet(
  database: Database.Database,
  telegramId: number,
  walletAddress: string,
): void {
  database
    .prepare("UPDATE users SET wallet_address = ? WHERE telegram_id = ?")
    .run(walletAddress, telegramId);
}

export function updateUserBank(
  database: Database.Database,
  telegramId: number,
  bankInfo: string,
): void {
  database
    .prepare("UPDATE users SET bank_info = ? WHERE telegram_id = ?")
    .run(bankInfo, telegramId);
}

// ── Order Queries ───────────────────────────────────────

export function createOrder(
  database: Database.Database,
  params: {
    userId: number;
    side: string;
    amountUsdc: number;
    fiatCurrency: string;
    pricePerUsdc: number;
    fiatAmount: number;
    commissionUsdc: number;
    netUsdc: number;
    walletAddress: string | null;
    bankInfo: string | null;
  },
): number {
  const stmt = database.prepare(`
    INSERT INTO orders (user_id, side, amount_usdc, fiat_currency, price_per_usdc,
                        fiat_amount, commission_usdc, net_usdc, wallet_address, bank_info)
    VALUES (@userId, @side, @amountUsdc, @fiatCurrency, @pricePerUsdc,
            @fiatAmount, @commissionUsdc, @netUsdc, @walletAddress, @bankInfo)
  `);
  const result = stmt.run(params);
  return Number(result.lastInsertRowid);
}

export function getOrderById(database: Database.Database, orderId: number) {
  return database.prepare("SELECT * FROM orders WHERE id = ?").get(orderId) as
    | Record<string, unknown>
    | undefined;
}

export function getOrdersByUser(
  database: Database.Database,
  telegramId: number,
) {
  return database
    .prepare(
      "SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 20",
    )
    .all(telegramId) as Record<string, unknown>[];
}

export function getActiveOrders(database: Database.Database) {
  return database
    .prepare(
      "SELECT * FROM orders WHERE status IN ('OPEN', 'MATCHED', 'PAID', 'RELEASING') ORDER BY created_at DESC",
    )
    .all() as Record<string, unknown>[];
}

export function getOpenOrders(database: Database.Database, side?: string) {
  if (side) {
    return database
      .prepare(
        "SELECT * FROM orders WHERE status = 'OPEN' AND side = ? ORDER BY created_at DESC",
      )
      .all(side) as Record<string, unknown>[];
  }
  return database
    .prepare(
      "SELECT * FROM orders WHERE status = 'OPEN' ORDER BY created_at DESC",
    )
    .all() as Record<string, unknown>[];
}

export function updateOrderStatus(
  database: Database.Database,
  orderId: number,
  status: string,
): void {
  database
    .prepare("UPDATE orders SET status = ? WHERE id = ?")
    .run(status, orderId);
}

export function updateOrderTxHash(
  database: Database.Database,
  orderId: number,
  txHash: string,
): void {
  database
    .prepare("UPDATE orders SET tx_hash = ? WHERE id = ?")
    .run(txHash, orderId);
}

export function updateOrderMessageId(
  database: Database.Database,
  orderId: number,
  messageId: number,
): void {
  database
    .prepare("UPDATE orders SET message_id = ? WHERE id = ?")
    .run(messageId, orderId);
}

// ── Trade Queries ───────────────────────────────────────

export function createTrade(
  database: Database.Database,
  params: {
    orderId: number;
    userId: number;
    side: string;
    amountUsdc: number;
    fiatCurrency: string;
    fiatAmount: number;
    commissionUsdc: number;
    txHash: string | null;
  },
): number {
  const stmt = database.prepare(`
    INSERT INTO trades (order_id, user_id, side, amount_usdc, fiat_currency,
                        fiat_amount, commission_usdc, tx_hash)
    VALUES (@orderId, @userId, @side, @amountUsdc, @fiatCurrency,
            @fiatAmount, @commissionUsdc, @txHash)
  `);
  const result = stmt.run(params);
  return Number(result.lastInsertRowid);
}

export function getTradesByUser(
  database: Database.Database,
  telegramId: number,
) {
  return database
    .prepare(
      "SELECT * FROM trades WHERE user_id = ? ORDER BY completed_at DESC LIMIT 50",
    )
    .all(telegramId) as Record<string, unknown>[];
}

export function getTradeStats(database: Database.Database) {
  return database
    .prepare(
      `SELECT
        COUNT(*) as total_trades,
        SUM(amount_usdc) as total_volume_usdc,
        SUM(commission_usdc) as total_commission_usdc,
        SUM(CASE WHEN side = 'BUY' THEN 1 ELSE 0 END) as buy_count,
        SUM(CASE WHEN side = 'SELL' THEN 1 ELSE 0 END) as sell_count
      FROM trades`,
    )
    .get() as Record<string, unknown>;
}
