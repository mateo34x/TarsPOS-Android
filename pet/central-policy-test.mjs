import {test} from 'node:test';
import assert from 'node:assert/strict';
import {policySchedule} from './central-agent.mjs';
const initial={paused:false,eventsEnabled:true,lastHealth:'running',interval:60,controlSeconds:10,nextHeartbeat:60000,nextControl:10000,nextLocal:2000};
test('PET paused keeps adaptive policy checks but never sends health',()=>{
 const s=policySchedule(initial,{paused:true,healthEvents:true,nextPollSeconds:300,controlPollSeconds:10},10000);
 assert.equal(s.nextControl,20000);assert.equal(s.nextHeartbeat,310000);assert.equal(s.nextLocal,Infinity);assert.equal(s.lastHealth,null);
});
test('PET resume requests immediate new heartbeat instead of waiting five minutes',()=>{
 const s=policySchedule(initial,{paused:true,healthEvents:true,nextPollSeconds:300,controlPollSeconds:10},10000);
 const resumed=policySchedule(s,{paused:false,healthEvents:true,nextPollSeconds:60,controlPollSeconds:10,reportRequired:true},20000);
 assert.equal(resumed.nextHeartbeat,0);assert.equal(resumed.nextControl,30000);assert.equal(resumed.nextLocal,Infinity);assert.equal(resumed.lastHealth,null);
});
test('PET honors capacity-adaptive control cadence and legacy fallback',()=>{
 for(const seconds of [10,20,30,60,120]){
  const s=policySchedule(initial,{paused:true,healthEvents:true,nextPollSeconds:300,controlPollSeconds:seconds},500);
  assert.equal(s.nextControl,500+seconds*1000);
 }
 const s=policySchedule(initial,{paused:true,nextPollSeconds:300},500);
 assert.equal(s.nextControl,Infinity);assert.equal(s.nextHeartbeat,300500);
});
test('policy-only healthy response must not reset the ordinary heartbeat',()=>{
 const s=policySchedule(initial,{paused:false,healthEvents:true,nextPollSeconds:60,controlPollSeconds:10,reportRequired:false},10000);
 assert.equal(s.nextHeartbeat,60000);assert.equal(s.lastHealth,'running');
});
