'use strict';
const fs=require('node:fs'),path=require('node:path');
const isObject=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
function validate(db){
 if(!isObject(db)||!Number.isSafeInteger(db.next)||db.next<1||!isObject(db.orders)||!isObject(db.active)||!Array.isArray(db.seen))throw Error('Estructura de base de datos inválida');
 const maxSlot=db.catalog?require('./catalog').validate(db.catalog).slots.length-1:2;
 let max=0;for(const [id,o] of Object.entries(db.orders)){
  if(!isObject(o)||o.id!==id||!/^\d+$/.test(id)||!Number.isSafeInteger(Number(id))||!Array.isArray(o.items)||o.items.some(i=>!isObject(i)||!Number.isInteger(i.i)||i.i<0||i.i>maxSlot||!Number.isInteger(i.q)||i.q<1))throw Error('Registro de pedido inválido: '+id);
  max=Math.max(max,Number(id));
 }
 if(db.whatsappDrafts!==undefined){
  if(!isObject(db.whatsappDrafts))throw Error('Estructura de solicitudes inválida');
  for(const [id,o] of Object.entries(db.whatsappDrafts)){
   if(!/^d-[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)||!isObject(o)||o.id!==id||
      !Array.isArray(o.items)||o.items.some(i=>!isObject(i)||!Number.isInteger(i.i)||i.i<0||i.i>maxSlot||
      !Number.isInteger(i.q)||i.q<1||i.q>30))throw Error('Registro de solicitud inválido');
  }
 }
 if(db.next<=max)throw Error('Consecutivo inválido');return db;
}
function parse(raw){return validate(JSON.parse(raw));}
function syncDir(dir){let fd;try{fd=fs.openSync(dir,'r');fs.fsyncSync(fd);}catch(e){if(!['EINVAL','ENOTSUP','EBADF','EISDIR'].includes(e.code))throw e;}finally{if(fd!==undefined)fs.closeSync(fd);}}
function atomic(file,raw){const tmp=file+'.tmp';let fd;try{fd=fs.openSync(tmp,'w',0o600);fs.fchmodSync(fd,0o600);fs.writeFileSync(fd,raw);fs.fsyncSync(fd);}finally{if(fd!==undefined)fs.closeSync(fd);}fs.renameSync(tmp,file);syncDir(path.dirname(file));}
function read(file){return parse(fs.readFileSync(file,'utf8'));}
function store(file){const backup=file+'.last-good';let db;
 try{db=read(file);}catch(e){if(e.code==='ENOENT'&&!fs.existsSync(backup)){db={enabled:false,next:1,orders:{},active:{},seen:[]};}else{throw Error('[POS recuperación] Base principal no disponible o inválida. No se ha sustituido. Respaldo: '+(fs.existsSync(backup)?'existente':'no encontrado')+'. Motivo: '+e.message);}}
 const mirror=raw=>{try{atomic(backup,raw);}catch(e){console.error('[POS respaldo] No se pudo actualizar la copia: '+e.message);}};
 let writable=true;
 function assertWritable(){if(!writable)throw Error('Persistencia no disponible; reinicia y verifica los datos');}
 function save(){
  assertWritable();
  try{const raw=JSON.stringify(db,null,2);parse(raw);atomic(file,raw);mirror(raw);}
  catch{writable=false;throw Error('Persistencia no confirmada; verifica los datos antes de reintentar');}
 }
 let interrupted=0;for(const o of Object.values(db.orders)){if(o.printStatus==='sending'){o.printStatus='uncertain';o.printRecoveryAt=Date.now();interrupted++;}}
 if(interrupted){save();console.warn('[POS recuperación] '+interrupted+' impresión(es) requieren revisión manual. No se reimprimió automáticamente.');}
 else if(fs.existsSync(file))mirror(fs.readFileSync(file,'utf8'));
 return {db,save,assertWritable};
}
function inspect(file){let primary,backup;for(const [name,f] of [['primary',file],['backup',file+'.last-good']]){let info;try{const d=read(f);info={valid:true,orders:Object.keys(d.orders).length,next:d.next,modified:fs.statSync(f).mtime.toISOString()};}catch(e){info={valid:false,error:e.message};}if(name==='primary')primary=info;else backup=info;}return {primary,backup};}
function restore(file){const info=inspect(file);if(info.primary.valid)throw Error('La base principal es válida; restauración rechazada.');if(!info.backup.valid)throw Error('No existe respaldo válido.');const raw=fs.readFileSync(file+'.last-good','utf8');parse(raw);let quarantine=null;if(fs.existsSync(file)){quarantine=file+'.damaged-'+Date.now();fs.copyFileSync(file,quarantine,fs.constants.COPYFILE_EXCL);fs.chmodSync(quarantine,0o600);}atomic(file,raw);return {quarantine,...inspect(file)};}
module.exports={store,inspect,restore,atomic};
