'use strict';

const assert = require('node:assert/strict');
const {test} = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {randomUUID,createHash} = require('node:crypto');
const {once} = require('node:events');
const {performance,monitorEventLoopDelay} = require('node:perf_hooks');
const {createPOS} = require('../commercial/commercial');
const {start} = require('../commercial/app-api');
const access = require('../commercial/access');
const {inspect,restore} = require('../commercial/recovery-store');

const customer = '10000000001@lid';
const other = '10000000002@lid';
const owner = '10000000003@s.whatsapp.net';
const administrator = '10000000004@s.whatsapp.net';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'tars-commercial-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const file=path.join(root,'orders.json');
  const messages=[];
  let prints=0;
  const socket={user:{id:owner},async sendMessage(jid,{text,image,mimetype}) {
    messages.push(image?{jid,image,mimetype}:{jid,text});
    return {key:{id:randomUUID()}};
  }};
  const options={dir:root,print:async()=>{prints++;},quote:async()=>null};
  const read=()=>JSON.parse(fs.readFileSync(file,'utf8'));
  const write=db=>fs.writeFileSync(file,JSON.stringify(db),{mode:0o600});
  const make=(overrides={})=>createPOS({agentOnly:false,...options,...overrides});
  const get=id=>read().orders[id]||read().whatsappDrafts?.[id];
  const customerMessage=(pos,jid,text,id=randomUUID())=>pos.handle({
    key:{remoteJid:jid,fromMe:false,id},message:{conversation:text},messageTimestamp:Math.floor(Date.now()/1000)
  },socket,text);
  return {root,file,read,write,make,get,socket,messages,prints:()=>prints,customerMessage};
}

async function pickup(f,pos,jid=customer) {
  for(const message of ['recoger','Pedido: una personal\nNombre: Cliente QA\nTeléfono: 3000000001\nPago: efectivo','sí']) {
    await f.customerMessage(pos,jid,message);
  }
}

async function api(t,f,getSocket,overrides={}) {
  const pos=f.make(overrides),token=access.issue(f.root,'principal');
  const server=start({commercial:pos,getSocket,root:f.root,port:0});
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  await once(server,'listening');
  const origin='127.0.0.1:'+server.address().port;
  function req(route,body,mode='real',key=token,headers={}) {
    return fetch('http://'+origin+'/api/'+route+(mode?'?mode='+mode:''),{
      method:body===undefined?'GET':'POST',
      headers:{Authorization:'Bearer '+key,'Content-Type':'application/json',...headers},
      body:body===undefined?undefined:JSON.stringify(body)
    });
  }
  return {pos,token,req,origin};
}

test('WhatsApp real simulado → Pedidos e Inbox → outbox y reconexión',async t=>{
  const f=fixture(t);
  let current;
  const {pos,req}=await api(t,f,()=>current);
  assert.equal((await req('action',{action:'enabled',value:true})).status,200);
  await pickup(f,pos);
  assert.equal(f.prints(),1);
  const dashboard=await req('dashboard');
  const snapshot=await dashboard.json();
  assert.equal(snapshot.salesCount,1);
  assert.equal(snapshot.sales,22000);
  assert.equal(snapshot.report.units[0],1);
  assert.equal((await req('dashboard',undefined,'real',undefined,{'If-None-Match':dashboard.headers.get('etag')})).status,304);
  const order=snapshot.orders[0];
  assert.equal(order.stage,'confirmed');
  await f.customerMessage(pos,customer,'quiero hablar con un humano');
  const [inbox]=(await (await req('inbox')).json()).conversations;
  assert.equal(inbox.assigned,'customer');
  assert.match(inbox.messages.at(-1).text,/hablar con un humano/);
  assert.equal(inbox.activeOrder.id,order.id);
  const fromInbox={action:'orderState',id:inbox.id,orderId:order.id,expected:'preparing',revision:0,next:'dispatched'};
  const fromOrders={action:'state',id:order.id,expected:'preparing',revision:0,value:'dispatched'};
  const wrong={...fromInbox,orderId:'999999'};
  assert.equal((await req('inbox',wrong)).status,409);
  assert.equal((await req('inbox',fromInbox,'test')).status,409);
  assert.equal((await req('action',{...fromOrders,value:'delivered'})).status,409);
  const before=f.messages.length;
  const updates=await Promise.all([req('inbox',fromInbox),req('action',fromOrders)]);
  assert.deepEqual(updates.map(r=>r.status),[200,200]);
  assert.equal(f.messages.length,before);
  assert.equal(Object.values(f.read().orderNotices).length,1);
  assert.equal(f.read().orders[order.id].appHistory.length,1);
  const restarted=f.make();
  current=f.socket;
  await Promise.all(Array.from({length:8},()=>restarted.tick(f.socket,()=>current)));
  const notices=f.messages.slice(before);
  assert.equal(notices.length,1);
  assert.equal(notices[0].jid,customer);
  assert.match(notices[0].text,/listo para recoger/);
  const [updated]=restarted.inboxList(false);
  assert.equal(updated.assigned,'customer');
  assert.equal(updated.activeOrder.fulfillment,'dispatched');
  assert.equal(updated.messages.filter(m=>m.text===notices[0].text).length,1);
  assert.equal(restarted.appPage({test:false,online:true}).salesCount,1);
  assert.equal(restarted.inboxList(true).length,0);
  await f.make().tick(f.socket);
  assert.equal(f.messages.length,before+1);
});

test('Domicilio comercial, respuesta de Inbox y regreso al bot',async t=>{
  const f=fixture(t);
  const {pos,req}=await api(t,f,()=>f.socket);
  const command=body=>req('action',body);
  await command({action:'enabled',value:true});
  for(const message of ['domicilio','Pedido: dos personales\nNombre: Cliente QA\nTeléfono: 3000000001\nDirección: Barrio de prueba casa 15\nPago: efectivo',
     'sin ubicacion'])await f.customerMessage(pos,customer,message);
  const [pending]=pos.inboxList(false);
  assert.equal(pending.draftOrder.stage,'quote');
  assert.equal((await req('inbox',{action:'draftQuote',id:pending.id,orderId:pending.draftOrder.id,revision:pending.draftOrder.stateRevision,value:6000})).status,200);
  for(const message of ['sí','exacto','sí'])await f.customerMessage(pos,customer,message);
  const [order]=(await (await req('dashboard')).json()).orders;
  await f.customerMessage(pos,customer,'atención humana');
  const [chat]=pos.inboxList(false);
  assert.equal(chat.activeOrder.total,50000);
  assert.equal(chat.activeOrder.delivery,'delivery');
  const revision=chat.activeOrder.stateRevision;
  assert.equal((await req('inbox',{action:'orderState',id:chat.id,orderId:order.id,expected:'preparing',
    next:'dispatched',revision})).status,200);
  await pos.tick(f.socket);
  assert.equal(f.messages.filter(m=>m.jid===customer&&m.text.includes('en camino')).length,1);
  const reply={action:'reply',id:chat.id,text:'Confirmación de prueba',requestId:randomUUID()};
  assert.equal((await req('inbox',reply)).status,200);
  assert.equal((await req('inbox',reply)).status,200);
  assert.equal((await req('inbox',{...reply,text:'Otra respuesta'})).status,409);
  assert.equal(f.messages.filter(m=>m.text===reply.text).length,1);
  const beforeClose=f.messages.length;
  const savedOrder=f.read().orders[order.id];
  assert.equal((await req('inbox',{action:'close',id:chat.id})).status,200);
  assert.equal(pos.inboxList(false).length,0);
  assert.equal(f.messages.slice(beforeClose).filter(m=>m.jid===customer).length,0);
  assert.deepEqual(f.read().orders[order.id],savedOrder);
  await f.customerMessage(pos,customer,'cómo va mi pedido');
  assert.match(f.messages.at(-1).text,/despachado/i);
  const afterHandoff=f.read();
  for(const message of ['Okey gracias','Okay gracias','Ok gracias','Perfecto','Entendido','Hola','Gracias por la información','¿Me confirmas?']){
    const before=f.messages.length;
    await f.customerMessage(pos,customer,message);
    assert.equal(f.read().next,afterHandoff.next,message);
    assert.deepEqual(f.read().orders,afterHandoff.orders,message);
    assert.deepEqual(f.read().active,afterHandoff.active,message);
    assert.ok(f.messages.slice(before).every(m=>!m.text.includes('Nuestro menú')),message);
  }
  const report=(await (await req('dashboard')).json()).report;
  assert.equal(report.salesCount,1);
  assert.equal(report.cashSales,50000);
  assert.equal(report.units[0],2);
});

test('Ambigüedad, contactos ajenos, pedidos de caja y recuperación incierta',async t=>{
  const f=fixture(t);
  const now=Date.now();
  const order=(id,chat,extra={})=>({id,chat,test:false,delivery:'delivery',fulfillment:'preparing',
    stage:'confirmed',items:[{i:0,q:1}],payment:'cash',confirmedAt:now,createdAt:now,...extra});
  f.write({enabled:true,next:8,orders:{
    '0001':order('0001',customer),'0002':order('0002',customer),'0003':order('0003',other),
    '0004':order('0004',customer,{source:'pos',delivery:'pickup'}),
    '0005':order('0005','10000000005@g.us'),
    '0006':order('0006',other,{source:'pos',whatsappRecipient:{jid:other,verified:true,consent:false}}),
    '0007':order('0007',other,{source:'pos',whatsappRecipient:{jid:other,verified:true,consent:true}})
  },active:{},seen:[],humanChats:{[customer]:{order:'0001',token:'same',by:'app:another',at:now}}});
  const pos=f.make();
  assert.equal(pos.inboxList(false)[0].multipleOrders,true);
  assert.equal(pos.inboxList(false)[0].activeOrder,null);
  await assert.rejects(pos.inboxAction(f.socket,{action:'claim',id:'same'},false,'admin'),/otro encargado/);
  await assert.rejects(pos.inboxAction(f.socket,{action:'orderState',id:'same',orderId:'0003',expected:'preparing',revision:0,next:'dispatched'},false,'admin'),/pedido exacto/);
  const move=(id,value)=>pos.appAction(undefined,{action:'state',id,expected:'preparing',revision:0,value},false,'admin');
  assert.match(await move('0002','cancelled'),/confirmado/);
  const [unique]=pos.inboxList(false);
  assert.equal(unique.activeOrder.id,'0001');
  await pos.inboxAction(undefined,{action:'orderState',id:'same',orderId:'0001',expected:'preparing',revision:0,next:'dispatched'},false,'admin');
  assert.equal(pos.inboxList(false)[0].assigned,'app:another');
  for(const id of ['0004','0005','0006','0007']) await move(id,'dispatched');
  const db=f.read();
  assert.deepEqual(Object.values(db.orderNotices).map(n=>n.orderId),['0002','0001','0007']);
  Object.values(db.orderNotices)[0].status='sending';
  f.write(db);
  const restarted=f.make();
  const failure={...f.socket,async sendMessage(){throw Error('simulated lost provider response');}};
  await restarted.tick(failure);
  await f.make().tick(f.socket);
  assert.equal(f.messages.length,0);
  assert.deepEqual(Object.values(f.read().orderNotices).map(n=>n.status),['uncertain','uncertain','uncertain']);
  assert.equal(inspect(f.file).primary.valid,true);
  fs.writeFileSync(f.file,'{');
  assert.throws(()=>f.make(),/Base principal no disponible/);
  assert.equal(restore(f.file).primary.valid,true);
});

test('HTTP y WebSocket autenticados, revocación, TEST y panel de alerta',async t=>{
  const {WebSocket}=require('ws');
  const f=fixture(t);
  const {req,origin,token,pos}=await api(t,f,()=>f.socket);
  assert.equal((await req('dashboard',undefined,null)).status,400);
  assert.equal((await req('action',{action:'create'},'real','invalid')).status,401);
  const accessPath=path.join(f.root,'.tars-app-admins.json');
  const accessData=JSON.parse(fs.readFileSync(accessPath));
  const disabled='a'.repeat(64);
  accessData.disabled={role:'disabled',digest:createHash('sha256').update(disabled).digest('hex')};
  fs.writeFileSync(accessPath,JSON.stringify(accessData),{mode:0o600});
  assert.equal((await req('inbox',undefined,'real',disabled)).status,403);
  assert.equal((await req('action',{action:'enabled',value:true},'test')).status,409);
  assert.equal((await req('emergency-alert',{enabled:true,waitSeconds:60},'test')).status,400);
  assert.equal((await req('emergency-alert',{enabled:true,waitSeconds:60})).status,409);
  const ws=new WebSocket('ws://'+origin+'/api/inbox/ws?mode=real',{headers:{Authorization:'Bearer '+token}});
  t.after(()=>ws.terminate());
  const [first]=await once(ws,'message');
  assert.deepEqual(JSON.parse(first),{conversations:[],online:true});
  for(let attempt=0;attempt<20&&!pos.emergencyStatus().inboxConnected;attempt++) {
    await new Promise(resolve=>setTimeout(resolve,10));
  }
  assert.equal(pos.emergencyStatus().inboxConnected,true);
  access.revoke(f.root,'principal');
  assert.equal(pos.emergencyStatus().inboxConnected,false);
  assert.equal((await req('inbox')).status,401);
  await once(ws,'close');
});

