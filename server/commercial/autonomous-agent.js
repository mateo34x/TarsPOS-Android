'use strict';
// Bounded tool loop. The model owns dialogue; tools own authorization and writes.
// Live POS planning and the synthetic lab share the same allowlisted, validated tools.
const MAX_STEPS=4;
async function runAgent(options){
 const {intelligence,kind,directTool}=options;
 let task;try{task=intelligence.beginAutonomousTurn?.(kind);}catch{}
 let outcome='failed';const observe=(value)=>{outcome=value;};
 const note=(method,...args)=>{try{intelligence[method]?.(kind,...args);}catch{}};
 try{
  if(intelligence.enabled?.()===false){observe('disabled');note('noteEvent','disabled');note('noteRoute','clarify');return {text:'El asistente no está disponible en este momento.',results:[]};}
  note('noteRoute',directTool===undefined||options.planned===true?'ai':'local');
  return await runTurn({...options,task,observe},note);
 }finally{try{task?.end(outcome);}catch{}}
}
async function runTurn({intelligence,kind,scope,message,history,state,tools,execute,directTool,task,observe,stopAfter,shapeReply},note){
 const results=[];
 const stopUncertain=tool=>{observe('uncertain');note('noteEvent','tool_error');results.push({tool,ok:false,terminal:true,uncertain:true});return {text:'No pude verificar el resultado. Un encargado debe revisar la operación antes de repetirla.',results};};
 // Only the caller's exact, validated intent may bypass the model; the same tool guards still run.
 if(directTool!==undefined){
  if(!Object.hasOwn(tools,directTool)||directTool==='reply')return {text:'No pude completar la consulta en este momento. Intenta nuevamente.',results};
  let result;
  try{task?.tool(directTool);}catch{}
  try{result=await execute(directTool,{});}catch{return stopUncertain(directTool);}
  if(!result||typeof result.ok!=='boolean'||result.uncertain===true)return stopUncertain(directTool);
  results.push({...result,tool:directTool});
  const receipt=result.ok===true&&result.terminal&&typeof result.verifiedText==='string'?result.verifiedText.trim():'';
  observe(receipt?'verified':'failed');
  return {text:receipt||'No pude completar la operación. Revisa los datos o vuelve a solicitarla.',results};
 }
 let verified=null,unresolved=false,info=[],followUp='';
 const fallbackInfo=()=>[...info,followUp].filter(Boolean).join('\n\n');
 const interrupted=()=>{const fallback=verified&&!unresolved?verified:fallbackInfo();observe(fallback?'verified':'failed');return {text:fallback||'No pude completar la consulta en este momento. Intenta nuevamente.',results};};
 const attempted=new Set();
 const keyOf=v=>v&&typeof v==='object'?(Array.isArray(v)?'['+v.map(keyOf).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+keyOf(v[k])).join(',')+'}'):JSON.stringify(v);
 for(let i=0;i<MAX_STEPS;i++){
  let plan;
  try{plan=await intelligence.autonomousTurn(kind,{message,history,state:state(),tools,results},{scope,task});}catch{note('noteEvent','provider_error');return interrupted();}
  if(plan&&(typeof plan.tool!=='string'||!plan.args||typeof plan.args!=='object'||Array.isArray(plan.args))){note('noteEvent','invalid_plan');verified=null;unresolved=true;continue;}
  if(!plan)return interrupted();
  if(plan.tool==='reply'){
   if(!Object.hasOwn(tools,'reply')){results.push({tool:'reply',ok:false,error:'Esta consulta requiere una herramienta autorizada; no respondas con información sin verificar.'});continue;}
   let candidate=typeof plan.args.text==='string'?plan.args.text.trim().slice(0,1800):'';if(typeof shapeReply==='function')candidate=shapeReply(candidate);
   const ai=require('./intelligence'),source=info.join('\n');
   // The model may phrase verified information or explain a rejected write,
   // but it may never announce that an operation succeeded on its own.
   const safe=candidate&&!(unresolved&&ai.claimsSuccess(candidate))&&(source?ai.figuresVerified(candidate,source)&&ai.infoClaimsVerified(candidate,source):!ai.unverifiedCommercialClaim(candidate));
   const text=safe?candidate:fallbackInfo()||(unresolved?'No pude guardar esos datos todavía. ¿Puedes aclararlos para continuar?':candidate?'No tengo información comercial verificada para esa consulta. Puedes consultar al encargado.':'¿En qué te puedo ayudar?');
   observe(verified?'verified':safe?'reply':'clarification');return {text:verified||text,results};
  }
  if(!Object.hasOwn(tools,plan.tool)){
   unresolved=true;verified=null;note('noteEvent','tool_rejected');results.push({tool:plan.tool,error:'Herramienta no autorizada'});continue;
  }
  let key;try{key=plan.tool+'|'+keyOf(plan.args);}catch{note('noteEvent','invalid_plan');verified=null;unresolved=true;continue;}
  if(attempted.has(key)){results.push({tool:plan.tool,ok:false,error:'Acción idéntica ya evaluada en este turno. Usa su resultado o responde.'});continue;}
  attempted.add(key);
  let result;
  try{task?.tool(plan.tool);}catch{}
  try{result=await execute(plan.tool,plan.args);}catch{return stopUncertain(plan.tool);}
  if(!result||typeof result.ok!=='boolean'||result.uncertain===true)return stopUncertain(plan.tool);
  verified=result.ok===true&&typeof result.verifiedText==='string'?result.verifiedText.trim()||null:null;
  if(result.ok===false)unresolved=!Array.isArray(result.missing);
  else unresolved=false;
  results.push({...result,tool:plan.tool});
  if(result.ok===true&&typeof result.info==='string')info.push(result.info);
  // El servidor ya sabe cuál es el siguiente paso: se cierra el turno sin otra llamada al modelo solo para redactar.
  if(result.ok===true&&typeof stopAfter==='function'&&stopAfter(plan.tool,result)){observe('verified');return {text:'',results,quick:true};}
  if(typeof result.followUp==='string')followUp=result.followUp;
  // Do not allow another write or a fabricated success after a terminal operation.
  if(result.terminal){observe(result.ok===true&&verified?'verified':'failed');return {text:result.ok===true?(verified||'No fue posible verificar el resultado.'):('No fue posible realizar la operación. '+(typeof result.error==='string'&&result.error.length<=240?result.error:'')),results};}
 }
 observe(verified?'verified':'clarification');return {text:verified||fallbackInfo()||'Necesito aclarar algunos datos para continuar. ¿Me ayudas?',results};
}
// The model receives neither the incoming message nor the result on this path.
async function verifiedRead(intelligence,kind,read,planned=false,tool=kind==='pet'?'appointment_status':'order_status'){
 const result=await runAgent({intelligence,kind,planned,directTool:tool,tools:{[tool]:'read'},
  execute:()=>({ok:true,terminal:true,verifiedText:read()})});
 return result.text;
}
// Exact public questions can read the stored text without forwarding it to the model.
function publicInfoQuestion(text){
 if(/^(?:(?:hay|tienen|tienes|que|cuales son (?:sus|las)) )?(?:promociones|ofertas|descuentos)(?: (?:vigentes|actuales|disponibles))?$/.test(text))return 'promotions';
 if(/^(?:(?:cuales son (?:sus|las)|cual es (?:su|la)) )?(?:condiciones comerciales|politicas?|politica de (?:cambios|cancelacion|devolucion|devoluciones|reservas))$/.test(text))return 'policies';
 return null;
}
function publicInfoAnswer(info,key){
 const published=typeof info[key]==='string'?info[key].trim():'';
 return published||'No tengo información verificada sobre '+(key==='promotions'?'promociones vigentes':'esa política comercial')+'. Puedes consultar al encargado.';
}
module.exports={runAgent,MAX_STEPS,verifiedRead,publicInfoQuestion,publicInfoAnswer};
