'use strict';
// Guardia automática: con TARS_ENGINE=runtime ningún camino puede hablarle al cliente con el flujo anterior del POS.
// 1) Trampa dinámica: cualquier llamada a los métodos que envían mensajes de draft-flow (flujo anterior) o al cerebro anterior hace fallar la prueba.
// 2) Matriz de escenarios: mensajes de cliente de todo tipo y acciones de la app, revisando textos propios del flujo anterior.
// 3) Inventario estático: cada función de commercial.js que envía mensajes debe estar en la lista revisada; una nueva obliga a decidir.
// 4) Cobertura de acciones: toda acción nueva de la app debe clasificarse aquí.
process.env.TARS_ENGINE='runtime';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {randomUUID}=require('node:crypto');

const LEGACY_SENDERS=['greet','handle','offer','sendMenu','apply','confirmReviewed','acceptProof','setMixedAmount','receiveLocation'];
const legacyCalls=[];
const draftFlowModule=require('../commercial/draft-flow');
const realCreate=draftFlowModule.createDraftFlow;
draftFlowModule.createDraftFlow=(...args)=>{
 const flow=realCreate(...args);
 return new Proxy(flow,{get(target,key){const v=target[key];
  return typeof v==='function'&&LEGACY_SENDERS.includes(key)?(...a)=>{legacyCalls.push(key+' <- '+String(new Error().stack).split('\n').slice(2,4).map(x=>x.trim()).join(' | '));return v(...a);}:v;}});
};
const {createPOS}=require('../commercial/commercial');

const customer='10000000001@lid',owner='10000000003@s.whatsapp.net';
const LEGACY_TEXT=[/CONFIRMACIÓN DE TU PEDIDO/,/Confirmar pedido\./,/Modificar información\./,/Cancelar solicitud\./,/¿La información es correcta\?\s*\n\s*\n?\s*1/,/¿Confirmas el total\?/,/Hemos registrado los datos de tu solicitud/,/¿Cómo deseas pagar\?\n1\. Efectivo/,/Responde con el número/,/Escribe «cancelar mi pedido»/];

function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tars-guard-'));t.after(()=>{fs.rmSync(root,{recursive:true,force:true});});
 const file=path.join(root,'orders.json'),messages=[];let prints=0;
 const socket={user:{id:owner},async sendMessage(jid,{text}){messages.push({jid,text:String(text||'')});return {key:{id:randomUUID()}};}};
 const msg=(content,jid=customer)=>({key:{remoteJid:jid,fromMe:false,id:randomUUID()},pushName:'Mateo',message:content,messageTimestamp:Math.floor(Date.now()/1000)});
 const send=(pos,content,text='')=>pos.handle(msg(content),socket,text);
 return {root,read:()=>JSON.parse(fs.readFileSync(file,'utf8')),socket,messages,send,prints:()=>prints,
  say:(pos,text)=>send(pos,{conversation:text},text),
  make:o=>createPOS({agentOnly:true,dir:root,print:async()=>{prints++;},quote:async()=>null,...o})};
}
function intelligence(script={}){
 return {enabled:()=>true,autonomousEnabled:()=>true,noteRoute(){},noteEvent(){},beginAutonomousTurn(){},
  agentTurn:()=>{legacyCalls.push('intelligence.agentTurn');return null;},
  autonomousTurn:async()=>{legacyCalls.push('intelligence.autonomousTurn');return null;},
  runtimeDecide:async(view)=>{const acts=script[view.message.text]||[];const a=acts[view.results.length];return a?{tool:a[0],args:a[1]||{}}:{tool:'reply',args:{text:'Listo.'}};}};
}
async function boot(t,script,o={}){
 const f=fixture(t),pos=f.make({intelligence:intelligence(script),...o});
 await pos.appAction(f.socket,{action:'enabled',value:true},false,'qa');
 return {f,pos};
}
const toCustomer=f=>f.messages.filter(x=>x.jid===customer).map(x=>x.text);
function assertClean(f,where){
 assert.deepEqual(legacyCalls,[],'Se usó el flujo anterior en: '+where+'\n'+legacyCalls.join('\n'));
 for(const text of toCustomer(f))for(const re of LEGACY_TEXT)assert.doesNotMatch(text,re,'Mensaje del flujo anterior en: '+where+'\n'+text);
}
const SCRIPT={
 'quiero un arroz personal a domicilio, pago por transferencia, CRA 4 #12-01':[['save_info',{items:[{i:0,q:1}],delivery:'delivery',address:'CRA 4 #12-01',payment:'transfer',quotes:{items:'un arroz personal'}}]],
 'quiero un arroz personal para recoger, pago en efectivo':[['save_info',{items:[{i:0,q:1}],delivery:'pickup',payment:'cash',quotes:{items:'un arroz personal'}}]],
 'Mateo 3107996853':[['save_info',{name:'Mateo',phone:'3107996853'}]],
 'quiero hablar con una persona':[['handoff',{}]],
 'sí':[['answer_proposal',{decision:'accept'}]],
 'cancela mi pedido':[['cancel_request',{}]]
};
const UUID=n=>'0000000'+n+'-0000-4000-8000-00000000000'+n;

