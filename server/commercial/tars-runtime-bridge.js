'use strict';
// TARS Runtime como motor de conversación del POS (TARS_ENGINE=runtime).
// El runtime decide y redacta la conversación; el POS conserva catálogo, impresión, pagos, panel y apps.
// Este módulo solo traduce: mensajes de WhatsApp -> runtime, y pedidos del runtime <-> pedidos del POS.
const path=require('node:path');
const {AsyncLocalStorage}=require('node:async_hooks');
const {createRuntime}=require('./rt-runtime');
const {createStore}=require('./rt-store');
const {createPosDomain}=require('./rt-domain-pos');
const AG=require('./rt-agent');

const engineOn=()=>process.env.TARS_ENGINE==='runtime';
// Etapas del flujo anterior que esperan a una persona (cotización manual, comprobante en revisión): no se pueden adoptar.
const STAFF_STAGES=new Set(['quote','verify_transfer']);

function createBridge(api){
 async function unsupported(s,chat){try{await s.sendMessage(chat,{text:'Por ahora solo puedo leer mensajes de texto, tu ubicación y fotos o PDF de comprobantes. ¿Me lo cuentas por escrito?'});}catch(e){console.warn('[TARS runtime] aviso no enviado:',e.message);}return true;}
 let repaired=false;
 const als=new AsyncLocalStorage();
 const store=createStore({file:path.join(api.dir,'runtime-state.json')});
 store.newOrderId=()=>{
  const maxId=Math.max(0,...Object.keys(api.db.orders||{}).map(Number).filter(Number.isSafeInteger),...Object.keys(store.orders()).map(Number).filter(Number.isSafeInteger));
  const next=Math.max(Number.isSafeInteger(api.db.next)?api.db.next:1,maxId+1);
  api.db.next=next+1;
  api.save();
  return String(next).padStart(4,'0');
 };   // un solo número de pedido para cliente, POS y apps
 let runtime=null,domain=null,signature='',lastSock=null,timer=null;
 const clean=v=>String(v??'').replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,80);

 const catalog=()=>api.PRODUCTS.flatMap((p,i)=>api.activeProduct(i)?[{id:i,name:p.name,price:p.price}]:[]);
 const agent={name:'pos-intelligence',async decide(view){
  const scope=als.getStore()?.scope||'';
  const payload={message:{text:view.message.text,media:view.message.media},history:(view.history||[]).slice(-8).map(h=>({role:h.role,text:String(h.text).slice(0,300)})),state:view.state,tools:AG.compactTools(view.tools),results:AG.compactResults(view.results)};
  const plan=await api.intelligence.runtimeDecide?.(payload,{scope,system:AG.SYSTEM});
  if(!plan||typeof plan.tool!=='string')throw new Error('http_unavailable');
  return plan;
 }};
 const transport={send:async(jid,text)=>{if(lastSock)await lastSock.sendMessage(jid,{text});}};

 function ensureRuntime(){
  const cat=catalog(),name=clean(api.profile().name)||'el negocio',sig=JSON.stringify([cat,name]);
  if(runtime&&sig===signature)return runtime;
  domain=createPosDomain({catalog:cat,business:name,
   quote:()=>{const r=als.getStore()?.rate;return r?{fee:r.fee}:null;},
   open:()=>api.service().open!==false,
   closedMessage:()=>String(api.service().message||''),
   auto:()=>!!api.deliveryAuto(),
   queue:st=>{const ids=api.queueIds?api.queueIds():null;if(!ids)return Object.values(st.orders()).filter(o=>['received','preparing'].includes(o.status)&&(o.payment==='cash'||o.verified===true));const by=new Map(Object.values(st.orders()).map(o=>[o.id,o]));return ids.map(id=>by.get(id)).filter(o=>o&&['received','preparing'].includes(o.status));},
   profile:()=>({...api.profile(),name}),
   transferInfo:()=>String(api.transferInfo?.()||'').trim()});
  runtime=createRuntime({agent,domain,store,transport,config:{agentHedgeMs:0,agentRetries:0,agentTimeoutMs:20000}});
  signature=sig;return runtime;
 }

 // ── Solicitudes a medias del flujo anterior: la IA se hace cargo, sin borrar nada a mano ──────────────────────────
 function posDraftOf(chat){
  const id=api.db.active?.[chat],o=id?api.draftStore.get(id):null;
  return o&&o.engine!=='runtime'&&api.draftStore.isDraft(o)&&!o.test&&!['confirmed','cancelled'].includes(o.stage)?o:null;
 }
 // true: se adoptó (o no había nada); false: la solicitud espera a una persona y no se puede adoptar.
 function adopt(chat){
  const o=posDraftOf(chat);if(!o)return true;
  if(STAFF_STAGES.has(o.stage)||o.proof)return false;
  const ch=store.chat(chat);
  if(!ch.draft){
   const d=domain.newDraft();
   d.items=(o.items||[]).filter(x=>api.activeProduct(x.i)&&Number.isSafeInteger(x.q)&&x.q>0).map(x=>({i:x.i,q:x.q}));
   d.delivery=o.delivery||null;d.name=o.recipientName||null;d.phone=o.recipientPhone||null;d.address=o.address||null;
   d.payment=o.payment||null;d.transferAmount=Number.isSafeInteger(o.transferAmount)?o.transferAmount:null;
   d.observations=String(o.notes||o.observations||'');
   if(d.delivery==='delivery'&&o.deliveryPricingMode&&Number.isFinite(o.deliveryFee))d.quote={fee:o.deliveryFee};
   ch.draft=d;
   try{domain.advance({chat:ch,store,message:{text:''}});}catch{}
   ch.lastAt=ch.lastAt||o.createdAt||Date.now();
  }
  o.stage='cancelled';o.cancelledBy='adopted-by-runtime';delete api.db.active[chat];
  if(api.db.draftTimers)delete api.db.draftTimers[o.id];
  api.save();store.save();return true;
 }

 // ── Sincronización de pedidos registrados ──────────────────────────────────────────────────────────────────────────
 // Sincroniza el POS -> runtime y envía los avisos al cliente: el runtime es el único que escribe al cliente.
 async function announce(chat,list){for(const n of list||[]){if(n&&n.text)try{await runtime.notify(n.chat||chat,n.text);}catch(e){console.warn('[TARS runtime] aviso no enviado:',e.message);}}}
 async function syncOne(ro,o){
  const out=[],act=a=>{try{const r=domain.staffAction(store,ro.id,a);if(r.ok&&r.notices)out.push(...r.notices);return r;}catch(e){return {ok:false};}};
  if(o.stage==='cancelled'){
   if(ro.status!=='cancelled'){ro.refundPending=o.refundPending===true;if(o.refundAmount)ro.refundAmount=o.refundAmount;act('cancel');}
  }else if(o.stage!=='draft'){
   ro.cashCollected=!!o.cashCollectedAt;
   if(o.verified===true&&ro.verified!==true)act('verify');
   if(ro.proofRejected&&o.stage==='verify_transfer'){delete ro.proofRejected;ro.paymentStatus='Comprobante recibido; pendiente de verificación';}
   if(o.stage==='proof'&&!o.proof&&ro.status==='verifying'&&!ro.proofRejected){
    ro.proofRejected=true;ro.paymentStatus='Comprobante rechazado; falta nuevo comprobante';
    const ch=store.chat(ro.chat);if(!ch.payChange&&!ch.draft)ch.payChange={orderId:ro.id,payment:ro.payment,transferAmount:ro.transferAmount??null,stage:'need_proof'};
    const ti=String(api.transferInfo?.()||'').trim();
    out.push({chat:ro.chat,text:'No hemos podido verificar el pago del pedido #'+ro.id+'. Envíame nuevamente la foto del comprobante.'+(ti?'\n'+ti:'')});
   }
   if(o.fulfillment==='dispatched'&&!['dispatched','ready','delivered'].includes(ro.status))act(o.delivery==='pickup'?'ready':'dispatch');
   else if(o.fulfillment==='delivered'&&ro.status!=='delivered')act('deliver');
   else if(['pending','preparing'].includes(o.fulfillment||'preparing')&&['dispatched','ready','delivered'].includes(ro.status)){ro.status='received';ro.statusAt=Date.now();}
   if(o.rtCancelDecision==='rejected'){delete o.rtCancelDecision;ro.cancelRequested=true;act('reject_cancel');api.save();}
   if(o.changeDone){delete o.changeDone;ro.changeRequested=true;act('change_done');api.save();}
  }
  if(o.refundDoneNotice){delete o.refundDoneNotice;act('refund_done');api.save();}
  return out;
 }
 function syncSharedFields(ro,o){
  let changed=false;
  for(const k of ['deliveryFee','chargeFee','joinedWith','extraCash']){
   const empty=k==='joinedWith'?null:0,rv=ro[k]??empty,ov=o[k]??empty;
   if(rv!==ov){o[k]=rv;changed=true;}
  }
  if((ro.extraCash||0)>0&&ro.payment==='mixed'&&o.payment==='transfer'){
   o.payment='mixed';
   if(Number.isSafeInteger(ro.transferAmount))o.transferAmount=ro.transferAmount;
   changed=true;
  }
  return changed;
 }
 async function syncOrders(chatFilter){
  const out=[];
  for(const ro of Object.values(store.orders())){
   if(chatFilter&&ro.chat!==chatFilter)continue;
   const o=api.draftStore.get(ro.id);if(!o||o.engine!=='runtime')continue;
   const list=await syncOne(ro,o);if(list.length)out.push(...list);
  }
  let posChanged=false;
  for(const ro of Object.values(store.orders())){
   if(chatFilter&&ro.chat!==chatFilter)continue;
   const o=api.draftStore.get(ro.id);if(!o||o.engine!=='runtime'||o.stage==='cancelled')continue;
   if(syncSharedFields(ro,o))posChanged=true;
  }
  if(posChanged)api.save();
  if(out.length){store.save();await announce(chatFilter,out);}
 }
 async function pump(s){
  if(s)lastSock=s;
  if(!runtime){
   const hasPosOrders=Object.values(api.db.orders||{}).some(o=>o.engine==='runtime'&&!o.test);
   const hasRtState=Object.values(store.data().chats||{}).some(c=>c&&(c.draft||c.pending||c.payChange||c.mode==='human'));
   if(!hasPosOrders&&!hasRtState&&!engineOn())return;
   ensureRuntime();
  }
  start();
  if(!repaired){repaired=true;try{repairLegacy();}catch(e){console.warn('[TARS runtime] reparación:',e.message);}}
  await syncOrders(null);
  if(lastSock&&api.db.enabled!==false&&api.service().open!==false)await runtime.sweep();
 }
 async function posToRuntime(chat){await syncOrders(chat);}
 async function register(s,chat,ro,m,alias){
  const nId=Number(ro.id);if(Number.isSafeInteger(nId)&&api.db.next<=nId)api.db.next=nId+1;
  const ch=store.chat(chat),proofSaved=ch.posProof||null;
  const o={id:ro.id,chat,whatsappAlias:alias||null,name:clean(m?.pushName)||'Cliente',test:false,source:'whatsapp',engine:'runtime',
   createdAt:ro.createdAt||Date.now(),customerAcceptedAt:ro.createdAt||Date.now(),confirmedAt:Date.now(),stage:ro.payment==='cash'?'confirmed':'verify_transfer',
   items:ro.items.map(x=>({i:x.i,q:x.q})),delivery:ro.delivery,deliveryFee:ro.deliveryFee||0,chargeFee:ro.chargeFee||0,joinedWith:ro.joinedWith||null,
   recipientName:ro.name,recipientPhone:ro.phone,address:ro.address||null,payment:ro.payment,notes:ro.observations||'',verified:false};
  if(ro.payment==='cash')o.fulfillment='preparing';
  if(Number.isSafeInteger(ro.transferAmount))o.transferAmount=ro.transferAmount;
  if(ro.delivery==='delivery'){
   const r=ch.posRate,man=ch.posManual;
   if(man){o.deliveryPricingMode='manual';o.coords=man.coords;delete ch.posManual;}
   else{o.deliveryPricingMode='auto';if(r){o.coords=r.coords;o.km=r.km;o.routeProvider=r.provider||null;o.deliverySurcharge=r.surcharge??0;}}
  }
  if(ro.payment!=='cash')o.proof={...(proofSaved||{id:'runtime',receivedAt:Date.now()})};
  delete ch.posProof;
  await api.register(s,o);
 }
 async function runtimeToPos(s,chat,alias,m){
  for(const ro of Object.values(store.orders())){
   if(ro.chat!==chat)continue;const o=api.draftStore.get(ro.id);
   if(!o){if(ro.status!=='cancelled')await register(s,chat,ro,m,alias);continue;}
   if(o.stage==='cancelled')continue;
   if(ro.status==='cancelled'){o.stage='cancelled';delete api.db.active[chat];api.save();await api.notice(s,`🔴 Pedido #${o.id} cancelado por el cliente.`);continue;}
   let changed=false;
   if(ro.cashCollected!==!!o.cashCollectedAt)ro.cashCollected=!!o.cashCollectedAt;
   if(ro.cancelRequested===true&&!o.cancelRequested&&!['cancelled','delivered'].includes(o.stage)){
    o.cancelRequested=true;o.cancelRequestedAt=Date.now();changed=true;
    const paid=o.payment!=='cash'&&(o.verified===true||!!o.proof);
    await api.notice(s,`🔴 Pedido #${o.id}: el cliente solicita cancelar.${paid?' Tiene pago por transferencia: si apruebas, queda una devolución pendiente y se le avisa al cliente.':''} Decide en la app, en los detalles del pedido (Aprobar o Rechazar cancelación).`);
   }
   if(ro.changeRequested===true&&!o.changeRequested){
    o.changeRequested=true;o.changeNote=String(ro.changeNote||'Solicitud de cambio').slice(0,300);changed=true;
    await api.notice(s,`✏️ Pedido #${o.id}: el cliente pide un cambio: «${o.changeNote}». Revísalo con el cliente por este chat o en la app y márcalo como atendido.`);
   }
   if(ro.payment!==o.payment){
    const wasCash=o.payment==='cash';
    o.payment=ro.payment;changed=true;
    if(wasCash&&ro.payment!=='cash'&&!ro.verified){
     const ch=store.chat(chat);
     o.stage='verify_transfer';delete o.fulfillment;o.verified=false;
     o.proof={...(ch.posProof||{id:'runtime',receivedAt:Date.now()})};delete ch.posProof;
    }
    await api.notice(s,`💳 Pedido #${o.id}: el cliente cambió el pago a ${ro.payment==='cash'?'efectivo':ro.payment==='transfer'?'transferencia':'pago mixto'}. Revisa el comprobante.`);
   }
   if(Number.isSafeInteger(ro.transferAmount)&&ro.transferAmount!==o.transferAmount){o.transferAmount=ro.transferAmount;changed=true;}
   if(syncSharedFields(ro,o))changed=true;
   if(o.stage==='proof'&&!o.proof){
    const ch=store.chat(chat);
    if(ch.posProof){o.proof={...ch.posProof};delete ch.posProof;o.stage='verify_transfer';delete ro.proofRejected;changed=true;await api.notice(s,`Pedido #${o.id}: el cliente envió un nuevo comprobante. Verifica la transferencia en la app o con !pospago ${o.id}.`);}
   }else if(ro.payment!=='cash'&&!o.proof&&o.stage==='confirmed'){const ch=store.chat(chat);o.proof={...(ch.posProof||{id:'runtime',receivedAt:Date.now()})};delete ch.posProof;changed=true;}
   if(changed)api.save();
  }
 }

 // Pedidos por transferencia registrados por una versión anterior ya confirmados sin verificar: vuelven a "verificar pago".
 function repairLegacy(){
  let n=0;
  for(const o of Object.values(api.db.orders||{})){
   if(o.engine!=='runtime'||o.test||o.stage!=='confirmed'||o.payment==='cash'||o.verified===true)continue;
   if(!['pending','preparing'].includes(o.fulfillment||'preparing')||!o.proof)continue;
   o.stage='verify_transfer';delete o.fulfillment;o.legacyRepaired=Date.now();n++;
  }
  if(n){api.save();console.warn('[TARS runtime] '+n+' pedido(s) por transferencia volvieron a pendiente de verificación');}
 }

 // ── Cotización de domicilio por el encargado ──────────────────────────────────────────────────────────────────────
 function quoteStubOf(chat){return Object.values(api.db.whatsappDrafts||{}).find(o=>o.engine==='runtime'&&o.stage==='quote'&&o.rtQuoteChat===chat)||null;}
 function dropStub(o){
  delete api.db.whatsappDrafts[o.id];
  if(api.db.active[o.chat]===o.id)delete api.db.active[o.chat];
  if(api.db.draftTimers)delete api.db.draftTimers[o.id];
  if(api.db.humanChats){
   for(const [k,h] of Object.entries(api.db.humanChats)){
    if(h&&h.order===o.id){
     const archive=api.db.inboxArchive??={};
     archive[(o.test?'test:':'real:')+k]={messages:(h.messages||[]).slice(-200),at:Date.now()};
     delete api.db.humanChats[k];
     if(runtime&&o.rtQuoteChat){runtime.staffRelease(o.rtQuoteChat);const ch=store.chat(o.rtQuoteChat);ch.posHuman=false;}
    }
   }
  }
 }
 async function syncQuoteStub(s,chat,alias,m){
  const ch=store.chat(chat),aq=ch.draft&&ch.draft.awaitingQuote,stub=quoteStubOf(chat);
  if(!aq){if(stub){dropStub(stub);api.save();store.save();}return;}
  const d=ch.draft,fields={items:(d.items||[]).map(x=>({i:x.i,q:x.q})),delivery:'delivery',address:d.address||'',recipientName:d.name||'Cliente',recipientPhone:d.phone||'',payment:d.payment||null,coords:{lat:aq.loc.lat,lng:aq.loc.lng}};
  if(stub){Object.assign(stub,fields);api.save();return;}
  const o=api.draftStore.begin(chat,alias||null,d.name||clean(m?.pushName)||'Cliente');
  Object.assign(o,fields,{engine:'runtime',rtQuoteChat:chat,stage:'quote',stateRevision:0,deliveryFee:0,customerAcceptedAt:Date.now()});
  api.save();
  await api.notice(lastSock,`📍 Domicilio por cotizar · ${fields.recipientName} ${fields.recipientPhone}\n${fields.address}\nUbicación: https://maps.google.com/?q=${aq.loc.lat},${aq.loc.lng}\nCotízalo en la app (Solicitudes → Cotizar domicilio). El cliente queda esperando y la IA le avisa apenas lo cotices.`);
 }
 async function staffQuote(s,stub,fee){
  if(!Number.isSafeInteger(fee)||fee<0||fee>99999999)throw Error('Cotización inválida');
  lastSock=s||lastSock;ensureRuntime();
  const ch=store.chat(stub.rtQuoteChat),ctx={chat:ch,store,message:{text:''}};
  const r=domain.staffQuote(ctx,fee);
  if(!r.ok){dropStub(stub);api.save();store.save();throw Error(r.error);}
  ch.posManual={coords:stub.coords,fee};delete ch.posRate;
  dropStub(stub);api.save();store.save();
  await runtime.notify(stub.rtQuoteChat,[r.say,r.prompt].filter(Boolean).join('\n'));
  return 'Cotización enviada al cliente';
 }
 async function staffTake(s,p){
  lastSock=s||lastSock;ensureRuntime();
  const ch=store.chat(p.chat),ctx={chat:ch,store,message:{text:''}};
  const r=domain.staffTake(ctx,p);if(!r.ok)throw Error(r.error);
  runtime.staffRelease(p.chat);ch.posHuman=false;api.save();store.save();
  const text=[r.say,r.prompt].filter(Boolean).join('\n');
  return {text,send:()=>runtime.notify(p.chat,text)};
 }
 // ── Turno ──────────────────────────────────────────────────────────────────────────────────────────────────────────
 async function turn(m,s,body,chat,alias,{content={},kind='text',begin,hasHuman=false}={}){
  lastSock=s;ensureRuntime();start();if(!repaired){repaired=true;try{repairLegacy();}catch(e){console.warn('[TARS runtime] reparación:',e.message);}}
  const ch=store.chat(chat);
  if(ch.mode==='human'&&ch.posHuman&&!hasHuman){runtime.staffRelease(chat);ch.posHuman=false;}
  if(!adopt(chat)){
   const target=posDraftOf(chat);
   await api.changeHuman(s,target,true,'customer',{...m.key,fromMe:false},body||'[Adjunto]');
   await s.sendMessage(chat,{text:'Tu solicitud anterior quedó en revisión de un encargado, que continuará atendiéndote por este chat.'});
   return true;
  }
  await posToRuntime(chat);
  let media=null;const text=String(body||'');
  if(content.locationMessage){const l=content.locationMessage;media={type:'location',lat:l.degreesLatitude,lng:l.degreesLongitude};}
  else if(kind==='image'||kind==='document')media={type:'image',id:m.key?.id};
  else if(kind==='audio')media={type:'audio'};
  let rate=null;
  if(media?.type==='location'&&Number.isFinite(media.lat)&&Number.isFinite(media.lng)&&Math.abs(media.lat)<=90&&Math.abs(media.lng)<=180&&api.deliveryAuto()){
   try{const r=await api.quote({lat:media.lat,lng:media.lng},Date.now());if(r&&Number.isSafeInteger(r.fee)&&r.fee>=0&&r.fee<=99999999){rate=r;ch.posRate={coords:{lat:media.lat,lng:media.lng},km:r.km,provider:r.provider,surcharge:r.surcharge};}}catch{console.warn('[POS rutas] Cotización automática no disponible');}
  }
  if(media?.type==='image'){
   const d=ch.draft,expecting=(d&&d.stage==='need_proof')||(ch.payChange&&ch.payChange.stage==='need_proof');
   if(expecting){const tmp={proof:{id:m.key?.id,receivedAt:Date.now()},test:false};await api.captureProof(s,tmp,m);ch.posProof={...tmp.proof};}
  }
  await als.run({scope:chat,rate},()=>runtime.handle({chatId:chat,id:m.key?.id,text,media}));
  await runtimeToPos(s,chat,alias,m);
  try{await syncQuoteStub(s,chat,alias,m);}catch(e){console.warn('[TARS runtime] cotización pendiente:',e.message);}
  if(ch.mode==='human'&&ch.humanBy==='bot'&&!ch.posHuman){
   ch.posHuman=true;store.save();
   const rows=Object.values(store.orders()).filter(x=>x.chat===chat).sort((a,b)=>Number(b.id)-Number(a.id));
   const target=(rows[0]&&api.draftStore.get(rows[0].id))||begin?.(false);
   if(target)await api.changeHuman(s,target,true,'customer',{...m.key,fromMe:false},body||'[Adjunto]');
  }
  return true;
 }

 // Recordatorios (5 min) y reanudación: el runtime los envía solo; también sincroniza pedidos pendientes de registrar.
 function start(){
  if(timer)return;
  timer=setInterval(async()=>{try{if(!lastSock||!runtime)return;await runtime.sweep();}catch(e){console.warn('[TARS runtime] recordatorio:',e.message);}},60000);
  timer.unref?.();
 }
 function setHuman(chat,active){
  if(!chat)return;
  ensureRuntime();
  const ch=store.chat(chat);
  if(active){if(ch.mode!=='human')runtime.staffTakeover(chat);ch.posHuman=true;}
  else{runtime.staffRelease(chat);ch.posHuman=false;}
  store.save();
 }
 function stop(){if(timer){clearInterval(timer);timer=null;}}
 return {turn,pump,staffTake,staffQuote,setHuman,unsupported,stop,adopt,store,runtime:()=>ensureRuntime(),inspect:chat=>ensureRuntime().inspect(chat)};
}
module.exports={createBridge,engineOn};
