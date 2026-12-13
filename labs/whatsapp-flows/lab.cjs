'use strict';
// Lab isolated from all TARS POS business data and credentials.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {createRequire}=require('node:module'),{pathToFileURL}=require('node:url');
const readline=require('node:readline/promises');
const {validNumber,validFlow,nodes,normalizeJid}=require('./protocol.cjs');
const {createSequence,V71_STAGES,V81_STAGES,names}=require('./sequence.cjs');
const {createRetryCache}=require('./retry-cache.cjs');
const {startForms,publicOrigin}=require('./forms.cjs');
process.umask(0o077);
const rl=readline.createInterface({input:process.stdin,output:process.stdout});
const ask=async text=>(await rl.question(text)).trim();
let sock,deadline,deliveryTimer,forms,done=false,sequence,blockedFlow=false;
const retryCache=createRetryCache();
function report(){if(!sequence)return;console.log('\nRESULTADOS TARS');for(const r of sequence.results())console.log(r.status.toUpperCase()+' · '+r.label+' · '+r.detail+' · entrega: '+r.delivery);if(blockedFlow)console.log('BLOQUEADO · Formulario dirección/barrio · falta Flow propio publicado en Meta');console.log('Completadas: '+sequence.results().length+'/'+sequence.total+' enviables');}
function finish(code,message){if(done)return;done=true;clearTimeout(deadline);clearTimeout(deliveryTimer);retryCache.clear();forms?.close();console.log(message);report();rl.close();try{sock?.end();}catch{}setTimeout(()=>process.exit(code),500);}
process.on('SIGINT',()=>finish(0,'Laboratorio cerrado. TARS POS no se modificó.'));
(async()=>{
 if(!process.stdin.isTTY)throw Error('Ejecuta en una terminal interactiva.');
 const root=path.join(os.homedir(),'.tars-pos-installer');
 const fromRuntime=createRequire(path.join(root,'package.json'));
 const lib=await import(pathToFileURL(fromRuntime.resolve('@whiskeysockets/baileys')).href);
 const pino=fromRuntime('pino');
 const packagePath=path.join(root,'node_modules','@whiskeysockets','baileys','package.json');
 let version='no disponible';try{version=JSON.parse(fs.readFileSync(packagePath,'utf8')).version;}catch{}
 console.log('Baileys instalado: '+version+' · Node '+process.versions.node);
 const proto=lib.proto?.Message;
 for(const field of ['locationRequestMessage','requestLocationMessage','requestAddressMessage','addressRequestMessage','addressMessage']){let supported=false;try{const m=proto?.fromObject?.({[field]:{}});supported=!!(m&&proto.decode(proto.encode(m).finish())[field]);}catch{}console.log('PROTO · '+field+': '+(supported?'campo conservado (no implica envío compatible)':'no disponible'));}
 console.log('V9 · TARS Forms sin Cloud API, tokens ni Flow ID en opción 0.');
 for(const k of ['default','useMultiFileAuthState','generateWAMessageFromContent','makeCacheableSignalKeyStore'])if(typeof lib[k]!=='function')throw Error('La biblioteca instalada no expone '+k);
 const home=path.join(os.homedir(),'.tars-whatsapp-flow-lab'),configFile=path.join(home,'local-config.json');
 fs.mkdirSync(home,{recursive:true,mode:0o700});
 let config={};if(fs.existsSync(configFile))config=JSON.parse(fs.readFileSync(configFile,'utf8'));
 console.log('LABORATORIO TARS · sin ventas, sin modificar sesión principal.');
 console.log('Utiliza una cuenta de prueba distinta a la del negocio y un receptor propio que acepte la prueba.');
 const sender=process.env.TARS_LAB_SENDER||config.sender||await ask('Número de prueba emisor (código país, solo dígitos): ');
 const recipient=process.env.TARS_LAB_RECIPIENT||config.recipient||await ask('Número propio receptor (código país, solo dígitos): ');
 if(!validNumber(sender)||!validNumber(recipient)||sender===recipient)throw Error('Usa dos números distintos válidos.');
 // A shared WhatsApp account can receive the same events on the POS session.
 // Warn before consent; never stop, start, or alter the business service automatically.
 const businessFile=path.join(root,'business.json');
 if(fs.existsSync(businessFile)){const business=JSON.parse(fs.readFileSync(businessFile,'utf8'));if(String(business.phone).replace(/\D/g,'')===sender){console.log('AVISO: el emisor coincide con la cuenta del POS. Pausa el bot principal antes de continuar para evitar respuestas o pedidos de prueba en el negocio. La sesión del laboratorio es independiente.');}}
 console.log('Emisor configurado: ***'+sender.slice(-4)+' · Receptor: ***'+recipient.slice(-4));
 console.log('0. TARS Forms V9 · formulario web propio por WhatsApp\n1. Botón simple\n2. Formulario Meta propio publicado\n3. Recogida o domicilio\n4. Lista de productos\n5. Solicitar ubicación\n6. Efectivo o transferencia\n7. Confirmar o rechazar cambio\n8. Lista tradicional\n9. Ubicación nativa mínima\n10. Dirección/barrio por texto\n11. Lista con nodo de lista\n12. Ubicación con contexto\n13. Dirección separada\n14. Barrio separado\n15. Ubicación con nodo de chat privado\n16. Ubicación con cabecera y contexto\n17. Solicitud directa requestLocationMessage\n18. Secuencia de ubicación V7.1\n19. Selector de dirección sin Flow\n20. Captura flexible de ambos campos\n21. Secuencia V8.1 anterior');
 const kind=(await ask('Selecciona una prueba [0]: '))||'0';
 const kinds={'1':'buttons','2':'flow','3':'delivery','4':'list','5':'location','6':'payment','7':'confirmation','8':'list_legacy','9':'location_minimal','10':'address_text','11':'list_biz','12':'location_wrapped','13':'address_field','14':'neighborhood_field','15':'location_private','16':'location_header','17':'location_proto','19':'address_native','20':'address_capture'};
 if(!['0','18','21'].includes(kind)&&!Object.hasOwn(kinds,kind))throw Error('Opción inválida.');
 const wantsFlow=kind==='2';
 const flowId=wantsFlow?(process.env.TARS_LAB_FLOW_ID||config.flowId||await ask('ID del Flow propio publicado (Enter para ver configuración): ')):'';
 if(wantsFlow&&!flowId)return finish(0,'BLOQUEADO · Falta Flow propio publicado. Sin vincular ni enviar nada. Consulta META-V8.md o ejecuta node ~/TARS-Flow-Lab/labs/whatsapp-flows/flow-setup.cjs guide');
 if(wantsFlow&&!validFlow(flowId))throw Error('Se requiere un Flow propio publicado.');
 const stages=wantsFlow?['flow']:kind==='0'?['forms_link']:kind==='21'?[...V81_STAGES]:kind==='18'?[...V71_STAGES]:[kinds[kind]];
 const baseUrl=kind==='0'?(process.env.TARS_FORMS_PUBLIC_URL||await ask('Origen HTTPS propio que redirige a puerto 8789 (Enter para salir y probar vista previa): ')):'';
 if(kind==='0'&&!baseUrl)return finish(0,'Sin envío. Vista previa: node ~/TARS-Forms-Lab/labs/whatsapp-flows/forms-preview.cjs');
 if(kind==='0')publicOrigin(baseUrl);
 if(await ask('Escribe PRUEBA para autorizar hasta '+stages.length+' mensajes de laboratorio, uno por respuesta, al receptor indicado: ')!=='PRUEBA')return finish(0,'Cancelado sin envío.');
 if(kind==='0')forms=await startForms({base:baseUrl,port:8789});
 sequence=createSequence({stages,flowId,formUrl:forms?.url});
 fs.writeFileSync(configFile,JSON.stringify({sender,recipient,...(flowId?{flowId}:config.flowId?{flowId:config.flowId}:{})},null,2),{mode:0o600});fs.chmodSync(configFile,0o600);
 const dir=path.join(home,sender);fs.mkdirSync(dir,{recursive:true,mode:0o700});
 const {state,saveCreds}=await lib.useMultiFileAuthState(dir);
 const logger=pino({level:'silent'});
 let pairing=false,connected=false,started=false,allowed=[],reconnects=0,diagnostics=0,busy=false,targetJid;
 let queue=Promise.resolve();
 function enqueue(fn){queue=queue.then(fn).catch(()=>finish(1,'Error durante la secuencia. No se reenvía automáticamente.'));}
 rl.on('line',line=>{const command=line.trim().toUpperCase();if(command==='DETENER')return finish(0,'Secuencia detenida localmente.');if(command==='OMITIR'){const pending=sequence.current();enqueue(async()=>{if(done||!connected||!pending||sequence.current()!==pending)return;const result=sequence.complete('omitted','Omitida desde Termux');console.log(result.status.toUpperCase()+' · '+result.label+' · entrega: '+result.delivery);await sendNext(sock);});}});
 async function sendNext(current){
  if(done||sock!==current||!connected)return;
  clearTimeout(deadline);clearTimeout(deliveryTimer);
  const stage=sequence.next();
  if(!stage)return finish(0,'SECUENCIA TERMINADA · No se realizaron ventas.');
  const probe=stage.probe;
  // Check protobuf shape on the actually installed library, without patching it.
  if(lib.proto?.Message?.fromObject&&lib.proto.Message.encode&&lib.proto.Message.decode){
   const codec=lib.proto.Message;const decoded=codec.decode(codec.encode(codec.fromObject(probe.message)).finish());
   const type=Object.keys(probe.message).find(k=>k!=='messageContextInfo');if(!type||decoded[type]==null){sequence.complete('unsupported','El protobuf instalado no conserva el tipo de mensaje');console.log('TIPO NO DISPONIBLE · '+type);return sendNext(current);}
   if(probe.kind==='address_native'&&decoded.interactiveMessage?.nativeFlowMessage?.buttons?.[0]?.name!=='address_message'){sequence.complete('unsupported','El protocolo instalado no conserva address_message');return sendNext(current);}
   if(probe.kind==='flow'&&decoded.interactiveMessage?.nativeFlowMessage?.buttons?.[0]?.name!=='galaxy_message'){sequence.complete('unsupported','El protocolo instalado no conserva galaxy_message');return sendNext(current);}
   if(probe.kind==='location_header'&&(!decoded.interactiveMessage?.nativeFlowMessage?.buttons?.length||decoded.interactiveMessage?.header?.hasMediaAttachment!==false||!decoded.messageContextInfo)){sequence.complete('unsupported','El protobuf instalado no conserva la estructura completa');return sendNext(current);}
   if(probe.kind==='location_wrapped'&&!decoded.viewOnceMessage?.message?.interactiveMessage?.nativeFlowMessage?.buttons?.length){sequence.complete('unsupported','El protobuf instalado no conserva el botón de ubicación');return sendNext(current);}
  }
  const packet=lib.generateWAMessageFromContent(targetJid,probe.message,{userJid:current.user.id});
  sequence.arm(packet.key.id);
  diagnostics=0;busy=true;
  console.log('\n['+(stage.index+1)+'/'+sequence.total+'] '+names[probe.kind]+' · Enviando...');
  retryCache.put({...packet.key,remoteJid:targetJid,fromMe:true},packet.message);
  try{await current.relayMessage(targetJid,packet.message,{messageId:packet.key.id,additionalNodes:nodes(probe.kind)});}catch{
   busy=false;if(done||sock!==current)return;
   console.log('RELAY NO CONFIRMADO · no se reenvía automáticamente. Escribe OMITIR para probar la siguiente variante o DETENER.');
   deadline=setTimeout(()=>{if(!done&&sequence.current()===stage){sequence.complete('timeout','Relay no confirmado');finish(2,'Prueba detenida.');}},180000);return;
  }
  if(done||sock!==current)return;
  busy=false;
  if(probe.kind==='forms_link'){
   forms.result.then(data=>enqueue(async()=>{if(done||sequence.current()!==stage)return;if(!data){sequence.complete('timeout','Enlace vencido o cerrado');return finish(2,'TARS Forms cerrado.');}clearTimeout(deadline);clearTimeout(deliveryTimer);stage.delivery='response';sequence.complete('ok','Formulario web recibido con los dos campos; sin guardar datos ni crear venta');console.log('OK · TARS Forms recibió dirección y barrio');await sendNext(current);}));
  }
  console.log('Relay completado (no equivale a entrega). Responde en WhatsApp. OMITIR o DETENER funcionan también en Termux.');
  deliveryTimer=setTimeout(()=>{if(!done&&sequence.current()===stage){if(!['delivered','read','response'].includes(stage.delivery))console.log('SIN ACUSE DE ENTREGA tras 20 s · '+stage.delivery+' · si no aparece en el receptor, escribe OMITIR en Termux.');else console.log('ACUSE DE ENTREGA SIN RESPUESTA · comprueba si el receptor puede ver y usar el mensaje; si no, OMITIR.');}},20000);
  deadline=setTimeout(()=>{if(done||sequence.current()!==stage)return;sequence.complete('timeout','Sin respuesta válida; no se envían más mensajes sin intervención');finish(2,'Prueba detenida por falta de respuesta.');},probe.kind==='forms_link'?600000:180000);
 }
 async function connect(){
  const current=lib.default({auth:{creds:state.creds,keys:lib.makeCacheableSignalKeyStore(state.keys,logger)},browser:lib.Browsers.ubuntu('Chrome'),logger,syncFullHistory:false,markOnlineOnConnect:false,connectTimeoutMs:60000,defaultQueryTimeoutMs:60000,getMessage:async key=>{const message=retryCache.get(key);if(message)console.log('REINTENTO · Baileys solicitó el mensaje de prueba original');return message;}});
  sock=current;
  current.ev.on('creds.update',()=>void saveCreds().catch(()=>finish(1,'No se pudieron guardar credenciales del laboratorio.')));
  current.ev.on('connection.update',u=>{void (async()=>{
   if(done||sock!==current)return;
   if(u.qr&&!state.creds.registered&&!pairing){pairing=true;const code=await current.requestPairingCode(sender);console.log('Código de vinculación del laboratorio (privado): '+code);}
   if(u.connection==='close'){
    connected=false;
    const status=u.lastDisconnect?.error?.output?.statusCode;
    if(status===515&&!started&&reconnects++<2){await saveCreds();return connect();}
    return finish(1,'Conexión cerrada. No se reenvía automáticamente.');
   }
   if(u.connection!=='open'||started)return;
   started=true;
   const own=normalizeJid(current.user?.id);
   if(own.endsWith('@s.whatsapp.net')&&own.split('@')[0]!==sender)return finish(1,'La sesión vinculada no coincide con el emisor de prueba.');
   if(typeof current.onWhatsApp!=='function')return finish(1,'No se puede comprobar el número receptor.');
   const list=await current.onWhatsApp(recipient+'@s.whatsapp.net');
   const target=list?.find(x=>x.exists&&x.jid);
   if(!target)return finish(1,'El receptor no está disponible.');
   const jid=normalizeJid(target.jid);
   if(jid!==(recipient+'@s.whatsapp.net')&&!jid.endsWith('@lid'))return finish(1,'Destino inesperado; no se envió nada.');
   allowed=[jid,recipient+'@s.whatsapp.net',normalizeJid(target.lid)].filter(Boolean);
   try{const lid=await current.signalRepository?.lidMapping?.getLIDForPN?.(recipient+'@s.whatsapp.net');if(typeof lid==='string'&&lid.endsWith('@lid'))allowed.push(normalizeJid(lid));}catch{}
   allowed=[...new Set(allowed)];
   if(allowed.includes(own)||allowed.includes(normalizeJid(current.user?.lid)))return finish(1,'Emisor y receptor deben ser distintos.');
   targetJid=jid;retryCache.setAllowed(allowed);connected=true;
   enqueue(()=>sendNext(current));
  })().catch(()=>finish(1,'Falló la prueba de conexión o envío. No se modificó TARS POS.'));});
  // Only accept status updates for this exact outgoing packet and authorized peer.
  const statusNames={2:'server',3:'delivered',4:'read',5:'read'};
  const note=(key,status)=>{if(done||sock!==current||!status)return;if(sequence.acknowledge(key,status,allowed))console.log('ACUSE · '+status);};
  current.ev.on('messages.update',updates=>{for(const u of updates||[])note(u.key,statusNames[u.update?.status]);});
  current.ev.on('message-receipt.update',updates=>{for(const u of updates||[]){const r=u.receipt;if(!r||!allowed.includes(normalizeJid(r.userJid)))continue;note(u.key,Number(r.readTimestamp)>0||Number(r.playedTimestamp)>0?'read':Number(r.receiptTimestamp)>0?'delivered':undefined);}});
  // Serial queue prevents multiple taps from sending two next stages.
  current.ev.on('messages.upsert',({type,messages})=>{
   if(done||type!=='notify'||sock!==current)return;
   queue=queue.then(async()=>{
    for(const m of messages||[]){
     if(done||sock!==current||!connected)break;
     if(busy||!sequence.current())continue;
     const reply=sequence.receive(m,allowed);if(!reply)continue;
     if(diagnostics++<12)console.log('DIAGNÓSTICO (sin números ni contenido): '+JSON.stringify(reply.info));
     if(reply.stop)return finish(0,'Secuencia detenida por el receptor.');
     if(reply.progress){console.log('CAPTURA · '+reply.progress);continue;}
     if(!reply.result){if(['address_field','neighborhood_field','address_capture'].includes(sequence.current()?.probe.kind))console.log('Dato no reconocido · usa el ejemplo ficticio o escribe OMITIR.');continue;}
     clearTimeout(deadline);clearTimeout(deliveryTimer);console.log(reply.result.status.toUpperCase()+' · '+reply.result.detail+' · entrega: '+reply.result.delivery);
     await sendNext(current);
    }
   }).catch(()=>finish(1,'Error durante la secuencia. No se reenvía automáticamente.'));
  });
 }
 deadline=setTimeout(()=>finish(2,'Tiempo de vinculación agotado.'),180000);
 await connect();
})().catch(e=>finish(1,'Laboratorio: '+String(e.message).slice(0,180)));
