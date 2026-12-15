// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Fee hook used by VaultFactory (vault creation) and AgentVault (keyset refill).
interface IFeeManager {
    /// @notice Fee for creating a vault, in the native token (payWithQkey = false) or $QKEY (true).
    function quoteCreate(bool payWithQkey) external view returns (uint256);

    /// @notice Fee for registering a new agent keyset (refill).
    function quoteRefill(bool payWithQkey) external view returns (uint256);

    /// @notice $QKEY token address (address(0) until configured).
    function qkeyToken() external view returns (address);

    /// @notice Collects the creation fee. Native: exact msg.value. $QKEY: pulled from `payer`.
    function collectCreateFee(address payer, bool payWithQkey) external payable;

    /// @notice Collects the refill fee from the calling vault. Native: exact msg.value. $QKEY: pulled from msg.sender.
    function collectRefillFee(bool payWithQkey) external payable;
}
