'use strict';
const assert=require('node:assert/strict');
const {decision,delayFor}=require('../reconnect-policy');
for(const c of [401,403,411,440])assert.equal(decision(c),'stop');
for(const c of [408,428,500,503,'500','desconocido'])assert.equal(decision(c),'retry');
assert.equal(decision(515),'restart');
for(let i=0;i<1000;i++){assert.ok(delayFor(i,()=>0)>=4500);assert.ok(delayFor(i,()=>1)<=330000);}
assert.equal(delayFor(1000,()=>0.5),300000);
console.log('PASS reconnect policy');
