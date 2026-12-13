'use strict';
const {randomUUID}=require('node:crypto');
const validNumber=s=>typeof s==='string'&&/^[1-9]\d{7,14}$/.test(s);
const validFlow=s=>typeof s==='string'&&/^\d{5,32}$/.test(s);
const safeText=(s,min,max)=>typeof s==='string'&&s.trim().length>=min&&s.trim().length<=max&&!/[\x00-\x1f\x7f]/.test(s);
function makeProbe(kind,flowId='',formUrl=''){
 const token='tars-lab-'+randomUUID();
 if(kind==='flow'&&!validFlow(flowId))throw Error('Se requiere ID de un Flow propio publicado.');
 if(!['flow','buttons','delivery','list','list_legacy','list_biz','list_buttons','location','location_minimal','location_wrapped','location_private','location_header','location_proto','location_text','address_text','address_field','neighborhood_field','address_native','address_capture','address_confirm','forms_link','payment','confirmation'].includes(kind))throw Error('Modo inválido');
 const scenarios={address_confirm:{text:'PRUEBA TARS · Recibimos los dos campos ficticios. ¿Confirmas que están correctos? No se genera pedido.',choices:[['confirm','Confirmar datos'],['reject','Corregir datos']]},delivery:{text:'PRUEBA TARS · ¿Cómo deseas recibir tu pedido?',choices:[['pickup','Recoger en el punto'],['delivery','A domicilio']]},payment:{text:'PRUEBA TARS · Selecciona tu forma de pago. No se realizará ningún cobro.',choices:[['cash','Efectivo'],['transfer','Transferencia']]},confirmation:{text:'PRUEBA TARS · ¿Confirmas el cambio ficticio de tu pedido? Total de ejemplo: $38.000. No se modifica ningún pedido.',choices:[['confirm','Confirmar cambio'],['reject','Rechazar cambio']]},list:{text:'PRUEBA TARS · Selecciona un producto ficticio del menú.',choices:[['bath','Baño'],['nails','Corte de uñas'],['both','Baño y uñas']]}};
 if(kind==='location_text')return {kind,token,message:{conversation:'PRUEBA TARS · Alternativa de ubicación: adjunta voluntariamente un punto fijo público o ficticio desde WhatsApp. No se guardan coordenadas. Escribe OMITIR si no deseas compartirlo.'}};
 if(kind==='forms_link'){const u=new URL(formUrl);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||!/^\/f\/[0-9a-f]{64}$/.test(u.pathname))throw Error('Enlace HTTPS de TARS Forms inválido');return {kind,token,message:{conversation:'PRUEBA TARS · Completa la dirección y barrio ficticios en nuestro formulario web de un solo uso. No se genera pedido.\n'+u.href}};}
 if(kind==='address_native')return {kind,token,message:{interactiveMessage:{body:{text:'PRUEBA TARS · Si aparece el selector, introduce solo datos ficticios; no uses una dirección guardada real. Si no aparece, escribe OMITIR.'},footer:{text:'Laboratorio sin ventas'},nativeFlowMessage:{buttons:[{name:'address_message',buttonParamsJson:JSON.stringify({display_text:'Añadir dirección'})}],messageVersion:1,messageParamsJson:'{}'}}}};
 if(kind==='address_capture')return {kind,token,message:{conversation:'PRUEBA TARS · Envía una dirección y un barrio ficticios, juntos (Dirección: Mz 3 casa 1; Barrio: Centro ficticio) o en dos mensajes: primero Mz 3 casa 1 y después Centro ficticio. No necesitas etiquetas si los envías separados. OMITIR para saltar.'}};
 if(kind==='address_text')return {kind,token,message:{conversation:'PRUEBA TARS · Alternativa por texto, NO es un formulario nativo. Envía datos ficticios en dos líneas:\nDirección: Calle ficticia 15\nBarrio: Barrio ficticio'}};
 if(kind==='address_field'||kind==='neighborhood_field')return {kind,token,message:{conversation:kind==='address_field'?'PRUEBA TARS · Escribe solo una dirección ficticia, por ejemplo Mz 3 casa 1. No necesitas escribir Dirección:':'PRUEBA TARS · Escribe solo el barrio ficticio, por ejemplo Jordán octava etapa. No necesitas escribir Barrio:'}};
 if(scenarios[kind]||['list_buttons','list_legacy','list_biz'].includes(kind)){
  const scenario=scenarios[['list_buttons','list_legacy','list_biz'].includes(kind)?'list':kind],choices=scenario.choices.map(([value,label])=>({value,label,id:token+':'+value}));
  if(['list_legacy','list_biz'].includes(kind))return {kind,token,choices,message:{listMessage:{title:'Menú TARS de prueba',description:scenario.text,buttonText:'Ver opciones',listType:1,sections:[{title:'Productos de prueba',rows:choices.map(c=>({rowId:c.id,title:c.label,description:'Sin venta'}))}],footerText:'Laboratorio sin ventas'}}};
  const buttons=kind==='list'?[{name:'single_select',buttonParamsJson:JSON.stringify({title:'Ver opciones',sections:[{title:'Menú de prueba',rows:choices.map(c=>({id:c.id,title:c.label,description:'Solo prueba, no genera venta'}))}]})}]:choices.map(c=>({name:'quick_reply',buttonParamsJson:JSON.stringify({display_text:c.label,id:c.id})}));
  return {kind,token,choices,message:{interactiveMessage:{body:{text:scenario.text},footer:{text:'Laboratorio sin ventas'},nativeFlowMessage:{buttons,messageVersion:1,messageParamsJson:'{}'}}}};
 }
 if(kind==='location_wrapped'){
  const probe=makeProbe('location');return {...probe,kind,message:{viewOnceMessage:{message:{messageContextInfo:{deviceListMetadata:{},deviceListMetadataVersion:2},...probe.message}}}};
 }
 if(kind==='location_proto')return {kind,token,message:{requestLocationMessage:{contextInfo:{}}}};
 if(kind==='location_header')return {kind,token,message:{messageContextInfo:{deviceListMetadata:{},deviceListMetadataVersion:2},interactiveMessage:{header:{hasMediaAttachment:false},body:{text:'PRUEBA TARS · Si deseas, comparte un punto fijo público o ficticio. No se guardarán coordenadas.'},nativeFlowMessage:{buttons:[{name:'send_location',buttonParamsJson:'{}'}]}}}};
 if(kind==='location_private'){const probe=makeProbe('location');return {...probe,kind};}
 if(kind==='location'||kind==='location_minimal')return {kind,token,message:{interactiveMessage:{body:{text:'PRUEBA TARS · Si aceptas, comparte un punto fijo ficticio o público, no tu domicilio. No se guardarán coordenadas. También puedes adjuntar Ubicación manualmente si no aparece el botón.'},footer:{text:'Laboratorio sin ventas'},nativeFlowMessage:{buttons:[{name:'send_location',buttonParamsJson:JSON.stringify(kind==='location_minimal'?{}:{display_text:'Compartir ubicación'})}],messageVersion:1,messageParamsJson:'{}'}}}};
 const button=kind==='flow'?{name:'galaxy_message',buttonParamsJson:JSON.stringify({mode:'published',flow_message_version:'3',flow_token:token,flow_id:flowId,flow_cta:'Completar dirección',flow_action:'navigate',flow_action_payload:{screen:'DELIVERY',params:{}}})}:{name:'quick_reply',buttonParamsJson:JSON.stringify({display_text:'Probar botón',id:token})};
 return {kind,token,message:{interactiveMessage:{body:{text:kind==='flow'?'PRUEBA TARS · Completa los campos con datos ficticios. No se registra ningún pedido.':'PRUEBA TARS · Pulsa el botón para comprobar si WhatsApp admite mensajes interactivos.'},footer:{text:'Laboratorio sin ventas'},nativeFlowMessage:{buttons:[button],messageVersion:1,messageParamsJson:'{}'}}}};
}
function nodes(kind){
 if(['location_text','address_text','address_field','neighborhood_field','address_capture','forms_link','list_legacy'].includes(kind))return [];
 if(kind==='location_private')return [{tag:'biz',attrs:{},content:[{tag:'interactive',attrs:{type:'native_flow',v:'1'},content:[{tag:'native_flow',attrs:{v:'2',name:'send_location'}}]}]},{tag:'bot',attrs:{biz_bot:'1'}}];
 if(kind==='location_proto')return [];
 if(kind==='location_header')return [{tag:'biz',attrs:{},content:[{tag:'interactive',attrs:{type:'native_flow',v:'1'},content:[{tag:'native_flow',attrs:{v:'2',name:'send_location'}}]}]}];
 if(kind==='list_biz')return [{tag:'biz',attrs:{},content:[{tag:'list',attrs:{type:'product_list',v:'2'}}]}];
 return [{tag:'biz',attrs:{},content:[{tag:'interactive',attrs:{type:'native_flow',v:'1'},content:[{tag:'native_flow',attrs:{v:'2',name:kind==='flow'?'galaxy_message':kind==='address_native'?'address_message':['location','location_minimal','location_wrapped'].includes(kind)?'send_location':'mixed'}}]}]}];
}
function normalizeJid(s){return typeof s==='string'?s.replace(/:\d+@/,'@'):'';}
function extract(content){
 let m=content||{};
 for(let i=0;i<5;i++){
  const next=m.ephemeralMessage?.message||m.viewOnceMessage?.message||m.viewOnceMessageV2?.message||m.viewOnceMessageV2Extension?.message;
  if(!next)break;m=next;
 }
 return m;
}
function isRecipient(m,allowed){return !!m?.key&&!m.key.fromMe&&allowed.some(j=>[m.key.remoteJid,m.key.remoteJidAlt].map(normalizeJid).includes(j));}
function parseReply(m,probe,allowed){
 if(!isRecipient(m,allowed))return null;
 const c=extract(m.message);
 if(probe.kind==='forms_link')return null;
 if(probe.kind==='address_native'){
  const r=c.interactiveResponseMessage,n=r?.nativeFlowResponseMessage,raw=n?.paramsJson;
  if(typeof raw!=='string'||raw.length>4096)return null;
  let data;try{data=JSON.parse(raw);}catch{return null;}
  if(!data||typeof data!=='object'||Array.isArray(data))return null;
  const quote=r.contextInfo?.stanzaId;
  if(quote&&quote!==probe.messageId)return null;
  if(!quote||quote!==probe.messageId)return null;
  if(n.name&&n.name!=='address_message')return null;
  const values=data.values&&typeof data.values==='object'&&!Array.isArray(data.values)?data.values:data;
  const address=[values.address,values.address_line1,values.address_line_1,values.street_address].find(v=>safeText(v,5,240));
  const barrio=[values.neighborhood,values.barrio].find(v=>safeText(v,2,100));
  if(!address)return null;
  return {kind:'address-native',hasNeighborhood:!!barrio};
 }
 if(probe.kind==='address_capture'){
  const raw=c.conversation??c.extendedTextMessage?.text,quote=c.extendedTextMessage?.contextInfo?.stanzaId;
  if(quote&&quote!==probe.messageId||typeof raw!=='string'||raw.length>400)return null;
  const combined=raw.trim().match(/^(?:direcci[oó]n\s*:\s*)?([^\r\n;]+?)(?:\r?\n|;|,\s*)\s*barrio\s*:\s*([^\r\n;]+)$/i);
  const single=(kind,value)=>parseReply({key:m.key,message:{conversation:value}},{...probe,kind},allowed);
  if(combined&&single('address_field',combined[1])&&single('neighborhood_field',combined[2]))return {kind:'address-capture',fields:['address','neighborhood']};
  const labeledBarrio=/^\s*barrio\s*:/i.test(raw),labeledAddress=/^\s*(?:direcci[oó]n|dir)\s*:/i.test(raw);
  if(!labeledBarrio&&single('address_field',raw))return {kind:'address-capture',fields:['address']};
  if(!labeledAddress&&(probe.capturedAddress||labeledBarrio)&&single('neighborhood_field',raw))return {kind:'address-capture',fields:['neighborhood']};
  return null;
 }
 if(['address_field','neighborhood_field'].includes(probe.kind)){
  const raw=c.conversation??c.extendedTextMessage?.text,quote=c.extendedTextMessage?.contextInfo?.stanzaId;
  if(quote&&quote!==probe.messageId||typeof raw!=='string'||raw.length>240||/[?¿\r\n]/.test(raw))return null;
  const value=raw.trim().replace(probe.kind==='address_field'?/^(?:direcci[oó]n|dir)\s*:\s*/i:/^barrio\s*:\s*/i,'');
  const norm=value.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
  if(/^(?:omitir|detener|hola|gracias|si|no|ok|listo|nada|no se|buenas|confirmo cambio|rechazo cambio|no puedo)$/.test(norm))return null;
  if(probe.kind==='address_field'){
   if(!safeText(value,5,240)||!/\d/.test(value)||!/(?:^|\s)(?:mz|manzana|calle|cl|carrera|cra|kr|casa|tv|transversal|diagonal|dg|avenida|av|apto|apartamento|lote|km|via|vereda)(?:\s|\.|#|\d|$)/i.test(norm)||/\bbarrio\s*:/i.test(value))return null;
  }else{
   if(!safeText(value,2,100)||!/\p{L}/u.test(value)||/^(?:mz|manzana|calle|cl|carrera|cra|kr|casa|tv|transversal|diagonal|dg|avenida|av|apto|apartamento|lote)\b/i.test(norm))return null;
  }
  return {kind:probe.kind};
 }
 if(probe.kind==='address_text'){
  const text=c.conversation??c.extendedTextMessage?.text,quote=c.extendedTextMessage?.contextInfo?.stanzaId;
  if(quote&&quote!==probe.messageId)return null;
  if(typeof text!=='string'||text.length>400)return null;
  const fields=text.trim().match(/^direcci[oó]n\s*:\s*([^\r\n]+)\r?\n\s*barrio\s*:\s*([^\r\n]+)$/i);
  if(!fields||!safeText(fields[1],5,240)||!safeText(fields[2],2,100))return null;
  return {kind:'address-text'};
 }
 if(['location','location_minimal','location_wrapped','location_private','location_header','location_proto','location_text'].includes(probe.kind)){
  const loc=c.locationMessage;if(!loc||!Number.isFinite(loc.degreesLatitude)||!Number.isFinite(loc.degreesLongitude)||Math.abs(loc.degreesLatitude)>90||Math.abs(loc.degreesLongitude)>180)return null;
  const quote=loc.contextInfo?.stanzaId;if(quote&&quote!==probe.messageId)return null;
  return {kind:'location',correlated:!!quote&&quote===probe.messageId};
 }
 if(probe.choices){
  const raw=c.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson;let data;
  if(typeof raw==='string'&&raw.length<=4096){try{data=JSON.parse(raw);}catch{return null;}}
  const selected=data?.id??c.buttonsResponseMessage?.selectedButtonId??c.templateButtonReplyMessage?.selectedId??c.listResponseMessage?.singleSelectReply?.selectedRowId;
  const quote=c.interactiveResponseMessage?.contextInfo?.stanzaId??c.buttonsResponseMessage?.contextInfo?.stanzaId??c.templateButtonReplyMessage?.contextInfo?.stanzaId??c.listResponseMessage?.contextInfo?.stanzaId;
  if(quote&&quote!==probe.messageId)return null;
  const choice=probe.choices.find(c=>c.id===selected);
  if(choice)return {kind:'choice',value:choice.value,label:choice.label};
  if(probe.messageId&&c.extendedTextMessage?.contextInfo?.stanzaId===probe.messageId){const ch=probe.choices.find(x=>x.label===c.extendedTextMessage.text?.trim());if(ch)return {kind:'quoted-choice',value:ch.value,label:ch.label};}
  return null;
 }
 if(probe.kind==='buttons'){
  if(c.buttonsResponseMessage?.selectedButtonId===probe.token||c.templateButtonReplyMessage?.selectedId===probe.token||c.listResponseMessage?.singleSelectReply?.selectedRowId===probe.token)return {kind:'buttons',format:'legacy'};
  if(probe.messageId&&c.extendedTextMessage?.contextInfo?.stanzaId===probe.messageId&&c.extendedTextMessage.text?.trim()==='Probar botón')return {kind:'quoted-text'};
 }
 const response=c.interactiveResponseMessage;
 let data;
 const raw=response?.nativeFlowResponseMessage?.paramsJson;
 if(typeof raw==='string'&&raw.length<=4096){try{data=JSON.parse(raw);}catch{return null;}}
 if(!data||typeof data!=='object'||Array.isArray(data))return null;
 if(probe.kind==='buttons')return data.id===probe.token?{kind:'buttons'}:null;
 if(probe.kind!=='flow'||(response?.contextInfo?.stanzaId&&response.contextInfo.stanzaId!==probe.messageId)||data.flow_token!==probe.token||!safeText(data.address,5,240)||!safeText(data.neighborhood,2,100))return null;
 return {kind:'flow',address:data.address.trim(),neighborhood:data.neighborhood.trim()};
}
function diagnostic(m,probe,allowed){const c=extract(m?.message);const r=c.interactiveResponseMessage;let obj;try{const raw=r?.nativeFlowResponseMessage?.paramsJson;if(typeof raw==='string'&&raw.length<=4096)obj=JSON.parse(raw);}catch{}
 const types=['interactiveResponseMessage','buttonsResponseMessage','templateButtonReplyMessage','listResponseMessage','locationMessage','liveLocationMessage','extendedTextMessage','conversation'].filter(k=>c[k]!=null);
 return {types,recipient:isRecipient(m,allowed),addressing:[m?.key?.remoteJid,m?.key?.remoteJidAlt].filter(Boolean).map(x=>x.split('@').at(-1)),fromMe:!!m?.key?.fromMe,tokenMatched:obj?.id===probe.token||obj?.flow_token===probe.token||!!probe.choices?.some(x=>x.id===(obj?.id??c.buttonsResponseMessage?.selectedButtonId??c.listResponseMessage?.singleSelectReply?.selectedRowId)),quotedCurrent:!!probe.messageId&&[r?.contextInfo?.stanzaId,c.extendedTextMessage?.contextInfo?.stanzaId,c.buttonsResponseMessage?.contextInfo?.stanzaId,c.listResponseMessage?.contextInfo?.stanzaId,c.locationMessage?.contextInfo?.stanzaId].includes(probe.messageId),parameterFields:['id','flow_token','address','neighborhood'].filter(k=>obj&&Object.hasOwn(obj,k))};}
module.exports={validNumber,validFlow,makeProbe,nodes,normalizeJid,parseReply,diagnostic};
