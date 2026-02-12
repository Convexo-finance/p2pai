-- p2pai database schema

CREATE TABLE IF NOT EXISTS users (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  telegram_id     INTEGER UNIQUE NOT NULL,
  telegram_username TEXT,
  wallet_address  TEXT,
  bank_info       TEXT,
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_users_telegram_id ON users(telegram_id);

CREATE TABLE IF NOT EXISTS orders (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id         INTEGER NOT NULL REFERENCES users(telegram_id),
  side            TEXT NOT NULL CHECK (side IN ('BUY', 'SELL')),
  amount_usdc     REAL NOT NULL CHECK (amount_usdc > 0),
  fiat_currency   TEXT NOT NULL DEFAULT 'COP',
  price_per_usdc  REAL NOT NULL CHECK (price_per_usdc > 0),
  fiat_amount     REAL NOT NULL CHECK (fiat_amount > 0),
  commission_usdc REAL NOT NULL DEFAULT 0,
  net_usdc        REAL NOT NULL CHECK (net_usdc > 0),
  status          TEXT NOT NULL DEFAULT 'OPEN'
                  CHECK (status IN ('OPEN','MATCHED','PAID','RELEASING','COMPLETE','DISPUTED','CANCELLED')),
  wallet_address  TEXT,
  bank_info       TEXT,
  tx_hash         TEXT,
  message_id      INTEGER,
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_orders_user_id ON orders(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_side_status ON orders(side, status);

CREATE TABLE IF NOT EXISTS trades (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id        INTEGER NOT NULL UNIQUE REFERENCES orders(id),
  user_id         INTEGER NOT NULL REFERENCES users(telegram_id),
  side            TEXT NOT NULL CHECK (side IN ('BUY', 'SELL')),
  amount_usdc     REAL NOT NULL,
  fiat_currency   TEXT NOT NULL,
  fiat_amount     REAL NOT NULL,
  commission_usdc REAL NOT NULL,
  tx_hash         TEXT,
  completed_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_trades_user_id ON trades(user_id);
CREATE INDEX IF NOT EXISTS idx_trades_order_id ON trades(order_id);

-- Trigger to update the updated_at timestamp on orders
CREATE TRIGGER IF NOT EXISTS trg_orders_updated_at
AFTER UPDATE ON orders
FOR EACH ROW
BEGIN
  UPDATE orders SET updated_at = datetime('now') WHERE id = OLD.id;
END;

-- Trigger to update the updated_at timestamp on users
CREATE TRIGGER IF NOT EXISTS trg_users_updated_at
AFTER UPDATE ON users
FOR EACH ROW
BEGIN
  UPDATE users SET updated_at = datetime('now') WHERE id = OLD.id;
END;
