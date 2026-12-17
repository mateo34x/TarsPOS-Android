'use strict';
// Isolated preflight: never opens business databases or WhatsApp sessions.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
let dir,db;
try{
 const {DatabaseSync}=require('node:sqlite');
 dir=fs.mkdtempSync(path.join(os.tmpdir(),'tars-preflight-'));
 fs.chmodSync(dir,0o700);
 const file=path.join(dir,'probe.sqlite');
 db=new DatabaseSync(file);
 const journal=db.prepare('PRAGMA journal_mode=WAL').get().journal_mode;
 if(journal!=='wal')throw Error('WAL unavailable');
 db.exec('PRAGMA synchronous=FULL; CREATE TABLE probe(id TEXT PRIMARY KEY); BEGIN IMMEDIATE; INSERT INTO probe VALUES (\'fixture\'); COMMIT;');
 db.close();db=null;
 db=new DatabaseSync(file);
 if(db.prepare('SELECT count(*) AS n FROM probe').get().n!==1)throw Error('Persistence check failed');
 db.exec('INSERT OR IGNORE INTO probe VALUES (\'fixture\')');
 if(db.prepare('SELECT count(*) AS n FROM probe').get().n!==1)throw Error('Duplicate check failed');
 console.log(JSON.stringify({ok:true,node:process.version,platform:process.platform,architecture:process.arch,sqlite:true,wal:true,reopen:true,duplicateGuard:true}));
}catch(e){console.error(JSON.stringify({ok:false,node:process.version,error:e.code||e.name}));process.exitCode=1;}
finally{try{db?.close();}finally{if(dir)fs.rmSync(dir,{recursive:true,force:true});}}
