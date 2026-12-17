import assert from 'node:assert/strict';
const base='https://tars-mobile-qa.mateo15rg.workers.dev';
const id='00000000-0000-4000-8000-000000000000';
for(const [path,status] of [['/',404],['/v1/mobile/'+id+'/client',404],['/v1/mobile/'+id+'/agent',404]]){
 const r=await fetch(base+path,{redirect:'manual',signal:AbortSignal.timeout(10000)});
 assert.equal(r.status,status,path);
 console.log('PASS',path,r.status);
}
await new Promise((resolve,reject)=>{
 const ws=new WebSocket(base.replace('https:','wss:')+'/v1/mobile/'+id+'/client');
 const timer=setTimeout(()=>{ws.close();reject(new Error('Handshake timeout'))},10000);
 ws.addEventListener('open',()=>{clearTimeout(timer);ws.close();reject(new Error('Unauthenticated connection accepted'))});
 ws.addEventListener('error',()=>{clearTimeout(timer);resolve(console.log('Handshake did not open; rejection status not verified'))});
});
