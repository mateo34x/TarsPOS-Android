import {test} from 'node:test';
import assert from 'node:assert/strict';
import {acknowledged} from './agent-ready.mjs';
test('installer requires fresh authenticated acknowledgement matching installation, local API and consent',()=>{
 const config={id:'business-A'},now=1700000000000,since=now-1000;
 const ack={id:'business-A',at:now-500,api:true,remoteRestart:false};
 assert.equal(acknowledged(config,ack,since,now),true);
 for(const bad of [{...ack,id:'business-B'},{...ack,at:since-1},{...ack,at:now+1},{...ack,api:false},{...ack,remoteRestart:true},null])assert.equal(acknowledged(config,bad,since,now),false);
 assert.equal(acknowledged(config,{...ack,remoteRestart:true},since,now,true),true);
});
