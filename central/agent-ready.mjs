import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
export const VERSION='0.0.8';
const intervals=[60,120,180,300,600,900];
const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const origin='https://tarspos-android.mateo15rg.workers.dev';
const pause=ms=>new Promise(r=>setTimeout(r,ms));
export function policyConfirmed(r){
 return r?.reported===false&&r.job===null&&typeof r.paused==='boolean'&&intervals.includes(r.nextPollSeconds)&&(r.paused?r.nextPollSeconds===300:r.reportRequired===true);
}
export function localConfirmed(d){
 return d?.deployment==='commercial'&&Number.isInteger(d.catalogRevision)&&Array.isArray(d.products);
}
// Installation checks the enrolled credential directly, independently of periodic
// telemetry, without publishing health, requesting a job, or changing pause policy.
export async function verifySetup({config,key,permission,consent,fetcher=globalThis.fetch}){
 if(!uuid(config?.id)||config.origin!==origin||!hex(config.key)||!hex(key))return {kind:'configuration',permanent:true};
 if(consent!==permission)return {kind:'consent',permanent:true};
 let r;
 try{
  r=await fetcher('http://127.0.0.1:8766/api/dashboard?mode=test',{headers:{Authorization:'Bearer '+key},signal:AbortSignal.timeout(10000),redirect:'error'});
  if(!r.ok)return {kind:'local_http',status:r.status,permanent:[401,403].includes(r.status)};
  if(!localConfirmed(await r.json()))return {kind:'local_contract',permanent:true};
 }catch{return {kind:'local_connection'};}
 try{
  r=await fetcher(origin+'/v1/agent/poll',{method:'POST',headers:{Authorization:'Bearer '+config.key,'Content-Type':'application/json'},body:JSON.stringify({controlOnly:true}),signal:AbortSignal.timeout(10000),redirect:'error'});
  if(!r.ok)return {kind:'central_http',status:r.status,permanent:[401,403].includes(r.status)};
  const policy=await r.json();
  if(!policyConfirmed(policy))return {kind:'central_contract'};
  return {kind:'ready',paused:policy.paused};
 }catch{return {kind:'central_connection'};}
}
const read=(dir,name)=>{try{return JSON.parse(fs.readFileSync(path.join(dir,name),'utf8'));}catch{return null;}};
const describe=r=>({configuration:'Configuración o credencial local inválida',consent:'El consentimiento guardado no coincide',local_http:'API local HTTP '+r.status,local_contract:'Contrato de API local no compatible',local_connection:'API local no responde',central_http:'Central HTTP '+r.status,central_contract:'Central no confirmó control autenticado',central_connection:'Central no responde'})[r.kind]||r.kind;
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [dir,from,allow]=process.argv.slice(2);
 if(!dir||!Number.isFinite(Number(from))||!['yes','no'].includes(allow))process.exit(1);
 console.log('Verificando API local y credencial de Central directamente (sin esperar el próximo diagnóstico periódico).');
 const started=Date.now();
 for(let i=1;i<=8;i++){
  const config=read(dir,'config.json');
  let key='';try{key=fs.readFileSync(path.join(path.dirname(dir),'.tars-pos-installer','.setup-android-key'),'utf8').trim();}catch{}
  const result=await verifySetup({config,key,permission:allow==='yes',consent:fs.existsSync(path.join(dir,'allow-restart'))});
  if(result.kind==='ready'){
   console.log(result.paused?'Central autorizó el agente y la API local respondió. Vigilancia permanece pausada.':'Central autorizó el agente y la API local respondió. Continuando a acceso privado.');
   process.exit(0);
  }
  console.error('Central: '+describe(result)+' · intento '+i+'/8 · '+Math.floor((Date.now()-started)/1000)+' s');
  if(result.permanent)break;
  if(i<8)await pause(10000);
 }
 console.error('No se confirmó la instalación; se conservan activación, WhatsApp y datos. Reintenta dentro del asistente.');
 process.exit(1);
}
