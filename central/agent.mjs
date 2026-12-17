import {createRequire} from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const exec=promisify(execFile);
const home=os.homedir(),dir=path.join(home,'.tars-central-agent'),file=path.join(dir,'config.json'),root=path.join(home,'.tars-pos-installer');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const secureOrigin=v=>{const u=new URL(v);if(u.protocol!=='https:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw Error('Se requiere origen HTTPS sin ruta.');return u.origin;};
const write=(p,v)=>{const temp=p+'.tmp';fs.writeFileSync(temp,JSON.stringify(v),{mode:0o600});fs.chmodSync(temp,0o600);fs.renameSync(temp,p);};
async function post(origin,route,data,key){const r=await fetch(origin+route,{method:'POST',headers:{'Content-Type':'application/json',...(key?{Authorization:'Bearer '+key}:{})},body:JSON.stringify(data),signal:AbortSignal.timeout(10000),redirect:'error'});if(!r.ok)throw Error('Central HTTP '+r.status);return r.json();}
fs.mkdirSync(dir,{recursive:true,mode:0o700});fs.chmodSync(dir,0o700);
if(process.argv[2]==='enroll'){
 if(fs.existsSync(file))throw Error('Agente ya vinculado; no se sobrescribe.');
 const origin=secureOrigin(process.argv[3]);
 let code='';for await(const c of process.stdin){code+=c;if(code.length>256)throw Error('Código de activación inválido');}
 if(!/^[a-f0-9]{64}$/.test(code.trim()))throw Error('Código de activación inválido');
 const r=await post(origin,'/v1/enroll',{code:code.trim()});if(!/^[a-f0-9]{64}$/.test(r.key))throw Error('Respuesta inválida');
 write(file,{origin,id:r.id,key:r.key});console.log('Agente vinculado. Permiso de reinicio desactivado por defecto.');process.exit(0);
}
const cfg=JSON.parse(fs.readFileSync(file)),origin=secureOrigin(cfg.origin);
const support=()=>fs.existsSync(path.join(dir,'allow-restart'));
const localKey=()=>fs.readFileSync(path.join(root,'.setup-android-key'),'utf8').trim();
async function local(method='GET'){
 const r=await fetch('http://127.0.0.1:8766/api/server-control',{method,headers:{Authorization:'Bearer '+localKey(),'Content-Type':'application/json'},...(method==='POST'?{body:JSON.stringify({action:'restart'})}:{}),signal:AbortSignal.timeout(8000),redirect:'error'});if(!r.ok)throw Error('Supervisor no disponible');return r.json();
}
function intelligence(){try{const v=createRequire(import.meta.url)(path.join(root,'intelligence.js')).createIntelligence().status('pet');return {used:v.used,limit:v.limit,metrics:v.metrics};}catch{return undefined;}}
async function health(){try{const s=await local();return {server:s.serverState,api:s.api===true,whatsapp:s.whatsapp,tunnel:s.tunnel?.edge,printer:s.printer?.detected===true,database:s.database===true,remoteRestart:support(),intelligence:intelligence(),version:'0.0.6'};}catch{return {server:'unavailable',remoteRestart:false,intelligence:intelligence(),version:'0.0.6'};}}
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
const policyFile=path.join(dir,'policy.json');
let delay=60,paused=false,eventsEnabled=false,lastHealth=null;
const runtime={version:'0.0.6',pid:process.pid};
const attemptFile=path.join(dir,'last-attempt.json');
try{paused=JSON.parse(fs.readFileSync(policyFile,'utf8')).paused===true;}catch{}
write(path.join(dir,'runtime-version.json'),runtime);
for(;;){
 try{
  const h=paused?{controlOnly:true}:await health();
  const r=await post(origin,'/v1/agent/poll',h,cfg.key);
  paused=r.paused===true;eventsEnabled=r.healthEvents===true;
  if(paused)lastHealth=null;
  else if(r.reported===true&&!h.controlOnly)lastHealth=JSON.stringify(h);
  const interval=[60,120,180,300,600,900].includes(r.nextPollSeconds)?r.nextPollSeconds:60;
  const at=Date.now();
  write(policyFile,{paused,nextPollSeconds:interval});
  write(path.join(dir,'last-control-ack.json'),{id:cfg.id,at,paused,api:h.api===true,reported:r.reported===true,nextPollSeconds:interval,...runtime});
  delay=interval;
  if(!paused&&r.reportRequired===true)delay=1;
  if(!paused&&r.reported===true&&!h.controlOnly)write(path.join(dir,'last-ack.json'),{id:cfg.id,at,api:h.api===true,remoteRestart:h.remoteRestart===true,nextPollSeconds:interval,...runtime});
  write(attemptFile,{id:cfg.id,at,kind:paused?'paused':r.reported===true?(h.api===true?'reported':'local_unavailable'):'control',nextPollSeconds:interval,...runtime});
  if(!paused&&r.job)await runJob(r.job);
 }catch(e){
  const http=typeof e?.message==='string'?e.message.match(/^Central HTTP (\d{3})$/):null;
  eventsEnabled=false;lastHealth=null;
  delay=Math.max(60,delay);
  try{write(attemptFile,{id:cfg.id,at:Date.now(),kind:http?'http':'connection',...(http?{status:Number(http[1])}:{}),nextPollSeconds:delay,...runtime});}catch{}
  console.error('Central no disponible; se conserva el POS local.');
 }
 const deadline=Date.now()+delay*1000+Math.floor(Math.random()*3000);
 while(Date.now()<deadline){
  await pause(Math.min(5000,Math.max(0,deadline-Date.now())));
  if(Date.now()>=deadline||paused||!eventsEnabled||lastHealth===null)continue;
  try{
   const next=await health(),signature=JSON.stringify(next);
   if(signature===lastHealth)continue;
   const r=await post(origin,'/v1/agent/health',{...next,product:'pos'},cfg.key);
   if(r.paused===true){paused=true;lastHealth=null;break;}
   if(r.reported===true)lastHealth=signature;
  }catch{eventsEnabled=false;break;}
 }
 if(!eventsEnabled&&!paused&&Date.now()<deadline)await pause(deadline-Date.now());
}
