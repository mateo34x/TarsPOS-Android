'use strict';
// TARS Runtime como motor del POS: conversación, registro del pedido en el POS, sincronización y adopción de borradores.
const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {randomUUID}=require('node:crypto');
const {createPOS}=require('../commercial/commercial');
const customer='10000000001@lid',owner='10000000003@s.whatsapp.net';
process.env.TARS_ENGINE='runtime';

function fixture(t,{quote}={}){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tars-rt-'));t.after(()=>{fs.rmSync(root,{recursive:true,force:true});});
 const file=path.join(root,'orders.json'),messages=[];let prints=0,adminTexts=[];
 const socket={user:{id:owner},async sendMessage(jid,{text,image}){messages.push({jid,text});if(jid!==customer)adminTexts.push(text);return {key:{id:randomUUID()}};}};
 const read=()=>JSON.parse(fs.readFileSync(file,'utf8')),write=db=>fs.writeFileSync(file,JSON.stringify(db),{mode:0o600});
 const msg=(content,jid=customer)=>({key:{remoteJid:jid,fromMe:false,id:randomUUID()},pushName:'Mateo',message:content,messageTimestamp:Math.floor(Date.now()/1000)});
 const say=(pos,text,jid=customer)=>pos.handle(msg({conversation:text},jid),socket,text);
 const where=(pos,lat=4.44,lng=-75.16)=>pos.handle(msg({locationMessage:{degreesLatitude:lat,degreesLongitude:lng}}),socket,'');
 const photo=pos=>pos.handle(msg({imageMessage:{mimetype:'image/jpeg'}}),socket,'');
 return {root,read,write,socket,messages,say,where,photo,prints:()=>prints,admin:()=>adminTexts,
  make:o=>createPOS({agentOnly:true,dir:root,print:async()=>{prints++;},quote:quote||(async()=>null),...o})};
}
// Modelo guionado: script[mensaje] = lista de acciones del runtime; luego cierra con reply.
function scripted(script){
 const calls=[];
 const intelligence={enabled:()=>true,autonomousEnabled:()=>true,agentTurn:()=>assert.fail('legacy'),noteRoute(){},noteEvent(){},beginAutonomousTurn(){},
  autonomousTurn:async()=>assert.fail('brain'),
  runtimeDecide:async(view)=>{calls.push(view);const acts=script[view.message.text]||[];const a=acts[view.results.length];return a?{tool:a[0],args:a[1]||{}}:{tool:'reply',args:{text:'Listo.'}};}};
 return {intelligence,calls};
}
async function start(t,script,o={},fo={}){
 const f=fixture(t,fo),m=scripted(script),pos=f.make({intelligence:m.intelligence,...o});
 await pos.appAction(f.socket,{action:'enabled',value:true},false,'qa');
 return {f,m,pos};
}
const last=f=>f.messages.at(-1)?.text;

