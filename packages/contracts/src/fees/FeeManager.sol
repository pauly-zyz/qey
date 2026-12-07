// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IFeeManager} from "../interfaces/IFeeManager.sol";
import {TimelockOwned} from "./TimelockOwned.sol";
import {RelayerRegistry} from "./RelayerRegistry.sol";

/// @title FeeManager
/// @notice Prices and collects QEY protocol fees (vault creation and keyset refill), payable in HYPE
///         or in $QEY at a discount, and splits them between burn/buyback, treasury and the relayer
///         reward pool. Fees accrue here and are pushed out by the permissionless {distribute}.
/// @dev Admin = TimelockController (>= 48 h) controlled by a multisig. Every parameter has a
///      hard-coded upper bound so even a compromised admin cannot set abusive fees.
contract FeeManager is IFeeManager, TimelockOwned, ReentrancyGuard {
    using SafeERC20 for IERC20;

    // ------------------------------------------------------------------ hard caps

    uint256 public constant MAX_CREATE_FEE_HYPE = 2 ether;
    uint256 public constant MAX_REFILL_FEE_HYPE = 1 ether;
    uint256 public constant MAX_QEY_DISCOUNT_BPS = 5000;
    uint256 public constant MAX_TREASURY_BPS = 5000;
    uint256 public constant BPS = 10_000;
    /// @notice Burn sink for $QEY that does not implement burn().
    address public constant DEAD = 0x000000000000000000000000000000000000dEaD;

    // ------------------------------------------------------------------ config

    struct Split {
        uint16 burnBps; // HYPE: sent to buybackReceiver; $QEY: burned
        uint16 treasuryBps;
        uint16 relayerBps;
    }

    uint256 public createFeeHype;
    uint256 public refillFeeHype;
    /// @notice $QEY base units per 1e18 wei of HYPE (0 = $QEY payments disabled).
    uint256 public qeyPerHype;
    uint256 public qeyDiscountBps;
    address public qeyToken;
    Split public split;

    address public treasury;
    address public buybackReceiver;
    RelayerRegistry public relayerRegistry;
    /// @notice VaultFactory allowed to pull creation fees from payers (set once).
    address public factory;

    // ------------------------------------------------------------------ accrual

    uint256 public pendingHype;
    uint256 public pendingQey;

    event FeesSet(uint256 createFeeHype, uint256 refillFeeHype);
    event QeyPricingSet(address indexed token, uint256 qeyPerHype, uint256 discountBps);
    event SplitSet(uint16 burnBps, uint16 treasuryBps, uint16 relayerBps);
    event RecipientsSet(address indexed treasury, address indexed buybackReceiver, address indexed relayerRegistry);
    event FactorySet(address indexed factory);
    event FeeCollected(address indexed payer, bool indexed isCreate, bool payWithQey, uint256 amount);
    event Distributed(
        uint256 hypeBuyback,
        uint256 hypeTreasury,
        uint256 hypeRelayers,
        uint256 qeyBurned,
        uint256 qeyTreasury,
        uint256 qeyRelayers
    );

    error FeeAboveCap();
    error InvalidSplit();
    error InvalidAddress();
    error FactoryAlreadySet();
    error NotFactory();
    error WrongValue(uint256 sent, uint256 required);
    error QeyPaymentsDisabled();

    constructor(
        address timelock,
        address treasury_,
        address buybackReceiver_,
        RelayerRegistry registry_,
        uint256 createFeeHype_,
        uint256 refillFeeHype_,
        address factory_
    ) TimelockOwned(timelock) {
        _setRecipients(treasury_, buybackReceiver_, registry_);
        // The factory can be fixed at deployment (address predicted by the deployer) so that fee
        // collection works immediately; otherwise it is set once later through the timelock.
        if (factory_ != address(0)) {
            factory = factory_;
            emit FactorySet(factory_);
        }
        _setFees(createFeeHype_, refillFeeHype_);
        _setSplit(Split({burnBps: 5000, treasuryBps: 3000, relayerBps: 2000}));
    }

    // ------------------------------------------------------------------ admin (timelocked)

    function setFactory(address factory_) external onlyOwner {
        if (factory != address(0)) revert FactoryAlreadySet();
        if (factory_ == address(0)) revert InvalidAddress();
        factory = factory_;
        emit FactorySet(factory_);
    }

    function setFees(uint256 createFeeHype_, uint256 refillFeeHype_) external onlyOwner {
        _setFees(createFeeHype_, refillFeeHype_);
    }

    /// @notice Configures $QEY payments. Pending $QEY of a previous token is distributed first.
    function setQeyPricing(address token, uint256 qeyPerHype_, uint256 discountBps) external onlyOwner nonReentrant {
        if (discountBps > MAX_QEY_DISCOUNT_BPS) revert FeeAboveCap();
        address oldToken = qeyToken;
        qeyToken = token;
        qeyPerHype = qeyPerHype_;
        qeyDiscountBps = discountBps;
        emit QeyPricingSet(token, qeyPerHype_, discountBps);
        if (pendingQey != 0) _distributeQey(oldToken);
    }

    function setSplit(Split calldata s) external onlyOwner {
        _setSplit(s);
    }

    function setRecipients(address treasury_, address buybackReceiver_, RelayerRegistry registry_) external onlyOwner {
        _setRecipients(treasury_, buybackReceiver_, registry_);
    }

    // ------------------------------------------------------------------ quotes

    function quoteCreate(bool payWithQey) public view returns (uint256) {
        return payWithQey ? _toQey(createFeeHype) : createFeeHype;
    }

    function quoteRefill(bool payWithQey) public view returns (uint256) {
        return payWithQey ? _toQey(refillFeeHype) : refillFeeHype;
    }

    // ------------------------------------------------------------------ collection

    /// @inheritdoc IFeeManager
    function collectCreateFee(address payer, bool payWithQey) external payable nonReentrant {
        if (msg.sender != factory) revert NotFactory();
        _collect(payer, payWithQey, quoteCreate(payWithQey), true);
    }

    /// @inheritdoc IFeeManager
    function collectRefillFee(bool payWithQey) external payable nonReentrant {
        _collect(msg.sender, payWithQey, quoteRefill(payWithQey), false);
    }

    // ------------------------------------------------------------------ distribution

    /// @notice Pushes accrued fees to buyback/burn, treasury and the relayer pool. Permissionless.
    function distribute() external nonReentrant {
        uint256 h = pendingHype;
        (uint256 hb, uint256 ht, uint256 hr) = (0, 0, 0);
        if (h != 0) {
            pendingHype = 0;
            (hb, ht, hr) = _parts(h);
            _sendHype(buybackReceiver, hb);
            _sendHype(treasury, ht);
            if (hr != 0) relayerRegistry.notifyRewardNative{value: hr}();
        }
        (uint256 qb, uint256 qt, uint256 qr) = _distributeQey(qeyToken);
        emit Distributed(hb, ht, hr, qb, qt, qr);
    }

    // ------------------------------------------------------------------ internals

    function _collect(address payer, bool payWithQey, uint256 amount, bool isCreate) internal {
        if (payWithQey) {
            if (msg.value != 0) revert WrongValue(msg.value, 0);
            if (qeyToken == address(0) || qeyPerHype == 0) revert QeyPaymentsDisabled();
            if (amount != 0) {
                IERC20(qeyToken).safeTransferFrom(payer, address(this), amount);
                pendingQey += amount;
            }
        } else {
            if (msg.value != amount) revert WrongValue(msg.value, amount);
            pendingHype += amount;
        }
        emit FeeCollected(payer, isCreate, payWithQey, amount);
    }

    function _distributeQey(address token) internal returns (uint256 qb, uint256 qt, uint256 qr) {
        uint256 q = pendingQey;
        if (q == 0) return (0, 0, 0);
        pendingQey = 0;
        IERC20 t = IERC20(token);
        (qb, qt, qr) = _parts(q);
        if (qb != 0) {
            // Prefer a real burn (supply reduction); fall back to the dead address if the token has no
            // burn() or the call did not actually reduce our balance.
            uint256 before = t.balanceOf(address(this));
            (bool ok,) = address(t).call(abi.encodeWithSignature("burn(uint256)", qb));
            if (!ok || before - t.balanceOf(address(this)) != qb) t.safeTransfer(DEAD, qb);
        }
        if (qt != 0) t.safeTransfer(treasury, qt);
        if (qr != 0) {
            t.forceApprove(address(relayerRegistry), qr);
            relayerRegistry.notifyRewardToken(address(t), qr);
        }
    }

    function _parts(uint256 amount) internal view returns (uint256 b, uint256 t, uint256 r) {
        Split memory s = split;
        t = amount * s.treasuryBps / BPS;
        r = amount * s.relayerBps / BPS;
        b = amount - t - r;
    }

    function _toQey(uint256 hypeAmount) internal view returns (uint256) {
        if (qeyToken == address(0) || qeyPerHype == 0) return 0;
        return hypeAmount * qeyPerHype * (BPS - qeyDiscountBps) / (1e18 * BPS);
    }

    function _sendHype(address to, uint256 amount) internal {
        if (amount == 0) return;
        (bool ok,) = to.call{value: amount}("");
        require(ok, "HYPE transfer failed");
    }

    function _setFees(uint256 c, uint256 r) internal {
        if (c > MAX_CREATE_FEE_HYPE || r > MAX_REFILL_FEE_HYPE) revert FeeAboveCap();
        createFeeHype = c;
        refillFeeHype = r;
        emit FeesSet(c, r);
    }

    function _setSplit(Split memory s) internal {
        if (uint256(s.burnBps) + s.treasuryBps + s.relayerBps != BPS || s.treasuryBps > MAX_TREASURY_BPS) {
            revert InvalidSplit();
        }
        split = s;
        emit SplitSet(s.burnBps, s.treasuryBps, s.relayerBps);
    }

    function _setRecipients(address t, address b, RelayerRegistry r) internal {
        if (t == address(0) || b == address(0) || address(r) == address(0)) revert InvalidAddress();
        treasury = t;
        buybackReceiver = b;
        relayerRegistry = r;
        emit RecipientsSet(t, b, address(r));
    }
}
