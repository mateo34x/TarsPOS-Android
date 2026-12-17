import {Miniflare} from 'miniflare';
import assert from 'node:assert/strict';
import WS,{createWebSocketStream} from 'ws';
import tls from 'node:tls';
import fs from 'node:fs';
import path from 'node:path';
import {once} from 'node:events';
import {createRequire} from 'node:module';
import {setTimeout as sleep} from 'node:timers/promises';
const require=createRequire(import.meta.url),repo=path.resolve(process.argv[2]),home=process.argv[3];
const agent=require(repo+'/central/mobile-agent.cjs');
const pet=fs.existsSync(repo+'/pet/install.sh'),product=pet?'pet':'pos';
const root=home+(pet?'/.tars-pet':'/.tars-pos-installer'),keyDir=home+(pet?'/.tars-pet-central-agent':'/.tars-central-agent');
const dir=repo+'/central/cloudflare',certDir=pet?root+'/tls':home+'/.tars-private';
const admin='a'.repeat(64),key=require(root+'/access.js').issue(root,'mobile-test');
fs.mkdirSync(keyDir);fs.writeFileSync(root+'/.setup-iphone-key',key);
const mf=new Miniflare({modules:true,modulesRoot:dir,scriptPath:dir+'/worker.mjs',compatibilityDate:'2026-07-01',host:'127.0.0.1',https:true,httpsCertPath:home+'/edge.crt',httpsKeyPath:home+'/edge.key',bindings:{TARS_MOBILE_ENABLED:'true',TARS_CENTRAL_ADMIN_KEY:admin},durableObjects:{CENTRAL:{className:'CentralStore',useSQLite:true}}});
let stop;
try{
 const origin=(await mf.ready).origin;
 const post=async(route,body)=>{
  const r=await fetch(origin+'/v1/'+route,{method:'POST',headers:{Authorization:'Bearer '+admin,'Content-Type':'application/json'},body:JSON.stringify(body)});
  assert.ok(r.ok,route+' '+r.status);return r.json();
 };
 const enrollment=await post('businesses',{name:'Prueba',product});
 const cfg=await post(pet?'enroll/pet':'enroll',{code:enrollment.code});
 fs.writeFileSync(keyDir+'/config.json',JSON.stringify({...cfg,origin}));
 stop=agent.start(root,home);
 const url=origin.replace('https:','wss:')+'/v1/mobile/'+cfg.id+'/client';
 async function request(auth){
  let ws;
  for(let i=0;i<20;i++){
   ws=new WS(url,{headers:{Authorization:'Bearer '+agent.token(key,cfg.id)}});
   try{await once(ws,'open');break;}catch(e){if(i===19)throw e;await sleep(200);}
  }
  const s=tls.connect({socket:createWebSocketStream(ws),ca:fs.readFileSync(certDir+'/cert.pem'),servername:'tars.test'});
  await once(s,'secureConnect');assert.ok(s.authorized);
  const r=pet?'POST /api/pet-agenda?mode=test':'GET /api/dashboard?mode=test',body=pet?'{"action":"management"}':'';
  s.write(r+' HTTP/1.1\r\nHost: tars.test\r\nAuthorization: Bearer '+auth+'\r\nContent-Type: application/json\r\nContent-Length: '+body.length+'\r\nConnection: close\r\n\r\n'+body);
  const parts=[];for await(const chunk of s)parts.push(chunk);
  return Buffer.concat(parts).toString();
 }
 assert.match(await request('0'.repeat(64)),/^HTTP\/1.1 401/);
 for(let i=0;i<2;i++){
  const res=await request(key);assert.match(res,/^HTTP\/1.1 200/);assert.match(res,pet?/"owners"/:/"catalogRevision"/);
 }
 console.log(product,'WSS + TLS + runtime: 401, 200, 200');
}finally{stop?.();await mf.dispose();}
