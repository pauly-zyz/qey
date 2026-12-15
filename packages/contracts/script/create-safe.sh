#!/usr/bin/env bash
# Creates a Safe 1.3.0 L2 proxy (1-of-1 by default) through the canonical SafeProxyFactory and
# prints its address. Used as the QKEY admin multisig (timelock proposer/executor, factory owner).
#
#   RPC_URL=<rpc> SAFE_OWNERS=0xOwner1[,0xOwner2] SAFE_THRESHOLD=1 \
#   script/create-safe.sh <cast wallet flags, e.g. --account deployer | --private-key-file f>
#
# Addresses are the canonical Safe 1.3.0 deployments (config/networks.json, code verified on
# Robinhood Chain mainnet and testnet). The salt nonce is random; nothing secret is printed.
set -euo pipefail
: "${RPC_URL:?RPC_URL required}" "${SAFE_OWNERS:?SAFE_OWNERS required (comma-separated)}"
THRESHOLD="${SAFE_THRESHOLD:-1}"
SINGLETON_L2=0x3E5c63644E683549055b9Be8653de26E0B4CD36E
PROXY_FACTORY=0xa6B71E26C5e0845f74c812102Ca7114b6a896AB2
FALLBACK=0xf48f2B2d2a534e402487b3ee7C18c33Aec0Fe5e4
ZERO=0x0000000000000000000000000000000000000000

for a in "$SINGLETON_L2" "$PROXY_FACTORY" "$FALLBACK"; do
  [ "$(cast code "$a" --rpc-url "$RPC_URL")" != "0x" ] || { echo "no code at $a" >&2; exit 1; }
done
init=$(cast calldata "setup(address[],uint256,address,bytes,address,address,uint256,address)" \
  "[$SAFE_OWNERS]" "$THRESHOLD" $ZERO 0x $FALLBACK $ZERO 0 $ZERO)
salt="${SAFE_SALT_NONCE:-$(cast to-dec "$(cast keccak "$(date +%s%N)$RANDOM")")}"
sig="createProxyWithNonce(address,bytes,uint256)(address)"
from=$(cast wallet address "$@")
predicted=$(cast call "$PROXY_FACTORY" "$sig" "$SINGLETON_L2" "$init" "$salt" --from "$from" --rpc-url "$RPC_URL")
cast send "$PROXY_FACTORY" "createProxyWithNonce(address,bytes,uint256)" "$SINGLETON_L2" "$init" "$salt" \
  --rpc-url "$RPC_URL" "$@" >/dev/null
[ "$(cast code "$predicted" --rpc-url "$RPC_URL")" != "0x" ] || { echo "Safe not created" >&2; exit 1; }
owners=$(cast call "$predicted" "getOwners()(address[])" --rpc-url "$RPC_URL")
thr=$(cast call "$predicted" "getThreshold()(uint256)" --rpc-url "$RPC_URL")
echo "safe=$predicted owners=$owners threshold=$thr" >&2
echo "$predicted"
