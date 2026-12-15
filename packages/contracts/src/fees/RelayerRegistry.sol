// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {TimelockOwned} from "./TimelockOwned.sol";

/// @title RelayerRegistry
/// @notice Relayers stake the native token to register and earn a pro-rata share of the relayer fee pool
///         (the native token and up to MAX_REWARD_TOKENS ERC-20 tokens, e.g. $QKEY). Unstaking has a 7-day delay.
/// @dev Registration is informational for clients (relayer discovery); vaults accept operations
///      from any submitter. No slashing in v1.
contract RelayerRegistry is TimelockOwned, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 public constant UNSTAKE_DELAY = 7 days;
    uint256 public constant MAX_REWARD_TOKENS = 4;
    uint256 internal constant PRECISION = 1e36;
    address internal constant NATIVE = address(0);

    struct Relayer {
        uint256 stake;
        uint256 pendingUnstake;
        uint64 unlockAt;
        string endpoint;
    }

    uint256 public minStake;
    uint256 public totalStaked;
    mapping(address => Relayer) public relayers;

    /// @notice Reward assets: index 0 is always native token (address(0)).
    address[] public rewardTokens;
    mapping(address token => bool) public isRewardToken;
    mapping(address token => uint256) public accRewardPerStake;
    mapping(address token => uint256) public queuedRewards;
    mapping(address relayer => mapping(address token => uint256)) public rewardDebt;
    mapping(address relayer => mapping(address token => uint256)) public claimable;

    event Staked(address indexed relayer, uint256 amount, string endpoint);
    event UnstakeRequested(address indexed relayer, uint256 amount, uint64 unlockAt);
    event Withdrawn(address indexed relayer, uint256 amount);
    event RewardNotified(address indexed token, uint256 amount);
    event Claimed(address indexed relayer, address indexed token, uint256 amount);
    event MinStakeSet(uint256 minStake);
    event RewardTokenAdded(address indexed token);

    error BelowMinStake();
    error InsufficientStake();
    error StillLocked(uint64 unlockAt);
    error NothingToWithdraw();
    error UnknownRewardToken(address token);
    error TooManyRewardTokens();
    error TransferFailed();

    constructor(address timelock, uint256 minStake_) TimelockOwned(timelock) {
        minStake = minStake_;
        rewardTokens.push(NATIVE);
        isRewardToken[NATIVE] = true;
        emit MinStakeSet(minStake_);
    }

    // ------------------------------------------------------------------ admin

    function setMinStake(uint256 minStake_) external onlyOwner {
        minStake = minStake_;
        emit MinStakeSet(minStake_);
    }

    function addRewardToken(address token) external onlyOwner {
        if (token == NATIVE || isRewardToken[token]) revert UnknownRewardToken(token);
        if (rewardTokens.length > MAX_REWARD_TOKENS) revert TooManyRewardTokens();
        rewardTokens.push(token);
        isRewardToken[token] = true;
        emit RewardTokenAdded(token);
    }

    // ------------------------------------------------------------------ staking

    /// @notice Stakes the native token (msg.value) and sets the advertised relayer endpoint.
    function stake(string calldata endpoint) external payable nonReentrant {
        _accrue(msg.sender);
        Relayer storage r = relayers[msg.sender];
        r.stake += msg.value;
        r.endpoint = endpoint;
        if (r.stake < minStake) revert BelowMinStake();
        totalStaked += msg.value;
        _resetDebt(msg.sender);
        _flushQueued();
        emit Staked(msg.sender, msg.value, endpoint);
    }

    /// @notice Starts the 7-day unstake delay for `amount`. Unstaking amounts stop earning at once.
    /// @dev A new request adds to the pending amount and restarts the delay.
    function requestUnstake(uint256 amount) external nonReentrant {
        _accrue(msg.sender);
        Relayer storage r = relayers[msg.sender];
        if (amount == 0 || amount > r.stake) revert InsufficientStake();
        r.stake -= amount;
        if (r.stake != 0 && r.stake < minStake) revert BelowMinStake();
        totalStaked -= amount;
        r.pendingUnstake += amount;
        r.unlockAt = uint64(block.timestamp + UNSTAKE_DELAY);
        _resetDebt(msg.sender);
        emit UnstakeRequested(msg.sender, amount, r.unlockAt);
    }

    function withdraw() external nonReentrant {
        Relayer storage r = relayers[msg.sender];
        uint256 amount = r.pendingUnstake;
        if (amount == 0) revert NothingToWithdraw();
        if (block.timestamp < r.unlockAt) revert StillLocked(r.unlockAt);
        r.pendingUnstake = 0;
        _send(NATIVE, msg.sender, amount);
        emit Withdrawn(msg.sender, amount);
    }

    // ------------------------------------------------------------------ rewards

    function notifyRewardNative() external payable {
        _notify(NATIVE, msg.value);
    }

    /// @notice Pulls `amount` of a registered reward token from the caller into the pool.
    function notifyRewardToken(address token, uint256 amount) external nonReentrant {
        if (token == NATIVE || !isRewardToken[token]) revert UnknownRewardToken(token);
        IERC20(token).safeTransferFrom(msg.sender, address(this), amount);
        _notify(token, amount);
    }

    function claim() external nonReentrant {
        _accrue(msg.sender);
        _resetDebt(msg.sender);
        uint256 n = rewardTokens.length;
        uint256[] memory amounts = new uint256[](n);
        for (uint256 i = 0; i < n; ++i) {
            address t = rewardTokens[i];
            amounts[i] = claimable[msg.sender][t];
            claimable[msg.sender][t] = 0;
        }
        // Interactions only after all state is cleared (bounded loop: <= 5 assets).
        for (uint256 i = 0; i < n; ++i) {
            if (amounts[i] != 0) {
                _send(rewardTokens[i], msg.sender, amounts[i]);
                emit Claimed(msg.sender, rewardTokens[i], amounts[i]);
            }
        }
    }

    function pendingReward(address relayer, address token) external view returns (uint256) {
        return claimable[relayer][token] + relayers[relayer].stake * accRewardPerStake[token] / PRECISION
            - rewardDebt[relayer][token];
    }

    function isActive(address relayer) external view returns (bool) {
        uint256 s = relayers[relayer].stake;
        return s != 0 && s >= minStake;
    }

    function rewardTokenCount() external view returns (uint256) {
        return rewardTokens.length;
    }

    // ------------------------------------------------------------------ internals

    function _notify(address token, uint256 amount) internal {
        if (amount == 0) return;
        if (totalStaked == 0) {
            queuedRewards[token] += amount;
        } else {
            accRewardPerStake[token] += amount * PRECISION / totalStaked;
        }
        emit RewardNotified(token, amount);
    }

    function _flushQueued() internal {
        for ((uint256 i, uint256 n) = (0, rewardTokens.length); i < n; ++i) {
            address t = rewardTokens[i];
            uint256 q = queuedRewards[t];
            if (q != 0) {
                queuedRewards[t] = 0;
                accRewardPerStake[t] += q * PRECISION / totalStaked;
            }
        }
    }

    function _accrue(address who) internal {
        uint256 s = relayers[who].stake;
        for ((uint256 i, uint256 n) = (0, rewardTokens.length); i < n; ++i) {
            address t = rewardTokens[i];
            claimable[who][t] += s * accRewardPerStake[t] / PRECISION - rewardDebt[who][t];
        }
    }

    function _resetDebt(address who) internal {
        uint256 s = relayers[who].stake;
        for ((uint256 i, uint256 n) = (0, rewardTokens.length); i < n; ++i) {
            address t = rewardTokens[i];
            rewardDebt[who][t] = s * accRewardPerStake[t] / PRECISION;
        }
    }

    function _send(address token, address to, uint256 amount) internal {
        if (token == NATIVE) {
            (bool ok,) = to.call{value: amount}("");
            if (!ok) revert TransferFailed();
        } else {
            IERC20(token).safeTransfer(to, amount);
        }
    }
}
