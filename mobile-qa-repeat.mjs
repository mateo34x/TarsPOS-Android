// Foreground supervisor for the two-device QA demo. Never starts the POS or PET API.
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';

const fingerprint = '3980007c01f1df7a50951482d020028a789cacaa0ce600ddf9861fae784f0edd';
const digest = value => createHash('sha256').update(value).digest('hex');
const agentPath = new URL('./mobile-qa-agent.mjs', import.meta.url);
const read = name => JSON.parse(readFileSync(name, 'utf8'));
function ready() {
  try {
    if (digest(readFileSync(agentPath)) !== fingerprint)
      return 'El archivo del agente no coincide con la versión de QA.';
    const {id, agent} = read('credentials.json');
    const entry = read('registry.json')[id];
    if (!/^[a-f0-9-]{36}$/.test(id) || !/^[a-f0-9]{64}$/.test(agent) ||
        entry?.agentHash !== digest(agent) || !Number.isSafeInteger(entry.expires))
      return 'Credenciales y registro de QA incompatibles.';
    if (entry.expires <= Date.now()+181000) return 'Vigencia insuficiente. Renueva el registro de QA.';
  } catch { return 'Revisa los archivos del agente y las credenciales de QA.'; }
}

const controller = new AbortController();
const {signal} = controller;
let child;
function stop() {
  controller.abort();
  child?.kill('SIGTERM');
}
process.on('SIGINT',stop);
process.on('SIGTERM',stop);

function attempt() {
  return new Promise(resolve=>{
    child=spawn(process.execPath,[fileURLToPath(agentPath)],{stdio:'inherit'});
    child.on('error',()=>controller.abort());
    child.once('close',code=>{child=undefined; resolve(code===0);});
  });
}

async function run() {
  if (!process.stdout.isTTY) {
    console.error('Ejecuta en Termux sin redirigir la salida del código privado.');
    return 1;
  }
  let passed=0, failures=0;
  while (!signal.aborted && passed<2) {
    const problem=ready();
    if (problem) { console.error(problem); return 1; }
    console.log('Sesión '+(passed+1)+'/2 · Usa solo el código actual. Ctrl+C para detener.');
    const ok=await attempt();
    if (signal.aborted) break;
    if (ok) {
      passed++;
      failures=0;
      if (passed===1) console.log('Recarga la página del iPhone para la segunda sesión.');
    } else {
      failures++;
      if (failures>=6) { console.error('Prueba incompleta. Límite de reintentos alcanzado.'); return 1; }
      const delay=Math.min(16,2**(failures-1));
      console.log('Nueva conexión en '+delay+' s. Se generará un código diferente.');
      try { await sleep(delay*1000,undefined,{signal}); }
      catch (e) { if (!signal.aborted) throw e; }
    }
  }
  if (signal.aborted) { console.log('\r\x1b[2KPrueba detenida.'); return 130; }
  console.log('PASS · REDMI: 2 sesiones, 10 respuestas enviadas y 2 cierres limpios.');
  return 0;
}
process.exitCode=await run();
