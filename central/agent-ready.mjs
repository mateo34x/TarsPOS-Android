import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
export const VERSION='0.0.5';
const intervals=[60,120,180,300,600,900];
const interval=v=>intervals.includes(v)?v:60;
export const waitBudget=v=>Math.max(180,2*interval(v)+45)*1000;
// Only current runtime and current business receipts can satisfy installation.
export function currentReceipt(config,ack,runtime,now=Date.now()){
 return typeof config?.id==='string'&&config.id.length>0&&ack?.id===config.id&&runtime?.version===VERSION&&ack.version===VERSION&&Number.isSafeInteger(runtime.pid)&&runtime.pid>0&&ack.pid===runtime.pid&&Number.isFinite(ack.at)&&ack.at<=now&&now-ack.at<=Math.max(90,interval(ack.nextPollSeconds)+20)*1000;
}
export function readyState(config,control,ack,runtime,since,now=Date.now(),permission=false,existing=false){
 if(!currentReceipt(config,control,runtime,now)||(!existing&&control.at<since))return 'waiting';
 if(control.paused===true)return 'paused';
 if(control.paused!==false)return 'waiting';
 if(!currentReceipt(config,ack,runtime,now)||(!existing&&ack.at<since)||ack.api!==true||ack.remoteRestart!==permission)return 'waiting';
 return 'active';
}
const read=(dir,name)=>{try{return JSON.parse(fs.readFileSync(path.join(dir,name),'utf8'));}catch{return null;}};
function alive(runtime){try{if(runtime?.version!==VERSION||!Number.isSafeInteger(runtime.pid)||runtime.pid<=0)return false;process.kill(runtime.pid,0);return true;}catch{return false;}}
async function probe(dir,permission){
 try{
  if(fs.existsSync(path.join(dir,'allow-restart'))!==permission)return false;
  const key=fs.readFileSync(path.join(path.dirname(dir),'.tars-pos-installer','.setup-android-key'),'utf8').trim();
  if(!/^[a-f0-9]{64}$/.test(key))return false;
  const r=await fetch('http://127.0.0.1:8766/api/server-control',{headers:{Authorization:'Bearer '+key},signal:AbortSignal.timeout(10000),redirect:'error'});
  return r.ok&&(await r.json()).api===true;
 }catch{return false;}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [dir,from,allow,mode]=process.argv.slice(2);const since=Number(from),existing=mode==='existing';
 if(!dir||!Number.isFinite(since)||!['yes','no'].includes(allow))process.exit(1);
 const config=read(dir,'config.json'),permission=allow==='yes';
 if(!config?.id)process.exit(1);
 const started=Date.now();let deadline=started+waitBudget(read(dir,'policy.json')?.nextPollSeconds),lastPrint=0,lastProbe=0;
 console.log('Comprobando Central y API local. El instalador continuará automáticamente al confirmar.');
 while(Date.now()<deadline){
  const now=Date.now(),runtime=read(dir,'runtime-version.json'),control=read(dir,'last-control-ack.json'),ack=read(dir,'last-ack.json'),attempt=read(dir,'last-attempt.json');
  const current=alive(runtime);
  if(current&&currentReceipt(config,attempt,runtime,now))deadline=Math.max(deadline,started+waitBudget(attempt.nextPollSeconds));
  const state=current?readyState(config,control,ack,runtime,since,now,permission,existing):'waiting';
  if(state!=='waiting'&&now-lastProbe>=10000){
   lastProbe=now;
   if(await probe(dir,permission)){
    console.log(state==='paused'?'Central confirmó control autenticado y API local. Vigilancia pausada por el administrador; no se enviarán diagnósticos hasta reanudarla.':'Central confirmó señal autenticada y API local.');
    process.exit(0);
   }
  }
  if(now-lastPrint>=10000){
   lastPrint=now;
   let detail='esperando primera respuesta del agente';
   if(current&&currentReceipt(config,attempt,runtime,now)){
    detail=({paused:'vigilancia pausada; verificando API local',reported:'señal recibida; verificando API y consentimiento',local_unavailable:'Central responde; API local pendiente',control:'control recibido; esperando señal completa',http:'Central respondió HTTP '+(Number.isSafeInteger(attempt.status)?attempt.status:'desconocido'),connection:'conexión temporal no confirmada'})[attempt.kind]||detail;
   }
   console.log('Central: '+detail+' · '+Math.floor((now-started)/1000)+' s · intervalo '+interval(attempt?.nextPollSeconds??read(dir,'policy.json')?.nextPollSeconds)+' s');
  }
  await new Promise(r=>setTimeout(r,1000));
 }
 console.error('Central o API local no confirmados dentro del plazo adaptado. Puedes reintentar en este mismo asistente; se conservan vinculación y datos.');
 process.exit(1);
}
