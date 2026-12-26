'use strict';
// Pruebas de regresión P0-8-R1 — Privacidad reversible sin pérdida de inteligencia conversacional.
// Compara redactPersonalData=false vs redactPersonalData=true verificando:
//   (a) privacidad real en el payload enviado al modelo (sin PII y sin mapa de equivalencias),
//   (b) conservación íntegra de información comercial (productos, cantidades, precios, pagos, observaciones, contexto),
//   (c) restauración local correcta para save_info/grounded y persistencia en el POS,
//   (d) ausencia de marcadores internos en mensajes visibles al cliente.
// Nota: todas las pruebas usan modelos simulados en memoria; no sustituyen Cloudflare AI ni WhatsApp real.
const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {createIntelligence}=require('../commercial/intelligence');
const {createRuntime}=require('../commercial/rt-runtime');
const {createStore}=require('../commercial/rt-store');
const {createPosDomain}=require('../commercial/rt-domain-pos');
const AG=require('../commercial/rt-agent');

const CATALOG=[
 {id:0,name:'Arroz personal',price:18000},
 {id:1,name:'Arroz mediano',price:28000},
 {id:2,name:'Arroz Don Pedro',price:36000},
 {id:3,name:'Pollo broaster',price:42000}
];
const SCOPE='573001234567@s.whatsapp.net';

function intelPair(t,{redactPersonalData,replyFn}){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'tars-p08r1-'));
 t.after(()=>{fs.rmSync(home,{recursive:true,force:true});});
 const cfgDir=path.join(home,'.tars-intelligence');
 fs.mkdirSync(cfgDir,{recursive:true,mode:0o700});
 fs.writeFileSync(path.join(cfgDir,'config.json'),JSON.stringify({
  enabled:true,freePlanConfirmed:true,
  account:'0123456789abcdef0123456789abcdef',
  token:'tok_test_0123456789abcdef',
  autonomous:true,redactPersonalData
 }),{mode:0o600});
 const captured=[];
 const intel=createIntelligence({
  home,
  fetcher:async(_url,opts)=>{
   const body=JSON.parse(opts.body);
   const view=JSON.parse(body.messages[1].content);
   captured.push(view);
   const out=replyFn?replyFn(view,captured.length):{tool:'reply',args:{text:'ok'}};
   const content=typeof out==='string'?out:JSON.stringify(out);
   return {ok:true,json:async()=>({choices:[{message:{content}}],usage:{prompt_tokens:5,completion_tokens:5}})};
  }
 });
 return {home,intel,captured};
}

function makeView(text,{history=[],draft=null,pending=null,results=[],orders=[]}={}){
 return {
  message:{text,media:'text'},
  history,
  state:{business:'Restaurante Prueba',catalog:CATALOG.map(p=>({i:p.id,name:p.name,price:p.price})),draft,pending,orders},
  tools:{},
  results
 };
}

test('R1-01: nombre y pedido en una misma frase ("Hola soy Laura Gomez y quiero dos arroces" y "Me llamo...")',async t=>{
 for(const text of [
  'Hola soy Laura Gomez y quiero dos arroces',
  'Me llamo Laura Gomez y quiero dos arroces'
 ]){
  const on=intelPair(t,{redactPersonalData:true});
  const off=intelPair(t,{redactPersonalData:false});
  await on.intel.runtimeDecide(makeView(text),{scope:SCOPE,system:'SYS'});
  await off.intel.runtimeDecide(makeView(text),{scope:SCOPE,system:'SYS'});
  assert.equal(off.captured[0].message.text,text,'Con redactPersonalData=false no debe alterar el mensaje');
  const sent=on.captured[0].message.text;
  assert.doesNotMatch(sent,/Laura|Gomez/i,'No debe filtrar nombre: '+sent);
  assert.match(sent,/\[nombre_\d+\]/,'Debe usar marcador reversible para nombre: '+sent);
  assert.match(sent,/y quiero dos arroces/i,'Debe conservar el pedido completo: '+sent);
 }
});

