import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const exec=promisify(execFile);
async function main(){
const home=os.homedir(),dir=path.join(home,'.tars-pet-central-agent'),file=path.join(dir,'config.json'),root=path.join(home,'.tars-pet');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const secureOrigin=v=>{const u=new URL(v);if(u.protocol!=='https:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw Error('Se requiere origen HTTPS sin ruta.');return u.origin;};
const write=(p,v)=>{const temp=p+'.tmp';fs.writeFileSync(temp,JSON.stringify(v),{mode:0o600});fs.chmodSync(temp,0o600);fs.renameSync(temp,p);};
async function post(origin,route,data,key){const r=await fetch(origin+route,{method:'POST',headers:{'Content-Type':'application/json',...(key?{Authorization:'Bearer '+key}:{})},body:JSON.stringify(data),signal:AbortSignal.timeout(10000),redirect:'error'});if(!r.ok)throw Error('Central HTTP '+r.status);return r.json();}
if(!fs.existsSync(path.join(root,'pet-mode')))throw Error('Servidor Pet requerido');
fs.mkdirSync(dir,{recursive:true,mode:0o700});fs.chmodSync(dir,0o700);
if(process.argv[2]==='enroll'){
 if(fs.existsSync(file))throw Error('Agente ya vinculado; no se sobrescribe.');
 const origin=secureOrigin(process.argv[3]);
 let code='';for await(const c of process.stdin){code+=c;if(code.length>256)throw Error('Código de activación inválido');}
 if(!/^[a-f0-9]{64}$/.test(code.trim()))throw Error('Código de activación inválido');
 const r=await post(origin,'/v1/enroll/pet',{code:code.trim()});if(r.product!=='pet'||!/^[a-f0-9]{64}$/.test(r.key)||!/^[a-f0-9-]{36}$/.test(r.id))throw Error('Respuesta inválida');
 write(file,{origin,id:r.id,key:r.key,product:'pet'});console.log('Agente vinculado. Permiso de reinicio desactivado por defecto.');process.exit(0);
}
const cfg=JSON.parse(fs.readFileSync(file)),origin=secureOrigin(cfg.origin);
if(cfg.product!=='pet')throw Error('Credencial Pet requerida');
const support=()=>fs.existsSync(path.join(dir,'allow-restart'));
const localKey=()=>fs.readFileSync(path.join(root,'.setup-android-key'),'utf8').trim();
async function local(method='GET'){
 const r=await fetch('http://127.0.0.1:8866/api/server-control',{method,headers:{Authorization:'Bearer '+localKey(),'Content-Type':'application/json'},...(method==='POST'?{body:JSON.stringify({action:'restart'})}:{}),signal:AbortSignal.timeout(8000),redirect:'error'});if(!r.ok)throw Error('Supervisor no disponible');const result=await r.json();if(method==='GET'&&result.petAvailable!==true)throw Error('Supervisor incorrecto');return result;
}
function intelligence(){try{const ai=createRequire(import.meta.url)(path.join(root,'intelligence.js')).createIntelligence();const v=ai.status('pet');if(!v.metrics)return undefined;return {configured:v.configured,enabled:v.enabled,verified:v.verified,model:v.model,used:v.used,limit:v.limit,metrics:v.metrics};}catch{return undefined;}}
async function health(){try{const s=await local();return {server:s.serverState,api:s.api===true,whatsapp:s.whatsapp,tunnel:s.tunnel?.edge,printer:s.printer?.detected===true,database:s.database===true,remoteRestart:support(),intelligence:intelligence(),version:'0.0.8-pet'};}catch{return {server:'unavailable',remoteRestart:false,intelligence:intelligence(),version:'0.0.8-pet'};}}
const journal=path.join(dir,'last-job.json');
async function runJob(j){
 if(!j||j.action!=='restart'||!/^[a-f0-9-]{36}$/.test(j.id))return;
 let last;try{last=JSON.parse(fs.readFileSync(journal));}catch{}
 let state='uncertain';
 if(last?.id===j.id){state=last.state==='started'?'uncertain':last.state;}
 else{
  write(journal,{id:j.id,state:'started'});
  if(!support())state='denied';
  else try{
   const before=await local();if(before.job?.state==='running')state='denied';
   else if(!support())state='denied';
   else{await local('POST');for(let i=0;i<50;i++){await pause(2000);const s=await local();if(s.job?.action==='restart'&&s.job.state==='done'){state=s.api?'done':'uncertain';break;}if(s.job?.action==='restart'&&s.job.state==='error'){state='failed';break;}}}
  }catch{state='uncertain';}
  write(journal,{id:j.id,state});
 }
 await post(origin,'/v1/agent/result',{id:j.id,state},cfg.key);
}
const policyFile=path.join(dir,'policy.json'),attemptFile=path.join(dir,'last-attempt.json');
const runtime={version:'0.0.8-pet',pid:process.pid};
let paused=false,eventsEnabled=false,lastHealth=null,controlSeconds=0,interval=60;
let nextHeartbeat=0,nextControl=Infinity,nextLocal=Infinity;
try{paused=JSON.parse(fs.readFileSync(policyFile,'utf8')).paused===true;}catch{}
write(path.join(dir,'runtime-version.json'),runtime);
function policy(r){
 const next=policySchedule({paused,eventsEnabled,lastHealth,interval,controlSeconds,nextHeartbeat,nextControl,nextLocal},r,Date.now());
 ({paused,eventsEnabled,lastHealth,interval,controlSeconds,nextHeartbeat,nextControl,nextLocal}=next);
 write(policyFile,{paused,nextPollSeconds:interval,controlPollSeconds:controlSeconds});
}
function record(r,h){
 const at=Date.now();
 write(path.join(dir,'last-control-ack.json'),{id:cfg.id,at,paused,api:h.api===true,reported:r.reported===true,nextPollSeconds:interval,...runtime});
 if(!paused&&r.reported===true&&!h.controlOnly)write(path.join(dir,'last-ack.json'),{id:cfg.id,at,api:h.api===true,remoteRestart:h.remoteRestart===true,nextPollSeconds:interval,...runtime});
 write(attemptFile,{id:cfg.id,at,kind:paused?'paused':r.reported===true?(h.api===true?'reported':'local_unavailable'):'control',nextPollSeconds:interval,...runtime});
}
for(;;){
 const now=Date.now();
 if(now>=nextHeartbeat){
  try{
   const h={product:'pet',...(paused?{controlOnly:true}:await health())};
   const r=await post(origin,'/v1/agent/poll',h,cfg.key);
   nextHeartbeat=Date.now()+interval*1000;
   policy(r);
   if(!paused&&(r.reportRequired===true||h.controlOnly))nextHeartbeat=0;
   else nextHeartbeat=Date.now()+interval*1000;
   if(!paused&&!h.controlOnly&&r.reported===true)lastHealth=JSON.stringify(h);
   if(!paused&&eventsEnabled)nextLocal=Date.now()+2000;
   record(r,h);
   if(!paused&&r.job)await runJob(r.job);
  }catch(e){
   const http=String(e?.message).match(/^Central HTTP (\d{3})$/);
   const wait=http?.[1]==='429'?30:60;
   nextHeartbeat=Date.now()+wait*1000;
   nextControl=controlSeconds?Date.now()+Math.max(controlSeconds,wait)*1000:Infinity;
   nextLocal=Infinity;
   try{write(attemptFile,{id:cfg.id,at:Date.now(),kind:http?'http':'connection',...(http?{status:Number(http[1])}:{}),nextPollSeconds:wait,...runtime});}catch{}
   console.error('Central no disponible; se conserva TARS Pet local.');
  }
 }else if(now>=nextControl){
  try{
   const r=await post(origin,'/v1/agent/poll',{product:'pet',controlOnly:true,policyOnly:true},cfg.key);
   policy(r);
  }catch{nextControl=Date.now()+Math.max(controlSeconds,30)*1000;}
 }else if(now>=nextLocal){
  nextLocal=Date.now()+2000;
  if(paused||!eventsEnabled||lastHealth===null){nextLocal=Infinity;continue;}
  try{
   const h={product:'pet',...await health()},signature=JSON.stringify(h);
   if(signature!==lastHealth){
    const r=await post(origin,'/v1/agent/health',h,cfg.key);
    if(r.paused===true){policy(r);nextHeartbeat=Date.now()+interval*1000;}
    else if(r.reported===true)lastHealth=signature;
   }
  }catch(e){
   const code=String(e?.message);
   if(code==='Central HTTP 401'||code==='Central HTTP 403'){nextLocal=Infinity;}
   else nextLocal=Date.now()+(code==='Central HTTP 429'?5000:10000);
  }
 }
 await pause(Math.max(20,Math.min(1000,Math.min(nextHeartbeat,nextControl,nextLocal)-Date.now())));
}

}
// Deterministic scheduling shared by the live loop and regression tests.
// Lightweight policy checks never publish health or request a restart job.
export function policySchedule(state,r,now){
 const paused=r.paused===true,eventsEnabled=r.healthEvents===true;
 const interval=[60,120,180,300,600,900].includes(r.nextPollSeconds)?r.nextPollSeconds:60;
 const controlSeconds=[10,20,30,60,120].includes(r.controlPollSeconds)?r.controlPollSeconds:0;
 const next={...state,paused,eventsEnabled,interval,controlSeconds,nextControl:controlSeconds?now+controlSeconds*1000:Infinity};
 if(paused){next.lastHealth=null;next.nextLocal=Infinity;next.nextHeartbeat=now+interval*1000;}
 else if(state.paused||r.reportRequired===true){next.nextHeartbeat=0;next.lastHealth=null;next.nextLocal=Infinity;}
 else if(eventsEnabled&&next.nextLocal===Infinity&&next.lastHealth!==null){next.nextLocal=now+2000;}
 else if(!eventsEnabled){next.nextLocal=Infinity;}
 return next;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
