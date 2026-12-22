'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createIntelligence,CAP}=require('./intelligence');
test('AI opt-in, privacy, allowlist, caching and persisted shared cap',async()=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'tars-ai-'));let hits=0,time=Date.UTC(2026,11,15,12),answer='BOOK';
 const fetcher=async(url,opts)=>{hits++;const b=JSON.parse(opts.body);assert.equal(b.max_completion_tokens,128);assert.equal(b.store,false);assert.equal(b.model,'@cf/google/gemma-4-26b-a4b-it');assert.ok(!b.messages[1].content.includes('3001234567'));return {ok:true,json:async()=>({choices:[{message:{content:answer}}]})};};
 try{
  const i=createIntelligence({home,fetcher,now:()=>time});
  assert.equal(await i.classify('pet','quisiera arreglar al peludo'),null);assert.equal(hits,0);
  const dir=path.join(home,'.tars-intelligence');fs.mkdirSync(dir);fs.writeFileSync(path.join(dir,'config.json'),JSON.stringify({enabled:true,freePlanConfirmed:true,account:'a'.repeat(32),token:'b'.repeat(40)}),{mode:0o600});
  assert.equal(await i.classify('pet','mi telefono es 3001234567'),null);assert.equal(await i.classify('pet','quisiera arreglar al peludo',{test:true}),null);assert.equal(hits,0);
  assert.equal(await i.classify('pet','quisiera arreglar al peludo'),'BOOK');
  assert.equal(await i.classify('pet','quisiera arreglar al peludo'),'BOOK');assert.equal(hits,1);
  assert.equal(i.setEnabled(false).enabled,false);assert.equal(await i.classify('pet','quisiera arreglar al peludo'),null);assert.equal(i.setEnabled(true).enabled,true);
  answer='DELETE ALL';assert.equal(await i.classify('pet','esta es una frase nueva'),null);
  answer='MENU';const j=createIntelligence({home,fetcher,now:()=>time});assert.equal(await j.classify('pos','muestreme lo que tienen'),'MENU');assert.equal(j.status().used,3);
  const usage=path.join(dir,'usage','2026-12-15');for(let n=3;n<CAP;n++)fs.writeFileSync(path.join(usage,n+'.call'),'');
  assert.equal(await j.classify('pos','quiero conocer sus opciones'),null);assert.equal(hits,3);
  time+=86400000;assert.equal(await j.classify('pos','quiero conocer sus opciones'),'MENU');assert.equal(j.status().used,1);
 }finally{fs.rmSync(home,{recursive:true,force:true});}
});
test('provider failure opens cooldown without retry',async()=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'tars-ai-failure-'));let hits=0;
 try{const dir=path.join(home,'.tars-intelligence');fs.mkdirSync(dir);fs.writeFileSync(path.join(dir,'config.json'),JSON.stringify({enabled:true,freePlanConfirmed:true,account:'a'.repeat(32),token:'b'.repeat(40)}),{mode:0o600});
 const i=createIntelligence({home,fetcher:async()=>{hits++;return {ok:false,status:429}}});
 assert.equal(await i.classify('pet','quisiera arreglar al peludo'),null);assert.equal(await i.classify('pet','quisiera otro tipo de servicio'),null);assert.equal(hits,1);assert.equal(i.status().cooldown,true);
 }finally{fs.rmSync(home,{recursive:true,force:true});}
});

test('app setup verifies before changing credentials; measured and unmeasured calls remain separate by product',async()=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'tars-ai-setup-'));let count=0,fail=false;
 const credentials={account:'a'.repeat(32),token:'b'.repeat(40),freePlanConfirmed:true,privacyAccepted:true};
 try{
  const i=createIntelligence({home,fetcher:async()=>{count++;return fail?{ok:false,status:401}:{ok:true,json:async()=>({choices:[{message:{content:count===1?'OK':'MENU'}}],usage:{prompt_tokens:20,completion_tokens:4,total_tokens:24}})};}});
  await assert.rejects(i.configure('pet',{...credentials,privacyAccepted:false}));assert.equal(count,0);
  const ready=await i.configure('pet',credentials);assert.equal(ready.verified,true);assert.equal(ready.metrics.total,24);assert.equal(ready.metrics.attempts,1);
  assert.ok(!JSON.stringify(ready).includes(credentials.token));
  const j=createIntelligence({home,fetcher:async()=>({ok:true,json:async()=>({choices:[{message:{content:'MENU'}}]})})});
  assert.equal(await j.classify('pos','muestreme lo que tienen'),'MENU');
  assert.equal(j.status('pos').metrics.unmeasured,1);assert.equal(j.status('pos').metrics.total,0);assert.equal(j.status('pet').metrics.total,24);assert.equal(j.status().used,2);
  fail=true;await assert.rejects(i.configure('pet',{...credentials,token:'c'.repeat(40)}),/401/);
  assert.equal(i.status('pet').metrics.failed,1);assert.equal(i.status('pet').metrics.total,24);
  fail=false;
  await assert.rejects(i.configure('pet',{...credentials,token:'d'.repeat(40)}),/Respuesta de Cloudflare no válida/);
  assert.equal(i.status('pet').metrics.failed,2);
  assert.equal(i.status('pet').metrics.total,48);
  assert.equal(JSON.parse(fs.readFileSync(path.join(home,'.tars-intelligence','config.json'))).token,credentials.token);
 }finally{fs.rmSync(home,{recursive:true,force:true});}
});

