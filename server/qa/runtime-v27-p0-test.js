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
