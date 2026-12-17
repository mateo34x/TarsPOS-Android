#!/usr/bin/env bash
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd -P)"
source "$here/connection.sh"
source "$here/stage-runtime.sh"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
# Force absence of wlan0 even on a developer machine.
node(){
 if [[ "$2" == *networkInterfaces* ]];then return 1;fi
 command node "$@"
}
[[ "$(printf '1.2\n8.8.8.8\n192.168.1.2\n' | tars_lan_address)" == 192.168.1.2 ]]
code=0
printf '10.0.0.400\n\n' | tars_lan_address || code=$?
[[ "$code" == 2 ]]
export HOME="$tmp"
mkdir "$HOME/.tars-central-agent" "$HOME/.tars-pet-central-agent" "$HOME/.tars-intelligence"
for dir in "$HOME"/.tars-*;do echo '{}' > "$dir/config.json";done
root="$tmp/root";backup="$tmp/backup";stage="$tmp/stage"
mkdir "$root" "$backup" "$stage"
echo original > "$root/business.json"
tar -C "$root" -cf "$backup/pos.tar" .
verify_snapshot pos.tar
[[ "$(stat -c %a "$backup/private.tar")" == 600 ]]
tar -tf "$backup/private.tar" | grep -Fx '.tars-central-agent/config.json'
if tar -tf "$backup/private.tar" | grep -q 'pet-central';then exit 1;fi
tar -C "$root" -cf "$backup/pet.tar" .
verify_snapshot pet.tar
tar -tf "$backup/private.tar" | grep -Fx '.tars-pet-central-agent/config.json'
if tar -tf "$backup/private.tar" | grep -q '^.tars-central-agent';then exit 1;fi
tar -tf "$backup/private.tar" | grep -Fx '.tars-intelligence/config.json'
echo changed > "$root/business.json"
if (set -e;verify_snapshot pos.tar);then echo 'No se detectó alteración' >&2;exit 1;fi
[[ "$(printf '\n' | tars_connection_mode)" == auto ]]
[[ "$(printf '0\n2\n' | tars_connection_mode)" == local ]]
[[ "$(printf '3\n' | tars_connection_mode)" == remote ]]
