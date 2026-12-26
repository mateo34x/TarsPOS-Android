'use strict';
// Pruebas permanentes de regresión — Fase P0 (Runtime v27).
// Nota: todas las pruebas usan modelos simulados (scripted) en memoria.
// No sustituyen la validación real con Cloudflare Workers AI, Baileys, USB ni dispositivos Android/iOS.
const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {randomUUID}=require('node:crypto');
const {createPOS}=require('../commercial/commercial');

const customer='10000000001@lid',owner='10000000003@s.whatsapp.net';

function withRuntimeEnv(t){
 const prev=process.env.TARS_ENGINE;
 process.env.TARS_ENGINE='runtime';
 t.after(()=>{if(prev===undefined)delete process.env.TARS_ENGINE;else process.env.TARS_ENGINE=prev;});
}

function fixture(t,{quote,transferInfo}={}){
 withRuntimeEnv(t);
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tars-p0-'));
 t.after(()=>{fs.rmSync(root,{recursive:true,force:true});});
 if(transferInfo){
  fs.writeFileSync(path.join(root,'whatsapp-menu.json'),JSON.stringify({revision:0,enabled:true,image:null,transferInfo,menuMode:'text',menuText:''}),{mode:0o600});
 }
 const file=path.join(root,'orders.json'),messages=[];let prints=0,adminTexts=[];
 const socket={user:{id:owner},async sendMessage(jid,{text}){messages.push({jid,text});if(jid!==customer)adminTexts.push(text);return {key:{id:randomUUID()}};}};
 const read=()=>JSON.parse(fs.readFileSync(file,'utf8')),write=db=>fs.writeFileSync(file,JSON.stringify(db),{mode:0o600});
 const msg=(content,jid=customer,fromMe=false)=>({key:{remoteJid:jid,fromMe,id:randomUUID()},pushName:'Mateo',message:content,messageTimestamp:Math.floor(Date.now()/1000)});
 const say=(pos,text,jid=customer)=>pos.handle(msg({conversation:text},jid),socket,text);
 const ownerSay=(pos,text)=>pos.handle(msg({conversation:text},owner,true),socket,text);
 const where=(pos,lat=4.44,lng=-75.16)=>pos.handle(msg({locationMessage:{degreesLatitude:lat,degreesLongitude:lng}}),socket,'');
 const photo=pos=>pos.handle(msg({imageMessage:{mimetype:'image/jpeg'}}),socket,'');
 return {root,file,read,write,socket,messages,say,ownerSay,where,photo,prints:()=>prints,admin:()=>adminTexts,
  lastTo:jid=>messages.filter(m=>m.jid===jid).at(-1)?.text||'',
  allTo:jid=>messages.filter(m=>m.jid===jid).map(m=>m.text||''),
  make:o=>createPOS({agentOnly:true,dir:root,print:async()=>{prints++;},quote:quote||(async()=>null),...o})};
}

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

// ── P0-1 (GAP 1): transferInfo en need_proof (transferencia, mixto y payChange) ───────────────────────────────────
test('P0-1 (GAP 1): transferencia nueva incluye transferInfo al pedir comprobante',async t=>{
 const info='Nequi 3001234567 - Bancolombia Ahorros 123-456789-00';
 const {f,pos}=await start(t,{
  'quiero un arroz personal para recoger, transferencia, Mateo 3107996853':[['save_info',{items:[{i:0,q:1}],delivery:'pickup',payment:'transfer',name:'Mateo',phone:'3107996853',quotes:{items:'un arroz personal'}}]],
  'sí':[['answer_proposal',{decision:'accept'}]]
 },{},{transferInfo:info});
 await f.say(pos,'quiero un arroz personal para recoger, transferencia, Mateo 3107996853');
 await f.say(pos,'sí');
 const reply=f.lastTo(customer);
 assert.match(reply,/comprobante/i);
 assert.ok(reply.includes('Nequi 3001234567'),`Faltan datos bancarios en mensaje: ${reply}`);
 assert.ok(reply.includes('Bancolombia Ahorros 123-456789-00'),`Faltan datos Bancolombia en mensaje: ${reply}`);
});