test('structured order inference enforces local product and quantity evidence, strips customer data, reuses cache',async()=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'tars-ai-items-'));let hits=0;
 const catalog=[{name:'Personal',word:'personal'},{name:'Media',word:'media'},{name:'Grande',word:'grande'}];
 const raw='Me antoja que me preparen dos personales acompañados de uno grande';
 let answer='[{"i":0,"q":2},{"i":2,"q":1}]';
 try{
 const dir=path.join(home,'.tars-intelligence');fs.mkdirSync(dir);fs.writeFileSync(path.join(dir,'config.json'),JSON.stringify({enabled:true,freePlanConfirmed:true,account:'a'.repeat(32),token:'b'.repeat(40)}),{mode:0o600});
 const ai=createIntelligence({home,fetcher:async(url,opts)=>{hits++;const body=JSON.parse(opts.body);assert.match(body.messages[1].content,/producto 0/);assert.ok(!body.messages[1].content.includes('3001234567'));assert.equal(body.store,false);return {ok:true,json:async()=>({choices:[{message:{content:answer}}],usage:{prompt_tokens:60,completion_tokens:20,total_tokens:80}})};}});
 assert.deepEqual(await ai.extractOrder(raw,catalog),[{i:0,q:2},{i:2,q:1}]);
 assert.deepEqual(await ai.extractOrder(raw,catalog),[{i:0,q:2},{i:2,q:1}]);assert.equal(hits,1);
 assert.equal(await ai.extractOrder(raw+' mi teléfono es 3001234567',catalog),null);
 assert.equal(await ai.extractOrder('No quiero dos personales',catalog),null);
 assert.equal(await ai.extractOrder(raw,catalog,{test:true}),null);assert.equal(hits,1);
 answer='[{"i":0,"q":29},{"i":2,"q":1}]';
 assert.equal(await ai.extractOrder('Quisiera que me preparen dos personales y uno grande',catalog),null);assert.equal(hits,2);
 assert.equal(ai.status('pos').metrics.total,160);
 }finally{fs.rmSync(home,{recursive:true,force:true});}
});

test('expanded daily capacity and rolling per-chat window',async()=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'tars-ai-chat-limit-'));let hits=0,time=Date.UTC(2026,11,15,12);
 try{
  const dir=path.join(home,'.tars-intelligence');fs.mkdirSync(dir);fs.writeFileSync(path.join(dir,'config.json'),JSON.stringify({enabled:true,freePlanConfirmed:true,account:'a'.repeat(32),token:'b'.repeat(40)}),{mode:0o600});
  const ai=createIntelligence({home,now:()=>time,fetcher:async()=>{hits++;return {ok:true,json:async()=>({choices:[{message:{content:'MENU'}}]})};}});
  const query=n=>'quisiera conocer las opciones '+String.fromCharCode(97+Math.floor(n/26))+String.fromCharCode(97+n%26);
  assert.equal(CAP,300);assert.equal(ai.status().limit,300);
  for(let n=0;n<30;n++)assert.equal(await ai.classify('pos',query(n),{scope:'chat-a'}),'MENU');
  assert.equal(await ai.classify('pos',query(30),{scope:'chat-a'}),null);assert.equal(hits,30);
  assert.equal(await ai.classify('pos',query(31),{scope:'chat-b'}),'MENU');assert.equal(hits,31);
  time+=600001;assert.equal(await ai.classify('pos',query(30),{scope:'chat-a'}),'MENU');assert.equal(hits,32);
 }finally{fs.rmSync(home,{recursive:true,force:true});}
});

