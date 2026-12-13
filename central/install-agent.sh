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
source "$here/../server/installer/supervisor-ready.sh"
svc="$SVDIR/tars-central-agent"
mkdir -p "$SVDIR"
if [[ ! -e "$svc" && ! -L "$svc" ]];then
 dest="$dir/service"
 if [[ ! -d "$dest" ]];then
  stage="$(mktemp -d "$dir/.service.XXXXXX")"
  trap 'rm -rf "$stage"' EXIT
  printf '#!%s/bin/bash\numask 077\nexec flock -n %q node %q\n' "$PREFIX" "$dir/agent.lock" "$here/agent.mjs" > "$stage/run"
  chmod 700 "$stage/run";touch "$stage/down"
  mv -T "$stage" "$dest";trap - EXIT
 fi
 [[ -x "$dest/run" ]] || { echo 'Servicio de agente incompleto.' >&2;exit 1; }
 ln -sT "$dest" "$svc"
fi
termux-wake-lock
tars_enable_service tars-central-agent || { echo 'No se confirmó el agente; reintenta sin borrar la activación.' >&2;exit 1; }
echo 'Agente iniciado. El cliente debe autorizar localmente el reinicio remoto.'
read -r -p '¿Autorizar reinicio remoto del POS? [s/N] ' answer
if [[ "$answer" == s || "$answer" == S ]];then touch "$dir/allow-restart";else rm -f "$dir/allow-restart";fi
echo 'Para revocar permiso local: rm ~/.tars-central-agent/allow-restart'
