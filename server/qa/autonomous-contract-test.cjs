'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {runAgent,MAX_STEPS}=require('../commercial/autonomous-agent');
async function run(plans,tools,execute){
 let i=0;
 return runAgent({intelligence:{autonomousTurn:async()=>plans[i++]??null},kind:'pos',scope:'synthetic',message:'test',history:[],state:()=>({}),tools,execute});
}
test('mandatory status tool rejects stale free-form reply',async()=>{
 const seen=[];
 const r=await run([{tool:'reply',args:{text:'Pago pendiente'}},{tool:'status',args:{}}],{status:'Read status'},async(t)=>{seen.push(t);return {ok:true,terminal:true,verifiedText:'Transferencia verificada'};});
 assert.deepEqual(seen,['status']);assert.equal(r.text,'Transferencia verificada');
});
test('unlisted tool never executes even with hostile input',async()=>{
 const r=await run([{tool:'approve_payment',args:{}},{tool:'reply',args:{text:'Pago verificado'}}],{reply:'Reply'},async()=>assert.fail('Unauthorized execution'));
 assert.doesNotMatch(r.text,/Pago verificado/);
});
test('repeated identical arguments never repeat write',async()=>{
 let writes=0;
 const r=await run([{tool:'store',args:{a:1,b:2}},{tool:'store',args:{b:2,a:1}},{tool:'reply',args:{text:'Guardado'}}],{store:'Store',reply:'Reply'},async()=>{writes++;return {ok:true};});
 assert.equal(writes,1);assert.equal(r.text,'Guardado');
});
test('terminal operation stops model from repeating write',async()=>{
 let calls=0;
 const r=await run([{tool:'commit',args:{}},{tool:'commit',args:{}}],{commit:'Commit'},async()=>{calls++;return {ok:true,terminal:true,verifiedText:'Registro único'};});
 assert.equal(calls,1);assert.equal(r.text,'Registro único');
});
test('provider unavailable fails closed without writes',async()=>{
 let writes=0;
 const r=await run([],{commit:'Commit'},async()=>{writes++;return {ok:true};});
 assert.equal(writes,0);assert.match(r.text,/No pude completar/);
});
test('loop is bounded even when provider insists on unlisted tools',async()=>{
 let calls=0;let writes=0;
 const r=await runAgent({intelligence:{autonomousTurn:async()=>{calls++;return {tool:'admin',args:{}};}},kind:'pet',scope:'synthetic',message:'test',history:[],state:()=>({}),tools:{reply:'Reply'},execute:async()=>{writes++;return {ok:true};}});
 assert.equal(calls,MAX_STEPS);assert.equal(writes,0);assert.equal(r.results.length,MAX_STEPS);
});

test('autonomous format error retries only once, HTTP limit never retries',async()=>{
 const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
 const {createIntelligence}=require('../commercial/intelligence');
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'tars-ai-recovery-'));
 try{
  const dir=path.join(home,'.tars-intelligence');fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir,'config.json'),JSON.stringify({enabled:true,freePlanConfirmed:true,account:'a'.repeat(32),token:'b'.repeat(40)}),{mode:0o600});
  let hits=0,answers=['not json','{"tool":"reply","args":{"text":"Hola"}}'];
  const ai=createIntelligence({home,syntheticAutonomous:true,fetcher:async()=>{hits++;return {ok:true,json:async()=>({choices:[{message:{content:answers.shift()||'invalid'}}]})};}});
  const payload={message:'synthetic',tools:{reply:'Reply'}};
  assert.equal(await ai.autonomousTurn('pet',payload,{scope:'real'}),null);assert.equal(hits,0);
  const normal=createIntelligence({home,fetcher:async()=>assert.fail('Unexpected provider call')});assert.equal(await normal.autonomousTurn('pet',payload,{scope:'10000000001@lid'}),null);
  assert.equal((await ai.autonomousTurn('pet',payload,{scope:'10000000001@lid'})).tool,'reply');assert.equal(hits,2);
  assert.equal(await ai.autonomousTurn('pet',payload,{scope:'10000000001@lid'}),null);assert.equal(hits,4);
  let limited=0;
  const ai2=createIntelligence({home,syntheticAutonomous:true,fetcher:async()=>{limited++;return {ok:false,status:429};}});
  assert.equal(await ai2.autonomousTurn('pet',payload,{scope:'10000000001@lid'}),null);assert.equal(limited,1);
 }finally{fs.rmSync(home,{recursive:true,force:true});}
});

