'use strict';
// This lab never imports TARS commercial code or reads its credentials/database.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {createRequire}=require('node:module'),{pathToFileURL}=require('node:url');
const readline=require('node:readline/promises');
const {validNumber,validFlow,makeProbe,nodes,normalizeJid,parseReply,diagnostic}=require('./protocol.cjs');
process.umask(0o077);
const rl=readline.createInterface({input:process.stdin,output:process.stdout});
const ask=async text=>(await rl.question(text)).trim();
let sock,deadline,done=false;
function finish(code,message){if(done)return;done=true;clearTimeout(deadline);console.log(message);rl.close();try{sock?.end();}catch{}setTimeout(()=>process.exit(code),500);}
process.on('SIGINT',()=>finish(0,'Laboratorio cerrado. TARS POS no se modificó.'));
(async()=>{
 if(!process.stdin.isTTY)throw Error('Ejecuta en una terminal interactiva.');
 const root=path.join(os.homedir(),'.tars-pos-installer');
 const fromRuntime=createRequire(path.join(root,'package.json'));
 const lib=await import(pathToFileURL(fromRuntime.resolve('@whiskeysockets/baileys')).href);
 const pino=fromRuntime('pino');
 for(const k of ['default','useMultiFileAuthState','generateWAMessageFromContent','makeCacheableSignalKeyStore'])if(typeof lib[k]!=='function')throw Error('La biblioteca instalada no expone '+k);
 console.log('LABORATORIO TARS · no realiza ventas, no toca la sesión principal.');
 console.log('Usa una cuenta WhatsApp de prueba diferente de la del negocio y un destinatario propio que acepte la prueba.');
 const sender=await ask('Número de prueba emisor (código país, solo dígitos): ');
 const recipient=await ask('Número propio receptor (código país, solo dígitos): ');
 if(!validNumber(sender)||!validNumber(recipient)||sender===recipient)throw Error('Usa dos números distintos válidos.');
 console.log('1. Botón simple\n2. Formulario Meta propio publicado\n3. Recogida o domicilio\n4. Lista de productos\n5. Solicitar ubicación\n6. Efectivo o transferencia\n7. Confirmar o rechazar cambio');
 const kind=(await ask('Selecciona una prueba [1]: '))||'1';
 const kinds={'1':'buttons','2':'flow','3':'delivery','4':'list','5':'location','6':'payment','7':'confirmation'};
 if(!Object.hasOwn(kinds,kind))throw Error('Opción inválida.');
 const flowId=kind==='2'?await ask('ID del Flow propio publicado: '):'';
 if(kind==='2'&&!validFlow(flowId))throw Error('No se puede probar un formulario sin un Flow propio publicado.');
 const probe=makeProbe(kinds[kind],flowId);
 if(await ask('Escribe PRUEBA para autorizar un único envío al receptor indicado: ')!=='PRUEBA')return finish(0,'Cancelado sin envío.');
 const dir=path.join(os.homedir(),'.tars-whatsapp-flow-lab',sender);
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 const {state,saveCreds}=await lib.useMultiFileAuthState(dir);
 const logger=pino({level:'silent'});
 let pairing=false,dispatched=false,allowed=[],reconnects=0,diagnostics=0,dispatchedAt=0;
 rl.close();
 async function connect(){
  const current=lib.default({auth:{creds:state.creds,keys:lib.makeCacheableSignalKeyStore(state.keys,logger)},browser:lib.Browsers.ubuntu('Chrome'),logger,syncFullHistory:false,markOnlineOnConnect:false,connectTimeoutMs:60000,defaultQueryTimeoutMs:60000,getMessage:async()=>undefined});
  sock=current;
  current.ev.on('creds.update',()=>void saveCreds().catch(()=>finish(1,'No se pudieron guardar credenciales del laboratorio.')));
  current.ev.on('connection.update',u=>{void (async()=>{
   if(done||sock!==current)return;
   if(u.qr&&!state.creds.registered&&!pairing){pairing=true;const code=await current.requestPairingCode(sender);console.log('Código de vinculación del laboratorio (privado): '+code);}
   if(u.connection==='close'){
    const status=u.lastDisconnect?.error?.output?.statusCode;
    if(status===515&&!dispatched&&reconnects++<2){await saveCreds();return connect();}
    return finish(1,'Conexión cerrada. No se reenvía automáticamente. Revisa Dispositivos vinculados y repite si procede.');
   }
   if(u.connection!=='open'||dispatched)return;
   const own=normalizeJid(current.user?.id);
   if(own.endsWith('@s.whatsapp.net')&&own.split('@')[0]!==sender)return finish(1,'La sesión vinculada no coincide con el emisor de prueba.');
   if(typeof current.onWhatsApp!=='function')return finish(1,'No se puede comprobar el número receptor.');
   const list=await current.onWhatsApp(recipient+'@s.whatsapp.net');
   const target=list?.find(x=>x.exists&&x.jid);
   if(!target)return finish(1,'El receptor no está disponible.');
   const jid=normalizeJid(target.jid);
   if(jid!==(recipient+'@s.whatsapp.net')&&!jid.endsWith('@lid'))return finish(1,'Destino inesperado; no se envió nada.');
   allowed=[jid,recipient+'@s.whatsapp.net',normalizeJid(target.lid)].filter(Boolean);
   // Resolve the known recipient's LID through the library's own mapping, if available.
   try{const lid=await current.signalRepository?.lidMapping?.getLIDForPN?.(recipient+'@s.whatsapp.net');if(typeof lid==='string'&&lid.endsWith('@lid'))allowed.push(normalizeJid(lid));}catch{}
   allowed=[...new Set(allowed)];
   if(allowed.includes(own)||allowed.includes(normalizeJid(current.user?.lid)))return finish(1,'Emisor y receptor deben ser distintos.');
   dispatched=true;dispatchedAt=Date.now();
   const packet=lib.generateWAMessageFromContent(jid,probe.message,{userJid:current.user.id});
   probe.messageId=packet.key.id;
   await current.relayMessage(jid,packet.message,{messageId:packet.key.id,additionalNodes:nodes(probe.kind)});
   console.log('Paquete enviado al receptor de prueba. Esto NO confirma que el formulario o botón se haya mostrado.');
   console.log('Abre WhatsApp móvil en el receptor y selecciona una opción. Usa datos ficticios. Para ubicación, comparte un punto fijo público elegido voluntariamente.');
   clearTimeout(deadline);deadline=setTimeout(()=>finish(2,'Sin respuesta interactiva válida. Puede que el cliente no lo muestre o que el transporte no lo admita.'),180000);
  })().catch(()=>finish(1,'Falló la prueba de conexión o envío. No se modificó TARS POS.'));});
  current.ev.on('messages.upsert',({type,messages})=>{
   if(done||!dispatched||type!=='notify'||sock!==current)return;
   for(const m of messages||[]){
    if(m?.key?.fromMe)continue;
    const stamp=Number(m?.messageTimestamp)*1000;
    if(Number.isFinite(stamp)&&stamp>0&&(stamp<dispatchedAt-5000||stamp>Date.now()+120000))continue;
    const info=diagnostic(m,probe,allowed);
    if((info.recipient||info.tokenMatched||info.quotedCurrent)&&diagnostics++<12)console.log('DIAGNÓSTICO (sin números ni contenido): '+JSON.stringify(info));
    const answer=parseReply(m,probe,allowed);
    if(!answer)continue;
    if(answer.kind==='choice')return finish(0,'ÉXITO: selección nativa recibida · '+answer.label);
    if(answer.kind==='quoted-choice')return finish(0,'ÉXITO PARCIAL: selección por texto citado · '+answer.label+' (no se confirmó token nativo).');
    if(answer.kind==='location')return finish(0,'ÉXITO: punto fijo válido recibido (no se guardan coordenadas). '+(answer.correlated?'Cita vinculada a la prueba.':'Sin cita: confirma visualmente si se usó el botón o el adjunto manual.'));
    if(answer.kind==='quoted-text')return finish(0,'ÉXITO PARCIAL: texto citado recibido y asociado a esta prueba. No se confirmó un token interactivo nativo.');
    if(answer.kind==='buttons')return finish(0,'ÉXITO: respuesta nativa del botón recibida'+(answer.format?' (formato alternativo)':'')+'.');
    return finish(0,'ÉXITO: respuesta de formulario recibida con dirección y barrio válidos (datos no guardados ni impresos).');
   }
  });
 }
 deadline=setTimeout(()=>finish(2,'Tiempo de vinculación agotado.'),180000);
 await connect();
})().catch(e=>finish(1,'Laboratorio: '+String(e.message).slice(0,180)));
