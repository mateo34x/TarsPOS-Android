// Installer adapter for disposable QA homes. Never registers in the device's SVDIR.
import fs from 'node:fs';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {spawn,execFileSync} from 'node:child_process';
import {setTimeout as wait} from 'node:timers/promises';

const source=dirname(fileURLToPath(import.meta.url));
const sha=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const check=(ok,msg)=>{if(!ok) throw Error(msg)};
const quote=s=>"'"+s.replaceAll("'","'\\''")+"'";
const owned='tars-local-qa-v1';
export function createLab(){
  const home=fs.mkdtempSync(join(fs.realpathSync(tmpdir()),'tars-mobile-lab-'));
  fs.writeFileSync(join(home,'.qa-only'),owned,{mode:0o600,flag:'wx'});
  return home;
}
function scope(home,product){
  check(['pos','pet'].includes(product),'Invalid product');
  check(dirname(home)===fs.realpathSync(tmpdir()) && fs.realpathSync(home)===home &&
    home.startsWith(join(dirname(home),'tars-mobile-lab-')) &&
    (fs.statSync(home).mode & 0o077)===0 &&
    fs.readFileSync(join(home,'.qa-only'),'utf8')===owned,'Disposable QA home required');
  const pet=product==='pet';
  return {root:join(home,pet?'.tars-pet':'.tars-pos-installer'),
    runtime:join(home,pet?'tars-pet-runtime':'tars-installer-pos'),dir:join(home,'mobile-'+product)};
}
function validate(home,product){
  const {root,runtime}=scope(home,product);
  for(const d of [runtime,root,join(root,'mobile-qa'),join(root,'mobile-tls')])
    check(fs.realpathSync(d)===d && fs.statSync(d).isDirectory(),'Invalid QA directory');
  check(fs.existsSync(join(root,'pet-mode'))===(product==='pet') &&
    !fs.existsSync(join(root,'baileys_auth_info')),'Product mismatch or WhatsApp present');
  const config=join(root,'mobile-qa/config.json');
  check(fs.lstatSync(config).isFile() && !(fs.statSync(config).mode&0o077),'Private QA config required');
  const cfg=JSON.parse(fs.readFileSync(config));
  const url=new URL(cfg.origin);
  check(cfg.product===product && url.origin===cfg.origin && url.protocol==='https:' &&
    url.hostname==='127.0.0.1' && url.port && /^[a-f0-9-]{36}$/.test(cfg.id) &&
    /^[a-f0-9]{64}$/.test(cfg.key),'Loopback QA config required');
  check(Number.isSafeInteger(cfg.expires) && cfg.expires>Date.now() &&
    cfg.expires-Date.now()<=86400000,'Invalid QA expiration');
  return {root,runtime,expires:cfg.expires};
}
function verify(dir,product){
  check(fs.realpathSync(dir)===dir,'Unexpected service link');
  const marker=join(dir,'.manifest');
  check(fs.lstatSync(marker).isFile(),'Missing installer manifest');
  const m=JSON.parse(fs.readFileSync(marker));
  check(m.owner===owned && m.product===product,'Foreign service');
  for(const name of ['run','finish','mobile-agent.cjs','mobile-qa-install.mjs','mobile-qa-runit.mjs'])
    check(fs.lstatSync(join(dir,name)).isFile() && sha(join(dir,name))===m.files[name],'Changed service file');
}
export function install(home,product,agent){
  const {dir}=scope(home,product);
  validate(home,product);
  check(sha(agent)==='7968a200845ff06002aabd054137e5b0ac6a863934f082d3f587d097daf021ad','Unverified QA agent');
  if(fs.lstatSync(dir,{throwIfNoEntry:false})){
    verify(dir,product);
    for(const name of ['mobile-qa-install.mjs','mobile-qa-runit.mjs'])
      check(sha(join(dir,name))===sha(join(source,name)),'Explicit upgrade required');
    check(sha(join(dir,'mobile-agent.cjs'))===sha(agent),'Agent mismatch');
    return false;
  }
  const stage=fs.mkdtempSync(join(home,'.staging-'));
  try{
    const shell=process.env.PREFIX?join(process.env.PREFIX,'bin/sh'):'/bin/sh';
    check(fs.existsSync(shell),'Missing shell');
    const put=(file,data)=>fs.writeFileSync(join(stage,file),data,{mode:0o700,flag:'wx'});
    put('run','#!'+shell+'\numask 077\nexec '+[process.execPath,join(dir,'mobile-qa-install.mjs'),'--serve',home,product].map(quote).join(' ')+'\n');
    put('finish','#!'+shell+'\nif [ "$1" = 78 ]; then touch down; sv down .; else sleep 1; fi\n');
    for(const f of ['mobile-qa-install.mjs','mobile-qa-runit.mjs'])fs.copyFileSync(join(source,f),join(stage,f));
    fs.copyFileSync(agent,join(stage,'mobile-agent.cjs'));
    const files=Object.fromEntries(fs.readdirSync(stage).map(f=>[f,sha(join(stage,f))]));
    put('.manifest',JSON.stringify({owner:owned,product,files}));
    fs.renameSync(stage,dir);
    return true;
  }finally{fs.rmSync(stage,{recursive:true,force:true});}
}
function supervised(dir){
  let fd;
  try {fd=fs.openSync(join(dir,'supervise/ok'),fs.constants.O_WRONLY|fs.constants.O_NONBLOCK);}
  catch(e){if(!['ENOENT','ENXIO'].includes(e.code))throw e; return false;}
  fs.closeSync(fd);
  return true;
}
export async function launch(home,product){
  const {dir}=scope(home,product);
  verify(dir,product);
  validate(home,product);
  check(!supervised(dir),'Already supervised');
  const child=spawn('runsv',[dir],{stdio:'inherit'});
  let ended=false;
  const done=new Promise(resolve=>{
    child.once('error',()=>{ended=true;resolve()});
    child.once('exit',()=>{ended=true;resolve()});
  });
  async function stop(){
    if(!ended)child.kill('SIGTERM');
    await done;
  }
  for(let i=0;i<80 && !ended;i++){
    await wait(50);
    try{
      const status=execFileSync('sv',['status',dir],{encoding:'utf8',stdio:['ignore','pipe','ignore'],timeout:1000});
      if(!ended && status.startsWith('run:'))return stop;
    }catch{}
  }
  await stop();
  throw Error('Agent supervisor failed to start');
}
// Only remove after the caller has stopped runsv. Keep the runtime and credentials intact.
export function remove(home,product){
  const {dir}=scope(home,product);
  if(!fs.lstatSync(dir,{throwIfNoEntry:false}))return false;
  verify(dir,product);
  const allowed=['run','finish','mobile-agent.cjs','mobile-qa-install.mjs','mobile-qa-runit.mjs','.manifest','supervise','down'];
  check(fs.readdirSync(dir).every(f=>allowed.includes(f)),'Unknown file, refusing removal');
  // runsv holds a POSIX lock, so use its control FIFO to check for an active reader.
  check(!supervised(dir),'Stop supervisor first');
  fs.rmSync(dir,{recursive:true});
  return true;
}
async function serve(home,product){
  const {dir}=scope(home,product);
  check(dir===source,'Run the installed copy only');
  verify(dir,product);
  const {runtime,root,expires}=validate(home,product);
  const {supervise}=await import('./mobile-qa-runit.mjs');
  const {default:agent}=await import('./mobile-agent.cjs');
  const stop=supervise(runtime,()=>{
    validate(home,product);
    return agent.start(root,home,true);
  },{expires,interval:250});
  const expiry=setTimeout(()=>{stop();process.exitCode=78},Math.max(0,expires-Date.now()));
  for(const sig of ['SIGINT','SIGTERM'])process.once(sig,()=>{clearTimeout(expiry);stop()});
}
if(process.argv[1]===fileURLToPath(import.meta.url) && process.argv[2]==='--serve')serve(process.argv[3],process.argv[4]).catch(()=>{
  console.error('QA configuration rejected');process.exitCode=78;
});
