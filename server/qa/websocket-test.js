'use strict';
const assert=require('node:assert/strict');
const {once}=require('node:events');
const WS=require('ws');
const {launch}=require('./piloto');
const access=require('./candidato/access');
(async()=>{
 const p=await launch({port:0});
 const sockets=[];
 try{
 const url='ws://127.0.0.1:'+p.server.address().port+'/api/inbox/ws?mode=test';
 const w=new WS(url,{headers:{Authorization:'Bearer '+p.key}});sockets.push(w);
 const [raw]=await once(w,'message');assert(Array.isArray(JSON.parse(raw).conversations));
 const bad=new WS(url,{headers:{Authorization:'Bearer invalid'}});sockets.push(bad);
 const [err]=await once(bad,'error');assert.match(err.message,/403/);
 const closed=once(w,'close');access.revoke(p.root,'piloto');
 await Promise.race([closed,new Promise((_,reject)=>{const t=setTimeout(()=>reject(Error('Revocation timeout')),10000);t.unref();})]);
 console.log('WebSocket authentication, initial snapshot and revocation PASS');
 }finally{for(const w of sockets)w.terminate();await p.stop();}
})().catch(e=>{console.error(e);process.exitCode=1});
