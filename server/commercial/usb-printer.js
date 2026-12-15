'use strict';

const fs = require('node:fs');
const path = require('node:path');
const exec = require('node:util').promisify(require('node:child_process').execFile);

// USB_AUTO_V1
let preparingUsb = null;
async function usbDevice(timeout=10000) {
  const {stdout} = await exec('termux-usb', ['-l'], {timeout});
  let devices;
  try { devices = JSON.parse(stdout); } catch { throw Error('Respuesta USB no valida'); }
  if (!Array.isArray(devices) || !devices.length) throw Error('Impresora USB no detectada');
  if (devices.length !== 1) throw Error('Hay varios USB: conecta solo la impresora');
  const device = devices[0];
  if (typeof device !== 'string' || !/^\/dev\/bus\/usb\/\d+\/\d+$/.test(device)) throw Error('Ruta USB no valida');
  return device;
}
async function preparePrinter() {
  if (preparingUsb) return preparingUsb;
  preparingUsb = (async () => {
    for (let attempt=0; attempt<2; attempt++) {
      const device = await usbDevice();
      console.log('[POS USB] Detectado: ' + device);
      let r;
      try { r = await exec('termux-usb', ['-r', device], {timeout: 90000}); }
      catch (e) { throw Error('No se pudo solicitar permiso USB: ' + (e.stdout || e.stderr || e.message).trim()); }
      const answer = (r.stdout + '\n' + r.stderr).trim();
      if (await usbDevice() !== device) continue;
      if (!/permission granted\b/i.test(answer)) throw Error('Permiso USB no concedido: ' + (answer || 'sin respuesta'));
      console.log('[POS USB] Permiso concedido: ' + device);
      return device;
    }
    throw Error('La direccion USB cambio durante la autorizacion');
  })();
  try { return await preparingUsb; } finally { preparingUsb = null; }
}
// USB_MONITOR_V2: comprobacion periodica sin root.
let usbMonitorStarted=false;
function startUsbMonitor(shouldPrompt=()=>true){
  if(usbMonitorStarted)return;
  usbMonitorStarted=true;
  let last=null, busy=false;
  async function tick(){
    if(busy||!shouldPrompt()){last=null;return;}
    busy=true;
    try{
      let device;
      try{device=await usbDevice();}catch(e){
        if(last!==null){console.warn('[POS USB] Desconectado o no disponible');last=null;}
        return;
      }
      if(device===last)return;
      last=device;
      console.log('[POS USB] Conexion detectada: '+device);
      try{await preparePrinter();console.log('[POS USB] Listo para imprimir');}
      catch(e){console.warn('[POS USB] '+e.message+'; se volvera a solicitar al imprimir o reconectar');}
    }finally{busy=false;}
  }
  void tick();setInterval(()=>void tick(),3000).unref();
}
async function transfer(bytes,clearStale=false) {
  const device = await usbDevice(3000);
  const home = path.join(process.env.HOME, fs.existsSync(path.join(__dirname,'pet-mode'))?'TarsPet':'TarsPOS');
  const target = path.join(home, 'receipt.bin');
  if(!fs.existsSync(path.join(home,'printer_dynamic')))throw Error('Controlador USB no instalado');
  if(clearStale && fs.existsSync(target)){
    const stat=fs.lstatSync(target);
    if(!stat.isFile()||Date.now()-stat.mtimeMs<30000)throw Error('Archivo USB pendiente; comprueba la impresora');
    fs.unlinkSync(target);
  }
  fs.writeFileSync(target, bytes, {mode:0o600,flag:'wx'});
  try {
    const r = await exec('termux-usb', ['-e', path.join(home,'printer_dynamic'), device], {timeout:25000});
    if (!r.stdout.includes('ENVIO USB EXITOSO')) throw Error(r.stdout || r.stderr || 'Envio no confirmado');
  } catch(e) {
    throw Error('Impresion no confirmada: ' + (e.stdout || e.stderr || e.message).trim());
  } finally { try {fs.unlinkSync(target);} catch {} }
}
// Persistent USB safety journal. No receipt bytes, keys, names or addresses.
const journal=path.join(__dirname,'.printer-events.json');
function printJournal(){
  try{const j=JSON.parse(fs.readFileSync(journal,'utf8'));if(!j||!Array.isArray(j.events)||typeof j.paused!=='boolean')throw Error('invalid');return j;}
  catch(e){if(e.code==='ENOENT')return {paused:false,events:[]};return {paused:true,events:[{at:Date.now(),message:'Registro USB ilegible; impresión suspendida'}]};}
}
function record(j,message,paused=j.paused){
  j.paused=paused;j.events=[...j.events,{at:Date.now(),message}].slice(-240);
  require('./recovery-store').atomic(journal,JSON.stringify(j));
}
let queue=Promise.resolve(),pending=0;
function printer(bytes,meta={}){
  if(!Buffer.isBuffer(bytes)||bytes.length<1||bytes.length>65536)return Promise.reject(Error('Tamaño de recibo no permitido'));
  if(pending>=8)return Promise.reject(Error('Cola USB llena; revisar antes de repetir'));
  const tag=typeof meta.id==='string'&&/^[a-zA-Z0-9-]{1,64}$/.test(meta.id)?' #'+meta.id:'';
  const kind=['order','copy','correction','test','pet'].includes(meta.kind)?meta.kind:'receipt';
  const job=require('node:crypto').randomBytes(5).toString('hex');
  pending++;
  const operation=queue.then(async()=>{
    const j=printJournal();
    if(j.paused&&kind!=='test'){
      record(j,'USB '+job+' '+kind+tag+' · bloqueado por seguridad');
      throw Error('Impresión suspendida; comprueba el papel y ejecuta una prueba USB manual');
    }
    // Only an explicitly requested USB test can resume after an uncertain send.
    if(j.paused&&kind==='test'){
      const last=j.events.filter(e=>typeof e.message==='string'&&/· (envío iniciado|no confirmado)$/.test(e.message)).at(-1);
      if(last&&Date.now()-last.at<30000)throw Error('Espera 30 segundos y revisa físicamente la impresora');
    }
    const recent=j.events.filter(e=>typeof e.message==='string'&&e.message.endsWith('· envío iniciado')&&Date.now()-e.at<30000);
    if(kind!=='test'&&recent.length>=8){record(j,'USB '+job+' · límite de frecuencia; cola suspendida',true);throw Error('Límite de seguridad USB; comprueba la impresora');}
    if(recent.length)await new Promise(r=>setTimeout(r,Math.max(0,1000-(Date.now()-recent.at(-1).at))));
    const hash=require('node:crypto').createHash('sha256').update(bytes).digest('hex').slice(0,12);
    const resume=j.paused&&kind==='test';
    const signature=' '+kind+tag+' · '+bytes.length+' B · '+hash+' · envío iniciado';
    // Suppress identical automatic dispatches within a minute, including after a restart.
    if(kind==='order'&&tag&&j.events.some(e=>typeof e.message==='string'&&e.message.endsWith(signature)&&Date.now()-e.at<60000)){
      record(j,'USB '+job+' '+kind+tag+' · duplicado automático bloqueado');
      throw Error('Envío duplicado bloqueado; revisa el papel antes de solicitar copia');
    }
    record(j,'USB '+job+' '+kind+tag+' · '+bytes.length+' B · '+hash+' · envío iniciado',true);
    try{
      await transfer(bytes,resume);
      record(j,'USB '+job+' '+kind+tag+' · enviado al USB (papel no verificado)',false);
    }catch{
      record(j,'USB '+job+' '+kind+tag+' · no confirmado',true);
      throw Error('Impresión no confirmada; cola suspendida, no se reintentará automáticamente');
    }
  });
  queue=operation.catch(()=>{}).finally(()=>{pending--;});
  return operation;
}
module.exports={usbDevice,preparePrinter,startUsbMonitor,printer,printJournal};