for(const agentOnly of [true,false]){
 test('ningún tipo de mensaje del cliente usa el flujo anterior (agentOnly='+agentOnly+')',async t=>{
  legacyCalls.length=0;
  const {f,pos}=await boot(t,SCRIPT,{agentOnly});
  const kinds=[
   ['saludo',()=>f.say(pos,'Hola buenas')],['menú',()=>f.say(pos,'menú')],['pregunta de precio',()=>f.say(pos,'cuánto vale el arroz mediano')],
   ['pedido a domicilio',()=>f.say(pos,'quiero un arroz personal a domicilio, pago por transferencia, CRA 4 #12-01')],
   ['ubicación',()=>f.send(pos,{locationMessage:{degreesLatitude:4.44,degreesLongitude:-75.16}})],
   ['nombre y teléfono',()=>f.say(pos,'Mateo 3107996853')],
   ['foto',()=>f.send(pos,{imageMessage:{mimetype:'image/jpeg'}})],['audio',()=>f.send(pos,{audioMessage:{mimetype:'audio/ogg'}})],
   ['sticker',()=>f.send(pos,{stickerMessage:{mimetype:'image/webp'}})],['video',()=>f.send(pos,{videoMessage:{mimetype:'video/mp4'}})],
   ['contacto',()=>f.send(pos,{contactMessage:{displayName:'X',vcard:'BEGIN:VCARD'}})],
   ['documento PDF',()=>f.send(pos,{documentMessage:{mimetype:'application/pdf'}})],['documento no PDF',()=>f.send(pos,{documentMessage:{mimetype:'application/zip'}})],
   ['cancelar',()=>f.say(pos,'cancela mi pedido')],['sí',()=>f.say(pos,'sí')],['pedir humano',()=>f.say(pos,'quiero hablar con una persona')],
   ['mensaje durante atención humana',()=>f.say(pos,'¿ya viene?')]
  ];
  for(const [name,run] of kinds){try{await run();}catch(e){assert.fail('Falló '+name+': '+e.message);}assertClean(f,name);}
 });
}

