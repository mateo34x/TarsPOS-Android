'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {createEmergencyAlerts} = require('./emergency-alert');
const readModel=require('./read-model');
const {openDrafts}=require('./draft-store');
const {openMenu}=require('./whatsapp-menu');
const {createDraftFlow}=require('./draft-flow');
const {analyzeOrder,deliveryType,conversationalIntent,productParser,cancelsEdit,orderProjection,autonomousPaymentAmount}=require('./order-interpreter');
const {createIntelligence,createTurnRouter,conversationSocket,agentSocket,validAgentPlan,fallbackAgentPlan,messageContent,mediaKind,commercialSpeech,currentConfirmation,redactNaturalText,UNAVAILABLE}=require('./intelligence');
const defaultIntelligence=createIntelligence();
const {createSmartOrders, individualJid, inboundAlias} = require('./smart-orders');
const BUSINESS=process.env.TARS_BUSINESS_NAME||'TARS POS';
const DYNAMIC=process.env.TARS_CATALOG_DYNAMIC==='1';
const {openBusiness,routeQuote,coordinates,thermalLogo}=require('./business-settings');
const LEGACY_PRODUCTS = ['personal','media','grande'].map((word,i)=>({name:'Arroz paisa '+word,price:[22000,40000,58000][i],word}));
const catalog=require('./catalog');
const orderChange=require('./order-change');
const ADDRESS=process.env.TARS_BUSINESS_ADDRESS||'';
const cop = n => '$'+Number(n).toLocaleString('es-CO');
const norm = s => String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const safe = s => String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^\x20-\x7e]/g,' ').slice(0,240);
// PAICHIN_NATURAL_V3
const phrase = s=>norm(s).replace(/[¡!¿?.,;:]+/g,' ').replace(/\s+/g,' ').trim();
const yes = t=>/^(?:1|si(?: por favor| gracias| confirmo| esta bien)?|si (?:es|esta) (?:correct[oa]|bien)(?: confirmo (?:mi |el |la )?(?:pedido|solicitud|orden))?|confirmo(?: mi pedido| el pedido)?|confirmo que (?:la informacion|el pedido|la solicitud|la orden|todo) (?:es|esta) (?:correct[oa]|bien)|(?:la informacion) (?:es|esta) correcta(?: confirmo (?:mi |el |la )?(?:pedido|solicitud|orden))?|confirmar|acepto(?: el total| el pedido)?|de acuerdo|esta bien|dale|listo|correcto|perfecto|claro)$/.test(t);
const no = t=>/^(?:no(?: gracias| por favor)?|no confirmo)$/.test(t);
// Natural-language meaning belongs to the model. This predicate is only a
// negative safety boundary used after the model has selected a confirmation
// tool; it deliberately does not maintain an allowlist of affirmative phrases.
function safeModelConsent(raw,{order=false}={}){
 const n=phrase(raw),source=String(raw||'');
 if(!n||n.length>500||/[?¿]/.test(source))return false;
 if(/^(?:no|nunca|jamas|todavia no|aun no|espera|detente|para)\b/.test(n)||/\bno (?:confirmo|acepto|autorizo|quiero|deseo)\b/.test(n))return false;
 if(order&&/\b(?:cancel|anul|cambi|modific|correg|quit|elimin|agreg|sum|ajust)\w*\b/.test(n))return false;
 return true;
}
// Deterministic safety boundary for cancellation. It is intentionally
// semantic rather than a list of complete phrases: the model must not be
// needed to recognize a destructive request, but negations and questions must
// never cancel automatically.
function cancelIntent(raw){
 const n=phrase(raw).replace(/^(?:por favor|porfa|oye|mira)\s+/,'').trim(),source=String(raw||'');
 if(!n||n==='!poscancelar'||/[¿?]/.test(source))return n==='!poscancelar';
 // “Cancelar cambio/edición” exits the edit flow; it is not cancellation of
 // the order itself.
 if(/\b(?:cambio|edicion|modificacion)\b/.test(n))return false;
 if(/\b(?:no|nunca|jamas)\b.*\b(?:cancel|anul|retir|elimin|borr)/.test(n))return false;
 if(/^(?:puedo|podria|es posible|como puedo|que pasa si|si quisiera|estaba pensando|si no puedo)\b/.test(n))return false;
 const destructive=/\b(?:cancel(?:ar|a|emos|ado|arlo|arla)?|anul(?:ar|a|emos|ado|arlo|arla)?|retir(?:ar|a|emos|ado|arlo|arla)?|elimin(?:ar|a|emos|ado|arlo|arla)?|borr(?:ar|a|emos|ado|arlo|arla)?|dej(?:ar|a|emos|ado) sin efecto)\b/.test(n);
 if(destructive)return /^(?:(?:quiero|deseo|necesito|prefiero|voy a)\b|(?:cancelar|cancela|anular|anula|retirar|retira|eliminar|elimina|borrar|borra|dejar|deja)\b|ya no (?:quiero|deseo)\b)/.test(n);
 return /^(?:ya no (?:quiero|deseo|voy a) (?:continuar|seguir)(?: con)? (?:el|la) (?:pedido|solicitud|orden|compra)|no (?:quiero|deseo|voy a) (?:continuar|seguir)(?: con)? (?:el|la) (?:pedido|solicitud|orden|compra))$/.test(n);
}
const statusIntent = t=>/^(?:como (?:va|esta|sigue) (?:mi|el) pedido|donde (?:esta|va) (?:mi|el) pedido|estado (?:de )?(?:mi|del|el) pedido|mi pedido|ya (?:salio|viene|esta listo)(?: el pedido)?|cuanto (?:falta|demora) (?:para )?(?:mi|el) pedido)$/.test(t);
const deliveryEtaIntent=t=>/^(?:(?:cuanto|que tanto) (?:se )?(?:demora|tarda|falta)(?: el pedido)?(?: en| para)? (?:llegar|que llegue)(?: a (?:mi casa|mi domicilio|aca|aqui))?|(?:cuando|a que hora) (?:llega|llegaria|viene|vendria)(?: mi| el)? pedido(?: a (?:mi casa|mi domicilio|aca|aqui))?|(?:ya )?(?:viene|salio|despacharon)(?: mi| el)? pedido|(?:todavia|aun) falta mucho|donde viene (?:mi|el) pedido)$/.test(t);
const definitionQuestion=t=>t.match(/^(?:que (?:quiere decir|significa)|cual es el significado de)\s+(.{2,60})$/);
const DEFINITION_REPLIES=new Map([
 ['artesanal','Artesanal significa que algo se elabora principalmente mediante métodos manuales o tradicionales. Si preguntas por un producto específico, puedo revisar la descripción publicada por el negocio.'],
 ['gratinado','Gratinado es una preparación cuya superficie se dora con calor, normalmente en horno. Los ingredientes concretos dependen de la descripción del producto.'],
 ['pago contra entrega','Pago contra entrega significa que pagas cuando recibes el pedido.'],
 ['contra entrega','Pago contra entrega significa que pagas cuando recibes el pedido.'],
 ['porcion personal','Una porción personal está pensada para una persona; el tamaño exacto depende de la información publicada por el negocio.'],
 ['domicilio','En este negocio, domicilio se refiere al envío del pedido a una dirección indicada por el cliente.']
]);
const businessSignal=t=>/\b(?:menu|carta|producto|productos|comida|comidas|opcion|opciones|venden|tienen|ofrecen|arroz|personal|media|mediana|grande|pedido|orden|comprar|precio|precios|cuesta|vale|domicilio|entrega|recoger|local|direccion|ubicacion|pago|efectivo|transferencia|nequi|daviplata|bancolombia|comprobante|estado|demora|tarda|llega|horario|abren|cierran|ingrediente|ingredientes|porcion|artesanal|gratinado|asesor|encargado)\b/.test(t);
const outsideScopeQuestion=(raw,t)=>/[?¿]/.test(String(raw))&&/^(?:que|cual|cuales|como|cuando|donde|quien|quienes|por que|porque|sabes|puedes|podrias|me dices|me cuentas)\b/.test(t)&&!businessSignal(t);
const preferredNameFrom=raw=>{
 const match=String(raw||'').trim().match(/^(?:me llamo|mi nombre es|puedes llamarme|ll[aá]mame)\s+([\p{L}][\p{L} .'’-]{0,39}?)(?:\s+por favor)?[.!]?$/iu);
 return match?.[1]?.trim().replace(/\s+/g,' ')||null;
};
const humanIntent = t=>/^(?:(?:quiero|necesito|puedo) (?:hablar|comunicarme) con (?:alguien|una persona|un humano|un asesor|el encargado)|atencion humana|asesor|humano|encargado|hablar con (?:alguien|una persona|un asesor|el encargado))$/.test(t);
const menuIntent = t=>/^(?:menu|carta|precios|que (?:productos )?(?:venden|tienen|ofrecen)|que hay|cuales son los precios|me (?:envias|mandas|regalas) (?:el menu|la carta|los precios)|ver (?:el )?menu)$/.test(t);
const greeting = t=>/^(?:hola|buenas|buenos dias|buenas tardes|buenas noches|hey|hola buenas(?: tardes| noches)?|hola buenos dias|como estas)$/.test(t);
const thanks = t=>/^(?:(?:(?:ok(?:ey|ay)?|vale|listo|perfecto|entendido|bueno|bien|de acuerdo|esta bien|ah bueno) )?(?:gracias|muchas gracias|mil gracias|gracias por (?:la|tu) informacion)|(?:gracias|muchas gracias) (?:ok(?:ey|ay)?|vale|listo|perfecto))$/.test(t);
const acknowledgement = t=>/^(?:ok(?:ey|ay)?|vale|listo|perfecto|entendido|bueno|bien|de acuerdo|esta bien|ah bueno|si|no|dale|correcto|genial|excelente|muchas gracias|hasta luego|chao|adios|feliz dia|feliz noche)$/.test(t);
const courtesyText=t=>t.replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu,' ').replace(/\s+/g,' ').trim();
const farewell=t=>/^(?:(?:muchas |mil )?gracias? )?(?:hasta luego|hasta pronto|nos vemos|chao|chau|adios|feliz dia|feliz noche|buen dia|que tengas (?:un )?(?:buen|excelente) dia)(?: (?:muchas )?gracias?)?$/.test(courtesyText(t));
const declinePurchase=t=>/^(?:(?:no )?nada(?: mas)?(?: (?:muchas )?gracias?)?|(?:ya )?no (?:quiero|deseo|necesito|voy a pedir|voy a comprar) (?:nada|nada mas|pedir|comprar)(?: (?:muchas )?gracias?)?|(?:no )?por ahora no(?: gracias?)?|no (?:necesito|quiero) (?:nada|mas)(?: gracias?)?|(?:mejor|por el momento) no(?: gracias?)?)$/.test(courtesyText(t));
const simpleDecline=t=>/^(?:no|no gracias?|no por ahora)$/.test(courtesyText(t));
const positiveFeedback=t=>/^(?:(?:muchas )?gracias? )?(?:(?:estaba|estuvo|quedo|esta) (?:muy )?(?:delicioso|rico|sabroso|bueno|excelente)|(?:muy )?(?:rico|delicioso|sabroso)|todo (?:muy )?(?:rico|delicioso|bien|excelente)|me gusto(?: mucho)?|nos gusto(?: mucho)?)(?: gracias?)?$/.test(courtesyText(t));
const RECENT_DELIVERY_MS=24*60*60*1000, DRAFT_WAIT_MS=10*60*1000, REMIND_MS=5*60*1000, RESUME_MS=10*60*1000;
const TARS_BRAIN=()=>process.env.TARS_BRAIN!=='legacy';
// TARS_NO_LEGACY=1: si la IA no está disponible nunca responde el flujo guionado anterior; avisa que no hay servicio.
const NO_LEGACY=()=>TARS_BRAIN()&&process.env.TARS_NO_LEGACY==='1';
/*SHARED*/
// Solicitud a medias (faltan datos o la ubicación): recordatorio único a los 5 minutos y los datos se conservan.
const dataCaptureDraft=o=>!!o&&['collect_details','choose_delivery','location'].includes(o.stage)&&!o.editField;
const newOrderIntent = t=>/^(?:(?:hola|buenas(?: tardes| noches)?|buenos dias) )?(?:(?:quiero|quisiera|deseo|necesito|me gustaria|puedo) (?:hacer|realizar|colocar|poner) (?:un|otro|mi|nuevo|un nuevo) pedido|(?:quiero|quisiera|deseo|necesito|me gustaria|puedo) (?:pedir|comprar|ordenar)|(?:quiero|quisiera|deseo|necesito) (?:un|otro|nuevo|un nuevo) pedido|(?:hacer|realizar|nuevo|otro|un nuevo) (?:un )?pedido|pedido nuevo|pedido|quiero pedir algo)(?: por favor)?$/.test(t);
const modifyIntent=t=>/^(?:2|modificar(?: (?:mi|el) pedido)?|cambiar(?: (?:mi|el) pedido)?|quiero (?:modificar|cambiar)(?: (?:mi|el) pedido)?)$/.test(t);
const finishItems=t=>/^(?:1|eso(?: es| seria)? todo|nada mas|solo eso|terminar|finalizar(?: (?:mi|el) pedido)?|continuar|listo|no(?: gracias)?|confirmo|si(?: gracias)?)$/.test(t);
const itemWords = {un:1,una:1,uno:1,dos:2,tres:3,cuatro:4,cinco:5,seis:6,siete:7,ocho:8,nueve:9,diez:10,once:11,doce:12};
const orderTotal = (o,products) => o.items.reduce((n,i)=>n+products[i.i].price*i.q,0)+(o.deliveryFee||0);
function parseItems(text,{numeric=true}={}){
  let t=phrase(text);if(numeric&&/^[123]$/.test(t))return [{i:Number(t)-1,q:1}];
  // Only unambiguous affirmative item phrases. Questions, negatives and unsupported words do not change the cart.
  if(/[¿?]/.test(text)||/\b(?:no|sin|cuanto|cuesta|precio|tienen|hay|o|quitar|menos|mitad)\b/.test(t))return null;
  t=t.replace(/\b(?:hola|buenas tardes|buenas noches|buenos dias|buenas|por favor|porfa|quiero|quisiera|deseo|me gustaria|me das|me da|me regalas|me regala|me vendes|me vende|me trae|me traes|dame|deme|pedir|agregar|agrega|agregame|anadir|sumar|otro|otra|otros|otras|mas|para llevar|de arroz paisa|de arroz chino|gracias)\b/g,' ').replace(/\s+/g,' ').trim();
  const re=/(?:(\d{1,2}|un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)\s+(?:x\s+)?)?(?:(?:arroces?|arroz)\s+(?:paisas?|chinos?)\s+)?(?:tamano\s+|porcion\s+)?(personal(?:es)?|medias?|grandes?)\b/g;
  let counts=[0,0,0],matches=0,invalid=false;const rest=t.replace(re,(_,q,w)=>{matches++;const i=w.startsWith('personal')?0:w.startsWith('media')?1:2;const n=q?(itemWords[q]??Number(q)):1;if(n<1)invalid=true;counts[i]+=n;return ' @ ';});
  if(invalid||!matches||rest.replace(/[@\s]+/g,' ').replace(/\by\b/g,'').trim()||counts.some(n=>n>30)||counts.reduce((a,b)=>a+b,0)<1)return null;
  return counts.flatMap((q,i)=>q?[{i,q}]:[]);
}
function money(s){let v=norm(s).replace(/^\$\s*/,'').replace(/\bpesos\b/g,'').trim();if(!/^(?:\d{1,8}|\d{1,3}(?:[., ]\d{3}){1,2})$/.test(v))return null;let n=Number(v.replace(/[., ]/g,''));return Number.isSafeInteger(n)&&n>=0?n:null;}
function msgContent(m){return messageContent(m);}
function customerContent(m){const c=msgContent(m);const fields=['conversation','extendedTextMessage','imageMessage','videoMessage','audioMessage','documentMessage','stickerMessage','locationMessage','liveLocationMessage','contactMessage','contactsArrayMessage'];if(!fields.some(k=>c[k]!=null))return null;return String(c.conversation??c.extendedTextMessage?.text??c.imageMessage?.caption??c.videoMessage?.caption??c.documentMessage?.caption??'');}
function jidNorm(s){return String(s||'').replace(/:\d+@/,'@');}
// Compare only WhatsApp identities supplied by the transport, never recipient names or manually entered phones.
function sameCustomer(order,chat,alias){
 const primary=individualJid(chat),alternate=individualJid(alias),stored=individualJid(order?.chat),storedAlias=individualJid(order?.whatsappAlias);
 if(!primary||!stored||!order||order.test|| (order.source&&order.source!=='whatsapp'))return false;
 if(stored===primary)return true;
 if(stored===alternate)return !storedAlias||storedAlias===primary;
 return storedAlias===primary&&(!alternate||alternate===stored);
}
const changeOrderIntent=t=>/^(?:(?:quiero|quisiera|necesito|deseo|puedo|podria|me gustaria|puedo pedir|quisiera pedir) )?(?:cambiar|modificar|corregir|ajustar|agregar|anadir|sumar|quitar)(?: .+)?$/.test(t);
const additionalOrderIntent=t=>/^(?:(?:hola|buenas) )?(?:(?:quiero|quisiera|deseo|necesito|me gustaria|puedo|podria|me das|me regalas|dame) )?(?:(?:pedir|comprar|hacer|realizar) )?(?:otro|otra|otros|otras|un nuevo|una nueva|nuevo|nueva) (?:pedido|arroz(?: paisa| chino)?|personal(?:es)?|media(?:s)?|grande(?:s)?|porcion(?:es)?)(?: (?:personal|media|grande|por favor|adicional))*$/.test(t);
const {hasTransfer,split,pendingSplit,validateMixed,received}=require('./payment');
function receipt(o,copy=false,correction=false,brand=null,audience=null,products=LEGACY_PRODUCTS){
  if(o.delivery==='delivery'&&!audience)return Buffer.concat([receipt(o,copy,correction,brand,'business',products),receipt(o,copy,correction,brand,'courier',products)]);
  // JAVA_FX_RECEIPT_V1: layout inspired by Print_Ex and actualizarProductosArea.
  const parts=[];
  const cmd=(...v)=>parts.push(Buffer.from(v));
  const charMap="\u00c7\u00fc\u00e9\u00e2\u00e4\u00e0\u00e5\u00e7\u00ea\u00eb\u00e8\u00ef\u00ee\u00ec\u00c4\u00c5\u00c9\u00e6\u00c6\u00f4\u00f6\u00f2\u00fb\u00f9\u00ff\u00d6\u00dc\u00f8\u00a3\u00d8\u00d7\u0192\u00e1\u00ed\u00f3\u00fa\u00f1\u00d1\u00aa\u00ba\u00bf\u00ae\u00ac\u00bd\u00bc\u00a1\u00ab\u00bb\u2591\u2592\u2593\u2502\u2524\u00c1\u00c2\u00c0\u00a9\u2563\u2551\u2557\u255d\u00a2\u00a5\u2510\u2514\u2534\u252c\u251c\u2500\u253c\u00e3\u00c3\u255a\u2554\u2569\u2566\u2560\u2550\u256c\u00a4\u00f0\u00d0\u00ca\u00cb\u00c8\u0131\u00cd\u00ce\u00cf\u2518\u250c\u2588\u2584\u00a6\u00cc\u2580\u00d3\u00df\u00d4\u00d2\u00f5\u00d5\u00b5\u00fe\u00de\u00da\u00db\u00d9\u00fd\u00dd\u00af\u00b4\u00ad\u00b1\u2017\u00be\u00b6\u00a7\u00f7\u00b8\u00b0\u00a8\u00b7\u00b9\u00b3\u00b2\u25a0\u00a0";
  const encode=s=>Buffer.from(Array.from(String(s),c=>{const n=c.codePointAt(0);if(n>=32&&n<=126||n===10)return n;const i=charMap.indexOf(c);return i>=0?128+i:63;}));
  const clean=s=>String(s??'').normalize('NFC').replace(/[\x00-\x1f\x7f-\x9f]/g,' ').replace(/\s+/g,' ').trim();
  const txt=s=>parts.push(encode(s));
  const line=s=>txt(s+'\n');
  const bold=b=>cmd(27,69,b?1:0);
  const align=n=>cmd(27,97,n);
  const wrap=(s,w)=>{let words=clean(s).split(' '),out=[],row='';for(let word of words){if(!word)continue;if(row&&row.length+word.length+1>w){out.push(row);row='';}while(word.length>w){out.push(word.slice(0,w));word=word.slice(w);}if(word)row+=(row?' ':'')+word;}if(row)out.push(row);return out.length?out:[''];};
  const field=(label,value)=>{const rows=wrap(value,41-label.length-1);line(' '+label+rows[0]);for(const r of rows.slice(1))line(' '+ ' '.repeat(label.length)+r);};
  const moneyValue=n=>'$ '+Number(n).toLocaleString('es-CO');
  const rule='-'.repeat(41);
  const pair=(label,value)=>{const v=clean(value),w=Math.max(1,40-v.length),rows=wrap(label,w);for(const r of rows.slice(0,-1))line(r);const last=rows[rows.length-1];line(last+' '.repeat(Math.max(1,41-last.length-v.length))+v);};
  const emphasis=(label,value)=>{bold(true);pair(label,value);bold(false);};
  cmd(27,64,27,116,2,27,50,27,77,0);align(1);bold(true);cmd(29,33,17);
  cmd(29,33,0);
  const logo=path.join(__dirname,'pos-logo.bin');
  let raster=null;
  try{raster=thermalLogo(brand?.logoRaster);}catch{console.warn('[POS impresión] Logo térmico no válido');}
  if(raster){bold(false);parts.push(raster);cmd(10);cmd(27,50);}
  else if(!brand?.logo&&fs.existsSync(logo)){bold(false);parts.push(fs.readFileSync(logo));cmd(27,50);}
  cmd(29,33,raster||(!brand?.logo&&fs.existsSync(logo))?0:17);bold(true);
  for(const part of wrap(brand?.name||BUSINESS,raster?41:20))line(part);
  cmd(29,33,0);
  align(1);bold(false);cmd(27,50);
  for(const part of wrap(brand?.address??ADDRESS,41))line(part);
  const phone=brand?.whatsapp??process.env.POS_PUBLIC_PHONE;
  if(/^\d{8,15}$/.test(phone||''))line('WhatsApp: '+phone);
  align(0);
  const id=clean(o.id).slice(0,64)||'---';
  const date=new Date(o.confirmedAt??o.createdAt??Date.now());
  const stamp=new Intl.DateTimeFormat('es-CO',{timeZone:'America/Bogota',day:'2-digit',month:'2-digit',year:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(date);
  const pos=o.source==='pos',delivery=o.delivery==='delivery';
  if(audience){bold(true);line(audience==='courier'?'DOMICILIARIO':'NEGOCIO');bold(false);}
  line(rule);emphasis((pos?'VENTA #':'PEDIDO #')+id,stamp);
  line(delivery?'DOMICILIO / '+(pos?'PUNTO':'WHATSAPP'):pos?'PUNTO FISICO':'RECOGE / WHATSAPP');
  const recipient=clean(o.recipientName||o.name||'');
  const tel=String(o.recipientPhone||'').match(/^\d{10,12}$/);
  if(recipient&&!/^(consumidor final|cliente)$/i.test(recipient))field('Cliente: ',recipient);
  if(tel)field('Tel: ',tel[0]);
  if(delivery)field('Direccion: ',o.address);
  if(o.notes)field('Notas: ',o.notes);
  line(rule);
  for(const item of o.items||[]){const product=products[item.i];pair(item.q+' x '+product.name,moneyValue(product.price*item.q));}
  if(delivery)pair('Domicilio',moneyValue(o.deliveryFee||0));
  line(rule);
  const sum=orderTotal(o,products);
  bold(true);cmd(29,33,1);pair('TOTAL',moneyValue(sum));cmd(29,33,0);bold(false);
  const collected=pos||!!o.cashCollectedAt||o.fulfillment==='delivered';
  const collect=(n)=>{bold(true);line(delivery?'COBRAR AL ENTREGAR':'COBRAR AL RECOGER');cmd(29,33,1);pair('EFECTIVO',moneyValue(n));cmd(29,33,0);bold(false);};
  if(o.payment==='mixed'){
    const p=split(o,sum);
    bold(true);line('PAGO MIXTO');bold(false);
    pair(o.verified?'Transferencia verificada':'Transferencia por verificar',moneyValue(p.transferAmount));
    if(collected){pair('Efectivo aplicado',moneyValue(p.cashAmount));if(pos&&Number.isSafeInteger(o.cash)){pair('Efectivo recibido',moneyValue(o.cash));pair('Cambio',moneyValue(o.cash-p.cashAmount));}}
    else collect(p.cashAmount);
  }else if(o.payment==='cash'){
    bold(true);line('PAGO EN EFECTIVO');bold(false);
    if(collected){if(pos&&Number.isSafeInteger(o.cash)){pair('Recibido',moneyValue(o.cash));pair('Cambio',moneyValue(o.cash-sum));}else pair('Efectivo cobrado',moneyValue(sum));}
    else{const pending=Math.max(0,sum-(o.amountReceived||0));if(pending>0)collect(pending);else line('EFECTIVO COBRADO');if(pending>0&&Number.isSafeInteger(o.cash)&&o.cash>=sum){pair('Cliente paga con',moneyValue(o.cash));pair('Llevar cambio',moneyValue(o.cash-sum));}}
  }else{
    bold(true);line('PAGO POR TRANSFERENCIA');line(o.verified?'PAGO VERIFICADO':'PAGO POR VERIFICAR');bold(false);
  }
  line(rule);align(1);
  if(correction)line('CAMBIO DE PEDIDO - REEMPLAZA ANTERIOR');
  if(copy)line('REIMPRESION');
  if(o.test){bold(true);line('PRUEBA - NO PREPARAR');bold(false);}else line('Gracias por su compra');
  cmd(27,50,27,100,2,29,86,0);
  return Buffer.concat(parts);
}

const {preparePrinter,startUsbMonitor,printer}=require('./usb-printer');
// PAICHIN_GEOAPIFY_V1
// PAICHIN_WEEKEND_V1
    function weekendSurcharge(meters, requestedAt, e=process.env) {
      const amountText=e.POS_WEEKEND_SURCHARGE ?? '2500';
      const start=e.POS_WEEKEND_START ?? '16:00';
      const minText=e.POS_WEEKEND_MIN_KM ?? '7';
      const minKm=Number(minText);
      const days=(e.POS_WEEKEND_DAYS ?? '6,0').split(',').map(x=>x.trim());
      if(!minText.trim() || !Number.isFinite(minKm) || minKm<0 || !Number.isFinite(meters) || meters<0 || !/^\d+$/.test(amountText) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(start) ||
         !days.every(x=>/^[0-6]$/.test(x))) return null;
      const amount=Number(amountText);
      if(!Number.isSafeInteger(amount)) return null;
      const date=new Date(requestedAt ?? Date.now());
      if(!Number.isFinite(date.getTime())) return null;
      const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{
        timeZone:'America/Bogota',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'
      }).formatToParts(date).map(p=>[p.type,p.value]));
      const day=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(parts.weekday);
      if(day<0) return null;
      return meters>minKm*1000 && days.includes(String(day)) && `${parts.hour}:${parts.minute}`>=start ? amount : 0;
    }
    async function geoapifyQuote(coords, requestedAt=Date.now()) {
  const e=process.env;
  const key=e.POS_GEOAPIFY_API_KEY?.trim();
  if(!key) return null;
  const lat=Number(e.POS_ORIGIN_LAT ?? 'NaN');
  const lng=Number(e.POS_ORIGIN_LNG ?? 'NaN');
  const base=Number(e.POS_DELIVERY_BASE ?? '3500');
  const inc=Number(e.POS_DELIVERY_INCLUDED_KM ?? '2');
  const per=Number(e.POS_DELIVERY_PER_KM ?? '1000');
  const max=Number(e.POS_DELIVERY_MAX_KM ?? '10');
  if(![lat,lng,base,inc,per,max,coords.lat,coords.lng].every(Number.isFinite) ||
     Math.abs(lat)>90 || Math.abs(lng)>180 || Math.abs(coords.lat)>90 || Math.abs(coords.lng)>180 ||
     !Number.isSafeInteger(base) || !Number.isSafeInteger(per) || base<0 || per<0 || inc<0 || max<=0 ||
     ['POS_ORIGIN_LAT','POS_ORIGIN_LNG','POS_DELIVERY_BASE','POS_DELIVERY_INCLUDED_KM','POS_DELIVERY_PER_KM','POS_DELIVERY_MAX_KM'].some(k=>e[k]!==undefined&&!e[k].trim())) return null;
  try {
    const url=new URL('https://api.geoapify.com/v1/routing');
    url.searchParams.set('waypoints',`${lat},${lng}|${coords.lat},${coords.lng}`);
    url.searchParams.set('mode','motorcycle');
    url.searchParams.set('units','metric');
    url.searchParams.set('apiKey',key);
    const res=await fetch(url,{signal:AbortSignal.timeout(15000),redirect:'error'});
    if(!res.ok){console.warn('[POS Geoapify] HTTP '+res.status);return null;}
    const data=await res.json(), r=data.features?.[0]?.properties;
    const m=r?.distance;
    if(!Number.isFinite(m)||m<0||m>max*1000)return null;
    const surcharge=weekendSurcharge(m,requestedAt,e);
        if(surcharge===null){console.warn('[POS tarifas] Configuracion de horario no valida');return null;}
        const fee=base+Math.ceil(Math.max(0,m-inc*1000)/1000)*per+surcharge;
    if(!Number.isSafeInteger(fee))return null;
    return {km:m/1000,fee,provider:'geoapify',surcharge};
  } catch {console.warn('[POS Geoapify] Ruta no disponible');return null;}
}
function createPOS({dir=path.join(__dirname,'data-pos'),print=printer,quote=geoapifyQuote,downloadProof,intelligence=defaultIntelligence,agentOnly=true,autonomousLab=false,backgroundPrinting=DYNAMIC&&print===printer}={}){fs.mkdirSync(dir,{recursive:true,mode:0o700});const file=path.join(dir,'orders.json');const {db,save:persist,assertWritable}=require('./recovery-store').store(file);
if(DYNAMIC&&!db.catalog)throw Error('Falta catálogo inicial; usa instalación limpia');
const PRODUCTS=DYNAMIC?[...catalog.validate(db.catalog).slots]:LEGACY_PRODUCTS;
const total=o=>orderTotal(o,PRODUCTS);
const parseCatalogItems=(text,options)=>DYNAMIC?productParser(PRODUCTS)(text):parseItems(text,options);
const renderReceipt=(o,copy,correction,brand)=>receipt(o,copy,correction,brand,null,PRODUCTS);
const activeProduct=i=>!!PRODUCTS[i]&&PRODUCTS[i].active!==false;
const activeCount=()=>PRODUCTS.filter(p=>p.active!==false).length;
const menu = () => DYNAMIC?('*Nuestro menú*\n'+(activeCount()?PRODUCTS.filter(p=>p.active!==false).map(p=>'• '+p.name+': '+cop(p.price)).join('\n')+'\n\nIndica el nombre y cantidad de los productos.':'Catálogo en preparación. Consulta al encargado.')):'🍚 *Nuestro menú*\n'+PRODUCTS.map((product,i)=>
 '• '+product.name+' ('+['1–2','3–4','5–6'][i]+' personas): '+cop(product.price)).join('\n')+
 '\n\nCuéntanos qué tamaño y cantidad deseas. Ej.: dos personales y una media.';
const summary = o => o.items.map(i=>`${i.q} x ${PRODUCTS[i.i].name}: ${cop(PRODUCTS[i.i].price*i.q)}`).join('\n') + (o.delivery==='delivery' && o.deliveryFee!=null?`\nDomicilio: ${cop(o.deliveryFee)}`:'') + `\n*Total: ${cop(total(o))}*`;
const business=DYNAMIC?openBusiness(dir,()=>db.deliveryMode==='auto'?'auto':'manual'):null;
const profile=()=>business?.profile()??{name:BUSINESS,address:ADDRESS,whatsapp:process.env.POS_PUBLIC_PHONE||'',pickup:true,delivery:true};
const quoteDelivery=business && quote===geoapifyQuote
 ? (coords,at)=>routeQuote(business.rates(),coords,at) : quote;
const draftStore=openDrafts(db);
const whatsappMenu=openMenu(dir,profile);
const dashboardCache=new Map();
function save(){dashboardCache.clear();persist();}
 const REJECTION_LOG=path.join(dir,'rejections.jsonl'),REJECTION_MAX=2*1024*1024;
 const rejectionPrivateKeys=new Set(['name','phone','address','recipientName','recipientPhone','coords','location','proof','photo','document','observations']);
 function rejectionArgs(value,key='',depth=0){
  if(depth>5)return '[limitado]';
  if(rejectionPrivateKeys.has(key))return '[redactado]';
  if(Array.isArray(value))return value.slice(0,60).map(item=>rejectionArgs(item,'',depth+1));
  if(value&&typeof value==='object'){const out={};for(const [k,v] of Object.entries(value).slice(0,60))out[k]=rejectionArgs(v,k,depth+1);return out;}
  if(typeof value==='string')return redactNaturalText(value).slice(0,160);
  return Number.isSafeInteger(value)||typeof value==='boolean'||value===null?value:undefined;
 }
 function logRejection({chat,stage,message,tool,args,error}){
  try{
   const row=JSON.stringify({at:new Date().toISOString(),who:createHash('sha256').update(String(chat)).digest('hex').slice(0,12),stage,message:redactNaturalText(String(message??'')).slice(0,300),tool:String(tool??'').replace(/[^a-z_]/g,'').slice(0,40),args:rejectionArgs(args),error:redactNaturalText(String(error??'')).slice(0,240)})+'\n';
   fs.mkdirSync(dir,{recursive:true,mode:0o700});
   try{if(fs.statSync(REJECTION_LOG).size>REJECTION_MAX)fs.renameSync(REJECTION_LOG,REJECTION_LOG+'.1');}catch{}
   fs.appendFileSync(REJECTION_LOG,row,{mode:0o600});
  }catch{}
 }
const printerMode=()=>DYNAMIC?(db.printerMode||'automatic'):'automatic';
const autoPrint=()=>printerMode()==='automatic';
const skipped=()=>printerMode()==='off'?'disabled':'manual';
const printLabel=o=>({sent:'Recibo enviado.',disabled:'Impresión desactivada.',manual:'Impresión manual pendiente.',uncertain:'Impresión no confirmada; revisa antes de repetir.'}[o.printStatus]||'Impresión pendiente.');
const currentPrint=new WeakMap();
let automaticPrints=Promise.resolve();
function recordPrint(o,state,reason){const history=o.printHistory??=[];history.push({at:Date.now(),state,reason,revision:o.stateRevision||0});if(history.length>100)history.splice(0,history.length-100);}
async function printOrder(o,corrected=false){
  if(DYNAMIC&&o.test&&print===printer){o.printStatus='simulated';save();return;}
 if(!autoPrint()){
  if(o.printStatus==='uncertain')(o.printHistory??=[]).push({at:Date.now(),state:'uncertain',reason:'previous-revision'});
  o.printStatus=skipped();save();return;
 }
 const ticket=renderReceipt(o,false,corrected,profile());
 o.printStatus='sending';recordPrint(o,'sending',corrected?'correction':'order');save();
 async function transfer(){try{await print(ticket,{kind:corrected?'correction':'order',id:String(o.id)});return 'sent';}catch{return 'uncertain';}}
 if(!backgroundPrinting){o.printStatus=await transfer();recordPrint(o,o.printStatus,corrected?'correction':'order');save();return;}
 const job=Symbol('print');
 currentPrint.set(o,job);
 automaticPrints=automaticPrints.then(async()=>{
  if(currentPrint.get(o)!==job||o.printStatus!=='sending')return;
  const result=autoPrint()?await transfer():skipped();
  await serial(()=>{
   if(currentPrint.get(o)!==job||o.printStatus!=='sending')return;
   currentPrint.delete(o);o.printStatus=result;recordPrint(o,result,corrected?'correction':'order');save();
  });
 }).catch(()=>{});
}
const transferInfo=()=>whatsappMenu.view().transferInfo||process.env.POS_TRANSFER_INFO||'Solicita al negocio los datos de transferencia.';
const MAX_PROOF=2*1024*1024;
async function captureProof(s,o,m){
 if(!downloadProof||o.test||!m||!o.proof)return;
 try{
  const bytes=await downloadProof(m,s,MAX_PROOF);
  if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>MAX_PROOF)throw Error('Tamaño inválido');
  const mime=bytes[0]===255&&bytes[1]===216&&bytes.at(-2)===255&&bytes.at(-1)===217?'image/jpeg':bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))?'image/png':bytes.subarray(0,5).toString()==='%PDF-'?'application/pdf':null;
  if(!mime)throw Error('Formato inválido');
  const folder=path.join(dir,'proofs');fs.mkdirSync(folder,{recursive:true,mode:0o700});
  const filename=require('node:crypto').randomUUID()+'.wa';
  require('./recovery-store').atomic(path.join(folder,filename),bytes);
  o.proof.file=filename;o.proof.mime=mime;save();
 }catch{console.warn('[POS pago] Comprobante no disponible para vista en APK; revisar WhatsApp');}
}
function readProof(id,test){
 assertWritable();
 const o=draftStore.get(id);
 if(!o||!!o.test!==test||test||!o.proof?.file||!o.proof?.mime||!/^[a-f0-9-]{36}\.wa$/.test(o.proof.file))throw Error('Comprobante no disponible. Revisa el chat original de WhatsApp.');
 const file=path.join(dir,'proofs',o.proof.file);
 const stat=fs.statSync(file,{throwIfNoEntry:false});if(!stat?.isFile()||stat.size>MAX_PROOF)throw Error('Comprobante no disponible');
 return {mime:o.proof.mime,data:fs.readFileSync(file).toString('base64')};
}
// Catalogue photos reuse the proof storage and Base64 transport; never enter PRODUCTS or the agent.
function catalogPhotoIds(){
 const photos=db.catalogPhotos;
 if(!DYNAMIC||!photos||typeof photos!=='object'||Array.isArray(photos))return {};
 return Object.fromEntries(db.catalog.slots.flatMap((slot,index)=>{
  const id=photos[index];
  return slot.active&&typeof id==='string'&&/^[a-f0-9]{64}$/.test(id)?[[index,id]]:[];
 }));
}
function readCatalogPhoto(index,id){
 assertWritable();
 if(!DYNAMIC||typeof index!=='string'||!/^\d{1,3}$/.test(index)||typeof id!=='string'||!/^([a-f0-9]{64})$/.test(id)||catalogPhotoIds()[Number(index)]!==id)throw Error('Foto de producto no disponible');
 const filename=path.join(dir,'catalog-photos',id+'.image');
 const stat=fs.statSync(filename,{throwIfNoEntry:false});
 if(!stat?.isFile()||stat.size>1024*1024)throw Error('Foto de producto no disponible');
 const bytes=fs.readFileSync(filename);
 if(createHash('sha256').update(bytes).digest('hex')!==id)throw Error('Foto de producto no disponible');
 const data=bytes.toString('base64');
 const {mime}=require('./whatsapp-menu').decodeImage(data);
 return {mime,data};
}
function nextCatalogPhotos(a,next){
 const before=db.catalogPhotos&&typeof db.catalogPhotos==='object'&&!Array.isArray(db.catalogPhotos)?db.catalogPhotos:{};
 if(a.operation==='delete'){
  if(Object.hasOwn(a,'photo'))throw Error('No se admite foto al retirar un producto');
  return before;
 }
 let id=a.operation==='edit'?before[a.index]:null;
 if(Object.hasOwn(a,'photo')){
  if(a.photo===null)id=null;
  else{
   const {bytes}=require('./whatsapp-menu').decodeImage(a.photo);
   if(bytes.length>1024*1024)throw Error('Foto mayor a 1 MiB');
   id=createHash('sha256').update(bytes).digest('hex');
   const folder=path.join(dir,'catalog-photos');fs.mkdirSync(folder,{recursive:true,mode:0o700});
   // Store the immutable file before committing its reference alongside the new catalogue revision.
   require('./recovery-store').atomic(path.join(folder,id+'.image'),bytes);
  }
 }
 const photos={...before};
 if(typeof id==='string'&&/^[a-f0-9]{64}$/.test(id))photos[next.slots.length-1]=id;
 return photos;
}
const draftTimers=()=>db.draftTimers??={};
// ── Domicilio compartido ──────────────────────────────────────────────────────────────────────────────────────────
// Un pedido a domicilio pendiente en una dirección es la "ancla" y paga el domicilio; los siguientes a la misma dirección
// viajan sin costo si salen juntos. Si salen por separado, el primero que queda atrás paga y encabeza a los demás.
const flat=x=>String(x||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim();
const SHARED_GRACE_MS=()=>Number(process.env.TARS_SHARED_GRACE_MS||120000);
function sharedAnchor(o){
 if(o.delivery!=='delivery'||!o.address)return null;
 return draftStore.all().filter(x=>x!==o&&x.id!==o.id&&['confirmed','verify_transfer'].includes(x.stage)&&x.delivery==='delivery'&&sameCustomer(x,o.chat,o.whatsappAlias)&&['pending','preparing'].includes(x.fulfillment||'preparing')&&flat(x.address)===flat(o.address)&&!x.joinedWith)
  .sort((a,b)=>(a.confirmedAt||a.createdAt||0)-(b.confirmedAt||b.createdAt||0))[0]||null;
}
function sharedDelivery(o){
 if(!TARS_BRAIN()||!o||o.delivery!=='delivery'||!o.address||!(o.deliveryFee>0||o.joinedWith))return;
 const base=o.joinedWith&&o.deliveryFee===0?(o.chargeFee||0):(o.deliveryFee||0);
 if(!base)return;
 const anchor=sharedAnchor(o);
 if(anchor){o.chargeFee=base;o.joinedWith=anchor.id;o.deliveryFee=0;}
 else{o.deliveryFee=base;delete o.joinedWith;delete o.chargeFee;}
}
function chargeShared(o,why){
 const fee=o.chargeFee||0;delete o.joinedWith;if(!fee)return null;
 const old=total(o);
 if(o.payment==='transfer'){o.payment='mixed';o.transferAmount=old;}   // lo ya transferido queda como transferencia; el domicilio se paga en efectivo y el encargado confirma el recaudo
 if(o.payment!=='cash')o.extraCash=(o.extraCash||0)+fee;
 o.deliveryFee=(o.deliveryFee||0)+fee;o.stateRevision=(o.stateRevision||0)+1;
 (o.appHistory??=[]).push({from:'shared-delivery',to:'charged',at:Date.now(),actor:'bot:'+why});
 const sent=['dispatched','delivered'].includes(o.fulfillment);
 return 'Tu pedido #'+o.id+' sale por separado, por eso se cobra el domicilio ('+cop(fee)+'). Nuevo total: '+cop(total(o))+'.'+(sent&&o.extraCash>0?' Debes cancelar el excedente de '+cop(o.extraCash)+' en efectivo cuando llegue tu pedido.':'');
}
function settleShared(){
 if(!TARS_BRAIN())return false;
 const now=Date.now(),grace=SHARED_GRACE_MS(),byAge=(a,b)=>(a.confirmedAt||a.createdAt||0)-(b.confirmedAt||b.createdAt||0);
 const live=draftStore.all().filter(o=>o.engine!=='runtime'&&['confirmed','verify_transfer'].includes(o.stage));
 let changed=false;
 for(const aid of new Set(live.map(o=>o.joinedWith).filter(Boolean))){
  const A=draftStore.get(aid),joiners=live.filter(o=>o.joinedWith===aid).sort(byAge);
  const gone=!A||A.stage==='cancelled';
  const notes=[];
  if(gone&&joiners.length){const n=chargeShared(joiners[0],'anchor-cancelled');for(const x of joiners.slice(1))x.joinedWith=joiners[0].id;if(n)notes.push([joiners[0],n]);changed=true;}
  else if(A){
   const group=[A,...joiners],out=group.filter(o=>['dispatched','delivered'].includes(o.fulfillment)).map(o=>o.dispatchedAt||now);
   if(!out.length)continue;
   const first=Math.min(...out);if(now-first<grace)continue;     // todavía pueden salir juntos
   const together=group.filter(o=>['dispatched','delivered'].includes(o.fulfillment)&&(o.dispatchedAt||first)-first<=grace);
   if(together.includes(A)){
    const left=joiners.filter(o=>!together.includes(o));
    if(left.length){const n=chargeShared(left[0],'left-behind');for(const x of left.slice(1))x.joinedWith=left[0].id;if(n)notes.push([left[0],n]);changed=true;}
   }else{
    const trip=together.filter(o=>o!==A).sort(byAge);
    if(trip.length){const n=chargeShared(trip[0],'left-alone');for(const x of trip.slice(1))x.joinedWith=trip[0].id;if(n)notes.push([trip[0],n]);changed=true;}
   }
  }
  for(const [o,text] of notes)try{smart.enqueue(o,text);}catch{}
 }
 if(changed)save();
 return changed;
}
const cancellableDraft=o=>!!o&&!o.test&&(!o.source||o.source==='whatsapp')&&
 ['items','cart','recipient_name','recipient_phone','delivery','address','choose_delivery','collect_details','editing_details','location','quote','accept_total','payment','cash','confirm'].includes(o.stage)&&
 !o.proof&&!o.verified&&(draftStore.isDraft(o)||o.payment!=='transfer')&&!o.confirmedAt&&
 (db.active[o.chat]===o.id||Object.values(db.active||{}).includes(o.id));
function trackDraft(o){if(cancellableDraft(o)&&o.stage!=='quote')draftTimers()[o.id]={at:Date.now()};}
function closeDraft(o,reason){
 if(!cancellableDraft(o))return false;
 const previous=o.stage;o.stage='cancelled';delete o.cancelRequested;delete db.active[o.chat];delete draftTimers()[o.id];
 o.stateRevision=(o.stateRevision||0)+1;
 (o.appHistory??=[]).push({from:previous,to:'cancelled',at:Date.now(),actor:'bot:'+reason});
 o.cancelReason=reason;save();return true;
}
function draftHasHuman(o){return Object.entries(humanChats()).some(([jid,h])=>h.order===o.id||sameCustomer(o,jid,h.chatAlias));}
async function expireDrafts(s,getSocket){
 if(!s||getSocket()!==s||!db.enabled||!service().open)return;
 for(const [id,timer] of Object.entries(draftTimers())){
  if(getSocket()!==s)return;
  const o=draftStore.get(id);
  // Never run a customer inactivity timer while awaiting a merchant quote.
  if(o?.stage==='quote')continue;
  if(!cancellableDraft(o)){
   delete draftTimers()[id];save();continue;
  }
  if(draftHasHuman(o))continue;
  const jid=individualJid(o.chat),own=[s.user?.id,s.user?.lid].map(individualJid).filter(Boolean);
  if(!jid||own.includes(jid)||own.includes(o.whatsappAlias))continue;
  if(timer.state==='sending'){timer.state='uncertain';save();continue;}
  if(timer.state==='uncertain')continue;
  if(TARS_BRAIN()&&dataCaptureDraft(o)){
   if(timer.state==='sent')continue;   // un solo recordatorio; sin más mensajes y sin cerrar la solicitud
   if(Number.isFinite(timer.at)&&Date.now()-timer.at>=REMIND_MS){
    timer.state='sending';save();
    const sent=await sendDraftNotice(s,jid,'👋 Vi que estabas haciendo un pedido. Por favor termina de enviarme los datos que faltan.\n\n'+draftFlow.prompt(o));
    timer.state=sent?'sent':'uncertain';if(sent)timer.sentAt=Date.now();save();
   }
   continue;
  }
  if(timer.state==='sent'){
   if(Date.now()-timer.sentAt<DRAFT_WAIT_MS)continue;
   if(closeDraft(o,'inactivity'))await sendDraftNotice(s,jid,'Hemos cerrado tu solicitud por falta de respuesta. Si deseas realizar un pedido más adelante, estaremos atentos. 😊');
  }else if(Number.isFinite(timer.at)&&Date.now()-timer.at>=DRAFT_WAIT_MS){
   timer.state='sending';save();
   const sent=await sendDraftNotice(s,jid,'¿Aún deseas continuar con tu pedido?');
   timer.state=sent?'sent':'uncertain';if(sent)timer.sentAt=Date.now();save();
  }
 }
}
async function sendDraftNotice(s,jid,text,onSent){
 let timeout;
 try{const result=await Promise.race([s.sendMessage(jid,{text}),new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('Aviso no confirmado')),10000);})]);onSent?.(result);return true;}
 catch{console.warn('[POS solicitud] Aviso no confirmado');return false;}finally{clearTimeout(timeout);}
}
// PAICHIN_DELIVERY_MODE_V1
const deliveryMode=()=>business?.rates().mode??(db.deliveryMode==='auto'?'auto':'manual');
const routingConfigured=()=>!!(business?.rates().key??process.env.POS_GEOAPIFY_API_KEY?.trim());
function setDeliveryMode(mode){
 if(business){const rates=business.viewRates();business.updateRates({revision:rates.revision,mode});}
 else db.deliveryMode=mode;
 save();
}
let seen=new Set(db.seen);function remember(k){if(!k)return;seen.add(k);db.seen.push(k);if(db.seen.length>3000)seen.delete(db.seen.shift());save();}
// PAICHIN_PRIVATE_PANEL_V1
const adminTarget=s=>db.adminGroup||jidNorm(s.user?.id||s.user?.lid);
async function adminNotice(s,text){const j=adminTarget(s);if(j)try{return await s.sendMessage(j,{text});}catch(e){console.error('[POS aviso]',e.message);}}
const controls=()=>db.panelMessages??(db.panelMessages={});
async function control(s,chat,text,action){
  const sent=await s.sendMessage(chat,{text});const id=sent?.key?.id;
  if(!id)throw Error('WhatsApp no devolvió el ID del mensaje administrativo');
  const list=controls();if(['quote','proof'].includes(action.kind))for(const [k,v] of Object.entries(list))if(v.kind===action.kind&&v.order===action.order)delete list[k];list[id]={...action,chat,at:Date.now()};
  // Keep only recent menus; order actions remain available until their stage changes.
  for(const [k,v] of Object.entries(list))if(v.at<Date.now()-30*86400000)delete list[k];
  save();return id;
}
function quoteText(o){return `🟠 ${o.test?'[PRUEBA] ':''}DOMICILIO PENDIENTE #${o.id}\nCliente: ${o.recipientName||o.name||'Cliente'}${o.recipientPhone?' | '+o.recipientPhone:''}\nDirección: ${o.address}\n${o.coords?'Ubicación: https://www.google.com/maps?q='+o.coords.lat+','+o.coords.lng:'Sin GPS'}\nProductos: ${cop(total(o)-(o.deliveryFee||0))}\nResponde citando ESTE mensaje con el valor del domicilio (ej. 6000).`;}
async function quoteNotice(s,o){const j=adminTarget(s);if(!j)return;try{if(db.adminGroup)await control(s,j,quoteText(o),{kind:'quote',order:o.id,address:o.address});else await s.sendMessage(j,{text:quoteText(o)+`\nMientras vinculas el grupo: !posprecio ${o.id} VALOR`});}catch(e){console.error('[POS aviso]',e.message);const own=jidNorm(s.user?.id||s.user?.lid);if(own&&own!==j)await s.sendMessage(own,{text:`No se pudo avisar al grupo. Pedido #${o.id}. Usa !posprecio ${o.id} VALOR`});}}
async function proofNotice(s,o){const j=adminTarget(s);if(!j)return;const text=`💳 ${o.test?'[PRUEBA] ':''}TRANSFERENCIA #${o.id}\nCliente: ${o.recipientName||o.name}\nTotal: ${cop(total(o))}\nAbono a verificar: ${cop(split(o,total(o)).transferAmount)}\nComprueba el abono en el banco y el comprobante en el chat del cliente. Responde citando este mensaje: 1 Verificar, 2 Solicitar otro comprobante.`;if(db.adminGroup)await control(s,j,text,{kind:'proof',order:o.id});else await s.sendMessage(j,{text:text+`\n!pospago ${o.id}`});}
async function offer(s,o){if(o.engine==='runtime'&&o.rtQuoteChat){await getRuntimeBridge().staffQuote(s,o,o.deliveryFee);return;}   // el runtime es el único que habla con el cliente
if(draftStore.isDraft(o))return draftFlow.offer(s,o);o.stage='accept_total';o.offerAt=Date.now();trackDraft(o);save();const route=o.routeProvider==='geoapify'&&Number.isFinite(o.km)?`📍 Distancia por carretera: ${o.km.toFixed(2).replace('.',',')} km\nRuta: Geoapify (https://www.geoapify.com/) · © OpenStreetMap contributors (https://www.openstreetmap.org/copyright)\n\n`:'';await s.sendMessage(o.chat,{text:`${o.test?'[PRUEBA] ':''}*Resumen de tu pedido #${o.id}*\n\n${route}${summary(o)}\n\n${o.cancelRequested?'Habías solicitado cancelar. ¿Seguro que deseas cancelar? Responde sí o no.':'¿Confirmas tu pedido?\n1. Confirmar\n2. Modificar\n3. Cancelar'}`});}
async function verifyNew(s,o){if(o.stage!=='verify_transfer'||!o.proof)return false;if(o.payment==='mixed')split(o,total(o));o.verified=true;save();await finalizeOrder(s,o);return true;}
function queueOrders(test=false){return Object.values(db.orders).filter(o=>!!o.test===!!test&&o.stage==='confirmed'&&['pending','preparing'].includes(o.fulfillment||'preparing')&&(!hasTransfer(o)||o.verified)).sort((a,b)=>(a.confirmedAt||a.createdAt||0)-(b.confirmedAt||b.createdAt||0)||Number(a.id)-Number(b.id));}
function queueText(o){const i=queueOrders(o.test).findIndex(x=>x.id===o.id);return i<0?'':`\n${i===0?'No hay pedidos delante del tuyo.':`Hay ${i} pedido${i===1?'':'s'} delante del tuyo.`} Posición actual: ${i+1}.`;}
function status(o){if(o.stage==='confirmed'&&o.delivery==='pickup'&&o.source!=='pos'){if(o.fulfillment==='dispatched')return 'Listo para recoger';if(o.fulfillment==='delivered')return 'Recogido';}if(o.stage==='confirmed')return ({pending:'Pendiente',preparing:'En preparación',dispatched:'Despachado',delivered:'Entregado'})[o.fulfillment||'preparing']||'Confirmado';return ({choose_delivery:'Elegir tipo de entrega',collect_details:'Recopilar datos',editing_details:'Modificando datos',items:'Eligiendo productos',cart:'Revisando productos',recipient_name:'Esperando nombre',recipient_phone:'Esperando teléfono',delivery:'Elegir entrega',address:'Esperando dirección',location:'Esperando ubicación',quote:'Por cotizar',accept_total:'Esperando confirmación',payment:'Elegir pago',mixed_amount:'Monto de transferencia',cash:'Pago en efectivo',confirm:'Confirmación final',proof:'Comprobante pendiente',verify_transfer:'Verificar transferencia',cancelled:'Cancelado'})[o.stage]||o.stage;}
async function panel(s,j,id='owner'){const options=[['1','pending','Pedidos pendientes'],['2','preparing','Pedidos en preparación'],['3','dispatched','Pedidos despachados'],['4','sales','Ventas del día'],['5','settings','Configurar domicilios'],['6','reprint','Reimprimir factura'],['7','settings','Configuración del negocio'],['8','assign','Asignar domiciliario'],['9','mine','Mis entregas'],['10','staff','Personal y cargos']];await control(s,j,`*TARS POS | Administración*\nCargo: ${role(id)}\nDomicilios: ${deliveryMode()}\n\n${options.filter(x=>can(id,x[1])).map(x=>x[0]+'. '+x[2]).join('\n')}\n\nResponde citando este menú.`,{kind:'menu',actor:id});}
function actor(m,s){return m.key.fromMe?'owner':([m.key.participant,m.key.participantAlt].map(jidNorm).find(x=>allowed().includes(x))||'');}
// PAICHIN_ROLES_V2
function allowed(){return (db.adminStaff||[]).map(jidNorm);}
function role(id){return id==='owner'?'admin':(db.staffRoles||{})[id]||'sin asignar';}
function can(id,perm){const r=role(id);return r==='admin'||({cajero:['quote','proof','pending','preparing','dispatched','sales','reprint','assign','dispatch','deliver'],cocina:['preparing','dispatch'],domiciliario:['quote','preparing','dispatched','dispatch','deliver','mine']}[r]||[]).includes(perm);}
function visible(o,id){return role(id)!=='domiciliario'||(o.delivery==='delivery'&&o.courier===id);}
function courierList(){return allowed().filter(id=>role(id)==='domiciliario');}
function details(o){return `#${o.id} · ${status(o)}\nCliente: ${o.recipientName||o.name||'Cliente'}${o.recipientPhone?' | '+o.recipientPhone:''}\nDirección: ${o.address||'Recogida'}\n${o.coords?'Ubicación: https://www.google.com/maps?q='+o.coords.lat+','+o.coords.lng:''}\nTotal: ${cop(total(o))}\nPor recaudar: ${o.payment==='mixed'?cop(o.cashCollectedAt?0:split(o,total(o)).cashAmount):o.payment==='cash'&&o.fulfillment!=='delivered'?cop(Math.max(0,total(o)-(o.amountReceived||0))):'$0'}${o.cash?'\nEfectivo indicado: '+cop(o.cash):''}`;}

