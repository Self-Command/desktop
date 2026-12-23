#!/bin/sh
# Post-deploy check through the HTTPS front door (Caddy): health, auth gate, SPA shell, optional login.
# Usage: verify.sh [https://host[:port]]
# Env: BILIMIND_DOMAIN (hostname to probe when no URL is given; default localhost),
#      BILIMIND_CA_CERT (PEM to trust, e.g. Caddy's local root.crt),
#      BILIMIND_VERIFY_INSECURE=1 (skip certificate verification),
#      BILIMIND_VERIFY_PASSWORD (optional: also check login and bootstrap)
set -eu

BASE="${1:-https://${BILIMIND_DOMAIN:-localhost}}"
BASE="${BASE%/}"

fetch() {
  if [ "${BILIMIND_VERIFY_INSECURE:-0}" = "1" ]; then
    curl -sS --max-time 15 -k "$@"
  elif [ -n "${BILIMIND_CA_CERT:-}" ]; then
    # Windows' schannel curl rejects a private CA that has no revocation list; Caddy's local CA has none.
    case "$(uname -s 2>/dev/null || echo unknown)" in
      MINGW*|MSYS*|CYGWIN*) curl -sS --max-time 15 --ssl-no-revoke --cacert "$BILIMIND_CA_CERT" "$@" ;;
      *) curl -sS --max-time 15 --cacert "$BILIMIND_CA_CERT" "$@" ;;
    esac
  else
    curl -sS --max-time 15 "$@"
  fi
}

FAILED=0
check() {
  if [ "$2" = "1" ]; then
    printf 'PASS %s\n' "$1"
  else
    printf 'FAIL %s%s\n' "$1" "${3:+  $3}"
    FAILED=1
  fi
}

# request <url> [curl args...] -> sets $code and $body (no temp files: works in Git Bash with Windows curl)
request() {
  req_url="$1"; shift
  resp=$(fetch -w '\n%{http_code}' "$@" "$req_url" || true)
  code=$(printf '%s\n' "$resp" | tail -n 1)
  body=$(printf '%s\n' "$resp" | sed '$d')
}

request "$BASE/api/health"
case "$body" in *'"ok":true'*) ok=1 ;; *) ok=0 ;; esac
[ "$code" = "200" ] || ok=0
check "GET /api/health is 200 ok" "$ok" "(got $code)"

request "$BASE/api/auth/me"
check "GET /api/auth/me without a session is 401" "$([ "$code" = "401" ] && echo 1 || echo 0)" "(got $code)"

request "$BASE/app"
if [ "$code" = "200" ] && printf '%s' "$body" | grep -q '__NUXT__'; then ok=1; else ok=0; fi
check "GET /app serves the SPA shell" "$ok" "(got $code)"

if [ -n "${BILIMIND_VERIFY_PASSWORD:-}" ]; then
  escaped=$(printf '%s' "$BILIMIND_VERIFY_PASSWORD" | sed 's/\\/\\\\/g; s/"/\\"/g')
  resp=$(printf '{"password":"%s"}' "$escaped" | fetch -w '\n%{http_code}' -H 'content-type: application/json' --data-binary @- "$BASE/api/auth/login" || true)
  code=$(printf '%s\n' "$resp" | tail -n 1)
  body=$(printf '%s\n' "$resp" | sed '$d')
  token=$(printf '%s' "$body" | sed -n 's/.*"token":"\([0-9a-f]\{64\}\)".*/\1/p')
  if [ "$code" = "200" ] && [ -n "$token" ]; then ok=1; else ok=0; fi
  check "POST /api/auth/login returns a session token" "$ok" "(got $code)"
  if [ -n "$token" ]; then
    request "$BASE/api/companion/bootstrap" -H "Authorization: Bearer $token"
    if [ "$code" = "200" ] && printf '%s' "$body" | grep -q '"subjects"'; then ok=1; else ok=0; fi
    check "GET /api/companion/bootstrap returns data" "$ok" "(got $code)"
    fetch -o /dev/null -X POST -H "Authorization: Bearer $token" "$BASE/api/auth/logout" || true
  fi
fi

if [ "$FAILED" -ne 0 ]; then
  printf 'verify: FAILED\n'
  exit 1
fi
printf 'verify: all checks passed\n'
