'use strict';
// Bounded tool loop. The model owns dialogue; tools own authorization and writes.
// Only synthetic data is currently enabled by the caller's isolated laboratory.
const MAX_STEPS=4;
async function runAgent({intelligence,kind,scope,message,history,state,tools,execute,directTool}){
 const results=[];
 // Only the caller's exact, validated intent may bypass the model; the same tool guards still run.
 if(directTool!==undefined){
  if(!Object.hasOwn(tools,directTool)||directTool==='reply')return {text:'No pude completar la consulta en este momento. Intenta nuevamente.',results};
  let result;
  try{result=await execute(directTool,{});}catch(e){result={ok:false,error:'No se pudo ejecutar la operación'};}
  results.push({tool:directTool,...result});
  return {text:result.ok===true&&result.terminal&&result.verifiedText?result.verifiedText:'No pude completar la operación. Revisa los datos o vuelve a solicitarla.',results};
 }
 let verified=null,unresolved=false;
 const attempted=new Set();
 const keyOf=v=>v&&typeof v==='object'?(Array.isArray(v)?'['+v.map(keyOf).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+keyOf(v[k])).join(',')+'}'):JSON.stringify(v);
 for(let i=0;i<MAX_STEPS;i++){
  const plan=await intelligence.autonomousTurn(kind,{message,history,state:state(),tools,results},{scope});
  if(!plan)return {text:verified||'No pude completar la consulta en este momento. Intenta nuevamente.',results};
  if(plan.tool==='reply'){
   if(!Object.hasOwn(tools,'reply')){results.push({tool:'reply',ok:false,error:'Esta consulta requiere una herramienta autorizada; no respondas con información sin verificar.'});continue;}
   if(unresolved){return {text:'No pude guardar esos datos todavía. ¿Puedes aclararlos para continuar?',results};}
   const text=typeof plan.args.text==='string'?plan.args.text.trim().slice(0,1800):'';
   return {text:verified||text||'¿En qué te puedo ayudar?',results};
  }
  if(!Object.hasOwn(tools,plan.tool)){
   unresolved=true;results.push({tool:plan.tool,error:'Herramienta no autorizada'});continue;
  }
  const key=plan.tool+'|'+keyOf(plan.args);
  if(attempted.has(key)){results.push({tool:plan.tool,ok:false,error:'Acción idéntica ya evaluada en este turno. Usa su resultado o responde.'});continue;}
  attempted.add(key);
  let result;
  try{result=await execute(plan.tool,plan.args);}catch(e){result={ok:false,error:String(e.message).slice(0,240)};}
  if(result.ok===false&&!Array.isArray(result.missing)){unresolved=true;verified=null;}
  else if(result.ok===true)unresolved=false;
  results.push({tool:plan.tool,...result});
  if(result.ok===true&&result.verifiedText)verified=result.verifiedText;
  // Do not allow another write or a fabricated success after a terminal operation.
  if(result.terminal)return {text:result.ok===true?(result.verifiedText||'No fue posible verificar el resultado.'):('No fue posible realizar la operación. '+(result.error||'')),results};
 }
 return {text:verified||'Necesito aclarar algunos datos para continuar. ¿Me ayudas?',results};
}
module.exports={runAgent,MAX_STEPS};
