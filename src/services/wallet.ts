import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const AWAL_CMD = "npx";
const AWAL_ARGS = ["awal@latest"];

/**
 * Execute an awal CLI command and return stdout.
 */
async function runAwal(args: string[]): Promise<string> {
  try {
    const { stdout } = await execFileAsync(AWAL_CMD, [...AWAL_ARGS, ...args], {
      timeout: 60_000,
      env: { ...process.env },
    });
    return stdout.trim();
  } catch (error) {
    const err = error as Error & { stderr?: string };
    throw new Error(
      `awal command failed: ${args.join(" ")}\n${err.stderr ?? err.message}`,
    );
  }
}

/**
 * Execute an awal command and parse JSON output.
 */
async function runAwalJson<T>(args: string[]): Promise<T> {
  const output = await runAwal([...args, "--json"]);
  try {
    return JSON.parse(output) as T;
  } catch {
    throw new Error(`Failed to parse awal JSON output: ${output}`);
  }
}

// ── Wallet Operations ───────────────────────────────────

export interface WalletStatus {
  authenticated: boolean;
  email?: string;
  address?: string;
}

/**
 * Check wallet authentication status.
 */
export async function getStatus(): Promise<WalletStatus> {
  try {
    const output = await runAwal(["status"]);
    const authenticated =
      !output.includes("Not authenticated") &&
      !output.includes("not authenticated");
    // Try to parse address from output
    const addressMatch = output.match(/0x[a-fA-F0-9]{40}/);
    return {
      authenticated,
      address: addressMatch?.[0],
    };
  } catch {
    return { authenticated: false };
  }
}

/**
 * Get wallet address.
 */
export async function getAddress(): Promise<string> {
  const output = await runAwal(["address"]);
  const match = output.match(/0x[a-fA-F0-9]{40}/);
  if (!match) {
    throw new Error(`Could not parse wallet address from output: ${output}`);
  }
  return match[0];
}

/**
 * Get wallet balance.
 */
export async function getBalance(): Promise<string> {
  return runAwal(["balance"]);
}

export interface SendResult {
  success: boolean;
  txHash?: string;
  error?: string;
}

/**
 * Send USDC to an address or ENS name.
 */
export async function sendUsdc(
  amount: number,
  to: string,
): Promise<SendResult> {
  try {
    const output = await runAwal(["send", String(amount), to]);
    // Try to extract tx hash from output
    const txMatch = output.match(/0x[a-fA-F0-9]{64}/);
    return {
      success: true,
      txHash: txMatch?.[0],
    };
  } catch (error) {
    return {
      success: false,
      error: (error as Error).message,
    };
  }
}

export interface TradeResult {
  success: boolean;
  txHash?: string;
  error?: string;
}

/**
 * Trade tokens on Base.
 */
export async function trade(
  amount: number,
  from: string,
  to: string,
  slippage?: number,
): Promise<TradeResult> {
  try {
    const args = ["trade", String(amount), from, to];
    if (slippage) {
      args.push("--slippage", String(slippage));
    }
    const output = await runAwal(args);
    const txMatch = output.match(/0x[a-fA-F0-9]{64}/);
    return {
      success: true,
      txHash: txMatch?.[0],
    };
  } catch (error) {
    return {
      success: false,
      error: (error as Error).message,
    };
  }
}

/**
 * Authenticate the wallet via email OTP.
 * Note: this starts the auth flow; OTP must be entered separately.
 */
export async function authenticate(email: string): Promise<string> {
  return runAwal(["auth", "login", email]);
}

/**
 * Open the wallet companion UI (for funding).
 */
export async function showWalletUI(): Promise<string> {
  return runAwal(["show"]);
}
