#!/usr/bin/env bash
set -euo pipefail
umask 077
here="$(cd "$(dirname "$0")" && pwd -P)"
base="$(cd "${1:?Uso: bash apply-overlay.sh RUTA_BOT RESPALDO_PRIVADO}" && pwd -P)"
backup="$(cd "${2:?Indica el respaldo del bot detenido}" && pwd -P)"
(
 cd "$here"
 sha256sum -c SHA256SUMS
)
(
 cd "$backup"
 sha256sum -c SHA256SUMS
 # Reject a backup from another tree or earlier commercial state.
 tar -xOf bot.tar ./index.js | cmp -s - "$base/index.js"
 tar -xOf bot.tar ./data-pos/orders.json | cmp -s - "$base/data-pos/orders.json"
 tar -xOf bot.tar ./baileys_auth_info/creds.json | cmp -s - "$base/baileys_auth_info/creds.json"
)
bash "$here/preflight.sh" "$base"
test ! -e "$backup/overlay-aplicado"
mkdir -m 700 "$backup/overlay-aplicado"
for source in "$here"/overlay/*.js; do
 name="${source##*/}"
 if [[ -L "$base/$name" ]]; then echo "Enlace inesperado: $name" >&2; exit 1; fi
 if [[ -f "$base/$name" ]]; then cp -p "$base/$name" "$backup/overlay-aplicado/$name"; fi
done
for source in "$here"/overlay/*.js; do
 name="${source##*/}"
 temp="$(mktemp "$base/.tars-overlay.XXXXXX")"
 cp "$source" "$temp"
 mv -f "$temp" "$base/$name"
done
echo 'Código preparado. Los datos y las sesiones siguen en su ubicación original.'