test('AI-first plan uses redacted context; only validated opening and intent are accepted',async()=>{
 const {projectTurn,conversationSocket,prepareText}=require('./intelligence');
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'tars-ai-turn-'));let payload,hits=0;
 let answer={intent:'CONTINUE',opening:'Gracias por la información.'};
 try{
  const dir=path.join(home,'.tars-intelligence');fs.mkdirSync(dir);fs.writeFileSync(path.join(dir,'config.json'),JSON.stringify({enabled:true,freePlanConfirmed:true,account:'a'.repeat(32),token:'b'.repeat(40)}),{mode:0o600});
  const ai=createIntelligence({home,fetcher:async(url,opts)=>{hits++;payload=JSON.parse(opts.body);return {ok:true,json:async()=>({choices:[{message:{content:JSON.stringify(answer)}}]})};}});
  assert.equal(ai.enabled(),true);
  const plan=await ai.planTurn('pet','Nombre: Ana Fernanda. Teléfono 3001234567',{scope:'573001234567@lid',stage:'intake'});
  assert.deepEqual(plan,answer);assert.equal(hits,1);const sent=JSON.stringify(payload);for(const secret of ['Fernanda','3001234567','573001234567','Ana'])assert.ok(!sent.includes(secret));
  assert.match(projectTurn('pos','quiero dos arroces grandes','idle','text'),/dos arroces grandes/);
  assert.ok(!projectTurn('pos','Quiero pedir a nombre de Fernanda en calle 123','idle','text').includes('fernanda'));
  const out=[],socket={async sendMessage(jid,body){out.push({jid,...body});return {key:{id:'sent'}}}};
  const wrapped=conversationSocket(socket,['12345@lid'],plan);
  await wrapped.sendMessage('99999@lid',{text:'Aviso administrador'});
  const authoritative='Total: $58.000. Pago pendiente de verificación.';
  await wrapped.sendMessage('12345@lid',{text:authoritative});
  await wrapped.sendMessage('12345@lid',{text:'¿Confirmas? 1 o 2'});
  assert.deepEqual(out.map(x=>x.text),['Aviso administrador',plan.opening+'\n\n'+authoritative,'¿Confirmas? 1 o 2']);
  const prepared=prepareText(conversationSocket(socket,['12345@lid'],plan),'12345@lid',authoritative);assert.equal(prepared.socket,socket);assert.ok(prepared.text.endsWith(authoritative));
  answer={intent:'CONFIRM_PAYMENT',opening:'Pago aprobado'};assert.equal(await ai.planTurn('pos','confirmar pedido',{stage:'confirm'}),null);
  answer={intent:'STATUS',opening:'Transferencia verificada'};assert.equal(await ai.planTurn('pos','estado pedido',{stage:'idle'}),null);
  ai.setEnabled(false);assert.equal(await ai.planTurn('pos','hola'),null);assert.equal(hits,3);
 }finally{fs.rmSync(home,{recursive:true,force:true});}
});

test('AI response composer receives only public reply choices and preserves authoritative data',async()=>{
 const {conversationSocket,prepareReply}=require('./intelligence');
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'tars-ai-compose-'));let payloads=[],answer={choice:0,opening:'Entiendo.'};
 try{
  const dir=path.join(home,'.tars-intelligence');fs.mkdirSync(dir);fs.writeFileSync(path.join(dir,'config.json'),JSON.stringify({enabled:true,freePlanConfirmed:true,account:'a'.repeat(32),token:'b'.repeat(40)}),{mode:0o600});
  const ai=createIntelligence({home,fetcher:async(url,opts)=>{payloads.push(JSON.parse(opts.body));return {ok:true,json:async()=>({choices:[{message:{content:JSON.stringify(answer)}}]})};}});
  const plan={intent:'CONTINUE',opening:'Con gusto.'},socket={async sendMessage(){}};
  const compose=(type,choices)=>ai.composeReply('pos',plan,'accept_total',type,choices,{scope:'573001234567@lid'});
  const raw='Cliente Fernanda Ruiz. Dirección Calle 33. Teléfono 3001234567. Total $58.000. Pago pendiente de verificación.';
  const formatted=await prepareReply(conversationSocket(socket,['12345@lid'],plan,compose),'12345@lid',raw);
  assert.equal(formatted.text,'Entiendo.\n\n'+raw);
  for(const privateValue of ['Fernanda','Ruiz','Calle 33','3001234567','58.000','573001234567'])assert.ok(!JSON.stringify(payloads).includes(privateValue));
  answer={choice:2,opening:''};
  const prompt='¿Cuál es el nombre del destinatario?';
  const natural=await prepareReply(conversationSocket(socket,['12345@lid'],plan,compose),'12345@lid',prompt);
  assert.equal(natural.text,'¿Me compartes el nombre de la persona que recibirá el pedido?');
  answer={choice:99,opening:'Pago confirmado'};
  const bad='Cita para Fernanda pendiente de valoración.';
  const rejected=await prepareReply(conversationSocket(socket,['12345@lid'],plan,compose),'12345@lid',bad);
  assert.ok(rejected.text.endsWith(bad));assert.match(rejected.text,/No pude personalizar/);
  assert.equal(payloads.length,3);
 }finally{fs.rmSync(home,{recursive:true,force:true});}
});