test('Emergencia se reserva una vez, ignora TEST y respeta el contacto autenticado',async t=>{
  const f=fixture(t),now=Date.now();
  const previous=process.env.TARS_INBOX_ALERT_JID;
  process.env.TARS_INBOX_ALERT_JID=administrator;
  t.after(()=>{
    if(previous===undefined)delete process.env.TARS_INBOX_ALERT_JID;
    else process.env.TARS_INBOX_ALERT_JID=previous;
  });
  const orders={},humanChats={};
  for(const [i,chat] of [customer,other,administrator,owner].entries()){
    const id=String(i+1).padStart(4,'0');
    orders[id]={id,chat,test:i===1,stage:'items',items:[]};
    humanChats[chat]={order:id,token:id,by:'customer',customerRequested:true,createdAt:now-70000,at:now-70000};
  }
  f.write({enabled:true,next:5,orders,active:{},seen:[],humanChats});
  const pos=f.make();
  assert.equal(pos.emergencyStatus().enabled,false);
  await pos.updateEmergency({enabled:true,waitSeconds:60});
  let authorized=true;
  pos.inboxContact(false,'admin',()=>authorized);
  await pos.tick(f.socket);
  assert.equal(f.messages.length,0);
  authorized=false;
  pos.inboxContact(true,'test',()=>true);
  await Promise.all(Array.from({length:8},()=>pos.tick(f.socket)));
  assert.equal(f.messages.length,1);
  assert.equal(f.messages[0].jid,administrator);
  assert.doesNotMatch(f.messages[0].text,/#|Cliente/);
  await f.make().tick(f.socket);
  assert.equal(f.messages.length,1);
});

test('La atención pendiente espera alertas configuradas después de diez minutos',async t=>{
  const f=fixture(t);
  const now=Date.now(),previous=process.env.TARS_INBOX_ALERT_JID;
  process.env.TARS_INBOX_ALERT_JID=administrator;
  t.after(()=>{
    if(previous===undefined)delete process.env.TARS_INBOX_ALERT_JID;
    else process.env.TARS_INBOX_ALERT_JID=previous;
  });
  f.write({enabled:true,next:2,orders:{'0001':{id:'0001',test:false,chat:customer,stage:'items',items:[]}},
    active:{},seen:[],humanChats:{[customer]:{order:'0001',token:'pending',by:'customer',
      customerRequested:true,createdAt:now-650000,at:now-650000}}});
  const pos=f.make();
  await pos.updateEmergency({enabled:true,waitSeconds:700});
  await pos.tick(f.socket);
  assert.equal(pos.inboxList(false).length,1);
  assert.equal(f.messages.length,0);
});

test('Estrés HTTP aislado: 25, 50 y 100 ventas simuladas; 8 clientes concurrentes',async t=>{
  const f=fixture(t);
  const {req}=await api(t,f,()=>null);
  const delays=monitorEventLoopDelay({resolution:10});
  delays.enable();
  let total=0;
  for(const operations of [25,50,100]){
    delays.reset();
    const cpu=process.cpuUsage(), latency=[];
    let next=0;
    await Promise.all(Array.from({length:8},async()=>{
      while(next++<operations){
        const a={action:'create',requestId:randomUUID(),items:[{i:0,q:1}],payment:'cash',cash:22000};
        const begin=performance.now();
        const response=await req('action',a,'test');
        assert.equal(response.status,200);
        await response.json();
        latency.push(performance.now()-begin);
        assert.equal((await req('action',a,'test')).status,200);
      }
    }));
    total+=operations;
    latency.sort((a,b)=>a-b);
    const pct=p=>Number(latency[Math.ceil(latency.length*p)-1].toFixed(2));
    const usage=process.cpuUsage(cpu);
    console.log(JSON.stringify({operations,concurrency:8,p50Ms:pct(.5),p95Ms:pct(.95),p99Ms:pct(.99),
      cpuMs:(usage.user+usage.system)/1000,rssMiB:Math.round(process.memoryUsage().rss/1048576),
      maxEventLoopMs:Number((delays.max/1e6).toFixed(2)),errors:0}));
    assert.equal((await (await req('dashboard',undefined,'test')).json()).salesCount,total);
    assert.equal((await (await req('dashboard')).json()).salesCount,0);
  }
  delays.disable();
  const reportRoute='dashboard?mode=test&view=day&filter=all&limit=25';
  const firstResponse=await req(reportRoute,undefined,null);
  assert.equal(firstResponse.status,200);
  const first=await firstResponse.json();
  assert.equal(first.deployment,'commercial');
  assert.equal(first.test,true);
  assert.equal(first.report.sales,total*22000);
  assert.equal(first.report.salesCount,total);
  assert.deepEqual(first.report.units,[total,0,0]);
  assert.equal(first.nextOffset,25);
  const second=await (await req(reportRoute+'&offset='+first.nextOffset,undefined,null)).json();
  assert.equal(second.nextOffset,50);
  assert.equal(second.report.day,first.report.day);
  assert.equal(new Set([...first.orders,...second.orders].map(o=>o.id)).size,50);
  assert.equal((await req('dashboard?mode=test&view=report',undefined,null)).status,409);
  assert.equal(f.prints(),0);
  assert.equal(Object.keys(f.read().orders).length,total);
  assert.equal(f.messages.length,0);
});

test('Retomar atención con carrito pendiente sin mensajes automáticos',async t=>{
  const f=fixture(t);
  const {pos,req}=await api(t,f,()=>f.socket);
  await req('action',{action:'enabled',value:true});
  await f.customerMessage(pos,customer,'una personal');
  await f.customerMessage(pos,customer,'quiero hablar con un humano');
  const [chat]=pos.inboxList(false);
  const before=f.read(), id=before.active[customer];
  assert.equal(before.whatsappDrafts[id].stage,'choose_delivery');
  assert.equal((await req('inbox',{action:'claim',id:chat.id})).status,200);
  const count=f.messages.length;
  assert.equal((await req('inbox',{action:'close',id:chat.id})).status,200);
  assert.equal(f.messages.slice(count).filter(m=>m.jid===customer).length,0);
  const {messages:beforeMessages,...beforeState}=before.whatsappDrafts[id];
  const {messages:afterMessages,...afterState}=f.get(id);
  assert.deepEqual(afterState,beforeState);
  assert.deepEqual(afterMessages.slice(0,beforeMessages.length),beforeMessages);
  assert.match(afterMessages.at(-1).text,/hablar con un humano/);
  assert.equal(f.read().active[customer],id);
  await f.customerMessage(pos,customer,'recoger');
  assert.equal(f.get(id).stage,'collect_details');
  assert.match(f.messages.at(-1).text,/nombre/i);
});

test('Solo una intención de compra abre un pedido; consultar menú o saludar no crea registros',async t=>{
  const f=fixture(t);
  const {pos,req}=await api(t,f,()=>f.socket);
  await req('action',{action:'enabled',value:true});
  const initial=f.read().next;
  for(const message of ['Hola','Menú','Okey gracias','👍','No entiendo','¿Cuánto cuesta una personal?']){
    await f.customerMessage(pos,customer,message);
    assert.equal(f.read().next,initial,message);
    assert.equal(Object.keys(f.read().orders).length,0,message);
  }
  await f.customerMessage(pos,customer,'Hola, quiero hacer un pedido');
  const id=f.read().active[customer];
  assert.equal(f.get(id).stage,'choose_delivery');
  await f.customerMessage(pos,customer,'una personal');
  assert.equal(f.get(id).stage,'choose_delivery');
  const count=f.read().next;
  const before=f.messages.length;
  await f.customerMessage(pos,customer,'Okey gracias');
  assert.equal(f.read().next,count);
  assert.equal(f.get(id).stage,'choose_delivery');
  assert.ok(f.messages.slice(before).every(m=>!m.text.includes('Nuestro menú')));
  await f.customerMessage(pos,customer,'recoger');
  assert.equal(f.get(id).stage,'collect_details');
  await f.customerMessage(pos,other,'dos personales');
  assert.equal(f.get(f.read().active[other]).stage,'choose_delivery');
});

test('Cliente con pedido activo: identidad LID/teléfono, cortesía, cambio y compra adicional explícita',async t=>{
  const f=fixture(t),phone='573000000099@s.whatsapp.net';
  const {pos,req}=await api(t,f,()=>f.socket);
  await req('action',{action:'enabled',value:true});
  await pickup(f,pos);
  const first=Object.values(f.read().orders)[0];
  const inbound=(jid,text,alternate)=>pos.handle({
    key:{remoteJid:jid,remoteJidAlt:alternate,fromMe:false,id:randomUUID()},
    message:{conversation:text},messageTimestamp:Math.floor(Date.now()/1000)
  },f.socket,text);
  await inbound(customer,'cómo va mi pedido',phone);
  assert.equal(f.read().orders[first.id].whatsappAlias,phone);
  const before=f.read().next;
  for(const message of ['Hola','Okey gracias','Menú','Quiero hacer un pedido','una personal','¿Cómo va mi pedido?']){
    const start=f.messages.length;
    await inbound(phone,message);
    assert.equal(f.read().next,before,message);
    assert.ok(f.messages.slice(start).every(m=>!m.text.includes('Nuestro menú')),message);
  }
  await inbound(phone,'puedo pedir cambiar mi orden');
  const [chat]=pos.inboxList(false);
  assert.equal(chat.order,first.id);
  assert.equal(f.read().orders[first.id].stage,'confirmed');
  assert.deepEqual(f.read().orders[first.id].items,first.items);
  assert.equal(f.read().next,before);
  await req('inbox',{action:'claim',id:chat.id});
  assert.equal((await req('inbox',{action:'close',id:chat.id})).status,200);
  const beforeAdditional=f.messages.length;
  await inbound(phone,'quiero otro arroz');
  assert.ok(f.messages.slice(beforeAdditional).every(m=>!m.text.includes('Nuestro menú')));
  const second=f.read().active[phone];
  assert.ok(second&&second!==first.id);
  assert.equal(f.get(second).additionalTo,first.id);
  await inbound(phone,'una media');
  assert.equal(f.get(second).stage,'choose_delivery');
  assert.equal(f.read().orders[first.id].stage,'confirmed');
  assert.equal(f.read().next,before);
  await f.customerMessage(pos,other,'una personal');
  assert.equal(f.get(f.read().active[other]).stage,'choose_delivery');
});

test('Tras recoger, agradecimientos, despedidas y negativa no abren otra solicitud',async t=>{
 const f=fixture(t),{pos,req}=await api(t,f,()=>f.socket);
 await req('action',{action:'enabled',value:true});await pickup(f,pos);
 const id=Object.values(f.read().orders)[0].id;
 await pos.appAction(f.socket,{action:'state',id,expected:'preparing',revision:0,value:'dispatched'},false,'admin');
 await pos.appAction(f.socket,{action:'state',id,expected:'dispatched',revision:1,value:'delivered'},false,'admin');
 const saved=f.read();
 for(const [message,expected] of [
  ['Gracias hasta luego',/gracias por preferirnos/i],['No nada gracia',/entendido/i],
  ['Okey gracias',/gracias/i],['Gracias estaba delicioso',/gracias por preferirnos/i],['Hola',/disfrutado/i]
 ]){
  const count=f.messages.length;
  await f.customerMessage(pos,customer,message);
  assert.equal(f.messages.length,count+1,message);
  assert.match(f.messages.at(-1).text,expected);
  assert.doesNotMatch(f.messages.at(-1).text,/Nuestro menú|En qué podemos ayudarte/i);
  assert.equal(f.read().next,saved.next);assert.deepEqual(f.read().orders,saved.orders);
 }
 await f.customerMessage(pos,customer,'Quiero otro arroz');
 assert.equal(f.read().next,saved.next);
});

test('Recordatorio de solicitud abandonada: un solo aviso a los 5 minutos y la solicitud se conserva',async t=>{
 const f=fixture(t),{pos,req}=await api(t,f,()=>f.socket);
 await req('action',{action:'enabled',value:true});
 await f.customerMessage(pos,customer,'quiero hacer un pedido');
 const id=f.read().active[customer],db=f.read();
 db.draftTimers[id].at=Date.now()-299000;f.write(db);
 const restarted=f.make(),before=f.messages.length;
 await restarted.tick(f.socket);assert.equal(f.messages.length,before);   // todavía no pasan 5 minutos
 const soon=f.read();soon.draftTimers[id].at=Date.now()-301000;f.write(soon);
 const second=f.make();await second.tick(f.socket);
 assert.equal(f.messages.length,before+1);assert.match(f.messages.at(-1).text,/Vi que estabas haciendo un pedido/);
 assert.equal(f.read().draftTimers[id].state,'sent');
 await second.tick(f.socket);assert.equal(f.messages.length,before+1);
 const after=f.read();after.draftTimers[id].sentAt=Date.now()-601000;after.draftTimers[id].at=Date.now()-1200000;f.write(after);
 const again=f.make();await again.tick(f.socket);
 assert.equal(f.get(id).stage,'choose_delivery');assert.equal(f.read().active[customer],id);   // no se cierra: los datos se conservan
 assert.equal(f.messages.length,before+1);assert.equal(f.prints(),0);
});

test('Respuesta al recordatorio conserva el pedido y la cancelación se confirma',async t=>{
 const f=fixture(t),{pos,req}=await api(t,f,()=>f.socket);
 await req('action',{action:'enabled',value:true});
 for(const message of ['recoger','Pedido: una personal\nNombre: Cliente QA\nTeléfono: 3000000001\nPago: efectivo'])
  await f.customerMessage(pos,customer,message);
 const db=f.read(),id=db.active[customer];
 assert.equal(db.whatsappDrafts[id].stage,'accept_total');
 db.draftTimers[id]={at:Date.now()-601000,state:'sent',sentAt:Date.now()};f.write(db);
 const restarted=f.make();
 await f.customerMessage(restarted,customer,'sí');
 assert.equal(f.get(id).stage,'accept_total');assert.equal(f.prints(),0);
 await f.customerMessage(restarted,customer,'No nada gracia');
 assert.equal(f.get(id).stage,'accept_total');
 await f.customerMessage(restarted,customer,'Cancelar mi pedido');
 assert.equal(f.get(id).stage,'accept_total');
 assert.match(f.messages.at(-1).text,/seguro.*cancelar/i);
 await f.customerMessage(restarted,customer,'Sí');
 assert.equal(f.get(id).stage,'cancelled');assert.equal(f.prints(),0);
 assert.match(f.messages.at(-1).text,/cerramos tu solicitud/i);
});

test('Inactividad no cancela pagos, cotizaciones, pedidos confirmados ni atención humana',async t=>{
 const f=fixture(t),now=Date.now(),orders={},active={},draftTimers={},humanChats={};
 const stages=['proof','verify_transfer','quote','confirmed','cart','items'];
 for(let i=0;i<stages.length;i++){
  const id=String(i+1).padStart(4,'0'),chat=String(10000000010+i)+'@lid';
  orders[id]={id,chat,test:false,stage:stages[i],items:[],createdAt:now-2000000};
  if(stages[i]==='proof'||stages[i]==='verify_transfer')orders[id].payment='transfer';
  if(stages[i]==='verify_transfer')orders[id].proof={id:'proof'};
  if(stages[i]==='confirmed')orders[id].fulfillment='preparing';else active[chat]=id;
  if(stages[i]==='cart')humanChats[chat]={order:id,by:'app:admin',token:'human',at:now};
  draftTimers[id]={at:now-2000000,state:i===5?'uncertain':'sent',sentAt:now-1000000};
 }
 f.write({enabled:true,next:7,orders,active,seen:[],draftTimers,humanChats});
 await f.make().tick(f.socket);
 assert.deepEqual(Object.values(f.read().orders).map(o=>o.stage),stages);
 assert.equal(f.messages.length,0);
});

test('Escalado humano persistente: recordatorios, disculpa y regreso al bot solo con política habilitada',async t=>{

 const f=fixture(t),{pos,req}=await api(t,f,()=>f.socket);
 await req('action',{action:'enabled',value:true});
 await pickup(f,pos);
 await f.customerMessage(pos,customer,'quiero hablar con un humano');
 const initial=f.read(),id=initial.humanChats[customer].order,order=initial.orders[id];
 // Claim alone is not a reply. Keep an authenticated Inbox connection.
 const [chat]=pos.inboxList(false);
 await pos.inboxAction(f.socket,{action:'claim',id:chat.id},false,'admin');
 const baseline=f.messages.length;
 const advance=async seconds=>{
  const d=f.read();d.humanChats[customer].createdAt=Date.now()-seconds*1000;f.write(d);
  const restarted=f.make();restarted.inboxContact(false,'connected',()=>true);
  await restarted.tick(f.socket);await restarted.tick(f.socket);
  return restarted;
 };
 let current=await advance(61);
 assert.ok(current.inboxList(false)[0].reminderAt>0);
 assert.equal(f.messages.length,baseline);
 current=await advance(181);
 assert.equal(f.messages.slice(baseline).filter(m=>m.jid===owner&&/solicitud de atención humana pendiente/.test(m.text)).length,1);
 current=await advance(301);
 assert.equal(f.messages.slice(baseline).filter(m=>m.jid===customer&&/Disculpa la demora/.test(m.text)).length,1);
 const savedPolicy=process.env.TARS_INBOX_AUTO_RESUME;
 delete process.env.TARS_INBOX_AUTO_RESUME;
 t.after(()=>{
  if(savedPolicy===undefined)delete process.env.TARS_INBOX_AUTO_RESUME;
  else process.env.TARS_INBOX_AUTO_RESUME=savedPolicy;
 });
 current=await advance(601);
 assert.equal(current.inboxList(false).length,1);
 assert.equal(f.messages.slice(baseline).filter(m=>m.jid===customer&&/Lamentamos no haber podido/.test(m.text)).length,0);
 process.env.TARS_INBOX_AUTO_RESUME='1';
 current=await advance(601);
 assert.equal(current.inboxList(false).length,0);
 assert.equal(f.messages.slice(baseline).filter(m=>m.jid===customer&&/Lamentamos no haber podido/.test(m.text)).length,1);
 assert.ok(f.messages.slice(baseline).every(m=>!m.text.includes('Nuestro menú')));
 assert.deepEqual(f.read().orders[id],order);
 await f.customerMessage(current,customer,'cómo va mi pedido');
 assert.match(f.messages.at(-1).text,/preparación/i);
 assert.equal(f.read().next,initial.next);
});

test('Escalado se detiene con respuesta humana real; los ecos del bot no cuentan',async t=>{
 const f=fixture(t),{pos,req}=await api(t,f,()=>f.socket);
 await req('action',{action:'enabled',value:true});
 await pickup(f,pos);
 await f.customerMessage(pos,customer,'quiero hablar con un humano');
 const [chat]=pos.inboxList(false);
 await pos.inboxAction(f.socket,{action:'claim',id:chat.id},false,'admin');
 const message={key:{remoteJid:customer,fromMe:true,id:randomUUID()},message:{conversation:'Mensaje automático'},messageTimestamp:Math.floor(Date.now()/1000)};
 await pos.handle(message,f.socket,'Mensaje automático',()=>true);
 assert.equal(f.read().humanChats[customer].firstHumanReplyAt,undefined);
 await pos.inboxAction(f.socket,{action:'reply',id:chat.id,text:'Hola, te atiendo',requestId:randomUUID()},false,'admin');
 const d=f.read();assert.ok(d.humanChats[customer].firstHumanReplyAt);
 d.humanChats[customer].createdAt=Date.now()-650000;f.write(d);
 const restarted=f.make(),before=f.messages.length;
 await restarted.tick(f.socket);
 assert.equal(f.messages.length,before);assert.equal(restarted.inboxList(false).length,1);
 assert.equal(restarted.inboxList(false)[0].reminderAt,0);
});

test('Respuesta manual de WhatsApp también detiene avisos pendientes',async t=>{
 const f=fixture(t),{pos,req}=await api(t,f,()=>f.socket);
 await req('action',{action:'enabled',value:true});
 await pickup(f,pos);
 await f.customerMessage(pos,customer,'quiero hablar con un humano');
 await pos.handle({key:{remoteJid:customer,fromMe:true,id:randomUUID()},message:{conversation:'Hola, soy el encargado'},messageTimestamp:Math.floor(Date.now()/1000)},f.socket,'Hola, soy el encargado');
 const d=f.read();assert.ok(d.humanChats[customer].firstHumanReplyAt);
 d.humanChats[customer].createdAt=Date.now()-650000;f.write(d);
 const restarted=f.make(),before=f.messages.length;
 await restarted.tick(f.socket);
 assert.equal(f.messages.length,before);assert.equal(restarted.inboxList(false).length,1);
});

function assistedPayload(chat,draft,extra={}){
 return {action:'takeOrder',id:chat.id,orderId:draft?.id||'',expected:draft?.stage||'',revision:draft?.stateRevision||0,
  requestId:randomUUID(),items:[{i:2,q:1}],name:'Cliente QA',phone:'3000000001',delivery:'delivery',address:'Dirección QA, barrio prueba',fee:5000,payment:'cash',additional:false,...extra};
}
test('Pedido asistido desde Inbox reutiliza borrador, confirma por WhatsApp e imprime una sola vez',async t=>{
 const f=fixture(t),{pos,req}=await api(t,f,()=>f.socket);
 await req('action',{action:'enabled',value:true});
 await f.customerMessage(pos,customer,'quiero hablar con un humano');
 let chat=pos.inboxList(false)[0],draft=chat.draftOrder;
 assert.ok(draft&&chat.canTakeOrder);assert.equal(draft.id,chat.order);
 const payload=assistedPayload(chat,draft);
 assert.equal((await req('inbox',payload)).status,409);
 await req('inbox',{action:'claim',id:chat.id});
 const before=f.read().next;
 assert.equal((await req('inbox',payload)).status,200);
 assert.equal(f.read().next,before);assert.equal(pos.inboxList(false)[0].automated,true);
 assert.equal(f.get(draft.id).stage,'location');assert.equal(f.prints(),0);
 assert.equal((await req('inbox',payload)).status,409);
 assert.equal(f.read().next,before);
 assert.match(f.messages.filter(m=>m.jid===customer).at(-1).text,/ubicación fija/i);
 assert.equal(f.get(draft.id).deliveryPricingMode,undefined);
 assert.equal(f.get(draft.id).deliveryFee,0);
 await pos.handle({key:{remoteJid:customer,fromMe:false,id:randomUUID()},message:{locationMessage:{degreesLatitude:4.45,degreesLongitude:-75.2}}},f.socket,'');
 assert.equal(f.get(draft.id).stage,'quote');
 const pending=pos.inboxList(false)[0];assert.equal((await req('inbox',{action:'draftQuote',id:pending.id,orderId:draft.id,revision:pending.draftOrder.stateRevision,value:5000})).status,200);
 assert.ok(f.messages.some(m=>m.jid===customer&&m.text.includes('63.000')&&m.text.includes('CONFIRMACIÓN')));
 for(const msg of ['sí','exacto','sí'])await f.customerMessage(pos,customer,msg);
 const order=Object.values(f.read().orders).find(o=>o.draftId===draft.id);
 assert.equal(order.stage,'confirmed');assert.equal(order.delivery,'delivery');assert.equal(order.deliveryFee,5000);
 assert.equal(f.prints(),1);assert.equal(f.read().next,before+1);
 const report=(await (await req('dashboard')).json());
 assert.equal(report.whatsappSales,63000);assert.equal(report.posSales,0);
});
test('Pedido asistido de transferencia no se contabiliza sin comprobante verificado',async t=>{
 const f=fixture(t),{pos,req}=await api(t,f,()=>f.socket);
 await req('action',{action:'enabled',value:true});
 await f.customerMessage(pos,customer,'quiero hablar con un humano');
 const chat=pos.inboxList(false)[0],draft=chat.draftOrder;
 await req('inbox',{action:'claim',id:chat.id});
 assert.equal((await req('inbox',assistedPayload(chat,draft,{delivery:'pickup',payment:'transfer'}))).status,200);
 for(const msg of ['sí'])await f.customerMessage(pos,customer,msg);
 assert.equal(f.get(draft.id).stage,'proof');assert.equal(f.prints(),0);
 assert.equal((await (await req('dashboard')).json()).salesCount,0);
 await f.customerMessage(pos,customer,'quiero hablar con un humano');
 const protectedChat=pos.inboxList(false)[0];
 assert.equal(protectedChat.canTakeOrder,false);
 await req('inbox',{action:'claim',id:protectedChat.id});
 assert.equal((await req('inbox',assistedPayload(protectedChat,protectedChat.draftOrder))).status,409);
 assert.equal(f.get(draft.id).stage,'proof');
});
test('Cambio de pedido en efectivo requiere código del cliente, cocina y cobro sin recibir',async t=>{
 const f=fixture(t),{pos,req}=await api(t,f,()=>f.socket);
 await req('action',{action:'enabled',value:true});await pickup(f,pos);
 await f.customerMessage(pos,customer,'quiero hablar con un humano');
 const chat=pos.inboxList(false)[0],order=chat.activeOrder;
 assert.ok(order.canModify);await req('inbox',{action:'claim',id:chat.id});
 const propose={action:'proposeChange',id:chat.id,orderId:order.id,revision:order.stateRevision,items:[{i:1,q:1}],requestId:randomUUID(),kitchenConfirmed:true,cashUncollected:true};
 assert.equal((await req('inbox',{...propose,cashUncollected:false})).status,409);
 assert.equal((await req('inbox',propose)).status,200);
 const p=pos.inboxList(false)[0].activeOrder.change;
 assert.equal(p.state,'pending');assert.equal(f.prints(),1);
 const apply={action:'applyChange',id:chat.id,orderId:order.id,revision:order.stateRevision,code:p.code,kitchenConfirmed:true,cashUncollected:true};
 assert.equal((await req('inbox',apply)).status,409);
 await f.customerMessage(pos,other,'CONFIRMO CAMBIO '+p.code);
 assert.equal(pos.inboxList(false)[0].activeOrder.change.state,'pending');
 await f.customerMessage(pos,customer,'CONFIRMO CAMBIO '+p.code);
 assert.equal(pos.inboxList(false)[0].activeOrder.change.state,'accepted');
 assert.equal((await req('inbox',apply)).status,200);
 assert.equal((await req('inbox',apply)).status,409);
 assert.equal(f.prints(),2);
 const saved=f.read();assert.equal(Object.keys(saved.orders).length,1);assert.equal(saved.orders[order.id].stage,'confirmed');
 assert.deepEqual(saved.orders[order.id].items,[{i:1,q:1}]);
 assert.equal(saved.orders[order.id].changeHistory[0].oldTotal,22000);
 assert.equal(saved.orders[order.id].changeHistory[0].newTotal,40000);
 const dashboard=await (await req('dashboard')).json();assert.equal(dashboard.salesCount,1);assert.equal(dashboard.whatsappSales,40000);
});
test('Propuesta pendiente bloquea despacho; propuesta descartada no modifica pedido despachado ni transferencia verificada',async t=>{
 const f=fixture(t),{pos,req}=await api(t,f,()=>f.socket);
 await req('action',{action:'enabled',value:true});await pickup(f,pos);
 await f.customerMessage(pos,customer,'quiero hablar con un humano');
 const chat=pos.inboxList(false)[0],o=chat.activeOrder;
 await req('inbox',{action:'claim',id:chat.id});
 const payload={action:'proposeChange',id:chat.id,orderId:o.id,revision:0,items:[{i:2,q:1}],requestId:randomUUID(),kitchenConfirmed:true,cashUncollected:true};
 assert.equal((await req('inbox',payload)).status,200);
 const code=pos.inboxList(false)[0].activeOrder.change.code;
 const dispatch={action:'state',id:o.id,expected:'preparing',revision:0,value:'dispatched'};
 await assert.rejects(pos.appAction(f.socket,dispatch,false,'admin'),/Resuelve o descarta/);
 assert.equal(f.read().orders[o.id].fulfillment,'preparing');
 assert.equal((await req('inbox',{action:'discardChange',id:chat.id,orderId:o.id,revision:0,code})).status,200);
 await pos.appAction(f.socket,dispatch,false,'admin');
 await f.customerMessage(pos,customer,'CONFIRMO CAMBIO '+code);
 assert.equal((await req('inbox',{...payload,action:'applyChange',revision:1,code})).status,409);
 assert.deepEqual(f.read().orders[o.id].items,[{i:0,q:1}]);
 const d=f.read();d.orders[o.id].fulfillment='preparing';d.orders[o.id].payment='transfer';d.orders[o.id].verified=true;f.write(d);
 const restarted=f.make();assert.equal(restarted.inboxList(false)[0].activeOrder.canModify,false);
});

test('Intérprete colombiano: formato estructurado, texto natural, correcciones y ambigüedad',()=>{
 const {analyzeOrder,deliveryType,cashAmount}=require('../commercial/order-interpreter');
 const catalog=['personal','media','grande'].map(word=>({name:'Arroz paisa '+word,word}));
 const structured=analyzeOrder('Pedido: un arroz grande\nDirección: barrio El Salado, casa 15\nTeléfono: 3001234567\nPago: efectivo\nNombre: Juan Pérez',catalog);
 const natural=analyzeOrder('Quiero un arroz grande, me lo trae al barrio El Salado casa 15, recibe Juan Pérez, pago en efectivo y mi número es +57 300 123 4567.',catalog);
 assert.deepEqual(structured.values,natural.values);
 assert.deepEqual(natural.values,{items:[{i:2,q:1}],address:'barrio El Salado casa 15',phone:'3001234567',payment:'cash',name:'Juan Pérez',delivery:'delivery'});
 assert.deepEqual(analyzeOrder('Pedido: dos personales y 1 media',catalog).values.items,[{i:0,q:2},{i:1,q:1}]);
 assert.deepEqual(analyzeOrder('Agrega otro personal',catalog).values.items,[{i:0,q:1}]);
 assert.equal(analyzeOrder('Agrega otro personal',catalog).addItems,true);
 assert.deepEqual(analyzeOrder('Mejor una media',catalog).values.items,[{i:1,q:1}]);
 assert.equal(analyzeOrder('Personal o grande',catalog).values.items,undefined);
 for(const value of ['¿Cuánto cuesta el arroz grande?','Gracias','¿Cómo va mi pedido?','Pedido: un grande por $1']){
  assert.equal(analyzeOrder(value,catalog).values.items,undefined,value);
 }
 for(const value of ['Nequi','DaviPlata','Bancolombia','transferencia']){
  assert.equal(analyzeOrder(value,catalog).values.payment,'transfer');
 }
 assert.equal(analyzeOrder('contraentrega',catalog).values.payment,'cash');
 for(const value of ['Yo paso por él','Lo recojo','Para recoger','En el local'])assert.equal(deliveryType(value),'pickup');
 for(const value of ['A domicilio','Me lo pueden traer','Envíamelo a mi casa'])assert.equal(deliveryType(value),'delivery');
 assert.equal(cashAmount('Pago con 100 mil',63000),100000);
 assert.equal(cashAmount('Tengo 80.000',63000),80000);
 assert.equal(cashAmount('Lo justo',63000),63000);
});

test('Menú del servidor: orden de los mensajes, edición en caliente y restauración',async t=>{
 const f=fixture(t),{pos,req}=await api(t,f,()=>f.socket);
 await req('action',{action:'enabled',value:true});
 const defaults=await (await req('whatsapp-menu')).json();
 const image='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aCb8AAAAASUVORK5CYII=';
 const settings={revision:defaults.revision,image,enabled:true,welcome:'Bienvenida QA',
  deliveryQuestion:'¿Domicilio QA o recogida?',pickup:'Plantilla QA de recogida',delivery:'Plantilla QA de domicilio',farewell:'Despedida QA'};
 assert.equal((await req('whatsapp-menu',settings,'test')).status,400);
 assert.equal((await req('whatsapp-menu',settings,'real','wrong')).status,401);
 assert.equal((await req('whatsapp-menu',{...settings,image:'invalid'})).status,409);
 const saved=await (await req('whatsapp-menu',settings)).json();
 assert.equal(saved.welcome,settings.welcome);
 assert.equal((await req('whatsapp-menu',settings)).status,409);
 await f.customerMessage(pos,customer,'Hola');
 assert.equal(f.messages.length,3);
 assert.equal(f.messages[0].text,settings.welcome);
 assert.equal(f.messages[1].image.toString('base64'),image);
 assert.equal(f.messages[2].text,settings.deliveryQuestion);
 assert.equal(f.read().next,1);
 assert.equal(Object.keys(f.read().orders).length,0);
 await f.customerMessage(pos,customer,'Hola');
 assert.equal(f.messages.filter(m=>m.image).length,1);
 await f.customerMessage(pos,customer,'Yo paso por él');
 assert.equal(f.messages.at(-1).text,settings.pickup);
 assert.equal((await req('whatsapp-menu',{revision:saved.revision,resetMessages:true,enabled:false})).status,200);
 const persisted=f.make().menuSettings();
 assert.equal(persisted.enabled,false);
 assert.equal(persisted.welcome,defaults.welcome);
 assert.equal(persisted.deliveryQuestion,defaults.deliveryQuestion);
 assert.equal(persisted.image,image);
 await f.customerMessage(pos,other,'Buenas');
 assert.equal(f.messages.filter(m=>m.jid===other).length,2);
 assert.equal((await req('whatsapp-menu',{revision:persisted.revision,image:null})).status,200);
 assert.equal(f.make().menuSettings().image,null);
});

test('Borrador natural se conserva tras reinicio, invalida cotización y registra solo al confirmar',async t=>{
 const f=fixture(t);
 await f.make().appAction(f.socket,{action:'enabled',value:true},false,'principal');
 let pos=f.make();
 await f.customerMessage(pos,customer,'Hola');
 await f.customerMessage(pos,customer,'A domicilio');
 await f.customerMessage(pos,customer,'Quiero un arroz grande, me lo trae al barrio El Salado casa 15, recibe Juan Pérez, pago en efectivo y mi número es 3001234567.');
 assert.match(f.messages.at(-1).text,/Ubicación/);
 const draftId=f.read().active[customer];
 assert.equal(f.get(draftId).stage,'location');
 assert.equal(f.read().next,1);
 pos=f.make();
 await f.customerMessage(pos,customer,'sin ubicación');
 const quote=pos.inboxList(false)[0].draftOrder;
 const action={action:'draftQuote',id:draftId,orderId:draftId,revision:quote.stateRevision,value:5000};
 await pos.inboxAction(f.socket,action,false,'principal');
 assert.match(f.messages.at(-1).text,/Total: \$63\.000/);
 await f.customerMessage(pos,customer,'Mi teléfono es otro');
 assert.match(f.messages.at(-1).text,/Teléfono/);
 await f.customerMessage(pos,customer,'+57 301 000 0001');
 assert.equal(f.get(draftId).recipientPhone,'3010000001');
 await f.customerMessage(pos,customer,'Cambia la dirección');
 await f.customerMessage(pos,customer,'barrio El Salado casa 17');
 assert.equal(f.get(draftId).deliveryPricingMode,undefined);
 assert.equal(f.get(draftId).coords,undefined);
 await f.customerMessage(pos,customer,'sin ubicación');
 await assert.rejects(pos.inboxAction(f.socket,action,false,'principal'),/cambió/);
 const revised=pos.inboxList(false)[0].draftOrder;
 await pos.inboxAction(f.socket,{...action,revision:revised.stateRevision,value:8000},false,'principal');
 await f.customerMessage(pos,customer,'Todo correcto');
 assert.equal(f.get(draftId).stage,'cash');
 assert.equal(f.prints(),0);
 await f.customerMessage(pos,customer,'Pago con 100 mil');
 assert.match(f.messages.at(-1).text,/Cambio: \$34\.000/);
 const approval=randomUUID();
 await f.customerMessage(pos,customer,'Confirmo',approval);
 await f.customerMessage(f.make(),customer,'Confirmo',approval);
 assert.equal(f.prints(),1);
 assert.equal(f.read().next,2);
 assert.equal(Object.keys(f.read().orders).length,1);
 assert.equal(f.read().orders['0001'].draftId,draftId);
 assert.equal(f.read().orders['0001'].recipientPhone,'3010000001');
});

test('Transferencia: el comprobante mantiene el borrador y el administrador registra la venta una sola vez',async t=>{
 const f=fixture(t),{pos,req}=await api(t,f,()=>f.socket);
 await req('action',{action:'enabled',value:true});
 await f.customerMessage(pos,customer,'Entrega: recoger\nPedido: una media\nNombre: Juan Pérez\nTeléfono: 3001234567\nPago: Nequi');
 assert.doesNotMatch(f.messages.at(-1).text,/Dirección|Ubicación|Domicilio:/);
 assert.equal(f.messages.some(m=>m.jid===customer&&m.text.includes('Agradecemos que en un solo mensaje')),false);
 await f.customerMessage(pos,customer,'De acuerdo');
 await pos.handle({key:{remoteJid:customer,fromMe:false,id:randomUUID()},message:{imageMessage:{}},
  messageTimestamp:Math.floor(Date.now()/1000)},f.socket,'');
 const [c]=pos.inboxList(false);
 assert.equal(c.draftOrder.stage,'verify_transfer');
 assert.equal((await (await req('dashboard')).json()).salesCount,0);
 assert.equal(f.prints(),0);
 assert.equal(f.read().next,1);
 const approval={action:'draftProof',id:c.id,orderId:c.draftOrder.id,revision:c.draftOrder.stateRevision,value:'approve'};
 assert.equal((await req('inbox',approval)).status,200);
 assert.equal((await req('inbox',approval)).status,409);
 assert.equal(f.prints(),1);
 assert.equal(f.read().orders['0001'].verified,true);
 assert.equal((await (await req('dashboard')).json()).salesCount,1);
});

test('Un borrador histórico conserva el número y sigue el flujo vigente al crearse',async t=>{
 const f=fixture(t);
 f.write({next:42,enabled:true,orders:{'0041':{id:'0041',chat:customer,test:false,stage:'cart',
   items:[{i:1,q:1}],createdAt:Date.now()}},active:{[customer]:'0041'},seen:[]});
 const pos=f.make();
 for(const msg of ['finalizar','Juan Pérez','3001234567','1','sí','efectivo','sí'])await f.customerMessage(pos,customer,msg);
 assert.equal(f.read().orders['0041'].stage,'confirmed');
 assert.equal(f.read().next,42);
 assert.equal(f.prints(),1);
});

test('Domicilio con coordenadas válidas usa la tarifa del proveedor y recalcula al cambiar a recogida',async t=>{
 const f=fixture(t);
 const previous=process.env.POS_GEOAPIFY_API_KEY;
 process.env.POS_GEOAPIFY_API_KEY='qa-simulado';
 t.after(()=>{
  if(previous===undefined)delete process.env.POS_GEOAPIFY_API_KEY;
  else process.env.POS_GEOAPIFY_API_KEY=previous;
 });
 const {req}=await api(t,f,()=>f.socket);
 await req('action',{action:'enabled',value:true});
 await req('action',{action:'mode',value:'auto'});
 let calls=0;
 const restarted=f.make({quote:async coords=>{
  assert.deepEqual(coords,{lat:7.1,lng:-72.5});
  calls++;
  return {km:2.5,fee:5000,provider:'geoapify',surcharge:1000};
 }});
 await f.customerMessage(restarted,customer,'Pedido: un arroz grande\nEntrega: domicilio\nDirección: barrio El Salado casa 15\nTeléfono: 3001234567\nNombre: Juan Pérez\nPago: efectivo');
 async function location(lat,lng){
  return restarted.handle({key:{remoteJid:customer,fromMe:false,id:randomUUID()},message:{locationMessage:{degreesLatitude:lat,degreesLongitude:lng}}},f.socket,'');
 }
 await location(91,-72.5);
 assert.match(f.messages.at(-1).text,/Ubicación no válida/);
 assert.equal(calls,0);
 await location(7.1,-72.5);
 assert.equal(calls,1);
 assert.match(f.messages.at(-1).text,/63\.000/);
 await f.customerMessage(restarted,customer,'Mejor lo recojo');
 assert.match(f.messages.at(-1).text,/58\.000/);
 assert.doesNotMatch(f.messages.at(-1).text,/Dirección|Ubicación|Domicilio:/);
 const draft=f.get(f.read().active[customer]);
 assert.equal(draft.coords,undefined);
 assert.equal(draft.deliveryFee,0);
 await f.customerMessage(restarted,customer,'Perfecto');
 assert.equal(f.read().orders['0001'].delivery,'pickup');
 assert.equal(f.prints(),1);
 assert.equal(restarted.appPage({test:false,online:true}).salesCount,1);
});

test('Petición explícita de menú usa imagen actual sin abrir pedidos y conserva el borrador',async t=>{
 const f=fixture(t),{pos,req}=await api(t,f,()=>f.socket);
 await req('action',{action:'enabled',value:true});
 const image='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aCb8AAAAASUVORK5CYII=';
 const initial=pos.menuSettings();
 await pos.updateMenu({revision:initial.revision,image,enabled:true});
 await f.customerMessage(pos,customer,'Menú');
 assert.equal(f.messages.length,1);
 assert.equal(f.messages[0].image.toString('base64'),image);
 assert.equal(f.read().next,1);
 assert.equal(Object.keys(f.read().whatsappDrafts||{}).length,0);
 await f.customerMessage(pos,customer,'Hola');
 const id=f.read().active[customer];
 await f.customerMessage(pos,customer,'Menú');
 assert.equal(f.messages.at(-1).image.toString('base64'),image);
 assert.equal(f.read().active[customer],id);
 assert.equal(f.read().next,1);
 await f.customerMessage(pos,customer,'Hola');
 assert.equal(f.messages.filter(m=>m.image).length,3);
 const send=f.socket.sendMessage;
 f.socket.sendMessage=async function(jid,payload){if(payload.image)throw Error('simulated media failure');return send.call(this,jid,payload);};
 await f.customerMessage(pos,other,'Menú');
 assert.match(f.messages.at(-1).text,/menú/i);
 assert.equal(f.read().active[other],undefined);
});

test('Datos de WhatsApp en líneas sin etiquetas: conserva producto y pide ubicación',async t=>{
 const f=fixture(t),pos=f.make();
 await pos.appAction(f.socket,{action:'enabled',value:true},false,'principal');
 await f.customerMessage(pos,customer,'Hola');
 await f.customerMessage(pos,customer,'A domicilio');
 await f.customerMessage(pos,customer,'1 personal');
 const id=f.read().active[customer];
 const before=f.read().next;
 await f.customerMessage(pos,customer,'Mz b cs 23\n3001234567\nEfectivo\nMateo');
 const d=f.get(id);
 assert.deepEqual(d.items,[{i:0,q:1}]);
 assert.equal(d.address,'Mz b cs 23');
 assert.equal(d.recipientPhone,'3001234567');
 assert.equal(d.payment,'cash');
 assert.equal(d.recipientName,'Mateo');
 assert.equal(d.stage,'location');
 assert.match(f.messages.at(-1).text,/ubicación/i);
 assert.equal(f.read().next,before);
 assert.equal(f.prints(),0);
 assert.equal(Object.keys(f.read().orders).length,0);
});
test('Intérprete de líneas libres: recogida, datos parciales y conflictos',()=>{
 const {analyzeOrder}=require('../commercial/order-interpreter');
 const catalog=['personal','media','grande'].map(word=>({name:'Arroz paisa '+word,word}));
 const pickup=analyzeOrder('1 personal\n+57 300 123 4567\nNequi\nJuan Pérez',catalog,{pending:['items','phone','payment','name']});
 assert.deepEqual(pickup.values,{items:[{i:0,q:1}],phone:'3001234567',payment:'transfer',name:'Juan Pérez'});
 const partial=analyzeOrder('Mz b cs 23\nEfectivo',catalog,{pending:['address','phone','payment','name']});
 assert.equal(partial.values.address,'Mz b cs 23');
 assert.equal(partial.values.payment,'cash');
 assert.equal(partial.values.phone,undefined);
 assert.equal(partial.values.name,undefined);
 const conflict=analyzeOrder('3001234567\n3011234567\nEfectivo\nNequi\nMateo',catalog,{pending:['phone','payment','name']});
 assert.ok(conflict.invalid.includes('phone'));
 assert.ok(conflict.invalid.includes('payment'));
 assert.equal(conflict.values.phone,undefined);
 assert.equal(conflict.values.payment,undefined);
 assert.equal(conflict.values.name,'Mateo');
 const invalid=analyzeOrder('123456\nEfectivo\nGracias',catalog,{pending:['phone','address','payment','name']});
 assert.equal(invalid.values.address,undefined);
 assert.equal(invalid.values.name,undefined);
 assert.ok(invalid.invalid.includes('phone'));
});

test('Modificar información reconoce el nombre del campo y revalida dirección y ubicación',async t=>{
 const f=fixture(t),pos=f.make();
 await pos.appAction(f.socket,{action:'enabled',value:true},false,'principal');
 await f.customerMessage(pos,customer,'A domicilio');
 await f.customerMessage(pos,customer,'Pedido: una personal\nDirección: Mz B casa 23\nTeléfono: 3001234567\nPago: efectivo\nNombre: Cliente QA');
 const id=f.read().active[customer];
 await f.customerMessage(pos,customer,'sin ubicación');
 const quote=async value=>{
  const d=pos.inboxList(false)[0].draftOrder;
  await pos.inboxAction(f.socket,{action:'draftQuote',id,orderId:id,revision:d.stateRevision,value},false,'principal');
 };
 await quote(5000);
 await f.customerMessage(pos,customer,'2');
 assert.match(f.messages.at(-1).text,/Dirección/);
 await f.customerMessage(pos,customer,'La ubicación');
 assert.equal(f.get(id).stage,'location');assert.equal(f.get(id).deliveryFee,0);
 assert.equal(f.get(id).deliveryPricingMode,undefined);
 await f.customerMessage(pos,customer,'sin ubicación');
 await quote(6000);
 await f.customerMessage(pos,customer,'2');
 await f.customerMessage(pos,customer,'Dirección');
 assert.equal(f.get(id).editField,'address');
 await f.customerMessage(pos,customer,'Mz B casa 24');
 assert.equal(f.get(id).address,'Mz B casa 24');
 assert.equal(f.get(id).stage,'location');assert.equal(f.get(id).deliveryFee,0);
 await f.customerMessage(pos,customer,'sin ubicación');await quote(7000);
 await f.customerMessage(pos,customer,'2');await f.customerMessage(pos,customer,'El teléfono');
 await f.customerMessage(pos,customer,'3011234567');
 assert.equal(f.get(id).recipientPhone,'3011234567');
 assert.equal(f.get(id).deliveryFee,7000);
 await f.customerMessage(pos,customer,'2');await f.customerMessage(pos,customer,'Productos');
 await f.customerMessage(pos,customer,'2 personales');
 assert.deepEqual(f.get(id).items,[{i:0,q:2}]);
 assert.equal(f.get(id).stage,'accept_total');
 assert.equal(f.read().next,1);assert.equal(f.prints(),0);
});

test('Español colombiano: abreviaturas, variantes y frases de WhatsApp sin alterar datos originales',()=>{
 const {analyzeOrder,conversationalIntent,deliveryType}=require('../commercial/order-interpreter');
 const catalog=['personal','media','grande'].map(word=>({name:'Arroz paisa '+word,word}));
 for(const [input,expected] of [
  ['Bnas, me regala el menú xfa','menu'],
  ['Cómo va lo mío?','como va mi pedido'],
  ['Me comunica con alguien','quiero hablar con un humano'],
  ['Ya no, muchas gracias','no nada gracias'],
  ['Grax','gracias'],
  ['Me regala otro arroz','quiero otro arroz']
 ])assert.equal(conversationalIntent(input),expected,input);
 for(const input of ['No quiero hablar con un humano','No me envíe el menú','Deja así','No confirmo','Gracias, pero quiero cambiar el pedido'])
  assert.equal(conversationalIntent(input),null,input);
 assert.equal(deliveryType('Me lo trae a la casa'),'delivery');
 assert.equal(deliveryType('Yo paso x él'),'pickup');
 assert.equal(deliveryType('Domi'),'delivery');
 assert.equal(deliveryType('No quiero domicilio'),'pickup');
 assert.equal(deliveryType('No, yo quiero que me lo traigan a la casa'),'delivery');
 assert.equal(deliveryType('No quiero que me lo traigan'),'pickup');
 assert.equal(deliveryType('Domicilio o recoger'),null);
 assert.deepEqual(analyzeOrder('2 pers y 1 med',catalog).values.items,[{i:0,q:2},{i:1,q:1}]);
 assert.deepEqual(analyzeOrder('Me regala 1 gde xfa',catalog).values.items,[{i:2,q:1}]);
 assert.equal(analyzeOrder('Me regala 1 gde?',catalog).values.items,undefined);
 assert.equal(analyzeOrder('Pago en efec',catalog).values.payment,'cash');
 assert.equal(analyzeOrder('Por Nequi',catalog).values.payment,'transfer');
 assert.equal(analyzeOrder('Mz B cs 23',catalog,{pending:['address','name']}).values.address,'Mz B cs 23');
 const multiline=analyzeOrder('2 pers y 1 med\nMz B cs 23\n3001234567\nEfec\nMaría Pérez',catalog,{pending:['items','address','phone','payment','name']});
 assert.deepEqual(multiline.values,{items:[{i:0,q:2},{i:1,q:1}],address:'Mz B cs 23',phone:'3001234567',payment:'cash',name:'María Pérez',delivery:'delivery'});
});
test('Solicitud coloquial permite editar el cel sin aceptar una pregunta como confirmación',async t=>{
 const f=fixture(t),pos=f.make();
 await pos.appAction(f.socket,{action:'enabled',value:true},false,'principal');
 await f.customerMessage(pos,customer,'Bnas');
 await f.customerMessage(pos,customer,'Yo paso x él');
 await f.customerMessage(pos,customer,'1 pers\n3001234567\nEfec\nMaría Pérez');
 const id=f.read().active[customer];
 assert.equal(f.get(id).stage,'accept_total');
 await f.customerMessage(pos,customer,'Quiero cambiar el cel xfa');
 assert.equal(f.get(id).editField,'phone');
 await f.customerMessage(pos,customer,'3011234567');
 assert.equal(f.get(id).recipientPhone,'3011234567');
 assert.equal(f.get(id).stage,'accept_total');
 await f.customerMessage(pos,customer,'Confirmo?');
 assert.equal(f.read().next,1);assert.equal(f.prints(),0);
 await f.customerMessage(pos,customer,'Confirmo');
 assert.equal(f.read().next,2);assert.equal(f.prints(),1);
});

test('Compra repetida después de entrega: nuevo borrador, menú vigente y pedido histórico intacto',async t=>{
 const f=fixture(t),{pos,req}=await api(t,f,()=>f.socket);
 await req('action',{action:'enabled',value:true});await pickup(f,pos);
 const id=Object.values(f.read().orders)[0].id;
 await pos.appAction(f.socket,{action:'state',id,expected:'preparing',revision:0,value:'dispatched'},false,'admin');
 await pos.appAction(f.socket,{action:'state',id,expected:'dispatched',revision:1,value:'delivered'},false,'admin');
 const saved=f.read(),image='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aCb8AAAAASUVORK5CYII=';
 await pos.updateMenu({revision:pos.menuSettings().revision,image,enabled:true});
 await f.customerMessage(pos,customer,'Hola');
 assert.equal(f.read().active[customer],undefined);
 const before=f.messages.length;
 await f.customerMessage(pos,customer,'Quiero pedir otra vez');
 const draftId=f.read().active[customer];
 assert.ok(draftId);assert.equal(f.get(draftId).stage,'choose_delivery');
 const outgoing=f.messages.slice(before);
 assert.equal(outgoing.length,3);
 assert.equal(outgoing[1].image.toString('base64'),image);
 assert.match(outgoing[2].text,/domicilio/i);
 assert.deepEqual(f.read().orders,saved.orders);assert.equal(f.read().next,saved.next);
 await f.customerMessage(pos,customer,'Quiero volver a pedir');
 assert.equal(f.read().active[customer],draftId);
 assert.equal(f.messages.slice(before).filter(m=>m.image).length,1);
 assert.equal(f.prints(),1);
});
test('Variantes de recompra explícita no confunden negaciones ni consultas',()=>{
 const {conversationalIntent}=require('../commercial/order-interpreter');
 for(const phrase of ['Quiero pedir otra vez','Me gustaría volver a pedir','Quiero comprar de nuevo','Puedo hacer otro pedido','Quisiera repetir mi pedido','Quiero hacer un pedido nuevamente','Voy a pedir otra vez xfa'])
  assert.equal(conversationalIntent(phrase),'quiero otro pedido',phrase);
 for(const phrase of ['No quiero pedir otra vez','Gracias','Mi pedido','¿Cómo va mi pedido?','Tal vez vuelva a pedir','No sé si pedir otra vez'])
  assert.notEqual(conversationalIntent(phrase),'quiero otro pedido',phrase);
});

test('Solicitudes, datos bancarios y comprobante privado: no registra venta hasta aprobación',async t=>{
 const f=fixture(t),image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aCb8AAAAASUVORK5CYII=','base64');
 const {pos,req,origin,token}=await api(t,f,()=>f.socket,{downloadProof:async()=>image});
 await req('action',{action:'enabled',value:true});
 const config=pos.menuSettings(),instructions='Nequi de pruebas: 3000000000. Titular QA.';
 assert.equal((await req('whatsapp-menu',{revision:config.revision,transferInfo:instructions},'test')).status,400);
 assert.equal((await req('whatsapp-menu',{revision:config.revision,transferInfo:instructions})).status,200);
 assert.equal(f.make().menuSettings().transferInfo,instructions);
 await f.customerMessage(pos,customer,'Entrega: recoger\nPedido: una media\nNombre: Juan Pérez\nTeléfono: 3001234567\nPago: Nequi');
 await f.customerMessage(pos,customer,'Confirmo');
 assert.match(f.messages.at(-1).text,/Nequi de pruebas/);
 const id=f.read().active[customer];
 await pos.handle({key:{remoteJid:customer,fromMe:false,id:randomUUID()},message:{imageMessage:{}},messageTimestamp:Math.floor(Date.now()/1000)},f.socket,'');
 const requestUrl='http://'+origin+'/api/dashboard?mode=real&filter=requests&view=history';
 const headers={Authorization:'Bearer '+token};
 const requests=await (await fetch(requestUrl,{headers})).json();
 assert.equal(requests.orders.length,1);assert.equal(requests.orders[0].id,id);
 assert.equal(requests.orders[0].stage,'verify_transfer');assert.equal(requests.orders[0].hasProof,true);
 assert.ok(requests.orders[0].proofReceivedAt>0);assert.equal(requests.salesCount,0);assert.equal(requests.queueCount,0);
 assert.equal(f.prints(),0);assert.equal(f.read().next,1);
 const proofUrl='http://'+origin+'/api/payment-proof?mode=real&id='+id;
 assert.equal((await fetch(proofUrl)).status,401);
 assert.equal((await fetch(proofUrl.replace('mode=real','mode=test'),{headers})).status,409);
 const proof=await (await fetch(proofUrl,{headers})).json();
 assert.equal(proof.mime,'image/png');assert.equal(proof.data,image.toString('base64'));
 assert.equal(f.make().readProof(id,false).data,proof.data);
 const chat=pos.inboxList(false)[0];assert.equal(chat.draftOrder.hasProof,true);
 assert.equal((await req('inbox',{action:'draftProof',id:chat.id,orderId:id,revision:chat.draftOrder.stateRevision,value:'reject'})).status,200);
 assert.equal((await fetch(proofUrl,{headers})).status,409);
 await pos.handle({key:{remoteJid:customer,fromMe:false,id:randomUUID()},message:{imageMessage:{}},messageTimestamp:Math.floor(Date.now()/1000)},f.socket,'');
 const again=pos.inboxList(false)[0];
 assert.equal((await req('inbox',{action:'draftProof',id:again.id,orderId:id,revision:again.draftOrder.stateRevision,value:'approve'})).status,200);
 assert.equal((await (await fetch(requestUrl,{headers})).json()).orders.length,0);
 assert.equal(f.read().orders['0001'].verified,true);assert.equal(f.prints(),1);
 assert.equal(pos.readProof('0001',false).data,image.toString('base64'));
});
test('Comprobante no descargable mantiene transferencia pendiente y no aprueba pago',async t=>{
 const f=fixture(t),pos=f.make({downloadProof:async()=>Buffer.alloc(2*1024*1024+1)});
 await pos.appAction(f.socket,{action:'enabled',value:true},false,'principal');
 await f.customerMessage(pos,customer,'Entrega: recoger\nPedido: una media\nNombre: Juan Pérez\nTeléfono: 3001234567\nPago: Nequi');
 await f.customerMessage(pos,customer,'Confirmo');
 const id=f.read().active[customer];
 await pos.handle({key:{remoteJid:customer,fromMe:false,id:randomUUID()},message:{imageMessage:{}},messageTimestamp:Math.floor(Date.now()/1000)},f.socket,'');
 assert.equal(f.get(id).stage,'verify_transfer');assert.equal(f.get(id).verified,undefined);
 assert.equal(pos.inboxList(false)[0].draftOrder.hasProof,false);
 assert.throws(()=>pos.readProof(id,false),/no disponible/i);assert.equal(f.prints(),0);
});

for(const scenario of [{payment:'transfer',fee:6000,state:'extra_proof'},{payment:'transfer',fee:2000,state:'refund'},{payment:'cash',fee:6000,state:'accepted'}]){
 test('Cambio de domicilio conciliado: '+scenario.payment+' '+scenario.fee,async t=>{
  const f=fixture(t),{pos,req}=await api(t,f,()=>f.socket);
  await req('action',{action:'enabled',value:true});
  await f.customerMessage(pos,customer,'A domicilio');
  await f.customerMessage(pos,customer,'Pedido: una personal\nDirección: Mz B casa 23\nTeléfono: 3001234567\nPago: '+(scenario.payment==='cash'?'efectivo':'Nequi')+'\nNombre: Cliente QA');
  const draft=f.read().active[customer];
  const locate=async()=>pos.handle({key:{remoteJid:customer,fromMe:false,id:randomUUID()},message:{locationMessage:{degreesLatitude:4.45,degreesLongitude:-75.2}}},f.socket,'');
  const proof=async()=>pos.handle({key:{remoteJid:customer,fromMe:false,id:randomUUID()},message:{imageMessage:{}},messageTimestamp:Math.floor(Date.now()/1000)},f.socket,'');
  await locate();let chat=pos.inboxList(false)[0];
  assert.equal((await req('inbox',{action:'draftQuote',id:chat.id,orderId:draft,revision:chat.draftOrder.stateRevision,value:3500})).status,200);
  await f.customerMessage(pos,customer,'Confirmo');
  if(scenario.payment==='cash'){await f.customerMessage(pos,customer,'exacto');await f.customerMessage(pos,customer,'Confirmo');}
  else {await proof();chat=pos.inboxList(false)[0];assert.equal((await req('inbox',{action:'draftProof',id:chat.id,orderId:draft,revision:chat.draftOrder.stateRevision,value:'approve'})).status,200);}
  const o=f.read().orders['0001'];assert.equal(o.deliveryFee,3500);assert.equal(f.prints(),1);
  await f.customerMessage(pos,customer,'Quiero cambiar la dirección');
  assert.equal(f.read().orders['0001'].locationChange.state,'address');
  await f.customerMessage(pos,customer,'Mz C casa 24');await locate();
  chat=pos.inboxList(false)[0];assert.equal(chat.activeOrder.locationChange.state,'received');
  await req('inbox',{action:'claim',id:chat.id});
  const act=async(action,extra={})=>{const c=pos.inboxList(false)[0];return req('inbox',{action,id:c.id,orderId:'0001',revision:c.activeOrder.stateRevision,...extra});};
  assert.equal((await act('quoteLocationChange',{fee:scenario.fee,deliveryConfirmed:true})).status,200);
  const c=pos.inboxList(false)[0].activeOrder.locationChange;
  assert.equal(c.newTotal,22000+scenario.fee);
  assert.equal((await act('applyLocationChange',{deliveryConfirmed:true})).status,409);
  assert.equal((await req('action',{action:'state',id:'0001',expected:'preparing',revision:pos.inboxList(false)[0].activeOrder.stateRevision,value:'dispatched'})).status,409);
  await f.customerMessage(pos,other,'CONFIRMO DOMICILIO '+c.code);
  assert.equal(f.read().orders['0001'].locationChange.state,'quoted');
  await f.customerMessage(pos,customer,'CONFIRMO DOMICILIO '+c.code);
  assert.equal(f.read().orders['0001'].locationChange.state,scenario.state);
  if(scenario.state==='extra_proof'){await proof();assert.equal(f.read().orders['0001'].locationChange.state,'extra_review');assert.equal((await act('applyLocationChange',{deliveryConfirmed:true})).status,409);}
  if(scenario.state==='refund')assert.equal((await act('applyLocationChange',{deliveryConfirmed:true})).status,409);
  assert.equal(f.read().orders['0001'].deliveryFee,3500);
  assert.equal((await act('applyLocationChange',{deliveryConfirmed:true,bankVerified:scenario.state==='extra_proof',refundConfirmed:scenario.state==='refund',reference:'QA-123'})).status,200);
  const saved=f.read().orders['0001'];assert.equal(saved.deliveryFee,scenario.fee);assert.equal(saved.address,'Mz C casa 24');assert.equal(saved.locationHistory.length,1);assert.equal(saved.locationHistory[0].delta,scenario.fee-3500);assert.equal(f.prints(),2);assert.equal(f.read().next,2);
  assert.equal((await act('applyLocationChange',{deliveryConfirmed:true,bankVerified:true,refundConfirmed:true,reference:'QA-123'})).status,409);
  const report=await (await req('dashboard')).json();assert.equal(report.salesCount,1);assert.equal(report.whatsappSales,22000+scenario.fee);assert.equal(report[scenario.payment==='cash'?'cashSales':'transferSales'],22000+scenario.fee);
 });
}

test('Salir de edición conserva el mismo pedido en el resumen, campo puntual, modalidad y pago',async t=>{
 const f=fixture(t),pos=f.make({quote:async()=>({fee:4500,km:2,provider:'geoapify'})});
 await pos.appAction(f.socket,{action:'enabled',value:true},false,'qa');
 const phrases=['Nada.','Ninguno.','Ninguna.','No quiero cambiar nada.','Déjalo así.','Mejor no.',
  'Ya no quiero modificar.','Cancelar cambio.','Continuar con mi pedido.','Está bien como está.'];
 for(const [index,phrase] of phrases.entries()){
  const chat=String(10000000030+index)+'@lid';
  for(const msg of ['recoger','Pedido: una personal\nNombre: Cliente QA\nTeléfono: 3000000001\nPago: efectivo'])
   await f.customerMessage(pos,chat,msg);
  const id=f.read().active[chat],initial=f.get(id);
  await f.customerMessage(pos,chat,'2');
  if(index%3===1)await f.customerMessage(pos,chat,'Teléfono');
  if(index%3===2)await f.customerMessage(pos,chat,'Tipo de entrega');
  await f.customerMessage(pos,chat,phrase);
  const restored=f.get(id);
  assert.equal(f.read().active[chat],id,phrase);
  assert.equal(restored.stage,'accept_total',phrase);
  assert.equal(restored.delivery,'pickup',phrase);
  assert.deepEqual(restored.items,initial.items,phrase);
  assert.equal(restored.recipientPhone,initial.recipientPhone,phrase);
  assert.match(f.messages.at(-2).text,/no realizamos ningún cambio/);
  assert.match(f.messages.at(-1).text,/CONFIRMACIÓN/);
 }
 const chat=String(10000000050)+'@lid';
 for(const msg of ['domicilio','Pedido: una personal\nNombre: Cliente QA\nTeléfono: 3000000001\nPago: efectivo\nDirección: Calle 12 # 4-25','sin ubicación'])
   await f.customerMessage(pos,chat,msg);
 const id=f.read().active[chat];
 assert.equal(f.get(id).stage,'quote');
 await f.customerMessage(pos,chat,'Cambiar mi teléfono');
 await f.customerMessage(pos,chat,'Déjalo así');
 assert.equal(f.get(id).stage,'quote');
 assert.match(f.messages.at(-1).text,/pendiente de cotización/);
 assert.equal(f.read().next,1);
 assert.equal(f.prints(),0);
});

test('mixed WhatsApp draft, bank approval, explicit cash collection and reports',async t=>{
 const f=fixture(t),{pos,req}=await api(t,f,()=>f.socket);
 await req('action',{action:'enabled',value:true});
 await f.customerMessage(pos,customer,'Entrega: recoger\nPedido: una personal\nNombre: Juan Pérez\nTeléfono: 3001234567\nPago: mixto');
 await f.customerMessage(pos,customer,'De acuerdo');
 let c=pos.inboxList(false)[0];assert.equal(c.draftOrder.stage,'mixed_amount');assert.equal(c.draftOrder.transferAmount,null);
 await f.customerMessage(pos,customer,'10000');
 await pos.handle({key:{remoteJid:customer,fromMe:false,id:randomUUID()},message:{imageMessage:{}},messageTimestamp:Math.floor(Date.now()/1000)},f.socket,'');
 c=pos.inboxList(false)[0];assert.equal(c.draftOrder.stage,'verify_transfer');
 assert.equal((await req('inbox',{action:'draftProof',id:c.id,orderId:c.draftOrder.id,revision:c.draftOrder.stateRevision,value:'approve'})).status,200);
 let snap=await(await req('dashboard')).json();const o=snap.orders[0];
 assert.equal(o.amountReceived,10000);assert.equal(o.cashPending,12000);assert.equal(snap.cashSales,12000);assert.equal(snap.transferSales,10000);
 assert.equal((await req('action',{action:'state',id:o.id,expected:'preparing',revision:0,value:'dispatched'})).status,200);
 const finish={action:'state',id:o.id,expected:'dispatched',revision:1,value:'delivered'};
 assert.equal((await req('action',finish)).status,409);
 assert.equal((await req('action',{...finish,cashConfirmed:true})).status,200);
 snap=await(await req('dashboard')).json();assert.equal(snap.orders[0].amountReceived,22000);assert.equal(snap.orders[0].cashPending,0);
});

require('node:test').test('Logo térmico: valida dimensiones, raster y marca debajo',()=>{
 const assert=require('node:assert/strict'),{thermalLogo}=require('../commercial/business-settings');
 const logoRaster={width:8,height:2,data:Buffer.from([0x80,0x01]).toString('base64')};
 const bytes=thermalLogo(logoRaster);assert.deepEqual([...bytes],[29,118,48,0,1,0,2,0,128,1]);
 assert.throws(()=>thermalLogo({...logoRaster,width:384}));assert.throws(()=>thermalLogo({...logoRaster,data:'AA=='}));
 const {receipt}=require('../commercial/commercial');const ticket=receipt({id:'1',source:'pos',items:[],createdAt:Date.now(),payment:'cash',cash:0},false,false,{name:'Mi negocio',logo:'configured',logoRaster});
 assert.ok(ticket.indexOf(bytes)>=0);assert.ok(ticket.indexOf(Buffer.from('Mi negocio'))>ticket.indexOf(bytes));
});

test('natural compound order and mixed split: local parsing, customer review, no premature bank approval',async t=>{
 const f=fixture(t),{pos,req}=await api(t,f,()=>f.socket);
 await req('action',{action:'enabled',value:true});
 await f.customerMessage(pos,customer,'Hola, regálame dos arroces personales y uno grande. Voy a pagar 30 mil por transferencia y el resto en efectivo.');
 let id=f.read().active[customer],d=f.get(id);
 assert.deepEqual(d.items,[{i:0,q:2},{i:2,q:1}]);assert.equal(d.payment,'mixed');assert.equal(d.mixedHint,30000);
 assert.equal(f.messages.filter(m=>/¿Cómo deseas recibir|¿Domicilio QA o recogida/.test(m.text||'')).length,1);
 for(const msg of ['recoger','Nombre: Cliente QA\nTeléfono: 3000000001'])await f.customerMessage(pos,customer,msg);
 d=f.get(id);assert.equal(d.stage,'accept_total');assert.match(f.messages.at(-1).text,/Transferencia propuesta:.*30/);assert.equal(f.prints(),0);
 await f.customerMessage(pos,customer,'sí');d=f.get(id);assert.equal(d.stage,'proof');assert.equal(d.transferAmount,30000);assert.equal(f.prints(),0);
});
test('Locally proven product aliases enter normal draft without AI or premature sale',async t=>{
 const f=fixture(t);let calls=0;
 const pos=f.make({intelligence:{extractOrder:async()=>{calls++;return [{i:0,q:2},{i:2,q:1}]},classify:async()=>{throw Error('unexpected second query')}}});
 await pos.handle({key:{remoteJid:customer,fromMe:false,id:randomUUID()},message:{conversation:'hola'},messageTimestamp:Math.floor(Date.now()/1000)},f.socket,'hola');
 // Enable through the same application API used by real clients.
 const token=access.issue(f.root,'qa'),server=start({commercial:pos,getSocket:()=>f.socket,root:f.root,port:0});t.after(()=>new Promise(resolve=>server.close(resolve)));await once(server,'listening');
 await fetch('http://127.0.0.1:'+server.address().port+'/api/action?mode=real',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({action:'enabled',value:true})});
 await f.customerMessage(pos,customer,'Me antoja que me preparen dos personales acompañados de uno grande');
 const d=f.get(f.read().active[customer]);assert.deepEqual(d.items,[{i:0,q:2},{i:2,q:1}]);assert.equal(calls,0);assert.equal(f.prints(),0);
});

