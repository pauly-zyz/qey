// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Fee hook used by VaultFactory (vault creation) and AgentVault (keyset refill).
interface IFeeManager {
    /// @notice Fee for creating a vault, in HYPE (payWithQey = false) or $QEY (true).
    function quoteCreate(bool payWithQey) external view returns (uint256);

    /// @notice Fee for registering a new agent keyset (refill).
    function quoteRefill(bool payWithQey) external view returns (uint256);

    /// @notice $QEY token address (address(0) until configured).
    function qeyToken() external view returns (address);

    /// @notice Collects the creation fee. HYPE: exact msg.value. $QEY: pulled from `payer`.
    function collectCreateFee(address payer, bool payWithQey) external payable;

    /// @notice Collects the refill fee from the calling vault. HYPE: exact msg.value. $QEY: pulled from msg.sender.
    function collectRefillFee(bool payWithQey) external payable;
}