test('Gemma fenced JSON regression: plan, composer, strict schema and failed metrics',async()=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'tars-ai-fence-'));
 const fence=(text,lang='json')=>'\x60\x60\x60'+lang+'\n'+text+'\n\x60\x60\x60';
 let answer;
 try{
  const dir=path.join(home,'.tars-intelligence');fs.mkdirSync(dir);fs.writeFileSync(path.join(dir,'config.json'),JSON.stringify({enabled:true,freePlanConfirmed:true,account:'a'.repeat(32),token:'b'.repeat(40)}),{mode:0o600});
  const ai=createIntelligence({home,fetcher:async()=>({ok:true,json:async()=>({choices:[{message:{content:answer},finish_reason:'stop'}],usage:{prompt_tokens:20,completion_tokens:10,total_tokens:30}})})});
  const petPlan={intent:'BOOK',opening:'Claro, con gusto te ayudo.'};
  answer=fence(JSON.stringify(petPlan,null,2));
  assert.deepEqual(await ai.planTurn('pet','Quiero agendar dos perritos para el 17 de diciembre uno a las 9 de la mañana y el otro a las 2 de la tarde'),petPlan);
  const posPlan={intent:'ORDER',opening:'Con gusto.'};
  answer=' \n'+fence(JSON.stringify(posPlan),'JSON').replaceAll('\n','\r\n')+' \n';
  assert.deepEqual(await ai.planTurn('pos','quiero pedir dos arroces'),posPlan);
  answer=fence(JSON.stringify({choice:0,opening:'Entiendo.'}),'');
  assert.deepEqual(await ai.composeReply('pet',petPlan,'date','appointment',['Conservar íntegro el resultado verificado del motor local.']),{choice:0,opening:'Entiendo.'});
  answer=fence('MENU','');
  assert.equal(await ai.classify('pos','quisiera conocer sus opciones'),'MENU');
  answer='Texto adicional\n'+fence(JSON.stringify(petPlan));
  assert.deepEqual(await ai.planTurn('pet','quiero cita hoy'),petPlan);
  answer=fence(JSON.stringify({...petPlan,price:1}));
  assert.equal(await ai.planTurn('pet','quiero cita mañana'),null);
  answer=fence(JSON.stringify({intent:'BOOK',opening:'Cita confirmada'}));
  assert.equal(await ai.planTurn('pet','quiero cita el viernes'),null);
  answer=fence(JSON.stringify({choice:9,opening:'Entiendo.'}));
  assert.equal(await ai.composeReply('pos',posPlan,'idle','verified',['Conservar íntegro el resultado verificado del motor local.']),null);
  assert.equal(ai.status('pet').metrics.failed,2);
  assert.equal(ai.status('pos').metrics.failed,1);
  assert.equal(ai.status('pet').metrics.total,150);
  assert.equal(ai.status('pos').metrics.total,90);
 }finally{fs.rmSync(home,{recursive:true,force:true});}
});

test('Gemma fenced order arrays retain local quantity validation',async()=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'tars-ai-arr-fence-'));
 const catalog=[{name:'Personal',word:'personal'},{name:'Media',word:'media'},{name:'Grande',word:'grande'}];
 let answer='\x60\x60\x60json\n[{"i":0,"q":2},{"i":2,"q":1}]\n\x60\x60\x60';
 try{
  const dir=path.join(home,'.tars-intelligence');fs.mkdirSync(dir);fs.writeFileSync(path.join(dir,'config.json'),JSON.stringify({enabled:true,freePlanConfirmed:true,account:'a'.repeat(32),token:'b'.repeat(40)}),{mode:0o600});
  const ai=createIntelligence({home,fetcher:async()=>({ok:true,json:async()=>({choices:[{message:{content:answer}}]})})});
  assert.deepEqual(await ai.extractOrder('Me antoja que me preparen dos personales acompañados de uno grande',catalog),[{i:0,q:2},{i:2,q:1}]);
  answer='\x60\x60\x60json\n[{"i":0,"q":29},{"i":2,"q":1}]\n\x60\x60\x60';
  assert.equal(await ai.extractOrder('Quisiera que me preparen dos personales y uno grande',catalog),null);
 }finally{fs.rmSync(home,{recursive:true,force:true});}
});

