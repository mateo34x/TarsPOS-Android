'use strict';

const {analyzeOrder, intentPhrase, deliveryType, cashAmount, cancelsEdit}=require('./order-interpreter');
const {prepareReply,currentConfirmation}=require('./intelligence');

const LOCATION_PROMPT='📍 Para calcular el valor de tu domicilio, por favor compártenos la ubicación del lugar de entrega desde WhatsApp.\n\nUtiliza la opción Adjuntar → Ubicación.\nSi no puedes compartirla, escribe «sin ubicación».';
const fieldLabels={items:'Tu pedido (producto y cantidad)',address:'Dirección',phone:'Teléfono',payment:'Forma de pago',name:'Nombre de quien recibe',observations:'Observaciones del pedido'};
const keys={items:'items',address:'address',phone:'recipientPhone',payment:'payment',name:'recipientName'};
const intakeStates=new Set(['choose_delivery','collect_details','editing_details','location','quote','accept_total','cash','mixed_amount']);
const confirm=/^(?:1|si|si confirmo|confirmo|confirmo (?:mi|el) pedido|confirmar(?: pedido)?|todo correcto|esta bien|de acuerdo|perfecto)$/;
const edit=/^(?:2|modificar(?: informacion| mi pedido)?|cambiar(?: informacion| mi pedido)?|quiero modificar mi pedido)$/;
const editFields=['delivery','items','recipientName','recipientPhone','address','payment','cash','transferAmount','mixedHint','mixedCashHint','notes','coords','km','routeProvider','deliveryFee','deliverySurcharge','deliveryPricingMode','quoteAddress','autoQuoteOffered','customerAcceptedAt','reviewReady','reviewSummary','unresolved'];
const manualLocation=/^(?:sin ubicacion|no puedo (?:enviar|compartir)(?: la)? ubicacion|cotizacion manual)$/;
const explicitEdit={
  phone:/^(?:(?:mi|el) )?(?:telefono|numero|celular) es otro$|^(?:cambia(?:r)?|corrige) (?:mi |el )?(?:telefono|numero|celular)$/,
  address:/^(?:cambia(?:r)?|corrige) (?:mi |la )?direccion$/,
  name:/^(?:cambia(?:r)?|corrige) (?:mi |el )?nombre$/,
  payment:/^(?:cambia(?:r)?|corrige) (?:mi |el |la )?(?:pago|forma de pago)$/
};
const phrase=intentPhrase;
const editChoice=t=>{
 const field=t.replace(/ (?:por favor|gracias)$/,'').replace(/^(?:(?:quiero|quisiera|necesito|puedo) )?(?:cambiar|cambia|modificar|modifica|corregir|corrige|actualizar|actualiza) /,'').replace(/^(?:el|la|los|las|mi) /,'');
 const options={items:/^(?:pedido|productos?|arroz|cantidad|tamano)$/,address:/^direccion$/,phone:/^(?:telefono|numero(?: de telefono)?|celular)$/,name:/^(?:nombre(?: de quien recibe)?|destinatario)$/,payment:/^(?:pago|forma de pago|metodo de pago)$/,location:/^(?:ubicacion|gps|coordenadas)$/,delivery:/^(?:entrega|tipo de entrega|modalidad de entrega)$/};
 return Object.keys(options).find(k=>options[k].test(field));
};
const editMenu=draft=>'¿Qué dato deseas modificar?\n\n• Productos o cantidad\n• Teléfono\n• Nombre\n• Forma de pago\n• Tipo de entrega'+(draft.delivery==='delivery'?'\n• Dirección\n• Ubicación':'')+'\n\nEscribe el nombre del dato o envía directamente la información corregida.';
function missing(draft){
 return Object.keys(keys).filter(k=>(k!=='address'||draft.delivery==='delivery')&&((draft.unresolved||[]).includes(k)||
   (k==='items'?!draft.items.length:!draft[keys[k]])));
}
function deliveryLabel(o){return o.delivery==='pickup'?'Recoger en nuestro punto':'A domicilio';}

