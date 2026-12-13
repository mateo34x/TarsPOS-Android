'use strict';
// Explicitly opted-in official API test; never imports Baileys, POS or business credentials.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const readline=require('node:readline/promises');
const {build,inspectWebhook}=require('./meta-protocol.cjs');
process.umask(0o077);
const dir=path.join(os.homedir(),'.tars-whatsapp-flow-lab'),file=path.join(dir,'meta-last.json');
(async()=>{
 const mode=process.argv[2];
 if(mode==='check'){
  if(!fs.existsSync(file))throw Error('No hay envío Cloud API de prueba registrado.');
  // Reads a captured webhook from stdin, without persisting or displaying its contents.
  let raw='';for await(const chunk of process.stdin){raw+=chunk;if(raw.length>1024*1024)throw Error('Webhook demasiado grande');}
  const results=inspectWebhook(JSON.parse(raw),JSON.parse(fs.readFileSync(file,'utf8')));
  console.log(JSON.stringify(results));console.log(results.length?'Eventos correlacionados; origen del archivo debe ser tu webhook auténtico.':'No hay evento correspondiente a la prueba.');return;
 }
 if(!['location','flow'].includes(mode))throw Error('Uso: node meta-lab.cjs location|flow|check');
 const token=process.env.TARS_META_TOKEN,phoneId=process.env.TARS_META_PHONE_ID,version=process.env.TARS_META_API_VERSION;
 if(!token||!/^\d{5,32}$/.test(phoneId||'')||!/^v\d{1,3}\.\d{1,2}$/.test(version||''))throw Error('Configura TARS_META_TOKEN, TARS_META_PHONE_ID y TARS_META_API_VERSION localmente. Consulta META-V7.md.');
 if(!process.stdin.isTTY)throw Error('Se requiere autorización interactiva.');
 const config=JSON.parse(fs.readFileSync(path.join(dir,'local-config.json'),'utf8'));
 const recipient=process.env.TARS_LAB_RECIPIENT||config.recipient;
 const flowId=process.env.TARS_LAB_FLOW_ID||config.flowId;
 const probe=build(mode,recipient,flowId);
 const rl=readline.createInterface({input:process.stdin,output:process.stdout});
 let consent;try{console.log('Cloud API · receptor ***'+recipient.slice(-4)+' · usa un número de prueba autorizado, con conversación abierta dentro de la ventana permitida.');consent=await rl.question('Escribe PRUEBA META para autorizar un único envío: ');}finally{rl.close();}
 if(consent.trim()!=='PRUEBA META'){console.log('Cancelado sin envío.');return;}
 const response=await fetch('https://graph.facebook.com/'+version+'/'+phoneId+'/messages',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(probe.payload),signal:AbortSignal.timeout(30000),redirect:'error'});
 const data=await response.json();
 if(!response.ok){console.log('Meta rechazó el envío · HTTP '+response.status+' · código '+(Number.isInteger(data?.error?.code)?data.error.code:'no disponible')+' · subcódigo '+(Number.isInteger(data?.error?.error_subcode)?data.error.error_subcode:'no disponible'));process.exitCode=1;return;}
 const id=data?.messages?.[0]?.id;
 if(typeof id!=='string'||!id)throw Error('No hay ID de mensaje confirmado por Meta.');
 fs.mkdirSync(dir,{recursive:true,mode:0o700});fs.writeFileSync(file,JSON.stringify({kind:mode,token:probe.token,messageId:id,phoneId,recipient}),{mode:0o600});fs.chmodSync(file,0o600);
 console.log('Aceptado por Meta, no equivale a entrega. Consulta el webhook de tu aplicación de prueba. No se almacenan direcciones ni coordenadas.');
})().catch(e=>{console.error('Prueba Meta: '+String(e.message).slice(0,180));process.exitCode=1;});