function adminReference(value){const id=String(value||'');return /^d-[a-f0-9-]{36}$/.test(id)?id:/^\d{1,12}$/.test(id)?id.padStart(4,'0'):'';}
function quoted(m){return msgContent(m).extendedTextMessage?.contextInfo?.stanzaId;}
async function orderList(s,j,kind,id){let rows=Object.values(db.orders).filter(o=>kind==='pending'?['quote','accept_total','payment','cash','confirm','proof','verify_transfer'].includes(o.stage):o.stage==='confirmed'&&(kind==='reprint'||(o.fulfillment||'preparing')===kind)).filter(o=>visible(o,id)).slice(-20).reverse();if(!rows.length){await s.sendMessage(j,{text:'No hay pedidos en esta sección.'});return;}await control(s,j,rows.map(o=>`#${o.id} ${o.test?'[PRUEBA] ':''}${status(o)} · ${cop(total(o))}`).join('\n')+'\n\nResponde citando este mensaje con el número de pedido (ej. 0005).',{kind:'orders',mode:kind,ids:rows.map(o=>o.id),actor:id});}
async function groupHandle(m,s,body){
 const j=m.key.remoteJid,t=norm(body),own=!!m.key.fromMe;
 if(j!==db.adminGroup&&!(own&&t==='!posgrupo'))return false;
 const stamp=Number(m.messageTimestamp);if(stamp&&Date.now()/1000-stamp>600)return true;
 const who=actor(m,s);if(!who)return true; // no customer or sticker processing in private group
 const mk=m.key.id?j+'|'+m.key.id:null;if(mk&&seen.has(mk))return true;
 const say=text=>s.sendMessage(j,{text});
 if(own&&t==='!posgrupo'){
  remember(mk);
  if(db.adminGroup&&db.adminGroup!==j){await say('Ya existe un grupo vinculado. Desvincúlalo desde el grupo anterior con !posgrupo quitar.');return true;}
  if(!db.adminGroup){db.adminGroup=j;db.adminStaff=[];save();}
  await say('Grupo administrativo vinculado. Solo la cuenta vinculada tiene acceso por defecto. Escribe !panel para abrir el menú.');return true;
 }
 if(own&&t==='!posgrupo quitar'){remember(mk);delete db.adminGroup;db.adminStaff=[];db.staffRoles={};db.panelMessages={};save();await say('Grupo desvinculado. Avisos al chat propio.');return true;}
 if(can(who,'staff')&&/^!posstaff (agregar|quitar)(?:\s|$)/.test(t)){remember(mk);const ids=msgContent(m).extendedTextMessage?.contextInfo?.mentionedJid||[];if(!ids.length){await say('Menciona al encargado en el mismo mensaje: !posstaff agregar @persona');return true;}const set=new Set(allowed());for(const id of ids.map(jidNorm).filter(x=>/@(?:s\.whatsapp\.net|lid)$/.test(x)))t.startsWith('!posstaff agregar')?set.add(id):set.delete(id);db.adminStaff=[...set];db.staffRoles??={};for(const id of ids.map(jidNorm))if(!set.has(id))delete db.staffRoles[id];save();await say('Permisos actualizados. Asigna un cargo con !posrol cargo @persona.');return true;}
 if(/^!posrol(?:\s|$)/.test(t)){remember(mk);if(!can(who,'staff')){await say('Sin permiso.');return true;}const r=t.split(/\s+/)[1];const ids=(msgContent(m).extendedTextMessage?.contextInfo?.mentionedJid||[]).map(jidNorm).filter(x=>/@(?:s\.whatsapp\.net|lid)$/.test(x));if(!['admin','cajero','cocina','domiciliario'].includes(r)||!ids.length){await say('Usa !posrol admin|cajero|cocina|domiciliario @persona');return true;}db.staffRoles??={};db.adminStaff=[...new Set([...allowed(),...ids])];for(const id of ids)db.staffRoles[id]=r;save();await say('Cargo asignado: '+r);return true;}
 if(/^!pos(?:humano|retomar)(?:\s|$)/.test(t)){remember(mk);if(!['admin','cajero'].includes(role(who))){await say('Sin permiso.');return true;}const id=(t.split(/\s+/)[1]||'').padStart(4,'0');const o=db.orders[id];if(!o||o.test){await say('Pedido no encontrado o es una prueba.');return true;}await changeHuman(s,o,t.startsWith('!poshumano'),who);await say('Atención '+(t.startsWith('!poshumano')?'humana':'automática')+' para #'+id);return true;}
 const args=t.split(/\s+/), quick=args[0];
 const perms={'!posreimprimir':'reprint','!posdomicilio':'settings','!posprecio':'quote','!pospago':'proof','!poscola':'preparing','!pospedidos':'pending','!pos':'settings'};
 if(Object.hasOwn(perms,quick)){
  remember(mk);if(!can(who,perms[quick])){await say('Sin permiso.');return true;}
  if(quick==='!poscola'){const rows=queueOrders();await say('Cola real: '+rows.length+' pedidos\n'+rows.map((o,i)=>visible(o,who)?`${i+1}. #${o.id} · ${status(o)}`:'').filter(Boolean).join('\n'));return true;}
  if(quick==='!pospedidos'){await orderList(s,j,'pending',who);return true;}
  if(quick==='!pos'){if(args.length>2||(args[1]&&!['on','off'].includes(args[1]))){await say('Uso: !pos on | off');return true;}if(args[1]){if(DYNAMIC&&args[1]==='on'&&!activeCount()){await say('Añade productos primero.');return true;}db.enabled=args[1]==='on';save();}await say('POS comercial: '+(db.enabled?'ACTIVO':'INACTIVO'));return true;}
  if(quick==='!posdomicilio'){const mode=args[1];if(args.length>2||(mode&&!['auto','manual','estado'].includes(mode))){await say('Uso: !posdomicilio auto | manual | estado');return true;}if(mode==='auto'&&!routingConfigured()){await say('Falta la clave Geoapify.');return true;}if(mode==='auto'||mode==='manual'){setDeliveryMode(mode);}await say('Domicilios: '+deliveryMode());return true;}
  const id=adminReference(args[1]);const q=draftStore.get(id);if(!q){await say('Pedido no encontrado.');return true;}
  if(quick==='!posreimprimir'){if(args.length!==2||q.stage!=='confirmed'){await say('Usa !posreimprimir ID de un pedido confirmado.');return true;}await control(s,j,`Reimprimir ${q.test?'[PRUEBA] ':''}#${id}?\n1. Confirmar copia\n2. Cancelar`,{kind:'reprint',order:id,actor:who});return true;}
  if(quick==='!posprecio'){const fee=money(args.slice(2).join(' '));if(q.stage!=='quote'||fee===null){await say('Uso: !posprecio ID VALOR (cotización pendiente)');return true;}q.deliveryFee=fee;q.routeProvider=null;q.deliverySurcharge=0;q.deliveryPricingMode='manual';await offer(s,q);await say('Cotización enviada: '+cop(fee));return true;}
  if(quick==='!pospago'){if(args.length!==2||q.stage!=='verify_transfer'||!q.proof){await say('No hay comprobante pendiente de verificación.');return true;}await control(s,j,`Verifica el ingreso en el banco para #${id}.\n1. Aprobar pago\n2. Solicitar otro comprobante`,{kind:'proof',order:id,actor:who});return true;}
 }
 if(t==='!panel'){remember(mk);await panel(s,j,who);return true;}
 const c=controls()[quoted(m)];if(!c||c.chat!==j)return true;
 // Never act on free-standing prices or numbers. Use the stored ID, not quoted text.
 remember(mk);const o=c.order?draftStore.get(c.order):null;
 if(c.kind==='human'){const h=o&&humanChats()[o.chat];if(!humanRole(who)){await say('Sin permiso.');return true;}if(!h||h.token!==c.token){await say('Esta atención ya terminó.');return true;}if(h.by==='customer'){if(!['si','sí'].includes(t)){await say('Cita con Sí para aceptar.');return true;}h.by=who;h.at=Date.now();save();await control(s,j,`${o.test?'[PRUEBA] ':''}Atención #${o.id} asignada a ${who==='owner'?'cuenta principal':who.split('@')[0]}. Cita este mensaje para responder o escribe Finalizar.`,{kind:'human',order:o.id,token:h.token});await s.sendMessage(o.chat,{text:(o.test?'[PRUEBA] ':'')+'Un encargado ya está disponible para atenderte.'});return true;}if(h.by!==who){await say('Otro encargado está atendiendo este chat.');return true;}if(t==='finalizar'){await finishHuman(s,o.chat,'finalización manual');return true;}if(!body.trim()||t.startsWith('!')){await say('Envía una respuesta de texto.');return true;}await s.sendMessage(o.chat,{text:(o.test?'[PRUEBA · ENCARGADO] ':'')+body});humanReplied(h);h.at=Date.now();save();await say((o.test?'[PRUEBA] ':'')+'Respuesta enviada.');return true;}
 const menuPerm={'1' :'pending','2':'preparing','3':'dispatched','4':'sales','5':'settings','6':'reprint','7':'settings','8':'assign','9':'mine','10':'staff'};
 const perm=c.kind==='menu'?menuPerm[t]:c.kind==='orders'?({pending:'pending',preparing:'preparing',dispatched:'dispatched',reprint:'reprint'})[c.mode]:c.kind==='fulfill'?(c.from==='preparing'?'dispatch':'deliver'):({quote:'quote',proof:'proof',mode:'settings',business:'settings',reprint:'reprint',assignOrder:'assign',assignCourier:'assign',mine:'mine'})[c.kind];
 if(!perm||!can(who,perm)||(c.actor&&c.actor!==who)||(o&&c.kind!=='quote'&&!visible(o,who))){await say('Acción no autorizada. Abre tu propio panel.');return true;}
 if(c.kind==='assignOrder'){const id=/^\d{1,12}$/.test(t)?t.padStart(4,'0'):'';const q=db.orders[id];if(!q||!c.ids.includes(id)||q.stage!=='confirmed'||q.delivery!=='delivery'||q.fulfillment==='delivered'){await say('Pedido no disponible.');return true;}const ids=courierList();if(!ids.length){await say('No hay domiciliarios autorizados.');return true;}await control(s,j,ids.map((x,i)=>`${i+1}. ${x.split('@')[0]}`).join('\n')+'\nResponde citando con el número.',{kind:'assignCourier',order:id,ids,actor:who});return true;}
 if(c.kind==='assignCourier'){const id=c.ids[Number(t)-1];if(!/^\d+$/.test(t)||!id||!courierList().includes(id)||!o||o.stage!=='confirmed'||o.delivery!=='delivery'||o.fulfillment==='delivered'){await say('Asignación inválida.');return true;}o.courier=id;o.assignedAt=Date.now();o.assignedBy=who;save();await say('Domiciliario asignado al pedido #'+o.id);return true;}
 if(c.kind==='mine'){await say('Abre !panel y selecciona Mis entregas.');return true;}
 if(c.kind==='quote'){
  if(!o||o.stage!=='quote'||(draftStore.isDraft(o)&&c.address!==o.address)){await say('Esta cotización cambió; usa la solicitud más reciente.');return true;}
  const fee=money(t);if(fee===null){await say('Responde al aviso original con un valor válido, por ejemplo 6000.');return true;}
  o.deliveryFee=fee;o.routeProvider=null;o.deliverySurcharge=0;o.deliveryPricingMode='manual';await offer(s,o);await say(`✅ Domicilio #${o.id}: ${cop(fee)}. Esperando confirmación del cliente.`);return true;
 }
 if(c.kind==='proof'){
  if(!o||o.stage!=='verify_transfer'){await say('Esta transferencia ya no está pendiente.');return true;}
  if(t==='1'){await verifyNew(s,o);await say('Pago verificado.');}
  else if(t==='2'){delete o.proof;o.stage='proof';save();if(o.engine!=='runtime')await s.sendMessage(o.chat,{text:'No hemos podido verificar el pago. Por favor envía nuevamente el comprobante.'});await say('Se solicitó un nuevo comprobante.');}else await say('Responde al aviso original con 1 o 2.');return true;
 }
 if(c.kind==='menu'){
  if(t==='1')await orderList(s,j,'pending',who);else if(t==='2')await orderList(s,j,'preparing',who);else if(t==='3')await orderList(s,j,'dispatched',who);else if(t==='6')await orderList(s,j,'reprint',who);
  else if(t==='8'){const rows=Object.values(db.orders).filter(o=>o.stage==='confirmed'&&o.delivery==='delivery'&&o.fulfillment!=='delivered').slice(-20).reverse();if(!rows.length){await say('No hay domicilios para asignar.');return true;}await control(s,j,rows.map(o=>`#${o.id} ${status(o)} · ${o.courier?'Asignado':'Sin asignar'}`).join('\n')+'\nCita y responde con el pedido.',{kind:'assignOrder',ids:rows.map(o=>o.id),actor:who});}
  else if(t==='9'){const rows=Object.values(db.orders).filter(o=>o.stage==='confirmed'&&o.delivery==='delivery'&&o.courier===who&&o.fulfillment!=='delivered');await say(rows.length?rows.map(details).join('\n\n'):'No tienes entregas asignadas.');}
  else if(t==='10'){await say(allowed().map(x=>x.split('@')[0]+' · '+role(x)).join('\n')||'No hay personal registrado.');}
  else if(t==='4'){const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota'});const today=fmt.format(Date.now());const orders=Object.values(db.orders).filter(o=>!o.test&&o.stage==='confirmed'&&o.confirmedAt&&fmt.format(o.confirmedAt)===today&&(!hasTransfer(o)||o.verified));await say(`Ventas registradas hoy (incluye efectivo por cobrar): ${orders.length}\nTotal: ${cop(orders.reduce((n,o)=>n+total(o),0))}`);}
  else if(t==='5')await control(s,j,`Domicilios: ${deliveryMode()}\n1. Manual\n2. Automático (Geoapify)\nResponde citando este mensaje.`,{kind:'mode'});
  else if(t==='7')await control(s,j,`${profile().name} · ${profile().address}\nWhatsApp: ${profile().whatsapp||'No configurado'}\nAtención: ${db.enabled?'activa':'inactiva'}\n1. Activar atención\n2. Desactivar atención\nResponde citando este mensaje.`,{kind:'business'});else await say('Opción no válida. Cita el menú y responde del 1 al 7.');return true;
 }
 if(c.kind==='mode'){if(!['1','2'].includes(t)){await say('Elige 1 o 2.');return true;}if(t==='2'&&!routingConfigured()){await say('Falta la clave de Geoapify.');return true;}setDeliveryMode(t==='2'?'auto':'manual');await say('Domicilios: '+deliveryMode());return true;}
 if(c.kind==='business'){if(!['1','2'].includes(t)){await say('Elige 1 o 2.');return true;}if(DYNAMIC&&t==='1'&&!activeCount()){await say('Añade productos primero.');return true;}db.enabled=t==='1';save();await say('Atención: '+(db.enabled?'activa':'inactiva'));return true;}
 if(c.kind==='orders'){
  const id=/^\d{1,12}$/.test(t)?t.padStart(4,'0'):'';const order=db.orders[id];if(!order||!c.ids.includes(id)||!visible(order,who)){await say('Pedido no incluido en esta lista.');return true;}
  if(c.mode==='pending'){if(order.stage==='quote')await quoteNotice(s,order);else if(order.stage==='verify_transfer')await proofNotice(s,order);else await say(`#${id}: ${status(order)}`);}
  else if(c.mode==='reprint'){if(order.stage!=='confirmed'){await say('Pedido no confirmado.');return true;}await control(s,j,`Reimprimir #${id}?\n1. Confirmar copia\n2. Cancelar`,{kind:'reprint',order:id});}
  else if(order.stage==='confirmed'&&(order.fulfillment||'preparing')===c.mode){await control(s,j,`Pedido #${id}: ${status(order)}\n1. Marcar ${c.mode==='preparing'?'despachado':'entregado'}\n2. Volver`,{kind:'fulfill',order:id,from:c.mode,actor:who});}else await say('El estado del pedido cambió.');return true;
 }
 if(c.kind==='reprint'){if(t==='1'&&printerMode()==='off'){await say('Activa impresión manual o automática primero');return true;}if(t==='1'&&o?.stage==='confirmed'){if(DYNAMIC&&(o.test||o.printStatus==='sending'||Date.now()-(o.lastReprintAt||0)<5000)){await say('Impresión de prueba o reciente; revisa antes de repetir.');return true;}o.lastReprintAt=Date.now();o.printStatus='sending';recordPrint(o,'sending','copy');save();try{await print(renderReceipt(o,true,false,profile()),{kind:'copy',id:String(o.id)});o.printStatus='sent';recordPrint(o,'sent','copy');save();await say('Copia enviada.');delete controls()[quoted(m)];save();}catch(e){o.printStatus='uncertain';recordPrint(o,'uncertain','copy');save();await say('Impresión no confirmada. Revisa antes de intentar otra copia.');}}else if(t==='2'){delete controls()[quoted(m)];save();await say('Cancelado.');}else await say('Elige 1 o 2.');return true;}
 if(c.kind==='fulfill'){if(t==='1'&&o?.stage==='confirmed'&&(o.fulfillment||'preparing')===c.from){smart.transition(o,{expected:c.from,value:c.from==='preparing'?'dispatched':'delivered',actor:who,test:!!o.test});await say(`#${o.id}: ${status(o)}`);}else if(t==='2')await panel(s,j,who);else await say('Opción inválida o estado cambiado.');return true;}
 return true;
}
async function finalizeOrder(s,o){
 if(o.stage==='confirmed')return;
 if(o.payment==='mixed'){split(o,total(o));if(!o.verified)throw Error('Verifica la transferencia antes de confirmar');}
 if(draftStore.isDraft(o)){
  if(!o.customerAcceptedAt||!o.items.length||(hasTransfer(o)&&!o.verified)||
     (o.delivery==='delivery'&&!o.deliveryPricingMode))throw Error('La solicitud requiere confirmación y pago válido');
  draftStore.promote(o);
 }
 o.stage='confirmed';o.fulfillment='preparing';o.confirmedAt=Date.now();o.printStatus=autoPrint()?'sending':skipped();if(db.active[o.chat]===o.id)delete db.active[o.chat];save();await printOrder(o);let msg=`✅ Pedido #${o.id} registrado.\n${summary(o)}\n${o.payment==='mixed'?'Transferencia verificada: '+cop(o.transferAmount)+' · Efectivo al recibir: '+cop(total(o)-o.transferAmount):o.payment==='transfer'?(o.verified?'Pago por transferencia verificado.':'Comprobante recibido. Pago pendiente de verificación.'):'Pago en efectivo al recibir o recoger.'}`;msg+=queueText(o);if(o.joinedWith&&TARS_BRAIN())msg+='\nEl domicilio no se cobra mientras salga junto con el pedido #'+o.joinedWith+'; si sale por separado se cobra '+cop(o.chargeFee||0)+'.';if(o.test)msg='[PRUEBA] '+msg;if(o.engine!=='runtime')await s.sendMessage(o.chat,{text:msg});await adminNotice(s,`🟢 ${o.test?'[PRUEBA] ':''}Pedido #${o.id} registrado. ${printLabel(o)}`);if(o.printStatus==='uncertain')await adminNotice(s,`⚠️ Pedido #${o.id}: impresión no confirmada. Revisa antes de usar !posreimprimir ${o.id}.`);if(o.payment==='transfer'&&!o.test&&!o.verified)await adminNotice(s,`Pedido #${o.id}: revisa la transferencia en el banco y luego usa !pospago ${o.id}. El comprobante está en el chat del cliente.`);}
const humanChats=()=>db.humanChats??(db.humanChats={});
const HUMAN_MS=600000;
const HUMAN_REMINDER_MS=60000,HUMAN_OWNER_MS=180000,HUMAN_APOLOGY_MS=300000;
const awaitingHuman=h=>h.escalationVersion===1&&h.customerRequested===true&&!h.firstHumanReplyAt;
function humanReplied(h){h.firstHumanReplyAt??=Date.now();delete h.reminderAt;}
const archiveKey=(chat,test)=>(test?'test:':'real:')+chat;
function inboxLog(h,direction,text,id,point){h.messages??=[];if(id&&h.messages.some(m=>m.id===id))return;const coords=coordinates(point?.degreesLatitude,point?.degreesLongitude)?{lat:point.degreesLatitude,lng:point.degreesLongitude}:null;h.messages.push({id:id||humanToken(),direction,text:coords?'Ubicación compartida':String(text).slice(0,4000),...(coords?{coords}:{}),at:Date.now()});if(h.messages.length>200)h.messages.splice(0,h.messages.length-200);}
const ASSISTED_CHANGE_MS=15*60*1000;
const locationChangePending=o=>['address','waiting','received','quoted','accepted','extra_proof','extra_review','refund'].includes(o?.locationChange?.state);
const canChangeLocation=o=>!orderChange.captureActive(o)&&!!o&&!o.test&&o.engine!=='runtime'&&o.source!=='pos'&&o.stage==='confirmed'&&o.delivery==='delivery'&&['pending','preparing'].includes(o.fulfillment||'preparing')&&(o.payment==='cash'&&!o.cashCollectedAt||o.payment==='transfer'&&o.verified)&&!liveChange(o);
const locationChangeIntent=p=>/^(?:(?:quiero|quisiera|necesito|puedo|podria|me gustaria) )?(?:cambiar|cambia|modificar|modifica|actualizar|actualiza|corregir|corrige|enviar otra|mandar otra) (?:el |la |mi |otra )?(?:ubicacion|direccion|domicilio|lugar de entrega|gps)(?: (?:de mi pedido|del pedido|por favor|gracias))?$/.test(p);
function locationChangeView(o){const p=o.locationChange;return p?{state:p.state,address:p.address||'',coords:p.coords||null,fee:o.deliveryFee||0,newFee:p.newFee??null,delta:p.newFee==null?null:p.newFee-(o.deliveryFee||0),newTotal:p.newFee==null?null:total(o)-(o.deliveryFee||0)+p.newFee,code:p.code||'',proofReceived:!!p.proof,suggestedFee:p.suggestedFee??null}:null;}
async function locationMessage(s,chat,h,message){const sent=await sendDraftNotice(s,chat,message);if(sent){inboxLog(h,'out',message);save();}return sent;}
async function locationChangeAction(s,a,actor,chat,h,o){
 if(!canChangeLocation(o)||a.revision!==(o.stateRevision||0))throw Error('Pedido cambió o ya salió a reparto');
 if(h.order!==o.id)throw Error('Selecciona la atención del pedido correcto');
 if(a.action==='requestLocationChange'){
  if(locationChangePending(o)&&o.locationChange.state!=='address')throw Error('Ya se solicitó un cambio; revisa la solicitud');
  const address=typeof a.address==='string'?a.address.trim():'';
  if(address.length<5||address.length>240)throw Error('Escribe la dirección completa de entrega');
  o.locationChange={state:'waiting',address,token:h.token,at:Date.now(),actor:'app:'+actor};
  o.stateRevision=(o.stateRevision||0)+1;save();
  const sent=await locationMessage(s,chat,h,'📍 Comparte la ubicación fija de la nueva dirección: '+address+'. Usa Adjuntar → Ubicación. El pedido #'+o.id+' aún no ha cambiado.');
  return sent?'Nueva ubicación solicitada':'Solicitud guardada · envío incierto; revisa WhatsApp';
 }
 const p=o.locationChange;
 if(!locationChangePending(o)||p.token!==h.token)throw Error('No hay cambio de ubicación pendiente');
 if(a.action==='discardLocationChange'){
  if(!['address','waiting','received','quoted'].includes(p.state))throw Error('Ya hubo aceptación o posible movimiento de dinero; resuelve la diferencia antes de cerrar');
  p.state='cancelled';o.stateRevision++;save();await locationMessage(s,chat,h,'Conservamos la dirección original de tu pedido #'+o.id+'.');return 'Cambio descartado';
 }
 if(a.action==='quoteLocationChange'){
  if(p.state!=='received'||!p.coords||!Number.isSafeInteger(a.fee)||a.fee<0||a.fee>99999999||a.deliveryConfirmed!==true)throw Error('Confirma cobertura y tarifa nueva');
  p.newFee=a.fee;p.code=require('node:crypto').randomBytes(4).toString('hex').toUpperCase();p.state='quoted';o.stateRevision++;save();
  const delta=p.newFee-(o.deliveryFee||0),newTotal=total(o)+delta;
  const difference=o.payment==='transfer'?(delta>0?'Abono adicional: '+cop(delta):delta<0?'Devolución manual: '+cop(-delta):'No hay diferencia por pagar'):'Nuevo valor a pagar en efectivo: '+cop(newTotal);
  const sent=await locationMessage(s,chat,h,'📋 Cambio de domicilio #'+o.id+'\nDirección: '+p.address+'\nDomicilio anterior: '+cop(o.deliveryFee||0)+'\nNuevo domicilio: '+cop(p.newFee)+'\nTotal anterior: '+cop(total(o))+'\nNuevo total: '+cop(newTotal)+'\n'+difference+'\nResponde CONFIRMO DOMICILIO '+p.code+' o RECHAZO DOMICILIO '+p.code+'.');
  return sent?'Cotización enviada para aprobación':'Cotización guardada · envío incierto; revisa WhatsApp';
 }
 if(a.action==='rejectLocationProof'){
  if(p.state!=='extra_review')throw Error('No hay comprobante adicional pendiente');
  (p.rejectedProofs??=[]).push(p.proof);delete p.proof;p.state='extra_proof';o.stateRevision++;save();
  await locationMessage(s,chat,h,'No pudimos verificar el abono adicional. Envía otro comprobante.');return 'Nuevo comprobante solicitado';
 }
 if(a.action!=='applyLocationChange'||!p.coords||!Number.isSafeInteger(p.newFee)||a.deliveryConfirmed!==true)throw Error('Requiere aceptación del cliente y revisión de cobertura');
 const delta=p.newFee-(o.deliveryFee||0);
 if(o.payment==='transfer'&&delta>0){if(p.state!=='extra_review'||!p.proof||a.bankVerified!==true)throw Error('Verifica el abono adicional en el banco');}
 else if(o.payment==='transfer'&&delta<0){if(p.state!=='refund'||a.refundConfirmed!==true)throw Error('Registra la devolución real de la diferencia');}
 else if(p.state!=='accepted')throw Error('El cliente aún no ha aprobado el nuevo total');
 const reference=typeof a.reference==='string'?a.reference.trim():'';
 if(o.payment==='transfer'&&delta!==0&&(reference.length<3||reference.length>120))throw Error('Registra una referencia de la operación bancaria');
 const old={address:o.address,coords:o.coords||null,fee:o.deliveryFee||0,total:total(o)};
 o.address=p.address;o.coords={...p.coords};o.deliveryFee=p.newFee;
 for(const k of ['km','routeProvider','deliverySurcharge','quoteAddress','autoQuoteOffered'])delete o[k];
 if(o.payment==='cash'&&delta!==0)delete o.cash;
 o.deliveryPricingMode='manual';o.stateRevision++;
 (o.locationHistory??=[]).push({at:Date.now(),actor:'app:'+actor,old,new:{address:o.address,coords:o.coords,fee:o.deliveryFee,total:total(o)},delta,reference,payment:o.payment,proof:p.proof||null,revision:o.stateRevision});
 p.state='applied';p.appliedAt=Date.now();save();
 await printOrder(o,true);
 await locationMessage(s,chat,h,'✅ Actualizamos el domicilio del pedido #'+o.id+'.\nNueva dirección: '+o.address+'\nNuevo total: '+cop(total(o))+(o.payment==='cash'?'\nPaga este total al recibir.':'\nDiferencia conciliada por el encargado.'));
 await adminNotice(s,'Pedido #'+o.id+': domicilio y total actualizados. Revisa el comprobante corregido y avisa al domiciliario asignado.');
 return 'Domicilio y total actualizados'+(' · '+printLabel(o));
}
async function captureLocationChange(s,chat,m,body,matches,h){
 if(!h)return false;
 const o=matches.find(x=>locationChangePending(x)&&x.locationChange.token===h.token&&h.order===x.id);
 if(!o||!canChangeLocation(o))return false;
 const p=o.locationChange,content=msgContent(m),loc=content.locationMessage;
 const record=()=>{o.stateRevision=(o.stateRevision||0)+1;h.at=Date.now();inboxLog(h,'in',body||'[Archivo multimedia]',m.key.id,msgContent(m).locationMessage);save();};
 if(p.state==='address'){
  const address=body.trim().replace(/^(?:nueva )?direcci[oó]n\s*:\s*/i,'');
  if(!/[\p{L}]/u.test(address)||address.length<5||address.length>240||!/\b(?:mz|mza|manzana|cs|casa|cl|calle|cra|kr|carrera|av|avenida|barrio|sector|vereda|edificio|conjunto|apto|apartamento|torre|bloque|etapa|lote|transversal|diagonal)\b/i.test(address)||/[?¿]/.test(address)){return false;}
  p.address=address;p.state='waiting';record();await locationMessage(s,chat,h,'📍 Ahora envía la ubicación fija de esa dirección desde WhatsApp.');return true;
 }
 if(p.state==='waiting'&&loc){
  const lat=loc.degreesLatitude,lng=loc.degreesLongitude;
  if(!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180){await locationMessage(s,chat,h,'Ubicación inválida. Envía una ubicación fija.');return true;}
  p.coords={lat,lng};p.state='received';record();
  if(deliveryMode()==='auto'){try{const q=await quoteDelivery(p.coords,Date.now());if(q&&Number.isSafeInteger(q.fee)&&q.fee>=0&&q.fee<=99999999){p.suggestedFee=q.fee;save();}}catch{console.warn('[POS rutas] Cotización de cambio no disponible');}}
  await locationMessage(s,chat,h,'Recibimos la nueva ubicación. Estamos revisando la tarifa del domicilio.');await adminNotice(s,'Pedido #'+o.id+': cotiza la nueva ubicación en Inbox antes de despachar.');return true;
 }
 const decision=phrase(body).match(/^(confirmo|rechazo) domicilio ([a-f0-9]{8})$/);
 if(p.state==='quoted'&&decision&&decision[2].toUpperCase()===p.code&&!/[?¿]/.test(body)){
  if(decision[1]==='rechazo'){p.state='cancelled';record();await locationMessage(s,chat,h,'Conservamos el domicilio original.');return true;}
  const delta=p.newFee-(o.deliveryFee||0);
  p.state=o.payment==='transfer'?(delta>0?'extra_proof':delta<0?'refund':'accepted'):'accepted';record();
  await locationMessage(s,chat,h,p.state==='extra_proof'?'Transfiere únicamente '+cop(delta)+' de diferencia.\n'+transferInfo()+'\nEnvía la foto o PDF del comprobante adicional.':p.state==='refund'?'El encargado deberá devolver '+cop(-delta)+' antes de aplicar el cambio.':'Gracias. El encargado confirmará el cambio antes del despacho.');
  await adminNotice(s,'Pedido #'+o.id+': el cliente aceptó la nueva tarifa. Revisa la diferencia en Inbox.');return true;
 }
 if(p.state==='extra_proof'&&(content.imageMessage||content.documentMessage?.mimetype==='application/pdf')){
  p.proof={id:m.key.id,receivedAt:Date.now()};p.state='extra_review';record();
  await locationMessage(s,chat,h,'Comprobante adicional recibido. Verificaremos el ingreso en el banco antes de modificar tu pedido.');await adminNotice(s,'Pedido #'+o.id+': verifica el abono adicional en el banco y revisa el comprobante en WhatsApp.');return true;
 }
 return false;
}
const validRequestId=x=>typeof x==='string'&&/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x);
const assistedItems=(items,previous=[])=>{
 if(!Array.isArray(items)||!items.length||items.length>PRODUCTS.length||items.some(x=>!Number.isInteger(x.i)||(!activeProduct(x.i)&&!previous.some(item=>item.i===x.i&&item.q===x.q))||!Number.isInteger(x.q)||x.q<1||x.q>30)||new Set(items.map(x=>x.i)).size!==items.length)throw Error('Productos inválidos');
 return items.map(x=>({i:x.i,q:x.q})).sort((a,b)=>a.i-b.i);
};
function assistedDrafts(chat,h){
 return draftStore.all().filter(o=>sameCustomer(o,chat,h.chatAlias)&&o.stage!=='confirmed'&&o.stage!=='cancelled'&&db.active[o.chat]===o.id);
}
const editableDraft=o=>!!o&&cancellableDraft(o)&&!o.assistedOffer?.state?.match(/^(pending|uncertain)$/);
const editableConfirmed=o=>!!o&&!o.test&&o.stage==='confirmed'&&['pending','preparing'].includes(o.fulfillment||'preparing')&&
 (DYNAMIC?(o.payment==='cash'||o.payment==='transfer'&&o.verified):(o.payment==='cash'&&!o.verified&&!o.proof&&!o.cashCollectedAt))&&
 !o.posPhoto&&o.source!=='pos'&&(DYNAMIC||o.printStatus!=='sending')&&(DYNAMIC||o.printStatus!=='uncertain'||!autoPrint());
