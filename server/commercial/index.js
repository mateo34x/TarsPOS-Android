'use strict';
const { root, number } = require('./utils/runtime');
const fs = require('node:fs');
const path = require('node:path');
const { acquire } = require('./utils/processLock');
let release;
try { release = acquire(path.join(root, '.bot.pid')); }
catch (e) { console.error(e.message); process.exit(73); }
process.on('exit', release);
const pino = require('pino');
const health = require('./session-guard').createSessionGuard();
const logger = require('./utils/logger');
require('./utils/quietSignal').installQuietSignal();
const { getMessageContent } = require('./utils/common');
const { isOwnerMessage, OWNERS, addOwner } = require('./config/owner');
const { isChatAllowed, getSetting } = require('./config/settings');
const { checkRateLimit, HEAVY_COMMANDS, STICKER_COMMANDS } = require('./utils/rateLimit');
const { installSoundStickerSupport } = require('./utils/soundSticker');
const { installSendLimiter } = require('./utils/sendLimiter');
const { installGroupCache, cachedGroupMetadata } = require('./utils/groupCache');
const { startTempCleaner } = require('./utils/tempCleaner');
const { installFluentFfmpegQueue } = require('./utils/ffmpegQueue');
const { memoryText, counts } = require('./utils/stats');
const { decision, delayFor } = require('./reconnect-policy');
const { makeStore, networkError } = require('./utils/stickerJobs');
const { monitor } = require('./utils/networkMonitor');
const store = makeStore(path.join(root,'.sticker-job-v12'));
const stickerPlugin = require('./plugins/stickers');
let jobAbort, jobTimer;
try { if(store.recover()?.stage==='done')store.clear(); }catch(e){logger.warn('[TAREA] '+e.message);}

installFluentFfmpegQueue();
async function downloadProof(message,s,limit){
 const media=message.message?.ephemeralMessage?.message||message.message||{};
 const meta=media.imageMessage||media.documentMessage||media.documentWithCaptionMessage?.message?.documentMessage;
 if(Number(meta?.fileLength)>limit)throw Error('Comprobante demasiado grande');
 let stream,timer,expired=false;
 const download=async()=>{
  stream=await lib.downloadMediaMessage(message,'stream',{options:{timeout:12000}});
  if(expired){stream.destroy?.();throw Error('Tiempo agotado');}
  const chunks=[];let size=0;
  try{for await(const chunk of stream){size+=chunk.length;if(size>limit)throw Error('Comprobante demasiado grande');chunks.push(chunk);}return Buffer.concat(chunks,size);}
  finally{stream.destroy?.();}
 };
 try{return await Promise.race([download(),new Promise((_,reject)=>{timer=setTimeout(()=>{expired=true;stream?.destroy?.();reject(Error('Tiempo agotado'));},15000);})]);}
 finally{clearTimeout(timer);}
}
const commercial = require('./commercial').createPOS({downloadProof});
require('./commercial').startUsbMonitor();
const commands = new Map();
for (const name of ['stickers', 'toimg', 'tomp4', 'namesticker', 'recortar', 'owner', 'audio', 'pos']) {
  const plugin = require(`./plugins/${name}`);
  for (const c of [plugin.command, ...(plugin.aliases || [])]) commands.set(c, plugin);
}
const authName = process.env.TARS_AUTH_DIR || 'baileys_auth_info';
if (authName !== 'baileys_auth_info') throw Error('Usa el proceso de diagnóstico separado para la sesión TEST');
const AUTH = path.join(root, authName);
if (!fs.statSync(path.join(AUTH,'creds.json'),{throwIfNoEntry:false})?.isFile()) throw Error('Sesión REAL ausente; verifica la ruta sin volver a vincular');
const startTime = Date.now();
const cpuStart = process.cpuUsage();
let sock, status = 'iniciando', attempts = 0, disconnects = 0, lastCode = '-', openedAt = 0;
let connecting = false, stopping = false, reconnectTimer, stableTimer, pairingTimer, startupTimer, heartbeat, credsChain = Promise.resolve(), activeJob = false;

