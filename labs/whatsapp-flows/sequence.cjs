'use strict';
const {makeProbe,parseReply,diagnostic,normalizeJid,validFlow}=require('./protocol.cjs');
const DEFAULT_STAGES=['delivery','list','location','payment','confirmation'];
const V4_STAGES=['list','list_buttons','location','location_text','confirmation'];
const V5_STAGES=['list','list_legacy','list_buttons','location','location_minimal','location_text','address_text','confirmation'];
const V6_STAGES=['list_biz','list_buttons','location_wrapped','location_text','address_field','neighborhood_field','confirmation'];
const V7_STAGES=['location_private'];
const V71_STAGES=['location_header','location_proto','location_text'];
const V81_STAGES=['address_native','address_capture','address_confirm'];
const names={forms_link:'TARS Forms · enlace web propio',address_native:'Selector nativo de dirección (experimental)',address_capture:'Captura conversacional de dirección y barrio',address_confirm:'Confirmación de los datos capturados',buttons:'Botón simple',delivery:'Recogida o domicilio',list:'Lista desplegable original',list_legacy:'Lista tradicional listMessage',list_biz:'Lista tradicional con nodo de lista',list_buttons:'Productos con tres botones',location:'Solicitar ubicación nativa',location_minimal:'Ubicación nativa con parámetros mínimos',location_wrapped:'Ubicación nativa con envoltorio de contexto',location_private:'Ubicación nativa con nodo para chat privado',location_header:'Ubicación sin envoltorio, cabecera explícita y contexto',location_proto:'Solicitud directa requestLocationMessage',location_text:'Ubicación mediante adjunto',address_text:'Dirección y barrio por texto (alternativa)',address_field:'Dirección en mensaje separado',neighborhood_field:'Barrio en mensaje separado',payment:'Forma de pago',confirmation:'Confirmar o rechazar cambio',flow:'Formulario Meta'};
function createSequence({stages=DEFAULT_STAGES,flowId='',formUrl='',clock=Date.now}={}){
 if(!Array.isArray(stages)||!stages.length||stages.length>9||stages.some(k=>!Object.hasOwn(names,k))||new Set(stages).size!==stages.length)throw Error('Secuencia inválida');
 if(stages.includes('flow')&&!validFlow(flowId))throw Error('Se necesita un Flow propio publicado');
 let index=0,active=null,results=[],seen=new Set();
 function next(){
  if(active)throw Error('Ya existe una prueba activa');
  if(index>=stages.length)return null;
  const probe=makeProbe(stages[index],flowId,formUrl);
  if(probe.kind==='address_confirm'&&!results.some(r=>r.stage==='address_capture'&&r.status==='ok')){results.push({stage:probe.kind,label:names[probe.kind],status:'skipped',detail:'No se completaron ambos campos de captura',delivery:'pending'});index++;return next();}
  active={probe,index,started:0,delivery:'pending'};return active;
 }
 function arm(messageId){if(!active||active.started)throw Error('Prueba no disponible');if(typeof messageId!=='string'||!messageId)throw Error('ID de mensaje inválido');active.probe.messageId=messageId;active.started=clock();}
 function complete(status,detail){
  if(!active)return null;
  const result={stage:active.probe.kind,label:names[active.probe.kind],status,detail,delivery:active.delivery};
  results.push(result);index++;active=null;return result;
 }
 function receive(m,allowed){
  if(!active||!active.started||m?.key?.fromMe||!m?.key?.id)return null;
  if(!allowed.some(j=>[m.key.remoteJid,m.key.remoteJidAlt].map(normalizeJid).includes(j)))return null;
  const stamp=Number(m.messageTimestamp)*1000;
  if(!Number.isFinite(stamp)||stamp<active.started-1000||stamp>clock()+120000)return null;
  const id=m.key.id;if(seen.has(id))return null;seen.add(id);if(seen.size>512)seen.delete(seen.values().next().value);
  const p=active.probe,info=diagnostic(m,p,allowed),answer=parseReply(m,p,allowed);
  const plain=m.message?.conversation??m.message?.extendedTextMessage?.text;
  const quote=m.message?.extendedTextMessage?.contextInfo?.stanzaId;
  if(!answer&&typeof plain==='string'&&(!quote||quote===p.messageId)){
   if(plain.trim().toUpperCase()==='OMITIR')return {info,result:complete('omitted','Omitida por el receptor')};
   if(plain.trim().toUpperCase()==='DETENER')return {info,stop:true};
  }
  if(!answer)return {info};
  if(answer.kind==='quoted-text'||answer.kind==='quoted-choice'){active.delivery='response';return {info,result:complete('partial','Texto citado; no confirma token nativo'+(answer.label?' · '+answer.label:''))};}
  if(['address_field','neighborhood_field'].includes(answer.kind)){active.delivery='response';return {info,result:complete('ok',answer.kind==='address_field'?'Dirección plausible recibida; no se guardó':'Barrio plausible recibido; no se guardó')};}
  if(answer.kind==='address-native'){active.delivery='response';return {info,result:complete('partial',answer.hasNeighborhood?'Dirección y barrio presentes en respuesta vinculada; confirma visualmente el selector nativo':'Dirección recibida desde respuesta vinculada; barrio no disponible; confirma visualmente el selector')};}
  if(answer.kind==='address-capture'){
   active.delivery='response';if(answer.fields.includes('address'))p.capturedAddress=true;if(answer.fields.includes('neighborhood'))p.capturedNeighborhood=true;
   if(!p.capturedAddress||!p.capturedNeighborhood)return {info,progress:p.capturedAddress?'Dirección recibida; falta barrio.':'Barrio recibido; falta dirección.'};
   return {info,result:complete('ok','Dirección y barrio plausibles recibidos; no se guardaron datos')};
  }
  if(answer.kind==='address-text'){active.delivery='response';return {info,result:complete('ok','Dos campos válidos por texto; no es un Flow nativo. No se guardaron datos')};}
  if(answer.kind==='location'){active.delivery='response';return {info,result:complete(p.kind==='location_text'?'ok':'partial',p.kind==='location_text'?'Punto fijo recibido por alternativa manual':'Punto fijo recibido; '+(answer.correlated?'cita vinculada, ':'sin cita, ')+'comprueba visualmente si abrió el selector nativo')};}
  active.delivery='response';return {info,result:complete('ok',answer.label|| (answer.kind==='flow'?'Formulario recibido (sin guardar datos)':'Botón recibido'))};
 }
 function acknowledge(key,status,allowed){
  if(!active?.started||key?.fromMe!==true||key.id!==active.probe.messageId||!allowed.some(j=>[key.remoteJid,key.remoteJidAlt].map(normalizeJid).includes(j)))return false;
  const rank={pending:0,server:1,delivered:2,read:3,response:4};
  if(!Object.hasOwn(rank,status)||rank[status]<=rank[active.delivery])return false;
  active.delivery=status;return true;
 }
 return {next,arm,receive,complete,acknowledge,results:()=>results.slice(),current:()=>active,remaining:()=>stages.length-index,total:stages.length};
}
module.exports={createSequence,DEFAULT_STAGES,V4_STAGES,V5_STAGES,V6_STAGES,V7_STAGES,V71_STAGES,V81_STAGES,names};