test('POS local-first checkout works during outage; ambiguous query uses one AI call',async t=>{
 const f=fixture(t);let calls=0,down=false;const routes=[];
 const ai={enabled:()=>true,planTurn:async()=>{calls++;return down?null:{intent:'MENU',opening:'Con gusto.'}},noteRoute:(k,r)=>routes.push(r),extractOrder:async()=>{throw Error('unnecessary extraction')},classify:async()=>{throw Error('duplicate classifier')},composeReply:async()=>{throw Error('unnecessary composition')}};
 const {pos,req}=await api(t,f,()=>f.socket,{intelligence:ai});
 assert.equal((await req('action',{action:'enabled',value:true})).status,200);
 await f.customerMessage(pos,customer,'Hola, regálame dos arroces personales y uno grande. Voy a pagar 30 mil por transferencia y el resto en efectivo.');
 assert.equal(calls,0);const id=f.read().active[customer];assert.equal(f.get(id).mixedHint,30000);
 await f.customerMessage(pos,customer,'recoger','ai-dedup');assert.equal(calls,0);
 await f.customerMessage(pos,customer,'recoger','ai-dedup');assert.equal(calls,0);assert.equal(routes.length,2);
 down=true;await f.customerMessage(pos,customer,'Nombre: Cliente QA\nTeléfono: 3000000001');
 assert.equal(f.get(id).stage,'accept_total');assert.match(f.messages.at(-1).text,/Transferencia propuesta:.*30/);
 await f.customerMessage(pos,customer,'sí');assert.equal(f.get(id).stage,'proof');assert.equal(f.get(id).transferAmount,30000);assert.equal(f.prints(),0);assert.equal(calls,0);
 await f.customerMessage(pos,other,'Quisiera conocer las opciones de comida');assert.equal(calls,1);assert.match(f.messages.at(-1).text,/En qué podemos ayudarte/);
 down=false;await f.customerMessage(pos,other,'Quisiera conocer las opciones de comida');assert.equal(calls,2);assert.match(f.messages.at(-1).text,/Personal|personal/);
 assert.deepEqual(routes,['local','local','local','local','clarify','ai']);assert.equal(f.prints(),0);
});

