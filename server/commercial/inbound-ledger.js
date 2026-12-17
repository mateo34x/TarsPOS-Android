'use strict';
// Device-local dispatch claims. No chat text, customer identifiers or tool arguments stored.
const fs=require('node:fs'),path=require('node:path');

const {randomUUID,createHash}=require('node:crypto');
function str(v,max){if(typeof v!=='string'||!v.length||v.length>max)throw TypeError('Invalid ledger string');return v;}
function tuple(v){if(!Array.isArray(v)||!v.length||v.length>32)throw TypeError('Invalid ledger tuple');return JSON.stringify(v.map(x=>str(x,1024)));}
function digest(v){return createHash('sha256').update(tuple(v)).digest('hex');}
function openLedger(file,{provision=false}={}){
 if(!path.isAbsolute(file))throw Error('Private absolute path required');
 const dir=fs.lstatSync(path.dirname(file));if(!dir.isDirectory()||(dir.mode&0o077)!==0)throw Error('Private directory required');
 // Explicit creation only. A missing ledger on an existing installation is a hard failure.
 if(provision){const fd=fs.openSync(file,'wx',0o600);fs.closeSync(fd);}
 const stat=fs.lstatSync(file);if(!stat.isFile()||(stat.mode&0o077)!==0)throw Error('Private regular ledger required');
 const {DatabaseSync}=require('node:sqlite');
 const db=new DatabaseSync(file);
 try{
  db.exec('PRAGMA busy_timeout=1500');
  if(db.prepare('PRAGMA journal_mode=WAL').get().journal_mode!=='wal')throw Error('WAL required');
  db.exec('PRAGMA synchronous=FULL');
  if(provision)db.exec("CREATE TABLE operations_v1(id TEXT PRIMARY KEY NOT NULL,fingerprint TEXT NOT NULL,owner TEXT NOT NULL,state TEXT NOT NULL CHECK(state IN ('started','done','rejected','uncertain')),receipt TEXT,updated_ms INTEGER NOT NULL)");
  const insert=db.prepare("INSERT INTO operations_v1(id,fingerprint,owner,state,updated_ms) VALUES(?,?,?,'started',?) ON CONFLICT(id) DO NOTHING");
  const read=db.prepare('SELECT fingerprint,state,receipt FROM operations_v1 WHERE id=?');
  const finish=db.prepare("UPDATE operations_v1 SET state=?,receipt=?,updated_ms=? WHERE id=? AND owner=? AND state='started'");
  return {
   claim(identity,semantics){const id=digest(identity),fingerprint=digest(semantics),owner=randomUUID();
    if(insert.run(id,fingerprint,owner,Date.now()).changes===1)return {dispatch:true,ticket:{id,owner}};
    const row=read.get(id);if(!row||row.fingerprint!==fingerprint)throw Error('Semantic conflict');
    return {dispatch:false,state:row.state,receipt:row.receipt};
   },
   settle(ticket,state,receipt=null){if(!['done','rejected','uncertain'].includes(state))throw TypeError('Invalid state');
    if(state!=='uncertain'||receipt!==null)str(receipt,256);
    if(finish.run(state,receipt,Date.now(),ticket.id,ticket.owner).changes!==1)throw Error('Invalid or settled ticket');
   },
   close:()=>db.close()
  };
 }catch(e){db.close();throw e;}
}

function present(file){
 try{fs.lstatSync(file);return true;}catch(e){if(e.code==='ENOENT')return false;throw e;}
}
// Provision only from the installer. Either remnant by itself indicates damage.
function inbound(root,{install=false,storageOK=false}={}){
 const dir=path.join(root,'.wa-dispatch'),marker=path.join(root,'.wa-dispatch-v1');
 const file=path.join(dir,'messages.sqlite');
 const exists=present(dir),required=present(marker);
 if(!exists&&!required){
  if(!install||!storageOK)return null;
  fs.mkdirSync(dir,{mode:0o700});
  const first=openLedger(file,{provision:true});
  try{fs.writeFileSync(marker,'1\n',{flag:'wx',mode:0o600});}
  finally{first.close();}
 }else if(!exists||!required||!fs.lstatSync(marker).isFile()||fs.readFileSync(marker,'utf8')!=='1\n'){
  throw Error('Registro de mensajes incompleto. Revisión manual requerida.');
 }
 if(install&&!storageOK)throw Error('SQLite no disponible para el registro existente.');
 const db=openLedger(file);
 return {
  close:db.close,
  async dispatch(kind,key,handle){
   if(!['pet','pos'].includes(kind)||typeof key.id!=='string'||!key.id.trim())throw Error('Mensaje sin identificador');
   const jid=str(key.remoteJid,256).replace(/:\d+@/,'@');
   const identity=[kind,jid,key.fromMe?'out':'in',key.id];
   const claim=db.claim(identity,['whatsapp-notify-v1']);
   if(!claim.dispatch)return claim.state;
   try{await handle();}
   catch(e){db.settle(claim.ticket,'uncertain');throw e;}
   // A receipt only confirms the handler returned, never payment or delivery.
   db.settle(claim.ticket,'done','handled');
   return 'handled';
  }
 };
}
module.exports={inbound};
