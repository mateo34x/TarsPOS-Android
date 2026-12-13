'use strict';
const test=require('node:test'),a=require('node:assert/strict'),{createRetryCache}=require('./retry-cache.cjs');
test('normal retry only exact outgoing packet to authorized recipient; bounded TTL',()=>{
 let now=100;const c=createRetryCache({clock:()=>now,limit:2,ttl:100});c.setAllowed(['a@s.whatsapp.net','1@lid']);
 const key={id:'one',fromMe:true,remoteJid:'a@s.whatsapp.net'};
 const data={conversation:'test'};
 a.equal(c.put(key,data),true);a.equal(c.get({...key,remoteJid:'1@lid'}),data);
 a.equal(c.get({...key,fromMe:false}),undefined);a.equal(c.get({...key,remoteJid:'other@lid'}),undefined);
 a.equal(c.get({...key,id:'other'}),undefined);c.put({...key,id:'two'},data);c.put({...key,id:'three'},data);
 a.equal(c.get(key),undefined);now=201;a.equal(c.get({...key,id:'three'}),undefined);c.clear();
});
