'use strict';
// TARS Brain: modelo, bienvenida, "sí" claro, temas ajenos, datos faltantes, correcciones, recordatorio y retomar solicitudes.
const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {randomUUID}=require('node:crypto');
const {createPOS}=require('../commercial/commercial');
const {createIntelligence}=require('../commercial/intelligence');
const policy=require('../commercial/tars-brain');
const customer='10000000001@lid',owner='10000000003@s.whatsapp.net';

function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tars-brain-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const file=path.join(root,'orders.json'),messages=[];let prints=0;
 const socket={user:{id:owner},async sendMessage(jid,{text,image}){messages.push(image?{jid,image}:{jid,text});return {key:{id:randomUUID()}};}};
 const options={dir:root,print:async()=>{prints++;},quote:async()=>null};
 const read=()=>JSON.parse(fs.readFileSync(file,'utf8')),write=db=>fs.writeFileSync(file,JSON.stringify(db),{mode:0o600});
 const say=(pos,text,jid=customer)=>pos.handle({key:{remoteJid:jid,fromMe:false,id:randomUUID()},message:{conversation:text},messageTimestamp:Math.floor(Date.now()/1000)},socket,text);
 const draft=()=>{const db=read();return db.whatsappDrafts?.[db.active?.[customer]];};
 return {root,file,read,write,socket,messages,prints:()=>prints,say,draft,make:(o={})=>createPOS({agentOnly:true,...options,...o})};
}
// Modelo guionado: script[mensaje] = lista de acciones; después responde con reply.
function scripted(script){
 const calls=[];
 const intelligence={enabled:()=>true,autonomousEnabled:()=>true,agentTurn:()=>assert.fail('legacy'),noteRoute(){},noteEvent(){},
  autonomousTurn:async(k,p)=>{calls.push(p);const acts=script[p.message]||[];const a=acts[p.results.length];return a?{tool:a[0],args:a[1]||{}}:{tool:'reply',args:{text:'Listo.'}};}};
 return {intelligence,calls};
}
async function start(t,script,o={}){
 const f=fixture(t),m=scripted(script),pos=f.make({intelligence:m.intelligence,...o});
 await pos.appAction(f.socket,{action:'enabled',value:true},false,'qa');
 return {f,m,pos};
}
const last=f=>f.messages.at(-1)?.text;

