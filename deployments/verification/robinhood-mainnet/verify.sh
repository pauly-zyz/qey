#!/usr/bin/env bash
# Verifies the four QKEY contracts on Robinhood Chain's Blockscout. Run from packages/contracts
# on a machine whose network is not blocked by the explorer's bot protection.
#   ../../deployments/verification/robinhood-mainnet/verify.sh
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
while read -r name addr path args; do
  echo "== $name $addr"
  forge verify-contract "$addr" "$path" --chain-id 4663 --verifier blockscout \
    --verifier-url https://robinhoodchain.blockscout.com/api/ --constructor-args "$args" --watch
done < "$here/args.txt"
