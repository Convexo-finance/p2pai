import { ethers } from "ethers";
import type { AgentRegistration } from "../types/index.js";

// ── ERC-8004 Identity Registry ABI (minimal) ────────────

const IDENTITY_REGISTRY_ABI = [
  // Register a new agent
  "function register(string agentURI) external returns (uint256 agentId)",
  "function register(string agentURI, tuple(string metadataKey, bytes metadataValue)[] metadata) external returns (uint256 agentId)",
  "function register() external returns (uint256 agentId)",
  // Update agentURI
  "function setAgentURI(uint256 agentId, string newURI) external",
  // Read
  "function tokenURI(uint256 tokenId) external view returns (string)",
  "function ownerOf(uint256 tokenId) external view returns (address)",
  "function getAgentWallet(uint256 agentId) external view returns (address)",
  // Metadata
  "function getMetadata(uint256 agentId, string metadataKey) external view returns (bytes)",
  "function setMetadata(uint256 agentId, string metadataKey, bytes metadataValue) external",
  // Events
  "event Registered(uint256 indexed agentId, string agentURI, address indexed owner)",
  "event URIUpdated(uint256 indexed agentId, string newURI, address indexed updatedBy)",
];

// ── ERC-8004 Reputation Registry ABI (minimal) ──────────

const REPUTATION_REGISTRY_ABI = [
  // Give feedback
  "function giveFeedback(uint256 agentId, int128 value, uint8 valueDecimals, string tag1, string tag2, string endpoint, string feedbackURI, bytes32 feedbackHash) external",
  // Revoke feedback
  "function revokeFeedback(uint256 agentId, uint64 feedbackIndex) external",
  // Read
  "function getSummary(uint256 agentId, address[] clientAddresses, string tag1, string tag2) external view returns (uint64 count, int128 summaryValue, uint8 summaryValueDecimals)",
  "function readFeedback(uint256 agentId, address clientAddress, uint64 feedbackIndex) external view returns (int128 value, uint8 valueDecimals, string tag1, string tag2, bool isRevoked)",
  "function getClients(uint256 agentId) external view returns (address[])",
  "function getLastIndex(uint256 agentId, address clientAddress) external view returns (uint64)",
  // Events
  "event NewFeedback(uint256 indexed agentId, address indexed clientAddress, uint64 feedbackIndex, int128 value, uint8 valueDecimals, string indexed indexedTag1, string tag1, string tag2, string endpoint, string feedbackURI, bytes32 feedbackHash)",
  "event FeedbackRevoked(uint256 indexed agentId, address indexed clientAddress, uint64 indexed feedbackIndex)",
];

// ── Reputation Service ──────────────────────────────────

export interface ReputationConfig {
  rpcUrl: string;
  privateKey: string;
  identityRegistryAddress: string;
  reputationRegistryAddress: string;
  agentId: number;
}

export class ReputationService {
  private provider: ethers.JsonRpcProvider;
  private signer: ethers.Wallet;
  private identityRegistry: ethers.Contract;
  private reputationRegistry: ethers.Contract;
  private agentId: number;
  private isConfigured: boolean;

  constructor(config: ReputationConfig) {
    this.agentId = config.agentId;
    this.isConfigured = !!(
      config.privateKey &&
      config.identityRegistryAddress &&
      config.reputationRegistryAddress
    );

    this.provider = new ethers.JsonRpcProvider(config.rpcUrl);
    this.signer = new ethers.Wallet(
      config.privateKey || ethers.hexlify(ethers.randomBytes(32)),
      this.provider,
    );

    this.identityRegistry = new ethers.Contract(
      config.identityRegistryAddress || ethers.ZeroAddress,
      IDENTITY_REGISTRY_ABI,
      this.signer,
    );

    this.reputationRegistry = new ethers.Contract(
      config.reputationRegistryAddress || ethers.ZeroAddress,
      REPUTATION_REGISTRY_ABI,
      this.signer,
    );
  }

  /**
   * Check if the reputation service is properly configured.
   */
  get configured(): boolean {
    return this.isConfigured;
  }

  /**
   * Register a new agent in the Identity Registry.
   * Returns the minted agentId (ERC-721 tokenId).
   */
  async registerAgent(agentURI: string): Promise<number> {
    if (!this.isConfigured) {
      throw new Error("Reputation service not configured");
    }

    const tx = await this.identityRegistry["register(string)"](agentURI);
    const receipt = await tx.wait();

    // Parse agentId from Registered event
    const event = receipt.logs.find(
      (log: ethers.Log) => {
        try {
          const parsed = this.identityRegistry.interface.parseLog({
            topics: log.topics as string[],
            data: log.data,
          });
          return parsed?.name === "Registered";
        } catch {
          return false;
        }
      },
    );

    if (event) {
      const parsed = this.identityRegistry.interface.parseLog({
        topics: event.topics as string[],
        data: event.data,
      });
      this.agentId = Number(parsed?.args[0]);
      return this.agentId;
    }

    throw new Error("Failed to parse agent registration event");
  }

