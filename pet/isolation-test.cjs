'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createPet}=require('../server/commercial/pet');
const {start}=require('../server/commercial/app-api');
const access=require('../server/commercial/access');
test('Pet and POS use distinct API keys and TEST/REAL agendas; POS routes unavailable in Pet',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tars-isolation-'));const servers=[];
 try{
 const posRoot=path.join(root,'pos'),petRoot=path.join(root,'pet');
 fs.mkdirSync(posRoot);fs.mkdirSync(petRoot);
 const posKey=access.issue(posRoot,'pos'),petKey=access.issue(petRoot,'pet');
 const pet={test:createPet({dir:path.join(petRoot,'test')}),real:createPet({dir:path.join(petRoot,'real')})};
 const commercial={appPage:({test})=>({schema:2,test,stateCounts:{},catalogRevision:0,products:[]}),appAction:async(s,data,test,actor,authorize)=>{authorize();assert.equal(data.action,'catalog');return 'Catálogo actualizado';}};
 const create=async(r,pet)=>{const s=start({commercial,getSocket:()=>null,root:r,port:0,pet});servers.push(s);await new Promise(resolve=>s.once('listening',resolve));return 'http://127.0.0.1:'+s.address().port;};
 const p=await create(posRoot,null),q=await create(petRoot,pet);
 const request=(url,key,route,mode='test',body)=>fetch(url+'/api/'+route+'?mode='+mode,{headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},...(body?{method:'POST',body:JSON.stringify(body)}:{})});
 assert.equal((await request(p,petKey,'dashboard')).status,401);
 assert.equal((await request(q,posKey,'dashboard')).status,401);
 assert.equal((await request(p,posKey,'pet-agenda','test',{action:'list'})).status,404);
 assert.equal((await request(q,petKey,'action','real',{action:'sale'})).status,404);
 assert.equal((await request(q,petKey,'action','real',{action:'catalog',operation:'add'})).status,200);
 assert.equal((await request(q,petKey,'action','test',{action:'catalog',operation:'add'})).status,400);
 assert.equal((await request(q,posKey,'action','real',{action:'catalog'})).status,401);
 assert.equal((await(await request(q,petKey,'dashboard')).json()).petAvailable,true);
 const mg=await request(q,petKey,'pet-agenda','test',{action:'management'});assert.equal(mg.status,200);const initial=await mg.json();assert.deepEqual(initial.owners,[]);assert.deepEqual(initial.due,[]);assert.equal(initial.current,null);assert.ok(initial.services.length>0);
 assert.equal((await request(q,petKey,'pet-agenda','test',{action:'saveOwner',name:'Prueba',phone:'3001234567'})).status,200);
 assert.equal((await(await request(q,petKey,'pet-agenda','test',{action:'management'})).json()).owners.length,1);
 assert.equal((await(await request(q,petKey,'pet-agenda','real',{action:'management'})).json()).owners.length,0);
 assert.equal((await request(q,posKey,'pet-agenda','test',{action:'management'})).status,401);

 assert.equal((await request(q,petKey,'pet-agenda','test',{action:'enabled',enabled:true})).status,200);
 assert.equal((await(await request(q,petKey,'pet-agenda','test',{action:'list'})).json()).settings.enabled,true);
 assert.equal((await(await request(q,petKey,'pet-agenda','real',{action:'list'})).json()).settings.enabled,false);
 assert.notEqual(fs.readFileSync(path.join(petRoot,'test','agenda.json'),'utf8'),fs.readFileSync(path.join(petRoot,'real','agenda.json'),'utf8'));
 }finally{await Promise.all(servers.map(s=>new Promise(resolve=>s.close(resolve))));fs.rmSync(root,{recursive:true,force:true});}
});

