#!/usr/bin/env bash
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd -P)"
output="$(realpath -m "${1:?Indica el archivo .tar.gz de destino}")"
temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT
stage="$temp/TARS-POS-servidor-1.0.0-rc.2"
mkdir -p "$stage/overlay" "$stage/deps"
for name in access app-api payment-accounts auth-store business-settings catalog commercial draft-flow draft-store order-change order-interpreter payment whatsapp-menu emergency-alert read-model reconnect-policy recovery-store session-guard smart-orders usb-printer intelligence pii-redactor autonomous-agent autonomous-turn-metrics sqlite-preflight inbound-ledger tool-schemas tars-brain tars-runtime-bridge rt-runtime rt-schema rt-store rt-domain-pos rt-agent index; do
 cp "$here/../commercial/$name.js" "$stage/overlay/"
done
cp "$here/../package.json" "$here/../package-lock.json" "$stage/deps/"
cp "$here"/{README.md,preflight.sh,backup.sh,apply-overlay.sh,rollback-code.sh,start.sh,install-service.sh} "$stage/"
(
 cd "$stage"
 find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum > "$temp/SHA256SUMS"
 mv "$temp/SHA256SUMS" .
)
tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner -C "$temp" -cf - "${stage##*/}" | gzip -n > "$output"
