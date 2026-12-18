#!/usr/bin/env bash
set -euo pipefail
root="$(mktemp -d "${RUNNER_TEMP:-$PWD}/tars-design-qa.XXXXXX")"
mkdir -p qa-screens
node app/qa/design04-server.cjs "$root" > qa-screens/server.log 2>&1 &
server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT
for ((i=0;i<20;i++)); do
  if [[ -s "$root/key" ]]; then break; fi
  kill -0 "$server"
  sleep 1
done
adb install "$1"
python3 app/qa/design04-ui.py qa-screens "$root/key"
