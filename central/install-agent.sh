#!/usr/bin/env bash
set -euo pipefail
umask 077
here="$(cd "$(dirname "$0")" && pwd -P)"
: "${PREFIX:?Termux requerido}"
test -f "$HOME/.tars-pos-installer/.setup-android-key" || { echo 'Instala primero TARS POS.';exit 1; }
dir="$HOME/.tars-central-agent"
mkdir -p -m 700 "$dir"
existing=no
[[ ! -f "$dir/config.json" ]] || existing=yes
if [[ "$existing" == no ]]; then
 origin='https://tarspos-android.mateo15rg.workers.dev'
 echo 'Conectando con TARS Central del proveedor.'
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
  printf '#!%s/bin/bash\numask 077\nexec flock -n -F %q node %q\n' "$PREFIX" "$dir/agent.lock" "$here/agent.mjs" > "$stage/run"
  chmod 700 "$stage/run";touch "$stage/down"
  mv -T "$stage" "$dest";trap - EXIT
 fi
 [[ -x "$dest/run" ]] || { echo 'Servicio de agente incompleto.' >&2;exit 1; }
 ln -sT "$dest" "$svc"
fi
# Apply owner consent before the first heartbeat. A retry preserves the previous explicit choice.
if [[ ! -f "$dir/consent-set" ]];then
 read -r -p '¿El dueño autoriza reinicio remoto del POS? [s/N] ' answer
 if [[ "$answer" == s || "$answer" == S ]];then touch "$dir/allow-restart";else rm -f "$dir/allow-restart";fi
 touch "$dir/consent-set"
fi
allow=no
[[ ! -f "$dir/allow-restart" ]] || allow=yes
since="$(node -e 'console.log(Date.now())')"
termux-wake-lock
# Migrate only the exact historical launcher, never an unrelated/custom service.
expected_old="$(printf '#!%s/bin/bash\numask 077\nexec flock -n %q node %q' "$PREFIX" "$dir/agent.lock" "$here/agent.mjs")"
expected_new="$(printf '#!%s/bin/bash\numask 077\nexec flock -n -F %q node %q' "$PREFIX" "$dir/agent.lock" "$here/agent.mjs")"
actual="$(cat "$svc/run")"
if [[ "$actual" != "$expected_old" && "$actual" != "$expected_new" ]];then
 echo 'Lanzador no reconocido; no se modifica.' >&2;exit 1
fi
if [[ "$actual" == "$expected_old" ]] || ! node "$here/agent-process.mjs" current;then
 node "$here/agent-process.mjs" journal
 tars_wait_supervisor tars-central-agent
 sv -w 20 down tars-central-agent 8>&- 9>&-
 if ! flock -n "$dir/agent.lock" true;then
  node "$here/agent-process.mjs" orphan
  for ((i=0;i<20;i++));do flock -n "$dir/agent.lock" true && break;sleep 1;done
  flock -n "$dir/agent.lock" true || { echo 'Bloqueo del agente no liberado; se conserva configuración.' >&2;exit 1; }
 fi
 flock -n -F "$dir/agent.lock" true
 tmp="$(mktemp "$svc/.run.XXXXXX")"
 printf '%s\n' "$expected_new" > "$tmp";chmod 700 "$tmp";mv -f "$tmp" "$svc/run"
fi
tars_enable_service tars-central-agent || { echo 'Agente no confirmado; se conserva activación.' >&2;exit 1; }
for ((i=0;i<20;i++));do node "$here/agent-process.mjs" current && break;sleep 1;done
node "$here/agent-process.mjs" current || { echo 'No se confirmó el proceso de la versión nueva.' >&2;exit 1; }
node "$here/agent-ready.mjs" "$dir" "$since" "$allow" "$existing"
echo 'Agente vinculado, inicio automático habilitado y comunicación confirmada con Central.'
