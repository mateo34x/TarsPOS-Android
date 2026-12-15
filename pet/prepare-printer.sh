#!/usr/bin/env bash
set -euo pipefail
umask 077
here="$(cd "$(dirname "$0")" && pwd -P)"
[[ -n "$PREFIX" && -f "$HOME/.tars-pet/pet-mode" && ! -L "$HOME/TarsPet" ]] || { echo 'Instala primero TARS PET';exit 1; }
pkg install termux-api clang libusb pkg-config -y
mkdir -p -m 700 "$HOME/TarsPet"
[[ ! -L "$HOME/TarsPet/printer_dynamic" ]] || exit 1
tmp="$(mktemp "$HOME/TarsPet/.driver.XXXXXX")"
trap 'rm -f "$tmp"' EXIT
cc -std=gnu11 -O2 -Wall -Wextra -Werror '-DTARS_PRINTER_DIR="TarsPet"' "$here/../server/installer/printer_dynamic.c" -o "$tmp" $(pkg-config --cflags --libs libusb-1.0)
chmod 700 "$tmp"
mv -T "$tmp" "$HOME/TarsPet/printer_dynamic"
echo 'Controlador PET preparado. Abre Termux:API y conecta solo la impresora. Control del servidor > Comprobar impresora > Imprimir prueba USB.'