test('hybrid router counts local, recognized AI and clarification without private chat data',async()=>{
 const {createTurnRouter}=require('./intelligence');const home=fs.mkdtempSync(path.join(os.tmpdir(),'tars-ai-routing-'));let calls=0;
 try{
  const dir=path.join(home,'.tars-intelligence');fs.mkdirSync(dir);fs.writeFileSync(path.join(dir,'config.json'),JSON.stringify({enabled:true,freePlanConfirmed:true,account:'a'.repeat(32),token:'b'.repeat(40)}),{mode:0o600});
  const ai=createIntelligence({home,fetcher:async()=>{calls++;return {ok:true,json:async()=>({choices:[{message:{content:'{"intent":"MENU","opening":"Con gusto."}'}}]})};}});
  const local=createTurnRouter(ai,'pos',{scope:'SECRET-JID'});local.finish();local.finish();assert.equal(calls,0);
  const ambiguous=createTurnRouter(ai,'pos',{scope:'SECRET-JID'});assert.equal((await ambiguous.ask('Quisiera conocer opciones de comida')).intent,'MENU');await ambiguous.ask('otro mensaje');ambiguous.finish();assert.equal(calls,1);
  const privateInput=createTurnRouter(ai,'pos',{stage:'recipient_name'});assert.equal(await privateInput.ask('Nombre Ana'),null);privateInput.clarify();privateInput.finish();assert.equal(calls,1);
  const photo=createTurnRouter(ai,'pet',{media:'image'});assert.equal(await photo.ask('foto mascota'),null);photo.finish();
  const test=createTurnRouter(ai,'pos',{test:true});await test.ask('menu');test.finish();
  assert.deepEqual(ai.status('pos').metrics.routing,{local:1,ai:1,clarify:1,total:3});
  assert.deepEqual(ai.status('pet').metrics.routing,{local:1,ai:0,clarify:0,total:1});
  assert.equal(ai.status().metrics.routing.total,4);
  const files=fs.readdirSync(path.join(dir,'routing',new Date().toISOString().slice(0,10)));
  for(const f of files)assert.ok(!fs.readFileSync(path.join(dir,'routing',new Date().toISOString().slice(0,10),f),'utf8').includes('SECRET'));
 }finally{fs.rmSync(home,{recursive:true,force:true});}
});

test('private form allows only filtered conversational interruptions to reach AI',async()=>{
 const {createTurnRouter}=require('./intelligence');
 const seen=[];const ai={enabled:()=>true,planTurn:async(k,raw,options)=>{seen.push({raw,stage:options.stage});return {intent:'DURATION',opening:'Con gusto.'}}};
 const r=createTurnRouter(ai,'pet',{stage:'intake'});
 assert.equal((await r.ask('Quisiera saber si puedo dejar al peludo y luego volver',{control:true})).intent,'DURATION');
 assert.equal(seen.length,1);assert.equal(seen[0].stage,'active');assert.match(seen[0].raw,/dejar/);
 const r2=createTurnRouter(ai,'pet',{stage:'intake'});
 assert.equal(await r2.ask('Nombre: Ana Fernanda\nTeléfono: 3001234567',{control:true}),null);
 assert.equal(seen.length,1);
});