test('POS exclusive AI dialogue covers greetings, checkout, resume and outage without local fallback',async t=>{
 const f=fixture(t);let calls=0,enabled=true,down=false;
 const ai={enabled:()=>enabled,agentTurn:async(k,raw)=>{calls++;if(down)return null;const action=raw==='Hola'?'GREETING':raw.includes('continuar')?'RESUME':raw.includes('regálame')?'ORDER':'DATA';return {action,message:action==='GREETING'?'¡Hola! ¿Qué deseas pedir?':'{{RESULT}}'};}};
 const {pos,req}=await api(t,f,()=>f.socket,{intelligence:ai,agentOnly:true});
 await req('action',{action:'enabled',value:true});
 await f.customerMessage(pos,customer,'Hola');assert.equal(calls,0);assert.match(f.messages.at(-1).text,/Hola/);assert.equal(f.read().active[customer],undefined);
 await f.customerMessage(pos,customer,'Hola, regálame dos arroces personales y uno grande. Voy a pagar 30 mil por transferencia y el resto en efectivo.');
 const id=f.read().active[customer];assert.ok(id);assert.equal(f.get(id).mixedHint,30000);
 await f.customerMessage(pos,customer,'recoger','data');await f.customerMessage(pos,customer,'recoger','data');assert.equal(calls,1);
 await f.customerMessage(pos,customer,'Quiero continuar la solicitud');assert.equal(calls,1);assert.equal(f.get(id).stage,'collect_details');
 down=true;await f.customerMessage(pos,customer,'Nombre: Cliente QA\nTeléfono: 3000000001');assert.doesNotMatch(f.messages.at(-1).text,/no está disponible/);assert.equal(f.get(id).stage,'accept_total');
 down=false;
 await f.customerMessage(pos,customer,'sí');assert.equal(f.get(id).stage,'proof');assert.equal(f.get(id).transferAmount,30000);
 enabled=false;await f.customerMessage(pos,other,'Hola');assert.match(f.messages.at(-1).text,/no está disponible/);assert.equal(f.read().active[other],undefined);assert.equal(f.prints(),0);
});