test('bienvenida: un saludo solo recibe una bienvenida cálida sin llamar al modelo; con un pedido abierto no se reinicia nada',async t=>{
 const {f,m,pos}=await start(t,{'quiero un arroz personal':[['update_draft',{items:[{i:0,q:1}]}]]});
 for(const g of ['Hola','Buenas tardes','Hola buenos días','hey']){await f.say(pos,g);assert.match(last(f),/^¡(Buenos días|Buenas tardes|Buenas noches)!/);assert.match(last(f),/menú/);}
 assert.equal(m.calls.length,0);
 await f.say(pos,'quiero un arroz personal');const n=f.messages.length;
 await f.say(pos,'Hola');assert.equal(m.calls.length,2);   // con un borrador abierto el saludo sigue el flujo normal del modelo
});
test('"sí" claro: confirma la revisión vigente sin depender del modelo y sin registrar nada si no hay revisión',async t=>{
 const {f,m,pos}=await start(t,{
  'quiero un arroz personal para recoger, soy Mateo, mi cel 3107996853':[['update_draft',{items:[{i:0,q:1}],delivery:'pickup',name:'Mateo',phone:'3107996853'}]],
  'pago en efectivo':[['update_draft',{payment:'cash'}]]});
 await f.say(pos,'quiero un arroz personal para recoger, soy Mateo, mi cel 3107996853');
 await f.say(pos,'pago en efectivo');assert.equal(f.draft().stage,'accept_total');assert.match(last(f),/CONFIRMACI/);
 const before=m.calls.length;await f.say(pos,'Si es correcta');
 assert.equal(m.calls.length,before);assert.equal(f.prints(),1);assert.ok(Object.values(f.read().orders).length>=1);
 const g=await start(t,{});await g.f.say(g.pos,'sí');assert.equal(g.m.calls.length,1);   // sin revisión pendiente sigue el flujo normal
});
test('tema ajeno: un aviso y luego silencio, sin perder el pedido; al volver al negocio se responde y el siguiente tema ajeno avisa otra vez',async t=>{
 const off=[['off_topic']];
 const {f,pos}=await start(t,{'quiero un arroz personal':[['update_draft',{items:[{i:0,q:1}]}]],'Cuánto es 2+2?':off,'quién ganó el mundial?':off,'cuéntame un chiste':off,'y la física?':off,'¿cuál es el horario?':[['business_info',{topic:'hours'}],['reply',{text:'Con gusto.'}]]});
 await f.say(pos,'quiero un arroz personal');const n0=f.messages.length;
 await f.say(pos,'Cuánto es 2+2?');assert.equal(f.messages.length,n0+1);assert.match(last(f),/^Estoy aquí solo para ayudarte a tomar tu pedido; este no es un chat para conversar\.\n/);
 await f.say(pos,'quién ganó el mundial?');await f.say(pos,'cuéntame un chiste');assert.equal(f.messages.length,n0+1);
 assert.deepEqual(f.draft().items,[{i:0,q:1}]);
 await f.say(pos,'¿cuál es el horario?');assert.equal(f.messages.length,n0+2);   // volvió al negocio
 await f.say(pos,'y la física?');assert.equal(f.messages.length,n0+3);assert.match(last(f),/no es un chat para conversar/);
});
test('off_topic se rechaza si el mensaje parece del negocio o un dato del pedido',async t=>{
 const off=[['off_topic'],['reply',{text:'Con gusto.'}]];
 const {f,pos}=await start(t,{'cuánto cuesta el arroz personal?':[['off_topic'],['catalog_info',{}]],'3107996853':off,'Cuánto es 2+2?':[['off_topic']]});
 await f.say(pos,'cuánto cuesta el arroz personal?');assert.doesNotMatch(last(f),/no es un chat/);
 assert.equal(policy.offTopicAllowed('Cuánto es 2+2?'),true);assert.equal(policy.offTopicAllowed('3107996853'),false);assert.equal(policy.offTopicAllowed('Calle 5 # 6-7 apto 302'),false);assert.equal(policy.offTopicAllowed('gracias'),false);
});
test('datos faltantes: se dicen una vez, los datos sueltos no se responden y al completarse el POS sigue solo con la revisión',async t=>{
 const {f,m,pos}=await start(t,{
  'quiero un arroz personal':[['update_draft',{items:[{i:0,q:1}]}]],
  'para recoger':[['update_draft',{delivery:'pickup'}]],
  'soy Mateo':[['update_draft',{name:'Mateo'}]],
  'mi cel es 3107996853':[['update_draft',{phone:'3107996853'}]],
  'gracias':[],
  'en efectivo':[['update_draft',{payment:'cash'}]]});
 await f.say(pos,'quiero un arroz personal');assert.equal(f.messages.length,1);assert.match(last(f),/Cómo deseas recibir/);
 await f.say(pos,'para recoger');assert.equal(f.messages.length,2);assert.match(last(f),/nos falta/);assert.match(last(f),/Teléfono/);
 for(const x of ['soy Mateo','mi cel es 3107996853','gracias'])await f.say(pos,x);
 assert.equal(f.messages.length,2);   // ya se dijo qué falta: llegan datos y no se responde
 const calls=m.calls.length;await f.say(pos,'en efectivo');
 assert.equal(f.draft().stage,'accept_total');assert.match(last(f),/CONFIRMACI/);
 assert.equal(m.calls.length,calls+1);   // un mensaje de solo datos usa una sola llamada: el POS encadena la revisión
});
test('datos faltantes: una pregunta del negocio se responde y se invita a continuar una sola vez; un rechazo de la herramienta sí se explica',async t=>{
 const {f,pos}=await start(t,{
  'quiero un arroz personal para recoger, soy Mateo':[['update_draft',{items:[{i:0,q:1}],delivery:'pickup',name:'Mateo'}]],
  '¿cuál es la dirección?':[['business_info',{topic:'address'}],['reply',{text:'Con gusto.'}]],
  '¿y los horarios?':[['business_info',{topic:'hours'}],['reply',{text:'Con gusto.'}]]});
 await f.say(pos,'quiero un arroz personal para recoger, soy Mateo');const n=f.messages.length;
 await f.say(pos,'¿cuál es la dirección?');assert.equal(f.messages.length,n+1);assert.match(last(f),/¿Deseas continuar con tu pedido\?/);
 await f.say(pos,'¿y los horarios?');assert.equal(f.messages.length,n+2);assert.doesNotMatch(last(f),/Deseas continuar/);
});
test('correcciones: cambiar un dato ya guardado se valida, se confirma y se recuerda lo que falta',async t=>{
 const {f,pos}=await start(t,{
  'quiero un arroz personal para recoger, soy Mateo, mi cel 3107996853':[['update_draft',{items:[{i:0,q:1}],delivery:'pickup',name:'Mateo',phone:'3107996853'}]],
  'perdón mi cel es 3101112233':[['update_draft',{phone:'3101112233'}]]});
 await f.say(pos,'quiero un arroz personal para recoger, soy Mateo, mi cel 3107996853');
 await f.say(pos,'perdón mi cel es 3101112233');
 assert.equal(f.draft().recipientPhone,'3101112233');assert.match(last(f),/^Listo, actualicé el teléfono \(3101112233\)\./);assert.match(last(f),/Forma de pago/);
});
test('recordatorio único a los 5 minutos, sin cerrar la solicitud; los datos se conservan',async t=>{
 const {f,pos}=await start(t,{'quiero un arroz personal para recoger, soy Mateo':[['update_draft',{items:[{i:0,q:1}],delivery:'pickup',name:'Mateo'}]]});
 await f.say(pos,'quiero un arroz personal para recoger, soy Mateo');
 const id=f.read().active[customer];let db=f.read();db.draftTimers[id].at=Date.now()-299000;f.write(db);
 const n=f.messages.length;await f.make().tick(f.socket);assert.equal(f.messages.length,n);   // aún no pasan 5 minutos
 db=f.read();db.draftTimers[id].at=Date.now()-301000;f.write(db);
 await f.make().tick(f.socket);assert.equal(f.messages.length,n+1);assert.match(last(f),/Vi que estabas haciendo un pedido/);assert.match(last(f),/Teléfono/);
 db=f.read();db.draftTimers[id].sentAt=Date.now()-3600000;db.draftTimers[id].at=Date.now()-7200000;f.write(db);
 await f.make().tick(f.socket);assert.equal(f.messages.length,n+1);   // pasados otros 5 minutos no se dice nada más
 assert.equal(f.draft().stage,'collect_details');assert.equal(f.draft().recipientName,'Mateo');
});
test('el cliente vuelve tras mucho tiempo: se muestra lo que dejó y se pregunta si continúa o hace una orden nueva',async t=>{
 const script={'quiero un arroz personal para recoger, soy Mateo, mi cel 3107996853':[['update_draft',{items:[{i:0,q:1}],delivery:'pickup',name:'Mateo',phone:'3107996853'}]]};
 const idle=async(f,min)=>{const db=f.read();db.autonomousSessions[customer].lastAt=Date.now()-min*60000;f.write(db);};
 let s=await start(t,script);
 await s.f.say(s.pos,'quiero un arroz personal para recoger, soy Mateo, mi cel 3107996853');await idle(s.f,45);
 const pos2=s.f.make({intelligence:s.m.intelligence});await s.f.say(pos2,'hola');
 assert.match(last(s.f),/¡Hola de nuevo! Hace 45 minutos hiciste una solicitud:/);assert.match(last(s.f),/1 × /);assert.match(last(s.f),/Nombre: Mateo/);assert.match(last(s.f),/Forma de pago/);assert.match(last(s.f),/continuar con esta solicitud o prefieres hacer una orden nueva/);
 const calls=s.m.calls.length;await s.f.say(pos2,'sí, continuar');assert.match(last(s.f),/^Perfecto, continuemos con tu pedido\./);assert.equal(s.m.calls.length,calls);
 s=await start(t,script);await s.f.say(s.pos,'quiero un arroz personal para recoger, soy Mateo, mi cel 3107996853');const old=s.f.read().active[customer];await idle(s.f,45);
 const pos3=s.f.make({intelligence:s.m.intelligence});await s.f.say(pos3,'buenas');await s.f.say(pos3,'mejor una orden nueva');
 assert.match(last(s.f),/^Listo, empecemos una orden nueva\. Conservé tu nombre y teléfono\./);
 const db=s.f.read(),nd=db.whatsappDrafts[db.active[customer]];
 assert.notEqual(db.active[customer],old);assert.equal(db.whatsappDrafts[old].stage,'cancelled');assert.equal(db.whatsappDrafts[old].cancelReason,'replaced');
 assert.equal(nd.recipientName,'Mateo');assert.equal(nd.recipientPhone,'3107996853');assert.deepEqual(nd.items,[]);
 // un mensaje con datos al volver continúa de una vez (no se interrumpe con la pregunta)
 s=await start(t,script);await s.f.say(s.pos,'quiero un arroz personal para recoger, soy Mateo, mi cel 3107996853');await idle(s.f,45);
});

