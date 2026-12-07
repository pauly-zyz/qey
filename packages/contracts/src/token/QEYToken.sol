// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @title QEYToken (TESTNET ONLY)
/// @notice Minimal mintable test token standing in for $QEY on testnets and local devnets.
/// @dev NOT for mainnet: the real $QEY address is configured later in FeeManager (it may be a token
///      launched elsewhere). Deployment scripts refuse to deploy this contract on mainnet chain IDs.
contract QEYToken is ERC20, ERC20Burnable, ERC20Permit, Ownable {
    constructor(address owner_) ERC20("QEY Test Token", "tQEY") ERC20Permit("QEY Test Token") Ownable(owner_) {}

    function mint(address to, uint256 amount) external onlyOwner {
        _mint(to, amount);
    }
}
