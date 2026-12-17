import fs from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const {id,agent,client}=JSON.parse(fs.readFileSync(process.argv[2]??'credentials.json','utf8'));
const base='wss://tars-mobile-qa.mateo15rg.workers.dev/v1/mobile/'+id;
const proof=createHash('sha256').update(client).digest('hex');
async function session(n){
 const sockets=[];
 const timer=setTimeout(()=>{console.error('FAIL: session timeout',n);process.exit(1)},20000);
 try{
 const open=(role,headers)=>new Promise((resolve,reject)=>{
 const w=new WebSocket(base+'/'+role,{headers});sockets.push(w);w.binaryType='arraybuffer';
 w.addEventListener('open',()=>resolve(w),{once:true});
 w.addEventListener('error',()=>reject(new Error(role+' handshake failed')),{once:true});
 });
 const a=await open('agent',{Authorization:'Bearer '+agent,'X-Tars-Proof':proof,'X-Tars-Slot':'0'});
 let started=false;
 a.addEventListener('message',e=>{if(e.data==='START'){started=true;return;}a.send(e.data)});
 const c=await open('client',{Authorization:'Bearer '+client});
 const msg='TARS-QA-'+n;
 const reply=new Promise((resolve,reject)=>{
 c.addEventListener('message',e=>resolve(new TextDecoder().decode(e.data)),{once:true});
 c.addEventListener('error',()=>reject(new Error('client exchange failed')),{once:true});
 });
 c.send(new TextEncoder().encode(msg));
 assert.equal(await reply,msg);assert.ok(started);
 console.log('PASS session',n,'authenticated round trip');
 const closed=w=>new Promise(resolve=>w.addEventListener('close',e=>resolve({code:e.code,clean:e.wasClean}),{once:true}));
 const ac=closed(a),cc=closed(c);
 c.close(1000,'QA complete');
 const results=await Promise.all([ac,cc]);
 console.log('Close results',JSON.stringify(results));
 assert.ok(results.every(r=>r.code===1000&&r.clean),'unclean close');
 }finally{clearTimeout(timer);for(const w of sockets)if(w.readyState===1)w.close();}
}
await session(1);
await session(2);
console.log('SUCCESS: clean close and fresh session');
