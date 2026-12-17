#!/usr/bin/env bash
set -euo pipefail
umask 077
here="$(cd "$(dirname "$0")" && pwd -P)"
repo="$(cd "$here/../.." && pwd -P)"
root="$HOME/.tars-pos-installer"
export SVDIR="${PREFIX:?Termux requerido}/var/service"
exec 9>"$HOME/.tars-setup.lock"
flock -n 9

node - "$root" <<'JS'
const fs=require('node:fs'),p=process.argv[2];
const d=JSON.parse(fs.readFileSync(p+'/data-pos/orders.json'));
if(!d.catalog||!Array.isArray(d.catalog.slots))throw Error('Solo actualizaciones con catálogo dinámico');
JS

stage="$(mktemp -d "$HOME/.tars-update.XXXXXX")"
name=tars-installer-pos
control=tars-installer-control
was=0; control_was=0; control_enabled=0; maintenance=0; installed=0; completed=0
has_service=0
if [[ -e "$SVDIR/$name" ]];then has_service=1;fi
if [[ "$has_service" == 1 ]] && sv status "$name" | grep -q '^run:'; then was=1; fi
if sv status "$control" 2>/dev/null | grep -q '^run:'; then control_was=1; fi
if [[ -e "$SVDIR/$control" && ! -e "$SVDIR/$control/down" ]]; then control_enabled=1; fi
finish(){
 status=$?
 trap - EXIT
 set +e
 if [[ "$maintenance" == 1 && "$completed" == 0 ]]; then
  if [[ "${driver_changed:-0}" == 1 ]];then install -m 700 "$stage/driver.old" "$driver.restore" && mv -T "$driver.restore" "$driver";fi
  echo 'Actualización interrumpida. Restaurando únicamente el código anterior.' >&2
  if [[ "$installed" == 1 ]]; then
   if [[ "$has_service" == 1 ]];then sv -w 30 stop "$name";fi
   if [[ -e "$SVDIR/$control" ]]; then
    sv -w 30 stop "$control"
    if [[ "$control_enabled" == 0 ]]; then sv-disable "$control"; fi
   fi
   for previous in "$stage/old/"*; do
    [[ -f "$previous" ]] || continue
    file="${previous##*/}"
    install -m 600 "$previous" "$root/$file.restore" && mv -T "$root/$file.restore" "$root/$file"
   done
   for added in "$stage"/added-*; do
    [[ ! -f "$added" ]] || rm -f "$root/${added##*/added-}"
   done
  fi
  if [[ "$control_was" == 1 ]]; then sv -w 20 start "$control"; fi
  if [[ "$was" == 1 ]]; then sv -w 20 start "$name"; fi
 fi
 rm -rf "$stage"
 exit "$status"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
mkdir "$stage/new" "$stage/old"
driver="$HOME/TarsPOS/printer_dynamic"
driver_changed=0
if [[ -e "$driver" ]];then
 [[ -f "$driver" && ! -L "$driver" ]] || { echo 'Controlador USB inesperado';exit 1; }
 command -v clang >/dev/null && command -v pkg-config >/dev/null || { echo 'Falta clang/pkg-config para actualizar el controlador USB. Instala las dependencias y repite.';exit 1; }
 clang -std=gnu11 -O2 -Wall -Wextra -Werror "$here/printer_dynamic.c" -o "$stage/driver.new" $(pkg-config --cflags --libs libusb-1.0)
 chmod 700 "$stage/driver.new"
fi
for n in access app-api auth-store business-settings catalog commercial draft-flow draft-store order-change order-interpreter payment whatsapp-menu emergency-alert read-model reconnect-policy recovery-store session-guard smart-orders usb-printer intelligence autonomous-agent autonomous-turn-metrics sqlite-preflight inbound-ledger;do
 cp "$repo/server/commercial/$n.js" "$stage/new/"
done
cp "$here/"{config.cjs,runtime.cjs,control.cjs,recover-control.sh} "$stage/new/"
  cp "$here/"{central-enroll.sh,supervisor-ready.sh} "$stage/new/"
  cp "$repo/central/agent.mjs" "$stage/new/pos-central-agent.mjs"
  cp "$repo/central/agent-ready.mjs" "$stage/new/pos-central-ready.mjs"
for f in "$stage/new/"*.js "$stage/new/"*.cjs "$stage/new/"*.mjs; do node --check "$f"; done
for f in "$stage/new/"*.sh; do bash -n "$f"; done

maintenance=1
if [[ "$has_service" == 1 ]];then sv -w 30 stop "$name";fi
if [[ -e "$SVDIR/$control" ]]; then sv -w 30 stop "$control"; fi
mkdir -p -m 700 "$HOME/tars-respaldos"
backup="$(mktemp -d "$HOME/tars-respaldos/pre-r5.XXXXXX")"
flock -n "$root/.lock" tar --exclude=node_modules --exclude=.lock --exclude=.access-lock -C "$root" -cf "$backup/pos.tar" .
(cd "$backup";sha256sum pos.tar > SHA256SUMS;sha256sum -c SHA256SUMS)
if [[ -f "$stage/driver.new" ]];then
 cp -p "$driver" "$backup/printer_dynamic.previous"
 cp -p "$driver" "$stage/driver.old"
 install -m 700 "$stage/driver.new" "$driver.new";mv -T "$driver.new" "$driver";driver_changed=1
fi
echo "Respaldo privado verificado: $backup"
for f in "$stage/new/"*; do
 file="${f##*/}"
 [[ ! -L "$root/$file" ]] || { echo 'Archivo de código inesperado';exit 1; }
 if [[ -f "$root/$file" ]]; then cp -p "$root/$file" "$stage/old/$file"; else touch "$stage/added-$file"; fi
done
installed=1
for f in "$stage/new/"*; do
 file="${f##*/}"
 install -m 600 "$f" "$root/$file.new"
 mv -T "$root/$file.new" "$root/$file"
done
node "$root/runtime.cjs" --check
if [[ "$has_service" == 0 ]];then
 completed=1
 echo "Preparación parcial actualizada; continuar con el instalador."
 exit 0
fi
bash "$here/control-service.sh" 9>&-
if [[ "$was" == 1 ]]; then bash "$here/install.sh" start 9>&-; fi
for _ in $(seq 1 25); do
 control_code="$(curl --noproxy '*' -s -o /dev/null -w '%{http_code}' --max-time 2 http://127.0.0.1:8766/api/server-control || true)"
 pos_code="$(curl --noproxy '*' -s -o /dev/null -w '%{http_code}' --max-time 2 'http://127.0.0.1:8768/api/dashboard?mode=test' || true)"
 if [[ "$control_code" == 401 && ( "$was" == 0 || "$pos_code" == 401 ) ]]; then
  completed=1
  # Existing app-managed Central agent loads its new code after a safe restart.
  agent_dir="$HOME/.tars-central-agent";agent_svc="$SVDIR/tars-central-agent"
  if [[ -f "$agent_dir/config.json" && -L "$agent_svc" && "$(readlink "$agent_svc")" == "$agent_dir/service" && -f "$agent_svc/run" ]];then
   expected_agent="$(printf '#!%s/bin/bash\numask 077\nexec flock -n -F %q node %q' "$PREFIX" "$agent_dir/agent.lock" "$root/pos-central-agent.mjs")"
   if [[ "$(cat "$agent_svc/run")" == "$expected_agent" ]] && sv status tars-central-agent | grep -q '^run:' && node - "$agent_dir" <<'JS'
const fs=require('fs'),f=process.argv[2]+'/last-job.json';try{if(fs.existsSync(f)&&['started','uncertain'].includes(JSON.parse(fs.readFileSync(f)).state))process.exit(1);}catch{process.exit(1);}
JS
   then
    if ! sv -w 20 restart tars-central-agent;then echo 'Agente Central requiere revisión; POS actualizado.' >&2;fi
   else echo 'Agente Central conservado; verifica su actualización sin cambiar credenciales.' >&2;fi
  fi
  echo 'POS actualizado. Datos, credenciales y sesión conservados.'
  exit 0
 fi
 sleep 1
done
echo 'El servicio no pasó la comprobación de inicio.' >&2
exit 1