function ai(extra,fetcher){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'tars-brain-ai-')),dir=path.join(home,'.tars-intelligence');fs.mkdirSync(dir);
 fs.writeFileSync(path.join(dir,'config.json'),JSON.stringify({enabled:true,freePlanConfirmed:true,account:'a'.repeat(32),token:'b'.repeat(40),...extra}),{mode:0o600});
 return createIntelligence({home,fetcher});
}
const reply=text=>({ok:true,status:200,json:async()=>({choices:[{message:{content:JSON.stringify({tool:'reply',args:{text}})}}]})});
test('modelo TARS: usa las reglas nuevas, atiende chats en paralelo y lanza una 2.ª petición cuando el modelo tarda',async()=>{
 const bodies=[];let n=0;
 const slowFirst=async(url,opt)=>{const k=n++;bodies.push(JSON.parse(opt.body));await new Promise(r=>setTimeout(r,k===0?400:20));return reply(k===0?'tarde':'rápido');};
 process.env.TARS_HEDGE_MS='50';
 try{
  const x=ai({},slowFirst),payload={message:'hola',history:[],state:{},tools:{reply:'r'},results:[]};
  const a=x.autonomousTurn('pos',payload,{scope:'573001234567@s.whatsapp.net'}),b=x.autonomousTurn('pos',payload,{scope:'573009876543@s.whatsapp.net'});
  const [ra,rb]=await Promise.all([a,b]);
  assert.ok(ra&&rb,'dos chats a la vez no se limitan entre sí');
  assert.match(bodies[0].messages[0].content,/off_topic/);assert.match(bodies[0].messages[0].content,/UNA sola llamada a update_draft/);
  assert.ok(!('policy' in JSON.parse(bodies[0].messages[1].content)));
  const t0=Date.now();n=0;bodies.length=0;const one=await x.autonomousTurn('pos',{...payload,message:'otro'},{scope:'573001234567@s.whatsapp.net'});
  assert.equal(one.args.text,'rápido');assert.ok(Date.now()-t0<300);assert.equal(bodies.length,2);
  process.env.TARS_BRAIN='legacy';const y=ai({},async(u,o)=>{bodies.push(JSON.parse(o.body));return reply('x');});await y.autonomousTurn('pos',payload,{scope:'573001234567@s.whatsapp.net'});
  assert.match(bodies.at(-1).messages[0].content,/agente comercial autónomo/);   // el modo anterior sigue disponible
 }finally{delete process.env.TARS_HEDGE_MS;delete process.env.TARS_BRAIN;}
});

