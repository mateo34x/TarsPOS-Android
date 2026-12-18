// From the QA branch: node mobile-qa-install.test.cjs <pos-checkout> <pet-checkout>
// Both integration checkouts need central/mobile-qa dependencies. Use Node 24, openssl and runit.
const {resolve}=require('node:path');
const tls=require('node:tls');
const repos={pos:resolve(process.argv[2]),pet:resolve(process.argv[3])};
const {Miniflare}=require(repos.pos+'/central/mobile-qa/node_modules/miniflare');
const fs=require('node:fs'),net=require('node:net'),assert=require('assert/strict');
const {randomUUID,randomBytes,createHash}=require('node:crypto');
const {spawn,execFileSync}=require('child_process'),{once}=require('events'),{setTimeout:sleep}=require('timers/promises');

(async()=>{
const {createLab,install,launch,remove}=await import('./mobile-qa-install.mjs');
const home=createLab();
const key=home+'/key',cert=home+'/cert';
execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1','-keyout',key,'-out',cert],{stdio:'ignore'});
process.env.NODE_EXTRA_CA_CERTS=cert;
const registry={},records={};
for(const product of ['pos','pet']){
 const id=randomUUID(),secret=randomBytes(32).toString('hex'),expires=Date.now()+120000;
 registry[id]={agentHash:createHash('sha256').update(secret).digest('hex'),product,expires};
 records[product]={id,key:secret,product,expires};
}
const mf=new Miniflare({modules:true,modulesRoot:process.cwd(),scriptPath:process.cwd()+'/qa-worker.mjs',compatibilityDate:'2026-07-01',host:'127.0.0.1',https:true,httpsCertPath:cert,httpsKeyPath:key,bindings:{QA_REGISTRY:JSON.stringify(registry)},durableObjects:{QA_CHANNEL:{className:'MobileQA',useSQLite:true}}});
async function until(fn){for(let i=0;i<90;i++){if(fn())return;await sleep(100)}throw Error('time out')}

 require('node:tls').setDefaultCACertificates([fs.readFileSync(cert,'utf8')]);
 try{
 const edge=await mf.ready;
 for(const product of ['pos','pet']){
  const pet=product==='pet',repo=repos[product],agent=repo+'/central/mobile-agent.cjs';
  const root=home+(pet?'/.tars-pet':'/.tars-pos-installer');
  const dir=home+(pet?'/tars-pet-runtime':'/tars-installer-pos'),cfg=records[product];
  const service=home+'/mobile-'+product;
  const deploy=()=>install(home,product,agent);
  const uninstall=()=>remove(home,product);
  for(const d of [root,dir,root+'/mobile-tls',root+'/mobile-qa'])fs.mkdirSync(d);
  fs.symlinkSync(repo+'/central/mobile-qa/node_modules',root+'/node_modules');
  fs.copyFileSync(repo+'/server/commercial/access.js',root+'/access.js');
  if(product==='pet')fs.writeFileSync(root+'/pet-mode','');
  fs.writeFileSync(root+'/.setup-iphone-key',require(root+'/access.js').issue(root,'test'));
  fs.copyFileSync(cert,root+'/mobile-tls/cert.pem');fs.copyFileSync(key,root+'/mobile-tls/key.pem');
  const sockets=new Set();
  const proxy=net.createServer(c=>{
   const up=net.connect(+edge.port,'127.0.0.1'); sockets.add(c);
   function drop(){sockets.delete(c);c.destroy();up.destroy()}
   for(const s of [c,up]){s.on('close',drop);s.on('error',drop)}
   c.pipe(up).pipe(c);
  });
  proxy.listen(0,'127.0.0.1');await once(proxy,'listening');
  const file=root+'/mobile-qa/config.json',origin='https://127.0.0.1:'+proxy.address().port;
  const config=JSON.stringify({...cfg,origin});
  const save=data=>fs.writeFileSync(file,data,{mode:0o600});
  save(JSON.stringify({...cfg,origin:'https://example.com'}));assert.throws(deploy,/Loopback/);
  save(JSON.stringify({...cfg,origin,expires:1}));assert.throws(deploy,/expiration/);
  save(config);
  fs.mkdirSync(root+'/baileys_auth_info');assert.throws(deploy,/WhatsApp/);fs.rmdirSync(root+'/baileys_auth_info');
  fs.mkdirSync(service);assert.throws(deploy);fs.rmdirSync(service);
  const keyBefore=fs.readFileSync(root+'/.setup-iphone-key','utf8');
  fs.writeFileSync(dir+'/run','#!/bin/sh\nexec sleep 90\n',{mode:0o700});
  fs.writeFileSync(dir+'/down','');
  const WS=require(repo+'/central/mobile-qa/node_modules/ws');
  const backend=net.createServer(socket=>{
    socket.on('error',()=>socket.destroy());
    socket.once('data',data=>socket.write(Buffer.concat([Buffer.from(product+':'),data])));
  });
  backend.listen(pet?8866:8766,'127.0.0.1');
  await once(backend,'listening');
  async function exchange(){
    const secret=require(agent).token(keyBefore,cfg.id);
    // A new TCP socket does not guarantee the worker has registered the agent yet.
    let ws;
    for(let attempt=1;attempt<=25;attempt++){
      ws=new WS('wss://127.0.0.1:'+edge.port+'/v1/mobile/'+cfg.id+'/client',{
      headers:{Authorization:'Bearer '+secret},ca:fs.readFileSync(cert),handshakeTimeout:4000
    });
      try{await once(ws,'open');console.log(product,'pairing attempt',attempt);break;}
      catch(error){
        if(attempt===25 || !/response: 401$/.test(error.message))throw error;
        await sleep(250);
      }
    }
    const socket=tls.connect({socket:WS.createWebSocketStream(ws),ca:fs.readFileSync(cert),host:'127.0.0.1'});
    socket.setTimeout(4000,()=>socket.destroy(Error('TLS exchange timeout')));
    try{
      await once(socket,'secureConnect');assert.ok(socket.authorized);
      const challenge=randomBytes(24);
      const response=once(socket,'data');
      socket.write(challenge);
      assert.deepEqual((await response)[0],Buffer.concat([Buffer.from(product+':'),challenge]));
      console.log(product,'PASS authenticated WSS and inner TLS challenge');
    }finally{socket.destroy();ws.terminate();}
  }
  const runner=spawn('runsv',[dir]),sv=op=>execFileSync('sv',[op,dir]);
  let stop;
  try{
   assert.equal(deploy(),true);stop=await launch(home,product);
   await assert.rejects(launch(home,product),/Already supervised/);
   assert.equal(deploy(),false);assert.throws(uninstall,/Stop supervisor/);
   await sleep(650);assert.equal(sockets.size,0);
   assert.ok(fs.existsSync(dir+'/down'));
   console.log(product,'PASS rejected unsafe configurations, installed twice while stopped');
   fs.unlinkSync(dir+'/down');sv('up');await until(()=>sockets.size===3);await sleep(1200);assert.equal(sockets.size,3);
   await exchange();
   sv('down');await until(()=>sockets.size===0);await sleep(1800);assert.equal(sockets.size,0);
   sv('up');await until(()=>sockets.size===3);await sleep(1200);assert.equal(sockets.size,3);
   const status=()=>execFileSync('sv',['status',service],{encoding:'utf8'});
   const pid=()=>status().match(/pid (\d+)/)?.[1];
   const before=pid(),runtime=sv('status').toString().match(/pid (\d+)/)[1];
   assert.ok(before);
   execFileSync('sv',['kill',service]);
   await until(()=>pid()&&pid()!==before&&sockets.size===3);
   await exchange();
   assert.equal(deploy(),false);
   await stop();await until(()=>sockets.size===0);
   assert.equal(uninstall(),true);assert.equal(uninstall(),false);
   assert.equal(fs.readFileSync(file,'utf8'),config);
   assert.equal(fs.readFileSync(root+'/.setup-iphone-key','utf8'),keyBefore);
   assert.equal(sv('status').toString().match(/pid (\d+)/)[1],runtime);
   console.log(product,'PASS crash recovery, repeated removal, configuration and PID unchanged');
   console.log(product,'PASS connections 0 3 0 3 0, runtime unaffected');
  } finally {await stop?.();runner.kill();await once(runner,'exit');backend.close();proxy.close();for(const c of sockets)c.destroy()}
 }
 }finally{await mf.dispose();fs.rmSync(home,{recursive:true,force:true})}
})()
