#!/usr/bin/env bash
set -euo pipefail
umask 077
[[ "$(uname -o)" == GNU/Linux ]] || exit 77
repo="$(realpath "$1")"
tmp="$(mktemp -d)"
cleanup(){
 for pid in "${runtime:-}" "${control:-}";do
  if [[ -n "$pid" ]];then kill "$pid" 2>/dev/null || true; wait "$pid" || true;fi
 done
 rm -rf "$tmp"
}
trap cleanup EXIT
export HOME="$tmp" PREFIX="$tmp/prefix"
root="$tmp/.tars-pos-installer";product=pos
if [[ -d "$repo/pet" ]];then root="$tmp/.tars-pet";product=pet;mkdir "$root";touch "$root/pet-mode";fi
mkdir -p "$root" "$PREFIX/var/service"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=127.0.0.1' -addext subjectAltName=IP:127.0.0.1 -keyout "$tmp/edge.key" -out "$tmp/edge.crt" 2>/dev/null
cp "$repo/server/commercial/"*.js "$root/"
cp "$repo/server/installer/"{runtime.cjs,config.cjs,control.cjs} "$root/"
ln -s "$repo/server/installer/runtime-deps/node_modules" "$root/node_modules"
(cd "$root";node -e "require('./config.cjs').create('.', {name:'TARS QA',address:'',phone:''})";node runtime.cjs --check)
bash "$repo/server/installer/mobile-identity.sh" "$product"
node "$root/runtime.cjs" & runtime=$!
node "$root/control.cjs" & control=$!
entry=e2e.mjs
if [[ "${2:-}" == --isolated ]];then entry=isolated.mjs;fi
NODE_EXTRA_CA_CERTS="$tmp/edge.crt" timeout 45 node "$(dirname "$0")/$entry" "$repo" "$tmp"
