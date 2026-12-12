#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail
umask 077

here="$(cd "$(dirname "$0")" && pwd -P)"
"$BASH" "$here/../../server/termux/install-service.sh" pilot "$here"
echo 'Para activar, inicia termux-services y usa sv-enable tars-autoconnect.'
echo 'Consulta ios/INSTALL-PHONES.md para el arranque opcional con Termux:Boot.'
