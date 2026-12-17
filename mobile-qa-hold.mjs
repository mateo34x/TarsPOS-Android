// Node 24 / Termux. One QA pair, no retries or replacement sockets.
import {readFileSync} from 'node:fs';
import {createHash, randomBytes} from 'node:crypto';

const interval = 30000, limit = 31, maxGap = 45000, timeout = 12000;
const sha = value => createHash('sha256').update(value).digest('hex');
const read = name => JSON.parse(readFileSync(name, 'utf8'));
function credentials() {
  try {
    const {id,agent} = read('credentials.json');
    const record = read('registry.json')[id];
    if (/^[a-f0-9-]{36}$/.test(id) && /^[a-f0-9]{64}$/.test(agent) &&
        record.agentHash === sha(agent) && Number.isSafeInteger(record.expires) &&
        record.expires > Date.now() + (limit-1)*interval + 120000) return {id,agent};
  } catch {}
  console.error('Revisa los archivos de QA y la vigencia del registro (mínimo 17 minutos).');
  process.exit(1);
}
const {id,agent} = credentials();
const client = randomBytes(32).toString('hex');
const url = 'wss://tars-mobile-qa.mateo15rg.workers.dev/v1/mobile/'+id+'/';
let timer, stage='agente', count=0, closed=0, paired=false, echoed=false;
let a,c,pending,start,last,sent,peak=0,longest=0;
function fail(reason) {
  console.error('FAIL',stage,reason,'ecos',count,'intervalo máximo (ms)',longest);
  process.exit(1);
}
function arm() {
  clearTimeout(timer);
  timer=setTimeout(()=>fail('tiempo agotado'),timeout);
}
function connect(role,secret,extra={}) {
  stage=role;
  arm();
  const ws=new WebSocket(url+role,{headers:{Authorization:'Bearer '+secret,...extra}});
  ws.binaryType='arraybuffer';
  ws.onerror=()=>fail('error de conexión '+role);
  ws.onclose=e=>{
    console.log(role,'cierre',e.code,'limpio',e.wasClean);
    if(stage!=='cierre'||e.code!==1000||!e.wasClean) fail('cierre inesperado');
    if(++closed===2) {
      clearTimeout(timer);
      console.log('PASS · 1 sesión,',count,'ecos, 2 cierres limpios. Duración (s)',
        Math.round((last-start)/1000),'intervalo máximo (ms)',longest,'ida y vuelta máxima (ms)',peak);
    }
  };
  return ws;
}
function send() {
  stage='eco';
  arm();
  sent=Date.now();
  if(!count) start=sent;
  pending=randomBytes(24);
  echoed=false;
  c.send(pending);
}
function matches(data) {
  return pending && data instanceof ArrayBuffer && pending.equals(Buffer.from(data));
}
a=connect('agent',agent,{'X-Tars-Proof':sha(client),'X-Tars-Slot':'1'});
a.onmessage=({data})=>{
  if(!paired && data==='START'){paired=true;return;}
  if(!paired || echoed || !matches(data))fail('solicitud inesperada');
  echoed=true;
  a.send(data);
};
a.onopen=()=>{
  c=connect('client',client);
  c.onopen=send;
  c.onmessage=({data})=>{
    if(!echoed || !matches(data))fail('respuesta inesperada');
    clearTimeout(timer);
    pending=null;
    const now=Date.now(), elapsed=now-sent, gap=count?now-last:0;
    longest=Math.max(longest,gap);
    peak=Math.max(peak,elapsed);
    if(elapsed<0 || gap<0 || elapsed>timeout || gap>maxGap)fail('pausa excesiva o cambio de reloj');
    last=now;
    count++;
    console.log(new Date().toISOString(),count+'/'+limit,'ida y vuelta (ms)',elapsed,'intervalo (ms)',gap);
    if(count===1)console.log('LISTO · Bloquea la pantalla y deja los datos móviles activos.');
    if(count===limit){
      if(now-start<(limit-1)*interval)fail('duración insuficiente');
      stage='cierre';
      arm();
      c.close(1000,'QA complete');
    }else{
      stage='espera';
      setTimeout(send,interval);
    }
  };
};
