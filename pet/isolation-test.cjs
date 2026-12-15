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
 assert.equal((await request(q,petKey,'pet-agenda','test',{action:'enabled',enabled:true})).status,200);
 assert.equal((await(await request(q,petKey,'pet-agenda','test',{action:'list'})).json()).settings.enabled,true);
 assert.equal((await(await request(q,petKey,'pet-agenda','real',{action:'list'})).json()).settings.enabled,false);
 assert.notEqual(fs.readFileSync(path.join(petRoot,'test','agenda.json'),'utf8'),fs.readFileSync(path.join(petRoot,'real','agenda.json'),'utf8'));
 }finally{await Promise.all(servers.map(s=>new Promise(resolve=>s.close(resolve))));fs.rmSync(root,{recursive:true,force:true});}
});
