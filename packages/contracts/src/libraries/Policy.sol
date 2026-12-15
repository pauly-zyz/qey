// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title Policy
/// @notice Owner-defined spending policy enforced on every agent operation.
/// @dev Daily limits use a conservative rolling window: 13 buckets of 2 hours. A spend is checked
///      against everything recorded in the current bucket and the 12 previous ones, i.e. a window
///      of between 24 and 26 hours that always contains the last 24 hours. Therefore the total spent
///      in ANY 24-hour interval never exceeds `dailyLimit`.
library Policy {
    /// @notice Pseudo-address for native token in token limits.
    address internal constant NATIVE = address(0);
    uint256 internal constant BUCKET_SECONDS = 2 hours;
    uint256 internal constant BUCKET_COUNT = 13;

    bytes4 internal constant ERC20_TRANSFER = 0xa9059cbb; // transfer(address,uint256)
    bytes4 internal constant ERC20_APPROVE = 0x095ea7b3; // approve(address,uint256)
    bytes4 internal constant ERC20_TRANSFER_FROM = 0x23b872dd; // transferFrom(address,address,uint256)
    bytes4 internal constant ERC20_INCREASE_ALLOWANCE = 0x39509351; // increaseAllowance(address,uint256)

    /// @notice Global policy settings.
    /// @param expiry Agent operations are rejected after this timestamp (0 = never expires).
    /// @param paused Owner-controlled pause of all agent operations.
    /// @param allowAnyNativeRecipient If true, plain native transfers (empty calldata) may go to any
    ///        address; otherwise the recipient must be allowlisted with selector 0x00000000.
    /// @param maxRelayerFee Maximum native token reimbursed to the relayer per agent operation.
    struct Config {
        uint64 expiry;
        bool paused;
        bool allowAnyNativeRecipient;
        uint128 maxRelayerFee;
    }

    /// @notice Per-token limits. A token is spendable only if `dailyLimit > 0`.
    struct TokenLimit {
        uint128 maxPerTx;
        uint128 dailyLimit;
    }

    struct TokenLimitUpdate {
        address token;
        uint128 maxPerTx;
        uint128 dailyLimit;
    }

    struct AllowUpdate {
        address target;
        bytes4 selector;
        bool allowed;
    }

    struct Bucket {
        uint40 epoch;
        uint216 amount;
    }

    struct State {
        Config config;
        mapping(address token => TokenLimit) limits;
        mapping(address token => Bucket[BUCKET_COUNT]) buckets;
        mapping(address target => mapping(bytes4 selector => bool)) allowed;
    }

    error PolicyPaused();
    error PolicyExpired(uint64 expiry);
    error TargetNotAllowed(address target, bytes4 selector);
    error MalformedCalldata();
    error TokenNotEnabled(address token);
    error ExceedsMaxPerTx(address token, uint256 amount, uint256 maxPerTx);
    error ExceedsDailyLimit(address token, uint256 amount, uint256 remaining);
    error InvalidLimit(address token);

    event PolicyConfigSet(uint64 expiry, bool paused, bool allowAnyNativeRecipient, uint128 maxRelayerFee);
    event TokenLimitSet(address indexed token, uint128 maxPerTx, uint128 dailyLimit);
    event AllowlistSet(address indexed target, bytes4 indexed selector, bool allowed);

    // ---------------------------------------------------------------- updates

    function apply_(
        State storage s,
        Config memory config,
        TokenLimitUpdate[] memory limits,
        AllowUpdate[] memory allows
    ) internal {
        s.config = config;
        emit PolicyConfigSet(config.expiry, config.paused, config.allowAnyNativeRecipient, config.maxRelayerFee);
        for (uint256 i = 0; i < limits.length; ++i) {
            TokenLimitUpdate memory u = limits[i];
            if (u.maxPerTx > u.dailyLimit) revert InvalidLimit(u.token);
            s.limits[u.token] = TokenLimit({maxPerTx: u.maxPerTx, dailyLimit: u.dailyLimit});
            emit TokenLimitSet(u.token, u.maxPerTx, u.dailyLimit);
        }
        for (uint256 i = 0; i < allows.length; ++i) {
            AllowUpdate memory a = allows[i];
            s.allowed[a.target][a.selector] = a.allowed;
            emit AllowlistSet(a.target, a.selector, a.allowed);
        }
    }

    // ---------------------------------------------------------------- checks

    /// @notice Reverts unless agent operations are currently permitted at all.
    function checkActive(State storage s) internal view {
        Config memory c = s.config;
        if (c.paused) revert PolicyPaused();
        if (c.expiry != 0 && block.timestamp > c.expiry) revert PolicyExpired(c.expiry);
    }

    /// @notice Validates the allowlist for a call and returns the ERC-20 amount it moves (if any).
    /// @return token Token to account for (address(0) if the call is not a recognized ERC-20 spend).
    /// @return amount Amount moved or approved by the call.
    function checkCall(State storage s, address target, bytes calldata data)
        internal
        view
        returns (address token, uint256 amount)
    {
        if (data.length == 0) {
            if (!s.config.allowAnyNativeRecipient && !s.allowed[target][bytes4(0)]) {
                revert TargetNotAllowed(target, bytes4(0));
            }
            return (address(0), 0);
        }
        if (data.length < 4) revert MalformedCalldata();
        bytes4 selector = bytes4(data[:4]);
        if (!s.allowed[target][selector]) revert TargetNotAllowed(target, selector);

        if (selector == ERC20_TRANSFER || selector == ERC20_APPROVE || selector == ERC20_INCREASE_ALLOWANCE) {
            if (data.length < 68) revert MalformedCalldata();
            (, amount) = abi.decode(data[4:68], (address, uint256));
            token = target;
        } else if (selector == ERC20_TRANSFER_FROM) {
            if (data.length < 100) revert MalformedCalldata();
            (,, amount) = abi.decode(data[4:100], (address, address, uint256));
            token = target;
        }
    }

    /// @notice Sum recorded for `token` within the current rolling window.
    function windowSpent(State storage s, address token) internal view returns (uint256 total) {
        uint256 current = block.timestamp / BUCKET_SECONDS;
        Bucket[BUCKET_COUNT] storage b = s.buckets[token];
        for (uint256 i = 0; i < BUCKET_COUNT; ++i) {
            Bucket memory bk = b[i];
            if (bk.amount != 0 && uint256(bk.epoch) + BUCKET_COUNT > current) {
                total += bk.amount;
            }
        }
    }

    /// @notice Remaining amount of `token` spendable now (0 if the token is not enabled).
    function remaining(State storage s, address token) internal view returns (uint256) {
        TokenLimit memory l = s.limits[token];
        uint256 spent = windowSpent(s, token);
        return spent >= l.dailyLimit ? 0 : l.dailyLimit - spent;
    }

    /// @notice Records a spend after checking per-transaction and rolling daily limits.
    function spend(State storage s, address token, uint256 amount) internal {
        if (amount == 0) return;
        TokenLimit memory l = s.limits[token];
        if (l.dailyLimit == 0) revert TokenNotEnabled(token);
        if (amount > l.maxPerTx) revert ExceedsMaxPerTx(token, amount, l.maxPerTx);
        uint256 left = remaining(s, token);
        if (amount > left) revert ExceedsDailyLimit(token, amount, left);

        uint256 current = block.timestamp / BUCKET_SECONDS;
        Bucket storage bk = s.buckets[token][current % BUCKET_COUNT];
        if (bk.epoch != current) {
            bk.epoch = uint40(current);
            bk.amount = uint216(amount);
        } else {
            bk.amount += uint216(amount);
        }
    }

    /// @notice Reverses a spend recorded earlier in the same transaction (failed agent call).
    function unspend(State storage s, address token, uint256 amount) internal {
        if (amount == 0) return;
        Bucket storage bk = s.buckets[token][(block.timestamp / BUCKET_SECONDS) % BUCKET_COUNT];
        bk.amount -= uint216(amount);
    }
}
