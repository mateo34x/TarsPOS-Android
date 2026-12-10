#!/usr/bin/env bash
set -euo pipefail
umask 077
base="$(cd "${1:?Uso: bash backup.sh RUTA_BOT NUEVA_CARPETA_PRIVADA}" && pwd -P)"
destination="$(realpath -m "${2:?Indica una carpeta privada nueva}")"
case "$destination/" in "$base/"*) echo 'Usa una carpeta externa al árbol del bot.' >&2; exit 2;; esac
mkdir -m 700 "$destination"
tar -C "$base" -cpf "$destination/bot.tar" .
(
 cd "$destination"
 tar -tf bot.tar >/dev/null
 sha256sum bot.tar > SHA256SUMS
 sha256sum -c SHA256SUMS
)
