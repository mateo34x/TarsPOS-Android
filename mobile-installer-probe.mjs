// Native protocol probe for the new QA service. Does not use the browser echo endpoint.
import {createRequire} from 'node:module';
import {once} from 'node:events';
import tls from 'node:tls';
import {X509Certificate} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {privateRead} from './mobile-installer-read.mjs';
import {clientToken} from './mobile-installer-transport.mjs';
const require=createRequire(import.meta.url);
const WS=require('./mobile-installer-deps/node_modules/ws');
const profile=JSON.parse(privateRead(process.argv[2],16384));
const url=new URL(profile.url),match=url.pathname.match(/^\/v1\/mobile\/([a-f0-9-]{36})\/client$/);
if(profile.environment!=='qa'||!['pos','pet'].includes(profile.product)||url.origin!=='https://tars-mobile-qa.mateo15rg.workers.dev'||!match||url.search||url.hash||url.username||url.password||
   !Number.isSafeInteger(profile.expires)||profile.expires<=Date.now()||!/^[a-f0-9]{64}$/.test(profile.key)||
   new X509Certificate(profile.certificate).fingerprint256!==profile.fingerprint)throw Error('Invalid private QA client profile');
async function probe(){
 let ws;
 for(let i=0;i<15;i++){
  ws=new WS(profile.url.replace(/^https:/,'wss:'),{headers:{Authorization:'Bearer '+clientToken(profile.key,match[1])},handshakeTimeout:5000,followRedirects:false});
  try{await once(ws,'open');break}catch(e){if(i===14)throw Error('QA service unavailable');await sleep(1000);}
 }
 const socket=tls.connect({socket:WS.createWebSocketStream(ws),ca:profile.certificate,servername:'tars.invalid'});
 const timeout=setTimeout(()=>socket.destroy(Error('QA probe timeout')),10000);
 try{
  await once(socket,'secureConnect');
  if(!socket.authorized)throw Error('TLS not authorized');
  socket.write('GET /qa/status HTTP/1.1\r\nHost: tars.invalid\r\nAuthorization: Bearer '+profile.key+'\r\nConnection: close\r\n\r\n');
  const chunks=[];let length=0;
  for await(const chunk of socket){length+=chunk.length;if(length>8192)throw Error('Unexpected response');chunks.push(chunk);}
  const response=Buffer.concat(chunks).toString();
  if(!response.startsWith('HTTP/1.1 200 ')||!response.includes('"environment":"qa"')||!response.includes('"product":"'+profile.product+'"')||!response.includes('"ready":true'))throw Error('Unexpected QA response');
 }finally{clearTimeout(timeout);socket.destroy();ws.terminate();}
}
try{await probe();await probe();console.log('PASS · '+profile.product.toUpperCase()+' · 2 authenticated native WSS/TLS requests.')}
catch{console.error('QA probe failed; no private data printed');process.exitCode=1;}
