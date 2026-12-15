// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {CryptoHarness} from "./harness/CryptoHarness.sol";
import {OperationLib} from "../src/libraries/OperationLib.sol";

/// @notice Fuzzed cross-test: Solidity picks random inputs, the TypeScript SDK signs them via FFI,
///         and the Solidity verifier must accept (and reject tampered variants).
/// @dev Runs only with FOUNDRY_PROFILE=ffi and QKEY_FFI=1 after `pnpm --filter @qkey/sdk build`.
contract FfiCrossTest is Test {
    CryptoHarness internal h;

    function setUp() public {
        h = new CryptoHarness();
    }

    struct Input {
        uint64 chainId;
        address vault;
        uint64 keysetId;
        bytes32 seed;
        uint8 leafRaw;
        address target;
        uint128 value;
        bytes data;
        uint8 opType;
    }

    function _sign(Input memory inp, bytes32 digest)
        internal
        returns (bytes memory sig, bytes32[] memory proof, bytes32 root)
    {
        string[] memory cmd = new string[](9);
        cmd[0] = "node";
        cmd[1] = string.concat(vm.projectRoot(), "/../sdk/bin/ffi-sign.mjs");
        cmd[2] = vm.toString(uint256(inp.chainId));
        cmd[3] = vm.toString(inp.vault);
        cmd[4] = vm.toString(uint256(inp.keysetId));
        cmd[5] = "4";
        cmd[6] = vm.toString(inp.seed);
        cmd[7] = vm.toString(uint256(inp.leafRaw % 16));
        cmd[8] = vm.toString(digest);
        (sig, proof, root) = abi.decode(vm.ffi(cmd), (bytes, bytes32[], bytes32));
    }

    /// forge-config: ffi.fuzz.runs = 24
    function testFuzz_tsSignSolidityVerify(Input memory inp) public {
        if (!vm.envOr("QKEY_FFI", false)) {
            vm.skip(true);
        }
        vm.assume(inp.chainId > 0);
        OperationLib.Operation memory op = OperationLib.Operation({
            opType: inp.opType,
            keysetId: inp.keysetId,
            leafIndex: inp.leafRaw % 16,
            target: inp.target,
            value: inp.value,
            data: inp.data,
            maxRelayerFee: 1e15,
            deadline: 2_000_000_000
        });
        bytes32 digest = h.digest(op, inp.chainId, inp.vault);
        (bytes memory sig, bytes32[] memory proof, bytes32 root) = _sign(inp, digest);

        assertTrue(h.verifyOp(op, inp.chainId, inp.vault, sig, proof, root, 4), "valid");
        op.value = uint256(inp.value) + 1;
        assertFalse(h.verifyOp(op, inp.chainId, inp.vault, sig, proof, root, 4), "tampered value");
        op.value = inp.value;
        assertFalse(h.verifyOp(op, uint256(inp.chainId) + 1, inp.vault, sig, proof, root, 4), "other chain");
    }
}
