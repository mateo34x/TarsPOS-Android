// Node 24 in Termux. One QA agent, one temporary pairing, no business data.
import {createHash, randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
const hash = s => createHash('sha256').update(s).digest('hex');
const read = file => JSON.parse(readFileSync(file,'utf8'));
const {id,agent} = read('credentials.json');
const record = read('registry.json')[id];
if (!/^[a-f0-9-]{36}$/.test(id) || !/^[a-f0-9]{64}$/.test(agent) ||
    record?.agentHash !== hash(agent) || !Number.isSafeInteger(record.expires) ||
    record.expires < Date.now()+180000) {
  console.error('Revisa el registro de QA y su vigencia (mínimo 3 minutos).');
  process.exit(1);
}
const code = randomBytes(12).toString('hex');
const origin = 'tars-mobile-qa.mateo15rg.workers.dev';
const ws = new WebSocket('wss://'+origin+'/v1/mobile/'+id+'/agent', {headers:{
  Authorization:'Bearer '+agent, 'X-Tars-Slot':'2',
  'X-Tars-Proof':hash(hash('qa-browser:'+code))
}});
ws.binaryType='arraybuffer';
let started=false, count=0, deadline;
function erase(){ if(process.stdout.isTTY) process.stdout.write('\r\x1b[2K'); }
function stop(reason){ erase(); console.error(reason); process.exit(1); }
function arm(ms) {
  clearTimeout(deadline);
  deadline=setTimeout(()=>stop('Tiempo agotado. Genera otro código.'),ms);
}
arm(15000);
ws.onopen=()=>{
  arm(120000);
  console.log('Agente listo. Abre https://'+origin+'/qa/pair#'+id);
  process.stdout.write('Código privado (2 min): '+code.match(/.{4}/g).join(' '));
};
ws.onerror=()=>stop('Error de conexión del agente de QA.');
ws.onmessage=({data})=>{
  if(!started && data==='START'){
    erase(); started=true; arm(20000); console.log('Cliente conectado.'); return;
  }
  if(!started || !(data instanceof ArrayBuffer) || data.byteLength!==17 ||
     new Uint8Array(data)[0]!==count+1 || count>=5) stop('Mensaje inesperado.');
  const reply=new Uint8Array(data);
  reply[0]+=128;
  ws.send(reply);
  count++;
};
ws.onclose=e=>{
  if(count!==5 || e.code!==1000 || !e.wasClean) stop('Cierre incompleto '+e.code);
  clearTimeout(deadline);
  console.log('PASS: 5 respuestas enviadas y cierre limpio 1000.');
};