let version, lib;
const seen = new Map();
const sent = new Set();
const getSocket = () => status==='conectado' && !stopping ? sock : undefined;
const appServer=require('./app-api').start({commercial,getSocket,root:__dirname,host:process.env.TARS_API_HOST||'127.0.0.1',sessionHealth:()=>health.snapshot()});
async function ownerNotice(text){const s=getSocket();if(!s?.user?.id)throw new Error('Conexión no disponible');const jid=lib.jidNormalizedUser?lib.jidNormalizedUser(s.user.id):s.user.id.replace(/:\d+@/,'@');await s.sendMessage(jid,{text});}
const net=monitor({file:path.join(root,'.network-v12.json'),send:ownerNotice,online:()=>!!getSocket(),log:t=>logger.warn('[RED] '+t)});
if(process.env.NETWORK_MONITOR!=='0')net.start();
function scheduleJob(ms=2000){if(stopping||jobTimer)return;jobTimer=setTimeout(()=>{jobTimer=undefined;void runPending();},ms);}
async function runPending(){
 if(stopping||activeJob||!getSocket())return;
 let j;try{j=store.recover();}catch(e){logger.error('[TAREA] '+e.message);return;}
 if(!j)return;if(j.stage==='done'){store.clear();return;}
 if(['uncertain','failed'].includes(j.stage)){
  if(!j.notified){try{await ownerNotice(j.stage==='uncertain'?'⚠️ Un sticker quedó con entrega incierta. Comprueba el chat original. Usa !retomar si no llegó (podría duplicarse), o !cancelar para descartarlo.':'⚠️ Un sticker quedó pendiente tras varios intentos o un error de conversión. Usa !tarea, !retomar o !cancelar.');if(store.get()?.id===j.id)store.update({notified:true});}catch{}}
  return;
 }
 activeJob=true;jobAbort=new AbortController();const signal=jobAbort.signal;
 const log=t=>logger.info(`[STICKER ${j.id.slice(-8)}] ${t}`);
 try{
  const message=lib.proto.WebMessageInfo.decode(Buffer.from(j.message,'base64'));
  await stickerPlugin.runSavedSticker({store,message,cmd:j.cmd,signal,getSocket,log});store.clear();
 }catch(e){
  log('Interrumpido: '+e.message);const current=store.get();
  if(current?.stage==='done'){store.clear();}
  else if(current?.stage==='sending'){store.update({stage:'uncertain',notified:false});scheduleJob();}
  else if(signal.aborted||e.code==='CANCELLED'){store.clear();try{await ownerNotice('✅ Trabajo cancelado.');}catch{}}
  else if(!getSocket()||networkError(e)){
   const n=(current?.retries||0)+1;store.update({stage:n>=3?'failed':'queued',retries:n,notified:false});
   if(getSocket())scheduleJob(n>=3?2000:Math.min(60000,n*15000));
  }else{
   store.update({stage:'failed',notified:false});scheduleJob();
   try{const s=getSocket(),m=lib.proto.WebMessageInfo.decode(Buffer.from(j.message,'base64'));if(s)await s.sendMessage(m.key.remoteJid,{text:'No se pudo crear el sticker: '+String(e.message).slice(0,180)});}catch{}
  }
 }finally{activeJob=false;jobAbort=undefined;if(getSocket()&&store.get()?.stage==='queued'&&!jobTimer)scheduleJob();}
}

