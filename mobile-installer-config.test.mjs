import test from 'node:test';
import assert from 'node:assert/strict';
import {validateMobileConfig,validatePair} from './mobile-installer-config.mjs';
const now=1700000000000;
const pos={environment:'qa',product:'pos',origin:'https://tars-mobile-qa.mateo15rg.workers.dev',id:'00000000-0000-4000-8000-000000000001',key:'a'.repeat(64),expires:now+60000};
const pet={...pos,product:'pet',id:'00000000-0000-4000-8000-000000000002',key:'b'.repeat(64)};
test('valid isolated pair',()=>{const pair=validatePair(pos,pet,now);assert.deepEqual(pair,[pos,pet]);assert.ok(Object.isFrozen(pair[0]));});
for(const [name,patch] of Object.entries({production:{environment:'production'},foreign:{origin:'https://example.org'},query:{origin:pos.origin+'?x=1'},expired:{expires:now},long:{expires:now+86400001},key:{key:'short'},id:{id:'bad'},product:{product:'other'},extra:{secret:'x'}})){
 test('reject '+name,()=>assert.throws(()=>validateMobileConfig({...pos,...patch},now)));
}
test('reject shared identity',()=>assert.throws(()=>validatePair(pos,{...pet,id:pos.id},now)));
test('reject shared key',()=>assert.throws(()=>validatePair(pos,{...pet,key:pos.key},now)));
test('reject swapped products',()=>assert.throws(()=>validatePair(pet,pos,now)));
test('reject missing field',()=>{const {key,...rest}=pos;assert.throws(()=>validateMobileConfig(rest,now));});
