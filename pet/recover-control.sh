#!/usr/bin/env bash
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd -P)"
export SVDIR="$PREFIX/var/service"
[[ -f "$HOME/.tars-pet/pet-mode" && -L "$SVDIR/tars-pet-control" && "$(readlink "$SVDIR/tars-pet-control")" == "$HOME/.tars-pet-services/tars-pet-control" ]] || exit 1
source "$here/../server/installer/supervisor-ready.sh"
tars_enable_service tars-pet-control
