'use strict';
// Bounded tool loop. The model owns dialogue; tools own authorization and writes.
// Only synthetic data is currently enabled by the caller's isolated laboratory.
const MAX_STEPS=4;
async function runAgent({intelligence,kind,scope,message,history,state,tools,execute}){
 const results=[];
 let verified=null,unresolved=false;
 for(let i=0;i<MAX_STEPS;i++){
  const plan=await intelligence.autonomousTurn(kind,{message,history,state:state(),tools,results},{scope});
  if(!plan)return {text:verified||'No pude completar la consulta en este momento. Intenta nuevamente.',results};
  if(plan.tool==='reply'){
   if(unresolved){return {text:'No pude guardar esos datos todavía. ¿Puedes aclararlos para continuar?',results};}
   const text=typeof plan.args.text==='string'?plan.args.text.trim().slice(0,1800):'';
   return {text:verified||text||'¿En qué te puedo ayudar?',results};
  }
  if(!Object.hasOwn(tools,plan.tool)){
   unresolved=true;results.push({tool:plan.tool,error:'Herramienta no autorizada'});continue;
  }
  let result;
  try{result=await execute(plan.tool,plan.args);}catch(e){result={ok:false,error:String(e.message).slice(0,240)};}
  unresolved=result.ok===false&&!Array.isArray(result.missing);
  results.push({tool:plan.tool,...result});
  if(result.verifiedText)verified=result.verifiedText;
  // Do not allow another write or a fabricated success after a terminal operation.
  if(result.terminal)return {text:verified||result.error||'No fue posible realizar la operación.',results};
 }
 return {text:verified||'Necesito aclarar algunos datos para continuar. ¿Me ayudas?',results};
}
module.exports={runAgent,MAX_STEPS};
