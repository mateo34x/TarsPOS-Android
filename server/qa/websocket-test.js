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
  // Isolated stress: independent sessions, repeated reconnects and heartbeat survival.
  const stressKey=access.issue(root,'stress');
  const survivorKey=access.issue(root,'survivor');
  async function snapshot(token){
   const ws=connect(token);
   const [data]=await once(ws,'message',{signal:AbortSignal.timeout(10000)});
   assert.deepEqual(JSON.parse(data),{conversations:[],online:false});
   return ws;
  }
  async function disconnect(ws){
   const done=once(ws,'close',{signal:AbortSignal.timeout(10000)});
   ws.terminate();
   await done;
  }
  const survivor=await snapshot(survivorKey);
  let peers=await Promise.all(Array.from({length:8},()=>snapshot(stressKey)));
  for(let round=0;round<6;round++){
   await new Promise(resolve=>setTimeout(resolve,5000));
   assert.equal(survivor.readyState,WebSocket.OPEN);
   assert.ok(peers.every(ws=>ws.readyState===WebSocket.OPEN));
   await Promise.all(peers.slice(0,4).map(disconnect));
   peers=[...peers.slice(4),...await Promise.all(Array.from({length:4},()=>snapshot(stressKey)))];
  }
  const revoked=peers.map(ws=>once(ws,'close',{signal:AbortSignal.timeout(10000)}));
  assert.equal(access.revoke(root,'stress'),true);
  await Promise.all(revoked);
  assert.equal(survivor.readyState,WebSocket.OPEN);
  await disconnect(survivor);
  await new Promise(resolve=>server.close(resolve));
  server=undefined;
  server=start({commercial:createPOS({dir:root}),getSocket:()=>null,root,port:0});
  await once(server,'listening');
  const restartedUrl='ws://127.0.0.1:'+server.address().port+'/api/inbox/ws?mode=test';
  const restarted=new WebSocket(restartedUrl,{headers:{Authorization:'Bearer '+survivorKey}});
  sockets.push(restarted);
  const [restartData]=await once(restarted,'message',{signal:AbortSignal.timeout(10000)});
  assert.deepEqual(JSON.parse(restartData),{conversations:[],online:false});
  const rejected=new WebSocket(restartedUrl,{headers:{Authorization:'Bearer '+stressKey}});
  sockets.push(rejected);
  const [restartError]=await once(rejected,'error',{signal:AbortSignal.timeout(10000)});
  assert.match(restartError.message,/403/);
  console.log('PASS WebSocket 30s concurrent churn, selective revocation and restart');
 }finally{
  for(const socket of sockets)socket.terminate();
  if(server)await new Promise(resolve=>server.close(resolve));
  fs.rmSync(root,{recursive:true,force:true});
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
