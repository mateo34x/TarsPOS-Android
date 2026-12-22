'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {validateArgs,responseFormat,SCHEMAS}=require('../commercial/tool-schemas');
const {createIntelligence}=require('../commercial/intelligence');

test('strict schemas accept valid calls and reject malformed mutations',()=>{
 assert.equal(validateArgs('update_draft',{items:[{i:0,q:2}],delivery:'domicilio',payment:'mixed',observations:'sin cebolla',mixedHint:30000}),null);
 for(const bad of [{items:[]},{items:[{i:0,q:0}]},{items:[{i:0,q:1.5}]},{items:[{i:'0',q:1}]},{items:[{i:0}]},{items:[{i:0,q:1,x:1}]},{mixedHint:'30000'},{mixedHint:-5},{unknown:1},{mixedHint:1000,mixedCashHint:2000}])assert.ok(validateArgs('update_draft',bad),JSON.stringify(bad));
 assert.equal(validateArgs('confirm',{}),null);assert.ok(validateArgs('confirm',{x:1}));
 assert.equal(validateArgs('set_mixed_amount',{amount:20000}),null);assert.ok(validateArgs('set_mixed_amount',{}));
 assert.equal(validateArgs('answer_transfer_proposal',{decision:'accept'}),null);assert.ok(validateArgs('answer_transfer_proposal',{decision:'maybe'}));
});

test('provider format contains only offered known tools',()=>{
 const format=responseFormat(['reply','confirm','unknown']);
 assert.equal(format.type,'json_schema');assert.equal(format.json_schema.strict,true);
 assert.deepEqual(format.json_schema.schema.anyOf.map(x=>x.properties.tool.enum[0]),['reply','confirm']);
 assert.equal(responseFormat(['unknown']),null);assert.ok(Object.keys(SCHEMAS).length>20);
});

function setup(extra,fetcher){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'tars-strict-')),dir=path.join(home,'.tars-intelligence');fs.mkdirSync(dir);
 fs.writeFileSync(path.join(dir,'config.json'),JSON.stringify({enabled:true,freePlanConfirmed:true,account:'a'.repeat(32),token:'b'.repeat(40),...extra}),{mode:0o600});
 return createIntelligence({home,fetcher});
}
const payload={message:'hola',history:[],state:{},tools:{reply:'r',confirm:'c'},results:[]};
const ok=text=>({ok:true,status:200,json:async()=>({choices:[{message:{content:text}}]})});
test('strict output is configurable and falls back once when provider rejects it',async()=>{
 const scope='573001234567@s.whatsapp.net';let seen=[];
 let ai=setup({},async(u,o)=>{seen.push(JSON.parse(o.body).response_format);return ok('{"tool":"reply","args":{"text":"Hola"}}');});
 assert.equal((await ai.autonomousTurn('pos',payload,{scope})).tool,'reply');assert.deepEqual(seen,[undefined]);
 seen=[];ai=setup({strictSchema:true},async(u,o)=>{seen.push(JSON.parse(o.body).response_format);return ok('{"tool":"reply","args":{"text":"Hola"}}');});
 assert.equal((await ai.autonomousTurn('pos',payload,{scope})).tool,'reply');assert.equal(seen[0].type,'json_schema');
 seen=[];ai=setup({strictSchema:true},async(u,o)=>{const strict=JSON.parse(o.body).response_format;seen.push(!!strict);return strict?{ok:false,status:400}:ok('{"tool":"reply","args":{"text":"Hola"}}');});
 assert.equal((await ai.autonomousTurn('pos',payload,{scope})).tool,'reply');assert.deepEqual(seen,[true,false]);
 seen=[];await ai.autonomousTurn('pos',{...payload,message:'otra'},{scope});assert.deepEqual(seen,[false]);
});
