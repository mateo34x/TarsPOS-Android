'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {once}=require('node:events');
const access=require('./access'),{start}=require('./app-api');
const image='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aCb8AAAAASUVORK5CYII=';
test('payment accounts are authenticated, revisioned, private, persistent and isolated from orders',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'payment-accounts-'));
 const key=access.issue(root,'android'),remote=access.issue(root,'remote');
 let server,base;
 async function launch(){server=start({root,commercial:{},getSocket:()=>null,port:0});if(!server.listening)await once(server,'listening');base='http://127.0.0.1:'+server.address().port;}
 async function close(){server.closeAllConnections();await new Promise(r=>server.close(r));}
 await launch();t.after(async()=>{await close();fs.rmSync(root,{recursive:true,force:true});});
 async function call(query='',body,auth=key,mode='real'){
  const r=await fetch(base+'/api/payment-accounts?mode='+mode+query,{headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json'},...(body?{method:'POST',body:JSON.stringify(body)}:{})});return {status:r.status,body:await r.json()};
 }
 const setup={bank:'nu',revision:0,holder:'Comercio de prueba',kind:'key',account:'@PRUEBA',image};
 assert.equal((await call()).status,200);
 assert.equal((await call()).body.accounts.length,5);
 assert.equal((await call('',setup,'bad')).status,401);
 assert.equal((await call('',setup,key,'test')).status,400);
 assert.equal((await call('',{...setup,bank:'invalid'})).status,409);
 assert.equal((await call('',{...setup,image:'bad'})).status,409);
 assert.equal((await call('',setup)).status,200);
 const listing=await call('',undefined,remote);
 assert.equal(listing.body.revision,1);assert.ok(!JSON.stringify(listing).includes(image));
 assert.equal((await call('&bank=nu',undefined,remote)).body.image,image);
 const preview=await call('&bank=nu',undefined,remote,'test');
 assert.equal(preview.body.configured,true);assert.equal(preview.body.previewOnly,true);assert.equal(preview.body.image,null);assert.equal(preview.body.account,'');assert.equal(preview.body.holder,'');
 assert.equal((await call('',setup)).status,409);
 await close();await launch();
 assert.equal((await call('&bank=nu')).body.account,'@PRUEBA');
 assert.equal((await call('',{bank:'nu',revision:1,holder:'Prueba',kind:'account',account:'000123'})).status,200);
 assert.equal((await call('&bank=nu')).body.image,image);
 assert.equal((await call('',{bank:'other',revision:2,holder:'Prueba',kind:'key',account:'DEMO',label:'Banco prueba',image})).status,200);
 assert.equal((await call('&bank=other')).body.label,'Banco prueba');
 assert.equal((await call('',{bank:'nu',revision:3,remove:true})).status,200);
 assert.equal((await call('&bank=nu')).body.image,null);
 assert.equal(fs.statSync(path.join(root,'data-pos','payment-accounts.json')).mode&0o777,0o600);
 assert.equal(fs.existsSync(path.join(root,'data-pos','orders.json')),false);
 access.revoke(root,'remote');assert.equal((await call('&bank=other',undefined,remote)).status,401);
});