test('P0-1 (GAP 1): pago mixto nuevo incluye transferInfo al pedir comprobante',async t=>{
 const info='Daviplata 3119998877';
 const {f,pos}=await start(t,{
  'quiero un arroz personal para recoger, mixto, Mateo 3107996853':[['save_info',{items:[{i:0,q:1}],delivery:'pickup',payment:'mixed',name:'Mateo',phone:'3107996853',quotes:{items:'un arroz personal'}}]],
  'sí':[['answer_proposal',{decision:'accept'}]],
  'transfiero 10000':[['save_info',{transferAmount:10000,quotes:{transferAmount:'10000'}}]]
 },{},{transferInfo:info});
 await f.say(pos,'quiero un arroz personal para recoger, mixto, Mateo 3107996853');
 await f.say(pos,'sí');
 await f.say(pos,'transfiero 10000');
 await f.say(pos,'sí');
 const reply=f.lastTo(customer);
 assert.match(reply,/comprobante/i);
 assert.ok(reply.includes('Daviplata 3119998877'),`Faltan datos bancarios en mixto: ${reply}`);
});

test('P0-1 (GAP 1): cambio de pago a transferencia (payChange) incluye transferInfo',async t=>{
 const info='Nequi 3007654321';
 const {f,pos}=await start(t,{
  'quiero un arroz personal para recoger, efectivo, Mateo 3107996853':[['save_info',{items:[{i:0,q:1}],delivery:'pickup',payment:'cash',name:'Mateo',phone:'3107996853',quotes:{items:'un arroz personal'}}]],
  'mejor pago por transferencia':[['modify_order',{payment:'transfer'}]]
 },{},{transferInfo:info});
 await f.say(pos,'quiero un arroz personal para recoger, efectivo, Mateo 3107996853');
 await f.say(pos,'sí');
 await f.say(pos,'mejor pago por transferencia');
 const reply=f.lastTo(customer);
 assert.match(reply,/comprobante/i);
 assert.ok(reply.includes('Nequi 3007654321'),`Faltan datos bancarios en payChange: ${reply}`);
});

// ── P0-2 (GAP 3b / GAP 19): cambio de pago cash -> transfer/mixed + !pospago mixed ───────────────────────────────
test('P0-2 (GAP 3b): cash -> transfer con comprobante pasa a verify_transfer y se puede aprobar en la app',async t=>{
 const {f,pos}=await start(t,{
  'quiero un arroz personal para recoger, efectivo, Mateo 3107996853':[['save_info',{items:[{i:0,q:1}],delivery:'pickup',payment:'cash',name:'Mateo',phone:'3107996853',quotes:{items:'un arroz personal'}}]],
  'mejor pago por transferencia':[['modify_order',{payment:'transfer'}]]
 },{},{transferInfo:'Nequi 3001234567'});
 await f.say(pos,'quiero un arroz personal para recoger, efectivo, Mateo 3107996853');
 await f.say(pos,'sí');
 await f.say(pos,'mejor pago por transferencia');
 await f.photo(pos);
 const o=f.read().orders['0001'];
 assert.equal(o.payment,'transfer');
 assert.equal(o.stage,'verify_transfer');
 assert.equal(o.fulfillment,undefined);
 assert.equal(o.verified,false);
 assert.ok(o.proof);
 await pos.appAction(f.socket,{action:'proof',id:'0001',expected:'verify_transfer',value:'approve'},false,'qa');
 const after=f.read().orders['0001'];
 assert.equal(after.stage,'confirmed');
 assert.equal(after.verified,true);
 assert.equal(after.fulfillment,'preparing');
});