test('el runtime atiende: bienvenida, pedido por partes, confirmación con sí y registro en el POS con impresión',async t=>{
 const {f,m,pos}=await start(t,{
  'quiero un arroz personal para recoger, pago en efectivo':[['save_info',{items:[{i:0,q:1}],delivery:'pickup',payment:'cash',quotes:{items:'un arroz personal'}}]],
  'Mateo 3107996853':[['save_info',{name:'Mateo',phone:'3107996853'}]]});
 await f.say(pos,'Hola buenas noches');
 assert.match(last(f),/^¡(Buenos días|Buenas tardes|Buenas noches)!/);assert.match(last(f),/menú/);assert.equal(m.calls.length,0);
 await f.say(pos,'quiero un arroz personal para recoger, pago en efectivo');
 assert.match(last(f),/nombre|tel[eé]fono/i);
 await f.say(pos,'Mateo 3107996853');
 assert.match(last(f),/Resumen de tu pedido/);
 await f.say(pos,'sí');
 assert.match(last(f),/#0001/);
 const db=f.read(),o=db.orders['0001'];
 assert.ok(o,'el pedido existe en el POS');assert.equal(o.stage,'confirmed');assert.equal(o.fulfillment,'preparing');
 assert.deepEqual(o.items,[{i:0,q:1}]);assert.equal(o.recipientName,'Mateo');assert.equal(o.recipientPhone,'3107996853');assert.equal(o.payment,'cash');assert.equal(o.chat,customer);
 assert.equal(f.prints(),1);assert.ok(f.admin().some(x=>/Pedido #0001 registrado/.test(x)));
 assert.equal(Object.keys(db.whatsappDrafts||{}).length,0);
});

test('quitar y añadir un producto en revisión lo hace la IA, no pasa a un encargado',async t=>{
 const {f,m,pos}=await start(t,{
  'quiero un arroz personal y uno mediano para recoger, efectivo, Mateo 3107996853':[['save_info',{items:[{i:0,q:1},{i:1,q:1}],delivery:'pickup',payment:'cash',name:'Mateo',phone:'3107996853',quotes:{items:'un arroz personal y uno mediano'}}]],
  'quita el mediano y añade otro personal':[['save_info',{items:[{i:0,q:2}],quotes:{items:'añade otro personal'}}]]});
 await f.say(pos,'quiero un arroz personal y uno mediano para recoger, efectivo, Mateo 3107996853');
 assert.match(last(f),/Resumen de tu pedido/);
 await f.say(pos,'quita el mediano y añade otro personal');
 assert.match(last(f),/2 x Arroz paisa personal/);assert.doesNotMatch(last(f),/encargado/i);
 assert.equal(Object.keys(f.read().humanChats||{}).length,0);
});

test('tema ajeno: un aviso y luego silencio; sin pedidos abiertos no queda nada pendiente',async t=>{
 const {f,pos}=await start(t,{'cuánto es 2+2':[['off_topic',{}]]});
 await f.say(pos,'cuánto es 2+2');const n=f.messages.length;assert.match(last(f),/solo para ayudarte|pedido/i);
 await f.say(pos,'cuánto es 2+2');assert.equal(f.messages.length,n);
});

test('si la IA no responde, el respaldo local sigue la conversación sin apagar nada',async t=>{
 const {f,pos}=await start(t,{});
 const intel=pos; // el POS ya está creado: se reemplaza la IA por una que falla
 const g=fixture(t),failing={enabled:()=>true,autonomousEnabled:()=>true,agentTurn(){},noteRoute(){},noteEvent(){},beginAutonomousTurn(){},runtimeDecide:async()=>null};
 const p2=g.make({intelligence:failing});await p2.appAction(g.socket,{action:'enabled',value:true},false,'qa');
 await g.say(p2,'quiero un arroz personal');
 assert.ok(g.messages.length>0);assert.doesNotMatch(last(g),/no está disponible/i);
});

test('adopta un borrador del flujo anterior: la IA continúa sin borrar nada a mano',async t=>{
 const {f,pos}=await start(t,{'Mateo 3107996853':[['save_info',{name:'Mateo',phone:'3107996853'}]]});
 await f.say(pos,'Hola');   // crea contexto
 const db=f.read();const id='d-'+randomUUID();
 db.whatsappDrafts={...(db.whatsappDrafts||{}),[id]:{id,chat:customer,stage:'recipient_name',test:false,source:'whatsapp',createdAt:Date.now()-60*60000,items:[{i:0,q:1}],deliveryFee:0,delivery:'pickup',payment:'cash'}};
 db.active={...(db.active||{}),[customer]:id};f.write(db);
 const pos2=f.make({intelligence:scripted({'Mateo 3107996853':[['save_info',{name:'Mateo',phone:'3107996853'}]]}).intelligence});
 await pos2.appAction(f.socket,{action:'enabled',value:true},false,'qa');
 await f.say(pos2,'Mateo 3107996853');
 assert.match(last(f),/Resumen de tu pedido/);assert.match(last(f),/1 x Arroz paisa personal/);
 const after=f.read();assert.equal(after.whatsappDrafts[id].stage,'cancelled');assert.equal(after.active[customer],undefined);
});

test('un borrador que espera a una persona (cotización o comprobante) pasa al encargado',async t=>{
 const {f,pos}=await start(t,{});
 await f.say(pos,'Hola');
 const db=f.read();const id='d-'+randomUUID();
 db.whatsappDrafts={[id]:{id,chat:customer,stage:'verify_transfer',test:false,source:'whatsapp',createdAt:Date.now(),items:[{i:0,q:1}],deliveryFee:0,delivery:'pickup',payment:'transfer',proof:{id:'x',receivedAt:Date.now()}}};
 db.active={[customer]:id};f.write(db);
 const pos2=f.make({intelligence:scripted({}).intelligence});await pos2.appAction(f.socket,{action:'enabled',value:true},false,'qa');
 await f.say(pos2,'hola, ya pagué');
 assert.match(last(f),/encargado/i);
});

test('ubicación: cotiza con la ruta del POS y registra el domicilio con su tarifa',async t=>{
 const quote=async()=>({fee:7000,km:2.5,provider:'qa',surcharge:0});
 process.env.POS_GEOAPIFY_API_KEY='qa';t.after(()=>{delete process.env.POS_GEOAPIFY_API_KEY;});
 const f=fixture(t,{quote});
 fs.writeFileSync(path.join(f.root,'orders.json'),JSON.stringify({enabled:false,next:1,orders:{},active:{},seen:[],deliveryMode:'auto'}),{mode:0o600});
 const m=scripted({'quiero un arroz personal a domicilio, pago en efectivo, Mateo 3107996853, CRA 4 #12-01':[['save_info',{items:[{i:0,q:1}],delivery:'delivery',payment:'cash',name:'Mateo',phone:'3107996853',address:'CRA 4 #12-01',quotes:{items:'un arroz personal'}}]]});
 const pos=f.make({intelligence:m.intelligence});await pos.appAction(f.socket,{action:'enabled',value:true},false,'qa');
 await f.say(pos,'quiero un arroz personal a domicilio, pago en efectivo, Mateo 3107996853, CRA 4 #12-01');
 assert.match(last(f),/ubicaci[oó]n/i);
 await f.where(pos);
 assert.match(last(f),/Resumen de tu pedido/);assert.match(last(f),/\$7\.000/);
 await f.say(pos,'sí');
 const o=f.read().orders['0001'];
 assert.ok(o);assert.equal(o.delivery,'delivery');assert.equal(o.deliveryFee,7000);assert.equal(o.address,'CRA 4 #12-01');assert.equal(o.routeProvider,'qa');
 assert.equal(f.prints(),1);
});

test('el panel despacha y el runtime lo sabe',async t=>{
 const {f,pos}=await start(t,{'quiero un arroz personal para recoger, efectivo, Mateo 3107996853':[['save_info',{items:[{i:0,q:1}],delivery:'pickup',payment:'cash',name:'Mateo',phone:'3107996853',quotes:{items:'un arroz personal'}}]]});
 await f.say(pos,'quiero un arroz personal para recoger, efectivo, Mateo 3107996853');await f.say(pos,'sí');
 assert.ok(f.read().orders['0001']);
 const db=f.read();db.orders['0001'].fulfillment='dispatched';f.write(db);
 const pos2=f.make({intelligence:scripted({}).intelligence});await pos2.appAction(f.socket,{action:'enabled',value:true},false,'qa');
 const before=f.messages.length;await f.say(pos2,'en qué va mi pedido');
 const st=JSON.parse(fs.readFileSync(path.join(f.root,'runtime-state.json'),'utf8'));
 assert.equal(st.orders['0001'].status,'ready');
 const toCustomer=f.messages.slice(before).filter(x=>x.jid===customer&&/listo para recoger/i.test(x.text));
 assert.ok(toCustomer.length>=1);
});

test('una cancelación confirmada por el cliente llega al POS y avisa al encargado',async t=>{
 const {f,pos}=await start(t,{
  'quiero un arroz personal para recoger, efectivo, Mateo 3107996853':[['save_info',{items:[{i:0,q:1}],delivery:'pickup',payment:'cash',name:'Mateo',phone:'3107996853',quotes:{items:'un arroz personal'}}]],
  'cancela mi pedido':[['cancel_request',{}]]});
 await f.say(pos,'quiero un arroz personal para recoger, efectivo, Mateo 3107996853');await f.say(pos,'sí');
 await f.say(pos,'cancela mi pedido');assert.match(last(f),/cancelar/i);
 await f.say(pos,'sí');
 assert.equal(f.read().orders['0001'].stage,'cancelled');
 assert.ok(f.admin().some(x=>/cancelado por el cliente/.test(x)));
});

test('con TARS_ENGINE sin definir el comportamiento anterior no cambia',async t=>{
 const saved=process.env.TARS_ENGINE;delete process.env.TARS_ENGINE;t.after(()=>{process.env.TARS_ENGINE=saved;});
 const f=fixture(t),calls=[];
 const intelligence={enabled:()=>true,autonomousEnabled:()=>true,agentTurn(){},noteRoute(){},noteEvent(){},beginAutonomousTurn(){},runtimeDecide:async()=>{calls.push(1);return null;},autonomousTurn:async()=>({tool:'reply',args:{text:'Brain.'}})};
 const pos=f.make({intelligence});await pos.appAction(f.socket,{action:'enabled',value:true},false,'qa');
 await f.say(pos,'quiero info');assert.equal(calls.length,0);
});

const SAY='quiero un arroz personal para recoger, transferencia, Mateo 3107996853';
const SCRIPT={[SAY]:[['save_info',{items:[{i:0,q:1}],delivery:'pickup',payment:'transfer',name:'Mateo',phone:'3107996853',quotes:{items:'un arroz personal'}}]]};
async function paidByTransfer(t){
 const {f,pos}=await start(t,SCRIPT);
 await f.say(pos,SAY);await f.say(pos,'sí');await f.photo(pos);
 return {f,pos};
}

test('transferencia: el pedido queda pendiente de verificar (sin imprimir ni preparar) y se aprueba desde la app',async t=>{
 const {f,pos}=await paidByTransfer(t);
 const o=f.read().orders['0001'];
 assert.ok(o);assert.equal(o.payment,'transfer');assert.equal(o.verified,false);assert.ok(o.proof);
 assert.equal(o.stage,'verify_transfer');assert.equal(o.fulfillment,undefined);assert.equal(f.prints(),0);
 assert.ok(f.admin().some(x=>/pendiente de verificar el pago/.test(x)));
 await pos.appAction(f.socket,{action:'proof',id:'0001',expected:'verify_transfer',value:'approve'},false,'qa');
 const v=f.read().orders['0001'];
 assert.equal(v.stage,'confirmed');assert.equal(v.verified,true);assert.equal(v.fulfillment,'preparing');assert.equal(f.prints(),1);
 const pos2=f.make({intelligence:scripted({}).intelligence});await pos2.appAction(f.socket,{action:'enabled',value:true},false,'qa');
 await f.say(pos2,'gracias');
 const st=JSON.parse(fs.readFileSync(path.join(f.root,'runtime-state.json'),'utf8'));
 assert.equal(st.orders['0001'].verified,true);assert.equal(st.orders['0001'].status,'received');
});

test('transferencia: si el encargado rechaza el comprobante, el runtime pide uno nuevo y el pedido vuelve a verificación',async t=>{
 const {f,pos}=await paidByTransfer(t);
 await pos.appAction(f.socket,{action:'proof',id:'0001',expected:'verify_transfer',value:'reject'},false,'qa');
 let o=f.read().orders['0001'];assert.equal(o.stage,'proof');assert.equal(o.proof,undefined);
 await f.say(pos,'hola');
 let st=JSON.parse(fs.readFileSync(path.join(f.root,'runtime-state.json'),'utf8'));
 assert.equal(st.orders['0001'].proofRejected,true);assert.ok(st.chats[customer].payChange);
 await f.photo(pos);
 o=f.read().orders['0001'];assert.equal(o.stage,'verify_transfer');assert.ok(o.proof);assert.equal(f.prints(),0);
 assert.ok(f.admin().some(x=>/nuevo comprobante/.test(x)));
 await pos.appAction(f.socket,{action:'proof',id:'0001',expected:'verify_transfer',value:'approve'},false,'qa');
 assert.equal(f.read().orders['0001'].stage,'confirmed');
});

test('pedido por transferencia confirmado por una versión anterior vuelve a verificación y se puede aprobar',async t=>{
 const {f,pos}=await paidByTransfer(t);
 const db=f.read();Object.assign(db.orders['0001'],{stage:'confirmed',fulfillment:'preparing',confirmedAt:Date.now()});f.write(db);
 const pos2=f.make({intelligence:scripted({}).intelligence});await pos2.appAction(f.socket,{action:'enabled',value:true},false,'qa');
 await f.say(pos2,'gracias');
 const o=f.read().orders['0001'];assert.equal(o.stage,'verify_transfer');assert.equal(o.fulfillment,undefined);
 await pos2.appAction(f.socket,{action:'proof',id:'0001',expected:'verify_transfer',value:'approve'},false,'qa');
 assert.equal(f.read().orders['0001'].verified,true);
});

test('pago mixto: queda pendiente de verificar y al aprobar se divide transferencia y efectivo',async t=>{
 const M='quiero dos arroz personal para recoger, mixto, transfiero 1000, Mateo 3107996853';
 const {f,pos}=await start(t,{[M]:[['save_info',{items:[{i:0,q:2}],delivery:'pickup',payment:'mixed',transferAmount:1000,name:'Mateo',phone:'3107996853',quotes:{items:'dos arroz personal',transferAmount:'transfiero 1000'}}]]});
 await f.say(pos,M);await f.say(pos,'sí');await f.say(pos,'sí');await f.photo(pos);
 const o=f.read().orders['0001'];
 assert.ok(o);assert.equal(o.payment,'mixed');assert.equal(o.stage,'verify_transfer');assert.equal(f.prints(),0);
 await pos.appAction(f.socket,{action:'proof',id:'0001',expected:'verify_transfer',value:'approve'},false,'qa');
 const v=f.read().orders['0001'];assert.equal(v.stage,'confirmed');assert.equal(v.verified,true);assert.equal(v.transferAmount,1000);
});

const CASH='quiero un arroz personal para recoger, efectivo, Mateo 3107996853';
const CASH_SCRIPT={[CASH]:[['save_info',{items:[{i:0,q:1}],delivery:'pickup',payment:'cash',name:'Mateo',phone:'3107996853',quotes:{items:'un arroz personal'}}]]};
const toCust=(f,re)=>f.messages.filter(x=>x.jid===customer&&re.test(x.text));

test('avisos: el POS no escribe al cliente; el runtime avisa una sola vez al aprobar, despachar y entregar',async t=>{
 const {f,pos}=await paidByTransfer(t);
 await pos.appAction(f.socket,{action:'proof',id:'0001',expected:'verify_transfer',value:'approve'},false,'qa');
 assert.equal(toCust(f,/Pedido #0001 registrado/).length,0);
 await pos.tick(f.socket);
 assert.equal(toCust(f,/verificado/i).length,1);
 await pos.tick(f.socket);assert.equal(toCust(f,/verificado/i).length,1);
 await pos.appAction(f.socket,{action:'orderState',id:'x',orderId:'0001'},false,'qa').catch(()=>{});
 await pos.appAction(f.socket,{action:'state',id:'0001',expected:'preparing',revision:f.read().orders['0001'].stateRevision||0,value:'dispatched'},false,'qa');
 await pos.tick(f.socket);await pos.tick(f.socket);
 assert.equal(toCust(f,/listo para recoger/i).length,1);
 await pos.appAction(f.socket,{action:'state',id:'0001',expected:'dispatched',revision:f.read().orders['0001'].stateRevision||0,value:'delivered'},false,'qa');
 await pos.tick(f.socket);await pos.tick(f.socket);
 assert.equal(toCust(f,/entregado/i).length,1);
});

test('cancelación de un pedido pagado por transferencia: solicitud visible, aprobada por el encargado con devolución y aviso al cliente',async t=>{
 const {f,pos}=await start(t,{...SCRIPT,'cancela mi pedido':[['cancel_request',{}]]});
 await f.say(pos,SAY);await f.say(pos,'sí');await f.photo(pos);
 await pos.appAction(f.socket,{action:'proof',id:'0001',expected:'verify_transfer',value:'approve'},false,'qa');await pos.tick(f.socket);
 await f.say(pos,'cancela mi pedido');assert.match(last(f),/dinero|devuel/i);
 await f.say(pos,'sí');
 let o=f.read().orders['0001'];assert.equal(o.cancelRequested,true);assert.equal(o.stage,'confirmed');
 assert.ok(f.admin().some(x=>/solicita cancelar/.test(x)&&/devolución/.test(x)));
 assert.match(f.messages.filter(x=>x.jid===customer).at(-1).text,/solicitud de cancelación/i);
 await pos.appAction(f.socket,{action:'cancelOrder',id:'0001',expected:'preparing',revision:o.stateRevision||0,value:'approve'},false,'qa');
 o=f.read().orders['0001'];assert.equal(o.stage,'cancelled');assert.equal(o.refundPending,true);assert.ok(o.refundAmount>0);
 await pos.tick(f.socket);
 assert.equal(toCust(f,/devolverá lo más pronto/i).length,1);
 await pos.appAction(f.socket,{action:'refundDone',id:'0001',expected:'cancelled',value:true},false,'qa');
 await pos.tick(f.socket);
 assert.equal(toCust(f,/devolución del dinero/i).length,1);
});

test('el encargado puede rechazar la solicitud de cancelación y el cliente recibe la respuesta',async t=>{
 const {f,pos}=await start(t,{...SCRIPT,'cancela mi pedido':[['cancel_request',{}]]});
 await f.say(pos,SAY);await f.say(pos,'sí');await f.photo(pos);
 await pos.appAction(f.socket,{action:'proof',id:'0001',expected:'verify_transfer',value:'approve'},false,'qa');await pos.tick(f.socket);
 await f.say(pos,'cancela mi pedido');await f.say(pos,'sí');
 const o=f.read().orders['0001'];
 await pos.appAction(f.socket,{action:'cancelOrder',id:'0001',expected:'preparing',revision:o.stateRevision||0,value:'reject'},false,'qa');
 await pos.tick(f.socket);
 assert.equal(f.read().orders['0001'].stage,'confirmed');assert.equal(toCust(f,/No fue posible cancelar/).length,1);
});

test('el encargado cancela por su cuenta un pedido pagado y queda la devolución pendiente',async t=>{
 const {f,pos}=await paidByTransfer(t);
 await pos.appAction(f.socket,{action:'cancelOrder',id:'0001',expected:'verify_transfer',value:'approve'},false,'qa');
 const o=f.read().orders['0001'];assert.equal(o.stage,'cancelled');assert.equal(o.refundPending,true);
 await pos.tick(f.socket);assert.equal(toCust(f,/devolverá lo más pronto/i).length,1);
});

test('solicitud de cambio: queda visible para el encargado y la IA sigue atendiendo',async t=>{
 const {f,pos}=await start(t,{...CASH_SCRIPT,'quiero cambiar la dirección':[['request_order_change',{}]]});
 await f.say(pos,CASH);await f.say(pos,'sí');
 await f.say(pos,'quiero cambiar la dirección');await f.say(pos,'sí');
 let o=f.read().orders['0001'];assert.equal(o.changeRequested,true);
 assert.ok(f.admin().some(x=>/pide un cambio/.test(x)));
 assert.doesNotMatch(f.messages.filter(x=>x.jid===customer).at(-1).text,/dejo de responder/i);
 await pos.appAction(f.socket,{action:'changeDone',id:'0001',expected:'preparing'},false,'qa');
 await pos.tick(f.socket);assert.equal(toCust(f,/solicitud de cambio/i).length>=1,true);
});

test('audio: se pide escribir y no se reconocen audios',async t=>{
 const {f,pos}=await start(t,{});
 await pos.handle(f.msg?f.msg({audioMessage:{mimetype:'audio/ogg'}}):{key:{remoteJid:customer,fromMe:false,id:'a1'},message:{audioMessage:{mimetype:'audio/ogg'}}},f.socket,'');
 assert.match(last(f),/no reconozco audios.*escr/i);
});

test('un agradecimiento no vuelve a ofrecer el menú',async t=>{
 const {f,pos}=await start(t,CASH_SCRIPT);
 await f.say(pos,CASH);await f.say(pos,'sí');
 await f.say(pos,'Gracias 🤩');
 assert.doesNotMatch(last(f),/escribe .?menú/i);
});

test('tiempo estimado: configurado se informa; sin configurar se dice con claridad',async t=>{
 const {f,pos}=await start(t,{...CASH_SCRIPT,'cuánto se demora?':[['order_status',{}]]});
 await f.say(pos,CASH);await f.say(pos,'sí');
 await f.say(pos,'cuánto se demora?');
 assert.match(last(f),/no hay un tiempo estimado configurado/i);assert.doesNotMatch(last(f),/Posición actual/);
});


test('cliente recurrente: con el pedido anterior ya entregado se toma uno nuevo sin hablar de modificar el anterior',async t=>{
 const NEW='quiero un arroz personal por favor';
 const {f,pos}=await start(t,{...CASH_SCRIPT,[NEW]:[['start_new_order',{items:[{i:0,q:1}],quotes:{items:'un arroz personal'}}]]});
 await f.say(pos,CASH);await f.say(pos,'sí');
 await pos.appAction(f.socket,{action:'state',id:'0001',expected:'preparing',revision:f.read().orders['0001'].stateRevision||0,value:'dispatched'},false,'qa');
 await pos.appAction(f.socket,{action:'state',id:'0001',expected:'dispatched',revision:f.read().orders['0001'].stateRevision||0,value:'delivered'},false,'qa');
 await pos.tick(f.socket);
 await f.say(pos,NEW);
 const m=f.messages.filter(x=>x.jid===customer).at(-1).text;
 assert.match(m,/1 x Arroz paisa personal/);assert.match(m,/mismos datos/);assert.doesNotMatch(m,/no se modifica|ambos quedan/);
});


const FLOWS=[
 {name:'solo productos',text:'quiero un arroz personal',args:{items:[{i:0,q:1}],quotes:{items:'un arroz personal'}}},
 {name:'transferencia esperando comprobante',text:'quiero un arroz personal para recoger, transferencia, Mateo 3107996853',args:{items:[{i:0,q:1}],delivery:'pickup',payment:'transfer',name:'Mateo',phone:'3107996853',quotes:{items:'un arroz personal'}},steps:['sí']},
 {name:'efectivo en resumen',text:'quiero un arroz personal para recoger, efectivo, Mateo 3107996853',args:{items:[{i:0,q:1}],delivery:'pickup',payment:'cash',name:'Mateo',phone:'3107996853',quotes:{items:'un arroz personal'}}},
 {name:'mixto pidiendo monto',text:'quiero dos arroz personal para recoger, mixto, Mateo 3107996853',args:{items:[{i:0,q:2}],delivery:'pickup',payment:'mixed',name:'Mateo',phone:'3107996853',quotes:{items:'dos arroz personal'}}}
];
const runtimeState=f=>JSON.parse(fs.readFileSync(path.join(f.root,'runtime-state.json'),'utf8'));

test('desistir con palabras libres (no hay frases fijas): el modelo decide con cancel_request y cita las palabras del cliente',async t=>{
 const free=[['mejor lo dejamos para otro día, hoy no me alcanza','lo dejamos para otro día'],['uy no, me arrepentí','me arrepentí'],['No ya no quiero pedir nada gracias','ya no quiero pedir nada'],['pensándolo bien paso','paso']];
 for(const fl of FLOWS)for(const [ph,quote] of free){
  const {f,pos}=await start(t,{[fl.text]:[['save_info',fl.args]],[ph]:[['answer_proposal',{decision:'reject'}],['cancel_request',{quote}]]});
  await f.say(pos,fl.text);for(const s of fl.steps||[])await f.say(pos,s);
  assert.ok(runtimeState(f).chats[customer].draft,fl.name+': debía haber una solicitud abierta');
  await f.say(pos,ph);
  assert.ok(!runtimeState(f).chats[customer].draft,fl.name+' / '+ph+': debía cancelarse');
  assert.match(f.messages.filter(x=>x.jid===customer).at(-1).text,/cancel/i);
  assert.equal(Object.keys(f.read().orders).length,0);
 }
});

test('desistir: una cita inventada se rechaza y la solicitud no se cancela por error',async t=>{
 const A='quiero un arroz personal para recoger, efectivo, Mateo 3107996853',B='no, mejor con cambio de dirección';
 const {f,pos}=await start(t,{[A]:[['save_info',{items:[{i:0,q:1}],delivery:'pickup',payment:'cash',name:'Mateo',phone:'3107996853',quotes:{items:'un arroz personal'}}]],[B]:[['cancel_request',{quote:'ya no quiero nada'}]]});
 await f.say(pos,A);await f.say(pos,B);
 assert.ok(runtimeState(f).chats[customer].draft);
});

test('cortafuegos: si el modelo no entiende y el bot repite lo mismo dos veces, pregunta si seguir o cancelar, y un "no" cancela',async t=>{
 const A='quiero un arroz personal',N1='eh no sé',N2='mmm mejor no',N3='no';
 const {f,pos}=await start(t,{[A]:[['save_info',{items:[{i:0,q:1}],quotes:{items:'un arroz personal'}}]],[N3]:[['answer_proposal',{decision:'reject'}]]});
 await f.say(pos,A);await f.say(pos,N1);await f.say(pos,N2);
 const m=f.messages.filter(x=>x.jid===customer).at(-1).text;
 assert.match(m,/Seguimos con tu pedido/);
 await f.say(pos,N3);
 assert.ok(!runtimeState(f).chats[customer].draft);
 assert.match(f.messages.filter(x=>x.jid===customer).at(-1).text,/cancelé tu solicitud/);
});
