import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn,execFileSync} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import {once} from 'node:events';
import {storeConfig} from './mobile-installer-storage.mjs';
import {installService,serviceAction,clientProfile} from './mobile-installer-service.mjs';
const pos={environment:'qa',product:'pos',origin:'https://tars-mobile-qa.mateo15rg.workers.dev',id:'00000000-0000-4000-8000-000000000001',key:'a'.repeat(64)};
const pet={...pos,product:'pet',id:'00000000-0000-4000-8000-000000000002',key:'b'.repeat(64)};
function lab(t){
 const home=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'tars-service-')),svdir=path.join(home,'sv');
 fs.mkdirSync(svdir,{mode:0o700});t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 const expires=Date.now()+60000;
 storeConfig(home,{...pos,expires});storeConfig(home,{...pet,expires});
 return {home,svdir};
}
function setup(t,product='pos'){
 const scope={...lab(t),product};assert.equal(installService(scope),true);return scope;
}
const installed=s=>path.join(s.home,'.tars-mobile-qa',s.product,'service');
const link=s=>path.join(s.svdir,'tars-mobile-qa-'+s.product);
test('install POS/PET independently, disabled, without touching existing runtime',t=>{
 const l=lab(t);
 const existing=path.join(l.svdir,'tars-pet-runtime');
 fs.mkdirSync(existing);fs.writeFileSync(path.join(existing,'down'),'preserve');
 for(const product of ['pos','pet']){
  const s={...l,product};assert.equal(installService(s),true);assert.equal(installService(s),false);
  assert.equal(fs.readlinkSync(link(s)),installed(s));assert.ok(fs.existsSync(path.join(installed(s),'down')));
  const profile=clientProfile(s.home,product);
  assert.equal(profile.product,product);assert.match(profile.key,/^[a-f0-9]{64}$/);assert.notEqual(profile.key,product==='pos'?pos.key:pet.key);
  assert.ok(!JSON.stringify(profile).includes(product==='pos'?pos.key:pet.key));
 }
 assert.equal(fs.readFileSync(path.join(existing,'down'),'utf8'),'preserve');
 assert.notEqual(clientProfile(l.home,'pos').key,clientProfile(l.home,'pet').key);
});
test('refuses foreign service and leaves its file intact',t=>{
 const s={...lab(t),product:'pos'};fs.mkdirSync(link(s));fs.writeFileSync(path.join(link(s),'sentinel'),'keep');
 assert.throws(()=>installService(s),/foreign/);assert.equal(fs.readFileSync(path.join(link(s),'sentinel'),'utf8'),'keep');
});
test('rejects modified service or changed binding',t=>{
 const s=setup(t);fs.appendFileSync(path.join(installed(s),'run'),'\n#changed');
 assert.throws(()=>installService(s),/integrity/);assert.throws(()=>clientProfile(s.home,'pos'),/integrity/);
});
test('refuses a new agent key under an existing identity',t=>{
 const s=setup(t),cfg=path.join(s.home,'.tars-mobile-qa','pos','config.json');
 const raw=JSON.parse(fs.readFileSync(cfg));fs.writeFileSync(cfg,JSON.stringify({...raw,key:'e'.repeat(64)}));
 assert.throws(()=>installService(s),/reprovision/);assert.throws(()=>clientProfile(s.home,'pos'),/reprovision/);
});
test('refuses a replaced service link',t=>{
 const s=setup(t);fs.unlinkSync(link(s));fs.symlinkSync(s.home,link(s));
 assert.throws(()=>serviceAction(s,'start'),/foreign/);
});
test('real runsv lifecycle: boot disabled, manual start, disable keeps running, stop persists, expiry blocks, unregister', {skip:!process.env.TARS_RUNSV,timeout:30000},async t=>{
 const s=setup(t),dir=installed(s),down=path.join(dir,'down');
 // Preserve the actual installed service. Intercept DNS before any external dial.
 const preload=path.join(s.home,'deny-qa-network.cjs');
 fs.writeFileSync(preload,`const dns=require('node:dns'),original=dns.lookup;
 dns.lookup=function(host,...args){if(host==='tars-mobile-qa.mateo15rg.workers.dev'){const cb=args.at(-1);return process.nextTick(()=>cb(Object.assign(Error('QA offline'),{code:'ENOTFOUND'})));}return original.call(this,host,...args);};`);
 function spawnSupervisor(){
   const child=spawn(process.env.TARS_RUNSV,[dir],{stdio:'ignore',env:{...process.env,NODE_OPTIONS:'--require='+preload}});
   return {child,exit:once(child,'exit')};
 }
 let sup=spawnSupervisor();
 async function status(prefix){for(let i=0;i<70;i++){try{const v=serviceAction(s,'status');if(v.startsWith(prefix))return v}catch{}await sleep(100)}throw Error('Unexpected runit status '+prefix)}
 try{
  await status('down:');assert.ok(fs.existsSync(down));
  serviceAction(s,'start');assert.ok(fs.existsSync(down));await status('run:');
  await sleep(300);const initial=await status('run:');
  serviceAction(s,'enable');assert.ok(!fs.existsSync(down));
  serviceAction(s,'disable');assert.ok(fs.existsSync(down));const disabled=await status('run:');
  assert.equal(initial.match(/pid (\d+)/)[1],disabled.match(/pid (\d+)/)[1]);
  serviceAction(s,'stop');await status('down:');
  sup.child.kill('SIGTERM');await sup.exit;sup=spawnSupervisor();await status('down:');
  serviceAction(s,'start');await status('run:');serviceAction(s,'stop');await status('down:');
  const cfg=path.join(s.home,'.tars-mobile-qa','pos','config.json');
  fs.writeFileSync(cfg,JSON.stringify({...pos,expires:Date.now()-1}));
  assert.throws(()=>serviceAction(s,'start'));assert.throws(()=>serviceAction(s,'enable'));
  assert.match(serviceAction(s,'unregister'),/unregistered/);
  assert.ok(!fs.existsSync(link(s)));assert.ok(fs.existsSync(cfg));
 }finally{if(sup.child.exitCode===null)sup.child.kill('SIGTERM');await sup.exit;}
});
