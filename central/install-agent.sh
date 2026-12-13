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
  printf '#!%s/bin/bash\numask 077\nexec flock -n %q node %q\n' "$PREFIX" "$dir/agent.lock" "$here/agent.mjs" > "$stage/run"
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
tars_enable_service tars-central-agent || { echo 'Agente no confirmado; se conserva activación.' >&2;exit 1; }
if [[ "$existing" == yes ]];then
 # Reload the previously running JS only after checking its local operation journal.
 if ! node -e 'const fs=require("fs");try{const x=JSON.parse(fs.readFileSync(process.argv[1]));process.exit(x.version==="0.0.4"?0:1)}catch{process.exit(1)}' "$dir/runtime-version.json";then
  if ! node -e 'const fs=require("fs");try{const x=JSON.parse(fs.readFileSync(process.argv[1]));process.exit(x.state==="started"?1:0)}catch(e){process.exit(e.code==="ENOENT"?0:1)}' "$dir/last-job.json";then
   echo 'Hay un reinicio previo pendiente o incierto. No se interrumpe el agente.' >&2;exit 1
  fi
  sv -w 20 restart tars-central-agent 8>&- 9>&- || { echo 'No se confirmó la actualización del agente.' >&2;exit 1; }
 fi
 node "$here/agent-ready.mjs" "$dir" "$since" "$allow" existing
else
 node "$here/agent-ready.mjs" "$dir" "$since" "$allow"
fi
echo 'Agente vinculado, inicio automático habilitado y comunicación confirmada con Central.'
