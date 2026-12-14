#!/usr/bin/env bash
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd -P)"
temp="$(mktemp -d)"
pid=''
cleanup(){ if [[ -n "$pid" ]];then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true;fi;rm -rf "$temp"; }
trap cleanup EXIT
mkdir "$temp/runtime"
root="$temp/runtime"
cp "$here/runtime-deps/"{package.json,package-lock.json} "$root/"
cp "$here/"{runtime.cjs,config.cjs} "$root/"
cp "$here/../commercial/"*.js "$root/"
(
 cd "$root"
 npm ci --omit=dev --ignore-scripts --no-audit --no-fund
 node -e 'require("./config.cjs").create(process.cwd(),{name:"TARS POS",address:"",phone:"570000000000"});'
 node runtime.cjs --check
 test ! -e baileys_auth_info
 # Full runtime smoke test: no credentials and no network pairing attempt.
 key="$(node -e 'console.log(require("./access").issue(process.cwd(),"offline-test"))')"
 node runtime.cjs > "$temp/offline.log" 2>&1 &
 runtime_pid=$!
 trap 'kill "$runtime_pid" 2>/dev/null || true; wait "$runtime_pid" 2>/dev/null || true' EXIT
 node - "$key" <<'JS'
(async()=>{
 const assert=require('node:assert/strict'),key=process.argv[2],base='http://127.0.0.1:8768';
 let d;
 for(let i=0;i<40;i++){
  try{
   const r=await fetch(base+'/api/dashboard?mode=test',{headers:{Authorization:'Bearer '+key},signal:AbortSignal.timeout(1000)});
   if(r.ok){d=await r.json();break;}
  }catch{}
  await new Promise(r=>setTimeout(r,250));
 }
 assert.equal(d?.deployment,'commercial');
 assert.ok(Array.isArray(d.products));
 const auth=await fetch(base+'/api/dashboard?mode=test');
 assert.equal(auth.status,401);
 const h=await fetch(base+'/api/session-health?mode=real',{headers:{Authorization:'Bearer '+key}});
 assert.equal((await h.json()).state,'disconnected');
 assert.equal(require('node:fs').existsSync('baileys_auth_info'),false);
 console.log('POS offline: API autenticada, catálogo y estado WhatsApp independiente verificados.');
})().catch(e=>{console.error(e);process.exitCode=1});
JS
 kill -0 "$runtime_pid"
 test ! -e baileys_auth_info
)
