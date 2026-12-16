#!/usr/bin/env bash
# PET agent only: retain enrollment, consent, WhatsApp, agenda, POS and tunnel.
set -Eeuo pipefail
umask 077
here="$(cd "$(dirname "$0")" && pwd -P)"
root="$HOME/.tars-pet"; dir="$HOME/.tars-pet-central-agent"
export SVDIR="$PREFIX/var/service"
name=tars-pet-central-agent; svc="$SVDIR/$name"; dest="$dir/service"
source "$here/../server/installer/supervisor-ready.sh"
[[ -f "$root/pet-mode" && -d "$root/central" && ! -L "$root/central" && ! -L "$dir" && -f "$dir/config.json" ]]
[[ -L "$svc" && "$(readlink "$svc")" == "$dest" && -f "$dest/run" && ! -L "$dest/run" && ! -e "$dest/down" ]]
[[ "$(sv status "$name")" == run:* ]]
exec 9>"$dir/setup.lock";flock -n 9
target="$root/central/central-agent.mjs"
[[ -f "$target" && ! -L "$target" ]]
actual="$(cat "$dest/run")"
oldScript=''
for candidate in "$target" "$here/central-agent.mjs";do
 for flag in '-n' '-n -F';do
  expected="$(printf '#!%s/bin/bash\numask 077\nexec flock %s %q node %q' "$PREFIX" "$flag" "$dir/agent.lock" "$candidate")"
  if [[ "$actual" == "$expected" ]];then oldScript="$candidate";break 2;fi
 done
done
[[ -n "$oldScript" ]] || { echo 'Lanzador no reconocido; no se modifica.' >&2;exit 1; }
node --check "$here/central-agent.mjs"
node "$here/central-check.mjs" "$dir" "$root"
node - "$dir" <<'JS'
const fs=require('fs'),p=process.argv[2]+'/last-job.json';
if(fs.existsSync(p)&&['started','uncertain'].includes(JSON.parse(fs.readFileSync(p)).state))throw Error('Hay un reinicio pendiente de revisión.');
JS
backup="$(mktemp -d "$dir/.upgrade.XXXXXX")"
cp -p "$target" "$backup/agent.mjs";cp -p "$dest/run" "$backup/run"
cp "$here/central-agent.mjs" "$backup/new-agent.mjs"
printf '#!%s/bin/bash\numask 077\nexec flock -n -F %q node %q\n' "$PREFIX" "$dir/agent.lock" "$target" > "$backup/new-run"
chmod 700 "$backup/new-run"
changed=false
rollback(){
 local rc=$?
 trap - EXIT
 if [[ "$rc" != 0 ]];then
  if [[ "$changed" == true ]];then
   sv -w 20 down "$name" 9>&- || true
   if flock -n "$dir/agent.lock" true;then
    cp -p "$backup/agent.mjs" "$target";cp -p "$backup/run" "$dest/run"
   else echo 'Bloqueo aún activo; restauración manual requerida. Respaldo: '"$backup" >&2;exit "$rc";fi
  fi
  tars_enable_service "$name" || true
  echo 'Actualización no confirmada. Respaldo: '"$backup" >&2
 fi
 exit "$rc"
}
trap rollback EXIT
sv -w 20 down "$name" 9>&-
if ! flock -n "$dir/agent.lock" true;then
 # Historical flock without -F may leave its node child orphaned.
 # Terminate only the exact recorded orphan, never another service.
 node - "$dir" "$oldScript" <<'JS'
const fs=require('fs'),[dir,script]=process.argv.slice(2);
const r=JSON.parse(fs.readFileSync(dir+'/runtime-version.json'));
if(!Number.isSafeInteger(r.pid)||r.pid<=1||!['0.0.6-pet','0.0.7-pet','0.0.8-pet'].includes(r.version))throw Error('PID no reconocido');
const proc='/proc/'+r.pid,args=fs.readFileSync(proc+'/cmdline','utf8').split('\0').filter(Boolean),status=fs.readFileSync(proc+'/status','utf8');
if(args.at(-1)!==script||!args.slice(0,-1).some(x=>x.split('/').pop()==='node')||!/^PPid:\s+1\s*$/m.test(status))throw Error('Proceso no identificado como agente huérfano PET');
if(fs.existsSync(dir+'/last-job.json')&&['started','uncertain'].includes(JSON.parse(fs.readFileSync(dir+'/last-job.json')).state))throw Error('Reinicio pendiente');
process.kill(r.pid,'SIGTERM');
JS
 for i in $(seq 1 20);do flock -n "$dir/agent.lock" true && break;sleep 1;done
 flock -n "$dir/agent.lock" true
fi
changed=true
mv -f "$backup/new-agent.mjs" "$target"
mv -f "$backup/new-run" "$dest/run"
started="$(node -p 'Date.now()')"
tars_enable_service "$name"
node - "$dir" "$target" "$started" <<'JS'
const fs=require('fs'),[dir,script,start]=process.argv.slice(2),read=n=>JSON.parse(fs.readFileSync(dir+'/'+n,'utf8'));
(async()=>{for(let i=0;i<45;i++){try{
 const r=read('runtime-version.json'),a=read('last-control-ack.json'),c=read('config.json');
 const args=fs.readFileSync('/proc/'+r.pid+'/cmdline','utf8').split('\0').filter(Boolean);
 if(r.version==='0.0.8-pet'&&a.version===r.version&&a.pid===r.pid&&a.id===c.id&&a.at>=Number(start)&&args.at(-1)===script){console.log('Agente PET 0.0.8 autenticado. Vinculación conservada.');return;}
 }catch{}await new Promise(r=>setTimeout(r,1000));}throw Error('Nueva señal Central no confirmada');})().catch(e=>{console.error(e.message);process.exitCode=1;});
JS
echo 'Actualización PET completada. Respaldo: '"$backup"
