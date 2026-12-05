#!/usr/bin/env bash
# Runs a local Solana test validator for trying the app with test data, without writing to devnet.
#
#   backend/scripts/localnet.sh          start, or resume from .localnet/ledger (state survives restarts)
#   backend/scripts/localnet.sh --fresh  delete the local chain and start again as a copy of devnet
#
# A fresh chain clones the devnet program and all its accounts (places, reviewers, reviews), so the
# app shows your real devnet data plus anything you add locally. Point the backend at it with
#   ANCHOR_PROVIDER_URL=http://127.0.0.1:8899 npm run dev
# and add test data with: node scripts/seed-local.js
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
DIR="$ROOT/.localnet"
LEDGER="$DIR/ledger"
PROGRAM_ID="$(node -e 'console.log(require(process.argv[1]).address)' "$ROOT/backend/config/solana/idl.json")"
DEVNET="https://api.devnet.solana.com"
export PATH="$HOME/.local/share/solana/install/active_release/bin:$PATH"

if [[ "${1:-}" == "--fresh" ]]; then rm -rf "$LEDGER" "$DIR/seed-manifest.json"; fi
mkdir -p "$DIR"

if [[ -d "$LEDGER" ]]; then
  echo "Resuming the local chain from $LEDGER"
  exec solana-test-validator --quiet --ledger "$LEDGER"
fi

echo "Creating a local chain as a copy of devnet program $PROGRAM_ID"
ACCOUNTS=$(curl -s "$DEVNET" -X POST -H 'Content-Type: application/json' \
  -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"getProgramAccounts\",\"params\":[\"$PROGRAM_ID\",{\"encoding\":\"base64\",\"dataSlice\":{\"offset\":0,\"length\":0}}]}" \
  | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).result.map(a=>"--clone "+a.pubkey).join(" ")))')
echo "Cloning $(wc -w <<<"$ACCOUNTS" | awk '{print $1/2}') accounts"
# shellcheck disable=SC2086
exec solana-test-validator --quiet --reset --ledger "$LEDGER" --url "$DEVNET" \
  --clone-upgradeable-program "$PROGRAM_ID" $ACCOUNTS
