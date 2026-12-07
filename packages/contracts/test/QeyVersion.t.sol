// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {QeyVersion} from "../src/QeyVersion.sol";

contract QeyVersionTest is Test {
    function test_version() public pure {
        assertEq(QeyVersion.VERSION, "0.0.0");
    }
}
