// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {VaultFactory} from "../src/VaultFactory.sol";
import {FeeManager} from "../src/fees/FeeManager.sol";
import {RelayerRegistry} from "../src/fees/RelayerRegistry.sol";
import {QKEYToken} from "../src/token/QKEYToken.sol";
import {IFeeManager} from "../src/interfaces/IFeeManager.sol";

/// @title QKEY deployment (testnet and guarded mainnet launch)
/// @notice Configuration comes from the environment (see `.env.example`, section "Deployment").
///         The deployer key is passed to `forge script` (`--account`, `--ledger` or
///         `--private-key`) and never stored in the repository.
///
///         Mainnet (Robinhood Chain, 4663) is refused unless QKEY_CONFIRM_MAINNET="I_HAVE_OWNER_APPROVAL",
///         the admin is a contract (multisig), guarded-launch caps are finite, and no test token
///         is deployed. Deploying to mainnet additionally requires the project owner's explicit
///         approval (see docs/MAINNET_CHECKLIST.md).
contract Deploy is Script {
    uint256 internal constant MAINNET_CHAIN_ID = 4663;
    uint256 internal constant MIN_TIMELOCK_DELAY = 48 hours;

    struct Config {
        address admin; // multisig: timelock proposer/executor and factory owner
        address treasury;
        address buybackReceiver;
        uint256 timelockDelay;
        uint256 createFee;
        uint256 refillFee;
        uint256 minStake;
        uint256 maxVaultBalance;
        uint256 maxVaults;
        bool deployTestToken;
        string outFile;
    }

    struct Deployed {
        address timelock;
        address registry;
        address feeManager;
        address factory;
        address testToken;
    }

    function readConfig() public view returns (Config memory c) {
        c.admin = vm.envAddress("QKEY_ADMIN");
        c.treasury = vm.envOr("QKEY_TREASURY", c.admin);
        c.buybackReceiver = vm.envOr("QKEY_BUYBACK_RECEIVER", c.admin);
        c.timelockDelay = vm.envOr("QKEY_TIMELOCK_DELAY", MIN_TIMELOCK_DELAY);
        c.createFee = vm.envOr("QKEY_CREATE_FEE_WEI", uint256(0));
        c.refillFee = vm.envOr("QKEY_REFILL_FEE_WEI", uint256(0));
        c.minStake = vm.envOr("QKEY_RELAYER_MIN_STAKE_WEI", uint256(0.1 ether));
        c.maxVaultBalance = vm.envOr("QKEY_MAX_VAULT_BALANCE_WEI", uint256(0.1 ether));
        c.maxVaults = vm.envOr("QKEY_MAX_VAULTS", uint256(100));
        c.deployTestToken = vm.envOr("QKEY_DEPLOY_TEST_TOKEN", block.chainid != MAINNET_CHAIN_ID);
        c.outFile = vm.envOr("QKEY_DEPLOYMENTS_FILE", string("../../deployments/local.json"));
    }

    function checkConfig(Config memory c) public view {
        require(c.admin != address(0), "QKEY_ADMIN required");
        require(c.timelockDelay >= MIN_TIMELOCK_DELAY, "timelock delay < 48h");
        require(c.treasury != address(0) && c.buybackReceiver != address(0), "fee recipients required");
        if (block.chainid == MAINNET_CHAIN_ID) {
            require(
                keccak256(bytes(vm.envOr("QKEY_CONFIRM_MAINNET", string("")))) == keccak256("I_HAVE_OWNER_APPROVAL"),
                "mainnet requires QKEY_CONFIRM_MAINNET=I_HAVE_OWNER_APPROVAL"
            );
            require(c.admin.code.length > 0, "mainnet admin must be a multisig contract");
            require(
                c.maxVaultBalance > 0 && c.maxVaultBalance <= 100 ether,
                "mainnet per-vault cap must be 0 < cap <= 100 ether"
            );
            require(c.maxVaults > 0 && c.maxVaults <= 10_000, "mainnet vault count cap must be finite");
            require(!c.deployTestToken, "no test token on mainnet");
        }
    }

    function run() external returns (Deployed memory d) {
        Config memory c = readConfig();
        checkConfig(c);
        vm.startBroadcast();
        // The account that actually creates the contracts while broadcasting.
        (, address deployer,) = vm.readCallers();
        console2.log("chainId", block.chainid);
        console2.log("deployer", deployer);
        console2.log("admin (multisig)", c.admin);
        address[] memory roles = new address[](1);
        roles[0] = c.admin;
        // admin = address(0): the timelock administers itself; only the multisig can propose/execute.
        TimelockController timelock = new TimelockController(c.timelockDelay, roles, roles, address(0));
        RelayerRegistry registry = new RelayerRegistry(address(timelock), c.minStake);
        // The factory is deployed right after the fee manager: predict its address so fee
        // collection works from the first vault without a 48 h timelock round-trip.
        address predictedFactory = vm.computeCreateAddress(deployer, vm.getNonce(deployer) + 1);
        FeeManager fm = new FeeManager(
            address(timelock), c.treasury, c.buybackReceiver, registry, c.createFee, c.refillFee, predictedFactory
        );
        VaultFactory factory = new VaultFactory(c.admin, IFeeManager(address(fm)), c.maxVaultBalance, c.maxVaults);
        require(address(factory) == predictedFactory, "factory address prediction failed");
        address token;
        if (c.deployTestToken) token = address(new QKEYToken(c.admin));
        vm.stopBroadcast();

        d = Deployed(address(timelock), address(registry), address(fm), address(factory), token);
        _write(c, d, deployer);
    }

    function _write(Config memory c, Deployed memory d, address deployer) internal {
        string memory k = "deployment";
        vm.serializeUint(k, "chainId", block.chainid);
        vm.serializeUint(k, "deployedAtBlock", block.number);
        vm.serializeAddress(k, "deployer", deployer);
        vm.serializeAddress(k, "admin", c.admin);
        vm.serializeAddress(k, "timelock", d.timelock);
        vm.serializeUint(k, "timelockDelay", c.timelockDelay);
        vm.serializeAddress(k, "relayerRegistry", d.registry);
        vm.serializeAddress(k, "feeManager", d.feeManager);
        vm.serializeAddress(k, "vaultFactory", d.factory);
        vm.serializeAddress(k, "testToken", d.testToken);
        vm.serializeUint(k, "createFeeWei", c.createFee);
        vm.serializeUint(k, "refillFeeWei", c.refillFee);
        vm.serializeUint(k, "maxVaultBalanceWei", c.maxVaultBalance);
        string memory json = vm.serializeUint(k, "maxVaults", c.maxVaults);
        vm.writeJson(json, c.outFile);
        console2.log("VaultFactory", d.factory);
        console2.log("written to", c.outFile);
    }
}
