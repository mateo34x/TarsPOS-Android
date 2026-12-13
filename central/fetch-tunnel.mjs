import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const [ip]=process.argv.slice(2),home=os.homedir();
const cfg=JSON.parse(fs.readFileSync(path.join(home,'.tars-central-agent/config.json'),'utf8'));
if(cfg.origin!=='https://tarspos-android.mateo15rg.workers.dev'||!/^[a-f0-9]{64}$/.test(cfg.key))throw Error('Activación Central inválida');
const res=await fetch(cfg.origin+'/v1/agent/tunnel',{method:'POST',headers:{Authorization:'Bearer '+cfg.key,'Content-Type':'application/json'},body:JSON.stringify({ip}),redirect:'error',signal:AbortSignal.timeout(20000)});
if(!res.ok){console.error('Central HTTP '+res.status+': prepara acceso privado con esta IP en TARS Central.');process.exit(1);}
const r=await res.json();
if(typeof r.token!=='string'||!/^eyJ[A-Za-z0-9+/=_-]{30,2048}$/.test(r.token)||!/^tars-pos-[a-f0-9-]{36}$/.test(r.networkName))throw Error('Respuesta inválida');
const dir=path.join(home,'.tars-tunnel');fs.mkdirSync(dir,{recursive:true,mode:0o700});
const file=path.join(dir,'token');
fs.writeFileSync(file,r.token,{flag:'wx',mode:0o600});
console.log('Token individual recibido sin mostrarlo. Red virtual: '+r.networkName);