  /**
   * Update the agent's registration URI.
   */
  async updateAgentURI(newURI: string): Promise<string> {
    if (!this.isConfigured) {
      throw new Error("Reputation service not configured");
    }

    const tx = await this.identityRegistry.setAgentURI(this.agentId, newURI);
    const receipt = await tx.wait();
    return receipt.hash;
  }

  /**
   * Get the agent's current registration URI.
   */
  async getAgentURI(): Promise<string> {
    if (!this.isConfigured) {
      throw new Error("Reputation service not configured");
    }

    return this.identityRegistry.tokenURI(this.agentId);
  }

  /**
   * Submit trade feedback to the Reputation Registry.
   *
   * @param value - Feedback value (e.g. 1 for success, 0 for failure)
   * @param tag1 - Primary tag (e.g. "tradeSuccess", "tradeDispute")
   * @param tag2 - Secondary tag (e.g. "BUY", "SELL")
   * @param feedbackURI - Optional IPFS URI with detailed feedback
   */
  async submitFeedback(
    value: number,
    tag1: string,
    tag2: string = "",
    feedbackURI: string = "",
    feedbackHash: string = ethers.ZeroHash,
  ): Promise<string> {
    if (!this.isConfigured) {
      throw new Error("Reputation service not configured");
    }

    const tx = await this.reputationRegistry.giveFeedback(
      this.agentId,
      value,
      0, // valueDecimals
      tag1,
      tag2,
      "", // endpoint
      feedbackURI,
      feedbackHash,
    );
    const receipt = await tx.wait();
    return receipt.hash;
  }

  /**
   * Get reputation summary for the agent.
   * Requires providing client addresses for Sybil resistance.
   */
  async getReputationSummary(
    clientAddresses: string[],
    tag1: string = "",
    tag2: string = "",
  ): Promise<{ count: number; summaryValue: number; summaryValueDecimals: number }> {
    if (!this.isConfigured) {
      throw new Error("Reputation service not configured");
    }

    const [count, summaryValue, summaryValueDecimals] =
      await this.reputationRegistry.getSummary(
        this.agentId,
        clientAddresses,
        tag1,
        tag2,
      );

    return {
      count: Number(count),
      summaryValue: Number(summaryValue),
      summaryValueDecimals: Number(summaryValueDecimals),
    };
  }

  /**
   * Get list of clients who have given feedback.
   */
  async getClients(): Promise<string[]> {
    if (!this.isConfigured) {
      throw new Error("Reputation service not configured");
    }

    return this.reputationRegistry.getClients(this.agentId);
  }

  /**
   * Build the agent registration file conforming to ERC-8004.
   */
  buildRegistrationFile(
    name: string,
    description: string,
    image: string,
    telegramEndpoint: string,
    walletAddress: string,
    chainId: number = 8453, // Base mainnet
  ): AgentRegistration {
    return {
      type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
      name,
      description,
      image,
      services: [
        {
          name: "Telegram",
          endpoint: telegramEndpoint,
        },
        {
          name: "wallet",
          endpoint: `eip155:${chainId}:${walletAddress}`,
        },
      ],
      x402Support: false,
      active: true,
      registrations: [
        {
          agentId: this.agentId,
          agentRegistry: `eip155:${chainId}:${this.identityRegistry.target}`,
        },
      ],
      supportedTrust: ["reputation"],
    };
  }

  /**
   * Format reputation for display in Telegram.
   */
  async formatReputationMessage(): Promise<string> {
    if (!this.isConfigured) {
      return [
        "⭐ Agent Reputation (ERC-8004)",
        "",
        "Status: Not configured",
        "Configure IDENTITY_REGISTRY_ADDRESS and REPUTATION_REGISTRY_ADDRESS in .env",
      ].join("\n");
    }

    try {
      const clients = await this.getClients();

      if (clients.length === 0) {
        return [
          "⭐ Agent Reputation (ERC-8004)",
          "",
          `Agent ID: #${this.agentId}`,
          `Trades rated: 0`,
          "",
          "No feedback yet. Complete trades to build reputation!",
        ].join("\n");
      }

      const summary = await this.getReputationSummary(
        clients,
        "tradeSuccess",
      );

      const totalSummary = await this.getReputationSummary(clients);

      return [
        "⭐ Agent Reputation (ERC-8004)",
        "",
        `Agent ID: #${this.agentId}`,
        `Total feedback: ${totalSummary.count}`,
        `Successful trades: ${summary.summaryValue}`,
        `Success rate: ${totalSummary.count > 0 ? ((summary.summaryValue / totalSummary.count) * 100).toFixed(1) : 0}%`,
        `Unique clients: ${clients.length}`,
        "",
        `On-chain at: eip155:8453:${this.identityRegistry.target}`,
      ].join("\n");
    } catch (error) {
      return `⭐ Agent Reputation: Error fetching data - ${(error as Error).message}`;
    }
  }
}
