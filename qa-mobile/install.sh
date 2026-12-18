#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
product="$(cat qa-mobile/product.txt)"
[[ "$product" == pos || "$product" == pet ]]
[[ -n "${PREFIX:-}" && -d "$PREFIX/var/service" ]]
for tool in node npm openssl sv; do command -v "$tool" >/dev/null || { echo "Falta $tool"; exit 1; }; done
node -e 'if(Number(process.versions.node.split(".")[0])<24)process.exit(1)'
npm ci --prefix mobile-installer-deps --omit=optional --ignore-scripts --no-audit --no-fund
node qa-mobile/installer.mjs install "$product"
echo "Registro QA (solo hash, no contiene claves privadas):"
node qa-mobile/installer.mjs registry "$product"
