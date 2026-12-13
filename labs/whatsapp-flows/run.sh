#!/usr/bin/env bash
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd -P)"
node --check "$here/lab.cjs"
node --test "$here/protocol.test.cjs" "$here/sequence.test.cjs"
mkdir -p -m 700 "$HOME/.tars-whatsapp-flow-lab"
exec flock -n "$HOME/.tars-whatsapp-flow-lab/.lock" node "$here/lab.cjs"
