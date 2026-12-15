// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IFeeManager} from "../../src/interfaces/IFeeManager.sol";

contract MockERC20 is ERC20 {
    constructor() ERC20("Mock", "MCK") {}

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

/// @dev Arbitrary call target used by agent-op tests.
contract MockTarget {
    uint256 public counter;
    uint256 public received;

    function ping(uint256 x) external payable returns (uint256) {
        counter += x;
        received += msg.value;
        return counter;
    }

    function fail() external pure {
        revert("nope");
    }

    function burnGas() external pure {
        while (true) {}
    }

    function bigReturn() external pure returns (bytes memory) {
        return new bytes(10_000);
    }
}

/// @dev Calls back into the vault during an agent op (reentrancy probe).
contract ReentrantTarget {
    address public vault;
    bytes public payload;

    function arm(address vault_, bytes calldata payload_) external {
        vault = vault_;
        payload = payload_;
    }

    function attack() external {
        (bool ok, bytes memory ret) = vault.call(payload);
        if (!ok) {
            assembly {
                revert(add(ret, 32), mload(ret))
            }
        }
    }
}

contract RejectingReceiver {
    receive() external payable {
        revert("no");
    }
}

contract MockFeeManager is IFeeManager {
    uint256 public createNative;
    uint256 public createQkey;
    uint256 public refillNative;
    uint256 public refillQkey;
    address public qkeyToken;

    constructor(address qkey, uint256 ch, uint256 cq, uint256 rh, uint256 rq) {
        qkeyToken = qkey;
        createNative = ch;
        createQkey = cq;
        refillNative = rh;
        refillQkey = rq;
    }

    function quoteCreate(bool q) external view returns (uint256) {
        return q ? createQkey : createNative;
    }

    function quoteRefill(bool q) external view returns (uint256) {
        return q ? refillQkey : refillNative;
    }

    function collectCreateFee(address payer, bool q) external payable {
        if (q) IERC20(qkeyToken).transferFrom(payer, address(this), createQkey);
        else require(msg.value == createNative, "fee");
    }

    function collectRefillFee(bool q) external payable {
        if (q) IERC20(qkeyToken).transferFrom(msg.sender, address(this), refillQkey);
        else require(msg.value == refillNative, "fee");
    }
}
