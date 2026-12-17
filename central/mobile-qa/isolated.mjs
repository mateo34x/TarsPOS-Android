import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {Miniflare} from 'miniflare';
import assert from 'node:assert/strict';
import WS,{createWebSocketStream} from 'ws';
import tls from 'node:tls';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import {once} from 'node:events';
import {createRequire} from 'node:module';
import {setTimeout as sleep} from 'node:timers/promises';
const require=createRequire(import.meta.url),repo=path.resolve(process.argv[2]),home=process.argv[3];
const agent=require(repo+'/central/mobile-agent.cjs');
const pet=fs.existsSync(repo+'/pet/install.sh'),product=pet?'pet':'pos';
const root=home+(pet?'/.tars-pet':'/.tars-pos-installer'),keyDir=root+'/mobile-qa';
const dir=repo+'/central/cloudflare',certDir=root+'/mobile-tls';
const admin='a'.repeat(64),key=fs.readFileSync(root+'/.setup-iphone-key','utf8');
fs.mkdirSync(keyDir);
const cfg={id:randomUUID(),key:randomBytes(32).toString('hex'),product,expires:Date.now()+60000};
const registry={[cfg.id]:{agentHash:createHash('sha256').update(cfg.key).digest('hex'),product,expires:cfg.expires}};
const other=randomUUID(),expired=randomUUID(),otherKey=randomBytes(32).toString('hex');
const digest=value=>createHash('sha256').update(value).digest('hex');
registry[other]={product:pet?'pos':'pet',agentHash:digest(otherKey),expires:cfg.expires};
registry[expired]={...registry[cfg.id],expires:Date.now()-1};
const mf=new Miniflare({modules:true,modulesRoot:dir,scriptPath:dir+'/qa-worker.mjs',compatibilityDate:'2026-07-01',host:'127.0.0.1',https:true,httpsCertPath:home+'/edge.crt',httpsKeyPath:home+'/edge.key',bindings:{QA_REGISTRY:JSON.stringify(registry)},durableObjects:{QA_CHANNEL:{className:'MobileQA',useSQLite:true}}});
let stop,offline=false;
const sockets=new Set();
const proxy=net.createServer(client=>{
 if(offline){client.destroy();return;}
 const upstream=net.connect(Number(edge.port),'127.0.0.1');
 sockets.add(client);
 const end=()=>{client.destroy();upstream.destroy();sockets.delete(client);};
 for(const s of [client,upstream]){s.on('error',end);s.on('close',end);}
 client.pipe(upstream).pipe(client);
});
let edge;
try{
 const origin=(await mf.ready).origin;
 for(const route of ['/v1/businesses','/v1/enroll','/v1/agent/tunnel','/health']){
  assert.equal((await fetch(origin+route,{headers:{Authorization:'Bearer '+admin}})).status,404);
 }
 const open=(id,role,secret,proof)=>new WS(origin.replace('https:','wss:')+'/v1/mobile/'+id+'/'+role,
  {headers:{Authorization:'Bearer '+secret,'X-Tars-Proof':digest(proof)},handshakeTimeout:3000});
 const proof=randomBytes(32).toString('hex');
 const foreign=open(other,'agent',otherKey,proof);
 await once(foreign,'open');
 for(const [id,role,secret] of [[expired,'agent',cfg.key],[other,'agent',cfg.key],[cfg.id,'agent',otherKey],
    [other,'client',agent.token(key,cfg.id)],[cfg.id,'client',proof]]){
  await assert.rejects(once(open(id,role,secret,proof),'open'),/401/);
 }
 const paired=once(foreign,'message');
 const legitimate=open(other,'client',proof,proof);
 await once(legitimate,'open');
 assert.equal((await paired)[0].toString(),'START');
 const closed=once(foreign,'close');legitimate.close();await closed;
 console.log('cross-product and expired credentials denied, valid pair preserved');
 edge=new URL(origin);
 proxy.listen(0,'127.0.0.1');await once(proxy,'listening');
 const config=JSON.stringify({...cfg,origin:'https://127.0.0.1:'+proxy.address().port});
 fs.writeFileSync(keyDir+'/config.json',JSON.stringify({...cfg,expires:Date.now()-1}));
 assert.throws(()=>agent.start(root,home,true),/vencida/);
 fs.writeFileSync(keyDir+'/config.json',config);
 stop=agent.start(root,home,true);
 const url=origin.replace('https:','wss:')+'/v1/mobile/'+cfg.id+'/client';
 async function request(auth){
  let ws;
  for(let i=0;i<55;i++){
   ws=new WS(url,{headers:{Authorization:'Bearer '+agent.token(key,cfg.id)}});
   try{await once(ws,'open');break;}catch(e){if(i===54)throw e;await sleep(200);}
  }
  const s=tls.connect({socket:createWebSocketStream(ws),ca:fs.readFileSync(certDir+'/cert.pem'),servername:'tars.invalid'});
  await once(s,'secureConnect');assert.ok(s.authorized);
  const r=pet?'POST /api/pet-agenda?mode=test':'GET /api/dashboard?mode=test',body=pet?'{"action":"management"}':'';
  s.write(r+' HTTP/1.1\r\nHost: tars.invalid\r\nAuthorization: Bearer '+auth+'\r\nContent-Type: application/json\r\nContent-Length: '+body.length+'\r\nConnection: close\r\n\r\n'+body);
  const parts=[];for await(const chunk of s)parts.push(chunk);
  return Buffer.concat(parts).toString();
 }
 assert.match(await request('0'.repeat(64)),/^HTTP\/1.1 401/);
 for(let i=0;i<2;i++){
  if(i===1){
   await sleep(500);assert.ok(sockets.size>0);
   offline=true;for(const socket of sockets)socket.destroy();
   await sleep(2000);offline=false;
  }
  const res=await request(key);assert.match(res,/^HTTP\/1.1 200/);assert.match(res,pet?/"owners"/:/"catalogRevision"/);
 }
 await sleep(500);
 const batch=await Promise.all([request(key),request(key),request(key)]);
 for(const response of batch)assert.match(response,/^HTTP\/1.1 200/);
 console.log('three concurrent authenticated responses');
 if(process.env.TARS_JAVA_PROBE){
  await sleep(500);
  const run=promisify(execFile);
  await run('keytool',['-importcert','-file',home+'/edge.crt','-alias','edge','-keystore',home+'/test.p12','-storepass','changeit','-noprompt']);
  const r=await run('java',['-Djavax.net.ssl.trustStore='+home+'/test.p12','-Djavax.net.ssl.trustStorePassword=changeit','-cp',process.env.TARS_JAVA_PROBE,'com.tars.pos.Probe',origin,cfg.id,root],{timeout:15000});
  console.log(r.stdout);
 }
 assert.equal(fs.readFileSync(keyDir+'/config.json','utf8'),config);
 assert.equal(fs.readFileSync(root+'/.setup-iphone-key','utf8'),key);
 console.log(product,'WSS + TLS + runtime: 401, 200, outage, auto-reconnect 200');
}finally{stop?.();for(const socket of sockets)socket.destroy();proxy.close();await mf.dispose();}
