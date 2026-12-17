const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {prepare}=require('./prepare.cjs');
test('QA credentials are separate, expire and cannot target production',t=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'tars-mobile-'));
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 const origin='https://tars-mobile-qa.example.workers.dev';
 const ids=new Set();
 for(const product of ['pos','pet']){
  const root=home+(product==='pos'?'/.tars-pos-installer':'/.tars-pet');
  fs.mkdirSync(root);fs.writeFileSync(root+'/.setup-iphone-key','a'.repeat(64));
  if(product==='pet')fs.writeFileSync(root+'/pet-mode','');
  assert.throws(()=>prepare(home,product,'https://tarspos-android.example.workers.dev'));
  const registration=prepare(home,product,origin,1000);
  assert.deepEqual(prepare(home,product,origin,1001),registration);
  const cfg=JSON.parse(fs.readFileSync(root+'/mobile-qa/config.json'));
  assert.equal(JSON.stringify(registration).includes(cfg.key),false);
  assert.equal(registration.registry[cfg.id].product,product);ids.add(cfg.id);
  assert.throws(()=>prepare(home,product,origin,cfg.expires));
  fs.mkdirSync(root+'/baileys_auth_info');fs.writeFileSync(root+'/baileys_auth_info/creds.json','{}');
  assert.throws(()=>prepare(home,product,origin,1001));
 }
 assert.equal(ids.size,2);
});
