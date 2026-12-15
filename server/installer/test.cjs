'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const cfg=require('./config.cjs');
test('fresh config and no overwrite',()=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tars-installer-'));try{const c={name:'Negocio nuevo',address:'Calle de prueba 10',phone:'573000000000'};cfg.create(dir,c);assert.deepEqual(cfg.read(dir),c);const d=JSON.parse(fs.readFileSync(path.join(dir,'data-pos/orders.json')));assert.equal(d.next,1);assert.equal(d.enabled,false);assert.deepEqual(d.orders,{});assert.deepEqual(d.catalog,{revision:0,slots:[]});assert.equal(d.deliveryMode,'manual');assert.equal(fs.existsSync(path.join(dir,'baileys_auth_info')),false);assert.throws(()=>cfg.create(dir,c));assert.throws(()=>cfg.validate({...c,phone:'bad'}));}finally{fs.rmSync(dir,{recursive:true,force:true});}});
test('catalog CRUD, price history, WhatsApp parser and restart',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tars-new-business-'));
 try{
  const c={name:'Negocio nuevo',address:'Avenida Prueba 22',phone:'573001234567'};cfg.create(dir,c);process.env.POS_GEOAPIFY_API_KEY='old';cfg.apply(c);assert.equal(process.env.POS_GEOAPIFY_API_KEY,undefined);
  const commercial=require('../commercial/commercial');const options={dir:path.join(dir,'data-pos'),print:async()=>{},quote:async()=>null};
  let pos=commercial.createPOS(options);let d=pos.appSnapshot(true,false);assert.equal(d.address,c.address);assert.deepEqual(d.products,[]);assert.equal(d.sales,0);assert.equal(d.enabled,false);
  const a=(payload,test=true)=>pos.appAction(undefined,payload,test,'qa');
  await assert.rejects(a({action:'enabled',value:true},false));
  await a({action:'catalog',operation:'add',revision:0,name:'Hamburguesa',price:12000});
  await a({action:'catalog',operation:'add',revision:1,name:'Gaseosa',price:3000});
  assert.deepEqual(commercial.parseItems('dos hamburguesas y una gaseosa'),[{i:0,q:2},{i:1,q:1}]);
  await assert.rejects(a({action:'catalog',operation:'add',revision:1,name:'Otro',price:2000}));
  await a({action:'create',requestId:'11111111-1111-4111-8111-111111111111',items:[{i:0,q:1}],payment:'cash',cash:12000});
  await a({action:'catalog',operation:'edit',revision:2,index:0,name:'Hamburguesa especial',price:15000});
  await a({action:'catalog',operation:'delete',revision:3,index:1});
  await assert.rejects(a({action:'create',requestId:'22222222-2222-4222-8222-222222222222',items:[{i:0,q:1}],payment:'cash',cash:12000}));
  assert.equal(commercial.parseItems('gaseosa'),null);
  assert.deepEqual(commercial.parseItems('hamburguesa especial'),[{i:2,q:1}]);
  pos=commercial.createPOS(options);d=pos.appSnapshot(true,false);
  assert.equal(d.sales,12000);assert.equal(d.orders[0].items[0].price,12000);assert.equal(d.orders[0].items[0].name,'Hamburguesa');
  assert.equal(d.products[0].active,false);assert.equal(d.products[2].price,15000);
  const m=pos.menuSettings();assert.ok(m.welcome.includes(c.name));assert.ok(!m.welcome.includes('PAICHIN'));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('printer off/manual do not invoke USB and preserve sales',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tars-no-printer-'));
 try{
  cfg.create(dir,{name:'Negocio nuevo',address:'Calle prueba 1',phone:'573000000000'});cfg.apply(cfg.read(dir));
  let calls=0;const pos=require('../commercial/commercial').createPOS({dir:path.join(dir,'data-pos'),print:async()=>{calls++;}});
  const a=(payload,test=false)=>pos.appAction(undefined,payload,test,'qa');
  await a({action:'catalog',operation:'add',revision:0,name:'Servicio',price:7000});
  const sale=id=>({action:'create',requestId:id,items:[{i:0,q:1}],payment:'cash',cash:7000});
  await a(sale('33333333-3333-4333-8333-333333333333'));
  assert.equal(pos.appSnapshot(false,false).orders[0].printStatus,'disabled');assert.equal(calls,0);
  await a({action:'printerMode',value:'manual'});
  await a(sale('44444444-4444-4444-8444-444444444444'));
  assert.equal(pos.appSnapshot(false,false).orders.find(o=>o.id==='0002').printStatus,'manual');assert.equal(calls,0);
  await a({action:'printerMode',value:'automatic'});
  await a(sale('55555555-5555-4555-8555-555555555555'));assert.equal(calls,1);
  assert.equal(pos.appSnapshot(false,false).sales,21000);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('menu mode: text, both, image-only and missing image guard',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tars-menu-mode-'));
 try{
  const {openMenu}=require('../commercial/whatsapp-menu');const menu=openMenu(dir);
  const {createDraftFlow}=require('../commercial/draft-flow');
  const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
  assert.throws(()=>menu.update({revision:0,menuMode:'image'}));
  const messages=[];const socket={sendMessage:async(j,m)=>{messages.push(m);}};
  const flow=createDraftFlow({catalog:[],settings:menu,menuText:()=> 'CATALOGO'});
  menu.update({revision:0,menuMode:'text',menuText:'Texto propio',image:png});
  await flow.sendMenu(socket,'test',null);assert.deepEqual(messages.splice(0),[{text:'Texto propio'}]);
  menu.update({revision:1,menuMode:'both'});
  await flow.sendMenu(socket,'test',null);assert.equal(messages.length,2);assert.ok(Buffer.isBuffer(messages[0].image));assert.equal(messages[1].text,'Texto propio');messages.length=0;
  menu.update({revision:2,menuMode:'image'});
  await flow.sendMenu(socket,'test',null);assert.equal(messages.length,1);assert.ok(Buffer.isBuffer(messages[0].image));
  assert.equal(openMenu(dir).view().menuMode,'image');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('supervisor auth and fixed operation allowlist even with stopped upstream',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tars-control-'));
 let server;
 try{
  for(const n of ['access.js','recovery-store.js','catalog.js','usb-printer.js'])fs.copyFileSync(path.join(__dirname,'../commercial',n),path.join(root,n));
  fs.copyFileSync(path.join(__dirname,'control.cjs'),path.join(root,'control.cjs'));
  const key=require(path.join(root,'access')).issue(root,'test-admin');let count=0;
  server=require(path.join(root,'control.cjs')).createControl({root,home:root,prefix:root,port:0,upstream:1,ops:{start:async()=>{count++;}}});
  await new Promise(r=>server.once('listening',r));
  const url='http://127.0.0.1:'+server.address().port+'/api/server-control';
  const post=(payload,k=key)=>fetch(url,{method:'POST',headers:{Authorization:'Bearer '+k,'Content-Type':'application/json'},body:JSON.stringify(payload)});
  assert.equal((await fetch(url)).status,401);
  assert.equal((await post({action:'shell'})).status,400);
  assert.equal((await post({action:'start',command:'id'})).status,400);
  assert.equal((await post({action:'start'},'bad')).status,401);
  assert.equal((await post({action:'start'})).status,202);
  const r=await fetch(url,{headers:{Authorization:'Bearer '+key}});assert.equal(r.status,200);assert.equal((await r.json()).job.state,'done');assert.equal(count,1);
 }finally{if(server)await new Promise(r=>server.close(r));fs.rmSync(root,{recursive:true,force:true});}
});

test('full change pickup to delivery, customer data, payment and history',()=>{
 const {details,apply,paymentPending}=require('../commercial/order-change');
 const old={items:[{i:0,q:1}],recipientName:'Ana',recipientPhone:'3001234567',delivery:'pickup',deliveryFee:0,payment:'cash',chat:'3009999999@s.whatsapp.net',id:'0005',cash:40000};
 const body={deliveryConfirmed:true,details:{name:'Maria',phone:'3011234567',delivery:'delivery',address:'Calle 12 casa 3',fee:5000,payment:'transfer'}};
 const {previous,next}=details(old,body,old.items);assert.equal(previous.delivery,'pickup');assert.equal(old.delivery,'pickup');assert.equal(next.deliveryFee,5000);assert.equal(next.payment,'transfer');
 assert.throws(()=>details(old,{...body,deliveryConfirmed:false},old.items));assert.equal(paymentPending({state:'accepted',next}),true);
 apply(old,next);assert.equal(old.id,'0005');assert.equal(old.chat,'3009999999@s.whatsapp.net');assert.equal(old.recipientName,'Maria');assert.equal(old.cash,undefined);
 const back=details(old,{details:{name:'Maria',phone:'3011234567',delivery:'pickup',address:'',fee:0,payment:'cash'}},old.items);apply(old,back.next);assert.equal(old.deliveryFee,0);assert.equal(old.address,undefined);
});

test('R4 integration: same order changes pickup to delivery and cash to verified transfer',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tars-r4-integration-'));
 try{
  const c={name:'Negocio QA',address:'Calle de prueba 10',phone:'573000000000'};cfg.create(dir,c);cfg.apply(c);
  const fsPath=path.join(dir,'data-pos','orders.json'),db=JSON.parse(fs.readFileSync(fsPath));
  const jid='10000000001@lid',owner='10000000003@s.whatsapp.net',id='0005',token='qa-change-token';
  db.catalog={revision:1,slots:[{name:'Baño',price:30000,active:true},{name:'Corte de uñas',price:7000,active:true}]};db.next=6;db.enabled=true;
  db.orders[id]={id,chat:jid,test:false,source:'whatsapp',stage:'confirmed',fulfillment:'preparing',payment:'cash',delivery:'pickup',deliveryFee:0,recipientName:'Maria',recipientPhone:'3001234567',items:[{i:0,q:1}],createdAt:Date.now(),confirmedAt:Date.now(),printStatus:'disabled'};
  db.humanChats={[jid]:{token,order:id,by:'app:qa',createdAt:Date.now(),at:Date.now(),messages:[]}};
  fs.writeFileSync(fsPath,JSON.stringify(db));
  const messages=[],crypto=require('node:crypto');
  const socket={user:{id:owner},sendMessage:async(j,p)=>{messages.push({j,...p});return {key:{id:crypto.randomUUID()}};}};
  let prints=0;const pos=require('../commercial/commercial').createPOS({dir:path.dirname(fsPath),print:async()=>{prints++;}});
  await pos.updateMenu({revision:0,transferInfo:'Cuenta de prueba QA'});
  const change=(a)=>pos.inboxAction(socket,{id:token,orderId:id,revision:0,...a},false,'qa');
  const receive=(body,message={conversation:body})=>pos.handle({key:{remoteJid:jid,fromMe:false,id:crypto.randomUUID()},message,messageTimestamp:Math.floor(Date.now()/1000)},socket,body);
  const read=()=>JSON.parse(fs.readFileSync(fsPath));
  const proposal={action:'proposeChange',requestId:crypto.randomUUID(),items:[{i:0,q:1},{i:1,q:1}],kitchenConfirmed:true,cashUncollected:true,deliveryConfirmed:true,details:{name:'Maria QA',phone:'3011234567',delivery:'delivery',address:'Calle 12 casa 3',fee:5000,payment:'transfer'}};
  await change(proposal);
  const rejected=read().orders[id].assistedChange;
  await receive('Rechazo cambio');
  assert.equal(read().orders[id].assistedChange.state,'declined');
  assert.equal(read().orders[id].delivery,'pickup');
  await assert.rejects(change({action:'applyChange',code:rejected.code,kitchenConfirmed:true,cashUncollected:true}));
  await change({...proposal,requestId:crypto.randomUUID()});
  const p=read().orders[id].assistedChange;
  assert.equal(read().orders[id].delivery,'pickup');assert.equal(p.next.deliveryFee,5000);
  const dispatch={action:'state',id,expected:'preparing',revision:0,value:'dispatched'};
  await assert.rejects(pos.appAction(socket,dispatch,false,'qa'),/Resuelve o descarta/);
  const apply={action:'applyChange',code:p.code,kitchenConfirmed:true,cashUncollected:true,bankVerified:true,reference:'QA-123'};
  await assert.rejects(change(apply));
  assert.ok(p.messageId);assert.notEqual(p.messageId,rejected.messageId);
  await receive('Confirmo cambio?',{conversation:'Confirmo cambio?'});assert.equal(read().orders[id].assistedChange.state,'pending');
  await receive('Confirmo cambio',{extendedTextMessage:{text:'Confirmo cambio',contextInfo:{stanzaId:rejected.messageId}}});assert.equal(read().orders[id].assistedChange.state,'pending');
  await receive('Confirmo cambio',{extendedTextMessage:{text:'Confirmo cambio',contextInfo:{stanzaId:p.messageId}}});assert.equal(read().orders[id].assistedChange.state,'accepted');
  await assert.rejects(change(apply));await assert.rejects(change({action:'discardChange',code:p.code}));
  await receive('',{imageMessage:{mimetype:'image/jpeg'}});
  assert.ok(read().orders[id].assistedChange.proof);await assert.rejects(change({...apply,bankVerified:false}));
  await change(apply);const saved=read(),o=saved.orders[id];
  assert.equal(saved.next,6);assert.equal(Object.keys(saved.orders).length,1);
  assert.equal(o.delivery,'delivery');assert.equal(o.payment,'transfer');assert.equal(o.verified,true);assert.equal(o.recipientPhone,'3011234567');assert.equal(o.deliveryFee,5000);assert.equal(o.changeHistory[0].newTotal,42000);assert.equal(o.printStatus,'disabled');assert.equal(prints,0);
  assert.equal(pos.appSnapshot(false,true).sales,42000);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('delivery config applies only explicit business routing and tariffs',()=>{
 const c={name:'Nuevo negocio',address:'Calle prueba 1',phone:'573000000000',delivery:{key:'test-key-1234567890',lat:4.4,lng:-75.2,base:4000,included:2,per:1000,max:8,surcharge:0,surchargeKm:7,surchargeStart:'16:00'}};
 cfg.apply(c);assert.equal(process.env.POS_GEOAPIFY_API_KEY,c.delivery.key);assert.equal(process.env.POS_ORIGIN_LAT,'4.4');assert.equal(process.env.POS_DELIVERY_BASE,'4000');assert.equal(process.env.POS_WEEKEND_SURCHARGE,'0');
 assert.throws(()=>cfg.validate({...c,delivery:{...c.delivery,lat:91}}));assert.throws(()=>cfg.validate({...c,delivery:{...c.delivery,max:1}}));
 const {delivery,...bare}=c;cfg.apply(bare);assert.equal(process.env.POS_GEOAPIFY_API_KEY,undefined);
});

test('R5 profile persists without changing pairing, auth or data; routing redacts key and uses motorcycle distance',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tars-r5-settings-'));
 try{
  cfg.create(root,{name:'Tienda de prueba',address:'Calle inicial',phone:'573000000000',delivery:{
   key:'mock_key_01234567890',lat:4,lng:-74,base:3000,included:2,per:1000,max:10,surcharge:1000,surchargeKm:3,surchargeStart:'16:00'}});
  const {openBusiness,routeQuote}=require('../commercial/business-settings');
  const dir=path.join(root,'data-pos');
  const store=openBusiness(dir,()=> 'auto');
  const key=store.rates().key;
  assert.equal(store.viewRates().keyConfigured,true);
  assert.equal(JSON.stringify(store.viewRates()).includes(key),false);
  assert.deepEqual(store.viewRates().surchargeDays,[6,0]);
  const ledger=fs.readFileSync(path.join(dir,'orders.json'),'utf8');
  store.updateProfile({revision:0,name:'Nuevo nombre',whatsapp:'573100000000',pickup:false});
  assert.equal(cfg.read(root).phone,'573000000000');
  assert.equal(fs.readFileSync(path.join(dir,'orders.json'),'utf8'),ledger);
  assert.throws(()=>store.updateRates({revision:0,base:5000}),/cambiaron/);
  const rates=store.updateRates({revision:1,base:5000,surchargeDays:[6],surchargeStart:'21:00',surchargeEnd:'03:00',key:''});
  assert.equal(rates.key,undefined);
  assert.equal(openBusiness(dir,()=> 'manual').profile().name,'Nuevo nombre');
  const mock=distance=>async (url,opts)=>{
   assert.equal(url.hostname,'api.geoapify.com');assert.equal(url.searchParams.get('mode'),'motorcycle');
   assert.equal(url.searchParams.get('apiKey'),key);assert.equal(opts.redirect,'error');
   return {ok:true,json:async()=>({features:[{properties:{distance}}]})};
  };
  const at=Date.parse('2026-12-13T06:00:00Z'),dest={lat:4.1,lng:-74.1};
  assert.deepEqual(await routeQuote(store.rates(),dest,at,mock(3120)),{km:3.12,fee:8000,surcharge:1000,provider:'geoapify'});
  assert.equal(await routeQuote(store.rates(),dest,at,mock(15000)),null);
  assert.equal(await routeQuote(store.rates(),dest,at,async()=>{throw Error('network');}),null);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test('R5 money reconciliation accounts for prior amounts and prohibits an implicit change of payment method',()=>{
 const {settlement,reconciliationPending}=require('../commercial/order-change');
 const paid={payment:'transfer',verified:true,amountReceived:30000};
 assert.deepEqual(settlement(paid,{payment:'transfer'},30000,37000),{received:30000,delta:7000,kind:'transfer'});
 const refund=settlement(paid,{payment:'transfer'},30000,20000);
 assert.deepEqual(refund,{received:30000,delta:-10000,kind:'refund'});
 assert.ok(reconciliationPending({state:'accepted',settlement:refund}));
 assert.throws(()=>settlement(paid,{payment:'cash'},30000,20000),/Concilia/);
 assert.throws(()=>settlement(paid,{payment:'transfer'},30000,20000,0),/importe/);
 assert.deepEqual(settlement({payment:'cash'},{payment:'cash'},30000,40000,20000),{received:20000,delta:20000,kind:'cash'});
});

test('R5 text fallback survives an image error and the image can be removed',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tars-r5-menu-'));
 try{
  const {openMenu}=require('../commercial/whatsapp-menu');
  const store=openMenu(dir);
  const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
  store.update({revision:0,image:png,menuMode:'image'});
  const received=[];
  const socket={sendMessage:async(_,value)=>{if(value.image)throw Error('Simulated image delivery failure');received.push(value.text);}};
  const draft=require('../commercial/draft-flow').createDraftFlow({settings:store,menuText:()=> 'Catálogo disponible'});
  await draft.sendMenu(socket,'qa');
  assert.deepEqual(received,['Catálogo disponible']);
  store.update({revision:1,image:null,menuMode:'text',menuText:'Texto nuevo'});
  await draft.sendMenu(socket,'qa');
  assert.deepEqual(received,['Catálogo disponible','Texto nuevo']);
  assert.equal(openMenu(dir).view().image,null);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('R5 USB queue does not block new sales, never repeats an identical sale and exposes a separate test ticket',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tars-r5-usb-'));
 try{
  const c={name:'Tienda QA',address:'',phone:'570000000000'};
  cfg.create(root,c);cfg.apply(c);
  const rootData=path.join(root,'data-pos');
  const {createPOS}=require('../commercial/commercial');
  let completeUsb;
  const blocked=new Promise(resolve=>completeUsb=resolve);
  const tickets=[];
  const pos=createPOS({dir:rootData,backgroundPrinting:true,print:async bytes=>{tickets.push(bytes);await blocked;}});
  const invoke=payload=>pos.appAction(null,payload,false,'qa');
  await invoke({action:'catalog',operation:'add',revision:0,name:'Servicio',price:6000});
  await invoke({action:'printerMode',value:'automatic'});
  const sale={action:'create',requestId:require('node:crypto').randomUUID(),items:[{i:0,q:1}],payment:'cash',cash:6000};
  await invoke(sale);
  await invoke(sale);
  await invoke({...sale,requestId:require('node:crypto').randomUUID()});
  assert.equal(pos.appSnapshot(false,false).salesCount,2);
  assert.equal(tickets.length,1);
  await invoke({action:'printerMode',value:'off'});
  completeUsb();
  for(let i=0;i<20&&pos.appSnapshot(false,false).orders.some(o=>o.printStatus==='sending');i++)await new Promise(r=>setImmediate(r));
  assert.deepEqual(new Set(pos.appSnapshot(false,false).orders.map(o=>o.printStatus)),new Set(['sent','disabled']));
  let auth=0;
  await pos.testPrinter(()=>{auth++;});
  assert.equal(auth,1);
  assert.equal(tickets.length,2);
  assert.match(tickets[1].toString(),/PRUEBA USB - SIN VENTA/);
  assert.equal(pos.appSnapshot(false,false).salesCount,2);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test('R14 stopped POS starts without WhatsApp, preserves authenticated control and sanitized logs',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tars-r5-boot-'));
 let supervisor;
 try{
  for(const n of ['access.js','recovery-store.js','catalog.js','usb-printer.js'])
   fs.copyFileSync(path.join(__dirname,'../commercial',n),path.join(root,n));
  fs.copyFileSync(path.join(__dirname,'control.cjs'),path.join(root,'control.cjs'));
  cfg.create(root,{name:'Negocio QA',address:'',phone:'570000000000'});
  const dir=path.join(root,'var','service','tars-installer-pos');
  fs.mkdirSync(dir,{recursive:true});
  fs.mkdirSync(path.join(root,'bin'));
  fs.writeFileSync(path.join(root,'bin','sv'),'#!/bin/sh\nstate="$SVDIR/tars-installer-pos/mock-running"\ncase "$*" in\n *" start "*) touch "$state";;\n *" stop "*) rm -f "$state";;\n status*) if [ -f "$state" ]; then printf "run: tars-installer-pos: 1s\\n"; else printf "down: tars-installer-pos: 1s\\n"; fi;;\nesac\n',{mode:0o700});
  fs.writeFileSync(path.join(dir,'down'),'');
  const access=require(path.join(root,'access'));
  const token=access.issue(root,'qa');
  supervisor=require(path.join(root,'control.cjs')).createControl({root,home:root,prefix:root,port:0,upstream:1});
  await new Promise(resolve=>supervisor.once('listening',resolve));
  const base='http://127.0.0.1:'+supervisor.address().port;
  const req=(route,action)=>fetch(base+'/api/'+route,{headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
   ...(action?{method:'POST',body:JSON.stringify({action})}:{})});
  assert.equal((await req('dashboard?mode=test')).status,503);
  const stopped=await (await req('server-control')).json();
  assert.deepEqual([stopped.serverState,stopped.api,stopped.database,stopped.auto],['stopped',false,true,false]);
  async function complete(action){
   assert.equal((await req('server-control',action)).status,202);
   for(let n=0;n<10;n++){
    const latest=await (await req('server-control')).json();
    if(latest.job?.state!=='running')return latest;
   }
   throw Error('Operación pendiente');
  }
  assert.equal((await complete('autoOn')).auto,true);
  assert.ok(fs.existsSync(path.join(root,'.termux','boot','tars-installer')));
  assert.equal((await complete('autoOff')).auto,false);
  const started=await complete('start');
  assert.equal(started.job.state,'done');
  assert.equal(started.serverState,'running');
  assert.equal(started.linked,false);
  assert.equal(started.api,false); // supervisor mock is not an actual runtime
  assert.equal(fs.existsSync(path.join(root,'baileys_auth_info')),false);
  assert.equal((await complete('stop')).serverState,'stopped');
  assert.equal(JSON.stringify(started.events).includes(token),false);
  access.revoke(root,'qa');
  assert.equal((await req('server-control')).status,401);
 }finally{if(supervisor)await new Promise(resolve=>supervisor.close(resolve));fs.rmSync(root,{recursive:true,force:true});}
});

test('R5 app API synchronizes profile and rates between two individual app keys',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tars-r5-apps-'));
 let server;
 try{
  const config={name:'Local QA',address:'',phone:'570000000000'};
  cfg.create(root,config);cfg.apply(config);
  const access=require('../commercial/access');
  const android=access.issue(root,'android-qa'),ios=access.issue(root,'ios-qa');
  const commercial=require('../commercial/commercial').createPOS({dir:path.join(root,'data-pos')});
  server=require('../commercial/app-api').start({commercial,getSocket:()=>null,root,port:0});
  await new Promise(resolve=>server.once('listening',resolve));
  const base='http://127.0.0.1:'+server.address().port+'/api/';
  const req=(key,route,body)=>fetch(base+route+'?mode=test',{headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
   ...(body?{method:'POST',body:JSON.stringify(body)}:{})});
  const profile=await (await req(android,'business-settings')).json();
  const update=await req(android,'business-settings',{revision:profile.revision,name:'Local editable',pickup:false,delivery:true});
  assert.equal(update.status,200);
  const same=await (await req(ios,'business-settings')).json();
  assert.equal(same.name,'Local editable');
  assert.equal(same.pickup,false);
  const fixtureKey='simulated-routing-key';
  const rates=await req(ios,'delivery-settings',{revision:same.revision,mode:'auto',lat:4,lng:-74,key:fixtureKey,base:4000,max:9,per:1000,included:2});
  assert.equal(rates.status,200);
  const visible=await (await req(android,'delivery-settings')).json();
  assert.equal(visible.base,4000);
  assert.equal(visible.keyConfigured,true);
  assert.equal(JSON.stringify(visible).includes(fixtureKey),false);
  assert.equal((await req(android,'business-settings',{revision:profile.revision,name:'Desactualizado'})).status,409);
  access.revoke(root,'ios-qa');
  assert.equal((await req(ios,'delivery-settings')).status,401);
 }finally{if(server)await new Promise(resolve=>server.close(resolve));fs.rmSync(root,{recursive:true,force:true});}
});

test('delivery capture: customer location then address, auto quote, fallback, same order and cancel',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tars-capture-'));
 let server;
 try{
  const config={name:'Negocio QA',address:'Calle 1 prueba',phone:'573000000000'};
  cfg.create(root,config);cfg.apply(config);
  const file=path.join(root,'data-pos','orders.json'),db=JSON.parse(fs.readFileSync(file));
  const jid='10000000001@lid',owner='10000000003@s.whatsapp.net',id='0005',token='qa-capture-token';
  db.catalog={revision:1,slots:[{name:'Baño',price:30000,active:true}]};db.next=6;db.enabled=true;
  db.orders[id]={id,chat:jid,test:false,source:'whatsapp',stage:'confirmed',fulfillment:'preparing',payment:'cash',delivery:'pickup',deliveryFee:0,recipientName:'Maria',recipientPhone:'3001234567',items:[{i:0,q:1}],createdAt:Date.now(),confirmedAt:Date.now(),printStatus:'disabled'};
  db.humanChats={[jid]:{token,order:id,by:'app:qa',createdAt:Date.now(),at:Date.now(),messages:[]}};
  fs.writeFileSync(file,JSON.stringify(db));
  const messages=[],crypto=require('node:crypto');
  const socket={user:{id:owner},sendMessage:async(j,p)=>{messages.push({j,...p});return {key:{id:crypto.randomUUID()}};}};
  let quoted=0,available=true;
  const pos=require('../commercial/commercial').createPOS({dir:path.dirname(file),print:async()=>{},quote:async point=>{quoted++;return available?{fee:5500,km:4,provider:'geoapify'}:null;}});
  await pos.updateDelivery({revision:0,key:'fake-geoapify-test-key',mode:'auto',lat:4.4,lng:-75.1,max:10,base:3500,per:1000,included:2},()=>{});
  // Exercise the same authenticated HTTP endpoint as Android/iOS, not just the internal handler.
  const access=require('../commercial/access');
  const keys={qa:access.issue(root,'qa'),other:access.issue(root,'other')};
  server=require('../commercial/app-api').start({commercial:pos,getSocket:()=>socket,root,port:0});
  await new Promise(resolve=>server.once('listening',resolve));
  const endpoint='http://127.0.0.1:'+server.address().port+'/api/inbox?mode=real';
  const httpAction=(a,key=keys.qa)=>fetch(endpoint,{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({id:token,orderId:id,revision:0,...a})});
  const act=async(a,actor='qa')=>{const r=await httpAction(a,keys[actor]);const d=await r.json();if(!r.ok)throw Error(d.error);return d.message;};
  assert.equal((await httpAction({action:'requestDeliveryCapture'},'0'.repeat(64))).status,401);
  assert.equal((await httpAction({action:'unknownDeliveryAction'})).status,400);
  const recv=(body,message={conversation:body},remoteJid=jid)=>pos.handle({key:{remoteJid,fromMe:false,id:crypto.randomUUID()},message,messageTimestamp:Math.floor(Date.now()/1000)},socket,body);
  const read=()=>JSON.parse(fs.readFileSync(file)).orders[id];
  const capture=()=>read().deliveryCapture;
  const request={action:'requestDeliveryCapture'};
  await assert.rejects(act(request,'other'));
  await act(request);const cid=capture().id;assert.equal(capture().state,'waiting_location');
  const count=messages.length;await act(request);assert.equal(messages.length,count);assert.equal(capture().id,cid);
  await assert.rejects(pos.appAction(socket,{action:'state',id,expected:'preparing',revision:0,value:'dispatched'},false,'qa'),/solicitud de ubicación/);
  await recv('nada');assert.equal(capture().state,'cancelled');assert.equal(read().delivery,'pickup');
  await act(request);await recv('',{locationMessage:{degreesLatitude:4.41,degreesLongitude:-75.2}},'10000000099@lid');assert.equal(capture().state,'waiting_location');
  await recv('',{locationMessage:{degreesLatitude:4.41,degreesLongitude:-75.2}});
  assert.equal(capture().state,'waiting_address');assert.equal(quoted,0);
  await recv('Dirección: Calle 15 casa 20');assert.equal(capture().state,'waiting_address');assert.equal(capture().address,'Calle 15 casa 20');
  await recv('Barrio: Ceiba Norte');assert.equal(capture().state,'ready');assert.equal(capture().neighborhood,'Ceiba Norte');assert.equal(capture().suggestedFee,5500);assert.equal(quoted,1);
  const snapshot=await fetch(endpoint,{headers:{Authorization:'Bearer '+keys.qa}});
  assert.equal(snapshot.status,200);
  const view=(await snapshot.json()).conversations.find(c=>c.id===token).activeOrder.deliveryCapture;
  assert.equal(view.coords.lat,4.41);assert.equal(view.suggestedFee,5500);assert.equal(view.quoteState,'automatic');assert.equal(read().delivery,'pickup');
  await act({action:'discardDeliveryCapture',captureId:capture().id});
  available=false;await act(request);await recv('',{locationMessage:{degreesLatitude:4.42,degreesLongitude:-75.22}});
  await recv('Dirección: Carrera 8 casa 11\nBarrio: Centro');assert.equal(capture().quoteState,'unavailable');assert.equal(capture().suggestedFee,undefined);assert.equal(quoted,2);
  await act({action:'discardDeliveryCapture',captureId:capture().id});
  const settings=pos.deliverySettings();await pos.updateDelivery({revision:settings.revision,mode:'manual'},()=>{});
  await act(request);await recv('',{locationMessage:{degreesLatitude:4.43,degreesLongitude:-75.23}});
  await recv('Dirección: Calle 20 casa 5, Barrio: Centro');
  assert.equal(capture().quoteState,'manual');assert.equal(quoted,2);
  const details={name:'Maria',phone:'3001234567',delivery:'delivery',address:capture().address,neighborhood:capture().neighborhood,coords:capture().coords,fee:6000,payment:'cash'};
  const proposal={action:'proposeChange',requestId:crypto.randomUUID(),items:[{i:0,q:1}],kitchenConfirmed:true,cashUncollected:true,deliveryConfirmed:true,received:0,details};
  await assert.rejects(act(proposal),/Espera los datos/);
  await act({...proposal,captureId:capture().id});assert.equal(read().delivery,'pickup');assert.equal(capture().state,'used');
  const p=read().assistedChange;
  await recv('Confirmo cambio',{conversation:'Confirmo cambio'},'10000000099@lid');assert.equal(read().assistedChange.state,'pending');
  await recv('Confirmo cambio');assert.equal(read().assistedChange.state,'accepted');
  await recv('Confirmo cambio');assert.equal(read().assistedChange.state,'accepted');
  await act({action:'applyChange',code:p.code,kitchenConfirmed:true,cashUncollected:true});
  assert.equal(read().delivery,'delivery');assert.equal(read().address,'Calle 20 casa 5');assert.equal(read().neighborhood,'Centro');assert.deepEqual(read().coords,{lat:4.43,lng:-75.23});assert.equal(read().deliveryFee,6000);
  const result=JSON.parse(fs.readFileSync(file));assert.equal(result.next,6);assert.equal(Object.keys(result.orders).length,1);assert.equal(pos.appSnapshot(false,true).sales,36000);
 }finally{if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}fs.rmSync(root,{recursive:true,force:true});}
});

test('R15 no commercial phone required; pairing payload requires explicit international number and admin key',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tars-r15-pair-'));let server;
 try{
  cfg.create(root,{name:'QA sin WhatsApp',address:'',phone:''});
  assert.equal(cfg.read(root).phone,'');
  assert.equal(fs.existsSync(path.join(root,'baileys_auth_info')),false);
  for(const n of ['access.js','recovery-store.js','catalog.js','usb-printer.js'])fs.copyFileSync(path.join(__dirname,'../commercial',n),path.join(root,n));
  fs.copyFileSync(path.join(__dirname,'control.cjs'),path.join(root,'control.cjs'));
  const key=require(path.join(root,'access')).issue(root,'qa');
  let chosen='';
  server=require(path.join(root,'control.cjs')).createControl({root,home:root,prefix:root,port:0,ops:{pair:async(auth,phone)=>{assert.equal(auth,'Bearer '+key);chosen=phone;}}});
  await new Promise(r=>server.once('listening',r));
  const url='http://127.0.0.1:'+server.address().port+'/api/server-control';
  const post=(body,token=key)=>fetch(url,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});
  for(const body of [{action:'pair'},{action:'pair',phone:'123'},{action:'pair',phone:'+573001234567'},{action:'pair',phone:573001234567},{action:'pair',phone:'573001234567',extra:true}])assert.equal((await post(body)).status,400);
  assert.equal((await post({action:'pair',phone:'573001234567'},'a'.repeat(64))).status,401);
  assert.equal(chosen,'');
  assert.equal((await post({action:'pair',phone:'573001234567'})).status,202);
  for(let i=0;i<20&&!chosen;i++)await new Promise(r=>setTimeout(r,10));
  assert.equal(chosen,'573001234567');
  assert.equal(cfg.read(root).phone,'');
 }finally{if(server)await new Promise(r=>server.close(r));fs.rmSync(root,{recursive:true,force:true});}
});

test('POS app enrollment accepts only admin, fixed HTTPS origin, exact payload; repair does not require a new code',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tars-pos-central-app-'));let server;
 try{
  cfg.create(root,{name:'QA',address:'',phone:''});
  for(const n of ['access.js','recovery-store.js','catalog.js','usb-printer.js'])fs.copyFileSync(path.join(__dirname,'../commercial',n),path.join(root,n));
  fs.copyFileSync(path.join(__dirname,'control.cjs'),path.join(root,'control.cjs'));
  const key=require(path.join(root,'access')).issue(root,'qa');
  let calls=[];
  server=require(path.join(root,'control.cjs')).createControl({root,home:root,prefix:root,port:0,ops:{centralEnroll:async(auth,phone,data)=>{assert.equal(auth,'Bearer '+key);calls.push(data.action);},centralRepair:async()=>{calls.push('centralRepair');},centralSetup:async()=>{throw Error('internal helper must never be exposed');}}});
  await new Promise(r=>server.once('listening',r));
  const url='http://127.0.0.1:'+server.address().port+'/api/server-control',code='b'.repeat(64),origin='https://tarspos-android.mateo15rg.workers.dev';
  const post=(body,token=key)=>fetch(url,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});
  for(const body of [{action:'centralEnroll',origin:'http://localhost',code},{action:'centralEnroll',origin,code:'invalid'},{action:'centralEnroll',origin,code,extra:true},{action:'centralSetup'},{action:'centralRepair',code}])assert.equal((await post(body)).status,400);
  assert.equal((await post({action:'centralEnroll',origin,code},'a'.repeat(64))).status,401);
  assert.equal((await post({action:'centralEnroll',origin,code})).status,202);
  for(let i=0;i<20&&calls.length===0;i++)await new Promise(r=>setTimeout(r,10));
  assert.deepEqual(calls,['centralEnroll']);
  assert.equal((await post({action:'centralRepair'})).status,202);
  for(let i=0;i<20&&calls.length<2;i++)await new Promise(r=>setTimeout(r,10));
  assert.deepEqual(calls,['centralEnroll','centralRepair']);
  const snapshot=await (await fetch(url,{headers:{Authorization:'Bearer '+key}})).text();
  assert.ok(!snapshot.includes(code));assert.ok(!snapshot.includes(key));
 }finally{if(server)await new Promise(r=>server.close(r));fs.rmSync(root,{recursive:true,force:true});}
});
