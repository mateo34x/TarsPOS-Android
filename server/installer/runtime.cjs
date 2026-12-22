'use strict';
// Independent POS process. No legacy sticker plugins, copied sessions or existing business data.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=__dirname, config=require('./config.cjs');
const business=config.read(root);config.apply({...business,delivery:undefined});
const auth=path.join(root,'baileys_auth_info'),pair=process.argv.includes('--pair'),check=process.argv.includes('--check');
let pairPhone='',pairDir=null,pairCodeIssued=false;
const pino=require('pino');
const {decision,delayFor}=require('./reconnect-policy');
const health=require('./session-guard').createSessionGuard();
const {openAuth,atomicWrite}=require('./auth-store');
const {createPOS,startUsbMonitor}=require('./commercial');
const {start}=require('./app-api');
const {messageContent,messageText}=require('./intelligence');
const {inspect}=require('./recovery-store');
let lib,sock,server,timer,heartbeat,currentStore,stopping=false,online=false,attempt=0,queue=Promise.resolve(),saved=Promise.resolve(),generation=0;
const {inbound}=require('./inbound-ledger');
let ledger;
const sent=new Set(),seen=new Set();
const remember=(set,id)=>{if(!id)return;set.add(id);if(set.size>2000)set.delete(set.values().next().value);};
const logger=pino({level:'warn',hooks:{logMethod(args){health.error(args[0]?.err?.message||args[0]?.error?.message||(typeof args[0]==='string'?args[0]:'')||'');}}});
function discardUnregisteredAttempt(){if(!pairDir)return;try{const d=JSON.parse(fs.readFileSync(path.join(pairDir,'creds.json'),'utf8'));if(d.registered||d.account)return;}catch(e){if(e.code!=='ENOENT')return;}try{fs.rmSync(pairDir,{recursive:true,force:true});}catch{}}
function flushExit(code,msg){if(stopping)return;stopping=true;online=false;clearTimeout(timer);clearInterval(heartbeat);try{sock?.end();}catch{}try{server?.close();}catch{}console.log(msg);void Promise.race([Promise.allSettled([saved,queue,currentStore?.flush()]),new Promise(r=>setTimeout(r,5000))]).then(()=>{if(pair&&code!==0)discardUnregisteredAttempt();process.exit(code);});}
process.on('SIGTERM',()=>flushExit(pair?1:0,'Servicio detenido. Datos conservados.'));
process.on('SIGINT',()=>flushExit(pair?1:0,'Proceso detenido. Datos conservados.'));
process.on('uncaughtException',()=>flushExit(75,'Error fatal; revisar servicio.'));
process.on('unhandledRejection',()=>flushExit(75,'Operación interrumpida; revisar servicio.'));
async function proof(message,s,limit){
 const media=messageContent(message);
 const meta=media.imageMessage||media.documentMessage||media.documentWithCaptionMessage?.message?.documentMessage;
 if(Number(meta?.fileLength)>limit)throw Error('Comprobante demasiado grande');
 let stream,timeout,expired=false;
 const run=async()=>{stream=await lib.downloadMediaMessage(message,'stream',{options:{timeout:12000}});if(expired){stream.destroy?.();throw Error('Tiempo agotado');}const chunks=[];let size=0;try{for await(const c of stream){size+=c.length;if(size>limit)throw Error('Comprobante demasiado grande');chunks.push(c);}return Buffer.concat(chunks,size);}finally{stream.destroy?.();}};
 try{return await Promise.race([run(),new Promise((_,reject)=>{timeout=setTimeout(()=>{expired=true;stream?.destroy?.();reject(Error('Tiempo agotado'));},15000);})]);}finally{clearTimeout(timeout);}
}
let commercial,pet;
const petMode=fs.existsSync(path.join(root,'pet-mode'));
function getSocket(){return online&&!stopping?sock:undefined;}
function suspendWhatsApp(message){
 online=false;generation++;clearTimeout(timer);health.close({requiresPairing:true});
 const current=sock;sock=undefined;try{current?.end();}catch{}
 console.log(message+' El POS y la API siguen disponibles.');
}
function hasLinkedAuth(){try{const c=JSON.parse(fs.readFileSync(path.join(auth,'creds.json'),'utf8'));return !!(c.registered||c.account);}catch{return false;}}
function reconnect(code){if(stopping)return;if(pair&&code!==515&&pairCodeIssued)return flushExit(78,'Vinculación interrumpida. Revisa WhatsApp antes de otro intento.');const wait=decision(code)==='restart'?1500:delayFor(attempt++);if(pair&&attempt>5)return flushExit(78,'Vinculación no completada; conserva los archivos y revisa Dispositivos vinculados.');timer=setTimeout(()=>void connect(),wait);}
async function connect(){
 if(stopping)return;
 const g=++generation;
 try{
  const store=await openAuth(pair?pairDir:auth,lib);currentStore=store;const linked=()=>!!(store.state.creds.registered||store.state.creds.account);
  if(!pair&&!linked())return suspendWhatsApp('WhatsApp sin vincular. Usa Control del servidor para vincularlo.');
  const current=lib.default({auth:{creds:store.state.creds,keys:lib.makeCacheableSignalKeyStore(store.state.keys,logger)},browser:lib.Browsers.ubuntu('Chrome'),logger,markOnlineOnConnect:true,syncFullHistory:false,connectTimeoutMs:60000,defaultQueryTimeoutMs:60000,keepAliveIntervalMs:20000,getMessage:async()=>undefined});
  sock=current;
  const send=current.sendMessage.bind(current);
  current.sendMessage=async(...args)=>{const r=await send(...args);remember(sent,r?.key?.id);health.outgoing();return r;};
  let requested=false;
  current.ev.on('creds.update',()=>{if(g!==generation||stopping)return;saved=saved.then(()=>store.saveCreds()).catch(()=>flushExit(78,'No fue posible guardar credenciales; detener y revisar.'));});
  current.ev.on('connection.update',u=>{
   if(g!==generation||stopping)return;
   if(u.qr&&!pair)return suspendWhatsApp('La sesión de WhatsApp requiere revisión manual; credenciales conservadas.');
   if(u.qr&&pair&&!linked()&&!requested){
    if(pairCodeIssued)return flushExit(78,'Código anterior no confirmado. Revisa WhatsApp antes de otro intento.');
    requested=true;pairCodeIssued=true;
    void current.requestPairingCode(pairPhone).then(code=>console.log('Código de vinculación (solo local): '+code)).catch(()=>flushExit(78,'No se pudo generar código. Revisa el número internacional y conexión.'));
   }
   if(u.connection==='open'){
    online=true;attempt=0;health.open();
    if(pair){
     // Finish only after authenticated connection, persist separately from business profile.
     stopping=true;online=false;generation++;clearTimeout(timer);
     try{current.end();}catch{}
     void (async()=>{
      await saved;await store.saveCreds();await store.flush();
      if(!linked()||hasLinkedAuth())throw Error('session conflict');
      await atomicWrite(path.join(pairDir,'tars-linked.json'),JSON.stringify({phone:pairPhone,confirmedAt:Date.now()}));
      if(fs.existsSync(auth)){
       const backup=fs.mkdtempSync(path.join(root,'.wa-previous-'));
       fs.renameSync(auth,path.join(backup,'auth'));
       try{fs.renameSync(pairDir,auth);}catch(e){fs.renameSync(path.join(backup,'auth'),auth);throw e;}
      }else fs.renameSync(pairDir,auth);
      pairDir=null;
      console.log('VINCULACION COMPLETADA. Comprueba el dispositivo en WhatsApp.');
      process.exit(0);
     })().catch(()=>{console.error('No se confirmó el guardado de la vinculación; revisa Dispositivos vinculados.');process.exit(78);});
     return;
    }
    console.log('WhatsApp conectado. Recepción pendiente de verificar.');
   }
   if(u.connection==='close'){
    online=false;sock=undefined;generation++;
    const code=u.lastDisconnect?.error?.output?.statusCode??u.lastDisconnect?.error?.statusCode;
    const terminal=decision(code)==='stop';health.close({requiresPairing:terminal});
    if(terminal){
     if(pair)return flushExit(78,'WhatsApp rechazó la vinculación; credenciales conservadas. Código '+(Number.isInteger(code)?code:'desconocido'));
     return suspendWhatsApp('WhatsApp requiere intervención manual; credenciales conservadas. Código '+(Number.isInteger(code)?code:'desconocido'));
    }
    void saved.then(()=>store.flush()).then(()=>reconnect(code)).catch(()=>flushExit(78,'No se confirmó la persistencia de la sesión.'));
   }
  });
  if(!pair)current.ev.on('messages.upsert',({type,messages})=>{
   if(type!=='notify'||g!==generation||!online)return;
   queue=queue.then(async()=>{for(const m of messages||[]){
    if(g!==generation||!getSocket())break;
    if(!m?.message||!m.key?.remoteJid||m.message.protocolMessage)continue;
    const stamp=Number(m.messageTimestamp),age=Date.now()/1000-stamp;
    if(!Number.isFinite(stamp)||age>600||age< -120)continue;
    if(age<120)health.incoming();
    const id=m.key.id?m.key.remoteJid+'|'+m.key.id:null;
    if((m.key.fromMe&&sent.has(m.key.id))||(id&&seen.has(id)))continue;
    const handle=async()=>{
     remember(seen,id);
     const body=messageText(m);
     if(pet){await pet.real.handle(m,current,body);return;}
     if(await commercial.handle(m,current,body,()=>m.key.fromMe&&sent.has(m.key.id)))return;
     const self=[current.user?.id,current.user?.lid].filter(Boolean).map(x=>x.replace(/:\d+@/,'@'));
     if(m.key.fromMe&&self.includes(m.key.remoteJid.replace(/:\d+@/,'@'))&&['!ping','!estado'].includes(body.trim().toLowerCase()))await current.sendMessage(m.key.remoteJid,{text:'TARS POS · '+(body.trim().toLowerCase()==='!ping'?'Pong':health.snapshot().state)});
    };
    try{
     if(!id){console.warn('Mensaje sin identificador. Revisar en WhatsApp.');continue;}
     if(ledger){
      const result=await ledger.dispatch(petMode?'pet':'pos',m.key,handle);
      if(result==='started'||result==='uncertain')console.warn('Mensaje pendiente de revisión. No se repitió.');
     }else await handle();
    }catch{console.error('Mensaje sin resultado confirmado. Revisar antes de repetir.');}
   }}).catch(()=>console.error('Error procesando mensaje; revisar historial antes de repetir.'));
  });
 }catch(e){console.error('No fue posible abrir WhatsApp. Revisa instalación y red.');reconnect(undefined);}
}
(async()=>{
 assert.equal(inspect(path.join(root,'data-pos','orders.json')).primary.valid,true,'Base inválida');
 lib=await import('@whiskeysockets/baileys');
 assert.equal(typeof lib.default,'function');
 if(check){
  require('./intelligence').createIntelligence();
  const storage=require('./sqlite-preflight').checkStorage(root);
  inbound(root,{install:true,storageOK:storage.ok})?.close();
  if(storage.ok)console.log('SQLite OK · WAL, reapertura y control de duplicados verificados.');
  else console.warn('SQLite no verificado. El registro autónomo sigue desactivado.');
  assert.equal(typeof require('./autonomous-agent').runAgent,'function','Módulo autónomo ausente');
  if(petMode)assert.equal(typeof require('./tool-schemas').validateArgs,'function','Esquemas PET ausentes');
  require('./business-settings').openBusiness(path.join(root,'data-pos'),()=> 'manual');console.log('CONFIGURACION Y MODULOS OK');return;}
 if(pair){
  if(hasLinkedAuth())throw Error('Sesión ya vinculada; no se reemplaza.');
  // Refuse corrupted or partially unreadable existing credentials instead of overwriting.
  if(fs.existsSync(path.join(auth,'creds.json')))JSON.parse(fs.readFileSync(path.join(auth,'creds.json'),'utf8'));
  for await(const chunk of process.stdin){pairPhone+=chunk.toString();if(pairPhone.length>32)throw Error('Número inválido');}
  pairPhone=pairPhone.trim();
  if(!/^[1-9]\d{7,14}$/.test(pairPhone))throw Error('Número internacional inválido');
  pairDir=fs.mkdtempSync(path.join(root,'.wa-attempt-'));fs.chmodSync(pairDir,0o700);
  setTimeout(()=>flushExit(78,'Vinculación vencida; revisa Dispositivos vinculados.'),180000).unref();
  await connect();return;
 }
 try{ledger=inbound(root);}catch{
  console.error('Registro de mensajes no disponible. Atención automática suspendida.');
  ledger={dispatch:async()=>{throw Error('Registro no disponible');}};
 }
 commercial=createPOS({downloadProof:proof});
 if(petMode){const {createPet}=require('./pet'),{printer}=require('./usb-printer');const businessProfile=()=>commercial.businessSettings();pet={real:createPet({dir:path.join(root,'data-pet','real'),downloadPhoto:proof,businessProfile,printReceipt:printer,agentOnly:true}),test:createPet({dir:path.join(root,'data-pet','test'),businessProfile,printReceipt:printer,testMode:true})};}
 server=start({commercial,getSocket,root,host:'127.0.0.1',port:petMode?8868:8768,sessionHealth:()=>health.snapshot(),pet});
 server.on('error',()=>flushExit(73,'Puerto ocupado; no se inicia otra instancia.'));
 server.on('listening',()=>console.log('API interna 127.0.0.1:'+(petMode?8868:8768)));
 if(!petMode&&fs.existsSync(path.join(process.env.HOME,'TarsPOS','printer_dynamic')))startUsbMonitor(()=>commercial.printerMode()==='automatic');
 heartbeat=setInterval(()=>{if(getSocket())void (pet?pet.real.tick(sock,getSocket):commercial.tick(sock,getSocket)).catch(()=>console.error('Operación pendiente: revisar Inbox.'));},5000);
 if(hasLinkedAuth())await connect();else console.log('Modo local: WhatsApp pendiente de vincular. API y ventas manuales disponibles.');
})().catch(e=>flushExit(78,'Instalación incompleta: '+String(e.message).slice(0,180)));
