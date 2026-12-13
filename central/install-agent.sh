#!/usr/bin/env bash
set -euo pipefail
umask 077
here="$(cd "$(dirname "$0")" && pwd -P)"
: "${PREFIX:?Termux requerido}"
test -f "$HOME/.tars-pos-installer/.setup-android-key" || { echo 'Instala primero TARS POS.';exit 1; }
dir="$HOME/.tars-central-agent"
mkdir -p -m 700 "$dir"
if [[ ! -f "$dir/config.json" ]]; then
 read -r -p 'URL HTTPS de Central: ' origin
 read -r -s -p 'Código de activación: ' code;echo
 printf '%s' "$code" | node "$here/agent.mjs" enroll "$origin"
 unset code
fi
export SVDIR="$PREFIX/var/service"
svc="$SVDIR/tars-central-agent"
mkdir -p "$SVDIR"
if [[ ! -e "$svc" ]];then
 mkdir -m 700 "$svc"
 printf '#!%s/bin/bash\nexec flock -n %q node %q\n' "$PREFIX" "$dir/agent.lock" "$here/agent.mjs" > "$svc/run"
 chmod 700 "$svc/run"
fi
source "$PREFIX/etc/profile.d/start-services.sh"
sv-enable tars-central-agent
sv -w 15 start tars-central-agent
echo 'Agente iniciado. El cliente debe autorizar localmente el reinicio remoto.'
read -r -p '¿Autorizar reinicio remoto del POS? [s/N] ' answer
if [[ "$answer" == s || "$answer" == S ]];then touch "$dir/allow-restart";else rm -f "$dir/allow-restart";fi
echo 'Para revocar permiso local: rm ~/.tars-central-agent/allow-restart'
