#!/usr/bin/env bash
# Linux CI only. No production credentials or linked WhatsApp.
set -euo pipefail
umask 077
repo="$(cd "$(dirname "$0")/../.." && pwd -P)"
[[ "$(uname -o)" == GNU/Linux ]] || exit 77
tmp="$(mktemp -d)"
cleanup(){
 for pid in "${runtime:-}" "${control:-}";do
  if [[ -n "$pid" ]];then kill "$pid" 2>/dev/null || true; wait "$pid" || true;fi
 done
 rm -rf "$tmp"
}
trap cleanup EXIT
export npm_config_cache="${npm_config_cache:-$HOME/.npm}"
export HOME="$tmp" PREFIX="$tmp/prefix"
mkdir -p "$PREFIX/var/service"
if [[ -f "$repo/pet/install.sh" ]];then
 root="$HOME/.tars-pet"
 mkdir "$root"; touch "$root/pet-mode"
 cp "$repo/server/commercial/"*.js "$root/"
 cp "$repo/server/installer/"{config.cjs,runtime.cjs,control.cjs} "$root/"
 cp "$repo/server/installer/runtime-deps/"{package.json,package-lock.json} "$root/"
 (cd "$root"; node -e "require('./config.cjs').create('.', {name:'Test PET',address:'',phone:''})"
 npm ci --prefer-offline --omit=dev --ignore-scripts --no-audit --no-fund
 node runtime.cjs --check)
else
 root="$HOME/.tars-pos-installer"
 printf 'Test POS\n\n' | bash "$repo/server/installer/install.sh" prepare
fi
cd "$root"
node -e "require('fs').writeFileSync('.setup-android-key',require('./access').issue('.', 'test-device'))"
node control.cjs & control=$!
for round in 1 2;do
 node runtime.cjs & runtime=$!
 node - <<'JS'
const assert=require('node:assert/strict'),fs=require('node:fs');
const pet=fs.existsSync('pet-mode'),key=fs.readFileSync('.setup-android-key','utf8');
const url=pet?'http://127.0.0.1:8866/api/pet-agenda?mode=test':'http://127.0.0.1:8766/api/dashboard?mode=test';
const query=k=>fetch(url,{redirect:'error',signal:AbortSignal.timeout(2000),headers:{'Content-Type':'application/json',Authorization:'Bearer '+k},...(pet?{method:'POST',body:'{"action":"management"}'}:{})});
(async()=>{
 for(let i=0;i<40;i++){
  const r=await query(key).catch(()=>null);
  if(r?.ok){
   const d=await r.json();
   assert.ok(pet?Array.isArray(d.owners):d.deployment==='commercial'&&Array.isArray(d.products));
   assert.equal((await query('0'.repeat(64))).status,401);
   console.log('API OK, clave ajena rechazada');return;
  }
  await new Promise(resolve=>setTimeout(resolve,250));
 }
 throw Error('Servicio no disponible');
})();
JS
 kill -0 "$control" "$runtime"
 kill "$runtime";wait "$runtime";runtime=''
done
