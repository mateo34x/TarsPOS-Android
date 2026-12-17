import test from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import {randomBytes} from 'node:crypto';
const base='https://tars-mobile-qa.mateo15rg.workers.dev';
const id='00000000-0000-4000-8000-000000000000';
function handshake(role,authorization){
 return new Promise((resolve,reject)=>{
  const headers={Connection:'Upgrade',Upgrade:'websocket','Sec-WebSocket-Version':'13','Sec-WebSocket-Key':randomBytes(16).toString('base64')};
  if(authorization)headers.Authorization=authorization;
  const req=https.get(base+'/v1/mobile/'+id+'/'+role,{headers},res=>{res.resume();resolve(res.statusCode)});
  req.on('upgrade',(res,socket)=>{socket.destroy();resolve(res.statusCode)});
  req.on('error',reject);
  req.setTimeout(10000,()=>req.destroy(new Error('Handshake timeout')));
 });
}
for(const role of ['agent','client']){
 test(role+' rejects missing authorization',async()=>assert.equal(await handshake(role),401));
 test(role+' rejects unknown business',async()=>assert.equal(await handshake(role,'Bearer '+randomBytes(32).toString('hex')),401));
}
