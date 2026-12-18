import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import tls from 'node:tls';
import {randomUUID,randomBytes} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';
import {startTransport,clientToken,digest} from './mobile-installer-transport.mjs';
const require=createRequire(import.meta.url);
const WS=require('./mobile-installer-deps/node_modules/ws');
const enabled=!!process.env.TARS_QA_TEST_DEPS&&!!process.env.TARS_QA_TEST_WORKER;
test('isolated Worker: authenticated native TLS, independent POS/PET, denied foreign key, repeated sessions', {skip:!enabled,timeout:35000},async t=>{
 const {Miniflare}=require(path.join(process.env.TARS_QA_TEST_DEPS,'miniflare'));
 const home=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'tars-transport-'));
 const cfgs=['pos','pet'].map(product=>({environment:'qa',product,id:randomUUID(),key:randomBytes(32).toString('hex'),expires:Date.now()+60000}));
 const certs={};
 for(const name of ['edge','pos','pet']){
  const cn=name==='edge'?'127.0.0.1':'tars.invalid',san=name==='edge'?'IP:127.0.0.1':'DNS:tars.invalid';
  const key=path.join(home,name+'.key'),cert=path.join(home,name+'.crt');
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN='+cn,'-addext','subjectAltName='+san,'-keyout',key,'-out',cert],{stdio:'ignore'});
  certs[name]={key:fs.readFileSync(key),cert:fs.readFileSync(cert),keyPath:key,certPath:cert};
 }
 const registry=Object.fromEntries(cfgs.map(c=>[c.id,{product:c.product,agentHash:digest(c.key),expires:c.expires}]));
 const worker=path.resolve(process.env.TARS_QA_TEST_WORKER);
 const mf=new Miniflare({modules:true,modulesRoot:path.dirname(worker),scriptPath:worker,compatibilityDate:'2026-07-01',host:'127.0.0.1',https:true,httpsCertPath:certs.edge.certPath,httpsKeyPath:certs.edge.keyPath,bindings:{QA_REGISTRY:JSON.stringify(registry)},durableObjects:{QA_CHANNEL:{className:'MobileQA',useSQLite:true}}});
 class EdgeWS extends WS{constructor(url,opts){super(url,{...opts,ca:certs.edge.cert})}}
 const servers=[],stops=[];
 try{
  const origin=(await mf.ready).origin;
  for(const cfg of cfgs){
   cfg.origin=origin;cfg.clientKey=randomBytes(32).toString('hex');
   const server=http.createServer((req,res)=>{
    if(req.headers.authorization!=='Bearer '+cfg.clientKey){res.writeHead(401).end();return;}
    res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({product:cfg.product,environment:'qa'}));
   });
   servers.push(server);server.listen(0,'127.0.0.1');await once(server,'listening');
   stops.push(startTransport({cfg,clientKey:cfg.clientKey,...certs[cfg.product],backend:server.address().port,WS:EdgeWS}));
  }
  function open(cfg,secret){return new EdgeWS(cfg.origin.replace(/^https:/,'wss:')+'/v1/mobile/'+cfg.id+'/client',{headers:{Authorization:'Bearer '+secret},handshakeTimeout:2000})}
  async function request(cfg,auth=cfg.clientKey,wrongCert=false){
   let ws;
   for(let i=0;i<35;i++){
    ws=open(cfg,clientToken(cfg.clientKey,cfg.id));
    try{await once(ws,'open');break}catch(e){if(i===34)throw e;await sleep(150)}
   }
   const socket=tls.connect({socket:WS.createWebSocketStream(ws),ca:wrongCert?certs[cfg.product==='pos'?'pet':'pos'].cert:certs[cfg.product].cert,servername:'tars.invalid'});
   try{
    await once(socket,'secureConnect');assert.equal(socket.authorized,true);
    socket.write('GET /qa/status HTTP/1.1\r\nHost: tars.invalid\r\nAuthorization: Bearer '+auth+'\r\nConnection: close\r\n\r\n');
    const chunks=[];for await(const part of socket)chunks.push(part);return Buffer.concat(chunks).toString();
   }finally{socket.destroy();ws.terminate();}
  }
  for(const cfg of cfgs){
   let result=await request(cfg);assert.match(result,/^HTTP\/1.1 200/);assert.match(result,new RegExp('"product":"'+cfg.product+'"'));
  }
  const [a,b]=cfgs;
  await assert.rejects(once(open(a,clientToken(b.clientKey,b.id)),'open'),/401/);
  assert.match(await request(a,b.clientKey),/^HTTP\/1.1 401/);
  await assert.rejects(request(b,b.clientKey,true),/certificate/i);
  for(const cfg of cfgs){
   const results=await Promise.all([request(cfg),request(cfg),request(cfg)]);
   for(const r of results)assert.match(r,/^HTTP\/1.1 200/);
  }
  stops[0](); await sleep(250);
  assert.match(await request(b),/^HTTP\/1.1 200/);
 }finally{
  for(const stop of stops)stop();
  for(const server of servers){server.closeAllConnections();server.close();}
  await mf.dispose();fs.rmSync(home,{recursive:true,force:true});
 }
});