test('P0-2 (GAP 3b): cash -> mixed con comprobante pasa a verify_transfer y !pospago acepta mixto pendiente',async t=>{
 const {f,pos}=await start(t,{
  'quiero un arroz personal para recoger, efectivo, Mateo 3107996853':[['save_info',{items:[{i:0,q:1}],delivery:'pickup',payment:'cash',name:'Mateo',phone:'3107996853',quotes:{items:'un arroz personal'}}]],
  'mejor pago mixto, transfiero 10000':[['modify_order',{payment:'mixed',transferAmount:10000,quotes:{transferAmount:'10000'}}]]
 },{},{transferInfo:'Nequi 3001234567'});
 await f.say(pos,'quiero un arroz personal para recoger, efectivo, Mateo 3107996853');
 await f.say(pos,'sí');
 await f.say(pos,'mejor pago mixto, transfiero 10000');
 await f.say(pos,'sí');
 await f.photo(pos);
 let o=f.read().orders['0001'];
 assert.equal(o.payment,'mixed');
 assert.equal(o.transferAmount,10000);
 assert.equal(o.stage,'verify_transfer');
 assert.equal(o.fulfillment,undefined);
 assert.equal(o.verified,false);
 // Simular pedido mixto confirmado con comprobante sin verificar para !pospago
 const db=f.read();
 Object.assign(db.orders['0001'],{stage:'confirmed',fulfillment:'preparing',verified:false,proof:{id:'p1',receivedAt:Date.now()}});
 f.write(db);
 const pos2=f.make({intelligence:scripted({}).intelligence});
 await pos2.appAction(f.socket,{action:'enabled',value:true},false,'qa');
 await f.ownerSay(pos2,'!pospago 0001');
 o=f.read().orders['0001'];
 assert.equal(o.verified,true);
});

test('P0-2 (GAP 19): rechazo de comprobante tras cash -> transfer avisa una sola vez y acepta reenvío',async t=>{
 const {f,pos}=await start(t,{
  'quiero un arroz personal para recoger, efectivo, Mateo 3107996853':[['save_info',{items:[{i:0,q:1}],delivery:'pickup',payment:'cash',name:'Mateo',phone:'3107996853',quotes:{items:'un arroz personal'}}]],
  'mejor pago por transferencia':[['modify_order',{payment:'transfer'}]]
 },{},{transferInfo:'Nequi 3001234567'});
 await f.say(pos,'quiero un arroz personal para recoger, efectivo, Mateo 3107996853');
 await f.say(pos,'sí');
 await f.say(pos,'mejor pago por transferencia');
 await f.photo(pos);
 await pos.appAction(f.socket,{action:'proof',id:'0001',expected:'verify_transfer',value:'reject'},false,'qa');
 await pos.tick(f.socket);
 await pos.tick(f.socket);
 const rejects=f.allTo(customer).filter(x=>/No hemos podido verificar/i.test(x));
 assert.equal(rejects.length,1);
 assert.ok(rejects[0].includes('Nequi 3001234567'));
 await f.photo(pos);
 const o=f.read().orders['0001'];
 assert.equal(o.stage,'verify_transfer');
 assert.ok(o.proof);
 assert.equal(Object.keys(f.read().humanChats||{}).length,0);
});

// ── P0-3 (GAP 7): Inbox huérfano tras claim + draftQuote ──────────────────────────────────────────────────────────
test('P0-3 (GAP 7): claim seguido de draftQuote no deja humanChats huérfano y permite confirmar con sí',async t=>{
 const {f,pos}=await start(t,{
  'quiero un arroz personal a domicilio, efectivo, Mateo 3107996853, CRA 4 #12-01':[['save_info',{items:[{i:0,q:1}],delivery:'delivery',payment:'cash',name:'Mateo',phone:'3107996853',address:'CRA 4 #12-01',quotes:{items:'un arroz personal'}}]],
  'sí':[['answer_proposal',{decision:'accept'}]]
 });
 await f.say(pos,'quiero un arroz personal a domicilio, efectivo, Mateo 3107996853, CRA 4 #12-01');
 await f.where(pos);
 const inboxBefore=pos.inboxList(false);
 assert.equal(inboxBefore.length,1);
 const stubId=inboxBefore[0].order;
 // El encargado reclama primero la conversación y luego cotiza desde Inbox
 await pos.inboxAction(f.socket,{action:'claim',id:inboxBefore[0].id},false,'qa');
 const claimed=pos.inboxList(false);
 assert.equal(claimed.length,1);
 await pos.inboxAction(f.socket,{action:'draftQuote',id:claimed[0].id,orderId:stubId,revision:0,value:6000},false,'qa');
 // No debe quedar ninguna atención humana huérfana apuntando al stub eliminado
 const dbAfterQuote=f.read();
 assert.equal(dbAfterQuote.whatsappDrafts[stubId],undefined);
 assert.equal(Object.values(dbAfterQuote.humanChats||{}).some(h=>h.order===stubId),false,'humanChats quedó huérfano');
 assert.equal(pos.inboxList(false).length,0);
 // El "sí" del cliente debe llegar al runtime y registrar el pedido #0001
 await f.say(pos,'sí');
 const o=f.read().orders['0001'];
 assert.ok(o,'El pedido debía registrarse tras el sí del cliente');
 assert.equal(o.deliveryFee,6000);
});

