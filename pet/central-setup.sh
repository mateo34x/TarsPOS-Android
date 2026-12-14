#!/usr/bin/env bash
# Separate enrollment; never install the production POS agent.
set -euo pipefail
umask 077
here="$(cd "$(dirname "$0")" && pwd -P)"
root="$HOME/.tars-pet"
dir="$HOME/.tars-pet-central-agent"
test -f "$root/pet-mode" && test -f "$root/.setup-android-key"
test ! -L "$dir"
mkdir -p -m 700 "$dir"
exec 9>"$dir/setup.lock";flock -n 9
export SVDIR="$PREFIX/var/service"
source "$here/../server/installer/supervisor-ready.sh"
name=tars-pet-central-agent
svc="$SVDIR/$name"
dest="$dir/service"
if [[ -e "$svc" || -L "$svc" ]];then
 [[ -L "$svc" && "$(readlink "$svc")" == "$dest" ]] || exit 1
fi
if [[ ! -f "$dir/config.json" ]];then
 echo 'Usa únicamente un negocio registrado como TARS Pet en un Central compatible.'
 read -r -p 'URL HTTPS de Central (entorno validado): ' origin
 read -r -s -p 'Código de activación Pet: ' code;echo
 printf '%s' "$code" | node "$here/central-agent.mjs" enroll "$origin"
 unset code
fi
if [[ ! -f "$dir/consent-set" ]];then
 read -r -p '¿Autoriza reiniciar solo TARS Pet desde Central? [s/N] ' answer
 if [[ "$answer" == s || "$answer" == S ]];then touch "$dir/allow-restart";fi
 touch "$dir/consent-set"
fi
if [[ ! -d "$dest" ]];then
 stage="$(mktemp -d "$dir/.service.XXXXXX")";trap 'rm -rf "$stage"' EXIT
 printf '#!%s/bin/bash\numask 077\nexec flock -n %q node %q\n' "$PREFIX" "$dir/agent.lock" "$here/central-agent.mjs" > "$stage/run"
 chmod 700 "$stage/run";touch "$stage/down";mv -T "$stage" "$dest"
fi
if [[ ! -L "$svc" ]];then ln -sT "$dest" "$svc";fi
tars_enable_service "$name"
node "$here/central-check.mjs" "$dir" "$root"
echo 'Central Pet confirmado. La agenda y las fotos permanecen en el servidor local.'