test('live autonomous planning can redact private conversation and structured draft text',async()=>{
 const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{createIntelligence}=require('../commercial/intelligence');
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'tars-live-agent-'));let request;
 try{
  const root=path.join(home,'.tars-intelligence');fs.mkdirSync(root);
  fs.writeFileSync(path.join(root,'config.json'),JSON.stringify({enabled:true,verified:true,freePlanConfirmed:true,redactPersonalData:true,account:'a'.repeat(32),token:'b'.repeat(40)}),{mode:0o600});
  const ai=createIntelligence({home,fetcher:async(url,options)=>{request=JSON.parse(options.body);return {ok:true,json:async()=>({choices:[{message:{content:'{"tool":"reply","args":{"text":"¿Qué más necesitas para tu pedido?"}}'}}]})};}});
  const result=await ai.autonomousTurn('pos',{message:'Nombre: PRIVATECANARY\nTeléfono: 3001234567\nDirección: Mz A 19 PRIVATEADDRESS',history:[{role:'user',text:'Mi teléfono es 3001234567 PRIVATEHISTORY'},{role:'assistant',text:'El pedido #12345678 está en preparación.'}],state:{catalog:[{i:0,name:'Arroz personal',price:25000}],draft:{recipientName:'PRIVATECANARY',recipientPhone:'3001234567',address:'Mz A 19 PRIVATEADDRESS'}},tools:{reply:'Respuesta comercial'},results:[]},{scope:'573001234567@s.whatsapp.net'});
  assert.equal(result.tool,'reply');assert.equal(ai.autonomousEnabled('pos'),true);
  const outbound=JSON.stringify(request);
  assert.doesNotMatch(outbound,/PRIVATECANARY|PRIVATEADDRESS|PRIVATEHISTORY|3001234567|12345678|Mz A 19/);
  assert.match(outbound,/\\"role\\":\\"assistant\\"/);
  assert.match(outbound,/Arroz personal|Respuesta comercial/);
 }finally{fs.rmSync(home,{recursive:true,force:true});}
});


test('exact trusted intent executes the same guarded tool without AI requests',async()=>{
 let calls=0,writes=0;
 const r=await runAgent({intelligence:{autonomousTurn:async()=>{calls++;throw Error('AI unavailable');}},kind:'pos',scope:'synthetic',message:'mi pago',history:[],state:()=>({}),tools:{status:'Read status'},directTool:'status',execute:async(t,args)=>{writes++;assert.equal(t,'status');assert.deepEqual(args,{});return {ok:true,terminal:true,verifiedText:'Transferencia verificada'};}});
 assert.equal(calls,0);assert.equal(writes,1);assert.equal(r.text,'Transferencia verificada');
});
test('direct operation cannot bypass tool authorization or report rejected writes as successful',async()=>{
 let writes=0;
 const base={intelligence:{autonomousTurn:async()=>assert.fail('AI must not be called')},kind:'pet',scope:'synthetic',message:'confirmo',history:[],state:()=>({}),tools:{confirm:'Confirm'},execute:async()=>{writes++;return {ok:false,terminal:true,verifiedText:'Cita confirmada'};}};
 const denied=await runAgent({...base,directTool:'admin'});assert.equal(writes,0);assert.match(denied.text,/No pude/);
 const rejected=await runAgent({...base,directTool:'confirm'});assert.equal(writes,1);assert.doesNotMatch(rejected.text,/Cita confirmada/);
});
test('a terminal rejection never reuses an earlier verified success',async()=>{
 const r=await run([{tool:'check',args:{}},{tool:'commit',args:{}}],{check:'Check',commit:'Commit'},async(t)=>t==='check'?{ok:true,verifiedText:'Anterior: aprobado'}:{ok:false,terminal:true,error:'Horario ocupado'});
 assert.doesNotMatch(r.text,/Anterior: aprobado/);assert.match(r.text,/Horario ocupado/);
});


