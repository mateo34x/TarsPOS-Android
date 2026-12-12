#!/usr/bin/env bash
set -euo pipefail
repo="$(cd "$(dirname "$0")/../.." && pwd -P)"
temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT
export HOME="$temp/home"
export PREFIX="$temp/prefix"
export PATH="$PREFIX/bin:$PATH"
mkdir -p "$HOME/.tars-autoconnect" "$HOME/.termux/boot" "$PREFIX/bin"
touch "$HOME/.tars-autoconnect/config.json"
for mock in sv svlogd cloudflared; do
    printf '#!/bin/sh\nexit 0\n' > "$PREFIX/bin/$mock"
    chmod 700 "$PREFIX/bin/$mock"
done
installer="$repo/server/termux/install-service.sh"
touch "$HOME/.termux/boot/tars-autoconnect"
if bash "$installer" pilot "$repo/ios/autoconnect"; then
    echo "El lanzador anterior debe bloquear la doble instalación" >&2
    exit 1
fi
rm "$HOME/.termux/boot/tars-autoconnect"
bash "$installer" pilot "$repo/ios/autoconnect"
service="$PREFIX/var/service/tars-autoconnect"
test -L "$service"
test -f "$service/down"
test -x "$service/run"
test -x "$service/finish"
test -x "$service/log/run"
test ! -e "$PREFIX/var/service/tars-commercial"
grep -F "$repo/ios/autoconnect/run.mjs" "$service/run" >/dev/null
grep -Fx n5 "$HOME/.tars-services/log/tars-autoconnect/config" >/dev/null
if bash "$installer" pilot "$repo/ios/autoconnect"; then
    echo "El servicio duplicado debe rechazarse" >&2
    exit 1
fi
echo "Termux service layout tests passed"