function rememberSent(id) { if (!id) return; sent.add(id); if (sent.size > 1000) sent.delete(sent.values().next().value); }
function track(s) {
  const send = s.sendMessage.bind(s), relay = s.relayMessage.bind(s);
  s.sendMessage = async (...args) => { const result = await send(...args); rememberSent(result?.key?.id); health.outgoing(); return result; };
  s.relayMessage = async (jid, content, opts) => { rememberSent(opts?.messageId); const id = await relay(jid, content, opts); rememberSent(id); return id; };
}
function closeSocket(s) { try { s?.end?.(undefined); } catch {} }
function clearTimers() { clearTimeout(reconnectTimer); clearTimeout(stableTimer); clearTimeout(pairingTimer); clearTimeout(startupTimer); reconnectTimer = stableTimer = pairingTimer = startupTimer = undefined; }
async function stop(code, reason) {
  if (stopping) return;
  stopping = true; status = 'detenido'; clearTimers(); clearInterval(heartbeat); clearTimeout(jobTimer); net.stop();
  const old = sock; sock = undefined; closeSocket(old);
  logger.warn(reason);
  await Promise.race([credsChain, new Promise(r => setTimeout(r, 3000))]);
  // Permitir que el logger vacíe su cola antes de salir.
  setTimeout(() => process.exit(code), 250);
}
function reconnect(code) {
  if (stopping || reconnectTimer) return;
  status = 'reconectando';
  const delay = decision(code) === 'restart' && attempts === 0 ? 1500 : delayFor(attempts);
  attempts++;
  logger.info(`[CONEXIÓN] Reintento ${attempts} en ${Math.round(delay / 1000)}s`);
  reconnectTimer = setTimeout(() => { reconnectTimer = undefined; void connect(); }, delay);
}
const LIGHT = new Set(['!menu','!info','!ping','!estado','!reiniciar','!red','!tarea','!cancelar','!retomar']);
async function handle(message, s) {
  if (s !== sock || status !== 'conectado' || !message?.message || !message.key) return;
  const key = message.key, chat = key.remoteJid;
  if (!chat || !(chat.endsWith('@s.whatsapp.net') || chat.endsWith('@lid') || chat.endsWith('@g.us'))) return;
  if (key.fromMe && sent.has(key.id)) return;
  let commercialBody = '';
  try { commercialBody = getMessageContent(message) || ''; } catch {}
  if (await commercial.handle(message, s, commercialBody, () => key.fromMe && sent.has(key.id))) return;
  const body = getMessageContent(message), cmd = body.split(/\s+/, 1)[0].toLowerCase();
  const plugin = commands.get(cmd);
  if (!plugin && !LIGHT.has(cmd)) return;
  const stamp = Number(message.messageTimestamp);
  if (stamp && Date.now()/1000 - stamp > number('MAX_COMMAND_AGE_SECONDS', 600, 60, 3600)) return;
  const group = chat.endsWith('@g.us');
  const sender = (key.participant || chat).replace(/:\d+@/, '@');
  const owner = key.fromMe || isOwnerMessage(key, sender);
  if (!owner && (process.env.BOT_PUBLIC !== '1' || plugin?.ownerOnly || !isChatAllowed(group, chat) || ['!estado','!reiniciar','!red','!tarea','!cancelar','!retomar'].includes(cmd))) return;
  const id = `${chat}|${key.id || ''}`;
  if (key.id && seen.has(id)) return;
  if (key.id) { seen.set(id, Date.now()); if (seen.size > 1000) seen.delete(seen.keys().next().value); }
  const reply = async text => { if (s !== sock || status !== 'conectado') return; try { await s.sendMessage(chat, { text }, { quoted: message }); } catch (e) { logger.warn(`[RESPUESTA] ${e.message}`); } };
  if (!owner && getSetting('rateLimit') !== false) {
    const limit = checkRateLimit(sender, { chatId: chat, isGroup: group, heavy: HEAVY_COMMANDS.has(cmd) || ['!a','!mp3','!voz','!rapido','!hd','!largo'].includes(cmd), sticker: STICKER_COMMANDS.has(cmd) || ['!a','!s','!rapido','!hd','!largo'].includes(cmd) });
    if (limit.limited) return;
  }
  if (cmd === '!menu') return reply(MENU);
  if (cmd === '!info') return reply('Tars v1.2.3, basado en opgbl/BotStickers (MIT). Baileys no oficial.');
  if (cmd === '!ping') return reply('Pong. Tars conectado.');
  if(cmd==='!red')return reply(net.text());
  if(cmd==='!tarea'){const j=store.get();return reply(j?`Trabajo: ${j.cmd} · ${j.stage} · reintentos ${j.retries} · guardado ${Math.floor((Date.now()-j.created)/1000)}s`:'No hay sticker pendiente.');}
  if(cmd==='!cancelar'){const j=store.get();if(!j)return reply('No hay sticker pendiente.');if(j.stage==='sending')return reply('El envío ya comenzó; no se puede cancelar de forma segura.');if(activeJob&&jobAbort){jobAbort.abort();return reply('Cancelación solicitada; puede tardar hasta terminar la etapa de audio.');}if(activeJob)return reply('Hay otra tarea activa.');store.clear();return reply('Trabajo descartado.');}
  if(cmd==='!retomar'){if(activeJob)return reply('Ya hay un trabajo activo.');const j=store.get();if(!j)return reply('No hay trabajo pendiente.');if(Date.now()-j.created>7200000){store.clear();return reply('El trabajo venció. Reenvía el video.');}store.update({stage:'queued',retries:0,notified:false});await reply('Reintentando. Si la entrega anterior fue incierta, podría repetirse el sticker.');scheduleJob();return;}
  if (cmd === '!estado') return reply(`Tars v1.2.3\nEstado: ${status}\nActivo: ${Math.floor((Date.now()-startTime)/60000)} min\nConexión actual: ${Math.floor((Date.now()-openedAt)/1000)} s\n${memoryText()}\nCPU media Node: ${((Object.values(process.cpuUsage(cpuStart)).reduce((a,b)=>a+b,0)/Math.max(1,(Date.now()-startTime)*1000))*100).toFixed(1)}% de un núcleo\nDesconexiones: ${disconnects}\nÚltimo código: ${lastCode}\n${net.text()}\nMultimedia: ${activeJob ? 'ocupado' : 'libre'}\nTrabajo guardado: ${store.get()?.stage || 'ninguno'}\nStickers enviados (v1.1+): ${counts().normal} normales / ${counts().sound} con sonido`);
  if (cmd === '!reiniciar') { if (activeJob) return reply('Espera a que termine la conversión.'); await reply('Reiniciando. Si usas iniciar.sh, ábrelo nuevamente; watchdog.sh reinicia automáticamente.'); return stop(75, 'Reinicio solicitado por el dueño'); }
  if (activeJob) return reply('Estoy procesando otro archivo. Intenta cuando termine.');
  if(plugin===stickerPlugin&&stickerPlugin.canPersist(message)){
   if(store.recover())return reply('Ya hay un sticker pendiente. Espera o usa !tarea (dueño).');
   const encoded=Buffer.from(lib.proto.WebMessageInfo.encode(message).finish()).toString('base64');
   store.create({message:encoded,cmd});
   // El trabajo se registra antes de reaccionar. La reacción no bloquea la conversión.
   void s.sendMessage(chat,{react:{text:'⏳',key:message.key}}).catch(()=>{});
   await runPending();return;
  }
  if(['!rapido','!hd','!largo'].includes(cmd))return reply('Envía un video o responde a un video con el comando.');
  activeJob = true;
  try { await plugin.handler(message, s, reply, group, body); }
  catch (e) { logger.error(`[COMANDO ${cmd}] ${e.stack || e}`); await reply('Error al ejecutar el comando.'); }
  finally { activeJob = false; if(getSocket()&&store.get()?.stage==='queued')scheduleJob(); }
}
async function connect() {
  if (connecting || stopping || sock) return;
  connecting = true;
  let current;
  try {
    lib ||= await import('@whiskeysockets/baileys');
    const { default: makeWASocket, useMultiFileAuthState, makeCacheableSignalKeyStore, Browsers, proto } = lib;
    installSoundStickerSupport(proto, logger);
    const { state, saveCreds, flush } = await require('./auth-store').openAuth(AUTH,lib);
    const linked = () => !!(state.creds.registered || state.creds.account);
    if (!linked()) return void stop(78,'La sesión existente requiere revisión manual');
    if (stopping) return;
    if (!version && process.env.FETCH_WA_VERSION === '1') {
      try { const v = await Promise.race([lib.fetchLatestBaileysVersion(), new Promise((_,rej) => setTimeout(() => rej(new Error('timeout')), 10000))]); version = v.version; }
      catch (e) { logger.warn('Usando versión de WhatsApp incluida en Baileys.'); }
    }
    const quiet = pino({ level: 'warn', hooks: { logMethod(args) { const x=args[0]; health.error(x?.err?.message || x?.error?.message || (typeof x==='string'?x:args[1])); } } });
    current = makeWASocket({ ...(version ? { version } : {}), browser: Browsers.ubuntu('Chrome'), logger: quiet,
      auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, quiet) },
      connectTimeoutMs: 60000, defaultQueryTimeoutMs: 60000, keepAliveIntervalMs: number('KEEPALIVE_MS', 20000, 10000, 60000),
      markOnlineOnConnect: true, syncFullHistory: false, getMessage: async () => undefined, cachedGroupMetadata });
    sock = current; status = 'conectando';
    installSendLimiter(current); track(current); installGroupCache(current);
    current.ev.on('creds.update', () => { if(current!==sock||stopping)return; credsChain = credsChain.then(() => saveCreds()).catch(e => logger.error(`[CREDENCIALES] ${e.message}`)); });
    startupTimer = setTimeout(() => { if (current === sock && status !== 'conectado') { if (!linked()) void stop(78, 'Vinculación vencida. Ejecuta iniciar.sh nuevamente.'); else { sock = undefined; health.close(); closeSocket(current); if(process.env.NETWORK_MONITOR!=='0')net.down(408); reconnect(408); } } }, linked() ? 90000 : 180000);
    current.ev.on('connection.update', ({ connection, lastDisconnect, qr }) => {
      if (current !== sock || stopping) return;
      if (qr) return void stop(78,'La sesión requiere revisión manual');
      if (connection === 'open') {
        clearTimers(); status = 'conectado'; openedAt = Date.now(); health.open();
        logger.info('[CONEXIÓN] Bot conectado. Sesión conservada.');
        stableTimer = setTimeout(() => { if (sock === current && status === 'conectado') attempts = 0; }, 120000);
        startTempCleaner();
        if(process.env.NETWORK_MONITOR!=='0')void net.recovered(); scheduleJob();
      }
      if (connection === 'close') {
        clearTimers(); sock = undefined; status = 'desconectado'; disconnects++;
        const e = lastDisconnect?.error;
        lastCode = e?.output?.statusCode ?? e?.data?.reason ?? e?.statusCode ?? 'desconocido';
        health.close({requiresPairing:decision(lastCode)==='stop'});
        logger.warn(`[CONEXIÓN] Cierre ${lastCode}`);
        closeSocket(current);
        if(linked() && decision(lastCode)==='retry' && process.env.NETWORK_MONITOR!=='0')net.down(lastCode);
        if (!linked() && attempts >= 3) return void stop(78, 'No se pudo completar la vinculación tras varios intentos. Revisa el número y la conexión.');
        if (decision(lastCode) === 'stop') return void stop(78, 'Sesión revocada, reemplazada o no válida. No se borraron credenciales. Revisa WhatsApp antes de volver a vincular.');
        // Evitar reutilizar archivos de credenciales antes de que terminen las escrituras.
        void credsChain.then(flush).then(() => reconnect(lastCode));
      }
    });
    current.ev.on('messages.upsert', ({ messages, type }) => {
      if (type !== 'notify' || current !== sock) return;
      if ((messages||[]).some(m=>m.message&&!m.message.protocolMessage&&Math.abs(Date.now()/1000-Number(m.messageTimestamp))<120)) health.incoming();
      void (async () => { for (const m of messages || []) await handle(m, current); })().catch(e => logger.error(e.stack || String(e)));
    });
  } catch (e) {
    if (current === sock) sock = undefined;
    clearTimers(); health.close(); closeSocket(current);
    logger.error(`[INICIO] ${e.stack || e}`);
    if (e.code === 'ERR_MODULE_NOT_FOUND' || /Número de vinculación no válido/.test(e.message)) void stop(78, 'Corrige instalación o configuración antes de reiniciar.');
    else reconnect();
  } finally { connecting = false; }
}
setInterval(()=>{const s=getSocket();if(s)void commercial.tick(s,getSocket).catch(e=>logger.warn(e.message));},5000).unref();
let lastTick = Date.now();
heartbeat = setInterval(() => { const now = Date.now(), gap = now-lastTick; lastTick = now; if (gap > 45000) logger.warn(`[PAUSA] Event loop detenido ${Math.round(gap/1000)}s: posible suspensión de iOS o carga elevada.`); if(!activeJob){try{const j=store.recover();if(j?.stage==='done')store.clear();}catch(e){logger.warn('[TAREA] '+e.message);}} }, 15000);
process.on('SIGINT', () => void stop(0, 'Cierre solicitado. Credenciales conservadas.'));
process.on('SIGTERM', () => void stop(0, 'Cierre solicitado. Credenciales conservadas.'));
process.on('uncaughtException', e => { logger.error(e.stack || String(e)); void stop(75, 'Error fatal; reinicio controlado.'); });
process.on('unhandledRejection', e => logger.error(`[PROMESA] ${e?.stack || e}`));
console.log('Tars v1.2.3 | opgbl/BotStickers (MIT)');
void connect();
