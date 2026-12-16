import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
const dir=path.join(os.homedir(),'.tars-central-agent');
const script=fileURLToPath(new URL('./agent.mjs',import.meta.url));
const read=name=>JSON.parse(fs.readFileSync(path.join(dir,name),'utf8'));
function journal(){try{const j=read('last-job.json');if(['started','uncertain'].includes(j.state))throw Error('Reinicio pendiente de revisión');}catch(e){if(e.code!=='ENOENT')throw e;}}
function identity(){
 const r=read('runtime-version.json');
 if(!Number.isSafeInteger(r.pid)||r.pid<=1)throw Error('PID inválido');
 const args=fs.readFileSync('/proc/'+r.pid+'/cmdline','utf8').split('\0').filter(Boolean);
 if(args.at(-1)!==script||!args.slice(0,-1).some(x=>path.basename(x)==='node'))throw Error('Identidad de proceso no confirmada');
 return r;
}
try{
 switch(process.argv[2]){
 case 'journal':journal();break;
 case 'current':{const r=identity();if(r.version!=='0.0.8')throw Error('Versión anterior');process.kill(r.pid,0);break;}
 case 'orphan':{
  journal();const r=identity();
  if(!['0.0.5','0.0.6','0.0.7','0.0.8'].includes(r.version))throw Error('Versión no reconocida');
  const status=fs.readFileSync('/proc/'+r.pid+'/status','utf8');
  if(!/^PPid:\s+1\s*$/m.test(status))throw Error('Proceso no huérfano');
  journal();if(identity().pid!==r.pid)throw Error('Proceso cambió');
  process.kill(r.pid,'SIGTERM');break;
 }
 default:throw Error('Operación inválida');
 }
}catch(e){if(process.argv[2]!=='current')console.error(e.message);process.exitCode=1;}
