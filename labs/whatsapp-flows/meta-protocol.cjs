'use strict';
const {randomUUID}=require('node:crypto');
const {validNumber,validFlow}=require('./protocol.cjs');
function build(kind,to,flowId){
 if(!validNumber(to))throw Error('Número receptor inválido');
 const token='tars-cloud-lab-'+randomUUID();
 const base={messaging_product:'whatsapp',recipient_type:'individual',to,type:'interactive'};
 if(kind==='location')return {kind,token,payload:{...base,interactive:{type:'location_request_message',body:{text:'PRUEBA TARS · Comparte voluntariamente una ubicación fija pública o ficticia. No se guardarán coordenadas.'},action:{name:'send_location'}}}};
 if(kind!=='flow'||!validFlow(flowId))throw Error('Se necesita un Flow propio publicado');
 return {kind,token,payload:{...base,interactive:{type:'flow',body:{text:'PRUEBA TARS · Completa dirección y barrio ficticios. No se registra ningún pedido.'},action:{name:'flow',parameters:{flow_message_version:'3',flow_token:token,flow_id:flowId,flow_cta:'Completar dirección',flow_action:'navigate',flow_action_payload:{screen:'DELIVERY'}}}}}};
}
function inspectWebhook(body,session){
 if(body?.object!=='whatsapp_business_account'||!session?.messageId||!validNumber(session.recipient))return [];
 const results=[];
 for(const e of body.entry||[])for(const c of e.changes||[]){
  if(c.field!=='messages')continue;
  const v=c.value;if(v?.metadata?.phone_number_id!==session.phoneId)continue;
  for(const st of v.statuses||[])if(st.id===session.messageId&&st.recipient_id===session.recipient&&['sent','delivered','read','failed'].includes(st.status))results.push({kind:'status',status:st.status});
  for(const m of v.messages||[]){
   if(m.from!==session.recipient||m.context?.id!==session.messageId)continue;
   if(session.kind==='location'&&m.type==='location'&&Number.isFinite(m.location?.latitude)&&Number.isFinite(m.location?.longitude)&&Math.abs(m.location.latitude)<=90&&Math.abs(m.location.longitude)<=180)results.push({kind:'location',valid:true});
   if(session.kind==='flow'&&m.type==='interactive'&&m.interactive?.type==='nfm_reply'){
    const raw=m.interactive.nfm_reply?.response_json;let data;
    if(typeof raw!=='string'||raw.length>4096)continue;
    try{data=JSON.parse(raw);}catch{continue;}
    const text=(s,min,max)=>typeof s==='string'&&s.trim().length>=min&&s.trim().length<=max&&!/[\x00-\x1f\x7f]/.test(s);
    if(data?.flow_token===session.token&&text(data.address,5,240)&&text(data.neighborhood,2,100))results.push({kind:'flow',valid:true,fields:['address','neighborhood']});
   }
  }
 }
 return results;
}
module.exports={build,inspectWebhook};
