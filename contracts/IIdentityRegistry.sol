// SPDX-License-Identifier: MIT
// ERC-8004: Trustless Agents - Identity Registry Interface
// Reference: https://eips.ethereum.org/EIPS/eip-8004

pragma solidity ^0.8.20;

/**
 * @title IIdentityRegistry
 * @notice ERC-8004 Identity Registry interface.
 *         Uses ERC-721 with URIStorage for agent registration.
 */
interface IIdentityRegistry {
    struct MetadataEntry {
        string metadataKey;
        bytes metadataValue;
    }

    event Registered(uint256 indexed agentId, string agentURI, address indexed owner);
    event URIUpdated(uint256 indexed agentId, string newURI, address indexed updatedBy);
    event MetadataSet(
        uint256 indexed agentId,
        string indexed indexedMetadataKey,
        string metadataKey,
        bytes metadataValue
    );

    /// @notice Register a new agent with a URI and optional metadata.
    function register(string calldata agentURI, MetadataEntry[] calldata metadata) external returns (uint256 agentId);

    /// @notice Register a new agent with a URI.
    function register(string calldata agentURI) external returns (uint256 agentId);

    /// @notice Register a new agent (URI set later).
    function register() external returns (uint256 agentId);

    /// @notice Update the agent's registration URI.
    function setAgentURI(uint256 agentId, string calldata newURI) external;

    /// @notice Get agent metadata by key.
    function getMetadata(uint256 agentId, string memory metadataKey) external view returns (bytes memory);

    /// @notice Set agent metadata.
    function setMetadata(uint256 agentId, string memory metadataKey, bytes memory metadataValue) external;

    /// @notice Get the agent's payment wallet address.
    function getAgentWallet(uint256 agentId) external view returns (address);

    /// @notice Set the agent's payment wallet with signature verification.
    function setAgentWallet(uint256 agentId, address newWallet, uint256 deadline, bytes calldata signature) external;

    /// @notice Clear the agent's wallet.
    function unsetAgentWallet(uint256 agentId) external;
}
