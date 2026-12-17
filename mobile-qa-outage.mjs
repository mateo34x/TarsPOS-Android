// Termux / Node 24. Run only against the dedicated QA Worker.
import {readFileSync} from 'node:fs';
import {createHash, randomUUID} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';

const hash = value => createHash('sha256').update(value).digest('hex');
function credentials() {
  const read = file => JSON.parse(readFileSync(file, 'utf8'));
  try {
    const {id, agent, client} = read('credentials.json');
    const record = read('registry.json')[id];
    const valid = token => typeof token === 'string' && /^[a-f0-9]{64}$/.test(token);
    if (/^[a-f0-9-]{36}$/.test(id) && valid(agent) && valid(client) &&
        record.agentHash === hash(agent) && Number.isSafeInteger(record.expires)) {
      if (record.expires <= Date.now() + 180000) return null;
      return {id, agent, client};
    }
  } catch {}
  console.error('Revisa credentials.json y registry.json en el directorio de QA.');
  process.exit(1);
}
const keys = credentials();
if (!keys) {
  console.error('Registro vencido o con menos de 3 minutos de vigencia.');
  process.exit(1);
}
const base = 'wss://tars-mobile-qa.mateo15rg.workers.dev/v1/mobile/' + keys.id;
const limit = setTimeout(() => {
  console.error('INCONCLUSO: límite total de 3 minutos.');
  process.exit(1);
}, 180000);

function session(recovery) {
  return new Promise(resolve => {
    let agent, client, deadline, next, expected, stage = 'agente';
    let started = false, done = false, count = 0, closed = 0;
    function finish(status) {
      if (done) return;
      done = true;
      clearTimeout(deadline);
      clearTimeout(next);
      for (const socket of [client, agent]) {
        if (socket && socket.readyState < 2) {
          try { socket.close(); } catch {}
        }
      }
      resolve({status, stage, count});
    }
    function arm(ms = 8000) {
      clearTimeout(deadline);
      deadline = setTimeout(() => finish('timeout'), ms);
    }
    function probe() {
      if (done) return;
      stage = 'eco';
      expected = randomUUID();
      arm();
      try { client.send(new TextEncoder().encode(expected)); }
      catch { finish('error'); }
    }
    function connect(role, extra = {}) {
      const socket = new WebSocket(base + '/' + role, {
        headers: {Authorization: 'Bearer ' + keys[role], ...extra}
      });
      socket.binaryType = 'arraybuffer';
      socket.onerror = () => finish('error');
      socket.onclose = event => {
        if (stage !== 'cierre' || !event.wasClean || event.code !== 1000)
          return finish('close-' + event.code);
        if (++closed === 2) finish('ok');
      };
      return socket;
    }
    arm();
    agent = connect('agent', {'X-Tars-Proof':hash(keys.client), 'X-Tars-Slot':'0'});
    agent.onmessage = ({data}) => {
      if (done) return;
      if (data === 'START' && !started) { started = true; return; }
      if (!started || !expected || !(data instanceof ArrayBuffer) ||
          new TextDecoder().decode(data) !== expected) return finish('protocol');
      try { agent.send(data); } catch { finish('error'); }
    };
    agent.onopen = () => {
      if (done) return;
      stage = 'cliente';
      arm();
      client = connect('client');
      client.onopen = probe;
      client.onmessage = ({data}) => {
        if (done) return;
        if (!started || !expected || !(data instanceof ArrayBuffer) ||
            new TextDecoder().decode(data) !== expected) return finish('protocol');
        clearTimeout(deadline);
        expected = undefined;
        count++;
        if (!recovery && count === 3)
          console.log('LISTO: apaga los datos móviles ahora. Mantén el Wi-Fi apagado.');
        if (!recovery && count >= 33) return finish('uninterrupted');
        if (recovery && count === 5) {
          stage = 'cierre';
          arm();
          client.close(1000, 'QA complete');
          return;
        }
        next = setTimeout(probe, 2000);
      };
    };
  });
}

async function run() {
  const first = await session(false);
  console.log('Sesión inicial:', first.status, first.stage, 'ecos:', first.count);
  if (first.count < 3 || ['protocol','uninterrupted','ok'].includes(first.status))
    return false;
  console.log('CORTE DETECTADO: vuelve a activar los datos móviles.');
  for (let n = 1; n <= 8; n++) {
    await wait(Math.min(1000 * 2 ** (n-1), 8000));
    const result = await session(true);
    console.log('Intento', n, result.status, result.stage, 'ecos:', result.count);
    if (result.status === 'ok') return true;
    if (result.status === 'protocol' || result.stage === 'cierre') break;
  }
  return false;
}

try {
  const ok = await run();
  clearTimeout(limit);
  console.log(ok ? 'SUCCESS: nueva sesión, 5 ecos y dos cierres limpios 1000.' :
                   'INCONCLUSO: no se verificó la recuperación completa.');
  process.exit(ok ? 0 : 1);
} catch {
  console.error('Error al iniciar la prueba de QA.');
  process.exit(1);
}