// ── Etapa 2: pedido nuevo tras confirmar, "mis pedidos" y domicilio compartido ─────────────────────────────────────
const baseOrder=(id,extra={})=>({id,chat:customer,stage:'confirmed',fulfillment:'preparing',delivery:'delivery',address:'Calle 1 # 2-3',deliveryFee:7000,deliveryPricingMode:'manual',coords:{lat:1,lng:1},items:[{i:0,q:1}],payment:'cash',recipientName:'Mateo',recipientPhone:'3107996853',test:false,source:'whatsapp',createdAt:Date.now()-60000,confirmedAt:Date.now()-60000,stateRevision:1,...extra});
const seed=(f,orders)=>f.write({enabled:true,next:Object.keys(orders).length+1,orders,active:{},seen:[],draftTimers:{},humanChats:{}});

test('añadir un producto tras confirmar crea un pedido nuevo del mismo cliente, reutiliza nombre, teléfono, dirección y pago, y se pueden consultar los dos',async t=>{
 const script={'quiero añadir otro arroz mediano':[['start_new_order',{items:[{i:1,q:1}]}]],'muéstrame mis pedidos':[['order_status',{all:true}]]};
 const {f,pos}=await start(t,script);
 seed(f,{'0001':baseOrder('0001',{delivery:'pickup',address:undefined,deliveryFee:0,deliveryPricingMode:undefined,coords:undefined})});
 const pos2=f.make({intelligence:scripted(script).intelligence});
 await f.say(pos2,'quiero añadir otro arroz mediano');
 assert.match(last(f),/Lo tomaré como un pedido nuevo: el pedido #0001 no se modifica/);assert.match(last(f),/Nombre: Mateo/);assert.match(last(f),/Teléfono: 3107996853/);assert.match(last(f),/Entrega: Recoger/);assert.match(last(f),/Pago: Efectivo/);
 assert.deepEqual(f.draft().items,[{i:1,q:1}]);assert.equal(Object.keys(f.read().orders).length,1);
 await f.say(pos2,'sí, los mismos datos');
 assert.match(last(f),/CONFIRMACI/);assert.equal(f.draft().recipientName,'Mateo');
 await f.say(pos2,'sí');
 const os=Object.values(f.read().orders);assert.equal(os.length,2);assert.ok(os.every(o=>o.chat===customer&&o.recipientName==='Mateo'));assert.deepEqual(os.find(o=>o.id!=='0001').items,[{i:1,q:1}]);
 await f.say(pos2,'muéstrame mis pedidos');assert.match(last(f),/Tienes 2 pedidos activos:|Tus pedidos:/);assert.match(last(f),/#0001/);assert.match(last(f),/#0002/);
});
test('pedido nuevo con otros datos: "no, otros datos" conserva el producto y pide la entrega; el pedido anterior no se toca',async t=>{
 const script={'añade otro arroz mediano':[['start_new_order',{items:[{i:1,q:1}]}]]};
 const {f}=await start(t,script);seed(f,{'0001':baseOrder('0001')});
 const pos=f.make({intelligence:scripted(script).intelligence});
 await f.say(pos,'añade otro arroz mediano');assert.match(last(f),/A domicilio \(Calle 1 # 2-3\)/);
 await f.say(pos,'no, otros datos');assert.match(last(f),/dime los datos del pedido nuevo/i);assert.deepEqual(f.draft().items,[{i:1,q:1}]);assert.equal(f.draft().recipientName,undefined);
 assert.equal(f.read().orders['0001'].items.length,1);
});
test('domicilio compartido: el segundo pedido a la misma dirección va sin costo mientras el primero no haya salido; el resumen lo dice',async t=>{
 const script={'añade otro arroz mediano':[['start_new_order',{items:[{i:1,q:1}]}]],'exacto':[['set_cash_amount',{amount:40000}]]};
 const {f}=await start(t,script);seed(f,{'0001':baseOrder('0001')});
 const pos=f.make({intelligence:scripted(script).intelligence});
 await f.say(pos,'añade otro arroz mediano');await f.say(pos,'sí');
 assert.match(last(f),/Domicilio: sin costo si sale junto con tu pedido #0001 \(si sale por separado se cobra \$7\.000\)/);
 assert.equal(f.draft().deliveryFee,0);assert.equal(f.draft().chargeFee,7000);
 await f.say(pos,'sí');await f.say(pos,'exacto');await f.say(pos,'sí');
 const o=f.read().orders['0002'];assert.ok(o,f.messages.map(m=>m.text).join(' | '));assert.equal(o.deliveryFee,0);assert.equal(o.joinedWith,'0001');assert.match(f.messages.map(m=>m.text).join('\n'),/El domicilio no se cobra mientras salga junto con el pedido #0001/);
});
test('domicilio compartido: si el pedido ancla ya salió, el nuevo paga el domicilio',async t=>{
 const script={'añade otro arroz mediano':[['start_new_order',{items:[{i:1,q:1}]}]]};
 const {f}=await start(t,script);seed(f,{'0001':baseOrder('0001',{fulfillment:'dispatched',dispatchedAt:Date.now()-600000})});
 const pos=f.make({intelligence:scripted(script).intelligence});
 await f.say(pos,'añade otro arroz mediano');await f.say(pos,'sí');
 assert.match(last(f),/Domicilio: \$7\.000/);assert.doesNotMatch(last(f),/sin costo/);assert.equal(f.draft().joinedWith,undefined);
});
test('domicilio compartido: si el ancla sale sin el acompañante, a este se le cobra (con aviso) y su pago por transferencia pasa a mixto con el domicilio en efectivo',async t=>{
 const f=fixture(t),now=Date.now();
 seed(f,{
  '0001':baseOrder('0001',{fulfillment:'dispatched',dispatchedAt:now-300000,confirmedAt:now-900000}),
  '0002':baseOrder('0002',{payment:'transfer',verified:true,deliveryFee:0,joinedWith:'0001',chargeFee:7000,confirmedAt:now-800000,items:[{i:1,q:1}]}),
  '0003':baseOrder('0003',{deliveryFee:0,joinedWith:'0001',chargeFee:7000,confirmedAt:now-700000})});
 const pos=f.make({intelligence:scripted({}).intelligence});await pos.tick(f.socket);
 const db=f.read();
 assert.equal(db.orders['0002'].deliveryFee,7000);assert.equal(db.orders['0002'].joinedWith,undefined);assert.equal(db.orders['0002'].payment,'mixed');assert.equal(db.orders['0002'].transferAmount,40000);assert.equal(db.orders['0002'].extraCash,7000);
 assert.equal(db.orders['0003'].joinedWith,'0002');assert.equal(db.orders['0003'].deliveryFee,0);   // el siguiente viaja con el nuevo ancla
 assert.ok(f.messages.some(m=>/Tu pedido #0002 sale por separado, por eso se cobra el domicilio \(\$7\.000\)\. Nuevo total: \$47\.000\./.test(m.text||'')));
 await pos.tick(f.socket);assert.equal(f.read().orders['0003'].deliveryFee,0);   // no se vuelve a cobrar
});
test('domicilio compartido: si salen dentro de la ventana de gracia viajan juntos y no se cobra; si el ancla se cancela, el siguiente paga',async t=>{
 const f=fixture(t),now=Date.now();
 seed(f,{'0001':baseOrder('0001',{fulfillment:'dispatched',dispatchedAt:now-300000,confirmedAt:now-900000}),'0002':baseOrder('0002',{fulfillment:'dispatched',dispatchedAt:now-280000,deliveryFee:0,joinedWith:'0001',chargeFee:7000,confirmedAt:now-800000})});
 await f.make({intelligence:scripted({}).intelligence}).tick(f.socket);assert.equal(f.read().orders['0002'].deliveryFee,0);assert.equal(f.read().orders['0002'].joinedWith,'0001');
 const g=fixture(t);
 seed(g,{'0001':baseOrder('0001',{stage:'cancelled',confirmedAt:now-900000}),'0002':baseOrder('0002',{deliveryFee:0,joinedWith:'0001',chargeFee:7000,confirmedAt:now-800000})});
 await g.make({intelligence:scripted({}).intelligence}).tick(g.socket);assert.equal(g.read().orders['0002'].deliveryFee,7000);assert.equal(g.read().orders['0002'].joinedWith,undefined);
});
test('al salir a reparto, un pedido con excedente recibe el aviso de pagarlo en efectivo al llegar',async t=>{
 const f=fixture(t);seed(f,{'0001':baseOrder('0001',{payment:'mixed',transferAmount:25000,verified:true,deliveryFee:7000,extraCash:7000})});
 const pos=f.make({intelligence:scripted({}).intelligence}),o=pos.orderForTest?.('0001');
 const {createSmartOrders}=require('../commercial/smart-orders');
 const db=f.read();const smart=createSmartOrders({db,save(){},project:x=>x,serial:fn=>fn()});
 smart.transition(db.orders['0001'],{expected:'preparing',value:'dispatched',actor:'test',test:false});
 assert.match(Object.values(db.orderNotices)[0].text,/Tu pedido #0001 está en camino\. Debes cancelar el excedente de \$7\.000 en efectivo cuando llegue tu pedido\./);
});
