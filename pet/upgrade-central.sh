#!/usr/bin/env bash
# Upgrade only the Pet supervisor and bundled Central enrollment files.
# Agenda, WhatsApp, API keys and POS services are never modified.
set -Eeuo pipefail
umask 077
here="$(cd "$(dirname "$0")" && pwd -P)"
root="$HOME/.tars-pet"
state="$HOME/.tars-pet-services"
agent="$HOME/.tars-pet-central-agent"
export SVDIR="$PREFIX/var/service"
source "$here/../server/installer/supervisor-ready.sh"
[[ -d "$root" && ! -L "$root" && -f "$root/pet-mode" && -f "$root/.setup-android-key" ]]
[[ -L "$SVDIR/tars-pet-control" && "$(readlink "$SVDIR/tars-pet-control")" == "$state/tars-pet-control" ]]
exec 8>"$HOME/.tars-pet-setup.lock";flock -n 8
# An already enrolled agent may still point at an older checkout; require
# a separately verified migration rather than silently switching credentials.
if [[ -e "$agent/config.json" || -e "$SVDIR/tars-pet-central-agent" || -L "$SVDIR/tars-pet-central-agent" ]];then
 echo 'Agente Central ya instalado: requiere actualización específica; no se modificaron datos.' >&2
 exit 1
fi
[[ ! -L "$root/control.cjs" && -f "$root/control.cjs" && ! -L "$root/central" ]]
stage="$(mktemp -d "$root/.central-update.XXXXXX")"
mkdir "$stage/new" "$stage/old" "$stage/new/central"
cp "$here/../server/installer/control.cjs" "$stage/new/control.cjs"
cp "$here/"{central-setup.sh,central-agent.mjs,central-check.mjs} "$stage/new/central/"
cp "$here/../server/installer/supervisor-ready.sh" "$stage/new/central/"
node --check "$stage/new/control.cjs"
node --check "$stage/new/central/central-agent.mjs"
node --check "$stage/new/central/central-check.mjs"
bash -n "$stage/new/central/central-setup.sh"
changed=false
rollback(){
 local rc=$?
 trap - EXIT
 if [[ "$changed" == true && "$rc" != 0 ]];then
  sv -w 20 stop tars-pet-control || true
  if [[ -f "$stage/old/control.cjs" ]];then mv -f "$stage/old/control.cjs" "$root/control.cjs";fi
  if [[ -e "$stage/old/central" ]];then
   rm -rf "$root/central";mv "$stage/old/central" "$root/central"
  elif [[ ! -e "$stage/new/central" ]];then rm -rf "$root/central";fi
  tars_enable_service tars-pet-control || echo 'Revisa el supervisor PET; respaldo en '"$stage" >&2
  echo 'Actualización no confirmada; se intentó restaurar el controlador anterior.' >&2
  exit "$rc"
 fi
 if [[ "$rc" == 0 ]];then echo "Actualización verificada. Respaldo del controlador: $stage/old";fi
 exit "$rc"
}
trap rollback EXIT
sv -w 30 stop tars-pet-control
changed=true
mv "$root/control.cjs" "$stage/old/control.cjs"
if [[ -e "$root/central" ]];then mv "$root/central" "$stage/old/central";fi
mv "$stage/new/control.cjs" "$root/control.cjs"
mv "$stage/new/central" "$root/central"
tars_enable_service tars-pet-control
node - "$root" <<'JS'
const fs=require('node:fs'),root=process.argv[2],key=fs.readFileSync(root+'/.setup-android-key','utf8').trim();
(async()=>{for(let i=0;i<20;i++){try{
 const r=await fetch('http://127.0.0.1:8866/api/server-control',{headers:{Authorization:'Bearer '+key},signal:AbortSignal.timeout(3000)});
 const s=await r.json();
 if(r.ok&&s.petAvailable===true&&s.central?.available===true){console.log('Control PET y activación Central disponibles.');return;}
 }catch{}await new Promise(r=>setTimeout(r,500));}throw Error('Control PET no confirmado');})().catch(e=>{console.error(e.message);process.exitCode=1;});
JS