// ── P0-4 (GAP 6 / GAP 20): domicilio compartido RT<->POS y exclusión de settleShared ──────────────────────────────
test('P0-4 (GAP 6): al despachar el ancla por app/pump, el segundo pedido se actualiza en orders.json con deliveryFee y joinedWith null',async t=>{
 const quote=async()=>({fee:7000,km:2.5,provider:'qa',surcharge:0});
 process.env.POS_GEOAPIFY_API_KEY='qa';t.after(()=>{delete process.env.POS_GEOAPIFY_API_KEY;});
 const f=fixture(t,{quote});
 fs.writeFileSync(path.join(f.root,'orders.json'),JSON.stringify({enabled:false,next:1,orders:{},active:{},seen:[],deliveryMode:'auto'}),{mode:0o600});
 const m=scripted({
  'quiero un arroz personal a domicilio, efectivo, Mateo 3107996853, CRA 4 #12-01':[['save_info',{items:[{i:0,q:1}],delivery:'delivery',payment:'cash',name:'Mateo',phone:'3107996853',address:'CRA 4 #12-01',quotes:{items:'un arroz personal'}}]],
  'sí':[['answer_proposal',{decision:'accept'}]],
  'agrega otro arroz personal':[['start_new_order',{items:[{i:0,q:1}],quotes:{items:'otro arroz personal'}}]]
 });
 const pos=f.make({intelligence:m.intelligence});
 await pos.appAction(f.socket,{action:'enabled',value:true},false,'qa');
 await f.say(pos,'quiero un arroz personal a domicilio, efectivo, Mateo 3107996853, CRA 4 #12-01');
 await f.where(pos);
 await f.say(pos,'sí');
 await f.say(pos,'agrega otro arroz personal');
 await f.say(pos,'sí');
 await f.say(pos,'sí');
 let o2=f.read().orders['0002'];
 assert.ok(o2,'Debe existir pedido #0002');
 assert.equal(o2.joinedWith,'0001');
 assert.equal(o2.deliveryFee,0);
 // Despachar ancla #0001 y ejecutar tick/pump
 const o1=f.read().orders['0001'];
 await pos.appAction(f.socket,{action:'state',id:'0001',expected:'preparing',revision:o1.stateRevision||0,value:'dispatched'},false,'qa');
 await pos.tick(f.socket);
 o2=f.read().orders['0002'];
 assert.equal(o2.joinedWith,null,'#0002 debía dejar de estar unido a #0001 en orders.json');
 assert.equal(o2.deliveryFee,7000,'#0002 debía tener deliveryFee 7000 en orders.json');
 const st=JSON.parse(fs.readFileSync(path.join(f.root,'runtime-state.json'),'utf8'));
 assert.equal(st.orders['0002'].joinedWith,null);
 assert.equal(st.orders['0002'].deliveryFee,7000);
});