test('acciones de la app sobre un pedido del asistente no usan el flujo anterior',async t=>{
 legacyCalls.length=0;
 const {f,pos}=await boot(t,SCRIPT);
 const expectNoLegacy=async(name,fn)=>{try{await fn();}catch(e){/* un rechazo con error está permitido; hablar con el flujo anterior no */}assertClean(f,name);};
 // Pedido para recoger registrado por el runtime
 await f.say(pos,'quiero un arroz personal para recoger, pago en efectivo');await f.say(pos,'Mateo 3107996853');await f.say(pos,'sí');
 const orderId=Object.keys(f.read().orders||{})[0];assert.ok(orderId,'el runtime debe registrar el pedido');
 const o=()=>f.read().orders[orderId];
 const act=(a,test=false)=>pos.appAction(f.socket,a,test,'qa');
 await expectNoLegacy('estado preparando',()=>act({action:'state',id:orderId,expected:'preparing',value:'dispatched',revision:o().stateRevision||0}));
 await expectNoLegacy('cancelar pedido',()=>act({action:'cancelOrder',id:orderId,expected:o().stage==='confirmed'?(o().fulfillment||'preparing'):o().stage,value:'approve'}));
 await expectNoLegacy('registrar devolución',()=>act({action:'registerRefund',id:orderId,expected:o().stage==='confirmed'?(o().fulfillment||'preparing'):o().stage,value:1000}));
 await expectNoLegacy('devolución hecha',()=>act({action:'refundDone',id:orderId,expected:o().stage==='confirmed'?(o().fulfillment||'preparing'):o().stage}));
 await expectNoLegacy('cambio atendido',()=>act({action:'changeDone',id:orderId,expected:o().stage==='confirmed'?(o().fulfillment||'preparing'):o().stage}));
 await expectNoLegacy('rechazar comprobante',()=>act({action:'proof',id:orderId,expected:o().stage,value:'reject'}));
 await expectNoLegacy('asignar domiciliario',()=>act({action:'assign',id:orderId,expected:'preparing',value:'x'}));
 // Atención humana y bandeja
 await f.say(pos,'quiero hablar con una persona');
 const row=pos.inboxList(false)[0];assert.ok(row,'debe haber una atención humana en la bandeja');
 await expectNoLegacy('tomar atención',()=>pos.inboxAction(f.socket,{action:'claim',id:row.id},false,'qa'));
 const d=row.draftOrder||{};
 for(const action of ['proposeChange','applyChange','discardChange','requestDeliveryCapture','discardDeliveryCapture','requestLocationChange','quoteLocationChange','applyLocationChange','discardLocationChange','rejectLocationProof'])
  await expectNoLegacy('bandeja '+action,()=>pos.inboxAction(f.socket,{action,id:row.id,orderId:orderId,revision:0,requestId:UUID(1)},false,'qa'));
 await expectNoLegacy('responder a mano',()=>pos.inboxAction(f.socket,{action:'reply',id:row.id,text:'Hola, soy el encargado',requestId:randomUUID()},false,'qa'));
 await expectNoLegacy('tomar pedido a domicilio',()=>pos.inboxAction(f.socket,{action:'takeOrder',id:row.id,orderId:d.id,expected:d.stage,revision:d.revision??d.stateRevision??0,requestId:UUID(2),items:[{i:0,q:1}],name:'Mateo Pérez',phone:'3001234567',delivery:'delivery',address:'CRA 4 #12-01',payment:'transfer'},false,'qa'));
 await f.send(pos,{locationMessage:{degreesLatitude:4.44,degreesLongitude:-75.16}});assertClean(f,'ubicación tras tomar pedido');
 const stub=Object.values(f.read().whatsappDrafts||{}).find(x=>x.stage==='quote'&&x.engine==='runtime');
 if(stub){
  await expectNoLegacy('cotizar por bandeja',()=>pos.inboxAction(f.socket,{action:'draftQuote',id:stub.id,orderId:stub.id,revision:stub.stateRevision||0,value:7000},false,'qa'));
 }
 await f.say(pos,'quiero hablar con una persona');
 const row2=pos.inboxList(false)[0];
 if(row2){await pos.inboxAction(f.socket,{action:'claim',id:row2.id},false,'qa').catch(()=>{});const d2=row2.draftOrder||{};
  await expectNoLegacy('tomar pedido para recoger',()=>pos.inboxAction(f.socket,{action:'takeOrder',id:row2.id,orderId:d2.id,expected:d2.stage,revision:d2.revision??d2.stateRevision??0,requestId:UUID(3),items:[{i:1,q:1}],name:'Mateo Pérez',phone:'3001234567',delivery:'pickup',payment:'cash'},false,'qa'));}
 await f.say(pos,'sí');assertClean(f,'respuesta final');
});

