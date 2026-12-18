import http from 'node:http';import test from 'node:test';import assert from 'node:assert/strict';import os from 'node:os';import fs from 'node:fs';import path from 'node:path';import tls from 'node:tls';import {createRequire} from 'node:module';import {once} from 'node:events';import {execFileSync} from 'node:child_process';import {setTimeout as sleep} from 'node:timers/promises';
import {install,startBackend,registry} from './installer.mjs';import {startTransport,clientToken} from '../mobile-installer-transport.mjs';
const require=createRequire(import.meta.url);
for(const product of ['pos','pet']){
 const checkout=process.env['TARS_CANDIDATE_'+product.toUpperCase()];
 test('installed '+product+' through isolated Worker WSS + TLS, supervisor and commercial API', {skip:!checkout||!process.env.TARS_QA_TEST_DEPS||!process.env.TARS_QA_TEST_WORKER,timeout:30000},async()=>{
  const home=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'tars-accept-')),svdir=path.join(home,'sv');fs.mkdirSync(svdir,{mode:0o700});
  let mf,b,stop;
  try{
   await install({home,product,svdir,checkout});
   const root=path.join(home,'.tars-mobile-candidates',product),service=path.join(root,'service'),a=JSON.parse(fs.readFileSync(path.join(root,'identity.json')));
   b=await startBackend(service,root,product,a);
   const edge=path.join(home,'edge.crt'),key=path.join(home,'edge.key');
   execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1','-keyout',key,'-out',edge],{stdio:'ignore'});
   const {Miniflare}=require(path.join(process.env.TARS_QA_TEST_DEPS,'miniflare')),scriptPath=path.resolve(process.env.TARS_QA_TEST_WORKER);
   mf=new Miniflare({modules:true,modulesRoot:path.dirname(scriptPath),scriptPath,compatibilityDate:'2026-07-01',host:'127.0.0.1',https:true,httpsCertPath:edge,httpsKeyPath:key,bindings:{QA_REGISTRY:JSON.stringify(registry(a))},durableObjects:{QA_CHANNEL:{className:'MobileQA',useSQLite:true}}});
   const origin=(await mf.ready).origin,WS=require(path.join(service,'node_modules/ws'));
   class LocalWS extends WS{constructor(url,opts){super(url,{...opts,ca:fs.readFileSync(edge)})}}
   stop=startTransport({cfg:a.cfg,clientKey:a.clientKey,cert:a.cert,key:a.tlsKey,backend:b.port,WS:LocalWS,origin});
   const url=origin.replace('https:','wss:')+'/v1/mobile/'+a.cfg.id+'/client';
   async function request(route,body='',auth=a.clientKey,ca=a.cert){
    let ws;for(let i=0;i<25;i++){ws=new LocalWS(url,{headers:{Authorization:'Bearer '+clientToken(a.clientKey,a.cfg.id)},handshakeTimeout:2000});try{await once(ws,'open');break}catch(e){if(i===24)throw e;await sleep(150)}}
    const s=tls.connect({socket:WS.createWebSocketStream(ws),ca,servername:'tars.invalid'});
    try{await once(s,'secureConnect');s.write((body?'POST ':'GET ')+route+' HTTP/1.1\r\nHost: tars.invalid\r\nAuthorization: Bearer '+auth+'\r\nContent-Length: '+Buffer.byteLength(body)+'\r\nContent-Type: application/json\r\nConnection: close\r\n\r\n'+body);const parts=[];for await(const x of s)parts.push(x);return Buffer.concat(parts).toString()}finally{s.destroy();ws.terminate()}
   }
   // Exercise a real persistent TLS connection through the Worker, not only one-shot echoes.
   let reusableWS;
   for(let i=0;i<25;i++){
    reusableWS=new LocalWS(url,{headers:{Authorization:'Bearer '+clientToken(a.clientKey,a.cfg.id)},handshakeTimeout:2000});
    try{await once(reusableWS,'open');break}catch(e){if(i===24)throw e;await sleep(150)}
   }
   const reusableTLS=tls.connect({socket:WS.createWebSocketStream(reusableWS),ca:a.cert,servername:'tars.invalid'});
   const agent=new http.Agent({keepAlive:true,maxSockets:1});
   let connects=0;
   agent.createConnection=()=>{assert.equal(++connects,1,'all requests use the same TLS socket');return reusableTLS};
   try{
    await once(reusableTLS,'secureConnect');
    for(let i=0;i<12;i++){
     await new Promise((resolve,reject)=>{
      const req=http.get({hostname:'tars.invalid',path:'/api/server-control?mode=test',agent,headers:{Authorization:'Bearer '+a.clientKey}},res=>{
        let body='';res.setEncoding('utf8');res.on('data',chunk=>{body+=chunk});
        res.on('error',reject);res.on('end',()=>{try{assert.equal(res.statusCode,200);assert.equal(JSON.parse(body).product,product);resolve()}catch(e){reject(e)}});
      });req.setTimeout(4000,()=>req.destroy(Error('persistent HTTP timeout')));req.on('error',reject);
     });
    }
    assert.equal(connects,1);
   }finally{agent.destroy();reusableTLS.destroy();reusableWS.terminate()}
   const control=await request('/api/server-control?mode=test');assert.match(control,/^HTTP\/1.1 200/);assert.match(control,new RegExp('"product":"'+product+'"'));
   const commercial=await request(product==='pos'?'/api/dashboard?mode=test':'/api/pet-agenda?mode=test',product==='pos'?'':'{"action":"management"}');assert.match(commercial,/^HTTP\/1.1 200/);
   assert.match(commercial,product==='pos'?/"catalogRevision"/:/"owners"/);
   assert.match(await request('/api/server-control?mode=test','','0'.repeat(64)),/^HTTP\/1.1 401/);
   await assert.rejects(request('/api/server-control?mode=test','',a.clientKey,fs.readFileSync(edge)),/certificate/i);
   for(const res of await Promise.all([request('/api/server-control?mode=test'),request('/api/server-control?mode=test'),request('/api/server-control?mode=test')]))assert.match(res,/^HTTP\/1.1 200/);
  }finally{stop?.();b?.stop();if(b)await b.exit;if(mf)await mf.dispose();fs.rmSync(home,{recursive:true,force:true})}
 });
}
