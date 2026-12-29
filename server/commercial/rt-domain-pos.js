'use strict';
// Dominio "pedidos por WhatsApp" (arroz, domicilio, pago en efectivo/transferencia/mixto).
// El agente de IA solo interpreta; TODO el estado, las validaciones y los textos de hechos viven aquí.
const {validate}=require('./rt-schema');
const norm=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9\s]/g,' ').replace(/\s+/g,' ').trim();
const words=s=>norm(s).split(' ').filter(Boolean);
const money=n=>'$'+String(n).replace(/\B(?=(\d{3})+(?!\d))/g,'.');
const DEFAULT_CATALOG=[{id:0,name:'Arroz personal',price:25000},{id:1,name:'Arroz mediano',price:45000},{id:2,name:'Arroz grande',price:65000}];
const LABEL={items:'tu pedido (producto y cantidad)',delivery:'si es a domicilio o para recoger',name:'el nombre de quien recibe',phone:'un teléfono de contacto',address:'la dirección',payment:'la forma de pago (efectivo, transferencia o mixto)'};
const LOCKED=['need_proof'];

function createPosDomain({catalog=DEFAULT_CATALOG,business='el negocio',quote=()=>7000,open=()=>true,now=Date.now,profile=()=>({}),closedMessage=()=>'',queue=null,auto=()=>true,transferInfo=()=>''}={}){
 const locWhy=()=>auto()?'cotizar el domicilio':'que el encargado cotice el domicilio';
 const proofPrompt=base=>{const info=String(transferInfo()||'').trim();return info?info+'\n'+base:base;};
 const byId=new Map(catalog.map(p=>[p.id,p]));
 const newDraft=()=>({items:[],delivery:null,name:null,phone:null,address:null,payment:null,transferAmount:null,observations:'',quote:null,proof:null,revision:0,reviewAccepted:false,amountAccepted:false,editing:false,stage:'collecting',createdAt:now()});
 const total=d=>d.items.reduce((n,x)=>n+byId.get(x.i).price*x.q,0)+(d.delivery==='delivery'&&d.quote?d.quote.fee:0);
 const missing=d=>{const m=[];if(!d.items.length)m.push('items');if(!d.delivery)m.push('delivery');if(!d.name)m.push('name');if(!d.phone)m.push('phone');if(d.delivery==='delivery'&&!d.address)m.push('address');if(!d.payment)m.push('payment');return m;};
 const cart=d=>d.items.map(x=>x.q+' x '+byId.get(x.i).name+' — '+money(byId.get(x.i).price*x.q)).join('\n');
 const summary=d=>'Resumen de tu pedido:\n'+cart(d)+(d.delivery==='delivery'?'\nDomicilio: '+(d.quote.joinedWith?'sin costo si sale junto con tu pedido #'+d.quote.joinedWith+' (si sale por separado se cobra '+money(d.quote.chargeFee)+')':money(d.quote.fee)):'')+'\nTotal: '+money(total(d))+'\n\nNombre: '+d.name+'\nTeléfono: '+d.phone+'\nEntrega: '+(d.delivery==='delivery'?'A domicilio ('+d.address+')':'Recoger en el punto')+'\nPago: '+({cash:'Efectivo',transfer:'Transferencia',mixed:'Mixto (efectivo y transferencia)'})[d.payment]+(d.observations?'\nNotas: '+d.observations:'')+'\n\n¿La información es correcta?\n\n*Si después de confirmar este pedido deseas añadir otro producto este se tomará como una orden nueva.*';
 const hourBogota=()=>Number(new Date(now()).toLocaleString('en-US',{timeZone:'America/Bogota',hour:'numeric',hour12:false}))%24;
 const greeting=()=>{const h=hourBogota();return '¡Hola! '+(h<12?'Buenos días.':h<19?'Buenas tardes.':'Buenas noches.');};
 const closedText=()=>{const m=String(closedMessage()||'').trim();return m?'Por ahora no estamos tomando pedidos: '+m+(/[.!?]$/.test(m)?'':'.'):'Por ahora no estamos tomando pedidos.';};
 // Consentimiento: sin negación al inicio; una pregunta solo se admite si el mensaje EMPIEZA con una afirmación aparte ("Sí, ¿cuánto demora?").
 const LEAD=/^\s*(?:(?:s[ií]+|dale|listo|correcto|confirmo|confirmado|perfecto|ok(?:ey)?|vale|claro|de acuerdo|est[aá] bien|as[ií] es|todo bien)(?:\s+(?:es\s+)?(?:correct[oa]|perfecto|gracias|se[ñn]or|se[ñn]ora))?)\s*[,.!;:]/i;
 const YES_ANCHOR=new Set(['si','sii','dale','ok','okay','okey','listo','correcto','correcta','claro','perfecto','vale','confirmo','confirmado','exacto','adelante','bien','continuar','continuemos','seguir','sigamos']);
 const YES_FILL=new Set(['es','la','el','lo','informacion','de','acuerdo','por','favor','gracias','senor','senora','eso','que','esta','asi','todo','pedido','mi','tal','cual','procede','proceda','confirma','muy','y','ya','si']);
 const isPureYes=text=>{const w=norm(String(text||'')).replace(/[^a-zñ\s]/g,' ').split(/\s+/).filter(Boolean);return w.length>0&&w.length<=7&&w.some(x=>YES_ANCHOR.has(x))&&w.every(x=>YES_ANCHOR.has(x)||YES_FILL.has(x));};
 const consentOk=text=>{if(/^\s*(?:no|nunca|todavia no|aun no|espera|ni)\b/.test(norm(text)))return false;return !/[?¿]/.test(text)||(LEAD.test(text)&&!/¿/.test(String(text).split(/[,.!;:]/)[0]));};
 const TOPIC_EVIDENCE={eta:/\b(demora\w*|tarda\w*|tiempo|cuando|cuanto|llega\w*|minutos?|hora|listo)\b/,service:/\b(servicio|abiert\w*|atiend\w*|atendiendo|disponible|hola|buenas|buenos)\b/,address:/\b(donde|direccion|ubicad\w*|ubicacion|queda\w*|recoger|punto|sede|local)\b/,hours:/\b(hora\w*|horario\w*|abren|abre|cierran|cierra|abierto\w*|atienden|atiende)\b/,delivery:/\b(domicilio\w*|envio\w*|llevan|llevar|recoger|recojo|entrega\w*|cobertura|zona\w*)\b/,payment:/\b(pago\w*|pagar|efectivo|transfer\w*|nequi|daviplata|tarjeta|bancolombia|medios?|mixto|mitad|resto|parte)\b/,promotions:/\b(promo\w*|descuento\w*|oferta\w*|combo\w*)\b/,policies:/\b(politica\w*|cancel\w*|devol\w*|cambio\w*|garantia|minimo|reglas?|condicion\w*)\b/};
 const deliveryAnswer=ctx=>{const d=ctx.chat.draft;if(d&&d.delivery==='delivery'){return d.quote?'El domicilio de tu pedido cuesta '+money(d.quote.fee)+'.':auto()?'El valor del domicilio se calcula con tu ubicación: compártela desde WhatsApp (📎 → Ubicación) y te digo el valor al instante.':'El valor del domicilio lo cotiza el encargado según tu ubicación: compártela desde WhatsApp (📎 → Ubicación) y te escribo con el valor apenas lo tenga.';}return auto()?'Hacemos domicilio: el valor se cotiza con tu ubicación (la compartes desde WhatsApp y te digo el valor). También puedes recoger en el punto.':'Hacemos domicilio: el valor lo cotiza el encargado con tu ubicación (la compartes desde WhatsApp y te escribo con el valor). También puedes recoger en el punto.';};
 // Domicilio: si el cliente ya tiene un pedido a domicilio, a la MISMA dirección, que todavía no salió a reparto, los pedidos siguientes viajan con él sin costo.
 const NOT_OUT=['verifying','received','preparing'];
 const joinableOrder=(ctx,d)=>{if(d.delivery!=='delivery'||!d.address)return null;const key=norm(d.address);return Object.values(ctx.store.orders()).filter(x=>x.chat===ctx.chat.id&&x.delivery==='delivery'&&NOT_OUT.includes(x.status)&&norm(x.address||'')===key).sort((a,b)=>(a.createdAt||0)-(b.createdAt||0)||Number(a.id)-Number(b.id))[0]||null;};
 const priceDelivery=(ctx,d,fee)=>{const j=joinableOrder(ctx,d);return j?{fee:0,joinedWith:j.id,chargeFee:fee}:{fee};};
 const joinNote=o=>o&&o.joinedWith?' El domicilio no se cobra mientras salga junto con el pedido #'+o.joinedWith+'; si sale por separado se cobra '+money(o.chargeFee)+'.':'';
 const activeOrders=ctx=>Object.values(ctx.store.orders()).filter(o=>o.chat===ctx.chat.id&&!['cancelled','delivered'].includes(o.status));
 const PAYNAME={cash:'efectivo',transfer:'transferencia',mixed:'pago mixto'};
 const STATUS={verifying:'Verificando pago',received:'Recibido',preparing:'Preparando',dispatched:'Despachado',ready:'Listo para recoger',delivered:'Entregado',cancelled:'Cancelado'};

 const queueOf=store=>queue?queue(store):Object.values(store.orders()).filter(o=>['received','preparing'].includes(o.status)&&(o.payment==='cash'||o.verified===true)).sort((a,b)=>(a.createdAt||0)-(b.createdAt||0)||Number(a.id)-Number(b.id));
 const queueText=(o,store)=>{
  if(o.status==='verifying')return '\nTu pedido entra a la fila cuando se verifique el pago.';
  if(!['received','preparing'].includes(o.status))return '';
  if(o.payment!=='cash'&&o.verified!==true)return '\nTu pedido entra a la fila cuando se verifique el pago.';
  const i=queueOf(store).findIndex(x=>x.id===o.id);if(i<0)return '';
  return '\n'+(i===0?'Tu pedido es el siguiente en la fila.':'Hay '+i+' pedido'+(i===1?'':'s')+' delante del tuyo (posición '+(i+1)+').');
 };
 const statusLabel=o=>o.status==='delivered'&&o.delivery==='pickup'?'Recogido':STATUS[o.status]||o.status;
 const graceMs=()=>{const g=Number((profile()||{}).graceMinutes);return (Number.isFinite(g)&&g>=0&&String((profile()||{}).graceMinutes||'')!==''?g:10)*60000;};
 const CANCEL_NOTICE='Tu pedido ya está siendo atendido, así que cancelarlo depende de la revisión de un encargado y puede tener algún costo.';
 const cancelNotice=()=>String((profile()||{}).cancelNotice||CANCEL_NOTICE).trim();
 // direct: el bot cancela con confirmación · escalate: aviso + "¿aún deseas cancelar?" + pasa a un encargado · none: ya no se puede
 const cancelMode=o=>['delivered','cancelled'].includes(o.status)?'none':(o.payment==='cash'&&(o.status==='received'||(o.status==='preparing'&&now()-(o.statusAt||o.createdAt||0)<graceMs()))?'direct':'escalate');
 const isPaid=o=>o.payment!=='cash';
 const paidNotice=o=>'El pedido #'+o.id+' ya tiene un pago por '+(o.payment==='mixed'?'transferencia (pago mixto)':'transferencia')+'. Para cancelarlo envío tu solicitud al encargado; si la aprueba, el dinero de la transferencia se te devuelve lo más pronto posible y te aviso por aquí.';
 const escalateProposal=(ctx,o)=>{ctx.chat.pending={kind:'cancel_escalate',orderId:o.id,text:(isPaid(o)?paidNotice(o):cancelNotice())+'\n\n¿Confirmas que quieres solicitar la cancelación del pedido #'+o.id+'?',at:now(),announced:false,turn:ctx.turn};return {ok:true,terminal:true,say:ctx.chat.pending.text,proposal:true};};
 const payLabel=o=>o.payment==='cash'?'Efectivo al recibir'+(o.cashCollected?' · Efectivo recibido':''):(o.payment==='mixed'?'Mixto':'Transferencia')+(o.verified?' verificada':': comprobante recibido, pendiente de verificación')+(o.payment==='mixed'&&o.transferAmount?' · Transferencia '+money(o.transferAmount)+' · Efectivo '+money(o.total-o.transferAmount):'')+(o.cashCollected&&o.payment!=='transfer'?' · Efectivo recibido':'');
 const NO_ETA='Todavía no hay un tiempo estimado configurado. Tu pedido sigue su curso y te aviso por aquí apenas cambie de estado.';
 const etaLine=o=>['received','preparing'].includes(o.status)?String((profile()||{}).eta||'').trim()?'\nTiempo estimado: '+String(profile().eta).trim()+'.':'':'';
 const orderText=(o,store)=>'Pedido #'+o.id+' · '+statusLabel(o)+'\n'+o.items.map(x=>'• '+x.q+' x '+byId.get(x.i).name).join('\n')+'\nEntrega: '+(o.delivery==='delivery'?'A domicilio ('+o.address+')':'Recoger en el punto')+(o.delivery==='delivery'?'\nDomicilio: '+(o.joinedWith?'sin costo mientras salga junto con el pedido #'+o.joinedWith+' (si sale por separado se cobra '+money(o.chargeFee)+')':money(o.deliveryFee||0)):'')+(o.extraCash?'\nPor pagar en efectivo al recibir: '+money(o.extraCash):'')+'\nTotal: '+money(o.total)+'\nPago: '+payLabel(o)+queueText(o,store)+etaLine(o);

 // Un pedido sin domicilio cobrado viaja con otro (el "ancla"). Si el ancla sale SIN él (o se cancela), deja de ir junto y se le cobra;
 // el primero de los que quedan atrás pasa a ser la nueva ancla y los demás viajan con ella.
 function chargeOrder(x,text){const fee=x.chargeFee||0,old=x.total;x.joinedWith=null;x.deliveryFee=fee;x.total+=fee;if(x.payment==='transfer'){x.payment='mixed';x.transferAmount=old;}if(x.payment!=='cash')x.extraCash=(x.extraCash||0)+fee;return {chat:x.chat,text};}
 function leaveGroup(store,o,{together=[],reason='dispatch'}={}){
  const out=[];if(o.delivery!=='delivery')return out;
  const ids=new Set([o.id,...together]),orders=Object.values(store.orders()),by=(a,b)=>(a.createdAt||0)-(b.createdAt||0)||Number(a.id)-Number(b.id);
  if(reason!=='cancel'&&o.joinedWith&&!ids.has(o.joinedWith)){
   const a=store.orders()[o.joinedWith];
   if(a&&NOT_OUT.includes(a.status))out.push(chargeOrder(o,'🛵 Tu pedido #'+o.id+' salió por separado del pedido #'+a.id+', por eso se le cobra el domicilio ('+money(o.chargeFee||0)+'). Nuevo total: '+money(o.total+(o.chargeFee||0))+'.'));
  }
  const left=orders.filter(x=>x.joinedWith===o.id&&NOT_OUT.includes(x.status)&&!ids.has(x.id)).sort(by);
  if(left.length){
   const nu=left[0];
   out.push(chargeOrder(nu,'🛵 El pedido #'+o.id+(reason==='cancel'?' se canceló':' salió a reparto sin el pedido #'+nu.id)+', por eso al pedido #'+nu.id+' se le cobra el domicilio ('+money(nu.chargeFee||0)+'). Nuevo total: '+money(nu.total+(nu.chargeFee||0))+'.'));
   for(const x of left.slice(1))x.joinedWith=nu.id;
  }
  return out;
 }
 const excessText=x=>x.extraCash>0?'Debes cancelar el excedente de '+money(x.extraCash)+' en efectivo cuando llegue '+'tu pedido.':'';
 const mergeNotices=list=>{const m=new Map();for(const n of list){if(!n)continue;m.set(n.chat,(m.get(n.chat)?m.get(n.chat)+'\n\n':'')+n.text);}return [...m].map(([chat,text])=>({chat,text}));};
 // Acciones del encargado (cocina / caja). El cliente nunca las ejecuta.
 function staffAction(store,id,action){
  const o=store.orders()[id];if(!o)return {ok:false,error:'Pedido no encontrado'};
  const eta=String((profile()||{}).eta||'').trim(),n=text=>({chat:o.chat,text}),done=list=>{const ns=mergeNotices(list);return {ok:true,notice:ns[0],notices:ns};};
  if(action==='verify'){
   if(o.payment==='cash')return {ok:false,error:'Es un pedido en efectivo'};
   if(o.verified)return {ok:true};
   o.verified=true;o.paymentStatus='Pago verificado';
   if(o.status==='verifying'){o.status='received';o.statusAt=now();}
   return done([n('✅ Pago del pedido #'+o.id+' verificado. Tu pedido quedó confirmado y entra a la fila.'+queueText(o,store))]);
  }
  if(action==='cancel'){
   if(o.status==='delivered')return {ok:false,error:'El pedido ya fue entregado'};
   if(o.status==='cancelled')return {ok:true};
   const asked=o.cancelRequested===true;o.status='cancelled';o.statusAt=now();o.cancelRequested=false;
   const refund=o.refundPending===true?' El dinero de tu transferencia se te devolverá lo más pronto posible; te aviso por aquí cuando esté hecho.':'';
   return done([n((asked?'Tu pedido #'+o.id+' fue cancelado, como lo solicitaste.':'Tu pedido #'+o.id+' fue cancelado.')+refund+(refund||asked?'':' Si tienes dudas, escríbenos por aquí.')),...leaveGroup(store,o,{reason:'cancel'})]);
  }
  if(action==='reject_cancel'){
   o.cancelRequested=false;
   return done([n('No fue posible cancelar el pedido #'+o.id+' porque ya está en curso. Tu pedido sigue su camino y te aviso por aquí cuando cambie de estado.')]);
  }
  if(action==='change_done'){
   o.changeRequested=false;
   return done([n('El encargado ya revisó tu solicitud de cambio del pedido #'+o.id+'. Si necesitas algo más, escríbeme por aquí.')]);
  }
  if(action==='refund_done'){
   o.refundPending=false;
   return done([n('Ya se hizo la devolución del dinero del pedido #'+o.id+'. Si no lo ves reflejado pronto, escríbeme por aquí.')]);
  }
  if(action==='dispatch_group'){
   if(o.delivery!=='delivery')return {ok:false,error:'Despachar es solo para domicilios'};
   if(['cancelled','delivered','dispatched'].includes(o.status))return {ok:false,error:'El pedido ya está '+STATUS[o.status].toLowerCase()};
   if(o.status==='verifying')return {ok:false,error:'Primero verifica el pago'};
   const members=Object.values(store.orders()).filter(x=>x.joinedWith===o.id&&['received','preparing'].includes(x.status));
   const all=[o,...members],ids=all.map(x=>x.id);
   for(const x of all){x.status='dispatched';x.statusAt=now();}
   const extra=[];for(const x of all)extra.push(...leaveGroup(store,x,{together:ids}));
   const ex=all.filter(x=>x.extraCash>0).map(x=>all.length>1?'Del pedido #'+x.id+' debes cancelar el excedente de '+money(x.extraCash)+' en efectivo cuando llegue.':excessText(x));
   return done([n((all.length>1?'🛵 Tus pedidos '+ids.map(x=>'#'+x).join(', ').replace(/, ([^,]*)$/,' y $1')+' van en camino juntos.':'🛵 Tu pedido #'+o.id+' va en camino.')+(ex.length?' '+ex.join(' '):'')),...extra]);
  }
  if(['cancelled','delivered'].includes(o.status))return {ok:false,error:'El pedido ya está '+STATUS[o.status].toLowerCase()};
  if(o.status==='verifying'&&action!=='deliver')return {ok:false,error:'Primero verifica el pago'};
  const rules={
   prepare:['preparing',x=>x.status==='received','Solo se prepara un pedido recién recibido','👨‍🍳 Tu pedido #'+o.id+' ya está en preparación.'+(eta?' Tiempo estimado: '+eta+'.':'')],
   dispatch:['dispatched',x=>x.delivery==='delivery','Despachar es solo para domicilios','🛵 Tu pedido #'+o.id+' va en camino.'],
   ready:['ready',x=>x.delivery==='pickup','"Listo para recoger" es solo para pedidos de recogida','✅ Tu pedido #'+o.id+' está listo para recoger.'],
   deliver:['delivered',()=>true,'','📦 Tu pedido #'+o.id+' fue entregado. ¡Gracias por tu compra!']
  };
  const r=rules[action];if(!r)return {ok:false,error:'Acción desconocida'};if(!r[1](o))return {ok:false,error:r[2]};
  if(o.status===r[0])return {ok:true};
  const wasPending=NOT_OUT.includes(o.status);o.status=r[0];o.statusAt=now();
  const extra=(wasPending&&(r[0]==='dispatched'||r[0]==='delivered'))?leaveGroup(store,o,{}):[];
  return done([n(r[3]+(r[0]==='dispatched'&&o.extraCash>0?' '+excessText(o):'')),...extra]);
 }

 function finalize(ctx,paymentStatus){
  const {chat,store}=ctx,d=chat.draft,id=store.newOrderId();
  store.orders()[id]={id,chat:chat.id,items:structuredClone(d.items),total:total(d),delivery:d.delivery,name:d.name,phone:d.phone,address:d.address,payment:d.payment,transferAmount:d.transferAmount,observations:d.observations,deliveryFee:d.delivery==='delivery'&&d.quote?d.quote.fee:0,chargeFee:d.delivery==='delivery'&&d.quote?(d.quote.chargeFee??d.quote.fee):0,joinedWith:d.quote?.joinedWith||null,status:d.payment==='cash'?'received':'verifying',statusAt:now(),paymentStatus,verified:false,createdAt:now()};
  chat.draft=null;chat.pending=null;
  return id;
 }
 // Lleva el borrador al siguiente paso según lo que ya tiene. Nunca borra datos.
 function advance(ctx){
  const {chat}=ctx,d=chat.draft;if(!d)return;
  if(d.awaitingQuote&&d.delivery!=='delivery')delete d.awaitingQuote;
  if(d.stage==='need_proof')return;
  const miss=missing(d);
  if(miss.length){d.stage='collecting';chat.pending=null;return;}
  if(d.delivery==='delivery'&&!d.quote){if(d.awaitingQuote){d.stage='await_quote';chat.pending=null;return;}d.stage='need_location';chat.pending=null;return;}
  if(!d.reviewAccepted){
   if(d.editing){d.stage='collecting';return;}
   if(!chat.pending||chat.pending.kind!=='review'||chat.pending.revision!==d.revision)chat.pending={kind:'review',revision:d.revision,text:summary(d),at:now(),announced:false,turn:ctx.turn};
   d.stage='confirming';return;
  }
  if(d.payment==='cash'){ctx.finalized=finalize(ctx,'Efectivo pendiente de recibir');return;}
  if(d.payment==='transfer'){d.stage='need_proof';chat.pending=null;return;}
  if(d.transferAmount==null){d.stage='need_amount';chat.pending=null;return;}
  if(!d.amountAccepted){
   const t=total(d);
   if(!(d.transferAmount>0&&d.transferAmount<t)){d.transferAmount=null;d.stage='need_amount';return;}
   if(!chat.pending||chat.pending.kind!=='amount'||chat.pending.revision!==d.revision)chat.pending={kind:'amount',revision:d.revision,text:'¿Transfieres '+money(d.transferAmount)+' y pagas '+money(t-d.transferAmount)+' en efectivo al recibir? Responde sí o dime el valor correcto.',at:now(),announced:false,turn:ctx.turn};
   d.stage='confirming';return;
  }
  d.stage='need_proof';chat.pending=null;
 }

 // --- Datos faltantes: se dicen UNA vez; si llegan uno por uno no se responde; si pregunta algo, se responde y se invita a continuar una sola vez.
 const labelsOf=d=>d.stage==='need_location'?'tu ubicación de WhatsApp':d.stage==='need_amount'?'cuánto vas a transferir':missing(d).map(k=>LABEL[k]).join(', ');
 const incomplete=d=>!!d&&!d.editing&&((d.stage==='collecting'&&missing(d).length>0)||d.stage==='need_location'||d.stage==='need_amount');
 function collectPolicy(ctx,{saved=[],said=[],usedInfo=false,changed=[]}={}){
  const {chat}=ctx,d=chat.draft;
  if(d&&changed.length&&!d.editing&&['collecting','need_location','need_amount'].includes(d.stage)&&!chat.payChange){
   const L=k=>({items:()=>'tu pedido',delivery:()=>'la entrega ('+(d.delivery==='delivery'?'a domicilio':'recoger en el punto')+')',name:()=>'el nombre ('+d.name+')',phone:()=>'el teléfono ('+d.phone+')',address:()=>'la dirección ('+d.address+')',payment:()=>'el método de pago ('+({cash:'efectivo',transfer:'transferencia',mixed:'mixto'})[d.payment]+')'})[k](),parts=[...new Set(changed)].map(L);
   const m=d.stage==='collecting'?missing(d):[];
   d.askedContinue=true;
   return {mode:'ack',text:'Listo, actualicé '+parts.join(' y ')+'.',prompt:m.length?'Aún falta: '+m.map(k=>LABEL[k]).join(', ')+'.'+(d.delivery==='delivery'&&!d.quote?'\nPara '+locWhy()+', compárteme tu ubicación desde WhatsApp (📎 → Ubicación).':''):null};
  }
  if(d&&!d.editing&&!chat.pending&&!chat.payChange&&(d.stage==='need_location'||d.stage==='need_amount')&&d.promptedStage===d.stage+':'+d.revision){
   if(saved.length)d.askedContinue=false;
   if(usedInfo){if(d.askedContinue)return {mode:'plain'};d.askedContinue=true;return {mode:'note',text:'¿Deseas continuar con tu pedido? Aún falta: '+labelsOf(d)+'.'};}
   return said.length?null:{mode:'silent'};
  }
  if(!d||d.stage!=='collecting'||d.editing||chat.pending||chat.payChange)return null;
  const m=missing(d);if(!m.length||!d.missingAnnounced)return null;
  if(saved.length)d.askedContinue=false;
  if(usedInfo){if(d.askedContinue)return {mode:'plain'};d.askedContinue=true;return {mode:'note',text:'¿Deseas continuar con tu pedido? Aún falta: '+m.map(k=>LABEL[k]).join(', ')+'.'+(d.delivery==='delivery'&&!d.quote?'\nPara '+locWhy()+', compárteme tu ubicación desde WhatsApp (📎 → Ubicación).':'')};}
  if(!said.length)return {mode:'silent'};
  return null;
 }
 const humanAgo=ms=>{const min=Math.max(1,Math.round(ms/60000));if(min<60)return min+(min===1?' minuto':' minutos');const h=Math.round(min/60);if(h<24)return h+(h===1?' hora':' horas');const dd=Math.round(h/24);return dd+(dd===1?' día':' días');};
 function reminderText(ctx){
  const d=ctx.chat.draft;if(!incomplete(d))return null;
  if(d.stage==='need_location')return '👋 Vi que estabas haciendo un pedido. Para terminarlo, compárteme tu ubicación desde WhatsApp (📎 → Ubicación) '+(auto()?'y así cotizo el domicilio.':'para que el encargado cotice el domicilio.');
  if(d.stage==='need_amount')return '👋 Vi que estabas haciendo un pedido. Para terminarlo, dime cuánto vas a transferir; el resto se paga en efectivo al recibir.';
  return '👋 Vi que estabas haciendo un pedido. Por favor termina de enviarme los datos que faltan: '+labelsOf(d)+'.';
 }
 function openResume(ctx,gap){
  const {chat}=ctx,d=chat.draft;if(!incomplete(d))return;
  const L=[d.items.length?cart(d):'(todavía sin productos)'];
  if(d.delivery)L.push('Entrega: '+(d.delivery==='delivery'?'A domicilio'+(d.address?' ('+d.address+')':''):'Recoger en el punto'));
  if(d.name)L.push('Nombre: '+d.name);if(d.phone)L.push('Teléfono: '+d.phone);
  if(d.payment)L.push('Pago: '+({cash:'Efectivo',transfer:'Transferencia',mixed:'Mixto (efectivo y transferencia)'})[d.payment]);
  chat.pending={kind:'resume',text:'¡Hola de nuevo! Hace '+humanAgo(gap)+' hiciste una solicitud:\n'+L.join('\n')+'\n\nPero faltaron estos datos: '+labelsOf(d)+'.\n¿Deseas continuar con esta solicitud o prefieres hacer una orden nueva?',at:now(),announced:false,turn:ctx.turn};
 }
 function nextPrompt(ctx){
  const {chat}=ctx,d=chat.draft;
  if(!d){const pc=chat.payChange;if(!pc)return '';if(chat.pending)return chat.pending.text;return pc.stage==='need_amount'?'¿Cuánto vas a transferir? El resto se paga en efectivo al recibir.':proofPrompt('Envíame la foto del comprobante de la transferencia para confirmar el cambio.');}
  if(chat.pending)return chat.pending.text;
  switch(d.stage){
   case 'collecting':{const m=missing(d),loc=d.delivery==='delivery'&&!d.quote?'\nPara '+locWhy()+', compárteme tu ubicación desde WhatsApp (📎 → Ubicación).':'';if(!d.editing&&m.length)d.missingAnnounced=true;return d.editing?'¿Qué deseas cambiar de tu pedido?':m.length?'Para tomar tu pedido correctamente me falta: '+m.map(k=>LABEL[k]).join(', ')+'. Puedes enviarlos en uno o varios mensajes.'+loc:'';}
   case 'await_quote':return 'Estoy esperando que el encargado cotice tu domicilio; te aviso por aquí apenas lo tenga. Si prefieres recoger en el punto, dímelo.';
   case 'need_location':d.promptedStage='need_location:'+d.revision;return 'Compárteme tu ubicación desde WhatsApp para '+locWhy()+'.';
   case 'need_amount':d.promptedStage='need_amount:'+d.revision;return '¿Cuánto vas a transferir? El resto se paga en efectivo al recibir.';
   case 'need_proof':return proofPrompt('Envíame la foto del comprobante de la transferencia para terminar.');
   default:return '';
  }
 }
 const grounded={
  phone:(v,text)=>{const d=String(v).replace(/\D/g,'').replace(/^57(?=\d{10}$)/,'');return /^\d{10}$/.test(d)&&text.replace(/\D/g,'').includes(d)?d:null;},
  name:(v,text)=>{const w=typeof v==='string'?words(v):[],src=new Set(words(text));return w.length&&w.length<=6&&!/\d/.test(v)&&w.every(x=>src.has(x))?v.trim():null;},
  address:(v,text)=>{const w=typeof v==='string'?words(v):[],src=new Set(words(text));if(!(w.length&&v.length<=240&&!/(?<!\d)3\d{2}[\s.-]?\d{3}[\s.-]?\d{4}(?!\d)/.test(v)&&w.every(x=>src.has(x))))return null;const t=v.trim(),c=t.replace(/^(?:(?:es|queda|va|ser[aá]|seria)\s+)?(?:pa'?l|pa|para)\s+(?:el\s+|la\s+)?/i,'').trim();return c.length>=3?c:t;}   // quita muletillas como "es pal" / "pa la"
 };
 const quoted=(q,text)=>typeof q==='string'&&norm(q).length>=2&&(' '+norm(text)+' ').includes(' '+norm(q)+' ');

 // Tamaño sin decir: si hay varias opciones del mismo producto (personal, mediano, grande) y el cliente no dijo cuál, se pregunta en vez de adivinar.
 function sizeAmbiguity(items,quoteText){
  const qw=words(quoteText||'');
  for(const it of items||[]){
   const p=byId.get(it.i);if(!p)continue;
   const pw=words(p.name),first=pw[0],fam=catalog.filter(c=>words(c.name)[0]===first);
   if(fam.length<2)continue;
   const dist=pw.filter(w=>!fam.every(c=>words(c.name).includes(w)));
   if(!dist.length)continue;
   const hit=dist.some(dw=>qw.some(tw=>tw.length>=3&&(tw.startsWith(dw.slice(0,5))||dw.startsWith(tw.slice(0,5)))));
   if(!hit){const l=fam.map(c=>c.name+' ('+money(c.price)+')');return 'Tenemos '+(l.length>1?l.slice(0,-1).join(', ')+' y '+l[l.length-1]:l[0])+'. ¿De cuál quieres?';}
  }
  return null;
 }
 // Aplica al borrador los datos del pedido anterior SOLO en lo que el cliente aún no dio; fields limita qué datos se ofrecieron; skip es el que quiere cambiar.
 function applyBase(ctx,nd,base,fields,skip){
  const want=f=>(!fields||fields.includes(f))&&f!==skip;
  if(want('name')&&!nd.name&&base.name)nd.name=base.name;
  if(want('phone')&&!nd.phone&&base.phone)nd.phone=base.phone;
  if(want('delivery')&&!nd.delivery&&base.delivery)nd.delivery=base.delivery;
  if(nd.delivery==='delivery'&&!nd.address&&base.address&&(want('address')||want('delivery'))&&skip!=='address')nd.address=base.address;
  if(want('payment')&&!nd.payment&&base.payment)nd.payment=base.payment;
  if(nd.delivery==='delivery'&&nd.address&&nd.address===base.address&&!nd.quote&&base.deliveryFee!==undefined)nd.quote=priceDelivery(ctx,nd,base.chargeFee??base.deliveryFee);
 }
 const tools={
  save_info:{description:'Guarda TODO lo que el cliente dio en este mensaje (una o varias líneas, cualquier orden). items es el carrito completo deseado. name, phone y address se copian tal como los escribió el cliente (la dirección no incluye teléfono, nombre ni muletillas como "es pa", "mándalo a", "queda en"). delivery es pickup si dice que recoge, pasa o va por el pedido ("yo paso", "paso por él", "lo recojo", "voy por él") y delivery si pide domicilio o envío. Para cambiar items agrega quotes.items con las palabras del cliente. Omite lo que no dijo.',
   schema:{type:'object',additionalProperties:false,properties:{
    items:{type:'array',minItems:1,maxItems:20,items:{type:'object',required:['i','q'],additionalProperties:false,properties:{i:{type:'integer',minimum:0,maximum:99},q:{type:'integer',minimum:1,maximum:30}}}},
    delivery:{type:'string',enum:['pickup','delivery']},name:{type:'string',maxLength:120},phone:{type:'string',maxLength:30},address:{type:'string',maxLength:240},
    payment:{type:'string',enum:['cash','transfer','mixed']},transferAmount:{type:'integer',minimum:1,maximum:10000000},observations:{type:'string',maxLength:240},
    quotes:{type:'object',additionalProperties:false,properties:{items:{type:'string',maxLength:200},transferAmount:{type:'string',maxLength:80}}}}},
   run(ctx,args){
    const {chat,message}=ctx,text=message.text||'';
    if(!open())return {ok:true,terminal:true,say:closedText()+(chat.draft?' Tu solicitud queda guardada para cuando abramos.':'')+' Puedes consultar el menú, el horario o el estado de tus pedidos.'};
    let d=chat.draft;
    // Cambiar el pago de un pedido YA registrado no es una solicitud nueva.
    const only=Object.keys(args).filter(k=>k!=='quotes');
    if(!d&&activeOrders(ctx).length&&only.length&&only.every(k=>k==='payment'||k==='transferAmount')&&(args.payment||chat.payChange)){
     const a={payment:args.payment||chat.payChange.payment};if(args.transferAmount!==undefined){a.transferAmount=args.transferAmount;if(args.quotes?.transferAmount)a.quotes={transferAmount:args.quotes.transferAmount};}
     return tools.modify_order.run(ctx,a);
    }
    const next=d?structuredClone(d):newDraft(),saved=[],changed=[];let sizeAsk=null;
    if(args.items!==undefined){
     if(new Set(args.items.map(x=>x.i)).size!==args.items.length||args.items.some(x=>!byId.has(x.i)))return {ok:false,error:'Producto inválido. Catálogo: '+catalog.map(p=>p.id+'='+p.name).join(', ')};
     const canon=a=>JSON.stringify([...a].map(({i,q})=>({i,q})).sort((a,b)=>a.i-b.i));
     if(canon(args.items)!==canon(next.items)){
      if(!quoted(args.quotes?.items,text))return {ok:false,error:'Para cambiar el pedido incluye quotes.items con las palabras exactas del cliente.'};
      const prevIds=new Set(next.items.map(x=>x.i));
      sizeAsk=sizeAmbiguity(args.items.filter(x=>!prevIds.has(x.i)),args.quotes.items);
      if(!sizeAsk){if(next.items.length)changed.push('items');next.items=args.items.map(({i,q})=>({i,q}));saved.push('items');}
     }
    }
    if(args.delivery!==undefined&&args.delivery!==next.delivery){if(next.delivery)changed.push('delivery');next.delivery=args.delivery;saved.push('delivery');if(args.delivery==='pickup'){next.address=null;next.quote=null;}}
    for(const k of ['phone','name','address']){
     if(args[k]===undefined)continue;
     const v=grounded[k](args[k],text);
     if(v===null)return {ok:false,key:k,userSay:k==='phone'&&text.replace(/\D/g,'').length>=6?'Ese teléfono no parece válido: debe tener 10 dígitos. ¿Me lo envías de nuevo?':undefined,error:{phone:'El teléfono debe tener 10 dígitos y aparecer en el mensaje del cliente.',name:'El nombre debe copiarse del mensaje del cliente.',address:'La dirección debe copiarse del mensaje del cliente, sin teléfono ni nombre.'}[k]};
     if(v!==next[k]){if(next[k]){changed.push(k);if(k==='address')next.quote=null;}next[k]=v;saved.push(k);}
    }
    if(args.payment!==undefined&&args.payment!==next.payment){if(next.payment)changed.push('payment');next.payment=args.payment;saved.push('payment');if(args.payment!=='mixed'){next.transferAmount=null;next.amountAccepted=false;}}
    if(args.transferAmount!==undefined){
     if(next.payment!=='mixed'&&args.payment===undefined)return {ok:false,error:'El monto aplica solo al pago mixto; indica payment:"mixed".'};
     if(!quoted(args.quotes?.transferAmount,text))return {ok:false,error:'Incluye quotes.transferAmount con las palabras exactas del cliente sobre el monto.'};
     if(args.transferAmount!==next.transferAmount){next.transferAmount=args.transferAmount;next.amountAccepted=false;saved.push('transferAmount');}
    }
    if(args.observations!==undefined){const w=words(args.observations),src=new Set(words(text+' '+(next.observations||'')));if(!w.every(x=>src.has(x)))return {ok:false,error:'Las observaciones deben salir del mensaje del cliente.'};if(args.observations!==next.observations){next.observations=args.observations.trim();saved.push('observations');}}
    if(!saved.length){
     if(sizeAsk)return {ok:true,terminal:true,say:sizeAsk,saved:[]};
     if(d&&d.editing&&d.editTurn!==ctx.turn){d.editing=false;advance(ctx);return {ok:true,saved:[],info:'Sin cambios: se vuelve a mostrar el resumen para confirmar.'};}
     return {ok:true,info:'No hay datos nuevos para guardar en este mensaje.',saved:[]};
    }
    // Aún no hay comprobante: la misma solicitud se actualiza y se vuelve a confirmar (si el pago era mixto, el monto se pregunta de nuevo porque el total cambió).
    if(next.stage==='need_proof'){next.stage='collecting';if(saved.some(k=>['items','delivery','address'].includes(k)))next.transferAmount=null;}
    next.revision++;next.editing=false;
    // Solo el monto de una transferencia no obliga a revisar de nuevo el pedido completo.
    if(!saved.every(k=>k==='transferAmount')){next.reviewAccepted=false;next.amountAccepted=false;}
    chat.draft=next;chat.pending=null;advance(ctx);
    if(sizeAsk)return {ok:true,terminal:true,say:sizeAsk,saved,changed};   // lo demás quedó guardado; solo falta el tamaño
    return {ok:true,saved,changed,info:'Guardado: '+saved.join(', ')};
   }},
  answer_proposal:{description:'El cliente responde a la propuesta pendiente (state.pending). accept = está de acuerdo; reject = no está de acuerdo sin dar un cambio; change = quiere cambiar algo (luego usa save_info). Si la propuesta ofrece reutilizar datos del pedido anterior y el cliente dice cuál dato quiere cambiar ("cambia el nombre", "otra dirección") usa decision change con field = ese dato, aunque no haya dado aún el valor nuevo. Cualquier forma de decirlo.',
   schema:{type:'object',required:['decision'],additionalProperties:false,properties:{decision:{type:'string',enum:['accept','reject','change']},field:{type:'string',enum:['name','phone','delivery','address','payment']}}},
   run(ctx,args){
    const {chat,message}=ctx,p=chat.pending,d=chat.draft;
    if(!p)return {ok:false,error:'No hay una propuesta pendiente.'};
    if(p.turn!==undefined&&p.turn===ctx.turn)return {ok:false,error:'Esa propuesta se acaba de generar con este mismo mensaje: el cliente todavía no la ha visto ni respondido. Termina el turno con reply.'};
    if(args.decision!=='accept'&&isPureYes(message.text))return {ok:false,error:'El cliente aceptó de forma explícita: usa decision accept.'};
    if(args.decision==='accept'){
     const text=message.text||'';
     if(!consentOk(text))return {ok:false,error:'La aceptación debe ser explícita: empieza con una afirmación (sí, dale, correcto…), sin negaciones y sin que la pregunta sea el mensaje completo.'};
     if(p.kind==='stuck'){chat.pending=null;return {ok:true,terminal:true,appendPrompt:true,say:'Perfecto, seguimos con tu pedido.'};}
     if(p.kind==='pay_amount'){chat.pending=null;if(chat.payChange)chat.payChange.stage='need_proof';return {ok:true,info:'Monto aceptado.'};}
     if(p.kind==='cancel_order'){
      const o=ctx.store.orders()[p.orderId];chat.pending=null;
      if(!o)return {ok:true,terminal:true,say:'No encuentro ese pedido.'};
      const mode=cancelMode(o);
      if(mode==='escalate')return escalateProposal(ctx,o);   // cambió de estado mientras el cliente respondía
      if(mode==='none')return {ok:true,terminal:true,say:'El pedido #'+o.id+' ya no se puede cancelar.'};
      o.status='cancelled';o.statusAt=now();chat.payChange=null;const gl=leaveGroup(ctx.store,o,{reason:'cancel'});return {ok:true,terminal:true,say:'Pedido #'+o.id+' cancelado. No se registró ningún cobro.'+gl.map(x=>'\n\n'+x.text).join('')};
     }
     if(p.kind==='resume'){
      chat.pending=null;if(d){d.reminded=false;d.missingAnnounced=false;d.askedContinue=false;}
      return {ok:true,terminal:true,appendPrompt:true,say:'Perfecto, continuemos con tu pedido.'};
     }
     if(p.kind==='reuse_data'){
      const base=ctx.store.orders()[p.orderId],nd=chat.draft;chat.pending=null;
      if(!base||!nd)return {ok:false,error:'No hay solicitud nueva para completar.'};
      applyBase(ctx,nd,base,p.fields);
      nd.revision++;advance(ctx);
      return {ok:true,info:'Datos del pedido anterior aplicados al pedido nuevo.'};
     }
     if(p.kind==='change_escalate'){
      const o=ctx.store.orders()[p.orderId];chat.pending=null;if(o){o.changeRequested=true;o.changeRequestedAt=now();o.changeNote=String(chat.lastUserText||message.text||'').slice(0,300);}
      return {ok:true,terminal:true,say:'Anoté tu solicitud de cambio para el pedido #'+(o?o.id:'')+'. El encargado la revisa según cómo vaya la preparación y te aviso por aquí con su respuesta.'};
     }
     if(p.kind==='cancel_escalate'){
      const o=ctx.store.orders()[p.orderId];chat.pending=null;chat.payChange=null;if(o){o.cancelRequested=true;o.cancelRequestedAt=now();}
      return {ok:true,terminal:true,say:o&&isPaid(o)?'Listo, envié tu solicitud de cancelación del pedido #'+o.id+' al encargado. Si la aprueba, el dinero de la transferencia se te devuelve lo más pronto posible. Te aviso por aquí apenas responda.':'Listo, envié tu solicitud de cancelación del pedido #'+(o?o.id:'')+' al encargado. Te aviso por aquí apenas responda.'};
     }
     if(!open()&&(p.kind==='review'||p.kind==='amount'))return {ok:true,terminal:true,say:closedText()+' Tu solicitud queda guardada y podrás confirmarla cuando abramos.'};
     if(!d||p.revision!==d.revision)return {ok:false,error:'La propuesta cambió; vuelve a revisarla.'};
     if(p.kind==='review'&&d.quote?.joinedWith){
      const j=ctx.store.orders()[d.quote.joinedWith];
      if(!j||!NOT_OUT.includes(j.status)){const id=d.quote.joinedWith,fee=d.quote.chargeFee;d.quote={fee};d.revision++;chat.pending=null;advance(ctx);return {ok:true,say:'El pedido #'+id+' ya salió a reparto, así que a este pedido sí se le cobra el domicilio ('+money(fee)+').'};}
     }
     if(p.kind==='review')d.reviewAccepted=true;else if(p.kind==='amount')d.amountAccepted=true;
     chat.pending=null;advance(ctx);
     if(ctx.finalized)return {ok:true,terminal:!/[?¿]/.test(text),say:'Pedido #'+ctx.finalized+' registrado. Total '+money(ctx.store.orders()[ctx.finalized].total)+'. Pago en efectivo al recibir.'+joinNote(ctx.store.orders()[ctx.finalized])};
     return {ok:true,info:'Propuesta aceptada.'};
    }
    if(p.kind==='stuck'){chat.draft=null;chat.pending=null;return {ok:true,terminal:true,say:'Listo, cancelé tu solicitud y no quedó ningún cobro. Cuando quieras pedir de nuevo, escríbeme.'};}
    chat.pending=null;
    if(p.kind==='reuse_data'){
     const base=ctx.store.orders()[p.orderId];
     if(args.decision==='change'&&args.field&&base&&d){applyBase(ctx,d,base,p.fields,args.field);d.revision++;advance(ctx);return {ok:true,info:'Se mantuvieron los demás datos del pedido anterior; solo falta '+args.field+'. Termina el turno con reply.'};}
     return {ok:true,info:'El cliente quiere datos nuevos: pídele solo lo que falte.'};
    }
    if(p.kind==='resume'){
     const nd=newDraft();if(d){nd.name=d.name;nd.phone=d.phone;}chat.draft=nd;
     return {ok:true,terminal:true,appendPrompt:true,say:'Listo, empecemos una orden nueva.'+(nd.name||nd.phone?' Conservé tu '+[nd.name&&'nombre',nd.phone&&'teléfono'].filter(Boolean).join(' y ')+'.':'')};
    }
    if(p.kind==='pay_amount'){if(chat.payChange){chat.payChange.stage='need_amount';chat.payChange.transferAmount=null;}return {ok:true,info:'Monto descartado; pregunta cuánto transferirá.'};}
    if(p.kind==='change_escalate')return {ok:true,terminal:true,say:'Listo, tu pedido sigue igual. Si quieres otro producto aparte, puedo tomarte un pedido nuevo.'};
    if(p.kind==='cancel_order'||p.kind==='cancel_escalate')return {ok:true,terminal:true,say:'Listo, tu pedido sigue su curso.'};
    if(p.kind==='amount'){d.transferAmount=null;d.amountAccepted=false;d.revision++;advance(ctx);return {ok:true,info:'Monto descartado; pregunta cuánto transferirá.'};}
    d.reviewAccepted=false;d.editing=true;d.editTurn=ctx.turn;d.revision++;advance(ctx);
    return {ok:true,info:args.decision==='change'?'El cliente quiere cambiar algo; guarda el cambio con save_info.':'El cliente no aprobó el resumen; pregunta qué cambiar.'};
   }},
  modify_order:{description:'Cambiar el método de pago de un pedido YA registrado (state.orders), no de una solicitud abierta. Si el pedido ya tiene comprobante, el sistema lo pasa a un encargado. Para mixed incluye transferAmount con quotes.transferAmount.',
   schema:{type:'object',required:['payment'],additionalProperties:false,properties:{orderId:{type:'string',maxLength:12},payment:{type:'string',enum:['cash','transfer','mixed']},transferAmount:{type:'integer',minimum:1,maximum:10000000},quotes:{type:'object',additionalProperties:false,properties:{transferAmount:{type:'string',maxLength:80}}}}},
   run(ctx,args){
    const {chat,message}=ctx,act=activeOrders(ctx),mt=norm(message.text||'');
    if(!chat.payChange&&(!TOPIC_EVIDENCE.payment.test(mt)||/\bno\b(?:\s+\w+){0,3}\s+(?:cambiar|cambio)\b(?:\s+\w+){0,3}\s+(?:pago|metodo|forma)\b/.test(mt)))return {ok:false,error:'El cliente no pidió cambiar el método de pago en este mensaje. Para agregar o cambiar productos, dirección o entrega de un pedido registrado usa request_order_change.'};
    // Con una solicitud abierta el cambio de pago se aplica a ESA solicitud (no a un pedido ya registrado).
    if(chat.draft){const a={payment:args.payment};if(args.transferAmount!==undefined){a.transferAmount=args.transferAmount;if(args.quotes?.transferAmount)a.quotes={transferAmount:args.quotes.transferAmount};}return tools.save_info.run(ctx,a);}
    const o=args.orderId?act.find(x=>Number(x.id)===Number(args.orderId)):(act.length===1?act[0]:null);
    if(!o)return {ok:true,terminal:true,say:act.length?'¿A cuál pedido le cambio el pago? '+act.map(x=>'#'+x.id+' ('+money(x.total)+')').join(' · '):'No tienes pedidos registrados para cambiar.'};
    if(o.payment!=='cash'){chat.payChange=null;chat.pending=null;return {ok:true,terminal:true,handoff:true,say:'Como el pedido #'+o.id+' ya tiene comprobante de pago, un encargado revisará el cambio del método de pago contigo. Tu pedido sigue vigente.'};}
    if(!['received','preparing'].includes(o.status)){chat.payChange=null;return {ok:true,terminal:true,handoff:true,say:'El pedido #'+o.id+' ya va en camino; un encargado revisará el cambio del método de pago contigo.'};}
    if(args.payment==='cash'){chat.payChange=null;chat.pending=null;return {ok:true,terminal:true,say:'El pedido #'+o.id+' ya está con pago en efectivo al recibir; no hay nada que cambiar.'};}
    const pc={orderId:o.id,payment:args.payment,transferAmount:null,stage:'need_proof'};
    if(args.payment==='transfer'){chat.payChange=pc;chat.pending=null;return {ok:true,terminal:true,appendPrompt:true,say:'Listo, cambiaré el pedido #'+o.id+' ('+money(o.total)+') a transferencia. Mientras no llegue el comprobante sigue en efectivo.'};}
    chat.payChange={...pc,stage:'need_amount'};chat.pending=null;
    if(args.transferAmount===undefined)return {ok:true,terminal:true,appendPrompt:true,say:'Listo, cambiaré el pedido #'+o.id+' ('+money(o.total)+') a pago mixto.'};
    if(!quoted(args.quotes?.transferAmount,message.text||''))return {ok:false,error:'Incluye quotes.transferAmount con las palabras exactas del cliente sobre el monto.'};
    if(!(args.transferAmount>0&&args.transferAmount<o.total))return {ok:true,terminal:true,appendPrompt:true,say:'El monto a transferir debe ser mayor que cero y menor que el total ('+money(o.total)+').'};
    chat.payChange={...pc,transferAmount:args.transferAmount,stage:'confirming'};
    chat.pending={kind:'pay_amount',text:'¿Transfieres '+money(args.transferAmount)+' y pagas '+money(o.total-args.transferAmount)+' en efectivo al recibir? Responde sí o dime el valor correcto.',at:now(),announced:false,turn:ctx.turn};
    return {ok:true,terminal:true,proposal:true,say:''};
   }},
  off_topic:{description:'TODO el mensaje es ajeno al negocio (curiosidades, cultura general, chistes, opiniones, tareas, charla). Úsalo solo y sin otras herramientas: el sistema avisa una sola vez que esto no es un chat para conversar y después no responde. NO es ajeno: saludos, gracias, despedidas, respuestas a lo que el bot preguntó, datos del pedido, ni nada sobre menú, precios, horarios, domicilio, pagos, estado o cancelación.',
   schema:{type:'object',additionalProperties:false,properties:{}},
   run(ctx){
    const {chat,message}=ctx,txt=String(message.text||''),n=norm(txt),words=n.split(/\s+/).filter(Boolean),open_=chat.draft||chat.pending||chat.payChange;
    const names=catalog.flatMap(p=>norm(p.name).split(/\s+/)).filter(w=>w.length>=4);
    const biz=new RegExp('\\b('+['menu','carta','pedido','pedir','ordenar','precio','cuesta','demora','tarda','domicilio','envio','horario','abierto','abren','cierran','atienden','servicio','direccion','ubicacion','pago','pagar','efectivo','transferencia','nequi','cancelar','cancela','total','promocion','combo','encargado','humano','asesor','comprobante','factura','recoger','ubicado','ubicados','ubicada','ubicadas','queda','quedan','donde',...new Set(names)].join('|')+')\\b');
    const ack=/^(hola|buen\w*|gracias|ok|okay|listo|dale|vale|si|no|claro|perfecto|bueno|chao|adios|hasta luego)\b/;
    const dataLike=/\d{6,}/.test(txt.replace(/[\s.\-]/g,''))||/(?:\b(?:calle|cra|carrera|cr|mz|manzana|av|avenida|diagonal|transversal|barrio|casa|apto|apartamento|torre|kr|cl)\b|#)/.test(n+' '+txt.toLowerCase());
    if(biz.test(n)||dataLike||(ack.test(n)&&words.length<=4)||(open_&&words.length<=2&&!/[?¿]/.test(txt)))return {ok:false,error:'Este mensaje parece del negocio o una respuesta al pedido: no uses off_topic.'};
    ctx.offTopicHit=true;
    if(chat.offTopic?.warned){chat.offTopic.count++;return {ok:true,terminal:true,mute:true};}
    chat.offTopic={warned:true,count:1,at:now()};
    const base='Estoy aquí solo para ayudarte a tomar tu pedido; este no es un chat para conversar.';
    return {ok:true,terminal:true,appendPrompt:true,say:open_?base:base+' '+invitation()};
   }},
  start_new_order:{description:'El cliente quiere AÑADIR otro producto después de que su pedido ya fue confirmado/registrado (no hay state.draft). Crea un pedido NUEVO solo con los productos nuevos (items = únicamente lo que acaba de pedir, con quotes.items). Si ese mismo mensaje trae además nombre, teléfono, entrega, dirección, pago u observaciones, inclúyelos aquí (name, phone, delivery, address, payment, transferAmount, observations): se usan tal cual. Solo para lo que el cliente NO dijo se ofrece reutilizar los datos del pedido anterior.',
   schema:{type:'object',required:['items'],additionalProperties:false,properties:{items:{type:'array',minItems:1,maxItems:20,items:{type:'object',required:['i','q'],additionalProperties:false,properties:{i:{type:'integer',minimum:0,maximum:99},q:{type:'integer',minimum:1,maximum:30}}}},orderId:{type:'string',maxLength:12},delivery:{type:'string',enum:['pickup','delivery']},name:{type:'string',maxLength:120},phone:{type:'string',maxLength:30},address:{type:'string',maxLength:240},payment:{type:'string',enum:['cash','transfer','mixed']},transferAmount:{type:'integer',minimum:1,maximum:10000000},observations:{type:'string',maxLength:240},quotes:{type:'object',additionalProperties:false,properties:{items:{type:'string',maxLength:200},transferAmount:{type:'string',maxLength:80}}}}},
   run(ctx,args){
    const {chat,store,message}=ctx,text=message.text||'';
    if(!open())return {ok:true,terminal:true,say:closedText()+' Puedes consultar el menú, el horario o el estado de tus pedidos.'};
    if(chat.draft)return {ok:false,error:'Hay una solicitud abierta: cambia sus productos con save_info.'};
    const prev=Object.values(store.orders()).filter(o=>o.chat===chat.id&&o.status!=='cancelled').sort((a,b)=>(b.createdAt||0)-(a.createdAt||0)||Number(b.id)-Number(a.id));
    const base=args.orderId?prev.find(x=>Number(x.id)===Number(String(args.orderId).replace(/\D/g,''))):prev[0];
    if(!base)return {ok:false,error:'No hay un pedido anterior de este cliente: usa save_info para un pedido nuevo.'};
    if(new Set(args.items.map(x=>x.i)).size!==args.items.length||args.items.some(x=>!byId.has(x.i)))return {ok:false,error:'Producto inválido. Catálogo: '+catalog.map(p=>p.id+'='+p.name).join(', ')};
    if(!quoted(args.quotes?.items,text))return {ok:false,error:'Incluye quotes.items con las palabras exactas del cliente.'};
    const sizeAsk=sizeAmbiguity(args.items,args.quotes.items);
    const nd=newDraft();if(!sizeAsk)nd.items=args.items.map(({i,q})=>({i,q}));nd.revision=1;nd.reuseFrom=base.id;chat.draft=nd;
    // Lo que el cliente ya dijo en este mismo mensaje se guarda tal cual (con las mismas validaciones de save_info).
    const extra={};for(const k of ['name','phone','delivery','address','payment','transferAmount','observations'])if(args[k]!==undefined)extra[k]=args[k];
    if(Object.keys(extra).length){
     const r=tools.save_info.run(ctx,{...extra,...(args.quotes?.transferAmount?{quotes:{transferAmount:args.quotes.transferAmount}}:{})});
     if(!r.ok){chat.draft=null;return r;}
    }
    if(sizeAsk)return {ok:true,terminal:true,say:sizeAsk,saved:Object.keys(extra)};
    const cur=chat.draft,live=!['delivered','cancelled'].includes(base.status),lines=nd.items.map(x=>'• '+x.q+' x '+byId.get(x.i).name).join('\n');
    const offer=[];
    const otherPerson=!!(cur.name&&base.name&&norm(cur.name)!==norm(base.name));   // el teléfono de otra persona no se ofrece
    if(!cur.name&&base.name)offer.push('name');if(!cur.phone&&base.phone&&!otherPerson)offer.push('phone');
    if(!cur.delivery&&base.delivery)offer.push('delivery');if(!cur.payment&&base.payment)offer.push('payment');
    if(!offer.length){advance(ctx);return {ok:true,saved:['items',...Object.keys(extra)],info:'Pedido nuevo creado con los datos que dio el cliente.'+(live?' El pedido #'+base.id+' no se modifica.':'')};}
    const L={name:'• Nombre: '+base.name,phone:'• Teléfono: '+base.phone,delivery:'• Entrega: '+(base.delivery==='delivery'?'A domicilio ('+base.address+')':'Recoger en el punto'),payment:'• Pago: '+(base.payment?PAYNAME[base.payment][0].toUpperCase()+PAYNAME[base.payment].slice(1):'')};
    const partial=offer.length<4;
    chat.pending={kind:'reuse_data',orderId:base.id,fields:offer,text:(live?'Lo tomaré como un pedido nuevo: el pedido #'+base.id+' no se modifica y ambos quedan a tu nombre para que los consultes cuando quieras.':'¡Con gusto! Anoto tu pedido nuevo:\n'+lines)+'\n\n'+(partial?'Para lo que falta, la última vez fue:':(live?'¿Mantenemos los mismos datos del pedido anterior? Confirma la dirección y el método de pago:':'La última vez lo pediste así. ¿Usamos los mismos datos?'))+'\n'+offer.map(k=>L[k]).join('\n')+'\n\nResponde *sí* para usarlos tal cual, o dime qué quieres cambiar.',at:now(),announced:false,turn:ctx.turn};
    return {ok:true,terminal:true,proposal:true,say:chat.pending.text};
   }},
  change_location:{description:'El cliente quiere cambiar la UBICACIÓN o dirección de entrega de su solicitud abierta (state.draft con entrega a domicilio), aunque ya tenga domicilio cotizado o resumen. Descarta la cotización y le pide la nueva ubicación de WhatsApp para cotizar de nuevo. address solo si el cliente escribió la nueva dirección, sin muletillas ("es pal", "pa la"). Para un pedido YA registrado usa request_order_change.',
   schema:{type:'object',additionalProperties:false,properties:{address:{type:'string',maxLength:240}}},
   run(ctx,args){
    const {chat}=ctx,d=chat.draft;
    if(!d)return {ok:false,error:'No hay solicitud abierta. Para un pedido ya registrado usa request_order_change.'};
    if(d.delivery!=='delivery')return {ok:true,terminal:true,say:'Tu pedido es para recoger en el punto. Si prefieres que lo llevemos a domicilio, dímelo.'};
    if(d.proof)return {ok:true,terminal:true,handoff:true,say:'Ya recibimos tu comprobante de pago; para cambiar la ubicación de entrega necesito que lo revise un encargado.'};   // sin comprobante aún (transferencia o mixto) se puede cambiar solo
    const a0=typeof args.address==='string'?grounded.address(args.address,ctx.message.text||''):null,a=a0||'';
    if(d.stage==='need_location'&&!d.quote&&!d.awaitingQuote){
     if(a.length>=3)d.address=a;
     return {ok:true,terminal:true,say:(a.length>=3?'Anoté la dirección: '+d.address+'. ':'')+'Sigo esperando tu ubicación desde WhatsApp (📎 → Ubicación) para cotizar de nuevo el domicilio.'};
    }
    if(a.length>=3)d.address=a;
    d.quote=null;delete d.awaitingQuote;d.editing=false;d.revision++;d.reviewAccepted=false;d.amountAccepted=false;chat.pending=null;d.stage='need_location';d.promptedStage='need_location:'+d.revision;
    return {ok:true,terminal:true,say:'Listo, cambiamos la ubicación de entrega. Compárteme la nueva ubicación desde WhatsApp (📎 → Ubicación) y cotizo de nuevo el domicilio; el resto de tu pedido se mantiene.'};
   }},
  request_order_change:{description:'El cliente quiere QUITAR o CAMBIAR productos, la dirección o la entrega de un pedido YA registrado (state.orders, sin state.draft). No modifica nada: ofrece pasar con un encargado. Para AÑADIR productos usa start_new_order; el pago se cambia con modify_order.',
   schema:{type:'object',additionalProperties:false,properties:{orderId:{type:'string',maxLength:12}}},
   run(ctx,args){
    const {chat}=ctx,act=activeOrders(ctx);
    if(chat.draft)return {ok:true,terminal:true,appendPrompt:true,say:'Tienes una solicitud abierta: puedes cambiarla aquí mismo. Dime qué deseas modificar.'};
    const o=args.orderId?act.find(x=>Number(x.id)===Number(String(args.orderId).replace(/\D/g,''))):(act.length===1?act[0]:null);
    if(!o)return {ok:true,terminal:true,say:act.length?'¿A cuál pedido le quieres hacer el cambio? '+act.map(x=>'#'+x.id+' ('+statusLabel(x)+')').join(' · '):'No tienes pedidos registrados para cambiar.'};
    chat.pending={kind:'change_escalate',orderId:o.id,text:'Para quitar o cambiar productos, la dirección o la entrega de un pedido ya registrado necesito que lo revise un encargado (depende de cómo vaya la preparación). ¿Quieres que te pase con el encargado?',at:now(),announced:false,turn:ctx.turn};
    return {ok:true,terminal:true,proposal:true,say:chat.pending.text};
   }},
  cancel_request:{description:'El cliente quiere cancelar un pedido registrado, O desiste de su solicitud abierta (state.draft): que ya no quiere pedir, lo deja para otro momento, se arrepintió, no quiere continuar… dicho de CUALQUIER forma, aunque empiece con "no" o responda a una propuesta. Para la solicitud abierta incluye quote con las palabras exactas del cliente que muestran que desiste. orderId solo si dijo el número.',
   schema:{type:'object',additionalProperties:false,properties:{orderId:{type:'string',maxLength:12},quote:{type:'string',maxLength:200}}},
   run(ctx,args){
    const {chat,message,store}=ctx;
    if(chat.draft&&!args.orderId){if(!quoted(args.quote,message.text||''))return {ok:false,error:'Incluye quote con las palabras exactas del cliente que muestran que ya no quiere continuar con su solicitud.'};}
    else if(/[?¿]/.test(message.text||'')||/^\s*no\b/.test(norm(message.text||'')))return {ok:false,error:'Confirma que el cliente pide cancelar un pedido registrado (no una pregunta ni una negación).'};
    const active=Object.values(store.orders()).filter(o=>o.chat===chat.id&&o.status!=='cancelled'&&o.status!=='delivered');
    const target=args.orderId?active.find(o=>o.id===args.orderId||String(Number(o.id))===String(Number(args.orderId))):null;
    if(chat.draft&&!target){
     if(chat.draft.proof)return {ok:true,terminal:true,say:'Un encargado revisará la cancelación y el pago contigo. Tu solicitud no se canceló automáticamente.',handoff:true};
     if(active.length&&!args.orderId)return {ok:true,terminal:true,say:'Tienes una solicitud abierta (aún no es un pedido) y estos pedidos: '+active.map(o=>'#'+o.id).join(' · ')+'. ¿Cuál deseas cancelar?'};
     chat.draft=null;chat.pending=null;return {ok:true,terminal:true,say:'Solicitud cancelada. Tus pedidos registrados se mantienen.'};
    }
    const o=target||(active.length===1?active[0]:null);
    if(!o)return {ok:true,terminal:true,say:active.length?'¿Cuál pedido deseas cancelar? '+active.map(x=>'#'+x.id).join(' · '):'No tienes pedidos ni solicitudes abiertas para cancelar.'};
    const mode=cancelMode(o);
    if(mode==='none')return {ok:true,terminal:true,say:'El pedido #'+o.id+' ya está '+statusLabel(o).toLowerCase()+' y no se puede cancelar.'};
    if(mode==='escalate')return escalateProposal(ctx,o);
    chat.pending={kind:'cancel_order',orderId:o.id,text:'Pedido #'+o.id+' · '+money(o.total)+'. ¿Confirmas cancelar este pedido?',at:now(),announced:false,turn:ctx.turn};
    return {ok:true,terminal:true,say:chat.pending.text,proposal:true};
   }},
  order_status:{description:'Lee el estado real de los pedidos del cliente: estado, productos, total, pago y cuántos pedidos hay delante. Obligatorio para cualquier pregunta sobre su pedido, tiempos, cola o pago. orderId solo si el cliente dijo el número; all:true si pide ver todos sus pedidos.',
   schema:{type:'object',additionalProperties:false,properties:{orderId:{type:'string',maxLength:12},all:{type:'boolean'}}},
   run(ctx,args){
    const {chat,store}=ctx,mine=Object.values(store.orders()).filter(o=>o.chat===chat.id).sort((a,b)=>(b.createdAt||0)-(a.createdAt||0)||Number(b.id)-Number(a.id));
    const q=queueOf(store),line=o=>{const i=q.findIndex(x=>x.id===o.id);return '#'+o.id+' · '+statusLabel(o)+' · '+money(o.total)+' · '+o.items.map(x=>x.q+' x '+byId.get(x.i).name).join(', ')+(i>=0?' · fila: '+(i+1):'');};
    if(args.orderId!==undefined){
     const n=Number(String(args.orderId).replace(/\D/g,'')),o=Number.isFinite(n)?mine.find(x=>Number(x.id)===n):null;
     if(!o)return {ok:true,terminal:true,say:'No encuentro el pedido #'+String(args.orderId).replace(/^#/,'')+' en tu cuenta.'+(mine.length?' Tus pedidos:\n'+mine.slice(0,5).map(line).join('\n'):'')};
     return {ok:true,terminal:true,appendPrompt:true,say:orderText(o,store)};
    }
    const active=mine.filter(o=>!['cancelled','delivered'].includes(o.status));
    if(args.all||active.length>1){
     if(!mine.length)return {ok:true,terminal:true,say:chat.draft?'Tu solicitud sigue abierta y todavía no es un pedido confirmado.':'No tienes pedidos registrados.'};
     const rows=(args.all?mine:active).slice(0,8);
     return {ok:true,terminal:true,appendPrompt:true,say:(args.all?'Tus pedidos':'Tienes '+active.length+' pedidos activos')+':\n'+rows.map(line).join('\n')+'\nDime el número del pedido si quieres el detalle.'};
    }
    const o=active[0]||mine[0];
    const asksTime=TOPIC_EVIDENCE.eta.test(norm(ctx.message.text||''));
    if(o&&asksTime&&['received','preparing','verifying'].includes(o.status)&&!String((profile()||{}).eta||'').trim())return {ok:true,terminal:true,appendPrompt:true,say:orderText(o,store)+'\n'+NO_ETA};
    if(!o)return {ok:true,terminal:true,say:chat.draft?'Tu solicitud sigue abierta y todavía no es un pedido confirmado.':'No tienes pedidos registrados.'};
    return {ok:true,terminal:true,appendPrompt:true,say:orderText(o,store)};
   }},
  catalog_info:{description:'Muestra el menú con productos y precios. Úsala cuando el cliente pida el menú, la carta, qué venden o los precios.',schema:{type:'object',additionalProperties:false,properties:{}},
   run(){return {ok:true,terminal:true,deferrable:true,appendPrompt:true,say:'Nuestro menú:\n'+catalog.map(p=>'• '+p.name+' — '+money(p.price)).join('\n')+'\n\nCuéntame qué te gustaría pedir y cuántos.'};}},
  quote_delivery:{description:'El cliente pregunta cuánto cuesta el domicilio o pide cotizarlo. Si ya compartió su ubicación da el valor; si no, explica cómo compartirla. Nunca inventa valores.',schema:{type:'object',additionalProperties:false,properties:{}},
   run(ctx){const t=ctx.message.text||'';if(!/[?¿]/.test(t)&&!/\b(valor|costo|cuesta|cuanto|cotiz\w*|precio|domicilio)\b/.test(norm(t)))return {ok:false,error:'El cliente no preguntó por el valor del domicilio en este mensaje.'};return {ok:true,terminal:true,deferrable:true,appendPrompt:true,say:deliveryAnswer(ctx)};}},
  business_info:{description:'Datos del negocio. topic service: si el cliente pregunta si hay servicio, si están abiertos o si atienden (ya incluye el saludo y si hay servicio ahora). También eta (cuánto demora el pedido), address (dirección y dónde recoger), hours, delivery, payment, promotions y policies. Úsala para CUALQUIER pregunta sobre eso. Nunca inventes esos datos.',
   schema:{type:'object',required:['topic'],additionalProperties:false,properties:{topic:{type:'string',enum:['service','eta','address','hours','delivery','payment','promotions','policies']}}},
   run(ctx,args){
    const txt=ctx.message.text||'';
    if(!/[?¿]/.test(txt)&&TOPIC_EVIDENCE[args.topic]&&!TOPIC_EVIDENCE[args.topic].test(norm(txt)))return {ok:false,error:'El cliente no preguntó por este tema en este mensaje: no respondas con esta herramienta.'};
    const p=profile()||{},none=' no está publicada; un encargado puede confirmarla.';
    const answers={
     service:open()?greeting()+' Sí, estamos atendiendo. Puedes ver el menú, pedir para recoger en el punto o con domicilio.'+(p.hours?' Nuestro horario: '+p.hours+'.':''):greeting()+' '+closedText()+(p.hours?' Nuestro horario: '+p.hours+'.':'')+' Puedes consultar el menú o el estado de tus pedidos.',
     eta:String(p.eta||'').trim()?'Tiempo estimado: '+String(p.eta).trim()+'.':NO_ETA,
     address:p.address?'Estamos en: '+p.address+'.':'La dirección'+none,
     hours:p.hours?'Nuestro horario: '+p.hours+'.':'El horario'+none,
     delivery:deliveryAnswer(ctx),
     payment:'Puedes pagar en efectivo, por transferencia o en pago mixto.',
     promotions:p.promotions?'Promociones: '+p.promotions:'No hay promociones publicadas.',
     policies:p.policies?'Políticas: '+p.policies:'Las políticas'+none
    };
    return {ok:true,terminal:true,deferrable:true,appendPrompt:true,say:answers[args.topic]};
   }},
  handoff:{description:'Pasar la conversación a una persona: el cliente lo pide, está frustrado o hay un caso que no puedes resolver.',schema:{type:'object',additionalProperties:false,properties:{}},
   run(){return {ok:true,terminal:true,say:'Un encargado continuará atendiéndote en un momento.',handoff:true};}}
 };

 function view(ctx){
  const {chat}=ctx,d=chat.draft;
  return {business,offTopicWarned:!!chat.offTopic?.warned,catalog:catalog.map(p=>({i:p.id,name:p.name,price:p.price})),open:open(),closedMessage:open()?'':closedMessage(),
   draft:d?{items:d.items,delivery:d.delivery,name:d.name,phone:d.phone,address:d.address,payment:d.payment,transferAmount:d.transferAmount,observations:d.observations,stage:d.stage,total:d.items.length?total(d):0}:null,
   missing:d?missing(d):[],payChange:chat.payChange?{orderId:chat.payChange.orderId,payment:chat.payChange.payment,stage:chat.payChange.stage}:null,pending:chat.pending&&chat.pending.turn!==ctx.turn?{kind:chat.pending.kind,question:chat.pending.text}:null,
   orders:Object.values(ctx.store.orders()).filter(o=>o.chat===chat.id).map(o=>({id:o.id,status:o.status,total:o.total,payment:o.payment,delivery:o.delivery,items:o.items.map(x=>x.q+' x '+byId.get(x.i).name).join(', ')})),
   idleMinutes:chat.lastAt?Math.round((now()-chat.lastAt)/60000):0,recentFailures:chat.fallbackStreak||0};
 }
 // Si el cliente estaba corrigiendo y este mensaje no cambió nada, se vuelve a mostrar el resumen para que confirme.
 function afterTurn(ctx,saved){const d=ctx.chat.draft;if(d&&d.editing&&d.editTurn!==ctx.turn&&!(saved&&saved.length)){d.editing=false;advance(ctx);}}

 // Bienvenida cálida y variada (según la hora, el negocio y si el cliente ya nos conoce).
 function welcome(ctx){
  const {chat,store}=ctx,h=hourBogota(),sal=h<12?'Buenos días':h<19?'Buenas tardes':'Buenas noches',biz=String((profile()||{}).name||business||'el negocio').trim();
  const last=Object.values(store.orders()).filter(o=>o.chat===chat.id).sort((a,b)=>(b.createdAt||0)-(a.createdAt||0))[0],first=last&&last.name?String(last.name).trim().split(/\s+/)[0]:'';
  if(!open())return '¡'+sal+'! 👋 Qué gusto saludarte. '+closedText()+' Mientras tanto puedes consultar el menú, el horario o el estado de tus pedidos.';
  const seed=[...String(chat.id)].reduce((a,c)=>(a*31+c.charCodeAt(0))>>>0,7)+(chat.turns||0),pick=a=>a[seed%a.length];
  if(first)return pick([
   '¡'+sal+', '+first+'! 😄 Qué gusto verte de nuevo por '+biz+'. ¿Qué vamos a pedir hoy? Escríbeme lo que se te antoje o dime "menú" para ver los productos.',
   '¡'+sal+' otra vez, '+first+'! 🤗 Siempre es un placer atenderte. Cuéntame qué quieres pedir o escribe "menú" y te muestro las opciones.',
   '¡Hola, '+first+'! 🙌 Qué alegría que vuelvas a '+biz+'. Dime qué se te antoja hoy o escribe "menú" para ver todo lo que tenemos.'
  ]);
  return pick([
   '¡'+sal+'! 👋 Qué alegría tenerte por aquí, te damos la bienvenida a '+biz+'. Cuéntame, ¿qué se te antoja hoy? Escríbeme lo que quieres pedir o dime "menú" y te muestro todo lo rico que tenemos 😋',
   '¡'+sal+'! 😊 Bienvenido a la familia de '+biz+'. Estamos listos para atenderte: dime qué te provoca pedir o escribe "menú" para ver nuestros productos.',
   '¡'+sal+'! 🤗 Gracias por escribirnos a '+biz+'. Aquí te ayudamos a armar tu pedido en un momento. ¿Qué te gustaría pedir? Si quieres, escribe "menú" y te lo muestro.',
   '¡'+sal+'! 🍽️ Qué gusto saludarte, estás en '+biz+'. Dime qué quieres pedir hoy o escribe "menú" para ver las opciones.'
  ]);
 }
 const GREET_ANCHOR=new Set(['hola','holi','holaa','holas','buenas','buenos','buen','hey','saludos','ola','buenass']);
 const GREET_FILL=new Set(['dia','dias','tarde','tardes','noche','noches','que','tal','como','estas','esta','estan','todo','bien','cordial','saludo','amigo','amiga','amigos','parce','ustedes','a','todos','todas','el','la','un','gusto','favor','por','mucho','muy','y','buen','vecino','vecina','senor','senora']);
 const isGreeting=text=>{const w=norm(String(text||'')).replace(/[^a-zñ\s]/g,' ').split(/\s+/).filter(Boolean);return w.length>0&&w.length<=7&&w.some(x=>GREET_ANCHOR.has(x))&&w.every(x=>GREET_ANCHOR.has(x)||GREET_FILL.has(x));};
 function greetingReply(ctx){const {chat,message}=ctx;if(chat.draft||chat.pending||chat.payChange||!isGreeting(message.text))return null;return welcome(ctx);}
 function invitation(){return open()?'Cuéntame qué deseas pedir o escribe "menú" para ver los productos.':closedText()+' Puedes consultar el menú, el horario o el estado de tus pedidos.';}

 // Red de seguridad: datos inequívocos (teléfono y campos con etiqueta) que venían junto a una consulta y no se guardaron.
 function safetyNet(ctx){
  const {chat,message}=ctx,text=message.text||'',d=chat.draft;if(!d)return [];
  const args={},miss=missing(d),pick=(re,line)=>{const m=line.match(re);return m?m[1].trim():null;};
  const ph=text.match(/(?<!\d)(?:\+?57\s?)?(3\d{9})(?!\d)/);if(ph&&!d.phone)args.phone=ph[1];
  for(const line of text.split(/\r?\n/).map(x=>x.trim()).filter(Boolean)){
   let v;
   if(miss.includes('name')&&(v=pick(/^(?:mi nombre es|me llamo|nombre(?: de quien recibe)?)\s*[:\-]?\s*(.+)$/i,line))&&/^[A-Za-zÁÉÍÓÚÑáéíóúñ]+(?:\s+[A-Za-zÁÉÍÓÚÑáéíóúñ]+){0,3}$/.test(v))args.name=v;
   if(miss.includes('address')&&d.delivery==='delivery'&&(v=pick(/^(?:la direcci[oó]n es|direcci[oó]n)\s*[:\-]?\s*(.+)$/i,line))&&/\d/.test(v))args.address=v;
  }
  if(!Object.keys(args).length)return [];
  const r=tools.save_info.run(ctx,args);return r.ok&&r.saved?r.saved:[];
 }
 function onLocation(ctx,loc){
  const {chat}=ctx,d=chat.draft;
  if(!d||d.delivery!=='delivery')return {say:'Recibí tu ubicación. La usaré cuando tengas un pedido a domicilio abierto.'};
  const q=quote(loc);if(!q&&q!==0){d.awaitingQuote={at:now(),loc:{lat:loc.lat,lng:loc.lng}};d.stage='await_quote';chat.pending=null;return {say:(auto()?'No pude cotizar esa ubicación automáticamente. Ya le pasé tu ubicación al encargado para que cotice el domicilio; apenas la tenga te escribo por aquí.':'Recibí tu ubicación. El encargado cotiza el domicilio: ya se la pasé y apenas tenga el valor te escribo por aquí.'),needStaffQuote:true};}
  delete d.awaitingQuote;
  d.quote=priceDelivery(ctx,d,typeof q==='number'?q:q.fee);d.revision++;d.reviewAccepted=false;chat.pending=null;advance(ctx);
  return {say:d.quote.joinedWith?'Domicilio sin costo mientras salga junto con tu pedido #'+d.quote.joinedWith+'; si sale por separado se cobra '+money(d.quote.chargeFee)+'.':'Domicilio cotizado: '+money(d.quote.fee)+'.'};
 }
 // El encargado toma el pedido a mano desde la app: sus datos pasan al borrador del runtime, que continúa la conversación.
 function staffTake(ctx,p){
  const {chat}=ctx,old=chat.draft;
  if(old&&(old.stage==='need_proof'||old.proof))return {ok:false,error:'El cliente ya está en el paso del comprobante de pago; termina ese pedido antes de tomar otro'};
  const d=newDraft();
  d.items=p.items.map(({i,q})=>({i,q}));d.delivery=p.delivery;d.name=p.name;d.phone=p.phone;d.payment=p.payment;
  d.address=p.delivery==='delivery'?p.address:null;d.assisted=true;d.revision=(old?.revision||0)+1;
  if(old&&p.delivery==='delivery'&&old.delivery==='delivery'&&norm(old.address||'')===norm(p.address||'')){if(old.quote)d.quote=old.quote;if(old.awaitingQuote)d.awaitingQuote=old.awaitingQuote;}
  chat.draft=d;chat.pending=null;advance(ctx);
  const prompt=nextPrompt(ctx);if(chat.pending)chat.pending.announced=true;
  return {ok:true,say:'El encargado registró tu pedido con los datos que hablaron.',prompt};
 }
 // El encargado cotiza el domicilio desde la app: el runtime retoma el pedido y avisa al cliente.
 function staffQuote(ctx,fee){
  const {chat}=ctx,d=chat.draft;
  if(!d||d.delivery!=='delivery'||!d.awaitingQuote)return {ok:false,error:'Esta conversación ya no espera cotización de domicilio'};
  delete d.awaitingQuote;d.quote=priceDelivery(ctx,d,fee);d.revision++;d.reviewAccepted=false;chat.pending=null;advance(ctx);
  const say=d.quote.joinedWith?'Domicilio sin costo mientras salga junto con tu pedido #'+d.quote.joinedWith+'; si sale por separado se cobra '+money(d.quote.chargeFee)+'.':'Domicilio cotizado: '+money(d.quote.fee)+'.';
  const prompt=nextPrompt(ctx);if(chat.pending)chat.pending.announced=true;
  return {ok:true,say,prompt};
 }
 function onProof(ctx){
  const {chat}=ctx,d=chat.draft,pc=chat.payChange;
  if(pc&&pc.stage==='need_proof'&&!(d&&d.stage==='need_proof')){
   const o=ctx.store.orders()[pc.orderId];chat.payChange=null;chat.pending=null;
   if(o&&o.proofRejected&&o.status==='verifying'){
    o.paymentStatus='Comprobante recibido; pendiente de verificación';
    return {say:'Recibimos tu nuevo comprobante para el pedido #'+o.id+'. Te aviso apenas lo aprueben.'};
   }
   if(!o||o.payment!=='cash'||!['received','preparing'].includes(o.status))return {say:'El pedido ya cambió de estado; un encargado revisará el comprobante contigo.',handoff:true};
   o.payment=pc.payment;o.transferAmount=pc.transferAmount;o.verified=false;o.status='verifying';o.statusAt=now();o.paymentStatus='Comprobante recibido; pendiente de verificación';
   return {say:'Cambio registrado: el pedido #'+o.id+' ahora se paga con '+PAYNAME[pc.payment]+'. Recibimos tu comprobante: te aviso apenas aprueben el pago.'};
  }
  if(!d||d.stage!=='need_proof')return {say:'Recibí la imagen, pero no tienes un pago pendiente de comprobante.'};
  d.proof=true;const id=finalize(ctx,'Comprobante recibido; pendiente de verificación');
  return {say:'Recibimos tu comprobante. Tu pedido #'+id+' queda en verificación de pago; te aviso apenas lo aprueben.'+joinNote(ctx.store.orders()[id])};
 }
 // Respaldo SIN IA: cuando el agente no responde, igual se guarda lo evidente y se pregunta lo que falta.
 const miss0=x=>missing(x);
 function localFallback(ctx){
  const {chat,message}=ctx,text=message.text||'',n=norm(text),d=chat.draft,saved=[],changedF=[],SO=!!ctx.saveOnly;
  if(!SO&&chat.pending&&text){
   const yesish=(!/[?¿]/.test(text)||(LEAD.test(text)&&!/¿/.test(text.split(/[,.!;:]/)[0])))&&!/\b(pero|aunque|excepto|solo que|mejor|cambia|cambiar|quiero|quitar|agrega|ademas)\b/.test(n)&&/^(si|sii|claro|dale|listo|correcto|confirmo|confirmar|de acuerdo|esta bien|perfecto|ok|okey|vale)(\s|$)/.test(n)&&!/\bno\b/.test(n);
   if(yesish){const r=tools.answer_proposal.run(ctx,{decision:'accept'});
    let say=r.say||'';
    if(r.ok!==false&&/\b(demora|demoran|tarda|tardan|tiempo|cuando llega|cuanto falta)\b/.test(n)){const e=activeOrders(ctx).length?tools.order_status.run(ctx,{}).say:tools.business_info.run(ctx,{topic:'eta'}).say;say=(say?say+'\n':'')+e;}
    if(say)return {say,saved:['accept'],handoff:!!r.handoff,silent:!!r.silent};return {saved:['accept']};}
   // Cualquier otra cosa frente a una propuesta es un cambio o un rechazo: se descarta la propuesta y se sigue leyendo el mensaje.
   if(!/\bcancel/.test(n)&&!/^(?:cuanto|cual|que|como|donde|cuando)\b/.test(n)&&!/[?¿]/.test(text))tools.answer_proposal.run(ctx,{decision:'change'});
  }
  if(!SO&&!d&&/\b(mis pedidos|mis ordenes|todos mis pedidos|que pedidos tengo)\b/.test(n)&&Object.values(ctx.store.orders()).some(o=>o.chat===chat.id)){const r=tools.order_status.run(ctx,{all:true});return {say:r.say,saved:['info']};}
  if(!SO&&!d&&/\b(mi pedido|el pedido|como va|cuanto falta|cuantos pedidos|delante|demora|cuando llega|estado)\b/.test(n)&&activeOrders(ctx).length&&!/\bcancel|\bcambi/.test(n)){const m2=text.match(/#?\s*(\d{1,6})\b/);const r=tools.order_status.run(ctx,m2?{orderId:m2[1]}:{});return {say:r.say,saved:['info']};}
  if(!SO&&/\b(ubicad[oa]s?|direccion|donde estan|donde queda|donde los encuentro)\b/.test(n)&&!/\bmi direccion\b/.test(n)&&!(d&&d.stage==='collecting'&&miss0(d).includes('address')&&/\d/.test(text))){const r=tools.business_info.run(ctx,{topic:'address'});return {say:r.say,saved:['info']};}
  if(!SO&&/\b(servicio|abiertos?|atienden|atendiendo|estan atendiendo)\b/.test(n)&&!/\b(domicilio)\b/.test(n)){const r=tools.business_info.run(ctx,{topic:'service'});return {say:r.say,saved:['info']};}
  if(!SO&&!d&&!activeOrders(ctx).length&&/\b(demora|demoran|tarda|tardan|tiempo de entrega|cuanto tiempo|cuanto se demora)\b/.test(n)){const r=tools.business_info.run(ctx,{topic:'eta'});return {say:r.say,saved:['info']};}
  if(!SO&&/\b(horario|horarios|a que hora|abren|cierran)\b/.test(n)){const r=tools.business_info.run(ctx,{topic:'hours'});return {say:r.say,saved:['info']};}
  if(!SO&&/\b(menu|carta|que venden|que tienen|productos|precios|catalogo)\b/.test(n)&&!/\bcancel/.test(n)){const r=tools.catalog_info.run(ctx,{});return {say:r.say,saved:['menu']};}
  if(!SO&&/^(hola|buenas|buenos dias|buenas tardes|buenas noches|hey|holi)\b/.test(n)&&n.split(' ').length<=4&&!d)return {say:'¡Hola! '+invitation(),saved:['greeting']};
  if(!SO&&/\bcancel(?:ar|a|o|e)\b/.test(n)&&!/\bno\b.*\bcancel/.test(n)){const r=tools.cancel_request.run(ctx,{});if(r.ok&&r.say)return {say:r.say,saved:['cancel'],handoff:!!r.handoff};}
  const args={};
  const ph=text.match(/(?<!\d)(?:\+?57\s?)?(3\d{9})(?!\d)/);if(ph&&!(d&&d.phone))args.phone=ph[1];
  if(/\bdomicilio\b/.test(n))args.delivery='delivery';else if(/\b(recoger|recojo|recogerlo|paso por)\b/.test(n))args.delivery='pickup';
  const pcn=!d&&chat.payChange&&chat.payChange.stage==='need_amount';
  if((d&&d.stage==='need_amount')||pcn){}else if(/\bmixto|\bparte\b.*\b(efectivo|transferencia)\b/.test(n))args.payment='mixed';else if(/\b(transferencia|nequi|daviplata|bancolombia)\b/.test(n)&&!/efectivo/.test(n))args.payment='transfer';else if(/\befectivo\b/.test(n)&&!/transfer|nequi/.test(n))args.payment='cash';
  const NUM={un:1,una:1,uno:1,dos:2,tres:3,cuatro:4,cinco:5,seis:6,siete:7,ocho:8,nueve:9,diez:10};const items=[];
  for(const p of catalog){
   const w=norm(p.name).split(' ').pop(),m=n.match(new RegExp('(?:(\\d+|'+Object.keys(NUM).join('|')+')\\s+)?(?:arroz|arroces)?\\s*'+w+'(?:es|s)?\\b'));
   if(m){const q=m[1]?(NUM[m[1]]||Number(m[1])):1;if(q>=1&&q<=30)items.push({i:p.id,q});}
  }
  if(items.length&&(!(d&&d.items.length)||(d&&d.editing))){args.items=items;args.quotes={items:text.slice(0,200)};}
  else if(items.length&&d&&d.items.length&&/\b(a[nñ]ad\w*|agreg\w*|otro|otra|mas|suma\w*)\b/.test(n)){const m=new Map(d.items.map(x=>[x.i,x.q]));for(const x of items)m.set(x.i,Math.min(30,(m.get(x.i)||0)+x.q));args.items=[...m].map(([i,q])=>({i,q}));args.quotes={items:text.slice(0,200)};}
  const miss=d?missing(d):['items'];
  const L=s=>s.trim(),ALPHA=/^[A-Za-zÁÉÍÓÚÑáéíóúñ]+(?:\s+[A-Za-zÁÉÍÓÚÑáéíóúñ]+){0,3}$/;
  const lines=text.split(/\r?\n/).map(L).filter(Boolean);
  const needFill=k=>d&&miss.includes(k)&&args[k]===undefined,need=k=>d&&args[k]===undefined&&(miss.includes(k)||d.editing||true);
  const pick=(re,line)=>{const m=line.match(re);return m?m[1].trim():null;};
  for(const line of lines){
   let v;
   if(need('name')&&(v=pick(/^(?:mi nombre es|me llamo|nombre(?: de quien recibe)?|recibe)\s*[:\-]?\s*(.+)$/i,line))&&ALPHA.test(v))args.name=v;
   else if(need('phone')&&(v=pick(/^(?:mi (?:tel[eé]fono|celular|n[uú]mero) es|tel[eé]fono|celular|cel|tel)\s*[:\-]?\s*(.+)$/i,line))){const dg=v.replace(/\D/g,'').replace(/^57(?=3\d{9}$)/,'');if(/^3\d{9}$/.test(dg)){args.phone=dg;}}
   else if(need('address')&&d.delivery==='delivery'&&(v=pick(/^(?:la direcci[oó]n es|direcci[oó]n|dir)\s*[:\-]?\s*(.+)$/i,line))&&/\d/.test(v))args.address=v;
   else if(needFill('phone')&&/^\+?(?:57)?\s?3\d{2}[\s.-]?\d{3}[\s.-]?\d{4}$/.test(line))args.phone=line.replace(/\D/g,'').replace(/^57(?=3\d{9}$)/,'');
   else if(needFill('address')&&d.delivery==='delivery'&&/\d/.test(line)&&words(line).length>=2&&!/^\+?\d[\d\s.-]*$/.test(line)&&!(args.phone&&line.includes(args.phone)))args.address=line;
   else if(needFill('name')&&ALPHA.test(line)&&!/\b(domicilio|recoger|recojo|recojer|efectivo|transferencia|nequi|pago|pagar|voy|quiero|necesito|arroz|personal|mediano|grande|gracias|hola|si|no|ok|lo|yo)\b/i.test(norm(line))&&(/^[A-ZÁÉÍÓÚÑ]/.test(line)||miss.length===1))args.name=line;
  }
  if(d&&lines.length===1&&args.phone&&needFill('address')&&d.delivery==='delivery'&&args.address===undefined){
   const rest=lines[0].replace(/(?<!\d)(?:\+?57\s?)?3\d{9}(?!\d)/,' ').replace(/\s+/g,' ').trim(),tail=rest.match(/^(.*?\d[\w#-]*)\s+([A-Za-zÁÉÍÓÚÑáéíóúñ]{2,}(?:\s+[A-Za-zÁÉÍÓÚÑáéíóúñ]{2,}){0,2})$/u);
   if(tail&&needFill('name')){args.address=tail[1].trim();args.name=tail[2].trim();}else if(rest&&/\d/.test(rest))args.address=rest;
  }
  if((d&&d.stage==='need_amount'&&d.payment==='mixed')||pcn){
   const m=text.match(/(\d[\d.,]*)\s*(mil|k)?/i);if(m){let v=Number(m[1].replace(/[.,]/g,''));if(m[2])v=Number(m[1].replace(',','.'))*1000;if(v>0){args.transferAmount=Math.round(v);args.quotes={...(args.quotes||{}),transferAmount:m[0].trim()};}}
  }
  if(!d&&!args.items&&activeOrders(ctx).length&&(args.payment||chat.payChange)&&(args.payment||args.transferAmount!==undefined)){
   const a={payment:args.payment||chat.payChange.payment};if(args.transferAmount!==undefined){a.transferAmount=args.transferAmount;a.quotes={transferAmount:args.quotes.transferAmount};}
   const r=tools.modify_order.run(ctx,a);if(r.ok&&(r.say||r.proposal))return {say:r.say||undefined,saved:['modify'],handoff:!!r.handoff};
  }
  if(!d&&args.items&&Object.values(ctx.store.orders()).some(o=>o.chat===chat.id&&o.status!=='cancelled')&&/\b(a[nñ]ad\w*|agreg\w*|otro|otra|mas|suma\w*)\b/.test(n)){
   const r=tools.start_new_order.run(ctx,{items:args.items,quotes:{items:text.slice(0,200)}});if(r.ok&&r.say)return {say:r.say,saved:['info']};
  }
  if(Object.keys(args).length){const r=tools.save_info.run(ctx,args);if(r.terminal&&r.say)return {say:r.say,saved:['info']};if(r.ok){saved.push(...(r.saved||[]));changedF.push(...(r.changed||[]));}else if(r.error&&args.items){delete args.items;delete args.quotes;const r2=tools.save_info.run(ctx,args);if(r2.ok){saved.push(...(r2.saved||[]));changedF.push(...(r2.changed||[]));}}}
  if(!ctx.saveOnly&&d&&!args.phone&&/^\s*[\d\s\-+()]{7,}\s*$/.test(text)&&text.replace(/\D/g,'').replace(/^57(?=\d{10}$)/,'').length!==10)return {say:'Ese teléfono no parece válido: debe tener 10 dígitos. ¿Me lo envías de nuevo?',saved:['info']};
  if(!ctx.saveOnly&&!saved.length&&!Object.keys(args).length&&/[?¿]/.test(text)){const r=tools.off_topic.run(ctx,{});if(r.ok)return {say:r.say,saved:['info'],mute:!!r.mute};}
  return {saved,changed:changedF};
 }
 const isClosing=ctx=>{const t=norm(ctx.message?.text||'').replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim();return !!t&&t.length<=60&&/^(muchas |mil |ok |vale |listo |bueno |super |perfecto |genial |excelente |dale )*(gracias|grac|gracia|de nada|chao|chau|adios|hasta luego|bendiciones|ok|vale|listo|perfecto|genial|excelente|dale)( .*)?$/.test(t);};
 return {incomplete,staffTake,staffQuote,isClosing,tools,welcome,greetingReply,isPureYes,collectPolicy,reminderText,openResume,safetyNet,invitation,staffAction,orderText,queueOf,view,advance,afterTurn,nextPrompt,onLocation,onProof,localFallback,summary,total,missing,money,norm,newDraft,catalog};
}
module.exports={createPosDomain,DEFAULT_CATALOG,norm,money};
