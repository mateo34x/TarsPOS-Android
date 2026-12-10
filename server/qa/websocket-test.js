'use strict';

const assert=require('node:assert/strict');
const {once}=require('node:events');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const WebSocket=require('ws');
const {start}=require('../commercial/app-api');
const {createPOS}=require('../commercial/commercial');
const access=require('../commercial/access');

(async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tars-ws-'));
 const sockets=[];
 let server;
 try{
  const key=access.issue(root,'qa');
  server=start({commercial:createPOS({dir:root}),getSocket:()=>null,root,port:0});
  await once(server,'listening');
  const url='ws://127.0.0.1:'+server.address().port+'/api/inbox/ws?mode=test';
  function connect(token){
   const socket=new WebSocket(url,{headers:{Authorization:'Bearer '+token}});
   sockets.push(socket);
   return socket;
  }
  const valid=connect(key);
  const [raw]=await once(valid,'message');
  assert.deepEqual(JSON.parse(raw),{conversations:[],online:false});
  const invalid=connect('invalid');
  const [error]=await once(invalid,'error');
  assert.match(error.message,/403/);
  const closed=once(valid,'close');
  access.revoke(root,'qa');
  await Promise.race([closed,new Promise((_,reject)=>{
   const timer=setTimeout(()=>reject(Error('Revocación no aplicada')),10000);
   timer.unref();
  })]);
  console.log('PASS WebSocket authentication, initial snapshot and revocation');
 }finally{
  for(const socket of sockets)socket.terminate();
  if(server)await new Promise(resolve=>server.close(resolve));
  fs.rmSync(root,{recursive:true,force:true});
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