test('PET 0.0.25 setup guides: all commands pin one management runtime; shell syntax and fresh module layout',()=>{
 const repo=path.resolve(__dirname,'..'),pin='ef5c4cd1bd820ef431f3ca51a499ebd01966217e',branch='integration/pet-termux-20261217';
 const read=p=>fs.readFileSync(path.join(repo,p),'utf8');
 const {execFileSync}=require('node:child_process');
 const names=['Copiar instalación nueva','Copiar actualización','Copiar preparación USB','Copiar reanudación','Copiar alternativa Wi-Fi','Copiar configuración remota'];
 for(const f of ['app/src/main/java/com/tars/pos/InstallGuidePage.java','ios/Sources/InstallerSetup.swift']){
  const src=read(f);assert.match(src,/0\.0\.25/);assert.ok(!src.includes('49b6b3f'));assert.ok(!src.includes('--branch pet-v001'));
  for(const label of names){
   const line=src.split('\n').find(x=>x.includes('"'+label+'"'));assert.ok(line,label);
   const literals=(line.match(/"(?:\\.|[^"\\])*"/g)||[]).map(x=>JSON.parse(x));
   const cmd=literals.find(x=>x.includes('git ')&&x.includes('bash '));assert.ok(cmd,label);
   assert.ok(cmd.includes(pin),label);
   if(label!=='Copiar reanudación')assert.ok(cmd.includes('--branch '+branch),label);
   execFileSync('bash',['-n','-c',cmd]);
  }
 }
 const asset=read('app/src/main/assets/remote-wifi-setup.sh');assert.ok(asset.includes('pin="'+pin+'"'));assert.ok(asset.includes('branch="'+branch+'"'));
 const install=read('pet/install.sh'),upgrade=read('pet/upgrade-runtime.sh');
 assert.ok(install.includes('server/commercial/"*.js'));assert.ok(install.includes('{"action":"management"}'));assert.ok(upgrade.includes('pet-management.js'));assert.ok(upgrade.includes('pet-intake.js'));
 const stage=fs.mkdtempSync(path.join(os.tmpdir(),'pet-fresh-layout-'));
 try{
  for(const f of fs.readdirSync(path.join(repo,'server/commercial')).filter(x=>x.endsWith('.js')))fs.copyFileSync(path.join(repo,'server/commercial',f),path.join(stage,f));
  const fresh=require(path.join(stage,'pet.js')).createPet({dir:path.join(stage,'agenda')});
  const m=fresh.admin({action:'management'});assert.deepEqual(m.owners,[]);assert.deepEqual(m.due,[]);assert.equal(m.current,null);assert.ok(m.services.length>0);
  assert.equal(fresh.settings().enabled,false);
 }finally{fs.rmSync(stage,{recursive:true,force:true});}
});

test('PET API accepts two bounded photos on checkout and a final photo for an already-paid delivery',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'pet-delivery-api-'));let server;
 try{
  const key=access.issue(root,'pet');
  const pet={test:createPet({dir:path.join(root,'test')}),real:createPet({dir:path.join(root,'real')})};
  const commercial={appPage:()=>({schema:2})};
  server=start({commercial,getSocket:()=>null,root,port:0,pet});
  await new Promise(resolve=>server.once('listening',resolve));
  const url='http://127.0.0.1:'+server.address().port+'/api/pet-agenda?mode=test';
  const req=body=>fetch(url,{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const a=body=>pet.test.admin(body);
  const ownerUid=a({action:'saveOwner',name:'Ana',phone:'3001234567'}).ownerUid;
  const petUid=a({action:'savePet',ownerUid,name:'Luna',size:'Mediana'}).petUid;
  const id=a({action:'recordService',petUid,requestId:'api-delivery-000001',service:'Baño',price:50000}).id;
  const shiftId=a({action:'openCash',opening:0}).current.id;
  const photo=n=>{const b=Buffer.alloc(n,1);b[0]=255;b[1]=216;b[2]=255;b[n-2]=255;b[n-1]=217;return b.toString('base64');};
  const final=photo(180000),proof=photo(480000);
  const checkout={action:'checkout',id,shiftId,cash:0,transfer:50000,transferConfirmed:true,proofRequired:true,proof,deliver:true,deliveryPhoto:final};
  assert.equal((await req(checkout)).status,200);
  assert.equal((await req(checkout)).status,200);
  const legacy=a({action:'recordService',petUid,requestId:'api-delivery-000002',service:'Baño',price:10000}).id;
  a({action:'checkout',id:legacy,cash:10000,transfer:0});
  assert.equal((await req({action:'finishDelivery',id:legacy,deliveryPhoto:final})).status,200);
  assert.equal((await req({action:'management',query:'x'.repeat(17000)})).status,413);
 }finally{if(server)await new Promise(resolve=>server.close(resolve));fs.rmSync(root,{recursive:true,force:true});}
});
