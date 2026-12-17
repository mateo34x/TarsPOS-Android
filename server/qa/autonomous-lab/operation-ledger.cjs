'use strict';
// Lab only. No business DB, Baileys or printer dependencies.
const fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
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
module.exports={openLedger};
