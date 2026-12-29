'use strict';
// Runtime del agente: el agente de IA solo DECIDE; el estado, las validaciones, los textos de hechos,
// la resiliencia y el respaldo viven aquí. Un fallo del agente nunca rompe la conversación.
const {validate}=require('./rt-schema');
const {createStore}=require('./rt-store');
const MIN=60000;
const CLAIM=/\b(estamos|quedamos|nos encontramos|ubicad[oa]s?|abrimos|cerramos|atendemos|horarios?|abiertos?|promoci[oó]n(?:es)?|descuentos?|gratis|ofertas?)\b/i;
// Los modelos suelen agregar campos de más (por ejemplo quotes.payment). Se descartan en vez de rechazar toda la acción;
// los VALORES siguen validándose por completo.
function trimArgs(schema,v,at,removed){
 if(!schema||v===null||typeof v!=='object')return v;
 if(Array.isArray(v))return schema.items?v.map((x,i)=>trimArgs(schema.items,x,at+'['+i+']',removed)):v;
 if(schema.type!=='object'||!schema.properties)return v;
 const out={};
 for(const [k,x] of Object.entries(v)){
  if(!Object.hasOwn(schema.properties,k)){if(schema.additionalProperties===false)removed.push(at+'.'+k);else out[k]=x;continue;}
  out[k]=trimArgs(schema.properties[k],x,at+'.'+k,removed);
 }
 return out;
}
const LABEL={items:'tu pedido',delivery:'la entrega',name:'el nombre',phone:'el teléfono',address:'la dirección',payment:'la forma de pago',transferAmount:'el monto a transferir',observations:'tus notas'};

