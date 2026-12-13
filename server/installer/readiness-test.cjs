'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),net=require('node:net');
const {once}=require('node:events'),{waitReady}=require('./wait-ready.cjs');
test('clean setup: supervisor returns 401 before POS starts, authenticated 503 retried until real dashboard',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tars-ready-'));let supervisor,upstream;
 t.after(async()=>{for(const s of [supervisor,upstream])if(s?.listening){s.closeAllConnections();await new Promise(r=>s.close(r));}fs.rmSync(root,{recursive:true,force:true});});
 for(const n of ['access.js','recovery-store.js','catalog.js','usb-printer.js'])fs.copyFileSync(path.join(__dirname,'../commercial',n),path.join(root,n));
 fs.copyFileSync(path.join(__dirname,'control.cjs'),path.join(root,'control.cjs'));
 const key=require(path.join(root,'access')).issue(root,'android-setup-qa');
 const reservation=net.createServer();reservation.listen(0,'127.0.0.1');await once(reservation,'listening');const port=reservation.address().port;await new Promise(r=>reservation.close(r));
 supervisor=require(path.join(root,'control.cjs')).createControl({root,home:root,prefix:root,port:0,upstream:port});
 await once(supervisor,'listening');const origin='http://127.0.0.1:'+supervisor.address().port;
 assert.equal((await fetch(origin+'/api/dashboard?mode=test')).status,401);
 assert.equal((await fetch(origin+'/api/dashboard?mode=test',{headers:{Authorization:'Bearer '+key}})).status,503);
 const reports=[];
 const result=await waitReady({origin,key,attempts:20,interval:30,timeout:1000,report:msg=>{
  reports.push(msg);
  if(!upstream){upstream=http.createServer((req,res)=>{assert.equal(req.headers.authorization,'Bearer '+key);res.setHeader('Content-Type','application/json');res.end(JSON.stringify({deployment:'commercial',catalogRevision:0,products:[]}));});upstream.listen(port,'127.0.0.1');}
 }});
 assert.equal(result.catalogRevision,0);assert.deepEqual(result.products,[]);assert.match(reports[0],/503/);
 assert.ok(!reports.join('').includes(key));
});
test('readiness distinguishes revoked credentials, incompatible dashboard and transient failure',async t=>{
 let status=401,body={},calls=0;
 const server=http.createServer((req,res)=>{calls++;res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(body));});
 server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>{server.closeAllConnections();return new Promise(r=>server.close(r));});
 const opts={origin:'http://127.0.0.1:'+server.address().port,key:'a'.repeat(64),attempts:3,interval:1,timeout:1000};
 await assert.rejects(waitReady(opts),/Autenticación rechazada/);assert.equal(calls,1);
 status=200;await assert.rejects(waitReady(opts),/API incompatible/);assert.equal(calls,2);
 status=503;await assert.rejects(waitReady(opts),/no respondió a tiempo/);assert.equal(calls,5);
});
