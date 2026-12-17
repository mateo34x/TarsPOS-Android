#!/usr/bin/env bash
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd -P)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
export HOME="$tmp"
for p in pos pet;do
 root="$tmp/.tars-pos-installer";lan="$tmp/.tars-private"
 if [[ "$p" == pet ]];then root="$tmp/.tars-pet";lan="$root/tls";fi
 mkdir "$root"
 if [[ "$p" == pet ]];then touch "$root/pet-mode";fi
 cp "$here/../commercial/access.js" "$root"
 bash "$here/mobile-identity.sh" "$p" > "$tmp/one"
 sha256sum "$root/.setup-iphone-key" "$root/.tars-app-admins.json" "$root/mobile-tls/"*.pem > "$tmp/check"
 bash "$here/mobile-identity.sh" "$p" > "$tmp/two"
 cmp "$tmp/one" "$tmp/two"
 sha256sum -c "$tmp/check"
 mv "$root/mobile-tls" "$lan"
 bash "$here/mobile-identity.sh" "$p" > "$tmp/three"
 cmp "$tmp/one" "$tmp/three"
 mv "$lan/key.pem" "$lan/previous"
 if bash "$here/mobile-identity.sh" "$p" 2>/dev/null;then exit 1;fi
 [[ ! -e "$lan/key.pem" && ! -e "$root/mobile-tls" ]]
done