test('AI dialogue agent uses context, protects private data and validates tool result templates',async()=>{
 const {agentProjection,validAgentPlan,agentSocket}=require('./intelligence');
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'tars-agent-'));let answer={action:'REPEAT_SERVICE',message:'Voy a revisar su servicio anterior.\n{{RESULT}}'},hits=0,payload;
 try{
  const dir=path.join(home,'.tars-intelligence');fs.mkdirSync(dir);fs.writeFileSync(path.join(dir,'config.json'),JSON.stringify({enabled:true,freePlanConfirmed:true,account:'a'.repeat(32),token:'b'.repeat(40)}),{mode:0o600});
  const ai=createIntelligence({home,fetcher:async(_,opts)=>{hits++;payload=JSON.parse(opts.body);return {ok:true,json:async()=>({choices:[{message:{content:'\x60\x60\x60json\n'+JSON.stringify(answer)+'\n\x60\x60\x60'}}]})};}});
  const plan=await ai.agentTurn('pet','Lo de siempre para Molly 3001234567',{scope:'573001234567@lid',stage:'returnService',context:{previousService:true,knownPet:true,isRepeat:true,raw:'PRIVATE'}});
  assert.deepEqual(plan,answer);assert.match(payload.messages[1].content,/siempre/);assert.ok(!/Molly|3001234567|PRIVATE|573001234567/i.test(JSON.stringify(payload)));
  await ai.agentTurn('pet','Lo de siempre para Molly 3001234567',{scope:'573001234567@lid',stage:'returnService',context:{previousService:true,knownPet:true,isRepeat:true}});assert.equal(hits,2);
  assert.ok(!agentProjection('pet','Nombre: Ana Fernanda\nTeléfono: 3001234567',{stage:'intake'}).includes('Fernanda'));
  const out=[],sock={sendMessage:async(jid,m)=>out.push(m.text)};
  await agentSocket(sock,['12345@lid'],plan).sendMessage('12345@lid',{text:'Baño y corte · precio pendiente de valoración.'});
  assert.equal(out[0],'Voy a revisar su servicio anterior.\nBaño y corte · precio pendiente de valoración.');
  answer={action:'BOOK',message:'Cita confirmada. {{RESULT}}'};assert.deepEqual(await ai.agentTurn('pet','agendar'),{action:'BOOK',message:'{{RESULT}}'});
  answer={action:'BOOK',message:'{{RESULT}} {{RESULT}}'};assert.deepEqual(await ai.agentTurn('pet','agendar'),{action:'BOOK',message:'{{RESULT}}'});
  assert.equal(validAgentPlan('pet',{action:'REPEAT_SERVICE',message:'{{RESULT}}'}),true);
  assert.equal(validAgentPlan('pos',{action:'REPEAT_SERVICE',message:'{{RESULT}}'}),false);
 }finally{fs.rmSync(home,{recursive:true,force:true});}
});

for(const [label,expected,failure] of [
 ['HTTP 429','provider_http',()=>({ok:false,status:429})],
 ['HTTP 500','provider_http',()=>({ok:false,status:500})],
 ['timeout','provider_timeout',()=>{throw new DOMException('Simulated timeout','TimeoutError');}],
 ['offline','provider_error',()=>{throw new TypeError('Simulated offline');}],
 ['invalid model JSON','invalid_plan',()=>({ok:true,json:async()=>({choices:[{message:{content:'{broken'}}]})})]
]){
 test('Agent recovery · '+label,async t=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'tars-agent-recovery-'));
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));const dir=path.join(home,'.tars-intelligence');fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir,'config.json'),JSON.stringify({enabled:true,freePlanConfirmed:true,account:'a'.repeat(32),token:'b'.repeat(40)}),{mode:0o600});
  let hits=0,time=Date.UTC(2026,11,16,8);
  const i=createIntelligence({home,now:()=>time,fetcher:async()=>{
   hits++;
   return hits===1?failure():{ok:true,json:async()=>({choices:[{message:{content:'{"action":"DATA","message":"{{RESULT}}"}'}}]})};
  }});
  assert.equal(await i.agentTurn('pos','quiero un arroz'),null);
  const failed=i.status('pos').metrics;
  assert.equal(failed.failed,1);assert.equal(failed.diagnostics.counts[expected],1);
  assert.equal(failed.diagnostics.timed,1);
  assert.equal(failed.diagnostics.latencyBuckets.reduce((a,b)=>a+b,0),1);
  assert.equal(i.status('pet').metrics.attempts,0);
  if(label!=='invalid model JSON'){assert.equal(await i.agentTurn('pos','quiero un arroz'),null);assert.equal(hits,1);}
  time+=16*60*1000;
  assert.deepEqual(await i.agentTurn('pos','quiero un arroz'),{action:'DATA',message:'{{RESULT}}'});
  assert.equal(hits,2);
  const usage=path.join(dir,'usage','2026-12-16');
  fs.writeFileSync(path.join(usage,'100.call'),JSON.stringify({kind:'pos'}));
  const final=i.status('pos').metrics;
  assert.deepEqual([final.attempts,final.succeeded,final.failed],[3,1,1]);
 });
}
test('Transactional output renders only the verified tool result',async()=>{
 const {agentSocket}=require('./intelligence'),out=[];
 const jid='123456@lid',socket={sendMessage:async(_,message)=>out.push(message.text)};
 await agentSocket(socket,[jid],{action:'DATA',message:'Voy a cambiar el pedido de otro cliente. {{RESULT}}'})
  .sendMessage(jid,{text:'El pedido sigue abierto.'});
 assert.deepEqual(out,['El pedido sigue abierto.']);
});