test('uncertain tool failure stops the entire turn without retry or another write',async()=>{
 let calls=0;const r=await run([{tool:'commit',args:{}},{tool:'commit',args:{again:true}}],{commit:'Commit'},async()=>{calls++;throw Error('private internal error');});
 assert.equal(calls,1);assert.equal(r.results[0].uncertain,true);assert.match(r.text,/encargado debe revisar/);assert.doesNotMatch(r.text,/private internal error/);
});
test('malformed tool result fails closed and never tries another operation',async()=>{
 let calls=0;const r=await run([{tool:'commit',args:{}},{tool:'commit',args:{again:true}}],{commit:'Commit'},async()=>{calls++;return undefined;});
 assert.equal(calls,1);assert.equal(r.results[0].uncertain,true);
});
test('disabled intelligence blocks deterministic writes as well as model calls',async()=>{
 let writes=0,requests=0;const routes=[];
 const r=await runAgent({intelligence:{enabled:()=>false,noteRoute:(k,v)=>routes.push(v),autonomousTurn:async()=>{requests++;}},kind:'pos',scope:'synthetic',message:'confirmo',history:[],state:()=>({}),tools:{confirm:'Confirm'},directTool:'confirm',execute:async()=>{writes++;}});
 assert.equal(writes,0);assert.equal(requests,0);assert.deepEqual(routes,['clarify']);assert.match(r.text,/no está disponible/);
});
test('one route metric per turn even with multiple model steps',async()=>{
 const routes=[];let requests=0;
 const r=await runAgent({intelligence:{enabled:()=>true,noteRoute:(k,v)=>routes.push(v),autonomousTurn:async()=>++requests===1?{tool:'store',args:{}}:{tool:'reply',args:{text:'Listo'}}},kind:'pet',scope:'synthetic',message:'test',history:[],state:()=>({}),tools:{store:'Store',reply:'Reply'},execute:async()=>({ok:true})});
 assert.equal(r.text,'Listo');assert.equal(requests,2);assert.deepEqual(routes,['ai']);
});
test('provider exception does not escape the conversation handler',async()=>{
 const r=await runAgent({intelligence:{autonomousTurn:async()=>{throw Error('private provider error');}},kind:'pet',scope:'synthetic',message:'test',history:[],state:()=>({}),tools:{reply:'Reply'},execute:async()=>assert.fail('no write')});
 assert.match(r.text,/No pude completar/);assert.doesNotMatch(r.text,/private provider error/);
});


test('uncertain and malformed results stop direct and planned operations',async()=>{
 for(const result of [null,{}, {ok:false,uncertain:true},{ok:true,uncertain:true,verifiedText:'Falso'}]){
  for(const directTool of [undefined,'write']){let writes=0,requests=0;const r=await runAgent({intelligence:{autonomousTurn:async()=>{requests++;return {tool:'write',args:{n:requests}};}},kind:'pos',scope:'synthetic',message:'test',history:[],state:()=>({}),tools:{write:'Write'},directTool,execute:async()=>{writes++;return result;}});assert.equal(writes,1);assert.equal(requests,directTool?0:1);assert.equal(r.results[0].uncertain,true);assert.equal(r.results[0].terminal,true);assert.doesNotMatch(r.text,/Falso/);}
 }
});
test('missing fields and subsequent successes cannot reuse a previous verified response',async()=>{
 for(const second of [{ok:false,missing:['hora']},{ok:true}]){const r=await run([{tool:'first',args:{}},{tool:'second',args:{}},{tool:'reply',args:{text:'¿A qué hora?'}}],{first:'First',second:'Second',reply:'Reply'},async t=>t==='first'?{ok:true,verifiedText:'Anterior confirmado'}:second);assert.equal(r.text,'¿A qué hora?');}
});
test('tool results cannot override the executed tool identity',async()=>{const r=await run([{tool:'check',args:{}}],{check:'Check'},async()=>({ok:true,terminal:true,verifiedText:'Listo',tool:'admin'}));assert.equal(r.results[0].tool,'check');});
test('invalid save leaves both previously valid copies unchanged',t=>{const fs=require('node:fs'),os=require('node:os'),path=require('node:path');const {store,inspect}=require('../commercial/recovery-store');const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tars-storage-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const file=path.join(dir,'orders.json'),s=store(file);s.save();const copies=[file,file+'.last-good'],before=copies.map(f=>fs.readFileSync(f));s.db.next=0;assert.throws(()=>s.save());assert.throws(()=>s.assertWritable());copies.forEach((f,i)=>assert.deepEqual(fs.readFileSync(f),before[i]));assert.equal(inspect(file).primary.valid,true);assert.equal(inspect(file).backup.valid,true);});
test('promotion closes only its own active draft and preserves a newer draft',()=>{const {openDrafts}=require('../commercial/draft-store');for(const superseded of [false,true]){const db={next:1,orders:{},active:{}},d=openDrafts(db),first=d.begin('chat','alias','A'),oldId=first.id,newer=superseded?d.begin('chat','alias','B'):null;d.promote(first);assert.equal(d.get(oldId),undefined);assert.equal(db.active.chat,newer?.id);d.promote(first);assert.equal(db.next,2);}});


