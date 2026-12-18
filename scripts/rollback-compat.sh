#!/usr/bin/env bash
# Proves a pull request's migrations are backward compatible (CLAUDE.md,
# « Migrations rétrocompatibles »): when the smoke test fails, the CI puts the
# previous release back online on the database the new code has migrated.
# Usage: bash scripts/rollback-compat.sh <base_dir> <pr_dir>, two checkouts of
# the pull request's base and of the pull request. Without a change in
# drizzle/, nothing to prove. Otherwise <base_dir>/drizzle becomes the pull
# request's, then the base's whole Chromium e2e (screenshots included: the
# base's own) runs there: its global setup migrates the worker databases with
# the pull request's migrations. No retry: an incompatible migration fails
# most tests, and retrying each would only push the job toward its timeout.
# <base_dir> is modified: a throwaway checkout.
set -euo pipefail

fail() {
  echo "✕ $1: expected $2, received $3"
  exit 1
}

[ "$#" -eq 2 ] || fail usage "<base_dir> <pr_dir>" "$# argument(s)"
base="$1"
pr="$2"
[ -d "$base/drizzle" ] || fail "$base/drizzle" "a directory" "nothing"
[ -d "$pr/drizzle" ] || fail "$pr/drizzle" "a directory" "nothing"

if diff -rq "$base/drizzle" "$pr/drizzle" >/dev/null; then
  echo "– aucune migration dans cette PR : rien à prouver"
  exit 0
fi

diff -rq "$base/drizzle" "$pr/drizzle" || true
rm -rf "$base/drizzle"
cp -R "$pr/drizzle" "$base/drizzle"

cd "$base"
npm ci
if ! npm run test:e2e -- --project=iphone --project=desktop --retries=0; then
  echo "✕ l'ancien code ne tourne pas sur la base migrée : migration non rétrocompatible (CLAUDE.md, « Migrations rétrocompatibles »)"
  exit 1
fi
echo "✓ l'ancien code tourne sur la base migrée par cette PR"