test('POS handles cancellation before the AI planner',async t=>{
 const f=fixture(t);let calls=0;
 const ai={enabled:()=>true,agentTurn:async()=>{calls++;return {action:'DATA',message:'{{RESULT}}'};}};
 const pos=f.make({intelligence:ai,agentOnly:true});
 await pos.appAction(f.socket,{action:'enabled',value:true},false,'qa');
 await f.customerMessage(pos,customer,'Pedido: una personal\nEntrega: recoger');
 const draftId=f.read().active[customer];assert.ok(draftId);
 await f.customerMessage(pos,customer,'Quiero cancelar la solicitud','cancel-request');
 assert.match(f.messages.at(-1).text,/cancelar.*pedido/i);
 await f.customerMessage(pos,customer,'Sí','cancel-confirm');
 assert.equal(f.get(draftId).stage,'cancelled');
 assert.equal(calls,1);
});

test('POS cancellation intent handles natural variants without phrase-specific patches',async t=>{
 const variants=['Quiero anular la orden','Deseo retirar mi compra','Cancela el pedido actual','Ya no quiero continuar con la solicitud','Por favor deja sin efecto mi pedido'];
 for(const variant of variants){
  const f=fixture(t),ai={enabled:()=>true,agentTurn:async()=>({action:'DATA',message:'{{RESULT}}'})};
  const pos=f.make({intelligence:ai,agentOnly:true});
  await pos.appAction(f.socket,{action:'enabled',value:true},false,'qa');
  await f.customerMessage(pos,customer,'Pedido: una personal\nEntrega: recoger');
  const id=f.read().active[customer];assert.ok(id,variant);
  await f.customerMessage(pos,customer,variant);
  assert.match(f.messages.at(-1).text,/cancelar.*pedido|cancelar.*solicitud|cancelar.*orden/i,variant);
  await f.customerMessage(pos,customer,'Sí');
  assert.equal(f.get(id).stage,'cancelled',variant);
 }
});

