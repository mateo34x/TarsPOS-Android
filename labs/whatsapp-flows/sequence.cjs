'use strict';
const {makeProbe,parseReply,diagnostic,normalizeJid,validFlow}=require('./protocol.cjs');
const DEFAULT_STAGES=['delivery','list','location','payment','confirmation'];
const names={buttons:'Botón simple',delivery:'Recogida o domicilio',list:'Lista de productos',location:'Solicitar ubicación',payment:'Forma de pago',confirmation:'Confirmar o rechazar cambio',flow:'Formulario Meta'};
function createSequence({stages=DEFAULT_STAGES,flowId='',clock=Date.now}={}){
 if(!Array.isArray(stages)||!stages.length||stages.length>7||stages.some(k=>!Object.hasOwn(names,k))||new Set(stages).size!==stages.length)throw Error('Secuencia inválida');
 if(stages.includes('flow')&&!validFlow(flowId))throw Error('Se necesita un Flow propio publicado');
 let index=0,active=null,results=[],seen=new Set();
 function next(){
  if(active)throw Error('Ya existe una prueba activa');
  if(index>=stages.length)return null;
  const probe=makeProbe(stages[index],flowId);
  active={probe,index,started:0};return active;
 }
 function arm(messageId){if(!active||active.started)throw Error('Prueba no disponible');if(typeof messageId!=='string'||!messageId)throw Error('ID de mensaje inválido');active.probe.messageId=messageId;active.started=clock();}
 function complete(status,detail){
  if(!active)return null;
  const result={stage:active.probe.kind,label:names[active.probe.kind],status,detail};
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
  if(answer.kind==='quoted-text'||answer.kind==='quoted-choice')return {info,result:complete('partial','Texto citado; no confirma token nativo'+(answer.label?' · '+answer.label:''))};
  if(answer.kind==='location')return {info,result:complete('partial','Punto fijo recibido; '+(answer.correlated?'cita vinculada, ':'sin cita, ')+'comprueba visualmente si abrió el selector nativo')};
  return {info,result:complete('ok',answer.label|| (answer.kind==='flow'?'Formulario recibido (sin guardar datos)':'Botón recibido'))};
 }
 return {next,arm,receive,complete,results:()=>results.slice(),current:()=>active,remaining:()=>stages.length-index,total:stages.length};
}
module.exports={createSequence,DEFAULT_STAGES,names};