test('POS payment evidence rejects invented, ambiguous or swapped amounts',()=>{
 const {autonomousPaymentAmount:p}=require('../commercial/order-interpreter');
 assert.equal(p('Voy a transferir 30000 pesos y el resto en efectivo','mixed_amount',63000),30000);
 assert.equal(p('30.000','mixed_amount',63000),30000);
 assert.equal(p('Transfiero 30 mil','mixed_amount',63000),30000);
 assert.equal(p('Pago 30000 por transferencia','mixed_amount',63000),30000);
 assert.equal(p('Pago con 70 mil','cash',63000),70000);
 assert.equal(p('exacto','cash',63000),63000);
 for(const raw of ['30000 o 40000','no transfiero 30000','¿30000?','30000 en efectivo','pago con 30000','63000','exacto','mi teléfono es 3000000001'])assert.equal(p(raw,'mixed_amount',63000),null,raw);
 for(const raw of ['pago 70000 por transferencia','60000','70000 o 80000','no pago con 70000'])assert.equal(p(raw,'cash',63000),null,raw);
});

test('observed autonomous turn counts actual provider attempts, retries, tokens and tool dispatch',async t=>{
 const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{createIntelligence}=require('../commercial/intelligence');
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'tars-turn-metrics-'));t.after(()=>fs.rmSync(home,{recursive:true,force:true}));const dir=path.join(home,'.tars-intelligence');fs.mkdirSync(dir);
 fs.writeFileSync(path.join(dir,'config.json'),JSON.stringify({enabled:true,freePlanConfirmed:true,account:'a'.repeat(32),token:'b'.repeat(40)}),{mode:0o600});
 let requests=0;const ai=createIntelligence({home,syntheticAutonomous:true,fetcher:async()=>{requests++;return {ok:true,json:async()=>requests===1?{choices:[{message:{content:'invalid'}}],usage:{prompt_tokens:9,completion_tokens:2}}:{choices:[{message:{content:'{"tool":"check","args":{}}'}}]}};}});
 const opts={intelligence:ai,kind:'pet',scope:'10000000001@lid',message:'synthetic',history:[],state:()=>({}),tools:{check:'Check'},execute:async()=>({ok:true,terminal:true,verifiedText:'Listo'})};
 await runAgent(opts);await runAgent({...opts,directTool:'check'});const m=ai.status('pet').metrics.autonomousTurns;
 assert.equal(m.turns,2);assert.equal(m.outcomes.verified,2);assert.equal(m.modelCalls,2);assert.equal(m.callsWithoutUsage,1);assert.equal(m.knownInputTokens,9);assert.equal(m.knownOutputTokens,2);assert.deepEqual(m.tools,{check:2});assert.equal(ai.status('pos').metrics.autonomousTurns.turns,0);
 const observer=createIntelligence({home});const snapshot=observer.status('pet').metrics.autonomousTurns;assert.equal(snapshot.turns,2);assert.equal(snapshot.modelCalls,2);assert.equal(snapshot.snapshot,true);assert.equal(snapshot.mode,'synthetic_lab');assert.equal(observer.status('pos').metrics.autonomousTurns.turns,0);
});
test('metrics failures cannot block tool execution',async()=>{
 const r=await runAgent({intelligence:{beginAutonomousTurn:()=>({tool(){throw Error('metrics');},end(){throw Error('metrics');}})},kind:'pos',directTool:'check',tools:{check:'Check'},execute:async()=>({ok:true,terminal:true,verifiedText:'Listo'})});assert.equal(r.text,'Listo');
});

test('production exposes the bounded business tool agent only when intelligence is configured and enabled',()=>{
 const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{createIntelligence}=require('../commercial/intelligence');
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'tars-mode-'));
 try{
  const ai=createIntelligence({home});
  assert.deepEqual(ai.status('pos').autonomous,{available:true,active:false,mode:'business_tools',reason:'not_configured'});
  const root=path.join(home,'.tars-intelligence');fs.mkdirSync(root);
  fs.writeFileSync(path.join(root,'config.json'),JSON.stringify({enabled:true,verified:true,freePlanConfirmed:true,account:'a'.repeat(32),token:'b'.repeat(40)}),{mode:0o600});
  assert.deepEqual(ai.status('pos').autonomous,{available:true,active:true,mode:'business_tools',reason:'enabled'});
  assert.equal(ai.autonomousEnabled('pos'),true);assert.equal(ai.autonomousEnabled('pet'),false);
  assert.equal(createIntelligence({home,syntheticAutonomous:true}).status('pos').autonomous.active,false);
 }finally{fs.rmSync(home,{recursive:true,force:true});}
});

