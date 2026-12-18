import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {storeConfig} from './mobile-installer-storage.mjs';
import {readConfig,privateRead} from './mobile-installer-read.mjs';
const now=1700000000000;
const pos={environment:'qa',product:'pos',origin:'https://tars-mobile-qa.mateo15rg.workers.dev',id:'00000000-0000-4000-8000-000000000001',key:'a'.repeat(64),expires:now+60000};
const pet={...pos,product:'pet',id:'00000000-0000-4000-8000-000000000002',key:'b'.repeat(64)};
function lab(t){const h=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'tars-read-'));t.after(()=>fs.rmSync(h,{recursive:true,force:true}));return h;}
test('read separately provisioned identities',t=>{const h=lab(t);storeConfig(h,pos,now);storeConfig(h,pet,now);assert.deepEqual(readConfig(h,'pos',now),pos);assert.deepEqual(readConfig(h,'pet',now),pet)});
test('refuse expired config',t=>{const h=lab(t);storeConfig(h,pos,now);assert.throws(()=>readConfig(h,'pos',pos.expires))});
test('refuse shared key or ID',t=>{for(const patch of [{id:pos.id},{key:pos.key}]){const h=lab(t);storeConfig(h,pos,now);storeConfig(h,{...pet,...patch},now);assert.throws(()=>readConfig(h,'pos',now));assert.throws(()=>readConfig(h,'pet',now))}});
test('refuse config swapped into other product',t=>{const h=lab(t);const f=storeConfig(h,pos,now);fs.writeFileSync(f,JSON.stringify(pet));assert.throws(()=>readConfig(h,'pos',now))});
test('refuse symlink, hard link and public config',t=>{const h=lab(t);const f=storeConfig(h,pos,now);fs.chmodSync(f,0o644);assert.throws(()=>readConfig(h,'pos',now));fs.chmodSync(f,0o600);const other=f+'.link';fs.linkSync(f,other);assert.throws(()=>readConfig(h,'pos',now));fs.unlinkSync(f);fs.symlinkSync(other,f);assert.throws(()=>readConfig(h,'pos',now))});
test('refuse nonregular or oversized file',t=>{const h=lab(t);assert.throws(()=>privateRead(h));const f=path.join(h,'big');fs.writeFileSync(f,Buffer.alloc(5000),{mode:0o600});assert.throws(()=>privateRead(f,4096))});
