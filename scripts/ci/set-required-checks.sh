#!/usr/bin/env bash
set -euo pipefail

# Sets required status checks for the default branch using the GitHub CLI.
# This does not create branch protection if it does not already exist; it only updates checks.
# Requirements: gh CLI authenticated with repo:admin scope, jq available locally.

BRANCH="${BRANCH:-main}"
REPO="${REPO:-$(gh repo view --json nameWithOwner -q .nameWithOwner)}"

REQUIRED_CHECKS=(
  "CI / Quality and Tests"
  "Wallet Core Docs / build-docs"
)

echo "Setting required status checks on $REPO@$BRANCH:"
printf ' - %s\n' "${REQUIRED_CHECKS[@]}"

args=()
for check in "${REQUIRED_CHECKS[@]}"; do
  args+=(-f "contexts[]=$check")
done

gh api \
  --method PATCH \
  -H "Accept: application/vnd.github+json" \
  "/repos/$REPO/branches/$BRANCH/protection/required_status_checks" \
  -f strict=true \
  "${args[@]}"

echo "Done."
