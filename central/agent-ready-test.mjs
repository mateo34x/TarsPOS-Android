import {test} from 'node:test';
import assert from 'node:assert/strict';
import {acknowledged,controlAcknowledged} from './agent-ready.mjs';
test('installer requires fresh authenticated acknowledgement matching installation, local API and consent',()=>{
 const config={id:'business-A'},now=1700000000000,since=now-1000;
 const ack={id:'business-A',at:now-500,api:true,remoteRestart:false};
 assert.equal(acknowledged(config,ack,since,now),true);
 for(const bad of [{...ack,id:'business-B'},{...ack,at:since-1},{...ack,at:now+1},{...ack,api:false},{...ack,remoteRestart:true},null])assert.equal(acknowledged(config,bad,since,now),false);
 assert.equal(acknowledged(config,{...ack,remoteRestart:true},since,now,true),true);
});

test('paused existing installation can confirm control without reporting diagnostics',()=>{
 const now=1700000000000,config={id:'business-A'},ack={id:config.id,at:now-100,version:'0.0.4',paused:true,api:false};
 assert.equal(controlAcknowledged(config,ack,now-200,now),true);
 assert.equal(controlAcknowledged(config,{...ack,paused:false},now-200,now),false);
 assert.equal(controlAcknowledged(config,{...ack,version:'0.0.3'},now-200,now),false);
 assert.equal(controlAcknowledged(config,{...ack,id:'other'},now-200,now),false);
});
