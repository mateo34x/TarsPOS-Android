import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import tls from 'node:tls';
import http from 'node:http';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {createRequire} from 'node:module';
import {select,attach,forward,disconnect} from './mobile.mjs';
import agent from '../mobile-agent.cjs';
const require=createRequire(import.meta.url);
const b={id:crypto.randomUUID(),agentHash:'1'.repeat(64),product:'pet'};
const proof='2'.repeat(64);
function context(){
 const all=[];
 return {acceptWebSocket(ws,[id]){
  all.push({ws,id});
  ws.serializeAttachment=v=>{ws.meta=structuredClone(v);};
  ws.deserializeAttachment=()=>structuredClone(ws.meta);
 },getWebSockets(id){return all.filter(x=>x.id===id).map(x=>x.ws);}};
}
test('mobile: isolate businesses, reject revoked and paused, disconnect both ends',()=>{
 const ctx=context(),fake=()=>({readyState:1,close(){this.readyState=3;},send(x){this.last=x;}});
 const a=fake(),c=fake();
 assert.equal(select(ctx,b,'agent',proof,proof),401);
 attach(ctx,a,select(ctx,b,'agent',b.agentHash,proof));
 assert.equal(select(ctx,{...b,id:crypto.randomUUID()},'client',proof),401);
 assert.equal(select(ctx,{...b,paused:true},'client',proof),401);
 assert.equal(select(ctx,b,'client','0'.repeat(64)),401);
 attach(ctx,c,select(ctx,b,'client',proof));
 assert.equal(a.last,'START');
 assert.equal(select(ctx,b,'client',proof),401);
 forward(ctx,c,new ArrayBuffer(10),[b]);assert.equal(a.last.byteLength,10);
 forward(ctx,c,new ArrayBuffer(20),[{...b,revoked:true}]);
 assert.equal(a.last.byteLength,10);assert.equal(c.readyState,3);assert.equal(a.readyState,3);
});
test('mobile: HTTP over TLS inside two real WebSockets with simulated Durable Object',{timeout:10000},async t=>{
 const WS=require('../../server/installer/runtime-deps/node_modules/ws');
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mobile-'));
 const api=http.createServer((req,res)=>{res.end('TARS_OK');});
 const wss=new WS.WebSocketServer({port:0,host:'127.0.0.1'}),ctx=context();
 t.after(()=>{for(const w of wss.clients)w.terminate();wss.close();api.closeAllConnections();api.close();fs.rmSync(tmp,{recursive:true,force:true});});
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=tars.test','-addext','subjectAltName=DNS:tars.test','-keyout','key','-out','cert'],{cwd:tmp,stdio:'ignore'});
 const cert=fs.readFileSync(tmp+'/cert'),key=fs.readFileSync(tmp+'/key');
 api.listen(0,'127.0.0.1');await once(api,'listening');
 wss.on('connection',(ws,req)=>{
  const role=req.url.slice(1);
  attach(ctx,ws,select(ctx,b,role,role==='agent'?b.agentHash:proof,proof));
  ws.on('message',buf=>forward(ctx,ws,buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength),[b]));
  ws.on('close',()=>disconnect(ctx,ws));
 });
 const url='ws://127.0.0.1:'+wss.address().port;
 const a=new WS(url+'/agent');
 a.once('message',()=>agent.bridge(a,WS.createWebSocketStream,tls.createSecureContext({cert,key}),api.address().port));
 await once(a,'open');
 const client=new WS(url+'/client');await once(client,'open');
 const socket=tls.connect({socket:WS.createWebSocketStream(client),ca:cert,servername:'tars.test'});
 await once(socket,'secureConnect');assert.ok(socket.authorized);
 socket.write('GET / HTTP/1.1\r\nHost: tars.test\r\nConnection: close\r\n\r\n');
 const [data]=await once(socket,'data');assert.match(data.toString(),/TARS_OK/);
 socket.destroy();
});
