// Physical REDMI smoke: same native WSS + inner TLS handshake and API paths.
import os from 'node:os';import path from 'node:path';import tls from 'node:tls';import {once} from 'node:events';import {createRequire} from 'node:module';import {setTimeout as sleep} from 'node:timers/promises';
import {privateRead,privateDirectory} from '../mobile-installer-read.mjs';
import {validateMobileConfig} from '../mobile-installer-config.mjs';
import {clientToken} from '../mobile-installer-transport.mjs';
const require=createRequire(import.meta.url),WS=require('../mobile-installer-deps/node_modules/ws');
const product=process.argv[2];
async function run(){
 if(!['pos','pet'].includes(product))throw Error('Invalid product');
 const root=privateDirectory(path.join(privateDirectory(path.join(os.homedir(),'.tars-mobile-candidates')),product));
 const a=JSON.parse(privateRead(path.join(root,'identity.json'),32768)),cfg=validateMobileConfig(a.cfg);
 if(cfg.product!==product||!(/^[a-f0-9]{64}$/).test(a.clientKey))throw Error('Invalid product identity');
 async function request(route,body=''){
  let ws;
  for(let i=0;i<10;i++){
   ws=new WS(cfg.origin.replace('https:','wss:')+'/v1/mobile/'+cfg.id+'/client',{headers:{Authorization:'Bearer '+clientToken(a.clientKey,cfg.id)},handshakeTimeout:5000,followRedirects:false});
   try{await once(ws,'open');break}catch{ws.terminate();if(i===9)throw Error('Agent unavailable');await sleep(1000)}
  }
  const s=tls.connect({socket:WS.createWebSocketStream(ws),ca:a.cert,servername:'tars.invalid'});
  s.setTimeout(10000,()=>s.destroy(Error('timeout')));
  try{
   await once(s,'secureConnect');if(!s.authorized)throw Error('Pin rejected');
   s.write((body?'POST ':'GET ')+route+' HTTP/1.1\r\nHost: tars.invalid\r\nAuthorization: Bearer '+a.clientKey+'\r\nContent-Type: application/json\r\nContent-Length: '+Buffer.byteLength(body)+'\r\nConnection: close\r\n\r\n'+body);
   const parts=[];let total=0;for await(const b of s){total+=b.length;if(total>2*1024*1024)throw Error('Unexpected response');parts.push(b)}
   const response=Buffer.concat(parts).toString();if(!response.startsWith('HTTP/1.1 200 '))throw Error('API rejected');
   return response;
  }finally{s.destroy();ws.terminate()}
 }
 const supervisor=await request('/api/server-control?mode=test');
 if(!supervisor.includes('"environment":"qa"')||!supervisor.includes('"product":"'+product+'"'))throw Error('Unexpected supervisor');
 const business=product==='pos'?await request('/api/dashboard?mode=test'):await request('/api/pet-agenda?mode=test','{"action":"management"}');
 if(!business.includes(product==='pos'?'"catalogRevision"':'"owners"'))throw Error('Unexpected commercial response');
 console.log('PASS '+product.toUpperCase()+' · supervisor + API comercial mediante WSS/TLS');
}
run().catch(()=>{console.error('FAIL '+product+' · revisa servicio y vigencia del registro QA');process.exitCode=1});