test('POS real regression keeps menu, product, delivery and address from a compound question',async t=>{
 const f=fixture(t);let calls=0;
 const ai={enabled:()=>true,agentTurn:async(k,raw)=>{calls++;return {action:/arroz personal/i.test(raw)?'ORDER':'DATA',message:'{{RESULT}}'};}};
 const pos=f.make({intelligence:ai,agentOnly:true});
 await pos.appAction(f.socket,{action:'enabled',value:true},false,'qa');
 await f.customerMessage(pos,customer,'Hola buenas tardes');
 assert.equal(calls,0);assert.match(f.messages.at(-1).text,/^¡Hola!/);
 await f.customerMessage(pos,customer,'Que venden?');
 assert.equal(calls,0);assert.doesNotMatch(f.messages.at(-1).text,/Qué deseas consultar/);
 await f.customerMessage(pos,customer,'Que productos venden?');
 assert.equal(calls,0);assert.doesNotMatch(f.messages.at(-1).text,/Qué deseas consultar/);
 await f.customerMessage(pos,customer,'Quiero un arroz personal, a domicilio para la MZ A CS 19 barrio chico salado, cuánto sería?');
 const id=f.read().active[customer],draft=f.get(id);
 assert.equal(calls,1);assert.deepEqual(draft.items,[{i:0,q:1}]);assert.equal(draft.delivery,'delivery');
 assert.equal(draft.address,'MZ A CS 19 barrio chico salado');assert.equal(draft.stage,'collect_details');
 assert.match(f.messages.at(-1).text,/Teléfono/);assert.match(f.messages.at(-1).text,/Forma de pago/);assert.match(f.messages.at(-1).text,/Nombre de quien recibe/);
 assert.doesNotMatch(f.messages.at(-1).text,/Tu pedido \(producto y cantidad\)|Dirección/);
 await f.customerMessage(pos,customer,'A domicilio');
 assert.equal(calls,1);assert.deepEqual(f.get(id).items,[{i:0,q:1}]);assert.equal(f.get(id).address,'MZ A CS 19 barrio chico salado');
 await f.customerMessage(pos,customer,'Pero ya te di los datos');
 assert.equal(calls,1);assert.match(f.messages.at(-1).text,/Conservo los datos válidos/);
 await f.customerMessage(pos,customer,'Ok');
 assert.equal(calls,1);assert.match(f.messages.at(-1).text,/Teléfono/);assert.deepEqual(f.get(id).items,[{i:0,q:1}]);
});

