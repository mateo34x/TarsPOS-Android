'use strict';
const {randomUUID}=require('node:crypto');
const validNumber=s=>typeof s==='string'&&/^[1-9]\d{7,14}$/.test(s);
const validFlow=s=>typeof s==='string'&&/^\d{5,32}$/.test(s);
const safeText=(s,min,max)=>typeof s==='string'&&s.trim().length>=min&&s.trim().length<=max&&!/[\x00-\x1f\x7f]/.test(s);
function makeProbe(kind,flowId=''){
 const token='tars-lab-'+randomUUID();
 if(kind==='flow'&&!validFlow(flowId))throw Error('Se requiere ID de un Flow propio publicado.');
 if(!['flow','buttons'].includes(kind))throw Error('Modo inválido');
 const button=kind==='flow'?{name:'galaxy_message',buttonParamsJson:JSON.stringify({mode:'published',flow_message_version:'3',flow_token:token,flow_id:flowId,flow_cta:'Completar dirección',flow_action:'navigate',flow_action_payload:{screen:'DELIVERY',params:{}}})}:{name:'quick_reply',buttonParamsJson:JSON.stringify({display_text:'Probar botón',id:token})};
 return {kind,token,message:{interactiveMessage:{body:{text:kind==='flow'?'PRUEBA TARS · Completa los campos con datos ficticios. No se registra ningún pedido.':'PRUEBA TARS · Pulsa el botón para comprobar si WhatsApp admite mensajes interactivos.'},footer:{text:'Laboratorio sin ventas'},nativeFlowMessage:{buttons:[button],messageVersion:1,messageParamsJson:'{}'}}}};
}
function nodes(kind){
 return [{tag:'biz',attrs:{},content:[{tag:'interactive',attrs:{type:'native_flow',v:'1'},content:[{tag:'native_flow',attrs:{v:'2',name:kind==='flow'?'galaxy_message':'mixed'}}]}]}];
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
 if(data.flow_token!==probe.token||!safeText(data.address,5,240)||!safeText(data.neighborhood,2,100))return null;
 return {kind:'flow',address:data.address.trim(),neighborhood:data.neighborhood.trim()};
}
function diagnostic(m,probe,allowed){const c=extract(m?.message);const r=c.interactiveResponseMessage;let obj;try{const raw=r?.nativeFlowResponseMessage?.paramsJson;if(typeof raw==='string'&&raw.length<=4096)obj=JSON.parse(raw);}catch{}
 const types=['interactiveResponseMessage','buttonsResponseMessage','templateButtonReplyMessage','listResponseMessage','extendedTextMessage','conversation'].filter(k=>c[k]!=null);
 return {types,recipient:isRecipient(m,allowed),addressing:[m?.key?.remoteJid,m?.key?.remoteJidAlt].filter(Boolean).map(x=>x.split('@').at(-1)),fromMe:!!m?.key?.fromMe,tokenMatched:obj?.id===probe.token||obj?.flow_token===probe.token,quotedCurrent:!!probe.messageId&&[r?.contextInfo?.stanzaId,c.extendedTextMessage?.contextInfo?.stanzaId,c.buttonsResponseMessage?.contextInfo?.stanzaId].includes(probe.messageId),parameterFields:['id','flow_token','address','neighborhood'].filter(k=>obj&&Object.hasOwn(obj,k))};}
module.exports={validNumber,validFlow,makeProbe,nodes,normalizeJid,parseReply,diagnostic};
