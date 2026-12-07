// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test, console2} from "forge-std/Test.sol";
import {stdJson} from "forge-std/StdJson.sol";
import {CryptoHarness} from "./harness/CryptoHarness.sol";
import {OperationLib} from "../src/libraries/OperationLib.sol";

/// @notice Verifies TypeScript-generated WOTS+ vectors (packages/sdk/scripts/gen-vectors.ts) on-chain.
contract CrossVectorsTest is Test {
    using stdJson for string;

    CryptoHarness internal h;
    string internal json;

    function setUp() public {
        h = new CryptoHarness();
    }

    function _load(uint256 i) internal {
        json = vm.readFile(string.concat(vm.projectRoot(), "/test/fixtures/wots/", vm.toString(i), ".json"));
    }

    function _key(uint256, string memory field) internal pure returns (string memory) {
        return string.concat(".", field);
    }

    function _op(uint256 i) internal view returns (OperationLib.Operation memory op) {
        op.opType = uint8(json.readUint(_key(i, "opType")));
        op.keysetId = vm.parseUint(json.readString(_key(i, "keysetId")));
        op.leafIndex = json.readUint(_key(i, "leafIndex"));
        op.target = json.readAddress(_key(i, "target"));
        op.value = vm.parseUint(json.readString(_key(i, "value")));
        op.data = json.readBytes(_key(i, "data"));
        op.maxRelayerFee = vm.parseUint(json.readString(_key(i, "maxRelayerFee")));
        op.deadline = vm.parseUint(json.readString(_key(i, "deadline")));
    }

    function test_crossVectors() public {
        string memory idx = vm.readFile(string.concat(vm.projectRoot(), "/test/fixtures/wots/index.json"));
        uint256 count = idx.readUint(".count");
        assertGe(count, 50, "need >= 50 vectors");
        uint256 validCount;
        for (uint256 i = 0; i < count; ++i) {
            _load(i);
            OperationLib.Operation memory op = _op(i);
            uint256 chainId = vm.parseUint(json.readString(_key(i, "chainId")));
            address vault = json.readAddress(_key(i, "vault"));
            bool valid = json.readBool(_key(i, "valid"));
            bytes memory sig = json.readBytes(_key(i, "signature"));
            bytes32[] memory proof = json.readBytes32Array(_key(i, "proof"));
            bytes32 root = json.readBytes32(_key(i, "root"));
            uint8 height = uint8(json.readUint(_key(i, "height")));

            if (valid) {
                ++validCount;
                // Intermediate values must match bit-for-bit.
                assertEq(h.digest(op, chainId, vault), json.readBytes32(_key(i, "digest")), "digest");
                assertEq(
                    h.leafTweak(chainId, vault, op.keysetId, op.leafIndex),
                    json.readBytes32(_key(i, "leafTweak")),
                    "leafTweak"
                );
            }
            bool ok = h.verifyOp(op, chainId, vault, sig, proof, root, height);
            assertEq(ok, valid, json.readString(_key(i, "name")));
        }
        assertGe(validCount, 50, "need >= 50 valid vectors");
        console2.log("vectors checked:", count);
    }
}
