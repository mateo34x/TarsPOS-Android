#!/usr/bin/env bash
set -euo pipefail
umask 077
base="$(cd "${1:?Uso: bash rollback-code.sh RUTA_BOT RESPALDO_PRIVADO}" && pwd -P)"
previous="$(cd "${2:?Indica la carpeta de respaldo}/overlay-aplicado" && pwd -P)"
test -f "$previous/index.js"
for source in "$previous"/*.js; do
 name="${source##*/}"
 if [[ -L "$base/$name" ]]; then echo "Enlace inesperado: $name" >&2; exit 1; fi
 temp="$(mktemp "$base/.tars-rollback.XXXXXX")"
 cp -p "$source" "$temp"
 mv -f "$temp" "$base/$name"
done
echo 'Código anterior restaurado. Verifica su compatibilidad con los datos actuales antes de iniciarlo.'