// ── Inventario estático ──
const COMMERCIAL=fs.readFileSync(path.join(__dirname,'../commercial/commercial.js'),'utf8').split('\n');
const SENDERS=/sendMessage\(|sendDraftNotice\(|draftFlow\.(?:greet|handle|offer|sendMenu|apply|confirmReviewed|acceptProof|setMixedAmount|receiveLocation)\b/g;
const REVIEWED={
 handle:['Entrada de mensajes: con TARS_ENGINE=runtime el cliente siempre se desvía al runtime antes de llegar a los caminos anteriores',20],
 groupHandle:['Grupo administrativo, no es el cliente',8],autonomousPOSInner:['Cerebro anterior; solo se usa con el motor del runtime apagado',30],
 expireDrafts:['Recordatorios de solicitudes viejas del flujo anterior; los pedidos del runtime tienen su propio recordatorio',6],
 finalizeOrder:['Registro de pedidos del flujo anterior (los del runtime se registran en el runtime)',4],statusText:['Lectura de estado del flujo anterior; no se alcanza con el runtime',12],
 finalize:['Local a handle(); flujo anterior',8],send:['Local a handle(); envío genérico',3],
 sendDraftNotice:['Envío con confirmación usado por las acciones de bandeja; el runtime las bloquea o delega',4],assistedAction:['Acciones asistidas: bloqueadas para pedidos del runtime, salvo tomar pedido que se delega',6],
 acceptAssistedChange:['Cambio asistido del flujo anterior',4],inboxAction:['Respuesta manual del encargado (persona), no del bot',3],draftOperation:['Cotización/comprobante de solicitudes; delega al runtime cuando el motor es el runtime',3],
 locationMessage:['Cambio de ubicación asistido; bloqueado para pedidos del runtime',2],emergencyHuman:['Aviso de atención humana de emergencia al encargado',2],humanEscalationNotice:['Aviso al encargado',2],
 adminNotice:['Aviso al encargado',2],control:['Aviso al encargado',2],quoteNotice:['Aviso al encargado',3],proofNotice:['Aviso al encargado',2],offer:['Delega al runtime si el pedido es del runtime',3],orderList:['Lista para el encargado',2],appAction:['Acciones de la app; las avisos al cliente de pedidos del runtime los envía el runtime',3]
};
test('inventario: toda función de commercial.js que envía mensajes está revisada y no crece sin revisión',()=>{
 const starts=[];
 COMMERCIAL.forEach((l,i)=>{const m=l.match(/^\s{0,1}(?:async\s+)?function\s+(\w+)/)||l.match(/^(?:const|let)\s+(\w+)\s*=\s*(?:async\s*)?(?:\([^)]*\)|\w+)\s*=>/);if(m)starts.push([i,m[1]]);});
 const found={};
 starts.forEach(([i,n],k)=>{const j=k+1<starts.length?starts[k+1][0]:COMMERCIAL.length;let c=0;for(let x=i;x<j;x++)c+=(COMMERCIAL[x].match(SENDERS)||[]).length;if(c)found[n]=(found[n]||0)+c;});
 const nuevos=Object.keys(found).filter(n=>!REVIEWED[n]);
 assert.deepEqual(nuevos,[],'Funciones nuevas que envían mensajes. Revisa si le hablan al cliente por el flujo anterior; si son legítimas, agrégalas a REVIEWED con su motivo:\n'+nuevos.map(n=>n+' ('+found[n]+')').join('\n'));
 const crecen=Object.keys(found).filter(n=>found[n]>REVIEWED[n][1]);
 assert.deepEqual(crecen,[],'Estas funciones enviaron más mensajes de los revisados: '+crecen.map(n=>n+' '+found[n]+'>'+REVIEWED[n][1]).join(', '));
});

// ── Cobertura de acciones de la app ──
const CLASSIFIED=new Set(['enabled','mode','printerMode','printerTest','configure','catalog','businessService','staff','create','photo','reprint','state','proof','quote','cancelOrder','changeDone','registerRefund','refundDone','assign',
 'claim','reply','close','orderState','takeOrder','proposeChange','applyChange','discardChange','draftQuote','draftProof','requestDeliveryCapture','discardDeliveryCapture','requestLocationChange','quoteLocationChange','applyLocationChange','discardLocationChange','rejectLocationProof']);
test('cobertura: toda acción de la app está clasificada en esta guardia',()=>{
 const actions=new Set();
 for(const m of COMMERCIAL.join('\n').matchAll(/if\(action==='(\w+)'/g))actions.add(m[1]);
 const api=fs.readFileSync(path.join(__dirname,'../commercial/app-api.js'),'utf8');
 const list=api.match(/if \(!\[([^\]]+)\]\.includes\(data\.action\)/);
 if(list)for(const m of list[1].matchAll(/'(\w+)'/g))actions.add(m[1]);
 const sin=[...actions].filter(a=>!CLASSIFIED.has(a));
 assert.deepEqual(sin,[],'Acciones nuevas de la app sin clasificar. Revisa si escriben al cliente, pruébalas en esta guardia y agrégalas a CLASSIFIED: '+sin.join(', '));
});