function createDraftFlow({catalog,settings,menuText,save,trackDraft,closeDraft,total,cop,quote,quoteMode,deliveryAvailable=()=>true,quoteNotice,proofNotice,registerOrder,inboxLog,transferInfo,captureProof,assistOrder=async()=>null}) {
 function change(draft,stage,resetTimer=true){
   draft.stage=stage;
   draft.stateRevision=(draft.stateRevision||0)+1;
   if(resetTimer)trackDraft(draft);
   save();
 }
 async function reply(socket,draft,text){
   const prepared=await prepareReply(socket,draft.chat,text);
   const sent=await prepared.socket.sendMessage(draft.chat,{text:prepared.text});
   inboxLog(draft,'out',prepared.text);
   save();return sent;
 }
 function proposedTransfer(draft){
   if(Number.isSafeInteger(draft.mixedCashHint))return total(draft)-draft.mixedCashHint;
   return draft.mixedHint;
 }
 function summary(draft){
   const products=draft.items.map(i=>i.q+' × '+catalog[i.i].name+' — '+cop(i.q*catalog[i.i].price)).join('\n');
   const delivery=draft.delivery==='delivery'?'\nDomicilio: '+cop(draft.deliveryFee):'';
   const address=draft.delivery==='delivery'?'\nDirección: '+draft.address:'';
   const route=draft.routeProvider==='geoapify'&&Number.isFinite(draft.km)
     ?'\nDistancia por carretera: '+draft.km.toFixed(2).replace('.',',')+' km\nRuta: Geoapify (https://www.geoapify.com/) · © OpenStreetMap contributors (https://www.openstreetmap.org/copyright)':'';
   const transfer=proposedTransfer(draft);
   const proposed=draft.payment==='mixed'&&Number.isSafeInteger(transfer)&&transfer>0&&transfer<total(draft)?'\nTransferencia propuesta: '+cop(transfer)+'\nEfectivo pendiente: '+cop(total(draft)-transfer):'';
   const cash=Number.isSafeInteger(draft.cash)?'\nPagas con: '+cop(draft.cash)+'\nCambio: '+cop(draft.cash-total(draft)):'';
   return '📋 CONFIRMACIÓN DE TU PEDIDO\n\nProductos:\n'+products+delivery+route+'\n\nTotal: '+cop(total(draft))+
     '\n\nNombre: '+draft.recipientName+'\nTeléfono: '+draft.recipientPhone+address+'\nEntrega: '+deliveryLabel(draft)+
     (draft.notes?'\nObservaciones: '+draft.notes:'')+'\nForma de pago: '+(draft.payment==='mixed'?'Mixto (efectivo y transferencia)':draft.payment==='cash'?'Efectivo':'Transferencia')+cash+proposed+
     '\n\n¿La información es correcta?\n\n1️⃣ Confirmar pedido.\n2️⃣ Modificar información.\n3️⃣ Cancelar solicitud.';
 }
 // Draft operations produce a single verified result. Only the caller owns delivery.
 function result(tool,text,afterSent){return {tool,text,afterSent};}
 function review(draft){
   draft.reviewReady=false;
   draft.offerAt=Date.now();
   change(draft,'accept_total');
   const text=summary(draft);
   return result('review_order',text,sent=>{
     draft.offerMessageId=sent?.key?.id||null;
     draft.reviewSummary=text;draft.reviewReady=true;
     save();
   });
 }
 function beginEdit(draft){
   if(draft.editReturn)return;
   const stage=draft.stage==='editing_details'?'accept_total':draft.stage;
   draft.editReturn={stage,fields:Object.fromEntries(editFields.filter(key=>Object.hasOwn(draft,key)).map(key=>[key,structuredClone(draft[key])]))};
 }
 function leaveEdit(draft){
   const previous=draft.editReturn;
   if(previous){
     for(const key of editFields)delete draft[key];
     Object.assign(draft,previous.fields);
   }
   delete draft.editReturn;
   delete draft.editField;
   const stage=previous?.stage||(missing(draft).length?'collect_details':
     draft.delivery==='delivery'&&!draft.deliveryPricingMode?(draft.quoteAddress?'quote':'location'):'accept_total');
   change(draft,stage,stage!=='quote');
   const next=stage==='accept_total'?review(draft):result('restore_edit',prompt(draft));
   return {...next,text:'Entendido, no realizamos ningún cambio.\n\n'+next.text};
 }
 function menuResult(){
   const config=settings.view();const mode=config.menuMode??(settings.image()?'image':'text');
   const image=mode==='text'?null:settings.image();
   const text=config.menuText?.trim()||(typeof menuText==='function'?menuText():menuText);
   return {tool:'send_menu',mode,image,text};
 }
 async function sendMenu(socket,chat,draft){
   const {image,mode,text}=menuResult();
   if(image){
     try{
       await socket.sendMessage(chat,{image:image.bytes,mimetype:image.mime});
       console.info('[POS menú] Imagen enviada');
       if(mode==='image')return;
     }catch(e){
       // Do not expose error payloads which could contain customer or media data.
       console.warn('[POS menú] Envío de imagen falló; se usa catálogo textual');
     }
   }else console.info('[POS menú] Sin imagen configurada; se usa catálogo textual');
   if(draft)await reply(socket,draft,text);
   else await socket.sendMessage(chat,{text});
 }
 async function greet(socket,draft,{returning=false,silent=false}={}){
   if(draft.greeted)return;
   draft.greeted=true;
   save();
   // This adapter is used only by the legacy flow.
   if(silent)return;
   const config=settings.view();
   if(!returning)await reply(socket,draft,config.welcome);
   if(!returning&&config.enabled)await sendMenu(socket,draft.chat,draft);
   await reply(socket,draft,deliveryPrompt());
 }
 function apply(draft,details){
   const v=details.values;
   if(v.items&&details.itemMode){
     const quantities=new Map(draft.items.map(i=>[i.i,i.q]));
     for(const {i,q} of v.items)if(details.itemMode==='remove')quantities.delete(i);else quantities.set(i,q);
     v.items=[...quantities].sort(([a],[b])=>a-b).map(([i,q])=>({i,q}));
   }
   if(v.items&&details.addItems){
     const values=new Map(draft.items.map(i=>[i.i,i.q]));
     for(const item of v.items)values.set(item.i,(values.get(item.i)||0)+item.q);
     if([...values.values()].some(q=>q>30))return false;
     v.items=[...values].sort(([a],[b])=>a-b).map(([i,q])=>({i,q}));
   }
   if(draft.delivery==='pickup'&&v.delivery==='delivery'&&v.address&&!details.explicitDelivery){
     delete v.delivery;
     delete v.address;
   }
   draft.unresolved=[...new Set([...(draft.unresolved||[]).filter(k=>!v[k]),...details.invalid])];
   const switched=v.delivery&&v.delivery!==draft.delivery;
   const addressChanged=v.address&&v.address!==draft.address;
   if(switched||addressChanged){
     for(const key of ['coords','km','routeProvider','deliverySurcharge','deliveryPricingMode','autoQuoteOffered'])delete draft[key];
     draft.deliveryFee=0;
   }
   if(switched&&v.delivery==='pickup'){
     delete v.address;
     delete draft.address;
   }
   if(switched)draft.delivery=v.delivery;
   if(v.observations)draft.notes=v.observations;
   for(const [name,field] of Object.entries(keys))if(v[name]&&(name!=='address'||draft.delivery!=='pickup'))draft[field]=v[name];
   if(draft.editField&&v[draft.editField])delete draft.editField;
   if(draft.cash!=null&&(draft.delivery!=='delivery'||draft.payment!=='cash'||draft.cash<total(draft)||switched||addressChanged)){
     delete draft.cash;
   }
   // A later delivery choice or address must not erase an explicitly proposed split.
   // It is revalidated against the final total before a payment can be requested.
   if(v.payment&&v.payment!=='mixed'||v.items&&!Number.isSafeInteger(details.mixedHint))delete draft.mixedHint;
   if(Object.keys(v).length)delete draft.customerAcceptedAt;
   if(draft.payment==='mixed'&&Number.isSafeInteger(details.mixedHint))draft.mixedHint=details.mixedHint;
   if(v.payment){
     delete draft.mixedCashHint;
     if(draft.payment==='mixed'&&Number.isSafeInteger(details.mixedCashHint)){draft.mixedCashHint=details.mixedCashHint;delete draft.mixedHint;}
     if(draft.payment!=='mixed'||!Number.isSafeInteger(details.mixedHint)&&!Number.isSafeInteger(details.mixedCashHint))delete draft.mixedHint;
   }
   if(draft.payment!=='mixed'||!draft.customerAcceptedAt)delete draft.transferAmount;
   draft.reviewReady=false;
   return true;
 }
 function deliveryPrompt(){
   if(deliveryAvailable('pickup')&&deliveryAvailable('delivery'))return settings.view().deliveryQuestion;
   return deliveryAvailable('pickup')?'Puedes recoger en nuestro punto. Escribe «recoger» para continuar.':'Tenemos servicio a domicilio. Escribe «domicilio» para continuar.';
 }
 function prompt(draft) {
   if(!draft.delivery)return deliveryPrompt();
   if(draft.editField)return 'Indica el nuevo dato.\n* '+fieldLabels[draft.editField]+'.';
   if(draft.stage==='editing_details'&&!missing(draft).length)return editMenu(draft);
   const pending=missing(draft);
   if(pending.length)return 'Para continuar, nos falta:\n\n'+pending.map(k=>'* '+fieldLabels[k]+'.').join('\n');
   switch(draft.stage){
     case 'location':return LOCATION_PROMPT;
     case 'quote':return 'La tarifa del domicilio está pendiente de cotización.';
     case 'mixed_amount':return '¿Cuánto transferirás?';
     case 'cash':return '¿Con cuánto vas a pagar? Puedes escribir «exacto» o el monto.';
     case 'proof':return 'Envía una foto o PDF del comprobante.';
     case 'verify_transfer':return 'Estamos verificando tu transferencia.';
     case 'accept_total':return 'Responde 1 para confirmar, 2 para modificar o 3 para cancelar.';
     default:return 'Indica qué información quieres modificar.';
   }
 }
 function advance(draft,{chosen=false,invalid=[]}={}){
   if(!draft.delivery){change(draft,'choose_delivery');return result('choose_delivery',deliveryPrompt());}
   const firstTemplate=chosen&&!draft.items.length&&!draft.recipientName&&!draft.recipientPhone&&!draft.address&&!draft.payment;

   if(invalid.length){
     change(draft,'collect_details');
     return result('advance_order','Aclara estos datos antes de continuar:\n'+invalid.map(k=>'* '+(fieldLabels[k]||'Tipo de entrega')+'.').join('\n'));
   }
   if(draft.unresolved?.includes('delivery')){change(draft,'choose_delivery');return result('advance_order',deliveryPrompt());}
   if(draft.editField||missing(draft).length){
     change(draft,draft.editField?'editing_details':'collect_details');
     return result('collect_details',firstTemplate?settings.view()[draft.delivery]:prompt(draft));
   }
   if(draft.delivery==='delivery'&&!draft.deliveryPricingMode){
     // Keep a merchant quote pending when only an unrelated field changes.
     if(draft.stage==='quote'&&draft.quoteAddress===draft.address){change(draft,'quote',false);return result('advance_order',prompt(draft));}
     draft.autoQuoteOffered=quoteMode()==='auto';
     change(draft,'location');
     return result('advance_order',LOCATION_PROMPT);
   }
   return review(draft);
 }
 // Same confirmation implementation shared by legacy and autonomous entry points.
 async function confirmReviewed(services,draft,originalMessage){
   if(draft.stage!=='accept_total')return false;
   if(!draft.reviewReady||draft.reviewSummary!==summary(draft)||!currentConfirmation(originalMessage,draft.offerAt,draft.offerMessageId)){return review(draft);}
   if(draft.items.some(({i})=>!catalog[i]||catalog[i].active===false)){
     draft.unresolved=[...new Set([...(draft.unresolved||[]),'items'])];draft.reviewReady=false;delete draft.customerAcceptedAt;
     return advance(draft,{invalid:['items']});
   }
   draft.customerAcceptedAt=Date.now();
   if(draft.payment==='mixed'){
     const transfer=proposedTransfer(draft);
     if(Number.isSafeInteger(transfer)&&transfer>0&&transfer<total(draft)){
       draft.transferAmount=transfer;delete draft.mixedHint;delete draft.mixedCashHint;delete draft.cash;change(draft,'proof',false);
       return result('confirm_order','Transfiere '+cop(draft.transferAmount)+' y paga '+cop(total(draft)-draft.transferAmount)+' en efectivo al recibir o recoger.\n'+transferInfo()+'\nEnvía foto o PDF del comprobante.');
     }else{delete draft.mixedHint;delete draft.mixedCashHint;change(draft,'mixed_amount');return result('confirm_order','¿Cuánto transferirás? El resto se pagará en efectivo al recibir o recoger.');}
   }else if(draft.payment==='transfer'){
     change(draft,'proof',false);
     return result('confirm_order',transferInfo()+'\nEnvía una foto o PDF del comprobante. Un encargado verificará el ingreso.');
   }else if(draft.delivery==='delivery'&&draft.cash==null){
     change(draft,'cash');
     return result('confirm_order',prompt(draft));
   }else return services.register(draft);
 }
 async function acceptProof(services,draft,content,messageId,originalMessage){
   if(draft.stage!=='proof')return false;
   if(!messageId||(!content.imageMessage&&content.documentMessage?.mimetype!=='application/pdf')){
     return result('receive_proof',prompt(draft));
   }
   draft.proof={id:messageId,receivedAt:Date.now()};
   change(draft,'verify_transfer',false);
   await services.capture(draft,originalMessage);
   return result('receive_proof','Comprobante recibido. El encargado verificará el pago antes de preparar tu pedido.',()=>services.notifyProof(draft));
 }
 async function setMixedAmount(services,draft,p){
   if(draft.stage!=='mixed_amount')return false;
   const value=cashAmount(p,total(draft));
   if(!Number.isSafeInteger(value)||value<=0||value>=total(draft)){return result('set_mixed_amount','Indica un monto de transferencia mayor a cero y menor al total.');}
   draft.transferAmount=value;delete draft.cash;change(draft,'proof',false);
   return result('set_mixed_amount','Transfiere '+cop(value)+' y paga '+cop(total(draft)-value)+' en efectivo al recibir o recoger.\n'+transferInfo()+'\nEnvía foto o PDF del comprobante.');
 }
 async function receiveLocation(services,draft,content){
   if(draft.stage!=='location')return false;
   const loc=content.locationMessage;
   if(loc){
     const lat=loc.degreesLatitude,lng=loc.degreesLongitude;
     if(!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180){
       return result('receive_location','Ubicación no válida. Envía una ubicación fija o escribe «sin ubicación».');
     }
     draft.coords={lat,lng};
   }
   delete draft.editReturn;
   let rate;
   if(loc&&draft.autoQuoteOffered&&quoteMode()==='auto'){
     try{rate=await quote(draft.coords,draft.createdAt);}catch{console.warn('[POS rutas] Cotización automática no disponible');}
   }
   if(rate&&Number.isSafeInteger(rate.fee)&&rate.fee>=0&&rate.fee<=99999999){
     Object.assign(draft,{km:rate.km,deliveryFee:rate.fee,routeProvider:rate.provider||null,
       deliverySurcharge:rate.surcharge??0,deliveryPricingMode:'auto'});
     return review(draft);
   }else{
     draft.quoteAddress=draft.address;
     change(draft,'quote',false);
     return result('receive_location','Estamos consultando el valor del domicilio. Te enviaremos el total.',()=>services.notifyQuote(draft));
   }
 }
 async function evaluate(services,draft,text,content,messageId,originalMessage,precomputed=null){
   const p=phrase(text);
   const correction=precomputed||analyzeOrder(text,catalog,{pending:draft.editField?[draft.editField]:missing(draft)});
   if(messageId&&(draft.messages||[]).some(m=>m.id===messageId))return null;
   inboxLog(draft,'in',text||'[Archivo multimedia]',messageId,content.locationMessage);
   save();
   if((draft.editReturn||draft.stage==='editing_details')&&cancelsEdit(text)){
     return leaveEdit(draft);
   }
   if(draft.stage==='proof')return acceptProof(services,draft,content,messageId,originalMessage);
   if(draft.stage==='verify_transfer'){return result('update_draft',prompt(draft));}
   const hasCorrection=correction.clear?.length||Object.keys(correction.values).length;
   if(draft.stage==='mixed_amount'&&!hasCorrection)return setMixedAmount(services,draft,p);
   if(!intakeStates.has(draft.stage))return false;
   if(correction.conflicts?.length||(correction.itemMode||correction.clear?.length||Object.keys(correction.values).length>1)&&correction.invalid.length){
     draft.reviewReady=false;save();
     return result('update_draft','Conservamos los datos actuales. Aclara: '+(correction.conflicts?.length?correction.conflicts:correction.invalid).map(k=>fieldLabels[k]||k).join(', ')+'.');
   }
   if(correction.needsPayment){
     draft.reviewReady=false;draft.unresolved=[...new Set([...(draft.unresolved||[]),'payment'])];save();
     return result('update_draft','¿Qué forma de pago prefieres para el pedido?');
   }
   if(correction.clear?.length&&!Object.keys(correction.values).length){
     const [field]=correction.clear;
     if(field==='address'&&draft.delivery==='pickup'){return result('update_draft','El pedido es para recoger. Si prefieres domicilio, indica el cambio de entrega.');}
     beginEdit(draft);
     draft.editField=field;
     delete draft.customerAcceptedAt;
     draft.reviewReady=false;
     change(draft,'editing_details');
     return result('update_draft',prompt(draft));
   }
   if(draft.stage==='location'&&(content.locationMessage||manualLocation.test(p)))return receiveLocation(services,draft,content);
   if(draft.unresolved?.includes('payment')&&!correction.values.payment&&confirm.test(p)){return result('update_draft','Indica una forma de pago para revisar el pedido actualizado.');}
   if(draft.stage==='accept_total'&&confirm.test(p)&&!/[?¿]/.test(text))return confirmReviewed(services,draft,originalMessage);
   if(edit.test(p)&&(draft.stage==='accept_total'||(p!=='2'&&['cash','quote','collect_details'].includes(draft.stage)))){
     beginEdit(draft);
     draft.reviewReady=false;
     change(draft,'editing_details');
     return result('update_draft',editMenu(draft));
   }
   if(draft.stage==='cash'){
     const value=cashAmount(p,total(draft));
     if(value!==null){
       if(value<total(draft)||value>99999999){return result('update_draft','Escribe un valor de al menos '+cop(total(draft))+', o «exacto».');}
       draft.cash=value;
       return review(draft);
     }
   }
   const choice=(draft.stage==='editing_details'||/^(?:(?:quiero|quisiera|necesito|puedo) )?(?:cambiar|cambia|modificar|modifica|corregir|corrige|actualizar|actualiza) /.test(p))?editChoice(p):undefined;
   if(choice==='location'||choice==='delivery'){
     if(choice==='location'&&draft.delivery!=='delivery'){return result('update_draft','Tu pedido es para recoger. No necesitamos ubicación.');}
     beginEdit(draft);
     // A different location invalidates the previous quote and cash calculation.
     for(const key of ['coords','km','routeProvider','deliverySurcharge','deliveryPricingMode','quoteAddress','cash','customerAcceptedAt','editField'])delete draft[key];
     draft.deliveryFee=0;draft.reviewReady=false;
     if(choice==='delivery'){delete draft.delivery;change(draft,'choose_delivery');return result('update_draft',deliveryPrompt());}
     else{draft.autoQuoteOffered=quoteMode()==='auto';change(draft,'location');return result('update_draft',LOCATION_PROMPT);}
   }
   for(const [key,re] of Object.entries({...explicitEdit,items:/^(?:cambia(?:r)?|modifica(?:r)?) (?:el |mi |los )?(?:pedido|productos|arroz|cantidad)$/})){
     if(choice===key||re.test(p)){
       if(key==='address'&&draft.delivery==='pickup'){return result('update_draft','Tu pedido es para recoger. Si quieres domicilio, indica el cambio de entrega.');}
       beginEdit(draft);
       draft.editField=key;
       draft.reviewReady=false;
       change(draft,'editing_details');
       return result('update_draft',prompt(draft));
     }
   }
   const pending=draft.editField?[draft.editField]:missing(draft);
   const details=correction;
   if(!precomputed&&!draft.test&&pending.includes('items')&&!draft.items.length&&!details.values.items&&['choose_delivery','collect_details'].includes(draft.stage)&&!Object.keys(content||{}).some(k=>/^(audio|image|video|document|location|contact|sticker)/.test(k))){
     const assisted=await assistOrder(text,draft.chat);if(assisted){details.values.items=assisted;details.invalid=details.invalid.filter(k=>k!=='items');}
   }
   const mode=deliveryType(text,draft.stage==='choose_delivery');
   if(mode){details.values.delivery=mode;details.explicitDelivery=true;}
   if(details.values.delivery&&!deliveryAvailable(details.values.delivery)&&details.values.delivery!==draft.delivery){
     return result('update_draft',deliveryPrompt());
   }
   const chosen=!!details.values.delivery&&details.values.delivery!==draft.delivery;
   if(!Object.keys(details.values).length&&!details.invalid.length){
     return result('update_draft',prompt(draft));
   }
   const priorStage=draft.stage;
   if(!apply(draft,details)){return result('update_draft','Para más de 30 unidades del mismo producto, pide atención humana.');}
   if(details.clear?.includes('name')&&!details.values.name){
     draft.unresolved=[...new Set([...(draft.unresolved||[]),'name'])];
     draft.editField='name';
   }
   if(Object.keys(details.values).length)delete draft.editReturn;
   if(priorStage==='cash'&&draft.payment==='cash'&&draft.delivery==='delivery'&&draft.cash==null&&draft.deliveryPricingMode&&!missing(draft).length){
     change(draft,'cash');
     return result('update_draft',prompt(draft));
   }
   return advance(draft,{chosen:services.legacy&&chosen,invalid:details.invalid});
 }
 // Explicit compatibility adapter for offline legacy fixtures and operator actions.
 function services(socket,legacy=false){
   return {
     legacy,register:draft=>registerOrder(socket,draft),
     capture:(draft,message)=>captureProof?.(socket,draft,message),
     notifyQuote:draft=>quoteNotice(socket,draft),
     notifyProof:draft=>proofNotice(socket,draft)
   };
 }
 function legacyOperation(operation){
   return async (socket,draft,...args)=>{
     const output=await operation(services(socket,true),draft,...args);
     if(!output)return output===null;
     const sent=await reply(socket,draft,output.text);
     await output.afterSent?.(sent);
     return true;
   };
 }
 return {greet,handle:legacyOperation(evaluate),offer:legacyOperation((_,draft)=>review(draft)),
   prompt,summary,sendMenu,menuResult,apply,missing,evaluate,services,
   confirmReviewed:legacyOperation(confirmReviewed),acceptProof:legacyOperation(acceptProof),
   setMixedAmount:legacyOperation(setMixedAmount),receiveLocation:legacyOperation(receiveLocation)};
}

module.exports={createDraftFlow};
