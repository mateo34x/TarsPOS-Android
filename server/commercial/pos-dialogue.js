'use strict';
const {validAgentPlan,renderAgentResult,UNAVAILABLE}=require('./intelligence');

// The only customer transport in an automatic POS turn. A tool returns a value,
// never ownership of the socket. A missing acknowledgement must not trigger a retry.
async function sendAgentResponse({socket,chat,id,stage,stageBefore,provenance},plan,result){
 const menu=result.tool==='send_menu';
 const parts=[];
 if(menu&&result.image)parts.push({image:result.image.bytes,mimetype:result.image.mime});
 if(!parts.length||result.mode==='both'){
  // A verified transaction/status cannot be prefixed by a speculative model claim.
  const text=result.tool?renderAgentResult(plan,result.text):result.text;
  parts.push({text});
 }
 for(const content of parts){
  let sent;
  try{sent=await socket.sendMessage(chat,content);}
  finally{
   try{provenance?.({
    incomingMessageId:id,stageBefore,stage:stage(),owner:plan?'IA':'fallback',
    action:plan?.action??null,route:!plan?'fallback':result.tool?'herramienta':'IA',
    tool:result.tool??null,sender:sendAgentResponse.name,outgoingMessageId:sent?.key?.id??null,
    format:content.image?'image':'text'
   });}catch{/* Diagnostics cannot change a transaction. */}
  }
  await result.afterSent?.(sent,content.text);
 }
 return true;
}

async function runDialogue(turn){
 const {intelligence,body,stageBefore,media,context,scope,execute}=turn;
 let plan;
 if(intelligence.enabled?.()&&typeof intelligence.agentTurn==='function'){
  try{plan=await intelligence.agentTurn('pos',body,{scope,stage:stageBefore,media,context});}
  catch{intelligence.noteEvent?.('pos','provider_error');}
 }else intelligence.noteEvent?.('pos','disabled');
 if(!validAgentPlan('pos',plan)){
  intelligence.noteEvent?.('pos','unanswered');
  intelligence.noteRoute?.('pos','clarify');
  const text=turn.onUnavailable?await turn.onUnavailable():UNAVAILABLE;
  return sendAgentResponse(turn,null,{text});
 }
 const direct=['CHAT','GREETING','THANKS','CLARIFY'].includes(plan.action);
 let result;
 try{
  result=direct?{text:plan.message}:await execute(plan.action);
 }catch(error){
  intelligence.noteEvent?.('pos','tool_error');
  throw error;
 }
 if(!result)return true; // the persisted draft already processed this message
 if(result.tool!=='verified_read')intelligence.noteRoute?.('pos','ai');
 return sendAgentResponse(turn,plan,result);
}
function trace(event){
 if(process.env.TARS_POS_TRACE==='1')console.info(JSON.stringify(event));
}
// Instrument only explicit legacy runs. Forward every send, including duplicates.
function traceLegacy(socket,chat,id,stage,provenance){
 const stageBefore=stage();
 const transport=Object.create(socket);
 transport.sendMessage=async function sendLegacyResponse(jid,content,...args){
  const sent=await socket.sendMessage(jid,content,...args);
  if(jid===chat){
   try{provenance({incomingMessageId:id,stageBefore,stage:stage(),owner:'legacy',route:'legacy',
    sender:sendLegacyResponse.name,outgoingMessageId:sent?.key?.id??null,format:content.image?'image':'text'});}catch{}
  }
  return sent;
 };
 return transport;
}
module.exports={runDialogue,trace,traceLegacy};
