# p2pai - P2P Trading Agent

A Telegram-based P2P crypto-fiat trading agent that handles buy/sell orders for USDC on Base, with on-chain reputation via ERC-8004.

## How it works

The agent acts as a P2P arbitrageur with its own wallet (Coinbase Agentic Wallet on Base). Users interact via Telegram to buy or sell USDC against local fiat currencies (COP, ARS, MXN, etc.) at a 0.1% commission.

### Buy flow (user buys USDC, sends fiat)

1. User asks the bot to buy USDC
2. Bot quotes CoinGecko rate + 0.1% spread
3. User sends fiat to operator's bank account
4. User presses **Paid** in Telegram
5. Operator confirms receipt
6. Bot sends USDC to user's Base wallet
7. Reputation feedback recorded on-chain (ERC-8004)

### Sell flow (user sells USDC, receives fiat)

1. User asks the bot to sell USDC
2. Bot quotes CoinGecko rate - 0.1% spread
3. User sends USDC to bot's Base wallet
4. Bot detects incoming transaction
5. Operator sends fiat to user's bank
6. User presses **Received** in Telegram
7. Reputation feedback recorded on-chain (ERC-8004)

## Tech stack

- **Runtime**: Node.js 22+ / TypeScript
- **Telegram Bot**: grammY framework
- **Wallet**: Coinbase Agentic Wallet (`awal` CLI) on Base
- **Price feed**: CoinGecko API
- **Database**: SQLite via better-sqlite3
- **Reputation**: ERC-8004 Identity + Reputation Registries on Base

## Setup

```bash
# Install dependencies
npm install

# Copy and configure environment
cp .env.example .env
# Edit .env with your values

# Authenticate awal wallet
npx awal@latest auth login <your-email>

# Initialize database
npm run db:migrate

# Start the bot
npm run dev
```

## Commands

| Command | Description |
|---------|-------------|
| `/start` | Welcome message and menu |
| `/price` | Current USDC buy/sell prices |
| `/buy <amount>` | Create a buy order |
| `/sell <amount>` | Create a sell order |
| `/orders` | List your active orders |
| `/status <id>` | Check order status |
| `/reputation` | View agent reputation |
| `/help` | Show all commands |

## Project structure

```
src/
  index.ts           # Entry point
  config.ts          # Environment configuration
  bot/               # Telegram bot (grammY)
  services/          # Business logic
  db/                # SQLite schema + queries
  types/             # TypeScript types
contracts/           # ERC-8004 interfaces (reference)
```

## License

MIT
