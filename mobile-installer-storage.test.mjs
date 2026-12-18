import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {storeConfig} from './mobile-installer-storage.mjs';
const now=1700000000000;
const pos={environment:'qa',product:'pos',origin:'https://tars-mobile-qa.mateo15rg.workers.dev',id:'00000000-0000-4000-8000-000000000001',key:'a'.repeat(64),expires:now+60000};
const pet={...pos,product:'pet',id:'00000000-0000-4000-8000-000000000002',key:'b'.repeat(64)};
function lab(t){const h=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'tars-storage-'));t.after(()=>fs.rmSync(h,{recursive:true,force:true}));return h;}
test('private files and isolated products',t=>{const h=lab(t);for(const c of [pos,pet]){const p=storeConfig(h,c,now);assert.deepEqual(JSON.parse(fs.readFileSync(p)),c);assert.equal(fs.statSync(p).mode&0o777,0o600);assert.equal(fs.statSync(path.dirname(p)).mode&0o777,0o700);}});
test('existing credentials never overwritten',t=>{const h=lab(t);const p=storeConfig(h,pos,now);const before=fs.readFileSync(p);assert.throws(()=>storeConfig(h,{...pos,key:'c'.repeat(64)},now));assert.deepEqual(fs.readFileSync(p),before);assert.deepEqual(fs.readdirSync(path.dirname(p)),['config.json']);});
test('reject symbolic QA root',t=>{const h=lab(t),other=lab(t);fs.symlinkSync(other,path.join(h,'.tars-mobile-qa'));assert.throws(()=>storeConfig(h,pos,now));assert.deepEqual(fs.readdirSync(other),[]);});
test('reject permissive QA root',t=>{const h=lab(t);const p=path.join(h,'.tars-mobile-qa');fs.mkdirSync(p);fs.chmodSync(p,0o755);assert.throws(()=>storeConfig(h,pos,now));});
test('production rejected before writing',t=>{const h=lab(t);assert.throws(()=>storeConfig(h,{...pos,environment:'production'},now));assert.deepEqual(fs.readdirSync(h),[]);});
test('existing server files untouched',t=>{const h=lab(t);for(const n of ['.tars-pet','.tars-pos-installer']){fs.mkdirSync(path.join(h,n));fs.writeFileSync(path.join(h,n,'sentinel'),'unchanged');}storeConfig(h,pos,now);for(const n of ['.tars-pet','.tars-pos-installer'])assert.equal(fs.readFileSync(path.join(h,n,'sentinel'),'utf8'),'unchanged');});
