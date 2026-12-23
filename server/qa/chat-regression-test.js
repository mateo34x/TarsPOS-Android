'use strict';
// Regression for the real WhatsApp test of 2026-12-22: one-line contact data, merge, re-review and provider failures.
const assert=require('node:assert/strict'),{test}=require('node:test'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {randomUUID}=require('node:crypto');
const {createPOS}=require('../commercial/commercial');
const {createIntelligence}=require('../commercial/intelligence');
const customer='10000000001@lid',owner='10000000003@s.whatsapp.net';
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tars-chat-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const messages=[];let plan=null,calls=0;
 const socket={user:{id:owner},async sendMessage(jid,{text}){messages.push({jid,text});return {key:{id:randomUUID()}};}};
 const intelligence={enabled:()=>true,autonomousEnabled:()=>true,agentTurn:()=>assert.fail('legacy'),noteRoute(){},noteEvent(){},
  autonomousTurn:async(k,p)=>{calls++;return p.results.length?{tool:'reply',args:{text:'Listo'}}:(typeof plan==='function'?plan(p):plan);}};
 const file=path.join(root,'orders.json');
 const read=()=>JSON.parse(fs.readFileSync(file,'utf8')),write=db=>fs.writeFileSync(file,JSON.stringify(db),{mode:0o600});
 const make=()=>createPOS({dir:root,print:async()=>{},quote:async()=>null,agentOnly:true,intelligence});
 let pos=make();
 const say=(text)=>pos.handle({key:{remoteJid:customer,fromMe:false,id:randomUUID()},message:{conversation:text},messageTimestamp:Math.floor(Date.now()/1000)},socket,text);
 return {root,read,write,messages,say,setPlan:x=>{plan=x;},calls:()=>calls,reload:()=>{pos=make();},async start(){
  await pos.appAction(socket,{action:'enabled',value:true},false,'qa');
  plan={tool:'update_draft',args:{items:[{i:0,q:1},{i:1,q:1}],delivery:'delivery'}};
  await say('Quiero un arroz paisa personal y una media a domicilio');
  const db=read(),id=db.active[customer];return id;},
  draft:()=>{const db=read();return db.whatsappDrafts?.[db.active[customer]];}};
}
test('one line with address, phone and name is split by the model and copied from the message',async t=>{
 const f=fixture(t);await f.start();
 f.setPlan({tool:'update_draft',args:{address:'Mz A cs 22',phone:'3107996853',name:'Mateo'}});
 await f.say('Mz A cs 22 3107996853 Mateo');
 const d=f.draft();assert.equal(d.address,'Mz A cs 22');assert.equal(d.recipientPhone,'3107996853');assert.equal(d.recipientName,'Mateo');
});
test('several lines in any order are understood',async t=>{
 const f=fixture(t);await f.start();
 f.setPlan({tool:'update_draft',args:{phone:'3107896853',name:'Mateo'}});await f.say('3107896853\nMateo');
 f.setPlan({tool:'update_draft',args:{address:'Calle 110 11-36'}});await f.say('Calle 110 11-36');
 const d=f.draft();assert.equal(d.recipientPhone,'3107896853');assert.equal(d.recipientName,'Mateo');assert.equal(d.address,'Calle 110 11-36');
});
test('invented or mismatched values are rejected and nothing is overwritten',async t=>{
 const f=fixture(t);await f.start();
 f.setPlan({tool:'update_draft',args:{address:'Mz A cs 22',phone:'3107996853',name:'Mateo'}});await f.say('Mz A cs 22 3107996853 Mateo');
 const before=JSON.stringify(f.draft());
 for(const [args,msg] of [[{name:'Carlos'},'Mz B cs 5 3001112222 Mateo'],[{phone:'3000000000'},'mi cel es 3001112222 gracias Mateo'],[{address:'Mz B cs 5 3001112222'},'Mz B cs 5 3001112222 Ana'],[{address:'Barrio Inventado'},'ok']]){
  f.setPlan({tool:'update_draft',args});await f.say(msg);assert.equal(JSON.stringify(f.draft()),before,JSON.stringify(args));
 }
});
test('merge: new data is added and existing data is kept until the customer corrects it',async t=>{
 const f=fixture(t);await f.start();
 f.setPlan({tool:'update_draft',args:{address:'Mz A cs 22',name:'Mateo'}});await f.say('Mz A cs 22 Mateo');
 assert.equal(f.draft().recipientPhone,undefined);
 f.setPlan({tool:'update_draft',args:{phone:'3107996853'}});await f.say('3107996853');
 const d=f.draft();assert.equal(d.address,'Mz A cs 22');assert.equal(d.recipientName,'Mateo');assert.equal(d.recipientPhone,'3107996853');
 f.setPlan({tool:'update_draft',args:{phone:'3101112233'}});await f.say('perdón mi número es 3101112233');
 assert.equal(f.draft().recipientPhone,'3101112233');assert.equal(f.draft().recipientName,'Mateo');
});
test('local fallback splits an embedded line even if the model sends no personal fields',async t=>{
 const f=fixture(t);await f.start();
 f.setPlan({tool:'update_draft',args:{}});await f.say('Mz A cs 22 3107996853 Mateo');
 const d=f.draft();assert.equal(d.address,'Mz A cs 22');assert.equal(d.recipientPhone,'3107996853');assert.equal(d.recipientName,'Mateo');
});
test('safety net: a bare phone is saved by the server even if the model only replies',async t=>{
 const f=fixture(t);await f.start();
 f.setPlan({tool:'update_draft',args:{address:'Mz A cs 22',name:'Mateo'}});await f.say('Mz A cs 22 Mateo');
 let seen;f.setPlan(p=>{seen=p.state.justSaved;return {tool:'reply',args:{text:'Gracias'}};});
 await f.say('3107996853');
 assert.equal(f.draft().recipientPhone,'3107996853');assert.deepEqual(seen,['phone']);
});
test('after a review, changing the cart shows the updated review at once',async t=>{
 const f=fixture(t);await f.start();
 const db=f.read(),id=db.active[customer],d=db.whatsappDrafts[id];
 Object.assign(d,{delivery:'pickup',payment:'cash',recipientName:'Mateo',recipientPhone:'3107996853',stage:'accept_total',reviewReady:true});f.write(db);f.reload();
 f.setPlan({tool:'update_draft',args:{items:[{i:0,q:1}]}});await f.say('quiero quitar la media, solo el personal por favor');
 const x=f.draft();assert.equal(x.items.length,1);assert.equal(x.stage,'accept_total');
 assert.match(f.messages.at(-1).text,/Arroz paisa personal/);assert.doesNotMatch(f.messages.at(-1).text,/Continuemos con la revisión/);
});
test('when the AI fails, the open request is kept and the missing data is asked again',async t=>{
 const f=fixture(t);await f.start();
 f.setPlan(null);await f.say('hola, sigo aquí');
 assert.match(f.messages.at(-1).text,/sigue abierta/);assert.ok(f.draft());
});
function ai(extra,fetcher,now){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'tars-prov-')),dir=path.join(home,'.tars-intelligence');fs.mkdirSync(dir);
 fs.writeFileSync(path.join(dir,'config.json'),JSON.stringify({enabled:true,freePlanConfirmed:true,account:'a'.repeat(32),token:'b'.repeat(40),...extra}),{mode:0o600});
 return createIntelligence({home,fetcher,now});
}
const payload={message:'Mz A cs 22 3107996853 Mateo',history:[{role:'user',text:'mi cel 3101112233'}],state:{},tools:{reply:'r'},results:[]};
const scope='573001234567@s.whatsapp.net',good={ok:true,status:200,json:async()=>({choices:[{message:{content:'{"tool":"reply","args":{"text":"Hola"}}'}}]})};
test('one provider failure does not switch the assistant off; two in a row pause it briefly and it recovers',async()=>{
 let clock=Date.UTC(2026,11,22,15),mode='fail';
 const x=ai({},async()=>{if(mode==='fail')throw Object.assign(new Error('timeout'),{name:'TimeoutError'});return good;},()=>clock);
 assert.equal(await x.autonomousTurn('pos',payload,{scope}),null);assert.equal(x.autonomousEnabled('pos'),true);
 assert.equal(await x.autonomousTurn('pos',payload,{scope}),null);assert.equal(x.autonomousEnabled('pos'),false);
 clock+=21000;assert.equal(x.autonomousEnabled('pos'),true);mode='ok';
 assert.equal((await x.autonomousTurn('pos',payload,{scope})).tool,'reply');
 mode='fail';assert.equal(await x.autonomousTurn('pos',payload,{scope}),null);assert.equal(x.autonomousEnabled('pos'),true);
});
test('option B: the model reads the complete message by default; redaction can be switched back on',async()=>{
 const bodies=[];const f=async(u,o)=>{bodies.push(JSON.parse(o.body).messages[1].content);return good;};
 await ai({},f).autonomousTurn('pos',payload,{scope});
 assert.match(bodies[0],/3107996853/);assert.match(bodies[0],/3101112233/);
 await ai({redactPersonalData:true},f).autonomousTurn('pos',payload,{scope});
 assert.doesNotMatch(bodies[1],/3107996853/);assert.match(bodies[1],/dato privado/);
});