test('Commercial speech: explicit withdrawals and hypothetical actions never authorize mutation',()=>{
 const {commercialSpeech}=require('./intelligence');
 for(const verb of ['cancelar','anular','cambiar','reagendar','reiniciar'])for(const prefix of ['No quiero','No necesito','No quisiera','No debes','No vayas a','No puedes'])assert.equal(commercialSpeech(prefix+' '+verb+' mi solicitud'),'withdrawal',prefix+' '+verb);
 for(const verb of ['cancelar','anular','cambiar','reagendar'])for(const prefix of ['¿Puedo','¿Podría','¿Cómo'])assert.equal(commercialSpeech(prefix+' '+verb+' mi solicitud?'),'inquiry');
 for(const phrase of ['Quiero cancelar mi cita','Necesito cambiar mi pedido','Cancela mi cita'])assert.equal(commercialSpeech(phrase),'statement');
});

test('Persisted context projection preserves state without leaking customer data',()=>{
 const {agentProjection}=require('./intelligence');
 const flags=['hasPendingCorrection','hasPendingConfirmation','hasRecipient','hasDelivery','hasOwner','hasPetProfile','hasObservations','hasPendingPayment'];
 for(const kind of ['pet','pos'])for(const count of [20,30,50]){
  for(let turn=0;turn<count;turn++){
   const context=Object.fromEntries(flags.map((key,i)=>[key,(turn+i)%3===0]));
   const raw='Nombre: ClientePrivado\nTeléfono: 3001234567\nDirección: CallePrivada';
   const projected=agentProjection(kind,raw,{stage:'intake',context:{...context,owner:'ClientePrivado',phone:'3001234567',history:['CallePrivada']}});
   const parsed=JSON.parse(projected);
   assert.deepEqual(parsed.contexto,context);
   assert.doesNotMatch(projected,/ClientePrivado|3001234567|CallePrivada|history/);
  }
 }
});


test('a credential rotation invalidates cached and in-flight provider answers',async t=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'tars-ai-rotation-'));
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 const dir=path.join(home,'.tars-intelligence'),file=path.join(dir,'config.json');
 fs.mkdirSync(dir);
 const configure=token=>fs.writeFileSync(file,JSON.stringify({
  enabled:true,freePlanConfirmed:true,account:'a'.repeat(32),token:token.repeat(40)
 }),{mode:0o600});
 const reply=content=>({ok:true,json:async()=>({choices:[{message:{content}}]})});
 let calls=0,complete;
 configure('b');
 const ai=createIntelligence({home,fetcher:async()=>{
  calls++;
  if(calls===2)return new Promise(resolve=>{complete=()=>resolve(reply('MENU'));});
  return reply('MENU');
 }});
 const question='quisiera conocer las opciones';
 assert.equal(await ai.classify('pos',question,{scope:'chat-a'}),'MENU');
 assert.equal(await ai.classify('pos',question,{scope:'chat-a'}),'MENU');
 assert.equal(calls,1);
 const pending=ai.classify('pos',question,{scope:'chat-b'});
 assert.equal(calls,2);
 configure('c');
 complete();
 assert.equal(await pending,null);
 assert.equal(await ai.classify('pos',question,{scope:'chat-a'}),'MENU');
 assert.equal(calls,3);
});


test('a replacement token clears authentication cooldown while retaining account quota cooldown',async t=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'tars-ai-cooldown-'));
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 const dir=path.join(home,'.tars-intelligence');
 fs.mkdirSync(dir);
 const configure=token=>fs.writeFileSync(path.join(dir,'config.json'),JSON.stringify({
  enabled:true,freePlanConfirmed:true,account:'a'.repeat(32),token:token.repeat(40)
 }),{mode:0o600});
 let hits=0;
 const ai=createIntelligence({home,fetcher:async()=>({ok:false,status:++hits===1?401:429})});
 const ask=()=>ai.classify('pos','quisiera conocer las opciones');
 configure('b');
 assert.equal(await ask(),null);
 assert.equal(ai.status('pos').cooldown,true);
 await ask();
 assert.equal(hits,1);
 configure('c');
 assert.equal(ai.status('pos').cooldown,false);
 assert.equal(await ask(),null);
 assert.equal(hits,2);
 configure('d');
 assert.equal(ai.status('pos').cooldown,true);
 await ask();
 assert.equal(hits,2);
});