test('R1-02: dirección y método de pago en una misma frase',async t=>{
 const text='Entregar en Calle 10 #20-30 y pago en efectivo';
 const on=intelPair(t,{redactPersonalData:true});
 const off=intelPair(t,{redactPersonalData:false});
 await on.intel.runtimeDecide(makeView(text),{scope:SCOPE,system:'SYS'});
 await off.intel.runtimeDecide(makeView(text),{scope:SCOPE,system:'SYS'});
 assert.equal(off.captured[0].message.text,text);
 const sent=on.captured[0].message.text;
 assert.doesNotMatch(sent,/Calle 10 #20-30/i,'No debe filtrar dirección: '+sent);
 assert.match(sent,/\[direccion_\d+\]/,'Debe usar marcador reversible para dirección: '+sent);
 assert.match(sent,/y pago en efectivo/i,'Debe conservar el método de pago: '+sent);
});

test('R1-03: nombre, teléfono, dirección, productos y pago en un solo mensaje',async t=>{
 const text='Hola soy Laura Gomez, quiero dos arroces medianos, vivo en Calle 10 #20-30, mi teléfono es 3001234567 y pago en efectivo';
 const on=intelPair(t,{redactPersonalData:true});
 await on.intel.runtimeDecide(makeView(text),{scope:SCOPE,system:'SYS'});
 const sent=JSON.stringify(on.captured[0]);
 assert.doesNotMatch(sent,/Laura Gomez|3001234567|Calle 10 #20-30/i,'No debe enviar PII ni equivalencias');
 const msg=on.captured[0].message.text;
 assert.match(msg,/quiero dos arroces medianos/i);
 assert.match(msg,/y pago en efectivo/i);
 assert.match(msg,/\[nombre_\d+\]/);
 assert.match(msg,/\[direccion_\d+\]/);
 assert.match(msg,/\[telefono_\d+\]/);
});

test('R1-04: mensaje sin signos de puntuación',async t=>{
 const text='hola soy laura gomez quiero dos arroces medianos vivo en calle 10 20 30 cel 3001234567 pago en efectivo';
 const on=intelPair(t,{redactPersonalData:true});
 await on.intel.runtimeDecide(makeView(text),{scope:SCOPE,system:'SYS'});
 const msg=on.captured[0].message.text;
 assert.doesNotMatch(msg,/laura gomez|3001234567|calle 10 20 30/i,'No debe filtrar PII sin puntuación: '+msg);
 assert.match(msg,/quiero dos arroces medianos/i,'Debe conservar productos: '+msg);
 assert.match(msg,/pago en efectivo/i,'Debe conservar pago: '+msg);
});

test('R1-05: nombres escritos en minúsculas',async t=>{
 const text='buenas me llamo juan perez a nombre de ana maria quiero 1 arroz personal';
 const on=intelPair(t,{redactPersonalData:true});
 await on.intel.runtimeDecide(makeView(text),{scope:SCOPE,system:'SYS'});
 const msg=on.captured[0].message.text;
 assert.doesNotMatch(msg,/juan perez|ana maria/i,'No debe filtrar nombres en minúscula: '+msg);
 assert.match(msg,/quiero 1 arroz personal/i,'Debe conservar el pedido: '+msg);
});

test('R1-06: errores ortográficos y lenguaje coloquial colombiano',async t=>{
 const text='q mas parce soy carlos mejia mandame dos arroces porfa mi cel es 310 799 6853 vivo en cra 45 #12-30 y pago por nequi sin cebolla';
 const on=intelPair(t,{redactPersonalData:true});
 await on.intel.runtimeDecide(makeView(text),{scope:SCOPE,system:'SYS'});
 const msg=on.captured[0].message.text;
 assert.doesNotMatch(msg,/carlos mejia|310 799 6853|cra 45 #12-30/i,'No debe filtrar PII: '+msg);
 assert.match(msg,/mandame dos arroces porfa/i);
 assert.match(msg,/y pago por nequi sin cebolla/i);
});

test('R1-07: nombres de productos que pueden confundirse con nombres de personas',async t=>{
 const text='Quiero 2 Arroz Don Pedro para llevar y 1 Pollo broaster para recoger';
 const on=intelPair(t,{redactPersonalData:true});
 await on.intel.runtimeDecide(makeView(text),{scope:SCOPE,system:'SYS'});
 const msg=on.captured[0].message.text;
 assert.match(msg,/Arroz Don Pedro/i,'No debe redactar producto del catálogo: '+msg);
 assert.match(msg,/Pollo broaster/i,'No debe redactar producto del catálogo: '+msg);
 assert.match(msg,/para llevar/i,'No debe redactar "para llevar": '+msg);
 assert.match(msg,/para recoger/i,'No debe redactar "para recoger": '+msg);
});

test('R1-08: precios y cantidades que no deben confundirse con teléfonos',async t=>{
 const text='Son 2 arroces por $36.000 más domicilio 5000 total 41000, te doy 50000 en efectivo';
 const on=intelPair(t,{redactPersonalData:true});
 await on.intel.runtimeDecide(makeView(text),{scope:SCOPE,system:'SYS'});
 const msg=on.captured[0].message.text;
 assert.match(msg,/36\.000/);
 assert.match(msg,/5000/);
 assert.match(msg,/41000/);
 assert.match(msg,/50000/);
 assert.doesNotMatch(msg,/\[telefono_\d+\]/,'No debe confundir precios con teléfonos: '+msg);
});

test('R1-09: direcciones que incluyen números y referencias sin perder el resto',async t=>{
 const text='Entregar en Carrera 15 #80-12 apto 302 barrio centro frente al parque y pago en efectivo';
 const on=intelPair(t,{redactPersonalData:true});
 await on.intel.runtimeDecide(makeView(text),{scope:SCOPE,system:'SYS'});
 const msg=on.captured[0].message.text;
 assert.doesNotMatch(msg,/Carrera 15 #80-12|apto 302/i,'Debe redactar dirección y referencia: '+msg);
 assert.match(msg,/y pago en efectivo/i,'Debe conservar pago: '+msg);
});

test('R1-10: cambio de ubicación durante un pedido',async t=>{
 const text='Ya no es en Calle 10 #20-30, mejor entregar en Avenida 30 #45-10 casa 2 y pago por transferencia';
 const draft={items:[{i:0,q:1}],delivery:'delivery',name:'Laura Gomez',phone:'3001234567',address:'Calle 10 #20-30',payment:null,observations:'',stage:'collecting',total:18000};
 const on=intelPair(t,{redactPersonalData:true});
 await on.intel.runtimeDecide(makeView(text,{draft}),{scope:SCOPE,system:'SYS'});
 const msg=on.captured[0].message.text;
 assert.doesNotMatch(msg,/Calle 10 #20-30|Avenida 30 #45-10|Laura Gomez|3001234567/i);
 assert.match(msg,/mejor entregar en \[direccion_\d+\]/i);
 assert.match(msg,/y pago por transferencia/i);
 assert.equal(on.captured[0].state.draft.address,undefined);
 assert.equal(on.captured[0].state.draft.name,undefined);
 assert.equal(on.captured[0].state.draft.phone,undefined);
});

test('R1-11: clientes recurrentes (misma PII en pedido previo / pending / historial)',async t=>{
 const text='Lo mismo pero solo 1 arroz mediano';
 const pending={kind:'reuse_data',question:'¿Usamos los mismos datos?\n• Nombre: Laura Gomez\n• Teléfono: 3001234567\n• Entrega: A domicilio (Calle 10 #20-30)'};
 const history=[{role:'assistant',text:'Último pedido de Laura Gomez al 3001234567 en Calle 10 #20-30'}];
 const draft={name:'Laura Gomez',phone:'3001234567',address:'Calle 10 #20-30',items:[],delivery:'delivery',payment:'cash',observations:'',stage:'collecting',total:0};
 const on=intelPair(t,{redactPersonalData:true});
 await on.intel.runtimeDecide(makeView(text,{draft,pending,history}),{scope:SCOPE,system:'SYS'});
 const sent=JSON.stringify(on.captured[0]);
 assert.doesNotMatch(sent,/Laura Gomez|3001234567|Calle 10 #20-30/i,'No debe filtrar datos del cliente recurrente');
 assert.match(on.captured[0].message.text,/Lo mismo pero solo 1 arroz mediano/i);
});

test('R1-12: información distribuida entre varios mensajes + restauración real en POS (save_info + grounded)',async t=>{
 const {home,intel,captured}=intelPair(t,{
  redactPersonalData:true,
  replyFn:(view)=>{
   if(view.results&&view.results.length)return {tool:'reply',args:{text:'¡Listo! Seguimos con tu pedido.'}};
   const txt=String(view.message.text||'');
   if(/dos arroces medianos/i.test(txt)){
    const name=(txt.match(/\[nombre_\d+\]/)||[])[0];
    return {tool:'save_info',args:{items:[{i:1,q:2}],quotes:{items:'dos arroces medianos'},...(name?{name}:{})}};
   }
   if(/efectivo/i.test(txt)){
    const phone=(txt.match(/\[telefono_\d+\]/)||[])[0];
    const address=(txt.match(/\[direccion_\d+\]/)||[])[0];
    return {tool:'save_info',args:{delivery:'delivery',payment:'cash',...(phone?{phone}:{}),...(address?{address}:{})}};
   }
   return {tool:'reply',args:{text:'ok'}};
  }
 });
 const store=createStore({file:path.join(home,'runtime-state.json')});
 const domain=createPosDomain({catalog:CATALOG,business:'Restaurante Prueba',quote:()=>({fee:5000}),open:()=>true,auto:()=>true,queue:()=>[],profile:()=>({name:'Restaurante Prueba'})});
 const agent={name:'pos-intelligence',async decide(view){
  const payload={message:{text:view.message.text,media:view.message.media},history:(view.history||[]).slice(-8).map(h=>({role:h.role,text:String(h.text).slice(0,300)})),state:view.state,tools:AG.compactTools(view.tools),results:AG.compactResults(view.results)};
  const plan=await intel.runtimeDecide(payload,{scope:SCOPE,system:AG.SYSTEM});
  if(!plan)throw new Error('http_unavailable');
  return plan;
 }};
 const sent=[];
 const rt=createRuntime({agent,domain,store,transport:{send:async(_j,txt)=>sent.push(txt)},config:{agentHedgeMs:0,agentRetries:0,agentTimeoutMs:5000}});
 await rt.handle({chatId:SCOPE,text:'Hola soy Laura Gomez y quiero dos arroces medianos',id:'m1'});
 await rt.handle({chatId:SCOPE,text:'Entregar en Calle 10 #20-30, mi teléfono es 3001234567 y pago en efectivo',id:'m2'});
 for(const c of captured){
  const s=JSON.stringify(c);
  assert.doesNotMatch(s,/Laura Gomez|3001234567|Calle 10 #20-30/i,'Ningún turno debe filtrar PII al modelo');
 }
 for(const msg of sent){
  assert.doesNotMatch(msg,/\[(?:nombre|telefono|direccion|correo|id|ubicacion|dato)_\d+\]/,'No debe filtrar marcadores al cliente: '+msg);
 }
 const d=store.chat(SCOPE).draft;
 assert.ok(d,'Debe existir borrador');
 assert.equal(d.name,'Laura Gomez');
 assert.equal(d.phone,'3001234567');
 assert.equal(d.address,'Calle 10 #20-30');
 assert.equal(d.payment,'cash');
 assert.deepEqual(d.items,[{i:1,q:2}]);
});

test('R1-13: corrección de datos personales previamente proporcionados',async t=>{
 const draft={items:[{i:0,q:1}],delivery:'delivery',name:'Laura Gomez',phone:'3001234567',address:'Calle 10 #20-30',payment:'cash',observations:'',stage:'collecting',total:18000};
 const on=intelPair(t,{redactPersonalData:true});
 const text='Corrección: mi nombre es Camilo Rojas y mi cel es 3205551234';
 await on.intel.runtimeDecide(makeView(text,{draft}),{scope:SCOPE,system:'SYS'});
 const sent=JSON.stringify(on.captured[0]);
 assert.doesNotMatch(sent,/Laura Gomez|3001234567|Calle 10 #20-30|Camilo Rojas|3205551234/i);
 assert.match(on.captured[0].message.text,/mi nombre es \[nombre_\d+\] y mi cel es \[telefono_\d+\]/i);
});

test('R1-14: pagos mixtos y transferencias junto con datos personales',async t=>{
 const text='Me llamo Pedro Ruiz, entregar en Calle 5 #10-20 y pago mixto: 20000 por transferencia y el resto en efectivo';
 const on=intelPair(t,{redactPersonalData:true});
 await on.intel.runtimeDecide(makeView(text),{scope:SCOPE,system:'SYS'});
 const msg=on.captured[0].message.text;
 assert.doesNotMatch(msg,/Pedro Ruiz|Calle 5 #10-20/i);
 assert.match(msg,/y pago mixto: 20000 por transferencia y el resto en efectivo/i);
});

test('R1-15: restauración correcta de datos para ejecutar save_info con PII completa',async t=>{
 const text='Hola soy Laura Gomez, quiero dos arroces medianos, vivo en Calle 10 #20-30, mi teléfono es 3001234567 y pago en efectivo';
 const on=intelPair(t,{
  redactPersonalData:true,
  replyFn:(view)=>{
   const m=view.message.text;
   return {tool:'save_info',args:{
    items:[{i:1,q:2}],delivery:'delivery',payment:'cash',
    name:(m.match(/\[nombre_\d+\]/)||[])[0],
    phone:(m.match(/\[telefono_\d+\]/)||[])[0],
    address:(m.match(/\[direccion_\d+\]/)||[])[0]
   }};
  }
 });
 const plan=await on.intel.runtimeDecide(makeView(text),{scope:SCOPE,system:'SYS'});
 assert.equal(plan.args.name,'Laura Gomez');
 assert.equal(plan.args.phone,'3001234567');
 assert.equal(plan.args.address,'Calle 10 #20-30');
 assert.equal(plan.args.payment,'cash');
});

test('R1-16: reintento por JSON inválido mantiene PII redactada y conserva mensaje comercial',async t=>{
 const text='Me llamo Laura Gomez y quiero dos arroces medianos, entregar en Calle 10 #20-30 y pago en efectivo';
 const on=intelPair(t,{
  redactPersonalData:true,
  replyFn:(_v,n)=>n===1?'no es json':{tool:'reply',args:{text:'Perfecto, continuamos.'}}
 });
 const plan=await on.intel.runtimeDecide(makeView(text),{scope:SCOPE,system:'SYS'});
 assert.equal(on.captured.length,2);
 for(const c of on.captured){
  assert.doesNotMatch(JSON.stringify(c),/Laura Gomez|Calle 10 #20-30/i);
  assert.match(c.message.text,/quiero dos arroces medianos/i);
  assert.match(c.message.text,/pago en efectivo/i);
 }
 assert.equal(plan.tool,'reply');
});

test('R1-17: fugas de datos en campos distintos de message.text (history, draft.observations, pending, results, coordenadas)',async t=>{
 const on=intelPair(t,{redactPersonalData:true});
 const view=makeView('Gracias, listo',{
  history:[
   {role:'user',text:'Soy Laura Gomez, mi correo es laura@example.com, coordenadas 6.244203, -75.581212'},
   {role:'assistant',text:'Pedido #0042 para Laura Gomez al 3001234567'}
  ],
  draft:{name:'Laura Gomez',phone:'3001234567',address:'Calle 10 #20-30',observations:'Preguntar por Laura Gomez al 3001234567 sin picante'},
  pending:{kind:'confirm',question:'Nombre: Laura Gomez\nTeléfono: 3001234567\nEntrega: A domicilio (Calle 10 #20-30)'},
  results:[{tool:'order_status',result:{say:'Pedido #0042 de Laura Gomez al 3001234567 en Calle 10 #20-30'}}]
 });
 await on.intel.runtimeDecide(view,{scope:SCOPE,system:'SYS'});
 const sent=JSON.stringify(on.captured[0]);
 assert.doesNotMatch(sent,/Laura Gomez|3001234567|Calle 10 #20-30|laura@example\.com|6\.244203|-75\.581212|#0042/i);
 assert.match(on.captured[0].state.draft.observations,/sin picante/i,'Debe conservar observación comercial');
});

test('R1-18: respuestas al cliente nunca contienen marcadores internos aunque el modelo los devuelva',async t=>{
 const on=intelPair(t,{
  redactPersonalData:true,
  replyFn:()=>({tool:'reply',args:{text:'Hola [nombre_1], revisamos [nombre_99] y [telefono_88] de tu pedido.'}})
 });
 const plan=await on.intel.runtimeDecide(makeView('Me llamo Laura Gomez y quiero un arroz'),{scope:SCOPE,system:'SYS'});
 assert.doesNotMatch(plan.args.text,/\[(?:nombre|telefono|direccion|correo|id|ubicacion|dato)_\d+\]/,'No debe dejar marcadores internos en reply.args.text: '+plan.args.text);
 assert.match(plan.args.text,/Laura Gomez/,'Debe restaurar marcadores conocidos');
});
