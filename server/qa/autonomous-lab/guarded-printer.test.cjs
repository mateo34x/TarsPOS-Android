'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {openLedger}=require('./operation-ledger.cjs'),{guardedPrinter}=require('./guarded-printer.cjs');
function fixture(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tars-guarded-print-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const file=path.join(dir,'ledger.sqlite');openLedger(file,{provision:true}).close();return {file,dir};}
test('concurrent duplicate is blocked while original is in flight; receipt is replayed after restart',async t=>{
 const {file}=fixture(t),a=openLedger(file),b=openLedger(file);let entered,release,calls=0;
 const inside=new Promise(r=>entered=r),barrier=new Promise(r=>release=r);
 const options={business:'synthetic',kind:'pos',transport:async()=>{calls++;entered();await barrier;}},bytes=Buffer.from('synthetic ticket'),meta={kind:'order',id:'0001'};
 try{const first=guardedPrinter({...options,ledger:a})(bytes,meta);await inside;
  await assert.rejects(guardedPrinter({...options,ledger:b})(bytes,meta),/unresolved/);release();await first;assert.equal(calls,1);
 }finally{release();a.close();b.close();}
 const reopened=openLedger(file);try{const print=guardedPrinter({...options,ledger:reopened});assert.equal((await print(bytes,meta)).replayed,true);assert.equal(calls,1);await assert.rejects(print(Buffer.from('changed'),meta),/conflict/);assert.equal(calls,1);}finally{reopened.close();}
});
test('effect followed by exception is not retried after reopening; another order can print',async t=>{
 const {file}=fixture(t);let calls=0,ledger=openLedger(file),bytes=Buffer.from('ticket');const options={business:'synthetic',kind:'pet',transport:async()=>{calls++;throw Error('lost response');}};
 try{await assert.rejects(guardedPrinter({...options,ledger})(bytes,{kind:'pet',id:'A'}),/uncertain/);}finally{ledger.close();}
 ledger=openLedger(file);try{const print=guardedPrinter({...options,ledger,transport:async()=>{calls++;}});await assert.rejects(print(bytes,{kind:'pet',id:'A'}),/unresolved/);assert.equal(calls,1);await print(bytes,{kind:'pet',id:'B'});assert.equal(calls,2);await assert.rejects(print(bytes,{kind:'copy',id:'A'}),/initial receipt/);}finally{ledger.close();}
});
test('settlement failure never authorizes a second transport',async t=>{
 const {file}=fixture(t),ledger=openLedger(file);let calls=0;const bytes=Buffer.from('ticket'),meta={kind:'order',id:'0010'};
 const options={business:'synthetic',kind:'pos',transport:async()=>{calls++;}};
 try{const print=guardedPrinter({...options,ledger:{claim:ledger.claim,settle(){throw Error('disk error');}}});await assert.rejects(print(bytes,meta),/acknowledgement uncertain/);}finally{ledger.close();}
 const reopened=openLedger(file);try{await assert.rejects(guardedPrinter({...options,ledger:reopened})(bytes,meta),/unresolved/);assert.equal(calls,1);}finally{reopened.close();}
});
test('POS actual order confirmation calls protected printer once; duplicate message after restart never prints again',async t=>{
 const {createPOS}=require('../../commercial/commercial'),{file,dir}=fixture(t);let ledger=openLedger(file),calls=0;
 const businessDir=path.join(dir,'business');fs.mkdirSync(businessDir,{mode:0o700});const orderFile=path.join(businessDir,'orders.json');fs.writeFileSync(orderFile,JSON.stringify({enabled:true,next:1,orders:{},active:{},seen:[]}),{mode:0o600});
 const options={business:'synthetic-pos',kind:'pos',transport:async()=>{calls++;}};
 const intelligence={enabled:()=>true,agentTurn:async()=>({action:'DATA',message:'{{RESULT}}'})};
 const make=()=>createPOS({dir:businessDir,intelligence,print:guardedPrinter({...options,ledger}),quote:async()=>null});
 const jid='10000000001@lid',socket={user:{id:'10000000003@s.whatsapp.net'},async sendMessage(){return {key:{id:require('node:crypto').randomUUID()}};}};
 let pos=make();const send=(body,id)=>pos.handle({key:{remoteJid:jid,fromMe:false,id},message:{conversation:body},messageTimestamp:Math.floor(Date.now()/1000)},socket,body);
 try{
  await send('recoger','m1');await send('Pedido: una personal\nNombre: Cliente QA\nTeléfono: 3000000001\nPago: efectivo','m2');const old=fs.readFileSync(orderFile);await send('sí','m3');
  let orders=Object.values(JSON.parse(fs.readFileSync(orderFile)).orders);assert.equal(orders.length,1);assert.equal(orders[0].printStatus,'sent');assert.equal(calls,1);
  ledger.close();ledger=openLedger(file);pos=make();await send('sí','m3');assert.equal(calls,1);
  // Simulate an older business snapshot while keeping the more recent ledger.
  fs.writeFileSync(orderFile,old);pos=make();await send('sí','m3');assert.equal(calls,1);orders=Object.values(JSON.parse(fs.readFileSync(orderFile)).orders);assert.equal(orders.length,1);assert.ok(['sent','uncertain'].includes(orders[0].printStatus));
 }finally{ledger.close();}
});