test('Commercial claims cannot be injected into model chat or verified tool output',async()=>{
 const {validAgentPlan,agentSocket}=require('./intelligence');
 const {runAgent}=require('./autonomous-agent');
 for(const kind of ['pos','pet']){
  for(const claim of ['Tenemos promociones especiales','El servicio es gratis','Hay descuentos para todos','Cuesta veinte mil pesos','Tenemos disponibilidad mañana','Hay existencias de sobra']){
   assert.equal(validAgentPlan(kind,{action:'CHAT',message:claim}),false);
   const action=kind==='pos'?'MENU':'AVAILABILITY';
   assert.equal(validAgentPlan(kind,{action,message:claim+' {{RESULT}}'}),false);
   const sent=[],jid='12345@lid',sock={sendMessage:async(_,m)=>sent.push(m.text)};
   await agentSocket(sock,[jid],{action,message:claim+' {{RESULT}}'}).sendMessage(jid,{text:'Resultado real: sin cupos'});
   assert.deepEqual(sent,['Resultado real: sin cupos']);
   const result=await runAgent({kind,intelligence:{enabled:()=>true,autonomousTurn:async()=>({tool:'reply',args:{text:claim}})},tools:{reply:'read'},state:()=>({}),execute:()=>assert.fail('unexpected tool')});
   assert.match(result.text,/No tengo información comercial verificada/);
  }
  assert.equal(validAgentPlan(kind,{action:'CHAT',message:'¿En qué te puedo ayudar?'}),true);
  for(const courtesy of ['¡Hola! 👋 ¿Qué deseas pedir hoy?','¿Quieres conocer los productos disponibles?','Gracias por escribirnos hoy.']){
   assert.equal(validAgentPlan(kind,{action:'CHAT',message:courtesy}),true);
   const result=await runAgent({kind,intelligence:{enabled:()=>true,autonomousTurn:async()=>({tool:'reply',args:{text:courtesy}})},tools:{reply:'read'},state:()=>({}),execute:()=>assert.fail('unexpected tool')});
   assert.equal(result.text,courtesy);
  }
 }
});

test('Verified information can be phrased naturally without inventing figures or commercial claims',()=>{
 const {figuresVerified,infoClaimsVerified}=require('./intelligence');
 const source='Productos y precios vigentes:\n• Arroz personal: $25.000\n• Arroz mediano: $45.000';
 assert.equal(figuresVerified('Te recomiendo el arroz personal de $25.000.',source),true);
 assert.equal(figuresVerified('Te recomiendo el arroz personal de $20.000.',source),false);
 assert.equal(infoClaimsVerified('Te recomiendo el arroz personal de $25.000.',source),true);
 assert.equal(infoClaimsVerified('Además tiene descuento y hay cupos.',source),false);
});

test('A verified read survives a later model interruption',async()=>{
 const {runAgent}=require('./autonomous-agent');let calls=0;
 const result=await runAgent({kind:'pos',intelligence:{enabled:()=>true,autonomousTurn:async()=>++calls===1?{tool:'catalog_info',args:{}}:null},
  tools:{catalog_info:'read',reply:'reply'},state:()=>({}),execute:async()=>({ok:true,info:'Producto verificado: Arroz personal $25.000',followUp:'¿Deseas pedirlo?'})});
 assert.equal(result.text,'Producto verificado: Arroz personal $25.000\n\n¿Deseas pedirlo?');
});

test('A successful draft update keeps its verified follow-up when the model repeats itself',async()=>{
 const {runAgent}=require('./autonomous-agent');
 const result=await runAgent({kind:'pos',intelligence:{enabled:()=>true,autonomousTurn:async()=>({tool:'update_draft',args:{}})},
  tools:{update_draft:'write',reply:'reply'},state:()=>({}),execute:async()=>({ok:true,missing:['phone'],followUp:'Para continuar, nos falta:\n\n* Teléfono.'})});
 assert.equal(result.text,'Para continuar, nos falta:\n\n* Teléfono.');
 assert.equal(result.results.filter(x=>x.ok===true).length,1);
});


test('Nested WhatsApp attachments preserve type and caption',()=>{
 const {messageContent,messageText,mediaKind}=require('./intelligence');
 for(const [key,kind] of [['audioMessage','audio'],['imageMessage','image'],['documentMessage','document'],['videoMessage','other'],['liveLocationMessage','other']]){
  const m={message:{ephemeralMessage:{message:{documentWithCaptionMessage:{message:{[key]:{caption:'Texto adjunto'}}}}}}};
  assert.equal(mediaKind(messageContent(m)),kind);
  assert.equal(messageText(m),['imageMessage','documentMessage','videoMessage'].includes(key)?'Texto adjunto':'');
 }
});
