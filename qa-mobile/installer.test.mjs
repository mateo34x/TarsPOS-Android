import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';
import {spawn} from 'node:child_process';import {X509Certificate} from 'node:crypto';import {once} from 'node:events';import {setTimeout as sleep} from 'node:timers/promises';
import {install,startBackend,profile,registry,renewCertificate,stageRenew,activate,control} from './installer.mjs';
const candidates={pos:process.env.TARS_CANDIDATE_POS,pet:process.env.TARS_CANDIDATE_PET};
const read=(root,name='identity.json')=>JSON.parse(fs.readFileSync(path.join(root,name)));
const base=home=>path.join(home,'.tars-mobile-candidates');
function lab(t){const home=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'tars-v2-'));const svdir=path.join(home,'sv');fs.mkdirSync(svdir,{mode:0o700});t.after(()=>fs.rmSync(home,{recursive:true,force:true}));return {home,svdir}}
const enabled=!!candidates.pos&&!!candidates.pet;
test('two installed commercial candidates: authenticated API, isolated catalog and agenda, read-only control, no production changes', {skip:!enabled,timeout:25000},async t=>{
 const l=lab(t),existing=path.join(l.svdir,'tars-pet-runtime');fs.mkdirSync(existing);fs.writeFileSync(path.join(existing,'down'),'preserve');
 const services=[],identities=[];
 try{
 for(const product of ['pos','pet']){
  const opts={...l,product,checkout:candidates[product]};assert.equal(await install(opts),true);assert.equal(await install(opts),false);
  const root=path.join(base(l.home),product),service=path.join(root,'service'),a=read(root);identities.push(a);
  assert.ok(new X509Certificate(a.cert).keyUsage?.includes('1.3.6.1.5.5.7.3.1'));
  assert.equal(fs.statSync(path.join(root,'identity.json')).mode&0o777,0o600);
  assert.ok(fs.existsSync(path.join(service,'down')));assert.equal(profile(a).product,product);
  assert.ok(!JSON.stringify(registry(a)).includes(a.cfg.key));
  const b=await startBackend(service,root,product,a);services.push(b);
  const url='http://127.0.0.1:'+b.port;
  const req=(route,auth=a.clientKey,body)=>fetch(url+route,{headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json'},method:body?'POST':'GET',body:body?JSON.stringify(body):undefined});
  assert.equal((await req('/api/server-control?mode=test','0'.repeat(64))).status,401);
  const own=await req('/api/server-control?mode=test');assert.equal(own.status,200);assert.equal((await own.json()).product,product);
  assert.equal((await req('/api/server-control?mode=test',a.clientKey,{action:'stop'})).status,405);
  if(product==='pos'){
   const first=await req('/api/dashboard?mode=test');assert.equal(first.status,200);assert.ok(Object.hasOwn(await first.json(),'catalogRevision'));
   const add=await req('/api/action?mode=real',a.clientKey,{action:'catalog',operation:'add',revision:0,name:'QA Soda',price:3000});assert.equal(add.status,200);
   const board=await (await req('/api/dashboard?mode=test')).json();assert.match(JSON.stringify(board),/QA Soda/);
  }else{
   const agenda=await req('/api/pet-agenda?mode=test',a.clientKey,{action:'management'});assert.equal(agenda.status,200);assert.match(JSON.stringify(await agenda.json()),/owners/);
   assert.equal((await req('/api/server-control?mode=test',identities[0].clientKey)).status,401);
  }
 }
 assert.notEqual(identities[0].cfg.id,identities[1].cfg.id);assert.notEqual(identities[0].clientKey,identities[1].clientKey);
 assert.equal(fs.readFileSync(path.join(existing,'down'),'utf8'),'preserve');
 }finally{for(const b of services){b.stop();await b.exit}}
});
test('rotation is staged, failed registration leaves original, confirmed rotation atomically replaces credentials and keeps data', {skip:!enabled||!process.env.TARS_RUNSV,timeout:25000},async t=>{
 const l=lab(t),opts={...l,product:'pos',checkout:candidates.pos};await install(opts);
 const root=path.join(base(l.home),'pos'),service=path.join(root,'service');let old=read(root);
 const b=await startBackend(service,root,'pos',old);b.stop();await b.exit;
 const file=path.join(root,'data','business.json'),before=fs.readFileSync(file);
 const runsv=spawn(process.env.TARS_RUNSV,[service],{stdio:'ignore'}),exit=once(runsv,'exit');
 try{
 for(let i=0;i<50;i++){try{if(control(opts,'status').startsWith('down:'))break}catch{}await sleep(100)}
 const oldCertificate=old.cert,oldKey=old.clientKey,oldID=old.cfg.id;
 const renewedProfile=await renewCertificate(opts);old=read(root);
 assert.notEqual(old.cert,oldCertificate);assert.equal(old.clientKey,oldKey);assert.equal(old.cfg.id,oldID);
 assert.ok(new X509Certificate(old.cert).keyUsage?.includes('1.3.6.1.5.5.7.3.1'));
 assert.equal(renewedProfile.key,old.clientKey);assert.equal(renewedProfile.url.includes(old.cfg.id),true);
 const pendingRegistry=await stageRenew(opts),pending=read(root,'pending.json');
 assert.equal(Object.keys(pendingRegistry)[0],pending.cfg.id);assert.notEqual(pending.cfg.id,old.cfg.id);assert.notEqual(pending.clientKey,old.clientKey);
 assert.deepEqual(await stageRenew(opts),pendingRegistry);
 await assert.rejects(activate({...opts,verifyPending:async()=>{throw Error('registration rejected')}}));
 assert.deepEqual(read(root),old);assert.deepEqual(read(root,'pending.json'),pending);
 await activate({...opts,verifyPending:async a=>assert.equal(a.cfg.id,pending.cfg.id)});
 assert.deepEqual(read(root),pending);assert.ok(!fs.existsSync(path.join(root,'pending.json')));
 assert.deepEqual(fs.readFileSync(file),before);assert.ok(control(opts,'status').startsWith('down:'));
 const next=await startBackend(service,root,'pos',pending);
 try{assert.equal((await fetch('http://127.0.0.1:'+next.port+'/api/server-control?mode=test',{headers:{Authorization:'Bearer '+old.clientKey}})).status,401);
 assert.equal((await fetch('http://127.0.0.1:'+next.port+'/api/server-control?mode=test',{headers:{Authorization:'Bearer '+pending.clientKey}})).status,200);}
 finally{next.stop();await next.exit}
 }finally{if(runsv.exitCode===null)runsv.kill('SIGTERM');await exit}
});
