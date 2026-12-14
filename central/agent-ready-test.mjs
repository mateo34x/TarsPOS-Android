import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readyState,currentReceipt,waitBudget,VERSION} from './agent-ready.mjs';
const now=1700000000000,config={id:'business-A'},runtime={pid:2345,version:VERSION};
const receipt={id:config.id,at:now-1000,...runtime,nextPollSeconds:300};
const control={...receipt,paused:false,reported:true},ack={...receipt,api:true,remoteRestart:true};
test('active install requires matching fresh health, current agent and explicit consent',()=>{
 assert.equal(readyState(config,control,ack,runtime,now-2000,now,true), 'active');
 for(const bad of [{...ack,id:'business-B'},{...ack,at:now-3000},{...ack,at:now+1},{...ack,api:false},{...ack,remoteRestart:false},{...ack,pid:999},{...ack,version:'0.0.4'},null]){
  assert.equal(readyState(config,control,bad,runtime,now-2000,now,true),'waiting');
 }
});
test('existing retry can reuse recent current-process acknowledgement, not stale receipts',()=>{
 assert.equal(readyState(config,control,ack,runtime,now,now,true,true),'active');
 assert.equal(readyState(config,control,ack,runtime,now,now,true,false),'waiting');
 assert.equal(currentReceipt(config,{...ack,at:now-321000},runtime,now),false);
 assert.equal(readyState(config,{...control,pid:123},ack,runtime,now,now,true,true),'waiting');
});
test('paused control is distinct from monitored health and still requires live local probe in CLI',()=>{
 assert.equal(readyState(config,{...control,paused:true,api:false},null,runtime,now-2000,now,true),'paused');
 assert.equal(readyState(config,{...control,paused:false,reported:false},null,runtime,now-2000,now,true),'waiting');
 assert.equal(readyState(config,{...control,paused:true,at:now-3000},null,runtime,now-2000,now,true),'waiting');
});
test('wait budget covers two complete configured intervals plus slack',()=>{
 assert.equal(waitBudget(60),180000);
 assert.ok(waitBudget(300)>600000);
 assert.ok(waitBudget(900)>1800000);
 assert.equal(waitBudget(999999),180000);
});