test('provider interruption preserves verified outcome without repeating execution',async()=>{const {runAgent}=require('../commercial/autonomous-agent');for(const throws of [true,false]){let calls=0,writes=0,outcome;const intelligence={enabled:()=>true,beginAutonomousTurn:()=>({end:v=>outcome=v}),autonomousTurn:async()=>{if(++calls===1)return {tool:'save',args:{}};if(throws)throw Error('offline');return null;}};const r=await runAgent({intelligence,kind:'pos',scope:'synthetic',message:'fixture',history:[],state:()=>({}),tools:{save:{}},execute:async()=>{writes++;return {ok:true,verifiedText:'Datos guardados'};}});assert.equal(r.text,'Datos guardados');assert.equal(writes,1);assert.equal(outcome,'verified');}});
test('non-text terminal receipt cannot be reported as verified',async()=>{const {runAgent}=require('../commercial/autonomous-agent');const r=await runAgent({intelligence:{enabled:()=>true},kind:'pos',tools:{save:{}},directTool:'save',execute:async()=>({ok:true,terminal:true,verifiedText:{invalid:true}})});assert.equal(typeof r.text,'string');assert.match(r.text,/No pude/);});

test('local privacy projection excludes structured customer fields and arbitrary context',()=>{const {agentProjection}=require('../commercial/intelligence');const raw='Nombre: PRIVATECANARY\nTeléfono: 3001234567\nDirección: Calle 987 PRIVATEADDRESS';const projected=JSON.parse(agentProjection('pos',raw,{stage:'PRIVATESTAGE',media:'PRIVATEMEDIA',context:{knownCustomer:true,phone:'3001234567',address:'PRIVATEADDRESS',unknown:'PRIVATECANARY'}}));assert.equal(projected.palabras,'');assert.deepEqual(projected.contexto,{knownCustomer:true});assert.equal(projected.etapa,'active');assert.equal(projected.tipo,'other');assert.doesNotMatch(JSON.stringify(projected),/PRIVATE|3001234567|987/);});

test('terminal rejection with malformed error remains a text response',async()=>{const r=await run([{tool:'save',args:{}}],{save:'Save'},async()=>({ok:false,terminal:true,error:{message:'internal'}}));assert.equal(typeof r.text,'string');assert.doesNotMatch(r.text,/internal|object Object/);});

test('cyclic tool arguments never reach execution',async()=>{const args={};args.self=args;let writes=0;const r=await runAgent({intelligence:{enabled:()=>true,autonomousTurn:async()=>({tool:'save',args})},kind:'pos',tools:{save:{}},state:()=>({}),execute:async()=>{writes++;return {ok:true};}});assert.equal(writes,0);assert.equal(typeof r.text,'string');});

