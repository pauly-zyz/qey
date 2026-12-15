// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IFeeManager} from "../interfaces/IFeeManager.sol";
import {TimelockOwned} from "./TimelockOwned.sol";
import {RelayerRegistry} from "./RelayerRegistry.sol";

/// @title FeeManager
/// @notice Prices and collects QKEY protocol fees (vault creation and keyset refill), payable in the native gas token (ETH on Robinhood Chain)
///         or in $QKEY at a discount, and splits them between burn/buyback, treasury and the relayer
///         reward pool. Fees accrue here and are pushed out by the permissionless {distribute}.
/// @dev Admin = TimelockController (>= 48 h) controlled by a multisig. Every parameter has a
///      hard-coded upper bound so even a compromised admin cannot set abusive fees.
contract FeeManager is IFeeManager, TimelockOwned, ReentrancyGuard {
    using SafeERC20 for IERC20;

    // ------------------------------------------------------------------ hard caps

    uint256 public constant MAX_CREATE_FEE_NATIVE = 0.01 ether;
    uint256 public constant MAX_REFILL_FEE_NATIVE = 0.005 ether;
    uint256 public constant MAX_QKEY_DISCOUNT_BPS = 5000;
    uint256 public constant MAX_TREASURY_BPS = 5000;
    uint256 public constant BPS = 10_000;
    /// @notice Burn sink for $QKEY that does not implement burn().
    address public constant DEAD = 0x000000000000000000000000000000000000dEaD;

    // ------------------------------------------------------------------ config

    struct Split {
        uint16 burnBps; // native: sent to buybackReceiver; $QKEY: burned
        uint16 treasuryBps;
        uint16 relayerBps;
    }

    uint256 public createFeeNative;
    uint256 public refillFeeNative;
    /// @notice $QKEY base units per 1e18 wei of the native token (0 = $QKEY payments disabled).
    uint256 public qkeyPerNative;
    uint256 public qkeyDiscountBps;
    address public qkeyToken;
    Split public split;

    address public treasury;
    address public buybackReceiver;
    RelayerRegistry public relayerRegistry;
    /// @notice VaultFactory allowed to pull creation fees from payers (set once).
    address public factory;

    // ------------------------------------------------------------------ accrual

    uint256 public pendingNative;
    uint256 public pendingQkey;

    event FeesSet(uint256 createFeeNative, uint256 refillFeeNative);
    event QkeyPricingSet(address indexed token, uint256 qkeyPerNative, uint256 discountBps);
    event SplitSet(uint16 burnBps, uint16 treasuryBps, uint16 relayerBps);
    event RecipientsSet(address indexed treasury, address indexed buybackReceiver, address indexed relayerRegistry);
    event FactorySet(address indexed factory);
    event FeeCollected(address indexed payer, bool indexed isCreate, bool payWithQkey, uint256 amount);
    event Distributed(
        uint256 nativeBuyback,
        uint256 nativeTreasury,
        uint256 nativeRelayers,
        uint256 qkeyBurned,
        uint256 qkeyTreasury,
        uint256 qkeyRelayers
    );

    error FeeAboveCap();
    error InvalidSplit();
    error InvalidAddress();
    error FactoryAlreadySet();
    error NotFactory();
    error WrongValue(uint256 sent, uint256 required);
    error QkeyPaymentsDisabled();

    constructor(
        address timelock,
        address treasury_,
        address buybackReceiver_,
        RelayerRegistry registry_,
        uint256 createFeeNative_,
        uint256 refillFeeNative_,
        address factory_
    ) TimelockOwned(timelock) {
        _setRecipients(treasury_, buybackReceiver_, registry_);
        // The factory can be fixed at deployment (address predicted by the deployer) so that fee
        // collection works immediately; otherwise it is set once later through the timelock.
        if (factory_ != address(0)) {
            factory = factory_;
            emit FactorySet(factory_);
        }
        _setFees(createFeeNative_, refillFeeNative_);
        _setSplit(Split({burnBps: 5000, treasuryBps: 3000, relayerBps: 2000}));
    }

    // ------------------------------------------------------------------ admin (timelocked)

    function setFactory(address factory_) external onlyOwner {
        if (factory != address(0)) revert FactoryAlreadySet();
        if (factory_ == address(0)) revert InvalidAddress();
        factory = factory_;
        emit FactorySet(factory_);
    }

    function setFees(uint256 createFeeNative_, uint256 refillFeeNative_) external onlyOwner {
        _setFees(createFeeNative_, refillFeeNative_);
    }

    /// @notice Configures $QKEY payments. Pending $QKEY of a previous token is distributed first.
    function setQkeyPricing(address token, uint256 qkeyPerNative_, uint256 discountBps)
        external
        onlyOwner
        nonReentrant
    {
        if (discountBps > MAX_QKEY_DISCOUNT_BPS) revert FeeAboveCap();
        address oldToken = qkeyToken;
        qkeyToken = token;
        qkeyPerNative = qkeyPerNative_;
        qkeyDiscountBps = discountBps;
        emit QkeyPricingSet(token, qkeyPerNative_, discountBps);
        if (pendingQkey != 0) _distributeQkey(oldToken);
    }

    function setSplit(Split calldata s) external onlyOwner {
        _setSplit(s);
    }

    function setRecipients(address treasury_, address buybackReceiver_, RelayerRegistry registry_) external onlyOwner {
        _setRecipients(treasury_, buybackReceiver_, registry_);
    }

    // ------------------------------------------------------------------ quotes

    function quoteCreate(bool payWithQkey) public view returns (uint256) {
        return payWithQkey ? _toQkey(createFeeNative) : createFeeNative;
    }

    function quoteRefill(bool payWithQkey) public view returns (uint256) {
        return payWithQkey ? _toQkey(refillFeeNative) : refillFeeNative;
    }

    // ------------------------------------------------------------------ collection

    /// @inheritdoc IFeeManager
    function collectCreateFee(address payer, bool payWithQkey) external payable nonReentrant {
        if (msg.sender != factory) revert NotFactory();
        _collect(payer, payWithQkey, quoteCreate(payWithQkey), true);
    }

    /// @inheritdoc IFeeManager
    function collectRefillFee(bool payWithQkey) external payable nonReentrant {
        _collect(msg.sender, payWithQkey, quoteRefill(payWithQkey), false);
    }

    // ------------------------------------------------------------------ distribution

    /// @notice Pushes accrued fees to buyback/burn, treasury and the relayer pool. Permissionless.
    function distribute() external nonReentrant {
        uint256 h = pendingNative;
        (uint256 hb, uint256 ht, uint256 hr) = (0, 0, 0);
        if (h != 0) {
            pendingNative = 0;
            (hb, ht, hr) = _parts(h);
            _sendNative(buybackReceiver, hb);
            _sendNative(treasury, ht);
            if (hr != 0) relayerRegistry.notifyRewardNative{value: hr}();
        }
        (uint256 qb, uint256 qt, uint256 qr) = _distributeQkey(qkeyToken);
        emit Distributed(hb, ht, hr, qb, qt, qr);
    }

    // ------------------------------------------------------------------ internals

    function _collect(address payer, bool payWithQkey, uint256 amount, bool isCreate) internal {
        if (payWithQkey) {
            if (msg.value != 0) revert WrongValue(msg.value, 0);
            if (qkeyToken == address(0) || qkeyPerNative == 0) revert QkeyPaymentsDisabled();
            if (amount != 0) {
                IERC20(qkeyToken).safeTransferFrom(payer, address(this), amount);
                pendingQkey += amount;
            }
        } else {
            if (msg.value != amount) revert WrongValue(msg.value, amount);
            pendingNative += amount;
        }
        emit FeeCollected(payer, isCreate, payWithQkey, amount);
    }

    function _distributeQkey(address token) internal returns (uint256 qb, uint256 qt, uint256 qr) {
        uint256 q = pendingQkey;
        if (q == 0) return (0, 0, 0);
        pendingQkey = 0;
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

    function _toQkey(uint256 nativeAmount) internal view returns (uint256) {
        if (qkeyToken == address(0) || qkeyPerNative == 0) return 0;
        return nativeAmount * qkeyPerNative * (BPS - qkeyDiscountBps) / (1e18 * BPS);
    }

    function _sendNative(address to, uint256 amount) internal {
        if (amount == 0) return;
        (bool ok,) = to.call{value: amount}("");
        require(ok, "native transfer failed");
    }

    function _setFees(uint256 c, uint256 r) internal {
        if (c > MAX_CREATE_FEE_NATIVE || r > MAX_REFILL_FEE_NATIVE) revert FeeAboveCap();
        createFeeNative = c;
        refillFeeNative = r;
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
