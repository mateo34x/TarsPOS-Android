'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createPet,instant,defaults}=require('../../commercial/pet');
function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pet-purchase-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const now=instant('2026-12-16','08:00'),jid='10000000001@lid',replies=[];let seq=0;
 const intelligence={enabled:()=>true,autonomousTurn:async()=>assert.fail('Exact purchase must not call AI')};
 const make=()=>createPet({dir,now:()=>now,intelligence,agentOnly:true,autonomousLab:true,sendMessage:async(_,j,text)=>{replies.push({j,text});return {key:{id:'out-'+ ++seq}};}});
 let bot=make();bot.admin({action:'settings',settings:{...defaults,enabled:true}});const productId=bot.admin({action:'saveProduct',name:'Champú suave',price:20000,stock:3}).productId;
 const read=()=>JSON.parse(fs.readFileSync(path.join(dir,'agenda.json')));
 return {jid,replies,productId,read,get bot(){return bot;},restart(){bot=make();},send:(body,id='in-'+ ++seq)=>bot.handle({key:{remoteJid:jid,id},message:{conversation:body},messageTimestamp:Math.floor(now/1000)},{},body)};
}
test('purchase proposal persists, confirmation creates only staff request, replay does not duplicate or charge',async t=>{
 const f=fixture(t);await f.send('Quiero comprar 2 unidades de champú suave');
 assert.equal(f.read().autonomousSessions[f.jid].pending.kind,'product_purchase');assert.match(f.replies.at(-1).text,/40.000/);assert.equal(f.read().products[f.productId].stock,3);
 f.restart();await f.send('Sí, confirmo','confirmation');let db=f.read(),request=db.inbox[f.jid].productPurchase;assert.equal(request.quantity,2);assert.equal(request.total,40000);assert.equal(request.status,'staff_review');assert.equal(db.products[f.productId].stock,3);assert.equal(Object.keys(db.cash.sales).length,0);assert.equal(db.inbox[f.jid].needsAttention,true);
 assert.equal(f.bot.admin({action:'inboxThread',id:f.jid}).productPurchase.id,request.id);
 f.restart();await f.send('Sí, confirmo','confirmation');assert.equal(f.read().inbox[f.jid].productPurchase.id,request.id);
});
test('inventory and price changes invalidate outstanding quote, insufficient stock cannot create proposal',async t=>{
 const f=fixture(t);await f.send('Quiero comprar 4 unidades de champú suave');assert.equal(f.read().autonomousSessions[f.jid]?.pending,undefined);
 await f.send('Quiero comprar 2 unidades de champú suave');let p=f.read().products[f.productId];f.bot.admin({action:'saveProduct',productId:p.id,revision:p.revision,name:p.name,price:21000,stock:1});
 await f.send('Sí, confirmo');const db=f.read();assert.equal(db.inbox[f.jid].productPurchase,undefined);assert.equal(db.autonomousSessions[f.jid].pending,undefined);assert.equal(db.products[f.productId].stock,1);assert.equal(Object.keys(db.cash.sales).length,0);
});