test('P0-4 (GAP 20): settleShared no muta pedidos runtime por transferencia; runtime y orders.json quedan sincronizados',async t=>{
 const quote=async()=>({fee:7000,km:2.5,provider:'qa',surcharge:0});
 process.env.POS_GEOAPIFY_API_KEY='qa';t.after(()=>{delete process.env.POS_GEOAPIFY_API_KEY;});
 const prevGrace=process.env.TARS_SHARED_GRACE_MS;
 process.env.TARS_SHARED_GRACE_MS='0';
 t.after(()=>{if(prevGrace===undefined)delete process.env.TARS_SHARED_GRACE_MS;else process.env.TARS_SHARED_GRACE_MS=prevGrace;});
 const f=fixture(t,{quote});
 fs.writeFileSync(path.join(f.root,'orders.json'),JSON.stringify({enabled:false,next:1,orders:{},active:{},seen:[],deliveryMode:'auto'}),{mode:0o600});
 const m=scripted({
  'quiero un arroz personal a domicilio, transferencia, Mateo 3107996853, CRA 4 #12-01':[['save_info',{items:[{i:0,q:1}],delivery:'delivery',payment:'transfer',name:'Mateo',phone:'3107996853',address:'CRA 4 #12-01',quotes:{items:'un arroz personal'}}]],
  'sí':[['answer_proposal',{decision:'accept'}]],
  'agrega otro arroz personal':[['start_new_order',{items:[{i:0,q:1}],quotes:{items:'otro arroz personal'}}]]
 });
 const pos=f.make({intelligence:m.intelligence});
 await pos.appAction(f.socket,{action:'enabled',value:true},false,'qa');
 await f.say(pos,'quiero un arroz personal a domicilio, transferencia, Mateo 3107996853, CRA 4 #12-01');
 await f.where(pos);
 await f.say(pos,'sí');
 await f.photo(pos);
 await pos.appAction(f.socket,{action:'proof',id:'0001',expected:'verify_transfer',value:'approve'},false,'qa');
 await f.say(pos,'agrega otro arroz personal');
 await f.say(pos,'sí');
 await f.say(pos,'sí');
 await f.photo(pos);
 await pos.appAction(f.socket,{action:'proof',id:'0002',expected:'verify_transfer',value:'approve'},false,'qa');
 const o1=f.read().orders['0001'];
 await pos.appAction(f.socket,{action:'state',id:'0001',expected:'preparing',revision:o1.stateRevision||0,value:'dispatched'},false,'qa');
 await pos.tick(f.socket);
 const o2=f.read().orders['0002'];
 const st=JSON.parse(fs.readFileSync(path.join(f.root,'runtime-state.json'),'utf8'));
 assert.equal(o2.joinedWith,null);
 assert.equal(o2.deliveryFee,7000);
 assert.equal(o2.extraCash,7000);
 assert.equal(o2.payment,st.orders['0002'].payment,'orders.json y runtime-state.json deben coincidir en payment');
 assert.equal(o2.transferAmount,st.orders['0002'].transferAmount,'orders.json y runtime-state.json deben coincidir en transferAmount');
 assert.equal(o2.extraCash,st.orders['0002'].extraCash);
 const notices=f.allTo(customer).filter(x=>/salió a reparto sin el pedido #0002/i.test(x));
 assert.equal(notices.length,1,'Debe haber un solo aviso al cliente por el cobro de domicilio separado');
});

// ── P0-5 (GAP 15): arranque de sweep()/repairLegacy() tras reinicio y atomicidad db.next ──────────────────────────
test('P0-5 (GAP 15): tras reinicio con borrador abierto (>5 min) y 0 pedidos registrados, tick/pump envía recordatorio',async t=>{
 const {f,pos}=await start(t,{
  'quiero un arroz personal':[['save_info',{items:[{i:0,q:1}],quotes:{items:'un arroz personal'}}]]
 });
 await f.say(pos,'quiero un arroz personal');
 assert.equal(Object.keys(f.read().orders||{}).length,0);
 // Envejecer el borrador > 6 minutos y simular reinicio completo del POS (nueva instancia createPOS)
 const rtPath=path.join(f.root,'runtime-state.json');
 const st=JSON.parse(fs.readFileSync(rtPath,'utf8'));
 st.chats[customer].lastAt=Date.now()-6*60*1000;
 fs.writeFileSync(rtPath,JSON.stringify(st),{mode:0o600});
 const before=f.allTo(customer).length;
 const pos2=f.make({intelligence:scripted({}).intelligence});
 await pos2.tick(f.socket);
 const after=JSON.parse(fs.readFileSync(rtPath,'utf8'));
 assert.equal(after.chats[customer].draft.reminded,true,'El recordatorio debía enviarse tras reiniciar aunque no haya pedidos en orders.json');
 assert.equal(f.allTo(customer).length,before+1);
});

test('P0-5 (GAP 15): newOrderId evita colisiones si orders.json quedó atrás respecto a runtime-state.json y persiste db.next',async t=>{
 const {f,pos}=await start(t,{
  'quiero un arroz personal para recoger, efectivo, Mateo 3107996853':[['save_info',{items:[{i:0,q:1}],delivery:'pickup',payment:'cash',name:'Mateo',phone:'3107996853',quotes:{items:'un arroz personal'}}]],
  'sí':[['answer_proposal',{decision:'accept'}]]
 });
 await f.say(pos,'quiero un arroz personal para recoger, efectivo, Mateo 3107996853');
 await f.say(pos,'sí');
 // Simular que orders.json perdió el último pedido y db.next volvió atrás (corte antes de save)
 const db=f.read();
 delete db.orders['0001'];
 db.next=1;
 f.write(db);
 const pos2=f.make({intelligence:scripted({
  'quiero un arroz mediano para recoger, efectivo, Mateo 3107996853':[['save_info',{items:[{i:1,q:1}],delivery:'pickup',payment:'cash',name:'Mateo',phone:'3107996853',quotes:{items:'un arroz mediano'}}]],
  'sí':[['answer_proposal',{decision:'accept'}]]
 }).intelligence});
 await pos2.appAction(f.socket,{action:'enabled',value:true},false,'qa');
 await f.say(pos2,'quiero un arroz mediano para recoger, efectivo, Mateo 3107996853');
 await f.say(pos2,'sí');
 const dbAfter=f.read();
 assert.ok(dbAfter.orders['0002'],'Debía asignar #0002 sin colisionar con #0001 presente en runtime-state.json');
 assert.equal(dbAfter.next,3,'db.next debía quedar persistido en 3');
});

// ── P0-6 (GAP 8): sincronía !poshumano / !posretomar / finishHuman <-> runtime-state.json ─────────────────────────
test('P0-6 (GAP 8): !poshumano marca mode=human de inmediato (evita sweep) y !posretomar devuelve mode=bot',async t=>{
 const {f,pos}=await start(t,{
  'quiero un arroz personal para recoger, efectivo, Mateo 3107996853':[['save_info',{items:[{i:0,q:1}],delivery:'pickup',payment:'cash',name:'Mateo',phone:'3107996853',quotes:{items:'un arroz personal'}}]],
  'sí':[['answer_proposal',{decision:'accept'}]],
  'quiero un arroz mediano':[['save_info',{items:[{i:1,q:1}],quotes:{items:'un arroz mediano'}}]]
 });
 await f.say(pos,'quiero un arroz personal para recoger, efectivo, Mateo 3107996853');
 await f.say(pos,'sí');
 await f.say(pos,'quiero un arroz mediano');
 const rtPath=path.join(f.root,'runtime-state.json');
 // El encargado activa atención humana con !poshumano
 await f.ownerSay(pos,'!poshumano 0001');
 let st=JSON.parse(fs.readFileSync(rtPath,'utf8'));
 assert.equal(st.chats[customer].mode,'human','!poshumano debía marcar mode=human en runtime-state.json');
 assert.equal(st.chats[customer].posHuman,true);
 // Envejecer el borrador > 6 min y ejecutar tick: NO debe enviar recordatorio mientras atiende humano
 st.chats[customer].lastAt=Date.now()-6*60*1000;
 fs.writeFileSync(rtPath,JSON.stringify(st),{mode:0o600});
 const before=f.allTo(customer).length;
 await pos.tick(f.socket);
 assert.equal(f.allTo(customer).length,before,'sweep() no debía enviar recordatorio durante atención humana');
 // El encargado devuelve el control con !posretomar
 await f.ownerSay(pos,'!posretomar 0001');
 st=JSON.parse(fs.readFileSync(rtPath,'utf8'));
 assert.equal(st.chats[customer].mode,'bot','!posretomar debía devolver mode=bot de inmediato en runtime-state.json');
 assert.equal(st.chats[customer].posHuman,false);
});

// ── P0-7 (GAP 17 / Paridad iOS): verificación estática de acciones proof y quote en OrderDetail ───────────────────
test('P0-7 (GAP 17): iOS OrderDetail expone approve/reject de verify_transfer y quote (solo chequeo estático)',()=>{
 const swift=fs.readFileSync(path.join(__dirname,'../../ios/Sources/TARSApp.swift'),'utf8');
 const start=swift.indexOf('struct OrderDetail:View');
 const end=swift.indexOf('struct ConfirmAction:View');
 assert.ok(start>0&&end>start,'Debe existir OrderDetail');
 const body=swift.slice(start,end);
 assert.match(body,/order\.str\("stage"\)=="verify_transfer"/);
 assert.match(body,/"action":"proof".*"value":"approve"/);
 assert.match(body,/"action":"proof".*"value":"reject"/);
 assert.match(body,/order\.str\("stage"\)=="quote"/);
 assert.match(body,/"action":"quote".*"expected":"quote"/);
});

// ─────────────────────────────────────────────────────────────────────────────
// P0-8 (GAP 23): redactPersonalData en intelligence.runtimeDecide()
// ─────────────────────────────────────────────────────────────────────────────
function intelFixture(t,{redactPersonalData=true,fetcher}){
 const {createIntelligence}=require('../commercial/intelligence');
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'tars-p0-intel-'));
 t.after(()=>{fs.rmSync(home,{recursive:true,force:true});});
 const cfgDir=path.join(home,'.tars-intelligence');
 fs.mkdirSync(cfgDir,{recursive:true,mode:0o700});
 fs.writeFileSync(path.join(cfgDir,'config.json'),JSON.stringify({
  enabled:true,
  freePlanConfirmed:true,
  account:'0123456789abcdef0123456789abcdef',
  token:'tok_test_0123456789abcdef',
  autonomous:true,
  redactPersonalData
 }),{mode:0o600});
 return {home,intel:createIntelligence({home,fetcher})};
}

