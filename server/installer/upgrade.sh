#!/usr/bin/env bash
set -euo pipefail
umask 077
here="$(cd "$(dirname "$0")" && pwd -P)"
repo="$(cd "$here/../.." && pwd -P)"
root="$HOME/.tars-pos-installer"
export SVDIR="$PREFIX/var/service"
exec 9>"$HOME/.tars-setup.lock";flock -n 9
node - "$root" <<'JS'
const fs=require('fs'),p=process.argv[2];const d=JSON.parse(fs.readFileSync(p+'/data-pos/orders.json'));if(!d.catalog)throw Error('Solo actualizaciones R2 o R3 con catálogo dinámico');
JS
was=0;if sv status tars-installer-pos | grep -q '^run:';then was=1;fi
sv -w 30 stop tars-installer-pos
if [[ -e "$SVDIR/tars-installer-control" ]];then sv -w 30 stop tars-installer-control;fi
mkdir -p -m 700 "$HOME/tars-respaldos"
backup="$(mktemp -d "$HOME/tars-respaldos/pre-r3.XXXXXX")"
flock -n "$root/.lock" tar --exclude=node_modules --exclude=.lock --exclude=.access-lock -C "$root" -cf "$backup/pos.tar" .
(cd "$backup";sha256sum pos.tar > SHA256SUMS;sha256sum -c SHA256SUMS)
echo "Respaldo verificado: $backup"
stage="$(mktemp -d "$HOME/.tars-update.XXXXXX")";trap 'rm -rf "$stage"' EXIT
for n in access app-api auth-store catalog commercial draft-flow draft-store order-change order-interpreter whatsapp-menu emergency-alert read-model reconnect-policy recovery-store session-guard smart-orders;do cp "$repo/server/commercial/$n.js" "$stage/";done
cp "$here/"{config.cjs,runtime.cjs,control.cjs} "$stage/"
for f in "$stage/"*.js "$stage/"*.cjs;do node --check "$f";done
for f in "$stage/"*;do install -m 600 "$f" "$root/$(basename "$f").new";mv -T "$root/$(basename "$f").new" "$root/$(basename "$f")";done
node "$root/runtime.cjs" --check
bash "$here/control-service.sh"
if [[ "$was" == 1 ]];then bash "$here/install.sh" start;fi
for i in $(seq 1 20);do if [[ "$(curl --noproxy '*' -s -o /dev/null -w '%{http_code}' --max-time 2 http://127.0.0.1:8766/api/server-control || true)" == 401 ]];then echo 'Control autenticado disponible. Conservadas sesión, datos y claves.';exit 0;fi;sleep 1;done
echo 'Control no disponible. Respaldo conservado; revisar Termux.' >&2;exit 1
