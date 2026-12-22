'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createPet,instant,defaults}=require('./pet');
const {validateArgs,responseFormat,SCHEMAS}=require('./tool-schemas');
const {createIntelligence}=require('./intelligence');
const jid='573001234567@s.whatsapp.net';
const initial='Nombre del cliente: Mateo\nTeléfono: 3001234567\nNombre de la mascota: Toby\nRaza: Shih Tzu\nEs un perro macho pequeño\nServicio: Baño\nObservaciones: sin perfumes';
function fixture(t,{plans,photo,time=instant('2026-12-16','08:00')}={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-hard-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const sent=[];let clock=time,n=0,plan=null;
 const intelligence={enabled:()=>true,autonomousEnabled:k=>k==='pet',noteRoute(){},noteEvent(){},
  autonomousTurn:async(k,payload)=>payload.results.length?{tool:'reply',args:{text:'Listo'}}:plan};
 const p=createPet({dir,now:()=>clock,agentOnly:true,intelligence,downloadPhoto:photo,sendMessage:async(_,j,x)=>{sent.push(x);return {key:{id:'o'+sent.length}};}});
 p.admin({action:'settings',settings:{...defaults,enabled:true}});
 const say=(text,message={conversation:text})=>p.handle({key:{remoteJid:jid,id:'m'+ ++n},message},{},text);
 const read=()=>JSON.parse(fs.readFileSync(path.join(dir,'agenda.json')));
 return {dir,p,sent,say,read,setPlan:x=>{plan=x;},advance:ms=>{clock+=ms;}};
}
test('PET schemas: bad arguments are rejected and valid ones pass',()=>{
 assert.equal(validateArgs('update_draft',{date:'2026-12-28',hour:'10:00',members:[{index:0,service:'Baño',quotes:{service:'baño'}}]}),null);
 for(const bad of [{date:'28/12'},{hour:'3pm'},{count:0},{count:9},{members:[{index:7}]},{members:[{index:0,species:'bird'}]},{members:[{index:0,x:1}]},{unknown:1}])assert.ok(validateArgs('update_draft',bad),JSON.stringify(bad));
 assert.ok(validateArgs('business_info',{}));assert.ok(validateArgs('business_info',{topic:'secretos'}));assert.equal(validateArgs('business_info',{topic:'hours'}),null);
 assert.ok(validateArgs('availability',{}));assert.ok(validateArgs('confirm',{x:1}));assert.equal(validateArgs('unknown_tool',{a:1}),null);
 const f=responseFormat(['reply','confirm','nope']);assert.equal(f.json_schema.strict,true);assert.deepEqual(f.json_schema.schema.anyOf.map(b=>b.properties.tool.enum[0]),['reply','confirm']);assert.ok(Object.keys(SCHEMAS).length>15);
});
test('PET live: a date and hour in free wording are accepted and flagged for the customer to verify',async t=>{
 const f=fixture(t);f.setPlan({tool:'update_draft',args:{date:'2026-12-28',hour:'10:00'}});
 await f.say('Quiero cita para el 28 a las 10 de la mañana');
 const d=f.read().drafts[jid];assert.equal(d.date,'2026-12-28');assert.equal(d.hour,'10:00');assert.equal(d.scheduleFromModel,true);
 f.setPlan({tool:'update_draft',args:{date:'2020-01-01'}});await f.say('mejor otro día');
 assert.equal(f.read().drafts[jid].date,'2026-12-28');
});
test('PET live: invented species/sex are rejected, quoted ones are accepted',async t=>{
 const f=fixture(t);f.setPlan({tool:'update_draft',args:{count:1,members:[{index:0,species:'cat',sex:'F'}]}});
 await f.say('Quiero agendar para mi mascota');
 assert.equal(f.read().drafts[jid]?.members?.[0]?.species,undefined);
 f.setPlan({tool:'update_draft',args:{count:1,members:[{index:0,species:'cat',sex:'F',quotes:{species:'gatita',sex:'gatita'}}]}});
 await f.say('es una gatita');
 const m=f.read().drafts[jid].members[0];assert.equal(m.species,'cat');assert.equal(m.sex,'F');
 f.setPlan({tool:'update_draft',args:{members:[{index:0,size:'Grande',quotes:{size:'enorme'}}]}});
 await f.say('es una gatita');
 assert.notEqual(f.read().drafts[jid].members[0].size,'Grande');
});
test('PET handoff is not silent forever: notice once, resume after 3 hours, staff chats never resume',async t=>{
 const f=fixture(t);f.setPlan({tool:'handoff',args:{}});await f.say('quiero hablar con una persona');
 assert.equal(f.read().inbox[jid].manual,true);assert.equal(f.read().inbox[jid].manualBy,'bot');
 f.setPlan({tool:'reply',args:{text:'Hola de nuevo'}});
 const n0=f.sent.length;await f.say('¿hola?');assert.equal(f.sent.length,n0+1);assert.match(f.sent.at(-1),/Un encargado te responderá/);
 await f.say('¿sigues ahí?');assert.equal(f.sent.length,n0+1);
 f.advance(3*60*60*1000+1000);await f.say('hola, tengo una pregunta');
 assert.equal(f.read().inbox[jid].manual,false);assert.equal(f.sent.at(-1),'Hola de nuevo');
 f.p.admin({action:'inboxMode',id:jid,manual:true});assert.equal(f.read().inbox[jid].manualBy,'staff');
 f.advance(10*60*60*1000);const n1=f.sent.length;await f.say('hola');assert.equal(f.sent.length,n1);assert.equal(f.read().inbox[jid].manual,true);
});
test('PET live: voice notes keep the bot active and flag the chat; a large JPEG photo is stored',async t=>{
 const big=Buffer.concat([Buffer.from([255,216,255]),Buffer.alloc(1500000,7),Buffer.from([255,217])]);
 const f=fixture(t,{photo:async(m,s,limit)=>{assert.equal(limit,5000000);return big;}});
 await f.say('',{audioMessage:{}});
 assert.equal(f.read().inbox[jid].manual,false);assert.match(f.read().inbox[jid].attentionReason,/Nota de voz/);assert.match(f.sent.at(-1),/por escrito/);
 f.setPlan({tool:'update_draft',args:{count:1,members:[{index:0}]}});await f.say(initial+'\nMañana a las 3 de la tarde');
 f.setPlan({tool:'attach_photo',args:{index:0}});await f.say('',{imageMessage:{}});
 const m=f.read().drafts[jid].members[0];assert.ok(m.photo);assert.ok(fs.existsSync(path.join(f.dir,'photos',m.photo)));
});
test('PET live: decline_proposal clears any pending proposal and rejections are logged redacted',async t=>{
 const f=fixture(t);f.p.admin({action:'saveProduct',name:'Champú',price:20000,stock:5});
 f.setPlan({tool:'review_product_purchase',args:{ref:0,quantity:2}});await f.say('quiero 2 champú');
 assert.ok(f.read().autonomousSessions[jid].pending);
 f.setPlan({tool:'decline_proposal',args:{}});await f.say('mejor no, gracias');
 assert.equal(f.read().autonomousSessions[jid].pending,undefined);
 f.setPlan({tool:'availability',args:{date:'28/12'}});await f.say('mi cel es 3001234567, ¿hay cupo el 28/12?');
 const rows=fs.readFileSync(path.join(f.dir,'rejections.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
 const row=rows.find(r=>r.tool==='availability');assert.ok(row);assert.match(row.error,/formato inválido/);assert.ok(!JSON.stringify(row).includes('3001234567'));
});
test('PET live: three failed turns in a row hand the chat to a person',async t=>{
 const f=fixture(t);f.setPlan({tool:'availability',args:{date:'mañana'}});
 for(let i=0;i<3;i++)await f.say('¿hay cupo mañana? '+i);
 assert.equal(f.read().inbox[jid].manual,true);assert.match(f.sent.at(-1),/encargado/i);
});
function setup(extra,fetcher){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'pet-strict-')),dir=path.join(home,'.tars-intelligence');fs.mkdirSync(dir);
 fs.writeFileSync(path.join(dir,'config.json'),JSON.stringify({enabled:true,freePlanConfirmed:true,account:'a'.repeat(32),token:'b'.repeat(40),...extra}),{mode:0o600});
 return createIntelligence({home,fetcher});
}
test('PET strict output: off by default, sent when configured, falls back once on HTTP 400',async()=>{
 const scope=jid,payload={message:'hola',history:[],state:{},tools:{reply:'r',confirm:'c'},results:[]};
 const ok=x=>({ok:true,status:200,json:async()=>({choices:[{message:{content:x}}]})}),good='{"tool":"reply","args":{"text":"Hola"}}';
 let seen=[];let ai=setup({},async(u,o)=>{seen.push(JSON.parse(o.body).response_format);return ok(good);});
 assert.equal((await ai.autonomousTurn('pet',payload,{scope})).tool,'reply');assert.deepEqual(seen,[undefined]);
 seen=[];ai=setup({strictSchema:true},async(u,o)=>{seen.push(JSON.parse(o.body).response_format);return ok(good);});
 await ai.autonomousTurn('pet',payload,{scope});assert.equal(seen[0].type,'json_schema');
 seen=[];ai=setup({strictSchema:true},async(u,o)=>{const f=JSON.parse(o.body).response_format;seen.push(!!f);return f?{ok:false,status:400}:ok(good);});
 assert.equal((await ai.autonomousTurn('pet',payload,{scope})).tool,'reply');assert.deepEqual(seen,[true,false]);
 seen=[];await ai.autonomousTurn('pet',{...payload,message:'otra'},{scope});assert.deepEqual(seen,[false]);
});

