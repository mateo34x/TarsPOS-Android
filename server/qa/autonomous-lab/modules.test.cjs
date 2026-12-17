'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const exec=require('node:util').promisify(require('node:child_process').execFile);
const {openLedger}=require('./operation-ledger.cjs'),{runShadow}=require('./shadow-agent.cjs'),{createMetrics}=require('./task-metrics.cjs');
function database(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tars-ledger-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return path.join(dir,'ledger.sqlite');}
test('explicit provisioning; missing or empty database never silently resets',t=>{const file=database(t);assert.throws(()=>openLedger(file));fs.writeFileSync(file,'',{mode:0o600});assert.throws(()=>openLedger(file));assert.throws(()=>openLedger(file,{provision:true}));});
test('two processes, one claim; restart does not free the claim',async t=>{
 const file=database(t);openLedger(file,{provision:true}).close();
 const child="const db=require(process.argv[1]).openLedger(process.argv[2]);const r=db.claim(['pos','event-7','operation'],['v1','target']);process.stdout.write(r.dispatch?'winner':'blocked');";
 const launch=()=>exec(process.execPath,['-e',child,require.resolve('./operation-ledger.cjs'),file]);const pair=await Promise.all([launch(),launch()]);
 assert.deepEqual(pair.map(x=>x.stdout).sort(),['blocked','winner']);
 const db=openLedger(file);try{assert.deepEqual(db.claim(['pos','event-7','operation'],['v1','target']),{dispatch:false,state:'started',receipt:null});}finally{db.close();}
});
test('durable receipt, semantic conflict, owner and one settlement',t=>{
 const file=database(t),k=['pet','event-1','op'];let db=openLedger(file,{provision:true});try{const {ticket}=db.claim(k,['v1','A']);assert.throws(()=>db.settle({...ticket,owner:'other'},'done','ref'));db.settle(ticket,'done','ref');assert.throws(()=>db.settle(ticket,'done','ref2'));}finally{db.close();}
 db=openLedger(file);try{assert.deepEqual(db.claim(k,['v1','A']),{dispatch:false,state:'done',receipt:'ref'});assert.throws(()=>db.claim(k,['v1','B']),/conflict/);const x=db.claim(['pet','event-2','op'],['v1','A']);db.settle(x.ticket,'uncertain');assert.equal(db.claim(['pet','event-2','op'],['v1','A']).state,'uncertain');}finally{db.close();}
});
test('shadow never mutates snapshot or exposes arguments or replies',async()=>{
 const snapshot={stage:'initial'};const r=await runShadow({snapshot,catalog:{write:{kind:'write',result:{ok:true}},reply:{kind:'reply'}},plan:async dto=>{dto.context.stage='changed';return dto.history.length?{tool:'reply',args:{text:'private'}}:{tool:'write',args:{private:'secret'}};}});
 assert.deepEqual(snapshot,{stage:'initial'});assert.deepEqual(r,{mode:'shadow',stop:'would_reply',trace:[{tool:'write',kind:'write'},{tool:'reply',kind:'reply'}]});
});
test('shadow blocks inherited tools and malformed args; bounded replay',async()=>{
 const o={snapshot:{},catalog:{lookup:{kind:'read',result:[]}}};
 for(const p of [{tool:'constructor',args:{}},{tool:'lookup',args:[]}])assert.equal((await runShadow({...o,plan:async()=>p})).stop,'unauthorized_or_invalid');
 const r=await runShadow({...o,maxSteps:2,plan:async()=>({tool:'lookup',args:{}})});assert.equal(r.stop,'step_limit');assert.equal(r.trace.length,2);
});
test('metrics count tasks, unknown usage, percentiles and isolated windows',()=>{
 let now=0;const m=createMetrics({capacity:20,clock:()=>now});
 for(let i=1;i<=20;i++){const t=m.start('live');t.modelCall()(3,2);t.modelCall();t.tool('lookup');now+=i;t.end(i===20?'uncertain':'success');assert.throws(()=>t.end('success'));}
 for(let i=0;i<30;i++){const t=m.start('shadow');now+=500;t.end('failed');}
 const s=m.summary('live');assert.equal(s.tasks,20);assert.equal(s.successRate,19/20);assert.equal(s.p50ms,10);assert.equal(s.p95ms,19);assert.equal(s.modelCalls,40);assert.equal(s.callsWithoutUsage,20);assert.equal(s.knownInputTokens,60);assert.equal(s.knownOutputTokens,40);assert.deepEqual(s.tools,{lookup:20});assert.equal(m.summary('shadow').tasks,20);
});
