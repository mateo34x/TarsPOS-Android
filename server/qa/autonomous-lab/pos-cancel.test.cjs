'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createPOS}=require('../../commercial/commercial');
function fixture(t,patch={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pos-cancel-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const file=path.join(dir,'orders.json'),jid='10000000001@lid',other='10000000002@lid';let seq=0,prints=0;const replies=[];
 const row=(id,chat)=>({id,chat,test:false,source:'whatsapp',stage:'confirmed',fulfillment:'preparing',delivery:'pickup',payment:'cash',items:[{i:0,q:1}],deliveryFee:0,createdAt:Date.now(),confirmedAt:Date.now(),printStatus:'sent'});
 fs.writeFileSync(file,JSON.stringify({enabled:true,next:3,orders:{'0001':{...row('0001',jid),...patch},'0002':row('0002',other)},active:{},seen:[]}),{mode:0o600});
 const intelligence={enabled:()=>true,autonomousTurn:async()=>assert.fail('Exact cancellation must not call AI')};
 const make=()=>createPOS({dir,intelligence,agentOnly:true,autonomousLab:true,print:async()=>{prints++;}});
 let bot=make();const sock={user:{id:'10000000009@lid'},async sendMessage(j,c){if(j===jid)replies.push(c.text);return {key:{id:'out-'+ ++seq}};}};
 return {jid,replies,read:()=>JSON.parse(fs.readFileSync(file)),restart(){bot=make();},send:(body,id='in-'+ ++seq,quote)=>bot.handle({key:{remoteJid:jid,id,fromMe:false},message:quote?{extendedTextMessage:{text:body,contextInfo:{stanzaId:quote}}}:{conversation:body},messageTimestamp:Math.floor(Date.now()/1000)},sock,body),prints:()=>prints};
}
test('owned unpaid order requires explicit confirmation; restart and duplicate confirmation are safe',async t=>{
 const f=fixture(t);await f.send('Quiero cancelar mi pedido');assert.equal(f.read().orders['0001'].stage,'confirmed');const p=f.read().autonomousSessions[f.jid].cancelProposal;assert.ok(p.offerId);
 f.restart();await f.send('Sí, confirmo','wrong','different-offer');assert.equal(f.read().orders['0001'].stage,'confirmed');
 await f.send('Sí, confirmo','valid',p.offerId);assert.equal(f.read().orders['0001'].stage,'cancelled');assert.equal(f.read().orders['0002'].stage,'confirmed');assert.equal(f.prints(),0);
 f.restart();await f.send('Sí, confirmo','valid',p.offerId);assert.equal(f.read().orders['0001'].appHistory.length,1);
});
test('paid order and unrelated order cannot be cancelled by agent',async t=>{
 const f=fixture(t,{payment:'transfer',verified:true});await f.send('Quiero cancelar el pedido 0002');assert.equal(f.read().orders['0002'].stage,'confirmed');
 await f.send('Quiero cancelar mi pedido');assert.equal(f.read().orders['0001'].stage,'confirmed');assert.ok(f.read().humanChats[f.jid]);assert.equal(f.read().autonomousSessions[f.jid].cancelProposal,undefined);assert.equal(f.prints(),0);
});

test('human handoff remains authoritative in autonomous laboratory',async t=>{const f=fixture(t,{payment:'transfer',verified:true});await f.send('Quiero cancelar mi pedido');assert.ok(f.read().humanChats[f.jid]);await f.send('Necesito hablar con el encargado');assert.equal(f.read().orders['0001'].stage,'confirmed');assert.ok(f.read().humanChats[f.jid]);assert.equal(f.prints(),0);});