test('P0-8: runtimeDecide redacta PII en message, history, state y results cuando redactPersonalData=true',async t=>{
 const captured=[];
 const {intel}=intelFixture(t,{
  redactPersonalData:true,
  fetcher:async(_url,opts)=>{
   const body=JSON.parse(opts.body);
   captured.push(JSON.parse(body.messages[1].content));
   return {
    ok:true,
    json:async()=>({
     choices:[{message:{content:JSON.stringify({tool:'save_info',args:{items:[{i:0,q:2}],name:'[nombre_1]',phone:'[telefono_2]',address:'[direccion_3]'}})}}],
     usage:{prompt_tokens:10,completion_tokens:10}
    })
   };
  }
 });
 const view={
  message:{text:'Mateo Perez 3107996853 Calle 10 #20-30',media:'text'},
  history:[
   {role:'user',text:'Soy Mateo Perez, mi correo es mateo@example.com'},
   {role:'assistant',text:'Anotado teléfono 3107996853 y dirección Calle 10 #20-30'}
  ],
  state:{
   draft:{name:'Mateo Perez',phone:'3107996853',address:'Calle 10 #20-30',observations:'Llamar al 3107996853 antes de llegar'},
   pending:{kind:'confirm',question:'Nombre: Mateo Perez\nTeléfono: 3107996853\nEntrega: A domicilio (Calle 10 #20-30)'}
  },
  results:[{tool:'order_status',result:{say:'Pedido de Mateo Perez al 3107996853 en Calle 10 #20-30'}}]
 };
 const plan=await intel.runtimeDecide(view,{scope:'573107996853@s.whatsapp.net',system:'SYS'});
 assert.equal(captured.length,1);
 const sent=JSON.stringify(captured[0]);
 assert.doesNotMatch(sent,/Mateo Perez/,'No debe enviar el nombre real al modelo');
 assert.doesNotMatch(sent,/3107996853/,'No debe enviar el teléfono real al modelo');
 assert.doesNotMatch(sent,/Calle 10 #20-30/,'No debe enviar la dirección real al modelo');
 assert.doesNotMatch(sent,/mateo@example\.com/,'No debe enviar el correo real al modelo');
 assert.equal(captured[0].state.draft.name,undefined);
 assert.equal(captured[0].state.draft.phone,undefined);
 assert.equal(captured[0].state.draft.address,undefined);
 // Restauración local para no romper grounded/save_info
 assert.equal(plan.tool,'save_info');
 assert.equal(plan.args.name,'Mateo Perez');
 assert.equal(plan.args.phone,'3107996853');
 assert.equal(plan.args.address,'Calle 10 #20-30');
});

test('P0-8: reintento por JSON inválido en runtimeDecide mantiene PII redactada y restaura respuesta',async t=>{
 const captured=[];
 let call=0;
 const {intel}=intelFixture(t,{
  redactPersonalData:true,
  fetcher:async(_url,opts)=>{
   call++;
   const body=JSON.parse(opts.body);
   captured.push(JSON.parse(body.messages[1].content));
   const content=call===1?'no es json valido':JSON.stringify({tool:'reply',args:{text:'Listo, recibimos tus datos.'}});
   return {
    ok:true,
    json:async()=>({choices:[{message:{content}}],usage:{prompt_tokens:5,completion_tokens:5}})
   };
  }
 });
 const view={
  message:{text:'Nombre: Laura Gomez\nTeléfono: 3001234567\nDirección: Carrera 15 #80-12',media:'text'},
  history:[],
  state:{draft:null},
  results:[]
 };
 const plan=await intel.runtimeDecide(view,{scope:'573001234567@s.whatsapp.net',system:'SYS'});
 assert.equal(captured.length,2);
 for(const c of captured){
  const s=JSON.stringify(c);
  assert.doesNotMatch(s,/Laura Gomez/);
  assert.doesNotMatch(s,/3001234567/);
  assert.doesNotMatch(s,/Carrera 15 #80-12/);
 }
 assert.equal(plan.tool,'reply');
});

test('P0-8: flujo completo con redactPersonalData=true pasa grounded en save_info y no filtra PII al modelo',async t=>{
 const {createRuntime}=require('../commercial/rt-runtime');
 const {createStore}=require('../commercial/rt-store');
 const {createPosDomain}=require('../commercial/rt-domain-pos');
 const AG=require('../commercial/rt-agent');
 const captured=[];
 const {home,intel}=intelFixture(t,{
  redactPersonalData:true,
  fetcher:async(_url,opts)=>{
   const body=JSON.parse(opts.body);
   const view=JSON.parse(body.messages[1].content);
   captured.push(view);
   let out;
   if(view.results&&view.results.length){
    out={tool:'reply',args:{text:'¡Gracias! Ya guardé tus datos.'}};
   }else{
    const txt=String(view.message.text||'');
    const name=(txt.match(/\[nombre_\d+\]/)||[])[0];
    const phone=(txt.match(/\[telefono_\d+\]/)||[])[0];
    const address=(txt.match(/\[direccion_\d+\]/)||[])[0];
    out={tool:'save_info',args:{items:[{i:0,q:1}],quotes:{items:'1 arroz personal'},name,phone,address}};
   }
   return {ok:true,json:async()=>({choices:[{message:{content:JSON.stringify(out)}}],usage:{prompt_tokens:5,completion_tokens:5}})};
  }
 });
 const store=createStore({file:path.join(home,'runtime-state.json')});
 const domain=createPosDomain({catalog:[{id:0,name:'Arroz personal',price:18000}],business:'Restaurante Prueba',quote:()=>({fee:5000}),open:()=>true,auto:()=>true,queue:()=>[],profile:()=>({name:'Restaurante Prueba'})});
 const agent={name:'pos-intelligence',async decide(view){
  const payload={message:{text:view.message.text,media:view.message.media},history:(view.history||[]).slice(-8).map(h=>({role:h.role,text:String(h.text).slice(0,300)})),state:view.state,tools:AG.compactTools(view.tools),results:AG.compactResults(view.results)};
  const plan=await intel.runtimeDecide(payload,{scope:'573107996853@s.whatsapp.net',system:AG.SYSTEM});
  if(!plan)throw new Error('http_unavailable');
  return plan;
 }};
 const sent=[];
 const rt=createRuntime({agent,domain,store,transport:{send:async(j,t)=>sent.push(t)},config:{agentHedgeMs:0,agentRetries:0,agentTimeoutMs:5000}});
 await rt.handle({chatId:'573107996853@s.whatsapp.net',text:'Quiero 1 arroz personal.\nMateo Perez 3107996853 Calle 10 #20-30',id:'m1'});
 assert.ok(captured.length>=1);
 for(const c of captured){
  const s=JSON.stringify(c);
  assert.doesNotMatch(s,/Mateo Perez/);
  assert.doesNotMatch(s,/3107996853/);
  assert.doesNotMatch(s,/Calle 10 #20-30/);
 }
 const d=store.chat('573107996853@s.whatsapp.net').draft;
 assert.ok(d,'Debe crear el borrador');
 assert.equal(d.name,'Mateo Perez');
 assert.equal(d.phone,'3107996853');
 assert.equal(d.address,'Calle 10 #20-30');
});

