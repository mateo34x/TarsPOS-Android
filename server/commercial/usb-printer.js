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
async function transfer(bytes) {
  const device = await usbDevice(3000);
  const home = path.join(process.env.HOME, fs.existsSync(path.join(__dirname,'pet-mode'))?'TarsPet':'TarsPOS');
  const target = path.join(home, 'receipt.bin');
  if(!fs.existsSync(path.join(home,'printer_dynamic')))throw Error('Controlador USB no instalado');
  fs.writeFileSync(target, bytes, {mode:0o600});
  try {
    const r = await exec('termux-usb', ['-e', path.join(home,'printer_dynamic'), device], {timeout:25000});
    if (!r.stdout.includes('ENVIO USB EXITOSO')) throw Error(r.stdout || r.stderr || 'Envio no confirmado');
  } catch(e) {
    throw Error('Impresion no confirmada: ' + (e.stdout || e.stderr || e.message).trim());
  } finally { try {fs.unlinkSync(target);} catch {} }
}
let queue=Promise.resolve();
function printer(bytes){
  const operation=queue.then(()=>transfer(bytes));
  queue=operation.catch(()=>{});
  return operation;
}

module.exports={usbDevice,preparePrinter,startUsbMonitor,printer};
