// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IFeeManager} from "./IFeeManager.sol";

interface IVaultFactory {
    function feeManager() external view returns (IFeeManager);

    /// @notice Guarded-launch cap on a vault's native token balance after a plain deposit.
    function maxVaultNativeBalance() external view returns (uint256);
}
