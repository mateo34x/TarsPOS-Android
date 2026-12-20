'use strict';
// Real production planner and persistence. Only WhatsApp and Cloudflare are simulated.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const cfg=require('../installer/config.cjs');
const business={name:'Restaurante QA',phone:'',address:''};
cfg.apply(business);
const {createPOS}=require('../commercial/commercial');
const {createIntelligence,UNAVAILABLE}=require('../commercial/intelligence');
const chat='10000000001@lid';
const form='Calle 10 # 12-34, 3001234567, efectivo, Ana Ruiz';
const details={recipientPhone:'3001234567',recipientName:'Ana Ruiz',payment:'cash'};
const items=[{i:0,q:1}];
const pickup='Pedido: un arroz personal\nEntrega: recoger\nNombre: Ana Ruiz\nTeléfono: 3001234567\nPago: efectivo';
const greeting='¿Te gustaría conocer nuestro menú o realizar un pedido?';

async function fixture(t,{both=false}={}){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'pos-dialogue-'));
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 cfg.create(home,business);
 const dir=path.join(home,'data-pos'),config=path.join(home,'.tars-intelligence');
 fs.mkdirSync(config,{mode:0o700});
 fs.writeFileSync(path.join(config,'config.json'),JSON.stringify({enabled:true,freePlanConfirmed:true,account:'a'.repeat(32),token:'b'.repeat(40)}),{mode:0o600});
 const read=()=>JSON.parse(fs.readFileSync(path.join(dir,'orders.json')));
 const sends=[],requests=[],logs=[];
 let plan,seq=0,confuse=false;
 const intelligence=createIntelligence({home,fetcher:async(_,req)=>{
  requests.push(JSON.parse(JSON.parse(req.body).messages[1].content));
  if(confuse){
   confuse=false;
   return {ok:true,json:async()=>({choices:[{message:{content:JSON.stringify({action:'CLARIFY',message:'No te entendí.'})}}]})};
  }
  if(plan==='down')return {ok:false,status:503};
  const content=plan==='invalid'?'{broken':JSON.stringify(plan);
  return {ok:true,json:async()=>({choices:[{message:{content}}]})};
 }});
 const make=()=>createPOS({dir,intelligence,provenance:e=>{logs.push(e);if(process.env.TARS_POS_TRACE==='1')console.info(JSON.stringify(e));}});
 let pos=make();
 await pos.appAction(null,{action:'catalog',operation:'add',revision:0,name:'Arroz personal',price:22000},false);
 await pos.appAction(null,{action:'enabled',value:true},false);
 if(both)await pos.updateMenu({revision:0,menuMode:'both',menuText:'Menú de prueba',
  image:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII='});
 const socket={user:{id:'10000000003@s.whatsapp.net'},async sendMessage(jid,payload){
  if(jid!==chat)return {key:{id:'admin'}};
  const id='out-'+(sends.length+1);
  sends.push({id,...payload});return {key:{id}};
 }};
 const receive=(body,id,quote)=>pos.handle({key:{id,remoteJid:chat,fromMe:false},message:quote?
  {extendedTextMessage:{text:body,contextInfo:{stanzaId:quote}}}:{conversation:body}},socket,body);
 async function turn(body,action,stage,expected={},quote){
  const id='in-'+ ++seq,before=sends.length,calls=requests.length;
  const failed=['down','invalid'].includes(action);
  plan=failed?action:{action,message:action==='GREETING'?greeting:'{{RESULT}}'};
  const corrected=confuse;
  assert.equal(await receive(body,id,quote),true);
  if(corrected)assert.deepEqual(requests.at(-1).accionesPermitidas,action==='RESUME'?['RESUME']:['DATA','ORDER']);
  assert.equal(requests.length-calls,corrected?2:1,'agentTurn debe decidir cada turno');
  const withImage=both&&action==='MENU';
  const outgoing=sends.slice(before);
  assert.equal(outgoing.length,withImage?2:1);
  assert.equal(outgoing.filter(m=>m.text).length,1,'una respuesta conversacional por entrada');
  if(withImage)assert.ok(outgoing[0].image);
  const sent=sends.at(-1);
  assert.doesNotMatch(sent.text,/Bienvenido a TARS|No te entendí|\{\{RESULT\}\}/i);
  if(failed)assert.equal(sent.text,UNAVAILABLE);
  const db=read(),draft=Object.values(db.whatsappDrafts).at(-1),row=draft||Object.values(db.orders).at(-1);
  if(stage===null)stage=row?.stage??'idle';
  assert.equal(row?.stage??'idle',stage);
  assert.equal(db.active[chat],['confirmed','cancelled','idle'].includes(stage)?undefined:row.id);
  assert.equal(Object.keys(db.orders).length,stage==='confirmed'?1:0);
  for(const [key,value] of Object.entries(expected))assert.deepEqual(row[key],value,key);
  const trace=logs.filter(e=>e.incomingMessageId===id);
  assert.deepEqual(trace.map(e=>e.outgoingMessageId),outgoing.map(m=>m.id));
  assert.deepEqual(trace.map(e=>e.format),withImage?['image','text']:['text']);
  if(withImage)assert.ok(trace.every(e=>e.owner==='IA'&&e.sender==='sendAgentResponse'&&e.tool==='send_menu'));
  const event=trace.at(-1);
  assert.equal(event.owner,failed?'fallback':'IA');
  assert.equal(event.route,failed?'fallback':action==='GREETING'?'IA':'herramienta');
  assert.equal(event.sender,'sendAgentResponse');
  assert.equal(event.outgoingMessageId,sent.id);
  assert.equal(event.stage,stage);
  assert.doesNotMatch(JSON.stringify([requests,logs]),/Ana|Ruiz|3001234567|Calle|@lid/i);
  return {...sent,row,context:requests.at(-1).contexto};
 }
 return {turn,read,async duplicate(){
  const db=read(),counts=[requests.length,sends.length,logs.length];
  const key={id:'in-'+seq,remoteJid:chat,fromMe:false};
  await Promise.all([key,{...key,remoteJid:chat.replace('@',':2@')},{...key,remoteJid:'573000000000@s.whatsapp.net',remoteJidAlt:chat}]
   .map(key=>pos.handle({key,message:{conversation:'un arroz personal'}},socket)));
  assert.deepEqual([requests.length,sends.length,logs.length],counts);
  assert.deepEqual(read(),db);
 },misclassify(){confuse=true;},restart(){pos=make();},async replay(text,id){
  const counts=[requests.length,sends.length,logs.length],db=read();
  await receive(text,id);
  assert.deepEqual([requests.length,sends.length,logs.length],counts);assert.deepEqual(read(),db);
 }};
}
test('saludo sin borrador ni bienvenida local',async t=>{
 const f=await fixture(t);assert.equal((await f.turn('Hola','GREETING','idle')).text,greeting);
});
test('menú decidido por IA sin abrir pedido',async t=>{
 const f=await fixture(t);assert.match((await f.turn('Menú','MENU','idle')).text,/Arroz personal/);
});
test('pedido inicial y arroz personal solicitan entrega una sola vez',async t=>{
 const f=await fixture(t);
 const first=await f.turn('Quiero hacer un pedido','ORDER','choose_delivery',{items:[]});
 const second=await f.turn('Un arroz personal','ORDER','choose_delivery',{items});
 assert.equal(first.row.id,second.row.id);
 assert.doesNotMatch(first.text,/domicilio|recoger|bienvenido/i);
 assert.match(second.text,/domicilio/i);
 f.restart();await f.replay('Un arroz personal','in-2');await f.duplicate();
});
test('domicilio conserva el producto y pide solo datos pendientes',async t=>{
 const f=await fixture(t);
 await f.turn('Un arroz personal','ORDER','choose_delivery',{items});
 const next=await f.turn('A domicilio','DATA','collect_details',{items,delivery:'delivery'});
 assert.match(next.text,/Dirección/);assert.doesNotMatch(next.text,/recoger|producto/i);
});
for(const text of [form,form.replaceAll(', ','\n'),'Dirección: Calle 10 # 12-34, Teléfono: 3001234567, Forma de pago: efectivo, Nombre: Ana Ruiz']){
 test('cuatro campos juntos '+(text.includes(':')?'con etiquetas':text.includes('\n')?'multilínea':'en línea'),async t=>{
  const f=await fixture(t);
  await f.turn('Un arroz personal a domicilio','ORDER','collect_details',{items,delivery:'delivery'});
  const next=await f.turn(text,'DATA','location',{items,delivery:'delivery',address:'Calle 10 # 12-34',...details});
  assert.match(next.text,/ubicación/);assert.equal(next.context.hasForm,true);
 });
}
for(const text of ['quiero cancelar','3'])test('solicitud y confirmación vigente de cancelación con '+text,async t=>{
 const f=await fixture(t);
 await f.turn(pickup,'ORDER','accept_total',{items,...details});
 const request=await f.turn(text,'CANCEL','accept_total',{items,...details});
 assert.equal(request.context.isCancellation,true);assert.equal(request.row.cancelRequested.id,request.id);
 f.restart();
 await f.turn('sí','DATA','accept_total',{items,...details},'obsoleta');
 await f.turn('sí','DATA','cancelled',{items,...details,cancelRequested:undefined},request.id);
 f.restart();await f.replay('sí','in-4');
});
test('modificación invalida el resumen y exige nueva revisión',async t=>{
 const f=await fixture(t);
 const prev=await f.turn(pickup,'ORDER','accept_total',{items,...details});
 await f.turn('2','DATA','editing_details',{items,...details,reviewReady:false});
 const next=await f.turn('Mejor dos arroces personales','DATA','accept_total',{items:[{i:0,q:2}],...details,reviewReady:true});
 assert.notEqual(next.row.offerMessageId,prev.id);assert.equal(next.row.offerMessageId,next.id);
});
test('cambio de opinión restaura la edición y retira la cancelación',async t=>{
 const f=await fixture(t);
 await f.turn(pickup,'ORDER','accept_total',{items,...details});
 await f.turn('2','DATA','editing_details',{items,...details});
 await f.turn('Mejor no','DATA','accept_total',{items,...details,editReturn:undefined});
 await f.turn('quiero cancelar','CANCEL','accept_total',{items,...details});
 await f.turn('No quiero cancelar','DATA','accept_total',{items,...details,cancelRequested:undefined});
});
for(const failure of ['down','invalid'])test('IA fuera de servicio sin ruta local '+failure,async t=>{
 const f=await fixture(t);
 const before=await f.turn('Un arroz personal','ORDER','choose_delivery',{items});
 const after=await f.turn(failure==='down'?'Menú':'A domicilio',failure,'choose_delivery',{items,delivery:undefined});
 assert.deepEqual(after.row,before.row);
});
test('confirmar crea una única venta aun tras reiniciar',async t=>{
 const f=await fixture(t);
 const review=await f.turn(pickup,'ORDER','accept_total',{items,...details});
 await f.turn('1','DATA','confirmed',{items,...details},review.id);
 f.restart();await f.replay('1','in-2');
});

test('un plan CLARIFY para cuatro campos se repara antes de tocar el pedido',async t=>{
 const f=await fixture(t);
 await f.turn('Un arroz personal a domicilio','ORDER','collect_details',{items,delivery:'delivery'});
 f.misclassify();
 const result=await f.turn('Dirección: Calle 10 # 12-34\n3001234567\nefectivo\nAna Ruiz','DATA','location',{items,delivery:'delivery',address:'Calle 10 # 12-34',...details});
 assert.equal(result.row.messages.filter(x=>x.direction==='in').length,2);
 assert.equal(result.row.messages.filter(x=>x.direction==='out').length,2);
});
test('domicilio con datos continuos y cambio a recogida elimina dirección',async t=>{
 const f=await fixture(t);
 await f.turn('Un arroz personal a domicilio','ORDER','collect_details',{items,delivery:'delivery'});
 await f.turn('Calle 10 # 12-34 3001234567 efectivo Ana Ruiz','DATA','location',{items,delivery:'delivery',address:'Calle 10 # 12-34',...details});
 await f.turn('Mejor voy a recoger','DATA','accept_total',{items,delivery:'pickup',address:undefined,...details});
});
test('pago en efectivo dentro de un formulario mixto conserva los demás campos',async t=>{
 const f=await fixture(t);
 await f.turn('Un arroz personal a domicilio','ORDER','collect_details',{items,delivery:'delivery'});
 await f.turn('Calle 10 # 12-34, apto 301\n3001234567\nPago en efectivo\nAna Ruiz','DATA','location',{items,delivery:'delivery',address:'Calle 10 # 12-34 apto 301',...details});
});

// Only user turns come from the export. Simulate model errors, never supply the
// original transcript to a provider, and keep assertions free of customer values.
async function deliveryReplay(t,messages){
 const f=await fixture(t,{both:true});
 assert.equal(messages.length,6);
 const [hello,menu,order,delivery,form,question]=messages;
 await f.turn(hello,'GREETING','idle');
 const catalog=await f.turn(menu,'MENU','idle');
 assert.equal(catalog.context.isMenu,true);
 const selected=await f.turn(order,'ORDER','choose_delivery',{items});
 assert.equal((selected.text.match(/cómo deseas recibir/gi)||[]).length,1);
 await f.turn(delivery,'DATA','collect_details',{items,delivery:'delivery'});
 f.misclassify();
 const saved=await f.turn(form,'DATA','location',{items,delivery:'delivery',payment:'transfer'});
 const fields=form.split(/\r?\n/).map(v=>v.trim());
 assert.equal(fields.length,4);
 assert.ok(saved.row.address===fields[0]&&saved.row.recipientPhone===fields[1]&&
  /^nequi$/i.test(fields[2])&&saved.row.recipientName===fields[3],'los cuatro campos deben coincidir');
 assert.match(saved.text,/ubicación/);
 f.restart();
 f.misclassify();
 const next=await f.turn(question,'RESUME','location',{items,delivery:'delivery',payment:'transfer'});
 assert.equal(next.context.isResume,true);
 assert.match(next.text,/ubicación/);
 assert.ok(require('node:util').isDeepStrictEqual(saved.row,next.row),'retomar no modifica el pedido');
}
test('menú con imagen y texto, formulario y consulta del dato pendiente',t=>deliveryReplay(t,[
 'Buenos días','Quisiera conocer su menú por favor','Me regalas un arroz personal','A domicilio',
 'Mz B cs 22\n3001234567\nNequi\nAna Ruiz','¿Qué necesitas?'
]));
if(process.env.TARS_POS_CHAT_ZIP)test('replay privado con seis entradas y dos aclaraciones erróneas',t=>
 deliveryReplay(t,require('./whatsapp-export.cjs').readCase(process.env.TARS_POS_CHAT_ZIP)));
test('dos etiquetas con campos libres no absorben el teléfono dentro de la dirección',async t=>{
 const f=await fixture(t);
 await f.turn('Un arroz personal a domicilio','ORDER','collect_details',{items,delivery:'delivery'});
 await f.turn('Dirección: Calle 10 # 12-34\nTeléfono: 3001234567\nefectivo\nAna Ruiz','DATA','location',{items,delivery:'delivery',address:'Calle 10 # 12-34',...details});
});
test('opción tres fuera del resumen no cancela',async t=>{
 const f=await fixture(t);
 await f.turn('Un arroz personal','ORDER','choose_delivery',{items});
 const next=await f.turn('3','DATA','choose_delivery',{items,cancelRequested:undefined});
 assert.equal(next.context.isCancellation,false);
});

test('secuencia completa con catálogo dinámico, entrada repetida y cancelación',async t=>{
 const f=await fixture(t);
 await f.turn('Hola','GREETING','idle');
 await f.turn('Menú','MENU','idle');
 await f.turn('Un arroz personal','ORDER','choose_delivery',{items});
 await f.duplicate();
 await f.turn('A domicilio','DATA','collect_details',{items,delivery:'delivery'});
 const expected={items,delivery:'delivery',address:'Calle 10 # 12-34',...details};
 await f.turn(form,'DATA','location',expected);
 const proposal=await f.turn('quiero cancelar','CANCEL','location',expected);
 await f.turn('Sí','DATA','cancelled',{...expected,cancelRequested:undefined},proposal.id);
});