function createRuntime({agent,domain,store=createStore(),transport={send:async()=>{}},now=Date.now,config={}}){
 const cfg={agentTimeoutMs:15000,agentHedgeMs:3500,agentRetries:1,breakerThreshold:3,breakerOpenMs:10000,maxSteps:4,turnBudgetMs:25000,remindAfterMs:5*MIN,resumeAfterMs:10*MIN,humanResumeMs:180*MIN,noticeMs:30*MIN,escalateAfter:4,...config};
 const queues=new Map();
 const breaker={fails:0,openUntil:0};
 const stats={hedges:0,turns:0,agentCalls:0,agentFailures:0,fallbackTurns:0,breakerSkips:0,duplicates:0,handoffs:0,rejections:0};
 const rejections=[];

 async function callAgent(view){
  if(now()<breaker.openUntil){stats.breakerSkips++;throw new Error('breaker_open');}
  let last;
  for(let attempt=0;attempt<=cfg.agentRetries;attempt++){
   let timer;
   try{
    stats.agentCalls++;
    // Si la respuesta tarda más de agentHedgeMs se lanza una segunda petición igual y gana la primera que responda (recorta los picos de latencia).
    const out=await new Promise((resolve,reject)=>{
     let done=false,pending=0,hedge;
     const fin=(fn,v)=>{if(done)return;done=true;clearTimeout(timer);clearTimeout(hedge);fn(v);};
     const launch=()=>{pending++;Promise.resolve().then(()=>agent.decide(view)).then(v=>fin(resolve,v),e=>{pending--;if(pending===0)fin(reject,e);});};
     timer=setTimeout(()=>fin(reject,new Error('timeout')),cfg.agentTimeoutMs);
     if(cfg.agentHedgeMs>0)hedge=setTimeout(()=>{if(!done){stats.hedges++;stats.agentCalls++;launch();}},cfg.agentHedgeMs);
     launch();
    });
    if(!out||typeof out.tool!=='string')throw new Error('invalid_action');
    const args=out.args===undefined?{}:out.args;
    if(!args||typeof args!=='object'||Array.isArray(args))throw new Error('invalid_action');
    breaker.fails=0;return {tool:out.tool,args};
   }catch(e){last=e;stats.agentFailures++;if(/timeout|http_|breaker/.test(String(e.message)))break;}
   finally{clearTimeout(timer);}
  }
  if(++breaker.fails>=cfg.breakerThreshold)breaker.openUntil=now()+cfg.breakerOpenMs;
  throw last;
 }
 function sanitizeText(text,view,message){
  if(typeof text!=='string')return null;const t=text.trim();if(!t||t.length>600)return null;
  const allowed=new Set((JSON.stringify(view)+' '+(message.text||'')).match(/\d[\d.,]*/g)?.map(x=>x.replace(/\D/g,''))||[]);
  for(const tok of t.match(/\d[\d.,]*/g)||[])if(!allowed.has(tok.replace(/\D/g,'')))return null;
  // La IA no puede hacer preguntas de datos: eso lo pregunta la infraestructura.
  const keep=t.split(/(?<=[.!])\s+/).filter(s=>!/\?\s*$/.test(s.trim()));
  return keep.join(' ').trim()||null;
 }
 function setHuman(chat,by){chat.mode='human';chat.humanBy=by;chat.humanAt=now();chat.noticeAt=0;stats.handoffs++;}
 function ackText(saved,d){const cart=d&&d.items&&d.items.length?d.items.map(x=>x.q+' x '+(domain.catalog.find(p=>p.id===x.i)?.name||'producto')).join(' y '):null;return saved.length?'Anoté '+[...new Set(saved.map(k=>k==='items'&&cart?cart:(LABEL[k]||k)))].join(', ')+'.':'';}

 async function process(chatId,{id,text='',media=null,meta=null}){
  const chat=store.chat(chatId);stats.turns++;
  const emit=evt=>{try{cfg.onEvent?.({chatId,at:now(),...evt});}catch{}};
  emit({type:'incoming',text:String(text).slice(0,300),media:media?.type||null});
  if(id){if(chat.seen[id]){stats.duplicates++;return {replies:[],duplicate:true};}chat.seen[id]=now();const ks=Object.keys(chat.seen);if(ks.length>300)for(const k of ks.slice(0,ks.length-300))delete chat.seen[k];}
  const gap=chat.lastAt?now()-chat.lastAt:0;chat.lastAt=now();
  if(gap>10*MIN)chat.fallbackStreak=0;
  if(chat.draft&&chat.draft.reminded)chat.draft.reminded=false;
  chat.history.push({role:'user',text:String(text).slice(0,1500),media:media?.type||null});chat.history=chat.history.slice(-24);
  const out=[];const reply=(t,extra={})=>{if(t){out.push(t);chat.history.push({role:'assistant',text:t});chat.history=chat.history.slice(-24);emit({type:'reply',text:t.slice(0,1500),...extra});}};
  const finish=()=>{chat.botLast=out[out.length-1]||chat.botLast;store.save();return {replies:out};};

  if(chat.mode==='human'){
   if(chat.humanBy==='bot'&&now()-chat.humanAt>cfg.humanResumeMs){chat.mode='bot';delete chat.humanBy;}
   else{
    if(chat.humanBy==='bot'&&now()-(chat.noticeAt||0)>cfg.noticeMs){chat.noticeAt=now();reply('Tu mensaje quedó registrado. Un encargado te responderá en cuanto pueda.');}
    for(const t of out)await transport.send(chatId,t);return finish();
   }
  }
  chat.turns=(chat.turns||0)+1;
  const ctx={chat,store,message:{text:String(text),media},finalized:null,turn:chat.turns};
  const send=async()=>{for(const t of out)await transport.send(chatId,t);};

  // Volvió después de mucho tiempo con una solicitud a medias: se le muestra lo que quedó y se pregunta si continúa o empieza de nuevo.
  if(!media&&gap>=cfg.resumeAfterMs&&chat.draft&&!chat.pending&&!chat.payChange)domain.openResume?.(ctx,gap);
  // Medios: los maneja la infraestructura, sin depender del agente.
  if(media)chat.offTopic=null;
  if(media?.type==='location'){const r=domain.onLocation(ctx,media);if(r.handoff)setHuman(chat,'bot');reply([r.say,r.needStaffQuote?'':domain.nextPrompt(ctx)].filter(Boolean).join('\n'));if(chat.pending)chat.pending.announced=true;await send();return finish();}
  if(media?.type==='image'){const r=domain.onProof(ctx,media);reply([r.say,chat.draft?domain.nextPrompt(ctx):''].filter(Boolean).join('\n'));if(chat.pending)chat.pending.announced=true;await send();return finish();}
  if(media?.type==='audio'){reply('Por el momento no reconozco audios. Por favor escríbeme tu mensaje.'+(chat.draft?'\n'+domain.nextPrompt(ctx):''));await send();return finish();}

  // Saludo solo: se responde con una bienvenida cálida sin gastar una llamada al modelo.
  {const g=domain.greetingReply?.(ctx);if(g){chat.offTopic=null;chat.fallbackStreak=0;reply(g);await send();return finish();}}
  const results=[],said=[],saved=[],tried=new Set();let fbDid=false,deferredInfo=[],usedInfo=false,deferred=false,silentHuman=false,agentText=null,claimDropped=false,progressed=false,failed=null,wantsHuman=false,terminal=false,muted=false,changedKeys=[],userSays=[],appendPrompt=false,view=null;
  const turnStart=Date.now();
  // Un "sí" claro a una propuesta que el cliente ya vio se acepta sin depender del modelo (evita que lo confunda con un cambio o afirme que ya quedó registrado).
  const det=(chat.pending&&chat.pending.announced&&chat.pending.turn!==ctx.turn&&domain.isPureYes?.(text))?{tool:'answer_proposal',args:{decision:'accept'}}:null;let detDone=false,quick=false;const pendingAtStart=!!chat.pending;
  const nq=domain.norm?domain.norm(text):String(text).toLowerCase();
  const questionish=/[?¿]/.test(text)||/\b(cuanto|cuantos|cual|cuales|donde|cuando|quien|hora|horario|horarios|abren|cierran|abierto|abiertos|precio|precios|valor|costo|cuesta|vale|cobran|menu|carta|direccion|ubicacion|ubicados|demora|tarda|tiempo|promocion|promociones|servicio|atienden|pagos|aceptan|informacion)\b/.test(nq);
  for(let step=0;step<cfg.maxSteps;step++){
   if(step>0&&Date.now()-turnStart>cfg.turnBudgetMs){failed=new Error('turn_budget');emit({type:'agent_error',error:'turn_budget: el turno ya tardó demasiado',ms:Date.now()-turnStart});break;}
   view={message:{text:String(text),media:null,...(cfg.exposeMeta&&meta?{meta}:{})},history:chat.history.slice(-13,-1),state:domain.view(ctx),tools:Object.fromEntries(Object.entries(domain.tools).map(([k,t])=>[k,{description:t.description,schema:t.schema}]).concat([['reply',{description:'Responde con texto breve y amable (sin preguntar datos: eso lo pregunta el sistema).',schema:{type:'object',required:['text'],additionalProperties:false,properties:{text:{type:'string',maxLength:600}}}}]])),results};
   let action;const t0=Date.now();
   if(step===0&&det){action=det;detDone=true;emit({type:'agent_action',tool:action.tool,args:action.args,ms:0,deterministic:true});}
   else try{action=await callAgent(view);emit({type:'agent_action',tool:action.tool,args:action.args,ms:Date.now()-t0});}catch(e){failed=e;emit({type:'agent_error',error:String(e.message||e),ms:Date.now()-t0});break;}
   if(action.tool==='reply'){
    agentText=sanitizeText(action.args.text,view,ctx.message);progressed=true;
    if(agentText&&(chat.draft||chat.pending||chat.payChange))agentText=agentText.split(/(?<=[.!?])\s+/).filter(x=>!/[?¿]/.test(x)).join(' ').trim()||null;   // las preguntas del pedido las hace el sistema
    if(agentText&&!ctx.finalized&&/(?:pedido|orden)[^.!?]{0,40}\b(?:registrad|confirmad|recibid)|ha sido (?:registrad|confirmad)|ya recib[ií] tu (?:confirmaci|pago|comprobante)/i.test(agentText)){emit({type:'tool_result',tool:'reply',ok:false,error:'texto que afirma un registro que no ocurrió: descartado'});agentText=null;}
    // El modelo no puede afirmar ubicación, horarios o promociones que no salieron de business_info/catalog_info.
    if(agentText&&CLAIM.test(agentText)&&!results.some(r=>r.ok!==false&&['business_info','catalog_info'].includes(r.tool))){emit({type:'tool_result',tool:'reply',ok:false,error:'texto con datos del negocio no verificados: descartado'});agentText=null;claimDropped=true;}
    break;
   }
   const tool=domain.tools[action.tool];
   if(!tool){emit({type:'tool_result',tool:action.tool,ok:false,error:'Herramienta no disponible'});results.push({tool:action.tool,ok:false,error:'Herramienta no disponible: '+Object.keys(domain.tools).join(', ')});stats.rejections++;continue;}
   const removed=[];action.args=trimArgs(tool.schema,action.args,'args',removed);
   if(removed.length)emit({type:'args_trimmed',tool:action.tool,removed});
   const bad=validate(tool.schema,action.args);
   if(bad){emit({type:'tool_result',tool:action.tool,ok:false,error:bad});results.push({tool:action.tool,ok:false,error:bad});rejections.push({chat:chatId,tool:action.tool,error:bad});stats.rejections++;continue;}
   const key=action.tool+JSON.stringify(action.args);
   if(tried.has(key)){emit({type:'tool_result',tool:action.tool,ok:false,error:'acción repetida: se cierra el turno sin más llamadas'});break;}
   tried.add(key);
   let r;try{r=await tool.run(ctx,action.args);}catch(e){r={ok:false,error:'Error interno: '+e.message};}
   results.push({tool:action.tool,...r});
   emit({type:'tool_result',tool:action.tool,ok:r.ok!==false,error:r.error||null,saved:r.saved||null,say:r.say?String(r.say).slice(0,160):null});
   if(r.ok===false){if(r.userSay)userSays.push({key:r.key,text:r.userSay});rejections.push({chat:chatId,tool:action.tool,error:r.error});stats.rejections++;continue;}
   const hadProgress=progressed;progressed=true;
   if(r.saved)saved.push(...r.saved);
   if(r.changed)changedKeys.push(...r.changed);
   if(hadProgress&&Array.isArray(r.saved)&&!r.saved.length&&!r.say){break;}   // ya se guardó todo; repetir no aporta
   if(r.say)said.push(r.say);
   if(r.handoff)wantsHuman=true;
   if(r.silent)silentHuman=true;
   if(r.mute)muted=true;
   if(r.appendPrompt)appendPrompt=true;
   if(r.deferrable)usedInfo=true;
   if(detDone&&step===0&&!r.terminal)break;
   // Mensaje de solo datos (sin preguntas ni propuesta pendiente): ya se guardó todo, no hace falta otra llamada al modelo solo para saludar.
   if(action.tool==='save_info'&&!pendingAtStart&&!questionish&&!r.terminal&&!deferred){quick=true;break;}
   if(r.terminal){
    // Una consulta no debe hacer perder datos que venían en el mismo mensaje: se da un paso más para que el agente los guarde.
    if(r.deferrable&&!saved.length&&!deferred&&step<cfg.maxSteps-1&&(chat.draft||String(text).trim().split(/\s+/).length>=6)){
     deferred=true;deferredInfo.push({idx:said.length-1,tool:action.tool,args:action.args});results[results.length-1].next='La respuesta a la consulta ya se envió al cliente. Si el mensaje también traía datos del pedido (producto, entrega, pago, nombre, teléfono o dirección), guárdalos ahora con save_info. Si no, termina con reply.';continue;
    }
    terminal=true;break;
   }
  }
  if(!failed&&!progressed&&!said.length&&agentText===null){failed=new Error('no_progress');emit({type:'agent_error',error:'no_progress: todas las acciones del agente fueron rechazadas',ms:0});}
  // El agente no respondió: se usa el respaldo local y la conversación sigue.
  let usedFallback=false;
  if(failed&&!progressed&&!said.length){
   usedFallback=true;stats.fallbackTurns++;
   const f=domain.localFallback(ctx);fbDid=(f.saved||[]).length>0||!!f.say;emit({type:'fallback',saved:f.saved||[]});if(f.saved?.length)saved.push(...f.saved.filter(k=>!['accept','reject','menu','greeting','cancel','modify','info'].includes(k)));if(f.say)said.push(f.say);if(f.mute)muted=true;if(f.changed)changedKeys.push(...f.changed);if(f.handoff)wantsHuman=true;if(f.silent)silentHuman=true;
   // Solo cuenta como "sin avance" el turno de respaldo que no logró guardar nada.
   chat.fallbackStreak=f.saved?.length?0:(chat.fallbackStreak||0)+1;
  }else if(progressed)chat.fallbackStreak=0;
  if(failed&&usedInfo&&!saved.length&&!usedFallback&&domain.localFallback){ctx.saveOnly=true;try{const f=domain.localFallback(ctx);if(f.saved?.length){saved.push(...f.saved.filter(k=>!['accept','reject','menu','greeting','cancel','modify','info'].includes(k)));if(f.changed)changedKeys.push(...f.changed);emit({type:'fallback',saved:f.saved,saveOnly:true});}}catch{}ctx.saveOnly=false;}
  // Si después de la consulta se guardó algo, la respuesta se recalcula con el estado actualizado (p. ej. ya eligió domicilio).
  if(saved.length)for(const di of deferredInfo){try{const r2=await domain.tools[di.tool].run(ctx,di.args);if(r2&&r2.ok&&r2.say&&said[di.idx]!==undefined)said[di.idx]=r2.say;}catch{}}
  if(usedInfo&&!saved.length&&domain.safetyNet)saved.push(...domain.safetyNet(ctx));
  domain.afterTurn?.(ctx,saved.filter(k=>!['accept','reject','menu','greeting','cancel','modify','info'].includes(k)));
  // Charla ajena al negocio ya avisada: no se responde, pero el pedido y el historial siguen intactos.
  if(!ctx.offTopicHit&&chat.offTopic)chat.offTopic=null;
  if(muted&&!wantsHuman){emit({type:'muted',reason:'off_topic'});return finish();}
  for(const u of userSays)if(!saved.includes(u.key)&&!said.includes(u.text))said.push(u.text);
  const cp=domain.collectPolicy?.(ctx,{saved,said,usedInfo,changed:changedKeys});
  // Cortafuegos contra bucles: si dos turnos seguidos no avanzan nada, se pregunta si seguir o cancelar (nunca se queda mudo ni repite lo mismo).
  if(chat.draft&&!chat.pending&&!saved.length&&!terminal&&!wantsHuman)chat.stall=(chat.stall||0)+1;else chat.stall=0;
  let stuck=false;
  if(chat.stall>=2&&chat.draft&&!chat.pending){chat.stall=0;chat.pending={kind:'stuck',text:'¿Seguimos con tu pedido? Responde sí para continuar o no para cancelarlo.',at:now(),announced:true,turn:ctx.turn};stuck=true;}
  if(cp?.mode==='silent'&&!wantsHuman&&!terminal&&!stuck){emit({type:'muted',reason:'collecting'});return finish();}
  if(finalizedNow(ctx)&&!said.length)said.push('Pedido #'+ctx.finalized+' registrado.');
  const parts=[];
  if(stuck){parts.push(chat.pending.text);reply(parts.join('\n'));await send();return finish();}
  if(said.length)parts.push(said.join('\n'));
  else{
   const askedByModel=chat.draft&&/\b(me falt\w*|falt\w*|necesito|comp[aá]rteme|env[ií]ame|dame|dime|cu[eé]ntame|indícame|indicame)\b/i.test(agentText||'');   // el sistema ya pregunta lo que falta: no se repite con las palabras del modelo
   const draftOpen=!!(chat.draft&&domain.incomplete?.(chat.draft));   // si la solicitud está incompleta, el sistema ya pregunta lo que falta: el texto libre del modelo no se suma
   const lead=((chat.pending&&!chat.pending.announced)||cp?.mode==='ack'||quick)?'':(((askedByModel||draftOpen)?'':agentText)||ackText(saved,chat.draft));
   if(lead)parts.push(lead);
  }
  if(cp?.mode==='ack')parts.push(cp.text);
  if(claimDropped&&!said.length)parts.push('No tengo esa información publicada; un encargado puede confirmarla.');
  if(!parts.length&&!chat.draft&&!chat.pending&&!chat.payChange)parts.push((domain.welcome?domain.welcome(ctx):'¡Hola! '+(domain.invitation?domain.invitation(ctx):'Cuéntame qué deseas pedir.')));
  else if(!chat.draft&&!chat.pending&&!chat.payChange&&!terminal&&!saved.length&&!said.length&&!(domain.isClosing&&domain.isClosing(ctx)))parts.push(domain.invitation?domain.invitation(ctx):'Cuéntame qué deseas pedir.');
  {
   const p=chat.pending;
   if(p&&!p.announced){if(!parts.join('\n').includes(p.text))parts.push(p.text);p.announced=true;}
   else if(cp?.mode==='ack'&&cp.prompt)parts.push(cp.prompt);
   else if(cp?.mode==='note')parts.push(cp.text);
   else if(cp?.mode==='plain'){}
   else if(!terminal||appendPrompt){
    if(p)parts.push(p.short||(p.kind==='review'?'¿La información es correcta? Responde sí o dime qué cambiar.':p.text));
    else if(chat.draft||chat.payChange){const np=domain.nextPrompt(ctx);if(np)parts.push(np);}
   }
  }
  if(usedFallback&&!said.length&&!saved.length&&!fbDid&&chat.draft)parts.unshift('No logré procesar ese mensaje del todo, pero lo que ya me diste está guardado.');
  if(wantsHuman||(chat.fallbackStreak>=cfg.escalateAfter)){setHuman(chat,silentHuman?'staff':'bot');chat.fallbackStreak=0;if(!wantsHuman)parts.push('Voy a pasar tu conversación a un encargado para ayudarte mejor.');}
  let txt=parts.join('\n').trim()||'¿Me cuentas de nuevo qué necesitas?';
  if(txt===chat.botLast&&!saved.length&&(chat.draft||chat.pending||chat.payChange))txt='Sigo esperando tu respuesta. '+txt;
  reply(txt,{fallback:usedFallback});await send();return finish();
 }
 const finalizedNow=ctx=>!!ctx.finalized;
 function handle(msg){
  const chatId=msg.chatId,prev=queues.get(chatId)||Promise.resolve();
  const run=prev.catch(()=>{}).then(()=>process(chatId,msg));
  const tail=run.catch(()=>{});queues.set(chatId,tail);tail.then(()=>{if(queues.get(chatId)===tail)queues.delete(chatId);});
  return run;
 }
 // Recordatorio único: si el cliente dejó una solicitud a medias y no escribe en 5 minutos, se le recuerda una vez (los datos se conservan; no se vuelve a escribir).
 function enqueue(chatId,fn){const prev=queues.get(chatId)||Promise.resolve();const run=prev.catch(()=>{}).then(fn);const tail=run.catch(()=>{});queues.set(chatId,tail);tail.then(()=>{if(queues.get(chatId)===tail)queues.delete(chatId);});return run;}
 async function sweep(deliver){
  const sentTo=[];
  for(const c of Object.values(store.data().chats)){
   const id=c.id;
   await enqueue(id,async()=>{
    const chat=store.chat(id),d=chat.draft;
    if(!d||chat.mode==='human'||chat.pending||d.reminded||!chat.lastAt||now()-chat.lastAt<cfg.remindAfterMs)return;
    const text=domain.reminderText?.({chat,store,message:{text:''}});if(!text)return;
    d.reminded=true;d.remindedAt=now();
    await (deliver||notify)(id,text);sentTo.push(id);
   });
  }
  return sentTo;
 }
 // Avisos que el negocio le envía al cliente por iniciativa propia (cambios de estado, pago verificado...).
 async function notify(chatId,text){
  const chat=store.chat(chatId);chat.history.push({role:'assistant',text});chat.history=chat.history.slice(-24);
  try{cfg.onEvent?.({chatId,at:now(),type:'notice',text:String(text).slice(0,1500)});}catch{}
  await transport.send(chatId,text);store.save();return true;
 }
 return {handle,notify,sweep,store,stats,rejections,breakerState:()=>({fails:breaker.fails,open:now()<breaker.openUntil}),
  inspect:chatId=>{const chat=store.chat(chatId),ctx={chat,store,message:{text:''}},d=chat.draft;return {mode:chat.mode,stage:d?d.stage:'none',missing:d?domain.missing(d):[],pending:chat.pending?{kind:chat.pending.kind,text:chat.pending.text}:null,payChange:chat.payChange||null,draft:d?structuredClone(d):null,orders:Object.values(store.orders()).filter(o=>o.chat===chatId),prompt:domain.nextPrompt(ctx),lastBot:chat.botLast};},
  staffTakeover:chatId=>{const c=store.chat(chatId);c.mode='human';c.humanBy='staff';c.humanAt=now();store.save();},
  staffRelease:chatId=>{const c=store.chat(chatId);c.mode='bot';delete c.humanBy;store.save();}};
}
module.exports={createRuntime};
