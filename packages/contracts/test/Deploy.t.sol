// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Deploy} from "../script/Deploy.s.sol";
import {VaultFactory} from "../src/VaultFactory.sol";
import {FeeManager} from "../src/fees/FeeManager.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";

contract DeployScriptTest is Test {
    Deploy internal script;
    address internal admin = makeAddr("multisig");

    function setUp() public {
        script = new Deploy();
        vm.setEnv("QKEY_ADMIN", vm.toString(admin));
        vm.setEnv("QKEY_DEPLOYMENTS_FILE", "../../deployments/local-test.json");
        vm.setEnv("QKEY_CREATE_FEE_WEI", "500000000000000");
        vm.setEnv("QKEY_CONFIRM_MAINNET", "");
    }

    function test_deployWiresEverything() public {
        Deploy.Deployed memory d = script.run();
        VaultFactory f = VaultFactory(d.factory);
        FeeManager fm = FeeManager(payable(d.feeManager));
        assertEq(address(f.feeManager()), d.feeManager);
        assertEq(fm.factory(), d.factory, "fee manager must know the factory from deployment");
        assertEq(fm.owner(), d.timelock);
        assertEq(f.owner(), admin);
        assertEq(TimelockController(payable(d.timelock)).getMinDelay(), 48 hours);
        assertEq(fm.createFeeNative(), 0.0005 ether);
        assertTrue(d.testToken != address(0));
        assertEq(f.maxVaultNativeBalance(), 0.1 ether);
        assertEq(f.maxVaults(), 100);
    }

    function test_rejectsShortTimelock() public {
        vm.setEnv("QKEY_TIMELOCK_DELAY", "3600");
        Deploy.Config memory c = script.readConfig();
        vm.expectRevert(bytes("timelock delay < 48h"));
        script.checkConfig(c);
        vm.setEnv("QKEY_TIMELOCK_DELAY", "172800");
    }

    function test_mainnetGuards() public {
        vm.chainId(4663);
        Deploy.Config memory c = script.readConfig();
        assertFalse(c.deployTestToken, "no test token by default on mainnet");
        vm.expectRevert(bytes("mainnet requires QKEY_CONFIRM_MAINNET=I_HAVE_OWNER_APPROVAL"));
        script.checkConfig(c);

        vm.setEnv("QKEY_CONFIRM_MAINNET", "I_HAVE_OWNER_APPROVAL");
        vm.expectRevert(bytes("mainnet admin must be a multisig contract"));
        script.checkConfig(c);

        vm.etch(admin, hex"00"); // pretend the admin is a contract (multisig)
        c.maxVaultBalance = 1000 ether;
        vm.expectRevert(bytes("mainnet per-vault cap must be 0 < cap <= 100 ether"));
        script.checkConfig(c);

        c.maxVaultBalance = 10 ether;
        c.maxVaults = type(uint256).max;
        vm.expectRevert(bytes("mainnet vault count cap must be finite"));
        script.checkConfig(c);

        c.maxVaults = 500;
        c.deployTestToken = true;
        vm.expectRevert(bytes("no test token on mainnet"));
        script.checkConfig(c);

        c.deployTestToken = false;
        script.checkConfig(c); // all guards satisfied
        vm.setEnv("QKEY_CONFIRM_MAINNET", "");
    }
}
