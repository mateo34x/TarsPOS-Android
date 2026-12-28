'use strict';
// Contract tests: the Android view of Lab 04 must not switch to fake data,
// mutate server slot indices or bypass the authenticated action endpoint.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'../..');
const java=path.join(root,'app/src/main/java/com/tars/pos');
const activity=fs.readFileSync(path.join(java,'MainActivity.java'),'utf8');
const catalogView=fs.readFileSync(path.join(java,'ProductCatalogView.java'),'utf8');
const catalog=require(path.join(root,'server/commercial/catalog.js'));
test('Lab 04 screens use authenticated dashboard and action, no fake fixture or local catalogue',()=>{
 assert.doesNotMatch(activity,/DESIGN_LAB|DesignFixtures|token="demo"|demoNotice/);
 assert.doesNotMatch(catalogView,/putString\("products"|void restore\(|dashboard\.put/);
 assert.match(activity,/target\.transport\(session\.key\)\.open\(endpoint,session\.test,params\)/);
 assert.match(activity,/request\("dashboard",null,session,params,cached\)/);
 assert.match(activity,/request\("action",payload,expected\)/);
 assert.match(activity,/data\.optLong\("catalogRevision"\)!=payload\.optLong\("revision"\)/);
 assert.match(catalogView,/a\.arr\("products"\)/);
 assert.match(catalogView,/final JSONObject payload=a\.obj\("action","catalog","operation",index<0\?"add":"edit","index",index,/);
 assert.match(catalogView,/a\.catalogAction\(payload,session,ok->/);
 assert.match(catalogView,/a\.catalogAction\(a\.obj\("action","catalog","operation","delete","index",index,"revision",revision\)/);
});
test('server contract: edit appends immutable slot, delete does not renumber; stale revision rejected',()=>{
 const before={revision:7,slots:[{name:'Arroz',price:18000,active:true},{name:'Jugo',price:5000,active:true}]};
 const after=catalog.change(before,{operation:'edit',index:0,revision:7,name:'Arroz grande',price:22000});
 assert.equal(after.slots.length,3);assert.equal(after.revision,8);
 assert.deepEqual(after.slots[0],{name:'Arroz',price:18000,active:false});
 assert.deepEqual(after.slots[2],{name:'Arroz grande',price:22000,active:true});
 assert.equal(before.slots[0].active,true);
 assert.throws(()=>catalog.change(after,{operation:'delete',index:1,revision:7}),/Catálogo cambió/);
 const removed=catalog.change(after,{operation:'delete',index:1,revision:8});
 assert.equal(removed.slots.length,3);assert.equal(removed.slots[1].active,false);
 assert.equal(removed.slots[2].price,22000);
});
test('photos use server metadata, authenticated download and atomic catalogue action payload',()=>{
 assert.match(catalogView,/optJSONObject\("catalogPhotos"\)/);
 assert.match(catalogView,/a\.request\("catalog-photo",null,session,"&index="\+index\+"&id="\+id,null\)/);
 assert.match(catalogView,/payload\.put\("photo",android\.util\.Base64\.encodeToString/);
 assert.match(catalogView,/payload\.put\("photo",JSONObject.NULL\)/);
 assert.match(catalogView,/if\(!ok\)\{[\s\S]*?return;[\s\S]*?saved=true;discard\(current\)/);
 assert.doesNotMatch(catalogView,/getSharedPreferences|openFileOutput/);
});
