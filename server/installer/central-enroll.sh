#!/usr/bin/env bash
# App-driven POS enrollment. Never rewrite an already linked agent.
set -Eeuo pipefail
umask 077
here="$(cd "$(dirname "$0")" && pwd -P)"
root="$HOME/.tars-pos-installer";dir="$HOME/.tars-central-agent"
[[ "$here" == "$root" && -f "$root/.setup-android-key" && ! -e "$root/pet-mode" && ! -L "$dir" ]]
[[ $# == 1 ]]
origin='https://tarspos-android.mateo15rg.workers.dev'
resume=false
if [[ "$1" == --resume ]];then resume=true;else [[ "$1" == "$origin" ]];read -r code;[[ "$code" =~ ^[a-f0-9]{64}$ ]];fi
export SVDIR="$PREFIX/var/service"
source "$here/supervisor-ready.sh"
mkdir -p -m 700 "$dir"
exec 9>"$dir/setup-app.lock";flock -n 9
name=tars-central-agent;svc="$SVDIR/$name";dest="$dir/service"
if [[ -e "$svc" || -L "$svc" ]];then
 [[ -L "$svc" && "$(readlink "$svc")" == "$dest" && -f "$dir/config.json" ]] || exit 1
fi
if [[ ! -f "$dir/config.json" ]];then
 [[ "$resume" == false ]]
 [[ ! -e "$dest" && ! -e "$svc" && ! -L "$svc" ]] || exit 1
 printf '%s' "$code" | node "$here/pos-central-agent.mjs" enroll "$origin"
elif [[ "$resume" == false ]];then
 echo 'Agente ya vinculado; usa verificar agente.' >&2;exit 1
fi
unset code
node - "$dir/config.json" "$origin" <<'JS'
const fs=require('fs'),c=JSON.parse(fs.readFileSync(process.argv[2]));
if(c.origin!==process.argv[3]||(c.product!==undefined&&c.product!=='pos')||!(/^[a-f0-9-]{36}$/.test(c.id))||!(/^[a-f0-9]{64}$/.test(c.key)))process.exit(1);
JS
if [[ ! -e "$dir/consent-set" ]];then
 [[ ! -e "$dir/allow-restart" ]] || exit 1
 touch "$dir/consent-set"
fi
if [[ ! -e "$dest" ]];then
 stage="$(mktemp -d "$dir/.app-service.XXXXXX")";trap 'rm -rf "$stage"' EXIT
 printf '#!%s/bin/bash\numask 077\nexec flock -n -F %q node %q\n' "$PREFIX" "$dir/agent.lock" "$here/pos-central-agent.mjs" > "$stage/run"
 chmod 700 "$stage/run";touch "$stage/down";mv -T "$stage" "$dest"
fi
[[ -d "$dest" && ! -L "$dest" && -x "$dest/run" ]]
if [[ ! -L "$svc" ]];then
 expected="$(printf '#!%s/bin/bash\numask 077\nexec flock -n -F %q node %q' "$PREFIX" "$dir/agent.lock" "$here/pos-central-agent.mjs")"
 [[ "$(cat "$dest/run")" == "$expected" ]] || exit 1
 ln -sT "$dest" "$svc"
fi
# Existing historical launchers are not rewritten by activation.
tars_enable_service "$name"
allow=no;[[ ! -f "$dir/allow-restart" ]] || allow=yes
node "$here/pos-central-ready.mjs" "$dir" "$(node -p 'Date.now()')" "$allow"
