#!/usr/bin/env bash
# Builds the Vercel output the way the `build` job of main does (same CLI,
# default mode, `vercel build --prod`), but with a fake project and fake
# variables, and no VERCEL_TOKEN: nothing reaches Vercel. Then checks that the
# output declares the daily cron of vercel.json. Run from the repository root,
# after `npm ci`.
# It overwrites .vercel/project.json and .vercel/.env.production.local: meant
# for the CI and scratch copies, never for a checkout linked to the real
# project (it refuses one whose project.json names another project).
set -euo pipefail

fail() {
  echo "✕ $1: expected $2, received $3"
  exit 1
}

FAKE_PROJECT=prj_fake
CRON_PATH=/api/cron/refresh-movies
OUTPUT=.vercel/output/config.json

if [ -f .vercel/project.json ] && ! grep -q "\"projectId\":\"$FAKE_PROJECT\"" .vercel/project.json; then
  fail ".vercel/project.json" "absent or the fake project $FAKE_PROJECT" "another project (a linked checkout: use a scratch copy)"
fi

mkdir -p .vercel
cat >.vercel/project.json <<JSON
{"projectId":"$FAKE_PROJECT","orgId":"team_fake","settings":{"framework":"nextjs","nodeVersion":"24.x"}}
JSON
# Valid for src/env.ts, secret-free: the build never opens the database.
cat >.vercel/.env.production.local <<'ENV'
TMDB_ACCESS_TOKEN=fake-tmdb-token
DATABASE_URL=file:fake.db
BETTER_AUTH_SECRET=fake-secret-fake-secret-fake-secret-0000
BETTER_AUTH_URL=https://wewatch.example
SIGNUP=invite
ENV
rm -f "$OUTPUT"

env -u VERCEL_TOKEN npx --no vercel build --prod

[ -f "$OUTPUT" ] || fail "$OUTPUT" "a file" "nothing"
# Vercel copies vercel.json's crons into the output's top-level "crons".
crons="$(node -e '
  const config = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"));
  console.log((config.crons ?? []).map((cron) => cron.path).join(" ") || "no cron");
' "$OUTPUT")"
[[ " $crons " == *" $CRON_PATH "* ]] || fail "crons of $OUTPUT" "$CRON_PATH" "$crons"
echo "✓ Vercel build: $OUTPUT declares the cron $CRON_PATH"
