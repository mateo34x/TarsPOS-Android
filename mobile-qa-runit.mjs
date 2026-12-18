// QA only. Direct execution creates disposable runsv services and never touches SVDIR.
import {spawn,execFileSync} from 'node:child_process';
import {existsSync,readFileSync,writeFileSync,mkdirSync,mkdtempSync,rmSync,unlinkSync} from 'node:fs';
import {join,isAbsolute} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';

function sv(action,dir) {
  return execFileSync('sv',[action,dir],{encoding:'utf8',timeout:1500,stdio:['ignore','pipe','ignore']});
}
function running(dir) {
  try {
    // The down file controls the next runsv startup. A manual start can still be live.
    const status=sv('status',dir).split(';')[0];
    if (status.includes('want down') || status.includes('paused')) return 0;
    return Number(status.match(/^run: .*: \(pid (\d+)\)/)?.[1] || 0);
  } catch { return 0; }
}

// Only observe the runtime. A stop function belongs to one generation of the mobile agent.
export function supervise(runtime,start,{expires,interval=1000}={}) {
  if (!isAbsolute(runtime) || !Number.isSafeInteger(expires) ||
      expires<=Date.now() || expires-Date.now()>86400000) throw Error('Invalid QA scope');
  let pid=0, release, stopped=false, timer;
  function drop(){
    const close=release;
    release=undefined;
    pid=0;
    close?.();
  }
  function stop(){
    stopped=true;
    clearTimeout(timer);
    drop();
  }
  function tick(){
    if(stopped || Date.now()>=expires) return stop();
    const next=running(runtime);
    if(next!==pid) {
      drop();
      if(next && Date.now()<expires){
        release=start();
        if(typeof release!=='function') throw Error('Missing agent cleanup');
        pid=next;
      }
    }
    timer=setTimeout(tick,Math.min(interval,Math.max(0,expires-Date.now())));
  }
  tick();
  return stop;
}

const here=fileURLToPath(import.meta.url);
const quote=s=>"'"+s.replaceAll("'","'\\''")+"'";
async function until(check) {
  for(let i=0;i<100;i++){
    if(check())return;
    await wait(100);
  }
  throw Error('Timeout waiting for isolated service');
}
async function selfTest(){
  const shell=process.env.PREFIX ? join(process.env.PREFIX,'bin/sh') : '/bin/sh';
  if(!existsSync(shell))throw Error('Missing sh');
  const base=mkdtempSync(join(tmpdir(),'tars-qa-sv-'));
  const children=new Map();
  const dirs=['pos','pet','mobile-pos','mobile-pet'].map(n=>join(base,n));
  const [pos,pet,posAgent,petAgent]=dirs;
  const state=d=>join(d,'active');
  const active=d=>existsSync(state(d)) && Number(readFileSync(state(d),'utf8'))===running(d);
  const alive=p=>p.exitCode===null && !p.signalCode && p.pid;
  const limit=Date.now()+90000;
  const fixture=join(base,'fixture.mjs');
  const script=[
    "import {supervise} from "+JSON.stringify(pathToFileURL(here).href)+";",
    "import {writeFileSync,rmSync} from 'node:fs';",
    "const [runtime,file,end]=process.argv.slice(2);",
    "const stop=supervise(runtime,()=>{",
    "  writeFileSync(file,String(process.pid));",
    "  return ()=>rmSync(file,{force:true});",
    "},{expires:Number(end),interval:200});",
    "process.once('SIGTERM',stop);"
  ].join('\n');
  async function launch(d){
    const p=spawn('runsv',[d],{stdio:'ignore'});
    p.on('error',()=>{});
    children.set(d,p);
    await until(()=>{if(!alive(p))throw Error('runsv not available');try{sv('status',d);return true;}catch{return false;}});
  }
  async function shutdown(d){
    const p=children.get(d);
    if(!p || !alive(p))return;
    p.kill('SIGTERM');
    await until(()=>!alive(p));
  }
  let quitting=false;
  async function cleanup(){
    if(quitting)return;
    quitting=true;
    await Promise.all([...children.keys()].map(shutdown));
    rmSync(base,{recursive:true,force:true});
  }
  for(const sig of ['SIGTERM','SIGINT'])process.once(sig,()=>cleanup().then(()=>process.exit(130)));
  try{
    writeFileSync(fixture,script,{mode:0o600});
    for(const [i,d] of dirs.entries()){
      mkdirSync(d,{mode:0o700});
      const args=i<2 ? ['-e','setTimeout(()=>{},90000)'] :
        [fixture,dirs[i-2],state(d),String(limit)];
      writeFileSync(join(d,'run'),'#!'+shell+'\nif ! kill -0 '+process.pid+' 2>/dev/null; then kill -TERM "$PPID"; exit 1; fi\nexec '+[process.execPath,...args].map(quote).join(' ')+'\n',{mode:0o700});
    }
    const flag=join(pet,'down');
    writeFileSync(flag,'');
    await Promise.all(dirs.map(launch));
    await until(()=>active(posAgent) && running(petAgent));
    await wait(500);
    assert.ok(!running(pet) && !active(petAgent));
    console.log('PASS 1 · PET detenido al inicio, POS disponible');
    const initialPos=running(pos);
    unlinkSync(flag);
    sv('up',pet);
    await until(()=>active(petAgent));
    sv('down',pet);
    await until(()=>!active(petAgent) && !running(pet));
    await wait(1500);
    assert.ok(!running(pet) && !active(petAgent) && active(posAgent));
    console.log('PASS 2 · parada manual respetada');
    sv('up',pet);
    await until(()=>active(petAgent));
    const old=running(petAgent),runtime=running(pet);
    assert.ok(old && runtime);
    sv('kill',petAgent);
    await until(()=>active(petAgent) && running(petAgent)!==old);
    assert.equal(running(pet),runtime);
    console.log('PASS 3 · agente recuperado sin reiniciar PET');
    // Disabling autostart must not detach a live session.
    writeFileSync(flag,'');
    await wait(900);
    assert.equal(running(pet),runtime);
    assert.ok(active(petAgent));
    console.log('PASS 4 · desactivar arranque automático conserva el agente activo');
    sv('down',pet);
    await until(()=>!active(petAgent));
    await shutdown(pet);
    await launch(pet);
    await wait(1200);
    assert.ok(!running(pet) && !active(petAgent));
    assert.ok(active(posAgent) && running(pos)===initialPos);
    console.log('PASS 5 · bloqueo persistente tras reiniciar runsv, POS sin cambios');
    sv('up',pet);
    await until(()=>active(petAgent));
    assert.ok(existsSync(flag) && running(pet) && running(pos)===initialPos);
    console.log('PASS 6 · inicio manual con arranque automático desactivado');
    sv('down',pet);
    await until(()=>!running(pet) && !active(petAgent));
    unlinkSync(flag);
    await shutdown(pet);
    await launch(pet);
    await until(()=>active(petAgent));
    assert.ok(active(posAgent) && running(pos)===initialPos);
    console.log('PASS 7 · arranque habilitado al reiniciar el supervisor de prueba');
  }finally{await cleanup();}
  console.log('PASS · 7 pruebas. Servicios temporales retirados.');
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  await selfTest();
}
