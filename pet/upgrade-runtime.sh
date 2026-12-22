#!/usr/bin/env bash
# Upgrade only the PET runtime. Never touch POS, agent, tunnel, TLS, or credentials.
set -euo pipefail
umask 077
export npm_config_cache="${npm_config_cache:-$HOME/.npm}"
here="$(cd "$(dirname "$0")" && pwd -P)"
repo="$(cd "$here/.." && pwd -P)"
root="$HOME/.tars-pet"
state="$HOME/.tars-pet-services"
export SVDIR="$PREFIX/var/service"
[[ -d "$root" && ! -L "$root" && -f "$root/pet-mode" && -f "$root/.setup-android-key" ]] || { echo 'No se encontró una instalación PET compatible';exit 1; }
if [[ "${1:-}" != --locked-upgrade ]];then
 flock -n -o -E 73 "$HOME/.tars-pet-setup.lock" flock -n -o -E 73 "$root/.remote.lock" bash "$here/upgrade-runtime.sh" --locked-upgrade || { code=$?;echo "Actualización no completada (código $code). No borres datos." >&2;exit "$code"; }
 # Refresh telemetry agent after runtime lock is released. Never reset enrollment.
 if [[ -f "$HOME/.tars-pet-central-agent/config.json" ]];then
  if ! bash "$here/upgrade-agent.sh";then echo 'Servidor PET actualizado. Agente Central requiere revisión; no se borraron credenciales.' >&2;fi
 elif [[ ! -e "$SVDIR/tars-pet-central-agent" && ! -L "$SVDIR/tars-pet-central-agent" ]];then
  if ! bash "$here/upgrade-central.sh";then echo 'Servidor PET actualizado; revisa los archivos de vinculación Central.' >&2;fi
 fi
 exit 0
fi
runtime=tars-pet-runtime
control=tars-pet-control
for svc in "$runtime" "$control";do
 [[ -L "$SVDIR/$svc" && "$(readlink "$SVDIR/$svc")" == "$state/$svc" && -x "$SVDIR/$svc/run" ]] || { echo 'Servicio PET no reconocido';exit 1; }
done
node - "$root" <<'JS'
const fs=require('fs'),root=process.argv[2],key=fs.readFileSync(root+'/.setup-android-key','utf8');
(async()=>{
 for(const mode of ['real','test']){const file=root+'/data-pet/'+mode+'/agenda.json';if(fs.existsSync(file)){const d=JSON.parse(fs.readFileSync(file));if(d.version!==1||!d.appointments||!d.settings||!d.outbox)throw Error('Agenda incompatible');if(Object.values(d.appointments).some(a=>a.printStatus==='sending'))throw Error('Impresión en curso; comprueba papel');}}
 if(require(root+'/access').identify(root,'Bearer '+key)?.role!=='admin')throw Error('Clave local inválida');
 const response=await fetch('http://127.0.0.1:8866/api/server-control?mode=test',{headers:{Authorization:'Bearer '+key},redirect:'error',signal:AbortSignal.timeout(8000)});
 if(!response.ok)throw Error('Supervisor no confirmado');const d=await response.json();if(d.job?.state==='running')throw Error('Hay una operación en curso');
})().catch(e=>{console.error(e.message);process.exitCode=1});
JS
stage="$(mktemp -d "$HOME/.tars-pet-upgrade.XXXXXX")"
trap 'rm -rf "$stage"' EXIT
source "$repo/server/installer/stage-runtime.sh"
mkdir "$stage/new" "$stage/old"
driver="$HOME/TarsPet/printer_dynamic"
driver_changed=0
if [[ -e "$driver" ]];then
 [[ -f "$driver" && ! -L "$driver" ]] || { echo 'Controlador USB inesperado';exit 1; }
 command -v clang >/dev/null && command -v pkg-config >/dev/null || { echo 'Falta clang/pkg-config para actualizar el controlador USB. Instala las dependencias y repite.';exit 1; }
 clang -std=gnu11 -O2 -Wall -Wextra -Werror '-DTARS_PRINTER_DIR="TarsPet"' "$repo/server/installer/printer_dynamic.c" -o "$stage/driver.new" $(pkg-config --cflags --libs libusb-1.0)
 chmod 700 "$stage/driver.new"
fi
for file in access.js app-api.js auth-store.js autonomous-agent.js autonomous-turn-metrics.js business-settings.js catalog.js commercial.js draft-flow.js draft-store.js emergency-alert.js inbound-ledger.js intelligence.js order-change.js order-interpreter.js pet-booking.js pet-intake.js pet-management.js pet.js read-model.js reconnect-policy.js recovery-store.js session-guard.js smart-orders.js sqlite-preflight.js tool-schemas.js usb-printer.js whatsapp-menu.js;do
 cp "$repo/server/commercial/$file" "$stage/new/"
