import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {randomBytes,randomUUID,X509Certificate} from 'node:crypto';
import {execFileSync,fork} from 'node:child_process';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {once} from 'node:events';
import {validateMobileConfig} from '../mobile-installer-config.mjs';
import {privateDirectory,privateRead} from '../mobile-installer-read.mjs';
import {startTransport,clientToken,digest} from '../mobile-installer-transport.mjs';

const source=path.dirname(fileURLToPath(import.meta.url)), repo=path.dirname(source),require=createRequire(import.meta.url);
const QA='https://tars-mobile-qa.mateo15rg.workers.dev', marker='tars-commercial-mobile-qa-v2';
const own=process.getuid(),exists=p=>fs.lstatSync(p,{throwIfNoEntry:false}),q=v=>"'"+v.replaceAll("'","'\\''")+"'";
const write=(p,v,mode=0o600)=>fs.writeFileSync(p,v,{mode,flag:'wx'});
function dir(p){if(!exists(p))fs.mkdirSync(p,{mode:0o700});return privateDirectory(p);}
function rootOf(home,product,create=false){
 if(!['pos','pet'].includes(product)||!path.isAbsolute(home)||fs.realpathSync(home)!==home||fs.statSync(home).uid!==own)throw Error('Invalid QA home');
 const base=path.join(home,'.tars-mobile-candidates'),root=path.join(base,product);
 if(create){dir(base);return dir(root)}
 privateDirectory(base);return privateDirectory(root);
}
function svcRoot(svdir){const s=fs.lstatSync(svdir);if(fs.realpathSync(svdir)!==svdir||!s.isDirectory()||s.uid!==own||(s.mode&0o022))throw Error('Invalid supervisor directory');return svdir}
function paths(home,product,svdir,create=false){const root=rootOf(home,product,create),service=path.join(root,'service'),link=path.join(svcRoot(svdir),'tars-mobile-candidate-'+product);return {root,service,link}}
function lock(root,fn){
 const p=path.join(root,'.operation');
 fs.mkdirSync(p,{mode:0o700}); // no concurrent mutation; manual inspection if interrupted
 return Promise.resolve().then(fn).finally(()=>fs.rmdirSync(p));
}
function identity(root,name='identity.json',now=Date.now(),allowExpired=false){
 const a=JSON.parse(privateRead(path.join(root,name),32768));
 if(Object.keys(a).sort().join(',')!=='cert,cfg,clientKey,tlsKey'||!a.cfg||!Number.isSafeInteger(a.cfg.expires))throw Error('Invalid identity');
 validateMobileConfig(a.cfg,allowExpired&&a.cfg.expires<=now?a.cfg.expires-1:now);
 if(a.cfg.product!==path.basename(root)||!(/^[a-f0-9]{64}$/).test(a.clientKey)||a.clientKey===a.cfg.key)throw Error('Invalid client identity');
 const cert=new X509Certificate(a.cert);
 if(!cert.checkHost('tars.invalid')||(!allowExpired&&Date.parse(cert.validTo)<=a.cfg.expires))throw Error('Invalid QA TLS certificate');
 return a;
}
function generateTLS(root,openssl='openssl'){
 const stage=fs.mkdtempSync(path.join(root,'.identity-'));
 try{
  execFileSync(openssl,['req','-x509','-newkey','rsa:2048','-nodes','-days','3','-subj','/CN=tars.invalid',
   '-addext','subjectAltName=DNS:tars.invalid','-addext','basicConstraints=critical,CA:FALSE',
   '-addext','keyUsage=critical,digitalSignature,keyEncipherment','-addext','extendedKeyUsage=serverAuth',
   '-keyout',path.join(stage,'key'),'-out',path.join(stage,'cert')],{stdio:'ignore',timeout:15000});
  const cert=fs.readFileSync(path.join(stage,'cert'),'utf8'),tlsKey=fs.readFileSync(path.join(stage,'key'),'utf8');
  const parsed=new X509Certificate(cert);
  if(!parsed.checkHost('tars.invalid')||!parsed.keyUsage?.includes('1.3.6.1.5.5.7.3.1'))throw Error('Invalid TLS server certificate');
  return {cert,tlsKey};
 }finally{fs.rmSync(stage,{recursive:true,force:true})}
}
function generate(root,product,openssl='openssl'){
 const cfg={environment:'qa',product,origin:QA,id:randomUUID(),key:randomBytes(32).toString('hex'),expires:Date.now()+86400000};
 return {cfg,clientKey:randomBytes(32).toString('hex'),...generateTLS(root,openssl)};
}
export function registry(a){return {[a.cfg.id]:{product:a.cfg.product,agentHash:digest(a.cfg.key),expires:a.cfg.expires}}}
function matchLink(p){const s=exists(p.link);if(s&&(!s.isSymbolicLink()||fs.readlinkSync(p.link)!==p.service))throw Error('Foreign service, not modified');return !!s}
function hashFile(p){return digest(privateRead(p,4*1024*1024))}
function verify(p,product){
 privateDirectory(p.service);
 const m=JSON.parse(privateRead(path.join(p.service,'manifest.json'),65536));
 if(m.owner!==marker||m.product!==product||!m.files||Object.keys(m.files).length<10)throw Error('Invalid QA service');
 for(const [name,hash] of Object.entries(m.files)){
  if(!/^(?:qa-mobile\/|code\/|mobile-installer-)[a-zA-Z0-9_.-]+$/.test(name)&&!['run','finish'].includes(name))throw Error('Invalid manifest path');
  if(hashFile(path.join(p.service,name))!==hash)throw Error('QA service altered');
 }
 privateDirectory(path.join(p.root,'data'));
 return m;
}
function fileCopy(a,b){const s=fs.lstatSync(a);if(!s.isFile())throw Error('Unexpected source link');write(b,fs.readFileSync(a));}
export async function install({home,product,svdir,shell='/bin/sh',sv='sv',openssl='openssl',checkout=repo}){
 if(!path.isAbsolute(shell)||!fs.statSync(shell).isFile())throw Error('Invalid shell');
 if(fs.readFileSync(path.join(checkout,'qa-mobile/product.txt'),'utf8').trim()!==product)throw Error('Wrong product checkout');
 const p=paths(home,product,svdir,true);
 return lock(p.root,async()=>{
  const linked=matchLink(p);
  if(exists(p.service)){
   verify(p,product);
   if(!linked){if(!exists(path.join(p.service,'down')))throw Error('Service is enabled');fs.symlinkSync(p.service,p.link)}
   return false;
  }
  if(linked||exists(path.join(p.root,'identity.json'))||exists(path.join(p.root,'data')))throw Error('Partial installation, preserve for review');
  const staging=fs.mkdtempSync(path.join(p.root,'.install-'));
  const files={};
  function put(name,content,mode=0o600){write(path.join(staging,name),content,mode);files[name]=hashFile(path.join(staging,name))}
  try{
   fs.mkdirSync(path.join(staging,'qa-mobile'),{mode:0o700});fs.mkdirSync(path.join(staging,'code'),{mode:0o700});
   for(const f of ['mobile-installer-config.mjs','mobile-installer-read.mjs','mobile-installer-transport.mjs','qa-mobile/installer.mjs','qa-mobile/backend.cjs'])put(f,fs.readFileSync(path.join(checkout,f)));
   const commercial=path.join(checkout,'server/commercial');
   for(const f of fs.readdirSync(commercial).filter(x=>/^[a-zA-Z0-9_.-]+\.js$/.test(x)&&x!=='index.js'&&!x.includes('-test.'))){
    if(!fs.lstatSync(path.join(commercial,f)).isFile())throw Error('Unexpected source link');put('code/'+f,fs.readFileSync(path.join(commercial,f)));
   }
   put('code/config.cjs',fs.readFileSync(path.join(checkout,'server/installer/config.cjs')));
   // Insert read-only QA supervisor response at the authenticated API boundary.
   const api=path.join(staging,'code/app-api.js'),raw=fs.readFileSync(api,'utf8');
   if(!raw.includes('qaControl')||!raw.includes("route === '/api/server-control'"))throw Error('Missing QA API contract');
   if(product==='pet'&&!exists(path.join(staging,'code/pet.js')))throw Error('PET backend missing');
   const ws=path.join(checkout,'mobile-installer-deps/node_modules/ws');
   if(JSON.parse(fs.readFileSync(path.join(ws,'package.json'))).version!=='8.23.2')throw Error('Install locked QA dependencies first');
   fs.mkdirSync(path.join(staging,'node_modules'),{mode:0o700});fs.cpSync(fs.realpathSync(ws),path.join(staging,'node_modules/ws'),{recursive:true,errorOnExist:true,force:false});
   put('run','#!'+shell+'\numask 077\nexec '+[process.execPath,path.join(p.service,'qa-mobile/installer.mjs'),'serve',home,product].map(q).join(' ')+'\n',0o700);
   put('finish','#!'+shell+'\numask 077\nif [ "$1" = 78 ]; then touch down; '+q(sv)+' down .; else sleep 1; fi\n',0o700);
   write(path.join(staging,'down'),'');write(path.join(staging,'manifest.json'),JSON.stringify({owner:marker,product,files}));
   const a=generate(p.root,product,openssl);
   write(path.join(p.root,'identity.json'),JSON.stringify(a));dir(path.join(p.root,'data'));
   fs.renameSync(staging,p.service);fs.symlinkSync(p.service,p.link);
   return true;
  }finally{fs.rmSync(staging,{recursive:true,force:true})}
 });
}
// In-place QA backend update; credentials and business data are outside service files.
export async function upgradeBackend({home,product,svdir,sv='sv',checkout=repo}){
 const p=paths(home,product,svdir);
 return lock(p.root,async()=>{
  const manifest=verify(p,product);if(!matchLink(p))throw Error('Service not registered');
  if(fs.readFileSync(path.join(checkout,'qa-mobile/product.txt'),'utf8').trim()!==product)throw Error('Wrong product checkout');
  const name='qa-mobile/backend.cjs',target=path.join(p.service,name),mf=path.join(p.service,'manifest.json'),down=path.join(p.service,'down');
  const candidate=path.join(checkout,name), stat=fs.lstatSync(candidate);
  if(!stat.isFile()||stat.size>4*1024*1024)throw Error('Invalid backend source');
  const next=fs.readFileSync(candidate);
  if(!next.includes('server.keepAliveTimeout=60000;server.headersTimeout=65000;'))throw Error('Backend stability version required');
  if(manifest.files[name]===digest(next))return 'QA backend already current';
  const a=identity(p.root),old=privateRead(target,4*1024*1024),oldManifest=privateRead(mf,65536);
  const status=command(sv,p.link,'status'),wasRunning=status.startsWith('run:'),hadDown=!!exists(down);
  if(!wasRunning&&!status.startsWith('down:'))throw Error('Unknown supervisor state');
  const backup=path.join(p.root,'.backend-upgrade-backup');fs.mkdirSync(backup,{mode:0o700});
  write(path.join(backup,'backend.cjs'),old);write(path.join(backup,'manifest.json'),oldManifest);
  write(path.join(backup,'state.json'),JSON.stringify({wasRunning,hadDown}));
  function replace(file,contents){const tmp=file+'.upgrade-'+randomUUID();write(tmp,contents);fs.renameSync(tmp,file)}
  function restoreDown(){if(hadDown){if(!exists(down))write(down,'')}else if(exists(down))fs.unlinkSync(down)}
  let stopped=false,changed=false;
  try{
   if(!exists(down))write(down,'');
   command(sv,p.link,'force-stop');
   if(!command(sv,p.link,'status').startsWith('down:'))throw Error('Stop not confirmed');
   stopped=true;changed=true;replace(target,next);
   manifest.files[name]=digest(next);replace(mf,JSON.stringify(manifest));verify(p,product);
   const backend=await startBackend(p.service,p.root,product,a);
   try{
    const response=await fetch('http://127.0.0.1:'+backend.port+'/api/server-control?mode=test',{headers:{Authorization:'Bearer '+a.clientKey},signal:AbortSignal.timeout(5000),redirect:'error'});
    if(!response.ok||(await response.json()).product!==product)throw Error('Updated backend failed probe');
   }finally{backend.stop();await backend.exit}
   restoreDown();
   if(wasRunning)command(sv,p.link,hadDown?'once':'up');
   fs.rmSync(backup,{recursive:true,force:true});
   return 'PASS QA backend updated; existing identity and data retained';
  }catch(error){
   // Never rewrite live files. Leave the durable backup if rollback cannot be verified.
   if(stopped&&changed){
    command(sv,p.link,'force-stop');
    if(!command(sv,p.link,'status').startsWith('down:'))throw Error('Rollback stop failed; backup retained');
    replace(target,old);replace(mf,oldManifest);verify(p,product);
   }
   restoreDown();
   if(wasRunning)command(sv,p.link,hadDown?'once':'up');
   fs.rmSync(backup,{recursive:true,force:true});throw error;
  }
 });
}
export function profile(a){return {product:a.cfg.product,url:a.cfg.origin+'/v1/mobile/'+a.cfg.id+'/client',fingerprint:new X509Certificate(a.cert).fingerprint256,key:a.clientKey,expires:a.cfg.expires}}
export async function renewCertificate({home,product,svdir,sv='sv',openssl='openssl'}){
 const p=paths(home,product,svdir);
 return lock(p.root,async()=>{
  verify(p,product);if(!matchLink(p))throw Error('Service not registered');
  const current=identity(p.root,'identity.json',Date.now(),true);
  const next={...current,...generateTLS(p.root,openssl)};
  const parsed=new X509Certificate(next.cert);
  if(!parsed.keyUsage?.includes('1.3.6.1.5.5.7.3.1')||Date.parse(parsed.validTo)<=Date.now()+86400000)throw Error('Invalid renewed certificate');
  const pending=path.join(p.root,'.certificate-pending.json'),backup=path.join(p.root,'.certificate-backup.json');
  write(pending,JSON.stringify(next));
  const status=command(sv,p.link,'status'),wasRunning=status.startsWith('run:'),normallyDown=status.includes('normally down');
  if(wasRunning){command(sv,p.link,'force-stop');if(!command(sv,p.link,'status').startsWith('down:'))throw Error('Stop not confirmed')}
  fs.renameSync(path.join(p.root,'identity.json'),backup);
  try{
   fs.renameSync(pending,path.join(p.root,'identity.json'));
   if(wasRunning)command(sv,p.link,normallyDown?'once':'up');
   fs.unlinkSync(backup);
   return profile(next);
  }catch(error){
   if(exists(path.join(p.root,'identity.json')))fs.renameSync(path.join(p.root,'identity.json'),pending);
   fs.renameSync(backup,path.join(p.root,'identity.json'));
   if(wasRunning)try{command(sv,p.link,normallyDown?'once':'up')}catch{}
   throw error;
  }finally{if(exists(pending))fs.unlinkSync(pending)}
 });
}
export async function stageRenew({home,product,openssl='openssl'}){
 const root=rootOf(home,product);
 return lock(root,()=>{identity(root,'identity.json',Date.now(),true);const f=path.join(root,'pending.json');if(exists(f))return registry(identity(root,'pending.json'));const a=generate(root,product,openssl);write(f,JSON.stringify(a));return registry(a)});
}
async function preflight(a,WS){
 const ws=new WS(a.cfg.origin.replace('https:','wss:')+'/v1/mobile/'+a.cfg.id+'/agent',{headers:{Authorization:'Bearer '+a.cfg.key,'X-Tars-Proof':digest(clientToken(a.clientKey,a.cfg.id)),'X-Tars-Slot':'0'},followRedirects:false,handshakeTimeout:5000,perMessageDeflate:false});
 try{await once(ws,'open')}finally{ws.terminate()}
}
function command(sv,link,a){return execFileSync(sv,[a,link],{encoding:'utf8',timeout:12000,stdio:['ignore','pipe','pipe']}).trim()}
export async function activate({home,product,svdir,sv='sv',verifyPending=preflight}){
 const p=paths(home,product,svdir);
 return lock(p.root,async()=>{
  verify(p,product);if(!matchLink(p))throw Error('Service not registered');
  const newId=identity(p.root,'pending.json'),old=identity(p.root,'identity.json',Date.now(),true);
  if(newId.cfg.id===old.cfg.id||newId.cfg.key===old.cfg.key||newId.clientKey===old.clientKey)throw Error('Rotation did not replace credentials');
  const WS=require(path.join(p.service,'node_modules/ws'));
  await verifyPending(newId,WS); // Worker must accept pending identity before stopping old service.
  const down=path.join(p.service,'down');if(!exists(down))write(down,'');
  command(sv,p.link,'force-stop');
  if(!command(sv,p.link,'status').startsWith('down:'))throw Error('Stop not confirmed');
  // One atomic rename changes agent, client and TLS credentials together.
  // Data remains outside identity files and the service remains stopped.
  fs.renameSync(path.join(p.root,'pending.json'),path.join(p.root,'identity.json'));
  return registry(newId);
 });
}
export function control({home,product,svdir,sv='sv'},action){
 const p=paths(home,product,svdir);verify(p,product);if(!matchLink(p))throw Error('Service not registered');
 const down=path.join(p.service,'down'),run=x=>command(sv,p.link,x);
 if(['start','enable'].includes(action))identity(p.root);
 if(action==='start')return run('up');
 if(action==='stop'){if(!exists(down))write(down,'');return run('force-stop')}
 if(action==='status')return run('status');
 if(action==='disable'){if(!exists(down))write(down,'');return run('status')}
 if(action==='enable'){if(exists(down))fs.unlinkSync(down);try{return run('up')}catch(e){if(!exists(down))write(down,'');throw e}}
 if(action==='unregister'){if(!exists(down))write(down,'');run('force-stop');run('exit');matchLink(p);fs.unlinkSync(p.link);return 'Unregistered; QA data retained'}
 throw Error('Unknown action');
}
export async function startBackend(service,root,product,a){
 const data=privateDirectory(path.join(root,'data'));
 const child=fork(path.join(service,'qa-mobile/backend.cjs'),[product,data,path.join(service,'code')],{cwd:data,env:{HOME:data,PATH:process.env.PATH,TARS_WS_PATH:path.join(service,'node_modules/ws')},execArgv:[],stdio:['ignore','ignore','ignore','ipc']});
 const exit=once(child,'exit');const timer=setTimeout(()=>child.kill('SIGTERM'),10000);
 try{child.send({key:a.clientKey});const info=await Promise.race([once(child,'message').then(x=>x[0]),exit.then(()=>{throw Error('QA backend failed')})]);
  if(!Number.isInteger(info.port)||info.port<1024||info.port>65535)throw Error('Invalid QA backend');
  return {port:info.port,child,exit,stop:()=>{if(child.connected)child.disconnect();}};
 }catch(e){child.kill('SIGTERM');throw e}finally{clearTimeout(timer)}
}
async function serve(home,product){
 const root=rootOf(home,product),service=path.join(root,'service'),p={root,service};
 if(repo!==service)throw Error('Installed service required');
 verify(p,product);const a=identity(root),backend=await startBackend(service,root,product,a);
 let stop;try{stop=startTransport({...a,cfg:a.cfg,cert:a.cert,key:a.tlsKey,clientKey:a.clientKey,backend:backend.port,WS:require(path.join(service,'node_modules/ws'))})}catch(e){backend.stop();throw e}
 let ended=false;
 const finish=code=>{if(ended)return;ended=true;clearTimeout(expiry);stop();backend.stop();process.exitCode=code;};
 const expiry=setTimeout(()=>finish(78),Math.max(0,a.cfg.expires-Date.now()));
 backend.exit.then(()=>finish(78));
 for(const sig of ['SIGTERM','SIGINT'])process.once(sig,()=>finish(0));
}
async function main(){
 const [action,product,extra]=process.argv.slice(2);
 if(action==='serve'){await serve(product,extra);return;}
 if(!process.env.PREFIX)throw Error('Use Termux');
 const home=os.homedir(),svdir=path.join(process.env.PREFIX,'var/service'),sv=path.join(process.env.PREFIX,'bin/sv'),shell=path.join(process.env.PREFIX,'bin/sh');
 const opts={home,product,svdir,sv,shell};
 if(action==='install'){console.log(await install(opts)?'QA installed; disabled':'QA already installed');return;}
 const root=rootOf(home,product);
 if(action==='registry'){console.log(JSON.stringify(registry(identity(root,extra==='pending'?'pending.json':'identity.json'))));return}
 if(action==='upgrade-backend'){console.log(await upgradeBackend(opts));return}
 if(action==='renew-cert'){if(!process.stdout.isTTY)throw Error('Display private profile only in Termux');console.log(JSON.stringify(await renewCertificate(opts),null,2));return}
 if(action==='stage-renew'){console.log(JSON.stringify(await stageRenew(opts)));return}
 if(action==='activate-renew'){console.log(JSON.stringify(await activate(opts)));return}
 if(action==='profile'){if(!process.stdout.isTTY)throw Error('Display private profile only in Termux');console.log(JSON.stringify(profile(identity(root)),null,2));return}
 if(action==='start'||action==='enable'){const a=identity(root);await preflight(a,require(path.join(root,'service/node_modules/ws')));}
 console.log(control(opts,action));
}
if(process.argv[1]===fileURLToPath(import.meta.url))main().catch(()=>{console.error('QA action rejected; existing data retained. Check registration, expiry and supervisor.');process.exitCode=78;});