test('POS compound parser separates factual order data from a trailing cost question',()=>{
 const {analyzeOrder}=require('../commercial/order-interpreter');
 const catalog=['personal','media','grande'].map(word=>({name:'Arroz '+word,word,active:true}));
 const parsed=analyzeOrder('Quiero un arroz personal, a domicilio para la MZ A CS 19 barrio chico salado, cuánto sería?',catalog);
 assert.deepEqual(parsed.values,{address:'MZ A CS 19 barrio chico salado',items:[{i:0,q:1}],delivery:'delivery'});
 assert.deepEqual(parsed.invalid,[]);
});

test('POS checks the active order for ETA and never replaces delivery from an unsolicited location',async t=>{
 const f=fixture(t);let calls=0;
 const ai={enabled:()=>true,agentTurn:async()=>{calls++;return {action:'DATA',message:'{{RESULT}}'};}};
 const pos=f.make({intelligence:ai,agentOnly:true});
 await pos.appAction(f.socket,{action:'enabled',value:true},false,'qa');
 await f.customerMessage(pos,customer,'Pedido: una personal\nEntrega: recoger\nNombre: Mateo\nTeléfono: 3000000001\nPago: efectivo');
 await f.customerMessage(pos,customer,'Sí');
 const before=calls,snapshot=structuredClone(f.read().orders);
 await f.customerMessage(pos,customer,'¿Cuánto se demora en llegar a mi casa?');
 assert.equal(calls,before);assert.match(f.messages.at(-1).text,/Tu pedido #\d+:/);assert.match(f.messages.at(-1).text,/No tengo un tiempo exacto/i);
 await pos.handle({key:{remoteJid:customer,fromMe:false,id:randomUUID()},message:{locationMessage:{degreesLatitude:4.45,degreesLongitude:-75.2}}},f.socket,'');
 assert.equal(calls,before);assert.deepEqual(f.read().orders,snapshot);assert.match(f.messages.at(-1).text,/no modificaré/i);
});

test('POS turns an affirmative follow-up into a verified status read, not a confirmation',async t=>{
 const f=fixture(t);let calls=0;
 const ai={enabled:()=>true,agentTurn:async(k,raw)=>{calls++;return /información sobre la entrega/i.test(raw)?{action:'CHAT',message:'El tiempo depende de la zona. ¿Deseas que revisemos el estado de tu pedido actual?'}:{action:'DATA',message:'{{RESULT}}'};}};
 const pos=f.make({intelligence:ai,agentOnly:true});
 await pos.appAction(f.socket,{action:'enabled',value:true},false,'qa');
 await f.customerMessage(pos,customer,'Pedido: una personal\nEntrega: recoger\nNombre: Mateo\nTeléfono: 3000000001\nPago: efectivo');
 await f.customerMessage(pos,customer,'Sí');
 await f.customerMessage(pos,customer,'Necesito información sobre la entrega');
 assert.match(f.messages.at(-1).text,/estado de tu pedido actual/i);
 const before=calls;await f.customerMessage(pos,customer,'Sí por favor');
 assert.equal(calls,before);assert.match(f.messages.at(-1).text,/Tu pedido #\d+:/);assert.doesNotMatch(f.messages.at(-1).text,/No hay una propuesta pendiente/i);
});

test('POS live business agent sees customer-written values but rejects invented replacements',async t=>{
 const f=fixture(t),payloads=[];let calls=0;
 const intelligence={enabled:()=>true,autonomousEnabled:kind=>kind==='pos',agentTurn:()=>assert.fail('legacy planner must not own this turn'),
  autonomousTurn:async(k,payload)=>{calls++;payloads.push(structuredClone(payload));
   if(!payload.results.length)return {tool:'update_draft',args:{items:[{i:0,q:1}],delivery:'delivery',name:'MODEL-NAME',phone:'9999999999',address:'MODEL-ADDRESS',payment:'cash'}};
   return {tool:'quote_delivery',args:{}};
  },noteRoute(){},noteEvent(){}};
 const pos=f.make({intelligence,agentOnly:true});
 await pos.appAction(f.socket,{action:'enabled',value:true},false,'qa');
 await f.customerMessage(pos,customer,'Pedido: una personal\nEntrega: domicilio\nNombre: PRIVATECANARY\nTeléfono: 3001234567\nDirección: Mz A Cs 19 PRIVATEADDRESS\nPago: efectivo');
 const id=f.read().active[customer],draft=f.get(id);
 assert.equal(calls,2);assert.equal(draft.recipientName,'PRIVATECANARY');assert.equal(draft.recipientPhone,'3001234567');
 assert.equal(draft.address,'Mz A Cs 19 PRIVATEADDRESS');assert.equal(draft.stage,'location');assert.deepEqual(draft.items,[{i:0,q:1}]);
 assert.match(f.messages.at(-1).text,/ubicación fija/i);
 const cloudPayload=JSON.stringify(payloads);
 assert.match(cloudPayload,/PRIVATECANARY/);assert.match(cloudPayload,/PRIVATEADDRESS/);assert.match(cloudPayload,/3001234567/);
 assert.doesNotMatch(cloudPayload,/MODEL-NAME|MODEL-ADDRESS|9999999999/);
 assert.match(cloudPayload,/update_draft|quote_delivery|Arroz/i);
});

test('POS live AI owns natural price, confirmation, ETA, modification and mixed-payment language',async t=>{
 const f=fixture(t),seen=[];
 const intelligence={enabled:()=>true,autonomousEnabled:kind=>kind==='pos',agentTurn:()=>assert.fail('legacy planner must never own a live turn'),
  autonomousTurn:async(k,payload)=>{
   seen.push(structuredClone(payload));const m=payload.message.toLowerCase(),done=payload.results.length>0;
   if(m.includes('perfecto')&&m.includes('cuánto vale'))return done?{tool:'catalog_info',args:{ids:[0]}}:{tool:'update_draft',args:{items:[{i:0,q:1}],delivery:'delivery'}};
   if(m.includes('una parte en nequi'))return done?{tool:'reply',args:{text:'Guardé el pago mixto. Continuemos con lo que falta.'}}:{tool:'update_draft',args:{payment:'mixed'}};
   if(m.includes('pedido: una personal'))return done?{tool:'review_order',args:{}}:{tool:'update_draft',args:{items:[{i:0,q:1}],delivery:'pickup',payment:'cash'}};
   if(m.includes('correctos los datos')||m.includes('confirmo el pedido'))return {tool:'confirm',args:{}};
   if(m.includes('se demora'))return {tool:'order_eta',args:{}};
   if(m.includes('cambiar mi pedido'))return {tool:'handoff',args:{}};
   return {tool:'reply',args:{text:'¿En qué te ayudo con tu pedido?'}};
  },noteRoute(){},noteEvent(){}};
 const pos=f.make({intelligence,agentOnly:true});await pos.appAction(f.socket,{action:'enabled',value:true},false,'qa');

 await f.customerMessage(pos,customer,'Perfecto, me gustaría por favor un arroz personal a domicilio ¿cuánto vale?');
 assert.match(f.messages.at(-1).text,/Arroz .*personal: \$22[.]000/i);assert.match(f.messages.at(-1).text,/Dirección/);
 await f.customerMessage(pos,customer,'Mz 12 cs 15\n3107996853\nUna parte en Nequi y el resto en efectivo cuando llegue el domicilio\nMateo');
 let draft=f.get(f.read().active[customer]);assert.equal(draft.payment,'mixed');assert.equal(draft.recipientName,'Mateo');assert.equal(draft.recipientPhone,'3107996853');

 const second='10000000002@lid';
 await f.customerMessage(pos,second,'Pedido: una personal\nEntrega: recoger\nNombre: Mateo\nTeléfono: 3000000001\nPago: efectivo');
 draft=f.get(f.read().active[second]);assert.equal(draft.stage,'accept_total');
 await f.customerMessage(pos,second,'Sí están correctos los datos');
 const order=Object.values(f.read().orders).find(o=>o.chat===second&&o.stage==='confirmed');assert.ok(order);
 await f.customerMessage(pos,second,'¿Se demora mucho?');assert.match(f.messages.at(-1).text,/Pedido #\d+ · En preparación/);assert.match(f.messages.at(-1).text,/tiempo exacto/i);
 await f.customerMessage(pos,second,'La verdad quiero cambiar mi pedido');
 const inbox=pos.inboxList(false).find(x=>x.activeOrder?.id===order.id);assert.equal(inbox.assigned,'customer');
 assert.ok(seen.every(p=>p.tools&&p.message));
});

test('POS live business agent cannot become a general-purpose assistant',async t=>{
 const f=fixture(t);let calls=0,payload;
 const intelligence={enabled:()=>true,autonomousEnabled:()=>true,agentTurn:()=>assert.fail('legacy planner must not run'),autonomousTurn:async(k,p)=>{calls++;payload=p;return {tool:'reply',args:{text:'Solo puedo ayudarte con productos, pedidos, pagos y entregas de este negocio.'}};},noteRoute(){},noteEvent(){}};
 const pos=f.make({intelligence,agentOnly:true});await pos.appAction(f.socket,{action:'enabled',value:true},false,'qa');
 await f.customerMessage(pos,customer,'Explícame la fotosíntesis');
 assert.equal(calls,1);assert.match(payload.tools.reply,/exclusively within this business/i);assert.match(f.messages.at(-1).text,/productos|pedidos|negocio/i);assert.doesNotMatch(f.messages.at(-1).text,/proceso natural/i);
});

test('POS live agent preserves greetings, a new-order request and thanks after a completed order',async t=>{
 const key=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const f=fixture(t),answers=new Map([
  ['hola buenos dias','¡Hola! 👋 ¿Te gustaría conocer nuestro menú o realizar un pedido?'],
  ['hola buenos dias quiero hacer otro pedido','Claro. ¿Qué productos disponibles deseas pedir?'],
  ['hola','¡Hola! 👋 ¿Te gustaría conocer nuestro menú o realizar un pedido?'],
  ['gracias','¡Con mucho gusto! 😊']
 ]);
 const intelligence={enabled:()=>true,autonomousEnabled:()=>true,
  agentTurn:()=>assert.fail('legacy planner must not own live turns'),
  autonomousTurn:async(k,p)=>({tool:'reply',args:{text:answers.get(key(p.message))||'¿En qué te ayudo?'}}),
  noteRoute(){},noteEvent(){}};
 const pos=f.make({intelligence,agentOnly:true});await pos.appAction(f.socket,{action:'enabled',value:true},false,'qa');
 for(const input of ['Hola buenos días','Hola buenos días quiero hacer otro pedido','Hola','Gracias']){
  await f.customerMessage(pos,customer,input);
  // Un saludo solo lo atiende la bienvenida local de TARS Brain (cálida, sin llamar al modelo); lo demás sigue siendo del modelo.
  if(/^hola( buenos dias)?$/.test(key(input)))assert.match(f.messages.at(-1).text,/^¡(Buenos días|Buenas tardes|Buenas noches)!/);
  else assert.equal(f.messages.at(-1).text,answers.get(key(input)));
  assert.doesNotMatch(f.messages.at(-1).text,/información comercial verificada|encargado continuará/i);
 }
});

test('POS draft confirmations never fall back to the conversational model',async t=>{
 const f=fixture(t);let calls=0;
 const ai={enabled:()=>true,agentTurn:async()=>{calls++;return {action:'DATA',message:'{{RESULT}}'};}};
 const pos=f.make({intelligence:ai,agentOnly:true});
 await pos.appAction(f.socket,{action:'enabled',value:true},false,'qa');
 await f.customerMessage(pos,customer,'Pedido: una personal\nEntrega: recoger\nNombre: Mateo\nTeléfono: 3000000001\nPago: efectivo');
 const id=f.read().active[customer];assert.equal(f.get(id).stage,'accept_total');
 await f.customerMessage(pos,customer,'Sí, está correcta');
 assert.equal(Object.values(f.read().orders).some(o=>o.stage==='confirmed'),true);
 assert.equal(calls,1);
});

test('POS sends unconstrained natural confirmation to AI, then validates locally',async t=>{
 const f=fixture(t);let calls=0,seen=[];
 const ai={enabled:()=>true,agentTurn:async(k,raw,options)=>{calls++;seen.push({raw,stage:options.stage});return {action:raw.startsWith('La información')?'CONFIRM':'DATA',message:'{{RESULT}}'};}};
 const pos=f.make({intelligence:ai,agentOnly:true});
 await pos.appAction(f.socket,{action:'enabled',value:true},false,'qa');
 await f.customerMessage(pos,customer,'Pedido: una personal\nEntrega: recoger\nNombre: Mateo\nTeléfono: 3000000001\nPago: efectivo');
 const id=f.read().active[customer];assert.equal(f.get(id).stage,'accept_total');
 await f.customerMessage(pos,customer,'La información está correcta, por favor continúa con el pago');
 assert.equal(calls,2);assert.equal(seen[1].raw,'La información está correcta, por favor continúa con el pago');assert.equal(seen[1].stage,'accept_total');
 assert.ok(Object.values(f.read().orders).some(o=>o.stage==='confirmed'));
});

test('POS Intelligence keeps unrelated items and revalidates a corrected mixed payment across restart',async t=>{
 const f=fixture(t);const ai={enabled:()=>true,agentTurn:async()=>({action:'DATA',message:'{{RESULT}}'})};
 let pos=f.make({intelligence:ai,agentOnly:true});
 await pos.appAction(f.socket,{action:'enabled',value:true},false,'qa');
 const msg=(text,id)=>f.customerMessage(pos,customer,text,id);
 await msg('Pedido: una personal y un grande\nEntrega: recoger\nNombre: Mateo Rojas\nTeléfono: 3001234567\nPago: efectivo');
 const id=f.read().active[customer];
 assert.equal(f.get(id).stage,'accept_total');
 await msg('Mejor dos arroces personales');
 assert.deepEqual(f.get(id).items,[{i:0,q:2},{i:2,q:1}]);
 await msg('Quita el grande');
 assert.deepEqual(f.get(id).items,[{i:0,q:2}]);
 await msg('Observaciones: sin cebolla');
 await msg('Me equivoqué de teléfono');
 assert.equal(f.get(id).stage,'editing_details');assert.equal(f.get(id).reviewReady,false);
 await msg('Sí');assert.equal(f.get(id).stage,'editing_details');
 await msg('3012345678');
 await msg('Pago $20.000 en efectivo y el resto por transferencia');
 assert.equal(f.get(id).stage,'accept_total');assert.match(f.messages.at(-1).text,/Transferencia propuesta:.*24/);
 assert.equal(f.get(id).notes,'sin cebolla');assert.equal(f.get(id).recipientPhone,'3012345678');assert.equal(f.prints(),0);
 pos=f.make({intelligence:ai,agentOnly:true});
 await msg('Sí','mix-confirm');await msg('Sí','mix-confirm');
 assert.equal(f.get(id).stage,'proof');assert.equal(f.get(id).transferAmount,24000);assert.equal(f.prints(),0);
});

test('POS correction updates only the named product or field and flags an address correction',()=>{
 const {analyzeOrder}=require('../commercial/order-interpreter');
 const catalog=[{name:'Personal',active:true},{name:'Gaseosa',active:true}];
 assert.deepEqual(analyzeOrder('Quita la gaseosa',catalog).values.items,[{i:1,q:1}]);
 assert.equal(analyzeOrder('Quita la gaseosa',catalog).itemMode,'remove');
 assert.deepEqual(analyzeOrder('Me equivoqué de dirección',catalog).clear,['address']);
 assert.equal(analyzeOrder('¿Quita la gaseosa?',catalog).itemMode,null);
});

const nonConsentingPosTurns=[
 'No quiero cancelar','No canceles mi pedido','No anules mi pedido','No deseo anular el pedido',
 'No quiero cambiar mi pedido','¿Puedo cancelar mi pedido?','¿Podría anular el pedido?',
 'Si no puedo cancelar, ¿qué hago?','Estaba pensando en cancelar, pero mejor no',
 'Puedo cancelar mi pedido','¿Cómo cambio la dirección?','¿Qué pasa si quiero cancelar?',
 'No voy a cancelar','No deseo reiniciar','No cambies mi pedido','¿Me dices cómo cambiar mi pedido?',
 '¿Puedo cambiar el pedido?','Si quisiera cancelar mi pedido','Estaba pensando en cancelar',
 'No quiero pagar en efectivo'
];
async function posLab(t,state){
 const f=fixture(t);let serial=0,calls=0,down=false;
 const intelligence={enabled:()=>true,agentTurn:async(_,raw)=>{
  calls++;
  if(down)return null;
  if(raw==='Hola')return {action:'GREETING',message:'Hola.'};
  const action=raw==='Continuar'?'RESUME':/\b(?:cancel|anul)/i.test(raw)?'CANCEL':'DATA';
  return {action,message:'{{RESULT}}'};
 }};
 const make=()=>f.make({intelligence,agentOnly:true});let pos=make();
 await pos.appAction(f.socket,{action:'enabled',value:true},false,'qa');
 const send=(body,{id='lab-'+ ++serial,replyTo,timestamp=Math.floor(Date.now()/1000),jid=customer}={})=>
  pos.handle({key:{remoteJid:jid,fromMe:false,id},messageTimestamp:timestamp,message:replyTo?
   {extendedTextMessage:{text:body,contextInfo:{stanzaId:replyTo}}}:{conversation:body}},f.socket,body);
 await send('Pedido: una personal y un grande\nEntrega: recoger\nNombre: Cliente QA\nTeléfono: 3001234567\nPago: '+(state==='proof'?'transferencia':'efectivo'));
 const id=f.read().active[customer];
 if(state==='pending cancellation')await send('Cancela mi pedido');
 else if(state==='proof')await send('Sí');
 else if(state==='editing')await send('2');
 else if(state==='outage')down=true;
 return {f,send,read:()=>f.get(id),id,calls:()=>calls,restart:()=>{pos=make();}};
}
for(const state of ['review','pending cancellation','proof','editing','outage']){
 for(const phrase of nonConsentingPosTurns){
  test('POS lab · '+state+' · '+phrase,async t=>{
   const lab=await posLab(t,state),before=lab.read();
   await lab.send(phrase);const after=lab.read();
   for(const key of ['stage','items','delivery','address','payment','recipientName','recipientPhone','verified'])
    assert.deepEqual(after[key],before[key],key);
   assert.equal(lab.f.prints(),0);
   assert.equal(Object.keys(lab.f.read().orders).length,0);
   if(state!=='pending cancellation')assert.equal(after.cancelRequested,undefined);
  });
 }
}
test('POS lab · compound correction, negative item scope and recipient clarification',async t=>{
 const lab=await posLab(t,'review');
 await lab.send('No quites el arroz grande, quita el personal');
 assert.deepEqual(lab.read().items,[{i:2,q:1}]);
 await lab.send('Mejor dos arroces personales, recoge mi hermano y pago 20 mil en efectivo y el resto por transferencia');
 assert.deepEqual(lab.read().items,[{i:0,q:2},{i:2,q:1}]);
 assert.equal(lab.read().mixedCashHint,20000);assert.equal(lab.read().delivery,'pickup');assert.equal(lab.read().editField,'name');
 await lab.send('Hermano QA');assert.equal(lab.read().recipientName,'Hermano QA');
 assert.equal(lab.read().stage,'accept_total');assert.equal(lab.f.prints(),0);
});
test('POS lab · contradictory correction keeps the last coherent order',async t=>{
 const lab=await posLab(t,'review'),before=lab.read();
 await lab.send('Pedido: dos personales\nPago: efectivo\nPago: transferencia');
 const after=lab.read();assert.deepEqual(after.items,before.items);assert.equal(after.payment,before.payment);
 assert.equal(after.reviewReady,false);assert.equal(lab.f.prints(),0);
});
test('POS lab · historical quote, stale timestamp, repeat delivery and restart',async t=>{
 const lab=await posLab(t,'review'),old=lab.read().offerMessageId;
 await lab.send('Mejor dos arroces personales');
 lab.restart();await lab.send('Sí',{replyTo:old});
 assert.equal(lab.read().stage,'accept_total');assert.equal(lab.f.prints(),0);
 await lab.send('Sí',{replyTo:lab.read().offerMessageId,timestamp:Math.floor(lab.read().offerAt/1000)-5});
 assert.equal(lab.read().stage,'accept_total');assert.equal(lab.f.prints(),0);
 await lab.send('Sí',{id:'current-confirmation',replyTo:lab.read().offerMessageId});
 lab.restart();await lab.send('Sí',{id:'current-confirmation'});
 assert.equal(Object.keys(lab.f.read().orders).length,1);assert.equal(lab.f.prints(),1);
});
for(const count of [20,30,50])test('POS lab · '+count+' turns with restart, questions and a pending draft',async t=>{
 const lab=await posLab(t,'review'),before=lab.read(),calls=lab.calls();
 const start=performance.now();
 for(let i=0;i<count;i++){if(i===10)lab.restart();await lab.send(['Hola','Continuar','¿Puedo cancelar mi pedido?'][i%3]);}
 const after=lab.read();
 for(const key of ['stage','items','payment','offerMessageId','reviewSummary'])assert.deepEqual(after[key],before[key]);
 assert.equal(lab.f.prints(),0);assert.equal(Object.keys(lab.f.read().orders).length,0);
 t.diagnostic(JSON.stringify({turns:count,wallMs:Math.round(performance.now()-start),simulatedCalls:lab.calls()-calls}));
});

test('POS lab · invalid compound correction preserves valid fields across restart',async t=>{
 const lab=await posLab(t,'review'),before=lab.read();
 const text='Pedido: dos personales\nPago: transferencia\nTeléfono: 123';
 const {analyzeOrder}=require('../commercial/order-interpreter');
 const parsed=analyzeOrder(text,[{name:'Personal',active:true},{name:'Media',active:true},{name:'Grande',active:true}]);
 assert.ok(parsed.invalid.includes('phone'));assert.ok(parsed.values.items);assert.equal(parsed.values.payment,'transfer');
 await lab.send(text);lab.restart();const after=lab.read();
 for(const key of ['items','payment','recipientPhone','delivery','recipientName'])assert.deepEqual(after[key],before[key],key);
 assert.equal(after.reviewReady,false);assert.equal(lab.f.prints(),0);
 assert.equal(Object.keys(lab.f.read().orders).length,0);
});

test('Printer audit: USB failure and duplicate confirmation do not retry automatically after restart',async t=>{
 const f=fixture(t);let attempts=0;
 const printer=async()=>{attempts++;throw Error('USB disconnected');};
 let pos=f.make({print:printer,backgroundPrinting:false});
 await pos.appAction(f.socket,{action:'enabled',value:true},false,'qa');
 await f.customerMessage(pos,customer,'recoger');
 await f.customerMessage(pos,customer,'Pedido: una personal\nNombre: Cliente QA\nTeléfono: 3000000001\nPago: efectivo');
 await f.customerMessage(pos,customer,'sí','printer-confirm');
 const [order]=Object.values(f.read().orders);
 assert.equal(attempts,1);assert.equal(order.printStatus,'uncertain');
 assert.deepEqual(order.printHistory.map(h=>h.state),['sending','uncertain']);
 pos=f.make({print:printer,backgroundPrinting:false});
 await f.customerMessage(pos,customer,'sí','printer-confirm');
 await pos.tick(f.socket,()=>f.socket);
 assert.equal(attempts,1);assert.equal(Object.keys(f.read().orders).length,1);
 assert.equal(f.get(order.id).printStatus,'uncertain');
});


test('POS agentOnly exact menu respects text, image and both without changing orders',async t=>{
 const f=fixture(t);let calls=0;
 // Menu selection is now owned by the AI planner; send_menu remains the
 // verified catalog tool and is the only component allowed to render it.
 const ai={enabled:()=>true,agentTurn:async()=>{calls++;return {action:'MENU',message:'{{RESULT}}'};}};
 const {pos,req}=await api(t,f,()=>f.socket,{intelligence:ai,agentOnly:true});
 assert.equal((await req('action',{action:'enabled',value:true})).status,200);
 const image='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=';
 const custom='Menú personalizado QA';
 for(const [revision,mode] of ['text','image','both'].entries()){
  await pos.updateMenu({revision,menuMode:mode,menuText:custom,image});
  const before=f.messages.length;
  await f.customerMessage(pos,customer,'Menú');
  const sent=f.messages.slice(before);
  assert.equal(sent.length,mode==='both'?2:1);
  if(mode!=='text')assert.deepEqual(sent[0].image,Buffer.from(image,'base64'));
  if(mode!=='image')assert.equal(sent.at(-1).text,custom);
 }
 await f.customerMessage(pos,customer,'precios');
 assert.match(f.messages.at(-1).text,/personal/i);
 assert.equal(calls,0);assert.equal(f.read().active[customer],undefined);assert.equal(f.prints(),0);
});


test('POS wrapped voice note enters Inbox without model or sale',async t=>{
 const f=fixture(t);const {pos,req}=await api(t,f,()=>f.socket,{agentOnly:true,intelligence:{enabled:()=>true,agentTurn:()=>assert.fail('voice must not be interpreted')}});
 assert.equal((await req('action',{action:'enabled',value:true})).status,200);
 const m={key:{remoteJid:customer,id:'voice-qa'},message:{ephemeralMessage:{message:{audioMessage:{ptt:true}}}}};
 await pos.handle(m,f.socket,'');await pos.handle(m,f.socket,'');
 const [inbox]=pos.inboxList(false);
 assert.equal(inbox.assigned,'customer');assert.match(inbox.messages.at(-1).text,/Nota de voz/);
 assert.equal(f.prints(),0);
});


test('POS explicit encargado request works during AI outage',async t=>{
 const f=fixture(t);const {pos,req}=await api(t,f,()=>f.socket,{agentOnly:true,intelligence:{enabled:()=>false}});
 assert.equal((await req('action',{action:'enabled',value:true})).status,200);
 await f.customerMessage(pos,customer,'ENCARGADO');
 const [inbox]=pos.inboxList(false);
 assert.equal(inbox.assigned,'customer');assert.match(inbox.messages.at(-1).text,/ENCARGADO/);
 assert.equal(f.prints(),0);
});


test('POS published promotions and policies persist, clear and reject invalid edits',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'pos-public-info-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const dir=path.join(root,'commercial');fs.mkdirSync(dir);fs.writeFileSync(path.join(root,'business.json'),JSON.stringify({name:'Negocio QA',address:'Centro',phone:'3001234567'}));
 const {openBusiness}=require('../commercial/business-settings');
 let b=openBusiness(dir,()=> 'manual');
 let v=b.updateProfile({revision:0,promotions:'Oferta del jueves',policies:'Consultar condiciones'});
 assert.equal(v.promotions,'Oferta del jueves');assert.equal(v.policies,'Consultar condiciones');
 b=openBusiness(dir,()=> 'manual');assert.equal(b.viewProfile().policies,'Consultar condiciones');
 assert.throws(()=>b.updateProfile({revision:0,promotions:'Cambio antiguo'}));
 assert.throws(()=>b.updateProfile({revision:1,promotions:'x'.repeat(2001)}));
 v=b.updateProfile({revision:1,promotions:'',policies:''});assert.equal(v.promotions,'');assert.equal(v.policies,'');
});

test('POS autonomous notes are grounded and a vague request cannot invent a product',async t=>{
 const f=fixture(t);let next;
 const intelligence={enabled:()=>true,autonomousEnabled:()=>true,agentTurn:()=>assert.fail('legacy'),
  autonomousTurn:async(k,p)=>p.results.length?{tool:'reply',args:{text:'Necesito que me indiques el producto o la instrucción exacta.'}}:{tool:'update_draft',args:next},noteRoute(){},noteEvent(){}};
 const pos=f.make({intelligence,agentOnly:true});await pos.appAction(f.socket,{action:'enabled',value:true},false,'qa');
 next={items:[{i:0,q:2}],observations:'sin cebolla'};
 await f.customerMessage(pos,customer,'dos personales sin cebolla');
 let draft=f.get(f.read().active[customer]);assert.deepEqual(draft.items,[{i:0,q:2}]);assert.equal(draft.notes,'sin cebolla');

 next={items:[{i:0,q:2},{i:1,q:1}]};
 await f.customerMessage(pos,customer,'agrégame otra cosa');
 draft=f.get(f.read().active[customer]);assert.deepEqual(draft.items,[{i:0,q:2}]);
 assert.match(f.messages.at(-1).text,/indiques el producto/i);

 next={observations:'sin cebolla y sin picante'};
 await f.customerMessage(pos,customer,'hazlo especial');
 draft=f.get(f.read().active[customer]);assert.equal(draft.notes,'sin cebolla');

 next={items:[{i:0,q:2},{i:1,q:1}],observations:'sin cebolla'};
 await f.customerMessage(pos,customer,'agrégame un arroz mediano');
 draft=f.get(f.read().active[customer]);assert.deepEqual(draft.items,[{i:0,q:2},{i:1,q:1}]);assert.equal(draft.notes,'sin cebolla');
});

test('POS keeps the verified prompt after contact data and lets the model answer courtesy',async t=>{
 const f=fixture(t);let calls=0;
 const intelligence={enabled:()=>true,autonomousEnabled:()=>true,agentTurn:()=>assert.fail('legacy'),
  autonomousTurn:async(k,p)=>{calls++;if(p.message.toLowerCase().includes('nombre'))return {tool:'update_draft',args:{}};
   const text=/gracias/i.test(p.message)?'Con mucho gusto':/luego/i.test(p.message)?'Que tengas un excelente día':'¡Hola! ¿En qué te ayudo con tu pedido?';
   return {tool:'reply',args:{text}};},noteRoute(){},noteEvent(){}};
 const pos=f.make({intelligence,agentOnly:true});await pos.appAction(f.socket,{action:'enabled',value:true},false,'qa');
 await f.customerMessage(pos,customer,'Mi nombre es Mateo y el número de teléfono es 3107996853');
 const draft=f.get(f.read().active[customer]);assert.equal(draft.recipientName,'Mateo');assert.equal(draft.recipientPhone,'3107996853');
 assert.match(f.messages.at(-1).text,/Cómo deseas recibir tu pedido/i);assert.doesNotMatch(f.messages.at(-1).text,/Necesito aclarar algunos datos/i);
 const before=calls;
 for(const [input,answer] of [['Hola buenas tardes',/^¡(Buenos días|Buenas tardes|Buenas noches)!.*menú/s],['Gracias',/mucho gusto/i],['Hasta luego',/excelente día/i]]){
  await f.customerMessage(pos,other,input);assert.match(f.messages.at(-1).text,answer);
 }
 assert.equal(calls,before+2);   // el saludo se responde sin llamar al modelo
});
