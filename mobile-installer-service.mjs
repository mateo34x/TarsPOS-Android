// Opt-in Termux QA service; registers only tars-mobile-qa-pos/pet.
// Does not install, start, stop, or connect to the existing product runtimes.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import {randomBytes,timingSafeEqual,X509Certificate} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {once} from 'node:events';
import {storeConfig} from './mobile-installer-storage.mjs';
import {privateDirectory,privateRead,productDir,readConfig} from './mobile-installer-read.mjs';
import {startTransport,digest} from './mobile-installer-transport.mjs';
const source=path.dirname(fileURLToPath(import.meta.url));
const require=createRequire(import.meta.url);
const names=['mobile-installer-config.mjs','mobile-installer-storage.mjs','mobile-installer-read.mjs','mobile-installer-transport.mjs','mobile-installer-service.mjs'];
const owner='tars-mobile-qa-service-v1';
const configHash=cfg=>digest(JSON.stringify(cfg));
function binding(m,cfg){if(m.id!==cfg.id||m.configHash!==configHash(cfg))throw Error('Explicit reprovision required')}
const quote=v=>"'"+v.replaceAll("'","'\\''")+"'";
const exists=p=>fs.lstatSync(p,{throwIfNoEntry:false});
function write(file,data,mode=0o600){fs.writeFileSync(file,data,{mode,flag:'wx'})}
function hash(file){return digest(privateRead(file,1024*1024))}
function checkServiceRoot(dir){
  if(!path.isAbsolute(dir)||fs.realpathSync(dir)!==dir)throw Error('Invalid supervisor directory');
  const s=fs.lstatSync(dir);
  if(!s.isDirectory()||s.uid!==process.getuid()||(s.mode&0o022))throw Error('Unsafe supervisor directory');
}
function paths(home,product,svdir){
  const root=productDir(home,product);
  checkServiceRoot(svdir);
  return {root,dir:path.join(root,'service'),link:path.join(svdir,'tars-mobile-qa-'+product)};
}
function manifest(dir,product){
  privateDirectory(dir);
  const m=JSON.parse(privateRead(path.join(dir,'manifest.json')));
  if(m.owner!==owner||m.product!==product||!m.files||Object.keys(m.files).length!==names.length+5)
    throw Error('Unrecognized QA service');
  for(const f of [...names,'run','finish','client.key','cert.pem','tls.key'])
    if(m.files[f]!==hash(path.join(dir,f)))throw Error('QA service integrity failure');
  return m;
}
function ownLink(link,dir){
  const s=exists(link);
  if(s&&(!s.isSymbolicLink()||fs.readlinkSync(link)!==dir))throw Error('Refusing to replace foreign service');
  return !!s;
}
export function installService({home,product,svdir,shell='/bin/sh',openssl='openssl',sv='sv'}){
  const cfg=readConfig(home,product),{root,dir,link}=paths(home,product,svdir);
  if(!path.isAbsolute(shell)||!fs.statSync(shell).isFile())throw Error('Invalid shell');
  const linked=ownLink(link,dir);
  if(exists(dir)){
    binding(manifest(dir,product),cfg);
    if(linked)return false;
    if(!exists(path.join(dir,'down')))throw Error('Refusing to register an enabled service');
    fs.symlinkSync(dir,link);return true;
  }
  if(linked)throw Error('Broken QA link');
  const packageRoot=path.join(source,'mobile-installer-deps','node_modules','ws');
  if(require(path.join(packageRoot,'package.json')).version!=='8.23.2')throw Error('Install locked QA dependency first');
  const stage=fs.mkdtempSync(path.join(root,'.service-'));
  try{
    for(const f of names)write(path.join(stage,f),fs.readFileSync(path.join(source,f)));
    const target=path.join(stage,'mobile-installer-deps/node_modules/ws');
    fs.mkdirSync(path.dirname(target),{recursive:true,mode:0o700});
    fs.cpSync(fs.realpathSync(packageRoot),target,{recursive:true,errorOnExist:true,force:false});
    write(path.join(stage,'client.key'),randomBytes(32).toString('hex'));
    execFileSync(openssl,['req','-x509','-newkey','rsa:2048','-nodes','-days','2','-subj','/CN=tars.invalid','-addext','subjectAltName=DNS:tars.invalid','-keyout',path.join(stage,'tls.key'),'-out',path.join(stage,'cert.pem')],{stdio:'ignore',timeout:15000});
    for(const f of ['tls.key','cert.pem'])fs.chmodSync(path.join(stage,f),0o600);
    write(path.join(stage,'run'),'#!'+shell+'\numask 077\nexec '+[process.execPath,path.join(dir,'mobile-installer-service.mjs'),'serve',home,product].map(quote).join(' ')+'\n',0o700);
    write(path.join(stage,'finish'),'#!'+shell+'\numask 077\nif [ "$1" = 78 ]; then touch down; '+quote(sv)+' down .; else sleep 1; fi\n',0o700);
    write(path.join(stage,'down'),'');
    const files=Object.fromEntries([...names,'run','finish','client.key','cert.pem','tls.key'].map(f=>[f,hash(path.join(stage,f))]));
    write(path.join(stage,'manifest.json'),JSON.stringify({owner,product,id:cfg.id,configHash:configHash(cfg),files}));
    fs.renameSync(stage,dir);
    fs.symlinkSync(dir,link);
    return true;
  }finally{fs.rmSync(stage,{recursive:true,force:true})}
}
export function serviceAction({home,product,svdir,sv='sv'},action){
  const {dir,link}=paths(home,product,svdir);
  if(!ownLink(link,dir))throw Error('QA service not registered');
  const m=manifest(dir,product),down=path.join(dir,'down');
  if(action==='enable'||action==='start'){
    const cfg=readConfig(home,product);
    binding(m,cfg);
  }
  const run=a=>execFileSync(sv,[a,link],{encoding:'utf8',timeout:12000,stdio:['ignore','pipe','pipe']}).trim();
  switch(action){
    case 'status':return run('status');
    case 'start':return run('up'); // manual start; preserves boot setting
    case 'stop':if(!exists(down))write(down,'');return run('force-stop'); // persistent manual stop
    case 'enable':{
      if(exists(down))fs.unlinkSync(down);
      try{return run('up')}catch(e){if(!exists(down))write(down,'');throw e}
    }
    case 'disable':if(!exists(down))write(down,'');return run('status'); // boot only
    case 'unregister':
      if(!exists(down))write(down,'');
      run('force-stop');
      run('exit'); // supervisor exits; unregister only this exact link
      ownLink(link,dir);
      fs.unlinkSync(link);
      return 'QA service unregistered; private identity retained';
    default:throw Error('Unknown QA service action');
  }
}
export function clientProfile(home,product){
  const cfg=readConfig(home,product),dir=path.join(productDir(home,product),'service'),m=manifest(dir,product);
  binding(m,cfg);
  const cert=privateRead(path.join(dir,'cert.pem'));
  return {environment:'qa',product,url:cfg.origin+'/v1/mobile/'+cfg.id+'/client',
    key:privateRead(path.join(dir,'client.key')).toString(),certificate:cert.toString(),
    fingerprint:new X509Certificate(cert).fingerprint256,expires:cfg.expires};
}
export async function serve(home,product){
  const cfg=readConfig(home,product),dir=path.join(productDir(home,product),'service'),m=manifest(dir,product);
  if(source!==dir)throw Error('Invalid installed QA service');
  binding(m,cfg);
  const clientKey=privateRead(path.join(dir,'client.key')).toString();
  const WS=require(path.join(dir,'mobile-installer-deps/node_modules/ws'));
  if(require(path.join(dir,'mobile-installer-deps/node_modules/ws/package.json')).version!=='8.23.2')throw Error('Invalid dependency');
  // Dedicated synthetic backend, dynamically allocated loopback port. Never forwards to product servers.
  const server=http.createServer((req,res)=>{
    const actual=Buffer.from(req.headers.authorization||''),expected=Buffer.from('Bearer '+clientKey);
    res.setHeader('Cache-Control','no-store');
    if(actual.length!==expected.length||!timingSafeEqual(actual,expected)){res.writeHead(401).end();return;}
    if(req.method!=='GET'||req.url!=='/qa/status'){res.writeHead(404).end();return;}
    res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({environment:'qa',product,ready:true}));
  });
  server.requestTimeout=10000;server.headersTimeout=5000;
  server.listen(0,'127.0.0.1');await once(server,'listening');
  let stop;
  try{stop=startTransport({cfg,clientKey,cert:privateRead(path.join(dir,'cert.pem')),key:privateRead(path.join(dir,'tls.key')),backend:server.address().port,WS})}
  catch(e){server.close();throw e}
  let ended=false;
  const finish=code=>{
    if(ended)return;ended=true;clearTimeout(expiry);stop();server.closeAllConnections();server.close();process.exitCode=code;
  };
  const expiry=setTimeout(()=>finish(78),cfg.expires-Date.now());
  for(const sig of ['SIGINT','SIGTERM'])process.once(sig,()=>finish(0));
}
async function main(){
  const [action,...args]=process.argv.slice(2);
  if(action==='serve'){await serve(args[0],args[1]);return;}
  const [product]=args;
  if(!process.env.PREFIX)throw Error('Use Termux for device service registration');
  const home=os.homedir(),svdir=path.join(process.env.PREFIX,'var/service'),shell=path.join(process.env.PREFIX,'bin/sh'),sv=path.join(process.env.PREFIX,'bin/sv');
  if(action==='provision'){
    const file=args[1];
    if(!file)throw Error('Provide a private QA configuration file');
    const cfg=JSON.parse(privateRead(path.resolve(file),4096));
    if(cfg.product!==product)throw Error('Product mismatch');
    // Detect a conflicting sibling before creating a new registration.
    const sibling=path.join(home,'.tars-mobile-qa',product==='pos'?'pet':'pos');
    if(exists(sibling)){
      privateDirectory(sibling);
      const other=JSON.parse(privateRead(path.join(sibling,'config.json'),4096));
      if(other.id===cfg.id||other.key===cfg.key)throw Error('Independent QA identity required');
    }
    storeConfig(home,cfg);
    console.log('QA configuration saved');
    return;
  }
  if(action==='registry'){
    const cfg=readConfig(home,product);
    console.log(JSON.stringify({[cfg.id]:{product,agentHash:digest(cfg.key),expires:cfg.expires}}));
    return;
  }
  if(action==='install'){console.log(installService({home,product,svdir,shell,sv})?'QA service installed, disabled':'Already installed');return;}
  if(action==='profile'){
    const target=path.join(productDir(home,product),'client-profile.json');
    write(target,JSON.stringify(clientProfile(home,product))+'\n');
    console.log('Private client profile saved; do not share publicly');return;
  }
  console.log(serviceAction({home,product,svdir,sv},action));
}
if(process.argv[1]===fileURLToPath(import.meta.url))main().catch(()=>{console.error('QA service action rejected; configuration retained');process.exitCode=78});
