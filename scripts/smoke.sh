#!/usr/bin/env bash
# Runs the production build the way Unkey does and checks it from the outside.
# Needs DATABASE_URL and SESSION_SECRET, or a .env file with them, and a migrated database.
set -euo pipefail
cd "$(dirname "$0")/.."

# Not 8080, so it can run next to `bun run dev`.
export PORT="${PORT:-8081}"
base="http://127.0.0.1:${PORT}"
log="$(mktemp)"

bun run build
bun run start >"$log" 2>&1 &
pid=$!

fail() {
  echo "FAIL $1"
  cat "$log"
  kill -KILL "$pid" 2>/dev/null || true
  exit 1
}

for _ in $(seq 1 60); do
  curl -fs -o /dev/null "$base/healthz" && break
  sleep 0.25
done
kill -0 "$pid" 2>/dev/null || fail "the server did not start"

expect() {
  local want="$1" path="$2" text="$3" body status
  body="$(curl -s -w '\n%{http_code}' "$base$path")" || fail "$path did not answer"
  status="${body##*$'\n'}"
  [[ "$status" == "$want" ]] || fail "$path answered $status, not $want"
  [[ "$body" == *"$text"* ]] || fail "$path does not contain: $text"
  echo "OK   $path $status"
}

expect 200 /healthz '"database":{"status":"pass"'
expect 200 /login 'Sign in'
expect 200 /demo 'Interactive demo'
expect 303 / ''
expect 200 /openapi.json '"openapi":"3.1.0"'
expect 200 /docs 'createApiReference'
expect 303 /app ''
expect 404 /no-such-link 'Page not found'
expect 401 /v1/links 'missing_principal'

kill -TERM "$pid"
code=0
wait "$pid" || code=$?
[[ "$code" == 143 ]] || fail "exit code after SIGTERM was $code, not 143"
echo "OK   stopped on SIGTERM"
