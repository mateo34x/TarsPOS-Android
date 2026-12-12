#!/usr/bin/env bash
set -euo pipefail
umask 077
here="$(cd "$(dirname "$0")" && pwd -P)"
base="$(cd "${1:?Uso: bash start.sh RUTA_BOT}" && pwd -P)"
export NODE_PATH="$here/deps/node_modules${NODE_PATH:+:$NODE_PATH}"
export TARS_AUTH_DIR=baileys_auth_info
export TARS_WS_PATH="$here/deps/node_modules/ws"
test -f "$TARS_WS_PATH/package.json"
cd "$base"
command -v flock >/dev/null
exec flock -n -E 73 --no-fork "$base/.tars-commercial.lock" node "$base/index.js"