function changeView(o){
 const p=o?.assistedChange;if(!p)return null;
 const state=!orderChange.reconciliationPending(p)&&['pending','accepted','sending','uncertain'].includes(p.state)&&Date.now()>=p.expiresAt?'expired':p.state;
 return {state,code:p.code,items:p.items.map(i=>({name:PRODUCTS[i.i].name,qty:i.q,price:PRODUCTS[i.i].price,...(DYNAMIC?{index:i.i}:{})})),total:total({...o,...p.next,items:p.items}),expiresAt:p.expiresAt,...(p.next?{delivery:p.next.delivery,address:p.next.address,fee:p.next.deliveryFee,name:p.next.recipientName,phone:p.next.recipientPhone,payment:p.next.payment,proofReceived:!!p.proof,settlement:p.settlement||null}:{})};
}
function liveChange(o){return ['sending','pending','accepted','uncertain'].includes(changeView(o)?.state);}
async function captureDeliveryAction(s,a,actor,chat,h,o){
 if(!DYNAMIC||!o||!editableConfirmed(o)||liveChange(o)||locationChangePending(o)||h.order!==o.id||a.revision!==(o.stateRevision||0))throw Error('Actualiza el pedido y revisa los cambios pendientes');
 if(a.action==='requestDeliveryCapture'){
  if(profile().delivery===false)throw Error('El negocio no ofrece domicilio');
  if(orderChange.captureActive(o))return 'Ya hay una solicitud de ubicación. Revisa su estado o descártala antes de solicitar otra.';
  const now=Date.now();
  o.deliveryCapture={id:require('node:crypto').randomUUID(),token:h.token,revision:o.stateRevision||0,state:'waiting_location',updated:now,expiresAt:now+30*60*1000,quoteState:'waiting'};
  h.at=now;humanReplied(h);save();
  const sent=await locationMessage(s,chat,h,'📍 Para revisar el cambio del pedido #'+o.id+', comparte tu ubicación actual del lugar de entrega: Adjuntar → Ubicación → Enviar mi ubicación actual (ubicación fija). Si no puedes enviarla, escribe «sin ubicación». Tu pedido original sigue igual.');
  return sent?'Ubicación solicitada. Esperando al cliente.':'Solicitud guardada; envío no confirmado. Revisa WhatsApp.';
 }
 if(!orderChange.captureActive(o)||o.deliveryCapture.token!==h.token||o.deliveryCapture.id!==a.captureId)throw Error('Solicitud de ubicación no disponible');
 o.deliveryCapture.state='cancelled';o.deliveryCapture.updated=Date.now();save();
 await locationMessage(s,chat,h,'Entendido, no cambiaremos los datos de entrega del pedido #'+o.id+'. Tu pedido original sigue igual.');
 return 'Solicitud de ubicación descartada';
}
async function captureDeliveryIncoming(s,chat,m,body,matches,h){
 if(!DYNAMIC||!h)return false;
 const o=matches.find(o=>orderChange.captureActive(o)&&o.deliveryCapture.token===h.token&&h.order===o.id);
 if(!o||!editableConfirmed(o)||liveChange(o))return false;
 const p=o.deliveryCapture;
 if(p.revision!==(o.stateRevision||0))return false;
 const content=msgContent(m);
 const record=()=>{p.updated=Date.now();h.at=Date.now();inboxLog(h,'in',body||'[Ubicación compartida]',m.key.id,msgContent(m).locationMessage);save();};
 if(cancelsEdit(body)||/^(?:cancelar (?:la )?(?:solicitud|ubicacion)|no cambiar (?:la )?direccion)$/.test(phrase(body))){
  p.state='cancelled';record();await locationMessage(s,chat,h,'Entendido, no realizamos cambios. Tu pedido original sigue igual.');return true;
 }
 if(p.state==='waiting_location'){
  const loc=content.locationMessage; // A fixed snapshot of the current location, not continuous live tracking.
  if(content.liveLocationMessage&&!loc){await locationMessage(s,chat,h,'Por privacidad necesitamos solo un punto fijo del lugar de entrega. Elige Enviar mi ubicación actual, no ubicación en tiempo real.');return true;}
  if(!loc&&!/^(?:sin ubicacion|no puedo enviar (?:la )?ubicacion)$/.test(phrase(body)))return false;
  if(loc){
   const lat=loc.degreesLatitude,lng=loc.degreesLongitude;
   if(!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180){await locationMessage(s,chat,h,'Ubicación inválida. Envía una ubicación fija.');return true;}
   p.coords={lat,lng};
  }else p.coords=null;
  p.state='waiting_address';record();
  await locationMessage(s,chat,h,'Gracias. Escribe los datos del lugar de entrega en este formato:\nDirección: ...\nBarrio: ...\nPuedes enviar ambas líneas juntas o por separado. El pedido aún no ha cambiado.');
  return true;
 }
 if(p.state==='waiting_address'){
  if(!orderChange.captureText(p,body)){
   if(/^(?:direccion|barrio)\b/.test(phrase(body))) {await locationMessage(s,chat,h,'Escribe Dirección: seguida de la dirección completa y Barrio: seguido del nombre.');return true;}
   return false;
  }
  record();
  if(!p.address||!p.neighborhood){await locationMessage(s,chat,h,p.address?'Falta el barrio. Escribe Barrio: ...':'Falta la dirección. Escribe Dirección: ...');return true;}
  p.state='ready';p.quoteState=deliveryMode()==='auto'&&p.coords?'calculating':'manual';record();
  if(p.quoteState==='calculating'){
   let q;try{q=await quoteDelivery(p.coords,Date.now());}catch{}
   if(q&&Number.isSafeInteger(q.fee)&&q.fee>=0&&q.fee<=99999999&&Number.isFinite(q.km)&&q.km>=0){p.suggestedFee=q.fee;p.km=q.km;p.quoteState='automatic';}
   else p.quoteState='unavailable';
   p.updated=Date.now();save();
  }
  await locationMessage(s,chat,h,'Recibimos la dirección y barrio. El encargado revisará el domicilio y enviará la propuesta con el nuevo total.');
  return true;
 }
 return false;
}
async function assistedAction(s,a,test,actor,chat,h){
 if(test)throw Error('La toma asistida requiere una conversación REAL; no se envían mensajes en TEST');
 if(!s||!individualJid(chat)||[s.user?.id,s.user?.lid].map(individualJid).includes(individualJid(chat)))throw Error('WhatsApp no disponible');
 if(h.by!=='app:'+actor)throw Error('Acepta la atención primero');
 if(!service().open)throw Error('Negocio fuera de servicio');
 const drafts=assistedDrafts(chat,h),confirmed=smart.activeOrders(chat,false,h.chatAlias);
 if(a.action==='takeOrder'){
  if(!validRequestId(a.requestId))throw Error('Identificador inválido');
  if(drafts.length>1||confirmed.length>1)throw Error('Hay varios pedidos; revisa el pedido exacto antes de continuar');
  let o=drafts[0];
  if(o&&(!editableDraft(o)||a.orderId!==o.id||a.expected!==o.stage||a.revision!==(o.stateRevision||0)))throw Error('Solicitud cambió, tiene pago pendiente o requiere revisión; actualiza Inbox');
  if(!o&&a.orderId)throw Error('La solicitud ya no está disponible');
  if(confirmed.length&&a.additional!==true)throw Error('Confirma que es una compra adicional separada');
  if(confirmed.some(o=>liveChange(o)||locationChangePending(o)||orderChange.captureActive(o)))throw Error('Resuelve el cambio pendiente antes de tomar otro pedido');
  const items=assistedItems(a.items);
  const name=typeof a.name==='string'?a.name.trim().replace(/\s+/g,' '):'';
  const phone=typeof a.phone==='string'?a.phone.replace(/[\s()+-]/g,'').replace(/^57(?=\d{10}$)/,''):'';
  const address=typeof a.address==='string'?a.address.trim():'';
  if(name.length<2||name.length>80||!/^\p{L}[\p{L} .’'-]*$/u.test(name)||!/^\d{10}$/.test(phone))throw Error('Nombre o teléfono colombiano inválido');
  if(!['pickup','delivery'].includes(a.delivery)||profile()[a.delivery]===false||!['cash','transfer'].includes(a.payment))throw Error('Entrega o pago inválido');
  if(a.delivery==='delivery'&&(address.length<5||address.length>240))throw Error('Dirección inválida');
  if(RUNTIME_ON()&&!test){
   // Tomar pedido a mano: el runtime recibe los datos del encargado y él mismo continúa con el cliente (resumen, ubicación, pago).
   if(!s)throw Error('WhatsApp desconectado');
   const taken=await getRuntimeBridge().staffTake(s,{chat,name,phone,address,delivery:a.delivery,payment:a.payment,items});
   humanReplied(h);inboxLog(h,'out',taken.text,'assisted:'+a.requestId);save();
   await finishHuman(s,chat,'pedido asistido enviado al asistente');
   if(o&&!o.rtQuoteChat&&cancellableDraft(o))closeDraft(o,'assisted-runtime');
   await taken.send();
   return a.delivery==='delivery'?'Pedido registrado · el asistente pide la ubicación para cotizar':'Pedido registrado · el asistente espera la confirmación del cliente';
  }
  if(!o){
   o=draftStore.begin(chat,individualJid(h.chatAlias),draftStore.get(h.order)?.name||name);
  }
  if(confirmed.length)o.additionalTo=confirmed[0].id;
  for(const k of ['coords','km','routeProvider','deliverySurcharge','deliveryPricingMode','autoQuoteOffered','payment','cash','proof','verified','customerAcceptedAt','cancelRequested','offerAt'])delete o[k];
  Object.assign(o,{items,recipientName:name,recipientPhone:phone,delivery:a.delivery,deliveryFee:0,stage:a.delivery==='delivery'?'location':'accept_total',assistedPayment:a.payment,assistedBy:actor,offerAt:Date.now(),stateRevision:(o.stateRevision||0)+1,assistedOffer:{requestId:a.requestId,state:'pending'}});
  if(a.delivery==='delivery'){o.address=address;o.autoQuoteOffered=deliveryMode()==='auto';delete o.quoteAddress;}else delete o.address;
  if(draftStore.isDraft(o)){
   o.payment=a.payment;
   o.reviewReady=false;
   o.greeted=true;
   delete o.editField;delete o.unresolved;
  }
  h.order=o.id;trackDraft(o);save();
  const message=o.delivery==='delivery'?'📍 Hemos registrado los datos de tu solicitud. Comparte la ubicación fija del lugar de entrega desde WhatsApp (Adjuntar → Ubicación). Si no puedes enviarla, escribe «sin ubicación» para que un encargado cotice el domicilio.':draftStore.isDraft(o)?draftFlow.summary(o):'*Resumen de tu pedido #'+o.id+'*\n'+summary(o)+'\nDestinatario: '+name+'\n'+(o.delivery==='delivery'?'Domicilio: '+o.address:'Recoger en: '+profile().address)+'\nForma de pago preferida: '+(a.payment==='cash'?'Efectivo':'Transferencia')+'\n\n¿Confirmas el total?\n1. Confirmar\n2. Modificar\n3. Cancelar';
  const sent=await sendDraftNotice(s,chat,message);o.assistedOffer.state=sent?'sent':'uncertain';
  if(sent){
   if(draftStore.isDraft(o)){o.reviewReady=o.delivery!=='delivery';if(o.reviewReady)o.reviewSummary=message;}
   humanReplied(h);inboxLog(h,'out',message,'assisted:'+a.requestId);save();
   await finishHuman(s,chat,'pedido asistido enviado para confirmación');
   return o.delivery==='delivery'?'Solicitud enviada · TARS espera la ubicación para cotizar':'Solicitud enviada · TARS espera la confirmación del cliente';
  }
  save();throw Error('Solicitud guardada; envío incierto. Verifica WhatsApp antes de finalizar la atención o repetir');
 }
 const o=confirmed.find(x=>x.id===a.orderId);
 if(['requestDeliveryCapture','discardDeliveryCapture'].includes(a.action)){if(confirmed.length!==1)throw Error('Selecciona el pedido exacto');return captureDeliveryAction(s,a,actor,chat,h,o);}
 if(['requestLocationChange','quoteLocationChange','applyLocationChange','discardLocationChange','rejectLocationProof'].includes(a.action)){if(!o||confirmed.length!==1)throw Error('Selecciona el pedido exacto');return locationChangeAction(s,a,actor,chat,h,o);}
 if(!o||confirmed.length!==1||locationChangePending(o)||!editableConfirmed(o)||a.revision!==(o.stateRevision||0))throw Error('Pedido no modificable: revisa su estado, pago e impresión');
 if(a.action==='proposeChange'){
  if(!validRequestId(a.requestId)||a.kitchenConfirmed!==true||a.cashUncollected!==true)throw Error('Confirma disponibilidad de cocina y revisa el dinero recibido');
  if(liveChange(o))throw Error('Ya existe un cambio pendiente; resuélvelo primero');
  const items=assistedItems(a.items,o.items);
  const {previous,next}=orderChange.details(o,a,items);
  const capture=o.deliveryCapture;
  if(orderChange.captureActive(o)){
   if(capture.state!=='ready'||capture.quoteState==='calculating'||capture.id!==a.captureId||capture.token!==h.token||capture.revision!==(o.stateRevision||0))throw Error('Espera los datos de ubicación o descarta la solicitud antes de proponer');
   if(next.delivery!=='delivery')throw Error('Descarta la solicitud de domicilio antes de cambiar a recogida');
   const submitted=a.details?.coords??null,received=capture.coords??null;
   if((submitted===null)!==(received===null)||(received&&(submitted.lat!==received.lat||submitted.lng!==received.lng)))throw Error('La ubicación recibida cambió. Actualiza el formulario o descarta la solicitud.');
   if(!next.neighborhood||next.neighborhood.length<2)throw Error('Confirma el barrio del lugar de entrega');
   next.coords=received?{...received}:null;
  }else if(a.captureId)throw Error('La solicitud de ubicación venció; solicita otra o continúa manualmente');
  if(next.delivery!==previous.delivery&&profile()[next.delivery]===false)throw Error('La modalidad de entrega no está disponible');
  if(a.details?.autoQuote===true){
   const rate=next.delivery==='delivery'&&next.coords&&deliveryMode()==='auto'?await quoteDelivery(next.coords,Date.now()):null;
   if(!rate)throw Error('Ruta no disponible o fuera de cobertura. Confirma la tarifa manual.');
   next.deliveryFee=rate.fee;
  }
  const settlement=orderChange.settlement(o,next,total(o),total({...o,...next}),DYNAMIC?a.received:undefined);
  if(next.payment==='transfer'&&!DYNAMIC)throw Error('Cambio de pago no disponible');
  if(settlement.kind==='transfer'&&!(whatsappMenu.view().transferInfo||process.env.POS_TRANSFER_INFO))throw Error('Configura primero los datos de transferencia en Ajustes');
  const code=require('node:crypto').randomBytes(4).toString('hex').toUpperCase();
  const proposal={requestId:a.requestId,code,items,previous,next,settlement,revision:o.stateRevision||0,token:h.token,state:'sending',expiresAt:Date.now()+ASSISTED_CHANGE_MS};
  o.assistedChange=proposal;if(orderChange.captureActive(o)){capture.state='used';capture.updated=Date.now();}save();
  const message='*Propuesta de cambio del pedido #'+o.id+'*\n'+summary({...o,...next})+'\nDestinatario: '+next.recipientName+'\nTeléfono: '+next.recipientPhone+'\nEntrega: '+(next.delivery==='delivery'?next.address:'Recoger en '+profile().address)+(next.neighborhood?'\nBarrio: '+next.neighborhood:'')+(next.notes?'\nObservaciones: '+next.notes:'')+'\nPago: '+(next.payment==='transfer'?'Transferencia (pendiente de verificación)':'Efectivo')+'\nTotal anterior: '+cop(total(o))+'\nDiferencia del pedido: '+cop(total({...o,...next})-total(o))+(DYNAMIC?'\nResponde *Confirmo cambio* o *Rechazo cambio* en los próximos 15 minutos. Puedes responder directamente a este mensaje o escribir la frase en el chat.':'\nResponde exactamente CONFIRMO CAMBIO '+code+' o RECHAZO CAMBIO '+code+' en los próximos 15 minutos.')+' El encargado confirmará la modificación final.';
  const sent=await sendDraftNotice(s,chat,message,result=>{if(typeof result?.key?.id==='string'&&result.key.id.length<=128)proposal.messageId=result.key.id;});proposal.state=sent?'pending':'uncertain';
  if(sent){humanReplied(h);inboxLog(h,'out',message,'change:'+a.requestId);}
  save();if(!sent)throw Error('Envío incierto; revisa el chat. No se ha modificado el pedido');
  return 'Propuesta enviada. Espera la confirmación del cliente';
 }
 const p=o.assistedChange;
 if(!p||p.token!==h.token||p.code!==a.code)throw Error('Propuesta no disponible');
 if(a.action==='discardChange'){
  if(!liveChange(o))throw Error('La propuesta ya terminó');
  if(orderChange.reconciliationPending(p)&&a.paymentCleared!==true)throw Error('Comprueba que no hay dinero recibido o que fue devuelto antes de descartar');
  if(orderChange.reconciliationPending(p))p.paymentCleared={at:Date.now(),actor:'app:'+actor};
  p.state='cancelled';save();return 'Propuesta descartada; pedido original conservado';
 }
 if(a.action!=='applyChange'||p.state!=='accepted'||(!orderChange.reconciliationPending(p)&&Date.now()>=p.expiresAt)||p.revision!==(o.stateRevision||0)||a.kitchenConfirmed!==true||a.cashUncollected!==true)throw Error('Requiere aceptación vigente del cliente y revisión de cocina y cobro');
 const oldTotal=total(o),oldItems=o.items;
 const previous=p.previous||null;
 const reference=typeof a.reference==='string'?a.reference.trim():'';
 if(orderChange.paymentPending(p)){
  if(!p.proof||a.bankVerified!==true||reference.length<3||reference.length>120)throw Error('Verifica el abono real y registra la referencia bancaria');
  orderChange.apply(o,p.next);
  if(!o.verified)o.proof={...p.proof};
  o.verified=true;p.bankReference=reference;
 }else if(p.next){
  if(orderChange.reconciliationPending(p)){
   const confirmed=p.settlement.kind==='refund'?a.refundConfirmed===true:a.cashVerified===true;
   if(!confirmed||reference.length<3||reference.length>120)throw Error('Confirma el pago o la devolución real y registra la referencia');
   p.bankReference=reference;
  }
  orderChange.apply(o,p.next);
 }
 if(p.settlement?.received>0 || orderChange.paymentPending(p)){
  o.amountReceived=total(o);
  if(o.payment==='cash')o.cashCollectedAt??=Date.now();
 }
 if(!p.next){o.items=p.items.map(x=>({...x}));if(o.cash!=null&&o.cash<total(o))delete o.cash;}
 o.stateRevision=(o.stateRevision||0)+1;
 (o.changeHistory??=[]).push({at:Date.now(),actor:'app:'+actor,code:p.code,oldItems,oldTotal,newItems:o.items,newTotal:total(o),revision:o.stateRevision,...(p.next?{previous,next:p.next,bankReference:p.bankReference||null,settlement:p.settlement||null,proof:p.proof||null}: {})});
 p.state='applied';p.appliedAt=Date.now();save();
 if(['sending','uncertain'].includes(o.printStatus)){
  currentPrint.delete(o);
  (o.printHistory??=[]).push({at:Date.now(),state:'uncertain',reason:'previous-revision'});
  o.printStatus=printerMode()==='off'?'disabled':'manual';save();
 }else await printOrder(o,true);
 const message='✅ Cambio confirmado del pedido #'+o.id+'.\n'+summary(o)+(p.next?'\nDestinatario: '+o.recipientName+'\nTeléfono: '+o.recipientPhone+'\nEntrega: '+(o.delivery==='delivery'?o.address:'Recoger en '+profile().address)+'\nPago: '+(o.payment==='transfer'?'Transferencia verificada':'Efectivo'):'')+'\nTu pedido sigue '+status(o).toLowerCase()+'.';
 const sent=await sendDraftNotice(s,chat,message);if(sent)inboxLog(h,'out',message,'applied:'+p.code);save();
 await adminNotice(s,'Pedido #'+o.id+' modificado. Revisa la orden corregida de cocina. '+printLabel(o));
 return 'Cambio aplicado al mismo pedido'+(' · '+printLabel(o))+(sent?'':' · aviso al cliente incierto');
}
async function acceptAssistedChange(s,chat,m,body,matches,h){
 const media=msgContent(m);const awaiting=matches.find(o=>orderChange.paymentPending(o.assistedChange)&&h&&o.assistedChange.token===h.token&&h.order===o.id);
 if(awaiting&&(media.imageMessage||media.documentMessage?.mimetype==='application/pdf')){
  const p=awaiting.assistedChange;p.proof={id:m.key.id,receivedAt:Date.now()};h.at=Date.now();inboxLog(h,'in','[Comprobante del cambio de pago]',m.key.id);save();
  await locationMessage(s,chat,h,'Comprobante recibido. El encargado verificará el abono en el banco antes de aplicar el cambio.');await adminNotice(s,'Pedido #'+awaiting.id+': revisa el comprobante del cambio a transferencia en WhatsApp y verifica el abono.');return true;
 }
 const match=phrase(body).match(/^(confirmo|rechazo) cambio(?: ([a-f0-9]{8}))?$/);
 if(!match||(!DYNAMIC&&!match[2])||/[?¿]/.test(body))return false;
 const eligible=x=>{const p=x.assistedChange;return !!(p&&h&&h.token===p.token&&editableConfirmed(x)&&p.revision===(x.stateRevision||0)&&Date.now()<p.expiresAt&&['pending','uncertain'].includes(p.state));};
 const candidates=matches.filter(eligible);
 const replyId=quoted(m);
 // An explicit code remains supported. A reply without a code must quote this exact proposal;
 // a bare command is accepted only if there is one eligible proposal for this customer.
 const o=match[2]?candidates.find(x=>x.assistedChange.code===match[2].toUpperCase()):
  replyId?candidates.find(x=>x.assistedChange.messageId===replyId):candidates.length===1?candidates[0]:undefined;
 const p=o?.assistedChange;
 if(!o||!p||(!match[2]&&candidates.length!==1)||(!match[2]&&h.order!==o.id)){
  await sendDraftNotice(s,chat,'Este cambio no está disponible o no es la propuesta vigente. El pedido no se ha modificado por este mensaje. Consulta al encargado.');return true;
 }
 p.state=match[1]==='confirmo'?'accepted':'declined';p.respondedAt=Date.now();h.at=Date.now();inboxLog(h,'in',body,m.key.id);save();
 const response=p.state==='accepted'?(orderChange.paymentPending(p)?'Gracias. Abona '+cop(p.settlement?.delta??total({...o,...p.next}))+' a los datos del negocio:\n'+transferInfo()+'\nEnvía foto o PDF del comprobante. El pedido original permanece vigente hasta que verifiquemos el pago.':'Gracias. El encargado recibió tu aprobación y revisará la modificación antes de aplicarla.'):'Entendido. Conservamos tu pedido original.';
 if(await sendDraftNotice(s,chat,response)){inboxLog(h,'out',response,'change-response:'+p.code);save();}
 return true;
}
function inboxList(test){
 assertWritable();
 const rows = Object.entries(humanChats()).filter(([,h])=>draftStore.get(h.order)&&!!draftStore.get(h.order).test===test);
 if(!test){
  const pending=Object.values(db.whatsappDrafts).filter(o=>db.active[o.chat]===o.id&&o.stage!=='cancelled'&&
      (o.items.length||o.recipientName||o.recipientPhone||o.address||o.payment||o.delivery)&&!draftHasHuman(o));
  for(const o of pending)rows.push([o.chat,{token:o.id,order:o.id,by:'bot',at:o.createdAt,chatAlias:o.whatsappAlias,messages:o.messages}]);
 }
 return rows.map(([chat,h])=>{
  const orders = smart.activeOrders(chat,test,h.chatAlias);
  const drafts=test?[]:assistedDrafts(chat,h);
  const messages = (h.messages || []).concat(test ? [] : smart.messages(chat,h.chatAlias))
    .sort((a,b)=>a.at-b.at).slice(-200);
  return {id:h.token,order:h.order,name:draftStore.get(h.order).recipientName||draftStore.get(h.order).name||'Cliente',
   assigned:h.by,automated:h.by==='bot',at:Math.max(h.at,messages.at(-1)?.at||0),messages,
   reminderAt:!test&&awaitingHuman(h)?h.reminderAt||0:0,
   activeOrder:orders.length===1 ? {...smart.card(orders[0]),canModify:editableConfirmed(orders[0])&&!locationChangePending(orders[0]),change:changeView(orders[0]),canChangeLocation:canChangeLocation(orders[0]),locationChange:locationChangeView(orders[0]),...(DYNAMIC?{deliveryCapture:orderChange.captureView(orders[0],deliveryMode()),deliveryCaptureSupported:true}: {})} : null, multipleOrders:orders.length>1,
   draftOrder:drafts.length===1?{...projectOrder(drafts[0]),canEdit:editableDraft(drafts[0]),assistedPayment:drafts[0].assistedPayment||drafts[0].payment||'',offerState:drafts[0].assistedOffer?.state||''}:null,
   draftConflict:drafts.length>1,canTakeOrder:!test&&h.by!=='bot'&&drafts.length<=1&&orders.length<=1&&(!drafts.length||editableDraft(drafts[0]))};
 }).sort((a,b)=>b.at-a.at);
}
async function inboxAction(s,a,test,actor){
 let entry=Object.entries(humanChats()).find(([,h])=>h.token===a.id&&draftStore.get(h.order)&&!!draftStore.get(h.order).test===test);
 if(!entry&&!test){
  const draft=draftStore.get(a.id);
  if(draftStore.isDraft(draft)&&db.active[draft.chat]===draft.id&&!draftHasHuman(draft)){
   if(a.action==='draftQuote'||a.action==='draftProof')return draftOperation(s,a,draft);
   if(a.action==='claim'){
    const h={token:draft.id,order:draft.id,by:'app:'+actor,createdAt:Date.now(),at:Date.now(),
      chatAlias:draft.whatsappAlias,messages:[...(draft.messages||[])]};
    humanChats()[draft.chat]=h;save();return 'Atención asignada';
   }
  }
 }
 if(!entry)throw Error('Conversación no disponible');
 const [chat,h]=entry;
 if(a.action==='draftQuote'||a.action==='draftProof'){
  if(test||(h.by!=='customer'&&h.by!=='app:'+actor))throw Error('Atención asignada a otro encargado');
  const drafts=assistedDrafts(chat,h);
  if(drafts.length!==1||drafts[0].id!==a.orderId||!draftStore.isDraft(drafts[0]))throw Error('Solicitud no disponible');
  return draftOperation(s,a,drafts[0]);
 }
 if(a.action==='orderState'){
  const candidates=smart.activeOrders(chat,test,h.chatAlias);
  if(candidates.length!==1||candidates[0].id!==a.orderId)throw Error('Selecciona el pedido exacto en Pedidos');
  if(!Number.isSafeInteger(a.revision)||a.revision<0)throw Error('Actualiza el pedido antes de continuar');
  if(!({pending:'preparing',preparing:'dispatched',dispatched:'delivered'})[a.expected]||
     ({pending:'preparing',preparing:'dispatched',dispatched:'delivered'})[a.expected]!==a.next)
   throw Error('Transición de Inbox no permitida');
  return smart.transition(candidates[0],{expected:a.expected,revision:a.revision,value:a.next,test,actor:'app:'+actor,cashConfirmed:a.cashConfirmed===true});
 }
 const who='app:'+actor;
 if(h.by!=='customer'&&h.by!==who)throw Error('Conversación asignada a otro encargado');
 if(['takeOrder','proposeChange','applyChange','discardChange','requestDeliveryCapture','discardDeliveryCapture','requestLocationChange','quoteLocationChange','applyLocationChange','discardLocationChange','rejectLocationProof'].includes(a.action)){
  const linked=draftStore.get(a.orderId||h.order);
  if(a.action!=='takeOrder'&&linked&&linked.engine==='runtime')throw Error('Este pedido lo atiende el asistente: habla con el cliente por el chat de WhatsApp');   // solo el runtime escribe al cliente con el flujo automático
  return assistedAction(s,a,test,actor,chat,h);
 }
 if(a.action==='claim'){h.by=who;h.at=Date.now();save();return 'Atención asignada';}
 if(a.action==='close'){
  if(h.by!==who)throw Error('Acepta la atención primero');
  if(!s)throw Error('WhatsApp desconectado');
  await finishHuman(s,chat,'finalización desde app');
  return 'Atención finalizada';
 }
 if(a.action!=='reply'||typeof a.text!=='string'||!a.text.trim()||a.text.length>4000||
    typeof a.requestId!=='string'||!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(a.requestId))
  throw Error('Respuesta inválida');
 const text=a.text.trim();
 const digest=createHash('sha256').update(text).digest('hex');
 h.outbox??={};
 const previous=h.outbox[a.requestId];
 if(previous){
  if(previous.digest&&previous.digest!==digest)throw Error('Identificador ya usado para otra respuesta');
  if(previous==='sent'||previous.state==='sent')return 'Respuesta enviada';
  throw Error('Envío incierto: verifica WhatsApp antes de repetir');
 }
 if(!s)throw Error('WhatsApp desconectado');
 if(Object.keys(h.outbox).length>=1000)throw Error('Límite de envíos de esta atención');
 h.by=who;
 h.outbox[a.requestId]={digest,state:'pending'};
 save();
 try{await s.sendMessage(chat,{text:(test?'[PRUEBA] ':'')+text});}
 catch{
  h.outbox[a.requestId].state='uncertain';
  save();
  throw Error('Envío incierto: verifica WhatsApp antes de repetir');
 }
 h.outbox[a.requestId].state='sent';
 humanReplied(h);inboxLog(h,'out',text,a.requestId);
 h.at=Date.now();
 save();
 return 'Respuesta enviada';
}

async function draftOperation(s,action,draft){
 if(!s)throw Error('WhatsApp desconectado');
 if(action.orderId!==draft.id||action.revision!==(draft.stateRevision||0))throw Error('La solicitud cambió; actualiza Inbox');
 if(action.action==='draftQuote'&&draft.stage==='quote'){
  if(!Number.isSafeInteger(action.value)||action.value<0||action.value>99999999)throw Error('Tarifa inválida');
  draft.deliveryFee=action.value;
  draft.deliveryPricingMode='manual';
  await offer(s,draft);
  return 'Cotización enviada para confirmación';
 }
 if(action.action==='draftProof'&&draft.stage==='verify_transfer'&&draft.proof){
  if(action.value==='approve'){await verifyNew(s,draft);return 'Pago verificado y pedido registrado';}
  if(action.value==='reject'){
   delete draft.proof;draft.stage='proof';draft.stateRevision=(draft.stateRevision||0)+1;save();
   await s.sendMessage(draft.chat,{text:'No hemos podido verificar el pago. Envía nuevamente el comprobante.'});
   return 'Nuevo comprobante solicitado';
  }
 }
 throw Error('Acción no disponible para este estado');
}

const humanRole=id=>['admin','cajero'].includes(role(id));
const humanToken=()=>require('node:crypto').randomUUID();
async function finishHuman(s,chat,reason){const h=humanChats()[chat];if(!h)return;if(locationChangePending(draftStore.get(h.order))||orderChange.captureActive(draftStore.get(h.order)))throw Error('Resuelve o descarta el cambio de ubicación antes de finalizar la atención');if(Object.values(db.orders).some(o=>o.assistedChange?.token===h.token&&orderChange.paymentPending(o.assistedChange)))throw Error('Resuelve el cambio de pago antes de finalizar la atención');const test=!!draftStore.get(h.order)?.test;const archive=db.inboxArchive??={};
 archive[archiveKey(chat,test)]={messages:(h.messages||[]).slice(-200),at:Date.now()};
 const linked=draftStore.get(h.order);
 if(draftStore.isDraft(linked)){
  linked.messages=[...new Map([...(linked.messages||[]),...(h.messages||[])].map(m=>[m.id,m])).values()]
    .sort((a,b)=>a.at-b.at).slice(-200);
 }
 for(const o of Object.values(db.orders))if(o.assistedChange?.token===h.token&&liveChange(o))o.assistedChange.state='cancelled';
 delete humanChats()[chat];for(const o of draftStore.all())if(draftTimers()[o.id]&&sameCustomer(o,chat,h.chatAlias))trackDraft(o);save();if(RUNTIME_ON()&&!test)getRuntimeBridge().setHuman(chat,false);const prefix=test?'[PRUEBA] ':'';await adminNotice(s,`${prefix}Atención #${h.order} finalizada: ${reason}. TARS recuperó el control.`);/* Retomar en silencio: conservar el pedido y esperar el siguiente mensaje del cliente. */}
const inboxLeases=new Map();
function inboxConnected(){
 for(const [key,lease] of inboxLeases){
  let authorized=false;
  if(Date.now()<lease.until)try{authorized=lease.verify();}catch{}
  if(!authorized)inboxLeases.delete(key);
 }
 return inboxLeases.size>0;
}
function inboxContact(test,credential,verify){
 if(!test&&typeof verify==='function'){
  inboxConnected();
  if(inboxLeases.size<256||inboxLeases.has(credential))inboxLeases.set(credential,{until:Date.now()+25000,verify});
 }
}
function emergencyConfig(){const stored=db.emergencyAlert;return {enabled:stored?.enabled??(process.env.TARS_INBOX_ALERT_ENABLED==='1'),wait:Number(stored?.waitSeconds??process.env.TARS_INBOX_ALERT_WAIT_SECONDS??60),dest:process.env.TARS_INBOX_ALERT_JID||''};}
function updateEmergency(a){if(!a||typeof a.enabled!=='boolean'||!Number.isInteger(a.waitSeconds)||a.waitSeconds<60||a.waitSeconds>3600)throw Error('Configuración inválida');if(a.enabled&&!/^\d{8,15}@s\.whatsapp\.net$/.test(emergencyConfig().dest))throw Error('Autoriza el destinatario en el servidor primero');const old=db.emergencyAlert;db.emergencyAlert={enabled:a.enabled,waitSeconds:a.waitSeconds};try{save();}catch(e){db.emergencyAlert=old;throw e;}return emergencyStatus();}
function emergencyStatus(){assertWritable();const {dest,wait,enabled}=emergencyConfig();return {enabled,configured:/^\d{8,15}@s\.whatsapp\.net$/.test(dest)&&Number.isInteger(wait)&&wait>=60&&wait<=3600,waitSeconds:Number.isInteger(wait)&&wait>=60&&wait<=3600?wait:60,administrator: /^\d{8,15}@s\.whatsapp\.net$/.test(dest)?"***"+dest.split("@")[0].slice(-4):null,inboxConnected:inboxConnected()};}
async function emergencyHuman(s,getSocket){
 const {dest,wait,enabled}=emergencyConfig();
 if(!enabled||inboxConnected()||!s||getSocket()!==s||!/^\d{8,15}@s\.whatsapp\.net$/.test(dest)||
    !Number.isInteger(wait)||wait<60||wait>3600)return;
 const own=[s.user?.id,s.user?.lid].map(individualJid).filter(Boolean);
 if(own.includes(dest))return;
 const entries=Object.entries(humanChats()).filter(([,h])=>h.customerRequested===true&&!h.alerted&&!h.firstHumanReplyAt);
 const candidates=new Map(entries.map(([chat,h])=>[h.token,{chat,h}]));
 const policy=createEmergencyAlerts({
  adminJid:dest,waitMs:wait*1000,
  eligible:c=>{
   const {chat,h}=candidates.get(c.id);
   const ids=[individualJid(chat),h.chatAlias].filter(Boolean);
   return getSocket()===s&&!inboxConnected()&&humanChats()[chat]===h&&h.by==='customer'&&!h.firstHumanReplyAt&&
    !!individualJid(chat)&&!ids.includes(dest)&&ids.every(jid=>!own.includes(jid));
  },
  store:{
   reserve(id){const {h}=candidates.get(id);if(h.alerted)return false;h.alerted='pending';save();return true;},
   release(id){delete candidates.get(id).h.alerted;save();},
   finish(id,state){candidates.get(id).h.alerted=state;save();}
  },
  async send(jid,text){
   let timeout;
   try{
    await Promise.race([s.sendMessage(jid,{text}),new Promise((_,reject)=>{
     timeout=setTimeout(()=>reject(Error('Aviso no confirmado')),20000);
    })]);
   }finally{clearTimeout(timeout);}
  }
 });
 await policy.tick(entries.map(([chat,h])=>({id:h.token,test:draftStore.get(h.order)?.test,
  assigned:h.by,createdAt:h.createdAt,jid:individualJid(chat)})));
}
// One durable reservation per stage. Uncertain sends are not retried automatically.
async function humanEscalationNotice(s,h,field,jid,message,logCustomer=false){
 if(h[field]||!individualJid(jid))return;
 h[field]='pending';save();
 const sent=await sendDraftNotice(s,jid,message);
 h[field]=sent?'sent':'uncertain';
 if(sent&&logCustomer)inboxLog(h,'out',message,'automatic:'+h.token+':'+field);
 save();
}
async function escalateHuman(s,chat,h,getSocket){
 const age=Date.now()-h.createdAt;
 if(!Number.isFinite(age)||age<0||getSocket()!==s)return;
 const own=[s.user?.id,s.user?.lid].map(individualJid).filter(Boolean);
 const customer=individualJid(chat);
 if(!customer||own.includes(customer)||own.includes(h.chatAlias))return;
 // If a human reply was attempted but its outcome is uncertain, keep the thread for review.
 const uncertain=Object.values(h.outbox||{}).some(v=>v?.state==='pending'||v?.state==='uncertain');
 if(age>=HUMAN_MS&&!uncertain&&process.env.TARS_INBOX_AUTO_RESUME==='1'){
   await humanEscalationNotice(s,h,'fallbackNotice',customer,
    'Lamentamos no haber podido atenderte personalmente. Soy TARS, tu asistente virtual. Puedo seguir ayudándote con tu pedido.',true);
   await finishHuman(s,chat,'sin respuesta humana');return;
 }
 if(age>=HUMAN_REMINDER_MS&&!h.reminderAt){h.reminderAt=Date.now();save();}
 if(age>=HUMAN_OWNER_MS&&own.length){
   await humanEscalationNotice(s,h,'ownerReminder',own[0],
    'TARS POS: tienes una solicitud de atención humana pendiente. Abre Inbox para atenderla.');
 }
 if(age>=HUMAN_APOLOGY_MS&&!uncertain&&getSocket()===s){
   await humanEscalationNotice(s,h,'apologyNotice',customer,
    'Disculpa la demora. Nuestros encargados están ocupados en este momento. Agradecemos tu paciencia. 🙏',true);
 }
}
async function expireHuman(s,getSocket){
 if(!s||getSocket()!==s)return;
 await emergencyHuman(s,getSocket);
 const {enabled,wait}=emergencyConfig();
 for(const [chat,h] of Object.entries(humanChats())){
  if(awaitingHuman(h)){
   try{await escalateHuman(s,chat,h,getSocket);}catch(e){console.error('[POS humano] Escalado no confirmado');}
   continue;
  }
  if(String(h.by).startsWith('app:')||process.env.TARS_INBOX_AUTO_RESUME!=='1')continue;
  const pendingAlert=enabled&&h.by==='customer'&&h.customerRequested===true&&draftStore.get(h.order)?.test===false
   &&Number.isInteger(wait)&&wait>=60&&wait<=3600;
  const idle=pendingAlert?Math.max(HUMAN_MS,wait*1000+25000):HUMAN_MS;
  if(Date.now()-h.at<idle)continue;
  if(getSocket()!==s)return;
  try{await finishHuman(s,chat,'inactividad');}
  catch{console.error('[POS humano] Cierre o aviso no confirmado');}
 }
}
async function changeHuman(s,o,pause,who,inbound,message){if(!pause){await finishHuman(s,o.chat,'finalización manual');return;}const existing=humanChats()[o.chat];if(existing&&existing.by!=='customer'&&existing.by!==who)return;if(existing&&pause)return;
 const customerRequested=who==='customer'&&inbound?.fromMe===false;
 const h={createdAt:Date.now(),at:Date.now(),by:who,order:o.id,token:humanToken(),messages:[...(db.inboxArchive?.[archiveKey(o.chat,!!o.test)]?.messages||[])],customerRequested,
  escalationVersion:customerRequested&&!o.test?1:0,
  chatAlias:customerRequested?(inboundAlias(inbound,o.chat)||individualJid(o.whatsappAlias)||((inboundAlias(inbound,inbound.remoteJid)===individualJid(o.chat))?individualJid(inbound.remoteJid):null)):null};
 if(customerRequested)inboxLog(h,'in',message||'Solicitud de atención humana',inbound.id);
 humanChats()[o.chat]=h;save();if(RUNTIME_ON()&&!o.test)getRuntimeBridge().setHuman(o.chat,true);if(db.adminGroup)await control(s,db.adminGroup,`👤 ${o.test?'[PRUEBA] ':''}Atención #${o.id} · ${o.recipientName||o.name}\n${who==='customer'?'Responde citando con Sí para atender.':'Atención asignada. Cita para responder o escribe Finalizar.'}\nLos mensajes se comparten con el equipo autorizado.`,{kind:'human',order:o.id,token:h.token});}
async function humanIncoming(m,s,chat,body){const h=humanChats()[chat];if(!h)return false;intelligence.noteEvent?.('pos','manual');h.at=Date.now();inboxLog(h,"in",body||"[Archivo multimedia]",m.key?.id,msgContent(m).locationMessage);save();if(db.adminGroup){await control(s,db.adminGroup,`💬 ${draftStore.get(h.order)?.test?'[PRUEBA] ':''}Cliente #${h.order}\n${body||'[Archivo multimedia: consultar chat original]'}\n${h.by==='customer'?'Cita con Sí para atender.':'Cita para responder o escribe Finalizar.'}`,{kind:'human',order:h.order,token:h.token});}return true;}
function stagePrompt(o){if(!o)return menu();if(draftStore.isDraft(o))return draftFlow.prompt(o);switch(o.stage){case 'items':return menu();case 'cart':return summary(o)+'\n¿Deseas agregar algo más o finalizar?';case 'recipient_name':return '¿Cuál es el nombre del destinatario?';case 'recipient_phone':return '¿Cuál es el teléfono del destinatario?';case 'delivery':return '¿Lo recoges en el local o lo enviamos a domicilio?';case 'address':return 'Escribe la dirección completa y el barrio.';case 'location':return 'Comparte la ubicación fija o escribe sin ubicación.';case 'quote':return 'Estamos consultando el valor del domicilio.';case 'accept_total':return summary(o)+'\n¿Confirmas, modificas o cancelas?';case 'payment':return '¿Pagas en efectivo o por transferencia?';case 'mixed_amount':return '¿Cuánto transferirás?';case 'cash':return '¿Con cuánto vas a pagar? Puedes escribir exacto.';case 'confirm':return summary(o)+'\n¿Confirmas tu pedido?';case 'proof':return 'Envía la foto o PDF de tu comprobante.';case 'verify_transfer':return 'Estamos verificando tu transferencia.';default:return menu();}}
const closedDefault=()=> 'Gracias por comunicarte con '+profile().name+'. En este momento estamos fuera de servicio.';
function service(){return {open:db.businessService?.open!==false,message:db.businessService?.message||closedDefault()};}

// Tool-driven business agent. The model chooses among bounded capabilities;
// the existing draft, payment and ownership engines remain authoritative.
function readOrderStatus(chat,alias,reference){
 const owned=draftStore.all().filter(o=>sameCustomer(o,chat,alias));
 const records=owned.filter(o=>['confirmed','cancelled'].includes(o.stage));
 const pending=owned.filter(o=>!['confirmed','cancelled'].includes(o.stage)&&db.active[o.chat]===o.id);
 const open=records.filter(o=>o.stage==='confirmed'&&o.fulfillment!=='delivered');
 if(!reference&&open.length+pending.length>1)return 'Tienes varias solicitudes. Indica el número del pedido que deseas consultar.';
 const o=reference?[...pending,...records].find(x=>x.id===reference||(/^\d+$/.test(x.id)&&Number(x.id)===Number(reference))):pending[0]||open[0]||records.sort((a,b)=>(b.confirmedAt||b.createdAt||0)-(a.confirmedAt||a.createdAt||0))[0];
 if(!o)return 'No encuentro ese pedido en tu cuenta.';
 if(o.stage==='cancelled')return 'Pedido #'+o.id+' cancelado.';
 const transfer=o.verified===true?'Transferencia verificada':o.proof?'Comprobante recibido, pendiente de verificación':'Comprobante pendiente';
 const cash=o.cashCollectedAt?'Efectivo recibido':o.fulfillment==='delivered'?'Entrega registrada, recaudo en efectivo sin confirmar':'Efectivo pendiente de recibir';
 const payment=o.payment==='mixed'?transfer+' · '+cash:o.payment==='transfer'?transfer:o.payment==='cash'?cash:'Método de pago pendiente';
 if(o.stage!=='confirmed')return 'Solicitud sin confirmar. '+payment+'.\n'+stagePrompt(o);
 return 'Tu pedido #'+o.id+': '+status(o)+'.\n'+payment+'.'+queueText(o);
}
// Fallback for locally parsed lines such as "Mz A cs 22 3107996853 Mateo".
function splitEmbeddedContact(address,{needPhone,needName}){
 const text=String(address||''),found=text.match(/(?<!\d)(?:\+?57\s?)?(3\d{9})(?!\d)/);
 if(!found)return null;
 let rest=text.replace(found[0],' ').replace(/\s+/g,' ').trim(),name=null;
 if(needName){
  const tail=rest.match(/^(.*?\d[\w#-]*)\s+([A-Za-zÁÉÍÓÚÑáéíóúñ]{2,}(?:\s+[A-Za-zÁÉÍÓÚÑáéíóúñ]{2,}){0,2})$/u);
  const marker=/\b(?:mz|mza|manzana|cs|casa|cl|calle|cra|kr|carrera|av|avenida|barrio|sector|vereda|edificio|conjunto|apto|apartamento|torre|bloque|etapa|lote|transversal|diagonal|interior|piso|local|oficina)\b/i;
  if(tail&&!marker.test(tail[2])){rest=tail[1].trim();name=tail[2].trim();}
 }
 return rest?{address:rest,phone:needPhone?found[1]:null,name}:null;
}
const autonomousQueues=new Map();
// ── TARS Runtime (v27) como motor de conversación: TARS_ENGINE=runtime ─────────────────────────────────────────────
const RUNTIME_ON=()=>process.env.TARS_ENGINE==='runtime';
let runtimeBridge=null;
async function runtimeRegister(s,o){
 db.orders[o.id]=o;
 if(o.stage==='verify_transfer'){save();await adminNotice(s,`🟡 Pedido #${o.id} recibido con ${o.payment==='mixed'?'pago mixto':'transferencia'}: pendiente de verificar el pago. Se imprimirá al aprobarlo. Apruébalo o recházalo en la app (Verificar pago) o con !pospago ${o.id}.`);return;}
 o.printStatus=autoPrint()?'sending':skipped();save();await printOrder(o);
 await adminNotice(s,`🟢 Pedido #${o.id} registrado. ${printLabel(o)}`);
 if(o.printStatus==='uncertain')await adminNotice(s,`⚠️ Pedido #${o.id}: impresión no confirmada. Revisa antes de usar !posreimprimir ${o.id}.`);
 if(o.payment!=='cash'&&!o.verified)await adminNotice(s,`Pedido #${o.id}: revisa la transferencia en el banco y luego usa !pospago ${o.id}. El comprobante está en el chat del cliente.`);
}
function getRuntimeBridge(){
 return runtimeBridge??=require('./tars-runtime-bridge').createBridge({dir,db,save,PRODUCTS,activeProduct,profile,service,intelligence,draftStore,
  quote:(coords,at)=>quoteDelivery(coords,at),deliveryAuto:()=>deliveryMode()==='auto'&&routingConfigured(),
  captureProof,changeHuman,register:runtimeRegister,notice:adminNotice,transferInfo,queueIds:()=>queueOrders(false).map(x=>x.id)});
}
function autonomousPOS(m,s,body,chat,alias){
 const previous=autonomousQueues.get(chat)||Promise.resolve();
 const run=previous.catch(()=>{}).then(()=>autonomousPOSInner(m,s,body,chat,alias));
 const tail=run.catch(()=>{});autonomousQueues.set(chat,tail);
 tail.then(()=>{if(autonomousQueues.get(chat)===tail)autonomousQueues.delete(chat);});
 return run;
}
async function autonomousPOSInner(m,s,body,chat,alias){
 const {runAgent}=require('./autonomous-agent');
 const BRAIN=require('./tars-brain'),brainOn=process.env.TARS_BRAIN!=='legacy';
 const unavailable=()=>s.sendMessage(chat,{text:UNAVAILABLE});
 const synthetic=autonomousLab&&/^1000000000[1-9]@lid$/.test(chat),live=!autonomousLab&&intelligence.autonomousEnabled?.('pos')===true;
 if(!synthetic&&!live||typeof intelligence.autonomousTurn!=='function'){await unavailable();return true;}
 const sessions=db.autonomousSessions??={},session=sessions[chat]??={history:[]};
 const idleMs=session.lastAt?Math.max(0,Date.now()-session.lastAt):0;session.lastAt=Date.now();
 const draft=()=>draftStore.get(db.active[chat]);
 const closed=!service().open;
 const content=msgContent(m)||{};
 const ownedOrders=()=>draftStore.all().filter(o=>sameCustomer(o,chat,alias)&&['confirmed','cancelled'].includes(o.stage)).sort((a,b)=>(b.confirmedAt||b.createdAt)-(a.confirmedAt||a.createdAt));
 const paymentLabel=o=>hasTransfer(o)?(o.verified?'Transferencia verificada':o.proof?'Comprobante recibido; pendiente de verificación':'Comprobante pendiente'):(o.cashCollectedAt?'Efectivo recibido':'Efectivo pendiente de recibir');
 const customerOrder=o=>({id:o.id,stage:o.stage,fulfillment:o.fulfillment||'preparing',status:status(o),payment:o.payment,verified:o.verified===true,paymentStatus:paymentLabel(o),total:total(o),...pendingSplit(o,total(o)),items:o.items.map(i=>({i:i.i,name:PRODUCTS[i.i].name,q:i.q})),delivery:o.delivery});
 const safeDraft=o=>o?{stage:o.stage,fulfillment:o.fulfillment||'pending',items:(o.items||[]).map(i=>({i:i.i,name:PRODUCTS[i.i]?.name||'Producto',q:i.q})),delivery:o.delivery||null,payment:o.payment||null,observations:redactNaturalText(o.notes||o.observations||''),total:total(o),recipientName:o.recipientName||null,recipientPhone:o.recipientPhone||null,address:o.address||null,hasRecipientName:!!o.recipientName,hasRecipientPhone:!!o.recipientPhone,hasAddress:!!o.address,hasLocation:!!o.coords,hasProof:!!o.proof,reviewReady:o.reviewReady===true,awaitingConfirmation:o.stage==='accept_total'&&o.reviewReady===true,pendingProposal:!!o.askTransfer||!!session.cancelProposal,transferProposal:o.askTransfer?{transfer:o.askTransfer.amount,cash:o.askTransfer.total-o.askTransfer.amount}:null}:null;
 const safeOrder=o=>({stage:o.stage,fulfillment:o.fulfillment||'preparing',status:status(o),payment:o.payment||null,verified:o.verified===true,paymentStatus:paymentLabel(o),total:total(o),items:(o.items||[]).map(i=>({i:i.i,name:PRODUCTS[i.i]?.name||'Producto',q:i.q})),delivery:o.delivery||null});
  let savedFields=[];
 const state=()=>({business:profile().name,open:!closed,address:profile().address,delivery:{pickup:profile().pickup!==false,delivery:profile().delivery!==false},catalog:PRODUCTS.flatMap((p,i)=>activeProduct(i)?[{i,name:p.name,price:p.price}]:[]),draft:safeDraft(draft()),media:mediaKind(content),confirmationPending:draft()?.stage==='accept_total'&&draft()?.reviewReady===true,pendingProposal:!!session.cancelProposal||!!draft()?.askTransfer,missing:draft()?draftFlow.missing(draft()):[],orders:ownedOrders().slice(0,8).map(safeOrder),currentPaymentStatus:draft()?paymentLabel(draft()):null,idleMinutes:Math.round(idleMs/60000),recentFailures:session.fails||0,justSaved:savedFields});
 const tools={
  update_draft:'Apply customer-supplied values only. Args {items?:[{i,q}],delivery?:string (exactly pickup or delivery),name?:string,phone?:10 digits,address?:string,payment?:string (exactly cash, transfer or mixed),observations?:string (ALL current kitchen notes),mixedHint?:integer (COP to TRANSFER),mixedCashHint?:integer (COP in CASH)}. items is the whole desired cart, with exact catalog IDs, but every changed product and quantity must be explicit in the customer message. Preserve prior items and observations unless the customer explicitly changes them. Send only one of mixedHint or mixedCashHint. Example: 30000 por transferencia y resto efectivo => mixedHint:30000. Do not invert the amounts. Omit unknown fields, never invent.',
  review_order:'Review the current complete cart and verified total only if no valid review is already pending. Args {}. No order is committed. If state.draft.awaitingConfirmation and the customer naturally accepts that review, use confirm, not review_order.',
  confirm:'Interpret the customer naturally. Use only when the customer clearly accepts the currently pending review, regardless of their exact wording. The server validates that the reply belongs to that review. Args {}.',
  quote_delivery:'Use for a complete delivery draft with no quote. Args {}. With actual WhatsApp location use receive_location; otherwise request a location.',
  receive_location:'Process the location attached to this message or explicit sin ubicación request. Args {}. Uses original route quotation.',
  set_mixed_amount:'Enter the explicit transfer portion after confirmation. Args {amount?:integer}; local evidence must match. If unclear ask the customer for a single amount.',
  receive_proof:'When state.media is image/document and draft.stage is proof, call this with {}. Never verify bank payment yourself.',
  set_cash_amount:'For draft.stage cash, record the exact cash offered by customer {amount?:integer}; local evidence must match, then review total again.',
  order_status:'Read authoritative current order and payment status. Args {id?:string,all?:boolean}. Use all:true when the customer asks to see all their orders. Omit id for latest owned order. Required for questions about order progress or payment. Never infer from conversation history.',
  order_eta:'Answer any question about how long an owned order will take or when it will arrive. Args {id?:string}. Returns status and only a configured/verified estimate; never invent time.',
  catalog_info:'Read verified product names and prices. Args {ids?:integer[]}. Use after update_draft when a message both selects products and asks their price. Omit ids for the full catalog.',
  business_info:'Read published business information. Args {topic:string}, where topic is hours, address, delivery, payment, promotions or policies.',
  send_menu:'Send the configured business menu using the original menu function. Args {}.',
  review_cancel_order:'Review explicit cancellation of an owned unpaid order. Args {id?:string}. No cancellation until customer confirms the exact proposal.',
  confirm_cancel_order:'Confirm the current explicit cancellation proposal. Args {}. Never cancel a paid or dispatched order.',
  handoff:'Request authorized staff help when the customer asks for a person or is clearly frustrated, including paid cancellation, modification or location change of a registered order. Args {id?:string}. Never change a confirmed order directly.',
  repeat_order:'Copy the products of an owned previous confirmed order into a new draft, only on explicit request to repeat. Args {id?:string}. Current prices apply; no automatic confirmation.',
  discard_draft:'Cancel only a draft that has not been confirmed or paid, with explicit customer request. Args {}.',
  start_new_order:'Use when the customer wants to ADD a product AFTER an order was already registered (state.orders has it and there is no state.draft). Args {items:[{i,q}]} with ONLY the new products, backed by the customer message. It creates a NEW order (the registered one is never modified) and the server asks whether to reuse the previous name, phone, address and payment.',
  off_topic:'Use ONLY when the WHOLE message is unrelated to this business (trivia, math, jokes, opinions, homework, chit-chat). Args {}. The server warns once and then stays silent. Never use it for greetings, thanks, answers to what the server asked, order data, or anything about menu, prices, hours, delivery, payment, orders.',
  reply:'Reply naturally to the customer, {text}. If state.justSaved lists fields, the server already saved them: confirm briefly and ask only for what state.missing still lists; when nothing is missing continue with quote_delivery or review_order. For a greeting, thanks or acknowledgement answer naturally and briefly; do not call order_status or repeat an order state unless the customer asked for it. Stay exclusively within this business; for unrelated knowledge or personal-assistant requests, briefly redirect to the business capabilities. Understand follow-ups from conversation history and never require fixed wording. Never claim an order, payment or price change succeeded without tool verification.'
 };
 const transferTool={answer_transfer_proposal:'ONLY when state.draft.transferProposal exists. Args {decision:"accept"|"reject"|"correct"|"other", amount?:integer COP to transfer when correcting}. Interpret natural wording; the server validates the pending proposal and consent.'};
 const declineTool={decline_proposal:'ONLY when state.draft.pendingProposal is true. Args {}. Use when the customer withdraws or rejects a pending cancellation or transfer proposal. Nothing else is modified.'};
 let sentByTool=false;
 const reject=error=>({ok:false,error});
 const canonicalCart=items=>[...(items||[])].map(({i,q})=>({i,q})).sort((a,b)=>a.i-b.i);
 const evidencedCart=(current,evidence)=>{
  const incoming=evidence.values.items;if(!Array.isArray(incoming)||!incoming.length)return null;
  if(!evidence.itemMode&&!evidence.addItems)return canonicalCart(incoming);
  const quantities=new Map((current||[]).map(({i,q})=>[i,q]));
  for(const {i,q} of incoming){
   if(evidence.itemMode==='remove')quantities.delete(i);
   else if(evidence.addItems)quantities.set(i,(quantities.get(i)||0)+q);
   else quantities.set(i,q);
  }
  return [...quantities].sort(([a],[b])=>a-b).map(([i,q])=>({i,q}));
 };
 const semanticCartSupported=(proposed,current,customerText)=>{
  const before=new Map((current||[]).map(({i,q})=>[i,q])),after=new Map(proposed.map(({i,q})=>[i,q]));
  const changed=[...new Set([...before.keys(),...after.keys()])].filter(i=>(before.get(i)||0)!==(after.get(i)||0));
  if(!changed.length)return true;
  const words=phrase(customerText).match(/[a-z0-9]+/g)||[],wordSet=new Set(words);
  const productWords=PRODUCTS.map(p=>new Set((phrase(p?.name||'').match(/[a-z0-9]+/g)||[]).filter(x=>x.length>2)));
  const counts=new Map();for(const set of productWords)for(const word of set)counts.set(word,(counts.get(word)||0)+1);
  const mentions=i=>[...productWords[i]].some(word=>counts.get(word)===1&&words.some(seen=>seen===word||seen.length>3&&word.length>3&&(seen.startsWith(word)||word.startsWith(seen))));
  const onlyCurrent=before.size===1?[...before.keys()][0]:null,moreOfSame=/\b(?:otr[oa]|un[oa]?|dos|tres|cuatro|cinco|\d+)\s+mas\b/.test(phrase(customerText));
  const numberWords={1:['1','un','uno','una'],2:['2','dos'],3:['3','tres'],4:['4','cuatro'],5:['5','cinco'],6:['6','seis'],7:['7','siete'],8:['8','ocho'],9:['9','nueve'],10:['10','diez']};
  return changed.every(i=>{
   const previous=before.get(i)||0,next=after.get(i)||0;
   if(!mentions(i)&&!(i===onlyCurrent&&changed.length===1&&moreOfSame))return false;
   if(next===0)return /\b(?:quita|quitar|elimina|eliminar|retira|retirar|sin)\b/.test(phrase(customerText));
   const requested=/^(?:agrega|anade|suma|adiciona)/.test(phrase(customerText))?next-previous:next;
   return requested===1||requested>0&&(numberWords[requested]||[String(requested)]).some(word=>wordSet.has(word));
  });
 };
 const observationTokens=value=>(phrase(value).match(/[a-z0-9]+/g)||[]).filter(x=>x.length>1);
 const supportedObservations=(candidate,previous,customerText)=>{
  if(typeof candidate!=='string'||!candidate.trim()||candidate.length>240)return false;
  const proposed=observationTokens(candidate),before=observationTokens(previous),source=new Set([...before,...observationTokens(customerText)]),kept=new Set(proposed);
  return proposed.length>0&&proposed.every(token=>source.has(token))&&before.every(token=>kept.has(token));
 };
 const cancellation=!/[?¿]/.test(body)&&phrase(body).match(/^(?:(?:quiero|quisiera|necesito|deseo) )?(?:cancelar|cancela) (?:mi |el )?pedido(?: (?:numero |nro |#)?(\d{1,12}))?(?: por favor)?$/);
 const exactConsent=safeModelConsent(body);
 const cancelEligible=o=>!!o&&o.stage==='confirmed'&&['pending','preparing'].includes(o.fulfillment||'preparing')&&o.payment==='cash'&&!o.proof&&!o.verified&&!o.cashCollectedAt&&received(o,total(o))===0&&!liveChange(o)&&!locationChangePending(o)&&!orderChange.captureActive(o);
 if(session.cancelProposal&&Date.now()-session.cancelProposal.at>10*60000){delete session.cancelProposal;save();}
 if(draft()?.askTransfer&&Date.now()-draft().askTransfer.at>10*60000){delete draft().askTransfer;save();}
 const {validateArgs}=require('./tool-schemas');
 const executeRaw=async(tool,args)=>{
  {const error=validateArgs(tool,args);if(error)return reject(error);}
  if(closed&&!['order_status','handoff','receive_proof','review_cancel_order','confirm_cancel_order'].includes(tool))return {ok:false,terminal:true,error:service().message};
  if(tool==='review_cancel_order'){
   if(/[?¿]/.test(body)||!safeModelConsent(body))return reject('La cancelación debe ser una solicitud expresa, no una pregunta o una negación');
   const rows=ownedOrders().filter(o=>o.stage==='confirmed'&&o.fulfillment!=='delivered'),id=args.id===undefined?(cancellation?.[1]||null):String(args.id),targets=id?rows.filter(o=>o.id===id||String(Number(o.id))===id):rows;
   if(draft()&&!id)return {ok:true,terminal:true,verifiedText:'Tienes una solicitud abierta. Indica el número del pedido registrado que deseas cancelar.'};
   if(targets.length!==1)return {ok:true,terminal:true,verifiedText:targets.length?'¿Cuál pedido deseas cancelar? '+targets.map(o=>'#'+o.id).join(' · '):'No encuentro un pedido activo de tu cuenta con ese número.'};
   const o=targets[0];if(!cancelEligible(o)){
    await changeHuman(s,o,true,'customer',{...m.key,fromMe:false},body);
    return {ok:true,terminal:true,verifiedText:'El encargado debe revisar el estado del pedido #'+o.id+' y sus pagos antes de cancelar. El pedido sigue vigente.'};
   }
   const proposal={id:o.id,revision:o.stateRevision||0,fulfillment:o.fulfillment||'preparing',total:total(o),at:Date.now(),offerId:null};
   session.cancelProposal=proposal;save();
   const verifiedText='Pedido #'+o.id+' · '+cop(proposal.total)+' · '+status(o)+'\n¿Confirmas cancelar este pedido? Todavía sigue vigente.';
   const sent=await s.sendMessage(chat,{text:verifiedText});sentByTool=true;
   if(typeof sent?.key?.id==='string'&&sent.key.id){proposal.offerId=sent.key.id;save();}
   return {ok:true,terminal:true,verifiedText};
  }
  if(tool==='confirm_cancel_order'){
   const p=session.cancelProposal;
   if(!exactConsent||!p?.offerId||Date.now()-p.at>10*60000||!currentConfirmation(m,p.at,p.offerId))return {ok:false,terminal:true,error:'La confirmación no corresponde a una propuesta vigente. Solicita la cancelación nuevamente.'};
   const o=ownedOrders().find(x=>x.id===p.id);
   if(!cancelEligible(o)||(o.stateRevision||0)!==p.revision||(o.fulfillment||'preparing')!==p.fulfillment||total(o)!==p.total){
    delete session.cancelProposal;save();
    return {ok:false,terminal:true,error:'El pedido cambió; el encargado debe revisar el estado y los pagos. No se canceló.'};
   }
   smart.transition(o,{expected:p.fulfillment,revision:p.revision,value:'cancelled',actor:'customer:'+chat,test:false});
   delete session.cancelProposal;save();
   return {ok:true,terminal:true,verifiedText:'Pedido #'+o.id+' cancelado. No se registró ningún cobro ni devolución.'};
  }
  if(tool==='start_new_order'){
   if(closed)return reject(service().message);
   if(draft())return reject('Hay una solicitud abierta: cambia sus productos con update_draft');
   const prior=ownedOrders().find(o=>o.stage==='confirmed');
   if(!prior)return reject('No hay un pedido registrado: usa update_draft para crear la solicitud');
   const evidence=analyzeOrder(body,PRODUCTS,{pending:[]}),incoming=args.items;
   if(!Array.isArray(incoming)||incoming.some(x=>!x||!Number.isInteger(x.i)||!activeProduct(x.i)||!Number.isInteger(x.q)||x.q<1||x.q>30)||new Set(incoming.map(x=>x.i)).size!==incoming.length)return reject('Productos o cantidades inválidos');
   const proposed=canonicalCart(incoming),supported=evidencedCart([],evidence);
   if(!(supported&&JSON.stringify(proposed)===JSON.stringify(supported))&&!semanticCartSupported(proposed,[],body))return reject('El producto adicional no coincide con lo que el cliente pidió expresamente.');
   const o=draftStore.begin(chat,alias,safe(m.pushName||'Cliente'));
   if(!draftFlow.apply(o,{values:{items:proposed},invalid:[]}))return reject('No se pudo preparar el pedido nuevo');
   o.stage='collect_details';trackDraft(o);(session.brain??={}).reuse={draftId:o.id,orderId:prior.id};save();
   const pay={cash:'Efectivo',transfer:'Transferencia',mixed:'Mixto (efectivo y transferencia)'}[prior.payment]||'—';
   return {ok:true,terminal:true,verifiedText:'Lo tomaré como un pedido nuevo: el pedido #'+prior.id+' no se modifica y ambos quedan a tu nombre para que los consultes cuando quieras.\n\n¿Mantenemos los mismos datos del pedido anterior? Confirma la dirección y el método de pago:\n• Nombre: '+(prior.recipientName||'—')+'\n• Teléfono: '+(prior.recipientPhone||'—')+'\n• Entrega: '+(prior.delivery==='delivery'?'A domicilio ('+(prior.address||'—')+')':'Recoger en nuestro punto')+'\n• Pago: '+pay+'\n\nResponde sí para usarlos tal cual, o dime qué quieres cambiar.'};
  }
  if(tool==='off_topic'){
   const b=session.brain??={};
   if(!BRAIN.offTopicAllowed(body,{productWords:PRODUCTS.flatMap(p=>String(p?.name||'').split(/\s+/)),hasOpenDraft:!!draft()}))return reject('Este mensaje parece del negocio o una respuesta al pedido: no uses off_topic.');
   if(b.offTopic?.warned){b.offTopic.count=(b.offTopic.count||1)+1;save();return {ok:true,terminal:true,mute:true,verifiedText:''};}
   b.offTopic={warned:true,count:1,at:Date.now()};save();
   const o=draft();return {ok:true,terminal:true,verifiedText:BRAIN.OFF_TOPIC_NOTICE+'\n'+(o?draftFlow.prompt(o):'Cuéntame qué deseas pedir o escribe "menú" para ver los productos.')};
  }
  if(tool==='catalog_info'){
   if(Object.keys(args).some(k=>k!=='ids'))return reject('Argumentos de catálogo inválidos');
   const ids=args.ids===undefined?PRODUCTS.flatMap((p,i)=>activeProduct(i)?[i]:[]):args.ids;
   if(!Array.isArray(ids)||!ids.length||ids.length>PRODUCTS.length||ids.some(i=>!Number.isInteger(i)||!activeProduct(i))||new Set(ids).size!==ids.length)return reject('Productos de catálogo inválidos');
   const rows=ids.map(i=>'• '+PRODUCTS[i].name+': '+cop(PRODUCTS[i].price));
   const pending=draft();
   return {ok:true,info:'Productos y precios vigentes:\n'+rows.join('\n'),missing:pending?draftFlow.missing(pending):[],followUp:pending?draftFlow.prompt(pending):''};
  }
  if(tool==='business_info'){
   if(Object.keys(args).some(k=>k!=='topic')||!['hours','address','delivery','payment','promotions','policies'].includes(args.topic))return reject('Tema comercial inválido');
   const business=profile(),hours=typeof business.hours==='string'?business.hours.trim():'',address=typeof business.address==='string'?business.address.trim():'',promotions=typeof business.promotions==='string'?business.promotions.trim():'',policies=typeof business.policies==='string'?business.policies.trim():'',answers={
    hours:hours?'Horario publicado: '+hours:'No hay un horario publicado. Un encargado puede confirmarlo.',
    address:address?'Dirección publicada: '+address:'No hay una dirección pública configurada. Un encargado puede confirmarla.',
    delivery:'El negocio '+(business.delivery===false?'no tiene domicilio habilitado':'tiene domicilio habilitado')+' y '+(business.pickup===false?'no tiene recogida habilitada':'permite recoger en el punto')+'.',
    payment:'El pedido permite efectivo, transferencia y pago mixto. Los pagos y comprobantes siempre se verifican antes de registrarse.',
    promotions:promotions||'No hay promociones vigentes publicadas.',
    policies:policies||'No hay una política comercial publicada. Un encargado puede confirmarla.'
   };
   return {ok:true,info:answers[args.topic]};
  }
  if(tool==='order_eta'){
   if(Object.keys(args).some(k=>k!=='id'))return reject('Argumentos de tiempo inválidos');
   const rows=ownedOrders().filter(o=>o.stage==='confirmed'&&o.fulfillment!=='delivered'),id=args.id===undefined?null:String(args.id),o=id?rows.find(x=>x.id===id||String(Number(x.id))===id):rows[0];
   if(!o)return {ok:true,terminal:true,verifiedText:'No encuentro un pedido activo de tu cuenta para calcular el tiempo.'};
   return {ok:true,terminal:true,verifiedText:'Pedido #'+o.id+' · '+status(o)+queueText(o)+'\nNo hay un tiempo exacto de preparación o llegada configurado. Un encargado puede darte una estimación actual.'};
  }
  if(tool==='update_draft'){
   if(closed)return reject(service().message);
   const allowed=['items','delivery','name','phone','address','payment','observations','mixedHint','mixedCashHint'];
   if(Object.keys(args).some(k=>!allowed.includes(k)))return reject('Campos inválidos');
   const prior=draft(),pending=prior?.editField?[prior.editField]:prior?draftFlow.missing(prior):[],priorStage=prior?.stage;
   const before=prior?{items:JSON.stringify(prior.items||[]),delivery:prior.delivery,name:prior.recipientName,phone:prior.recipientPhone,address:prior.address,payment:prior.payment}:null;
   const evidence=analyzeOrder(body,PRODUCTS,{pending});
   // The model separates name, phone and address in any layout; the server accepts only text that is
   // literally in the customer's message, so nothing can be invented.
   {const wordsOf=x=>phrase(x).match(/[\p{L}\p{N}]+/gu)||[],sourceWords=new Set(wordsOf(body)),sourceDigits=String(body).replace(/\D/g,'');
    // A value that is not in the message is ignored when the local validators already found one; otherwise the call is rejected.
    const accept=(field,value,problem)=>{if(value!==null){evidence.values[field]=value;return null;}return evidence.values[field]!==undefined?null:problem;};
    let problem=null;
    if(args.phone!==undefined){const d=String(args.phone).replace(/\D/g,'').replace(/^57(?=\d{10}$)/,'');problem=accept('phone',/^\d{10}$/.test(d)&&sourceDigits.includes(d)?d:null,'El teléfono debe tener 10 dígitos y aparecer en el mensaje del cliente.');}
    if(!problem&&args.name!==undefined){const w=typeof args.name==='string'?wordsOf(args.name):[];problem=accept('name',w.length&&w.length<=6&&!/\d/.test(args.name)&&w.every(x=>sourceWords.has(x))?args.name.trim():null,'El nombre debe copiarse del mensaje del cliente.');}
    if(!problem&&args.address!==undefined){const w=typeof args.address==='string'?wordsOf(args.address):[];problem=accept('address',w.length&&args.address.length<=240&&!/(?<!\d)3\d{2}[\s.-]?\d{3}[\s.-]?\d{4}(?!\d)/.test(args.address)&&w.every(x=>sourceWords.has(x))?args.address.trim():null,'La dirección debe copiarse del mensaje del cliente, sin teléfono ni nombre.');}
    if(problem)return reject(problem);}
   const v={},fromModel=args.items!==undefined,proposedItems=fromModel?args.items:evidence.values.items;
   if(proposedItems!==undefined){
    if(!Array.isArray(proposedItems)||!proposedItems.length||proposedItems.length>PRODUCTS.length||proposedItems.some(x=>!x||!Number.isInteger(x.i)||!activeProduct(x.i)||!Number.isInteger(x.q)||x.q<1||x.q>30)||new Set(proposedItems.map(x=>x.i)).size!==proposedItems.length)return reject('Productos o cantidades inválidos');
    const proposed=canonicalCart(proposedItems),supported=evidencedCart(prior?.items,evidence),locallyExact=supported&&JSON.stringify(proposed)===JSON.stringify(supported);
    if(fromModel&&!locallyExact&&!semanticCartSupported(proposed,prior?.items,body))return reject('El carrito propuesto no coincide con productos y cantidades expresamente indicados. Pregunta cuál producto desea y cuántos.');
    v.items=proposed;
   }
   const deliveryValue=evidence.values.delivery??args.delivery;
   if(deliveryValue!==undefined){const value=typeof deliveryValue==='string'?phrase(deliveryValue):'';const type=({pickup:'pickup',recoger:'pickup',retiro:'pickup',para_recoger:'pickup','para recoger':'pickup',delivery:'delivery',domicilio:'delivery','a domicilio':'delivery',entrega:'delivery'})[value];if(!type||profile()[type]===false)return reject('Tipo de entrega no disponible. Usa pickup (recoger) o delivery (domicilio).');v.delivery=type;}
   // Personal values are recovered only by local validators from the original
   // WhatsApp message; they are never accepted back from the cloud model.
   for(const k of ['name','address','observations'])if(evidence.values[k]!==undefined){const value=evidence.values[k];if(typeof value!=='string'||!value.trim()||value.length>240)return reject('Dato inválido: '+k);v[k]=value.trim();}
   if(Object.hasOwn(args,'observations')){
    if(!supportedObservations(args.observations,prior?.notes||prior?.observations||'',body))return reject('Las observaciones deben conservar lo anterior y contener solo instrucciones expresas del cliente.');
    v.observations=args.observations.trim();
   }
   if(typeof v.address==='string'&&args.address===undefined){
    const split=splitEmbeddedContact(v.address,{needPhone:evidence.values.phone===undefined&&(!prior?.recipientPhone||pending.includes('phone')),needName:evidence.values.name===undefined&&(!prior?.recipientName||pending.includes('name'))});
    if(split){v.address=split.address;if(split.phone)evidence.values.phone=split.phone;if(split.name&&v.name===undefined)v.name=split.name;}
   }
   if(evidence.values.phone!==undefined){const phone=String(evidence.values.phone).replace(/[()\s+-]/g,'').replace(/^57(?=\d{10}$)/,'');if(!/^\d{10}$/.test(phone))return reject('Teléfono inválido');v.phone=phone;}
   const paymentValue=evidence.values.payment??args.payment;
   if(paymentValue!==undefined){const type=({cash:'cash',efectivo:'cash',transfer:'transfer',transferencia:'transfer',mixed:'mixed',mixto:'mixed',mixta:'mixed'})[typeof paymentValue==='string'?phrase(paymentValue):''];if(!type)return reject('Pago inválido. Usa cash, transfer o mixed.');v.payment=type;}
   if(!Object.keys(v).length)return reject('No encontré datos verificables para guardar. Pregunta únicamente lo que falta.');
   for(const k of ['mixedHint','mixedCashHint'])if(args[k]!==undefined&&(!Number.isSafeInteger(args[k])||args[k]<=0||args[k]>99999999))return reject('Monto inválido');
   // Use the original payment parser only as evidence for the model's chosen update.
   // A clearly specified transfer/cash amount must not be inverted by a tool argument.
   const transferEvidence=evidence.mixedHint??require('./order-interpreter').mixedHint(body),cashEvidence=evidence.mixedCashHint;
   let mixedHint=args.mixedHint,mixedCashHint=args.mixedCashHint;
   if(Number.isSafeInteger(transferEvidence)&&!Number.isSafeInteger(cashEvidence)){v.payment='mixed';mixedHint=transferEvidence;mixedCashHint=undefined;}
   else if(Number.isSafeInteger(cashEvidence)&&!Number.isSafeInteger(transferEvidence)){v.payment='mixed';mixedCashHint=cashEvidence;mixedHint=undefined;}
   else if(mixedHint!==undefined||mixedCashHint!==undefined){
    if(mixedHint!==undefined&&mixedCashHint!==undefined)return reject('Aclara el monto de uno de los dos medios');
    // Reuse previously validated amounts; never introduce an unsupported allocation.
    if(mixedHint!==undefined&&mixedHint!==prior?.mixedHint||mixedCashHint!==undefined&&mixedCashHint!==prior?.mixedCashHint)return reject('El monto y medio deben estar expresamente indicados por el cliente. Pregunta cuál parte transferirá.');
   }
   if(v.payment==='mixed'&&prior?.payment==='mixed'&&mixedHint===undefined&&mixedCashHint===undefined){mixedHint=prior.mixedHint;mixedCashHint=prior.mixedCashHint;}
   let o=draft();
   if(o&&!cancellableDraft(o))return reject('La solicitud ya no permite edición directa');
   if(!o)o=draftStore.begin(chat,alias,safe(m.pushName||'Cliente'));
   if(!draftFlow.apply(o,{values:v,invalid:[],explicitDelivery:!!v.delivery,mixedHint,mixedCashHint,itemMode:fromModel?null:evidence.itemMode,addItems:!fromModel&&evidence.addItems}))return reject('Cambio no permitido');
   o.stage='collect_details';o.stateRevision=(o.stateRevision||0)+1;trackDraft(o);save();
   const missing=draftFlow.missing(o),followUp=missing.length?draftFlow.prompt(o):o.delivery==='delivery'&&!o.deliveryPricingMode?'Compártenos tu ubicación fija desde WhatsApp para cotizar el domicilio.':'Ya tengo los datos necesarios. Continuemos con la revisión de tu pedido.';
   // The customer already saw a review and then changed something: show the updated review at once.
   if(priorStage==='accept_total'&&!missing.length&&o.items.length&&!o.items.some(x=>!activeProduct(x.i))&&(o.delivery==='pickup'||o.deliveryPricingMode)){
    await draftFlow.offer(s,o);sentByTool=true;
    return {ok:true,terminal:true,verifiedText:o.reviewSummary};
   }
   const changed=before?[['items',JSON.stringify(o.items||[])],['delivery',o.delivery],['name',o.recipientName],['phone',o.recipientPhone],['address',o.address],['payment',o.payment]].filter(([k,v])=>before[k]&&before[k]!==v&&!(k==='items'&&before.items==='[]')).map(([k])=>k):[];
   return {ok:true,draft:safeDraft(o),missing,followUp,changed};
  }
  if(tool==='review_order'){
   if(closed)return reject(service().message);
   const o=draft();
   if(o?.stage==='accept_total'&&o.reviewReady&&yes(phrase(body))&&!/[?¿]/.test(body))return reject('La revisión ya está entregada y el cliente confirmó. Usa confirm, no review_order.');if(!o||!o.delivery||draftFlow.missing(o).length)return reject('Faltan datos del pedido');
   if(o.delivery==='delivery'&&!o.deliveryPricingMode)return {ok:false,missing:['cotización del domicilio'],error:'Usa quote_delivery o receive_location.'};
   if(o.items.some(x=>!activeProduct(x.i)))return reject('Producto no disponible');
   await draftFlow.offer(s,o);sentByTool=true;
   return {ok:true,terminal:true,verifiedText:o.reviewSummary};
  }
  if(tool==='confirm'){
   if(closed)return reject(service().message);
   const o=draft();
   if(!o||o.stage!=='accept_total'||!safeModelConsent(body,{order:true})||!o.reviewReady||!currentConfirmation(m,o.offerAt,o.offerMessageId))return reject('Confirmación explícita de la revisión vigente requerida');
   await draftFlow.confirmReviewed(s,o,m);sentByTool=true;
   return {ok:true,terminal:true,verifiedText:'Revisión procesada por la función de confirmación original.'};
  }
  if(tool==='quote_delivery'||tool==='receive_location'){
   const o=draft();if(!o||o.delivery!=='delivery'||draftFlow.missing(o).length||o.deliveryPricingMode||!cancellableDraft(o))return reject('No existe domicilio pendiente de cotización');
   const manual=/^(?:sin ubicacion|no puedo (?:enviar|compartir)(?: la)? ubicacion|cotizacion manual)$/.test(phrase(body));
   if(tool==='receive_location'&&!content.locationMessage&&!manual)return reject('Se requiere ubicación real adjunta o solicitud explícita de cotización manual');
   if(o.stage!=='quote'){o.stage='location';o.autoQuoteOffered=deliveryMode()==='auto';trackDraft(o);save();}
   else if(tool==='receive_location'&&content.locationMessage){o.stage='location';o.autoQuoteOffered=deliveryMode()==='auto';save();}
   if(content.locationMessage||manual){if(o.stage!=='location')return reject('Cotización manual ya pendiente');await draftFlow.receiveLocation(s,o,content);sentByTool=true;return {ok:true,terminal:true,verifiedText:o.reviewSummary||'Cotización pendiente del encargado.'};}
   return {ok:true,terminal:true,verifiedText:o.stage==='quote'?'El encargado está revisando la tarifa.':'Compártenos tu ubicación fija desde WhatsApp para cotizar el domicilio.'};
  }
  if(tool==='set_mixed_amount'){
   const o=draft(),local=o&&autonomousPaymentAmount(body,'mixed_amount',total(o)),amount=local??args.amount;
   if(!o||o.stage!=='mixed_amount'||!Number.isSafeInteger(amount)||amount<=0||amount>=total(o))return reject('Indica cuánto transferirás: más de cero y menos que el total');
   if(local===null||args.amount!==undefined&&args.amount!==local){
    const proposed=local??args.amount;o.askTransfer={amount:proposed,total:total(o),at:Date.now(),offerId:null};save();
    return {ok:true,terminal:true,verifiedText:'¿Transfieres '+cop(proposed)+' y pagas '+cop(total(o)-proposed)+' en efectivo? Responde sí o dime el valor correcto.',transferProposal:true};
   }
   await draftFlow.setMixedAmount(s,o,String(amount));sentByTool=true;return {ok:true,terminal:true,verifiedText:'Monto registrado; comprobante pendiente.'};
  }
  if(tool==='decline_proposal'){
   const had=!!session.cancelProposal||!!draft()?.askTransfer;
   delete session.cancelProposal;if(draft())delete draft().askTransfer;save();
   return {ok:true,info:had?'Propuesta pendiente descartada; no se modificó ningún pedido ni pago.':'No había una propuesta pendiente.'};
  }
  if(tool==='answer_transfer_proposal'){
   const o=draft(),asked=o?.askTransfer;
   if(!o||!asked||o.stage!=='mixed_amount'||asked.total!==total(o)||Date.now()-asked.at>10*60000)return reject('No hay una propuesta de transferencia vigente');
   if(args.decision==='accept'){
    if(!safeModelConsent(body,{order:true})||!asked.offerId||!currentConfirmation(m,asked.at,asked.offerId))return reject('La aceptación debe corresponder a la propuesta vigente y no contener preguntas ni cambios');
    delete o.askTransfer;save();await draftFlow.setMixedAmount(s,o,String(asked.amount));sentByTool=true;return {ok:true,terminal:true,verifiedText:'Monto registrado; comprobante pendiente.'};
   }
   if(args.decision==='reject'){delete o.askTransfer;save();return {ok:true,terminal:true,verifiedText:'Entendido. ¿Cuánto vas a transferir? Indícame el valor en pesos.'};}
   if(args.decision==='correct'){
    const local=autonomousPaymentAmount(body,'mixed_amount',total(o)),amount=local??args.amount;
    if(!Number.isSafeInteger(amount)||amount<=0||amount>=total(o))return reject('Indica cuánto transferirás: más de cero y menos que el total');
    o.askTransfer={amount,total:total(o),at:Date.now(),offerId:null};save();return {ok:true,terminal:true,verifiedText:'¿Transfieres '+cop(amount)+' y pagas '+cop(total(o)-amount)+' en efectivo? Responde sí o dime el valor correcto.',transferProposal:true};
   }
   if(args.decision==='other')return {ok:true,info:'La propuesta de transferencia sigue pendiente. Atiende primero el mensaje actual sin registrar ningún monto.'};
   return reject('Decisión de transferencia inválida');
  }
  if(tool==='receive_proof'){
   const o=draft();if(!o||o.stage!=='proof'||(!content.imageMessage&&content.documentMessage?.mimetype!=='application/pdf'))return reject('Se requiere comprobante real adjunto y pago pendiente');
   await draftFlow.acceptProof(s,o,content,m.key?.id,m);sentByTool=true;return {ok:true,terminal:true,verifiedText:'Comprobante recibido; verificación bancaria pendiente.'};
  }
  if(tool==='set_cash_amount'){
   const o=draft(),local=o&&autonomousPaymentAmount(body,'cash',total(o)),amount=local??args.amount;if(!o||o.stage!=='cash'||!Number.isSafeInteger(amount)||amount<total(o)||amount>10000000)return reject('Indica con cuánto efectivo pagarás; no puede ser menor que el total');
   if(local!==null&&args.amount!==undefined&&args.amount!==local)return reject('El valor no coincide con lo escrito por el cliente; confirma el monto');
   o.cash=amount;save();await draftFlow.offer(s,o);sentByTool=true;return {ok:true,terminal:true,verifiedText:o.reviewSummary};
  }
  if(tool==='order_status'){
   const rows=ownedOrders();
   if(!args.id&&!draft()){
    const act=rows.filter(x=>x.stage==='confirmed'&&x.fulfillment!=='delivered');
    if(args.all||act.length>1){
     const list=(args.all?rows:act).slice(0,8);
     if(list.length)return {ok:true,terminal:true,verifiedText:(args.all?'Tus pedidos':'Tienes '+act.length+' pedidos activos')+':\n'+list.map(x=>'#'+x.id+' · '+(x.stage==='cancelled'?'Cancelado':status(x))+' · '+cop(total(x))+' · '+x.items.map(i=>i.q+' × '+(PRODUCTS[i.i]?.name||'Producto')).join(', ')).join('\n')+'\nDime el número del pedido si quieres el detalle.'};
    }
   }
   const o=args.id?rows.find(x=>x.id===String(args.id)):draft()?null:rows[0];
   if(!o){const d=args.id?null:draft();return {ok:true,terminal:true,verifiedText:d?'Tu solicitud todavía no es un pedido confirmado. '+paymentLabel(d)+'.':'No encuentro un pedido registrado para tu cuenta.'};}
   const labels={pending:'Pendiente',preparing:'En preparación',dispatched:'En reparto',delivered:'Entregado',cancelled:'Cancelado'};
   const p=customerOrder(o),payment=p.paymentStatus+(o.payment==='mixed'?' · Transferencia '+cop(p.transferAmount)+' · Efectivo '+cop(p.cashAmount):'');
   return {ok:true,terminal:true,verifiedText:'Pedido #'+o.id+' · '+(o.stage==='cancelled'?'Cancelado':p.status||labels[p.fulfillment])+'\n'+payment+'\nTotal: '+cop(p.total)};
  }
  if(tool==='send_menu'){await draftFlow.sendMenu(s,chat);sentByTool=true;return {ok:true,terminal:true,verifiedText:'Menú enviado.'};}
  if(tool==='handoff'){
   const rows=ownedOrders(),target=args.id?rows.find(o=>o.id===String(args.id)):draft()||rows.find(o=>o.stage==='confirmed'&&!['delivered'].includes(o.fulfillment));
   if(args.id&&!target)return reject('No encuentro ese pedido para tu cuenta');
   const o=target||draftStore.begin(chat,alias,safe(m.pushName||'Cliente'));
   await changeHuman(s,o,true,'customer',{...m.key,fromMe:false},body);
   return {ok:true,terminal:true,verifiedText:'Un encargado continuará atendiéndote. No hemos modificado ningún pedido registrado ni su valor.'};
  }
  if(tool==='repeat_order'){
   if(closed)return reject(service().message);
   if(!/\b(?:repetir|repite|mismo pedido|lo de siempre|lo mismo|igual al anterior|ultimo pedido)\b/.test(phrase(body))||/\bno (?:quiero |deseo )?repetir\b/.test(phrase(body)))return reject('Confirma que deseas repetir un pedido anterior');
   if(draft())return reject('Ya hay una solicitud abierta; no se sustituirá automáticamente');
   const rows=ownedOrders().filter(o=>o.stage==='confirmed'),prior=args.id?rows.find(o=>o.id===String(args.id)):rows[0];
   if(!prior||prior.items.some(x=>!activeProduct(x.i)))return reject('No hay un pedido anterior con todos sus productos disponibles');
   const o=draftStore.begin(chat,alias,safe(m.pushName||'Cliente'));
   if(!draftFlow.apply(o,{values:{items:prior.items.map(({i,q})=>({i,q}))},invalid:[]}))return reject('No se pudo preparar la solicitud');
   o.stage='collect_details';trackDraft(o);save();
   return {ok:true,draft:safeDraft(o),missing:draftFlow.missing(o)};
  }
  if(tool==='discard_draft'){
   const o=draft();if(!o||!safeModelConsent(body)||!cancelIntent(phrase(body))||!closeDraft(o,'customer'))return reject('No se puede cerrar sin una solicitud expresa de cancelación o con pago en curso');
   return {ok:true,terminal:true,verifiedText:'Solicitud cerrada. Los pedidos registrados se mantienen.'};
  }
  return reject('Herramienta no autorizada');
 };
 const execute=async(tool,args)=>{
  const result=await executeRaw(tool,args);
  if(result&&result.ok===false)logRejection({chat,stage:draft()?.stage||null,message:body,tool,args,error:result.error});
  return result;
 };
 const asked=draft()?.askTransfer;
 const pendingLocation=!!content.locationMessage&&!!draft()&&['location','quote'].includes(draft().stage);
 const pendingProof=draft()?.stage==='proof'&&(!!content.imageMessage||content.documentMessage?.mimetype==='application/pdf');
 // Safety net: a bare phone or name for a field the draft is waiting for is saved by the server itself
 // (local validators), so it survives even if the model is slow or skips the tool.
 {const o0=draft();
  if(o0&&!asked&&!pendingLocation&&!pendingProof&&cancellableDraft(o0)){
   const wanted=o0.editField?[o0.editField]:draftFlow.missing(o0);
   if(wanted.length){
    const ev=analyzeOrder(body,PRODUCTS,{pending:wanted}),found=Object.keys(ev.values);
    if(found.length&&found.every(k=>['name','phone'].includes(k))&&!ev.invalid.length){
     try{const r=await executeRaw('update_draft',{});if(r?.ok===true)savedFields=found;}catch{}
    }
   }
  }}
 const BRAIN_ON=brainOn;
 const stopAfter=(tool,r)=>BRAIN_ON&&tool==='update_draft'&&r.ok===true&&!BRAIN.isQuestionish(body)&&!session.cancelProposal&&!draft()?.askTransfer;
 const shapeReply=t=>{if(!BRAIN_ON)return t;if(BRAIN.claimsRegistration(t))return '';return (draft()||session.cancelProposal)?BRAIN.stripQuestions(t):t;};
 const collecting=o=>!!o&&['collect_details','choose_delivery'].includes(o.stage)&&!o.editField&&(!o.delivery||draftFlow.missing(o).length>0);
 const brainSend=async text=>{const sent=await s.sendMessage(chat,{text});session.history=[...(session.history||[]),{role:'user',text:String(body??'').normalize('NFC').slice(0,1500)},{role:'assistant',text}].slice(-24);save();return sent;};
 // Respuesta del cerebro TARS: avisa una vez, calla mientras llegan los datos, confirma correcciones y encadena el siguiente paso del POS.
 const brainCompose=async result=>{
  const b=session.brain??={},R=result.results||[],d=draft();
  if(!R.some(r=>r.tool==='off_topic'&&r.ok===true))b.offTopic=null;
  if(R.some(r=>r.mute))return {mute:true};
  if(sentByTool)return null;
  if(!d)return null;
  if(b.reuse&&b.reuse.draftId===d.id)return null;   // se está preguntando si se reutilizan los datos del pedido anterior
  if(result.quick&&!collecting(d)&&d.delivery){const next=d.delivery==='pickup'||d.deliveryPricingMode?'review_order':'quote_delivery';let r=null;try{r=await execute(next,{});}catch{}if(sentByTool)return null;if(r?.ok&&r.verifiedText)return {text:r.verifiedText};}
  if(!collecting(d))return result.quick?{text:draftFlow.prompt(d)}:null;
  const upd=R.filter(r=>r.tool==='update_draft'&&r.ok===true),changed=upd.flatMap(r=>r.changed||[]),saved=upd.length||savedFields.length?['x']:[];
  const usedInfo=R.some(r=>r.ok===true&&typeof r.info==='string'),hasSay=R.some(r=>r.ok===true&&r.terminal&&typeof r.verifiedText==='string'&&r.verifiedText)||R.some(r=>r.tool==='update_draft'&&r.ok===false);   // una escritura rechazada se explica, no se calla
  const decision=BRAIN.collectDecision(session,{draftId:d.id,missing:[...(d.delivery?[]:['delivery']),...draftFlow.missing(d)],saved,changed,usedInfo,hasSay,deliveryKnown:!!d.delivery});
  const prompt=draftFlow.prompt(d),base=result.quick?'':result.text;
  if(!decision)return null;
  if(decision.mode==='silent')return {mute:true};
  if(decision.mode==='announce')return {text:[base,prompt].filter(Boolean).join('\n\n')};
  if(decision.mode==='ack')return {text:[base,BRAIN.ackChanged(changed,{delivery:d.delivery,name:d.recipientName,phone:d.recipientPhone,address:d.address,payment:d.payment}),prompt].filter(Boolean).join('\n')};
  if(decision.mode==='note')return {text:[base,'¿Deseas continuar con tu pedido?\n'+prompt].filter(Boolean).join('\n\n')};
  return null;
 };
 if(BRAIN_ON&&!content.locationMessage&&!content.imageMessage&&!content.documentMessage){
  const plain=String(body??''),br=session.brain??={},d0=draft();
  if(d0)trackDraft(d0);   // cada mensaje del cliente reinicia los 5 minutos del recordatorio
  const resumeLabels=o=>[...(!o.delivery?['Tipo de entrega']:[]),...draftFlow.missing(o).map(k=>({items:'Tu pedido (producto y cantidad)',address:'Dirección',phone:'Teléfono',payment:'Forma de pago',name:'Nombre de quien recibe'})[k]),...(o.stage==='location'?['Ubicación de WhatsApp para cotizar el domicilio']:[])];
  if(d0&&br.reuse&&br.reuse.draftId===d0.id){
   const base=draftStore.get(br.reuse.orderId),answer=BRAIN.parseReuseAnswer(plain),yesFirst=BRAIN.startsWithYes(plain);delete br.reuse;
   const copy=()=>{
    if(!base)return;
    Object.assign(d0,{recipientName:base.recipientName,recipientPhone:base.recipientPhone,delivery:base.delivery,payment:base.payment});
    if(base.delivery==='delivery'){Object.assign(d0,{address:base.address,coords:base.coords?{...base.coords}:base.coords,km:base.km,routeProvider:base.routeProvider,deliverySurcharge:base.deliverySurcharge||0,deliveryPricingMode:base.deliveryPricingMode,quoteAddress:base.quoteAddress,deliveryFee:base.chargeFee||base.deliveryFee||0});}
    d0.stage='collect_details';d0.stateRevision=(d0.stateRevision||0)+1;trackDraft(d0);save();
   };
   if(answer==='same'||answer===null&&yesFirst){
    copy();
    if(answer==='same'){
     if(!draftFlow.missing(d0).length&&d0.delivery&&(d0.delivery==='pickup'||d0.deliveryPricingMode)){await execute('review_order',{});if(!sentByTool)await brainSend(draftFlow.prompt(d0));else{session.history=[...(session.history||[]),{role:'user',text:plain.slice(0,1500)}].slice(-24);save();}}
     else await brainSend(draftFlow.prompt(d0));
     return true;
    }
   }else if(answer==='different'){await brainSend('Listo, dime los datos del pedido nuevo.\n\n'+draftFlow.prompt(d0));return true;}
   save();
  }else if(d0&&br.resume&&br.resume.draftId===d0.id){
   const answer=BRAIN.parseResumeAnswer(plain);delete br.resume;
   if(answer==='continue'){trackDraft(d0);await brainSend('Perfecto, continuemos con tu pedido.\n\n'+draftFlow.prompt(d0));return true;}
   if(answer==='new'){
    const had={name:d0.recipientName,phone:d0.recipientPhone};closeDraft(d0,'replaced');
    const nd=draftStore.begin(chat,alias,safe(m.pushName||'Cliente'));if(had.name)nd.recipientName=had.name;if(had.phone)nd.recipientPhone=had.phone;nd.stage='choose_delivery';trackDraft(nd);save();
    await brainSend('Listo, empecemos una orden nueva.'+(had.name||had.phone?' Conservé tu '+[had.name&&'nombre',had.phone&&'teléfono'].filter(Boolean).join(' y ')+'.':'')+'\n\n'+draftFlow.prompt(nd));return true;
   }
   save();
  }else if(d0&&dataCaptureDraft(d0)&&idleMs>=RESUME_MS&&!Object.keys(analyzeOrder(plain,PRODUCTS,{pending:draftFlow.missing(d0)}).values||{}).length&&!BRAIN.isGreeting(plain)||d0&&dataCaptureDraft(d0)&&idleMs>=RESUME_MS&&BRAIN.isGreeting(plain)){
   br.resume={draftId:d0.id,at:Date.now()};save();
   const lines=[d0.items.length?d0.items.map(i=>i.q+' × '+(PRODUCTS[i.i]?.name||'Producto')).join(', '):'(todavía sin productos)',d0.delivery?'Entrega: '+(d0.delivery==='delivery'?'A domicilio'+(d0.address?' ('+d0.address+')':''):'Recoger en nuestro punto'):null,d0.recipientName?'Nombre: '+d0.recipientName:null,d0.recipientPhone?'Teléfono: '+d0.recipientPhone:null,d0.payment?'Pago: '+({cash:'Efectivo',transfer:'Transferencia',mixed:'Mixto'})[d0.payment]:null].filter(Boolean);
   await brainSend('¡Hola de nuevo! Hace '+BRAIN.humanAgo(idleMs)+' hiciste una solicitud:\n'+lines.join('\n')+'\n\nPero faltaron estos datos:\n'+resumeLabels(d0).map(x=>'* '+x).join('\n')+'\n\n¿Deseas continuar con esta solicitud o prefieres hacer una orden nueva?');return true;
  }
  if(!draft()&&BRAIN.isGreeting(plain)){
   (session.brain??={}).offTopic=null;
   const last=ownedOrders()[0];
   await brainSend(BRAIN.welcome({business:profile().name,name:last?.recipientName,seed:(session.history||[]).length+[...chat].reduce((a,ch)=>a+ch.charCodeAt(0),0),now:Date.now(),open:!closed,closedText:closed?service().message:''}));
   return true;
  }
  if(BRAIN.isPureYes(plain)){
   const tool=draft()?.stage==='accept_total'&&draft()?.reviewReady===true?'confirm':session.cancelProposal?'confirm_cancel_order':null;
   if(tool){
    (session.brain??={}).offTopic=null;let r=null;try{r=await execute(tool,{});}catch{}
    if(r?.ok===true&&(sentByTool||r.verifiedText)){if(!sentByTool)await brainSend(r.verifiedText);else{session.history=[...(session.history||[]),{role:'user',text:String(body??'').slice(0,1500)}].slice(-24);save();}return true;}
   }
  }
 }
 const offeredTools=pendingLocation?{receive_location:tools.receive_location}:pendingProof?{receive_proof:tools.receive_proof}:{...tools,...(asked?transferTool:{}),...(asked||session.cancelProposal?declineTool:{})};
 const safeIncoming=String(body??'').normalize('NFC').slice(0,1500),safeHistory=(session.history||[]).slice(-12).map(x=>({role:x.role==='assistant'?'assistant':'user',text:String(x.text??'').slice(0,1500)}));
 const directTool=pendingLocation?'receive_location':pendingProof?'receive_proof':undefined;
 const result=await runAgent({intelligence,kind:'pos',scope:chat,message:(content.locationMessage?'[Ubicación adjunta] ':content.imageMessage?'[Imagen adjunta] ':content.documentMessage?'[Documento adjunto] ':'')+safeIncoming,history:safeHistory,state,tools:offeredTools,execute,directTool,stopAfter,shapeReply});
 const providerFailed=!sentByTool&&!result.results.length&&/^No pude completar la consulta/.test(result.text)&&!!draft();
 if(providerFailed)result.text='No pude procesar ese mensaje ahora. Tu solicitud sigue abierta y lo que ya me diste está guardado.\n'+stagePrompt(draft());
 let muted=false;
 if(BRAIN_ON&&!providerFailed){const out=await brainCompose(result);if(out?.mute)muted=true;else if(out?.text)result.text=out.text;else if(result.quick&&!result.text)muted=!draft();}
 let sent;if(!sentByTool&&!muted)sent=await s.sendMessage(chat,{text:result.text});
 if(sent?.key?.id&&draft()?.askTransfer&&!draft().askTransfer.offerId&&result.results.some(row=>row.ok&&row.transferProposal)){draft().askTransfer.offerId=sent.key.id;save();}
 session.history=[...(session.history||[]),{role:'user',text:safeIncoming},...(muted?[]:[{role:'assistant',text:result.text}])].slice(-24);
 session.fails=result.results.some(row=>row.ok===false||(row.ok!==true&&row.error))?(session.fails||0)+1:0;save();
 if(session.fails>=3){session.fails=0;save();try{const handoff=await execute('handoff',{});if(handoff.ok&&handoff.verifiedText)await s.sendMessage(chat,{text:handoff.verifiedText});}catch{}}
 console.log(JSON.stringify({autonomousToolResults:result.results.map(({tool,ok,error})=>({tool,ok,error}))}));
 return true;
}

let chain=Promise.resolve();async function handle(m,s,body){let chat=m.key?.remoteJid;if(!chat)return false;if(chat.endsWith('@g.us'))return groupHandle(m,s,body);if(!(/@(?:s\.whatsapp\.net|lid)$/.test(chat)))return false;let own=!!m.key.fromMe;let selfIds=[s.user?.id,s.user?.lid].map(jidNorm).filter(Boolean);let self=[chat,m.key.remoteJidAlt].map(jidNorm).some(j=>selfIds.includes(j));const alias=inboundAlias(m.key,chat);
const matches=own?[]:draftStore.all().filter(o=>sameCustomer(o,chat,alias));
const drafts=matches.filter(o=>!['confirmed','cancelled'].includes(o.stage)&&db.active[o.chat]===o.id);
let active=draftStore.get(db.active[chat])||drafts.find(o=>o.chat===alias)||drafts[0];
if(!own&&drafts.length>1&&!drafts.every(o=>o.id===active?.id)){
 await s.sendMessage(chat,{text:'Hay varias solicitudes abiertas. Pide atención humana para revisar la correcta.'});return true;
}
const humanKey=humanChats()[chat]?chat:Object.keys(humanChats()).find(k=>own?sameCustomer(draftStore.get(humanChats()[k].order),chat,null):matches.some(o=>o.id===humanChats()[k].order));
let raw=customerContent(m);if(raw===null)return false;body=raw;let t=norm(body),cmd=t.split(/\s+/)[0];let admin=own&&self&&['!pos','!posdemo','!pospedidos','!posprecio','!posdomicilio','!pospago','!posgrupo','!posreimprimir','!poshumano','!posretomar'].includes(cmd);if(!admin){if(own&&humanKey&&!self){const h=humanChats()[humanKey];humanReplied(h);h.at=Date.now();inboxLog(h,'out',body||'[Archivo multimedia]',m.key.id);save();return true;}if(own&&!(self&&active?.test))return false;if(!own&&((!db.enabled&&service().open)||active?.test))return false;if(own&&t.startsWith('!')&&!['!pedido','!poscancelar'].includes(cmd))return false;}
let stamp=Number(m.messageTimestamp);if(stamp&&Date.now()/1000-stamp>600)return true;let mk=m.key.id?(active?.chat||draftStore.get(humanChats()[humanKey]?.order)?.chat||chat)+'|'+m.key.id:null;if(mk&&seen.has(mk))return true;remember(mk);if(!own&&!admin&&autonomousLab&&!/^1000000000[1-9]@lid$/.test(chat))return autonomousPOS(m,s,body,chat,alias);if(!own&&await captureDeliveryIncoming(s,chat,m,body,matches,humanChats()[humanKey||chat]))return true;if(!own&&await captureLocationChange(s,chat,m,body,matches,humanChats()[humanKey||chat]))return true;if(!own&&await acceptAssistedChange(s,chat,m,body,matches,humanChats()[humanKey||chat]))return true;if(!admin&&(!own||(own&&self&&active?.test&&draftStore.get(humanChats()[chat]?.order)?.test))&&await humanIncoming(m,s,humanKey||chat,body))return true;if(!own&&!admin&&autonomousLab)return autonomousPOS(m,s,body,chat,alias);let turnPlan=null,agentPlan=null;
const router=createTurnRouter(intelligence,'pos',{scope:active?.chat||chat,stage:active?.stage||'idle',media:mediaKind(msgContent(m)||{}),test:own||admin||!!active?.test});
async function askAI(control=false){if(agentPlan)return null;turnPlan=await router.ask(body,{control});if(turnPlan)s=conversationSocket(s,[chat,active?.chat],turnPlan);return turnPlan;}
try{
const send=(j,text)=>s.sendMessage(j,{text});const reply=text=>send(chat,text);
const speech=commercialSpeech(body);
const explicitChangeRequest=/^puedo pedir (?:cambiar|modificar|corregir)\b/.test(phrase(body));
const abandonEdit=active?.stage==='editing_details'&&cancelsEdit(body);
if(!own&&!agentOnly&&speech!=='statement'&&!explicitChangeRequest&&!abandonEdit){
 if(speech==='withdrawal'&&active?.cancelRequested){delete active.cancelRequested;save();}
 await reply(speech==='withdrawal'?'De acuerdo, mantenemos los datos actuales.':'Puedes solicitar el cambio de forma explícita. Tu pedido se mantiene.');
 return true;
}const ownerJid=jidNorm(s.user?.id||s.user?.lid);const notice=async text=>{const dest=db.adminGroup||ownerJid;if(dest)try{await send(dest,text);}catch(e){console.error('[POS aviso]',e.message);}};
function begin(test){if(!test){const draft=draftStore.begin(chat,alias,safe(m.pushName||'Cliente'));save();return draft;}let id=String(db.next++).padStart(4,'0');let o={id,chat,whatsappAlias:inboundAlias(m.key,chat),name:safe(m.pushName||'Cliente'),test,stage:'items',items:[],deliveryFee:0,createdAt:Date.now()};db.orders[id]=o;db.active[chat]=id;save();return o;}
const payPrompt=o=>(o.routeProvider==='geoapify'&&Number.isFinite(o.km)?`📍 Distancia por carretera: ${o.km.toFixed(2).replace('.',',')} km\nRuta: Geoapify (https://www.geoapify.com/) · © OpenStreetMap contributors (https://www.openstreetmap.org/copyright)\n\n`:'')+summary(o)+'\n\n¿Cómo deseas pagar?\n1. Efectivo\n2. Transferencia\n3. Mixto';
async function payment(o){await offer(s,o);}
async function startPayment(o){o.stage='payment';o.customerAcceptedAt=Date.now();save();await send(o.chat,'¡Perfecto! ¿Cómo deseas pagar?\n1. Efectivo\n2. Transferencia\n3. Mixto');await notice(`🟢 ${o.test?'[PRUEBA] ':''}Pedido #${o.id}: cliente aceptó el total. Pendiente de completar el pago.`);}
async function finalize(o){await finalizeOrder(s,o);}
if(admin){let a=t.split(/\s+/);if(cmd==='!pos'){if(a[1]==='on'||a[1]==='off'){if(DYNAMIC&&a[1]==='on'&&!activeCount()){await reply('Añade productos primero.');return true;}db.enabled=a[1]==='on';save();}await reply(`POS comercial: ${db.enabled?'ACTIVO':'INACTIVO'}. !pos on / !pos off. !posdemo para prueba.`);return true;}
if(cmd==='!posgrupo'){await reply(db.adminGroup?'Grupo administrativo vinculado.':'Crea un grupo privado y escribe !posgrupo dentro del grupo desde esta misma cuenta.');return true;}
if(cmd==='!posdomicilio'){
  const mode=a[1];
  if(a.length>2 || (mode && !['auto','manual','estado'].includes(mode))){await reply('Uso: !posdomicilio auto | manual | estado');return true;}
  if(mode==='auto' && !routingConfigured()){await reply('No se puede activar: falta la clave Geoapify.');return true;}
  if(mode==='auto'||mode==='manual'){setDeliveryMode(mode);}
  await reply('Domicilios: '+(deliveryMode()==='auto'?'AUTOMATICO (Geoapify y tarifas dinamicas)':'MANUAL (precio asignado por encargado)')+'\n!posdomicilio auto / manual / estado');return true;
}
// PAICHIN_HUMAN_DEMO_V311
if(cmd==='!posdemo'){
  const mode=a[1]||'';
  if(a.length>2||!['','humano','salir'].includes(mode)){await reply('Usa !posdemo, !posdemo humano o !posdemo salir.');return true;}
  const h=humanChats()[chat];
  if((active&&!active.test)||(h&&!draftStore.get(h.order)?.test)){await reply('Hay una conversación real en este chat. No se modificó.');return true;}
  if(mode==='humano'&&!db.adminGroup){await reply('Primero vincula el grupo administrativo con !posgrupo dentro del grupo.');return true;}
  if(mode==='salir'){
    if(active?.test){active.stage='cancelled';delete db.active[chat];}
    if(h){delete humanChats()[chat];}
    save();if(h)await adminNotice(s,`[PRUEBA] Atención #${h.order} finalizada: salida de la demostración.`);
    await reply('[PRUEBA] Demostración cerrada.');return true;
  }
  if(active?.test){active.stage='cancelled';delete db.active[chat];}
  if(h){delete humanChats()[chat];}
  save();if(h)await adminNotice(s,`[PRUEBA] Atención #${h.order} finalizada: nueva demostración.`);
  const demo=begin(true);
  if(mode==='humano'){await changeHuman(s,demo,true,'customer',m.key,body);await reply('[PRUEBA] Solicitud enviada al grupo. Cita la alerta con Sí; luego escribe aquí como cliente.');}
  else await reply('[PRUEBA - imprime recibo real si confirmas un pedido]\n'+menu()+'\n\nPara probar atención humana escribe: Quiero hablar con una persona. Para salir: !posdemo salir.');
  return true;
}
if(cmd==='!pospedidos'){let rows=Object.values(db.orders).slice(-15).reverse().map(o=>`#${o.id} ${o.test?'PRUEBA ':''}${o.stage} ${cop(total(o))} ${o.printStatus||''}${o.stage==='quote'?' | '+o.address:''}`);await reply(rows.join('\n')||'No hay pedidos.');return true;}
let o=draftStore.get(adminReference(a[1]));if(!o){await reply('Pedido no encontrado.');return true;}
if(cmd==='!posprecio'){let fee=money(a.slice(2).join(' '));if(o.stage!=='quote'||fee==null){await reply('Uso: !posprecio ID VALOR (pedido esperando cotización)');return true;}o.deliveryFee=fee;o.routeProvider=null;o.deliverySurcharge=0;o.deliveryPricingMode='manual';await payment(o);if(chat!==o.chat)await reply('Cotización enviada.');return true;}
if(cmd==='!pospago'){if(o.stage==='verify_transfer'&&o.proof){await verifyNew(s,o);await reply('Pago verificado.');return true;}if(o.stage!=='confirmed'||!hasTransfer(o)||!o.proof){await reply('No hay transferencia pendiente en ese pedido.');return true;}if(!o.verified){o.verified=true;save();if(o.engine!=='runtime')await send(o.chat,`✅ Pago del pedido #${o.id} verificado.`);}await reply('Pago marcado como verificado.');return true;}
if(cmd==='!poshumano'||cmd==='!posretomar'){if(o.test){await reply('No aplica a pedidos de prueba.');return true;}await changeHuman(s,o,cmd==='!poshumano','owner');await reply(cmd==='!poshumano'?'Atención humana activa para #'+o.id:'Atención automática reanudada para #'+o.id);return true;}
if(cmd==='!posreimprimir'){if(printerMode()==='off'){await reply('Activa impresión manual o automática primero');return true;}if(o.stage!=='confirmed'){await reply('Pedido no confirmado.');return true;}if(DYNAMIC&&(o.test||o.printStatus==='sending'||Date.now()-(o.lastReprintAt||0)<5000)){await reply('Impresión de prueba o reciente; revisa antes de repetir.');return true;}o.lastReprintAt=Date.now();o.printStatus='sending';recordPrint(o,'sending','copy');save();try{await print(renderReceipt(o,true,false,profile()),{kind:'copy',id:String(o.id)});o.printStatus='sent';recordPrint(o,'sent','copy');save();await reply('Copia enviada.');}catch(e){o.printStatus='uncertain';recordPrint(o,'uncertain','copy');save();await reply('Impresión no confirmada: '+e.message);}return true;}}
// Intelligence is the sole dialogue entry point when enabled. The existing
// order engine is a tool, and receives only the original data or a canonical
// read-only operation chosen by the agent.
if(!own&&!admin&&!active?.test&&RUNTIME_ON()){
 const content=msgContent(m)||{},kind=mediaKind(content);
 if(kind==='text'||kind==='audio'||kind==='image'||content.locationMessage||kind==='document'&&content.documentMessage?.mimetype==='application/pdf')
  return getRuntimeBridge().turn(m,s,body,chat,alias,{content,kind,begin,hasHuman:!!humanKey});
 // Cualquier otro tipo (video, sticker, contacto, documento que no es PDF): también responde el runtime, nunca el flujo anterior.
 if(!humanKey)await getRuntimeBridge().unsupported(s,chat);
 return true;
}
if(!own&&!admin&&!active?.test){
 const media=msgContent(m),kind=mediaKind(media);
 const unsupported=kind==='audio'||kind==='other'||kind==='document'&&media.documentMessage?.mimetype!=='application/pdf'||(kind==='image'||kind==='document')&&active?.stage!=='proof';
 if(unsupported){
  const target=active||begin(false);
  await changeHuman(s,target,true,'customer',{...m.key,fromMe:false},body|| (kind==='audio'?'[Nota de voz: revisar en WhatsApp]':'[Adjunto: revisar en WhatsApp]'));
  await reply('Un encargado revisará tu archivo en WhatsApp y continuará atendiéndote.');
  return true;
 }
}
if(!own&&!admin&&!active?.test&&agentOnly&&!intelligence.enabled?.()&&mediaKind(msgContent(m))==='text'&&humanIntent(phrase(body))){
 const target=active||matches.filter(o=>o.stage==='confirmed'&&o.fulfillment!=='delivered').sort((a,b)=>(b.confirmedAt||0)-(a.confirmedAt||0))[0]||begin(false);
 await changeHuman(s,target,true,'customer',{...m.key,fromMe:false},body);
 await reply('Un encargado continuará atendiéndote por este chat.');
 return true;
}
if(!own&&!admin&&!active?.test&&agentOnly&&(!intelligence.enabled?.()||typeof intelligence.agentTurn!=='function')){intelligence.noteEvent?.('pos','disabled');await reply(UNAVAILABLE);return true;}
// In live business-agent mode the model owns every supported conversational
// turn. Legacy phrase routers below remain only as a compatibility fallback
// for installations where the autonomous tool agent is unavailable.
if(!own&&!admin&&!active?.test&&agentOnly&&(intelligence.autonomousEnabled?.('pos')===true||NO_LEGACY()))return autonomousPOS(m,s,body,chat,alias);
if(!own&&!admin&&!active?.test&&mediaKind(msgContent(m))==='text'&&humanIntent(phrase(body))){
 const target=active||matches.filter(o=>o.stage==='confirmed'&&o.fulfillment!=='delivered').sort((a,b)=>(b.confirmedAt||0)-(a.confirmedAt||0))[0]||begin(false);
 await changeHuman(s,target,true,'customer',{...m.key,fromMe:false},body);
 await reply('Un encargado continuará atendiéndote por este chat.');
 return true;
}
// Safety controls tied to an existing draft are local state transitions. They
// do not generate a second conversational answer; the AI remains the sole
// natural-language dialogue owner for messages that are not clear workflow
// data or an explicit destructive control.
if(!own&&!admin&&!active?.test&&mediaKind(msgContent(m)||{})==='text'){
 const cancelText=phrase(body);
 if(active&&cancellableDraft(active)&&draftTimers()[active.id]?.state==='sent'&&simpleDecline(cancelText)){
  closeDraft(active,'customer-declined');await reply('Entendido, cerramos tu solicitud. Gracias por contactarnos. 😊');return true;
 }
 if(active&&cancellableDraft(active)&&draftTimers()[active.id]?.state==='sent'&&/^(?:si|si gracias|si por favor|continuar|quiero continuar)$/.test(cancelText)){
  await reply('¡Perfecto! Continuemos. '+stagePrompt(active));return true;
 }
 const explicitCancel=cancelIntent(cancelText)||(active?.stage==='accept_total'&&cancelText==='3');
 if(active?.cancelRequested){
  if(yes(cancelText)&&!/[?¿]/.test(body)&&cancellableDraft(active)&&active.cancelRequested?.revision===active.stateRevision){
   closeDraft(active,'customer-cancel');await reply('Entendido, cerramos tu solicitud. No se registró ningún cobro.');return true;
  }
  if(no(cancelText)){delete active.cancelRequested;save();await reply('De acuerdo, mantengo mi solicitud. '+stagePrompt(active));return true;}
  if(explicitCancel){delete active.cancelRequested;save();}
  else {await reply('Responde sí para cancelar o no para mantener la solicitud.');return true;}
 }
 if(explicitCancel&&active&&cancellableDraft(active)){
  const sent=await reply('¿Seguro que deseas cancelar el pedido completo? Responde sí o no.');
  active.cancelRequested={at:Date.now(),id:sent?.key?.id||null,revision:active.stateRevision};save();return true;
 }
}
// Clear, machine-validated workflow values are executed locally. Everything
// else reaches the AI with its complete natural wording, so this is not a
// phrase allowlist and cannot produce a second bot response.
if(!own&&!admin&&!active?.test&&draftStore.isDraft(active)){
 const content=msgContent(m)||{},n=phrase(body),details=analyzeOrder(body,PRODUCTS);
 const transactionalStage=['choose_delivery','collect_details','editing_details','accept_total','cash','mixed_amount','location','proof','verify_transfer'].includes(active.stage);
 const structured=Object.keys(details.values||{}).length>0||!!details.clear?.length||!!details.itemMode||yes(n)||/^(?:1|2|3|si|sí|no|exacto|recoger|domicilio|a domicilio|sin ubicacion|sin ubicación)$/i.test(String(body).trim());
 const mediaTransaction=!!content.locationMessage||!!content.imageMessage||content.documentMessage?.mimetype==='application/pdf';
 const transactionWords=/^(?:quiero|deseo|necesito|confirmo|confirmar|cambiar|modificar|corregir|cancelar|anular|retirar|eliminar|dejar|por favor|si|sí|1|2|3|exacto)\b/i.test(n);
 if(transactionalStage&&(structured||mediaTransaction||transactionWords))return draftFlow.handle(s,active,body,content,m.key.id,m);
 if(/^(?:pero )?(?:ya te di|ya envie|ya te envie|ya mande|ya te mande) (?:los datos|esa informacion|la informacion|todo)$/.test(n)){
  await reply('Conservo los datos válidos que ya enviaste. '+stagePrompt(active));return true;
 }
 if(/^(?:ok|okey|okay|vale|listo|entendido)$/.test(n)){
  await reply(stagePrompt(active));return true;
 }
}
if(!own&&!admin&&!active?.test&&intelligence.enabled?.()&&typeof intelligence.agentTurn==='function'){
 const n=phrase(body),kind=mediaKind(msgContent(m)||{}),past=matches.filter(o=>o.stage==='confirmed').sort((a,b)=>(b.confirmedAt||0)-(a.confirmedAt||0)),open=past.filter(o=>o.fulfillment!=='delivered'),prior=past.find(o=>o.fulfillment==='delivered');
 const dialogueSessions=db.agentDialogue??={},dialogue=dialogueSessions[chat]??={};db.agentDialogue=dialogueSessions;dialogueSessions[chat]=dialogue;
 const pendingFollowUp=dialogue.followUp&&Date.now()-dialogue.followUp.at<=10*60000?dialogue.followUp:null;
 if(dialogue.followUp&&!pendingFollowUp){delete dialogue.followUp;save();}
 const scopeReply='Puedo ayudarte con el menú, los productos, los precios, los pedidos, los pagos y las entregas del negocio. ¿Qué deseas consultar?';
 const currentStatus=()=>{const target=open[0]||past[0];return target?'Tu pedido #'+target.id+': '+status(target)+'.'+queueText(target):readOrderStatus(chat,alias);};
 // Exact read-only and courtesy intents run locally. Menu routing is checked
 // before the scope guard so a business question can never be rejected.
 if(agentOnly&&kind==='text'&&menuIntent(n)){await draftFlow.sendMenu(s,chat,active);return true;}
 if(agentOnly&&kind==='text'&&!active&&greeting(n)){
  await reply('¡Hola'+(dialogue.preferredName?', '+dialogue.preferredName:'')+'! 👋 ¿Te gustaría conocer nuestro menú o realizar un pedido?');return true;
 }
 if(agentOnly&&kind==='text'&&!active&&(thanks(n)||farewell(n)||declinePurchase(n))){
  await reply(farewell(n)||declinePurchase(n)?'Con gusto. Que tengas un excelente día. 😊':'¡Con mucho gusto! 😊');return true;
 }
 const explicitName=preferredNameFrom(body);
 const pendingName=pendingFollowUp?.intent==='NAME'&&String(body||'').trim().match(/^([\p{L}][\p{L} .'’-]{0,39}?)(?:\s+por favor)?[.!]?$/u)?.[1]?.trim();
 if(agentOnly&&kind==='text'&&!active&&(explicitName||pendingName)){
  const candidate=(explicitName||pendingName).replace(/\s+/g,' ');
  if(candidate.length>=2&&candidate.length<=40){dialogue.preferredName=candidate;delete dialogue.followUp;save();await reply('¡Mucho gusto, '+candidate+'! 👋 Lo recordaré para atenderte en este chat.');return true;}
 }
 if(agentOnly&&kind==='text'&&!active&&/^(?:sabes )?(?:como me llamo(?: yo)?|cual es mi nombre)$/.test(n)){
  if(dialogue.preferredName)await reply('Sí, prefieres que te llame '+dialogue.preferredName+'.');
  else{dialogue.followUp={intent:'NAME',at:Date.now()};save();await reply('Todavía no tengo un nombre preferido guardado. ¿Cómo te gustaría que te llame?');}
  return true;
 }
 const definition=definitionQuestion(n);
 if(agentOnly&&kind==='text'&&definition){await reply(DEFINITION_REPLIES.get(definition[1])||scopeReply);return true;}
 if(agentOnly&&kind==='text'&&!active&&outsideScopeQuestion(body,n)){await reply(scopeReply);return true;}
 if(agentOnly&&kind==='text'&&open.length&&deliveryEtaIntent(n)){
  dialogue.followUp={intent:'STATUS',at:Date.now()};save();
  await reply(currentStatus()+'\nNo tengo un tiempo exacto de llegada verificado. No necesitas enviar nuevamente tu ubicación para consultar este pedido.');return true;
 }
 if(agentOnly&&kind==='location'&&!active&&open.length){
  await reply(currentStatus()+'\nRecibí una ubicación, pero no modificaré la entrega de un pedido confirmado sin una solicitud explícita. Para cambiar la dirección, pide ayuda a un encargado.');return true;
 }
 if(agentOnly&&kind==='text'&&pendingFollowUp?.intent==='STATUS'&&yes(n)&&!/[?¿]/.test(body)){
  delete dialogue.followUp;save();await reply(currentStatus());return true;
 }
 const inquiry=n.match(/^(.+?)(?:\s+#?(\d{1,12}))?$/);
 const query=inquiry?.[1]||'';
 const paymentQuestion=/^(?:mi pago|mi transferencia|estado (?:de mi|del) pago|(?:ya )?(?:verificaron|confirmaron|recibieron) (?:mi|el|la) (?:pago|transferencia)|(?:mi pago|mi transferencia|el pago|la transferencia) (?:ya )?(?:esta|fue|quedo) (?:verificad[oa]|confirmad[oa]|aprobad[oa]))$/.test(query);
 if(agentOnly&&kind==='text'&&(statusIntent(query)||paymentQuestion)){
  const {verifiedRead}=require('./autonomous-agent');
  await reply(await verifiedRead(intelligence,'pos',()=>readOrderStatus(chat,alias,inquiry[2])));
  return true;
 }
 if(agentOnly&&kind==='text'){
  const {verifiedRead,publicInfoQuestion,publicInfoAnswer}=require('./autonomous-agent');
  if(/^(?:horarios?(?: de atencion)?|(?:a )?que hora (?:abren|cierran)|cual es (?:su|el) horario)$/.test(n)){
   await reply(await verifiedRead(intelligence,'pos',()=>{
    const hours=profile().hours?.trim();
    return hours?'Horario publicado: '+hours:'No tengo un horario publicado. Puedes consultar al encargado.';
   },false,'business_hours'));
   return true;
  }
  const publicField=publicInfoQuestion(n);
  if(publicField){
   await reply(await verifiedRead(intelligence,'pos',()=>publicInfoAnswer(profile(),publicField),false,'business_public_info'));
   return true;
  }
  if(/^(?:inventario|stock|existencias|(?:cuantas|cuantos) unidades (?:hay|tienen))$/.test(n)){
   await reply(await verifiedRead(intelligence,'pos',()=>service().open?
    'No tengo cantidades de inventario verificadas. Puedes consultar al encargado.\n'+menu():service().message,false,'product_catalog'));
   return true;
  }
  // Menu requests stay inside the AI planner. The catalog is sent only when
  // the planner selects MENU, through the verified send_menu tool below.
  if(humanIntent(n)){
   await changeHuman(s,active||open[0]||begin(false),true,'customer',m.key,body);
   intelligence.noteRoute?.('pos','local');
   await reply('Un encargado continuará atendiéndote por este chat.');
   return true;
  }
 }
 const evidence=analyzeOrder(body,PRODUCTS);
 const mentionsCatalog=PRODUCTS.some(p=>p?.active!==false&&p?.name&&n.includes(phrase(p.name)));
 if(agentOnly&&kind==='text'&&!active&&!open.length&&!businessSignal(n)&&!mentionsCatalog&&!Object.keys(evidence.values).length&&!newOrderIntent(n)&&!humanIntent(n)){
  await reply(scopeReply);return true;
 }
 // Exact reads and validated workflow inputs were handled above. Remaining
 // business-language turns use the bounded tool agent when it is enabled.
 if(agentOnly&&(intelligence.autonomousEnabled?.('pos')===true||NO_LEGACY()))return autonomousPOS(m,s,body,chat,alias);
 const cancelCue=cancelIntent(n)&&!/\bno (?:quiero |deseo )?cancelar\b/.test(n),restartCue=/\b(?:desde cero|reiniciar|empezar de nuevo|comenzar de nuevo)\b/.test(n)&&!/\bno (?:quiero |deseo )?reiniciar\b/.test(n);
 const repeat=/\b(?:lo de siempre|como siempre|de siempre|mismo pedido|pedido habitual|ultimo pedido|pedido anterior|mismo pedido de la ultima vez|repetir|repite)\b/.test(n);
 const correction=!!evidence.clear?.length||!!evidence.itemMode||Object.keys(evidence.values).some(k=>k!=='items');
 const context={hasPendingCorrection:!!active?.editField||!!active?.unresolved?.length,hasPendingConfirmation:active?.stage==='accept_total'&&!!active?.reviewReady,hasRecipient:!!active?.recipientName&&!!active?.recipientPhone,hasDelivery:!!active?.delivery,hasPendingPayment:['proof','verify_transfer','mixed_amount'].includes(active?.stage),isCorrection:!!active&&correction,draft:!!active,knownCustomer:matches.length>0,activeOrder:open.length>0,previousOrder:!!prior,hasItems:!!evidence.values.items||!!active?.items?.length,hasPayment:!!evidence.values.payment||!!active?.payment,hasEvidence:['image','document'].includes(kind),hasNumber:/^\d+$/.test(n),hasSelection:/^[123]$/.test(n),hasData:!!active&&!!body,hasForm:/(?:^|\n)\s*[^:\n]{1,45}:\s*\S/.test(body),isConfirmation:yes(n)&&!/[?¿]/.test(body),isCancellation:cancelCue,isRestart:restartCue,isResume:/\b(?:continuar|seguir|retomar)\b/.test(n),isRepeat:repeat};
 try{agentPlan=await intelligence.agentTurn('pos',body,{scope:active?.chat||chat,stage:active?.stage||'idle',media:kind,context});}catch{}
 if(!validAgentPlan('pos',agentPlan)){
  // A malformed model envelope is recoverable: select a non-transactional
  // allowlisted action and let the local engine validate the original data.
  // Provider/auth outages still return the explicit unavailable response.
  const malformed=intelligence.lastFailure?.()==='invalid_plan';
  const fallback=malformed?fallbackAgentPlan('pos',body):null;
  if(fallback&&validAgentPlan('pos',fallback)){agentPlan=fallback;}
  else{agentPlan=null;router.clarify();intelligence.noteEvent?.('pos','unanswered');await reply(UNAVAILABLE);return true;}
 }
 if(agentOnly&&kind==='text'&&agentPlan.action==='STATUS'){
  const ids=n.match(/\d+/g)||[];
  if(ids.length>1){await reply('Indica un solo número de pedido para consultar su estado.');return true;}
  await reply(await require('./autonomous-agent').verifiedRead(intelligence,'pos',()=>readOrderStatus(chat,alias,ids[0]),true));
  return true;
 }
 // The routing counter records AI ownership rather than each tool operation.
 try{intelligence.noteRoute?.('pos','ai');}catch{}
 if(['CHAT','GREETING','THANKS','CLARIFY'].includes(agentPlan.action)){
  let message=agentPlan.message;
  if(agentPlan.action==='GREETING'&&!/\b(?:hola|buenos dias|buenas tardes|buenas noches|bienvenid[oa])\b/i.test(message))message='¡Hola! 👋 '+message;
  const asksStatus=agentPlan.action==='CHAT'&&/[?¿]/.test(message)&&/\b(?:estado|como va|revis\w*|consult\w*)\b/i.test(message)&&/\b(?:pedido|orden|solicitud)\b/i.test(message);
  if(asksStatus){dialogue.followUp={intent:'STATUS',at:Date.now()};save();}
  else if(dialogue.followUp){delete dialogue.followUp;save();}
  await reply(message+(active&&agentPlan.action==='GREETING'?'\n'+stagePrompt(active):''));return true;
 }
 s=agentSocket(s,[chat,active?.chat],agentPlan);
 if(!service().open&&!['proof','verify_transfer'].includes(active?.stage)&&!['STATUS','HUMAN','CANCEL'].includes(agentPlan.action)){await reply(service().message);return true;}
 if(agentPlan.action==='RESUME'){await reply(active?stagePrompt(active):'No tienes una solicitud de compra abierta. ¿Quieres realizar un pedido?');return true;}
 if(agentPlan.action==='MENU'||agentPlan.action==='PRICE'){await draftFlow.sendMenu(s,chat,active);return true;}
 if(agentPlan.action==='STATUS'){const target=open[0]||active||past[0];await reply(target?(draftStore.isDraft(target)?'Tu solicitud sigue abierta. '+stagePrompt(target):'Tu pedido #'+target.id+': '+status(target)+'.'+queueText(target)):'Todavía no tienes un pedido registrado.');return true;}
 if(agentPlan.action==='HUMAN'){const target=active||open[0]||begin(false);await changeHuman(s,target,true,'customer',m.key,body);await reply('Un encargado continuará atendiéndote por este chat.');return true;}
 if(agentPlan.action==='CONFIRM'){
  // Natural-language acceptance is a model interpretation, never an
  // authorization by itself. Only the current, unchanged review can consume
  // it; draft-flow performs the final timestamp and summary validation.
  if(!active||active.stage!=='accept_total'||active.reviewReady!==true){await reply(active?stagePrompt(active):'No hay una propuesta pendiente para confirmar.');return true;}
  body='si';t='si';
 }
 if(agentPlan.action==='CANCEL'&&!evidence.itemMode){
  if(!cancelCue){await reply('¿Deseas cancelar el pedido completo? No he modificado nada.');return true;}
  if(!active&&!open.length){await reply('No tienes un pedido activo ni una solicitud pendiente.');return true;}
  body='cancelar mi pedido';t=norm(body);
 }else if(agentPlan.action==='RESTART'){
  if(!restartCue){await reply('¿Deseas empezar un pedido nuevo? Tu pedido actual no ha cambiado.');return true;}
  if(active&&!cancellableDraft(active)){await reply('El pedido o pago necesita revisión de un encargado antes de reiniciar.');return true;}
  if(active&&!closeDraft(active,'customer-restart')){await reply('No pude cerrar esta solicitud. Un encargado puede revisarla.');return true;}
  active=begin(false);trackDraft(active);save();await draftFlow.greet(s,active,{returning:!!open.length});return true;
 }else if(agentPlan.action==='REPEAT_ORDER'){
  if(!repeat){await reply('¿Deseas recuperar un pedido anterior?');return true;}
  if(!prior||!prior.items?.length||prior.items.some(x=>!PRODUCTS[x.i]||PRODUCTS[x.i].active===false||!Number.isSafeInteger(x.q)||x.q<1||x.q>30)){intelligence.noteEvent?.('pos','context_missing');await reply('No encuentro un pedido anterior completado con productos que sigan disponibles. '+menu());return true;}
  if(active?.items?.length||active&&!cancellableDraft(active)||open.length){await reply('Ya tienes una solicitud o pedido activo. ¿Quieres continuar con ese pedido o iniciar otro por separado?');return true;}
  active=active||begin(false);active.items=prior.items.map(x=>({i:x.i,q:x.q}));trackDraft(active);save();
  await reply('Encontré los productos de tu último pedido entregado. '+summary(active)+'\nSe aplicarán los precios actuales. '+stagePrompt(active));return true;
 }else if(agentPlan.action==='ORDER'){
  if(open.length&&!additionalOrderIntent(n)){await reply('Ya tienes un pedido activo. ¿Deseas realizar otro pedido adicional?');return true;}
  if(active&&!correction&&!evidence.values.items&&!evidence.values.delivery){await reply(stagePrompt(active));return true;}
  if(!active&&!evidence.values.items&&!evidence.values.delivery){active=begin(false);trackDraft(active);save();await draftFlow.greet(s,active,{returning:!!open.length});return true;}
 }else if(agentPlan.action==='DATA'){
  if(!active&&!evidence.values.items){await reply('¿Qué productos deseas pedir? '+menu());return true;}
  if(repeat||restartCue||cancelCue||context.isResume){await reply(active?stagePrompt(active):'¿Quieres iniciar un pedido?');return true;}
  // A question is never a payment confirmation or private data entry.
  if(/[¿?]/.test(body)&&!Object.keys(evidence.values).length){await reply(active?stagePrompt(active):menu());return true;}
 }
}
// AI can answer read-only questions mid-order without replacing supplied transaction data.
const localIntent=conversationalIntent(body)||phrase(body);
let p=localIntent;
const confirmed=matches.filter(o=>o.stage==='confirmed').sort((a,b)=>(b.confirmedAt||0)-(a.confirmedAt||0));
const ongoing=confirmed.filter(o=>o.fulfillment!=='delivered');
const latest=ongoing[0]||confirmed[0];
const recentDelivery=confirmed.find(o=>o.fulfillment==='delivered'&&Date.now()-(o.deliveredAt||o.appHistory?.findLast(h=>h.to==='delivered')?.at||o.confirmedAt||0)<=RECENT_DELIVERY_MS);
const courtesy=courtesyText(p);
const leaving=farewell(p), declining=declinePurchase(p), feedback=positiveFeedback(p);
const politeClose=whatsappMenu.view().farewell;
const additional=additionalOrderIntent(p);
const changes=changeOrderIntent(p);
const emptyDraft=active&&active.stage==='items'&&!active.items?.length&&!active.additionalTo;
if(alias&&matches.length){
 let learned=false;
 for(const o of matches){
  if(!o.whatsappAlias&&individualJid(o.chat)===individualJid(chat)){o.whatsappAlias=alias;learned=true;}
  else if(!o.whatsappAlias&&individualJid(o.chat)===alias){o.whatsappAlias=individualJid(chat);learned=true;}
 }
 if(learned)save();
}
const statusText=()=>ongoing.map(o=>'Tu pedido #'+o.id+': '+status(o)+'.'+queueText(o)).join('\n\n');
if(!own&&!service().open){
  const protectedPayment=active&&['proof','verify_transfer'].includes(active.stage);
  if(!protectedPayment){
    if(latest&&statusIntent(p)){await reply(service().message+'\n\nTu pedido #'+latest.id+': '+status(latest)+'.'+queueText(latest));return true;}
    if(latest&&(cancelIntent(p)||humanIntent(p)||changes)){await reply(service().message+'\n\nUn encargado revisará tu pedido registrado.');await changeHuman(s,latest,true,'customer',m.key,body);return true;}
    await reply(service().message);return true;
  }
}
// Intercept unresolved questions before a data-entry stage can mistake them
// for a recipient name, address or other transaction data.
if(!own&&active&&typeof body==='string'&&!/[\n@]/.test(body)&&(/[¿?]/.test(body)||/^(?:que|cual|cuanto|como|donde|cuando|me puedes|me podrias|quisiera saber|quiero saber|necesito saber|quiero consultar|quisiera consultar|necesito ayuda|no entiendo)\b/.test(phrase(body)))&&
 ![menuIntent,statusIntent,humanIntent,greeting,thanks,cancelIntent,changeOrderIntent,locationChangeIntent,newOrderIntent,additionalOrderIntent].some(fn=>fn(p))){
 const parsed=analyzeOrder(body,PRODUCTS);
 if(!Object.keys(parsed.values).length&&!parsed.invalid.length){
  if(/\b(?:cuanto (?:cuesta|vale)|precio de)\b/.test(p))p='menu';
  else{
   const plan=await askAI(true);
   if(plan?.intent==='MENU')p='menu';
   else if(plan?.intent==='STATUS')p='estado de mi pedido';
   else if(plan?.intent==='HUMAN')p='hablar con alguien';
   else{router.clarify();await reply('¿Puedes aclararme qué quieres consultar? Tu pedido sigue abierto. '+stagePrompt(active));return true;}
  }
 }
}
if(!own&&draftStore.isDraft(active)){
 const editing=active.stage==='editing_details'||!!active.editReturn;
 const explicit=cancelIntent(p)&&(!editing||/\b(?:pedido|solicitud)\b/.test(p));
 if(active.cancelRequested&&cancellableDraft(active)){
  if(yes(p)&&!/[?¿]/.test(body)&&active.cancelRequested?.at&&currentConfirmation(m,active.cancelRequested.at,active.cancelRequested.id)&&active.cancelRequested.revision===active.stateRevision){closeDraft(active,'customer-declined');await reply('Entendido, cerramos tu solicitud. Gracias por contactarnos. 😊');return true;}
  if(no(p)||cancelsEdit(body)){delete active.cancelRequested;save();if(!(editing&&cancelsEdit(body))){await reply('Continuamos con tu pedido. '+stagePrompt(active));return true;}}
  else if(yes(p)||/[?¿]/.test(body)){await reply('Responde a la solicitud de cancelación vigente o escribe «cancelar mi pedido» para revisarla.');return true;}
  else{delete active.cancelRequested;save();}
 }
 if(editing&&cancelsEdit(body))return draftFlow.handle(s,active,body,msgContent(m),m.key.id,m);
 if(cancellableDraft(active)&&(explicit||(active.stage==='accept_total'&&p==='3'))){
  const sent=await reply('¿Seguro que deseas cancelar el pedido completo? Responde sí o no.');
  active.cancelRequested={at:Date.now(),id:sent?.key?.id||null,revision:active.stateRevision};save();return true;
 }
 if(cancellableDraft(active)&&(declining||leaving||simpleDecline(p))){
  trackDraft(active);save();
  await reply('Tu pedido sigue abierto. Si quieres cancelarlo, escribe «Cancelar mi pedido».');return true;
 }
}
if(!own&&(declining||leaving||feedback||((!active||active.stage==='items')&&simpleDecline(p)))){
 if(declining&&active&&!cancellableDraft(active)){
  await changeHuman(s,active,true,'customer',m.key,body);
  await reply('Un encargado revisará tu solicitud. No hemos cambiado ningún pago ni pedido confirmado.');return true;
 }
 if((declining||(active?.stage==='items'&&simpleDecline(p)))&&active&&closeDraft(active,'customer-declined')){
  await reply('Entendido, cerramos tu solicitud de compra. Gracias por contactarnos. 😊');return true;
 }
 if(active&&cancellableDraft(active)&&(declining||leaving)){closeDraft(active,'customer-declined');await reply(politeClose);return true;}
 if(active&&draftTimers()[active.id]&&cancellableDraft(active)){trackDraft(active);save();}
 if(feedback&&recentDelivery){await reply(politeClose);return true;}
 if(leaving){await reply(recentDelivery?politeClose:'¡Hasta luego! Gracias por contactarnos. 😊');return true;}
 if(declining||simpleDecline(p)){await reply('Entendido, gracias por contactarnos. 😊');return true;}
}
if(!own&&active&&cancellableDraft(active)&&(!emptyDraft||(!ongoing.length&&!recentDelivery)||draftTimers()[active.id])){
 const reminded=draftTimers()[active.id]?.state==='sent';
 trackDraft(active);save();
 if(reminded&&simpleDecline(p)){closeDraft(active,'customer-declined');await reply('Entendido, cerramos tu solicitud. Gracias por contactarnos. 😊');return true;}
 if(reminded&&/^(?:si|si gracias|si por favor|continuar|quiero continuar|si quiero continuar)$/.test(courtesy)){
  await reply('¡Perfecto! Continuemos. '+stagePrompt(active));return true;
 }
}
if(!own&&recentDelivery&&!ongoing.length&&(!active||emptyDraft)){
 if(thanks(courtesy)){await reply(politeClose);return true;}
 if(acknowledgement(courtesy)||!courtesy)return true;
 if(greeting(p)){await reply('¡Hola de nuevo! 😊 Esperamos que hayas disfrutado tu pedido.');return true;}
}
if(humanIntent(p)){if(active?.test&&!db.adminGroup){await reply('[PRUEBA] Primero vincula el grupo administrativo con !posgrupo dentro del grupo.');return true;}const target=(emptyDraft&&ongoing.length?latest:active)||latest||begin(false);await changeHuman(s,target,true,'customer',m.key,body);await reply((target.test?'[PRUEBA] ':'')+'Claro, un encargado continuará atendiéndote por este chat.');/* await notice(`🙋 Atención humana solicitada · #${target.id}\nCliente: ${target.recipientName||target.name}\nAbre su chat: ${chat.endsWith('@s.whatsapp.net')?'https://wa.me/'+chat.split('@')[0]:'Identificador WhatsApp: '+chat}\nPara reactivar el bot, usa !posretomar ${target.id} desde el chat propio de la cuenta vinculada.`); */ return true;}
if(statusIntent(p)){
 if(ongoing.length){await reply(statusText());return true;}
 const target=active||latest;
 if(draftStore.isDraft(target)){await reply('Tu solicitud sigue abierta. '+stagePrompt(target));return true;}
 await reply(target?'Tu pedido #'+target.id+': '+status(target)+'.'+queueText(target)+(active?' '+stagePrompt(active):''):'¡Hola! Todavía no tienes un pedido registrado.');return true;
}
if(!own&&ongoing.length&&(!active||emptyDraft)&&locationChangeIntent(p)){
 if(DYNAMIC&&!locationChangePending(latest)){await changeHuman(s,latest,true,'customer',m.key,body);await reply('Un encargado solicitará la ubicación y los datos de entrega para revisar el cambio del pedido #'+latest.id+'. Tu pedido sigue igual.');return true;}
 if(ongoing.length!==1||!canChangeLocation(latest)){await reply('El cambio de entrega necesita revisión de un encargado. No hemos cambiado tu pedido.');await changeHuman(s,latest,true,'customer',m.key,body);return true;}
 await changeHuman(s,latest,true,'customer',m.key,body);const h=humanChats()[latest.chat];if(h&&!locationChangePending(latest)){latest.locationChange={state:'address',token:h.token,at:Date.now(),actor:'customer'};latest.stateRevision=(latest.stateRevision||0)+1;h.escalationVersion=0;save();}await reply('Claro, indícanos la nueva dirección completa. Después te solicitaré la ubicación fija para revisar el valor del domicilio.');return true;
}
if(!own&&ongoing.length&&(!active||emptyDraft)){
 if(thanks(p)){await reply('¡Con mucho gusto! 😊');return true;}
 if(acknowledgement(p)||!p)return true;
 if(changes||cancelIntent(p)){
   await changeHuman(s,latest,true,'customer',m.key,body);
   await reply('Un encargado revisará tu solicitud de '+(cancelIntent(p)?'cancelación':'cambio')+' del pedido #'+latest.id+'. No hemos modificado tu pedido ni su valor.');
   return true;
 }
 if(!additional){
   // A registered order does not make every new message a status query.
   if(intelligence.enabled?.()&&!greeting(p)&&!menuIntent(p)&&!statusIntent(p)){
    const plan=await askAI(true);
    if(plan?.intent==='MENU'){await draftFlow.sendMenu(s,chat);return true;}
    if(plan?.intent==='HUMAN'){await changeHuman(s,latest,true,'customer',m.key,body);await reply('Un encargado continuará atendiéndote por este chat.');return true;}
    if(plan?.intent==='THANKS'){await reply('¡Con mucho gusto! 😊');return true;}
    if(plan?.intent==='ORDER'){await reply('Tienes un pedido activo. ¿Quieres realizar otro pedido adicional? Escribe «Quiero otro pedido» para confirmarlo.');return true;}
    if(plan?.intent!=='STATUS'){router.clarify();await reply('Tu pedido sigue activo. ¿Qué necesitas consultar: el menú, el estado, realizar otro pedido o hablar con un encargado?');return true;}
   }
   await reply(statusText()+'\nSi deseas otro pedido, escribe «Quiero otro pedido». Si deseas cambiar tu orden, escribe «Quiero modificar mi pedido».');return true;
 }
 // Reuse an existing empty draft rather than creating another; never alter the confirmed order.
 if(active){active.additionalTo=latest.id;trackDraft(active);const items=parseCatalogItems(body,{numeric:false});if(items){active.items=items;active.stage='cart';save();await reply(summary(active)+'\n\n¿Deseas agregar algo más o finalizar tu pedido?');}else{save();await reply(menu());}return true;}
}
if(!active){
  if(latest&&cancelIntent(p)){await reply('Tu pedido ya está registrado. Un encargado revisará si se puede cancelar.');await changeHuman(s,latest,true,'customer',m.key,body);return true;}
  if(thanks(p)){await reply('¡Con mucho gusto! 😊');return true;}
  if(acknowledgement(p)||!p)return true;
  if(menuIntent(p)){await draftFlow.sendMenu(s,chat);return true;}
  if(/\b(?:cuanto (?:cuesta|vale)|precio de)\b/.test(p)){await reply(menu());return true;}
  const details=analyzeOrder(body,PRODUCTS);
  let attemptedAI=false;
  if(!own&&!details.values.items&&orderProjection(body,PRODUCTS)&&!Object.keys(msgContent(m)||{}).some(k=>/^(audio|image|video|document|location|contact|sticker)/.test(k))){
    attemptedAI=true;const items=orderProjection(body,PRODUCTS)?.pairs;
    if(items){details.values.items=items;details.invalid=details.invalid.filter(k=>k!=='items');}
  }
  const supplied=Object.keys(details.values).some(k=>k==='items'||k==='delivery');
  if(!supplied&&!newOrderIntent(p)&&!additional&&!greeting(p)){
    if(recentDelivery){await reply('Tu pedido #'+recentDelivery.id+' ya está '+status(recentDelivery).toLowerCase()+'. Si necesitas ayuda con él, puedes pedir atención humana.');return true;}
    if(details.invalid.includes('items')){await reply(DYNAMIC?'Indica el nombre y la cantidad del producto.':'¿Qué tamaño de arroz deseas: personal, media o grande?');return true;}
    if(!own&&!attemptedAI){const intent=(await askAI())?.intent;
      if(intent==='MENU'){await draftFlow.sendMenu(s,chat);return true;}
      if(intent==='ORDER'){active=begin(false);trackDraft(active);save();await draftFlow.greet(s,active,{returning:!!ongoing.length});return true;}
      if(intent==='STATUS'){await reply(latest?'Tu pedido #'+latest.id+': '+status(latest)+'.'+queueText(latest):'Todavía no tienes un pedido registrado.');return true;}
      if(intent==='HUMAN'){const target=latest||begin(false);await changeHuman(s,target,true,'customer',m.key,body);await reply('Un encargado continuará atendiéndote por este chat.');return true;}
    }
    if(turnPlan?.intent==='THANKS'){await reply('¡Con mucho gusto! 😊');return true;}
    if(turnPlan?.intent==='GREETING'){await reply('¡Hola! 👋 ¿Te gustaría conocer nuestro menú o realizar un pedido?');return true;}
    router.clarify();await reply('¿En qué podemos ayudarte? Puedes consultar el menú, el estado de tu pedido o pedir atención humana.');
    return true;
  }
  active=begin(false);
  if(ongoing.length&&additional)active.additionalTo=latest.id;
  trackDraft(active);save();
  await draftFlow.greet(s,active,{returning:!!ongoing.length,silent:supplied});
  if(supplied)return draftFlow.handle(s,active,body,msgContent(m),m.key.id,m,details);
  if(greeting(p))return true;
  return true;
}
if(draftStore.isDraft(active)){
  const details=analyzeOrder(body,PRODUCTS);
  const correction=!!details.clear?.length||!!details.itemMode||Object.keys(details.values).length>0;
  if((cancelIntent(p)||changes||correction)&&['proof','verify_transfer'].includes(active.stage)){
   intelligence.noteEvent?.('pos','tool_rejected');
   await changeHuman(s,active,true,'customer',m.key,body);await reply('Un encargado revisará la solicitud. El pago queda pendiente de verificación.');return true;
  }
  if(thanks(p)){await reply('¡Con mucho gusto! 😊');return true;}
  if(menuIntent(p)&&!ongoing.length&&!['proof','verify_transfer'].includes(active.stage)){await draftFlow.sendMenu(s,chat,active);return true;}
  if(menuIntent(p)||greeting(p)){await reply(stagePrompt(active));return true;}
  return draftFlow.handle(s,active,body,msgContent(m),m.key.id,m);
}
let o=active;
if(o.cancelRequested){if(yes(p)){delete o.cancelRequested;o.stage='cancelled';delete db.active[o.chat];save();await reply('Pedido cancelado. Gracias por escribirnos.');await notice(`Pedido #${o.id} cancelado por el cliente.`);}else if(no(p)){delete o.cancelRequested;save();await reply('Continuamos con tu pedido. '+stagePrompt(o));}else await reply('¿Seguro que deseas cancelar? Responde sí o no.');return true;}
if(cancelIntent(t)||cancelIntent(p)||(o.stage==='accept_total'&&p==='3')||(o.stage==='confirm'&&no(p))){if(o.stage==='verify_transfer'){await changeHuman(s,o,true,'customer',m.key,body);await reply('Un encargado revisará la cancelación y el pago contigo.');await notice(`⚠️ Solicitud de cancelación con comprobante pendiente #${o.id}. No se canceló automáticamente.`);return true;}o.cancelRequested=true;save();await reply('¿Seguro que deseas cancelar tu pedido? Responde sí o no.');return true;}
if(menuIntent(p)){if(!ongoing.length&&!['proof','verify_transfer'].includes(o.stage))await draftFlow.sendMenu(s,chat);else await reply(stagePrompt(o));return true;}
if(thanks(p)){await reply('¡Con mucho gusto! 😊');return true;}
if(greeting(p)){await reply('¡Hola de nuevo! 😊 '+stagePrompt(o));return true;}
if(o.stage==='items'){let items=parseCatalogItems(body);if(!items){await reply('Cuéntanos el producto y la cantidad que deseas.\n\n'+menu());return true;}o.items=items;o.stage='cart';save();await reply(summary(o)+'\n\n¿Deseas agregar algo más o finalizar tu pedido?');return true;}
if(o.stage==='cart'){
  if(finishItems(p)){o.stage='recipient_name';save();await reply('¡Perfecto! ¿Cuál es el nombre de la persona que recibirá o recogerá el pedido?');return true;}
  if(/^(?:modificar|cambiar|empezar de nuevo|cambiar productos|modificar productos)$/.test(p)){o.items=[];o.stage='items';save();await reply('Claro, elige de nuevo los productos.\n\n'+menu());return true;}
  const add=parseCatalogItems(body,{numeric:false});if(!add){await reply('Puedes decirnos qué más deseas agregar, escribir finalizar o cambiar productos.');return true;}
  const quantities=Array(PRODUCTS.length).fill(0);for(const item of [...o.items,...add])quantities[item.i]+=item.q;if(quantities.some(q=>q>30)){await reply('Para cantidades superiores a 30 de un tamaño, pide atención humana.');return true;}o.items=quantities.flatMap((q,i)=>q?[{i,q}]:[]);save();await reply(summary(o)+'\n\n¿Deseas agregar algo más o finalizar tu pedido?');return true;
}
if(o.stage==='recipient_name'){
  if(/[¿?]/.test(body)){await reply('¿Cuál es el nombre del destinatario? Si necesitas ayuda, escribe hablar con alguien.');return true;}
  const name=String(body||'').normalize('NFC').trim().replace(/^(?:me llamo|mi nombre es|a nombre de|el nombre es)\s+/i,'').replace(/\s+/g,' ');
  if(name.length<2||name.length>30||!/^\p{L}[\p{L} .’'-]*$/u.test(name)){await reply('Escribe el nombre y apellido del destinatario (máximo 30 caracteres, sin números).');return true;}
  o.recipientName=name;o.stage='recipient_phone';save();await reply('¿Cuál es el número de teléfono de la persona que recibirá o recogerá el pedido?');return true;
}
if(o.stage==='recipient_phone'){
  const input=String(body||'').trim().replace(/^(?:mi (?:numero|número|telefono|teléfono) es|es el|es)\s+/i,'');
  const phone=input.replace(/[\s()+-]/g,'');
  const local=/^57[0-9]{10}$/.test(phone)?phone.slice(2):phone;
  if(!/^\d{10}$/.test(local)){await reply('Escribe un número colombiano de 10 dígitos, por ejemplo 3001234567.');return true;}
  o.recipientPhone=local;o.stage='delivery';save();await reply('Datos registrados.\n\n¿Cómo deseas recibirlo?\n1. Recoger en el punto\n2. A domicilio');return true;
}
if(o.stage==='delivery'){if(/^(?:1|recog[eo]|recojo|punto|recoger(?: en el (?:punto|local))?|yo (?:paso|paso por el|lo recojo)|paso por el|lo recojo|voy a recoger(?:lo)?|para recoger|en el local)$/.test(p)){o.delivery='pickup';o.deliveryFee=0;await reply('📍 '+profile().address);await payment(o);}else if(/^(?:2|domicilio|a domicilio|servicio a domicilio|para domicilio|me lo (?:traen|envian)(?: a (?:la|mi) casa)?|envio a domicilio|a mi casa|a la casa|quiero domicilio|quiero a domicilio)$/.test(p)){o.delivery='delivery';o.stage='address';save();await reply('Escribe tu dirección completa, barrio y una referencia si es necesario.');}else await reply('Responde 1 para recoger o 2 para domicilio.');return true;}
if(o.stage==='address'){if(!t||t.length<5||t.length>240||/[¿?]/.test(body)){await reply('Escribe la dirección completa, por favor.');return true;}o.address=safe(body);o.stage='location';
  o.autoQuoteOffered=deliveryMode()==='auto';save();
  await reply('📍 Comparte la ubicación fija del lugar de entrega (Adjuntar > Ubicación). '+(o.autoQuoteOffered?'Usaremos sus coordenadas con Geoapify para calcular el domicilio. ':'La usaremos para consultar la tarifa con el encargado. ')+'Si no puedes compartirla o prefieres una cotización manual sin GPS, escribe sin ubicacion.');return true;}
if(o.stage==='location'){let loc=msgContent(m).locationMessage;if(!loc&&p!=='sin ubicacion'){await reply('Comparte una ubicación fija o escribe sin ubicacion.');return true;}if(loc){let lat=Number(loc.degreesLatitude),lng=Number(loc.degreesLongitude);if(!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180){await reply('Ubicación no válida. Intenta nuevamente.');return true;}o.coords={lat,lng};}let q;try{if(o.coords && deliveryMode()==='auto' && o.autoQuoteOffered===true)q=await quoteDelivery(o.coords,o.createdAt);}catch(e){console.error('[POS rutas]',e.message);}if(q){o.km=q.km;o.deliveryFee=q.fee;o.routeProvider=q.provider||null;o.deliverySurcharge=q.surcharge??0;o.deliveryPricingMode='auto';await payment(o);}else{o.stage='quote';save();await reply('Estamos consultando el valor del domicilio. Te enviaremos el total.');await quoteNotice(s,o);}return true;}
if(o.stage==='quote'){await reply('La tarifa del domicilio está pendiente de cotización.');return true;}
if(o.stage==='accept_total'){
  if(yes(p)){await startPayment(o);}
  else if(modifyIntent(p)){
    o.items=[];o.deliveryFee=0;for(const k of ['delivery','address','coords','km','routeProvider','deliverySurcharge','deliveryPricingMode','autoQuoteOffered','payment','cash','proof','verified','customerAcceptedAt','offerAt'])delete o[k];
    o.stage='items';save();await notice(`🟡 Pedido #${o.id}: el cliente está modificando el pedido. La cotización anterior ya no es válida.`);await reply(menu());
  }else if(no(p)){o.cancelRequested=true;save();await reply('¿Seguro que deseas cancelar tu pedido? Responde sí o no.');}
  else await reply('Responde 1 para confirmar, 2 para modificar o 3 para cancelar.');return true;
}
if(o.stage==='verify_transfer'){await reply('Estamos verificando tu transferencia. Te avisaremos cuando quede confirmada.');return true;}
if(o.stage==='payment'){if(/^(?:3|mixto|pago mixto|efectivo y transferencia|transferencia y efectivo)$/.test(p)){o.payment='mixed';o.stage='mixed_amount';save();await reply('¿Cuánto transferirás? El resto será en efectivo.');return true;}if(/^(?:1|(?:pago|pagare|voy a pagar|te pago|quiero pagar) (?:en |con )?efectivo|efectivo|en efectivo|contraentrega)$/.test(p)){o.payment='cash';o.stage=o.delivery==='delivery'?'cash':'confirm';save();await reply(o.stage==='cash'?'¿Con cuánto vas a pagar? Escribe el monto o exacto.':summary(o)+'\n¿Confirmas tu pedido? Responde sí o no.');}else if(/^(?:2|(?:(?:pago|pagare|voy a pagar|te pago|quiero pagar) (?:por |con |en )?)?(?:transferencia|nequi|daviplata|bancolombia)|por transferencia)$/.test(p)){o.payment='transfer';o.stage='proof';save();await reply(summary(o)+'\n'+transferInfo()+'\nEnvía la foto o el PDF del comprobante para registrar el pedido.');}else await reply('Responde 1 para efectivo, 2 para transferencia o 3 para mixto.');return true;}
if(o.stage==='mixed_amount'){const val=money(p);if(!Number.isSafeInteger(val)||val<=0||val>=total(o)){await reply('Indica un monto de transferencia mayor a cero y menor al total.');return true;}o.transferAmount=val;o.stage='proof';save();await reply('Transfiere '+cop(val)+' y paga '+cop(total(o)-val)+' en efectivo al recibir.\n'+transferInfo()+'\nEnvía el comprobante.');return true;}
if(o.stage==='cash'){let amount=t.replace(/^(?:pago con|pagare con|voy a pagar con|te pago con|tengo|con)\s+/,'');let val=/^(?:exacto|justo|lo justo|valor exacto)$/.test(amount)?total(o):money(amount);if(val===null){const mil=amount.match(/^(\d{1,3})\s*mil(?: pesos)?$/);if(mil)val=Number(mil[1])*1000;}if(val==null||val<total(o)){await reply(`Escribe un valor de al menos ${cop(total(o))}, o exacto.`);return true;}o.cash=val;o.stage='confirm';save();await reply(summary(o)+`\nPagas con: ${cop(val)}\nCambio: ${cop(val-total(o))}\n¿Confirmas? Responde sí o no.`);return true;}
if(o.stage==='confirm'){if(yes(p))await finalize(o);else if(t==='no'){o.stage='cancelled';delete db.active[o.chat];save();await reply('Pedido cancelado.');}else await reply('Responde sí para confirmar o no para cancelar.');return true;}
if(o.stage==='proof'){let c=msgContent(m);if(!c.imageMessage&&!(c.documentMessage?.mimetype==='application/pdf')){await reply('Envía una foto o archivo PDF del comprobante.');return true;}o.proof={id:m.key.id,receivedAt:Date.now()};o.stage='verify_transfer';save();await captureProof(s,o,m);await reply('Comprobante recibido. El encargado verificará el pago antes de preparar tu pedido.');await proofNotice(s,o);return true;}return false;}catch(error){intelligence.noteEvent?.('pos','tool_error');intelligence.noteEvent?.('pos','unanswered');throw error;}finally{if(!agentPlan)router.finish();}}
// TARS_ANDROID_V002: all writes use the same serial chain as WhatsApp.
const projectOrder=o=>({id:o.id,source:o.source||'whatsapp',hasPhoto:!!o.posPhoto,locationChangePending:locationChangePending(o)||orderChange.captureActive(o),hasProof:!!o.proof?.file,proofReceivedAt:o.stage==='verify_transfer'?(o.proof?.receivedAt||0):0,name:o.recipientName||o.name||'Cliente',phone:o.recipientPhone||'',stage:o.stage,fulfillment:o.fulfillment||'preparing',status:status(o),payment:o.payment||'',verified:!!o.verified,confirmedAt:o.confirmedAt||0,createdAt:o.createdAt||0,delivery:o.delivery||'',address:o.address||'',neighborhood:o.neighborhood||'',notes:o.notes||'',coords:o.coords||null,amountReceived:received(o,total(o)),...(o.payment==='mixed'?{...pendingSplit(o,total(o)),cashPending:o.source==='pos'||o.cashCollectedAt?0:pendingSplit(o,total(o)).cashAmount}:{}),deliveryFee:o.deliveryFee||0,cash:o.cash??null,courier:o.courier||'',printStatus:o.printStatus||'',printHistory:(o.printHistory||[]).slice(-100),test:!!o.test,items:(o.items||[]).map(i=>({name:PRODUCTS[i.i].name,qty:i.q,price:PRODUCTS[i.i].price,...(DYNAMIC?{index:i.i}:{})})),total:total(o),history:o.appHistory||[],stateRevision:o.stateRevision||0,engine:o.engine||'',cancelRequest:!!o.cancelRequested&&o.engine==='runtime',changeRequest:o.changeRequested&&o.engine==='runtime'?String(o.changeNote||'Solicitud de cambio'):'',refundPending:!!o.refundPending,refundAmount:o.refundAmount||0,cashCollected:!!o.cashCollectedAt});
function appPage(options){
 assertWritable();
 const key=JSON.stringify([readModel.dayKey(Date.now()),options]);
 if(dashboardCache.has(key))return dashboardCache.get(key);
 const page=readModel.build(db,options,{project:projectOrder,total,deliveryMode,allowed,role,products:PRODUCTS.map(p=>({...p})),address:profile().address,service});
 if(DYNAMIC)Object.assign(page,{catalogRevision:db.catalog.revision,businessName:profile().name,printerMode:printerMode(),catalogPhotoSupport:true,catalogPhotos:catalogPhotoIds()});
 if(dashboardCache.size>=32)dashboardCache.delete(dashboardCache.keys().next().value);
 dashboardCache.set(key,page);
 return page;
}
function appSnapshot(test,online){
 const orders=Object.values(db.orders).filter(o=>!!o.test===test).map(projectOrder);
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota'});const confirmed=orders.filter(o=>o.stage==='confirmed'&&(!hasTransfer(o)||o.verified)&&o.confirmedAt&&today.format(o.confirmedAt)===today.format(Date.now()));
 return {test,online,enabled:!!db.enabled,businessService:service(),mode:deliveryMode(),sales:confirmed.reduce((n,o)=>n+o.total,0),salesCount:confirmed.length,posSales:confirmed.filter(o=>o.source==='pos').reduce((n,o)=>n+o.total,0),whatsappSales:confirmed.filter(o=>o.source!=='pos').reduce((n,o)=>n+o.total,0),cashSales:confirmed.reduce((n,o)=>n+split(o,o.total).cashAmount,0),transferSales:confirmed.reduce((n,o)=>n+split(o,o.total).transferAmount,0),queue:queueOrders(test).map(o=>o.id),orders:orders.sort((a,b)=>b.createdAt-a.createdAt),staff:allowed().map(id=>({id,role:role(id)})),products:PRODUCTS.map(p=>({...p})),address:profile().address,...(DYNAMIC?{catalogRevision:db.catalog.revision,businessName:profile().name,printerMode:printerMode()}:{}),updated:Date.now()};
}
async function appAction(s,a,test,actor){
 const fail=m=>{throw Error(m);}; const action=a.action;
 if(test&&['businessService','mode','enabled','staff'].includes(action))fail('Ajuste reservado al modo real');
 if(action==='printerMode'){if(!DYNAMIC||!['off','manual','automatic'].includes(a.value))fail('Modo de impresión inválido');db.printerMode=a.value;save();return 'Impresión: '+a.value;}
 if(action==='catalog'){
  if(!DYNAMIC)fail('Catálogo editable no disponible en este servidor');
  const next=catalog.change(db.catalog,a);
  if(!next.slots.some(p=>p.active)&&Object.values(db.whatsappDrafts||{}).some(o=>!['confirmed','cancelled'].includes(o.stage)))fail('Resuelve las solicitudes abiertas antes de retirar el último producto');
  assertWritable();
  const photos=nextCatalogPhotos(a,next);
  db.catalog=next;db.catalogPhotos=photos;if(!next.slots.some(p=>p.active))db.enabled=false;
  save();PRODUCTS.splice(0,PRODUCTS.length,...next.slots);
  return 'Catálogo actualizado. Los pedidos anteriores conservan sus precios.';
 }
 if(action==='businessService'){
  if(test)fail('El cierre solo puede modificarse en producción');
  if(typeof a.open!=='boolean'||typeof a.message!=='string'||!a.message.trim()||a.message.length>1000)fail('Mensaje de cierre inválido (1 a 1000 caracteres)');
  db.businessService={open:a.open,message:a.message.trim(),updatedAt:Date.now()};save();return a.open?'Negocio en servicio':'Negocio fuera de servicio';
 }
 if(action==='mode'){if(!['auto','manual'].includes(a.value))fail('Modo inválido');if(a.value==='auto'&&!routingConfigured())fail('Falta la clave Geoapify');setDeliveryMode(a.value);return 'Modo de domicilios actualizado';}
 if(action==='enabled'){if(DYNAMIC&&a.value===true&&!activeCount())fail('Añade productos antes de activar la atención');if(typeof a.value!=='boolean')fail('Valor inválido');db.enabled=a.value;save();return 'Atención actualizada';}
 if(action==='staff'){const id=jidNorm(a.staff);if(!/^\d{5,20}@(s\.whatsapp\.net|lid)$/.test(id))fail('Identificador de WhatsApp inválido');if(!['admin','cajero','cocina','domiciliario','remove'].includes(a.value))fail('Cargo inválido');db.staffRoles??={};if(a.value==='remove'){db.adminStaff=allowed().filter(x=>x!==id);delete db.staffRoles[id];}else{db.adminStaff=[...new Set([...allowed(),id])];db.staffRoles[id]=a.value;}save();return 'Personal actualizado';}
 if(action==='create'){
  if(!/^[a-f0-9-]{36}$/.test(a.requestId||''))fail('Identificador inválido');
  const prior=Object.values(db.orders).find(o=>o.requestId===a.requestId&&!!o.test===test);if(prior)return 'Pedido #'+prior.id+' ya registrado · '+prior.printStatus;
  if(!test&&!service().open)fail('Negocio fuera de servicio');
  if(!Array.isArray(a.items)||!a.items.length||a.items.length>PRODUCTS.length||a.items.some(x=>!Number.isInteger(x.i)||!activeProduct(x.i)||!Number.isInteger(x.q)||x.q<1||x.q>30)||new Set(a.items.map(x=>x.i)).size!==a.items.length)fail('Productos inválidos');
  const o={source:'pos',requestId:a.requestId,test,items:a.items.map(x=>({i:x.i,q:x.q})),name:String(a.name||'Consumidor final').slice(0,80),delivery:'pickup',deliveryFee:0,createdAt:Date.now(),confirmedAt:Date.now(),stage:'confirmed',fulfillment:'preparing',payment:a.payment,printStatus:autoPrint()?'sending':skipped()};
  if(a.payment==='cash'){if(!Number.isSafeInteger(a.cash)||a.cash<total(o)||a.cash>99999999)fail('Efectivo insuficiente o inválido');o.cash=a.cash;}
  else if(['transfer','mixed'].includes(a.payment)){if(a.payment==='mixed'){validateMixed(total(o),a.transferAmount,a.cash);o.transferAmount=a.transferAmount;o.cash=a.cash;}if(a.verified!==true||typeof a.photo!=='string'||a.photo.length>2000000||!/^[A-Za-z0-9+/]+={0,2}$/.test(a.photo))fail('Se requiere foto y verificación bancaria');const bytes=Buffer.from(a.photo,'base64');if(bytes.length<4||bytes[0]!==255||bytes[1]!==216||bytes[bytes.length-2]!==255||bytes[bytes.length-1]!==217)fail('Foto JPEG inválida');const folder=path.join(dir,'proofs');fs.mkdirSync(folder,{recursive:true,mode:0o700});o.posPhoto=a.requestId+'.jpg';fs.writeFileSync(path.join(folder,o.posPhoto),bytes,{mode:0o600});o.verified=true;}else fail('Método inválido');
  o.id=String(db.next++).padStart(4,'0');
  if(test)o.printStatus='simulated';
  db.orders[o.id]=o;save();
  if(test)return 'Pedido #'+o.id+' registrado · impresión simulada';
  await printOrder(o);return 'Pedido #'+o.id+' registrado · '+printLabel(o);
 }
 if(action==='quote'){const rq=draftStore.get(String(a.id||''));if(rq&&rq.engine==='runtime'&&draftStore.isDraft(rq)){if(!s)fail('WhatsApp desconectado. Intenta cuando vuelva a conectar');if(rq.stage!=='quote'||a.expected!=='quote')fail('La cotización ya no está pendiente');return await getRuntimeBridge().staffQuote(s,rq,a.value);}}
 const o=db.orders[String(a.id||'')];if(!o||!!o.test!==test)fail('Pedido no disponible en este modo');
 if(action==='photo'){if(!o.posPhoto)fail('Sin foto');return fs.readFileSync(path.join(dir,'proofs',o.posPhoto)).toString('base64');}
 const current=o.stage==='confirmed'?(o.fulfillment||'preparing'):o.stage;
 if(action!=='state'&&a.expected!==current)fail('El pedido cambió; actualiza antes de repetir');
 const online=()=>{if(!s)fail('WhatsApp desconectado. Intenta cuando vuelva a conectar');};
 const notify=async text=>{if(o.engine==='runtime')return '';try{await s.sendMessage(o.chat,{text:(o.test?'[PRUEBA] ':'')+text});return '';}catch(e){return ' · Estado guardado, aviso al cliente no confirmado';}};
 if(action==='state'){
  if(!test&&(!Number.isSafeInteger(a.revision)||a.revision<0))fail('Actualiza la aplicación y vuelve a abrir el pedido');
  return smart.transition(o,{expected:a.expected,revision:a.revision,value:a.value,actor:'app:'+actor,test,cashConfirmed:a.cashConfirmed===true});
 }
 if(action==='reprint'){if(test)return 'Impresión simulada';if(printerMode()==='off')fail('Activa impresión manual o automática primero');if(o.stage!=='confirmed')fail('Solo pedidos confirmados');if(DYNAMIC&&(o.printStatus==='sending'||Date.now()-(o.lastReprintAt||0)<5000))fail('Ya hay una impresión reciente o pendiente. Revisa el papel.');o.lastReprintAt=Date.now();o.printStatus='sending';recordPrint(o,'sending','copy');save();try{await print(renderReceipt(o,true,false,profile()),{kind:'copy',id:String(o.id)});o.printStatus='sent';recordPrint(o,'sent','copy');save();return 'Copia enviada a impresora';}catch(e){o.printStatus='uncertain';recordPrint(o,'uncertain','copy');save();fail('Impresión no confirmada; revisa antes de repetir');}}
 if(action==='quote'){online();if(o.stage!=='quote'||!Number.isSafeInteger(a.value)||a.value<0||a.value>99999999)fail('Cotización inválida');o.deliveryFee=a.value;o.routeProvider=null;o.deliverySurcharge=0;o.deliveryPricingMode='manual';await offer(s,o);return 'Cotización enviada';}
 if(action==='proof'){online();if(o.stage!=='verify_transfer'||!o.proof)fail('No hay comprobante pendiente');if(a.value==='approve'){await verifyNew(s,o);return 'Pago verificado';}if(a.value==='reject'){delete o.proof;o.stage='proof';save();return 'Nuevo comprobante solicitado'+await notify('No hemos podido verificar el pago. Envía nuevamente el comprobante.');}fail('Acción inválida');}

 if(action==='cancelOrder'){
  online();if(o.engine!=='runtime')fail('Cancelación con devolución solo para pedidos del asistente');
  if(a.value==='reject'){if(!o.cancelRequested)fail('No hay solicitud de cancelación');o.rtCancelDecision='rejected';o.cancelRequested=false;o.stateRevision=(o.stateRevision||0)+1;save();return 'Solicitud rechazada · se avisará al cliente';}
  if(a.value!=='approve')fail('Acción inválida');
  if(!['verify_transfer','confirmed'].includes(o.stage)||o.fulfillment==='delivered')fail('El pedido ya no se puede cancelar');
  const paid=o.payment!=='cash'&&(o.verified===true||!!o.proof);
  if(paid){o.refundPending=true;o.refundAmount=o.payment==='mixed'?(o.transferAmount||0):total(o);o.refundAt=Date.now();}
  const from=o.stage==='confirmed'?(o.fulfillment||'preparing'):o.stage;
  o.stage='cancelled';o.cancelRequested=false;delete db.active[o.chat];o.cancelledBy='app:'+actor;o.cancelledAt=Date.now();o.stateRevision=(o.stateRevision||0)+1;(o.appHistory??=[]).push({from,to:'cancelled',at:Date.now(),actor:'app:'+actor});save();
  return paid?'Pedido cancelado · devolución pendiente de '+cop(o.refundAmount)+' · se avisará al cliente':'Pedido cancelado · se avisará al cliente';
 }
 if(action==='changeDone'){if(o.engine!=='runtime'||!o.changeRequested)fail('No hay solicitud de cambio');o.changeDone=true;o.changeRequested=false;save();return 'Solicitud de cambio atendida · se avisará al cliente';}
 if(action==='refundDone'){if(!o.refundPending)fail('No hay devolución pendiente');o.refundPending=false;o.refundDoneAt=Date.now();o.refundDoneNotice=true;save();return 'Devolución registrada · se avisará al cliente';}
 if(action==='assign'){if(o.stage!=='confirmed'||o.delivery!=='delivery'||o.fulfillment==='delivered'||!courierList().includes(a.value))fail('Domicilio o domiciliario no disponible');o.courier=a.value;o.assignedAt=Date.now();o.assignedBy='owner';save();return 'Domiciliario asignado';}
 fail('Acción no disponible');
}

function serial(operation) {
 const result=chain.then(()=>{assertWritable();return operation();});
 chain=result.catch(()=>{});
 return result;
}
const smart=createSmartOrders({db,save,project:projectOrder,serial});
const draftFlow=createDraftFlow({catalog:PRODUCTS,settings:whatsappMenu,menuText:menu,save,trackDraft,closeDraft,
 total,cop,quote:quoteDelivery,deliveryAvailable:type=>profile()[type]!==false,quoteMode:deliveryMode,quoteNotice,proofNotice,finalize:finalizeOrder,sharedDelivery,inboxLog,
 transferInfo,captureProof,assistOrder:async raw=>orderProjection(raw,PRODUCTS)?.pairs??null,
 legacyDialogue:!agentOnly});
let recoveredAlerts=false;
for(const h of Object.values(humanChats()))for(const k of ['alerted','ownerReminder','apologyNotice','fallbackNotice'])if(h[k]==='pending'){h[k]='uncertain';recoveredAlerts=true;}
for(const o of draftStore.all()){if(o.assistedOffer?.state==='pending'){o.assistedOffer.state='uncertain';recoveredAlerts=true;}if(o.assistedChange?.state==='sending'){o.assistedChange.state='uncertain';recoveredAlerts=true;}if(o.deliveryCapture?.quoteState==='calculating'){o.deliveryCapture.quoteState='unavailable';recoveredAlerts=true;}}
if(recoveredAlerts)save();
return {
 intelligenceStatus:()=>intelligence.status(),
 businessSettings:business?()=>({...business.viewProfile(),open:service().open}):undefined,
 deliverySettings:business?()=>business.viewRates():undefined,
 updateBusiness:business?(a,authorize)=>serial(()=>{authorize();const result=business.updateProfile(a);dashboardCache.clear();return result;}):undefined,
 updateDelivery:business?(a,authorize)=>serial(()=>{authorize();const result=business.updateRates(a);dashboardCache.clear();return result;}):undefined,
 simulateDelivery:business?async (body,authorize)=>{
  authorize();
  if(!coordinates(body.lat,body.lng))throw Error('Coordenadas de destino inválidas');
  const rates=business.rates();
  const target=body.probe===true&&coordinates(rates.lat,rates.lng)
    ? {lat:rates.lat+(rates.lat>89.99?-0.0005:0.0005),lng:rates.lng} : body;
  const result=await routeQuote(rates,target);
  authorize();
  return result?{available:true,...result}:{available:false,message:'Ruta no disponible o fuera de cobertura. Usa cotización manual.'};
 }:undefined,
 testPrinter:DYNAMIC?async authorize=>{
  authorize();
  await print(Buffer.concat([Buffer.from([27,64]),Buffer.from('TARS POS\nPRUEBA USB - SIN VENTA\n'+new Date().toISOString()+'\n\n'),Buffer.from([29,86,0])]),{kind:'test'});
  return 'Datos de prueba enviados por USB. Comprueba el papel.';
 }:undefined,
 parseItems:parseCatalogItems,printerMode,readProof,readCatalogPhoto,menuSettings:()=>({...whatsappMenu.view(),catalogText:menu()}), updateMenu:(a,authorize)=>serial(()=>{authorize?.();return whatsappMenu.update(a);}),
 emergencyStatus, updateEmergency:(a,authorize)=>serial(()=>{authorize?.();return updateEmergency(a);}),
 inboxContact,inboxList, inboxAction:(s,a,test,actor,authorize)=>serial(()=>{authorize?.();return inboxAction(s,a,test,actor);}),
 appSnapshot,appPage,appAction:(s,a,test,actor,authorize)=>serial(()=>{authorize?.();return appAction(s,a,test,actor);}),
 async tick(s,getSocket=()=>s){await serial(async()=>{await expireHuman(s,getSocket);await expireDrafts(s,getSocket);settleShared();if(RUNTIME_ON()){const sock=getSocket()||s;if(sock)await getRuntimeBridge().pump(sock);}});await smart.drain(getSocket);},
 handle:(m,s,body,isBotMessage)=>serial(()=>isBotMessage?.()?true:handle(m,s,body))
};}
module.exports={createPOS,receipt,parseItems,money,preparePrinter,startUsbMonitor};
