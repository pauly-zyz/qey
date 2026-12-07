// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";

interface IMinDelay {
    function getMinDelay() external view returns (uint256);
}

/// @title TimelockOwned
/// @notice Ownable2Step whose owner must always be a timelock (e.g. OpenZeppelin
///         TimelockController controlled by a multisig) with a minimum delay of at least 48 hours.
abstract contract TimelockOwned is Ownable2Step {
    uint256 public constant MIN_TIMELOCK_DELAY = 48 hours;

    error OwnerNotTimelock(address account);

    constructor(address timelock) Ownable(timelock) {
        _requireTimelock(timelock);
    }

    function transferOwnership(address newOwner) public override onlyOwner {
        _requireTimelock(newOwner);
        super.transferOwnership(newOwner);
    }

    /// @dev Renouncing would freeze fee parameters forever; disallowed.
    function renounceOwnership() public view override onlyOwner {
        revert OwnerNotTimelock(address(0));
    }

    function _requireTimelock(address account) internal view {
        if (account.code.length == 0) revert OwnerNotTimelock(account);
        try IMinDelay(account).getMinDelay() returns (uint256 d) {
            if (d < MIN_TIMELOCK_DELAY) revert OwnerNotTimelock(account);
        } catch {
            revert OwnerNotTimelock(account);
        }
    }
}
