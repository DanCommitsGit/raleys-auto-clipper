#!/bin/bash
# Usage: run.sh <account> [options for index.js]
# Reads settings from .env.<account> and the login from <account>_cookies.json.
cd "$(dirname "${BASH_SOURCE[0]}")" || exit 1

account="$1"
if [ -z "$account" ] || [ ! -f ".env.$account" ]; then
    echo "Usage: $0 <account> [options], where .env.<account> exists" >&2
    exit 1
fi
shift

# Chrome's setuid sandbox helper, used by browser login
# export CHROME_DEVEL_SANDBOX=/opt/google/chrome/chrome-sandbox

# Separate files per account, so two runs can overlap
export LOG_FILE="autoclip-$account.log"
export LOGIN_DEBUG_DIR="debug/$account"

exec node --env-file=".env.$account" index.js \
    --loadCookies --saveCookies --cookiesFile "./${account}_cookies.json" \
    "$@"
