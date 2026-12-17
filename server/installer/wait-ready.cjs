'use strict';
// The supervisor rejects unauthenticated requests before reaching the POS.
// Readiness requires the actual authenticated dashboard, not just HTTP 401.
const fs=require('node:fs'),path=require('node:path');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function waitReady({key,origin='http://127.0.0.1:8766',attempts=60,interval=1000,timeout=3000,report=()=>{}}){
 if(!/^[a-f0-9]{64}$/.test(key))throw Error('Formato de clave local inválido; no se modificó ninguna credencial.');
 let last='sin respuesta';
 for(let i=1;i<=attempts;i++){
  try{
   const r=await fetch(origin+'/api/dashboard?mode=test',{headers:{Authorization:'Bearer '+key},signal:AbortSignal.timeout(timeout),redirect:'error'});
   if(r.status===401||r.status===403)throw Object.assign(Error('Autenticación rechazada (HTTP '+r.status+'). Revisa el registro local; no se generó otra clave.'),{permanent:true});
   if(r.ok){
    let d;try{d=await r.json();}catch{throw Object.assign(Error('API respondió con JSON inválido.'),{permanent:true});}
    if(d.deployment!=='commercial'||!Number.isInteger(d.catalogRevision)||!Array.isArray(d.products))throw Object.assign(Error('API incompatible: falta el contrato del catálogo comercial.'),{permanent:true});
    return d;
   }
   if(![408,425,429,500,502,503,504].includes(r.status))throw Object.assign(Error('API no compatible (HTTP '+r.status+').'),{permanent:true});
   last='HTTP '+r.status;
   if(r.body)await r.body.cancel().catch(()=>{});
  }catch(e){if(e.permanent)throw e;last=e.name==='TimeoutError'?'tiempo de espera agotado':'sin respuesta del POS';}
  if(i===1||i%5===0)report('Esperando API autenticada ('+i+'/'+attempts+'): '+last);
  if(i<attempts)await sleep(interval);
 }
 throw Error('El POS no respondió a tiempo ('+last+'). La instalación y WhatsApp se conservan; revisa el estado y repite el mismo comando.');
}
async function checkWhatsApp(key){
 for(let i=0;i<25;i++){
  try{const r=await fetch('http://127.0.0.1:8766/api/session-health?mode=real',{headers:{Authorization:'Bearer '+key},signal:AbortSignal.timeout(2000),redirect:'error'});
   if(r.ok){const h=await r.json();if(['connected_unverified','receiving'].includes(h.state))return true;if(['degraded','disconnected','pairing_required'].includes(h.state))return false;}
  }catch{}
  await sleep(1000);
 }
 return false;
}
if(require.main===module)(async()=>{
 const root=process.argv[2];
 const key=fs.readFileSync(path.join(root,'.setup-android-key'),'utf8');
 const access=require(path.join(root,'access.js'));
 if(access.identify(root,'Bearer '+key)?.role!=='admin')throw Error('La clave guardada no está autorizada en el registro local. No se sustituyó.');
 const d=await waitReady({key,report:console.log});
 console.log('API autenticada. Productos activos: '+d.products.filter(p=>p.active!==false).length);
 if(process.argv.includes('--api-only'))return;
 console.log(await checkWhatsApp(key)?'WhatsApp conectado; falta prueba de mensaje real.':'WhatsApp pendiente o desconectado. POS disponible; vincula o verifica WhatsApp antes de activar el bot.');
})().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={waitReady};
