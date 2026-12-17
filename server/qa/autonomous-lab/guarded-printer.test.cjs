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
test('PET actual receipt path uses protected transport; a stale business snapshot cannot dispatch same initial receipt again',async t=>{
 const {createPet,instant}=require('../../commercial/pet');const {file,dir}=fixture(t);const businessDir=path.join(dir,'business'),now=instant('2026-12-15','08:00');let ledger=openLedger(file),calls=0;
 const options={business:'synthetic-pet',kind:'pet',transport:async()=>{calls++;}};
 try{
  createPet({dir:businessDir,now:()=>now});const agenda=path.join(businessDir,'agenda.json'),db=JSON.parse(fs.readFileSync(agenda));db.appointments.A={id:'A',date:'2026-12-15',start:now,end:now+5400000,status:'completed',price:50000,minutes:90,jid:'10000000001@lid',owner:'Test',pet:'Luna',service:'Baño'};fs.writeFileSync(agenda,JSON.stringify(db));
  const old=fs.readFileSync(agenda);const make=()=>createPet({dir:businessDir,now:()=>now,printReceipt:guardedPrinter({...options,ledger})});
  await make().admin({action:'print',id:'A'});assert.equal(calls,1);ledger.close();ledger=openLedger(file);
  fs.writeFileSync(agenda,old);await make().admin({action:'print',id:'A'});assert.equal(calls,1);assert.equal(JSON.parse(fs.readFileSync(agenda)).appointments.A.printStatus,'sent');
 }finally{ledger.close();}
});
