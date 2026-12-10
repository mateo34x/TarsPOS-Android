#!/usr/bin/env bash
set -euo pipefail
base="$(cd "${1:?Uso: bash preflight.sh RUTA_BOT}" && pwd -P)"
here="$(cd "$(dirname "$0")" && pwd -P)"
export NODE_PATH="$here/deps/node_modules${NODE_PATH:+:$NODE_PATH}"
node - "$base" <<'JS'
const fs=require('node:fs');
const path=require('node:path');
const root=process.argv[2];
const [major,minor]=process.versions.node.split('.').map(Number);
if(major<22||(major===22&&minor<12))throw Error('Se requiere Node.js 22.12 o posterior');
const required=[
 'utils/runtime.js','utils/processLock.js','utils/logger.js','utils/quietSignal.js',
 'utils/common.js','utils/rateLimit.js','utils/soundSticker.js','utils/sendLimiter.js',
 'utils/groupCache.js','utils/tempCleaner.js','utils/ffmpegQueue.js','utils/stats.js',
 'utils/stickerJobs.js','utils/networkMonitor.js','config/owner.js','config/settings.js',
 ...['stickers','toimg','tomp4','namesticker','recortar','owner','audio','pos'].map(n=>'plugins/'+n+'.js'),
 'data-pos/orders.json','baileys_auth_info/creds.json'
];
const missing=required.filter(f=>!fs.statSync(path.join(root,f),{throwIfNoEntry:false})?.isFile());
for(const dep of ['pino','ws','@whiskeysockets/baileys']){
 try{require.resolve(dep,{paths:[root]});}
 catch{
  try{if(dep!=='ws')throw Error();require.resolve(dep);}
  catch{missing.push(dep+' (dependencia Node)');}
 }
}
if(missing.length){
 console.error('Faltan componentes: '+missing.join(', '));
 process.exit(1);
}
const db=JSON.parse(fs.readFileSync(path.join(root,'data-pos/orders.json'),'utf8'));
if(!db.orders||typeof db.orders!=='object'||!db.active||!Array.isArray(db.seen)||!Number.isSafeInteger(db.next)){
 throw Error('Esquema comercial pendiente de revisar');
}
console.log('Preflight correcto: módulos, dependencias, sesión disponible y estructura de pedidos');
JS
