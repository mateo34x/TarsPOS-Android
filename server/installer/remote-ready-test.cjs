'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),https=require('node:https');
const {execFileSync}=require('node:child_process');
const {verify,fingerprint}=require('./remote-ready.cjs');
test('TLS onboarding verifies real certificate, authentication and contract',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tars-remote-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const keyfile=path.join(dir,'key.pem'),certfile=path.join(dir,'cert.pem');
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-sha256','-nodes','-days','1','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1','-addext','basicConstraints=critical,CA:FALSE','-addext','extendedKeyUsage=serverAuth','-keyout',keyfile,'-out',certfile],{stdio:'ignore'});
 const pem=fs.readFileSync(certfile),key='a'.repeat(64);
 let mode='valid';
 const server=https.createServer({key:fs.readFileSync(keyfile),cert:pem},(req,res)=>{
  if(mode==='open'){res.writeHead(200);res.end('{}');return;}
  if(req.headers.authorization!=='Bearer '+key){res.writeHead(401);res.end();return;}
  res.writeHead(200,{'Content-Type':'application/json'});
  res.end(JSON.stringify(mode==='valid'?{deployment:'commercial',catalogRevision:0,products:[]}:{deployment:'pilot'}));
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const input={ip:'127.0.0.1',port:server.address().port,pem,key};
 const pin=await verify(input);
 assert.match(pin,/^[a-f0-9]{64}$/);
 assert.notEqual(pin,'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
 assert.throws(()=>fingerprint(Buffer.alloc(0),'127.0.0.1'));
 assert.throws(()=>fingerprint(pem,'192.168.1.2'),/no válido/);
 await assert.rejects(verify({...input,key:'b'.repeat(64)}),/401/);
 mode='invalid';await assert.rejects(verify(input),/incompatible/);
 mode='open';await assert.rejects(verify(input),/HTTP 401/);
});