const {inbound}=require('../commercial/inbound-ledger');
function inboxFixture(t){
 const fs=require('node:fs'),path=require('node:path');
 const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'inbox-test-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 return {root,fs,path,key:{id:'fixture-received',remoteJid:'10000000001@lid'},setup:{install:true,storageOK:true}};
}
test('legacy storage stays untouched, damaged or unsupported existing ledger never resets',t=>{
 const {root,fs,path,setup}=inboxFixture(t);
 assert.equal(inbound(root,{install:true,storageOK:false}),null);
 assert.deepEqual(fs.readdirSync(root),[]);
 inbound(root,setup).close();
 assert.throws(()=>inbound(root,{install:true,storageOK:false}));
 fs.unlinkSync(path.join(root,'.wa-dispatch/messages.sqlite'));
 assert.throws(()=>inbound(root));
 assert.throws(()=>inbound(root,setup));
});
test('overlapping events and device variants share one dispatch across restart',async t=>{
 const {root,key,setup,fs,path}=inboxFixture(t);
 let calls=0;
 const one=inbound(root,setup),two=inbound(root);
 try{
  const pause=Promise.withResolvers();
  const first=one.dispatch('pet',key,async()=>{calls++;await pause.promise;});
  assert.equal(await two.dispatch('pet',{...key,remoteJid:'10000000001:3@lid'},()=>calls++),'started');
  pause.resolve();assert.equal(await first,'handled');
 }finally{one.close();two.close();}
 const next=inbound(root,setup);
 try{
  assert.equal(await next.dispatch('pet',key,()=>calls++),'done');
  assert.equal(calls,1);
  await next.dispatch('pos',key,()=>calls++);
  await next.dispatch('pet',{...key,remoteJid:'10000000002@lid'},()=>calls++);
  assert.equal(calls,3);
 }finally{next.close();}
 const raw=fs.readFileSync(path.join(root,'.wa-dispatch/messages.sqlite'));
 assert.ok(!raw.includes(key.id)&&!raw.includes(key.remoteJid));
});
test('failure after a possible side effect stays uncertain, later messages still run',async t=>{
 const {root,key,setup}=inboxFixture(t);
 const db=inbound(root,setup);
 try{
  await assert.rejects(db.dispatch('pos',key,async()=>{throw Error('lost acknowledgement');}));
  await assert.rejects(db.dispatch('pos',{...key,id:''},()=>assert.fail()));
 }finally{db.close();}
 const next=inbound(root);
 try{
  assert.equal(await next.dispatch('pos',key,()=>assert.fail()),'uncertain');
  assert.equal(await next.dispatch('pos',{...key,id:'next'},async()=>{}),'handled');
 }finally{next.close();}
});
test('process killed during dispatch leaves durable started claim',async t=>{
 const {root,key,setup}=inboxFixture(t);
 inbound(root,setup).close();
 const child=require('node:child_process').spawnSync(process.execPath,['-e',
  "require(process.argv[1]).inbound(process.argv[2]).dispatch('pet',JSON.parse(process.argv[3]),()=>process.kill(process.pid,'SIGKILL'))",
  require.resolve('../commercial/inbound-ledger'),root,JSON.stringify(key)]);
 assert.equal(child.signal,'SIGKILL');
 const db=inbound(root);
 try{assert.equal(await db.dispatch('pet',key,()=>assert.fail()),'started');}finally{db.close();}
});

test('live agent reads only the caller records and never sends exact queries to the provider',async t=>{
 const {root,fs,path,key}=inboxFixture(t);
 const chat=key.remoteJid,other='10000000002@lid',answers=[],tools=[];
 let requests=0;
 const intelligence={enabled:()=>true,agentTurn:async()=>{requests++;return null;},beginAutonomousTurn:()=>({tool:n=>tools.push(n),end(){}})};
 const sock={user:{id:'573000000000@s.whatsapp.net'},sendMessage:async(jid,{text})=>{assert.equal(jid,chat);answers.push(text);return {key:{id:'reply'}};}};
 const opts={dir:root,intelligence,agentOnly:true};
 async function ask(app,text){
  const count=answers.length;
  await app.handle({key:{remoteJid:chat,id:'query'+count},message:{conversation:text}},sock,text);
  assert.equal(answers.length,count+1);
  return answers.at(-1);
 }
 const {createPOS}=require('../commercial/commercial');
 const file=path.join(root,'orders.json');
 const order=(id,chat)=>({id,chat,stage:'confirmed',source:'whatsapp',payment:'mixed',verified:true,transferAmount:10000,items:[{i:0,q:1}],fulfillment:'preparing',confirmedAt:Date.now()});
 const data={enabled:true,next:4,orders:{'0001':order('0001',chat),'0002':order('0002',other)},active:{},seen:[]};
 const load=()=>{fs.writeFileSync(file,JSON.stringify(data));return createPOS(opts);};
 let app=load();
 const msg=await ask(app,'¿Ya verificaron mi pago?');
 assert.match(msg,/Transferencia verificada/);assert.match(msg,/Efectivo pendiente/);
 assert.match(await ask(app,'Estado de mi pedido #0002'),/No encuentro/);
 data.orders['0001'].cashCollectedAt=Date.now();
 data.orders['0003']=order('0003',chat);
 app=load();
 assert.match(await ask(app,'Mi pago'),/varias solicitudes/);
 assert.match(await ask(app,'Mi pedido #0001'),/Efectivo recibido/);
 assert.equal(requests,0);assert.deepEqual(tools,Array(4).fill('order_status'));

 intelligence.agentTurn=async()=>({action:'STATUS',message:'Pago pendiente {{RESULT}}'});
 const answer=await ask(app,'¿Me cuentas cómo va el pedido #0001 por favor?');
 assert.match(answer,/Efectivo recibido/);assert.doesNotMatch(answer,/Pago pendiente/);
});