done
cp "$repo/server/installer/"{runtime.cjs,control.cjs,config.cjs} "$stage/new/"
for f in "$stage/new/"*.js "$stage/new/"*.cjs;do node --check "$f";done
for f in "$here/"{central-setup.sh,upgrade-agent.sh,upgrade-central.sh};do bash -n "$f";done
for f in "$here/"{central-agent.mjs,central-check.mjs};do node --check "$f";done
prepare_runtime
for f in "$stage/new/"*;do
 name="${f##*/}"
 [[ ! -L "$root/$name" && ( ! -e "$root/$name" || -f "$root/$name" ) ]] || exit 1
 if [[ -f "$root/$name" ]];then cp -p "$root/$name" "$stage/old/"
 else touch "$stage/added-$name";fi
done
was_runtime=0;was_control=0;changed=0;maintenance=0;done_ok=0
case "$(sv status "$runtime")" in
 run:*) was_runtime=1 ;;
 down:*) ;;
 *) echo 'Estado PET desconocido. Revisa el supervisor antes de actualizar.' >&2;exit 1 ;;
esac
[[ "$(sv status "$control")" == run:* ]] || { echo 'Supervisor PET no disponible' >&2;exit 1; }
was_control=1
finish(){
 code=$?;trap - EXIT;set +e
 rollback_failed(){ echo "Recuperación incompleta. Conserva $stage y $backup" >&2;exit 1; }
 if [[ "$maintenance" == 1 && "$done_ok" == 0 ]];then
  if [[ "${driver_changed:-0}" == 1 ]];then install -m 700 "$stage/driver.old" "$stage/driver.restore" && mv -T "$stage/driver.restore" "$driver" || rollback_failed;fi
  echo 'Actualización no confirmada. Restaurando código anterior, sin borrar datos.' >&2
  if [[ "$changed" == 1 ]];then
   sv -w 30 stop "$control";sv -w 30 stop "$runtime"
   for f in "$stage/old/"*;do install -m 600 "$f" "$stage/code.restore" && mv -T "$stage/code.restore" "$root/${f##*/}" || rollback_failed;done
   restore_dependencies || { echo "Error recuperando dependencias. Conserva $stage y $backup" >&2; exit 1; }
   for added in "$stage"/added-*;do [[ ! -f "$added" ]] || rm -f "$root/${added##*/added-}" || rollback_failed;done
  fi
  [[ "$was_runtime" == 1 ]] && sv -w 20 start "$runtime"
  [[ "$was_control" == 1 ]] && sv -w 20 start "$control"
 fi
 rm -rf "$stage";exit "$code"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP
maintenance=1
sv -w 30 stop "$control";sv -w 30 stop "$runtime"
mkdir -p -m 700 "$HOME/tars-pet-respaldos"
backup="$(mktemp -d "$HOME/tars-pet-respaldos/pre-runtime.XXXXXX")"
flock -n "$root/.lock" tar --exclude=node_modules --exclude=.lock --exclude=.access-lock -C "$root" -cf "$backup/pet.tar" .
verify_snapshot pet.tar
if [[ -f "$stage/driver.new" ]];then
 cp -p "$driver" "$stage/driver.old"
 install -m 700 "$stage/driver.new" "$stage/driver.install";mv -T "$stage/driver.install" "$driver";driver_changed=1
fi
echo "Respaldo privado verificado: $backup"
changed=1
activate_dependencies
for f in "$stage/new/"*;do install -m 600 "$f" "$stage/code.new";mv -T "$stage/code.new" "$root/${f##*/}";done
node "$root/runtime.cjs" --check
if [[ "$was_runtime" == 1 ]];then sv -w 20 start "$runtime";fi
if [[ "$was_control" == 1 ]];then sv -w 20 start "$control";fi
if [[ "$was_runtime" == 1 && "$was_control" == 1 ]];then
 node - "$root" <<'JS'
const fs=require('fs'),key=fs.readFileSync(process.argv[2]+'/.setup-android-key','utf8');
(async()=>{for(let i=0;i<30;i++){try{const r=await fetch('http://127.0.0.1:8866/api/pet-agenda?mode=test',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:'{"action":"management"}',redirect:'error',signal:AbortSignal.timeout(2000)});if(r.ok&&Array.isArray((await r.json()).owners))return;}catch{}await new Promise(r=>setTimeout(r,1000));}throw Error('Agenda no confirmada');})().catch(e=>{console.error(e.message);process.exitCode=1});
JS
fi
done_ok=1
echo 'PET actualizado; citas, WhatsApp, Central, credenciales y TLS conservados.'
echo 'Si falta el controlador USB, utiliza Preparar impresora de la guía.'
