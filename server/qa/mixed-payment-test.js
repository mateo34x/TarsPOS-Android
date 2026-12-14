const {test}=require('node:test'),assert=require('node:assert/strict');
const {split,received,validateMixed,hasTransfer}=require('../commercial/payment');
test('mixed amounts and change',()=>{assert.deepEqual(validateMixed(30000,20000,15000),{cashAmount:10000,transferAmount:20000,change:5000});for(const v of [0,30000,-1,1.5])assert.throws(()=>validateMixed(30000,v,30000));assert.throws(()=>validateMixed(30000,20000,9999));});
test('WhatsApp cash is not received at bank approval',()=>{const o={payment:'mixed',transferAmount:20000,verified:true};assert.equal(received(o,30000),20000);assert.equal(received({...o,cashCollectedAt:1},30000),30000);assert.equal(received({...o,verified:false},30000),0);assert.equal(received({...o,source:'pos'},30000),30000);assert.equal(hasTransfer(o),true);assert.deepEqual(split({payment:'cash'},30000),{cashAmount:30000,transferAmount:0});});

test('unallocated mixed draft remains readable',()=>{const p=require('../commercial/payment');assert.deepEqual(p.pendingSplit({payment:'mixed'},30000),{cashAmount:null,transferAmount:null});assert.equal(p.received({payment:'mixed'},30000),0);});
